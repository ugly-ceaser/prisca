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
function parse(raw: string | null): Conversation | null {
  try {
    return raw ? (JSON.parse(raw) as Conversation) : null;
  } catch {
    return null;
  }
}

export function ConversationRoom({ id }: { id: string }) {
  const params = useSearchParams();
  const isHost = params.get("host") === "1";
  const raw = useSyncExternalStore(subscribe, () => stored(id), () => null);
  const conversation = useMemo(() => parse(raw), [raw]);
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    await navigator.clipboard.writeText(`${location.origin}/conversation/${id}`);
    setCopied(true);
  }

  if (!conversation) return <section className={styles.panel}>
    <Link className={styles.brand} href="/">Prisca</Link>
    <p className={styles.eyebrow}>Invitation unavailable</p>
    <h1>This conversation link can’t be opened here.</h1>
    <p className={styles.intro}>This Sprint 1 preview keeps invitations in the host’s browser, so the link only works in that same browser until shared session storage is connected.</p>
    <Link className={styles.actionLink} href="/conversation/new">Start a conversation</Link>
  </section>;

  if (isHost) return <section className={styles.panel}>
    <Link className={styles.brand} href="/">Prisca</Link>
    <p className={styles.eyebrow}>Conversation created</p>
    <h1>You’re ready to invite someone{conversation.host ? `, ${conversation.host}` : ""}.</h1>
    <p className={styles.intro}>Send this private invitation to the person you want to talk with. They can join as a guest.</p>
    <div className={styles.invite}><code>{typeof location !== "undefined" ? `${location.origin}/conversation/${id}` : ""}</code><button onClick={copyLink}>{copied ? "Copied" : "Copy invitation"}</button></div>
    <div className={styles.participant}><span className={styles.dot} />{conversation.host || "Host"} <span>You</span></div>
    <p className={styles.notice}>This is a setup preview. Both people need the same browser storage for the invitation to load; real cross-device sessions arrive with the call service.</p>
  </section>;

  if (!joined) return <section className={styles.panel}>
    <Link className={styles.brand} href="/">Prisca</Link>
    <p className={styles.eyebrow}>You’ve been invited</p>
    <h1>Join {conversation.host || "your conversation partner"}.</h1>
    <p className={styles.intro}>No account is needed. Choose the name you’d like your conversation partner to see.</p>
    <form className={styles.form} onSubmit={event => { event.preventDefault(); setJoined(true); }}>
      <label htmlFor="guest-name">Your name</label>
      <input id="guest-name" autoComplete="name" maxLength={48} required value={name} onChange={event => setName(event.target.value)} placeholder="Your name" />
      <button type="submit">Join conversation <span aria-hidden="true">→</span></button>
    </form>
    <p className={styles.notice}>Joining confirms only your display name. Camera and microphone access will be requested when the call experience is available.</p>
  </section>;

  return <section className={styles.panel}>
    <Link className={styles.brand} href="/">Prisca</Link>
    <p className={styles.eyebrow}>You’re in</p>
    <h1>Welcome, {name}.</h1>
    <p className={styles.intro}>You’ve joined {conversation.host || "your conversation partner"}’s invitation.</p>
    <div className={styles.participant}><span className={styles.dot} />{conversation.host || "Host"}<span>Host</span></div>
    <div className={styles.participant}><span className={styles.dot} />{name}<span>You</span></div>
    <p className={styles.notice}>The conversation room is set up. Live video, audio, and translation will be added in the next sprint.</p>
  </section>;
}
