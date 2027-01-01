import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { SpeechButton } from './SpeechButton';
import { ChoiceMenu } from './ui/ChoiceMenu';
import { streamChoices } from '@/services/sourceSearch';
import { getResumeTarget, formatPlaybackTime } from '@/services/playbackProgressService';
import { toast } from 'sonner';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import {
  fetchSkipTimes,
  resolvePlayerSources,
  type PlayerResolution,
  type PlayerSource,
  type SkipInterval,
} from '@/services/playerService';
import { useNextEpisodeCountdown } from '@/hooks/useNextEpisodeCountdown';
import { EpisodeToast, FullscreenToggleButton, NextEpisodeCard, SkipSegmentButton, type EpisodeToastData } from '@/components/PlayerOverlays';
import { useFullscreenToggle } from '@/hooks/useFullscreenToggle';

interface VideoPlayerProps {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
  posterUrl?: string;
  posterPath?: string | null;
  isAnimeHint?: boolean;
  premium?: boolean;
  strict?: boolean;
  excludeKodik?: boolean;
  excludeCvh?: boolean;
  preloadedResolution?: PlayerResolution | null;
  preloadedLoading?: boolean;
  onOpenTorrents?: () => void;
  torrentFallbackLabel?: string | null;
  onNextEpisode?: () => void;
  autoplay?: boolean;
  episodeToast?: EpisodeToastData | null;
  onDismissEpisodeToast?: () => void;
}

export default function VideoPlayer({
  mediaType,
  tmdbId,
  title,
  originalTitle,
  year,
  season,
  episode,
  posterUrl,
  posterPath,
  isAnimeHint,
  premium,
  strict = false,
  excludeKodik = false,
  excludeCvh = false,
  preloadedResolution,
  preloadedLoading,
  onOpenTorrents,
  torrentFallbackLabel,
  onNextEpisode,
  autoplay,
  episodeToast,
  onDismissEpisodeToast,
}: VideoPlayerProps) {
  const [resolution, setResolution] = useState<PlayerResolution | null>(preloadedResolution ?? null);
  const [activeSource, setActiveSource] = useState<PlayerSource | null>(preloadedResolution?.defaultSource ?? null);
  const [selectedQualityUrl, setSelectedQualityUrl] = useState<string>(
    preloadedResolution?.defaultSource?.qualities?.[0]?.url || preloadedResolution?.defaultSource?.url || ''
  );
  const [loading, setLoading] = useState(preloadedResolution ? false : true);
  const [hlsError, setHlsError] = useState<string | null>(null);
  const [hlsRussianMissing, setHlsRussianMissing] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [skipIntervals, setSkipIntervals] = useState<SkipInterval[]>([]);

  const [audioTracks,setAudioTracks] = useState<readonly (readonly [string,string])[]>([]);
  const [audioIndex,setAudioIndex] = useState(-1);
  const [bitrate,setBitrate] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreenToggle(frameRef);
  const hlsRef = useRef<Hls | null>(null);
  const notifiedKeyRef = useRef<string>('');
  const lastSavedSecRef = useRef<number>(-1);
  const resumedKeyRef = useRef('');
  const lastVideoKeyRef = useRef('');
  const pendingResumeRef = useRef(0);
  const saveProgressRef = useRef<() => void>(() => {});
  const restartRef = useRef<() => void>(() => {});
  const { recordProgress, getProgress, historyReady } = usePlaybackProgress();

  const activeMp4Url =
    activeSource?.kind === 'mp4' ? selectedQualityUrl || activeSource.url : undefined;
  // Changing HLS quality re-attaches the stream to the <video> element, so the
  // stream URL is part of the key: the element remounts and resumes instead of
  // silently restarting from 0:00 and overwriting saved progress.
  const videoKey = activeMp4Url
    ? activeMp4Url
    : activeSource
    ? `${activeSource.id}:${selectedQualityUrl || activeSource.url}`
    : '';
  const episodeKey =
    mediaType === 'series' ? `${season ?? 1}:${episode ?? 1}` : 'movie';
  const resumeKey = `${mediaType}-${tmdbId}-${episodeKey}:${videoKey}`;

  const tryResumeVideo = useCallback(
    (key: string) => {
      const v = videoRef.current;
      if (!v || !key || resumedKeyRef.current === key) return;
      if (v.readyState < 1) return;
      const entry = getProgress(mediaType, tmdbId).entry;
      const target = getResumeTarget(entry, {
        kind: mediaType === 'movie' ? 'movie' : 'tv',
        season,
        episode,
        duration: Number.isFinite(v.duration) && v.duration > 30 ? v.duration : null,
      });
      if (target > 0) {
        if (v.currentTime >= 5) {
          // The viewer already started from the beginning: never yank them back.
          resumedKeyRef.current = key;
          return;
        }
        resumedKeyRef.current = key;
        pendingResumeRef.current = target;
        lastSavedSecRef.current = target;
        v.currentTime = target;
        toast.info(`Продолжено с ${formatPlaybackTime(target)}`, {
          action: {
            label: 'С начала',
            onClick: () => restartRef.current(),
          },
        });
        return;
      }
      // Without a loaded account history yet, retry when it arrives.
      if (historyReady) resumedKeyRef.current = key;
    },
    [getProgress, historyReady, mediaType, tmdbId, season, episode]
  );

  useEffect(() => {
    if (!resumeKey) return;
    if (lastVideoKeyRef.current !== resumeKey) {
      lastVideoKeyRef.current = resumeKey;
      lastSavedSecRef.current = -1;
      pendingResumeRef.current = 0;
    }
    tryResumeVideo(resumeKey);
  }, [resumeKey, tryResumeVideo, activeSource, selectedQualityUrl]);

  // Save the exact position when leaving the tab or navigating away.
  useEffect(() => {
    const save = () => saveProgressRef.current();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') save();
    };
    // Capture phase: record the exact position before the provider's own
    // bubble-phase pagehide/visibility handler flushes the outbox.
    window.addEventListener('pagehide', save, { capture: true });
    window.addEventListener('beforeunload', save, { capture: true });
    document.addEventListener('visibilitychange', onVisibility, { capture: true });
    return () => {
      window.removeEventListener('pagehide', save, { capture: true });
      window.removeEventListener('beforeunload', save, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility, { capture: true });
    };
  }, []);

  useEffect(
    () => () => {
      const v = videoRef.current;
      if (v && v.currentTime > 0) saveProgressRef.current();
    },
    []
  );

  useEffect(() => {
    if (preloadedResolution !== undefined) {
      setHlsError(null);
      setHlsRussianMissing(false);
      lastSavedSecRef.current = -1;
      if (preloadedLoading) {
        setLoading(true);
        return;
      }
      if (preloadedResolution) {
        setResolution(preloadedResolution);
        setActiveSource(preloadedResolution.defaultSource);
        setSelectedQualityUrl(
          preloadedResolution.defaultSource.qualities?.[0]?.url || preloadedResolution.defaultSource.url
        );
        setLoading(false);
        const noticeKey = `${mediaType}-${tmdbId}-${season ?? 0}-${episode ?? 0}`;
        if (!preloadedResolution.hasRussianAudio && notifiedKeyRef.current !== noticeKey) {
          notifiedKeyRef.current = noticeKey;
          toast.warning('Русская озвучка не найдена', {
            description: 'Для этого тайтла/серии нет русской дорожки, запущен оригинальный плеер.',
            duration: 5000,
          });
        }
      }
      return;
    }

    let cancelled = false;
    setLoading(true);
    setHlsError(null);
    setHlsRussianMissing(false);
    lastSavedSecRef.current = -1;

    resolvePlayerSources({
      mediaType,
      tmdbId,
      title,
      originalTitle,
      year,
      season,
      episode,
      isAnimeHint,
      premium,
      requireRussianHd: strict,
      excludeKodik,
      excludeCvh,
    })
      .then((res) => {
        if (cancelled) return;
        if (strict) {
          const sources = res.sources.flatMap(source => {
            if (source.language !== 'ru' || (source.videoBitrateMbps && source.videoBitrateMbps < 5)) return [];
            if (source.kind === 'iframe') {
              const height = Math.max(source.hlsMaxHeight || 0,source.dashMaxHeight || 0) || source.maxHeight || 0;
              return height >= 1080 && (source.verifiedByManifest || source.id.startsWith('premium-')) ? [source] : [];
            }
            const qualities = source.qualities?.filter(q => /^(1080|1440|2160)p$/i.test(q.label)).sort((a,b) => parseInt(b.label)-parseInt(a.label));
            if (qualities?.length) return [{ ...source, qualities, url: qualities[0].url }];
            return source.kind === 'mp4' && !source.qualities?.length ? [source] : [];
          });
          sources.sort((a,b) => (b.videoBitrateMbps || 0) - (a.videoBitrateMbps || 0));
          setResolution({ ...res, sources });
          setActiveSource(sources[0] ?? null);
          setSelectedQualityUrl(sources[0]?.url ?? '');
          return;
        }
        setResolution(res);
        setActiveSource(res.defaultSource);
        setSelectedQualityUrl(res.defaultSource.qualities?.[0]?.url || res.defaultSource.url);

        const noticeKey = `${mediaType}-${tmdbId}-${season ?? 0}-${episode ?? 0}`;
        if (!res.hasRussianAudio && notifiedKeyRef.current !== noticeKey) {
          notifiedKeyRef.current = noticeKey;
          toast.warning('Русская озвучка не найдена', {
            description: 'Для этого тайтла/серии нет русской дорожки, запущен оригинальный плеер.',
            duration: 5000,
          });
        }
      })
      .catch(() => { if (!cancelled) { setActiveSource(null); setResolution(null); } })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mediaType, tmdbId, title, originalTitle, year, season, episode, isAnimeHint, premium, strict, excludeKodik, excludeCvh, preloadedResolution, preloadedLoading]);

  useEffect(() => {
    setAudioTracks([]);
    setBitrate(0);
    setAudioIndex(-1);
    if (!activeSource || activeSource.kind !== 'hls') {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const streamUrl = selectedQualityUrl || activeSource.url;
    const video = videoRef.current;
    if (!video || !streamUrl) return;

    setHlsError(null);
    setHlsRussianMissing(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!strict) return;
        const levels = hls.levels.map((level,index) => ({level,index}))
          .filter(({level}) => (!level.height || level.height >= 1080) && (!level.bitrate || level.bitrate >= 5000000))
          .sort((a,b) => b.level.bitrate - a.level.bitrate);
        if (!levels.length) {
          setHlsError('В потоке нет подходящего качества.');
          return;
        }
        hls.startLevel = levels[0].index;
        hls.currentLevel = levels[0].index;
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_,data) => {
        setBitrate((hls.levels[data.level]?.bitrate || 0) / 1e6);
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        const tracks = data.audioTracks || [];
        if (!tracks.length) { setAudioTracks([]); return; }
        const available = streamChoices({ audios: tracks.map((track,index) => ({
          label: track.name || track.lang || '', lang: track.lang, channels: track.channels, value: String(index),
        })) }).audio;
        if (available.length) {
          const index = Number(available[0].value);
          hls.audioTrack = index;
          setAudioIndex(index);
          setAudioTracks(available.map(t => [t.value,t.label] as const));
          setHlsRussianMissing(false);
        } else if (strict) {
          setHlsError('Русская дорожка отсутствует.');
        } else if (activeSource.language !== 'ru') {
          setHlsRussianMissing(true);
        }
      });
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_,data) => setAudioIndex(data.id));

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setHlsError('Не удалось загрузить поток. Попробуйте другой источник или качество.');
        }
      });

      hls.loadSource(streamUrl);
      hls.attachMedia(video);
      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
    } else {
      setHlsError('Ваш браузер не поддерживает воспроизведение HLS.');
    }
  }, [activeSource, selectedQualityUrl, strict]);

  const [readyUrl, setReadyUrl] = useState('');
  useEffect(() => {
    if (!strict || !activeSource || activeSource.kind === 'iframe' || readyUrl === activeSource.url) return;
    const timer = window.setTimeout(() => setHlsError('Источник не ответил.'), 12000);
    return () => window.clearTimeout(timer);
  }, [strict, activeSource, readyUrl]);

  useEffect(() => {
    if (!strict || !activeSource || !hlsError) return;
    const sources = resolution?.sources ?? [];
    const next = sources[sources.findIndex(s => s.id === activeSource.id) + 1];
    setHlsError(null);
    setReadyUrl('');
    setActiveSource(next ?? null);
    setSelectedQualityUrl(next?.url ?? '');
  }, [strict, activeSource, resolution, hlsError]);

  useEffect(() => {
    setPositionSec(0);
  }, [tmdbId, season, episode, activeSource?.id]);

  useEffect(() => {
    if (mediaType !== 'series' || !isAnimeHint) { setSkipIntervals([]); return; }
    let cancelled = false;
    fetchSkipTimes({ title, originalTitle, year, season, episode })
      .then((items) => { if (!cancelled) setSkipIntervals(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [mediaType, isAnimeHint, title, originalTitle, year, season, episode]);

  // Auto-next: capture intent from the prop on the navigation render, then
  // start playback once the new episode's source is ready.
  const autoplayIntentRef = useRef(false);
  useEffect(() => {
    if (autoplay) autoplayIntentRef.current = true;
  }, [autoplay]);
  useEffect(() => {
    if (!autoplayIntentRef.current || loading || !activeSource) return;
    autoplayIntentRef.current = false;
    videoRef.current?.play().catch(() => undefined);
  }, [loading, activeSource, selectedQualityUrl]);

  const activeSkip = skipIntervals.find((i) => positionSec >= i.start - 1 && positionSec < i.end) ?? null;
  const playerDuration = videoDuration || resolution?.runtimeSeconds || 0;
  const nextCountdown = useNextEpisodeCountdown({
    position: positionSec,
    duration: playerDuration,
    enabled: Boolean(onNextEpisode) && mediaType === 'series',
    onNext: () => onNextEpisode?.(),
  });
  const handleSkip = () => {
    const v = videoRef.current;
    if (!v || !activeSkip) return;
    v.currentTime = activeSkip.end;
    setPositionSec(activeSkip.end);
  };

  const handleSelectSource = (src: PlayerSource) => {
    // Remember the exact moment before the <video> element is replaced.
    saveProgressRef.current();
    setReadyUrl('');
    setActiveSource(src);
    setSelectedQualityUrl(src.qualities?.[0]?.url || src.url);
    setHlsError(null);
    setHlsRussianMissing(false);
    if (src.language !== 'ru') {
      toast.warning('В выбранном источнике русская озвучка не гарантирована', {
        description: 'Если в плеере нет русской дорожки, выберите русские субтитры в настройках.',
      });
    }
  };

  const handleVideoProgress = (finished = false, force = false, allowZero = false) => {
    const v = videoRef.current;
    if (!v) return;
    const sec = Math.floor(v.currentTime || 0);
    // Position 0:00 is not recorded implicitly (a freshly opened player must
    // not erase saved progress); only an explicit seek to the start does.
    if (!finished && sec <= 0 && !allowZero) return;
    // A transient 0 while the resume seek is being applied must not erase the
    // saved position.
    if (!finished && pendingResumeRef.current > 0 && sec < pendingResumeRef.current - 2) {
      return;
    }
    if (!finished && !force && Math.abs(sec - lastSavedSecRef.current) < 4) return;
    lastSavedSecRef.current = sec;
    const dur =
      Number.isFinite(v.duration) && v.duration > 0
        ? v.duration
        : resolution?.runtimeSeconds;
    recordProgress({
      kind: mediaType,
      tmdbId,
      title,
      posterPath,
      season: mediaType === 'series' ? season : 0,
      episode: mediaType === 'series' ? episode : 0,
      seconds: sec,
      duration: dur,
      finished,
      flushNow: force,
    });
  };
  saveProgressRef.current = () => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.currentTime) && v.currentTime > 0) {
      handleVideoProgress(false, true);
    }
  };
  restartRef.current = () => {
    const el = videoRef.current;
    pendingResumeRef.current = 0;
    lastSavedSecRef.current = 0;
    if (el) el.currentTime = 0;
    // Explicit restart: reset the saved position to the beginning right away.
    handleVideoProgress(false, true, true);
  };

  const showMissingRussianBanner =
    !loading &&
    !strict && resolution &&
    (!resolution.hasRussianAudio || activeSource?.language !== 'ru' || hlsRussianMissing);

  return (
    <div className="space-y-3">
      {/* Top toolbar: Language & Quality switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-white/[0.06] px-3 py-1 text-xs font-semibold text-zinc-200">
            Язык по умолчанию: Русский
          </span>

          {!loading && activeSource && (
            activeSource.language === 'ru' && !hlsRussianMissing ? (
              <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
                {activeSource.translation || activeSource.languageLabel}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-medium text-amber-300">
                Русской озвучки нет
              </span>
            )
          )}

          {!loading && activeSource?.verifiedByManifest && (
            <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/[0.08] px-3 py-1 text-xs font-semibold text-zinc-200">
              До {Math.max(activeSource.hlsMaxHeight || 0,activeSource.dashMaxHeight || 0) || activeSource.maxHeight}p по манифесту
            </span>
          )}
          {!loading && premium && activeSource?.kind === 'hls' && Hls.isSupported() && (
            <SpeechButton key={activeSource.id} video={videoRef} />
          )}
          {strict && bitrate > 0 && <span className="text-xs text-zinc-300">Заявлено {bitrate.toFixed(1)} Мбит/с</span>}
          {premium && audioTracks.length > 1 && (
            <ChoiceMenu label="Русская озвучка" value={audioIndex} choices={audioTracks}
              className="h-11 max-w-full w-auto"
              onChange={value => { if (hlsRef.current) hlsRef.current.audioTrack = Number(value); }} />
          )}
        </div>

        {onOpenTorrents && (
          <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenTorrents}
                className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.12] bg-[#050507] text-zinc-200 hover:bg-white/[0.08] transition-colors"
              >
                {torrentFallbackLabel || 'Запасной: Торренты (1080p / 4K)'}
              </button>
          </div>
        )}

        {!strict && (activeSource?.kind === 'hls' || activeSource?.kind === 'mp4') &&
          activeSource.qualities &&
          activeSource.qualities.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-400 mr-1">Качество:</span>
              {activeSource.qualities.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => {
                    // Switching the stream remounts the player: keep the exact
                    // position so playback continues where it was.
                    saveProgressRef.current();
                    setSelectedQualityUrl(q.url);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    selectedQualityUrl === q.url
                      ? 'bg-white text-black'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}
      </div>

      {/* Notification when Russian language is unavailable */}
      {showMissingRussianBanner && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/35 bg-black px-4 py-3 text-sm text-amber-100"
        >
          <p className="font-semibold text-amber-300">Русская озвучка отсутствует</p>
          <p className="text-xs sm:text-sm text-amber-100/85 mt-0.5">
            {resolution?.russianUnavailableNotice ||
              'В текущем источнике нет русской звуковой дорожки. Вы можете выбрать другой плеер ниже или включить русские субтитры в настройках видео.'}
          </p>
        </div>
      )}

      {/* Player Frame */}
      <div ref={frameRef} className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)] [&:fullscreen]:aspect-auto [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:rounded-none [&:fullscreen]:border-0 [&:fullscreen]:shadow-none">
        {loading ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black text-zinc-300">
            <p className="text-sm font-medium">Ищем плеер с русской озвучкой...</p>
          </div>
        ) : activeSource?.kind === 'hls' || activeSource?.kind === 'mp4' ? (
          <>
            <video
              ref={videoRef}
              src={activeMp4Url}
              controls={!strict || readyUrl === activeSource.url}
              preload="auto"
              onError={() => setHlsError('Не удалось открыть источник.')}
              onLoadedMetadata={(event) => { setVideoDuration(event.currentTarget.duration || 0); tryResumeVideo(resumeKey); }}
              onCanPlay={() => tryResumeVideo(resumeKey)}
              onResize={event => {
                if (strict && event.currentTarget.videoHeight > 0 && event.currentTarget.videoHeight < 1080) setHlsError('Разрешение ниже 1080p.');
              }}
              onLoadedData={event => {
                if (!strict) return;
                if (event.currentTarget.videoHeight >= 1080) setReadyUrl(activeSource.url);
                else setHlsError('Разрешение ниже 1080p.');
              }}
              playsInline
              poster={posterUrl}
              onTimeUpdate={() => { const v = videoRef.current; if (v) setPositionSec(Math.floor(v.currentTime || 0)); handleVideoProgress(false); }}
              onSeeked={() => {
                pendingResumeRef.current = 0;
                handleVideoProgress(false, false, true);
              }}
              onPause={event => {
                if (!event.currentTarget.ended) handleVideoProgress(false, true);
              }}
              onEnded={() => {
                pendingResumeRef.current = 0;
                handleVideoProgress(true, true);
              }}
              className={strict && readyUrl !== activeSource.url ? "invisible" : "w-full h-full bg-black"}
            />
            {strict && readyUrl !== activeSource.url && <p role="status" className="absolute inset-0 grid place-items-center">Проверяем качество видео…</p>}
            {!strict && hlsError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/95 p-6 text-center">
                <p className="text-sm text-zinc-200 max-w-md">{hlsError}</p>
                {resolution && resolution.sources.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = resolution.sources.find((s) => s.id !== activeSource.id);
                      if (next) handleSelectSource(next);
                    }}
                    className="rounded-full bg-white px-4 py-2 text-xs font-bold text-black hover:bg-white/90 transition"
                  >
                    Переключить источник
                  </button>
                )}
              </div>
            )}
          </>
        ) : activeSource ? (
          <iframe
            key={activeSource.url}
            src={activeSource.url}
            title={`${title} — видеоплеер`}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="origin"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-400">
            <p className="text-sm">{strict ? 'Среди доступных источников русская озвучка в 1080p или выше не найдена.' : 'Плеер временно недоступен'}</p>
          </div>
        )}
        {activeSource && (activeSource.kind === 'hls' || activeSource.kind === 'mp4') && activeSkip && (
          <SkipSegmentButton
            label={activeSkip.type === 'ed' ? 'Пропустить концовку' : 'Пропустить опенинг'}
            onSkip={handleSkip}
          />
        )}
        {activeSource && (activeSource.kind === 'hls' || activeSource.kind === 'mp4') && nextCountdown.show && (
          <NextEpisodeCard
            secondsLeft={nextCountdown.left}
            onWatchNow={nextCountdown.watchNow}
            onCancel={nextCountdown.cancel}
          />
        )}
        {episodeToast && (
          <EpisodeToast toast={episodeToast} onDismiss={() => onDismissEpisodeToast?.()} />
        )}
        {!nextCountdown.show && (
          <FullscreenToggleButton isFullscreen={isFullscreen} onToggle={toggleFullscreen} />
        )}
      </div>

      {/* Sources / Balancers switcher */}
      {resolution && resolution.sources.length > (strict ? 1 : 0) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-zinc-400 mr-1">Плееры:</span>
          {resolution.sources.map((src) => {
            const isActive = activeSource?.id === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => { if (!isActive) handleSelectSource(src); }}
                className={`inline-flex items-center rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all border ${
                  isActive
                    ? 'bg-white text-black border-white shadow-md'
                    : 'bg-black text-zinc-300 border-white/[0.1] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {src.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
