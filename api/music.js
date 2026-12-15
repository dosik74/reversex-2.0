import { findYouTube, searchVideos } from "./_music/youtube.js";
import { lyrics, previewOffset } from "./_music/lyrics.js";
const sources = {
  ru: "https://onechart.ru/",
  spotify: "https://kworb.net/spotify/country/global_daily.html",
  billboard: "https://www.billboard.com/charts/hot-100/",
  deezer: "https://api.deezer.com/chart/0/tracks",
};
// Streamable versions with matching LRCLIB timestamps. Recheck availability on every load.
const singAlong = [
  "NkZGAa7",
  "Wxpml",
  "4kgNd",
  "XPyPYpR",
  "n1zqQ",
  "lakvj0K",
  "xkP5x",
  "2JXM43",
  "95Byj",
  "QZEzlrV",
  "4jQgE",
  "v79Gp",
];
const cache = new Map();
function clean(value) {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, s) =>
      String.fromCodePoint(Number(s.replace(/^x/, "0x"))),
    )
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&nbsp;", " ")
    .trim();
}
function song(title, artist, rank) {
  return { title: clean(title), artist: clean(artist), rank: Number(rank) };
}
function format(t) {
  return {
    title: t.title,
    artist: t.artist.name,
    cover: t.album.cover_medium,
    preview: t.preview,
    id: t.id,
    duration: t.duration,
    album: t.album.title,
  };
}
const lookups = new Map();
async function cachedSearch(id, fetchRows) {
  const last = lookups.get(id);
  if (last && last.until > Date.now()) return last.rows;
  const rows = fetchRows();
  if (lookups.size >= 180) lookups.delete(lookups.keys().next().value);
  lookups.set(id, { rows, until: Date.now() + 180000 });
  try {
    return await rows;
  } catch (error) {
    lookups.delete(id);
    throw error;
  }
}
function apple(q) {
  return cachedSearch("apple:" + q, () => appleResults(q));
}
async function appleResults(q, id) {
  const r = await fetch(
    id
      ? "https://itunes.apple.com/lookup?id=" + id
      : "https://itunes.apple.com/search?term=" +
          encodeURIComponent(q).replaceAll("%20", "+") +
          "&entity=song&limit=30",
    { signal: AbortSignal.timeout(6000) },
  );
  if (!r.ok) throw Error();
  const { results } = await r.json();
  return results
    .filter(
      (t) => t.trackId && t.trackName && t.artistName && t.trackTimeMillis > 0,
    )
    .map((t) => ({
      appleId: String(t.trackId),
      artist: t.artistName,
      title: t.trackName,
      cover: t.artworkUrl100,
      album: t.collectionName,
      duration: Math.round(t.trackTimeMillis / 1000),
      preview: t.previewUrl,
      apple: t.trackViewUrl,
    }));
}
async function load(key, q) {
  const url = q
    ? "https://api.deezer.com/search?limit=30&q=" + encodeURIComponent(q)
    : sources[key];
  const response = await fetch(url, {
    signal: AbortSignal.timeout(q ? 3400 : 6500),
  });
  if (!response.ok) throw Error("Source offline");
  if (q || key === "deezer") {
    const { data } = await response.json();
    return data.map((t, i) => ({ ...format(t), rank: i + 1 }));
  }
  const html = await response.text();
  if (key === "ru") {
    const rows = [
      ...html.matchAll(
        /class="track-name">([^<]+)<\/span><span class="artist-name">([^<]+)<\/span>.*?badge">VK ([^<]+)<.*?badge ya">Я ([^<]+)</g,
      ),
    ];
    return Object.fromEntries(
      ["vk", "yandex"].map((name, i) => [
        name,
        rows
          .map((r) => song(r[1], r[2], r[i + 3]))
          .filter((t) => t.rank > 0)
          .sort((a, b) => a.rank - b.rank),
      ]),
    );
  }
  if (key === "spotify") {
    return [
      ...html.matchAll(
        /<tr><td class="np">(\d+)<\/td>[^]*?<div>(.*?) - <a href="\.\.\/track\/[^"]+">([^<]+)<\/a>/g,
      ),
    ].map((r) => song(r[3], r[2], r[1]));
  }
  return html
    .split("o-chart-results-list-row-container")
    .slice(1)
    .flatMap((row) => {
      const rank = row.match(/data-detail-target="(\d+)"/);
      const m = row.match(/<h3 [^>]*>(.*?)<\/h3>\s*<span [^>]*>(.*?)<\/span>/s);
      return rank && m ? [song(m[1], m[2], rank[1])] : [];
    });
}
async function allowed(req) {
  const url =
    process.env.VITE_SUPABASE_URL || "https://dxbbresrxkyeprrxlwye.supabase.co";
  const apikey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "sb_publishable_IRiCdCDuHTimH-Wx7PngVg_BfnnjlqH";
  const headers = { apikey, "Content-Type": "application/json" };
  if (req.headers.authorization)
    headers.Authorization = req.headers.authorization;
  const result = await fetch(url + "/rest/v1/rpc/can_access_music", {
    method: "POST",
    headers,
    body: "{}",
    signal: AbortSignal.timeout(5500),
  });
  return result.ok && (await result.json()) === true;
}
export default async function music(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Authorization");
  if (!(await allowed(req).catch(() => false))) {
    res.statusCode = 403;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ error: "Доступ к музыке закрыт" }));
  }
  const params = new URL(req.url, "http://localhost").searchParams;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (params.has("recording")) {
    const id = params.get("recording");
    const source = params.get("source");
    if (!/^\d{1,14}$/.test(id) || !["deezer", "apple"].includes(source)) {
      res.statusCode = 400;
      return res.end("{}");
    }
    try {
      const track = await cachedSearch(source + "-id:" + id, async () => {
        if (source === "apple")
          return (
            (await appleResults("", id)).find((t) => t.appleId === id) || null
          );
        const r = await fetch("https://api.deezer.com/track/" + id, {
          signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) throw Error();
        const info = await r.json();
        return String(info.id) === id ? format(info) : null;
      });
      return res.end(JSON.stringify(track));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  if (params.has("videos")) {
    const query = params.get("videos").trim().slice(0, 160);
    if (query.length < 2) return res.end("[]");
    try {
      const rows = await cachedSearch("videos:" + query, () =>
        searchVideos(query),
      );
      return res.end(JSON.stringify(rows));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  if (params.has("youtube")) {
    const song = {
      artist: params.get("artist")?.trim().slice(0, 300),
      title: params.get("title")?.trim().slice(0, 300),
      duration: Number(params.get("duration")),
    };
    if (
      !song.artist ||
      !song.title ||
      !(song.duration > 0 && song.duration <= 86400)
    ) {
      res.statusCode = 400;
      return res.end("{}");
    }
    try {
      const video = await cachedSearch("yt:" + JSON.stringify(song), () =>
        findYouTube(song),
      );
      return res.end(JSON.stringify(video));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  if (params.has("lyrics") || params.has("offset")) {
    try {
      const id = params.get("offset");
      if (id !== null) {
        if (!/^\d{1,14}$/.test(id)) throw Error();
        const offset = await cachedSearch("offset:" + id, () =>
          previewOffset(id),
        );
        return res.end(JSON.stringify({ offset }));
      }
      const song = {
        artist: params.get("artist")?.trim().slice(0, 300),
        title: params.get("title")?.trim().slice(0, 300),
        album: params.get("album")?.trim().slice(0, 300),
        duration: Number(params.get("duration")) || 0,
      };
      if (
        !song.artist ||
        !song.title ||
        song.duration < 0 ||
        song.duration > 86400
      ) {
        res.statusCode = 400;
        return res.end("{}");
      }
      const result = await cachedSearch("lyrics:" + JSON.stringify(song), () =>
        lyrics(song),
      );
      return res.end(JSON.stringify(result));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  if (params.has("audius")) {
    try {
      const term = params.get("audius").trim().slice(0, 160);
      const id = params.get("id");
      const featured = params.has("synced");
      const route = featured
        ? "?" + singAlong.map((id) => "id=" + id).join("&")
        : id && /^[a-zA-Z0-9]{3,18}$/.test(id)
          ? id + "?app=ReversX"
          : term
            ? "search?query=" + encodeURIComponent(term)
            : "trending?time=week";
      const r = await fetch(
        "https://api.audius.co/v1/tracks" +
          (featured ? "" : "/") +
          route +
          "&limit=40&app_name=ReversX",
        { signal: AbortSignal.timeout(6500) },
      );
      if (!r.ok) throw Error();
      const { data } = await r.json();
      const tracks = (Array.isArray(data) ? data : [data])
        .filter(
          (t) =>
            t?.is_streamable &&
            !t.is_stream_gated &&
            !t.is_unlisted &&
            t.duration > 0 &&
            t.user?.name,
        )
        .map((t) => ({
          aid: t.id,
          title: t.title
            .toLowerCase()
            .startsWith(t.user.name.toLowerCase() + " - ")
            ? t.title.slice(t.user.name.length + 3).trim()
            : t.title.trim(),
          artist: t.user.name.trim(),
          cover: t.artwork?.["480x480"],
          duration: t.duration,
          full:
            "https://api.audius.co/v1/tracks/" +
            encodeURIComponent(t.id) +
            "/stream?app_name=ReversX",
          source: "https://audius.co" + t.permalink,
        }));
      if (featured)
        tracks.sort(
          (a, b) => singAlong.indexOf(a.aid) - singAlong.indexOf(b.aid),
        );
      return res.end(JSON.stringify(tracks));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  const q = params.get("q")?.trim().slice(0, 160);
  if (q && params.has("apple")) {
    try {
      const rows = await apple(q);
      return res.end(JSON.stringify(rows));
    } catch {
      res.statusCode = 502;
      return res.end("{}");
    }
  }
  const key = q ? "search" : params.get("chart");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!q && !Object.hasOwn(sources, key)) {
    res.statusCode = 400;
    return res.end("{}");
  }
  try {
    let rows = cache.get(key);
    if (!rows || rows.until < Date.now() || q) {
      const data = q
        ? await cachedSearch("deezer:" + q, () => load(key, q))
            .then((rows) => (rows.length ? rows : apple(q)))
            .catch(() => apple(q))
        : await load(key, q);
      if (
        !q &&
        (key === "ru" ? [data.vk, data.yandex] : [data]).some(
          (list) => list.length < 10 || list[0].rank !== 1,
        )
      )
        throw Error("Missing chart");
      rows = { data, until: Date.now() + 900000 };
      if (!q) cache.set(key, rows);
    }
    res.end(JSON.stringify(rows.data));
  } catch {
    res.statusCode = 502;
    res.end("{}");
  }
}
