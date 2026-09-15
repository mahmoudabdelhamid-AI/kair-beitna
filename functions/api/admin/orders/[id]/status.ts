// functions/api/admin/orders/[id]/status.ts
//
// PATCH /api/admin/orders/:id/status — updates only the order's status.
// requireAdmin() runs before any database access. `status` is validated
// against the exact orders.status CHECK constraint allow-list before any
// query runs — on any invalid input, nothing is written. No
// transition-sequence rules are enforced by design: any valid status
// value succeeds from any current status. This endpoint never touches any
// column other than status; the existing trg_orders_set_updated_at
// trigger (migration 20260912120200_updated_at_trigger.sql) is solely
// responsible for updated_at — it is never set manually here.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../../../_lib/supabaseServerClient";
import {
  jsonSuccess,
  badRequest,
  notFound,
  unauthorized,
  serverError,
} from "../../../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../../../_lib/requireAdmin";

interface Env extends RequireAdminEnv, CorsEnv {}

// Must match the exact `orders.status` CHECK constraint values from
// migration 20260912120100_create_tables.sql:
//   check (status in ('new', 'confirmed', 'preparing', 'out_for_delivery',
//                      'delivered', 'cancelled'))
// Confirmed against the migration file, not assumed.
const ALLOWED_STATUSES = [
  "new",
  "confirmed",
  "preparing",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;
type OrderStatus = (typeof ALLOWED_STATUSES)[number];

function isValidStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ALLOWED_STATUSES as readonly string[]).includes(value);
}

// Same loose UUID check used by validateOrderPayload.ts — rejects an
// obviously-malformed id as "not found" before it reaches Postgres.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractId(params: Record<string, string | string[]>): string | undefined {
  const raw = params.id;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw[0];
  return undefined;
}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.orders.status: requireAdmin threw unexpectedly", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!authResult.ok) {
    return withCors(
      unauthorized(
        "UNAUTHENTICATED",
        "You must be logged in as an admin to access this."
      ),
      env
    );
  }

  const id = extractId(params as Record<string, string | string[]>);
  if (!id || !UUID_RE.test(id)) {
    return withCors(notFound("ORDER_NOT_FOUND", "Order not found."), env);
  }

  // ---- Parse + validate the new status. No database call above this
  // line: on any invalid input, nothing is written. ----
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be valid JSON."),
      env
    );
  }

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be a JSON object."),
      env
    );
  }
  const { status } = body as Record<string, unknown>;

  if (!isValidStatus(status)) {
    return withCors(
      badRequest(
        "VALIDATION_ERROR",
        `status is required and must be one of: ${ALLOWED_STATUSES.join(", ")}.`
      ),
      env
    );
  }

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.orders.status: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  // ---- Confirm the order exists before attempting the update, so a
  // nonexistent id reliably reports 404 rather than a silent no-op update
  // that touches zero rows. ----
  const { data: existing, error: lookupError } = await supabase
    .from("orders")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (lookupError) {
    console.error("admin.orders.status: existence lookup failed", lookupError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!existing) {
    return withCors(notFound("ORDER_NOT_FOUND", "Order not found."), env);
  }

  // ---- Update status only. Never pass any other field in this object. ----
  const { data: updated, error: updateError } = await supabase
    .from("orders")
    .update({ status })
    .eq("id", id)
    .select("id, order_number, status, updated_at")
    .maybeSingle();

  if (updateError) {
    console.error("admin.orders.status: update failed", updateError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!updated) {
    // Extremely unlikely given the existence check above, but handled
    // defensively rather than assumed impossible.
    console.error(
      "admin.orders.status: update returned no row after existence check succeeded"
    );
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(
    jsonSuccess(
      {
        id: updated.id,
        order_number: updated.order_number,
        status: updated.status,
        updated_at: updated.updated_at,
      },
      200
    ),
    env
  );
};
