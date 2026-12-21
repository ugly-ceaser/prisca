import "server-only";
import { randomUUID } from "node:crypto";
import { logEvent } from "./log";

export type ErrorCode =
  | "unauthenticated"
  | "cross_site_request"
  | "account_suspended"
  | "account_pending_deletion"
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "invalid_profile"
  | "photo_too_large"
  | "invalid_photo"
  | "conflict"
  | "unavailable";

/** Thrown anywhere in a request to end it with this answer. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** The backend refused or failed a call. Only its code is kept: messages can quote row values. */
export class BackendError extends Error {
  constructor(operation: string, error: { code?: string } | null) {
    super(`${operation}:${error?.code || "unknown"}`);
  }
}

export type Context = { requestId: string; headers: Headers };

/** Wraps a handler with private caching rules, a correlation id and safe errors. */
export function route<Args extends unknown[]>(
  handler: (request: Request, context: Context, ...args: Args) => Promise<Response>,
) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    const context: Context = { requestId: randomUUID(), headers: new Headers() };
    let response: Response;
    try {
      response = await handler(request, context, ...args);
    } catch (error) {
      if (error instanceof ApiError) {
        response = Response.json({ error: error.code, ...error.details }, { status: error.status });
      } else {
        const reason = error instanceof BackendError ? error.message : error instanceof Error ? error.name : "unknown";
        logEvent("request_failed", { requestId: context.requestId, reason });
        response = Response.json({ error: "unavailable" }, { status: 503 });
      }
    }
    context.headers.forEach((value, name) => response.headers.append(name, value));
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Request-Id", context.requestId);
    return response;
  };
}

/**
 * Sessions travel in a cookie, so a change must come from our own pages. Browsers
 * set both headers themselves and scripts can't alter them.
 */
export function requireSameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site === "same-origin") return;
    throw new ApiError(403, "cross_site_request");
  }
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) throw new ApiError(403, "cross_site_request");
}

/** Read a body, giving up as soon as it passes the limit. Null means too large. */
export async function readBody(request: Request, maxBytes: number): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request: Request): Promise<unknown> {
  const body = await readBody(request, 10_000);
  try {
    return body && JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
}
