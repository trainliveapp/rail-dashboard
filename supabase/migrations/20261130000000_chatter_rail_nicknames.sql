alter table public.chat_profiles
  add column if not exists color_token text;

alter table public.chat_messages
  add column if not exists author_color_token text;

alter table public.chat_profiles
  drop constraint if exists chat_profiles_handle_format,
  drop constraint if exists chat_profiles_display_name_valid;

create unique index if not exists chat_profiles_handle_ci_uidx
  on public.chat_profiles (lower(handle));

lock table public.chat_profiles in exclusive mode;

create or replace function public.chat_random_nickname()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_prefixes text[] := array[
    'Rail', 'Metro', 'Platform', 'Signal', 'Track',
    'Station', 'Transit', 'Express', 'Route', 'Commuter'
  ];
  v_words text[] := array[
    'Fox', 'Owl', 'Robin', 'Hare', 'Heron', 'Swift',
    'Lynx', 'Otter', 'Finch', 'Badger', 'Conductor', 'Pacer'
  ];
  v_candidate text;
  v_attempt integer;
begin
  for v_attempt in 1..100 loop
    v_candidate :=
      v_prefixes[1 + floor(pg_catalog.random() * pg_catalog.array_length(v_prefixes, 1))::integer]
      || v_words[1 + floor(pg_catalog.random() * pg_catalog.array_length(v_words, 1))::integer]
      || floor(pg_catalog.random() * 1000)::integer::text;
    if char_length(v_candidate) between 2 and 16 then
      return v_candidate;
    end if;
  end loop;

  raise exception 'CHAT_NICKNAME_GENERATION_FAILED';
end;
$$;

revoke all on function public.chat_random_nickname() from public, anon, authenticated;

do $$
declare
  v_profile record;
  v_nickname text;
  v_color text;
  v_attempt integer;
  v_index integer := 0;
  v_colors text[] := array[
    'blue', 'green', 'violet', 'rose', 'cyan', 'amber',
    'indigo', 'slate', 'teal', 'magenta', 'orange', 'forest'
  ];
begin
  for v_profile in
    select user_id, handle, display_name, color_token
    from public.chat_profiles
    order by user_id
  loop
    v_index := v_index + 1;
    v_color := coalesce(
      v_profile.color_token,
      v_colors[1 + ((v_index - 1) % pg_catalog.array_length(v_colors, 1))]
    );

    if v_profile.handle ~ '^[A-Za-z][A-Za-z0-9]{1,15}$'
       and v_profile.display_name = v_profile.handle then
      update public.chat_profiles
        set color_token = v_color
        where user_id = v_profile.user_id;
      v_nickname := v_profile.handle;
    else
      for v_attempt in 1..100 loop
        v_nickname := public.chat_random_nickname();
        begin
          update public.chat_profiles
            set handle = v_nickname,
                display_name = v_nickname,
                color_token = v_color
            where user_id = v_profile.user_id;
          exit;
        exception when unique_violation then
          if v_attempt = 100 then
            raise exception 'CHAT_NICKNAME_ALLOCATION_FAILED';
          end if;
        end;
      end loop;
    end if;

    update public.chat_messages
      set username = v_nickname,
          author_handle = v_nickname,
          author_color_token = v_color
      where author_id = v_profile.user_id;
  end loop;
end;
$$;

alter table public.chat_profiles
  alter column color_token set not null,
  alter column color_token set default 'blue',
  add constraint chat_profiles_handle_format
    check (handle ~ '^[A-Za-z][A-Za-z0-9]{1,15}$'),
  add constraint chat_profiles_display_name_matches_handle
    check (display_name = handle),
  add constraint chat_profiles_color_token_valid
    check (color_token in (
      'blue', 'green', 'violet', 'rose', 'cyan', 'amber',
      'indigo', 'slate', 'teal', 'magenta', 'orange', 'forest'
    ));

alter table public.chat_messages
  add constraint chat_messages_author_color_token_valid
  check (
    author_color_token is null
    or author_color_token in (
      'blue', 'green', 'violet', 'rose', 'cyan', 'amber',
      'indigo', 'slate', 'teal', 'magenta', 'orange', 'forest'
    )
  );

revoke all on public.chat_profiles from public, anon, authenticated;
grant select (handle, display_name, color_token)
  on public.chat_profiles to anon, authenticated;

create or replace function public.create_chat_profile_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nickname text;
  v_color text;
  v_colors text[] := array[
    'blue', 'green', 'violet', 'rose', 'cyan', 'amber',
    'indigo', 'slate', 'teal', 'magenta', 'orange', 'forest'
  ];
  v_attempt integer;
begin
  if p_user_id is null then
    raise exception 'CHAT_PROFILE_USER_REQUIRED';
  end if;
  if exists (select 1 from public.chat_profiles where user_id = p_user_id) then
    return;
  end if;

  v_color := v_colors[
    1 + floor(pg_catalog.random() * pg_catalog.array_length(v_colors, 1))::integer
  ];

  for v_attempt in 1..100 loop
    v_nickname := public.chat_random_nickname();
    begin
      insert into public.chat_profiles (user_id, handle, display_name, color_token)
      values (p_user_id, v_nickname, v_nickname, v_color);
      return;
    exception when unique_violation then
      if exists (select 1 from public.chat_profiles where user_id = p_user_id) then
        return;
      end if;
    end;
  end loop;

  raise exception 'CHAT_NICKNAME_ALLOCATION_FAILED';
end;
$$;

drop function if exists public.set_chat_display_name(text);
drop function if exists public.get_my_chat_profile();

create function public.get_my_chat_profile()
returns table (handle text, display_name text, color_token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'CHAT_AUTH_REQUIRED';
  end if;

  perform public.create_chat_profile_for_user(v_user_id);
  return query
    select p.handle, p.display_name, p.color_token
    from public.chat_profiles p
    where p.user_id = v_user_id;
end;
$$;

revoke all on function public.get_my_chat_profile() from public, anon, authenticated;
grant execute on function public.get_my_chat_profile() to authenticated;

create or replace function public.send_chat_message(
  p_client_message_id uuid,
  p_message text,
  p_line text,
  p_channel_id text,
  p_image_url text default null,
  p_video_url text default null
)
returns setof public.chat_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.chat_profiles%rowtype;
  v_saved public.chat_messages%rowtype;
  v_message text := coalesce(p_message, '');
  v_sent_count integer;
begin
  if v_user_id is null then
    raise exception 'CHAT_AUTH_REQUIRED';
  end if;
  if p_client_message_id is null then
    raise exception 'CHAT_CLIENT_MESSAGE_ID_REQUIRED';
  end if;
  if p_line is null or p_channel_id is null
     or btrim(p_line) = '' or btrim(p_channel_id) = '' then
    raise exception 'CHAT_CHANNEL_INVALID';
  end if;
  if char_length(v_message) > 2000 then
    raise exception 'CHAT_MESSAGE_TOO_LONG';
  end if;
  if btrim(v_message) = '' and p_image_url is null and p_video_url is null then
    raise exception 'CHAT_MESSAGE_EMPTY';
  end if;

  perform public.create_chat_profile_for_user(v_user_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_user_id::text));

  select * into v_saved
    from public.chat_messages m
    where m.author_id = v_user_id
      and m.client_message_id = p_client_message_id;
  if found then
    return next v_saved;
    return;
  end if;

  select count(*) into v_sent_count
    from public.chat_messages m
    where m.author_id = v_user_id
      and m.created_at >= now() - interval '1 minute';
  if v_sent_count >= 10 then
    raise exception 'CHAT_RATE_LIMITED';
  end if;

  select * into v_profile
    from public.chat_profiles p
    where p.user_id = v_user_id;

  insert into public.chat_messages (
    username, message, line, channel_id, image_url, video_url,
    author_id, author_handle, author_color_token, client_message_id
  )
  values (
    v_profile.handle, v_message, p_line, p_channel_id, p_image_url, p_video_url,
    v_user_id, v_profile.handle, v_profile.color_token, p_client_message_id
  )
  on conflict (author_id, client_message_id)
    where author_id is not null and client_message_id is not null
    do nothing
  returning * into v_saved;

  if not found then
    select * into v_saved
      from public.chat_messages m
      where m.author_id = v_user_id
        and m.client_message_id = p_client_message_id;
  end if;

  return next v_saved;
end;
$$;

revoke all on function public.create_chat_profile_for_user(uuid) from public, anon, authenticated;
revoke all on function public.send_chat_message(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.send_chat_message(uuid, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
