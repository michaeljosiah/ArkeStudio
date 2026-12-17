import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ProductionTimelineSchema, storyTimelineFingerprint, type TimelineCommand } from "@arke-studio/contracts";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import { previewProductionEditorRequest } from "../../src/productions/editor-requests.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "../../src/productions/timeline.js";
import { carriesClipLoop } from "../../src/productions/timeline-record.js";
import { EDITOR_CLIP_LOOP_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A room's tone that loops, on the coordinator (SPEC-038 R-102 – R-106): the world is raised in the
 * write that first holds a loop, Undo does not lower it, Arke may ask for one, and a file whose
 * length was never measured is refused before anything is written.
 */

const AT = "2026-12-17T12:00:00.000Z", PRODUCTION = "saltlight", RATE = 16_000;
const relativeTimeline = `productions/${PRODUCTION}/timeline.json`;
const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** A still under twenty seconds of picture, and on a Room track a four-second room and a file never measured. */
async function placed() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const files = [{ name: "room", measured: true }, { name: "street", measured: false }]
    .map(file => ({ ...file, id: newId("ar"), bytes: writeSpeechWav({ rate: RATE, samples: new Float32Array(4 * RATE).fill(.01) }) }));
  await store.commit({ kind: "media-fixture", source: "test", files: files.flatMap(file => [
    { path: `artifacts/${file.name}.wav`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(file.bytes).toString("base64") },
    { path: `artifacts/${file.name}.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ id: file.id, kind: "audio", file: `${file.name}.wav`, hash: hash(file.bytes),
      links: [], origin: { by: "user" }, created: AT, ...(file.measured ? { mediaInfo: { durationSec: 4, hasAudio: true } } : {}) }) },
  ]) });
  const [room, street] = files as [typeof files[0], typeof files[0]];
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  const rate = production.meta.frameRate ?? 24;
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 20 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } },
    { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
    { kind: "place", trackId: "tr_room", clip: { id: "cl_room", startFrame: 0, durationFrames: 4 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: room.id, label: "room.wav" } } },
    { kind: "place", trackId: "tr_room", clip: { id: "cl_street", startFrame: 10 * rate, durationFrames: 4 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: street.id, label: "street.wav" } } }] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[]) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: (await read()).revision,
    sourceFingerprint: storyTimelineFingerprint(production), commands });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  const clip = async (id: string) => (await read()).tracks.flatMap(track => track.clips).find(row => row.id === id)!;
  return { store, rate, raw, read, send, version, clip };
}

test("the first loop raises the world in the write that holds it, runs past its file, and Undo does not lower the world", async () => {
  const { store, rate, raw, read, send, version, clip } = await placed();
  assert.equal(carriesClipLoop(await raw()), false);
  assert.ok(await version() < EDITOR_CLIP_LOOP_SCHEMA_VERSION);
  await assert.rejects(send([{ kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 4 * rate }]), TimelineCommandRefused);
  await send([{ kind: "set-clip-loop", clipId: "cl_room", loop: true }, { kind: "trim", clipId: "cl_room", edge: "end", deltaFrames: 6 * rate }]);
  const looped = await read();
  assert.deepEqual([(await clip("cl_room")).loop, (await clip("cl_room")).durationFrames], [true, 10 * rate], "ten seconds of a four-second room");
  assert.equal(await version(), EDITOR_CLIP_LOOP_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_CLIP_LOOP_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  const lines = (await readFile(join(store.dir, "changes.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const raised = lines.find(line => line.entity === "world" && line.toVersion === EDITOR_CLIP_LOOP_SCHEMA_VERSION);
  const written = lines.filter(line => line.path === relativeTimeline).at(-1);
  assert.ok(written && raised);
  assert.equal(written.commitId, raised.commitId, "an older build never sees the loop without the boundary");
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: looped.revision });
  assert.deepEqual([(await clip("cl_room")).loop, (await clip("cl_room")).durationFrames], [undefined, 4 * rate]);
  assert.equal(carriesClipLoop(await raw()), true, "Redo still holds the loop");
  assert.equal(await version(), EDITOR_CLIP_LOOP_SCHEMA_VERSION);
});

test("a file never measured, or a clip that is not a sound file, writes nothing and leaves the world where it was", async () => {
  const { raw, send, version } = await placed(), before = await raw();
  await assert.rejects(send([{ kind: "set-clip-loop", clipId: "cl_street", loop: true }]), /not measured, so it cannot loop/);
  await assert.rejects(send([{ kind: "set-clip-loop", clipId: "cl_still", loop: true }]), /Only a sound on an audio track loops/);
  assert.equal(await raw(), before);
  assert.ok(await version() < EDITOR_CLIP_LOOP_SCHEMA_VERSION);
});

test("Arke's request can loop a room, and its card says so; a file never measured is refused before a card", async () => {
  const { store, raw, version } = await placed(), before = await raw();
  const ask = (commands: TimelineCommand[]) => previewProductionEditorRequest(store, PRODUCTION, { summary: "Run the room under the scene", commands: commands as never }, AT);
  const preview = ask([{ kind: "set-clip-loop", clipId: "cl_room", loop: true }]);
  assert.equal(preview.ok, true, preview.ok ? "" : preview.reason);
  if (preview.ok) assert.match(preview.digest.effects[0]!.detail!, /frames 0-96, source 0-96 -> tr_room, frames 0-96, source 0-96, loops$/);
  assert.deepEqual(ask([{ kind: "set-clip-loop", clipId: "cl_street", loop: true }]), { ok: false, reason: "This sound's length is not measured, so it cannot loop" });
  assert.equal(await raw(), before, "a preview writes nothing");
  assert.ok(await version() < EDITOR_CLIP_LOOP_SCHEMA_VERSION);
});
