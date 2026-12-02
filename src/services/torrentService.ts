import { TMDB_API_KEY, TMDB_BASE_URL } from '@/utils/tmdbApi';

export interface TorrentOption {
  id: string;
  infoHash: string;
  fileIdx: number;
  title: string;
  quality: string;
  qualityRank: number;
  size: string;
  seeds: number;
  tracker: string;
  isRussian: boolean;
  hasSubtitles?: boolean;
  voices?: string[];
  hdr?: string;
  sourceApi?: string;
  browserAudioFriendly?: boolean;
  unsupportedAudioLikely?: boolean;
  seasonMatch?: boolean;
  magnet: string;
  filename?: string;
}

export interface TorrentSearchResult {
  torrents: TorrentOption[];
  imdbId: string | null;
  sourcesUsed: string[];
}

interface TorrentioStream {
  name?: string;
  title?: string;
  infoHash?: string;
  fileIdx?: number;
  behaviorHints?: {
    filename?: string;
  };
  sources?: string[];
}

const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://explodie.org:6969/announce',
  'http://bt.t-ru.org/ann?magnet',
  'http://bt2.t-ru.org/ann?magnet',
  'http://bt3.t-ru.org/ann?magnet',
  'http://bt4.t-ru.org/ann?magnet',
];

const VOICE_PATTERNS: Array<[string, RegExp]> = [
  ['Дубляж', /(?:^|[\s,/|(+])(?:дубляж|дублированный|дб|dub|пифагор|невалфильм|мосфильм|red\s*head\s*sound|rhs|postmodern|cpi\s*films)(?=$|[\s,/|)+.])/i],
  ['AniLibria', /\banilibria|анилибрия/i],
  ['AniDUB', /\banidub|анидаб/i],
  ['StudioBand', /\bstudio\s*band|студийная\s*банда/i],
  ['AniStar', /\banistar|анистар/i],
  ['SHIZA Project', /\bshiza/i],
  ['LostFilm', /\blostfilm|лостфильм/i],
  ['HDRezka', /\bhdrezka|rezka/i],
  ['Кубик в кубе', /\bкубик\s*в\s*кубе|kubik/i],
  ['NewStudio', /\bnewstudio/i],
  ['Jaskier', /\bjaskier|яс?кьер/i],
  ['Red Head Sound', /\bred\s*head\s*sound|\brhs\b/i],
  ['Пифагор', /\bпифагор/i],
  ['Flarrow Films', /\bflarrow/i],
  ['TVShows', /\btvshows/i],
  ['Многоголосый (MVO)', /\bmvo|пм|многоголос/i],
  ['Авторский (AVO)', /\bavo|авторск|гаврилов|володарск|сербин|живов|гоблин/i],
  ['Двухголосый (DVO)', /\bdvo|двухголос/i],
  ['Субтитры', /\bsub(?:s|titles)?\b|субтитр|subsplease/i],
];

const CACHE_TTL_MS = 5 * 60 * 1000;
const resultCache = new Map<string, { expiresAt: number; data: TorrentSearchResult }>();
const inflightCache = new Map<string, Promise<TorrentSearchResult>>();

function extractVoicesFromTitle(text: string): string[] {
  const list: string[] = [];
  for (const [label, regex] of VOICE_PATTERNS) {
    if (regex.test(text)) list.push(label);
  }
  return list;
}

function parseQuality(name: string, title: string): { label: string; rank: number } {
  const combined = `${name} ${title}`;
  if (/4320p|8k/i.test(combined)) return { label: '8K', rank: 4320 };
  if (/2160p|4k|uhd/i.test(combined)) return { label: '4K', rank: 2160 };
  if (/1080p|full\s*hd|bdrip\s*1080|remux/i.test(combined)) return { label: '1080p', rank: 1080 };
  if (/720p/i.test(combined)) return { label: '720p', rank: 720 };
  if (/480p|dvdrip|hdrip|bdrip/i.test(combined)) return { label: '480p', rank: 480 };
  if (/360p/i.test(combined)) return { label: '360p', rank: 360 };
  return { label: 'HD', rank: 600 };
}

function parseMagnet(infoHash: string, displayName: string, sources?: string[]): string {
  const trackers = new Set<string>(DEFAULT_TRACKERS);
  for (const s of sources || []) {
    if (s.startsWith('tracker:')) {
      trackers.add(s.slice('tracker:'.length));
    }
  }
  const base = `magnet:?xt=urn:btih:${encodeURIComponent(infoHash)}&dn=${encodeURIComponent(displayName)}`;
  const trPart = Array.from(trackers)
    .slice(0, 14)
    .map((tr) => `&tr=${encodeURIComponent(tr)}`)
    .join('');
  return base + trPart;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapTorrentioStreams(
  rawStreams: TorrentioStream[],
  fallbackTitle: string,
  sourceApi: string
): TorrentOption[] {
  return rawStreams
    .filter((st) => Boolean(st.infoHash))
    .map((st, idx) => {
      const name = st.name || '';
      const rawTitle = st.title || '';
      const lines = rawTitle.split('\n').map((l) => l.trim()).filter(Boolean);
      const firstLine = lines[0] || fallbackTitle;
      const metaLine = lines.find((l) => l.includes('💾') || l.includes('👤')) || '';

      const seedsMatch = metaLine.match(/👤\s*(\d+)/);
      const sizeMatch = metaLine.match(/💾\s*([^\s\u2699]+(?:\s*[GMKT]B)?)/i);
      const trackerMatch = metaLine.match(/⚙️\s*([^\n]+)/);

      const seeds = seedsMatch ? Number(seedsMatch[1]) : 0;
      const size = sizeMatch ? sizeMatch[1].trim() : '';
      const tracker = trackerMatch ? trackerMatch[1].trim() : 'Torrent';
      const combined = `${name} ${rawTitle}`;
      const q = parseQuality(name, rawTitle);
      const voices = extractVoicesFromTitle(combined);
      const withoutSubs = combined
        .replace(/\bsub(?:s|titles)?\s*(?:\([^)]*\)|[:-][^|\n]*)/gi, '')
        .replace(/субтитр\w*\s*(?:\([^)]*\)|[:-][^|\n]*)/gi, '');
      const isRussian =
        voices.some((v) => v !== 'Субтитры') ||
        /🇷🇺|rutracker|rutor|kinozal|nnmclub|\b(dub|mvo|avo|dvo|дб|пм)\b|рус|\brus\b|дубляж|лицензия/i.test(
          withoutSubs
        );
      const hasSubtitles = /\bsub(?:s|titles)?\b|субтитр|subsplease/i.test(combined);
      const hdr = /dolby\s*vision|\bdv\b/i.test(combined)
        ? 'DV'
        : /\bhdr10?\b/i.test(combined)
        ? 'HDR'
        : undefined;

      const infoHash = st.infoHash!.toLowerCase();
      const fileIdx = typeof st.fileIdx === 'number' ? st.fileIdx : 0;
      const explicitFriendly =
        /\b(aac|mp3|opus|vorbis|mp4)\b/i.test(combined) || /^(yts|aniliberty|anilibria)$/i.test(tracker);
      const unsupportedCodec =
        /\b(ac3|e-?ac3|eac3|dts(?:-?hd)?|truehd|atmos|dd5\.?1|ddp5\.?1|remux|bdremux|blu-?ray|bdrip|web-?dl)\b/i.test(
          combined
        );

      return {
        id: `${infoHash}-${fileIdx}-${idx}`,
        infoHash,
        fileIdx,
        title: firstLine,
        quality: q.label,
        qualityRank: q.rank,
        size,
        seeds,
        tracker,
        isRussian,
        hasSubtitles,
        voices,
        hdr,
        sourceApi,
        browserAudioFriendly: explicitFriendly,
        unsupportedAudioLikely: unsupportedCodec && !explicitFriendly,
        seasonMatch: true,
        magnet: parseMagnet(infoHash, st.behaviorHints?.filename || firstLine, st.sources),
        filename: st.behaviorHints?.filename,
      };
    });
}

async function fetchDirectBrowserTorrents(params: {
  mediaType: 'movie' | 'series';
  imdbId: string;
  title: string;
  season: number;
  episode: number;
  isAnime: boolean;
}): Promise<{ torrents: TorrentOption[]; sourcesUsed: string[] }> {
  const { mediaType, imdbId, title, season, episode, isAnime } = params;
  const streamPath =
    mediaType === 'movie'
      ? `stream/movie/${imdbId}.json`
      : `stream/series/${imdbId}:${season}:${episode}.json`;

  const tasks: Array<Promise<TorrentOption[]>> = [
    fetchJsonWithTimeout<{ streams?: TorrentioStream[] }>(
      `https://torrentio.strem.fun/providers=rutor,rutracker/${streamPath}`,
      3500
    ).then((d) => mapTorrentioStreams(d?.streams || [], title, 'Torrentio-RU')),
    fetchJsonWithTimeout<{ streams?: TorrentioStream[] }>(
      `https://torrentio.strem.fun/providers=yts,1337x,thepiratebay,torrentgalaxy/${streamPath}`,
      3500
    ).then((d) => mapTorrentioStreams(d?.streams || [], title, 'Torrentio-Global')),
  ];

  if (isAnime) {
    tasks.push(
      fetchJsonWithTimeout<{ streams?: TorrentioStream[] }>(
        `https://torrentio.strem.fun/providers=nyaasi/${streamPath}`,
        3500
      ).then((d) => mapTorrentioStreams(d?.streams || [], title, 'Torrentio-Nyaa'))
    );
  }

  if (mediaType === 'movie') {
    tasks.push(
      fetchJsonWithTimeout<{
        data?: { movies?: Array<{ title_long?: string; torrents?: Array<{ hash?: string; quality?: string; type?: string; seeds?: number; size?: string }> }> };
      }>(`https://movies-api.accel.li/api/v2/list_movies.json?query_term=${encodeURIComponent(imdbId)}`, 3200).then(
        (d) => {
          const movie = d?.data?.movies?.[0];
          const list = movie?.torrents || [];
          return list
            .filter((t) => Boolean(t.hash))
            .map((t) => {
              const infoHash = t.hash!.toLowerCase();
              const labelTitle = `${movie?.title_long || title} [${t.quality || 'HD'} ${t.type || 'BluRay'}]`;
              const q = parseQuality(t.quality || '', '');
              return {
                id: `${infoHash}-0`,
                infoHash,
                fileIdx: 0,
                title: labelTitle,
                quality: q.label,
                qualityRank: q.rank,
                size: t.size || '',
                seeds: Number(t.seeds || 0),
                tracker: 'YTS',
                isRussian: false,
                voices: [],
                sourceApi: 'YTS',
                seasonMatch: true,
                magnet: parseMagnet(infoHash, labelTitle),
              };
            });
        }
      )
    );
  }

  const results = await Promise.all(tasks);
  const byKey = new Map<string, TorrentOption>();
  for (const arr of results) {
    for (const item of arr) {
      if (item.seeds <= 0 && !item.isRussian) continue;
      const key = `${item.infoHash}:${item.fileIdx}`;
      if (!byKey.has(key)) byKey.set(key, item);
    }
  }

  const torrents = Array.from(byKey.values());
  torrents.sort((a, b) => {
    if (a.isRussian !== b.isRussian) return Number(b.isRussian) - Number(a.isRussian);
    const aHealthy = a.seeds >= 3 ? 1 : 0;
    const bHealthy = b.seeds >= 3 ? 1 : 0;
    if (aHealthy !== bHealthy) return bHealthy - aHealthy;
    if (a.qualityRank !== b.qualityRank) return b.qualityRank - a.qualityRank;
    return b.seeds - a.seeds;
  });

  const sourcesUsed = Array.from(new Set(torrents.map((t) => t.sourceApi).filter((x): x is string => Boolean(x))));
  return { torrents, sourcesUsed };
}

export async function fetchTorrentsForMedia(params: {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
  imdbId?: string | null;
  isAnimeHint?: boolean;
}): Promise<TorrentSearchResult> {
  const s = params.season || 1;
  const e = params.episode || 1;
  const cacheKey = `${params.mediaType}:${params.tmdbId}:${s}:${e}`;

  const cached = resultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const inflight = inflightCache.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<TorrentSearchResult> => {
    const queryParams = new URLSearchParams({
      type: params.mediaType,
      tmdbId: String(params.tmdbId),
      title: params.title || '',
      originalTitle: params.originalTitle || '',
      year: params.year || '',
      season: String(s),
      episode: String(e),
      isAnime: params.isAnimeHint ? '1' : '0',
    });
    if (params.imdbId) queryParams.set('imdbId', params.imdbId);

    const serverRes = await fetchJsonWithTimeout<{
      torrents?: TorrentOption[];
      imdbId?: string | null;
      sourcesUsed?: string[];
    }>(`/api/torrents?${queryParams.toString()}`, 4500);

    if (serverRes && Array.isArray(serverRes.torrents) && serverRes.torrents.length > 0) {
      const out: TorrentSearchResult = {
        torrents: serverRes.torrents,
        imdbId: serverRes.imdbId ?? params.imdbId ?? null,
        sourcesUsed: serverRes.sourcesUsed || [],
      };
      resultCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: out });
      return out;
    }

    // Browser fallback if /api/torrents is unavailable or returned empty
    let imdbId = serverRes?.imdbId || params.imdbId || null;
    if (!imdbId) {
      const endpoint = params.mediaType === 'movie' ? 'movie' : 'tv';
      const extJson = await fetchJsonWithTimeout<{ imdb_id?: string | null }>(
        `${TMDB_BASE_URL}/${endpoint}/${params.tmdbId}/external_ids?api_key=${TMDB_API_KEY}`,
        2500
      );
      imdbId = extJson?.imdb_id || null;
    }

    if (!imdbId) {
      return { torrents: [], imdbId: null, sourcesUsed: [] };
    }

    const direct = await fetchDirectBrowserTorrents({
      mediaType: params.mediaType,
      imdbId,
      title: params.title,
      season: s,
      episode: e,
      isAnime: Boolean(params.isAnimeHint),
    });

    const out: TorrentSearchResult = {
      torrents: direct.torrents,
      imdbId,
      sourcesUsed: direct.sourcesUsed,
    };
    if (out.torrents.length > 0) {
      resultCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: out });
    }
    return out;
  })().finally(() => {
    inflightCache.delete(cacheKey);
  });

  inflightCache.set(cacheKey, task);
  return task;
}

export function parseSizeGb(sizeStr?: string): number {
  if (!sizeStr) return 0;
  const m = sizeStr.match(/([\d.,]+)\s*(TB|ТБ|GB|ГБ|MB|МБ)/i);
  if (!m) return 0;
  const n = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(n)) return 0;
  const unit = m[2].toUpperCase();
  if (unit === 'TB' || unit === 'ТБ') return n * 1024;
  if (unit === 'MB' || unit === 'МБ') return n / 1024;
  return n;
}

const DUB_VOICE_RE = /дубляж|red\s*head\s*sound|пифагор/i;
const MVO_VOICE_RE = /многоголос|lostfilm|hdrezka|кубик|newstudio|jaskier|tvshows|flarrow|anilibria|studioband/i;
const AVO_DVO_VOICE_RE = /авторск|двухголос/i;
const LOW_QUALITY_OR_GIMMICK_RE = /\b(camrip|hdcam|telesync|telecine|screener|3d|upscale)\b|стереопара|апскейл|\bts\b/i;

/**
 * Scores a torrent release using voiceover quality, resolution, file size relative to
 * runtime duration, and active seeder count.
 */
export function scoreTorrentOption(
  t: TorrentOption,
  opts?: { mediaType?: 'movie' | 'series'; runtimeMinutes?: number; preferBrowserFriendly?: boolean }
): number {
  let score = 0;
  const voices = t.voices || [];
  const titleText = `${t.title} ${t.tracker}`;

  // 1. Voiceover / Russian audio
  if (t.isRussian) {
    score += 300;
    if (voices.some((v) => DUB_VOICE_RE.test(v)) || /(?:^|[\s,/|(+])(?:дубляж|дб)(?=$|[\s,/|)+.])/i.test(t.title)) {
      score += 95;
    } else if (voices.some((v) => MVO_VOICE_RE.test(v))) {
      score += 65;
    } else if (voices.some((v) => AVO_DVO_VOICE_RE.test(v))) {
      score += 35;
    }
  } else {
    if (t.hasSubtitles) score -= 40;
    if (/^(toloka|mazepa)$/i.test(t.tracker) || /[іїєґ]{2,}/i.test(t.title)) score -= 180;
  }

  // 2. Seeders availability
  const seeds = Number(t.seeds || 0);
  if (seeds <= 0) score -= 300;
  else if (seeds === 1) score -= 45;
  else if (seeds >= 50) score += 65;
  else if (seeds >= 10) score += 45;
  else if (seeds >= 3) score += 20;
  if (seeds > 0) score += Math.min(20, Math.floor(seeds / 15));

  // 3. Resolution & codec suitability
  if (t.qualityRank === 1080) score += 105;
  else if (t.qualityRank === 720) score += 55;
  else if (t.qualityRank >= 2160) score += 25;
  else score -= 45;

  if (LOW_QUALITY_OR_GIMMICK_RE.test(titleText)) score -= 180;

  const preferFriendly = opts?.preferBrowserFriendly !== false;
  const isHevcOrHdr = Boolean(t.hdr || /\b(hevc|h\.?265|x265|dv|dolby\s*vision|remux|bdremux)\b/i.test(t.title));
  if (preferFriendly && isHevcOrHdr) score -= 45;
  if (t.browserAudioFriendly) score += 25;

  // 4. File size sanity relative to runtime duration
  const sizeGb = parseSizeGb(t.size);
  const mediaType = opts?.mediaType || 'movie';
  if (sizeGb > 0 && mediaType === 'movie') {
    const runtimeHours = Math.max(0.5, (opts?.runtimeMinutes || 105) / 60);
    const gbPerHour = sizeGb / runtimeHours;
    if (gbPerHour < 0.6) score -= 90;
    else if (gbPerHour >= 1.2 && gbPerHour <= 6.5) score += 55;
    else if (gbPerHour > 6.5 && gbPerHour <= 11) score += 15;
    else if (gbPerHour > 14 || sizeGb > 22) score -= 45;
  } else if (sizeGb > 0) {
    if (sizeGb <= 12) score += 20;
    else if (sizeGb > 20) score -= 35;
  }

  return score;
}

export function pickBestTorrent(
  list: TorrentOption[],
  opts?: { mediaType?: 'movie' | 'series'; runtimeMinutes?: number; preferBrowserFriendly?: boolean }
): TorrentOption | null {
  if (list.length === 0) return null;
  let best = list[0];
  let bestScore = -Infinity;
  for (const t of list) {
    const score = scoreTorrentOption(t, opts);
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}
