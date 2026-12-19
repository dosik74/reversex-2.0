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
  normalizeKind,
  progressKey,
  readLocalProgressMap,
  writeLocalProgressMap,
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
}

interface PlaybackProgressContextValue {
  entries: PlaybackProgressEntry[];
  loadingHistory: boolean;
  getProgress: (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
    entry: PlaybackProgressEntry | null;
    percent: number;
  };
  recordProgress: (input: RecordProgressInput) => void;
  removeProgress: (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => void;
  refreshHistory: () => Promise<void>;
}

const PlaybackProgressContext = createContext<PlaybackProgressContextValue>({
  entries: [],
  loadingHistory: false,
  getProgress: () => ({ entry: null, percent: 0 }),
  recordProgress: () => {},
  removeProgress: () => {},
  refreshHistory: async () => {},
});

export function PlaybackProgressProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, PlaybackProgressEntry>>(() =>
    readLocalProgressMap(null)
  );
  const lastPlay = useRef({ key: "", at: 0 });
  const lastRemoteSyncRef = useRef<Record<string, number>>({});

  const owner = useRef<string | null>(null);
  const syncForUser = useCallback(async (uid: string | null) => {
    owner.current = uid;
    setUserId(uid);
    const local = readLocalProgressMap(uid);
    setProgressMap(local);
    setLoadingHistory(!!uid);
    if (!uid) return;
    try {
      const { data } = await supabase
        .from('playback_history')
        .select('kind,tmdb_id,title,season,episode,seconds,finished,updated_at')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false })
        .limit(300);

      if (uid !== owner.current || !Array.isArray(data) || data.length === 0) return;

      setProgressMap((prev) => {
        const next = { ...prev };
        for (const row of data) {
          const key = progressKey(row.kind, row.tmdb_id);
          const rowUpdatedAt = row.updated_at ? new Date(row.updated_at).getTime() : 0;
          const existing = next[key];
          if (!existing || rowUpdatedAt >= existing.updatedAt) {
            next[key] = {
              kind: normalizeKind(row.kind),
              tmdbId: row.tmdb_id,
              title: row.title || existing?.title,
              posterPath: existing?.posterPath,
              season: row.season,
              episode: row.episode,
              seconds: row.seconds,
              duration: existing?.duration,
              finished: row.finished,
              updatedAt: rowUpdatedAt || Date.now(),
            };
          }
        }
        writeLocalProgressMap(uid, next);
        return next;
      });
    } catch {
      // ignore if user does not have premium playback_history access
    } finally {
      if (uid === owner.current) setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let previous: string | null | undefined;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const id = session?.user.id ?? null;
      if (active && previous !== id) {
        previous = id;
        void syncForUser(id);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [syncForUser]);

  const refreshHistory = useCallback(async () => {
    await syncForUser(userId);
  }, [syncForUser, userId]);

  const recordProgress = useCallback(
    (input: RecordProgressInput) => {
      if (!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) return;
      const kind = normalizeKind(input.kind);
      const key = progressKey(kind, input.tmdbId);
      const sec = Math.max(0, Math.floor(input.seconds));
      const seasonNum = kind === 'tv' ? Number(input.season ?? 1) : 0;
      const episodeNum = kind === 'tv' ? Number(input.episode || 1) : 0;

      setProgressMap((prev) => {
        const existing = prev[key];
        // Never overwrite an exact playback position with an estimated placeholder
        if (input.isEstimated && existing && !existing.isEstimated && (existing.seconds > 0 || existing.finished)) {
          return prev;
        }
        const nextEntry: PlaybackProgressEntry = {
          kind,
          tmdbId: input.tmdbId,
          title: input.title ?? existing?.title,
          posterPath: input.posterPath ?? existing?.posterPath,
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
        const next = { ...prev, [key]: nextEntry };
        writeLocalProgressMap(userId, next);
        return next;
      });

      if (!input.isEstimated && (sec > 0 || input.finished)) {
        const path = kind === 'tv'
          ? '/watch/series/' + input.tmdbId + '/' + seasonNum + '/' + episodeNum
          : '/watch/movie/' + input.tmdbId;
        const playKey = (userId ?? 'guest') + path;
        const now = Date.now();
        if (playKey !== lastPlay.current.key || now - lastPlay.current.at >= 60000) {
          lastPlay.current = { key: playKey, at: now };
          recordPlayback(path, input.title);
        }
      }

      if (userId && !input.isEstimated) {
        const now = Date.now();
        const prevSync = lastRemoteSyncRef.current[key] || 0;
        if (input.finished || now - prevSync >= 10000) {
          lastRemoteSyncRef.current[key] = now;
          void supabase
            .rpc('save_premium_progress', {
              p_kind: kind,
              p_id: input.tmdbId,
              p_title: input.title || '',
              p_season: seasonNum,
              p_episode: episodeNum,
              p_seconds: sec,
              p_finished: Boolean(input.finished),
            })
            .then(
              () => {},
              () => {}
            );
        }
      }
    },
    [userId]
  );

  const removeProgress = useCallback(
    (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
      const key = progressKey(kind, tmdbId);
      setProgressMap((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        writeLocalProgressMap(userId, next);
        return next;
      });
    },
    [userId]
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
        entries,
        loadingHistory,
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
