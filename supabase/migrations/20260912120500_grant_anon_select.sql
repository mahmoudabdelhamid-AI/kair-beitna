-- Kair Beitna — Migration 6: Public read privileges
--
-- RLS policies define WHICH rows anon may read.
-- PostgreSQL table privileges define WHETHER anon may access the tables at all.

grant select on public.categories to anon;
grant select on public.products to anon;
grant select on public.store_settings to anon;