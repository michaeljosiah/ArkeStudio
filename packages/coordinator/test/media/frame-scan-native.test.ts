import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { AGENT_SHEET_LIMITS } from "@arke-studio/contracts";
import { createAgentMediaTools } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { decodePng } from "../../src/references/png.js";
import { frameScanInSnapshot } from "../../src/world-chat/media-measure.js";
import { tempDir } from "../tmp.js";

/*
 * A frame scan's tiles with FFmpeg's own decoder (issue 3356): each is the frame on screen at its
 * time, the last to start at or before it. Taking a frame's length off by the average rate missed
 * in a variable-rate film, and a window opening between two frames began on the next one (codex on
 * PR 3370). These films are grey, a level a frame, so a tile says which frame it is.
 */
const signal = () => new AbortController().signal;
const runner = createNodeMediaProcessRunner({ ffmpeg: process.env["ARKE_FFMPEG"] ?? "ffmpeg", ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const available = (await runner.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 })).code === 0;
const tools = createAgentMediaTools(runner);
async function generate(args: string[]) {
  const result = await runner.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], { signal: signal(), timeoutMs: 60000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
  assert.equal(result.code, 0, result.stderr);
}
/** Each tile's middle on a page, red: the page lays tiles five to a row. */
async function levels(path: string, fromSec: number, toSec: number, stepSec: number) {
  const stream = (await tools.probe(path, signal())).streams.find(candidate => candidate.kind === "video")!;
  const { scan, pages } = await frameScanInSnapshot({} as never, tools, signal(), { path, stream, startSec: fromSec, endSec: toSec, viewStartSec: fromSec },
    { kind: "artifact", id: "ar_film" }, stepSec, { images: 24, bytes: 20_000_000 });
  const page = decodePng(pages[0]!.bytes), { tileWidth: w, tileHeight: h, columns } = AGENT_SHEET_LIMITS;
  return { times: scan.frames.map(frame => frame.atSec), levels: scan.frames.map((_, i) => {
    const x = 8 + (i % columns) * (w + 8) + w / 2, y = 8 + Math.floor(i / columns) * (h + 22 + 8) + h / 2;
    return page.pixels[(y * page.width + x) * 4]!;
  }) };
}

test("native: in a variable-rate film each tile is the frame on screen at its time, however long the frame before it held", { skip: !available }, async () => {
  const folder = await tempDir("arke-scan-native-"), film = join(folder, "vfr.mkv");
  // Frames 0, 1, 2, 8, 16 and 17 of a tenth of a second each: on screen from 0, 0.1, 0.2, 0.8, 1.6 and 1.7 s.
  await generate(["-f", "lavfi", "-i", "color=c=black:s=320x180:r=10:d=2,geq=lum='20+10*N':cb=128:cr=128",
    "-vf", "select='eq(n\\,0)+eq(n\\,1)+eq(n\\,2)+eq(n\\,8)+eq(n\\,16)+eq(n\\,17)'", "-fps_mode", "vfr", "-c:v", "ffv1", film]);
  const { times, levels: seen } = await levels(film, .05, 1.85, .25);
  assert.deepEqual(times, [.05, .3, .55, .8, 1.05, 1.3, 1.55, 1.8]);
  // 0.05 s shows frame 0; 0.3 and 0.55 frame 2 (from 0.2 s); 0.8 to 1.55 frame 8; 1.8 frame 17.
  const near = (a: number, b: number) => Math.abs(a - b) <= 2;
  assert.ok(near(seen[1]!, seen[2]!) && near(seen[3]!, seen[4]!) && near(seen[4]!, seen[5]!) && near(seen[5]!, seen[6]!), seen.join());
  assert.ok(seen[0]! < seen[1]! - 4 && seen[1]! < seen[3]! - 4 && seen[3]! < seen[7]! - 4, seen.join());
});

test("native: a window that opens between two frames starts on the frame on screen then, not the next one", { skip: !available }, async () => {
  const folder = await tempDir("arke-scan-native-"), film = join(folder, "steady.mkv");
  await generate(["-f", "lavfi", "-i", "color=c=black:s=320x180:r=30:d=3,geq=lum='16+2*N':cb=128:cr=128", "-c:v", "ffv1", film]);
  // From 2.01 s the first tile is the frame of 2 s, as a window from 2 s begins; then 2.11 s is the frame of 2.1 s.
  const between = await levels(film, 2.01, 2.3, .1), on = await levels(film, 2, 2.3, .1);
  assert.deepEqual(between.times, [2.01, 2.11, 2.21]); assert.deepEqual(on.times, [2, 2.1, 2.2]);
  assert.deepEqual(between.levels, on.levels);
  assert.ok(on.levels[0]! < on.levels[1]! && on.levels[1]! < on.levels[2]!, on.levels.join());
});
