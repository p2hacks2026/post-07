-- ============================================================================
-- DB 制約・RLS・create_pin RPC の入力値バリデーション強化
-- ============================================================================

-- ============================================================================
-- 1. バリデーション用ヘルパー関数
-- ============================================================================
create or replace function public.is_valid_pin_image_path(
  path text,
  owner_id uuid
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    path is not null
    and owner_id is not null
    and path ~ ('^' || owner_id::text || '/[A-Za-z0-9._-]{1,128}\.(webp|jpg|jpeg|png)$')
    and position('..' in path) = 0;
$$;

create or replace function public.is_valid_profile_icon_url(url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    url is null
    or (
      char_length(url) <= 2048
      and url ~ '^(https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,128}\.(webp|jpg|jpeg|png)|http://(127\.0\.0\.1|localhost):54321/storage/v1/object/public/avatars/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,128}\.(webp|jpg|jpeg|png)|https://lh[0-9]*\.googleusercontent\.com/[^\s"''<>]+)$'
    );
$$;

create or replace function public.are_valid_pin_tags(tag_list text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    tag_list is not null
    and coalesce(cardinality(tag_list), 0) <= 20
    and not exists (
      select 1
      from unnest(tag_list) as t
      where t is null
        or char_length(trim(t)) < 1
        or char_length(t) > 30
    );
$$;

-- ============================================================================
-- 2. pins テーブル CHECK 制約（既存データ互換のため NOT VALID で追加）
-- ============================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pins_latitude_valid'
  ) then
    alter table public.pins
      add constraint pins_latitude_valid
      check (latitude >= -90 and latitude <= 90 and latitude = latitude) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pins_longitude_valid'
  ) then
    alter table public.pins
      add constraint pins_longitude_valid
      check (longitude >= -180 and longitude <= 180 and longitude = longitude) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pins_caption_length'
  ) then
    alter table public.pins
      add constraint pins_caption_length
      check (caption is null or char_length(caption) <= 1000) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pins_tags_valid'
  ) then
    alter table public.pins
      add constraint pins_tags_valid
      check (public.are_valid_pin_tags(tags)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pins_image_path_valid'
  ) then
    alter table public.pins
      add constraint pins_image_path_valid
      check (public.is_valid_pin_image_path(image_url, user_id)) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'pins_thumbnail_path_valid'
  ) then
    alter table public.pins
      add constraint pins_thumbnail_path_valid
      check (
        thumbnail_url is null
        or public.is_valid_pin_image_path(thumbnail_url, user_id)
      ) not valid;
  end if;
end $$;

-- ============================================================================
-- 3. profiles テーブル CHECK 制約（既存データ互換のため NOT VALID で追加）
-- ============================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_name_length'
  ) then
    alter table public.profiles
      add constraint profiles_name_length
      check (char_length(trim(name)) between 1 and 50) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'profiles_icon_url_valid'
  ) then
    alter table public.profiles
      add constraint profiles_icon_url_valid
      check (public.is_valid_profile_icon_url(icon_url)) not valid;
  end if;
end $$;

-- ============================================================================
-- 4. pins RLS と create_pin RPC の検証強化
-- ============================================================================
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
    and public.are_valid_pin_tags(tags)
    and public.is_valid_pin_image_path(image_url, auth.uid())
    and (
      thumbnail_url is null
      or public.is_valid_pin_image_path(thumbnail_url, auth.uid())
    )
  );

create or replace function public.create_pin(
  p_image_url text,
  p_thumbnail_url text,
  p_latitude float8,
  p_longitude float8,
  p_caption text default null,
  p_tags text[] default '{}'::text[],
  p_is_public boolean default true,
  p_group_ids uuid[] default '{}'::uuid[]
)
returns public.pins
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_gid uuid;
  v_pin public.pins;
  v_group_ids uuid[] := coalesce(p_group_ids, '{}'::uuid[]);
  v_tags text[] := coalesce(p_tags, '{}'::text[]);
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
begin
  if v_uid is null then
    raise exception '投稿するにはログインが必要です';
  end if;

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
    is_public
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
    coalesce(p_is_public, false)
  )
  returning * into v_pin;

  if coalesce(array_length(v_group_ids, 1), 0) > 0 then
    insert into public.pin_groups (pin_id, group_id)
    select v_pin.id, gid
    from unnest(v_group_ids) as gid
    on conflict (pin_id, group_id) do nothing;
  end if;

  return v_pin;
end;
$$;

notify pgrst, 'reload schema';
