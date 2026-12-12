import { useState } from "react";
import { Film } from "lucide-react";
import { usePlaybackProgress } from "@/context/PlaybackProgressContext";
import { formatPlaybackTime } from "@/services/playbackProgressService";

interface PosterImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  mediaType?: "movie" | "series" | "tv";
  mediaId?: number | string;
}

/**
 * Высокопроизводительный компонент постера с плавным cross-fade,
 * элегантным shimmer-скелетоном и линией прогресса просмотра как на YouTube.
 */
export default function PosterImage({
  src,
  alt,
  className = "w-full h-full object-cover",
  loading = "lazy",
  mediaType,
  mediaId,
}: PosterImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [failedSrc, setFailedSrc] = useState<string>();
  const loaded = loadedSrc === src;
  const hasError = failedSrc === src;
  const { getProgress } = usePlaybackProgress();

  const isValidSrc = !!src && !hasError;
  const playback =
    mediaType && mediaId !== undefined && mediaId !== ""
      ? getProgress(mediaType, mediaId)
      : { entry: null, percent: 0 };

  return (
    <div className="relative w-full h-full overflow-hidden bg-zinc-950">
      {/* 1. Элегантный темный шиммер-скелетон (пока картинка скачивается) */}
      {!loaded && isValidSrc && (
        <div className="absolute inset-0 bg-gradient-to-tr from-zinc-900 via-zinc-800/60 to-zinc-900 animate-pulse flex items-center justify-center">
          <Film className="w-8 h-8 text-white/10" />
        </div>
      )}

      {/* 2. Само изображение с плавным проявлением */}
      {isValidSrc ? (
        <img
          key={src}
          decoding="async"
          src={src}
          alt=""
          aria-label={alt}
          loading={loading}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
          className={`${className} transition-opacity duration-500 ease-out ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : (
        /* 3. Фирменная тёмная заглушка без уродливых внешних ссылок и надписей «No Image» */
        <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-zinc-900 flex flex-col items-center justify-center p-3 text-center border border-white/5">
          <Film className="w-8 h-8 text-white/20 mb-2" />
          <span className="text-[11px] font-medium text-white/40 line-clamp-2 px-1">
            {alt}
          </span>
        </div>
      )}

      {/* 4. Линия прогресса просмотра как на YouTube */}
      {playback.percent > 0 && (
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 z-30"
          title={
            playback.entry?.finished
              ? "Просмотрено"
              : `Остановка на ${formatPlaybackTime(playback.entry?.seconds || 0)} (${playback.percent}%)`
          }
        >
          {playback.entry && (playback.entry.seconds > 0 || playback.entry.finished) && (
            <div className="flex justify-start px-1.5 pb-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white shadow">
                {playback.entry.finished
                  ? "Просмотрено"
                  : playback.entry.kind === "tv" && playback.entry.episode
                  ? `${playback.entry.season || 1}с ${playback.entry.episode}э · ${formatPlaybackTime(playback.entry.seconds)}`
                  : formatPlaybackTime(playback.entry.seconds)}
              </span>
            </div>
          )}
          <div className="h-[4px] w-full bg-black/75">
            <div
              className="h-full bg-[#ff0033] shadow-[0_0_8px_rgba(255,0,51,0.85)] transition-[width] duration-300"
              style={{ width: `${playback.percent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
