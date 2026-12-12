-- ============================================================================
-- pins テーブルへの topic カラム追加および create_pin RPC のお題対応
-- ============================================================================

alter table public.pins
  add column if not exists topic text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pins_topic_length'
  ) then
    alter table public.pins
      add constraint pins_topic_length
      check (topic is null or char_length(topic) <= 200) not valid;
  end if;
end $$;

create index if not exists idx_pins_topic
  on public.pins (topic)
  where topic is not null;

-- pins RLS ポリシーに topic 長さ検証を追加
drop policy if exists "pins_insert_own" on public.pins;
create policy "pins_insert_own"
  on public.pins
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and group_id is null
    and latitude >= -90 and latitude <= 90 and latitude = latitude
    and longitude >= -180 and longitude <= 180 and longitude = longitude
    and (caption is null or char_length(caption) <= 1000)
    and (topic is null or char_length(topic) <= 200)
    and public.are_valid_pin_tags(tags)
    and public.is_valid_pin_image_path(image_url, auth.uid())
    and (
      thumbnail_url is null
      or public.is_valid_pin_image_path(thumbnail_url, auth.uid())
    )
  );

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
    and (topic is null or char_length(topic) <= 200)
    and public.are_valid_pin_tags(tags)
    and public.is_valid_pin_image_path(image_url, auth.uid())
    and (
      thumbnail_url is null
      or public.is_valid_pin_image_path(thumbnail_url, auth.uid())
    )
  );

-- オーバーロード競合を防ぐため旧 8 引数版を削除してから 9 引数版を作成
drop function if exists public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]);

create or replace function public.create_pin(
  p_image_url text,
  p_thumbnail_url text,
  p_latitude float8,
  p_longitude float8,
  p_caption text default null,
  p_tags text[] default '{}'::text[],
  p_is_public boolean default true,
  p_group_ids uuid[] default '{}'::uuid[],
  p_topic text default null
)
returns public.pins
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_gid uuid;
  v_pin public.pins;
  v_group_ids uuid[] := coalesce(p_group_ids, '{}'::uuid[]);
  v_tags text[] := coalesce(p_tags, '{}'::text[]);
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
  v_topic text := nullif(trim(coalesce(p_topic, '')), '');
begin
  if v_uid is null then
    raise exception '投稿するにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'create_pin',
    interval '1 minute',
    5,
    '短時間に連続して投稿できません。少し時間をおいてお試しください'
  );

  perform private.check_rate_limit(
    v_uid,
    'create_pin',
    interval '1 hour',
    60,
    '1時間あたりの投稿上限に達しました。しばらく時間をおいてお試しください'
  );

  if not public.is_valid_pin_image_path(p_image_url, v_uid) then
    raise exception '不正な画像パスです';
  end if;

  if p_thumbnail_url is not null
    and not public.is_valid_pin_image_path(p_thumbnail_url, v_uid) then
    raise exception '不正なサムネイルパスです';
  end if;

  if p_latitude is null
    or p_latitude <> p_latitude
    or p_latitude < -90
    or p_latitude > 90 then
    raise exception '緯度の値が不正です';
  end if;

  if p_longitude is null
    or p_longitude <> p_longitude
    or p_longitude < -180
    or p_longitude > 180 then
    raise exception '経度の値が不正です';
  end if;

  if v_caption is not null and char_length(v_caption) > 1000 then
    raise exception '気づきメモは1000文字以内で入力してください';
  end if;

  if v_topic is not null and char_length(v_topic) > 200 then
    raise exception 'お題は200文字以内で入力してください';
  end if;

  if not public.are_valid_pin_tags(v_tags) then
    raise exception 'タグの形式または件数が不正です';
  end if;

  foreach v_gid in array v_group_ids loop
    if not public.is_group_member(v_gid) then
      raise exception '参加していないグループへは投稿できません';
    end if;
  end loop;

  insert into public.pins (
    user_id,
    group_id,
    image_url,
    thumbnail_url,
    latitude,
    longitude,
    caption,
    tags,
    is_public,
    topic
  )
  values (
    v_uid,
    null,
    p_image_url,
    p_thumbnail_url,
    p_latitude,
    p_longitude,
    v_caption,
    v_tags,
    coalesce(p_is_public, false),
    v_topic
  )
  returning * into v_pin;

  if coalesce(array_length(v_group_ids, 1), 0) > 0 then
    insert into public.pin_groups (pin_id, group_id)
    select v_pin.id, gid
    from unnest(v_group_ids) as gid
    on conflict (pin_id, group_id) do nothing;
  end if;

  perform private.record_rate_limit_event(v_uid, 'create_pin');

  return v_pin;
end;
$$;

revoke all on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[], text) from public, anon, authenticated;
grant execute on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[], text) to authenticated;

notify pgrst, 'reload schema';
