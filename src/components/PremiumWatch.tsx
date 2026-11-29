import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Play } from 'lucide-react';
import supabase from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

type Title = { kind: 'movie' | 'tv'; id: number; title: string };
type Playback = Title & { url: string; seconds: number; season: number; episode: number };
type Entry = { kind: Title['kind']; tmdb_id: number; title: string; season: number; episode: number; seconds: number; finished: boolean };
const origin = 'https://embed.vidrift.net';
type Track = { label: string; value: string; state?: string };

function russianTrack(tracks?: Track[]) {
  return Array.isArray(tracks) && tracks.find(track =>
    /(?:^|[^\p{L}])(?:russian|rus|ru|рус(?:ский|ская|ское)?)(?:$|[^\p{L}])/iu.test(track?.label));
}

export default function PremiumWatch(props: Title) {
  const [owner, setOwner] = useState('');
  useEffect(() => {
    let version = 0;
    let uid = '';
    const check = async () => {
      const current = ++version;
      try {
        const { data } = await supabase.rpc('can_watch_premium');
        if (version === current) setOwner(data === true ? uid : '');
      } catch { if (version === current) setOwner(''); }
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id || '';
      if (next !== uid) setOwner('');
      uid = next;
      ++version;
      if (uid) setTimeout(() => { if (uid === next) void check(); }, 0);
    });
    const refresh = () => { if (uid && document.visibilityState === 'visible') void check(); };
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      uid = ''; ++version; subscription.unsubscribe(); clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return owner ? <Viewer key={[owner, props.kind, props.id].join('/')} {...props} owner={owner} /> : null;
}

function Viewer({ owner, ...title }: Title & { owner: string }) {
  const [open, setOpen] = useState(false);
  const [player, setPlayer] = useState<Playback | null>(null);
  const [history, setHistory] = useState<Entry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const pendingSave = useRef(Promise.resolve());
  const frame = useRef<HTMLIFrameElement>(null);

  const start = useCallback(async (item: Title, season?: number, episode?: number) => {
    const current = ++generation.current;
    setOpen(true); setLoading(true); setHistory(null); setNotice(''); setPlayer(null);
    await pendingSave.current;
    const { data, error } = await supabase.rpc('start_premium_playback', {
      p_kind: item.kind, p_id: item.id, p_season: season ?? null, p_episode: episode ?? null,
    });
    if (current !== generation.current) return;
    setLoading(false);
    if (error || !data || new URL(data.url).origin !== origin) {
      setNotice('Не удалось открыть плеер. Проверьте подключение и премиум-доступ.'); return;
    }
    setPlayer({ ...item, ...data });
  }, []);

  async function showHistory(offset = 0) {
    const current = ++generation.current;
    setOpen(true); setLoading(true); setNotice(''); setPlayer(null);
    if (!offset) { setHistory([]); setHasMore(false); }
    await pendingSave.current;
    const { data, error } = await supabase.from('playback_history')
      .select('kind,tmdb_id,title,season,episode,seconds,finished').eq('user_id', owner)
      .order('updated_at', { ascending: false }).order('kind').order('tmdb_id').order('season').order('episode')
      .range(offset, offset + 50);
    if (current !== generation.current) return;
    setLoading(false);
    if (error) setNotice('Не удалось загрузить историю.');
    else {
      const page = data ?? [];
      setHistory(previous => [...(offset ? previous ?? [] : []), ...page.slice(0, 50)]);
      setHasMore(page.length > 50);
    }
  }

  useEffect(() => {
    if (!player) return;
    let lastSeconds = player.seconds;
    let ended = false;
    let qualitySource = '';
    let languageChosen = false;
    let receivedState = false;
    let originalServer = '';
    let probeServer = '';
    let restoreTimer: number | undefined;
    let languageCommand: { field: string; value: string } | undefined;
    let needsPlayerClick = false;
    const setOption = (field: string, value: string) => {
      languageCommand = { field, value };
      frame.current?.contentWindow?.postMessage({ type: 'vidrift:set', [field]: value }, origin);
    };
    const retryLanguage = () => {
      if (!needsPlayerClick || !languageCommand) return;
      needsPlayerClick = false;
      setOption(languageCommand.field, languageCommand.value);
    };
    const retryTimer = window.setInterval(() => {
      if (!receivedState) frame.current?.contentWindow?.postMessage({ type: 'vidrift:get-state' }, origin);
      if (document.activeElement === frame.current) retryLanguage();
    }, 1500);
    const receive = (event: MessageEvent) => {
      const msg = event.data;
      if (event.origin !== origin || event.source !== frame.current?.contentWindow || !msg) return;
      // Command errors and interaction events can arrive without a title ID.
      if (msg.type === 'vidrift:command-error' && msg.reason === 'click-required' && languageCommand &&
          (!msg.field || msg.field === languageCommand.field)) needsPlayerClick = true;
      if (msg.type === 'vidrift:unpaused') retryLanguage();
      if (Number(msg.tmdbId) !== player.id) return;
      const season = player.kind === 'tv' ? Number(msg.season) : 0;
      const episode = player.kind === 'tv' ? Number(msg.episode) : 0;
      if (msg.type === 'vidrift:episode' && player.kind === 'tv' && Number.isInteger(season) && season >= 0 &&
          Number.isInteger(episode) && episode > 0 && (season !== player.season || episode !== player.episode)) {
        void start(player, season, episode); return;
      }
      if (season !== player.season || episode !== player.episode) return;
      if (msg.type === 'vidrift:state') receivedState = true;
      if (msg.type === 'vidrift:state' && languageCommand && msg[languageCommand.field] === languageCommand.value) {
        needsPlayerClick = false;
        languageCommand = undefined;
      }
      if (msg.type === 'vidrift:state' && !languageChosen) {
        const audio = russianTrack(msg.audios);
        const source = russianTrack(msg.sources);
        if (audio || source) {
          languageChosen = true;
          window.clearTimeout(restoreTimer);
          const field = audio ? 'audio' : 'source';
          const track = audio || source;
          if (track && msg[field] !== track.value) setOption(field, track.value);
        } else if (!probeServer && msg.server && msg.sources?.length && Array.isArray(msg.servers)) {
          // Orion labels its alternate-language releases as sources, even on single-track streams.
          const multiAudio = msg.servers.find((server: Track) => server.label === 'Orion' && server.state !== 'failed');
          if (multiAudio && multiAudio.value !== msg.server) {
            originalServer = msg.server;
            probeServer = multiAudio.value;
            setOption('server', probeServer);
          }
        } else if (probeServer && msg.server === probeServer && restoreTimer === undefined) {
            restoreTimer = window.setTimeout(() => {
              languageChosen = true;
              setOption('server', originalServer);
            }, 8000);
        } else if (probeServer && msg.server !== probeServer && msg.server !== originalServer) {
          // Respect a manual switch or the player's own failover.
          window.clearTimeout(restoreTimer);
          languageChosen = true;
        }
      }
      if (msg.type === 'vidrift:wont-play') { setNotice('У плеера сейчас нет доступного источника для этого видео.'); return; }
      if (msg.type === 'vidrift:state' && Array.isArray(msg.qualities)) {
        const available = msg.qualities.map((q: {label: string; value: string}) => ({
          height: Number(/(\d{3,4})p/i.exec(q.label)?.[1]) || (/4k/i.test(q.label) ? 2160 : 0), value: q.value,
        })).sort((a: {height: number}, b: {height: number}) => b.height - a.height);
        const best = available[0];
        const key = [msg.server, msg.source, best?.value, best?.height].join('/');
        if (best?.height >= 1080 && qualitySource !== key) {
          qualitySource = key;
          frame.current?.contentWindow?.postMessage({ type: 'vidrift:set', quality: best.value }, origin);
        }
        return;
      }
      if (!['vidrift:progress','vidrift:paused','vidrift:ended'].includes(msg.type)) return;
      const finished = msg.type === 'vidrift:ended';
      const seconds = finished ? lastSeconds : Math.floor(Number(msg.currentTime));
      if (!Number.isSafeInteger(seconds) || seconds < 0 || (!finished && seconds === 0 && lastSeconds > 0)) return;
      if (ended && msg.type === 'vidrift:paused') return;
      if (!finished && seconds === lastSeconds) return;
      ended = finished; lastSeconds = seconds;
      const revision = generation.current;
      pendingSave.current = pendingSave.current.then(async () => {
        const { data } = await supabase.auth.getSession();
        if (data.session?.user.id !== owner) return;
        const { error } = await supabase.rpc('save_premium_progress', {
          p_kind: player.kind, p_id: player.id, p_title: player.title, p_season: season,
          p_episode: episode, p_seconds: seconds, p_finished: finished,
        });
        if (error) throw error;
      }).catch(() => { if (generation.current === revision) setNotice('Не удалось сохранить позицию просмотра.'); });
    };
    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(restoreTimer);
      window.clearInterval(retryTimer);
      window.removeEventListener('message', receive);
    };
  }, [owner, player, start]);

  useEffect(() => () => { ++generation.current; }, []);
  return <>
    <Button onClick={() => void start(title)}><Play size={16} />Смотреть</Button>
    <Button variant="outline" onClick={() => void showHistory()}><History size={16} />История просмотра</Button>
    <Dialog open={open} onOpenChange={value => {
      ++generation.current; setOpen(value); if (!value) { setPlayer(null); setHistory(null); }
    }}>
      <DialogContent className="max-w-5xl max-h-[90dvh] overflow-y-auto">
        <DialogTitle className="pr-6">{history ? 'История просмотра' : player?.title || title.title}</DialogTitle>
        <DialogDescription className="sr-only">Премиум-просмотр ReverseX</DialogDescription>
        {loading && <p role="status">Загрузка…</p>}
        {notice && <p role="status">{notice}</p>}
        {history && !loading && !notice && history.length === 0 && <p>История просмотра пуста.</p>}
        {history?.map(item => <button key={[item.kind,item.tmdb_id,item.season,item.episode].join('/')}
          className="text-left rounded border p-3 hover:bg-muted" onClick={() => void start({
            kind: item.kind, id: item.tmdb_id, title: item.title,
          }, item.season, item.episode)}>
          <strong>{item.title}</strong>
          {item.kind === 'tv' && ` · Сезон ${item.season}, серия ${item.episode}`}
          <span className="block text-sm text-muted-foreground">{item.finished ? 'Просмотрено' :
            `Остановка на ${Math.floor(item.seconds / 60)}:${String(item.seconds % 60).padStart(2, '0')}`}</span>
        </button>)}
        {history && hasMore && <Button variant="outline" disabled={loading} onClick={() => void showHistory(history.length)}>Показать ещё</Button>}
        {player && <iframe key={player.url} ref={frame} src={player.url} title={player.title}
          className="w-full aspect-video bg-black rounded" allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin" allowFullScreen onLoad={() => {
            const win = frame.current?.contentWindow;
            if (player.seconds > 0) win?.postMessage({ type: 'vidrift:resume', currentTime: player.seconds }, origin);
            win?.postMessage({ type: 'vidrift:get-state' }, origin);
          }} />}
      </DialogContent>
    </Dialog>
  </>;
}
