-- ============================================================================
-- groups テーブルへの直接 INSERT / UPDATE を禁止し、RPC 経由に統一
-- ============================================================================

revoke insert, update on table public.groups from authenticated;

drop policy if exists "groups_insert_creator" on public.groups;
drop policy if exists "groups_update_creator" on public.groups;

create or replace function public.rename_group(
  p_group_id uuid,
  p_name text
)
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
    raise exception 'グループ名を変更するにはログインが必要です';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception 'グループ名は1〜50文字で入力してください';
  end if;

  update public.groups
  set name = v_name
  where id = p_group_id
    and created_by = v_uid
  returning * into v_group;

  if not found then
    raise exception '対象のグループが見つからないか、変更権限がありません';
  end if;

  return v_group;
end;
$$;

revoke all on function public.rename_group(uuid, text) from public;
grant execute on function public.rename_group(uuid, text) to authenticated;

notify pgrst, 'reload schema';
