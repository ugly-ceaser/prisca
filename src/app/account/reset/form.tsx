"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AUTH_MESSAGES, confirmPasswordReset, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth-client";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Field, focusField, Message, Screen, useReady } from "../ui";

export function ResetForm() {
  const params = useSearchParams();
  const ready = useReady();
  const { refresh } = useAccount();
  // Held in this component only. The address bar is cleared so the link isn't kept in history or shared.
  const [token, setToken] = useState(() => params.get("token"));
  const [errors, setErrors] = useState<{ password?: string; confirmation?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"form" | "done" | "expired">("form");
  useEffect(() => {
    if (location.search) window.history.replaceState(null, "", location.pathname);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password"));
    const found: typeof errors = {};
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) found.password = AUTH_MESSAGES.password_rule;
    else if (password !== values.get("confirmation")) found.confirmation = "The two passwords don’t match.";
    setErrors(found);
    setProblem(null);
    const [first] = Object.keys(found);
    if (first) return focusField(form, first);

    setBusy(true);
    const result = await confirmPasswordReset(token!, password);
    form.reset();
    setBusy(false);
    if (result.problem === "password_rule") {
      setErrors({ password: AUTH_MESSAGES.password_rule });
      focusField(form, "password");
    } else if (result.problem && result.problem !== "link_expired") setProblem(AUTH_MESSAGES[result.problem]);
    else {
      setToken(null);
      setStep(result.problem ? "expired" : "done");
      // A reset ends every session, including one open in this browser.
      if (!result.problem) void refresh();
    }
  }

  if (step === "done") {
    return (
      <Screen key="done" announce title="Your password is changed" intro="Every device that was signed in is now signed out.">
        <Link className={styles.primary} href="/account/login">
          Sign in
        </Link>
      </Screen>
    );
  }
  if (!token) {
    return (
      <Screen
        key="expired"
        announce={step === "expired"}
        title={step === "expired" ? "That link no longer works" : "Open the link again"}
        intro="Reset links work once, for one hour."
      >
        <div className={styles.panel}>
          <p>
            {step === "expired"
              ? "It has expired or was already used. We can send you a new one."
              : "Open the link in your email to choose a new password. If it no longer works, ask for a new one."}
          </p>
          <Link className={styles.primary} href="/account/recover">
            Send a new link
          </Link>
        </div>
      </Screen>
    );
  }
  return (
    <Screen key="form" title="Choose a new password" intro="You’ll be signed out everywhere, then sign in with this one.">
      <form className={styles.form} method="post" noValidate onSubmit={submit}>
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={errors.password ? undefined : `At least ${PASSWORD_MIN} characters. A few words together work well.`}
          error={errors.password}
        />
        <Field
          label="New password again"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          error={errors.confirmation}
        />
        <Message problem={problem} />
        <button className={styles.primary} disabled={!ready || busy}>
          {busy ? "Saving…" : "Save new password"}
        </button>
      </form>
    </Screen>
  );
}
