// functions/api/admin/products/index.ts
//
// GET  /api/admin/products — list ALL products (available and
//                             unavailable) for the admin dashboard.
// POST /api/admin/products — create a new product.
//
// This list endpoint is deliberately different from the public/anon
// catalog: RLS (products_anon_select_available, migration
// 20260912120400_rls_policies.sql) only lets anon see is_available = true
// rows, but the service_role client used here bypasses RLS, and this
// route intentionally returns every product so admins can find and
// re-enable disabled ones. Because that's sensitive, requireAdmin() runs
// first here with zero exceptions, same as every other admin endpoint.

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../../_lib/supabaseServerClient";
import { jsonSuccess, badRequest, unauthorized, serverError } from "../../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../../_lib/requireAdmin";
import { validateProductCreate } from "../../../_lib/validateProductPayload";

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

export const onRequestOptions: PagesFunction<Env> = async ({ env }) => {
  return handleCorsPreflight(env);
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.products.list: requireAdmin threw unexpectedly", err);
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

  // ---- Validate the optional category_id filter before any DB call. ----
  const url = new URL(request.url);
  const categoryIdParam = url.searchParams.get("category_id");
  if (categoryIdParam !== null && !UUID_RE.test(categoryIdParam)) {
    return withCors(
      badRequest("VALIDATION_ERROR", "category_id must be a valid id."),
      env
    );
  }

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.products.list: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  let query = supabase
    .from("products")
    .select(
      "id, category_id, name, price, unit, image_url, is_available, sort_order, created_at, updated_at"
    )
    .order("created_at", { ascending: false });

  if (categoryIdParam !== null) {
    query = query.eq("category_id", categoryIdParam);
  }

  const { data, error } = await query;

  if (error) {
    console.error("admin.products.list: query failed", error.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const rows = (data ?? []) as ProductRow[];
  return withCors(jsonSuccess(rows.map(serializeProduct), 200), env);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.products.create: requireAdmin threw unexpectedly", err);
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

  // ---- Parse + validate shape. No database call above this line: on any
  // validation failure, nothing is written. ----
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be valid JSON."),
      env
    );
  }

  const validation = validateProductCreate(body);
  if (!validation.ok || !validation.value) {
    return withCors(badRequest("VALIDATION_ERROR", validation.errors.join(" ")), env);
  }
  const payload = validation.value;

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.products.create: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  // ---- category_id must correspond to an existing category — verified
  // via lookup before any insert. ----
  const { data: category, error: categoryLookupError } = await supabase
    .from("categories")
    .select("id")
    .eq("id", payload.category_id)
    .maybeSingle();

  if (categoryLookupError) {
    console.error(
      "admin.products.create: category lookup failed",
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

  const { data: inserted, error: insertError } = await supabase
    .from("products")
    .insert({
      category_id: payload.category_id,
      name: payload.name,
      price: payload.price,
      unit: payload.unit,
      image_url: payload.image_url,
      is_available: payload.is_available,
    })
    .select(
      "id, category_id, name, price, unit, image_url, is_available, sort_order, created_at, updated_at"
    )
    .single();

  if (insertError || !inserted) {
    console.error("admin.products.create: insert failed", insertError?.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(jsonSuccess(serializeProduct(inserted as ProductRow), 201), env);
};
