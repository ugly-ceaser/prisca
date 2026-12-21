"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { removePhoto, uploadPhoto, type Account } from "@/lib/account-api";
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from "@/lib/profile";
import styles from "../account.module.css";
import { useAccount } from "../provider";
import { Message } from "../ui";
import { accountChanged, failureMessage } from "./failure";

const WRONG_TYPE = "Choose a JPEG, PNG or WebP photo that isn’t animated.";
const TOO_LARGE = "That photo is over 5 MB. Choose a smaller one.";

export function Photo({ account }: { account: Account }) {
  const { confirm, refresh } = useAccount();
  const { photoUrl, displayName } = account.profile;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run(kind: "upload" | "remove", file?: File) {
    setBusy(kind);
    setProblem(null);
    setDone(null);
    const result = file ? await uploadPhoto(file) : await removePhoto();
    setBusy(null);
    if (result.ok) {
      confirm({ ...account, profile: { ...account.profile, photoUrl: result.data.photoUrl } });
      setDone(file ? "Photo saved." : "Photo removed.");
      if (!file) input.current?.focus();
      return;
    }
    if (accountChanged(result)) await refresh();
    if (result.error === "photo_too_large") setProblem(TOO_LARGE);
    else if (result.error === "invalid_photo") setProblem(`We couldn’t open that photo. ${WRONG_TYPE}`);
    else setProblem(failureMessage(result, "Your photo wasn’t changed."));
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so choosing the same file again still counts
    if (!file) return;
    setDone(null);
    if (!PHOTO_TYPES.includes(file.type)) return setProblem(WRONG_TYPE);
    if (file.size > PHOTO_MAX_BYTES) return setProblem(TOO_LARGE);
    void run("upload", file);
  }

  const letter = [...(displayName ?? account.email ?? "")][0]?.toUpperCase();
  return (
    <section aria-label="Photo" className={styles.photo}>
      <div className={styles.portrait}>
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- private, so it must not pass through the image cache
          <img src={photoUrl} alt="Your photo" />
        ) : (
          <span aria-hidden="true">{letter}</span>
        )}
      </div>
      <div className={styles.photoControls}>
        <div className={styles.actions}>
          <input
            ref={input}
            id="photo"
            className={styles.file}
            type="file"
            accept={PHOTO_TYPES.join(",")}
            aria-describedby="photo-hint"
            onChange={choose}
            disabled={busy !== null}
          />
          <label htmlFor="photo" className={styles.secondary}>
            {busy === "upload" ? "Uploading…" : photoUrl ? "Change photo" : "Add a photo"}
          </label>
          {photoUrl && (
            <button type="button" className={styles.secondary} onClick={() => void run("remove")} disabled={busy !== null}>
              {busy === "remove" ? "Removing…" : "Remove photo"}
            </button>
          )}
        </div>
        <p id="photo-hint" className={styles.hint}>
          JPEG, PNG or WebP, up to 5 MB.
        </p>
        <Message problem={problem} done={done} />
      </div>
    </section>
  );
}
