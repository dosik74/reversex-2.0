-- A list and its order are one atomic edit. Never store the viewer's history in items.
begin;

create function public.valid_list_items(kind text, items jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  keys text[] := '{}';
  k text;
begin
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 500 then return false; end if;
  for e in select value from jsonb_array_elements(items) loop
    if not coalesce(
      jsonb_typeof(e) = 'object'
      and e->>'kind' in ('title','episode','character')
      and (kind = 'mixed' or e->>'kind' = kind)
      and e->>'media' in ('series','movie','game')
      and jsonb_typeof(e->'id') = 'number' and e->>'id' ~ '^[1-9][0-9]{0,14}$'
      and jsonb_typeof(e->'name') = 'string' and length(trim(e->>'name')) between 1 and 400
      and jsonb_typeof(e->'source') = 'string' and length(trim(e->>'source')) between 1 and 400
      and jsonb_typeof(e->'note') = 'string' and length(e->>'note') <= 280
      and jsonb_typeof(e->'cover') = 'string'
      and (e->>'cover' = '' or e->>'cover' ~ '^https://(image\.tmdb\.org|media\.rawg\.io)/')
      and (e->'rating' = 'null'::jsonb or (jsonb_typeof(e->'rating') = 'number'
        and (e->>'rating')::numeric between 0 and 10))
      and (e->>'kind' <> 'episode' or (
        e->>'media' = 'series' and e->>'episodeId' ~ '^[1-9][0-9]{0,14}$'
        and e->>'season' ~ '^[0-9]{1,5}$' and e->>'number' ~ '^[0-9]{1,5}$'
      )), false) then return false;
    end if;
    k := case e->>'kind'
      when 'episode' then 'episode:' || (e->>'episodeId')
      when 'character' then concat('character:',e->>'media',':',e->>'id',':',lower(trim(e->>'name')))
      else concat(e->>'media',':',e->>'id') end;
    if k = any(keys) then return false; end if;
    keys := array_append(keys,k);
  end loop;
  return true;
end $$;

create table public.custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  description text not null default '' check (length(description) <= 1200),
  kind text not null check (kind in ('title','episode','character','mixed')),
  ranked boolean not null default true,
  is_public boolean not null default false,
  tags text[] not null default '{}' check (cardinality(tags) <= 12 and
    array_ndims(tags) is distinct from 2 and array_position(tags,null) is null and
    length(array_to_string(tags,'')) <= 360),
  items jsonb not null default '[]' check (public.valid_list_items(kind,items)),
  updated_at timestamptz not null default now()
);

create index custom_lists_owner on public.custom_lists(user_id,updated_at desc);
create index custom_lists_feed on public.custom_lists(updated_at desc) where is_public and items <> '[]';

create function public.touch_custom_list() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger update_custom_list before update on public.custom_lists
  for each row execute function public.touch_custom_list();

alter table public.custom_lists enable row level security;
revoke all on public.custom_lists from public,anon,authenticated;
grant select on public.custom_lists to anon,authenticated;
grant insert(title,description,kind,ranked,is_public,tags,items),
      update(title,description,kind,ranked,is_public,tags,items),delete
  on public.custom_lists to authenticated;
create policy read_published_lists on public.custom_lists for select
  using (is_public and items <> '[]');
create policy manage_my_lists on public.custom_lists to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.custom_list_likes (
  list_id uuid not null references public.custom_lists(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key(list_id,user_id)
);
alter table public.custom_list_likes enable row level security;
revoke all on public.custom_list_likes from public,anon,authenticated;
grant select,insert(list_id),delete on public.custom_list_likes to authenticated;
create policy my_list_likes on public.custom_list_likes to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.custom_lists where id = list_id and is_public and items <> '[]'
  ));

-- Only the author's public display name, aggregate likes and the caller's own
-- progress are exposed. Apply visibility BEFORE pagination, including direct links.
create function public.read_custom_lists(
  feed text, target uuid default null, category text default 'all',
  term text default '', skip_rows int default 0
) returns setof jsonb language sql stable security definer set search_path = '' as $$
  with viewer as (select auth.uid() as uid),
  page as (
    select l.* from public.custom_lists l cross join viewer v
    where (l.user_id = v.uid or (l.is_public and l.items <> '[]'))
      and case when target is not null then l.id = target
        when feed = 'mine' then l.user_id = v.uid
        when feed = 'community' then l.is_public and l.items <> '[]'
        when feed = 'following' then l.is_public and l.items <> '[]' and exists (
          select 1 from public.follows f where f.follower_id = v.uid and f.following_id = l.user_id)
        else false end
      and (category = 'all' or category = l.kind)
      and (term = '' or strpos(lower(l.title),lower(term)) > 0
        or exists (select from unnest(l.tags) t where strpos(lower(t),lower(term)) > 0))
    order by l.updated_at desc,l.id limit 19 offset greatest(skip_rows,0)
  )
  select jsonb_build_object(
    'list',to_jsonb(l),
    'author',coalesce(nullif(p.display_name,''),p.username,'ReverseX'),
    'likes',(select count(*) from public.custom_list_likes h where h.list_id=l.id),
    'liked',exists(select from public.custom_list_likes h where h.list_id=l.id and h.user_id=v.uid),
    'seen',array(
      select case when v.uid is null then false else
        exists(select from public.content_bookmarks b where b.user_id=v.uid
          and b.content_id=e->>'id' and b.content_type=e->>'media'
          and (b.status='watched' or (e->>'kind'<>'episode' and b.user_rating>0)))
        or case when e->>'kind'='episode' then
          exists(select from public.episode_votes r where r.user_id=v.uid and r.episode_id=(e->>'episodeId')::bigint)
        else exists(select from public.community_ratings r where r.user_id=v.uid
          and r.content_id=e->>'id' and r.content_type=e->>'media' and r.rating>0)
        end end
      from jsonb_array_elements(l.items) with ordinality as x(e,pos) order by pos
    )
  ) from page l cross join viewer v left join public.profiles p on p.id=l.user_id
  order by l.updated_at desc,l.id
$$;
revoke all on function public.read_custom_lists(text,uuid,text,text,int) from public;
grant execute on function public.read_custom_lists(text,uuid,text,text,int) to anon,authenticated;
notify pgrst,'reload schema';
commit;
