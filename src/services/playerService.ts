import supabase from '@/lib/supabase';
import { TMDB_API_KEY, TMDB_BASE_URL } from '@/utils/tmdbApi';
import { applyMergedSeason } from '@/utils/mergedSeasons';

export type PlayerLanguage = 'ru' | 'orig';

export interface StreamQualityOption {
  label: string;
  url: string;
}

export interface PlayerSource {
  id: string;
  name: string;
  provider:
    | 'collaps'
    | 'anilibria'
    | 'kodik'
    | 'cvh'
    | 'animevost'
    | 'collaps'
    | 'vibix'
    | 'alloha'
    | 'kinobox'
    | 'vixsrc'
    | 'vidsrc'
    | 'vidlink'
    | '2embed'
    | 'smashystream';
  kind: 'hls' | 'mp4' | 'iframe';
  language: PlayerLanguage;
  languageLabel: string;
  /** Primary stream or iframe URL */
  url: string;
  /** Available resolutions if kind === 'hls' or 'mp4' */
  qualities?: StreamQualityOption[];
  translation?: string;
  maxHeight?: number;
  maxWidth?: number;
  hlsMaxHeight?: number;
  dashMaxHeight?: number;
  videoBitrateMbps?: number;
  hasRussianAudio?: boolean;
  cvhVideoId?: string;
  hasFullHd?: boolean;
  verifiedByManifest?: boolean;
  durationSeconds?: number;
}

export interface PlayerResolution {
  sources: PlayerSource[];
  defaultSource: PlayerSource;
  hasRussianAudio: boolean;
  isOriginalRussian: boolean;
  russianUnavailableNotice: string | null;
  imdbId: string | null;
  runtimeSeconds: number;
}

interface MediaQuery {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
  isAnimeHint?: boolean;
  premium?: boolean;
  requireRussianHd?: boolean;
  excludeKodik?: boolean;
  excludeCvh?: boolean;
}

const ANILIBERTY_BASE = 'https://aniliberty.top/api/v1';
const KODIK_PUBLIC_TOKEN = '447d179e875efe44217f20d1ee2146be';

const normalizeTitle = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const SPINOFF_WORDS =
  /\b(break\s*time|перерыв|chibi|чиби|petit|mini|мини|special|спешл|спэшл|ova|oad|ona|pv|recap|рекап|summary)\b/i;

const titlesMatch = (a: string, b: string): boolean => {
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
  return common / Math.max(wordsA.length, wordsB.size) >= 0.7;
};

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500, init?: RequestInit): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTmdbPlaybackMeta(mediaType: 'movie' | 'series', tmdbId: number) {
  const endpoint = mediaType === 'movie' ? 'movie' : 'tv';
  const [details, external] = await Promise.all([
    fetchJsonWithTimeout<{
      original_language?: string;
      origin_country?: string[];
      genres?: Array<{ id: number; name: string }>;
      spoken_languages?: Array<{ iso_639_1: string }>;
      runtime?: number;
      episode_run_time?: number[];
    }>(`${TMDB_BASE_URL}/${endpoint}/${tmdbId}?api_key=${TMDB_API_KEY}&language=ru-RU`, 4500),
    fetchJsonWithTimeout<{ imdb_id?: string | null }>(
      `${TMDB_BASE_URL}/${endpoint}/${tmdbId}/external_ids?api_key=${TMDB_API_KEY}`,
      4500
    ),
  ]);

  const originalLanguage = details?.original_language || '';
  const isOriginalRussian =
    originalLanguage === 'ru' ||
    Boolean(details?.spoken_languages?.some((l) => l.iso_639_1 === 'ru' && originalLanguage === 'ru'));
  const genreIds = new Set((details?.genres || []).map((g) => g.id));
  const isAnime =
    genreIds.has(16) &&
    (originalLanguage === 'ja' || (details?.origin_country || []).includes('JP'));

  const runtimeMinutes =
    details?.runtime || details?.episode_run_time?.[0] || (mediaType === 'movie' ? 105 : 24);

  return {
    imdbId: external?.imdb_id || null,
    originalLanguage,
    isOriginalRussian,
    isAnime,
    runtimeSeconds: runtimeMinutes * 60,
  };
}

export async function fetchServerRussianPlayers(
  query: MediaQuery,
  imdbId: string | null,
  isAnime: boolean,
  runtimeSeconds: number,
  preferredOnly: boolean | 'kodik' | 'cvh' = false
): Promise<PlayerSource[] | null> {
  query = applyMergedSeason(query);
  const params = new URLSearchParams({
    type: query.mediaType,
    tmdbId: String(query.tmdbId),
    title: query.title || '',
    originalTitle: query.originalTitle || '',
    year: query.year || '',
    season: String(query.season ?? 1),
    episode: String(query.episode || 1),
    runtime: String(Math.round(runtimeSeconds / 60)),
    isAnime: isAnime ? '1' : '0',
  });
  if (imdbId) params.set('imdbId', imdbId);
  if (preferredOnly === 'kodik') params.set('provider', 'kodik');
  else if (preferredOnly === 'cvh') params.set('provider', 'cvh');
  else if (preferredOnly) params.set('preferred', '1');

  const data = await fetchJsonWithTimeout<{ sources?: PlayerSource[] }>(
    `/api/russian-players?${params.toString()}`,
    // The preferred (Collaps/Alloha) race must settle well inside the 10s
    // player budget; the dedicated Kodik/CVH anime lookups keep longer windows.
    preferredOnly === 'kodik' ? 11000 : preferredOnly === 'cvh' ? 9000 : preferredOnly ? 8000 : 6500
  );
  if (!data || !Array.isArray(data.sources)) return null;
  return data.sources;
}

interface AniLibertySearchItem {
  id: number;
  type?: { value?: string };
  year?: number;
  name?: { main?: string; english?: string | null; alternative?: string | null };
}

interface AniLibertyEpisode {
  id: string;
  ordinal: number;
  duration?: number | null;
  name?: string | null;
  hls_480?: string | null;
  hls_720?: string | null;
  hls_1080?: string | null;
}

interface AniLibertyRelease {
  id: number;
  external_player?: string | null;
  episodes?: AniLibertyEpisode[];
}

async function fetchAniLibertySources(query: MediaQuery, runtimeSeconds: number): Promise<PlayerSource[]> {
  query = applyMergedSeason(query);
  const candidates = [query.title, query.originalTitle].filter((v): v is string => Boolean(v?.trim()));
  if (candidates.length === 0) return [];

  const searchTerm =
    query.mediaType === 'series' && query.season && query.season > 1
      ? `${candidates[0]} ${query.season}`
      : candidates[0];

  let results = await fetchJsonWithTimeout<AniLibertySearchItem[]>(
    `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(searchTerm)}`,
    4500
  );

  if ((!results || results.length === 0) && searchTerm !== candidates[0]) {
    results = await fetchJsonWithTimeout<AniLibertySearchItem[]>(
      `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(candidates[0])}`,
      4500
    );
  }

  if ((!results || results.length === 0) && candidates[1]) {
    results = await fetchJsonWithTimeout<AniLibertySearchItem[]>(
      `${ANILIBERTY_BASE}/app/search/releases?query=${encodeURIComponent(candidates[1])}`,
      4500
    );
  }

  if (!results || results.length === 0) return [];

  const wantedType = query.mediaType === 'movie' ? 'MOVIE' : 'TV';
  const scored = results
    .map((item) => {
      const names = [item.name?.main, item.name?.english, item.name?.alternative].filter(
        (n): n is string => Boolean(n)
      );
      const matched = candidates.some((c) => names.some((n) => titlesMatch(c, n)));
      if (!matched) return null;
      let score = 10;
      if (item.type?.value === wantedType) score += 5;
      if (query.year && item.year && String(item.year) === String(query.year)) score += 4;
      if (query.mediaType === 'series' && query.season && query.season > 1) {
        const hasSeasonNum = names.some((n) => new RegExp(`\\b${query.season}\\b`).test(n));
        if (hasSeasonNum) score += 6;
      }
      return { item, score };
    })
    .filter((x): x is { item: AniLibertySearchItem; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.item;
  if (!best) return [];

  const release = await fetchJsonWithTimeout<AniLibertyRelease>(
    `${ANILIBERTY_BASE}/anime/releases/${best.id}`,
    5000
  );
  if (!release) return [];

  const sources: PlayerSource[] = [];
  const targetEpNum = query.mediaType === 'movie' ? 1 : query.episode || 1;
  const ep =
    release.episodes?.find((e) => e.ordinal === targetEpNum) ||
    (query.mediaType === 'movie' ? release.episodes?.[0] : undefined);

  if (ep) {
    if (runtimeSeconds >= 900 && ep.duration && ep.duration > 0 && ep.duration < 480) {
      return [];
    }
    const qualities: StreamQualityOption[] = [];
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
    if (query.mediaType === 'series') {
      if (query.season) urlObj.searchParams.set('season', String(query.season));
      if (query.episode) urlObj.searchParams.set('episode', String(query.episode));
    }
    urlObj.searchParams.set('translations', 'true');
    sources.push({
      id: `kodik-${release.id}`,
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

export async function loadKodikEpisode(query: MediaQuery & {mediaType:'series'}) {
  const results = await fetchServerRussianPlayers(query, null, true, 0, 'kodik');
  // Static builds may not have the server endpoint. Stay on Kodik even there.
  const source = results === null
    ? await fetchKodikDirectSource(query, null)
    : results.find(item => item.provider === 'kodik' && item.kind === 'iframe');
  return source && /^https:\/\//i.test(source.url) ? source : null;
}

interface ShikimoriSearchItem {
  id: number;
  name?: string;
  russian?: string | null;
  kind?: string;
  aired_on?: string | null;
}

async function findShikimoriIdDirect(query: MediaQuery): Promise<string | null> {
  const candidates = [query.originalTitle, query.title].filter((v): v is string => Boolean(v?.trim()));
  if (candidates.length === 0) return null;
  const queries: string[] = [];
  if ((query.season ?? 1) > 1) queries.push(`${candidates[0]} ${query.season}`);
  queries.push(...candidates);
  const results = await Promise.all([...new Set(queries)].map(async (q) => {
    const data = await fetchJsonWithTimeout<ShikimoriSearchItem[]>(
      `https://shikimori.io/api/animes?search=${encodeURIComponent(q)}&limit=6`,
      3500,
    );
    return Array.isArray(data) ? data : [];
  }));
  // Mirror of the server scoring: later seasons are separate records with
  // suffixed names, so strict matching alone always finds season 1.
  const seasonNum = Number(query.season || 1);
  const roman = ({ 2: 'ii', 3: 'iii', 4: 'iv', 5: 'v', 6: 'vi' } as Record<number, string>)[seasonNum];
  const hasSeasonToken = (names: string[]) => {
    if (seasonNum <= 1) return false;
    return names.some((n) => normalizeTitle(n).split(' ').some((tok) =>
      tok === String(seasonNum) || tok === roman || new RegExp(`^${seasonNum}(st|nd|rd|th)$`).test(tok)));
  };
  const franchiseMatch = (c: string, n: string) => {
    if (titlesMatch(c, n)) return true;
    if (seasonNum <= 1) return false;
    const itemTokens = new Set(normalizeTitle(n).split(' '));
    const candidateTokens = normalizeTitle(c).split(' ').filter((w) => w.length > 2);
    return candidateTokens.length > 0 && candidateTokens.every((w) => itemTokens.has(w));
  };
  const scored = results.flat().map((item) => {
    if (['pv', 'cm', 'music'].includes(String(item.kind || ''))) return null;
    const names = [item.name, item.russian].filter((v): v is string => Boolean(v));
    if (!candidates.some((c) => names.some((n) => franchiseMatch(c, n)))) return null;
    let score = 10;
    if (query.mediaType === 'series' && item.kind === 'tv') score += 6;
    if (query.mediaType === 'movie' && item.kind === 'movie') score += 5;
    const airedYear = item.aired_on ? Number(String(item.aired_on).slice(0, 4)) : 0;
    if (query.year && airedYear === Number(query.year)) score += 4;
    if (seasonNum > 1) {
      if (hasSeasonToken(names)) score += 12;
      else if (airedYear && query.year && airedYear > Number(query.year)) score += Math.min(6, airedYear - Number(query.year));
      if (names.some((n) => candidates.some((c) => normalizeTitle(n) === normalizeTitle(c)))) score -= 4;
    }
    return { id: String(item.id), score, airedYear };
  }).filter((x): x is { id: string; score: number; airedYear: number } => Boolean(x));
  scored.sort((a, b) => b.score - a.score || b.airedYear - a.airedYear);
  return scored[0]?.id ?? null;
}

async function fetchCvhDirectSource(query: MediaQuery): Promise<PlayerSource | null> {
  // Merged seasons (e.g. Clannad S2 = After Story) have their own Shikimori
  // record: without this the direct path always resolved season 1.
  query = applyMergedSeason(query);
  // The CVH playlist id is the Shikimori anime id; plapi is open and CORS-enabled.
  const shikId = await findShikimoriIdDirect(query);
  if (!shikId) return null;
  const data = await fetchJsonWithTimeout<{
    items?: Array<{ season?: number; episode?: number; voiceStudio?: string; voiceType?: string; vkId?: string | number }>;
  }>(
    `https://plapi.cdnvideohub.com/api/v1/player/sv/playlist?pub=747&aggr=mali&id=${encodeURIComponent(shikId)}`,
    3500,
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  if (items.length === 0) return null;
  const epNum = query.episode || 1;
  const seasons = [...new Set(items.map((i) => Number(i.season || 1)))];
  let pool = items;
  if (seasons.length > 1) {
    const inSeason = items.filter((i) => Number(i.season || 1) === Number(query.season || 1));
    if (inSeason.length > 0) pool = inSeason;
  }
  let epPool = pool.filter((i) => Number(i.episode || 1) === epNum);
  if (epPool.length === 0) epPool = items.filter((i) => Number(i.episode || 1) === epNum);
  if (epPool.length === 0) return null;
  const rank = (i: (typeof items)[number]) =>
    (/anilibria/i.test(String(i.voiceStudio || '')) ? 30 : 0) -
    (/субтитр|subtitle/i.test(String(i.voiceType || '')) ? 20 : 0);
  const chosen = [...epPool].sort((a, b) => rank(b) - rank(a))[0];
  const studio = String(chosen.voiceStudio || '').trim();
  if (!studio) return null;
  return {
    id: `cvh-${shikId}`,
    name: `CVH · ${studio}`,
    provider: 'cvh',
    kind: 'iframe',
    language: 'ru',
    languageLabel: 'Русский',
    url: `https://animego.me/cdn-iframe/${shikId}/${Number(chosen.season || query.season || 1)}/${epNum}?dubbing=${encodeURIComponent(studio)}`,
    translation: studio,
    cvhVideoId: chosen.vkId != null ? String(chosen.vkId) : undefined,
  };
}

export async function loadCvhEpisode(query: MediaQuery & {mediaType:'series'}) {
  // Browser first: AnimeGO pages reject serverless IPs (DDoS-Guard), while
  // Shikimori/plapi are CORS-open and reachable from the viewer directly.
  // The server aggregator (Shikimori->plapi, then AnimeGO) is the fallback.
  const direct = await fetchCvhDirectSource(query).catch(() => null);
  if (direct) return direct;
  const results = await fetchServerRussianPlayers(query, null, true, 0, 'cvh');
  const source = results?.find(item => item.provider === 'cvh' && item.kind === 'iframe');
  return source && source.url.toLowerCase().startsWith('https://') ? source : null;
}

export interface SkipInterval {
  start: number;
  end: number;
  type: 'op' | 'ed';
}

const skipTimesCache = new Map<string, SkipInterval[]>();

/** AniSkip opening/ending intervals for an anime episode (MAL id = Shikimori id). */
export async function fetchSkipTimes(query: {
  title?: string;
  originalTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
  malId?: string;
}): Promise<SkipInterval[]> {
  const episode = Math.max(1, Number(query.episode || 1));
  const cacheKey = `${query.originalTitle || query.title || ''}|${query.season || 1}|${episode}|${query.year || ''}`;
  const cached = skipTimesCache.get(cacheKey);
  if (cached) return cached;
  try {
    const malId = query.malId || await findShikimoriIdDirect({
      mediaType: 'series', tmdbId: 0,
      title: query.title || '', originalTitle: query.originalTitle,
      year: query.year, season: query.season, episode,
    });
    if (!malId) return [];
    const data = await fetchJsonWithTimeout<{
      found?: boolean;
      results?: Array<{
        interval?: { start_time?: number; end_time?: number };
        skip_type?: string;
      }>;
    }>(
      `https://api.aniskip.com/v1/skip-times/${malId}/${episode}?types=op&types=ed`,
      4000,
    );
    if (!data?.found || !Array.isArray(data.results)) return [];
    const intervals = data.results
      .map((r) => ({
        start: Number(r.interval?.start_time),
        end: Number(r.interval?.end_time),
        type: (r.skip_type === 'ed' ? 'ed' : 'op') as 'op' | 'ed',
      }))
      .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start);
    skipTimesCache.set(cacheKey, intervals);
    return intervals;
  } catch {
    return [];
  }
}

async function fetchKodikDirectSource(
  query: MediaQuery,
  imdbId: string | null
): Promise<PlayerSource | null> {
  query = applyMergedSeason(query);
  const attempts: Array<Record<string, string>> = [];
  if (imdbId) attempts.push({ imdbID: imdbId });
  if (query.title) attempts.push({ title: query.title, ...(query.year ? { year: query.year } : {}) });
  if (query.originalTitle && query.originalTitle !== query.title) {
    attempts.push({ title: query.originalTitle, ...(query.year ? { year: query.year } : {}) });
  }

  for (const base of attempts) {
    const params = new URLSearchParams({ token: KODIK_PUBLIC_TOKEN, ...base });
    if (query.mediaType === 'series') {
      params.set('season', String(query.season ?? 1));
      params.set('episode', String(query.episode || 1));
    }
    const data = await fetchJsonWithTimeout<{ found?: boolean; link?: string; translation?: string }>(
      `https://v1.kod-api.com/get-player?${params.toString()}`,
      4500
    );
    if (data?.found && data?.link) {
      const rawUrl = data.link.startsWith('//') ? `https:${data.link}` : data.link;
      const urlObj = new URL(rawUrl);
      urlObj.searchParams.set('translations', 'true');
      if (query.mediaType === 'series') {
        if (query.season != null) urlObj.searchParams.set('season', String(query.season));
        if (query.episode) urlObj.searchParams.set('episode', String(query.episode));
      }
      return {
        id: `kodik-direct-${imdbId || query.tmdbId}`,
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

const COLLAPS_EMBED_HOSTS = ['https://api.embr.ws', 'https://api.delivemb.ws'];
const COLLAPS_NON_RU_RE =
  /^(?:delete|orig(?:inal)?|eng(?:\s*\.?\s*orig.*)?)$|(?:\bукр\b|україн|дубльований|новий канал|ictv|2\+2|1\+1|ledoyen\s*\(укр\))/i;
const COLLAPS_RU_STUDIO_RE =
  /рус|дублированный|дубляж|\bdub\b|lostfilm|hdrezka|кубик|red\s*head\s*sound|\brhs\b|tvshows|newstudio|jaskier|пифагор|flarrow|coldfilm|alexfilm|anilibria|anidub|tycoon|позитив|карусель|сербин|гаврилов|пучков|goblin|яроцкий|матвеев|визгунов|кузнецов|завгородний|рябов|ртр|нтв|fox|омикрон|живов|есарев|гланц|королева|королёва|bravo\s*records|linefilm|digi\s*media/i;

async function fetchTextWithTimeout(url: string, timeoutMs = 4000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseIsoDurationSeconds(iso: string): number {
  if (!iso) return 0;
  const m = String(iso).match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  return Math.round(Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0));
}

function parseDashManifest(xml: string | null) {
  if (!xml || !xml.includes('<MPD')) {
    return { maxWidth: 0, maxHeight: 0, maxBandwidthBps: 0, durationSeconds: 0, hasRuAudio: false };
  }
  const durMatch = xml.match(/mediaPresentationDuration="([^"]+)"/i);
  const durationSeconds = parseIsoDurationSeconds(durMatch?.[1] || '');

  let hasRuAudio = false;
  for (const m of xml.matchAll(/<AdaptationSet\b[^>]*contentType="audio"[^>]*>/gi)) {
    const langMatch = m[0].match(/\blang="([^"]+)"/i);
    if (langMatch && /^ru/i.test(langMatch[1])) {
      hasRuAudio = true;
      break;
    }
  }

  let maxWidth = 0;
  let maxHeight = 0;
  let maxBandwidthBps = 0;
  const videoBlocks = xml.match(/<AdaptationSet\b[^>]*contentType="video"[^>]*>[\s\S]*?<\/AdaptationSet>/gi) || [];
  for (const block of videoBlocks) {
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

function parseHlsManifest(m3u8: string | null) {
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

function extractCollapsMediaEntry(
  html: string,
  mediaType: 'movie' | 'series',
  season?: number,
  episode?: number
): { dashUrl: string; hlsUrl: string; audioNames: string[] } | null {
  const mkIdx = html.indexOf('makePlayer({');
  if (mkIdx < 0) return null;
  const snippet = html.slice(mkIdx);

  if (/blocked\s*:\s*true\b/i.test(snippet.slice(0, 500))) return null;

  if (mediaType === 'series') {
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
            const seasonsList = JSON.parse(snippet.slice(arrStart, endIdx)) as Array<{
              season?: number;
              blocked?: boolean;
              episodes?: Array<{
                episode?: string | number;
                dash?: string;
                dasha?: string;
                hls?: string;
                audio?: { names?: string[] };
              }>;
            }>;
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
            // fall through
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
  let audioNames: string[] = [];
  if (audioNamesRaw) {
    try {
      audioNames = JSON.parse(audioNamesRaw) as string[];
    } catch {
      audioNames = [];
    }
  }
  if (!dashUrl && !hlsUrl) return null;
  return { dashUrl, hlsUrl, audioNames };
}

async function fetchCollapsDirectSource(
  query: MediaQuery,
  imdbId: string | null,
  runtimeSeconds: number
): Promise<PlayerSource | null> {
  if (!imdbId) return null;

  // Probe both embed hosts in parallel: sequentially waiting out a blocked
  // first host's timeout before trying the second doubled the worst case.
  const fromHost = async (host: string): Promise<PlayerSource | null> => {
    const embedUrl =
      query.mediaType === 'series'
        ? `${host}/embed/imdb/${encodeURIComponent(imdbId)}?season=${query.season ?? 1}&episode=${query.episode || 1}`
        : `${host}/embed/imdb/${encodeURIComponent(imdbId)}`;

    const html = await fetchTextWithTimeout(embedUrl, 3000);
    if (!html) return null;

    const entry = extractCollapsMediaEntry(html, query.mediaType, query.season, query.episode);
    if (!entry) return null;

    const cleanTracks = (Array.isArray(entry.audioNames) ? entry.audioNames : [])
      .map((n) => String(n || '').trim())
      .filter((n) => Boolean(n) && n.toLowerCase() !== 'delete');

    const russianTracks = cleanTracks.filter((name) => {
      if (COLLAPS_NON_RU_RE.test(name)) return false;
      if (COLLAPS_RU_STUDIO_RE.test(name)) return true;
      return /[а-яё]{3,}/i.test(name);
    });

    const preferredTranslation =
      russianTracks.find((n) => /дубл/i.test(n)) || russianTracks[0] || cleanTracks[0] || '';

    const [dashXml, hlsM3u8] = await Promise.all([
      entry.dashUrl ? fetchTextWithTimeout(entry.dashUrl, 3000) : Promise.resolve(null),
      entry.hlsUrl ? fetchTextWithTimeout(entry.hlsUrl, 3000) : Promise.resolve(null),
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

    const hasRussianAudio = russianTracks.length > 0 || dashInfo.hasRuAudio || hlsInfo.hasRuAudio;
    const durationOk =
      query.mediaType !== 'movie' ||
      runtimeSeconds < 2400 ||
      dashInfo.durationSeconds === 0 ||
      dashInfo.durationSeconds >= runtimeSeconds * 0.55;

    const verifiedByManifest = Boolean(hasRussianAudio && hasFullHd && durationOk);
    const transportTag =
      dashInfo.maxWidth >= 1900 || dashInfo.maxHeight >= 1000
        ? `DASH ${qualityLabel}${videoBitrateMbps ? ` · ${videoBitrateMbps} Мбит/с` : ''}`
        : qualityLabel
        ? `${dashInfo.maxHeight > 0 ? 'DASH' : 'HLS'} ${qualityLabel}`
        : '';

    const translationText = [
      preferredTranslation || (hasRussianAudio ? 'Русская озвучка' : 'Оригинал'),
      transportTag,
    ]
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
  return results.find((s): s is PlayerSource => Boolean(s)) ?? null;
}

function buildInternationalEmbeds(query: MediaQuery, isOriginalRussian: boolean): PlayerSource[] {
  const langTag: PlayerLanguage = isOriginalRussian ? 'ru' : 'orig';
  const langLabel = isOriginalRussian ? 'Русский (оригинал)' : 'Оригинал / Субтитры';
  const s = query.season || 1;
  const e = query.episode || 1;

  const vidsrcUrl =
    query.mediaType === 'movie'
      ? `https://vidsrc.to/embed/movie/${query.tmdbId}`
      : `https://vidsrc.to/embed/tv/${query.tmdbId}/${s}/${e}`;

  const vidlinkUrl =
    query.mediaType === 'movie'
      ? `https://vidlink.pro/movie/${query.tmdbId}?primaryColor=ffffff&autoplay=false`
      : `https://vidlink.pro/tv/${query.tmdbId}/${s}/${e}?primaryColor=ffffff&autoplay=false`;

  const nontongoUrl =
    query.mediaType === 'movie'
      ? `https://www.nontongo.win/embed/movie/${query.tmdbId}`
      : `https://www.nontongo.win/embed/tv/${query.tmdbId}/${s}/${e}`;

  const vixsrcUrl =
    query.mediaType === 'movie'
      ? `https://vixsrc.to/movie/${query.tmdbId}?lang=ru`
      : `https://vixsrc.to/tv/${query.tmdbId}/${s}/${e}?lang=ru`;

  return [
    {
      id: 'vidsrc',
      name: isOriginalRussian ? 'VidSrc (Русский)' : 'VidSrc',
      provider: 'vidsrc',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: vidsrcUrl,
    },
    {
      id: 'vidlink',
      name: 'VidLink',
      provider: 'vidlink',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: vidlinkUrl,
    },
    {
      id: 'nontongo',
      name: 'Nontongo',
      provider: 'smashystream',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: nontongoUrl,
    },
    {
      id: 'vixsrc',
      name: 'VixSrc (RU приоритет)',
      provider: 'vixsrc',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: vixsrcUrl,
    },
  ];
}

async function fetchPremiumSources(query: MediaQuery): Promise<PlayerSource[]> {
  const movie = query.mediaType === 'movie';
  const { data } = await supabase.from('premium_player_sources')
    .select('provider,embed_url,height,bitrate_bps,audio_label')
    .eq('kind', movie ? 'movie' : 'tv').eq('tmdb_id', query.tmdbId)
    .eq('season', movie ? 0 : query.season ?? 1).eq('episode', movie ? 0 : query.episode ?? 1)
    .order('bitrate_bps', { ascending: false }).abortSignal(AbortSignal.timeout(6000));
  return (data ?? []).map(row => ({
    id: 'premium-' + row.provider,
    provider: row.provider.toLowerCase(),
    name: `${row.provider} · ${row.height}p · ${(row.bitrate_bps / 1000000).toLocaleString('ru-RU')} Мбит/с`,
    kind: 'iframe',
    language: 'ru',
    languageLabel: 'Русский',
    maxHeight: row.height,
    videoBitrateMbps: row.bitrate_bps / 1000000,
    translation: row.audio_label,
    url: row.embed_url,
  }));
}

export async function resolvePlayerSources(query: MediaQuery): Promise<PlayerResolution> {
  const [meta, premiumSources] = await Promise.all([
    fetchTmdbPlaybackMeta(query.mediaType, query.tmdbId),
    query.premium ? fetchPremiumSources(query).catch(() => []) : Promise.resolve([]),
  ]);
  const isAnime = Boolean(query.isAnimeHint || meta.isAnime || meta.originalLanguage === 'ja');

  // Start the browser-direct probes together with the server aggregator
  // below: they only need the IMDb id from meta, and serialising them after
  // the server response (the common geo-blocked case) doubled the wait
  // before any player could appear.
  const collapsDirectPromise = !isAnime
    ? fetchCollapsDirectSource(query, meta.imdbId, meta.runtimeSeconds).catch(() => null)
    : Promise.resolve(null);
  const kodikDirectPromise = fetchKodikDirectSource(query, meta.imdbId).catch(() => null);
  const aniDirectPromise = isAnime
    ? fetchAniLibertySources(query, meta.runtimeSeconds).catch(() => [] as PlayerSource[])
    : Promise.resolve([] as PlayerSource[]);

  // Prefer server-side aggregator (/api/russian-players: Collaps + Kodik + AniLibria + AnimeVost + Alloha + Kinobox)
  let russianSources = await fetchServerRussianPlayers(query, meta.imdbId, isAnime, meta.runtimeSeconds);

  // Fallback directly from browser if /api route is unavailable (e.g., static
  // preview / Vercel static / APK) or returned nothing: an empty server array
  // must not suppress the browser probes started above (Kodik/Collaps often
  // have the title when the serverless aggregator does not).
  if (!russianSources || russianSources.length === 0) {
    const [collapsDirect, kodikDirect, aniSources] = await Promise.all([
      collapsDirectPromise,
      kodikDirectPromise,
      aniDirectPromise,
    ]);
    russianSources = [
      ...(collapsDirect?.verifiedByManifest ? [collapsDirect] : []),
      kodikDirect,
      ...(collapsDirect && !collapsDirect.verifiedByManifest ? [collapsDirect] : []),
      ...aniSources,
    ].filter((s): s is PlayerSource => Boolean(s));
  } else if (!isAnime && meta.imdbId && !russianSources.some((s) => s.provider === 'collaps' && s.verifiedByManifest)) {
    // Also probe Collaps directly from the user's browser if the server didn't verify it (e.g. geo-restriction on EU/US serverless IP)
    const collapsDirect = await collapsDirectPromise;
    if (collapsDirect) {
      const withoutUnverifiedCollaps = russianSources.filter((s) => s.provider !== 'collaps');
      russianSources = collapsDirect.verifiedByManifest
        ? [collapsDirect, ...withoutUnverifiedCollaps]
        : [...withoutUnverifiedCollaps, collapsDirect];
    }
  }

  if (query.requireRussianHd && isAnime && !russianSources.some(source =>
    source.kind === 'hls' && source.qualities?.some(quality => quality.label === '1080p')
  )) {
    const direct = await fetchAniLibertySources(query, meta.runtimeSeconds).catch(() => []);
    const knownUrls = new Set(russianSources.map(source => source.url));
    russianSources.push(...direct.filter(source => !knownUrls.has(source.url)));
  }

  const intlSources = buildInternationalEmbeds(query, meta.isOriginalRussian);
  const premiumUrls = new Set(premiumSources.map(source => source.url));
  const dedupedRussian = russianSources.filter(source => !premiumUrls.has(source.url) &&
    !(query.excludeKodik && source.provider === 'kodik') &&
    !(query.excludeCvh && source.provider === 'cvh'));
  const ruSources = dedupedRussian.filter((s) => s.language === 'ru');
  const origResolvedSources = dedupedRussian.filter((s) => s.language !== 'ru');
  const allSources = [...premiumSources, ...ruSources, ...intlSources, ...origResolvedSources];

  const hasRussianAudio = premiumSources.length > 0 || ruSources.length > 0 || meta.isOriginalRussian;
  const defaultSource = allSources[0];

  const russianUnavailableNotice = hasRussianAudio
    ? null
    : 'Русская озвучка для этого видео не найдена. Плеер запущен с оригинальной звуковой дорожкой (попробуйте переключить источник или выбрать русские субтитры внутри плеера).';

  return {
    sources: allSources,
    defaultSource,
    hasRussianAudio,
    isOriginalRussian: meta.isOriginalRussian,
    russianUnavailableNotice,
    imdbId: meta.imdbId,
    runtimeSeconds: meta.runtimeSeconds,
  };
}
