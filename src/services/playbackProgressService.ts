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

/** Positions up to this many seconds are treated as "from the beginning". */
export const MIN_RESUME_SECONDS = 15;

/**
 * Returns the second playback should resume from, or 0 when starting from the
 * beginning is the right behaviour (no/estimated/finished entry, another
 * episode, too close to the start/end). Shared by all in-page players so that
 * YouTube-style resume works equally on every device.
 */
export function getResumeTarget(
  entry: PlaybackProgressEntry | null | undefined,
  opts: {
    kind: PlaybackKind;
    season?: number;
    episode?: number;
    duration?: number | null;
    minSeconds?: number;
  }
): number {
  if (!entry || entry.isEstimated || entry.finished) return 0;
  if (opts.kind === 'tv') {
    const savedSeason = Number(entry.season ?? 1);
    const savedEpisode = Number(entry.episode ?? 1);
    if (savedSeason !== Number(opts.season ?? 1) || savedEpisode !== Number(opts.episode ?? 1)) {
      return 0;
    }
  }
  const seconds = Math.floor(Number(entry.seconds) || 0);
  const min = opts.minSeconds ?? MIN_RESUME_SECONDS;
  if (seconds <= min) return 0;
  const duration =
    opts.duration && Number.isFinite(opts.duration) && opts.duration > 30
      ? opts.duration
      : entry.duration && entry.duration > 30
      ? entry.duration
      : 0;
  if (duration > 0) {
    // Watched to the credits: start over instead of resuming at the very end.
    if (seconds >= duration - min) return 0;
    return Math.min(seconds, Math.floor(duration - 10));
  }
  return seconds;
}

function samePlaybackEpisode(a: PlaybackProgressEntry, b: PlaybackProgressEntry): boolean {
  if (a.kind !== 'tv') return true;
  return (
    Number(a.season ?? 1) === Number(b.season ?? 1) &&
    Number(a.episode ?? 1) === Number(b.episode ?? 1)
  );
}

export function keepProgressMetadata(
  remote: PlaybackProgressEntry,
  local?: PlaybackProgressEntry | null
): PlaybackProgressEntry {
  if (!local) return remote;
  return {
    ...remote,
    title: remote.title || local.title,
    posterPath: remote.posterPath ?? local.posterPath,
    duration: remote.duration ?? local.duration,
  };
}

/**
 * Decides which copy of a title's progress wins when the synced account
 * history arrives. Keeps a fresh device (or an episode auto-mounted while the
 * history was still loading) from overwriting the account's saved position,
 * while still letting genuinely newer offline progress win.
 */
export function mergeRemoteProgress(args: {
  localEntry: PlaybackProgressEntry;
  remoteEntry: PlaybackProgressEntry;
  hasPendingSave: boolean;
  existedBeforeSync: boolean;
}): { entry: PlaybackProgressEntry; dropPending: boolean } {
  const { localEntry, remoteEntry, hasPendingSave, existedBeforeSync } = args;
  const sameEpisode = samePlaybackEpisode(localEntry, remoteEntry);
  const remoteIsReal =
    !remoteEntry.isEstimated && (remoteEntry.seconds > 0 || Boolean(remoteEntry.finished));
  // A position first recorded while the account history was still loading
  // (before the app knew what was saved on the account) must not shadow the
  // account's episode/progress: e.g. the default season 1 episode 1
  // auto-mounted for a moment before redirecting to the episode watched on
  // another device.
  const localIsBlind = hasPendingSave && !existedBeforeSync;
  const remoteWinsBlind = sameEpisode ? remoteIsReal : remoteIsReal || Boolean(remoteEntry.isEstimated);
  // An "opened in player" placeholder must never erase real saved progress of
  // the same episode.
  const localIsPlaceholder =
    hasPendingSave && Boolean(localEntry.isEstimated) && sameEpisode && remoteIsReal;

  if ((localIsBlind && remoteWinsBlind) || localIsPlaceholder) {
    return { entry: keepProgressMetadata(remoteEntry, localEntry), dropPending: hasPendingSave };
  }
  if (hasPendingSave) {
    if ((localEntry.updatedAt || 0) >= (remoteEntry.updatedAt || 0)) {
      return { entry: localEntry, dropPending: false };
    }
    // Another device saved newer progress; remote wins.
    return { entry: keepProgressMetadata(remoteEntry, localEntry), dropPending: true };
  }
  // No unsynced local changes: the account copy is the source of truth.
  return { entry: keepProgressMetadata(remoteEntry, localEntry), dropPending: false };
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
