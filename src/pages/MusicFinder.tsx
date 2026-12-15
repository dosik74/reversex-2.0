import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MusicCover } from "./MusicCover";
import { Mic2, ListEnd, Play, Pause, Search, X } from "lucide-react";
import { useDeck } from "./deckContext";
import { search, appleSearch, audius, Track, norm } from "./musicSource";

export function MusicFinder({
  initial = "",
  onSelect,
  compact = false,
}: {
  initial?: string;
  onSelect?: (t: Track) => void;
  compact?: boolean;
}) {
  const [draft, type] = useState(initial);
  const [q, query] = useState(initial);
  const [filter, choose] = useState("Все");
  const deck = useDeck();
  useEffect(() => {
    const id = setTimeout(() => query(draft.trim()), 350);
    return () => clearTimeout(id);
  }, [draft]);
  const options = { enabled: q.length >= 2, staleTime: 180000, retry: 1 };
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
  const results = [dz, am, au];
  const pending = results.some((r) => r.isFetching);
  const map = new Map<string, Track>();
  for (const t of [
    ...(dz.data || []),
    ...(am.data || []),
    ...(au.data || []),
  ]) {
    const base = norm(t.artist) + "/" + norm(t.title);
    const candidate = map.get(base);
    const k =
      candidate?.duration &&
      t.duration &&
      Math.abs(candidate.duration - t.duration) > 2
        ? base + "/" + t.duration
        : base;
    const prior = map.get(k);
    if (!prior) map.set(k, t);
    else if (t.apple && !prior.apple) map.set(k, { ...prior, apple: t.apple });
    else if (t.full && !prior.full) map.set(k, { ...prior, ...t });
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
  const rows = Array.from(map.values())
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
        {["Все", "Целиком", "Apple Music"].map((x) => (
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
          <div className="rxHits">
            {rows.map((t) => (
              <div className="rxHit" key={t.artist + t.title + t.duration}>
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
                  <b>{t.title}</b>
                  <small>
                    {t.artist} ·{" "}
                    {t.full ? "Целиком" : t.preview ? "Превью" : "Нет аудио"}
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
