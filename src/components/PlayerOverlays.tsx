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
