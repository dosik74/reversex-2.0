export type PlaybackKind = 'movie' | 'tv';

export interface PlaybackProgressEntry {
  kind: PlaybackKind;
  tmdbId: number;
  title?: string;
  posterPath?: string | null;
  season?: number;
  episode?: number;
  seconds: number;
  duration?: number;
  finished?: boolean;
  isEstimated?: boolean;
  updatedAt: number;
}

export interface PlaybackOutbox {
  /** Latest unsaved progress snapshot per title (`progressKey`) */
  saves: Record<string, PlaybackProgressEntry>;
  /** Titles removed locally that still have to be removed from the account */
  deletes: Record<string, { kind: PlaybackKind; tmdbId: number }>;
}

export function normalizeKind(kind: 'movie' | 'series' | 'tv'): PlaybackKind {
  return kind === 'movie' ? 'movie' : 'tv';
}

export function progressKey(kind: 'movie' | 'series' | 'tv', tmdbId: number | string): string {
  return `${normalizeKind(kind)}:${tmdbId}`;
}

export function buildWatchPath(entry: Pick<PlaybackProgressEntry, 'kind' | 'tmdbId' | 'season' | 'episode'>): string {
  if (entry.kind === 'movie') return `/watch/movie/${entry.tmdbId}`;
  const s = entry.season && entry.season > 0 ? entry.season : 1;
  const e = entry.episode && entry.episode > 0 ? entry.episode : 1;
  return `/watch/series/${entry.tmdbId}/${s}/${e}`;
}

export function computeProgressPercent(entry: PlaybackProgressEntry | null | undefined): number {
  if (!entry) return 0;
  if (entry.finished) return 100;
  if (entry.isEstimated && entry.seconds <= 0) return 6;
  if (entry.seconds <= 0) return 0;
  const duration =
    entry.duration && entry.duration > 30
      ? entry.duration
      : entry.kind === 'movie'
      ? 105 * 60
      : 24 * 60;
  return Math.min(98, Math.max(3, Math.round((entry.seconds / duration) * 100)));
}

export function formatPlaybackTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function localProgressStorageKey(userId?: string | null): string {
  return `rx-playback-progress:${userId || 'guest'}`;
}

export function readLocalProgressMap(userId?: string | null): Record<string, PlaybackProgressEntry> {
  try {
    const raw = localStorage.getItem(localProgressStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalProgressMap(
  userId: string | null | undefined,
  map: Record<string, PlaybackProgressEntry>
) {
  try {
    localStorage.setItem(localProgressStorageKey(userId), JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function outboxStorageKey(userId: string): string {
  return `rx-playback-outbox:${userId}`;
}

export function readOutbox(userId?: string | null): PlaybackOutbox {
  const empty: PlaybackOutbox = { saves: {}, deletes: {} };
  if (!userId) return empty;
  try {
    const raw = localStorage.getItem(outboxStorageKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      saves:
        parsed && parsed.saves && typeof parsed.saves === 'object' ? parsed.saves : {},
      deletes:
        parsed && parsed.deletes && typeof parsed.deletes === 'object' ? parsed.deletes : {},
    };
  } catch {
    return empty;
  }
}

export function writeOutbox(userId: string, outbox: PlaybackOutbox) {
  try {
    localStorage.setItem(outboxStorageKey(userId), JSON.stringify(outbox));
  } catch {
    // ignore storage errors
  }
}
