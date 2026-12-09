-- ============================================================================
-- groups / group_members テーブルおよび helper 関数の権限付与
-- ============================================================================

grant select, insert, update, delete on table public.groups to authenticated;
grant select, delete on table public.group_members to authenticated;
grant all on table public.groups to service_role;
grant all on table public.group_members to service_role;
grant execute on function public.is_group_member(uuid) to authenticated;

notify pgrst, 'reload schema';
