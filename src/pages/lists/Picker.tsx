import { ChoiceMenu } from '@/components/ui/ChoiceMenu';
import { Clapperboard, Film, Tv, Gamepad2, Layers3 } from 'lucide-react';
import { useDelayed } from './useDelayed';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronRight, Plus, Search } from 'lucide-react';
import { loadSeasons, seasonQuery, type Season } from '@/components/episodeSeasons';
import { code, identity, kinds, media, type Item, type Kind, type Media } from './data';
import { characters, poster, search, type Result } from './catalog';
import { Cover, Loading, Miss, Rating } from './Common';

type Choices = { items: Item[]; add: (item: Item) => void };

function Results({ rows, items, add, select }: { rows: Result[]; select?: boolean } & Choices) {
  const used = new Set(items.map(identity));
  return (
    <div className="results">
      {rows.map((e) => {
        const exists = !select && used.has(identity(e));
        return (
          <button key={identity(e)} className="pick" disabled={exists} onClick={() => add(e)}>
            <Cover item={e} />
            <span className="grow">
              <span className="pick-name">
                {e.kind === 'episode' && <b>{code(e)} </b>}
                {e.name}
              </span>
              {e.kind === 'title' && (
                <small>
                  {e.media === 'game' ? <Gamepad2 /> : e.media === 'series' ? <Tv /> : <Film />}
                  {media[e.media]}
                  {e.year && (
                    <>
                      <i />
                      {e.year}
                    </>
                  )}
                </small>
              )}
            </span>
            <Rating item={e} />
            <span className="pick-action">{select ? <ChevronRight /> : exists ? <Check /> : <Plus />}</span>
          </button>
        );
      })}
      {!rows.length && <p className="muted">Ничего не найдено</p>}
    </div>
  );
}

function EpisodeChoices({ show, season, ...props }: { show: Item; season: Season } & Choices) {
  const [number, setNumber] = useState('');
  const episodes = useQuery({ ...seasonQuery(show.id, season), retry: 1 });
  if (episodes.isError) return <Miss retry={episodes.refetch} />;
  if (!episodes.data) return <Loading />;
  const rows = episodes.data.map((ep) => ({
    ...show,
    kind: 'episode' as const,
    episodeId: ep.id,
    name: ep.name || 'Серия ' + ep.episode_number,
    season: ep.season_number,
    number: ep.episode_number,
    cover: poster(ep.still_path) || show.cover,
    rating: ep.vote_average || null,
  }));
  return (
    <>
      <input
        type="search"
        inputMode="numeric"
        aria-label="Номер серии"
        placeholder="Номер серии"
        value={number}
        onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 5))}
      />
      <Results rows={number ? rows.filter((e) => e.number === Number(number)) : rows} {...props} />
    </>
  );
}

function Episodes({ show, ...props }: { show: Item } & Choices) {
  const [n, set] = useState<number>();
  const seasons = useQuery({
    queryKey: ['episode-seasons', show.id, true],
    queryFn: () => loadSeasons(show.id, true),
    staleTime: 3600000,
    retry: 1,
  });
  if (seasons.isError) return <Miss retry={seasons.refetch} />;
  if (!seasons.data) return <Loading />;
  const current = seasons.data.find((s) => s.season_number === n) ?? seasons.data[0];
  if (!current) return <p className="muted">Серии пока не добавлены в каталог.</p>;
  return (
    <>
      <ChoiceMenu
        label="Сезон"
        value={current.season_number}
        onChange={(v) => set(Number(v))}
        icon={Layers3}
        choices={seasons.data.map((s) => [
          s.season_number,
          (s.season_number ? 'Сезон ' + s.season_number : 'Спецвыпуски') + ' · ' + s.episode_count + ' эп.',
        ])}
      />
      <EpisodeChoices key={current.season_number} show={show} season={current} {...props} />
    </>
  );
}

function Cast({ show, ...props }: { show: Item } & Choices) {
  const [text, set] = useState('');
  const cast = useQuery({
    queryKey: ['list-cast', identity(show)],
    queryFn: ({ signal }) => characters(show, signal),
    retry: 1,
    staleTime: 3600000,
  });
  const name = text.trim();
  const rows = cast.data?.filter((e) => e.name.toLowerCase().includes(name.toLowerCase())) ?? [];
  const manual: Item = { ...show, kind: 'character', name, rating: null };
  return (
    <>
      <input
        aria-label="Имя персонажа"
        placeholder="Имя персонажа"
        value={text}
        maxLength={100}
        onChange={(e) => set(e.target.value)}
      />
      {name && !rows.some((e) => identity(e) === identity(manual)) && (
        <button
          className="btn"
          disabled={props.items.some((e) => identity(e) === identity(manual))}
          onClick={() => {
            props.add(manual);
            set('');
          }}
        >
          <Plus />
          Добавить «{name}»
        </button>
      )}
      {cast.isLoading ? (
        <Loading />
      ) : rows.length ? (
        <Results rows={rows} {...props} />
      ) : (
        <p className="muted">Введите имя вручную, чтобы добавить персонажа из «{show.name}».</p>
      )}
    </>
  );
}

export default function Picker({ kind, ...props }: { kind: Kind } & Choices) {
  const [type, change] = useState<Item['kind']>(kind === 'mixed' ? 'title' : kind);
  const [filter, setFilter] = useState<Media | 'all'>('all');
  const [text, set] = useState('');
  const [show, choose] = useState<Item>();
  const term = useDelayed(text.trim());
  const scope = type === 'episode' ? 'series' : filter;
  const results = useQuery({
    queryKey: ['list-search', scope, term],
    queryFn: ({ signal }) => search(scope, term, signal),
    enabled: !show,
    staleTime: 300000,
    retry: 1,
  });
  return (
    <section className="glass panel picker">
      <h2>Добавить в список</h2>
      {kind === 'mixed' && (
        <div className="switcher">
          {(['title', 'episode', 'character'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={type === k}
              onClick={() => {
                change(k);
                choose(undefined);
              }}
            >
              {kinds[k]}
            </button>
          ))}
        </div>
      )}
      {show ? (
        <>
          <button className="line return" onClick={() => choose(undefined)}>
            <ArrowLeft />
            {show.name}
          </button>
          {type === 'episode' ? <Episodes show={show} {...props} /> : <Cast show={show} {...props} />}
        </>
      ) : (
        <>
          <div className="searchline">
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="Поиск в каталоге"
                placeholder={
                  type === 'episode'
                    ? 'Найти сериал или аниме'
                    : type === 'character'
                      ? 'Сначала найдите тайтл'
                      : 'Поиск по названию'
                }
                value={text}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            {type !== 'episode' && (
              <ChoiceMenu
                label="Источник"
                value={filter}
                onChange={(v) => setFilter(v as Media | 'all')}
                choices={[
                  ['all', 'Кино и ТВ', Clapperboard],
                  ['movie', 'Фильмы', Film],
                  ['series', 'Сериалы', Tv],
                  ['game', 'Игры', Gamepad2],
                ]}
              />
            )}
          </div>
          {!term && <small className="pick-caption">Популярное</small>}
          {text.trim() !== term || results.isLoading ? (
            <Loading />
          ) : results.isError ? (
            <Miss retry={results.refetch} />
          ) : (
            <Results
              rows={results.data ?? []}
              items={props.items}
              select={type !== 'title'}
              add={type === 'title' ? props.add : choose}
            />
          )}
        </>
      )}
    </section>
  );
}
