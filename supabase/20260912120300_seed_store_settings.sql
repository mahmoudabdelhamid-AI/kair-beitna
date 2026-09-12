-- Kair Beitna — Migration 4: seed data
--
-- Seeds exactly one row into store_settings (id = 1) with a placeholder
-- shop_name and delivery_fee = 0. phone, whatsapp, address, working_hours,
-- and delivery_areas are left NULL — to be filled in later by the shop
-- owner through the admin dashboard (not part of this task).
--
-- No other table is seeded: categories, products, orders, order_items, and
-- admin_users are intentionally left empty (out of scope for this task).

insert into public.store_settings (id, shop_name, delivery_fee)
values (1, 'Kair Beitna', 0)
on conflict (id) do nothing;
