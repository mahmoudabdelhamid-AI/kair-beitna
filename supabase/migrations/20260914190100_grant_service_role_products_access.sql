-- Kair Beitna — Migration 10: service_role privileges on products/categories
--
-- Records grants already applied directly in Supabase to unblock Task 3.2
-- (Products Admin API). The Cloudflare Worker's service_role client
-- bypasses RLS by Supabase design, but table-level PostgreSQL privileges
-- are a separate layer that RLS bypass does not substitute for —
-- service_role still needs an explicit GRANT to read/write these tables
-- at all (same pattern as migration 20260914190000 for orders/order_items).
-- These two grants restore that missing layer for the trusted server-side
-- admin Worker / Products Admin API only.
--
-- Does NOT grant anything to anon or authenticated — public read access to
-- products/categories remains exactly as defined by the existing RLS
-- policies and grants in 20260912120400_rls_policies.sql and
-- 20260912120500_grant_anon_select.sql; nothing here changes it. Does NOT
-- add delete on products, and does NOT add insert/update/delete on
-- categories — only exactly what the Products Admin API requires (list
-- and create/edit products, look up categories to validate category_id).

grant select, insert, update on public.products to service_role;
grant select on public.categories to service_role;
