import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ProductionTimelineSchema, storyTimelineFingerprint, type TimelineCommand } from "@arke-studio/contracts";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { carriesSoundAnchor, carriesTemporaryTrack } from "../../src/productions/timeline-record.js";
import { EDITOR_SOUND_ANCHOR_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A sound that follows its picture on the coordinator (SPEC-043 R-23 – R-27): the world is raised in
 * the write that first holds an anchor, a picture moved carries its sound in the same revision, and
 * Undo puts both back without lowering the world.
 */

const AT = "2026-12-17T12:00:00.000Z", PRODUCTION = "saltlight", RATE = 16_000, relativeTimeline = `productions/${PRODUCTION}/timeline.json`;
const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** Two stills on Picture, and on Effects a sound spotted two seconds into the second. */
async function placed() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const id = newId("ar"), bytes = writeSpeechWav({ rate: RATE, samples: new Float32Array(RATE).fill(.01) });
  await store.commit({ kind: "media-fixture", source: "test", files: [
    { path: "artifacts/clink.wav", action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(bytes).toString("base64") },
    { path: "artifacts/clink.json", action: "create" as const, baseHash: null, content: JSON.stringify({ id, kind: "audio", file: "clink.wav", hash: hash(bytes), links: [], origin: { by: "user" }, created: AT,
      mediaInfo: { durationSec: 1, hasAudio: true } }) },
  ] });
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  const rate = production.meta.frameRate ?? 24;
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_one", startFrame: 0, durationFrames: 4 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "One" } } },
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_two", startFrame: 4 * rate, durationFrames: 4 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Two" } } },
    { kind: "add-track", trackId: "tr_fx", trackKind: "audio", name: "Effects" },
    { kind: "place", trackId: "tr_fx", clip: { id: "cl_clink", startFrame: 6 * rate, durationFrames: rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: id, label: "clink.wav" } } }] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[]) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: (await read()).revision,
    sourceFingerprint: storyTimelineFingerprint(production), commands });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  const at = async (clipId: string) => (await read()).tracks.flatMap(track => track.clips).find(clip => clip.id === clipId)?.startFrame;
  return { store, rate, raw, read, send, version, at };
}

test("marking sound temporary protects even an undone or cleared mark from older readers", async () => {
  const { store, read, send, version } = await placed();
  assert.ok(await version() < 202);
  await send([{ kind: "set-track", trackId: "tr_fx", temporary: true }]);
  assert.equal(await version(), 202);
  await assert.rejects(readWorldMeta(store.dir, { supports: 201 }), /newer Arke Studio/);
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.ok((await read()).tracks.every(track => !track.temporary));
  assert.ok(carriesTemporaryTrack(JSON.stringify((await read()).history.redo)));
  assert.equal(await version(), 202);
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "redo", baseRevision: (await read()).revision });
  await send([{ kind: "set-track", trackId: "tr_fx", temporary: false }]);
  assert.ok((await read()).tracks.every(track => !track.temporary));
  assert.ok(carriesTemporaryTrack(JSON.stringify((await read()).history.undo)));
  assert.ok(carriesTemporaryTrack(JSON.stringify({ kind: "set-track", trackId: "tr_fx", temporary: false })));
  assert.equal(carriesTemporaryTrack(JSON.stringify({ settings: { temporary: true } })), false);
  assert.equal(await version(), 202);
});

test("the first anchor raises the world in the write that holds it, and a moved picture carries its sound in one revision", async () => {
  const { store, rate, raw, read, send, version, at } = await placed();
  assert.equal(carriesSoundAnchor(await raw()), false);
  assert.ok(await version() < EDITOR_SOUND_ANCHOR_SCHEMA_VERSION);
  await send([{ kind: "anchor-sound", clipId: "cl_clink", to: "cl_two" }]);
  assert.equal(await version(), EDITOR_SOUND_ANCHOR_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_SOUND_ANCHOR_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  const lines = (await readFile(join(store.dir, "changes.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const raised = lines.find(line => line.entity === "world" && line.toVersion === EDITOR_SOUND_ANCHOR_SCHEMA_VERSION);
  const written = lines.filter(line => line.path === relativeTimeline).at(-1);
  assert.ok(written && raised);
  assert.equal(written.commitId, raised.commitId, "an older build never sees the anchor without the boundary");
  // The second still moves a scene later; its sound goes with it, two seconds in.
  const before = (await read()).revision;
  await send([{ kind: "move-to-frame", clipId: "cl_two", startFrame: 20 * rate }]);
  assert.deepEqual([await at("cl_two"), await at("cl_clink"), (await read()).revision], [20 * rate, 22 * rate, before + 1]);
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.deepEqual([await at("cl_two"), await at("cl_clink")], [4 * rate, 6 * rate], "one Undo puts both back");
  // Freed first, the sound stays where it is when its picture is deleted.
  await send([{ kind: "anchor-sound", clipId: "cl_clink", to: null }, { kind: "delete", clipId: "cl_two" }]);
  assert.equal(await at("cl_clink"), 6 * rate);
  assert.equal(carriesSoundAnchor(await raw()), true, "Undo still holds the anchor");
  assert.equal(await version(), EDITOR_SOUND_ANCHOR_SCHEMA_VERSION);
});
