import { createHmac } from "node:crypto";

const clean = (s) =>
  (s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s*[([]?(?:feat\.?|ft\.)\s.+$/i, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
const primary = (s) => (s || "").split(/, | & | feat\.? | ft\.? /i)[0];

export function chooseLyrics(rows, { artist, title, album, duration }) {
  const candidates = rows.filter(
    (r) =>
      clean(r.trackName) === clean(title) &&
      (clean(r.artistName) === clean(artist) ||
        clean(primary(r.artistName)) === clean(primary(artist))) &&
      (!duration || Math.abs(r.duration - duration) <= 2) &&
      (r.syncedLyrics || r.plainLyrics || r.instrumental),
  );
  const score = (r) =>
    Number(!!r.syncedLyrics) * 10 +
    Number(!!album && clean(r.albumName) === clean(album)) * 3 +
    Number(clean(r.artistName) === clean(artist)) -
    (duration ? Math.abs(r.duration - duration) : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0];
}

async function json(url, signal) {
  const r = await fetch(url, {
    signal,
    headers: { "User-Agent": "ReversX/2.0" },
  });
  if (!r.ok) throw Error("Music provider unavailable");
  return r.json();
}

async function lrclib(song, signal) {
  let plain;
  const search = async (artist, title) => {
    const rows = await json(
      "https://lrclib.net/api/search?" +
        new URLSearchParams({ artist_name: artist, track_name: title }),
      signal,
    );
    const exact = chooseLyrics(rows, song);
    // A different cut may share the same words but its timestamps are unsafe.
    const backup = rows.find(
      (r) =>
        r.plainLyrics?.trim() &&
        clean(r.artistName) === clean(song.artist) &&
        clean(r.trackName) === clean(song.title) &&
        Math.abs(r.duration - song.duration) <= 10,
    );
    if (backup) plain = { plainLyrics: backup.plainLyrics };
    return exact;
  };
  let first;
  try {
    first = await search(song.artist, song.title);
  } catch (error) {
    if (!song.album || !song.duration || signal.aborted) throw error;
    const cached = await json(
      "https://lrclib.net/api/get-cached?" +
        new URLSearchParams({
          artist_name: song.artist,
          track_name: song.title,
          album_name: song.album,
          duration: String(song.duration),
        }),
      signal,
    );
    first = chooseLyrics([cached], song);
  }
  const title = song.title.replace(/\s*[([]?(?:feat\.?|ft\.)\s.+$/i, "");
  const artist = primary(song.artist);
  if (
    !first?.syncedLyrics &&
    (title !== song.title || artist !== song.artist)
  ) {
    const next = await search(artist, title).catch(() => null);
    if (next?.syncedLyrics || !first) first = next;
  }
  return first || plain;
}

async function musixmatch(song, signal) {
  const params = new URLSearchParams({
    apikey: process.env.MUSIXMATCH_API_KEY,
    format: "json",
    q_artist: song.artist,
    q_track: song.title,
    subtitle_format: "lrc",
    f_subtitle_length: String(song.duration),
    f_subtitle_length_max_deviation: "2",
  });
  const { message } = await json(
    "https://api.musixmatch.com/ws/1.1/matcher.subtitle.get?" + params,
    signal,
  );
  const sub = message?.body?.subtitle;
  if (
    message?.header?.status_code !== 200 ||
    sub?.restricted ||
    !sub?.subtitle_body ||
    Math.abs(sub.subtitle_length - song.duration) > 2
  )
    return null;
  return {
    source: "Musixmatch",
    synced: sub.subtitle_body,
    copyright: sub.subtitle_copyright,
    tracking: sub.html_tracking_url,
  };
}

export async function lyrics(song) {
  const signal = AbortSignal.timeout(7500);
  let offline = false;
  const r = await lrclib(song, signal).catch(() => {
    offline = true;
  });
  if (
    !r?.syncedLyrics &&
    !r?.instrumental &&
    song.duration &&
    process.env.MUSIXMATCH_API_KEY
  ) {
    const sub = await musixmatch(song, AbortSignal.timeout(3300)).catch(
      () => null,
    );
    if (sub) return sub;
  }
  if (offline) throw Error("Lyrics unavailable");
  if (!r) return null;
  return {
    source: "LRCLIB",
    synced: r.syncedLyrics,
    plain: r.plainLyrics,
    instrumental: r.instrumental,
  };
}

export function matchedOffset(track, matches) {
  const found = matches?.find(
    (m) =>
      m.score >= 80 &&
      m.external_ids?.isrc &&
      m.external_ids.isrc === track.isrc &&
      Number.isFinite(m.db_begin_time_offset_ms) &&
      Number.isFinite(m.sample_begin_time_offset_ms),
  );
  if (!found) return null;
  const seconds =
    (found.db_begin_time_offset_ms - found.sample_begin_time_offset_ms) / 1000;
  return seconds >= 0 && seconds < track.duration ? seconds : null;
}

// Only recognize a provider's public preview. Never accept client URLs or
// send local files to recognition services.
export async function previewOffset(id) {
  const {
    ACRCLOUD_HOST: host,
    ACRCLOUD_ACCESS_KEY: key,
    ACRCLOUD_ACCESS_SECRET: secret,
  } = process.env;
  if (!key || !secret || !/^identify-[a-z0-9-]+\.acrcloud\.com$/.test(host))
    return null;
  const signal = AbortSignal.timeout(9000);
  const track = await json("https://api.deezer.com/track/" + id, signal);
  if (
    String(track.id) !== id ||
    !track.isrc ||
    !/^https:\/\/[\w-]+\.dzcdn\.net\//.test(track.preview)
  )
    return null;
  const r = await fetch(track.preview, {
    signal,
    redirect: "error",
    headers: { Range: "bytes=0-191999" },
  });
  if (!r.ok) return null;
  const sample = (await r.blob()).slice(0, 192000, "audio/mpeg");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha1", secret)
    .update(["POST", "/v1/identify", key, "audio", "1", timestamp].join("\n"))
    .digest("base64");
  const body = new FormData();
  for (const [name, value] of Object.entries({
    access_key: key,
    data_type: "audio",
    signature_version: "1",
    signature,
    timestamp,
    sample_bytes: String(sample.size),
  }))
    body.append(name, value);
  body.append("sample", sample, "preview.mp3");
  const response = await fetch("https://" + host + "/v1/identify", {
    method: "POST",
    body,
    signal,
  });
  const data = await response.json();
  return matchedOffset(track, data.metadata?.music);
}
