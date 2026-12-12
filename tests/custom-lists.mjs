// npm run test:lists uses an isolated Postgres instance and never touches the hosted DB.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const a = '11111111-1111-1111-1111-111111111111';
const b = '22222222-2222-2222-2222-222222222222';
await db.exec(`
  create role authenticated; create role anon;
  create schema auth;
  grant usage on schema auth to authenticated,anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid stable language sql as $$
    select nullif(current_setting('test.uid',true),'')::uuid $$;
  insert into auth.users values ('${a}'),('${b}');
  create table profiles(id uuid primary key,username text,display_name text);
  create table follows(follower_id uuid,following_id uuid);
  create table content_bookmarks(user_id uuid,content_type text,content_id text,status text,user_rating numeric);
  create table episode_votes(user_id uuid,episode_id bigint);
  create table community_ratings(user_id uuid,content_type text,content_id text,rating numeric);
  insert into follows values ('${b}','${a}');
  insert into episode_votes values ('${b}',123);
  insert into content_bookmarks values ('${a}','series','42','watching',9);
`);
await db.exec(
  await readFile(new URL('../supabase/migrations/202612130001_custom_lists.sql', import.meta.url), 'utf8'),
);
const as = (user) => db.exec(`set role ${user ? 'authenticated' : 'anon'}; set test.uid='${user}'`);
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const feed = (name, id = null, term = '') =>
  rows('select read_custom_lists($1,$2,$3,$4) as item', [name, id, 'all', term]);
await as(a);
const title = {
  kind: 'title',
  media: 'series',
  id: 42,
  source: 'Show',
  name: 'Show',
  rating: 8.5,
  cover: '',
  note: '',
};
const ep = { ...title, kind: 'episode', episodeId: 123, number: 14, season: 5 };
const create = (kind, items, published = true) =>
  rows(
    "insert into custom_lists(title,kind,items,is_public,tags) values ('Show',$1,$2,$3,'{Drama}') returning id",
    [kind, JSON.stringify(items), published],
  );
const [{ id }] = await create('mixed', [title, ep]);
const [draft] = await create('episode', []);
const [hidden] = await create('title', [title], false);
await assert.rejects(create('title', [ep]));
await assert.rejects(create('mixed', [ep, ep]));
assert.equal((await feed('mine')).length, 3);
assert.deepEqual((await feed('mine', id))[0].item.seen, [true, false]);
await as('');
await assert.rejects(create('mixed', []));
assert.equal((await feed('community')).length, 1);
assert.equal((await feed('community', draft.id)).length, 0);
assert.equal((await rows('select * from custom_lists')).length, 1);
await as(b);
assert.equal((await feed('community', hidden.id)).length, 0);
assert.equal((await feed('following', null, 'draMA')).length, 1);
assert.equal((await feed('community', null, 'missing')).length, 0);
assert.deepEqual((await feed('community', id))[0].item.seen, [false, true]);
assert.equal((await rows("update custom_lists set title='Other' returning id")).length, 0);
assert.equal((await rows('delete from custom_lists returning id')).length, 0);
const like = (target) => rows('insert into custom_list_likes(list_id) values ($1)', [target]);
await assert.rejects(like(hidden.id));
await like(id);
await assert.rejects(like(id));
assert.equal((await feed('following'))[0].item.liked, true);
await rows('delete from custom_list_likes where list_id=$1', [id]);
assert.equal((await feed('following'))[0].item.likes, 0);
await like(id);
await as(a);
assert.equal((await feed('mine', id))[0].item.likes, 1);
assert.equal((await feed('mine', id))[0].item.liked, false);
const version = (await feed('mine', id))[0].item.list.updated_at;
const sorted = [
  { ...ep, note: 'Finale' },
  title,
  { ...title, kind: 'character', name: 'Lead', rating: null },
];
const update = 'update custom_lists set items=$1 where id=$2 and updated_at=$3 returning id';
assert.equal((await rows(update, [JSON.stringify(sorted), id, version])).length, 1);
assert.equal((await rows(update, ['[]', id, version])).length, 0);
const edited = (await feed('mine', id))[0].item;
assert.deepEqual(edited.list.items, sorted);
assert.deepEqual(edited.seen, [false, true, true]);
await rows('update custom_lists set is_public=false where id=$1', [id]);
await as(b);
assert.equal((await feed('following')).length, 0);
assert.equal((await feed('community', id)).length, 0);
await as(a);
await rows('update custom_lists set is_public=true where id=$1', [id]);
await rows("update custom_lists set items='[]' where id=$1", [id]);
assert.equal((await feed('community')).length, 0);
await rows('delete from custom_lists where id=$1', [id]);
await as(b);
assert.equal((await rows('select * from custom_list_likes')).length, 0);
await db.close();
console.log('Lists migration, visibility, filters, progress, likes and ownership passed');
