-- ============================================================================
-- グループ作成上限(10個)・適正レート制限・強制退出時の招待失効・最小権限化
-- ============================================================================

-- ============================================================================
-- 1. private.rate_limit_events テーブル & レート制限ヘルパー関数
-- ============================================================================
create table if not exists private.rate_limit_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_rate_limit_events_user_action_created
  on private.rate_limit_events(user_id, action, created_at desc);

create index if not exists idx_rate_limit_events_created_at
  on private.rate_limit_events(created_at);

revoke all on table private.rate_limit_events from public, anon, authenticated;
grant all on table private.rate_limit_events to service_role;

create or replace function private.check_rate_limit(
  p_user_id uuid,
  p_action text,
  p_window interval,
  p_max_count int,
  p_error_message text
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_recent_count int;
begin
  -- ユーザー単位で直列化し、並列リクエストによる上限すり抜けを防止
  perform 1
  from public.profiles
  where id = p_user_id
  for update;

  select count(*)
  into v_recent_count
  from private.rate_limit_events r
  where r.user_id = p_user_id
    and r.action = p_action
    and r.created_at > now() - p_window;

  if v_recent_count >= p_max_count then
    raise exception '%', p_error_message;
  end if;
end;
$$;

create or replace function private.record_rate_limit_event(
  p_user_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  delete from private.rate_limit_events
  where user_id = p_user_id
    and created_at < now() - interval '24 hours';

  insert into private.rate_limit_events (user_id, action)
  values (p_user_id, p_action);
end;
$$;

revoke all on function private.check_rate_limit(uuid, text, interval, int, text) from public, anon, authenticated;
revoke all on function private.record_rate_limit_event(uuid, text) from public, anon, authenticated;

-- ============================================================================
-- 2. グループ作成 RPC（上限10個 + レート制限）
-- ============================================================================
create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_owned_count int;
  v_group public.groups;
begin
  if v_uid is null then
    raise exception 'グループを作成するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'create_group',
    interval '1 hour',
    10,
    'グループ作成の回数制限に達しました。しばらく時間をおいてお試しください'
  );

  v_name := trim(regexp_replace(coalesce(p_name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception 'グループ名は1〜50文字で入力してください';
  end if;

  select count(*)
  into v_owned_count
  from public.groups g
  where g.created_by = v_uid;

  if v_owned_count >= 10 then
    raise exception '作成できるグループは最大10個までです。不要なグループを削除してから作成してください';
  end if;

  insert into public.groups (name, created_by)
  values (v_name, v_uid)
  returning * into v_group;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_uid, 'owner')
  on conflict (group_id, user_id) do nothing;

  perform private.record_rate_limit_event(v_uid, 'create_group');

  return v_group;
end;
$$;

revoke all on function public.create_group(text) from public, anon, authenticated;
grant execute on function public.create_group(text) to authenticated;

-- ============================================================================
-- 3. ピン投稿 RPC（保有上限なし・1分5件 / 1時間60件の適正レート制限）
-- ============================================================================
create or replace function public.create_pin(
  p_image_url text,
  p_thumbnail_url text,
  p_latitude float8,
  p_longitude float8,
  p_caption text default null,
  p_tags text[] default '{}'::text[],
  p_is_public boolean default true,
  p_group_ids uuid[] default '{}'::uuid[]
)
returns public.pins
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_gid uuid;
  v_pin public.pins;
  v_group_ids uuid[] := coalesce(p_group_ids, '{}'::uuid[]);
  v_tags text[] := coalesce(p_tags, '{}'::text[]);
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
begin
  if v_uid is null then
    raise exception '投稿するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'create_pin',
    interval '1 minute',
    5,
    '短時間に連続して投稿できません。少し時間をおいてお試しください'
  );

  perform private.check_rate_limit(
    v_uid,
    'create_pin',
    interval '1 hour',
    60,
    '1時間あたりの投稿上限に達しました。しばらく時間をおいてお試しください'
  );

  if not public.is_valid_pin_image_path(p_image_url, v_uid) then
    raise exception '不正な画像パスです';
  end if;

  if p_thumbnail_url is not null
    and not public.is_valid_pin_image_path(p_thumbnail_url, v_uid) then
    raise exception '不正なサムネイルパスです';
  end if;

  if p_latitude is null
    or p_latitude <> p_latitude
    or p_latitude < -90
    or p_latitude > 90 then
    raise exception '緯度の値が不正です';
  end if;

  if p_longitude is null
    or p_longitude <> p_longitude
    or p_longitude < -180
    or p_longitude > 180 then
    raise exception '経度の値が不正です';
  end if;

  if v_caption is not null and char_length(v_caption) > 1000 then
    raise exception '気づきメモは1000文字以内で入力してください';
  end if;

  if not public.are_valid_pin_tags(v_tags) then
    raise exception 'タグの形式または件数が不正です';
  end if;

  foreach v_gid in array v_group_ids loop
    if not public.is_group_member(v_gid) then
      raise exception '参加していないグループへは投稿できません';
    end if;
  end loop;

  insert into public.pins (
    user_id,
    group_id,
    image_url,
    thumbnail_url,
    latitude,
    longitude,
    caption,
    tags,
    is_public
  )
  values (
    v_uid,
    null,
    p_image_url,
    p_thumbnail_url,
    p_latitude,
    p_longitude,
    v_caption,
    v_tags,
    coalesce(p_is_public, false)
  )
  returning * into v_pin;

  if coalesce(array_length(v_group_ids, 1), 0) > 0 then
    insert into public.pin_groups (pin_id, group_id)
    select v_pin.id, gid
    from unnest(v_group_ids) as gid
    on conflict (pin_id, group_id) do nothing;
  end if;

  perform private.record_rate_limit_event(v_uid, 'create_pin');

  return v_pin;
end;
$$;

revoke all on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]) to authenticated;

-- ============================================================================
-- 4. 招待発行・参加・グループ名変更・プロフィール更新 RPC のレート制限
-- ============================================================================
create or replace function public.create_group_invite(p_group_id uuid)
returns public.group_invites
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_has_active boolean;
  v_token text;
  v_invite public.group_invites;
  v_attempt int := 0;
begin
  if v_uid is null then
    raise exception '招待リンクを作成するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'create_group_invite',
    interval '1 hour',
    10,
    '招待リンク発行の回数制限に達しました。しばらく時間をおいてお試しください'
  );

  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.created_by = v_uid
    for update
  ) into v_is_owner;

  if not v_is_owner then
    raise exception 'グループ作成者のみ招待リンクを発行できます';
  end if;

  select exists (
    select 1
    from public.group_invites gi
    where gi.group_id = p_group_id
      and gi.revoked_at is null
      and gi.expires_at > now()
      and (gi.max_uses is null or gi.use_count < gi.max_uses)
  ) into v_has_active;

  if v_has_active then
    raise exception 'すでに有効な招待リンクが存在します。有効期限（72時間）が切れるか、利用上限（10回）に達してから再発行してください';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_token := public.generate_invite_token();

    begin
      insert into public.group_invites (
        group_id,
        token,
        created_by,
        expires_at,
        max_uses
      )
      values (
        p_group_id,
        v_token,
        v_uid,
        now() + interval '72 hours',
        10
      )
      returning * into v_invite;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception '招待トークンの生成に失敗しました。もう一度お試しください';
      end if;
    end;
  end loop;

  perform private.record_rate_limit_event(v_uid, 'create_group_invite');

  return v_invite;
end;
$$;

revoke all on function public.create_group_invite(uuid) from public, anon, authenticated;
grant execute on function public.create_group_invite(uuid) to authenticated;

create or replace function public.join_group_by_invite(p_token text)
returns public.groups
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
  v_invite public.group_invites;
  v_group public.groups;
  v_already_member boolean;
begin
  if v_uid is null then
    raise exception 'グループに参加するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'join_group_by_invite',
    interval '15 minutes',
    20,
    'グループ参加の操作が多すぎます。しばらく時間をおいてお試しください'
  );

  if v_token !~ '^[A-Za-z0-9_-]{24,64}$' then
    raise exception '招待リンクの形式が正しくありません';
  end if;

  select *
  into v_invite
  from public.group_invites gi
  where gi.token = v_token
  for update;

  if not found then
    raise exception '指定された招待リンクが見つかりませんでした';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'この招待リンクはすでに無効化されています';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'この招待リンクは有効期限が切れています';
  end if;

  select *
  into v_group
  from public.groups g
  where g.id = v_invite.group_id;

  if not found then
    raise exception '招待先のグループが見つかりませんでした';
  end if;

  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = v_group.id
      and gm.user_id = v_uid
  ) into v_already_member;

  if v_already_member then
    return v_group;
  end if;

  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'この招待リンクは利用回数の上限に達しました';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_uid, 'member')
  on conflict (group_id, user_id) do nothing;

  update public.group_invites
  set use_count = use_count + 1
  where id = v_invite.id;

  perform private.record_rate_limit_event(v_uid, 'join_group_by_invite');

  return v_group;
end;
$$;

revoke all on function public.join_group_by_invite(text) from public, anon, authenticated;
grant execute on function public.join_group_by_invite(text) to authenticated;

create or replace function public.rename_group(
  p_group_id uuid,
  p_name text
)
returns public.groups
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_group public.groups;
begin
  if v_uid is null then
    raise exception 'グループ名を変更するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'rename_group',
    interval '1 hour',
    20,
    'グループ名変更の回数制限に達しました。しばらく時間をおいてお試しください'
  );

  v_name := trim(regexp_replace(coalesce(p_name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception 'グループ名は1〜50文字で入力してください';
  end if;

  update public.groups
  set name = v_name
  where id = p_group_id
    and created_by = v_uid
  returning * into v_group;

  if not found then
    raise exception '対象のグループが見つからないか、変更権限がありません';
  end if;

  perform private.record_rate_limit_event(v_uid, 'rename_group');

  return v_group;
end;
$$;

revoke all on function public.rename_group(uuid, text) from public, anon, authenticated;
grant execute on function public.rename_group(uuid, text) to authenticated;

create or replace function public.update_profile(
  p_name text,
  p_icon_url text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_icon_url text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'プロフィールを更新するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'update_profile',
    interval '15 minutes',
    15,
    'プロフィール更新の回数制限に達しました。しばらく時間をおいてお試しください'
  );

  v_name := trim(regexp_replace(coalesce(p_name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception '表示名は1〜50文字で入力してください';
  end if;

  v_icon_url := nullif(trim(coalesce(p_icon_url, '')), '');
  if not public.is_valid_profile_icon_url(v_icon_url, v_uid) then
    raise exception '不正なアイコン画像パスまたはURLです';
  end if;

  insert into public.profiles (id, name, icon_url)
  values (v_uid, v_name, v_icon_url)
  on conflict (id) do update
  set
    name = excluded.name,
    icon_url = excluded.icon_url
  returning * into v_profile;

  perform private.record_rate_limit_event(v_uid, 'update_profile');

  return v_profile;
end;
$$;

revoke all on function public.update_profile(text, text) from public, anon, authenticated;
grant execute on function public.update_profile(text, text) to authenticated;

-- ============================================================================
-- 5. メンバー強制退出時に有効な招待リンクも自動失効（案B）
-- ============================================================================
create or replace function public.remove_group_member(
  p_group_id uuid,
  p_target_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_deleted int;
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;

  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.created_by = v_uid
  ) into v_is_owner;

  if not v_is_owner then
    raise exception 'グループ作成者のみメンバーを退出させることができます';
  end if;

  if p_target_user_id = v_uid then
    raise exception 'グループ作成者自身を退出させることはできません';
  end if;

  delete from public.group_members gm
  where gm.group_id = p_group_id
    and gm.user_id = p_target_user_id
    and gm.role <> 'owner';

  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    raise exception '対象のメンバーが見つかりませんでした';
  end if;

  -- 再参加を防ぐため、発行中の有効な招待リンクをすべて無効化
  update public.group_invites
  set revoked_at = now()
  where group_id = p_group_id
    and revoked_at is null;
end;
$$;

revoke all on function public.remove_group_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- ============================================================================
-- 6. 最小権限化（pins 直接書込禁止・不要テーブル権限剥奪・制約検証）
-- ============================================================================
revoke insert, update on table public.pins from anon, authenticated;
drop policy if exists "pins_insert_own" on public.pins;
drop policy if exists "pins_update_own" on public.pins;

revoke all on table public.groups from anon;
revoke all on table public.group_members from anon;
revoke all on table public.pin_groups from anon;
revoke insert, update on table public.group_members from authenticated;
revoke update on table public.pin_groups from authenticated;

grant all on table public.pins to service_role;
grant all on table public.profiles to service_role;
grant all on table public.groups to service_role;
grant all on table public.group_members to service_role;
grant all on table public.pin_groups to service_role;
grant all on table public.group_invites to service_role;

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conrelid::regclass as tbl, conname
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and not convalidated
      and conname in (
        'pins_latitude_valid',
        'pins_longitude_valid',
        'pins_caption_length',
        'pins_tags_valid',
        'pins_image_path_valid',
        'pins_thumbnail_path_valid',
        'profiles_name_length',
        'profiles_icon_url_valid'
      )
  loop
    begin
      execute format('alter table %s validate constraint %I', v_constraint.tbl, v_constraint.conname);
    exception when check_violation then
      raise notice 'Constraint % on % could not be validated due to existing legacy data', v_constraint.conname, v_constraint.tbl;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';
