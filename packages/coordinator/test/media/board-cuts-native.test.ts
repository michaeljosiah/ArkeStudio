import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { currentTakeChecks, segmentCutOf, type Job, type ProductionBundle, type Take } from "@arke-studio/contracts";
import { createAgentMediaTools } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { boardSegmentBounds, measureBoardCuts, onStreamClock } from "../../src/takes/board-cuts.js";
import { checkTake } from "../../src/takes/checks.js";
import { recutPass } from "../../src/takes/review.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/*
 * A board made by FFmpeg as Wan made chapter 2's (issue 3410): four shots planned to cut at 4, 8
 * and 12 s, cut instead a frame-exact 1.17 s and 1 s late, then 1.75 s late, past the reach, with a
 * cut of the model's own inside the third shot. Landed, its segments are cut at the picture's own
 * frames where a cut is plainly a boundary's, and its take checks, which read cuts the same way,
 * find none inside those and say plainly where an edge was left on the plan.
 */
const signal = () => new AbortController().signal;
const runner = createNodeMediaProcessRunner({ ffmpeg: process.env["ARKE_FFMPEG"] ?? "ffmpeg", ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const available = (await runner.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 })).code === 0;
const tools = createAgentMediaTools(runner);

/** Frames at 24 a second where the picture changes: shot 13 at 124, 14 at 216, the model's own cut at 246, shot 15 at 330 of 384. */
const FRAMES = [124, 216, 246, 330, 384];
const SOURCES = [
  "testsrc2=size=640x360:rate=24:duration=16",
  "smptebars=size=640x360:rate=24:duration=16",
  "nullsrc=s=640x360:r=24:d=16,geq=lum='128+45*sin(X/41)*cos(Y/29)+35*sin(X/3)*sin(Y/4)':cb=128:cr=128",
  "rgbtestsrc=size=640x360:rate=24:duration=16",
  "nullsrc=s=640x360:r=24:d=16,geq=lum='128+60*sin((X+Y)/23)':cb=110:cr=150",
];

async function makeBoard(out: string): Promise<void> {
  const graph = FRAMES.map((end, i) => `[${i}]format=yuv420p,trim=end_frame=${end - (FRAMES[i - 1] ?? 0)},setpts=PTS-STARTPTS[p${i}]`).join(";")
    + `;${FRAMES.map((_, i) => `[p${i}]`).join("")}concat=n=${FRAMES.length}:v=1:a=0[v]`;
  const result = await runner.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...SOURCES.flatMap((source) => ["-f", "lavfi", "-i", source]),
    "-filter_complex", graph, "-map", "[v]", "-c:v", "mpeg4", "-q:v", "3", "-pix_fmt", "yuv420p", out],
  { signal: signal(), timeoutMs: 120000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
  assert.equal(result.code, 0, result.stderr);
}

function boardJob(landed: string): Job {
  return {
    id: "jb_01J8E0000000000000000000N1", idempotencyKey: "01J8E1000000000000000000N1", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", productionId: "saltlight",
    target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14", "sh_15"] },
    capability: "video", provider: "higgsfield", model: "wan-3.0",
    params: { prompt: "a board", provenance: { canonRevision: 42, sheets: {} }, shotPlan: [
      { shotId: "sh_12", number: 12, startSec: 0, endSec: 4 }, { shotId: "sh_13", number: 13, startSec: 4, endSec: 8 },
      { shotId: "sh_14", number: 14, startSec: 8, endSec: 12 }, { shotId: "sh_15", number: 15, startSec: 12, endSec: 16 },
    ] },
    estimatedMicroUsd: 0, status: "succeeded", providerJobId: "hf_n1", attempt: 1,
    landing: { dir: "productions/saltlight/incoming/board-native" }, landedFiles: [landed], error: null,
    createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:05:00Z",
  };
}

async function landedWorld() {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  const rel = "productions/saltlight/incoming/board-native/board.mp4";
  await mkdir(join(dir, "productions/saltlight/incoming/board-native"), { recursive: true });
  await makeBoard(join(dir, rel));
  return { dir, store, rel };
}

const productionOf = (store: WorldStore): ProductionBundle => store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;

test("native: a board whose cuts drift lands with its segments on the picture's own frames, and their checks agree", { skip: !available }, async () => {
  const { dir, store, rel } = await landedWorld();
  const video = (await tools.probe(join(dir, rel), signal())).streams.find((stream) => stream.kind === "video")!;
  const at = (frame: number) => onStreamClock(frame / 24, video.timeBase);

  const measured = await measureBoardCuts(tools, join(dir, rel), signal());
  assert.ok(measured);
  assert.deepEqual(measured.cuts, FRAMES.slice(0, -1).map(at), "each cut on the first frame of the shot it leads into");

  const [pass, ...segments] = await recordTakesFromJob(store, boardJob(rel), null, { boardCuts: (path, read) => measureBoardCuts(tools, path, read) });
  assert.ok(pass?.mediaHash);
  assert.deepEqual(segments.map((take) => [take.coversShots[0], take.segment!.inSec, take.segment!.outSec, segmentCutOf(take)?.in ?? null, segmentCutOf(take)?.out ?? null]), [
    ["sh_12", 0, at(124), null, "cut"],
    ["sh_13", at(124), at(216), "cut", "cut"],
    // The model's cut at frame 246 is 1.75 s from 12 and out of reach; its late cut at 330 is too.
    ["sh_14", at(216), 12, "cut", "plan"],
    ["sh_15", 12, 16, "plan", null],
  ]);

  const says = new Map<string, string>();
  for (const segment of segments) {
    assert.equal(await checkTake(store, "saltlight", segment.id, { tools, now: () => "2026-12-01T12:00:00.000Z" }, signal()), "checked");
    const production = productionOf(store);
    const item = currentTakeChecks(production, production.takes.find((take) => take.id === segment.id)!)!.items.find((check) => check.id === "cuts-inside")!;
    says.set(segment.coversShots[0]!, `${item.result}: ${item.says}`);
  }
  assert.deepEqual(Object.fromEntries(says), {
    sh_12: "pass: none",
    sh_13: "pass: none",
    sh_14: "fix: end from the plan · at 1.3 s",
    sh_15: "fix: start from the plan · at 1.8 s",
  });
});

test("native: a board cut at its plan is cut again at its picture's cuts, beside the segments it had", { skip: !available }, async () => {
  const { dir, store, rel } = await landedWorld();
  const [pass, ...planned] = await recordTakesFromJob(store, boardJob(rel), null);
  assert.deepEqual(planned.map((take) => [take.segment!.inSec, take.segment!.outSec]), [[0, 4], [4, 8], [8, 12], [12, 16]], "no picture tools at landing: the plan");
  const path = join(dir, "productions/saltlight/takes", pass!.id, pass!.media!);
  const measured = (await measureBoardCuts(tools, path, signal()))!;
  const recut = await recutPass(store, productionOf(store), { takeId: pass!.id, measured });
  const video = (await tools.probe(path, signal())).streams.find((stream) => stream.kind === "video")!;
  const at = (frame: number) => onStreamClock(frame / 24, video.timeBase);
  assert.deepEqual(recut.takes.map((take) => [take.coversShots[0], take.segment!.inSec, take.segment!.outSec]),
    [["sh_12", 0, at(124)], ["sh_13", at(124), at(216)], ["sh_14", at(216), 12]], "shot 15 stays as it was, on the plan");
  assert.deepEqual(recut.shots.map((shot) => shot.before === shot.now), [false, false, false, true]);
  const bounds = boardSegmentBounds(planned.map((take) => ({ shotId: take.coversShots[0]!, inSec: take.segment!.inSec, outSec: take.segment!.outSec })), measured);
  assert.deepEqual(recut.takes.map((take: Take) => take.segment!.inSec), bounds.slice(0, 3).map((bound) => bound.inSec), "cut the way a landing cuts");
  assert.equal(productionOf(store).takes.filter((take) => take.segment?.passTakeId === pass!.id).length, 7, "four old segments and three new");
});
