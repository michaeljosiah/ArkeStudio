import { propSlugs, sheetDir, type ExtensionReply, type ExtensionStarter, type StarterCommand,
  type StarterPreview, type WorldBundle } from "@arke-studio/contracts";
import type { ProposalManager, StageInput } from "../gate/proposals.js";
import { buildSheetContent } from "../sheets/authoring.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";
import type { ExtensionRegistry } from "./registry.js";

// SPEC-068 R-12. Use the same IDs in the preview, links, proposal and accepted files.
// Never silently allocate a new slug when retrying an import.
function preview(world: WorldBundle, starter: ExtensionStarter): StarterPreview {
  const pending = new Set(world.proposals.flatMap(item => item.proposal.targets.map(target => target.path)));
  // Review labels come from the proposed sheet frontmatter, including renames.
  const pendingNames = new Set<string>();
  const sheetPath = /^(?:characters|locations|factions)\/(.+)\.md$/;
  for (const { review } of world.proposals) {
    for (const target of review?.targets ?? []) {
      if (sheetPath.test(target.path)) pendingNames.add(target.label.toLowerCase());
    }
  }
  const taken = new Set(propSlugs(world.props));
  for (const path of pending) {
    const match = sheetPath.exec(path);
    if (match) taken.add(match[1]!);
  }
  const conflicts = starter.sheets.flatMap(item => {
    const sheet = world.sheets.find(row => row.id === item.id || row.name.toLowerCase() === item.name.toLowerCase());
    if (sheet) {
      const current = [sheet.name, ...sheet.sections.map(section => section.heading + "\n" + section.body)].join("\n\n");
      return [{ id: item.id, current: current.slice(0, 16000) }];
    }
    if (pendingNames.has(item.name.toLowerCase())) return [{ id: item.id, current: "A pending proposal uses this sheet name. Review it first." }];
    return taken.has(item.id) ? [{ id: item.id, current: "This ID belongs to a prop or pending proposal." }] : [];
  });
  const stories = starter.proseStyle ? world.productions.filter(p => (p.meta.medium ?? p.meta.format) === "story")
    .map(p => ({ id: p.meta.id, title: p.meta.title, occupied: !!p.proseStyle || pending.has(stylePath(p.meta.id)) })) : [];
  const base = sha256(JSON.stringify({ world: world.meta.worldId, starter, conflicts, stories }));
  return { status: "starter", starter, base, conflicts, stories };
}

const stylePath = (id: string) => "productions/" + id + "/prose-style.json";
const changed = "The pack or destination changed. Preview the starter again.";

export async function starterProposal(store: WorldStore, gate: ProposalManager, registry: ExtensionRegistry,
  command: StarterCommand, stillOpen: () => boolean): Promise<ExtensionReply> {
  const starter = await registry.readStarter(command.id, command.revision);
  if (!starter || command.worldId !== store.worldId || !stillOpen()) return { status: "failed", reason: changed };
  const current = preview(store.getBundle(), starter);
  if (command.kind === "preview-starter") return current;
  if (command.base !== current.base) return { status: "failed", reason: changed };

  const targets: StageInput["targets"] = [];
  const chosen = new Set(command.sheets);
  for (const id of chosen) {
    const item = starter.sheets.find(row => row.id === id);
    if (!item || current.conflicts.some(row => row.id === id)) return { status: "failed", reason: changed };
    if (item.links.some(link => !chosen.has(link))) return { status: "failed", reason: "Select the linked sheets too." };
    const content = buildSheetContent({ id, name: item.name, type: item.kind, status: "sketch",
      sections: Object.fromEntries(item.sections.map(section => [section.heading, section.body])),
      links: item.links, date: store.now().slice(0, 10) });
    targets.push({ path: sheetDir(item.kind) + "/" + id + ".md", expectedBaseHash: null, content });
  }
  if (command.productionId) {
    if (!starter.proseStyle || !current.stories.some(story => story.id === command.productionId && !story.occupied)) {
      return { status: "failed", reason: changed };
    }
    targets.push({ path: stylePath(command.productionId), expectedBaseHash: null,
      content: JSON.stringify({ version: 1, ...starter.proseStyle }, null, 2) + "\n" });
  }
  if (!targets.length) return { status: "failed", reason: "Choose at least one item." };

  const revision = registry.snapshot().revision;
  const proposal = await gate.stage({ kind: "worldbuilding", source: "form",
    summary: "Starter from " + command.id + " · " + targets.length + " new " + (targets.length === 1 ? "file" : "files"),
    targets }, () => stillOpen() && registry.snapshot().revision === revision &&
      preview(store.getBundle(), starter).base === current.base ? null : changed);
  return { status: "staged", proposalId: proposal.id };
}
