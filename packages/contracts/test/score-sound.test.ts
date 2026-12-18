import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyTimelineCommands, sceneSoundBoard, seedStoryPictureTimeline, type ProductionBundle, type Scene, type SceneScore, type ScoreLine } from "../src/index.js";

/**
 * The Score's Sound view, its board (design turn 294, step 1): the scene's stretch of the cut on its
 * own clock, each shot with its set-up, and each person's lines in the shot that plays them, before
 * any cue says where in that shot they are heard.
 */

const AT = "2026-12-17T12:00:00Z";
function scene(id: string, number: number, shots: Array<{ id: string; durationSec: number }>): Scene {
  return { id, number, order: number, slug: id, title: id, status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({ id: shot.id, number: index + 1, title: shot.id, description: shot.id, durationSec: shot.durationSec })) };
}
function production(): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "creek", format: "video", title: "Creek", status: "in-progress", frameRate: 24, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [],
    // The drive is 4 s; the creek is three shots of 2, 4 and 6 s; the bridge is not laid out.
    scenes: [scene("sc_drive", 1, [{ id: "sh_d1", durationSec: 4 }]), scene("sc_creek", 2, [{ id: "sh_c1", durationSec: 2 }, { id: "sh_c2", durationSec: 4 }, { id: "sh_c3", durationSec: 6 }]),
      scene("sc_bridge", 3, [{ id: "sh_b1", durationSec: 3 }])],
    sceneFiles: {}, episodes: [], episodeFiles: {}, takes: [], reviews: [], selections: {}, spine: null, cut: { audio: [], overlays: [] }, editorRequests: [], takeMediaInfo: {},
  };
}
const line = (key: string, speaker: string, text: string, shotId?: string, added = false): ScoreLine =>
  ({ key, kind: "dialogue", speaker, text, added, ...(shotId === undefined ? {} : { shotId }) });
const score = (lines: ScoreLine[]): Pick<SceneScore, "beats" | "setUpOf"> =>
  ({ beats: [{ number: 1, name: "One", shotIds: ["sh_c1", "sh_c2", "sh_c3"], lines }], setUpOf: new Map([["sh_c1", "A"], ["sh_c2", "B"], ["sh_c3", "A"]]) });

describe("the Score's sound board", () => {
  it("draws the scene's stretch of the cut on its own clock, each shot with its set-up", () => {
    const made = production();
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([]) })!;
    assert.deepEqual([board.startFrame, board.endFrame, board.sec], [96, 384, 12], "the creek starts after the drive's 4 s, and runs 12 s");
    assert.deepEqual(board.shots.map(shot => [shot.atSec, shot.sec, shot.setUp]), [[0, 2, "A"], [2, 4, "B"], [6, 6, "A"]]);
    assert.equal(sceneSoundBoard({ production: made, timeline, sceneId: "sc_bridge", score: score([]) }), null, "a scene the cut has no stretch of has no board");
  });

  it("puts each line in the shot that plays it, a lane a speaker in the order they first speak, and counts what the cut does not play", () => {
    const made = production();
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([
      line("l1", "ife", "Wait.", "sh_c1"),
      line("l2", "ade", "Nobody has called me that since.", "sh_c2"),
      line("l3", "ife", "You have something on your lips.", "sh_c2", true),
      line("l4", "ade", "No.", "sh_c3"),
      line("l5", "ade", "Not yet shot.", undefined),
      { key: "l6", kind: "action", text: "She leans in.", added: false, shotId: "sh_c2" },
    ]) })!;
    assert.deepEqual(board.lanes.map(lane => lane.speaker), ["ife", "ade"]);
    const at = (key: string) => board.lanes.flatMap(lane => lane.lines).find(entry => entry.key === key)!;
    assert.deepEqual([at("l1").atSec, at("l1").endSec], [0, 2], "alone in its shot, a line has the whole of it");
    // Two lines in one shot share its span, in the script's order, until a cue times them.
    assert.deepEqual([at("l2").atSec, at("l2").endSec, at("l3").atSec, at("l3").endSec], [2, 4, 4, 6]);
    assert.equal(at("l3").added, true);
    assert.deepEqual([at("l4").atSec, at("l4").endSec], [6, 12]);
    assert.equal(board.unplaced, 1, "a line with no shot in the cut is counted, not drawn; an action is neither");
  });

  it("finds a line in whichever angle of it the cut plays, and draws a placed take's own picture (codex on PR 3699)", () => {
    const made = production();
    // The first angle on the line is cut out; the third covers the same block and stays.
    const timeline = applyTimelineCommands(seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) }), [{ kind: "delete", clipId: "cl_sh-c1" }]);
    const covered = { ...line("l1", "ife", "Wait.", "sh_c1"), blockId: "blk_wait" };
    const shots = [{ id: "sh_c1", covers: [{ blockId: "blk_wait" }] }, { id: "sh_c2" }, { id: "sh_c3", covers: [{ blockId: "blk_wait" }] }];
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([covered]), shots })!;
    assert.deepEqual(board.lanes.flatMap(lane => lane.lines).map(entry => entry.shotId), ["sh_c3"]);
    assert.equal(board.unplaced, 0);
    assert.equal(sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([covered]) })!.unplaced, 1, "without the shots' covers, the Score's own first angle is all there is");
    // A take placed by its own choice keeps its id on the board, so its picture is that take's.
    const take = { id: "tk_01J8E0000000000000000000T9", jobId: "jb_01J8E0000000000000000000J9", coversShots: ["sh_c2"], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" } as ProductionBundle["takes"][number];
    const withTake = { ...made, takes: [take] };
    const swapped = { ...timeline, tracks: timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => clip.id === "cl_sh-c2" ? { ...clip, source: { kind: "take" as const, takeId: take.id, label: "Take 9" } } : clip) })) };
    assert.equal(sceneSoundBoard({ production: withTake, timeline: swapped, sceneId: "sc_creek", score: score([]) })!.shots.find(shot => shot.shotId === "sh_c2")?.takeId, take.id);
  });
});
