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
  magnet: string;
  filename?: string;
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
  'http://bt.t-ru.org/ann?magnet',
  'http://bt2.t-ru.org/ann?magnet',
  'http://bt3.t-ru.org/ann?magnet',
  'http://bt4.t-ru.org/ann?magnet',
];

function parseQuality(name: string, title: string): { label: string; rank: number } {
  const combined = `${name} ${title}`;
  if (/4320p|8k/i.test(combined)) return { label: '8K', rank: 4320 };
  if (/2160p|4k|uhd/i.test(combined)) return { label: '4K', rank: 2160 };
  if (/1080p|full\s*hd|bdrip\s*1080|remux/i.test(combined)) return { label: '1080p', rank: 1080 };
  if (/720p/i.test(combined)) return { label: '720p', rank: 720 };
  if (/480p|dvdrip/i.test(combined)) return { label: '480p', rank: 480 };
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
  const params = new URLSearchParams();
  params.set('xt', `urn:btih:${infoHash}`);
  if (displayName) params.set('dn', displayName);
  const base = `magnet:?xt=urn:btih:${encodeURIComponent(infoHash)}&dn=${encodeURIComponent(displayName)}`;
  const trPart = Array.from(trackers)
    .slice(0, 14)
    .map((tr) => `&tr=${encodeURIComponent(tr)}`)
    .join('');
  return base + trPart;
}

export async function fetchTorrentsForMedia(params: {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  season?: number;
  episode?: number;
}): Promise<{ torrents: TorrentOption[]; imdbId: string | null }> {
  const endpoint = params.mediaType === 'movie' ? 'movie' : 'tv';
  const extRes = await fetch(
    `${TMDB_BASE_URL}/${endpoint}/${params.tmdbId}/external_ids?api_key=${TMDB_API_KEY}`
  ).catch(() => null);
  const extJson = extRes?.ok ? ((await extRes.json()) as { imdb_id?: string | null }) : null;
  const imdbId = extJson?.imdb_id || null;

  if (!imdbId) {
    return { torrents: [], imdbId: null };
  }

  const s = params.season || 1;
  const e = params.episode || 1;
  const streamPath =
    params.mediaType === 'movie'
      ? `stream/movie/${imdbId}.json`
      : `stream/series/${imdbId}:${s}:${e}.json`;

  const url = `https://torrentio.strem.fun/providers=rutor,rutracker,yts,eztv,1337x,thepiratebay/${streamPath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { torrents: [], imdbId };
    const data = (await res.json()) as { streams?: TorrentioStream[] };
    const rawStreams = data.streams || [];

    const options: TorrentOption[] = rawStreams
      .filter((st) => Boolean(st.infoHash))
      .map((st, idx) => {
        const name = st.name || '';
        const rawTitle = st.title || '';
        const lines = rawTitle.split('\n').map((l) => l.trim()).filter(Boolean);
        const firstLine = lines[0] || params.title;
        const metaLine = lines.find((l) => l.includes('💾') || l.includes('👤')) || '';

        const seedsMatch = metaLine.match(/👤\s*(\d+)/);
        const sizeMatch = metaLine.match(/💾\s*([^\s⚙️]+(?:\s*[GMKT]B)?)/i);
        const trackerMatch = metaLine.match(/⚙️\s*([^\n]+)/);

        const seeds = seedsMatch ? Number(seedsMatch[1]) : 0;
        const size = sizeMatch ? sizeMatch[1].trim() : '';
        const tracker = trackerMatch ? trackerMatch[1].trim() : 'Torrent';

        const q = parseQuality(name, rawTitle);
        const isRussian =
          /🇷🇺|rutracker|rutor|kinozal|dub|mvo|avo|рус|rus\b|дубляж|лицензия/i.test(
            `${name} ${rawTitle}`
          );

        const infoHash = st.infoHash!.toLowerCase();
        const fileIdx = typeof st.fileIdx === 'number' ? st.fileIdx : 0;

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
          magnet: parseMagnet(infoHash, st.behaviorHints?.filename || firstLine, st.sources),
          filename: st.behaviorHints?.filename,
        };
      })
      .filter((t) => t.seeds > 0 || t.isRussian);

    // Sort: Russian first -> healthy seeds + 1080p/4K/720p -> highest seeds
    options.sort((a, b) => {
      if (a.isRussian !== b.isRussian) return Number(b.isRussian) - Number(a.isRussian);
      const aHealthy = a.seeds >= 3 ? 1 : 0;
      const bHealthy = b.seeds >= 3 ? 1 : 0;
      if (aHealthy !== bHealthy) return bHealthy - aHealthy;
      if (a.qualityRank !== b.qualityRank) return b.qualityRank - a.qualityRank;
      return b.seeds - a.seeds;
    });

    return { torrents: options, imdbId };
  } catch {
    return { torrents: [], imdbId };
  } finally {
    clearTimeout(timer);
  }
}
