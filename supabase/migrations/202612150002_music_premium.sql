begin;
alter table public.music_access drop constraint if exists music_access_mode_check;
alter table public.music_access add constraint music_access_mode_check
  check (mode in ('closed','selected','everyone','premium'));
alter table public.music_access alter column mode set default 'premium';

create or replace function public.can_access_music() returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.music_access where
      mode='everyone'
      or (mode='premium' and auth.uid() is not null and public.can_watch_premium())
      or (mode='selected' and exists (
        select 1 from public.music_allowed_users where user_id=auth.uid()
      ))
  )
$$;

-- Preserve existing custom allowlists and public deployments.
update public.music_access set mode='premium' where mode='closed';
commit;
