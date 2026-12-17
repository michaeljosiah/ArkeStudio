import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ProductionTimelineSchema, storyTimelineFingerprint, type TimelineCommand } from "@arke-studio/contracts";
import { previewProductionEditorRequest } from "../../src/productions/editor-requests.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { carriesMasterLoudness } from "../../src/productions/timeline-record.js";
import { exportReceiptSummary } from "../../src/takes/export.js";
import { EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A master's loudness target on the coordinator (SPEC-038 R-107 – R-110): the world is raised in the
 * write that first holds a target, a target taken away does not lower it, Arke may ask for one, and
 * the export's receipt says what the master reached.
 */

const AT = "2026-12-17T12:00:00.000Z", PRODUCTION = "saltlight", relativeTimeline = `productions/${PRODUCTION}/timeline.json`;

async function opened() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 96, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } }] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[]) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: (await read()).revision,
    sourceFingerprint: storyTimelineFingerprint(production), commands });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  return { store, raw, read, send, version };
}

test("the first target raises the world in the write that holds it, and taking it away does not lower it", async () => {
  const { store, raw, read, send, version } = await opened();
  assert.equal(carriesMasterLoudness(await raw()), false);
  assert.ok(await version() < EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION);
  await send([{ kind: "set-mix", mix: { targetLufs: -16 } }]);
  assert.equal((await read()).mix.targetLufs, -16);
  assert.equal(await version(), EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  const lines = (await readFile(join(store.dir, "changes.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const raised = lines.find(line => line.entity === "world" && line.toVersion === EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION);
  const written = lines.filter(line => line.path === relativeTimeline).at(-1);
  assert.ok(written && raised);
  assert.equal(written.commitId, raised.commitId, "an older build never sees the target without the boundary");
  await send([{ kind: "set-mix", mix: { targetLufs: null } }]);
  assert.equal("targetLufs" in (await read()).mix, false);
  assert.equal(carriesMasterLoudness(await raw()), true, "Undo still holds the target");
  assert.equal(await version(), EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION);
});

test("Arke's request can set the master's target, and a preview writes nothing", async () => {
  const { store, raw, version } = await opened(), before = await raw();
  const preview = previewProductionEditorRequest(store, PRODUCTION, { summary: "Bring the film to −16 LUFS", commands: [{ kind: "set-mix", mix: { targetLufs: -16 } }] as never }, AT);
  assert.equal(preview.ok, true, preview.ok ? "" : preview.reason);
  assert.equal(await raw(), before);
  assert.ok(await version() < EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION);
});

test("the export's receipt says what the master reached before what its copy did", () => {
  assert.equal(exportReceiptSummary(undefined, undefined, { master: { targetLufs: -16, measuredLufs: -32.7, gainDb: 16.7, deliveredLufs: -16 } }),
    "The local production export completed. The mix was brought from −32.7 to −16 LUFS.");
  assert.equal(exportReceiptSummary(undefined, 30, { bytes: 3 * 1_048_576, master: { targetLufs: -24, measuredLufs: -10.2, gainDb: -13.8, deliveredLufs: -24 }, loudness: { measuredLufs: -24, gainDb: 4 } }),
    "The local production export completed. It came to 3.0 MB of 30 MB. The mix was brought from −10.2 to −24 LUFS. Its sound was brought from −24 to −20 LUFS.");
});
