import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Kinopoisk-style "next episode in N" countdown: arms when playback gets
 * within 30 seconds of the end, counts down from 10, then fires onNext.
 * The viewer can watch immediately or dismiss it for this episode.
 */
export function useNextEpisodeCountdown(opts: {
  position: number;
  duration: number;
  enabled: boolean;
  onNext: () => void;
}) {
  const { position, duration, enabled, onNext } = opts;
  const [left, setLeft] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const firedRef = useRef(false);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;

  useEffect(() => {
    if (!enabled || dismissed || firedRef.current) return;
    if (duration > 30 && position > 0 && duration - position <= 30) {
      setLeft((prev) => (prev ?? 10));
    }
  }, [position, duration, enabled, dismissed]);

  useEffect(() => {
    if (left === null) return;
    if (left <= 0) {
      if (!firedRef.current) {
        firedRef.current = true;
        onNextRef.current();
      }
      return;
    }
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  const cancel = useCallback(() => {
    setDismissed(true);
    setLeft(null);
  }, []);

  const watchNow = useCallback(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    setLeft(null);
    onNextRef.current();
  }, []);

  return { show: left !== null, left: left ?? 0, cancel, watchNow };
}
