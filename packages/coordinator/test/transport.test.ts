import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import WebSocket from "ws";
import { FrameSchema, RemoteCommandRefusalSchema, type Frame, type RemoteCommandRefusal } from "@arke-studio/contracts";
import { Transport } from "../src/transport.js";
import { FsWorldProvider } from "../src/world/provider.js";
import { emptyClientState } from "./client-state.js";
import { makeTempRoot, WORLD_ID } from "./world/helpers.js";
import { tempDir } from "./tmp.js";

const TOKEN = "a".repeat(64);
const AUTH = { token: TOKEN, allowedOrigins: ["file://", "null", "http://localhost:5173"] };

const STATE = emptyClientState();


const EVENT = {
  at: "2026-08-01T10:00:00Z",
  type: "health.changed",
  component: "voice",
  status: "starting",
} as const;

it("negotiates atomic collection pages, retains them across refreshes and resets them on reconnect", async t => {
  const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
  const port = await transport.start(); t.after(() => transport.stop());
  const client = new TestClient(port); await client.open(); t.after(() => client.close());
  client.send({ kind: "hello", token: TOKEN, retainHistory: true, pagedSnapshots: true }); await client.nextFrame(4);
  assert(client.frames.slice(0, 3).every(frame => frame.kind === "snapshot-page" && frame.page.reset));
  const initial = client.frames[3]!; assert.equal(initial.kind, "snapshot");
  if (initial.kind !== "snapshot") return;
  assert.equal(initial.collectionSnapshot, client.frames[0]!.kind === "snapshot-page" ? client.frames[0]!.snapshot : null);
  transport.broadcastSnapshot(); await client.nextFrame(5);
  assert.equal(client.frames[4]!.kind, "snapshot", "unchanged collections need no extra frames");
  client.send({ kind: "hello", token: TOKEN, retainHistory: true, pagedSnapshots: true }); await client.nextFrame(9);
  assert(client.frames.slice(5, 8).every(frame => frame.kind === "snapshot-page" && frame.page.reset));
  assert(client.frames.every((frame, i) => !i || frame.seq > client.frames[i - 1]!.seq));
});

/** One delivery to a fresh connection: every frame up to and including its snapshot barrier, and the bytes it took. */
async function deliver(port: number, hello: Record<string, unknown>): Promise<{ frames: Frame[]; bytes: number; close(): void }> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`), frames: Frame[] = [];
  let bytes = 0;
  const done = new Promise<void>((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`no snapshot barrier after ${frames.length} frames`)), 60_000);
    socket.on("message", (data) => {
      bytes += Buffer.byteLength(String(data));
      const frame = FrameSchema.parse(JSON.parse(String(data)));
      frames.push(frame);
      if (frame.kind === "snapshot") { clearTimeout(late); resolve(); }
    });
  });
  await new Promise((resolve) => socket.once("open", resolve));
  socket.send(JSON.stringify({ kind: "hello", token: TOKEN, retainHistory: true, pagedSnapshots: true, resumable: true, ...hello }));
  await done;
  return { frames, bytes, close: () => socket.close() };
}

it("a reconnect presenting the barrier it applied is sent only the rows changed since (issue 2798)", async t => {
  const { root } = await makeTempRoot();
  const provider = new FsWorldProvider(root); t.after(() => provider.close());
  const bundle = await provider.loadWorld(WORLD_ID);
  // A large world: 4,000 artifacts with 2.7 KB prompts, as the 16.85 MB reconnect was measured on.
  const prompt = "A harbour at dusk, green-white lamplight on wet black stone. ".repeat(45).slice(0, 2700);
  const artifact = (n: number) => ({ id: `ar_01J8G${String(n).padStart(21, "0")}`, kind: "image" as const, file: `art-${n}.png`, hash: "sha256:b7d24c90a13e58f6" as const,
    origin: { by: "system" as const, producedBy: "bench" }, links: [], created: "2026-07-29T11:02:00Z",
    generation: { source: "founding" as const, jobId: `jb_01J8E${String(n).padStart(21, "0")}`, genesisId: "gen", target: "key-art", label: "Key art", prompt,
      provider: "fal", model: "flux-pro-1.1", params: {}, links: [], estimatedMicroUsd: 0, costMicroUsd: null } });
  let state = { ...STATE, world: { ...bundle, artifacts: [...bundle.artifacts, ...Array.from({ length: 4000 }, (_, n) => artifact(n))] } };
  const transport = new Transport({ auth: AUTH, getSnapshot: () => state });
  const port = await transport.start(); t.after(() => transport.stop());

  const first = await deliver(port, {}); first.close();
  const barrier = first.frames.at(-1)!;
  assert(barrier.kind === "snapshot" && barrier.resume !== undefined, "the barrier carries its resume token");
  assert(first.bytes > 10_000_000, `the first delivery is every row (${first.bytes} B)`);

  const resumed = await deliver(port, { resume: barrier.resume }); resumed.close();
  assert.deepEqual(resumed.frames.map(frame => frame.kind), ["snapshot"], "nothing changed, so no pages");
  assert(resumed.bytes < 1_000_000, `an unchanged reconnect is well under 1 MB (${resumed.bytes} B)`);
  t.diagnostic(`full delivery ${first.bytes} B in ${first.frames.length} frames; resumed unchanged ${resumed.bytes} B`);

  // One artifact changed while the phone slept: one page, holding that row alone.
  const index = bundle.artifacts.length + 7, artifacts = [...state.world.artifacts];
  artifacts[index] = { ...artifacts[index]!, created: "2026-07-30T09:00:00Z" } as typeof artifacts[number];
  state = { ...state, world: { ...state.world, artifacts } };
  const second = resumed.frames.at(-1)!;
  assert(second.kind === "snapshot" && second.resume !== undefined);
  const changed = await deliver(port, { resume: second.resume }); changed.close();
  const pages = changed.frames.filter(frame => frame.kind === "snapshot-page");
  assert.equal(pages.length, 1);
  assert(pages[0]!.kind === "snapshot-page" && !pages[0]!.page.reset && pages[0]!.page.offset === index && pages[0]!.page.rows.length === 1);

  // A window of the build before resume reads barriers strictly: it is never sent a token, and a
  // token it somehow presents is not honoured (codex on PR 2859).
  const older = await deliver(port, { resumable: undefined, resume: second.resume }); older.close();
  const olderBarrier = older.frames.at(-1)!;
  assert(olderBarrier.kind === "snapshot" && olderBarrier.resume === undefined, "no token for a window that does not read one");
  assert(older.bytes > 10_000_000, "and a full delivery");

  const unknown = await deliver(port, { resume: "not-a-token" }); unknown.close();
  const firstPages = new Map<string, boolean>();
  for (const frame of unknown.frames) if (frame.kind === "snapshot-page" && !firstPages.has(frame.page.collection)) firstPages.set(frame.page.collection, frame.page.reset);
  assert.deepEqual([...firstPages.values()], [true, true, true], "an unknown token is a full delivery: every collection starts afresh");
  assert(unknown.bytes > 10_000_000);
});

class TestClient {
  private socket: WebSocket;
  readonly frames: Frame[] = [];
  /** Refusals carry no sequence and are not frames: kept apart so frame counts stay exact. */
  readonly refusals: RemoteCommandRefusal[] = [];
  private waiters: Array<() => void> = [];

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}`);
    this.socket.on("message", (data) => {
      const message: unknown = JSON.parse(String(data));
      const refusal = RemoteCommandRefusalSchema.safeParse(message);
      if (refusal.success) this.refusals.push(refusal.data);
      else this.frames.push(FrameSchema.parse(message));
      for (const w of this.waiters.splice(0)) w();
    });
  }

  async open(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.socket.once("open", resolve);
      this.socket.once("error", reject);
    });
  }

  send(msg: unknown): void {
    this.socket.send(JSON.stringify(msg));
  }

  sendRaw(raw: string): void {
    this.socket.send(raw);
  }

  async nextFrame(count = 1): Promise<void> {
    while (this.frames.length < count) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("timed out waiting for a frame")), 5_000);
        this.waiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  }

  async closed(): Promise<number> {
    return new Promise((resolve) => this.socket.once("close", (code) => resolve(code)));
  }

  close(): void {
    this.socket.close();
  }
}

describe("Transport", () => {
  it("bounds pending initialization commands and never executes a refused connection's queue", async (t) => {
    let finish!: () => void;
    const ready = new Promise<void>(resolve => { finish = resolve; });
    const seen: unknown[] = [];
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE,
      beforeInitialSnapshot: () => ready, onMessage: message => seen.push(message) });
    const port = await transport.start();
    t.after(() => transport.stop());
    const client = new TestClient(port);
    await client.open();
    const closed = client.closed();
    client.send({ kind: "hello", token: TOKEN });
    for (let i = 0; i < 33; i++) client.send({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
    assert.equal(await closed, 1008);
    finish();
    assert.deepEqual(seen, []);
    assert.deepEqual(client.frames, []);
  });

  it("retains authenticated routed commands during reconnect reconciliation and sends the snapshot first", async (t) => {
    let finish!: () => void;
    const ready = new Promise<void>(resolve => { finish = resolve; });
    const seen: string[] = [];
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE,
      beforeInitialSnapshot: () => ready,
      onMessage: message => { seen.push(message.kind); transport.broadcast(EVENT); },
    });
    const port = await transport.start();
    t.after(() => transport.stop());
    const client = new TestClient(port);
    t.after(() => client.close());
    await client.open();
    client.send({ kind: "hello", token: TOKEN });
    client.send({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual(seen, []);
    finish();
    await client.nextFrame(2);
    assert.deepEqual(client.frames.map(frame => frame.kind), ["snapshot", "event"]);
    assert.deepEqual(seen, ["open-world"]);
  });

  it("refuses missing, wrong and malformed capabilities before snapshots or pipelined commands, and logs no secrets", async (t) => {
    const logs: string[] = [], seen: unknown[] = [];
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE, onMessage: msg => seen.push(msg), log: line => logs.push(line) });
    const port = await transport.start(0);
    t.after(() => transport.stop());
    for (const token of [undefined, "b".repeat(64), "wrong", 123, null]) {
      const socket = new WebSocket("ws://127.0.0.1:" + port);
      const frames: unknown[] = [];
      socket.on("message", data => frames.push(data));
      const closed = new Promise<{ code: number; reason: string }>(resolve => socket.once("close", (code, reason) => resolve({ code, reason: String(reason) })));
      await new Promise<void>(resolve => socket.once("open", resolve));
      socket.send(JSON.stringify({ kind: "hello", token }));
      socket.send(JSON.stringify({ kind: "hello", token: TOKEN }));
      socket.send(JSON.stringify({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" }));
      assert.deepEqual(await closed, { code: 1008, reason: "session authentication required" });
      assert.equal(frames.length, 0);
    }
    assert.equal(seen.length, 0);
    assert.equal(logs.length, 5);
    assert.ok(logs.every(line => line === "refused unauthenticated WebSocket session"));
  });

  it("rejects foreign browser origins even with the capability", async (t) => {
    const logs: string[] = [];
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE, log: line => logs.push(line) });
    const port = await transport.start(0);
    t.after(() => transport.stop());
    const socket = new WebSocket("ws://127.0.0.1:" + port, { origin: "https://foreign.example" });
    const frames: unknown[] = [];
    socket.on("message", data => frames.push(data));
    const closed = new Promise<number>(resolve => socket.once("close", resolve));
    socket.on("open", () => socket.send(JSON.stringify({ kind: "hello", token: TOKEN })));
    assert.equal(await closed, 1008);
    assert.equal(frames.length, 0);
    assert.equal(logs.length, 1);
  });

  it("permits the packaged and Vite origins and rejects the previous launch's token", async (t) => {
    const token = "c".repeat(64);
    const transport = new Transport({ auth: { ...AUTH, token }, getSnapshot: () => STATE });
    const port = await transport.start(0);
    t.after(() => transport.stop());
    const stale = new TestClient(port);
    await stale.open();
    const closed = stale.closed();
    stale.send({ kind: "hello", token: TOKEN });
    assert.equal(await closed, 1008);
    for (const origin of AUTH.allowedOrigins) {
      const socket = new WebSocket("ws://127.0.0.1:" + port, { origin });
      const frame = new Promise<string>(resolve => socket.once("message", data => resolve(String(data))));
      socket.on("open", () => socket.send(JSON.stringify({ kind: "hello", token })));
      assert.equal(FrameSchema.parse(JSON.parse(await frame)).kind, "snapshot");
      socket.close();
    }
  });

  it("sends one snapshot then monotonically sequenced events (R-3)", async () => {
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN });
      await client.nextFrame(1);

      transport.broadcast(EVENT);
      transport.broadcast({ ...EVENT, status: "healthy" });
      await client.nextFrame(3);

      assert.equal(client.frames[0]!.kind, "snapshot");
      assert.deepEqual(
        client.frames.map((f) => f.seq),
        [1, 2, 3],
      );
      assert.equal(client.frames[1]!.kind, "event");
      client.close();
    } finally {
      await transport.stop();
    }
  });

  it("answers a reconnect carrying lastSeq with a fresh snapshot, never a partial replay (D4)", async () => {
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
    const port = await transport.start(0);
    try {
      const first = new TestClient(port);
      await first.open();
      first.send({ kind: "hello", token: TOKEN });
      await first.nextFrame(1);
      transport.broadcast(EVENT);
      await first.nextFrame(2);
      first.close();

      const second = new TestClient(port);
      await second.open();
      second.send({ kind: "hello", token: TOKEN, lastSeq: 2 });
      await second.nextFrame(1);
      assert.equal(second.frames[0]!.kind, "snapshot");
      assert.equal(second.frames[0]!.seq, 1, "sequence is per connection");
      second.close();
    } finally {
      await transport.stop();
    }
  });

  it("reconciles durable state before taking a reconnect snapshot", async () => {
    let reconciled = false;
    const transport = new Transport({
      auth: AUTH,
      getSnapshot: () => ({ ...STATE, worldOpenFailure: reconciled ? { worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", reason: "reconciled" } : null }),
      beforeInitialSnapshot: async () => {
        await Promise.resolve();
        reconciled = true;
      },
    });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN, lastSeq: 4 });
      await client.nextFrame(1);

      const first = client.frames[0]!;
      assert.equal(first.kind === "snapshot" && first.state.worldOpenFailure?.reason, "reconciled");
      client.close();
    } finally {
      await transport.stop();
    }
  });

  it("replays held transient prompts immediately after the fresh snapshot", async () => {
    const pending = {
      at: "2026-08-01T10:00:00Z",
      type: "permission.pending" as const,
      permissionId: "p1",
      actionClass: "future-tool",
      description: "The agent wants to use a capability Studio does not recognise yet",
      rememberable: false,
    };
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE, getInitialEvents: () => [pending] });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN });
      await client.nextFrame(2);
      assert.equal(client.frames[0]!.kind, "snapshot");
      assert.deepEqual(client.frames[1], { kind: "event", seq: 2, event: pending });
      client.close();
    } finally {
      await transport.stop();
    }
  });

  it("coalesces ten refreshes before serialization without replay, then replays again on hello", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let reads = 0, replays = 0, state = STATE;
    const transport = new Transport({ auth: AUTH, getSnapshot: () => { reads++; return state; },
      getInitialEvents: () => { replays++; return [EVENT]; } });
    t.after(() => transport.stop());
    const first = stalledWindow(transport), second = stalledWindow(transport);
    first.hello(true); second.hello(true); first.drain(); second.drain();
    assert.equal(reads, 2); assert.equal(replays, 2);
    for (let n = 0; n < 10; n++) transport.broadcastSnapshot();
    t.mock.timers.tick(249);
    assert.equal(reads, 2, "no snapshot construction or validation before the burst settles");
    state = emptyClientState({ version: "latest" });
    t.mock.timers.tick(1); first.drain(); second.drain();
    assert.equal(reads, 3, "one latest snapshot shared by both windows");
    assert.equal(replays, 2);
    for (const window of [first, second]) {
      assert.deepEqual(window.sent.map(frame => frame.kind), ["snapshot", "event", "snapshot"]);
      assert.equal(window.sent[2]!.kind === "snapshot" && window.sent[2]!.state.app.version, "latest");
    }
    first.hello(true); first.drain();
    assert.deepEqual(first.sent.slice(3).map(frame => frame.kind), ["snapshot", "event"]);
    assert.equal(replays, 3);
  });

  it("logs and skips a refresh that fails its own schema, stays up, and numbers the next one without a gap (issue 3399)", async t => {
    // A Bench session whose filed ids contradicted its plan made every refresh throw from the flush
    // timer: in the desktop that was an uncaught exception, and its error dialog froze the Studio.
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const logged: string[] = [];
    let state = STATE;
    const transport = new Transport({ auth: AUTH, getSnapshot: () => state, log: line => logged.push(line) });
    t.after(() => transport.stop());
    const window = stalledWindow(transport); window.hello(true); window.drain();
    state = { ...STATE, app: { ...STATE.app, version: 42 } } as never;
    transport.broadcastSnapshot();
    assert.doesNotThrow(() => t.mock.timers.tick(250));
    window.drain();
    assert.equal(window.sent.length, 1, "the invalid refresh was not sent");
    assert.match(logged.join("\n"), /frame not sent: snapshot failed its schema at state\.app\.version/);
    state = emptyClientState({ version: "later" });
    transport.broadcastSnapshot(); t.mock.timers.tick(250); window.drain();
    assert.equal(window.sent.length, 2);
    assert.equal(window.sent[1]!.seq, window.sent[0]!.seq + 1, "no gap in the numbering");
  });

  it("discards a pending refresh when the transport stops", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let reads = 0;
    const transport = new Transport({ auth: AUTH, getSnapshot: () => { reads++; return STATE; } });
    const window = stalledWindow(transport); window.hello(true); window.drain();
    transport.broadcastSnapshot(); await transport.stop();
    t.mock.timers.tick(250); window.drain();
    assert.equal(reads, 1); assert.equal(window.sent.length, 1);
  });

  it("keeps a save's authoritative snapshot ahead of its acknowledgement and later refreshes", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let state = STATE;
    const transport = new Transport({ auth: AUTH, getSnapshot: () => state });
    const window = stalledWindow(transport); window.hello(true);
    state = emptyClientState({ version: "saved" });
    transport.broadcastSnapshot();
    transport.broadcastSnapshot({ immediate: true });
    transport.broadcast({ at: EVENT.at, type: "production-narrative.saved", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
      productionId: "the-crossing", requestId: "01J8F3K2QW9VZX4N7M0RTYB6HD" });
    state = emptyClientState({ version: "later" });
    transport.broadcastSnapshot(); t.mock.timers.tick(250); window.drain();
    assert.deepEqual(window.sent.map(frame => frame.kind), ["snapshot", "snapshot", "event", "snapshot"]);
    assert.equal(window.sent[1]!.kind === "snapshot" && window.sent[1]!.state.app.version, "saved");
    assert.equal(window.sent[3]!.kind === "snapshot" && window.sent[3]!.state.app.version, "later");
  });

  it("routes non-hello messages to the coordinator only after hello", async () => {
    const seen: unknown[] = [];
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE, onMessage: (m) => seen.push(m) });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN });
      await client.nextFrame(1);
      client.send({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(seen.length, 1);

      const rude = new TestClient(port);
      await rude.open();
      rude.send({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
      assert.equal(await rude.closed(), 1008);
      client.close();
    } finally {
      await transport.stop();
    }
  });

  it("closes a connection that sends a malformed message rather than guessing", async () => {
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.sendRaw("not json at all");
      assert.equal(await client.closed(), 1002);
    } finally {
      await transport.stop();
    }
  });

  it("drops a message this build's schema does not know, and keeps the session (review 2026-08-22)", async () => {
    // Valid JSON that fails the schema is version skew — a renderer one build ahead sends a
    // frame this coordinator has never heard of. Closing the socket for that made the whole app
    // read as disconnected on one keystroke; the message is dropped, said so, and life goes on.
    const dropped: string[] = [];
    const seen: unknown[] = [];
    const transport = new Transport({ auth: AUTH,
      getSnapshot: () => STATE,
      onMessage: (m) => seen.push(m),
      log: (line) => dropped.push(line),
    });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN });
      await client.nextFrame(1);

      client.send({ kind: "a-message-from-the-future", payload: { bold: true } });
      client.send({ kind: "open-world", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
      await new Promise((r) => setTimeout(r, 200));

      assert.equal(seen.length, 1, "the message after the unknown one still arrived");
      assert.equal(dropped.length, 1, "and the drop was said, not swallowed");

      transport.broadcast(EVENT);
      await client.nextFrame(2);
      assert.equal(client.frames[1]!.kind, "event", "the connection is still live both ways");
      assert.deepEqual(client.refusals, [], "a kind from a newer build with nothing to correlate stays a quiet drop");
      client.close();
    } finally {
      await transport.stop();
    }
  });

  it("answers a malformed command with a refusal carrying its request id (issue 2778)", async () => {
    // Dropped without a reply, the screen that sent it held its controls disabled for good.
    const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE, log: () => {} });
    const port = await transport.start(0);
    try {
      const client = new TestClient(port);
      await client.open();
      client.send({ kind: "hello", token: TOKEN });
      await client.nextFrame(1);

      client.send({ kind: "generate-performance", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H1" });
      client.send({ kind: "a-message-from-the-future", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H2", token: TOKEN });
      for (let waited = 0; client.refusals.length < 2 && waited < 5_000; waited += 25) await new Promise((r) => setTimeout(r, 25));

      assert.deepEqual(client.refusals, [
        { kind: "command-refused", refused: "invalid", command: "generate-performance", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H1" },
        { kind: "command-refused", refused: "invalid", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H2" },
      ]);
      assert.ok(!JSON.stringify(client.refusals).includes(TOKEN), "nothing but the kind and the id is read back");
      assert.equal(client.frames.length, 1, "a refusal is not a frame and takes no sequence number");
      client.close();
    } finally {
      await transport.stop();
    }
  });
});

/**
 * The read-only media route, end to end (issue 477).
 *
 * `parseByteRange` is unit-tested next door; what is proved here is the plumbing around it — that
 * a ranged request comes back 206 with a `Content-Range` a `<video>` can seek against, that an
 * artifact's markdown arrives with a text content type the viewer can read and its bytes intact,
 * and that the resolver's refusal is a 404 rather than anything the renderer could work around.
 */
describe("the media route", () => {
  const CLIP = Buffer.from("0123456789abcdefghij");
  // Blank lines, trailing space and a final newline: the parts a viewer would quietly eat.
  const NOTE = ["# Saltlight", "", "One night on the Vigil.   ", "", ""].join("\n");

  /** A transport serving one world's artifacts through the real resolver; base URL of that world. */
  async function serving(t: TestContext): Promise<string> {
    const root = await tempDir("arke-media-route-");
    await mkdir(join(root, "worlds", "the-undersong", "artifacts"), { recursive: true });
    await writeFile(join(root, "worlds", "the-undersong", "artifacts", "vigil.mp4"), CLIP);
    await writeFile(join(root, "worlds", "the-undersong", "artifacts", "treatment.md"), NOTE, "utf8");
    await writeFile(join(root, "worlds", "the-undersong", "artifacts", "treatment.md.json"), "{}", "utf8");
    const provider = new FsWorldProvider(root, { clock: () => "2026-08-26T10:00:00.000Z" });
    const transport = new Transport({ auth: AUTH,
      getSnapshot: () => STATE,
      // The same one line the coordinator wires up, so the route under test is the real one.
      serveFile: async (urlPath) => {
        const match = /^\/media\/([^/]+)\/(.+)$/.exec(urlPath);
        return match ? await provider.serveMedia(match[1]!, match[2]!) : null;
      },
    });
    const port = await transport.start(0);
    t.after(async () => {
      await transport.stop();
      await provider.close();
    });
    return `http://127.0.0.1:${port}/media/the-undersong`;
  }

  it("requires a media capability and only returns CORS headers for allowed origins", async (t) => {
    const base = await serving(t);
    const url = base + "/artifacts/vigil.mp4";
    for (const suffix of ["", "?token=wrong", "?token=" + "b".repeat(64)]) {
      const res = await fetch(url + suffix);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get("access-control-allow-origin"), null);
      await res.text();
    }
    const blocked = await fetch(url, { headers: { Authorization: "Bearer " + TOKEN, Origin: "https://foreign.example" } });
    assert.equal(blocked.status, 401);
    await blocked.text();
    for (const Origin of AUTH.allowedOrigins) {
      const res = await fetch(url, { headers: { Authorization: "Bearer " + TOKEN, Origin, Range: "bytes=4-8" } });
      assert.equal(res.status, 206);
      assert.equal(res.headers.get("access-control-allow-origin"), Origin);
      assert.equal(res.headers.get("vary"), "Origin");
      assert.equal(await res.text(), "45678");
    }
  });

  it("sends the whole file when nothing was asked for, and says it takes ranges", async (t) => {
    const base = await serving(t);
    const res = await fetch(`${base}/artifacts/vigil.mp4?token=${TOKEN}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("content-length"), String(CLIP.length));
    assert.equal(Buffer.from(await res.arrayBuffer()).toString(), CLIP.toString());
  });

  it("answers a range with 206 and the window it actually sent — what seeking runs on", async (t) => {
    const base = await serving(t);
    const res = await fetch(`${base}/artifacts/vigil.mp4?token=${TOKEN}`, { headers: { Range: "bytes=4-8" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), `bytes 4-8/${CLIP.length}`);
    assert.equal(res.headers.get("content-length"), "5");
    assert.equal(await res.text(), "45678");

    // The suffix form a player sends looking for the trailing atoms — the one that reads backwards.
    const tail = await fetch(`${base}/artifacts/vigil.mp4?token=${TOKEN}`, { headers: { Range: "bytes=-4" } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get("content-range"), `bytes 16-19/${CLIP.length}`);
    assert.equal(await tail.text(), "ghij");
  });

  it("refuses a window past the end with 416 rather than a short body", async (t) => {
    const base = await serving(t);
    const res = await fetch(`${base}/artifacts/vigil.mp4?token=${TOKEN}`, { headers: { Range: "bytes=900-999" } });
    assert.equal(res.status, 416);
    assert.equal(res.headers.get("content-range"), `bytes */${CLIP.length}`);
  });

  it("serves an artifact's markdown as text, whitespace and line endings intact", async (t) => {
    const base = await serving(t);
    const res = await fetch(`${base}/artifacts/treatment.md?token=${TOKEN}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.equal(await res.text(), NOTE);
  });

  it("404s what the resolver refuses — the sidecar beside the file included", async (t) => {
    const base = await serving(t);
    for (const path of ["artifacts/treatment.md.json", "artifacts/../world.json", "artifacts/missing.mp4"]) {
      assert.equal((await fetch(`${base}/${path}?token=${TOKEN}`)).status, 404, `served ${path}`);
    }
  });
});


it("session verification identifies Arke only after capability and origin authentication", async (t) => {
  const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
  const port = await transport.start(0);
  t.after(() => transport.stop());
  for (const [token, origin, expected] of [[TOKEN, "http://localhost:5173", 204], ["bad", "http://localhost:5173", 401], [TOKEN, "http://other.invalid", 401]] as const) {
    const response = await fetch(`http://127.0.0.1:${port}/session`, { method: "HEAD", headers: { Authorization: "Bearer " + token, Origin: origin } });
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("X-Arke-Session"), expected === 204 ? "authenticated" : null);
    assert.equal(await response.text(), "");
  }
});

it("compacts request bodies, retains unchanged history only when negotiated, and reconnects with full history", async t => {
  const { JobSchema } = await import("@arke-studio/contracts");
  const job = JobSchema.parse({ id: "jb_01J8F3K2QW9VZX4N7M0RTYB6HC", idempotencyKey: "01J8F3K2QW9VZX4N7M0RTYB6HC",
    worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", target: { kind: "voice-preview" }, capability: "voice-tts", provider: "test", model: "voice",
    params: { text: "private words".repeat(10000), purpose: "audiobook", blocks: ["one", "two"] },
    estimatedMicroUsd: 123, status: "running", createdAt: "2026-10-16T10:00:00Z", updatedAt: "2026-10-16T10:00:00Z" });
  let state = emptyClientState({ jobs: [job] });
  const transport = new Transport({ auth: AUTH, getSnapshot: () => state, getInitialEvents: () => [EVENT] });
  const port = await transport.start(); t.after(() => transport.stop());
  const client = new TestClient(port); await client.open(); t.after(() => client.close());
  client.send({ kind: "hello", token: TOKEN, retainHistory: true }); await client.nextFrame(2);
  const first = client.frames[0]!; assert.equal(first.kind, "snapshot");
  if (first.kind !== "snapshot") return;
  assert.equal(first.retainedHistory, undefined); assert.equal(first.state.app.jobs[0]!.params.text, undefined);
  assert.deepEqual(first.state.app.jobs[0]!.params.blocks, ["one", "two"]);
  assert.equal(job.params.text, "private words".repeat(10000), "projection does not mutate queue authority");
  transport.broadcastSnapshot(); await client.nextFrame(3);
  const refresh = client.frames[2]!; assert.equal(refresh.kind, "snapshot");
  if (refresh.kind !== "snapshot") return;
  assert.deepEqual(refresh.retainedHistory, ["jobs", "ledger"]); assert.deepEqual(refresh.state.app.jobs, []);
  state = { ...state, app: { ...state.app, jobs: [{ ...job, status: "succeeded" }] } };
  transport.broadcast({ type: "job.updated", at: job.updatedAt, job: state.app.jobs[0]! });
  transport.broadcastSnapshot(); await client.nextFrame(5);
  const update = client.frames[3]!; assert.equal(update.kind, "event");
  if (update.kind === "event" && update.event.type === "job.updated") assert.equal(update.event.job.params.text, undefined);
  const changed = client.frames[4]!;
  if (changed.kind === "snapshot") {
    assert.deepEqual(changed.retainedHistory, ["ledger"]);
    assert.equal(changed.state.app.jobs[0]!.status, "succeeded");
  }
  const returning = new TestClient(port); await returning.open(); t.after(() => returning.close());
  returning.send({ kind: "hello", token: TOKEN, lastSeq: 5, retainHistory: true }); await returning.nextFrame(2);
  const restored = returning.frames[0]!;
  if (restored.kind === "snapshot") { assert.equal(restored.retainedHistory, undefined); assert.equal(restored.state.app.jobs.length, 1); }
  client.send({ kind: "hello", token: TOKEN });
  client.send({ kind: "hello", token: TOKEN, retainHistory: true }); await client.nextFrame(7);
  const retried = client.frames[5]!;
  if (retried.kind === "snapshot") assert.equal(retried.state.app.jobs[0]!.params.text, undefined, "fallback cannot downgrade negotiation");
  transport.broadcastSnapshot(); await client.nextFrame(8);
  const retained = client.frames[7]!;
  if (retained.kind === "snapshot") assert.deepEqual(retained.retainedHistory, ["jobs", "ledger"], "legacy fallback emitted no duplicate full snapshot");
  const legacyClient = new TestClient(port); await legacyClient.open(); t.after(() => legacyClient.close());
  legacyClient.send({ kind: "hello", token: TOKEN }); await legacyClient.nextFrame(2);
  const legacy = legacyClient.frames[0]!;
  if (legacy.kind === "snapshot") { assert.equal(legacy.retainedHistory, undefined); assert.equal(legacy.state.app.jobs[0]!.params.text, job.params.text); }
  assert.deepEqual(client.frames.map(f => f.seq), Array.from({ length: 8 }, (_, i) => i + 1));
});

/** A window that is not reading: every write waits until the test lets it complete. */
function stalledWindow(transport: Transport) {
  const sent: Frame[] = [];
  const done: Array<() => void> = [];
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    send(text: string, callback: (error?: Error) => void) { sent.push(FrameSchema.parse(JSON.parse(text))); done.push(() => callback()); },
    close() { socket.readyState = 2; },
    terminate() {},
  });
  (transport as unknown as { accept(socket: unknown, origin: string | undefined): void }).accept(socket, undefined);
  return {
    sent,
    hello: (retainHistory: boolean, pagedSnapshots = false) => socket.emit("message", Buffer.from(JSON.stringify({ kind: "hello", token: TOKEN, ...(retainHistory ? { retainHistory } : {}), ...(pagedSnapshots ? { pagedSnapshots } : {}) }))),
    drain: () => { while (done.length) done.shift()!(); },
    closed: () => socket.readyState !== 1,
  };
}

it("hands a window that fell behind only the newest refresh, every event in order, and history it has not got (2026-10-24)", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { JobSchema } = await import("@arke-studio/contracts");
  const job = JobSchema.parse({ id: "jb_01J8F3K2QW9VZX4N7M0RTYB6HC", idempotencyKey: "01J8F3K2QW9VZX4N7M0RTYB6HC",
    worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", target: { kind: "voice-preview" }, capability: "voice-tts", provider: "test", model: "voice",
    params: { purpose: "audiobook" }, estimatedMicroUsd: 1, status: "running", createdAt: "2026-10-24T11:00:00Z", updatedAt: "2026-10-24T11:00:00Z" });
  let state = emptyClientState({ jobs: [job] });
  const transport = new Transport({ auth: AUTH, getSnapshot: () => state });
  const window = stalledWindow(transport);
  window.hello(true);
  // The hello's snapshot is being written; the window reads nothing while three refreshes are asked.
  transport.broadcastSnapshot(); t.mock.timers.tick(250);
  const succeeded = { ...job, status: "succeeded" as const, updatedAt: "2026-10-24T11:01:00Z" };
  state = { ...state, app: { ...state.app, jobs: [succeeded] } };
  transport.broadcast({ type: "job.updated", at: succeeded.updatedAt, job: succeeded });
  transport.broadcastSnapshot(); t.mock.timers.tick(250);
  transport.broadcast(EVENT);
  transport.broadcastSnapshot(); t.mock.timers.tick(250);
  t.mock.timers.tick(250); window.drain(); window.drain();
  assert.equal(window.closed(), false);
  assert.deepEqual(window.sent.map((frame) => frame.kind === "event" ? frame.event.type : "snapshot"), ["snapshot", "job.updated", "health.changed", "snapshot"]);
  const [hello, , , refresh] = window.sent;
  assert.equal(hello?.kind === "snapshot" && hello.retainedHistory, undefined);
  // The jobs changed after the hello's snapshot. The refreshes that would have carried them were
  // replaced, so the one that arrives carries them, rather than saying the window holds them.
  assert.ok(refresh?.kind === "snapshot");
  if (refresh?.kind === "snapshot") {
    assert.deepEqual(refresh.retainedHistory, ["ledger"]);
    assert.equal(refresh.state.app.jobs[0]!.status, "succeeded");
  }
  assert.deepEqual(window.sent.map((frame) => frame.seq), [1, 3, 5, 6], "queued supersession preserves monotonic sequence gaps");
  // Nothing changed since: the next refresh may say the window holds the history now.
  transport.broadcastSnapshot(); t.mock.timers.tick(250); window.drain();
  const next = window.sent.at(-1);
  assert.ok(next?.kind === "snapshot" && next.retainedHistory?.includes("jobs"));
});

it("coalesces unchanged paged refreshes without dropping the initial collection barrier or events", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const transport = new Transport({ auth: AUTH, getSnapshot: () => STATE });
  const window = stalledWindow(transport);
  window.hello(true, true);
  for (let n = 0; n < 100; n++) transport.broadcastSnapshot();
  transport.broadcast(EVENT);
  transport.broadcastSnapshot();
  t.mock.timers.tick(250); window.drain();
  assert.equal(window.closed(), false);
  assert.equal(window.sent.filter(frame => frame.kind === "snapshot-page").length, 3);
  assert.equal(window.sent.filter(frame => frame.kind === "snapshot").length, 2);
  assert.equal(window.sent.filter(frame => frame.kind === "event").length, 1);
  assert.equal(window.sent[3]!.kind, "snapshot", "the first collection barrier is retained");
  assert(window.sent.every((frame, index) => !index || frame.seq > window.sent[index - 1]!.seq));
});

it("replaces a waiting paged refresh that changed rows, measured against what the window holds (issue 3393)", async t => {
  // A refresh whose pages changed anything was always kept. The Juju world's barrier is about
  // 21 MB, so two waiting passed the 32 MiB limit and the window was dropped as each board landed.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { JobSchema } = await import("@arke-studio/contracts");
  const job = (id: string) => JobSchema.parse({ id, idempotencyKey: id.slice(3), worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", target: { kind: "voice-preview" },
    capability: "voice-tts", provider: "test", model: "voice", params: { purpose: "audiobook" }, estimatedMicroUsd: 1, status: "running",
    createdAt: "2026-11-30T19:00:00Z", updatedAt: "2026-11-30T19:00:00Z" });
  const done = <T extends object>(running: T) => ({ ...running, status: "succeeded" as const, updatedAt: "2026-11-30T19:01:00Z" });
  const a = job("jb_01J8F3K2QW9VZX4N7M0RTYB6HA"), b = job("jb_01J8F3K2QW9VZX4N7M0RTYB6HB");
  let state = emptyClientState({ jobs: [a, b] });
  const transport = new Transport({ auth: AUTH, getSnapshot: () => state });
  const window = stalledWindow(transport);
  window.hello(true, true);
  // The hello's delivery is being written; the window reads nothing while two refreshes are asked.
  state = emptyClientState({ jobs: [done(a), b] }); transport.broadcastSnapshot(); t.mock.timers.tick(250);
  state = emptyClientState({ jobs: [done(a), done(b)] }); transport.broadcastSnapshot(); t.mock.timers.tick(250);
  window.drain(); window.drain();
  assert.equal(window.closed(), false);
  const barriers = window.sent.filter(frame => frame.kind === "snapshot");
  assert.equal(barriers.length, 2, "the hello's delivery and one refresh: the first refresh was replaced");
  const refreshed = window.sent.slice(window.sent.indexOf(barriers[0]!) + 1).flatMap(frame => frame.kind === "snapshot-page" && frame.page.collection === "jobs"
    ? frame.page.rows.map((row, index) => [frame.page.offset + index, (row as { status: string }).status]) : []);
  assert.deepEqual(refreshed, [[0, "succeeded"], [1, "succeeded"]], "the replacement carries the dropped refresh's change as well as its own");
  assert(window.sent.every((frame, index) => !index || frame.seq > window.sent[index - 1]!.seq));
});

it("delivers an initial snapshot with more than 256 pages without overflowing the waiting queue", () => {
  const ledger = Array.from({ length: 66_000 }, () => ({ ts: "2026-11-01T00:00:00Z", worldId: "0".repeat(26), jobId: "jb_" + "0".repeat(26),
    provider: "test", model: "voice", outcome: "succeeded" as const, estimatedMicroUsd: 1, actualMicroUsd: 1 }));
  const transport = new Transport({ auth: AUTH, getSnapshot: () => emptyClientState({ ledger }), getInitialEvents: () => [EVENT] });
  const window = stalledWindow(transport);
  window.hello(true, true);
  assert.equal(window.closed(), false, "queuing the initial sync does not require any send callback to have completed");
  assert.equal(window.sent.length, 1, "only one page is written at a time");
  window.drain();
  assert.equal(window.closed(), false);
  const pages = window.sent.filter(frame => frame.kind === "snapshot-page");
  assert(pages.length > 256);
  assert.equal(pages.filter(frame => frame.page.collection === "ledger").reduce((sum, frame) => sum + frame.page.rows.length, 0), ledger.length);
  assert.equal(window.sent.at(-2)!.kind, "snapshot");
  assert.equal(window.sent.at(-1)!.kind, "event");
  assert(window.sent.every((frame, index) => !index || frame.seq > window.sent[index - 1]!.seq));
});
