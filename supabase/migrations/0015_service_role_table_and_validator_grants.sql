-- ============================================================================
-- service_role に対する profiles / pins テーブル権限および CHECK 制約用関数権限の付与
-- ============================================================================

grant usage on schema public to service_role;

grant all on table public.profiles to service_role;
grant all on table public.pins to service_role;

grant execute on function public.is_valid_pin_image_path(text, uuid) to service_role;
grant execute on function public.is_valid_profile_icon_url(text) to service_role;
grant execute on function public.are_valid_pin_tags(text[]) to service_role;

notify pgrst, 'reload schema';
