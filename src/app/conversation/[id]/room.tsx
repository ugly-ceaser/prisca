"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import styles from "../conversation.module.css";

type Conversation = { host: string; createdAt: number };

/** This tab's copy never changes while the page is open, so there is nothing to listen for. */
const subscribe = () => () => {};

function stored(id: string): string | null {
  try {
    return sessionStorage.getItem(`prisca:conversation:${id}`);
  } catch {
    return null; // The browser blocks storage.
  }
}

/** Invalid local state is handled as an unavailable invitation. */
function parse(raw: string | null | undefined): Conversation | null {
  try {
    return raw ? (JSON.parse(raw) as Conversation) : null;
  } catch {
    return null;
  }
}

export function ConversationRoom({ id }: { id: string }) {
  const params = useSearchParams();
  const isHost = params.get("host") === "1";
  const raw = useSyncExternalStore(subscribe, () => stored(id), () => undefined);
  const conversation = useMemo(() => parse(raw), [raw]);
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    await navigator.clipboard.writeText(`${location.origin}/conversation/${id}`);
    setCopied(true);
  }

  if (raw === undefined) return <main className={styles.content} aria-busy="true" />; // Only the browser knows.

  if (!conversation) {
    return (
      <main className={styles.content}>
        <h1>This link doesn&apos;t open here yet</h1>
        <p className={styles.intro}>Prisca is still a preview. For now, a link only works in the browser tab that made it.</p>
        <Link className={styles.actionLink} href="/conversation/new">Start a conversation</Link>
      </main>
    );
  }

  const host = conversation.host || "Your conversation partner";

  if (isHost) {
    return (
      <main className={styles.content}>
        <h1>Your link is ready{conversation.host && `, ${conversation.host}`}</h1>
        <p className={styles.intro}>This is what you&apos;ll send to the person you want to talk with. They&apos;ll join as a guest.</p>
        <div className={styles.invite}>
          <code>{`${location.origin}/conversation/${id}`}</code>
          <button type="button" onClick={copyLink}>Copy the link</button>
          <p role="status">{copied && "Copied."}</p>
        </div>
        <p className={styles.preview}>
          <strong>This is a preview.</strong> The link only works in this tab, so it won&apos;t open for anyone else yet. You can{" "}
          <Link href={`/conversation/${id}`}>see what your guest will see</Link>.
        </p>
      </main>
    );
  }

  if (!joined) {
    return (
      <main className={styles.content}>
        <h1>{host} would like to talk with you</h1>
        <p className={styles.intro}>Choose the name they&apos;ll see. You don&apos;t need an account.</p>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            setJoined(true);
          }}
        >
          <label htmlFor="guest-name">Your name</label>
          <input id="guest-name" autoComplete="name" maxLength={48} required value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit">Join conversation</button>
        </form>
        <p className={styles.preview}>
          <strong>This is a preview.</strong> There&apos;s no video or sound yet, so Prisca won&apos;t use your camera or microphone.
        </p>
      </main>
    );
  }

  return (
    <main className={styles.content}>
      <h1>Welcome, {name}</h1>
      <p className={styles.intro}>You&apos;ve joined the conversation.</p>
      <ul className={styles.people}>
        <li>{host} <span>Host</span></li>
        <li>{name} <span>You</span></li>
      </ul>
      <p className={styles.preview}>
        <strong>This is a preview.</strong> The room where you&apos;ll talk isn&apos;t built yet.
      </p>
    </main>
  );
}
