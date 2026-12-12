-- ============================================================================
-- 公開ピン一覧取得・公開投稿者プロフィールRLS評価の高速化インデックス
-- ============================================================================

create index if not exists idx_pins_public_created_at
  on public.pins (created_at desc)
  where is_public = true;

create index if not exists idx_pins_user_public
  on public.pins (user_id)
  where is_public = true;
