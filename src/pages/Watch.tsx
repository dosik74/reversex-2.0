import { useActivityTitle } from '@/hooks/useAnalytics';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import VideoPlayer from '@/components/VideoPlayer';
import CvhPlayer from '@/components/CvhPlayer';
import TorrentPlayer from '@/components/TorrentPlayer';
import { manifestHeight, playerNames, preferredPlayers, type PreferredPlayer } from '@/services/preferredPlayers';
import { isAnime } from '@/utils/animeGenre';
import { mergedSeasonLabel } from '@/utils/mergedSeasons';
import { bookmarkCategory } from '@/utils/bookmarkCategory';
import { fetchServerRussianPlayers, loadCvhEpisode, loadKodikEpisode, resolvePlayerSources } from '@/services/playerService';
import { fetchTorrentsForMedia, pickBestTorrent } from '@/services/torrentService';
import { PremiumPlayerFrame, useCanWatchPremium } from '@/components/PremiumWatch';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { Crown } from 'lucide-react';
import CommentsList from '@/components/CommentsList';
import WatchSocialBar from '@/components/WatchSocialBar';
import { toast } from 'sonner';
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

  const [openPanel, setOpenPanel] = useState<'season' | 'player' | 'episodes' | null>(null);
  const togglePanel = (id: 'season' | 'player' | 'episodes') =>
    setOpenPanel((prev) => (prev === id ? null : id));
  const autoSwitchRef = useRef(false);
  const [autoSwitchToast, setAutoSwitchToast] = useState<{ season: number; episode: number; name?: string; title: string } | null>(null);
  type Mode = 'primary' | 'torrents' | 'backup' | 'vidrift' | 'cvh' | 'kodik' | PreferredPlayer;
  const [manualChoice, setManualChoice] = useState<{key: string; mode: Mode}>();
  const [primaryOverride, setPrimaryOverride] = useState<'auto' | 'torrents'>('auto');
  const { owner: premiumOwner, checked: premiumChecked } = useCanWatchPremium();
  const { getProgress, recordProgress, historyReady, loadingHistory } = usePlaybackProgress();

  useEffect(() => {
    setPrimaryOverride('auto');
  }, [mediaType, contentId]);

  // Opening `/watch/series/:id` (the "Смотреть" button) should continue the
  // episode the viewer stopped at — on any device — instead of season 1/ep 1.
  useEffect(() => {
    if (mediaType !== 'series' || !Number.isFinite(contentId) || contentId <= 0) return;
    if (parsedSeason !== undefined || parsedEpisode !== undefined) return;
    if (!historyReady || loadingHistory) return;

    const saved = getProgress('series', contentId).entry;
    if (saved && saved.tmdbId === contentId) {
      if (saved.episode && saved.episode > 0) {
        const s = saved.season ?? 1;
        navigate(`/watch/series/${contentId}/${s}/${saved.episode}`, { replace: true });
      }
      return;
    }

    try {
      const raw = localStorage.getItem(`rx-last-watch-series:${contentId}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { season?: number; episode?: number };
      const ep = Number(parsed?.episode);
      if (Number.isFinite(ep) && ep > 0) {
        const season = Number.isFinite(Number(parsed?.season)) ? Number(parsed.season) : 1;
        navigate(`/watch/series/${contentId}/${Math.max(0, season)}/${ep}`, { replace: true });
      }
    } catch {
      // ignore broken local record
    }
  }, [mediaType, contentId, parsedSeason, parsedEpisode, historyReady, loadingHistory, getProgress, navigate]);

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
    return [...raw].sort(
      (a, b) => (a.season_number || Infinity) - (b.season_number || Infinity)
    );
  }, [seasonsQuery.data]);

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
  const searchKey = [premiumOwner, mediaType, contentId, activeSeasonNumber, activeEpisode?.episode_number ?? activeEpisodeNumber].join('/');
  const [readyPlayer, setReadyPlayer] = useState('');
  const [exhaustedVidrift, setExhaustedVidrift] = useState('');
  useEffect(() => { setReadyPlayer(''); setExhaustedVidrift(''); }, [searchKey]);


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

  useEffect(() => {
    if (mediaType !== 'series' || !Number.isFinite(contentId) || contentId <= 0) return;
    // `/watch/series/:id` without an episode is only an entry point that
    // redirects to the last watched episode: do not overwrite that memory with
    // the default season 1 / episode 1 before the redirect happens.
    if (parsedSeason === undefined || parsedEpisode === undefined) return;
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
  }, [
    mediaType,
    contentId,
    parsedSeason,
    parsedEpisode,
    activeSeasonNumber,
    activeEpisode?.episode_number,
    activeEpisodeNumber,
  ]);

  const goToEpisode = (seasonNum: number, epNum: number) => {
    navigate(`/watch/series/${contentId}/${seasonNum}/${epNum}`);
  };

  const goNextEpisode = useCallback(() => {
    autoSwitchRef.current = true;
    if (nextEp) goToEpisode(nextEp.season, nextEp.episode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextEp?.season, nextEp?.episode, contentId]);

  const details = detailsQuery.data;
  useActivityTitle(details?.title);
  const releaseYear = details?.release_date
    ? String(new Date(details.release_date).getFullYear())
    : '';
  const isAnimeHint = Boolean(details?.genres?.some((g) => g.id === 16));
  const animeSeries = mediaType === 'series' && Boolean(details) && (
    isAnime(details?.original_language, details?.genres?.map(g => g.id) ?? []) ||
    bookmarkCategory({contentType:'series',contentId:String(contentId)}) === 'anime'
  );
  const episodeNumber = activeEpisode?.episode_number ?? activeEpisodeNumber;
  const modeKey = animeSeries ? [contentId,activeSeasonNumber,episodeNumber].join('/') : mediaType+'/'+contentId;
  useEffect(() => { setManualChoice(prev => prev?.key === modeKey ? prev : undefined); }, [modeKey]);
  const playerMode = manualChoice?.key === modeKey ? manualChoice.mode : 'primary';
  const setPlayerMode = (mode:Mode) => setManualChoice({key:modeKey,mode});
  // Accordion panels close themselves once a choice navigates or switches.
  useEffect(() => { setOpenPanel(null); }, [activeSeasonNumber, episodeNumber]);
  useEffect(() => { setOpenPanel((prev) => (prev === 'player' ? null : prev)); }, [playerMode]);
  useEffect(() => {
    if (openPanel !== 'episodes') return;
    document.querySelector('[data-current-episode="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [openPanel]);
  // Arrow keys switch episodes when the page (not the player iframe) has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.key === 'ArrowRight' && nextEp) { e.preventDefault(); goToEpisode(nextEp.season, nextEp.episode); }
      else if (e.key === 'ArrowLeft' && prevEp) { e.preventDefault(); goToEpisode(prevEp.season, prevEp.episode); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevEp, nextEp]);
  // After an automatic switch, announce the new episode in the player's
  // top-left corner (number + episode title) for a few seconds.
  useEffect(() => {
    if (!autoSwitchRef.current) return;
    autoSwitchRef.current = false;
    setAutoSwitchToast({
      season: activeSeasonNumber,
      episode: episodeNumber,
      name: activeEpisode?.name,
      title: details?.title || '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeasonNumber, episodeNumber]);
  useEffect(() => {
    if (autoSwitchToast && activeEpisode?.name && !autoSwitchToast.name) {
      setAutoSwitchToast((t) => (t && !t.name ? { ...t, name: activeEpisode.name } : t));
    }
  }, [activeEpisode?.name, autoSwitchToast]);
  useEffect(() => {
    if (!autoSwitchToast) return;
    const timer = window.setTimeout(() => setAutoSwitchToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [autoSwitchToast]);
  const showKodik = animeSeries && playerMode === 'kodik';
  const showCvh = animeSeries && (playerMode === 'primary' || playerMode === 'cvh');
  const showAnimePlayer = animeSeries && (playerMode === 'primary' || playerMode === 'cvh' || playerMode === 'kodik');
  const cvhQuery = useQuery({
    queryKey: ['cvh-episode', contentId, activeSeasonNumber, episodeNumber],
    enabled: showCvh && Boolean(premiumOwner),
    queryFn: () => loadCvhEpisode({
      mediaType: 'series', tmdbId: contentId, title: details!.title, originalTitle: details!.original_title,
      year: releaseYear, season: activeSeasonNumber, episode: episodeNumber,
    }),
    retry: false,
    staleTime: 300_000,
    refetchOnWindowFocus: false,
  });
  // CVH is the primary anime player; Kodik takes over automatically when CVH
  // has no source for this episode, or when the viewer picks Kodik explicitly.
  const kodikQuery = useQuery({
    queryKey: ['kodik-episode', contentId, activeSeasonNumber, episodeNumber],
    enabled: Boolean(premiumOwner) && (showKodik || (animeSeries && playerMode === 'primary' && cvhQuery.isFetched && !cvhQuery.data)),
    queryFn: () => loadKodikEpisode({
      mediaType: 'series', tmdbId: contentId, title: details!.title, originalTitle: details!.original_title,
      year: releaseYear, season: activeSeasonNumber, episode: episodeNumber,
    }),
    retry: false,
    staleTime: 300_000,
    refetchOnWindowFocus: false,
  });
  const preferredMode = playerMode === 'collaps' || playerMode === 'alloha';
  const isSmartMoviePrimary = premiumChecked && !premiumOwner && mediaType === 'movie' && !isAnimeHint;
  const movieRuntimeMinutes = details?.runtime || 105;

  const preferredQuery = useQuery({
    queryKey: ['preferred-players', searchKey],
    enabled: Boolean(premiumOwner && details && (!animeSeries || preferredMode)),
    queryFn: () => fetchServerRussianPlayers({
      mediaType, tmdbId: contentId, title: details!.title, originalTitle: details!.original_title,
      season: activeSeasonNumber, episode: activeEpisode?.episode_number ?? activeEpisodeNumber,
      year: releaseYear, premium: true,
    }, null, isAnimeHint, (activeEpisode?.runtime || details!.runtime || (mediaType === 'movie' ? 105 : 24)) * 60, true),
    staleTime: 300_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const { choices, automatic } = preferredPlayers(preferredQuery.data ?? []);
  const autoMode = !showAnimePlayer && (playerMode === 'primary' || preferredMode);
  // Start both searches together. Never replace an already confirmed player with a late result.
  const selected = premiumOwner && autoMode && !animeSeries
    ? (preferredMode ? choices[playerMode] : undefined) ?? (readyPlayer === searchKey ? undefined : automatic)
    : premiumOwner && preferredMode ? choices[playerMode] : undefined;
  const usePrimary = autoMode || playerMode === 'vidrift';

  const movieSourcesQuery = useQuery({
    queryKey: ['watch-movie-sources', contentId, details?.title, details?.original_title, releaseYear],
    queryFn: () =>
      resolvePlayerSources({
        mediaType: 'movie',
        tmdbId: contentId,
        title: details!.title,
        originalTitle: details!.original_title,
        year: releaseYear,
        isAnimeHint: false,
      }),
    enabled: Boolean(details) && isSmartMoviePrimary && Boolean(premiumOwner) && Number.isFinite(contentId) && contentId > 0,
    staleTime: 300_000,
  });

  // Pre-resolve the full source list in parallel with the Vidrift search so
  // the fallback VideoPlayer mounts instantly when Vidrift exhausts, instead
  // of starting a fresh multi-second resolve behind a black player area.
  const premiumSourcesQuery = useQuery({
    queryKey: ['watch-premium-sources', searchKey],
    queryFn: () =>
      resolvePlayerSources({
        mediaType,
        tmdbId: contentId,
        title: details!.title,
        originalTitle: details!.original_title,
        year: releaseYear,
        season: mediaType === 'series' ? activeSeasonNumber : undefined,
        episode: mediaType === 'series' ? activeEpisode?.episode_number ?? activeEpisodeNumber : undefined,
        isAnimeHint,
        premium: true,
      }),
    enabled: Boolean(premiumOwner && details && !animeSeries && Number.isFinite(contentId) && contentId > 0),
    staleTime: 300_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const usePremiumPreload = Boolean(premiumOwner && !animeSeries && !premiumSourcesQuery.isError);

  const movieTorrentsQuery = useQuery({
    queryKey: ['watch-movie-torrents', contentId, details?.title, details?.original_title, releaseYear],
    queryFn: () =>
      fetchTorrentsForMedia({
        mediaType: 'movie',
        tmdbId: contentId,
        title: details!.title,
        originalTitle: details!.original_title,
        year: releaseYear,
        isAnimeHint: false,
      }),
    enabled: Boolean(details) && isSmartMoviePrimary && Boolean(premiumOwner) && Number.isFinite(contentId) && contentId > 0,
    staleTime: 300_000,
  });

  const torrServerOnlineQuery = useQuery({
    queryKey: ['watch-torrserver-probe'],
    queryFn: async () => {
      let base = 'http://127.0.0.1:8090';
      try {
        base = (localStorage.getItem('rx-torrserver-url') || base).trim().replace(/\/+$/, '');
      } catch {
        // ignore
      }
      try {
        const res = await fetch(`${base}/echo`, { signal: AbortSignal.timeout(800) });
        return res.ok;
      } catch {
        return false;
      }
    },
    enabled: isSmartMoviePrimary && Boolean(premiumOwner),
    staleTime: 30_000,
  });

  const verifiedCollapsSource = useMemo(
    () =>
      movieSourcesQuery.data?.sources.find(
        (s) => s.provider === 'collaps' && s.verifiedByManifest
      ),
    [movieSourcesQuery.data?.sources]
  );

  const bestMovieTorrent = useMemo(
    () =>
      pickBestTorrent(movieTorrentsQuery.data?.torrents || [], {
        mediaType: 'movie',
        runtimeMinutes: movieRuntimeMinutes,
        preferBrowserFriendly: true,
      }),
    [movieTorrentsQuery.data?.torrents, movieRuntimeMinutes]
  );

  const torrentFallbackLabel = useMemo(() => {
    if (!bestMovieTorrent) return null;
    const parts = [
      bestMovieTorrent.quality,
      bestMovieTorrent.isRussian ? bestMovieTorrent.voices?.[0] || 'Русский' : 'Оригинал',
      bestMovieTorrent.size,
      bestMovieTorrent.seeds > 0 ? `${bestMovieTorrent.seeds} сидов` : null,
    ].filter(Boolean);
    return `Запасной: Торрент (${parts.join(' · ')})`;
  }, [bestMovieTorrent]);

  // Record a lightweight "opened in player" marker for players whose playback
  // position cannot be read in-page (external iframes, embedded Vidrift before
  // its first progress event). It is saved to the account as well and never
  // overwrites real saved progress.
  useEffect(() => {
    if (!details || !Number.isFinite(contentId) || contentId <= 0) return;
    // Wait for the synced account history: on a fresh device the placeholder
    // must not be created before the real saved position arrives.
    if (!historyReady || loadingHistory) return;
    const timer = window.setTimeout(() => {
      const current = getProgress(mediaType, contentId);
      const epNum = mediaType === 'series' ? activeEpisode?.episode_number ?? activeEpisodeNumber : 0;
      const sNum = mediaType === 'series' ? activeSeasonNumber : 0;
      const runtimeSec =
        (activeEpisode?.runtime || details.runtime || (mediaType === 'movie' ? 105 : 24)) * 60;

      const sameEpisode =
        mediaType === 'movie' ||
        (Number(current.entry?.season ?? 1) === sNum && Number(current.entry?.episode ?? 1) === epNum);
      if (!current.entry || !sameEpisode) {
        recordProgress({
          kind: mediaType,
          tmdbId: contentId,
          title: details.title,
          posterPath: details.poster_path,
          season: sNum,
          episode: epNum,
          seconds: 0,
          duration: runtimeSec,
          finished: false,
          isEstimated: true,
        });
      }
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [details, contentId, mediaType, activeSeasonNumber, activeEpisode?.episode_number, activeEpisode?.runtime, activeEpisodeNumber, getProgress, recordProgress, historyReady, loadingHistory]);

  const commentTargetId = useMemo(() => {
    if (mediaType === 'movie') return contentId;
    if (activeEpisode?.id) return -Math.abs(activeEpisode.id);
    return 0;
  }, [mediaType, contentId, activeEpisode?.id]);

  // Current playback position for comment timecodes: live <video> when an
  // in-page player is mounted, otherwise the saved resume position.
  const getPlaybackSeconds = useCallback((): number | null => {
    const videos = Array.from(document.querySelectorAll('video'));
    const active = videos.find((v) => Number.isFinite(v.currentTime) && v.duration > 0) || videos[0];
    if (active && Number.isFinite(active.currentTime)) return Math.floor(active.currentTime);
    const entry = getProgress(mediaType, contentId).entry;
    if (entry && !entry.isEstimated && Number.isFinite(entry.seconds)) {
      return Math.floor(entry.seconds);
    }
    return null;
  }, [getProgress, mediaType, contentId]);

  const seekToSeconds = useCallback(
    (seconds: number) => {
      const videos = Array.from(document.querySelectorAll('video'));
      const active = videos.find((v) => Number.isFinite(v.duration) && v.duration > 0) || videos[0];
      if (!active) {
        toast.info('В этом плеере перемотка по таймкоду недоступна — выберите встроенный плеер');
        return;
      }
      active.currentTime = Math.max(0, seconds);
      void active.play?.().catch(() => {});
      document.getElementById('watch-player')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    []
  );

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
        <Link to="/" className="text-white hover:underline">
          На главную
        </Link>
      </div>
    );
  }

  const displayedSeasonEpisodes =
    episodesBySeason.get(selectedSeasonTab) || currentSeasonEpisodes;

  const panel = (id: 'season' | 'player' | 'episodes', children: ReactNode) => (
    <div
      style={{ display: 'grid', gridTemplateRows: openPanel === id ? '1fr' : '0fr', opacity: openPanel === id ? 1 : 0 }}
      className="overflow-hidden transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none"
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
  const chevron = (id: 'season' | 'player' | 'episodes') => (
    <span aria-hidden className={`inline-block text-[11px] leading-none transition-transform duration-300 motion-reduce:transition-none ${openPanel === id ? 'rotate-180' : ''}`}>▾</span>
  );
  const mainControlClass = 'min-h-11 rounded-full border border-white/15 bg-white/[0.04] px-4 text-sm font-semibold text-zinc-100 inline-flex items-center gap-2 hover:bg-white/[0.08] transition-colors';
  const mainControlActiveClass = 'min-h-11 rounded-full border border-white bg-white px-4 text-sm font-semibold text-black inline-flex items-center gap-2 transition-colors';
  const currentSeasonLabel = activeSeasonNumber > 0
    ? `Сезон ${activeSeasonNumber}${mergedSeasonLabel(contentId, activeSeasonNumber) ? ` · ${mergedSeasonLabel(contentId, activeSeasonNumber)}` : ''}`
    : 'Спецвыпуски';
  const playerButtonLabel =
    playerMode === 'torrents' ? 'Торренты' :
    animeSeries ? (
      playerMode === 'cvh' ? 'CVH' :
      playerMode === 'kodik' ? 'Kodik' :
      playerMode === 'backup' ? 'Другие плееры' :
      preferredMode ? (playerNames as Record<string, string>)[playerMode] :
      cvhQuery.data ? 'CVH' : kodikQuery.data ? 'Kodik' : 'CVH'
    ) :
    playerMode === 'backup' ? 'Другие плееры' :
    selected ? playerNames[selected.provider] :
    premiumOwner ? 'Автопоиск RU 1080p+' : 'Основной плеер';

  return (
    <div className="relative min-h-screen overflow-x-hidden pb-16 font-ui">
      {/* Side & full-page atmospheric artwork backdrop */}
      <div className="fixed inset-0 z-0 pointer-events-none select-none bg-black">
        {backdropUrl && (
          <>
            <img
              src={backdropUrl}
              alt=""
              className="w-full h-full object-cover opacity-45 scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-black/25 via-black/80 to-black/25" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black" />
          </>
        )}
      </div>

      {/* Centered content column (deepest black) */}
      <div className="relative z-10 max-w-5xl mx-auto px-3 sm:px-6 pt-5 sm:pt-8 space-y-6">
        <div className="rounded-3xl border border-white/[0.08] bg-[#020203]/95 backdrop-blur-2xl shadow-[0_25px_100px_rgba(0,0,0,0.98)] p-4 sm:p-7 space-y-6">
          {/* Header bar (no icons) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
            <div className="flex items-center gap-4 min-w-0">
              <Link to={detailPath} className="shrink-0 group">
                <img
                  src={posterUrl}
                  alt={details?.title || ''}
                  className="w-12 h-16 sm:w-14 sm:h-20 rounded-xl object-cover ring-1 ring-white/15 group-hover:ring-white/60 transition-all shadow-lg"
                />
              </Link>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mb-1.5">
                  <span className="rounded-full bg-black border border-white/[0.08] px-2.5 py-0.5 font-medium text-zinc-200">
                    {mediaType === 'movie' ? 'Фильм' : 'Сериал'}
                  </span>
                  {releaseYear && <span>{releaseYear}</span>}
                  {details?.vote_average ? (
                    <span className="text-zinc-200 font-semibold">
                      {details.vote_average.toFixed(1)}
                    </span>
                  ) : null}
                </div>

                <h1 className="font-monplesir text-3xl sm:text-4xl md:text-5xl font-normal text-white leading-[1.15] break-words">
                  {details?.title || 'Загрузка...'}
                </h1>

                {mediaType === 'series' && (
                  <p className="text-sm text-zinc-300 mt-1">
                    {activeSeasonNumber > 0
                      ? `${activeSeasonNumber} сезон${mergedSeasonLabel(contentId, activeSeasonNumber) ? ` · ${mergedSeasonLabel(contentId, activeSeasonNumber)}` : ''} `
                      : 'Спецвыпуск '}
                    {activeEpisode?.episode_number ?? activeEpisodeNumber} серия
                    {activeEpisode?.name ? ` · ${activeEpisode.name}` : ''}
                  </p>
                )}
              </div>
            </div>

            <Link
              to={detailPath}
              className="inline-flex items-center justify-center self-start sm:self-center shrink-0 rounded-full border border-white/[0.12] bg-black px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/[0.08] transition-colors"
            >
              К описанию
            </Link>
          </div>

          {/* Seasons live in the animated panel under the main controls below */}

          {/* Centered Player — playback is a Premium privilege: without an
              active premium subscription no player (Vidrift, in-page,
              torrent or anime CVH/Kodik) is mounted at all. */}
          {!premiumChecked ? (
            <div id="watch-player" className="scroll-mt-24">
              <div
                className="aspect-video w-full rounded-2xl border border-white/[0.08] bg-black flex items-center justify-center text-sm text-zinc-400"
                role="status"
              >
                Проверяем премиум-подписку…
              </div>
            </div>
          ) : !premiumOwner ? (
            <div id="watch-player" className="scroll-mt-24">
              <div className="aspect-video w-full rounded-2xl border border-white/[0.08] bg-black flex flex-col items-center justify-center gap-3 px-6 text-center">
                <Crown size={36} className="text-amber-400" />
                <p className="text-lg sm:text-xl font-bold text-white">Просмотр доступен только пользователям Premium</p>
                <p className="text-sm text-zinc-400 max-w-md">
                  Плеер на ReverseX — привилегия премиум-подписки. Описание фильма, оценки и комментарии остаются открыты.
                </p>
                <Link
                  to={detailPath}
                  className="mt-1 inline-flex items-center justify-center rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black hover:bg-white/90 transition-colors"
                >
                  К описанию
                </Link>
              </div>
            </div>
          ) : details && (
            <div id="watch-player" className="space-y-3 scroll-mt-24">
              {/* Four main controls; season/player/episodes open as animated panels */}
              <div className="flex flex-wrap items-center gap-2">
                {mediaType === 'series' && seasons.length > 1 && (
                  <button type="button" aria-expanded={openPanel === 'season'} onClick={() => togglePanel('season')} className={mainControlClass}>
                    {currentSeasonLabel}{chevron('season')}
                  </button>
                )}
                <button type="button" aria-expanded={openPanel === 'player'} onClick={() => togglePanel('player')} className={mainControlClass}>
                  Плеер: {playerButtonLabel}{chevron('player')}
                </button>
                <button
                  type="button"
                  aria-pressed={playerMode === 'torrents'}
                  onClick={() => setPlayerMode('torrents')}
                  className={playerMode === 'torrents' ? mainControlActiveClass : mainControlClass}
                >
                  Торренты
                </button>
                {mediaType === 'series' && (
                  <button type="button" aria-expanded={openPanel === 'episodes'} onClick={() => togglePanel('episodes')} className={mainControlClass}>
                    Серии{chevron('episodes')}
                  </button>
                )}
              </div>

              {mediaType === 'series' && seasons.length > 1 && panel('season', (
                <div className="flex flex-wrap items-center gap-1.5 pt-1" role="tablist" aria-label="Сезоны">
                  {seasons.map((s) => {
                    const label = mergedSeasonLabel(contentId, s.season_number);
                    const isActive = s.season_number === activeSeasonNumber;
                    return (
                      <button
                        key={s.season_number}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() =>
                          goToEpisode(s.season_number, episodesBySeason.get(s.season_number)?.[0]?.episode_number ?? 1)
                        }
                        className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${
                          isActive
                            ? 'bg-white text-black'
                            : 'border border-white/[0.12] bg-black text-zinc-200 hover:bg-white/[0.08]'
                        }`}
                      >
                        {s.season_number > 0
                          ? `Сезон ${s.season_number}${label ? ` · ${label}` : ''}`
                          : 'Спецвыпуски'}
                      </button>
                    );
                  })}
                </div>
              ))}

              {panel('player', (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                {animeSeries && (
                  <>
                    <button type="button" aria-pressed={playerMode === 'cvh' || (playerMode === 'primary' && Boolean(cvhQuery.data))}
                      onClick={() => setPlayerMode('cvh')}
                      className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-semibold text-zinc-200 aria-pressed:bg-white aria-pressed:text-black">
                      CVH
                    </button>
                    <button type="button" aria-pressed={showKodik || (playerMode === 'primary' && !cvhQuery.data && Boolean(kodikQuery.data))}
                      onClick={() => setPlayerMode('kodik')}
                      className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-semibold text-zinc-200 aria-pressed:bg-white aria-pressed:text-black">
                      Kodik
                    </button>
                  </>
                )}
                {premiumOwner && (['collaps','alloha'] as const).map(provider => (
                  <button type="button" key={provider} disabled={!animeSeries && !choices[provider]}
                    aria-pressed={animeSeries ? playerMode === provider : selected?.provider === provider}
                    className="min-h-11 rounded-full border border-white/15 px-4 text-sm font-semibold text-zinc-200 aria-pressed:bg-white aria-pressed:text-black disabled:opacity-40"
                    title={animeSeries || choices[provider] ? playerNames[provider] : preferredQuery.isLoading ? 'Проверяем доступность' : 'Нет источника для этого тайтла или серии'}
                    onClick={() => setPlayerMode(provider)}>
                    {playerNames[provider]}
                  </button>
                ))}
                {(!animeSeries || premiumOwner) && <button
                  type="button"
                  onClick={() => { setExhaustedVidrift(''); setPlayerMode(premiumOwner ? 'vidrift' : 'primary'); }}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold border transition-colors ${
                    usePrimary && !selected && !(animeSeries && preferredMode)
                      ? 'bg-white text-black border-white'
                      : 'bg-black text-zinc-300 border-white/[0.1] hover:bg-white/[0.08]'
                  }`}
                >
                  {premiumOwner ? 'Автопоиск RU 1080p+' : 'Основной плеер'}
                </button>}
                {/* Торренты вынесены в отдельную главную кнопку */}
                {(premiumOwner || animeSeries) && (
                  <button
                    type="button"
                    onClick={() => setPlayerMode('backup')}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold border transition-colors ${
                      playerMode === 'backup'
                        ? 'bg-white text-black border-white'
                        : 'bg-black text-zinc-300 border-white/[0.1] hover:bg-white/[0.08]'
                    }`}
                  >
                    Другие плееры
                  </button>
                )}
                </div>
              ))}

              {mediaType === 'series' && panel('episodes', (
                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={!prevEp}
                      onClick={() => prevEp && goToEpisode(prevEp.season, prevEp.episode)}
                      className="inline-flex items-center justify-center rounded-xl border border-white/[0.08] bg-black px-4 py-3 text-sm font-semibold text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-all"
                    >
                      {prevEp ? `${prevEp.episode} серия` : 'Начало'}
                    </button>
                    <button
                      type="button"
                      disabled={!nextEp}
                      onClick={() => nextEp && goToEpisode(nextEp.season, nextEp.episode)}
                      className="inline-flex items-center justify-center rounded-xl bg-white px-4 py-3 text-sm font-bold text-black hover:bg-white/90 disabled:opacity-35 disabled:pointer-events-none transition-all"
                    >
                      {nextEp ? `${nextEp.episode} серия` : 'Последняя серия'}
                    </button>
                  </div>

                  <div className="rounded-2xl border border-white/[0.08] bg-black p-4 space-y-3">
                    {seasons.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-white/[0.08]">
                        {seasons.map((s) => {
                          const isSelected = selectedSeasonTab === s.season_number;
                          return (
                            <button
                              key={s.season_number}
                              type="button"
                              onClick={() => setSelectedSeasonTab(s.season_number)}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                isSelected
                                  ? 'bg-white text-black'
                                  : 'bg-[#050507] text-zinc-300 border border-white/[0.08] hover:bg-white/[0.08]'
                              }`}
                            >
                              {s.season_number > 0
                                ? `Сезон ${s.season_number}${mergedSeasonLabel(contentId, s.season_number) ? ` · ${mergedSeasonLabel(contentId, s.season_number)}` : ''}`
                                : 'Спецвыпуски'}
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
                              data-current-episode={isCurrent || undefined}
                              title={ep.name || `Серия ${ep.episode_number}`}
                              onClick={() => goToEpisode(selectedSeasonTab, ep.episode_number)}
                              className={`rounded-xl px-2.5 py-2 text-xs font-semibold border transition-all truncate ${
                                isCurrent
                                  ? 'bg-white text-black border-white shadow-md'
                                  : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08] hover:text-white'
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
                </div>
              ))}

              <div className="relative">
              {showAnimePlayer || (animeSeries && premiumOwner && preferredMode && !selected) ? (
                (() => {
                  const animeSrc = preferredMode ? null
                    : playerMode === 'kodik' ? kodikQuery.data
                    : playerMode === 'cvh' ? cvhQuery.data
                    : (cvhQuery.data ?? kodikQuery.data);
                  if (animeSrc) {
                    return animeSrc.provider === 'cvh' ? (
                      <CvhPlayer
                        key={`cvh-${contentId}`}
                        embedUrl={animeSrc.url}
                        cvhVideoId={animeSrc.cvhVideoId}
                        tmdbId={contentId}
                        title={details.title}
                        originalTitle={details.original_title}
                        season={activeSeasonNumber}
                        episode={episodeNumber}
                        durationSeconds={(activeEpisode?.runtime || details.runtime || 24) * 60}
                        onNextEpisode={nextEp ? goNextEpisode : undefined}
                      />
                    ) : (
                      <iframe key={modeKey + animeSrc.provider} src={animeSrc.url}
                        title={'Kodik · ' + details.title}
                        className="aspect-video w-full rounded-2xl border-0 bg-black"
                        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                        allowFullScreen referrerPolicy="origin" />
                    );
                  }
                  const activeQuery = preferredMode ? preferredQuery
                    : showKodik ? kodikQuery
                    : (cvhQuery.isFetched && !cvhQuery.data ? kodikQuery : cvhQuery);
                  const activeName = preferredMode ? playerNames[playerMode]
                    : activeQuery === kodikQuery ? 'Kodik' : 'CVH';
                  return (
                    <div role="status" className="aspect-video grid place-content-center gap-3 rounded-2xl bg-black text-center text-sm text-zinc-300">
                      {activeQuery.isFetching
                        ? 'Подключаем ' + activeName + '…'
                        : <>
                          <p>Серия недоступна в этом плеере</p>
                          <div className="flex flex-wrap justify-center gap-2">
                            <button className="rounded-full border border-white/20 px-4 py-3"
                              onClick={() => void activeQuery.refetch()}>Повторить</button>
                            <button className="rounded-full bg-white px-4 py-3 text-black"
                              onClick={() => setPlayerMode('backup')}>Другие плееры</button>
                          </div>
                        </>}
                    </div>
                  );
                })()
              ) : selected ? (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-400">
                    {typeof selected.translation === 'string' ? selected.translation : selected.languageLabel} · {selected.verifiedByManifest
                      ? 'До ' + manifestHeight(selected) + 'p по данным источника'
                      : 'Качество и озвучку можно проверить в плеере'}
                  </p>
                  <iframe key={searchKey + selected.url} src={selected.url}
                    title={playerNames[selected.provider] + ' · ' + details.title}
                    className="aspect-video w-full rounded-2xl border-0 bg-black"
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                    allowFullScreen referrerPolicy="origin" />
                </div>
              ) : playerMode === 'torrents' ? (
                <TorrentPlayer
                  mediaType={mediaType}
                  tmdbId={contentId}
                  title={details.title}
                  originalTitle={details.original_title}
                  year={releaseYear}
                  runtimeMinutes={details.runtime}
                  isAnimeHint={isAnimeHint}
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
                  posterPath={details.poster_path}
                />
              ) : usePrimary && isSmartMoviePrimary ? (
                (() => {
                  const hasHealthyRu1080Torrent = Boolean(
                    bestMovieTorrent?.isRussian &&
                      bestMovieTorrent.qualityRank >= 1080 &&
                      bestMovieTorrent.seeds >= 3
                  );
                  const torrOnline = Boolean(torrServerOnlineQuery.data);
                  const hasOnlineRussian = Boolean(movieSourcesQuery.data?.hasRussianAudio);

                  if (primaryOverride === 'torrents') {
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2">
                          <span className="text-xs text-zinc-300">
                            Включён запасной режим раздач (озвучка, размер, длительность и сиды учтены)
                          </span>
                          <button
                            type="button"
                            onClick={() => setPrimaryOverride('auto')}
                            className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white hover:bg-white/10 transition"
                          >
                            Вернуться к онлайн-плееру
                          </button>
                        </div>
                        <TorrentPlayer
                          mediaType="movie"
                          tmdbId={contentId}
                          title={details.title}
                          originalTitle={details.original_title}
                          year={releaseYear}
                          runtimeMinutes={details.runtime}
                          isAnimeHint={false}
                          posterUrl={backdropUrl || undefined}
                          posterPath={details.poster_path}
                        />
                      </div>
                    );
                  }

                  if (
                    movieSourcesQuery.isLoading ||
                    (!verifiedCollapsSource && !hasOnlineRussian && movieTorrentsQuery.isLoading)
                  ) {
                    return (
                      <div className="aspect-video w-full rounded-2xl border border-white/[0.08] bg-black flex items-center justify-center text-sm text-zinc-300">
                        Проверяем манифесты Collaps (1080p и русская озвучка) и каталог раздач…
                      </div>
                    );
                  }

                  // 1. Prefer built-in Collaps when its manifest confirms BOTH Russian audio and 1080p+
                  if (verifiedCollapsSource) {
                    return (
                      <VideoPlayer
                        mediaType="movie"
                        tmdbId={contentId}
                        title={details.title}
                        originalTitle={details.original_title}
                        year={releaseYear}
                        posterUrl={backdropUrl || undefined}
                        posterPath={details.poster_path}
                        isAnimeHint={false}
                        preloadedResolution={movieSourcesQuery.data}
                        preloadedLoading={false}
                        onOpenTorrents={() => setPrimaryOverride('torrents')}
                        torrentFallbackLabel={torrentFallbackLabel}
                      />
                    );
                  }

                  // 2. If Collaps did not confirm both and TorrServer has a healthy 1080p Russian torrent, use it
                  if (
                    hasHealthyRu1080Torrent &&
                    (torrOnline || !hasOnlineRussian)
                  ) {
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-black px-3.5 py-2">
                          <span className="text-xs text-emerald-300">
                            Подобран торрент с русской озвучкой в {bestMovieTorrent?.quality}
                            {bestMovieTorrent?.size ? ` · ${bestMovieTorrent.size}` : ''}
                            {bestMovieTorrent?.seeds ? ` · ${bestMovieTorrent.seeds} сидов` : ''}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPlayerMode('backup')}
                              className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-zinc-200 hover:bg-white/10 transition"
                            >
                              Онлайн-плееры
                            </button>
                          </div>
                        </div>
                        <TorrentPlayer
                          mediaType="movie"
                          tmdbId={contentId}
                          title={details.title}
                          originalTitle={details.original_title}
                          year={releaseYear}
                          runtimeMinutes={details.runtime}
                          isAnimeHint={false}
                          posterUrl={backdropUrl || undefined}
                          posterPath={details.poster_path}
                        />
                      </div>
                    );
                  }

                  return (
                    <VideoPlayer
                      mediaType="movie"
                      tmdbId={contentId}
                      title={details.title}
                      originalTitle={details.original_title}
                      year={releaseYear}
                      posterUrl={backdropUrl || undefined}
                      posterPath={details.poster_path}
                      preloadedResolution={movieSourcesQuery.data}
                      onOpenTorrents={() => setPrimaryOverride('torrents')}
                      torrentFallbackLabel={torrentFallbackLabel}
                    />
                  );
                })()
              ) : usePrimary && premiumOwner && exhaustedVidrift !== searchKey ? (
                <PremiumPlayerFrame
                  key={`${premiumOwner}/${mediaType}/${contentId}/${playerMode}`}
                  owner={premiumOwner}
                  kind={mediaType === 'movie' ? 'movie' : 'tv'}
                  id={contentId}
                  title={details.title}
                  posterPath={details.poster_path}
                  season={mediaType === 'series' ? activeSeasonNumber : undefined}
                  episode={
                    mediaType === 'series'
                      ? activeEpisode?.episode_number ?? activeEpisodeNumber
                      : undefined
                  }
                  runtimeSeconds={
                    (activeEpisode?.runtime || details.runtime || (mediaType === 'movie' ? 105 : 24)) * 60
                  }
                  onEpisodeChange={(s, e) => goToEpisode(s, e)}
                  onNextEpisode={nextEp ? goNextEpisode : undefined}
                  originalTitle={details.original_title}
                  onReady={() => setReadyPlayer(searchKey)}
                  onUnavailable={() => { setReadyPlayer(''); setExhaustedVidrift(searchKey); }}
                />
              ) : !premiumChecked && usePrimary ? (
                <div className="aspect-video w-full rounded-2xl border border-white/[0.08] bg-black flex items-center justify-center text-sm text-zinc-300">
                  Загрузка плеера…
                </div>
              ) : (
                <VideoPlayer
                  key={`${premiumOwner}/${mediaType}/${contentId}/${playerMode}`}
                  excludeKodik={animeSeries && playerMode === 'backup'}
                  excludeCvh={animeSeries && playerMode === 'backup'}
                  strict={usePrimary && Boolean(premiumOwner)}
                  premium={Boolean(premiumOwner)}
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
                  posterPath={details.poster_path}
                  isAnimeHint={isAnimeHint}
                  preloadedResolution={isSmartMoviePrimary ? movieSourcesQuery.data : usePremiumPreload ? (premiumSourcesQuery.data ?? null) : undefined}
                  preloadedLoading={isSmartMoviePrimary ? movieSourcesQuery.isLoading : usePremiumPreload ? premiumSourcesQuery.isLoading : undefined}
                  onOpenTorrents={() => setPlayerMode('torrents')}
                  torrentFallbackLabel={torrentFallbackLabel}
                  onNextEpisode={nextEp ? goNextEpisode : undefined}
                />
              )}
              {autoSwitchToast && (
                <button
                  type="button"
                  onClick={() => setAutoSwitchToast(null)}
                  aria-label="Закрыть уведомление о следующей серии"
                  className="absolute left-4 top-4 z-30 max-w-[82%] rounded-2xl border border-white/15 bg-black/85 px-4 py-3 text-left shadow-2xl backdrop-blur-md transition hover:bg-black/95"
                >
                  <span className="block text-[11px] font-semibold text-zinc-400">Следующая серия</span>
                  <span className="mt-0.5 block truncate text-sm font-bold text-white">
                    {autoSwitchToast.episode} серия{autoSwitchToast.name ? ` · ${autoSwitchToast.name}` : ''}
                  </span>
                  <span className="block truncate text-xs text-zinc-400">
                    {autoSwitchToast.title}
                    {autoSwitchToast.season > 0 ? ` · Сезон ${autoSwitchToast.season}` : ' · Спецвыпуск'}
                  </span>
                </button>
              )}
              </div>
            </div>
          )}

          {mediaType === 'series' && (activeEpisode?.overview || details?.overview) && (
            <div className="rounded-xl border border-white/[0.08] bg-black px-5 py-4 font-soyuz text-base sm:text-lg text-zinc-200 leading-relaxed">
              {activeEpisode?.overview || details?.overview}
            </div>
          )}

          {mediaType === 'movie' && details?.overview && (
            <div className="rounded-xl border border-white/[0.08] bg-black px-5 py-4 font-soyuz text-base sm:text-lg text-zinc-200 leading-relaxed">
              {details.overview}
            </div>
          )}

          {/* Social actions (YouTube-style): like / dislike / repost for this
              movie or episode; counts are shared across all accounts. */}
          {Number.isFinite(contentId) && contentId > 0 && (
            <WatchSocialBar
              kind={mediaType === 'movie' ? 'movie' : 'series'}
              tmdbId={contentId}
              title={details?.title}
              season={mediaType === 'series' ? activeSeasonNumber : 0}
              episode={
                mediaType === 'series' ? (activeEpisode?.episode_number ?? activeEpisodeNumber) : 0
              }
            />
          )}

          {/* Comments section just below the player for this specific episode or movie */}
          <div id="watch-comments" className="pt-2 scroll-mt-24">
            {commentTargetId !== 0 ? (
              <CommentsList
                movieId={commentTargetId}
                getCurrentSeconds={getPlaybackSeconds}
                onSeekTo={seekToSeconds}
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
              <div className="rounded-2xl border border-white/[0.08] bg-black p-6 text-center text-sm text-zinc-400">
                Загружаем комментарии к серии...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
