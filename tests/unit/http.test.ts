import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, readBody, requireSameOrigin, route } from "@/server/http";
import { requireActive } from "@/server/session";

afterEach(() => vi.restoreAllMocks());
const send = (headers: Record<string, string>) =>
  new Request("https://prisca.test/api/me", { method: "PATCH", headers: { host: "prisca.test", ...headers } });

describe("requireSameOrigin", () => {
  it("accepts our own pages", () => {
    expect(() => requireSameOrigin(send({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => requireSameOrigin(send({ origin: "https://prisca.test" }))).not.toThrow();
  });
  it.each<[Record<string, string>]>([
    [{}],
    [{ origin: "null" }],
    [{ origin: "https://evil.test" }],
    [{ "sec-fetch-site": "same-site" }],
    [{ "sec-fetch-site": "cross-site", origin: "https://prisca.test" }],
  ])("refuses %j", (headers) => {
    expect(() => requireSameOrigin(send(headers))).toThrow("cross_site_request");
  });
});

describe("requireActive", () => {
  const at = "2027-01-20T00:00:00Z";
  it("maps each state to its answer", () => {
    expect(() => requireActive({ lifecycle_state: "active", purge_after: null })).not.toThrow();
    for (const [state, code] of [
      ["suspended", "account_suspended"],
      ["pending_deletion", "account_pending_deletion"],
    ] as const) {
      expect(() => requireActive({ lifecycle_state: state, purge_after: at })).toThrow(
        expect.objectContaining({ status: 403, code }),
      );
    }
  });
});

describe("route", () => {
  it("answers unexpected errors without their message, in the reply and the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await route(async () => {
      throw new Error("ada@example.com token=abc");
    })(new Request("https://prisca.test"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0][0])).not.toMatch(/ada@|token=/);
  });
  it("answers expected errors and never lets a reply be cached", async () => {
    const response = await route(async () => {
      throw new ApiError(403, "forbidden");
    })(new Request("https://prisca.test"));
    expect([response.status, response.headers.get("cache-control")]).toEqual([403, "private, no-store"]);
  });
});

it("readBody stops at the limit without a content-length", async () => {
  const request = () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(60));
        controller.enqueue(new Uint8Array(60));
        controller.close();
      },
    });
    return new Request("https://prisca.test", { method: "PUT", body, duplex: "half" } as RequestInit);
  };
  expect(await readBody(request(), 100)).toBeNull();
  expect((await readBody(request(), 120))?.length).toBe(120);
});
