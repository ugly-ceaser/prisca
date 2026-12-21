import { expect, it } from "vitest";
import { GET } from "@/app/api/me/route";
import { answer, authCall, BACKEND, newMember, PASSWORD, request, signIn } from "./support";

const MAIL = process.env.PRISCA_LOCAL_MAIL ?? "http://localhost:8025";

it("answers sign-in alike for a wrong password and an unknown address", async () => {
  const member = await newMember();
  const wrong = await answer(authCall("sign-in/email", { email: member.email, password: "not the password" }));
  const unknown = await answer(authCall("sign-in/email", { email: "nobody-here@example.com", password: PASSWORD }));
  expect(wrong).toEqual(unknown);
  expect(wrong.status).toBe(401);
});

it("refuses a password under 10 characters", async () => {
  const input = { email: "short@example.com", password: "ninechars", name: "x" };
  expect(await answer(authCall("sign-up/email", input))).toMatchObject({
    status: 400,
    body: { code: "PASSWORD_TOO_SHORT" },
  });
});

it("ends the session on the server at sign-out", async () => {
  const member = await newMember();
  expect((await GET(request("GET", member))).status).toBe(200);
  const response = await fetch(`${BACKEND}/auth/sign-out`, {
    method: "POST",
    headers: { cookie: member.cookie, apikey: "hpk_v1.local", origin: BACKEND, "content-type": "application/json" },
    body: "{}",
  });
  expect(response.status).toBe(200);
  expect((await GET(request("GET", member))).status).toBe(401);
});

it("recovers a password: neutral answer, single-use link, old sessions ended", async () => {
  const member = await newMember();
  const ask = (email: string) =>
    answer(authCall("request-password-reset", { email, redirectTo: "http://localhost:3000/account/reset" }));
  expect(await ask(member.email)).toEqual(await ask("nobody-at-all@example.com"));

  let link = "";
  await expect
    .poll(
      async () => {
        const search = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${member.email}`)}`);
        const { messages } = (await search.json()) as { messages: { ID: string }[] };
        if (messages.length === 0) return "";
        const { Text } = (await (await fetch(`${MAIL}/api/v1/message/${messages[0].ID}`)).json()) as { Text: string };
        link = /https?:\/\/\S*reset-password\S*/.exec(Text)?.[0] ?? "";
        return link;
      },
      { timeout: 10_000 },
    )
    .not.toBe("");
  const landing = await fetch(link, { redirect: "manual" });
  const target = new URL(landing.headers.get("location")!);
  expect(target.origin + target.pathname).toBe("http://localhost:3000/account/reset");
  const token = target.searchParams.get("token");

  const reset = () => authCall("reset-password", { token, newPassword: "a brand new password" });
  expect((await reset()).status).toBe(200);
  expect((await reset()).status).toBe(400);
  expect((await GET(request("GET", member))).status).toBe(401);
  expect((await authCall("sign-in/email", { email: member.email, password: PASSWORD })).status).toBe(401);
  const cookie = await signIn(member.email, "a brand new password");
  expect((await GET(request("GET", { cookie }))).status).toBe(200);
});
