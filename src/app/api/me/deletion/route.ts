import { ApiError, readJson, route } from "@/server/http";
import { cancelDeletion, requestDeletion } from "@/server/lifecycle";
import { requireMember } from "@/server/session";

/**
 * Ask for the account to be deleted: `{ "confirm": true }`. Access stops at once and
 * every session ends, so the member signs in again if they want to cancel.
 */
export const POST = route(async (request, context) => {
  const { identity, profile } = await requireMember(request, context);
  if (profile.lifecycle_state === "suspended") throw new ApiError(403, "account_suspended");
  const body = (await readJson(request)) as { confirm?: unknown } | null;
  if (body?.confirm !== true) throw new ApiError(400, "invalid_request");
  const account = await requestDeletion(identity.userId, context.requestId);
  if (account?.state !== "pending_deletion") throw new ApiError(409, "conflict");
  return Response.json(account, { status: 202 });
});

/** Cancel before the purge date. A suspension blocks this too. */
export const DELETE = route(async (request, context) => {
  const { identity, profile } = await requireMember(request, context);
  if (profile.lifecycle_state === "suspended") throw new ApiError(403, "account_suspended");
  const account = await cancelDeletion(identity.userId, context.requestId);
  if (account?.state !== "active") throw new ApiError(409, "conflict");
  return Response.json(account);
});
