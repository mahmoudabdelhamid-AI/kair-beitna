-- Kair Beitna — Migration 8: admin_users -> Supabase Auth
--
-- Team decision: admin authentication uses Supabase Auth for actual
-- credential handling, not a custom password system. admin_users stops
-- storing its own password hash and instead references the corresponding
-- auth.users identity.
--
-- Scope is deliberately minimal — exactly what was asked for, nothing
-- else:
--   - drop admin_users.password_hash
--   - add admin_users.auth_user_id uuid references auth.users(id)
--   - username, created_at, last_login_at: unchanged
--   - RLS: unchanged (still enabled, still zero policies — no anon or
--     authenticated access at all; service_role only, from inside the
--     trusted Worker, per the RLS migration's locked security model)
--
-- No admin user is created by this migration. See the completion report
-- for the manual step a human still needs to perform.

alter table public.admin_users
  drop column password_hash;

alter table public.admin_users
  add column auth_user_id uuid references auth.users (id);

comment on column public.admin_users.auth_user_id is
  'References the Supabase Auth identity (auth.users.id) that actually authenticates this admin. Credential handling (password, sessions, etc.) lives entirely in Supabase Auth now — this table no longer stores a password hash.';
