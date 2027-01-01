import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { getResumeTarget } from '@/services/playbackProgressService';
import { fetchSkipTimes, type SkipInterval } from '@/services/playerService';
import { useNextEpisodeCountdown } from '@/hooks/useNextEpisodeCountdown';
import { EpisodeToast, FullscreenToggleButton, NextEpisodeCard, SkipSegmentButton, type EpisodeToastData } from '@/components/PlayerOverlays';
import { useFullscreenToggle } from '@/hooks/useFullscreenToggle';

const CVH_SCRIPT_URL = 'https://player.cdnvideohub.com/s2/stable/video-player.umd.js';

// Styles for overlays rendered INSIDE the component's (open) shadow root:
// page Tailwind rules do not pierce shadow DOM, and the component's own
// fullscreen target is the element itself — only shadow content stays
// visible in that mode. Positioned relative to the host element box.
const CVH_OVERLAY_CSS = `
.rxov-root{position:absolute;inset:0;pointer-events:none;z-index:9999;font-family:system-ui,sans-serif}
.rxov-root button{pointer-events:auto;cursor:pointer}
.rxov-skip{position:absolute;right:16px;bottom:64px;background:#fff;color:#000;border:0;border-radius:999px;padding:10px 16px;font-size:14px;font-weight:700;box-shadow:0 10px 30px rgba(0,0,0,.45)}
.rxov-next{position:absolute;top:16px;right:16px;display:flex;align-items:center;gap:12px;background:rgba(0,0,0,.85);border:1px solid rgba(255,255,255,.15);border-radius:16px;padding:10px 10px 10px 16px;color:#fff;backdrop-filter:blur(8px);box-shadow:0 20px 40px rgba(0,0,0,.5)}
.rxov-next .rxov-next-label{display:block;font-size:11px;font-weight:600;color:#a1a1aa}
.rxov-next .rxov-next-time{display:block;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums}
.rxov-watch{background:#fff;color:#000;border:0;border-radius:999px;padding:8px 14px;font-size:13px;font-weight:700}
.rxov-cancel{background:transparent;color:#e4e4e7;border:1px solid rgba(255,255,255,.25);border-radius:999px;padding:8px 12px;font-size:13px;font-weight:600}
.rxov-toast{position:absolute;left:16px;top:64px;width:auto;max-width:min(340px,80%);background:rgba(0,0,0,.85);border:1px solid rgba(255,255,255,.15);border-radius:16px;padding:12px 16px;color:#fff;text-align:left;backdrop-filter:blur(8px);box-shadow:0 20px 40px rgba(0,0,0,.5)}
.rxov-toast .rxov-toast-label{display:block;font-size:11px;font-weight:600;color:#a1a1aa}
.rxov-toast .rxov-toast-title{display:block;margin-top:2px;font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rxov-toast .rxov-toast-sub{display:block;font-size:12px;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rxov-fs{position:absolute;top:16px;right:16px;width:40px;height:40px;display:grid;place-items:center;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.7);color:#fff;backdrop-filter:blur(8px)}
`;

interface CvhEmbedInfo {
  titleId: string;
  season: number;
  episode: number;
  voice: string;
}

function parseCvhEmbed(url: string): CvhEmbedInfo | null {
  const m = url.match(/\/cdn-iframe\/(\d+)\/([^?]+)(?:\?(.*))?/);
  if (!m) return null;
  const segments = m[2].split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return s; }
  });
  const numbers = segments.filter((s) => /^\d+$/.test(s)).map(Number);
  const words = segments.filter((s) => !/^\d+$/.test(s));
  const voice = new URLSearchParams(m[3] || '').get('dubbing') || words[0] || '';
  return {
    titleId: m[1],
    season: numbers[0] ?? 1,
    episode: numbers[1] ?? numbers[0] ?? 1,
    voice,
  };
}

let scriptPromise: Promise<void> | null = null;
function loadCvhScript(): Promise<void> {
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      if (window.customElements?.get('video-player')) { resolve(); return; }
      const script = document.createElement('script');
      script.src = CVH_SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('CVH player script failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

interface CvhPlayerProps {
  embedUrl: string;
  cvhVideoId?: string;
  tmdbId: number;
  title: string;
  originalTitle?: string;
  season: number;
  episode: number;
  durationSeconds?: number;
  onNextEpisode?: () => void;
  autoplay?: boolean;
  episodeToast?: EpisodeToastData | null;
  onDismissEpisodeToast?: () => void;
}

/**
 * CVH (CdnVideoHub) via its official <video-player> web component on OUR
 * origin. The AnimeGO cdn-iframe page deletes the player's localStorage
 * progress (state_player_data/player_data) on every load, so the hosted
 * iframe always starts from the beginning; the component itself restores
 * position from localStorage (player_data) when it runs on the embedding
 * site's origin. Falls back to the hosted iframe if the script cannot load.
 */
export default function CvhPlayer({
  embedUrl, cvhVideoId, tmdbId, title, originalTitle, season, episode, durationSeconds, onNextEpisode, autoplay, episodeToast, onDismissEpisodeToast,
}: CvhPlayerProps) {
  const { getProgress, recordProgress, historyReady } = usePlaybackProgress();
  const hostRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreenToggle(wrapperRef);
  const getProgressRef = useRef(getProgress);
  getProgressRef.current = getProgress;
  const recordProgressRef = useRef(recordProgress);
  recordProgressRef.current = recordProgress;
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptError, setScriptError] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [seedWindowDone, setSeedWindowDone] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [skipIntervals, setSkipIntervals] = useState<SkipInterval[]>([]);
  const [mountNonce, setMountNonce] = useState(0);
  const [overlayRoot, setOverlayRoot] = useState<HTMLDivElement | null>(null);
  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const pendingSkipRef = useRef<number | null>(null);
  const elementRef = useRef<HTMLElement | null>(null);
  const parsed = parseCvhEmbed(embedUrl);

  useEffect(() => {
    let cancelled = false;
    loadCvhScript()
      .then(() => { if (!cancelled) setScriptReady(true); })
      .catch(() => { if (!cancelled) setScriptError(true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (historyReady) { setSeedWindowDone(true); return; }
    const timer = window.setTimeout(() => setSeedWindowDone(true), 2500);
    return () => window.clearTimeout(timer);
  }, [historyReady]);

  useEffect(() => {
    if (!scriptReady || !seedWindowDone || !parsed || !hostRef.current) return;
    const host = hostRef.current;
    host.replaceChildren();

    const skipTo = pendingSkipRef.current;
    // Seed cross-device resume before the component initializes: write the
    // account position into its player_data format when this browser has no
    // local progress for the title yet (component restores on vkId match).
    try {
      const key = `cvh_${parsed.titleId}`;
      const raw = JSON.parse(localStorage.getItem('player_data') || '{}') as Record<string, unknown>;
      if (pendingSkipRef.current != null) {
        // Skip-intro via remount: the component restores position on init
        // when the saved entry id matches the current video.
        const existing = (raw[key] && typeof raw[key] === 'object' ? raw[key] as Record<string, unknown> : {});
        raw[key] = {
          ...existing,
          id: existing.id ?? Number(cvhVideoId || 0),
          position: pendingSkipRef.current,
          episode,
          season: parsed.season,
          titleId: Number(parsed.titleId),
          previousId: existing.previousId ?? Number(cvhVideoId || 0),
          previousPosition: pendingSkipRef.current,
          previousEpisode: episode,
          previousSeason: parsed.season,
          previousVoiceName: parsed.voice || existing.previousVoiceName,
        };
        pendingSkipRef.current = null;
        localStorage.setItem('player_data', JSON.stringify(raw));
      } else if (!raw[key] && cvhVideoId) {
        const entry = getProgressRef.current('series', tmdbId).entry;
        const resumeAt = getResumeTarget(entry, { kind: 'tv', season, episode, duration: durationSeconds });
        if (resumeAt > 30) {
          raw[key] = {
            id: Number(cvhVideoId),
            position: resumeAt,
            episode,
            season: parsed.season,
            titleId: Number(parsed.titleId),
            previousId: Number(cvhVideoId),
            previousPosition: resumeAt,
            previousEpisode: episode,
            previousSeason: parsed.season,
            previousVoiceName: parsed.voice || undefined,
          };
          localStorage.setItem('player_data', JSON.stringify(raw));
        }
      }
    } catch {
      // storage unavailable: the component's own local resume still applies
    }

    const el = document.createElement('video-player');
    el.setAttribute('ident', 'cvh');
    el.setAttribute('data-title-id', parsed.titleId);
    el.setAttribute('data-publisher-id', '747');
    el.setAttribute('data-aggregator', 'mali');
    el.setAttribute('is-show-voice-only', 'true');
    el.setAttribute('season', String(parsed.season));
    el.setAttribute('episode', String(parsed.episode));
    if (parsed.voice) el.setAttribute('priority-voice', parsed.voice);
    el.setAttribute('style', 'width:100%;height:100%;display:block');
    elementRef.current = el;
    // Portal target inside the component's open shadow root: content there
    // stays visible when the component itself is the fullscreen element.
    try {
      const shadow = el.shadowRoot;
      if (shadow) {
        el.style.position = 'relative';
        const root = document.createElement('div');
        root.className = 'rxov-root';
        const styleEl = document.createElement('style');
        styleEl.textContent = CVH_OVERLAY_CSS;
        root.appendChild(styleEl);
        shadow.appendChild(root);
        overlayRootRef.current = root;
        setOverlayRoot(root);
      }
    } catch {
      overlayRootRef.current = null;
      setOverlayRoot(null);
    }
    host.appendChild(el);
    setMounted(true);

    // After a skip-remount, explicitly seek through the api once the inner
    // player is ready (storage seeding alone is not always honored by the
    // component's init paths).
    let seekInterval: number | undefined;
    if (skipTo != null) {
      const attemptSeek = () => {
        try {
          const api = (el as unknown as {
            api?: { setCurrentTime?: (t: number) => void; getCurrentTime?: () => number };
          }).api;
          if (!api?.setCurrentTime) return false;
          if (typeof api.getCurrentTime === 'function' && api.getCurrentTime() >= skipTo - 2) return true;
          api.setCurrentTime(skipTo);
          return typeof api.getCurrentTime === 'function' && api.getCurrentTime() >= skipTo - 2;
        } catch {
          return false;
        }
      };
      attemptSeek();
      seekInterval = window.setInterval(() => {
        if (attemptSeek() && seekInterval) window.clearInterval(seekInterval);
      }, 500);
      window.setTimeout(() => {
        if (seekInterval) window.clearInterval(seekInterval);
      }, 10000);
    }

    return () => {
      if (seekInterval) window.clearInterval(seekInterval);
      el.remove();
      if (elementRef.current === el) elementRef.current = null;
      overlayRootRef.current = null;
      setOverlayRoot(null);
    };
    // Recreate only per title (or explicit skip remount); episode changes are
    // applied in place below so fullscreen survives auto-next switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptReady, seedWindowDone, parsed?.titleId, mountNonce]);

  // The component may rewrite its shadow tree on reinit, detaching our
  // overlay root; re-append it so in-component overlays survive.
  useEffect(() => {
    if (!mounted) return;
    const ensure = () => {
      const el = elementRef.current;
      const root = overlayRootRef.current;
      if (el?.shadowRoot && root && !root.isConnected) el.shadowRoot.appendChild(root);
    };
    const interval = window.setInterval(ensure, 1500);
    ensure();
    return () => window.clearInterval(interval);
  }, [mounted]);

  // Episode/season/voice switch on the SAME element: the component
  // reinitializes its inner player on attribute change, and keeping the
  // element in the DOM preserves browser fullscreen across auto-next.
  useEffect(() => {
    const el = elementRef.current;
    if (!el || !parsed) return;
    try {
      const key = `cvh_${parsed.titleId}`;
      const raw = JSON.parse(localStorage.getItem('player_data') || '{}') as
        Record<string, { id?: unknown }>;
      const existing = raw[key];
      if (cvhVideoId && (!existing || Number(existing.id) !== Number(cvhVideoId))) {
        const entry = getProgressRef.current('series', tmdbId).entry;
        const resumeAt = getResumeTarget(entry, { kind: 'tv', season, episode, duration: durationSeconds });
        if (resumeAt > 30) {
          raw[key] = {
            id: Number(cvhVideoId),
            position: resumeAt,
            episode,
            season: parsed.season,
            titleId: Number(parsed.titleId),
            previousId: Number(cvhVideoId),
            previousPosition: resumeAt,
            previousEpisode: episode,
            previousSeason: parsed.season,
            previousVoiceName: parsed.voice || undefined,
          } as never;
          localStorage.setItem('player_data', JSON.stringify(raw));
        }
      }
    } catch {
      // storage unavailable: component local resume still applies
    }
    el.setAttribute('season', String(parsed.season));
    el.setAttribute('episode', String(parsed.episode));
    if (parsed.voice) el.setAttribute('priority-voice', parsed.voice);

    // Auto-next switch: start playback once the component re-initializes
    // for the new episode (its public api.play()). Retried while the inner
    // player loads; no-op when already playing.
    if (!autoplay) return;
    let cancelled = false;
    const attemptPlay = (): boolean => {
      if (cancelled) return true;
      try {
        const api = (el as unknown as {
          api?: {
            play?: () => void;
            isPlaying?: () => boolean;
            getState?: () => { duration?: number; currentVideo?: unknown } | null;
          };
        }).api;
        if (!api?.play) return false;
        if (typeof api.isPlaying === 'function' && api.isPlaying()) return true;
        const state = typeof api.getState === 'function' ? api.getState() : null;
        const ready = !!state && ((state.duration ?? 0) > 0 || !!state.currentVideo);
        if (!ready) return false;
        api.play();
        return true;
      } catch {
        return false;
      }
    };
    const onReady = () => { attemptPlay(); };
    attemptPlay();
    const interval = window.setInterval(() => {
      if (attemptPlay()) window.clearInterval(interval);
    }, 500);
    const stopTimer = window.setTimeout(() => window.clearInterval(interval), 15000);
    el.addEventListener('ready', onReady);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(stopTimer);
      el.removeEventListener('ready', onReady);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedUrl]);

  // AniSkip intervals for this episode (titleId is the MAL/Shikimori id).
  useEffect(() => {
    if (!parsed) return;
    let cancelled = false;
    fetchSkipTimes({ title, originalTitle, season, episode, malId: parsed.titleId })
      .then((items) => { if (!cancelled) setSkipIntervals(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedUrl]);

  // Mirror the component's locally saved position into account history so
  // progress also syncs across devices (the component's own localStorage
  // restore above covers reloads in this browser).
  useEffect(() => {
    if (!scriptReady || !parsed) return;
    let lastRecorded = -100;
    const readAndRecord = () => {
      try {
        const raw = JSON.parse(localStorage.getItem('player_data') || '{}') as
          Record<string, { position?: unknown; episode?: unknown; season?: unknown }>;
        const entry = raw[`cvh_${parsed.titleId}`];
        if (!entry) return;
        if (entry.episode != null && Number(entry.episode) !== episode) return;
        if (entry.season != null && Number(entry.season) !== parsed.season) return;
        const seconds = Math.floor(Number(entry.position) || 0);
        if (seconds < 2) return;
        setPositionSec((prev) => (prev === seconds ? prev : seconds));
        if (Math.abs(seconds - lastRecorded) < 5) return;
        lastRecorded = seconds;
        recordProgressRef.current({
          kind: 'series', tmdbId, title, season, episode, seconds,
          duration: durationSeconds, finished: false,
        });
      } catch {
        // ignore unreadable storage
      }
    };
    const interval = window.setInterval(readAndRecord, 1000);
    readAndRecord();
    return () => { window.clearInterval(interval); readAndRecord(); };
  }, [scriptReady, embedUrl, tmdbId, title, season, episode, durationSeconds]);

  const activeSkip = skipIntervals.find((i) => positionSec >= i.start - 1 && positionSec < i.end) ?? null;
  const nextCountdown = useNextEpisodeCountdown({
    position: positionSec,
    duration: durationSeconds ?? 0,
    enabled: Boolean(onNextEpisode),
    onNext: () => onNextEpisode?.(),
  });
  const handleSkip = () => {
    if (!activeSkip) return;
    const el = hostRef.current?.querySelector('video-player') as
      (HTMLElement & {
        setCurrentTime?: (t: number) => void;
        api?: { setCurrentTime?: (t: number) => void; getCurrentTime?: () => number };
      }) | null;
    // The component's public API lives on el.api (seek + state update in one
    // call); the element itself has no setCurrentTime method.
    if (el?.api && typeof el.api.setCurrentTime === 'function') {
      el.api.setCurrentTime(activeSkip.end);
      setPositionSec(activeSkip.end);
      return;
    }
    if (el && typeof el.setCurrentTime === 'function') {
      el.setCurrentTime(activeSkip.end);
      setPositionSec(activeSkip.end);
      return;
    }
    // Fallback: seed the saved position and remount — the post-mount seek
    // poll in the mount effect then applies it through the same api.
    pendingSkipRef.current = activeSkip.end;
    setPositionSec(activeSkip.end);
    setMountNonce((n) => n + 1);
  };

  if (scriptError || !parsed) {
    return (
      <iframe
        src={embedUrl}
        title={'CVH · ' + title}
        className="aspect-video w-full rounded-2xl border-0 bg-black"
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="origin"
      />
    );
  }

  return (
    <div
      ref={wrapperRef}
      className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black [&:fullscreen]:aspect-auto [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
    >
      <div ref={hostRef} className="absolute inset-0" />
      {!mounted && (
        <div className="absolute inset-0 grid place-items-center text-sm text-zinc-300">Загрузка CVH…</div>
      )}
      {mounted && overlayRoot ? createPortal((
        <>
          {activeSkip && (
            <button type="button" className="rxov-skip" onClick={handleSkip}>
              {activeSkip.type === 'ed' ? 'Пропустить концовку' : 'Пропустить опенинг'}
            </button>
          )}
          {nextCountdown.show && (
            <div className="rxov-next">
              <div>
                <span className="rxov-next-label">Следующая серия</span>
                <span className="rxov-next-time">через {nextCountdown.left} сек</span>
              </div>
              <button type="button" className="rxov-watch" onClick={nextCountdown.watchNow}>Смотреть</button>
              <button type="button" className="rxov-cancel" onClick={nextCountdown.cancel} aria-label="Отменить автопереход к следующей серии">✕</button>
            </div>
          )}
          {episodeToast && (
            <button type="button" className="rxov-toast" onClick={() => onDismissEpisodeToast?.()} aria-label="Закрыть уведомление о следующей серии">
              <span className="rxov-toast-label">Следующая серия</span>
              <span className="rxov-toast-title">{episodeToast.episode} серия{episodeToast.name ? ` · ${episodeToast.name}` : ''}</span>
              <span className="rxov-toast-sub">{episodeToast.title}{episodeToast.season > 0 ? ` · Сезон ${episodeToast.season}` : ' · Спецвыпуск'}</span>
            </button>
          )}
          {!nextCountdown.show && (
            <button
              type="button"
              className="rxov-fs"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим'}
              title={isFullscreen ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим'}
            >
              {isFullscreen ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="10" x2="3" y1="14" y2="21" /><line x1="21" x2="14" y1="10" y2="3" /></svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" x2="14" y1="3" y2="10" /><line x1="3" x2="10" y1="21" y2="14" /></svg>
              )}
            </button>
          )}
        </>
      ), overlayRoot) : (<>
      {mounted && activeSkip && (
        <SkipSegmentButton
          label={activeSkip.type === 'ed' ? 'Пропустить концовку' : 'Пропустить опенинг'}
          onSkip={handleSkip}
        />
      )}
      {mounted && nextCountdown.show && (
        <NextEpisodeCard
          secondsLeft={nextCountdown.left}
          onWatchNow={nextCountdown.watchNow}
          onCancel={nextCountdown.cancel}
        />
      )}
      {mounted && episodeToast && (
        <EpisodeToast toast={episodeToast} onDismiss={() => onDismissEpisodeToast?.()} />
      )}
      {mounted && !nextCountdown.show && (
        <FullscreenToggleButton isFullscreen={isFullscreen} onToggle={toggleFullscreen} />
      )}
      </>)}
    </div>
  );
}
