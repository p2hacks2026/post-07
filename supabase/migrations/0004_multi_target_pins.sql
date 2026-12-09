-- ============================================================================
-- 投稿先の複数選択（全体 + 複数グループ / 自分のみ非公開）対応マイグレーション
-- ============================================================================

-- ============================================================================
-- 1. pins.is_public 追加 & pin_groups 中間テーブル作成 & 既存データ移行
-- ============================================================================
alter table public.pins
  add column if not exists is_public boolean not null default false;

update public.pins
set is_public = (group_id is null);

create table if not exists public.pin_groups (
  pin_id uuid not null references public.pins(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pin_id, group_id)
);

create index if not exists idx_pin_groups_group_id on public.pin_groups(group_id);
create index if not exists idx_pin_groups_pin_id on public.pin_groups(pin_id);

-- 既存の単一 group_id を中間テーブル pin_groups へ移行
insert into public.pin_groups (pin_id, group_id)
select id, group_id
from public.pins
where group_id is not null
on conflict (pin_id, group_id) do nothing;

-- グループ削除時に複数共有先を持つピン本体が巻き添え削除されないよう FK を変更し、旧カラムをクリア
alter table public.pins drop constraint if exists pins_group_id_fkey;
alter table public.pins
  add constraint pins_group_id_fkey
  foreign key (group_id) references public.groups(id) on delete set null;

update public.pins
set group_id = null
where group_id is not null;

-- ============================================================================
-- 2. RLS ヘルパー関数（相互再帰防止）
-- ============================================================================
create or replace function public.is_pin_in_my_groups(target_pin_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.pin_groups pg
    join public.group_members gm on gm.group_id = pg.group_id
    where pg.pin_id = target_pin_id
      and gm.user_id = auth.uid()
  );
$$;

create or replace function public.is_pin_owner(target_pin_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.pins p
    where p.id = target_pin_id
      and p.user_id = auth.uid()
  );
$$;

-- ============================================================================
-- 3. RLS ポリシー更新
-- ============================================================================
alter table public.pin_groups enable row level security;

drop policy if exists "pins_select_visible" on public.pins;
create policy "pins_select_visible"
  on public.pins
  for select
  using (
    is_public = true
    or (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is not null and public.is_pin_in_my_groups(id))
  );

drop policy if exists "pins_insert_own" on public.pins;
create policy "pins_insert_own"
  on public.pins
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "pins_update_own" on public.pins;
create policy "pins_update_own"
  on public.pins
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "pin_groups_select_visible" on public.pin_groups;
create policy "pin_groups_select_visible"
  on public.pin_groups
  for select
  using (
    auth.uid() is not null
    and (
      public.is_group_member(group_id)
      or public.is_pin_owner(pin_id)
    )
  );

drop policy if exists "pin_groups_insert_own" on public.pin_groups;
create policy "pin_groups_insert_own"
  on public.pin_groups
  for insert
  to authenticated
  with check (
    public.is_pin_owner(pin_id)
    and public.is_group_member(group_id)
  );

drop policy if exists "pin_groups_delete_own" on public.pin_groups;
create policy "pin_groups_delete_own"
  on public.pin_groups
  for delete
  to authenticated
  using (public.is_pin_owner(pin_id));

-- ============================================================================
-- 4. アトミック投稿 RPC（create_pin）
-- ============================================================================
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

-- ============================================================================
-- 5. 明示的 GRANT・Realtime・スキーマリロード
-- ============================================================================
grant select on table public.pin_groups to anon;
grant select, insert, delete on table public.pin_groups to authenticated;
grant all on table public.pin_groups to service_role;

grant execute on function public.is_pin_in_my_groups(uuid) to anon, authenticated;
grant execute on function public.is_pin_owner(uuid) to authenticated;
grant execute on function public.create_pin(text, text, float8, float8, text, text[], boolean, uuid[]) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.pin_groups;
exception when duplicate_object then
  null;
end $$;

notify pgrst, 'reload schema';
