import {
  AgentFileInboxPayloadSchema, AgentUseFiledPicturePayloadSchema, pickableArtifacts,
  type AgentFileInboxPayload, type AgentUseFiledPicturePayload, type ConversationActionCard, type ConversationActionShownProjection, type FiledPictureUse,
} from "@arke-studio/contracts";
import { ConversationActionPreparationError, conversationActionDigest, type ConversationActionAuthorityAdapter } from "../arke-actions/lifecycle.js";
import { fileArtifact, type FileInput } from "../artifacts/filing.js";
import { claimInboxFile, inboxFile, inboxFileFingerprint, inboxFingerprint, inboxSize, type InboxFile } from "../artifacts/inbox.js";
import type { WorldStatePrecondition, WorldStore } from "../world/store.js";

/**
 * Two cards that are a paired agent's alone (SPEC-067 R-11, R-35; issue 3670): filing what the
 * world's inbox holds, and using a picture the shelf already holds as a sheet's reference. They
 * are how an agent on the same PC gets a cast's pictures and recordings into a world while the
 * person is away, where every other way in opens the computer's own file dialog.
 *
 * Like an install and a standing approval, neither is a World Chat model action: only
 * `prepare_action` from a paired client reaches them (agent-cards.ts). They need no read behind
 * them. What each card shows is worked out from the world as it stands, and worked out again when
 * it is decided: a card whose picture of the world no longer matches is stale, which is the fence
 * a receipt would have been.
 *
 * What was asked is kept in the card owner's memory from the card's making to its deciding, as a
 * standing approval's is, since a card does not carry its payload. A card from before a restart
 * finds nothing there and goes stale, and the agent asks again. Nothing is written to the world
 * that a build from before this could not read.
 *
 * Neither opens anything on the PC. So both are command cards a client may answer, and a grant or
 * a standing approval covers them (contracts' `agentGrantEligible`).
 */

export const AGENT_FILE_INBOX_KIND = "agent-file-inbox";
export const AGENT_USE_FILED_PICTURE_KIND = "agent-use-filed-picture";
/** The two of an agent's own cards that, like an install, a client may answer: no chooser opens for them. */
export const AGENT_FILE_KINDS: ReadonlySet<string> = new Set([AGENT_FILE_INBOX_KIND, AGENT_USE_FILED_PICTURE_KIND]);

/** What a card's making leaves for its deciding (agent-cards.ts keeps it, in memory). */
export interface AgentCardMemory {
  keep(actionId: string, payload: unknown): void;
  recall(actionId: string): unknown;
  forget(actionId: string): void;
}

export interface AgentFileCardDeps {
  memory: AgentCardMemory;
  /** The reference authority's own import, with a filed picture in place of a picked one (coordinator `importReferenceForConversationAction`). */
  importReference?: (
    change: FiledPictureUse,
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
    filed: { artifactId: string },
  ) => Promise<{ status: "completed" | "cancelled" | "failed"; id?: string; detail?: string }>;
  mediaProbe?: FileInput["mediaProbe"];
  importSpace?: FileInput["importSpace"];
}

export class FileCardRefusal extends ConversationActionPreparationError {}

const RESTARTED = "Arke Studio has restarted since this was asked. Ask again.";
const WHAT: Record<FiledPictureUse["operation"], string> = {
  "main-photo": "main photo", "main-photo-candidate": "main photo candidate", "character-sheet": "character sheet", "location-view-candidate": "view candidate",
};

/** The inbox card as it stands now: each file by name, with its kind and size. Throws the refusal a person can act on. */
async function inboxShown(store: WorldStore, request: AgentFileInboxPayload): Promise<ConversationActionShownProjection> {
  // One file on a disk that folds case is one file whichever way it is spelled.
  if (new Set(request.files.map(name => name.toLowerCase())).size !== request.files.length) throw new FileCardRefusal("Name each inbox file once.");
  if (request.productionId !== undefined && !store.getBundle().productions.some(production => production.meta.id === request.productionId)) {
    throw new FileCardRefusal("That production is not in this world.");
  }
  const files: InboxFile[] = [];
  for (const name of request.files) {
    const file = await inboxFile(store.dir, name);
    if ("refused" in file) throw new FileCardRefusal(file.refused);
    files.push(file);
  }
  return {
    title: files.length === 1 ? "File one inbox file" : `File ${files.length} inbox files`,
    consequence: "Copies the named files from this world's inbox folder onto the shelf as artifacts, and takes them out of the inbox.",
    affectedTargets: [{ kind: "world", id: store.worldId }],
    ripples: request.productionId ? [`The filed artifacts belong to ${request.productionId}.`] : [],
    permissionReason: "authored-change",
    body: {
      family: "command",
      // Its size is on the card so that a file changed under the same name stales the card when it is decided.
      commands: files.map(file => ({ label: file.name, detail: `${file.kind} · ${inboxSize(file.bytes)}` })),
      expectedResult: "Each becomes an artifact with an id of its own. A file the shelf already holds is not filed twice.",
      undoAvailable: false,
    },
  };
}

function pictureShown(store: WorldStore, request: AgentUseFiledPicturePayload): ConversationActionShownProjection {
  const { change } = request, bundle = store.getBundle();
  const artifact = pickableArtifacts(bundle.artifacts).find(candidate => candidate.id === request.artifactId);
  if (!artifact || (artifact.kind !== "image" && artifact.kind !== "board")) throw new FileCardRefusal("That artifact is not a picture on this world's shelf.");
  const sheet = bundle.sheets.find(candidate => candidate.id === change.sheetId);
  if (!sheet) throw new FileCardRefusal("That sheet is not in this world.");
  const forPlace = change.operation === "location-view-candidate";
  if (forPlace && sheet.type !== "location") throw new FileCardRefusal("A location view can only be added to a location.");
  if (!forPlace && sheet.type !== "character") throw new FileCardRefusal("A main photo or character sheet can only be given to a character.");
  const what = WHAT[change.operation], candidate = change.operation.endsWith("candidate");
  return {
    title: `Use a filed picture as ${sheet.name}'s ${what}`,
    consequence: candidate
      ? "Copies the picture into the sheet's references as an unreviewed take; using it remains a separate action."
      : "Copies the picture into the sheet's references and accepts it there, as an imported picture is.",
    affectedTargets: [{ kind: "sheet", id: sheet.id }],
    ripples: [], permissionReason: "authored-change",
    body: {
      family: "command",
      commands: [{ label: `${sheet.name} · ${what}`, detail: artifact.file }],
      expectedResult: candidate
        ? "The picture waits among the sheet's candidates. The artifact stays on the shelf as it was."
        : "The sheet's reference is this picture until another is chosen. The artifact stays on the shelf as it was.",
      undoAvailable: false,
    },
  };
}

/**
 * What an inbox card keeps of its files beside what it prints (Codex on PR 3671): each one's
 * content, by fingerprint. The card's own lines give a kind and a rounded size, which a file
 * replaced by another of the same length would match; the fingerprint is what says the file
 * decided on, and then the file filed, is the file that was there when the card was made.
 */
interface InboxAsked { request: AgentFileInboxPayload; prints: Record<string, string> }
const isInboxAsked = (value: unknown): value is InboxAsked =>
  typeof value === "object" && value !== null && "prints" in value && AgentFileInboxPayloadSchema.safeParse((value as InboxAsked).request).success;
const CHANGED = "A file this card names has changed since it was made. Ask again.";

/** Whether the world still gives the card it gave when the card was made: the fence both kinds are decided behind. */
async function unchanged(card: ConversationActionCard, shown: () => Promise<ConversationActionShownProjection> | ConversationActionShownProjection): Promise<string | null> {
  try { return conversationActionDigest(await shown()) === card.previewDigest ? null : "What this card shows has changed since it was made. Ask again."; }
  catch (error) { return error instanceof FileCardRefusal ? error.message : "What this card shows could not be checked. Ask again."; }
}

export function agentFileCardAdapters(store: WorldStore, deps: AgentFileCardDeps): ConversationActionAuthorityAdapter[] {
  const mutation = (card: ConversationActionCard, index?: number) => ({
    source: `agent:${card.conversationId}:${card.actionId}`, requestId: index === undefined ? card.actionId : `${card.actionId}:${index + 1}` });
  const inbox: ConversationActionAuthorityAdapter = {
    actionKind: AGENT_FILE_INBOX_KIND,
    async prepare({ intent, payload }) {
      const request = AgentFileInboxPayloadSchema.parse(payload);
      const shown = await inboxShown(store, request);
      const prints: Record<string, string> = {};
      for (const name of request.files) {
        const print = await inboxFileFingerprint(store.dir, name);
        if (!print) throw new FileCardRefusal(`${name} could not be read from this world's inbox.`);
        prints[name] = print;
      }
      deps.memory.keep(intent.actionId, { request, prints } satisfies InboxAsked);
      return { authority: { kind: "artifact-store", id: intent.actionId }, authorityRevision: 1, shown };
    },
    async validate(card) {
      const asked = deps.memory.recall(card.actionId);
      if (!isInboxAsked(asked)) return { ok: false, reason: "stale", detail: RESTARTED };
      const changed = await unchanged(card, () => inboxShown(store, asked.request));
      if (changed) return { ok: false, reason: "stale", detail: changed };
      for (const name of asked.request.files) {
        if (await inboxFileFingerprint(store.dir, name) !== asked.prints[name]) return { ok: false, reason: "stale", detail: CHANGED };
      }
      return { ok: true };
    },
    async execute(card) {
      const asked = deps.memory.recall(card.actionId);
      if (!isInboxAsked(asked)) return { status: "stale", detail: RESTARTED };
      deps.memory.forget(card.actionId);
      const { request, prints } = asked;
      const artifactIds: string[] = [], refusals: string[] = [];
      for (const [index, name] of request.files.entries()) {
        // Out of the inbox first, so the bytes filed are the bytes that leave it (artifacts/inbox.ts).
        const claimed = await claimInboxFile(store.dir, name);
        if (!claimed) { refusals.push(`${name} is no longer in this world's inbox.`); continue; }
        // And held, once it can no longer change under its name, to the file the card was made for.
        if (await inboxFingerprint(claimed.path) !== prints[name]) { refusals.push(`${name} changed after this card was made.`); await claimed.release(); continue; }
        const filed = await fileArtifact(store, {
          sourcePath: claimed.path, fileName: name, links: request.links,
          ...(request.productionId !== undefined ? { production: request.productionId } : {}),
          ...(deps.importSpace ? { importSpace: deps.importSpace } : {}),
          ...(deps.mediaProbe ? { mediaProbe: deps.mediaProbe } : {}),
          mutation: mutation(card, index),
        }).catch(() => ({ outcome: "refused" as const, reason: `${name} could not be filed.` }));
        if (filed.outcome === "filed" || filed.outcome === "deduplicated") { artifactIds.push(filed.artifact.id); await claimed.done(); }
        else { refusals.push(filed.reason); await claimed.release(); }
      }
      if (artifactIds.length === 0) return { status: "failed", detail: refusals[0] ?? "None of the inbox files could be filed." };
      return { status: "completed", receipt: { kind: "artifact-import", id: artifactIds[0]!,
        summary: `Filed ${artifactIds.length} artifact${artifactIds.length === 1 ? "" : "s"}: ${artifactIds.join(", ")}${refusals.length > 0 ? `. Not filed: ${refusals.join(" ")}` : "."}` } };
    },
    async deny(card) { deps.memory.forget(card.actionId); },
    async settleStale(card) { deps.memory.forget(card.actionId); },
    refusal: error => error instanceof FileCardRefusal ? error.message : null,
  };
  const picture: ConversationActionAuthorityAdapter = {
    actionKind: AGENT_USE_FILED_PICTURE_KIND,
    async prepare({ intent, payload }) {
      const request = AgentUseFiledPicturePayloadSchema.parse(payload);
      const shown = pictureShown(store, request);
      deps.memory.keep(intent.actionId, request);
      return { authority: { kind: "reference-kit", id: intent.actionId }, authorityRevision: 1, shown,
        ...(deps.importReference ? {} : { approvalBlockedReason: "References cannot be changed in this host." }) };
    },
    async validate(card) {
      const request = AgentUseFiledPicturePayloadSchema.safeParse(deps.memory.recall(card.actionId));
      if (!request.success) return { ok: false, reason: "stale", detail: RESTARTED };
      if (!deps.importReference) return { ok: false, reason: "blocked", detail: "References cannot be changed in this host." };
      const changed = await unchanged(card, () => pictureShown(store, request.data));
      return changed ? { ok: false, reason: "stale", detail: changed } : { ok: true };
    },
    async execute(card) {
      const request = AgentUseFiledPicturePayloadSchema.safeParse(deps.memory.recall(card.actionId));
      if (!request.success || !deps.importReference) return { status: "stale", detail: RESTARTED };
      deps.memory.forget(card.actionId);
      // The reference authority's own path from here: the picture is read from the shelf and held to the artifact's hash there.
      const result = await deps.importReference(request.data.change, { ...mutation(card), precondition: () => null }, { artifactId: request.data.artifactId });
      if (result.status !== "completed") return { status: result.status, detail: result.detail ?? "The picture could not be used." };
      return { status: "completed", receipt: { kind: "reference-import", id: result.id ?? card.actionId, summary: "The filed picture was added to the sheet's references." } };
    },
    async deny(card) { deps.memory.forget(card.actionId); },
    async settleStale(card) { deps.memory.forget(card.actionId); },
    refusal: error => error instanceof FileCardRefusal ? error.message : null,
  };
  return [inbox, picture];
}
