"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { Signer as Performer } from "@/lib/signer";
import type { Look } from "@/lib/signer-looks";
import type { SignLibrary, SignName } from "@/lib/signs";
import { SignPlayer } from "./SignPlayer";
import styles from "./LiveSigns.module.css";

type Props = {
  /** Null while it loads. */
  library: SignLibrary | null;
  word: SignName;
  /** Who signs. Give the component a new key when this changes. */
  look: Look;
  /** How many times to sign before resting. 0 shows a still from the middle of the sign. */
  plays: number;
  /** Change this to sign the same word again. */
  turn: number;
};

/** A realistic person signing. Devices that can't show 3D get the drawn figure. */
export function Signer({ library, word, look, plays, turn }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [performer, setPerformer] = useState<Performer | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !library) return;
    let current: Performer | null = null;
    let cancelled = false;
    import("@/lib/signer")
      .then(({ createSigner }) => (cancelled ? null : createSigner(canvas, library.bodyPoints, look)))
      .then((made) => {
        if (cancelled) return made?.dispose();
        current = made;
        setPerformer(made);
      })
      .catch(() => !cancelled && setUnsupported(true));
    return () => {
      cancelled = true;
      current?.dispose();
    };
  }, [library, look]);

  useEffect(() => {
    if (!performer || !library) return;
    if (plays === 0) performer.hold(library.signs[word], 0.5);
    else performer.play(library.signs[word], plays);
  }, [performer, library, word, plays, turn]);

  if (unsupported && library) {
    return (
      <SignPlayer key={turn} clip={library.signs[word]} bodyPoints={library.bodyPoints} label={word} plays={plays} />
    );
  }
  return (
    <>
      {/* The same person in the same place, so there is someone to see while the 3D loads. */}
      <Image className={styles.poster} src={`/avatar/${look}/figure.webp`} alt="" width={1000} height={1000} sizes="(max-width: 56rem) 112vw, 88svh" priority data-hidden={performer !== null} />
      <canvas
        ref={canvasRef}
        className={styles.person}
        data-ready={performer !== null}
        role="img"
        aria-label={`Animated person signing "${word}"`}
      />
    </>
  );
}
