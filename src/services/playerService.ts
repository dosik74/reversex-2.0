import supabase from '@/lib/supabase';
import { TMDB_API_KEY, TMDB_BASE_URL } from '@/utils/tmdbApi';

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

async function fetchServerRussianPlayers(
  query: MediaQuery,
  imdbId: string | null,
  isAnime: boolean,
  runtimeSeconds: number
): Promise<PlayerSource[] | null> {
  const params = new URLSearchParams({
    type: query.mediaType,
    tmdbId: String(query.tmdbId),
    title: query.title || '',
    originalTitle: query.originalTitle || '',
    year: query.year || '',
    season: String(query.season || 1),
    episode: String(query.episode || 1),
    runtime: String(Math.round(runtimeSeconds / 60)),
    isAnime: isAnime ? '1' : '0',
  });
  if (imdbId) params.set('imdbId', imdbId);

  const data = await fetchJsonWithTimeout<{ sources?: PlayerSource[] }>(
    `/api/russian-players?${params.toString()}`,
    6500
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

async function fetchKodikDirectSource(
  query: MediaQuery,
  imdbId: string | null
): Promise<PlayerSource | null> {
  const attempts: Array<Record<string, string>> = [];
  if (imdbId) attempts.push({ imdbID: imdbId });
  if (query.title) attempts.push({ title: query.title, ...(query.year ? { year: query.year } : {}) });
  if (query.originalTitle && query.originalTitle !== query.title) {
    attempts.push({ title: query.originalTitle, ...(query.year ? { year: query.year } : {}) });
  }

  for (const base of attempts) {
    const params = new URLSearchParams({ token: KODIK_PUBLIC_TOKEN, ...base });
    if (query.mediaType === 'series') {
      params.set('season', String(query.season || 1));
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
        if (query.season) urlObj.searchParams.set('season', String(query.season));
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

  // Prefer server-side aggregator (/api/russian-players: Kodik + AniLibria + AnimeVost + Alloha + Kinobox)
  let russianSources = await fetchServerRussianPlayers(query, meta.imdbId, isAnime, meta.runtimeSeconds);

  // Fallback directly from browser if /api route is unavailable (e.g., static preview / APK)
  if (!russianSources) {
    const [kodikDirect, aniSources] = await Promise.all([
      fetchKodikDirectSource(query, meta.imdbId),
      isAnime ? fetchAniLibertySources(query, meta.runtimeSeconds) : Promise.resolve([]),
    ]);
    russianSources = [kodikDirect, ...aniSources].filter((s): s is PlayerSource => Boolean(s));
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
  const dedupedRussian = russianSources.filter(source => !premiumUrls.has(source.url));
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
