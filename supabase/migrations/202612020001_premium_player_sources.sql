-- Each row describes a specific rendition and Russian audio track for one movie or episode.
create table public.premium_player_sources (
  kind text not null check (kind in ('movie', 'tv')),
  tmdb_id integer not null check (tmdb_id > 0),
  season integer not null,
  episode integer not null,
  provider text not null check (provider in ('Collaps', 'Alloha', 'Vibix')),
  embed_url text not null check (embed_url ~ '^https://[^[:space:]]+$'),
  audio_language text not null,
  audio_label text not null check (length(trim(audio_label)) > 0),
  height integer not null check (height > 0),
  bitrate_bps integer not null check (bitrate_bps > 0),
  primary key (kind, tmdb_id, season, episode, provider),
  check ((kind = 'movie' and season = 0 and episode = 0)
      or (kind = 'tv' and season >= 0 and episode > 0))
);

alter table public.premium_player_sources enable row level security;
revoke all on public.premium_player_sources from public, anon, authenticated;
grant select on public.premium_player_sources to authenticated;
grant select, insert, update, delete on public.premium_player_sources to service_role;
create policy "Premium members can read qualifying streams"
on public.premium_player_sources for select to authenticated using (
  (select public.can_watch_premium())
  and audio_language in ('ru', 'rus') and height >= 1080 and bitrate_bps >= 5000000
);
