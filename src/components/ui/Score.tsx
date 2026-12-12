interface ScoreProps {
  value: number;
  max?: number;
  source?: string;
  className?: string;
}

/** A scale-aware dial. Keep the numeric value readable without relying on color. */
export function Score({ value, max = 10, source = 'Оценка', className = '' }: ScoreProps) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const percent = Math.min(100, Math.max(0, (n * 100) / max));
  const text = n.toFixed(1);
  return (
    <span className={'rx-score ' + className} title={source + ' · ' + text + ' из ' + max}>
      <svg aria-hidden viewBox="0 0 24 24" fill="none" strokeWidth="3">
        <circle cx="12" cy="12" r="9" stroke="currentColor" opacity=".22" />
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          pathLength="100"
          strokeDasharray={percent + ' 100'}
          opacity={percent > 0 ? 1 : 0}
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
      </svg>
      <span>{text}</span>
    </span>
  );
}
