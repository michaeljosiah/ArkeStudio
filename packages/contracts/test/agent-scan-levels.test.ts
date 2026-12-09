import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentExportReviewSchema, AgentFrameScanSchema, CutContactSheetArgsSchema, PeopleSheetArgsSchema, ReviewExportArgsSchema } from "../src/agent-measure.js";
import { AgentMediaObservationSchema } from "../src/agent-media.js";
import { cutRangeFingerprint, cutRangeOfFingerprint } from "../src/cut-range.js";
import { WorldChatCheckReceiptSchema } from "../src/world-chat.js";

/*
 * Frame scans (issue 3356) and a review's levels (issue 3357). A scan is a contact sheet asked for
 * a step; its receipt says which frame is on which page and in which shot, so a time on a tile can
 * be held to the shot table. A review's sound says what was measured apart and what could not be.
 */
const hash = `sha256:${"a".repeat(64)}`;
const source = { kind: "artifact", id: "ar-film" } as const;
const image = (id: string) => ({ id, label: id, sourceHash: hash, renditionHash: `sha256:${"b".repeat(64)}`, width: 1488, height: 400, posterOnly: true });

const scan = {
  streamIndex: 0, startSec: 2, endSec: 8, stepSec: 1.5, shotsFrom: "picture", productionId: null,
  shots: [{ number: 1, startSec: 2, endSec: 3.2, label: null, clipId: null }, { number: 2, startSec: 3.2, endSec: 8, label: null, clipId: null }],
  frames: [{ number: 1, atSec: 2, shot: 1 }, { number: 2, atSec: 3.5, shot: 2 }, { number: 3, atSec: 5, shot: 2 }, { number: 4, atSec: 6.5, shot: 2 }],
  pages: [{ image: image("scan-1"), firstFrame: 1, lastFrame: 4 }],
};

test("a scan is asked for with a step of a tenth of a second to a minute, and never with the cuts", () => {
  assert.ok(CutContactSheetArgsSchema.safeParse({ source, stepSec: 1.5 }).success);
  assert.ok(CutContactSheetArgsSchema.safeParse({ source, stepSec: .25, window: { startSec: 270, endSec: 280 } }).success);
  for (const stepSec of [0, .05, 61]) assert.equal(CutContactSheetArgsSchema.safeParse({ source, stepSec }).success, false, String(stepSec));
  assert.equal(CutContactSheetArgsSchema.safeParse({ source, stepSec: 1, seams: true }).success, false);
  assert.ok(CutContactSheetArgsSchema.safeParse({ source, stepSec: 1, seams: false }).success);
});

test("the joins are asked of a page of cuts, and a people sheet of one scene and one sheet (issue 3451)", () => {
  assert.ok(CutContactSheetArgsSchema.safeParse({ source, seams: true, joins: true }).success);
  assert.equal(CutContactSheetArgsSchema.safeParse({ source, joins: true }).success, false, "joins are cuts: asked with seams");
  assert.equal(CutContactSheetArgsSchema.safeParse({ source, joins: true, stepSec: 1 }).success, false);
  assert.ok(CutContactSheetArgsSchema.safeParse({ source, seams: true, joins: false }).success);
  const sheet = { productionId: "saltlight", sceneId: "sc_06", sheetId: "maren-kest" };
  assert.ok(PeopleSheetArgsSchema.safeParse(sheet).success);
  assert.ok(PeopleSheetArgsSchema.safeParse({ ...sheet, page: 2 }).success);
  for (const broken of [{ ...sheet, page: 0 }, { ...sheet, sceneId: "06" }, { productionId: "saltlight", sceneId: "sc_06" }, { ...sheet, takeId: "tk_x" }]) {
    assert.equal(PeopleSheetArgsSchema.safeParse(broken).success, false, JSON.stringify(broken));
  }
  // A chapter's export names its frames in its fingerprint, which is how a join of the cut is found in it.
  const range = { startFrame: 6123, endFrame: 17900 };
  assert.deepEqual(cutRangeOfFingerprint(cutRangeFingerprint("production-export-v1:abc", range)), { productionFingerprint: "production-export-v1:abc", range });
  assert.equal(cutRangeOfFingerprint("production-export-v1:abc"), null);
  assert.equal(cutRangeOfFingerprint(undefined), null);
});

test("a scan's frames are a step apart from its window's start, each inside the shot it names, laid out once on its pages", () => {
  assert.ok(AgentFrameScanSchema.safeParse(scan).success);
  // A hole between two clips is no shot: a frame there names none.
  assert.ok(AgentFrameScanSchema.safeParse({ ...scan, frames: scan.frames.map((frame, i) => (i === 3 ? { ...frame, shot: null } : frame)) }).success);
  for (const broken of [
    { ...scan, frames: scan.frames.map((frame, i) => (i === 2 ? { ...frame, atSec: 5.2 } : frame)) },
    { ...scan, frames: scan.frames.map((frame, i) => (i === 1 ? { ...frame, shot: 1 } : frame)) },
    { ...scan, frames: [...scan.frames, { number: 5, atSec: 8, shot: 2 }], pages: [{ ...scan.pages[0]!, lastFrame: 5 }] },
    { ...scan, pages: [{ ...scan.pages[0]!, lastFrame: 3 }] },
    { ...scan, shotsFrom: "timeline" },
  ]) assert.equal(AgentFrameScanSchema.safeParse(broken).success, false);
});

test("a scan is the contact sheet's tool with its own evidence, and lies inside its source", () => {
  const media = { profile: "arke-media-evidence-v1", decoderVersion: "ffmpeg version fixture", probeVersion: "ffprobe version fixture", source, sourceHash: hash, byteLength: 3,
    sourceStartSec: 0, sourceEndSec: 20, inventory: { durationSec: 20, streams: [{ index: 0, kind: "video", codec: "h264", width: 1920, height: 1080, durationSec: 20, startTimeSec: 0 }] },
    coverage: "frame-scan", scan, limitations: ["Still frames"] };
  assert.ok(AgentMediaObservationSchema.safeParse(media).success);
  assert.equal(AgentMediaObservationSchema.safeParse({ ...media, coverage: "contact-sheet" }).success, false);
  assert.equal(AgentMediaObservationSchema.safeParse({ ...media, sourceEndSec: 7 }).success, false);
  const receipt = { id: "check_01J8F0000000000000000000C1", runId: "run_01J8F0000000000000000000C1", tool: "cut-contact-sheet", status: "complete", consulted: [], media, at: "2026-11-29T00:00:00Z" };
  assert.ok(WorldChatCheckReceiptSchema.safeParse(receipt).success);
  assert.equal(WorldChatCheckReceiptSchema.safeParse({ ...receipt, tool: "review-export" }).success, false);
});

const review = {
  startSec: 0, endSec: 8, shotsFrom: "picture", productionId: null,
  length: { durationSec: 8, expectedSec: null, differenceSec: null },
  format: { videoStreamIndex: 0, width: 1920, height: 1080, frameRate: 30, videoCodec: "h264", audioStreamIndex: 1, sampleRate: 48000, channels: 2, audioCodec: "aac" },
  loudness: null,
  shots: [{ number: 1, startSec: 0, endSec: 3.2, label: null, clipId: null, repeatedFrames: null, repeatPeriod: null, motionFps: null, jumpedSteps: null, jumpPeriod: null, sync: null },
    { number: 2, startSec: 3.2, endSec: 8, label: null, clipId: null, repeatedFrames: null, repeatPeriod: null, motionFps: null, jumpedSteps: null, jumpPeriod: null, sync: null }],
  findings: [],
};

test("a review's sound measures kinds apart only from a known cut, at joins inside its window, a step apart", () => {
  const mix = { from: "mix", unread: [], joins: [{ shot: 2, atSec: 3.2, before: { mix: -30.7 }, after: { mix: -20 } }],
    levels: { stepSec: 4, rows: [{ atSec: 0, mix: -25.1 }, { atSec: 4, mix: null }] } };
  assert.ok(AgentExportReviewSchema.safeParse({ ...review, sound: mix }).success);
  const cut = { from: "cut", unread: ["music"], joins: [{ shot: 2, atSec: 3.2, before: { mix: -30.7, ambience: -41.2, dialogue: null }, after: { mix: -20, ambience: null, dialogue: -22.5 } }] };
  assert.ok(AgentExportReviewSchema.safeParse({ ...review, sound: cut }).success);
  for (const broken of [
    { ...mix, joins: [{ ...mix.joins[0]!, after: { mix: -20, ambience: -40 } }] },
    { ...mix, unread: ["ambience"] },
    { ...mix, joins: [{ ...mix.joins[0]!, atSec: 8 }] },
    { ...mix, joins: [{ ...mix.joins[0]!, shot: 3 }] },
    { ...mix, levels: { stepSec: 4, rows: [{ atSec: 0, mix: -25.1 }, { atSec: 4.5, mix: null }] } },
    { ...mix, levels: { stepSec: 4, rows: [{ atSec: 0, mix: -25.1 }, { atSec: 4, mix: null }, { atSec: 8, mix: null }] } },
    { ...cut, unread: ["room"] },
  ]) assert.equal(AgentExportReviewSchema.safeParse({ ...review, sound: broken }).success, false);
});

test("a review is asked for its levels over time with a step of a twentieth of a second to a minute", () => {
  assert.ok(ReviewExportArgsSchema.safeParse({ source, levels: { stepSec: .25 } }).success);
  for (const levels of [{ stepSec: .01 }, { stepSec: 61 }, {}, { stepSec: 1, every: 2 }]) assert.equal(ReviewExportArgsSchema.safeParse({ source, levels }).success, false);
});

test("a mouth check names one picture clip and a box fully inside the exported frame", () => {
  const source = { kind: "export", exportId: "ex_film" }, clipId = "cl_open", region = { x: .8, y: .98, width: .2, height: .02 };
  assert.ok(ReviewExportArgsSchema.safeParse({ source, mouth: { clipId, region } }).success);
  for (const mouth of [{ clipId }, { region }, { clipId: "sh_01", region }, { clipId: "cl_" + "a".repeat(198), region },
    { clipId, region: { ...region, x: .81 } }, { clipId, region: { ...region, height: .019 } }, [{ clipId, region }]]) {
    assert.equal(ReviewExportArgsSchema.safeParse({ source, mouth }).success, false);
  }
});

test("mouth evidence belongs to the selected export shot and retains its box, measured range and correlation", () => {
  const region = { x: .4, y: .6, width: .12, height: .1 };
  const measured = { status: "measured", region, range: { startSec: .4, endSec: 3.2 }, stepSec: .04, lagSec: -.16, correlation: .5, follows: true };
  const unavailable = { status: "unavailable", region, reason: "The marked box stayed still." };
  const withMouth = (mouthSync: unknown, clipId: string | null = "cl_open") => ({ ...review, shotsFrom: "timeline", productionId: "saltlight",
    shots: [{ ...review.shots[0]!, clipId, mouthSync }, review.shots[1]!] });
  const media = { profile: "arke-media-evidence-v1", decoderVersion: "fixture", probeVersion: "fixture", source: { kind: "export", exportId: "ex_film" },
    sourceHash: hash, byteLength: 3, sourceStartSec: 0, sourceEndSec: 8, inventory: { durationSec: 8, streams: [] }, coverage: "export-review", limitations: ["Local signal."] };
  const receipt = { id: "check_01J8F0000000000000000000C1", runId: "run_01J8F0000000000000000000C1", tool: "review-export",
    status: "complete", consulted: [], at: "2026-12-09T00:00:00Z", media: { ...media, review: withMouth(measured) } };
  for (const evidence of [measured, { ...measured, correlation: .49, follows: false }, unavailable]) {
    const saved = { ...receipt, media: { ...media, review: withMouth(evidence) } };
    assert.deepEqual(WorldChatCheckReceiptSchema.parse(saved).media?.review?.shots[0]?.mouthSync, evidence);
  }
  assert.equal(AgentMediaObservationSchema.safeParse({ ...media, source, review: withMouth(measured) }).success, false);
  for (const evidence of [{ ...unavailable, reason: " " }, { ...unavailable, lagSec: 0 }, { ...measured, stepSec: 0 },
    { ...measured, range: { startSec: 2, endSec: 4 } }, { ...measured, region: { ...region, x: 1 } },
    { ...measured, correlation: 1.01 }, { ...measured, follows: false }, { ...measured, lagSec: 15 }]) {
    assert.equal(AgentExportReviewSchema.safeParse(withMouth(evidence)).success, false);
  }
  const shotless = withMouth(unavailable, null);
  assert.equal(AgentExportReviewSchema.safeParse(shotless).success, false);
  assert.equal(AgentExportReviewSchema.safeParse({ ...shotless, shotsFrom: "picture", productionId: null }).success, false);
  assert.equal(AgentExportReviewSchema.safeParse({ ...withMouth(measured), shots: [
    withMouth(measured).shots[0], { ...review.shots[1], clipId: "cl_close", mouthSync: unavailable },
  ] }).success, false);
  assert.ok(WorldChatCheckReceiptSchema.safeParse({ ...receipt, media: { ...media, source, review } }).success, "pre-existing reviews still load");
});
