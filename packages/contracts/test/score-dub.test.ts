import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DUB_PICTURE_SEC, DUB_PART_SEC, dubPictureTimeline, ModelWorldChatActionSchema, scoreDubPlan, sceneSoundBoard, seedStoryPictureTimeline, applyTimelineCommands, basePictureTrack, dubSplitPrompt, dubStemLane, layDubCommands, moveDubPieceCommands, originalSoundTimeline, dubLevel, parseStemFileName, sceneDubSet, stemFileName, type ArtifactSidecar, type ProductionBundle, type Scene, type SceneScore, type ScoreLine, type ScoreSpot } from "../src/index.js";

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

describe("Lay on Cut (design turn 294, step 5)", () => {
  const dub = (id: string, part: number, parts: number, startFrame: number, endFrame: number, created: string, extra: Record<string, unknown> = {}) => ({
    id, kind: "audio", file: `${id}.wav`, hash: "sha256:0", origin: "generated", links: [], production: "film", created, ...extra,
    generation: { source: "dub", productionId: "film", sceneId: "sc_creek", name: "Dub · The creek", part, parts, fromSec: startFrame / 24, toSec: endFrame / 24,
      startFrame, endFrame, voices: [], prompt: "p", provider: "fal", model: "seed-audio-1.5-dub", estimatedMicroUsd: 1, costMicroUsd: null },
  }) as unknown as ArtifactSidecar;

  it("lays the newest dub of the scene, each part the newest filed for it, and refuses one not all back or made against two cuts", () => {
    const old = dub("ar_old", 1, 1, 0, 336, "2026-12-18T10:00:00Z");
    const first = dub("ar_p1", 1, 2, 0, 168, "2026-12-18T11:00:00Z"), second = dub("ar_p2", 2, 2, 168, 336, "2026-12-18T11:01:00Z");
    assert.equal(sceneDubSet([], "film", "sc_creek"), null, "no dub, nothing to lay");
    assert.deepEqual(sceneDubSet([old, first, second], "film", "sc_creek"), { parts: [
      { artifactId: "ar_p1", part: 1, parts: 2, fromSec: 0, toSec: 7, startFrame: 0, endFrame: 168 },
      { artifactId: "ar_p2", part: 2, parts: 2, fromSec: 7, toSec: 14, startFrame: 168, endFrame: 336 },
    ] });
    assert.deepEqual(sceneDubSet([old, first], "film", "sc_creek"), { refusal: "Part 2 of the dub has not come back yet." });
    const elsewhere = dub("ar_p2b", 2, 2, 170, 338, "2026-12-18T11:02:00Z");
    assert.match((sceneDubSet([first, elsewhere], "film", "sc_creek") as { refusal: string }).refusal, /different cuts/);
    assert.equal(sceneDubSet([dub("ar_gone", 1, 1, 0, 336, AT, { retiredAt: AT })], "film", "sc_creek"), null, "a dub taken off the shelf is not laid");
  });

  it("asks the split for the voices, the part's effects and its room in the cues' own words", () => {
    const board = creek([
      spot("sp_bottle", "effect", T2, 0.3, { what: "Water bottle lifted from the cup holder." }),
      spot("sp_car", "effect", T3, 1, { what: "A car passes", endSec: 3 }),
      spot("sp_room", "room", T1, 0, { what: "Creek at night, through glass" }),
      spot("sp_dip", "room", T2, 2, { endSec: 5, dip: true }),
    ], []);
    const whole = dubSplitPrompt(board, { fromSec: 0, toSec: 14 });
    assert.match(whole, /^Split this recording into separate tracks/);
    assert.match(whole, /\nVoices: every spoken word, breath and laugh, as one track\.\n/);
    assert.match(whole, /\nSound effects, each as a track of its own: Water bottle lifted from the cup holder; A car passes\.\n/);
    assert.match(whole, /\nRoom tone: Creek at night, through glass\.\nKeep any music as a track of its own\.$/);
    // The second part (10 to 14 s) has the car and the scene's bed, and not the bottle at 4.3 s.
    assert.match(dubSplitPrompt(board, { fromSec: 10, toSec: 14 }), /\nSound effects, each as a track of its own: A car passes\.\n/);
    assert.match(dubSplitPrompt(creek([], []), { fromSec: 0, toSec: 14 }), /\nSound effects: every sound that is not a voice, the room or music\.\nRoom tone: the place's steady background sound\./);
  });

  it("sorts what the split returns into voices, effects and room, as the film's toast and night splits came back", () => {
    const lane = (type: string, description: string) => dubStemLane({ type, description });
    assert.equal(lane("speaker", "Human voices: conversation, laughter, breathing of a man and a woman"), "voices");
    assert.equal(lane("sfx", "Foreground sound effects: car doors, engine, paper, plastic bags, a bottle"), "effects");
    assert.equal(lane("sfx", "Background ambience: night air, insects, water, distant traffic, room tone"), "room");
    assert.equal(lane("sfx", "room tone (low air-conditioning hum in a large empty room)"), "room");
    assert.equal(lane("sfx", "chair sound effect"), "effects");
    assert.equal(lane("bgm", "All background music"), "music");
    const name = stemFileName(2, "sfx", "Background ambience: night air, insects", "wav");
    assert.equal(name, "stem-3-sfx-background-ambience-night-air-insects.wav");
    assert.deepEqual(parseStemFileName(`.staging/lay-dub/film/x/${name}`), { index: 2, type: "sfx", description: "background ambience night air insects" });
    assert.equal(dubStemLane(parseStemFileName(name)!), "room", "the lane read back from the landed file's name");
    assert.equal(parseStemFileName("output-1.wav"), null);
  });

  it("lays each lane on a track of its kind at its part's frames, and mutes the scene's takes, as one set of edits", () => {
    const made = production([{ id: "sh_1", durationSec: 4 }, { id: "sh_2", durationSec: 6 }, { id: "sh_3", durationSec: 4 }], [[T1, "sh_1"], [T2, "sh_2"], [T3, "sh_3"]]);
    const timeline = seedStoryPictureTimeline(made);
    let n = 0;
    const commands = layDubCommands(timeline, { startFrame: 0, endFrame: 336 }, [
      { startFrame: 0, endFrame: 240, lanes: { voices: { artifactId: "ar_01J8E00000000000000000V001", label: "voices 1" }, effects: { artifactId: "ar_01J8E00000000000000000E001", label: "effects 1" }, room: { artifactId: "ar_01J8E00000000000000000R001", label: "room 1" } } },
      { startFrame: 240, endFrame: 336, lanes: { voices: { artifactId: "ar_01J8E00000000000000000V002", label: "voices 2" }, room: { artifactId: "ar_01J8E00000000000000000R002", label: "room 2" } } },
    ], () => `cl_dub-${++n}` as const);
    const laid = applyTimelineCommands(timeline, commands);
    const track = (kind: string) => laid.tracks.find(candidate => candidate.kind === kind)!;
    assert.deepEqual(track("dialogue").clips.map(clip => [clip.startFrame, clip.durationFrames, clip.source.kind === "artifact" ? clip.source.artifactId : null, clip.role]),
      [[0, 240, "ar_01J8E00000000000000000V001", "dialogue"], [240, 96, "ar_01J8E00000000000000000V002", "dialogue"]]);
    assert.deepEqual(laid.tracks.find(candidate => candidate.name.startsWith("Effects"))!.clips.map(clip => clip.source.kind === "artifact" ? clip.source.artifactId : null), ["ar_01J8E00000000000000000E001"]);
    assert.deepEqual(track("ambience").clips.map(clip => [clip.startFrame, clip.role]), [[0, "ambience"], [240, "ambience"]]);
    assert.ok(basePictureTrack(laid)!.clips.every(clip => clip.audio === "mute"), "the takes' own sound is muted, and kept");
    assert.equal(basePictureTrack(laid)!.clips.length, 3);
    // A free track of the kind is used; one already holding sound in the stretch is passed over.
    const again = layDubCommands(laid, { startFrame: 0, endFrame: 336 }, [{ startFrame: 0, endFrame: 336, lanes: { voices: { artifactId: "ar_01J8E00000000000000000V003", label: "v" } } }], () => "cl_dub-9");
    assert.equal(again.filter(command => command.kind === "add-track").length, 1, "the first Dialogue track is taken in that stretch, so another is added");
    assert.equal(again.filter(command => command.kind === "set-clip-audio").length, 0, "takes already muted are left as they are");
  });
});

describe("a dub's sound moved onto its cue (design turn 294, rule 9)", () => {
  const LANE = "ar_01J8E00000000000000000E001";
  const laneOf = (timeline: ReturnType<typeof seedStoryPictureTimeline>) => laneTrack(timeline).clips
    .map(clip => [clip.startFrame, clip.durationFrames, clip.sourceInFrames]);
  const laneTrack = (timeline: ReturnType<typeof seedStoryPictureTimeline>) => timeline.tracks.find(track => track.name === "Effects 1")!;
  function laid() {
    const made = production([{ id: "sh_1", durationSec: 4 }, { id: "sh_2", durationSec: 6 }], [[T1, "sh_1"], [T2, "sh_2"]]);
    const timeline = seedStoryPictureTimeline(made);
    return applyTimelineCommands(timeline, layDubCommands(timeline, { startFrame: 0, endFrame: 240 },
      [{ startFrame: 0, endFrame: 240, lanes: { effects: { artifactId: LANE, label: "effects" } } }], () => "cl_lane"));
  }

  it("moves a late sound's piece earlier onto its cue, trims the clip before it, and moves it back to leave the lane as it was", () => {
    const timeline = laid();
    let n = 0;
    const ids = () => `cl_piece-${++n}` as const;
    // The crack is 12 frames late: its piece, frames 100 to 130, goes to 88.
    const early = moveDubPieceCommands(timeline, "cl_lane", { fromFrame: 100, toFrame: 130 }, -12, ids)!;
    const moved = applyTimelineCommands(timeline, early);
    assert.deepEqual(laneOf(moved), [[0, 88, 0], [88, 30, 100], [130, 110, 130]], "the clip before ends where the piece now starts; a gap of silence after it");
    // Back: the piece returns to frame 100, and the clip before lengthens into its own sound again.
    const back = moveDubPieceCommands(moved, laneTrack(moved).clips[1]!.id, { fromFrame: 88, toFrame: 118 }, 12, ids)!;
    assert.deepEqual(laneOf(applyTimelineCommands(moved, back)), [[0, 100, 0], [100, 30, 100], [130, 110, 130]], "every frame of the file where it was");
  });

  it("moves an early sound later, trimming the clip after it, and refuses a move that would swallow a whole clip", () => {
    const timeline = laid();
    let n = 0;
    const ids = () => `cl_piece-${++n}` as const;
    const later = applyTimelineCommands(timeline, moveDubPieceCommands(timeline, "cl_lane", { fromFrame: 100, toFrame: 130 }, 6, ids)!);
    assert.deepEqual(laneOf(later), [[0, 100, 0], [106, 30, 100], [136, 104, 136]]);
    // Back, the clip after lengthens at its head into its own sound again (codex on PR 3779).
    const back = moveDubPieceCommands(later, laneTrack(later).clips[1]!.id, { fromFrame: 106, toFrame: 136 }, -6, ids)!;
    assert.deepEqual(laneOf(applyTimelineCommands(later, back)), [[0, 100, 0], [100, 30, 100], [130, 110, 130]], "every frame of the file where it was");
    assert.equal(moveDubPieceCommands(timeline, "cl_lane", { fromFrame: 10, toFrame: 40 }, -12, ids), null, "no room before the lane's first frames");
    assert.equal(moveDubPieceCommands(timeline, "cl_lane", { fromFrame: 100, toFrame: 130 }, 0, ids), null);
  });
});

describe("listening to a dub (design turn 294d)", () => {
  it("plays the scene as it sounded before its dub: the dub's lanes off, its takes unmuted, every other track as it is", () => {
    const made = production([{ id: "sh_1", durationSec: 4 }, { id: "sh_2", durationSec: 6 }, { id: "sh_3", durationSec: 4 }], [[T1, "sh_1"], [T2, "sh_2"], [T3, "sh_3"]]);
    const seeded = seedStoryPictureTimeline(made);
    const VOICES = "ar_01J8E00000000000000000V001", SONG = "ar_01J8E00000000000000000M001";
    const laid = applyTimelineCommands(seeded, [
      ...layDubCommands(seeded, { startFrame: 0, endFrame: 240 }, [{ startFrame: 0, endFrame: 240, lanes: { voices: { artifactId: VOICES, label: "voices" } } }], () => "cl_voices"),
      { kind: "add-track", trackId: "tr_song", trackKind: "music", name: "Song" },
      { kind: "place", trackId: "tr_song", clip: { id: "cl_song", startFrame: 0, durationFrames: 336, sourceInFrames: 0, source: { kind: "artifact", artifactId: SONG, label: "Song" } } },
      // The next scene's shot muted by its own editor: not this scene's to unmute.
      { kind: "set-clip-audio", clipId: basePictureTrack(seeded)!.clips[2]!.id, audio: "mute" },
    ]);
    const original = originalSoundTimeline(laid, { startFrame: 0, endFrame: 240 }, new Set([VOICES]));
    const all = (timeline: typeof laid) => timeline.tracks.flatMap(track => track.clips);
    assert.equal(all(original).some(clip => clip.id === "cl_voices"), false, "the dub's voices are taken off");
    assert.equal(all(original).some(clip => clip.id === "cl_song"), true, "the song stays");
    assert.deepEqual(basePictureTrack(original)!.clips.map(clip => clip.audio ?? "keep"), ["keep", "keep", "mute"], "the scene's takes play their own sound; the shot after it stays as the Cut has it");
    assert.equal(basePictureTrack(laid)!.clips[0]!.audio, "mute", "the Cut itself is never changed");
  });

  it("draws a lane's level from silence at −60 dBFS to full scale at 0", () => {
    assert.deepEqual([dubLevel(-120), dubLevel(-60), dubLevel(-30), dubLevel(0), dubLevel(3)], [0, 0, 0.5, 1, 1]);
  });
});

