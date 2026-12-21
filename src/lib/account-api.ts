import type { ProfileFields } from "./profile";

export type Account = {
  email: string | null;
  emailVerified: boolean;
  profile: ProfileFields & { photoUrl: string | null; createdAt: string; updatedAt: string };
};
export type ApiFailure = { ok: false; status: number; error: string; fields: string[]; purgeAt: string | null };
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

/** Calls our own API. Never throws: no connection comes back as status 0. */
async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, { ...init, cache: "no-store" });
    const body = await response.json();
    if (response.ok) return { ok: true, data: body as T };
    return {
      ok: false,
      status: response.status,
      error: typeof body.error === "string" ? body.error : "unavailable",
      fields: Array.isArray(body.fields) ? body.fields : [],
      purgeAt: typeof body.purgeAt === "string" ? body.purgeAt : null,
    };
  } catch {
    return { ok: false, status: 0, error: "unavailable", fields: [], purgeAt: null };
  }
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getAccount = () => call<Account>("/api/me");
export const saveProfile = (changes: Partial<ProfileFields>) => call<Account>("/api/me", json("PATCH", changes));
export const uploadPhoto = (file: File) =>
  call<{ photoUrl: string }>("/api/me/photo", { method: "PUT", headers: { "Content-Type": file.type }, body: file });
export const removePhoto = () => call<{ photoUrl: null }>("/api/me/photo", { method: "DELETE" });
export const requestDeletion = () => call<{ purgeAt: string }>("/api/me/deletion", json("POST", { confirm: true }));
export const cancelDeletion = () => call<{ state: "active" }>("/api/me/deletion", { method: "DELETE" });

export type AccountState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed_out"; reason?: "expired" | "left" | "google_unfinished" }
  | { status: "signed_in"; account: Account }
  | { status: "pending_deletion"; purgeAt: string }
  | { status: "suspended" }
  /** Deletion was just requested here, which ended the session. */
  | { status: "leaving"; purgeAt: string };

/** What the API's answer says about the account. The API decides; this only names it. */
export function stateFrom(result: ApiResult<Account>): AccountState {
  if (result.ok) return { status: "signed_in", account: result.data };
  if (result.status === 401) return { status: "signed_out", reason: "expired" };
  if (result.error === "account_suspended") return { status: "suspended" };
  if (result.error === "account_pending_deletion" && result.purgeAt) {
    return { status: "pending_deletion", purgeAt: result.purgeAt };
  }
  return { status: "unavailable" };
}
