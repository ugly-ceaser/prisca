import type { Point } from "./landmarks";

/** The clinic signs, in the order contributors record them. Must match clinic-signs.json. */
export const SIGNS = [
  "yes", "no", "okay", "thank you", "help", "stop", "name", "how are you",
  "sick", "fever", "headache", "stomach pain", "hurt", "dizzy", "vomit", "blood",
  "emergency", "call", "nurse", "medicine", "injection", "drink", "food", "water",
  "yesterday", "now", "tomorrow", "time", "bad", "fine",
] as const;
export type SignName = (typeof SIGNS)[number];

export const isSign = (value: unknown): value is SignName =>
  (SIGNS as readonly unknown[]).includes(value);

/** Cleaned example movement. x right, y up, 1 unit = shoulder width. */
export type SignClip = {
  frames: number;
  body: Point[][];
  leftHand: (Point[] | null)[];
  rightHand: (Point[] | null)[];
};
export type SignLibrary = {
  bodyPoints: string[];
  signs: Record<SignName, SignClip>;
};

export async function loadSigns(): Promise<SignLibrary> {
  const response = await fetch("/signs/clinic-signs.json");
  if (!response.ok) throw new Error(`Signs failed to load: ${response.status}`);
  return response.json();
}
