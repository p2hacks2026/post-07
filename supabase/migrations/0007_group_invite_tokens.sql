-- ============================================================================
-- 12桁グループIDを廃止し、有効期限・回数制限付き招待トークンと強制退出RPCを追加
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. group_invites テーブル作成
-- ============================================================================
create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{24,64}$'),
  created_by uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  max_uses int check (max_uses is null or max_uses between 1 and 1000),
  use_count int not null default 0 check (use_count >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_group_invites_group_id on public.group_invites(group_id);

alter table public.group_invites enable row level security;

drop policy if exists "group_invites_select_owner" on public.group_invites;
create policy "group_invites_select_owner"
  on public.group_invites
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.groups g
      where g.id = group_id
        and g.created_by = auth.uid()
    )
  );

revoke all on table public.group_invites from anon, authenticated;
grant select on table public.group_invites to authenticated;
grant all on table public.group_invites to service_role;

-- ============================================================================
-- 2. 旧12桁ID関連関数および groups.code カラムの廃止
-- ============================================================================
drop function if exists public.join_group_by_code(text);
drop function if exists public.get_group_preview_by_code(text);
drop function if exists public.generate_group_code();

alter table public.groups drop column if exists code;

-- ============================================================================
-- 3. 招待トークン生成関数（内部専用）
-- ============================================================================
create or replace function public.generate_invite_token()
returns text
language sql
volatile
security definer
set search_path = public, extensions
as $$
  select rtrim(replace(replace(encode(gen_random_bytes(24), 'base64'), '+', '-'), '/', '_'), '=');
$$;

revoke all on function public.generate_invite_token() from public, anon, authenticated;

-- ============================================================================
-- 4. create_group RPC 更新（code なし）
-- ============================================================================
create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := trim(coalesce(p_name, ''));
  v_group public.groups;
begin
  if v_uid is null then
    raise exception 'グループを作成するにはログインが必要です';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception 'グループ名は1〜50文字で入力してください';
  end if;

  insert into public.groups (name, created_by)
  values (v_name, v_uid)
  returning * into v_group;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_uid, 'owner')
  on conflict (group_id, user_id) do nothing;

  return v_group;
end;
$$;

revoke all on function public.create_group(text) from public;
grant execute on function public.create_group(text) to authenticated;

-- ============================================================================
-- 5. 招待リンク発行・失効 RPC
-- ============================================================================
create or replace function public.create_group_invite(
  p_group_id uuid,
  p_expires_in_hours int default 24,
  p_max_uses int default null
)
returns public.group_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_active_count int;
  v_token text;
  v_invite public.group_invites;
  v_attempt int := 0;
begin
  if v_uid is null then
    raise exception '招待リンクを作成するにはログインが必要です';
  end if;

  if p_expires_in_hours is null or p_expires_in_hours < 1 or p_expires_in_hours > 168 then
    raise exception '有効期限は1〜168時間（最大7日）で指定してください';
  end if;

  if p_max_uses is not null and (p_max_uses < 1 or p_max_uses > 1000) then
    raise exception '利用回数上限は1〜1000回または無制限で指定してください';
  end if;

  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.created_by = v_uid
  ) into v_is_owner;

  if not v_is_owner then
    raise exception 'グループ作成者のみ招待リンクを発行できます';
  end if;

  select count(*)
  into v_active_count
  from public.group_invites gi
  where gi.group_id = p_group_id
    and gi.revoked_at is null
    and gi.expires_at > now()
    and (gi.max_uses is null or gi.use_count < gi.max_uses);

  if v_active_count >= 10 then
    raise exception '有効な招待リンクは1グループあたり最大10件までです。不要なリンクを失効させてください';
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
        now() + make_interval(hours => p_expires_in_hours),
        p_max_uses
      )
      returning * into v_invite;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception '招待トークンの生成に失敗しました。もう一度お試しください';
      end if;
    end;
  end loop;

  return v_invite;
end;
$$;

revoke all on function public.create_group_invite(uuid, int, int) from public;
grant execute on function public.create_group_invite(uuid, int, int) to authenticated;

create or replace function public.revoke_group_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_updated int;
begin
  if v_uid is null then
    raise exception 'ログインが必要です';
  end if;

  update public.group_invites gi
  set revoked_at = now()
  from public.groups g
  where gi.id = p_invite_id
    and gi.group_id = g.id
    and g.created_by = v_uid
    and gi.revoked_at is null;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception '対象の招待リンクが見つからないか、操作権限がありません';
  end if;
end;
$$;

revoke all on function public.revoke_group_invite(uuid) from public;
grant execute on function public.revoke_group_invite(uuid) to authenticated;

-- ============================================================================
-- 6. 招待プレビュー・参加 RPC
-- ============================================================================
create or replace function public.get_group_invite_preview(p_token text)
returns table (
  group_name text,
  expires_at timestamptz,
  remaining_uses int
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_token text := trim(coalesce(p_token, ''));
begin
  if v_token !~ '^[A-Za-z0-9_-]{24,64}$' then
    return;
  end if;

  return query
  select
    g.name as group_name,
    gi.expires_at,
    case
      when gi.max_uses is null then null
      else greatest(gi.max_uses - gi.use_count, 0)
    end as remaining_uses
  from public.group_invites gi
  join public.groups g on g.id = gi.group_id
  where gi.token = v_token
    and gi.revoked_at is null
    and gi.expires_at > now()
    and (gi.max_uses is null or gi.use_count < gi.max_uses);
end;
$$;

revoke all on function public.get_group_invite_preview(text) from public;
grant execute on function public.get_group_invite_preview(text) to anon, authenticated;

create or replace function public.join_group_by_invite(p_token text)
returns public.groups
language plpgsql
security definer
set search_path = public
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

  return v_group;
end;
$$;

revoke all on function public.join_group_by_invite(text) from public;
grant execute on function public.join_group_by_invite(text) to authenticated;

-- ============================================================================
-- 7. メンバー強制退出 RPC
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
end;
$$;

revoke all on function public.remove_group_member(uuid, uuid) from public;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
