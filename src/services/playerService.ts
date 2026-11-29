import { TMDB_API_KEY, TMDB_BASE_URL } from '@/utils/tmdbApi';

export type PlayerLanguage = 'ru' | 'orig';

export interface HlsQualityOption {
  label: string;
  url: string;
}

export interface PlayerSource {
  id: string;
  name: string;
  provider: 'anilibria' | 'kodik' | 'kinobox' | 'vixsrc' | 'vidsrc' | 'vidlink' | '2embed' | 'smashystream';
  kind: 'hls' | 'iframe';
  language: PlayerLanguage;
  languageLabel: string;
  /** Primary stream or iframe URL */
  url: string;
  /** Available HLS resolutions if kind === 'hls' */
  qualities?: HlsQualityOption[];
  translation?: string;
}

export interface PlayerResolution {
  sources: PlayerSource[];
  defaultSource: PlayerSource;
  hasRussianAudio: boolean;
  isOriginalRussian: boolean;
  russianUnavailableNotice: string | null;
  imdbId: string | null;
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
}

const ANILIBERTY_BASE = 'https://aniliberty.top/api/v1';

const normalizeTitle = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const titlesMatch = (a: string, b: string): boolean => {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 6 && nb.length >= 6 && (na.includes(nb) || nb.includes(na))) return true;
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

  return {
    imdbId: external?.imdb_id || null,
    originalLanguage,
    isOriginalRussian,
    isAnime,
  };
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

async function fetchAniLibertySources(query: MediaQuery): Promise<PlayerSource[]> {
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
    const qualities: HlsQualityOption[] = [];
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
      name: 'Kodik (Русские озвучки)',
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

interface KinoboxPlayerItem {
  type?: string;
  iframeUrl?: string;
  translations?: Array<{ id?: number; name?: string; iframeUrl?: string }>;
}

async function fetchKinoboxSources(query: MediaQuery, imdbId: string | null): Promise<PlayerSource[]> {
  const params = new URLSearchParams({ tmdb: String(query.tmdbId) });
  if (imdbId) params.set('imdb', imdbId);
  if (query.title) params.set('title', query.title);

  const data = await fetchJsonWithTimeout<KinoboxPlayerItem[]>(
    `https://api.kinobox.tv/api/players?${params.toString()}`,
    2500
  );
  if (!Array.isArray(data) || data.length === 0) return [];

  const sources: PlayerSource[] = [];
  for (const item of data) {
    if (!item?.iframeUrl) continue;
    const label = item.type || 'Kinobox';
    const ruTranslation = item.translations?.find((t) =>
      /(рус|дубляж|lostfilm|hdrezka|red head|anilibria|newstudio|кубик|jaskier|alexfilm|tvshows)/i.test(
        t.name || ''
      )
    );
    const chosenUrl = ruTranslation?.iframeUrl || item.iframeUrl;
    const normalizedUrl = chosenUrl.startsWith('//') ? `https:${chosenUrl}` : chosenUrl;
    sources.push({
      id: `kinobox-${label.toLowerCase()}`,
      name: `${label} (Русский)`,
      provider: 'kinobox',
      kind: 'iframe',
      language: 'ru',
      languageLabel: 'Русский',
      url: normalizedUrl,
      translation: ruTranslation?.name || 'Русская озвучка',
    });
  }
  return sources;
}

function buildInternationalEmbeds(query: MediaQuery, isOriginalRussian: boolean): PlayerSource[] {
  const langTag: PlayerLanguage = isOriginalRussian ? 'ru' : 'orig';
  const langLabel = isOriginalRussian ? 'Русский (оригинал)' : 'Оригинал / Субтитры';
  const s = query.season || 1;
  const e = query.episode || 1;

  const vixsrcUrl =
    query.mediaType === 'movie'
      ? `https://vixsrc.to/movie/${query.tmdbId}?lang=ru`
      : `https://vixsrc.to/tv/${query.tmdbId}/${s}/${e}?lang=ru`;

  const vidsrcUrl =
    query.mediaType === 'movie'
      ? `https://vidsrc.to/embed/movie/${query.tmdbId}`
      : `https://vidsrc.to/embed/tv/${query.tmdbId}/${s}/${e}`;

  const vidlinkUrl =
    query.mediaType === 'movie'
      ? `https://vidlink.pro/movie/${query.tmdbId}?primaryColor=f59e0b&autoplay=false`
      : `https://vidlink.pro/tv/${query.tmdbId}/${s}/${e}?primaryColor=f59e0b&autoplay=false`;

  const twoEmbedUrl =
    query.mediaType === 'movie'
      ? `https://www.2embed.cc/embed/${query.tmdbId}`
      : `https://www.2embed.cc/embedtv/${query.tmdbId}&s=${s}&e=${e}`;

  const smashyUrl =
    query.mediaType === 'movie'
      ? `https://player.smashystream.com/movie/${query.tmdbId}?subLang=ru`
      : `https://player.smashystream.com/tv/${query.tmdbId}?s=${s}&e=${e}&subLang=ru`;

  return [
    {
      id: 'vixsrc',
      name: isOriginalRussian ? 'VixSrc (Русский)' : 'VixSrc (RU приоритет)',
      provider: 'vixsrc',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: vixsrcUrl,
    },
    {
      id: 'vidsrc',
      name: 'VidSrc',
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
      id: 'smashystream',
      name: 'SmashyStream',
      provider: 'smashystream',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: smashyUrl,
    },
    {
      id: '2embed',
      name: '2Embed',
      provider: '2embed',
      kind: 'iframe',
      language: langTag,
      languageLabel: langLabel,
      url: twoEmbedUrl,
    },
  ];
}

export async function resolvePlayerSources(query: MediaQuery): Promise<PlayerResolution> {
  const meta = await fetchTmdbPlaybackMeta(query.mediaType, query.tmdbId);

  const shouldQueryAniLiberty = query.isAnimeHint || meta.isAnime || meta.originalLanguage === 'ja';
  const [aniSources, kinoboxSources] = await Promise.all([
    shouldQueryAniLiberty ? fetchAniLibertySources(query) : Promise.resolve([]),
    fetchKinoboxSources(query, meta.imdbId),
  ]);

  const intlSources = buildInternationalEmbeds(query, meta.isOriginalRussian);
  const russianSources = [...aniSources, ...kinoboxSources];
  const allSources = [...russianSources, ...intlSources];

  const hasRussianAudio = russianSources.length > 0 || meta.isOriginalRussian;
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
  };
}
