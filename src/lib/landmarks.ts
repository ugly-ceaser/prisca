/** A point: x to the viewer's right, y down, both in units of frame height. */
export type Point = [x: number, y: number, z: number];

export type Frame = {
  /** Milliseconds since the recording started. */
  t: number;
  /** MediaPipe pose points 0-16, then both hips (see BODY_POINTS). */
  body: Point[];
  /** The signer's own left and right hands, 21 points each, or null when not seen. */
  left: Point[] | null;
  right: Point[] | null;
};

export const BODY_POINTS = [...Array(17).keys(), 23, 24];
export const HAND_POINTS = 21;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
/** A hand further than this many shoulder widths from a wrist is not attached to it. */
const MAX_WRIST_GAP = 0.6;

export const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11],
  [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function shoulderWidth(body: Point[]) {
  return distance(body[LEFT_SHOULDER], body[RIGHT_SHOULDER]);
}

/** Match each detected hand to the nearest wrist, so left and right never swap. */
export function attachHands(body: Point[], hands: Point[][]): Pick<Frame, "left" | "right"> {
  const limit = MAX_WRIST_GAP * shoulderWidth(body);
  const pairs = hands
    .flatMap((hand) => [
      { hand, side: "left" as const, gap: distance(hand[0], body[LEFT_WRIST]) },
      { hand, side: "right" as const, gap: distance(hand[0], body[RIGHT_WRIST]) },
    ])
    .filter((pair) => pair.gap < limit)
    .sort((a, b) => a.gap - b.gap);
  const result: Pick<Frame, "left" | "right"> = { left: null, right: null };
  const used = new Set<Point[]>();
  for (const { hand, side } of pairs) {
    if (result[side] || used.has(hand)) continue;
    result[side] = hand;
    used.add(hand);
  }
  return result;
}

/** Tell the signer how to fix their position, or null when they are well framed. */
export function framingHint(frame: Frame | null, aspect: number): string | null {
  if (!frame) return "Step into view so the camera can see you";
  const width = shoulderWidth(frame.body);
  const middle = (frame.body[LEFT_SHOULDER][0] + frame.body[RIGHT_SHOULDER][0]) / 2 / aspect;
  if (width > 0.45) return "Move back a little";
  if (width < 0.12) return "Come a little closer";
  if (frame.body[0][1] < 0.05) return "Tilt the phone so your whole head is visible";
  if (middle < 0.25 || middle > 0.75) return "Move to the middle of the picture";
  return null;
}

/** Say why a recording can't be used, or null when it is good. */
export function recordingProblem(frames: Frame[], durationMs: number): string | null {
  if (frames.length < (durationMs / 1000) * 8) {
    return "We lost sight of you, or this phone is running slowly. Let's try again";
  }
  const withHand = frames.filter((frame) => frame.left || frame.right).length;
  if (withHand < Math.max(8, frames.length * 0.25)) {
    return "We couldn't see your hands clearly. Try again with more light";
  }
  return null;
}
