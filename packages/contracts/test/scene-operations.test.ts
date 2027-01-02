import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteShot,
  duplicateShot,
  editScene,
  editShot,
  hasOwnFrame,
  insertShot,
  linearizeSceneFlow,
  migrateLegacyScene,
  moveShot,
  moveBoardBoundary,
  setBoardTarget,
  nextShotIdIn,
  orderedShots,
  SceneOperationRefused,
  SceneCommandSchema,
  ModelWorldChatActionSchema,
  newId,
  setBoardOverride,
  setBoardPrompt,
  clearBoardPrompt,
  sceneCommandCandidate,
  animaticScriptChanges,
  scoreCoverage,
  sha256Hex,
  stageFrameKey,
  type GraphScene,
  type Scene,
  type SceneRecord,
  type WorldBundle,
} from "../src/index.js";

/**
 * The pure half of the semantic commands (SPEC-029 R-36, R-61): one named change, a complete
 * validated record, and identity that survives it.
 */

const shot = (id: string, number: number, over: Record<string, unknown> = {}) => ({
  id,
  number,
  title: `Shot ${number}`,
  description: `Beat ${number}.`,
  durationSec: 4,
  ...over,
});

it("insert-shot commands cannot supply renderer-owned Stage output pins", () => {
  const command = { kind: "insert-shot", at: { after: "sh_12" }, shot: {
    title: "New shot", description: "A new beat.", durationSec: 4,
  } };
  const action = { kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_04",
    command, checkReceiptIds: [newId("check")] };
  assert.ok(SceneCommandSchema.safeParse(command).success);
  assert.ok(ModelWorldChatActionSchema.safeParse(action).success);
  const withPin = { ...command, shot: { ...command.shot, staging: {
    version: 1, keys: [], playblast: { artifactId: newId("ar"), version: 1 },
  } } };
  assert.equal(SceneCommandSchema.safeParse(withPin).success, false);
  assert.equal(ModelWorldChatActionSchema.safeParse({ ...action, command: withPin }).success, false);
});

const legacy = (ids: string[]): Scene =>
  ({
    id: "sc_01",
    slug: "the-verse",
    number: 1,
    title: "The verse",
    status: "draft",
    version: 3,
    shots: ids.map((id, index) => shot(id, index + 1)),
  }) as unknown as Scene;

const graph = (ids: string[]): GraphScene => migrateLegacyScene(legacy(ids));

it("appends distinct lines before the first shot and never displaces shot dialogue (#3818)", () => {
  const production = { meta: { id: "pilot", medium: "video", kind: "series" }, performances: [] };
  const world = { productions: [production], sheets: [{ id: "ife", type: "character" },
    { id: "ade", type: "character", retired: true }] } as unknown as WorldBundle;
  const add = { kind: "append-script-block" as const, text: "Wait.", speaker: "ife" };
  assert.deepEqual(SceneCommandSchema.parse(add), add);
  for (const extra of [{ shotId: "sh_12" }, { blockId: "blk_other" }, { text: " " }, { text: " Wait." }, { text: "x".repeat(16_001) }]) {
    assert.equal(SceneCommandSchema.safeParse({ ...add, ...extra }).success, false);
  }
  const empty = graph([]);
  const first = sceneCommandCandidate(world, "pilot", empty, add);
  assert.deepEqual(first, sceneCommandCandidate(world, "pilot", empty, add));
  const again = sceneCommandCandidate(world, "pilot", first, add);
  const [a, b] = again.script!.blocks;
  assert.ok(a && b && a.id !== b.id);
  assert.deepEqual({ ...a, id: b.id }, b);
  assert.deepEqual(orderedShots(again), []);
  assert.equal(empty.script, undefined);
  for (const speaker of ["ade", "missing"]) {
    assert.throws(() => sceneCommandCandidate(world, "pilot", empty, { ...add, speaker }), SceneOperationRefused);
  }
  const board = graph(["sh_12"]);
  const shot = orderedShots(board)[0]!;
  shot.audio = { kind: "vo", line: "Keep this.", speaker: "ife" };
  assert.throws(() => sceneCommandCandidate(world, "pilot", board, add), SceneOperationRefused);
  delete shot.audio;
  shot.covers = [{ blockId: a.id, textDigest: `sha256:${sha256Hex(a.text)}` }];
  assert.throws(() => sceneCommandCandidate(world, "pilot", board, add), SceneOperationRefused);
  again.script!.blocks.push({ ...b });
  assert.throws(() => sceneCommandCandidate(world, "pilot", again, add), SceneOperationRefused);
  production.meta.kind = "visual-novel";
  assert.throws(() => sceneCommandCandidate(world, "pilot", empty, add), SceneOperationRefused);
});

it("edits only the unlinked screenplay block, even when another speaker says the same words (#3818)", () => {
  const scene = graph(["sh_12"]);
  const first = { id: "blk_ask", kind: "dialogue" as const, speaker: "ade", text: "Wait." };
  const reply = { ...first, id: "blk_reply", speaker: "ife" };
  scene.script = { blocks: [first, reply] };
  orderedShots(scene)[0]!.covers = [{ blockId: first.id, textDigest: `sha256:${sha256Hex(first.text)}` }];
  const production = { meta: { id: "pilot", medium: "video", kind: "film" } };
  const world = { productions: [production], sheets: [{ id: "ife", type: "character" },
    { id: "ade", type: "character", retired: true }] } as unknown as WorldBundle;
  const edit = { kind: "edit-unlinked-block" as const, blockId: reply.id, speaker: "ife", text: "Wait here." };
  assert.deepEqual(SceneCommandSchema.parse(edit), edit);
  for (const extra of [{ shotId: "sh_12" }, { text: " " }, { text: "x".repeat(16_001) }, { text: " Wait." }]) {
    assert.equal(SceneCommandSchema.safeParse({ ...edit, ...extra }).success, false);
  }
  const saved = sceneCommandCandidate(world, "pilot", scene, edit);
  assert.deepEqual(saved.script!.blocks, [first, { ...reply, text: "Wait here." }]);
  assert.deepEqual(orderedShots(saved), orderedShots(scene));
  for (const change of [{ blockId: first.id }, { blockId: "blk_gone" }, { speaker: "ade" }, { speaker: "unknown" }]) {
    assert.throws(() => sceneCommandCandidate(world, "pilot", scene, { ...edit, ...change }), SceneOperationRefused);
  }
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene,
    { kind: edit.kind, blockId: edit.blockId, text: edit.text }), SceneOperationRefused);
  production.meta.kind = "visual-novel";
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene, edit), SceneOperationRefused);
  production.meta.kind = "film";
  scene.script.blocks.push({ ...reply });
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene, edit), SceneOperationRefused);
});

it("joins adjacent lines by ID without assigning either shot or recording to new words (#3818)", () => {
  const scene = graph(["sh_12", "sh_13"]);
  const first = { id: "blk_ask", kind: "dialogue" as const, speaker: "ade", text: "Wait." };
  const second = { ...first, id: "blk_again" };
  const reply = { ...first, id: "blk_reply", speaker: "ife" };
  scene.script = { blocks: [first, second, reply] };
  const shots = orderedShots(scene);
  const link = { blockId: first.id, textDigest: `sha256:${sha256Hex(first.text)}` };
  shots[0]!.covers = [link];
  shots[1]!.covers = [link, { ...link, blockId: reply.id }];
  const world = { productions: [{ meta: { id: "pilot", medium: "video", kind: "film" }, performances: [
    { target: { sceneId: scene.id, blockId: first.id } }, { target: { sceneId: "sc_elsewhere", blockId: second.id } },
  ] }] } as unknown as WorldBundle;
  const join = { kind: "join-script-blocks" as const, blockId: first.id, nextBlockId: second.id };
  assert.deepEqual(SceneCommandSchema.parse(join), join);
  assert.ok(!SceneCommandSchema.safeParse({ ...join, text: "Say something else" }).success);
  assert.ok(ModelWorldChatActionSchema.safeParse({ kind: "production-scene-command", productionId: "pilot",
    sceneId: scene.id, command: join, checkReceiptIds: [newId("check")] }).success);
  const original = structuredClone(scene);
  const apply = () => sceneCommandCandidate(world, "pilot", scene, join);
  const next = apply();
  assert.deepEqual(scene, original);
  assert.deepEqual(next, { ...original, script: { blocks: [{ ...first, text: "Wait. Wait." }, reply] } });
  assert.deepEqual([...scoreCoverage(next)].map(([key, links]) => [key, links.map(link => link.status)]), [
    [first.id, ["changed", "changed"]], [reply.id, ["fresh"]],
  ]);
  assert.throws(() => sceneCommandCandidate(world, "pilot", next, join), SceneOperationRefused);
  for (const change of [{ speaker: "ife" }, { kind: "action" as const }, { id: "blk_added-echo" }, { text: "  " }]) {
    const other = { ...second, ...change };
    scene.script.blocks = [first, other, reply];
    assert.throws(() => sceneCommandCandidate(world, "pilot", scene, { ...join, nextBlockId: other.id }), SceneOperationRefused);
  }
  scene.script.blocks = [first, reply, second];
  assert.throws(apply, SceneOperationRefused);
  scene.script.blocks = [first, second, { ...reply, id: second.id }];
  assert.throws(apply, SceneOperationRefused);
  scene.script.blocks = [first, { ...second, text: "w".repeat(16_000) }];
  assert.throws(apply, SceneOperationRefused);
  scene.script.blocks = [first, second, reply];
  scene.score = { lines: { [first.id]: { playing: "Quietly" } } };
  assert.deepEqual(apply().score, scene.score);
  scene.score = { lines: { [second.id]: { pauseSec: 1 } } };
  assert.throws(apply, SceneOperationRefused);
  scene.score = { beats: [{ id: "bt_reply", from: second.id }] };
  assert.throws(apply, SceneOperationRefused);
  scene.score = { spots: [{ id: "sp_door", takeId: "tk_door", atSec: 1, lane: "effect", followWord: second.id, by: "person" }] };
  assert.throws(apply, SceneOperationRefused);
  scene.score = { spots: [{ id: "sp_line", takeId: "tk_next", atSec: 1, lane: "line", blockId: second.id, by: "arke" }] };
  assert.throws(apply, SceneOperationRefused);
  scene.score = { sound: { cues: [{ blockId: second.id, text: "Door closes" }] } };
  assert.throws(apply, SceneOperationRefused);
  scene.score = { setUps: [{ letter: "A", camera: "Wide", lines: [second.id] }] };
  assert.throws(apply, SceneOperationRefused);
  delete scene.score;
  shots[1]!.covers.push({ ...link, blockId: second.id });
  assert.throws(apply, SceneOperationRefused);
  shots[1]!.covers.pop();
  world.productions[0]!.performances[1]!.target.sceneId = scene.id;
  assert.throws(apply, SceneOperationRefused);
});

it("splits only the named line, keeping both old citations for review and the next reading current (#3818)", () => {
  const scene = graph(["sh_12", "sh_13"]);
  const first = { id: "blk_added-ask", kind: "dialogue" as const, speaker: "ade", text: "Wait.  Look at @ife." };
  const reply = { ...first, id: "blk_reply", speaker: "ife" };
  scene.script = { blocks: [first, reply] };
  const link = { blockId: first.id, textDigest: `sha256:${sha256Hex(first.text)}` };
  const shots = orderedShots(scene);
  shots[0]!.covers = [link];
  shots[1]!.covers = [link, { ...link, blockId: reply.id }];
  const world = { productions: [{ meta: { id: "pilot", medium: "video", kind: "series" } }] } as WorldBundle;
  const original = structuredClone(scene);
  const split = { kind: "split-script-block" as const, blockId: first.id, firstLine: "Wait." };
  assert.deepEqual(SceneCommandSchema.parse(split), split);
  assert.ok(ModelWorldChatActionSchema.safeParse({ kind: "production-scene-command", productionId: "pilot",
    sceneId: scene.id, command: split, checkReceiptIds: [newId("check")] }).success);
  assert.ok(!SceneCommandSchema.safeParse({ ...split, secondLine: "Replace the rest" }).success);
  const next = sceneCommandCandidate(world, "pilot", scene, split);
  const id = next.script!.blocks[1]!.id;
  assert.match(id, /^blk_added-split-/);
  assert.deepEqual(scene, original);
  assert.deepEqual(next, { ...original, script: { blocks: [
    { ...first, text: "Wait." }, { ...first, id, text: "Look at @ife." }, reply,
  ] } });
  assert.deepEqual(sceneCommandCandidate(world, "pilot", original, split), next);
  assert.deepEqual([...scoreCoverage(next)].map(([key, links]) => [key, links.map(link => link.status)]), [
    [first.id, ["changed", "changed"]], [id, []], [reply.id, ["fresh"]],
  ]);
  const approval = { productionId: "pilot", snapshot: JSON.stringify({ sceneId: scene.id, productionId: "pilot", script: original.script }) };
  assert.deepEqual(animaticScriptChanges(approval, next)?.map(change => change.reasons), [["Words"], ["Added"]]);
  for (const firstLine of ["", "Wait", "Wait. ", "Wait.  Look at @if", "Different.", first.text]) {
    assert.throws(() => sceneCommandCandidate(world, "pilot", scene, { ...split, firstLine }), SceneOperationRefused);
  }
  shots[0]!.covers.push({ ...link, blockId: id });
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene, split), SceneOperationRefused);
  original.script!.blocks.push({ ...first });
  assert.throws(() => sceneCommandCandidate(world, "pilot", original, split), SceneOperationRefused);
});

it("moves the second identical line ahead of the first without relinking either reading (#3818)", () => {
  const scene = graph(["sh_12", "sh_13"]);
  const first = { id: "blk_question", kind: "dialogue" as const, speaker: "ade", text: "You knew." };
  const reply = { ...first, id: "blk_reply", speaker: "ife" };
  const action = { id: "blk_hold", kind: "action" as const, text: "She waits." };
  scene.script = { blocks: [first, action, reply] };
  const shots = orderedShots(scene);
  const link = { blockId: first.id, textDigest: `sha256:${sha256Hex(first.text)}` };
  shots[0]!.covers = [link, { ...link, blockId: reply.id }];
  shots[1]!.covers = [link, { ...link, blockId: action.id }];
  const world = { productions: [{ meta: { id: "pilot", medium: "video", kind: "series" } }] } as WorldBundle;
  const original = structuredClone(scene);
  const move = { kind: "move-script-block" as const, blockId: reply.id, before: first.id };
  assert.deepEqual(SceneCommandSchema.parse(move), move);
  const actionCard = { kind: "production-scene-command", productionId: "pilot", sceneId: scene.id,
    command: move, checkReceiptIds: [newId("check")] };
  assert.ok(ModelWorldChatActionSchema.safeParse(actionCard).success);
  assert.ok(!SceneCommandSchema.safeParse({ ...move, text: "Changed" }).success);
  const next = sceneCommandCandidate(world, "pilot", scene, move);
  assert.deepEqual(scene, original);
  assert.deepEqual(next, { ...original, script: { blocks: [reply, first, action] } });
  assert.deepEqual([...scoreCoverage(next)].map(([id, links]) => [id, links.map(link => link.status)]), [
    [reply.id, ["fresh"]], [first.id, ["fresh", "fresh"]], [action.id, ["changed"]],
  ]);
  const approval = { productionId: "pilot", snapshot: JSON.stringify({ sceneId: scene.id, productionId: "pilot", script: original.script }) };
  assert.deepEqual(animaticScriptChanges(approval, next)?.map(change => change.reasons), [["Order"], ["Order"], ["Order"]]);
  const restored = sceneCommandCandidate(world, "pilot", next, { ...move, before: null });
  assert.deepEqual(restored, original);
  assert.deepEqual(animaticScriptChanges(approval, restored), []);
  for (const before of [null, reply.id, "blk_absent"]) {
    assert.throws(() => sceneCommandCandidate(world, "pilot", scene, { ...move, before }), SceneOperationRefused);
  }
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene, { ...move, blockId: "blk_absent" }), SceneOperationRefused);
  const other = { productions: [{ meta: { id: "pilot", medium: "video", kind: "music-video" } }] } as WorldBundle;
  assert.throws(() => sceneCommandCandidate(other, "pilot", scene, move), SceneOperationRefused);
  scene.script.blocks.push({ ...first });
  assert.throws(() => sceneCommandCandidate(world, "pilot", scene, move), SceneOperationRefused);
});

const nodeIdOf = (record: SceneRecord, shotId: string): string => {
  const sequence = linearizeSceneFlow(record);
  assert.ok(sequence.kind === "linear");
  return sequence.shots.find((pair) => pair.shot.id === shotId)!.nodeId;
};

/** A scene whose node ids are not the ones the projection would mint. */
function authored(ids: string[], authoredId = "sfn_authored-by-hand"): GraphScene {
  const base = graph(ids);
  const first = base.flow.nodes.find((node) => node.kind === "shot")!;
  return {
    ...base,
    flow: {
      ...base.flow,
      nodes: base.flow.nodes.map((node) => (node.id === first.id ? { ...node, id: authoredId } : node)),
      edges: base.flow.edges.map((edge) => ({
        ...edge,
        from: edge.from.nodeId === first.id ? { ...edge.from, nodeId: authoredId } : edge.from,
        to: edge.to.nodeId === first.id ? { ...edge.to, nodeId: authoredId } : edge.to,
      })),
    },
  };
}

describe("every operation keeps the node ids the scene already had", () => {
  const AUTHORED = "sfn_authored-by-hand";

  it("a payload edit does not re-mint identity", () => {
    const before = authored(["sh_1", "sh_2", "sh_3"]);
    const after = editShot(before, { shotId: "sh_1", change: { intent: "Held." } });
    assert.equal(nodeIdOf(after, "sh_1"), AUTHORED, "the shot never moved; nor should its identity");
    assert.equal(orderedShots(after)[0]?.intent, "Held.");
  });

  it("an insert beside it leaves it alone, and its edges still reach it", () => {
    const before = authored(["sh_1", "sh_2"]);
    const after = insertShot(before, {
      shot: { ...shot("sh_9", 0), number: undefined } as never,
      at: { after: "sh_1" },
    });
    assert.equal(nodeIdOf(after, "sh_1"), AUTHORED);
    assert.ok(
      after.flow.edges.some((edge) => edge.from.nodeId === AUTHORED),
      "the new shot is wired to the authored node, not to a re-minted twin",
    );
  });

  it("a move keeps it, and a group naming it still resolves", () => {
    const beat = { id: "sbg_the-rail", title: "At the rail", shotNodeIds: [AUTHORED] };
    const before: GraphScene = (() => {
      const base = authored(["sh_1", "sh_2", "sh_3"]);
      return { ...base, flow: { ...base.flow, storyboardGroups: [beat] } };
    })();
    const after = moveShot(before, { shotId: "sh_3", to: { atStart: true } });
    assert.equal(nodeIdOf(after, "sh_1"), AUTHORED);
    assert.deepEqual(after.flow.storyboardGroups, [beat], "which is what the re-mint used to break");
  });
});

describe("an edge id survives as long as its connection does", () => {
  it("a payload edit re-mints no edge at all", () => {
    const before = graph(["sh_1", "sh_2", "sh_3"]);
    const after = editShot(before, { shotId: "sh_2", change: { intent: "Held." } });
    assert.deepEqual(
      after.flow.edges.map((edge) => edge.id).sort(),
      before.flow.edges.map((edge) => edge.id).sort(),
      "nothing about what follows what changed, so no id should have",
    );
  });

  it("keeps authored edge ids whose endpoints still join, and mints only the new connections", () => {
    const base = graph(["sh_1", "sh_2"]);
    const authoredEdge = "sfe_authored-by-hand";
    const target = base.flow.edges.find(
      (edge) => edge.from.nodeId === "sfn_sh-1" && edge.to.nodeId === "sfn_sh-2",
    )!;
    const before: GraphScene = {
      ...base,
      flow: {
        ...base.flow,
        edges: base.flow.edges.map((edge) => (edge.id === target.id ? { ...edge, id: authoredEdge } : edge)),
      },
    };

    // An insert at the END touches nothing about sh_1 → sh_2.
    const after = insertShot(before, {
      shot: { ...shot("sh_9", 0), number: undefined } as never,
      at: { after: "sh_2" },
    });
    assert.ok(
      after.flow.edges.some((edge) => edge.id === authoredEdge),
      "the untouched connection kept the id somebody gave it",
    );
    assert.ok(
      after.flow.edges.some((edge) => edge.from.nodeId === "sfn_sh-2" && edge.to.nodeId === "sfn_sh-9"),
      "and the connection that is genuinely new was minted",
    );
  });
});

describe("a scene prose edit preserves the graph exactly", () => {
  it("keeps custom terminal, shot-node, and edge identities", () => {
    const base = graph(["sh_1", "sh_2"]);
    const nodeIds = new Map(
      base.flow.nodes.map((node, index) => [node.id, `sfn_custom-${node.kind}-${index + 1}`]),
    );
    const before: GraphScene = {
      ...base,
      flow: {
        ...base.flow,
        entryNodeId: nodeIds.get(base.flow.entryNodeId)!,
        exitNodeId: nodeIds.get(base.flow.exitNodeId)!,
        nodes: base.flow.nodes.map((node) => ({ ...node, id: nodeIds.get(node.id)! })),
        edges: base.flow.edges.map((edge, index) => ({
          ...edge,
          id: `sfe_custom-${index + 1}`,
          from: { ...edge.from, nodeId: nodeIds.get(edge.from.nodeId)! },
          to: { ...edge.to, nodeId: nodeIds.get(edge.to.nodeId)! },
        })),
      },
    };

    const after = editScene(before, { synopsis: "The light changes." });
    assert.equal(after.synopsis, "The light changes.");
    assert.deepEqual(after.flow, before.flow);
  });
});

describe("a duplicate is the whole authored beat", () => {
  it("keeps script coverage, which is authorship and not output", () => {
    /*
     * `covers` is block ids and their digests (SPEC-023 R-13), not footage — dropping it made a
     * duplicated scripted beat read as covering nothing, and silenced the changed/uncovered
     * diagnostics the original still gets. What actually leaves the output behind is the fresh
     * id: takes and selections key by shot id.
     */
    const base = graph(["sh_1"]);
    const covers = [{ blockId: "b_1", textDigest: `sha256:${"a".repeat(64)}` }];
    const before: SceneRecord = {
      ...base,
      flow: {
        ...base.flow,
        nodes: base.flow.nodes.map((node) =>
          node.kind === "shot" ? { ...node, shot: { ...node.shot, covers } } : node,
        ),
      },
    };
    const after = duplicateShot(before, { shotId: "sh_1", newShotId: "sh_2" });
    const copy = orderedShots(after).find((s) => s.id === "sh_2")!;
    assert.deepEqual(copy.covers, covers);
  });
});

describe("a deleted shot takes its board hints with it, and not its neighbours' text", () => {
  it("drops a consolidated prompt entirely rather than retargeting it at the survivors", () => {
    /*
     * A prompt is keyed by the exact set it was written for. Removing one member turns "A and B
     * together" into the text for B alone, which is then silently applied to a one-shot board —
     * words nobody wrote about that shot.
     */
    const base = graph(["sh_1", "sh_2", "sh_3"]);
    const before: SceneRecord = {
      ...base,
      boards: {
        splits: ["sh_2"],
        merges: [],
        prompts: [
          { members: ["sh_1", "sh_2"], text: "Both of them, in one light." },
          { members: ["sh_3"], text: "The last one alone." },
        ],
      },
    };
    const after = deleteShot(before, { shotId: "sh_2" });
    assert.deepEqual(after.boards?.splits, [], "the split before a shot that is gone is gone too");
    assert.deepEqual(
      after.boards?.prompts,
      [{ members: ["sh_3"], text: "The last one alone." }],
      "the combined prompt went whole; the untouched one stands",
    );
  });

  it("leaves nothing behind at all when the last hint goes", () => {
    const base = graph(["sh_1", "sh_2"]);
    const before: SceneRecord = { ...base, boards: { splits: ["sh_2"], merges: [] } };
    assert.equal(deleteShot(before, { shotId: "sh_2" }).boards, undefined);
  });
});

describe("the operations refuse rather than guess", () => {
  it("names a shot that is not in the scene", () => {
    assert.throws(() => moveShot(graph(["sh_1"]), { shotId: "sh_9", to: { atStart: true } }), SceneOperationRefused);
  });

  it("refuses a shot moving relative to itself", () => {
    assert.throws(
      () => moveShot(graph(["sh_1", "sh_2"]), { shotId: "sh_1", to: { after: "sh_1" } }),
      /relative to itself/,
    );
  });

  it("refuses to edit a shot's identity", () => {
    assert.throws(
      () => editShot(graph(["sh_1"]), { shotId: "sh_1", change: { id: "sh_2" } as never }),
      /identity/,
    );
  });

  it("refuses a break before the first shot", () => {
    assert.throws(
      () => setBoardOverride(graph(["sh_1", "sh_2"]), { shotId: "sh_1", override: "split" }),
      /divide nothing/,
    );
  });
});

describe("ids are minted past everything already taken", () => {
  it("reads the highest number, whatever order it is given in", () => {
    assert.equal(nextShotIdIn(["sh_3", "sh_11", "sh_7"]), "sh_12");
    assert.equal(nextShotIdIn([]), "sh_1");
    assert.equal(nextShotIdIn(["sh_04"]), "sh_5", "a padded id is the same number");
  });

  it("counts past the float range, where rounding would hand back an id already taken", () => {
    // 2^53 is where Number stops being able to tell consecutive integers apart, and the
    // collision check only sees the scene being edited — so a rounded answer commits cleanly.
    assert.equal(nextShotIdIn(["sh_9007199254740992"]), "sh_9007199254740993");
    assert.equal(nextShotIdIn(["sh_1000000000000000000000"]), "sh_1000000000000000000001");
  });

  it("ignores anything that is not a plain sh_<n>", () => {
    assert.equal(nextShotIdIn(["sh_2", "sh_x", "shot_9"]), "sh_3");
  });
});

describe("board boundary and prompt edits are whole named operations", () => {
  it("moves a seam by suppressing the old boundary and setting the new one", () => {
    const before: SceneRecord = {
      ...graph(["sh_1", "sh_2", "sh_3", "sh_4"]),
      boards: { splits: ["sh_2"], merges: [] },
    };
    const after = moveBoardBoundary(before, { fromShotId: "sh_2", toShotId: "sh_3" });
    assert.deepEqual(after.boards, { splits: ["sh_3"], merges: ["sh_2"] });
    assert.throws(
      () => moveBoardBoundary(before, { fromShotId: "sh_2", toShotId: "sh_1" }),
      /divide nothing/,
    );
  });

  it("sets and clears the board target, keeping the hand seams and dropping an empty block", () => {
    const before: SceneRecord = { ...graph(["sh_1", "sh_2", "sh_3"]), boards: { splits: ["sh_3"], merges: [] } };
    const aimed = setBoardTarget(before, { targetSec: 10 });
    assert.deepEqual(aimed.boards, { splits: ["sh_3"], merges: [], targetSec: 10 });
    assert.throws(() => setBoardTarget(aimed, { targetSec: 10 }), /already 10s/);
    assert.deepEqual(setBoardTarget(aimed, { targetSec: null }).boards, { splits: ["sh_3"], merges: [] });
    const alone = setBoardTarget(graph(["sh_1", "sh_2"]), { targetSec: 8 });
    assert.equal(setBoardTarget(alone, { targetSec: null }).boards, undefined, "nothing left to say is no block at all");
    assert.throws(() => setBoardTarget(graph(["sh_1"]), { targetSec: null }), /no board target/);
  });

  it("keys prompts to one contiguous ordered membership and clears that exact prompt", () => {
    const before = graph(["sh_1", "sh_2", "sh_3"]);
    const written = setBoardPrompt(before, {
      members: ["sh_1", "sh_2"],
      text: "  One light across both.  ",
    });
    assert.deepEqual(written.boards?.prompts, [
      { members: ["sh_1", "sh_2"], text: "One light across both." },
    ]);
    assert.throws(
      () => setBoardPrompt(before, { members: ["sh_1", "sh_3"], text: "A skipped beat." }),
      /contiguous/,
    );
    assert.equal(clearBoardPrompt(written, { members: ["sh_1", "sh_2"] }).boards, undefined);
  });
});

describe("frame readiness names only a current dispatchable image", () => {
  it("rejects a superseded frame artifact", () => {
    const artifacts = [
      { id: "ar_old", kind: "image" },
      { id: "ar_new", kind: "image", supersedes: "ar_old" },
    ];
    assert.equal(hasOwnFrame({ startFrameArtifactId: "ar_old", trimInSec: 0 }, artifacts), false);
    assert.equal(hasOwnFrame({ startFrameArtifactId: "ar_new", trimInSec: 0 }, artifacts), true);
  });
});

describe("a legacy group loses its deleted member rather than blocking forever", () => {
  it("drops the member and keeps the beat that still covers something", () => {
    /*
     * SPEC-035 superseded authored groups, so nothing writes or edits one — refusing the delete
     * and saying "take it out of the group first" pointed at an operation that does not exist,
     * which made a grouped shot in an old scene permanently undeletable.
     */
    const base = graph(["sh_1", "sh_2", "sh_3"]);
    const beat = { id: "sbg_the-rail", title: "At the rail", shotNodeIds: ["sfn_sh-1", "sfn_sh-2"] };
    const before: GraphScene = { ...base, flow: { ...base.flow, storyboardGroups: [beat] } };
    const after = deleteShot(before, { shotId: "sh_2" });
    assert.deepEqual(after.flow.storyboardGroups, [{ ...beat, shotNodeIds: ["sfn_sh-1"] }]);
  });

  it("dissolves a group the deletion empties", () => {
    const base = graph(["sh_1", "sh_2"]);
    const beat = { id: "sbg_alone", title: "Alone", shotNodeIds: ["sfn_sh-2"] };
    const before: GraphScene = { ...base, flow: { ...base.flow, storyboardGroups: [beat] } };
    assert.deepEqual(deleteShot(before, { shotId: "sh_2" }).flow.storyboardGroups, []);
  });

  it("finds the member by the node id the scene actually gave it", () => {
    const AUTHORED = "sfn_authored-by-hand";
    const base = authored(["sh_1", "sh_2"]);
    const beat = { id: "sbg_the-rail", title: "At the rail", shotNodeIds: [AUTHORED] };
    const before: GraphScene = { ...base, flow: { ...base.flow, storyboardGroups: [beat] } };
    assert.deepEqual(deleteShot(before, { shotId: "sh_1" }).flow.storyboardGroups, []);
  });
});

describe("edit-scene carries the title (SPEC-036 R-2, amended)", () => {
  it("sets the title and says nothing about the synopsis", () => {
    const before: GraphScene = { ...graph(["sh_1"]), synopsis: "The light changes." };
    const after = editScene(before, { title: "The verse answers" });
    assert.equal(after.title, "The verse answers");
    assert.equal(after.synopsis, "The light changes.", "an absent key means leave it, not clear it");
    assert.deepEqual(after.flow, before.flow);
  });

  it("clears the synopsis only when the key is present as undefined", () => {
    const before: GraphScene = { ...graph(["sh_1"]), synopsis: "The light changes." };
    assert.equal(editScene(before, { synopsis: undefined }).synopsis, undefined);
    assert.equal(editScene(before, {}).synopsis, "The light changes.");
  });
});

describe("edit-scene carries the inherited context and the cast (SPEC-044 R-7, R-9, R-19)", () => {
  it("merges inherits per field: a value sets, null clears, an emptied context is dropped whole", () => {
    const before: GraphScene = { ...graph(["sh_1"]), inherits: { location: "harbour", timeOfDay: "night" } };
    const moved = editScene(before, { inherits: { location: "counting-room" } });
    assert.deepEqual(moved.inherits, { location: "counting-room", timeOfDay: "night" });
    const cleared = editScene(moved, { inherits: { location: null, timeOfDay: null } });
    assert.equal("inherits" in cleared, false);
    assert.equal(editScene(before, {}).inherits?.location, "harbour");
  });

  it("merges the cast per member: a member replaces its entry whole, null removes it, an emptied cast is dropped", () => {
    const added = editScene(graph(["sh_1"]), { cast: { odile: { added: "2026-09-09T12:00:00.000Z" } } });
    assert.deepEqual(added.cast, { odile: { added: "2026-09-09T12:00:00.000Z" } });
    const voiced = editScene(added, { cast: { odile: { ...added.cast!.odile, voice: { kind: "sample" } } } });
    assert.deepEqual(voiced.cast?.odile, { added: "2026-09-09T12:00:00.000Z", voice: { kind: "sample" } });
    const removed = editScene(voiced, { cast: { odile: null } });
    assert.equal("cast" in removed, false);
  });

  it("the command schema takes both, and a read is named by its id and full hash", () => {
    const hash = `sha256:${"a".repeat(64)}`;
    const command = { kind: "edit-scene", inherits: { location: "counting-room", tone: null },
      cast: { odile: { voice: { kind: "performance", performanceId: "pf_01HZZZZZZZZZZZZZZZZZZZZZZZ", hash } }, maren: null } };
    assert.ok(SceneCommandSchema.safeParse(command).success);
    assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", cast: { odile: { voice: { kind: "performance", performanceId: "nope", hash } } } }).success, false);
    assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", inherits: { location: "counting-room", weather: "rain" } }).success, false);
  });
});

describe("edit-scene carries the camera every shot inherits (issue 3247)", () => {
  it("merges the defaults per field: a value sets, null clears, an emptied camera is dropped whole", () => {
    const before: GraphScene = { ...graph(["sh_1"]), defaults: { lens: "35mm" } };
    const lit = editScene(before, { defaults: { lighting: "Practical lantern", grade: "35mm film, a little underexposed" } });
    assert.deepEqual(lit.defaults, { lens: "35mm", lighting: "Practical lantern", grade: "35mm film, a little underexposed" });
    assert.deepEqual(editScene(lit, { defaults: { lens: null } }).defaults, { lighting: "Practical lantern", grade: "35mm film, a little underexposed" });
    const cleared = editScene(lit, { defaults: { lens: null, lighting: null, grade: null } });
    assert.equal("defaults" in cleared, false, "an emptied camera leaves no key for a shot's 'from scene' to read");
    assert.deepEqual(editScene(before, {}).defaults, { lens: "35mm" }, "an absent patch leaves the camera alone");
    assert.deepEqual(lit.flow, before.flow, "the scene's camera is not a shot edit");
  });

  it("the command schema takes the nine fields, and bounds a line that would drown the shot", () => {
    assert.ok(SceneCommandSchema.safeParse({ kind: "edit-scene", defaults: { lens: "50mm", focus: "Shallow", lighting: "Practical lantern", grade: null } }).success);
    assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", defaults: { mood: "tense" } }).success, false, "not a camera field");
    assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", defaults: { grade: "" } }).success, false, "null clears; an empty line is not a value");
    assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", defaults: { grade: "x".repeat(401) } }).success, false, "issue 942: the look must not outweigh the shot");
  });

  // A camera written in words stands where its lens puts it (issue 1820). The scene's lens is
  // the lens of every shot that has not set its own, so moving it moves those cameras and no others.
  it("solves a staged camera again when the scene's lens moves, for the shots that inherit it", () => {
    const cast = [{ sheetId: "ade", x: 1, z: 0, facing: 0 }];
    const key = stageFrameKey({ version: 1, sets: [], keys: [], cast }, { subject: "ade", size: "medium", angle: "eye", side: "front" }, 0, 4, "16:9", "35mm")!;
    const staging = { version: 1, cast, sets: [], keys: [key] };
    let scene: GraphScene = { ...graph(["sh_1", "sh_2"]), defaults: { lens: "35mm" } };
    scene = editShot(scene, { shotId: "sh_1", change: { staging } });
    scene = editShot(scene, { shotId: "sh_2", change: { staging, framing: { lens: "35mm" } } });
    const moved = sceneCommandCandidate({} as WorldBundle, "saltlight", scene, { kind: "edit-scene", defaults: { lens: "85mm" } });
    const [inherits, own] = orderedShots(moved);
    assert.deepEqual(inherits!.staging!.keys[0]!.frame, key.frame, "the words stay");
    assert.notDeepEqual(inherits!.staging!.keys[0]!.p, key.p, "a longer lens stands further back to hold the same size");
    assert.equal(inherits!.staging!.version, 2, "and the staging says it moved, so a playblast filed from the old one is stale");
    assert.deepEqual(own!.staging, staging, "a shot on its own lens is not the scene's to move");
    const relit = sceneCommandCandidate({} as WorldBundle, "saltlight", scene, { kind: "edit-scene", defaults: { lighting: "Practical lantern" } });
    assert.deepEqual(orderedShots(relit)[0]!.staging, staging, "the light is not the lens: nothing is solved again");
  });
});
