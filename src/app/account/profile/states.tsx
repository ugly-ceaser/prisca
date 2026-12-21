"use client";

import Link from "next/link";
import { useState } from "react";
import { cancelDeletion } from "@/lib/account-api";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Message, Screen } from "../ui";
import { longDate } from "./dates";
import { failureMessage } from "./failure";
import { SignOutButton } from "./sign-out";

/** Deletion was requested a moment ago, on this page. */
export function Leaving({ purgeAt }: { purgeAt: string }) {
  return (
    <Screen key="leaving" announce title="Your account is closed" intro="You’re signed out on every device.">
      <div className={styles.panel}>
        <p>
          We’ll permanently delete your account, details and photo on <strong>{longDate(purgeAt)}</strong>.
        </p>
        <p>Changed your mind? Sign in before then to keep your account.</p>
        <Link className={styles.secondary} href="/">
          Go to the home page
        </Link>
      </div>
    </Screen>
  );
}

/** Someone signed in again during the 30 days. */
export function PendingDeletion({ purgeAt }: { purgeAt: string }) {
  const { refresh } = useAccount();
  const [busy, setBusy] = useState(false);
  const [tooLate, setTooLate] = useState(() => Date.parse(purgeAt) <= Date.now());
  const [problem, setProblem] = useState<string | null>(null);

  async function keep() {
    setBusy(true);
    setProblem(null);
    const result = await cancelDeletion();
    if (!result.ok && result.status === 409) setTooLate(true);
    else if (!result.ok && result.status !== 401 && result.status !== 403) {
      setProblem(failureMessage(result, "Your account is still set to be deleted."));
    } else await refresh();
    setBusy(false);
  }

  if (tooLate) {
    return (
      <Screen key="too-late" announce title="Your account is being deleted" intro="The 30 days have passed.">
        <div className={styles.panel}>
          <p>This can’t be undone any more. You can create a new account once it’s finished.</p>
          <SignOutButton />
        </div>
      </Screen>
    );
  }
  return (
    <Screen key="pending" announce title="Do you want to stay?" intro="Your account is set to be deleted.">
      <div className={styles.panel}>
        <p>
          On <strong>{longDate(purgeAt)}</strong> we’ll permanently delete your account, details and photo. Until then, you can
          keep everything as it was.
        </p>
        <Message problem={problem} />
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={keep} disabled={busy}>
            {busy ? "Restoring your account…" : "Keep my account"}
          </button>
          <SignOutButton />
        </div>
      </div>
    </Screen>
  );
}

export function Suspended() {
  const support = process.env.SUPPORT_EMAIL;
  return (
    <Screen key="suspended" announce title="Your account is on hold" intro="You can’t use Prisca with it for now.">
      <div className={styles.panel}>
        {support ? (
          <p>
            If you think this is a mistake or want to know more, write to{" "}
            <a className={styles.inline} href={`mailto:${support}`}>
              {support}
            </a>
            .
          </p>
        ) : (
          <p>We don’t have a support address to give you yet. Please check back here.</p>
        )}
        <SignOutButton />
      </div>
    </Screen>
  );
}
