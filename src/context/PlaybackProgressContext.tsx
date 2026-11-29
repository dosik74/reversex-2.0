import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import supabase from '@/lib/supabase';
import {
  computeProgressPercent,
  normalizeKind,
  progressKey,
  readLocalProgressMap,
  writeLocalProgressMap,
  type PlaybackProgressEntry,
} from '@/services/playbackProgressService';

interface PlaybackProgressContextValue {
  getProgress: (kind: 'movie' | 'series' | 'tv', tmdbId: number | string) => {
    entry: PlaybackProgressEntry | null;
    percent: number;
  };
  recordProgress: (input: {
    kind: 'movie' | 'series' | 'tv';
    tmdbId: number;
    title?: string;
    season?: number;
    episode?: number;
    seconds: number;
    duration?: number;
    finished?: boolean;
  }) => void;
}

const PlaybackProgressContext = createContext<PlaybackProgressContextValue>({
  getProgress: () => ({ entry: null, percent: 0 }),
  recordProgress: () => {},
});

export function PlaybackProgressProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, PlaybackProgressEntry>>(() =>
    readLocalProgressMap(null)
  );

  useEffect(() => {
    let mounted = true;
    const syncForUser = async (uid: string | null) => {
      if (!mounted) return;
      setUserId(uid);
      const local = readLocalProgressMap(uid);
      setProgressMap(local);
      if (!uid) return;

      try {
        const { data } = await supabase
          .from('playback_history')
          .select('kind,tmdb_id,title,season,episode,seconds,finished,updated_at')
          .eq('user_id', uid)
          .order('updated_at', { ascending: false })
          .limit(200);

        if (!mounted || !Array.isArray(data) || data.length === 0) return;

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
                title: row.title,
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
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      void syncForUser(data.session?.user.id ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void syncForUser(session?.user.id ?? null);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const recordProgress = useCallback(
    (input: {
      kind: 'movie' | 'series' | 'tv';
      tmdbId: number;
      title?: string;
      season?: number;
      episode?: number;
      seconds: number;
      duration?: number;
      finished?: boolean;
    }) => {
      if (!Number.isFinite(input.tmdbId) || input.tmdbId <= 0) return;
      const kind = normalizeKind(input.kind);
      const key = progressKey(kind, input.tmdbId);
      setProgressMap((prev) => {
        const existing = prev[key];
        const nextEntry: PlaybackProgressEntry = {
          kind,
          tmdbId: input.tmdbId,
          title: input.title ?? existing?.title,
          season: input.season ?? existing?.season,
          episode: input.episode ?? existing?.episode,
          seconds: Math.max(0, Math.floor(input.seconds)),
          duration:
            input.duration && input.duration > 30
              ? Math.floor(input.duration)
              : existing?.duration,
          finished: Boolean(input.finished),
          updatedAt: Date.now(),
        };
        const next = { ...prev, [key]: nextEntry };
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

  return (
    <PlaybackProgressContext.Provider value={{ getProgress, recordProgress }}>
      {children}
    </PlaybackProgressContext.Provider>
  );
}

export function usePlaybackProgress() {
  return useContext(PlaybackProgressContext);
}
