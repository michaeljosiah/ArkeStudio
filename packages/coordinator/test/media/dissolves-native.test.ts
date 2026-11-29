import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { createAgentMediaTools } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { findCuts } from "../../src/media/contact-sheet.js";
import { findDissolves, outsideDissolves, placeDissolve } from "../../src/media/dissolves.js";
import { frameMotion } from "../../src/media/measure-sync.js";
import { tempDir } from "../tmp.js";

/*
 * A dissolve made by FFmpeg, read as the take check reads a take (issue 3358): ten frames a
 * second at 256 px to find it, then every frame round it to place it.
 */
const signal = () => new AbortController().signal;
const runner = createNodeMediaProcessRunner({ ffmpeg: process.env["ARKE_FFMPEG"] ?? "ffmpeg", ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const available = (await runner.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 })).code === 0;
const tools = createAgentMediaTools(runner);

test("native: a dissolve of 0.4 s between two pictures is found at the take check's tenths and placed on its own frames, and a hard cut is not one", { skip: !available }, async () => {
  const folder = await tempDir("arke-dissolve-native-"), video = join(folder, "dissolve.mkv"), cut = join(folder, "cut.mkv");
  // FFmpeg's moving test picture, and a still one of broad shapes and fine stripes.
  const sources = ["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4,format=yuv420p",
    "-f", "lavfi", "-i", "nullsrc=s=640x360:r=30:d=4,geq=lum='128+45*sin(X/41)*cos(Y/29)+35*sin(X/3)*sin(Y/4)':cb=128:cr=128,format=yuv420p"];
  const make = async (graph: string, out: string) => {
    const result = await runner.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...sources, "-filter_complex", graph, "-c:v", "ffv1", out],
      { signal: signal(), timeoutMs: 60000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
    assert.equal(result.code, 0, result.stderr);
  };
  // The second picture comes in over 0.4 s from 2 s: its first frame laid over the first picture is at 2.033 s, and it is alone from 2.4 s.
  await make("[0][1]xfade=transition=fade:duration=0.4:offset=2", video);
  await make("[0]trim=duration=2[a];[1]trim=duration=2,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1", cut);
  for (const [path, dissolves] of [[video, 1], [cut, 0]] as const) {
    const stream = (await tools.probe(path, signal())).streams[0]!;
    const picture = await tools.grayFrames!(path, stream, 0, 4, { fps: 10, edge: 256 }, signal());
    const found = findDissolves(picture.frames, picture.width, picture.height, 10), cuts = outsideDissolves(findCuts([...frameMotion(picture.frames)], 10), found);
    assert.equal(found.length, dissolves, `${path}: ${JSON.stringify({ cuts, found })}`);
    if (!dissolves) { assert.deepEqual(cuts, [2], "the hard cut is a cut"); continue; }
    assert.deepEqual(cuts, [], "no step of the dissolve is left as a cut");
    const from = Math.max(0, found[0]!.startSec - .2), to = found[0]!.endSec + .2;
    const own = await tools.grayFrames!(path, stream, from, to, { fps: null, edge: 256, times: true }, signal());
    const placed = placeDissolve(own.frames, own.times!, own.width, own.height)!;
    assert.ok(Math.abs(from + placed.startSec - 2.033) < .035, `starts at ${from + placed.startSec}`);
    assert.ok(Math.abs(from + placed.endSec - 2.4) < .035, `ends at ${from + placed.endSec}`);
  }
});
