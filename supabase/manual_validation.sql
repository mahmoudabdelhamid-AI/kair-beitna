-- Kair Beitna — Manual validation script
--
-- NOT a migration. Run this by hand (Supabase SQL editor, connected as the
-- project owner / service_role) AFTER applying the five migrations, to
-- confirm every item in spec section F. Each block is safe to run and
-- rolls back its own test data inside a transaction where relevant.
--
-- This script could not be executed by the implementing agent: this
-- environment has no network access and cannot reach a live Supabase
-- project. Run it manually and record the results.

-- =====================================================================
-- F.1 — all six tables exist with the exact columns/types
-- =====================================================================
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('categories','products','orders','order_items','store_settings','admin_users')
order by table_name, ordinal_position;

-- =====================================================================
-- F.2 — foreign key behaviors (RESTRICT / SET NULL / CASCADE)
-- =====================================================================
begin;

  insert into public.categories (name, group_type) values ('اختبار', 'veg')
  returning id \gset test_cat_

  insert into public.products (category_id, name, price)
  values (:'test_cat_id', 'منتج اختبار', 10.00)
  returning id \gset test_prod_

  -- Expect: ERROR — category still referenced by a product (RESTRICT)
  delete from public.categories where id = :'test_cat_id';

rollback;

begin;

  insert into public.categories (name, group_type) values ('اختبار٢', 'veg')
  returning id \gset test_cat2_

  insert into public.products (category_id, name, price)
  values (:'test_cat2_id', 'منتج٢', 5.00)
  returning id \gset test_prod2_

  insert into public.orders (customer_name, phone, area, address, items_total, grand_total)
  values ('Test Customer', '01000000000', 'Area', 'Address', 5.00, 5.00)
  returning id \gset test_order_

  insert into public.order_items (order_id, product_id, product_name_snapshot, unit_price_snapshot, quantity, line_total)
  values (:'test_order_id', :'test_prod2_id', 'منتج٢', 5.00, 1, 5.00)
  returning id \gset test_item_

  -- Expect: succeeds; order_items.product_id becomes NULL, row survives (SET NULL)
  delete from public.products where id = :'test_prod2_id';
  select product_id, product_name_snapshot from public.order_items where id = :'test_item_id';

  -- Expect: succeeds; order_items row is removed along with the order (CASCADE)
  delete from public.orders where id = :'test_order_id';
  select count(*) as should_be_zero from public.order_items where id = :'test_item_id';

rollback;

-- =====================================================================
-- F.3 — constraints reject bad data
-- =====================================================================
begin;
  -- Expect: ERROR — price >= 0 check
  insert into public.categories (name, group_type) values ('اختبار٣', 'veg') returning id \gset c3_
  insert into public.products (category_id, name, price) values (:'c3_id', 'سالب', -1.00);
rollback;

begin;
  -- Expect: ERROR — quantity > 0 check (needs a valid order/product first)
  insert into public.categories (name, group_type) values ('اختبار٤', 'fruit') returning id \gset c4_
  insert into public.products (category_id, name, price) values (:'c4_id', 'منتج٤', 1.00) returning id \gset p4_
  insert into public.orders (customer_name, phone, area, address, items_total, grand_total)
    values ('T', '0100000000', 'A', 'B', 0, 0) returning id \gset o4_
  insert into public.order_items (order_id, product_id, product_name_snapshot, unit_price_snapshot, quantity, line_total)
    values (:'o4_id', :'p4_id', 'منتج٤', 1.00, 0, 0);
rollback;

begin;
  -- Expect: ERROR — invalid status value
  insert into public.orders (customer_name, phone, area, address, items_total, grand_total, status)
  values ('T', '0100000000', 'A', 'B', 0, 0, 'not_a_real_status');
rollback;

begin;
  -- Expect: ERROR — second row in the store_settings singleton
  insert into public.store_settings (id, shop_name) values (2, 'Second Shop');
rollback;

-- =====================================================================
-- F.4 / F.5 — RLS behavior under the anon role
-- =====================================================================
-- Run each line separately and observe:
set role anon;

  select * from public.categories;                              -- expect: all rows visible
  select * from public.products;                                 -- expect: only is_available = true rows
  select * from public.store_settings;                           -- expect: the single row visible

  select * from public.orders;                                   -- expect: 0 rows / permission denied
  select * from public.order_items;                               -- expect: 0 rows / permission denied
  select * from public.admin_users;                               -- expect: 0 rows / permission denied

  insert into public.categories (name, group_type) values ('x','veg'); -- expect: permission denied
  insert into public.products (category_id, name, price) values (gen_random_uuid(), 'x', 1); -- expect: permission denied
  update public.store_settings set shop_name = 'hacked' where id = 1; -- expect: permission denied

reset role;

-- Confirm a disabled product is invisible to anon reads specifically:
begin;
  insert into public.categories (name, group_type) values ('اختبار٥', 'veg') returning id \gset c5_
  insert into public.products (category_id, name, price, is_available)
    values (:'c5_id', 'غير متاح', 1.00, false) returning id \gset p5_

  set role anon;
    select * from public.products where id = :'p5_id'; -- expect: 0 rows
  reset role;
rollback;
