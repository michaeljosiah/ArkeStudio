import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ProductionTimelineSchema, storyTimelineFingerprint, type ConversationId, type ModelEditorRequest, type TimelineCommand } from "@arke-studio/contracts";
import { decideEditorRequest, previewProductionEditorRequest, stageEditorRequests } from "../../src/productions/editor-requests.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "../../src/productions/timeline.js";
import { carriesPictureFraming } from "../../src/productions/timeline-record.js";
import { EDITOR_FRAMING_SCHEMA_VERSION, EDITOR_ROOM_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A clip reframed or mirrored and the film's letterbox, as the coordinator writes them (SPEC-038
 * R-67..R-75): the world is raised in the commit that first writes one, wherever the record holds
 * it, and an older Studio refuses the world by name rather than export the whole picture, unturned
 * and without its bars.
 */

const AT = "2026-11-29T12:00:00.000Z", PRODUCTION = "saltlight";
const relativeTimeline = `productions/${PRODUCTION}/timeline.json`, relativeRequests = `productions/${PRODUCTION}/editor-requests.json`;
const CLOSE = { zoom: 1.33, x: 1, y: 0 }, CHAPTER = { height: 0.0556 };

/** A still on the Picture track: a cut from before a clip could be reframed. */
async function placed() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!;
  const still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 96, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } }] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[]) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: (await read()).revision,
    sourceFingerprint: storyTimelineFingerprint(production), commands });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  const still0 = async () => (await read()).tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_still")!;
  return { store, raw, read, send, version, still: still0 };
}

test("the first reframe raises the world in the transaction that writes it, and Undo does not lower it", async () => {
  const { store, raw, read, send, version, still } = await placed();
  assert.equal(carriesPictureFraming(await raw()), false);
  assert.ok(await version() < EDITOR_FRAMING_SCHEMA_VERSION);
  assert.ok(EDITOR_FRAMING_SCHEMA_VERSION > EDITOR_ROOM_SCHEMA_VERSION, "a floor above the last of the Cut's sound");
  await send([{ kind: "set-clip-reframe", clipId: "cl_still", reframe: CLOSE }]);
  assert.deepEqual((await still()).reframe, CLOSE);
  assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_FRAMING_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  const lines = (await readFile(join(store.dir, "changes.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const raised = lines.find(line => line.entity === "world" && line.toVersion === EDITOR_FRAMING_SCHEMA_VERSION);
  const written = lines.filter(line => line.path === relativeTimeline).at(-1);
  assert.ok(written && raised);
  assert.equal(written.commitId, raised.commitId, "an older build never sees the reframe without the boundary");

  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.equal("reframe" in (await still()), false, "the picture is whole again");
  assert.equal(carriesPictureFraming(await raw()), true, "Redo still holds it");
  assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION);
});

test("a mirror and the letterbox raise it the same way, and a film with neither stays where it was", async () => {
  {
    const { raw, send, version, still } = await placed();
    // Other edits to the film's picture and sound are other floors.
    await send([{ kind: "set-picture-look", look: { grain: "light" } }, { kind: "set-mix", mix: { duckingDb: -12 } }]);
    assert.equal(carriesPictureFraming(await raw()), false);
    assert.ok(await version() < EDITOR_FRAMING_SCHEMA_VERSION);
    const before = await raw();
    await assert.rejects(send([{ kind: "set-clip-mirror", clipId: "cl_still", mirror: false }]), TimelineCommandRefused, "turning back a clip never turned is no edit");
    await assert.rejects(send([{ kind: "set-letterbox", letterbox: null }]), TimelineCommandRefused);
    assert.equal(await raw(), before, "and writes nothing");
    assert.ok(await version() < EDITOR_FRAMING_SCHEMA_VERSION);
    await send([{ kind: "set-clip-mirror", clipId: "cl_still", mirror: true }]);
    assert.equal((await still()).mirror, true);
    assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION);
  }
  const { read, send, version } = await placed();
  await send([{ kind: "set-letterbox", letterbox: CHAPTER }]);
  assert.deepEqual((await read()).letterbox, CHAPTER);
  assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION);
  await send([{ kind: "set-letterbox", letterbox: null }]);
  assert.equal("letterbox" in (await read()), false);
  assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION, "cleared, its Undo is still one an older Cut cannot read");
});

test("the floor is read from the record, from Undo and Redo, and from a command, and never from typed words", () => {
  const change = (before: unknown, after: unknown) => ({ kind: "change", label: "Reframe", clips: [{ trackId: "tr_picture", before, after }] });
  const carried: Array<[string, unknown]> = [
    ["a reframed clip", { tracks: [{ kind: "picture", clips: [{ id: "cl_a", reframe: CLOSE }] }] }],
    ["a mirrored clip", { tracks: [{ kind: "picture", clips: [{ id: "cl_a", mirror: true }] }] }],
    ["the letterbox", { tracks: [], letterbox: CHAPTER }],
    ["an Undo entry that reframed", { tracks: [], history: { undo: [change({ id: "cl_a" }, { id: "cl_a", reframe: CLOSE })], redo: [] } }],
    ["a Redo entry that cleared the bars", { tracks: [], history: { undo: [], redo: [{ kind: "change", label: "Clear the letterbox", clips: [], letterbox: { before: CHAPTER, after: null } }] } }],
    ["a request's reframe", { schemaVersion: 1, requests: [{ commands: [{ kind: "set-clip-reframe", clipId: "cl_a", reframe: null }] }] }],
    ["a request's mirror", { schemaVersion: 1, requests: [{ commands: [{ kind: "set-clip-mirror", clipId: "cl_a", mirror: false }] }] }],
    ["a request's letterbox", { schemaVersion: 1, requests: [{ commands: [{ kind: "set-letterbox", letterbox: null }] }] }],
  ];
  for (const [where, value] of carried) assert.equal(carriesPictureFraming(JSON.stringify(value)), true, where);
  const plain: Array<[string, unknown]> = [
    ["a still that moves", { tracks: [{ kind: "picture", clips: [{ id: "cl_a", motion: { kind: "push-in", amount: 0.08 } }] }] }],
    ["the look", { tracks: [], pictureLook: { grade: "film" } }],
    ["words that say it", { tracks: [{ kind: "picture", clips: [{ source: { kind: "text", text: "letterbox mirror reframe", label: "set-clip-reframe" } }] }] }],
    ["a summary that says it", { schemaVersion: 1, requests: [{ summary: "set-letterbox to 5.56% and mirror the car", commands: [{ kind: "set-mix", mix: { duckingDb: -6 } }] }] }],
  ];
  for (const [where, value] of plain) assert.equal(carriesPictureFraming(JSON.stringify(value)), false, where);
  assert.equal(carriesPictureFraming("not json"), false);
});

test("Arke's request carries all three: staging it raises the world, and Accept lands what the card showed", async () => {
  const { store, read, version, still } = await placed();
  const wanted: ModelEditorRequest = { summary: "Frame the still and letterbox the film", commands: [
    { kind: "set-clip-reframe", clipId: "cl_still", reframe: CLOSE }, { kind: "set-clip-mirror", clipId: "cl_still", mirror: true }, { kind: "set-letterbox", letterbox: CHAPTER }] };
  const preview = previewProductionEditorRequest(store, PRODUCTION, wanted, AT);
  if (!preview.ok) assert.fail(preview.reason);
  assert.deepEqual(preview.digest.changed, ["Still"]);
  assert.equal(preview.digest.letterbox, true);
  assert.match(preview.digest.effects.map(effect => effect.detail ?? "").join("\n"), /reframed 1\.33x from top right, mirrored/);
  assert.ok(await version() < EDITOR_FRAMING_SCHEMA_VERSION);
  const [request] = await stageEditorRequests(store, { conversationId: newId("cv") as ConversationId, entryContext: { kind: "production", productionId: PRODUCTION }, requests: [wanted], now: AT });
  assert.equal(carriesPictureFraming(await readFile(join(store.dir, relativeRequests), "utf8")), true);
  assert.equal(await version(), EDITOR_FRAMING_SCHEMA_VERSION, "a request waiting for its decision is kept from an older build too");
  await decideEditorRequest(store, { productionId: PRODUCTION, requestId: request!.id, decision: "accept", now: AT });
  assert.deepEqual([(await still()).reframe, (await still()).mirror, (await read()).letterbox], [CLOSE, true, CHAPTER]);
  // A clip that is not there is refused before a card, in the reducer's own words.
  assert.deepEqual(previewProductionEditorRequest(store, PRODUCTION, { summary: "Mirror it", commands: [{ kind: "set-clip-mirror", clipId: "cl_gone", mirror: true }] }, AT),
    { ok: false, reason: "Choose an existing picture clip" });
});
