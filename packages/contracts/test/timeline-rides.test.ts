import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_MIX,
  EffectAudioContributionSchema,
  ModelEditorRequestSchema,
  ProductionTimelineSchema,
  SOUND_RIDE,
  SOUND_TAME,
  SoundRidesSchema,
  SoundTameSchema,
  TIMELINE_EDITOR_COMMAND_GUIDE,
  applyTimelineCommands,
  audioGainDbAt,
  audioLevelAt,
  buildFfmpegArgs,
  buildRenderPlan,
  describeEditorRequestDigest,
  describeTimelineCommand,
  matchLoudnessTargetProblem,
  needsSoundMeasure,
  previewEditorRequest,
  redoTimelineHistory,
  roomNeedsMeasure,
  seedStoryPictureTimeline,
  soundRideAt,
  soundRideDbAt,
  soundRideExpression,
  soundTameFileWindows,
  soundTameFromLevels,
  soundTameWindows,
  soundTameWithin,
  undoTimelineHistory,
  windowPlan,
  type MatchLoudnessCommand,
  type ProductionBundle,
  type ProductionTimeline,
  type RenderArtifact,
  type RenderPlan,
  type Scene,
  type SoundRideWindow,
  type SoundTame,
  type TimelineClip,
  type TimelineClipCommand,
} from "../src/index.js";

/**
 * A track's level that rises and dips between two moments, a room that tames its own events, and
 * every line of a track set to one loudness (SPEC-038 R-80..R-91). The film's first chapter was
 * mixed by two scripts outside the Studio for want of these; the scripts' own arithmetic is written
 * out here beside the Studio's, so what the Cut plays is held to what the film played.
 */

const AT = "2026-11-29T12:00:00Z";
const TAKE = "tk_01J8E0000000000000000000T1";
const VOICE = "tk_01J8E0000000000000000000V1";
const BELLS = "ar_01J8G0000000000000000000A3";
const SONG = "ar_01J8G0000000000000000000A6";
const FPS = 25;

const artifacts: RenderArtifact[] = [
  { id: BELLS, file: "bells.wav", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 20 } },
  { id: SONG, file: "song.mp3", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 180 } },
];

function scene(id: string, shots: Array<{ id: string; durationSec?: number }>): Scene {
  return { id, number: 1, order: 1, slug: id.replace(/^sc_/, ""), title: id, status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({ id: shot.id, number: index + 1, title: shot.id, description: `Story beat ${shot.id}`, ...(shot.durationSec === undefined ? {} : { durationSec: shot.durationSec }) })) };
}

function production(): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "bell-watch", format: "video", title: "Bell Watch", status: "in-progress", frameRate: FPS, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [],
    scenes: [scene("sc_one", [{ id: "sh_1", durationSec: 2 }, { id: "sh_2", durationSec: 1.5 }, { id: "sh_3" }])],
    sceneFiles: {}, episodes: [], episodeFiles: {},
    takes: [
      { id: TAKE, jobId: "jb_01J8E0000000000000000000J1", coversShots: ["sh_1"], kind: "clip", provider: "fal", model: "seedance-2.0",
        provenance: { canonRevision: 1, sheets: {} }, prompt: "a shot", references: [], params: {}, cost: { estimatedMicroUsd: 1000, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" },
      { id: VOICE, jobId: "jb_01J8E0000000000000000000J2", coversShots: ["sh_2"], kind: "voice", provider: "elevenlabs", model: "eleven_v3",
        provenance: { canonRevision: 1, sheets: { "maren-kest": 4 } }, references: [], params: {}, cost: { estimatedMicroUsd: 1000, actualMicroUsd: null }, dispatchedAt: AT, media: "line.mp3" },
    ],
    reviews: [], selections: { sh_1: { acceptedTakeId: TAKE, trimInSec: 0 } }, spine: null, cut: { audio: [], overlays: [] }, editorRequests: [],
    takeMediaInfo: {
      [TAKE]: { sourceHash: `sha256:${"a".repeat(64)}`, mediaInfo: { durationSec: 3, hasAudio: true }, probedAt: AT },
      [VOICE]: { sourceHash: `sha256:${"b".repeat(64)}`, mediaInfo: { durationSec: 2, hasAudio: true }, probedAt: AT },
    },
  };
}

function valid(timeline: ProductionTimeline): ProductionTimeline {
  const parsed = ProductionTimelineSchema.safeParse(timeline);
  assert.equal(parsed.success, true, parsed.success ? "" : JSON.stringify(parsed.error.issues));
  return timeline;
}
const apply = (timeline: ProductionTimeline, ...commands: TimelineClipCommand[]): ProductionTimeline => applyTimelineCommands(timeline, commands);

/** Picture 0–188 at 25 fps with its own sound muted, a line on Dialogue at 50–100, a song under everything on Music at -6 dB. */
function mixed(): ProductionTimeline {
  return valid(apply(seedStoryPictureTimeline(production()),
    { kind: "set-clip-audio", clipId: "cl_sh-1", audio: "mute" },
    { kind: "add-track", trackId: "tr_dialogue", trackKind: "dialogue", name: "Dialogue" },
    { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
    { kind: "place", trackId: "tr_dialogue", clip: { id: "cl_line", startFrame: 50, durationFrames: 50, sourceInFrames: 0,
      source: { kind: "take", takeId: VOICE, label: "line", sheetId: "maren-kest", voiceAssignedAtVersion: 4 }, gainDb: 0, role: "dialogue" } },
    { kind: "place", trackId: "tr_music", clip: { id: "cl_song", startFrame: 0, durationFrames: 188, sourceInFrames: 0, source: { kind: "artifact", artifactId: SONG, label: "song.mp3" }, gainDb: -6, role: "music" } }));
}

const trackOf = (timeline: ProductionTimeline, id: string) => timeline.tracks.find((track) => track.id === id)!;
const clipOf = (timeline: ProductionTimeline, id: string): TimelineClip => timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id)!;
const planOf = (timeline: ProductionTimeline): RenderPlan => {
  const result = buildRenderPlan({ production: production(), artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
  if (!result.ok) assert.fail(result.reason);
  return result.plan;
};
const itemOf = (plan: RenderPlan, id: string) => plan.audio.find((clip) => clip.clipId === id)!;
const graphOf = (args: string[]): string => args[args.indexOf("-filter_complex") + 1] ?? "";
const near = (actual: number, expected: number, tolerance = 1e-9, message?: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? "value"}: ${actual} is not ${expected}`);
const ride = (rideId: `rd_${string}`, startFrame: number, durationFrames: number, db: number, inFrames: number, outFrames: number): TimelineClipCommand =>
  ({ kind: "sound-ride", trackId: "tr_music", rideId, ride: { startFrame, durationFrames, db, inFrames, outFrames } });

/**
 * `seq_assemble.py`'s envelope, as it was written: each `up=DB:RIN:ROUT:PRE:POST` is the window
 * (piece start - PRE, piece end + POST) with its ramps, and the music's level in dB is their sum.
 */
function scriptEnvelope(ups: Array<{ ua: number; rin: number; ub: number; rout: number; udb: number }>, t: number): number {
  const clip = (value: number) => Math.max(0, Math.min(1, value));
  return ups.reduce((env, { ua, rin, ub, rout, udb }) => env + udb * clip((t - ua) / rin) * clip((ub - t) / rout), 0);
}

describe("a track's level rising and dipping between two moments (SPEC-038 R-80..R-84)", () => {
  it("is set on its track by id: replaced by the same id, taken away by null or 0 dB, and a ride already held is no edit", () => {
    let current = valid(apply(mixed(), ride("rd_montage", 40, 100, 10, 12, 18)));
    assert.deepEqual(trackOf(current, "tr_music").rides, [{ id: "rd_montage", startFrame: 40, durationFrames: 100, db: 10, inFrames: 12, outFrames: 18 }]);
    assert.equal(clipOf(current, "cl_song").gainDb, -6, "the clip keeps its own gain");
    // Written to a tenth, and kept in the order the rides start.
    current = valid(apply(current, ride("rd_line", 20, 30, -3.04, 5, 5)));
    assert.deepEqual(trackOf(current, "tr_music").rides!.map((value) => [value.id, value.db]), [["rd_line", -3], ["rd_montage", 10]]);
    assert.throws(() => apply(current, ride("rd_line", 20, 30, -3, 5, 5)), /changes nothing/, "the ride it already has");
    current = valid(apply(current, ride("rd_line", 60, 30, -5, 5, 5)));
    assert.deepEqual(trackOf(current, "tr_music").rides!.map((value) => [value.id, value.startFrame, value.db]), [["rd_montage", 40, 10], ["rd_line", 60, -5]], "the same id moved and changed");
    const gone = valid(apply(current, { kind: "sound-ride", trackId: "tr_music", rideId: "rd_line", ride: null }));
    assert.deepEqual(trackOf(gone, "tr_music").rides!.map((value) => value.id), ["rd_montage"]);
    const none = valid(apply(gone, ride("rd_montage", 40, 100, 0.04, 12, 18)));
    assert.equal("rides" in trackOf(none, "tr_music"), false, "a ride that comes to 0 dB is no ride, and a track with none writes no field");
    assert.throws(() => apply(mixed(), { kind: "sound-ride", trackId: "tr_music", rideId: "rd_none", ride: null }), /changes nothing/);

    // Refused in words: a picture track, a missing track, ramps that do not fit, and one ride too many.
    assert.throws(() => apply(mixed(), { ...ride("rd_x", 0, 50, 3, 5, 5), trackId: "tr_picture" } as TimelineClipCommand), /Picture is not an audio track and has no level to ride/);
    assert.throws(() => apply(mixed(), { ...ride("rd_x", 0, 50, 3, 5, 5), trackId: "tr_gone" } as TimelineClipCommand), /track tr_gone is not on the timeline/);
    assert.throws(() => apply(mixed(), ride("rd_x", 0, 20, 3, 12, 9)), /12 frames up and 9 down need 21, and it is 20/);
    let full = mixed();
    full = apply(full, ...Array.from({ length: SOUND_RIDE.maxRides }, (_, i) => ride(`rd_${i}`, i * 3, 2, 1, 1, 1)));
    assert.equal(trackOf(full, "tr_music").rides!.length, SOUND_RIDE.maxRides);
    assert.throws(() => apply(full, ride("rd_more", 0, 2, 1, 1, 1)), /holds 100 rides, the most a track holds/);
    assert.match(describeTimelineCommand(ride("rd_montage", 40, 100, 10, 12, 18)), /^Ride \+10 dB from frame 40 for 100 frames$/);
    assert.equal(describeTimelineCommand({ kind: "sound-ride", trackId: "tr_music", rideId: "rd_x", ride: null }), "Remove ride");
  });

  it("survives the file and is one Undo; a clip's edits leave it where it is, and a record that says otherwise is refused", () => {
    const current = valid(apply(mixed(), ride("rd_montage", 40, 100, 10, 12, 18), ride("rd_line", 120, 30, -3, 5, 5)));
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(current)));
    assert.equal("rides" in trackOf(undoTimelineHistory(saved), "tr_music"), false);
    assert.deepEqual(trackOf(redoTimelineHistory(undoTimelineHistory(saved)), "tr_music").rides, trackOf(current, "tr_music").rides);
    // A ride is the film's moment, not the clip's: split, move and trim the song, and the ride stays on its frames.
    const edited = valid(apply(current, { kind: "split", clipId: "cl_song", atFrame: 90, newClipId: "cl_song2" }, { kind: "trim", clipId: "cl_song2", edge: "end", deltaFrames: -20 },
      { kind: "set-track", trackId: "tr_music", levelDb: -3 }));
    assert.deepEqual(trackOf(edited, "tr_music").rides, trackOf(current, "tr_music").rides);
    assert.equal(trackOf(edited, "tr_music").levelDb, -3, "a track's level and its rides are two settings");
    assert.deepEqual(trackOf(undoTimelineHistory(edited), "tr_music").rides, trackOf(current, "tr_music").rides);

    const record = { ...mixed(), history: { undo: [], redo: [] } };
    const with_ = (trackId: string, rides: unknown) => ProductionTimelineSchema.safeParse({ ...record, tracks: record.tracks.map((track) => (track.id === trackId ? { ...track, rides } : track)) }).success;
    const one = { id: "rd_a", startFrame: 0, durationFrames: 50, db: 3, inFrames: 5, outFrames: 5 };
    assert.deepEqual([with_("tr_music", [one]), with_("tr_picture", [one]), with_("tr_music", []), with_("tr_music", [one, one]),
      with_("tr_music", [{ ...one, id: "rd_b", startFrame: 10 }, one]), with_("tr_music", [{ ...one, db: 0 }]), with_("tr_music", [{ ...one, db: 3.05 }]),
      with_("tr_music", [{ ...one, inFrames: 30, outFrames: 30 }]), with_("tr_music", [{ ...one, db: 13 }])], [true, false, false, false, false, false, false, false, false]);
    assert.equal(SoundRidesSchema.safeParse([one, { ...one, id: "rd_b", startFrame: 1 }]).success, true);
  });

  it("plays the script's envelope: up over its ramp in, held, down over its ramp out, rides adding in decibels and held to what a gain may be", () => {
    // The table's song: up 10 dB from 0.4 s before a piece at 1.6 s, full 0.4 s later, back down over the last 0.6 s of a piece ending at 6 s
    // (`up=10:0.4:0.6:0.4`), and a dip of 3 dB under a line from 3 s.
    const PRE = 0.4, START = 1.6, END = 6, RIN = 0.4, ROUT = 0.6;
    const up = ride("rd_montage", Math.round((START - PRE) * FPS), Math.round((END - START + PRE) * FPS), 10, Math.round(RIN * FPS), Math.round(ROUT * FPS));
    const dip = ride("rd_line", Math.round(3 * FPS), Math.round(1.2 * FPS), -3, 5, 5);
    const plan = planOf(valid(apply(mixed(), up, dip))), song = itemOf(plan, "cl_song");
    assert.deepEqual(song.rides, [{ startSec: 1.2, endSec: 6, db: 10, inSec: 0.4, outSec: 0.6 }, { startSec: 3, endSec: 4.2, db: -3, inSec: 0.2, outSec: 0.2 }]);
    assert.equal(itemOf(plan, "cl_line").rides, undefined, "another track's clips are as they were");
    const ups = [{ ua: START - PRE, rin: RIN, ub: END, rout: ROUT, udb: 10 }, { ua: 3, rin: 0.2, ub: 4.2, rout: 0.2, udb: -3 }];
    for (let t = 0; t <= 7.5; t += 0.05) near(soundRideDbAt(song, t), scriptEnvelope(ups, t), 1e-9, `ride at ${t.toFixed(2)}s`);
    assert.equal(soundRideDbAt(song, 3.6), 7, "a dip inside a rise: the two add");
    near(soundRideAt(song, 2), Math.pow(10, 10 / 20));
    assert.equal(soundRideAt({}, 2), 1, "no ride is no change");
    // Held to what a gain may be: two rises of 12 make 12, not 24.
    const stacked: SoundRideWindow[] = [{ startSec: 0, endSec: 4, db: 12, inSec: 1, outSec: 1 }, { startSec: 0, endSec: 4, db: 12, inSec: 1, outSec: 1 }];
    assert.equal(soundRideDbAt({ rides: stacked }, 2), SOUND_RIDE.maxDb);
    assert.equal(soundRideDbAt({ rides: stacked.map((value) => ({ ...value, db: -40 })) }, 2), SOUND_RIDE.minDb);

    // Gain, then ducking, then the ride (R-81): the song at -6, down 9 under the line from 2 s, and up 10 through the montage.
    near(audioLevelAt(plan, song, 1.75), Math.pow(10, (-6 + 10) / 20), 1e-9, "risen, before the line");
    near(audioLevelAt(plan, song, 3), Math.pow(10, (-6 - 9 + 10) / 20), 1e-9, "under the line, ducked and ridden");
    assert.equal(audioGainDbAt(plan, song, 3), -15, "the figure in dB is the gain and the duck alone; the ride is its own share");
    // A ride changes no speech region: the line still lowers the song exactly where it did.
    assert.deepEqual(plan.speech, planOf(mixed()).speech);
    assert.deepEqual(planOf(mixed()).audio.map((value) => "rides" in value), [false, false], "a cut with no ride is the plan it was");
  });

  it("is spelled into the export's graph in the fade's stage, and a part of the film plays what the whole plays", () => {
    const timeline = valid(apply(mixed(), ride("rd_montage", 25, 100, 10, 10, 15), { kind: "sound-fade", clipId: "cl_song", inFrames: 25 }));
    const plan = planOf(timeline), song = itemOf(plan, "cl_song"), graph = graphOf(buildFfmpegArgs(plan, "/w", "/out.mp4", "/f.ttf"));
    assert.ok(graph.includes(`volume='clip((t-(0))/1,0,1)*pow(10,clip((10)*clip((t-(1))/0.4,0,1)*clip(((5)-t)/0.6,0,1),-60,12)/20)'[ac1]`), graph);
    assert.equal((graph.match(/asetnsamples/g) ?? []).length, 1, "one regroup in a chain, the fade and the ride sharing it");
    assert.equal(soundRideExpression(song.rides, { startSec: 6, endSec: 9 }), null, "a ride that is over before a stretch is not written for it");
    // Summed as a balanced tree: five rides are three levels deep, not five.
    const five = Array.from({ length: 5 }, (_, i): SoundRideWindow => ({ startSec: i, endSec: i + 1, db: 1, inSec: 0.5, outSec: 0.5 }));
    const spelled = soundRideExpression(five, { startSec: 0, endSec: 9 })!;
    assert.ok(spelled.startsWith("pow(10,clip(((((1)*"), spelled);
    assert.equal(EffectAudioContributionSchema.safeParse(song).success, true, "an analysed contribution carries its rides");
    const part = windowPlan(plan, 1.5, 6, { kind: "production" }), cut = itemOf(part, "cl_song");
    assert.deepEqual(cut.rides, [{ startSec: -0.5, endSec: 3.5, db: 10, inSec: 0.4, outSec: 0.6 }], "moved by the part's start, whole");
    for (const offset of [0, 0.3, 1, 2.9, 3.2, 3.49]) near(audioLevelAt(part, cut, offset), audioLevelAt(plan, song, 1.5 + offset), 1e-12, `level ${offset}s into the part`);
  });

  it("Arke's request may carry it, the guide says what it is for, and the card says each ride in figures", () => {
    const asked = (command: unknown) => ModelEditorRequestSchema.safeParse({ summary: "Bring the song up through the montage", commands: [command] }).success;
    assert.deepEqual([asked(ride("rd_montage", 40, 100, 10, 12, 18)), asked({ kind: "sound-ride", trackId: "tr_music", rideId: "rd_x", ride: null }),
      asked(ride("rd_montage", 40, 100, 13, 12, 18)), asked(ride("rd_montage", 40, 100, 10, 0, 18)), asked({ ...ride("rd_montage", 40, 100, 10, 12, 18), rideId: "montage" })], [true, true, false, false, false]);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /sound-ride \(trackId, rideId, ride\)/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /sound-ride's ride is \{startFrame, durationFrames, db, inFrames, outFrames\}/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /rides on one track add, so a dip can sit inside a rise/);
    const preview = previewEditorRequest(mixed(), [ride("rd_montage", 40, 100, 10, 12, 18)]);
    assert.ok(preview.ok, preview.ok ? "" : preview.reason);
    assert.deepEqual(preview.digest.tracks, ["changes tr_music (rides +10 dB 1.60s-5.60s, in 0.48s, out 0.72s)"]);
    assert.ok(describeEditorRequestDigest(preview.digest, FPS).includes("Tracks 1: changes tr_music (rides +10 dB 1.60s-5.60s, in 0.48s, out 0.72s)"));
    const after = valid(apply(mixed(), ride("rd_montage", 40, 100, 10, 12, 18)));
    const moved = previewEditorRequest(after, [ride("rd_montage", 40, 100, 8, 12, 18), { kind: "sound-ride", trackId: "tr_music", rideId: "rd_none", ride: null }]);
    assert.ok(moved.ok);
    assert.deepEqual(moved.digest.tracks, ["changes tr_music (ride now +8 dB 1.60s-5.60s, in 0.48s, out 0.72s)"]);
    const removed = previewEditorRequest(after, [{ kind: "sound-ride", trackId: "tr_music", rideId: "rd_montage", ride: null }]);
    assert.ok(removed.ok);
    assert.deepEqual(removed.digest.tracks, ["changes tr_music (no longer rides +10 dB 1.60s-5.60s, in 0.48s, out 0.72s)"]);
  });
});

/**
 * `rest_cut.py`'s `tame()`, as it was written: the level of each quarter second, the steps more
 * than 4 dB over the median pulled down to it, the step either side by at least as much, and the
 * gain drawn between the steps' middles with numpy's `interp`, which holds the end values.
 */
function scriptTame(levels: readonly number[], startSec: number, t: number): number {
  const n = levels.length, sorted = [...levels].sort((a, b) => a - b);
  const median = n % 2 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
  const red = [0, ...levels.map((level) => Math.min(0, median + 4 - level)), 0];
  const spread = levels.map((_, i) => Math.min(red[i]!, red[i + 1]!, red[i + 2]!));
  const middles = levels.map((_, i) => startSec + (i + 0.5) * 0.25);
  if (t <= middles[0]!) return spread[0]!;
  if (t >= middles[n - 1]!) return spread[n - 1]!;
  const i = Math.min(n - 2, Math.floor((t - middles[0]!) / 0.25)), share = (t - middles[i]!) / 0.25;
  return spread[i]! + (spread[i + 1]! - spread[i]!) * share;
}

/** A room near -40 dBFS a quarter second at a time, its texture a few tenths either way, with events over it where `events` says. */
function roomLevels(steps: number, events: Record<number, number>): number[] {
  let state = 3;
  const noise = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296 - 0.5; };
  return Array.from({ length: steps }, (_, i) => -40 + noise() * 1.6 + (events[i] ?? 0));
}

describe("a room that tames its own loud events (SPEC-038 R-85..R-87)", () => {
  // A kitchen's hum with three clunks, one at the first step and one across two steps of different heights, a rattle too small to count, and a clatter at the end.
  const EVENTS = { 0: 9, 12: 14, 30: 11, 31: 6, 55: 2, 79: 12 };
  const LEVELS = roomLevels(80, EVENTS), STRETCH = { startSec: 2, endSec: 22.1 };

  it("is the script's envelope, step by step, within a tenth of a decibel, held at either end of what was measured", () => {
    const tame = soundTameFromLevels(LEVELS, STRETCH);
    assert.equal(SoundTameSchema.safeParse(tame).success, true, JSON.stringify(tame));
    const windows = soundTameFileWindows(tame);
    for (let t = STRETCH.startSec; t <= STRETCH.endSec; t += 0.01) near(soundRideDbAt({ rides: windows }, t), scriptTame(LEVELS, STRETCH.startSec, t), 0.051, `tame at ${t.toFixed(2)}s`);
    // The clunks are pulled down and the room is left alone: a step 3.5 dB over is under the 4 it takes.
    assert.ok(soundRideDbAt({ rides: windows }, 2 + 12.5 * 0.25) < -9, "the loudest clunk comes down by most of its height");
    near(soundRideDbAt({ rides: windows }, 2 + 55.5 * 0.25), 0, 1e-9, "a step 2 dB over is under the 4 it takes, and the room's own");
    near(soundRideDbAt({ rides: windows }, 2 + 45.5 * 0.25), 0, 1e-9);
    assert.ok(tame.thresholdDb > -36.7 && tame.thresholdDb < -35.3, `4 dB over a room near -40: ${tame.thresholdDb}`);
    // A run of steps pulled down by one figure is one dip, a step either side: the first clunk's three steps, and the last's held to the stretch's end.
    assert.deepEqual(tame.dips[0]!.slice(0, 2), [STRETCH.startSec - 0.25, STRETCH.startSec + 1.5 * 0.25 + 0.25]);
    assert.equal(tame.dips.at(-1)![1], STRETCH.endSec + 0.25);
    assert.ok(tame.dips.every((dip, i) => i === 0 || dip[0] >= tame.dips[i - 1]![0]), "in order");
  });

  it("leaves a sound too short to tell from its events as it was, and refuses one that is all events", () => {
    assert.deepEqual(soundTameFromLevels([-40, -20], { startSec: 0, endSec: 0.5 }).dips, []);
    assert.deepEqual(soundTameFromLevels(roomLevels(40, {}), { startSec: 0, endSec: 10 }).dips, [], "a room with nothing over it");
    const busy = Array.from({ length: 4000 }, (_, i) => (i % 4 === 0 ? -20 : -40));
    assert.throws(() => soundTameFromLevels(busy, { startSec: 0, endSec: 1000 }), /more than the 400 a clip holds: it is not a room with events in it/);
    for (const wrong of [{ thresholdDb: -36, dips: [[2, 1, -3]] }, { thresholdDb: -36, dips: [[1, 2, 3]] }, { thresholdDb: -36, dips: [[3, 4, -3], [1, 2, -3]] }, { thresholdDb: 3, dips: [] }]) {
      assert.equal(SoundTameSchema.safeParse(wrong).success, false, JSON.stringify(wrong));
    }
  });

  it("is set with its measurement, kept by a split and a duplicate, and plays as rides on the film's clock", () => {
    const TAME: SoundTame = { thresholdDb: -36, dips: [[1, 2.5, -8], [4, 4.5, -3]] };
    let current = valid(apply(mixed(), { kind: "sound-tame", clipId: "cl_song", on: true, tame: TAME }));
    assert.deepEqual(clipOf(current, "cl_song").soundTame, TAME);
    assert.throws(() => apply(current, { kind: "sound-tame", clipId: "cl_song", on: true, tame: TAME }), /changes nothing/);
    assert.throws(() => apply(mixed(), { kind: "sound-tame", clipId: "cl_song", on: true }), /A tame is measured from the clip's sound before it is set/);
    assert.throws(() => apply(mixed(), { kind: "sound-tame", clipId: "cl_sh-1", on: true, tame: TAME }), /clip on an audio track/, "a video's own sound has none until it is detached");
    assert.deepEqual([describeTimelineCommand({ kind: "sound-tame", clipId: "cl_song", on: true }), describeTimelineCommand({ kind: "sound-tame", clipId: "cl_song", on: false })], ["Tame sound", "Remove tame"]);
    const cut = valid(apply(current, { kind: "split", clipId: "cl_song", atFrame: 100, newClipId: "cl_song2" }));
    assert.deepEqual([clipOf(cut, "cl_song").soundTame, clipOf(cut, "cl_song2").soundTame], [TAME, TAME], "the dips are the source's, not the clip's");
    assert.deepEqual(clipOf(valid(apply(current, { kind: "duplicate", clipId: "cl_song", newClipId: "cl_copy" })), "cl_copy").soundTame, TAME);
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(current)));
    assert.equal("soundTame" in clipOf(undoTimelineHistory(saved), "cl_song"), false);
    // Moved two seconds in: the file's 1 s is the film's 3 s, and each dip ramps over a step.
    current = valid(apply(current, { kind: "move-to-frame", clipId: "cl_song", startFrame: 50 }));
    const song = itemOf(planOf(current), "cl_song");
    assert.deepEqual(song.rides, [{ startSec: 3, endSec: 4.5, db: -8, inSec: 0.25, outSec: 0.25 }, { startSec: 6, endSec: 6.5, db: -3, inSec: 0.25, outSec: 0.25 }]);
    near(audioLevelAt(planOf(current), song, 3.75), Math.pow(10, (audioGainDbAt(planOf(current), song, 3.75) - 8) / 20), 1e-9, "inside the first dip, on top of the gain and the duck");
    assert.deepEqual(soundTameWindows({ soundTame: TAME }, { startSec: 0, endSec: 2, sourceInSec: 3 }).map((window) => window.startSec), [1], "only what the item can hear");
    // A track's ride and a clip's dip are one list in the plan, read by one function.
    const both = itemOf(planOf(valid(apply(current, ride("rd_up", 0, 250, 6, 25, 25)))), "cl_song");
    assert.equal(both.rides!.length, 3);
    near(soundRideDbAt(both, 3.75), 6 - 8);
    // Off needs no measurement, and leaves no field.
    assert.equal("soundTame" in clipOf(valid(apply(current, { kind: "sound-tame", clipId: "cl_song", on: false })), "cl_song"), false);
    const record = { ...mixed(), history: { undo: [], redo: [] } };
    const onPicture = { ...record, tracks: record.tracks.map((track) => (track.id === "tr_picture" ? { ...track, clips: track.clips.map((clip, index) => (index === 0 ? { ...clip, soundTame: TAME } : clip)) } : track)) };
    assert.deepEqual(ProductionTimelineSchema.safeParse(onPicture).error!.issues.map((issue) => issue.message), ["Taming belongs only to a take's or a file's sound on an audio track"]);
  });

  it("a room laid tamed gives each piece the dips of the stretch it plays, and is never laid from a tame nobody measured", () => {
    const tameOf = (inSec: number): SoundTame => soundTameFromLevels(roomLevels(80, { 10: 12, 50: 15 }), { startSec: inSec, endSec: inSec + 20 });
    const sources = [{ artifactId: BELLS, label: "Kitchen", outSec: 20, measuredLufs: -37, tame: tameOf(0) }, { artifactId: SONG, label: "Gate", inSec: 10, outSec: 30, measuredLufs: -35, tame: tameOf(10) }];
    const room = { kind: "lay-room" as const, clipId: "cl_room" as const, trackIds: ["tr_room1", "tr_room2"] as [`tr_${string}`, `tr_${string}`], sources,
      startFrame: 25, durationFrames: 30 * FPS, lufs: -33, seed: 11, tame: true as const };
    assert.equal(roomNeedsMeasure(room), false);
    assert.equal(roomNeedsMeasure({ ...room, sources: sources.map(({ tame: _tame, ...rest }) => rest) }), true, "a tame asked for and not measured");
    const halfMeasured: TimelineClipCommand = { ...room, sources: [sources[0]!, { ...sources[1]!, tame: undefined }] };
    assert.equal(needsSoundMeasure(halfMeasured), true);
    const laid = valid(apply(mixed(), room)), pieces = laid.tracks.flatMap((track) => track.clips).filter((clip) => clip.id.startsWith("cl_room-"));
    assert.ok(pieces.length >= 4);
    for (const piece of pieces) {
      const source = piece.source.kind === "artifact" ? sources.find((value) => value.artifactId === (piece.source as { artifactId: string }).artifactId)! : assert.fail("a bed");
      const from = piece.sourceInFrames / FPS, to = from + piece.durationFrames / FPS;
      assert.deepEqual(piece.soundTame, soundTameWithin(source.tame, from - SOUND_TAME.stepSec, to + SOUND_TAME.stepSec), `${piece.id} carries its stretch's dips`);
      assert.equal(SoundTameSchema.safeParse(piece.soundTame).success, true);
    }
    assert.ok(pieces.some((piece) => (piece.soundTame?.dips.length ?? 0) > 0), "some piece plays an event");
    assert.equal(describeTimelineCommand(room), "Lay a tamed room");
    // Not asked for, nothing is tamed, whatever the beds carry.
    const plain = valid(apply(mixed(), { ...room, tame: undefined }));
    assert.ok(plain.tracks.flatMap((track) => track.clips).filter((clip) => clip.id.startsWith("cl_room-")).every((clip) => clip.soundTame === undefined));
    assert.throws(() => apply(mixed(), { ...room, sources: sources.map(({ tame: _tame, ...rest }) => rest) }), /laid from its beds as they were measured/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /the room's tame true pulls each bed's own loud events/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /sound-tame's on true pulls a take's or a file's own loud events down to 4 dB over its median/);
  });
});

describe("every clip on a track to one loudness (SPEC-038 R-89)", () => {
  it("names a clip or a track, one of them; is never applied unmeasured; and Arke may ask for it", () => {
    const loud = (over: Partial<MatchLoudnessCommand>): MatchLoudnessCommand => ({ kind: "match-loudness", lufs: -16.7, ...over });
    assert.deepEqual([matchLoudnessTargetProblem(loud({ clipId: "cl_line" })), matchLoudnessTargetProblem(loud({ trackId: "tr_dialogue" }))], [null, null]);
    assert.match(matchLoudnessTargetProblem(loud({}))!, /name one of them/);
    assert.match(matchLoudnessTargetProblem(loud({ clipId: "cl_line", trackId: "tr_dialogue" }))!, /name one of them/);
    assert.equal(needsSoundMeasure(loud({ trackId: "tr_dialogue" })), true);
    assert.throws(() => apply(mixed(), loud({ trackId: "tr_dialogue" })), /set to a loudness by measuring it first/);
    assert.equal(describeTimelineCommand(loud({ trackId: "tr_dialogue" })), "Set every clip on tr_dialogue to -16.7 LUFS");
    assert.equal(describeTimelineCommand(loud({ clipId: "cl_line" })), "Set cl_line to -16.7 LUFS");
    const asked = (command: unknown) => ModelEditorRequestSchema.safeParse({ summary: "Every line to one loudness", commands: [command] }).success;
    assert.deepEqual([asked(loud({ trackId: "tr_dialogue" })), asked(loud({ clipId: "cl_line" })), asked({ ...loud({ trackId: "tr_dialogue" }), lufs: -60 })], [true, true, false]);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /match-loudness \(clipId, trackId, lufs, gains\)/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /or trackId instead to bring every clip on that track to the one figure in one command/);
    assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /leave gains out, each clip's is measured when the request is made/);
  });

  it("measured, it sets each clip's gain as one entry, refused whole where any gain cannot be set", () => {
    const twoLines = valid(apply(mixed(), { kind: "place", trackId: "tr_dialogue", clip: { id: "cl_reply", startFrame: 110, durationFrames: 40, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: BELLS, label: "reply" } } }));
    const measured: MatchLoudnessCommand = { kind: "match-loudness", trackId: "tr_dialogue", lufs: -16.7, gains: [{ clipId: "cl_line", gainDb: 3.2 }, { clipId: "cl_reply", gainDb: -1.4 }] };
    const set = valid(apply(twoLines, measured));
    assert.deepEqual([clipOf(set, "cl_line").gainDb, clipOf(set, "cl_reply").gainDb], [3.2, -1.4]);
    const entry = set.history.undo.at(-1)!;
    assert.deepEqual(entry.kind === "change" ? [entry.label, entry.clips.length] : null, ["Set every clip on tr_dialogue to -16.7 LUFS", 2], "one Undo for the track");
    assert.deepEqual(undoTimelineHistory(set).tracks, twoLines.tracks);
    assert.throws(() => apply(twoLines, { ...measured, gains: [{ clipId: "cl_song", gainDb: 1 }] }), /cl_song is not on Dialogue/);
    assert.throws(() => apply(twoLines, { ...measured, gains: [{ clipId: "cl_line", gainDb: 1 }, { clipId: "cl_line", gainDb: 2 }] }), /sets each clip's gain once/);
    assert.throws(() => apply(set, measured), /changes nothing/, "gains it already has");
    assert.equal(ModelEditorRequestSchema.safeParse({ summary: "Every line", commands: [{ ...measured, gains: Array.from({ length: 60 }, (_, i) => ({ clipId: `cl_${i}`, gainDb: 1 })) }] }).success, true,
      "sixty lines' gains in the one command a request holds");
  });

  it("an analysed contribution with no ride is the one it was", () => {
    const plan = planOf(mixed());
    for (const item of plan.audio) assert.equal(EffectAudioContributionSchema.safeParse(item).success, true);
    assert.equal(DEFAULT_MIX.speechFirst, true);
  });
});
