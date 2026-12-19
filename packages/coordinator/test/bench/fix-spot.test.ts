import assert from "node:assert/strict";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BENCH_SPOT_FIX_SCHEMA_VERSION, ClientMessageSchema, newId, ulid, type ClientMessage, type DomainEvent, type SessionId } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { openBenchSession, planBenchFix } from "../../src/bench/service.js";
import { sessionMediaDir } from "../../src/bench/store.js";
import { brushMask, fillSpots, outlineSpots, readPam, writePam, type SpotPicture } from "../../src/bench/spot-fill.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { sha256 } from "../../src/world/text-files.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

const CLOCK = () => "2026-12-18T10:00:00.000Z";

// The turn's own case, drawn small: a pink lower lip, the dark line of the lips across it, and a
// dark red speck just below that line (design turn 297, from Episode 1's pepper).
const W = 48, H = 32, SPECK = { x: 24, y: 19 }, LINE_Y = 8;
const PINK = [205, 120, 130], LINE = [60, 25, 35], RED = [120, 10, 20];
function lip(): SpotPicture {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const at = (y * W + x) * 4;
    const colour = Math.abs(y - LINE_Y) <= 1 ? LINE : Math.hypot(x - SPECK.x, y - SPECK.y) <= 2.2 ? RED : PINK;
    data.set([...colour, 255], at);
  }
  return { width: W, height: H, channels: 4, data };
}
const pixel = (picture: SpotPicture, x: number, y: number) => [...picture.data.subarray((y * picture.width + x) * picture.channels, (y * picture.width + x) * picture.channels + 3)];
// A brush pressed on the speck, big enough to reach the lip line above it, as a careless press is.
const PRESS = [{ x: SPECK.x / W, y: SPECK.y / H, r: 11.5 / W }];

describe("the outline and the fill (design turn 297)", () => {
  it("outlines the speck inside the brush, not the brush, and never the line of the lips", () => {
    const picture = lip();
    const brush = brushMask(W, H, PRESS);
    assert.equal(brush[LINE_Y * W + SPECK.x], 1, "the press reaches the lip line, as the disc on the pepper did");
    const { mask, spots } = outlineSpots(picture, brush, PRESS);
    assert.equal(spots, 1);
    assert.equal(mask[SPECK.y * W + SPECK.x], 1, "the speck is outlined");
    for (let x = 0; x < W; x++) assert.equal(mask[LINE_Y * W + x], 0, `the lip line at ${x} is left alone`);
    const outlined = mask.reduce((sum, v) => sum + v, 0), painted = brush.reduce((sum, v) => sum + v, 0);
    assert.ok(outlined < painted / 2, `the outline (${outlined}) is the speck and its halo, not the brush (${painted})`);
  });

  it("fills only what was outlined, from its edge: the speck is lip again and every other pixel is untouched", () => {
    const picture = lip();
    const { mask } = outlineSpots(picture, brushMask(W, H, PRESS), PRESS);
    const fixed = fillSpots(picture, mask);
    const [r, g, b] = pixel(fixed, SPECK.x, SPECK.y);
    assert.ok(Math.abs(r! - PINK[0]!) < 12 && Math.abs(g! - PINK[1]!) < 12 && Math.abs(b! - PINK[2]!) < 12, `the speck reads as lip: ${[r, g, b]}`);
    for (let at = 0; at < W * H; at++) if (mask[at] === 0) {
      assert.deepEqual([...fixed.data.subarray(at * 4, at * 4 + 4)], [...picture.data.subarray(at * 4, at * 4 + 4)], `pixel ${at} outside the outline is the source's`);
    }
  });

  it("outlines each speck pressed, when two presses close together paint one joined region (codex on PR 3786)", () => {
    const width = 100, height = 60, specks = [{ x: 40, y: 30 }, { x: 50, y: 30 }];
    const data = new Uint8Array(width * height * 3);
    for (let at = 0; at < width * height; at++) data.set(PINK, at * 3);
    for (const speck of specks) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) data.set(RED, ((speck.y + dy) * width + speck.x + dx) * 3);
    const picture: SpotPicture = { width, height, channels: 3, data };
    const marks = specks.map((speck) => ({ x: (speck.x + 0.5) / width, y: (speck.y + 0.5) / height, r: 8 / width }));
    const brush = brushMask(width, height, marks);
    assert.equal(brush[30 * width + 45], 1, "the two presses paint one joined region");
    const { mask, spots } = outlineSpots(picture, brush, marks);
    assert.equal(spots, 2);
    for (const speck of specks) assert.equal(mask[speck.y * width + speck.x], 1, `the speck at ${speck.x} is outlined`);
    const fixed = fillSpots(picture, mask);
    for (const speck of specks) {
      const [r] = pixel(fixed, speck.x, speck.y);
      assert.ok(Math.abs(r! - PINK[0]!) < 12, `the speck at ${speck.x} is painted out`);
    }
  });

  it("fills the brush whole where nothing in it stands apart", () => {
    const flat: SpotPicture = { width: 10, height: 10, channels: 3, data: new Uint8Array(300).fill(128) };
    const brush = brushMask(10, 10, [{ x: 0.5, y: 0.5, r: 0.2 }]);
    assert.deepEqual(outlineSpots(flat, brush).mask, brush);
  });

  it("reads and writes FFmpeg's PAM, dropping an alpha every pixel of which is opaque", () => {
    const picture = lip();
    const written = writePam(picture);
    assert.match(new TextDecoder().decode(written.subarray(0, 80)), /DEPTH 3\nMAXVAL 255\nTUPLTYPE RGB\nENDHDR/);
    const back = readPam(written);
    assert.equal(back.channels, 3);
    assert.deepEqual(pixel(back, SPECK.x, SPECK.y), RED);
    const clear = lip();
    clear.data[3] = 0;
    assert.equal(readPam(writePam(clear)).channels, 4, "a picture with a clear pixel keeps its alpha");
  });
});

describe("planning a fix (design turn 297)", () => {
  it("reserves the next take naming its source, keeping what made the picture and minting a shot's filing of its own", async () => {
    const w = await fixture();
    try {
      const store = (await import("../../src/bench/store.js")).BenchStore;
      void store;
      const session = (await w.bench.store.fold())!;
      const shot = { kind: "shot" as const, productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12", productionTakeId: newId("tk"), frameArtifactId: newId("ar") };
      const source = { ...session.takes[0]!, request: { ...session.takes[0]!.request, filing: shot as never, requestedSeed: 7 } };
      const plan = planBenchFix({ ...session, takes: [source] }, { requestId: "fix-1", takeId: w.takeId, marks: PRESS, spots: 1, at: CLOCK() });
      assert.ok(plan.ok, plan.ok ? undefined : plan.reason);
      if (!plan.ok) return;
      assert.equal(plan.reserved.n, 2);
      assert.deepEqual(plan.reserved.request.fix, { sourceTakeId: w.takeId, sourceN: 1, sourceHash: w.hash, fill: "local", marks: PRESS, spots: 1 });
      assert.equal(plan.reserved.request.model, "test-image", "the fix still says what made the picture");
      assert.equal(plan.reserved.request.requestedSeed, undefined, "a seed is a generation's, not a fix's");
      const filing = plan.reserved.request.filing;
      assert.equal(filing?.kind, "shot");
      if (filing?.kind === "shot") {
        assert.equal(filing.shotId, "sh_12");
        assert.notEqual(filing.productionTakeId, shot.productionTakeId, "Accept files the fix, not its source");
        assert.notEqual(filing.frameArtifactId, shot.frameArtifactId);
      }
      // A clip on a board keeps its board, members and bounds, under identities of its own (codex on PR 3801).
      const board = { kind: "board" as const, productionId: "saltlight", sceneId: "sc_04", productionTakeId: newId("tk"), members: [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 4, takeId: newId("tk") }, { shotId: "sh_13", number: 13, startSec: 4, endSec: 7.5, takeId: newId("tk") }] };
      const clip = { ...session.takes[0]!, request: { ...session.takes[0]!.request, mode: "video" as const, params: { kind: "video" as const }, filing: board as never } };
      const ofClip = planBenchFix({ ...session, takes: [clip] }, { requestId: "fix-5", takeId: w.takeId, marks: [{ ...PRESS[0]!, frame: 3 }], spots: 1, frames: { painted: 10, total: 20 }, at: CLOCK() });
      assert.ok(ofClip.ok, ofClip.ok ? undefined : ofClip.reason);
      const boardFiling = ofClip.ok ? ofClip.reserved.request.filing : undefined;
      assert.equal(boardFiling?.kind, "board");
      if (boardFiling?.kind === "board") {
        assert.notEqual(boardFiling.productionTakeId, board.productionTakeId);
        assert.deepEqual(boardFiling.members.map(({ shotId, number, startSec, endSec }) => ({ shotId, number, startSec, endSec })), board.members.map(({ shotId, number, startSec, endSec }) => ({ shotId, number, startSec, endSec })));
        assert.ok(boardFiling.members.every((member, index) => member.takeId !== board.members[index]!.takeId));
      }
      assert.deepEqual(planBenchFix(session, { requestId: "fix-2", takeId: newId("tk"), marks: PRESS, spots: 1, at: CLOCK() }), { ok: false, reason: "That take is no longer in this session" });
      // A fix of an upscaled take is no upscale itself (design turn 297c).
      const upscaled = { ...session, takes: [{ ...session.takes[0]!, request: { ...session.takes[0]!.request, mode: "video" as const, params: { kind: "video" as const }, upscale: { sourceTakeId: newId("tk"), sourceN: 1, to: { width: 1920, height: 1080 } } as never } }] };
      const ofUpscale = planBenchFix(upscaled, { requestId: "fix-4", takeId: w.takeId, marks: [{ ...PRESS[0]!, frame: 3 }], spots: 1, frames: { painted: 10, total: 20 }, at: CLOCK() });
      assert.ok(ofUpscale.ok && ofUpscale.reserved.request.upscale === undefined && ofUpscale.reserved.request.fix !== undefined);
      // A take is fixed too now (design turn 297c); one still being made is not.
      const making = { ...session, takes: [{ ...session.takes[0]!, status: "running" as const }] };
      assert.deepEqual(planBenchFix(making as never, { requestId: "fix-3", takeId: w.takeId, marks: PRESS, spots: 1, at: CLOCK() }), { ok: false, reason: "Only a finished picture can be fixed" });
    } finally { await w.close(); }
  });
});

describe("Fix a spot on the Bench (design turn 297)", () => {
  it("lands the fix as the next take, free, from a picture with the speck painted out, the source untouched", async () => {
    const w = await fixture();
    try {
      const requestId = ulid();
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId, takeId: w.takeId, marks: PRESS });
      const answer = w.events.findLast((event): event is Extract<DomainEvent, { type: "bench.spot-fixed" }> => event.type === "bench.spot-fixed")!;
      assert.equal(answer.reason, undefined);
      assert.ok(answer.takeId);
      const session = (await w.bench.store.fold())!;
      const fix = session.takes.find((take) => take.id === answer.takeId)!;
      assert.equal(fix.n, 2);
      assert.equal(fix.status, "succeeded");
      assert.equal(session.selectedTakeId, fix.id, "the fix is on the wall");
      assert.deepEqual(fix.cost, { estimatedMicroUsd: 0, actualMicroUsd: 0 });
      assert.equal(fix.request.fix?.sourceN, 1);
      assert.equal(fix.request.fix?.spots, 1);
      const written = readPam(await readFile(join(w.worldDir, sessionMediaDir(w.sessionId, fix.id), fix.media!.file)));
      const [r] = pixel(written, SPECK.x, SPECK.y);
      assert.ok(Math.abs(r! - PINK[0]!) < 12, "the speck is painted out of the new take's picture");
      assert.deepEqual(await readFile(w.source), w.sourceBytes, "the source take's file is untouched");
      const world = JSON.parse(await readFile(join(w.worldDir, "world.json"), "utf8")) as { schemaVersion: number };
      assert.ok(world.schemaVersion >= BENCH_SPOT_FIX_SCHEMA_VERSION, "the world is raised before the record that needs it");
      // The same press again is the same take.
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId, takeId: w.takeId, marks: PRESS });
      const again = w.events.findLast((event): event is Extract<DomainEvent, { type: "bench.spot-fixed" }> => event.type === "bench.spot-fixed")!;
      assert.equal(again.takeId, answer.takeId);
      assert.equal((await w.bench.store.fold())!.takes.length, 2);
    } finally { await w.close(); }
  });

  it("refuses without FFmpeg, a take that is not a picture, and a picture that changed since it was marked", async () => {
    const without = await fixture({ ffmpeg: false });
    try {
      await without.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: without.sessionId, requestId: ulid(), takeId: without.takeId, marks: PRESS });
      assert.equal(without.events.findLast((event) => event.type === "bench.spot-fixed")?.["reason" as never], "Needs FFmpeg");
    } finally { await without.close(); }
    const w = await fixture();
    try {
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId: ulid(), takeId: newId("tk"), marks: PRESS });
      assert.equal(w.events.findLast((event) => event.type === "bench.spot-fixed")?.["reason" as never], "Only a finished picture can be fixed");
      await writeFile(w.source, Buffer.from("another picture"));
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId: ulid(), takeId: w.takeId, marks: PRESS });
      assert.equal(w.events.findLast((event) => event.type === "bench.spot-fixed")?.["reason" as never], "That picture changed since it was marked");
      assert.equal((await w.bench.store.fold())!.takes.length, 1, "a refusal leaves no take behind");
    } finally { await w.close(); }
  });

  it("writes nothing to a world closed while the spot was being painted, though the world was already raised (codex on PR 3786)", async () => {
    const w = await fixture();
    try {
      // A first fix raises the world, so raising it again checks nothing.
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId: ulid(), takeId: w.takeId, marks: PRESS });
      assert.equal(w.events.findLast((event) => event.type === "bench.spot-fixed")?.["reason" as never], undefined);
      const before = await readFile(w.bench.store.eventsPath);
      w.duringDecode.run = () => w.close();
      await w.send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId: w.sessionId, requestId: ulid(), takeId: w.takeId, marks: PRESS });
      assert.equal(w.events.findLast((event) => event.type === "bench.spot-fixed")?.["reason" as never], "That world is no longer open");
      assert.deepEqual(await readFile(w.bench.store.eventsPath), before, "the closed world's session log is as it was");
      assert.equal((await readdir(join(w.worldDir, sessionMediaDir(w.sessionId, w.takeId), ".."))).length, 2, "no take folder was made");
    } finally { await w.close(); }
  });
});

/**
 * A world with a Bench session holding one finished picture, and a coordinator whose FFmpeg is a
 * stand-in: it "decodes" any file to the lip PAM above and "encodes" a PAM by copying it, so the
 * outline, the fill and the take's landing are this module's own work end to end.
 */
async function fixture({ ffmpeg = true }: { ffmpeg?: boolean } = {}) {
  const { root, worldDir } = await makeTempRoot();
  const provider = new FsWorldProvider(root, { clock: CLOCK });
  await provider.loadWorld(WORLD_ID);
  const sessionId = newId("sess") as SessionId, takeId = newId("tk");
  const bench = (await openBenchSession(worldDir, CLOCK, { sessionId, defaultModel: { provider: "fal", model: "test-image" }, initial: { mode: "image", brief: "Ife at the table." } }))!;
  await bench.store.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "fixture",
    request: { mode: "image", brief: "Ife at the table.", provider: "fal", model: "test-image", references: [], keyframes: [], params: { kind: "image", count: 1, aspect: "16:9" } }, createdAt: CLOCK() }] });
  const media = join(worldDir, sessionMediaDir(sessionId, takeId));
  await mkdir(media, { recursive: true });
  const source = join(media, "picture.png"), sourceBytes = Buffer.from("the source picture");
  await writeFile(source, sourceBytes);
  const hash = sha256(sourceBytes).slice(0, "sha256:".length + 16);
  await bench.store.append({ type: "take-completed", takeId, media: { file: "picture.png", hash: hash as never }, cost: { estimatedMicroUsd: 40000, actualMicroUsd: 40000 }, completedAt: CLOCK() });
  const duringDecode: { run: (() => Promise<void>) | null } = { run: null };
  const runner: FfmpegRunner = {
    slateFont: "",
    async run(args) {
      const output = args.at(-1)!;
      if (args.includes("pam")) { await duringDecode.run?.(); await writeFile(output, writePam(lip())); }
      else await copyFile(args[args.indexOf("-i") + 1]!, output);
    },
  };
  const events: DomainEvent[] = [];
  const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "changes.jsonl"), appVersion: "test", observeEvent: (event) => events.push(event), ...(ffmpeg ? { ffmpeg: runner } : {}) });
  const send = (message: ClientMessage) => coordinator.dispatch(ClientMessageSchema.parse(message));
  await coordinator["refreshWorldSnapshot"](WORLD_ID);
  return { worldDir, sessionId, takeId, bench, source, sourceBytes, hash, events, send, duringDecode, close: () => provider.close() };
}
