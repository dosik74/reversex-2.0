-- Template "Аниме по жанрам": kind='anime_genres', one title item per genre slot.
begin;

alter table public.custom_lists drop constraint if exists custom_lists_kind_check;
alter table public.custom_lists add constraint custom_lists_kind_check
  check (kind in ('title','episode','character','mixed','anime_genres'));

create or replace function public.valid_list_items(kind text, items jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  e jsonb;
  keys text[] := '{}';
  genres text[] := '{}';
  k text;
  g text;
begin
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 500 then return false; end if;
  if kind = 'anime_genres' and jsonb_array_length(items) > 6 then return false; end if;
  for e in select value from jsonb_array_elements(items) loop
    if not coalesce(
      jsonb_typeof(e) = 'object'
      and e->>'kind' in ('title','episode','character')
      and (kind = 'mixed' or e->>'kind' = kind or (kind = 'anime_genres' and e->>'kind' = 'title'))
      and e->>'media' in ('series','movie','game')
      and (kind <> 'anime_genres' or e->>'media' in ('series','movie'))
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
    if kind = 'anime_genres' then
      g := e->>'genre';
      if g is null or g not in ('romance','thriller','shonen','isekai','action','seinen')
        or g = any(genres) then return false; end if;
      genres := array_append(genres, g);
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

notify pgrst,'reload schema';
commit;
