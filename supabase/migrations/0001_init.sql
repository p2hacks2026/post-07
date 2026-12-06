-- ============================================================================
-- 気づき共有フィールドワークマップ (MVP) - Supabase 初期マイグレーション SQL
-- ============================================================================

-- UUID生成拡張の有効化
create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. profiles テーブル（ユーザー情報）
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  icon_url text,
  created_at timestamptz not null default now()
);

-- RLS有効化
alter table public.profiles enable row level security;

-- profiles RLSポリシー：閲覧(SELECT)は全員可能、作成・更新・削除は本人のみ
create policy "profiles_select_all"
  on public.profiles
  for select
  using (true);

create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_delete_own"
  on public.profiles
  for delete
  to authenticated
  using (auth.uid() = id);

-- 初回Googleログイン時に auth.users から自動で profiles レコードを作成するトリガー
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, name, icon_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, 'User'), '@', 1),
      'フィールドワーカー'
    ),
    coalesce(
      new.raw_user_meta_data ->> 'avatar_url',
      new.raw_user_meta_data ->> 'picture'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================================
-- 2. pins テーブル（画像ピン・ハッシュタグ情報）
-- ============================================================================
create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null,
  thumbnail_url text,
  latitude float8 not null,
  longitude float8 not null,
  caption text,
  tags text[] not null default '{}'::text[],
  created_at timestamptz not null default now()
);

create index if not exists idx_pins_user_id on public.pins(user_id);
create index if not exists idx_pins_created_at on public.pins(created_at desc);
create index if not exists idx_pins_tags on public.pins using gin(tags);

-- RLS有効化
alter table public.pins enable row level security;

-- pins RLSポリシー：閲覧(SELECT)は全員可能、作成・更新・削除は認証済み本人のみ
create policy "pins_select_all"
  on public.pins
  for select
  using (true);

create policy "pins_insert_own"
  on public.pins
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "pins_update_own"
  on public.pins
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "pins_delete_own"
  on public.pins
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- ============================================================================
-- 3. Storage バケット (avatars, pin-images) & Storage RLSポリシー
-- ============================================================================
insert into storage.buckets (id, name, public)
values
  ('avatars', 'avatars', true),
  ('pin-images', 'pin-images', true)
on conflict (id) do update set public = true;

-- avatars バケットのRLSポリシー
create policy "avatars_public_select"
  on storage.objects
  for select
  using (bucket_id = 'avatars');

create policy "avatars_auth_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'avatars' and auth.uid() = owner);

create policy "avatars_owner_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'avatars' and auth.uid() = owner)
  with check (bucket_id = 'avatars' and auth.uid() = owner);

create policy "avatars_owner_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'avatars' and auth.uid() = owner);

-- pin-images バケットのRLSポリシー
create policy "pin_images_public_select"
  on storage.objects
  for select
  using (bucket_id = 'pin-images');

create policy "pin_images_auth_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'pin-images' and auth.uid() = owner);

create policy "pin_images_owner_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'pin-images' and auth.uid() = owner)
  with check (bucket_id = 'pin-images' and auth.uid() = owner);

create policy "pin_images_owner_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'pin-images' and auth.uid() = owner);

-- Realtime購読を有効化（リアルタイム共有用）
alter publication supabase_realtime add table public.pins;
