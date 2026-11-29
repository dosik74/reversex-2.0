import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { fetchTorrentsForMedia, type TorrentOption } from '@/services/torrentService';

interface TorrentPlayerProps {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: string;
  isAnimeHint?: boolean;
  season?: number;
  episode?: number;
  posterUrl?: string;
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
const DEFAULT_TORRSERVER_URL =
  (import.meta.env.VITE_TORRSERVER_URL as string | undefined) || 'http://127.0.0.1:8090';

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
  return (t.voices || []).some((v) => v === vf);
}

export default function TorrentPlayer({
  mediaType,
  tmdbId,
  title,
  originalTitle,
  year,
  isAnimeHint,
  season,
  episode,
  posterUrl,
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
  const [streamBuffering, setStreamBuffering] = useState(false);
  const [videoDecodeError, setVideoDecodeError] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const webtorMountRef = useRef<HTMLDivElement | null>(null);
  const torrVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastTorrSecRef = useRef(-1);
  const notifiedNoRuRef = useRef('');
  const { recordProgress } = usePlaybackProgress();

  const handleTorrentVideoProgress = (finished = false) => {
    const v = torrVideoRef.current;
    if (!v) return;
    const sec = Math.floor(v.currentTime || 0);
    if (!finished && Math.abs(sec - lastTorrSecRef.current) < 4) return;
    lastTorrSecRef.current = sec;
    recordProgress({
      kind: mediaType,
      tmdbId,
      title,
      season: mediaType === 'series' ? season : 0,
      episode: mediaType === 'series' ? episode : 0,
      seconds: sec,
      duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : undefined,
      finished,
    });
  };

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
    } catch {
      setTorrServerStatus('offline');
    }
  }, []);

  useEffect(() => {
    void checkTorrServer(torrServerUrl);
  }, [torrServerUrl, checkTorrServer]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setTorrents([]);
    setSourcesUsed([]);
    setSelected(null);
    setVideoDecodeError(false);
    setQualityFilter('all');
    setVoiceFilter('all');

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

        const best1080Ru = res.torrents.find(
          (t) => t.isRussian && t.qualityRank === 1080 && t.seeds >= 2
        );
        const bestAny = best1080Ru || res.torrents[0] || null;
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
    if (torrServerStatus === 'online' && selected) {
      setStreamBuffering(true);
    } else {
      setStreamBuffering(false);
    }
  }, [selected?.id, torrServerUrl, torrServerStatus, selected]);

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
    return `${base}/stream/${fileName}?link=${encodeURIComponent(selected.magnet)}&index=${selected.fileIdx + 1}&play`;
  }, [selected, torrServerUrl]);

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
    const content = `#EXTM3U\n#EXTINF:-1,${selected.title}\n${torrServerStreamUrl}\n`;
    const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(selected.title || 'stream').replace(/[^\p{L}\p{N}_-]+/gu, '_')}.m3u`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasCustomWebtor = Boolean(customWebtorUrl.trim());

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
              ? 'подключён'
              : torrServerStatus === 'checking'
              ? 'проверка…'
              : 'не запущен'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {torrServerStatus !== 'online' && (
            <button
              type="button"
              onClick={() => void checkTorrServer(torrServerUrl)}
              className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.1] bg-[#050507] text-zinc-200 hover:bg-white/[0.08] transition-colors"
            >
              Проверить
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.1] bg-[#050507] text-zinc-300 hover:bg-white/[0.08] transition-colors"
          >
            Настройки сервера
          </button>
        </div>
      </div>

      {showSettings && (
        <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-black p-4 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-zinc-400 sm:w-44 shrink-0">Адрес TorrServer:</span>
            <input
              type="url"
              value={torrServerUrl}
              onChange={(e) => saveTorrServerUrl(e.target.value)}
              placeholder="http://127.0.0.1:8090"
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#050507] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-white/40"
            />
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
          <p className="text-[11px] text-zinc-500">
            Скачайте и запустите TorrServer на ПК (порт 8090) — сайт автоматически подключится к нему и запустит 4K / 1080p поток прямо здесь. Для MKV с несколькими русскими дорожками можно открыть поток в VLC/PotPlayer через кнопку .m3u.
          </p>
        </div>
      )}

      {/* Player / Loading / Launch Card */}
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)]">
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
          videoDecodeError ? (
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
            <div className="relative w-full h-full bg-black">
              <video
                key={torrServerStreamUrl}
                ref={torrVideoRef}
                src={torrServerStreamUrl}
                controls
                autoPlay
                preload="auto"
                playsInline
                poster={posterUrl}
                onLoadStart={() => setStreamBuffering(true)}
                onWaiting={() => setStreamBuffering(true)}
                onSeeking={() => setStreamBuffering(true)}
                onLoadedData={() => setStreamBuffering(false)}
                onCanPlay={() => setStreamBuffering(false)}
                onPlaying={() => setStreamBuffering(false)}
                onTimeUpdate={() => handleTorrentVideoProgress(false)}
                onPause={() => handleTorrentVideoProgress(false)}
                onEnded={() => handleTorrentVideoProgress(true)}
                onError={() => {
                  setStreamBuffering(false);
                  setVideoDecodeError(true);
                }}
                className="w-full h-full bg-black"
              />
              {streamBuffering && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm px-4 text-center">
                  <div className="relative h-12 w-12 mb-3 flex items-center justify-center">
                    <span className="absolute inset-0 rounded-full border-2 border-white/15" />
                    <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-white animate-spin" />
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    Буферизация торрент-потока…
                  </p>
                  <p className="mt-1 text-xs text-zinc-300 max-w-md truncate">
                    {selected.quality}
                    {selected.voices?.length ? ` · ${selected.voices.slice(0, 2).join(', ')}` : ''}
                    {` · Сиды: ${selected.seeds}`}
                  </p>
                </div>
              )}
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
                  href="https://github.com/YouROK/TorrServer/releases/latest"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-bold text-black hover:bg-white/90 transition"
                >
                  Скачать TorrServer для ПК
                </a>
                <button
                  type="button"
                  onClick={() => void checkTorrServer(torrServerUrl)}
                  className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Я запустил — проверить
                </button>
                <a
                  href={webtorExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Смотреть в Webtor
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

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
            {torrServerStatus === 'online' && (
              <button
                type="button"
                onClick={downloadM3U}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition-colors"
              >
                Открыть в VLC (.m3u)
              </button>
            )}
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
