-- Kair Beitna — Migration 2: core tables
--
-- Creates the six tables specified in the DB spec, in dependency order
-- (categories -> products -> orders -> order_items, then the two
-- standalone tables store_settings and admin_users), with all constraints,
-- foreign keys, ON DELETE behaviors, and the indexes called for by each
-- table's expected query pattern.

-- ---------------------------------------------------------------------
-- 1. categories
-- ---------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  group_type  text not null check (group_type in ('veg', 'fruit')),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint categories_name_group_type_key unique (name, group_type)
);

comment on table public.categories is
  'Two-level category shape matching the existing frontend: a top-level veg/fruit group with named sub-tags (e.g. "خضروات ورقية").';

create index idx_categories_group_type on public.categories (group_type);

-- ---------------------------------------------------------------------
-- 2. products
-- ---------------------------------------------------------------------
create table public.products (
  id            uuid primary key default gen_random_uuid(),
  category_id   uuid not null references public.categories (id) on delete restrict,
  name          text not null,
  price         numeric(10, 2) not null check (price >= 0),
  unit          text not null default 'kg',
  image_url     text,
  is_available  boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on column public.products.category_id is
  'ON DELETE RESTRICT is deliberate: blocks deleting a category that still has products, forcing an explicit reassignment instead of silently orphaning products.';
comment on column public.products.image_url is
  'Nullable: a product may exist before a photo is uploaded; frontend falls back to a placeholder.';

create index idx_products_category_id on public.products (category_id);
create index idx_products_is_available on public.products (is_available);

-- ---------------------------------------------------------------------
-- 3. orders
-- ---------------------------------------------------------------------
create table public.orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   bigint generated always as identity unique,
  customer_name  text not null,
  phone          text not null check (char_length(phone) >= 7),
  area           text not null,
  address        text not null,
  notes          text,
  delivery_fee   numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  items_total    numeric(10, 2) not null check (items_total >= 0),
  grand_total    numeric(10, 2) not null check (grand_total >= 0),
  status         text not null default 'new'
                 check (status in ('new', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on column public.orders.order_number is
  'Human-friendly sequential number shown to the customer on the confirmation screen. The internal id (uuid) is never shown to the customer.';
comment on column public.orders.phone is
  'char_length >= 7 is a loose sanity check only; real format validation happens in the Worker, not the DB.';

create index idx_orders_status on public.orders (status);
create index idx_orders_created_at on public.orders (created_at desc);

-- ---------------------------------------------------------------------
-- 4. order_items
-- ---------------------------------------------------------------------
create table public.order_items (
  id                      uuid primary key default gen_random_uuid(),
  order_id                uuid not null references public.orders (id) on delete cascade,
  product_id              uuid references public.products (id) on delete set null,
  product_name_snapshot   text not null,
  unit_price_snapshot     numeric(10, 2) not null check (unit_price_snapshot >= 0),
  quantity                integer not null check (quantity > 0),
  line_total              numeric(10, 2) not null check (line_total >= 0),
  created_at              timestamptz not null default now()
);

comment on column public.order_items.order_id is
  'ON DELETE CASCADE: deleting an order (rare/admin-only) removes its line items with it.';
comment on column public.order_items.product_id is
  'ON DELETE SET NULL: if a product is later deleted, historical order line items survive via the snapshot columns.';
comment on column public.order_items.product_name_snapshot is
  'Snapshot of the product at time of order, independent of the live products row, so editing/disabling a product never rewrites past order history.';

create index idx_order_items_order_id on public.order_items (order_id);

-- ---------------------------------------------------------------------
-- 5. store_settings (singleton)
-- ---------------------------------------------------------------------
create table public.store_settings (
  id              integer primary key default 1 check (id = 1),
  shop_name       text not null default 'Kair Beitna',
  phone           text,
  whatsapp        text,
  address         text,
  working_hours   text,
  delivery_areas  text,
  delivery_fee    numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  minimum_order   numeric(10, 2) check (minimum_order is null or minimum_order >= 0),
  updated_at      timestamptz not null default now()
);

comment on table public.store_settings is
  'Singleton table: id integer primary key default 1 check (id = 1) makes a second row impossible.';

-- ---------------------------------------------------------------------
-- 6. admin_users
-- ---------------------------------------------------------------------
create table public.admin_users (
  id              uuid primary key default gen_random_uuid(),
  username        text not null unique,
  password_hash   text not null,
  created_at      timestamptz not null default now(),
  last_login_at   timestamptz
);

comment on table public.admin_users is
  'Plain custom table, not Supabase Auth, per locked design decision. No RLS policy ever grants anon access to this table (see RLS migration).';
comment on column public.admin_users.password_hash is
  'Output of a Workers-runtime-compatible adaptive hash. Not implemented in this migration — table structure only, no credential is created here.';
