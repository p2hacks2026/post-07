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

