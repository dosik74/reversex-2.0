-- Account-scoped watch history for every signed-in user.
-- Previously playback_history and save_premium_progress were premium-only,
-- so progress for everyone else stayed in browser localStorage only.

alter table public.playback_history
  add column if not exists poster_path text,
  add column if not exists duration integer,
  add column if not exists is_estimated boolean not null default false;

-- Any authenticated user can read their own history.
drop policy if exists "Read personal playback history" on public.playback_history;
create policy "Read personal playback history" on public.playback_history
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.save_watch_progress(
  p_kind text,
  p_id integer,
  p_title text,
  p_season integer,
  p_episode integer,
  p_seconds integer,
  p_finished boolean,
  p_duration integer default null,
  p_poster_path text default null,
  p_is_estimated boolean default false
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_title text;
  v_season integer;
  v_episode integer;
  v_seconds integer;
  v_duration integer;
  v_poster text;
  v_estimated boolean := coalesce(p_is_estimated, false);
  v_finished boolean := coalesce(p_finished, false);
begin
  if v_uid is null then
    raise insufficient_privilege;
  end if;
  if p_kind is null or p_kind not in ('movie', 'tv') or p_id is null or p_id <= 0 then
    raise exception 'Некорректная запись истории просмотра';
  end if;

  v_title := left(coalesce(nullif(btrim(coalesce(p_title, '')), ''), 'Без названия'), 500);
  if p_kind = 'movie' then
    v_season := 0;
    v_episode := 0;
  else
    v_season := greatest(0, coalesce(p_season, 1));
    v_episode := greatest(1, coalesce(p_episode, 1));
  end if;
  v_seconds := greatest(0, coalesce(p_seconds, 0));
  v_duration := case
    when p_duration is not null and p_duration > 30 then least(p_duration, 604800)
    else null
  end;
  v_poster := left(nullif(btrim(coalesce(p_poster_path, '')), ''), 500);

  insert into public.playback_history
    (user_id, kind, tmdb_id, season, episode, title, seconds, finished,
     duration, poster_path, is_estimated, updated_at)
  values
    (v_uid, p_kind, p_id, v_season, v_episode, v_title, v_seconds, v_finished,
     v_duration, v_poster, v_estimated, clock_timestamp())
  on conflict (user_id, kind, tmdb_id, season, episode) do update set
    -- An "opened in player" marker must never erase real saved progress.
    seconds = case
      when excluded.is_estimated
        and not public.playback_history.is_estimated
        and (public.playback_history.seconds > 0 or public.playback_history.finished)
      then public.playback_history.seconds
      else excluded.seconds
    end,
    finished = case
      when excluded.is_estimated
        and not public.playback_history.is_estimated
        and (public.playback_history.seconds > 0 or public.playback_history.finished)
      then public.playback_history.finished
      else excluded.finished
    end,
    is_estimated = case
      when excluded.is_estimated
        and not public.playback_history.is_estimated
        and (public.playback_history.seconds > 0 or public.playback_history.finished)
      then false
      else excluded.is_estimated
    end,
    title = case
      when excluded.is_estimated
        and not public.playback_history.is_estimated
        and (public.playback_history.seconds > 0 or public.playback_history.finished)
      then public.playback_history.title
      else excluded.title
    end,
    duration = coalesce(excluded.duration, public.playback_history.duration),
    poster_path = coalesce(excluded.poster_path, public.playback_history.poster_path),
    updated_at = clock_timestamp();
end;
$$;

create or replace function public.delete_playback_progress(p_kind text, p_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise insufficient_privilege;
  end if;
  if p_kind is null or p_kind not in ('movie', 'tv') or p_id is null or p_id <= 0 then
    raise exception 'Некорректная запись истории просмотра';
  end if;
  delete from public.playback_history
   where user_id = auth.uid() and kind = p_kind and tmdb_id = p_id;
end;
$$;

-- Keep the old RPC for already deployed clients; it now delegates to the new one.
create or replace function public.save_premium_progress(
  p_kind text,
  p_id integer,
  p_season integer,
  p_episode integer,
  p_title text,
  p_seconds integer,
  p_finished boolean
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_watch_premium() then
    raise insufficient_privilege;
  end if;
  perform public.save_watch_progress(
    p_kind, p_id, p_title, p_season, p_episode, p_seconds, p_finished
  );
end;
$$;

revoke all on function public.save_watch_progress(text, integer, text, integer, integer, integer, boolean, integer, text, boolean) from public, anon;
grant execute on function public.save_watch_progress(text, integer, text, integer, integer, integer, boolean, integer, text, boolean) to authenticated;
revoke all on function public.delete_playback_progress(text, integer) from public, anon;
grant execute on function public.delete_playback_progress(text, integer) to authenticated;
revoke all on function public.save_premium_progress(text, integer, integer, integer, text, integer, boolean) from public, anon;
grant execute on function public.save_premium_progress(text, integer, integer, integer, text, integer, boolean) to authenticated;
