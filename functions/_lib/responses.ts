// functions/_lib/responses.ts
//
// Shared JSON response helpers. Every endpoint should build its Response
// through these instead of constructing one ad hoc, so the response shape
// stays consistent across the whole API:
//   success -> { "data": ... }
//   error   -> { "error": { "code": "...", "message": "..." } }
//
// Contains no endpoint-specific logic — no knowledge of orders, products,
// or any particular route.

const JSON_HEADERS: Record<string, string> = {
  "content-type": "application/json; charset=utf-8",
};

export interface ApiSuccessBody<T> {
  data: T;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

/** Success response: `{ "data": ... }`. Defaults to HTTP 200. */
export function jsonSuccess<T>(data: T, status = 200): Response {
  const body: ApiSuccessBody<T> = { data };
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/**
 * Error response: `{ "error": { "code", "message" } }` at the given HTTP
 * status. `code` should be a short, stable, machine-readable string (e.g.
 * "validation_error"); `message` is a human-readable explanation.
 */
export function jsonError(code: string, message: string, status: number): Response {
  const body: ApiErrorBody = { error: { code, message } };
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

// Convenience shortcuts that fix the HTTP status for common error classes.
// Callers still supply their own endpoint-specific code/message.
export const badRequest = (code: string, message: string): Response =>
  jsonError(code, message, 400);

export const unauthorized = (code: string, message: string): Response =>
  jsonError(code, message, 401);

export const forbidden = (code: string, message: string): Response =>
  jsonError(code, message, 403);

export const notFound = (code: string, message: string): Response =>
  jsonError(code, message, 404);

export const conflict = (code: string, message: string): Response =>
  jsonError(code, message, 409);

export const serverError = (code: string, message: string): Response =>
  jsonError(code, message, 500);
