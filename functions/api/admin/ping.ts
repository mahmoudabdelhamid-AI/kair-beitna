// functions/api/admin/ping.ts
//
// GET /api/admin/ping — minimal protected endpoint that exists purely to
// prove requireAdmin works end-to-end. No real admin functionality lives
// here; product/order management belong to Phase 3.

import { jsonSuccess, unauthorized, serverError } from "../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../_lib/requireAdmin";

interface Env extends RequireAdminEnv, CorsEnv {}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  let result;
  try {
    result = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.ping: requireAdmin threw unexpectedly", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  if (!result.ok) {
    return withCors(
      unauthorized(
        "UNAUTHENTICATED",
        "You must be logged in as an admin to access this."
      ),
      env
    );
  }

  return withCors(jsonSuccess({ authenticated: true }, 200), env);
};
