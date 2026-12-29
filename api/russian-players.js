const KODIK_SCRIPT_URL = 'https://kodik-add.com/add-players.min.js?v=2';
const ANILIBERTY_BASE = 'https://aniliberty.top/api/v1';
const ANIMEVOST_BASE = 'https://api.animevost.org/v1';
const TMDB_API_KEY = process.env.VITE_TMDB_API_KEY || 'a981b3ba0b345f578fb917ee74a90bf3';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const COLLAPS_EMBED_HOSTS = ['https://api.embr.ws', 'https://api.delivemb.ws'];

// TMDB ведёт After Story как сезон 2 сериала 24835, но Kodik/Shikimori/AniLibria
// хранят его отдельной записью (Shikimori 4181, сезон 2 в Kodik). См. src/utils/mergedSeasons.ts
const MERGED_SEASONS = {
  '24835:2': {
    title: 'Кланнад: Продолжение истории',
    originalTitle: 'Clannad: After Story',
    year: '2008',
    shikimoriId: '4181',
  },
};

function mergedSeasonSource(tmdbId, season) {
  return MERGED_SEASONS[`${tmdbId}:${season}`] || null;
}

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

  // Later seasons are usually separate records with suffixed names
  // ("Jujutsu Kaisen 2nd Season", "Jujutsu Kaisen: Shimetsu Kaiyuu"):
  // strict title matching only ever finds the first season, so for
  // season>1 also accept franchise-prefix matches and rank by explicit
  // season token (3 / iii / 3rd), then by aired recency. Exact-base names
  // (the first-season record) are penalised in that case.
  const seasonNum = Number(season || 1);
  const roman = { 2: 'ii', 3: 'iii', 4: 'iv', 5: 'v', 6: 'vi' }[seasonNum];
  const hasSeasonToken = (names) => {
    if (seasonNum <= 1) return false;
    return names.some((n) => normalizeTitle(n).split(' ').some((tok) =>
      tok === String(seasonNum) || tok === roman || new RegExp(`^${seasonNum}(st|nd|rd|th)$`).test(tok)));
  };
  const franchiseMatch = (c, n) => {
    if (titlesMatch(c, n)) return true;
    if (seasonNum <= 1) return false;
    const itemTokens = new Set(normalizeTitle(n).split(' '));
    const candidateTokens = normalizeTitle(c).split(' ').filter((w) => w.length > 2);
    return candidateTokens.length > 0 && candidateTokens.every((w) => itemTokens.has(w));
  };

  const results = await Promise.all([...new Set(queries)].map(async (q) => {
    const data = await fetchJson(
      `https://shikimori.one/api/animes?search=${encodeURIComponent(q)}&limit=6`,
      { headers: { 'User-Agent': 'ReverseX/2.0' } },
      4000
    );
    return Array.isArray(data) ? data : [];
  }));

  const scored = results.flat()
    .map((item) => {
      if (['pv', 'cm', 'music'].includes(item.kind)) return null;
      const names = [item.name, item.russian].filter(Boolean);
      if (!candidates.some((c) => names.some((n) => franchiseMatch(c, n)))) return null;
      let score = 10;
      if (type === 'movie' && item.kind === 'movie') score += 5;
      if (type === 'series' && item.kind === 'tv') score += 6;
      const airedYear = item.aired_on ? Number(String(item.aired_on).slice(0, 4)) : 0;
      if (year && airedYear === Number(year)) score += 4;
      if (seasonNum > 1) {
        if (hasSeasonToken(names)) score += 12;
        else if (airedYear && year && airedYear > Number(year)) score += Math.min(6, airedYear - Number(year));
        if (names.some((n) => candidates.some((c) => normalizeTitle(n) === normalizeTitle(c)))) score -= 4;
      }
      return { id: String(item.id), score, airedYear };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || b.airedYear - a.airedYear);

  return scored[0]?.id ?? null;
}

async function fetchKodikPlayer({ type, imdbId, title, originalTitle, year, season, episode, isAnime, token = null, shikimoriId = null }) {
  token ??= await getKodikPublicToken();
  const shikimoriID = shikimoriId
    || (isAnime ? await findShikimoriId({ title, originalTitle, year, season, type }) : null);

  const attempts = [];
  if (shikimoriID) {
    attempts.push({ shikimoriID });
  }
  if (imdbId) {
    attempts.push({ imdbID: imdbId });
  }
  // Kodik may index a series only under its original name.
  for (const name of new Set([originalTitle, title])) {
    if (name) attempts.push({ title: name, year });
  }

  for (const baseParams of attempts) {
    const params = new URLSearchParams({ token });
    if (baseParams.shikimoriID) params.set('shikimoriID', baseParams.shikimoriID);
    if (baseParams.imdbID) params.set('imdbID', baseParams.imdbID);
    if (baseParams.title) params.set('title', baseParams.title);
    if (baseParams.year) params.set('year', String(baseParams.year));
    if (type === 'series') {
      params.set('season', String(season ?? 1));
      params.set('episode', String(episode || 1));
    }

    const data = await fetchJson(`https://v1.kod-api.com/get-player?${params.toString()}`, {}, 4500);
    if (data?.found && data?.link) {
      const rawUrl = data.link.startsWith('//') ? `https:${data.link}` : data.link;
      const urlObj = new URL(rawUrl);
      urlObj.searchParams.set('translations', 'true');
      if (type === 'series') {
        urlObj.searchParams.set('season', String(season ?? 1));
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

  let items = Array.isArray(search?.data) ? search.data : [];
  let matched = items.find((item) => {
    const titleParts = String(item.title || '').split('/').map((p) => p.replace(/\[[^\]]*\]/g, '').trim());
    return candidates.some((c) => titleParts.some((p) => titlesMatch(c, p)));
  });

  // Сезон-сиквел вида «Кланнад: Продолжение истории» в каталоге AnimeVost лежит
  // под базовым названием («Кланнад (второй сезон) / Clannad After Story») и по
  // полному подзаголовку в поиск не находится — повторяем поиск по базе до «:».
  if (!matched && type === 'series' && season > 1 && candidates[0]) {
    const baseTitle = candidates[0].split(':')[0].trim();
    if (baseTitle && baseTitle !== candidates[0]) {
      const baseSearch = await fetchJson(
        `${ANIMEVOST_BASE}/search`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `name=${encodeURIComponent(baseTitle)}`,
        },
        4000
      ).catch(() => null);
      items = Array.isArray(baseSearch?.data) ? baseSearch.data : [];
      matched = items.find((item) => {
        const titleParts = String(item.title || '').split('/').map((p) => p.replace(/\[[^\]]*\]/g, '').trim());
        return candidates.some((c) => titleParts.some((p) => titlesMatch(c, p)));
      });
    }
  }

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

const CVH_BASES = ['https://animego.me', 'https://animego.org'];

function htmlUnescape(s) {
  return String(s || '')
    .replace(/&#([0-9]+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAnimeGoSearchItems(htmlText) {
  if (!htmlText) return [];
  const chunks = htmlText.split('class="ani-grid__item ').slice(1);
  const items = [];
  for (const chunk of chunks) {
    // Card layout: picture <a href="/anime/slug-id">, then the original-title
    // div, then <a title="RU title" href="/anime/slug-id">.
    const titleLink = chunk.match(/<a[^>]*title="([^"]+)"[^>]*href="[/]anime[/][a-z0-9-]+-([0-9]+)"/i);
    const picLink = chunk.match(/href="[/]anime[/][a-z0-9-]+-([0-9]+)"/i);
    const id = titleLink?.[2] || picLink?.[1];
    if (!id) continue;
    const original = chunk.match(/text-line-clamp"[^>]*>[ \t\r\n]*([^<>]{2,120}?)[ \t\r\n]*<[/]div>/i);
    const yearMatch = [...chunk.matchAll(/ani-grid__item-genres__link">\s*([0-9]{4})\s*<[/]span>/g)][0];
    items.push({
      id,
      title: titleLink ? htmlUnescape(titleLink[1]) : '',
      originalTitle: original ? htmlUnescape(original[1]) : '',
      year: yearMatch ? yearMatch[1] : '',
    });
  }
  return items;
}

async function findAnimeGoAnime({ title, originalTitle, year, season }) {
  const candidates = [title, originalTitle].filter((v) => Boolean(v && v.trim()));
  if (candidates.length === 0) return null;
  const queries = [];
  if (season > 1) for (const c of candidates) queries.push(`${c} ${season}`);
  queries.push(...candidates);
  const uniqueQueries = [...new Set(queries)];
  const searches = await Promise.all(
    CVH_BASES.flatMap((base, baseIdx) =>
      uniqueQueries.map(async (query, queryIdx) => {
        const text = await fetchText(
          `${base}/search/anime?q=${encodeURIComponent(query)}`,
          { headers: { 'Accept-Language': 'ru-RU,ru;q=0.9' } },
          2200,
        );
        return parseAnimeGoSearchItems(text).map((item) => ({ base, baseIdx, queryIdx, item }));
      }),
    ),
  );
  const scored = [];
  for (const found of searches.flat()) {
    const names = [found.item.title, found.item.originalTitle].filter(Boolean);
    const seasonNum = Number(season || 1);
    const franchiseMatch = (c, n) => {
      if (titlesMatch(c, n)) return true;
      if (seasonNum <= 1) return false;
      const itemTokens = new Set(normalizeTitle(n).split(' '));
      const candidateTokens = normalizeTitle(c).split(' ').filter((w) => w.length > 2);
      return candidateTokens.length > 0 && candidateTokens.every((w) => itemTokens.has(w));
    };
    if (!candidates.some((c) => names.some((n) => franchiseMatch(c, n)))) continue;
    let score = 10 - found.queryIdx - found.baseIdx * 0.1;
    const itemYear = found.item.year ? Number(found.item.year) : 0;
    if (year && itemYear === Number(year)) score += 4;
    if (seasonNum > 1) {
      const roman = { 2: 'ii', 3: 'iii', 4: 'iv', 5: 'v', 6: 'vi' }[seasonNum];
      const hasSeasonToken = names.some((n) => normalizeTitle(n).split(' ').some((tok) =>
        tok === String(seasonNum) || tok === roman || new RegExp(`^${seasonNum}(st|nd|rd|th)$`).test(tok)));
      if (hasSeasonToken) score += 12;
      else if (itemYear && year && itemYear > Number(year)) score += Math.min(6, itemYear - Number(year));
      if (names.some((n) => candidates.some((c) => normalizeTitle(n) === normalizeTitle(c)))) score -= 4;
    }
    scored.push({ ...found, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  return best ? { base: best.base, animeId: best.item.id } : null;
}

function parseAnimeGoPlayerButtons(content) {
  if (!content) return [];
  const buttons = [];
  for (const tag of content.matchAll(/<button[^>]*>/gi)) {
    const attrs = {};
    for (const m of tag[0].matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) attrs[m[1]] = m[2];
    const embedRaw = attrs['data-player'];
    const labelRaw = attrs['data-translation-title'];
    if (!embedRaw || !labelRaw) continue;
    if (/[(]ошибка[)]/i.test(labelRaw)) continue;
    const provider = attrs['data-provider-title'] || '';
    const embed = htmlUnescape(embedRaw);
    if (!(/cvh/i.test(provider) || embed.includes('/cdn-iframe/'))) continue;
    buttons.push({
      provider,
      embed,
      label: htmlUnescape(labelRaw).replace(/[ \t]*[(]ошибка[)][ \t]*$/i, '').trim(),
    });
  }
  return buttons;
}

function parseAnimeGoEpisodeIds(content) {
  const map = new Map();
  if (!content) return map;
  for (const m of content.matchAll(/data-episode-number="([0-9]+)"[^>]*data-episode="([0-9]+)"/g)) {
    if (!map.has(Number(m[1]))) map.set(Number(m[1]), m[2]);
  }
  for (const m of content.matchAll(/data-episode="([0-9]+)"[^>]*data-episode-number="([0-9]+)"/g)) {
    if (!map.has(Number(m[2]))) map.set(Number(m[2]), m[1]);
  }
  return map;
}

async function fetchAnimeGoPlayerContent(base, path) {
  const text = await fetchText(`${base}${path}`, {
    headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: `${base}/` },
  }, 2800);
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    const content = data?.data?.content;
    return content ? htmlUnescape(content) : null;
  } catch {
    return null;
  }
}

// CVH (CdnVideoHub) as hosted on AnimeGO: the embed iframe itself is handed
// to the browser (like Kodik), because the okcdn stream URLs behind the CVH
// API are short-lived and bound to the fetching IP.
async function fetchCvhAnimeGoSource({ title, originalTitle, year, season, episode }) {
  const found = await findAnimeGoAnime({ title, originalTitle, year, season });
  if (!found) return null;
  const { base, animeId } = found;
  const content = await fetchAnimeGoPlayerContent(base, `/player/${animeId}`);
  if (!content) return null;
  let buttons = parseAnimeGoPlayerButtons(content);
  const epNum = Number(episode || 1);
  if (epNum > 1) {
    const episodeId = parseAnimeGoEpisodeIds(content).get(epNum);
    if (episodeId) {
      const epButtons = parseAnimeGoPlayerButtons(
        await fetchAnimeGoPlayerContent(base, `/player/videos/${episodeId}`),
      );
      if (epButtons.length > 0) buttons = epButtons;
    }
  }
  if (buttons.length === 0) return null;
  // Prefer a proper dub over subtitles-only entries; AniLibria first when present.
  const rank = (b) =>
    (/anilibria/i.test(b.label) ? 30 : 0) -
    (/субтитр|subtitle/i.test(b.label) ? 20 : 0);
  buttons.sort((a, b) => rank(b) - rank(a));
  const chosen = buttons[0];
  const embed = chosen.embed.startsWith('//') ? `https:${chosen.embed}` : chosen.embed;
  const url = embed.startsWith('/') ? `${base}${embed}` : embed;
  if (!/^https:[/][/]/i.test(url) || !/[/]cdn-iframe[/][0-9]+/i.test(url)) return null;
  return {
    id: `cvh-${animeId}`,
    name: `CVH · ${chosen.label}`,
    provider: 'cvh',
    kind: 'iframe',
    language: 'ru',
    languageLabel: 'Русский',
    url,
    translation: chosen.label,
  };
}

// The CVH playlist id is the Shikimori anime id, and plapi is an open API:
// reachable from serverless IPs where AnimeGO's DDoS-Guard rejects them.
// The returned AnimeGO embed is loaded by the viewer's browser, so its IP
// is the one the player ultimately talks to.
async function fetchCvhPlaylistSource({ type, title, originalTitle, year, season, episode, shikimoriId }) {
  const shikId = shikimoriId || await findShikimoriId({ title, originalTitle, year, season, type });
  if (!shikId) return null;
  const data = await fetchJson(
    `https://plapi.cdnvideohub.com/api/v1/player/sv/playlist?pub=747&aggr=mali&id=${encodeURIComponent(shikId)}`,
    { headers: { Referer: 'https://animego.org/', Accept: 'application/json' } },
    3500,
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!items.length) return null;
  const epNum = Number(episode || 1);
  const seasons = [...new Set(items.map((i) => Number(i.season || 1)))];
  let pool = items;
  if (seasons.length > 1) {
    const inSeason = items.filter((i) => Number(i.season || 1) === Number(season || 1));
    if (inSeason.length > 0) pool = inSeason;
  }
  let epPool = pool.filter((i) => Number(i.episode || 1) === epNum);
  if (epPool.length === 0) epPool = items.filter((i) => Number(i.episode || 1) === epNum);
  if (epPool.length === 0) return null;
  const rank = (i) =>
    (/anilibria/i.test(String(i.voiceStudio || '')) ? 30 : 0) -
    (/субтитр|subtitle/i.test(String(i.voiceType || '')) ? 20 : 0);
  const chosen = [...epPool].sort((a, b) => rank(b) - rank(a))[0];
  const studio = String(chosen.voiceStudio || '').trim();
  if (!studio) return null;
  const seasonSeg = Number(chosen.season || season || 1);
  return {
    id: `cvh-${shikId}`,
    name: `CVH · ${studio}`,
    provider: 'cvh',
    kind: 'iframe',
    language: 'ru',
    languageLabel: 'Русский',
    url: `https://animego.me/cdn-iframe/${shikId}/${seasonSeg}/${epNum}?dubbing=${encodeURIComponent(studio)}`,
    translation: studio,
    cvhVideoId: chosen.vkId != null ? String(chosen.vkId) : undefined,
  };
}

async function fetchCvhSource(query) {
  const viaPlaylist = await fetchCvhPlaylistSource(query).catch(() => null);
  if (viaPlaylist) return viaPlaylist;
  return fetchCvhAnimeGoSource(query).catch(() => null);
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
    if (season != null) urlObj.searchParams.set('season', String(season));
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

async function fetchText(url, options = {}, timeoutMs = 4000) {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function parseIsoDurationSeconds(iso) {
  if (!iso) return 0;
  const m = String(iso).match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  return Math.round(Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0));
}

function parseDashManifest(xml) {
  if (!xml || !xml.includes('<MPD')) {
    return { maxWidth: 0, maxHeight: 0, maxBandwidthBps: 0, durationSeconds: 0, hasRuAudio: false };
  }
  const durMatch = xml.match(/mediaPresentationDuration="([^"]+)"/i);
  const durationSeconds = parseIsoDurationSeconds(durMatch?.[1] || '');

  let hasRuAudio = false;
  for (const m of xml.matchAll(/<AdaptationSet\b[^>]*contentType="audio"[^>]*>/gi)) {
    const tag = m[0];
    const langMatch = tag.match(/\blang="([^"]+)"/i);
    if (langMatch && /^ru/i.test(langMatch[1])) {
      hasRuAudio = true;
      break;
    }
  }

  let maxWidth = 0;
  let maxHeight = 0;
  let maxBandwidthBps = 0;

  const videoBlock = xml.match(/<AdaptationSet\b[^>]*contentType="video"[^>]*>[\s\S]*?<\/AdaptationSet>/gi) || [];
  for (const block of videoBlock) {
    for (const rep of block.matchAll(/<Representation\b[^>]*>/gi)) {
      const attrs = rep[0];
      const w = Number(attrs.match(/\bwidth="(\d+)"/i)?.[1] || 0);
      const h = Number(attrs.match(/\bheight="(\d+)"/i)?.[1] || 0);
      const bw = Number(attrs.match(/\bbandwidth="(\d+)"/i)?.[1] || 0);
      if (w > maxWidth || (w === maxWidth && h > maxHeight)) {
        maxWidth = w;
        maxHeight = h;
        maxBandwidthBps = bw;
      } else if (h > maxHeight) {
        maxHeight = h;
        if (bw > maxBandwidthBps) maxBandwidthBps = bw;
      } else if (w === maxWidth && h === maxHeight && bw > maxBandwidthBps) {
        maxBandwidthBps = bw;
      }
    }
  }

  return { maxWidth, maxHeight, maxBandwidthBps, durationSeconds, hasRuAudio };
}

function parseHlsManifest(m3u8) {
  if (!m3u8 || !m3u8.includes('#EXTM3U')) {
    return { maxWidth: 0, maxHeight: 0, maxBandwidthBps: 0, hasRuAudio: false };
  }
  const hasRuAudio = /#EXT-X-MEDIA:TYPE=AUDIO[^\n]*LANGUAGE="ru/i.test(m3u8);
  let maxWidth = 0;
  let maxHeight = 0;
  let maxBandwidthBps = 0;

  for (const line of m3u8.split('\n')) {
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const w = Number(resMatch?.[1] || 0);
    const h = Number(resMatch?.[2] || 0);
    const bw = Number(bwMatch?.[1] || 0);
    if (w > maxWidth || (w === maxWidth && h > maxHeight)) {
      maxWidth = w;
      maxHeight = h;
      maxBandwidthBps = bw;
    } else if (h > maxHeight) {
      maxHeight = h;
      if (bw > maxBandwidthBps) maxBandwidthBps = bw;
    }
  }

  return { maxWidth, maxHeight, maxBandwidthBps, hasRuAudio };
}

const COLLAPS_NON_RU_RE =
  /^(?:delete|orig(?:inal)?|eng(?:\s*\.?\s*orig.*)?)$|(?:\bукр\b|україн|дубльований|новий канал|ictv|2\+2|1\+1|ledoyen\s*\(укр\))/i;
const COLLAPS_RU_STUDIO_RE =
  /рус|дублированный|дубляж|\bdub\b|lostfilm|hdrezka|кубик|red\s*head\s*sound|\brhs\b|tvshows|newstudio|jaskier|пифагор|flarrow|coldfilm|alexfilm|anilibria|anidub|tycoon|позитив|карусель|сербин|гаврилов|пучков|goblin|яроцкий|матвеев|визгунов|кузнецов|завгородний|рябов|ртр|нтв|fox|омикрон|живов|есарев|гланц|королева|королёва|bravo\s*records|linefilm|digi\s*media/i;

function classifyCollapsAudio(names) {
  const clean = (Array.isArray(names) ? names : [])
    .map((n) => String(n || '').trim())
    .filter((n) => Boolean(n) && n.toLowerCase() !== 'delete');

  const russianTracks = clean.filter((name) => {
    if (COLLAPS_NON_RU_RE.test(name)) return false;
    if (COLLAPS_RU_STUDIO_RE.test(name)) return true;
    return /[а-яё]{3,}/i.test(name);
  });

  const dubTrack = russianTracks.find((n) => /дубл/i.test(n));
  return {
    allTracks: clean,
    russianTracks,
    hasRussianAudio: russianTracks.length > 0,
    preferredTranslation: dubTrack || russianTracks[0] || clean[0] || '',
  };
}

function extractCollapsMediaEntry(html, { type, season, episode }) {
  const mkIdx = html.indexOf('makePlayer({');
  if (mkIdx < 0) return null;
  const snippet = html.slice(mkIdx);

  if (/blocked\s*:\s*true\b/i.test(snippet.slice(0, 500))) return null;

  if (type === 'series') {
    const seasonsIdx = snippet.indexOf('seasons:');
    if (seasonsIdx >= 0) {
      const arrStart = snippet.indexOf('[', seasonsIdx);
      if (arrStart >= 0) {
        let depth = 0;
        let inStr = false;
        let esc = false;
        let endIdx = -1;
        for (let i = arrStart; i < snippet.length; i++) {
          const ch = snippet[i];
          if (esc) {
            esc = false;
            continue;
          }
          if (ch === '\\' && inStr) {
            esc = true;
            continue;
          }
          if (ch === '"') {
            inStr = !inStr;
            continue;
          }
          if (inStr) continue;
          if (ch === '[') depth++;
          else if (ch === ']') {
            depth--;
            if (depth === 0) {
              endIdx = i + 1;
              break;
            }
          }
        }
        if (endIdx > arrStart) {
          try {
            const seasonsList = JSON.parse(snippet.slice(arrStart, endIdx));
            const targetSeason =
              seasonsList.find((s) => Number(s.season) === Number(season ?? 1));
            if (targetSeason && !targetSeason.blocked && Array.isArray(targetSeason.episodes)) {
              const targetEp =
                targetSeason.episodes.find((ep) => Number(ep.episode) === Number(episode ?? 1));
              if (targetEp) {
                return {
                  dashUrl: targetEp.dash || targetEp.dasha || '',
                  hlsUrl: targetEp.hls || '',
                  audioNames: targetEp.audio?.names || [],
                };
              }
            }
            return null;
          } catch {
            // fall through to regex extraction
          }
        }
      }
    }
  }

  const dashUrl =
    snippet.match(/\bdash\s*:\s*"([^"]+)"/)?.[1] ||
    snippet.match(/\bdasha\s*:\s*"([^"]+)"/)?.[1] ||
    '';
  const hlsUrl = snippet.match(/\bhls\s*:\s*"([^"]+)"/)?.[1] || '';
  const audioNamesRaw = snippet.match(/\baudio\s*:\s*\{\s*"?names"?\s*:\s*(\[[^\]]*\])/)?.[1];
  let audioNames = [];
  if (audioNamesRaw) {
    try {
      audioNames = JSON.parse(audioNamesRaw);
    } catch {
      audioNames = [];
    }
  }
  if (!dashUrl && !hlsUrl) return null;
  return { dashUrl, hlsUrl, audioNames };
}

async function fetchCollapsSource({ type, imdbId, season, episode, runtimeMinutes }) {
  if (!imdbId) return null;

  // Probe both embed hosts in parallel: sequentially waiting out a blocked
  // first host's timeout before trying the second doubled the worst case.
  const fromHost = async (host) => {
    const embedUrl =
      type === 'series'
        ? `${host}/embed/imdb/${encodeURIComponent(imdbId)}?season=${season ?? 1}&episode=${episode || 1}`
        : `${host}/embed/imdb/${encodeURIComponent(imdbId)}`;

    const html = await fetchText(embedUrl, { headers: { Referer: `${host}/` } }, 3800);
    if (!html) return null;

    const entry = extractCollapsMediaEntry(html, { type, season, episode });
    if (!entry) return null;

    const audioInfo = classifyCollapsAudio(entry.audioNames);
    const [dashXml, hlsM3u8] = await Promise.all([
      entry.dashUrl ? fetchText(entry.dashUrl, { headers: { Referer: `${host}/` } }, 3500) : Promise.resolve(null),
      entry.hlsUrl ? fetchText(entry.hlsUrl, { headers: { Referer: `${host}/` } }, 3500) : Promise.resolve(null),
    ]);

    const dashInfo = parseDashManifest(dashXml);
    const hlsInfo = parseHlsManifest(hlsM3u8);

    const maxWidth = Math.max(dashInfo.maxWidth, hlsInfo.maxWidth);
    const maxHeight = Math.max(dashInfo.maxHeight, hlsInfo.maxHeight);
    const bestBw =
      dashInfo.maxWidth >= hlsInfo.maxWidth && dashInfo.maxHeight >= hlsInfo.maxHeight
        ? dashInfo.maxBandwidthBps || hlsInfo.maxBandwidthBps
        : hlsInfo.maxBandwidthBps || dashInfo.maxBandwidthBps;

    const videoBitrateMbps = bestBw > 0 ? Number((bestBw / 1_000_000).toFixed(1)) : 0;
    const hasFullHd = maxWidth >= 1900 || maxHeight >= 1000;
    const isHd = maxWidth >= 1260 || maxHeight >= 700;
    const qualityLabel = hasFullHd ? '1080p' : isHd ? '720p' : maxHeight > 0 ? `${maxHeight}p` : '';

    const hasRussianAudio = audioInfo.hasRussianAudio || dashInfo.hasRuAudio || hlsInfo.hasRuAudio;
    const expectedSec = Number(runtimeMinutes || 0) * 60;
    const durationOk =
      type !== 'movie' ||
      expectedSec < 2400 ||
      dashInfo.durationSeconds === 0 ||
      dashInfo.durationSeconds >= expectedSec * 0.55;

    const verifiedByManifest = Boolean(hasRussianAudio && hasFullHd && durationOk);
    const transportTag =
      dashInfo.maxWidth >= 1900 || dashInfo.maxHeight >= 1000
        ? `DASH ${qualityLabel}${videoBitrateMbps ? ` · ${videoBitrateMbps} Мбит/с` : ''}`
        : qualityLabel
        ? `${dashInfo.maxHeight > 0 ? 'DASH' : 'HLS'} ${qualityLabel}`
        : '';

    const translationText = [audioInfo.preferredTranslation || (hasRussianAudio ? 'Русская озвучка' : 'Оригинал'), transportTag]
      .filter(Boolean)
      .join(' · ');

    const nameParts = ['Collaps'];
    if (qualityLabel) nameParts.push(qualityLabel);
    nameParts.push(hasRussianAudio ? 'Русский' : 'Оригинал');

    return {
      id: `collaps-${imdbId}`,
      name: `${nameParts[0]} (${nameParts.slice(1).join(' · ')})`,
      provider: 'collaps',
      kind: 'iframe',
      language: hasRussianAudio ? 'ru' : 'orig',
      languageLabel: hasRussianAudio ? 'Русский' : 'Оригинал',
      url: embedUrl,
      translation: translationText,
      maxHeight: hasFullHd && maxHeight < 1080 ? 1080 : maxHeight,
      maxWidth,
      hlsMaxHeight: hlsInfo.maxHeight,
      dashMaxHeight: dashInfo.maxHeight,
      videoBitrateMbps,
      hasRussianAudio,
      hasFullHd,
      verifiedByManifest,
      durationSeconds: dashInfo.durationSeconds,
    };
  };

  const results = await Promise.all(COLLAPS_EMBED_HOSTS.map(fromHost));
  return results.find(Boolean) ?? null;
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
    const lowerLabel = label.toLowerCase();
    sources.push({
      id: `kinobox-${lowerLabel}`,
      name: `${label} (Русский)`,
      provider: lowerLabel.includes('alloha')
        ? 'alloha'
        : lowerLabel.includes('collaps')
        ? 'collaps'
        : 'kinobox',
      kind: 'iframe',
      language: 'ru',
      languageLabel: 'Русский',
      url: normalizedUrl,
      translation: ruTranslation?.name || 'Русская озвучка',
    });
  }
  return sources;
}

async function lookupImdbId(type, tmdbId) {
  if (!(tmdbId > 0)) return '';
  const endpoint = type === 'movie' ? 'movie' : 'tv';
  const ext = await fetchJson(
    `${TMDB_BASE}/${endpoint}/${tmdbId}/external_ids?api_key=${TMDB_API_KEY}`,
    {},
    2200
  );
  return ext?.imdb_id || '';
}

export default async function russianPlayers(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const type = u.searchParams.get('type') === 'series' ? 'series' : 'movie';
  const tmdbId = Number(u.searchParams.get('tmdbId') || 0);
  let imdbId = u.searchParams.get('imdbId') || '';
  let title = u.searchParams.get('title') || '';
  let originalTitle = u.searchParams.get('originalTitle') || '';
  let year = u.searchParams.get('year') || '';
  const season = Number(u.searchParams.get('season') || 1);
  // Сезон-сиквел: для title-зависимых провайдеров (Kodik/AniLibria/AnimeVost)
  // подменяем название/год на внешнюю запись продолжения. TMDB/IMDb и сезон
  // не трогаем — Collaps/Alloha по ним сезон 2 уже отдают правильно.
  const merged = type === 'series' ? mergedSeasonSource(tmdbId, season) : null;
  if (merged) {
    title = merged.title;
    originalTitle = merged.originalTitle;
    year = merged.year;
  }
  const episode = Number(u.searchParams.get('episode') || 1);
  const runtimeMinutes = Number(u.searchParams.get('runtime') || 0);
  const isAnime = u.searchParams.get('isAnime') === '1';
  const preferredOnly = u.searchParams.get('preferred') === '1';

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=900');

  if (!tmdbId && !title && !imdbId) {
    res.statusCode = 400;
    return res.end('{"sources":[]}');
  }

  // CVH is the primary anime player: a dedicated first request (search +
  // player page only) instead of the multi-provider search.
  if (isAnime && u.searchParams.get('provider') === 'cvh') {
    const cvh = await fetchCvhSource({ type, title, originalTitle, year, season, episode, shikimoriId: merged?.shikimoriId || null }).catch(() => null);
    if (!cvh) res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ sources: cvh ? [cvh] : [] }));
  }

  // A dedicated first request avoids starting the multi-provider search.
  if (type === 'series' && isAnime && u.searchParams.get('provider') === 'kodik') {
    if (!imdbId) imdbId = await lookupImdbId(type, tmdbId);
    const query = {type, title, originalTitle, year, season, episode, imdbId, shikimoriId: merged?.shikimoriId || null};
    const quick = await fetchKodikPlayer({...query, isAnime:false, token:cachedKodikToken}).catch(() => null);
    const kodik = quick || await fetchKodikPlayer({...query, isAnime:true}).catch(() => null);
    if (!kodik) res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({sources:kodik ? [kodik] : []}));
  }

  // TMDB-based sources can respond while the external ID is still being fetched.
  const searchStartedAt = Date.now();
  const allohaTask = fetchAllohaSource({ type, tmdbId, imdbId, season, episode }).catch(() => null);
  const kinoboxTask = preferredOnly && tmdbId
    ? fetchKinoboxSources({ tmdbId, imdbId, title }).catch(() => []) : null;
  if (!imdbId) imdbId = await lookupImdbId(type, tmdbId);

  // Answer with whatever finished within the budget instead of waiting for
  // the slowest provider: Kodik/AniLibria retry chains alone could hold the
  // response hostage for well over ten seconds while Collaps was ready.
  const PROVIDER_BUDGET_MS = 6000;
  const settled = { collaps: null, kodik: null, cvh: null, anilibria: [], animevost: null, alloha: null, kinobox: [] };
  const track = async (key, task) => {
    try { settled[key] = await task; } catch { /* keep the empty default */ }
  };
  const tasks = [
    track('collaps', !isAnime || preferredOnly
      ? fetchCollapsSource({ type, imdbId, season, episode, runtimeMinutes }).catch(() => null)
      : null),
    track('kodik', preferredOnly ? null : fetchKodikPlayer({ type, imdbId, title, originalTitle, year, season, episode, isAnime, shikimoriId: merged?.shikimoriId || null })),
    track('cvh', !preferredOnly && isAnime
      ? fetchCvhSource({ type, title, originalTitle, year, season, episode, shikimoriId: merged?.shikimoriId || null }).catch(() => null)
      : null),
    track('anilibria', !preferredOnly && isAnime
      ? fetchAniLibriaSources({ type, title, originalTitle, year, season, episode, runtimeMinutes })
      : []),
    track('animevost', !preferredOnly && isAnime
      ? fetchAnimeVostSource({ type, title, originalTitle, season, episode })
      : null),
    track('alloha', allohaTask),
    track('kinobox', kinoboxTask ?? fetchKinoboxSources({ tmdbId, imdbId, title }).catch(() => [])),
  ];
  const remainingMs = Math.max(0, PROVIDER_BUDGET_MS - (Date.now() - searchStartedAt));
  let budgetTimer;
  await Promise.race([
    Promise.all(tasks),
    new Promise((resolve) => { budgetTimer = setTimeout(resolve, remainingMs); }),
  ]);
  clearTimeout(budgetTimer);
  const { collaps, kodik, cvh, anilibria, animevost, alloha, kinobox } = settled;

  const raw = preferredOnly ? [collaps, alloha, ...kinobox].filter(s => s && (s.provider === "collaps" || s.provider === "alloha")) : isAnime
    ? [
        kodik,
        cvh,
        ...(Array.isArray(anilibria) ? anilibria : []),
        animevost,
        collaps,
        alloha,
        ...(Array.isArray(kinobox) ? kinobox : []),
      ].filter(Boolean)
    : [
        ...(collaps?.verifiedByManifest ? [collaps] : []),
        alloha,
        ...(Array.isArray(kinobox) ? kinobox : []),
        ...(!collaps?.verifiedByManifest && collaps ? [collaps] : []),
        kodik,
      ].filter(Boolean);

  // Deduplicate by URL and prefer single Kodik/Collaps entry (keeping verified Collaps first)
  const seenUrls = new Set();
  let hasKodik = false;
  let hasCvh = false;
  let hasCollaps = false;
  const sources = [];
  for (const s of raw) {
    if (seenUrls.has(s.url)) continue;
    if (s.provider === 'kodik') {
      if (hasKodik) continue;
      hasKodik = true;
    }
    if (s.provider === 'cvh') {
      if (hasCvh) continue;
      hasCvh = true;
    }
    if (s.provider === 'collaps') {
      if (hasCollaps) continue;
      hasCollaps = true;
    }
    seenUrls.add(s.url);
    sources.push(s);
  }

  return res.end(JSON.stringify({ sources }));
}
