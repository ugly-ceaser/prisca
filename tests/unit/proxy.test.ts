import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

const visit = (authorization?: string) =>
  proxy(new NextRequest("https://preview.example/", { headers: authorization ? { authorization } : {} }));
const basic = (text: string) => `Basic ${btoa(text)}`;
afterEach(() => vi.unstubAllEnvs());

it("is off unless a password is set", () => {
  vi.stubEnv("PREVIEW_PASSWORD", "");
  expect(visit()).toBeUndefined();
});

it("lets in only the right password, with any user name", () => {
  vi.stubEnv("PREVIEW_PASSWORD", "sun:set");
  expect(visit(basic("anyone:sun:set"))).toBeUndefined();
  for (const wrong of [undefined, "", "Bearer sun:set", "Basic ???", basic("sun:set:"), basic("a:"), basic("a:sun")]) {
    expect(visit(wrong)?.status, String(wrong)).toBe(401);
  }
});

it("covers the pages and account API, but not the volunteers' recording page", () => {
  const covered = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
  for (const path of ["/", "/account/login", "/api/me", "/api/me/photo", "/conversation/new", "/recordings", "/record/x"]) {
    expect(covered(path), path).toBe(true);
  }
  for (const path of ["/record", "/api/recordings", "/api/internal/purge", "/_next/static/a.js", "/signs/clinic-signs.json"]) {
    expect(covered(path), path).toBe(false);
  }
});
