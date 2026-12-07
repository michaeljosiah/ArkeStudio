import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sceneScore, scoreDirects, scorePromptFor, scoreShotPrompt, takeLines, type SceneRecord, type Shot } from "../src/index.js";

/*
 * The translator (design turn 291 rule 12, epic 3511 slice 5): set-up E of the creek, the thumb,
 * as turn 291's notes score it and work its Wan 3.0 prompt through.
 */

const digest = `sha256:${"a".repeat(64)}` as never;
const blocks = [
  { id: "blk_reach", kind: "action" as const, text: "Ade reaches for his water." },
  { id: "blk_wait", kind: "dialogue" as const, speaker: "ife", text: "Wait." },
  { id: "blk_thumb", kind: "action" as const, text: "Her thumb touches the corner of his mouth and moves slowly across the whole of his lower lip, with almost no pressure." },
  { id: "blk_lips", kind: "dialogue" as const, speaker: "ife", text: "You have something on your lips." },
  { id: "blk_crack", kind: "action" as const, text: "His hand tightens on the bottle until the plastic gives a small sharp crack." },
];
const shotC: Shot = { id: "sh_c" as Shot["id"], number: 1, title: "Wait", description: "@ade and @ife in the car.", camera: "Two-shot through the windscreen, tight, chests up", durationSec: 2,
  covers: [{ blockId: "blk_reach", textDigest: digest }, { blockId: "blk_wait", textDigest: digest }] };
const shotE: Shot = {
  id: "sh_e" as Shot["id"], number: 2, title: "Ade's close", description: "@ade in the driver's seat, her near hand soft in the foreground.",
  camera: "A close shot of Ade's face from beside her seat, at his eye height, her hand soft and out of focus in the near foreground",
  framing: { lens: "85 mm", focus: "very shallow", movement: "handheld and almost still: the frame breathes and does not travel" },
  durationSec: 6,
  whereabouts: { opens: "@ade in the driver's seat behind the wheel, turned a little towards her, his near hand at the door pocket holding a water bottle half out" },
  covers: [{ blockId: "blk_thumb", textDigest: digest }, { blockId: "blk_lips", textDigest: digest }, { blockId: "blk_crack", textDigest: digest }],
};
const scene: SceneRecord = {
  id: "sc_04" as never, number: 4, slug: "the-creek", title: "The creek", status: "accepted", version: 15,
  script: { blocks }, shots: [shotC, shotE],
  score: {
    goingIn: "She has just heard that his father died when he was seventeen, and that nobody has called him Yemi since. The car has gone quiet.",
    people: { ife: { want: "to see what he does when she crosses the line", hide: "that she means it" }, ade: { want: "it not to stop", hide: "everything" } },
    beats: [{ id: "bt_wait", from: "blk_reach", name: "Wait.", turn: "talk → touch", feel: "held breath", tempo: "slow", tell: "the bottle cracking in his hand",
      nots: ["a grin", "leaning in", "slow motion", "a change in the light", "anything passing the window"] }],
    lines: {
      blk_thumb: { sec: 1.8, body: "Ade is completely still; his lips part a fraction; he holds his breath", eyes: "His eyes go down to her hand",
        looks: [{ who: "ade", at: "her hand" }, { who: "ife", at: "his eyes", atSec: 1.2, glance: true }] },
      blk_lips: { pauseSec: 0.6, body: "quietly, matter-of-fact", playing: "to make it ordinary", listener: "Ade's eyes on her thumb" },
      blk_crack: { pauseSec: 1.6, sec: 0.8, body: "The only part of him that moves" },
    },
    locks: [
      { kind: "light", text: "The roof light is on, warm, soft and even, and it does not change" },
      { kind: "still", text: "The car does not move: through the driver's window the embankment road and its trees stay exactly where they are, and nothing passes" },
    ],
    sound: { bed: "the engine ticking as it cools, the creek lapping at the stones, very quiet", music: "none", cues: [{ blockId: "blk_crack", text: "the bottle's small crack" }] },
  },
};
const names: Record<string, string> = { ade: "Ade", ife: "Ife" };
const score = sceneScore({ scene, beats: [], defaults: undefined, nameOf: (id) => names[id] });
const compile = (shots: Shot[]) => scoreShotPrompt({ scene, shots, score, nameOf: (id) => names[id], characters: new Set(["ade", "ife"]),
  place: "Lagos, after midnight, inside a black Toyota Land Cruiser parked at the edge of Five Cowries Creek, the engine off", aspect: "16:9", family: "wan" });

describe("a shot's Score, translated for Wan 3.0", () => {
  it("writes set-up E in the order that worked on the chapter: length, going in, place and locks, where everyone is, camera, what happens on a clock, performance, dialogue, sound", () => {
    assert.equal(compile([shotE]).text, `A 6-second shot from a feature film, 16:9. One unbroken take from one camera position: no cuts, no dissolves.

Going in: She has just heard that his father died when he was seventeen, and that nobody has called him Yemi since. The car has gone quiet.

Lagos, after midnight, inside a black Toyota Land Cruiser parked at the edge of Five Cowries Creek, the engine off. The car does not move: through the driver's window the embankment road and its trees stay exactly where they are, and nothing passes. The roof light is on, warm, soft and even, and it does not change.

WHERE EVERYONE IS: exactly one person, each once. Ade in the driver's seat behind the wheel, turned a little towards her, his near hand at the door pocket holding a water bottle half out. Ife is out of shot.

CAMERA: A close shot of Ade's face from beside her seat, at his eye height, her hand soft and out of focus in the near foreground. 85 mm. Very shallow focus. Handheld and almost still: the frame breathes and does not travel.

WHAT HAPPENS, AND HOW IT IS PLAYED:
0 to 1.5 s: Her thumb touches the corner of his mouth and moves slowly across the whole of his lower lip, with almost no pressure. Ade is completely still; his lips part a fraction; he holds his breath. His eyes go down to her hand. At 1.2 s Ife glances to his eyes, once, then away.
2 to 4.1 s: Ife, off screen, quietly, matter-of-fact: "You have something on your lips." Ife says it to make it ordinary. Ade's eyes on her thumb.
5.4 s: His hand tightens on the bottle until the plastic gives a small sharp crack. The only part of him that moves.
5.4 s: The bottle's small crack.

PERFORMANCE: Ade wants it not to stop and hides everything. Ife wants to see what he does when she crosses the line and hides that she means it. The moment is held breath. It turns on the bottle cracking in his hand. Nobody looks at the camera.
Not: a grin; leaning in; slow motion; a change in the light; anything passing the window.

DIALOGUE, spoken in exactly this order, each line once:
1. Ife, off screen: "You have something on your lips."
After line 1 nobody says anything more.

Ambience: the engine ticking as it cools, the creek lapping at the stones, very quiet; the bottle's small crack.
No background music.`);
  });

  it("presses the take's lines inside its length, so nothing is asked for past the end", () => {
    const { clock } = compile([shotE]);
    assert.ok(clock.lines.every((line) => line.end <= 6.01), JSON.stringify(clock.lines));
  });

  it("plays only the lines its shots cover, each once, and counts who is seen", () => {
    const { text, lines } = compile([shotC]);
    assert.deepEqual(lines.map((line) => line.key), ["blk_reach", "blk_wait"]);
    assert.match(text, /WHERE EVERYONE IS: exactly two people, each once\. Ade is in the shot\. Ife is in the shot\./);
    assert.match(text, /1\. Ife: "Wait\."\nAfter line 1 nobody says anything more\./);
    assert.deepEqual(takeLines(score, [shotC, shotE]).map((line) => line.shotId), ["sh_c", "sh_c", "sh_e", "sh_e", "sh_e"]);
  });

  it("says nobody speaks in a take with no line", () => {
    const silent: SceneRecord = { ...scene, script: { blocks: [blocks[0]!] }, shots: [{ ...shotC, covers: [{ blockId: "blk_reach", textDigest: digest }] }] };
    const text = scoreShotPrompt({ scene: silent, shots: [{ ...shotC, covers: [{ blockId: "blk_reach", textDigest: digest }] }], score: sceneScore({ scene: silent, beats: [], defaults: undefined, nameOf: (id) => names[id] }),
      nameOf: (id) => names[id], characters: new Set(["ade", "ife"]), aspect: "16:9", family: "wan" }).text;
    assert.match(text, /DIALOGUE: none\. Nobody speaks\./);
  });

  it("directs only where the Score says something a take would be told", () => {
    assert.equal(scoreDirects(scene, score, [shotE]), true);
    const { score: _none, ...bare } = scene;
    assert.equal(scoreDirects(bare as SceneRecord, sceneScore({ scene: bare as SceneRecord, beats: [], defaults: undefined, nameOf: () => undefined }), [shotE]), false);
    // A Score of people alone directs; a shot that plays none of the script is left its own words (codex on PR 3522).
    const people: SceneRecord = { ...scene, score: { people: { ade: { want: "to leave" } } } };
    const read = (record: SceneRecord) => sceneScore({ scene: record, beats: [], defaults: undefined, nameOf: (id) => names[id] });
    assert.equal(scoreDirects(people, read(people), [shotE]), true);
    const unlinked = { ...shotE, id: "sh_u" as Shot["id"], covers: [] };
    const withUnlinked: SceneRecord = { ...scene, shots: [shotC, shotE, unlinked] };
    assert.equal(scoreDirects(withUnlinked, read(withUnlinked), [unlinked]), false);
  });

  it("says the camera as the shot is made, its inherited lens included, and a held look where the line's eyes are silent (codex on PR 3522)", () => {
    const plain = { ...shotE, framing: undefined, camera: "Ade's close" } as Shot;
    const looking: SceneRecord = { ...scene, defaults: { lens: "50 mm", size: "close-up" }, shots: [shotC, plain],
      score: { ...scene.score, lines: { ...scene.score!.lines, blk_lips: { looks: [{ who: "ade", at: "her thumb", atSec: 0.5 }] } } } };
    const text = scoreShotPrompt({ scene: looking, shots: [plain], score: sceneScore({ scene: looking, beats: [], defaults: undefined, nameOf: (id) => names[id] }),
      nameOf: (id) => names[id], characters: new Set(["ade", "ife"]), aspect: "16:9", family: "wan" }).text;
    assert.match(text, /CAMERA: Ade's close\. Close-up\. 50 mm\./);
    assert.match(text, /Ade looks at her thumb from \d+(\.\d)? s\./);
  });

  it("counts whom the shot confirms on screen over whom its words cite (codex on PR 3522)", () => {
    const confirmed = { ...shotC, visualFacts: { composition: "Ife alone through the windscreen", onScreenCharacters: [{ characterId: "ife", presentation: "face", depth: "foreground" }] } } as unknown as Shot;
    const text = compile([confirmed]).text;
    assert.match(text, /WHERE EVERYONE IS: exactly one person, each once\. Ife is in the shot\./);
  });

  it("sets the take in the place its shot cites, not the scene's (codex on PR 3522)", () => {
    const sheets = [
      { id: "ade", type: "character", name: "Ade" }, { id: "ife", type: "character", name: "Ife" },
      { id: "the-car", type: "location", name: "The car" }, { id: "the-creek", type: "location", name: "The creek bank" },
    ] as never;
    const outside = { ...shotE, description: "@ade stands on @the-creek, looking back at the car." };
    const inCar: SceneRecord = { ...scene, inherits: { location: "the-car" }, shots: [shotC, outside] } as SceneRecord;
    const text = scorePromptFor({ sheets, look: undefined, scene: inCar, shot: outside, family: "wan", aspect: "16:9" })!;
    assert.match(text, /\n\nThe creek bank\. /);
  });

  it("names no ban the Score does not hold, and lets a Score play to the lens (codex on PR 3522)", () => {
    const toLens: SceneRecord = { ...scene, score: { ...scene.score, lines: { ...scene.score!.lines, blk_lips: { eyes: "straight into the camera" } } } };
    const text = scoreShotPrompt({ scene: toLens, shots: [shotE], score: sceneScore({ scene: toLens, beats: [], defaults: undefined, nameOf: (id) => names[id] }),
      nameOf: (id) => names[id], characters: new Set(["ade", "ife"]), aspect: "16:9", family: "wan" }).text;
    assert.doesNotMatch(text, /Nobody looks at the camera|never in a smile/);
  });
});
