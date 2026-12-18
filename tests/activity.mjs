// Run against an isolated PostgreSQL instance, never the linked project.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const user = '11111111-1111-4111-8111-111111111111';
const admin = '22222222-2222-4222-8222-222222222222';
const device = '33333333-3333-4333-8333-333333333333';
const other = '44444444-4444-4444-8444-444444444444';
const migration = async name => db.exec(await readFile('supabase/migrations/' + name + '.sql','utf8'));
await db.exec(`
  create role authenticated; create role anon;
  create schema auth;
  grant usage on schema auth to authenticated, anon;
  create table auth.users(id uuid primary key);
  insert into auth.users values ('${user}'), ('${admin}');
  create function auth.uid() returns uuid stable language sql as $$
    select nullif(current_setting('test.uid',true),'')::uuid $$;
  create function public.can_manage_accounts() returns boolean stable language sql as $$
    select auth.uid() = '${admin}'::uuid $$;
  create table profiles(id uuid primary key,username text,display_name text);
  insert into profiles values ('${user}','viewer','Зритель');
  create table playback_history(user_id uuid,kind text,tmdb_id int,season int,episode int,
    title text,seconds int,finished boolean,updated_at timestamptz default now());
  insert into playback_history(user_id,kind,tmdb_id,season,episode,title,seconds,finished)
    values ('${user}','tv',99,1,2,'Сериал',10,false), ('${user}','movie',42,0,0,'Кино',0,false);
`);
await migration('20260329150000_create_daily_visits');
await db.exec('grant select,insert,update on daily_visits to anon,authenticated');
await migration('202612180001_site_activity');
const login = id => db.exec(`set role ${id ? 'authenticated' : 'anon'}; set test.uid='${id ?? ''}'`);
const read = async (text,args=[]) => (await db.query('select '+text+' as result',args)).rows[0].result;
const stats = (filter='all',query='') => read(`admin_site_activity(null,null,0,$1,$2)`,[filter,query]);
const presence = id => read('profile_presence($1)',[id]);
const send = (path,event='open',title=null,guest=device) =>
  read('record_site_activity($1,$2,$3,$4)',[guest,path,event,title]);
await login(null);
await assert.rejects(stats(), /permission denied/);
await assert.rejects(db.query('select * from site_activity'), /permission denied/);
await assert.rejects(send('/auth/recovery'), /invalid_parameter_value/);
await assert.rejects(send('/workspace/invite/secret'), /invalid_parameter_value/);
await assert.rejects(send('/movie/42?token=abc'), /invalid_parameter_value/);
await assert.rejects(send('/movies','play'), /invalid_parameter_value/);
await send('/');
await send('/','ping');
assert.deepEqual(await presence(admin), { online:false, lastSeen:null });

await login(user);
await assert.rejects(stats(), /insufficient_privilege/);
await assert.rejects(db.query('select * from site_activity'), /permission denied/);
await assert.rejects(db.query('insert into daily_visits(session_id,user_id) values ($1,$2)',[device,admin]), /row-level security/);
await send('/movie/42');
await send('/movie/42','ping','Кино');
await send('/movie/42','open',null,other);
await send('/watch/movie/42');
await send('/watch/series/99/1/2','play','Сериал');
assert.equal((await presence(user)).online,true);
assert.deepEqual(Object.keys(await presence(user)).sort(),['lastSeen','online']);

await login(admin);
let result = await stats();
assert.equal(result.today,1);
assert.equal(result.online,1);
assert.equal(result.guests,1);
assert.equal(result.onlineGuests,1);
assert.equal(result.total,2);
const viewer = result.visitors.find(v => v.id === user);
assert.equal(viewer.pages.length,2);
assert.equal(viewer.pages.find(p => p.title === 'Кино').hits,2);
assert.equal(viewer.plays.length,1);
assert.equal(viewer.plays[0].path,'/watch/series/99/1/2');
assert.equal((await stats('watched')).total,1);
assert.equal((await stats('online','VIEW')).total,1);
assert.equal((await stats('all','unknown')).total,0);
await db.exec(`reset role;
  update site_activity set last_seen=now()-interval '4 minutes' where user_id is not null;
  update playback_history set updated_at=now()-interval '5 minutes';
  insert into daily_visits(session_id,user_id,last_seen)
  values ('${other}','${user}', now()-interval '1 day');`);
await login(admin);
assert.equal((await presence(user)).online,false);
result=await stats();
assert.equal(result.online,0);
assert.equal(result.yesterday,1);
assert.equal(result.today,1);
assert.equal((await read('admin_site_activity($1,$1)',[result.day])).range,2);
await db.close();
console.log('OK: presence, privacy, devices, guest sessions, views, playback, dates and filters');
