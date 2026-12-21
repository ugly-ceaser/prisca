import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as PURGE } from "@/app/api/internal/purge/route";
import { DELETE as CANCEL, POST as REQUEST_DELETION } from "@/app/api/me/deletion/route";
import { PUT as PUT_PHOTO } from "@/app/api/me/photo/route";
import { authAdmin, database } from "@/server/backend";
import { photoStore } from "@/server/photo-store";
import { answer, auditOf, hasPhotos, newMember, request, signIn } from "./support";

const purge = (secret = "test-purge-secret") =>
  answer(
    PURGE(
      new Request("http://localhost:3000/api/internal/purge", {
        method: "POST",
        headers: { "x-purge-secret": secret },
      }),
    ),
  );
const past = () => new Date(Date.now() - 60_000).toISOString();
const change = async (userId: string, values: Record<string, unknown>) => {
  const { error } = await database().from("profiles").update(values).eq("user_id", userId);
  expect(error).toBeNull();
};
const exists = async (userId: string) => {
  const { count } = await database()
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  return count === 1;
};

async function leavingMember() {
  const member = await newMember();
  const photo = await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } })
    .png()
    .toBuffer();
  expect((await PUT_PHOTO(request("PUT", member, photo))).status).toBe(200);
  expect((await REQUEST_DELETION(request("POST", member, { confirm: true }))).status).toBe(202);
  return member;
}

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const level of ["info", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line) => void logs.push(String(line)));
  }
});
afterEach(() => vi.restoreAllMocks());

it("refuses callers without the secret", async () => {
  expect((await purge("wrong")).status).toBe(401);
  expect((await purge("")).status).toBe(401);
});

it("purges the account, profile and photo once due, and not before", async () => {
  const [due, waiting] = await Promise.all([leavingMember(), leavingMember()]);
  await change(due.id, { purge_after: past() });
  due.cookie = await signIn(due.email);
  expect((await CANCEL(request("DELETE", due))).status).toBe(409);

  expect(await purge()).toMatchObject({ status: 200, body: { purged: 1, failed: 0, overdue: 0 } });
  expect([await exists(due.id), hasPhotos(due.id)]).toEqual([false, false]);
  expect((await authAdmin().getUser({ id: due.id })).data.user).toBeNull();
  expect((await auditOf(due.id)).map(({ event }) => event)).toEqual(["deletion_requested", "purged"]);
  expect([await exists(waiting.id), hasPhotos(waiting.id)]).toEqual([true, true]);
  expect((await purge()).body.purged).toBe(0);
  expect(logs.length).toBeGreaterThan(0);
  expect(logs.join("\n")).not.toMatch(new RegExp(`${due.id}|${due.email}|profile-photos`));
});

it("keeps the account when a photo can't be deleted, reports it, and finishes later", async () => {
  const member = await leavingMember();
  await change(member.id, { purge_after: past() });
  const failure = vi.spyOn(photoStore(), "deleteAll").mockRejectedValueOnce(new Error("storage down"));
  expect(await purge()).toMatchObject({ status: 500, body: { purged: 0, failed: 1, overdue: 1 } });
  expect(await exists(member.id)).toBe(true);
  // Still claimed: a retry moments later leaves it alone but keeps reporting it.
  expect(await purge()).toMatchObject({ status: 500, body: { purged: 0, failed: 0, overdue: 1 } });
  expect(failure).toHaveBeenCalledTimes(1);

  await change(member.id, { purge_claimed_at: new Date(Date.now() - 16 * 60_000).toISOString() });
  expect(await purge()).toMatchObject({ status: 200, body: { purged: 1, overdue: 0 } });
  expect((await auditOf(member.id)).map(({ event }) => event)).toEqual(["deletion_requested", "purge_failed", "purged"]);
});

it("never purges the same account twice when runs overlap", async () => {
  const members = await Promise.all([leavingMember(), leavingMember(), leavingMember()]);
  await Promise.all(members.map(({ id }) => change(id, { purge_after: past() })));
  const deleted = vi.spyOn(photoStore(), "deleteAll");
  const runs = await Promise.all([purge(), purge(), purge()]);
  expect(runs.reduce((sum, { body }) => sum + body.purged, 0)).toBe(3);
  expect(deleted).toHaveBeenCalledTimes(3);
});

it("sweeps an abandoned upload", async () => {
  const member = await newMember();
  const key = `profile-photos/${member.id}/abandoned.webp`;
  await photoStore().put(key, Buffer.from("x"));
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  await database().from("photo_deletions").insert({ object_key: key, created_at: old });
  expect((await purge()).status).toBe(200);
  expect(await photoStore().get(key)).toBeNull();
});
