import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect } from "vitest";
import { authAdmin, database } from "@/server/backend";
import { deleteAllPhotos } from "@/server/photo";

/** These tests create and delete accounts, so they only ever run on the local stack. */
export const BACKEND = process.env.PRISCA_LOCAL_BACKEND ?? "http://localhost:3001";
if (!["localhost", "127.0.0.1"].includes(new URL(BACKEND).hostname)) throw new Error("local backend only");
process.env.AMPLIFY_BACKEND_URL = BACKEND;
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "hpk_v1.local";
process.env.PURGE_SECRET = "test-purge-secret";
delete process.env.PHOTOS_BUCKET_NAME;

export const PASSWORD = "correct horse battery";
export type TestMember = { id: string; email: string; cookie: string };
const created: string[] = [];

export const authCall = (endpoint: string, body: unknown) =>
  fetch(`${BACKEND}/auth/${endpoint}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: "hpk_v1.local" },
    body: JSON.stringify(body),
  });

export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const response = await authCall("sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

export async function newMember(): Promise<TestMember> {
  const email = `test-${randomUUID()}@example.com`;
  const response = await authCall("sign-up/email", { email, password: PASSWORD, name: "Test" });
  expect(response.status).toBe(200);
  const { user } = (await response.json()) as { user: { id: string } };
  created.push(user.id);
  return { id: user.id, email, cookie: await signIn(email) };
}

export function request(
  method: string,
  member?: { cookie: string } | null,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return new Request("http://localhost:3000/api/test", {
    method,
    headers: { "sec-fetch-site": "same-origin", ...(member ? { cookie: member.cookie } : {}), ...headers },
    body: body === undefined ? undefined : body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body),
  });
}

/** Status and body together, so a failure shows both. */
export async function answer(response: Promise<Response>) {
  const result = await response;
  return { status: result.status, body: await result.json() };
}

export async function auditOf(userId: string) {
  const { data } = await database()
    .from("account_audit_events")
    .select("event,source,actor_id,reason_code,outcome")
    .eq("user_id", userId)
    .order("id");
  return data!;
}

export const photoFolder = (userId: string) => path.join(process.cwd(), ".local-photos", "profile-photos", userId);
export const hasPhotos = (userId: string) => existsSync(photoFolder(userId));

beforeAll(async () => {
  const up = await fetch(`${BACKEND}/auth/get-session`, { headers: { apikey: "hpk_v1.local" } }).catch(() => null);
  if (!up?.ok) throw new Error("Start the local backend first: aws amplifygen3 local run");
});

/** Only the accounts this file made. */
afterAll(async () => {
  await Promise.all(created.map((userId) => Promise.all([deleteAllPhotos(userId), authAdmin().deleteUser({ userId })])));
});
