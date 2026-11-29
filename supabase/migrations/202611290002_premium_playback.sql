create function public.can_watch_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.account_premium p
    join auth.sessions s on s.user_id = p.user_id
    join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and s.id::text = auth.jwt()->>'session_id'
      and (s.not_after is null or s.not_after > now())
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;

create table public.playback_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('movie','tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  season integer not null,
  episode integer not null,
  title text not null check (length(title) between 1 and 500),
  seconds integer not null check (seconds >= 0),
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(user_id,kind,tmdb_id,season,episode),
  check ((kind='movie' and season=0 and episode=0) or (kind='tv' and season>=0 and episode>0))
);
create index playback_history_recent on public.playback_history(user_id, updated_at desc);
alter table public.playback_history enable row level security;
revoke all on public.playback_history from public, anon, authenticated;
grant select on public.playback_history to authenticated;
create policy "Read personal playback history" on public.playback_history for select to authenticated
using (user_id = (select auth.uid()) and (select public.can_watch_premium()));

create function public.start_premium_playback(p_kind text, p_id integer, p_season integer default null, p_episode integer default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  item public.playback_history;
  s integer;
  e integer;
  url text;
begin
  if not public.can_watch_premium() then raise insufficient_privilege; end if;
  if p_kind not in ('movie','tv') or p_id <= 0 or p_id is null or p_kind is null
    or (p_season is null) <> (p_episode is null) or p_season < 0 or p_episode < 0 then
    raise exception 'Некорректный адрес видео';
  end if;
  select * into item from public.playback_history where user_id=auth.uid() and kind=p_kind and tmdb_id=p_id
    and (p_season is null or (season=p_season and episode=p_episode)) order by updated_at desc limit 1;
  s := coalesce(p_season,item.season,1);
  e := coalesce(p_episode,item.episode,1);
  url := 'https://embed.vidrift.net/embed/' || p_kind || '/' || p_id;
  if p_kind='tv' then
    if e=0 then raise exception 'Некорректная серия'; end if;
    url := url || '/' || s || '/' || e;
  end if;
  return jsonb_build_object('url',url || '?sub=ru','seconds',case when item.finished then 0 else coalesce(item.seconds,0) end,
    'season',case when p_kind='tv' then s else 0 end,'episode',case when p_kind='tv' then e else 0 end);
end;
$$;

create function public.save_premium_progress(p_kind text,p_id integer,p_season integer,p_episode integer,p_title text,p_seconds integer,p_finished boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_watch_premium() then raise insufficient_privilege; end if;
  insert into public.playback_history(user_id,kind,tmdb_id,season,episode,title,seconds,finished)
  values(auth.uid(),p_kind,p_id,p_season,p_episode,left(p_title,500),p_seconds,p_finished)
  on conflict(user_id,kind,tmdb_id,season,episode) do update set
    seconds=excluded.seconds, finished=excluded.finished, title=excluded.title, updated_at=clock_timestamp();
end;
$$;
revoke all on function public.can_watch_premium(), public.start_premium_playback(text,integer,integer,integer), public.save_premium_progress(text,integer,integer,integer,text,integer,boolean) from public, anon;
grant execute on function public.can_watch_premium(), public.start_premium_playback(text,integer,integer,integer), public.save_premium_progress(text,integer,integer,integer,text,integer,boolean) to authenticated;
