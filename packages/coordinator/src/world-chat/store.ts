import { open, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { atomicWriteFile } from "../world/atomic.js";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import {
  WorldChatConversationMetaSchema,
  WorldChatEventEnvelopeSchema,
  newId,
  type ConversationId,
  type WorldChatConversationMeta,
  type WorldChatEventEnvelope,
  type WorldChatProblem,
  type WorldChatStoredEvent,
} from "@arke-studio/contracts";
import { WriteQueue } from "../change-log.js";
import { toExtendedLength } from "../world/paths.js";

/**
 * One conversation's durable record: `.conversations/<cv>/events.jsonl` (#70 §4.2–§4.3).
 *
 * The shape follows the job journal — a WriteQueue serialises writers, a torn final line is
 * repaired once, and a line that will not parse is skipped rather than thrown. The queue belongs
 * to the directory rather than to the instance, because callers build a store per call; see
 * `writerFor`. Two things go further, both because this log is the only copy of what was said:
 *
 *   · **fsync before reporting success.** The journal lets the OS decide when bytes reach the
 *     disk. Here an append resolves only after the data is actually down, because the caller's
 *     next act is to send the user's message to a model, and a crash in that window must not
 *     lose the message that authorised it.
 *
 *   · **the tail is checked before it is extended.** The writer remembers the byte length and
 *     digest of the tail it last wrote. If the file no longer matches, some other process edited
 *     an operational file, and the append is refused. Ignoring `.conversations` in the world
 *     watcher means nothing else will notice, so the writer has to.
 *
 * The log is append-only. The single exception is truncating a torn final line, which is a
 * repair of a record that was never complete rather than a rewrite of one that was.
 */

const EVENTS_FILE = "events.jsonl";
const META_FILE = "conversation.json";

export class ConversationIntegrityError extends Error {
  constructor(readonly problem: WorldChatProblem) {
    super(problem.detail);
    this.name = "ConversationIntegrityError";
  }
}

export class ConversationSequenceError extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`Conversation sequence moved from ${expected} to ${actual}.`);
    this.name = "ConversationSequenceError";
  }
}

function sha256(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

/** What the tail of a log looked like the last time this process wrote to it. */
interface Tail {
  size: number;
  digest: string;
  seq: number;
}

interface Writer {
  queue: WriteQueue;
  /** The tail this process last saw. A mismatch means somebody else wrote to the file. */
  tail: Tail | null;
  /**
   * An append failed where it may already have put bytes down, so the end of the file is not
   * known to be a whole record. The next append re-checks it however many times this process has
   * checked before — see `repairTail`.
   */
  uncertain: boolean;
}

/**
 * One writer per conversation directory, rather than one per `WorldChatStore`.
 *
 * An append reads the file to find the last sequence number and then writes seq + 1, so two
 * appends that overlap read the same tail and claim the same number. A queue held on the instance
 * only prevents that if every writer shares the instance — and they do not. A store is built per
 * call at nine sites, and the coordinator starts a handler per client frame without waiting for
 * the one before it, so dropping three files into a conversation at once ran three appends at
 * once. Two of them read the same tail and both wrote seq 16.
 *
 * A duplicated sequence is not a cosmetic dent in the log. It is permanent: from then on the
 * file holds one more record than its highest sequence number, and anything comparing the two —
 * wrap-up did — refuses the conversation for the rest of its life.
 *
 * The tail is shared for the same reason. Held per instance it goes stale the moment another
 * instance appends, and the next append through the first one reports a foreign write that never
 * happened.
 *
 * Keyed by resolved path so the two spellings in use — `join(...)` and a template with forward
 * slashes — reach the same writer. One small record per conversation opened, which is bounded by
 * what a session visits.
 */
const writers = new Map<string, Writer>();

function writerFor(dir: string): Writer {
  const key = resolve(dir);
  const existing = writers.get(key);
  if (existing) return existing;
  const created: Writer = { queue: new WriteQueue(), tail: null, uncertain: false };
  writers.set(key, created);
  return created;
}

export interface AppendResult {
  envelope: WorldChatEventEnvelope;
  /** True when a matching requestId had already been applied and nothing new was written. */
  deduplicated: boolean;
}

export interface ReadResult {
  events: WorldChatEventEnvelope[];
  problems: WorldChatProblem[];
}

export class WorldChatStore {
  /** Explicit deletion owns the journal queue and resets the shared tail for a future draft. */
  static async discard(dir: string): Promise<void> {
    const writer = writerFor(dir);
    await writer.queue.enqueue(async () => {
      await rm(toExtendedLength(dir), { recursive: true, force: true });
      writer.tail = null;
      writer.uncertain = false;
    });
  }
  /** Shared with every other store on this directory — see `writerFor`. */
  private readonly writer: Writer;
  /**
   * Repair is still per instance, and deliberately so: a fresh store on an existing directory is
   * how a restart meets a log that a crash tore, and that reading has to survive one having been
   * built earlier in the same process.
   */
  private repaired = false;

  constructor(readonly dir: string) {
    this.writer = writerFor(dir);
  }

  get eventsPath(): string {
    return join(this.dir, EVENTS_FILE);
  }

  get metaPath(): string {
    return join(this.dir, META_FILE);
  }

  /** Create the directory and its immutable header. Safe to call twice. */
  async create(id: ConversationId, createdAt: string): Promise<WorldChatConversationMeta> {
    const meta = WorldChatConversationMetaSchema.parse({ schemaVersion: 1, id, createdAt });
    await mkdir(toExtendedLength(this.dir), { recursive: true });
    // All stores for this directory share the writer queue. Serialize the existence check
    // and publish a flushed header atomically, so a crash cannot expose partial metadata.
    let saved = meta;
    await this.writer.queue.enqueue(async () => {
      const existing = await readFile(toExtendedLength(this.metaPath), "utf8")
        .catch((err: NodeJS.ErrnoException) => { if (err.code === "ENOENT") return null; throw err; });
      if (existing !== null) { saved = WorldChatConversationMetaSchema.parse(JSON.parse(existing)); return; }
      await atomicWriteFile(this.metaPath, JSON.stringify(meta, null, 2));
    });
    return saved;
  }

  async readMeta(): Promise<WorldChatConversationMeta | null> {
    try {
      if (await stat(join(this.dir, ".founding-incomplete")).then(() => true).catch((err: NodeJS.ErrnoException) => { if (err.code === "ENOENT") return false; throw err; })) return null;
      const raw = await readFile(toExtendedLength(this.metaPath), "utf8");
      const parsed = WorldChatConversationMetaSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /**
   * Truncate a torn final line, once per store — and again after an append that may have torn one.
   *
   * A crash mid-append leaves bytes that are not a record. Keeping them would corrupt the next
   * append by merging two half-lines into one plausible-looking record, which is worse than
   * losing the incomplete one.
   *
   * A crash is not the only way to get one. An `appendFile` that writes part of its line and then
   * fails leaves exactly the same bytes while the process carries on, and the store that wrote
   * them has already spent its one check — so without `uncertain` the retry would extend the
   * fragment and report success over a line nothing can read.
   *
   * Both flags are only put down once the tail has actually been seen to be whole, or made whole.
   * Recording the check before doing it means a repair that fails part-way — the read, the
   * write, the rename — leaves the fragment on disk and the file marked as looked at, and the
   * very next append glues its record to it. The caller that failed is often the one that
   * immediately tries again with the same store, so this is not a rare path.
   */
  private async repairTail(problems: WorldChatProblem[]): Promise<void> {
    if (this.repaired && !this.writer.uncertain) return;
    let raw: string;
    try {
      raw = await readFile(toExtendedLength(this.eventsPath), "utf8");
    } catch (err) {
      // No file yet is a conversation's first append, and an empty tail is a whole one — that is
      // a completed check, and it has to count as one, or the store never spends it and goes on
      // repairing away the mid-life writes it is supposed to report. Any other read failure has
      // told us nothing, so the next append looks again.
      if ((err as NodeJS.ErrnoException).code === "ENOENT") this.settleRepair();
      return;
    }
    if (raw.length === 0 || raw.endsWith("\n")) {
      this.settleRepair();
      return;
    }
    const cut = raw.lastIndexOf("\n");
    const keep = cut === -1 ? "" : raw.slice(0, cut + 1);
    const tmp = join(this.dir, `.tmp-events-repair-${process.pid}`);
    // The replacement is synced before it takes the log's place (issue 826): a rename that lands
    // ahead of its bytes would swap a torn final line for an empty or short log.
    const repaired = await open(toExtendedLength(tmp), "w");
    try {
      await repaired.writeFile(keep, "utf8");
      await repaired.sync();
    } finally {
      await repaired.close();
    }
    await rename(toExtendedLength(tmp), toExtendedLength(this.eventsPath));
    this.settleRepair();
    problems.push({
      kind: "torn-tail",
      detail: "The last event was incomplete and has been discarded. Everything before it is intact.",
    });
  }

  /** The tail is whole, and known to be: only now is the check spent. */
  private settleRepair(): void {
    this.repaired = true;
    this.writer.uncertain = false;
  }

  /** The log as it stands on disk, or empty before its first append. */
  private async readRaw(): Promise<string> {
    try {
      return await readFile(toExtendedLength(this.eventsPath), "utf8");
    } catch {
      return "";
    }
  }

  /**
   * Append one event, durably.
   *
   * `requestId` makes a retry safe: a repeat of an id already in the log returns the original
   * envelope and writes nothing, so a client that resends after a dropped connection cannot
   * duplicate a message or a wrap-up.
   */
  append(
    event: WorldChatStoredEvent,
    options: { at: string; requestId?: string; expectedSeq?: number } = { at: new Date().toISOString() },
  ): Promise<AppendResult> {
    let result!: AppendResult;
    return this.writer.queue
      .enqueue(async () => {
        const problems: WorldChatProblem[] = [];
        await mkdir(toExtendedLength(this.dir), { recursive: true });
        await this.repairTail(problems);

        // Before the duplicate lookup as well as before a fresh append: a receipt read out of a
        // log someone else has edited is no more trustworthy than a line written onto one.
        const raw = await this.readRaw();
        const size = Buffer.byteLength(raw, "utf8");
        const digest = sha256(raw);
        const seen = this.writer.tail;
        if (seen && (size !== seen.size || digest !== seen.digest)) {
          throw new ConversationIntegrityError({
            kind: "foreign-write",
            detail:
              "This conversation changed outside Arke Studio. Nothing was appended, so no record has been lost.",
            atSeq: lastSeq(raw),
          });
        }
        // A tail this process wrote already knows its sequence. Parsing every line to find it
        // again made each append cost the whole log, and the founding hand-off quadratic in it
        // (issue 2801: 2.6 s for 400 events).
        const current: Tail = { size, digest, seq: seen ? seen.seq : lastSeq(raw) };

        if (options.requestId) {
          const existing = findByRequestId(raw, options.requestId);
          if (existing) {
            // A readable line may be what an append whose sync failed left behind. A duplicate
            // receipt authorises the same next act as a fresh one, so the file is flushed again
            // before it is given out (issue 826), and the tail it now matches is remembered.
            const handle = await open(toExtendedLength(this.eventsPath), "r+");
            try {
              await handle.sync();
            } finally {
              await handle.close();
            }
            this.writer.tail = current;
            result = { envelope: existing, deduplicated: true };
            return;
          }
        }

        if (options.expectedSeq !== undefined && current.seq !== options.expectedSeq) {
          throw new ConversationSequenceError(options.expectedSeq, current.seq);
        }

        const envelope = WorldChatEventEnvelopeSchema.parse({
          schemaVersion: 1,
          seq: current.seq + 1,
          eventId: newId("wce"),
          at: options.at,
          ...(options.requestId ? { requestId: options.requestId } : {}),
          event,
        });

        const line = JSON.stringify(envelope) + "\n";
        /*
         * From here on the bytes may be on disk, so any failure leaves this writer unable to say
         * what the tail looks like — `close` and the digest read can both fail after `sync` has
         * already put the record down. Forgetting the tail is the recoverable answer: the next
         * append inspects the file again and carries on. Keeping a tail that is merely probably
         * right would have the studio call its own record a foreign write and refuse every append
         * to that conversation until it is restarted.
         */
        try {
          const handle = await open(toExtendedLength(this.eventsPath), "a");
          try {
            await handle.appendFile(line, "utf8");
            // The whole point of this store: the caller acts on the strength of this append, so
            // it resolves only once the bytes are on the device, not merely in a page cache.
            await handle.sync();
          } finally {
            await handle.close();
          }

          // What was read plus what was written, rather than a second read: anything else in the
          // file now is somebody else's, and the next append should say so rather than adopt it.
          this.writer.tail = {
            size: current.size + Buffer.byteLength(line, "utf8"),
            digest: sha256(raw + line),
            seq: envelope.seq,
          };
        } catch (err) {
          this.writer.tail = null;
          // And the end of the file may now be half a record, so the next append checks before it
          // extends — whoever makes it, and however many times this store has checked already.
          this.writer.uncertain = true;
          throw err;
        }
        result = { envelope, deduplicated: false };
      })
      .then(() => result);
  }

  /** Every complete, valid event, with any problems reading them named rather than swallowed. */
  async read(): Promise<ReadResult> {
    const problems: WorldChatProblem[] = [];
    await this.writer.queue.enqueue(() => this.repairTail(problems));
    return this.readParsed(problems);
  }

  /**
   * The parsing half of a read, outside the write queue: only the repair has to wait for writers.
   * `append` reads its own text inside the queue rather than come through here, since enqueuing
   * behind the task already running would deadlock the chain.
   */
  private async readParsed(problems: WorldChatProblem[]): Promise<ReadResult> {
    let raw: string;
    try {
      raw = await readFile(toExtendedLength(this.eventsPath), "utf8");
    } catch {
      return { events: [], problems };
    }
    return parseEvents(raw, problems);
  }

  /**
   * The log's whole records as they stand, read outside the write queue and repairing nothing
   * (issue 3441): for showing a conversation while a world's open holds the write gate.
   *
   * A final line without its newline is left out rather than reported. It may be an append still
   * in flight, which is not a problem, or a crash's torn tail, which the next ordinary read repairs
   * and reports. Either way it is not yet a record, and a reader that waits for nobody cannot tell
   * which.
   */
  async readWithoutRepair(): Promise<ReadResult> {
    let raw: string;
    try {
      raw = await readFile(toExtendedLength(this.eventsPath), "utf8");
    } catch {
      return { events: [], problems: [] };
    }
    return parseEvents(wholeLines(raw), []);
  }

  /**
   * Whether the log already holds a record appended under `requestId`, asked of its bytes alone:
   * outside the write queue, and repairing nothing (issue 3441).
   *
   * For the callers that append once per request and ask on every visit whether they already
   * have, where the answer is nearly always yes and taking the write gate to hear it held every
   * other writer back. Only whole lines count. One still being appended, or torn by a crash, has
   * no newline yet and is not a record — the repair that would remove it says as much — so a
   * request found only there is not found, and its caller asks again through the gate.
   */
  async hasRequest(requestId: string): Promise<boolean> {
    let raw: string;
    try {
      raw = await readFile(toExtendedLength(this.eventsPath), "utf8");
    } catch {
      return false;
    }
    return findByRequestId(wholeLines(raw), requestId) !== null;
  }

  /** Wait for in-flight writes, for shutdown and for tests that assert on the file. */
  drain(): Promise<void> {
    return this.writer.queue.drain();
  }
}

/** Every line that parses, in order, with the ones that do not named as corruption. */
function parseEvents(raw: string, problems: WorldChatProblem[]): ReadResult {
  const events: WorldChatEventEnvelope[] = [];
  const lines = raw.split("\n");
  for (const [index, line] of lines.entries()) {
    const text = line.trim();
    if (!text) continue;
    const envelope = parseLine(text);
    if (envelope) {
      events.push(envelope);
      continue;
    }
    // A bad line in the middle is not the crash signature — repairTail already handled that —
    // so it is corruption. The valid records around it still matter, so reading continues and
    // the failure is reported instead of thrown.
    problems.push({
      kind: "interior-corruption",
      detail: `Line ${index + 1} of this conversation could not be read. The events around it are intact.`,
    });
  }
  // Out-of-order sequences would mean two writers; sorting hides that, so it is reported.
  for (let i = 1; i < events.length; i++) {
    if (events[i]!.seq <= events[i - 1]!.seq) {
      problems.push({
        kind: "interior-corruption",
        detail: "Event sequence numbers are out of order, which means two writers touched this log.",
        atSeq: events[i]!.seq,
      });
      break;
    }
  }
  return { events, problems };
}

/** The text up to and including its last newline: the records, without a line still being written. */
function wholeLines(raw: string): string {
  return raw.slice(0, raw.lastIndexOf("\n") + 1);
}

function parseLine(line: string): WorldChatEventEnvelope | null {
  try {
    const parsed = WorldChatEventEnvelopeSchema.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The highest sequence among the lines that parse; a line that will not cannot advance it. */
function lastSeq(raw: string): number {
  let seq = 0;
  for (const line of raw.split("\n")) {
    if (line.trim().length > 0) seq = Math.max(seq, parseLine(line)?.seq ?? 0);
  }
  return seq;
}

/**
 * The first record appended under `requestId`, from the text `append` already read.
 *
 * Nearly every append carries a fresh id, so the id's JSON spelling is looked for first and only a
 * line holding it is parsed — every line is written by `JSON.stringify`, which spells it the same.
 */
function findByRequestId(raw: string, requestId: string): WorldChatEventEnvelope | null {
  const needle = JSON.stringify(requestId);
  if (!raw.includes(needle)) return null;
  for (const line of raw.split("\n")) {
    if (!line.includes(needle)) continue;
    const envelope = parseLine(line.trim());
    if (envelope?.requestId === requestId) return envelope;
  }
  return null;
}

/** Where a world keeps its unfinished conversations. Operational state, like `.proposals`. */
export function conversationsDir(worldPath: string): string {
  return join(worldPath, ".conversations");
}

export function conversationDir(worldPath: string, id: ConversationId): string {
  return join(conversationsDir(worldPath), id);
}
