import music from "../api/music.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { activeLine, parseLrc, lrcFile } from "../src/pages/musicTiming.ts";
import {
  chooseLyrics,
  matchedOffset,
  lyrics,
  previewOffset,
} from "../api/_music/lyrics.js";

const cues = parseLrc(
  "[offset:+150]\n[00:05.2][00:01.20]First\n[00:05.20]Harmony\n[00:02.85]\n[00:06.250]<00:06.250>End",
);
assert.equal(cues.length, 4);
assert.equal(activeLine(cues, 1.049), -1);
assert.equal(activeLine(cues, 1.05), 0);
assert.equal(cues[activeLine(cues, 3)].text, "");
assert.equal(cues[activeLine(cues, 5.05)].text, "First\nHarmony");
assert.equal(cues[activeLine(cues, 7)].text, "End");
assert.equal(activeLine(cues, 1.8), 0);
assert.equal(parseLrc(lrcFile(cues, 0.1))[0].at, 0.95);

const song = { title: "Hello", artist: "Adele", duration: 295, album: "25" };
const record = {
  trackName: "Hello",
  artistName: "Adele",
  duration: 295,
  syncedLyrics: "sync",
};
const exact = { ...record, albumName: "25" };
assert.equal(chooseLyrics([record, exact], song), exact);
assert.equal(
  chooseLyrics(
    [
      { ...record, duration: 300 },
      { ...record, trackName: "Hello (Live)" },
    ],
    song,
  ),
  undefined,
);

const track = {
  id: 12,
  isrc: "TEST",
  duration: 295,
  preview: "https://cdn.dzcdn.net/clip",
};
const match = {
  score: 95,
  external_ids: { isrc: "TEST" },
  sample_begin_time_offset_ms: 400,
  db_begin_time_offset_ms: 70450,
};
assert.equal(matchedOffset(track, [match]), 70.05);
assert.equal(matchedOffset(track, [{ ...match, score: 12 }]), null);
assert.equal(matchedOffset(track, [{ ...match, external_ids: {} }]), null);
const originalFetch = globalThis.fetch;
Object.assign(process.env, {
  MUSIXMATCH_API_KEY: "test",
  ACRCLOUD_ACCESS_KEY: "test",
  ACRCLOUD_ACCESS_SECRET: "test",
  ACRCLOUD_HOST: "identify-eu-west-1.acrcloud.com",
});
globalThis.fetch = async (url, opts) => {
  const host = new URL(url).hostname;
  if (host === "api.deezer.com") return Response.json(track);
  if (host === "cdn.dzcdn.net") return new Response("preview");
  if (host === process.env.ACRCLOUD_HOST) {
    assert.equal(opts.body.get("sample_bytes"), "7");
    assert.ok(opts.body.get("signature"));
    return Response.json({ metadata: { music: [match] } });
  }
  if (host === "lrclib.net") return Response.json([]);
  assert.equal(host, "api.musixmatch.com");
  return Response.json({
    message: {
      header: { status_code: 200 },
      body: {
        subtitle: { subtitle_body: "[00:01.00]test", subtitle_length: 295 },
      },
    },
  });
};
assert.equal((await lyrics(song)).source, "Musixmatch");
assert.equal(await previewOffset("12"), 70.05);
let authorized = false;
globalThis.fetch = async (url) => {
  const endpoint = new URL(url);
  if (endpoint.pathname.endsWith("/rpc/can_access_music"))
    return Response.json(authorized);
  assert.equal(endpoint.hostname, "api.audius.co");
  assert.equal(endpoint.pathname, "/v1/tracks");
  const id = endpoint.searchParams.get("id");
  assert.ok(id);
  const song = {
    id,
    title: "Artist - Example",
    user: { name: "Artist" },
    is_streamable: true,
    duration: 100,
  };
  return Response.json({
    data: [
      song,
      { ...song, is_stream_gated: true },
      { ...song, is_unlisted: true },
    ],
  });
};
const endpoint = async () => {
  const res = {
    statusCode: 200,
    setHeader() {},
    end(body) {
      this.body = JSON.parse(body);
    },
  };
  await music({ url: "/api/music?audius=&synced=1", headers: {} }, res);
  return res;
};
assert.equal((await endpoint()).statusCode, 403);
authorized = true;
const { body } = await endpoint();
assert.equal(body.length, 1);
assert.equal(body[0].title, "Example");
assert.equal(
  new URL(body[0].full).pathname,
  "/v1/tracks/" + body[0].aid + "/stream",
);
globalThis.fetch = originalFetch;

const db = new PGlite();
const ids = [1, 2, 3].map((n) => "11111111-1111-1111-1111-11111111111" + n);
await db.exec(
  "create role authenticated; create role anon; create schema auth;",
);
await db.exec(
  "create table auth.users(id uuid primary key); create table profiles(id uuid,username text);",
);
await db.exec(
  "create function auth.uid() returns uuid stable language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;",
);
await db.exec(
  "create function public.can_manage_accounts() returns boolean stable language sql as $$select auth.uid()='" +
    ids[2] +
    "'$$;",
);
await db.exec(
  "create function public.can_watch_premium() returns boolean stable language sql as $$select auth.uid()='" +
    ids[1] +
    "' or public.can_manage_accounts()$$;",
);
for (const uid of ids)
  await db.query("insert into auth.users values ($1)", [uid]);
for (const name of [
  "20261214090000_music",
  "202612150001_music_access",
  "202612150002_music_premium",
]) {
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/" + name + ".sql", import.meta.url),
      "utf8",
    ),
  );
}
const as = (uid) =>
  db.exec(
    "set role " +
      (uid ? "authenticated" : "anon") +
      ";set test.uid='" +
      uid +
      "'",
  );
const check = async (uid, expected) => {
  await as(uid);
  assert.equal(
    (await db.query("select public.can_access_music() as ok")).rows[0].ok,
    expected,
  );
};
await check("", false);
await check(ids[0], false);
await assert.rejects(
  db.query(
    "insert into user_music(user_id,title,artist) values ($1,'Title','Artist')",
    [ids[0]],
  ),
);
await check(ids[1], true);
await db.query(
  "insert into user_music(user_id,title,artist) values ($1,'Title','Artist')",
  [ids[1]],
);
await check(ids[2], true);
assert.equal((await db.query("select * from user_music")).rows.length, 0);
await db.query("select public.admin_music_access('closed')");
await check(ids[1], false);
await as(ids[2]);
await db.query("select public.admin_music_access('premium')");
await check(ids[1], true);
await db.close();
console.log("OK: timing, matching, provider adapters, Premium access and RLS");
