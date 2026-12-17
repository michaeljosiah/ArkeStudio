import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { applyTimelineCommands, cutRangeFingerprint, filmDeliveryOptions, newId, productionExportFingerprint, seedEmptyPictureTimeline,
  type HarnessAdapter, type SubtitleOutputMode } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { readCompletedExports, recordCompletedExport } from "../../src/productions/export-receipts.js";
import { decodePng, encodePng, solidImage } from "../../src/references/png.js";
import { scanWorld } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { ConversationImages } from "../../src/world-chat/images.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { ConversationMediaInspection } from "../../src/world-chat/media-inspection.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { WorldChatStore, conversationDir } from "../../src/world-chat/store.js";
import { makeTempWorld } from "../world/helpers.js";

const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const when = "2026-12-09T12:00:00Z";
async function fixture(t: TestContext) {
  const world = await makeTempWorld(), production = (await scanWorld(world)).bundle.productions.find(p => p.meta.id === "saltlight")!;
  const timeline = applyTimelineCommands(seedEmptyPictureTimeline(production), [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_open", startFrame: 0, durationFrames: 48, sourceInFrames: 0, audio: "mute", source: { kind: "shot", shotId: "sh_04", sceneNumber: 2, shotNumber: 4, label: "The tables" } } },
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_close", startFrame: 48, durationFrames: 48, sourceInFrames: 0, audio: "mute", source: { kind: "shot", shotId: "sh_12", sceneNumber: 4, shotNumber: 12, label: "The verse" } } },
    { kind: "add-subtitle-track", trackId: "tr_en", name: "English", language: "en" },
    { kind: "add-subtitle-track", trackId: "tr_fr", name: "French", language: "fr" },
    { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_a", text: "The light.", speaker: "maren-kest", startFrame: 12, endFrame: 25 } },
    { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_b", text: "Now.", startFrame: 25, endFrame: 26 } },
    { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_c", text: "At the shore.", startFrame: 50, endFrame: 100 } },
    { kind: "add-cue", trackId: "tr_fr", cue: { id: "cu_d", text: "La lumière.", startFrame: 0, endFrame: 24 } },
  ]);
  await mkdir(join(world, "exports"), { recursive: true });
  const timelinePath = "productions/saltlight/timeline.json";
  await writeFile(join(world, timelinePath), JSON.stringify(timeline));
  const store = await WorldStore.open(world);
  t.after(() => store.close());
  const bundle = store.getBundle(), film = bundle.productions.find(p => p.meta.id === "saltlight")!;
  const fingerprint = productionExportFingerprint(bundle, film);
  async function file(id: string, mode?: SubtitleOutputMode, range?: { startFrame: number; endFrame: number }, episodeId?: string) {
    const output = `exports/${id}.mp4`;
    await writeFile(join(world, output), String(range ? (range.endFrame - range.startFrame) / 24 : episodeId ? 2 : 4));
    await recordCompletedExport(store, { id, output, worldId: store.worldId, productionId: "saltlight", status: "done", deliveryKind: "video", createdAt: when,
      sourceFingerprint: range ? cutRangeFingerprint(fingerprint, range) : fingerprint, ...(episodeId ? { episodeId } : {}),
      ...(mode === undefined ? {} : { filmDelivery: { timelineRevision: timeline.revision, options: filmDeliveryOptions("review-cut", { trackId: "tr_en", mode }) } }) });
  }
  const cv = newId("cv"), runId = newId("run"), log = new WorldChatStore(conversationDir(world, cv));
  await log.create(cv, when);
  await log.append({ type: "conversation.created", title: "Captions", entryContext: { kind: "production", productionId: "saltlight" } });
  const leases = new QueryLeaseRegistry(() => store.worldId);
  const lease = (productionId: string) => leases.mint({ worldId: store.worldId, conversationId: cv, productionId, runId });
  const allowed = { value: true }, calls: number[] = [], signal = new AbortController().signal;
  const adapter = { imageInput: true, imageInputForSession: () => true, imageDestinationForSession: () => ({ provider: "fixture", local: false }) } as unknown as HarnessAdapter;
  const images = new ConversationImages(store, leases, { adapter, allowed: async () => allowed.value, publish: async () => {} });
  images.start(runId, "session", signal);
  const duringFrame: { once?: () => Promise<void> } = {};
  const tools: AgentMediaTools = {
    version: async () => "fixture", probeVersion: async () => "fixture", audio: async () => { throw Error("no sound read"); },
    probe: async path => ({ durationSec: Number(await readFile(path, "utf8")), streams: [{ kind: "video", index: 0, codec: "fixture", width: 160, height: 90,
      frameRate: "24/1", durationSec: null, startTimeSec: 0 }] }),
    frame: async (_path, _stream, start, end) => {
      const index = Math.ceil(start * 24), sourceTimeSec = index / 24;
      assert.ok(sourceTimeSec < end);
      calls.push(index);
      if (duringFrame.once) { const callback = duringFrame.once; delete duringFrame.once; await callback(); }
      return { bytes: encodePng(solidImage(160, 90, [index, 15, 25, 255])), width: 160, height: 90, sourceTimeSec };
    },
  };
  const media = new ConversationMediaInspection(store, leases, { tools, images }); media.start(runId, signal);
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(world), findAttachment: async () => null, readMedia: (scoped, name, args) => media.read(scoped, name, args) });
  const own = lease("saltlight");
  return { store, file, timelinePath, allowed, calls, duringFrame, receipts: async () => (await new WorldChatService(world).load(cv))?.imageReceipts,
    read: (args: Record<string, unknown>, other?: string) => retrieval.call(other ? lease(other).token : own.token, "caption_sheet", args) };
}

test("caption_sheet shows actual exported frames, one-frame cues and every page on a range's own clock", async t => {
  const h = await fixture(t);
  await h.file("stretch", "burn-in", { startFrame: 24, endFrame: 72 });
  const read = await h.read({ exportId: "stretch" });
  const result = read.result as { page: number; pages: number; delivery: string; next: Record<string, unknown>; cues: { id: string; text: string; frameSec: number; midpointSec: number }[] };
  assert.equal(result.delivery, "burn-in");
  assert.deepEqual(result.cues.map(c => [c.id, c.text, Number((c.midpointSec * 24).toFixed(6)), c.frameSec * 24]), [["cu_a", "The light.", .5, 0], ["cu_b", "Now.", 1.5, 1]]);
  assert.deepEqual([result.page, result.pages], [1, 2]);
  assert.equal(read.receipt.tool, "view-image"); assert.equal(read.receipt.image?.sourceHash, hash(Buffer.from("2")));
  const image = decodePng(Buffer.from(read.imageContent![0]!.data, "base64"));
  assert.equal(image.pixels[(8 * image.width + 8) * 4], 0);
  assert.equal(image.pixels[((8 + 90 + 22 + 8) * image.width + 8) * 4], 1);
  const last = (await h.read(result.next)).result as { next: unknown; cues: { id: string; startSec: number; endSec: number; frameSec: number }[] };
  assert.deepEqual(last.cues.map(c => [c.id, Math.round(c.startSec * 24), Math.round(c.endSec * 24), c.frameSec * 24]), [["cu_c", 26, 48, 37]]);
  assert.equal(last.next, null); assert.deepEqual(h.calls, [0, 1, 37]);
  await writeFile(join(h.store.dir, "exports/stretch.mp4"), "different bytes");
  const replaced = await h.read(result.next);
  assert.equal(replaced.receipt.status, "unavailable"); assert.match((replaced.result as { reason: string }).reason, /film's bytes changed/);
  assert.deepEqual(h.calls, [0, 1, 37]);
});

test("caption_sheet distinguishes delivered and authored tracks, enforces image consent and refuses stale cue edits", async t => {
  const h = await fixture(t);
  await h.file("sidecar", "sidecar"); await h.file("unknown"); await h.file("plain", "none");
  h.allowed.value = false;
  const denied = await h.read({ exportId: "sidecar" });
  assert.equal(denied.receipt.status, "unavailable"); assert.equal(denied.imageContent, undefined);
  assert.match((denied.result as { reason: string }).reason, /cloud image inspection is forbidden/);
  assert.deepEqual(h.calls, []); h.allowed.value = true;
  await assert.rejects(h.read({ exportId: "sidecar" }, "another-film"), /unavailable in this production/);
  assert.deepEqual(h.calls, []);
  for (const [args, delivery] of [[{ exportId: "sidecar" }, "sidecar"], [{ exportId: "sidecar", trackId: "tr_fr" }, "authored-only"],
    [{ exportId: "plain", trackId: "tr_en" }, "authored-only"], [{ exportId: "unknown", trackId: "tr_en" }, "unrecorded"]] as const) {
    assert.equal(((await h.read(args)).result as { delivery: string }).delivery, delivery);
  }
  await assert.rejects(h.read({ exportId: "unknown" }), /Name an authored trackId/);
  const seen = await h.receipts();
  h.duringFrame.once = async () => {
    const record = (await readCompletedExports(h.store)).find(row => row.id === "plain")!, output = "exports/PLAIN.mp4";
    await writeFile(join(h.store.dir, output), "4");
    await recordCompletedExport(h.store, { ...record, id: "other_plain", output });
  };
  const ambiguous = await h.read({ exportId: "plain", trackId: "tr_en" });
  assert.equal(ambiguous.receipt.status, "unavailable"); assert.match((ambiguous.result as { reason: string }).reason, /unique completed receipt/);
  assert.equal(ambiguous.imageContent, undefined); assert.deepEqual(await h.receipts(), seen);
  h.duringFrame.once = async () => {
    const path = join(h.store.dir, "exports/.completed/sidecar.json"), replaced = JSON.parse(await readFile(path, "utf8"));
    replaced.filmDelivery.options.subtitles.mode = "burn-in+sidecar";
    await writeFile(path, JSON.stringify(replaced));
  };
  const changed = await h.read({ exportId: "sidecar" });
  assert.equal(changed.receipt.status, "unavailable"); assert.match((changed.result as { reason: string }).reason, /caption delivery changed/);
  assert.equal(changed.imageContent, undefined); assert.deepEqual(await h.receipts(), seen);
  const original = await readFile(join(h.store.dir, h.timelinePath)), count = h.calls.length;
  for (const change of [{ text: "New words" }, { startFrame: 13 }]) {
    const timeline = JSON.parse(original.toString("utf8")), before = await readFile(join(h.store.dir, h.timelinePath));
    Object.assign(timeline.tracks.find((track: { id: string }) => track.id === "tr_en").cues[0], change);
    await h.store.commit({ kind: "stale-caption-fixture", source: "test", files: [{ path: h.timelinePath, action: "replace", baseHash: hash(before), content: JSON.stringify(timeline) }] });
    const stale = await h.read({ exportId: "sidecar" });
    assert.equal(stale.receipt.status, "unavailable"); assert.equal(stale.imageContent, undefined);
    assert.match((stale.result as { reason: string }).reason, /no matching saved cut and subtitle cues/);
    assert.equal(h.calls.length, count);
  }
});

test("caption_sheet keeps the original episode frames after equal-length episodes swap scenes and refuses an unstamped episode", async t => {
  const h = await fixture(t);
  const episodes = (scenes: string[]) => scenes.map((scene, i) => ({
    path: `productions/saltlight/episodes/${i + 1}.json`,
    content: JSON.stringify({ id: i === 0 ? "ep_one" : "ep_two", version: 1, order: i + 1, title: i === 0 ? "One" : "Two", scenes: [scene] }),
  }));
  const original = episodes(["sc_02", "sc_04"]), swapped = episodes(["sc_04", "sc_02"]);
  await h.store.commit({ kind: "episodes-fixture", source: "test", files: original.map(file => ({ ...file, action: "create", baseHash: null })) });
  await h.file("chapter", "burn-in", { startFrame: 0, endFrame: 48 }, "ep_one");
  await h.file("older", "burn-in", undefined, "ep_one");
  const inspect = async () => {
    const read = await h.read({ exportId: "chapter" });
    assert.equal(read.receipt.status, "complete", JSON.stringify(read.result));
    return read.result as { episodeRangeChanged: boolean; scope: object; cues: { id: string }[] };
  };
  const first = await inspect();
  assert.equal(first.episodeRangeChanged, false);
  const legacy = await h.read({ exportId: "older" });
  assert.equal(legacy.receipt.status, "unavailable"); assert.match((legacy.result as { reason: string }).reason, /did not record its delivered frame range/);
  await h.store.commit({ kind: "episodes-fixture", source: "test",
    files: await Promise.all(swapped.map(async file => ({ ...file, action: "replace" as const, baseHash: hash(await readFile(join(h.store.dir, file.path))) }))) });
  const later = await inspect();
  assert.equal(later.episodeRangeChanged, true);
  assert.deepEqual(later.scope, { kind: "range", startFrame: 0, endFrame: 48 });
  assert.deepEqual(later.cues.map(c => c.id), ["cu_a", "cu_b"]);
  assert.deepEqual(later.cues, first.cues);
});
