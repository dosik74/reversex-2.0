import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AlertTriangle, CheckCircle2, Globe, Loader2, MonitorPlay, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  resolvePlayerSources,
  type PlayerResolution,
  type PlayerSource,
} from '@/services/playerService';

interface VideoPlayerProps {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  season?: number;
  episode?: number;
  posterUrl?: string;
  isAnimeHint?: boolean;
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
  isAnimeHint,
}: VideoPlayerProps) {
  const [resolution, setResolution] = useState<PlayerResolution | null>(null);
  const [activeSource, setActiveSource] = useState<PlayerSource | null>(null);
  const [selectedQualityUrl, setSelectedQualityUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [hlsError, setHlsError] = useState<string | null>(null);
  const [hlsRussianMissing, setHlsRussianMissing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const notifiedKeyRef = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setHlsError(null);
    setHlsRussianMissing(false);

    resolvePlayerSources({
      mediaType,
      tmdbId,
      title,
      originalTitle,
      year,
      season,
      episode,
      isAnimeHint,
    })
      .then((res) => {
        if (cancelled) return;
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
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mediaType, tmdbId, title, originalTitle, year, season, episode, isAnimeHint]);

  // Attach HLS stream when active source is HLS
  useEffect(() => {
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
      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        const tracks = data.audioTracks || [];
        if (tracks.length > 0) {
          const ruIndex = tracks.findIndex((t) =>
            /^(ru|rus|russian)$/i.test(t.lang || '') || /рус|russian/i.test(t.name || '')
          );
          if (ruIndex >= 0) {
            hls.audioTrack = ruIndex;
            setHlsRussianMissing(false);
          } else if (activeSource.language !== 'ru') {
            setHlsRussianMissing(true);
          }
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setHlsError('Не удалось загрузить поток. Попробуйте другой источник или качество.');
        }
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
    } else {
      setHlsError('Ваш браузер не поддерживает воспроизведение HLS.');
    }
  }, [activeSource, selectedQualityUrl]);

  const handleSelectSource = (src: PlayerSource) => {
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

  const showMissingRussianBanner =
    !loading &&
    resolution &&
    (!resolution.hasRussianAudio || activeSource?.language !== 'ru' || hlsRussianMissing);

  return (
    <div className="space-y-3">
      {/* Top toolbar: Language & Source switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white">
            <Globe className="w-3.5 h-3.5 text-amber-400" />
            Язык по умолчанию: Русский
          </span>

          {!loading && activeSource && (
            activeSource.language === 'ru' && !hlsRussianMissing ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {activeSource.translation || activeSource.languageLabel}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-medium text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                Русской озвучки нет
              </span>
            )
          )}
        </div>

        {/* Quality selector for HLS */}
        {activeSource?.kind === 'hls' && activeSource.qualities && activeSource.qualities.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-zinc-400 mr-1">Качество:</span>
            {activeSource.qualities.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setSelectedQualityUrl(q.url)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  selectedQualityUrl === q.url
                    ? 'bg-amber-400 text-black'
                    : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Prominent notification when Russian language is unavailable */}
      {showMissingRussianBanner && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
        >
          <Volume2 className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-amber-300">
              Русская озвучка отсутствует
            </p>
            <p className="text-xs sm:text-sm text-amber-100/85">
              {resolution?.russianUnavailableNotice ||
                'В текущем источнике нет русской звуковой дорожки. Вы можете выбрать другой плеер ниже или включить русские субтитры в настройках видео.'}
            </p>
          </div>
        </div>
      )}

      {/* Player Frame */}
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
        {loading ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/90 text-zinc-300">
            <Loader2 className="w-9 h-9 animate-spin text-amber-400" />
            <p className="text-sm font-medium">Ищем плеер с русской озвучкой...</p>
          </div>
        ) : activeSource?.kind === 'hls' ? (
          <>
            <video
              ref={videoRef}
              controls
              playsInline
              poster={posterUrl}
              className="w-full h-full bg-black"
            />
            {hlsError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-sm text-zinc-200 max-w-md">{hlsError}</p>
                {resolution && resolution.sources.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = resolution.sources.find((s) => s.id !== activeSource.id);
                      if (next) handleSelectSource(next);
                    }}
                    className="rounded-full bg-amber-400 px-4 py-2 text-xs font-bold text-black hover:brightness-110 transition"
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
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-400">
            <MonitorPlay className="w-10 h-10 opacity-50" />
            <p className="text-sm">Плеер временно недоступен</p>
          </div>
        )}
      </div>

      {/* Sources / Balancers switcher */}
      {resolution && resolution.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-zinc-400 mr-1">Плееры:</span>
          {resolution.sources.map((src) => {
            const isActive = activeSource?.id === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => handleSelectSource(src)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all border ${
                  isActive
                    ? 'bg-white text-black border-white shadow-md'
                    : 'bg-white/[0.06] text-zinc-300 border-white/10 hover:bg-white/[0.14] hover:text-white'
                }`}
              >
                {src.language === 'ru' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Русская озвучка" />
                )}
                <span>{src.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
