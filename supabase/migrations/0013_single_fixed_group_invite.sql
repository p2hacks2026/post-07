-- ============================================================================
-- 招待リンクの発行条件を「72時間・最大10回・1グループあたり有効1件」に固定
-- ============================================================================

-- 旧3引数 RPC を削除
drop function if exists public.create_group_invite(uuid, int, int);

-- 既存グループで有効な招待リンクが複数ある場合、最新1件のみ残して失効させる
with ranked_active_invites as (
  select
    id,
    row_number() over (
      partition by group_id
      order by created_at desc, id desc
    ) as rn
  from public.group_invites
  where revoked_at is null
    and expires_at > now()
    and (max_uses is null or use_count < max_uses)
)
update public.group_invites gi
set revoked_at = now()
from ranked_active_invites r
where gi.id = r.id
  and r.rn > 1;

-- 72時間・最大10回・1件制限の招待リンク発行 RPC
create or replace function public.create_group_invite(p_group_id uuid)
returns public.group_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean;
  v_has_active boolean;
  v_token text;
  v_invite public.group_invites;
  v_attempt int := 0;
begin
  if v_uid is null then
    raise exception '招待リンクを作成するにはログインが必要です';
  end if;

  -- 対象グループの行をロックして同時発行による重複を防止
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.created_by = v_uid
    for update
  ) into v_is_owner;

  if not v_is_owner then
    raise exception 'グループ作成者のみ招待リンクを発行できます';
  end if;

  select exists (
    select 1
    from public.group_invites gi
    where gi.group_id = p_group_id
      and gi.revoked_at is null
      and gi.expires_at > now()
      and (gi.max_uses is null or gi.use_count < gi.max_uses)
  ) into v_has_active;

  if v_has_active then
    raise exception 'すでに有効な招待リンクが存在します。有効期限（72時間）が切れるか、利用上限（10回）に達してから再発行してください';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_token := public.generate_invite_token();

    begin
      insert into public.group_invites (
        group_id,
        token,
        created_by,
        expires_at,
        max_uses
      )
      values (
        p_group_id,
        v_token,
        v_uid,
        now() + interval '72 hours',
        10
      )
      returning * into v_invite;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception '招待トークンの生成に失敗しました。もう一度お試しください';
      end if;
    end;
  end loop;

  return v_invite;
end;
$$;

revoke all on function public.create_group_invite(uuid) from public, anon, authenticated;
grant execute on function public.create_group_invite(uuid) to authenticated;

notify pgrst, 'reload schema';
