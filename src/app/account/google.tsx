"use client";

import { useEffect, useState } from "react";
import { AUTH_MESSAGES, offersGoogle, startGoogle } from "@/lib/auth-client";
import styles from "./account.module.css";
import { Message } from "./ui";

/** Appears only where the backend has Google switched on, so it never leads nowhere. */
export function GoogleSignIn() {
  const [offered, setOffered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void offersGoogle().then(setOffered);
    // The back button from Google can bring this page back exactly as it was left.
    const reset = () => setLeaving(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  if (!offered) return null;
  async function go() {
    setLeaving(true);
    setProblem(null);
    const result = await startGoogle();
    setLeaving(false);
    setProblem(result.problem && AUTH_MESSAGES[result.problem]);
  }
  return (
    <>
      <p className={styles.or}>or</p>
      <button type="button" className={`${styles.secondary} ${styles.google}`} onClick={go} disabled={leaving}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG needs no optimising */}
        <img src="/brand/google.svg" alt="" width={20} height={20} />
        {leaving ? "Opening Google…" : "Continue with Google"}
      </button>
      <Message problem={problem} />
    </>
  );
}
