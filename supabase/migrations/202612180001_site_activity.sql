begin;

-- One row per visitor, local day and route. No query strings or fragments.
create table public.site_activity (
  day date not null,
  user_id uuid references auth.users(id) on delete cascade,
  guest_id uuid,
  visitor text generated always as (case when user_id is null then 'g:' || guest_id::text else 'u:' || user_id::text end) stored,
  path text not null,
  title text,
  last_seen timestamptz not null,
  opened_at timestamptz,
  played_at timestamptz,
  hits integer not null default 0,
  check ((user_id is null) <> (guest_id is null)),
  primary key (day, visitor, path)
);
alter table public.site_activity enable row level security;
revoke all on public.site_activity from public, anon, authenticated;
create index site_activity_presence on public.site_activity(user_id, last_seen desc);
create index daily_visits_presence on public.daily_visits(user_id, last_seen desc);
create index playback_history_day on public.playback_history(updated_at);

-- Older clients still write daily_visits. Do not allow a client to set another user's presence.
create policy own_visit_insert on public.daily_visits as restrictive for insert
  to anon, authenticated with check (user_id is not distinct from auth.uid() and last_seen <= now() + interval '1 minute');
create policy own_visit_update on public.daily_visits as restrictive for update
  to anon, authenticated using (user_id is null or user_id = auth.uid())
  with check (user_id is not distinct from auth.uid() and last_seen <= now() + interval '1 minute');

create function public.record_site_activity(p_guest uuid, p_path text, p_event text, p_title text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  stamp timestamptz := statement_timestamp();
  route text := coalesce(p_path, '');
  opening boolean := p_event = 'open';
begin
  if p_event is null or p_event not in ('open','ping','play') or length(route) > 180
     or (route <> '' and route !~ '^/([[:alnum:]_.@%-]+/)*[[:alnum:]_.@%-]*$')
     or route ~* '^/(auth|workspace|workspace-auth|qr-auth|qr-scan|download)(/|$)'
     or (p_event = 'play' and route !~ '^/watch/(movie/[0-9]+|series/[0-9]+/[0-9]+/[0-9]+)$')
  then raise invalid_parameter_value; end if;

  insert into public.site_activity as a(day,user_id,guest_id,path,title,last_seen,opened_at,played_at,hits)
  values ((stamp at time zone 'Asia/Qyzylorda')::date,uid,case when uid is null then p_guest end,
    route,case when route ~ '^/(watch|movie|series|ws/show)/' then left(nullif(trim(p_title),''),200) end,
    stamp,case when p_event <> 'play' and route <> '' then stamp end,
    case when p_event = 'play' then stamp end,case when opening then 1 else 0 end)
  on conflict(day,visitor,path) do update set
    title = coalesce(excluded.title,a.title),
    last_seen = greatest(a.last_seen,excluded.last_seen),
    opened_at = case when opening then greatest(a.opened_at,excluded.opened_at) else coalesce(a.opened_at,excluded.opened_at) end,
    played_at = greatest(a.played_at,excluded.played_at),
    hits = a.hits + excluded.hits;
end;
$$;

create function public.profile_presence(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lastSeen',seen,'online',coalesce(seen >= now() - interval '2 minutes',false))
  from (select greatest(
    (select max(last_seen) from public.site_activity where user_id=p_user),
    (select max(updated_at) from public.playback_history where user_id=p_user and (seconds>0 or finished) and updated_at<=now()),
    (select max(last_seen) from public.daily_visits where user_id=p_user and last_seen <= now() + interval '1 minute')
  ) as seen) s
$$;

create function public.admin_site_activity(p_start date default null, p_end date default null,
  p_offset integer default 0, p_filter text default 'all', p_search text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Qyzylorda')::date;
  midnight timestamptz := today::timestamp at time zone 'Asia/Qyzylorda';
  month_start date := date_trunc('month',today::timestamp)::date;
  live_since timestamptz := now() - interval '2 minutes';
  earliest date := least(today - 1,month_start,p_start);
  result jsonb;
begin
  if public.can_manage_accounts() is not true then raise insufficient_privilege; end if;
  if p_start > p_end then raise invalid_parameter_value; end if;
  with visits as (
    select visitor,user_id,day,max(last_seen) as seen
    from public.site_activity where day >= earliest group by visitor,user_id,day
    union all
    select coalesce('u:'||user_id::text,'g:'||session_id::text), user_id,
      (last_seen at time zone 'Asia/Qyzylorda')::date,last_seen
    from public.daily_visits where last_seen >= (earliest::timestamp at time zone 'Asia/Qyzylorda')
      and last_seen <= now() + interval '1 minute'
    union all
    select 'u:'||user_id::text,user_id,(updated_at at time zone 'Asia/Qyzylorda')::date,updated_at
    from public.playback_history where updated_at >= midnight and updated_at <= now() and (seconds>0 or finished)
  ), people as (
    select visitor,user_id,max(seen) as seen,
      bool_or(day = today) as current_day, bool_or(day = today - 1) as yesterday,
      bool_or(day >= month_start) as this_month, bool_or(day between p_start and p_end) as in_range
    from visits group by visitor,user_id
  ), plays as (
    select visitor,path,title,played_at as played from public.site_activity
      where day=today and played_at is not null
    union all
    select 'u:'||user_id::text,case kind when 'movie' then '/watch/movie/'||tmdb_id
      else '/watch/series/'||tmdb_id||'/'||season||'/'||episode end,title,updated_at
      from public.playback_history where updated_at >= midnight and updated_at <= now() and (seconds>0 or finished)
  ), watched as (
    select distinct on (visitor,path) visitor,path,title,played from plays order by visitor,path,played desc
  ), listed as (
    select v.visitor,v.user_id,v.seen,p.username,p.display_name,v.seen >= live_since as online
    from people v left join public.profiles p on p.id=v.user_id
    where (v.current_day or v.seen >= live_since)
      and (p_filter='all' or (p_filter='online' and v.seen >= live_since)
        or (p_filter='watched' and exists(select from watched w where w.visitor=v.visitor)))
      and strpos(lower(concat_ws(' ',p.username,p.display_name)),lower(trim(p_search)))>0
  ), batch as (
    select * from listed order by seen desc,visitor limit 30 offset greatest(p_offset,0)
  )
  select jsonb_build_object(
    'day',today,'total',(select count(*) from listed),
    'online',count(*) filter(where seen >= live_since and user_id is not null),
    'onlineGuests',count(*) filter(where seen >= live_since and user_id is null),
    'today',count(*) filter(where current_day and user_id is not null),
    'guests',count(*) filter(where current_day and user_id is null),
    'yesterday',count(*) filter(where yesterday and user_id is not null),
    'yesterdayGuests',count(*) filter(where yesterday and user_id is null),
    'month',count(*) filter(where this_month and user_id is not null),
    'monthGuests',count(*) filter(where this_month and user_id is null),
    'range',count(*) filter(where in_range),
    'visitors',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.user_id,'key',b.visitor,'username',b.username,'name',b.display_name,
      'lastSeen',b.seen,'online',b.online,
      'pages',coalesce((select jsonb_agg(jsonb_build_object('path',a.path,'title',a.title,
        'at',a.opened_at,'hits',a.hits) order by a.opened_at desc)
        from public.site_activity a where a.day=today and a.visitor=b.visitor and a.opened_at is not null),'[]'::jsonb),
      'plays',coalesce((select jsonb_agg(jsonb_build_object('path',w.path,'title',w.title,'at',w.played)
        order by w.played desc) from watched w where w.visitor=b.visitor),'[]'::jsonb)
      ) order by b.seen desc,b.visitor) from batch b),'[]'::jsonb)
  ) into result from people;
  return result;
end;
$$;

revoke all on function public.record_site_activity(uuid,text,text,text), public.profile_presence(uuid),
  public.admin_site_activity(date,date,integer,text,text) from public,anon,authenticated;
grant execute on function public.record_site_activity(uuid,text,text,text), public.profile_presence(uuid) to anon,authenticated;
grant execute on function public.admin_site_activity(date,date,integer,text,text) to authenticated;
commit;
