import "server-only";
import type { LifecycleState } from "@/lib/profile";
import { authAdmin, database } from "./backend";
import { BackendError } from "./http";
import { logEvent } from "./log";
import { deleteAllPhotos, sweepPhotos } from "./photo";

export type AccountState = { state: LifecycleState; purgeAt: string | null };

/** Who changed an account: an admin, or an automated abuse control. */
export type Actor = { source: "admin"; actorId: string } | { source: "automated"; actorId: null };

export const isReasonCode = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z][a-z0-9_]{1,39}$/.test(value);

/** Each transition is one database function: state and audit event are saved together. */
async function transition(name: string, args: Record<string, unknown>): Promise<AccountState | null> {
  const { data, error } = await database().rpc(name, args);
  if (error) throw new BackendError(name, error);
  const [row] = data as { state: LifecycleState; purge_at: string | null }[];
  return row ? { state: row.state, purgeAt: row.purge_at } : null;
}

/**
 * Sign the member out everywhere. Access is already blocked by the saved state, so
 * a failure here is logged and doesn't undo the change.
 */
async function revokeSessions(userId: string, requestId: string) {
  const { error } = await authAdmin().revokeUserSessions({ userId });
  if (error) logEvent("session_revocation_failed", { requestId, reason: error.code, status: error.status });
}

export async function requestDeletion(userId: string, requestId: string) {
  const account = await transition("request_account_deletion", { p_user_id: userId });
  if (account?.state === "pending_deletion") {
    await revokeSessions(userId, requestId);
    logEvent("deletion_requested", { requestId });
  }
  return account;
}

export async function cancelDeletion(userId: string, requestId: string) {
  const account = await transition("cancel_account_deletion", { p_user_id: userId });
  if (account?.state === "active") logEvent("deletion_cancelled", { requestId });
  return account;
}

/** Null when there is no such member. */
export async function suspendMember(userId: string, actor: Actor, reasonCode: string, requestId: string) {
  const account = await transition("suspend_member", {
    p_user_id: userId,
    p_source: actor.source,
    p_actor_id: actor.actorId,
    p_reason_code: reasonCode,
  });
  if (account) {
    await revokeSessions(userId, requestId);
    logEvent("member_suspended", { requestId, reason: reasonCode });
  }
  return account;
}

export async function reinstateMember(userId: string, actor: Actor, reasonCode: string, requestId: string) {
  const account = await transition("reinstate_member", {
    p_user_id: userId,
    p_source: actor.source,
    p_actor_id: actor.actorId,
    p_reason_code: reasonCode,
  });
  if (account) logEvent("member_reinstated", { requestId, reason: reasonCode });
  return account;
}

/**
 * Photos first, then the sign-in account, whose deletion removes the profile with it.
 * Until that last step the profile row remains, so a failed purge can always restart.
 */
async function purgeAccount(userId: string) {
  await deleteAllPhotos(userId);
  const { error } = await authAdmin().deleteUser({ userId });
  if (error) throw new BackendError("identity_delete", error);
}

async function claimDuePurge(): Promise<string | null> {
  const { data, error } = await database().rpc("claim_due_purge");
  if (error) throw new BackendError("purge_claim", error);
  return (data as { user_id: string }[])[0]?.user_id ?? null;
}

/** Accounts past their date that at least one attempt has failed to purge. */
async function countOverdue(): Promise<number> {
  const { count, error } = await database()
    .from("profiles")
    .select("user_id", { count: "exact", head: true })
    .lte("purge_after", new Date().toISOString())
    .gt("purge_attempts", 0);
  if (error) throw new BackendError("purge_count", error);
  return count ?? 0;
}

export type PurgeResult = { purged: number; failed: number; overdue: number };

/** Purge due accounts until none are left or time runs out. The next run continues. */
export async function purgeDueAccounts(budgetMs: number, requestId: string): Promise<PurgeResult> {
  const deadline = Date.now() + budgetMs;
  let purged = 0;
  let failed = 0;
  while (Date.now() < deadline) {
    const userId = await claimDuePurge();
    if (!userId) break;
    try {
      await purgeAccount(userId);
      purged += 1;
    } catch (error) {
      failed += 1;
      const reason = error instanceof BackendError ? "identity_delete_failed" : "photo_delete_failed";
      logEvent("purge_failed", { requestId, reason });
      await database().rpc("record_purge_failure", { p_user_id: userId, p_reason_code: reason });
    }
  }
  if (Date.now() < deadline) {
    await sweepPhotos(20).catch(() => logEvent("photo_cleanup_failed", { requestId }));
  }
  const overdue = await countOverdue();
  logEvent("purge_completed", { requestId, count: purged });
  return { purged, failed, overdue };
}
