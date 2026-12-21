import { createClient } from "@aws-amplifygen3/backend-client-js";

/**
 * The only place that talks to Amplify Auth from the browser. Passwords and reset
 * tokens pass through these functions and are never kept.
 */

/** The same as `minPasswordLength` in amplify.jsonc, which has the final say. */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

function connect() {
  return createClient(process.env.AMPLIFY_BACKEND_URL!, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!, {
    // Lets our own server read the session. The default store would leave every API call signed out once deployed.
    auth: { sessionStore: "cookie" },
  }).auth;
}
let client: ReturnType<typeof connect> | undefined;

/** Browser only: call it from effects and event handlers, never while rendering. */
export const authClient = () => (client ??= connect());

export type AuthProblem =
  | "wrong_credentials"
  | "email_taken"
  | "email_invalid"
  | "password_rule"
  | "link_expired"
  | "unverified"
  | "too_many"
  | "unreachable"
  | "unknown";

export const AUTH_MESSAGES: Record<AuthProblem, string> = {
  wrong_credentials: "Email or password wasn’t accepted.",
  email_taken: "This email already has an account. Sign in instead, or reset your password.",
  email_invalid: "Enter a full email address, like name@example.com.",
  password_rule: `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`,
  link_expired: "This reset link has expired or was already used. Ask for a new one.",
  unverified: "Confirm your email address first. We’ve sent you a new link.",
  too_many: "Too many tries. Wait a minute, then try again.",
  unreachable: "We can’t reach Prisca right now. Check your connection and try again.",
  unknown: "Something went wrong on our side. Try again in a moment.",
};

type ErrorLike = { code?: string; status?: number };

export function authProblem({ code, status }: ErrorLike): AuthProblem {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "wrong_credentials";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "email_taken";
    case "INVALID_EMAIL":
      return "email_invalid";
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_TOO_LONG":
      return "password_rule";
    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED":
      return "link_expired";
    case "EMAIL_NOT_VERIFIED":
      return "unverified";
  }
  if (status === 429) return "too_many";
  if (!status || status === 503) return "unreachable";
  return "unknown";
}

type Outcome = { problem: AuthProblem | null };
const outcome = (error: ErrorLike | null): Outcome => ({ problem: error && authProblem(error) });

/** `needsConfirmation` only if the sign-in service itself insists on a verified email. */
export async function register(email: string, password: string): Promise<Outcome & { needsConfirmation: boolean }> {
  const callbackURL = `${location.origin}/account/login`;
  const { data, error } = await authClient().signUp.email({ email, password, callbackURL });
  return { ...outcome(error), needsConfirmation: !error && !data.session };
}

export async function login(email: string, password: string): Promise<Outcome> {
  const { error } = await authClient().signIn.email({ email, password });
  return outcome(error);
}

export async function logout(): Promise<Outcome> {
  const { error } = await authClient().signOut();
  return outcome(error);
}

export async function requestPasswordReset(email: string): Promise<Outcome> {
  const { error } = await authClient().requestPasswordReset({ email, redirectTo: `${location.origin}/account/reset` });
  const { problem } = outcome(error);
  // Anything else could hint at whether the address has an account.
  return { problem: problem === "unreachable" || problem === "too_many" || problem === "email_invalid" ? problem : null };
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<Outcome> {
  const { error } = await authClient().resetPassword({ token, newPassword });
  return outcome(error);
}

/** Whether this environment has Google switched on. */
export async function offersGoogle(): Promise<boolean> {
  const { data } = await authClient().getMethods();
  return data?.social.some(({ id }) => id === "google") ?? false;
}

/** Remembers, in this tab only, that someone left for Google. An expired return says nothing by itself. */
const LEFT_FOR_GOOGLE = "prisca.google";
export const leftForGoogle = () => sessionStorage.getItem(LEFT_FOR_GOOGLE) !== null;
export const forgetGoogle = () => sessionStorage.removeItem(LEFT_FOR_GOOGLE);

/** Leaves for Google. Resolves only when that couldn't start. */
export async function startGoogle(): Promise<Outcome> {
  const { data, error } = await authClient().signIn.social({
    provider: "google",
    callbackURL: `${location.origin}/account/login`,
  });
  if (error || !data.url) return { problem: error ? authProblem(error) : "unknown" };
  sessionStorage.setItem(LEFT_FOR_GOOGLE, "1");
  location.assign(data.url);
  return new Promise(() => {});
}

/** What to say when Google sends someone back with `?error=`. */
export function googleReturnMessage(error = ""): string {
  switch (error.toLowerCase()) {
    case "access_denied":
      return "Google sign-in was cancelled.";
    case "account_not_linked":
    case "unable_to_link_account":
      return "This email already has a Prisca account with a password. Sign in with the password instead.";
    default:
      return "Google sign-in didn’t finish. Try again, or use your email and password.";
  }
}
