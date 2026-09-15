-- Kair Beitna — Migration 11: service_role privileges on store_settings
--
-- Records grants already applied directly in Supabase to unblock Task 3.3
-- (Admin Settings API). The Cloudflare Worker's service_role client
-- bypasses RLS by Supabase design, but table-level PostgreSQL privileges
-- are a separate layer that RLS bypass does not substitute for —
-- service_role still needs an explicit GRANT to read/write this table at
-- all (same pattern as migrations 20260914190000 and 20260914190100 for
-- orders/order_items and products/categories). This grant restores that
-- missing layer for the trusted server-side admin Worker / Admin
-- Settings API only.
--
-- Does NOT grant anything to anon or authenticated — public read access
-- to store_settings remains exactly as defined by the existing RLS
-- policy and grant in 20260912120400_rls_policies.sql and
-- 20260912120500_grant_anon_select.sql; nothing here changes it. Does NOT
-- add insert or delete on store_settings — only exactly what the Admin
-- Settings API requires (read and update the singleton row).

grant select, update on public.store_settings to service_role;
