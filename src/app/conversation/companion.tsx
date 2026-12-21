"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { Signer } from "@/lib/signer";
import styles from "./conversation.module.css";

const BODY_POINTS = ["nose", "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftWrist", "rightWrist"];

/**
 * Prisca's assistant, keeping you company. Everyone gets a sharp portrait; where there is
 * room beside the form, she comes alive: she breathes, blinks and moves a little.
 */
export function Companion() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [alive, setAlive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const room = matchMedia("(min-width: 48rem) and (min-aspect-ratio: 1/1) and (prefers-reduced-motion: no-preference)");
    if (!canvas || !room.matches) return;
    let person: Signer | undefined;
    let left = false;
    import("@/lib/signer")
      .then(({ createSigner }) => (left ? undefined : createSigner(canvas, BODY_POINTS, "mustard", true)))
      .then((made) => {
        if (left) return made?.dispose();
        person = made;
        setAlive(true);
      })
      .catch(() => {}); // No 3D here: the portrait stays.
    return () => {
      left = true;
      person?.dispose();
    };
  }, []);

  return (
    <aside className={styles.companion} aria-label="Prisca's virtual assistant" data-alive={alive}>
      <Image src="/avatar/mustard/assistant.webp" alt="Prisca's virtual assistant, a smiling woman in a yellow jacket" width={1500} height={2500} sizes="(min-width: 48rem) and (min-aspect-ratio: 1/1) 44vw, 72vw" decoding="sync" priority />
      <canvas ref={canvasRef} aria-hidden="true" />
    </aside>
  );
}
