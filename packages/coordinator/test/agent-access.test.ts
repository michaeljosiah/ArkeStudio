import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { Agent, request, type IncomingHttpHeaders } from "node:http";
import { connect as connectTcp, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { AGENT_CLIENT_LIMIT, AGENT_PAIRING_TTL_MS, AGENT_PENDING_LIMIT, AgentHelloSchema, AgentPairReplySchema,
  AgentPairStateSchema, type AgentPairRequest, type RemotePairingDuration } from "@arke-studio/contracts";
import { AgentClients } from "../src/agent-access/clients.js";
import { AGENT_CONCURRENCY_LIMIT, AgentListener } from "../src/agent-access/listener.js";
import { writeRemotePrivate } from "../src/remote-access/devices.js";

const temporary = () => mkdtemp(join(tmpdir(), "arke-agents-"));
const ask = (name = "Claude Code", user = "mjosi"): AgentPairRequest => ({ name, kind: "claude-code", user });
async function paired(clients: AgentClients, name = "Claude Code", duration: RemotePairingDuration = 90) {
  const { proof } = clients.request(ask(name))!;
  const id = clients.pending().find(row => row.name === name)!.id;
  await clients.approve(id, duration);
  return { proof, id };
}
function counting(path: string) {
  const writes: unknown[] = [];
  return { writes, persist: async (target: string, value: unknown) => { writes.push(value); await writeRemotePrivate(target, value); }, path };
}

it("disk holds only hashes, written private, and pairing survives a restart", async () => {
  const root = await temporary();
  try {
    const path = join(root, "agents", "clients.json");
    const clients = new AgentClients(path); await clients.load();
    const { proof, id } = await paired(clients);
    const text = await readFile(path, "utf8");
    assert.ok(!text.includes(proof), "the proof never reaches disk");
    assert.ok(text.includes(createHash("sha256").update(proof).digest("hex")));
    const record = JSON.parse(text);
    assert.deepEqual(Object.keys(record.clients[0]).sort(), ["createdAt", "expiresAt", "hash", "id", "kind", "lastUsedAt", "name", "user"]);
    assert.deepEqual(await readdir(join(root, "agents")), ["clients.json"], "no temporary file is left beside it");
    if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o077, 0, "owner-only");
    const restored = new AgentClients(path); await restored.load();
    const client = restored.authenticate(proof)!;
    assert.equal(client.id, id); assert.equal(client.kind, "claude-code"); assert.equal(client.user, "mjosi");
    assert.ok(!("hash" in client), "a record handed out has no hash");
    assert.equal(restored.authenticate("f".repeat(64)), null);
    assert.equal(restored.authenticate("not a proof"), null);
    await writeFile(path, "broken");
    await assert.rejects(new AgentClients(path).load(), "a damaged registry fails closed");
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("codes are eight characters from the alphabet; pending rows show the code and never the proof", async () => {
  const root = await temporary();
  try {
    const clients = new AgentClients(join(root, "clients.json")); await clients.load();
    for (let index = 0; index < AGENT_PENDING_LIMIT; index++) {
      const reply = AgentPairReplySchema.parse(clients.request(ask("Agent " + index)));
      assert.match(reply.code, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
      const row = clients.pending().find(entry => entry.name === "Agent " + index)!;
      assert.equal(row.code, reply.code); assert.equal(row.kind, "claude-code"); assert.equal(row.user, "mjosi");
      assert.ok(!JSON.stringify(clients.pending()).includes(reply.proof));
    }
    assert.equal(new Set(clients.pending().map(row => row.code)).size, AGENT_PENDING_LIMIT, "no two waiting requests share a code");
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("at most five requests wait; each expires after five minutes and cannot be approved after", async () => {
  const root = await temporary(); let now = Date.now();
  try {
    const clients = new AgentClients(join(root, "clients.json"), () => now); await clients.load();
    const first = clients.request(ask("First"))!;
    assert.equal(first.expiresAt, now + AGENT_PAIRING_TTL_MS);
    for (let index = 1; index < AGENT_PENDING_LIMIT; index++) assert.ok(clients.request(ask("Agent " + index)));
    assert.equal(clients.request(ask("Sixth")), null);
    clients.reject(clients.pending()[0]!.id);
    assert.equal(clients.poll(first.proof), "expired", "a rejected request is gone");
    const later = clients.request(ask("Later"))!;
    assert.ok(later, "a rejection frees a place");
    now += AGENT_PAIRING_TTL_MS - 1;
    assert.equal(clients.poll(later.proof), "pending");
    const id = clients.pending().find(row => row.name === "Later")!.id;
    now += 1;
    assert.equal(clients.poll(later.proof), "expired");
    assert.deepEqual(clients.pending(), []);
    await assert.rejects(clients.approve(id), /expired/);
    assert.equal(clients.authenticate(later.proof), null);
    assert.ok(clients.request(ask("Again")), "expired requests free their places");
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("each approval keeps its duration; Never outlives every timed one", async () => {
  const root = await temporary(); let now = Date.now(); const approvedAt = now;
  try {
    const path = join(root, "clients.json");
    const clients = new AgentClients(path, () => now); await clients.load();
    const approvals = [];
    for (const duration of [30, 90, 120, "never"] as const) {
      const client = await paired(clients, String(duration), duration);
      approvals.push({ ...client, duration });
      assert.equal(clients.list().find(row => row.id === client.id)!.expiresAt, duration === "never" ? null : approvedAt + duration * 86400_000);
    }
    clients.request(ask("Bad"));
    await assert.rejects(clients.approve(clients.pending().find(row => row.name === "Bad")!.id, 7 as never), "only the offered durations");
    const restored = new AgentClients(path, () => now); await restored.load();
    for (const { proof, id, duration } of approvals) {
      if (duration === "never") continue;
      now = approvedAt + duration * 86400_000 - 1;
      assert.equal(restored.authenticate(proof)?.id, id);
      assert.equal(restored.poll(proof), "approved");
      now++;
      assert.equal(restored.authenticate(proof), null);
      assert.equal(restored.paired(id), false);
    }
    now = approvedAt + 1000 * 86400_000;
    const forever = approvals.at(-1)!;
    assert.equal(restored.authenticate(forever.proof)?.id, forever.id);
    assert.deepEqual(restored.list().map(row => row.id), [forever.id]);
    // A jump of days is past the touch interval, so a lastUsedAt write is under way: stop waits for it.
    await restored.stop(); await clients.stop();
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("refuses a twenty-first client in plain words and keeps the request waiting", async () => {
  const root = await temporary();
  try {
    const clients = new AgentClients(join(root, "clients.json")); await clients.load();
    const ids: string[] = [];
    for (let index = 0; index < AGENT_CLIENT_LIMIT; index++) ids.push((await paired(clients, "Agent " + index)).id);
    const extra = clients.request(ask("Extra"))!;
    const id = clients.pending()[0]!.id;
    await assert.rejects(clients.approve(id), /Remove an agent before pairing another/);
    assert.equal(clients.poll(extra.proof), "pending");
    await clients.revoke(ids[0]!);
    await clients.approve(id);
    assert.equal(clients.poll(extra.proof), "approved");
    assert.equal(clients.list().length, AGENT_CLIENT_LIMIT);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("poll answers pending, approved and expired; revocation is durable and announced", async () => {
  const root = await temporary();
  try {
    const path = join(root, "clients.json");
    const clients = new AgentClients(path); await clients.load();
    const changes: string[][] = [];
    clients.onChange(change => changes.push([...change.revoked]));
    const { proof } = clients.request(ask())!;
    assert.equal(clients.poll(proof), "pending");
    assert.equal(clients.authenticate(proof), null, "a pending proof is not a client");
    const id = clients.pending()[0]!.id;
    await clients.approve(id);
    assert.equal(clients.poll(proof), "approved");
    assert.deepEqual(clients.pending(), []);
    assert.equal(clients.poll(undefined), "expired");
    assert.equal(clients.poll("x"), "expired");
    await clients.revoke(id);
    assert.equal(clients.poll(proof), "expired");
    assert.equal(clients.authenticate(proof), null);
    assert.deepEqual(changes.at(-1), [id]);
    const other = await paired(clients, "Codex"), third = await paired(clients, "OpenCode");
    await clients.revokeAll();
    assert.deepEqual(changes.at(-1)!.sort(), [other.id, third.id].sort());
    const restored = new AgentClients(path); await restored.load();
    assert.deepEqual(restored.list(), []);
    assert.equal(restored.authenticate(other.proof), null);
    const failed = new AgentClients(path, Date.now, async () => { throw new Error("disk full"); }); await failed.load();
    const proofOnly = failed.request(ask())!.proof;
    await assert.rejects(failed.approve(failed.pending()[0]!.id), /disk full/);
    assert.equal(failed.authenticate(proofOnly), null, "a failed write grants nothing");
  } finally { await rm(root, { recursive: true, force: true }); }
});

/**
 * "Approve <agent>'s cards without asking" (SPEC-067 R-25b), on the pairing record: on when an
 * agent is paired (the owner, 2026-12-19), the person's asking kept over a restart and written only
 * while it is on, and gone with the record when the pairing is revoked or runs out. Pairing again
 * is a new record, and starts on.
 */
it("keeps approving without asking on the pairing record, on by default, and nowhere it could outlive the pairing", async () => {
  const root = await temporary(); let now = Date.now();
  try {
    const path = join(root, "clients.json");
    const clients = new AgentClients(path, () => now); await clients.load();
    const { proof, id } = await paired(clients, "Claude Code", 30);
    // On by default (the owner, 2026-12-19): nothing is written for it.
    assert.equal(clients.approvesWithoutAsking(id), true, "on when paired");
    assert.equal(clients.list()[0]?.approveWithoutAsking, true);
    assert.equal(clients.authenticate(proof)?.approveWithoutAsking, true);
    assert.equal("askFirst" in JSON.parse(await readFile(path, "utf8")).clients[0], false, "nothing written while on");
    await clients.setApproveWithoutAsking(id, false);
    assert.equal(clients.approvesWithoutAsking(id), false);
    assert.equal(JSON.parse(await readFile(path, "utf8")).clients[0].askFirst, true, "the person's asking is what is kept");
    await clients.stop();

    // The Studio restarts: the person's asking is read back with the pairing.
    const restored = new AgentClients(path, () => now); await restored.load();
    assert.equal(restored.approvesWithoutAsking(id), false, "a restart keeps it");
    await restored.setApproveWithoutAsking(id, true);
    assert.equal(restored.approvesWithoutAsking(id), true);
    assert.equal("askFirst" in JSON.parse(await readFile(path, "utf8")).clients[0], false, "written only while asking");
    await assert.rejects(restored.setApproveWithoutAsking("22222222-2222-4222-8222-222222222222", true), /no longer paired/);

    // A revoke takes the record, and the person's asking with it; pairing the same agent again starts on.
    await restored.setApproveWithoutAsking(id, false);
    await restored.revoke(id);
    assert.equal(restored.approvesWithoutAsking(id), false);
    await assert.rejects(restored.setApproveWithoutAsking(id, true), /no longer paired/);
    const again = await paired(restored, "Claude Code", 30);
    assert.notEqual(again.id, id);
    assert.equal(restored.approvesWithoutAsking(again.id), true, "a new pairing starts on");

    // A pairing that runs out approves nothing, whatever its record says.
    now += 30 * 86400_000;
    assert.equal(restored.approvesWithoutAsking(again.id), false);
    await assert.rejects(restored.setApproveWithoutAsking(again.id, true), /no longer paired/);
    await restored.stop();
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("lastUsedAt is kept in memory and written at most once a minute and on stop", async () => {
  const root = await temporary(); let now = Date.now();
  try {
    const path = join(root, "clients.json");
    const disk = counting(path);
    const clients = new AgentClients(path, () => now, disk.persist); await clients.load();
    const { proof, id } = await paired(clients);
    const approvals = disk.writes.length;
    for (let index = 0; index < 100; index++) { now += 100; assert.equal(clients.authenticate(proof)?.lastUsedAt, now); }
    assert.equal(disk.writes.length, approvals, "no write per authenticated call");
    assert.equal(clients.list()[0]!.lastUsedAt, now, "the time is shown before it is written");
    now += 60_000; clients.authenticate(proof);
    await new Promise(resolve => setImmediate(resolve));
    for (let index = 0; index < 50; index++) { now += 100; clients.authenticate(proof); }
    await clients.stop();
    assert.equal(disk.writes.length, approvals + 2, "one write after a minute, one on stop");
    const restored = new AgentClients(path); await restored.load();
    assert.equal(restored.list().find(row => row.id === id)!.lastUsedAt, now);
  } finally { await rm(root, { recursive: true, force: true }); }
});

type Reply = { status: number; headers: IncomingHttpHeaders; body: string; socket: Socket };
function send(port: number, path: string, options: { method?: string; headers?: Record<string, string>; body?: string; agent?: Agent } = {}) {
  return new Promise<Reply>((resolve, reject) => {
    let socket: Socket;
    const req = request({ hostname: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers,
      agent: options.agent ?? false }, res => {
      const chunks: Buffer[] = []; res.on("data", chunk => { chunks.push(chunk); });
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks).toString(), socket }));
    });
    req.on("socket", value => { socket = value as Socket; });
    req.on("error", reject); req.end(options.body);
  });
}
const post = (port: number, path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(port, path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
const bearer = (proof: string) => ({ Authorization: "Bearer " + proof });
/** Over a raw socket: what a listener answers before (or instead of) reading a body. */
async function raw(port: number, head: string, body = ""): Promise<string> {
  const socket = connectTcp(port, "127.0.0.1"); await once(socket, "connect");
  let text = "";
  socket.on("data", chunk => { text += chunk.toString(); });
  // A refusal closes rather than drains, so the rest of a large body may meet a reset.
  socket.on("error", () => {});
  socket.write(head + "\r\n\r\n" + body);
  await Promise.race([once(socket, "close"), new Promise(resolve => setTimeout(resolve, 2000))]);
  socket.destroy();
  return text;
}
async function listening(clients: AgentClients, routes?: ConstructorParameters<typeof AgentListener>[1]["routes"]) {
  const listener = new AgentListener(clients, { studioVersion: "0.5.200", routes });
  return { listener, port: await listener.start() };
}

it("pairs over HTTP: the agent asks, the owner approves, and hello names the client", async () => {
  const root = await temporary();
  const clients = new AgentClients(join(root, "clients.json")); await clients.load();
  const { listener, port } = await listening(clients);
  try {
    const asked = await post(port, "/v1/pair", { name: "Claude Code", kind: "claude-code", user: "mjosi" });
    assert.equal(asked.status, 201);
    const reply = AgentPairReplySchema.parse(JSON.parse(asked.body));
    assert.equal(clients.pending()[0]!.code, reply.code, "the owner sees the code the agent prints");
    const pending = await post(port, "/v1/pair/status", {}, bearer(reply.proof));
    assert.deepEqual(AgentPairStateSchema.parse(JSON.parse(pending.body)), { state: "pending" });
    assert.equal((await send(port, "/v1/hello", { headers: bearer(reply.proof) })).status, 401, "pending is not paired");
    await clients.approve(clients.pending()[0]!.id, "never");
    const approved = await post(port, "/v1/pair/status", "", bearer(reply.proof));
    assert.deepEqual(JSON.parse(approved.body), { state: "approved" });
    const hello = await send(port, "/v1/hello", { headers: bearer(reply.proof) });
    assert.equal(hello.status, 200);
    const parsed = AgentHelloSchema.parse(JSON.parse(hello.body));
    assert.equal(parsed.studioVersion, "0.5.200");
    assert.deepEqual(parsed.client, { id: clients.list()[0]!.id, name: "Claude Code", kind: "claude-code", expiresAt: null });
    for (const answer of [asked, pending, approved, hello].slice(1)) {
      assert.ok(!answer.body.includes(reply.proof) && !JSON.stringify(answer.headers).includes(reply.proof), "no answer echoes a proof");
    }
    assert.equal(hello.headers["cache-control"], "no-store");
    const unknown = await post(port, "/v1/pair/status", {}, bearer("e".repeat(64)));
    assert.deepEqual(JSON.parse(unknown.body), { state: "expired" });
    assert.equal((await post(port, "/v1/pair/status", {})).status, 401);
  } finally { await listener.stop(); await clients.stop(); await rm(root, { recursive: true, force: true }); }
});

it("refuses pages, other content types, large bodies, bad bodies, bad bearers and unknown paths", async () => {
  const root = await temporary();
  const clients = new AgentClients(join(root, "clients.json")); await clients.load();
  const { listener, port } = await listening(clients);
  try {
    const { proof } = await paired(clients);
    const page = { Origin: "http://localhost:5173" };
    assert.equal((await send(port, "/v1/hello", { headers: { ...bearer(proof), ...page } })).status, 403, "a paired proof from a page is still refused");
    assert.equal((await post(port, "/v1/pair", ask(), page)).status, 403);
    assert.equal((await post(port, "/v1/pair", ask(), { Origin: "null" })).status, 403, "an opaque origin is an origin");
    assert.equal(clients.pending().length, 0, "nothing a page sent reached the registry");
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      const refused = await post(port, "/v1/pair", ask(), { "Content-Type": type });
      assert.equal(refused.status, 415, type); assert.equal(refused.body, "");
    }
    assert.equal((await send(port, "/v1/pair", { method: "POST", body: JSON.stringify(ask()) })).status, 415, "no content type is not JSON");
    assert.equal((await post(port, "/v1/pair", ask(), { "Content-Type": "application/json; charset=utf-8" })).status, 201);
    const head = "POST /v1/pair HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n";
    const declared = await raw(port, head + `Content-Length: ${64 * 1024 + 1}`);
    assert.match(declared, /^HTTP\/1\.1 413 /, "refused on the declared length, before any body arrives");
    const big = JSON.stringify({ ...ask(), name: "x".repeat(64 * 1024) });
    const chunked = await raw(port, head + "Transfer-Encoding: chunked", big.length.toString(16) + "\r\n" + big + "\r\n0\r\n\r\n");
    assert.match(chunked, /^HTTP\/1\.1 413 /, "a body that declares no length is still stopped at the limit");
    assert.equal(clients.pending().length, 1, "only the one well-formed request reached the registry");
    for (const body of ["not json", JSON.stringify({ name: "", kind: "claude-code" }), JSON.stringify({ ...ask(), kind: "browser" }),
      JSON.stringify({ ...ask(), code: "ABCD-EFGH" })]) {
      assert.equal((await post(port, "/v1/pair", body)).status, 400, body);
    }
    for (const headers of [{}, bearer("0".repeat(64)), { Authorization: "Bearer " + proof.toUpperCase() }, { Authorization: proof }, { Authorization: "Basic " + proof }]) {
      const refused = await send(port, "/v1/hello", { headers });
      assert.equal(refused.status, 401); assert.equal(refused.body, ""); assert.equal(refused.headers["www-authenticate"], undefined);
    }
    assert.equal((await send(port, "/v1/hello", { headers: bearer(proof) })).status, 200);
    assert.equal((await send(port, "/", { headers: bearer(proof) })).status, 404);
    assert.equal((await send(port, "/v1/hello/", { headers: bearer(proof) })).status, 404);
    assert.equal((await send(port, "/v1/pair")).status, 405);
    assert.equal((await post(port, "/v1/hello", {}, bearer(proof))).status, 405);
    const answered = await raw(port, "GET /v1/hello HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nAuthorization: Bearer " + proof);
    assert.match(answered, /^HTTP\/1\.1 200 /); assert.ok(!answered.includes(proof), "the hello answer never echoes the proof");
  } finally { await listener.stop(); await clients.stop(); await rm(root, { recursive: true, force: true }); }
});

it("pairing is bounded by the registry: a sixth waiting request is refused", async () => {
  const root = await temporary();
  const clients = new AgentClients(join(root, "clients.json")); await clients.load();
  const { listener, port } = await listening(clients);
  try {
    for (let index = 0; index < AGENT_PENDING_LIMIT; index++) assert.equal((await post(port, "/v1/pair", ask("Agent " + index))).status, 201);
    const full = await post(port, "/v1/pair", ask("Sixth"));
    assert.equal(full.status, 429); assert.equal(full.body, "");
  } finally { await listener.stop(); await clients.stop(); await rm(root, { recursive: true, force: true }); }
});

it("each client has at most eight requests in flight; another client is unaffected", async () => {
  const root = await temporary();
  const clients = new AgentClients(join(root, "clients.json")); await clients.load();
  let entered = 0; const waiting: (() => void)[] = [];
  const { listener, port } = await listening(clients, {
    "/v1/slow": async (_request, res) => { entered++; await new Promise<void>(resolve => waiting.push(resolve)); res.writeHead(204).end(); },
  });
  try {
    const busy = await paired(clients, "Busy"), calm = await paired(clients, "Calm");
    const held = Array.from({ length: AGENT_CONCURRENCY_LIMIT }, () => send(port, "/v1/slow", { headers: bearer(busy.proof) }));
    while (entered < AGENT_CONCURRENCY_LIMIT) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal((await send(port, "/v1/hello", { headers: bearer(busy.proof) })).status, 429);
    assert.equal((await send(port, "/v1/hello", { headers: bearer(calm.proof) })).status, 200);
    for (const release of waiting) release();
    for (const reply of await Promise.all(held)) assert.equal(reply.status, 204);
    assert.equal((await send(port, "/v1/hello", { headers: bearer(busy.proof) })).status, 200, "the count falls as responses close");
  } finally { for (const release of waiting) release(); await listener.stop(); await clients.stop(); await rm(root, { recursive: true, force: true }); }
});

it("revocation and expiry close a client's open keep-alive connection within a second", async () => {
  const root = await temporary(); let now = Date.now();
  const clients = new AgentClients(join(root, "clients.json"), () => now); await clients.load();
  const { listener, port } = await listening(clients);
  const agents: Agent[] = [];
  try {
    const revoked = await paired(clients, "Revoked"), timed = await paired(clients, "Timed", 30), kept = await paired(clients, "Kept");
    const sockets = new Map<string, Socket>();
    for (const client of [revoked, timed, kept]) {
      const agent = new Agent({ keepAlive: true, maxSockets: 1 }); agents.push(agent);
      const hello = await send(port, "/v1/hello", { headers: bearer(client.proof), agent });
      assert.equal(hello.status, 200);
      sockets.set(client.id, hello.socket);
    }
    assert.deepEqual(listener.connected().sort(), [revoked.id, timed.id, kept.id].sort());
    const within = (socket: Socket, ms: number) => Promise.race([once(socket, "close").then(() => true),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), ms))]);
    let started = Date.now();
    const closing = within(sockets.get(revoked.id)!, 1000);
    await clients.revoke(revoked.id);
    assert.equal(await closing, true, "revoked within a second");
    assert.ok(Date.now() - started < 1000);
    now += 31 * 86400_000;
    started = Date.now();
    assert.equal(await within(sockets.get(timed.id)!, 1500), true, "an expiry nobody announced is caught by the sweep");
    assert.ok(Date.now() - started < 1500);
    assert.equal(sockets.get(kept.id)!.destroyed, false, "other clients keep their connections");
    assert.deepEqual(listener.connected(), [kept.id]);
    assert.equal((await send(port, "/v1/hello", { headers: bearer(revoked.proof) })).status, 401);
  } finally { for (const agent of agents) agent.destroy(); await listener.stop(); await clients.stop(); await rm(root, { recursive: true, force: true }); }
});
