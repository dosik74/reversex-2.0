import { useMusicAccess } from "@/components/MusicAccess";
import { useEffect, useRef, useState, ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Music,
  FolderOpen,
  ChevronDown,
  Disc3,
  ListMusic,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
  LoaderCircle,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import supabase from "@/utils/supabase";
import { Player } from "./deckContext";
import { useAppContext } from "@/context/AppContext";
import { Track, key, resolveTrack, address } from "./musicSource";
import "./Deck.css";
import { MusicFinder } from "./MusicFinder";
import { appleSearch, norm } from "./musicSource";
function ApplePlayer({ song }: { song: Track }) {
  const result = useQuery({
    queryKey: ["apple-embed", key(song), song.apple],
    retry: 1,
    queryFn: async () => {
      if (song.apple) return song.apple;
      const data = await appleSearch(song.artist + " " + song.title);
      return (
        data.find(
          (x) =>
            norm(x.title) === norm(song.title) &&
            norm(x.artist) === norm(song.artist),
        )?.apple || null
      );
    },
  });
  const src = result.data?.startsWith("https://music.apple.com/")
    ? result.data.replace(
        "https://music.apple.com/",
        "https://embed.music.apple.com/",
      )
    : null;
  return (
    <div className="rxApple">
      <h3>Apple Music</h3>
      {src ? (
        <>
          <p>
            Войдите с действующей подпиской Apple Music для полного
            воспроизведения. Текст ReversX доступен в основном плеере.
          </p>
          <iframe
            title="Apple Music"
            src={src}
            height="175"
            width="100%"
            allow="autoplay; encrypted-media; fullscreen; clipboard-write"
            sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-popups-to-escape-sandbox"
          />
          <a target="_blank" rel="noreferrer" href={result.data!}>
            Открыть в Apple Music
          </a>
        </>
      ) : (
        <p>
          {result.isLoading
            ? "Ищем запись…"
            : result.isError
              ? "Apple Music недоступен"
              : "Точная версия не найдена. Выберите другую в поиске."}
        </p>
      )}
    </div>
  );
}

const clock = (n: number) =>
  Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
type RecordLrc = {
  artistName: string;
  trackName: string;
  duration: number;
  syncedLyrics: string;
  plainLyrics: string;
  instrumental: boolean;
};
function Words({
  song,
  time,
  seek,
}: {
  song: Track;
  time: number;
  seek: (t: number) => void;
}) {
  const storage =
    "rx-offset-2:" +
    key(song) +
    ":" +
    (song.local
      ? "file"
      : song.aid || song.id || song.preview?.split("?")[0] || "");
  const [offset, update] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(storage);
      if (raw !== null && Number.isFinite(+raw)) return Number(raw);
    } catch {
      /* private browsing */
    }
    return song.full ? 0 : null;
  });
  function setOffset(value: number | null) {
    update(value);
    try {
      if (value === null) localStorage.removeItem(storage);
      else localStorage.setItem(storage, String(value));
    } catch {
      /* session only */
    }
  }
  const result = useQuery({
    queryKey: ["lrc", song.artist, song.title, song.duration],
    retry: 1,
    staleTime: 3600000,
    queryFn: async ({ signal }) => {
      const res = await fetch(
        "https://lrclib.net/api/search?" +
          new URLSearchParams({
            artist_name: song.artist,
            track_name: song.title,
          }),
        { signal },
      );
      if (!res.ok) throw Error();
      const data: RecordLrc[] = await res.json();
      return (
        data
          .filter(
            (r) =>
              norm(r.artistName) === norm(song.artist) &&
              norm(r.trackName) === norm(song.title) &&
              (!song.duration || Math.abs(song.duration - r.duration) < 5),
          )
          .sort(
            (a, b) =>
              Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics) ||
              Math.abs((song.duration || 0) - a.duration) -
                Math.abs((song.duration || 0) - b.duration),
          )[0] || null
      );
    },
  });
  const lines = (result.data?.syncedLyrics || "")
    .split("\n")
    .flatMap((line) => {
      const text = line.replace(/^(?:\[\d+:\d+(?:\.\d+)?\])+/, "").trim();
      return text
        ? Array.from(line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g), (m) => ({
            at: +m[1] * 60 + Number(m[2]),
            text,
          }))
        : [];
    })
    .sort((a, b) => a.at - b.at);
  const index =
    offset === null
      ? -1
      : lines.reduce((prev, l, i) => (time + offset >= l.at ? i : prev), -1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("[aria-current=true]");
    if (el && box.current)
      box.current.scrollTo({
        top: el.offsetTop - box.current.clientHeight * 0.36,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }, [index]);
  if (result.isLoading) return <p>Ищем текст…</p>;
  if (result.isError)
    return (
      <button onClick={() => result.refetch()}>
        Повторить загрузку текста
      </button>
    );
  if (!lines.length)
    return (
      <div className="rxWords">
        {result.data?.instrumental
          ? "Инструментальная запись"
          : result.data?.plainLyrics || "Для этой версии нет текста в LRCLIB."}
      </div>
    );
  return (
    <>
      <small>
        {offset === null ? (
          "Укажите строку, которая звучит. Привязка сохранится."
        ) : (
          <>
            LRCLIB ·{" "}
            <button onClick={() => setOffset(offset - 0.2)}>−0,2 с</button>{" "}
            {offset.toFixed(1)} с{" "}
            <button onClick={() => setOffset(offset + 0.2)}>+0,2 с</button>{" "}
            {song.full ? (
              <button onClick={() => setOffset(0)}>Сброс</button>
            ) : (
              <button onClick={() => setOffset(null)}>Привязать заново</button>
            )}
          </>
        )}
      </small>
      <div className="rxWords" ref={box}>
        {lines.map((line, i) => (
          <button
            key={i}
            aria-current={index === i}
            onClick={() =>
              offset === null
                ? setOffset(line.at - time)
                : seek(line.at - offset)
            }
          >
            {line.text}
          </button>
        ))}
      </div>
    </>
  );
}
export function MusicProvider({ children }: { children: ReactNode }) {
  const { allowed } = useMusicAccess();
  const { user } = useAppContext();
  const { data: owner } = useQuery({
    queryKey: ["music-premium", user?.id],
    enabled: allowed && !!user?.id,
    staleTime: 60000,
    refetchInterval: 120000,
    queryFn: async () => {
      const { data } = await supabase.rpc("can_watch_premium");
      return data === true;
    },
  });
  const cache = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [localFiles] = useState(() => new Map<string, string>());
  useEffect(
    () => () => {
      localFiles.forEach((url) => URL.revokeObjectURL(url));
      localFiles.clear();
    },
    [localFiles],
  );
  function applePlayer(t: Track) {
    if (!owner) return;
    seq.current++;
    el.current?.pause();
    el.current?.removeAttribute("src");
    el.current?.load();
    tick(0);
    length(0);
    fail("");
    load(false);
    setQueue([t]);
    setPos(0);
    show(t);
    expand("Apple Music");
  }
  const el = useRef<HTMLAudioElement>(null);
  const seq = useRef(0);
  const [song, show] = useState<Track>();
  const [queue, setQueue] = useState<Track[]>([]);
  const [pos, setPos] = useState(0);
  const [running, run] = useState(false);
  const [loading, load] = useState(false);
  const [mode, expand] = useState("");
  const [shuffle, mix] = useState(false);
  const [repeat, loop] = useState(0);
  const [time, tick] = useState(0);
  const [duration, length] = useState(0);
  const [volume, level] = useState(1);
  const [error, fail] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (mode) modal.current?.showModal();
    else modal.current?.close();
  }, [mode]);
  useEffect(() => {
    if (!running || mode !== "Текст") return;
    let frame = 0,
      last = 0;
    function sync(now: number) {
      if (now - last >= 60 && el.current) {
        tick(el.current.currentTime);
        last = now;
      }
      frame = requestAnimationFrame(sync);
    }
    frame = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(frame);
  }, [running, mode]);
  function close() {
    seq.current++;
    const a = el.current!;
    a.pause();
    a.removeAttribute("src");
    a.load();
    expand("");
    show(undefined);
    load(false);
    setQueue([]);
  }
  useEffect(() => {
    if (!allowed) {
      close();
      localFiles.forEach((url) => URL.revokeObjectURL(url));
      localFiles.clear();
    }
  }, [allowed, localFiles]);
  function seek(t: number) {
    const a = el.current!;
    if (Number.isFinite(a.duration)) {
      a.currentTime = Math.max(0, Math.min(a.duration, t));
      tick(a.currentTime);
    }
  }
  async function start(t: Track, rows: Track[], i: number) {
    if (mode === "Apple Music") expand("Текст");
    const n = ++seq.current,
      a = el.current!;
    a.pause();
    a.removeAttribute("src");
    a.load();
    setQueue(rows);
    setPos(i);
    show(t);
    load(true);
    tick(0);
    length(0);
    fail("");
    const local = localFiles.get(key(t));
    const r = local
      ? { ...t, local: true, full: local }
      : await resolveTrack(t, !!owner);
    if (n !== seq.current) return;
    show(r);
    try {
      if (!r.full && !r.preview) throw Error();
      a.src = r.full || r.preview!;
      await a.play();
    } catch {
      if (n === seq.current) {
        load(false);
        fail("Запись недоступна. Выберите другой трек.");
      }
      return;
    }
    if (n !== seq.current) return;
    load(false);
    if (r.local) return;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session) {
      const uid = session.user.id;
      const { error } = await supabase.from("user_music").upsert(
        {
          user_id: uid,
          title: t.title,
          artist: t.artist,
          played_at: new Date().toISOString(),
        },
        { onConflict: "user_id,track_key" },
      );
      if (!error)
        void cache.invalidateQueries({ queryKey: ["music-library", uid] });
    }
  }
  function toggle() {
    const a = el.current!;
    if (!song) return;
    if (mode === "Apple Music") expand("Текст");
    if (error || !a.src) {
      void start(song, queue, pos);
      return;
    }
    if (a.paused) void a.play().catch(() => fail("Не удалось продолжить"));
    else a.pause();
  }
  function step(delta: number, auto = false) {
    if (!queue.length) return;
    if (auto && repeat === 2) {
      seek(0);
      void el.current?.play();
      return;
    }
    let i = pos + delta;
    if (delta > 0 && shuffle && queue.length > 1)
      i =
        (pos + 1 + Math.floor(Math.random() * (queue.length - 1))) %
        queue.length;
    if (auto && i >= queue.length && !repeat) return;
    i = (i + queue.length) % queue.length;
    void start(queue[i], queue, i);
  }
  const same = (t: Track) =>
    !!song && key(song) === key(t) && (!t.full || t.full === song.full);
  function play(t: Track, rows: Track[]) {
    if (same(t) && !error) {
      toggle();
      return;
    }
    const i = rows.indexOf(t);
    void start(t, i < 0 ? [t] : rows, Math.max(0, i));
  }
  function add(t: Track) {
    if (!song) {
      play(t, [t]);
      return;
    }
    setQueue((q) => [...q, t]);
    toast.success("Добавлено в очередь");
  }
  const transport = (
    <div className="rxTransport">
      <button
        title="Перемешать"
        aria-pressed={shuffle}
        onClick={() => mix(!shuffle)}
      >
        <Shuffle />
      </button>
      <button title="Предыдущий" onClick={() => step(-1)}>
        <SkipBack />
      </button>
      <button
        className="rxMain"
        disabled={loading}
        title={running ? "Пауза" : "Играть"}
        onClick={toggle}
      >
        {loading ? (
          <LoaderCircle className="animate-spin" />
        ) : running ? (
          <Pause />
        ) : (
          <Play />
        )}
      </button>
      <button title="Следующий" onClick={() => step(1)}>
        <SkipForward />
      </button>
      <button
        title={["Без повтора", "Повтор очереди", "Повтор трека"][repeat]}
        aria-pressed={!!repeat}
        onClick={() => loop((repeat + 1) % 3)}
      >
        {repeat === 2 ? <Repeat1 /> : <Repeat />}
      </button>
    </div>
  );
  const bar = (
    <div className="rxSeek">
      <span>{clock(time)}</span>
      <input
        aria-label="Позиция"
        type="range"
        min={0}
        max={duration || 1}
        style={{ backgroundSize: (100 * time) / (duration || 1) + "% 100%" }}
        value={time}
        step=".1"
        onChange={(e) => seek(+e.target.value)}
      />
      <span>{clock(duration)}</span>
    </div>
  );
  const vol = (
    <div className="rxVol">
      <button
        title="Звук"
        onClick={() => level((el.current!.volume = volume ? 0 : 1))}
      >
        {volume ? <Volume2 /> : <VolumeX />}
      </button>
      <input
        aria-label="Громкость"
        type="range"
        max="1"
        step=".01"
        style={{ backgroundSize: volume * 100 + "% 100%" }}
        value={volume}
        onChange={(e) => level((el.current!.volume = +e.target.value))}
      />
    </div>
  );
  const cover = song?.cover ? <img src={song.cover} alt="" /> : <Disc3 />;
  const meta = (
    <div className="rxMeta">
      <b>{song?.title}</b>
      <small>
        {error ||
          (loading
            ? "Загрузка…"
            : song?.artist +
              " · " +
              (song?.local
                ? "С устройства"
                : song?.full
                  ? "Audius · целиком"
                  : "Превью"))}
      </small>
    </div>
  );
  return (
    <Player.Provider
      value={{
        play,
        add,
        isPlaying: (t) => same(t) && running,
        premium: !!owner,
        applePlayer,
      }}
    >
      {children}
      <audio
        ref={el}
        onSeeked={(e) => tick(e.currentTarget.currentTime)}
        onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
        onDurationChange={(e) =>
          length(
            Number.isFinite(e.currentTarget.duration)
              ? e.currentTarget.duration
              : 0,
          )
        }
        onPlaying={() => {
          run(true);
          load(false);
        }}
        onPause={() => run(false)}
        onEnded={() => step(1, true)}
        onError={() => {
          if (el.current?.getAttribute("src")) {
            load(false);
            fail("Ошибка воспроизведения");
          }
        }}
      />
      {allowed && song && (
        <div className="rxDeck" data-live={running}>
          <div className="rxDock">
            <button
              className="rxNow"
              title="Развернуть"
              onClick={() => expand("Текст")}
            >
              {cover}
              {meta}
              <Maximize2 />
            </button>
            <section>
              {transport}
              {bar}
            </section>
            <div className="rxTools">
              <button title="Поиск песен" onClick={() => expand("Поиск")}>
                <Search />
              </button>
              <button title="Текст" onClick={() => expand("Текст")}>
                <Mic2 />
              </button>
              <button title="Очередь" onClick={() => expand("Очередь")}>
                <ListMusic />
              </button>
              {vol}
              <button title="Закрыть плеер" onClick={close}>
                <X />
              </button>
            </div>
          </div>
          <dialog ref={modal} onCancel={() => expand("")}>
            <div className="rxPanel">
              <header>
                <button title="Свернуть" onClick={() => expand("")}>
                  <ChevronDown />
                </button>
                <Link to={address(song)} onClick={() => expand("")}>
                  Страница трека
                </Link>
                <button title="Закрыть плеер" onClick={close}>
                  <X />
                </button>
              </header>
              <section>
                <div className="rxArt">{cover}</div>
                {meta}
                {bar}
                {transport}
                <div className="rxSources">
                  {owner && (
                    <button
                      aria-pressed={mode === "Apple Music"}
                      onClick={() => {
                        seq.current++;
                        load(false);
                        el.current?.pause();
                        expand("Apple Music");
                      }}
                    >
                      <Music />
                      Apple Music
                    </button>
                  )}
                  <input
                    hidden
                    type="file"
                    ref={file}
                    accept="audio/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const old = localFiles.get(key(song));
                      if (old) URL.revokeObjectURL(old);
                      localFiles.set(key(song), URL.createObjectURL(f));
                      e.target.value = "";
                      expand("Текст");
                      void start(song, queue, pos);
                    }}
                  />
                  <button
                    title="Выберите полную запись этой песни. Файл остаётся на устройстве"
                    onClick={() => file.current?.click()}
                  >
                    <FolderOpen />
                    Моя запись
                  </button>
                </div>
                {!owner && song.apple && (
                  <a href={song.apple} target="_blank" rel="noreferrer">
                    Открыть в Apple Music
                  </a>
                )}
                {song.source && (
                  <a href={song.source} target="_blank" rel="noreferrer">
                    Открыть в Audius
                  </a>
                )}
              </section>
              <article>
                <nav>
                  {["Текст", "Очередь", "Поиск"].map((x) => (
                    <button
                      key={x}
                      aria-pressed={x === mode}
                      onClick={() => expand(x)}
                    >
                      {x}
                    </button>
                  ))}
                  {vol}
                </nav>
                {mode === "Apple Music" && owner ? (
                  <ApplePlayer song={song} />
                ) : mode === "Поиск" ? (
                  <MusicFinder compact />
                ) : mode === "Текст" ? (
                  <Words
                    key={key(song) + (song.full || song.preview || "")}
                    song={
                      song.full && duration
                        ? { ...song, duration: Math.round(duration) }
                        : song
                    }
                    time={time}
                    seek={seek}
                  />
                ) : (
                  <div className="rxQueue">
                    {queue.map((t, i) => (
                      <div key={i}>
                        <button
                          aria-pressed={i === pos}
                          onClick={() => start(t, queue, i)}
                        >
                          {i + 1}. {t.title} · {t.artist}
                        </button>
                        {i !== pos && (
                          <button
                            title="Убрать"
                            onClick={() => {
                              setQueue(queue.filter((_, j) => j !== i));
                              if (i < pos) setPos(pos - 1);
                            }}
                          >
                            <X />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </div>
          </dialog>
        </div>
      )}
    </Player.Provider>
  );
}
