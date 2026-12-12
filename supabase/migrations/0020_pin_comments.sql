-- ============================================================================
-- ピン詳細へのユーザー別コメントメモ（1投稿につき1人1枚）対応
-- ============================================================================

-- ============================================================================
-- 1. pin_comments テーブル
-- ============================================================================
create table if not exists public.pin_comments (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.pins(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pin_comments_unique_pin_user unique (pin_id, user_id),
  constraint pin_comments_body_length check (char_length(trim(body)) between 1 and 1000)
);

create index if not exists idx_pin_comments_pin_created_at
  on public.pin_comments (pin_id, created_at asc);

-- ============================================================================
-- 2. RLS ポリシー・権限設定（anon と authenticated を分離）
-- ============================================================================
alter table public.pin_comments enable row level security;

drop policy if exists "pin_comments_select_public_anon" on public.pin_comments;
create policy "pin_comments_select_public_anon"
  on public.pin_comments
  for select
  to anon
  using (
    exists (
      select 1
      from public.pins p
      where p.id = pin_id
        and p.is_public = true
    )
  );

drop policy if exists "pin_comments_select_visible_authenticated" on public.pin_comments;
create policy "pin_comments_select_visible_authenticated"
  on public.pin_comments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.pins p
      where p.id = pin_id
        and (
          p.is_public = true
          or p.user_id = auth.uid()
          or public.is_pin_in_my_groups(p.id)
        )
    )
  );

drop policy if exists "pin_comments_delete_own" on public.pin_comments;
create policy "pin_comments_delete_own"
  on public.pin_comments
  for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on table public.pin_comments from public, anon, authenticated;
grant select on table public.pin_comments to anon;
grant select, delete on table public.pin_comments to authenticated;
grant all on table public.pin_comments to service_role;

-- ============================================================================
-- 3. コメント作成・更新 RPC（1人1枚・投稿者本人は追加不可・レート制限付き）
-- ============================================================================
create or replace function public.upsert_pin_comment(
  p_pin_id uuid,
  p_body text
)
returns public.pin_comments
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := trim(coalesce(p_body, ''));
  v_pin record;
  v_comment public.pin_comments;
begin
  if v_uid is null then
    raise exception 'コメントを書くにはログインが必要です';
  end if;

  perform private.check_rate_limit(
    v_uid,
    'upsert_pin_comment',
    interval '1 minute',
    10,
    '短時間に連続してコメントできません。少し時間をおいてお試しください'
  );

  perform private.check_rate_limit(
    v_uid,
    'upsert_pin_comment',
    interval '1 hour',
    100,
    '1時間あたりのコメント上限に達しました。しばらく時間をおいてお試しください'
  );

  if p_pin_id is null then
    raise exception '対象の投稿が指定されていません';
  end if;

  if char_length(v_body) < 1 then
    raise exception 'コメントを入力してください';
  end if;

  if char_length(v_body) > 1000 then
    raise exception 'コメントは1000文字以内で入力してください';
  end if;

  select p.id, p.user_id, p.is_public
  into v_pin
  from public.pins p
  where p.id = p_pin_id;

  if not found then
    raise exception '対象の投稿が見つかりません';
  end if;

  if v_pin.user_id = v_uid then
    raise exception '投稿者本人はコメントメモを追加できません';
  end if;

  if not v_pin.is_public and not public.is_pin_in_my_groups(p_pin_id) then
    raise exception 'この投稿にコメントする権限がありません';
  end if;

  insert into public.pin_comments (pin_id, user_id, body)
  values (p_pin_id, v_uid, v_body)
  on conflict (pin_id, user_id)
  do update set
    body = excluded.body,
    updated_at = now()
  returning * into v_comment;

  perform private.record_rate_limit_event(v_uid, 'upsert_pin_comment');

  return v_comment;
end;
$$;

revoke all on function public.upsert_pin_comment(uuid, text) from public, anon, authenticated;
grant execute on function public.upsert_pin_comment(uuid, text) to authenticated;

-- ============================================================================
-- 4. プロフィール閲覧可否判定（コメント投稿者も閲覧可能に拡張）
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
    )
    or exists (
      select 1
      from public.pin_comments pc
      join public.pins p on p.id = pc.pin_id
      where pc.user_id = target_user_id
        and (
          p.is_public = true
          or (
            auth.uid() is not null
            and (
              p.user_id = auth.uid()
              or public.is_pin_in_my_groups(p.id)
            )
          )
        )
    );
$$;

revoke all on function public.can_view_profile(uuid) from public;
grant execute on function public.can_view_profile(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
