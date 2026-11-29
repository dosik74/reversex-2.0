import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { History, Play } from 'lucide-react';
import { toast } from 'sonner';
import supabase from '@/lib/supabase';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export type WatchTitle = { kind: 'movie' | 'tv'; id: number; title: string };
type Playback = WatchTitle & { url: string; seconds: number; season: number; episode: number };
type HistoryEntry = {
  kind: WatchTitle['kind'];
  tmdb_id: number;
  title: string;
  season: number;
  episode: number;
  seconds: number;
  finished: boolean;
};

const VIDRIFT_ORIGIN = 'https://embed.vidrift.net';
type Track = { label: string; value: string; state?: string };

function russianTrack(tracks?: Track[]) {
  return (
    Array.isArray(tracks) &&
    tracks.find((track) =>
      /(?:^|[^\p{L}])(?:russian|rus|ru|рус(?:ский|ская|ское)?)(?:$|[^\p{L}])/iu.test(track?.label)
    )
  );
}

function parseQualityHeight(label: string): number {
  const m = /(\d{3,4})p/i.exec(label);
  if (m) return Number(m[1]);
  if (/4k|uhd/i.test(label)) return 2160;
  return 0;
}

export function useCanWatchPremium() {
  const [state, setState] = useState<{ owner: string; checked: boolean }>({
    owner: '',
    checked: false,
  });

  useEffect(() => {
    let version = 0;
    let uid = '';
    const updateIfChanged = (nextOwner: string, nextChecked: boolean) => {
      setState((prev) =>
        prev.owner === nextOwner && prev.checked === nextChecked
          ? prev
          : { owner: nextOwner, checked: nextChecked }
      );
    };
    const check = async () => {
      const current = ++version;
      try {
        const [{ data: premiumOk }, { data: adminOk }] = await Promise.all([
          supabase.rpc('can_watch_premium'),
          supabase.rpc('can_manage_accounts'),
        ]);
        if (version === current) {
          updateIfChanged(premiumOk === true || adminOk === true ? uid : '', true);
        }
      } catch {
        if (version === current) updateIfChanged('', true);
      }
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id || '';
      if (next !== uid) {
        uid = next;
        ++version;
        if (!uid) {
          updateIfChanged('', true);
          return;
        }
        updateIfChanged('', false);
        setTimeout(() => {
          if (uid === next) void check();
        }, 0);
      }
    });
    return () => {
      uid = '';
      ++version;
      subscription.unsubscribe();
    };
  }, []);

  return state;
}

export default function PremiumWatch(props: WatchTitle) {
  const { owner, checked } = useCanWatchPremium();

  if (checked && !owner) {
    const to = props.kind === 'movie' ? `/watch/movie/${props.id}` : `/watch/series/${props.id}`;
    return (
      <Link
        to={to}
        className="inline-flex items-center gap-2.5 h-12 px-6 rounded-full bg-white text-black font-bold text-sm sm:text-base shadow-[0_8px_28px_rgba(255,255,255,0.22)] hover:bg-white/90 hover:scale-[1.03] active:scale-95 transition-all whitespace-nowrap"
      >
        <Play className="w-4 h-4 fill-black" />
        <span>Смотреть</span>
      </Link>
    );
  }

  return owner ? <ViewerActions key={[owner, props.kind, props.id].join('/')} {...props} owner={owner} /> : null;
}

function ViewerActions({ owner, ...title }: WatchTitle & { owner: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);

  async function showHistory(offset = 0) {
    const current = ++generation.current;
    setOpen(true);
    setLoading(true);
    setNotice('');
    if (!offset) {
      setHistory([]);
      setHasMore(false);
    }
    const { data, error } = await supabase
      .from('playback_history')
      .select('kind,tmdb_id,title,season,episode,seconds,finished')
      .eq('user_id', owner)
      .order('updated_at', { ascending: false })
      .order('kind')
      .order('tmdb_id')
      .order('season')
      .order('episode')
      .range(offset, offset + 50);
    if (current !== generation.current) return;
    setLoading(false);
    if (error) setNotice('Не удалось загрузить историю.');
    else {
      const page = data ?? [];
      setHistory((previous) => [...(offset ? previous ?? [] : []), ...page.slice(0, 50)]);
      setHasMore(page.length > 50);
    }
  }

  useEffect(() => () => { ++generation.current; }, []);

  const watchTo = title.kind === 'movie' ? `/watch/movie/${title.id}` : `/watch/series/${title.id}`;

  return (
    <>
      <Button asChild className="rounded-full bg-white text-black hover:bg-white/90 font-bold px-5">
        <Link to={watchTo}>
          <Play size={16} className="fill-black" />
          Смотреть
        </Link>
      </Button>
      <Button variant="outline" className="rounded-full" onClick={() => void showHistory()}>
        <History size={16} />
        История просмотра
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          ++generation.current;
          setOpen(value);
          if (!value) setHistory(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85dvh] overflow-y-auto">
          <DialogTitle className="pr-6">История просмотра</DialogTitle>
          <DialogDescription className="sr-only">Премиум-просмотр ReverseX</DialogDescription>
          {loading && <p role="status">Загрузка…</p>}
          {notice && <p role="status">{notice}</p>}
          {history && !loading && !notice && history.length === 0 && <p>История просмотра пуста.</p>}
          <div className="grid gap-2">
            {history?.map((item) => (
              <button
                key={[item.kind, item.tmdb_id, item.season, item.episode].join('/')}
                className="text-left rounded-lg border p-3 hover:bg-muted transition-colors"
                onClick={() => {
                  setOpen(false);
                  const dest =
                    item.kind === 'movie'
                      ? `/watch/movie/${item.tmdb_id}`
                      : `/watch/series/${item.tmdb_id}/${item.season}/${item.episode}`;
                  navigate(dest);
                }}
              >
                <strong>{item.title}</strong>
                {item.kind === 'tv' && ` · Сезон ${item.season}, серия ${item.episode}`}
                <span className="block text-sm text-muted-foreground">
                  {item.finished
                    ? 'Просмотрено'
                    : `Остановка на ${Math.floor(item.seconds / 60)}:${String(item.seconds % 60).padStart(2, '0')}`}
                </span>
              </button>
            ))}
          </div>
          {history && hasMore && (
            <Button variant="outline" disabled={loading} onClick={() => void showHistory(history.length)}>
              Показать ещё
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

interface PremiumPlayerFrameProps extends WatchTitle {
  owner: string;
  season?: number;
  episode?: number;
  runtimeSeconds?: number;
  onEpisodeChange?: (season: number, episode: number) => void;
  onUnavailable?: () => void;
  onOpenTorrents?: () => void;
  onOpenRussianPlayers?: () => void;
}

export function PremiumPlayerFrame({
  owner,
  kind,
  id,
  title,
  season,
  episode,
  runtimeSeconds,
  onEpisodeChange,
  onUnavailable,
  onOpenTorrents,
  onOpenRussianPlayers,
}: PremiumPlayerFrameProps) {
  const { recordProgress } = usePlaybackProgress();
  const [player, setPlayer] = useState<Playback | null>(null);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [russianStatus, setRussianStatus] = useState<'checking' | 'found' | 'missing'>('checking');
  const [russianLabel, setRussianLabel] = useState('');
  const [servers, setServers] = useState<Track[]>([]);
  const [activeServer, setActiveServer] = useState('');
  const [maxQualityLabel, setMaxQualityLabel] = useState('');
  const [onlyLowQuality, setOnlyLowQuality] = useState(false);

  const generation = useRef(0);
  const pendingSave = useRef(Promise.resolve());
  const frame = useRef<HTMLIFrameElement>(null);
  const missingNotifiedRef = useRef('');
  const didInitialResumeRef = useRef(false);
  const setupDoneRef = useRef(false);

  const onEpisodeChangeRef = useRef(onEpisodeChange);
  onEpisodeChangeRef.current = onEpisodeChange;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const recordProgressRef = useRef(recordProgress);
  recordProgressRef.current = recordProgress;
  const runtimeSecondsRef = useRef(runtimeSeconds);
  runtimeSecondsRef.current = runtimeSeconds;

  const start = useCallback(
    async (s?: number, e?: number) => {
      const current = ++generation.current;
      didInitialResumeRef.current = false;
      setupDoneRef.current = false;
      setLoading(true);
      setNotice('');
      setPlayer(null);
      setRussianStatus('checking');
      setRussianLabel('');
      setServers([]);
      setActiveServer('');
      setMaxQualityLabel('');
      setOnlyLowQuality(false);
      await pendingSave.current;
      const { data, error } = await supabase.rpc('start_premium_playback', {
        p_kind: kind,
        p_id: id,
        p_season: s ?? null,
        p_episode: e ?? null,
      });
      if (current !== generation.current) return;
      setLoading(false);
      if (error || !data || new URL(data.url).origin !== VIDRIFT_ORIGIN) {
        setNotice('Не удалось открыть плеер. Переключаемся на резервный источник.');
        onUnavailableRef.current?.();
        return;
      }
      setPlayer({ kind, id, title, ...data });
    },
    [kind, id, title]
  );

  useEffect(() => {
    void start(season, episode);
  }, [start, season, episode]);

  useEffect(() => {
    if (!player) return;
    let lastSeconds = player.seconds;
    let ended = false;
    let isPaused = false;
    let qualitySource = '';
    let receivedState = false;
    let probeTimer: number | undefined;
    let languageCommand: { field: string; value: string } | undefined;
    let needsPlayerClick = false;
    let didRetryAfterPause = false;

    const triedServers = new Set<string>();
    const serverStats = new Map<string, { maxHeight: number; hasRussian: boolean }>();

    const markRussianMissing = () => {
      setRussianStatus('missing');
      const key = `${player.kind}-${player.id}-${player.season}-${player.episode}`;
      if (missingNotifiedRef.current !== key) {
        missingNotifiedRef.current = key;
        toast.warning('Русская озвучка не найдена', {
          description: 'В этом плеере нет русской звуковой дорожки. Можно переключиться на «Торренты (4K / 1080p)».',
          duration: 5000,
        });
      }
    };

    const setOption = (field: string, value: string) => {
      languageCommand = { field, value };
      frame.current?.contentWindow?.postMessage({ type: 'vidrift:set', [field]: value }, VIDRIFT_ORIGIN);
    };

    const retryLanguage = () => {
      if (isPaused || didRetryAfterPause || !needsPlayerClick || !languageCommand) return;
      needsPlayerClick = false;
      didRetryAfterPause = true;
      setOption(languageCommand.field, languageCommand.value);
    };

    const pickBestRecordedServer = (currentServer: string) => {
      const entries = Array.from(serverStats.entries());
      if (entries.length === 0) return null;
      entries.sort(([, a], [, b]) => {
        const aGood = a.hasRussian && a.maxHeight >= 720 ? 1 : 0;
        const bGood = b.hasRussian && b.maxHeight >= 720 ? 1 : 0;
        if (aGood !== bGood) return bGood - aGood;
        const aHd = a.maxHeight >= 720 ? 1 : 0;
        const bHd = b.maxHeight >= 720 ? 1 : 0;
        if (aHd !== bHd) return bHd - aHd;
        if (a.maxHeight !== b.maxHeight) return b.maxHeight - a.maxHeight;
        return Number(b.hasRussian) - Number(a.hasRussian);
      });
      const [bestServer, bestStat] = entries[0];
      return { server: bestServer, ...bestStat, isCurrent: bestServer === currentServer };
    };

    const retryTimer = window.setInterval(() => {
      if (!receivedState) {
        frame.current?.contentWindow?.postMessage({ type: 'vidrift:get-state' }, VIDRIFT_ORIGIN);
      } else {
        window.clearInterval(retryTimer);
      }
    }, 1500);

    const receive = (event: MessageEvent) => {
      const msg = event.data;
      if (event.origin !== VIDRIFT_ORIGIN || event.source !== frame.current?.contentWindow || !msg) return;

      if (msg.type === 'vidrift:paused') {
        isPaused = true;
        needsPlayerClick = false;
      }
      if (msg.type === 'vidrift:unpaused') {
        isPaused = false;
        retryLanguage();
      }
      if (
        msg.type === 'vidrift:command-error' &&
        msg.reason === 'click-required' &&
        languageCommand &&
        (!msg.field || msg.field === languageCommand.field)
      ) {
        needsPlayerClick = !isPaused;
      }

      if (Number(msg.tmdbId) !== player.id) return;
      const msgSeason = player.kind === 'tv' ? Number(msg.season) : 0;
      const msgEpisode = player.kind === 'tv' ? Number(msg.episode) : 0;
      if (
        msg.type === 'vidrift:episode' &&
        player.kind === 'tv' &&
        Number.isInteger(msgSeason) &&
        msgSeason >= 0 &&
        Number.isInteger(msgEpisode) &&
        msgEpisode > 0 &&
        (msgSeason !== player.season || msgEpisode !== player.episode)
      ) {
        if (onEpisodeChangeRef.current) {
          onEpisodeChangeRef.current(msgSeason, msgEpisode);
        } else {
          void start(msgSeason, msgEpisode);
        }
        return;
      }
      if (msgSeason !== player.season || msgEpisode !== player.episode) return;

      if (msg.type === 'vidrift:state') {
        receivedState = true;
        window.clearInterval(retryTimer);
        if (Array.isArray(msg.servers)) setServers(msg.servers);
        if (typeof msg.server === 'string') setActiveServer(msg.server);
      }

      if (msg.type === 'vidrift:state' && languageCommand && msg[languageCommand.field] === languageCommand.value) {
        needsPlayerClick = false;
        languageCommand = undefined;
      }

      if (msg.type === 'vidrift:state') {
        const availableQualities = Array.isArray(msg.qualities)
          ? msg.qualities
              .map((q: { label: string; value: string }) => ({
                label: q.label,
                height: parseQualityHeight(q.label),
                value: q.value,
              }))
              .sort((a: { height: number }, b: { height: number }) => b.height - a.height)
          : [];
        const bestQ = availableQualities[0];
        const maxHeight = bestQ?.height || 0;
        if (bestQ?.label) {
          setMaxQualityLabel(bestQ.height >= 2160 ? '4K' : bestQ.height > 0 ? `${bestQ.height}p` : bestQ.label);
        }
        setOnlyLowQuality(maxHeight > 0 && maxHeight <= 480);

        // Select highest available resolution >= 720p immediately (don't stay on Auto/360p)
        if (bestQ && bestQ.height >= 720 && !isPaused) {
          const key = [msg.server, msg.source, bestQ.value, bestQ.height].join('/');
          if (qualitySource !== key) {
            qualitySource = key;
            frame.current?.contentWindow?.postMessage({ type: 'vidrift:set', quality: bestQ.value }, VIDRIFT_ORIGIN);
          }
        }

        const audio = russianTrack(msg.audios);
        const source = russianTrack(msg.sources);
        const hasRussian = Boolean(audio || source);

        if (typeof msg.server === 'string' && msg.server) {
          triedServers.add(msg.server);
          serverStats.set(msg.server, { maxHeight, hasRussian });
        }

        if (hasRussian) {
          setRussianStatus('found');
          setRussianLabel((audio || source)?.label || 'Русский');
        }

        // Initial setup: automatically escape 360p-only servers & prefer Russian + HD quickly
        if (!setupDoneRef.current && !isPaused && typeof msg.server === 'string') {
          const allServers = Array.isArray(msg.servers) ? (msg.servers as Track[]) : [];
          const orionServer = allServers.find((s) => /orion/i.test(s.label));
          const orionAlreadyChecked = orionServer ? triedServers.has(orionServer.value) : true;

          if (hasRussian && maxHeight >= 720) {
            setupDoneRef.current = true;
            window.clearTimeout(probeTimer);
            const field = audio ? 'audio' : 'source';
            const track = audio || source;
            if (track && msg[field] !== track.value) setOption(field, track.value);
          } else if (orionAlreadyChecked && maxHeight >= 1080) {
            // Already checked Orion for Russian, and current server has 1080p/4K -> lock immediately
            setupDoneRef.current = true;
            window.clearTimeout(probeTimer);
            if (!hasRussian) markRussianMissing();
          } else {
            const untried = allServers.filter(
              (s) => s.state !== 'failed' && !triedServers.has(s.value)
            );
            // Probe Orion first if untried (for Russian), otherwise try HD servers (Vela/Titan/Atlas/Lyra)
            const nextServer =
              untried.find((s) => /orion/i.test(s.label)) || untried[0];

            if (nextServer && triedServers.size < 4) {
              window.clearTimeout(probeTimer);
              triedServers.add(nextServer.value);
              frame.current?.contentWindow?.postMessage(
                { type: 'vidrift:set', server: nextServer.value },
                VIDRIFT_ORIGIN
              );
              probeTimer = window.setTimeout(() => {
                if (setupDoneRef.current) return;
                setupDoneRef.current = true;
                const best = pickBestRecordedServer(msg.server);
                if (best && !best.isCurrent && !isPaused) {
                  frame.current?.contentWindow?.postMessage(
                    { type: 'vidrift:set', server: best.server },
                    VIDRIFT_ORIGIN
                  );
                }
                if (!best?.hasRussian) markRussianMissing();
              }, 4000);
            } else {
              setupDoneRef.current = true;
              window.clearTimeout(probeTimer);
              const best = pickBestRecordedServer(msg.server);
              if (best && !best.isCurrent && !isPaused) {
                frame.current?.contentWindow?.postMessage(
                  { type: 'vidrift:set', server: best.server },
                  VIDRIFT_ORIGIN
                );
              }
              if (hasRussian) {
                const field = audio ? 'audio' : 'source';
                const track = audio || source;
                if (track && msg[field] !== track.value) setOption(field, track.value);
              } else if (!best?.hasRussian) {
                markRussianMissing();
              }
            }
          }
        }
      }

      if (msg.type === 'vidrift:wont-play') {
        setNotice('У текущего сервера нет источника для этого видео — попробуйте другой сервер или «Торренты».');
        return;
      }

      if (!['vidrift:progress', 'vidrift:paused', 'vidrift:ended'].includes(msg.type)) return;
      if (msg.type === 'vidrift:progress') isPaused = false;
      const finished = msg.type === 'vidrift:ended';
      const seconds = finished ? lastSeconds : Math.floor(Number(msg.currentTime));
      if (!Number.isSafeInteger(seconds) || seconds < 0 || (!finished && seconds === 0 && lastSeconds > 0)) return;
      if (ended && msg.type === 'vidrift:paused') return;
      if (!finished && seconds === lastSeconds) return;
      ended = finished;
      lastSeconds = seconds;
      const msgDuration = Number(msg.duration);
      recordProgressRef.current({
        kind: player.kind,
        tmdbId: player.id,
        title: player.title,
        season: msgSeason,
        episode: msgEpisode,
        seconds,
        duration: Number.isFinite(msgDuration) && msgDuration > 0 ? msgDuration : runtimeSecondsRef.current,
        finished,
      });
      const revision = generation.current;
      pendingSave.current = pendingSave.current
        .then(async () => {
          const { data } = await supabase.auth.getSession();
          if (data.session?.user.id !== owner) return;
          const { error } = await supabase.rpc('save_premium_progress', {
            p_kind: player.kind,
            p_id: player.id,
            p_title: player.title,
            p_season: msgSeason,
            p_episode: msgEpisode,
            p_seconds: seconds,
            p_finished: finished,
          });
          if (error) throw error;
        })
        .catch(() => {
          if (generation.current === revision) setNotice('Не удалось сохранить позицию просмотра.');
        });
    };

    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(probeTimer);
      window.clearInterval(retryTimer);
      window.removeEventListener('message', receive);
    };
  }, [owner, player, start]);

  useEffect(() => () => { ++generation.current; }, []);

  const handleManualServerClick = (serverValue: string) => {
    setupDoneRef.current = true;
    setRussianStatus('checking');
    frame.current?.contentWindow?.postMessage(
      { type: 'vidrift:set', server: serverValue },
      VIDRIFT_ORIGIN
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-black px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-white/[0.06] px-3 py-1 text-xs font-semibold text-zinc-200">
            Язык по умолчанию: Русский
          </span>
          {russianStatus === 'found' && (
            <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-medium text-emerald-300">
              {russianLabel || 'Русский'}
            </span>
          )}
          {russianStatus === 'missing' && (
            <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-xs font-medium text-amber-300">
              Русской озвучки нет
            </span>
          )}
          {maxQualityLabel && (
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold border ${
                onlyLowQuality
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : 'bg-white/[0.06] border-white/[0.08] text-zinc-200'
              }`}
            >
              Макс. качество: {maxQualityLabel}
            </span>
          )}
        </div>

        {servers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-zinc-500 mr-1">Сервер:</span>
            {servers
              .filter((s) => s.state !== 'failed')
              .map((srv) => (
                <button
                  key={srv.value}
                  type="button"
                  onClick={() => handleManualServerClick(srv.value)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    activeServer === srv.value
                      ? 'bg-white text-black border-white'
                      : 'bg-[#050507] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                  }`}
                >
                  {srv.label}
                </button>
              ))}
          </div>
        )}
      </div>

      {onlyLowQuality && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-black px-4 py-3 text-sm text-amber-100"
        >
          <div>
            <p className="font-semibold text-amber-300">Доступно только низкое качество ({maxQualityLabel})</p>
            <p className="text-xs sm:text-sm text-amber-100/85 mt-0.5">
              Попробуйте другой сервер выше или переключитесь на источник «Торренты (4K / 1080p)» для высокого качества.
            </p>
          </div>
          {onOpenTorrents && (
            <button
              type="button"
              onClick={onOpenTorrents}
              className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition"
            >
              Открыть торренты
            </button>
          )}
        </div>
      )}

      {russianStatus === 'missing' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-black px-4 py-3 text-sm text-amber-100"
        >
          <div>
            <p className="font-semibold text-amber-300">Русская озвучка не найдена</p>
            <p className="text-xs sm:text-sm text-amber-100/85 mt-0.5">
              Для этого видео нет русской звуковой дорожки. Воспроизведение идёт на языке оригинала (можно выбрать русские субтитры или открыть торренты с русской озвучкой).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenRussianPlayers && (
              <button
                type="button"
                onClick={onOpenRussianPlayers}
                className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black hover:bg-white/90 transition"
              >
                Открыть Kodik / AniLibria (RU)
              </button>
            )}
            {onOpenTorrents && (
              <button
                type="button"
                onClick={onOpenTorrents}
                className="rounded-full border border-white/20 bg-black px-4 py-1.5 text-xs font-bold text-white hover:bg-white/10 transition"
              >
                Смотреть через торренты
              </button>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl border border-red-500/40 bg-black px-4 py-3 text-sm text-red-200">
          {notice}
        </div>
      )}

      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)]">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-zinc-300">
            Загрузка плеера…
          </div>
        ) : player ? (
          <iframe
            key={player.url}
            ref={frame}
            src={player.url}
            title={player.title}
            className="w-full h-full border-0"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => {
              const win = frame.current?.contentWindow;
              if (!didInitialResumeRef.current && player.seconds > 0) {
                didInitialResumeRef.current = true;
                win?.postMessage({ type: 'vidrift:resume', currentTime: player.seconds }, VIDRIFT_ORIGIN);
              }
              win?.postMessage({ type: 'vidrift:get-state' }, VIDRIFT_ORIGIN);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
