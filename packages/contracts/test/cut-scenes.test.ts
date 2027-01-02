import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ModelEditorRequestSchema,
  ProductionTimelineSchema,
  applyTimelineCommands,
  buildRenderPlan,
  assembleSceneCommands,
  assembleSceneWithReads,
  sceneAssemblyDigest,
  performanceLineKey,
  sha256Hex,
  clipSceneIds,
  episodeTimelineRange,
  defaultEffectClip,
  genericEditorRequestRefusal,
  orderedTrackClips,
  rippledEdit,
  sceneInsertionFrame,
  sceneStretches,
  seedEmptyPictureTimeline,
  seedFirstPictureTimeline,
  storyOrderDrift,
  storyTimelineFingerprint,
  undoTimelineHistory,
  type ProductionBundle,
  type ProductionTimeline,
  type Scene,
  type TimelineClip,
} from "../src/index.js";

/**
 * The Cut by scene (design turn 293): a scene is a stretch of the one film timeline, an edit in
 * it moves the scenes after it with their sound and words (the ripple), and a scene not yet on
 * the timeline is laid out between the scenes around it in story order.
 */

const AT = "2026-12-07T12:00:00Z";
const RATE = 25;

function scene(id: string, order: number, shots: Array<{ id: string; durationSec: number; line?: string }>): Scene {
  return {
    id, number: order, order, slug: id.replace(/^sc_/, ""), title: `Scene ${order}`, status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({
      id: shot.id, number: index + 1, title: shot.id, description: `Story beat ${shot.id}`, durationSec: shot.durationSec,
      ...(shot.line === undefined ? {} : { audio: { kind: "dialogue" as const, line: shot.line } }),
    })),
  };
}

function production(): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "night-run", format: "video", title: "Night Run", status: "in-progress", frameRate: RATE, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [],
    scenes: [
      scene("sc_one", 1, [{ id: "sh_1", durationSec: 2 }, { id: "sh_2", durationSec: 2 }]),
      scene("sc_two", 2, [{ id: "sh_3", durationSec: 4, line: "Wait." }]),
      scene("sc_three", 3, [{ id: "sh_4", durationSec: 2, line: "Home." }, { id: "sh_5", durationSec: 2 }]),
    ],
    sceneFiles: {}, episodes: [], episodeFiles: {}, takes: [], reviews: [], selections: {}, spine: null,
    cut: { audio: [], overlays: [] }, editorRequests: [], takeMediaInfo: {},
  };
}

it("places two readings on one shot in screenplay order and keeps a partial frame of speech (#3822)", () => {
  const value = production();
  const page = value.scenes[1]!;
  if (!("shots" in page)) assert.fail("Expected a filmed scene.");
  const blocks = [
    { id: "blk_wait", kind: "dialogue" as const, speaker: "mira", text: "Wait." },
    { id: "blk_why", kind: "dialogue" as const, speaker: "ben", text: "Why?" },
  ];
  page.script = { blocks };
  const shot = page.shots[0]!;
  shot.covers = blocks.map(block => ({ blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) })).reverse();
  for (const index of [1, 0]) {
    const block = blocks[index]!;
    const id = "pf_01J8E0000000000000000000T" + index;
    const target = { sceneId: page.id, shotId: shot.id, blockId: block.id, speakerSheetId: block.speaker, sceneVersion: 1,
      productionId: value.meta.id, authoredTextHash: "sha256:" + sha256Hex(block.text) };
    value.performances.push({ id, target, file: "line.wav", kind: "scratch", provenance: { outputHash: target.authoredTextHash,
      outputTechnical: { durationSec: index ? 2 : 52 / RATE + 1 / 48000 } } } as never);
    value.performanceReview.selections[performanceLineKey(target)] = { target, performanceId: id, selectedAt: AT, selectedBy: "user" };
    value.performanceReview.reviews.push({ performanceId: id, decision: "accept" } as never);
  }
  const base = assemble(value, assemble(value, seedEmptyPictureTimeline(value), "sc_one"), "sc_three");
  const propose = () => {
    const plan = assembleSceneWithReads({ production: value, timeline: base, sceneId: page.id, artifacts: [] });
    if ("refused" in plan) assert.fail(plan.refused);
    return plan;
  };
  const plan = propose();
  const digest = sceneAssemblyDigest(value, base, page.id, plan);
  const after = applyTimelineCommands(base, plan.commands);
  assert.deepEqual(after.tracks.flatMap(track => track.clips.flatMap(clip => clip.source.kind === "performance"
    ? [[clip.source.label, clip.startFrame, clip.durationFrames, clip.source.leadInSec]] : [])), [
    ["mira · Wait.", 100, 53, 0], ["ben · Why?", 153, 50, 53 / RATE],
  ]);
  assert.equal(sceneStretches(value, after).get("sc_three")!.startFrame, 203);
  const timeline = { status: "ready" as const, timeline: after };
  const render = buildRenderPlan({ production: { ...value, timeline }, timeline, artifacts: [], preset: "review-cut", scope: { kind: "production" } });
  if (!render.ok) assert.fail(render.reason);
  assert.deepEqual(render.plan.audio.map(clip => [Math.round(clip.startSec * RATE), Math.round((clip.endSec - clip.startSec) * 48000)]),
    [[100, 99841], [153, 96000]]);
  assert.deepEqual(undoTimelineHistory(after).tracks, base.tracks);
  page.script.blocks.reverse();
  assert.notEqual(sceneAssemblyDigest(value, base, page.id, propose()), digest, "reordering the screenplay needs fresh review");
});

function measuredScene() {
  const value = production();
  const page = value.scenes[1]!;
  if (!("shots" in page)) assert.fail("Expected a filmed scene.");
  page.shots[0]!.audio!.speaker = "mira";
  const target = { sceneId: page.id, shotId: "sh_3", speakerSheetId: "mira", sceneVersion: 1,
    productionId: value.meta.id, authoredTextHash: "sha256:" + sha256Hex("Wait.") };
  const id = "pf_01J8E0000000000000000000T1";
  const read = { id, target, file: "line.wav", kind: "scratch", provenance: { outputHash: "sha256:" + "b".repeat(64),
    outputTechnical: { durationSec: 4 + 1 / 48000 } } };
  value.performances = [read] as never;
  value.performanceReview.selections[performanceLineKey(target)] = { target, performanceId: id, selectedAt: AT, selectedBy: "user" };
  value.performanceReview.reviews = [{ performanceId: id, decision: "accept" }] as never;
  const base = assemble(value, assemble(value, seedEmptyPictureTimeline(value), "sc_one"), "sc_three");
  const propose = (timeline = base) => assembleSceneWithReads({ production: value, timeline, sceneId: page.id, artifacts: [] });
  return { value, page, read, base, propose };
}

it("adds selected readings after laying out Picture without rebuilding the edit (#3822)", () => {
  const { value, read, base, propose } = measuredScene();
  const laid = assemble(value, base, "sc_two");
  const existing = applyTimelineCommands(laid, [{ kind: "set-clip-audio", clipId: "cl_sh-1", audio: "keep" }]);
  const tooLong = propose(existing);
  assert.ok("refused" in tooLong && /longer|fit/.test(tooLong.refused));
  read.provenance.outputTechnical.durationSec = 2;
  const plan = propose(existing);
  if ("refused" in plan) assert.fail(plan.refused);
  assert.ok(plan.commands.every(command => command.kind !== "ripple"));
  const next = applyTimelineCommands(existing, plan.commands);
  const pictures = next.tracks.find(track => track.kind === "picture")!;
  assert.deepEqual(pictures.clips, existing.tracks.find(track => track.kind === "picture")!.clips.map(clip =>
    clip.id === "cl_sh-3" ? { ...clip, audio: "mute" } : clip));
  assert.deepEqual(next.tracks.flatMap(track => track.clips.filter(clip => clip.source.kind === "performance")
    .map(clip => [clip.startFrame, clip.durationFrames])), [[100, 50]]);
  assert.ok("refused" in propose(next));
  assert.deepEqual(undoTimelineHistory(next).tracks, existing.tracks);
});

it("fits a full measured reading in the first layout without shortening holds, doubling sound or editing the script (#3822)", () => {
  const { value, page, read, base, propose } = measuredScene();
  const result = propose();
  if ("refused" in result) assert.fail(result.refused);
  const after = applyTimelineCommands(base, result.commands);
  const voice = after.tracks.flatMap(track => track.clips).filter(clip => clip.source.kind === "performance");
  assert.deepEqual(voice.map(clip => [clip.startFrame, clip.durationFrames]), [[100, 101]]);
  const render = buildRenderPlan({ production: { ...value, timeline: { status: "ready", timeline: after } },
    timeline: { status: "ready", timeline: after }, artifacts: [], preset: "review-cut", scope: { kind: "production" } });
  if (!render.ok) assert.fail(render.reason);
  assert.equal(render.plan.audio.length, 1);
  const spoken = render.plan.audio[0]!;
  assert.equal(spoken.startSec, 4);
  assert.equal(Math.round((spoken.endSec - spoken.startSec) * 48000), 192001);
  assert.equal(sceneStretches(value, after).get("sc_three")!.startFrame, 201);
  assert.equal(page.shots[0]!.durationSec, 4);
  const pictures = after.tracks.flatMap(track => track.clips).filter(clip => clip.source.kind === "shot");
  assert.deepEqual(pictures.filter(clip => clip.audio === "mute").map(clip => clip.startFrame), [100],
    "only the spoken drawing is muted, including when its footage is accepted later");
  assert.ok("refused" in propose(after), "repeating the accepted layout cannot add a second reading");
  assert.deepEqual(undoTimelineHistory(after).tracks, base.tracks);
  read.provenance.outputTechnical.durationSec = 2;
  const shorter = propose();
  if ("refused" in shorter) assert.fail(shorter.refused);
  const held = applyTimelineCommands(base, shorter.commands);
  assert.equal(sceneStretches(value, held).get("sc_three")!.startFrame, 200);
  const voiceTrack = held.tracks.find(track => track.clips.some(clip => clip.source.kind === "performance"))!;
  assert.equal(voiceTrack.clips[0]!.durationFrames, 50);
  const withGuide = applyTimelineCommands(base, [
    { kind: "add-track", trackId: "tr_guide", trackKind: "dialogue", name: "Guide" },
    { kind: "set-track", trackId: "tr_guide", temporary: true },
  ]);
  const selected = propose(withGuide);
  if ("refused" in selected) assert.fail(selected.refused);
  const placed = applyTimelineCommands(withGuide, selected.commands);
  const guide = placed.tracks.find(track => track.id === "tr_guide")!;
  assert.ok(guide.temporary);
  assert.equal(guide.clips.length, 0, "a selected recording must not inherit a different track’s temporary mark");
  assert.ok(placed.tracks.some(track => !track.temporary && track.clips.some(clip => clip.source.kind === "performance")));
  assert.deepEqual(undoTimelineHistory(placed).tracks, withGuide.tracks);
  const clash = applyTimelineCommands(base, [
    { kind: "add-track", trackId: "tr_speech", trackKind: "dialogue", name: "Other speech" },
    { kind: "place", trackId: "tr_speech", clip: { id: "cl_tail", startFrame: 97, durationFrames: 9, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: "ar_01J8E0000000000000000000T1", label: "A line across the cut" } } },
  ]);
  assert.match((propose(clash) as { refused: string }).refused, /dialogue/i);
  value.scenes[0] = scene("sc_one", 1, [{ id: "sh_3", durationSec: 2 }]);
  const legacy = assemble(value, seedEmptyPictureTimeline(value), "sc_one");
  assert.match((propose(legacy) as { refused: string }).refused, /one picture slot/i,
    "different scene numbers distinguish pictures, but cannot disambiguate dialogue");
  page.shots[0]!.audio!.line = "Go.";
  assert.match((propose() as { refused: string }).refused, /changed/);
});

it("fits the measured scene into the existing sound edit without inheriting a mix or duplicating lanes (#3822)", () => {
  const { base, propose, value } = measuredScene();
  const take = "tk_01J8E0000000000000000000T1";
  value.takes.push({ id: take, jobId: "jb_01J8E0000000000000000000J1", coversShots: ["sh_3"], kind: "clip",
    provider: "fal", model: "seedance-2.0", provenance: { canonRevision: 1, sheets: {} }, prompt: "Wait.",
    references: [], params: {}, cost: { estimatedMicroUsd: 1000, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" });
  value.selections.sh_3 = { acceptedTakeId: take, trimInSec: 0 };
  value.takeMediaInfo[take] = { sourceHash: "sha256:" + "a".repeat(64), mediaInfo: { durationSec: 9, hasAudio: true }, probedAt: AT };
  const before = applyTimelineCommands(base, [
    { kind: "add-track", trackId: "tr_quiet", trackKind: "dialogue", name: "Distant speech" },
    { kind: "set-track", trackId: "tr_quiet", levelDb: -60 },
    { kind: "add-track", trackId: "tr_ride", trackKind: "dialogue", name: "Radio" },
    { kind: "sound-ride", trackId: "tr_ride", rideId: "rd_radio",
      ride: { startFrame: 90, durationFrames: 60, db: -24, inFrames: 4, outFrames: 4 } },
    { kind: "add-track", trackId: "tr_voice", trackKind: "audio", name: "Mira", defaultRole: "dialogue" },
    { kind: "place", trackId: "tr_voice", clip: { ...clip("cl_later", 110, 25), role: "dialogue" } },
    { kind: "sound-ride", trackId: "tr_voice", rideId: "rd_later",
      ride: { startFrame: 100, durationFrames: 25, db: -3, inFrames: 4, outFrames: 4 } },
    { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
    { kind: "place", trackId: "tr_music", clip: { ...clip("cl_music", 80, 180, 9), gainDb: -14 } },
    { kind: "add-track", trackId: "tr_fx", trackKind: "audio", name: "Effects" },
    { kind: "place", trackId: "tr_fx", clip: { ...clip("cl_knock", 105, 8, 3), gainDb: -4 } },
    { kind: "add-track", trackId: "tr_room", trackKind: "audio", name: "Room tone", defaultRole: "ambience" },
  ], { effectAuthority: "human" });
  const selections = structuredClone(value.performanceReview.selections);
  const result = assembleSceneWithReads({ production: value, timeline: before, sceneId: "sc_two",
    artifacts: [{ id: "ar_01J8E0000000000000000000R2", kind: "audio", file: "room.wav", links: ["sc_two"] }] });
  if ("refused" in result) assert.fail(result.refused);
  const after = applyTimelineCommands(before, result.commands);
  assert.deepEqual(after.tracks.map(track => track.id), before.tracks.map(track => track.id));
  const track = (id: string) => after.tracks.find(item => item.id === id)!;
  const shot = track("tr_picture").clips.find(item => item.startFrame === 100)!;
  assert.deepEqual([shot.durationFrames, shot.audio], [101, "mute"], "nine seconds of footage cannot extend the approved reading");
  assert.deepEqual(orderedTrackClips(track("tr_voice")).map(item => [item.source.kind, item.startFrame, item.durationFrames]),
    [["performance", 100, 101], ["artifact", 211, 25]]);
  assert.equal(track("tr_voice").rides?.[0]?.startFrame, 201);
  assert.deepEqual(track("tr_room").clips.map(item => [item.source.label, item.startFrame, item.durationFrames]),
    [["room.wav", 100, 101]]);
  for (const id of ["tr_music", "tr_quiet", "tr_ride"]) assert.deepEqual(track(id), before.tracks.find(item => item.id === id));
  const knock = before.tracks.find(item => item.id === "tr_fx")!.clips[0]!;
  assert.deepEqual(track("tr_fx").clips, [{ ...knock, startFrame: 206 }]);
  assert.ok("refused" in propose(after));
  assert.deepEqual(undoTimelineHistory(after).tracks, before.tracks);
  assert.deepEqual(value.performanceReview.selections, selections);

  const busy = applyTimelineCommands(before, [{ kind: "place", trackId: "tr_voice",
    clip: { ...clip("cl_tail", 95, 12), role: "ambience" } }]);
  const separate = propose(busy);
  if ("refused" in separate) assert.fail(separate.refused);
  const alternate = applyTimelineCommands(busy, separate.commands);
  const added = alternate.tracks.filter(item => !busy.tracks.some(existing => existing.id === item.id));
  assert.deepEqual(added.map(item => [item.kind, item.clips[0]?.source.kind]), [["dialogue", "performance"]]);
  assert.deepEqual(undoTimelineHistory(alternate).tracks, busy.tracks);
});

const assemble = (bundle: ProductionBundle, timeline: ProductionTimeline, sceneId: string, again = false): ProductionTimeline => {
  const assembly = assembleSceneCommands({ production: bundle, timeline, sceneId, artifacts: [], ...(again ? { again } : {}) });
  assert.ok(!("refused" in assembly), "refused" in assembly ? assembly.refused : "");
  return applyTimelineCommands(timeline, assembly.commands, { effectAuthority: "human", notes: assembly.notes });
};
const picture = (timeline: ProductionTimeline) => orderedTrackClips(timeline.tracks.find((track) => track.id === "tr_picture")!)
  .map((clip) => [clip.id, clip.startFrame, clip.durationFrames]);
const cues = (timeline: ProductionTimeline) => timeline.tracks.filter((track) => track.kind === "subtitle")
  .flatMap((track) => track.cues ?? []).map((cue) => [cue.text, cue.startFrame, cue.endFrame]);

function clip(id: `cl_${string}`, startFrame: number, durationFrames: number, sourceInFrames = 0): TimelineClip {
  return { id, startFrame, durationFrames, sourceInFrames, source: { kind: "artifact", artifactId: "ar_01J8G0000000000000000000R1", label: id } };
}

/** A film of three scenes, with a line laid under scene three's first shot and a bed under scene one. */
function film(): { bundle: ProductionBundle; timeline: ProductionTimeline } {
  const bundle = production();
  let timeline = seedEmptyPictureTimeline(bundle);
  timeline = assemble(bundle, timeline, "sc_one");
  timeline = assemble(bundle, timeline, "sc_two");
  timeline = assemble(bundle, timeline, "sc_three");
  timeline = applyTimelineCommands(timeline, [
    { kind: "add-track", trackId: "tr_audio-1", trackKind: "audio", name: "Audio 1" },
    { kind: "place", trackId: "tr_audio-1", clip: { ...clip("cl_bed", 0, 100), gainDb: -12, role: "ambience" } },
    { kind: "place", trackId: "tr_audio-1", clip: { ...clip("cl_line", 200, 40), gainDb: 0, role: "dialogue" } },
  ], { effectAuthority: "human" });
  return { bundle, timeline };
}

describe("a scene's stretch of the film", () => {
  it("is from its first clip to the end of its last, keyed by scene, in the one record", () => {
    const { bundle, timeline } = film();
    assert.deepEqual(picture(timeline), [["cl_sh-1", 0, 50], ["cl_sh-2", 50, 50], ["cl_sh-3", 100, 100], ["cl_sh-4", 200, 50], ["cl_sh-5", 250, 50]]);
    const stretches = sceneStretches(bundle, timeline);
    assert.deepEqual([...stretches.values()].map((stretch) => [stretch.sceneId, stretch.startFrame, stretch.endFrame, stretch.clipIds.length]),
      [["sc_one", 0, 100, 2], ["sc_two", 100, 200, 1], ["sc_three", 200, 300, 2]]);
    assert.equal(clipSceneIds(bundle, timeline).get("cl_sh-4"), "sc_three");
  });

  it("knows a placed file as no scene's", () => {
    const { bundle, timeline } = film();
    const placed = applyTimelineCommands(timeline, [{ kind: "place", trackId: "tr_picture", clip: clip("cl_card", 300, 25) }], { effectAuthority: "human" });
    assert.equal(clipSceneIds(bundle, placed).has("cl_card"), false);
    assert.equal(sceneStretches(bundle, placed).get("sc_three")!.endFrame, 300);
  });
});

describe("the ripple", () => {
  it("moves everything after a frame later on every track, and leaves what runs across it", () => {
    const { timeline } = film();
    const moved = applyTimelineCommands(timeline, [{ kind: "ripple", atFrame: 200, deltaFrames: 30 }], { effectAuthority: "human" });
    assert.deepEqual(picture(moved).slice(3), [["cl_sh-4", 230, 50], ["cl_sh-5", 280, 50]]);
    assert.deepEqual(cues(moved), [["Wait.", 100, 200], ["Home.", 230, 280]]);
    const audio = moved.tracks.find((track) => track.id === "tr_audio-1")!.clips;
    assert.deepEqual(audio.map((one) => [one.id, one.startFrame, one.durationFrames]), [["cl_bed", 0, 100], ["cl_line", 230, 40]]);
    assert.doesNotThrow(() => ProductionTimelineSchema.parse(moved));
    assert.deepEqual(undoTimelineHistory(moved).tracks, timeline.tracks, "one Undo puts the film back");
  });

  it("takes frames out of the film earlier: what lay in them goes, what ran into them loses that part", () => {
    const { timeline } = film();
    // Frames 180 to 220 come out: the end of scene two and the head of scene three.
    const taken = applyTimelineCommands(timeline, [
      { kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: -20 },
      { kind: "trim", clipId: "cl_sh-4", edge: "start", deltaFrames: 20 },
      { kind: "ripple", atFrame: 220, deltaFrames: -40 },
    ], { effectAuthority: "human" });
    assert.deepEqual(picture(taken).slice(2), [["cl_sh-3", 100, 80], ["cl_sh-4", 180, 30], ["cl_sh-5", 210, 50]]);
    const head = orderedTrackClips(taken.tracks.find((track) => track.id === "tr_picture")!).find((one) => one.id === "cl_sh-4")!;
    assert.equal(head.sourceInFrames, 20, "the trimmed head starts later in its source");
    // The line under scene three started inside the frames taken out, so it loses its head with the picture.
    const line = taken.tracks.find((track) => track.id === "tr_audio-1")!.clips.find((one) => one.id === "cl_line")!;
    assert.deepEqual([line.startFrame, line.durationFrames, line.sourceInFrames], [180, 20, 20]);
    assert.deepEqual(cues(taken), [["Wait.", 100, 180], ["Home.", 180, 210]]);
    assert.doesNotThrow(() => ProductionTimelineSchema.parse(taken));
  });

  it("drops what lies wholly in the frames it takes out, and a remembered tail moves with the film", () => {
    const { timeline } = film();
    const holed = applyTimelineCommands(timeline, [{ kind: "delete", clipId: "cl_sh-5" }], { effectAuthority: "human" });
    assert.equal(holed.tracks.find((track) => track.id === "tr_picture")!.endFrame, 300);
    const taken = applyTimelineCommands(holed, [{ kind: "ripple", atFrame: 250, deltaFrames: -50 }], { effectAuthority: "human" });
    assert.equal(taken.tracks.find((track) => track.id === "tr_picture")!.clips.some((one) => one.id === "cl_sh-4"), false);
    assert.equal(taken.tracks.find((track) => track.id === "tr_picture")!.endFrame, 250, "the hole after it stays, 50 frames earlier");
    assert.equal(taken.tracks.find((track) => track.id === "tr_audio-1")!.clips.some((one) => one.id === "cl_line"), false);
  });

  it("refuses to move the film before its first frame, and a ride it would cut into", () => {
    const { timeline } = film();
    assert.throws(() => applyTimelineCommands(timeline, [{ kind: "ripple", atFrame: 10, deltaFrames: -20 }]), /before its first frame/);
    const ridden = applyTimelineCommands(timeline, [{ kind: "sound-ride", trackId: "tr_audio-1", rideId: "rd_up",
      ride: { startFrame: 150, durationFrames: 100, db: 4, inFrames: 10, outFrames: 10 } }], { effectAuthority: "human" });
    assert.throws(() => applyTimelineCommands(ridden, [{ kind: "ripple", atFrame: 220, deltaFrames: -40 }]), /ride/);
    const later = applyTimelineCommands(ridden, [{ kind: "ripple", atFrame: 100, deltaFrames: 25 }], { effectAuthority: "human" });
    assert.equal(later.tracks.find((track) => track.id === "tr_audio-1")!.rides![0]!.startFrame, 175, "a whole ride after the frame moves");
  });

  it("moves an effect after the frame with its beat corrections, which are on the film's sound clock", () => {
    const { timeline } = film();
    const effected = applyTimelineCommands(timeline, [
      { kind: "add-track", trackId: "tr_effects", trackKind: "effect", name: "Atmosphere" },
      { kind: "effect-create", trackId: "tr_effects", effect: { ...defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", startFrame: 200, durationFrames: 50, seed: 9 }),
        cueOverrides: [{ id: "ec_hit", frame: 220, strength: 0.5, durationFrames: 4, kind: "accent" }] } },
    ], { effectAuthority: "human" });
    const moved = applyTimelineCommands(effected, [{ kind: "ripple", atFrame: 150, deltaFrames: 30 }], { effectAuthority: "human" });
    const dust = moved.tracks.find((track) => track.id === "tr_effects")!.effects![0]!;
    assert.deepEqual([dust.startFrame, dust.cueOverrides[0]!.frame], [230, 250]);
    assert.throws(() => applyTimelineCommands(effected, [{ kind: "ripple", atFrame: 220, deltaFrames: -40 }], { effectAuthority: "human" }), /effect/);
    assert.match(genericEditorRequestRefusal(effected, [{ kind: "ripple", atFrame: 150, deltaFrames: 30 }]) ?? "", /Effect tracks/, "a card cannot move an effect");
  });

  it("leaves an effect's beat corrections where they are when the clip it hears does not move", () => {
    const { timeline } = film();
    // The effect hears the bed under scene one, which runs from 0 to 100: a ripple at 50 moves neither.
    const effected = applyTimelineCommands(timeline, [
      { kind: "add-track", trackId: "tr_effects", trackKind: "effect", name: "Atmosphere" },
      { kind: "effect-create", trackId: "tr_effects", effect: { ...defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", startFrame: 0, durationFrames: 40, seed: 9 }),
        audioInput: { kind: "audio-clip", clipId: "cl_bed" }, cueOverrides: [{ id: "ec_hit", frame: 80, strength: 0.5, durationFrames: 4, kind: "accent" }] } },
    ], { effectAuthority: "human" });
    const moved = applyTimelineCommands(effected, [{ kind: "ripple", atFrame: 50, deltaFrames: 30 }], { effectAuthority: "human" });
    assert.equal(moved.tracks.find((track) => track.id === "tr_effects")!.effects![0]!.cueOverrides[0]!.frame, 80);
    assert.match(genericEditorRequestRefusal(effected, [{ kind: "ripple", atFrame: 50, deltaFrames: 30 }]) ?? "", /Effect tracks/, "a card cannot reach an effect's beats either");
  });

  it("is a command Arke's cards may carry, and is named in its vocabulary", () => {
    const { timeline } = film();
    const request = ModelEditorRequestSchema.parse({ summary: "Make room", commands: [{ kind: "ripple", atFrame: 100, deltaFrames: 50 }] });
    assert.equal(genericEditorRequestRefusal(timeline, request.commands), null);
    assert.throws(() => ModelEditorRequestSchema.parse({ summary: "Nothing", commands: [{ kind: "ripple", atFrame: 100, deltaFrames: 0 }] }));
  });
});

describe("a scene laid out between its neighbours", () => {
  it("keeps the teaser and end credits together when the next episode is laid out (#3837)", () => {
    const bundle = production();
    bundle.episodes = [
      { id: "ep_two", version: 1, order: 2, title: "Next", scenes: ["sc_three"] },
      { id: "ep_one", version: 1, order: 1, title: "First", scenes: ["sc_two", "sc_one"] },
    ];
    const empty = seedEmptyPictureTimeline(bundle);
    const first = assemble(bundle, assemble(bundle, empty, "sc_two"), "sc_one");
    assert.deepEqual(picture(first).map(([id]) => id), ["cl_sh-3", "cl_sh-1", "cl_sh-2"]);
    const range = episodeTimelineRange(bundle, first, "ep_one");
    assert.equal(range.ok, true);
    assert.deepEqual(sceneInsertionFrame(bundle, first, "sc_three"), { frame: 200, ripple: true });
    const next = assemble(bundle, first, "sc_three");
    assert.deepEqual(episodeTimelineRange(bundle, next, "ep_one"), range);
    assert.equal(episodeTimelineRange(bundle, next, "ep_two").ok, true);
    assert.deepEqual(storyOrderDrift(bundle, next), { reordered: false, missing: [], repeated: [] });
    assert.deepEqual(cues(next), [["Wait.", 0, 100], ["Home.", 200, 250]]);
    assert.deepEqual(picture(undoTimelineHistory(next)), picture(first));
  });

  it("reports a real episode reorder without moving an older film or its sound anchors (#3834)", () => {
    const bundle = production();
    bundle.cut.audio = [{ kind: "score", label: "Opening", entries: [{ artifactId: "ar_01J8G0000000000000000000R1", offsetSec: 0 }] }];
    const initial = seedFirstPictureTimeline(bundle);
    assert.equal(picture(initial).length, 5);
    bundle.episodes = [{ id: "ep_one", version: 1, order: 1, title: "First", scenes: ["sc_one", "sc_two"] }];
    const before = storyTimelineFingerprint(bundle);
    bundle.episodes[0]!.title = "Departure";
    assert.equal(storyTimelineFingerprint(bundle), before);
    assert.equal(storyOrderDrift(bundle, initial).reordered, false);
    bundle.episodes[0]!.scenes.reverse();
    assert.notEqual(storyTimelineFingerprint(bundle), before);
    assert.equal(storyOrderDrift(bundle, initial).reordered, true);
    assert.deepEqual(seedFirstPictureTimeline(bundle), initial);
    const current = assemble(bundle, assemble(bundle, seedEmptyPictureTimeline(bundle), "sc_three"), "sc_two");
    assert.deepEqual(storyOrderDrift(bundle, current), { reordered: false, missing: ["sh_1", "sh_2"], repeated: [] });
  });

  it("uses the next episode as an anchor and leaves unassigned scenes after the episodes", () => {
    const bundle = production();
    bundle.episodes = [
      { id: "ep_one", version: 1, order: 1, title: "First", scenes: ["sc_three"] },
      { id: "ep_two", version: 1, order: 2, title: "Next", scenes: ["sc_two"] },
    ];
    const later = assemble(bundle, seedEmptyPictureTimeline(bundle), "sc_two");
    assert.deepEqual(sceneInsertionFrame(bundle, later, "sc_three"), { frame: 0, ripple: true });
    const both = assemble(bundle, later, "sc_three");
    assert.deepEqual(sceneInsertionFrame(bundle, both, "sc_one"), { frame: 200, ripple: true });
    assert.deepEqual(cues(both), [["Home.", 0, 50], ["Wait.", 100, 200]]);
  });

  it("goes after the scene before it, and the scenes after it move later with their sound and words", () => {
    const bundle = production();
    let timeline = seedEmptyPictureTimeline(bundle);
    timeline = assemble(bundle, timeline, "sc_one");
    timeline = assemble(bundle, timeline, "sc_three");
    assert.deepEqual(sceneInsertionFrame(bundle, timeline, "sc_two"), { frame: 100, ripple: true });
    const between = assemble(bundle, timeline, "sc_two");
    assert.deepEqual(picture(between), [["cl_sh-1", 0, 50], ["cl_sh-2", 50, 50], ["cl_sh-3", 100, 100], ["cl_sh-4", 200, 50], ["cl_sh-5", 250, 50]]);
    assert.deepEqual(cues(between), [["Wait.", 100, 200], ["Home.", 200, 250]]);
    const entry = between.history.undo.at(-1)!;
    assert.ok(entry.kind === "change" && (entry.notes ?? []).some((note) => /Moved what comes after it 4\.0 s later/.test(note)));
    assert.deepEqual(picture(undoTimelineHistory(between)), picture(timeline), "one Undo takes the scene out and closes the room");
  });

  it("goes where the first scene after it starts when none before it is on the timeline", () => {
    const bundle = production();
    let timeline = seedEmptyPictureTimeline(bundle);
    timeline = assemble(bundle, timeline, "sc_three");
    assert.deepEqual(sceneInsertionFrame(bundle, timeline, "sc_one"), { frame: 0, ripple: true });
    const first = assemble(bundle, timeline, "sc_one");
    assert.deepEqual(picture(first), [["cl_sh-1", 0, 50], ["cl_sh-2", 50, 50], ["cl_sh-4", 100, 50], ["cl_sh-5", 150, 50]]);
  });

  it("still goes after everything when no other scene is on the timeline", () => {
    const bundle = production();
    const empty = seedEmptyPictureTimeline(bundle);
    const carded = applyTimelineCommands(empty, [{ kind: "place", trackId: "tr_picture", clip: clip("cl_card", 0, 25) }]);
    assert.deepEqual(sceneInsertionFrame(bundle, carded, "sc_two"), { frame: 25, ripple: false });
    assert.deepEqual(picture(assemble(bundle, carded, "sc_two")), [["cl_card", 0, 25], ["cl_sh-3", 25, 100]]);
  });

  it("keeps the order it is asked for when told to go after everything", () => {
    const bundle = production();
    let timeline = seedEmptyPictureTimeline(bundle);
    timeline = assemble(bundle, timeline, "sc_three");
    const assembly = assembleSceneCommands({ production: bundle, timeline, sceneId: "sc_one", artifacts: [], place: "end" });
    assert.ok(!("refused" in assembly));
    assert.equal(assembly.commands.some((command) => command.kind === "ripple"), false);
    assert.deepEqual(picture(applyTimelineCommands(timeline, assembly.commands)).map((row) => row[0]), ["cl_sh-4", "cl_sh-5", "cl_sh-1", "cl_sh-2"]);
  });

  it("lays a scene out again in its own place, and the film after it follows its new length", () => {
    const { bundle, timeline } = film();
    const trimmed = applyTimelineCommands(timeline, [
      { kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: -40 },
      { kind: "ripple", atFrame: 200, deltaFrames: -40 },
    ], { effectAuthority: "human" });
    assert.deepEqual(picture(trimmed).slice(2), [["cl_sh-3", 100, 60], ["cl_sh-4", 160, 50], ["cl_sh-5", 210, 50]]);
    const again = assemble(bundle, trimmed, "sc_two", true);
    assert.deepEqual(picture(again), picture(timeline), "the scene is as the story has it, and scene three moves back");
    const entry = again.history.undo.at(-1)!;
    assert.ok(entry.kind === "change" && (entry.notes ?? []).some((note) => /Laid out Scene 2 again/.test(note)));
    const refused = assembleSceneCommands({ production: bundle, timeline: seedEmptyPictureTimeline(bundle), sceneId: "sc_two", artifacts: [], again: true });
    assert.ok("refused" in refused && /not on the timeline/.test(refused.refused));
  });

  it("lays a scene out again where it stands, whatever order the film is in", () => {
    const bundle = production();
    let timeline = seedEmptyPictureTimeline(bundle);
    for (const sceneId of ["sc_three", "sc_one"]) {
      const assembly = assembleSceneCommands({ production: bundle, timeline, sceneId, artifacts: [], place: "end" });
      assert.ok(!("refused" in assembly));
      timeline = applyTimelineCommands(timeline, assembly.commands);
    }
    const trimmed = applyTimelineCommands(timeline, [{ kind: "trim", clipId: "cl_sh-5", edge: "end", deltaFrames: -10 }, { kind: "ripple", atFrame: 100, deltaFrames: -10 }]);
    assert.deepEqual(picture(assemble(bundle, trimmed, "sc_three", true)), picture(timeline), "scene three stays first, as the story has it");
  });

  it("puts the rest of a scene partly on the timeline at that scene's own end", () => {
    const bundle = production();
    let timeline = seedEmptyPictureTimeline(bundle);
    timeline = assemble(bundle, timeline, "sc_one");
    timeline = assemble(bundle, timeline, "sc_three");
    (bundle.scenes[0] as Scene).shots.push({ id: "sh_6", number: 3, title: "sh_6", description: "Story beat sh_6", durationSec: 1 });
    const extended = assemble(bundle, timeline, "sc_one");
    assert.deepEqual(picture(extended), [["cl_sh-1", 0, 50], ["cl_sh-2", 50, 50], ["cl_sh-6", 100, 25], ["cl_sh-4", 125, 50], ["cl_sh-5", 175, 50]]);
  });
});

describe("an edit inside a scene", () => {
  it("ripples a trim of a picture clip from its edge, the ripple first when the edit needs room", () => {
    const { timeline } = film();
    assert.deepEqual(rippledEdit(timeline, [{ kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: -10 }]),
      [{ kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: -10 }, { kind: "ripple", atFrame: 200, deltaFrames: -10 }]);
    assert.deepEqual(rippledEdit(timeline, [{ kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: 10 }]),
      [{ kind: "ripple", atFrame: 200, deltaFrames: 10 }, { kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: 10 }]);
    assert.deepEqual(rippledEdit(timeline, [{ kind: "trim", clipId: "cl_sh-3", edge: "start", deltaFrames: 10 }]),
      [{ kind: "trim", clipId: "cl_sh-3", edge: "start", deltaFrames: 10 }, { kind: "ripple", atFrame: 110, deltaFrames: -10 }]);
    assert.deepEqual(rippledEdit(timeline, [{ kind: "trim", clipId: "cl_sh-3", edge: "start", deltaFrames: -10 }]),
      [{ kind: "ripple", atFrame: 100, deltaFrames: 10 }, { kind: "trim", clipId: "cl_sh-3", edge: "start", deltaFrames: -10 }]);
    assert.deepEqual(rippledEdit(timeline, [{ kind: "ripple-delete", clipId: "cl_sh-3" }]),
      [{ kind: "delete", clipId: "cl_sh-3" }, { kind: "ripple", atFrame: 200, deltaFrames: -100 }]);
    // A clip on another track, a split and a batch of two are left as they came.
    assert.deepEqual(rippledEdit(timeline, [{ kind: "trim", clipId: "cl_line", edge: "end", deltaFrames: -5 }]), [{ kind: "trim", clipId: "cl_line", edge: "end", deltaFrames: -5 }]);
    assert.deepEqual(rippledEdit(timeline, [{ kind: "split", clipId: "cl_sh-3", atFrame: 150, newClipId: "cl_half" }]), [{ kind: "split", clipId: "cl_sh-3", atFrame: 150, newClipId: "cl_half" }]);
  });

  it("keeps the scenes after an edit whole, only moved, and one Undo puts the film back", () => {
    const { bundle, timeline } = film();
    for (const edit of [
      { kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: -30 },
      { kind: "trim", clipId: "cl_sh-3", edge: "end", deltaFrames: 30 },
      { kind: "trim", clipId: "cl_sh-3", edge: "start", deltaFrames: 30 },
      { kind: "ripple-delete", clipId: "cl_sh-2" },
    ] as const) {
      const edited = applyTimelineCommands(timeline, rippledEdit(timeline, [edit]), { effectAuthority: "human" });
      const before = sceneStretches(bundle, timeline).get("sc_three")!, after = sceneStretches(bundle, edited).get("sc_three")!;
      assert.equal(after.endFrame - after.startFrame, before.endFrame - before.startFrame, `${edit.kind} leaves scene three its length`);
      const shift = after.startFrame - before.startFrame;
      const line = edited.tracks.find((track) => track.id === "tr_audio-1")!.clips.find((clip) => clip.id === "cl_line")!;
      assert.equal(line.startFrame, 200 + shift, `${edit.kind} moves scene three's line with it`);
      assert.deepEqual(cues(edited).find((cue) => cue[0] === "Home."), ["Home.", 200 + shift, 250 + shift]);
      assert.deepEqual(undoTimelineHistory(edited).tracks, timeline.tracks);
      assert.doesNotThrow(() => ProductionTimelineSchema.parse(edited));
    }
  });
});
