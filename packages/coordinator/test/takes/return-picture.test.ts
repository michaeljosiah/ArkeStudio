import assert from "node:assert/strict";
import { it } from "node:test";
import { findingWindow, pictureExclusions, returnPicture, ReturnPictureSchema, ulid, type FindingReview } from "@arke-studio/contracts";
import { decodePng } from "../../src/references/png.js";
import { localPeopleCounter } from "../../src/media/local-people.js";
import { measureReturnPicture, scanReturnPicture } from "../../src/takes/return-picture.js";

const hash = "sha256:" + "a".repeat(64);

function clip() {
  const width = 40, height = 24;
  const times = Array.from({ length: 48 }, (_, i) => i / 24);
  const frames = times.map(() => new Uint8Array(width * height).fill(60));
  return { frames, times, width, height };
}

function toolsFor(picture: ReturnType<typeof clip>) {
  return {
    probe: async () => ({ durationSec: 2, streams: [{ kind: "video" as const, index: 0, codec: "h264", startTimeSec: 0, durationSec: 2 }] }),
    grayFrames: async () => ({ ...picture, fps: 24 }),
  };
}

it("sends only the displayed samples to an explicitly configured local counter (#3827)", async () => {
  const picture = clip(), stop = new AbortController();
  picture.frames[3]!.fill(255);
  picture.times[13] = .57;
  assert.equal(localPeopleCounter({}), undefined);
  assert.equal(localPeopleCounter({ ARKE_PEOPLE_PYTHON: "python" }), undefined);
  const counter = localPeopleCounter({ ARKE_PEOPLE_PYTHON: process.execPath }, async (file, args, input, timeout, signal) => {
    assert.equal(file, process.execPath);
    assert.deepEqual(args.slice(0, 2), ["-B", "-c"]);
    assert.deepEqual(args.slice(3), ["40", "24"]);
    assert.equal(signal, stop.signal);
    assert.equal(timeout, 30_000);
    const indices = [0, 3, 6, 12, 18, 24, 30, 36, 42, 47];
    assert.deepEqual(input, Buffer.concat(indices.map(i => picture.frames[i]!)));
    return indices.map(i => ({ faces: i >= 12 ? 1 : 0, bodies: i === 47 ? 1 : 0 }));
  })!;
  assert.throws(() => counter(40, 4, [new Uint8Array(160), new Uint8Array(160)], stop.signal));
  const scan = await measureReturnPicture({ ...toolsFor(picture), countPeople: counter }, "clip.mp4", hash, stop.signal);
  const source = { id: "source", mediaHash: hash, params: { topviewPicture: scan!.evidence } };
  const { samples } = returnPicture(source, "film", 24, 2)!;
  assert.deepEqual(samples.filter(s => s.finding).map(s => [s.frame, s.finding, s.peopleChanged]),
    [[3, "flash", false], [12, "change", true], [47, "change", true]]);
  assert.deepEqual(samples[0]!.counts, { faces: 0, bodies: 0 });
  assert.equal(samples.find(sample => sample.frame === 12)!.endSec, .57);
  assert.equal(samples.at(-1)!.endSec, 2);
  assert.deepEqual(samples.at(-1)!.counts, { faces: 1, bodies: 1 });
  assert.match(pictureExclusions(samples).join(" "), /appear or vanish/);
  const evidence = scan!.evidence;
  evidence.people!.counts[1]!.faces = 1;
  const flash = returnPicture(source, "film", 24, 2)!.samples[1]!;
  assert.equal(flash.finding, "flash");
  assert.equal(flash.endSec, 4 / 24);
  assert.match(pictureExclusions([flash]).join(" "), /flashes.*appear or vanish/);
});

it("falls back to the complete light strip on partial, malformed or failed counts and honours cancellation", async () => {
  const picture = clip(), stop = new AbortController();
  picture.frames[3]!.fill(255);
  const tools = toolsFor(picture);
  const expected = scanReturnPicture(picture, 2, hash);
  for (const count of [async () => [{ faces: 1, bodies: 0 }], async () => Array(10).fill({ faces: -1, bodies: 1 }),
    async () => { throw new Error("worker failed"); }]) {
    assert.deepEqual(await measureReturnPicture({ ...tools, countPeople: count }, "clip.mp4", hash, stop.signal), expected);
  }
  assert.equal(await measureReturnPicture({ ...tools, countPeople: async () => stop.abort() }, "clip.mp4", hash, stop.signal), null);
});

it("compares endpoints and retains native flash and flare frames between quarter seconds (#3827)", () => {
  const picture = clip();
  picture.frames[3]!.fill(250);
  picture.frames[14]!.fill(240, 0, 80);
  const scan = scanReturnPicture(picture, 2, hash)!;
  assert.deepEqual(scan.evidence.samples.map(s => Math.round(s.at * 24)), [0, 3, 6, 12, 14, 18, 24, 30, 36, 42, 47]);
  assert.deepEqual(scan.evidence.samples.flatMap(s => s.finding ?? []), ["flash", "flare"]);
  const sheet = decodePng(scan.png);
  assert.equal(sheet.width, 400);
  assert.equal(sheet.height, 48);
  assert.equal(sheet.pixels[0], 60);
  assert.equal(sheet.pixels[40 * 4], 250);
  assert.equal(sheet.pixels[24 * 400 * 4], 60);
  const source = { id: "source", mediaHash: hash, params: { topviewPicture: scan.evidence } };
  const review = returnPicture(source, "film", 30, 2)!;
  assert.equal(review.samples[1]!.frame, 3, "display the Cut frame containing the event");
  assert.equal(review.samples[1]!.at, .125, "seek the native timestamp, not the start of the Cut frame");
  assert.equal(review.samples[1]!.endSec, 4 / 24, "the next native frame ends the finding");
  const bad = structuredClone(scan.evidence);
  bad.samples[1]!.endSec = bad.samples[1]!.at;
  assert.equal(ReturnPictureSchema.safeParse(bad).success, false);
  assert.equal(returnPicture(source, "film", 30, 3), null);
  assert.equal(returnPicture({ ...source, mediaHash: "sha256:" + "b".repeat(64) }, "film", 30, 2), null);
});

function shutDoor(visible: (frame: number) => boolean) {
  const picture = clip();
  for (const [i, frame] of picture.frames.entries()) {
    // Fixed door and handle. A separate silhouette arrives with no intervening motion.
    for (let y = 6; y < 20; y++) frame.fill(115, y * 40 + 3, y * 40 + 18);
    frame[10 * 40 + 15] = 180;
    if (!visible(i)) continue;
    for (let y = 2; y < 6; y++) frame.fill(155, y * 40 + 25, y * 40 + 29);
    for (let y = 6; y < 22; y++) frame.fill(155, y * 40 + 23, y * 40 + 31);
  }
  return picture;
}

it("flags a figure appearing beside a stationary shut door and disappearing again, without assigning an identity", () => {
  const picture = shutDoor(i => i >= 10 && i < 35);
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.flatMap(item => item.finding ? [[item.at, item.finding]] : []),
    [[10 / 24, "change"], [35 / 24, "change"]]);
  assert.equal(pictureExclusions(samples.map(item => ({ finding: item.finding }))).length, 1);
});

it("holds one native frame when a figure appears or vanishes between strip samples (#3827)", () => {
  for (const visible of [false, true]) {
    const picture = shutDoor(i => i === 11 ? visible : !visible);
    picture.times[11] = .45;
    const { evidence, png } = scanReturnPicture(picture, 2, hash)!;
    assert.deepEqual(evidence.samples.filter(item => item.finding), [{ at: .45, endSec: .5, finding: "change" }]);
    const cell = evidence.samples.findIndex(item => item.at === .45);
    const sheet = decodePng(png);
    assert.equal(sheet.pixels[(sheet.width * 10 + 40 * cell + 26) * 4], visible ? 155 : 60);
  }
});

it("holds a brief appearance or disappearance up to the first restored frame (#3827)", () => {
  for (const visible of [true, false]) {
    const picture = shutDoor(i => i >= 10 && i < 14 ? visible : !visible);
    picture.times[14] = .59;
    const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
    assert.deepEqual(samples.filter(item => item.finding), [{ at: 10 / 24, endSec: .59, finding: "change" }]);
    assert.ok(samples.some(item => item.at === .5), "keep the quarter-second sample inside the change");
  }
});

it("keeps separate changes when the room stays different or the figure remains over 200 ms (#3827)", () => {
  const different = shutDoor(i => i >= 10 && i < 13);
  for (const frame of different.frames.slice(13)) frame.fill(150, 0, 50);
  for (const [picture, end] of [[different, 13], [shutDoor(i => i >= 10 && i < 15), 15]] as const) {
    const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
    assert.deepEqual(samples.filter(item => item.finding).map(item => item.at), [10 / 24, end / 24]);
  }
});

it("finds a faint figure against a steady room without treating a whole exposure change as an entrance (#3827)", () => {
  const picture = shutDoor(i => i === 11);
  for (const [i, frame] of picture.frames.entries()) {
    for (let k = 0; k < frame.length; k++) if (frame[k] === 155) frame[k] = 76;
    frame[22 * 40 + i % 40] = 160;
  }
  picture.frames[33]!.fill(90);
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.filter(item => item.finding), [{ at: 11 / 24, endSec: .5, finding: "change" }]);
});

it("keeps an isolated flare specific and leaves a moving figure alone (#3827)", () => {
  const picture = shutDoor(() => false);
  picture.frames[11]!.fill(255, 0, 100);
  for (let i = 20; i < 30; i++) {
    for (let y = 6; y < 22; y++) picture.frames[i]!.fill(155, y * 40 + i, y * 40 + i + 6);
  }
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.filter(item => item.finding), [{ at: 11 / 24, endSec: .5, finding: "flare" }]);
});

it("holds a one-frame change on either side of a measured cut between strip samples (#3827)", () => {
  for (const edge of [15, 16]) {
    const picture = clip();
    for (const frame of picture.frames.slice(16)) frame.fill(140);
    picture.frames[edge]!.fill(edge === 15 ? 140 : 60, 0, 72);
    picture.times[15] = .62;
    picture.times[16] = .67;
    const { samples } = scanReturnPicture(picture, 2, hash, [.67])!.evidence;
    assert.deepEqual(samples.filter(sample => sample.finding),
      [{ at: picture.times[edge], endSec: picture.times[edge + 1], finding: "change" }]);
    assert.deepEqual(samples.filter(sample => sample.at > .5 && sample.at < .75).map(sample => sample.at), [.62, .67]);
  }
});

it("shows both sides of a clean cut to the local people check without comparing different angles (#3827)", async () => {
  const picture = clip();
  for (const frame of picture.frames.slice(16)) frame.fill(140);
  const measured = { durationSec: 2, cuts: [16 / 24] };
  const counted: number[] = [];
  const tools = { ...toolsFor(picture), countPeople: async (_w: number, _h: number, frames: Uint8Array[]) =>
    frames.map(frame => {
      const i = picture.frames.findIndex(candidate => candidate === frame);
      counted.push(i);
      return { faces: i >= 16 ? 1 : 0, bodies: 0 };
    }) };
  const scan = await measureReturnPicture(tools, "clip.mp4", hash, new AbortController().signal, measured);
  assert.deepEqual(counted, [0, 6, 12, 15, 16, 18, 24, 30, 36, 42, 47]);
  const source = { id: "source", mediaHash: hash,
    params: { topviewPicture: scan!.evidence, topviewCuts: { sourceHash: hash, ...measured } } };
  const approval = { approvalId: ulid(), approvalDigest: hash, pieces: [0, 16].map((takeStart, i) => ({
    clipId: `cl_${i}`, shotId: `sh_${i}`, startFrame: takeStart, endFrame: i ? 48 : 16,
    sceneStart: takeStart, takeStart, takeEnd: i ? 48 : 16,
  })) };
  const { samples } = returnPicture(source, "film", 24, 2, [], approval)!;
  assert.deepEqual(samples.filter(sample => sample.finding), []);
  assert.deepEqual(returnPicture(source, "film", 24, 2)!.samples.filter(s => s.peopleChanged).map(s => s.frame), [16]);
});

it("keeps motion beside a cut clear and ignores a cut scan for another duration (#3827)", async () => {
  const picture = clip();
  for (const frame of picture.frames.slice(16)) frame.fill(140);
  picture.frames[15]!.fill(140, 0, 72);
  picture.frames[14]!.fill(140, 72, 144);
  const cut = 16 / 24;
  assert.deepEqual(scanReturnPicture(picture, 2, hash, [cut])!.evidence.samples.filter(s => s.finding), []);
  picture.frames[14]!.fill(60);
  const tools = { ...toolsFor(picture), countPeople: async () => [] };
  const scan = await measureReturnPicture(tools, "clip.mp4", hash, new AbortController().signal, { durationSec: 4, cuts: [cut] });
  assert.deepEqual(scan, scanReturnPicture(picture, 2, hash));
});

it("holds only the first and last native frames when a figure appears there alone (#3827)", () => {
  const picture = shutDoor(i => i === 0 || i === 47);
  picture.times[1] = .031;
  picture.times[47] = 1.97;
  const topviewPicture = scanReturnPicture(picture, 2, hash)!.evidence;
  const source = { id: "source", mediaHash: hash, params: { topviewPicture } };
  const held = returnPicture(source, "film", 25, 2)!.samples.filter(item => item.finding);
  assert.deepEqual(held.map(item => [item.frame, item.at, item.endSec, item.finding]),
    [[0, 0, .031, "change"], [49, 1.97, 2, "change"]]);
  assert.deepEqual(pictureExclusions(held), ["Keep people and objects continuous. Do not make anyone or anything appear or vanish abruptly."]);
});

it("leaves edge motion, broad edits and the quiet side of a flare out of local change findings (#3827)", () => {
  const moving = shutDoor(i => i === 0 || i === 47);
  moving.frames[3]!.fill(87, 0, 100);
  moving.frames[44]!.fill(87, 0, 100);
  const broad = clip();
  broad.frames[0]!.fill(175);
  broad.frames[47]!.fill(175);
  const light = clip();
  for (const i of [1, 2, 3, 44, 45, 46]) light.frames[i]!.fill(240, 0, 80);
  for (const picture of [moving, broad]) {
    const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
    assert.deepEqual(samples.filter(sample => sample.finding), []);
  }
  assert.deepEqual(scanReturnPicture(light, 2, hash)!.evidence.samples.filter(sample => sample.finding), [
    { at: 1 / 24, endSec: 4 / 24, finding: "flare" },
    { at: 44 / 24, endSec: 47 / 24, finding: "flare" },
  ]);
});

it("keeps the bright frames across a quarter second and a separate change when the light falls (#3827)", () => {
  const picture = clip();
  for (const i of [5, 6, 7]) picture.frames[i]!.fill(240, 0, 80);
  for (const frame of picture.frames.slice(8)) frame.fill(155, 300, 440);
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.filter(item => item.finding), [
    { at: 5 / 24, endSec: 8 / 24, finding: "flare" },
    { at: 8 / 24, endSec: 9 / 24, finding: "change" },
  ]);
});

it("allows local fades and pulses across a strip sample for up to 200 ms", () => {
  const picture = clip();
  picture.times = picture.times.map((_, i) => i / 25);
  for (const [i, frame] of picture.frames.entries()) frame.fill(60 + 20 * Math.max(0, Math.min(5, i - 4)), 0, 120);
  const evidence = scanReturnPicture(picture, 1.92, hash)!.evidence;
  const change = evidence.samples.find(item => item.finding)!;
  assert.deepEqual(change, { at: .2, endSec: .4, finding: "change" });
  change.finding = "flare";
  assert.equal(ReturnPictureSchema.safeParse(evidence).success, true);
  change.endSec = .41;
  assert.equal(ReturnPictureSchema.safeParse(evidence).success, false);
  change.finding = "change";
  assert.equal(ReturnPictureSchema.safeParse(evidence).success, false);
  picture.times = picture.times.map((_, i) => i / 24);
  assert.ok(scanReturnPicture(picture, 2, hash)!.evidence.samples.every(item => !item.finding));
});

it("holds the whole fade once when one of its steps also counts as a jump", () => {
  const picture = clip();
  for (const [i, frame] of picture.frames.entries()) {
    frame.fill(i < 5 ? 60 : i === 5 ? 80 : i === 6 ? 140 : 160, 0, 120);
  }
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.filter(item => item.finding), [{ at: 5 / 24, endSec: 8 / 24, finding: "change" }]);
});

it("keeps a flare on its own native frame during a local fade", () => {
  const picture = clip();
  for (const [i, frame] of picture.frames.entries()) frame.fill(60 + 25 * Math.max(0, Math.min(3, i - 4)), 0, 120);
  picture.frames[6]!.fill(255, 400, 500);
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.deepEqual(samples.filter(item => item.finding), [
    { at: 5 / 24, endSec: 8 / 24, finding: "change" }, { at: 6 / 24, endSec: 7 / 24, finding: "flare" },
  ]);
});

it("leaves sustained motion, broad fades and a brief return to the same picture alone (#3827)", () => {
  const picture = clip();
  for (const [i, frame] of picture.frames.entries()) {
    frame.fill(60 + 24 * Math.max(0, Math.min(i - 2, 3)));
    if (i >= 10 && i < 23) frame.fill(30, (i - 10) * 40, (i - 8) * 40);
    if (i >= 32 && i < 35) frame.fill(132 - 25 * (2 - Math.abs(i - 33)), 0, 220);
  }
  assert.deepEqual(scanReturnPicture(picture, 2, hash)!.evidence.samples.filter(item => item.finding), []);
});

it("keeps a repeated fault excluded until both moments are reviewed on the matching approval", () => {
  const picture = clip();
  picture.frames[3]!.fill(255);
  picture.frames[45]!.fill(255);
  const topviewPicture = scanReturnPicture(picture, 2, hash)!.evidence;
  const source = { id: "tk_" + ulid(), mediaHash: hash, params: { topviewPicture } };
  const approval = { approvalId: ulid(), approvalDigest: hash };
  const records: FindingReview[] = [3 / 24, 45 / 24].map(at => ({
    format: 1, by: "user", ts: new Date().toISOString(), requestId: ulid(), productionId: "saltlight",
    sourceId: source.id, sourceHash: hash, ...approval, previousId: null, at, finding: "flash",
    decision: { kind: "allow", reason: "Lightning", ...findingWindow(at, 2) },
  }));
  const samples = (rows: FindingReview[], scene = approval) =>
    returnPicture(source, "saltlight", 24, 2, rows, scene)!.samples.filter(item => item.finding);
  assert.deepEqual(findingWindow(45 / 24, 2), { startSec: .875, endSec: 2 });
  const partial = samples(records.slice(0, 1));
  assert.deepEqual(partial.map(item => item.excepted), [true, false]);
  assert.equal(pictureExclusions(partial).length, 1);
  assert.deepEqual(pictureExclusions(samples(records)), []);
  assert.deepEqual(samples(records, { ...approval, approvalId: ulid() }).map(item => item.excepted), [false, false]);
});

it("distinguishes a persistent lighting cut from a pulse and refuses truncated, malformed and unavailable scans", async () => {
  const picture = clip();
  for (const frame of picture.frames.slice(12)) frame.fill(235);
  const scan = scanReturnPicture(picture, 2, hash)!;
  assert.ok(scan.evidence.samples.every(item => !item.finding));
  assert.equal(ReturnPictureSchema.safeParse({ ...scan.evidence, samples: [] }).success, false);
  assert.equal(scanReturnPicture(picture, 3, hash), null);
  picture.times[3] = 0;
  assert.equal(scanReturnPicture(picture, 2, hash), null);
  const tools = { probe: async () => { throw new Error("bad stream"); }, grayFrames: async () => ({ ...picture, fps: 24 }) };
  assert.equal(await measureReturnPicture(tools, "clip.mp4", hash, new AbortController().signal), null);
});

it("uses presentation time for irregularly spaced frames", () => {
  const picture = clip();
  picture.times[6] = .26;
  picture.times[12] = .49;
  const { samples } = scanReturnPicture(picture, 2, hash)!.evidence;
  assert.equal(samples[1]!.at, 5 / 24);
  assert.equal(samples[2]!.at, .49);
});
