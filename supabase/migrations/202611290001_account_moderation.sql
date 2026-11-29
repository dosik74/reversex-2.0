-- Account operations use live Auth sessions and the existing admin role.
create table public.account_premium (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.account_premium enable row level security;
revoke all on public.account_premium from anon, authenticated;
grant select on public.account_premium to authenticated;
create policy "Read own entitlement" on public.account_premium for select
to authenticated using (auth.uid() = user_id);

create table public.account_moderation_log (
  id bigint generated always as identity primary key,
  actor uuid not null,
  target uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);
alter table public.account_moderation_log enable row level security;
revoke all on public.account_moderation_log from anon, authenticated;

create function public.can_manage_accounts() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role(auth.uid(), 'admin') and exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
    where s.user_id = auth.uid() and s.id::text = auth.jwt()->>'session_id'
      and (u.banned_until is null or u.banned_until <= now())
      and (s.not_after is null or s.not_after > now())
  );
$$;

create function public.admin_find_account(p_username text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_accounts() then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object('id', p.id, 'username', p.username, 'name', p.display_name,
      'bio', p.bio, 'banned', coalesce(u.banned_until > now(), false),
      'premium', exists(select from public.account_premium where user_id = p.id),
      'protected', public.has_role(p.id, 'admin'))
    from public.profiles p join auth.users u on u.id = p.id
    where p.username = trim(p_username)
  );
end;
$$;

create or replace function public.admin_manage_account(p_target uuid, p_action text, p_value text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old_username text;
  new_username text;
begin
  if not public.can_manage_accounts() then raise insufficient_privilege; end if;
  perform 1 from auth.users where id = p_target for update;
  if not found then raise exception 'Аккаунт не найден'; end if;
  if public.has_role(p_target, 'admin') then raise exception 'Аккаунт администратора защищён'; end if;

  case p_action
    when 'kick' then delete from auth.sessions where user_id = p_target;
    when 'ban' then
      update auth.users set banned_until = now() + interval '100 years' where id = p_target;
      delete from auth.sessions where user_id = p_target;
    when 'unban' then update auth.users set banned_until = null where id = p_target;
    when 'grant_premium' then insert into public.account_premium values (p_target) on conflict do nothing;
    when 'revoke_premium' then delete from public.account_premium where user_id = p_target;
    when 'username' then
      new_username := lower(trim(p_value));
      if new_username is null or new_username !~ '^[a-z0-9_]{3,20}$' then
        raise exception 'Ник должен содержать 3–20 латинских букв, цифр или подчёркиваний';
      end if;
      select username into strict old_username from public.profiles where id = p_target for update;
      if exists(select from public.profiles where id <> p_target
          and (lower(username) = new_username or lower(custom_slug) = new_username)) then
        raise exception 'Ник занят';
      end if;
      -- Username/password accounts authenticate through a synthetic email address.
      if exists(select from auth.users where id = p_target and lower(email) = lower(old_username) || '@users.reversex.app') then
        update auth.users set email = new_username || '@users.reversex.app' where id = p_target;
        update auth.identities set identity_data = jsonb_set(identity_data, '{email}', to_jsonb(new_username || '@users.reversex.app'))
          where user_id = p_target and provider = 'email';
      end if;
      update auth.users set raw_user_meta_data = jsonb_set(coalesce(raw_user_meta_data, '{}'), '{username}', to_jsonb(new_username)) where id = p_target;
      update public.profiles set username = new_username where id = p_target;
    when 'name' then
      if coalesce(length(trim(p_value)), 0) not between 1 and 64 then raise exception 'Имя должно содержать от 1 до 64 символов'; end if;
      update public.profiles set display_name = trim(p_value) where id = p_target;
    when 'bio' then
      if length(p_value) > 500 then raise exception 'Описание длиннее 500 символов'; end if;
      update public.profiles set bio = nullif(trim(p_value), '') where id = p_target;
    else raise exception 'Неизвестное действие';
  end case;
  insert into public.account_moderation_log(actor,target,action) values (auth.uid(), p_target, p_action);
end;
$$;
revoke all on function public.can_manage_accounts(), public.admin_find_account(text), public.admin_manage_account(uuid,text,text) from public, anon;
grant execute on function public.can_manage_accounts(), public.admin_find_account(text), public.admin_manage_account(uuid,text,text) to authenticated;
