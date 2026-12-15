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
import { YouTubePlayback, type YouTubeControls } from "./YouTubePlayback";
import {
  Track,
  key,
  resolveTrack,
  address,
  recordingKey,
  withYouTube,
  rememberRelease,
} from "./musicSource";
import "./Deck.css";
import { Words } from "./MusicLyrics";
import { MusicFinder } from "./MusicFinder";
import { appleSearch } from "./musicSource";
function ApplePlayer({ song }: { song: Track }) {
  const result = useQuery({
    queryKey: ["apple-embed", recordingKey(song), song.apple],
    retry: 1,
    queryFn: async () => {
      if (song.apple) return song.apple;
      const data = await appleSearch(song.artist + " " + song.title);
      return (
        data.find(
          (x) =>
            key(x) === key(song) &&
            (!song.duration ||
              Math.abs((x.duration || 0) - song.duration) <= 2),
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
    youtube.current?.pauseVideo();
    el.current?.pause();
    el.current?.removeAttribute("src");
    el.current?.load();
    tick(0);
    length(0);
    fail("");
    load(false);
    setQueue([t]);
    setPos(0);
    show({ ...t, video: undefined });
    expand("Apple Music");
  }
  const el = useRef<HTMLAudioElement>(null);
  const seq = useRef(0);
  const youtube = useRef<YouTubeControls | null>(null);
  const [videoRun, setVideoRun] = useState(0);
  const logged = useRef(0);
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
  const hasSong = !!song;
  const mini = !!song?.video && !mode;
  const endedVideo = useRef(false);
  useEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    if (dialog.open && dialog.matches(":modal") !== !!mode) dialog.close();
    if (mode && !dialog.open) dialog.showModal();
    else if (mini && !dialog.open) dialog.show();
    else if (!mode && !mini) dialog.close();
  }, [mode, mini, hasSong]);
  const close = useCallback(() => {
    seq.current++;
    youtube.current?.pauseVideo();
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
    if (song?.video) {
      if (error || !youtube.current || endedVideo.current) return;
      const target = Math.max(0, Math.min(duration, t));
      youtube.current?.seekTo(target, true);
      tick(target);
      return;
    }
    const a = el.current!;
    if (Number.isFinite(a.duration)) {
      a.currentTime = Math.max(0, Math.min(a.duration, t));
      tick(a.currentTime);
    }
  }
  async function start(
    t: Track,
    rows: Track[],
    i: number,
    previewOnly = false,
  ) {
    if (mode === "Apple Music") expand("Текст");
    const n = ++seq.current,
      a = el.current!;
    youtube.current?.pauseVideo();
    a.pause();
    run(false);
    a.removeAttribute("src");
    a.load();
    setQueue(rows);
    setPos(i);
    endedVideo.current = false;
    show({ ...t, video: undefined });
    load(true);
    tick(0);
    length(0);
    fail("");
    const local = localFiles.get(recordingKey(t));
    const base = local
      ? {
          ...t,
          video: undefined,
          local: true,
          full: local.url,
          fileId: local.id,
        }
      : await resolveTrack(t);
    if (n !== seq.current) return;
    const r = previewOnly
      ? { ...base, video: undefined }
      : await withYouTube(base);
    if (n !== seq.current) return;
    show(r);
    if (r.video) {
      setVideoRun(n);
      length(r.video.duration);
      if (!mode || mode === "Apple Music" || mode === "YouTube")
        expand("Текст");
      return;
    }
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
    if (!r.local) void remember(r, n);
  }
  async function remember(t: Track, n: number) {
    if (logged.current === n || seq.current !== n) return;
    logged.current = n;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (n === seq.current && session && session.user.id === user?.id) {
      const uid = session.user.id;
      rememberRelease(uid, t);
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
    if (song.video && !error) {
      if (endedVideo.current) {
        void start(song, queue, pos);
        return;
      }
      if (running) youtube.current?.pauseVideo();
      else youtube.current?.playVideo();
      return;
    }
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
      if (song?.video) {
        void start(song, queue, pos);
        return;
      }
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
    !!song &&
    (recordingKey(song) === recordingKey(t) ||
      (!!queue[pos] && recordingKey(queue[pos]) === recordingKey(t)));
  function play(t: Track, rows: Track[]) {
    if (same(t) && !error && (song?.video || el.current?.src)) {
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
        disabled={!!error || !duration}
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
  function setVolume(value: number) {
    el.current!.volume = value;
    youtube.current?.setVolume(Math.round(value * 100));
    level(value);
  }
  const vol = (
    <div className="rxVol">
      <button title="Звук" onClick={() => setVolume(volume ? 0 : 1)}>
        {volume ? <Volume2 /> : <VolumeX />}
      </button>
      <input
        aria-label="Громкость"
        type="range"
        max="1"
        step=".01"
        style={{ backgroundSize: volume * 100 + "% 100%" }}
        value={volume}
        onChange={(e) => setVolume(+e.target.value)}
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
                : song?.video
                  ? "YouTube"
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
          if (!same(t) || error || !running) play(t, rows);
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
        onSeeked={(e) => !song?.video && tick(e.currentTarget.currentTime)}
        onTimeUpdate={(e) => !song?.video && tick(e.currentTarget.currentTime)}
        onDurationChange={(e) =>
          !song?.video &&
          length(
            Number.isFinite(e.currentTarget.duration)
              ? e.currentTarget.duration
              : 0,
          )
        }
        onPlaying={() => {
          if (song?.video) return;
          run(true);
          load(false);
        }}
        onPause={(e) => {
          if (song?.video) return;
          run(false);
          tick(e.currentTarget.currentTime);
        }}
        onEnded={() => !song?.video && step(1, true)}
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
          <dialog
            ref={modal}
            className={mini ? "rxMini" : ""}
            onCancel={(event) => {
              event.preventDefault();
              expand("");
            }}
          >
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
                {song.video ? (
                  <YouTubePlayback
                    key={videoRun}
                    video={song.video}
                    volume={volume}
                    controls={youtube}
                    onFrame={(seconds, total, state) => {
                      if (videoRun !== seq.current) return;
                      tick(seconds);
                      length(total);
                      run(state === 1);
                      load(false);
                      if (state === 1) void remember(song, videoRun);
                    }}
                    onEnd={() => {
                      if (videoRun !== seq.current) return;
                      run(false);
                      endedVideo.current = true;
                      step(1, true);
                    }}
                    onFailure={(message) => {
                      if (videoRun !== seq.current) return;
                      run(false);
                      load(false);
                      if (song.preview && logged.current !== videoRun) {
                        toast.info(
                          "YouTube недоступен. Включаем превью этой записи.",
                        );
                        void start(song, queue, pos, true);
                      } else fail(message);
                    }}
                  />
                ) : (
                  <div className="rxArt">{cover}</div>
                )}
                {meta}
                {bar}
                {transport}
                {song.video && (
                  <a
                    className="rxVideoLink"
                    href={"https://www.youtube.com/watch?v=" + song.video.id}
                    target="_blank"
                    rel="noreferrer"
                  >
                    YouTube · {song.video.channel} · {song.video.title}
                  </a>
                )}
                {error && (
                  <p role="alert" className="rxPlaybackError">
                    {error}
                  </p>
                )}
                <div className="rxSources">
                  {song.video && song.preview && (
                    <button onClick={() => start(song, queue, pos, true)}>
                      Превью
                    </button>
                  )}
                  {!song.local && (
                    <button
                      aria-pressed={mode === "YouTube"}
                      onClick={() => expand("YouTube")}
                    >
                      <Search />
                      Найти на YouTube
                    </button>
                  )}
                  {owner && (
                    <button
                      aria-pressed={mode === "Apple Music"}
                      onClick={() => {
                        applePlayer(song);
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
                      const old = localFiles.get(recordingKey(song));
                      if (old) URL.revokeObjectURL(old.url);
                      localFiles.set(recordingKey(song), {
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
                ) : mode === "YouTube" ? (
                  <MusicFinder
                    compact
                    key={"youtube-" + recordingKey(song)}
                    initialFilter="YouTube"
                    initial={song.artist + " " + song.title}
                  />
                ) : mode === "Поиск" ? (
                  <MusicFinder compact />
                ) : mode === "Текст" ? (
                  !song.video && !song.full && !song.preview && loading ? (
                    <p>{error || "Загружаем трек…"}</p>
                  ) : song.full && !duration ? (
                    <p>{error || "Определяем длительность…"}</p>
                  ) : (
                    <Words
                      key={
                        key(song) +
                        (song.video?.id || song.full || song.preview || "")
                      }
                      videoTime={song.video ? time : undefined}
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
