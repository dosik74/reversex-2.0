import { MusicCover } from "./MusicCover";
import { MusicFinder } from "./MusicFinder";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowUpRight,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Mic2,
  Headphones,
  ListPlus,
  ListEnd,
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

import {
  Track,
  key,
  address,
  search,
  request,
  audius,
  resolveTrack,
  releaseFor,
  rememberRelease,
} from "./musicSource";
import { useDeck } from "./deckContext";
type Entry = Omit<Track, "id"> & {
  id: string;
  rating: number | null;
  status: string | null;
  played_at: string | null;
};
type List = { id: string; name: string; tracks: string[] };
type Chart = keyof typeof charts;
async function catalog(
  tab: string,
  chart: Chart,
  genre: string,
  q: string,
): Promise<Track[]> {
  if (tab === "Обзор") return request("chart=deezer").catch(() => audius(""));
  if (tab === "Целиком") return audius(q);
  if (tab === "Артист") {
    const sets = await Promise.allSettled([audius(q), search(q)]);
    if (sets.every((s) => s.status === "rejected")) throw Error();
    const all = sets
      .flatMap((s) => (s.status === "fulfilled" ? s.value : []))
      .filter((t) => t.artist.toLowerCase() === q.toLowerCase());
    return all.filter((t, i) => all.findIndex((r) => key(r) === key(t)) === i);
  }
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
  return {
    tracks: (tracks.data as Entry[]).map((t) => releaseFor(uid, t)),
    lists: lists.data as List[],
  };
}
const sections = ["Слушаю", "На потом", "Мои оценки", "История", "Все треки"];
export default function MusicPage() {
  const [uid, user] = useState("");
  const deck = useDeck();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const q = params.get("q") || "";
  const tab =
    pathname === "/lists/music"
      ? "Моя музыка"
      : pathname === "/music/artist"
        ? "Артист"
        : pathname === "/music/track"
          ? "Трек"
          : params.get("tab") || "Обзор";
  const home = tab === "Обзор";
  const rail = useRef<HTMLDivElement>(null);
  function go(x: string, term = q) {
    navigate(
      x === "Моя музыка"
        ? "/lists/music"
        : "/music?" + new URLSearchParams({ tab: x, q: term }),
    );
  }
  const artist = params.get("artist") || "",
    trackTitle = params.get("title") || "";
  const detail = useQuery({
    queryKey: [
      "music-detail",
      params.get("id"),
      artist,
      trackTitle,
      params.get("source"),
      params.get("duration"),
      params.get("album"),
    ],
    enabled: tab === "Трек",
    queryFn: () =>
      resolveTrack({
        artist,
        title: trackTitle,
        aid:
          params.get("source") === "audius"
            ? params.get("id") || undefined
            : undefined,
        youtubeId:
          params.get("source") === "youtube"
            ? params.get("id") || undefined
            : undefined,
        appleId:
          params.get("source") === "apple"
            ? params.get("id") || undefined
            : undefined,
        id:
          params.get("source") === "deezer"
            ? Number(params.get("id")) || undefined
            : undefined,
        duration: Number(params.get("duration")) || undefined,
        album: params.get("album") || undefined,
      }),
  });
  const single = detail.data;
  const artistURL = (artist: string) =>
    "/music/artist?q=" + encodeURIComponent(artist);

  const [chart, choose] = useState<Chart>("deezer");
  const [genre, pick] = useState("Дримкор");
  const section = params.get("list") || sections[0];
  const show = (list: string) =>
    navigate("/lists/music?list=" + encodeURIComponent(list), {
      replace: true,
    });

  const [draft, type] = useState(q);
  useEffect(() => type(q), [q]);
  const [name, rename] = useState("");
  const [selected, select] = useState<Track>();
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const personal = tab === "Моя музыка";
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, session) =>
      user(session?.user.id || ""),
    );
    return () => {
      data.subscription.unsubscribe();
    };
  }, []);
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
    queryKey: ["music", tab, chart, genre, q, artist],
    queryFn: () =>
      catalog(
        tab === "Трек" ? "Артист" : tab,
        chart,
        genre,
        tab === "Трек" ? artist : q,
      ),
    enabled: !personal && tab !== "Поиск",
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
  const featured = useQuery<Track[]>({
    queryKey: ["music", "synced"],
    enabled: home,
    queryFn: () => request("audius=&synced=1"),
    staleTime: 600000,
    retry: 1,
  });
  const collection = featured.data || [];
  const first = collection[0];
  function sing(t: Track) {
    if (deck.isPlaying(t)) deck.play(t, collection);
    else deck.lyrics(t, collection);
  }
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
    rememberRelease(uid, t);
    return data as Entry;
  }
  async function mutate(action: () => Promise<unknown>, vote = false) {
    setBusy(true);
    try {
      await action();
      await Promise.all(
        ["music-library", "music-playlists"].map((k) =>
          client.invalidateQueries({ queryKey: [k, uid] }),
        ),
      );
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
    if (!l.tracks.includes(entry.id)) rememberRelease(uid, t);
    const ids = l.tracks.includes(entry.id)
      ? l.tracks.filter((id) => id !== entry.id)
      : [...l.tracks, entry.id];
    const { error } = await supabase
      .from("music_lists")
      .update({ tracks: ids })
      .eq("id", l.id);
    if (error) throw error;
  }
  function play(t: Track) {
    deck.play(
      t,
      t === single ? [t, ...rows.filter((r) => key(r) !== key(t))] : rows,
    );
  }
  function open(t: Track) {
    select(t);
    rename("");
    dialog.current?.showModal();
  }
  const { isPlaying } = deck;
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
          <h1>
            <AudioLines /> Music{deck.premium && <span>Premium</span>}
          </h1>
          <nav>
            {["Обзор", "Чарты", "Жанры", "Целиком", "Моя музыка", "Поиск"].map(
              (x) => (
                <button
                  key={x}
                  aria-pressed={tab === x}
                  onClick={() => go(x, x === "Поиск" ? q : "")}
                >
                  {x}
                </button>
              ),
            )}
          </nav>
          {tab !== "Поиск" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) {
                  go(tab === "Целиком" ? "Целиком" : "Поиск", draft.trim());
                }
              }}
            >
              <input
                aria-label="Поиск музыки"
                placeholder="Найти трек"
                value={draft}
                onChange={(e) => type(e.target.value)}
                maxLength={150}
              />
              <button aria-label="Найти">
                <Search />
              </button>
            </form>
          )}
        </div>
      </header>
      {personal && (
        <div className="mxTop">
          <Link to="/lists">
            Все списки ReversX <ArrowUpRight />
          </Link>
          <button onClick={deck.openFiles}>
            <FolderOpen /> Свои файлы
          </button>
        </div>
      )}
      {tab === "Целиком" && (
        <div className="mxFilters">
          <a href="https://audius.co" target="_blank" rel="noreferrer">
            Полные треки · Audius <ArrowUpRight />
          </a>
          {q && (
            <button
              onClick={() => {
                type("");
                go("Целиком", "");
              }}
            >
              Популярное за неделю
            </button>
          )}
        </div>
      )}
      {tab === "Поиск" ? (
        <MusicFinder key={q} initial={q} onSelect={open} />
      ) : (
        <>
          {home && (
            <>
              <section className="mxFeature">
                <img src="/music-hero.png" alt="" />
                <div>
                  {first && (
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href="https://audius.co"
                    >
                      Audius <ArrowUpRight />
                    </a>
                  )}
                  <h2>
                    {first || featured.isLoading ? (
                      <>
                        Музыка
                        <br />с текстом
                      </>
                    ) : (
                      <>
                        В центре
                        <br />
                        внимания
                      </>
                    )}
                    <span>.</span>
                  </h2>
                  <div className="mxActions">
                    <button
                      disabled={!first && (featured.isLoading || !leader)}
                      onClick={() => (first ? sing(first) : play(leader))}
                    >
                      {(first || leader) && isPlaying(first || leader) ? (
                        <>
                          <Pause /> Пауза
                        </>
                      ) : (
                        <>
                          <Play /> Слушать
                        </>
                      )}
                    </button>
                    <button
                      title="Выберите аудиофайлы с устройства"
                      onClick={deck.openFiles}
                    >
                      <FolderOpen /> Свои файлы
                    </button>
                  </div>
                </div>
              </section>
              {first && (
                <section className="mxTrending">
                  <div className="mxTop">
                    <h2>Синхронный текст</h2>
                    <div className="mxActions">
                      {[-1, 1].map((d) => (
                        <button
                          key={d}
                          aria-label={d < 0 ? "Назад" : "Вперёд"}
                          onClick={() =>
                            rail.current?.scrollBy({
                              left: d * rail.current.clientWidth * 0.84,
                              behavior: "smooth",
                            })
                          }
                        >
                          {d < 0 ? <ChevronLeft /> : <ChevronRight />}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mxRail" ref={rail}>
                    {collection.map((t) => (
                      <div key={t.aid}>
                        <button
                          aria-label={"Слушать " + t.title}
                          onClick={() => sing(t)}
                          aria-pressed={isPlaying(t)}
                        >
                          <MusicCover src={t.cover} />
                          <span>{isPlaying(t) ? <Pause /> : <Play />}</span>
                        </button>
                        <Link to={address(t)}>{t.title}</Link>
                        <Link to={artistURL(t.artist)}>{t.artist}</Link>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
          {tab === "Трек" && detail.isLoading && <p>Загружаем трек…</p>}
          {tab === "Трек" && single && (
            <section className="mxHero">
              <div className="mxDisc">
                <div>
                  <MusicCover src={single.cover} />
                </div>
              </div>
              <div className="mxInfo">
                <Link
                  style={{ width: "fit-content", padding: 0 }}
                  to={artistURL(artist)}
                >
                  {artist}
                  <ArrowUpRight />
                </Link>
                <h2>{single.title}</h2>
                <small>
                  {single.album}{" "}
                  {single.duration &&
                    Math.floor(single.duration / 60) +
                      ":" +
                      String(single.duration % 60).padStart(2, "0")}
                </small>
                <br />
                <button onClick={() => play(single)}>
                  {isPlaying(single) ? <Pause /> : <Play />}
                  {isPlaying(single) ? "Пауза" : "Слушать"}
                </button>
                <button onClick={() => deck.lyrics(single, [single])}>
                  <Mic2 />
                  Текст
                </button>
                <button onClick={() => open(single)}>
                  Оценить / сохранить
                </button>
                <button onClick={() => deck.add(single)}>В очередь</button>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(location.href);
                      toast.success("Ссылка скопирована");
                    } catch {
                      toast.error("Скопируйте адрес из браузера");
                    }
                  }}
                >
                  Поделиться
                </button>
              </div>
            </section>
          )}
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
              <div className="mxDisc">
                <div>
                  <MusicCover src={leader.cover} />
                </div>
              </div>
              <div className="mxInfo">
                <strong>№ 1 &nbsp; / &nbsp; {title}</strong>
                <h2>{leader.title}</h2>
                <p>{leader.artist}</p>
                <button onClick={() => play(leader)}>
                  {isPlaying(leader) ? <Pause /> : <Play />}
                  {isPlaying(leader) ? "Пауза" : "Слушать"}
                </button>
                <button onClick={() => open(leader)}>
                  <ListPlus /> В список
                </button>
              </div>
            </section>
          )}
          <div className="mxTop">
            <h2>
              {home
                ? "Популярные треки"
                : tab === "Трек"
                  ? "Ещё от " + artist
                  : tab === "Целиком" && !q
                    ? "Популярное за неделю"
                    : title}
            </h2>
            {leader && tab !== "Чарты" && (
              <button onClick={() => play(leader)}>
                {isPlaying(leader) ? (
                  <>
                    <Pause /> Пауза
                  </>
                ) : (
                  <>
                    <Play /> Слушать
                  </>
                )}
              </button>
            )}
            {tab === "Чарты" &&
              (chart === "site" ? (
                <small>
                  Средняя оценка · при равенстве решает число голосов
                </small>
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
            <button
              onClick={() => (personal ? lib.refetch() : results.refetch())}
            >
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
                <div
                  className="mxRow"
                  data-playing={isPlaying(t)}
                  key={key(t) + i}
                >
                  <span>{tab === "Чарты" ? t.rank || i + 1 : i + 1}</span>
                  <button
                    className="mxPlay"
                    aria-label={"Слушать " + t.title}
                    onClick={() => play(t)}
                  >
                    {t.cover && <MusicCover src={t.cover} />}
                    {isPlaying(t) ? <Pause /> : <Play />}
                  </button>
                  <Link className="mxName" to={address(t)}>
                    <b>{t.title}</b>
                    <small>
                      {t.artist}
                      {t.full
                        ? " · Audius"
                        : t.duration
                          ? " · " +
                            Math.floor(t.duration / 60) +
                            ":" +
                            String(t.duration % 60).padStart(2, "0")
                          : ""}
                    </small>
                  </Link>
                  <small className="mxTime">
                    {t.duration
                      ? Math.floor(t.duration / 60) +
                        ":" +
                        String(t.duration % 60).padStart(2, "0")
                      : ""}
                  </small>
                  <button
                    title="Открыть текст"
                    onClick={() => deck.lyrics(t, rows)}
                  >
                    <Mic2 />
                  </button>
                  <button
                    className="mxEnqueue"
                    title="В конец очереди"
                    onClick={() => deck.add(t)}
                  >
                    <ListEnd />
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
        </>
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
            <button
              onClick={() => {
                dialog.current?.close();
                deck.lyrics(selected, [selected]);
              }}
            >
              <Mic2 /> Слушать с текстом
            </button>
            {deck.premium && (
              <button
                onClick={() => {
                  dialog.current?.close();
                  deck.applePlayer(selected);
                }}
              >
                Слушать через Apple Music
              </button>
            )}
            <Link
              to={artistURL(selected.artist)}
              onClick={() => dialog.current?.close()}
            >
              {selected.artist}
              <ArrowUpRight />
            </Link>
            <Link
              to={address(selected)}
              onClick={() => dialog.current?.close()}
            >
              Страница трека
            </Link>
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
