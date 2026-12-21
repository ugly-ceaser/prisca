"use client";

import { useState } from "react";
import { AUTH_MESSAGES } from "@/lib/auth-client";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Message } from "../ui";

export function SignOutButton() {
  const { signOut } = useAccount();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function leave() {
    setBusy(true);
    const failed = await signOut();
    setBusy(false);
    setProblem(failed && `You’re still signed in. ${AUTH_MESSAGES[failed]}`);
  }
  return (
    <>
      <button type="button" className={styles.secondary} onClick={leave} disabled={busy}>
        {busy ? "Signing out…" : "Sign out"}
      </button>
      <Message problem={problem} />
    </>
  );
}
