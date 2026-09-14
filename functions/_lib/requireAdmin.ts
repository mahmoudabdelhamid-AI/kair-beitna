// functions/_lib/requireAdmin.ts
//
// Reusable admin-session verification, built directly on Task 2.7's
// documented session mechanism (see functions/api/admin/login.ts):
//   - Cookie name: kb_admin_session
//   - Value: the raw Supabase Auth access_token (JWT), no wrapping format
//   - No refresh_token is stored; an expired token simply fails here and
//     the admin has to log in again — no silent refresh, matching Task
//     2.7's scope.
//
// Verification is stateless, via Supabase Auth's REST API
// (GET /auth/v1/user with the token as a Bearer credential) rather than
// through @supabase/supabase-js's auth module or manual JWT decoding —
// same Workers-runtime rationale documented in Task 2.7's login.ts
// (native fetch only, no GoTrue storage/locking codepaths). This call
// also naturally rejects an expired token, since Supabase's Auth server
// checks the JWT's exp claim itself — no separate expiry check needed
// here.
//
// A valid, non-expired Supabase Auth session alone is NOT sufficient to
// be treated as "the admin" — Supabase Auth signup is enabled
// project-wide (see supabase/config.toml) — so this also re-confirms the
// token's user id is linked in admin_users.auth_user_id, exactly like
// Task 2.7's login endpoint does at sign-in time.
//
// Contains no endpoint-specific logic (no cookie header beyond reading
// it, no response building) — callers turn the result into an HTTP
// response themselves.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "./supabaseServerClient";

export interface RequireAdminEnv extends SupabaseServerEnv {
  SUPABASE_ANON_KEY: string;
}

export interface AdminIdentity {
  adminUserId: string;
  authUserId: string;
  username: string;
}

export type AdminSessionResult =
  | { ok: true; admin: AdminIdentity }
  | { ok: false; reason: "missing" | "invalid" | "not_admin" | "error" };

const SESSION_COOKIE_NAME = "kb_admin_session";

function readSessionCookie(request: Request): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;

  for (const part of header.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(eqIndex + 1).trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

export async function requireAdmin(
  request: Request,
  env: RequireAdminEnv
): Promise<AdminSessionResult> {
  const token = readSessionCookie(request);
  if (!token) {
    return { ok: false, reason: "missing" };
  }

  // ---- Verify the token is valid and not expired, via a direct fetch to
  // Supabase Auth's REST API (see Workers-compatibility note above). ----
  let userResponse: Response;
  try {
    userResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
      },
    });
  } catch (err) {
    console.error("requireAdmin: network error calling Supabase Auth user endpoint", err);
    return { ok: false, reason: "error" };
  }

  if (!userResponse.ok) {
    // Covers both "malformed/invalid token" and "expired token" —
    // Supabase's Auth server rejects both the same way (401), and neither
    // needs to be distinguished by this function's caller.
    return { ok: false, reason: "invalid" };
  }

  let authUserId: string | undefined;
  try {
    const body = (await userResponse.json()) as { id?: string };
    authUserId = body.id;
  } catch (err) {
    console.error("requireAdmin: failed to parse Supabase Auth user response", err);
    return { ok: false, reason: "error" };
  }

  if (!authUserId) {
    return { ok: false, reason: "invalid" };
  }

  // ---- Confirm this identity is actually a linked admin. ----
  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("requireAdmin: failed to construct Supabase client", err);
    return { ok: false, reason: "error" };
  }

  const { data: adminRow, error: adminLookupError } = await supabase
    .from("admin_users")
    .select("id, username")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (adminLookupError) {
    console.error("requireAdmin: admin_users lookup failed", adminLookupError.message);
    return { ok: false, reason: "error" };
  }
  if (!adminRow) {
    return { ok: false, reason: "not_admin" };
  }

  return {
    ok: true,
    admin: {
      adminUserId: adminRow.id as string,
      authUserId,
      username: adminRow.username as string,
    },
  };
}
