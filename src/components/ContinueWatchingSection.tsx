import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, Trash2 } from 'lucide-react';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import {
  buildWatchPath,
  computeProgressPercent,
  formatPlaybackTime,
  type PlaybackProgressEntry,
} from '@/services/playbackProgressService';
import { getMovieDetails, getMoviePosterUrl, getSeriesDetails } from '@/utils/tmdbApi';
import { useCanWatchPremium } from '@/components/PremiumWatch';

interface ContinueWatchCardProps {
  entry: PlaybackProgressEntry;
  onRemove?: (entry: PlaybackProgressEntry) => void;
}

export function ContinueWatchCard({ entry, onRemove }: ContinueWatchCardProps) {
  const needsRemoteMeta = !entry.posterPath || !entry.title;
  const metaQuery = useQuery({
    queryKey: ['continue-meta', entry.kind, entry.tmdbId],
    queryFn: () =>
      entry.kind === 'movie'
        ? getMovieDetails(entry.tmdbId)
        : getSeriesDetails(entry.tmdbId),
    enabled: needsRemoteMeta,
    staleTime: 1000 * 60 * 60,
  });

  const resolvedTitle = entry.title || metaQuery.data?.title || `#${entry.tmdbId}`;
  const posterPath = entry.posterPath ?? metaQuery.data?.poster_path ?? null;
  const posterUrl = getMoviePosterUrl(posterPath, 'w342');
  const percent = computeProgressPercent(entry);
  const watchPath = buildWatchPath(entry);

  return (
    <div className="group relative rounded-2xl border border-white/[0.08] bg-card/60 hover:bg-card/90 hover:border-white/25 transition-all overflow-hidden shadow-md">
      <Link to={watchPath} className="flex items-stretch gap-3.5 p-3">
        {/* Poster + YouTube-style progress bar */}
        <div className="relative w-20 sm:w-24 aspect-[2/3] shrink-0 rounded-xl overflow-hidden bg-zinc-950 ring-1 ring-white/10">
          {posterPath ? (
            <img
              src={posterUrl}
              alt={resolvedTitle}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[10px] text-zinc-500">
              {entry.kind === 'movie' ? 'Фильм' : 'Сериал'}
            </div>
          )}
          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg">
              <Play className="w-4 h-4 fill-black ml-0.5" />
            </span>
          </div>
          {percent > 0 && (
            <div className="absolute bottom-0 left-0 right-0 h-[4px] bg-black/75">
              <div
                className="h-full bg-[#ff0033] shadow-[0_0_8px_rgba(255,0,51,0.85)]"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5 pr-5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-medium text-zinc-200">
                {entry.kind === 'movie' ? 'Фильм' : 'Сериал'}
              </span>
              {entry.kind === 'tv' && (entry.season || entry.episode) ? (
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-zinc-300">
                  {entry.season || 1} сезон · {entry.episode || 1} серия
                </span>
              ) : null}
            </div>
            <h3 className="text-sm sm:text-base font-bold text-foreground line-clamp-2 group-hover:text-white transition-colors">
              {resolvedTitle}
            </h3>
          </div>

          <div className="space-y-1.5 pt-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {entry.finished
                  ? 'Просмотрено'
                  : entry.isEstimated && entry.seconds <= 0
                  ? 'Открыто в плеере'
                  : `Остановка: ${formatPlaybackTime(entry.seconds)}`}
              </span>
              <span className="tabular-nums font-semibold text-zinc-300">{percent}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#ff0033] rounded-full"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        </div>
      </Link>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove(entry);
          }}
          title="Удалить из истории"
          aria-label="Удалить из истории"
          className="absolute top-2.5 right-2.5 p-1.5 rounded-full text-zinc-400 hover:text-red-400 hover:bg-black/70 opacity-0 group-hover:opacity-100 transition-all"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export default function ContinueWatchingSection() {
  const { entries, userId } = usePlaybackProgress();
  const { owner, checked } = useCanWatchPremium();

  // Watch history is part of the premium player surface: accounts without a
  // subscription don't see the section at all.
  if (!checked || !owner) return null;

  // Guests only see this section when they already watched something on this
  // device; signed-in users always get it, with history synced to the account.
  if (!userId && entries.length === 0) return null;

  const recentThree = entries.slice(0, 3);

  return (
    <section className="mb-14 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Продолжить просмотр</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {userId
              ? 'Последние 3 просмотренных тайтла — история синхронизирована с аккаунтом'
              : 'Последние 3 просмотренных тайтла на этом устройстве — войдите, чтобы синхронизировать с аккаунтом'}
          </p>
        </div>
        <Link
          to="/player"
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-card/70 px-4 py-2 text-xs sm:text-sm font-semibold text-foreground hover:bg-white hover:text-black transition-colors"
        >
          <span>Плеер и вся история ({entries.length})</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      {recentThree.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {recentThree.map((entry) => (
            <ContinueWatchCard
              key={`${entry.kind}:${entry.tmdbId}`}
              entry={entry}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-white/[0.08] bg-card/40 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-foreground">История просмотра пока пуста</p>
            <p className="text-xs text-muted-foreground mt-1">
              Откройте любой фильм или сериал и нажмите «Смотреть» — последние 3 тайтла появятся здесь.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/movies"
              className="rounded-full bg-white text-black px-4 py-2 text-xs font-bold hover:bg-white/90 transition"
            >
              К фильмам
            </Link>
            <Link
              to="/series"
              className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold hover:bg-white/10 transition"
            >
              К сериалам
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
