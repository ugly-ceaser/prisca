"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AUTH_MESSAGES } from "@/lib/auth-client";
import type { Account } from "@/lib/account-api";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Screen } from "../ui";
import { DeleteAccount } from "./delete-account";
import { Details } from "./details";
import { Photo } from "./photo";
import { SignOutButton } from "./sign-out";
import { Leaving, PendingDeletion, Suspended } from "./states";

/** The one screen for a signed-in account, whatever state it is in. */
export function Profile() {
  const { state, refresh } = useAccount();
  const router = useRouter();
  const signedOut = state.status === "signed_out";
  useEffect(() => {
    if (signedOut) router.replace("/account/login");
  }, [signedOut, router]);

  switch (state.status) {
    case "signed_in":
      return <SignedIn account={state.account} />;
    case "pending_deletion":
      return <PendingDeletion purgeAt={state.purgeAt} />;
    case "suspended":
      return <Suspended />;
    case "leaving":
      return <Leaving purgeAt={state.purgeAt} />;
    case "unavailable":
      return (
        <Screen key="unavailable" announce title="We can’t open your profile">
          <div className={styles.panel}>
            <p>{AUTH_MESSAGES.unreachable}</p>
            <button type="button" className={styles.primary} onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        </Screen>
      );
    default:
      return (
        <Screen key="loading" title="Your profile">
          <p role="status">{signedOut ? "Taking you to sign in…" : "Opening your profile…"}</p>
        </Screen>
      );
  }
}

function SignedIn({ account }: { account: Account }) {
  const { profile } = account;
  return (
    <Screen
      key="profile"
      title={profile.displayName ? `Hello, ${profile.displayName}` : "Your profile"}
      intro="Other members can’t see any of this."
    >
      <Photo account={account} />
      <Details account={account} />
      <section className={styles.section} aria-labelledby="account-heading">
        <h2 id="account-heading">Your account</h2>
        <dl className={styles.identity}>
          <dt>Email</dt>
          <dd>{account.email ?? "Not available"}</dd>
        </dl>
        <SignOutButton />
        <DeleteAccount />
      </section>
    </Screen>
  );
}
