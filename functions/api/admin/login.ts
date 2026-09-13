// functions/api/admin/login.ts
//
// POST /api/admin/login — verifies { email, password } against Supabase
// Auth and, for a recognized admin, issues a short-lived HttpOnly/Secure
// session cookie.
//
// WORKERS-COMPATIBILITY NOTE (read before "simplifying" this to
// supabase.auth.signInWithPassword()):
// Credential verification is done via a direct fetch() to Supabase's Auth
// REST endpoint (`/auth/v1/token?grant_type=password`) rather than through
// @supabase/supabase-js's `.auth` module. Two concrete reasons, not just
// caution for its own sake:
//   1. @supabase/auth-js's own docs state its default `cross-fetch`
//      transport is not compatible with Cloudflare Workers and requires a
//      custom fetch override to work at all there.
//   2. There is a documented hang/deadlock in `signInWithPassword()` /
//      `setSession()` tied to the internal Web Locks-based session-storage
//      locking path — exactly the kind of failure mode that would tie up
//      a Worker invocation indefinitely on a login endpoint.
// A plain fetch() to the Auth REST API sidesteps both: native fetch is
// guaranteed in the Workers runtime, and the REST call never touches
// GoTrue's storage/locking machinery at all.
//
// The admin_users lookup/update below DOES use the existing @supabase/
// supabase-js service-role client (functions/_lib/supabaseServerClient.ts,
// Task 2.2) — that is plain PostgREST traffic (`.from()`), unrelated to
// the auth-module concern above, and it's already proven working for
// exactly this kind of call in Task 2.4's create_guest_order RPC.
//
// SESSION FORMAT FOR TASK 2.8 (session-verification middleware):
// The cookie `kb_admin_session` holds the raw Supabase Auth access_token
// (a signed JWT) — nothing else, no wrapping/custom format. It is:
//   - HttpOnly, Secure, SameSite=Strict, Path=/
//   - Max-Age = the token's actual `expires_in` from the Supabase Auth
//     response (falls back to 3600s / the project's configured
//     jwt_expiry if that field is ever missing)
// Task 2.8 can verify it either by validating the JWT signature directly
// (Supabase project JWT secret / JWKS) or statelessly via
// `GET {SUPABASE_URL}/auth/v1/user` with `Authorization: Bearer <token>`
// and the anon `apikey` header — the same style of call used here.
// No refresh_token is stored: this endpoint only issues a short-lived
// session, by design: sessions expire the admin back to the login screen,
// no silent refresh included in this task's scope.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../_lib/supabaseServerClient";
import { jsonSuccess, badRequest, unauthorized, serverError } from "../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../_lib/cors";

interface Env extends SupabaseServerEnv, CorsEnv {
  SUPABASE_ANON_KEY: string;
}

interface SupabaseTokenSuccess {
  access_token: string;
  token_type: string;
  expires_in: number;
  user?: { id?: string };
}

const SESSION_COOKIE_NAME = "kb_admin_session";
const DEFAULT_MAX_AGE_SECONDS = 3600; // matches this project's configured jwt_expiry
const GENERIC_INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";

function invalidCredentialsResponse(env: Env): Response {
  // Same message and code regardless of *why* verification failed (unknown
  // email, wrong password, or a valid Supabase Auth account that isn't
  // linked in admin_users) — never reveal which case it was.
  return withCors(
    unauthorized("INVALID_CREDENTIALS", GENERIC_INVALID_CREDENTIALS_MESSAGE),
    env
  );
}

function buildSessionCookie(accessToken: string, maxAgeSeconds: number): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${accessToken}`,
    "Path=/",
    `Max-Age=${Math.max(1, Math.floor(maxAgeSeconds))}`,
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
  ];
  return attrs.join("; ");
}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  // ---- Parse + validate shape only. No Supabase call yet. ----
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(badRequest("VALIDATION_ERROR", "Request body must be valid JSON."), env);
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be a JSON object."),
      env
    );
  }
  const { email, password } = body as Record<string, unknown>;

  if (typeof email !== "string" || email.trim().length === 0) {
    return withCors(
      badRequest("VALIDATION_ERROR", "email is required and must be a non-empty string."),
      env
    );
  }
  if (typeof password !== "string" || password.length === 0) {
    return withCors(
      badRequest("VALIDATION_ERROR", "password is required and must be a non-empty string."),
      env
    );
  }

  // ---- Verify credentials via Supabase Auth's REST API directly. ----
  // NEVER log `password` — not here, not in any catch block below.
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(
      `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env.SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ email: email.trim(), password }),
      }
    );
  } catch (err) {
    console.error("admin.login: network error calling Supabase Auth token endpoint", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  if (!tokenResponse.ok) {
    if (tokenResponse.status >= 500) {
      // Supabase's own infrastructure failed — not the customer's fault,
      // don't call it "invalid credentials".
      console.error(
        "admin.login: Supabase Auth token endpoint returned server error",
        tokenResponse.status
      );
      return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
    }
    // Any 4xx here (wrong password, unknown email, unconfirmed account,
    // etc.) collapses to the same generic response.
    return invalidCredentialsResponse(env);
  }

  let tokenBody: SupabaseTokenSuccess;
  try {
    tokenBody = (await tokenResponse.json()) as SupabaseTokenSuccess;
  } catch (err) {
    console.error("admin.login: failed to parse Supabase Auth token response", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const authUserId = tokenBody.user?.id;
  if (!tokenBody.access_token || !authUserId) {
    console.error("admin.login: Supabase Auth token response missing access_token or user.id");
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  // ---- Confirm this Supabase Auth identity is actually a linked admin. ----
  // Supabase Auth signup is enabled project-wide (see supabase/config.toml),
  // so a valid Supabase Auth login alone does not imply admin access —
  // only a matching admin_users.auth_user_id row does.
  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.login: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const { data: adminRow, error: adminLookupError } = await supabase
    .from("admin_users")
    .select("id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (adminLookupError) {
    console.error("admin.login: admin_users lookup failed", adminLookupError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!adminRow) {
    // Valid Supabase Auth credentials, but not a recognized admin — still
    // the generic message, so this doesn't leak account existence.
    return invalidCredentialsResponse(env);
  }

  // ---- Bookkeeping: update last_login_at. Non-fatal if it fails — the
  // admin already successfully authenticated; don't block their session on
  // a bookkeeping write. ----
  const { error: updateError } = await supabase
    .from("admin_users")
    .update({ last_login_at: new Date().toISOString() })
    .eq("auth_user_id", authUserId);
  if (updateError) {
    console.error("admin.login: failed to update last_login_at", updateError.message);
  }

  // ---- Issue the session cookie. Token value only ever goes in the
  // HttpOnly cookie — never in the response body. ----
  const maxAgeSeconds = tokenBody.expires_in > 0 ? tokenBody.expires_in : DEFAULT_MAX_AGE_SECONDS;
  const cookie = buildSessionCookie(tokenBody.access_token, maxAgeSeconds);

  const base = jsonSuccess({ success: true }, 200);
  const headers = new Headers(base.headers);
  headers.append("Set-Cookie", cookie);
  const withCookie = new Response(base.body, {
    status: base.status,
    statusText: base.statusText,
    headers,
  });

  return withCors(withCookie, env);
};
