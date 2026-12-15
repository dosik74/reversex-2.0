import assert from "node:assert/strict";
import {
  selectVideo,
  publicResults,
  findYouTube,
  searchVideos,
} from "../api/_music/youtube.js";

const song = { artist: "Adele", title: "Hello", duration: 295 };
const correct = {
  id: "T1tl66trXTQ",
  title: "Adele - Hello",
  channel: "Adele - Topic",
  duration: 296,
};
const candidates = [
  { title: "Hello (Live)" },
  { title: "Hello (Remix)" },
  { title: "Hello (Sped up)" },
  { title: "Hello (Acoustic)" },
  { title: "Hello (Cover)" },
  { title: "Hello (Instrumental)" },
  { title: "Hello (feat. Singer)" },
  { title: "Hello Again" },
  { title: "Adele - Hello (Radio Edit)" },
  { channel: "Other - Topic" },
  { channel: "Adele Covers" },
  { channel: "Adele" },
  { duration: 298 },
  { duration: NaN },
  { id: "invalid" },
  { embeddable: false },
].map((row) => ({ ...correct, ...row }));
for (const v of candidates)
  assert.equal(selectVideo(song, [v]), null, JSON.stringify(v));
assert.equal(selectVideo(song, [...candidates, correct]).id, correct.id);
assert.equal(
  selectVideo(song, [correct, { ...correct, id: "12345678901" }]),
  null,
);
assert.equal(selectVideo({ ...song, duration: 0 }, [correct]), null);
assert.equal(selectVideo({ ...song, title: "Hello (Live)" }, [correct]), null);
assert.equal(
  selectVideo(song, [
    {
      ...correct,
      channel: "Adele",
      artistChannel: true,
      title: "Adele – Hello (Official Audio)",
    },
  ]).id,
  correct.id,
);
assert.equal(
  selectVideo({ artist: "Кино", title: "Группа крови", duration: 285 }, [
    {
      id: "xtxjm7ciwmc",
      title: "Группа крови",
      channel: "Группа КИНО",
      artistChannel: true,
      duration: 285,
    },
  ]).id,
  "xtxjm7ciwmc",
);
const fakePage = {
  contents: {
    twoColumnSearchResultsRenderer: {
      primaryContents: {
        sectionListRenderer: {
          contents: [
            {
              itemSectionRenderer: {
                contents: [
                  {
                    videoRenderer: {
                      videoId: correct.id,
                      title: { runs: [{ text: "Hello" }] },
                      ownerText: { runs: [{ text: "Adele - Topic" }] },
                      lengthText: { simpleText: "4:56" },
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    },
  },
};
const html =
  "<script>var ytInitialData = " + JSON.stringify(fakePage) + ";</script>";
assert.equal(selectVideo(song, publicResults(html)).id, correct.id);
assert.throws(() => publicResults("unavailable"));
const original = globalThis.fetch;
const originalKey = process.env.YOUTUBE_API_KEY;
try {
  delete process.env.YOUTUBE_API_KEY;
  globalThis.fetch = async () => new Response(html);
  assert.equal((await findYouTube(song)).id, correct.id);
  assert.equal((await searchVideos("Hello"))[0].youtubeId, correct.id);
  process.env.YOUTUBE_API_KEY = "fake";
  globalThis.fetch = async (url) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.host, "www.googleapis.com");
    if (endpoint.pathname.endsWith("/search"))
      return Response.json({ items: [{ id: { videoId: correct.id } }] });
    return Response.json({
      items: [
        {
          id: correct.id,
          snippet: { title: correct.title, channelTitle: correct.channel },
          contentDetails: { duration: "PT4M56S" },
          status: { embeddable: true, privacyStatus: "public" },
        },
      ],
    });
  };
  assert.equal((await findYouTube(song)).id, correct.id);
} finally {
  globalThis.fetch = original;
  if (originalKey) process.env.YOUTUBE_API_KEY = originalKey;
  else delete process.env.YOUTUBE_API_KEY;
}
console.log(
  "OK: exact YouTube selection, competing recordings, public metadata and Data API",
);
