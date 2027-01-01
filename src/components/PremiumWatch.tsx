import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { ChoiceMenu } from './ui/ChoiceMenu';
import { createSourceSearch, mbps, type StreamChoices } from '@/services/sourceSearch';
import { getResumeTarget, MIN_RESUME_SECONDS } from '@/services/playbackProgressService';
import { fetchSkipTimes, type SkipInterval } from '@/services/playerService';
import { useNextEpisodeCountdown } from '@/hooks/useNextEpisodeCountdown';
import { EpisodeToast, FullscreenToggleButton, NextEpisodeCard, SkipSegmentButton, type EpisodeToastData } from '@/components/PlayerOverlays';
import { useFullscreenToggle } from '@/hooks/useFullscreenToggle';
import supabase from '@/lib/supabase';
import { usePlaybackProgress } from '@/context/PlaybackProgressContext';
export type WatchTitle = { kind: 'movie' | 'tv'; id: number; title: string };
type Playback = WatchTitle & { url: string; seconds: number; season: number; episode: number };

const VIDRIFT_ORIGIN = 'https://embed.vidrift.net';
export function useCanWatchPremium() {
  const [state, setState] = useState<{ owner: string; checked: boolean }>({
    owner: '',
    checked: false,
  });

  useEffect(() => {
    let version = 0;
    let uid: string | undefined;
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
        const { data: premiumOk } = await supabase.rpc('can_watch_premium').abortSignal(AbortSignal.timeout(8000));
        if (version === current) {
          updateIfChanged(premiumOk === true && uid ? uid : '', true);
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
        className="inline-flex items-center gap-2.5 h-12 px-6 rounded-full bg-white text-black font-bold text-sm sm:text-base shadow-[0_8px_28px_rgba(255,255,255,0.22)] hover:bg-white/90 hover:scale-[1.03] active:scale-95 transition-all whitespace-nowrap md:h-14"
      >
        <Play className="w-4 h-4 fill-black" />
        <span>Смотреть</span>
      </Link>
    );
  }

  return owner ? <ViewerActions key={[owner, props.kind, props.id].join('/')} {...props} owner={owner} /> : null;
}

function ViewerActions({ ...title }: WatchTitle & { owner: string }) {
  const watchTo = title.kind === 'movie' ? `/watch/movie/${title.id}` : `/watch/series/${title.id}`;

  return (
    <Link
      to={watchTo}
      className="inline-flex items-center gap-2.5 h-12 px-6 rounded-full bg-white text-black font-bold text-sm sm:text-base shadow-[0_8px_28px_rgba(255,255,255,0.22)] hover:bg-white/90 hover:scale-[1.03] active:scale-95 transition-all whitespace-nowrap md:h-14"
    >
      <Play size={16} className="fill-black" />
      Смотреть
    </Link>
  );
}

interface PremiumPlayerFrameProps extends WatchTitle {
  owner: string;
  season?: number;
  episode?: number;
  posterPath?: string | null;
  runtimeSeconds?: number;
  onEpisodeChange?: (season: number, episode: number) => void;
  onNextEpisode?: () => void;
  autoplay?: boolean;
  episodeToast?: EpisodeToastData | null;
  onDismissEpisodeToast?: () => void;
  originalTitle?: string;
  onReady?: () => void;
  onUnavailable?: () => void;
}

export function PremiumPlayerFrame({
  owner,
  kind,
  id,
  title,
  season,
  episode,
  posterPath,
  runtimeSeconds,
  onEpisodeChange,
  onNextEpisode,
  autoplay,
  episodeToast,
  onDismissEpisodeToast,
  originalTitle,
  onReady,
  onUnavailable,
}: PremiumPlayerFrameProps) {
  const { recordProgress, getProgress, historyReady } = usePlaybackProgress();
  const [player, setPlayer] = useState<Playback | null>(null);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [match, setMatch] = useState<{ audio: string; quality: string } | null>(null);
  const [positionSeconds, setPositionSeconds] = useState(0);
  const [skipIntervals, setSkipIntervals] = useState<SkipInterval[]>([]);
  const generation = useRef(0);
  const [choices, setChoices] = useState<StreamChoices>();
  const selectedQuality = choices?.quality.find(item => item.value === choices.currentQuality);
  const rate = selectedQuality && mbps(selectedQuality);
  const searchRef = useRef<ReturnType<typeof createSourceSearch> | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreenToggle(containerRef);
  const resumeSentRef = useRef('');
  const frameLoadedRef = useRef(false);
  const lastMsgSecondsRef = useRef(0);
  const historyReadyRef = useRef(historyReady);
  historyReadyRef.current = historyReady;

  // Where the film should continue from: the freshest position known on this
  // device (local cache/outbox, which also receives the synced account history),
  // falling back to the server's start_premium_playback value. While the
  // account history is still loading we wait for it (the embed starts paused
  // because of autoplay=0), so a stale local cache or the server value cannot
  // win over the authoritative synced position.
  let resumeAt = 0;
  if (player && historyReady) {
    const entry = getProgress(player.kind, player.id).entry;
    const localApplies = Boolean(
      entry &&
        !entry.isEstimated &&
        (player.kind === 'movie' ||
          (Number(entry.season ?? 1) === Number(player.season ?? 1) &&
            Number(entry.episode ?? 1) === Number(player.episode ?? 1)))
    );
    if (localApplies && entry) {
      resumeAt = getResumeTarget(entry, {
        kind: player.kind,
        season: player.season,
        episode: player.episode,
      });
    } else {
      const serverSeconds = Math.floor(Number(player.seconds) || 0);
      const runtime = runtimeSeconds && runtimeSeconds > 30 ? Math.floor(runtimeSeconds) : 0;
      if (serverSeconds > MIN_RESUME_SECONDS) {
        // Near the end of the film/episode (according to its TMDB runtime):
        // start over instead of resuming at the credits.
        const nearEnd = runtime > 0 && serverSeconds >= runtime - MIN_RESUME_SECONDS;
        if (!nearEnd) resumeAt = serverSeconds;
      }
    }
  }
  const resumeAtRef = useRef(0);
  resumeAtRef.current = resumeAt;

  const onEpisodeChangeRef = useRef(onEpisodeChange);
  onEpisodeChangeRef.current = onEpisodeChange;
  const onNextEpisodeRef = useRef(onNextEpisode);
  onNextEpisodeRef.current = onNextEpisode;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const recordProgressRef = useRef(recordProgress);
  recordProgressRef.current = recordProgress;
  const runtimeSecondsRef = useRef(runtimeSeconds);
  runtimeSecondsRef.current = runtimeSeconds;

  const start = useCallback(
    async (s?: number, e?: number) => {
      const current = ++generation.current;
      setAutoplayCurrent(autoplayRef.current);
      autoplayRef.current = false;
      resumeSentRef.current = '';
      frameLoadedRef.current = false;
      lastMsgSecondsRef.current = 0;
      setLoading(true);
      setNotice('');
      // Keep the previous episode's iframe mounted while the next one loads:
      // unmounting it would drop the browser out of fullscreen on auto-next.
      setPositionSeconds(0);
      setMatch(null);
      const { data, error } = await supabase.rpc('start_premium_playback', {
        p_kind: kind,
        p_id: id,
        p_season: s ?? null,
        p_episode: e ?? null,
      }).abortSignal(AbortSignal.timeout(6000));
      if (current !== generation.current) return;
      setLoading(false);
      if (error || !data || typeof data.url !== 'string' || !data.url.startsWith(VIDRIFT_ORIGIN + '/')) {
        setNotice('Не удалось открыть плеер. Переключаемся на резервный источник.');
        onUnavailableRef.current?.();
        return;
      }
      setPlayer({ kind, id, title, ...data });
    },
    [kind, id, title]
  );

  const autoplayRef = useRef(false);
  const [autoplayCurrent, setAutoplayCurrent] = useState(false);
  useEffect(() => {
    if (autoplay) autoplayRef.current = true;
  }, [autoplay]);

  useEffect(() => {
    void start(season, episode);
  }, [start, season, episode]);

  useEffect(() => {
    if (!player) return;
    let lastSeconds = player.seconds;
    let ended = false;
    let confirmed = false;
    const search = createSourceSearch(
      (field, value) => frame.current?.contentWindow?.postMessage({ type: 'vidrift:set', [field]: value }, VIDRIFT_ORIGIN),
      (result, options) => {
        if (result && !confirmed) onReadyRef.current?.();
        confirmed = Boolean(result);
        setMatch(result);
        setChoices(options);
      },
      () => onUnavailableRef.current?.(),
      2200,
      6000,
    );
    searchRef.current = search;
    const poll = window.setInterval(() => {
      if (!confirmed) frame.current?.contentWindow?.postMessage({ type: 'vidrift:get-state' }, VIDRIFT_ORIGIN);
    }, 450);
    const receive = (event: MessageEvent) => {
      const msg = event.data;
      if (event.origin !== VIDRIFT_ORIGIN || event.source !== frame.current?.contentWindow || !msg) return;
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
        const stateSeconds = Math.floor(Number(msg.currentTime));
        if (Number.isFinite(stateSeconds) && stateSeconds >= 2) {
          lastMsgSecondsRef.current = Math.max(lastMsgSecondsRef.current, stateSeconds);
          setPositionSeconds(stateSeconds);
        }
        search.update(msg);
        return;
      }
      if (msg.type === 'vidrift:wont-play') { search.failed(); return; }
      // Track every playback event of the embedded player. Auto-selection of a
      // Russian 1080p track may still be in progress or unavailable; that must
      // never stop watch history from being saved.
      if (!['vidrift:progress', 'vidrift:paused', 'vidrift:ended'].includes(msg.type)) return;
      const finished = msg.type === 'vidrift:ended';
      const seconds = finished ? lastSeconds : Math.floor(Number(msg.currentTime));
      if (!Number.isSafeInteger(seconds) || seconds < 0 || (!finished && seconds === 0 && lastSeconds > 0)) return;
      if (ended && msg.type === 'vidrift:paused') return;
      if (!finished && seconds === lastSeconds) return;
      ended = finished;
      lastSeconds = seconds;
      lastMsgSecondsRef.current = seconds;
      setPositionSeconds(seconds);
      const msgDuration = Number(msg.duration);
      recordProgressRef.current({
        kind: player.kind,
        tmdbId: player.id,
        title: player.title,
        posterPath,
        season: msgSeason,
        episode: msgEpisode,
        seconds,
        duration: Number.isFinite(msgDuration) && msgDuration > 0 ? msgDuration : runtimeSecondsRef.current,
        finished,
        flushNow: finished || msg.type === 'vidrift:paused',
      });
    };

    window.addEventListener('message', receive);
    return () => {
      searchRef.current = null;
      search.stop();
      window.clearInterval(poll);
      window.removeEventListener('message', receive);
    };
  }, [owner, player, start, posterPath]);

  // Account history can arrive from Supabase a moment after the iframe loaded
  // (e.g. fresh device): send the resume point as soon as it is known, unless
  // playback has already moved on.
  useEffect(() => {
    if (!player || !historyReady || !frameLoadedRef.current) return;
    if (resumeAt <= 0 || resumeSentRef.current === 'sent') return;
    // The viewer already started watching/seeking from the beginning: do not
    // yank the playback back later.
    if (lastMsgSecondsRef.current >= 2) return;
    const win = frame.current?.contentWindow;
    if (!win) return;
    resumeSentRef.current = 'sent';
    win.postMessage({ type: 'vidrift:resume', currentTime: resumeAt }, VIDRIFT_ORIGIN);
  }, [player, resumeAt, historyReady]);

  useEffect(() => {
    if (kind !== 'tv') { setSkipIntervals([]); return; }
    let cancelled = false;
    fetchSkipTimes({ title, originalTitle, season, episode })
      .then((items) => { if (!cancelled) setSkipIntervals(items); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [kind, title, originalTitle, season, episode]);

  const activeSkip = skipIntervals.find((i) => positionSeconds >= i.start - 1 && positionSeconds < i.end) ?? null;
  const nextCountdown = useNextEpisodeCountdown({
    position: positionSeconds,
    duration: runtimeSeconds ?? 0,
    enabled: Boolean(onNextEpisodeRef.current),
    onNext: () => onNextEpisodeRef.current?.(),
  });
  const handleSkip = () => {
    if (!activeSkip) return;
    frame.current?.contentWindow?.postMessage({ type: 'vidrift:resume', currentTime: activeSkip.end }, VIDRIFT_ORIGIN);
    setPositionSeconds(activeSkip.end);
  };

  useEffect(() => () => { ++generation.current; }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
        {match && choices ? (
          <>
            {(['audio','quality'] as const).map(field => {
              const items = choices[field];
              const selected = items.find(item => item.value === (field === 'audio' ? choices.currentAudio : choices.currentQuality));
              return selected && items.length > 1 ? (
                <ChoiceMenu key={field} label={field === 'audio' ? 'Русская озвучка' : 'Качество видео'}
                  value={selected.value} choices={items.map(item => [item.value, field === 'quality' && mbps(item) && !/bps|бит/i.test(item.label)
                    ? item.label + ' · ' + mbps(item) + ' Мбит/с' : item.label] as const)}
                  className="h-11 w-auto max-w-full rounded-xl"
                  onChange={value => searchRef.current?.choose(field,value)} />
              ) : <span key={field} className="rounded-xl bg-white/10 px-3 py-2">{match[field]}</span>;
            })}
            <span className="text-xs text-zinc-400">
              {rate ? 'Заявлено ' + rate.toLocaleString('ru-RU',{maximumFractionDigits:1}) + ' Мбит/с' : 'Битрейт не указан'}
            </span>
          </>
        ) : (
          <>
            <span role="status">{loading ? 'Подключаем плеер…' : 'Ищем русскую озвучку в 1080p или выше…'}</span>
            {!loading && player && (
              <button type="button" className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
                onClick={() => searchRef.current?.failed()}>Другой источник</button>
            )}
          </>
        )}
      </div>
      {notice && (
        <div role="status" className="rounded-xl border border-red-500/40 bg-black px-4 py-3 text-sm text-red-200">
          {notice}
        </div>
      )}

      <div ref={containerRef} className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black shadow-[0_20px_60px_rgba(0,0,0,0.95)] [&:fullscreen]:aspect-auto [&:fullscreen]:h-full [&:fullscreen]:w-full [&:fullscreen]:rounded-none [&:fullscreen]:border-0 [&:fullscreen]:shadow-none">
        {!player && loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-zinc-300">
            Загрузка плеера…
          </div>
        ) : player ? (
          <>
          <iframe
            ref={frame}
            src={player.url + (player.url.includes('?') ? '&' : '?') + (autoplayCurrent ? 'autoplay=1' : 'autoplay=0')}
            title={player.title}
            className="w-full h-full border-0"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => {
              frameLoadedRef.current = true;
              const win = frame.current?.contentWindow;
              const target = resumeAtRef.current;
              if (!historyReadyRef.current) {
                // The effect below sends the resume point as soon as the
                // synced account history has been applied.
              } else if (target > 0 && resumeSentRef.current !== 'sent') {
                resumeSentRef.current = 'sent';
                win?.postMessage({ type: 'vidrift:resume', currentTime: target }, VIDRIFT_ORIGIN);
              }
              win?.postMessage({ type: 'vidrift:get-state' }, VIDRIFT_ORIGIN);
            }}
          />
          </>
        ) : null}
        {player && activeSkip && (
          <SkipSegmentButton
            label={activeSkip.type === 'ed' ? 'Пропустить концовку' : 'Пропустить опенинг'}
            onSkip={handleSkip}
          />
        )}
        {player && nextCountdown.show && (
          <NextEpisodeCard
            secondsLeft={nextCountdown.left}
            onWatchNow={nextCountdown.watchNow}
            onCancel={nextCountdown.cancel}
          />
        )}
        {player && episodeToast && (
          <EpisodeToast toast={episodeToast} onDismiss={() => onDismissEpisodeToast?.()} />
        )}
        {player && !nextCountdown.show && (
          <FullscreenToggleButton isFullscreen={isFullscreen} onToggle={toggleFullscreen} />
        )}
      </div>
    </div>
  );
}
