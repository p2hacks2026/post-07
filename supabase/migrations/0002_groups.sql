-- ============================================================================
-- グループ機能追加マイグレーション（単一切替・12桁固有数値ID・RLS・RPC）
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. groups テーブル
-- ============================================================================
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{12}$'),
  name text not null check (char_length(trim(name)) between 1 and 50),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. group_members テーブル
-- ============================================================================
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_members_user_id on public.group_members(user_id);

-- ============================================================================
-- 3. pins テーブルに group_id を追加（NULL = 全体への投稿）
-- ============================================================================
alter table public.pins
  add column if not exists group_id uuid references public.groups(id) on delete cascade;

create index if not exists idx_pins_group_id on public.pins(group_id);

-- ============================================================================
-- 4. RLS ヘルパー関数 & 12桁コード生成関数
-- ============================================================================
create or replace function public.is_group_member(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = target_group_id
      and gm.user_id = auth.uid()
  );
$$;

create or replace function public.generate_group_code()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  raw_bytes bytea;
  result text := '';
  i int;
  digit int;
begin
  raw_bytes := gen_random_bytes(12);
  for i in 0..11 loop
    if i = 0 then
      digit := (get_byte(raw_bytes, i) % 9) + 1;
    else
      digit := get_byte(raw_bytes, i) % 10;
    end if;
    result := result || digit::text;
  end loop;
  return result;
end;
$$;

-- ============================================================================
-- 5. RLS ポリシー設定
-- ============================================================================
alter table public.groups enable row level security;
alter table public.group_members enable row level security;

-- groups: 所属メンバーまたは作成者のみ閲覧可、作成・更新・削除は作成者のみ
drop policy if exists "groups_select_member" on public.groups;
create policy "groups_select_member"
  on public.groups
  for select
  to authenticated
  using (public.is_group_member(id) or created_by = auth.uid());

drop policy if exists "groups_insert_creator" on public.groups;
create policy "groups_insert_creator"
  on public.groups
  for insert
  to authenticated
  with check (auth.uid() = created_by);

drop policy if exists "groups_update_creator" on public.groups;
create policy "groups_update_creator"
  on public.groups
  for update
  to authenticated
  using (auth.uid() = created_by)
  with check (auth.uid() = created_by);

drop policy if exists "groups_delete_creator" on public.groups;
create policy "groups_delete_creator"
  on public.groups
  for delete
  to authenticated
  using (auth.uid() = created_by);

-- group_members: 同じグループのメンバーのみ閲覧可、一般メンバー本人のみ脱退可
-- （追加は RPC 経由のみ許可）
drop policy if exists "group_members_select_member" on public.group_members;
create policy "group_members_select_member"
  on public.group_members
  for select
  to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "group_members_delete_self" on public.group_members;
create policy "group_members_delete_self"
  on public.group_members
  for delete
  to authenticated
  using (auth.uid() = user_id and role <> 'owner');

-- pins: 全体投稿（group_id is null）は未ログイン含め全員閲覧可、
--       グループ投稿は所属メンバーのみ閲覧・投稿・更新可
drop policy if exists "pins_select_all" on public.pins;
drop policy if exists "pins_select_visible" on public.pins;
create policy "pins_select_visible"
  on public.pins
  for select
  using (
    group_id is null
    or (auth.uid() is not null and public.is_group_member(group_id))
  );

drop policy if exists "pins_insert_own" on public.pins;
create policy "pins_insert_own"
  on public.pins
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and (group_id is null or public.is_group_member(group_id))
  );

drop policy if exists "pins_update_own" on public.pins;
create policy "pins_update_own"
  on public.pins
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (group_id is null or public.is_group_member(group_id))
  );

-- ============================================================================
-- 6. RPC 関数（グループ作成 / ID参加 / 招待プレビュー）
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
  v_code text;
  v_group public.groups;
  v_attempt int := 0;
begin
  if v_uid is null then
    raise exception 'グループを作成するにはログインが必要です';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception 'グループ名は1〜50文字で入力してください';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_code := public.generate_group_code();

    begin
      insert into public.groups (code, name, created_by)
      values (v_code, v_name, v_uid)
      returning * into v_group;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception 'グループIDの生成に失敗しました。もう一度お試しください';
      end if;
    end;
  end loop;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_uid, 'owner')
  on conflict (group_id, user_id) do nothing;

  return v_group;
end;
$$;

grant execute on function public.create_group(text) to authenticated;

create or replace function public.join_group_by_code(p_code text)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_group public.groups;
begin
  if v_uid is null then
    raise exception 'グループに参加するにはログインが必要です';
  end if;

  if v_code !~ '^[0-9]{12}$' then
    raise exception 'グループIDは12桁の数字で入力してください';
  end if;

  select * into v_group
  from public.groups
  where code = v_code;

  if not found then
    raise exception '指定されたグループIDが見つかりませんでした';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_uid, 'member')
  on conflict (group_id, user_id) do nothing;

  return v_group;
end;
$$;

grant execute on function public.join_group_by_code(text) to authenticated;

create or replace function public.get_group_preview_by_code(p_code text)
returns table (
  id uuid,
  code text,
  name text,
  member_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
begin
  if v_code !~ '^[0-9]{12}$' then
    return;
  end if;

  return query
  select
    g.id,
    g.code,
    g.name,
    count(gm.user_id)::bigint as member_count
  from public.groups g
  left join public.group_members gm on gm.group_id = g.id
  where g.code = v_code
  group by g.id, g.code, g.name;
end;
$$;

grant execute on function public.get_group_preview_by_code(text) to anon, authenticated;

-- ============================================================================
-- 7. Realtime 購読の有効化（冪等） & PostgREST スキーマリロード
-- ============================================================================
do $$
begin
  alter publication supabase_realtime add table public.groups;
exception when duplicate_object then
  null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.group_members;
exception when duplicate_object then
  null;
end $$;

notify pgrst, 'reload schema';
