import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Disc3,
  Headphones,
  ListPlus,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Shuffle,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import supabase from "@/utils/supabase";
import { charts, genres } from "./musicCatalog";
import "./Music.css";

type Track = {
  title: string;
  artist: string;
  rank?: number;
  cover?: string;
  preview?: string;
  score?: number;
  votes?: number;
};
type Entry = Track & {
  id: string;
  rating: number | null;
  status: string | null;
  played_at: string | null;
};
type List = { id: string; name: string; tracks: string[] };
type Chart = keyof typeof charts;
const key = (t: Track) =>
  [t.artist, t.title].map((x) => x.trim().toLowerCase()).join("\x1f");
async function request(path: string) {
  const r = await fetch("/api/music?" + path);
  if (!r.ok) throw Error();
  return r.json();
}
const search = (q: string): Promise<Track[]> =>
  request("q=" + encodeURIComponent(q));
async function catalog(
  tab: string,
  chart: Chart,
  genre: string,
  q: string,
): Promise<Track[]> {
  if (tab === "Поиск") return search(q);
  if (tab === "Жанры") {
    const results = await Promise.allSettled(
      genres[genre].map((a) => search(a)),
    );
    const groups = results.flatMap((r, i) =>
      r.status === "fulfilled"
        ? [
            r.value.filter(
              (t) => t.artist.toLowerCase() === genres[genre][i].toLowerCase(),
            ),
          ]
        : [],
    );
    if (!groups.length) throw Error();
    return Array.from({ length: 10 }, (_, i) =>
      groups.flatMap((g) => (g[i] ? [g[i]] : [])),
    ).flat();
  }
  if (chart === "site") {
    const { data, error } = await supabase.rpc("music_chart");
    if (error) throw error;
    return data;
  }
  if (chart === "vk" || chart === "yandex")
    return (await request("chart=ru"))[chart];
  return request("chart=" + chart);
}
async function library(uid: string) {
  const [tracks, lists] = await Promise.all([
    supabase
      .from("user_music")
      .select("*")
      .eq("user_id", uid)
      .order("played_at", { ascending: false, nullsFirst: false }),
    supabase.from("music_lists").select("*").eq("user_id", uid).order("name"),
  ]);
  if (tracks.error || lists.error) throw Error();
  return { tracks: tracks.data as Entry[], lists: lists.data as List[] };
}
const sections = ["Слушаю", "На потом", "Мои оценки", "История", "Все треки"];
export default function MusicPage() {
  const [uid, user] = useState("");
  const [tab, go] = useState("Чарты");
  const [chart, choose] = useState<Chart>("deezer");
  const [genre, pick] = useState("Дримкор");
  const [section, show] = useState(sections[0]);
  const [q, query] = useState("");
  const [draft, type] = useState("");
  const [name, rename] = useState("");
  const [selected, select] = useState<Track>();
  const [current, setCurrent] = useState<Track>();
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const token = useRef({ sequence: 0 }).current;
  const client = useQueryClient();
  const personal = tab === "Моя музыка";
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, session) =>
      user(session?.user.id || ""),
    );
    return () => {
      data.subscription.unsubscribe();
      token.sequence++;
    };
  }, [token]);
  const lib = useQuery({
    queryKey: ["music-library", uid],
    queryFn: () => library(uid),
    enabled: !!uid,
    retry: false,
  });
  const { tracks = [], lists = [] } = lib.data || {};
  const entries = new Map(tracks.map((t) => [key(t), t]));
  const list = lists.find((l) => l.id === section);
  const results = useQuery({
    queryKey: ["music", tab, chart, genre, q],
    queryFn: () => catalog(tab, chart, genre, q),
    enabled: !personal,
    staleTime: 60000,
    retry: 1,
  });
  const rows: Track[] = personal
    ? list
      ? list.tracks.flatMap((id) => tracks.filter((t) => t.id === id))
      : section === "Мои оценки"
        ? tracks.filter((t) => t.rating).sort((a, b) => b.rating! - a.rating!)
        : section === "История"
          ? tracks.filter((t) => t.played_at)
          : section === "Все треки"
            ? tracks
            : tracks.filter(
                (t) =>
                  t.status === (section === "Слушаю" ? "listening" : "later"),
              )
    : results.data || [];
  const leader = rows[0];
  const active = selected && entries.get(key(selected));
  async function save(t: Track, patch: Partial<Entry>) {
    const { data, error } = await supabase
      .from("user_music")
      .upsert(
        { user_id: uid, title: t.title, artist: t.artist, ...patch },
        { onConflict: "user_id,track_key" },
      )
      .select()
      .single();
    if (error) throw error;
    return data as Entry;
  }
  async function mutate(action: () => Promise<unknown>, vote = false) {
    setBusy(true);
    try {
      await action();
      await client.invalidateQueries({ queryKey: ["music-library", uid] });
      if (vote)
        await client.invalidateQueries({
          queryKey: ["music", "Чарты", "site"],
        });
    } catch {
      toast.error(
        "Не удалось сохранить изменения. Проверьте подключение к библиотеке.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    if (!name.trim()) return;
    const { data, error } = await supabase
      .from("music_lists")
      .insert({ user_id: uid, name: name.trim() })
      .select()
      .single();
    if (error?.code === "23505") {
      toast.error("Такой плейлист уже есть");
      return;
    }
    if (error) throw error;
    rename("");
    if (selected) await toggle(data, selected);
    else show(data.id);
  }
  async function toggle(l: List, t: Track) {
    const entry = entries.get(key(t)) || (await save(t, {}));
    const ids = l.tracks.includes(entry.id)
      ? l.tracks.filter((id) => id !== entry.id)
      : [...l.tracks, entry.id];
    const { error } = await supabase
      .from("music_lists")
      .update({ tracks: ids })
      .eq("id", l.id);
    if (error) throw error;
  }
  async function play(t: Track) {
    const n = ++token.sequence;
    const el = audio.current!;
    if (current && key(current) === key(t) && !el.paused) {
      el.pause();
      return;
    }
    el.pause();
    try {
      let match = t;
      if (!t.preview) {
        const found = await search(
          t.artist.split(/, | Featuring | & /i)[0] + " " + t.title,
        );
        const norm = (s: string) =>
          s
            .toLowerCase()
            .replace(/\s*\(feat.*$/i, "")
            .replace(/[^\p{L}\p{N}]/gu, "");
        match =
          found.find(
            (x) =>
              norm(x.title) === norm(t.title) &&
              norm(t.artist).includes(norm(x.artist)),
          ) || t;
      }
      if (n !== token.sequence) return;
      if (!match.preview) throw Error();
      setCurrent({ ...t, cover: match.cover });
      el.src = match.preview;
      await el.play();
      if (uid && n === token.sequence && !lib.isError)
        void mutate(() => save(t, { played_at: new Date().toISOString() }));
    } catch {
      if (n === token.sequence)
        toast.error("Превью недоступно. Откройте трек в музыкальном сервисе.");
    }
  }
  function open(t: Track) {
    select(t);
    rename("");
    dialog.current?.showModal();
  }
  const isPlaying = (t: Track) => playing && current && key(current) === key(t);
  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void mutate(create);
      }}
    >
      <input
        aria-label="Новый плейлист"
        maxLength={60}
        value={name}
        onChange={(e) => rename(e.target.value)}
        placeholder="Новый плейлист"
      />
      <button disabled={busy || !name.trim()} aria-label="Создать плейлист">
        <Plus />
      </button>
    </form>
  );
  const login = (
    <Link className="mxLogin" to="/auth">
      Войти, чтобы сохранять треки и ставить оценки
    </Link>
  );
  const title =
    tab === "Чарты"
      ? charts[chart][0]
      : personal
        ? list?.name || section
        : tab === "Жанры"
          ? genre
          : q;
  const error = personal ? lib.isError : results.isError;
  const waiting = personal ? lib.isLoading : results.isLoading;
  return (
    <div className="mxPage">
      <header>
        <div className="mxTop">
          <h1>Музыка</h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) {
                query(draft.trim());
                go("Поиск");
              }
            }}
          >
            <input
              aria-label="Поиск музыки"
              placeholder="Трек, артист или альбом"
              value={draft}
              onChange={(e) => type(e.target.value)}
              maxLength={150}
            />
            <button aria-label="Найти">
              <Search />
            </button>
          </form>
        </div>
        <nav>
          {["Чарты", "Жанры", "Моя музыка", ...(q ? ["Поиск"] : [])].map(
            (x) => (
              <button key={x} aria-pressed={tab === x} onClick={() => go(x)}>
                {x}
              </button>
            ),
          )}
        </nav>
      </header>
      <div className="mxFilters">
        {tab === "Чарты" &&
          (Object.keys(charts) as Chart[]).map((c) => (
            <button
              key={c}
              aria-pressed={chart === c}
              onClick={() => choose(c)}
            >
              {charts[c][0]}
            </button>
          ))}
        {tab === "Жанры" && (
          <>
            <button
              title="Случайный жанр"
              onClick={() => {
                const all = Object.keys(genres).filter((x) => x !== genre);
                pick(all[Math.floor(Math.random() * all.length)]);
              }}
            >
              <Shuffle /> Наугад
            </button>
            {Object.keys(genres).map((g) => (
              <button
                key={g}
                aria-pressed={genre === g}
                onClick={() => pick(g)}
              >
                {g}
              </button>
            ))}
          </>
        )}
        {personal && uid && (
          <>
            {sections.map((s) => (
              <button
                key={s}
                aria-pressed={section === s}
                onClick={() => show(s)}
              >
                {s}
              </button>
            ))}
            {lists.map((l) => (
              <button
                aria-pressed={section === l.id}
                key={l.id}
                onClick={() => show(l.id)}
              >
                <ListPlus />
                {l.name}
              </button>
            ))}
            {form}
          </>
        )}
      </div>
      {leader && tab === "Чарты" && (
        <section className="mxHero">
          <div className="mxDisc" style={{ transform: "translateY(-50%)" }}>
            <div>
              {leader.cover ? <img alt="" src={leader.cover} /> : <Disc3 />}
            </div>
          </div>
          <div className="mxInfo">
            <strong>№ 1 &nbsp; / &nbsp; {title}</strong>
            <h2>{leader.title}</h2>
            <p>{leader.artist}</p>
            <button onClick={() => play(leader)}>
              {isPlaying(leader) ? <Pause /> : <Play />}
              {isPlaying(leader) ? "Пауза" : "Превью"}
            </button>
            <button onClick={() => open(leader)}>
              <ListPlus /> В список
            </button>
          </div>
        </section>
      )}
      <div className="mxTop">
        <h2>{title}</h2>
        {tab === "Чарты" &&
          (chart === "site" ? (
            <small>Средняя оценка · при равенстве решает число голосов</small>
          ) : (
            <a href={charts[chart][2]} target="_blank" rel="noreferrer">
              {charts[chart][1]} <ArrowUpRight />
            </a>
          ))}
        {tab === "Жанры" && <small>{genres[genre].join(" · ")}</small>}
        {personal && list && (
          <button
            disabled={busy}
            onClick={() => {
              if (
                confirm(
                  "Удалить плейлист «" +
                    list.name +
                    "»? Треки останутся в библиотеке.",
                )
              )
                void mutate(async () => {
                  const { error } = await supabase
                    .from("music_lists")
                    .delete()
                    .eq("id", list.id);
                  if (error) throw error;
                  show(sections[0]);
                });
            }}
          >
            <Trash2 />
            Удалить
          </button>
        )}
      </div>
      {personal && !uid ? (
        login
      ) : waiting ? (
        <p role="status">Загружаем музыку…</p>
      ) : error ? (
        <button onClick={() => (personal ? lib.refetch() : results.refetch())}>
          Не удалось загрузить. Повторить
        </button>
      ) : !rows.length ? (
        <p>
          {personal
            ? "Здесь пока пусто. Выберите трек в поиске или чартах."
            : tab === "Чарты"
              ? "Поставьте первую оценку треку из поиска или другого чарта."
              : "Треки не найдены"}
        </p>
      ) : (
        rows.map((t, i) => {
          const rating = entries.get(key(t))?.rating;
          return (
            <div className="mxRow" key={key(t) + i}>
              <span>{tab === "Чарты" ? t.rank || i + 1 : i + 1}</span>
              <button
                className="mxPlay"
                aria-label={"Превью " + t.title}
                onClick={() => play(t)}
              >
                {t.cover && <img loading="lazy" src={t.cover} alt="" />}
                {isPlaying(t) ? <Pause /> : <Play />}
              </button>
              <button className="mxName" onClick={() => open(t)}>
                <b>{t.title}</b>
                <small>{t.artist}</small>
              </button>
              {t.votes && (
                <small>
                  {t.score} / 10
                  <br />
                  {t.votes} гол.
                </small>
              )}
              <button
                aria-label={"Оценить " + t.title}
                className={rating ? "mxRated" : ""}
                onClick={() => open(t)}
              >
                <Star />
                {rating}
              </button>
              <button
                aria-label={"В плейлист " + t.title}
                onClick={() => open(t)}
              >
                <ListPlus />
              </button>
            </div>
          );
        })
      )}
      <audio
        ref={audio}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        controls
        hidden={!current}
      />
      {current && (
        <aside>
          <Music2 />
          <b>
            {current.artist} · {current.title}
          </b>
          <button
            aria-label="Закрыть плеер"
            onClick={() => {
              token.sequence++;
              audio.current?.pause();
              setCurrent(undefined);
            }}
          >
            <X />
          </button>
        </aside>
      )}
      <dialog
        ref={dialog}
        onClose={() => {
          select(undefined);
          rename("");
        }}
      >
        {selected && (
          <>
            <div className="mxTop">
              <Headphones />
              <button
                aria-label="Закрыть"
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            <h2>{selected.title}</h2>
            <p>{selected.artist}</p>
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://open.spotify.com/search/" +
                encodeURIComponent(selected.artist + " " + selected.title)
              }
            >
              Найти в Spotify <ArrowUpRight />
            </a>
            {!uid ? (
              login
            ) : lib.isError ? (
              <p>Библиотека недоступна</p>
            ) : (
              <fieldset disabled={busy || lib.isLoading}>
                <h3>Моя оценка</h3>
                <div className="mxScale">
                  {Array.from({ length: 10 }, (_, i) => (
                    <button
                      key={i}
                      aria-pressed={active?.rating === i + 1}
                      onClick={() =>
                        mutate(
                          () =>
                            save(selected, {
                              rating: active?.rating === i + 1 ? null : i + 1,
                            }),
                          true,
                        )
                      }
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <div className="mxFilters">
                  {["listening", "later"].map((status, i) => (
                    <button
                      aria-pressed={active?.status === status}
                      key={status}
                      onClick={() =>
                        mutate(() =>
                          save(selected, {
                            status: active?.status === status ? null : status,
                          }),
                        )
                      }
                    >
                      {sections[i]}
                    </button>
                  ))}
                </div>
                <h3>Плейлисты</h3>
                {lists.map((l) => (
                  <label key={l.id}>
                    <input
                      type="checkbox"
                      checked={!!active && l.tracks.includes(active.id)}
                      onChange={() => mutate(() => toggle(l, selected))}
                    />
                    {l.name}
                  </label>
                ))}
                {form}
                {active?.played_at && (
                  <button
                    onClick={() =>
                      mutate(() => save(selected, { played_at: null }))
                    }
                  >
                    Убрать из истории
                  </button>
                )}
              </fieldset>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
