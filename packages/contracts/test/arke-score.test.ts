import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { actionLinkChoices, applyScorePatch, isAddedBlock, namedMentions, sceneScore, sceneSetUps, scoreBeatPatch, scoreCoverage, setUpLetter, sha256Hex, type SceneRecord, type Shot } from "../src/index.js";

/*
 * The Score as a view over what a scene holds (design turns 291 and 292, issue 3511): the creek,
 * beat 8 into beat 9, as the book's lines and an adaptation's joins, played on four set-ups.
 */

const blocks = [
  { id: "blk_sorry", kind: "dialogue" as const, speaker: "ife", text: "Oh. I'm sorry." },
  { id: "blk_added-long-ago", kind: "dialogue" as const, speaker: "ade", text: "It was a long time ago." },
  { id: "blk_wait", kind: "dialogue" as const, speaker: "ife", text: "Wait." },
  { id: "blk_thumb", kind: "action" as const, text: "Her thumb touches the corner of @ade's mouth." },
  { id: "blk_lips", kind: "dialogue" as const, speaker: "ife", text: "You have something on your lips." },
  { id: "blk_water", kind: "dialogue" as const, speaker: "ife", text: "More water?" },
];
const shot = (id: string, number: number, camera: string, covers: string[], over: Partial<Shot> = {}): Shot => ({
  id: id as Shot["id"], number, title: `Shot ${number}`, description: "@ade and @ife in the car.", camera, durationSec: 2,
  covers: covers.map((blockId) => ({ blockId, textDigest: `sha256:${"a".repeat(64)}` as never })), ...over,
});
const two = "Two-shot through the windscreen, tight, chests up";
const scene = (shots: Shot[], script = true): SceneRecord => ({
  id: "sc_04" as never, number: 4, slug: "the-creek", title: "The creek", status: "accepted", version: 14,
  ...(script ? { script: { blocks } } : {}), shots,
});
const names: Record<string, string> = { ade: "Ade", ife: "Ife" };
const nameOf = (id: string) => names[id];

describe("the Score read from a scene", () => {
  it("checks each view of a line against the original text, and confirms only the chosen citation", () => {
    const first = shot("sh_1", 1, two, ["blk_thumb", "blk_lips"]);
    const second = shot("sh_2", 2, two, ["blk_thumb", "blk_wait"]);
    const digest = `sha256:${sha256Hex(blocks[3]!.text)}`;
    first.covers![0]!.textDigest = digest.slice(0, 15);
    const record = scene([first, second]);
    const before = structuredClone(record);
    const links = scoreCoverage(record);
    const views = links.get("blk_thumb")!;
    assert.deepEqual(views.map((view) => [view.shot.id, view.status]), [["sh_1", "fresh"], ["sh_2", "changed"]]);
    assert.equal(views[0]!.confirm, undefined);
    assert.deepEqual(views[1]!.confirm!(), { covers: [{ blockId: "blk_thumb", textDigest: digest }, second.covers![1]] });
    assert.deepEqual(links.get("blk_water"), []);
    assert.deepEqual(record, before);
  });

  it("offers a new angle or a single replacement for duplicate action links without touching dialogue", () => {
    const first = shot("sh_1", 1, two, ["blk_wait", "blk_thumb", "blk_lips", "blk_thumb"]);
    const second = shot("sh_2", 2, two, ["blk_water"]);
    const record = scene([first, second, shot("sh_3", 3, two, ["blk_thumb"])]);
    const before = structuredClone(record);
    const choices = actionLinkChoices(record, "blk_thumb");
    assert.deepEqual(choices.map(choice => [choice.shot.id, choice.duplicates]), [["sh_1", 2], ["sh_2", 0]]);
    const link = { blockId: "blk_thumb", textDigest: "sha256:" + sha256Hex(blocks[3]!.text) };
    assert.deepEqual(choices[0]!.confirm(), { covers: [first.covers![0], link, first.covers![2]] });
    assert.deepEqual(choices[1]!.confirm(), { covers: [second.covers![0], link] });
    assert.deepEqual(actionLinkChoices(record, "blk_lips"), []);
    assert.deepEqual(actionLinkChoices(record, "missing"), []);
    assert.deepEqual(record, before);
    record.script = { blocks: [...blocks, blocks[3]!] };
    assert.deepEqual(actionLinkChoices(record, "blk_thumb"), []);
    assert.deepEqual(actionLinkChoices(scene([first, { ...second, id: first.id }]), "blk_thumb"), []);
  });

  it("does not choose between duplicate citations or duplicate block identities", () => {
    const record = scene([shot("sh_1", 1, two, ["blk_thumb", "blk_thumb", "blk_wait"])]);
    record.script = { blocks: [...blocks, { ...blocks[2]!, text: "Go." }] };
    const links = scoreCoverage(record);
    for (const id of ["blk_thumb", "blk_wait"]) {
      assert.deepEqual(links.get(id)!.map((view) => [view.status, view.confirm]), [["ambiguous", undefined]]);
    }
  });

  it("reads every line in the script's order, each with the shot it plays in, gathered into the scene's runs", () => {
    const shots = [
      shot("sh_1", 1, two, ["blk_sorry"]),
      shot("sh_2", 2, "Ade's close, from beside her seat", ["blk_added-long-ago"]),
      shot("sh_3", 3, two, ["blk_wait"]),
      shot("sh_4", 4, "Insert: his mouth and her thumb", ["blk_thumb"]),
    ];
    const score = sceneScore({ scene: scene(shots), beats: [["sh_1", "sh_2"], ["sh_3", "sh_4"]], defaults: undefined, nameOf });
    assert.deepEqual(score.beats.map((beat) => [beat.number, beat.name, beat.shotIds, beat.lines.map((line) => [line.key, line.shotId ?? null])]), [
      [1, "Oh. I'm sorry.", ["sh_1", "sh_2"], [["blk_sorry", "sh_1"], ["blk_added-long-ago", "sh_2"]]],
      // Lines nothing covers yet stay where the script has them, with the beat before: made or not.
      [2, "Wait.", ["sh_3", "sh_4"], [["blk_wait", "sh_3"], ["blk_thumb", "sh_4"], ["blk_lips", null], ["blk_water", null]]],
    ]);
    const thumb = score.beats[1]!.lines[1]!;
    assert.equal(thumb.text, "Her thumb touches the corner of Ade's mouth.", "a mention reads as the person's name");
    assert.equal(thumb.kind, "action");
    assert.equal(score.beats[0]!.lines[1]!.added, true, "an adaptation's join is marked (screen-dialogue v1)");
    assert.equal(score.beats[0]!.lines[0]!.added, false);
    assert.equal(score.spoken, 5);
    // The two-shot is one set-up wherever it is used; each other camera is its own.
    assert.deepEqual(score.setUps, [{ letter: "A", shotIds: ["sh_1", "sh_3"] }, { letter: "B", shotIds: ["sh_2"] }, { letter: "C", shotIds: ["sh_4"] }]);
    assert.equal(score.setUpOf.get("sh_3"), "A");
  });

  it("keeps the script's order where a shot covers lines either side of another board's (codex on PR 3512)", () => {
    const shots = [shot("sh_1", 1, two, ["blk_sorry", "blk_wait"]), shot("sh_2", 2, "Insert", ["blk_added-long-ago"])];
    const score = sceneScore({ scene: scene(shots), beats: [["sh_1"], ["sh_2"]], defaults: undefined, nameOf });
    const order = score.beats.flatMap((beat) => beat.lines.map((line) => line.key));
    assert.deepEqual(order, blocks.map((block) => block.id), "the screenplay reads as the script does");
    assert.equal(score.beats[1]!.lines.find((line) => line.key === "blk_wait")?.shotId, "sh_1", "beside its own shot's picture");
  });

  it("records every beat the boards give the first time one is written on, so a note folds none into another (codex on PR 3518)", () => {
    const shots = [shot("sh_1", 1, two, ["blk_sorry"]), shot("sh_2", 2, two, ["blk_added-long-ago"]), shot("sh_3", 3, two, ["blk_wait"]), shot("sh_4", 4, two, ["blk_thumb"])];
    const read = (record: SceneRecord) => sceneScore({ scene: record, beats: [["sh_1", "sh_2"], ["sh_3", "sh_4"]], defaults: undefined, nameOf });
    const before = scene(shots);
    const patch = scoreBeatPatch(before, read(before), 0, { intent: "She is sorry and he lets her off." })!;
    assert.deepEqual(patch, { beats: {
      "bt_oh-i-m-sorry": { from: "blk_sorry", intent: "She is sorry and he lets her off." },
      bt_wait: { from: "blk_wait" },
    } });
    const after = { ...before, score: applyScorePatch(before.score, patch, blocks.map((block) => block.id)) } as SceneRecord;
    const beats = read(after).beats;
    assert.deepEqual(beats.map((beat) => [beat.id, beat.lines.map((line) => line.key), beat.shotIds]), [
      ["bt_oh-i-m-sorry", ["blk_sorry", "blk_added-long-ago"], ["sh_1", "sh_2"]],
      ["bt_wait", ["blk_wait", "blk_thumb", "blk_lips", "blk_water"], ["sh_3", "sh_4"]],
    ], "the beats stand where the boards had them");
    assert.deepEqual(scoreBeatPatch(after, read(after), 1, { turn: "teasing → touch" }), { beats: { bt_wait: { turn: "teasing → touch" } } }, "a recorded beat is written alone");
  });

  it("puts a shot in no run in a beat of its own, in the scene's order", () => {
    const shots = [shot("sh_1", 1, two, ["blk_sorry"]), shot("sh_2", 2, two, ["blk_wait"]), shot("sh_3", 3, two, ["blk_lips"])];
    const score = sceneScore({ scene: scene(shots), beats: [["sh_2", "sh_3"]], defaults: undefined, nameOf });
    assert.deepEqual(score.beats.map((beat) => beat.shotIds), [["sh_1"], ["sh_2", "sh_3"]]);
    assert.deepEqual(score.beats[0]!.lines.map((line) => line.key), ["blk_sorry", "blk_added-long-ago"]);
  });

  it("reads a script with no shots yet as one run of lines, and an empty scene as no Score", () => {
    const lines = sceneScore({ scene: scene([]), beats: [], defaults: undefined, nameOf });
    assert.equal(lines.beats.length, 1);
    assert.equal(lines.beats[0]!.lines.length, blocks.length);
    assert.equal(lines.beats[0]!.name, "Oh. I'm sorry.");
    assert.deepEqual(sceneScore({ scene: scene([], false), beats: [], defaults: undefined, nameOf }).beats, []);
  });

  it("reads a scene with no script from its shots: what each shows, then what is said in it", () => {
    const shots = [
      shot("sh_1", 1, two, [], { description: "@ife reaches for @ade's mouth.", audio: { kind: "dialogue", speaker: "ife", line: "Wait." } }),
      shot("sh_2", 2, two, [], { description: "The creek, black under the moon.", audio: { kind: "sfx", line: "water on stones" } }),
    ];
    const score = sceneScore({ scene: scene(shots, false), beats: [["sh_1", "sh_2"]], defaults: undefined, nameOf });
    assert.deepEqual(score.beats[0]!.lines.map((line) => [line.kind, line.speaker ?? null, line.text, line.shotId]), [
      ["action", null, "Ife reaches for Ade's mouth.", "sh_1"],
      ["dialogue", "ife", "Wait.", "sh_1"],
      // An effect is the shot's sound, not a line anyone says.
      ["action", null, "The creek, black under the moon.", "sh_2"],
    ]);
  });

  it("letters only cameras named in words together: a shot that says nothing of its camera is a set-up of its own", () => {
    const shots = [shot("sh_1", 1, "", []), shot("sh_2", 2, "", []), shot("sh_3", 3, "wide, static", []), shot("sh_4", 4, "Wide, static.", [])];
    assert.deepEqual(sceneSetUps(shots, undefined).setUps.map((setUp) => setUp.shotIds), [["sh_1"], ["sh_2"], ["sh_3", "sh_4"]]);
    assert.deepEqual([0, 1, 25, 26, 27, 52].map(setUpLetter), ["A", "B", "Z", "AA", "AB", "BA"]);
  });

  it("names a beat by its first spoken words, cut at four", () => {
    const long = [{ id: "blk_long", kind: "dialogue" as const, speaker: "ade", text: "Nobody has called me that since, not once." }];
    const score = sceneScore({ scene: { ...scene([]), script: { blocks: long } }, beats: [], defaults: undefined, nameOf });
    assert.equal(score.beats[0]!.name, "Nobody has called me…");
  });

  it("reads mentions as names, the longer slug first, and a slug with no sheet as its words", () => {
    assert.equal(namedMentions("@ade-akinola and @ade by @five-cowries-creek.", (slug) => ({ ade: "Ade", "ade-akinola": "Adeyemi" })[slug]),
      "Adeyemi and Ade by five cowries creek.");
    assert.equal(isAddedBlock("blk_added-x"), true);
    assert.equal(isAddedBlock("blk_x"), false);
    assert.equal(isAddedBlock(undefined), false);
  });
});
