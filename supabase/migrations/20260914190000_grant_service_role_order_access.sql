-- Kair Beitna — Migration 9: service_role privileges on orders/order_items
--
-- Records grants already applied directly in Supabase to unblock Task 3.1
-- (admin orders API). The Cloudflare Worker's service_role client bypasses
-- RLS by Supabase design, but table-level PostgreSQL privileges are a
-- separate layer that RLS bypass does not substitute for — service_role
-- still needs an explicit GRANT to read/write these tables at all. These
-- three grants restore that missing layer for the trusted server-side
-- admin Worker only.
--
-- Does NOT grant anything to anon or authenticated — orders/order_items
-- remain fully inaccessible to those roles, per the locked RLS security
-- model in 20260912120400_rls_policies.sql (RLS enabled, zero anon/
-- authenticated policies). Does NOT add insert/delete on order_items, and
-- does NOT add update on order_items — only exactly what Task 3.1's admin
-- endpoints require (read orders, read order_items, update orders.status).

grant select on public.orders to service_role;
grant select on public.order_items to service_role;
grant update on public.orders to service_role;
