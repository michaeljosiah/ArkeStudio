import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentTakeLook, takeLookKey, takeLookPassed, TakeLookInputSchema, TakeLookRecordSchema, type ProductionBundle, type Take, type TakeLookRecord } from "../src/index.js";

/*
 * What was seen of a take's acting (issue 3452): a man stood motionless for seven seconds and a hurt
 * line was played smiling, after every take had passed checks that measured everything but a body
 * and a face. A look is keyed by the take as its shot plays it and the shot's words it was held against.
 */

const clip = { id: "tk_01M8VEWS0000000000000000R1", kind: "clip", media: "clip.mp4", mediaHash: "sha256:0123456789abcdef", coversShots: ["sh_12"] } as unknown as Take;
const pass = { id: "tk_01M8PASS000000000000000001", kind: "clip", media: "pass.mp4", mediaHash: "sha256:aaaaaaaaaaaaaaaa", coversShots: ["sh_12", "sh_13"] } as unknown as Take;
const segment = { id: "tk_01M8SEGMENT00000000000001", kind: "clip", coversShots: ["sh_12"], segment: { passTakeId: pass.id, inSec: 4, outSec: 7.5 } } as unknown as Take;
const scene = (performance?: string) => ({ id: "sc_04", shots: [{ id: "sh_12", number: 12, title: "At the rail", description: "@maren-kest at the rail.", ...(performance ? { performance } : {}) }] });
type Production = Pick<ProductionBundle, "takes" | "scenes" | "selections" | "takeLooks">;
const production = (over: Partial<Production> = {}): Production =>
  ({ takes: [clip, pass, segment], scenes: [scene("She wants him to stay and will not ask.")], selections: {}, ...over }) as unknown as Production;
const answers = { performance: { answer: "does-not-play", note: "smiles through the hurt line" }, presence: { answer: "throughout" }, light: { answer: "holds" }, camera: { answer: "as-written" } } as const;

describe("a take's look", () => {
  it("is keyed by the take as its shot plays it and the shot's words it is held against", () => {
    const key = takeLookKey(production(), clip)!;
    assert.match(key, /^tl_[0-9a-f]{16}$/);
    assert.equal(takeLookKey(production(), clip), key, "the same take, the same key");
    // Chosen and played from its start, it is the same look; trimmed, another.
    assert.equal(takeLookKey(production({ selections: { sh_12: { acceptedTakeId: clip.id, trimInSec: 0 } } as Production["selections"] }), clip), key);
    assert.notEqual(takeLookKey(production({ selections: { sh_12: { acceptedTakeId: clip.id, trimInSec: 2 } } as Production["selections"] }), clip), key);
    // A trim of another take is not this take's.
    assert.equal(takeLookKey(production({ selections: { sh_12: { acceptedTakeId: pass.id, trimInSec: 2 } } as Production["selections"] }), clip), key);
    assert.notEqual(takeLookKey(production({ scenes: [scene("She wants him gone.")] } as Partial<Production>), clip), key, "a new note asks something else");
    // So do the other words a strip gives to judge by: who the shot names, and what the camera is told (review of PR 3495).
    const edited = (change: object) => production({ scenes: [{ ...scene("She wants him to stay and will not ask."), shots: [{ ...scene("She wants him to stay and will not ask.").shots[0]!, ...change }] }] } as Partial<Production>);
    assert.notEqual(takeLookKey(edited({ camera: "No push-in; through the windscreen." }), clip), key);
    assert.notEqual(takeLookKey(edited({ framing: { movement: "slow push in" } }), clip), key);
    assert.notEqual(takeLookKey(edited({ description: "@maren-kest and @bray-half-hitch at the rail." }), clip), key);
    assert.equal(takeLookKey(edited({ title: "The rail, at night" }), clip), key, "a title is no word a look is judged against");
    assert.notEqual(takeLookKey(production(), { ...clip, mediaHash: "sha256:fedcba9876543210" } as Take), key, "other media is another take");
    // A board's segment is its range of the board's clip; the board itself is no one shot's take.
    assert.match(takeLookKey(production(), segment)!, /^tl_/);
    assert.equal(takeLookKey(production(), pass), null);
    assert.equal(takeLookKey(production({ scenes: [] } as Partial<Production>), clip), null, "a take whose shot is gone has no look");
  });

  it("is the take's only while its key is the take's", () => {
    const key = takeLookKey(production(), clip)!;
    const record: TakeLookRecord = TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
      sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...answers, by: "world-chat:cv_test" });
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: record } }), clip), record);
    assert.equal(currentTakeLook(production(), clip), null);
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: record }, selections: { sh_12: { acceptedTakeId: clip.id, trimInSec: 1 } } as Production["selections"] }), clip), null);
    assert.equal(takeLookPassed(record), 3);
  });

  it("says what was seen when the answer is no, and is filed by a key a strip gave", () => {
    assert.ok(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers }).success);
    for (const [item, answer, said] of [["performance", "does-not-play", /what it plays instead/], ["presence", "not-throughout", /who is not in the take throughout/],
      ["light", "changes", /when the light changes/], ["camera", "not-as-written", /what the camera does instead/]] as const) {
      const parsed = TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, [item]: { answer } });
      assert.equal(parsed.success, false);
      assert.match(parsed.error!.issues[0]!.message, said);
    }
    assert.ok(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, light: { answer: "cannot-tell" } }).success, "a strip that does not show it says so, and owes no note");
    assert.equal(TakeLookInputSchema.safeParse({ key: "jn_0f3a9c5e7b1d2468", ...answers }).success, false);
    assert.equal(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, performance: { answer: "yes" } }).success, false);
  });
});
