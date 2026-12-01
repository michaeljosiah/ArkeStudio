import {
  AgentSetupInstallActionSchema, componentIsSettled,
  type ArkeSetupBody, type ConversationActionCard, type ConversationActionShownProjection, type RuntimeProbes,
} from "@arke-studio/contracts";
import { ConversationActionPreparationError, type ConversationActionAuthorityAdapter, type ConversationActionValidation } from "../arke-actions/lifecycle.js";
import type { SetupNeeds } from "../setup/catalogue.js";
import type { SetupInstallPlan } from "../setup/local-setup.js";

/**
 * The setup card (SPEC-067 R-30, R-31; design turn 290, frames 290d to 290f): a paired agent asks
 * the Studio to install a managed component, such as the ComfyUI runtime, and the person decides.
 *
 * Installing is not Arke's own to propose. Its assistant works inside an open world, and the
 * registry classes `setup-install` as outside that for it. So this is no World Chat model action:
 * only `prepare_action` from a paired client reaches it (agent-cards.ts), under its own kind, and
 * the install it runs is the one Settings runs, the setup service's `installClosure`. The command
 * an agent can send carries its consent by being this card: there is no other way from the agent
 * listener to an install (R-31).
 *
 * The card states facts and nothing else: what the closure adds, its download and peak on disk,
 * the free space on each volume, the hardware needed and what this PC has, and each component's
 * licence and source. All of it is measured here, by the setup service's own closure and its own
 * guard's arithmetic, so the card and the install cannot quote different figures.
 *
 * Three things keep it honest:
 * - A component with no licence on record is refused by name rather than carded: the card would
 *   be asking for consent to terms it cannot print.
 * - A card that cannot run says which fact stops it and cannot be approved. A fact is only ever
 *   a measured one: a machine whose graphics card could not be read is not refused for it.
 * - It is measured again when Approve is pressed, so a card drawn approvable can still be
 *   refused, on the card, for the same kind of reason.
 */

export const AGENT_SETUP_INSTALL_KIND = "agent-setup-install";

export interface AgentSetupDeps {
  /** The setup service's own plan for an install, measured now; null for an id it does not hold, or with no setup service. */
  plan(componentId: string): Promise<SetupInstallPlan | null>;
  /** The machine as the runtime probe measured it, or null before it has. */
  probes(): RuntimeProbes | null;
  /** Queue the closure and start the round, as Settings' Install does. It does not wait for the download. */
  install(componentId: string): Promise<void>;
}

/**
 * A refusal written for the agent, and through it the person: why no card was made. The
 * lifecycle's own kind of error, because it passes those words on and answers anything else an
 * authority throws with a generic line.
 */
export class SetupCardRefusal extends ConversationActionPreparationError {}

const gb = (mb: number): string => `${Math.round(mb / 1024)} GB`;

/** The closure's needs as one: the make any of it is built for, and the largest floors. */
function closureNeeds(plan: SetupInstallPlan): SetupNeeds {
  const needs: SetupNeeds = {};
  for (const one of plan.adds) {
    if (one.needs?.gpu) needs.gpu = one.needs.gpu;
    if (one.needs?.vramMb) needs.vramMb = Math.max(needs.vramMb ?? 0, one.needs.vramMb);
    if (one.needs?.memMb) needs.memMb = Math.max(needs.memMb ?? 0, one.needs.memMb);
  }
  return needs;
}

function needsLine(needs: SetupNeeds): string | null {
  const parts = [needs.gpu === "nvidia" ? "NVIDIA GPU" : null, needs.vramMb ? gb(needs.vramMb) : null, needs.memMb ? `${gb(needs.memMb)} RAM` : null].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** What this PC has, said only as far as it was measured. Null when nothing the card needs was. */
function machineLine(probes: RuntimeProbes | null, needs: SetupNeeds): string | null {
  if (!probes) return null;
  const measured = Array.isArray(probes.accelerators);
  const nvidia = measured && probes.accelerators!.includes("cuda");
  const parts = [
    needs.gpu === "nvidia" && measured ? (nvidia ? "NVIDIA GPU" : "no NVIDIA GPU") : null,
    nvidia && probes.vramMb !== null ? gb(probes.vramMb) : null,
    needs.memMb && probes.memMb !== null ? `${gb(probes.memMb)} RAM` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The one fact that stops the install, or nothing. Disk first: it is the one a person can fix. */
function blockedBy(plan: SetupInstallPlan, probes: RuntimeProbes | null, needs: SetupNeeds): ArkeSetupBody["blocked"] {
  const short = plan.volumes.find(volume => volume.shortMb > 0);
  if (short) return { fact: "disk", reason: `Not enough space on ${volumeName(short.root)}` };
  if (!probes) return undefined;
  if (needs.gpu === "nvidia" && Array.isArray(probes.accelerators) && !probes.accelerators.includes("cuda")) return { fact: "hardware", reason: "This PC has no NVIDIA GPU" };
  if (needs.vramMb && probes.vramMb !== null && Array.isArray(probes.accelerators) && probes.vramMb < needs.vramMb) return { fact: "hardware", reason: "Not enough GPU memory" };
  if (needs.memMb && probes.memMb !== null && probes.memMb < needs.memMb) return { fact: "hardware", reason: "Not enough memory" };
  return undefined;
}

/** `D:\` is `D:` on a card; a host with no drive letters keeps its root. */
const volumeName = (root: string): string => root.replace(/[\\/]+$/, "") || root;

/** Why an install has no card to make, or null. */
function refusal(plan: SetupInstallPlan | null): string | null {
  if (!plan) return "No component by that id. get_studio_status lists the components and their ids.";
  if (componentIsSettled(plan.state)) return `${plan.name} is already installed.`;
  /*
   * A paused download anywhere in the closure, the asked component's or one it needs (Codex on PR
   * 3434). The install leaves a paused component exactly as it is, so the rest would wait on it
   * for ever behind a card that said the install had started. Resuming is the person's, in Settings.
   */
  const paused = plan.state === "paused" ? plan : plan.adds.find(one => one.state === "paused");
  if (paused) return `${paused.name} is paused. Resume it in Arke Studio's Settings, then ask again.`;
  if (["queued", "downloading", "installing"].includes(plan.state)) return `${plan.name} is already being installed.`;
  /*
   * Files with no folder mapped to land in (Codex on PR 3434): an engine reached by address with no
   * models folder set. The install blocks on exactly this and downloads nothing, and the plan has
   * no volume to measure for it, so a card would be approvable with no disk check and then report
   * an install that never begins.
   */
  const unmapped = plan.adds.find(one => one.unmapped);
  if (unmapped) return `${unmapped.name} has no models folder to land in. Set one for the engine in Arke Studio's Settings, then ask again.`;
  if (plan.adds.length === 0) return `${plan.name} has nothing left to install.`;
  const unlicensed = plan.adds.find(one => !one.licence);
  if (unlicensed) return `Arke Studio has no licence on record for ${unlicensed.name}, so a card cannot ask for it. It is installed in Arke Studio's Settings.`;
  return null;
}

/** The card as it stands now: its title, its rows and whether a fact stops it. */
export function setupCardShown(plan: SetupInstallPlan, probes: RuntimeProbes | null, worldId: string): ConversationActionShownProjection {
  const needs = closureNeeds(plan), blocked = blockedBy(plan, probes, needs);
  const body: ArkeSetupBody = {
    family: "setup", componentId: plan.componentId,
    adds: plan.adds.map(one => ({ name: one.name, ...(one.version ? { version: `v${one.version}` } : {}), downloadMb: one.downloadMb, licence: one.licence!.name, source: one.licence!.source })),
    downloadMb: plan.downloadMb, diskMb: plan.installedMb,
    free: plan.volumes.filter(volume => volume.freeMb !== null).map(volume => ({ volume: volumeName(volume.root), freeMb: volume.freeMb!, shortMb: volume.shortMb })),
    needs: needsLine(needs), machine: machineLine(probes, needs),
    ...(blocked ? { blocked } : {}),
  };
  return {
    title: `Install ${plan.name}`,
    // The rows are what the card does, and the screen draws no sentence over them (rule 8). This
    // one is for a surface that has only a sentence to give, and for the record.
    consequence: `Downloads and installs ${plan.adds.map(one => one.name).join(" and ")} on this PC.`,
    affectedTargets: [{ kind: "world", id: worldId }],
    ripples: [], permissionReason: "external-network-action", body,
  };
}

export function agentSetupInstallAdapter(deps: AgentSetupDeps): ConversationActionAuthorityAdapter {
  const componentOf = (card: ConversationActionCard): string => card.shown.body.family === "setup" ? card.shown.body.componentId : "";
  return {
    actionKind: AGENT_SETUP_INSTALL_KIND,
    async prepare({ intent, payload }) {
      const action = AgentSetupInstallActionSchema.parse(payload);
      const plan = await deps.plan(action.componentId);
      const why = refusal(plan);
      if (why || !plan) throw new SetupCardRefusal(why ?? "That component cannot be installed.");
      const shown = setupCardShown(plan, deps.probes(), intent.worldId);
      const blocked = shown.body.family === "setup" ? shown.body.blocked : undefined;
      return { authority: { kind: "setup", id: intent.actionId }, authorityRevision: 1, shown,
        ...(blocked ? { approvalBlockedReason: blocked.reason } : {}) };
    },
    async validate(card): Promise<ConversationActionValidation> {
      const plan = await deps.plan(componentOf(card));
      const why = refusal(plan);
      // Installed, or on its way, since the card was made: the card asks for nothing any more.
      if (why || !plan) return { ok: false, reason: "stale", detail: why ?? "That component cannot be installed." };
      /*
       * The card is consent to what it lists (Codex on PR 3434). A runtime removed in Settings
       * while its weights' card waits puts the runtime back in the closure: approving would then
       * download something the card never named, at a size and under a licence it never showed.
       * A closure that has shrunk asks for less than was approved, and stands.
       */
      const listed = new Set(card.shown.body.family === "setup" ? card.shown.body.adds.map(one => one.name) : []);
      const added = plan.adds.find(one => !listed.has(one.name));
      if (added) return { ok: false, reason: "stale", detail: `This install would now also add ${added.name}. Ask for a fresh card.` };
      const blocked = blockedBy(plan, deps.probes(), closureNeeds(plan));
      return blocked ? { ok: false, reason: "blocked", detail: `${blocked.reason}.` } : { ok: true };
    },
    async execute(card) {
      const componentId = componentOf(card);
      await deps.install(componentId);
      const name = card.shown.title.replace(/^Install /, "");
      return { status: "completed", receipt: { kind: "setup", id: card.actionId, summary: `Install started: ${name}. Its progress is in Settings and in get_studio_status.` } };
    },
    refusal: error => error instanceof SetupCardRefusal ? error.message : null,
  };
}
