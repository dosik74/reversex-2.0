// Account-scoped playback sync: run against an isolated PostgreSQL instance.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const migration = async (name) =>
  db.exec(await readFile('supabase/migrations/' + name + '.sql', 'utf8'));

await db.exec(`
  create role authenticated;
  create role anon;
  create schema auth;
  grant usage on schema auth to authenticated, anon;
  create table auth.users(id uuid primary key);
  insert into auth.users values ('${user}'), ('${other}');
  create function auth.uid() returns uuid stable language sql as $$
    select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function public.can_watch_premium() returns boolean stable language sql as $$
    select auth.uid() = '${user}'::uuid $$;
  create table public.playback_history (
    user_id uuid not null references auth.users(id) on delete cascade,
    kind text not null check (kind in ('movie','tv')),
    tmdb_id integer not null check (tmdb_id > 0),
    season integer not null,
    episode integer not null,
    title text not null check (length(title) between 1 and 500),
    seconds integer not null check (seconds >= 0),
    finished boolean not null default false,
    updated_at timestamptz not null default now(),
    primary key (user_id, kind, tmdb_id, season, episode),
    check ((kind = 'movie' and season = 0 and episode = 0) or (kind = 'tv' and season >= 0 and episode > 0))
  );
  alter table public.playback_history enable row level security;
  revoke all on public.playback_history from public, anon, authenticated;
  grant select on public.playback_history to authenticated;
`);

await migration('202612280001_account_playback_sync');

const login = (id) =>
  db.exec(`set role authenticated; set test.uid='${id ?? ''}'`);
const read = async (text, args = []) =>
  (await db.query('select ' + text + ' as result', args)).rows[0].result;
const save = (params) =>
  read(
    `public.save_watch_progress($1::text,$2::int,$3::text,$4::int,$5::int,$6::int,$7::bool,$8::int,$9::text,$10::bool)`,
    [
      params.kind,
      params.id,
      params.title ?? 'Кино',
      params.season ?? 0,
      params.episode ?? 0,
      params.seconds ?? 0,
      params.finished ?? false,
      params.duration ?? null,
      params.poster ?? null,
      params.estimated ?? false,
    ]
  );
const rows = () =>
  db.query(`select tmdb_id, season, episode, title, seconds, finished, duration, poster_path, is_estimated
            from public.playback_history order by tmdb_id, season, episode`);

// Guest/anon cannot call the sync RPC or read the table.
await login(null);
await assert.rejects(save({ kind: 'movie', id: 42 }), /insufficient_privilege|permission denied/);
assert.deepEqual((await rows()).rows, []);
await db.exec('set role anon');
await assert.rejects(rows(), /permission denied/);

// Signed-in user saves a movie, including empty title fallback and metadata.
await login(user);
await save({ kind: 'movie', id: 42, title: '', seconds: 95, duration: 6000, poster: '/poster.jpg' });
let data = (await rows()).rows;
assert.equal(data.length, 1);
assert.equal(data[0].title, 'Без названия');
assert.equal(data[0].seconds, 95);
assert.equal(data[0].duration, 6000);
assert.equal(data[0].poster_path, '/poster.jpg');
assert.equal(data[0].is_estimated, false);

// TV episodes are separate rows; markers must not overwrite real progress.
await save({ kind: 'tv', id: 77, title: 'Сериал', season: 2, episode: 3, seconds: 620, duration: 1400 });
await save({ kind: 'tv', id: 77, title: 'Сериал', season: 2, episode: 3, seconds: 0, estimated: true });
await save({ kind: 'movie', id: 42, title: 'Кино', seconds: 0, estimated: true });
data = (await rows()).rows;
const movie = data.find((row) => row.tmdb_id === 42);
assert.equal(movie.seconds, 95);
assert.equal(movie.finished, false);
assert.equal(movie.is_estimated, false);
assert.equal(movie.title, 'Без названия');
const episode = data.find((row) => row.tmdb_id === 77);
assert.equal(episode.season, 2);
assert.equal(episode.episode, 3);
assert.equal(episode.seconds, 620);

// Real progress replaces a marker and finishing updates the same row.
await save({ kind: 'movie', id: 43, title: 'Маркер', seconds: 0, estimated: true });
await save({ kind: 'movie', id: 43, title: 'Маркер', seconds: 30 });
await save({ kind: 'movie', id: 43, title: 'Маркер', seconds: 30, finished: true });
data = (await rows()).rows;
const marker = data.find((row) => row.tmdb_id === 43);
assert.equal(marker.seconds, 30);
assert.equal(marker.finished, true);
assert.equal(marker.is_estimated, false);

// Users only see and delete their own history.
await login(other);
await save({ kind: 'movie', id: 99, title: 'Чужой' });
assert.deepEqual(
  (await rows()).rows.map((row) => row.tmdb_id),
  [99]
);
await login(user);
await read(`public.delete_playback_progress('movie', 42)`);
await read(`public.delete_playback_progress('tv', 77)`);
assert.deepEqual(
  (await rows()).rows.map((row) => row.tmdb_id),
  [43]
);

// Invalid input is rejected.
await assert.rejects(save({ kind: 'movie', id: 0 }), /Некорректная запись/);
await assert.rejects(save({ kind: 'game', id: 5 }), /Некорректная запись/);

// Legacy RPC stays available for old clients of premium accounts.
await read(`public.save_premium_progress('movie', 55, 0, 0, 'Старый клиент', 300, false)`);
data = (await rows()).rows;
assert.equal(data.find((row) => row.tmdb_id === 55).seconds, 300);

await db.close();
console.log('OK: account playback sync (per-user history, markers, delete, legacy RPC)');
