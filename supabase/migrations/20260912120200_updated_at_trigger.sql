-- Kair Beitna — Migration 3: shared updated_at trigger
--
-- One reusable trigger function, attached as a BEFORE UPDATE trigger to
-- products, orders, and store_settings only.
-- Not attached to categories or order_items (not expected to be updated
-- in place) or admin_users (last_login_at is set explicitly by the Worker,
-- not on every row change).

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

create trigger trg_orders_set_updated_at
  before update on public.orders
  for each row
  execute function public.set_updated_at();

create trigger trg_store_settings_set_updated_at
  before update on public.store_settings
  for each row
  execute function public.set_updated_at();
