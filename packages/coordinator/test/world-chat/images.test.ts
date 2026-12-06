import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { newId, type ArkeTargetReadPage, type HarnessAdapter, type Take, type WorldChatAttachment } from "@arke-studio/contracts";
import { ConversationImages } from "../../src/world-chat/images.js";
import { QueryLeaseRegistry, LeaseDeniedError } from "../../src/world-chat/lease.js";
import { WorldChatStore, conversationDir } from "../../src/world-chat/store.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { WorldQueryServer } from "../../src/harness/world-query.js";
import { WorldStore } from "../../src/world/store.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { encodePng, solidImage, decodePng } from "../../src/references/png.js";
import { createImageRenditionMaker, imageRendition, IMAGE_MAX_BYTES } from "../../src/world-chat/image-rendition.js";
import { BenchStore, sessionDir, sessionMediaDir } from "../../src/bench/store.js";
const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
function metadataChunk() {
  const body = Buffer.from("note\0PRIVATE_METADATA"), type = Buffer.from("tEXt"), length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  let value = 0xffffffff;
  for (const byte of Buffer.concat([type, body])) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  crc.writeUInt32BE((value ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, type, body, crc]);
}

async function harness(options: { supported?: boolean; local?: boolean; allowed?: boolean; publish?: () => Promise<void>;
  bytes?: Uint8Array; maker?: import("../../src/world-chat/image-rendition.js").ImageRenditionMaker } = {}) {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const cv = newId("cv"), run = newId("run"), chat = new WorldChatStore(conversationDir(dir, cv));
  await chat.create(cv, "2026-10-04T04:00:00Z");
  await chat.append({ type: "conversation.created", title: "Images", entryContext: { kind: "world" } });
  let active: string | null = store.worldId, permitted = options.allowed !== false;
  const leases = new QueryLeaseRegistry(() => active);
  const attachments: WorldChatAttachment[] = [];
  for (const [index, color] of [[255, 0, 0, 255], [0, 0, 255, 255]].entries()) {
    const bytes = options.bytes ?? encodePng(solidImage(3, 2, color as [number, number, number, number]));
    const id = newId("wca"), path = join(conversationDir(dir, cv), "attachments", id);
    await mkdir(path, { recursive: true }); await writeFile(join(path, `look-${index}.png`), bytes);
    const attachment: WorldChatAttachment = { id, conversationId: cv, fileName: `look-${index}.png`, kind: "image",
      contentHash: digest(bytes), byteLength: bytes.length, readability: "not-readable", linkedMessageIds: [], createdAt: "2026-10-04T04:00:00Z" };
    attachments.push(attachment); await chat.append({ type: "attachment.created", attachment });
  }
  const lease = leases.mint({ worldId: store.worldId, conversationId: cv, runId: run, allowedAttachmentIds: attachments.map(a => a.id) });
  const adapter = { imageInput: options.supported !== false, imageInputForSession: () => options.supported !== false,
    imageDestinationForSession: () => ({ provider: "test-cloud", local: options.local === true }) } as unknown as HarnessAdapter;
  const images = new ConversationImages(store, leases, { adapter, ...(options.maker ? { maker: options.maker } : {}),
    allowed: async () => permitted, publish: options.publish ?? (async () => {}) });
  const controller = new AbortController();
  images.start(run, "session", controller.signal);
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(dir), findAttachment: async (_lease, id) => attachments.find(a => a.id === id) ?? null,
    readImage: (lease, args) => images.read(lease, args) });
  return { store, chat, cv, lease, attachments, images, retrieval, setActive: (id: string | null) => { active = id; },
    forbid: () => { permitted = false; }, abort: () => controller.abort() };
}

describe("conversation image inspection — SPEC-050 R-31..R-34", () => {
  it("compares two distinct candidate looks as actual pixels and persists one provider notice with every byte receipt", async () => {
    const h = await harness();
    const colors: number[][] = [];
    for (const attachment of h.attachments) {
      const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: attachment.id });
      assert.equal(read.receipt.image!.sourceHash, attachment.contentHash);
      assert.equal(read.receipt.image!.posterOnly, false);
      const png = Buffer.from(read.imageContent![0]!.data, "base64");
      assert.equal(digest(png), read.receipt.image!.renditionHash);
      colors.push(Array.from(decodePng(png).pixels.slice(0, 4)));
    }
    assert.deepEqual(colors, [[255, 0, 0, 255], [0, 0, 255, 255]]);
    const loaded = await new WorldChatService(h.store.dir).load(h.cv);
    assert.equal(loaded!.imageDisclosures!.length, 1);
    assert.equal(loaded!.imageDisclosures![0]!.images.length, 2);
    assert.equal(loaded!.imageReceipts!.length, 2);
    assert.equal(h.store.getBundle().meta.schemaVersion, 53);
    await assert.rejects(readWorldMeta(h.store.dir, { supports: 52 }), /newer|schema|version/i);
  });
  it("keeps text-only adapters honest without raising the world schema or disclosing imaginary handoffs", async () => {
    const h = await harness({ supported: false }), version = h.store.getBundle().meta.schemaVersion;
    const result = await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: h.attachments[0]!.id });
    assert.equal(result.receipt.status, "unavailable"); assert.equal(result.imageContent, undefined);
    assert.match(JSON.stringify(result.result), /view_image.*cannot inspect images/);
    assert.equal(h.store.getBundle().meta.schemaVersion, version);
    assert.equal((await new WorldChatService(h.store.dir).load(h.cv))!.imageReceipts, undefined);
  });
  it("reads actual world key art, candidates and kit-relative images from the authoritative catalogue", async () => {
    const h = await harness(), bytes = encodePng(solidImage(3, 3, [8, 9, 10, 255]));
    const files = ["world-art.png", "incoming/master-look/candidate-1.png", "references/seeing-kit/photo.png",
      "references/seeing-kit/close.png", "references/seeing-kit/old-face.png", "artifacts/seeing.png"];
    const artifactId = newId("ar");
    const binaryFiles = await Promise.all(files.map(async path => {
      const previous = await readFile(join(h.store.dir, path)).catch(() => null);
      return { path, action: previous ? "replace" as const : "create" as const, encoding: "base64" as const,
        content: Buffer.from(bytes).toString("base64"), baseHash: previous ? digest(previous) : null };
    }));
    await h.store.commit({ kind: "image-test", source: "test", files: [
      ...binaryFiles,
      { path: "references/seeing-kit/kit.json", action: "create", baseHash: null,
        content: JSON.stringify({ sheetId: "seeing-kit", mainPhoto: { file: "photo.png", source: "upload" }, tiles: [], compilations: [],
          looks: [{ id: "look", file: "photo.png", closeFile: "close.png", mainFile: "old-face.png", kind: "costume", prompt: "Red jacket", acceptedAt: "2026-10-04T04:00:00Z" }] }) },
      { path: "artifacts/seeing.json", action: "create", baseHash: null, content: JSON.stringify({ id: artifactId, kind: "image",
        file: "seeing.png", hash: digest(bytes), origin: { by: "user" }, links: [], created: "2026-10-04T04:00:00Z" }) },
    ] });
    for (const file of files.slice(0, -1)) {
      const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "reference", file });
      assert.ok(read.imageContent, `${file} is a catalogue-authorized picture`);
      assert.equal(read.receipt.image!.sourceHash, digest(bytes));
    }
    const artifact = await h.retrieval.call(h.lease.token, "view_image", { kind: "artifact", id: artifactId });
    assert.ok(artifact.imageContent); assert.equal(artifact.receipt.image!.sourceHash, digest(bytes));
  });
  // Asked to set Ife's "Gold on gold" look beside her sheet, Arke could not open the look: only the
  // whole reference library gave its file, and that was 1,301 entries, too many for one turn
  // (issue 3295, SPEC-041 R-120).
  it("opens every picture one kit's list_references read lists, by the viewImage it gives", async () => {
    const h = await harness(), bytes = encodePng(solidImage(3, 3, [200, 150, 40, 255]));
    const files = ["references/seeing-kit/photo.png", "references/seeing-kit/looks/gold.png", "references/seeing-kit/looks/gold-close.png",
      "references/seeing-kit/candidates/preview-1.png"];
    await h.store.commit({ kind: "image-test", source: "test", files: [
      ...files.map(path => ({ path, action: "create" as const, encoding: "base64" as const, content: Buffer.from(bytes).toString("base64"), baseHash: null })),
      { path: "references/seeing-kit/kit.json", action: "create", baseHash: null,
        content: JSON.stringify({ sheetId: "seeing-kit", mainPhoto: { file: "photo.png", source: "upload" }, tiles: [], compilations: [],
          looks: [{ id: "lk_gold", file: "looks/gold.png", closeFile: "looks/gold-close.png", kind: "costume", name: "Gold on gold", prompt: "Gold silk.", acceptedAt: "2026-10-04T04:00:00Z" }] }) },
    ] });
    const sources: Array<{ label?: string; viewImage: { kind: "reference"; file: string } }> = [];
    let cursor: string | null = null;
    do {
      const page = (await h.retrieval.call(h.lease.token, "list_references", { sheetId: "seeing-kit", ...(cursor ? { cursor } : {}) })).result as ArkeTargetReadPage;
      for (const item of page.items as Array<{ label?: string; viewImage?: { kind: "reference"; file: string } }>) {
        if (item.viewImage) sources.push({ ...(item.label ? { label: item.label } : {}), viewImage: item.viewImage });
      }
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(sources.map(source => source.viewImage.file).sort(), [...files].sort(), "the kit's pictures and its preview, each once");
    assert.equal(sources.find(source => source.label === 'Look "Gold on gold" (costume, lk_gold)')?.viewImage.file, "references/seeing-kit/looks/gold.png");
    for (const source of sources) {
      const read = await h.retrieval.call(h.lease.token, "view_image", source.viewImage);
      assert.ok(read.imageContent, `${source.viewImage.file} opens from the read's own viewImage`);
      assert.equal(read.receipt.image!.sourceHash, digest(bytes));
    }
  });
  // The whole library's rows carry no viewImage, which only a kit's read adds, so a brief one gives
  // each take its own and keeps whose it is (issue 3464, codex on PR 3493): a take no kit has
  // accepted yet opens from that row, and says which kit to read next.
  it("opens a take no kit has accepted from the whole library's brief read", async () => {
    const h = await harness(), bytes = encodePng(solidImage(3, 3, [30, 90, 160, 255]));
    const take: Take = { id: newId("tk") as Take["id"], jobId: newId("jb") as Take["jobId"], coversShots: [], kind: "look", reference: { sheetId: "the-chorister" },
      provider: "fal", model: "test-image", provenance: { canonRevision: 1, sheets: { "the-chorister": 1 } }, prompt: "A grey wool coat.", references: [],
      params: { prompt: "A grey wool coat." }, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: "2026-10-04T04:00:00Z", media: "look.png" };
    const dir = `references/the-chorister/takes/${take.id}`;
    await h.store.commit({ kind: "image-test", source: "test", files: [
      { path: `${dir}/look.png`, action: "create", encoding: "base64", content: Buffer.from(bytes).toString("base64"), baseHash: null },
      { path: `${dir}/take.json`, action: "create", baseHash: null, content: JSON.stringify(take) },
    ] });
    assert.equal(h.store.getBundle().referenceKits.some(kit => kit.sheetId === "the-chorister"), false, "no kit holds it");
    const items: Array<Record<string, unknown>> = [];
    let cursor: string | null = null;
    do {
      const page = (await h.retrieval.call(h.lease.token, "list_references", { detail: "brief", ...(cursor ? { cursor } : {}) })).result as ArkeTargetReadPage;
      items.push(...page.items as Array<Record<string, unknown>>);
      cursor = page.nextCursor;
    } while (cursor);
    const row = items.find(item => item.kind === "take" && (item.take as Take).id === take.id)!;
    assert.deepEqual(row.take, { id: take.id, kind: "look", reference: { sheetId: "the-chorister" }, dispatchedAt: "2026-10-04T04:00:00Z", media: "look.png" });
    assert.deepEqual(row.viewImage, { kind: "reference", file: `${dir}/look.png` });
    assert.deepEqual(row.omitted, ["jobId", "coversShots", "provider", "model", "provenance", "prompt", "references", "params", "cost"]);
    const read = await h.retrieval.call(h.lease.token, "view_image", row.viewImage as { kind: "reference"; file: string });
    assert.ok(read.imageContent, "it opens from the row's own viewImage");
    assert.equal(read.receipt.image!.sourceHash, digest(bytes));
  });
  it("reads an immutable Bench take independently of the live composer", async () => {
    const h = await harness(), sessionId = newId("sess"), takeId = newId("tk");
    const bench = new BenchStore(sessionDir(h.store.dir, sessionId));
    await bench.create(sessionId, "2026-10-04T04:00:00Z");
    await bench.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "image-test",
      request: { mode: "image", brief: "Red look", references: [], keyframes: [], provider: "fal", model: "test-image", params: { kind: "image", count: 1 } },
      createdAt: "2026-10-04T04:00:00Z" }] });
    const bytes = encodePng(solidImage(2, 2, [255, 10, 20, 255])), media = join(h.store.dir, sessionMediaDir(sessionId, takeId));
    await mkdir(media, { recursive: true }); await writeFile(join(media, "look.png"), bytes);
    await bench.append({ type: "take-completed", takeId, media: { file: "look.png", hash: digest(bytes) }, completedAt: "2026-10-04T04:00:00Z" });
    const image = await h.retrieval.call(h.lease.token, "view_image", { kind: "bench-take", sessionId, takeId });
    assert.ok(image.imageContent); assert.equal(image.receipt.image!.sourceHash, digest(bytes));
  });
  it("reads one shot's takes, reviews and chosen take, as a read of that shot alone (0.5.137)", async () => {
    // Asked for shot 3's chosen take, Arke met 749 rows twenty at a time and gave up.
    const h = await harness();
    const read = await h.retrieval.call(h.lease.token, "list_takes", { productionId: "saltlight", shotId: "sh_12" });
    const rows = (read.result as { items: Array<{ kind: string; take?: Take; review?: { shotId: string }; shotId?: string }> }).items;
    assert.ok(rows.length > 0);
    assert.ok(rows.every(row => row.kind === "take" ? row.take!.coversShots.includes("sh_12") : row.kind === "review" ? row.review!.shotId === "sh_12" : row.shotId === "sh_12"));
    assert.ok(rows.some(row => row.kind === "selection"), "the shot's chosen take is in it");
    assert.deepEqual(read.receipt.target, { requirement: "takes", id: "saltlight:sh_12" }, "never the whole read a take card is fenced on");
    const whole = await h.retrieval.call(h.lease.token, "list_takes", { productionId: "saltlight" });
    assert.deepEqual(whole.receipt.target, { requirement: "takes", id: "saltlight" });
  });

  it("discovers production images, reads a frozen seed and seeks a pass segment's own poster", async () => {
    const positions: number[] = [], red = encodePng(solidImage(2, 2, [255, 0, 0, 255])), blue = encodePng(solidImage(2, 2, [0, 0, 255, 255]));
    const h = await harness({ maker: { render: async (bytes, extension, _signal, atSec = 0) => {
      if (extension === ".png") return bytes;
      positions.push(atSec); return atSec === 2 ? blue : red;
    }, renderFile: async (_path, _signal, atSec = 0) => { positions.push(atSec); return atSec === 2 ? blue : red; } } });
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const { media: _media, ...base } = production.takes.find(t => t.kind === "clip")!;
    const seedId = newId("ar"), seedHash = digest(blue);
    const frame: Take = { ...base, id: newId("tk"), kind: "frame", media: "frame.png", mediaHash: digest(red), startFrame: "artifacts/frozen-seed.png",
      params: { ...base.params, frameArtifact: { id: seedId, hash: seedHash } } };
    const pass: Take = { ...base, id: newId("tk"), media: "pass.mp4", mediaHash: digest(red) };
    const segment: Take = { ...base, id: newId("tk"), segment: { passTakeId: pass.id, inSec: 2, outSec: 4 } };
    await h.store.commit({ kind: "production-images-test", source: "test", raiseSchemaVersion: 54, files: [
      { path: "artifacts/frozen-seed.json", action: "create", baseHash: null, content: JSON.stringify({ id: seedId, kind: "image", file: "frozen-seed.png", hash: seedHash,
        origin: { by: "user" }, links: [], created: "2026-10-04T04:00:00Z" }) },
      ...[frame, pass, segment].map(take => ({ path: `productions/saltlight/takes/${take.id}/take.json`, action: "create" as const, baseHash: null, content: JSON.stringify(take) })),
      ...[[`productions/saltlight/takes/${frame.id}/frame.png`, red], [`productions/saltlight/takes/${pass.id}/pass.mp4`, red], ["artifacts/frozen-seed.png", blue]].map(([path, bytes]) =>
        ({ path: path as string, action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(bytes as Uint8Array).toString("base64") })),
    ] });
    const sources = new Map<string, Record<string, Record<string, unknown>>>();
    let cursor: string | undefined;
    do {
      const read = await h.retrieval.call(h.lease.token, "list_takes", { productionId: "saltlight", limit: 20, ...(cursor ? { cursor } : {}) });
      const page = read.result as { items: Array<{ kind: string; take?: Take; imageSources?: Record<string, Record<string, unknown>> }>; nextCursor: string | null };
      for (const row of page.items) if (row.take && row.imageSources) sources.set(row.take.id, row.imageSources);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    const picture = await h.retrieval.call(h.lease.token, "view_image", sources.get(frame.id)!.poster!);
    const seed = await h.retrieval.call(h.lease.token, "view_image", sources.get(frame.id)!.startFrame!);
    assert.equal(picture.receipt.image!.posterOnly, false);
    assert.equal(seed.receipt.image!.sourceHash, digest(blue));
    assert.deepEqual(Array.from(decodePng(Buffer.from(seed.imageContent![0]!.data, "base64")).pixels.slice(0, 4)), [0, 0, 255, 255]);
    const whole = await h.retrieval.call(h.lease.token, "view_image", sources.get(pass.id)!.poster!);
    const part = await h.retrieval.call(h.lease.token, "view_image", sources.get(segment.id)!.poster!);
    assert.deepEqual(positions, [0, 2]);
    assert.equal(part.receipt.image!.sourceHash, whole.receipt.image!.sourceHash);
    assert.notEqual(part.receipt.image!.id, whole.receipt.image!.id);
    assert.notEqual(part.receipt.image!.renditionHash, whole.receipt.image!.renditionHash);
    assert.equal(part.receipt.image!.posterOnly, true);
    assert.match(JSON.stringify(part.result), /motion and audio were not inspected/);
    await assert.rejects(readWorldMeta(h.store.dir, { supports: 53 }), /newer|schema|version/i);
    await writeFile(join(h.store.dir, `productions/saltlight/takes/${frame.id}/frame.png`), blue);
    const changed = await h.retrieval.call(h.lease.token, "view_image", sources.get(frame.id)!.poster!);
    assert.equal(changed.receipt.status, "unavailable"); assert.equal(changed.imageContent, undefined);
    const legacy = await h.retrieval.call(h.lease.token, "view_image", { kind: "production-take", productionId: "saltlight", takeId: base.id, frame: "poster" });
    assert.match(JSON.stringify(legacy.result), /no original media hash/);
    const sidecarPath = join(h.store.dir, "artifacts/frozen-seed.json"), previous = await readFile(sidecarPath);
    await h.store.commit({ kind: "edited-seed-test", source: "test", files: [{ path: "artifacts/frozen-seed.json", action: "replace", baseHash: digest(previous),
      content: JSON.stringify({ id: seedId, kind: "image", file: "frozen-seed.png", hash: digest(red), origin: { by: "user" }, links: [], created: "2026-10-04T04:00:00Z" }) }] });
    const replacedSeed = await h.retrieval.call(h.lease.token, "view_image", sources.get(frame.id)!.startFrame!);
    assert.equal(replacedSeed.receipt.status, "unavailable"); assert.equal(replacedSeed.imageContent, undefined);
  });
  it("decodes a verified production video larger than 50 MiB through a private file snapshot", async () => {
    const png = encodePng(solidImage(2, 2, [1, 2, 3, 255]));
    let worldPath = "", snapshotPath = "";
    const h = await harness({ maker: { render: async () => { throw new Error("large video must not enter the byte-array decoder"); },
      renderFile: async path => { snapshotPath = path; assert.ok(!path.startsWith(worldPath)); assert.equal((await stat(path)).size, 52 * 1024 ** 2); return png; } } });
    worldPath = h.store.dir;
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!, id = newId("tk");
    const folder = join(h.store.dir, `productions/saltlight/takes/${id}`), path = join(folder, "large.mp4");
    await mkdir(folder, { recursive: true });
    const handle = await open(path, "wx");
    try { await handle.write(png); await handle.truncate(52 * 1024 ** 2); } finally { await handle.close(); }
    const sha = createHash("sha256");
    for await (const chunk of createReadStream(path)) sha.update(chunk);
    const mediaHash = `sha256:${sha.digest("hex")}`;
    const take: Take = { ...production.takes.find(t => t.kind === "clip")!, id, media: "large.mp4", mediaHash };
    await h.store.commit({ kind: "large-take-test", source: "test", raiseSchemaVersion: 54, files: [{ path: `productions/saltlight/takes/${id}/take.json`,
      action: "create", baseHash: null, content: JSON.stringify(take) }] });
    const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "production-take", productionId: "saltlight", takeId: id, frame: "poster" });
    assert.ok(read.imageContent); assert.equal(read.receipt.image!.sourceHash, mediaHash); assert.equal(read.receipt.image!.posterOnly, true);
    await assert.rejects(stat(snapshotPath), /ENOENT/);
  });
  it("refuses missing, audio, escaping and conversation-attachment production image sources", async () => {
    const h = await harness(), production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const base = production.takes.find(t => t.kind === "clip")!;
    const cases = [
      { media: "../../world-art.png", frame: "poster" },
      { media: "voice.wav", kind: "voice", frame: "poster" },
      { startFrame: "../world-art.png", frame: "start-frame" },
      { startFrame: `.conversations/${h.cv}/attachments/${h.attachments[0]!.id}/look-0.png`, frame: "start-frame" },
      { frame: "start-frame" },
    ];
    for (const { frame, ...overrides } of cases) {
      const take = { ...base, ...overrides, id: newId("tk") };
      await h.store.commit({ kind: "production-images-test", source: "test", files: [{ path: `productions/saltlight/takes/${take.id}/take.json`, action: "create", baseHash: null, content: JSON.stringify(take) }] });
      const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "production-take", productionId: "saltlight", takeId: take.id, frame });
      assert.equal(read.receipt.status, "unavailable"); assert.equal(read.imageContent, undefined);
    }
    const missing = await h.retrieval.call(h.lease.token, "view_image", { kind: "production-take", productionId: "the-ledger-of-nights", takeId: base.id, frame: "poster" });
    assert.equal(missing.receipt.status, "unavailable");
  });
  it("hands out only a labelled poster and metadata when inspecting a video artifact", async () => {
    const poster = encodePng(solidImage(2, 2, [4, 5, 6, 255]));
    const h = await harness({ maker: { render: async () => poster } }), id = newId("ar");
    const clip = Buffer.concat(["ftyp", "moov", "mdat"].map(tag => Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from(tag)])));
    await h.store.commit({ kind: "video-test", source: "test", files: [
      { path: "artifacts/poster-source.mp4", action: "create", baseHash: null, encoding: "base64", content: clip.toString("base64") },
      { path: "artifacts/poster-source.json", action: "create", baseHash: null, content: JSON.stringify({ id, kind: "video", file: "poster-source.mp4",
        hash: digest(clip), links: [], origin: { by: "user" }, created: "2026-10-04T04:00:00Z" }) },
    ] });
    const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "artifact", id });
    assert.equal(read.receipt.image!.posterOnly, true);
    assert.equal(read.receipt.image!.sourceHash, digest(clip));
    assert.match(JSON.stringify(read.result), /Poster frame only/);
    assert.match(JSON.stringify(read.result), /byteLength/);
    assert.deepEqual(Buffer.from(read.imageContent![0]!.data, "base64"), Buffer.from(poster));
  });

  it("refuses cloud policy, permits local inspection, and enforces the selected attachment lease", async () => {
    const cloud = await harness({ allowed: false });
    assert.equal((await cloud.retrieval.call(cloud.lease.token, "view_image", { kind: "attachment", id: cloud.attachments[0]!.id })).receipt.status, "unavailable");
    const local = await harness({ allowed: false, local: true });
    assert.ok((await local.retrieval.call(local.lease.token, "view_image", { kind: "attachment", id: local.attachments[0]!.id })).imageContent);
    assert.equal((await new WorldChatService(local.store.dir).load(local.cv))!.imageDisclosures, undefined);
    await assert.rejects(local.retrieval.call(local.lease.token, "view_image", { kind: "attachment", id: newId("wca") }), LeaseDeniedError);
  });
  it("refuses changed bytes, uncatalogued paths and world navigation before handing out pixels", async () => {
    const h = await harness(), a = h.attachments[0]!;
    await writeFile(join(conversationDir(h.store.dir, h.cv), "attachments", a.id, a.fileName), encodePng(solidImage(2, 2, [0, 255, 0, 255])));
    assert.equal((await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: a.id })).receipt.status, "unavailable");
    assert.equal((await h.retrieval.call(h.lease.token, "view_image", { kind: "reference", file: "world.json" })).receipt.status, "unavailable");
    h.setActive(null);
    await assert.rejects(h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: a.id }), LeaseDeniedError);
  });
  it("rechecks privacy and the lease after publishing the pre-send notice", async () => {
    let revoke!: () => void;
    const h = await harness({ publish: async () => revoke() }); revoke = h.forbid;
    const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: h.attachments[0]!.id });
    assert.equal(read.receipt.status, "unavailable"); assert.equal(read.imageContent, undefined);
    assert.equal((await new WorldChatService(h.store.dir).load(h.cv))!.imageReceipts!.length, 1, "receipt records prepared bytes; it does not claim the model understood them");
  });
  it("reads an accepted prop-state reference from the current prop catalogue", async () => {
    const h = await harness(), propId = newId("prop"), stateId = newId("pst"), takeId = newId("tk");
    const bytes = encodePng(solidImage(2, 2, [17, 18, 19, 255]));
    const file = `takes/${takeId}/state.png`, path = `references/${propId}/${file}`;
    await h.store.commit({ kind: "prop-image-test", source: "test", files: [
      { path, action: "create", baseHash: null, encoding: "base64", content: Buffer.from(bytes).toString("base64") },
      { path: `references/${propId}/prop.json`, action: "create", baseHash: null, content: JSON.stringify({ id: propId, name: "Lamp", states: [
        { id: stateId, name: "Lit", reference: { id: "psr-test", file, sourceTakeId: takeId, acceptedAt: "2026-10-04T04:00:00Z" } },
      ] }) },
    ] });
    assert.equal(h.store.getBundle().props.find(prop => prop.id === propId)!.states[0]!.reference!.file, file);
    const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "reference", file: path });
    assert.ok(read.imageContent); assert.equal(read.receipt.image!.sourceHash, digest(bytes));
  });
  it("delivers GIF and MKV attachments to the rendition codec through the contained read", async () => {
    const seen: string[] = [], poster = encodePng(solidImage(2, 2, [1, 2, 3, 255]));
    const h = await harness({ maker: { render: async (_bytes, extension) => { seen.push(extension); return poster; } } });
    for (const [index, extension] of ["gif", "mkv"].entries()) {
      const a = h.attachments[index]!, bytes = extension === "gif" ? Buffer.from("GIF89a") : Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
      a.fileName = `source.${extension}`; a.kind = extension === "gif" ? "image" : "video";
      a.contentHash = digest(bytes); a.byteLength = bytes.length;
      await writeFile(join(conversationDir(h.store.dir, h.cv), "attachments", a.id, a.fileName), bytes);
      await h.chat.append({ type: "attachment.created", attachment: a });
      const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: a.id });
      assert.ok(read.imageContent); assert.equal(read.receipt.image!.posterOnly, extension === "mkv");
    }
    assert.deepEqual(seen, [".gif", ".mkv"]);
  });
  it("aborts a running rendition without persisting a disclosure or handing out pixels", async () => {
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const h = await harness({ maker: { render: async (_bytes, _extension, signal) => {
      assert.ok(signal); entered();
      return await new Promise<Uint8Array>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    } } });
    const pending = h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: h.attachments[0]!.id });
    await started; h.abort();
    const read = await pending;
    assert.equal(read.imageContent, undefined);
    assert.equal((await new WorldChatService(h.store.dir).load(h.cv))!.imageDisclosures, undefined);
  });
  it("bounds the accumulated base64 image payload before persisting an over-budget handoff", async () => {
    const bytes = encodePng({ width: 1000, height: 1000, pixels: randomBytes(4_000_000) });
    const h = await harness({ bytes });
    let accepted = 0;
    for (let i = 0; i < 10; i++) {
      const read = await h.retrieval.call(h.lease.token, "view_image", { kind: "attachment", id: h.attachments[0]!.id });
      if (!read.imageContent) { assert.match(JSON.stringify(read.result), /20 MB encoded/); break; }
      assert.ok(read.imageContent[0]!.data.length <= 4_000_000); accepted++;
    }
    assert.ok(accepted > 0 && accepted < 10);
    const persisted = (await h.chat.read()).events.filter(e => e.event.type === "image.receipt");
    assert.equal(persisted.length, accepted);
  });
  it("returns MCP image blocks rather than base64 text", async () => {
    const h = await harness(), server = new WorldQueryServer(() => h.store);
    await server.start(); closeOnCleanup(() => server.stop());
    server.attachLease(h.lease.token, { retrieval: h.retrieval, onReceipt: () => {} });
    const reply = await fetch(server.leasedUrl(h.lease.token)!, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "view_image", arguments: { kind: "attachment", id: h.attachments[0]!.id } } }) });
    const payload = await reply.json() as { result: { content: Array<{ type: string; data?: string }> } };
    assert.equal(payload.result.content.filter(c => c.type === "image").length, 1);
  });
});

describe("bounded metadata-free renditions", () => {
  it("downsamples noisy PNG bytes below the encoded provider limit", async () => {
    const source = encodePng({ width: 1000, height: 1000, pixels: randomBytes(4_000_000) });
    assert.ok(source.length > IMAGE_MAX_BYTES);
    const result = await imageRendition(source, ".png");
    assert.ok(result.data.length <= IMAGE_MAX_BYTES);
    assert.ok(result.width < 1000 && result.height < 1000);
  });
  it("shrinks the longest edge, strips ancillary metadata and bounds decompression", async () => {
    const source = encodePng(solidImage(2000, 10, [1, 2, 3, 255]));
    const marked = Buffer.concat([source.slice(0, -12), metadataChunk(), source.slice(-12)]);
    assert.ok(marked.includes(Buffer.from("PRIVATE_METADATA")));
    const image = await imageRendition(marked, ".png");
    assert.equal(image.width, 1568); assert.ok(image.height <= 10);
    assert.deepEqual(Array.from(decodePng(image.data).pixels.slice(0, 4)), [1, 2, 3, 255]);
    assert.equal(Buffer.from(image.data).includes(Buffer.from("tEXt")), false);
    assert.equal(Buffer.from(image.data).includes(Buffer.from("PRIVATE_METADATA")), false);
    const bomb = Buffer.from(source); bomb.writeUInt32BE(0xffffffff, 16);
    await assert.rejects(imageRendition(bomb, ".png"), /dimensions/);
  });
  it("uses the bounded media runner for image codecs and a single video poster", async () => {
    let args: readonly string[] = [];
    const controller = new AbortController();
    const maker = createImageRenditionMaker({ run: async (command, limits) => {
      assert.equal(limits.signal, controller.signal);
      args = command; await writeFile(command.at(-1)!, encodePng(solidImage(2, 2, [1, 2, 3, 255])));
      return { code: 0, stdout: "", stderr: "", timedOut: false };
    } });
    const result = await maker.render(new Uint8Array([1]), ".mp4", controller.signal, 2.25);
    assert.equal(decodePng(result).width, 2); assert.ok(args.includes("-map_metadata"));
    assert.equal(args[args.indexOf("-frames:v") + 1], "1");
    assert.equal(args[args.indexOf("-map") + 1], "0:v:0");
    assert.equal(args[args.indexOf("-ss") + 1], "2.25");
    assert.ok(args.indexOf("-ss") > args.indexOf("-i"));
    await assert.rejects(imageRendition(result, ".png", undefined, undefined, 2.25), /decoder/);
  });
});
