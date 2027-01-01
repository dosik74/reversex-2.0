import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Repeat2, ThumbsDown, ThumbsUp } from 'lucide-react';
import supabase from '@/utils/supabase';
import { toast } from 'sonner';
import { formatCount } from '@/services/contentSocial';

type Reaction = 'like' | 'dislike' | 'repost';

interface WatchSocialBarProps {
  kind: 'movie' | 'series' | 'game';
  tmdbId: number;
  title?: string;
  season?: number;
  episode?: number;
}

const baseClass =
  'inline-flex items-center gap-2 rounded-full px-4 h-11 text-sm font-semibold transition-all active:scale-95';
const idleClass = 'bg-white/[0.08] text-zinc-100 hover:bg-white/[0.16]';
const activeClass = 'bg-white text-black hover:bg-white/90';

/**
 * YouTube-style actions under the title: like, dislike, repost/share and a
 * shortcut to the comments. Counts are public (Supabase `content_reactions`);
 * before the migration is applied they fall back to this device's cache.
 */
export default function WatchSocialBar({ kind, tmdbId, title, season = 0, episode = 0 }: WatchSocialBarProps) {
  const dbKind = kind === 'movie' ? 'movie' : kind === 'game' ? 'game' : 'tv';
  const storageKey = `rx-social:${dbKind}:${tmdbId}:${season}:${episode}`;
  const [counts, setCounts] = useState<Record<Reaction, number>>({ like: 0, dislike: 0, repost: 0 });
  const [mine, setMine] = useState<Reaction[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setUserId(data.user?.id || null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUserId(session?.user?.id || null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const loadLocal = useCallback(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { counts?: Record<Reaction, number>; mine?: Reaction[] };
      if (parsed.counts) setCounts({ like: 0, dislike: 0, repost: 0, ...parsed.counts });
      if (Array.isArray(parsed.mine)) setMine(parsed.mine.filter((r) => r === 'like' || r === 'dislike' || r === 'repost'));
    } catch {
      // ignore broken cache
    }
  }, [storageKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('content_reactions')
        .select('reaction, user_id')
        .eq('kind', dbKind)
        .eq('tmdb_id', tmdbId)
        .eq('season', season)
        .eq('episode', episode);
      if (cancelled) return;
      if (error || !data) {
        // Migration not applied yet: keep this device's cached state visible.
        loadLocal();
        return;
      }
      const next: Record<Reaction, number> = { like: 0, dislike: 0, repost: 0 };
      const own: Reaction[] = [];
      for (const row of data) {
        const reaction = row.reaction as Reaction;
        if (next[reaction] !== undefined) next[reaction] += 1;
        if (userId && row.user_id === userId) own.push(reaction);
      }
      setCounts(next);
      setMine(own);
    })();
    return () => {
      cancelled = true;
    };
  }, [dbKind, tmdbId, season, episode, userId, loadLocal]);

  const toggle = async (reaction: Reaction) => {
    if (!userId) {
      toast.error('Войдите в аккаунт, чтобы отреагировать');
      return;
    }
    if (busy) return;
    setBusy(true);
    const has = mine.includes(reaction);
    // Like and dislike are mutually exclusive, like on YouTube.
    const opposite: Reaction | null =
      reaction === 'like' ? 'dislike' : reaction === 'dislike' ? 'like' : null;
    const prevCounts = { ...counts };
    const prevMine = [...mine];
    const nextCounts = { ...counts };
    nextCounts[reaction] = Math.max(0, nextCounts[reaction] + (has ? -1 : 1));
    if (opposite && !has && mine.includes(opposite)) {
      nextCounts[opposite] = Math.max(0, nextCounts[opposite] - 1);
    }
    const nextMine = has
      ? mine.filter((item) => item !== reaction)
      : [...mine.filter((item) => item !== opposite), reaction];
    setCounts(nextCounts);
    setMine(nextMine);

    const base = {
      user_id: userId,
      kind: dbKind,
      tmdb_id: tmdbId,
      season,
      episode,
    };
    let ok = true;
    if (has) {
      const { error } = await supabase
        .from('content_reactions')
        .delete()
        .match({ ...base, reaction });
      ok = !error;
    } else {
      if (opposite && mine.includes(opposite)) {
        const { error } = await supabase
          .from('content_reactions')
          .delete()
          .match({ ...base, reaction: opposite });
        if (error) ok = false;
      }
      if (ok) {
        const { error } = await supabase
          .from('content_reactions')
          .insert({ ...base, reaction });
        ok = !error;
      }
    }
    if (!ok) {
      setCounts(prevCounts);
      setMine(prevMine);
      toast.error('Не удалось сохранить реакцию');
      setBusy(false);
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({ counts: nextCounts, mine: nextMine }));
    } catch {
      // ignore storage errors
    }
    setBusy(false);

    if (reaction === 'repost' && !has) {
      const url = window.location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: title || document.title, url });
        } else {
          await navigator.clipboard.writeText(url);
          toast.success('Ссылка скопирована');
        }
      } catch {
        // user dismissed the share sheet
      }
    }
  };

  const button = (reaction: Reaction, Icon: typeof ThumbsUp, label: string) => {
    const active = mine.includes(reaction);
    const count = counts[reaction];
    return (
      <button
        type="button"
        aria-pressed={active}
        title={label}
        onClick={() => void toggle(reaction)}
        disabled={busy}
        className={`${baseClass} ${active ? activeClass : idleClass}`}
      >
        <Icon size={18} className={active ? 'fill-black' : ''} />
        <span className="tabular-nums">{formatCount(count)}</span>
      </button>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Реакции и поделиться">
      {button('like', ThumbsUp, 'Нравится')}
      {button('dislike', ThumbsDown, 'Не нравится')}
      {button('repost', Repeat2, 'Репост / поделиться')}
      <button
        type="button"
        title="Перейти к комментариям"
        onClick={() =>
          document.getElementById('watch-comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
        className={`${baseClass} ${idleClass}`}
      >
        <MessageSquare size={18} />
        <span>Комментарии</span>
      </button>
    </div>
  );
}
