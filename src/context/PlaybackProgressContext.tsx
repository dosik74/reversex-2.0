import { recordPlayback } from '@/hooks/useAnalytics';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import supabase from '@/lib/supabase';
import {
  computeProgressPercent,
  mergeRemoteProgress,
  normalizeKind,
  progressKey,
  readLocalProgressMap,
  readOutbox,
  writeLocalProgressMap,
  writeOutbox,
  type PlaybackKind,
  type PlaybackProgressEntry,
} from '@/services/playbackProgressService';

interface RecordProgressInput {
  kind: 'movie' | 'series' | 'tv';
  tmdbId: number;
  title?: string;
  posterPath?: string | null;
  season?: number;
  episode?: number;
  seconds: number;
  duration?: number;
  finished?: boolean;
  isEstimated?: boolean;
  /** Save to the account without waiting for the regular debounce (pause/seek/leave). */
  flushNow?: boolean;
}

interface PlaybackProgressContextValue {
  /** Authenticated account id. History is synced to this account in Supabase. */
  userId: string | null;
  entries: PlaybackProgressEntry[];
  loadingHistory: boolean;
  /** True once the session and (for signed-in users) the account history were loaded. */
  historyReady: boolean;
  getProgress: (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
    entry: PlaybackProgressEntry | null;
    percent: number;
  };
  recordProgress: (input: RecordProgressInput) => void;
  removeProgress: (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => void;
  refreshHistory: () => Promise<void>;
}

const PlaybackProgressContext = createContext<PlaybackProgressContextValue>({
  userId: null,
  entries: [],
  loadingHistory: false,
  historyReady: false,
  getProgress: () => ({ entry: null, percent: 0 }),
  recordProgress: () => {},
  removeProgress: () => {},
  refreshHistory: async () => {},
});

/** How often playback position is pushed while watching. */
const REMOTE_SAVE_INTERVAL_MS = 8000;
/** Debounce before pushing a regular playback update to the account. */
const REMOTE_PROGRESS_DELAY_MS = 4000;
/** Minimum gap between automatic account refreshes on focus/visibility. */
const SYNC_FOCUS_THROTTLE_MS = 15000;

type RemoteRow = {
  kind?: string | null;
  tmdb_id?: number | string | null;
  title?: string | null;
  poster_path?: string | null;
  season?: number | null;
  episode?: number | null;
  seconds?: number | null;
  finished?: boolean | null;
  is_estimated?: boolean | null;
  duration?: number | null;
  updated_at?: string | null;
};

function isMissingFunctionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: string; message?: string };
  return (
    code === 'PGRST202' ||
    /could not find the function|could not find the function public\.|does not exist/i.test(
      String(message || '')
    )
  );
}

function rowToEntry(row: RemoteRow, previous?: PlaybackProgressEntry): PlaybackProgressEntry {
  const kind = normalizeKind(row.kind === 'movie' ? 'movie' : 'tv');
  const seconds = Math.max(0, Math.floor(Number(row.seconds) || 0));
  const finished = Boolean(row.finished);
  const ts = row.updated_at ? Date.parse(row.updated_at) : NaN;
  const durationValue = Number(row.duration);
  return {
    kind,
    tmdbId: Number(row.tmdb_id),
    title: row.title || previous?.title || '',
    posterPath: row.poster_path ?? previous?.posterPath ?? null,
    season: kind === 'tv' ? Number(row.season ?? 1) : 0,
    episode: kind === 'tv' ? Number(row.episode ?? 1) : 0,
    seconds,
    duration:
      Number.isFinite(durationValue) && durationValue > 30
        ? durationValue
        : previous?.duration,
    finished,
    // Rows written before the is_estimated column existed: a zero position that
    // is not finished was an "opened in player" marker.
    isEstimated:
      row.is_estimated != null ? Boolean(row.is_estimated) : seconds <= 0 && !finished,
    updatedAt: Number.isFinite(ts) ? ts : Date.now(),
  };
}

interface RemoteHistory {
  byKey: Map<string, PlaybackProgressEntry>;
}

async function fetchRemoteHistory(uid: string): Promise<RemoteHistory | null> {
  const newColumns =
    'kind,tmdb_id,title,poster_path,season,episode,seconds,finished,is_estimated,duration,updated_at';
  const legacyColumns = 'kind,tmdb_id,title,season,episode,seconds,finished,updated_at';

  let result = await supabase
    .from('playback_history')
    .select(newColumns)
    .eq('user_id', uid)
    .order('updated_at', { ascending: false })
    .limit(500)
    .abortSignal(AbortSignal.timeout(8000));
  if (result?.error) {
    // Migration with poster_path/duration/is_estimated may not be applied yet
    // (or the first request timed out): fall back to the legacy columns.
    result = await supabase
      .from('playback_history')
      .select(legacyColumns)
      .eq('user_id', uid)
      .order('updated_at', { ascending: false })
      .limit(500)
      .abortSignal(AbortSignal.timeout(5000));
  }
  if (result?.error || !Array.isArray(result?.data)) return null;

  const rows = [...result.data].sort(
    (a, b) => (Date.parse(b?.updated_at) || 0) - (Date.parse(a?.updated_at) || 0)
  );
  const byKey = new Map<string, PlaybackProgressEntry>();
  for (const raw of rows as RemoteRow[]) {
    if (!raw || !Number.isFinite(Number(raw.tmdb_id)) || Number(raw.tmdb_id) <= 0) continue;
    const key = progressKey(raw.kind === 'movie' ? 'movie' : 'tv', Number(raw.tmdb_id));
    const entry = rowToEntry(raw);
    const existing = byKey.get(key);
    if (!existing || entry.updatedAt > existing.updatedAt) {
      byKey.set(key, entry);
    }
  }
  return { byKey };
}

export function PlaybackProgressProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, PlaybackProgressEntry>>(() =>
    readLocalProgressMap(null)
  );

  const owner = useRef<string | null>(null);
  const mapRef = useRef(progressMap);
  const syncSeqRef = useRef(0);
  const lastSyncAtRef = useRef(0);
  const lastPlay = useRef({ key: '', at: 0 });
  const lastSentRef = useRef<Record<string, number>>({});
  const retryDelayRef = useRef(REMOTE_SAVE_INTERVAL_MS);
  const flushingRef = useRef(false);
  const flushAgainRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const flushTimerAtRef = useRef<number | null>(null);
  const flushOutboxRef = useRef<((force?: boolean) => Promise<void>) | null>(null);

  const applyMap = useCallback(
    (next: Record<string, PlaybackProgressEntry>, uid: string | null) => {
      mapRef.current = next;
      setProgressMap(next);
      writeLocalProgressMap(uid, next);
    },
    []
  );

  const scheduleFlush = useCallback((delay: number) => {
    const wait = Math.max(0, delay);
    const runAt = Date.now() + wait;
    if (flushTimerRef.current != null) {
      if ((flushTimerAtRef.current ?? 0) <= runAt) return;
      window.clearTimeout(flushTimerRef.current);
    }
    flushTimerAtRef.current = runAt;
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      flushTimerAtRef.current = null;
      void flushOutboxRef.current?.(true);
    }, wait);
  }, []);

  const callRemoteSave = useCallback(
    async (entry: PlaybackProgressEntry): Promise<'ok' | 'retry'> => {
      if (!entry || !Number.isFinite(entry.tmdbId) || entry.tmdbId <= 0) return 'ok';
      const title = (entry.title || '').trim().slice(0, 500) || 'Без названия';
      const season = entry.kind === 'tv' ? Math.max(0, Math.floor(Number(entry.season ?? 1))) : 0;
      const episode = entry.kind === 'tv' ? Math.max(1, Math.floor(Number(entry.episode || 1))) : 0;
      const seconds = Math.max(0, Math.floor(Number(entry.seconds) || 0));
      const duration =
        entry.duration && entry.duration > 30
          ? Math.min(Math.floor(entry.duration), 604800)
          : null;
      const posterPath = entry.posterPath
        ? String(entry.posterPath).trim().slice(0, 500) || null
        : null;

      const { error } = await supabase.rpc('save_watch_progress', {
        p_kind: entry.kind,
        p_id: entry.tmdbId,
        p_title: title,
        p_season: season,
        p_episode: episode,
        p_seconds: seconds,
        p_finished: Boolean(entry.finished),
        p_duration: duration,
        p_poster_path: posterPath,
        p_is_estimated: Boolean(entry.isEstimated),
      });
      if (!error) return 'ok';
      if (!isMissingFunctionError(error)) return 'retry';

      // Backward compatibility while the account sync migration is not applied yet:
      // the legacy RPC still saves history for premium accounts.
      const legacy = await supabase.rpc('save_premium_progress', {
        p_kind: entry.kind,
        p_id: entry.tmdbId,
        p_title: title,
        p_season: season,
        p_episode: episode,
        p_seconds: seconds,
        p_finished: Boolean(entry.finished),
      });
      return legacy?.error ? 'retry' : 'ok';
    },
    []
  );

  const flushOutbox = useCallback(
    async (force = true) => {
      const uid = owner.current;
      if (!uid) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (flushingRef.current) {
        flushAgainRef.current = true;
        return;
      }
      flushingRef.current = true;
      let failed = false;
      try {
        const outboxForDeletes = readOutbox(uid);
        for (const [key, target] of Object.entries(outboxForDeletes.deletes)) {
          if (uid !== owner.current) return;
          const { error } = await supabase.rpc('delete_playback_progress', {
            p_kind: target.kind,
            p_id: target.tmdbId,
          });
          if (!error) {
            const latest = readOutbox(uid);
            if (latest.deletes[key]) {
              delete latest.deletes[key];
              writeOutbox(uid, latest);
            }
          } else {
            failed = true;
          }
        }

        const saves = readOutbox(uid).saves;
        for (const [key, entry] of Object.entries(saves)) {
          if (uid !== owner.current) return;
          const now = Date.now();
          const lastSent = lastSentRef.current[key] || 0;
          if (
            !force &&
            !entry.finished &&
            !entry.isEstimated &&
            now - lastSent < REMOTE_SAVE_INTERVAL_MS
          ) {
            continue;
          }
          const result = await callRemoteSave(entry);
          if (result === 'ok') {
            lastSentRef.current[key] = Date.now();
            const latest = readOutbox(uid);
            const pending = latest.saves[key];
            // Drop only the snapshot we sent; a newer one may have queued meanwhile.
            if (!pending || (pending.updatedAt || 0) <= (entry.updatedAt || 0)) {
              delete latest.saves[key];
              writeOutbox(uid, latest);
            }
          } else {
            failed = true;
          }
        }
        retryDelayRef.current = failed
          ? Math.min(60000, retryDelayRef.current * 2)
          : REMOTE_SAVE_INTERVAL_MS;
      } catch {
        failed = true;
        retryDelayRef.current = Math.min(60000, retryDelayRef.current * 2);
      } finally {
        flushingRef.current = false;
      }
      if (failed && owner.current === uid) {
        scheduleFlush(retryDelayRef.current);
      }
      if (flushAgainRef.current) {
        flushAgainRef.current = false;
        if (owner.current === uid) void flushOutboxRef.current?.(true);
      }
    },
    [callRemoteSave, scheduleFlush]
  );
  flushOutboxRef.current = flushOutbox;

  const syncForUser = useCallback(
    async (uid: string | null) => {
      owner.current = uid;
      setUserId(uid);
      const seq = ++syncSeqRef.current;

      let local = readLocalProgressMap(uid);
      if (uid) {
        // Carry progress made as a guest on this device into the account once.
        const guest = readLocalProgressMap(null);
        if (Object.keys(guest).length > 0) {
          const mergedGuest = { ...local };
          for (const [key, entry] of Object.entries(guest)) {
            if (!entry || !(Number(entry.tmdbId) > 0)) continue;
            const existing = mergedGuest[key];
            if (!existing || (entry.updatedAt || 0) > (existing.updatedAt || 0)) {
              mergedGuest[key] = entry;
            }
          }
          local = mergedGuest;
          writeLocalProgressMap(uid, local);
          writeLocalProgressMap(null, {});
        }
      }

      mapRef.current = local;
      setProgressMap(local);
      setLoadingHistory(Boolean(uid));
      if (!uid) {
        setHistoryReady(true);
        return;
      }

      // Keys that already existed before this sync started. Progress first
      // recorded while the account history is still loading (a fresh device
      // starting the player at 0:00) must not shadow the saved position.
      const priorKeys = new Set(Object.keys(local));
      try {
        const remote = await fetchRemoteHistory(uid);
        if (seq !== syncSeqRef.current || uid !== owner.current) return;

        if (remote) {
          // Re-read local in case playback was recorded while remote was loading.
          local = readLocalProgressMap(uid);
          const outbox = readOutbox(uid);
          const next: Record<string, PlaybackProgressEntry> = {};
          const dropPending: string[] = [];

          for (const [key, localEntry] of Object.entries(local)) {
            if (!localEntry || !(Number(localEntry.tmdbId) > 0)) continue;
            if (outbox.deletes[key]) continue;
            const remoteEntry = remote.byKey.get(key);
            if (!remoteEntry) {
              // Local-only entry (older client version or guest migration):
              // upload it so it becomes visible on other devices.
              next[key] = localEntry;
              outbox.saves[key] = localEntry;
              continue;
            }
            const merged = mergeRemoteProgress({
              localEntry,
              remoteEntry,
              hasPendingSave: Boolean(outbox.saves[key]),
              existedBeforeSync: priorKeys.has(key),
            });
            next[key] = merged.entry;
            if (merged.dropPending) dropPending.push(key);
          }

          for (const [key, remoteEntry] of remote.byKey) {
            if (outbox.deletes[key] || next[key]) continue;
            next[key] = remoteEntry;
          }

          // Tombstones for entries that no longer exist remotely are satisfied.
          for (const key of Object.keys(outbox.deletes)) {
            if (!remote.byKey.has(key)) delete outbox.deletes[key];
          }
          for (const key of dropPending) delete outbox.saves[key];

          writeOutbox(uid, outbox);
          applyMap(next, uid);
        }

        void flushOutbox(true);
      } finally {
        if (seq === syncSeqRef.current && uid === owner.current) {
          setLoadingHistory(false);
          setHistoryReady(true);
          lastSyncAtRef.current = Date.now();
        }
      }
    },
    [applyMap, flushOutbox]
  );

  // Restore the session both explicitly and via auth events.
  useEffect(() => {
    let active = true;
    let previous: string | null | undefined;

    const handleAuth = (id: string | null) => {
      if (!active || previous === id) return;
      previous = id;
      // Leave the auth callback before issuing Supabase queries: awaiting
      // queries inside onAuthStateChange can block the client's auth lock.
      window.setTimeout(() => {
        if (active) void syncForUser(id);
      }, 0);
    };

    void supabase.auth
      .getSession()
      .then(({ data }) => handleAuth(data?.session?.user?.id ?? null))
      .catch(() => handleAuth(null));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      handleAuth(session?.user?.id ?? null);
    });

    return () => {
      active = false;
      subscription?.unsubscribe?.();
    };
  }, [syncForUser]);

  // Refresh history from the account when returning to the app/tab or back online.
  useEffect(() => {
    const refreshIfStale = () => {
      const uid = owner.current;
      if (!uid) return;
      if (Date.now() - lastSyncAtRef.current < SYNC_FOCUS_THROTTLE_MS) return;
      void syncForUser(uid);
    };
    const onFocus = () => refreshIfStale();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshIfStale();
      } else {
        void flushOutboxRef.current?.(true);
      }
    };
    const onOnline = () => void flushOutboxRef.current?.(true);
    const onPageHide = () => void flushOutboxRef.current?.(true);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [syncForUser]);

  // Keep multiple tabs on the same device in sync immediately.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      const uid = owner.current;
      const expected = `rx-playback-progress:${uid || 'guest'}`;
      if (event.key !== expected) return;
      const next = readLocalProgressMap(uid);
      mapRef.current = next;
      setProgressMap(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const refreshHistory = useCallback(async () => {
    await syncForUser(owner.current);
  }, [syncForUser]);

  const recordProgress = useCallback(
    (input: RecordProgressInput) => {
      if (!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) return;
      const uid = owner.current;
      const kind = normalizeKind(input.kind);
      const key = progressKey(kind, input.tmdbId);
      const sec = Math.max(0, Math.floor(input.seconds));
      const seasonNum = kind === 'tv' ? Math.max(0, Number(input.season ?? 1)) : 0;
      const episodeNum = kind === 'tv' ? Math.max(1, Number(input.episode || 1)) : 0;
      const existing = mapRef.current[key];

      // Never replace a real saved position of the same episode with an
      // "opened in player" placeholder.
      if (input.isEstimated && existing && !existing.isEstimated) {
        const sameEpisode =
          kind === 'movie' ||
          ((existing.season ?? 1) === seasonNum && (existing.episode ?? 1) === episodeNum);
        if (sameEpisode && (existing.seconds > 0 || existing.finished)) return;
      }

      const nextEntry: PlaybackProgressEntry = {
        kind,
        tmdbId: input.tmdbId,
        title: input.title ?? existing?.title ?? '',
        posterPath: input.posterPath ?? existing?.posterPath ?? null,
        season: seasonNum,
        episode: episodeNum,
        seconds: sec,
        duration:
          input.duration && input.duration > 30
            ? Math.floor(input.duration)
            : existing?.duration,
        finished: Boolean(input.finished),
        isEstimated: Boolean(input.isEstimated),
        updatedAt: Date.now(),
      };

      applyMap({ ...mapRef.current, [key]: nextEntry }, uid);

      if (!input.isEstimated && (sec > 0 || input.finished)) {
        const path =
          kind === 'tv'
            ? '/watch/series/' + input.tmdbId + '/' + seasonNum + '/' + episodeNum
            : '/watch/movie/' + input.tmdbId;
        const playKey = (uid ?? 'guest') + path;
        const now = Date.now();
        if (playKey !== lastPlay.current.key || now - lastPlay.current.at >= 60000) {
          lastPlay.current = { key: playKey, at: now };
          recordPlayback(path, input.title);
        }
      }

      if (uid) {
        const outbox = readOutbox(uid);
        delete outbox.deletes[key];
        outbox.saves[key] = nextEntry;
        writeOutbox(uid, outbox);
        scheduleFlush(
          input.finished || input.isEstimated || input.flushNow
            ? 0
            : REMOTE_PROGRESS_DELAY_MS
        );
      }
    },
    [applyMap, scheduleFlush]
  );

  const removeProgress = useCallback(
    (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
      const uid = owner.current;
      const normalizedKind: PlaybackKind = normalizeKind(kind);
      const key = progressKey(normalizedKind, tmdbId);
      if (mapRef.current[key]) {
        const next = { ...mapRef.current };
        delete next[key];
        applyMap(next, uid);
      }
      if (uid) {
        const outbox = readOutbox(uid);
        delete outbox.saves[key];
        outbox.deletes[key] = { kind: normalizedKind, tmdbId: Number(tmdbId) };
        writeOutbox(uid, outbox);
        void flushOutbox(true);
      }
    },
    [applyMap, flushOutbox]
  );

  const getProgress = useCallback(
    (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
      const entry = progressMap[progressKey(kind, tmdbId)] || null;
      return {
        entry,
        percent: computeProgressPercent(entry),
      };
    },
    [progressMap]
  );

  const entries = useMemo(() => {
    return Object.values(progressMap)
      .filter((e) => e && e.tmdbId > 0 && (e.seconds > 0 || e.finished || e.isEstimated))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [progressMap]);

  return (
    <PlaybackProgressContext.Provider
      value={{
        userId,
        entries,
        loadingHistory,
        historyReady,
        getProgress,
        recordProgress,
        removeProgress,
        refreshHistory,
      }}
    >
      {children}
    </PlaybackProgressContext.Provider>
  );
}

export function usePlaybackProgress() {
  return useContext(PlaybackProgressContext);
}
