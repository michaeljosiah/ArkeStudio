import {
  AGENT_ROUTED_CAPABILITY_LABELS, AgentSettingsChangeActionSchema, SAMPLING_CHOICE_NAMES,
  type AgentSettingsChange, type AppSettings, type ClientMessage, type ClientState, type ConversationActionCard,
  type ConversationActionShownProjection, type HarnessAvailability, type ModelManifest,
} from "@arke-studio/contracts";
import { ConversationActionPreparationError, type ConversationActionAuthorityAdapter, type ConversationActionValidation } from "../arke-actions/lifecycle.js";

/**
 * The settings card (SPEC-067 R-33): a paired agent proposes a change to one of the Studio's own
 * settings, and the person decides. Eight settings, each the coordinator command Settings itself
 * sends: routing defaults, enabled models, local sampling, web research, image inspection,
 * background notifications, the speech backend and the writing engine.
 *
 * Like the setup card, this is an agent's action and never Arke's own: its assistant works inside
 * an open world, and the registry classes every one of these commands as outside that. The card
 * is the existing command card, one line: the setting under the name its Settings row carries, the
 * value now, and the value it becomes. No session grant covers it, because Arke's group rule
 * takes only authored changes and this card's reason is its own.
 *
 * The command handlers refuse quietly: a model that is switched off, a harness that is not
 * installed. A card that said "done" after one of those would be a lie the person approved, so:
 * - what can be known beforehand is refused by name, and no card is made;
 * - the value is read again at Approve, and a setting that has moved since the card was made
 *   makes the card stale, because the card showed a "now" that is no longer true;
 * - after the command runs the value is read once more, and a change that did not take is a
 *   failed card, never a completed one.
 *
 * Image inspection decides what leaves this PC, so its card keeps the reason every card of that
 * kind has, `privacy-sensitive`, and is decided only in Arke (agent-cards.ts).
 */

export const AGENT_SETTINGS_CHANGE_KIND = "agent-settings-change";
/** The same card for the one setting that decides what leaves this PC: its own kind, because a kind has one permission reason. */
export const AGENT_PRIVACY_SETTINGS_CHANGE_KIND = "agent-privacy-settings-change";
/** Which kind a change is carded under. */
export const settingsChangeKind = (change: AgentSettingsChange): string => change.kind === "set-image-inspection" ? AGENT_PRIVACY_SETTINGS_CHANGE_KIND : AGENT_SETTINGS_CHANGE_KIND;

export interface AgentSettingsDeps {
  /** The app's state as every window has it. */
  app(): ClientState["app"];
  /** The saved settings, for the two values that are not in app state until something reports them. Null with no settings file. */
  settings(): Promise<AppSettings | null>;
  manifest(): ModelManifest | null;
  /** The harnesses this PC has, as Settings › Harness lists them. */
  harnesses(): Promise<readonly HarnessAvailability[]>;
  /** A local recipe's name and whether it has sampling to set. */
  recipe(id: string): { displayName: string; sampling: boolean } | undefined;
  /** The Studio's own command path, as a press in Settings takes it. */
  dispatch(message: ClientMessage): Promise<void>;
}

/** A refusal written for the agent: why no card was made. The lifecycle passes its own kind of error on in its words. */
export class SettingsCardRefusal extends ConversationActionPreparationError {}

/** One setting as the card states it: its name on the screen, its value now and the one asked for, and what follows. */
export interface SettingsChangeView { setting: string; current: string; proposed: string; result: string; privacy?: true }

const onOff = (on: boolean): string => on ? "On" : "Off";
// Settings › Notifications' own three options.
const NOTIFICATIONS = { "background-results-and-issues": "Results and issues", "issues-only": "Issues only", off: "Off" } as const;
// The Engines pane's own two options.
const SPEECH = { pipecat: "Pipecat · Arke-managed", voxa: "Voxa · legacy" } as const;

/**
 * What a change would do, in the Settings screen's words, or the reason it cannot be carded.
 * Reading only: nothing here writes.
 */
export async function settingsChangeView(deps: AgentSettingsDeps, change: AgentSettingsChange): Promise<SettingsChangeView> {
  const app = deps.app(), manifest = deps.manifest();
  const model = (id: string) => manifest?.models.find(one => one.id === id);
  switch (change.kind) {
    case "set-routing-default": {
      const label = (AGENT_ROUTED_CAPABILITY_LABELS as Record<string, string | undefined>)[change.capability];
      if (!label) throw new SettingsCardRefusal(change.capability === "llm" ? "The language model is chosen in Settings › Harness, not as a routing default."
        : `There is no routing default for ${change.capability}. The routed capabilities are: ${Object.keys(AGENT_ROUTED_CAPABILITY_LABELS).join(", ")}.`);
      const chosen = model(change.modelId);
      if (!chosen) throw new SettingsCardRefusal(`"${change.modelId}" is not a model Arke Studio knows. get_studio_status lists the routing defaults.`);
      if (chosen.capability !== change.capability) throw new SettingsCardRefusal(`${chosen.displayName} is a ${chosen.capability} model, not ${change.capability}.`);
      if (chosen.upscale !== undefined) throw new SettingsCardRefusal(`${chosen.displayName} upscales a take. It cannot be the default.`);
      if (app.models.disabled.includes(chosen.id)) throw new SettingsCardRefusal(`${chosen.displayName} is switched off in AI models.`);
      const now = app.routing.defaults[change.capability];
      return { setting: `Model for ${label}`, current: now ? model(now)?.displayName ?? now : "Not set", proposed: chosen.displayName,
        result: `${chosen.displayName} becomes the default for ${label}. A production that chose its own model keeps it.` };
    }
    case "set-model-enabled": {
      const chosen = model(change.modelId);
      if (!chosen) throw new SettingsCardRefusal(`"${change.modelId}" is not a model Arke Studio knows.`);
      return { setting: chosen.displayName, current: onOff(!app.models.disabled.includes(chosen.id)), proposed: onOff(change.enabled),
        result: change.enabled ? `${chosen.displayName} is offered in the model pickers again.`
          : `${chosen.displayName} appears in no picker. Where it is already a default, that default is flagged, not changed.` };
    }
    case "set-local-sampling": {
      const recipe = deps.recipe(change.recipeId);
      if (!recipe?.sampling) throw new SettingsCardRefusal("No local model by that id has sampling to set.");
      const now = app.localSampling?.choices[change.recipeId]?.preset ?? "fast";
      return { setting: `${recipe.displayName.replace(/^Local · /, "")} · Sampling`, current: SAMPLING_CHOICE_NAMES[now],
        proposed: SAMPLING_CHOICE_NAMES[change.sampling?.preset ?? "fast"], result: "New jobs only. Nothing queued or already made changes." };
    }
    case "set-research-web":
      return { setting: "Search online", current: onOff(app.research.web), proposed: onOff(change.enabled),
        result: change.enabled ? "Arke may search, read and cite pages online when a conversation asks it to." : "Arke stays offline." };
    case "set-image-inspection": {
      const now = change.provider ? app.imageInspection?.providers[change.provider] !== false : app.imageInspection?.cloud !== false;
      return { setting: change.provider ? `Allow cloud image inspection by ${change.provider}` : "Allow cloud image inspection", current: onOff(now), proposed: onOff(change.enabled),
        result: change.enabled ? "Pictures from a world may be sent to a cloud model so Arke can look at them." : "Pictures from a world are not sent to a cloud model.",
        privacy: true };
    }
    case "set-background-notifications":
      return { setting: "Background notifications", current: NOTIFICATIONS[app.backgroundNotifications], proposed: NOTIFICATIONS[change.preference],
        result: "Applies to notices shown while Arke Studio is in the background." };
    case "set-speech-backend": {
      const now = (await deps.settings())?.voxa.backend ?? app.voiceRuntime?.backend ?? "voxa";
      return { setting: "Local speech engine", current: SPEECH[now], proposed: SPEECH[change.backend], result: "The local speech engine restarts with the one chosen." };
    }
    case "set-harness-engine": {
      const harnesses = await deps.harnesses();
      const chosen = harnesses.find(one => one.id === change.engine);
      if (!chosen?.installed) throw new SettingsCardRefusal(`${chosen?.label ?? change.engine} is not installed on this PC, so it cannot be chosen. Settings › Harness says how to add it.`);
      const now = (await deps.settings())?.harness.engine ?? app.harness?.engine ?? "opencode";
      return { setting: "Harness for authoring", current: harnesses.find(one => one.id === now)?.label ?? now, proposed: chosen.label,
        result: "Takes effect the next time Arke Studio starts." };
    }
  }
}

function shown(view: SettingsChangeView, worldId: string): ConversationActionShownProjection {
  return {
    title: "Change a setting",
    consequence: `Changes ${view.setting} in Arke Studio's settings.`,
    affectedTargets: [{ kind: "world", id: worldId }], ripples: [],
    permissionReason: view.privacy ? "privacy-sensitive" : "settings-change",
    body: { family: "command", commands: [{ label: view.setting, detail: `${view.current} → ${view.proposed}` }], expectedResult: view.result, undoAvailable: false },
  };
}

/**
 * `held` is the change each waiting card was made for, by card. The lifecycle keeps a payload's
 * digest and hands the payload itself to its authority, which here is the settings file and has
 * nowhere of its own to put it; so it is held in the Studio's memory, by whoever owns the adapters,
 * and a card from before a restart is stale.
 */
export function agentSettingsChangeAdapters(deps: AgentSettingsDeps, held: Map<string, AgentSettingsChange>): ConversationActionAuthorityAdapter[] {
  return [AGENT_SETTINGS_CHANGE_KIND, AGENT_PRIVACY_SETTINGS_CHANGE_KIND].map(kind => settingsAdapter(deps, held, kind));
}

function settingsAdapter(deps: AgentSettingsDeps, changes: Map<string, AgentSettingsChange>, actionKind: string): ConversationActionAuthorityAdapter {
  const line = (card: ConversationActionCard): string | undefined => card.shown.body.family === "command" ? card.shown.body.commands[0]?.detail : undefined;
  return {
    actionKind,
    async prepare({ intent, payload }) {
      const { change } = AgentSettingsChangeActionSchema.parse(payload);
      if (settingsChangeKind(change) !== actionKind) throw new SettingsCardRefusal("That setting is carded under another kind.");
      const view = await settingsChangeView(deps, change);
      if (view.current === view.proposed) throw new SettingsCardRefusal(`${view.setting} is already ${view.proposed}.`);
      changes.set(intent.actionId, change);
      return { authority: { kind: "settings", id: intent.actionId }, authorityRevision: 1, shown: shown(view, intent.worldId) };
    },
    async validate(card): Promise<ConversationActionValidation> {
      const change = changes.get(card.actionId);
      // Held in memory with the Studio's session: after a restart the card asks for a change nobody can name any more.
      if (!change) return { ok: false, reason: "stale", detail: "Arke Studio restarted since this card was made. Ask for a fresh card." };
      let view: SettingsChangeView;
      try { view = await settingsChangeView(deps, change); }
      catch (error) { return { ok: false, reason: "stale", detail: error instanceof Error ? error.message : "That setting cannot be changed now." }; }
      // The card showed a "now": if the setting has moved since, the person would be approving against a value that is gone.
      if (`${view.current} → ${view.proposed}` !== line(card)) return { ok: false, reason: "stale", detail: `${view.setting} has changed since this card was made. Ask for a fresh card.` };
      return { ok: true };
    },
    async execute(card) {
      const change = changes.get(card.actionId);
      if (!change) return { status: "failed", detail: "Arke Studio restarted since this card was made." };
      await deps.dispatch(change);
      // The handlers refuse without a word, so the value is read again: only a change that took is completed.
      const after = await settingsChangeView(deps, change).catch(() => null);
      if (!after || after.current !== after.proposed) return { status: "failed", detail: `Arke Studio did not change ${after?.setting ?? "that setting"}. Look at it in Settings.` };
      changes.delete(card.actionId);
      return { status: "completed", receipt: { kind: "settings", id: card.actionId, summary: `${after.setting}: ${after.proposed}. ${after.result}` } };
    },
    async deny(card) { changes.delete(card.actionId); },
  };
}
