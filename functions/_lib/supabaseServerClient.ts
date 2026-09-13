// functions/_lib/supabaseServerClient.ts
//
// Shared factory for a privileged Supabase client. Reusable across every
// future endpoint — contains no endpoint-specific logic.
//
// Cloudflare Pages Functions expose environment variables and secrets only
// through the `env` object on each request's context (`context.env`, or the
// second/third argument depending on handler signature) — there is no
// global `process.env` in the Workers runtime. Because this file is a
// plain module (not a request handler itself), it cannot read env vars on
// its own; every caller must read `context.env` in its own handler and
// pass it into `createSupabaseServerClient(env)` explicitly.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** The subset of Cloudflare Pages env bindings this module needs. */
export interface SupabaseServerEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

/**
 * Creates a Supabase client authenticated with the service_role key.
 *
 * SERVER-SIDE / PRIVILEGED USE ONLY.
 * - This client bypasses Row Level Security entirely by Supabase design.
 * - Never import this module into anything that ships to the browser.
 * - The calling endpoint remains responsible for its own authorization
 *   checks (e.g. verifying an admin session) before using this client for
 *   any write — RLS bypass here is not a substitute for that check.
 *
 * Fails loudly (throws synchronously) if either required env var is
 * missing or empty, rather than constructing a client that would fail
 * confusingly on first use.
 */
export function createSupabaseServerClient(env: SupabaseServerEnv): SupabaseClient {
  const supabaseUrl = env.SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    throw new Error(
      "createSupabaseServerClient: SUPABASE_URL is missing from the environment. " +
        "Set it as a Cloudflare Pages environment variable — it must never be hardcoded."
    );
  }

  if (!serviceRoleKey) {
    throw new Error(
      "createSupabaseServerClient: SUPABASE_SERVICE_ROLE_KEY is missing from the environment. " +
        "Set it as a Cloudflare Pages SECRET environment variable (server-side only, never " +
        "shipped to the browser, never committed) — it must never be hardcoded."
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      // Each request runs fresh in a Worker isolate — there is no browser
      // session or localStorage to persist to, and this client is
      // authenticated purely by the service_role key on every call.
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
