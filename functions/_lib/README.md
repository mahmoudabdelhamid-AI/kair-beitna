# functions/_lib

Placeholder directory for shared helpers used across future `/functions/api/*`
endpoints. Intentionally empty of logic in this task (database-foundation
and health-check scope only).

Anticipated future contents (not implemented yet, for planning purposes
only):
- a Supabase client factory (`service_role` client for privileged Worker
  operations; never exposed to the browser)
- a shared JSON response helper (consistent `{ data }` / `{ error }` shape)
- admin session/auth verification helper (the Worker's own auth boundary,
  independent of Supabase RLS — see `supabase/README.md`)

Do not add real implementation here until the task that specifically
scopes it.
