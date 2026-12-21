import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

const visit = (authorization?: string, cookie?: string) =>
  proxy(
    new NextRequest("https://preview.example/", {
      headers: { ...(authorization && { authorization }), ...(cookie && { cookie }) },
    }),
  );
const passFrom = (response?: Response) => response?.headers.get("set-cookie")?.split(";")[0];
const basic = (text: string) => `Basic ${btoa(text)}`;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("is off unless a password is set", () => {
  vi.stubEnv("PREVIEW_PASSWORD", "");
  expect(visit()).toBeUndefined();
});

it("lets in only the right password, with any user name", () => {
  vi.stubEnv("PREVIEW_PASSWORD", "sun:set");
  expect(visit(basic("anyone:sun:set"))?.status).toBe(200);
  for (const wrong of [undefined, "", "Bearer sun:set", "Basic ???", basic("sun:set:"), basic("a:"), basic("a:sun")]) {
    expect(visit(wrong)?.status, String(wrong)).toBe(401);
  }
});

it("remembers a browser for 30 days, until the password changes", () => {
  vi.useFakeTimers();
  vi.stubEnv("PREVIEW_PASSWORD", "sunset");
  const first = visit(basic("a:sunset"));
  expect(first?.headers.get("set-cookie")).toMatch(/^__Host-.*Max-Age=2592000.*Secure.*HttpOnly.*SameSite=lax/i);
  const pass = passFrom(first)!;
  const status = (cookie: string) => visit(undefined, cookie)?.status;

  expect(status(pass)).toBe(200);
  expect(passFrom(visit(undefined, pass))).toBeUndefined();
  expect(status(pass.replace(/=\d/, "=9"))).toBe(401);
  vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000 - 1000);
  expect(status(pass)).toBe(200);
  vi.advanceTimersByTime(2000);
  expect(status(pass)).toBe(401);

  const later = passFrom(visit(basic("a:sunset")))!;
  vi.stubEnv("PREVIEW_PASSWORD", "sunrise");
  expect(status(later)).toBe(401);
});

it("never lets a shared cache keep a protected page", () => {
  vi.stubEnv("PREVIEW_PASSWORD", "sunset");
  expect(visit(basic("a:sunset"))?.headers.get("cache-control")).toBe("private, no-store");
  expect(visit()?.headers.get("cache-control")).toBe("no-store");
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
