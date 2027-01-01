import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compareReturnWords, currentTakeChecks, measureAudioSignal, MEASURED_WORD_TIMING_ENGINE, takeChecksCount, takeChecksOwed, type AgentMediaInventory } from "@arke-studio/contracts";
import {
  alike, askedCamera, askedPlaceStill, cameraPath, castNames, checkTake, judgeCamera, judgeCuts, judgeLight, judgeOutside, judgeStillness, judgeSync, judgeWords, outsideSlides,
  recordTakeChecks, spokenWords, stillHolds,
} from "../../src/takes/checks.js";
import type { AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/*
 * The checks after a take (design turns 287 and 288c). Each judgement is the fault Gold on Gold's
 * first Wan pass went out with: a dissolve inside take 69, voices nobody wrote after the lines of
 * 69 and 72, fifty takes that drifted and never breathed in a handheld film.
 */

const word = (text: string, startSec: number, probability = .9) => ({ text, startSec, endSec: startSec + .25, probability });

describe("the checks after a take: words", () => {
  it("hears the line as written, whatever its case and stops", () => {
    const { words, voice } = judgeWords("The verse, under the water.", ["the", "verse", "under", "the", "water"].map((w, i) => word(w, .5 + i * .3)));
    assert.deepEqual(words, { id: "words", result: "pass", says: "as written" });
    assert.deepEqual(voice, { id: "unwritten-voice", result: "pass", says: "none" });
  });

  it("says where a voice nobody wrote starts after the line, and where the take could end", () => {
    const heard = [...["ehen"].map(w => word(w, .6)), word("na", 7.6), word("so", 7.9)];
    const { words, voice } = judgeWords("Ehen.", heard);
    assert.equal(words?.result, "pass");
    assert.equal(voice.result, "fix");
    assert.equal(voice.says, "at 7.6 s");
    assert.equal(voice.endAtSec, 7.5, "a little before the voice");
  });

  it("does not take the line's own words, misheard, for a voice before or after it (0.5.138)", () => {
    const line = "Ehn-ehn. The goat was in the boot spiritually.";
    const heard = ["eh", "eh", "the", "goat", "was", "in", "the", "boot", "spiritually"].map(w => ({ text: w, startSec: null, probability: 1 }));
    assert.deepEqual(judgeWords(line, heard).voice, { id: "unwritten-voice", result: "pass", says: "none" });
    const more = [{ text: "hey", startSec: null, probability: 1 }, { text: "you", startSec: null, probability: 1 }, ...heard];
    assert.deepEqual(judgeWords(line, more).voice, { id: "unwritten-voice", result: "fix", says: "before the line" }, "two more than the line had");
  });

  it("does not take a breath the recogniser was unsure of for a voice", () => {
    const { voice } = judgeWords("Ehen.", [word("ehen", .6), word("ah", 7.6, .2), word("mm", 7.9, .3)]);
    assert.equal(voice.result, "pass");
  });

  it("tells a line spoken wrong, and lets a recogniser's slip pass", () => {
    const line = "The goat was in the boot, Tunde.";
    assert.equal(judgeWords(line, ["the", "goat", "was", "in", "a", "boot", "tunde"].map((w, i) => word(w, i * .3))).words?.result, "pass", "six of seven");
    const wrong = judgeWords(line, ["i", "was", "looking", "at", "the", "bar"].map((w, i) => word(w, i * .3))).words!;
    assert.equal(wrong.result, "fix");
    assert.match(wrong.says, /^heard “i was looking at the bar”$/);
    assert.deepEqual(judgeWords(line, []).words, { id: "words", result: "fix", says: "nothing heard" });
  });

  it("finds a voice in a shot with no line at all", () => {
    const { words, voice } = judgeWords(null, [word("thank", 4.2), word("you", 4.5)]);
    assert.equal(words, null);
    assert.equal(voice.says, "at 4.2 s");
  });

  it("compares words, not their spelling on the page", () => {
    assert.deepEqual(spokenWords("“Ehn-ehn.” He’s IN front!"), ["ehn", "ehn", "he's", "in", "front"]);
  });

  it("takes one sure word nobody wrote for a voice, and one unsure word for a breath (2026-11-26)", () => {
    // A take answered "What?" with a "Hmm?" of its own before the next line: one word, so it passed.
    const hmm = judgeWords("What?", [word("what", .4), word("hmm", 2.1, .92)]).voice;
    assert.equal(hmm.result, "fix");
    assert.equal(hmm.says, "at 2.1 s");
    assert.ok(hmm.endAtSec !== undefined && hmm.endAtSec < 2.1, "and the take could end before it");
    assert.equal(judgeWords("What?", [word("what", .4), word("mm", 2.1, .6)]).voice.result, "pass", "one word it was not sure of is a breath");
    assert.equal(judgeWords(null, [word("you", 3.3, .95)]).voice.says, "at 3.3 s", "and in a shot with no line");
  });

  it("hears a name the recogniser spells its own way, and says when it heard nothing like it (2026-11-26)", () => {
    const line = "Adeyemi Akinola, abeg, go and greet her before I die of shame on your behalf.";
    const names = castNames([{ type: "character", name: "Adeyemi \"Ade\" Akinola" }, { type: "character", name: "The Driver", aliases: ["Old Tunde"] }, { type: "location", name: "Greet Street" }]);
    assert.deepEqual([...names].sort(), ["ade", "adeyemi", "akinola", "driver", "tunde"], "the cast's names as words, without the words around them");
    const rest = ["go", "and", "greet", "her", "before", "i", "die", "of", "shame", "on", "your", "behalf"];
    const heardAs = (opening: string[]) => [...opening, ...rest].map((w, i) => word(w, .2 + i * .3));
    // Said right: the recogniser's English for it, split where it liked.
    const right = judgeWords(line, heardAs(["the", "yemi", "aki", "nola", "abeg"]), names);
    assert.deepEqual(right.words, { id: "words", result: "pass", says: "as written, 2 by sound" });
    assert.equal(right.voice.result, "pass", "the words the name was heard in are the line's, not a voice before it");
    // Said wrong: twelve words of fifteen passed, and the name reached the cut.
    assert.deepEqual(judgeWords(line, heardAs(["i", "do", "it", "in", "a", "bag"]), names).words, { id: "words", result: "fix", says: "name unclear: adeyemi akinola" });
    // The same loss with no name in it is a recogniser's slip, and says which words it lost.
    // ("abeg" was said: the recogniser's "a bag" is it.)
    assert.deepEqual(judgeWords(line, heardAs(["i", "do", "it", "in", "a", "bag"])).words, { id: "words", result: "pass", says: "13 of 15 words · not heard: adeyemi akinola" });
  });

  it("finds each word for itself: a long word beside a name does not carry the name (codex on PR 3327)", () => {
    const names = new Set(["tunde"]);
    // The whole gap set against the whole run was alike enough, and the name that was never said passed.
    assert.equal(judgeWords("Tunde, congratulations!", [word("congratulation", 1, .95)], names).words?.result, "fix");
    const dropped = judgeWords("Tunde, many congratulations to you!", ["many", "congratulation", "to", "you"].map((w, i) => word(w, .4 + i * .3)), names).words;
    assert.deepEqual(dropped, { id: "words", result: "fix", says: "name unclear: tunde" });
    // A word of one or two letters has no sound of its own: an "a" is inside every "bag".
    assert.equal(judgeWords("Go to a bar now.", ["go", "bag", "bar", "now"].map((w, i) => word(w, i * .3))).words?.says, "3 of 5 words · not heard: to a");
  });

  it("keeps what was said beside a word found by sound for the voice nobody wrote (codex on PR 3327)", () => {
    // The whole gap was credited to the line, so the "thank you" after it was never heard as added.
    const added = judgeWords("Congratulations!", [word("congratulation", 1, .95), word("thank", 2, .95), word("you", 2.3, .95)]);
    assert.deepEqual(added.words, { id: "words", result: "pass", says: "by sound" });
    assert.equal(added.voice.result, "fix");
    assert.equal(added.voice.says, "at 2.0 s");
    const before = judgeWords("Oya!", [word("hey", .2, .95), word("oh", 1.5), word("yeah", 1.7)]);
    assert.deepEqual([before.words?.says, before.voice.result, before.voice.says], ["by sound", "fix", "at 0.2 s"], "and before it");
  });

  it("finds a word where the line puts it, not its better spelling inside the next word (codex on PR 3327)", () => {
    const heard = ["jon", "johnsen", "come", "here", "now"].map((w, i) => word(w, .3 + i * .4));
    const judged = judgeWords("John Johnson, come here now.", heard, new Set(["john", "johnson"]));
    assert.deepEqual(judged.words, { id: "words", result: "pass", says: "as written, 2 by sound" });
    assert.equal(judged.voice.result, "pass", "and \"Jon\" is the name, not a voice nobody wrote");
  });

  it("stays quick on a long take whose words match nothing (codex on PR 3327)", () => {
    const line = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");
    const heard = Array.from({ length: 100 }, (_, i) => word(`other${i}`, i * .5));
    const started = performance.now(), judged = judgeWords(line, heard);
    assert.ok(performance.now() - started < 2000, "a hundred such words took fourteen seconds");
    assert.equal(judged.words?.result, "fix");
  });

  it("hears a word of another language in the English the recogniser made of it", () => {
    const oya = judgeWords("Oya!", [word("oh", .5), word("yeah", .7)]);
    assert.deepEqual(oya.words, { id: "words", result: "pass", says: "by sound" });
    assert.equal(oya.voice.result, "pass", "and does not take it for a voice nobody wrote");
    assert.equal(alike("boot", "boat"), .75);
    assert.equal(alike("tunde", "tony"), .4, "not everything is alike");
    assert.equal(alike("", "tony"), 0);
  });
});

describe("the checks after a take: cuts, camera, light, sync", () => {
  it("names a cut inside the take, and where to end before a late one", () => {
    assert.deepEqual(judgeCuts([], 8), { id: "cuts-inside", result: "pass", says: "none" });
    assert.deepEqual(judgeCuts([6.2], 8), { id: "cuts-inside", result: "fix", says: "at 6.2 s", endAtSec: 6.1 });
    assert.deepEqual(judgeCuts([1.2, 5], 8), { id: "cuts-inside", result: "fix", says: "2 · first at 1.2 s" });
  });

  /* The walk retake's dissolve, 4.30 to 4.63 s, passed this check as "none" beside the cut at 8 s (issue 3358). */
  it("names a dissolve inside the take by where it starts and ends, beside any cut, and where to end before a late one", () => {
    const walk = { startSec: 4.3, endSec: 4.633 };
    assert.deepEqual(judgeCuts([8], 12, [walk]), { id: "cuts-inside", result: "fix", says: "dissolve 4.30 to 4.63 s · cut at 8.0 s" });
    assert.deepEqual(judgeCuts([], 12, [walk]), { id: "cuts-inside", result: "fix", says: "dissolve 4.30 to 4.63 s" });
    assert.deepEqual(judgeCuts([], 8, [walk]), { id: "cuts-inside", result: "fix", says: "dissolve 4.30 to 4.63 s", endAtSec: 4.2 });
    assert.deepEqual(judgeCuts([2, 8], 12, [walk, { startSec: 9.5, endSec: 10 }]), { id: "cuts-inside", result: "fix", says: "2 dissolves · first 4.30 to 4.63 s · 2 cuts, first at 2.0 s" });
  });

  it("reads what the shot asked of the camera from its words", () => {
    assert.equal(askedCamera("handheld, gently breathing and drifting; eases closer on the word"), "handheld");
    assert.equal(askedCamera("the camera is locked off and does not move"), "still");
    assert.equal(askedCamera("slow push in"), null);
    assert.equal(askedCamera(undefined), null);
  });

  it("finds the camera's breath and its drift, and holds them against what was asked", () => {
    const breathing = Array.from({ length: 60 }, (_, i) => ({ dx: 1.2 * Math.cos(i * 1.3), dy: .8 * Math.sin(i * 1.7) }));
    const drifting = Array.from({ length: 60 }, () => ({ dx: .05, dy: 0 }));
    const still = Array.from({ length: 60 }, () => ({ dx: 0, dy: 0 }));
    assert.match(judgeCamera(breathing, 256, "handheld").says, /^handheld · \d+ px$/);
    assert.equal(judgeCamera(breathing, 256, "handheld").result, "pass");
    const drift = judgeCamera(drifting, 256, "handheld");
    assert.equal(drift.result, "fix", "Gold on Gold: drifted and never breathed");
    assert.match(drift.says, /^drifts \d+ px, no breath$/);
    assert.deepEqual(judgeCamera(still, 256, "handheld"), { id: "camera", result: "fix", says: "still · asked handheld" });
    assert.equal(judgeCamera(breathing, 256, "still").result, "fix");
    assert.deepEqual(judgeCamera(still, 256, null), { id: "camera", result: "pass", says: "still" });
  });

  it("measures how far the picture moved between two frames, to a fraction of a pixel", () => {
    const width = 128, height = 72;
    const texture = (shift: number) => {
      const frame = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const u = x + shift;
        frame[y * width + x] = Math.round(128 + 50 * Math.sin(u * .31) * Math.cos(y * .27) + 25 * Math.sin(u * .11 + y * .07));
      }
      return frame;
    };
    const [step] = cameraPath([texture(0), texture(3)], width, height);
    assert.ok(Math.abs(Math.abs(step!.dx) - 3) < .35, `moved ${step!.dx}`);
    assert.ok(Math.abs(step!.dy) < .35);
  });

  it("reads a black hold or a fade as a camera that did not move (codex on PR 3306)", () => {
    const width = 256, height = 144, flat = Array.from({ length: 60 }, () => new Uint8Array(width * height).fill(30));
    const steps = cameraPath(flat, width, height);
    assert.ok(steps.every(step => step.dx === 0 && step.dy === 0));
    assert.deepEqual(judgeCamera(steps, width, "still"), { id: "camera", result: "pass", says: "still" });
  });

  it("holds the light against the shots either side", () => {
    assert.equal(judgeLight({ first: 100, last: 100 }, null, null), null);
    assert.deepEqual(judgeLight({ first: 100, last: 104 }, { number: 12, last: 96 }, { number: 14, first: 110 }),
      { id: "light", result: "pass", says: "as shots 12 and 14" });
    assert.deepEqual(judgeLight({ first: 60, last: 100 }, { number: 12, last: 110 }, null), { id: "light", result: "fix", says: "darker than shot 12" });
  });

  it("says how far the take's voice sits from the read it was sent", () => {
    assert.deepEqual(judgeSync({ lagSec: .01, follows: true }), { id: "lip-sync", result: "pass", says: "10 ms" });
    assert.deepEqual(judgeSync({ lagSec: .12, follows: true }), { id: "lip-sync", result: "fix", says: "late 120 ms" });
    assert.deepEqual(judgeSync({ lagSec: null, follows: false }), { id: "lip-sync", result: "fix", says: "does not follow the read" });
  });
});

/*
 * Stillness (issue 3452): a man stood motionless for seven seconds while the woman opposite spoke,
 * and every take passed. A room with people in it, as grey frames at ten a second: each person a
 * patch of their own texture that sways while they move and keeps its place while they hold, the
 * whole picture panned across by the camera a pixel a frame where it pans.
 */
type Person = { x: number; at: (t: number) => number };
const ROOM_W = 256, ROOM_H = 144;
const roomFrame = (t: number, people: readonly Person[], pan = 0) => {
  const frame = new Uint8Array(ROOM_W * ROOM_H);
  for (let y = 0; y < ROOM_H; y++) for (let x = 0; x < ROOM_W; x++) {
    const u = x + pan;
    let value = 128 + 40 * Math.sin(u * .23) * Math.cos(y * .19) + 20 * Math.sin(u * .07 + y * .05);
    for (const person of people) {
      const off = person.at(t), local = u - person.x - off;
      if (Math.abs(local) <= 20 && y >= 30 && y <= 130) value = 128 + 70 * Math.sin(local * .5) * Math.sin(y * .4);
    }
    frame[y * ROOM_W + x] = Math.max(0, Math.min(255, Math.round(value)));
  }
  return frame;
};
/** Swaying, or held where the sway left them for the seconds given. */
const sways = (holds: ReadonlyArray<[number, number]> = []) => (t: number) => {
  const held = holds.find(([from, to]) => t >= from && t < to);
  return 5 * Math.sin(2 * Math.PI * (held ? held[0] : t) / .9);
};
/** Shifting a few pixels every tenth of a second, never back to where they hold, or held for the seconds given: a hold with edges a test can time. */
const moves = (holds: ReadonlyArray<[number, number]> = []) => (t: number) =>
  holds.some(([from, to]) => t >= from - 1e-9 && t < to - 1e-9) ? 0 : 3 + 3 * (Math.round(t * 10) % 3);
const room = (seconds: number, people: readonly Person[], panPerFrame = 0) => Array.from({ length: seconds * 10 }, (_, i) => roomFrame(i / 10, people, i * panPerFrame));
const stillness = (frames: Uint8Array[]) => judgeStillness(stillHolds(frames, ROOM_W, ROOM_H, cameraPath(frames, ROOM_W, ROOM_H)));

describe("the checks after a take: stillness", () => {
  it("flags a person who holds still for five seconds while the other speaks, with the time and where", () => {
    assert.deepEqual(stillness(room(8, [{ x: 40, at: moves() }, { x: 205, at: moves([[1.5, 6.5]]) }])), { id: "stillness", result: "fix", says: "held 5.0 s from 1.5 s · right" });
    // So with the other swaying as a body does, pulling the camera's path after them.
    assert.deepEqual(stillness(room(8, [{ x: 40, at: sways() }, { x: 205, at: sways([[1.5, 6.5]]) }])), { id: "stillness", result: "fix", says: "held 5.0 s from 1.5 s · right" });
  });

  it("flags a take in which nobody moves, from where they stop", () => {
    assert.deepEqual(stillness(room(8, [{ x: 205, at: moves([[1.5, 6.5]]) }])), { id: "stillness", result: "fix", says: "nothing moves 5.0 s from 1.5 s" });
  });

  /*
   * A sway comes back past where it was, so a part can read the same a moment apart while someone
   * moves: a moving take may show a hold of a second or so, never one of the seconds that are flagged.
   */
  const passes = (check: ReturnType<typeof stillness>) => {
    assert.equal(check.result, "pass");
    assert.match(check.says, /^(no hold|longest [01]\.\d s)$/);
  };

  it("passes a take whose people keep moving, and one whose holds are short", () => {
    passes(stillness(room(8, [{ x: 40, at: sways() }, { x: 205, at: sways() }])));
    assert.deepEqual(stillness(room(8, [{ x: 40, at: moves() }, { x: 205, at: moves() }])), { id: "stillness", result: "pass", says: "no hold" });
    assert.deepEqual(stillness(room(8, [{ x: 40, at: moves() }, { x: 205, at: moves([[2, 4.5]]) }])), { id: "stillness", result: "pass", says: "longest 2.5 s" });
  });

  it("takes the camera's own move out: a pan across a person who never moves is a hold, and one across a person moving is not", () => {
    const still = room(6, [{ x: 150, at: () => 0 }], 1);
    assert.deepEqual(stillness(still), { id: "stillness", result: "fix", says: "nothing moves 6.0 s from 0.0 s" });
    // Left in, the pan alone reads as movement everywhere.
    passes(judgeStillness(stillHolds(still, ROOM_W, ROOM_H, still.slice(1).map(() => ({ dx: 0, dy: 0 })))));
    passes(stillness(room(6, [{ x: 150, at: sways() }], 1)));
  });

  it("counts holds apart in time once, and ends a hold at a cut without taking the cut for a movement", () => {
    assert.equal(stillness(room(10, [{ x: 40, at: moves() }, { x: 205, at: moves([[.5, 4.5], [5.5, 9.5]]) }])).says, "2 holds · longest 4.0 s from 0.5 s · right");
    const frames = room(10, [{ x: 40, at: moves() }, { x: 205, at: moves([[1, 9]]) }]), path = cameraPath(frames, ROOM_W, ROOM_H);
    assert.equal(judgeStillness(stillHolds(frames, ROOM_W, ROOM_H, path)).says, "held 8.0 s from 1.0 s · right");
    // Cut at 5 s, each side is a part that stopped moving at a cut, which may be someone leaving: neither is a hold.
    const cut = new Set([49]);
    passes(judgeStillness(stillHolds(frames, ROOM_W, ROOM_H, path.map((step, i) => (cut.has(i) ? { dx: 0, dy: 0 } : step)), cut)));
  });
});

/*
 * The view outside (issue 3502): a parked car rolled, its skyline slid past the window while the
 * cabin held, and every check passed. A cabin as grey frames at ten a second, its own texture still,
 * with a window on the right whose view slides past; the camera pans, zooms or sways across all of
 * it as asked, and a person-like patch on the left can sway back and forth.
 */
const CABIN_W = 256, CABIN_H = 144, WINDOW = { x0: 176, x1: 250, y0: 18, y1: 72 };
type Cabin = { slide?: number; pan?: number; zoom?: number; sway?: number; person?: boolean };
const cabinFrame = (t: number, cabin: Cabin) => {
  const frame = new Uint8Array(CABIN_W * CABIN_H);
  const zoom = 1 + (cabin.zoom ?? 0) * t * 10, pan = (cabin.pan ?? 0) * t * 10 + (cabin.sway ?? 0) * Math.sin(2 * Math.PI * t / 1.1);
  for (let y = 0; y < CABIN_H; y++) for (let x = 0; x < CABIN_W; x++) {
    // Where in the world the camera sees through this pixel: zoomed about the middle, panned across.
    const u = (x - CABIN_W / 2) / zoom + CABIN_W / 2 + pan, v = (y - CABIN_H / 2) / zoom + CABIN_H / 2;
    let value = 128 + 40 * Math.sin(u * .23) * Math.cos(v * .19) + 20 * Math.sin(u * .07 + v * .05) + 15 * Math.cos(u * .41 - v * .13);
    // The view through the glass, slid by `slide` pixels a frame.
    if (u >= WINDOW.x0 && u < WINDOW.x1 && v >= WINDOW.y0 && v < WINDOW.y1) {
      const w = u + (cabin.slide ?? 0) * t * 10;
      value = 110 + 50 * Math.sin(w * .37 + v * .11) * Math.sin(v * .29) + 25 * Math.cos(w * .13 - v * .21);
    }
    if (cabin.person) {
      const local = u - 70 - 8 * Math.sin(2 * Math.PI * t / 1.6);
      if (Math.abs(local) <= 22 && v >= 30 && v <= 130) value = 128 + 70 * Math.sin(local * .5) * Math.sin(v * .4);
    }
    frame[y * CABIN_W + x] = Math.max(0, Math.min(255, Math.round(value)));
  }
  return frame;
};
const outside = (cabin: Cabin, placeStill = true) => {
  const frames = Array.from({ length: 80 }, (_, i) => cabinFrame(i / 10, cabin));
  return judgeOutside(outsideSlides(frames, CABIN_W, CABIN_H, cameraPath(frames, CABIN_W, CABIN_H)), placeStill);
};

describe("the checks after a take: the view outside", () => {
  it("flags a window whose view slides past a cabin that holds, with its speed, its way, from when and where", () => {
    // Half a pixel a frame of a 256-wide picture is 37.5 pixels a second of a 1920-wide one.
    assert.deepEqual(outside({ slide: .5 }), { id: "outside", result: "fix", says: "slides 37 px/s left from 0.0 s · right" });
    // A third of a pixel a frame is 22.5; found between pixels, it reads a little short.
    assert.deepEqual(outside({ slide: -.3 }), { id: "outside", result: "fix", says: "slides 21 px/s right from 0.0 s · right" });
    // A hand on the camera moves cabin and view alike: the slide is still the view's.
    assert.deepEqual(outside({ slide: .5, sway: 2 }), { id: "outside", result: "fix", says: "slides 36 px/s left from 0.0 s · right" });
    // With a person swaying in front of the camera beside it.
    assert.equal(outside({ slide: .5, person: true }).result, "fix");
  });

  it("is advice where the shot does not say the place stands still: the figure, as for a car that drives", () => {
    assert.deepEqual(outside({ slide: .5 }, false), { id: "outside", result: "pass", says: "slides 37 px/s left from 0.0 s · right" });
  });

  it("passes a pan, a zoom, a person swaying and a view that holds: the room's own move is taken out", () => {
    for (const cabin of [{}, { pan: 1 }, { zoom: .004 }, { person: true }, { sway: 2, person: true }] satisfies Cabin[]) {
      assert.deepEqual(outside(cabin), { id: "outside", result: "pass", says: "holds" }, JSON.stringify(cabin));
    }
    // Under 15 px/s it is a decoder's or a slow head's, not a slide.
    assert.deepEqual(outside({ slide: .1 }), { id: "outside", result: "pass", says: "holds" });
  });

  it("does not look for a slide while the camera moves: a pan carries the cabin against the view as a moving car would (parallax)", () => {
    assert.deepEqual(outside({ slide: .5, pan: 1 }), { id: "outside", result: "pass", says: "holds" });
  });

  it("reads the place standing still from the shot's words, never from the camera's or a person's", () => {
    assert.equal(askedPlaceStill(["Ade and Ife eat suya in the parked car", undefined]), true);
    assert.equal(askedPlaceStill(["They sit at the kerb, engine off"]), true);
    assert.equal(askedPlaceStill(["", "static", "The car does not move; only the steam does"]), true);
    assert.equal(askedPlaceStill(["The car pulls away across the bridge", "tracking alongside"]), false);
    assert.equal(askedPlaceStill(["Ade does not move", "the camera is locked off and does not move"]), false);
  });

  it("reads stationary and stopped only of a vehicle, never of a fixed camera or a person (codex on PR 3507)", () => {
    // A camera fixed inside a car that drives shows the street going by: advice, not a fix.
    assert.equal(askedPlaceStill(["The car drives across the bridge", "The camera is stationary inside the cabin"]), false);
    assert.equal(askedPlaceStill(["Ade has stopped talking; the city lights slide by"]), false);
    assert.equal(askedPlaceStill(["Ade waits at the kerb", "the camera stopped on her face"]), false);
    assert.equal(askedPlaceStill(["The car is stationary at the kerb"]), true);
    assert.equal(askedPlaceStill(["A stopped taxi under the bridge lights"]), true);
    assert.equal(askedPlaceStill(["The van has come to a stop outside the shop"]), true);
    assert.equal(askedPlaceStill(["Ife's car sits at the curb"]), true);
  });
});

const sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const W = 256, H = 144, CUT_AT = 3;
/**
 * The take: a textured room the camera sways across as a hand holds it, cut at 3 s to another,
 * or dissolving into it over the 0.4 s from 3 s, as the walk retake's model did (issue 3358).
 */
const swayFrame = (i: number, dissolve = false) => {
  const t = i / 10, sway = 3 * Math.sin(2 * Math.PI * t / 1.1), lift = 2 * Math.sin(2 * Math.PI * t / 1.7);
  const share = dissolve ? Math.max(0, Math.min(1, (t - CUT_AT) / .4)) : t >= CUT_AT ? 1 : 0;
  const frame = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x + sway, v = y + lift;
    const first = 128 + 50 * Math.sin(u * .31) * Math.cos(v * .27) + 25 * Math.sin(u * .11 + v * .07), second = 128 + 60 * Math.sin(u * .19 + v * .05) * Math.sin(v * .33);
    frame[y * W + x] = Math.max(0, Math.min(255, Math.round((1 - share) * first + share * second)));
  }
  return frame;
};

/**
 * Shot 12 of the fixture's Saltlight (a voice-over line) with a new clip, and shot 13 after it
 * with a chosen take that opens dark. The clip's sound stops at 5.5 s of its 6 s picture, and a
 * read of it past there is refused, as the native decoder refuses one (codex on PR 3306).
 */
async function landed(options: { soundKind?: string; dissolve?: boolean; topview?: boolean } = {}) {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", sceneRaw = await readFile(join(dir, scenePath));
  const scene = JSON.parse(sceneRaw.toString("utf8"));
  scene.shots = scene.shots.map((shot: { id: string; audio?: object }) => (shot.id === "sh_12" && options.soundKind ? { ...shot, audio: { ...shot.audio, kind: options.soundKind } } : shot));
  const sceneEdit = options.soundKind ? [{ path: scenePath, action: "replace" as const, baseHash: sha(sceneRaw), content: JSON.stringify(scene, null, 2) }] : [];
  {
    const clip = Buffer.from("CLIP fixture"), next = Buffer.from("NEXT fixture");
    const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
    const takeId = "tk_01M8CHECK00000000000000001", nextId = "tk_01M8CHECK00000000000000002";
    const take = { ...base, id: takeId, coversShots: ["sh_12"], mediaHash: sha(clip), ...(options.topview ? { provider: "topview" } : {}) };
    const neighbour = { ...base, id: nextId, coversShots: ["sh_13"], mediaHash: sha(next) };
    const selectionsRaw = await readFile(join(dir, "productions/saltlight/selections.json")), selections = JSON.parse(selectionsRaw.toString("utf8"));
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${takeId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(take) },
      { path: `productions/saltlight/takes/${takeId}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: clip.toString("base64") },
      { path: `productions/saltlight/takes/${nextId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(neighbour) },
      { path: `productions/saltlight/takes/${nextId}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: next.toString("base64") },
      { path: "productions/saltlight/selections.json", action: "replace", baseHash: sha(selectionsRaw),
        content: JSON.stringify({ ...selections, sh_13: { acceptedTakeId: nextId } }) },
      ...sceneEdit,
    ] });
    const SOUND_SEC = 5.5;
    const inventory: AgentMediaInventory = { durationSec: 6, streams: [
      { index: 0, kind: "video", codec: "fixture", width: 1280, height: 720, frameRate: "24/1", durationSec: 6, startTimeSec: 0 },
      { index: 1, kind: "audio", codec: "fixture", sampleRate: 32000, channels: 2, durationSec: SOUND_SEC, startTimeSec: 0 },
    ] };
    const isNext = async (path: string) => (await readFile(path)).equals(next), dissolve = options.dissolve === true;
    const tools: AgentMediaTools = {
      version: async () => "fixture", probeVersion: async () => "fixture", probe: async () => inventory,
      frame: async () => { throw new Error("no stills in this fixture"); },
      audio: async () => { throw new Error("no channel QC in this fixture"); },
      speechAudio: async (_path, _stream, startSec, endSec) => {
        if (endSec > SOUND_SEC + .025) throw new Error("decoded audio fell short of the interval");
        return { bytes: writeSpeechWav({ rate: 16000, samples: new Float32Array(Math.round((endSec - startSec) * 16000)) }), durationSec: Math.round((endSec - startSec) * 16000) / 16000 };
      },
      grayFrames: async (path, _stream, startSec, endSec, options) => {
        const count = Math.max(1, Math.round((endSec - startSec) * (options.fps ?? 10)));
        // The next shot opens dark: a level the take's last frame is well above.
        if (await isNext(path)) return { frames: Array.from({ length: count }, () => new Uint8Array(64 * 36).fill(40)), width: 64, height: 36, fps: options.fps };
        return { frames: Array.from({ length: count }, (_, i) => swayFrame(Math.round(startSec * 10) + i, dissolve)), width: W, height: H, fps: options.fps };
      },
    };
    const heard = ["the", "verse", "under", "the", "water"].map((w, i) => word(w, .5 + i * .3)).concat([word("listen", 4.8), word("here", 5.1)]);
    const ports = {
      tools, now: () => "2026-11-25T12:00:00.000Z",
      speech: async (bytes: Uint8Array) => ({ text: heard.map(w => w.text).join(" "), seconds: (bytes.length - 44) / 2 / 16000,
        engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" }, words: heard }),
    };
    return { store, take, tools, ports, takeId };
  }
}

describe("a take checked when it lands", () => {
  it("checks exact silence on every original channel when an insert has no word times (#3827)", async () => {
    const { store, take, ports, tools, takeId } = await landed({ topview: true, soundKind: "ambience" });
    const signal = new AbortController().signal;
    const pcm = Buffer.alloc(5.5 * 32000 * 2 * 4);
    const measure = async (bytes: Buffer, stream = 1, durationSec = 5.5) => {
      const read = async () => measureAudioSignal(bytes, 32000, 2, stream, sha(bytes));
      await checkTake(store, "saltlight", takeId, { ...ports,
        tools: { ...tools, audio: read, probe: async (path, abort) => {
          const inventory = await tools.probe(path, abort);
          return { ...inventory, durationSec, streams: inventory.streams.map(stream =>
            stream.kind === "audio" ? { ...stream, durationSec: 5.499969 } : stream) };
        } },
        speech: async () => { throw new Error("No acoustic interval"); },
      }, signal);
      return currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    };
    const quiet = await measure(pcm);
    assert.deepEqual(quiet.returnSpeech, { startSec: 0, endSec: 5.5, words: [] });
    assert.equal(quiet.items.find(item => item.id === "unwritten-voice")?.result, "pass");
    assert.equal((await measure(pcm.subarray(8))).returnSpeech, undefined, "one missing sample frame");
    assert.equal((await measure(pcm, 0)).returnSpeech, undefined, "different stream");
    assert.equal((await measure(pcm, 1, 6)).returnSpeech, undefined, "the audio stops before the picture");
    pcm.writeFloatLE(1e-7, 4);
    assert.equal((await measure(pcm)).returnSpeech, undefined, "even a very quiet right channel needs a check");
    pcm.writeFloatLE(-1e-7, 0);
    assert.equal((await measure(pcm)).returnSpeech, undefined, "a silent downmix can hide opposing channels");
  });

  it("distinguishes Whisper's quiet insert marker from spoken words on a return (#3827)", async () => {
    const { store, take, ports, tools, takeId } = await landed({ topview: true });
    const samples = new Float32Array(88000).fill(.2, 16000, 16320);
    async function measure(...texts: string[]) {
      const audio = writeSpeechWav({ rate: 16000, samples });
      await checkTake(store, "saltlight", takeId, { ...ports,
        tools: { ...tools, speechAudio: async () => ({ bytes: audio, durationSec: 5.5 }) },
        speech: async bytes => ({ ...await ports.speech(bytes), text: texts.join(" "), words: texts.map((text, i) => word(text, i + 1)) }),
      }, new AbortController().signal);
      return currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)?.returnSpeech;
    }
    assert.deepEqual((await measure("[BLANK_AUDIO]"))?.words, []);
    samples.fill(.2, 16000, 48000);
    assert.equal(await measure("[BLANK_AUDIO]"), undefined, "a possible voice still needs review");
    assert.deepEqual((await measure("blank", "audio"))?.words.map(w => w.text), ["blank", "audio"]);
    assert.deepEqual((await measure("[BLANK_AUDIO]", "wait"))?.words.map(w => w.text), ["[BLANK_AUDIO]", "wait"]);
  });

  it("measures both readings when a Topview transcript collapsed a repeat across a pause (#3827)", async () => {
    const { store, take, ports, tools, takeId } = await landed({ topview: true });
    const samples = new Float32Array(88000).fill(.2, 8000, 36000).fill(.2, 52000, 80000);
    const audio = writeSpeechWav({ rate: 16000, samples });
    const local = { ...ports, tools: { ...tools, speechAudio: async () => ({ bytes: audio, durationSec: 5.5 }) } };
    const current = () => currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    const signal = new AbortController().signal;
    const calls: number[] = [];
    const speech = async (bytes: Uint8Array) => {
      const result = await ports.speech(bytes);
      calls.push(result.seconds);
      const words = result.words.slice(0, 5);
      return { ...result, words, text: words.map(w => w.text).join(" ") };
    };
    await checkTake(store, "saltlight", takeId, { ...local, speech }, signal);
    assert.deepEqual(calls, [5.5, 2.75, 2.75]);
    const words = current().returnSpeech!.words;
    assert.equal(words.length, 10);
    assert.deepEqual(words[5], word("the", 3.25));
    assert.equal(current().items.find(item => item.id === "unwritten-voice")?.result, "fix");
    const cue = { performanceId: "first", speaker: "Maren", text: "The verse under the water.",
      startFrame: 0, endFrame: 66, wholeReading: true };
    const frames = words.map(({ text, startSec, endSec, probability }) =>
      ({ text, probability, frame: Math.floor(startSec * 24), endFrame: Math.ceil(endSec * 24) }));
    const extra = compareReturnWords([cue], frames).differences;
    assert.equal(extra.length, 5);
    assert.deepEqual(extra[0], { kind: "extra", text: "the", frame: 78 });
    assert.deepEqual(compareReturnWords([cue, { ...cue, performanceId: "second", startFrame: 66, endFrame: 132 }], frames).differences, []);

    // A sound either side of a pause need not be a second voice.
    calls.length = 0;
    await checkTake(store, "saltlight", takeId, { ...local, speech: async bytes => {
      const part = await speech(bytes);
      return calls.length === 3 ? { ...part, words: [], text: "" } : part;
    } }, signal);
    assert.deepEqual(calls, [5.5, 2.75, 2.75]);
    assert.deepEqual(current().returnSpeech!.words, words.slice(0, 5));

    // A failed part cannot leave the whole-file false match as timing evidence.
    await checkTake(store, "saltlight", takeId, { ...local, speech: async bytes => {
      if (bytes.length < audio.length) throw new Error("No timing");
      return speech(bytes);
    }, transcribe: async () => "The verse under the water" }, signal);
    assert.equal(current().returnSpeech, undefined);
  });

  it("keeps the existing local word times for Topview once, without inventing times on text fallback (#3827)", async () => {
    const { store, take, ports, takeId } = await landed({ topview: true });
    const evidence = () => currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)?.returnSpeech;
    let calls = 0;
    const signal = new AbortController().signal;
    await checkTake(store, "saltlight", takeId, { ...ports, speech: async bytes => { calls++; return ports.speech(bytes); } }, signal);
    assert.equal(calls, 1);
    assert.equal(evidence()?.startSec, 0);
    assert.equal(evidence()?.endSec, 5.5);
    assert.deepEqual(evidence()?.words.at(-1), word("here", 5.1));
    await checkTake(store, "saltlight", takeId, { ...ports, speech: async () => { throw new Error("No timing"); },
      transcribe: async () => "The verse under the water" }, signal);
    assert.equal(evidence(), undefined);
  });

  it("measures a clip of a shot with a line, records it beside the take, and the scan reads it back", async () => {
    const { store, take, tools, ports, takeId } = await landed();
    const result = await checkTake(store, "saltlight", takeId, ports, new AbortController().signal);
    assert.equal(result, "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    assert.ok(record, "the scan read the record back, current for the take's media");
    assert.equal(record.returnSpeech, undefined, "other providers keep their existing checks");
    const by = Object.fromEntries(record.items.map(item => [item.id, item]));
    assert.deepEqual(record.items.map(item => item.id), ["words", "unwritten-voice", "cuts-inside", "camera", "light", "stillness", "outside"], "in the list's order");
    assert.equal(by["words"]!.says, "as written");
    assert.equal(by["unwritten-voice"]!.result, "fix");
    assert.equal(by["unwritten-voice"]!.says, "at 4.8 s");
    assert.equal(by["cuts-inside"]!.result, "fix");
    assert.equal(by["cuts-inside"]!.says, "at 3.0 s");
    assert.match(by["camera"]!.says, /^handheld · \d+ px$/, "the sway is a hand's");
    assert.deepEqual(by["light"], { id: "light", result: "fix", says: "brighter than shot 2" });
    // The camera sways over a room nobody moves in: the sway is taken out, and the picture holds still either side of its cut, three seconds each.
    assert.deepEqual(by["stillness"], { id: "stillness", result: "pass", says: "longest 3.0 s" });
    // Nothing in it slides past the room the hand sways across.
    assert.deepEqual(by["outside"], { id: "outside", result: "pass", says: "holds" });
    assert.deepEqual(record.skipped, [{ id: "lip-sync", reason: "no-voice-sent" }]);
    // A clip that is not a take of one shot is passed over.
    assert.equal(await checkTake(store, "saltlight", "tk_01J8A0000000000000000000A1", { tools, now: () => "2026-11-25T12:00:00.000Z" }, new AbortController().signal), "not-checkable");
  });

  it("names a dissolve the take's model made where a cut would be, from its start to its end, and keeps the camera's path off it (issue 3358)", async () => {
    const { store, take, ports, takeId } = await landed({ dissolve: true });
    assert.equal(await checkTake(store, "saltlight", takeId, ports, new AbortController().signal), "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    const by = Object.fromEntries(record.items.map(item => [item.id, item]));
    // This decoder gives no frame times to place it by, so it stands where the tenths bracket it, the sway's tenth either side of 3 to 3.4 s.
    assert.deepEqual(by["cuts-inside"], { id: "cuts-inside", result: "fix", says: "dissolve 2.80 to 3.50 s" });
    assert.match(by["camera"]!.says, /^handheld · \d+ px$/, "the dissolve's frames are no move of the camera's");
  });

  it("does not hold a song's words against a shot whose sound is the song", async () => {
    const { store, take, ports, takeId } = await landed({ soundKind: "music" });
    assert.equal(await checkTake(store, "saltlight", takeId, ports, new AbortController().signal), "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    assert.deepEqual(record.items.map(item => item.id), ["cuts-inside", "camera", "light", "stillness", "outside"]);
    assert.deepEqual(record.skipped.filter(item => item.id !== "lip-sync"), [{ id: "words", reason: "sung" }, { id: "unwritten-voice", reason: "sung" }]);
  });

  /*
   * A world checked before stillness keeps its checks, which said nothing of it: read as they were,
   * every take showed all it had passed and the bench checked on sight only takes with none (review
   * of PR 3495). The bench asks for what they owe, which is measured alone and laid into them.
   */
  it("completes checks from before stillness and the outside with those alone: one read of the picture, no speech, the rest as it was", async () => {
    const { store, take, tools, ports, takeId } = await landed();
    const signal = new AbortController().signal, production = () => store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    assert.equal(await checkTake(store, "saltlight", takeId, ports, signal), "checked");
    const whole = currentTakeChecks(production(), take)!;
    // The record as a build from before stillness wrote it, newest for the take: it says nothing of the outside either (issue 3502).
    const later = new Set(["stillness", "outside"]);
    const before = { ...whole, ts: "2026-11-30T12:00:00.000Z", items: whole.items.filter(item => !later.has(item.id)) };
    assert.equal(await recordTakeChecks(store, "saltlight", before), true);
    assert.deepEqual(takeChecksOwed(currentTakeChecks(production(), take)!), ["stillness", "outside"]);
    let pictures = 0, heard = 0;
    const counted = { ...ports, speech: async () => { heard++; throw new Error("no speech is read"); }, tools: { ...tools,
      grayFrames: (...args: Parameters<NonNullable<AgentMediaTools["grayFrames"]>>) => { pictures++; return tools.grayFrames!(...args); },
      speechAudio: async () => { heard++; throw new Error("no speech is read"); } } };
    assert.equal(await checkTake(store, "saltlight", takeId, counted, signal, { owed: true }), "checked");
    const completed = currentTakeChecks(production(), take)!;
    assert.deepEqual([completed.items.filter(item => !later.has(item.id)), completed.skipped], [before.items, before.skipped], "the rest as it was");
    assert.deepEqual(completed.items.slice(-2), whole.items.filter(item => later.has(item.id)), "what a whole check measures, last in the list");
    assert.deepEqual([pictures, heard], [1, 0]);
    // One from the build with stillness and not the outside owes the outside alone, read the same way.
    await recordTakeChecks(store, "saltlight", { ...completed, items: completed.items.filter(item => item.id !== "outside") });
    assert.deepEqual(takeChecksOwed(currentTakeChecks(production(), take)!), ["outside"]);
    assert.equal(await checkTake(store, "saltlight", takeId, counted, signal, { owed: true }), "checked");
    assert.deepEqual([currentTakeChecks(production(), take)!.items, pictures, heard], [whole.items, 2, 0]);
    // Owing nothing, it writes nothing.
    const file = join(store.dir, "productions/saltlight/take-checks.jsonl"), lines = async () => (await readFile(file, "utf8")).split("\n").filter(Boolean).length, had = await lines();
    assert.equal(await checkTake(store, "saltlight", takeId, counted, signal, { owed: true }), "checked");
    assert.deepEqual([await lines(), pictures], [had, 2]);
    // A take never checked is checked whole, owed or not.
    const view = { ...take, id: "tk_01M8CHECK0000000000000000W", coversShots: ["sh_13"] };
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${view.id}/take.json`, action: "create", baseHash: null, content: JSON.stringify(view) },
      { path: `productions/saltlight/takes/${view.id}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: Buffer.from("CLIP fixture").toString("base64") }] });
    assert.equal(await checkTake(store, "saltlight", view.id, ports, signal, { owed: true }), "checked");
    const viewed = currentTakeChecks(production(), production().takes.find(row => row.id === view.id)!)!;
    assert.ok(viewed.items.some(item => item.id === "cuts-inside"), "measured whole");
    // And one whose shot names nobody owes only its skip, made with nothing read.
    await recordTakeChecks(store, "saltlight", { ...viewed, skipped: viewed.skipped.filter(item => item.id !== "stillness") });
    pictures = 0;
    assert.equal(await checkTake(store, "saltlight", view.id, counted, signal, { owed: true }), "checked");
    assert.deepEqual(currentTakeChecks(production(), production().takes.find(row => row.id === view.id)!)!.skipped.at(-1), { id: "stillness", reason: "no-person" });
    assert.equal(pictures, 0);
    // Owing the outside as well, that is read and the stillness still skipped.
    const nobody = currentTakeChecks(production(), production().takes.find(row => row.id === view.id)!)!;
    await recordTakeChecks(store, "saltlight", { ...nobody, items: nobody.items.filter(item => item.id !== "outside"), skipped: nobody.skipped.filter(item => item.id !== "stillness") });
    assert.equal(await checkTake(store, "saltlight", view.id, counted, signal, { owed: true }), "checked");
    const both = currentTakeChecks(production(), production().takes.find(row => row.id === view.id)!)!;
    assert.deepEqual([both.items.at(-1)?.id, both.skipped.at(-1), pictures], ["outside", { id: "stillness", reason: "no-person" }, 1]);
  });

  it("does not measure stillness on a shot that names nobody: a view that holds still is a view (issue 3452)", async () => {
    const { store, take, ports } = await landed();
    const view = { ...take, id: "tk_01M8CHECK0000000000000000V", coversShots: ["sh_13"] };
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${view.id}/take.json`, action: "create", baseHash: null, content: JSON.stringify(view) },
      { path: `productions/saltlight/takes/${view.id}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: Buffer.from("CLIP fixture").toString("base64") }] });
    assert.equal(await checkTake(store, "saltlight", view.id, ports, new AbortController().signal), "checked");
    const production = store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const record = currentTakeChecks(production, production.takes.find(row => row.id === view.id)!)!;
    assert.equal(record.items.some(item => item.id === "stillness"), false);
    assert.deepEqual(record.skipped.find(item => item.id === "stillness"), { id: "stillness", reason: "no-person" });
    assert.deepEqual(takeChecksCount(record).unchecked, 0, "nothing owed: it is not counted as not checked");
  });

  it("measures a segment of a pass over its own range, its times from the segment's start (0.5.135)", async () => {
    const { store, ports } = await landed();
    const dir = store.dir, passBytes = Buffer.from("PASS fixture");
    const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
    const passId = "tk_01M8CHECK00000000000000003", segmentId = "tk_01M8CHECK00000000000000004";
    const { media: _media, ...unfiled } = base;
    const pass = { ...base, id: passId, coversShots: ["sh_12", "sh_13"], mediaHash: sha(passBytes) };
    const segment = { ...unfiled, id: segmentId, coversShots: ["sh_12"], segment: { passTakeId: passId, inSec: 2, outSec: 6 } };
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${passId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(pass) },
      { path: `productions/saltlight/takes/${passId}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: passBytes.toString("base64") },
      { path: `productions/saltlight/takes/${segmentId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(segment) },
    ] });
    assert.equal(await checkTake(store, "saltlight", passId, ports, new AbortController().signal), "not-checkable", "a pass covers two shots");
    assert.equal(await checkTake(store, "saltlight", segmentId, ports, new AbortController().signal), "checked");
    const production = store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const record = currentTakeChecks(production, production.takes.find(t => t.id === segmentId)!)!;
    assert.equal(record.sourceHash, sha(passBytes), "fenced on the pass's clip");
    // A segment cut before issue 3410 was cut at its plan's seconds, so its edge with shot 13 says so.
    assert.deepEqual(record.items.find(item => item.id === "cuts-inside"), { id: "cuts-inside", result: "fix", says: "end from the plan · at 1.0 s" }, "the pass's cut at 3 s is 1 s into the segment that starts at 2");
  });

  it("says nothing of the plan for a segment cut at its picture's cuts, and says which edge kept it (issue 3410)", async () => {
    const { store, ports } = await landed();
    const dir = store.dir, passBytes = Buffer.from("PASS cut at its cuts");
    const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
    const passId = "tk_01M8CHECK00000000000000008", onCutsId = "tk_01M8CHECK00000000000000009", onPlanId = "tk_01M8CHECK0000000000000000A";
    const { media: _media, ...unfiled } = base;
    const pass = { ...base, id: passId, coversShots: ["sh_12", "sh_13"], mediaHash: sha(passBytes) };
    // The pass cuts at 3 s: shot 12 is cut there, and shot 13 is read from where its plan put it, at 3.5.
    const segment = (id: string, shotId: string, inSec: number, outSec: number, segmentCut: object) => ({ ...unfiled, id, coversShots: [shotId],
      params: { ...base.params, segmentCut }, segment: { passTakeId: passId, inSec, outSec } });
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${passId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(pass) },
      { path: `productions/saltlight/takes/${passId}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: passBytes.toString("base64") },
      { path: `productions/saltlight/takes/${onCutsId}/take.json`, action: "create", baseHash: null,
        content: JSON.stringify(segment(onCutsId, "sh_12", 0, 3, { planned: { inSec: 0, outSec: 3.5 }, out: "cut" })) },
      { path: `productions/saltlight/takes/${onPlanId}/take.json`, action: "create", baseHash: null,
        content: JSON.stringify(segment(onPlanId, "sh_13", 3.5, 6, { planned: { inSec: 3.5, outSec: 6 }, in: "plan" })) },
    ] });
    for (const id of [onCutsId, onPlanId]) assert.equal(await checkTake(store, "saltlight", id, ports, new AbortController().signal), "checked");
    const production = store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const cuts = (id: string) => currentTakeChecks(production, production.takes.find(t => t.id === id)!)!.items.find(item => item.id === "cuts-inside");
    assert.deepEqual(cuts(onCutsId), { id: "cuts-inside", result: "pass", says: "none" }, "cut on the picture's own cut, nothing inside");
    assert.deepEqual(cuts(onPlanId), { id: "cuts-inside", result: "fix", says: "start from the plan" }, "no step inside to find, and still not known to start on its shot");
  });

  it("holds a segment's lip sync against the read sent for its own shot, never another shot's (2026-11-26)", async () => {
    const { store, ports } = await landed();
    const dir = store.dir, passBytes = Buffer.from("PASS with a read");
    const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
    const passId = "tk_01M8CHECK00000000000000005", firstId = "tk_01M8CHECK00000000000000006", secondId = "tk_01M8CHECK00000000000000007";
    // The pass was sent one line to follow, shot 13's; every segment carries the pass's reads.
    const params = { ...base.params, audioReferences: { references: [{ intent: "performance-sync", performance: { target: { shotId: "sh_13" }, provenance: { outputHash: `sha256:${"a".repeat(64)}` } } }] } };
    const { media: _media, ...unfiled } = base;
    const pass = { ...base, id: passId, coversShots: ["sh_12", "sh_13"], mediaHash: sha(passBytes), params };
    const segment = (id: string, shotId: string, inSec: number, outSec: number) => ({ ...unfiled, id, coversShots: [shotId], params, segment: { passTakeId: passId, inSec, outSec } });
    await store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/saltlight/takes/${passId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(pass) },
      { path: `productions/saltlight/takes/${passId}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: passBytes.toString("base64") },
      { path: `productions/saltlight/takes/${firstId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(segment(firstId, "sh_12", 0, 3)) },
      { path: `productions/saltlight/takes/${secondId}/take.json`, action: "create", baseHash: null, content: JSON.stringify(segment(secondId, "sh_13", 3, 6)) },
    ] });
    for (const id of [firstId, secondId]) assert.equal(await checkTake(store, "saltlight", id, ports, new AbortController().signal), "checked");
    const production = store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const lipSync = (id: string) => currentTakeChecks(production, production.takes.find(t => t.id === id)!)!.skipped.find(item => item.id === "lip-sync");
    assert.deepEqual(lipSync(firstId), { id: "lip-sync", reason: "no-voice-sent" }, "shot 12 was sent no read: shot 13's line is not held against it");
    assert.deepEqual(lipSync(secondId), { id: "lip-sync", reason: "unavailable" }, "shot 13's own read is its (this fixture has no sound to measure it with)");
  });

  it("hears a take nobody speaks in as nothing heard, not as unavailable (0.5.136)", async () => {
    const { store, take, ports, takeId } = await landed();
    const quiet = { ...ports, speech: async (bytes: Uint8Array) => ({ text: "", seconds: (bytes.length - 44) / 2 / 16000,
      engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" }, words: [] }) };
    assert.equal(await checkTake(store, "saltlight", takeId, quiet, new AbortController().signal), "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    const by = Object.fromEntries(record.items.map(item => [item.id, item]));
    assert.deepEqual(by["words"], { id: "words", result: "fix", says: "nothing heard" }, "shot 12's line was never said");
    assert.deepEqual(by["unwritten-voice"], { id: "unwritten-voice", result: "pass", says: "none" });
  });

  it("judges the line from the recogniser's text when it cannot place a word in time (0.5.137)", async () => {
    const { store, take, ports, takeId } = await landed();
    const refusing = { ...ports, speech: async () => { throw new Error("a word has no usable timing or an unresolved pause"); },
      transcribe: async () => "The verse, under the water. Listen here." };
    assert.equal(await checkTake(store, "saltlight", takeId, refusing, new AbortController().signal), "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    const by = Object.fromEntries(record.items.map(item => [item.id, item]));
    assert.deepEqual(by["words"], { id: "words", result: "pass", says: "as written" });
    assert.deepEqual(by["unwritten-voice"], { id: "unwritten-voice", result: "fix", says: "after the line" }, "where, with no time to end at");
  });

  it("keeps the picture's checks when the sound cannot be read", async () => {
    const { store, take, tools, ports, takeId } = await landed();
    const refused = { ...ports, tools: { ...tools, speechAudio: async () => { throw new Error("decoder refused"); } } };
    assert.equal(await checkTake(store, "saltlight", takeId, refused, new AbortController().signal), "checked");
    const record = currentTakeChecks(store.getBundle().productions.find(p => p.meta.id === "saltlight")!, take)!;
    assert.deepEqual(record.items.map(item => item.id), ["cuts-inside", "camera", "light", "stillness", "outside"]);
    assert.ok(record.skipped.some(item => item.id === "words" && item.reason === "unavailable"));
  });

  it("reads the newest line for a take and reports a damaged one without losing the rest", async () => {
    const dir = await makeTempWorld();
    const line = (says: string, ts: string) => JSON.stringify({ schemaVersion: 1, kind: "after-take", ts, takeId: "tk_01J8C0000000000000000000C3", shotId: "sh_12",
      sourceHash: "sha256:00000000", items: [{ id: "cuts-inside", result: "pass", says }], skipped: [] });
    await writeFile(join(dir, "productions/saltlight/take-checks.jsonl"), `${line("none", "2026-11-25T10:00:00.000Z")}\nnot json\n${line("still none", "2026-11-25T11:00:00.000Z")}\n`);
    const store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
    const production = store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    assert.equal(production.takeChecks?.["tk_01J8C0000000000000000000C3"]?.items[0]?.says, "still none");
    assert.ok(store.getBundle().problems.some(problem => problem.path === "productions/saltlight/take-checks.jsonl" && /line 2/.test(problem.message)));
  });
});
