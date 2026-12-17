import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cutChecks, cutChecksCount, cutJoins, JoinVerdictInputSchema, JoinVerdictRecordSchema, ProductionBundleSchema, ProductionTimelineSchema, setUpRepeats, TakeSchema,
  type CutCheck, type ProductionBundle, type ProductionTimeline,
} from "../src/index.js";

/*
 * The checks on a cut (design turns 287 and 288d), read from the saved timeline alone. Each is a
 * fault Gold on Gold was shown with on 2026-11-26: a line over another shot's face, a room tone
 * looped so its laugh came round, two shots from one camera position that read as a zoom.
 */

const AT = "2026-11-26T00:00:00Z", RATE = 30;
const still = (position: number) => ({ version: 1, keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.5, 0] }, { t: 4, p: [0, 1.5, 3], l: [0, 1.5, 0] }], position });

type ShotOver = { position?: number; continuity?: Record<string, unknown> };
function production(shots: ShotOver[], over: Record<string, unknown> = {}): ProductionBundle {
  return ProductionBundleSchema.parse({
    meta: { id: "film", title: "Film", format: "video", status: "in-progress", created: AT, updated: AT, failureModes: [], frameRate: RATE, ...(over["look"] ? { look: over["look"] } : {}) },
    story: null, treatment: null, chapters: [],
    scenes: [{ id: "sc_one", slug: "one", status: "draft", number: 1, title: "One", version: 1,
      blocking: { version: 1, cast: [], sets: [] },
      shots: shots.map((shot, i) => ({ id: `sh_${i + 1}`, number: i + 1, title: "Shot", description: "A shot.", durationSec: 4,
        ...(shot.position === undefined ? {} : { staging: still(shot.position) }),
        ...(shot.continuity ? { continuity: shot.continuity } : {}) })) }],
    takes: over["takes"] ?? [], reviews: [], selections: over["selections"] ?? {},
    ...(over["spine"] ? { spine: over["spine"] } : {}),
    ...(over["joinVerdicts"] ? { joinVerdicts: over["joinVerdicts"] } : {}),
  });
}

type Clip = Record<string, unknown>;
const shotClip = (n: number, start: number, frames = 120): Clip => ({ id: `cl_shot${n}`, startFrame: start, durationFrames: frames,
  source: { kind: "shot", shotId: `sh_${n}`, sceneNumber: 1, shotNumber: n, label: `SC 1 · SH ${n}` } });
const file = (id: string, artifactId: string, start: number, frames: number, sourceIn = 0, role?: string): Clip => ({ id, startFrame: start, durationFrames: frames, sourceInFrames: sourceIn,
  source: { kind: "artifact", artifactId, label: `${artifactId.slice(-4)}.wav` }, ...(role ? { role } : {}) });
function timeline(picture: Clip[], tracks: Array<{ kind: string; clips: Clip[] }> = []): ProductionTimeline {
  return ProductionTimelineSchema.parse({ schemaVersion: 1, revision: 1, frameRate: RATE, history: { undo: [], redo: [] },
    tracks: [{ id: "tr_picture", kind: "picture", name: "Picture", order: 0, muted: false, clips: picture },
      ...tracks.map((track, i) => ({ id: `tr_${track.kind}${i}`, kind: track.kind, name: track.kind, order: i + 1, muted: false, clips: track.clips }))] });
}
const AR = (n: number) => `ar_01M8CVTCHECK00000000000${String(n).padStart(3, "0")}`;
const item = (items: CutCheck[], id: string) => items.find((candidate) => candidate.id === id);
const three = [shotClip(1, 0), shotClip(2, 120), shotClip(3, 240)];

describe("the checks on a cut: lines", () => {
  const p = production([{}, {}, {}]);
  const artifacts = [{ id: AR(1), links: ["film", "sh_1"] }, { id: AR(2), links: ["film", "sh_2"] }, { id: AR(3), links: ["film"] }];
  const line = (id: string, artifactId: string, start: number, frames = 60) => file(id, artifactId, start, frames);

  it("passes lines that sit under their own shots, and one that runs over the next is a split cut", () => {
    const cut = timeline(three, [{ kind: "dialogue", clips: [line("cl_l1", AR(1), 10), line("cl_l2", AR(2), 100, 80)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: cut, artifacts }), "lines"), { id: "lines", result: "pass", says: "2 under their shots" });
  });

  it("names a line lying wholly under another shot's picture: how a film was shown with a line over the wrong face", () => {
    const cut = timeline(three, [{ kind: "dialogue", clips: [line("cl_l1", AR(1), 10), line("cl_l2", AR(2), 250)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: cut, artifacts }), "lines"),
      { id: "lines", result: "fix", says: "shot 2's under shot 3", clipIds: ["cl_l2"] });
  });

  it("says when a line is tied to no shot, and holds a film cut straight to its shots", () => {
    const untied = timeline(three, [{ kind: "dialogue", clips: [line("cl_l3", AR(3), 10)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: untied, artifacts }), "lines"), { id: "lines", result: "fix", says: "1 tied to no shot", clipIds: ["cl_l3"] });
    const straight = production([{}, {}, {}], { look: { cutting: { splitCuts: false } } });
    const over = timeline(three, [{ kind: "dialogue", clips: [line("cl_l2", AR(2), 200, 80)] }]);
    assert.equal(item(cutChecks({ production: straight, timeline: over, artifacts }), "lines")?.says, "shot 2's runs past its shot");
    assert.equal(item(cutChecks({ production: p, timeline: over, artifacts }), "lines")?.result, "pass", "a split cut is a choice unless the look says otherwise");
  });

  it("does not pass a line that plays over black, or count one it cannot judge (codex on PR 3329)", () => {
    // Shot 2 lifted out of the cut: its line, and shot 1's dragged into the hole, play over no picture.
    const hole = [shotClip(1, 0), shotClip(3, 240)];
    const black = timeline(hole, [{ kind: "dialogue", clips: [line("cl_l1", AR(1), 150)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: black, artifacts }), "lines"), { id: "lines", result: "fix", says: "shot 1's under no picture", clipIds: ["cl_l1"] });
    // Under a placed file alone a line is not judged: it is not said to be under its shot.
    const card = { id: "cl_card", startFrame: 120, durationFrames: 120, source: { kind: "artifact", artifactId: AR(3), label: "card.png" } };
    const mixed = timeline([shotClip(1, 0), card, shotClip(3, 240)], [{ kind: "dialogue", clips: [line("cl_l1", AR(1), 10), line("cl_l2", AR(2), 150)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: mixed, artifacts }), "lines"), { id: "lines", result: "pass", says: "1 under their shots" });
    assert.equal(item(cutChecks({ production: p, timeline: timeline([shotClip(1, 0), card, shotClip(3, 240)], [{ kind: "dialogue", clips: [line("cl_l2", AR(2), 150)] }]), artifacts }), "lines"), undefined);
  });

  it("leaves the item out when the cut lays no lines, and reads nothing of a cut with no story shot in it", () => {
    assert.equal(item(cutChecks({ production: p, timeline: timeline(three), artifacts }), "lines"), undefined);
    const reel = timeline([{ id: "cl_a", startFrame: 0, durationFrames: 90, source: { kind: "artifact", artifactId: AR(3), label: "reel.mp4" } }],
      [{ kind: "dialogue", clips: [line("cl_l1", AR(1), 10)] }]);
    assert.deepEqual(cutChecks({ production: p, timeline: reel, artifacts }), []);
  });
});

describe("the checks on a cut: room tone", () => {
  const p = production([{}, {}, {}]);
  const room = (id: string, artifactId: string, start: number, frames: number, sourceIn = 0) => file(id, artifactId, start, frames, sourceIn, "ambience");

  it("passes one room under the whole scene, made of pieces used once", () => {
    const cut = timeline(three, [{ kind: "ambience", clips: [room("cl_r1", AR(1), 0, 200), room("cl_r2", AR(2), 200, 160)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: cut }), "room"), { id: "room", result: "pass", says: "no gap, none repeated" });
  });

  it("finds a room looped under the scene: the same six seconds, and the same laugh, again and again", () => {
    const loop = Array.from({ length: 2 }, (_, i) => room(`cl_r${i}`, AR(1), i * 180, 180));
    assert.deepEqual(item(cutChecks({ production: p, timeline: timeline(three, [{ kind: "ambience", clips: loop }]) }), "room"),
      { id: "room", result: "fix", says: "0001.wav used 2 times", clipIds: ["cl_r1"] });
    // One clip split in two plays each stretch once.
    const split = timeline(three, [{ kind: "ambience", clips: [room("cl_ra", AR(1), 0, 180), room("cl_rb", AR(1), 180, 180, 180)] }]);
    assert.equal(item(cutChecks({ production: p, timeline: split }), "room")?.result, "pass");
  });

  it("holds a loop to the same rule: it sounds for as long as it is drawn, and each pass that comes round is the file again (SPEC-038 R-104)", () => {
    const artifacts = [{ id: AR(1), links: [], mediaInfo: { durationSec: 8 } }];
    // Drawn for twelve seconds, an eight-second file that loops has no gap, and comes round once.
    const looped = timeline(three, [{ kind: "ambience", clips: [{ ...room("cl_r1", AR(1), 0, 360), loop: true as const }] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: looped, artifacts }), "room"), { id: "room", result: "fix", says: "0001.wav used 2 times", clipIds: ["cl_r1"] });
    // Drawn inside one pass it is any clip: no gap, nothing again.
    const inside = timeline(three, [{ kind: "ambience", clips: [{ ...room("cl_r1", AR(1), 0, 180), loop: true as const }, room("cl_r2", AR(2), 180, 180)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: inside, artifacts }), "room"), { id: "room", result: "pass", says: "no gap, none repeated" });
  });

  it("finds the room dropping out under the scene, and a bed drawn longer than its file runs", () => {
    const hole = timeline(three, [{ kind: "ambience", clips: [room("cl_r1", AR(1), 0, 150), room("cl_r2", AR(2), 195, 165)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: hole }), "room"), { id: "room", result: "fix", says: "gap at 0:05 · 1.5 s" });
    // Drawn for twelve seconds, the file runs eight.
    const short = timeline(three, [{ kind: "ambience", clips: [room("cl_r1", AR(1), 0, 360)] }]);
    assert.equal(item(cutChecks({ production: p, timeline: short, artifacts: [{ id: AR(1), links: [], mediaInfo: { durationSec: 8 } }] }), "room")?.says, "gap at 0:08 · 4.0 s");
    const quiet = production([{}, {}, {}], { look: { sound: { roomTonePerPlace: false } } });
    assert.equal(item(cutChecks({ production: quiet, timeline: hole }), "room")?.result, "pass", "a look with no room a place is not held to one");
  });

  it("reads a room's stretches on its file's own clock, as the render plays them (codex on PR 3329)", () => {
    const base = { kind: "voice", provider: "test", model: "test", provenance: { canonRevision: 1, sheets: {} }, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT, coversShots: [] };
    const whole = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000011", media: "room.wav" });
    const first = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000012", segment: { passTakeId: whole.id, inSec: 0, outSec: 6 } });
    const again = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000013", segment: { passTakeId: whole.id, inSec: 2, outSec: 8 } });
    const withTakes = production([{}, {}, {}], { takes: [whole, first, again] });
    const of = (id: string, takeId: string, start: number, frames: number, offsetSec?: number): Clip => ({ id, startFrame: start, durationFrames: frames, role: "ambience",
      source: { kind: "take", takeId, label: "room", ...(offsetSec === undefined ? {} : { offsetSec }) } });
    // One take's first six seconds, then its next six: each stretch once.
    const halves = timeline(three, [{ kind: "ambience", clips: [of("cl_ra", whole.id, 0, 180, 0), of("cl_rb", whole.id, 180, 180, 6)] }]);
    assert.equal(item(cutChecks({ production: withTakes, timeline: halves }), "room")?.result, "pass");
    // Two segments of one file that share four seconds of it: heard twice, though their take ids differ.
    const shared = timeline(three, [{ kind: "ambience", clips: [of("cl_ra", first.id, 0, 180), of("cl_rb", again.id, 180, 180)] }]);
    assert.deepEqual(item(cutChecks({ production: withTakes, timeline: shared }), "room"), { id: "room", result: "fix", says: "room used 2 times", clipIds: ["cl_rb"] });
  });

  it("holds a scene to a room whose file ran out before the scene began (codex on PR 3329)", () => {
    // Drawn from the top for twelve seconds, the file runs eight; the scene starts at ten.
    const late = timeline([shotClip(1, 300)], [{ kind: "ambience", clips: [room("cl_r1", AR(1), 0, 360)] }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: late, artifacts: [{ id: AR(1), links: [], mediaInfo: { durationSec: 8 } }] }), "room"),
      { id: "room", result: "fix", says: "gap at 0:10 · 4.0 s" });
  });

  it("leaves the item out when the cut has no room at all", () => {
    assert.equal(item(cutChecks({ production: p, timeline: timeline(three, [{ kind: "music", clips: [file("cl_m", AR(1), 0, 360)] }]) }), "room"), undefined);
  });
});

describe("the checks on a cut: set-ups", () => {
  it("names two shots in a row from one camera position, which read as a jump or a zoom", () => {
    const p = production([{ position: 2 }, { position: 2 }, { position: 3 }]);
    assert.deepEqual(item(cutChecks({ production: p, timeline: timeline(three) }), "set-ups"), { id: "set-ups", result: "fix", says: "shots 1, 2", clipIds: ["cl_shot2"] });
    const apart = production([{ position: 2 }, { position: 3 }, { position: 2 }]);
    assert.deepEqual(item(cutChecks({ production: apart, timeline: timeline(three) }), "set-ups"), { id: "set-ups", result: "pass", says: "none twice running" });
    // In the cut's order, not the story's: shot 3 cut in between them breaks the pair.
    const reordered = timeline([shotClip(1, 0), shotClip(3, 120), shotClip(2, 240)]);
    assert.equal(item(cutChecks({ production: p, timeline: reordered }), "set-ups")?.result, "pass");
  });

  it("says nothing of a shot written to carry on from the one before, of one clip played straight on, or of a film cut to a song", () => {
    const carried = production([{ position: 2 }, { position: 2, continuity: { continuesPrevious: true } }, { position: 3 }]);
    assert.equal(item(cutChecks({ production: carried, timeline: timeline(three) }), "set-ups")?.result, "pass");
    // Two segments of one pass, cut where the first ends: no cut between them to jump.
    const base = { kind: "clip", provider: "test", model: "test", provenance: { canonRevision: 1, sheets: {}, sceneId: "sc_one", sceneVersion: 1 }, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT };
    const pass = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000001", coversShots: ["sh_1", "sh_2"], media: "pass.mp4" });
    const first = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000002", coversShots: ["sh_1"], segment: { passTakeId: pass.id, inSec: 0, outSec: 4 } });
    const second = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000003", coversShots: ["sh_2"], segment: { passTakeId: pass.id, inSec: 4, outSec: 8 } });
    const board = production([{ position: 2 }, { position: 2 }, { position: 3 }], { takes: [pass, first, second],
      selections: { sh_1: { acceptedTakeId: first.id, trimInSec: 0 }, sh_2: { acceptedTakeId: second.id, trimInSec: 0 } } });
    assert.equal(item(cutChecks({ production: board, timeline: timeline(three) }), "set-ups")?.result, "pass");
    // Trimmed, the same two segments have a cut between them: on the timeline, or by the shot's own chosen trim (codex on PR 3329).
    assert.equal(item(cutChecks({ production: board, timeline: timeline([shotClip(1, 0, 90), shotClip(2, 90), shotClip(3, 210)]) }), "set-ups")?.result, "fix");
    const trimmed = production([{ position: 2 }, { position: 2 }, { position: 3 }], { takes: [pass, first, second],
      selections: { sh_1: { acceptedTakeId: first.id, trimInSec: 0 }, sh_2: { acceptedTakeId: second.id, trimInSec: 1 } } });
    assert.equal(item(cutChecks({ production: trimmed, timeline: timeline(three) }), "set-ups")?.result, "fix");
    // Played at twice its speed the first segment ends four seconds further into the pass: not straight on (codex on PR 3329).
    const fast = timeline([{ ...shotClip(1, 0), speed: 2 }, shotClip(2, 120), shotClip(3, 240)]);
    assert.equal(item(cutChecks({ production: board, timeline: fast }), "set-ups")?.result, "fix");
    const video = production([{ position: 2 }, { position: 2 }], { look: { preset: "music-video" } });
    assert.equal(item(cutChecks({ production: video, timeline: timeline(three.slice(0, 2)) }), "set-ups"), undefined);
  });

  it("leaves the item out when no shot was staged from a position", () => {
    assert.equal(item(cutChecks({ production: production([{}, {}, {}]), timeline: timeline(three) }), "set-ups"), undefined);
  });
});

/*
 * Joins (issue 3451). A film's third chapter was seventeen clips placed back to back, shown with
 * people or props jumping at nine of its sixteen joins: every clip had passed alone, and nothing
 * asked whether anyone had looked where two of them meet.
 */
describe("the checks on a cut: joins", () => {
  const base = { kind: "clip", provider: "test", model: "test", provenance: { canonRevision: 1, sheets: {} }, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT };
  const TK = (n: number) => `tk_01M8CVTCHECK000000000000${String(n).padStart(2, "0")}`;
  const clipOf = (n: number, shot: number) => TakeSchema.parse({ ...base, id: TK(n), coversShots: [`sh_${shot}`], media: "clip.mp4" });
  const takes = [clipOf(21, 1), clipOf(22, 2), clipOf(23, 3)];
  const chosen = { sh_1: { acceptedTakeId: TK(21), trimInSec: 0 }, sh_2: { acceptedTakeId: TK(22), trimInSec: 0 }, sh_3: { acceptedTakeId: TK(23), trimInSec: 0 } };
  const made = (over: Record<string, unknown> = {}) => production([{}, {}, {}], { takes, selections: chosen, ...over });
  /** Verdicts as the record keeps them, for the joins of a cut as it stood when they were filed. */
  const filed = (p: ProductionBundle, cut: ProductionTimeline, said: Array<"holds" | "does-not-hold" | "deliberate">) =>
    Object.fromEntries(cutJoins(p, cut).flatMap((join, i) => (said[i] === undefined ? [] : [[join.key, JoinVerdictRecordSchema.parse({ schemaVersion: 1, ts: AT, key: join.key,
      before: { clipId: join.before.clipId, takeId: join.before.takeId, frameSec: join.before.frameSec }, after: { clipId: join.after.clipId, takeId: join.after.takeId, frameSec: join.after.frameSec },
      verdict: said[i], ...(said[i] === "does-not-hold" ? { note: "his hair is grey, then black" } : {}), by: "world-chat:test" })]])));
  const joins = (p: ProductionBundle, cut: ProductionTimeline) => item(cutChecks({ production: p, timeline: cut }), "joins");

  it("is to fix while a join has not been looked at or does not hold, naming the clip each leads into", () => {
    const cut = timeline(three);
    assert.deepEqual(cutJoins(made(), cut).map((join) => [join.before.clipId, join.after.clipId, join.cutFrame, join.before.takeId, join.before.frameSec, join.after.frameSec]),
      [["cl_shot1", "cl_shot2", 120, TK(21), 3.967, 0], ["cl_shot2", "cl_shot3", 240, TK(22), 3.967, 0]], "the last frame going out and the first coming in, on each take's own clock");
    assert.deepEqual(joins(made(), cut), { id: "joins", result: "fix", says: "2 of 2 not looked at", clipIds: ["cl_shot2", "cl_shot3"] });
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), cut, ["holds"]) }), cut), { id: "joins", result: "fix", says: "1 of 2 not looked at", clipIds: ["cl_shot3"] });
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), cut, ["holds", "does-not-hold"]) }), cut), { id: "joins", result: "fix", says: "1 does not hold", clipIds: ["cl_shot3"] });
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), cut, ["does-not-hold", "does-not-hold"]) }), cut)?.says, "2 do not hold");
    const one = timeline([shotClip(1, 0), shotClip(2, 120), { id: "cl_card", startFrame: 240, durationFrames: 60, source: { kind: "artifact", artifactId: AR(1), label: "card.png" } }, shotClip(3, 300)]);
    assert.equal(joins(made({ joinVerdicts: filed(made(), one, ["does-not-hold"]) }), one)?.says, "1 does not hold");
  });

  it("passes with the count once every join holds or is deliberate", () => {
    const cut = timeline(three);
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), cut, ["holds", "holds"]) }), cut), { id: "joins", result: "pass", says: "2 hold" });
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), cut, ["holds", "deliberate"]) }), cut), { id: "joins", result: "pass", says: "1 holds · 1 deliberate" });
    assert.equal(joins(made({ joinVerdicts: filed(made(), cut, ["deliberate", "deliberate"]) }), cut)?.says, "2 deliberate");
  });

  it("stops counting a verdict when an edit changes either side of its join, and keeps it through an edit that does not", () => {
    const cut = timeline(three), verdicts = filed(made(), cut, ["holds", "holds"]);
    // The clip after the second join ends sooner, and everything starts a second later: no frame at either join moved.
    const elsewhere = timeline([shotClip(1, 30), shotClip(2, 150), shotClip(3, 270, 60)]);
    assert.equal(joins(made({ joinVerdicts: verdicts }), elsewhere)?.says, "2 hold");
    // Shot 2 starts twelve frames into its take, the cut closed up behind it: the first join shows another frame, the second the same two.
    const trimmed = timeline([shotClip(1, 0), { ...shotClip(2, 120, 108), sourceInFrames: 12 }, shotClip(3, 228)]);
    assert.deepEqual(joins(made({ joinVerdicts: verdicts }), trimmed), { id: "joins", result: "fix", says: "1 of 2 not looked at", clipIds: ["cl_shot2"] });
    // The shot's own trim moves both of its frames as the timeline's does, and another take of the shot is another clip.
    assert.equal(joins(made({ joinVerdicts: verdicts, selections: { ...chosen, sh_2: { acceptedTakeId: TK(22), trimInSec: 1 } } }), cut)?.says, "2 of 2 not looked at");
    const retake = clipOf(24, 2);
    assert.equal(joins(production([{}, {}, {}], { takes: [...takes, retake], selections: { ...chosen, sh_2: { acceptedTakeId: retake.id, trimInSec: 0 } }, joinVerdicts: verdicts }), cut)?.says, "2 of 2 not looked at");
    // Played backwards, the clip going out ends on its window's first frame; the one coming in is as it was.
    const backwards = timeline([{ ...shotClip(1, 0), reverse: true }, shotClip(2, 120), shotClip(3, 240)]);
    assert.deepEqual(cutJoins(made(), backwards)[0]!.before.frameSec, 0);
    assert.equal(joins(made({ joinVerdicts: verdicts }), backwards)?.says, "1 of 2 not looked at");
    // Put back as it was, the verdict is of this join again.
    assert.equal(joins(made({ joinVerdicts: verdicts }), cut)?.says, "2 hold");
  });

  /*
   * A page of joins is taken from the export, the cut composited. A verdict keyed by the two
   * takes' frames alone stood after a title over the join was taken away, and after a clip was
   * turned over, for two pictures nobody had looked at (review of PR 3479).
   */
  const insert = (start: number, frames: number, over: Clip = {}): Clip => ({ id: "cl_insert", startFrame: start, durationFrames: frames, source: { kind: "artifact", artifactId: AR(1), label: "insert.mp4" }, ...over });
  const laid = (clips: Clip[], picture: Clip[] = three) => timeline(picture, [{ kind: "picture", clips }]);

  it("stops counting a verdict when a clip laid over its join is added, taken away or changed", () => {
    const plain = timeline(three), covered = laid([insert(90, 60)]);
    assert.deepEqual(cutJoins(made(), plain).map((join) => [join.before.picture, join.after.picture]), [[undefined, undefined], [undefined, undefined]], "a plain cut's sides are their takes' frames alone");
    assert.deepEqual(cutJoins(made(), covered).map((join) => [join.before.picture, join.after.picture]), [
      [{ over: [{ plays: { kind: "artifact", artifactId: AR(1) }, frameSec: 0.967 }] }, { over: [{ plays: { kind: "artifact", artifactId: AR(1) }, frameSec: 1 }] }],
      [undefined, undefined],
    ], "each of the two frames is read apart, and the join the clip is not over is as it was");
    // Judged plain, then covered: the pair the page would show is another picture.
    assert.deepEqual(joins(made({ joinVerdicts: filed(made(), plain, ["holds", "holds"]) }), covered), { id: "joins", result: "fix", says: "1 of 2 not looked at", clipIds: ["cl_shot2"] });
    // Judged covered, as the export showed it.
    const verdicts = filed(made(), covered, ["holds", "holds"]), says = (cut: ProductionTimeline) => joins(made({ joinVerdicts: verdicts }), cut)?.says;
    assert.equal(says(covered), "2 hold");
    assert.equal(says(plain), "1 of 2 not looked at", "the clip was taken away");
    assert.equal(says(laid([{ ...insert(90, 60), source: { kind: "artifact", artifactId: AR(2), label: "insert.mp4" } }])), "1 of 2 not looked at", "another file under the same name");
    assert.equal(says(laid([insert(120, 30)])), "1 of 2 not looked at", "over the frame coming in alone");
    assert.equal(says(laid([insert(90, 30)])), "1 of 2 not looked at", "over the frame going out alone");
    assert.equal(says(laid([insert(90, 60, { visual: { opacity: 0.5 } })])), "1 of 2 not looked at", "half seen through");
    assert.equal(says(laid([insert(90, 60, { mirror: true })])), "1 of 2 not looked at");
    assert.equal(says(laid([insert(80, 60)])), "1 of 2 not looked at", "moved along the cut, it lays another of its frames over the join");
    const muted = laid([insert(90, 60)]);
    assert.equal(says({ ...muted, tracks: muted.tracks.map((track) => (track.id === "tr_picture0" ? { ...track, muted: true } : track)) }), "1 of 2 not looked at", "a muted track shows nothing");
  });

  it("keeps a verdict through a change to a laid clip that neither frame of its join shows", () => {
    const covered = laid([insert(90, 60)]), verdicts = filed(made(), covered, ["holds", "holds"]), says = (cut: ProductionTimeline) => joins(made({ joinVerdicts: verdicts }), cut)?.says;
    // Trimmed at either end, the clip lays the same two of its frames over the join.
    assert.equal(says(laid([insert(90, 120)])), "2 hold");
    assert.equal(says(laid([insert(100, 50, { sourceInFrames: 10 })])), "2 hold");
    assert.equal(says(laid([{ ...insert(90, 60), source: { kind: "artifact", artifactId: AR(1), label: "The mark" } }])), "2 hold", "a name is not a picture");
    // A fade the join is not under, and another clip on the track that is over neither frame.
    assert.equal(says(laid([insert(90, 60, { fade: { inFrames: 12 } })])), "2 hold");
    assert.equal(says(laid([insert(90, 60), { ...insert(300, 30), id: "cl_later" }])), "2 hold");
    // The whole cut a second later, the laid clip with it.
    assert.equal(says(laid([insert(120, 60)], [shotClip(1, 30), shotClip(2, 150), shotClip(3, 270)])), "2 hold");
    // A fade the join is under leaves less of the clip over it.
    assert.equal(says(laid([insert(90, 60, { fade: { inFrames: 45 } })])), "1 of 2 not looked at");
  });

  it("stops counting a verdict when either clip is turned over, reframed or faded at the join, and keeps it for a fade at its far end", () => {
    const cut = timeline(three), verdicts = filed(made(), cut, ["holds", "holds"]);
    const says = (first: Clip, second: Clip = {}) => joins(made({ joinVerdicts: verdicts }), timeline([{ ...shotClip(1, 0), ...first }, { ...shotClip(2, 120), ...second }, shotClip(3, 240)]))?.says;
    assert.equal(says({ mirror: true }), "1 of 2 not looked at");
    assert.equal(says({}, { mirror: true }), "2 of 2 not looked at", "the middle clip is a side of both");
    assert.equal(says({ reframe: { zoom: 1.5, x: 1, y: 0 } }), "1 of 2 not looked at");
    assert.equal(says({ visual: { opacity: 0.4 } }), "1 of 2 not looked at");
    assert.equal(says({ fade: { outFrames: 12 } }), "1 of 2 not looked at", "the last frame going out is nearly gone");
    assert.equal(says({ fade: { inFrames: 12 } }), "2 hold", "its first frames are not at the join");
    assert.equal(says({}, { fade: { inFrames: 12 } }), "1 of 2 not looked at");
    const turned = timeline([{ ...shotClip(1, 0), mirror: true }, shotClip(2, 120), shotClip(3, 240)]);
    assert.deepEqual(cutJoins(made(), turned)[0]!.before.picture, { shown: { mirror: true } });
    assert.equal(joins(made({ joinVerdicts: filed(made(), turned, ["deliberate", "holds"]) }), turned)?.says, "1 holds · 1 deliberate", "looked at again as it is now shown");
  });

  it("is left out of a cut with no join: one take cut inside itself, a hole, a still, a file from the shelf", () => {
    // Two segments of one pass are one made clip, wherever the cut between them falls.
    const pass = TakeSchema.parse({ ...base, id: TK(31), coversShots: ["sh_1", "sh_2"], media: "pass.mp4" });
    const first = TakeSchema.parse({ ...base, id: TK(32), coversShots: ["sh_1"], segment: { passTakeId: pass.id, inSec: 0, outSec: 4 } });
    const second = TakeSchema.parse({ ...base, id: TK(33), coversShots: ["sh_2"], segment: { passTakeId: pass.id, inSec: 4, outSec: 8 } });
    const board = production([{}, {}], { takes: [pass, first, second], selections: { sh_1: { acceptedTakeId: first.id, trimInSec: 0 }, sh_2: { acceptedTakeId: second.id, trimInSec: 0 } } });
    assert.equal(joins(board, timeline(three.slice(0, 2))), undefined);
    assert.equal(joins(board, timeline([shotClip(1, 0, 60), shotClip(2, 60)])), undefined);
    // Black between two clips is two cuts to black, not a join.
    assert.equal(joins(made(), timeline([shotClip(1, 0), shotClip(2, 150)])), undefined);
    // A shot whose chosen take is a still, and a file placed from the shelf, are not made clips.
    const still = TakeSchema.parse({ ...base, kind: "still", id: TK(34), coversShots: ["sh_2"], media: "frame.png" });
    assert.equal(joins(production([{}, {}], { takes: [takes[0], still], selections: { sh_1: chosen.sh_1, sh_2: { acceptedTakeId: still.id, trimInSec: 0 } } }), timeline(three.slice(0, 2))), undefined);
    const placed = { id: "cl_file", startFrame: 120, durationFrames: 120, source: { kind: "artifact", artifactId: AR(1), label: "insert.mp4" } };
    assert.equal(joins(made(), timeline([shotClip(1, 0), placed])), undefined);
    assert.equal(joins(production([{}, {}, {}]), timeline(three)), undefined, "shots with no take chosen play nothing to join");
  });

  it("takes a verdict by the page's key, and one that does not hold only with what changed", () => {
    const key = "jn_0f3a9c5e7b1d2468";
    assert.ok(JoinVerdictInputSchema.safeParse({ key, verdict: "holds" }).success);
    assert.ok(JoinVerdictInputSchema.safeParse({ key, verdict: "deliberate", note: "the next morning" }).success);
    assert.equal(JoinVerdictInputSchema.safeParse({ key, verdict: "does-not-hold" }).success, false);
    assert.ok(JoinVerdictInputSchema.safeParse({ key, verdict: "does-not-hold", note: "the pot is steel, then black" }).success);
    assert.equal(JoinVerdictInputSchema.safeParse({ key: "cl_shot2", verdict: "holds" }).success, false, "a clip's id is not a join's key");
  });

  it("reads a cut of boards placed whole, which has no one shot under a clip for the other checks to hold to", () => {
    const board = (n: number, shots: number[]) => TakeSchema.parse({ ...base, id: TK(n), coversShots: shots.map((shot) => `sh_${shot}`), media: "board.mp4" });
    const p = production([{}, {}, {}, {}], { takes: [board(41, [1, 2]), board(42, [3, 4])] });
    const whole = (id: string, takeId: string, start: number): Clip => ({ id, startFrame: start, durationFrames: 240, source: { kind: "take", takeId, label: `Board ${takeId.slice(-2)}` } });
    const cut = timeline([whole("cl_b1", TK(41), 0), whole("cl_b2", TK(42), 240)]);
    assert.deepEqual(cutChecks({ production: p, timeline: cut }), [{ id: "joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_b2"] }]);
    // The same board placed twice, its second half after its first, is one take.
    const halves = timeline([{ ...whole("cl_b1", TK(41), 0), durationFrames: 120 }, { ...whole("cl_b1b", TK(41), 120), durationFrames: 120, sourceInFrames: 120 }]);
    assert.deepEqual(cutChecks({ production: p, timeline: halves }), []);
  });
});

describe("the checks on a cut: set-ups at a take placed whole, and a scene's own (codex on PR 3691)", () => {
  const base = { kind: "clip", provider: "test", model: "test", provenance: { canonRevision: 1, sheets: {}, sceneId: "sc_one", sceneVersion: 1 }, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT };
  const board = TakeSchema.parse({ ...base, id: "tk_01M8CVTCHECK00000000000011", coversShots: ["sh_1", "sh_2"], media: "board.mp4" });
  const measured = (p: ProductionBundle) => {
    p.takeMediaInfo = { [board.id]: { sourceHash: `sha256:${"b".repeat(64)}`, mediaInfo: { durationSec: 8, hasAudio: true }, probedAt: AT } };
    return p;
  };
  const whole = (extra: Clip = {}): Clip => ({ id: "cl_board", startFrame: 0, durationFrames: 240, sourceInFrames: 0, source: { kind: "take", takeId: board.id, label: "Board" }, ...extra });
  const after = shotClip(3, 240);

  it("reads a take played backwards as going out on its first shot", () => {
    // Shot 1 and shot 3 from one position: played forwards the board goes out on shot 2, backwards on shot 1.
    const p = measured(production([{ position: 1 }, { position: 2 }, { position: 1 }], { takes: [board] }));
    assert.equal(item(cutChecks({ production: p, timeline: timeline([whole(), after]) }), "set-ups")?.result, "pass");
    assert.deepEqual(item(cutChecks({ production: p, timeline: timeline([whole({ reverse: true }), after]) }), "set-ups"),
      { id: "set-ups", result: "fix", says: "shots 1, 3", clipIds: ["cl_shot3"] });
  });

  it("leaves unjudged the end of a take that is trimmed, sped up or unmeasured", () => {
    const p = measured(production([{ position: 1 }, { position: 2 }, { position: 2 }], { takes: [board] }));
    assert.equal(item(cutChecks({ production: p, timeline: timeline([whole(), after]) }), "set-ups")?.result, "fix", "as made, it goes out on shot 2");
    // Its tail trimmed, which shot it goes out on is not known.
    assert.equal(item(cutChecks({ production: p, timeline: timeline([whole({ durationFrames: 150 }), { ...after, startFrame: 150 }]) }), "set-ups"), undefined);
    assert.equal(item(cutChecks({ production: p, timeline: timeline([whole({ speed: 2, durationFrames: 120 }), { ...after, startFrame: 120 }]) }), "set-ups"), undefined);
    const unmeasured = production([{ position: 1 }, { position: 2 }, { position: 2 }], { takes: [board] });
    assert.equal(item(cutChecks({ production: unmeasured, timeline: timeline([whole(), after]) }), "set-ups"), undefined);
  });

  it("judges a scene's own joins only, where another scene's clips stand inside its stretch", () => {
    // Scene one's shot 1, then scene two's two shots from one position, then scene one's shot 2.
    const p = production([{ position: 1 }, { position: 2 }]);
    p.scenes.push({ ...structuredClone(p.scenes[0]!), id: "sc_two", slug: "two", number: 2, title: "Two",
      shots: [1, 2].map((n) => ({ id: `sh_2${n}`, number: n, title: "Shot", description: "A shot.", durationSec: 4, staging: still(5) })) } as (typeof p.scenes)[number]);
    const two = (n: number, start: number): Clip => ({ id: `cl_two${n}`, startFrame: start, durationFrames: 120, source: { kind: "shot", shotId: `sh_2${n}`, sceneNumber: 2, shotNumber: n, label: `SC 2 · SH ${n}` } });
    const cut = timeline([shotClip(1, 0), two(1, 120), two(2, 240), { ...shotClip(2, 360) }]);
    assert.deepEqual(setUpRepeats({ production: p, timeline: cut }, { sceneId: "sc_one", startFrame: 0, endFrame: 480 }), { judged: 0, twice: [] }, "scene two's join is not scene one's");
    assert.deepEqual(setUpRepeats({ production: p, timeline: cut }, { sceneId: "sc_two", startFrame: 120, endFrame: 360 })?.twice.map((repeat) => repeat.clipId), ["cl_two2"]);
  });
});

describe("the checks on a cut: the count", () => {
  it("counts what passed and what is to fix, and reads an unreadable cut as nothing rather than throwing", () => {
    const items: CutCheck[] = [{ id: "lines", result: "pass", says: "2 under their shots" }, { id: "room", result: "fix", says: "gap at 0:05 · 1.5 s" }];
    assert.deepEqual(cutChecksCount(items), { passed: 1, of: 2, toFix: 1 });
    assert.deepEqual(cutChecksCount([]), { passed: 0, of: 0, toFix: 0 });
    // A muted Picture track renders black: nothing on screen to hold a line to (codex on PR 3329).
    const muted = timeline(three, [{ kind: "dialogue", clips: [file("cl_l1", AR(1), 10, 60)] }]);
    muted.tracks[0]!.muted = true;
    assert.deepEqual(cutChecks({ production: production([{}, {}, {}]), timeline: muted, artifacts: [{ id: AR(1), links: ["sh_1"] }] }), []);
    assert.deepEqual(cutChecks({ production: production([{}]), timeline: { tracks: null } as unknown as ProductionTimeline }), []);
  });
});
