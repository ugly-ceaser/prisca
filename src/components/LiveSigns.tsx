"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LOOKS, type Look } from "@/lib/signer-looks";
import { loadSigns, type SignLibrary, type SignName } from "@/lib/signs";
import { Signer } from "./Signer";
import styles from "./LiveSigns.module.css";

const WORDS: SignName[] = ["thank you", "help", "water", "medicine", "how are you", "yes"];
const LOOK_NAMES = Object.keys(LOOKS) as Look[];

/** Tap a word to see it signed. The sign data loads only when this comes near the screen. */
export function LiveSigns({ children }: { children?: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [library, setLibrary] = useState<SignLibrary | null>(null);
  const [look, setLook] = useState<Look>("emerald");
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState({ word: WORDS[0], plays: 2, turn: 0 });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
          setChoice((current) => ({ ...current, plays: 0 }));
        }
        loadSigns().then(setLibrary, () => setFailed(true));
      },
      { rootMargin: "200px" },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const others = LOOK_NAMES.filter((each) => each !== look);
  return (
    <div className={styles.root}>
      <div ref={rootRef} className={styles.figure}>
        <Signer key={look} library={library} look={look} word={choice.word} plays={choice.plays} turn={choice.turn} />
        {failed && <p className={styles.failed} role="alert">The signs didn&apos;t load. Refresh the page to try again.</p>}
      </div>
      <div className={styles.people} role="group" aria-label="Choose your signer">
        {LOOK_NAMES.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={each === look}
            style={{ "--place": others.indexOf(each) } as CSSProperties}
            onClick={() => setLook(each)}
          >
            <Image src={`/avatar/${each}/figure.webp`} alt={`Signer in ${LOOKS[each].name.toLowerCase()}`} width={1000} height={1000} sizes="(max-width: 56rem) 10rem, 55svh" />
          </button>
        ))}
      </div>
      <div className={styles.controls}>
        <h2>Tap a word to see it signed</h2>
        <ul className={styles.words}>
          {WORDS.map((word) => (
            <li key={word}>
              <button
                type="button"
                aria-pressed={word === choice.word}
                onClick={() => setChoice(({ turn }) => ({ word, plays: 2, turn: turn + 1 }))}
              >
                {word}
              </button>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </div>
  );
}
