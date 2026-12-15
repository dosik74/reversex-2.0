import { useMusicAccess } from "@/components/MusicAccess";
import { MusicCover } from "./MusicCover";
import { useCallback, useEffect, useRef, useState, ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Music,
  FolderOpen,
  ChevronDown,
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
import { Words } from "./MusicLyrics";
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
  const picker = useRef<HTMLInputElement>(null);
  const ownedUrls = useRef(new Set<string>());
  function releaseFiles() {
    ownedUrls.current.forEach((url) => URL.revokeObjectURL(url));
    ownedUrls.current.clear();
  }
  async function openFiles(files: File[]) {
    if (!files.length || !allowed) return;
    const version = seq.current;
    const metadata = await import("music-metadata").catch(() => null);
    const rows: Track[] = [];
    for (const f of files) {
      const parts = f.name.replace(/\.[^.]*$/, "").split(/\s+[-–—]\s+/);
      const info = await metadata
        ?.parseBlob(f, { skipCovers: true })
        .catch(() => null);
      if (version !== seq.current) return;
      const full = URL.createObjectURL(f);
      ownedUrls.current.add(full);
      rows.push({
        local: true,
        full,
        fileId: f.size + "-" + f.lastModified,
        artist: info?.common.artist || (parts.length > 1 ? parts.shift() : ""),
        title: info?.common.title || parts.join(" - "),
        album: info?.common.album,
      });
    }
    expand("Текст");
    void start(rows[0], rows, 0);
  }
  const [localFiles] = useState(
    () => new Map<string, { url: string; id: string }>(),
  );
  useEffect(
    () => () => {
      releaseFiles();
      localFiles.forEach(({ url }) => URL.revokeObjectURL(url));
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
  const close = useCallback(() => {
    seq.current++;
    const a = el.current!;
    a.pause();
    a.removeAttribute("src");
    a.load();
    releaseFiles();
    run(false);
    expand("");
    show(undefined);
    load(false);
    setQueue([]);
  }, []);
  useEffect(() => {
    close();
    localFiles.forEach(({ url }) => URL.revokeObjectURL(url));
    localFiles.clear();
  }, [allowed, close, localFiles, user?.id]);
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
    run(false);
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
      ? { ...t, local: true, full: local.url, fileId: local.id }
      : await resolveTrack(t, !!owner);
    if (n !== seq.current) return;
    show(r);
    // A stalled CDN request must not leave the player permanently disabled.
    const timer = window.setTimeout(() => {
      if (n !== seq.current) return;
      seq.current++;
      a.pause();
      a.removeAttribute("src");
      a.load();
      load(false);
      fail("Долгая загрузка. Нажмите «Играть», чтобы повторить.");
    }, 18000);
    try {
      if (!r.full && !r.preview) throw Error();
      a.src = r.full || r.preview!;
      await a.play();
    } catch (e) {
      if (n === seq.current) {
        load(false);
        fail(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "Нажмите «Играть» для запуска записи."
            : "Запись недоступна. Выберите другой трек.",
        );
      }
      return;
    } finally {
      window.clearTimeout(timer);
    }
    if (n !== seq.current) return;
    load(false);
    if (r.local) return;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (n === seq.current && session && session.user.id === user?.id) {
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
    if (same(t) && !error && el.current?.src) {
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
  const cover = <MusicCover src={song?.cover} />;
  const meta = (
    <div className="rxMeta">
      <b>{song?.title}</b>
      <small>
        {error ||
          (loading
            ? "Загрузка…"
            : (song?.artist ? song.artist + " · " : "") +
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
        openFiles: () => picker.current?.click(),
        lyrics: (t, rows) => {
          if (!same(t) || error || !el.current?.src || el.current.paused)
            play(t, rows);
          expand("Текст");
        },
      }}
    >
      {children}
      <input
        hidden
        multiple
        type="file"
        ref={picker}
        accept="audio/*"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void openFiles(files);
        }}
      />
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
        onPause={(e) => {
          run(false);
          tick(e.currentTarget.currentTime);
        }}
        onEnded={() => step(1, true)}
        onError={() => {
          if (el.current?.getAttribute("src")) {
            run(false);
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
                {song.local ? (
                  <button onClick={() => picker.current?.click()}>
                    <FolderOpen />
                    Свои файлы
                  </button>
                ) : (
                  <Link to={address(song)} onClick={() => expand("")}>
                    Страница трека
                  </Link>
                )}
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
                      if (old) URL.revokeObjectURL(old.url);
                      localFiles.set(key(song), {
                        url: URL.createObjectURL(f),
                        id: f.size + "-" + f.lastModified,
                      });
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
                  !song.full && !song.preview ? (
                    <p>{error || "Загружаем трек…"}</p>
                  ) : song.full && !duration ? (
                    <p>{error || "Определяем длительность…"}</p>
                  ) : (
                    <Words
                      key={key(song) + (song.full || song.preview || "")}
                      song={
                        song.full && duration
                          ? { ...song, duration: Math.round(duration) }
                          : song
                      }
                      audio={el}
                      seek={seek}
                    />
                  )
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
