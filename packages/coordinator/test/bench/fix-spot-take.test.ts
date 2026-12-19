import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BENCH_SPOT_FIX_TAKE_SCHEMA_VERSION, benchFixLine, benchFollowRuns, ClientMessageSchema, newId, ulid, type ClientMessage, type DomainEvent, type SessionId } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { artifactShortHash } from "../../src/artifacts/short-hash.js";
import { openBenchSession } from "../../src/bench/service.js";
import { sessionMediaDir } from "../../src/bench/store.js";
import { findCuts, findSpot, followCoarse, SpotPainter, spotAtPress, type FollowPlan } from "../../src/bench/spot-follow.js";
import { followTake, paintTake, rawFrames } from "../../src/bench/spot-take.js";
import { createNodeFfmpegRunner } from "../../src/media/node-media-host.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * Fix a spot on a take (design turn 297c): one press followed through the take's frames and
 * painted out of each, stopping at a cut to another set-up. Drawn small: a dark red dot crossing
 * a pink lip, then a cut to a teal room with a dot of its own, which is not the one pressed.
 */

const CLOCK = () => "2026-12-19T10:00:00.000Z";
const PINK = [205, 120, 130], RED = [120, 10, 20], TEAL = [42, 111, 119];
const W = 160, H = 96, CUT = 32, FRAMES = 48;
/** The dot's place on a frame before the cut: moving right a pixel and a half a frame. */
const dotAt = (n: number) => ({ x: 30 + n * 1.5 + 2.5, y: 48.5 });

/** One frame as the take draws it: the pink lip with the dot, or after the cut the teal room with another. */
function drawn(n: number): Uint8Array {
  const data = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const at = (y * W + x) * 3;
    if (n < CUT) {
      const dot = dotAt(n), inDot = Math.abs(x + 0.5 - dot.x) <= 2.5 && Math.abs(y + 0.5 - dot.y) <= 2.5;
      data.set(inDot ? RED : PINK, at);
    } else {
      data.set(Math.abs(x - 100) <= 2 && Math.abs(y - 22) <= 2 ? RED : TEAL, at);
    }
  }
  return data;
}
const grey = (frame: Uint8Array) => {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = (frame[i * 3]! * 77 + frame[i * 3 + 1]! * 150 + frame[i * 3 + 2]! * 29) >> 8;
  return out;
};
const near = (a: readonly number[], b: readonly number[], by: number) => a.every((v, i) => Math.abs(v - b[i]!) <= by);
const pixel = (frame: Uint8Array, x: number, y: number) => [...frame.subarray((Math.floor(y) * W + Math.floor(x)) * 3, (Math.floor(y) * W + Math.floor(x)) * 3 + 3)];

describe("following a take's spot (design turn 297c)", () => {
  it("finds the cut between set-ups and follows the place both ways from the press, stopping there", () => {
    const take = { width: W, height: H, scale: 1, frames: Array.from({ length: FRAMES }, (_, n) => grey(drawn(n))) };
    assert.deepEqual([...findCuts(take)], [CUT]);
    const press = dotAt(10);
    const places = followCoarse(take, [{ frame: 10, x: press.x, y: press.y, r: 2.5 }]);
    for (let n = 0; n < CUT; n++) {
      const place = places[n];
      assert.ok(place !== null && place !== undefined, `frame ${n} is followed`);
      assert.ok(Math.hypot(place.x - dotAt(n).x, place.y - dotAt(n).y) <= 2, `frame ${n} is followed to the dot: ${place.x},${place.y}`);
    }
    for (let n = CUT; n < FRAMES; n++) assert.equal(places[n], null, `frame ${n}, after the cut, is not followed`);
  });

  it("takes the pressed speck's own colour, not its highlight's, and its size", () => {
    const data = new Uint8Array(W * H * 3);
    for (let at = 0; at < W * H; at++) data.set(PINK, at * 3);
    // A shiny bead: dark red, radius 6, a white highlight up and left in it.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - 80, y + 0.5 - 48);
      if (d <= 6) data.set(Math.hypot(x + 0.5 - 78, y + 0.5 - 46) <= 1.5 ? [250, 245, 245] : RED, (y * W + x) * 3);
    }
    const found = spotAtPress({ width: W, height: H, channels: 3, data }, { x: 81 / W, y: 50 / H, r: 12 / W });
    assert.ok(found !== null);
    assert.ok(near(found.model.colour, RED, 12), `the bead's colour: ${found.model.colour}`);
    assert.ok(found.place.r > 4 && found.place.r < 9, `the bead's size: ${found.place.r}`);
    assert.ok(Math.hypot(found.place.x - 80, found.place.y - 48) < 2, `the bead's centre: ${found.place.x},${found.place.y}`);
    assert.equal(spotAtPress({ width: W, height: H, channels: 3, data: new Uint8Array(W * H * 3).fill(128) }, { x: 0.5, y: 0.5, r: 0.05 }), null, "nothing stands apart on a plain frame");
  });

  it("takes no highlight beside the spot, outside its box, into the fill (codex on PR 3801)", () => {
    const width = 40, height = 40, data = new Uint8Array(width * height * 3).fill(128);
    const paint = (x: number, y: number, value: number) => data.fill(value, (y * width + x) * 3, (y * width + x) * 3 + 3);
    for (let y = 17; y < 23; y++) for (let x = 17; x < 23; x++) paint(x, y, 20);
    paint(24, 19, 255);
    const found = findSpot({ width, height, channels: 3, data }, { x: 20, y: 20 }, { colour: [20, 20, 20], r: 3.4 });
    assert.ok(found !== null);
    assert.equal(found.mask[20 * width + 20], 1, "the spot is taken");
    assert.equal(found.mask[19 * width + 24], 0, "the white pixel two to its right is left");
  });

  it("paints the dot out of every followed frame and leaves the other set-up as it was", () => {
    const take = { width: W, height: H, scale: 1, frames: Array.from({ length: FRAMES }, (_, n) => grey(drawn(n))) };
    const pressFrame = drawn(10), press = dotAt(10);
    const at = spotAtPress({ width: W, height: H, channels: 3, data: pressFrame }, { x: press.x / W, y: press.y / H, r: 8 / W })!;
    const plan: FollowPlan = { frames: FRAMES, width: W, height: H, places: followCoarse(take, [{ frame: 10, ...at.place }]), presses: [{ frame: 10, ...at }] };
    const painter = new SpotPainter(plan);
    for (let n = 0; n < FRAMES; n++) {
      const frame = drawn(n);
      painter.paint(frame);
      if (n < CUT) {
        const dot = dotAt(n);
        assert.ok(near(pixel(frame, dot.x, dot.y), PINK, 14), `frame ${n}: the dot is lip again: ${pixel(frame, dot.x, dot.y)}`);
      } else {
        assert.deepEqual(frame, drawn(n), `frame ${n}, another set-up, is untouched`);
      }
    }
    assert.ok(painter.states.slice(0, CUT).every((state) => state !== "off"));
    assert.ok(painter.states.slice(CUT).every((state) => state === "off"));
    const runs = benchFollowRuns(painter.states);
    assert.deepEqual(runs.at(-1), { from: CUT, to: FRAMES - 1, state: "off" });
  });

  it("says a take's fix in the wall's line with the frames it painted", () => {
    assert.equal(benchFixLine({ sourceTakeId: "tk_1" as never, sourceN: 1, sourceHash: "sha256:0" as never, fill: "local", marks: [{ x: 0.5, y: 0.5, r: 0.01, frame: 10 }], spots: 1, frames: { painted: 336, total: 582 } }),
      "Local fill · 1 spot · 336 of 582 frames · from Take 1");
  });
});

// --- With the app's own FFmpeg, where there is one -------------------------------------------

const ffmpegPath = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const available = (() => { try { execFileSync(ffmpegPath, ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

/** Bytes arriving in uneven pieces, as a pipe gives them. */
async function* chunks() { yield new Uint8Array([1, 2, 3]); yield new Uint8Array([4]); yield new Uint8Array([5, 6, 7, 8, 9]); }

/** The take as a file: the frames above, at 24 a second, with a tone for its sound. */
async function takeFile(dir: string): Promise<string> {
  const raw = join(dir, "frames.rgb"), file = join(dir, "take.mp4");
  await writeFile(raw, Buffer.concat(Array.from({ length: FRAMES }, (_, n) => Buffer.from(drawn(n)))));
  execFileSync(ffmpegPath, ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${W}x${H}`, "-framerate", "24", "-i", raw,
    "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-crf", "8", "-g", "12", "-pix_fmt", "yuv444p",
    "-c:a", "aac", "-shortest", file]);
  await rm(raw);
  return file;
}
const decoded = (file: string) => {
  const bytes = execFileSync(ffmpegPath, ["-v", "error", "-i", file, "-map", "0:v:0", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  return Array.from({ length: bytes.length / (W * H * 3) }, (_, n) => new Uint8Array(bytes.subarray(n * W * H * 3, (n + 1) * W * H * 3)));
};
const streams = (file: string) => execFileSync(ffmpegPath.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace("ffmpeg", "ffprobe")), ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file]).toString().trim().split(/\s+/);

describe("Fix a spot on a take, with FFmpeg (design turn 297c)", { skip: !available && "no FFmpeg" }, () => {
  it("cuts raw frames out of a stream however it arrives", async () => {
    const frames: number[][] = [];
    for await (const frame of rawFrames(chunks(), 4)) frames.push([...frame]);
    assert.deepEqual(frames, [[1, 2, 3, 4], [5, 6, 7, 8]]);
  });

  it("writes the next take with the dot gone, every frame there, its sound kept", async () => {
    const dir = await mkdtemp(join(tmpdir(), "arke-fix-take-"));
    try {
      const ffmpeg = createNodeFfmpegRunner(ffmpegPath, "");
      const source = await takeFile(dir), target = join(dir, "fixed.mp4"), signal = new AbortController().signal;
      const press = dotAt(10);
      const plan = await followTake(ffmpeg, source, { width: W, height: H, frameRate: 24 }, [{ x: press.x / W, y: press.y / H, r: 8 / W, frame: 10 }], signal);
      assert.ok(plan !== null);
      const painted = await paintTake(ffmpeg, source, { width: W, height: H, frameRate: 24 }, plan, signal, { target, crops: true });
      assert.equal(painted.states.length, FRAMES);
      assert.ok(painted.painted >= CUT - 2, `painted ${painted.painted} of ${CUT}`);
      assert.match(painted.sprite ?? "", /^data:image\/jpeg;base64,/);
      assert.equal(painted.crops.length, 8);
      const out = decoded(target);
      assert.equal(out.length, FRAMES, "the same length");
      for (let n = 0; n < CUT; n++) assert.ok(near(pixel(out[n]!, dotAt(n).x, dotAt(n).y), PINK, 24), `frame ${n}: ${pixel(out[n]!, dotAt(n).x, dotAt(n).y)}`);
      assert.ok(near(pixel(out[40]!, 100, 22), RED, 30), "the other set-up's dot is left");
      assert.deepEqual(streams(target).sort(), ["audio", "video"], "the sound is kept");
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("follows on the Bench without making anything, then fixes the take as the next one", async () => {
    const { root, worldDir } = await makeTempRoot();
    const provider = new FsWorldProvider(root, { clock: CLOCK });
    try {
      await provider.loadWorld(WORLD_ID);
      const sessionId = newId("sess") as SessionId, takeId = newId("tk");
      const bench = (await openBenchSession(worldDir, CLOCK, { sessionId, defaultModel: { provider: "fal", model: "test-video" }, initial: { mode: "video", brief: "Ife at the table." } }))!;
      await bench.store.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "fixture",
        request: { mode: "video", brief: "Ife at the table.", provider: "fal", model: "test-video", references: [], keyframes: [], params: { kind: "video", aspect: "16:9" } } as never, createdAt: CLOCK() }] });
      const media = join(worldDir, sessionMediaDir(sessionId, takeId));
      await mkdir(media, { recursive: true });
      const made = await takeFile(media);
      const bytes = await readFile(made);
      await bench.store.append({ type: "take-completed", takeId, media: { file: "take.mp4", hash: artifactShortHash(bytes) as never, info: { durationSec: 2, hasAudio: true, width: W, height: H, frameRate: 24 } },
        cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, completedAt: CLOCK() });
      const events: DomainEvent[] = [];
      const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "changes.jsonl"), appVersion: "test", observeEvent: (event) => events.push(event),
        ffmpeg: createNodeFfmpegRunner(ffmpegPath, "") });
      const send = (message: ClientMessage) => coordinator.dispatch(ClientMessageSchema.parse(message));
      await coordinator["refreshWorldSnapshot"](WORLD_ID);
      const press = dotAt(10), marks = [{ x: press.x / W, y: press.y / H, r: 8 / W, frame: 10 }];
      const eventsPath = join(worldDir, ".sessions", sessionId, "events.jsonl");
      const logBefore = await readFile(eventsPath, "utf8");

      const follow = ulid();
      await send({ kind: "bench-follow-spot", worldId: WORLD_ID, sessionId, requestId: follow, takeId, marks });
      const followed = events.findLast((event): event is Extract<DomainEvent, { type: "bench.spot-followed" }> => event.type === "bench.spot-followed" && event.requestId === follow)!;
      assert.equal(followed.reason, undefined);
      assert.equal(followed.frames, FRAMES);
      assert.deepEqual(followed.runs?.at(-1), { from: CUT, to: FRAMES - 1, state: "off" });
      assert.equal(followed.crops?.length, 8);
      assert.match(followed.sprite ?? "", /^data:image\/jpeg;base64,/);
      assert.equal(await readFile(eventsPath, "utf8"), logBefore, "a follow writes nothing");
      assert.deepEqual(await readdir(join(worldDir, ".sessions", sessionId, "media")), [takeId]);

      const fix = ulid();
      await send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId, requestId: fix, takeId, marks });
      const fixed = events.findLast((event): event is Extract<DomainEvent, { type: "bench.spot-fixed" }> => event.type === "bench.spot-fixed" && event.requestId === fix)!;
      assert.equal(fixed.reason, undefined);
      const session = (await bench.store.fold())!;
      const take = session.takes.find((candidate) => candidate.id === fixed.takeId)!;
      assert.equal(take.n, 2);
      assert.equal(take.status, "succeeded");
      assert.equal(take.media?.file, "take.mp4");
      assert.equal(take.request.mode, "video");
      assert.deepEqual(take.request.fix?.marks, marks);
      assert.equal(take.request.fix?.frames?.total, FRAMES);
      assert.ok((take.request.fix?.frames?.painted ?? 0) >= CUT - 2);
      const world = JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")) as { schemaVersion: number };
      assert.ok(world.schemaVersion >= BENCH_SPOT_FIX_TAKE_SCHEMA_VERSION, "the world is raised before a take's fix is written");
      const out = decoded(join(worldDir, sessionMediaDir(sessionId, take.id), "take.mp4"));
      assert.equal(out.length, FRAMES);
      assert.ok(near(pixel(out[20]!, dotAt(20).x, dotAt(20).y), PINK, 24), "the dot is gone from the fix");
      assert.deepEqual(await readFile(join(media, "take.mp4")), bytes, "the source take is untouched");
    } finally { await provider.close(); }
  });

  it("refuses a press with no frame on a take, and a press on nothing", async () => {
    const { root, worldDir } = await makeTempRoot();
    const provider = new FsWorldProvider(root, { clock: CLOCK });
    try {
      await provider.loadWorld(WORLD_ID);
      const sessionId = newId("sess") as SessionId, takeId = newId("tk");
      const bench = (await openBenchSession(worldDir, CLOCK, { sessionId, defaultModel: { provider: "fal", model: "test-video" }, initial: { mode: "video", brief: "x" } }))!;
      await bench.store.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "fixture",
        request: { mode: "video", brief: "x", provider: "fal", model: "test-video", references: [], keyframes: [], params: { kind: "video", aspect: "16:9" } } as never, createdAt: CLOCK() }] });
      const media = join(worldDir, sessionMediaDir(sessionId, takeId));
      await mkdir(media, { recursive: true });
      const bytes = await readFile(await takeFile(media));
      await bench.store.append({ type: "take-completed", takeId, media: { file: "take.mp4", hash: artifactShortHash(bytes) as never, info: { durationSec: 2, hasAudio: true, width: W, height: H, frameRate: 24 } },
        cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, completedAt: CLOCK() });
      const events: DomainEvent[] = [];
      const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "changes.jsonl"), appVersion: "test", observeEvent: (event) => events.push(event),
        ffmpeg: createNodeFfmpegRunner(ffmpegPath, "") });
      const send = (message: ClientMessage) => coordinator.dispatch(ClientMessageSchema.parse(message));
      await coordinator["refreshWorldSnapshot"](WORLD_ID);
      const reason = (requestId: string) => events.findLast((event): event is Extract<DomainEvent, { type: "bench.spot-fixed" }> => event.type === "bench.spot-fixed" && event.requestId === requestId)?.reason;
      const noFrame = ulid();
      await send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId, requestId: noFrame, takeId, marks: [{ x: 0.3, y: 0.5, r: 0.05 }] });
      assert.equal(reason(noFrame), "Press the spot on a paused frame");
      const nothing = ulid();
      await send({ kind: "bench-fix-spot", worldId: WORLD_ID, sessionId, requestId: nothing, takeId, marks: [{ x: 10 / W, y: 10 / H, r: 0.05, frame: 5 }] });
      assert.equal(reason(nothing), "Nothing stands apart where it was pressed");
      assert.equal((await bench.store.fold())!.takes.length, 1, "neither made a take");
    } finally { await provider.close(); }
  });
});
