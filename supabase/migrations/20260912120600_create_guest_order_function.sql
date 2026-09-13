-- Kair Beitna — Migration 7: create_guest_order()
--
-- Atomic, server-side guest order creation. This is the ONLY sanctioned
-- way to create an order from outside the database: it recalculates every
-- price from the live `products` table and never trusts a caller-supplied
-- price or total. Intended caller: the Cloudflare Worker, using the
-- service_role key (see permissions block at the bottom of this file).
--
-- Does not touch any existing table, column, or RLS policy from
-- migrations 1-6.

-- ---------------------------------------------------------------------
-- Function
-- ---------------------------------------------------------------------
create or replace function public.create_guest_order(
  p_customer_name text,
  p_phone         text,
  p_area          text,
  p_address       text,
  p_notes         text,
  -- Cart as a JSON array of {"product_id": "<uuid>", "quantity": <int>}.
  -- jsonb (rather than a bespoke composite array type) keeps the RPC call
  -- trivial from supabase-js: `.rpc('create_guest_order', { p_items: cart })`.
  p_items         jsonb
)
returns table (
  order_number bigint,
  items_total  numeric(10, 2),
  delivery_fee numeric(10, 2),
  grand_total  numeric(10, 2),
  created_at   timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item          jsonb;
  v_product_id    uuid;
  v_quantity      integer;
  v_product       record;
  v_line_total    numeric(10, 2);
  v_items_total   numeric(10, 2) := 0;
  v_delivery_fee  numeric(10, 2);
  v_minimum_order numeric(10, 2);
  v_grand_total   numeric(10, 2);
  v_order_id      uuid;
  -- Resolved line items (server-computed snapshot + line_total), collected
  -- while looping the cart and inserted into order_items only after the
  -- parent order row exists.
  v_resolved      jsonb := '[]'::jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'create_guest_order: items must be a non-empty array'
      using errcode = '22023'; -- invalid_parameter_value
  end if;

  -- ---- Pass 1: validate + price every line item against the live DB ----
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if (v_item ->> 'product_id') is null then
      raise exception 'create_guest_order: item is missing product_id'
        using errcode = '22023';
    end if;

    v_product_id := (v_item ->> 'product_id')::uuid;
    v_quantity   := (v_item ->> 'quantity')::integer;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'create_guest_order: invalid quantity for product %', v_product_id
        using errcode = '22023';
    end if;

    -- Row lock: prevents the price/availability from shifting under us if
    -- something else updates the product mid-transaction.
    select p.id, p.name, p.price, p.is_available
      into v_product
      from public.products p
      where p.id = v_product_id
      for update;

    if not found then
      raise exception 'create_guest_order: product % does not exist', v_product_id
        using errcode = 'P0002'; -- no_data_found
    end if;

    if v_product.is_available is not true then
      raise exception 'create_guest_order: product "%" is not currently available', v_product.name
        using errcode = 'P0001'; -- raise_exception
    end if;

    v_line_total  := v_product.price * v_quantity;
    v_items_total := v_items_total + v_line_total;

    v_resolved := v_resolved || jsonb_build_object(
      'product_id',            v_product.id,
      'product_name_snapshot', v_product.name,
      'unit_price_snapshot',   v_product.price,
      'quantity',               v_quantity,
      'line_total',             v_line_total
    );
  end loop;

  -- ---- Delivery fee / minimum order, from the live singleton row ----
  select ss.delivery_fee, ss.minimum_order
    into v_delivery_fee, v_minimum_order
    from public.store_settings ss
    where ss.id = 1;

  if not found then
    raise exception 'create_guest_order: store_settings row is missing'
      using errcode = 'P0001';
  end if;

  if v_minimum_order is not null and v_items_total < v_minimum_order then
    raise exception 'create_guest_order: order total % is below the minimum order of %',
      v_items_total, v_minimum_order
      using errcode = 'P0001';
  end if;

  v_grand_total := v_items_total + coalesce(v_delivery_fee, 0);

  -- ---- Write: one order row, then its line items — same transaction ----
  insert into public.orders (
    customer_name, phone, area, address, notes,
    delivery_fee, items_total, grand_total
  ) values (
    p_customer_name, p_phone, p_area, p_address, p_notes,
    coalesce(v_delivery_fee, 0), v_items_total, v_grand_total
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, product_id, product_name_snapshot, unit_price_snapshot, quantity, line_total
  )
  select
    v_order_id,
    (elem ->> 'product_id')::uuid,
    elem ->> 'product_name_snapshot',
    (elem ->> 'unit_price_snapshot')::numeric(10, 2),
    (elem ->> 'quantity')::integer,
    (elem ->> 'line_total')::numeric(10, 2)
  from jsonb_array_elements(v_resolved) as elem;

  return query
    select o.order_number, o.items_total, o.delivery_fee, o.grand_total, o.created_at
    from public.orders o
    where o.id = v_order_id;
end;
$$;

comment on function public.create_guest_order(text, text, text, text, text, jsonb) is
  'Atomic guest order creation. Recalculates every price/total from the live products and store_settings tables — never trusts caller-supplied prices. Raises on missing/unavailable products or sub-minimum orders, writing nothing. service_role execute only; see REVOKE/GRANT below.';

-- ---------------------------------------------------------------------
-- Permissions — the most important part of this migration.
--
-- CREATE FUNCTION grants EXECUTE to PUBLIC by default, which would let
-- anon and authenticated call it directly (bypassing RLS-based order
-- protections). Explicitly lock that down: only service_role (used
-- exclusively inside the trusted Cloudflare Worker) may call this.
-- ---------------------------------------------------------------------
revoke execute on function public.create_guest_order(text, text, text, text, text, jsonb) from public;
grant  execute on function public.create_guest_order(text, text, text, text, text, jsonb) to service_role;
