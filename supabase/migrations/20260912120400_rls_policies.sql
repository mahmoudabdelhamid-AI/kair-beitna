-- Kair Beitna — Migration 5: Row Level Security
--
-- RLS is enabled on ALL six tables, no exceptions.
--
-- Policy model:
--   categories      : anon SELECT all rows            | anon write: never
--   products        : anon SELECT where is_available   | anon write: never
--   store_settings  : anon SELECT the single row        | anon write: never
--   orders          : anon SELECT/write: NEVER — zero policies for anon
--   order_items     : anon SELECT/write: NEVER — zero policies for anon
--   admin_users     : anon SELECT/write: NEVER — zero policies for anon
--
-- service_role (used only inside the Cloudflare Worker) bypasses RLS
-- entirely by Supabase design and needs no policies here. The Worker is
-- the actual security boundary for privileged operations — it must
-- independently verify admin auth before any service_role write.
--
-- orders, order_items, and admin_users deliberately get RLS enabled with
-- NO policies created at all: enabling RLS with zero policies denies
-- every operation to every role except service_role (which bypasses RLS).

alter table public.categories     enable row level security;
alter table public.products       enable row level security;
alter table public.orders         enable row level security;
alter table public.order_items    enable row level security;
alter table public.store_settings enable row level security;
alter table public.admin_users    enable row level security;

-- categories: public catalog browsing, no writes
create policy categories_anon_select
  on public.categories
  for select
  to anon
  using (true);

-- products: public catalog browsing, but only rows currently available
create policy products_anon_select_available
  on public.products
  for select
  to anon
  using (is_available = true);

-- store_settings: public-facing contact info / hours / delivery fee
create policy store_settings_anon_select
  on public.store_settings
  for select
  to anon
  using (true);

-- orders, order_items, admin_users: intentionally NO policies for anon.
-- Do not add any policy here for these three tables under any
-- circumstance, including "temporary" testing convenience — per the
-- locked security model, RLS bypass for privileged operations must only
-- ever happen via service_role from inside the trusted Worker.
