// functions/api/admin/orders/[id].ts
//
// GET /api/admin/orders/:id — full order detail for the admin dashboard.
// requireAdmin() runs before any database access. This is the only
// endpoint that returns full customer PII (phone/area/address/notes) and
// the order's line items — the list endpoint (GET /api/admin/orders)
// intentionally omits both.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../../_lib/supabaseServerClient";
import { jsonSuccess, notFound, unauthorized, serverError } from "../../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../../_lib/requireAdmin";

interface Env extends RequireAdminEnv, CorsEnv {}

// Same loose UUID check used by validateOrderPayload.ts — good enough to
// reject an obviously-malformed id as "not found" before it ever reaches
// Postgres (which would otherwise error on invalid uuid input syntax
// rather than cleanly returning "no row").
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface OrderItemRow {
  product_name_snapshot: string;
  unit_price_snapshot: string | number;
  quantity: number;
  line_total: string | number;
}

interface OrderDetailRow {
  id: string;
  order_number: number;
  customer_name: string;
  phone: string;
  area: string;
  address: string;
  notes: string | null;
  delivery_fee: string | number;
  items_total: string | number;
  grand_total: string | number;
  status: string;
  created_at: string;
  updated_at: string;
  order_items: OrderItemRow[] | null;
}

function extractId(params: Record<string, string | string[]>): string | undefined {
  const raw = params.id;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw[0];
  return undefined;
}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.orders.detail: requireAdmin threw unexpectedly", err);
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

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.orders.detail: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const { data, error } = await supabase
    .from("orders")
    .select(
      "id, order_number, customer_name, phone, area, address, notes, delivery_fee, items_total, grand_total, status, created_at, updated_at, order_items(product_name_snapshot, unit_price_snapshot, quantity, line_total)"
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("admin.orders.detail: query failed", error.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  if (!data) {
    return withCors(notFound("ORDER_NOT_FOUND", "Order not found."), env);
  }

  const row = data as unknown as OrderDetailRow;

  return withCors(
    jsonSuccess(
      {
        id: row.id,
        order_number: row.order_number,
        customer_name: row.customer_name,
        phone: row.phone,
        area: row.area,
        address: row.address,
        notes: row.notes,
        delivery_fee: Number(row.delivery_fee),
        items_total: Number(row.items_total),
        grand_total: Number(row.grand_total),
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
        items: (row.order_items ?? []).map((item) => ({
          product_name_snapshot: item.product_name_snapshot,
          unit_price_snapshot: Number(item.unit_price_snapshot),
          quantity: item.quantity,
          line_total: Number(item.line_total),
        })),
      },
      200
    ),
    env
  );
};
