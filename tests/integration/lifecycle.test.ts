import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { PUT as SUSPENSION } from "@/app/api/admin/members/[id]/suspension/route";
import { DELETE as CANCEL, POST as REQUEST_DELETION } from "@/app/api/me/deletion/route";
import { GET as GET_PHOTO, PUT as PUT_PHOTO } from "@/app/api/me/photo/route";
import { GET, PATCH } from "@/app/api/me/route";
import { suspendMember } from "@/server/lifecycle";
import { answer, auditOf, newMember, request, signIn, type TestMember } from "./support";

const DAY = 24 * 60 * 60 * 1000;
const askDeletion = (member: TestMember) => answer(REQUEST_DELETION(request("POST", member, { confirm: true })));
const suspension = (admin: TestMember, id: string, body: unknown) =>
  answer(SUSPENSION(request("PUT", admin, body), { params: Promise.resolve({ id }) }));

/** Admins come only from direct database access, so the test uses it too. */
async function newAdmin() {
  const admin = await newMember();
  expect(admin.id).toMatch(/^[A-Za-z0-9_-]+$/);
  const sql = `insert into public.admins (user_id) values ('${admin.id}')`;
  execFileSync("aws", ["amplifygen3", "local", "db", "query", sql], {
    stdio: "pipe",
    env: { ...process.env, CI: "true" },
  });
  return admin;
}

it("blocks access at once, ends sessions, and lets the member cancel", async () => {
  const member = await newMember();
  expect((await answer(REQUEST_DELETION(request("POST", member, {})))).status).toBe(400);
  const asked = await askDeletion(member);
  expect(asked).toMatchObject({ status: 202, body: { state: "pending_deletion" } });
  expect(Math.abs(Date.parse(asked.body.purgeAt) - Date.now() - 30 * DAY)).toBeLessThan(60_000);
  expect((await GET(request("GET", member))).status).toBe(401);

  member.cookie = await signIn(member.email);
  const blocked = { status: 403, body: { error: "account_pending_deletion", purgeAt: asked.body.purgeAt } };
  expect(await answer(GET(request("GET", member)))).toEqual(blocked);
  expect(await answer(PATCH(request("PATCH", member, { displayName: "Still here" })))).toEqual(blocked);
  expect(await answer(GET_PHOTO(request("GET", member)))).toEqual(blocked);
  expect(await answer(PUT_PHOTO(request("PUT", member, new Uint8Array(9))))).toEqual(blocked);

  // Asking again keeps the first date.
  expect((await askDeletion(member)).body.purgeAt).toBe(asked.body.purgeAt);
  member.cookie = await signIn(member.email);

  const cancelled = { status: 200, body: { state: "active", purgeAt: null } };
  expect(await answer(CANCEL(request("DELETE", member)))).toEqual(cancelled);
  expect(await answer(CANCEL(request("DELETE", member)))).toEqual(cancelled);
  expect((await GET(request("GET", member))).status).toBe(200);
  expect((await auditOf(member.id)).map(({ event }) => event)).toEqual(["deletion_requested", "deletion_cancelled"]);
});

it("lets only admins suspend, and records who did", async () => {
  const [admin, member] = await Promise.all([newAdmin(), newMember()]);
  const suspend = { suspended: true, reasonCode: "spam" };
  expect(await suspension(member, admin.id, suspend)).toEqual({ status: 403, body: { error: "forbidden" } });
  expect((await suspension(admin, admin.id, suspend)).status).toBe(400);
  expect((await suspension(admin, member.id, { suspended: true, reasonCode: "Sent <b>spam</b>" })).status).toBe(400);
  expect((await suspension(admin, "no-such-member", suspend)).status).toBe(404);

  // The deletion request stays scheduled through the suspension, and can't be cancelled during it.
  const { purgeAt } = (await askDeletion(member)).body;
  expect(await suspension(admin, member.id, suspend)).toEqual({ status: 200, body: { state: "suspended", purgeAt } });
  expect((await suspension(admin, member.id, suspend)).status).toBe(200);
  member.cookie = await signIn(member.email);
  const blocked = { status: 403, body: { error: "account_suspended" } };
  expect(await answer(GET(request("GET", member)))).toEqual(blocked);
  expect(await answer(CANCEL(request("DELETE", member)))).toEqual(blocked);
  expect(await askDeletion(member)).toEqual(blocked);

  const reinstated = await suspension(admin, member.id, { suspended: false, reasonCode: "appeal_accepted" });
  expect(reinstated.body).toEqual({ state: "pending_deletion", purgeAt });
  expect((await CANCEL(request("DELETE", member))).status).toBe(200);
  expect((await GET(request("GET", member))).status).toBe(200);
  expect((await auditOf(member.id)).slice(1, 3)).toEqual([
    { event: "suspended", source: "admin", actor_id: admin.id, reason_code: "spam", outcome: "succeeded" },
    { event: "reinstated", source: "admin", actor_id: admin.id, reason_code: "appeal_accepted", outcome: "succeeded" },
  ]);
});

it("suspends from an automated control, before the member has a profile", async () => {
  const member = await newMember();
  const account = await suspendMember(member.id, { source: "automated", actorId: null }, "signup_abuse", "test");
  expect(account).toEqual({ state: "suspended", purgeAt: null });
  expect((await GET(request("GET", member))).status).toBe(401);
  member.cookie = await signIn(member.email);
  expect((await GET(request("GET", member))).status).toBe(403);
  expect(await auditOf(member.id)).toMatchObject([{ event: "suspended", source: "automated", actor_id: null }]);
});
