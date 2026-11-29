const KODIK_SCRIPT_URL = 'https://kodik-add.com/add-players.min.js?v=2';
const ANILIBERTY_BASE = 'https://aniliberty.top/api/v1';
const ANIMEVOST_BASE = 'https://api.animevost.org/v1';

let cachedKodikToken = '447d179e875efe44217f20d1ee2146be';
let kodikTokenFetchedAt = 0;

function normalizeTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SPINOFF_WORDS =
  /\b(break\s*time|перерыв|chibi|чиби|petit|mini|мини|special|спешл|спэшл|ova|oad|ona|pv|recap|рекап|summary)\b/i;

function titlesMatch(a, b) {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (SPINOFF_WORDS.test(nb) && !SPINOFF_WORDS.test(na)) return false;
  if (
    na.length >= 8 &&
    nb.length >= 8 &&
    Math.min(na.length, nb.length) / Math.max(na.length, nb.length) >= 0.55 &&
    (na.includes(nb) || nb.includes(na))
  ) {
    return true;
  }
  const wordsA = na.split(' ').filter((w) => w.length > 2);
  const wordsB = new Set(nb.split(' ').filter((w) => w.length > 2));
  if (wordsA.length === 0 || wordsB.size === 0) return false;
  const common = wordsA.filter((w) => wordsB.has(w)).length;
  return common / Math.max(wordsA.length, wordsB.size) >= 0.65;
}

async function fetchJson(url, options = {}, timeoutMs = 4500) {
  try {
    const res = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getKodikPublicToken() {
  if (Date.now() - kodikTokenFetchedAt < 6 * 3600_000 && cachedKodikToken) {
    return cachedKodikToken;
  }
  try {
    const res = await fetch(KODIK_SCRIPT_URL, { signal: AbortSignal.timeout(3500) });
    if (res.ok) {
      const text = await res.text();
      const match = text.match(/token\s*[=:]\s*["']([0-9a-f]+)["']/i);
      if (match?.[1]) {
        cachedKodikToken = match[1];
        kodikTokenFetchedAt = Date.now();
      }
    }
  } catch {
    // keep cached token
  }
  return cachedKodikToken;
}

async function findShikimoriId({ title, originalTitle, year, season, type }) {
  const candidates = [originalTitle, title].filter((v) => Boolean(v && v.trim()));
  if (candidates.length === 0) return null;

  const queries = [];
  if (season > 1 && candidates[0]) {
    queries.push(`${candidates[0]} ${season}`);
  }
  queries.push(...candidates);

  for (const q of queries) {
    const data = await fetchJson(
      `https://shikimori.one/api/animes?search=${encodeURIComponent(q)}&limit=6`,
      { headers: { 'User-Agent': 'ReverseX/2.0' } },
      4000
    );
    if (!Array.isArray(data) || data.length === 0) continue;

    const scored = data
      .map((item) => {
        if (['pv', 'cm', 'music'].includes(item.kind)) return null;
        const names = [item.name, item.russian].filter(Boolean);
        const matched = candidates.some((c) => names.some((n) => titlesMatch(c, n)));
        if (!matched) return null;
        let score = 10;
        if (type === 'movie' && item.kind === 'movie') score += 5;
        if (type === 'series' && item.kind === 'tv') score += 6;
        if (year && item.aired_on && String(item.aired_on).startsWith(String(year))) score += 4;
        if (season > 1 && names.some((n) => new RegExp(`\\b${season}\\b`).test(n))) score += 6;
        return { id: item.id, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    if (scored[0]?.id) return String(scored[0].id);
  }
  return null;
}

async function fetchKodikPlayer({ type, imdbId, title, originalTitle, year, season, episode, isAnime }) {
  const token = await getKodikPublicToken();
  const shikimoriID = isAnime
    ? await findShikimoriId({ title, originalTitle, year, season, type })
    : null;

  const attempts = [];
  if (shikimoriID) {
    attempts.push({ shikimoriID });
  }
  if (imdbId) {
    attempts.push({ imdbID: imdbId });
  }
  if (title) {
    attempts.push({ title, year });
  }

  for (const baseParams of attempts) {
    const params = new URLSearchParams({ token });
    if (baseParams.shikimoriID) params.set('shikimoriID', baseParams.shikimoriID);
    if (baseParams.imdbID) params.set('imdbID', baseParams.imdbID);
    if (baseParams.title) params.set('title', baseParams.title);
    if (baseParams.year) params.set('year', String(baseParams.year));
    if (type === 'series') {
      params.set('season', String(season || 1));
      params.set('episode', String(episode || 1));
    }

    const data = await fetchJson(`https://v1.kod-api.com/get-player?${params.toString()}`, {}, 4500);
    if (data?.found && data?.link) {
      const rawUrl = data.link.startsWith('//') ? `https:${data.link}` : data.link;
      const urlObj = new URL(rawUrl);
      urlObj.searchParams.set('translations', 'true');
      if (type === 'series') {
        urlObj.searchParams.set('season', String(season || 1));
        urlObj.searchParams.set('episode', String(episode || 1));
      }
      return {
        id: `kodik-${shikimoriID || imdbId || 'title'}`,
        name: 'Kodik (Все русские озвучки)',
        provider: 'kodik',
        kind: 'iframe',
        language: 'ru',
        languageLabel: 'Русский',
        url: urlObj.toString(),
        translation: data.translation || 'Все русские озвучки',
      };
    }
  }
  return null;
}

async function fetchAniLibriaSources({ type, title, originalTitle, year, season, episode, runtimeMinutes }) {
  const candidates = [title, originalTitle].filter((v) => Boolean(v && v.trim()));
  if (candidates.length === 0) return [];

  const searchTerm = type === 'series' && season > 1 ? `${candidates[0]} ${season}` : candidates[0];
  let results = await fetchJson(
    `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(searchTerm)}`,
    {},
    4500
  );
  if ((!Array.isArray(results) || results.length === 0) && searchTerm !== candidates[0]) {
    results = await fetchJson(
      `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(candidates[0])}`,
      {},
      4500
    );
  }
  if ((!Array.isArray(results) || results.length === 0) && candidates[1]) {
    results = await fetchJson(
      `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(candidates[1])}`,
      {},
      4500
    );
  }
  if (!Array.isArray(results) || results.length === 0) return [];

  const wantedType = type === 'movie' ? 'MOVIE' : 'TV';
  const scored = results
    .map((item) => {
      const names = [item.name?.main, item.name?.english, item.name?.alternative].filter(Boolean);
      const matched = candidates.some((c) => names.some((n) => titlesMatch(c, n)));
      if (!matched) return null;
      let score = 10;
      if (item.type?.value === wantedType) score += 5;
      if (year && item.year && String(item.year) === String(year)) score += 4;
      if (type === 'series' && season > 1 && names.some((n) => new RegExp(`\\b${season}\\b`).test(n))) {
        score += 6;
      }
      return { item, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.item;
  if (!best) return [];

  const release = await fetchJson(`${ANILIBERTY_BASE}/anime/releases/${best.id}`, {}, 4500);
  if (!release) return [];

  const sources = [];
  const targetEpNum = type === 'movie' ? 1 : episode || 1;
  const ep =
    release.episodes?.find((e) => e.ordinal === targetEpNum) ||
    (type === 'movie' ? release.episodes?.[0] : undefined);

  // Reject short chibi/break-time spin-offs (< 8 min) when expected episode runtime is >= 15 min
  const expectedMin = Number(runtimeMinutes || 0);
  if (ep && expectedMin >= 15 && ep.duration > 0 && ep.duration < 480) {
    return [];
  }

  if (ep) {
    const qualities = [];
    if (ep.hls_1080) qualities.push({ label: '1080p', url: ep.hls_1080 });
    if (ep.hls_720) qualities.push({ label: '720p', url: ep.hls_720 });
    if (ep.hls_480) qualities.push({ label: '480p', url: ep.hls_480 });
    if (qualities.length > 0) {
      sources.push({
        id: `anilibria-${release.id}-${ep.ordinal}`,
        name: 'AniLibria (Русская озвучка)',
        provider: 'anilibria',
        kind: 'hls',
        language: 'ru',
        languageLabel: 'Русский',
        url: qualities[0].url,
        qualities,
        translation: 'AniLibria.TV',
      });
    }
  }

  if (release.external_player) {
    const rawUrl = release.external_player.startsWith('//')
      ? `https:${release.external_player}`
      : release.external_player;
    const urlObj = new URL(rawUrl);
    if (type === 'series') {
      urlObj.searchParams.set('season', String(season || 1));
      urlObj.searchParams.set('episode', String(episode || 1));
    }
    urlObj.searchParams.set('translations', 'true');
    sources.push({
      id: `kodik-libria-${release.id}`,
      name: 'Kodik (Все русские озвучки)',
      provider: 'kodik',
      kind: 'iframe',
      language: 'ru',
      languageLabel: 'Русский',
      url: urlObj.toString(),
      translation: 'Все русские озвучки',
    });
  }

  return sources;
}

async function fetchAnimeVostSource({ type, title, originalTitle, season, episode }) {
  const candidates = [title, originalTitle].filter((v) => Boolean(v && v.trim()));
  if (candidates.length === 0) return null;

  const query = type === 'series' && season > 1 ? `${candidates[0]} ${season}` : candidates[0];
  let search = await fetchJson(
    `${ANIMEVOST_BASE}/search`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `name=${encodeURIComponent(query)}`,
    },
    4000
  );

  if ((!search?.data || search.data.length === 0) && query !== candidates[0]) {
    search = await fetchJson(
      `${ANIMEVOST_BASE}/search`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `name=${encodeURIComponent(candidates[0])}`,
      },
      4000
    );
  }

  const items = Array.isArray(search?.data) ? search.data : [];
  const matched = items.find((item) => {
    const titleParts = String(item.title || '').split('/').map((p) => p.replace(/\[[^\]]*\]/g, '').trim());
    return candidates.some((c) => titleParts.some((p) => titlesMatch(c, p)));
  });

  if (!matched?.id) return null;

  const playlist = await fetchJson(
    `${ANIMEVOST_BASE}/playlist`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `id=${matched.id}`,
    },
    4000
  );
  if (!Array.isArray(playlist) || playlist.length === 0) return null;

  const targetEp = type === 'movie' ? 1 : episode || 1;
  const epItem =
    playlist.find((p) => new RegExp(`^\\s*${targetEp}\\s*серия`, 'i').test(p.name || '')) ||
    playlist[targetEp - 1] ||
    (type === 'movie' ? playlist[0] : null);

  if (!epItem) return null;
  const toHttps = (u) => (u ? String(u).replace(/^http:\/\//i, 'https://') : '');
  const qualities = [];
  if (epItem.hd) qualities.push({ label: '720p', url: toHttps(epItem.hd) });
  if (epItem.std) qualities.push({ label: '480p', url: toHttps(epItem.std) });
  if (qualities.length === 0) return null;

  return {
    id: `animevost-${matched.id}-${targetEp}`,
    name: 'AnimeVost (Русская озвучка)',
    provider: 'animevost',
    kind: 'mp4',
    language: 'ru',
    languageLabel: 'Русский',
    url: qualities[0].url,
    qualities,
    translation: 'AnimeVost',
  };
}

async function fetchAllohaSource({ type, tmdbId, imdbId, season, episode }) {
  const token = process.env.ALLOHA_TOKEN || process.env.VITE_ALLOHA_TOKEN;
  if (!token) return null;
  const params = new URLSearchParams({ token });
  if (tmdbId) params.set('tmdb', String(tmdbId));
  else if (imdbId) params.set('imdb', imdbId);
  else return null;

  const data = await fetchJson(`https://api.alloha.tv/?${params.toString()}`, {}, 3500);
  const iframe = data?.data?.iframe;
  if (!iframe) return null;
  const rawUrl = iframe.startsWith('//') ? `https:${iframe}` : iframe;
  const urlObj = new URL(rawUrl);
  if (type === 'series') {
    if (season) urlObj.searchParams.set('season', String(season));
    if (episode) urlObj.searchParams.set('episode', String(episode));
  }
  return {
    id: `alloha-${tmdbId || imdbId}`,
    name: 'Alloha (Русские озвучки)',
    provider: 'alloha',
    kind: 'iframe',
    language: 'ru',
    languageLabel: 'Русский',
    url: urlObj.toString(),
    translation: data?.data?.translation || 'Alloha',
  };
}

async function fetchKinoboxSources({ tmdbId, imdbId, title }) {
  const params = new URLSearchParams({ tmdb: String(tmdbId) });
  if (imdbId) params.set('imdb', imdbId);
  if (title) params.set('title', title);
  const data = await fetchJson(`https://api.kinobox.tv/api/players?${params.toString()}`, {}, 2500);
  if (!Array.isArray(data)) return [];
  const sources = [];
  for (const item of data) {
    if (!item?.iframeUrl) continue;
    const label = item.type || 'Kinobox';
    const ruTranslation = item.translations?.find((t) =>
      /(рус|дубляж|lostfilm|hdrezka|red head|anilibria|studio band|newstudio|кубик|jaskier)/i.test(
        t.name || ''
      )
    );
    const chosenUrl = ruTranslation?.iframeUrl || item.iframeUrl;
    const normalizedUrl = chosenUrl.startsWith('//') ? `https:${chosenUrl}` : chosenUrl;
    sources.push({
      id: `kinobox-${label.toLowerCase()}`,
      name: `${label} (Русский)`,
      provider: label.toLowerCase().includes('alloha') ? 'alloha' : 'kinobox',
      kind: 'iframe',
      language: 'ru',
      languageLabel: 'Русский',
      url: normalizedUrl,
      translation: ruTranslation?.name || 'Русская озвучка',
    });
  }
  return sources;
}

export default async function russianPlayers(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const type = u.searchParams.get('type') === 'series' ? 'series' : 'movie';
  const tmdbId = Number(u.searchParams.get('tmdbId') || 0);
  const imdbId = u.searchParams.get('imdbId') || '';
  const title = u.searchParams.get('title') || '';
  const originalTitle = u.searchParams.get('originalTitle') || '';
  const year = u.searchParams.get('year') || '';
  const season = Number(u.searchParams.get('season') || 1);
  const episode = Number(u.searchParams.get('episode') || 1);
  const runtimeMinutes = Number(u.searchParams.get('runtime') || 0);
  const isAnime = u.searchParams.get('isAnime') === '1';

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');

  if (!tmdbId && !title && !imdbId) {
    res.statusCode = 400;
    return res.end('{"sources":[]}');
  }

  const [kodik, anilibria, animevost, alloha, kinobox] = await Promise.all([
    fetchKodikPlayer({ type, imdbId, title, originalTitle, year, season, episode, isAnime }),
    isAnime
      ? fetchAniLibriaSources({ type, title, originalTitle, year, season, episode, runtimeMinutes })
      : Promise.resolve([]),
    isAnime
      ? fetchAnimeVostSource({ type, title, originalTitle, season, episode })
      : Promise.resolve(null),
    fetchAllohaSource({ type, tmdbId, imdbId, season, episode }),
    fetchKinoboxSources({ tmdbId, imdbId, title }),
  ]);

  const raw = [
    kodik,
    ...(Array.isArray(anilibria) ? anilibria : []),
    animevost,
    alloha,
    ...(Array.isArray(kinobox) ? kinobox : []),
  ].filter(Boolean);

  // Deduplicate by URL and prefer single Kodik entry if both AniLibria external_player and Kodik returned
  const seenUrls = new Set();
  let hasKodik = false;
  const sources = [];
  for (const s of raw) {
    if (seenUrls.has(s.url)) continue;
    if (s.provider === 'kodik') {
      if (hasKodik) continue;
      hasKodik = true;
    }
    seenUrls.add(s.url);
    sources.push(s);
  }

  return res.end(JSON.stringify({ sources }));
}
