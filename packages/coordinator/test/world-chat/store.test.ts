import assert from "node:assert/strict";
import { appendFile, open, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { newId, type WorldChatStoredEvent } from "@arke-studio/contracts";
import { ConversationIntegrityError, WorldChatStore } from "../../src/world-chat/store.js";
import { tempDir } from "../tmp.js";

/**
 * The conversation log is the only copy of what was said, so these are mostly about what
 * survives a crash rather than what works when nothing goes wrong (#70 §21.2).
 */

const AT = "2026-08-06T09:00:00Z";

async function store(): Promise<WorldChatStore> {
  const dir = await tempDir("arke-world-chat-");
  const id = newId("cv");
  const s = new WorldChatStore(join(dir, id));
  await s.create(id, AT);
  return s;
}

function message(text: string): WorldChatStoredEvent {
  const turnId = newId("turn");
  return {
    type: "turn.started",
    message: { id: newId("msg"), turnId, role: "user", text, attachmentIds: [], createdAt: AT },
    run: {
      id: newId("run"),
      turnId,
      basedOnConversationSeq: 0,
      status: "running",
      adapter: "opencode",
      harnessCleanup: "pending",
      contextDigest: `sha256:${"a".repeat(64)}`,
      startedAt: AT,
    },
  };
}

describe("world chat store", () => {
  it("keeps what was appended, in order, with sequences from one", async () => {
    const s = await store();
    await s.append(message("first"), { at: AT });
    await s.append(message("second"), { at: AT });

    const { events, problems } = await s.read();
    assert.equal(events.length, 2);
    assert.deepEqual(
      events.map((e) => e.seq),
      [1, 2],
    );
    assert.equal(problems.length, 0);
  });

  it("gives every append its own sequence, even from stores built separately", async () => {
    const s = await store();
    // Three files dropped into a conversation at once is three client frames, three handlers
    // started without waiting for the one before, and three stores built on the same directory.
    // Each append reads the tail to find its number, so unserialised they read the same tail and
    // claimed the same number — which is how a real conversation ended up with two seq 16s and
    // could never be wrapped up again.
    const concurrent = [new WorldChatStore(s.dir), new WorldChatStore(s.dir), new WorldChatStore(s.dir)];
    await Promise.all(concurrent.map((w, i) => w.append(message(`file ${i}`), { at: AT })));

    const { events, problems } = await new WorldChatStore(s.dir).read();
    assert.equal(events.length, 3);
    assert.deepEqual(
      events.map((e) => e.seq),
      [1, 2, 3],
      "one sequence number per record, however many stores were holding the file",
    );
    assert.deepEqual(problems, [], "and no writer mistook another's append for a foreign one");
  });

  it("forgets the tail when an append fails after the bytes may have landed", async () => {
    const s = await store();
    await s.append(message("ours"), { at: AT });

    // `sync` failing stands for every step that can throw once the record may be down — close,
    // and the digest read after it. The writer cannot know whether the bytes are there, and a
    // tail it merely believes would make it call the studio's own record a foreign write and
    // refuse every later append to this conversation until the app was restarted.
    const probe = await open(s.eventsPath, "r");
    const handles = Object.getPrototypeOf(probe) as { sync: () => Promise<void> };
    await probe.close();
    const real = handles.sync;
    handles.sync = () => Promise.reject(new Error("the device is having a moment"));
    try {
      await assert.rejects(() => s.append(message("during the wobble"), { at: AT }));
    } finally {
      handles.sync = real;
    }

    // Whatever landed, a fresh look at the file is the recovery — not a permanent refusal.
    await s.append(message("after"), { at: AT });
    const { events } = await new WorldChatStore(s.dir).read();
    assert.ok(
      events.some((e) => JSON.stringify(e).includes("after")),
      "the conversation can still be written to",
    );
    assert.deepEqual(
      events.map((e) => e.seq),
      events.map((_, i) => i + 1),
      "and its numbering is still one per record",
    );
  });

  it("re-checks a tail it may itself have torn, however often it has checked before", async () => {
    const s = await store();
    await s.append(message("ours"), { at: AT });

    // A write that puts down part of its line and then fails leaves exactly what a crash leaves —
    // but the process carries on, and this store has already spent its one repair. Without that
    // being reconsidered the retry extends the fragment, and the two halves become one line that
    // nothing can read while the append reports success.
    const probe = await open(s.eventsPath, "r");
    const handles = Object.getPrototypeOf(probe) as { appendFile: (data: string) => Promise<void> };
    await probe.close();
    const real = handles.appendFile;
    handles.appendFile = async function (this: unknown, data: string) {
      await real.call(this, data.slice(0, 30));
      throw new Error("no room left on the device");
    };
    try {
      await assert.rejects(() => s.append(message("cut in half"), { at: AT }));
    } finally {
      handles.appendFile = real;
    }

    await s.append(message("after"), { at: AT });
    const { events, problems } = await new WorldChatStore(s.dir).read();
    assert.ok(
      events.every((e) => typeof e.seq === "number"),
      "every line still parses — the fragment was cut, not extended",
    );
    assert.ok(
      events.some((e) => JSON.stringify(e).includes("after")),
      "and the record written after it is there",
    );
    assert.deepEqual(
      problems.filter((p) => p.kind === "interior-corruption"),
      [],
      "with no half-record left in the middle of the log",
    );
  });

  it("has the bytes on disk before the append resolves", async () => {
    const s = await store();
    await s.append(message("her aunt taught her the bells"), { at: AT });
    // No drain, no delay: the append's own promise is the durability guarantee, because the
    // caller's next act is to send this message to a model.
    const raw = await readFile(s.eventsPath, "utf8");
    assert.match(raw, /her aunt taught her the bells/);
    assert.ok(raw.endsWith("\n"), "a complete record ends its line");
  });

  it("treats a repeated request id as the same request", async () => {
    const s = await store();
    const first = await s.append(message("only once"), { at: AT, requestId: "req-1" });
    const again = await s.append(message("only once"), { at: AT, requestId: "req-1" });

    assert.equal(again.deduplicated, true);
    assert.equal(again.envelope.eventId, first.envelope.eventId, "the original is returned");
    const { events } = await s.read();
    assert.equal(events.length, 1, "a retry after a dropped connection must not duplicate a message");
  });

  it("takes a request id only from the record's own field, not from words that quote it (issue 2801)", async () => {
    const s = await store();
    // The id's JSON spelling is looked for before any line is parsed, so a message that is
    // exactly the id carries the same spelling, reaches the parse and has to be turned away there.
    await s.append(message("req-2"), { at: AT, requestId: "req-1" });
    const second = await s.append(message("a different request"), { at: AT, requestId: "req-2" });
    const again = await s.append(message("a different request"), { at: AT, requestId: "req-2" });

    assert.equal(second.deduplicated, false);
    assert.equal(second.envelope.seq, 2);
    assert.equal(again.envelope.eventId, second.envelope.eventId);
    assert.equal((await s.read()).events.length, 2);
  });

  // A torn tail is what the *previous* process left behind: within one instance every append is
  // fsynced and complete, so these reopen the conversation the way the app does after a crash.
  it("loses only the torn record when a write was cut short", async () => {
    const s = await store();
    await s.append(message("complete"), { at: AT });
    // The crash signature: bytes that are not yet a record and no closing newline.
    await appendFile(s.eventsPath, '{"schemaVersion":1,"seq":2,"eventId":"wce_', "utf8");

    const next = new WorldChatStore(s.dir);
    const { events, problems } = await next.read();
    assert.equal(events.length, 1, "the complete record before it survives");
    assert.equal(problems.length, 1);
    assert.equal(problems[0]!.kind, "torn-tail");
    assert.match(problems[0]!.detail, /Everything before it is intact/);
  });

  it("repairs a torn tail before extending it, rather than merging two half lines", async () => {
    const s = await store();
    await s.append(message("complete"), { at: AT });
    await appendFile(s.eventsPath, '{"schemaVersion":1,"seq":2,"partial', "utf8");

    const next = new WorldChatStore(s.dir);
    await next.append(message("after the crash"), { at: AT });

    const { events } = await next.read();
    assert.equal(events.length, 2);
    assert.equal(events[1]!.seq, 2, "the sequence continues from the last complete record");
    const raw = await readFile(next.eventsPath, "utf8");
    assert.ok(!raw.includes('"partial'), "the incomplete bytes are gone, not embedded in a record");
  });

  it("calls a mid-life change to the log a foreign write, not a crash", async () => {
    // The same bytes, arriving while the store is alive, mean another process is writing —
    // which is a different problem from a crash and must not be quietly repaired away.
    const s = await store();
    await s.append(message("ours"), { at: AT });
    await appendFile(s.eventsPath, '{"schemaVersion":1,"seq":2,"partial', "utf8");

    await assert.rejects(
      () => s.append(message("next"), { at: AT }),
      (err: unknown) => err instanceof ConversationIntegrityError && err.problem.kind === "foreign-write",
    );
  });

  it("names interior corruption instead of inventing state around it", async () => {
    const s = await store();
    await s.append(message("before"), { at: AT });
    await s.append(message("after"), { at: AT });

    const raw = await readFile(s.eventsPath, "utf8");
    const lines = raw.split("\n").filter(Boolean);
    // Corrupt the middle and leave the file otherwise well-formed: this is not a torn tail.
    await writeFile(s.eventsPath, [lines[0], "{not json at all}", lines[1]].join("\n") + "\n", "utf8");

    const fresh = new WorldChatStore(s.dir);
    const { events, problems } = await fresh.read();
    assert.equal(events.length, 2, "the readable records on both sides are kept");
    assert.equal(problems.length, 1);
    assert.equal(problems[0]!.kind, "interior-corruption");
  });

  it("refuses duplicate receipts after a foreign edit just as it refuses fresh appends", async () => {
    const s = await store();
    const event = message("original direction");
    await s.append(event, { at: AT, requestId: "same-submission" });
    const text = await readFile(s.eventsPath, "utf8");
    await writeFile(s.eventsPath, text.replace("original direction", "changed direction!"));
    await assert.rejects(s.append(event, { at: AT, requestId: "same-submission" }), ConversationIntegrityError);
  });

  it("flushes a duplicate receipt again and restores the foreign-write guard (issue 826)", async () => {
    const s = await store();
    const event = message("original direction");
    await s.append(message("before"), { at: AT });
    const probe = await open(s.eventsPath, "r");
    const handles = Object.getPrototypeOf(probe) as { sync: () => Promise<void> };
    await probe.close();
    const real = handles.sync;
    let syncs = 0;
    handles.sync = async () => { syncs++; throw new Error("sync failed"); };
    try {
      await assert.rejects(s.append(event, { at: AT, requestId: "reconfirm" }), /sync failed/);
      await assert.rejects(s.append(event, { at: AT, requestId: "reconfirm" }), /sync failed/);
      assert.equal(syncs, 2, "finding the line again cannot stand in for flushing it");
    } finally { handles.sync = real; }
    assert.equal((await s.append(event, { at: AT, requestId: "reconfirm" })).deduplicated, true);
    await writeFile(s.eventsPath, (await readFile(s.eventsPath, "utf8")).replace("original direction", "changed direction!"));
    await assert.rejects(s.append(message("after"), { at: AT }), ConversationIntegrityError);
  });

  it("refuses to append when something else has written to the log", async () => {
    const s = await store();
    await s.append(message("ours"), { at: AT });
    // Ignoring .conversations in the world watcher means nothing else will notice this.
    await appendFile(s.eventsPath, JSON.stringify({ foreign: true }) + "\n", "utf8");

    await assert.rejects(
      () => s.append(message("next"), { at: AT }),
      (err: unknown) => {
        assert.ok(err instanceof ConversationIntegrityError);
        assert.equal(err.problem.kind, "foreign-write");
        return true;
      },
    );
    const raw = await readFile(s.eventsPath, "utf8");
    assert.ok(!raw.includes('"next"'), "nothing was appended, so no record has been lost");
  });

  it("holds identity in a header that a second create cannot rewrite", async () => {
    const dir = await tempDir("arke-world-chat-");
    const id = newId("cv");
    const s = new WorldChatStore(join(dir, id));
    await s.create(id, AT);
    await s.create(id, "2099-01-01T00:00:00Z");

    const meta = await s.readMeta();
    assert.equal(meta?.id, id);
    assert.equal(meta?.createdAt, AT, "the original creation time stands");
  });

  it("serialises concurrent appends into one ordered log", async () => {
    const s = await store();
    await Promise.all([
      s.append(message("a"), { at: AT }),
      s.append(message("b"), { at: AT }),
      s.append(message("c"), { at: AT }),
    ]);

    const { events, problems } = await s.read();
    assert.deepEqual(
      events.map((e) => e.seq),
      [1, 2, 3],
      "no two events share a sequence, and none is skipped",
    );
    assert.equal(problems.length, 0);
  });
});

// Read while a world's open holds the write gate (issue 3441): nothing waits, nothing is repaired.
describe("world chat store, read without the write queue", () => {
  it("reads whole records only, and leaves a line still being written alone", async () => {
    const s = await store();
    await s.append(message("complete"), { at: AT, requestId: "req-whole" });
    const partial = '{"schemaVersion":1,"seq":2,"requestId":"req-half","partial';
    await appendFile(s.eventsPath, partial, "utf8");
    const before = await readFile(s.eventsPath, "utf8");

    const reader = new WorldChatStore(s.dir);
    const { events, problems } = await reader.readWithoutRepair();
    assert.deepEqual(events.map((event) => event.seq), [1]);
    assert.deepEqual(problems, [], "an append in flight is not a problem, and a torn one is the next ordinary read's to report");
    assert.equal(await reader.hasRequest("req-whole"), true);
    assert.equal(await reader.hasRequest("req-half"), false, "a line without its newline is not yet a record");
    assert.equal(await readFile(s.eventsPath, "utf8"), before, "neither read repaired the tail");
  });

  it("answers without waiting for an append in the queue", async () => {
    const s = await store();
    await s.append(message("first"), { at: AT, requestId: "req-first" });
    // An append parked inside the write queue, as one is while a world's open holds the gate.
    let release!: () => void;
    const parked = new Promise<void>((resolve) => { release = resolve; });
    const writer = (s as unknown as { writer: { queue: { enqueue: (task: () => Promise<void>) => Promise<void> } } }).writer;
    const holding = writer.queue.enqueue(() => parked);
    try {
      assert.equal(await s.hasRequest("req-first"), true);
      assert.deepEqual((await s.readWithoutRepair()).events.map((event) => event.seq), [1]);
    } finally {
      release();
      await holding;
    }
  });

  it("reads nothing from a conversation with no log yet", async () => {
    const s = await store();
    assert.deepEqual(await s.readWithoutRepair(), { events: [], problems: [] });
    assert.equal(await s.hasRequest("anything"), false);
  });
});
