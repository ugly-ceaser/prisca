"use client";

import { useEffect, useRef } from "react";
import { HAND_BONES, type Point } from "@/lib/landmarks";
import type { SignClip } from "@/lib/signs";

// The source recordings lost their original speed; about 20 frames a second looks natural.
const FRAME_MS = 50;
const PAUSE_MS = 500;

const COLOURS = {
  violet: { torso: "#5b54a8", limb: "#8f87e0", hand: "#ffc48a", outline: "#1d1a3d" },
  sunset: { torso: "#e8875a", limb: "#ffb27a", hand: "#fff3e2", outline: "#4a2346" },
};

type Props = {
  clip: SignClip;
  bodyPoints: string[];
  label: string;
  tone?: keyof typeof COLOURS;
  /** How many times to sign before resting. 0 shows a still from the middle of the sign. */
  plays?: number;
};

/** Plays an example sign as a simple drawn figure, facing the viewer. */
export function SignPlayer({ clip, bodyPoints, label, tone = "violet", plays = Infinity }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const at = (name: string) => bodyPoints.indexOf(name);
    const limbs = [
      ["leftShoulder", "leftElbow", "leftWrist"],
      ["rightShoulder", "rightElbow", "rightWrist"],
    ].map((limb) => limb.map(at));
    const torso = ["leftShoulder", "rightShoulder", "rightHip", "leftHip"].map(at);
    const colours = COLOURS[tone];
    const length = clip.frames * FRAME_MS;
    const start = performance.now();
    let request = 0;

    const draw = (now: number) => {
      const total = Math.max(0, now - start); // the first timestamp can be just before `start`
      const finished = total >= plays * (length + PAUSE_MS);
      if (!finished) request = requestAnimationFrame(draw);
      const size = Math.round(canvas.clientWidth * devicePixelRatio);
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const elapsed = total % (length + PAUSE_MS);
      const position =
        plays === 0 ? clip.frames / 2 : finished ? clip.frames - 1 : Math.min(elapsed / FRAME_MS, clip.frames - 1);
      const index = Math.floor(position);
      const next = Math.min(index + 1, clip.frames - 1);
      const mix = position - index;
      const blend = (a: Point[] | null, b: Point[] | null) =>
        a && b ? a.map((p, i) => p.map((v, j) => v + (b[i][j] - v) * mix) as Point) : a;
      // 1 unit = shoulder width; the figure spans about 3.4 units from hips to raised hands.
      const unit = size / 3.5;
      const x = (p: Point) => size / 2 + p[0] * unit;
      const y = (p: Point) => size * 0.52 - p[1] * unit;
      const line = (points: Point[], width: number, colour: string, close = false) => {
        context.beginPath();
        points.forEach((p) => context.lineTo(x(p), y(p)));
        if (close) context.closePath();
        context.lineWidth = width * unit;
        context.strokeStyle = colour;
        context.stroke();
      };

      context.clearRect(0, 0, size, size);
      context.lineCap = context.lineJoin = "round";
      const body = blend(clip.body[index], clip.body[next])!;
      line(torso.map((i) => body[i]), 0.2, colours.torso, true);
      context.fillStyle = colours.torso;
      context.fill();
      const head = body[at("nose")];
      const [left, right] = [body[at("leftShoulder")], body[at("rightShoulder")]];
      line([head, left.map((v, i) => (v + right[i]) / 2) as Point], 0.22, colours.limb);
      context.beginPath();
      context.arc(x(head), y(head), 0.36 * unit, 0, Math.PI * 2);
      context.fillStyle = colours.limb;
      context.fill();
      for (const limb of limbs) line(limb.map((i) => body[i]), 0.17, colours.limb);
      for (const hand of [
        blend(clip.leftHand[index], clip.leftHand[next]),
        blend(clip.rightHand[index], clip.rightHand[next]),
      ]) {
        if (!hand) continue;
        for (const [a, b] of HAND_BONES) line([hand[a], hand[b]], 0.065, colours.outline);
        for (const [a, b] of HAND_BONES) line([hand[a], hand[b]], 0.038, colours.hand);
      }
    };
    request = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(request);
  }, [clip, bodyPoints, tone, plays]);

  return <canvas ref={canvasRef} role="img" aria-label={`Animated figure signing "${label}"`} />;
}
