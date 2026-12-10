-- ============================================================================
-- profiles の閲覧範囲制限（本人・同グループ・公開投稿者）とメール由来デフォルト名廃止
-- ============================================================================

-- ============================================================================
-- 1. プロフィール閲覧可否判定関数
-- ============================================================================
create or replace function public.can_view_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (auth.uid() is not null and auth.uid() = target_user_id)
    or exists (
      select 1
      from public.pins p
      where p.user_id = target_user_id
        and p.is_public = true
    )
    or (
      auth.uid() is not null
      and exists (
        select 1
        from public.group_members gm_self
        join public.group_members gm_target
          on gm_target.group_id = gm_self.group_id
        where gm_self.user_id = auth.uid()
          and gm_target.user_id = target_user_id
      )
    );
$$;

revoke all on function public.can_view_profile(uuid) from public;
grant execute on function public.can_view_profile(uuid) to anon, authenticated;

-- ============================================================================
-- 2. profiles SELECT RLS ポリシー差し替え
-- ============================================================================
drop policy if exists "profiles_select_all" on public.profiles;
drop policy if exists "profiles_select_visible" on public.profiles;

create policy "profiles_select_visible"
  on public.profiles
  for select
  to anon, authenticated
  using (public.can_view_profile(id));

-- ============================================================================
-- 3. 初回登録トリガーからメールアドレス由来の表示名フォールバックを廃止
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
begin
  v_raw_name := coalesce(
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), ''),
    'フィールドワーカー'
  );
  v_name := coalesce(nullif(left(v_raw_name, 50), ''), 'フィールドワーカー');

  insert into public.profiles (id, name, icon_url)
  values (
    new.id,
    v_name,
    coalesce(
      nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), ''),
      nullif(trim(coalesce(new.raw_user_meta_data ->> 'picture', '')), '')
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

notify pgrst, 'reload schema';
