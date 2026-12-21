"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AUTH_MESSAGES, requestPasswordReset } from "@/lib/auth-client";
import styles from "../account.module.css";
import { Field, focusField, looksLikeEmail, Message, Screen, useReady } from "../ui";

export function RecoverForm() {
  const ready = useReady();
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email")).trim();
    const valid = looksLikeEmail(email);
    setError(valid ? undefined : AUTH_MESSAGES.email_invalid);
    setProblem(null);
    if (!valid) return focusField(form, "email");
    setBusy(true);
    const result = await requestPasswordReset(email);
    setBusy(false);
    if (result.problem) setProblem(AUTH_MESSAGES[result.problem]);
    else setSentTo(email);
  }

  if (sentTo) {
    return (
      <Screen key="sent" announce title="Check your email" intro="The link works once, for one hour.">
        <div className={styles.panel}>
          <p>
            If <strong>{sentTo}</strong> has a Prisca account, a link to choose a new password is on its way.
          </p>
          <p>Nothing after a few minutes? Look in your spam folder, or check the address and try again.</p>
          <button type="button" className={styles.secondary} onClick={() => setSentTo(null)}>
            Try again
          </button>
        </div>
      </Screen>
    );
  }
  return (
    <Screen key="ask" title="Reset your password" intro="Tell us your email and we’ll send you a link.">
      <form className={styles.form} method="post" noValidate onSubmit={submit}>
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" error={error} />
        <Message problem={problem} />
        <button className={styles.primary} disabled={!ready || busy}>
          {busy ? "Sending…" : "Send the link"}
        </button>
      </form>
      <div className={styles.links}>
        <Link href="/account/login">Back to sign in</Link>
      </div>
    </Screen>
  );
}
