// functions/api/admin/settings.ts
//
// GET /api/admin/settings — read the single store_settings row.
// PUT /api/admin/settings — update any subset of its fields.
//
// store_settings is a singleton (id integer primary key default 1 check
// (id = 1) — see 20260912120100_create_tables.sql), seeded with exactly
// one row (id = 1) by 20260912120300_seed_store_settings.sql. This
// admin-facing path is protected the same as every other admin endpoint,
// even though the row is also readable anonymously elsewhere via RLS
// (store_settings_anon_select, 20260912120400_rls_policies.sql) — writes
// are never exposed to anon/authenticated, only to this trusted Worker
// path guarded by requireAdmin().

import {
  createSupabaseServerClient,
  type SupabaseServerEnv,
} from "../../_lib/supabaseServerClient";
import { jsonSuccess, badRequest, unauthorized, serverError } from "../../_lib/responses";
import { withCors, handleCorsPreflight, type CorsEnv } from "../../_lib/cors";
import { requireAdmin, type RequireAdminEnv } from "../../_lib/requireAdmin";

interface Env extends RequireAdminEnv, CorsEnv {}

const SETTINGS_ID = 1;

const SETTINGS_COLUMNS =
  "id, shop_name, phone, whatsapp, address, working_hours, delivery_areas, delivery_fee, minimum_order, updated_at";

interface StoreSettingsRow {
  id: number;
  shop_name: string;
  phone: string | null;
  whatsapp: string | null;
  address: string | null;
  working_hours: string | null;
  delivery_areas: string | null;
  delivery_fee: string | number;
  minimum_order: string | number | null;
  updated_at: string;
}

function serializeSettings(row: StoreSettingsRow) {
  return {
    shop_name: row.shop_name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    address: row.address,
    working_hours: row.working_hours,
    delivery_areas: row.delivery_areas,
    delivery_fee: Number(row.delivery_fee),
    minimum_order: row.minimum_order === null ? null : Number(row.minimum_order),
    updated_at: row.updated_at,
  };
}

interface ValidatedSettingsUpdate {
  shop_name?: string;
  phone?: string | null;
  whatsapp?: string | null;
  address?: string | null;
  working_hours?: string | null;
  delivery_areas?: string | null;
  delivery_fee?: number;
  minimum_order?: number | null;
}

interface ValidationResult {
  ok: boolean;
  errors: string[];
  value?: ValidatedSettingsUpdate;
}

const NULLABLE_TEXT_FIELDS = [
  "phone",
  "whatsapp",
  "address",
  "working_hours",
  "delivery_areas",
] as const;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isStringOrNull(v: unknown): v is string | null {
  return v === null || typeof v === "string";
}

function isNonNegativeNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/**
 * Validates a partial store_settings update. Every field is optional, but
 * any field that IS present must satisfy its rule. At least one
 * recognized field must be present, or the whole payload is rejected.
 * Unrecognized fields are ignored (never included in the returned value,
 * so they can never reach the database update) — this keeps the endpoint
 * scoped to exactly the columns store_settings already has.
 */
function validateSettingsUpdate(body: unknown): ValidationResult {
  const errors: string[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["Request body must be a JSON object."] };
  }
  const b = body as Record<string, unknown>;
  const value: ValidatedSettingsUpdate = {};

  if (b.shop_name !== undefined) {
    // shop_name is NOT NULL in the schema, so — unlike the other text
    // fields — null is not an accepted value here.
    if (!isNonEmptyString(b.shop_name)) {
      errors.push("shop_name must be a non-empty string if provided.");
    } else {
      value.shop_name = (b.shop_name as string).trim();
    }
  }

  for (const field of NULLABLE_TEXT_FIELDS) {
    if (b[field] !== undefined) {
      if (!isStringOrNull(b[field])) {
        errors.push(`${field} must be a string or null if provided.`);
      } else {
        value[field] = b[field] as string | null;
      }
    }
  }

  if (b.delivery_fee !== undefined) {
    if (!isNonNegativeNumber(b.delivery_fee)) {
      errors.push("delivery_fee must be a number >= 0 if provided.");
    } else {
      value.delivery_fee = b.delivery_fee;
    }
  }

  if (b.minimum_order !== undefined) {
    if (b.minimum_order !== null && !isNonNegativeNumber(b.minimum_order)) {
      errors.push("minimum_order must be null or a number >= 0 if provided.");
    } else {
      value.minimum_order = b.minimum_order as number | null;
    }
  }

  if (errors.length === 0 && Object.keys(value).length === 0) {
    errors.push(
      "At least one of shop_name, phone, whatsapp, address, working_hours, delivery_areas, delivery_fee, minimum_order must be provided."
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, errors: [], value };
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
    console.error("admin.settings.get: requireAdmin threw unexpectedly", err);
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

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.settings.get: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  const { data, error } = await supabase
    .from("store_settings")
    .select(SETTINGS_COLUMNS)
    .eq("id", SETTINGS_ID)
    .maybeSingle();

  if (error) {
    console.error("admin.settings.get: query failed", error.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!data) {
    // Should never happen given the seeded singleton row (migration
    // 20260912120300_seed_store_settings.sql), but handled defensively
    // rather than assumed impossible.
    console.error("admin.settings.get: store_settings row is missing");
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(jsonSuccess(serializeSettings(data as StoreSettingsRow), 200), env);
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  // ---- Auth first. No database access above this line. ----
  let authResult;
  try {
    authResult = await requireAdmin(request, env);
  } catch (err) {
    console.error("admin.settings.update: requireAdmin threw unexpectedly", err);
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

  // ---- Parse + validate. No DB write above this line: on any invalid
  // input, nothing is written. ----
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(
      badRequest("VALIDATION_ERROR", "Request body must be valid JSON."),
      env
    );
  }

  const validation = validateSettingsUpdate(body);
  if (!validation.ok || !validation.value) {
    return withCors(badRequest("VALIDATION_ERROR", validation.errors.join(" ")), env);
  }
  const patch = validation.value;

  let supabase;
  try {
    supabase = createSupabaseServerClient(env);
  } catch (err) {
    console.error("admin.settings.update: failed to construct Supabase client", err);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  // ---- Update only the fields that were actually provided in the
  // request body — `patch` never contains a key that wasn't validated
  // from the incoming JSON, so no other column is ever touched, and
  // updated_at is left to the existing trg_store_settings_set_updated_at
  // trigger rather than being set manually here. ----
  const { data: updated, error: updateError } = await supabase
    .from("store_settings")
    .update(patch)
    .eq("id", SETTINGS_ID)
    .select(SETTINGS_COLUMNS)
    .maybeSingle();

  if (updateError) {
    console.error("admin.settings.update: update failed", updateError.message);
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }
  if (!updated) {
    console.error(
      "admin.settings.update: update returned no row — store_settings row is missing"
    );
    return withCors(serverError("INTERNAL_ERROR", "Something went wrong."), env);
  }

  return withCors(jsonSuccess(serializeSettings(updated as StoreSettingsRow), 200), env);
};
