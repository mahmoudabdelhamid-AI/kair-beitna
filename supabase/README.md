# Kair Beitna — Database migrations

Database-foundation-only deliverable. No API, no frontend changes, no deployment.

## Contents

```
supabase/
  migrations/
    20260912120000_enable_extensions.sql
    20260912120100_create_tables.sql
    20260912120200_updated_at_trigger.sql
    20260912120300_seed_store_settings.sql
    20260912120400_rls_policies.sql
  validation/
    manual_validation.sql   -- not a migration; run by hand after applying the above
```

## Prerequisite (blocker — see completion report)

These migrations assume a Supabase project already exists. **No Supabase
project has been created yet** — that step needs a human with dashboard
access (Supabase account, project creation, obtaining the project URL,
`anon` key, and `service_role` key). This implementation could not do that
part and could not connect to any live database from this environment
(no network access here).

## How to apply (once a project exists)

Using the Supabase CLI, from the project root that contains this `supabase/`
folder:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

This applies the five migrations in order (they are already correctly
ordered by their timestamp prefixes: extensions → tables → trigger → seed →
RLS policies).

## How to validate

After applying, open the Supabase SQL editor (or `psql` via the CLI) and run
`validation/manual_validation.sql` block by block, comparing each result to
the comment above it. It covers every check in spec section F: table/column
shape, FK `RESTRICT`/`SET NULL`/`CASCADE` behavior, constraint rejections,
and RLS access under the `anon` role.

## Required environment variables (names only — for the future Worker task)

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server-side secret only; never in a
  frontend file, never committed with a real value
