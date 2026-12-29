import assert from "node:assert/strict";
import { it } from "node:test";
import { readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  applyTimelineCommands, audioGainDbAt, buildFfmpegArgs, buildRenderPlan, detachAudioCommands, effectiveAudioRole,
  assembleSceneCommands, migrateLegacyCut, sceneAssemblyDigest, seedFirstPictureTimeline,
  mediaPlacementCommands, orderedShots, seedEmptyPictureTimeline, storyTimelineFingerprint, type ProductionBundle,
} from "@arke-studio/contracts";
import { createHash } from "node:crypto";
import { acceptTake, setTrim } from "../../src/takes/review.js";
import { importEditorMedia } from "../../src/productions/editor-import.js";
import { fileArtifact } from "../../src/artifacts/filing.js";
import { assembleTimelineScene, applyTimelineCommand } from "../../src/productions/timeline.js";
import { createProduction } from "../../src/productions/ops.js";
import { WorldStore } from "../../src/world/store.js";
import { MEDIA_HAS_VIDEO_SCHEMA_VERSION } from "../../src/world/commit.js";
import { makeTempWorld } from "../world/helpers.js";
import type { MediaProbe } from "../../src/media/probe.js";

const probe: MediaProbe = { async durationSec() { return 3; }, async info() { return { durationSec: 3, hasAudio: true }; } };
function saved(production: ProductionBundle) {
  assert.equal(production.timeline?.status, "ready");
  if (production.timeline?.status !== "ready") throw new Error("Missing timeline");
  return production.timeline.timeline;
}

it("imports a zero-scene film, detaches a trimmed video's sound, edits it independently, and reopens with durable undo", async t => {
  const dir = await makeTempWorld();
  let store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "Personal footage", medium: "video", frameRate: 24 });
  const production = () => store.getBundle().productions.find(p => p.meta.id === id)!;
  const first = join(dir, "first.mp4"), second = join(dir, "second.mp4");
  await writeFile(first, "first video"); await writeFile(second, "second video");
  assert.deepEqual(production().scenes, []);
  assert.deepEqual(await importEditorMedia(store, [first, second], {
    productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production()), destination: "append",
  }, { mediaProbe: probe, abandoned: () => false }), []);
  let timeline = saved(production());
  const picture = timeline.tracks.find(track => track.id === "tr_picture")!;
  assert.deepEqual(picture.clips.map(clip => [clip.startFrame, clip.durationFrames]), [[0, 72], [72, 72]]);
  assert.equal(timeline.library.length, 2);
  await unlink(first);
  const artifact = store.getBundle().artifacts.find(a => picture.clips[0]!.source.kind === "artifact" && a.id === picture.clips[0]!.source.artifactId)!;
  assert.equal(await readFile(join(dir, "artifacts", artifact.file), "utf8"), "first video");
  const write = async (commands: Parameters<typeof applyTimelineCommands>[1]) => applyTimelineCommand(store, id, {
    kind: "commands", commands, baseRevision: saved(production()).revision, sourceFingerprint: storyTimelineFingerprint(production()),
  });
  await write([{ kind: "trim", clipId: picture.clips[0]!.id, edge: "start", deltaFrames: 12 }]);
  await write([{ kind: "add-track", trackId: "tr_reserved", trackKind: "audio", name: "Reserved", defaultRole: "music" }]);
  await write([{ kind: "detach-audio", clipId: picture.clips[0]!.id, newClipId: "cl_detached", newTrack: true }]);
  timeline = saved(production());
  assert.equal(timeline.tracks.find(track => track.id === "tr_reserved")!.clips.length, 0);
  const detached = timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_detached")!;
  assert.deepEqual([detached.startFrame, detached.sourceInFrames, detached.durationFrames, detached.role], [12, 12, 60, "unspecified"]);
  assert.equal(timeline.tracks[0]!.clips[0]!.audio, "mute");
  assert.equal(detached.linkedClipId, undefined);
  const plan = () => buildRenderPlan({ production: production(), timeline: production().timeline!, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
  let rendered = plan(); assert.ok(rendered.ok);
  assert.equal(rendered.plan.audio.length, 2, "detached audio plus the second video's sound, with no doubled first video");
  assert.equal(rendered.plan.audio.find(audio => audio.clipId === "cl_detached")!.sourceInSec, .5);
  const beforeUndo = saved(production());
  await applyTimelineCommand(store, id, { kind: "undo", baseRevision: beforeUndo.revision });
  assert.equal(saved(production()).tracks.flatMap(track => track.clips).some(clip => clip.id === "cl_detached"), false);
  assert.equal(saved(production()).tracks[0]!.clips[0]!.audio, "keep");
  await applyTimelineCommand(store, id, { kind: "redo", baseRevision: saved(production()).revision });
  await write([{ kind: "split", clipId: "cl_detached", atFrame: 36, newClipId: "cl_sound-right" }]);
  await write([{ kind: "move-to-frame", clipId: "cl_sound-right", startFrame: 100 }, { kind: "trim", clipId: "cl_sound-right", edge: "end", deltaFrames: -12 }]);
  rendered = plan(); assert.ok(rendered.ok);
  const right = rendered.plan.audio.find(audio => audio.clipId === "cl_sound-right")!;
  assert.equal(right.sourceInSec, 1.5); assert.equal(right.startSec, 100 / 24); assert.equal(right.endSec, 124 / 24);
  assert.equal(saved(production()).tracks[0]!.clips[0]!.startFrame, 12, "sound edits leave picture fixed");
  const beforeClose = saved(production());
  await store.close(); store = await WorldStore.open(dir);
  assert.deepEqual(saved(production()), beforeClose);
  await applyTimelineCommand(store, id, { kind: "undo", baseRevision: saved(production()).revision });
  assert.equal(saved(production()).tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_sound-right")!.startFrame, 36);
});

it("files an mp4 that carries only sound as audio, so Import media lands it on a sound lane", async t => {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "A song and a film", medium: "video", frameRate: 24 });
  const production = () => store.getBundle().productions.find(p => p.meta.id === id)!;
  const song = join(dir, "song.mp4"), film = join(dir, "film.mp4");
  await writeFile(song, "aac in an mp4 box"); await writeFile(film, "a real film");
  // The container says video for both; only the probe can tell them apart. (Matched on the
  // filename: the fixture world's own path contains "song".)
  const byStream: MediaProbe = {
    async durationSec() { return 3; },
    async info(path) { return { durationSec: 3, hasAudio: true, hasVideo: !path.endsWith("song.mp4") }; },
  };
  assert.deepEqual(await importEditorMedia(store, [song, film], {
    productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production()), destination: "append",
  }, { mediaProbe: byStream, abandoned: () => false }), []);
  const kinds = Object.fromEntries(store.getBundle().artifacts.filter(a => a.file.endsWith(".mp4")).map(a => [a.file, a.kind]));
  assert.deepEqual(kinds, { "song.mp4": "audio", "film.mp4": "video" });
  const timeline = saved(production());
  const picture = timeline.tracks.find(track => track.id === "tr_picture")!;
  const sound = timeline.tracks.find(track => track.kind === "audio")!;
  assert.deepEqual(picture.clips.map(clip => clip.source.label), ["film.mp4"], "the film is the picture");
  assert.deepEqual(sound.clips.map(clip => [clip.source.label, clip.startFrame, clip.durationFrames, clip.gainDb]), [["song.mp4", 0, 72, 0]]);
  // Dropped at a frame on the Picture track, the same song is refused as sound rather than placed as a black picture.
  const dropped = await importEditorMedia(store, [song], {
    productionId: id, baseRevision: timeline.revision, sourceFingerprint: storyTimelineFingerprint(production()), destination: 12,
  }, { mediaProbe: byStream, abandoned: () => false });
  assert.equal(dropped.length, 1);
  assert.match(dropped[0]!.reason, /has no picture/);
  assert.equal(saved(production()).revision, timeline.revision, "a refused drop writes nothing");
  // The measurement is a strict field an older build cannot parse, so the world is fenced past it.
  assert.equal(store.getBundle().meta.schemaVersion, MEDIA_HAS_VIDEO_SCHEMA_VERSION, "hasVideo fences the world");
  // An artifact filed before anyone could measure it follows a later measurement only while
  // nothing plays it. Placed on a Picture track, its kind stands: a Picture clip citing something
  // that became audio is a render plan refused. In the Library alone, it follows the measurement.
  const narrow: MediaProbe = { async durationSec() { return 3; } };
  const shelve = async (name: string, probe: MediaProbe) => {
    const path = join(dir, name);
    await writeFile(path, `filed as ${name}`);
    assert.deepEqual(await importEditorMedia(store, [path], {
      productionId: id, baseRevision: saved(production()).revision, sourceFingerprint: storyTimelineFingerprint(production()), destination: "library",
    }, { mediaProbe: probe, abandoned: () => false }), []);
    return store.getBundle().artifacts.find(a => a.file === name)!;
  };
  const placed = await shelve("old-song.mp4", narrow), loose = await shelve("loose-song.mp4", narrow);
  assert.deepEqual([placed.kind, placed.mediaInfo, loose.kind, loose.mediaInfo], ["video", undefined, "video", undefined]);
  await applyTimelineCommand(store, id, {
    kind: "commands", baseRevision: saved(production()).revision, sourceFingerprint: storyTimelineFingerprint(production()),
    commands: [{ kind: "place", trackId: "tr_picture", clip: {
      id: "cl_old", startFrame: 72, durationFrames: 48, sourceInFrames: 0, audio: "keep",
      source: { kind: "artifact", artifactId: placed.id, label: "old-song.mp4" },
    } }],
  });
  await shelve("old-song.mp4", byStream); await shelve("loose-song.mp4", byStream);
  const after = (name: string) => { const a = store.getBundle().artifacts.find(a => a.file === name)!; return [a.kind, a.mediaInfo?.hasVideo]; };
  assert.deepEqual(after("old-song.mp4"), ["video", false], "measured on re-filing, but placed, so the kind it was filed with stands");
  assert.deepEqual(after("loose-song.mp4"), ["audio", false], "measured on re-filing and played by nothing, so the kind follows");
  // Filing itself hands back the measured record, so a surface that never re-reads the bundle
  // (the attach chip, a folder import's report) still says what is on disk.
  const direct = join(dir, "another-song.mp4");
  await writeFile(direct, "a third song");
  const filed = await fileArtifact(store, { sourcePath: direct, production: null, mediaProbe: byStream, abandoned: () => false });
  assert.equal(filed.outcome, "filed");
  if (filed.outcome !== "filed") throw new Error("unreachable");
  assert.deepEqual([filed.artifact.kind, filed.artifact.mediaInfo?.hasVideo], ["audio", false]);
});

it("preserves filed media on a stale import and reports partial filing without changing prior clips", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "Import fences", medium: "video" });
  const p = () => store.getBundle().productions.find(p => p.meta.id === id)!;
  const source = join(dir, "clip.mp4"); await writeFile(source, "video");
  const editor = { productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), destination: "append" as const };
  let changed = false;
  const competing: MediaProbe = { ...probe, async info() {
    if (!changed) {
      changed = true;
      await applyTimelineCommand(store, id, { kind: "commands", commands: [{ kind: "add-track", trackId: "tr_kept", trackKind: "audio", name: "Keep me" }],
        baseRevision: null, sourceFingerprint: editor.sourceFingerprint });
    }
    return { durationSec: 3, hasAudio: true };
  } };
  await assert.rejects(importEditorMedia(store, [source], editor, { mediaProbe: competing, abandoned: () => false }), /Files were saved.*timeline was unchanged/);
  assert.ok(saved(p()).tracks.some(track => track.id === "tr_kept"));
  assert.equal(saved(p()).library.length, 0);
  const filed = store.getBundle().artifacts.find(a => a.file.includes("clip.mp4"))!;
  assert.ok(filed);
  const failures = await importEditorMedia(store, [source, join(dir, "missing.mp4")], {
    ...editor, baseRevision: saved(p()).revision,
  }, { mediaProbe: probe, abandoned: () => false });
  assert.equal(failures.length, 1); assert.match(failures[0]!.reason, /missing/);
  assert.equal(saved(p()).library[0]!.kind, "artifact");
  assert.equal(store.getBundle().artifacts.filter(a => a.id === filed.id).length, 1, "reimport deduplicates");
  const revision = saved(p()).revision;
  await importEditorMedia(store, [], { ...editor, baseRevision: revision }, { mediaProbe: probe, abandoned: () => false });
  assert.equal(saved(p()).revision, revision, "cancel/no selection writes nothing");
});


it("detaches the live accepted take and selection trim even when the renderer's timeline revision is current", async t => {
  const dir = await makeTempWorld();
  const firstId = "tk_01J8F0000000000000000000B2", nextId = "tk_01J8F0000000000000000000B3";
  const takesDir = join(dir, "productions", "saltlight", "takes");
  const first = JSON.parse(await readFile(join(takesDir, firstId, "take.json"), "utf8"));
  for (const id of [firstId, nextId]) {
    const folder = join(takesDir, id), bytes = Buffer.from(id);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "take.json"), JSON.stringify({ ...first, id }));
    await writeFile(join(folder, "clip.mp4"), bytes);
    await writeFile(join(folder, "media-info.json"), JSON.stringify({ sourceHash: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      mediaInfo: { durationSec: 6, hasAudio: true }, probedAt: "2026-09-06T00:00:00Z" }));
  }
  const store = await WorldStore.open(dir); t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  await applyTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_live", startFrame: 0, durationFrames: 24, sourceInFrames: 0,
      source: { kind: "shot", shotId: "sh_12", sceneNumber: 1, shotNumber: 2, label: "Live shot" }, audio: "keep" } },
  ] });
  const stale = p(), revision = saved(stale).revision;
  assert.doesNotThrow(() => detachAudioCommands(stale, saved(stale), store.getBundle().artifacts, "cl_live", "cl_preview"));
  await acceptTake(store, p(), { takeId: nextId, shotId: "sh_12", by: "user" });
  await setTrim(store, p(), { shotId: "sh_12", trimInSec: .213 });
  assert.equal(saved(p()).revision, revision, "selection changes have no timeline revision fence");
  await applyTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: revision, sourceFingerprint: storyTimelineFingerprint(stale),
    commands: [{ kind: "detach-audio", clipId: "cl_live", newClipId: "cl_current-sound" }] });
  const timeline = saved(p()), sound = timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_current-sound")!;
  assert.deepEqual(sound.source, { kind: "take", takeId: nextId, label: "Live shot", offsetSec: .213 });
  assert.equal(timeline.tracks[0]!.clips[0]!.audio, "mute");
  await applyTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: timeline.revision });
  assert.equal(saved(p()).tracks[0]!.clips[0]!.audio, "keep");
  assert.equal(saved(p()).tracks.flatMap(track => track.clips).some(clip => clip.id === sound.id), false);
});

it("remeasures an unmeasured duplicate with a changed extension before appending it", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "Remeasure", medium: "video", frameRate: 24 });
  const p = () => store.getBundle().productions.find(production => production.meta.id === id)!;
  const source = join(dir, "unmeasured.mp4"); await writeFile(source, "once unavailable");
  const editor = { productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), destination: "library" as const };
  await importEditorMedia(store, [source], editor, { abandoned: () => false });
  const libraryId = saved(p()).library[0]!;
  const renamed = join(dir, "renamed.txt"); await writeFile(renamed, "once unavailable");
  let probes = 0;
  await importEditorMedia(store, [renamed], { ...editor, baseRevision: saved(p()).revision, destination: "append" }, {
    abandoned: () => false, mediaProbe: { ...probe, async info() { probes++; return { durationSec: 3, hasAudio: true }; } },
  });
  assert.equal(probes, 1);
  assert.equal(saved(p()).tracks[0]!.clips[0]!.durationFrames, 72);
  assert.deepEqual(saved(p()).library, [libraryId], "reuse the same artifact identity");
});

it("plans imports after legacy cut migration reserves its audio track ids", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  const artifact = store.getBundle().artifacts.find(item => item.kind === "audio")!; assert.ok(artifact);
  await store.commit({ kind: "test-cut", source: "test", files: [{ path: "productions/saltlight/cut.json", action: "create", baseHash: null,
    content: JSON.stringify({ audio: [
      { kind: "score", label: "Existing score", entries: [{ artifactId: artifact.id }] },
      { kind: "ambience", label: "Existing ambience", entries: [{ artifactId: artifact.id }] },
    ], overlays: [] }) }] });
  const source = join(dir, "new.wav"); await writeFile(source, "new sound");
  await importEditorMedia(store, [source], { productionId: "saltlight", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), destination: "append" },
    { mediaProbe: probe, abandoned: () => false });
  const timeline = saved(p());
  assert.equal(timeline.migratedCut, true);
  assert.deepEqual(timeline.tracks.filter(track => track.id.startsWith("tr_audio-")).map(track => [track.id, track.name, track.clips.length]),
    [["tr_audio-0", "Existing score", 1], ["tr_audio-1", "Existing ambience", 1], ["tr_audio-2", "Audio 2", 1]]);
});

it("applies a reviewed layout on the first write of a legacy Cut and can undo it (#3822)", async t => {
  const store = await WorldStore.open(await makeTempWorld());
  t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  const artifact = store.getBundle().artifacts.find(item => item.kind === "audio")!;
  await store.commit({ kind: "test-cut", source: "test", files: [{ path: "productions/saltlight/cut.json", action: "create", baseHash: null,
    content: JSON.stringify({ audio: [{ kind: "score", label: "Existing score", entries: [{ artifactId: artifact.id }] }], overlays: [] }) }] });
  const artifacts = store.getBundle().artifacts;
  const timeline = migrateLegacyCut(seedFirstPictureTimeline(p()), p(), artifacts).timeline;
  const sceneId = "sc_02";
  const plan = assembleSceneCommands({ production: p(), timeline, sceneId, artifacts, again: true });
  if ("refused" in plan) assert.fail(plan.refused);
  const digest = sceneAssemblyDigest(p(), timeline, sceneId, plan);
  const apply = (hash: string) => assembleTimelineScene(store, "saltlight", sceneId,
    { baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()) }, true, hash);
  await assert.rejects(apply("stale"), /layout changed/);
  assert.notEqual(p().timeline?.status, "ready");
  await apply(digest);
  assert.equal(saved(p()).migratedCut, true);
  await applyTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: saved(p()).revision });
  assert.deepEqual(saved(p()).tracks, timeline.tracks);
});

it("checks the reviewed replacement before applying one undoable scene layout (#3822)", async t => {
  const store = await WorldStore.open(await makeTempWorld());
  t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  const sceneId = "sc_02";
  const fence = () => ({ baseRevision: saved(p()).revision, sourceFingerprint: storyTimelineFingerprint(p()) });
  await assembleTimelineScene(store, "saltlight", sceneId, { baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()) });
  const shot = saved(p()).tracks.flatMap(track => track.clips).find(clip => clip.source.kind === "shot")!;
  await applyTimelineCommand(store, "saltlight", { kind: "commands", ...fence(),
    commands: [{ kind: "picture-fade", clipId: shot.id, inFrames: 2 }] });
  const before = structuredClone(saved(p()));
  const plan = assembleSceneCommands({ production: p(), timeline: before, sceneId, artifacts: store.getBundle().artifacts, again: true });
  if ("refused" in plan) assert.fail(plan.refused);
  const digest = sceneAssemblyDigest(p(), before, sceneId, plan);
  const different = structuredClone(plan);
  const placement = different.commands.find(command => command.kind === "place")!;
  placement.clip.source.label = "A different label";
  const wrong = sceneAssemblyDigest(p(), before, sceneId, different);
  const apply = (hash: string) => assembleTimelineScene(store, "saltlight", sceneId, fence(), true, hash);
  await assert.rejects(apply(wrong), /layout changed/);
  assert.deepEqual(saved(p()), before);
  await apply(digest);
  assert.equal(saved(p()).revision, before.revision + 1);
  await assert.rejects(apply(digest), /layout changed/);
  await applyTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: saved(p()).revision });
  assert.deepEqual(saved(p()).tracks, before.tracks);
});

it("refuses a pending Lay out after episode order changes without a Cut edit (#3834)", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  const path = "productions/saltlight/episodes/first.json";
  const episode = { id: "ep_first", version: 1, order: 1, title: "Departure", scenes: ["sc_02", "sc_04"] };
  const content = JSON.stringify(episode);
  await store.commit({ kind: "episode-edit", source: "user", files: [{ path, action: "create", baseHash: null, content }] });
  await assembleTimelineScene(store, "saltlight", "sc_02", { baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()) });
  const previous = structuredClone(saved(p()));
  const fence = { baseRevision: previous.revision, sourceFingerprint: storyTimelineFingerprint(p()) };
  await store.commit({ kind: "episode-edit", source: "user", files: [{ path, action: "replace",
    baseHash: "sha256:" + createHash("sha256").update(await readFile(join(dir, path))).digest("hex"),
    content: JSON.stringify({ ...episode, version: 2, scenes: ["sc_04", "sc_02"] }) }] });
  const place = (sourceFingerprint: string) => assembleTimelineScene(store, "saltlight", "sc_04", { ...fence, sourceFingerprint });
  await assert.rejects(place(fence.sourceFingerprint), /order changed/);
  assert.deepEqual(saved(p()), previous);
  await place(storyTimelineFingerprint(p()));
  const first = saved(p()).tracks[0]!.clips.find(clip => clip.startFrame === 0)!;
  assert.ok(first.source.kind === "shot" && first.source.sceneNumber === 4);
});

it("assembles a scene after migrating an older saved timeline's audio lanes", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const p = () => store.getBundle().productions.find(production => production.meta.id === "saltlight")!;
  const scene = p().scenes[0]!;
  const source = join(dir, "scene-bed.wav"); await writeFile(source, "scene bed");
  const filed = await fileArtifact(store, { sourcePath: source, links: [scene.id], production: null, mediaProbe: probe });
  assert.ok(filed.outcome === "filed");
  const timeline = seedEmptyPictureTimeline(p());
  await store.commit({ kind: "test-legacy", source: "test", files: [
    { path: "productions/saltlight/timeline.json", action: "create", baseHash: null, content: JSON.stringify(timeline) },
    { path: "productions/saltlight/cut.json", action: "create", baseHash: null, content: JSON.stringify({ overlays: [], audio: [
      { kind: "score", label: "Score", entries: [{ artifactId: filed.artifact.id }] },
      { kind: "ambience", label: "Ambience", entries: [{ artifactId: filed.artifact.id }] },
    ] }) },
  ] });
  await assembleTimelineScene(store, "saltlight", scene.id, { baseRevision: 0, sourceFingerprint: storyTimelineFingerprint(p()) });
  const assembled = saved(p());
  assert.equal(assembled.migratedCut, true);
  assert.equal(assembled.tracks.find(track => track.id === "tr_audio-1")!.name, "Ambience");
  assert.equal(assembled.tracks.find(track => track.id === "tr_audio-2")!.clips[0]!.role, "ambience");
  assert.equal(assembled.tracks[0]!.clips.length, orderedShots(scene).length);
  await applyTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: assembled.revision });
  assert.equal(saved(p()).tracks.some(track => track.id === "tr_audio-2"), false);
  assert.equal(saved(p()).tracks.find(track => track.id === "tr_audio-1")!.clips.length, 1, "undo retains the migrated legacy mix");
});

it("imports into a saved base Picture track with a custom identity", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "Custom picture", medium: "video", frameRate: 24 });
  const p = () => store.getBundle().productions.find(production => production.meta.id === id)!;
  const timeline = seedEmptyPictureTimeline(p()); timeline.tracks[0]!.id = "tr_custom-picture";
  await store.commit({ kind: "test-timeline", source: "test", files: [{ path: `productions/${id}/timeline.json`, action: "create", baseHash: null, content: JSON.stringify(timeline) }] });
  const video = join(dir, "custom.mp4"); await writeFile(video, "custom track video");
  await importEditorMedia(store, [video], { productionId: id, baseRevision: 0, sourceFingerprint: storyTimelineFingerprint(p()), destination: "append" },
    { mediaProbe: probe, abandoned: () => false });
  assert.equal(saved(p()).tracks[0]!.id, "tr_custom-picture");
  assert.equal(saved(p()).tracks[0]!.clips[0]!.durationFrames, 72);
  const result = buildRenderPlan({ production: p(), timeline: p().timeline, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(result.ok); assert.equal(result.plan.totalSec, 3);
});

it("reports non-media and wrong-lane drops by index while placing compatible files", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const id = await createProduction(store, { title: "Mixed selection", medium: "video", frameRate: 24 });
  const p = () => store.getBundle().productions.find(production => production.meta.id === id)!;
  const video = join(dir, "movie.mp4"), text = join(dir, "notes.txt"), audio = join(dir, "sound.wav"), broken = join(dir, "broken.mp4");
  await writeFile(video, "movie"); await writeFile(text, "notes"); await writeFile(audio, "sound"); await writeFile(broken, "unmeasurable");
  const failures = await importEditorMedia(store, [text, video, audio, broken, null], {
    productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), destination: 48,
  }, { mediaProbe: { ...probe, async info(path) { if (path.endsWith("broken.mp4")) throw new Error("Unreadable media"); return { durationSec: 3, hasAudio: true }; } }, abandoned: () => false });
  assert.deepEqual(failures.map(failure => failure.index), [0, 2, 3, 4]);
  assert.match(failures[2]!.reason, /measured duration/);
  assert.match(failures[3]!.reason, /File 5.*no local file/);
  assert.match(failures[0]!.reason, /no playable/); assert.match(failures[1]!.reason, /no picture/);
  assert.equal(saved(p()).tracks[0]!.clips[0]!.startFrame, 48);
  assert.equal(saved(p()).tracks.length, 1, "audio is not silently redirected onto another track");
  assert.equal(saved(p()).library.length, 1);
  const sound = store.getBundle().artifacts.find(artifact => artifact.kind === "audio" && artifact.file === "sound.wav")!;
  assert.throws(() => mediaPlacementCommands(saved(p()), [sound], 0, () => "cl_wrong"), /no picture/);
});

it("roles are per clip, track defaults affect future placements only, and legacy mixes remain meaningful", async t => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const p = store.getBundle().productions[0]!;
  let timeline = seedEmptyPictureTimeline(p);
  const source = { kind: "artifact" as const, artifactId: "ar_01J8G0000000000000000R1", label: "sound.wav" };
  // Use a filed id from the fixture so the schema and renderer see the same identity.
  source.artifactId = store.getBundle().artifacts[0]!.id;
  timeline = applyTimelineCommands(timeline, [
    { kind: "add-track", trackId: "tr_audio", trackKind: "audio", name: "Audio 1" },
    { kind: "place", trackId: "tr_audio", clip: { id: "cl_neutral", startFrame: 0, durationFrames: 24, sourceInFrames: 0, source } },
    { kind: "set-track", trackId: "tr_audio", defaultRole: "music" },
    { kind: "place", trackId: "tr_audio", clip: { id: "cl_music", startFrame: 24, durationFrames: 24, sourceInFrames: 0, source } },
    { kind: "place", trackId: "tr_audio", clip: { id: "cl_override", startFrame: 48, durationFrames: 24, sourceInFrames: 0, source, role: "dialogue" } },
  ]);
  const track = timeline.tracks[1]!;
  assert.deepEqual(track.clips.map(clip => effectiveAudioRole(track, clip)), ["unspecified", "music", "dialogue"]);
  assert.equal(effectiveAudioRole({ kind: "music" }, { source }), "music", "legacy sources preserve their track's mix role");
  const mix = { mix: timeline.mix, speech: [{ startSec: 0, endSec: 2 }] };
  assert.equal(audioGainDbAt(mix, { gainDb: 0, role: "unspecified" }, 1), 0);
  assert.equal(audioGainDbAt(mix, { gainDb: 0, role: "music" }, 1), -9);
  assert.throws(() => mediaPlacementCommands(timeline, [{ ...store.getBundle().artifacts[0]!, kind: "video", mediaInfo: undefined }], "append", () => "cl_unknown"), /measured duration/);
});

it("encodes and decodes imported footage with detached, independently edited audio", { skip: !process.env.ARKE_TEST_FFMPEG }, async t => {
  const run = promisify(execFile), ffmpeg = process.env.ARKE_TEST_FFMPEG!;
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); t.after(() => store.close());
  const first = join(dir, "first.mp4"), second = join(dir, "second.mp4");
  for (const [index, path] of [first, second].entries()) {
    await run(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${index ? "blue" : "red"}:s=320x180:r=24:d=3`,
      "-f", "lavfi", "-i", `sine=frequency=${index ? 880 : 440}:duration=3`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path], { timeout: 30000 });
  }
  const id = await createProduction(store, { title: "Native export", medium: "video", frameRate: 24 });
  const p = () => store.getBundle().productions.find(production => production.meta.id === id)!;
  await importEditorMedia(store, [first, second], {
    productionId: id, baseRevision: null, sourceFingerprint: storyTimelineFingerprint(p()), destination: "append",
  }, { mediaProbe: probe, abandoned: () => false });
  const write = async (commands: Parameters<typeof applyTimelineCommands>[1]) => applyTimelineCommand(store, id, {
    kind: "commands", commands, baseRevision: saved(p()).revision, sourceFingerprint: storyTimelineFingerprint(p()),
  });
  const picture = saved(p()).tracks[0]!.clips[0]!;
  await write([{ kind: "trim", clipId: picture.id, edge: "start", deltaFrames: 12 }]);
  await write([{ kind: "detach-audio", clipId: picture.id, newClipId: "cl_sound" }]);
  await write([{ kind: "split", clipId: "cl_sound", atFrame: 36, newClipId: "cl_sound-right" }]);
  await write([{ kind: "move-to-frame", clipId: "cl_sound-right", startFrame: 100 }, { kind: "trim", clipId: "cl_sound-right", edge: "end", deltaFrames: -12 }]);
  await unlink(first); await unlink(second);
  const result = buildRenderPlan({ production: p(), timeline: p().timeline!, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(result.ok); assert.equal(result.plan.totalSec, 6);
  const output = join(dir, "edited.mp4");
  await run(ffmpeg, ["-v", "error", ...buildFfmpegArgs(result.plan, dir, output, "unused.ttf")], { timeout: 60000, maxBuffer: 1024 * 1024 });
  assert.ok((await readFile(output)).length > 1000);
  await run(ffmpeg, ["-v", "error", "-i", output, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], { timeout: 30000 });
});
