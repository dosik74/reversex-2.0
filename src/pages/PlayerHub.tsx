import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, Play, RefreshCw, Search, Tv } from 'lucide-react';
import { ContinueWatchCard } from '@/components/ContinueWatchingSection';
import { useCanWatchPremium } from '@/components/PremiumWatch';
import { Input } from '@/components/ui/input';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { computeProgressPercent } from '@/services/playbackProgressService';

type TypeFilter = 'all' | 'movie' | 'tv';
type StatusFilter = 'all' | 'in_progress' | 'finished';
type SortOrder = 'recent' | 'title' | 'progress';

export default function PlayerHub() {
  const { owner, checked } = useCanWatchPremium();
  const { entries, loadingHistory, removeProgress, refreshHistory } = usePlaybackProgress();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('recent');

  const counts = useMemo(() => {
    return {
      all: entries.length,
      movie: entries.filter((e) => e.kind === 'movie').length,
      tv: entries.filter((e) => e.kind === 'tv').length,
      inProgress: entries.filter((e) => !e.finished).length,
      finished: entries.filter((e) => e.finished).length,
    };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((entry) => {
      if (typeFilter !== 'all' && entry.kind !== typeFilter) return false;
      if (statusFilter === 'in_progress' && entry.finished) return false;
      if (statusFilter === 'finished' && !entry.finished) return false;
      if (q && !(entry.title || '').toLowerCase().includes(q) && !String(entry.tmdbId).includes(q)) {
        return false;
      }
      return true;
    });

    if (sortOrder === 'title') {
      return [...list].sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ru'));
    }
    if (sortOrder === 'progress') {
      return [...list].sort((a, b) => computeProgressPercent(b) - computeProgressPercent(a));
    }
    return list;
  }, [entries, typeFilter, statusFilter, search, sortOrder]);

  if (!checked) {
    return (
      <div className="container mx-auto px-4 py-16 text-center text-sm text-muted-foreground">
        Проверяем доступ к плееру…
      </div>
    );
  }

  if (!owner) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-16">
        <div className="rounded-3xl border border-white/[0.08] bg-card/60 p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center">
            <Play className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold">Раздел «Плеер» доступен для премиум-аккаунтов</h1>
          <p className="text-sm text-muted-foreground">
            Здесь хранится полная история всех просмотренных фильмов, сериалов и аниме с быстрым продолжением просмотра и фильтрами.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              to="/movies"
              className="rounded-full bg-white text-black px-5 py-2 text-xs font-bold hover:bg-white/90 transition"
            >
              Перейти к фильмам
            </Link>
            <Link
              to="/series"
              className="rounded-full border border-white/15 px-5 py-2 text-xs font-semibold hover:bg-white/10 transition"
            >
              Перейти к сериалам
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Плеер и история просмотра</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Все просмотренные фильмы и сериалы — продолжайте с того места, где остановились
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshHistory()}
          disabled={loadingHistory}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-card/70 px-4 py-2 text-xs font-semibold hover:bg-white/10 transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-white/[0.08] bg-card/60 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по названию в истории..."
              className="pl-10 bg-black/50 border-white/10 rounded-xl"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['recent', 'Недавние'],
                ['title', 'По названию'],
                ['progress', 'По прогрессу'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSortOrder(key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  sortOrder === key
                    ? 'bg-white text-black border-white'
                    : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {/* Type filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground mr-1">Тип:</span>
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                typeFilter === 'all'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              Все ({counts.all})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('movie')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                typeFilter === 'movie'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              <Film className="w-3 h-3" />
              <span>Фильмы ({counts.movie})</span>
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('tv')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                typeFilter === 'tv'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              <Tv className="w-3 h-3" />
              <span>Сериалы ({counts.tv})</span>
            </button>
          </div>

          {/* Status filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground mr-1">Статус:</span>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                statusFilter === 'all'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              Все
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('in_progress')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                statusFilter === 'in_progress'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              Недосмотренные ({counts.inProgress})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('finished')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                statusFilter === 'finished'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/40 text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
              }`}
            >
              Просмотренные ({counts.finished})
            </button>
          </div>
        </div>
      </div>

      {/* Results grid */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((entry) => (
            <ContinueWatchCard
              key={`${entry.kind}:${entry.tmdbId}`}
              entry={entry}
              onRemove={(item) => removeProgress(item.kind, item.tmdbId)}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-white/[0.08] bg-card/40 p-10 text-center space-y-3">
          <p className="text-base font-semibold">
            {entries.length === 0 ? 'Вы ещё ничего не смотрели' : 'По выбранным фильтрам ничего не найдено'}
          </p>
          <p className="text-xs text-muted-foreground">
            {entries.length === 0
              ? 'Откройте любой фильм или сериал и нажмите «Смотреть», чтобы история появилась здесь.'
              : 'Попробуйте сбросить фильтры или изменить поисковый запрос.'}
          </p>
        </div>
      )}
    </div>
  );
}
