begin;
create table public.browser_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  revision uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now()
);
alter table public.browser_settings enable row level security;
revoke all on public.browser_settings from public, anon, authenticated;
grant select, insert, update on public.browser_settings to authenticated;
create policy browser_owner on public.browser_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into storage.buckets(id, name, public, file_size_limit)
values ('browser-wallpapers','browser-wallpapers',false,6291456);

create policy browser_wallpapers_owner on storage.objects for all to authenticated
  using (bucket_id='browser-wallpapers' and (storage.foldername(name))[1]=(select auth.uid())::text)
  with check (bucket_id='browser-wallpapers' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
