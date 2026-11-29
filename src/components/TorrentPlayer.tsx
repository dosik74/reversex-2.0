import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { fetchTorrentsForMedia, type TorrentOption } from '@/services/torrentService';

interface TorrentPlayerProps {
  mediaType: 'movie' | 'series';
  tmdbId: number;
  title: string;
  season?: number;
  episode?: number;
  posterUrl?: string;
}

declare global {
  interface Window {
    webtor?: Array<Record<string, unknown>>;
  }
}

const WEBTOR_SDK_URL = 'https://cdn.jsdelivr.net/npm/@webtor/embed-sdk-js/dist/index.min.js';
const TORRSERVER_KEY = 'rx-torrserver-url';
const CUSTOM_WEBTOR_KEY = 'rx-custom-webtor-url';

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

export default function TorrentPlayer({
  mediaType,
  tmdbId,
  title,
  season,
  episode,
  posterUrl,
}: TorrentPlayerProps) {
  const [torrents, setTorrents] = useState<TorrentOption[]>([]);
  const [imdbId, setImdbId] = useState<string | null>(null);
  const [selected, setSelected] = useState<TorrentOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'ru' | '4k' | '1080p' | '720p'>('all');

  const [torrServerUrl, setTorrServerUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(TORRSERVER_KEY) || 'http://127.0.0.1:8090';
    } catch {
      return 'http://127.0.0.1:8090';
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
  const [showSettings, setShowSettings] = useState(false);

  const webtorMountRef = useRef<HTMLDivElement | null>(null);
  const notifiedNoRuRef = useRef('');

  // Check if local/configured TorrServer is reachable
  useEffect(() => {
    const base = torrServerUrl.trim().replace(/\/+$/, '');
    if (!base) {
      setTorrServerStatus('offline');
      return;
    }
    let cancelled = false;
    setTorrServerStatus('checking');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);

    fetch(`${base}/echo`, { signal: controller.signal })
      .then((res) => {
        if (!cancelled) setTorrServerStatus(res.ok ? 'online' : 'offline');
      })
      .catch(() => {
        if (!cancelled) setTorrServerStatus('offline');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [torrServerUrl]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setTorrents([]);
    setSelected(null);

    fetchTorrentsForMedia({
      mediaType,
      tmdbId,
      title,
      season,
      episode,
    })
      .then((res) => {
        if (cancelled) return;
        setTorrents(res.torrents);
        setImdbId(res.imdbId);

        const best1080Ru = res.torrents.find((t) => t.isRussian && t.qualityRank === 1080 && t.seeds >= 2);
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
  }, [mediaType, tmdbId, title, season, episode]);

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

  const filteredTorrents = useMemo(() => {
    return torrents.filter((t) => {
      if (filter === 'ru') return t.isRussian;
      if (filter === '4k') return t.qualityRank >= 2160;
      if (filter === '1080p') return t.qualityRank === 1080;
      if (filter === '720p') return t.qualityRank === 720;
      return true;
    });
  }, [torrents, filter]);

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
                Русские раздачи найдены
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-medium text-amber-300">
                Русской озвучки в торрентах нет
              </span>
            )
          )}
          <span className="inline-flex items-center rounded-full bg-white/[0.04] border border-white/[0.08] px-3 py-1 text-xs text-zinc-400">
            TorrServer: {torrServerStatus === 'online' ? 'подключён' : torrServerStatus === 'checking' ? 'проверка…' : 'не запущен'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          className="px-3 py-1 rounded-full text-xs font-semibold border border-white/[0.1] bg-[#050507] text-zinc-300 hover:bg-white/[0.08] transition-colors"
        >
          Настройки сервера
        </button>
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
            Если у вас запущен локальный TorrServer (порт 8090) или свой сервер Webtor, видео воспроизведётся прямо внутри этой страницы в полном качестве (4K / 1080p, все русские дорожки). Иначе откройте выбранную раздачу в Webtor в новой вкладке.
          </p>
        </div>
      )}

      {/* Player / Launch Card */}
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)]">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-zinc-300">
            Ищем торренты в хорошем качестве…
          </div>
        ) : !selected ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-zinc-400 p-6 text-center">
            Подходящие торрент-раздачи для этого тайтла не найдены.
          </div>
        ) : torrServerStatus === 'online' ? (
          <video
            key={torrServerStreamUrl}
            src={torrServerStreamUrl}
            controls
            playsInline
            poster={posterUrl}
            className="w-full h-full bg-black"
          />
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
                  Выбрана раздача · {selected.quality}{selected.size ? ` · ${selected.size}` : ''}{selected.isRussian ? ' · Русский' : ''}
                </p>
                <p className="text-sm sm:text-base font-semibold text-white line-clamp-2">
                  {selected.title}
                </p>
                <p className="text-xs text-zinc-400">
                  Внешнее встраивание Webtor ограничено самим сервисом, а локальный TorrServer не обнаружен. Запустите просмотр онлайн в Webtor (в новой вкладке) или через ваш торрент-плеер:
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <a
                  href={webtorExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-bold text-black hover:bg-white/90 transition"
                >
                  Смотреть онлайн в Webtor
                </a>
                <a
                  href={selected.magnet}
                  className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Открыть Magnet
                </a>
                <button
                  type="button"
                  onClick={copyMagnet}
                  className="rounded-full border border-white/20 bg-black/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Копировать Magnet
                </button>
              </div>
              <p className="text-[11px] text-zinc-500">
                Для просмотра прямо внутри страницы без перехода в Webtor запустите{' '}
                <a
                  href="https://github.com/YouROK/TorrServer/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-zinc-400 hover:text-white"
                >
                  TorrServer
                </a>{' '}
                на порту 8090 и обновите страницу.
              </p>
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
              {selected.size ? ` · ${selected.size}` : ''}
              {` · Сиды: ${selected.seeds}`}
              {` · ${selected.tracker}`}
              {selected.isRussian ? ' · Русский' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={webtorExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition-colors"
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

      {/* Torrent release picker */}
      {torrents.length > 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-black p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-300">
              Доступные раздачи ({filteredTorrents.length})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Все'],
                  ['ru', 'Русские'],
                  ['4k', '4K'],
                  ['1080p', '1080p'],
                  ['720p', '720p'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    filter === key
                      ? 'bg-white text-black border-white'
                      : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
            {filteredTorrents.slice(0, 40).map((t) => {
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
                    <span className="text-xs font-semibold text-white truncate max-w-full sm:max-w-[70%]">
                      {t.title}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                      <span className="rounded bg-white/10 px-2 py-0.5 font-bold text-white">
                        {t.quality}
                      </span>
                      {t.isRussian && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
                          RU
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
                Нет раздач по выбранному фильтру.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
