-- Give admins permanent premium automatically and support timed premium grants.

alter table public.account_premium
  add column if not exists expires_at timestamptz;

create or replace function public.can_watch_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.sessions s
    join auth.users u on u.id = s.user_id
    where s.user_id = auth.uid()
      and s.id::text = auth.jwt()->>'session_id'
      and (s.not_after is null or s.not_after > now())
      and (u.banned_until is null or u.banned_until <= now())
      and (
        public.has_role(auth.uid(), 'admin')
        or exists (
          select 1
          from public.account_premium p
          where p.user_id = auth.uid()
            and (p.expires_at is null or p.expires_at > now())
        )
      )
  );
$$;

create or replace function public.admin_find_account(p_username text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_accounts() then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'name', p.display_name,
      'bio', p.bio,
      'banned', coalesce(u.banned_until > now(), false),
      'premium', (
        public.has_role(p.id, 'admin')
        or exists(
          select 1 from public.account_premium ap
          where ap.user_id = p.id and (ap.expires_at is null or ap.expires_at > now())
        )
      ),
      'premium_expires_at', (
        case
          when public.has_role(p.id, 'admin') then null
          else (select ap.expires_at from public.account_premium ap where ap.user_id = p.id)
        end
      ),
      'protected', public.has_role(p.id, 'admin')
    )
    from public.profiles p
    join auth.users u on u.id = p.id
    where lower(p.username) = lower(trim(p_username))
  );
end;
$$;

create or replace function public.admin_manage_account(p_target uuid, p_action text, p_value text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old_username text;
  new_username text;
  v_expires_at timestamptz;
  v_clean text;
  v_num integer;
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
    when 'grant_premium' then
      v_clean := lower(trim(coalesce(p_value, '')));
      if v_clean = '' or v_clean = 'forever' then
        v_expires_at := null;
      elsif v_clean ~ '^\d+h$' then
        v_num := substring(v_clean from '^(\d+)h$')::integer;
        if v_num <= 0 or v_num > 87600 then raise exception 'Некорректный срок премиума'; end if;
        v_expires_at := now() + make_interval(hours => v_num);
      elsif v_clean ~ '^\d+d$' then
        v_num := substring(v_clean from '^(\d+)d$')::integer;
        if v_num <= 0 or v_num > 3650 then raise exception 'Некорректный срок премиума'; end if;
        v_expires_at := now() + make_interval(days => v_num);
      elsif v_clean ~ '^\d+$' then
        v_num := v_clean::integer;
        if v_num <= 0 or v_num > 3650 then raise exception 'Некорректный срок премиума'; end if;
        v_expires_at := now() + make_interval(days => v_num);
      else
        raise exception 'Некорректный формат срока премиума';
      end if;

      insert into public.account_premium(user_id, expires_at)
      values (p_target, v_expires_at)
      on conflict (user_id) do update set expires_at = excluded.expires_at;
    when 'revoke_premium' then
      delete from public.account_premium where user_id = p_target;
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

revoke all on function public.can_watch_premium() from public, anon;
grant execute on function public.can_watch_premium() to authenticated;
revoke all on function public.admin_find_account(text), public.admin_manage_account(uuid,text,text) from public, anon;
grant execute on function public.admin_find_account(text), public.admin_manage_account(uuid,text,text) to authenticated;
