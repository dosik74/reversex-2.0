import {useMusicAccess} from "@/components/MusicAccess";
import supabase from '@/utils/supabase';
import { useDelayed } from './useDelayed';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, Routes, Route, useSearchParams, useParams } from 'react-router-dom';
import {
  Music2,
  Clapperboard,
  Film,
  Layers,
  Library,
  Plus,
  Search,
  UsersRound,
  ListOrdered,
  Globe,
  UserRound,
  UserRoundCheck,
  Sparkles,
} from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { getPage, countLabel, kinds, localId, type Row } from './data';
import { Like, Loading, Miss, Montage, Visibility } from './Common';
import Detail from './Detail';
import Editor from './Editor';
import './lists.css';

const tabs = { mine: 'My Lists', following: 'Following', community: 'Community' };
const icons = {
  all: Library,
  title: Film,
  episode: Clapperboard,
  character: UsersRound,
  mixed: Layers,
  anime_genres: Sparkles,
};
const tabIcons = { mine: UserRound, following: UserRoundCheck, community: Globe };
const filters = { all: 'Все', ...kinds };
const covers = [
  'tbBQW8jpDH7RpAymMGnBluIsdmH',
  'uKBjtMZ7yDlJovmqIOBe0ZVGdVM',
  'yZRbWlUEROqpOYlyfQfvE73fTsX',
  '3NA1FOlnjE909OyVT534B7fw5h5',
  'Ag7gBPnh8Cpn5xvCdPPA4RJRN1L',
];

function Card({ row, uid }: { row: Row; uid: string }) {
  const [params] = useSearchParams();
  const { list } = row;
  const total = list.items.length;
  const complete = row.seen.filter(Boolean).length;
  return (
    <article className="glass listcard">
      <Link to={'/lists/' + list.id} state={{ filters: params.toString() }} title={list.title}>
        <Montage items={list.items} />
        <div className="card-text">
          <div className="line muted">
            {list.ranked ? <ListOrdered /> : <Layers />}
            {kinds[list.kind]}
            <Visibility list={list} />
          </div>
          <h2>{list.title}</h2>
          <small>{row.author}</small>
        </div>
      </Link>
      <footer>
        <span>{countLabel(list)}</span>
        {uid && !localId(list.id) && total > 0 && (
          <span className="line" title="Просмотрено или оценено">
            <i
              style={{
                background: 'conic-gradient(var(--ice) ' + (complete * 100) / total + '%, #ffffff24 0)',
              }}
            />
            {complete}/{total} watched
          </span>
        )}
        <Like row={row} uid={uid} />
      </footer>
    </article>
  );
}

function Gallery({ uid }: { uid: string }) {
  const [params, setParams] = useSearchParams();
  const tab = Object.keys(tabs).includes(params.get('tab')) ? params.get('tab') : 'mine';
  const category = Object.keys(filters).includes(params.get('type')) ? params.get('type') : 'all';
  const query = params.get('q') || '';
  const term = useDelayed(query.trim().replace(/^#/, ''));
  function change(tab: string, q: string, type = category) {
    setParams({ tab, ...(q ? { q } : {}), ...(type === 'all' ? {} : { type }) }, { replace: true });
  }
  const data = useInfiniteQuery({
    queryKey: ['lists', uid, tab, category, term],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => getPage(uid, tab, category, term, pageParam),
    getNextPageParam: (last, pages) => (last.more ? pages.length : undefined),
    retry: 1,
  });
  const rows = data.data?.pages.flatMap((page) => page.rows) ?? [];
  const filtered = !!term || category !== 'all';
  const {allowed: musicAllowed}=useMusicAccess();
  const playlists = useQuery({
    queryKey: ['music-playlists', uid],
    enabled: musicAllowed && !!uid && tab === 'mine',
    queryFn: async () => {
      const { data, error } = await supabase.from('music_lists').select('id,name,tracks').eq('user_id', uid).order('name');
      if (error) throw error;
      return data;
    },
  });
  const login = tab === 'following' && !uid;
  return (
    <div className="gallery">
      <div className="headline">
        <h1>Lists</h1>
        <div className="actions">
          <Link to="/lists/new?template=anime_genres" className="btn">
            <Sparkles />
            Аниме по жанрам
          </Link>
          <Link to="/lists/new" className="btn primary">
            <Plus />
            Создать список
          </Link>
        </div>
      </div>
      {musicAllowed && tab === 'mine' && (
        <div style={{display:'flex', gap:8, flexWrap:'wrap', marginBottom:16}}>
          <Link to="/lists/music" className="btn"><Music2/>Музыка · Мои плейлисты</Link>
          {uid && playlists.data?.map(p => (
            <Link className="btn" key={p.id} to={'/lists/music?list=' + p.id}>
              {p.name} · {p.tracks.length}
            </Link>
          ))}
        </div>
      )}
      <div className="toolbar">
        <div className="tabs">
          {Object.entries(tabs).map(([key, name]) => {
            const Icon = tabIcons[key];
            return (
              <button aria-pressed={key === tab} key={key} onClick={() => change(key, query)}>
                <Icon />
                {name}
              </button>
            );
          })}
        </div>
        <label className="search">
          <Search />
          <input
            aria-label="Поиск по названию или тегу"
            placeholder="Название или тег"
            type="search"
            maxLength={120}
            value={query}
            onChange={(e) => change(tab, e.target.value)}
          />
        </label>
      </div>
      <div className="filters">
        {Object.entries(filters).map(([key, name]) => {
          const Icon = icons[key];
          return (
            <button key={key} aria-pressed={key === category} onClick={() => change(tab, query, key)}>
              <Icon />
              {name}
            </button>
          );
        })}
      </div>
      {data.isLoading ? (
        <div className="cards" role="status" aria-label="Загрузка списков">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glass skeleton" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="cards enter">
          {rows.map((row) => (
            <Card key={row.list.id} row={row} uid={uid} />
          ))}
        </div>
      ) : (
        !data.isError && (
          <section key={tab} className="glass message enter">
            {!filtered && (
              <div className="fan" aria-hidden>
                {covers.map((path) => (
                  <img alt="" key={path} src={'https://image.tmdb.org/t/p/w342/' + path + '.jpg'} />
                ))}
              </div>
            )}
            {login ? (
              <>
                <h2>Списки из подписок</h2>
                <p>Войдите, чтобы увидеть подборки авторов, на которых вы подписаны.</p>
                <Link className="btn primary" to="/auth">
                  Войти
                </Link>
              </>
            ) : filtered ? (
              <>
                <h2>Списки не найдены</h2>
                <button className="btn" onClick={() => change(tab, '', 'all')}>
                  Сбросить фильтры
                </button>
              </>
            ) : tab === 'following' ? (
              <>
                <h2>В подписках пока пусто</h2>
                <p>Подпишитесь на авторов, чтобы видеть здесь их публичные списки.</p>
                <button className="btn" onClick={() => change('community', '')}>
                  Открыть Community
                </button>
              </>
            ) : (
              <>
                <h2>{tab === 'mine' ? 'Создайте свой первый список' : 'Публичных списков пока нет'}</h2>
                <p>
                  {tab === 'mine'
                    ? 'Соберите любимые тайтлы, эпизоды и персонажей в подборку или расставьте их по местам.'
                    : 'Здесь появятся подборки, которыми поделились пользователи ReverseX.'}
                </p>
                <Link className="btn primary" to="/lists/new">
                  <Plus />
                  Создать список
                </Link>
              </>
            )}
          </section>
        )
      )}
      {data.isError ? (
        <Miss retry={data.refetch} />
      ) : (
        data.hasNextPage && (
          <div className="loading">
            <button className="btn" disabled={data.isFetchingNextPage} onClick={() => data.fetchNextPage()}>
              {data.isFetchingNextPage ? 'Загрузка…' : 'Показать ещё'}
            </button>
          </div>
        )
      )}
    </div>
  );
}
function Single({ uid, edit = false }: { uid: string; edit?: boolean }) {
  const { id } = useParams();
  const query = useQuery({
    queryKey: ['lists', uid, 'detail', id],
    queryFn: async () => (await getPage(uid, 'mine', 'all', '', 0, id)).rows[0] ?? null,
    retry: 1,
    refetchOnWindowFocus: !edit,
    refetchOnReconnect: !edit,
  });
  if (query.isLoading) return <Loading />;
  if (query.isError) return <Miss retry={query.refetch} />;
  const row = query.data;
  if (!row || (edit && !localId(id) && row.list.user_id !== uid))
    return (
      <div className="message">
        <h2>Список недоступен</h2>
        <p>Автор ограничил доступ или удалил список.</p>
        <Link className="btn" to="/lists">
          Все списки
        </Link>
        {!uid && (
          <Link className="btn" to="/auth">
            Войти
          </Link>
        )}
      </div>
    );
  return edit ? <Editor uid={uid} key={id} old={row.list} /> : <Detail uid={uid} row={row} />;
}
export default function Lists() {
  const { user, loading } = useAppContext();
  const uid = user?.id ?? '';
  return (
    <div className="rxl world">
      <div className="wrap">
        {loading && !user ? (
          <Loading />
        ) : (
          <Routes key={uid}>
            <Route index element={<Gallery uid={uid} />} />
            <Route path="new" element={<Editor uid={uid} />} />
            <Route path=":id" element={<Single uid={uid} />} />
            <Route path=":id/edit" element={<Single uid={uid} edit />} />
            <Route path="*" element={<Gallery uid={uid} />} />
          </Routes>
        )}
      </div>
    </div>
  );
}
