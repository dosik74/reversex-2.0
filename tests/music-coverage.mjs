import { readFile } from "node:fs/promises";
import { lyrics } from "../api/_music/lyrics.js";
import { parseLrc } from "../src/pages/musicTiming.ts";

async function chart() {
  for (let n = 0; n < 3; n++) {
    try {
      const response = await fetch(
        "https://api.deezer.com/chart/0/tracks?limit=50",
        { signal: AbortSignal.timeout(8000) },
      );
      const { data } = await response.json();
      if (data?.length === 50)
        return data.map((t) => ({
          artist: t.artist.name,
          title: t.title,
          album: t.album.title,
          duration: t.duration,
        }));
    } catch {
      /* retry network failures */
    }
  }
  throw Error("Chart unavailable");
}
const sample = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], "utf8"))
  : await chart();
if (!sample.length) throw Error("Empty sample");
const counts = { synced: 0, plain: 0, instrumental: 0, missing: 0, error: 0 };
async function check(song) {
  let kind;
  try {
    const r = await lyrics(song);
    kind = parseLrc(r?.synced || "").some((line) => line.text)
      ? "synced"
      : r?.plain?.trim()
        ? "plain"
        : r?.instrumental
          ? "instrumental"
          : "missing";
  } catch {
    kind = "error";
  }
  counts[kind]++;
  if (kind !== "synced") console.log(kind, song.artist, song.title);
}
for (const song of sample) {
  await check(song);
  await new Promise((resolve) => setTimeout(resolve, 1300));
}
const coverage = (counts.synced + counts.plain) / sample.length;
console.log({
  total: sample.length,
  ...counts,
  coverage: Math.round(coverage * 100) + "%",
});
if (coverage < 0.6) process.exitCode = 1;
