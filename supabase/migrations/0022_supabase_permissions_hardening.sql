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


