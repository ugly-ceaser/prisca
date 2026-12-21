import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const COOKIE = "__Host-prisca_preview";
const REMEMBER_SECONDS = 30 * 24 * 60 * 60;

/**
 * Keeps a test preview private: wherever PREVIEW_PASSWORD is set, the browser asks for
 * it (any user name works), then remembers it for 30 days. Leave it unset for the public
 * site. It protects the pages and our own API. Members' data has its own checks and never
 * depends on this.
 */
export function proxy(request: NextRequest) {
  const expected = process.env.PREVIEW_PASSWORD;
  if (!expected) return;
  const remembered = isPass(request.cookies.get(COOKIE)?.value, expected);
  if (!remembered && !matches(givenPassword(request.headers.get("authorization")), expected)) {
    return new Response("This Prisca preview needs a password.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Prisca preview"', "Cache-Control": "no-store" },
    });
  }
  // Shared caches ignore cookies, so a stored page could reach someone without the password.
  const response = NextResponse.next({ headers: { "Cache-Control": "private, no-store" } });
  if (!remembered) {
    response.cookies.set(COOKIE, newPass(expected), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: REMEMBER_SECONDS,
    });
  }
  return response;
}

/** When it ends, signed with the password: it can't be extended, and a new password cancels it. */
const sign = (ends: string, password: string) => createHmac("sha256", password).update(ends).digest("hex");

function newPass(password: string) {
  const ends = String(Date.now() + REMEMBER_SECONDS * 1000);
  return `${ends}.${sign(ends, password)}`;
}

function isPass(pass: string | undefined, password: string) {
  const [, ends, signature] = /^(\d+)\.([0-9a-f]{64})$/.exec(pass ?? "") ?? [];
  return Boolean(ends) && Number(ends) > Date.now() && matches(signature, sign(ends, password));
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
