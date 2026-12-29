import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { narrationFindings, openingFinding, sceneFindings, turnFindings } from "../src/scene-findings.js";
import { sha256Hex } from "../src/sha256.js";
import type { ProductionBundle } from "../src/client-state.js";
import type { Scene, Shot } from "../src/scene.js";

/**
 * The scene's own review (design turn 102). Nothing here blocks, nothing is stored, and every
 * finding is a sentence naming the shot it is about — the shape the season's findings already
 * hold, one level down.
 */

function shot(over: Partial<Shot> & { id: string; number: number }): Shot {
  return { title: `Shot ${over.number}`, description: "Something happens.", ...over } as Shot;
}

function scene(shots: Shot[], defaults?: Scene["defaults"]): Scene {
  return {
    id: "sc_01",
    number: 1,
    slug: "the-vigil",
    title: "The vigil",
    shots,
    ...(defaults ? { defaults } : {}),
  } as Scene;
}

describe("source narration before a line (#3818)", () => {
  const line = { id: "blk_ask", kind: "dialogue" as const, speaker: "ife", text: "What about THE invitation?" };
  const action = { id: "blk_show", kind: "action" as const, text: "She unfolds the invitation." };
  const picture = (number: number, block: typeof line | typeof action) => shot({ id: "sh_" + number, number,
    covers: [{ blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) }] });
  const show = { id: "letter", kind: "inner", verdict: "show", name: "The invitation", reason: "It sets up the question.",
    chapters: ["supper"], units: ["post"] };
  const production = { meta: { format: "video", kind: "series" }, adaptation: { plan: {
    steps: { verdicts: "accepted" }, verdicts: [show, { ...show, id: "second" }],
  } } } as unknown as ProductionBundle;
  const page = { ...scene([picture(1, action), picture(2, line)]),
    source: [{ chapter: "supper", unit: "post", hash: "sha256:" + "f".repeat(64) }],
    script: { blocks: [action, line] } };

  it("uses current coverage before the first mention and the actual shot order in Animatic", () => {
    assert.deepEqual(narrationFindings(production, page), []);
    for (const order of [["sh_2"], ["sh_2", "sh_1"]]) {
      const notes = narrationFindings(production, page, { order });
      assert.equal(notes.length, 1);
      assert.equal(notes[0]!.blockId, line.id);
      assert.equal(notes[0]!.shotId, "sh_2");
      assert.match(notes[0]!.message, /The invitation/);
    }
    const stale = { ...action, text: "She hides the invitation." };
    assert.equal(narrationFindings(production, { ...page, script: { blocks: [stale, line] } }).length, 1);
  });

  it("checks the first question the audience actually hears after a reorder (#3818)", () => {
    const reply = { ...line, id: "blk_reply", speaker: "ade", text: "Who sent the invitation?" };
    const both = { ...page, shots: [...page.shots, picture(3, reply)], script: { blocks: [action, line, reply] } };
    assert.deepEqual(narrationFindings(production, both), []);
    const first = narrationFindings(production, both, { order: ["sh_3", "sh_1", "sh_2"] });
    assert.equal(first[0]?.blockId, reply.id);
    assert.equal(first[0]?.shotId, "sh_3");
    const later = { ...both, script: { blocks: [reply, line, action] } };
    assert.deepEqual(narrationFindings(production, later, { order: ["sh_1", "sh_2", "sh_3"] }), []);
  });

  it("respects the approved Show choice and the exact source, words and block", () => {
    const bare = { ...page, script: { blocks: [line] } };
    assert.equal(narrationFindings(production, bare).length, 1);
    assert.deepEqual(narrationFindings(production, { ...bare, source: [{ ...page.source[0]!, unit: "tea" }] }), []);
    assert.deepEqual(narrationFindings(production, { ...bare, script: { blocks: [{ ...line, text: "The invitations?" }] } }), []);
    assert.deepEqual(narrationFindings(production, { ...bare, script: { blocks: [line, line] } }), []);
    assert.deepEqual(narrationFindings(production, { ...bare, script: { blocks: [action] } }), []);
    assert.deepEqual(narrationFindings({ meta: production.meta }, bare), []);
    const changed = structuredClone(production);
    changed.adaptation!.plan.steps.verdicts = "review";
    assert.deepEqual(narrationFindings(changed, bare), []);
    changed.adaptation!.plan.steps.verdicts = "accepted";
    for (const item of changed.adaptation!.plan.verdicts!) item.verdict = "cut";
    assert.deepEqual(narrationFindings(changed, bare), []);
  });
});

describe("a declared turn in the Score (#3818)", () => {
  const production = { meta: { format: "video", kind: "series" } as ProductionBundle["meta"] };
  const blocks = ["blk_first", "blk_second", "blk_third"].map(id => ({ id, kind: "action" as const, text: "A knock." }));
  const [first, second, third] = blocks.map(({ id, text }) => ({ blockId: id, textDigest: `sha256:${sha256Hex(text)}` as const }));
  const shared = shot({ id: "sh_1", number: 1, covers: [first!, second!] });
  const reaction = shot({ id: "sh_2", number: 2, covers: [second!, third!] });
  const page: Scene = { ...scene([shared, reaction]), script: { blocks },
    score: { beats: [{ id: "bt_knock", from: "blk_second", turn: "She knows", tempo: "held" }] } };

  it("looks for fresh coverage confined to the turn and present in the range under review", () => {
    assert.deepEqual(turnFindings(production, page), []);
    const notes = turnFindings(production, page, { shotIds: new Set([shared.id]) });
    assert.equal(notes.length, 1);
    assert.equal(notes[0]?.beat, 2);
    assert.equal(notes[0]?.shotId, shared.id);
    assert.match(notes[0]!.message, /Beat 2.*She knows.*shot of its own/);
    assert.equal(turnFindings(production, page, { shotIds: new Set() })[0]?.shotId, undefined);
    assert.deepEqual(turnFindings({ meta: { ...production.meta, kind: "stills" } }, page), []);
    assert.deepEqual(turnFindings(production, { ...page, shots: [], score: { beats: [
      { id: "bt_knock", from: "blk_second", turn: " ", tempo: "held" },
    ] } }), []);
  });

  it("does not count a stale, ambiguous or missing citation alongside a fresh one", () => {
    for (const covers of [
      [second!, { ...third!, textDigest: `sha256:${sha256Hex("Silence.")}` as const }],
      [second!, third!, third!],
      [second!, { ...third!, blockId: "blk_gone" }],
    ]) assert.equal(turnFindings(production, { ...page, shots: [{ ...reaction, covers }] }).length, 1);
  });
});

describe("an establishing view at the opening (#3818)", () => {
  const page = { ...scene([
    shot({ id: "sh_1", number: 1, framing: { size: "Wide" } }),
    shot({ id: "sh_2", number: 2 }),
  ], { size: "Medium close-up" }), inherits: { location: "harbour", timeOfDay: "Night" } };
  const before = { ...page, id: "sc_02", number: 2, inherits: { location: "harbour", timeOfDay: " night " } };
  const production = {
    meta: { format: "video", kind: "series" } as ProductionBundle["meta"], scenes: [page, before],
    episodes: [{ id: "ep_1", version: 1, order: 1, title: "Arrival", scenes: [before.id, page.id] }],
  };

  it("compares headings in episode order and reads the shot actually opening the Cut", () => {
    assert.equal(openingFinding(production, page, "sh_2"), null);
    const jump = { ...page, inherits: { ...page.inherits, timeOfDay: "Day" } };
    assert.equal(openingFinding(production, jump), null, "the screenplay opens wide");
    const finding = openingFinding(production, jump, "sh_2");
    assert.equal(finding?.about, "sh_2");
    assert.match(finding!.message, /Shot 2.*medium close-up.*wider view.*time of day/);
    const move = { ...page, inherits: { ...page.inherits, location: "garden" } };
    assert.match(openingFinding(production, move, "sh_2")!.message, /establish the place\./);
    assert.match(openingFinding(production, before, "sh_2")!.message, /place and time/);
  });

  it("skips ambiguous or missing context, unknown framing and unresolved shots", () => {
    assert.equal(openingFinding({ ...production, episodes: [...production.episodes, ...production.episodes] }, before, "sh_2"), null);
    assert.equal(openingFinding(production, { ...before, inherits: {} }, "sh_2"), null);
    assert.equal(openingFinding(production, { ...before, defaults: { size: "Custom" } }, "sh_2"), null);
    assert.equal(openingFinding(production, before, "sh_missing"), null);
    const film = { ...production, episodes: [] };
    assert.match(openingFinding(film, page, "sh_2")!.message, /place and time/);
    assert.equal(openingFinding(film, before, "sh_2"), null, "standalone films use scene order");
    assert.equal(openingFinding({ ...film, meta: { ...film.meta, kind: "stills" } }, page, "sh_2"), null);
  });
});

describe("what a scene can say about itself before an agent reads it", () => {
  it("a scene with no shots says that and nothing else", () => {
    const found = sceneFindings(scene([]));
    assert.equal(found.length, 1);
    assert.equal(found[0]!.kind, "no-shots");
    assert.match(found[0]!.message, /no shots yet/);
  });

  it("names a shot with nothing written, and leaves a written one alone", () => {
    const found = sceneFindings(
      scene([shot({ id: "sh_1", number: 1, description: "  " }), shot({ id: "sh_2", number: 2 })]),
    );
    assert.deepEqual(
      found.map((f) => f.kind),
      ["empty-shot"],
    );
    assert.equal(found[0]!.about, "sh_1");
    assert.match(found[0]!.message, /^Shot 1 has nothing written\.$/);
  });

  it("a prompt written by hand is something written, even with no script", () => {
    const found = sceneFindings(
      scene([
        shot({
          id: "sh_1",
          number: 1,
          description: "",
          promptOverride: { text: "Wide, the door.", sheetVersions: {} },
        }),
      ]),
    );
    assert.deepEqual(found, [], "there is something to generate from");
  });

  it("says which shot moved after it was read, from the digests the caller computed", () => {
    const found = sceneFindings(
      scene([shot({ id: "sh_1", number: 1 }), shot({ id: "sh_2", number: 2 })]),
      ["sh_2"],
    );
    assert.deepEqual(
      found.map((f) => [f.kind, f.about]),
      [["stale-coverage", "sh_2"]],
    );
  });

  it("flags neighbours framed identically, and only neighbours", () => {
    const wide = { framing: { size: "wide" } };
    const found = sceneFindings(
      scene([
        shot({ id: "sh_1", number: 1, ...wide }),
        shot({ id: "sh_2", number: 2, framing: { size: "close-up" } }),
        shot({ id: "sh_3", number: 3, ...wide }),
      ] as Shot[]),
    );
    // A scene may legitimately return to a wide; two in a row is the case worth saying.
    assert.deepEqual(found, [], "1 and 3 are both wide, and that is allowed");

    const adjacent = sceneFindings(
      scene([shot({ id: "sh_1", number: 1, ...wide }), shot({ id: "sh_2", number: 2, ...wide })] as Shot[]),
    );
    assert.deepEqual(
      adjacent.map((f) => f.kind),
      ["repeated-framing"],
    );
    assert.match(adjacent[0]!.message, /Shot 1 and Shot 2 are both wide\./);
  });

  it("reads the scene's own framing default, so an unset shot is not silently different", () => {
    const found = sceneFindings(
      scene(
        [shot({ id: "sh_1", number: 1 }), shot({ id: "sh_2", number: 2 })],
        { size: "medium" } as Scene["defaults"],
      ),
    );
    assert.deepEqual(
      found.map((f) => f.kind),
      ["repeated-framing"],
      "both inherit medium, so both are medium",
    );
  });

  it("says nothing about a scene that is simply finished", () => {
    assert.deepEqual(
      sceneFindings(
        scene([
          shot({ id: "sh_1", number: 1, framing: { size: "wide" } }),
          shot({ id: "sh_2", number: 2, framing: { size: "close-up" } }),
        ] as Shot[]),
      ),
      [],
    );
  });
});
