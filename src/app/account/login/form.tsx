"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AUTH_MESSAGES, forgetGoogle, googleReturnMessage, login } from "@/lib/auth-client";
import styles from "../account.module.css";
import { GoogleSignIn } from "../google";
import { useAccount } from "../provider";
import { Field, focusField, looksLikeEmail, Message, Screen, useLeaveWhenSignedIn, useReady } from "../ui";

const REASONS = { expired: "You’ve been signed out. Sign in again to carry on.", left: "You’re signed out.", google_unfinished: null };

export function LoginForm() {
  const { state, refresh } = useAccount();
  const ready = useReady();
  const returned = useSearchParams().get("error");
  const [problem, setProblem] = useState(() => (returned ? googleReturnMessage(returned) : null));
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const reason = state.status === "signed_out" ? state.reason : undefined;
  const unfinished = reason === "google_unfinished";
  useLeaveWhenSignedIn();
  useEffect(() => {
    // Shown once: reloading the page shouldn't bring the old message back.
    if (returned) window.history.replaceState(null, "", location.pathname);
    // Said once, whichever way we learned of it.
    if (returned || unfinished) forgetGoogle();
  }, [returned, unfinished]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    const found: typeof errors = {};
    if (!looksLikeEmail(email)) found.email = AUTH_MESSAGES.email_invalid;
    if (!password) found.password = "Enter your password.";
    setErrors(found);
    setProblem(null);
    const [first] = Object.keys(found);
    if (first) return focusField(form, first);

    setBusy(true);
    const result = await login(email, password);
    const field = form.elements.namedItem("password");
    if (field instanceof HTMLInputElement) field.value = "";
    if (result.problem) {
      setProblem(AUTH_MESSAGES[result.problem]);
      focusField(form, "password");
    } else await refresh();
    setBusy(false);
  }

  const shown = problem ?? (unfinished && !busy ? googleReturnMessage() : null);
  return (
    <Screen title="Welcome back" intro={state.status === "unavailable" ? AUTH_MESSAGES.unreachable : "Sign in to your Prisca account."}>
      <form className={styles.form} method="post" noValidate onSubmit={submit}>
        <Message done={reason && !problem && !busy ? REASONS[reason] : null} />
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" error={errors.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" error={errors.password} />
        <Message problem={shown} />
        <button className={styles.primary} disabled={!ready || busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <GoogleSignIn />
      <div className={styles.links}>
        <Link href="/account/recover">I forgot my password</Link>
        <Link href="/account/register">Create an account</Link>
      </div>
    </Screen>
  );
}
