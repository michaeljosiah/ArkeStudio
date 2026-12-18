import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DUB_PICTURE_SEC, DUB_PART_SEC, dubPictureTimeline, ModelWorldChatActionSchema, scoreDubPlan, sceneSoundBoard, seedStoryPictureTimeline, applyTimelineCommands, type ProductionBundle, type Scene, type SceneScore, type ScoreLine, type ScoreSpot } from "../src/index.js";

/**
 * The dub's prompt, made from the Score's cues by code (design turn 294, step 4): each line and each
 * effect at its second, the room, no music; a longer scene in parts cut at a shot.
 */

const AT = "2026-12-18T12:00:00Z";
const T1 = "tk_01J8E0000000000000000000T1", T2 = "tk_01J8E0000000000000000000T2", T3 = "tk_01J8E0000000000000000000T3";
function scene(shots: Array<{ id: string; durationSec: number }>): Scene {
  return { id: "sc_creek", number: 4, order: 1, slug: "creek", title: "The creek", status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({ id: shot.id, number: index + 1, title: shot.id, description: shot.id, durationSec: shot.durationSec })) };
}
const take = (id: string, shotId: string) => ({ id, jobId: "jb_01J8E0000000000000000000J1", coversShots: [shotId], kind: "clip", provider: "fal", model: "m",
  provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" });
function production(shots: Array<{ id: string; durationSec: number }>, takes: Array<[string, string]>): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "film", format: "video", title: "Film", status: "in-progress", frameRate: 24, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [], scenes: [scene(shots)],
    sceneFiles: {}, episodes: [], episodeFiles: {}, reviews: [], spine: null, cut: { audio: [], overlays: [] }, editorRequests: [], takeMediaInfo: {},
    takes: takes.map(([id, shotId]) => take(id, shotId)), selections: Object.fromEntries(takes.map(([id, shotId]) => [shotId, { acceptedTakeId: id, trimInSec: 0 }])),
  } as unknown as ProductionBundle;
}
const line = (key: string, speaker: string, text: string, shotId: string): ScoreLine => ({ key, kind: "dialogue", speaker, text, added: false, shotId, blockId: key });
const spot = (id: string, lane: ScoreSpot["lane"], takeId: string, atSec: number, extra: Partial<ScoreSpot> = {}): ScoreSpot => ({ id, lane, takeId, atSec, by: "arke", ...extra });

/** The creek: three shots of 4, 6 and 4 s, each on its own take. */
function creek(spots: ScoreSpot[], lines: ScoreLine[]) {
  const made = production([{ id: "sh_1", durationSec: 4 }, { id: "sh_2", durationSec: 6 }, { id: "sh_3", durationSec: 4 }], [[T1, "sh_1"], [T2, "sh_2"], [T3, "sh_3"]]);
  const score: Pick<SceneScore, "beats" | "setUpOf"> = { beats: [{ number: 1, name: "One", shotIds: ["sh_1", "sh_2", "sh_3"], lines }], setUpOf: new Map() };
  return sceneSoundBoard({ production: made, timeline: seedStoryPictureTimeline(made), sceneId: "sc_creek", score, spots })!;
}
const speakers = [{ sheetId: "ade", name: "Ade", note: "a Nigerian man of forty-three, low and warm" }, { sheetId: "ife", name: "Ife" }];

describe("the dub's prompt", () => {
  it("says each line and each effect at its second, the room and where it falls away, and no music", () => {
    const board = creek([
      spot("sp_nobody", "line", T1, 0.6, { blockId: "blk_nobody", endSec: 2.9 }),
      spot("sp_wait", "line", T2, 1, { blockId: "blk_wait", endSec: 1.4 }),
      spot("sp_bottle", "effect", T2, 0.3, { what: "water bottle lifted from the cup holder", loud: "soft", near: "close" }),
      spot("sp_car", "effect", T3, 1, { what: "A car passes on the road", endSec: 3, offScreen: true, near: "far" }),
      spot("sp_room", "room", T1, 0, { what: "Creek at night, through glass" }),
      spot("sp_dip", "room", T2, 2, { endSec: 5, dip: true }),
      spot("sp_music", "music", T1, 0, { none: true }),
    ], [line("blk_nobody", "ade", "Nobody has called me that since.", "sh_1"), line("blk_wait", "ife", "Wait.", "sh_2")]);
    const plan = scoreDubPlan({ board, speakers, acting: blockId => blockId === "blk_wait" ? "to stop him" : undefined });
    assert.deepEqual(plan.refusals, []);
    assert.equal(plan.parts.length, 1);
    const [part] = plan.parts;
    assert.deepEqual([part!.fromSec, part!.toSec, part!.lines, part!.untimed, part!.effects, part!.room], [0, 14, 2, 0, 2, true]);
    assert.deepEqual(part!.speakers.map(speaker => speaker.name), ["Ade", "Ife"], "reference 1 is the first to speak");
    assert.equal(part!.prompt, [
      "Re-perform the lines in time with the picture, in the same places as the voices in this video, and play each sound at its time, in seconds from the start of the video. No music.",
      "Ade (reference 1): a Nigerian man of forty-three, low and warm.",
      "Ife (reference 2).",
      "Room, the whole 14.0 s: Creek at night, through glass. It falls away from 6.0 to 9.0.",
      "0.6 Ade: \"Nobody has called me that since.\"",
      "4.3 Water bottle lifted from the cup holder, soft, close.",
      "5.0 Ife, to stop him: \"Wait.\"",
      "11.0 to 13.0 A car passes on the road, far off, off screen.",
      "Nothing else: no music.",
    ].join("\n"));
  });

  it("cuts a longer scene into parts at a shot, each timed from its own first frame", () => {
    const board = creek([spot("sp_wait", "line", T2, 1, { blockId: "blk_wait" }), spot("sp_car", "effect", T3, 1, { what: "A car passes" })],
      [line("blk_nobody", "ade", "Nobody.", "sh_1"), line("blk_wait", "ife", "Wait.", "sh_2")]);
    const plan = scoreDubPlan({ board, speakers, maxSec: 10 });
    assert.deepEqual(plan.parts.map(part => [part.fromSec, part.toSec]), [[0, 10], [10, 14]], "4 s and 6 s fit 10; the last shot is a part of its own");
    assert.match(plan.parts[1]!.prompt, /\n1\.0 A car passes\.\n/, "its car at 11 s is 1 s into the second part's video");
    assert.equal(plan.parts[0]!.untimed, 1, "a line no cue times is sent where the board draws it, and counted");
    assert.deepEqual(plan.parts[1]!.speakers, [], "nobody speaks in it, so it is sent no voices");
  });

  it("says an effect that runs on past a part's start again from the next part's first second (codex on PR 3731)", () => {
    const board = creek([spot("sp_car", "effect", T2, 4, { what: "A car passes", endSec: 7 }), spot("sp_wait", "line", T1, 1, { blockId: "blk_wait" })],
      [line("blk_wait", "ife", "Wait.", "sh_1")]);
    const plan = scoreDubPlan({ board, speakers, maxSec: 8 });
    assert.deepEqual(plan.parts.map(part => [part.fromSec, part.toSec]), [[0, 4], [4, 10], [10, 14]]);
    // The car is at 8 to 11 s in the scene: 4 to 6 into the second part, and its last second in the third.
    assert.match(plan.parts[1]!.prompt, /\n4\.0 to 6\.0 A car passes\.\n/);
    assert.match(plan.parts[2]!.prompt, /\n0\.0 to 1\.0 A car passes\.\n/);
  });

  it("says a room placed with an end only where it sounds, and the scene's own bed under the whole part (codex on PR 3731)", () => {
    const board = creek([
      spot("sp_rain", "room", T2, 1, { what: "Rain on the roof", endSec: 3 }),
      spot("sp_wait", "line", T1, 1, { blockId: "blk_wait" }),
    ], [line("blk_wait", "ife", "Wait.", "sh_1")]);
    const plan = scoreDubPlan({ board, speakers, maxSec: 8 });
    // The rain is 5 to 7 s in the scene: in the second part only, from 1 to 3 of it.
    assert.doesNotMatch(plan.parts[0]!.prompt, /Rain on the roof/);
    assert.match(plan.parts[1]!.prompt, /\nRoom, from 1\.0 to 3\.0: Rain on the roof\.\n/);
    assert.doesNotMatch(plan.parts[2]!.prompt, /Rain on the roof/);
    const whole = scoreDubPlan({ board: creek([spot("sp_bed", "room", T1, 0, { what: "Creek at night" }), spot("sp_wait", "line", T1, 1, { blockId: "blk_wait" })],
      [line("blk_wait", "ife", "Wait.", "sh_1")]), speakers, maxSec: 8 });
    assert.ok(whole.parts.every(part => /\nRoom, the whole [0-9.]+ s: Creek at night\./.test(part.prompt)), "a bed with no end is the scene's, in every part");
  });

  it("never ends a part inside a timed line, at a shot or where the model stops (codex on PR 3731)", () => {
    // Ife's line is timed at 9 to 10.5 s in the scene, across the cut from the second shot to the third.
    const lines = [line("blk_wait", "ife", "Wait, I said.", "sh_2")];
    const across = creek([spot("sp_wait", "line", T2, 5, { blockId: "blk_wait", endSec: 6.5 })], lines);
    const atShot = scoreDubPlan({ board: across, speakers, maxSec: 10 });
    assert.deepEqual(atShot.parts.map(part => [part.fromSec, part.toSec]), [[0, 4], [4, 14]], "the cut at 10 s would split the line, so the part ends at 4 s");
    assert.match(atShot.parts[1]!.prompt, /\n5\.0 Ife: "Wait, I said\."\n/);
    assert.deepEqual(atShot.parts[1]!.speakers.map(speaker => speaker.name), ["Ife"]);
    assert.deepEqual(atShot.refusals, []);
    // A shot longer than a part is cut where the model stops, 9 s here, or back where a line running across it starts.
    const inShot = creek([spot("sp_wait", "line", T2, 4.5, { blockId: "blk_wait", endSec: 5.5 })], lines);
    const parts = scoreDubPlan({ board: inShot, speakers, maxSec: 5 }).parts;
    assert.deepEqual(parts.slice(0, 2).map(part => [part.fromSec, part.toSec]), [[0, 4], [4, 8.5]]);
    assert.match(parts[2]!.prompt, /\n0\.0 Ife: "Wait, I said\."\n/);
  });

  it("ends a part where its prompt would run past what the model reads", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
    const board = creek([], [line("blk_a", "ade", words(30), "sh_1"), line("blk_b", "ife", words(30), "sh_2"), line("blk_c", "ade", words(30), "sh_3")]);
    const plan = scoreDubPlan({ board, speakers, maxChars: 900 });
    assert.ok(plan.parts.length >= 2);
    assert.ok(plan.parts.every(part => part.prompt.length <= 900), "no part runs past the model's reading");
    assert.deepEqual(plan.refusals, []);
  });

  it("refuses a scene too short for the model, and one with nothing to hear", () => {
    const short = production([{ id: "sh_1", durationSec: 3 }], [[T1, "sh_1"]]);
    const board = sceneSoundBoard({ production: short, timeline: seedStoryPictureTimeline(short), sceneId: "sc_creek", score: { beats: [], setUpOf: new Map() } })!;
    assert.match(scoreDubPlan({ board, speakers }).refusals[0]!, new RegExp(`at least ${DUB_PICTURE_SEC.min} s`));
    assert.deepEqual(scoreDubPlan({ board: creek([], []), speakers }).refusals, ["Nothing in the scene is spotted to be heard."]);
  });
});

describe("the dub's picture and its card", () => {
  it("draws the dub from the scene's shots alone, each with its own sound, and sends a part of at most three minutes", () => {
    const made = production([{ id: "sh_1", durationSec: 4 }, { id: "sh_2", durationSec: 6 }], [[T1, "sh_1"], [T2, "sh_2"]]);
    const seeded = seedStoryPictureTimeline(made);
    // The cut as an editor leaves it: the first clip muted under a stem, a song on a track of its own, a grade over everything.
    const edited = { ...applyTimelineCommands(seeded, [{ kind: "set-clip-audio", clipId: "cl_sh-1", audio: "mute" }]),
      pictureLook: { grade: "warm" } } as unknown as typeof seeded;
    const withSong = { ...edited, tracks: [...edited.tracks, { id: "tr_song", kind: "audio", name: "Song", order: 5, muted: false, clips: [] }] } as unknown as typeof seeded;
    const dub = dubPictureTimeline(withSong)!;
    assert.deepEqual(dub.tracks.map(track => track.kind), ["picture"], "no other track is sent");
    assert.equal(dub.tracks[0]!.clips.every(clip => clip.audio === undefined), true, "each shot's own sound is heard");
    assert.equal("pictureLook" in dub, false, "nor a grade");
    assert.equal(DUB_PART_SEC, 180);
    // Given a stretch, only its clips, with nothing that only changes how they look (codex on PR 3731):
    // a crossfade or a reframe elsewhere in the film must not stop this scene's dub.
    const framed = { ...seeded, transitions: [{ trackId: seeded.tracks[0]!.id, leftClipId: "cl_sh-1", rightClipId: "cl_sh-2", type: "crossfade", durationFrames: 12, protectJoin: false, protectDuration: false }],
      tracks: seeded.tracks.map(track => ({ ...track, clips: track.clips.map(clip => ({ ...clip, reframe: { zoom: 1.2, x: 0.5, y: 0.5 }, fade: { inFrames: 6 } })) })) } as unknown as typeof seeded;
    const stretch = dubPictureTimeline(framed, { startFrame: 96, endFrame: 240 })!;
    assert.deepEqual(stretch.tracks[0]!.clips.map(clip => clip.id), ["cl_sh-2"]);
    assert.equal(stretch.transitions, undefined);
    assert.equal(stretch.tracks[0]!.clips.some(clip => clip.reframe !== undefined || clip.fade !== undefined), false);
  });

  it("is Arke's to ask for by the scene alone: the parts, voices, prompt and price are the card's", () => {
    const base = { kind: "production-audio-generation", productionId: "film", checkReceiptIds: ["check_01ARZ3NDEKTSV4RRFFQ69G5FAV"] };
    assert.ok(ModelWorldChatActionSchema.safeParse({ ...base, request: { operation: "dub", sceneId: "sc_creek" } }).success);
    assert.equal(ModelWorldChatActionSchema.safeParse({ ...base, request: { operation: "dub", sceneId: "sc_creek", prompt: "Mine." } }).success, false);
  });
});
