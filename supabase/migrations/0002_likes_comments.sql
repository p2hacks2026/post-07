-- ============================================================================
-- いいね (pin_likes) & コメント (pin_comments) テーブル追加マイグレーション
-- ============================================================================

-- 1. pin_likes テーブル
create table if not exists public.pin_likes (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.pins(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (pin_id, user_id)
);

create index if not exists idx_pin_likes_pin_id on public.pin_likes(pin_id);
create index if not exists idx_pin_likes_user_id on public.pin_likes(user_id);

alter table public.pin_likes enable row level security;

create policy "pin_likes_select_all"
  on public.pin_likes
  for select
  using (true);

create policy "pin_likes_insert_own"
  on public.pin_likes
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "pin_likes_delete_own"
  on public.pin_likes
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 2. pin_comments テーブル
create table if not exists public.pin_comments (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.pins(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_pin_comments_pin_id on public.pin_comments(pin_id);
create index if not exists idx_pin_comments_created_at on public.pin_comments(created_at asc);

alter table public.pin_comments enable row level security;

create policy "pin_comments_select_all"
  on public.pin_comments
  for select
  using (true);

create policy "pin_comments_insert_own"
  on public.pin_comments
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "pin_comments_delete_own"
  on public.pin_comments
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Realtime購読を有効化
alter publication supabase_realtime add table public.pin_likes, public.pin_comments;
