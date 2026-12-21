import { expect, it } from "vitest";
it("answers 503, not 401, when the auth service is unreachable", async () => {
  process.env.AMPLIFY_BACKEND_URL = "http://localhost:9";
  process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY = "hpk_v1.local";
  const { GET } = await import("@/app/api/me/route");
  const response = await GET(new Request("http://localhost:3000/api/me", { headers: { cookie: "amplifygen3.session_token=x.y" } }));
  expect([response.status, await response.json()]).toEqual([503, { error: "unavailable" }]);
});
