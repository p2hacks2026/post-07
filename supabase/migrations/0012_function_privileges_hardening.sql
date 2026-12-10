-- ============================================================================
-- DB 関数の PUBLIC 実行権限剥奪および不要な anon 権限の削除（最小権限化）
-- ============================================================================

-- pin_groups は未ログイン(anon)での直接 SELECT 不要
revoke select on table public.pin_groups from anon;

-- ============================================================================
-- 1. authenticated のみに許可する関数・RPC
-- ============================================================================
revoke all on function public.is_group_member(uuid) from public, anon, authenticated;
grant execute on function public.is_group_member(uuid) to authenticated;

revoke all on function public.is_pin_in_my_groups(uuid) from public, anon, authenticated;
grant execute on function public.is_pin_in_my_groups(uuid) to authenticated;

revoke all on function public.is_pin_owner(uuid) from public, anon, authenticated;
grant execute on function public.is_pin_owner(uuid) to authenticated;

revoke all on function public.create_group(text) from public, anon, authenticated;
grant execute on function public.create_group(text) to authenticated;

revoke all on function public.rename_group(uuid, text) from public, anon, authenticated;
grant execute on function public.rename_group(uuid, text) to authenticated;

revoke all on function public.create_group_invite(uuid, int, int) from public, anon, authenticated;
grant execute on function public.create_group_invite(uuid, int, int) to authenticated;

revoke all on function public.revoke_group_invite(uuid) from public, anon, authenticated;
grant execute on function public.revoke_group_invite(uuid) to authenticated;

revoke all on function public.join_group_by_invite(text) from public, anon, authenticated;
grant execute on function public.join_group_by_invite(text) to authenticated;

revoke all on function public.remove_group_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

revoke all on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]) to authenticated;

revoke all on function public.is_valid_pin_image_path(text, uuid) from public, anon, authenticated;
grant execute on function public.is_valid_pin_image_path(text, uuid) to authenticated;

revoke all on function public.is_valid_profile_icon_url(text) from public, anon, authenticated;
grant execute on function public.is_valid_profile_icon_url(text) to authenticated;

revoke all on function public.are_valid_pin_tags(text[]) from public, anon, authenticated;
grant execute on function public.are_valid_pin_tags(text[]) to authenticated;

-- ============================================================================
-- 2. anon / authenticated 両方に許可する公開判定・プレビュー関数
-- ============================================================================
revoke all on function public.can_access_pin_image(text) from public, anon, authenticated;
grant execute on function public.can_access_pin_image(text) to anon, authenticated;

revoke all on function public.can_view_profile(uuid) from public, anon, authenticated;
grant execute on function public.can_view_profile(uuid) to anon, authenticated;

revoke all on function public.get_group_invite_preview(text) from public, anon, authenticated;
grant execute on function public.get_group_invite_preview(text) to anon, authenticated;

-- ============================================================================
-- 3. 内部専用関数（API ロールからの直接実行を禁止）
-- ============================================================================
revoke all on function public.generate_invite_token() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.cleanup_member_pin_groups_on_leave() from public, anon, authenticated;

notify pgrst, 'reload schema';
