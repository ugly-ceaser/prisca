"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "../conversation.module.css";

export function ConversationStart() {
  const router = useRouter();
  const [name, setName] = useState("");
  function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = crypto.randomUUID();
    const host = name.trim().slice(0, 48);
    sessionStorage.setItem(`prisca:conversation:${id}`, JSON.stringify({ host, createdAt: Date.now() }));
    router.push(`/conversation/${id}?host=1`);
  }
  return (
    <main className={styles.content}>
      <p className={styles.title}>Start a conversation</p>
      <h1>Let&apos;s start a conversation.</h1>
      <p className={styles.intro}>Create a private link for one other person. They can join without an account.</p>
      <form onSubmit={start} className={styles.form}>
        <label htmlFor="display-name">Your name</label>
        <input id="display-name" autoComplete="name" maxLength={48} value={name} onChange={(event) => setName(event.target.value)} required />
        <button type="submit">Create the link</button>
      </form>
      <p className={styles.preview}>
        <strong>This is a preview.</strong> For now, the link only works in the tab that made it, so you can&apos;t send it to anyone yet.
      </p>
    </main>
  );
}
