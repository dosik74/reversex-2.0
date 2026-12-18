import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, Film, RefreshCw, Search } from 'lucide-react';
import AccountModeration from '@/components/AccountModeration';
import MusicAccessAdmin from '@/components/MusicAccessAdmin';
import { useAdminAccess } from '@/hooks/useAdminAccess';
import { sections } from '@/lib/pageNames';
import supabase from '@/lib/supabase';

type Entry = { path: string; title: string | null; at: string; hits?: number };
type Visitor = {
  id: string | null; key: string; username: string | null; name: string | null;
  lastSeen: string; online: boolean; pages: Entry[]; plays: Entry[];
};
type Stats = {
  day: string; online: number; onlineGuests: number; today: number; guests: number;
  yesterday: number; yesterdayGuests: number; month: number; monthGuests: number; range: number; total: number; visitors: Visitor[];
};

const timeZone = 'Asia/Qyzylorda';
const clock = new Intl.DateTimeFormat('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const time = (stamp: string) => clock.format(new Date(stamp));
const filters = { all: 'Все', online: 'В сети', watched: 'Смотрели' };
const control = 'border border-white/20 bg-black px-3 py-2 text-sm hover:border-white/50 disabled:opacity-40';
const field = 'min-w-0 border border-white/20 bg-black px-3 py-2 text-sm text-white [color-scheme:dark]';

function entryName({ path, title }: Entry) {
  const [,section,kind,id,season,episode] = path.split('/');
  const suffix = episode ? ' · Сезон ' + season + ', серия ' + episode : '';
  if (section === 'watch') return (title || (kind === 'movie' ? 'Фильм ' : 'Сериал ') + id) + suffix;
  return title || sections[path] || path;
}

function Entries({ entries, playback = false }: { entries: Entry[]; playback?: boolean }) {
  return <section className="min-w-0">
    <h3 className="mb-2 text-sm font-bold">{playback ? 'Смотрели' : 'Открывали страницы'}</h3>
    {!entries.length && <p className="text-sm text-zinc-400">{playback ? 'Нет данных от плеера' : 'Нет записей за сегодня'}</p>}
    <ol className="max-h-72 overflow-y-auto">
      {entries.map(item => <li key={item.path} className="flex items-baseline gap-3 py-1.5 text-sm">
        <time className="text-xs text-zinc-400" dateTime={item.at}>{time(item.at)}</time>
        <Link className="min-w-0 break-words hover:underline" to={item.path}>
          {!playback && item.path.startsWith('/watch/') && <span className="text-zinc-400">Плеер · </span>}
          {entryName(item)}
          {!playback && item.title && <span className="block text-xs text-zinc-500">{item.path}</span>}
        </Link>
        {(item.hits ?? 0) > 1 && <span className="ml-auto text-xs text-zinc-400">×{item.hits}</span>}
      </li>)}
    </ol>
  </section>;
}

function VisitorRow({ visitor: v }: { visitor: Visitor }) {
  const name = v.name || v.username || (v.id ? 'Пользователь ' : 'Гость ') + v.key.slice(2, 8);
  return <details className="group border-t border-white/15">
    <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 px-3 py-4 hover:bg-white/5 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_9rem_auto] sm:px-5 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0 truncate font-bold">
        {name}{v.name && v.username && <small className="ml-2 font-normal text-zinc-400">@{v.username}</small>}
      </span>
      <span className={v.online ? 'text-sm text-[#00E676]' : 'text-sm text-zinc-400'}>
        {v.online ? 'В сети' : time(v.lastSeen)}
      </span>
      <span className="col-start-1 row-start-2 text-xs text-zinc-400 sm:col-auto sm:row-auto">Страниц {v.pages.length}</span>
      <span className="col-start-2 row-start-2 flex items-center gap-1.5 text-xs text-zinc-300 sm:col-auto sm:row-auto">
        <Film size={14}/>Просмотров {v.plays.length}
      </span>
      <ChevronDown size={17} className="col-start-3 row-start-1 text-zinc-400 group-open:rotate-180 sm:col-auto sm:row-auto" />
    </summary>
    <div className="bg-white/[.035] px-3 py-4 sm:px-5">
      {v.id && <Link to={'/profile/' + v.id} className="mb-4 inline-block text-sm underline underline-offset-4">Открыть профиль</Link>}
      <div className="grid gap-5 md:grid-cols-2">
        <Entries entries={v.pages}/><Entries entries={v.plays} playback/>
      </div>
    </div>
  </details>;
}

export default function AdminDashboard() {
  const { adminId, loading } = useAdminAccess();
  if (!adminId) return <p className="p-8">{loading ? 'Проверка доступа…' : 'Доступ только для администратора'}</p>;
  return <AdminContent key={adminId} adminId={adminId}/>;
}

function AdminContent({ adminId }: { adminId: string }) {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const [offset, setOffset] = useState(0);
  const [range, setRange] = useState(() => ({
    start: day.format(Date.now() - 6 * 86400000), end: day.format(Date.now()),
  }));
  const [draft, setDraft] = useState(range);
  useEffect(() => {
    const timeout = window.setTimeout(() => { setTerm(search.trim().replace(/^@/, '')); setOffset(0); }, 300);
    return () => window.clearTimeout(timeout);
  }, [search]);

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['admin-activity', adminId, range, offset, filter, term],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_site_activity', {
        p_start: range.start, p_end: range.end, p_offset: offset, p_filter: filter, p_search: term,
      });
      if (error) throw error;
      return data as Stats;
    },
    gcTime: 0, retry: false, refetchInterval: 30000,
  });
  useEffect(() => {
    if (offset && data && offset >= data.total) setOffset(0);
  }, [offset, data]);

  const metrics = [
    ['В сети', data?.online, data?.onlineGuests],
    ['Сегодня', data?.today, data?.guests],
    ['Вчера', data?.yesterday, data?.yesterdayGuests],
    ['За месяц', data?.month, data?.monthGuests],
  ] as const;

  return <div className="min-h-screen bg-[#0B0C0A] px-3 py-6 text-white md:p-10">
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="space-y-6 tabular-nums" style={{ fontFamily: '"JetBrains Mono", monospace' }}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">Посещаемость</h1>
            <p className="mt-2 text-xs text-zinc-400">Казахстан · UTC+5 · Обновление каждые 30 секунд</p>
          </div>
          <button className={control + ' flex items-center gap-2'} onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''}/>Обновить
          </button>
        </header>
        {isError ? <p role="alert">Статистика недоступна. Проверьте права доступа и повторите запрос.</p> : <>
          <div className="grid grid-cols-2 border-l border-t border-white/20 md:grid-cols-4">
            {metrics.map(([label, count, guests], i) => <div key={label} className="border-b border-r border-white/20 p-3 md:p-5">
              <div className="text-sm text-zinc-300">{label}</div>
              <div className={'my-2 text-4xl font-bold ' + (i === 0 ? 'text-[#00E676]' : '')}>{count ?? '…'}</div>
              <div className="text-xs text-zinc-400">Аккаунты · Гости +{guests ?? '…'}</div>
            </div>)}
          </div>
        </>}
        <section>
          <h2 className="mb-2 text-xl font-bold">Посетители сегодня {data && !isError && <span className="text-sm font-normal text-zinc-400">{data.day.split('-').reverse().join('.')}</span>}</h2>
          <p className="mb-4 max-w-3xl text-xs leading-5 text-zinc-400">
            В сети — активные за последние 2 минуты. Аккаунты считаются один раз, гости — по браузерам.
            В просмотры попадают фильмы и серии, если плеер передал прогресс. Время рядом со страницей показывает последнее открытие.
          </p>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1">
              {Object.entries(filters).map(([id, label]) => <button key={id} aria-pressed={filter === id}
                className={control + ' aria-pressed:border-[#00E676] aria-pressed:text-[#00E676]'}
                onClick={() => { setFilter(id); setOffset(0); }}>{label}</button>)}
            </div>
            <label className="relative block w-full sm:w-auto">
              <Search size={16} className="absolute left-3 top-3 text-zinc-400"/>
              <input className={field + ' w-full pl-9'} type="search" aria-label="Поиск по имени или нику"
                placeholder="Имя или ник" value={search} onChange={e => setSearch(e.target.value)}/>
            </label>
          </div>
          {!isError && (!data ? <p role="status">Загрузка…</p> : <>
            <div className="border-b border-white/15">
              {data.visitors.map(v => <VisitorRow key={v.key} visitor={v}/>)}
              {!data.total && <p className="py-6 text-sm text-zinc-400">По этим условиям посетителей нет.</p>}
            </div>
            {data.total > 30 && <div className="mt-3 flex items-center justify-end gap-3 text-sm">
              {offset+1}–{offset+data.visitors.length} из {data.total}
              <button aria-label="Назад" className={control} disabled={!offset} onClick={() => setOffset(offset-30)}><ChevronLeft size={16}/></button>
              <button aria-label="Далее" className={control} disabled={offset+30 >= data.total} onClick={() => setOffset(offset+30)}><ChevronRight size={16}/></button>
            </div>}
          </>)}
        </section>
        <form className="flex flex-wrap items-end gap-3 border-t border-white/20 pt-5"
          onSubmit={e => { e.preventDefault(); setRange(draft); }}>
          <h2 className="w-full text-lg font-bold">Уникальные посетители за период</h2>
          <label className="grid gap-1 text-xs">С<input className={field} required type="date" max={draft.end} value={draft.start}
            onChange={e => setDraft({...draft,start:e.target.value})}/></label>
          <label className="grid gap-1 text-xs">По<input className={field} required type="date" min={draft.start} value={draft.end}
            onChange={e => setDraft({...draft,end:e.target.value})}/></label>
          <button className={control}>Показать</button>
          {data && !isError && draft.start === range.start && draft.end === range.end &&
            <output className="py-2 text-sm">Аккаунты и гости · {data.range}</output>}
        </form>
      </div>
      <MusicAccessAdmin/>
      <AccountModeration/>
    </div>
  </div>;
}
