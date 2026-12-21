import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError, route } from "@/server/http";
import { purgeDueAccounts } from "@/server/lifecycle";

/** EventBridge stops waiting after 5 seconds, so a run stops starting new work well before. */
const BUDGET_MS = 3000;

function isScheduler(request: Request) {
  const secret = process.env.PURGE_SECRET;
  if (!secret) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(request.headers.get("x-purge-secret") ?? ""), digest(secret));
}

/** Called every hour by the schedule in infra/identity.yaml. Safe to repeat. */
export const POST = route(async (request, context) => {
  if (!isScheduler(request)) throw new ApiError(401, "unauthenticated");
  const result = await purgeDueAccounts(BUDGET_MS, context.requestId);
  // An error answer makes EventBridge retry, then raise the alarm if it never clears.
  return Response.json(result, { status: result.overdue > 0 ? 500 : 200 });
});
