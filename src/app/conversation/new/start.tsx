"use client";

import Link from "next/link";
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
  return <section className={styles.panel}>
    <Link className={styles.brand} href="/">Prisca</Link>
    <p className={styles.eyebrow}>A conversation starts with two people</p>
    <h1>Make space to understand each other.</h1>
    <p className={styles.intro}>Create a private invitation to share with one other person. They can join without making an account.</p>
    <form onSubmit={start} className={styles.form}>
      <label htmlFor="display-name">Your name</label>
      <input id="display-name" autoComplete="name" maxLength={48} value={name} onChange={event => setName(event.target.value)} placeholder="How should we introduce you?" required />
      <button type="submit">Create conversation <span aria-hidden="true">→</span></button>
    </form>
    <p className={styles.notice}>Sprint 1 preview: this link is stored in this browser only. Sign-in and shared live sessions are not connected yet.</p>
  </section>;
}
