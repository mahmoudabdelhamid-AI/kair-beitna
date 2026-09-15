// functions/api/admin/orders/index.ts
//
// GET /api/admin/orders — list orders for the admin dashboard.
// requireAdmin() runs before any database access. Optional `status` query
// parameter narrows the list; an invalid value is rejected before any
// query runs. Only summary fields are returned here — full customer PII
// (phone/area/address/notes) and order_items live exclusively in the
// detail endpoint (GET /api/admin/orders/:id).

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../../_lib/supabaseServerClient";
import { jsonSuccess, badRequest, unauthorized, serverError } from "../../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../../_lib/requireAdmin";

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

function isValidStatus(value: string): value is OrderStatus {
  return (ALLOWED_STATUSES as readonly string[]).includes(value);
}

interface OrderSummaryRow {
  id: string;
  order_number: number;
  customer_name: string;
  status: string;
  grand_total: string | number;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.orders.list: requireAdmin threw unexpectedly", err);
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

  // ---- Validate the optional status filter before any DB call. ----
  const url = new URL(request.url);
  const statusParam = url.searchParams.get("status");
  let statusFilter: OrderStatus | null = null;
  if (statusParam !== null) {
    if (!isValidStatus(statusParam)) {
      return withCors(
        badRequest(
          "VALIDATION_ERROR",
          `status must be one of: ${ALLOWED_STATUSES.join(", ")}.`
        ),
        env
      );
    }
    statusFilter = statusParam;
  }

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.orders.list: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  let query = supabase
    .from("orders")
    .select("id, order_number, customer_name, status, grand_total, created_at")
    .order("created_at", { ascending: false });

  if (statusFilter !== null) {
    query = query.eq("status", statusFilter);
  }

  const { data, error } = await query;

  if (error) {
    console.error("admin.orders.list: query failed", error.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const rows = (data ?? []) as OrderSummaryRow[];
  const orders = rows.map((row) => ({
    id: row.id,
    order_number: row.order_number,
    customer_name: row.customer_name,
    status: row.status,
    grand_total: Number(row.grand_total),
    created_at: row.created_at,
  }));

  return withCors(jsonSuccess(orders, 200), env);
};
