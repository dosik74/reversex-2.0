import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MusicCover } from "./MusicCover";
import { Mic2, ListEnd, Play, Pause, Search, X } from "lucide-react";
import { useDeck } from "./deckContext";
import {
  search,
  searchYouTube,
  appleSearch,
  audius,
  Track,
  norm,
  recordingKey,
  key,
} from "./musicSource";

export function MusicFinder({
  initial = "",
  initialFilter = "Все",
  onSelect,
  compact = false,
}: {
  initial?: string;
  initialFilter?: string;
  onSelect?: (t: Track) => void;
  compact?: boolean;
}) {
  const [draft, type] = useState(initial);
  const [q, query] = useState(initial);
  const [filter, choose] = useState(initialFilter);
  const deck = useDeck();
  useEffect(() => {
    const id = setTimeout(() => query(draft.trim()), 350);
    return () => clearTimeout(id);
  }, [draft]);
  const direct = filter === "YouTube";
  const options = {
    enabled: !direct && q.length >= 2,
    staleTime: 180000,
    retry: 1,
  };
  const dz = useQuery({
    ...options,
    queryKey: ["finder", "dz", q],
    queryFn: () => search(q),
  });
  const am = useQuery({
    ...options,
    queryKey: ["finder", "apple", q],
    queryFn: () => appleSearch(q),
  });
  const au = useQuery({
    ...options,
    queryKey: ["finder", "audius", q],
    queryFn: () => audius(q),
  });
  const yt = useQuery({
    ...options,
    enabled: direct && q.length >= 2,
    queryKey: ["finder", "yt", q],
    queryFn: () => searchYouTube(q),
  });
  const results = direct ? [yt] : [dz, am, au];
  const pending = results.some((r) => r.isFetching);
  const map = new Map<string, Track>();
  for (const t of [
    ...(dz.data || []),
    ...(am.data || []),
    ...(au.data || []),
  ]) {
    const twin = Array.from(map.values()).find(
      (r) =>
        !r.full &&
        !t.full &&
        key(r) === key(t) &&
        r.album === t.album &&
        Math.abs((r.duration || 0) - (t.duration || 0)) <= 2,
    );
    if (!twin) map.set(recordingKey(t), t);
    else if (t.apple && !twin.apple)
      map.set(recordingKey(twin), { ...twin, apple: t.apple });
  }
  const words = q.toLowerCase().split(/\s+/).map(norm).filter(Boolean);
  const score = (t: Track) => {
    const text = norm(t.artist + t.title + (t.album || ""));
    return (
      words.filter((w) => text.includes(w)).length * 10 +
      Number(!!t.full) * 2 +
      Number(
        [norm(t.artist + t.title), norm(t.title + t.artist)].includes(norm(q)),
      ) *
        30 +
      Number(norm(t.artist) === norm(q)) * 6 +
      Number(norm(t.title) === norm(q)) * 4 +
      Number(!!t.apple)
    );
  };
  const rows = direct
    ? yt.data || []
    : Array.from(map.values())
        .filter(
          (t) => filter === "Все" || (filter === "Целиком" ? t.full : t.apple),
        )
        .sort((a, b) => score(b) - score(a));
  return (
    <div className={"rxFind " + (compact ? "rxCompact" : "")}>
      <div className="rxInput">
        <Search />
        <input
          autoFocus
          type="text"
          value={draft}
          onChange={(e) => type(e.target.value)}
          aria-label="Найти песню"
          maxLength={150}
          placeholder="Песня, исполнитель или альбом"
        />
        {draft && (
          <button aria-label="Очистить" onClick={() => type("")}>
            <X />
          </button>
        )}
      </div>
      <div className="rxOptions">
        {["Все", "YouTube", "Целиком", "Apple Music"].map((x) => (
          <button key={x} aria-pressed={filter === x} onClick={() => choose(x)}>
            {x}
          </button>
        ))}
      </div>
      {q.length < 2 ? (
        <p>Введите хотя бы две буквы</p>
      ) : (
        <>
          {pending && <small role="status">Ищем записи…</small>}
          {!pending && results.some((x) => x.isError) && (
            <button
              onClick={() =>
                results
                  .filter((x) => x.isError)
                  .forEach((x) => void x.refetch())
              }
            >
              Часть источников недоступна · Повторить
            </button>
          )}
          {!rows.length && !pending && (
            <p>
              {results.every((r) => r.isError)
                ? "Сервисы поиска недоступны"
                : filter === "Целиком"
                  ? "В Audius нет полной записи. Проверьте Apple Music."
                  : "Совпадений нет"}
            </p>
          )}
          {!compact && !direct && (
            <small>
              Ищем совпадение на YouTube по названию, исполнителю и
              длительности. Для части песен доступно только превью.
            </small>
          )}
          <div className="rxHits">
            {rows.map((t) => (
              <div className="rxHit" key={recordingKey(t)}>
                <button
                  title={"Слушать " + t.title}
                  onClick={() => deck.play(t, rows)}
                >
                  <MusicCover src={t.cover} />
                  {deck.isPlaying(t) ? <Pause /> : <Play />}
                </button>
                <button
                  className="rxHitName"
                  onClick={() => (onSelect ? onSelect(t) : deck.play(t, rows))}
                >
                  <b>{t.video ? t.video.title : t.title}</b>
                  <small>
                    {t.video?.channel || t.artist} ·{" "}
                    {t.video
                      ? "YouTube"
                      : t.full
                        ? "Audius"
                        : t.album || "Поиск на YouTube"}
                    {t.duration
                      ? " · " +
                        Math.floor(t.duration / 60) +
                        ":" +
                        String(t.duration % 60).padStart(2, "0")
                      : ""}
                  </small>
                </button>
                {t.apple && deck.premium && (
                  <button className="rxAM" onClick={() => deck.applePlayer(t)}>
                    Apple Music
                  </button>
                )}
                <button
                  title="Слушать с текстом"
                  onClick={() => deck.lyrics(t, rows)}
                >
                  <Mic2 />
                </button>
                <button title="В очередь" onClick={() => deck.add(t)}>
                  <ListEnd />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
