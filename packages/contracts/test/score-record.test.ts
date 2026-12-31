import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyScorePatch,
  arkeSpotted,
  ChatSetScorePatchSchema,
  onlySpots,
  spottingLines,
  editScore,
  personIn,
  goingInFor,
  sceneScore,
  SceneOperationRefused,
  ScorePatchRefused,
  ScorePatchSchema,
  SceneSchema,
  scoreWithin,
  orderedShots,
  type SceneRecord,
  type Shot,
} from "../src/index.js";

/*
 * The Score's own records (epic 3511, slice 2): what turn 291 adds to a scene, written by one
 * bounded patch and checked against the scene's script, beat 9 of the creek as the notes score it.
 */

const blocks = ["blk_reach", "blk_wait", "blk_thumb", "blk_lips", "blk_water", "blk_no"];
const scriptBlocks = [
  { id: "blk_reach", kind: "action" as const, text: "Ade reaches for his water." },
  { id: "blk_wait", kind: "dialogue" as const, speaker: "ife", text: "Wait." },
  { id: "blk_thumb", kind: "action" as const, text: "Her thumb across his lower lip." },
  { id: "blk_lips", kind: "dialogue" as const, speaker: "ife", text: "You have something on your lips." },
  { id: "blk_water", kind: "dialogue" as const, speaker: "ife", text: "More water?" },
  { id: "blk_no", kind: "dialogue" as const, speaker: "ade", text: "No." },
];
const digest = `sha256:${"a".repeat(64)}` as never;
const shot = (id: string, number: number, camera: string, covers: string[]): Shot => ({
  id: id as Shot["id"], number, title: `Shot ${number}`, description: "@ade and @ife", camera, durationSec: 3,
  covers: covers.map((blockId) => ({ blockId, textDigest: digest })),
});
const scene = (score?: SceneRecord["score"]): SceneRecord => ({
  id: "sc_04" as never, number: 4, slug: "the-creek", title: "The creek", status: "accepted", version: 14,
  script: { blocks: scriptBlocks },
  shots: [
    shot("sh_1", 1, "Two-shot through the windscreen", ["blk_reach", "blk_wait"]),
    shot("sh_2", 2, "Insert: his mouth and her thumb", ["blk_thumb"]),
    shot("sh_3", 3, "Ade's close, from beside her seat", ["blk_lips"]),
    shot("sh_4", 4, "Two-shot through the windscreen", ["blk_water", "blk_no"]),
  ],
  ...(score === undefined ? {} : { score }),
});

describe("a Score patch", () => {
  it("writes beat 9 as the notes score it, and the scene reads it back strictly", () => {
    const score = applyScorePatch(undefined, ScorePatchSchema.parse({
      goingIn: "She has just heard that his father died when he was seventeen. The car has gone quiet.",
      people: { ife: { want: "to see what he does", hide: "she means it" }, ade: { want: "for it not to stop", hide: "everything" } },
      beats: { "bt_wait": { from: "blk_reach", name: "Wait.", turn: "talk → touch", feel: "held breath", tempo: "slow", tell: "the bottle cracks",
        intent: "A moment of seduction. Ade curious, slightly surprised, subtle.", nots: ["holding his eyes", "a bitten lip"] } },
      lines: { blk_wait: { playing: "to stop him; to claim the moment", body: "low, nearly under her breath", eyes: "on his mouth, not his eyes",
        looks: [{ who: "ife", at: "his mouth" }, { who: "ade", at: "her face", atSec: 0.4 }], listener: "he stops mid-reach", cue: "straight-in" },
        blk_thumb: { sec: 1.8, looks: [{ who: "ife", at: "his eyes", atSec: 1.2, glance: true }] } },
      setUps: { C: { name: "Two-shot", camera: "Two-shot through the windscreen", lines: ["blk_reach", "blk_wait"] }, E: { camera: "Ade's close, from beside her seat", lens: "85 mm" } },
      locks: [{ kind: "still", text: "Parked, engine off; nothing passes the windows" }, { kind: "sides", text: "The creek behind her, on her side" }],
      sound: { bed: "the engine ticking, water on the stones", music: "none", cues: [{ blockId: "blk_no", text: "the bottle cracks" }] },
    }), blocks)!;
    assert.equal(score.beats?.[0]?.id, "bt_wait");
    assert.equal(score.lines?.blk_thumb?.looks?.[0]?.glance, true);
    assert.deepEqual(score.setUps?.map((setUp) => setUp.letter), ["C", "E"]);
    // The scene it lives on parses as strictly as any scene.
    assert.ok(SceneSchema.parse({ ...scene(), score }));
  });

  it("sets, clears with null and leaves what it does not name, field by field", () => {
    const first = applyScorePatch(undefined, { lines: { blk_wait: { playing: "to stop him", body: "low" } } }, blocks)!;
    const second = applyScorePatch(first, { lines: { blk_wait: { body: null, eyes: "on his mouth" } } }, blocks)!;
    assert.deepEqual(second.lines?.blk_wait, { playing: "to stop him", eyes: "on his mouth" });
    const people = applyScorePatch(applyScorePatch(undefined, { people: { ife: { want: "to see", hide: "it" } } }, blocks), { people: { ife: { hide: null } } }, blocks)!;
    assert.deepEqual(people.people, { ife: { want: "to see" } });
    // An emptied list is cleared, and an emptied Score is no Score.
    assert.equal(applyScorePatch(first, { lines: { blk_wait: null } }, blocks), undefined);
    const beat = applyScorePatch(undefined, { beats: { bt_one: { from: "blk_reach", nots: ["a stare"] } } }, blocks)!;
    assert.deepEqual(applyScorePatch(beat, { beats: { bt_one: { nots: [] } } }, blocks)!.beats, [{ id: "bt_one", from: "blk_reach" }]);
  });

  it("keeps beats in the script's order, and refuses a line the script does not hold or two beats on one line", () => {
    const score = applyScorePatch(undefined, { beats: { bt_b: { from: "blk_lips" }, bt_a: { from: "blk_reach" } } }, blocks)!;
    assert.deepEqual(score.beats?.map((beat) => beat.id), ["bt_a", "bt_b"]);
    assert.throws(() => applyScorePatch(undefined, { lines: { blk_gone: { playing: "to go" } } }, blocks), ScorePatchRefused);
    assert.throws(() => applyScorePatch(score, { beats: { bt_c: { from: "blk_lips" } } }, blocks), /two beats begin on blk_lips/);
    assert.throws(() => applyScorePatch(undefined, { beats: { bt_c: { name: "No start" } } }, blocks), /names no line it begins on/);
    assert.throws(() => applyScorePatch(undefined, { sound: { cues: [{ blockId: "blk_gone", text: "a crack" }] } }, blocks), ScorePatchRefused);
  });

  it("is bounded on the wire, never on the read path", () => {
    assert.equal(ScorePatchSchema.safeParse({ goingIn: "x".repeat(2001) }).success, false);
    assert.equal(ScorePatchSchema.safeParse({ beats: { "beat 9": { from: "blk_reach" } } }).success, false, "a beat id is bt_<slug>");
    assert.equal(ScorePatchSchema.safeParse({ setUps: { c: { camera: "two-shot" } } }).success, false, "a set-up is a capital letter");
    assert.ok(SceneSchema.parse({ ...scene(), score: { goingIn: "x".repeat(5000) } }));
  });
});

describe("a Score's orphans and a shot's beat (codex on PR 3515)", () => {
  it("lets go of a line's staves whose block the script no longer holds, and still refuses to set one", () => {
    const orphaned = { lines: { blk_gone: { playing: "to go" }, blk_wait: { playing: "to stop him" } } };
    assert.deepEqual(applyScorePatch(orphaned, { lines: { blk_gone: null } }, blocks), { lines: { blk_wait: { playing: "to stop him" } } });
    assert.throws(() => applyScorePatch(orphaned, { lines: { blk_gone: { body: "still" } } }, blocks), ScorePatchRefused);
  });

  it("puts a shot in the beat of its earliest line in the script, whatever order its citations are in", () => {
    const record = scene({ beats: [{ id: "bt_reach", from: "blk_reach" }, { id: "bt_lips", from: "blk_lips" }] });
    const shots = orderedShots(record);
    const shuffled = { ...record, shots: [{ ...shots[0]!, covers: [{ blockId: "blk_lips", textDigest: digest }, { blockId: "blk_reach", textDigest: digest }] }] } as SceneRecord;
    const view = sceneScore({ scene: shuffled, beats: [], defaults: undefined, nameOf: () => undefined });
    assert.deepEqual(view.beats.map((beat) => beat.shotIds), [["sh_1"], []]);
  });
});

describe("the scene's Score written by its command", () => {
  it("versions nothing for a patch that changes nothing, and names the line it cannot find", () => {
    const written = editScore(scene(), { goingIn: "The car has gone quiet." });
    assert.equal(written.score?.goingIn, "The car has gone quiet.");
    assert.throws(() => editScore(written, { goingIn: "The car has gone quiet." }), (error: unknown) => error instanceof SceneOperationRefused && /already reads this way/.test(error.message));
    assert.throws(() => editScore(scene(), { lines: { blk_gone: { playing: "to go" } } }), (error: unknown) => error instanceof SceneOperationRefused && /blk_gone/.test(error.message));
    assert.equal(editScore(written, { goingIn: null }).score, undefined, "a Score cleared leaves no field behind");
  });
});

describe("the Score read with its records", () => {
  it("gathers lines into the Score's own beats, each shot in the beat its first line falls in", () => {
    const view = sceneScore({
      scene: scene({ beats: [{ id: "bt_reach", from: "blk_reach", turn: "talk → touch", feel: "held breath", tempo: "slow" }, { id: "bt_water", from: "blk_water", name: "More water?" }] }),
      beats: [["sh_1", "sh_2", "sh_3", "sh_4"]], defaults: undefined, nameOf: () => undefined,
    });
    assert.deepEqual(view.beats.map((beat) => [beat.id ?? null, beat.number, beat.name, beat.shotIds, beat.lines.map((line) => line.key)]), [
      ["bt_reach", 1, "Wait.", ["sh_1", "sh_2", "sh_3"], ["blk_reach", "blk_wait", "blk_thumb", "blk_lips"]],
      ["bt_water", 2, "More water?", ["sh_4"], ["blk_water", "blk_no"]],
    ]);
    assert.equal(view.beats[0]!.turn, "talk → touch");
    assert.equal(view.beats[0]!.tempo, "slow");
    assert.equal(view.recorded, true);
  });

  it("reads a line before the first beat as a beat of its own, and a line's staves beside it", () => {
    const view = sceneScore({
      scene: scene({ beats: [{ id: "bt_lips", from: "blk_lips" }], lines: { blk_wait: { playing: "to stop him" } } }),
      beats: [], defaults: undefined, nameOf: () => undefined,
    });
    assert.deepEqual(view.beats.map((beat) => [beat.id ?? null, beat.lines.length]), [[null, 3], ["bt_lips", 3]]);
    assert.deepEqual(view.beats[0]!.lines[1]!.staves, { playing: "to stop him" });
  });

  it("letters the Score's own set-ups first, a shot on one when its camera words are the set-up's", () => {
    const view = sceneScore({
      scene: scene({ setUps: [{ letter: "C", name: "Two-shot", camera: "Two-shot through the windscreen." }, { letter: "E", camera: "Ade's close, from beside her seat" }] }),
      beats: [], defaults: undefined, nameOf: () => undefined,
    });
    assert.deepEqual(view.setUps.map((setUp) => [setUp.letter, setUp.shotIds, setUp.name ?? null]), [
      ["C", ["sh_1", "sh_4"], "Two-shot"], ["E", ["sh_3"], null], ["A", ["sh_2"], null],
    ]);
  });

  it("reads a beat's going in and its people over the scene's", () => {
    const record = scene({ goingIn: "Quiet.", people: { ife: { want: "to see", hide: "it" } } });
    assert.equal(goingInFor(record, undefined), "Quiet.");
    assert.equal(goingInFor(record, { goingIn: "After the news." }), "After the news.");
    assert.deepEqual(personIn(record, { people: { ife: { want: "to cross the line" } } }, "ife"), { want: "to cross the line", hide: "it" });
    assert.equal(personIn(record, undefined, "ade"), undefined);
  });
});

describe("a Score's spotted sounds (turn 294, step 2)", () => {
  const take = "tk_01J8E0000000000000000000T1";
  it("links only a chosen effect or timed room dip and keeps the person's original placement", () => {
    const spot = { lane: "effect" as const, takeId: take, atSec: 2, what: "Knock", followWord: "blk_wait" };
    const patch = { spots: { sp_knock: spot } };
    assert.equal(ChatSetScorePatchSchema.safeParse(patch).success, false);
    const linked = applyScorePatch(undefined, ScorePatchSchema.parse(patch), blocks)!;
    assert.equal(scoreWithin(linked, new Set())?.spots?.[0]?.followWord, "blk_wait", "a lost line can be relinked");
    const back = applyScorePatch(linked, { spots: { sp_knock: { followWord: null } } }, blocks);
    assert.deepEqual(back?.spots, [{ id: "sp_knock", lane: "effect", takeId: take, atSec: 2, what: "Knock", by: "person" }]);
    for (const lane of ["music", "room", "line"] as const) {
      assert.throws(() => applyScorePatch(undefined, { spots: { sp_knock: { ...spot, lane } } }, blocks));
    }
  });
  it("keeps a spot in its take's own seconds, merges a change, takes a flag away, and keeps them in the order heard", () => {
    const placed = applyScorePatch(undefined, ScorePatchSchema.parse({ spots: {
      sp_crack: { lane: "effect", takeId: take, atSec: 19.6, what: "Plastic bottle cracks in his fist", loud: "loud", near: "close" },
      sp_wait: { lane: "line", takeId: take, atSec: 2.1, endSec: 2.6, blockId: "blk_wait", offScreen: true },
    } }), blocks)!;
    assert.deepEqual(placed.spots?.map((spot) => [spot.id, spot.atSec, spot.by]), [["sp_wait", 2.1, "person"], ["sp_crack", 19.6, "person"]]);
    const nudged = applyScorePatch(placed, { spots: { sp_crack: { atSec: 19.642, loud: null }, sp_wait: { offScreen: false } } }, blocks)!;
    assert.deepEqual(nudged.spots?.find((spot) => spot.id === "sp_crack"), { id: "sp_crack", lane: "effect", takeId: take, atSec: 19.642, what: "Plastic bottle cracks in his fist", near: "close", by: "person" });
    assert.equal(nudged.spots?.find((spot) => spot.id === "sp_wait")?.offScreen, undefined, "a flag set false is not kept");
    assert.equal(applyScorePatch(nudged, { spots: { sp_crack: null, sp_wait: null } }, blocks), undefined, "the last spot taken away leaves no Score");
  });

  it("refuses a spot with no take or time, a line with no line, a line the script does not hold, and one that ends before it starts", () => {
    assert.throws(() => applyScorePatch(undefined, { spots: { sp_a: { lane: "effect", what: "A knock" } } }, blocks), /sp_a needs its lane, its take and when/);
    assert.throws(() => applyScorePatch(undefined, { spots: { sp_b: { lane: "line", takeId: take, atSec: 1 } } }, blocks), /sp_b is a line and names no line/);
    assert.throws(() => applyScorePatch(undefined, { spots: { sp_c: { lane: "line", takeId: take, atSec: 1, blockId: "blk_gone" } } }, blocks), /blk_gone is not a line of this scene's script/);
    assert.throws(() => applyScorePatch(undefined, { spots: { sp_d: { lane: "room", takeId: take, atSec: 8, endSec: 6, dip: true } } }, blocks), /sp_d ends before it starts/);
    assert.equal(ScorePatchSchema.safeParse({ spots: { "Bad id": { lane: "effect" } } }).success, false, "a spot's id is sp_<slug>");
  });

  it("lets a line's spot go with its line when the script loses it, and keeps every other spot: they are the picture's", () => {
    const score = { spots: [
      { id: "sp_wait", lane: "line" as const, takeId: take, atSec: 2.1, blockId: "blk_wait", by: "arke" as const },
      { id: "sp_seat", lane: "effect" as const, takeId: take, atSec: 6.4, what: "Leather seat creaks", by: "arke" as const },
    ] };
    assert.deepEqual(scoreWithin(score, new Set(["blk_reach"]))?.spots?.map((spot) => spot.id), ["sp_seat"]);
  });
});

describe("Arke's spotting (turn 294, step 3)", () => {
  const take = "tk_01J8E0000000000000000000T1";
  it("stamps every spot a conversation places as Arke's, and takes no word from it about who placed one", () => {
    const patch = ChatSetScorePatchSchema.parse({ spots: { sp_crack: { lane: "effect", takeId: take, atSec: 19.6, what: "Plastic bottle cracks" }, sp_gone: null } });
    assert.deepEqual(arkeSpotted(patch).spots, { sp_crack: { lane: "effect", takeId: take, atSec: 19.6, what: "Plastic bottle cracks", by: "arke" }, sp_gone: null });
    assert.equal(ChatSetScorePatchSchema.safeParse({ spots: { sp_crack: { atSec: 1, by: "person" } } }).success, false);
    const plain = { goingIn: "Quiet." };
    assert.equal(arkeSpotted(plain), plain, "a patch with no spots is left as it is");
    const placed = applyScorePatch(undefined, arkeSpotted(patch), blocks)!;
    assert.equal(placed.spots?.[0]?.by, "arke");
  });

  it("is a spotting card only when spots are all the patch touches", () => {
    assert.equal(onlySpots({ spots: { sp_a: null } }), true);
    assert.equal(onlySpots({ spots: {}, goingIn: undefined }), true, "a field left absent is not touched");
    assert.equal(onlySpots({ spots: { sp_a: null }, goingIn: "Quiet." }), false);
    assert.equal(onlySpots({ goingIn: "Quiet." }), false);
  });

  it("counts each lane as the card leaves it: lines, effects, the room's bed and dips, music or none", () => {
    const spot = (id: string, lane: "line" | "effect" | "room" | "music", extra: object = {}) => ({ id, lane, takeId: take, atSec: 1, by: "arke" as const, ...extra });
    assert.deepEqual(spottingLines([
      spot("sp_l1", "line", { blockId: "blk_wait" }), spot("sp_l2", "line", { blockId: "blk_reach" }),
      spot("sp_fx", "effect", { what: "A knock" }), spot("sp_bed", "room", { what: "Creek at night" }), spot("sp_dip", "room", { endSec: 3, dip: true }),
      spot("sp_music", "music", { none: true }),
    ]), [{ label: "Lines", detail: "2" }, { label: "Effects", detail: "1" }, { label: "Room", detail: "1 · 1 dip" }, { label: "Music", detail: "None" }]);
    assert.deepEqual(spottingLines([spot("sp_dip", "room", { endSec: 3, dip: true }), spot("sp_dip2", "room", { endSec: 5, dip: true })], 2),
      [{ label: "Room", detail: "2 dips" }, { label: "Removed", detail: "2" }]);
    assert.deepEqual(spottingLines([spot("sp_m", "music", { endSec: 9, what: "Low strings" })]), [{ label: "Music", detail: "1" }]);
  });
});
