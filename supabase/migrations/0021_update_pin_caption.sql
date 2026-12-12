-- ============================================================================
-- 自分の投稿メモ (pins.caption) 更新用 RPC
-- ============================================================================
create or replace function public.update_pin_caption(
  p_pin_id uuid,
  p_caption text default null
)
returns public.pins
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
  v_pin public.pins;
begin
  if v_uid is null then
    raise exception 'メモを編集するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'update_pin_caption',
    interval '1 minute',
    10,
    '短時間に連続して編集できません。少し時間をおいてお試しください'
  );

  perform private.check_rate_limit(
    v_uid,
    'update_pin_caption',
    interval '1 hour',
    100,
    '1時間あたりの編集上限に達しました。しばらく時間をおいてお試しください'
  );

  if p_pin_id is null then
    raise exception '対象の投稿が指定されていません';
  end if;

  if v_caption is not null and char_length(v_caption) > 1000 then
    raise exception 'メモは1000文字以内で入力してください';
  end if;

  update public.pins
  set caption = v_caption
  where id = p_pin_id
    and user_id = v_uid
  returning * into v_pin;

  if not found then
    raise exception '対象の投稿が見つからないか、編集権限がありません';
  end if;

  perform private.record_rate_limit_event(v_uid, 'update_pin_caption');

  return v_pin;
end;
$$;

revoke all on function public.update_pin_caption(uuid, text) from public, anon, authenticated;
grant execute on function public.update_pin_caption(uuid, text) to authenticated;
