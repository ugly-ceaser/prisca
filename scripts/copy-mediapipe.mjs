// Serve the hand-tracking engine from our own site instead of a third-party CDN.
import { cp, mkdir } from "node:fs/promises";

const from = new URL("../node_modules/@mediapipe/tasks-vision/wasm/", import.meta.url);
const to = new URL("../public/mediapipe/", import.meta.url);
await mkdir(to, { recursive: true });
for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  await cp(new URL(file, from), new URL(file, to));
}
