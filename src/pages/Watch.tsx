import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Film,
  Grid,
  Star,
  Tv,
} from 'lucide-react';
import VideoPlayer from '@/components/VideoPlayer';
import { PremiumPlayerFrame, useCanWatchPremium } from '@/components/PremiumWatch';
import CommentsList from '@/components/CommentsList';
import { loadSeasons, seasonQuery, type Entry } from '@/components/episodeSeasons';
import {
  getMovieDetails,
  getMoviePosterUrl,
  getSeriesDetails,
  type TMDBMovie,
} from '@/utils/tmdbApi';

interface WatchProps {
  mediaType: 'movie' | 'series';
}

export default function Watch({ mediaType }: WatchProps) {
  const { id, season: seasonParam, episode: episodeParam } = useParams<{
    id: string;
    season?: string;
    episode?: string;
  }>();
  const navigate = useNavigate();

  const contentId = Number(id);
  const parsedSeason = seasonParam ? Math.max(0, Number(seasonParam)) : undefined;
  const parsedEpisode = episodeParam ? Math.max(1, Number(episodeParam)) : undefined;

  const [showAllEpisodes, setShowAllEpisodes] = useState(false);
  const [useAltPlayer, setUseAltPlayer] = useState(false);
  const { owner: premiumOwner, checked: premiumChecked } = useCanWatchPremium();

  // Fetch movie or series TMDB details
  const detailsQuery = useQuery<TMDBMovie>({
    queryKey: ['watch-details', mediaType, contentId],
    queryFn: () =>
      mediaType === 'movie'
        ? getMovieDetails(contentId)
        : getSeriesDetails(contentId),
    enabled: Number.isFinite(contentId) && contentId > 0,
    staleTime: 3600000,
  });

  // Fetch series seasons
  const seasonsQuery = useQuery({
    queryKey: ['episode-seasons', contentId, true],
    queryFn: () => loadSeasons(contentId, true),
    enabled: mediaType === 'series' && Number.isFinite(contentId) && contentId > 0,
    staleTime: 3600000,
  });

  const seasons = useMemo(() => {
    const raw = seasonsQuery.data || [];
    // Put regular seasons (1, 2, ...) first, specials (0) at the end
    return [...raw].sort(
      (a, b) => (a.season_number || Infinity) - (b.season_number || Infinity)
    );
  }, [seasonsQuery.data]);

  // Determine active season number
  const activeSeasonNumber = useMemo(() => {
    if (mediaType !== 'series') return 1;
    if (parsedSeason !== undefined && Number.isFinite(parsedSeason)) {
      if (seasons.length === 0 || seasons.some((s) => s.season_number === parsedSeason)) {
        return parsedSeason;
      }
    }
    return seasons[0]?.season_number ?? 1;
  }, [mediaType, parsedSeason, seasons]);

  const [selectedSeasonTab, setSelectedSeasonTab] = useState<number>(activeSeasonNumber);

  useEffect(() => {
    setSelectedSeasonTab(activeSeasonNumber);
  }, [activeSeasonNumber]);

  const seasonQueries = useQueries({
    queries:
      mediaType === 'series'
        ? seasons.map((s) => seasonQuery(contentId, s))
        : [],
  });

  const episodesBySeason = useMemo(() => {
    const map = new Map<number, Entry[]>();
    seasons.forEach((s, idx) => {
      const data = seasonQueries[idx]?.data;
      if (data) map.set(s.season_number, data);
    });
    return map;
  }, [seasons, seasonQueries]);

  const currentSeasonEpisodes = useMemo(
    () => episodesBySeason.get(activeSeasonNumber) || [],
    [episodesBySeason, activeSeasonNumber]
  );

  const activeEpisodeNumber = parsedEpisode ?? currentSeasonEpisodes[0]?.episode_number ?? 1;

  const activeEpisode: Entry | undefined = useMemo(() => {
    return (
      currentSeasonEpisodes.find((e) => e.episode_number === activeEpisodeNumber) ||
      currentSeasonEpisodes[0]
    );
  }, [currentSeasonEpisodes, activeEpisodeNumber]);

  // Flatten all episodes in playback order for Prev / Next navigation
  const flatEpisodes = useMemo(() => {
    const list: Array<{ season: number; episode: number; entry: Entry }> = [];
    for (const s of seasons) {
      const eps = episodesBySeason.get(s.season_number) || [];
      for (const ep of eps) {
        list.push({
          season: s.season_number,
          episode: ep.episode_number,
          entry: ep,
        });
      }
    }
    return list;
  }, [seasons, episodesBySeason]);

  const currentFlatIndex = flatEpisodes.findIndex(
    (item) =>
      item.season === activeSeasonNumber &&
      item.episode === (activeEpisode?.episode_number ?? activeEpisodeNumber)
  );

  const prevEp = currentFlatIndex > 0 ? flatEpisodes[currentFlatIndex - 1] : null;
  const nextEp =
    currentFlatIndex >= 0 && currentFlatIndex < flatEpisodes.length - 1
      ? flatEpisodes[currentFlatIndex + 1]
      : null;

  // Save last watched episode for series
  useEffect(() => {
    if (mediaType === 'series' && Number.isFinite(contentId) && contentId > 0) {
      try {
        localStorage.setItem(
          `rx-last-watch-series:${contentId}`,
          JSON.stringify({
            season: activeSeasonNumber,
            episode: activeEpisode?.episode_number ?? activeEpisodeNumber,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // ignore storage errors
      }
    }
  }, [mediaType, contentId, activeSeasonNumber, activeEpisode?.episode_number, activeEpisodeNumber]);

  const goToEpisode = (seasonNum: number, epNum: number) => {
    navigate(`/watch/series/${contentId}/${seasonNum}/${epNum}`);
  };

  const details = detailsQuery.data;
  const releaseYear = details?.release_date
    ? String(new Date(details.release_date).getFullYear())
    : '';
  const isAnimeHint = Boolean(details?.genres?.some((g) => g.id === 16));

  // Unique comment target ID:
  // - Movie: positive TMDB movie ID
  // - Series episode: negative TMDB episode ID (avoids any collision with positive movie IDs)
  const commentTargetId = useMemo(() => {
    if (mediaType === 'movie') return contentId;
    if (activeEpisode?.id) return -Math.abs(activeEpisode.id);
    return 0;
  }, [mediaType, contentId, activeEpisode?.id]);

  const backdropUrl = details?.backdrop_path
    ? `https://image.tmdb.org/t/p/original${details.backdrop_path}`
    : details?.poster_path
    ? `https://image.tmdb.org/t/p/w1280${details.poster_path}`
    : '';

  const posterUrl = getMoviePosterUrl(details?.poster_path ?? null, 'w342');
  const detailPath = mediaType === 'movie' ? `/movie/${contentId}` : `/series/${contentId}`;

  if (!Number.isFinite(contentId) || contentId <= 0) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <p className="text-muted-foreground mb-4">Контент не найден</p>
        <Link to="/" className="text-amber-400 hover:underline">
          На главную
        </Link>
      </div>
    );
  }

  const displayedSeasonEpisodes =
    episodesBySeason.get(selectedSeasonTab) || currentSeasonEpisodes;

  return (
    <div className="relative min-h-screen overflow-x-hidden pb-16 font-ui">
      {/* Side & full-page atmospheric artwork backdrop (like Jut.su reference) */}
      <div className="fixed inset-0 z-0 pointer-events-none select-none bg-[#07090e]">
        {backdropUrl && (
          <>
            <img
              src={backdropUrl}
              alt=""
              className="w-full h-full object-cover opacity-45 scale-[1.03]"
            />
            {/* Soft side glow preserves character/scene art on left & right flanks while keeping center readable */}
            <div className="absolute inset-0 bg-gradient-to-r from-black/25 via-black/75 to-black/25" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-[#07090e]" />
          </>
        )}
      </div>

      {/* Centered content column */}
      <div className="relative z-10 max-w-5xl mx-auto px-3 sm:px-6 pt-5 sm:pt-8 space-y-6">
        <div className="rounded-3xl border border-white/15 bg-[#0c0f16]/90 backdrop-blur-2xl shadow-[0_25px_100px_rgba(0,0,0,0.92)] p-4 sm:p-7 space-y-6">
          {/* Header bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div className="flex items-center gap-3.5 min-w-0">
              <Link to={detailPath} className="shrink-0 group">
                <img
                  src={posterUrl}
                  alt={details?.title || ''}
                  className="w-12 h-16 sm:w-14 sm:h-20 rounded-xl object-cover ring-1 ring-white/15 group-hover:ring-amber-400 transition-all shadow-lg"
                />
              </Link>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mb-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 font-medium text-zinc-200">
                    {mediaType === 'movie' ? (
                      <>
                        <Film className="w-3 h-3 text-amber-400" />
                        Фильм
                      </>
                    ) : (
                      <>
                        <Tv className="w-3 h-3 text-amber-400" />
                        Сериал
                      </>
                    )}
                  </span>
                  {releaseYear && <span>{releaseYear}</span>}
                  {details?.vote_average ? (
                    <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {details.vote_average.toFixed(1)}
                    </span>
                  ) : null}
                </div>

                <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-white leading-tight break-words">
                  {details?.title || 'Загрузка...'}
                  {mediaType === 'series' && (
                    <span className="text-amber-300 font-semibold">
                      {' '}
                      · {activeSeasonNumber > 0 ? `${activeSeasonNumber} сезон ` : 'Спецвыпуск '}
                      {activeEpisode?.episode_number ?? activeEpisodeNumber} серия
                    </span>
                  )}
                </h1>

                {mediaType === 'series' && activeEpisode?.name && (
                  <p className="text-sm text-zinc-400 mt-0.5 truncate">
                    {activeEpisode.name}
                  </p>
                )}
              </div>
            </div>

            <Link
              to={detailPath}
              className="inline-flex items-center justify-center gap-2 self-start sm:self-center shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/[0.14] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>К описанию</span>
            </Link>
          </div>

          {/* Centered Player */}
          {details && (
            <div className="space-y-3">
              {premiumOwner && !useAltPlayer ? (
                <>
                  <PremiumPlayerFrame
                    owner={premiumOwner}
                    kind={mediaType === 'movie' ? 'movie' : 'tv'}
                    id={contentId}
                    title={details.title}
                    season={mediaType === 'series' ? activeSeasonNumber : undefined}
                    episode={
                      mediaType === 'series'
                        ? activeEpisode?.episode_number ?? activeEpisodeNumber
                        : undefined
                    }
                    onEpisodeChange={(s, e) => goToEpisode(s, e)}
                    onUnavailable={() => setUseAltPlayer(true)}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setUseAltPlayer(true)}
                      className="text-xs text-zinc-400 hover:text-white underline transition-colors"
                    >
                      Переключить на резервные плееры (AniLibria / Kodik / VixSrc)
                    </button>
                  </div>
                </>
              ) : !premiumChecked ? (
                <div className="aspect-video w-full rounded-2xl border border-white/15 bg-black/70 flex items-center justify-center text-sm text-zinc-300">
                  Загрузка плеера…
                </div>
              ) : (
                <>
                  <VideoPlayer
                    mediaType={mediaType}
                    tmdbId={contentId}
                    title={details.title}
                    originalTitle={details.original_title}
                    year={releaseYear}
                    season={mediaType === 'series' ? activeSeasonNumber : undefined}
                    episode={
                      mediaType === 'series'
                        ? activeEpisode?.episode_number ?? activeEpisodeNumber
                        : undefined
                    }
                    posterUrl={
                      activeEpisode?.still_path
                        ? `https://image.tmdb.org/t/p/w780${activeEpisode.still_path}`
                        : backdropUrl || undefined
                    }
                    isAnimeHint={isAnimeHint}
                  />
                  {premiumOwner && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setUseAltPlayer(false)}
                        className="text-xs text-amber-300 hover:text-amber-200 underline transition-colors"
                      >
                        Вернуться к основному плееру
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Episode Prev / All Episodes / Next bar (Jut.su reference style) */}
          {mediaType === 'series' && (
            <div className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={!prevEp}
                  onClick={() => prevEp && goToEpisode(prevEp.season, prevEp.episode)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 text-sm font-semibold text-white hover:bg-white/[0.14] disabled:opacity-35 disabled:pointer-events-none transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>
                    {prevEp ? `${prevEp.episode} серия` : 'Начало'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAllEpisodes((v) => !v)}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-all ${
                    showAllEpisodes
                      ? 'bg-white text-black border-white'
                      : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <Grid className="w-4 h-4" />
                  <span>Список всех серий</span>
                </button>

                <button
                  type="button"
                  disabled={!nextEp}
                  onClick={() => nextEp && goToEpisode(nextEp.season, nextEp.episode)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-3 text-sm font-bold text-black hover:brightness-110 disabled:opacity-35 disabled:pointer-events-none transition-all shadow-lg shadow-emerald-500/20"
                >
                  <span>
                    {nextEp ? `${nextEp.episode} серия` : 'Последняя серия'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Season & Episode picker panel */}
              {(showAllEpisodes || seasons.length > 0) && (
                <div
                  className={`rounded-2xl border border-white/10 bg-black/35 p-4 space-y-3 ${
                    showAllEpisodes ? 'block' : 'hidden sm:block'
                  }`}
                >
                  {seasons.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-white/10">
                      {seasons.map((s) => {
                        const isSelected = selectedSeasonTab === s.season_number;
                        return (
                          <button
                            key={s.season_number}
                            type="button"
                            onClick={() => setSelectedSeasonTab(s.season_number)}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                              isSelected
                                ? 'bg-amber-400 text-black'
                                : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.14]'
                            }`}
                          >
                            {s.season_number > 0 ? `Сезон ${s.season_number}` : 'Спецвыпуски'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {displayedSeasonEpisodes.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2 max-h-60 overflow-y-auto pr-1">
                      {displayedSeasonEpisodes.map((ep) => {
                        const isCurrent =
                          selectedSeasonTab === activeSeasonNumber &&
                          ep.episode_number === (activeEpisode?.episode_number ?? activeEpisodeNumber);
                        return (
                          <button
                            key={ep.id}
                            type="button"
                            title={ep.name || `Серия ${ep.episode_number}`}
                            onClick={() => goToEpisode(selectedSeasonTab, ep.episode_number)}
                            className={`rounded-xl px-2.5 py-2 text-xs font-semibold border transition-all truncate ${
                              isCurrent
                                ? 'bg-white text-black border-white shadow-md'
                                : 'bg-white/[0.05] text-zinc-300 border-white/10 hover:bg-white/[0.14] hover:text-white'
                            }`}
                          >
                            {ep.episode_number} серия
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">Загружаем список серий...</p>
                  )}
                </div>
              )}

              {activeEpisode?.overview && (
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-sm text-zinc-300 leading-relaxed">
                  {activeEpisode.overview}
                </div>
              )}
            </div>
          )}

          {mediaType === 'movie' && details?.overview && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-sm text-zinc-300 leading-relaxed">
              {details.overview}
            </div>
          )}

          {/* Comments section just below the player for this specific episode or movie */}
          <div className="pt-2">
            {commentTargetId !== 0 ? (
              <CommentsList
                movieId={commentTargetId}
                title={
                  mediaType === 'movie'
                    ? 'Комментарии к фильму'
                    : `Комментарии к ${activeSeasonNumber > 0 ? `${activeSeasonNumber} сезону ` : ''}${
                        activeEpisode?.episode_number ?? activeEpisodeNumber
                      } серии`
                }
                placeholder={
                  mediaType === 'movie'
                    ? 'Напишите отзыв или комментарий к фильму...'
                    : 'Обсудите серию с другими зрителями...'
                }
              />
            ) : (
              <div className="rounded-2xl border border-white/10 bg-black/30 p-6 text-center text-sm text-zinc-400">
                Загружаем комментарии к серии...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
