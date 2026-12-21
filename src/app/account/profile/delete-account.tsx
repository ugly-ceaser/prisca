"use client";

import { useRef, useState } from "react";
import { requestDeletion } from "@/lib/account-api";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Message } from "../ui";
import { longDate } from "./dates";
import { accountChanged, failureMessage } from "./failure";

export function DeleteAccount() {
  const { leave, refresh } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const [purgeDate, setPurgeDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function open() {
    const date = new Date();
    date.setDate(date.getDate() + 30);
    setPurgeDate(longDate(date));
    setProblem(null);
    dialog.current?.showModal();
  }
  async function confirm() {
    setBusy(true);
    setProblem(null);
    const result = await requestDeletion();
    setBusy(false);
    if (result.ok) return leave(result.data.purgeAt);
    if (accountChanged(result)) await refresh();
    setProblem(failureMessage(result, "Your account wasn’t deleted."));
  }

  return (
    <div className={styles.leave}>
      <p>You can delete your account. You’ll have 30 days to change your mind.</p>
      <button type="button" className={styles.link} onClick={open}>
        Delete my account
      </button>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="delete-heading" onCancel={(event) => busy && event.preventDefault()}>
        <h2 id="delete-heading">Delete your account?</h2>
        <ul>
          <li>You lose access right away and are signed out on every device.</li>
          <li>
            On <strong>{purgeDate}</strong> we permanently delete your account, details and photo.
          </li>
          <li>To cancel before then, sign in and choose to keep your account.</li>
        </ul>
        <Message problem={problem} />
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => dialog.current?.close()} disabled={busy}>
            Keep my account
          </button>
          <button type="button" className={styles.danger} onClick={confirm} disabled={busy}>
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
