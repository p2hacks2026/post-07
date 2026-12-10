-- ============================================================================
-- グループ脱退・強制退出時のピン共有自動解除トリガー＆ピン更新整合性強化
-- ============================================================================

create or replace function public.cleanup_member_pin_groups_on_leave()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.pin_groups pg
  using public.pins p
  where pg.pin_id = p.id
    and pg.group_id = old.group_id
    and p.user_id = old.user_id;

  return old;
end;
$$;

revoke all on function public.cleanup_member_pin_groups_on_leave() from public, anon, authenticated;

drop trigger if exists on_group_member_deleted on public.group_members;
create trigger on_group_member_deleted
  after delete on public.group_members
  for each row execute procedure public.cleanup_member_pin_groups_on_leave();

notify pgrst, 'reload schema';
