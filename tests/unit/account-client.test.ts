import { describe, expect, it } from "vitest";
import { stateFrom, type Account, type ApiFailure } from "@/lib/account-api";
import { AUTH_MESSAGES, authProblem, googleReturnMessage } from "@/lib/auth-client";

const refused = (status: number, error: string, purgeAt: string | null = null): ApiFailure => ({
  ok: false,
  status,
  error,
  fields: [],
  purgeAt,
});

describe("what the account API's answer means", () => {
  it("tells the account states apart", () => {
    const account = { email: "ada@example.com" } as Account;
    expect(stateFrom({ ok: true, data: account })).toEqual({ status: "signed_in", account });
    expect(stateFrom(refused(401, "unauthenticated"))).toEqual({ status: "signed_out", reason: "expired" });
    expect(stateFrom(refused(403, "account_suspended"))).toEqual({ status: "suspended" });
    const purgeAt = "2027-01-20T09:00:00Z";
    expect(stateFrom(refused(403, "account_pending_deletion", purgeAt))).toEqual({ status: "pending_deletion", purgeAt });
  });

  it.each([refused(0, "unavailable"), refused(503, "unavailable"), refused(429, "x"), refused(403, "forbidden")])(
    "never treats trouble on our side as signed out (%o)",
    (failure) => expect(stateFrom(failure)).toEqual({ status: "unavailable" }),
  );
});

describe("sign-in problems", () => {
  it.each([
    [{ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }, "wrong_credentials"],
    [{ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", status: 422 }, "email_taken"],
    [{ code: "PASSWORD_TOO_SHORT", status: 400 }, "password_rule"],
    [{ code: "INVALID_TOKEN", status: 400 }, "link_expired"],
    [{ code: "EMAIL_NOT_VERIFIED", status: 403 }, "unverified"],
    [{ status: 429 }, "too_many"],
    [{ code: "DATABASE_UNAVAILABLE", status: 503 }, "unreachable"],
    [{}, "unreachable"],
    [{ code: "SOMETHING_NEW", status: 500 }, "unknown"],
  ])("%o is %s", (error, problem) => expect(authProblem(error)).toBe(problem));

  it("doesn't say whether the email or the password was wrong", () => {
    expect(AUTH_MESSAGES.wrong_credentials).toBe("Email or password wasn’t accepted.");
  });

  it("explains a refused Google sign-in without repeating what the address bar says", () => {
    expect(googleReturnMessage("account_not_linked")).toMatch(/with the password instead/);
    expect(googleReturnMessage("access_denied")).toMatch(/cancelled/);
    expect(googleReturnMessage("<b>call this number</b>")).not.toMatch(/number/);
  });
});
