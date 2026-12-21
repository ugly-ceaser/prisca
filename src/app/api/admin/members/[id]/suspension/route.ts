import { ApiError, readJson, route, type Context } from "@/server/http";
import { isReasonCode, reinstateMember, suspendMember } from "@/server/lifecycle";
import { requireAdmin } from "@/server/session";

/** Suspend or reinstate a member: `{ "suspended": true, "reasonCode": "spam" }`. */
export const PUT = route(
  async (request: Request, context: Context, { params }: { params: Promise<{ id: string }> }) => {
    const { identity } = await requireAdmin(request, context);
    const { id } = await params;
    const body = (await readJson(request)) as { suspended?: unknown; reasonCode?: unknown } | null;
    const reasonCode = body?.reasonCode;
    if (typeof body?.suspended !== "boolean" || !isReasonCode(reasonCode)) throw new ApiError(400, "invalid_request");
    // An admin who suspended themselves could not undo it.
    if (id === identity.userId) throw new ApiError(400, "invalid_request");
    const change = body.suspended ? suspendMember : reinstateMember;
    const account = await change(id, { source: "admin", actorId: identity.userId }, reasonCode, context.requestId);
    if (!account) throw new ApiError(404, "not_found");
    return Response.json(account);
  },
);
