-- ============================================================================
-- pin-images バケット非公開化・Storage RLS 強化・パス保存移行マイグレーション
-- ============================================================================

-- ============================================================================
-- 1. pin-images バケットを非公開（public = false）に変更
-- ============================================================================
update storage.buckets
set public = false
where id = 'pin-images';

-- ============================================================================
-- 2. 既存の image_url / thumbnail_url をオブジェクトパスへ正規化
-- ============================================================================
update public.pins
set image_url = split_part(
  regexp_replace(
    image_url,
    '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/pin-images/',
    ''
  ),
  '?',
  1
)
where image_url ~ '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/pin-images/';

update public.pins
set thumbnail_url = split_part(
  regexp_replace(
    thumbnail_url,
    '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/pin-images/',
    ''
  ),
  '?',
  1
)
where thumbnail_url is not null
  and thumbnail_url ~ '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/pin-images/';

-- ============================================================================
-- 3. RLS 評価高速化用インデックス
-- ============================================================================
create index if not exists idx_pins_image_url on public.pins(image_url);
create index if not exists idx_pins_thumbnail_url on public.pins(thumbnail_url);

-- ============================================================================
-- 4. Storage 閲覧権限判定関数（公開 / 投稿者本人 / 所属グループ）
-- ============================================================================
create or replace function public.can_access_pin_image(object_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1
      from public.pins p
      where p.image_url = object_path
        and split_part(object_path, '/', 1) = p.user_id::text
        and (
          p.is_public = true
          or (auth.uid() is not null and p.user_id = auth.uid())
          or (auth.uid() is not null and public.is_pin_in_my_groups(p.id))
        )
    )
    or exists (
      select 1
      from public.pins p
      where p.thumbnail_url = object_path
        and split_part(object_path, '/', 1) = p.user_id::text
        and (
          p.is_public = true
          or (auth.uid() is not null and p.user_id = auth.uid())
          or (auth.uid() is not null and public.is_pin_in_my_groups(p.id))
        )
    );
$$;

grant execute on function public.can_access_pin_image(text) to anon, authenticated;

-- ============================================================================
-- 5. storage.objects の RLS ポリシー差し替え
-- ============================================================================
drop policy if exists "pin_images_public_select" on storage.objects;
drop policy if exists "pin_images_select_visible" on storage.objects;

create policy "pin_images_select_visible"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'pin-images'
    and (
      (auth.uid() is not null and auth.uid() = owner)
      or public.can_access_pin_image(name)
    )
  );

drop policy if exists "pin_images_auth_insert" on storage.objects;

create policy "pin_images_auth_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'pin-images'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- 6. pins RLS・create_pin RPC のパス検証強化（IDOR 防止）
-- ============================================================================
drop policy if exists "pins_insert_own" on public.pins;
create policy "pins_insert_own"
  on public.pins
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and image_url like (auth.uid()::text || '/%')
    and position('..' in image_url) = 0
    and (
      thumbnail_url is null
      or (
        thumbnail_url like (auth.uid()::text || '/%')
        and position('..' in thumbnail_url) = 0
      )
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
    and image_url like (auth.uid()::text || '/%')
    and position('..' in image_url) = 0
    and (
      thumbnail_url is null
      or (
        thumbnail_url like (auth.uid()::text || '/%')
        and position('..' in thumbnail_url) = 0
      )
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
begin
  if v_uid is null then
    raise exception '投稿するにはログインが必要です';
  end if;

  if p_image_url is null
    or p_image_url not like (v_uid::text || '/%')
    or position('..' in p_image_url) > 0 then
    raise exception '不正な画像パスです';
  end if;

  if p_thumbnail_url is not null
    and (
      p_thumbnail_url not like (v_uid::text || '/%')
      or position('..' in p_thumbnail_url) > 0
    ) then
    raise exception '不正なサムネイルパスです';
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
    p_caption,
    coalesce(p_tags, '{}'::text[]),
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
