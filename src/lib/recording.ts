import { BODY_POINTS, HAND_POINTS, type Frame, type Point } from "./landmarks";
import { isSign, type SignName } from "./signs";

export const CONSENT_VERSION = "2026-12-15";
export const RECORD_MS = 2500;
export const MAX_BODY_BYTES = 400_000;

export type Recording = {
  contributorId: string;
  sign: SignName;
  consentVersion: string;
  aspect: number;
  frames: Frame[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isContributorId = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function isPoints(value: unknown, count: number): value is Point[] {
  return (
    Array.isArray(value) &&
    value.length === count &&
    value.every(
      (point) =>
        Array.isArray(point) &&
        point.length === 3 &&
        point.every((n) => typeof n === "number" && Math.abs(n) < 20),
    )
  );
}

function isFrame(value: unknown): value is Frame {
  return (
    isRecord(value) &&
    typeof value.t === "number" &&
    value.t >= 0 &&
    value.t <= RECORD_MS * 2 &&
    isPoints(value.body, BODY_POINTS.length) &&
    (value.left === null || isPoints(value.left, HAND_POINTS)) &&
    (value.right === null || isPoints(value.right, HAND_POINTS))
  );
}

/** Check untrusted input and keep only the fields we store. */
export function parseRecording(value: unknown): Recording | null {
  if (!isRecord(value)) return null;
  const { contributorId, sign, consentVersion, aspect, frames } = value;
  if (!isContributorId(contributorId) || !isSign(sign) || consentVersion !== CONSENT_VERSION) return null;
  if (typeof aspect !== "number" || !(aspect > 0.3 && aspect < 3)) return null;
  if (!Array.isArray(frames) || frames.length < 10 || frames.length > 200 || !frames.every(isFrame)) return null;
  return {
    contributorId,
    sign,
    consentVersion,
    aspect,
    frames: frames.map(({ t, body, left, right }) => ({ t, body, left, right })),
  };
}

const round = (points: Point[]) =>
  points.map((point) => point.map((n) => Math.round(n * 1e4) / 1e4) as Point);

/** Round to keep uploads small on mobile data. */
export function compactFrames(frames: Frame[], start: number): Frame[] {
  return frames.map(({ t, body, left, right }) => ({
    t: Math.round(t - start),
    body: round(body),
    left: left && round(left),
    right: right && round(right),
  }));
}
