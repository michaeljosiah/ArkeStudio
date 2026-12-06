import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { beforeShotChecks, beforeShotCount, recordedLineSec, whereaboutsIn, type BeforeShotInput, type Shot } from "../src/index.js";

/*
 * A shot read before it is made (design turns 287 and 288b), each item the fault Gold on Gold's
 * shots went to the model with; and the two Midnight Kitchen's went with (issue 3449): no word of
 * how anyone plays it, and people told to stand still.
 */

const script = { blocks: [
  { id: "blk_goat", kind: "action" as const, text: "THE CLUB. TUNDE does an offended goat." },
  { id: "blk_boot", kind: "dialogue" as const, speaker: "ade", text: "The goat was in the boot, Tunde." },
] };
const shot = (over: Partial<Shot> = {}): Shot => ({ id: "sh_13", number: 13, title: "In the boot", durationSec: 4,
  description: "@ade turns back to @tunde, his glass on its napkin.", audio: { kind: "dialogue", speaker: "ade", line: "The goat was in the boot, Tunde." },
  performance: "Ade wants the last word: he turns back slow, sets the glass down on boot, and his mouth twitches before Tunde's laugh.", ...over });
/** The same shot with nothing said of how it is played. */
const unplayed = (over: Partial<Shot> = {}): Shot => { const { performance: _note, ...rest } = shot(over); return rest; };
const input = (over: Partial<BeforeShotInput> = {}): BeforeShotInput => ({
  scene: { script, defaults: { lighting: "purple from above, the bar's glow" } }, shot: shot(),
  look: { camera: { kind: "handheld", strength: "gentle" }, light: { key: "low" } },
  clipsFrom: "frames", hasFrame: true,
  characters: [{ id: "ade", name: "Adeyemi \"Ade\" Akinola" }, { id: "tunde", name: "Tunde" }, { id: "ife", name: "Ife" }],
  board: null, ...over,
});
const item = (checks: ReturnType<typeof beforeShotChecks>, id: string) => checks.find((check) => check.id === id);

describe("a shot read before it is made", () => {
  it("passes a shot written as the craft asks", () => {
    const checks = beforeShotChecks(input());
    assert.deepEqual(checks.map((check) => [check.id, check.result, check.says]), [
      ["line", "pass", "word for word"], ["named", "pass", "Ade, Tunde"],
      ["performance", "pass", "Ade wants the last word: he turns b…"], ["stillness", "pass", "no one held still"], ["camera", "pass", "handheld"],
      ["light", "pass", "purple from above, the bar's glow"], ["beats", "pass", "1.3 s spare"], ["frame", "pass", "set"],
    ]);
    assert.deepEqual(beforeShotCount(checks), { passed: 8, of: 8, hardToFix: 0 });
  });

  it("holds a shot with someone in it that says nothing of how it is played (issue 3449)", () => {
    const checks = beforeShotChecks(input({ shot: unplayed() }));
    assert.deepEqual(item(checks, "performance"), { id: "performance", result: "fix", says: "none" });
    assert.equal(beforeShotCount(checks).hardToFix, 1, "it holds the press");
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ performance: "  " }) })), "performance"), { id: "performance", result: "fix", says: "none" },
      "a note of spaces is no note");
    // A shot of a place or a thing has nobody to play it, and is asked for nothing.
    const empty = unplayed({ description: "The torn page under the lamp; the loose paper trembles in a draught." });
    assert.equal(item(beforeShotChecks(input({ shot: empty })), "performance"), undefined);
    assert.equal(item(beforeShotChecks(input({ shot: empty })), "stillness"), undefined);
    assert.deepEqual(item(beforeShotChecks(input({ shot: { ...empty, performance: "The crowd leans in as one." } })), "performance"),
      { id: "performance", result: "pass", says: "The crowd leans in as one." }, "a note for people with no sheet still passes");
    // The note is sent with the shot's other words, so a person it names is someone seen.
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ performance: "Ade plays it to Ife, who looks away." }) })), "named"),
      { id: "named", result: "fix", says: "Ife not cited" });
  });

  it("holds a person told to be still, and says the words (issue 3449)", () => {
    const still = (over: Partial<Shot>) => item(beforeShotChecks(input({ shot: shot(over) })), "stillness");
    for (const [description, words] of [
      ["@ade faces @tunde. His hands stay at his sides.", "hands stay at his sides"],
      ["@ade waits for @tunde, hands at her sides.", "hands at her sides"],
      ["@ade and @tunde face each other. Neither moves.", "Neither moves"],
      ["@ade looks at @tunde; neither of them moves.", "neither of them moves"],
      ["@ade watches @tunde. She does not move.", "does not move"],
      ["@ade stands still at the bar beside @tunde.", "stands still"],
      ["@ade stays perfectly still while @tunde talks.", "stays perfectly still"],
      ["@ade, motionless, watches @tunde.", "motionless"],
      ["@ade holds her look on @tunde.", "holds her look"],
      ["@ade holds his gaze on @tunde.", "holds his gaze"],
      ["@ade listens to @tunde without moving.", "without moving"],
      ["@ade sets the glass down and does not move.", "does not move"],
      // What follows is no object: "a" is not the head of "at", "and" or "afterwards".
      ["@ade watches @tunde. She does not move at all.", "does not move"],
      ["@ade hears @tunde out. He does not move and does not answer.", "does not move"],
      ["@ade and @tunde face each other. Neither moves afterwards.", "Neither moves"],
      ["@ade hears @tunde out without moving a muscle.", "without moving"],
      ["@ade watches @tunde and does not move her hands.", "does not move"],
      ["@ade watches @tunde. She does not move then, or after.", "does not move"],
      ["@ade watches @tunde. She does not move either.", "does not move"],
    ] as const) {
      assert.deepEqual(still({ description }), { id: "stillness", result: "fix", says: words }, description);
    }
    const held = beforeShotChecks(input({ shot: shot({ description: "@ade and @tunde face each other. Neither moves." }) }));
    assert.equal(beforeShotCount(held).hardToFix, 1, "it holds the press");
    // In any of the words a clip is made from: a timed row, the note itself, the feeling, a prompt written by hand.
    assert.deepEqual(still({ beats: [{ span: "0–2s", text: "He turns." }, { span: "2–4s", text: "Stands still. Listens." }] }), { id: "stillness", result: "fix", says: "Stands still" });
    assert.deepEqual(still({ performance: "Ade wants him gone; neither moves." }), { id: "stillness", result: "fix", says: "neither moves" });
    assert.deepEqual(still({ intent: "Two men, motionless, the room loud round them." }), { id: "stillness", result: "fix", says: "motionless" });
    const written = (capability: "image" | "video") => ({ promptOverride: { text: "Ade at the bar, his hands at his sides.", capability, sheetVersions: {} } });
    assert.deepEqual(still(written("video")), { id: "stillness", result: "fix", says: "hands at his sides" });
    assert.deepEqual(still(written("image")), { id: "stillness", result: "pass", says: "no one held still" }, "a still's own words make no clip");
  });

  it("lets a prop be pinned, and leaves the camera's stillness to the camera (issue 3449)", () => {
    const still = (description: string, over: Partial<Shot> = {}) => item(beforeShotChecks(input({ shot: shot({ description, ...over }) })), "stillness");
    const passes = { id: "stillness", result: "pass", says: "no one held still" };
    for (const description of [
      "@ade stirs beside @tunde. The pot stays on the hob.",
      "@ade folds his glasses for @tunde. The glasses stay folded.",
      "@ade lifts his flute to @tunde; the other flute does not move.",
      "@ade lifts his flute to @tunde while the other flute stays perfectly still.",
      "@ade reaches past @tunde. The pot is on the hob. It does not move.",
      "@ade talks to @tunde and does not move the pot.",
      "@ade talks to @tunde and does not move a glass.",
      "@ade talks to @tunde without moving his chair.",
      // Where she goes, not whether she is still.
      "@ade steps in to @tunde, who does not move away.",
      "@ade and @tunde talk across the motionless pot.",
      "@ade is still holding the spoon when @tunde laughs.",
    ]) assert.deepEqual(still(description), passes, description);
    // A line that is said is nobody's direction.
    assert.deepEqual(still("@ade steps in to @tunde.", { beats: [{ span: "0–2s", text: "Ade says \"Don't move.\" and steps in." }] }), passes);
    // The camera's: said once, by its own item.
    const locked = beforeShotChecks(input({ shot: shot({ description: "@ade turns to @tunde. The camera is locked off and does not move." }) }));
    assert.deepEqual(item(locked, "stillness"), passes);
    assert.deepEqual(item(locked, "camera"), { id: "camera", result: "fix", says: "says locked off" });
    for (const camera of ["The camera does not move.", "Static wide. Does not move.", "The camera holds still on him."]) {
      const fixed = beforeShotChecks(input({ shot: shot({ description: `@ade turns to @tunde. ${camera}` }) }));
      assert.deepEqual([item(fixed, "stillness"), item(fixed, "camera")], [passes, { id: "camera", result: "fix", says: "says locked off" }], camera);
    }
    // And a person's is not the camera's: "she does not move" in a handheld film is one fix, under its own name.
    const person = beforeShotChecks(input({ shot: shot({ description: "@ade watches @tunde. She does not move." }) }));
    assert.deepEqual([item(person, "stillness")?.result, item(person, "camera")], ["fix", { id: "camera", result: "pass", says: "handheld" }]);
    const prop = beforeShotChecks(input({ shot: shot({ description: "@ade lifts his flute to @tunde; the other flute does not move." }) }));
    assert.deepEqual(item(prop, "camera"), { id: "camera", result: "pass", says: "handheld" }, "a pinned prop is not a locked camera");
  });

  it("holds a line that is not the script's word for word, or is another person's", () => {
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ audio: { kind: "dialogue", speaker: "ade", line: "The goat was in the car, Tunde." } }) })), "line"),
      { id: "line", result: "fix", says: "not in the script" });
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ audio: { kind: "dialogue", speaker: "tunde", line: "The goat was in the boot, Tunde!" } }) })), "line"),
      { id: "line", result: "fix", says: "another's line" }, "the same words, case and stops aside, but not this speaker's");
  });

  it("holds someone seen but not cited, and words about a body's build", () => {
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ description: "@ade turns back to @tunde. Behind them Ife crosses the floor." }) })), "named"),
      { id: "named", result: "fix", says: "Ife not cited" });
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ description: "@ade, slim and tall, turns back to @tunde." }) })), "named"),
      { id: "named", result: "fix", says: "body words: slim" });
  });

  it("does not find a describing name in every 'The', nor a title in a name (0.5.139)", () => {
    const characters = [...input().characters, { id: "the-dancer", name: "The Dancer" }, { id: "the-lady-in-white", name: "The Lady in White" },
      { id: "mrs-ojo", name: "Mrs Ojo" }, { id: "young-ayoka", name: "Young Ayoka" }];
    const plain = shot({ description: "@ade turns back to @tunde. The room is loud. Young men laugh at the bar." });
    assert.deepEqual(item(beforeShotChecks(input({ characters, shot: plain })), "named"), { id: "named", result: "pass", says: "Ade, Tunde" });
    const seen = shot({ description: "@ade turns back to @tunde. Behind them the dancer spins, and Mrs Ojo watches." });
    assert.deepEqual(item(beforeShotChecks(input({ characters, shot: seen })), "named"), { id: "named", result: "fix", says: "The Dancer, Ojo not cited" });
  });

  it("holds camera words that fight the film's look: locked off in a handheld film", () => {
    const checks = beforeShotChecks(input({ shot: shot({ camera: "MCU, the camera is locked off and does not move" }) }));
    assert.deepEqual(item(checks, "camera"), { id: "camera", result: "fix", says: "says locked off" });
    assert.deepEqual(beforeShotCount(checks).hardToFix, 1);
    assert.deepEqual(item(beforeShotChecks(input({ look: { camera: { kind: "locked" } }, shot: shot({ camera: "handheld, drifting" }) })), "camera"),
      { id: "camera", result: "fix", says: "says handheld" });
  });

  it("asks for the light to be named and a beat either side of the line, as advice", () => {
    const checks = beforeShotChecks(input({ scene: { script }, look: { camera: { kind: "handheld" } }, shot: shot({ durationSec: 3 }) }));
    assert.deepEqual(item(checks, "light"), { id: "light", result: "fix", says: "none named" });
    assert.deepEqual(item(checks, "beats"), { id: "beats", result: "fix", says: "0.3 s spare" }, "seven words take 2.7 s of 3");
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ durationSec: 2.5 }) })), "beats"), { id: "beats", result: "fix", says: "the line overruns" });
    assert.equal(beforeShotCount(checks).hardToFix, 0, "neither holds the press");
  });

  it("times the line by its recording once there is one (0.5.141)", () => {
    // Gold on Gold: estimated, shot 17's line fitted its 6 s and shot 16's 3 s was short; recorded, the other way round.
    const bar = "Ah, the bar. Yes. The bar is very fine tonight. The bar's leg is long.";
    const seventeen = shot({ id: "sh_379", durationSec: 6, audio: { kind: "dialogue", speaker: "tunde", line: bar } });
    assert.deepEqual(item(beforeShotChecks(input({ shot: seventeen })), "beats"), { id: "beats", result: "fix", says: "0.2 s spare" });
    assert.deepEqual(item(beforeShotChecks(input({ shot: seventeen, lineSec: 7.6 })), "beats"), { id: "beats", result: "fix", says: "recorded line runs 7.6 s" });
    assert.deepEqual(item(beforeShotChecks(input({ shot: shot({ durationSec: 3 }), lineSec: 1.84 })), "beats"),
      { id: "beats", result: "pass", says: "1.2 s spare, recorded" });
  });

  it("finds the newest finished recording of the shot's own words", () => {
    const line = shot().audio!.line!;
    const voice = (id: string, completedAt: string | undefined, prompt = line, coversShots = ["sh_13"]) =>
      ({ id, kind: "voice", coversShots, prompt, media: "speech.wav", ...(completedAt ? { completedAt } : {}) });
    const production = {
      takes: [voice("tk_old", "2026-11-24T10:00:00.000Z"), voice("tk_new", "2026-11-25T10:00:00.000Z"),
        voice("tk_running", undefined), voice("tk_reworded", "2026-11-25T11:00:00.000Z", "The goat was in the car, Tunde."),
        voice("tk_other", "2026-11-25T12:00:00.000Z", line, ["sh_14"]), { ...voice("tk_clip", "2026-11-25T13:00:00.000Z"), kind: "clip" }],
      takeMediaInfo: { tk_old: { mediaInfo: { durationSec: 3.1 } }, tk_new: { mediaInfo: { durationSec: 2.2 } }, tk_reworded: { mediaInfo: { durationSec: 9 } },
        tk_other: { mediaInfo: { durationSec: 9 } }, tk_clip: { mediaInfo: { durationSec: 9 } } },
    };
    assert.equal(recordedLineSec(production, shot()), 2.2, "the newest of its own, words matched case and stops aside");
    assert.equal(recordedLineSec(production, shot({ audio: { kind: "dialogue", speaker: "ade", line: "THE GOAT was in the boot, Tunde!" } })), 2.2);
    assert.equal(recordedLineSec({ ...production, takeMediaInfo: {} }, shot()), undefined, "unmeasured, so estimated");
    assert.equal(recordedLineSec(production, shot({ audio: { kind: "dialogue", speaker: "ade", line: "Something else entirely." } })), undefined);
  });

  it("needs a first frame only where clips are made from frames", () => {
    assert.deepEqual(item(beforeShotChecks(input({ hasFrame: false })), "frame"), { id: "frame", result: "fix", says: "none" });
    assert.equal(item(beforeShotChecks(input({ clipsFrom: "references", hasFrame: false })), "frame"), undefined);
  });

  /*
   * Issue 3450. A clip made from references that opens on the last frame of the shot before is
   * seen from somewhere else: the owner saw the join on 2026-11-27, where a clip carried on the
   * same set-up from a last frame.
   */
  describe("a new angle, where it opens on the shot before as a reference", () => {
    const before = shot({ id: "sh_12", number: 12, camera: "Two-shot across the table · handheld", framing: { size: "medium" }, view: { location: "the-club", viewId: "lv_booth" } });
    const opens = (over: Partial<Shot> = {}, rest: Partial<BeforeShotInput> = {}) => beforeShotChecks(input({
      clipsFrom: "references", previous: before,
      shot: shot({ camera: before.camera, framing: { size: "medium" }, view: before.view, continuity: { openOnPrevious: true }, ...over }), ...rest,
    }));

    it("holds the same view and camera set-up as the shot before", () => {
      const checks = opens();
      assert.deepEqual(item(checks, "angle"), { id: "angle", result: "fix", says: "same angle as the shot before" });
      assert.equal(beforeShotCount(checks).hardToFix, 1, "it holds the press");
      // The set-up is named by its camera words: case, spacing and stops aside, they are the same words.
      assert.equal(item(opens({ camera: "two-shot across the table, HANDHELD" }), "angle")?.result, "fix");
      // Neither shot naming a view is one view too: both are sent with the place's own.
      const plain = shot({ id: "sh_12", number: 12, camera: "MCU" });
      assert.equal(item(beforeShotChecks(input({ clipsFrom: "references", previous: plain, shot: shot({ camera: "MCU", continuity: { openOnPrevious: true } }) })), "angle")?.result, "fix");
      // A size the scene gives both of them is the same size.
      const scene = { script, defaults: { lighting: "purple from above", size: "close-up" } };
      assert.equal(item(beforeShotChecks(input({ scene, clipsFrom: "references", previous: shot({ id: "sh_12", number: 12, camera: "over Ade" }),
        shot: shot({ camera: "over Ade", framing: { size: "close-up" }, continuity: { openOnPrevious: true } }) })), "angle")?.result, "fix");
    });

    it("passes another view, other camera words, or another size or angle of frame, naming what it is seen from", () => {
      assert.deepEqual(item(opens({ view: { location: "the-club", viewId: "lv_bar" } }, { viewName: "From the bar" }), "angle"), { id: "angle", result: "pass", says: "From the bar" });
      assert.deepEqual(item(opens({ camera: "Over Tunde's shoulder, on Ade" }), "angle"), { id: "angle", result: "pass", says: "Over Tunde's shoulder, on Ade" });
      assert.deepEqual(item(opens({ framing: { size: "close-up" } }), "angle"), { id: "angle", result: "pass", says: "Two-shot across the table · handheld" });
      assert.equal(item(opens({ framing: { size: "medium", angle: "low" } }), "angle")?.result, "pass");
      // A lens or a move alone is the same place to stand.
      assert.equal(item(opens({ framing: { size: "medium", lens: "85mm", movement: "slow push" } }), "angle")?.result, "fix");
    });

    it("asks nothing where the shot does not open on the one before, opens on a true first frame, or is the scene's first", () => {
      assert.equal(item(opens({ continuity: {} }), "angle"), undefined);
      assert.equal(item(opens({}, { clipsFrom: "frames" }), "angle"), undefined, "a first frame is that frame, from that set-up");
      assert.equal(item(opens({}, { previous: undefined }), "angle"), undefined);
      assert.equal(item(beforeShotChecks(input()), "angle"), undefined, "and the list a shot always had is unchanged");
    });
  });

  /*
   * Issue 3498. Three takes in a car were chained, each opening on the last frame of the one before,
   * and the first take's face, close to the woman's and not hers, was carried into every take after
   * it. What the look at the carried take found of its faces is said before the next is made.
   */
  describe("the faces a carried frame brings", () => {
    const before = shot({ id: "sh_12", number: 12, camera: "Two-shot across the table · handheld" });
    const carried = (likeness: BeforeShotInput["carriedLikeness"], over: Partial<Shot> = {}, rest: Partial<BeforeShotInput> = {}) => beforeShotChecks(input({
      clipsFrom: "references", previous: before, carriedLikeness: likeness,
      shot: shot({ camera: "Over Tunde's shoulder, on Ade", continuity: { openOnPrevious: true }, ...over }), ...rest,
    }));

    it("says so where the take it opens on has no look at its faces, or one that found a face not theirs, and never holds the press", () => {
      assert.deepEqual(item(carried(null), "faces"), { id: "faces", result: "fix", says: "carries a take whose faces are not checked", soft: true });
      assert.deepEqual(item(carried("does-not-match"), "faces"), { id: "faces", result: "fix", says: "carries a take whose faces do not match", soft: true });
      assert.equal(beforeShotCount(carried("does-not-match")).hardToFix, 0, "it never holds the press");
      // A first frame carries the faces too, whatever the route.
      assert.equal(item(carried(null, {}, { clipsFrom: "frames" }), "faces")?.says, "carries a take whose faces are not checked");
      // Listed after the angle, before continuity and the board.
      const ids = carried(null).map((check) => check.id);
      assert.ok(ids.indexOf("faces") === ids.indexOf("angle") + 1 && ids.indexOf("faces") < ids.indexOf("continuity"), ids.join(", "));
    });

    it("is silent once the look found the faces theirs or could not tell, and where nothing is carried", () => {
      assert.equal(item(carried("matches"), "faces"), undefined);
      assert.equal(item(carried("cannot-tell"), "faces"), undefined, "a look that answered is a look");
      assert.equal(item(carried(undefined), "faces"), undefined, "the shot before has no chosen take to carry");
      assert.equal(item(carried(null, { continuity: {} }), "faces"), undefined, "the shot does not open on the one before");
      assert.equal(item(carried(null, {}, { previous: undefined }), "faces"), undefined, "the scene's first shot");
      assert.equal(item(carried(null, {}, { playsOn: true }), "faces"), undefined, "one take with the shot before: no frame between them");
      assert.equal(item(beforeShotChecks(input()), "faces"), undefined, "and the list a shot always had is unchanged");
    });
  });

  /*
   * Issue 3453. A chapter's plan left a woman leaning on a man's arm at the hob at the end of one
   * clip, and opened the next on her across the room, setting her clutch down at the far end of the
   * island. Each shot says where everyone is as it opens and ends, and the cut's two sides are held
   * to each other before either clip is made.
   */
  describe("where everyone is across the cut from the shot before", () => {
    const hob = shot({ id: "sh_4", number: 4, description: "@ife leans on @ade's arm at the hob.",
      whereabouts: { ends: "@ife at the hob, leaning on @ade's arm\n@ade at the hob, the spoon in his hand." } });
    const played = "Ife wants him to see she is leaving: she puts the clutch down hard and does not look at him.";
    const next = (whereabouts: Shot["whereabouts"], over: Partial<Shot> = {}) => shot({ id: "sh_5", number: 5, performance: played,
      description: "@ife sets her clutch down at the far end of the island; @ade watches her.", ...(whereabouts ? { whereabouts } : {}), ...over });
    const across = (whereabouts: Shot["whereabouts"], over: Partial<Shot> = {}, rest: Partial<BeforeShotInput> = {}) =>
      beforeShotChecks(input({ previous: hob, shot: next(whereabouts, over), ...rest }));
    const moved = { opens: "@ife at the far end of the island, setting her clutch down\n@ade at the hob, the spoon in his hand" };

    it("names the person and both places where a clip opens with someone where the one before did not leave them", () => {
      const checks = across(moved);
      assert.deepEqual(item(checks, "continuity"), { id: "continuity", result: "fix", says: "Ife at the hob, leaning on Ade's arm → at the far end of the island, setting her clutch down" });
      assert.equal(beforeShotCount(checks).hardToFix, 1, "it holds the press: every take of these words moves her");
      assert.deepEqual(checks.map((check) => check.id), ["line", "named", "performance", "stillness", "camera", "light", "beats", "frame", "continuity"], "listed after the angle and before the board");
    });

    it("passes an opening in the words the shot before ends in, case, stops and line breaks aside", () => {
      const same = { opens: "@ade at the hob; the spoon in his hand\n@ife at the hob, Leaning on @ade's arm" };
      assert.deepEqual(item(across(same), "continuity"), { id: "continuity", result: "pass", says: "as shot 4 ends" });
      // Someone who comes in is not someone who moved: only those named on both sides are held.
      assert.deepEqual(item(across({ opens: "@tunde in the doorway" }), "continuity"), { id: "continuity", result: "pass", says: "no one in both" });
    });

    it("leaves a cut marked as a jump in time or place alone", () => {
      const checks = across({ ...moved, jump: true });
      assert.deepEqual(item(checks, "continuity"), { id: "continuity", result: "pass", says: "jumps on purpose" });
      assert.equal(beforeShotCount(checks).hardToFix, 0);
    });

    it("carries everyone across where the shot opens on the last frame of the one before, unless its own words move someone", () => {
      assert.deepEqual(item(across(undefined, { continuity: { openOnPrevious: true } }), "continuity"), { id: "continuity", result: "pass", says: "opens on shot 4's last frame" });
      assert.deepEqual(item(across(undefined, { continuity: { continuesPrevious: true } }), "continuity")?.result, "pass", "a shot carried on from its footage too");
      assert.equal(item(across(moved, { continuity: { openOnPrevious: true } }), "continuity")?.result, "fix", "the words put her across the room all the same");
    });

    it("looks for no cut inside one take, and says nothing of a scene's first shot", () => {
      assert.equal(item(across(moved, {}, { playsOn: true }), "continuity"), undefined);
      assert.equal(item(beforeShotChecks(input({ shot: next(moved) })), "continuity"), undefined);
    });

    it("says where neither side is stated, and holds nothing for it: a plan from before the notes", () => {
      const unstated = beforeShotChecks(input({ previous: shot({ id: "sh_4", number: 4 }), shot: next(undefined) }));
      assert.deepEqual(item(unstated, "continuity"), { id: "continuity", result: "fix", says: "not stated", soft: true });
      assert.equal(beforeShotCount(unstated).hardToFix, 0, "said, not held");
      // One side alone is not a comparison either.
      assert.equal(item(across(undefined), "continuity")?.says, "not stated");
      assert.equal(item(beforeShotChecks(input({ previous: shot({ id: "sh_4", number: 4 }), shot: next(moved) })), "continuity")?.says, "not stated");
      // A cut between two shots with nobody in either has nothing to carry.
      const empty = (id: string, number: number): Shot => ({ id, number, title: "The room", description: "Rain on the window.", durationSec: 3 });
      assert.equal(item(beforeShotChecks(input({ previous: empty("sh_4", 4), shot: empty("sh_5", 5) })), "continuity"), undefined);
    });
  });

  it("reads each person and prop of a note from the mention its line opens on", () => {
    assert.deepEqual(whereaboutsIn("@ade and @ife at the hob\nthe pot on the back ring; @clutch on the island, shut.\nBoth tired."), [
      { sheet: "ade", says: "at the hob; the pot on the back ring" },
      { sheet: "ife", says: "at the hob; the pot on the back ring" },
      { sheet: "clutch", says: "on the island, shut.; Both tired." },
    ]);
    assert.deepEqual(whereaboutsIn("Everyone where they were."), [], "words ahead of any mention name nobody");
    assert.deepEqual(whereaboutsIn(undefined), []);
    assert.deepEqual(whereaboutsIn("@ife's hand on the rail"), [{ sheet: "ife", says: "'s hand on the rail" }]);
  });

  /*
   * Issue 3496. A parked car's take had its camera written into the driver's own seat, over his
   * shoulder, and the model moved him in front of the dashboard to make room. Said, never held.
   */
  describe("where the camera stands", () => {
    const car = (over: Partial<Shot> = {}) => shot({ whereabouts: { opens: "@ade in the driver's seat, behind the wheel\n@ife in the passenger seat, turned to him" }, ...over });
    const place = (over: Partial<Shot> = {}) => item(beforeShotChecks(input({ shot: car(over) })), "place");

    it("says so when the camera's words put it in a seat someone's whereabouts hold", () => {
      assert.deepEqual(place({ camera: "Camera in the driver's seat, over his left shoulder toward Ife." }),
        { id: "place", result: "fix", says: "Ade holds the driver's seat", soft: true });
      assert.equal(place({ camera: "Close on Ife from the passenger seat." })?.says, "Ife holds the passenger seat");
      // The camera's own sentences of the description count; the rest of it says where people are.
      assert.equal(place({ description: "@ade turns back to @tunde. The camera sits in the driver's seat." })?.says, "Ade holds the driver's seat");
      assert.equal(place({ camera: "From her seat, looking at him.", whereabouts: { opens: "@ife in her seat by the window" } })?.says, "Ife holds her seat");
      assert.equal(place({ camera: "From Ade's seat, across to Ife." })?.says, "Ade's own seat", "a seat called by its person's name is theirs");
      assert.equal(place({ camera: "From Ade's seat.", whereabouts: { opens: "@ade at the hob" } }), undefined, "where nobody sits, it is no one's now");
      const checks = beforeShotChecks(input({ shot: car({ camera: "Camera in the driver's seat." }) }));
      assert.equal(beforeShotCount(checks).hardToFix, 0, "it never holds the press");
    });

    it("stays silent where the camera stands somewhere nobody is, or where nobody's place is written", () => {
      assert.equal(place({ camera: "From the back seat, behind the passenger, over Ife's near shoulder." }), undefined);
      assert.equal(place({ camera: "Medium on Ade in the driver's seat." }), undefined, "the words say where Ade is, not the camera");
      // Next to a seat is where a camera can stand, as the craft says (review of PR 3497).
      for (const camera of ["Camera behind the driver's seat, at his headrest.", "Camera beside the driver's seat.", "Over his left shoulder, toward Ife.",
        "Camera between the seats, low.", "Camera behind Ade's seat."]) assert.equal(place({ camera }), undefined, camera);
      assert.equal(place({ camera: "Camera holds in place, then eases closer." }), undefined, "no one's place");
      assert.equal(place({ description: "@ade waits in the driver's seat." }), undefined, "the description's own words place people");
      assert.equal(item(beforeShotChecks(input({ shot: shot({ camera: "Camera in the driver's seat." }) })), "place"), undefined, "no whereabouts, nothing to read");
      // A prop in a seat is not a person: the camera may share a seat with a bag.
      assert.equal(place({ camera: "From the passenger seat.", whereabouts: { opens: "@ade in the driver's seat\n@bag on the passenger seat" } }), undefined);
    });
  });

  it("says when the shot's board holds others, so it can be made with them", () => {
    assert.deepEqual(item(beforeShotChecks(input({ board: { numbers: [12, 13, 14], seconds: 9.5 } })), "board"),
      { id: "board", result: "fix", says: "with 12–14 · 9.5 s" });
    assert.equal(item(beforeShotChecks(input()), "board"), undefined, "alone in its board, nothing to say");
  });
});
