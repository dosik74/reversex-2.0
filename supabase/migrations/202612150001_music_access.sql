begin;
create table public.music_access (
 singleton boolean primary key default true check (singleton),
 mode text not null default 'closed' check (mode in ('closed','selected','everyone'))
);
insert into public.music_access default values;
create table public.music_allowed_users (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.music_access enable row level security;
alter table public.music_allowed_users enable row level security;
revoke all on public.music_access, public.music_allowed_users from public, anon, authenticated;

create function public.can_access_music() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.music_access where mode='everyone' or
 (mode='selected' and exists(select from public.music_allowed_users where user_id=auth.uid())))
$$;
revoke all on function public.can_access_music() from public;
grant execute on function public.can_access_music() to anon,authenticated;

create function public.admin_music_access(p_mode text default null,p_username text default null,p_remove uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if public.can_manage_accounts() is not true then raise insufficient_privilege; end if;
 if p_mode is not null then
   update public.music_access set mode=p_mode where singleton;
 elsif p_username is not null then
   select id into target from public.profiles where username=trim(p_username);
   if target is null then raise exception 'Пользователь не найден'; end if;
   insert into public.music_allowed_users values(target) on conflict do nothing;
 elsif p_remove is not null then
   delete from public.music_allowed_users where user_id=p_remove;
 end if;
 return jsonb_build_object('mode',(select mode from public.music_access),
 'users',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'username',p.username) order by p.username)
 from public.music_allowed_users a left join public.profiles p on p.id=a.user_id),'[]'::jsonb));
end;
$$;
revoke all on function public.admin_music_access(text,text,uuid) from public,anon;
grant execute on function public.admin_music_access(text,text,uuid) to authenticated;

create policy music_enabled on public.user_music as restrictive for all to authenticated
 using ((select public.can_access_music())) with check ((select public.can_access_music()));
create policy music_enabled on public.music_lists as restrictive for all to authenticated
 using ((select public.can_access_music())) with check ((select public.can_access_music()));

create or replace function public.music_chart()
returns table(title text,artist text,score numeric,votes bigint)
language sql stable security definer set search_path=''
as $$
 select min(m.title),min(m.artist),round(avg(m.rating),2),count(*)
 from public.user_music m where m.rating is not null and (select public.can_access_music())
 group by m.track_key order by avg(m.rating) desc,count(*) desc,m.track_key limit 100
$$;
commit;
