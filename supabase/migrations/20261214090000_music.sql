begin;
create table public.user_music (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (length(trim(title)) between 1 and 300),
  artist text not null check (length(trim(artist)) between 1 and 300),
  track_key text generated always as (lower(trim(artist)) || chr(31) || lower(trim(title))) stored,
  rating smallint check (rating between 1 and 10),
  status text check (status in ('listening','later')),
  played_at timestamptz,
  unique(user_id,track_key)
);
create table public.music_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  tracks uuid[] not null default '{}',
  unique(user_id,name)
);
alter table public.user_music enable row level security;
alter table public.music_lists enable row level security;
create policy own_tracks on public.user_music for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy own_lists on public.music_lists for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
revoke all on public.user_music,public.music_lists from public, anon, authenticated;
grant select, insert, update, delete on public.user_music,public.music_lists to authenticated;

create function public.music_chart()
returns table(title text,artist text,score numeric,votes bigint)
language sql stable security definer set search_path=''
as $$
  select min(m.title),min(m.artist),round(avg(m.rating),2),count(*)
  from public.user_music m where m.rating is not null
  group by m.track_key
  order by avg(m.rating) desc,count(*) desc,m.track_key limit 100
$$;
revoke all on function public.music_chart() from public;
grant execute on function public.music_chart() to anon,authenticated;
commit;
