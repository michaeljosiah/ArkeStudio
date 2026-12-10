/**
 * Interactive video (epic #401; brief rev 1): the routing record through the gate machinery,
 * durable traversal evidence, named findings, canon promotion with route provenance, and the
 * self-hostable export package with deterministic validation.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { lstat, mkdir, open as openFile, readFile, readdir, realpath, rm } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  ConversationActionSemanticIdSchema,
  deriveCut,
  hasOwnFrame,
  playbackWindow,
  playerBeats,
  productionShape,
  productionExportFingerprint,
  publicationBlockers,
  storyReplay,
  storyIdentity,
  carryTraversalEvidence,
  routingFindings,
  RoutingSchema,
  sceneBeats,
  TraversalEvidenceSchema,
  ulid,
  INTERACTIVE_PLAYER_SOURCE,
  type ArtifactSidecar,
  type DomainEvent,
  type PlayerBeat,
  type ProductionBundle,
  type Routing,
  type RoutingCommand,
  type RoutingFinding,
  type TraversalEvidence,
  orderedShots,
} from "@arke-studio/contracts";
import { containedArtifactFile } from "../artifacts/contained.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { JsonFile, sha256 } from "../world/text-files.js";
import type { ProposalManager } from "../gate/proposals.js";
import type { CommitInput } from "../world/commit.js";
import type { WorldStatePrecondition, WorldStore } from "../world/store.js";
import { hashFile, PackageWriter, withExportOwnership } from "./package-writer.js";

/**
 * Save the strict routing record. Story rules opt into SPEC-063 schemaVersion 2; the same
 * schema is used by the gate lane for proposals and by the scanner on reopen.
 */
export async function saveRouting(
  store: WorldStore,
  productionId: string,
  proposed: unknown,
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<Routing> {
  const routing = RoutingSchema.parse(proposed);
  const raw = await readRoutingRaw(store, productionId);
  await store.commit(routingCommit(productionId, routing, raw, options), undefined, options.precondition);
  return routing;
}

function routingPath(productionId: string): string {
  return `productions/${productionId}/routing.json`;
}

async function readRoutingRaw(store: WorldStore, productionId: string): Promise<string | null> {
  try {
    return await readFile(toExtendedLength(join(store.dir, fromPortable(routingPath(productionId)))), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** The routing file as a commit against `raw`, the file it was computed from — so a move since is stale. */
function routingCommit(
  productionId: string,
  routing: Routing,
  raw: string | null,
  options: { source?: string; requestId?: string },
): CommitInput {
  const path = routingPath(productionId);
  let content: string;
  if (raw !== null) {
    const doc = JsonFile.parse(raw);
    doc.set(routing);
    content = doc.serialize();
  } else {
    content = JSON.stringify(routing, null, 2) + "\n";
  }
  return {
    kind: "routing-save",
    source: options.source ?? "form",
    files: [
      raw !== null
        ? { path, action: "replace", content, baseHash: sha256(raw) }
        : { path, action: "create", content, baseHash: null },
    ],
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
  };
}

/** Scenes a route reaches: the start and everything its choices lead to. */
function reachable(routing: Routing): Set<string> {
  const seen = new Set([routing.start]);
  const queue = [routing.start];
  while (queue.length > 0) {
    const at = queue.shift()!;
    for (const choice of routing.choices) {
      if (choice.from === at && !seen.has(choice.to)) {
        seen.add(choice.to);
        queue.push(choice.to);
      }
    }
  }
  return seen;
}

/**
 * An excluded scene is off every route (brief §2: exclusion is what makes "unreachable" an
 * author's decision). A scene a route reaches could be excluded, and a choice routed into an
 * excluded one; the findings did not object, so the export was offered, and then refused after
 * copying media, because the excluded scene ships none. The commands refuse the shape instead.
 */
function refuseExcludedOnRoute(next: Routing): void {
  const excluded = new Set(next.excluded.map((entry) => entry.sceneId));
  for (const id of reachable(next)) {
    if (excluded.has(id)) {
      throw new Error(`${id} is excluded but a route reaches it — remove or retarget the choices into it first.`);
    }
  }
}

/** Apply one closed routing command; the full record remains the existing routing authority. */
export function applyRoutingCommand(current: Routing | null, command: RoutingCommand): Routing {
  if (current === null) {
    if (command.operation !== "set-start") throw new Error("Set the start scene before editing routing.");
    return RoutingSchema.parse({ version: 1, start: command.sceneId, choices: [], endings: [], excluded: [], groups: [] });
  }
  if ("baseVersion" in command && command.baseVersion !== undefined && current.version !== command.baseVersion) throw new Error("Story rules changed while this dialog was open. Review the current rules before saving.");
  let next: Routing;
  switch (command.operation) {
    case "set-facts":
      next = { ...current, schemaVersion: 2, facts: command.facts };
      break;
    case "set-presentation":
      next = { ...current, schemaVersion: 2, presentation: [...(current.presentation ?? []).filter(p => p.sceneId !== command.presentation.sceneId), command.presentation] };
      break;
    case "set-ending-variants":
      next = { ...current, schemaVersion: 2, endings: [...current.endings.filter(e => e.sceneId !== command.sceneId), { sceneId: command.sceneId, title: command.title, variants: command.variants }] };
      break;
    case "set-start":
      next = { ...current, start: command.sceneId };
      break;
    case "add-choice":
      if (current.choices.some((choice) => choice.id === command.choice.id)) {
        throw new Error(`Choice ${command.choice.id} already exists.`);
      }
      next = { ...current, choices: [...current.choices, command.choice] };
      break;
    case "edit-choice": {
      const index = current.choices.findIndex((choice) => choice.id === command.choiceId);
      if (index < 0) throw new Error(`Choice ${command.choiceId} does not exist.`);
      next = {
        ...current,
        choices: current.choices.map((choice, at) => at === index ? { ...choice, ...command.changes, when: command.changes.when === null ? undefined : command.changes.when ?? choice.when, unavailable:command.changes.unavailable === null ? undefined : command.changes.unavailable ?? choice.unavailable } : choice),
      };
      break;
    }
    case "remove-choice":
      if (!current.choices.some((choice) => choice.id === command.choiceId)) {
        throw new Error(`Choice ${command.choiceId} does not exist.`);
      }
      next = { ...current, choices: current.choices.filter((choice) => choice.id !== command.choiceId) };
      break;
    case "set-ending":
      next = {
        ...current,
        endings: [
          ...current.endings.filter((ending) => ending.sceneId !== command.sceneId),
          { ...current.endings.find(ending => ending.sceneId === command.sceneId), sceneId: command.sceneId, title: command.title },
        ],
      };
      break;
    case "clear-ending":
      if (!current.endings.some((ending) => ending.sceneId === command.sceneId)) {
        throw new Error(`${command.sceneId} is not designated as an ending.`);
      }
      next = { ...current, endings: current.endings.filter((ending) => ending.sceneId !== command.sceneId) };
      break;
    case "exclude-scene":
      next = {
        ...current,
        excluded: [
          ...current.excluded.filter((entry) => entry.sceneId !== command.sceneId),
          { sceneId: command.sceneId, reason: command.reason },
        ],
      };
      break;
    case "include-scene":
      if (!current.excluded.some((entry) => entry.sceneId === command.sceneId)) {
        throw new Error(`${command.sceneId} is not excluded.`);
      }
      next = { ...current, excluded: current.excluded.filter((entry) => entry.sceneId !== command.sceneId) };
      break;
    case "add-group":
      if (current.groups.some((group) => group.id === command.group.id)) {
        throw new Error(`Group ${command.group.id} already exists.`);
      }
      next = { ...current, groups: [...current.groups, command.group] };
      break;
    case "edit-group": {
      const index = current.groups.findIndex((group) => group.id === command.groupId);
      if (index < 0) throw new Error(`Group ${command.groupId} does not exist.`);
      next = {
        ...current,
        groups: current.groups.map((group, at) => at === index ? { ...group, ...command.changes } : group),
      };
      break;
    }
    case "remove-group":
      if (!current.groups.some((group) => group.id === command.groupId)) {
        throw new Error(`Group ${command.groupId} does not exist.`);
      }
      next = { ...current, groups: current.groups.filter((group) => group.id !== command.groupId) };
      break;
  }
  // Only the commands that can put an excluded scene on a route are held to it, so a routing file
  // written before this rule can still be edited everywhere else, and repaired.
  if (
    command.operation === "set-start" ||
    command.operation === "add-choice" ||
    command.operation === "edit-choice" ||
    command.operation === "exclude-scene"
  ) {
    refuseExcludedOnRoute(next);
  }
  if (next.choices.some(c => c.when !== undefined || c.effects?.length || c.unavailable !== undefined)) next = { ...next, schemaVersion: 2 };
  if (next.schemaVersion !== 2) next = { ...next, choices: next.choices.map(({ when: _when, effects: _effects, unavailable:_unavailable, ...choice }) => choice) };
  return RoutingSchema.parse({ ...next, version: current.version + 1 });
}

/**
 * The scenes a command puts into the routing. Only these are checked against the production: a
 * removal names what is already there, and must stay possible when that scene has since gone —
 * it is how the invalid-destination finding is repaired.
 */
function scenesNamedBy(command: RoutingCommand): string[] {
  switch (command.operation) {
    case "set-start":
    case "set-ending":
    case "set-ending-variants":
    case "exclude-scene":
      return [command.sceneId];
    case "add-choice":
      return [command.choice.from, command.choice.to];
    case "edit-choice":
      return [command.changes.from, command.changes.to].filter((id): id is string => id !== undefined);
    case "add-group":
      return command.group.scenes;
    case "edit-group":
      return command.changes.scenes ?? [];
    case "set-presentation": return [command.presentation.sceneId];
    default:
      return [];
  }
}

/**
 * Apply one closed routing command to the routing on disk (design turn 157). The branch map used
 * to send the whole file it had composed from the copy it last saw, so two quick edits raced: both
 * read one version, and the second was refused as stale or wrote over the first. Here the read,
 * the command and the write are one store operation, serialised with every other writer in the
 * world — another map edit, an accepted production-routing action, a whole-file save — so a
 * command always applies to the file as the last of them left it, and none is written over.
 */
export function applyRoutingCommandOnDisk(
  store: WorldStore,
  productionId: string,
  command: RoutingCommand,
  options: { source?: string; precondition?: WorldStatePrecondition } = {},
): Promise<Routing> {
  return store.gateOp(async () => {
    const raw = await readRoutingRaw(store, productionId);
    const current = raw === null ? null : RoutingSchema.parse(JSON.parse(raw));
    // The map sends what it last saw; a scene deleted since then must not be written into the
    // routing, where it would stand as a route to nothing. Checked against the production as it
    // is now, inside the operation.
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
    if (!production) throw new Error("That production is no longer in this world.");
    const known = new Set(production.scenes.map((scene) => scene.id));
    const missing = scenesNamedBy(command).find((sceneId) => !known.has(sceneId));
    if (missing !== undefined) throw new Error(`Scene ${missing} is no longer in this production.`);
    if (command.operation === "set-presentation") {
      const scene = production.scenes.find(s => s.id === command.presentation.sceneId)!;
      const blocks = new Set((scene.script?.blocks ?? []).map(b => b.id));
      const shots = new Set(orderedShots(scene).map(s => s.id));
      if (command.presentation.blocks.some(b => !blocks.has(b.blockId)) || command.presentation.shots.some(s => !shots.has(s.shotId))) throw new Error("A presentation rule refers to a missing dialogue block or shot");
    }
    // The map derives a new choice's id from its label against the routing it last saw; two quick
    // adds with one label derive the same id, and the second would be refused as a duplicate. The
    // id is the map's own coinage, so it is made unique here, against the file it applies to.
    let applied = command;
    if (command.operation === "add-choice" && current !== null) {
      const taken = new Set(current.choices.map((choice) => choice.id));
      let id = command.choice.id;
      for (let n = 2; taken.has(id); n++) id = `${command.choice.id}-${n}`;
      applied = { ...command, choice: { ...command.choice, id } };
    }
    const routing = applyRoutingCommand(current, applied);
    await store.commitUnserialised(routingCommit(productionId, routing, raw, options));
    return routing;
  }, options.precondition);
}

const EVIDENCE_FILE = "routing-evidence.jsonl";
const StoredTraversalEvidenceSchema = TraversalEvidenceSchema.extend({
  requestId: ConversationActionSemanticIdSchema.optional(),
}).strict();

/** One preview traversal, appended durably (brief §4). */
export async function appendTraversal(
  store: WorldStore,
  productionId: string,
  line: TraversalEvidence,
  options: { requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const parsed = TraversalEvidenceSchema.parse(line);
  await store.gateOp(async () => {
    const routing = store.getBundle().productions.find(p => p.meta.id === productionId)?.routing;
    if (routing?.schemaVersion === 2) {
      if (!parsed.story || parsed.story.identity !== storyIdentity(routing)) throw new Error("Story traversal is stale or missing its route witness");
      const before = storyReplay(routing, parsed.story.prefix);
      const after = storyReplay(routing, [...parsed.story.prefix, parsed.choiceId]);
      const expectedRoute = [routing.start, ...parsed.story.prefix.map(id => routing.choices.find(c => c.id === id)!.to)];
      if (JSON.stringify(parsed.route) !== JSON.stringify(expectedRoute)) throw new Error("Story traversal scene route does not match its choice prefix");
      if (before.sceneId !== parsed.from || after.sceneId !== parsed.to || parsed.story.before !== storyIdentity(before.state) || parsed.story.after !== storyIdentity(after.state)) throw new Error("Story traversal does not replay");
    }
    if (options.requestId !== undefined) {
      const existing = await readStoredTraversal(store, productionId);
      if (existing.some((entry) => entry.requestId === options.requestId)) return;
    }
    const dir = join(store.dir, "productions", productionId);
    await mkdir(toExtendedLength(dir), { recursive: true });
    const handle = await openFile(toExtendedLength(join(dir, EVIDENCE_FILE)), "a");
    try {
      await handle.writeFile(JSON.stringify({ ...parsed, ...(options.requestId ? { requestId: options.requestId } : {}) }) + "\n", "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
  }, options.precondition);
}

async function readStoredTraversal(store: Pick<WorldStore,"dir">, productionId: string) {
  try {
    const raw = await readFile(
      toExtendedLength(join(store.dir, "productions", productionId, EVIDENCE_FILE)),
      "utf8",
    );
    return raw
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .flatMap((line) => {
        try {
          return [StoredTraversalEvidenceSchema.parse(JSON.parse(line))];
        } catch {
          return []; // a malformed line never blocks the findings that read the rest
        }
      });
  } catch {
    return [];
  }
}

export async function readTraversal(store: WorldStore, productionId: string): Promise<TraversalEvidence[]> {
  return readTraversalFromDirectory(store.dir,productionId,store.getBundle().productions.find(production => production.meta.id === productionId)?.routing ?? undefined);
}

export async function readTraversalFromDirectory(dir: string, productionId: string, routing?: Routing): Promise<TraversalEvidence[]> {
  if (!routing || routing.schemaVersion === 2) {
    const entries = (await readStoredTraversal({dir}, productionId)).map(({ requestId: _requestId, ...entry }) => entry);
    if (!routing) return entries;
    const identity = storyIdentity(routing), revisions = new Map<number, Routing | null>();
    for (const entry of entries) {
      if (!entry.story || entry.story.identity === identity || revisions.has(entry.routingVersion)) continue;
      try {
        const raw = await readFile(toExtendedLength(join(dir, ".history", "productions", productionId, "routing", `v${entry.routingVersion}.json`)), "utf8");
        revisions.set(entry.routingVersion, RoutingSchema.parse(JSON.parse(raw)));
      } catch { revisions.set(entry.routingVersion, null); }
    }
    return entries.map(entry => {
      const previous = revisions.get(entry.routingVersion);
      return previous ? carryTraversalEvidence(entry, previous, routing) ?? entry : entry;
    });
  }
  if (!routing.choices.length) return [];
  const byChoice = new Map(routing.choices.map(choice => [choice.id, choice])), found = new Map<string, TraversalEvidence>();
  const input = createReadStream(toExtendedLength(join(dir, "productions", productionId, EVIDENCE_FILE)), { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  let failed = false;
  input.on("error", () => { failed = true; lines.close(); });
  try {
    for await (const raw of lines) {
      if (!raw.trim()) continue;
      try {
        const { requestId: _requestId, ...entry } = StoredTraversalEvidenceSchema.parse(JSON.parse(raw));
        const choice = byChoice.get(entry.choiceId);
        if (choice && !found.has(choice.id) && choice.from === entry.from && choice.to === entry.to) {
          // Findings need only current edge identity. The full walked route remains in the journal.
          found.set(choice.id, { ...entry, route: [] });
          if (found.size === byChoice.size) break;
        }
      } catch { /* malformed rows never block the remaining evidence */ }
    }
  } catch {
    failed = true;
  } finally {
    lines.close(); input.destroy();
  }
  return failed ? [] : [...found.values()];
}

export async function hasTraversalRequest(
  store: WorldStore,
  productionId: string,
  requestId: string,
): Promise<boolean> {
  return (await readStoredTraversal(store, productionId)).some((entry) => entry.requestId === requestId);
}

/** The brief §4 findings for one production, from disk truth. */
export async function interactiveFindings(
  store: WorldStore,
  production: ProductionBundle,
): Promise<RoutingFinding[]> {
  if (production.routing === null) return [];
  const evidence = await readTraversal(store, production.meta.id);
  return routingFindings(production.routing, production.scenes, evidence);
}

/**
 * Promote a branch outcome to world canon — explicitly, through the gate, with the route named
 * (brief §7). The proposal's summary and body carry the source production, the outcome scene,
 * and the route that reaches it, so the canon entry's provenance names the branch it came from
 * and the gate's ripple view shows what the promotion touches before anyone accepts it.
 */
export async function proposeBranchCanon(
  store: WorldStore,
  gate: ProposalManager,
  input: { productionId: string; sceneId: string; route: readonly string[]; title: string; body: string },
  options: {
    source?: string;
    conversationId?: string;
    precondition?: WorldStatePrecondition;
  } = {},
): Promise<{ proposalId: string; canonId: string }> {
  const source = options.source ?? `branch-promotion:${input.productionId}/${input.sceneId}`;
  const [canonId] = await store.allocateCanonIds(
    1,
    options.source ?? `branch-promotion:${input.productionId}`,
    options.precondition,
  );
  // YAML-safe: a raw user title carrying a newline or a colon broke — or injected — frontmatter
  // fields in the staged canon file. Quoted and escaped, with line breaks flattened.
  const safeTitle = JSON.stringify(input.title.replace(/[\r\n]+/g, " ").trim());
  const content = [
    "---",
    `id: ${canonId}`,
    "type: lore",
    `title: ${safeTitle}`,
    "status: open",
    "links: []",
    "---",
    "",
    input.body.trim(),
    "",
    `Promoted from ${input.productionId}'s branch outcome at ${input.sceneId}, reached by the route ${[
      ...input.route,
    ].join(" → ")}.`,
    "",
  ].join("\n");
  const proposal = await gate.stage({
    kind: "new-canon",
    summary: `Branch outcome becomes canon: ${input.title} (${input.productionId} · ${input.sceneId})`,
    source,
    ...(options.conversationId
      ? {
          origin: {
            surface: "world-chat" as const,
            gesture: "conversation-action",
            conversationId: options.conversationId,
          },
          decision: {
            mode: "attended" as const,
            owner: { kind: "world-chat" as const, conversationId: options.conversationId },
          },
        }
      : {}),
    targets: [{ path: `canon/${canonId}.md`, content }],
    preReservedCanonIds: [canonId!],
  }, options.precondition);
  return { proposalId: proposal.id, canonId: canonId! };
}

// ---------------------------------------------------------------------------
// The export package (brief §6): self-contained, offline, deterministic
// ---------------------------------------------------------------------------

export type InteractiveExportResult =
  | { ok: true; id: string; dir: string; file: string }
  | { ok: false; blockers: string[] };

/** How a manifest names a file's bytes: the first sixteen hex digits of its SHA-256. */
const packageHash = (sha256: string) => `sha256:${sha256.slice(0, 16)}`;

/**
 * The package's page (design turn 156): the same player the branch map's preview mounts, inlined
 * as its own text, with the manifest embedded so file:// playback works offline. The page adds
 * only what the package knows — the manifest, the key the viewer's place is kept under on this
 * device, and the titles to show — and calls the player once.
 */
function playerHtml(
  manifest: InteractiveExportManifest,
  presentation: { worldId: string; title: string; eyebrow: string; titles: Record<string, string> },
): string {
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  const player = INTERACTIVE_PLAYER_SOURCE.replace(/^export function /gm, "function ").replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${presentation.title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)}</title>
<style>html,body{margin:0;height:100%;background:#0a0a0a}#app{position:fixed;inset:0}</style>
</head><body>
<div id="app"></div>
<script>
${player}
// Playback state only (brief §1/§5), kept with the viewer and keyed by world, production and
// routing version: a package from a re-cut graph never resumes into a scene it does not have, and
// two worlds' productions with one slug, served from one origin, never share a viewer's place.
// A beat package keys apart from a clip one: its place is a beat's index, not seconds, and an
// interactive movie made a visual novel on the same routing would open on beat 12 for 12s in.
const manifest = ${json(manifest)};
const titles = ${json(presentation.titles)};
const KEY = "arke-iv-" + ${json(presentation.worldId)} + "-" + manifest.provenance.productionId + "-v" + manifest.provenance.routingVersion + (manifest.beats ? "-beats" : "") + (manifest.routing.schemaVersion === 2 ? "-" + manifest.provenance.exportId : "");
mountInteractivePlayer(document.getElementById("app"), {
  title: ${json(presentation.title)},
  eyebrow: ${json(presentation.eyebrow)},
  start: manifest.routing.start,
  scenes: Object.fromEntries(manifest.media.map((m) => [m.sceneId, {
    title: titles[m.sceneId] || m.sceneId,
    clips: m.windows && m.windows.length > 0 ? m.windows.map((w) => ({ src: m.file, from: w.from, to: w.to })) : [m.file],
  }]).concat((manifest.beats || []).map((s) => [s.sceneId, { title: titles[s.sceneId] || s.sceneId, beats: s.beats }]))),
  story: manifest.routing.schemaVersion === 2 ? manifest.routing : undefined,
  choices: manifest.routing.choices,
  endings: manifest.routing.endings,
  storageKey: KEY,
});
</script></body></html>
`;
}

/** A part of a clip, in seconds of its file; no `to`, it plays to the file's end. */
export type PlaybackWindow = { from: number; to?: number };

/** A visual novel's beat as the package carries it: its picture and voice are files in `files`. */
type ManifestBeat = PlayerBeat;

interface InteractiveExportManifest {
  readonly routing: Routing;
  /** `windows`: the parts of `file` the scene plays, in order; absent, the whole file plays. */
  readonly media: ReadonlyArray<{ sceneId: string; file: string; hash: string; windows?: PlaybackWindow[] }>;
  /**
   * A visual novel's scenes (turn 174), read as beats instead of played; their pictures and voices
   * are listed once in `files` with their hashes, since beats share pictures.
   */
  readonly beats?: ReadonlyArray<{ sceneId: string; beats: ReadonlyArray<ManifestBeat> }>;
  readonly files?: ReadonlyArray<{ file: string; hash: string }>;
  readonly provenance: {
    readonly productionId: string;
    readonly routingVersion: number;
    readonly exportedAt: string;
    readonly exportId: string;
  };
}

function parseInteractiveManifest(value: unknown): InteractiveExportManifest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const routing = RoutingSchema.safeParse(record["routing"]);
  const provenance = record["provenance"];
  const media = record["media"];
  if (
    !routing.success ||
    typeof provenance !== "object" || provenance === null || Array.isArray(provenance) ||
    !Array.isArray(media)
  ) return null;
  const provenanceRecord = provenance as Record<string, unknown>;
  if (
    typeof provenanceRecord["productionId"] !== "string" ||
    typeof provenanceRecord["routingVersion"] !== "number" ||
    typeof provenanceRecord["exportedAt"] !== "string" ||
    typeof provenanceRecord["exportId"] !== "string"
  ) return null;
  const parsedMedia = media.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
    const mediaRecord = entry as Record<string, unknown>;
    const windows = mediaRecord["windows"];
    const windowsOk =
      windows === undefined ||
      (Array.isArray(windows) &&
        windows.every((w: unknown) => {
          if (typeof w !== "object" || w === null || Array.isArray(w)) return false;
          const { from, to } = w as Record<string, unknown>;
          return typeof from === "number" && from >= 0 && (to === undefined || (typeof to === "number" && to > from));
        }));
    return typeof mediaRecord["sceneId"] === "string" &&
      typeof mediaRecord["file"] === "string" &&
      /^media\/[^/\\]+$/.test(mediaRecord["file"]) &&
      typeof mediaRecord["hash"] === "string" &&
      /^sha256:[0-9a-f]{16}$/.test(mediaRecord["hash"]) &&
      windowsOk
      ? [{
          sceneId: mediaRecord["sceneId"],
          file: mediaRecord["file"],
          hash: mediaRecord["hash"],
          ...(windows !== undefined ? { windows: windows as PlaybackWindow[] } : {}),
        }]
      : [];
  });
  if (parsedMedia.length !== media.length) return null;
  const packaged = (file: unknown) => typeof file === "string" && /^media\/[^/\\]+$/.test(file);
  const filesValue = record["files"];
  if (filesValue !== undefined && !(Array.isArray(filesValue) && filesValue.every((entry: unknown) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
    const { file, hash } = entry as Record<string, unknown>;
    return packaged(file) && typeof hash === "string" && /^sha256:[0-9a-f]{16}$/.test(hash);
  }))) return null;
  const files = filesValue as Array<{ file: string; hash: string }> | undefined;
  const listed = new Set((files ?? []).map((entry) => entry.file));
  const beatsValue = record["beats"];
  if (beatsValue !== undefined && !(Array.isArray(beatsValue) && beatsValue.every((entry: unknown) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
    const { sceneId, beats } = entry as Record<string, unknown>;
    return typeof sceneId === "string" && Array.isArray(beats) && beats.length > 0 && beats.every((beat: unknown) => {
      if (typeof beat !== "object" || beat === null || Array.isArray(beat)) return false;
      const b = beat as Record<string, unknown>;
      // A beat names only files the package lists, so every one of them is re-hashed below.
      return (b["picture"] === undefined || (packaged(b["picture"]) && listed.has(b["picture"] as string))) &&
        (b["audio"] === undefined || (packaged(b["audio"]) && listed.has(b["audio"] as string))) &&
        (routing.data.schemaVersion !== 2 || (typeof b["shotId"] === "string" && /^sh_[a-z0-9-]+$/.test(b["shotId"]) && typeof b["pictureShotId"] === "string" && /^sh_[a-z0-9-]+$/.test(b["pictureShotId"]))) &&
        (b["blockId"] === undefined || (typeof b["blockId"] === "string" && /^blk_[a-z0-9-]+$/.test(b["blockId"]))) &&
        (b["text"] === undefined || typeof b["text"] === "string") &&
        (b["speaker"] === undefined || typeof b["speaker"] === "string") &&
        ["voice", "tap", "hold"].includes(b["advance"] as string) &&
        typeof b["holdSec"] === "number" && b["holdSec"] > 0 &&
        ["push", "drift", "none"].includes(b["motion"] as string) &&
        (b["keep"] === undefined || b["keep"] === true) &&
        (b["dialogue"] === undefined || b["dialogue"] === true);
    });
  }))) return null;
  const beats = beatsValue as Array<{ sceneId: string; beats: ManifestBeat[] }> | undefined;
  return {
    routing: routing.data,
    media: parsedMedia,
    ...(beats !== undefined ? { beats } : {}),
    ...(files !== undefined ? { files } : {}),
    provenance: {
      productionId: provenanceRecord["productionId"],
      routingVersion: provenanceRecord["routingVersion"],
      exportedAt: provenanceRecord["exportedAt"],
      exportId: provenanceRecord["exportId"],
    },
  };
}

async function interactiveExportProblems(
  outDir: string,
  expected: { productionId: string; exportId: string },
  /** A file's bytes as the manifest names them; by default read again, streamed. */
  hashOf: (file: string) => Promise<string> = async (file) => packageHash((await hashFile(join(outDir, file))).sha256),
): Promise<string[]> {
  let written: InteractiveExportManifest | null = null;
  try {
    written = parseInteractiveManifest(JSON.parse(
      await readFile(toExtendedLength(join(outDir, "manifest.json")), "utf8"),
    ));
  } catch {
    // Reported below with the same path-free language as other package validation failures.
  }
  if (written === null) return ["manifest.json is missing or invalid"];

  const problems: string[] = [];
  if (
    written.provenance.productionId !== expected.productionId ||
    written.provenance.exportId !== expected.exportId ||
    written.provenance.routingVersion !== written.routing.version
  ) problems.push("manifest.json names another export");
  for (const entry of [...written.media, ...(written.files ?? [])]) {
    try {
      if (await hashOf(entry.file) !== entry.hash) problems.push(`${entry.file} does not match its manifest hash`);
    } catch {
      problems.push(`${entry.file} is missing from the package`);
    }
  }
  // A scene ships as footage or as beats; either is something to play.
  const shippedIds = new Set([...written.media.map((entry) => entry.sceneId), ...(written.beats ?? []).map((entry) => entry.sceneId)]);
  if (!shippedIds.has(written.routing.start)) {
    problems.push(`the start scene ${written.routing.start} shipped no media`);
  }
  for (const choice of written.routing.choices) {
    if (!shippedIds.has(choice.to)) problems.push(`choice ${choice.id} points at ${choice.to}, which shipped no media`);
  }
  const files = await readdir(toExtendedLength(outDir)).catch((): string[] => []);
  if (!files.includes("player.html")) problems.push("player.html is missing from the package");
  return problems;
}

/** Recovery uses the export's own validation boundary, never mere presence of a partial folder. */
export async function interactiveExportCompleted(
  store: WorldStore,
  productionId: string,
  exportId: string,
): Promise<boolean> {
  if (!/^iv_[0-9A-HJKMNP-TV-Z]{26}$/.test(exportId)) return false;
  const outDir = join(store.dir, "exports", `interactive-${productionId}-${exportId}`);
  return (await interactiveExportProblems(outDir, { productionId, exportId })).length === 0;
}

/** Native and approved chat exports publish the same captured source snapshot to readiness. */
export const exportInteractiveWithProgress = withExportOwnership(async (
  store: WorldStore,
  production: ProductionBundle,
  clock: () => string,
  options: NonNullable<Parameters<typeof makeInteractive>[3]> & {
    onProgress?: (event: Extract<DomainEvent, { type: "export.progress" }>) => void | Promise<void>;
  } = {},
): Promise<InteractiveExportResult> => {
  const exportId = options.exportId ?? `iv_${ulid()}`;
  const sourceFingerprint = productionExportFingerprint(store.getBundle(), production);
  const progress = (status: "running" | "done" | "failed", output: string | null) => options.onProgress?.({
    at: clock(), type: "export.progress", worldId: store.worldId, productionId: production.meta.id,
    exportId, sourceFingerprint, deliveryKind: "interactive", status, percent: status === "done" ? 100 : 0, output,
    error: status === "failed" ? "interactive export refused" : null,
  });
  await progress("running", null);
  try {
    const result = await makeInteractive(store, production, clock, { ...options, exportId });
    await progress(result.ok ? "done" : "failed", result.ok ? result.dir : null);
    return result;
  } catch (error) {
    await progress("failed", null);
    throw error;
  }
});

/**
 * Export the production as a self-hostable folder (brief §6): refuses while any blocking
 * finding stands, in the findings' own words; copies each routed scene's accepted footage;
 * writes player.html and manifest.json with content hashes; then re-reads its own output and
 * verifies every hash and destination before calling itself done.
 */
export const exportInteractive = withExportOwnership(makeInteractive);

async function makeInteractive(
  store: WorldStore,
  production: ProductionBundle,
  clock: () => string,
  options: {
    exportId?: string;
    precondition?: WorldStatePrecondition;
    /**
     * A visual novel's prepared voices, scene by scene: line id → world-relative file (the table
     * read's answer). Absent, every line reads as text — an unvoiced line never blocks.
     */
    voices?: BeatVoices;
    /**
     * The production as it stands now, read again under the export's gate: a visual novel waits
     * on its voices between the snapshot and the write, and a picture accepted in between must
     * not ship as the one before it. The store's, unless a caller holds its own.
     */
    current?: () => ProductionBundle | undefined;
  } = {},
): Promise<InteractiveExportResult> {
  const routing = production.routing;
  if (routing === null) return { ok: false, blockers: ["this production has no routing yet"] };
  const findings = await interactiveFindings(store, production);
  const blockers = publicationBlockers(findings).map((finding) => finding.detail);
  if (routing.schemaVersion === 2 && routing.presentation?.some(rule => rule.blocks.length || rule.shots.length) && !productionShape(production.meta).playsAsBeats) return { ok: false, blockers: ["Conditional dialogue and shots require beat playback; composite movies cannot hide inactive content."] };
  if (productionShape(production.meta).playsAsBeats) return exportBeats(store, production, routing, blockers, clock, options);

  const resolved = resolveMovieScenes(store, production, routing);
  blockers.push(...resolved.blockers.map((blocker) => blocker.detail));
  const media = resolved.media;
  if (blockers.length > 0) return { ok: false, blockers };

  const exportId = options.exportId ?? `iv_${ulid()}`;
  if (!/^iv_[0-9A-HJKMNP-TV-Z]{26}$/.test(exportId)) throw new Error("invalid interactive export id");
  // Named by the export's own id, always: named by the second when none was given, two exports
  // in one second shared a folder, and the second wrote over the first's files and left its
  // stale media behind. The id is a ULID, so the folders still sort by when they were made.
  const outName = `interactive-${production.meta.id}-${exportId}`;
  const staging = join(store.dir, ".staging", "interactive-export", exportId);
  try {
    // Made outside the world's gate and moved into place under it (issue 2803): copying a long
    // movie's footage there held every other write to the world for minutes.
    const writer = await PackageWriter.stage(staging, store.closingSignal);
    const manifestMedia: InteractiveExportManifest["media"][number][] = [];
    for (const entry of media) {
      const { sha256 } = await writer.copyIn(entry.source, entry.file);
      manifestMedia.push({
        sceneId: entry.sceneId,
        file: entry.file,
        hash: packageHash(sha256),
        ...(entry.windows.length > 0 ? { windows: entry.windows } : {}),
      });
    }
    const manifest = {
      routing,
      media: manifestMedia,
      provenance: {
        productionId: production.meta.id,
        routingVersion: routing.version,
        exportedAt: clock(),
        exportId,
      },
    };
    await writer.writeText("manifest.json", JSON.stringify(manifest, null, 2) + "\n");
    await writer.writeText(
      "player.html",
      playerHtml(manifest, {
        worldId: store.worldId,
        title: production.meta.title,
        eyebrow: store.getBundle().meta.name,
        titles: Object.fromEntries(production.scenes.map((scene) => [scene.id, scene.title])),
      }),
    );

    // Deterministic validation (brief §6): the exporter re-reads its own output and refuses,
    // naming the file, rather than shipping a package that cannot play.
    const problems = await interactiveExportProblems(staging, { productionId: production.meta.id, exportId },
      async (file) => packageHash(await writer.currentSha256(file)));
    if (problems.length > 0) return { ok: false, blockers: problems };
    return await store.gateOp(async () => {
      await writer.commit(join(store.dir, "exports", outName));
      return { ok: true as const, id: exportId, dir: `exports/${outName}`, file: `exports/${outName}/player.html` };
    }, options.precondition);
  } finally {
    await rm(toExtendedLength(staging), { recursive: true, force: true }).catch(() => {});
  }
}

/** A scene that cannot ship: the web package's words, and the one clause Export → Arke Player shows (turn 245c). */
export interface SceneBlocker {
  sceneId?: string;
  detail: string;
  clause: string;
}

/**
 * One scene's footage as the cut plays it: the file that covers it, world-relative and joined, and
 * the windows of that file the scene plays, with the shot each stands for — absent, the whole pass.
 */
export interface MovieSceneMedia {
  sceneId: string;
  /** World-relative, `productions/<id>/takes/<take>/<file>`. */
  rel: string;
  source: string;
  file: string;
  windows: PlaybackWindow[];
  /** The shot each window plays, index for index. */
  shots: string[];
}

/**
 * What an interactive movie's scenes ship (brief §6): every routed, unexcluded scene — or, given
 * `only`, those scenes alone — resolved to ONE file that covers it and the windows of it the cut
 * plays. The web package and Export → Arke Player (SPEC-058 R-89) both read a scene here, so the
 * two can never ship a scene differently.
 */
export function resolveMovieScenes(store: Pick<WorldStore, "dir">, production: ProductionBundle, routing: Routing, only?: ReadonlySet<string>): { media: MovieSceneMedia[]; blockers: SceneBlocker[] } {
  const blockers: SceneBlocker[] = [];
  // Every routed, unexcluded scene ships ONE file that covers the whole scene: a pass take, or
  // the single shot's accepted clip. A multi-shot scene with only per-shot takes is refused by
  // name — silently shipping the first shot's clip was a package missing most of its scene.
  const excluded = new Set(routing.excluded.map((entry) => entry.sceneId));
  const shipped = production.scenes.filter((scene) => !excluded.has(scene.id) && (only === undefined || only.has(scene.id)));
  const media: MovieSceneMedia[] = [];
  const cut = new Map(deriveCut(production).entries.map((entry) => [entry.shot.id, entry]));
  for (const scene of shipped) {
    const shots = orderedShots(scene);
    const acceptedIds = new Set(
      shots
        .map((shot) => production.selections[shot.id]?.acceptedTakeId ?? null)
        .filter((takeId): takeId is string => takeId !== null),
    );
    // Segments resolve to the pass clip that actually holds the pixels.
    const resolved = [...acceptedIds].map((takeId) => {
      const take = production.takes.find((t) => t.id === takeId);
      return take?.segment !== undefined
        ? production.takes.find((t) => t.id === take.segment!.passTakeId)
        : take;
    });
    const covering = resolved.find(
      (take) =>
        take?.media !== undefined && shots.every((shot) => take.coversShots.includes(shot.id)),
    );
    if (covering?.media === undefined) {
      blockers.push(
        shots.length > 1 && acceptedIds.size > 0
          ? { sceneId: scene.id, detail: `${scene.id} spans ${shots.length} shots with no single clip covering them — cut a whole-scene pass before export`, clause: "no clip covers every shot" }
          : { sceneId: scene.id, detail: `${scene.id} has no accepted footage to ship`, clause: "no clip" },
      );
      continue;
    }
    // Every shot's accepted take must BE the covering clip (directly or as its segment): a
    // covering pass silently overriding a newer per-shot accept would ship footage the screen
    // says was replaced.
    const outsideCovering = shots.filter((shot) => {
      const acceptedId = production.selections[shot.id]?.acceptedTakeId ?? null;
      if (acceptedId === null) return true;
      const accepted = production.takes.find((t) => t.id === acceptedId);
      return accepted === undefined || (accepted.segment?.passTakeId ?? accepted.id) !== covering.id;
    });
    if (outsideCovering.length > 0) {
      blockers.push({
        sceneId: scene.id,
        detail: `${scene.id}'s accepted takes for ${outsideCovering
          .map((shot) => shot.id)
          .join(", ")} are not part of the covering clip — re-cut the pass or accept its takes before export`,
        clause: "a take outside its clip",
      });
      continue;
    }
    // `media` is an unrestricted string in the take schema, and a hand-edited or imported take
    // can name `../../..`; joined onto the take's folder, the export copied a host file into a
    // portable package. A take's media is a plain filename in its own folder, as the scanner holds.
    if (!/^[^/\\]+$/.test(covering.media) || covering.media === "." || covering.media === "..") {
      blockers.push({ sceneId: scene.id, detail: `${scene.id}'s accepted take names media outside its own folder`, clause: "a clip outside its folder" });
      continue;
    }
    // The parts of the file the cut plays, shot by shot — a trim's in-point, a segment's range,
    // the slot's end — so the package plays the scene the preview plays, not the whole file with
    // its discarded head and tail. An unsegmented pass covering several shots has no cut entries
    // of its own and plays whole, which is what it is.
    const path = `productions/${production.meta.id}/takes/${covering.id}/${covering.media}`;
    const windows: PlaybackWindow[] = [];
    const played: string[] = [];
    const unplayed: string[] = [];
    for (const shot of shots) {
      const entry = cut.get(shot.id);
      const window = entry?.media?.path === path ? playbackWindow(entry) : null;
      if (window) {
        windows.push(window);
        played.push(shot.id);
      } else unplayed.push(shot.id);
    }
    // No window at all is either a whole pass the scene accepted as itself — no cut entries of
    // its own, so it plays whole — or a cut that leaves nothing, every shot trimmed past its end.
    // Read as the first, the second shipped the whole file, the footage the trims discarded too.
    const wholePass =
      covering.segment === undefined &&
      covering.coversShots.length > 1 &&
      shots.every((shot) => production.selections[shot.id]?.acceptedTakeId === covering.id);
    // Every shot plays its window, or the scene is the whole pass: some windows and not others
    // (a shot still on the unsegmented pass beside its neighbours' segments, one trimmed past its
    // end) shipped the scene with those shots silently missing.
    if (!wholePass && windows.length === 0) {
      blockers.push({ sceneId: scene.id, detail: `${scene.id}'s cut leaves nothing to play — its trims run past the end of every shot`, clause: "its cut leaves nothing to play" });
      continue;
    }
    if (!wholePass && unplayed.length > 0) {
      blockers.push({ sceneId: scene.id, detail: `${scene.id}'s cut has nothing to play for ${unplayed.join(", ")} — accept a segment for each shot, or trim less`, clause: `nothing to play for ${unplayed.length === 1 ? "a shot" : `${unplayed.length} shots`}` });
      continue;
    }
    media.push({
      sceneId: scene.id,
      rel: path,
      source: join(store.dir, "productions", production.meta.id, "takes", covering.id, covering.media),
      file: `media/${scene.id}${covering.media.slice(covering.media.lastIndexOf("."))}`,
      windows,
      shots: played,
    });
  }
  return { media, blockers };
}

/**
 * The world-relative file a visual novel's beat shows for a shot — its own frame, else its
 * accepted still — as the scene page shows it (`shotFramePath`). Null when it has none, and when
 * a hand-edited record names a file outside its own folder, which must never reach a package.
 */
function beatPicturePath(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], shotId: string): string | null {
  const plain = (name: string) => /^[^/\\]+$/.test(name) && name !== "." && name !== "..";
  const selection = production.selections[shotId];
  if (hasOwnFrame(selection, artifacts)) {
    const artifact = artifacts.find((candidate) => candidate.id === selection?.startFrameArtifactId);
    return artifact !== undefined && plain(artifact.file) ? `artifacts/${artifact.file}` : null;
  }
  const takeId = selection?.acceptedTakeId ?? null;
  const take = takeId === null ? undefined : production.takes.find((candidate) => candidate.id === takeId);
  if (take === undefined || (take.kind !== "frame" && take.kind !== "still") || take.media === undefined || !plain(take.media)) return null;
  return `productions/${production.meta.id}/takes/${take.id}/${take.media}`;
}

/** Where a visual novel's voices come from, and what they are read in. */
export interface BeatVoices {
  /**
   * A scene's prepared voices as the table read planned them, with the scene version that plan was
   * made for — the store's current scene, which may no longer be the snapshot being exported.
   */
  plan: (sceneId: string) => Promise<{ sceneVersion: number; files: ReadonlyMap<string, string>; confirmationToken?: string }>;
  /** The narrator narration is read in, as it stands: read before the plans and again under the gate. */
  narrator: () => Promise<unknown>;
  /** Live cache jobs, captured across the whole batch, including its final validation. */
  cacheState?: () => unknown;
}

/**
 * The real path of a world-relative file a package will copy, when it is a plain file inside the
 * world once links are followed — or null. A name that reads as inside the world can still be a
 * symlink out of it in a world copied in from elsewhere, and `copyFile` follows it: the check has
 * to be on the real path, just before the copy (codex round 17). An artifact must be a plain file
 * directly on the world's own shelf, as every other pass that reads one requires.
 */
export async function containedWorldFile(worldDir: string, rel: string): Promise<string | null> {
  if (rel.startsWith("artifacts/")) return containedArtifactFile(worldDir, rel.slice("artifacts/".length));
  try {
    const [root, target] = await Promise.all([
      realpath(toExtendedLength(worldDir)),
      realpath(toExtendedLength(join(worldDir, fromPortable(rel)))),
    ]);
    if (!target.startsWith(root + sep)) return null;
    return (await lstat(toExtendedLength(target))).isFile() ? target : null;
  } catch {
    return null;
  }
}

/** A voice the table read names, if it is a file inside the world rather than a way out of it. */
function safeWorldFile(path: string): boolean {
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..") && !path.includes("\\");
}

/** A visual novel's scenes, read as beats before anything is copied (turn 174). */
export interface ResolvedBeatScenes {
  scenes: Array<{ sceneId: string; beats: PlayerBeat[] }>;
  /** Package file → world-relative source, so a picture two beats share is copied once. */
  copies: Map<string, string>;
  blockers: SceneBlocker[];
  /**
   * Under the gate: what moved since the beats were read, in the words the export refuses with —
   * an empty list when nothing did.
   */
  moved(now: ProductionBundle | undefined): Promise<string[]>;
}

/**
 * What a visual novel's scenes ship (turn 174): every routed, unexcluded scene — or, given `only`,
 * those scenes alone — as beats, each picture and prepared voice named once by the package file it
 * would be. The web package and Export → Arke Player (SPEC-058 R-89) both read a scene here, and
 * both read it again under the gate through `moved`, so neither ships a picture, a voice or a
 * routing the other would refuse.
 */
export async function resolveBeatScenes(store: WorldStore, production: ProductionBundle, routing: Routing, options: { voices?: BeatVoices; only?: ReadonlySet<string> } = {}): Promise<ResolvedBeatScenes> {
  const artifacts = store.getBundle().artifacts;
  const sheets = store.getBundle().sheets;
  const excluded = new Set(routing.excluded.map((entry) => entry.sceneId));
  const blockers: SceneBlocker[] = [];
  /** Package file → world-relative source, so a picture two beats share is copied once. */
  const copies = new Map<string, string>();
  const packaged = (source: string, name: string) => {
    const file = `media/${name}${source.slice(source.lastIndexOf("."))}`;
    copies.set(file, source);
    return file;
  };
  /** Each picture the beats show, by the shot it is resolved from, to check again under the gate. */
  const pictures = new Map<string, string | null>();
  // Who speaks in the package, as they stand before anything is awaited: a voice recast between
  // one scene's plan and the next would have one character change voice mid-story (codex round
  // 10), and a rename would ship the old name on their tab (codex round 12). Neither moves a
  // scene version, so the speakers' names and voices are read again under the gate.
  const speakers = [...new Set(production.scenes.filter((scene) => !excluded.has(scene.id)).flatMap((scene) => {
    try { return sceneBeats(scene).flatMap((beat) => (beat.speaker === undefined ? [] : [beat.speaker])); } catch { return []; }
  }))].sort();
  // The whole sheet, not the fields each round of review named one at a time — a retirement
  // decides whether a line is voiced at all (codex round 14) — so any change to a speaker counts.
  const speakerVoices = () => JSON.stringify(speakers.map((id) => [id, store.getBundle().sheets.find((candidate) => candidate.id === id) ?? null]));
  const voicesBefore = speakerVoices();
  const cacheState = () => JSON.stringify(options.voices?.cacheState?.() ?? null);
  const cacheBefore = cacheState();
  const plans = new Map<string, string>();
  const planIdentity = (plan: Awaited<ReturnType<BeatVoices["plan"]>>) => JSON.stringify([
    plan.sceneVersion, plan.confirmationToken ?? null, [...plan.files].sort(([a], [b]) => a.localeCompare(b)),
  ]);
  // The narrator too: it is no sheet's and moves no scene, and the plans read it once for the
  // whole package (codex round 11). A failure to read it is a narrator nobody can vouch for.
  const narratorNow = async () => (options.voices ? JSON.stringify(await options.voices.narrator().catch(() => ({ unreadable: true })) ?? null) : "");
  const narratorBefore = await narratorNow();
  const scenes: Array<{ sceneId: string; beats: PlayerBeat[] }> = [];
  for (const scene of production.scenes.filter((candidate) => !excluded.has(candidate.id) && (options.only === undefined || options.only.has(candidate.id)))) {
    // A resolver that fails is not a scene with no voices: shipping every prepared line as text
    // would pass for a finished package (codex round 9).
    let planned: Awaited<ReturnType<BeatVoices["plan"]>> | null = null;
    if (options.voices) {
      try {
        planned = await options.voices.plan(scene.id);
        plans.set(scene.id, planIdentity(planned));
      } catch {
        blockers.push({ sceneId: scene.id, detail: `${scene.id}'s voices could not be gathered — export again`, clause: "its voices could not be gathered" });
        continue;
      }
    }
    // The plan reads the store's scene; the beats read the snapshot. A scene edited in between
    // would ship its old lines beside voices for new ones, or without the ones it had, so the
    // package is refused rather than mixed (codex round 8).
    if (planned !== null && planned.sceneVersion !== scene.version) {
      blockers.push({ sceneId: scene.id, detail: `${scene.id} changed while the package was made — export again`, clause: "changed meanwhile" });
      continue;
    }
    const voices = planned?.files ?? new Map<string, string>();
    let beats: PlayerBeat[];
    try {
      beats = playerBeats(scene, {
        story: routing.schemaVersion === 2,
        picture: (shotId) => {
          const source = beatPicturePath(production, artifacts, shotId);
          pictures.set(shotId, source);
          return source === null ? undefined : packaged(source, `picture-${shotId}`);
        },
        audio: (lineId) => {
          const source = voices.get(lineId);
          return source === undefined || !safeWorldFile(source) ? undefined : packaged(source, `voice-${createHash("sha256").update(lineId).digest("hex")}`);
        },
        speakerName: (id) => sheets.find((sheet) => sheet.id === id)?.name ?? id,
      });
    } catch {
      blockers.push({ sceneId: scene.id, detail: `${scene.id}'s shots do not read in order — repair its flow before export`, clause: "its shots do not read in order" });
      continue;
    }
    if (beats.length === 0) {
      blockers.push({ sceneId: scene.id, detail: `${scene.id} has no beats to read`, clause: "no beats" });
      continue;
    }
    beats.forEach((beat, index) => {
      if (beat.picture === undefined) blockers.push({ sceneId: scene.id, detail: `${scene.id}, beat ${index + 1} needs a picture`, clause: `beat ${index + 1} · no picture` });
    });
    scenes.push({ sceneId: scene.id, beats });
  }

  const moved = async (now: ProductionBundle | undefined): Promise<string[]> => {
    // Cache files can land without changing the production. Re-read every plan under the
    // export gate, and fence queue changes across both passes, rather than mixing scenes
    // from before and after a preparation finished (#1378).
    let cacheMoved = cacheState() !== cacheBefore;
    if (options.voices) for (const [sceneId, before] of plans) {
      try { if (planIdentity(await options.voices.plan(sceneId)) !== before) cacheMoved = true; }
      catch { cacheMoved = true; }
    }
    cacheMoved ||= cacheState() !== cacheBefore;
    // Under the gate, the production is read again: an edited scene or a frame accepted while the
    // voices were gathered would ship beside the snapshot's (codex round 9). A frame choice is
    // not a scene edit and moves no scene version, so each picture is resolved again as well.
    const nowArtifacts = store.getBundle().artifacts;
    const edited = scenes.filter(({ sceneId }) =>
      now?.scenes.find((scene) => scene.id === sceneId)?.version !== production.scenes.find((scene) => scene.id === sceneId)?.version);
    const reframed = now === undefined || [...pictures].some(([shotId, source]) => beatPicturePath(now, nowArtifacts, shotId) !== source);
    // The routing the package plays is the snapshot's; a choice drawn meanwhile would ship the
    // graph Studio no longer shows (codex round 10).
    const rerouted = JSON.stringify(now?.routing ?? null) !== JSON.stringify(routing);
    const revoiced = speakerVoices() !== voicesBefore || (await narratorNow()) !== narratorBefore;
    // Every scene, not only the ones exported: a scene added meanwhile is one the package would
    // leave out while Studio counts it (codex round 11).
    const sceneSet = (bundle: ProductionBundle | undefined) => JSON.stringify((bundle?.scenes ?? []).map((scene) => [scene.id, scene.version]).sort());
    const reshaped = sceneSet(now) !== sceneSet(production);
    // And anything else the production holds: its name, its kind, a take landed — none moves a
    // scene or the routing, and each round of review found another (codex round 13). The package
    // is the snapshot's, so a production that is no longer the snapshot refuses it whole; the
    // named cases above only say which change it was.
    const drifted = JSON.stringify(now ?? null) !== JSON.stringify(production);
    if (edited.length === 0 && !reshaped && !reframed && !rerouted && !revoiced && !drifted && !cacheMoved) return [];
    const named = [
      ...edited.map(({ sceneId }) => `${sceneId} changed while the package was made — export again`),
      ...(reshaped && edited.length === 0 ? ["a scene was added or removed while the package was made — export again"] : []),
      ...(reframed && edited.length === 0 ? ["a picture changed while the package was made — export again"] : []),
      ...(rerouted ? ["the branch map changed while the package was made — export again"] : []),
      ...(revoiced ? ["a voice or a speaker changed while the package was made — export again"] : []),
      ...(cacheMoved ? ["prepared voices changed while the package was made — export again"] : []),
    ];
    return named.length > 0 ? named : ["the production changed while the package was made — export again"];
  };
  return { scenes, copies, blockers, moved };
}

/**
 * A visual novel's package (turn 174): the same player, reading each routed scene as beats. Each
 * picture is copied once, however many beats show it; each prepared voice once; the text travels
 * as text. A beat with no picture is refused by name, as a scene with no footage is; a line with
 * no voice is not — the package reads it as text.
 */
async function exportBeats(
  store: WorldStore,
  production: ProductionBundle,
  routing: Routing,
  blockers: string[],
  clock: () => string,
  options: { exportId?: string; precondition?: WorldStatePrecondition; voices?: BeatVoices; current?: () => ProductionBundle | undefined },
): Promise<InteractiveExportResult> {
  const resolved = await resolveBeatScenes(store, production, routing, options.voices !== undefined ? { voices: options.voices } : {});
  blockers.push(...resolved.blockers.map((blocker) => blocker.detail));
  const { scenes, copies } = resolved;
  if (blockers.length > 0) return { ok: false, blockers };

  const exportId = options.exportId ?? `iv_${ulid()}`;
  if (!/^iv_[0-9A-HJKMNP-TV-Z]{26}$/.test(exportId)) throw new Error("invalid interactive export id");
  const outName = `interactive-${production.meta.id}-${exportId}`;
  // Every source is resolved to the world's own file before anything is written: one that
  // leaves the world refuses the package whole, rather than half-copying it first.
  const sources: Array<[file: string, real: string]> = [];
  const outside: string[] = [];
  for (const [file, source] of [...copies].sort(([a], [b]) => a.localeCompare(b))) {
    const real = await containedWorldFile(store.dir, source);
    if (real === null) outside.push(source);
    else sources.push([file, real]);
  }
  if (outside.length > 0) return { ok: false, blockers: outside.map((source) => `${source} is not a file inside this world — the package would carry something else`) };
  const staging = join(store.dir, ".staging", "interactive-export", exportId);
  try {
    // Pictures and voices are copied outside the world's gate (issue 2803); what the gate still
    // holds is the check that nothing they came from moved, and the move into place.
    const writer = await PackageWriter.stage(staging, store.closingSignal);
    const files: Array<{ file: string; hash: string }> = [];
    for (const [file, real] of sources) {
      const { sha256 } = await writer.copyIn(real, file);
      files.push({ file, hash: packageHash(sha256) });
    }
    const manifest = {
      routing,
      media: [],
      beats: scenes,
      files,
      provenance: {
        productionId: production.meta.id,
        routingVersion: routing.version,
        exportedAt: clock(),
        exportId,
      },
    };
    await writer.writeText("manifest.json", JSON.stringify(manifest, null, 2) + "\n");
    await writer.writeText(
      "player.html",
      playerHtml(manifest, {
        worldId: store.worldId,
        title: production.meta.title,
        eyebrow: store.getBundle().meta.name,
        titles: Object.fromEntries(production.scenes.map((scene) => [scene.id, scene.title])),
      }),
    );
    const problems = await interactiveExportProblems(staging, { productionId: production.meta.id, exportId },
      async (file) => packageHash(await writer.currentSha256(file)));
    if (problems.length > 0) return { ok: false, blockers: problems };
    return await store.gateOp(async () => {
      const now = (options.current ?? (() => store.getBundle().productions.find((candidate) => candidate.meta.id === production.meta.id)))();
      const named = await resolved.moved(now);
      if (named.length > 0) return { ok: false as const, blockers: named };
      await writer.commit(join(store.dir, "exports", outName));
      return { ok: true as const, id: exportId, dir: `exports/${outName}`, file: `exports/${outName}/player.html` };
    }, options.precondition);
  } finally {
    await rm(toExtendedLength(staging), { recursive: true, force: true }).catch(() => {});
  }
}
