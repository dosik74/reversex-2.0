import { TMDB_API_KEY, TMDB_BASE_URL } from './tmdbApi';

export interface ImdbCardRef {
  key: string;
  kind: string;
  id: string;
}

type CacheEntry = { r: number | null; t: number };

const CACHE_KEY = 'rx-imdb-ratings-v1';
const DAY = 86_400_000;
const RATING_TTL = 30 * DAY;
const NULL_TTL = DAY;
const MAX_ENTRIES = 3000;

let memoryCache: Map<string, CacheEntry> | null = null;

function loadCache(): Map<string, CacheEntry> {
  if (memoryCache) return memoryCache;
  memoryCache = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, CacheEntry>;
    for (const [key, entry] of Object.entries(raw)) {
      if (entry && typeof entry.t === 'number') memoryCache.set(key, entry);
    }
  } catch {
    // corrupted cache: start empty
  }
  return memoryCache;
}

function storeCache(cache: Map<string, CacheEntry>) {
  try {
    while (cache.size > MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // storage full/unavailable: memory cache still applies this session
  }
}

function withTimeout(signal: AbortSignal | undefined, ms: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return out;
}

async function fetchImdbId(card: ImdbCardRef, signal?: AbortSignal): Promise<string | null> {
  const path = card.kind === 'movie' ? 'movie' : 'tv';
  const { signal: sig, done } = withTimeout(signal, 8000);
  try {
    const response = await fetch(`${TMDB_BASE_URL}/${path}/${card.id}/external_ids?api_key=${TMDB_API_KEY}`, { signal: sig });
    if (!response.ok) return null;
    const data = await response.json();
    return typeof data?.imdb_id === 'string' && data.imdb_id ? data.imdb_id : null;
  } catch {
    return null;
  } finally {
    done();
  }
}

/**
 * Resolve IMDb ratings for cards (TMDB external_ids -> /api/episode-rating batch).
 * Results are cached in localStorage: numbers for 30 days, misses for a day.
 */
export async function resolveImdbRatings(
  cards: ImdbCardRef[],
  signal?: AbortSignal,
): Promise<Record<string, number | null>> {
  const cache = loadCache();
  const now = Date.now();
  const result: Record<string, number | null> = {};
  const missing: ImdbCardRef[] = [];
  for (const card of cards) {
    const entry = cache.get(card.key);
    const fresh = entry && (entry.r != null ? now - entry.t < RATING_TTL : now - entry.t < NULL_TTL);
    if (fresh) result[card.key] = entry.r;
    else missing.push(card);
  }
  if (missing.length === 0) return result;

  const imdbIds = await mapLimit(missing, 8, (card) => fetchImdbId(card, signal));
  const byKey = new Map<string, string>();
  missing.forEach((card, i) => {
    if (imdbIds[i]) byKey.set(card.key, imdbIds[i]);
  });

  const uniqueIds = [...new Set(byKey.values())];
  const ratings: Record<string, number | null> = {};
  for (let start = 0; start < uniqueIds.length; start += 50) {
    const chunk = uniqueIds.slice(start, start + 50);
    const { signal: sig, done } = withTimeout(signal, 25000);
    try {
      const response = await fetch(`/api/episode-rating?ids=${encodeURIComponent(chunk.join(','))}`, { signal: sig });
      if (!response.ok) throw new Error(`IMDb batch unavailable: ${response.status}`);
      const data = await response.json();
      Object.assign(ratings, data?.ratings ?? {});
    } finally {
      done();
    }
  }

  for (const card of missing) {
    const imdbId = byKey.get(card.key);
    const rating = imdbId ? (ratings[imdbId] ?? null) : null;
    result[card.key] = rating;
    cache.set(card.key, { r: rating, t: now });
  }
  storeCache(cache);
  return result;
}
