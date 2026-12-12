-- ============================================================================
-- Supabase 権限・RLS・制約・グループ脱退時整合性の包括ハードニング
-- ============================================================================

-- ============================================================================
-- 1. pin_groups テーブルの直接 INSERT / DELETE 権限を剥奪（RPC・トリガー経由に統一）
-- ============================================================================
revoke insert, update, delete on table public.pin_groups from anon, authenticated;

drop policy if exists "pin_groups_insert_own" on public.pin_groups;
drop policy if exists "pin_groups_delete_own" on public.pin_groups;

-- ============================================================================
-- 2. pins の不要な直接書込 RLS ポリシー削除 & pins_topic_length 制約の検証
-- ============================================================================
revoke insert, update on table public.pins from anon, authenticated;

drop policy if exists "pins_insert_own" on public.pins;
drop policy if exists "pins_update_own" on public.pins;

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and conname = 'pins_topic_length'
      and not convalidated
  ) then
    begin
      alter table public.pins validate constraint pins_topic_length;
    exception when check_violation then
      raise notice 'Constraint pins_topic_length could not be validated due to existing legacy data';
    end;
  end if;
end $$;

-- ============================================================================
-- 3. pin_comments の削除権限拡張 & グループ脱退・強制退出時のコメント自動クリーンアップ
-- ============================================================================
drop policy if exists "pin_comments_delete_own" on public.pin_comments;
create policy "pin_comments_delete_own"
  on public.pin_comments
  for delete
  to authenticated
  using (
    auth.uid() = user_id
    or public.is_pin_owner(pin_id)
  );

create or replace function public.cleanup_member_pin_groups_on_leave()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 1) 脱退・強制退出したメンバーがそのグループに共有していたピン紐付けを解除
  delete from public.pin_groups pg
  using public.pins p
  where pg.pin_id = p.id
    and pg.group_id = old.group_id
    and p.user_id = old.user_id;

  -- 2) 脱退・強制退出したメンバーがそのグループの非公開ピンに残していたコメントを削除
  --    （他に参加中のグループでも共有されているピンや全体公開ピンは対象外）
  delete from public.pin_comments pc
  using public.pins p
  where pc.pin_id = p.id
    and pc.user_id = old.user_id
    and p.user_id <> old.user_id
    and p.is_public = false
    and exists (
      select 1
      from public.pin_groups pg_target
      where pg_target.pin_id = p.id
        and pg_target.group_id = old.group_id
    )
    and not exists (
      select 1
      from public.pin_groups pg_other
      join public.group_members gm_other
        on gm_other.group_id = pg_other.group_id
      where pg_other.pin_id = p.id
        and pg_other.group_id <> old.group_id
        and gm_other.user_id = old.user_id
    );

  return old;
end;
$$;

revoke all on function public.cleanup_member_pin_groups_on_leave() from public, anon, authenticated;

-- ============================================================================
-- 4. グループ名（部屋名）の文字数上限をフロントエンドと同じ 1〜12 文字に統一
-- ============================================================================
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and conname = 'groups_name_max_12'
  ) then
    alter table public.groups
      add constraint groups_name_max_12
      check (char_length(trim(name)) between 1 and 12) not valid;
  end if;

  if exists (
    select 1
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and conname = 'groups_name_max_12'
      and not convalidated
  ) then
    begin
      alter table public.groups validate constraint groups_name_max_12;
    exception when check_violation then
      raise notice 'Constraint groups_name_max_12 could not be validated due to existing legacy data';
    end;
  end if;
end $$;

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

  v_name := trim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 12 then
    raise exception 'グループ名は1〜12文字で入力してください';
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

  v_name := trim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 12 then
    raise exception 'グループ名は1〜12文字で入力してください';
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

-- ============================================================================
-- 5. private.rate_limit_events テーブルの RLS 有効化（多層防御）
-- ============================================================================
alter table private.rate_limit_events enable row level security;

revoke all on table private.rate_limit_events from public, anon, authenticated;
grant all on table private.rate_limit_events to service_role;

notify pgrst, 'reload schema';




