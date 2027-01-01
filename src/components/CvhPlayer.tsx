import { useEffect, useRef, useState } from 'react';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { getResumeTarget } from '@/services/playbackProgressService';
import { fetchSkipTimes, type SkipInterval } from '@/services/playerService';
import { useNextEpisodeCountdown } from '@/hooks/useNextEpisodeCountdown';
import { EpisodeToast, FullscreenToggleButton, NextEpisodeCard, SkipSegmentButton, type EpisodeToastData } from '@/components/PlayerOverlays';
import { useFullscreenToggle } from '@/hooks/useFullscreenToggle';

const CVH_SCRIPT_URL = 'https://player.cdnvideohub.com/s2/stable/video-player.umd.js';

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
    host.appendChild(el);
    setMounted(true);
    return () => { el.remove(); if (elementRef.current === el) elementRef.current = null; };
    // Recreate only per title (or explicit skip remount); episode changes are
    // applied in place below so fullscreen survives auto-next switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptReady, seedWindowDone, parsed?.titleId, mountNonce]);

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
    const attemptPlay = () => {
      if (cancelled) return;
      try {
        const api = (el as unknown as { api?: { play?: () => void; isPlaying?: () => boolean } }).api;
        if (api?.play && !(typeof api.isPlaying === 'function' && api.isPlaying())) api.play();
      } catch {
        // component not ready yet: the retries below cover initialization
      }
    };
    const timers = [700, 2000, 4000].map((ms) => window.setTimeout(attemptPlay, ms));
    el.addEventListener('ready', attemptPlay);
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      el.removeEventListener('ready', attemptPlay);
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
      (HTMLElement & { setCurrentTime?: (t: number) => void }) | null;
    if (el && typeof el.setCurrentTime === 'function') {
      el.setCurrentTime(activeSkip.end);
      setPositionSec(activeSkip.end);
      return;
    }
    pendingSkipRef.current = activeSkip.end;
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
    </div>
  );
}
