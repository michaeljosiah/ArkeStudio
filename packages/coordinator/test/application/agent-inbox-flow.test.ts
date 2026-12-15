import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { ulid, type AgentClientInfo, type ClientMessage, type ReferenceKit } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * A paired agent brings a picture into a world and makes it a character's (issue 3670), through
 * the coordinator it would really meet: one built with no host picker at all, which is what a PC
 * has when nobody is sitting at it. The inbox's own rules are artifacts/inbox.ts and the action
 * tests; this is the whole road, from a file on the disk to the sheet's reference.
 */

const CLOCK = "2026-12-15T09:00:00.000Z";
const who: AgentClientInfo = { id: randomUUID(), name: "Claude Code", kind: "claude-code", user: "", createdAt: Date.now(), expiresAt: null, lastUsedAt: null };

async function harness() {
  const { root, worldDir } = await makeTempRoot();
  const provider = new FsWorldProvider(root, { clock: () => CLOCK });
  await provider.loadWorld(WORLD_ID);
  const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "logs", "changes.jsonl"), appVersion: "test" });
  const store = provider.openStore()!;
  const reads = coordinator.agentReads();
  const hello = await reads.rpc(who, undefined, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  const session = hello.sessionId!;
  /** A tool's answer: each JSON object it gave, the read first and its receipt after. */
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const answer = await reads.rpc(who, session, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
    const result = (answer.body as { result: { content: Array<{ text: string }>; isError?: boolean } }).result;
    if (result.isError) throw new Error(result.content[0]?.text ?? "the tool refused");
    return result.content.map(part => JSON.parse(part.text) as Record<string, unknown>);
  };
  /** A complete read, every page: the receipt of its last, which is the one a card rests on. */
  const complete = async (name: string): Promise<string> => {
    for (let cursor: unknown; ;) {
      const got = await tool(name, { limit: 20, ...(cursor ? { cursor } : {}) });
      cursor = got[0]!["nextCursor"];
      if (!cursor) return got.map(one => one["checkReceiptId"]).find((id): id is string => typeof id === "string")!;
    }
  };
  const prepare = async (action: Record<string, unknown>) =>
    ((await tool("prepare_action", { actions: [action] }))[0] as { cards: Array<{ cardId: string; state: string; decidedIn: string; grantable?: boolean }> }).cards[0]!;
  /** The person's Approve, in Arke: the command a press on the thread sends. */
  const approve = async (cardId: string) => {
    const thread = store.getBundle().conversations.find(row => row.agent?.clientId === who.id)!;
    const seq = (await new WorldChatService(store.dir).load(thread.id))!.seq;
    await coordinator.dispatch({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId: thread.id, actionId: cardId,
      expectedConversationSeq: seq, expectedStatus: "pending", decision: "approve", requestId: ulid() } as ClientMessage);
    return (await tool("get_action", { cardId }))[0] as { state: string; result?: string; detail?: string };
  };
  return { provider, worldDir, store, tool, complete, prepare, approve };
}

it("an agent files a picture from the world's inbox and makes it a character's main photo, with no file dialog", async () => {
  const h = await harness();
  try {
    // Where to put it: the one read that gives a path, and it is a folder inside the open world (R-11).
    const [empty] = await h.tool("get_inbox");
    assert.deepEqual(empty, { path: join(h.worldDir, "incoming", "inbox"), files: [] });
    await mkdir(empty!["path"] as string, { recursive: true });
    const picture = encodePng(solidImage(512, 512, [40, 120, 200, 255]));
    await writeFile(join(empty!["path"] as string, "maren-front.png"), picture);
    assert.deepEqual((await h.tool("get_inbox"))[0]!["files"], [{ name: "maren-front.png", bytes: picture.byteLength, kind: "image" }]);

    const filing = await h.prepare({ kind: "artifact-inbox", files: ["maren-front.png"], links: ["maren-kest"], checkReceiptIds: [await h.complete("list_artifacts")] });
    assert.deepEqual([filing.state, filing.decidedIn, filing.grantable], ["pending", "client-or-arke", true], "no chooser, so a client may answer it and a grant may cover it");
    const filed = await h.approve(filing.cardId);
    assert.equal(filed.state, "completed", filed.detail);
    const artifactId = /Filed 1 artifact: (ar_\w+)\./.exec(filed.result ?? "")?.[1];
    assert.ok(artifactId, `the receipt names what was filed: ${filed.result}`);
    assert.deepEqual(await readdir(empty!["path"] as string), [], "and the inbox holds it no longer");
    const artifact = h.store.getBundle().artifacts.find(one => one.id === artifactId)!;
    assert.deepEqual([artifact.kind, artifact.links], ["image", ["maren-kest"]]);

    const use = await h.prepare({ kind: "reference-artifact-use", artifactId, change: { operation: "main-photo", sheetId: "maren-kest" },
      checkReceiptIds: [await h.complete("list_sheets"), await h.complete("list_references"), await h.complete("list_artifacts")] });
    assert.deepEqual([use.state, use.decidedIn, use.grantable], ["pending", "client-or-arke", true]);
    const used = await h.approve(use.cardId);
    assert.equal(used.state, "completed", used.detail);

    // The sheet's reference is the picture: an upload's take, accepted as its anchor, that says which artifact it was.
    const take = h.store.getBundle().referenceTakes.find(one => one.reference?.sheetId === "maren-kest" && one.params["artifactId"] === artifactId);
    assert.ok(take, "a take for the character, made from the artifact");
    assert.deepEqual([take.provider, take.model, take.kind, take.params["copiedFrom"]], ["user", "upload", "main-photo", `artifacts/${artifact.file}`]);
    assert.deepEqual(new Uint8Array(await readFile(join(h.worldDir, "references", "maren-kest", "takes", take.id, take.media!))), new Uint8Array(picture));
    const kit = JSON.parse(await readFile(join(h.worldDir, "references", "maren-kest", "kit.json"), "utf8")) as ReferenceKit;
    assert.match(JSON.stringify(kit), new RegExp(take.id), "and the kit points at it");
    assert.ok(h.store.getBundle().artifacts.some(one => one.id === artifactId && one.retiredAt === undefined), "the artifact stays on the shelf as it was");
  } finally {
    await h.provider.close();
  }
});

it("a filed picture changed on disk since is refused, and so is one used for the wrong kind of sheet", async () => {
  const h = await harness();
  try {
    const inbox = (await h.tool("get_inbox"))[0]!["path"] as string;
    await mkdir(inbox, { recursive: true });
    await writeFile(join(inbox, "front.png"), encodePng(solidImage(256, 256, [200, 40, 40, 255])));
    const filed = await h.approve((await h.prepare({ kind: "artifact-inbox", files: ["front.png"], checkReceiptIds: [await h.complete("list_artifacts")] })).cardId);
    const artifactId = /Filed 1 artifact: (ar_\w+)\./.exec(filed.result ?? "")![1]!;
    const reads = async () => [await h.complete("list_sheets"), await h.complete("list_references"), await h.complete("list_artifacts")];
    await assert.rejects(h.prepare({ kind: "reference-artifact-use", artifactId, change: { operation: "character-sheet", sheetId: "the-vigil" }, checkReceiptIds: await reads() }),
      /can only be given to a character/);
    // The same bytes are no longer on the shelf: the card is made, and the picture is refused when it is read.
    const card = await h.prepare({ kind: "reference-artifact-use", artifactId, change: { operation: "main-photo-candidate", sheetId: "maren-kest" }, checkReceiptIds: await reads() });
    const artifact = h.store.getBundle().artifacts.find(one => one.id === artifactId)!;
    await writeFile(join(h.worldDir, "artifacts", artifact.file), encodePng(solidImage(256, 256, [10, 10, 10, 255])));
    const refused = await h.approve(card.cardId);
    assert.equal(refused.state, "failed");
    assert.match(refused.detail ?? "", /has changed since it was filed/);
    assert.equal(h.store.getBundle().referenceTakes.some(one => one.params["artifactId"] === artifactId), false);
  } finally {
    await h.provider.close();
  }
});
