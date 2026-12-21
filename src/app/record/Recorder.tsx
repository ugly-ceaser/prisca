"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { SignPlayer } from "@/components/SignPlayer";
import { framingHint, HAND_BONES, recordingProblem, type Frame } from "@/lib/landmarks";
import { compactFrames, CONSENT_VERSION, isContributorId, RECORD_MS, type Recording } from "@/lib/recording";
import { loadSigns, SIGNS, type SignLibrary, type SignName } from "@/lib/signs";
import { createTracker, type Tracker } from "@/lib/tracker";
import styles from "./record.module.css";

const REPEATS = 10;
const TOTAL = SIGNS.length * REPEATS;
const STORE = "prisca-recordings";

type Counts = Partial<Record<SignName, number>>;
type Progress = { contributorId: string; counts: Counts };
type Stage =
  | { kind: "intro"; error?: string }
  | { kind: "loading" }
  | { kind: "watch" | "record" | "save"; sign: SignName }
  | { kind: "count"; sign: SignName; left: number }
  | { kind: "retry"; sign: SignName; message: string }
  | { kind: "paused"; message?: string }
  | { kind: "done" }
  | { kind: "deleted" };

class Stopped extends Error {}

function readProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "");
    if (isContributorId(saved?.contributorId)) return { contributorId: saved.contributorId, counts: saved.counts ?? {} };
  } catch {
    // Nothing saved yet.
  }
  return { contributorId: crypto.randomUUID(), counts: {} };
}

/** Two takes of each sign per round, so stopping early still leaves an even spread. */
function nextSign(counts: Counts): SignName | undefined {
  const round = (sign: SignName) => Math.floor((counts[sign] ?? 0) / 2);
  return SIGNS.filter((sign) => (counts[sign] ?? 0) < REPEATS).sort((a, b) => round(a) - round(b))[0];
}

const countTotal = (counts: Counts) => SIGNS.reduce((sum, sign) => sum + (counts[sign] ?? 0), 0);
const accessCode = () => decodeURIComponent(location.hash.slice(1));

function cameraError(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Prisca needs your camera. Allow it in your browser settings, then try again.";
  if (name === "NotFoundError") return "We couldn't find a camera on this device.";
  if (name === "NotReadableError") return "Another app is using your camera. Close it, then try again.";
  return "We couldn't start. Check your internet connection, then try again.";
}

export function Recorder() {
  const [stage, setStage] = useState<Stage>({ kind: "intro" });
  const [agreed, setAgreed] = useState(false);
  const [library, setLibrary] = useState<SignLibrary | null>(null);
  const [total, setTotal] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<Tracker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef(0);
  const latestRef = useRef<Frame | null>(null);
  const takeRef = useRef<Frame[] | null>(null);
  const runRef = useRef(0);

  const shutDown = useCallback(() => {
    runRef.current++;
    cancelAnimationFrame(loopRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    trackerRef.current?.close();
    trackerRef.current = null;
    latestRef.current = null;
    takeRef.current = null;
  }, []);
  useEffect(() => shutDown, [shutDown]);

  function track() {
    const video = videoRef.current;
    const canvas = overlayRef.current;
    const tracker = trackerRef.current;
    if (!video || !canvas || !tracker) return;
    loopRef.current = requestAnimationFrame(track);
    if (video.readyState < 2 || video.currentTime === Number(canvas.dataset.time)) return;
    canvas.dataset.time = String(video.currentTime);
    const frame = tracker.detect(video, performance.now());
    latestRef.current = frame;
    if (frame) takeRef.current?.push(frame);
    setHint(framingHint(frame, video.videoWidth / video.videoHeight));
    drawHands(canvas, video, frame);
  }

  /** Runs the whole session: show, count down, record, check, save, next. */
  async function runSession() {
    const run = ++runRef.current;
    const wait = async (ms: number) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      if (run !== runRef.current) throw new Stopped();
    };
    const video = videoRef.current!;
    const aspect = () => video.videoWidth / video.videoHeight;
    let previous: SignName | undefined;

    try {
      for (;;) {
        const progress = readProgress();
        const sign = nextSign(progress.counts);
        if (!sign) {
          shutDown();
          return setStage({ kind: "done" });
        }
        setStage({ kind: "watch", sign });
        await wait(sign === previous ? 1200 : 3500);
        while (framingHint(latestRef.current, aspect())) await wait(200);
        for (let left = 3; left > 0; left--) {
          setStage({ kind: "count", sign, left });
          await wait(700);
        }

        const start = performance.now();
        takeRef.current = [];
        setStage({ kind: "record", sign });
        await wait(RECORD_MS);
        const frames: Frame[] = takeRef.current ?? [];
        takeRef.current = null;
        previous = sign;

        const problem = recordingProblem(frames, RECORD_MS);
        if (problem) {
          setStage({ kind: "retry", sign, message: problem });
          await wait(2500);
          continue;
        }

        setStage({ kind: "save", sign });
        const recording: Recording = {
          contributorId: progress.contributorId,
          sign,
          consentVersion: CONSENT_VERSION,
          aspect: aspect(),
          frames: compactFrames(frames, start),
        };
        const response = await fetch("/api/recordings", {
          method: "POST",
          headers: { "content-type": "application/json", "x-recording-code": accessCode() },
          body: JSON.stringify(recording),
        }).catch(() => null);
        if (response?.status === 401) {
          shutDown();
          return setStage({ kind: "intro", error: "This link isn't valid any more. Ask for a new one." });
        }
        if (response?.ok) {
          const counts = { ...progress.counts, [sign]: (progress.counts[sign] ?? 0) + 1 };
          localStorage.setItem(STORE, JSON.stringify({ ...progress, counts }));
          setTotal(countTotal(counts));
        }
        await wait(0);
        if (!response?.ok) {
          runRef.current++;
          return setStage({ kind: "paused", message: "That one didn't save. Check your internet connection, then continue." });
        }
      }
    } catch (error) {
      takeRef.current = null;
      if (!(error instanceof Stopped)) throw error;
    }
  }

  async function begin() {
    if (!accessCode()) {
      return setStage({ kind: "intro", error: "This page needs a private link. Ask the person who invited you to send it again." });
    }
    setStage({ kind: "loading" });
    const run = ++runRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      const [signs, tracker] = await Promise.all([loadSigns(), createTracker()]);
      if (run !== runRef.current) {
        tracker.close();
        stream.getTracks().forEach((item) => item.stop());
        return;
      }
      trackerRef.current = tracker;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      const progress = readProgress();
      localStorage.setItem(STORE, JSON.stringify(progress));
      setLibrary(signs);
      setTotal(countTotal(progress.counts));
      track();
      void runSession();
    } catch (error) {
      console.error(error);
      shutDown();
      setStage({ kind: "intro", error: cameraError(error) });
    }
  }

  function pause() {
    runRef.current++;
    setStage({ kind: "paused" });
  }

  async function deleteAll() {
    setConfirmDelete(false);
    const response = await fetch("/api/recordings", {
      method: "DELETE",
      headers: { "content-type": "application/json", "x-recording-code": accessCode() },
      body: JSON.stringify({ contributorId: readProgress().contributorId }),
    }).catch(() => null);
    if (!response?.ok) {
      return setStage({ kind: "paused", message: "We couldn't delete your recordings. Check your connection, then try again." });
    }
    localStorage.removeItem(STORE);
    shutDown();
    setTotal(0);
    setStage({ kind: "deleted" });
  }

  const deleteControls = confirmDelete ? (
    <div className={styles.confirm} role="alertdialog" aria-label="Delete your recordings">
      <p>Delete everything you recorded on this device? This can&apos;t be undone.</p>
      <button className={styles.danger} onClick={deleteAll}>Delete all</button>
      <button className={styles.quiet} onClick={() => setConfirmDelete(false)}>Keep them</button>
    </div>
  ) : (
    <button className={styles.quiet} onClick={() => setConfirmDelete(true)}>Delete my recordings</button>
  );

  const showCamera = !["intro", "done", "deleted"].includes(stage.kind);
  const sign = "sign" in stage ? stage.sign : null;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Logo />
        {showCamera && stage.kind !== "loading" && (
          <>
            <progress value={total} max={TOTAL} aria-label="Recordings saved" />
            <span>{total} of {TOTAL}</span>
          </>
        )}
      </header>

      {stage.kind === "intro" && (
        <section className={styles.card}>
          <h1>Help Prisca learn to sign</h1>
          <p>You&apos;ll copy {SIGNS.length} short signs, {REPEATS} times each. It takes about 40 minutes, and you can stop and come back whenever you like.</p>
          <ol className={styles.steps}>
            <li>Prop your phone up at chest height, in good light.</li>
            <li>Step back until your head, arms and waist are in view.</li>
            <li>Watch the sign, then copy it when the screen turns orange. Use whichever hand feels natural.</li>
          </ol>
          <h2>What we save</h2>
          <p>Only the movement of your body and hands, as points. Your video never leaves this device, and we don&apos;t record sound or ask for your name. We use the movement to teach and test Prisca, and you can delete yours from this page at any time.</p>
          <label className={styles.agree}>
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>I&apos;m 18 or older and I agree to this use of my movement.</span>
          </label>
          {stage.error && <p className={styles.error} role="alert">{stage.error}</p>}
          <button className={styles.primary} disabled={!agreed} onClick={begin}>Start camera</button>
        </section>
      )}

      {showCamera && (
        <section className={styles.stage} data-stage={stage.kind}>
          <div className={styles.camera}>
            <video ref={videoRef} playsInline muted />
            <canvas ref={overlayRef} />
            {stage.kind === "loading" && <p className={styles.cover}>Getting the camera ready. The first time can take a minute.</p>}
            {stage.kind === "count" && <p className={styles.number}>{stage.left}</p>}
            {stage.kind === "record" && <p className={styles.badge}>Sign now</p>}
            {hint && (stage.kind === "watch" || stage.kind === "paused") && <p className={styles.hint}>{hint}</p>}
          </div>
          {sign && library && (
            <div className={styles.example}>
              <SignPlayer clip={library.signs[sign]} bodyPoints={library.bodyPoints} label={sign} />
              <h2>{sign}</h2>
            </div>
          )}
          <p className={styles.status} role="status">
            {stage.kind === "watch" && "Watch the sign"}
            {stage.kind === "count" && "Get ready"}
            {stage.kind === "record" && "Copy the sign"}
            {stage.kind === "save" && "Saving"}
            {stage.kind === "retry" && stage.message}
            {stage.kind === "paused" && (stage.message ?? "Paused. Your progress is saved on this device.")}
          </p>
          {stage.kind === "paused" ? (
            <div className={styles.actions}>
              <button className={styles.primary} onClick={() => void runSession()}>Continue</button>
              {deleteControls}
            </div>
          ) : (
            stage.kind !== "loading" && <button className={styles.secondary} onClick={pause}>Pause</button>
          )}
        </section>
      )}

      {stage.kind === "done" && (
        <section className={styles.card}>
          <h1>That&apos;s everything. Thank you!</h1>
          <p>All {TOTAL} recordings are saved. You can close this page.</p>
          {deleteControls}
        </section>
      )}
      {stage.kind === "deleted" && (
        <section className={styles.card}>
          <h1>Your recordings are deleted</h1>
          <p>Nothing you recorded on this device is kept. You can close this page.</p>
        </section>
      )}
    </main>
  );
}

/** Outline the hands we can see, so signers know the camera is following them. */
function drawHands(canvas: HTMLCanvasElement, video: HTMLVideoElement, frame: Frame | null) {
  if (canvas.width !== video.videoWidth) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.lineWidth = canvas.height / 130;
  context.lineCap = "round";
  context.strokeStyle = "#ffc48a";
  for (const hand of [frame?.left, frame?.right]) {
    if (!hand) continue;
    context.beginPath();
    for (const [a, b] of HAND_BONES) {
      context.moveTo(hand[a][0] * canvas.height, hand[a][1] * canvas.height);
      context.lineTo(hand[b][0] * canvas.height, hand[b][1] * canvas.height);
    }
    context.stroke();
  }
}
