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
const who: AgentClientInfo = { id: randomUUID(), name: "Claude Code", kind: "claude-code", user: "", createdAt: Date.now(), expiresAt: null, lastUsedAt: null, approveWithoutAsking: false };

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
  const prepare = async (action: Record<string, unknown>) =>
    ((await tool("prepare_action", { actions: [action] }))[0] as { cards: Array<{ cardId: string; state: string; decidedIn: string; grantable?: boolean }> }).cards[0]!;
  /** The person's Approve, in Arke: the command a press on the thread sends. */
  /** `fromPhone`: as the remote gateway forwards a paired phone's press, marked so that what is the host's is refused. */
  const approve = async (cardId: string, fromPhone = false) => {
    const thread = store.getBundle().conversations.find(row => row.agent?.clientId === who.id)!;
    const seq = (await new WorldChatService(store.dir).load(thread.id))!.seq;
    await coordinator.dispatch({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId: thread.id, actionId: cardId,
      expectedConversationSeq: seq, expectedStatus: "pending", decision: "approve", requestId: ulid(), ...(fromPhone ? { hostActions: "refuse" } : {}) } as ClientMessage);
    return (await tool("get_action", { cardId }))[0] as { state: string; result?: string; detail?: string };
  };
  return { provider, worldDir, store, tool, prepare, approve };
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

    // No read behind it and no receipt: what the card shows is worked out from the inbox as it stands.
    const filing = await h.prepare({ kind: "file-inbox", files: ["maren-front.png"], links: ["maren-kest"] });
    assert.deepEqual([filing.state, filing.decidedIn, filing.grantable], ["pending", "client-or-arke", true], "no chooser, so a client may answer it and a grant may cover it");
    // Approved from the person's paired phone (issue 3673): nothing opens on the PC, so the desk need not be where they are.
    const filed = await h.approve(filing.cardId, true);
    assert.equal(filed.state, "completed", filed.detail);
    const artifactId = /Filed 1 artifact: (ar_\w+)\./.exec(filed.result ?? "")?.[1];
    assert.ok(artifactId, `the receipt names what was filed: ${filed.result}`);
    assert.deepEqual(await readdir(empty!["path"] as string), [], "and the inbox holds it no longer");
    const artifact = h.store.getBundle().artifacts.find(one => one.id === artifactId)!;
    assert.deepEqual([artifact.kind, artifact.links], ["image", ["maren-kest"]]);

    const use = await h.prepare({ kind: "use-filed-picture", artifactId, change: { operation: "main-photo", sheetId: "maren-kest" } });
    assert.deepEqual([use.state, use.decidedIn, use.grantable], ["pending", "client-or-arke", true]);
    const used = await h.approve(use.cardId, true);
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
    const filed = await h.approve((await h.prepare({ kind: "file-inbox", files: ["front.png"] })).cardId);
    const artifactId = /Filed 1 artifact: (ar_\w+)\./.exec(filed.result ?? "")![1]!;
    await assert.rejects(h.prepare({ kind: "use-filed-picture", artifactId, change: { operation: "character-sheet", sheetId: "the-vigil" } }), /can only be given to a character/);
    await assert.rejects(h.prepare({ kind: "use-filed-picture", artifactId, change: { operation: "location-view-candidate", sheetId: "maren-kest" } }), /can only be added to a location/);
    await assert.rejects(h.prepare({ kind: "use-filed-picture", artifactId: `ar_${"0".repeat(26)}`, change: { operation: "main-photo", sheetId: "maren-kest" } }), /not a picture on this world's shelf/);
    // The same bytes are no longer on the shelf: the card is made, and the picture is refused when it is read.
    const card = await h.prepare({ kind: "use-filed-picture", artifactId, change: { operation: "main-photo-candidate", sheetId: "maren-kest" } });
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

it("refuses an inbox file by name before any card is made, and stales a card whose file changed", async () => {
  const h = await harness();
  try {
    const inbox = (await h.tool("get_inbox"))[0]!["path"] as string;
    await mkdir(join(inbox, "a folder.png"), { recursive: true });
    await writeFile(join(inbox, "tool.exe"), "MZ");
    await writeFile(join(inbox, "notes.txt"), "First draft.");
    const shelf = h.store.getBundle().artifacts.length;
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["missing.png"] }), /missing\.png is not a file in this world's inbox/);
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["a folder.png"] }), /a folder\.png is not a file in this world's inbox/);
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["tool.exe"] }), /tool\.exe is not a kind of file the shelf holds/);
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["notes.txt", "NOTES.txt"] }), /Name each inbox file once/);
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["notes.txt"], productionId: "no-such-production" }), /That production is not in this world/);
    // A name is a name (SPEC-041 R-108): one with a folder in it, or that climbs out, is no action at all, and is named by its place.
    for (const name of ["../world.json", "sub/notes.txt", "sub\\notes.txt", "C:\\secrets.txt", ".hidden.txt", " notes.txt", "notes.txt."]) {
      await assert.rejects(h.prepare({ kind: "file-inbox", files: [name] }), /actions\[0\]\.files\[0\]: a file's own name in the inbox/, name);
    }
    // A path is not a field either.
    await assert.rejects(h.prepare({ kind: "file-inbox", files: ["notes.txt"], path: "C:\\Users" }), /actions\[0\]/);

    const card = await h.prepare({ kind: "file-inbox", files: ["notes.txt"] });
    await writeFile(join(inbox, "notes.txt"), "A second, longer draft that nobody was shown.");
    const stale = await h.approve(card.cardId);
    assert.equal(stale.state, "stale");
    assert.match(stale.detail ?? "", /has changed since it was made/);
    assert.equal(h.store.getBundle().artifacts.length, shelf, "nothing was filed");
    assert.deepEqual((await readdir(inbox)).filter(name => name.endsWith(".txt")), ["notes.txt"], "and the file stays where it was");

    // The size on a card is rounded, and says nothing of what the bytes are (Codex on PR 3671): a file
    // replaced by another of exactly its length is still not the file the card was made for.
    await writeFile(join(inbox, "plan.txt"), "Meet at the north gate.");
    const sameSize = await h.prepare({ kind: "file-inbox", files: ["plan.txt"] });
    await writeFile(join(inbox, "plan.txt"), "Meet at the south gate.");
    const swapped = await h.approve(sameSize.cardId);
    assert.equal(swapped.state, "stale");
    assert.match(swapped.detail ?? "", /has changed since it was made/);
    assert.equal(h.store.getBundle().artifacts.length, shelf, "the replacement was not filed in its place");
    assert.equal(await readFile(join(inbox, "plan.txt"), "utf8"), "Meet at the south gate.", "and it stays in the inbox, to be asked for as itself");
  } finally {
    await h.provider.close();
  }
});
