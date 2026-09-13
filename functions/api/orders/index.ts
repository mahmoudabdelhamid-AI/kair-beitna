// functions/api/orders/index.ts
//
// POST /api/orders — guest checkout.
//
// Flow: validate the JSON body's shape (validateOrderPayload, no DB) ->
// call create_guest_order (Task 2.3) via the service-role client
// (Task 2.2) -> map its result/error to the shared { data } / { error }
// response shape (Task 2.2).
//
// SECURITY: this handler never reads or forwards any price, subtotal, or
// total field from the request body — validateOrderPayload strips cart
// items down to { product_id, quantity } only, and every dollar figure in
// the 201 response comes back from create_guest_order itself, which
// recomputes everything from the live products/store_settings tables.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../_lib/supabaseServerClient";
import { jsonSuccess, badRequest, serverError } from "../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../_lib/cors";
import { validateOrderPayload } from "../../_lib/validateOrderPayload";

interface Env extends SupabaseServerEnv, CorsEnv {}

// Shape of the single row returned by create_guest_order (Task 2.3).
// numeric columns come back from supabase-js as strings; normalized to
// numbers before they reach the response body.
interface CreateGuestOrderRow {
  order_number: number;
  items_total: string | number;
  delivery_fee: string | number;
  grand_total: string | number;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be valid JSON."),
      env
    );
  }

  // ---- Validate shape only. No database call happens above this line. ----
  const validation = validateOrderPayload(body);
  if (!validation.ok || !validation.value) {
    return withCors(
      badRequest("VALIDATION_ERROR", validation.errors.join(" ")),
      env
    );
  }
  const payload = validation.value;

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("orders.create: failed to construct Supabase client:", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const { data, error } = await supabase.rpc("create_guest_order", {
    p_customer_name: payload.customer_name,
    p_phone: payload.phone,
    p_area: payload.area,
    p_address: payload.address,
    p_notes: payload.notes,
    // Only product_id/quantity ever reach the database — see
    // validateOrderPayload, which drops any other field per item.
    p_items: payload.items,
  });

  if (error) {
    // create_guest_order (Task 2.3) signals business-rule failures as
    // raised Postgres exceptions. Log the raw detail server-side only —
    // the client response never includes it.
    console.error("orders.create: create_guest_order RPC error", {
      code: error.code,
      message: error.message,
    });

    // P0002 = product does not exist (Task 2.3's dedicated code).
    if (error.code === "P0002") {
      return withCors(
        badRequest(
          "PRODUCT_NOT_FOUND",
          "One or more items in your cart could not be found."
        ),
        env
      );
    }

    // P0001 is shared by three distinct Task 2.3 failure messages, so the
    // message text (which Task 2.3 keeps stable/deterministic) is what
    // actually disambiguates them here.
    if (error.code === "P0001") {
      if (/is not currently available/i.test(error.message)) {
        return withCors(
          badRequest(
            "PRODUCT_UNAVAILABLE",
            "One or more items in your cart are no longer available."
          ),
          env
        );
      }
      if (/minimum order/i.test(error.message)) {
        return withCors(
          badRequest(
            "BELOW_MINIMUM_ORDER",
            "Your order total is below the store's minimum order amount."
          ),
          env
        );
      }
      // Any other P0001 (e.g. missing store_settings row) is a server-side
      // configuration problem, not something the customer can fix.
      return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
    }

    // 22023 = malformed cart item. Shouldn't happen after validation, but
    // handled defensively rather than falling through to a 500.
    if (error.code === "22023") {
      return withCors(
        badRequest("VALIDATION_ERROR", "One or more items in your cart are invalid."),
        env
      );
    }

    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const row = Array.isArray(data) ? (data[0] as CreateGuestOrderRow | undefined) : undefined;
  if (!row) {
    console.error("orders.create: create_guest_order RPC returned no row", data);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(
    jsonSuccess(
      {
        order_number: row.order_number,
        items_total: Number(row.items_total),
        delivery_fee: Number(row.delivery_fee),
        grand_total: Number(row.grand_total),
        created_at: row.created_at,
      },
      201
    ),
    env
  );
};
