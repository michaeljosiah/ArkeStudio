import assert from "node:assert/strict";
import { it } from "node:test";
import {
  AGENT_SETTINGS_SCHEMA_VERSION, AgentSettingsChangeSchema, ClientMessageSchema, ConversationActionCardSchema, groupApprovalEligible,
  type AgentSettingsChange, type ClientMessage, type ClientState, type HarnessAvailability, type ModelManifest,
} from "@arke-studio/contracts";
import { AgentCards, decidedOnlyInArke, grantEligible, type AgentThreadRef } from "../../src/application/agent-cards.js";
import { agentSettingsChangeAdapters, settingsChangeView, type AgentSettingsDeps } from "../../src/application/agent-settings-card.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import { findArkeAction, worldChatActionDescriptor } from "../../src/arke-actions/registry.js";
import { WorldStore } from "../../src/world/store.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { emptyClientState } from "../client-state.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * The settings card (SPEC-067 R-33): a paired agent proposes a change to one of the Studio's own
 * settings. The Studio's state, its settings file and its command path are stood in for; the
 * lifecycle, the thread and the decision path are the real ones.
 */
const AT = "2026-12-01T12:00:00.000Z";
const CLIENT = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };
const MANIFEST = { models: [
  { id: "gpt-image-2", displayName: "GPT Image 2", capability: "image", provider: "openai" },
  { id: "krea-2", displayName: "Krea 2", capability: "image", provider: "comfyui" },
  { id: "upscaler", displayName: "SeedVR2", capability: "image", provider: "comfyui", upscale: {} },
  { id: "seedance-2.0", displayName: "Seedance 2.0", capability: "video", provider: "fal" },
] } as unknown as ModelManifest;
const HARNESSES = [{ id: "opencode", label: "OpenCode", installed: true }, { id: "claude", label: "Claude Code", installed: true },
  { id: "codex", label: "Codex", installed: false }] as unknown as HarnessAvailability[];

/** A Studio that applies the eight commands to its own state, as the real handlers do, and can be told to refuse quietly. */
function studio() {
  const app = emptyClientState({ version: "9.9.9" }).app as ClientState["app"] & Record<string, any>;
  app.routing = { ...app.routing, defaults: { image: "gpt-image-2" } };
  app.models = { ...app.models, disabled: [] };
  app.research = { ...app.research, web: false };
  app.backgroundNotifications = "issues-only";
  const saved = { voxa: { backend: "voxa" }, harness: { engine: "opencode" } } as Record<string, any>;
  const sent: ClientMessage[] = [];
  const state = { quiet: false };
  const deps: AgentSettingsDeps = {
    app: () => app, settings: async () => saved as never, manifest: () => MANIFEST, harnesses: async () => HARNESSES,
    recipe: id => id === "comfyui-krea2-image" ? { displayName: "Local · Krea 2", sampling: true } : id === "plain" ? { displayName: "Plain", sampling: false } : undefined,
    dispatch: async message => {
      sent.push(message);
      if (state.quiet) return;
      switch (message.kind) {
        case "set-routing-default": app.routing = { ...app.routing, defaults: { ...app.routing.defaults, [message.capability]: message.modelId } }; break;
        case "set-model-enabled": app.models = { ...app.models, disabled: message.enabled ? app.models.disabled.filter((id: string) => id !== message.modelId) : [...app.models.disabled, message.modelId] }; break;
        case "set-local-sampling": app.localSampling = { ...app.localSampling, choices: { ...app.localSampling?.choices, [message.recipeId]: message.sampling ?? { preset: "fast" } } } as never; break;
        case "set-research-web": app.research = { ...app.research, web: message.enabled }; break;
        case "set-image-inspection": app.imageInspection = { cloud: message.provider ? app.imageInspection?.cloud ?? true : message.enabled,
          providers: { ...app.imageInspection?.providers, ...(message.provider ? { [message.provider]: message.enabled } : {}) } }; break;
        case "set-background-notifications": app.backgroundNotifications = message.preference; break;
        case "set-speech-backend": saved.voxa = { backend: message.backend }; break;
        case "set-harness-engine": saved.harness = { engine: message.engine }; break;
        default: throw new Error(`not a settings command: ${message.kind}`);
      }
    },
  };
  return { app, saved, sent, state, deps };
}
const view = async (change: AgentSettingsChange, s = studio()) => { const made = await settingsChangeView(s.deps, change); return [made.setting, made.current, made.proposed]; };

it("words each of the eight settings as its Settings row does: the setting, its value now, the value asked for", async () => {
  assert.deepEqual(await view({ kind: "set-routing-default", capability: "image", modelId: "krea-2" }), ["Model for Images", "GPT Image 2", "Krea 2"]);
  assert.deepEqual(await view({ kind: "set-routing-default", capability: "video", modelId: "seedance-2.0" }), ["Model for Video", "Not set", "Seedance 2.0"]);
  assert.deepEqual(await view({ kind: "set-model-enabled", modelId: "krea-2", enabled: false }), ["Krea 2", "On", "Off"]);
  assert.deepEqual(await view({ kind: "set-local-sampling", recipeId: "comfyui-krea2-image", sampling: { preset: "quality" } }), ["Krea 2 · Sampling", "Fast", "Quality"]);
  assert.deepEqual(await view({ kind: "set-research-web", enabled: true }), ["Search online", "Off", "On"]);
  assert.deepEqual(await view({ kind: "set-image-inspection", enabled: false }), ["Allow cloud image inspection", "On", "Off"]);
  assert.deepEqual(await view({ kind: "set-image-inspection", enabled: false, provider: "OpenAI" }), ["Allow cloud image inspection by OpenAI", "On", "Off"]);
  assert.deepEqual(await view({ kind: "set-background-notifications", preference: "off" }), ["Background notifications", "Issues only", "Off"]);
  assert.deepEqual(await view({ kind: "set-speech-backend", backend: "pipecat" }), ["Local speech engine", "Voxa · legacy", "Pipecat · Arke-managed"]);
  assert.deepEqual(await view({ kind: "set-harness-engine", engine: "claude" }), ["Harness for authoring", "OpenCode", "Claude Code"]);
});

it("each change is the Studio's own command, field for field", () => {
  const changes: AgentSettingsChange[] = [
    { kind: "set-routing-default", capability: "image", modelId: "krea-2" }, { kind: "set-model-enabled", modelId: "krea-2", enabled: false },
    { kind: "set-local-sampling", recipeId: "comfyui-krea2-image", sampling: { preset: "balanced" } }, { kind: "set-local-sampling", recipeId: "comfyui-krea2-image", sampling: null },
    { kind: "set-research-web", enabled: true }, { kind: "set-image-inspection", enabled: false, provider: "OpenAI" },
    { kind: "set-background-notifications", preference: "off" }, { kind: "set-speech-backend", backend: "pipecat" }, { kind: "set-harness-engine", engine: "codex" },
  ];
  for (const change of changes) {
    assert.ok(AgentSettingsChangeSchema.safeParse(change).success, change.kind);
    assert.deepEqual(ClientMessageSchema.parse(change), change, `${change.kind} is a command the Studio already takes`);
  }
  // Nothing an agent is never given (R-35), and no custom sampling values, which are a dialog's work.
  for (const not of [{ kind: "set-credential", provider: "openai", value: "sk" }, { kind: "set-spend-threshold", microUsd: 1 }, { kind: "choose-workspace-folder" },
    { kind: "set-local-sampling", recipeId: "x", sampling: { preset: "custom", values: {} } }, { kind: "set-research-web", enabled: true, extra: 1 }]) {
    assert.equal(AgentSettingsChangeSchema.safeParse(not).success, false, JSON.stringify(not));
  }
});

it("refuses by name what the Studio would refuse quietly, before any card is made", async () => {
  const refused = async (change: AgentSettingsChange, words: RegExp) => assert.rejects(settingsChangeView(studio().deps, change), words, JSON.stringify(change));
  await refused({ kind: "set-routing-default", capability: "llm", modelId: "x" }, /language model is chosen in Settings › Harness/);
  await refused({ kind: "set-routing-default", capability: "voice-stt", modelId: "x" }, /no routing default for voice-stt/);
  await refused({ kind: "set-routing-default", capability: "image", modelId: "nope" }, /"nope" is not a model Arke Studio knows/);
  await refused({ kind: "set-routing-default", capability: "image", modelId: "seedance-2.0" }, /Seedance 2\.0 is a video model, not image/);
  await refused({ kind: "set-routing-default", capability: "image", modelId: "upscaler" }, /SeedVR2 upscales a take/);
  const off = studio(); off.app.models = { ...off.app.models, disabled: ["krea-2"] };
  await assert.rejects(settingsChangeView(off.deps, { kind: "set-routing-default", capability: "image", modelId: "krea-2" }), /Krea 2 is switched off in AI models/);
  await refused({ kind: "set-model-enabled", modelId: "nope", enabled: false }, /not a model Arke Studio knows/);
  await refused({ kind: "set-local-sampling", recipeId: "plain", sampling: { preset: "quality" } }, /No local model by that id has sampling to set/);
  await refused({ kind: "set-local-sampling", recipeId: "nope", sampling: null }, /No local model by that id/);
  await refused({ kind: "set-harness-engine", engine: "codex" }, /Codex is not installed on this PC/);
});

async function fixture() {
  const s = studio();
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const held = new Map<string, AgentSettingsChange>();
  // A new service for each use, as the coordinator makes one: what a card was made for outlives it in `held`.
  const service = () => new ConversationActionService(store, { gate: null, actions: {}, supplied: agentSettingsChangeAdapters(s.deps, held), now: () => AT, isWorldOpen: () => true });
  const thread = await new WorldChatService(store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const cards = new AgentCards({ prepareActions: async () => { throw new Error("World Chat was asked to prepare a settings change."); },
    lifecycle: () => service().lifecycle, decide: (_store, decision) => service().decide(decision), now: () => Date.parse(AT) });
  const ref: AgentThreadRef = { store, conversationId: thread.id, client: CLIENT, receipts: [] };
  const prepare = async (change: AgentSettingsChange) => (await cards.prepare(ref, { actions: [{ kind: "settings-change", change }] })).cards[0]!;
  const card = async (cardId: string) => (await new WorldChatService(store.dir).load(thread.id))!.actions.find(one => one.actionId === cardId)!;
  const inClient = (cardId: string, decision: "approve" | "deny" = "approve", grant = false) =>
    cards.decide(ref, { cardId, decision, surface: "client-form", shownAt: AT, answeredAt: new Date(Date.parse(AT) + 3_000).toISOString(), ...(grant ? { grant: true as const } : {}) });
  const inArke = async (cardId: string, hostActions?: "refuse") => {
    const loaded = (await new WorldChatService(store.dir).load(thread.id))!;
    return service().decide({ kind: "conversation-action-decide", worldId: store.worldId, conversationId: thread.id, actionId: cardId as never,
      requestId: "01JZZZZZZZZZZZZZZZZZZZZZZS" as never, decision: "approve", expectedConversationSeq: loaded.seq, expectedStatus: "pending", ...(hostActions ? { hostActions } : {}) });
  };
  return { ...s, store, held, cards, ref, prepare, card, inClient, inArke };
}

it("is an agent's action and never Arke's own: registered card kinds with no model action behind them", () => {
  for (const [kind, reason] of [["agent-settings-change", "settings-change"], ["agent-privacy-settings-change", "privacy-sensitive"]] as const) {
    const descriptor = findArkeAction(kind);
    assert.ok(descriptor && descriptor.classification === "supported-by-arke", kind);
    assert.deepEqual([descriptor.cardFamily, descriptor.authority, descriptor.permissionReason], ["command", "settings", reason]);
  }
  for (const kind of ["settings-change", "agent-settings-change", "set-research-web"]) assert.equal(worldChatActionDescriptor(kind), undefined, `${kind} is no World Chat model action`);
  assert.equal(findArkeAction("set-research-web")?.classification, "out-of-scope-global", "the command itself stays outside what Arke may invoke");
});

it("makes the existing command card: one line, the setting now and what it becomes, answerable in the client and never by a grant", async () => {
  const h = await fixture();
  const before = h.store.schemaVersion;
  const made = await h.prepare({ kind: "set-routing-default", capability: "image", modelId: "krea-2" });
  assert.deepEqual([made.state, made.decidedIn, made.question.title, (made as { grantable?: boolean }).grantable], ["pending", "client-or-arke", "Change a setting", undefined]);
  assert.ok(before < AGENT_SETTINGS_SCHEMA_VERSION && h.store.schemaVersion >= AGENT_SETTINGS_SCHEMA_VERSION, "a build from before it refuses the reason, so the world is raised first");
  const card = await h.card(made.cardId);
  assert.ok(ConversationActionCardSchema.safeParse(card).success);
  assert.deepEqual([card.cardFamily, card.actionKind, card.authority.kind, card.shown.permissionReason], ["command", "agent-settings-change", "settings", "settings-change"]);
  assert.deepEqual(card.shown.body, { family: "command", commands: [{ label: "Model for Images", detail: "GPT Image 2 → Krea 2" }],
    expectedResult: "Krea 2 becomes the default for Images. A production that chose its own model keeps it.", undoAvailable: false });
  assert.deepEqual([groupApprovalEligible(card), grantEligible(card), decidedOnlyInArke(card)], [false, false, null], "no session grant covers a settings card (R-33)");
  assert.deepEqual(h.sent, [], "preparing changes nothing");
  const all = await h.inClient(made.cardId, "approve", true);
  assert.deepEqual([all.status, (all.body as { refused: string }).refused], [409, "grant-not-eligible"]);
  assert.deepEqual(h.sent, []);
});

it("changes the setting on an Approve submitted in the client, through the Studio's own command, and says what it now is", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-research-web", enabled: true });
  const answer = await h.inClient(made.cardId);
  assert.equal(answer.status, 200);
  const body = answer.body as { state: string; result?: string; decision: { where: string } };
  assert.deepEqual([body.state, body.decision.where, body.result], ["completed", "client-form", "Search online: On. Arke may search, read and cite pages online when a conversation asks it to."]);
  assert.deepEqual(h.sent, [{ kind: "set-research-web", enabled: true }]);
  assert.equal(h.app.research.web, true);
  assert.equal(h.held.size, 0, "a finished card is let go");
});

it("image inspection decides what leaves this PC: its card is privacy's, and decided only in Arke", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-image-inspection", enabled: false });
  assert.equal(made.decidedIn, "arke-only");
  const card = await h.card(made.cardId);
  assert.deepEqual([card.actionKind, card.shown.permissionReason], ["agent-privacy-settings-change", "privacy-sensitive"]);
  const refused = await h.inClient(made.cardId);
  assert.deepEqual([refused.status, (refused.body as { refused: string }).refused], [409, "arke-only"]);
  assert.deepEqual(h.sent, []);
  assert.equal((await h.inArke(made.cardId)).disposition, "recorded");
  assert.deepEqual(h.sent, [{ kind: "set-image-inspection", enabled: false }]);
});

it("a paired phone cannot approve a settings card: that restriction is the gateway's", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-background-notifications", preference: "off" });
  const refused = await h.inArke(made.cardId, "refuse");
  assert.deepEqual([refused.disposition, refused.reason], ["refused", "host-only"]);
  assert.deepEqual(h.sent, []);
});

it("makes no card for a setting that is already what was asked, or that the Studio would refuse", async () => {
  const h = await fixture();
  await assert.rejects(h.prepare({ kind: "set-research-web", enabled: false }), /Search online is already Off\./);
  await assert.rejects(h.prepare({ kind: "set-harness-engine", engine: "codex" }), /Codex is not installed on this PC/);
  assert.equal((await new WorldChatService(h.store.dir).load(h.ref.conversationId))!.actions.length, 0);
});

it("is stale once the setting has moved since the card was made: the card showed a now that is gone", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-routing-default", capability: "image", modelId: "krea-2" });
  // Changed in Settings while the card waited.
  h.app.routing = { ...h.app.routing, defaults: { image: "upscaler" } };
  const refused = await h.inArke(made.cardId);
  assert.equal(refused.disposition, "refused");
  assert.match(`${refused.detail ?? ""} ${(await h.card(made.cardId)).statusDetail ?? ""}`, /Model for Images has changed since this card was made\. Ask for a fresh card\./);
  assert.deepEqual(h.sent, []);
});

it("a change the Studio did not make is a failed card, never a completed one", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-background-notifications", preference: "off" });
  h.state.quiet = true;
  await h.inArke(made.cardId);
  const card = await h.card(made.cardId);
  assert.equal(card.status, "failed");
  assert.match(card.statusDetail ?? "", /Arke Studio did not change Background notifications\. Look at it in Settings\./);
  assert.equal(h.app.backgroundNotifications, "issues-only");
});

it("a card from before a restart is stale: what it was made for is held with the Studio's session", async () => {
  const h = await fixture();
  const made = await h.prepare({ kind: "set-speech-backend", backend: "pipecat" });
  h.held.clear();
  const refused = await h.inArke(made.cardId);
  assert.equal(refused.disposition, "refused");
  assert.match(`${refused.detail ?? ""} ${(await h.card(made.cardId)).statusDetail ?? ""}`, /Arke Studio restarted since this card was made/);
  assert.deepEqual(h.sent, []);
});
