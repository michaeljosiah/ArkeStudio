import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { beforeShotChecks, beforeShotCount, scoreBeforeChecks, shotScoreAsk, type BeforeShotInput, type SceneRecord, type ScoreLine, type Shot } from "../src/index.js";

/*
 * The checks before a shot that read its Score (design turn 291 rule 14, epic 3511 slice 7): each a
 * fault the night of a feature's second chapter was caught by only after the credits were spent.
 */

const played = (over: Partial<ScoreLine> = {}): ScoreLine => ({ key: "blk_wait", blockId: "blk_wait", kind: "dialogue", speaker: "ife", text: "Wait.", added: false,
  staves: { playing: "to stop him", body: "low, nearly under her breath", eyes: "on his mouth, not his eyes" }, ...over });
const words = { description: "@ade and @ife in the parked car." };

describe("a shot held to its Score", () => {
  it("passes a shot whose lines are played, whose beat turns and names its looks, and whose words keep the locks", () => {
    const items = scoreBeforeChecks({ lines: [played()], beat: { turn: "talk → touch", feel: "held breath" }, locks: [{ kind: "still", text: "Parked, engine off" }] }, words);
    assert.deepEqual(items.map((item) => [item.id, item.result, item.says]), [
      ["staves", "pass", "every line played"], ["turn", "pass", "talk → touch"], ["looks", "pass", "every look named"], ["lock", "pass", "every lock holds"],
    ]);
  });

  it("names the stave a line lacks, and says it without holding the press", () => {
    const items = scoreBeforeChecks({ lines: [played({ staves: { body: "low" } }), played({ key: "blk_thumb", blockId: "blk_thumb", kind: "action", text: "Her thumb.", staves: {} })], locks: [] }, words);
    assert.deepEqual(items, [{ id: "staves", result: "fix", says: "line 1 has no playing; line 2 has no body", soft: true }]);
  });

  it("asks an intimate or tense beat to name every look, and a beat to say its turn", () => {
    const unnamed = played({ staves: { playing: "to stop him", body: "low" } });
    assert.deepEqual(scoreBeforeChecks({ lines: [unnamed], beat: { feel: "held breath" }, locks: [] }, words), [
      { id: "staves", result: "pass", says: "every line played" },
      { id: "turn", result: "fix", says: "the beat has no turn", soft: true },
      { id: "looks", result: "fix", says: "line 1 names no look", soft: true },
    ]);
    assert.equal(scoreBeforeChecks({ lines: [unnamed], beat: { turn: "jokes → grief", feel: "light, easy" }, locks: [] }, words).some((item) => item.id === "looks"), false,
      "an easy beat is not asked for every look");
    assert.equal(scoreBeforeChecks({ lines: [unnamed], beat: { turn: "x", tempo: "held" }, locks: [] }, words).some((item) => item.id === "looks"), true, "nor is a held one let off");
  });

  it("holds a shot whose words move a parked car, sweep its camera, or change a light that holds", () => {
    const still = [{ kind: "still" as const, text: "Parked, engine off; nothing passes the windows" }];
    const drives = scoreBeforeChecks({ lines: [], locks: still }, { description: "@ade pulls away from the creek, @ife laughing." });
    assert.deepEqual(drives, [{ id: "lock", result: "fix", says: `"pulls away" against "Parked, engine off; nothing passes the windows"` }]);
    assert.deepEqual(scoreBeforeChecks({ lines: [], locks: still }, { description: "@ade and @ife.", camera: "A slow sweep across the dashboard to the two of them" })[0]?.says,
      `camera "sweep" against "Parked, engine off; nothing passes the windows"`);
    assert.equal(scoreBeforeChecks({ lines: [played({ staves: { body: "the roof light flickers as she leans in" } })], locks: [{ kind: "light", text: "The roof light, even" }] }, words).at(-1)?.result, "fix");
  });

  it("holds only for a car that moves: a drive talked about in a parked one keeps the lock", () => {
    const still = [{ kind: "still" as const, text: "Parked, engine off" }];
    assert.equal(scoreBeforeChecks({ lines: [played({ text: "The drive home was long." })], locks: still }, { description: "@ade and @ife talk about the drive home." }).at(-1)?.result, "pass");
    assert.equal(scoreBeforeChecks({ lines: [], locks: still }, { description: "@ade drove off without her." }).at(-1)?.result, "fix");
  });

  it("holds what the shot enacts, not what is said or denied, and a sweep wherever the move is written (codex on PR 3529)", () => {
    const still = [{ kind: "still" as const, text: "Parked, engine off" }];
    const light = [{ kind: "light" as const, text: "The roof light, even" }];
    assert.equal(scoreBeforeChecks({ lines: [played({ text: "He drove off yesterday." })], locks: still }, words).at(-1)?.result, "pass", "a drive told of in a line");
    assert.equal(scoreBeforeChecks({ lines: [played({ staves: { body: "still; the roof light never flickers" } })], locks: light }, words).at(-1)?.result, "pass", "a flicker denied");
    assert.equal(scoreBeforeChecks({ lines: [], locks: still, movement: "a slow sweep round the car" }, { description: "@ade and @ife." }).at(-1)?.result, "fix", "a sweep in the shot's move");
  });

  it("is asked of a scene with a Score, and holds the press only for a lock", () => {
    const shot: Shot = { id: "sh_e" as Shot["id"], number: 2, title: "Ade's close", description: "@ade drives on, @ife beside him.", durationSec: 4,
      covers: [{ blockId: "blk_wait", textDigest: `sha256:${"a".repeat(64)}` as never }] };
    const scene: SceneRecord = { id: "sc_04" as never, number: 4, slug: "the-creek", title: "The creek", status: "accepted", version: 3,
      script: { blocks: [{ id: "blk_wait", kind: "dialogue", speaker: "ife", text: "Wait." }] }, shots: [shot],
      score: { beats: [{ id: "bt_wait", from: "blk_wait", feel: "held breath" }], locks: [{ kind: "still", text: "Parked, engine off" }] } };
    const input: BeforeShotInput = { scene, shot, look: undefined, clipsFrom: "references", hasFrame: false, characters: [{ id: "ade", name: "Ade" }, { id: "ife", name: "Ife" }], board: null };
    const without = beforeShotChecks(input);
    assert.equal(without.some((item) => ["staves", "turn", "looks", "lock"].includes(item.id)), false, "nothing asked of a Score it was not given");
    const asked = beforeShotChecks({ ...input, score: shotScoreAsk(scene, shot) });
    assert.deepEqual(asked.filter((item) => ["staves", "turn", "looks", "lock"].includes(item.id)).map((item) => [item.id, item.result]), [
      ["staves", "fix"], ["turn", "fix"], ["looks", "fix"], ["lock", "fix"],
    ]);
    assert.equal(beforeShotCount(asked).hardToFix - beforeShotCount(without).hardToFix, 1, "only the broken lock holds the press");
    const { score: _none, ...bare } = scene;
    assert.equal(shotScoreAsk(bare as SceneRecord, shot), undefined);
  });
});
