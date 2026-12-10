-- ============================================================================
-- Storage バケット MIME・容量制限およびフォルダ所有者 RLS 強化マイグレーション
-- ============================================================================

-- ============================================================================
-- 1. バケットの容量制限と許可 MIME タイプを設定
-- ============================================================================
update storage.buckets
set
  file_size_limit = 2097152,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
where id = 'avatars';

update storage.buckets
set
  file_size_limit = 5242880,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
where id = 'pin-images';

-- ============================================================================
-- 2. storage.objects の書込・削除 RLS にフォルダ所有者制約を追加
-- ============================================================================
drop policy if exists "avatars_auth_insert" on storage.objects;
create policy "avatars_auth_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_update" on storage.objects;
create policy "avatars_owner_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_delete" on storage.objects;
create policy "avatars_owner_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "pin_images_owner_update" on storage.objects;
create policy "pin_images_owner_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'pin-images'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'pin-images'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "pin_images_owner_delete" on storage.objects;
create policy "pin_images_owner_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'pin-images'
    and auth.uid() = owner
    and (storage.foldername(name))[1] = auth.uid()::text
  );

notify pgrst, 'reload schema';
