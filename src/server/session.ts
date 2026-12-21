import "server-only";
import { createServerAuth, serializeCookie } from "@aws-amplifygen3/auth-js/server";
import type { LifecycleState } from "@/lib/profile";
import { backendUrl, database } from "./backend";
import { ApiError, BackendError, requireSameOrigin, type Context } from "./http";
import { logEvent } from "./log";

export type Identity = { userId: string; email: string | null; emailVerified: boolean };

export type ProfileRow = {
  user_id: string;
  display_name: string | null;
  photo_object_key: string | null;
  pronouns: string | null;
  preferred_language: string | null;
  city: string | null;
  region: string | null;
  country_code: string | null;
  lifecycle_state: LifecycleState;
  purge_after: string | null;
  created_at: string;
  updated_at: string;
};
export const PROFILE_COLUMNS =
  "user_id,display_name,photo_object_key,pronouns,preferred_language,city,region,country_code," +
  "lifecycle_state,purge_after,created_at,updated_at";

export type Member = { identity: Identity; profile: ProfileRow };

/**
 * Who is signed in, according to Amplify Auth itself. The backend checks the session
 * on every call, so an expired, forged or revoked one is refused at once. Nothing
 * else in the request (ids, emails, roles, bearer tokens) is read as identity.
 */
export async function requireIdentity(request: Request, context: Context): Promise<Identity> {
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!publishableKey) throw new Error("AMPLIFY_BACKEND_PUBLISHABLE_KEY is not set");
  const auth = createServerAuth({
    baseUrl: `${backendUrl()}/auth`,
    publishableKey,
    cookies: request.headers,
    setCookies: (cookies) => {
      for (const cookie of cookies) context.headers.append("Set-Cookie", serializeCookie(cookie));
    },
  });
  const { data, error } = await auth.getUser();
  if (error && (!error.status || error.status === 429 || error.status >= 500)) {
    logEvent("auth_unavailable", { requestId: context.requestId, status: error.status });
    throw new ApiError(503, "unavailable");
  }
  if (!data.user?.id) {
    logEvent("auth_rejected", { requestId: context.requestId });
    throw new ApiError(401, "unauthenticated");
  }
  const { id, email, emailVerified } = data.user;
  return { userId: id, email: email ?? null, emailVerified: emailVerified === true };
}

async function findProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await database()
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle<ProfileRow>();
  if (error) throw new BackendError("profile_read", error);
  return data;
}

/** The member's row, made on first use. Requests racing to create it end with the same one. */
async function loadProfile(userId: string, context: Context): Promise<ProfileRow> {
  const existing = await findProfile(userId);
  if (existing) return existing;
  const { error } = await database()
    .from("profiles")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) throw new BackendError("profile_create", error);
  const created = await findProfile(userId);
  if (!created) throw new BackendError("profile_create", null);
  logEvent("profile_created", { requestId: context.requestId });
  return created;
}

export function requireActive({ lifecycle_state, purge_after }: Pick<ProfileRow, "lifecycle_state" | "purge_after">) {
  if (lifecycle_state === "suspended") throw new ApiError(403, "account_suspended");
  if (lifecycle_state === "pending_deletion") {
    throw new ApiError(403, "account_pending_deletion", { purgeAt: purge_after });
  }
}

/** Signed in, in any account state. Only for the account-state routes themselves. */
export async function requireMember(request: Request, context: Context): Promise<Member> {
  if (request.method !== "GET" && request.method !== "HEAD") requireSameOrigin(request);
  const identity = await requireIdentity(request, context);
  return { identity, profile: await loadProfile(identity.userId, context) };
}

/** The check every protected endpoint starts with. */
export async function requireActiveMember(request: Request, context: Context): Promise<Member> {
  const member = await requireMember(request, context);
  requireActive(member.profile);
  return member;
}

export async function requireAdmin(request: Request, context: Context): Promise<Member> {
  const member = await requireActiveMember(request, context);
  const { data, error } = await database()
    .from("admins")
    .select("user_id")
    .eq("user_id", member.identity.userId)
    .maybeSingle();
  if (error) throw new BackendError("admin_read", error);
  if (!data) throw new ApiError(403, "forbidden");
  return member;
}
