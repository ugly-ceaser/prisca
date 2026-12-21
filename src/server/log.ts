import "server-only";

type EventCode =
  | "auth_unavailable"
  | "auth_rejected"
  | "profile_created"
  | "profile_updated"
  | "photo_updated"
  | "photo_removed"
  | "deletion_requested"
  | "deletion_cancelled"
  | "member_suspended"
  | "member_reinstated"
  | "session_revocation_failed"
  | "purge_completed"
  | "purge_failed"
  | "photo_cleanup_failed"
  | "request_failed";

/**
 * One JSON line per event. The type allows codes, counts and a correlation id only:
 * never emails, names, tokens, member ids or photo keys.
 */
export function logEvent(
  event: EventCode,
  fields: { requestId?: string; reason?: string; count?: number; status?: number } = {},
) {
  const failed = /failed|unavailable/.test(event);
  console[failed ? "error" : "info"](JSON.stringify({ event, ...fields }));
}
