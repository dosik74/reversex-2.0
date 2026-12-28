import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { streamChoices } from '@/services/sourceSearch';
import {
  Activity,
  Download,
  ExternalLink,
  Languages,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { formatPlaybackTime, getResumeTarget } from '@/services/playbackProgressService';
import { fetchTorrentsForMedia, pickBestTorrent, type TorrentOption } from '@/services/torrentService';

interface TorrentPlayerProps {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  runtimeMinutes?: number;
  isAnimeHint?: boolean;
  season?: number;
  episode?: number;
  posterUrl?: string;
  posterPath?: string | null;
}

declare global {
  interface Window {
    webtor?: Array<Record<string, unknown>>;
  }
}

type QualityFilter = 'all' | '4k' | '1080p' | '720p' | 'sd';

const WEBTOR_SDK_URL = 'https://cdn.jsdelivr.net/npm/@webtor/embed-sdk-js/dist/index.min.js';
const TORRSERVER_KEY = 'rx-torrserver-url';
const CUSTOM_WEBTOR_KEY = 'rx-custom-webtor-url';
const VOLUME_KEY = 'rx-torrent-volume-v2';
const TORRSERVER_GST_WIN_URL = '/torrent-server/TorrServer-gst-windows-amd64.exe';
const VLC_WIN64_URL = '/torrent-server/vlc-3.0.24-win64.exe';
const DEFAULT_TORRSERVER_URL =
  (import.meta.env.VITE_TORRSERVER_URL as string | undefined) || 'http://127.0.0.1:8090';

interface GstAudioTrack {
  index: number;
  title: string;
  language: string;
  codec: string;
}

interface TorrServerStatItem {
  hash?: string;
  title?: string;
  name?: string;
  stat_string?: string;
  download_speed?: number;
  upload_speed?: number;
  active_peers?: number;
  connected_seeders?: number;
  total_peers?: number;
  preloaded_bytes?: number;
  torrent_size?: number;
}

function formatMonitorBytes(bytes?: number): string {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '0 МБ';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} ГБ`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} МБ`;
  return `${Math.round(b / 1024)} КБ`;
}

function formatMonitorSpeed(bytesPerSec?: number): string {
  const b = Number(bytesPerSec || 0);
  if (!Number.isFinite(b) || b <= 0) return '0 КБ/с';
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(2)} МБ/с`;
  return `${Math.round(b / 1024)} КБ/с`;
}

async function resolveTorrServerFileId(
  base: string,
  torrent: TorrentOption,
  mediaType: 'movie' | 'series',
  season?: number,
  episode?: number
): Promise<number> {
  const fallback = torrent.fileIdx + 1;
  try {
    const addRes = await fetch(`${base}/torrents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add',
        link: torrent.magnet,
        title: torrent.title,
        save_to_db: false,
      }),
      signal: AbortSignal.timeout(4000),
    });
    const addJson = addRes.ok
      ? ((await addRes.json()) as { hash?: string; file_stats?: Array<{ id?: number; path?: string; length?: number }> })
      : null;
    const hash = addJson?.hash || torrent.infoHash;
    let files = addJson?.file_stats || [];

    for (let attempt = 0; attempt < 16 && files.length === 0; attempt++) {
      await new Promise((r) => setTimeout(r, 200));
      const getRes = await fetch(`${base}/torrents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get', hash }),
        signal: AbortSignal.timeout(2000),
      }).catch(() => null);
      if (getRes?.ok) {
        const st = (await getRes.json()) as { file_stats?: Array<{ id?: number; path?: string; length?: number }> };
        if (Array.isArray(st?.file_stats) && st.file_stats.length > 0) {
          files = st.file_stats;
          break;
        }
      }
    }

    if (files.length === 0) return fallback;

    const videoExtRe = /\.(mkv|mp4|avi|mov|m4v|wmv|ts|m2ts|webm)$/i;
    const junkRe = /\b(sample|trailer|трейлер|featurette|bonus|extras)\b/i;
    const videos = files.filter((f) => f.path && videoExtRe.test(f.path) && !junkRe.test(f.path));
    const pool = videos.length > 0 ? videos : files;

    if (torrent.filename) {
      const cleanName = torrent.filename.toLowerCase();
      const byName = pool.find((f) => (f.path || '').toLowerCase().endsWith(cleanName));
      if (byName?.id) return byName.id;
    }

    if (mediaType === 'series' && season && episode) {
      const s2 = String(season).padStart(2, '0');
      const e2 = String(episode).padStart(2, '0');
      const epRe = new RegExp(`(?:s0*${season}e0*${episode}\\b|s${s2}e${e2}|${season}x${e2}|\\b${episode}\\s*серия|\\be0*${episode}\\b)`, 'i');
      const epHit = pool.find((f) => epRe.test(f.path || ''));
      if (epHit?.id) return epHit.id;
    }

    const largest = [...pool].sort((a, b) => (b.length || 0) - (a.length || 0))[0];
    return largest?.id || fallback;
  } catch {
    return fallback;
  }
}

function ensureWebtorSdk(): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${WEBTOR_SDK_URL}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Webtor SDK failed')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = WEBTOR_SDK_URL;
    script.async = true;
    script.charset = 'utf-8';
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error('Webtor SDK failed'));
    document.body.appendChild(script);
  });
}

function matchesQuality(t: TorrentOption, qf: QualityFilter): boolean {
  if (qf === 'all') return true;
  if (qf === '4k') return t.qualityRank >= 2160;
  if (qf === '1080p') return t.qualityRank === 1080;
  if (qf === '720p') return t.qualityRank === 720;
  if (qf === 'sd') return t.qualityRank < 720;
  return true;
}

function matchesVoice(t: TorrentOption, vf: string): boolean {
  if (vf === 'all') return true;
  if (vf === 'ru') return t.isRussian;
  if (vf === 'dub') {
    return (t.voices || []).some((v) => /дубляж|dub/i.test(v));
  }
  if (vf === 'sub') {
    return Boolean(t.hasSubtitles || (t.voices || []).some((v) => /субтитр|sub/i.test(v)));
  }
  if (vf === 'orig') return !t.isRussian;
  if (vf === 'browser_audio') return !t.unsupportedAudioLikely;
  return (t.voices || []).some((v) => v === vf);
}

export default function TorrentPlayer({
  mediaType,
  tmdbId,
  title,
  originalTitle,
  year,
  runtimeMinutes,
  isAnimeHint,
  season,
  episode,
  posterUrl,
  posterPath,
}: TorrentPlayerProps) {
  const [torrents, setTorrents] = useState<TorrentOption[]>([]);
  const [sourcesUsed, setSourcesUsed] = useState<string[]>([]);
  const [imdbId, setImdbId] = useState<string | null>(null);
  const [selected, setSelected] = useState<TorrentOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>('all');
  const [voiceFilter, setVoiceFilter] = useState<string>('all');

  const [torrServerUrl, setTorrServerUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(TORRSERVER_KEY) || DEFAULT_TORRSERVER_URL;
    } catch {
      return DEFAULT_TORRSERVER_URL;
    }
  });
  const [customWebtorUrl, setCustomWebtorUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_WEBTOR_KEY) || '';
    } catch {
      return '';
    }
  });
  const [torrServerStatus, setTorrServerStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [gstCapable, setGstCapable] = useState(false);
  const [gstStage, setGstStage] = useState<'idle' | 'preparing' | 'ready' | 'fallback_raw'>('idle');
  const [gstResolvedFileId, setGstResolvedFileId] = useState<number>(1);
  const [gstAudioTracks, setGstAudioTracks] = useState<GstAudioTrack[]>([]);
  const manualAudio = useRef(false);
  const [gstAudioIdx, setGstAudioIdx] = useState<number>(0);
  const gstActive = gstCapable && gstStage === 'ready';
  const [streamBuffering, setStreamBuffering] = useState(false);
  const [videoDecodeError, setVideoDecodeError] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMonitor, setShowMonitor] = useState(false);
  const [monitorTorrents, setMonitorTorrents] = useState<TorrServerStatItem[]>([]);
  const [bufferingSeconds, setBufferingSeconds] = useState(0);

  // Custom player HUD state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(VOLUME_KEY);
      if (raw === null || raw.trim() === '') return 1;
      const saved = Number(raw);
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [activeMenu, setActiveMenu] = useState<'none' | 'quality' | 'speed' | 'audio'>('none');
  const [skipFeedback, setSkipFeedback] = useState<string | null>(null);
  const [audioUnsupported, setAudioUnsupported] = useState(false);
  const triedSilentIdsRef = useRef<Set<string>>(new Set());
  const hlsRef = useRef<Hls | null>(null);
  const gstEscalatedRef = useRef(false);

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const webtorMountRef = useRef<HTMLDivElement | null>(null);
  const torrVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastTorrSecRef = useRef(-1);
  const notifiedNoRuRef = useRef('');
  const pendingSeekRef = useRef<number | null>(null);
  const resumedOnceRef = useRef(false);
  const resumePendingRef = useRef(0);
  const saveTorrentRef = useRef<() => void>(() => {});
  const restartTorrentRef = useRef<() => void>(() => {});
  const hideControlsTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const { getProgress, recordProgress, historyReady } = usePlaybackProgress();

  const kickHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (isPlaying && activeMenu === 'none') {
        setShowControls(false);
      }
    }, 2800);
  }, [isPlaying, activeMenu]);

  useEffect(() => {
    return () => {
      if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Sync volume & rate cleanly to <video>
  useEffect(() => {
    const v = torrVideoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    v.playbackRate = playbackRate;
  }, [volume, muted, playbackRate, selected?.id, torrServerStatus]);

  const handleTorrentVideoProgress = (finished = false, force = false, allowZero = false) => {
    const v = torrVideoRef.current;
    if (!v) return;
    const sec = Math.floor(v.currentTime || 0);
    // Position 0:00 is not recorded implicitly: a freshly opened or reloading
    // player must not erase saved progress. Only an explicit seek to the very
    // start records zero.
    if (!finished && sec <= 0 && !allowZero) return;
    // A transient low position while the resume/source-switch seek is in
    // flight must not overwrite the saved position.
    const pendingTarget = Math.max(resumePendingRef.current, pendingSeekRef.current ?? 0);
    if (!finished && pendingTarget > 0 && sec < pendingTarget - 2) return;
    if (!finished && !force && Math.abs(sec - lastTorrSecRef.current) < 4) return;
    lastTorrSecRef.current = sec;
    recordProgress({
      kind: mediaType,
      tmdbId,
      title,
      posterPath,
      season: mediaType === 'series' ? season : 0,
      episode: mediaType === 'series' ? episode : 0,
      seconds: sec,
      duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : undefined,
      finished,
      flushNow: force,
    });
  };
  saveTorrentRef.current = () => {
    const v = torrVideoRef.current;
    if (v && Number.isFinite(v.currentTime) && v.currentTime > 0) {
      handleTorrentVideoProgress(false, true);
    }
  };
  restartTorrentRef.current = () => {
    const playerEl = torrVideoRef.current;
    resumePendingRef.current = 0;
    pendingSeekRef.current = null;
    lastTorrSecRef.current = 0;
    if (playerEl) playerEl.currentTime = 0;
    setCurrentTime(0);
    // Explicit restart: reset the saved position to the beginning right away.
    handleTorrentVideoProgress(false, true, true);
  };

  const tryApplySavedResume = useCallback(
    (v: HTMLVideoElement) => {
      if (resumedOnceRef.current) return;
      const saved = getProgress(mediaType, tmdbId).entry;
      if (!saved) {
        // Account history may still be loading on a fresh device.
        if (historyReady) resumedOnceRef.current = true;
        return;
      }
      // An "opened in player" placeholder: wait for the synced account history
      // instead of treating it as the saved position.
      if (saved.isEstimated) {
        if (historyReady) resumedOnceRef.current = true;
        return;
      }
      if (v.currentTime > 5) {
        // The viewer already started from the beginning: never yank them back.
        resumedOnceRef.current = true;
        return;
      }
      // Ignore old Watch.tsx 8% placeholder timestamps (e.g. 9:11 / 10:10).
      const isLegacyEightPercentPlaceholder = Boolean(
        saved.duration &&
          saved.duration > 60 &&
          Math.abs(saved.seconds - Math.round(saved.duration * 0.08)) <= 1
      );
      const duration = Number.isFinite(v.duration) && v.duration > 30 ? v.duration : saved.duration;
      const target = isLegacyEightPercentPlaceholder
        ? 0
        : getResumeTarget(saved, {
            kind: mediaType === 'movie' ? 'movie' : 'tv',
            season,
            episode,
            duration,
          });
      if (target <= 0) {
        // A blind local position (recorded before the account history loaded)
        // restarts from 0:00 - give the synced account value a chance to arrive
        // before treating playback as "from the beginning".
        if (historyReady) resumedOnceRef.current = true;
        return;
      }
      resumedOnceRef.current = true;
      resumePendingRef.current = target;
      lastTorrSecRef.current = target;
      v.currentTime = target;
      toast.info(`Продолжено с ${formatPlaybackTime(target)}`, {
        action: {
          label: 'С начала',
          onClick: () => restartTorrentRef.current(),
        },
      });
    },
    [getProgress, historyReady, mediaType, tmdbId, season, episode]
  );

  useEffect(() => {
    if (resumedOnceRef.current) return;
    const v = torrVideoRef.current;
    if (!v || v.readyState < 1) return;
    tryApplySavedResume(v);
  }, [tryApplySavedResume]);

  // Save the exact position when leaving the tab or page.
  useEffect(() => {
    const save = () => {
      const v = torrVideoRef.current;
      if (v && v.currentTime > 0) saveTorrentRef.current();
    };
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
      const v = torrVideoRef.current;
      if (v && v.currentTime > 0) saveTorrentRef.current();
    },
    []
  );

  // Probe TorrServer candidates in parallel for fast connection check
  const checkTorrServer = useCallback(async (rawUrl: string) => {
    const base = rawUrl.trim().replace(/\/+$/, '');
    if (!base) {
      setTorrServerStatus('offline');
      return;
    }
    setTorrServerStatus('checking');
    const candidates =
      base === 'http://127.0.0.1:8090'
        ? ['http://127.0.0.1:8090', 'http://localhost:8090']
        : [base];

    try {
      const hit = await Promise.any(
        candidates.map(async (candidate) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1200);
          try {
            const res = await fetch(`${candidate}/echo`, { signal: controller.signal });
            clearTimeout(timer);
            if (!res.ok) throw new Error('offline');
            return candidate;
          } catch (err) {
            clearTimeout(timer);
            throw err;
          }
        })
      );
      if (hit !== base) setTorrServerUrl(hit);
      setTorrServerStatus('online');

      // Optimize TorrServer BitTorrent cache settings for fast Smart-TV-like startup (15% preload, ResponsiveMode)
      fetch(`${hit}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get' }),
        signal: AbortSignal.timeout(1500),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((btSets: Record<string, unknown> | null) => {
          if (!btSets) return;
          const preload = Number(btSets.PreloadCache ?? 50);
          const readAhead = Number(btSets.ReaderReadAHead ?? 95);
          const conns = Number(btSets.ConnectionsLimit ?? 25);
          const responsive = Boolean(btSets.ResponsiveMode);
          if (preload > 15 || !responsive || conns < 80 || readAhead < 95) {
            void fetch(`${hit}/settings`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'set',
                sets: {
                  ...btSets,
                  PreloadCache: Math.min(preload || 15, 15),
                  ReaderReadAHead: Math.max(readAhead, 95),
                  ConnectionsLimit: Math.max(conns, 100),
                  ResponsiveMode: true,
                },
              }),
            }).catch(() => {});
          }
        })
        .catch(() => {});

      // Check whether this TorrServer build includes GStreamer (-gst) audio transcoding
      try {
        const gstRes = await fetch(`${hit}/gst/echo`, { signal: AbortSignal.timeout(1200) });
        if (gstRes.ok) {
          const gstJson = (await gstRes.json()) as { gstreamer?: { works?: boolean } };
          const works = Boolean(gstJson?.gstreamer?.works);
          setGstCapable(works);

          // Ensure TorrServer-gst transcodes HEVC/AVI + uses fast 2s segments for faster startup & seeking
          if (works) {
            fetch(`${hit}/gst/settings`, { signal: AbortSignal.timeout(1500) })
              .then((r) => (r.ok ? r.json() : null))
              .then((settingsData: { config?: Record<string, unknown> } | null) => {
                const cfg = settingsData?.config;
                if (!cfg) return;
                const needsUpdate =
                  cfg.TranscodeH265 !== true ||
                  cfg.TranscodeAVI !== true ||
                  cfg.TranscodeAV1 !== true ||
                  cfg.X264Ultrafast !== true ||
                  Number(cfg.SegmentSeconds || 6) > 2;
                if (!needsUpdate) return;
                void fetch(`${hit}/gst/settings`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    action: 'set',
                    config: {
                      ...cfg,
                      TranscodeH265: true,
                      TranscodeAVI: true,
                      TranscodeAV1: true,
                      X264Ultrafast: true,
                      SegmentSeconds: 2,
                    },
                  }),
                }).catch(() => {});
              })
              .catch(() => {});
          }
        } else {
          setGstCapable(false);
        }
      } catch {
        setGstCapable(false);
      }
    } catch {
      setTorrServerStatus('offline');
      setGstCapable(false);
    }
  }, []);

  useEffect(() => {
    void checkTorrServer(torrServerUrl);
  }, [torrServerUrl, checkTorrServer]);

  // Live monitoring of TorrServer active torrents & speeds when online (faster polling while buffering)
  const isWaitingStream = gstStage === 'preparing' || streamBuffering;
  useEffect(() => {
    if (torrServerStatus !== 'online') {
      setMonitorTorrents([]);
      return;
    }
    const base = torrServerUrl.trim().replace(/\/+$/, '');
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`${base}/torrents`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'list' }),
          signal: AbortSignal.timeout(1500),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as TorrServerStatItem[];
        if (!cancelled && Array.isArray(data)) {
          setMonitorTorrents(data);
        }
      } catch {
        // ignore transient polling errors
      }
    };

    void poll();
    const id = window.setInterval(() => void poll(), isWaitingStream ? 750 : 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [torrServerStatus, torrServerUrl, isWaitingStream]);

  // Elapsed timer during buffering so progress animation stays smooth
  useEffect(() => {
    if (!isWaitingStream) {
      setBufferingSeconds(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setBufferingSeconds(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [isWaitingStream, selected?.id]);

  const dropTorrServerItem = async (hash?: string) => {
    if (!hash) return;
    const base = torrServerUrl.trim().replace(/\/+$/, '');
    try {
      await fetch(`${base}/torrents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'drop', hash }),
      });
      setMonitorTorrents((prev) => prev.filter((item) => item.hash !== hash));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setTorrents([]);
    setSourcesUsed([]);
    setSelected(null);
    setVideoDecodeError(false);
    setQualityFilter('all');
    setVoiceFilter('all');
    resumedOnceRef.current = false;
    pendingSeekRef.current = null;
    resumePendingRef.current = 0;

    fetchTorrentsForMedia({
      mediaType,
      tmdbId,
      title,
      originalTitle,
      year,
      isAnimeHint,
      season,
      episode,
    })
      .then((res) => {
        if (cancelled) return;
        setTorrents(res.torrents);
        setSourcesUsed(res.sourcesUsed || []);
        setImdbId(res.imdbId);
        triedSilentIdsRef.current.clear();

        const bestAny = pickBestTorrent(res.torrents, {
          mediaType,
          runtimeMinutes,
          preferBrowserFriendly: !gstCapable,
        });
        setSelected(bestAny);

        const hasRu = res.torrents.some((t) => t.isRussian);
        const key = `${mediaType}-${tmdbId}-${season ?? 0}-${episode ?? 0}`;
        if (res.torrents.length > 0 && !hasRu && notifiedNoRuRef.current !== key) {
          notifiedNoRuRef.current = key;
          toast.warning('Торренты с русской озвучкой не найдены', {
            description: 'Показаны доступные раздачи на языке оригинала.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mediaType, tmdbId, title, originalTitle, year, isAnimeHint, season, episode]);

  useEffect(() => {
    setVideoDecodeError(false);
    setAudioUnsupported(false);
    setActiveMenu('none');
    setGstAudioTracks([]);
    manualAudio.current = false;
    setGstAudioIdx(0);
    gstEscalatedRef.current = false;
    if (torrServerStatus === 'online' && selected) {
      setGstResolvedFileId(selected.fileIdx + 1);
      const isHeavyOrRawUnsafe = /\b(hevc|h\.?265|x265|avi|dv|dolby\s*vision)\b/i.test(
        selected.title
      );
      const fastRawFirst =
        !gstCapable || (Boolean(selected.browserAudioFriendly) && !isHeavyOrRawUnsafe);
      setGstStage(fastRawFirst ? 'fallback_raw' : 'preparing');
      setStreamBuffering(true);
    } else {
      setGstStage('idle');
      setStreamBuffering(false);
    }
  }, [selected?.id, torrServerUrl, torrServerStatus, gstCapable, selected]);

  // Resolve exact video file ID + preload + start GStreamer immediately without blocking on slow /probe
  useEffect(() => {
    if (torrServerStatus !== 'online' || !selected) return;
    const base = torrServerUrl.trim().replace(/\/+$/, '');
    let cancelled = false;

    const initStream = async () => {
      try {
        const resolvedId = await resolveTorrServerFileId(
          base,
          selected,
          mediaType,
          season,
          episode
        );
        if (cancelled) return;
        setGstResolvedFileId(resolvedId);

        // Immediately trigger TorrServer sequential preload
        void fetch(
          `${base}/stream?link=${encodeURIComponent(selected.magnet)}&index=${resolvedId}&preload`,
          { signal: AbortSignal.timeout(2500) }
        ).catch(() => {});

        const isHeavyOrRawUnsafe = /\b(hevc|h\.?265|x265|avi|dv|dolby\s*vision)\b/i.test(
          selected.title
        );
        if (!gstCapable || (selected.browserAudioFriendly && !isHeavyOrRawUnsafe)) {
          return;
        }

        // Start GStreamer master.m3u8 right away on audio=0 instead of blocking 22s on /probe
        setVideoDecodeError(false);
        setGstStage('ready');

        // Probe audio tracks in the background just to list dubbing tracks & switch if Russian is non-zero
        fetch(`${base}/gst/${selected.infoHash}/probe?index=${resolvedId}`, {
          signal: AbortSignal.timeout(22000),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              probeJson: {
                Tracks?: Array<{
                  Index?: number;
                  Type?: string;
                  Title?: string;
                  Language?: string;
                  Codec?: string;
                }>;
              } | null
            ) => {
              if (cancelled || !probeJson?.Tracks) return;
              const audioList: GstAudioTrack[] = probeJson.Tracks.filter(
                (tr) => String(tr.Type || '').toLowerCase() === 'audio'
              ).map((tr, idx) => ({
                index: typeof tr.Index === 'number' ? tr.Index : idx,
                title: tr.Title || `Дорожка ${idx + 1}`,
                language: tr.Language || '',
                codec: tr.Codec || '',
              }));
              setGstAudioTracks(audioList);
              const preferred = streamChoices({audios: audioList.map(tr => ({
                value: String(tr.index), label: tr.title, lang: tr.language,
              }))}).audio[0];
              const ruTrack = audioList.find(tr => String(tr.index) === preferred?.value);
              if (!manualAudio.current && ruTrack && ruTrack.index !== 0) {
                const v = torrVideoRef.current;
                if (v && Number.isFinite(v.currentTime) && v.currentTime > 1) {
                  pendingSeekRef.current = v.currentTime;
                }
                setGstAudioIdx(ruTrack.index);
              }
            }
          )
          .catch(() => {});
      } catch {
        if (!cancelled) {
          setVideoDecodeError(false);
          setGstStage('fallback_raw');
        }
      }
    };

    void initStream();
    return () => {
      cancelled = true;
    };
  }, [torrServerStatus, gstCapable, selected, torrServerUrl, mediaType, season, episode]);

  // Attach hls.js to TorrServer-gst HLS stream when gstActive is true
  useEffect(() => {
    if (!gstActive || torrServerStatus !== 'online' || !selected) return;
    const video = torrVideoRef.current;
    if (!video) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const base = torrServerUrl.trim().replace(/\/+$/, '');
    const fileIndex = gstResolvedFileId || selected.fileIdx + 1;
    const hlsUrl = `${base}/gst/${selected.infoHash}/master.m3u8?index=${fileIndex}&audio=${gstAudioIdx}`;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 25000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 1000,
        fragLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 4,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        startFragPrefetch: true,
      });
      hlsRef.current = hls;
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.volume = volume;
        video.muted = muted;
        void video.play().catch(() => {});

        if (gstAudioTracks.length === 0) {
          fetch(`${base}/gst/${selected.infoHash}/probe?index=${fileIndex}`, {
            signal: AbortSignal.timeout(15000),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then(
              (
                probeJson: {
                  Tracks?: Array<{
                    Index?: number;
                    Type?: string;
                    Title?: string;
                    Language?: string;
                    Codec?: string;
                  }>;
                } | null
              ) => {
                if (!probeJson?.Tracks) return;
                const audioList: GstAudioTrack[] = probeJson.Tracks.filter(
                  (tr) => String(tr.Type || '').toLowerCase() === 'audio'
                ).map((tr, idx) => ({
                  index: typeof tr.Index === 'number' ? tr.Index : idx,
                  title: tr.Title || `Дорожка ${idx + 1}`,
                  language: tr.Language || '',
                  codec: tr.Codec || '',
                }));
                if (audioList.length > 0) setGstAudioTracks(audioList);
              }
            )
            .catch(() => {});
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          hls.destroy();
          hlsRef.current = null;
          setVideoDecodeError(false);
          setGstStage('fallback_raw');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = hlsUrl;
    } else {
      setGstStage('fallback_raw');
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gstActive, gstAudioIdx, gstResolvedFileId, selected?.id, torrServerStatus, torrServerUrl]);

  // Mount self-hosted Webtor ONLY when user configured a custom Webtor server URL
  useEffect(() => {
    const cleanWebtor = customWebtorUrl.trim().replace(/\/+$/, '');
    if (torrServerStatus === 'online' || !cleanWebtor || !selected) return;
    const container = webtorMountRef.current;
    if (!container) return;

    const mountId = `rx-webtor-${selected.infoHash}-${selected.fileIdx}`;
    container.innerHTML = `<div id="${mountId}" style="width:100%;height:100%;"></div>`;

    let cancelled = false;
    ensureWebtorSdk()
      .then(() => {
        if (cancelled) return;
        window.webtor = window.webtor || [];
        window.webtor.push({
          id: mountId,
          baseUrl: cleanWebtor,
          magnet: selected.magnet,
          width: '100%',
          height: '100%',
          lang: 'ru',
          userlang: 'ru',
          title: selected.title,
          poster: posterUrl || undefined,
          imdbId: imdbId || undefined,
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      container.innerHTML = '';
    };
  }, [torrServerStatus, customWebtorUrl, selected, posterUrl, imdbId]);

  const togglePlay = useCallback(() => {
    const v = torrVideoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
    kickHideTimer();
  }, [kickHideTimer]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const v = torrVideoRef.current;
      if (!v) return;
      const maxDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
      const target = Math.min(maxDur, Math.max(0, (v.currentTime || 0) + deltaSeconds));
      v.currentTime = target;
      setCurrentTime(target);
      setSkipFeedback(deltaSeconds > 0 ? `+${deltaSeconds} сек` : `${deltaSeconds} сек`);
      if (skipTimerRef.current) window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = window.setTimeout(() => setSkipFeedback(null), 900);
      kickHideTimer();
    },
    [kickHideTimer]
  );

  const toggleFullscreen = useCallback(async () => {
    const el = playerContainerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  const togglePiP = useCallback(async () => {
    const v = torrVideoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  }, []);

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.min(1, Math.max(0, nextVol));
    setVolume(clamped);
    if (clamped > 0 && muted) setMuted(false);
    if (clamped === 0) setMuted(true);
    try {
      localStorage.setItem(VOLUME_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  // Best release per quality for the in-player quality switcher
  const qualitySwitchOptions = useMemo(() => {
    const preferredRu = selected?.isRussian ?? true;
    const byQuality = new Map<string, TorrentOption>();
    const sorted = [...torrents].sort((a, b) => {
      if (a.isRussian !== b.isRussian) {
        return a.isRussian === preferredRu ? -1 : 1;
      }
      return (b.seeds || 0) - (a.seeds || 0);
    });
    for (const t of sorted) {
      if (!byQuality.has(t.quality)) {
        byQuality.set(t.quality, t);
      }
    }
    return Array.from(byQuality.values()).sort((a, b) => b.qualityRank - a.qualityRank);
  }, [torrents, selected?.isRussian]);

  const switchQualityTorrent = (nextTorrent: TorrentOption) => {
    const v = torrVideoRef.current;
    if (v && Number.isFinite(v.currentTime) && v.currentTime > 2) {
      pendingSeekRef.current = v.currentTime;
    }
    setSelected(nextTorrent);
    setActiveMenu('none');
    toast.success(`Качество: ${nextTorrent.quality}`, {
      description: nextTorrent.title.slice(0, 70),
    });
  };

  const switchToBrowserAudioTorrent = () => {
    if (selected) triedSilentIdsRef.current.add(selected.id);
    const v = torrVideoRef.current;
    if (v && Number.isFinite(v.currentTime) && v.currentTime > 2) {
      pendingSeekRef.current = v.currentTime;
    }
    const candidates = torrents.filter((t) => !triedSilentIdsRef.current.has(t.id));
    const next =
      candidates.find((t) => t.isRussian && t.browserAudioFriendly && t.seeds >= 2) ||
      candidates.find((t) => t.isRussian && !t.unsupportedAudioLikely && t.seeds >= 2) ||
      candidates.find((t) => t.browserAudioFriendly && t.seeds >= 2) ||
      candidates[0];

    if (!next) {
      toast.error('Другие совместимые раздачи не найдены', {
        description: 'Откройте раздачу в VLC / PotPlayer через .m3u — там звук работает всегда.',
      });
      return;
    }
    setAudioUnsupported(false);
    setSelected(next);
    toast.success(`Переключено: ${next.quality}`, {
      description: next.title.slice(0, 70),
    });
  };

  const availableVoices = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of torrents) {
      for (const v of t.voices || []) {
        if (v === 'Субтитры' || v === 'Дубляж') continue;
        counts.set(v, (counts.get(v) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));
  }, [torrents]);

  const qualityCounts = useMemo(() => {
    const voiceMatched = torrents.filter((t) => matchesVoice(t, voiceFilter));
    return {
      all: voiceMatched.length,
      '4k': voiceMatched.filter((t) => matchesQuality(t, '4k')).length,
      '1080p': voiceMatched.filter((t) => matchesQuality(t, '1080p')).length,
      '720p': voiceMatched.filter((t) => matchesQuality(t, '720p')).length,
      sd: voiceMatched.filter((t) => matchesQuality(t, 'sd')).length,
    };
  }, [torrents, voiceFilter]);

  const filteredTorrents = useMemo(() => {
    return torrents.filter(
      (t) => matchesQuality(t, qualityFilter) && matchesVoice(t, voiceFilter)
    );
  }, [torrents, qualityFilter, voiceFilter]);

  const hasRussianTorrent = torrents.some((t) => t.isRussian);

  const torrServerStreamUrl = useMemo(() => {
    if (!selected) return '';
    const base = torrServerUrl.trim().replace(/\/+$/, '');
    const fileName = encodeURIComponent(selected.filename || `${selected.title}.mkv`);
    const fileIndex = gstResolvedFileId || selected.fileIdx + 1;
    return `${base}/stream/${fileName}?link=${encodeURIComponent(selected.magnet)}&index=${fileIndex}&play`;
  }, [selected, torrServerUrl, gstResolvedFileId]);

  const webtorExternalUrl = useMemo(() => {
    if (!selected) return '#';
    const fileArg = selected.filename ? `file=${encodeURIComponent(selected.filename)}&` : '';
    return `https://webtor.io/#/show?${fileArg}magnet=${encodeURIComponent(selected.magnet)}`;
  }, [selected]);

  const saveTorrServerUrl = (val: string) => {
    setTorrServerUrl(val);
    try {
      if (val.trim()) localStorage.setItem(TORRSERVER_KEY, val.trim());
      else localStorage.removeItem(TORRSERVER_KEY);
    } catch {
      // ignore
    }
  };

  const saveCustomWebtorUrl = (val: string) => {
    setCustomWebtorUrl(val);
    try {
      if (val.trim()) localStorage.setItem(CUSTOM_WEBTOR_KEY, val.trim());
      else localStorage.removeItem(CUSTOM_WEBTOR_KEY);
    } catch {
      // ignore
    }
  };

  const copyMagnet = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.magnet);
      toast.success('Magnet-ссылка скопирована');
    } catch {
      toast.error('Не удалось скопировать ссылку');
    }
  };

  const downloadM3U = () => {
    if (!selected || !torrServerStreamUrl) return;
    if (torrServerStatus !== 'online') {
      toast.warning('Сначала запустите TorrServer', {
        description: 'Скачайте и запустите TorrServer-gst на ПК, затем нажмите «Проверить».',
      });
      return;
    }
    const content = `#EXTM3U\n#EXTINF:-1,${selected.title}\n${torrServerStreamUrl}\n`;
    const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selected.title || 'stream').replace(/[^\p{L}\p{N}_-]+/gu, '_')}.m3u`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Плейлист для VLC скачан', {
      description: 'Откройте скачанный .m3u файл — видео запустится в VLC со всеми аудиодорожками.',
    });
  };

  const cleanTorrServerUrl = torrServerUrl.trim().replace(/\/+$/, '') || 'http://127.0.0.1:8090';
  const totalSpeedBytes = monitorTorrents.reduce((acc, item) => acc + (item.download_speed || 0), 0);

  const activeTorrStat = useMemo(() => {
    if (!selected) return null;
    const h = selected.infoHash.toLowerCase();
    return monitorTorrents.find((item) => (item.hash || '').toLowerCase() === h) || monitorTorrents[0] || null;
  }, [monitorTorrents, selected]);

  const preloadPercent = useMemo(() => {
    const preloaded = Number(activeTorrStat?.preloaded_bytes || 0);
    const preloadTarget = Number(activeTorrStat?.preload_size || 0);
    if (preloadTarget > 0 && preloaded > 0) {
      return Math.min(99, Math.max(8, Math.round((preloaded / preloadTarget) * 100)));
    }
    return Math.min(94, Math.max(12, Math.round(14 + (1 - Math.exp(-bufferingSeconds / 9)) * 78)));
  }, [activeTorrStat, bufferingSeconds]);

  const loadingStageHints = [
    'Подключаемся к пирам и сидам…',
    'Скачиваем начальные блоки фильма в буфер…',
    'Готовим видеопоток и русскую аудиодорожку…',
    'Если хотите выбрать любую из 5.1 дорожек вручную — можно открыть в VLC в 1 клик',
  ];
  const currentHint = loadingStageHints[Math.floor(bufferingSeconds / 4) % loadingStageHints.length];

  const renderProgressOverlay = (headline: string) => {
    const radius = 28;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference - (preloadPercent / 100) * circumference;

    return (
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md px-5 text-center">
        {posterUrl && (
          <img
            src={posterUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-15 blur-sm pointer-events-none"
          />
        )}
        <div className="relative z-10 flex flex-col items-center space-y-4 max-w-md w-full">
          {/* Circular animated gauge with % */}
          <div className="relative w-20 h-20 flex items-center justify-center">
            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 68 68">
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="4"
              />
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="#34d399"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <span className="absolute text-sm font-bold tabular-nums text-white">
              {preloadPercent}%
            </span>
          </div>

          <div className="space-y-1">
            <p className="text-sm sm:text-base font-semibold text-white">{headline}</p>
            <p className="text-xs text-zinc-300 transition-opacity duration-300">{currentHint}</p>
          </div>

          {/* Linear animated progress bar with shimmer */}
          <div className="w-full max-w-xs space-y-1.5">
            <div className="relative h-2 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-white to-emerald-300 transition-[width] duration-500 ease-out"
                style={{ width: `${preloadPercent}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-zinc-300">
              <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 tabular-nums">
                Скорость: {formatMonitorSpeed(activeTorrStat?.download_speed || totalSpeedBytes)}
              </span>
              <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 tabular-nums">
                Пиры: {activeTorrStat?.active_peers ?? 0} · Сиды:{' '}
                {activeTorrStat?.connected_seeders ?? selected?.seeds ?? 0}
              </span>
              {activeTorrStat?.preloaded_bytes ? (
                <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 tabular-nums">
                  Буфер: {formatMonitorBytes(activeTorrStat.preloaded_bytes)}
                </span>
              ) : null}
              <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 tabular-nums text-zinc-400">
                {bufferingSeconds}с
              </span>
            </div>
          </div>

          {selected && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={downloadM3U}
                className="rounded-full border border-white/20 bg-black/80 px-4 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 transition"
              >
                Запустить через VLC не дожидаясь
              </button>
              {gstCapable && gstStage !== 'fallback_raw' && bufferingSeconds >= 8 && (
                <button
                  type="button"
                  onClick={() => {
                    gstEscalatedRef.current = true;
                    setVideoDecodeError(false);
                    setGstStage('fallback_raw');
                  }}
                  className="rounded-full bg-white text-black px-4 py-1.5 text-xs font-bold hover:bg-white/90 transition"
                >
                  Быстрый запуск (Raw поток)
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const hasCustomWebtor = Boolean(customWebtorUrl.trim());
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPercent = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-white/[0.06] px-3 py-1 text-xs font-semibold text-zinc-200">
            Язык по умолчанию: Русский
          </span>
          {!loading && torrents.length > 0 && (
            hasRussianTorrent ? (
              <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
                Русские раздачи найдены ({torrents.filter((t) => t.isRussian).length})
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-medium text-amber-300">
                Русской озвучки в торрентах нет
              </span>
            )
          )}
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs ${
              torrServerStatus === 'online'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
            }`}
          >
            TorrServer:{' '}
            {torrServerStatus === 'online'
              ? gstCapable
                ? 'GStreamer (звук AC3/DTS OK)'
                : 'подключён (без AC3/DTS)'
              : torrServerStatus === 'checking'
              ? 'проверка…'
              : 'не запущен'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {torrServerStatus !== 'online' && (
            <button
              type="button"
              onClick={() => void checkTorrServer(torrServerUrl)}
              className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.1] bg-[#050507] text-zinc-200 hover:bg-white/[0.08] transition-colors"
            >
              Проверить сервер
            </button>
          )}
          <a
            href={cleanTorrServerUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Открыть веб-мониторинг TorrServer в новой вкладке браузера"
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.12] bg-[#050507] text-zinc-200 hover:bg-white/[0.1] transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Мониторинг в браузере</span>
          </a>
          {torrServerStatus === 'online' && (
            <button
              type="button"
              onClick={() => setShowMonitor((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                showMonitor
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                  : 'border-white/[0.1] bg-[#050507] text-zinc-200 hover:bg-white/[0.08]'
              }`}
            >
              <Activity className="w-3 h-3" />
              <span>
                Статус
                {totalSpeedBytes > 0 ? ` · ${formatMonitorSpeed(totalSpeedBytes)}` : ''}
              </span>
            </button>
          )}
          {selected && (
            <button
              type="button"
              onClick={downloadM3U}
              disabled={torrServerStatus !== 'online'}
              title={
                torrServerStatus === 'online'
                  ? 'Запустить текущую раздачу в плеере VLC'
                  : 'Сначала запустите TorrServer на ПК'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                torrServerStatus === 'online'
                  ? 'bg-white text-black hover:bg-white/90'
                  : 'border border-white/[0.08] bg-[#050507] text-zinc-500 cursor-not-allowed'
              }`}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Запустить через VLC</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.1] bg-[#050507] text-zinc-300 hover:bg-white/[0.08] transition-colors"
          >
            Настройки и файлы
          </button>
        </div>
      </div>

      {/* Live TorrServer Monitoring Panel */}
      {torrServerStatus === 'online' && showMonitor && (
        <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-black p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span className="font-semibold text-white">Мониторинг TorrServer</span>
              <span className="text-zinc-400">({cleanTorrServerUrl})</span>
            </div>
            <a
              href={cleanTorrServerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Открыть веб-панель TorrServer ↗</span>
            </a>
          </div>
          {monitorTorrents.length > 0 ? (
            <div className="space-y-1.5">
              {monitorTorrents.map((item, idx) => (
                <div
                  key={item.hash || idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#050507] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-white truncate">
                      {item.title || item.name || item.hash}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {item.stat_string || 'Активен'} · ↓ {formatMonitorSpeed(item.download_speed)} · Пиры:{' '}
                      {item.active_peers || 0} (сиды: {item.connected_seeders || 0}/{item.total_peers || 0}) · Кэш:{' '}
                      {formatMonitorBytes(item.preloaded_bytes)}
                      {item.torrent_size ? ` / ${formatMonitorBytes(item.torrent_size)}` : ''}
                    </p>
                  </div>
                  {item.hash && (
                    <button
                      type="button"
                      onClick={() => void dropTorrServerItem(item.hash)}
                      title="Остановить поток"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-white/10 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-zinc-500">
              Сервер работает в сети, активных потоков сейчас нет. Откройте панель по ссылке выше, чтобы посмотреть все настройки и статистику.
            </p>
          )}
        </div>
      )}

      {showSettings && (
        <div className="space-y-3 rounded-xl border border-white/[0.08] bg-black p-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-zinc-400 sm:w-44 shrink-0">Адрес TorrServer:</span>
            <input
              type="url"
              value={torrServerUrl}
              onChange={(e) => saveTorrServerUrl(e.target.value)}
              placeholder="http://127.0.0.1:8090"
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#050507] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
            />
            <a
              href={cleanTorrServerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-[#050507] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 transition shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Открыть мониторинг</span>
            </a>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-zinc-400 sm:w-44 shrink-0">Свой сервер Webtor (опц.):</span>
            <input
              type="url"
              value={customWebtorUrl}
              onChange={(e) => saveCustomWebtorUrl(e.target.value)}
              placeholder="https://webtor.your-domain.com"
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#050507] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={TORRSERVER_GST_WIN_URL}
              download="TorrServer-gst-windows-amd64.exe"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Скачать TorrServer-gst (Windows x64)</span>
            </a>
            <a
              href={VLC_WIN64_URL}
              download="vlc-3.0.24-win64.exe"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#050507] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Скачать VLC 3.0.24 (Windows x64)</span>
            </a>
          </div>
          <p className="text-[11px] text-zinc-500">
            1) Запустите TorrServer-gst на ПК (порт 8090). 2) Если нужна максимальная совместимость со звуком и переключением дорожек — установите VLC и жмите «Запустить через VLC».
          </p>
        </div>
      )}

      {/* Player / Loading / Launch Card */}
      <div
        ref={playerContainerRef}
        tabIndex={0}
        onMouseMove={kickHideTimer}
        onMouseLeave={() => {
          if (isPlaying && activeMenu === 'none') setShowControls(false);
        }}
        onKeyDown={(e) => {
          if (torrServerStatus !== 'online' || !selected || videoDecodeError) return;
          if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
            e.preventDefault();
            togglePlay();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            seekBy(-10);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            seekBy(10);
          } else if (e.key === 'm' || e.key === 'M') {
            e.preventDefault();
            setMuted((m) => !m);
          } else if (e.key === 'f' || e.key === 'F') {
            e.preventDefault();
            void toggleFullscreen();
          }
        }}
        className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)] focus:outline-none select-none"
      >
        {loading ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black px-6 text-center">
            {posterUrl && (
              <img
                src={posterUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover opacity-15 blur-sm pointer-events-none"
              />
            )}
            <div className="relative z-10 flex flex-col items-center space-y-4 max-w-md w-full">
              <div className="relative h-14 w-14 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full border-2 border-white/10" />
                <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-white animate-spin" />
                <span
                  className="absolute inset-2 rounded-full border-2 border-transparent border-b-emerald-400 animate-spin"
                  style={{ animationDirection: 'reverse', animationDuration: '1.1s' }}
                />
                <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm sm:text-base font-semibold text-white">
                  Ищем торрент-раздачи в 4K / 1080p…
                </p>
                <p className="text-xs text-zinc-400">
                  Опрашиваем RuTracker, Rutor, Kinozal, NNMClub, JacRed, YTS и Nyaa
                </p>
              </div>
              <div className="w-56 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-white/30 via-white to-white/30 animate-pulse" />
              </div>
            </div>
          </div>
        ) : !selected ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-zinc-400 p-6 text-center">
            Подходящие торрент-раздачи для этого тайтла не найдены.
          </div>
        ) : torrServerStatus === 'online' ? (
          gstCapable && gstStage === 'preparing' ? (
            renderProgressOverlay('Запускаем поток и перекодировку звука…')
          ) : videoDecodeError ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black space-y-4">
              <p className="text-sm font-semibold text-white">
                Браузер не смог декодировать кодек этой раздачи (обычно HEVC / AC3 в MKV)
              </p>
              <p className="text-xs text-zinc-400 max-w-md">
                TorrServer подключён и готов отдавать поток! Откройте его в VLC / PotPlayer через файл .m3u (с переключением всех русских аудиодорожек) или выберите ниже раздачу в MP4 / 1080p.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={downloadM3U}
                  className="rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-bold text-black hover:bg-white/90 transition"
                >
                  Скачать .m3u для VLC / PotPlayer
                </button>
                <a
                  href={torrServerStreamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-white/20 bg-[#050507] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Прямая ссылка потока
                </a>
                <a
                  href={webtorExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-white/20 bg-[#050507] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Открыть в Webtor
                </a>
              </div>
            </div>
          ) : (
            <div className="relative w-full h-full bg-black group">
              <video
                key={`${torrServerStreamUrl}-${gstActive ? `gst-${gstAudioIdx}` : 'raw'}`}
                ref={torrVideoRef}
                src={gstActive ? undefined : torrServerStreamUrl}
                autoPlay
                preload="auto"
                playsInline
                poster={posterUrl}
                onClick={togglePlay}
                onDoubleClick={() => void toggleFullscreen()}
                onLoadStart={() => {
                  setStreamBuffering(true);
                  setIsPlaying(false);
                }}
                onLoadedMetadata={() => {
                  const v = torrVideoRef.current;
                  if (!v) return;
                  if (Number.isFinite(v.duration)) setDuration(v.duration);
                  v.volume = volume;
                  v.muted = muted;
                  v.playbackRate = playbackRate;

                  if (pendingSeekRef.current && pendingSeekRef.current > 2) {
                    const target = pendingSeekRef.current;
                    pendingSeekRef.current = null;
                    resumePendingRef.current = target;
                    lastTorrSecRef.current = target;
                    v.currentTime = target;
                  } else if (!resumedOnceRef.current) {
                    tryApplySavedResume(v);
                  }
                }}
                onWaiting={() => setStreamBuffering(true)}
                onSeeking={() => setStreamBuffering(true)}
                onSeeked={() => {
                  setStreamBuffering(false);
                  resumePendingRef.current = 0;
                  handleTorrentVideoProgress(false, false, true);
                }}
                onLoadedData={() => setStreamBuffering(false)}
                onCanPlay={() => setStreamBuffering(false)}
                onPlay={() => {
                  const v = torrVideoRef.current;
                  if (v) {
                    v.volume = volume;
                    v.muted = muted;
                  }
                  setIsPlaying(true);
                  kickHideTimer();
                }}
                onPause={event => {
                  setIsPlaying(false);
                  setShowControls(true);
                  if (!event.currentTarget.ended) handleTorrentVideoProgress(false, true);
                }}
                onPlaying={() => {
                  setStreamBuffering(false);
                  setIsPlaying(true);
                }}
                onProgress={() => {
                  const v = torrVideoRef.current;
                  if (!v || !v.buffered || v.buffered.length === 0) return;
                  try {
                    setBufferedEnd(v.buffered.end(v.buffered.length - 1));
                  } catch {
                    // ignore
                  }
                }}
                onTimeUpdate={() => {
                  const v = torrVideoRef.current;
                  if (!v) return;
                  setCurrentTime(v.currentTime || 0);
                  if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
                  handleTorrentVideoProgress(false);

                  if (v.currentTime >= 0.8 && !v.muted && v.volume > 0 && selected) {
                    const anyV = v as unknown as {
                      webkitAudioDecodedByteCount?: number;
                      mozHasAudio?: boolean;
                      audioTracks?: { length: number };
                    };
                    const zeroWebkitAudio =
                      typeof anyV.webkitAudioDecodedByteCount === 'number' &&
                      anyV.webkitAudioDecodedByteCount === 0;
                    const noMozAudio = anyV.mozHasAudio === false;
                    const emptyAudioTracks =
                      anyV.audioTracks !== undefined && anyV.audioTracks.length === 0;
                    if (zeroWebkitAudio || noMozAudio || emptyAudioTracks) {
                      triedSilentIdsRef.current.add(selected.id);
                      if (gstCapable && !gstActive && !gstEscalatedRef.current) {
                        gstEscalatedRef.current = true;
                        pendingSeekRef.current = v.currentTime;
                        setAudioUnsupported(false);
                        setGstStage('ready');
                        toast.info('Обнаружен AC3/DTS звук — включаем GStreamer перекодировку…');
                      } else {
                        setAudioUnsupported(true);
                      }
                    } else if (
                      typeof anyV.webkitAudioDecodedByteCount === 'number' &&
                      anyV.webkitAudioDecodedByteCount > 0
                    ) {
                      setAudioUnsupported(false);
                    }
                  }
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  setShowControls(true);
                  resumePendingRef.current = 0;
                  handleTorrentVideoProgress(true, true);
                }}
                onError={() => {
                  if (gstCapable && !gstActive && !gstEscalatedRef.current) {
                    gstEscalatedRef.current = true;
                    setVideoDecodeError(false);
                    setStreamBuffering(true);
                    setGstStage('ready');
                    return;
                  }
                  setStreamBuffering(false);
                  setVideoDecodeError(true);
                }}
                className="w-full h-full bg-black object-contain cursor-pointer"
              />

              {/* Top info gradient */}
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 p-3 sm:p-4 bg-gradient-to-b from-black/80 via-black/35 to-transparent transition-opacity duration-200 ${
                  showControls ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white truncate">
                      {title}
                      {mediaType === 'series' ? ` · ${season || 1}с ${episode || 1}э` : ''}
                    </p>
                    <p className="text-[11px] text-zinc-300 truncate">
                      {selected.quality}
                      {selected.voices?.length ? ` · ${selected.voices.slice(0, 2).join(', ')}` : ''}
                      {selected.size ? ` · ${selected.size}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Live buffering progress overlay */}
              {streamBuffering && renderProgressOverlay('Буферизация торрент-потока…')}

              {/* Skip feedback pill (-10s / +10s) */}
              {skipFeedback && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="rounded-full bg-black/85 border border-white/15 px-4 py-1.5 text-sm font-bold text-white shadow-lg">
                    {skipFeedback}
                  </span>
                </div>
              )}

              {/* Center Play/Pause overlay when paused and not buffering */}
              {!isPlaying && !streamBuffering && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-6">
                  <button
                    type="button"
                    onClick={() => seekBy(-10)}
                    aria-label="Назад 10 секунд"
                    className="pointer-events-auto flex items-center justify-center w-11 h-11 rounded-full bg-black/75 border border-white/20 text-white hover:bg-black/95 hover:scale-105 transition"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label="Воспроизвести"
                    className="pointer-events-auto flex items-center justify-center w-16 h-16 rounded-full bg-white text-black shadow-[0_0_30px_rgba(255,255,255,0.35)] hover:scale-105 transition"
                  >
                    <Play className="w-7 h-7 fill-black ml-0.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(10)}
                    aria-label="Вперёд 10 секунд"
                    className="pointer-events-auto flex items-center justify-center w-11 h-11 rounded-full bg-black/75 border border-white/20 text-white hover:bg-black/95 hover:scale-105 transition"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Bottom custom HUD bar */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 sm:px-4 pt-8 pb-2.5 space-y-2 transition-opacity duration-200 ${
                  showControls || activeMenu !== 'none' ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                {/* Seek bar */}
                <div className="relative flex items-center h-4 group/seek">
                  <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-white/30"
                      style={{ width: `${bufferedPercent}%` }}
                    />
                    <div
                      className="-mt-1.5 h-full bg-[#ff0033]"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={1}
                    value={currentTime}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const v = torrVideoRef.current;
                      if (v) v.currentTime = val;
                      setCurrentTime(val);
                    }}
                    aria-label="Перемотка видео"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>

                {/* Controls row */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white">
                  <div className="flex items-center gap-1.5 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={togglePlay}
                      title={isPlaying ? 'Пауза (Space)' : 'Воспроизвести (Space)'}
                      className="p-1.5 rounded-lg hover:bg-white/15 transition"
                    >
                      {isPlaying ? <Pause className="w-4 h-4 sm:w-5 sm:h-5" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => seekBy(-10)}
                      title="Назад 10 сек (←)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 transition font-semibold"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>10с</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => seekBy(10)}
                      title="Вперёд 10 сек (→)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 transition font-semibold"
                    >
                      <span>10с</span>
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    {/* Volume slider */}
                    <div className="flex items-center gap-1.5 ml-1">
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        title={muted ? 'Включить звук (M)' : 'Выключить звук (M)'}
                        className="p-1.5 rounded-lg hover:bg-white/15 transition"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-4 h-4 text-zinc-400" />
                        ) : volume < 0.5 ? (
                          <Volume1 className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={muted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(Number(e.target.value))}
                        aria-label="Громкость"
                        className="w-16 sm:w-24 accent-white cursor-pointer h-1"
                      />
                      <span className="hidden sm:inline text-[11px] tabular-nums text-zinc-300 w-8">
                        {muted ? '0%' : `${Math.round(volume * 100)}%`}
                      </span>
                    </div>

                    <span className="text-[11px] sm:text-xs tabular-nums text-zinc-300 ml-1">
                      {formatPlaybackTime(currentTime)}
                      {duration > 0 ? ` / ${formatPlaybackTime(duration)}` : ''}
                    </span>
                  </div>

                  {/* Right controls: Audio track + Speed + Quality + PiP + Fullscreen */}
                  <div className="relative flex items-center gap-1.5">
                    {/* GStreamer Audio track selector */}
                    {gstActive && gstAudioTracks.length > 0 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setActiveMenu((m) => (m === 'audio' ? 'none' : 'audio'))}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 text-[11px] font-semibold transition"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>Дорожка {gstAudioTracks.findIndex((a) => a.index === gstAudioIdx) + 1 || 1}</span>
                        </button>
                        {activeMenu === 'audio' && (
                          <div className="absolute right-0 bottom-full mb-2 w-60 max-h-60 overflow-y-auto rounded-xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl p-1.5 shadow-2xl z-30 space-y-1">
                            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              Аудиодорожки (GStreamer → AAC)
                            </p>
                            {gstAudioTracks.map((tr) => (
                              <button
                                key={tr.index}
                                type="button"
                                onClick={() => {
                                  const v = torrVideoRef.current;
                                  if (v && Number.isFinite(v.currentTime) && v.currentTime > 1) {
                                    pendingSeekRef.current = v.currentTime;
                                  }
                                  manualAudio.current = true;
                                  setGstAudioIdx(tr.index);
                                  setActiveMenu('none');
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
                                  gstAudioIdx === tr.index
                                    ? 'bg-white text-black font-bold'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <span className="truncate">
                                  {tr.language ? `[${tr.language.toUpperCase()}] ` : ''}
                                  {tr.title}
                                </span>
                                {tr.codec && (
                                  <span className={`text-[10px] ${gstAudioIdx === tr.index ? 'text-zinc-700' : 'text-zinc-400'}`}>
                                    {tr.codec}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Speed selector */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setActiveMenu((m) => (m === 'speed' ? 'none' : 'speed'))}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold transition"
                      >
                        {playbackRate}x
                      </button>
                      {activeMenu === 'speed' && (
                        <div className="absolute right-0 bottom-full mb-2 w-24 rounded-xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl z-30">
                          {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => {
                                setPlaybackRate(rate);
                                setActiveMenu('none');
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition ${
                                playbackRate === rate
                                  ? 'bg-white text-black font-bold'
                                  : 'text-zinc-200 hover:bg-white/10'
                              }`}
                            >
                              {rate}x
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* In-player Quality picker */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setActiveMenu((m) => (m === 'quality' ? 'none' : 'quality'))}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold transition"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>{selected.quality}</span>
                      </button>
                      {activeMenu === 'quality' && (
                        <div className="absolute right-0 bottom-full mb-2 w-64 max-h-64 overflow-y-auto rounded-xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl p-1.5 shadow-2xl z-30 space-y-1">
                          <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            Выбор качества (с текущего момента)
                          </p>
                          {qualitySwitchOptions.map((opt) => {
                            const isCurrent = selected.id === opt.id || selected.quality === opt.quality;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => switchQualityTorrent(opt)}
                                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
                                  isCurrent
                                    ? 'bg-white text-black font-bold'
                                    : 'text-zinc-200 hover:bg-white/10'
                                }`}
                              >
                                <span>
                                  {opt.quality}
                                  {opt.hdr ? ` ${opt.hdr}` : ''}
                                  {opt.isRussian ? ' · RU' : ''}
                                </span>
                                <span className={`text-[10px] ${isCurrent ? 'text-zinc-700' : 'text-zinc-400'}`}>
                                  {opt.size || `Сиды: ${opt.seeds}`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {document.pictureInPictureEnabled && (
                      <button
                        type="button"
                        onClick={() => void togglePiP()}
                        title="Картинка в картинке"
                        className="p-1.5 rounded-lg hover:bg-white/15 transition"
                      >
                        <PictureInPicture2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      title={isFullscreen ? 'Выйти из полноэкранного режима (F)' : 'Во весь экран (F)'}
                      className="p-1.5 rounded-lg hover:bg-white/15 transition"
                    >
                      {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )
        ) : hasCustomWebtor ? (
          <div ref={webtorMountRef} className="w-full h-full bg-black" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black">
            {posterUrl && (
              <img
                src={posterUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
              />
            )}
            <div className="relative z-10 max-w-lg space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs uppercase tracking-widest text-zinc-400">
                  Выбрана раздача · {selected.quality}
                  {selected.size ? ` · ${selected.size}` : ''}
                  {selected.isRussian ? ' · Русский' : ''}
                </p>
                <p className="text-sm sm:text-base font-semibold text-white line-clamp-2">
                  {selected.title}
                </p>
                <p className="text-xs text-zinc-400">
                  Чтобы смотреть 4K / 1080p торренты прямо внутри сайта, скачайте и запустите TorrServer на ПК (127.0.0.1:8090) — плеер подхватит его автоматически. Либо откройте раздачу в Webtor:
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <a
                  href={TORRSERVER_GST_WIN_URL}
                  download="TorrServer-gst-windows-amd64.exe"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-bold text-black hover:bg-white/90 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Скачать TorrServer-gst</span>
                </a>
                <a
                  href={VLC_WIN64_URL}
                  download="vlc-3.0.24-win64.exe"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Скачать VLC 3.0.24</span>
                </a>
                <button
                  type="button"
                  onClick={() => void checkTorrServer(torrServerUrl)}
                  className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Я запустил — проверить
                </button>
                <a
                  href={cleanTorrServerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Мониторинг TorrServer</span>
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Audio codec unsupported / standard TorrServer warning */}
      {torrServerStatus === 'online' && selected && !videoDecodeError && (audioUnsupported || (!gstCapable && selected.unsupportedAudioLikely)) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <div className="space-y-0.5 min-w-0 flex-1">
            <p className="font-semibold text-amber-300">
              {audioUnsupported
                ? 'В этой раздаче нет звука в браузере (кодек AC3 / DTS)'
                : 'У вас запущен обычный TorrServer (без перекодировки звука AC3/DTS)'}
            </p>
            <p className="text-zinc-300">
              Браузер не декодирует Dolby AC3/DTS из MKV. Чтобы звук работал прямо на сайте в любых торрентах, установите сборку{' '}
              <span className="font-semibold text-white">TorrServer-gst</span>, либо откройте поток в VLC.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={TORRSERVER_GST_WIN_URL}
              download="TorrServer-gst-windows-amd64.exe"
              className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition"
            >
              Скачать TorrServer-gst
            </a>
            <a
              href={VLC_WIN64_URL}
              download="vlc-3.0.24-win64.exe"
              className="rounded-full border border-white/20 bg-black px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10 transition"
            >
              Скачать VLC
            </a>
            <button
              type="button"
              onClick={downloadM3U}
              className="rounded-full border border-white/20 bg-black px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10 transition"
            >
              Запустить через VLC
            </button>
            <button
              type="button"
              onClick={switchToBrowserAudioTorrent}
              className="rounded-full border border-white/20 bg-black px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 transition"
            >
              Подобрать MP4/AAC
            </button>
          </div>
        </div>
      )}

      {/* Selected torrent action strip */}
      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-white truncate">{selected.title}</p>
            <p className="text-zinc-400">
              {selected.quality}
              {selected.hdr ? ` · ${selected.hdr}` : ''}
              {selected.size ? ` · ${selected.size}` : ''}
              {` · Сиды: ${selected.seeds}`}
              {` · ${selected.tracker}`}
              {selected.voices?.length ? ` · ${selected.voices.slice(0, 3).join(', ')}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadM3U}
              disabled={torrServerStatus !== 'online'}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                torrServerStatus === 'online'
                  ? 'bg-white text-black hover:bg-white/90'
                  : 'border border-white/[0.08] bg-[#050507] text-zinc-500 cursor-not-allowed'
              }`}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>
                {torrServerStatus === 'online' ? 'Запустить через VLC' : 'VLC (запустите TorrServer)'}
              </span>
            </button>
            <a
              href={cleanTorrServerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#050507] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.08] transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Мониторинг TorrServer</span>
            </a>
            <a
              href={webtorExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-white/[0.12] bg-[#050507] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.08] transition-colors"
            >
              Webtor
            </a>
            <button
              type="button"
              onClick={copyMagnet}
              className="rounded-full border border-white/[0.12] bg-[#050507] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.08] transition-colors"
            >
              Копировать Magnet
            </button>
            <a
              href={selected.magnet}
              className="rounded-full border border-white/[0.12] bg-[#050507] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.08] transition-colors"
            >
              Открыть Magnet
            </a>
          </div>
        </div>
      )}

      {/* Loading skeleton list */}
      {loading && (
        <div className="rounded-2xl border border-white/[0.08] bg-black p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-400">Загрузка списка раздач…</span>
            <span className="h-2 w-20 rounded-full bg-white/10 animate-pulse" />
          </div>
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-11 w-full rounded-xl border border-white/[0.05] bg-[#07070a] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Torrent release picker + Quality & Voiceover Filters */}
      {!loading && torrents.length > 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-black p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                Доступные раздачи ({filteredTorrents.length} из {torrents.length})
              </span>
              {sourcesUsed.length > 0 && (
                <span className="text-[11px] text-zinc-500">
                  Источники: {sourcesUsed.join(' · ')}
                </span>
              )}
            </div>
            {(qualityFilter !== 'all' || voiceFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setQualityFilter('all');
                  setVoiceFilter('all');
                }}
                className="text-[11px] text-zinc-400 hover:text-white underline transition-colors"
              >
                Сбросить фильтры
              </button>
            )}
          </div>

          {/* Quality filter row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 mr-1">Качество:</span>
            {(
              [
                ['all', `Все (${qualityCounts.all})`],
                ['4k', `4K / 8K (${qualityCounts['4k']})`],
                ['1080p', `1080p (${qualityCounts['1080p']})`],
                ['720p', `720p (${qualityCounts['720p']})`],
                ['sd', `480p / SD (${qualityCounts.sd})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setQualityFilter(key)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  qualityFilter === key
                    ? 'bg-white text-black border-white'
                    : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Voiceover filter row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 mr-1">Озвучка:</span>
            {(
              [
                ['all', 'Любая'],
                ['ru', 'Русская'],
                ['browser_audio', 'Со звуком в браузере'],
                ['dub', 'Дубляж'],
                ['sub', 'Субтитры'],
                ['orig', 'Оригинал'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setVoiceFilter(key)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  voiceFilter === key
                    ? 'bg-white text-black border-white'
                    : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                }`}
              >
                {label}
              </button>
            ))}
            {availableVoices.map((v) => (
              <button
                key={v.name}
                type="button"
                onClick={() => setVoiceFilter(v.name)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  voiceFilter === v.name
                    ? 'bg-emerald-400 text-black border-emerald-400'
                    : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                }`}
              >
                {v.name} ({v.count})
              </button>
            ))}
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {filteredTorrents.slice(0, 60).map((t) => {
              const isSelected = selected?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelected(t)}
                  className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-colors ${
                    isSelected
                      ? 'border-white bg-white/10 text-white'
                      : 'border-white/[0.06] bg-[#050507] text-zinc-300 hover:bg-[#0d0d12]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate max-w-full sm:max-w-[58%]">
                      {t.title}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] shrink-0">
                      <span className="rounded bg-white/10 px-2 py-0.5 font-bold text-white">
                        {t.quality}
                      </span>
                      {t.hdr && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-300">
                          {t.hdr}
                        </span>
                      )}
                      {t.isRussian && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
                          RU
                        </span>
                      )}
                      {(t.voices || [])
                        .filter((v) => v !== 'Субтитры')
                        .slice(0, 2)
                        .map((v) => (
                          <span
                            key={v}
                            className="rounded bg-white/[0.07] px-2 py-0.5 text-zinc-200"
                          >
                            {v}
                          </span>
                        ))}
                      {t.unsupportedAudioLikely && (
                        <span
                          title="В этой MKV/Remux раздаче вероятна дорожка AC3/DTS — для звука может понадобиться VLC (.m3u)"
                          className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                        >
                          AC3/DTS
                        </span>
                      )}
                      {t.size && <span className="text-zinc-400">{t.size}</span>}
                      <span className="text-zinc-400">Сиды: {t.seeds}</span>
                      <span className="text-zinc-500">{t.tracker}</span>
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredTorrents.length === 0 && (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Нет раздач по выбранным фильтрам качества и озвучки.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
