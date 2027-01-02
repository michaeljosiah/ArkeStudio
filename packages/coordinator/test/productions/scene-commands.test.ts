import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { actionLinkChoices, dialogueLinkChoices, linearizeSceneFlow, orderedShots, resolvePerformanceLine, sceneBeats, sceneCommandBatchCandidate, SceneOperationRefused, SceneRecordSchema, scoreCoverage, screenplayEntryShots, type SceneRecord, type ShotStaging } from "@arke-studio/contracts";
import {
  applySceneCommand,
  applySceneCommands,
  sceneCommandFrom,
  SceneCommandRefused,
  SceneVersionMoved,
} from "../../src/productions/scene-commands.js";
import { acceptCharacterLook, attachCharacterLook, readKit } from "../../src/references/kit.js";
import { WorldStore } from "../../src/world/store.js";
import { BOARD_TARGET_SCHEMA_VERSION, VISUAL_NOVEL_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { createProduction } from "../../src/productions/ops.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../src/world/scan.js";
import { SHOT_LOOKS_SCHEMA_VERSION } from "../../src/world/commit.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { sha256 } from "../../src/world/text-files.js";

/**
 * The semantic scene commands (SPEC-029 R-36, R-39, R-61, R-62; T-9, T-10, T-11).
 *
 * What each test is really asking: did exactly one named thing happen, did identity survive it,
 * and — the one that matters most — does a refusal leave the world byte-identical rather than
 * half-edited.
 */

const CLOCK = () => "2026-08-30T09:00:00.000Z";
const PRODUCTION = "saltlight";
const SCENE = "04-the-verse-rises";
const SCENE_ID = "sc_04";

async function open(): Promise<{ dir: string; store: WorldStore }> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  closeOnCleanup(() => store.close());
  return { dir: store.dir, store };
}

async function sceneOnDisk(store: WorldStore, stem = SCENE): Promise<SceneRecord> {
  const raw = await readFile(join(store.dir, "productions", PRODUCTION, "scenes", `${stem}.json`), "utf8");
  return SceneRecordSchema.parse(JSON.parse(raw));
}

/** Every byte of the world that a command could plausibly touch, as one comparable value. */
async function worldPrint(dir: string): Promise<string> {
  const parts: string[] = [];
  const walk = async (at: string, prefix: string): Promise<void> => {
    for (const entry of (await readdir(at, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // `.git`-like bookkeeping moves on its own schedule; the journal records the commits we
      // are asserting about, so both are excluded deliberately rather than by accident.
      if (entry.name === ".journal" || entry.name === ".index" || entry.name === ".history") continue;
      const full = join(at, entry.name);
      if (entry.isDirectory()) {
        await walk(full, `${prefix}${entry.name}/`);
        continue;
      }
      const info = await stat(full);
      parts.push(`${prefix}${entry.name} ${info.size}`);
      if (entry.name.endsWith(".json")) parts.push(await readFile(full, "utf8"));
    }
  };
  await walk(dir, "");
  return parts.join("\n");
}

const shotIds = (record: SceneRecord): string[] => orderedShots(record).map((shot) => shot.id);

describe("manual beat lines (#1384)", () => {
  it("splits and rejoins an action, restoring the cited words and refusing stale repeats (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    const action = { id: "blk_hold", kind: "action", text: "She waits. The tide turns." };
    raw.shots[0].covers = [{ blockId: action.id, textDigest: sha256(action.text) }];
    await writeFile(path, JSON.stringify({ ...raw, script: { blocks: [action] } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    const split = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: raw.version,
      command: sceneCommandFrom({ kind: "split-script-block", blockId: action.id, firstLine: "She waits." }) };
    try {
      await applySceneCommand(store, split);
      const stable = await worldPrint(dir);
      await assert.rejects(applySceneCommand(store, split), SceneVersionMoved);
      await assert.rejects(applySceneCommand(store, { ...split, baseVersion: raw.version + 1 }), SceneOperationRefused);
      assert.equal(await worldPrint(dir), stable);
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const scene = reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === SCENE_ID)!;
    assert.equal(scene.version, raw.version + 1);
    const id = scene.script!.blocks[1]!.id;
    assert.match(id, /^blk_split-/);
    assert.deepEqual(scene.script?.blocks, [{ ...action, text: "She waits." }, { ...action, id, text: "The tide turns." }]);
    assert.deepEqual(orderedShots(scene), raw.shots);
    assert.deepEqual([...scoreCoverage(scene).values()].map(links => links.map(link => link.status)), [["changed"], []]);
    const rejoin = { ...split, baseVersion: scene.version,
      command: sceneCommandFrom({ kind: "join-script-blocks", blockId: action.id, nextBlockId: id }) };
    await applySceneCommand(reopened, rejoin);
    const saved = await worldPrint(dir);
    await assert.rejects(applySceneCommand(reopened, rejoin), SceneVersionMoved);
    await assert.rejects(applySceneCommand(reopened, { ...rejoin, baseVersion: scene.version + 1 }), SceneOperationRefused);
    assert.equal(await worldPrint(dir), saved);
    await reopened.reload();
    const restored = reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === SCENE_ID)!;
    assert.equal(restored.version, raw.version + 2);
    assert.deepEqual(restored.script?.blocks, [action]);
    assert.deepEqual(orderedShots(restored), raw.shots);
    assert.equal(scoreCoverage(restored).get(action.id)?.[0]?.status, "fresh");
  });

  it("reopens a reordered conversation with unchanged coverage and refuses a stale move (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    const question = { id: "blk_ask", kind: "dialogue", speaker: "maren-kest", text: "Did you hear it?" };
    const reply = { ...question, id: "blk_reply", text: "The water." };
    const blocks = [reply, question];
    raw.shots[0].covers = blocks.map(block => ({ blockId: block.id, textDigest: sha256(block.text) }));
    await writeFile(path, JSON.stringify({ ...raw, script: { blocks } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    const move = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: raw.version,
      command: sceneCommandFrom({ kind: "move-script-block", blockId: question.id, before: reply.id }) };
    try {
      await applySceneCommand(store, move);
      const stable = await worldPrint(dir);
      await assert.rejects(applySceneCommand(store, move), SceneVersionMoved);
      await assert.rejects(applySceneCommand(store, { ...move, baseVersion: raw.version + 1 }), SceneOperationRefused);
      assert.equal(await worldPrint(dir), stable);
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const scene = reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === SCENE_ID)!;
    assert.equal(scene.version, raw.version + 1);
    assert.deepEqual(scene.script?.blocks, [question, reply]);
    assert.deepEqual(orderedShots(scene), raw.shots);
    assert.deepEqual([...scoreCoverage(scene).values()].map(links => links[0]!.status), ["fresh", "fresh"]);
  });

  it("keeps a shot's own dialogue and voiceover when linking an action (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    const action = { id: "blk_lamp", kind: "action", text: "The lamp comes on." };
    await writeFile(path, JSON.stringify({ ...raw, script: { blocks: [action] } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: raw.version };
    const readings = (scene: SceneRecord) => ["sh_12", "sh_14"].map(id => resolvePerformanceLine(scene, id));
    const before = await sceneOnDisk(store), spoken = readings(before);
    try {
      const bundle = store.getBundle(), film = bundle.productions.find(p => p.meta.id === PRODUCTION)!;
      const choices = actionLinkChoices(before, action.id);
      const link = choices.find(item => item.shot.id === "sh_13")!.confirm();
      const command = (shotId: string) => sceneCommandFrom({ kind: "edit-shot", shotId, change: link });
      assert.ok(spoken.every(line => line.ok));
      const stable = await worldPrint(dir);
      for (const shotId of ["sh_12", "sh_14"]) {
        assert.throws(() => sceneCommandBatchCandidate(bundle, PRODUCTION, before, [command(shotId)]), /spoken line/);
        await assert.rejects(applySceneCommand(store, { ...input, command: command(shotId) }), /spoken line/);
      }
      assert.equal(await worldPrint(dir), stable);
      assert.deepEqual(choices.map(item => item.shot.id), ["sh_13", "sh_15"]);
      assert.deepEqual(screenplayEntryShots(film, before).map(shot => shot.id), ["sh_13", "sh_15"]);
      await applySceneCommand(store, { ...input, command: command("sh_13") });
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const saved = await sceneOnDisk(reopened);
    assert.deepEqual(readings(saved), spoken);
    assert.deepEqual(scoreCoverage(saved).get(action.id)?.map(link => [link.shot.id, link.status]), [["sh_13", "fresh"]]);
    assert.equal(saved.version, before.version + 1);
  });

  it("saves the first action and dialogue before the first shot, refusing stale repeats (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    delete raw.script;
    await writeFile(path, JSON.stringify({ ...raw, shots: [] }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: raw.version };
    const action = sceneCommandFrom({ kind: "append-script-block", text: "A light moves." });
    const reply = sceneCommandFrom({ kind: "append-script-block", text: "Wait.", speaker: "maren-kest" });
    const preview = sceneCommandBatchCandidate(store.getBundle(), PRODUCTION, await sceneOnDisk(store), [action]);
    try {
      await applySceneCommand(store, { ...input, command: action });
      const stable = await worldPrint(dir);
      await assert.rejects(applySceneCommand(store, { ...input, command: action }), SceneVersionMoved);
      assert.equal(await worldPrint(dir), stable);
      await applySceneCommand(store, { ...input, baseVersion: raw.version + 1, command: reply });
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const saved = await sceneOnDisk(reopened);
    assert.equal(saved.version, raw.version + 2);
    assert.deepEqual(saved.script!.blocks[0], preview.script!.blocks[0]);
    assert.deepEqual(saved.script!.blocks.map(line => [line.kind, line.text, line.speaker]),
      [["action", "A light moves.", undefined], ["dialogue", "Wait.", "maren-kest"]]);
    assert.deepEqual(orderedShots(saved), []);
    assert.deepEqual([...scoreCoverage(saved).values()], [[], []]);
  });

  it("reopens a rewrite and speaker choice before linking the new line to any shot (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    const block = { id: "blk_call", kind: "dialogue", text: "Call @maren-kest." };
    const action = { id: "blk_hold", kind: "action", text: "Hold." };
    raw.shots[0].covers = [{ blockId: action.id, textDigest: sha256(action.text) }];
    await writeFile(path, JSON.stringify({ ...raw, script: { blocks: [action, block] } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    const speaker = "maren-kest";
    const edit = { kind: "edit-unlinked-block" as const, blockId: block.id, text: block.text, speaker };
    const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: raw.version };
    try {
      await applySceneCommand(store, { ...input, command: sceneCommandFrom(edit) });
      const saved = await sceneOnDisk(store);
      assert.deepEqual(saved.script?.blocks, [action, { ...block, speaker }]);
      const stable = await worldPrint(dir);
      await assert.rejects(applySceneCommand(store, { ...input, command: edit }), SceneVersionMoved);
      await assert.rejects(applySceneCommand(store, { ...input, baseVersion: saved.version,
        command: { kind: "edit-unlinked-block", blockId: action.id, text: "Go." } }), /has a shot/);
      assert.equal(await worldPrint(dir), stable);
      await applySceneCommand(store, { ...input, baseVersion: saved.version, command: { ...edit, text: "Wait." } });
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const scene = await sceneOnDisk(reopened);
    assert.equal(scene.version, raw.version + 2);
    assert.deepEqual(scene.script?.blocks, [action, { ...block, speaker, text: "Wait." }]);
    assert.deepEqual(orderedShots(scene), raw.shots);
    assert.deepEqual([...scoreCoverage(scene).values()].map(links => links.map(link => link.status)), [["fresh"], []]);
  });

  it("reopens a repaired line with the chosen speaker and leaves the other shots intact (#3818)", async () => {
    const dir = await makeTempWorld();
    const path = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const raw = JSON.parse(await readFile(path, "utf8"));
    const block = { id: "blk_call", kind: "dialogue", text: "Call @maren-kest." };
    await writeFile(path, JSON.stringify({ ...raw, script: { blocks: [block] } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    try {
      const before = await sceneOnDisk(store);
      const production = store.getBundle().productions.find(item => item.meta.id === PRODUCTION)!;
      const choices = dialogueLinkChoices(production, before, block.id);
      assert.deepEqual(choices.map(item => item.shot.id), ["sh_13", "sh_15"], "leave shot dialogue and voiceover alone");
      const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
      const repair = { ...input, baseVersion: before.version, command: sceneCommandFrom({
        kind: "edit-shot", shotId: "sh_13", change: choices[0]!.confirm(),
      }) };
      await applySceneCommand(store, repair);
      const linked = await sceneOnDisk(store);
      assert.deepEqual(linked.script, before.script);
      const stable = await worldPrint(dir);
      await assert.rejects(applySceneCommand(store, repair), SceneVersionMoved);
      assert.equal(await worldPrint(dir), stable);
      await applySceneCommand(store, { ...input, baseVersion: linked.version, command: sceneCommandFrom({
        kind: "set-beat-line", shotId: "sh_13", blockId: block.id, speaker: "maren-kest", text: block.text,
      }) });
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => reopened.close());
    const scene = reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === SCENE_ID)!;
    assert.deepEqual(scene.script!.blocks, [{ ...block, speaker: "maren-kest" }]);
    assert.deepEqual(scoreCoverage(scene).get(block.id)!.map(link => [link.shot.id, link.status]), [["sh_13", "fresh"]]);
    assert.deepEqual(orderedShots(scene), raw.shots.map((shot: { id: string }) =>
      shot.id === "sh_13" ? { ...shot, covers: [{ blockId: block.id, textDigest: sha256(block.text) }] } : shot));
  });

  it("adds and edits the scene script without changing shot identity or refreshing old coverage", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store), shotId = shotIds(before)[0]!;
    const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
    const text = "Somebody lit a lamp down there.";
    await applySceneCommand(store, { ...input, baseVersion: before.version,
      command: sceneCommandFrom({ kind: "set-beat-line", shotId, text, speaker: "maren-kest" }) });
    const added = await sceneOnDisk(store), block = added.script!.blocks.find(one => one.text === text)!;
    assert.equal(block.kind, "dialogue");
    assert.equal(block.speaker, "maren-kest");
    assert.deepEqual(shotIds(added), shotIds(before));
    const covers = orderedShots(added)[0]!.covers;
    assert.deepEqual(covers?.find(cover => cover.blockId === block.id), { blockId: block.id, textDigest: sha256(text) });
    assert.ok(sceneBeats(added).some(beat => beat.blockId === block.id && beat.text === text));
    await applySceneCommand(store, { ...input, baseVersion: added.version,
      command: sceneCommandFrom({ kind: "set-beat-line", shotId, blockId: block.id, text: "A lamp burned below." }) });
    const edited = await sceneOnDisk(store);
    assert.equal(edited.script!.blocks.length, added.script!.blocks.length);
    assert.deepEqual(edited.script!.blocks.find(one => one.id === block.id), { id: block.id, kind: "action", text: "A lamp burned below." });
    assert.deepEqual(orderedShots(edited)[0]!.covers, covers, "old picture/script citations must still become stale");
    assert.ok(sceneBeats(edited).some(beat => beat.blockId === block.id && beat.kind === "narration"));
    const stable = await worldPrint(store.dir);
    await assert.rejects(applySceneCommand(store, { ...input, baseVersion: added.version,
      command: sceneCommandFrom({ kind: "set-beat-line", shotId, blockId: block.id, text: "Stale words" }) }), SceneVersionMoved);
    assert.equal(await worldPrint(store.dir), stable);
  });

  it("refuses a missing/unrelated line or an unknown speaker without writing", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store), shotId = shotIds(before)[0]!;
    const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version };
    const stable = await worldPrint(store.dir);
    for (const fields of [{ blockId: "blk-missing" }, { speaker: "missing-character" }]) {
      await assert.rejects(applySceneCommand(store, { ...input,
        command: sceneCommandFrom({ kind: "set-beat-line", shotId, text: "A line", ...fields }) }));
      assert.equal(await worldPrint(store.dir), stable);
    }
  });
});

const nodeIdOf = (record: SceneRecord, shotId: string): string => {
  const sequence = linearizeSceneFlow(record);
  assert.ok(sequence.kind === "linear");
  return sequence.shots.find((pair) => pair.shot.id === shotId)!.nodeId;
};

describe("atomic scene command batches (SPEC-051 R-16)", () => {
  it("removes both deleted shots' selections in the same single-version commit", async () => {
    const { dir, store } = await open(), before = await sceneOnDisk(store);
    const targets = shotIds(before).slice(-2), path = `productions/${PRODUCTION}/selections.json`;
    const raw = await readFile(join(dir, path), "utf8"), selections = JSON.parse(raw);
    for (const target of targets) selections[target] = { acceptedTakeId: null, trimInSec: 1 };
    await store.commit({ kind: "fixture-selections", source: "test", files: [{ path, action: "replace", content: JSON.stringify(selections), baseHash: sha256(raw) }] });
    const commands = targets.map(shotId => ({ kind: "delete-shot" as const, shotId }));
    const after = sceneCommandBatchCandidate(store.getBundle(), PRODUCTION, before, commands);
    await applySceneCommands(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      commands, expectedBefore: before, expectedAfter: after });
    assert.deepEqual(await sceneOnDisk(store), after);
    assert.equal(after.version, before.version + 1);
    const current = JSON.parse(await readFile(join(dir, path), "utf8"));
    for (const target of targets) assert.equal(target in current, false);
    for (const target of Object.keys(selections).filter(id => !targets.includes(id))) assert.deepEqual(current[target], selections[target]);
  });
});

describe("insert, move and duplicate keep identity and refuse a stale version (T-9)", () => {
  it("inserts on the edge the anchor names, minting an id past the whole production", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const held = shotIds(before);
    const heldNodes = held.map((id) => nodeIdOf(before, id));

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: {
        kind: "insert-shot",
        at: { after: held[1]! },
        shot: {
          title: "The lamp gutters",
          description: "The wick drowns and the room goes to blue.",
          durationSec: 3,
        },
      },
    });

    const after = await sceneOnDisk(store);
    const ids = shotIds(after);
    assert.equal(ids.length, held.length + 1);
    assert.equal(ids[2]?.startsWith("sh_"), true);
    assert.ok(!held.includes(ids[2]!), "the new shot's id is one nothing else in the world holds");
    assert.deepEqual([...ids.slice(0, 2), ...ids.slice(3)], held, "every other shot kept its place");
    // Identity, not position: the surviving shots keep the node ids groups and references name.
    assert.deepEqual(held.map((id) => nodeIdOf(after, id)), heldNodes);
    assert.deepEqual(
      orderedShots(after).map((shot) => shot.number),
      [1, 2, 3, 4, 5],
      "numbers are display order and are renumbered, so no two shots read as the same one",
    );
  });

  it("moves a shot to where the anchor says, not one place short of it", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const held = shotIds(before);
    const mover = held[0]!;
    const nodeBefore = nodeIdOf(before, mover);

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      // A forward move: resolving the anchor against the ORIGINAL list would land it before the
      // target instead of after it, which is the off-by-one this asserts against.
      command: { kind: "move-shot", shotId: mover, to: { after: held[2]! } },
    });

    const after = await sceneOnDisk(store);
    assert.deepEqual(shotIds(after), [held[1]!, held[2]!, mover, held[3]!]);
    assert.equal(nodeIdOf(after, mover), nodeBefore, "a move keeps the shot's node id");
  });

  it("duplicates the authored beat and never its output", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const source = orderedShots(before)[0]!;

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "duplicate-shot", shotId: source.id },
    });

    const after = await sceneOnDisk(store);
    const copy = orderedShots(after)[1]!;
    assert.notEqual(copy.id, source.id, "a fresh id, so nothing that pointed at the original follows");
    assert.equal(copy.description, source.description);
    assert.equal(copy.covers, undefined, "and no claim on footage it has no relationship to");

    // A staged shot's move travels; its playblast pin is output filed for the original and stays.
    const staging: ShotStaging = {
      version: 3,
      cast: [],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, -2], l: [0, 1, 0] }],
      playblast: { artifactId: "ar_01J8G0000000000000000000A1", version: 3, durationSec: 4, aspect: "16:9" },
    };
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: after.version,
      command: { kind: "edit-stage", shotId: source.id, staging: { cast: staging.cast, sets: staging.sets, keys: staging.keys } },
    });
    const staged = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: staged.version,
      command: { kind: "duplicate-shot", shotId: source.id },
    });
    const twin = orderedShots(await sceneOnDisk(store))[1]!;
    assert.deepEqual(twin.staging?.keys, staging.keys, "the blocked move is authored, and travels");
    assert.equal(twin.staging?.playblast, undefined, "the playblast is output, and does not");
  });

  it("refuses against a version that has moved, and writes nothing (R-62)", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);

    await assert.rejects(
      () =>
        applySceneCommand(store, {
          productionId: PRODUCTION,
          sceneFile: SCENE,
          sceneId: SCENE_ID,
          baseVersion: before.version + 5,
          command: { kind: "delete-shot", shotId: shotIds(before)[0]! },
        }),
      SceneVersionMoved,
    );
    assert.equal(await worldPrint(dir), print, "the world is byte-identical after a refusal");
  });
});

describe("board overrides are keyed by shot id and versioned like every other command (T-10)", () => {
  it("sets a split, replaces it with a merge, and clears it back to nothing", async () => {
    const { store } = await open();
    const first = await sceneOnDisk(store);
    const target = shotIds(first)[2]!;

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: first.version,
      command: { kind: "set-board-override", shotId: target, override: "split" },
    });
    const split = await sceneOnDisk(store);
    assert.deepEqual(split.boards?.splits, [target]);
    assert.deepEqual(split.boards?.merges, []);

    // The opposite answer to the same question: setting one clears the other, or the packer's
    // walk would depend on which list it read first.
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: split.version,
      command: { kind: "set-board-override", shotId: target, override: "merge" },
    });
    const merged = await sceneOnDisk(store);
    assert.deepEqual(merged.boards?.splits, []);
    assert.deepEqual(merged.boards?.merges, [target]);

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: merged.version,
      command: { kind: "clear-board-override", shotId: target, override: "merge" },
    });
    assert.equal((await sceneOnDisk(store)).boards, undefined, "nothing left to say is absent, not empty");
  });

  it("refuses a break before the first shot, which would divide nothing", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);
    await assert.rejects(
      () =>
        applySceneCommand(store, {
          productionId: PRODUCTION,
          sceneFile: SCENE,
          sceneId: SCENE_ID,
          baseVersion: before.version,
          command: { kind: "set-board-override", shotId: shotIds(before)[0]!, override: "split" },
        }),
      /divide nothing/,
    );
    assert.equal(await worldPrint(dir), print);
  });

  it("an override survives an insert above it, because it is keyed by shot id not position", async () => {
    const { store } = await open();
    const first = await sceneOnDisk(store);
    const target = shotIds(first)[2]!;
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: first.version,
      command: { kind: "set-board-override", shotId: target, override: "split" },
    });
    const split = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: split.version,
      command: {
        kind: "insert-shot",
        at: { atStart: true },
        shot: { title: "A held breath", description: "Nothing moves.", durationSec: 2 },
      },
    });
    assert.deepEqual(
      (await sceneOnDisk(store)).boards?.splits,
      [target],
      "the break is still before the same shot, not before whatever is third now",
    );
  });

  it("moves a boundary and its suppression in one scene version, then stores the exact board prompt", async () => {
    const { store } = await open();
    const first = await sceneOnDisk(store);
    const ids = shotIds(first);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: first.version,
      command: { kind: "set-board-override", shotId: ids[1]!, override: "split" },
    });
    const split = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: split.version,
      command: { kind: "move-board-boundary", fromShotId: ids[1]!, toShotId: ids[2]! },
    });
    const moved = await sceneOnDisk(store);
    assert.equal(moved.version, split.version + 1, "one gesture made one version");
    assert.deepEqual(moved.boards?.splits, [ids[2]!]);
    assert.deepEqual(moved.boards?.merges, [ids[1]!]);

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: moved.version,
      command: { kind: "set-board-prompt", members: ids.slice(0, 2), text: "One light across both." },
    });
    assert.deepEqual((await sceneOnDisk(store)).boards?.prompts, [
      { members: ids.slice(0, 2), text: "One light across both." },
    ]);
  });
});

describe("deletion names every blocker and cleans up atomically (T-11)", () => {
  it("refuses a shot with an accepted take, by name, writing nothing", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);
    // The fixture accepts a clip on sh_12.
    await assert.rejects(
      () =>
        applySceneCommand(store, {
          productionId: PRODUCTION,
          sceneFile: SCENE,
          sceneId: SCENE_ID,
          baseVersion: before.version,
          command: { kind: "delete-shot", shotId: "sh_12" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof SceneCommandRefused);
        assert.match(error.message, /accepted take/);
        return true;
      },
    );
    assert.equal(await worldPrint(dir), print, "a refused delete leaves the world byte-identical");
  });

  it("deletes an unencumbered shot and drops its selection in the same commit", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const target = shotIds(before).at(-1)!;

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "delete-shot", shotId: target },
    });

    const after = await sceneOnDisk(store);
    assert.ok(!shotIds(after).includes(target));
    assert.deepEqual(
      orderedShots(after).map((shot) => shot.number),
      [1, 2, 3],
    );
    const selections = JSON.parse(
      await readFile(join(dir, "productions", PRODUCTION, "selections.json"), "utf8"),
    ) as Record<string, unknown>;
    assert.equal(target in selections, false, "no selection is left keyed by a shot that is gone");
  });

  it("drops the deleted shot's board override rather than leaving a hint pointing at nothing", async () => {
    const { store } = await open();
    const first = await sceneOnDisk(store);
    const target = shotIds(first).at(-1)!;
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: first.version,
      command: { kind: "set-board-override", shotId: target, override: "split" },
    });
    const split = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: split.version,
      command: { kind: "delete-shot", shotId: target },
    });
    assert.equal((await sceneOnDisk(store)).boards, undefined);
  });

  it("refuses a shot that is not in the scene, naming it", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await assert.rejects(
      () =>
        applySceneCommand(store, {
          productionId: PRODUCTION,
          sceneFile: SCENE,
          sceneId: SCENE_ID,
          baseVersion: before.version,
          command: { kind: "delete-shot", shotId: "sh_999" },
        }),
      /sh_999/,
    );
  });
});

describe("an edit is a patch on one shot, and everything else is untouched", () => {
  it("changes the named fields, keeps the rest, and moves nothing", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const target = orderedShots(before)[1]!;

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 9 } },
    });

    const after = await sceneOnDisk(store);
    const edited = orderedShots(after)[1]!;
    assert.equal(edited.durationSec, 9);
    assert.equal(edited.description, target.description, "a patch, not a rewrite");
    assert.equal(edited.title, target.title);
    assert.deepEqual(shotIds(after), shotIds(before), "an edit is not a move");
    assert.equal(nodeIdOf(after, target.id), nodeIdOf(before, target.id));
  });

  it("sets what a cited person wears in one shot, refuses a look they cannot wear, and clears it (issue 3178)", async () => {
    const { dir, store } = await open();
    await acceptCharacterLook(store, "maren-kest", { id: "storm-oilskin", file: "looks/storm-oilskin.png", kind: "costume",
      prompt: "Storm oilskin", takeId: "tk_01J8E0000000000000000000T3", artDirectionVersion: 3 });
    await acceptCharacterLook(store, "maren-kest", { id: "after-the-verse", file: "looks/after.png", kind: "condition-age",
      prompt: "After the verse", takeId: "tk_01J8E0000000000000000000T4", artDirectionVersion: 3 });
    const before = await sceneOnDisk(store);
    const shots = orderedShots(before);
    const hers = shots.find((shot) => shot.description.includes("@maren-kest"))!;
    const notHers = shots.find((shot) => !shot.description.includes("@maren-kest"))!;
    const base = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
    const print = await worldPrint(dir);
    for (const [shotId, looks, refusal] of [
      [hers.id, [{ sheetId: "maren-kest", lookId: "gone" }], /not one of Maren Kest's costumes/],
      [hers.id, [{ sheetId: "maren-kest", lookId: "after-the-verse" }], /not one of Maren Kest's costumes/],
      [notHers.id, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }], /Maren Kest is not in shot/],
      [hers.id, [{ sheetId: "the-vigil", lookId: "storm-oilskin" }], /not a character/],
    ] as const) {
      await assert.rejects(applySceneCommand(store, { ...base, baseVersion: before.version, command: { kind: "edit-shot", shotId, change: { looks: [...looks] } } }), refusal);
    }
    assert.equal(await worldPrint(dir), print, "a refused look writes nothing");

    await applySceneCommand(store, { ...base, baseVersion: before.version,
      command: { kind: "edit-shot", shotId: hers.id, change: { looks: [{ sheetId: "maren-kest", lookId: "storm-oilskin" }] } } });
    const dressed = await sceneOnDisk(store);
    assert.deepEqual(orderedShots(dressed).find((shot) => shot.id === hers.id)!.looks, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }]);
    assert.equal(orderedShots(dressed).find((shot) => shot.id === notHers.id)!.looks, undefined, "one shot, not the scene");
    await applySceneCommand(store, { ...base, baseVersion: dressed.version,
      command: sceneCommandFrom({ kind: "edit-shot", shotId: hers.id, change: {}, clear: ["looks"] }) });
    assert.equal(orderedShots(await sceneOnDisk(store)).find((shot) => shot.id === hers.id)!.looks, undefined);
  });

  it("raises the world past builds that would refuse a shot's look, and nothing else does (issue 3178)", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const hers = orderedShots(before).find((shot) => shot.description.includes("@maren-kest"))!;
    const base = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
    await applySceneCommand(store, { ...base, baseVersion: before.version, command: { kind: "edit-shot", shotId: hers.id, change: { durationSec: 7 } } });
    // A kit holds its looks under the same key; only a scene's is the shot field.
    await acceptCharacterLook(store, "maren-kest", { id: "storm-oilskin", file: "looks/storm-oilskin.png", kind: "costume",
      prompt: "Storm oilskin", takeId: "tk_01J8E0000000000000000000T3", artDirectionVersion: 3 });
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_LOOKS_SCHEMA_VERSION, "a scene write without a look and a kit's looks leave it");
    await applySceneCommand(store, { ...base, baseVersion: (await sceneOnDisk(store)).version,
      command: { kind: "edit-shot", shotId: hers.id, change: { looks: [{ sheetId: "maren-kest", lookId: "storm-oilskin" }] } } });
    assert.equal(store.getBundle().meta.schemaVersion, SHOT_LOOKS_SCHEMA_VERSION);
    assert.ok(SHOT_LOOKS_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
  });

  /*
   * A world can hold shot looks below the boundary: a build that wrote them before the fence
   * existed left the world where it was. Opening it must neither refuse the scene nor drop the
   * looks, and the next write of that scene raises the world, looks intact.
   */
  it("opens a scene that already holds shot looks below the boundary, keeps them, and raises the world when that scene is written", async () => {
    const dir = await makeTempWorld();
    const scenePath = join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`);
    const record = JSON.parse(await readFile(scenePath, "utf8")) as { shots: Array<{ id: string; description: string; looks?: unknown }> };
    const hers = record.shots.find((shot) => shot.description.includes("@maren-kest"))!;
    hers.looks = [{ sheetId: "maren-kest", lookId: "storm-oilskin" }];
    await writeFile(scenePath, `${JSON.stringify(record, null, 2)}\n`);
    const worldPath = join(dir, "world.json");
    const below = SHOT_LOOKS_SCHEMA_VERSION - 1;
    await writeFile(worldPath, `${JSON.stringify({ ...JSON.parse(await readFile(worldPath, "utf8")), schemaVersion: below }, null, 2)}\n`);

    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    const opened = store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === SCENE_ID)!;
    assert.deepEqual(orderedShots(opened).find((shot) => shot.id === hers.id)!.looks, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }], "nothing strips the look on open");
    assert.equal(store.getBundle().meta.schemaVersion, below, "opening refuses nothing and raises nothing");

    const other = orderedShots(opened).find((shot) => shot.id !== hers.id)!;
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: opened.version,
      command: { kind: "edit-shot", shotId: other.id, change: { durationSec: 7 } } });
    assert.deepEqual(orderedShots(await sceneOnDisk(store)).find((shot) => shot.id === hers.id)!.looks, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }]);
    assert.equal(store.getBundle().meta.schemaVersion, SHOT_LOOKS_SCHEMA_VERSION, "the scene's next write raises the world");
    assert.equal(JSON.parse(await readFile(worldPath, "utf8")).schemaVersion, SHOT_LOOKS_SCHEMA_VERSION);
  });

  it("retimes a staged shot's staging with its duration, as a new staging version", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const target = orderedShots(before)[1]!;
    const base = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
    await applySceneCommand(store, { ...base, baseVersion: before.version, command: {kind:"edit-shot",shotId:target.id,change:{durationSec:4}} });
    await applySceneCommand(store, {
      ...base,
      baseVersion: (await sceneOnDisk(store)).version,
      command: {
        kind: "edit-stage",
        shotId: target.id,
        staging: { cast: [], sets: [], keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, -2], l: [0, 1, 0] }] },
      },
    });
    const prepared = await sceneOnDisk(store);
    await applySceneCommand(store, {
      ...base,
      baseVersion: prepared.version,
      command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 4 } },
    });
    const staged = await sceneOnDisk(store);
    await applySceneCommand(store, {
      ...base,
      baseVersion: staged.version,
      command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 6 } },
    });
    const after = orderedShots(await sceneOnDisk(store))[1]!;
    assert.equal(after.durationSec, 6);
    assert.deepEqual(after.staging?.keys.map((key) => key.t), [0, 6], "the end key follows the shot's length");
    assert.equal(after.staging?.version, 2, "a retime is a staging change, so a playblast of the old length reads stale");
    // A duration that already fits leaves the staging exactly as it was.
    const again = await sceneOnDisk(store);
    await applySceneCommand(store, {
      ...base,
      baseVersion: again.version,
      command: { kind: "edit-shot", shotId: target.id, change: { title: "Retitled" } },
    });
    assert.equal(orderedShots(await sceneOnDisk(store))[1]!.staging?.version, 2, "an edit that is not a retime moves nothing");
    // Clearing the camera through its owner keeps a later duration edit from resurrecting it.
    const cleared = await sceneOnDisk(store);
    await applySceneCommand(store, {
      ...base,
      baseVersion: cleared.version,
      command: { kind: "edit-stage", shotId: target.id, staging: null },
    });
    const cameraCleared = await sceneOnDisk(store);
    await applySceneCommand(store, {
      ...base,
      baseVersion: cameraCleared.version,
      command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 3 } },
    });
    const bare = orderedShots(await sceneOnDisk(store))[1]!;
    assert.equal(bare.durationSec, 3);
    assert.equal(bare.staging, undefined, "the retime does not resurrect a staging the edit cleared");
  });
});

describe("the fence names a scene, not a filename (codex round on #653)", () => {
  it("refuses a command composed against a different scene at the same path", async () => {
    /*
     * Deleting a scene frees its id AND its stem, and a new scene drafted at the same path can
     * be at v1 too. A delayed command composed against v1 of the deleted one would sail through
     * a version check and land in a scene it was never about.
     */
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);

    await assert.rejects(
      () =>
        applySceneCommand(store, {
          productionId: PRODUCTION,
          sceneFile: SCENE,
          sceneId: "sc_99",
          baseVersion: before.version,
          command: { kind: "delete-shot", shotId: shotIds(before).at(-1)! },
        }),
      /holds scene sc_04, not sc_99/,
    );
    assert.equal(await worldPrint(dir), print);
  });
});

describe("a deletion refuses when it cannot prove itself safe", () => {
  it("names the unreadable dispatch plans as a blocker rather than assuming none", async () => {
    // "I could not look" is not "there is nothing there": this is exactly the moment a delete
    // must not proceed, because a running dispatch may still reference the shot.
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);

    await assert.rejects(
      () =>
        applySceneCommand(
          store,
          {
            productionId: PRODUCTION,
            sceneFile: SCENE,
            sceneId: SCENE_ID,
            baseVersion: before.version,
            command: { kind: "delete-shot", shotId: shotIds(before).at(-1)! },
          },
          {
            activePlans: () => Promise.reject(new Error("the journal could not be read")),
          },
        ),
      /could not be read, so a running one cannot be ruled out/,
    );
    assert.equal(await worldPrint(dir), print, "and nothing was written while it could not tell");
  });

  it("names an authorized plan for this scene", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await assert.rejects(
      () =>
        applySceneCommand(
          store,
          {
            productionId: PRODUCTION,
            sceneFile: SCENE,
            sceneId: SCENE_ID,
            baseVersion: before.version,
            command: { kind: "delete-shot", shotId: shotIds(before).at(-1)! },
          },
          {
            activePlans: () =>
              Promise.resolve([{ planId: "pl_01", sceneId: SCENE_ID, status: "active" }]),
          },
        ),
      /pl_01/,
    );
  });
});

describe("an edit can clear an optional field, which JSON alone cannot say", () => {
  it("translates the named fields to the absence editShot reads as removal", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const target = orderedShots(before).find((shot) => shot.durationSec !== undefined)!;

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: sceneCommandFrom({ kind: "edit-shot", shotId: target.id, change: {}, clear: ["durationSec"] }),
    });

    const after = await sceneOnDisk(store);
    const edited = orderedShots(after).find((shot) => shot.id === target.id)!;
    assert.equal("durationSec" in edited, false, "the key is gone, not set to the word undefined");
    assert.equal(edited.description, target.description, "and nothing else moved");
  });

  it("leaves every field a change did not name", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const target = orderedShots(before)[0]!;
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: sceneCommandFrom({ kind: "edit-shot", shotId: target.id, change: { intent: "Held." } }),
    });
    const edited = orderedShots(await sceneOnDisk(store)).find((shot) => shot.id === target.id)!;
    assert.equal(edited.intent, "Held.");
    assert.equal(edited.durationSec, target.durationSec, "an omitted key is not a cleared one");
  });
});

describe("shot ids are minted under the same lock that writes them", () => {
  it("two inserts into different scenes never mint the same id", async () => {
    /*
     * The race the gate closes: both handlers read the same production snapshot before either
     * commits, mint the same next id, and both commit cleanly — their base hashes never collide
     * because they replace DIFFERENT files. The result is two shots with one id, and selections
     * and takes keyed by the bare id then alias the wrong one.
     */
    const { store } = await open();
    const other = "02-the-tables-say-neap";
    const first = await sceneOnDisk(store);
    const second = await sceneOnDisk(store, other);
    const beat = { title: "A held breath", description: "Nothing moves.", durationSec: 2 };

    await Promise.all([
      applySceneCommand(store, {
        productionId: PRODUCTION,
        sceneFile: SCENE,
        sceneId: first.id,
        baseVersion: first.version,
        command: { kind: "insert-shot", at: { atStart: true }, shot: beat },
      }),
      applySceneCommand(store, {
        productionId: PRODUCTION,
        sceneFile: other,
        sceneId: second.id,
        baseVersion: second.version,
        command: { kind: "insert-shot", at: { atStart: true }, shot: beat },
      }),
    ]);

    const ids = [
      ...shotIds(await sceneOnDisk(store)),
      ...shotIds(await sceneOnDisk(store, other)),
    ];
    assert.equal(new Set(ids).size, ids.length, `ids must be unique across the production: ${ids.join(", ")}`);
  });
});

describe("the blockers are checked under the same lock that writes", () => {
  it("an accept that lands while the command waits for the gate refuses the deletion", async () => {
    /*
     * The window a version fence cannot close: accepting a take does not touch the SCENE's
     * version, so blockers derived before the gate and a write made inside it can disagree with
     * nothing to catch the difference — and the deletion would remove the very selection the
     * accept had just written, leaving paid footage belonging to no shot.
     *
     * Staged deterministically: something else holds the gate, the delete command queues behind
     * it having already read the scene, and the accept commits before the gate is released. The
     * command therefore enters the gate with its outside-the-gate view already stale.
     */
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const target = shotIds(before).at(-1)!;
    const selectionsPath = `productions/${PRODUCTION}/selections.json`;

    let releaseHolder = (): void => {};
    let queued = (): void => {};
    const holderMayFinish = new Promise<void>((resolve) => (releaseHolder = resolve));
    const commandQueued = new Promise<void>((resolve) => (queued = resolve));

    const holding = store.gateOp(async () => {
      await commandQueued;
      // A real accept, committed through the store so the bundle sees it, exactly as the
      // accept-take handler would land it.
      const raw = await readFile(join(store.dir, "productions", PRODUCTION, "selections.json"), "utf8");
      const selections = JSON.parse(raw) as Record<string, Record<string, unknown>>;
      selections[target] = { ...selections[target], acceptedTakeId: "tk_01J8F0000000000000000000B2" };
      await store.commitUnserialised({
        kind: "accept-take",
        source: "test",
        files: [
          {
            path: selectionsPath,
            action: "replace",
            content: `${JSON.stringify(selections, null, 2)}
`,
            baseHash: sha256(raw),
          },
        ],
      });
      await holderMayFinish;
    });

    // The command reads the scene, finds it current, and queues behind the holder.
    const deleting = applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "delete-shot", shotId: target },
    });
    queued();
    releaseHolder();
    await holding;

    await assert.rejects(() => deleting, /accepted take/);
    const after = await sceneOnDisk(store);
    assert.ok(shotIds(after).includes(target), "the shot the footage belongs to is still there");
    const selections = JSON.parse(
      await readFile(join(store.dir, "productions", PRODUCTION, "selections.json"), "utf8"),
    ) as Record<string, Record<string, unknown>>;
    assert.equal(selections[target]?.["acceptedTakeId"], "tk_01J8F0000000000000000000B2");
  });
});

describe("edit-scene names the title as well as the synopsis (SPEC-036 R-2, amended)", () => {
  it("renames the scene and leaves the synopsis exactly as it was", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "edit-scene", title: "The verse answers" },
    });
    const after = await sceneOnDisk(store);
    assert.equal(after.title, "The verse answers");
    assert.equal(after.synopsis, before.synopsis, "a rename says nothing about the synopsis");
    assert.equal(after.version, before.version + 1);
    assert.deepEqual(shotIds(after), shotIds(before));
  });

  it("refuses a command that names nothing, byte-identical", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);
    await assert.rejects(
      applySceneCommand(store, {
        productionId: PRODUCTION,
        sceneFile: SCENE,
        sceneId: SCENE_ID,
        baseVersion: before.version,
        command: { kind: "edit-scene" },
      }),
      (err: unknown) => err instanceof SceneCommandRefused && /names neither a title, a synopsis, the inherited context, the cast, the camera nor a source/.test(err.message),
    );
    assert.equal(await worldPrint(dir), print);
  });
});

// Every shot's Camera card reads "from scene" for a field it has not set, and until issue 3247
// nothing could write the scene's side of that: a film's light and look had to be chosen shot by
// shot, nobody did, and twenty frames went out with no word on how they are photographed.
describe("edit-scene sets the camera every shot inherits (issue 3247)", () => {
  it("writes the defaults per field, clears one with null, and drops an emptied camera whole", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      command: { kind: "edit-scene", defaults: { lighting: "Practical lantern", focus: "Shallow", grade: "35mm film, a little underexposed" } },
    });
    const lit = await sceneOnDisk(store);
    assert.deepEqual(lit.defaults, { ...before.defaults, lighting: "Practical lantern", focus: "Shallow", grade: "35mm film, a little underexposed" });
    assert.equal(lit.version, before.version + 1);
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: lit.version,
      command: { kind: "edit-scene", defaults: { focus: null, lens: "50mm" } },
    });
    const moved = await sceneOnDisk(store);
    assert.deepEqual(moved.defaults, { ...before.defaults, lighting: "Practical lantern", grade: "35mm film, a little underexposed", lens: "50mm" });
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: moved.version,
      command: { kind: "edit-scene", defaults: { lighting: null, grade: null, lens: null } },
    });
    const cleared = await sceneOnDisk(store);
    assert.deepEqual(cleared.defaults, before.defaults, "what the scene held before is what it holds again");
    assert.deepEqual(shotIds(cleared), shotIds(before), "the scene's camera is the scene's: no shot moved");
  });
});

describe("a visual novel's beat fences the world (turn 174, codex round 15)", () => {
  it("an edit-shot that lands a beat raises the world to the beat's schema, so an older build refuses it rather than dropping the scene", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const [first] = orderedShots(before);
    assert.ok(first);
    assert.ok(store.getBundle().meta.schemaVersion < VISUAL_NOVEL_SCHEMA_VERSION);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: { kind: "edit-shot", shotId: first.id, change: { beat: { advance: "voice" } } },
    });
    assert.deepEqual(orderedShots(await sceneOnDisk(store))[0]?.beat, { advance: "voice" });
    assert.equal(store.getBundle().meta.schemaVersion, VISUAL_NOVEL_SCHEMA_VERSION);
    assert.ok(VISUAL_NOVEL_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
  });

  it("creating a visual novel raises the world too, before any beat is set (codex round 16)", async () => {
    const { store } = await open();
    assert.ok(store.getBundle().meta.schemaVersion < VISUAL_NOVEL_SCHEMA_VERSION);
    await createProduction(store, { title: "Low Water", medium: "video", productionKind: "visual-novel" });
    assert.equal(store.getBundle().meta.schemaVersion, VISUAL_NOVEL_SCHEMA_VERSION, "an older build would read it as plain video");
  });

  it("a plain video production leaves the world where it was", async () => {
    const { store } = await open();
    const before = store.getBundle().meta.schemaVersion;
    await createProduction(store, { title: "Low Tide", medium: "video", productionKind: "interactive" });
    assert.ok(store.getBundle().meta.schemaVersion < VISUAL_NOVEL_SCHEMA_VERSION);
    assert.ok(store.getBundle().meta.schemaVersion >= before);
  });
});

describe("scene blocking and shot cameras share one Stage command (issue 754)", () => {
  it("creates and revises shared blocking without copying it onto each camera", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    const [first, second] = orderedShots(before);
    assert.ok(first && second);
    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: before.version,
      command: {
        kind: "edit-stage",
        shotId: first.id,
        blocking: { cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] },
        staging: { keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }] },
      },
    });
    const staged = await sceneOnDisk(store);
    assert.equal(staged.blocking?.version, 1);
    assert.equal(orderedShots(staged)[0]?.staging?.cast, undefined);
    assert.equal(store.getBundle().meta.schemaVersion, 6);

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: staged.version,
      command: {
        kind: "edit-stage",
        shotId: second.id,
        blocking: { cast: [{ sheetId: "maren-kest", x: 2, z: 0, pose: "sit" }], sets: [] },
      },
    });
    const moved = await sceneOnDisk(store);
    assert.equal(moved.blocking?.version, 2);
    assert.equal(moved.blocking?.cast[0]?.x, 2);
    assert.equal(moved.blocking?.cast[0]?.pose, "sit");
    assert.equal(store.getBundle().meta.schemaVersion, 7, "figure posture raises its strict-reader boundary");
    assert.deepEqual(orderedShots(moved)[0]?.staging, orderedShots(staged)[0]?.staging, "camera state does not fan out");

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: moved.version,
      command: {
        kind: "edit-stage",
        shotId: first.id,
        staging: { keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0], easeOut: 0.25 }] },
      },
    });
    const eased = await sceneOnDisk(store);
    assert.equal(orderedShots(eased)[0]?.staging?.keys[0]?.easeOut, 0.25);
    assert.equal(store.getBundle().meta.schemaVersion, 8, "camera easing raises its strict-reader boundary");

    await applySceneCommand(store, {
      productionId: PRODUCTION,
      sceneFile: SCENE,
      sceneId: SCENE_ID,
      baseVersion: eased.version,
      command: { kind: "edit-stage", shotId: first.id, blocking: null, staging: null },
    });
    const cleared = await sceneOnDisk(store);
    assert.equal(cleared.blocking, undefined);
    assert.equal(orderedShots(cleared)[0]?.staging, undefined);
  });

  it("refuses a blocking edit whose selected shot is not in the scene", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    const print = await worldPrint(dir);

    await assert.rejects(
      applySceneCommand(store, {
        productionId: PRODUCTION,
        sceneFile: SCENE,
        sceneId: SCENE_ID,
        baseVersion: before.version,
        command: { kind: "edit-stage", shotId: "sh_999", blocking: { cast: [], sets: [] } },
      }),
      /shot sh_999 is not in this scene/,
    );

    assert.equal(await worldPrint(dir), print);
  });
});


it("saves an authored shot prompt with its route and location source, refusing stale replacement (#942)", async () => {
  const { store } = await open();
  const before = await sceneOnDisk(store);
  const shot = orderedShots(before)[0]!;
  const text = "A close view of the register in amber lamplight; the paper trembles as the camera inches forward.";
  const input = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
    command: { kind: "set-prompt-override" as const, shotId: shot.id, text, capability: "video" as const } };
  await applySceneCommand(store, input);
  const after = await sceneOnDisk(store);
  const saved = orderedShots(after).find(candidate => candidate.id === shot.id)!.promptOverride!;
  assert.equal(saved.text, text);
  assert.equal(saved.capability, "video");
  const location = store.getBundle().sheets.find(sheet => sheet.id === before.inherits?.location);
  assert.ok(location, "the scene cites a real location");
  assert.equal(saved.sheetVersions[location.id], location.version);
  await assert.rejects(applySceneCommand(store, { ...input, command: { ...input.command, text: "Stale rewrite" } }), SceneVersionMoved);
  assert.deepEqual(await sceneOnDisk(store), after);
  await store.close();
});

it("retimes a one-key camera's action and hold using the previous shot duration (#1046)", async () => {
  const { store } = await open();
  const before = await sceneOnDisk(store);
  const target = orderedShots(before)[1]!;
  const base = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
  await applySceneCommand(store, { ...base, baseVersion: before.version, command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 4 } } });
  await applySceneCommand(store, { ...base, baseVersion: (await sceneOnDisk(store)).version, command: {
    kind: "edit-stage", shotId: target.id, staging: { cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [],
      keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }],
      performances: [{ sheetId: "maren-kest", keys: [{ t: 0, x: 0, z: 0, hold: 1 }, { t: 2, x: 1, z: 0 }] }],
    },
  } });
  await applySceneCommand(store, { ...base, baseVersion: (await sceneOnDisk(store)).version, command: { kind: "edit-shot", shotId: target.id, change: { durationSec: 8 } } });
  const after = orderedShots(await sceneOnDisk(store)).find(shot => shot.id === target.id)!;
  assert.deepEqual(after.staging?.keys.map(key => key.t), [0, 8]);
  assert.deepEqual(after.staging?.performances?.[0]?.keys.map(key => key.t), [0, 4]);
  assert.equal(after.staging?.performances?.[0]?.keys[0]?.hold, 2);
});

describe("edit-scene writes the place and the cast, and refuses a place the world does not hold (SPEC-044 R-7, R-9, R-19)", () => {
  it("writes a location the world holds, and refuses one it does not, leaving the world byte-identical", async () => {
    const { dir, store } = await open();
    const before = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      command: { kind: "edit-scene", inherits: { location: "the-weigh-house", tone: null } },
    });
    const moved = await sceneOnDisk(store);
    assert.deepEqual(moved.inherits, { location: "the-weigh-house", timeOfDay: "night" });
    assert.equal(moved.version, before.version + 1);
    const print = await worldPrint(dir);
    await assert.rejects(
      applySceneCommand(store, {
        productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: moved.version,
        command: { kind: "edit-scene", inherits: { location: "maren-kest" } },
      }),
      /location maren-kest is not in this world/,
    );
    assert.equal(await worldPrint(dir), print);
  });

  it("adds a member, chooses its voice, and removes it — one version each, nothing else touched", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      command: { kind: "edit-scene", cast: { "maren-kest": { added: CLOCK() } } },
    });
    const added = await sceneOnDisk(store);
    assert.deepEqual(added.cast, { "maren-kest": { added: CLOCK() } });
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: added.version,
      command: { kind: "edit-scene", cast: { "maren-kest": { added: CLOCK(), voice: { kind: "sample" } } } },
    });
    const voiced = await sceneOnDisk(store);
    assert.deepEqual(voiced.cast?.["maren-kest"], { added: CLOCK(), voice: { kind: "sample" } });
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: voiced.version,
      command: { kind: "edit-scene", cast: { "maren-kest": null } },
    });
    const removed = await sceneOnDisk(store);
    assert.equal(removed.cast, undefined);
    assert.equal(removed.version, before.version + 3);
    assert.deepEqual(shotIds(removed), shotIds(before));
    await assert.rejects(
      applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: removed.version, command: { kind: "edit-scene" } }),
      /names neither/,
    );
  });

  it("removing a member detaches the look this scene held and leaves the look on its kit (R-9)", async () => {
    const { store } = await open();
    await acceptCharacterLook(store, "maren-kest", { id: "council-coat", file: "looks/council-coat.png", kind: "costume",
      prompt: "Formal council coat", takeId: "tk_01J8E0000000000000000000T3", artDirectionVersion: 3 });
    await attachCharacterLook(store, "maren-kest", "council-coat", { kind: "scene", productionId: PRODUCTION, sceneId: SCENE_ID });
    // A scene that is gone takes no claim (codex round 4).
    await assert.rejects(attachCharacterLook(store, "maren-kest", "council-coat", { kind: "scene", productionId: PRODUCTION, sceneId: "sc_99" }), /is gone/);
    const before = await sceneOnDisk(store);
    await applySceneCommand(store, {
      productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      command: { kind: "edit-scene", cast: { "maren-kest": { added: CLOCK() } } },
    });
    const remove = { kind: "edit-scene" as const, cast: { "maren-kest": null } };
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version + 1, command: remove });
    const looks = (await readKit(store, "maren-kest"))!.kit.looks ?? [];
    assert.deepEqual(looks.map((look) => [look.id, look.attachedTo]), [["council-coat", undefined]], "the look stays; only its attachment to this scene goes");
    // The release rode in the scene's own commit (codex round 1): one version cut, not two.
    assert.equal((await sceneOnDisk(store)).version, before.version + 2);
  });

  it("changing the place releases the old location's plate in the same commit (SPEC-044 R-19; codex round 1)", async () => {
    const { store } = await open();
    await acceptCharacterLook(store, "the-vigil", { id: "door", file: "looks/door.png", kind: "view", prompt: "From the door",
      takeId: "tk_01J8E0000000000000000000T4", artDirectionVersion: 3 });
    await attachCharacterLook(store, "the-vigil", "door", { kind: "scene", productionId: PRODUCTION, sceneId: SCENE_ID });
    const before = await sceneOnDisk(store);
    assert.equal(before.inherits?.location, "the-vigil");
    // A field the command does not name keeps its value, and keeps its plate with it.
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
      command: { kind: "edit-scene", inherits: { timeOfDay: "dusk" } } });
    assert.deepEqual((await readKit(store, "the-vigil"))!.kit.looks?.map((look) => [look.id, look.attachedTo?.kind]), [["door", "scene"]]);
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version + 1,
      command: { kind: "edit-scene", inherits: { location: "the-saltmarket" } } });
    assert.equal((await sceneOnDisk(store)).inherits?.location, "the-saltmarket");
    assert.deepEqual((await readKit(store, "the-vigil"))!.kit.looks?.map((look) => [look.id, look.attachedTo]), [["door", undefined]], "the old place holds no claim on this scene");
  });

  it("refuses a read the production does not hold, or a member who is no character, writing nothing (codex rounds 1 and 2)", async () => {
    const { store } = await open();
    const before = await sceneOnDisk(store);
    await assert.rejects(
      applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
        command: { kind: "edit-scene", cast: { "the-vigil": { added: CLOCK() } } } }),
      /not a character/,
    );
    await assert.rejects(
      applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID, baseVersion: before.version,
        command: { kind: "edit-scene", cast: { "maren-kest": { added: CLOCK(), voice: { kind: "performance", performanceId: "pf_01J8E0000000000000000000P9", hash: `sha256:${"9".repeat(64)}` } } } } }),
      /not in this production/,
    );
    assert.equal((await sceneOnDisk(store)).version, before.version);
  });
});

for (const action of ["remove", "rename", "clear-group", "clear-blocking"] as const)
it(`refuses ${action} shared blocking that would strand another shot's camera (#1105)`, async () => {
  const { dir, store } = await open();
  const before = await sceneOnDisk(store);
  const [first, second] = orderedShots(before);
  assert.ok(first && second);
  const shared = { cast: [], sets: [{ name: "Cart", group: "cart", x: 0, z: 0, w: 1, h: 1, d: 1 }] };
  await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID,
    baseVersion: before.version, command: { kind: "edit-stage", shotId: first.id, blocking: shared,
      staging: { keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0], anchor: "cart" }] } } });
  const staged = await sceneOnDisk(store);
  const print = await worldPrint(dir);
  const blocking = action === "clear-blocking" ? null : { ...shared, sets: action === "remove" ? []
    : shared.sets.map(set => ({ ...set, group: action === "rename" ? "wagon" : undefined })) };
  await assert.rejects(applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID,
    baseVersion: staged.version, command: { kind: "edit-stage", shotId: second.id, blocking } }),
    new RegExp(`shot ${first.number}`, "i"));
  assert.equal(await worldPrint(dir), print, "a refused shared edit writes nothing");
  if (action === "remove") {
    // A complete shot override does not inherit the scene group being removed.
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID,
      baseVersion: staged.version, command: { kind: "edit-stage", shotId: first.id, blocking,
        staging: { cast: [], sets: shared.sets, keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0], anchor: "cart" }] } } });
    const privateScene = await sceneOnDisk(store);
    assert.equal(privateScene.blocking?.sets.length, 0);
    orderedShots(privateScene)[0]!.staging!.keys[0]!.anchor = "missing-private-group";
      privateScene.version += 1;
    await writeFile(join(dir, "productions", PRODUCTION, "scenes", `${SCENE}.json`), JSON.stringify(privateScene));
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID,
      baseVersion: privateScene.version, command: { kind: "edit-stage", shotId: second.id,
        blocking: { cast: [{ sheetId: "maren-kest", x: 1, z: 0 }], sets: [] } } });
    assert.equal(orderedShots(await sceneOnDisk(store))[0]!.staging!.keys[0]!.anchor, "missing-private-group",
      "unrelated invalid private staging does not block shared editing or get rewritten");
  }
});

describe("a scene's board target fences the builds that cannot read it (SPEC-035 R-4)", () => {
  it("raises the world with the first target written, and not for a hand seam or a cleared target", async () => {
    const { store } = await open();
    const base = { productionId: PRODUCTION, sceneFile: SCENE, sceneId: SCENE_ID };
    const first = await sceneOnDisk(store);
    await applySceneCommand(store, { ...base, baseVersion: first.version,
      command: { kind: "set-board-override", shotId: shotIds(first)[2]!, override: "split" } });
    assert.ok(store.getBundle().meta.schemaVersion < BOARD_TARGET_SCHEMA_VERSION, "a hand seam is a field every build reads");

    await applySceneCommand(store, { ...base, baseVersion: (await sceneOnDisk(store)).version,
      command: { kind: "set-board-target", targetSec: 10 } });
    const aimed = await sceneOnDisk(store);
    assert.equal(aimed.boards?.targetSec, 10);
    assert.equal(store.getBundle().meta.schemaVersion, BOARD_TARGET_SCHEMA_VERSION);
    assert.ok(BOARD_TARGET_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");

    await applySceneCommand(store, { ...base, baseVersion: aimed.version, command: { kind: "set-board-target", targetSec: null } });
    assert.equal((await sceneOnDisk(store)).boards?.targetSec, undefined);
    assert.equal(store.getBundle().meta.schemaVersion, BOARD_TARGET_SCHEMA_VERSION, "a world is never lowered");
  });
});
