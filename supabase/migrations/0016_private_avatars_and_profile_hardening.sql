-- ============================================================================
-- avatars バケット完全非公開化・列挙遮断・profiles 入力検証強化・RPC 化
-- ============================================================================

-- ============================================================================
-- 1. private スキーマ作成（PostgREST 非公開内部スキーマ）
-- ============================================================================
create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to anon, authenticated, service_role;

-- ============================================================================
-- 2. avatars バケットを非公開（public = false）に変更
-- ============================================================================
update storage.buckets
set public = false
where id = 'avatars';

-- ============================================================================
-- 3. 既存の profiles.icon_url / profiles.name を正規化
-- ============================================================================
update public.profiles
set icon_url = split_part(
  regexp_replace(
    icon_url,
    '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/avatars/',
    ''
  ),
  '?',
  1
)
where icon_url is not null
  and icon_url ~ '^https?://[^/]+/storage/v1/object/(?:public|authenticated|sign)/avatars/';

update public.profiles
set name = coalesce(
  nullif(
    left(
      trim(regexp_replace(coalesce(name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g')),
      50
    ),
    ''
  ),
  'フィールドワーカー'
)
where name is null
   or name <> coalesce(
     nullif(
       left(
         trim(regexp_replace(coalesce(name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g')),
         50
       ),
       ''
     ),
     'フィールドワーカー'
   );

-- ============================================================================
-- 4. 新 icon_url バリデーション関数（所有者ID一致 + Google OAuth のみ許可）
-- ============================================================================
create or replace function public.is_valid_profile_icon_url(
  url text,
  owner_id uuid
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    url is null
    or (
      owner_id is not null
      and char_length(url) <= 2048
      and position('..' in url) = 0
      and (
        url ~ ('^' || owner_id::text || '/[A-Za-z0-9._-]{1,128}\.(webp|jpg|jpeg|png)$')
        or url ~ '^https://lh[0-9]*\.googleusercontent\.com/[^\s"''<>]+$'
      )
    );
 $$;

revoke all on function public.is_valid_profile_icon_url(text, uuid) from public, anon, authenticated;
grant execute on function public.is_valid_profile_icon_url(text, uuid) to authenticated, service_role;

-- 正規化後に新ルールに合致しない既存 icon_url をクリア
update public.profiles
set icon_url = null
where icon_url is not null
  and not public.is_valid_profile_icon_url(icon_url, id);

-- 旧 CHECK 制約・旧 1引数関数を差し替え
alter table public.profiles drop constraint if exists profiles_icon_url_valid;
drop function if exists public.is_valid_profile_icon_url(text);

alter table public.profiles
  add constraint profiles_icon_url_valid
  check (public.is_valid_profile_icon_url(icon_url, id));

alter table public.profiles drop constraint if exists profiles_name_length;
alter table public.profiles
  add constraint profiles_name_length
  check (char_length(name) <= 50 and char_length(trim(name)) between 1 and 50);

create index if not exists idx_profiles_icon_url
  on public.profiles(icon_url)
  where icon_url is not null;

-- ============================================================================
-- 5. Storage 閲覧権限判定関数＆ avatars SELECT RLS 差し替え
-- ============================================================================
create or replace function private.can_access_avatar(object_path text)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select exists (
    select 1
    from public.profiles p
    where p.icon_url = object_path
      and split_part(object_path, '/', 1) = p.id::text
      and public.can_view_profile(p.id)
  );
$$;

revoke all on function private.can_access_avatar(text) from public;
grant execute on function private.can_access_avatar(text) to anon, authenticated, service_role;

drop policy if exists "avatars_public_select" on storage.objects;
drop policy if exists "avatars_select_visible" on storage.objects;

create policy "avatars_select_visible"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'avatars'
    and (
      (auth.uid() is not null and auth.uid() = owner)
      or private.can_access_avatar(name)
    )
  );

-- ============================================================================
-- 6. handle_new_user トリガーの堅牢化
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_raw_name text;
  v_name text;
  v_raw_icon text;
  v_icon_url text;
begin
  v_raw_name := coalesce(
    nullif(trim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'full_name', ''), E'[\\x00-\\x1F\\x7F]', '', 'g')), ''),
    nullif(trim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''), E'[\\x00-\\x1F\\x7F]', '', 'g')), ''),
    'フィールドワーカー'
  );
  v_name := coalesce(nullif(left(v_raw_name, 50), ''), 'フィールドワーカー');

  v_raw_icon := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'picture', '')), '')
  );

  if v_raw_icon is not null and public.is_valid_profile_icon_url(v_raw_icon, new.id) then
    v_icon_url := v_raw_icon;
  else
    v_icon_url := null;
  end if;

  insert into public.profiles (id, name, icon_url)
  values (new.id, v_name, v_icon_url)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ============================================================================
-- 7. update_profile RPC 作成＆ profiles 直接書込・削除禁止
-- ============================================================================
create or replace function public.update_profile(
  p_name text,
  p_icon_url text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_icon_url text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'プロフィールを更新するにはログインが必要です';
  end if;

  v_name := trim(regexp_replace(coalesce(p_name, ''), E'[\\x00-\\x1F\\x7F]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 50 then
    raise exception '表示名は1〜50文字で入力してください';
  end if;

  v_icon_url := nullif(trim(coalesce(p_icon_url, '')), '');
  if not public.is_valid_profile_icon_url(v_icon_url, v_uid) then
    raise exception '不正なアイコン画像パスまたはURLです';
  end if;

  insert into public.profiles (id, name, icon_url)
  values (v_uid, v_name, v_icon_url)
  on conflict (id) do update
  set
    name = excluded.name,
    icon_url = excluded.icon_url
  returning * into v_profile;

  return v_profile;
end;
$$;

revoke all on function public.update_profile(text, text) from public, anon, authenticated;
grant execute on function public.update_profile(text, text) to authenticated;

revoke insert, update, delete on table public.profiles from anon, authenticated;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;

grant all on table public.profiles to service_role;

notify pgrst, 'reload schema';
