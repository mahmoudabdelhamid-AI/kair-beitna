// functions/api/admin/products/[id].ts
//
// PATCH /api/admin/products/:id — edit an existing product. Accepts any
// subset of name/price/unit/category_id/image_url/is_available/sort_order
// and applies the same validation rules as create to whichever fields are
// present; fields not included in the request body are left untouched.
//
// This is the sole mechanism for removing a product from the
// customer-facing catalog (is_available: false) — there is deliberately
// no DELETE endpoint for products, in this task or any other.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../../_lib/supabaseServerClient";
import {
  jsonSuccess,
  badRequest,
  notFound,
  unauthorized,
  serverError,
} from "../../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../../_lib/requireAdmin";
import { validateProductUpdate } from "../../../_lib/validateProductPayload";

interface Env extends RequireAdminEnv, CorsEnv {}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ProductRow {
  id: string;
  category_id: string;
  name: string;
  price: string | number;
  unit: string;
  image_url: string | null;
  is_available: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function serializeProduct(row: ProductRow) {
  return {
    id: row.id,
    category_id: row.category_id,
    name: row.name,
    price: Number(row.price),
    unit: row.unit,
    image_url: row.image_url,
    is_available: row.is_available,
    sort_order: row.sort_order,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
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

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.products.edit: requireAdmin threw unexpectedly", err);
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
    return withCors(notFound("PRODUCT_NOT_FOUND", "Product not found."), env);
  }

  // ---- Parse + validate the provided fields. No DB write above this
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

  const validation = validateProductUpdate(body);
  if (!validation.ok || !validation.value) {
    return withCors(badRequest("VALIDATION_ERROR", validation.errors.join(" ")), env);
  }
  const patch = validation.value;

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.products.edit: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  // ---- Confirm the product exists before doing anything else. ----
  const { data: existing, error: lookupError } = await supabase
    .from("products")
    .select("id")
    .eq("id", id)
    .maybeSingle();

  if (lookupError) {
    console.error("admin.products.edit: existence lookup failed", lookupError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!existing) {
    return withCors(notFound("PRODUCT_NOT_FOUND", "Product not found."), env);
  }

  // ---- If category_id is being changed, it must correspond to an
  // existing category — checked before any update. ----
  if (patch.category_id !== undefined) {
    const { data: category, error: categoryLookupError } = await supabase
      .from("categories")
      .select("id")
      .eq("id", patch.category_id)
      .maybeSingle();

    if (categoryLookupError) {
      console.error(
        "admin.products.edit: category lookup failed",
        categoryLookupError.message
      );
      return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
    }
    if (!category) {
      return withCors(
        badRequest(
          "CATEGORY_NOT_FOUND",
          "category_id does not correspond to an existing category."
        ),
        env
      );
    }
  }

  // ---- Update only the fields that were actually provided in the
  // request body — `patch` never contains a key that wasn't validated
  // from the incoming JSON, so no other column is ever touched. ----
  const { data: updated, error: updateError } = await supabase
    .from("products")
    .update(patch)
    .eq("id", id)
    .select(
      "id, category_id, name, price, unit, image_url, is_available, sort_order, created_at, updated_at"
    )
    .maybeSingle();

  if (updateError) {
    console.error("admin.products.edit: update failed", updateError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!updated) {
    console.error(
      "admin.products.edit: update returned no row after existence check succeeded"
    );
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(jsonSuccess(serializeProduct(updated as ProductRow), 200), env);
};
