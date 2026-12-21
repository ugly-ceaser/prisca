"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AUTH_MESSAGES, PASSWORD_MAX, PASSWORD_MIN, register, type AuthProblem } from "@/lib/auth-client";
import styles from "../account.module.css";
import { GoogleSignIn } from "../google";
import { useAccount } from "../provider";
import { Field, focusField, looksLikeEmail, Message, Screen, useLeaveWhenSignedIn, useReady } from "../ui";

type Errors = { email?: string; password?: string; confirmation?: string };

function check(email: string, password: string, confirmation: string): Errors {
  const errors: Errors = {};
  if (!looksLikeEmail(email)) errors.email = AUTH_MESSAGES.email_invalid;
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) errors.password = AUTH_MESSAGES.password_rule;
  else if (password !== confirmation) errors.confirmation = "The two passwords don’t match.";
  return errors;
}

/** The field a refusal is about, so its message appears beside it. */
const FIELD_OF: Partial<Record<AuthProblem, keyof Errors>> = {
  email_taken: "email",
  email_invalid: "email",
  password_rule: "password",
};

export function RegisterForm() {
  const { refresh } = useAccount();
  const ready = useReady();
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  useLeaveWhenSignedIn();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    const found = check(email, password, String(values.get("confirmation")));
    setErrors(found);
    setProblem(null);
    const [first] = Object.keys(found);
    if (first) return focusField(form, first);

    setBusy(true);
    const result = await register(email, password);
    if (result.problem) {
      setBusy(false);
      const field = FIELD_OF[result.problem];
      if (field) {
        setErrors({ [field]: AUTH_MESSAGES[result.problem] });
        focusField(form, field);
      } else setProblem(AUTH_MESSAGES[result.problem]);
      clearPasswords(form);
      return;
    }
    clearPasswords(form);
    if (result.needsConfirmation) return setConfirming(email);
    await refresh();
    setBusy(false);
  }

  if (confirming) {
    return (
      <Screen key="confirm" announce title="Check your email" intro="One more step before you can sign in.">
        <div className={styles.panel}>
          <p>
            Our sign-in service needs to confirm <strong>{confirming}</strong>. Open the link it has just sent you, then sign in.
          </p>
          <Link className={styles.primary} href="/account/login">
            Go to sign in
          </Link>
        </div>
      </Screen>
    );
  }
  return (
    <Screen title="Create your account" intro="Free for everyone. All you need is an email address.">
      <form className={styles.form} method="post" noValidate onSubmit={submit}>
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" error={errors.email} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={errors.password ? undefined : `At least ${PASSWORD_MIN} characters. A few words together work well.`}
          error={errors.password}
        />
        <Field
          label="Password again"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          error={errors.confirmation}
        />
        <Message problem={problem} />
        <button className={styles.primary} disabled={!ready || busy}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
      </form>
      <GoogleSignIn />
      <div className={styles.links}>
        <Link href="/account/login">I already have an account</Link>
      </div>
    </Screen>
  );
}

function clearPasswords(form: HTMLFormElement) {
  for (const name of ["password", "confirmation"]) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement) field.value = "";
  }
}
