// functions/_lib/cors.ts
//
// Shared CORS helper. Deliberately never falls back to `*` — the allowed
// origin comes from the ALLOWED_ORIGIN environment variable, which should
// be set to the exact known production frontend origin (Cloudflare Pages
// lets this differ between the production and preview environments, e.g.
// the real domain vs a *.pages.dev preview URL).
//
// Contains no endpoint-specific logic.

/** The subset of Cloudflare Pages env bindings this module needs. */
export interface CorsEnv {
  ALLOWED_ORIGIN: string;
}

const ALLOWED_METHODS = "GET, POST, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Content-Type, Authorization";

/**
 * Builds the CORS headers for the single configured origin. Throws if
 * ALLOWED_ORIGIN isn't set — this intentionally fails loudly rather than
 * silently allowing every origin (falling back to "*") or silently
 * allowing none.
 */
export function getCorsHeaders(env: CorsEnv): Record<string, string> {
  const allowedOrigin = env.ALLOWED_ORIGIN;

  if (!allowedOrigin) {
    throw new Error(
      "getCorsHeaders: ALLOWED_ORIGIN is missing from the environment. " +
        "Set it as a Cloudflare Pages environment variable to the exact production " +
        "frontend origin (e.g. https://kair-beitna.pages.dev) — this codebase " +
        "intentionally never falls back to a wildcard origin."
    );
  }

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": ALLOWED_HEADERS,
    // Signals to caches/CDNs that the response varies by request origin,
    // since it's not a blanket "*" allow.
    Vary: "Origin",
  };
}

/**
 * Returns a new Response with CORS headers merged onto an existing one.
 * Response.headers is otherwise read-only, so this rebuilds the Response
 * rather than mutating it in place.
 */
export function withCors(response: Response, env: CorsEnv): Response {
  const headers = new Headers(response.headers);
  const corsHeaders = getCorsHeaders(env);
  for (const [key, value] of Object.entries(corsHeaders)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Convenience for answering an OPTIONS preflight request. */
export function handleCorsPreflight(env: CorsEnv): Response {
  return new Response(null, { status: 204, headers: getCorsHeaders(env) });
}
