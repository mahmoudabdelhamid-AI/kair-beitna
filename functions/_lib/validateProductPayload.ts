// functions/_lib/validateProductPayload.ts
//
// Pure shape/type validation for the admin product create and update
// payloads. Contains no database access — category_id EXISTENCE (as
// opposed to shape) is checked by the caller via a lookup against
// categories, since that requires a round trip to the database; this
// module only confirms category_id looks like a valid id.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ValidatedProductCreate {
  name: string;
  price: number;
  unit: string;
  category_id: string;
  image_url: string | null;
  is_available: boolean;
}

export interface ValidatedProductUpdate {
  name?: string;
  price?: number;
  unit?: string;
  category_id?: string;
  image_url?: string | null;
  is_available?: boolean;
  sort_order?: number;
}

export interface ValidationResult<T> {
  ok: boolean;
  errors: string[];
  value?: T;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isValidPrice(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function isValidCategoryIdShape(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** Validates a full create payload. All of name/price/unit/category_id are required. */
export function validateProductCreate(
  body: unknown
): ValidationResult<ValidatedProductCreate> {
  const errors: string[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["Request body must be a JSON object."] };
  }
  const b = body as Record<string, unknown>;

  if (!isNonEmptyString(b.name)) {
    errors.push("name is required and must be a non-empty string.");
  }

  if (b.price === undefined) {
    errors.push("price is required.");
  } else if (!isValidPrice(b.price)) {
    errors.push("price must be a number >= 0.");
  }

  if (!isNonEmptyString(b.unit)) {
    errors.push("unit is required and must be a non-empty string.");
  }

  if (b.category_id === undefined) {
    errors.push("category_id is required.");
  } else if (!isValidCategoryIdShape(b.category_id)) {
    errors.push("category_id must be a valid id.");
  }

  let image_url: string | null = null;
  if (b.image_url !== undefined && b.image_url !== null) {
    if (typeof b.image_url !== "string") {
      errors.push("image_url must be a string or null if provided.");
    } else {
      image_url = b.image_url;
    }
  }

  let is_available = true;
  if (b.is_available !== undefined) {
    if (typeof b.is_available !== "boolean") {
      errors.push("is_available must be a boolean if provided.");
    } else {
      is_available = b.is_available;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      name: (b.name as string).trim(),
      price: b.price as number,
      unit: (b.unit as string).trim(),
      category_id: b.category_id as string,
      image_url,
      is_available,
    },
  };
}

/**
 * Validates a partial update payload. Every field is optional, but any
 * field that IS present must satisfy the same rule as in create. At least
 * one recognized field must be present, or the whole payload is rejected.
 * Unrecognized fields are ignored (not included in the returned value, so
 * they can never reach the database update).
 */
export function validateProductUpdate(
  body: unknown
): ValidationResult<ValidatedProductUpdate> {
  const errors: string[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["Request body must be a JSON object."] };
  }
  const b = body as Record<string, unknown>;

  const value: ValidatedProductUpdate = {};

  if (b.name !== undefined) {
    if (!isNonEmptyString(b.name)) {
      errors.push("name must be a non-empty string if provided.");
    } else {
      value.name = (b.name as string).trim();
    }
  }

  if (b.price !== undefined) {
    if (!isValidPrice(b.price)) {
      errors.push("price must be a number >= 0 if provided.");
    } else {
      value.price = b.price as number;
    }
  }

  if (b.unit !== undefined) {
    if (!isNonEmptyString(b.unit)) {
      errors.push("unit must be a non-empty string if provided.");
    } else {
      value.unit = (b.unit as string).trim();
    }
  }

  if (b.category_id !== undefined) {
    if (!isValidCategoryIdShape(b.category_id)) {
      errors.push("category_id must be a valid id if provided.");
    } else {
      value.category_id = b.category_id as string;
    }
  }

  if (b.image_url !== undefined) {
    if (b.image_url !== null && typeof b.image_url !== "string") {
      errors.push("image_url must be a string or null if provided.");
    } else {
      value.image_url = b.image_url as string | null;
    }
  }

  if (b.is_available !== undefined) {
    if (typeof b.is_available !== "boolean") {
      errors.push("is_available must be a boolean if provided.");
    } else {
      value.is_available = b.is_available;
    }
  }

  if (b.sort_order !== undefined) {
    if (typeof b.sort_order !== "number" || !Number.isInteger(b.sort_order)) {
      errors.push("sort_order must be an integer if provided.");
    } else {
      value.sort_order = b.sort_order;
    }
  }

  if (errors.length === 0 && Object.keys(value).length === 0) {
    errors.push(
      "At least one of name, price, unit, category_id, image_url, is_available, sort_order must be provided."
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, errors: [], value };
}
