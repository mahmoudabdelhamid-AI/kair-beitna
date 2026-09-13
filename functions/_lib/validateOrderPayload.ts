// functions/_lib/validateOrderPayload.ts
//
// Pure shape validation for the POST /api/orders guest-checkout payload.
// Deliberately contains no database access and no endpoint logic — it only
// checks that the JSON body looks right, and always ignores any
// price/subtotal/total field the client may have sent (only product_id and
// quantity are ever pulled out of each cart item). Pricing is entirely the
// database's job (create_guest_order, Task 2.3).

export interface ValidatedOrderItem {
  product_id: string;
  quantity: number;
}

export interface ValidatedOrderPayload {
  customer_name: string;
  phone: string;
  area: string;
  address: string;
  notes: string | null;
  items: ValidatedOrderItem[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  value?: ValidatedOrderPayload;
}

// Loose UUID check — good enough to reject garbage before it reaches the
// database; the database is still the source of truth for "does this
// product actually exist".
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

export function validateOrderPayload(body: unknown): ValidationResult {
  const errors: string[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, errors: ["Request body must be a JSON object."] };
  }
  const b = body as Record<string, unknown>;

  if (!isNonEmptyString(b.customer_name)) {
    errors.push("customer_name is required and must be a non-empty string.");
  }

  if (!isNonEmptyString(b.phone)) {
    errors.push("phone is required and must be a non-empty string.");
  } else if ((b.phone as string).trim().length < 7) {
    // Loose sanity check only, mirroring the DB's own char_length(phone) >= 7
    // constraint — real format validation is out of scope here.
    errors.push("phone looks too short to be a valid phone number.");
  }

  if (!isNonEmptyString(b.area)) {
    errors.push("area is required and must be a non-empty string.");
  }

  if (!isNonEmptyString(b.address)) {
    errors.push("address is required and must be a non-empty string.");
  }

  let notes: string | null = null;
  if (b.notes !== undefined && b.notes !== null) {
    if (typeof b.notes !== "string") {
      errors.push("notes must be a string or null if provided.");
    } else {
      notes = b.notes;
    }
  }

  const items: ValidatedOrderItem[] = [];
  if (!Array.isArray(b.items) || b.items.length === 0) {
    errors.push("items is required and must be a non-empty array.");
  } else {
    b.items.forEach((raw, idx) => {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        errors.push(`items[${idx}] must be an object.`);
        return;
      }
      const item = raw as Record<string, unknown>;

      const productId = item.product_id;
      const productIdOk = typeof productId === "string" && UUID_RE.test(productId);
      if (!productIdOk) {
        errors.push(`items[${idx}].product_id must be a valid product id.`);
      }

      const quantity = item.quantity;
      const quantityOk =
        typeof quantity === "number" && Number.isInteger(quantity) && quantity > 0;
      if (!quantityOk) {
        errors.push(`items[${idx}].quantity must be a positive integer.`);
      }

      // NOTE: intentionally never reads item.price / item.subtotal / item.total
      // / any other client-supplied monetary field, even if present.
      if (productIdOk && quantityOk) {
        items.push({ product_id: productId as string, quantity: quantity as number });
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      customer_name: (b.customer_name as string).trim(),
      phone: (b.phone as string).trim(),
      area: (b.area as string).trim(),
      address: (b.address as string).trim(),
      notes,
      items,
    },
  };
}
