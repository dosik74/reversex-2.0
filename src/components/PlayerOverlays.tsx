import { Maximize2, Minimize2 } from 'lucide-react';

export interface EpisodeToastData {
  season: number;
  episode: number;
  name?: string;
  title: string;
}

/** Top-left episode announcement after an auto-switch. Offset below the
 *  player's own top bar (dub selector etc.) so it never covers its buttons. */
export function EpisodeToast({ toast, onDismiss }: { toast: EpisodeToastData; onDismiss: () => void }) {
  return (
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Закрыть уведомление о следующей серии"
      className="absolute left-4 top-16 z-30 w-auto max-w-[min(340px,80%)] rounded-2xl border border-white/15 bg-black/85 px-4 py-3 text-left shadow-2xl backdrop-blur-md transition hover:bg-black/95"
    >
      <span className="block text-[11px] font-semibold text-zinc-400">Следующая серия</span>
      <span className="mt-0.5 block truncate text-sm font-bold text-white">
        {toast.episode} серия{toast.name ? ` · ${toast.name}` : ''}
      </span>
      <span className="block truncate text-xs text-zinc-400">
        {toast.title}
        {toast.season > 0 ? ` · Сезон ${toast.season}` : ' · Спецвыпуск'}
      </span>
    </button>
  );
}

/** Our own fullscreen toggle on the player wrapper: overlays stay visible
 *  in this mode, unlike the player's internal fullscreen. */
export function FullscreenToggleButton({ isFullscreen, onToggle }: { isFullscreen: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isFullscreen ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим'}
      title={isFullscreen ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим'}
      className="absolute right-4 top-4 z-30 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/70 text-white shadow-xl backdrop-blur-md transition hover:bg-black/90"
    >
      {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
    </button>
  );
}

interface SkipSegmentButtonProps {
  label: string;
  onSkip: () => void;
}

export function SkipSegmentButton({ label, onSkip }: SkipSegmentButtonProps) {
  return (
    <button
      type="button"
      onClick={onSkip}
      className="absolute bottom-16 right-4 z-20 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-black shadow-2xl transition hover:bg-white/85 sm:bottom-20"
    >
      {label}
    </button>
  );
}

interface NextEpisodeCardProps {
  secondsLeft: number;
  onWatchNow: () => void;
  onCancel: () => void;
}

export function NextEpisodeCard({ secondsLeft, onWatchNow, onCancel }: NextEpisodeCardProps) {
  return (
    <div className="absolute right-4 top-4 z-20 flex items-center gap-3 rounded-2xl border border-white/15 bg-black/85 py-2.5 pl-4 pr-2.5 shadow-2xl backdrop-blur-md">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-zinc-400">Следующая серия</p>
        <p className="text-sm font-bold text-white tabular-nums">
          через {secondsLeft} сек
        </p>
      </div>
      <button
        type="button"
        onClick={onWatchNow}
        className="rounded-full bg-white px-3.5 py-2 text-[13px] font-bold text-black transition hover:bg-white/85"
      >
        Смотреть
      </button>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Отменить автопереход к следующей серии"
        className="rounded-full border border-white/20 px-3 py-2 text-[13px] font-semibold text-zinc-200 transition hover:bg-white/10"
      >
        ✕
      </button>
    </div>
  );
}
