import { isAbsolute } from "node:path";
import { runLocalAnalysis } from "./local-analysis.js";

// Use the two classifiers shipped with OpenCV. A close-up and a standing
// figure need different checks. The same person can trigger both.
const worker = String.raw`
import json, sys
import cv2 as cv
import numpy as np

cv.setNumThreads(1)
width, height = map(int, sys.argv[1:])
scale = 384 / max(width, height)
face = cv.CascadeClassifier(cv.data.haarcascades + "haarcascade_frontalface_default.xml")
body = cv.HOGDescriptor()
body.setSVMDetector(cv.HOGDescriptor_getDefaultPeopleDetector())
counts = []
for frame in np.frombuffer(sys.stdin.buffer.read(), dtype=np.uint8).reshape(-1, height, width):
    gray = cv.resize(frame, None, fx=scale, fy=scale, interpolation=cv.INTER_CUBIC)
    faces = face.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(36, 36))
    _, scores = body.detectMultiScale(gray, winStride=(8, 8), padding=(16, 16), scale=1.05)
    counts.append(dict(faces=len(faces), bodies=sum(float(score) >= 1.5 for score in scores)))
print(json.dumps(counts))
`;

/** Host opt-in only. The worker gets the grayscale strip in order, without
 * world paths, prompts, names, reference pictures or the rest of the clip. */
export function localPeopleCounter(env: NodeJS.ProcessEnv = process.env, run = runLocalAnalysis) {
  const python = env["ARKE_PEOPLE_PYTHON"];
  if (!python || !isAbsolute(python)) return undefined;
  return (width: number, height: number, frames: Uint8Array[], signal: AbortSignal) => {
    // OpenCV needs at least one 64 × 128 body window after scaling.
    const scale = 384 / Math.max(width, height);
    if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 128) ||
        width * scale < 64 || height * scale < 128 || frames.length < 2 || frames.length > 512 ||
        frames.some(frame => frame.length !== width * height)) throw new Error("Unsupported people check dimensions");
    return run(python, ["-B", "-c", worker, String(width), String(height)], Buffer.concat(frames), 30_000, signal);
  };
}
