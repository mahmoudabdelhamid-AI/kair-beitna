-- Kair Beitna — Migration 1: extensions
--
-- gen_random_uuid() (used as the default for every uuid primary key in this
-- schema) is provided by the pgcrypto extension. Supabase projects typically
-- ship with this already enabled, but we enable it explicitly and
-- idempotently so this migration is reproducible on any fresh project.

create extension if not exists pgcrypto;
