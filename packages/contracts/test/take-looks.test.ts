import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentMediaRegionSchema, canonicalJson, carriedLikeness, currentTakeLook, sha256Hex, takeLookBand, takeLookKey, takeLookPassed, takeLookPhotos, TakeLookInputSchema, TakeLookRecordSchema,
  TAKE_LOOK_ANSWER_NAMES, TAKE_LOOK_NAMES, TAKE_STRIP_BANDS, type ProductionBundle, type ReferenceKit, type Sheet, type Shot, type Take, type TakeLookKits, type TakeLookRecord } from "../src/index.js";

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
const answers = { performance: { answer: "does-not-play", note: "smiles through the hurt line" }, presence: { answer: "throughout" }, places: { answer: "as-placed" },
  likeness: { answer: "matches" }, set: { answer: "holds" }, light: { answer: "holds" }, camera: { answer: "as-written" } } as const;
/** Maren with a main photo accepted from a take, Bray with none, and the place. */
const kitOf = (sheetId: string, file: string) => ({ sheetId, tiles: [], compilations: [], mainPhoto: { file, source: "upload" } }) as unknown as ReferenceKit;
const SHEETS = [{ id: "maren-kest", type: "character" }, { id: "bray-half-hitch", type: "character" }, { id: "the-vigil", type: "location" }];
const kitsWith = (maren: string): TakeLookKits => ({ sheets: SHEETS, referenceKits: [kitOf("maren-kest", maren), kitOf("the-vigil", "plate.png")] });
const KITS = kitsWith("takes/tk_1/main-photo.png");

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

  it("is held to the Score's intent and locks where the scene has them, and keys as before where it has none (epic 3511)", () => {
    const scored = (score: object) => production({ scenes: [{ ...scene("She wants him to stay and will not ask."), score }] } as Partial<Production>);
    const key = takeLookKey(production(), clip)!;
    assert.equal(takeLookKey(scored({ people: { "maren-kest": { want: "to stay" } } }), clip), key, "a Score with no intent or lock asks the look nothing new");
    const locked = takeLookKey(scored({ locks: [{ kind: "light", text: "The lamps, even" }] }), clip)!;
    assert.notEqual(locked, key);
    assert.notEqual(takeLookKey(scored({ locks: [{ kind: "light", text: "The lamps, flickering" }] }), clip), locked, "a lock changed, the look is stale");
  });

  it("is the take's only while its key is the take's", () => {
    const key = takeLookKey(production(), clip)!;
    const record: TakeLookRecord = TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
      sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...answers, by: "world-chat:cv_test" });
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: record } }), clip), record);
    assert.equal(currentTakeLook(production(), clip), null);
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: record }, selections: { sh_12: { acceptedTakeId: clip.id, trimInSec: 1 } } as Production["selections"] }), clip), null);
    assert.equal(takeLookPassed(record), 6);
  });

  it("says what was seen when the answer is no, and is filed by a key a strip gave", () => {
    assert.ok(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers }).success);
    for (const [item, answer, said] of [["performance", "does-not-play", /what it plays instead/], ["presence", "not-throughout", /who is not in the take throughout/], ["places", "not-as-placed", /who is not where the shot puts them/],
      ["likeness", "does-not-match", /whose face is not their main photo's, and what differs/], ["set", "moves", /what moved outside or behind the action, and when/], ["light", "changes", /when the light changes/], ["camera", "not-as-written", /what the camera does instead/]] as const) {
      const parsed = TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, [item]: { answer } });
      assert.equal(parsed.success, false);
      assert.match(parsed.error!.issues[0]!.message, said);
    }
    assert.ok(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, light: { answer: "cannot-tell" } }).success, "a strip that does not show it says so, and owes no note");
    assert.equal(TakeLookInputSchema.safeParse({ key: "jn_0f3a9c5e7b1d2468", ...answers }).success, false);
    assert.equal(TakeLookInputSchema.safeParse({ key: "tl_0f3a9c5e7b1d2468", ...answers, performance: { answer: "yes" } }).success, false);
  });
});

/*
 * Places (issue 3496): a driver carried in behind the wheel sat in the new take in front of the
 * dashboard, facing backwards, and "everyone in" was right: he was in. The look now holds each
 * person to where the shot puts them.
 */
describe("a take's look at places", () => {
  const placed = (whereabouts?: object) => production({ scenes: [{ ...scene("He wants her to say it first."), shots: [{ ...scene("He wants her to say it first.").shots[0]!, ...(whereabouts ? { whereabouts } : {}) }] }] } as Partial<Production>);

  it("answers not-as-placed only with who and where they are instead", () => {
    const wrong = { key: "tl_0f3a9c5e7b1d2468", ...answers, places: { answer: "not-as-placed", note: "Maren sits on the dashboard, facing back" } };
    const parsed = TakeLookInputSchema.parse(wrong);
    assert.deepEqual(parsed.places, { answer: "not-as-placed", note: "Maren sits on the dashboard, facing back" });
    assert.equal(takeLookPassed(parsed), 5, "a wrong place is not what the shot asked");
    assert.equal(TakeLookInputSchema.safeParse({ ...wrong, places: { answer: "not-as-placed" } }).success, false);
    assert.equal(TakeLookInputSchema.safeParse({ ...wrong, places: undefined }).success, false, "a look filed now answers places");
  });

  it("reads a look filed before places were asked as not having answered them", () => {
    const key = takeLookKey(placed(), clip)!;
    // As PR 3495 filed it: neither places, likeness nor the set was asked yet.
    const { places: _, likeness: __, set: ___, ...before } = answers;
    const record = TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
      sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...before, by: "world-chat:cv_test", requestId: "act_1" });
    assert.deepEqual([record.places, record.likeness, record.set], [undefined, undefined, undefined]);
    assert.equal(takeLookPassed(record), 3, "an unanswered item passes nothing");
    assert.equal(currentTakeLook(production({ ...placed(), takeLooks: { [key]: record } }), clip), record, "it still stands for a shot with no whereabouts");
  });

  it("goes stale when the shot's whereabouts change, and not before it has any", () => {
    // A shot with no whereabouts keeps the key it had before they were read, so its earlier look still stands:
    // the key as PR 3495 made it, of the four words it held then.
    const before = `tl_${sha256Hex(canonicalJson({ takeId: clip.id, hash: "sha256:0123456789abcdef", startSec: 0, endSec: null, trimInSec: 0,
      words: { performance: "He wants her to say it first.", description: "@maren-kest at the rail.", camera: "", movement: "" } })).slice(0, 16)}`;
    assert.equal(takeLookKey(placed(), clip), before);
    assert.equal(takeLookKey(placed(), clip), takeLookKey(placed({ jump: true }), clip));
    assert.equal(takeLookKey(placed(), clip), takeLookKey(placed({ opens: "  " }), clip));
    const opens = takeLookKey(placed({ opens: "@maren-kest in the driver's seat, behind the wheel" }), clip);
    assert.notEqual(opens, takeLookKey(placed(), clip));
    assert.notEqual(takeLookKey(placed({ opens: "@maren-kest in the passenger seat" }), clip), opens, "edited, the look is of other words");
    assert.notEqual(takeLookKey(placed({ opens: "@maren-kest in the driver's seat, behind the wheel", ends: "@maren-kest out of the car" }), clip), opens);
  });

  it("is held to the shot before's last frame where it opens on it and says no whereabouts, and goes stale when that frame does (review of PR 3497)", () => {
    const shotOf = (id: string, number: number, over: object = {}) => ({ id, number, title: `Shot ${number}`, description: "@maren-kest at the wheel.", performance: "She wants to leave.", ...over });
    const carried = shotOf("sh_12", 12, { continuity: { openOnPrevious: true } });
    const inOrder = (shots: object[], selections: object = {}) => production({ scenes: [{ id: "sc_04", shots }], selections } as unknown as Partial<Production>);
    const key = takeLookKey(inOrder([shotOf("sh_10", 10), carried]), clip)!;
    assert.notEqual(takeLookKey(inOrder([shotOf("sh_11", 11), carried]), clip), key, "another shot before it is another frame");
    assert.notEqual(takeLookKey(inOrder([shotOf("sh_10", 10), carried], { sh_10: { acceptedTakeId: "tk_01M8OTHER0000000000000001" } }), clip), key, "another take of it is another frame");
    // Its own whereabouts, or no shot before it, leave no frame to hold it to.
    const placedKey = takeLookKey(inOrder([shotOf("sh_10", 10), { ...carried, whereabouts: { opens: "@maren-kest at the wheel" } }]), clip);
    assert.equal(takeLookKey(inOrder([shotOf("sh_11", 11), { ...carried, whereabouts: { opens: "@maren-kest at the wheel" } }]), clip), placedKey);
    assert.equal(takeLookKey(inOrder([carried]), clip), takeLookKey(inOrder([shotOf("sh_12", 12)]), clip));
  });
});

/*
 * Likeness (issue 3498): three takes in a car were chained, each opening on the last frame of the one
 * before, and the first had drawn a woman with a face close to hers but not hers. Every take after it
 * carried that face, and no look asked whether a face was the person's.
 */
describe("a take's look at likeness", () => {
  const record = (key: string, over: object = {}) => TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
    sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...answers, by: "world-chat:cv_test", requestId: "act_1", ...over });

  it("answers does-not-match only with whose face and what differs", () => {
    const wrong = { key: "tl_0f3a9c5e7b1d2468", ...answers, likeness: { answer: "does-not-match", note: "Maren's jaw is wider and her eyes set closer than her photo" } };
    const parsed = TakeLookInputSchema.parse(wrong);
    assert.deepEqual(parsed.likeness, { answer: "does-not-match", note: "Maren's jaw is wider and her eyes set closer than her photo" });
    assert.equal(takeLookPassed(parsed), 5, "a face that is not hers is not what the shot asked");
    assert.equal(TakeLookInputSchema.safeParse({ ...wrong, likeness: { answer: "does-not-match" } }).success, false);
    assert.equal(TakeLookInputSchema.safeParse({ ...wrong, likeness: undefined }).success, false, "a look filed now answers likeness");
    assert.ok(TakeLookInputSchema.safeParse({ ...wrong, likeness: { answer: "cannot-tell" } }).success, "a face too small to judge owes no note");
    // As the record keeps it, read back.
    assert.deepEqual(record(takeLookKey(production(), clip)!, { likeness: parsed.likeness }).likeness, parsed.likeness);
  });

  it("reads a look filed before likeness was asked as not having answered it, and leaves its key alone", () => {
    const key = takeLookKey(production(), clip)!;
    // As PR 3497 filed it: places answered, likeness and the set not yet asked.
    const { likeness: _, set: __, ...before } = answers;
    const older = TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
      sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...before, by: "world-chat:cv_test", requestId: "act_1" });
    assert.equal(older.likeness, undefined);
    assert.equal(older.places?.answer, "as-placed");
    assert.equal(takeLookPassed(older), 4, "an unanswered item passes nothing");
    // Likeness is judged against what the strip shows, not against words: the key a look was filed by is unchanged.
    assert.equal(key, `tl_${sha256Hex(canonicalJson({ takeId: clip.id, hash: "sha256:0123456789abcdef", startSec: 0, endSec: null, trimInSec: 0,
      words: { performance: "She wants him to stay and will not ask.", description: "@maren-kest at the rail.", camera: "", movement: "" } })).slice(0, 16)}`);
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: older } }), clip), older, "it still stands");
  });

  it("is carried with the last frame: a shot that opens on the shot before reads that take's likeness", () => {
    const rail = { id: "sh_12", number: 12, title: "At the rail", description: "@maren-kest at the rail.", performance: "She wants him to stay and will not ask." };
    const turn = { id: "sh_13", number: 13, title: "She turns", description: "@maren-kest turns from the rail.", continuity: { openOnPrevious: true } };
    const chosen = { sh_12: { acceptedTakeId: clip.id, trimInSec: 0 } } as Production["selections"];
    const scene13 = { id: "sc_04", shots: [rail, turn] } as unknown as Production["scenes"][number];
    const of = (looks?: Production["takeLooks"], selections = chosen, shots: object[] = [rail, turn], kits = KITS) => {
      const made = production({ scenes: [{ id: "sc_04", shots }], selections, ...(looks ? { takeLooks: looks } : {}) } as unknown as Partial<Production>);
      return carriedLikeness(made, made.scenes[0]!, (shots as typeof turn[]).find((shot) => shot.id === "sh_13") as never, kits);
    };
    const key = takeLookKey(production({ scenes: [scene13], selections: chosen } as unknown as Partial<Production>), clip)!;
    assert.equal(of(), null, "a carried take nobody looked at");
    const { likeness: _, ...before } = answers;
    assert.equal(of({ [key]: record(key, { likeness: undefined, ...before }) }), null, "nor one looked at before likeness was asked");
    assert.equal(of({ [key]: record(key) }), "matches");
    assert.equal(of({ [key]: record(key, { likeness: { answer: "does-not-match", note: "Maren's face rounder" } }) }), "does-not-match");
    // Nothing is carried: the shot does not ask, the shot before has no chosen take, or there is none before it.
    assert.equal(of({ [key]: record(key) }, chosen, [rail, { ...turn, continuity: {} }]), undefined);
    assert.equal(of(undefined, {} as Production["selections"]), undefined);
    assert.equal(of(undefined, chosen, [turn]), undefined);
    // Judged against a photo since replaced: nobody has held that take against her face as it is now.
    const judged = { [key]: record(key, { likenessPhotos: { "maren-kest": "takes/tk_1/main-photo.png" } }) };
    assert.equal(of(judged), "matches");
    assert.equal(of(judged, chosen, [rail, turn], kitsWith("takes/tk_2/main-photo.png")), null);
  });

  /* Review of PR 3499: an old "matches" against a replaced photo hid the Faces warning for a take nobody had held to the new one. */
  it("counts only while each person's main photo is the one it was judged against, and leaves the rest of the look standing", () => {
    assert.deepEqual(takeLookPhotos(KITS, { description: "@maren-kest at the rail of @the-vigil, @bray-half-hitch behind her." }), { "maren-kest": "takes/tk_1/main-photo.png" },
      "a person with no main photo, and a place, have none to hold a face to");
    assert.deepEqual(takeLookPhotos({ ...KITS, referenceKits: [{ sheetId: "maren-kest", tiles: [], compilations: [], anchor: "head-front.png" } as unknown as ReferenceKit] },
      { description: "@maren-kest" }), { "maren-kest": "head-front.png" }, "a legacy anchor is her photo");
    const key = takeLookKey(production(), clip)!, filed = record(key, { likenessPhotos: { "maren-kest": "takes/tk_1/main-photo.png" } });
    const looked = production({ takeLooks: { [key]: filed } });
    assert.equal(currentTakeLook(looked, clip, KITS), filed, "the same photo: the look as filed");
    const replaced = currentTakeLook(looked, clip, kitsWith("takes/tk_2/main-photo.png"))!;
    assert.equal(replaced.likeness, undefined);
    assert.deepEqual([replaced.performance, replaced.places, replaced.camera], [answers.performance, answers.places, answers.camera], "only likeness goes");
    assert.equal(currentTakeLook(looked, clip)?.likeness?.answer, "matches", "read without the kits, the record is as filed");
    // A photo added for someone who had none is a face the look never had beside it.
    const added = { ...KITS, referenceKits: [...KITS.referenceKits, kitOf("bray-half-hitch", "takes/tk_3/main-photo.png")] };
    const both = production({ scenes: [{ ...scene("She wants him to stay and will not ask."), shots: [{ ...scene("She wants him to stay and will not ask.").shots[0]!, description: "@maren-kest and @bray-half-hitch at the rail." }] }] } as Partial<Production>);
    const bothKey = takeLookKey(both, clip)!, bothFiled = record(bothKey, { likenessPhotos: { "maren-kest": "takes/tk_1/main-photo.png" } });
    assert.equal(currentTakeLook({ ...both, takeLooks: { [bothKey]: bothFiled } }, clip, KITS)?.likeness?.answer, "matches");
    assert.equal(currentTakeLook({ ...both, takeLooks: { [bothKey]: bothFiled } }, clip, added)?.likeness, undefined);
    // An answer filed with no photos beside it is read as it was.
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: record(key) } }), clip, kitsWith("takes/tk_9/other.png"))?.likeness?.answer, "matches");
  });
});

/*
 * The set (issue 3500): a dozen takes inside a car parked by a creek, and about half of those that
 * opened on the take before's last frame came back with the kerb, the lamp posts and a row of houses
 * sliding past the side windows while the two inside ate and talked as if parked.
 */
describe("a take's look at the set", () => {
  const record = (key: string, over: object = {}) => TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
    sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...answers, by: "world-chat:cv_test", requestId: "act_1", ...over });

  it("answers moves only with what moved and when", () => {
    const moved = { key: "tl_0f3a9c5e7b1d2468", ...answers, set: { answer: "moves", note: "kerb and houses slide past the side window from 1.5 s" } };
    const parsed = TakeLookInputSchema.parse(moved);
    assert.deepEqual(parsed.set, { answer: "moves", note: "kerb and houses slide past the side window from 1.5 s" });
    assert.equal(takeLookPassed(parsed), 5, "a parked car that drives is not what the shot asked");
    assert.equal(TakeLookInputSchema.safeParse({ ...moved, set: { answer: "moves" } }).success, false);
    assert.equal(TakeLookInputSchema.safeParse({ ...moved, set: undefined }).success, false, "a look filed now answers the set");
    assert.ok(TakeLookInputSchema.safeParse({ ...moved, set: { answer: "cannot-tell" } }).success, "a strip whose windows show nothing owes no note");
    assert.equal(TakeLookInputSchema.safeParse({ ...moved, set: { answer: "changes", note: "it drives" } }).success, false, "the light's answer is not the set's");
    // As the record keeps it, read back, and as the panel and a card say it.
    assert.deepEqual(record(takeLookKey(production(), clip)!, { set: parsed.set }).set, parsed.set);
    assert.deepEqual([TAKE_LOOK_NAMES.set, TAKE_LOOK_ANSWER_NAMES["holds"], TAKE_LOOK_ANSWER_NAMES["moves"]], ["Set", "Holds", "Moves"]);
  });

  it("reads a look filed before the set was asked as not having answered it, and leaves its key alone", () => {
    const key = takeLookKey(production(), clip)!;
    // As PR 3499 filed it: likeness answered, the set not yet asked.
    const { set: _, ...before } = answers;
    const older = TakeLookRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: clip.id, shotId: "sh_12",
      sourceHash: "sha256:0123456789abcdef", trimInSec: 0, ...before, likenessPhotos: { "maren-kest": "takes/tk_1/main-photo.png" }, by: "world-chat:cv_test", requestId: "act_1" });
    assert.deepEqual([older.set, older.likeness?.answer], [undefined, "matches"]);
    assert.equal(takeLookPassed(older), 5, "an unanswered item passes nothing");
    // The set is judged against what the strip shows, not against words: the key a look was filed by is unchanged.
    assert.equal(key, `tl_${sha256Hex(canonicalJson({ takeId: clip.id, hash: "sha256:0123456789abcdef", startSec: 0, endSec: null, trimInSec: 0,
      words: { performance: "She wants him to stay and will not ask.", description: "@maren-kest at the rail.", camera: "", movement: "" } })).slice(0, 16)}`);
    assert.equal(currentTakeLook(production({ takeLooks: { [key]: older } }), clip, KITS), older, "it still stands");
  });

  it("shows a vehicle's windows where the shot's place is one, and the frame's edges elsewhere", () => {
    const place = (id: string, name: string) => ({ id, name, type: "location" }) as unknown as Sheet;
    const sheets = [place("the-blue-car", "The Blue Car"), place("night-van", "Night Run"), place("the-creek", "The Creek"), place("high-street", "High Street"),
      place("carters-yard", "Carter's Yard"), { id: "maren-kest", name: "Maren Kest", type: "character" } as unknown as Sheet];
    const shot = (description: string, over: Partial<Shot> = {}) => ({ id: "sh_12", number: 12, title: "In the car", description, ...over }) as Shot;
    const at = (location: string | undefined, of: Shot) => takeLookBand({ inherits: location === undefined ? {} : { location } }, of, sheets);
    // The scene's place by its name, or by its id alone.
    assert.deepEqual(at("the-blue-car", shot("@maren-kest eats, the window behind her.")), { of: "windows", place: "The Blue Car" });
    assert.deepEqual(at("night-van", shot("@maren-kest at the wheel.")), { of: "windows", place: "Night Run" });
    // A shot that cites another place is there, and its words can still put it inside a vehicle.
    assert.deepEqual(at("the-blue-car", shot("@maren-kest looks out at @the-creek.")), { of: "edges", place: "The Creek" });
    assert.deepEqual(at("the-creek", shot("@maren-kest in the passenger seat, @the-creek beyond the glass.")), { of: "windows", place: "The Creek" });
    assert.equal(at(undefined, shot("@maren-kest at the rail.", { whereabouts: { opens: "@maren-kest in the driver's seat" } })).of, "windows", "its whereabouts too");
    assert.equal(at(undefined, shot("@maren-kest talks.", { camera: "Through the windscreen, on her" })).of, "windows", "and its camera words");
    assert.equal(at(undefined, shot("@maren-kest in the driver’s seat.")).of, "windows", "a curly apostrophe too");
    // A car passing in the street, or a word that only begins like one, is no vehicle to be inside.
    assert.deepEqual(at("high-street", shot("A car passes @maren-kest at the kerb.")), { of: "edges", place: "High Street" });
    assert.equal(at("carters-yard", shot("@maren-kest crosses the yard.")).of, "edges");
    assert.deepEqual(at(undefined, shot("@maren-kest alone.")), { of: "edges", place: null });
    // The boxes are regions a media read takes: the side windows above the middle, else the outer edges, whole height.
    for (const box of [TAKE_STRIP_BANDS.windows.left, TAKE_STRIP_BANDS.windows.right, TAKE_STRIP_BANDS.edges.left, TAKE_STRIP_BANDS.edges.right]) assert.ok(AgentMediaRegionSchema.safeParse(box).success, JSON.stringify(box));
    assert.deepEqual([TAKE_STRIP_BANDS.windows.right.x + TAKE_STRIP_BANDS.windows.right.width, TAKE_STRIP_BANDS.windows.left.height, TAKE_STRIP_BANDS.edges.left.height], [1, .6, 1]);
  });
});
