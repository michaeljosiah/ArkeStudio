// Run each mode in a fresh process to measure the raster host's high-water memory mark.
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { defaultEffectClip } from "../packages/contracts/src/editor-effects.ts";
import { createNodeEffectRasterHost } from "../packages/coordinator/src/media/node-effect-renderer.ts";
import { createNodeMediaProcessRunner } from "../packages/coordinator/src/media/node-media-process.ts";

const mode = process.argv[2];
if (mode !== "full" && mode !== "active") throw new Error("Choose full or active");
const dir = await mkdtemp(join(tmpdir(), "arke-sparse-alpha-"));
try {
  const ffmpeg = process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe = process.env.ARKE_FFPROBE ?? "ffprobe";
  const workerPath = join(dir, "worker.cjs"), output = join(dir, "alpha.mkv");
  await build({ entryPoints: [resolve("packages/coordinator/src/media/effect-raster-worker.ts")], outfile: workerPath,
    bundle: true, platform: "node", format: "cjs", target: "node22" });
  const host = createNodeEffectRasterHost({ ffmpeg, workerPath, mediaProcess: createNodeMediaProcessRunner({ ffmpeg, ffprobe }) });
  const effect = defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", seed: 42, startFrame: 7200, durationFrames: 48 });
  const startFrame = mode === "full" ? 0 : effect.startFrame, frames = mode === "full" ? 14400 : effect.durationFrames;
  const start = performance.now();
  await host.renderAlpha({ effects: [effect], width: 64, height: 64, frameRate: 24, startFrame, frameCount: frames, output, signal: new AbortController().signal });
  console.log(JSON.stringify({ mode, width: 64, height: 64, frames, wallMs: Math.round(performance.now() - start),
    alphaBytes: (await stat(output)).size, hostPeakRssKiB: process.resourceUsage().maxRSS }));
} finally { await rm(dir, { recursive: true, force: true }); }
