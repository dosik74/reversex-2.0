import { useCallback, useEffect, useState, type RefObject } from 'react';

/**
 * Fullscreen on OUR wrapper element (instead of the player's internal
 * fullscreen, which hides page overlays): overlays rendered inside the
 * wrapper stay visible in this mode.
 */
export function useFullscreenToggle(ref: RefObject<HTMLElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    onChange();
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);

  const toggle = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      document.exitFullscreen().catch(() => undefined);
    } else if (document.fullscreenElement) {
      // Another element (e.g. the player's internal fullscreen) is active:
      // exit it first, then enter ours.
      void (async () => {
        try { await document.exitFullscreen(); } catch { /* ignore */ }
        try { await el.requestFullscreen(); } catch { /* ignore */ }
      })();
    } else {
      el.requestFullscreen().catch(() => undefined);
    }
  }, [ref]);

  return { isFullscreen, toggle };
}
