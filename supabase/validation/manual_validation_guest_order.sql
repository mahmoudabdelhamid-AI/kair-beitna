-- Kair Beitna — Manual validation for create_guest_order()
--
-- NOT a migration. Run this by hand (Supabase SQL editor, connected as
-- project owner / service_role) AFTER applying migration
-- 20260912120600_create_guest_order_function.sql.
--
-- This script could not be executed by the implementing agent: this
-- environment has no network access to any live Supabase project. Run it
-- manually and record the results against the "Expect" comments.

-- =====================================================================
-- Setup: one category + two products to test against
-- =====================================================================
begin;

insert into public.categories (name, group_type) values ('اختبار طلب', 'veg')
  returning id \gset gcat_

insert into public.products (category_id, name, price, is_available)
values (:'gcat_id', 'منتج متاح', 10.00, true)
  returning id \gset gp_avail_

insert into public.products (category_id, name, price, is_available)
values (:'gcat_id', 'منتج غير متاح', 20.00, false)
  returning id \gset gp_unavail_

commit;

-- =====================================================================
-- Check 1 — valid cart creates exactly one order + correct order_items
-- =====================================================================
select count(*) as orders_before from public.orders;
select count(*) as items_before from public.order_items;

select * from public.create_guest_order(
  'Test Customer',
  '01000000000',
  'Area',
  'Address',
  null,
  jsonb_build_array(
    jsonb_build_object('product_id', :'gp_avail_id', 'quantity', 3)
  )
);
-- Expect: one row back with items_total = 30.00, grand_total = 30.00 + store delivery_fee.

select count(*) as orders_after from public.orders; -- expect: orders_before + 1
select * from public.order_items
  where product_id = :'gp_avail_id'
  order by created_at desc limit 1;
-- Expect: quantity = 3, unit_price_snapshot = 10.00, line_total = 30.00,
-- product_name_snapshot = 'منتج متاح'.

-- =====================================================================
-- Check 2 — nonexistent / unavailable product raises and writes nothing
-- =====================================================================
select count(*) as orders_before_2 from public.orders;
select count(*) as items_before_2 from public.order_items;

-- 2a. Nonexistent product_id — expect: ERROR (product ... does not exist)
select * from public.create_guest_order(
  'Test Customer', '01000000000', 'Area', 'Address', null,
  jsonb_build_array(jsonb_build_object('product_id', gen_random_uuid(), 'quantity', 1))
);

-- 2b. Unavailable product — expect: ERROR (product "..." is not currently available)
select * from public.create_guest_order(
  'Test Customer', '01000000000', 'Area', 'Address', null,
  jsonb_build_array(jsonb_build_object('product_id', :'gp_unavail_id', 'quantity', 1))
);

select count(*) as orders_after_2 from public.orders; -- expect: unchanged from orders_before_2
select count(*) as items_after_2 from public.order_items; -- expect: unchanged from items_before_2

-- =====================================================================
-- Check 3 — anon role cannot call the function at all
-- =====================================================================
set role anon;

  -- Expect: ERROR — permission denied for function create_guest_order
  select * from public.create_guest_order(
    'Test Customer', '01000000000', 'Area', 'Address', null,
    jsonb_build_array(jsonb_build_object('product_id', gen_random_uuid(), 'quantity', 1))
  );

reset role;

-- =====================================================================
-- Bonus — confirm the below-minimum-order path (only if you set
-- store_settings.minimum_order for this test)
-- =====================================================================
-- update public.store_settings set minimum_order = 100 where id = 1;
-- select * from public.create_guest_order(
--   'Test Customer', '01000000000', 'Area', 'Address', null,
--   jsonb_build_array(jsonb_build_object('product_id', :'gp_avail_id', 'quantity', 1))
-- ); -- Expect: ERROR — order total 10.00 is below the minimum order of 100.00
-- update public.store_settings set minimum_order = null where id = 1;

-- =====================================================================
-- Cleanup
-- =====================================================================
delete from public.order_items where product_id in (:'gp_avail_id', :'gp_unavail_id');
delete from public.orders where customer_name = 'Test Customer';
delete from public.products where id in (:'gp_avail_id', :'gp_unavail_id');
delete from public.categories where id = :'gcat_id';
