"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { LOOKS, type Look } from "@/lib/signer-looks";
import { loadSigns, type SignLibrary, type SignName } from "@/lib/signs";
import { Signer } from "./Signer";
import styles from "./LiveSigns.module.css";

const WORDS: SignName[] = ["thank you", "help", "water", "medicine", "how are you", "yes"];

/** Tap a word to see it signed. The sign data loads only when this comes near the screen. */
export function LiveSigns() {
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

  return (
    <div ref={rootRef} className={styles.root}>
      <div className={styles.figure}>
        {library && (
          <Signer
            key={look}
            library={library}
            look={look}
            word={choice.word}
            plays={choice.plays}
            turn={choice.turn}
          />
        )}
        {failed && <p role="alert">The signs didn&apos;t load. Refresh the page to try again.</p>}
      </div>
      <div className={styles.people} role="group" aria-label="Choose your signer">
        <p aria-hidden="true">Choose your signer</p>
        {(Object.keys(LOOKS) as Look[]).map((each) => (
          <button key={each} type="button" aria-pressed={each === look} onClick={() => setLook(each)}>
            <Image src={`/avatar/${each}/portrait.webp`} alt={`Signer in ${LOOKS[each].name.toLowerCase()}`} width={144} height={144} />
          </button>
        ))}
      </div>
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
    </div>
  );
}
