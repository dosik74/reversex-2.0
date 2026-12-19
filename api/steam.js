// Storefront data only. Never forward arbitrary URLs, cookies or account data.
const plain = (s = "") => s.replace(/<(?:br\b[^>]*|li|\/p|\/h\d)>/gi, "\n")
  .replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();

async function store(path) {
  const response = await fetch("https://store.steampowered.com/api/" + path + (path.includes("?") ? "&" : "?") + "l=russian&cc=us",
    { signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw Error("Steam unavailable");
  return response.json();
}

function details(d) {
  return {
    app: d.steam_appid, name: d.name, image: d.header_image,
    description: plain(d.about_the_game || d.short_description),
    genres: d.genres?.map(g => g.description) || [],
    features: d.categories?.map(c => c.description) || [],
    platforms: Object.keys(d.platforms || {}).filter(k => d.platforms[k]),
    developers: d.developers || [], publishers: d.publishers || [],
    achievements: d.achievements?.total, score: d.metacritic?.score,
    release: d.release_date?.date, languages: plain(d.supported_languages),
    minimum: plain(d.pc_requirements?.minimum),
    recommended: plain(d.pc_requirements?.recommended),
    shots: d.screenshots?.slice(0, 12).map(s => ({ thumb: s.path_thumbnail, full: s.path_full })) || [],
  };
}

export default async function steam(req, res) {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", status === 200
      ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" : "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET") return send(405, {});
  const params = new URL(req.url, "http://localhost").searchParams;
  const app = params.get("app");
  const q = params.get("q")?.trim() || "";
  if (q.length > 120 || (app !== null && !/^[1-9]\d{0,8}$/.test(app))) return send(400, {});
  try {
    if (app) {
      const result = (await store("appdetails?appids=" + app))[app];
      if (!result?.success || result.data.steam_appid !== Number(app)) return send(404, {});
      return send(200, details(result.data));
    }
    const data = await store(q ? "storesearch/?term=" + encodeURIComponent(q) : "featuredcategories");
    const items = q ? data.items.filter(i => i.type === "app" && !i.streamingvideo)
      : ["specials", "top_sellers", "new_releases"].flatMap(k => data[k]?.items || [])
        .filter(i => i.type === 0);
    // Steam lists hardware and multiple subscription plans as ordinary apps.
    const unique = new Map();
    for (const item of items) {
      if (!item.id || !item.name || unique.has(item.id)) continue;
      if (/^(Steam (Deck|Frame|Machine|Controller|Link)|Valve Index)\b/i.test(item.name)) continue;
      if (!q && /^(Fallout 1st|Wonils Auto Sound Router|Ling Player)$/i.test(item.name)) continue;
      unique.set(item.id, item);
    }
    return send(200, [...unique.values()].map(i => ({
      app: i.id, name: i.name,
      image: i.large_capsule_image || i.tiny_image?.replace("capsule_231x87.jpg", "header.jpg"),
    })));
  } catch {
    return send(502, { error: "Steam unavailable" });
  }
}
