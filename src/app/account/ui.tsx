"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import styles from "./account.module.css";
import { useAccount } from "./provider";

let glided = false;

type ScreenProps = {
  title: string;
  intro?: ReactNode;
  /** Set when this screen replaces another without a page load, so its heading is read out. */
  announce?: boolean;
  children: ReactNode;
};

export function Screen({ title, intro, announce, children }: ScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [glide] = useState(() => !glided);
  useEffect(() => {
    glided = true;
    if (!announce) return;
    heading.current?.focus();
    window.scrollTo({ top: 0 });
  }, [announce]);
  return (
    <main className={styles.main}>
      <div className={styles.sky}>
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {intro && <p>{intro}</p>}
        <Image
          className={`${styles.falcon} ${glide ? styles.glide : ""}`}
          src="/brand/falcon.webp"
          alt=""
          width={960}
          height={823}
          sizes="(max-width: 60rem) 8rem, 27vw"
          priority
        />
      </div>
      <div className={styles.ground}>{children}</div>
    </main>
  );
}

const never = () => () => {};
/** False until React runs the page. A form sent before then would bypass our code. */
export const useReady = () => useSyncExternalStore(never, () => true, () => false);

type FieldProps = Omit<ComponentProps<"input">, "id" | "children"> & {
  label: string;
  name: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  /** Choices, for a select instead of an input. */
  options?: { value: string; label: string }[];
};

export function Field({ label, optional, hint, error, options, type, ...input }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const shared = { id, "aria-describedby": described, "aria-invalid": error ? true : undefined };
  return (
    <div className={styles.field}>
      <label htmlFor={id}>
        {label}
        {optional && <span className={styles.optional}> (optional)</span>}
      </label>
      {options ? (
        <select {...(input as ComponentProps<"select">)} {...shared}>
          {options.map(({ value, label: text }) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      ) : type === "password" ? (
        <div className={styles.secret}>
          <input {...input} {...shared} type={shown ? "text" : "password"} spellCheck={false} autoCapitalize="none" />
          <button type="button" aria-label={`Show ${label.toLowerCase()}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
            {shown ? "Hide" : "Show"}
          </button>
        </div>
      ) : (
        <input {...input} {...shared} type={type} />
      )}
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Always on the page, so screen readers announce what appears in it. */
export function Message({ problem, done }: { problem?: string | null; done?: string | null }) {
  return (
    <>
      <p role="alert" className={`${styles.message} ${styles.problem}`}>
        {problem}
      </p>
      <p role="status" className={`${styles.message} ${styles.done}`}>
        {done}
      </p>
    </>
  );
}

/** Puts the cursor in the first field that needs fixing, once its message is on the page. */
export function focusField(form: HTMLFormElement, name: string) {
  requestAnimationFrame(() => {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLElement) field.focus();
  });
}

export const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Signed-in members have no use for the sign-in screens. */
export function useLeaveWhenSignedIn() {
  const { state } = useAccount();
  const router = useRouter();
  const signedIn = ["signed_in", "pending_deletion", "suspended"].includes(state.status);
  useEffect(() => {
    if (signedIn) router.replace("/account/profile");
  }, [signedIn, router]);
}
