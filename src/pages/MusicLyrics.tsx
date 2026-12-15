import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileUp } from "lucide-react";
import { toast } from "sonner";
import { key, request, type Track } from "./musicSource";
import { activeLine, lrcFile, parseLrc } from "./musicTiming";

type Lyrics = {
  source: string;
  synced?: string;
  plain?: string;
  instrumental?: boolean;
  copyright?: string;
  tracking?: string;
};

function read(name: string) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
function write(name: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    toast.warning("Настройки сохранятся только до закрытия текста");
  }
}

export function Words({
  song,
  audio,
  videoTime,
  seek,
}: {
  song: Track;
  audio: RefObject<HTMLAudioElement>;
  videoTime?: number;
  seek: (t: number) => void;
}) {
  const id =
    key(song) +
    ":" +
    (song.local
      ? song.fileId
      : song.video?.id ||
        song.aid ||
        song.id ||
        song.preview?.split("?")[0] ||
        "");
  const complete = !!(song.full || song.video);
  const storage = "rx-offset-2:" + id;
  const fileKey = "rx-lrc:" + id;
  const [custom, setCustom] = useState(() => read(fileKey));
  const [manual, update] = useState<number | null>(() => {
    const raw =
      read(storage) ??
      (song.local ? read("rx-offset-2:" + key(song) + ":file") : null);
    return raw !== null && Number.isFinite(+raw) ? +raw : null;
  });
  const [binding, bind] = useState(false);
  function setOffset(value: number | null) {
    update(value);
    bind(false);
    write(storage, value === null ? null : String(value));
    if (song.local) write("rx-offset-2:" + key(song) + ":file", null);
  }
  function replace(text: string | null) {
    write(fileKey, text);
    setCustom(text);
    setOffset(null);
  }
  const result = useQuery<Lyrics | null>({
    queryKey: ["lyrics", song.artist, song.title, song.album, song.duration],
    enabled: !custom && !!song.artist,
    retry: 1,
    staleTime: 3600000,
    queryFn: () =>
      request(
        "lyrics=1&" +
          new URLSearchParams({
            artist: song.artist,
            title: song.title,
            album: song.album || "",
            duration: String(song.duration || 0),
          }),
      ),
  });
  const data: Lyrics | null = custom
    ? { source: "Мой LRC", synced: custom }
    : result.data;
  const lines = useMemo(() => parseLrc(data?.synced || ""), [data?.synced]);
  const recognition = useQuery<{ offset: number | null }>({
    queryKey: ["previewOffset", song.id, song.preview?.split("?")[0]],
    enabled:
      !complete &&
      !!song.preview &&
      typeof song.id === "number" &&
      manual === null &&
      !custom,
    queryFn: () => request("offset=" + song.id),
    retry: false,
    staleTime: 86400000,
  });
  const offset = binding
    ? null
    : (manual ?? (complete || custom ? 0 : (recognition.data?.offset ?? null)));
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [index, highlight] = useState(-1);
  useEffect(() => {
    if (song.video) return;
    const media = audio.current;
    if (!media) return;
    let frame = 0;
    let last = -2;
    function sync() {
      const i =
        offset === null || media.ended
          ? -1
          : activeLine(lines, media.currentTime + offset);
      if (last !== i) {
        last = i;
        highlight(i);
      }
    }
    function loop() {
      cancelAnimationFrame(frame);
      sync();
      if (!media.paused && !media.ended) frame = requestAnimationFrame(loop);
    }
    const events = [
      "playing",
      "pause",
      "seeking",
      "seeked",
      "timeupdate",
      "ended",
      "ratechange",
    ];
    events.forEach((event) => media.addEventListener(event, loop));
    loop();
    return () => {
      cancelAnimationFrame(frame);
      events.forEach((event) => media.removeEventListener(event, loop));
    };
  }, [lines, audio, offset, song.video]);
  const current =
    videoTime !== undefined && offset !== null
      ? activeLine(lines, videoTime + offset)
      : index;
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("[aria-current=true]");
    if (box.current && (el || current < 0))
      box.current.scrollTo({
        top: el ? el.offsetTop - box.current.clientHeight * 0.36 : 0,
        behavior:
          matchMedia("(prefers-reduced-motion: reduce)").matches || !el
            ? "instant"
            : "smooth",
      });
  }, [current, lines]);
  function download(timed: boolean) {
    const text = timed
      ? lrcFile(lines, complete ? (offset ?? 0) : 0)
      : data.plain || lines.map((l) => l.text).join("\n");
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      [song.artist, song.title].filter(Boolean).join(" - ") +
      (timed ? ".lrc" : ".txt");
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <>
      <div className="rxLyricTools">
        <span>{data?.source}</span>
        <input
          hidden
          ref={input}
          type="file"
          accept=".lrc,.txt"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 500000) throw Error();
              const text = await file.text();
              if (!parseLrc(text).some((l) => l.text)) throw Error();
              replace(text);
            } catch {
              toast.error("Нужен LRC с временными метками до 500 КБ");
            }
          }}
        />
        <button onClick={() => input.current?.click()}>
          <FileUp />
          Загрузить LRC
        </button>
        {custom && <button onClick={() => replace(null)}>Удалить LRC</button>}
        {data?.source !== "Musixmatch" && (
          <>
            {lines.length > 0 && (
              <button onClick={() => download(true)}>
                <Download />
                LRC
              </button>
            )}
            {(!!data?.plain || !!lines.length) && (
              <button onClick={() => download(false)}>
                <Download />
                TXT
              </button>
            )}
          </>
        )}
      </div>
      {data?.copyright && <small>{data.copyright}</small>}
      {data?.tracking?.startsWith("https://") && (
        <img width="1" height="1" alt="" src={data.tracking} />
      )}
      {!custom && result.isLoading ? (
        <p>Ищем текст…</p>
      ) : !custom && result.isError ? (
        <button onClick={() => result.refetch()}>
          Повторить загрузку текста
        </button>
      ) : !lines.length ? (
        <div className="rxWords">
          {data?.instrumental
            ? "Инструментальная запись"
            : data?.plain ||
              "Текст для этой версии не найден. Можно загрузить свой LRC."}
        </div>
      ) : (
        <>
          <small>
            {offset === null ? (
              <>
                {recognition.isFetching && !binding
                  ? "Определяем начало фрагмента…"
                  : "Для привязки нажмите строку, которая звучит в превью."}
                {binding && <button onClick={() => bind(false)}>Отмена</button>}
              </>
            ) : (
              <>
                <button onClick={() => setOffset(offset - 0.1)}>−0,1 с</button>
                {offset.toFixed(1)} с
                <button onClick={() => setOffset(offset + 0.1)}>+0,1 с</button>
                <button onClick={() => setOffset(null)}>Сброс</button>
                {!complete && (
                  <button onClick={() => bind(true)}>Привязать</button>
                )}
              </>
            )}
          </small>
          <div className="rxWords" ref={box}>
            {lines.map(
              (line, i) =>
                line.text && (
                  <button
                    key={i}
                    aria-current={current === i}
                    disabled={
                      offset !== null &&
                      !complete &&
                      (line.at < offset ||
                        line.at - offset > audio.current?.duration)
                    }
                    onClick={() =>
                      offset === null
                        ? setOffset(line.at - audio.current.currentTime)
                        : seek(line.at - offset)
                    }
                  >
                    {line.text}
                  </button>
                ),
            )}
          </div>
        </>
      )}
    </>
  );
}
