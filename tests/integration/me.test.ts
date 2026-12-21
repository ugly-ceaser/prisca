import { readdirSync } from "node:fs";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { DELETE as DELETE_PHOTO, GET as GET_PHOTO, PUT as PUT_PHOTO } from "@/app/api/me/photo/route";
import { GET, PATCH } from "@/app/api/me/route";
import { database } from "@/server/backend";
import { answer, BACKEND, hasPhotos, newMember, photoFolder, request, type TestMember } from "./support";

let ada: TestMember;
let ben: TestMember;
beforeAll(async () => {
  [ada, ben] = await Promise.all([newMember(), newMember()]);
});
const jpeg = (background: string) =>
  sharp({ create: { width: 700, height: 700, channels: 3, background } })
    .jpeg()
    .toBuffer();

describe("identity", () => {
  it.each<[string, Record<string, string>]>([
    ["no session", {}],
    ["a made-up session", { cookie: "amplifygen3.session_token=forged.signature" }],
    ["a bearer token", { authorization: "Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0." }],
    ["a user id header", { "x-user-id": "someone" }],
  ])("refuses %s", async (_, headers) => {
    expect(await answer(GET(request("GET", null, undefined, headers)))).toEqual({
      status: 401,
      body: { error: "unauthenticated" },
    });
  });
  it("refuses a real session whose value was altered", async () => {
    const cookie = ada.cookie.replace(/=(.)/, (_, first) => `=${first === "a" ? "b" : "a"}`);
    expect((await GET(request("GET", { cookie }))).status).toBe(401);
  });
  it("refuses changes from another site", async () => {
    const response = PATCH(request("PATCH", ada, { displayName: "Evil" }, { "sec-fetch-site": "cross-site" }));
    expect(await answer(response)).toEqual({ status: 403, body: { error: "cross_site_request" } });
  });
});

describe("profile", () => {
  it("creates one row however many first requests race", async () => {
    const cleo = await newMember();
    const all = await Promise.all(Array.from({ length: 8 }, () => GET(request("GET", cleo))));
    expect(all.map((response) => response.status)).toEqual(Array(8).fill(200));
    const { count } = await database()
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("user_id", cleo.id);
    expect(count).toBe(1);
  });
  it("saves the member's own fields and returns nothing internal", async () => {
    const saved = await answer(PATCH(request("PATCH", ada, { displayName: " Ada ", city: "Enugu", countryCode: "ng" })));
    expect(saved.status).toBe(200);
    const { status, body } = await answer(GET(request("GET", ada)));
    expect(status).toBe(200);
    expect(body).toMatchObject({ email: ada.email, emailVerified: false });
    expect(body.profile).toMatchObject({ displayName: "Ada", city: "Enugu", countryCode: "NG", photoUrl: null });
    expect(JSON.stringify(body)).not.toMatch(new RegExp(`${ada.id}|session|token|object_key|suspend`));
  });
  it("refuses another member's id and changes nothing", async () => {
    await GET(request("GET", ben));
    const response = await answer(PATCH(request("PATCH", ada, { userId: ben.id, displayName: "Hacked" })));
    expect(response).toEqual({ status: 400, body: { error: "invalid_profile", fields: ["userId"] } });
    expect((await answer(GET(request("GET", ben)))).body.profile.displayName).toBeNull();
  });
  it("keeps every identity table out of the Data API, even for a signed-in member", async () => {
    const response = await fetch(`${BACKEND}/auth/token`, { headers: { cookie: ada.cookie, apikey: "hpk_v1.local" } });
    const { token } = (await response.json()) as { token: string };
    expect(token).toBeTruthy();
    const call = (path: string, init: RequestInit = {}) =>
      fetch(`${BACKEND}/rest/${path}`, {
        ...init,
        headers: { apikey: "hpk_v1.local", authorization: `Bearer ${token}`, "content-type": "application/json" },
      });
    for (const table of ["profiles", "admins", "account_audit_events", "photo_deletions"]) {
      expect([table, (await call(table)).status]).toEqual([table, 403]);
    }
    const body = JSON.stringify({ p_user_id: ben.id, p_source: "automated", p_actor_id: null, p_reason_code: "spam" });
    expect((await call("rpc/suspend_member", { method: "POST", body })).ok).toBe(false);
    expect((await GET(request("GET", ben))).status).toBe(200);
  });
});

describe("photo", () => {
  it("stores, serves, replaces and removes only the member's own photo", async () => {
    expect((await PUT_PHOTO(request("PUT", ada, await jpeg("red")))).status).toBe(200);
    const served = await GET_PHOTO(request("GET", ada));
    expect([served.status, served.headers.get("content-type"), served.headers.get("cache-control")]).toEqual([
      200,
      "image/webp",
      "private, no-store",
    ]);
    expect((await GET_PHOTO(request("GET", ben))).status).toBe(404);
    expect((await GET_PHOTO(request("GET"))).status).toBe(401);

    expect((await PUT_PHOTO(request("PUT", ada, await jpeg("blue")))).status).toBe(200);
    expect(readdirSync(photoFolder(ada.id))).toHaveLength(1);
    expect((await DELETE_PHOTO(request("DELETE", ada))).status).toBe(200);
    expect(readdirSync(photoFolder(ada.id))).toHaveLength(0);
    const { data } = await database().from("photo_deletions").select("object_key").like("object_key", `%${ada.id}%`);
    expect(data).toEqual([]);
  });
  it("refuses files over 5 MB and files that are not photos", async () => {
    expect((await answer(PUT_PHOTO(request("PUT", ben, new Uint8Array(5 * 1024 * 1024 + 1))))).status).toBe(413);
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(await answer(PUT_PHOTO(request("PUT", ben, svg, { "content-type": "image/png" })))).toEqual({
      status: 400,
      body: { error: "invalid_photo" },
    });
    expect(hasPhotos(ben.id)).toBe(false);
  });
});
