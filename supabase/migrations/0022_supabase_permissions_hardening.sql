-- ============================================================================
-- Supabase 権限・RLS・制約・グループ脱退時整合性の包括ハードニング
-- ============================================================================

-- ============================================================================
-- 1. pin_groups テーブルの直接 INSERT / DELETE 権限を剥奪（RPC・トリガー経由に統一）
-- ============================================================================
revoke insert, update, delete on table public.pin_groups from anon, authenticated;

drop policy if exists "pin_groups_insert_own" on public.pin_groups;
drop policy if exists "pin_groups_delete_own" on public.pin_groups;
