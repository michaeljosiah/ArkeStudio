import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { FrameSchema, type ArtifactSidecar, type ClientState, type DomainEvent } from "@arke-studio/contracts";
import { Transport } from "../../src/transport.js";
import { CHAPTER, LEDGER, WORLD_ID, withHarness } from "./picture-harness.js";

it("ten illustrated pictures in a 4,800-artifact world do not replay held proposals or overload a slow window", { timeout: 180_000 }, async t => {
  const token = "a".repeat(64), logs: string[] = [], writes: Array<() => void> = [];
  const traffic: Array<{ event: DomainEvent } | { state: ClientState; immediate: boolean }> = [];
  const received: DomainEvent[] = [];
  let transport!: Transport, replayState: ClientState | undefined, replays = 0, reads = 0, snapshots = 0, largest = 0;
  const artifacts: ArtifactSidecar[] = Array.from({ length: 4800 }, (_, n) => ({ id: `ar_${String(n).padStart(26, "0")}`,
    kind: "image", file: `picture-${n}.png`, hash: `sha256:${"a".repeat(64)}`, links: [], created: "2026-11-01T00:00:00Z",
    origin: { by: "system", producedBy: "synthetic provenance ".repeat(150) } }));
  const socket = Object.assign(new EventEmitter(), { readyState: 1, bufferedAmount: 0,
    send(text: string, done: () => void) {
      const frame = FrameSchema.parse(JSON.parse(text));
      if (frame.kind === "snapshot") { snapshots++; largest = Math.max(largest, Buffer.byteLength(text)); }
      if (frame.kind === "event") received.push(frame.event);
      writes.push(done);
    }, close() { socket.readyState = 2; }, terminate() {},
  });
  const drain = () => { while (writes.length) writes.shift()!(); };
  try {
    await withHarness(async ({ events, send, enqueued }) => {
      await send({ kind: "illustrate-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: CHAPTER });
      const answer = events.filter((event): event is Extract<DomainEvent, { type: "illustration.finished" }> => event.type === "illustration.finished").at(-1);
      assert.equal(answer?.outcome, "proposed");
      const proposal = answer!.proposal!;
      assert.equal(proposal.rows.length, 10);
      await transport.start();
      (transport as unknown as { accept(socket: unknown, origin: undefined): void }).accept(socket, undefined);
      socket.emit("message", Buffer.from(JSON.stringify({ kind: "hello", token })));
      drain();
      assert.equal(received.filter(event => event.type === "illustration.finished").length, 26, "hello delivers all held proposals");
      received.length = 0;
      await send({ kind: "accept-illustration", worldId: WORLD_ID, productionId: LEDGER, chapterFile: CHAPTER,
        proposalId: proposal.proposalId, blocks: proposal.rows.map(row => row.block),
        confirmedMicroUsd: proposal.rows.reduce((sum, row) => sum + row.estimatedMicroUsd, 0) });
      assert.equal(enqueued.length, 10);
      assert(events.some(event => event.type === "illustration.progress" && event.progress.state === "done" && event.progress.made.length === 10));
      // Play the actual filing traffic against a blocked socket. Its clock advances by one
      // refresh window per request, independently of the time spent writing ten files to disk.
      t.mock.timers.enable({ apis: ["setTimeout"] });
      try {
        transport.broadcast({ at: "2026-11-01T00:00:00Z", type: "health.changed", component: "voice", status: "starting" });
        for (const item of traffic) {
          if ("event" in item) transport.broadcast(item.event);
          else {
            replayState = item.state;
            transport.broadcastSnapshot({ immediate: item.immediate });
            t.mock.timers.tick(250);
          }
        }
        assert(reads >= 3, "at least two large refreshes were built behind the blocked write");
        assert.equal(snapshots, 1, "only the hello snapshot has reached the socket");
        drain();
      } finally {
        t.mock.timers.reset();
      }
      assert.equal(socket.readyState, 1, logs.join("\n"));
      assert(!logs.some(line => line.includes("outbound queue limit")));
      assert.equal(replays, 1, "only hello reads the held startup events");
      assert.equal(snapshots, 2, "only the newest waiting refresh reaches the client");
      assert.deepEqual(received.filter(event => event.type === "illustration.progress"),
        events.filter(event => event.type === "illustration.progress"), "the window receives every progress event in order");
      assert(!received.some(event => event.type === "illustration.finished" && event.chapterId.startsWith("chapter-")));
      assert(largest > 13_000_000, `large-world snapshot was ${largest} bytes`);
    }, {
      transport(application) {
        transport = new Transport({ auth: { token, allowedOrigins: [] }, log: line => logs.push(line),
          getSnapshot() { reads++; const state = replayState ?? application.getSnapshot(); return state.world ? { ...state, world: { ...state.world, artifacts } } : state; },
          getInitialEvents() {
            replays++;
            // Match a large book with held proposals in 26 chapters, without paid model work.
            return (application.getInitialEvents?.() ?? []).flatMap<DomainEvent>(event => event.type === "illustration.finished"
              ? Array.from({ length: 26 }, (_, n) => ({ ...event, chapterId: `chapter-${n}` })) : [event]);
          },
        });
        return {
          broadcast(event) { if (transport.connectionCount()) traffic.push({ event }); },
          broadcastSnapshot(options) { if (transport.connectionCount()) traffic.push({ state: application.getSnapshot(), immediate: options?.immediate === true }); },
        };
      },
      async prepare(worldDir) {
        const file = join(worldDir, "productions", LEDGER, "chapters", `${CHAPTER}.md`);
        const paragraphs = Array.from({ length: 10 }, (_, n) => `Maren counts tide ${n}. ${"She checks the ledger by the water. ".repeat(30)}`);
        await writeFile(file, `${await readFile(file, "utf8")}\n\n${paragraphs.join("\n\n")}\n`);
      },
      illustrate: async input => ({ summary: "Ten moments by the water.", pictures: input.blocks.filter(block => block.text.startsWith("Maren counts tide"))
        .map((block, n) => ({ block: block.key, title: `Tide ${n}`, prompt: "Maren checks the ledger beside the water.", who: ["maren-kest"], place: null })) }),
    });
  } finally { await transport?.stop(); }
});
