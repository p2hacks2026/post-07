-- ============================================================================
-- pins の SELECT RLS ポリシーを anon と authenticated で分離
-- （未ログイン時に anon へ権限のない is_pin_in_my_groups が評価されるのを防止）
-- ============================================================================

drop policy if exists "pins_select_visible" on public.pins;
drop policy if exists "pins_select_public_anon" on public.pins;
drop policy if exists "pins_select_visible_authenticated" on public.pins;

create policy "pins_select_public_anon"
  on public.pins
  for select
  to anon
  using (is_public = true);

create policy "pins_select_visible_authenticated"
  on public.pins
  for select
  to authenticated
  using (
    is_public = true
    or user_id = auth.uid()
    or public.is_pin_in_my_groups(id)
  );

notify pgrst, 'reload schema';
