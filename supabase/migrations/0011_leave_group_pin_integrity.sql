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

-- pins_update_own にも group_id is null 制約を再確認
drop policy if exists "pins_update_own" on public.pins;
create policy "pins_update_own"
  on public.pins
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and group_id is null
    and latitude >= -90 and latitude <= 90 and latitude = latitude
    and longitude >= -180 and longitude <= 180 and longitude = longitude
    and (caption is null or char_length(caption) <= 1000)
    and public.are_valid_pin_tags(tags)
    and public.is_valid_pin_image_path(image_url, auth.uid())
    and (
      thumbnail_url is null
      or public.is_valid_pin_image_path(thumbnail_url, auth.uid())
    )
  );

notify pgrst, 'reload schema';
