const sources = {
  ru: "https://onechart.ru/",
  spotify: "https://kworb.net/spotify/country/global_daily.html",
  billboard: "https://www.billboard.com/charts/hot-100/",
  deezer: "https://api.deezer.com/chart/0/tracks",
};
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
  };
}
async function load(key, q) {
  const url = q
    ? "https://api.deezer.com/search?limit=30&q=" + encodeURIComponent(q)
    : sources[key];
  const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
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
export default async function music(req, res) {
  const params = new URL(req.url, "http://localhost").searchParams;
  const q = params.get("q")?.trim().slice(0, 160);
  const key = q ? "search" : params.get("chart");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!q && !Object.hasOwn(sources, key)) {
    res.statusCode = 400;
    return res.end("{}");
  }
  try {
    let rows = cache.get(key);
    if (!rows || rows.until < Date.now() || q) {
      const data = await load(key, q);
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
    res.setHeader(
      "Cache-Control",
      q
        ? "private, max-age=180"
        : "public, s-maxage=900, stale-while-revalidate=3600",
    );
    res.end(JSON.stringify(rows.data));
  } catch {
    res.statusCode = 502;
    res.end("{}");
  }
}
