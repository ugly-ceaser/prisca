import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * Keeps a test preview private: wherever PREVIEW_PASSWORD is set, the browser asks for
 * it (any user name works). Leave it unset for the public site. It protects the pages and
 * our own API. Members' data has its own checks and never depends on this.
 */
export function proxy(request: NextRequest) {
  const expected = process.env.PREVIEW_PASSWORD;
  if (!expected || matches(givenPassword(request.headers.get("authorization")), expected)) return;
  return new Response("This Prisca preview needs a password.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Prisca preview"', "Cache-Control": "no-store" },
  });
}

function givenPassword(header: string | null): string {
  const encoded = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? "")?.[1];
  if (!encoded) return "";
  const decoded = Buffer.from(encoded, "base64").toString();
  return decoded.slice(decoded.indexOf(":") + 1);
}

function matches(given: string, expected: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

export const config = {
  // Left out: files the pages load, the volunteers' recording page and the hourly purge, which have codes of their own.
  matcher: [
    "/((?!_next/static/|_next/image$|brand/|avatar/|signs/|mediapipe/|icon\\.svg$|record$|api/recordings$|api/internal/purge$).*)",
  ],
};
