import { useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, LayoutGrid, List, Pencil } from 'lucide-react';
import { ANIME_GENRES, code, countLabel, identity, kinds, localId, media, type Row } from './data';
import { Cover, Like, Montage, Rating, Visibility } from './Common';
import Share from './Share';

const GENRE_COLORS: Record<string, string> = {
  romance: '#fb7185',
  thriller: '#fb4d3d',
  shonen: '#38bdf8',
  isekai: '#4ade80',
  action: '#fb923c',
  seinen: '#a78bfa',
};

export default function Detail({ row, uid }: { row: Row; uid: string }) {
  const [compact, set] = useState(() => localStorage.getItem('rx-list-mode') === 'rows');
  const { list, author, seen } = row;
  const { state } = useLocation();
  const filters = state?.filters || '';
  const { items } = list;
  const template = list.kind === 'anime_genres';
  const filled = ANIME_GENRES.filter((g) => items.some((i) => i.genre === g.id)).length;
  const owner = localId(list.id) || uid === list.user_id;
  const progress = seen.filter(Boolean).length;
  const scores = items.flatMap((e) => (e.rating ? [e.rating] : []));
  const groups = new Map<string, number>();
  for (const e of items) {
    const name = e.kind === 'title' ? media[e.media] : e.kind === 'episode' ? 'Эпизод' : 'Персонаж';
    groups.set(name, (groups.get(name) ?? 0) + 1);
  }
  function switchMode(value: boolean) {
    set(value);
    localStorage.setItem('rx-list-mode', value ? 'rows' : 'grid');
  }
  return (
    <div className={'detail enter' + (template ? ' template' : '')}>
      <Link to={filters ? '/lists?' + filters : '/lists'} className="line return">
        <ArrowLeft /> Все списки
      </Link>
      <header className="glass feature">
        <div className="feature-text">
          <div className="line muted">
            {list.user_id ? <Link to={'/profile/' + list.user_id}>{author}</Link> : author}
            <span>·</span>
            {list.ranked ? 'Топ' : 'Подборка'}
            <span>·</span>
            {kinds[list.kind]}
            <Visibility list={list} />
          </div>
          <h1>{list.title}</h1>
          {list.description && <p>{list.description}</p>}
          {!!list.tags.length && (
            <div className="tags">
              {list.tags.map((t) => (
                <Link
                  key={t}
                  to={'/lists?tab=' + (owner ? 'mine' : 'community') + '&q=' + encodeURIComponent('#' + t)}
                >
                  #{t}
                </Link>
              ))}
            </div>
          )}
          <div className="actions">
            {owner && (
              <Link className="btn primary" to="edit" state={{ filters }}>
                <Pencil />
                {uid && localId(list.id) ? 'Перенести в аккаунт' : 'Изменить'}
              </Link>
            )}
            <Share row={row} />
            <Like row={row} uid={uid} />
          </div>
        </div>
        <Montage items={items} />
      </header>
      {items.length ? (
        <>
          <section className="stats" aria-label="Статистика">
            <div>
              <small>Средняя оценка</small>
              <strong>
                {scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '—'}
              </strong>
              <small>{scores.length ? 'из 10 · ' + scores.length + ' с оценкой' : 'Нет оценок'}</small>
            </div>
            <div title="Учитываются просмотренные и оценённые тайтлы, для персонажей — их тайтл, для эпизодов — оценка серии или просмотр всего сериала.">
              <small>Совпадение с историей</small>
              {uid && localId(list.id) ? (
                <Link to="edit" state={{ filters }}>
                  Сохранить в аккаунт для сравнения
                </Link>
              ) : uid ? (
                <>
                  <strong>{Math.round((progress * 100) / items.length)}%</strong>
                  <small>
                    {progress} из {items.length}
                  </small>
                </>
              ) : (
                <Link to="/auth">Войти для сравнения</Link>
              )}
            </div>
            <div className="distribution">
              <small>Состав списка</small>
              <div>
                {Array.from(groups).map(([name, n]) => (
                  <span key={name} style={{ flex: n }} />
                ))}
              </div>
              <div>
                {Array.from(groups).map(([name, n]) => (
                  <small key={name}>
                    {name} · {n}
                  </small>
                ))}
              </div>
            </div>
          </section>
          {template ? (
            <section className="poster-compare" aria-label="Сравнение аниме по жанрам">
              <div className="poster-frame enter">
                <div className="poster-side" aria-hidden="true">
                  <span className="poster-vertical glitch" data-text="АНИМЕ">
                    АНИМЕ
                  </span>
                  <span className="poster-side-note">ReverseX · Lists · Жанры</span>
                </div>
                <div className="poster-main">
                  <div className="poster-top">
                    <span>ReverseX · Lists</span>
                    <span className="poster-count">
                      {filled} / 6 жанров
                    </span>
                  </div>
                  <div className="poster-grid">
                    {ANIME_GENRES.map((g) => {
                      const e = items.find((i) => i.genre === g.id);
                      const style = { '--gc': GENRE_COLORS[g.id] ?? '#c4b5fd' } as CSSProperties;
                      return e ? (
                        <Link key={g.id} className="poster-card" style={style} to={'/' + e.media + '/' + e.id}>
                          <Cover item={e} />
                          <span className="poster-halftone" aria-hidden="true" />
                          <span className="poster-bar b1" aria-hidden="true" />
                          <span className="poster-bar b2" aria-hidden="true" />
                          <span className="poster-genre glitch" data-text={g.label.toUpperCase()}>
                            {g.label}
                          </span>
                          <span className="poster-name">{e.name}</span>
                          <span className="poster-meta">
                            <Rating item={e} />
                            {e.note && <span>{e.note}</span>}
                          </span>
                        </Link>
                      ) : (
                        <div key={g.id} className="poster-card empty" style={style}>
                          <span className="poster-halftone" aria-hidden="true" />
                          <span className="poster-genre">{g.label}</span>
                          <span className="poster-empty-text">Не выбрано</span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="poster-foot">By @{author}</p>
                </div>
              </div>
            </section>
          ) : (
            <>
          <div className="headline">
            <h2>{countLabel(list)}</h2>
            <div className="switcher">
              <button
                aria-label="Сетка"
                title="Сетка"
                aria-pressed={!compact}
                onClick={() => switchMode(false)}
              >
                <LayoutGrid />
              </button>
              <button
                aria-label="Список"
                title="Список"
                aria-pressed={compact}
                onClick={() => switchMode(true)}
              >
                <List />
              </button>
            </div>
          </div>
          <div key={String(compact)} className={'entries enter ' + (compact ? 'rows' : 'tiles')}>
            {items.map((e, i) => (
              <Link key={identity(e)} to={'/' + e.media + '/' + e.id} className="entry">
                <div className="entry-image">
                  <Cover item={e} />
                  {list.ranked && <b className="rank">#{i + 1}</b>}
                  {!compact && <Rating item={e} />}
                </div>
                <div className="grow">
                  <div className="line muted">
                    {e.kind === 'episode' && <b className="ep-code">{code(e)}</b>}
                    {e.kind === 'title' ? media[e.media] : e.source}
                  </div>
                  <h3>{e.name}</h3>
                  {e.note && <p>{e.note}</p>}
                </div>
                {compact && (
                  <div className="status">
                    <Rating item={e} />
                    {uid && !localId(list.id) && (
                      <span className={seen[i] ? 'line seen' : 'line muted'}>
                        {seen[i] ? <CheckCircle2 /> : <Circle />}
                        {seen[i] ? 'В истории' : 'Нет в истории'}
                      </span>
                    )}
                  </div>
                )}
              </Link>
            ))}
          </div>
            </>
          )}
        </>
      ) : (
        <div className="message">
          <h2>Это черновик</h2>
          <p>Нажмите «Изменить», чтобы добавить первую позицию.</p>
        </div>
      )}
    </div>
  );
}
