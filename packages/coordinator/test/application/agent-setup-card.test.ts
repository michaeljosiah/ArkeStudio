import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_SETUP_SCHEMA_VERSION, ArkeSetupBodySchema, ConversationActionCardSchema, type ArkeSetupBody, type RuntimeProbes } from "@arke-studio/contracts";
import { AgentCards, decidedOnlyInArke, grantEligible, type AgentThreadRef } from "../../src/application/agent-cards.js";
import { agentSetupInstallAdapter, setupCardShown } from "../../src/application/agent-setup-card.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import { findArkeAction, worldChatActionDescriptor } from "../../src/arke-actions/registry.js";
import type { SetupInstallPlan } from "../../src/setup/local-setup.js";
import { WorldStore } from "../../src/world/store.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * The setup card (SPEC-067 R-30, R-31; design turn 290, frames 290d to 290f): a paired agent asks
 * for a managed component and the person decides. The plan is stood in for here; that it is the
 * setup service's own closure and guard is setup/install-closure.test.ts.
 */
const AT = "2026-12-01T12:00:00.000Z";
const CLIENT = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };
const WORLD = "01J8F3K2QW9VZX4N7M0RTYB6HC";
const GB = 1024;

const COMFY = { id: "comfyui-runtime", name: "ComfyUI", state: "available" as const, version: "0.38.0", downloadMb: 1995, installedMb: 8200,
  licence: { name: "GPL-3.0", source: "github.com/Comfy-Org/ComfyUI" }, needs: { gpu: "nvidia" as const } };
const KREA = { id: "comfyui-weights-comfyui-krea2-image", name: "Krea 2 · weights", state: "available" as const, downloadMb: 17_776, installedMb: 17_776,
  licence: { name: "Krea 2 Community License", source: "huggingface.co/Comfy-Org/Krea-2" }, needs: { gpu: "nvidia" as const, vramMb: 10_240, memMb: 30_720 } };
const plan = (adds: SetupInstallPlan["adds"], freeMb: number | null, over: Partial<SetupInstallPlan> = {}): SetupInstallPlan => {
  const installedMb = adds.reduce((sum, one) => sum + one.installedMb, 0);
  return { componentId: adds.at(-1)!.id, name: adds.at(-1)!.name, state: "available", adds,
    downloadMb: adds.reduce((sum, one) => sum + one.downloadMb, 0), installedMb,
    volumes: [{ root: "D:\\", needMb: installedMb, freeMb, shortMb: freeMb === null ? 0 : Math.max(0, installedMb + 2000 - freeMb) }], ...over };
};
const RTX: RuntimeProbes = { vramMb: 12 * GB, memMb: 32 * GB, diskFreeMb: 100 * GB, accelerators: ["cuda"] };
const body = (made: ReturnType<typeof setupCardShown>): ArkeSetupBody => made.body as ArkeSetupBody;

it("states what the install adds, its sizes, the free space, the hardware and each licence, and nothing else", () => {
  const shown = setupCardShown(plan([COMFY], 212 * GB), RTX, WORLD);
  assert.equal(shown.title, "Install ComfyUI");
  assert.deepEqual(body(shown), { family: "setup", componentId: "comfyui-runtime",
    adds: [{ name: "ComfyUI", version: "v0.38.0", downloadMb: 1995, licence: "GPL-3.0", source: "github.com/Comfy-Org/ComfyUI" }],
    downloadMb: 1995, diskMb: 8200, free: [{ volume: "D:", freeMb: 212 * GB, shortMb: 0 }], needs: "NVIDIA GPU", machine: "NVIDIA GPU · 12 GB" });
  assert.ok(ArkeSetupBodySchema.safeParse(body(shown)).success);
  assert.equal(shown.permissionReason, "external-network-action");
});

it("adds a dependency first, sums the closure, and asks of the machine what the whole closure needs", () => {
  const shown = body(setupCardShown(plan([COMFY, KREA], 212 * GB), RTX, WORLD));
  assert.deepEqual(shown.adds.map(one => [one.name, one.version, one.licence]), [["ComfyUI", "v0.38.0", "GPL-3.0"], ["Krea 2 · weights", undefined, "Krea 2 Community License"]]);
  assert.deepEqual([shown.downloadMb, shown.diskMb], [1995 + 17_776, 8200 + 17_776]);
  assert.deepEqual([shown.needs, shown.machine], ["NVIDIA GPU · 10 GB · 30 GB RAM", "NVIDIA GPU · 12 GB · 32 GB RAM"]);
  assert.equal(shown.blocked, undefined);
});

it("names the one fact that stops it: the short volume, then a measured machine that falls short", () => {
  const short = body(setupCardShown(plan([COMFY], 5222), RTX, WORLD));
  assert.deepEqual(short.blocked, { fact: "disk", reason: "Not enough space on D:" });
  assert.deepEqual(short.free, [{ volume: "D:", freeMb: 5222, shortMb: 8200 + 2000 - 5222 }], "short by the peak and the guard's room to work, as the install itself would refuse it");

  const noCard = body(setupCardShown(plan([COMFY], 212 * GB), { ...RTX, accelerators: [], vramMb: null }, WORLD));
  assert.deepEqual([noCard.machine, noCard.blocked], ["no NVIDIA GPU", { fact: "hardware", reason: "This PC has no NVIDIA GPU" }]);
  const small = body(setupCardShown(plan([COMFY, KREA], 212 * GB), { ...RTX, vramMb: 8 * GB }, WORLD));
  assert.deepEqual([small.machine, small.blocked], ["NVIDIA GPU · 8 GB · 32 GB RAM", { fact: "hardware", reason: "Not enough GPU memory" }]);
  const lean = body(setupCardShown(plan([COMFY, KREA], 212 * GB), { ...RTX, memMb: 16 * GB }, WORLD));
  assert.deepEqual(lean.blocked, { fact: "hardware", reason: "Not enough memory" });
  // Disk and hardware both short: the one a person can fix is the one named.
  assert.equal(body(setupCardShown(plan([COMFY], 5222), { ...RTX, accelerators: [] }, WORLD)).blocked?.fact, "disk");
});

it("never refuses on what was not measured", () => {
  for (const probes of [null, { vramMb: null, memMb: null, diskFreeMb: null }, { vramMb: null, memMb: null, diskFreeMb: null, accelerators: null }] as Array<RuntimeProbes | null>) {
    const shown = body(setupCardShown(plan([COMFY, KREA], null), probes, WORLD));
    assert.deepEqual([shown.blocked, shown.machine, shown.free], [undefined, null, []], JSON.stringify(probes));
    assert.equal(shown.needs, "NVIDIA GPU · 10 GB · 30 GB RAM", "what it needs is still said");
  }
});

async function fixture(first: SetupInstallPlan | null) {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const state = { plan: first as SetupInstallPlan | null, probes: RTX as RuntimeProbes | null, installed: [] as string[] };
  const adapter = agentSetupInstallAdapter({ plan: async id => state.plan && state.plan.componentId === id ? state.plan : null, probes: () => state.probes,
    install: async id => { state.installed.push(id); } });
  const service = new ConversationActionService(store, { gate: null, actions: {}, supplied: [adapter], now: () => AT, isWorldOpen: () => true });
  const thread = await new WorldChatService(store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const cards = new AgentCards({ prepareActions: async () => { throw new Error("World Chat was asked to prepare a setup action."); },
    lifecycle: () => service.lifecycle, decide: (_store, decision) => service.decide(decision), now: () => Date.parse(AT) });
  const ref: AgentThreadRef = { store, conversationId: thread.id, client: CLIENT, receipts: [] };
  const prepare = (componentId = "comfyui-runtime") => cards.prepare(ref, { actions: [{ kind: "setup-install", componentId }] });
  const card = async (cardId: string) => (await new WorldChatService(store.dir).load(thread.id))!.actions.find(one => one.actionId === cardId)!;
  const decide = async (cardId: string, decision: "approve" | "deny" = "approve") => {
    const loaded = (await new WorldChatService(store.dir).load(thread.id))!;
    return service.decide({ kind: "conversation-action-decide", worldId: store.worldId, conversationId: thread.id, actionId: cardId as never,
      requestId: `01JZZZZZZZZZZZZZZZZZZZZZ${decision === "approve" ? "ZA" : "ZD"}` as never, decision, expectedConversationSeq: loaded.seq, expectedStatus: "pending" });
  };
  const decideAs = (input: { actionId: string; seq: number; hostActions?: "refuse" }) => service.decide({ kind: "conversation-action-decide", worldId: store.worldId, conversationId: thread.id,
    actionId: input.actionId as never, requestId: "01JZZZZZZZZZZZZZZZZZZZZZZP" as never, decision: "approve", expectedConversationSeq: input.seq, expectedStatus: "pending",
    ...(input.hostActions ? { hostActions: input.hostActions } : {}) });
  return { store, state, cards, ref, prepare, card, decide, decideAs };
}

it("is an agent's action and never Arke's own: a registered card kind with no model action behind it", () => {
  const descriptor = findArkeAction("agent-setup-install");
  assert.ok(descriptor && descriptor.classification === "supported-by-arke");
  assert.deepEqual([descriptor.cardFamily, descriptor.authority, descriptor.permissionReason], ["setup", "setup", "external-network-action"]);
  for (const kind of ["setup-install", "agent-setup-install", "setup"]) assert.equal(worldChatActionDescriptor(kind), undefined, `${kind} is no World Chat model action`);
  assert.equal(findArkeAction("setup-install")?.classification, "out-of-scope-global", "the command itself stays outside what Arke may invoke");
});

it("prepares a pending setup card on the agent's thread, answerable in the client and never by a grant", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const before = h.store.schemaVersion;
  const prepared = await h.prepare();
  assert.deepEqual(prepared.cards.map(one => [one.state, one.decidedIn, one.question.title]), [["pending", "client-or-arke", "Install ComfyUI"]]);
  assert.equal((prepared.cards[0] as { grantable?: boolean }).grantable, undefined, "the client is never told it may offer Approve all");
  assert.ok(before < AGENT_SETUP_SCHEMA_VERSION && h.store.schemaVersion >= AGENT_SETUP_SCHEMA_VERSION, "the world is raised before a family an older build cannot read");
  const card = await h.card(prepared.cards[0]!.cardId);
  assert.ok(ConversationActionCardSchema.safeParse(card).success);
  assert.deepEqual([card.cardFamily, card.actionKind, card.authority.kind, card.availableDecisions], ["setup", "agent-setup-install", "setup", ["approve", "deny"]]);
  assert.equal(decidedOnlyInArke(card), null, "the owner's word, 2026-12-01: a setup card may be answered in the client");
  assert.equal(grantEligible(card), false, "a session grant never covers a setup card (R-25)");
  assert.deepEqual(h.state.installed, [], "preparing is not permission (R-31)");
  const granted = await h.cards.decide(h.ref, { cardId: card.actionId, decision: "approve", surface: "client-form", shownAt: AT, answeredAt: AT, grant: true });
  assert.deepEqual([granted.status, (granted.body as { refused: string }).refused], [409, "grant-not-eligible"], "an Approve all on it approves nothing");
  assert.deepEqual(h.state.installed, []);
});

it("installs on an Approve submitted in the client, and records where it was decided", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const { cards: [made] } = await h.prepare();
  const answer = await h.cards.decide(h.ref, { cardId: made!.cardId, decision: "approve", surface: "client-form", shownAt: AT, answeredAt: new Date(Date.parse(AT) + 4_000).toISOString() });
  assert.equal(answer.status, 200);
  const body = answer.body as { state: string; result?: string; decision: { outcome: string; where: string; by: string; answeredInMs: number } };
  assert.deepEqual([body.state, body.decision.outcome, body.decision.where, body.decision.by, body.decision.answeredInMs], ["completed", "approved", "client-form", "Claude Code", 4_000]);
  assert.match(body.result ?? "", /^Install started: ComfyUI\./);
  assert.deepEqual(h.state.installed, ["comfyui-runtime"]);
});

it("a paired phone still cannot approve an install: that restriction is the gateway's and is unchanged", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const { cards: [made] } = await h.prepare();
  const loaded = (await new WorldChatService(h.store.dir).load(h.ref.conversationId))!;
  // What the remote gateway sends for every decision from a paired device.
  const refused = await h.decideAs({ actionId: made!.cardId, seq: loaded.seq, hostActions: "refuse" });
  assert.deepEqual([refused.disposition, refused.reason], ["refused", "host-only"]);
  assert.deepEqual(h.state.installed, []);
});

it("a card that cannot run is refused in the client as it is in Arke", async () => {
  const h = await fixture(plan([COMFY], 5222));
  const { cards: [made] } = await h.prepare();
  const answer = await h.cards.decide(h.ref, { cardId: made!.cardId, decision: "approve", surface: "client-form", shownAt: AT, answeredAt: AT });
  assert.equal(answer.status, 409);
  assert.deepEqual(h.state.installed, []);
  assert.equal((await h.card(made!.cardId)).status, "pending");
});

it("installs once it is approved in Arke, through the setup service, and says the install has started", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const { cards: [made] } = await h.prepare();
  const answer = await h.decide(made!.cardId);
  assert.equal(answer.disposition, "recorded");
  assert.deepEqual(h.state.installed, ["comfyui-runtime"]);
  const card = await h.card(made!.cardId);
  assert.equal(card.status, "completed");
  assert.match(card.receipt?.summary ?? "", /^Install started: ComfyUI\./);
  // The card is completed and the download is not: the agent is told which, in the same answer.
  const read = await h.cards.get(h.ref, made!.cardId) as { state: string; result?: string; decision?: { where: string } };
  assert.deepEqual([read.state, read.decision?.where], ["completed", "arke"]);
  assert.match(read.result ?? "", /^Install started: ComfyUI\. Its progress is in Settings and in get_studio_status\./);
});

it("a denied card installs nothing", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const { cards: [made] } = await h.prepare();
  assert.equal((await h.decide(made!.cardId, "deny")).disposition, "recorded");
  assert.deepEqual([h.state.installed, (await h.card(made!.cardId)).status], [[], "denied"]);
});

it("a card that cannot run can only be denied, and says why", async () => {
  const h = await fixture(plan([COMFY], 5222));
  const { cards: [made] } = await h.prepare();
  const card = await h.card(made!.cardId);
  assert.deepEqual([card.status, card.availableDecisions, card.blockedReason], ["pending", ["deny"], "Not enough space on D:"]);
  const answer = await h.decide(made!.cardId);
  assert.equal(answer.disposition, "refused");
  assert.deepEqual(h.state.installed, []);
});

it("measures again at Approve: a disk filled since refuses on the card, and one already installed is stale", async () => {
  const h = await fixture(plan([COMFY], 212 * GB));
  const { cards: [made] } = await h.prepare();
  h.state.plan = plan([COMFY], 5222);
  const refused = await h.decide(made!.cardId);
  assert.equal(refused.disposition, "refused");
  assert.match(refused.detail ?? "", /Not enough space on D:\./);
  assert.deepEqual(h.state.installed, []);

  h.state.plan = plan([COMFY], 212 * GB, { state: "ready" });
  const stale = await h.decide(made!.cardId);
  assert.equal(stale.disposition, "refused");
  assert.match(stale.detail ?? (await h.card(made!.cardId)).statusDetail ?? "", /already installed/);
  assert.deepEqual(h.state.installed, []);
});

// Codex on PR 3434: the card is consent to what it lists, and Settings can change that under it.
it("is stale once the install would add something the card never listed, and stands when it would add less", async () => {
  // The runtime was installed when the weights were asked for, so the card lists the weights alone.
  const grown = await fixture(plan([KREA], 212 * GB));
  const { cards: [alone] } = await grown.prepare(KREA.id);
  assert.deepEqual(((await grown.card(alone!.cardId)).shown.body as ArkeSetupBody).adds.map(one => one.name), ["Krea 2 · weights"]);
  // Then the runtime is removed in Settings: approving would now download it too.
  grown.state.plan = plan([COMFY, KREA], 212 * GB);
  const refused = await grown.decide(alone!.cardId);
  assert.equal(refused.disposition, "refused");
  const after = await grown.card(alone!.cardId);
  assert.match(`${refused.detail ?? ""} ${after.statusDetail ?? ""}`, /would now also add ComfyUI\. Ask for a fresh card\./);
  assert.deepEqual(grown.state.installed, [], "nothing the card did not name is downloaded");

  // The other way round: a dependency arrived by itself, so the card asks for more than is left.
  const shrunk = await fixture(plan([COMFY, KREA], 212 * GB));
  const { cards: [both] } = await shrunk.prepare(KREA.id);
  shrunk.state.plan = plan([KREA], 212 * GB);
  assert.equal((await shrunk.decide(both!.cardId)).disposition, "recorded");
  assert.deepEqual(shrunk.state.installed, [KREA.id]);
});

it("refuses by name what it cannot card: an unknown id, one already here or on its way, and one with no licence on record", async () => {
  const unknown = await fixture(null);
  await assert.rejects(unknown.prepare("no-such-component"), /No component by that id\. get_studio_status lists/);
  for (const [state, words] of [["ready", /ComfyUI is already installed\./], ["present", /already installed/], ["downloading", /already being installed/], ["queued", /already being installed/]] as const) {
    const h = await fixture(plan([COMFY], 212 * GB, { state }));
    await assert.rejects(h.prepare(), words, state);
  }
  // Codex on PR 3434: a paused download in the closure is left as it is by an install, so the rest
  // would wait on it behind a card that said the install had started. Its own, or one it needs.
  const own = await fixture(plan([COMFY], 212 * GB, { state: "paused" }));
  await assert.rejects(own.prepare(), /ComfyUI is paused\. Resume it in Arke Studio's Settings, then ask again\./);
  const needed = await fixture(plan([{ ...COMFY, state: "paused" }, KREA], 212 * GB));
  await assert.rejects(needed.prepare(KREA.id), /ComfyUI is paused\. Resume it/, "the weights were asked for; the runtime they need is what stops them");
  // And one paused after its card was made is refused at Approve, not started.
  const later = await fixture(plan([COMFY, KREA], 212 * GB));
  const { cards: [made] } = await later.prepare(KREA.id);
  later.state.plan = plan([{ ...COMFY, state: "paused" }, KREA], 212 * GB);
  assert.equal((await later.decide(made!.cardId)).disposition, "refused");
  assert.deepEqual(later.state.installed, []);

  // Files with no models folder mapped: the install would block and download nothing.
  const unmapped = await fixture(plan([COMFY, { ...KREA, unmapped: true }], 212 * GB));
  await assert.rejects(unmapped.prepare(KREA.id), /Krea 2 · weights has no models folder to land in\. Set one for the engine in Arke Studio's Settings, then ask again\./);

  const { licence: _licence, ...bare } = KREA;
  const unlicensed = await fixture(plan([COMFY, bare], 212 * GB));
  await assert.rejects(unlicensed.prepare(bare.id), /no licence on record for Krea 2 · weights.*installed in Arke Studio's Settings/);
  assert.equal((await new WorldChatService(unlicensed.store.dir).load(unlicensed.ref.conversationId))!.actions.length, 0, "and no card is left on the thread");
});
