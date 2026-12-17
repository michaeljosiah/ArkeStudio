import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EffectAudioContributionSchema,
  ModelEditorRequestSchema,
  ProductionTimelineSchema,
  TIMELINE_EDITOR_COMMAND_GUIDE,
  applyTimelineCommands,
  buildFfmpegArgs,
  buildRenderPlan,
  compileTrustedTimelineSteps,
  describeTimelineCommand,
  finishTrustedTimelineSteps,
  loopSourceSec,
  redoTimelineHistory,
  roomBedsPlayed,
  seedStoryPictureTimeline,
  sourceLengthFramesFor,
  undoTimelineHistory,
  windowPlan,
  type ArtifactSidecar,
  type ProductionBundle,
  type ProductionTimeline,
  type RenderArtifact,
  type RenderPlan,
  type Scene,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineCommand,
} from "../src/index.js";

/**
 * A room's tone that comes round again (SPEC-038 R-102 – R-106). The film's rooms were a few
 * seconds of tone each, laid end to end by hand under scenes of minutes, or looped outside the
 * Studio and uploaded again. A loop is one clip, drawn as long as its scene.
 */

const AT = "2026-12-17T12:00:00Z";
const VOICE = "tk_01J8E0000000000000000000V1";
const ROOM = "ar_01J8G0000000000000000000R1";
const NEVER = "ar_01J8G0000000000000000000R2";
const SONG = "ar_01J8G0000000000000000000A6";
const FPS = 25;

// A four-second room, a file never measured, and a song long enough to play once under everything.
const artifacts: RenderArtifact[] = [
  { id: ROOM, file: "room.wav", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 4 } },
  { id: NEVER, file: "never.wav", kind: "audio" },
  { id: SONG, file: "song.mp3", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 180 } },
];

function scene(id: string, shots: Array<{ id: string; durationSec?: number }>): Scene {
  return { id, number: 1, order: 1, slug: id.replace(/^sc_/, ""), title: id, status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({ id: shot.id, number: index + 1, title: shot.id, description: `Story beat ${shot.id}`, ...(shot.durationSec === undefined ? {} : { durationSec: shot.durationSec }) })) };
}

function production(): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "room-tone", format: "video", title: "Room Tone", status: "in-progress", frameRate: FPS, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [],
    scenes: [scene("sc_one", [{ id: "sh_1", durationSec: 12 }])],
    sceneFiles: {}, episodes: [], episodeFiles: {},
    takes: [
      { id: VOICE, jobId: "jb_01J8E0000000000000000000J2", coversShots: ["sh_1"], kind: "voice", provider: "elevenlabs", model: "eleven_v3",
        provenance: { canonRevision: 1, sheets: { "maren-kest": 4 } }, references: [], params: {}, cost: { estimatedMicroUsd: 1000, actualMicroUsd: null }, dispatchedAt: AT, media: "line.mp3" },
    ],
    reviews: [], selections: {}, spine: null, cut: { audio: [], overlays: [] }, editorRequests: [],
    takeMediaInfo: { [VOICE]: { sourceHash: `sha256:${"b".repeat(64)}`, mediaInfo: { durationSec: 2, hasAudio: true }, probedAt: AT } },
  };
}

const sources = { production: production(), artifacts: artifacts as unknown as ArtifactSidecar[] };
const lengthOf = sourceLengthFramesFor(production(), artifacts.flatMap(artifact => artifact.mediaInfo?.durationSec === undefined ? [] : [{ id: artifact.id, mediaInfo: { durationSec: artifact.mediaInfo.durationSec } }]));
const apply = (timeline: ProductionTimeline, ...commands: TimelineClipCommand[]): ProductionTimeline =>
  applyTimelineCommands(timeline, commands, { sources, sourceLength: lengthOf });

/** The room on Ambience at 0–100, a second into its file; a street never measured; a line on Dialogue; the song on Music. */
function roomed(): ProductionTimeline {
  const timeline = apply(seedStoryPictureTimeline(production()),
    { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
    { kind: "add-track", trackId: "tr_street", trackKind: "ambience", name: "Street" },
    { kind: "add-track", trackId: "tr_dialogue", trackKind: "dialogue", name: "Dialogue" },
    { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
    { kind: "place", trackId: "tr_room", clip: { id: "cl_room", startFrame: 0, durationFrames: 100, sourceInFrames: 25, source: { kind: "artifact", artifactId: ROOM, label: "room.wav" }, gainDb: -20, role: "ambience" } },
    { kind: "place", trackId: "tr_street", clip: { id: "cl_never", startFrame: 200, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact", artifactId: NEVER, label: "never.wav" }, gainDb: -20, role: "ambience" } },
    { kind: "place", trackId: "tr_dialogue", clip: { id: "cl_line", startFrame: 50, durationFrames: 50, sourceInFrames: 0,
      source: { kind: "take", takeId: VOICE, label: "line", sheetId: "maren-kest", voiceAssignedAtVersion: 4 }, gainDb: 0, role: "dialogue" } },
    { kind: "place", trackId: "tr_music", clip: { id: "cl_song", startFrame: 0, durationFrames: 300, sourceInFrames: 0, source: { kind: "artifact", artifactId: SONG, label: "song.mp3" }, gainDb: -6, role: "music" } });
  const parsed = ProductionTimelineSchema.safeParse(timeline);
  assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  return timeline;
}

const clipOf = (timeline: ProductionTimeline, id: string): TimelineClip => timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === id)!;
const planOf = (timeline: ProductionTimeline): RenderPlan => {
  const result = buildRenderPlan({ production: production(), artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
  if (!result.ok) assert.fail(result.reason);
  return result.plan;
};
const itemOf = (plan: RenderPlan, id: string) => plan.audio.find(item => item.clipId === id)!;
const loop = (clipId: `cl_${string}`, on = true): TimelineClipCommand => ({ kind: "set-clip-loop", clipId, loop: on });

describe("a sound file that loops", () => {
  it("runs for as long as it is drawn, and goes back to its file's length when it stops looping", () => {
    // Once through, the room has three seconds left after its in-point: 75 frames.
    assert.throws(() => apply(roomed(), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 200 }), /has only 75 source frames/);
    const looped = apply(roomed(), loop("cl_room"), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 200 });
    assert.equal(clipOf(looped, "cl_room").loop, true);
    assert.equal(clipOf(looped, "cl_room").durationFrames, 300, "twelve seconds of a four-second file");
    assert.equal(lengthOf(clipOf(looped, "cl_room")), undefined, "no length of its file bounds a drag in the client either");
    // Taken off, it stays as long as it was drawn: past its file it is silent, as any clip drawn past its file is.
    const once = apply(looped, loop("cl_room", false));
    assert.equal("loop" in clipOf(once, "cl_room"), false);
    assert.equal(clipOf(once, "cl_room").durationFrames, 300);
    // One Undo takes the loop and the trim made with it back, and Redo brings them again.
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(looped)));
    const undone = undoTimelineHistory(saved);
    assert.deepEqual([clipOf(undone, "cl_room").durationFrames, clipOf(undone, "cl_room").loop], [100, undefined]);
    assert.deepEqual([clipOf(redoTimelineHistory(undone), "cl_room").durationFrames, clipOf(redoTimelineHistory(undone), "cl_room").loop], [300, true]);
    assert.deepEqual([loop("cl_room"), loop("cl_room", false)].map(command => describeTimelineCommand(command as TimelineCommand)), ["Loop sound", "Stop looping"]);
    // The same value again is no edit.
    const same = compileTrustedTimelineSteps(looped, [{ id: "same", authority: "human", commands: [loop("cl_room")] }], { sources, sourceLength: lengthOf });
    assert.equal(finishTrustedTimelineSteps(looped, same).kind, "unchanged");
  });

  it("is a placed sound file's alone, never gated or tamed, and never a file whose length is unknown", () => {
    assert.throws(() => apply(roomed(), loop("cl_sh-1")), /Only a sound on an audio track loops/);
    assert.throws(() => apply(roomed(), loop("cl_line")), /Only a sound file loops/);
    assert.throws(() => apply(roomed(), loop("cl_never")), /not measured, so it cannot loop/);
    const gate = { thresholdDb: -40, open: [[0, 1]] as Array<[number, number]> }, tame = { thresholdDb: -30, dips: [[0.5, 1, -6]] as Array<[number, number, number]> };
    assert.throws(() => apply(roomed(), { kind: "sound-gate", clipId: "cl_room", on: true, gate }, loop("cl_room")), /gated or tamed sound does not loop/);
    assert.throws(() => apply(roomed(), { kind: "sound-tame", clipId: "cl_room", on: true, tame }, loop("cl_room")), /gated or tamed sound does not loop/);
    assert.throws(() => apply(roomed(), loop("cl_room"), { kind: "sound-gate", clipId: "cl_room", on: true, gate }), /looped sound is not gated/);
    assert.throws(() => apply(roomed(), loop("cl_room"), { kind: "sound-tame", clipId: "cl_room", on: true, tame }), /looped sound is not tamed/);
    // A record that holds a loop anywhere else is refused as it is read.
    const written = JSON.parse(JSON.stringify(roomed())) as ProductionTimeline;
    written.tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_line")!.loop = true;
    assert.equal(ProductionTimelineSchema.safeParse(written).success, false);
    // Arke may ask for it, with the words to know when.
    const asked = (command: unknown) => ModelEditorRequestSchema.safeParse({ summary: "Run the room under the scene", commands: [command] }).success;
    assert.deepEqual([asked(loop("cl_room")), asked({ kind: "set-clip-loop", clipId: "cl_room", loop: "yes" })], [true, false]);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /set-clip-loop \(clipId, loop\)/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /set-clip-loop's loop true repeats a sound file while its clip runs/);
  });

  it("plays round its file in the plan, a window and the export, and reads the file again from its top", () => {
    const looped = apply(roomed(), loop("cl_room"), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 200 }, { kind: "split", clipId: "cl_room", atFrame: 250, newClipId: "cl_room-2" });
    const plan = planOf(looped), left = itemOf(plan, "cl_room"), right = itemOf(plan, "cl_room-2");
    assert.deepEqual([left.startSec, left.endSec, left.sourceInSec, left.loopSec], [0, 10, 1, 4]);
    // The right half starts eleven seconds into a four-second file: three seconds into its third pass.
    assert.deepEqual([right.startSec, right.endSec, right.sourceInSec, right.loopSec], [10, 12, 3, 4]);
    assert.equal(itemOf(plan, "cl_song").loopSec, undefined, "a sound that does not loop says nothing of it");
    // An audio-reactive effect's analysis freezes every sound of the plan, a loop's pass with it (codex on PR 3694).
    assert.equal(EffectAudioContributionSchema.parse({ ...left, trackId: "tr_room" }).loopSec, 4);
    // A window that opens six seconds in moves the in-point on round the file, never past it.
    assert.equal(itemOf(windowPlan(plan, 6, 12, { kind: "production" }), "cl_room").sourceInSec, 3);
    const args = buildFfmpegArgs(plan, "/w", "/out.mp4", "/f.ttf"), room = args.indexOf("-stream_loop");
    assert.deepEqual(args.slice(room, room + 8), ["-stream_loop", "-1", "-ss", "1", "-t", "11", "-i", args[room + 7]]);
    assert.match(args[room + 7]!, /room\.wav$/);
    assert.equal(args.filter(arg => arg === "-stream_loop").length, 2, "both halves loop, and nothing else does");
    // Each pass counts its clock from the top again, so the loop's clock is counted from its samples first.
    const graph = args[args.indexOf("-filter_complex") + 1]!, input = args.filter(arg => arg === "-i").length;
    assert.ok(input >= 3);
    const loopedChains = graph.split(";").filter(chain => /^\[\d+:a\]asetpts=N\/SR\/TB,aresample=48000/.test(chain));
    assert.equal(loopedChains.length, 2);
    assert.ok(graph.split(";").some(chain => /^\[\d+:a\]aresample=48000/.test(chain)), "a sound read once keeps the chain it had");
  });

  it("plays once where its file was never measured, and counts its whole file heard once it comes round", () => {
    // Placed with no sources to refuse it, as an older request might have: the plan plays it once rather than guess.
    const unmeasured = applyTimelineCommands(roomed(), [loop("cl_never")]);
    assert.equal(clipOf(unmeasured, "cl_never").loop, true);
    assert.equal(itemOf(planOf(unmeasured), "cl_never").loopSec, undefined);
    // Three seconds from a second in reach the file's end: no top heard yet.
    assert.deepEqual(roomBedsPlayed(apply(roomed(), loop("cl_room"), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: -25 }), lengthOf).get(ROOM), [{ from: 25, to: 100 }]);
    // Four seconds from a second in come round to where they began: the whole file.
    assert.deepEqual(roomBedsPlayed(apply(roomed(), loop("cl_room")), lengthOf).get(ROOM), [{ from: 0, to: 100 }]);
    // Twelve seconds go round three times: the whole file.
    const long = apply(roomed(), loop("cl_room"), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 200 });
    assert.deepEqual(roomBedsPlayed(long, lengthOf).get(ROOM), [{ from: 0, to: 100 }]);
    // 3.52 seconds from a second in: the rest of the file and its first 0.52 seconds.
    const turn = apply(roomed(), loop("cl_room"), { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: -12 });
    assert.deepEqual(roomBedsPlayed(turn, lengthOf).get(ROOM), [{ from: 25, to: 100 }, { from: 0, to: 13 }]);
    assert.deepEqual([loopSourceSec(11, 4), loopSourceSec(4, 4), loopSourceSec(-1, 4), loopSourceSec(5, 0)], [3, 0, 3, 5]);
  });
});
