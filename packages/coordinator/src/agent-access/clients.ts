import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  AGENT_CLIENT_LIMIT, AGENT_PAIRING_TTL_MS, AGENT_PENDING_LIMIT, AgentClientKindSchema, RemotePairingDurationSchema,
  type AgentClientInfo, type AgentClientKind, type AgentPairReply, type AgentPairRequest, type AgentPairState,
  type AgentPendingInfo, type RemotePairingDuration,
} from "@arke-studio/contracts";
import { writeRemotePrivate } from "../remote-access/devices.js";

/**
 * The person's own agent clients (SPEC-067 R-1 – R-6). The storage rules are RemoteDevices': a
 * random 32-byte proof the client keeps, only its sha256 on disk, written private, writes
 * serialised, compared in constant time. Pairing runs the other way round: the agent asks, is
 * given a code to print, and the owner approves the request that shows the same code. The code
 * is for comparing by eye, so nothing here ever accepts it back.
 */
const ClientSchema = z.object({ id: z.string().uuid(), name: z.string().min(1).max(60), kind: AgentClientKindSchema,
  user: z.string().max(60), hash: z.string().regex(/^[a-f0-9]{64}$/), createdAt: z.number(), expiresAt: z.number().nullable(),
  lastUsedAt: z.number().nullable().default(null),
  /**
   * The person's "Approve without asking" (SPEC-067 R-25b), on the pairing it belongs to. On by
   * default since 2026-12-19 (the owner: "It's becoming a real pain having to approve cards. I
   * want to get rid of that whole process"), so what is kept is the person turning asking back on:
   * `askFirst`, present only then, which a restart keeps and a revoke or an expiry takes with the
   * record. `approveWithoutAsking` is what earlier builds wrote while it was on; it is read and
   * dropped at the next write, since on is now the default it stood for.
   */
  approveWithoutAsking: z.literal(true).optional(),
  askFirst: z.literal(true).optional() }).strict();
// Never more than the limit is written, so a longer file is damage, and damage fails closed.
const RegistrySchema = z.object({ version: z.literal(1), clients: z.array(ClientSchema).max(AGENT_CLIENT_LIMIT) }).strict();
type Client = z.infer<typeof ClientSchema>;
type Request = { id: string; name: string; kind: AgentClientKind; user: string; code: string; proof: string; expiresAt: number };
/** What changed, so the listener's owner can drop a revoked client's sockets at once (R-6). */
export interface AgentClientsChange { revoked: readonly string[] }

const PROOF = /^[a-f0-9]{64}$/;
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const active = (client: Client, now: number) => client.expiresAt === null || client.expiresAt > now;
const info = ({ hash: _hash, approveWithoutAsking: _was, askFirst, ...client }: Client): AgentClientInfo => ({ ...client, approveWithoutAsking: askFirst !== true });
// lastUsedAt is shown, never trusted: a write per authenticated call would put a disk sync on
// every tool call an agent makes, so it is kept in memory and written at most once a minute.
const TOUCH_INTERVAL_MS = 60_000;

export class AgentClients {
  private clients: Client[] = [];
  private requests = new Map<string, Request>();
  private tail: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(change: AgentClientsChange) => void>();
  private touched = false;
  private touchedAt: number;
  constructor(private readonly path: string, private readonly now = Date.now,
    private readonly persist: (path: string, value: unknown) => Promise<void> = writeRemotePrivate) {
    this.touchedAt = now();
  }

  async load(): Promise<void> {
    try { this.clients = RegistrySchema.parse(JSON.parse(await readFile(this.path, "utf8"))).clients; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  onChange(listener: (change: AgentClientsChange) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private changed(revoked: readonly string[] = []): void {
    for (const listener of this.listeners) try { listener({ revoked }); } catch { /* A listener cannot undo a write. */ }
  }
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work);
    this.tail = result.catch(() => {});
    return result;
  }
  private expire(): void {
    for (const [proof, request] of this.requests) if (request.expiresAt <= this.now()) this.requests.delete(proof);
  }
  /** Every write carries the latest lastUsedAt, so a touch rides along with any other change. */
  private async write(clients: Client[]): Promise<void> {
    const touched = this.touched;
    this.touched = false; this.touchedAt = this.now();
    try { await this.persist(this.path, { version: 1, clients }); }
    catch (error) { this.touched ||= touched; throw error; }
  }

  list(): AgentClientInfo[] { return this.clients.filter(row => active(row, this.now())).map(info); }
  pending(): AgentPendingInfo[] {
    this.expire();
    return [...this.requests.values()].map(({ id, name, kind, user, code, expiresAt }) => ({ id, name, kind, user, code, expiresAt }));
  }
  /** Whether an id still names a paired, unexpired client: the listener's one-second sweep. */
  paired(id: string): boolean { return this.clients.some(row => row.id === id && active(row, this.now())); }
  /** Whether a paired, unexpired client's cards are approved without asking (R-25b): yes unless the person turned asking on. Off for anything else. */
  approvesWithoutAsking(id: string): boolean {
    return this.clients.some(row => row.id === id && active(row, this.now()) && row.askFirst !== true);
  }

  /** R-2: null while five requests already wait, which is also what bounds the unauthenticated route. */
  request(input: AgentPairRequest): AgentPairReply | null {
    this.expire();
    if (this.requests.size >= AGENT_PENDING_LIMIT) return null;
    const codes = new Set([...this.requests.values()].map(row => row.code));
    let code: string;
    // Two requests waiting together must not show the same code, or comparing them proves nothing.
    do code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("").replace(/^(.{4})/, "$1-");
    while (codes.has(code));
    const proof = randomBytes(32).toString("hex");
    const expiresAt = this.now() + AGENT_PAIRING_TTL_MS;
    this.requests.set(proof, { id: randomUUID(), name: input.name.trim().slice(0, 60), kind: input.kind,
      user: (input.user ?? "").trim().slice(0, 60), code, proof, expiresAt });
    this.changed();
    return { proof, code, expiresAt };
  }
  poll(proof: string | undefined): AgentPairState["state"] {
    this.expire();
    if (!proof || !PROOF.test(proof)) return "expired";
    if (this.authorized(proof)) return "approved";
    return this.requests.has(proof) ? "pending" : "expired";
  }
  approve(id: string, duration: RemotePairingDuration = 90): Promise<void> {
    return this.serial(async () => {
      RemotePairingDurationSchema.parse(duration);
      this.expire();
      const request = [...this.requests.values()].find(row => row.id === id);
      if (!request) throw new Error("This pairing request has expired.");
      const clients = this.clients.filter(row => active(row, this.now()));
      // The request stays waiting, so removing an old agent and approving again still works.
      if (clients.length >= AGENT_CLIENT_LIMIT) throw new Error(`Remove an agent before pairing another. ${AGENT_CLIENT_LIMIT} is the most.`);
      const createdAt = this.now();
      clients.push({ id, name: request.name, kind: request.kind, user: request.user, hash: digest(request.proof), createdAt,
        expiresAt: duration === "never" ? null : createdAt + duration * 86400_000, lastUsedAt: null });
      await this.write(clients);
      this.clients = clients;
      this.requests.delete(request.proof);
      this.changed();
    });
  }
  reject(id: string): void {
    for (const [proof, request] of this.requests) if (request.id === id) { this.requests.delete(proof); this.changed(); }
  }
  /**
   * The person's switch for one paired agent (R-25b), from Settings › Your agents: desktop main's
   * owner channel calls this, and nothing the listener serves does. Written before it is believed,
   * as every change here is, so a failed write leaves it as it was.
   */
  setApproveWithoutAsking(id: string, on: boolean): Promise<void> {
    return this.serial(async () => {
      const clients = this.clients.filter(row => active(row, this.now()));
      const index = clients.findIndex(row => row.id === id);
      if (index < 0) throw new Error("That agent is no longer paired.");
      const { approveWithoutAsking: _was, askFirst: _asked, ...row } = clients[index]!;
      clients[index] = on ? row : { ...row, askFirst: true };
      await this.write(clients);
      this.clients = clients;
      this.changed();
    });
  }
  revoke(id: string): Promise<void> {
    return this.serial(async () => {
      const clients = this.clients.filter(row => row.id !== id && active(row, this.now()));
      await this.write(clients);
      this.clients = clients;
      this.changed([id]);
    });
  }
  revokeAll(): Promise<void> {
    return this.serial(async () => {
      const revoked = this.clients.map(row => row.id);
      await this.write([]);
      this.clients = [];
      this.requests.clear();
      this.changed(revoked);
    });
  }
  /** The paired client a bearer proof names, without its hash, or null. Pending proofs are not clients. */
  authenticate(proof: string | undefined): AgentClientInfo | null {
    const client = this.authorized(proof);
    if (!client) return null;
    client.lastUsedAt = this.now(); this.touched = true;
    if (client.lastUsedAt - this.touchedAt >= TOUCH_INTERVAL_MS) void this.flush();
    return info(client);
  }
  private authorized(proof: string | undefined): Client | null {
    if (!proof || !PROOF.test(proof)) return null;
    const hash = digest(proof);
    return this.clients.find(row => active(row, this.now()) && equal(row.hash, hash)) ?? null;
  }
  /** A failed touch write loses only a time shown in Settings; it is retried with the next one. */
  private flush(): Promise<void> {
    this.touchedAt = this.now();
    return this.serial(async () => { if (this.touched) await this.write(this.clients); }).catch(() => {});
  }
  async stop(): Promise<void> {
    this.requests.clear();
    if (this.touched) await this.flush();
    await this.tail;
  }
}
