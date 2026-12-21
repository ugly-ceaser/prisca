import type { HandLandmarker, NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import { attachHands, BODY_POINTS, type Frame, type Point } from "./landmarks";

const MODELS = "https://storage.googleapis.com/mediapipe-models";
const HAND_MODEL = `${MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;
const POSE_MODEL = `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`;

export type Tracker = {
  /** Find the signer in the current video frame. All processing stays on the device. */
  detect(video: HTMLVideoElement, now: number): Frame | null;
  close(): void;
};

export async function createTracker(): Promise<Tracker> {
  const { FilesetResolver, HandLandmarker, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks("/mediapipe");
  const load = async (delegate: "GPU" | "CPU"): Promise<[HandLandmarker, PoseLandmarker]> => {
    const hands = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate },
      runningMode: "VIDEO",
      numHands: 2,
    });
    try {
      const pose = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: POSE_MODEL, delegate },
        runningMode: "VIDEO",
        numPoses: 1,
      });
      return [hands, pose];
    } catch (error) {
      hands.close();
      throw error;
    }
  };
  const [hands, pose] = await load("GPU").catch(() => load("CPU"));

  return {
    detect(video, now) {
      // Use frame height as the unit for x, y and z, so shapes are never stretched.
      const aspect = video.videoWidth / video.videoHeight;
      const toPoint = (p: NormalizedLandmark): Point => [p.x * aspect, p.y, p.z * aspect];
      const person = pose.detectForVideo(video, now).landmarks[0];
      const found = hands.detectForVideo(video, now).landmarks;
      if (!person) return null;
      const all = person.map(toPoint);
      return {
        t: now,
        body: BODY_POINTS.map((index) => all[index]),
        ...attachHands(all, found.map((hand) => hand.map(toPoint))),
      };
    },
    close() {
      hands.close();
      pose.close();
    },
  };
}
