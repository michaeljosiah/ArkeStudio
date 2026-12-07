import { readFile, readdir } from "node:fs/promises";
import { highestChapterRank, withImpliedIds } from "../productions/ops.js";
import { join } from "node:path";
import {
  applyScorePatch,
  ScorePatchRefused,
  scoreWithin,
  ChapterFrontmatterSchema,
  ComicScriptSchema,
  DraftComicPageSchema,
  settleComicDraft,
  fitLayout,
  unfinishedLettering,
  EpisodeSchema,
  EpisodeScriptSchema,
  DRAMA_SOUND_DESIGN_SCHEMA_VERSION,
  ProseStyleSchema,
  SceneRecordSchema,
  SeasonSchema,
  SeriesSchema,
  StoryOverviewSchema,
  countWords,
  episodeScriptFile,
  settleDraftBlocks,
  unusableSound,
  paragraphSpans,
  isGraphScene,
  migrateLegacyScene,
  newGraphScene,
  productionShape,
  pickableSheets,
  type ConversationActionPrepareIntent,
  type Proposal,
  type WorldChatProductionChapterAction,
  type WorldChatProductionEpisodeAction,
  type WorldChatProductionEpisodeScriptAction,
  type WorldChatProductionComicScriptAction,
  type ComicScript,
  type WorldChatProductionOverviewAction,
  type WorldChatProductionProseStyleAction,
  type WorldChatProductionSceneAction,
  type WorldChatProductionSeasonAction,
  type WorldChatProductionSeriesAction,
  type ProductionBundle,
  type EpisodeScript,
} from "@arke-studio/contracts";
import type { ProposalManager } from "../gate/proposals.js";
import { ConversationActionPreparationError } from "../arke-actions/lifecycle.js";
import { keepAdaptedText } from "../productions/audio-drama.js";
import { COMIC_ADAPTATION_SCHEMA_VERSION, COMIC_PLAN_SCHEMA_VERSION, COMIC_USUAL_SCHEMA_VERSION } from "../world/commit.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { slugify, uniqueSlug } from "../world/slug.js";
import { MarkdownFile } from "../world/text-files.js";
import type { WorldStatePrecondition, WorldStore } from "../world/store.js";

export type WorldChatProductionAuthoredAction =
  | WorldChatProductionSeriesAction
  | WorldChatProductionOverviewAction
  | WorldChatProductionProseStyleAction
  | WorldChatProductionEpisodeScriptAction
  | WorldChatProductionComicScriptAction
  | WorldChatProductionSeasonAction
  | WorldChatProductionEpisodeAction
  | WorldChatProductionChapterAction
  | WorldChatProductionSceneAction;

/**
 * A refusal written for Arke (issue 1883). Every refusal here names what to read or change, and
 * the action lifecycle passes only a preparation error's words on: as a bare Error each one
 * reached the chat as "The action authority could not prepare this action", which says neither.
 */
function refuse(message: string): ConversationActionPreparationError {
  return new ConversationActionPreparationError(message);
}

function proposalContext(intent: Pick<ConversationActionPrepareIntent, "actionId" | "conversationId">) {
  return {
    source: `world-chat-action:${intent.actionId}`,
    origin: {
      surface: "world-chat",
      gesture: "conversation-action",
      conversationId: intent.conversationId,
    },
    decision: {
      mode: "attended" as const,
      owner: { kind: "world-chat" as const, conversationId: intent.conversationId },
    },
  };
}

async function readLive(store: WorldStore, path: string): Promise<string> {
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8").catch(() => null);
  if (raw === null) throw refuse(`${path} does not exist`);
  return raw;
}

/**
 * Every occurrence of `find` in `text` with whitespace folded on both sides — a run of spaces
 * and line breaks reads as one space — returned as offsets into the unfolded `text`, so the
 * span replaced is the file's own bytes, wrapping included.
 */
/**
 * A character of emphasis, or a character of the words. Only the two spellings of emphasis fold
 * (codex on PR 903): `*` and `_` say the same thing, while a backtick or a tilde changes what
 * the words are, and a quote must not match across it. And either mark between two letters or
 * digits is not emphasis at all in prose — `foo_bar` and `foo*bar` are one word each — so it
 * stays a character of the words, and a quote of the word never matches prose the author has
 * since joined up (codex, rounds three and four). A letter or a digit on both sides, and only
 * those: `\w` would count the underscore itself, and read the inner pair of `__not__` as the
 * middle of a word.
 */
function isMarker(source: string, i: number): boolean {
  const c = source[i]!;
  if (c !== "*" && c !== "_") return false;
  const before = i > 0 ? source[i - 1]! : " ";
  const after = i + 1 < source.length ? source[i + 1]! : " ";
  return !(/[^\W_]/.test(before) && /[^\W_]/.test(after));
}

/** A text with its whitespace folded to single spaces and, when asked, its emphasis markers dropped. */
function foldSource(source: string, markers: boolean): { folded: string; starts: number[]; ends: number[] } {
  const starts: number[] = [];
  const ends: number[] = [];
  let folded = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (markers && isMarker(source, i)) continue;
    if (/\s/.test(c)) {
      if (folded.endsWith(" ")) {
        ends[ends.length - 1] = i + 1;
        continue;
      }
      folded += " ";
    } else {
      folded += c;
    }
    starts.push(i);
    ends.push(i + 1);
  }
  return { folded, starts, ends };
}

/**
 * The words alone, folded as the matcher folds them, for a guard that asks whether one text is
 * within another (codex on PR 903, round four): the selection the editor served as `**not**`
 * holds a quote of the file's `__not__` only when both are folded the same way.
 */
export function foldedText(text: string, markers: boolean): string {
  return foldSource(text, markers).folded.trim();
}

export function foldedOccurrences(text: string, find: string): Array<{ start: number; end: number }> {
  // The selection is what the editor showed and the quote is what the file holds (codex, round
  // four): `**bold**` selected in part, or `__bold__` stored where the editor would write
  // `**bold**`, differ only in emphasis markers. The words are matched plainly and with the
  // markers folded, and the two sets are joined (codex on PR 903): a paragraph holding the words
  // plain and again in emphasis has two occurrences whichever way the quote was spelled, and
  // uniqueness must see both, or a revision lands on the wrong copy. A plain hit keeps its plain
  // span; a marked hit that is the same words already found plainly is the same occurrence.
  const hits = foldedOccurrencesWith(text, find, false);
  for (const hit of foldedOccurrencesWith(text, find, true)) {
    if (!hits.some((held) => hit.start < held.end && held.start < hit.end)) hits.push(hit);
  }
  return hits.sort((a, b) => a.start - b.start);
}

function foldedOccurrencesWith(text: string, find: string, markers: boolean): Array<{ start: number; end: number }> {
  const haystack = foldSource(text, markers);
  const needle = foldSource(find, markers).folded.trim();
  if (needle === "") return [];
  const hits: Array<{ start: number; end: number }> = [];
  for (let at = haystack.folded.indexOf(needle); at >= 0; at = haystack.folded.indexOf(needle, at + needle.length)) {
    let start = haystack.starts[at]!;
    let end = haystack.ends[at + needle.length - 1]!;
    // The markers that wrap the matched words go with them: a span that began after `__` and
    // ended before it would leave half a mark standing on either side of the replacement.
    if (markers) {
      while (start > 0 && isMarker(text, start - 1)) start--;
      while (end < text.length && isMarker(text, end)) end++;
    }
    hits.push({ start, end });
  }
  return hits;
}

/**
 * One passage replaced in a chapter's body (turn 128). An ask that named its paragraph is looked
 * for there and only there — current uniqueness is never passage identity, because the author
 * may have typed over the selected occurrence while Arke answered, and a quote that then matches
 * elsewhere would change prose nobody pointed at. Without a paragraph the quote must occur exactly
 * once: a quote that matches nothing is a stale read, and one that matches twice would change the
 * wrong one, so the ask is for more of it rather than a guess.
 */
export function replacePassage(
  body: string,
  passage: { find: string; with: string; paragraph?: number | undefined },
  label: string,
): string {
  if (passage.paragraph !== undefined) {
    const span = paragraphSpans(body)[passage.paragraph - 1];
    if (span === undefined) {
      throw refuse(`that passage is not in paragraph ${passage.paragraph} of ${label} as it stands · read the chapter again`);
    }
    const paragraph = body.slice(span.start, span.end);
    // Found with whitespace folded (codex, round three): the file wraps its lines where the
    // editor showed one, so a quote across a soft break is still the same words.
    const hits = foldedOccurrences(paragraph, passage.find);
    if (hits.length === 0) {
      throw refuse(`that passage is not in paragraph ${passage.paragraph} of ${label} as it stands · read the chapter again`);
    }
    // Still exactly once inside the paragraph (codex, round two): a twin left standing after
    // the selected copy was typed over is exactly the wrong one to change.
    if (hits.length > 1) {
      throw refuse(`that passage occurs more than once in paragraph ${passage.paragraph} of ${label} · quote more of it`);
    }
    const [hit] = hits;
    return body.slice(0, span.start + hit!.start) + passage.with + body.slice(span.start + hit!.end);
  }
  const first = body.indexOf(passage.find);
  if (first < 0) throw refuse(`that passage is not in ${label} as it stands · quote it as get_chapter returns it`);
  let count = 1;
  for (let at = body.indexOf(passage.find, first + passage.find.length); at >= 0; at = body.indexOf(passage.find, at + passage.find.length)) count++;
  if (count > 1) throw refuse(`that passage occurs ${count} times in ${label} · quote more of it, or say which paragraph`);
  return body.slice(0, first) + passage.with + body.slice(first + passage.find.length);
}

function withoutCleared<T extends Record<string, unknown>>(
  current: T,
  changes: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}

/**
 * A scene edit's changes with its inherited context merged per field (issue 3153), the way the
 * `edit-scene` command merges it. Replaced whole, an edit naming only a new place dropped the
 * scene's time of day and tone with it, and there was no way to clear the place alone. Null on
 * the whole object still clears all three.
 */
function sceneEditChanges(current: { inherits?: Record<string, string | undefined> }, changes: Record<string, unknown>): Record<string, unknown> {
  const inherits = changes.inherits as Record<string, string | null | undefined> | null | undefined;
  if (inherits === undefined || inherits === null) return changes;
  const merged = withoutCleared(current.inherits ?? {}, inherits);
  for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
  return { ...changes, inherits: Object.keys(merged).length === 0 ? null : merged };
}

function requireProduction(store: WorldStore, productionId: string) {
  const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
  if (!production) throw refuse(`production ${productionId} is not in this world`);
  return production;
}

function requireProductionIds(store: WorldStore, productionIds: readonly string[]): void {
  const ids = new Set(store.getBundle().productions.map((production) => production.meta.id));
  const missing = productionIds.find((id) => !ids.has(id));
  if (missing) throw refuse(`production ${missing} is not in this world`);
}

function requireSceneIds(production: ReturnType<typeof requireProduction>, sceneIds: readonly string[]): void {
  const ids = new Set(production.scenes.map((scene) => scene.id));
  const missing = sceneIds.find((id) => !ids.has(id));
  if (missing) throw refuse(`scene ${missing} is not in ${production.meta.id}`);
}

function requireEpisodeIds(production: ReturnType<typeof requireProduction>, episodeIds: readonly string[]): void {
  const ids = new Set(production.episodes.map((episode) => episode.id));
  const missing = episodeIds.find((id) => !ids.has(id));
  if (missing) throw refuse(`episode ${missing} is not in ${production.meta.id}`);
}

function requireEpisodeReferences(
  production: ReturnType<typeof requireProduction>,
  linked: { closesInto?: string; opensFrom?: string } | null | undefined,
  thumbnailTakeId?: string,
): void {
  if (linked) requireEpisodeIds(production, [linked.closesInto, linked.opensFrom].filter((id): id is string => id !== undefined));
  if (thumbnailTakeId && !production.takes.some((take) => take.id === thumbnailTakeId)) {
    throw refuse(`take ${thumbnailTakeId} is not in ${production.meta.id}`);
  }
}

function requireDraws(
  store: WorldStore,
  draws: { sheets: readonly string[]; canon: readonly string[] } | null | undefined,
): void {
  if (!draws) return;
  const sheets = new Set(store.getBundle().sheets.map((sheet) => sheet.id));
  const canon = new Set(store.getBundle().canon.map((entry) => entry.id));
  const missingSheet = draws.sheets.find((id) => !sheets.has(id));
  if (missingSheet) throw refuse(`sheet ${missingSheet} is not in this world`);
  const missingCanon = draws.canon.find((id) => !canon.has(id));
  if (missingCanon) throw refuse(`Canon entry ${missingCanon} is not in this world`);
}

/** Resolve against current characters; never choose between people sharing a short name. */
function resolveViewpointCharacter(store: WorldStore, productionId: string, value: string | null | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const characters = pickableSheets(store.getBundle().sheets, productionId)
    .filter((sheet) => sheet.type === "character" && !sheet.retired);
  const byId = characters.find((sheet) => sheet.id === value.trim());
  if (byId) return byId.id;
  const normalize = (name: string) => name.normalize("NFKC").trim().toLowerCase();
  const named = characters.filter((sheet) => normalize(sheet.name) === normalize(value));
  if (named.length) return named.length === 1 ? named[0]!.id : undefined;
  const wanted = slugify(value);
  if (!wanted) return undefined;
  const exact = characters.filter((sheet) => slugify(sheet.name) === wanted);
  if (exact.length) return exact.length === 1 ? exact[0]!.id : undefined;
  const aliases = characters.filter((sheet) => sheet.id.startsWith(`${wanted}-`)
    || [...sheet.name.matchAll(/["“]([^"“”]+)["”]/g)].some((match) => slugify(match[1]!) === wanted));
  return aliases.length === 1 ? aliases[0]!.id : undefined;
}

/** Run before turn completion as well as at staging, so a refused edit can be corrected. */
export function resolveChapterViewpointEdit(store: WorldStore, productionId: string, value: string | null | undefined): string | undefined {
  const pov = resolveViewpointCharacter(store, productionId, value);
  if (value != null && !pov) {
    throw refuse("The chapter named a viewpoint I could not match to one character. Choose a character from the cast, or clear the viewpoint explicitly.");
  }
  return pov;
}

function requireSceneLocation(store: WorldStore, locationId: string | null | undefined): void {
  // Null is the edit clearing the place (issue 3153), which needs no sheet.
  if (locationId === undefined || locationId === null) return;
  const location = store.getBundle().sheets.find((sheet) => sheet.id === locationId && sheet.type === "location");
  if (!location) throw refuse(`location ${locationId} is not in this world`);
}

function proposedTargetStems(store: WorldStore, pattern: RegExp): string[] {
  return store.getBundle().proposals.flatMap((staged) =>
    staged.proposal.targets.flatMap((target) => pattern.exec(target.path)?.[1] ?? []));
}

/** Materialise one typed Production Chat authored change into ProposalManager. */
/**
 * A book's overview and prose style are not an audio drama's (SPEC-057 R-82, codex on PR 1866):
 * its plan and episode scripts hold what they would, and its pages never show story.json or
 * prose-style.json, so an accepted one would be a second, unseen planning surface.
 */
export function bookAuthoringRefusal(production: ProductionBundle | undefined): string | null {
  if (!production || !productionShape(production.meta).isAudioDrama) return null;
  return `${production.meta.title} is an audio drama: its plan and episodes stand where a book's overview and prose style would. Propose no story overview or prose style for it.`;
}

/**
 * Arke's episode script as it would be staged (SPEC-057 R-9, R-54), or why it cannot be, in words
 * Arke can act on. Checked when the turn is prepared as well as when it is staged (issue 1883): a
 * draft refused only at staging was refused after Arke's reply had already said it was drafted,
 * and nothing in the chat said otherwise.
 */
export function episodeScriptDraft(store: WorldStore, action: Pick<WorldChatProductionEpisodeScriptAction["action"], "productionId" | "episode" | "title" | "baseHash" | "blocks">): EpisodeScript {
  const production = requireProduction(store, action.productionId);
  // An audio drama's episode, written whole: parsed as the scanner will read it, so the author is
  // never offered a draft that cannot be kept.
  if (!productionShape(production.meta).isAudioDrama) throw refuse(`${production.meta.title} is not an audio drama`);
  const { episode } = action;
  const stored = production.episodeScripts?.find((entry) => entry.script.episode === episode);
  // Fenced on the script Arke read (codex on PR 1874): an edit since is never written over. A new
  // episode is named as one (issue 1883), so a guessed hash is told what to send.
  if (!stored && action.baseHash !== null) throw refuse(`Episode ${episode} has no script yet. Write it with baseHash null.`);
  if (stored && action.baseHash === null) throw refuse(`Episode ${episode} already has a script. Name the baseHash get_production read for it.`);
  if (stored && stored.hash !== action.baseHash) throw refuse(`Episode ${episode}'s script changed since it was read. Read get_production again and redraft from it.`);
  const current = stored?.script;
  let blocks: EpisodeScript["blocks"];
  try { blocks = settleDraftBlocks(action.blocks, current?.blocks ?? []); }
  catch (error) { throw refuse(error instanceof Error ? error.message : String(error)); }
  const parsed = EpisodeScriptSchema.safeParse({ version: current?.version ?? 1, episode, title: action.title ?? current?.title ?? "", blocks });
  if (!parsed.success) throw refuse(`Episode ${episode}'s script cannot be kept as drafted: ${[...new Set(parsed.error.issues.slice(0, 3).map((issue) => issue.message))].join("; ")}`);
  const record = parsed.data;
  // Only sounds this production can play (codex on PR 1874), as a save is held to.
  const sound = unusableSound(record.blocks, store.getBundle().artifacts, production.meta.id);
  if (sound) throw refuse(sound);
  // A scene's source must be a chapter there is (codex on PR 1874): a pin the score cannot open is refused.
  // A pin with no hash is given the chapter's now, at its version (codex on PR 1878), so an edit
  // in place is still seen; and the text it points at is kept, as a direct save keeps it.
  for (const block of record.blocks) {
    if (block.kind !== "heading" || !block.source) continue;
    const { story, chapter } = block.source;
    const found = store.getBundle().productions.find((candidate) => candidate.meta.id === story)?.chapters.find((candidate) => candidate.id === chapter);
    if (!found) throw refuse(`“${block.place}” names chapter ${chapter} of ${story}, which is not in this world.`);
    if (block.source.hash === undefined && found.hash !== undefined && (found.version ?? 1) === block.source.version) block.source.hash = found.hash;
  }
  // One draft of a script at a time (codex on PR 1874): a second would hide behind the first,
  // and keeping either would make the other stale.
  const path = `productions/${production.meta.id}/scripts/${episodeScriptFile(episode)}`;
  if (store.getBundle().proposals.some((staged) => staged.proposal.targets.some((target) => target.path === path))) {
    throw refuse(`A draft of episode ${episode}'s script is waiting. Keep or discard it in the score first.`);
  }
  return record;
}

/**
 * Arke's chapter of comic pages as it would be staged (SPEC-064 R-13, turn 249d), or why it cannot
 * be, in words Arke can act on — checked when the turn is prepared as well as when it is staged, as
 * an episode script is (issue 1883).
 */
export function comicScriptDraft(store: WorldStore, action: Pick<WorldChatProductionComicScriptAction["action"], "productionId" | "chapter" | "baseHash" | "pages" | "plan" | "read">): ComicScript {
  const production = requireProduction(store, action.productionId);
  if (!productionShape(production.meta).hasPages) throw refuse(`${production.meta.title} is not a graphic novel`);
  // Retirement is the flag, not the status: a retired chapter keeps the status it had (codex on PR 2246).
  const chapter = production.chapters.find((candidate) => candidate.id === action.chapter && candidate.retired !== true);
  if (!chapter) throw refuse(`${production.meta.title} has no chapter ${action.chapter}. Read get_production for its chapters.`);
  const stored = production.comicScripts?.find((entry) => entry.chapter === chapter.id);
  // Fenced on the script Arke read: an edit since is never written over, and a new chapter is named
  // as one so a guessed hash is told what to send.
  if (!stored && action.baseHash !== null) throw refuse(`${chapter.title} has no pages yet. Write them with baseHash null.`);
  if (stored && action.baseHash === null) throw refuse(`${chapter.title} already has pages. Name the baseHash get_production read for them.`);
  if (stored && stored.hash !== action.baseHash) throw refuse(`${chapter.title}'s pages changed since they were read. Read get_production again and redraft from them.`);
  const current = stored?.script;
  // A chapter is planned before it is drafted (SPEC-064 R-60, turn 254): the plan comes alone and is
  // kept by the author, and pages are written from a kept plan. The Ledger of Nights, drawn, went
  // straight from prose to pages, and its cuts left later lines leaning on what was cut.
  const planning = action.plan !== undefined;
  if (planning && action.pages.length > 0) throw refuse(`Send ${chapter.title}'s plan alone, with no pages. Write the pages once the author keeps it.`);
  if (!planning && action.pages.length === 0) throw refuse(`${chapter.title}'s draft has no pages. Send its plan alone, or its pages written from the kept plan.`);
  if (!planning && current?.plan === undefined) throw refuse(`${chapter.title} has no kept plan. Send its plan first, alone, with no pages; write the pages once the author keeps it.`);
  // Read as the action's own schema reads them, so a caller that skipped it still gets its defaults.
  const drafted = DraftComicPageSchema.array().safeParse(action.pages);
  if (!drafted.success) throw refuse(`${chapter.title}'s pages cannot be read: ${drafted.error.issues[0]?.message ?? "invalid"}`);
  // A plan leaves the chapter's pages as they are; pages keep the plan they were written from.
  // Each page takes the layout its panels fit (turn 256): one template for every page drew nine
  // panels into five. A page kept as it was keeps its layout, or its takes would go out of date.
  const before = new Map((current?.pages ?? []).map((page) => [page.id, page.layout]));
  const pages = planning ? current?.pages ?? [] : settleComicDraft(drafted.data, current?.pages ?? [])
    .map((page) => before.get(page.id) === page.layout ? page : { ...page, layout: fitLayout(page.layout, page.panels.length) });
  const unfinished = planning ? undefined : unfinishedLettering(pages);
  if (unfinished) throw refuse(`Page ${unfinished.page} has "${unfinished.text}", which ends in a comma: the prose's line with its tag cut. Letter it as a whole line, said or narrated.`);
  // Each cited passage must be a chapter there is; a pin with no version or hash takes the chapter's
  // as it stands, so a later edit to the prose is seen (as an episode's source is pinned).
  for (const page of pages) {
    for (const panel of page.panels) {
      const source = panel.source;
      if (!source) continue;
      const found = store.getBundle().productions.find((candidate) => candidate.meta.id === source.story)?.chapters.find((candidate) => candidate.id === source.chapter);
      if (!found) throw refuse(`A panel cites chapter ${source.chapter} of ${source.story}, which is not in this world.`);
      if (source.version === undefined) source.version = found.version ?? 1;
      if (source.hash === undefined && found.hash !== undefined && (found.version ?? 1) === source.version) source.hash = found.hash;
    }
  }
  const plan = action.plan ?? current?.plan;
  // People in the story need not have cast sheets (issue 2251). Keep their names in the
  // picture's description; reference fields can only name pictures the world actually owns.
  const sheets = new Set(store.getBundle().sheets.map((sheet) => sheet.id));
  for (const page of planning ? [] : pages) {
    for (const panel of page.panels) {
      const notes: string[] = [];
      const unknown = panel.characters.filter(id => !sheets.has(id));
      if (unknown.length > 0) notes.push(`Also present: ${unknown.join(", ")}.`);
      panel.characters = panel.characters.filter(id => sheets.has(id));
      if (panel.location && !sheets.has(panel.location)) {
        notes.push(`Setting: ${panel.location}.`);
        delete panel.location;
      }
      panel.lettering.forEach((item, index) => {
        if (item.speaker && !sheets.has(item.speaker)) {
          notes.push(`Lettering ${index + 1} is spoken by ${item.speaker}.`);
          delete item.speaker;
        }
      });
      if (notes.length > 0) panel.description = [panel.description, ...notes].join("\n");
    }
  }
  const parsed = ComicScriptSchema.safeParse({ version: current?.version ?? 1, pages, ...(plan ? { plan } : {}), ...(!planning && action.read ? { read: action.read } : {}) });
  if (!parsed.success) throw refuse(`${chapter.title}'s pages cannot be kept as drafted: ${[...new Set(parsed.error.issues.slice(0, 3).map((issue) => issue.message))].join("; ")}`);
  // One draft of a chapter at a time: a second would hide behind the first, and keeping either
  // would make the other stale.
  const path = `productions/${production.meta.id}/comic/${chapter.id}.json`;
  // A plan replaces a plan still waiting (turn 256c): Fix on one of its leans asks for the plan again.
  // Pages replace pages still waiting: Fix with Arke leaves the draft up while the author chooses what
  // to answer, and the redraft they then ask for takes its place. Plans and pages never replace each other.
  const waiting = waitingComicDraft(store, path);
  if (waiting && planning !== waiting.plan) {
    throw refuse(`A draft of ${chapter.title}'s pages is waiting. Keep or discard it in Pages first.`);
  }
  return parsed.data;
}

/** The comic draft of a chapter waiting in the gate, and whether it is a plan alone. */
function waitingComicDraft(store: WorldStore, path: string): { id: string; plan: boolean } | null {
  const staged = store.getBundle().proposals.find((entry) => entry.proposal.targets.some((target) => target.path === path));
  if (!staged) return null;
  const script = staged.comicScripts?.[path];
  return { id: staged.proposal.id, plan: script !== undefined && script.pages.length === 0 && script.plan !== undefined };
}

export async function stageWorldChatProductionAuthoredAction(
  store: WorldStore,
  gate: ProposalManager,
  intent: Pick<ConversationActionPrepareIntent, "actionId" | "conversationId">,
  payload: WorldChatProductionAuthoredAction,
  precondition?: WorldStatePrecondition,
): Promise<Proposal> {
  const production = requireProduction(store, payload.action.productionId);
  const context = proposalContext(intent);

  if (payload.kind === "world-chat-production-series") {
    const change = payload.action.change;
    if (change.operation === "create") {
      if (!productionShape(production.meta).isEpisodic) {
        throw refuse(`${production.meta.title} is not an episodic production`);
      }
      const existingSeries = store.getBundle().series.find((series) => series.seasons.includes(production.meta.id));
      if (existingSeries) {
        throw refuse(`${production.meta.title} already belongs to Series ${existingSeries.title}`);
      }
      if (change.seasons.some((id) => id !== production.meta.id)) {
        throw refuse("A new Series begins with the current production; other seasons join through their own metadata action.");
      }
      const seasons = [production.meta.id];
      requireProductionIds(store, seasons);
      const id = uniqueSlug(change.title, "series", [
        ...store.getBundle().series.map((series) => series.id),
        ...proposedTargetStems(store, /^series\/([^/]+)\.json$/),
      ]);
      const record = SeriesSchema.parse({
        id,
        version: 1,
        title: change.title,
        ...(change.engine !== undefined ? { engine: change.engine } : {}),
        ...(change.continuity !== undefined ? { continuity: change.continuity } : {}),
        seasons,
        created: store.now(),
        updated: store.now(),
      });
      return gate.stage({
        kind: "series-edit",
        summary: `New Series: ${record.title}`,
        ...context,
        targets: [{ path: `series/${record.id}.json`, content: `${JSON.stringify(record, null, 2)}\n` }],
      }, precondition);
    }
    const current = store.getBundle().series.find((series) => series.id === change.seriesId);
    if (!current) throw refuse(`series ${change.seriesId} is not in this world`);
    if (!current.seasons.includes(production.meta.id)) {
      throw refuse(`Series ${current.title} does not belong to ${production.meta.title}`);
    }
    if (change.changes.seasons) {
      requireProductionIds(store, change.changes.seasons);
      if (
        change.changes.seasons.length !== current.seasons.length ||
        new Set(change.changes.seasons).size !== change.changes.seasons.length ||
        change.changes.seasons.some((id) => !current.seasons.includes(id))
      ) throw refuse("Series ordering must contain every current season exactly once; association changes through production metadata.");
    }
    const record = SeriesSchema.parse(withoutCleared(current, {
      ...change.changes,
      updated: store.now(),
    }));
    return gate.stage({
      kind: "series-edit",
      summary: `Edit Series: ${current.title}`,
      ...context,
      targets: [{ path: `series/${current.id}.json`, content: `${JSON.stringify(record, null, 2)}\n` }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-overview" || payload.kind === "world-chat-production-prose-style") {
    const refused = bookAuthoringRefusal(production);
    if (refused) throw refuse(refused);
  }

  if (payload.kind === "world-chat-production-overview") {
    const current = production.story ?? { version: 1 };
    const record = StoryOverviewSchema.parse(withoutCleared(current, payload.action.changes));
    return gate.stage({
      kind: "story-overview",
      summary: `Story overview: ${production.meta.title}`,
      ...context,
      targets: [{
        path: `productions/${production.meta.id}/story.json`,
        content: `${JSON.stringify(record, null, 2)}\n`,
      }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-prose-style") {
    // The style the book is written in (turn 128): its own file beside the overview, with its own
    // version, so settling a sample never marks every chapter stale against the plan.
    const current = production.proseStyle ?? { version: 1 };
    const record = ProseStyleSchema.parse(withoutCleared(current, payload.action.changes));
    return gate.stage({
      kind: "prose-style",
      summary: `Prose style: ${production.meta.title}`,
      ...context,
      targets: [{
        path: `productions/${production.meta.id}/prose-style.json`,
        content: `${JSON.stringify(record, null, 2)}\n`,
      }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-episode-script") {
    const record = episodeScriptDraft(store, payload.action);
    if (record.blocks.some(b => "design" in b && b.design)) await store.ensureSchemaVersion(DRAMA_SOUND_DESIGN_SCHEMA_VERSION, "drama-sound-design");
    await keepAdaptedText(store, production.meta.id, record.blocks).catch(() => {});
    return gate.stage({
      kind: "episode-script",
      summary: `Episode ${record.episode} script: ${production.meta.title}`,
      ...context,
      targets: [{ path: `productions/${production.meta.id}/scripts/${episodeScriptFile(record.episode)}`, content: `${JSON.stringify(record, null, 2)}\n` }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-comic-script") {
    const record = comicScriptDraft(store, payload.action);
    const chapter = production.chapters.find((candidate) => candidate.id === payload.action.chapter)!;
    // The draft this one replaces goes first (turn 256c), so the chapter never holds two.
    const replaced = waitingComicDraft(store, `productions/${production.meta.id}/comic/${chapter.id}.json`);
    if (replaced) await gate.discard(replaced.id);
    // A build before drafted pages reads a comic-script proposal as an unknown kind, and one before
    // plans refuses a script that carries a plan or a read (turn 254).
    await store.ensureSchemaVersion((record.plan?.mysteries.length ?? 0) > 0 ? COMIC_USUAL_SCHEMA_VERSION : record.plan !== undefined || record.read !== undefined ? COMIC_PLAN_SCHEMA_VERSION : COMIC_ADAPTATION_SCHEMA_VERSION, "comic-script");
    return gate.stage({
      kind: "comic-script",
      summary: `${chapter.title} pages: ${production.meta.title}`,
      ...context,
      // Fenced on the script Arke read, not whatever is on disk when the gate runs: a save queued
      // between the check and the stage would otherwise be kept over (codex on PR 2246).
      targets: [{ path: `productions/${production.meta.id}/comic/${chapter.id}.json`, content: `${JSON.stringify(record, null, 2)}\n`, expectedBaseHash: payload.action.baseHash }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-season") {
    if (!productionShape(production.meta).isEpisodic) {
      throw refuse(`${production.meta.title} is not an episodic production`);
    }
    for (const arc of payload.action.changes.arcs ?? []) {
      requireEpisodeIds(production, [arc.setup, arc.turn, arc.payoff].filter((id): id is string => id !== undefined));
    }
    const current = production.season ?? { version: 1 };
    const record = SeasonSchema.parse(withoutCleared(current, payload.action.changes));
    return gate.stage({
      kind: "season-edit",
      summary: `Season: ${production.meta.title}`,
      ...context,
      targets: [{
        path: `productions/${production.meta.id}/season.json`,
        content: `${JSON.stringify(record, null, 2)}\n`,
      }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-episode") {
    const change = payload.action.change;
    if (!productionShape(production.meta).isEpisodic) {
      throw refuse(`${production.meta.title} is not an episodic production`);
    }
    if (change.operation === "create") {
      requireSceneIds(production, change.scenes);
      requireEpisodeReferences(production, change.linked, change.release?.thumbnailTakeId);
      const base = slugify(change.title).slice(0, 60) || "episode";
      const takenIds = new Set(production.episodes.map((episode) => episode.id));
      const takenStems = new Set([
        ...Object.values(production.episodeFiles),
        ...proposedTargetStems(store, new RegExp(`^productions/${production.meta.id}/episodes/([^/]+)\\.json$`)),
      ]);
      let id = `ep_${base}`;
      let stem = base;
      for (let n = 2; takenIds.has(id) || takenStems.has(stem); n++) {
        id = `ep_${base}-${n}`;
        stem = `${base}-${n}`;
      }
      const orders = production.episodes.map((episode) => episode.order);
      // Distinct pending files can all be accepted, so each also reserves its place in the season.
      for (const staged of store.getBundle().proposals) {
        for (const target of staged.proposal.targets) {
          if (target.baseHash !== null || !target.path.startsWith(`productions/${production.meta.id}/episodes/`)) continue;
          const raw = await readFile(toExtendedLength(join(store.dir, ".proposals", staged.proposal.id, fromPortable(target.path))), "utf8");
          orders.push(EpisodeSchema.parse(JSON.parse(raw)).order);
        }
      }
      const record = EpisodeSchema.parse({
        id,
        version: 1,
        order: change.order ?? Math.max(0, ...orders) + 1,
        title: change.title,
        ...(change.promise !== undefined ? { promise: change.promise } : {}),
        scenes: change.scenes,
        ...(change.linked !== undefined ? { linked: change.linked } : {}),
        ...(change.release !== undefined ? { release: change.release } : {}),
      });
      return gate.stage({
        kind: "episode-edit",
        summary: `New episode: ${record.title}`,
        ...context,
        targets: [{
          path: `productions/${production.meta.id}/episodes/${stem}.json`,
          content: `${JSON.stringify(record, null, 2)}\n`,
        }],
      }, precondition);
    }
    const current = production.episodes.find((episode) => episode.id === change.episodeId);
    const stem = production.episodeFiles[change.episodeId];
    if (!current || !stem) throw refuse(`episode ${change.episodeId} is not in ${production.meta.id}`);
    if (change.changes.scenes) requireSceneIds(production, change.changes.scenes);
    requireEpisodeReferences(production, change.changes.linked, change.changes.release?.thumbnailTakeId);
    const record = EpisodeSchema.parse(withoutCleared(current, change.changes));
    return gate.stage({
      kind: "episode-edit",
      summary: `Edit episode: ${current.title}`,
      ...context,
      targets: [{
        path: `productions/${production.meta.id}/episodes/${stem}.json`,
        content: `${JSON.stringify(record, null, 2)}\n`,
      }],
    }, precondition);
  }

  if (payload.kind === "world-chat-production-chapter") {
    if (!productionShape(production.meta).hasChapters) {
      throw refuse(`${production.meta.title} does not use chapters`);
    }
    const change = payload.action.change;
    if (change.operation === "outline") {
      const chapterTargets = new RegExp(`^productions/${production.meta.id}/chapters/([^/]+)\\.md$`);
      const onDisk = await readdir(toExtendedLength(join(store.dir, "productions", production.meta.id, "chapters"))).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [] as string[];
        throw error;
      });
      const taken = [...production.chapters.flatMap((chapter) => [chapter.id, chapter.file]),
        ...onDisk.filter((name) => name.toLowerCase().endsWith(".md")).map((name) => name.slice(0, -3)),
        ...proposedTargetStems(store, chapterTargets)];
      let rank = await highestChapterRank(store, production.meta.id, production.chapters.map((chapter) => chapter.file));
      // Pending chapter files reserve their ranks as well as their names, just as episodes do.
      for (const staged of store.getBundle().proposals) {
        for (const target of staged.proposal.targets) {
          if (!chapterTargets.test(target.path)) continue;
          const raw = await readFile(toExtendedLength(join(store.dir, ".proposals", staged.proposal.id, fromPortable(target.path))), "utf8");
          const chapter = ChapterFrontmatterSchema.parse(MarkdownFile.parse(raw).data);
          rank = Math.max(rank, chapter.order ?? chapter.number ?? 0);
        }
      }
      const unmatched: string[] = [];
      const targets = change.chapters.map((chapter, index) => {
        const pov = resolveViewpointCharacter(store, production.meta.id, chapter.viewpointCharacter);
        if (chapter.viewpointCharacter !== undefined && !pov) unmatched.push(`chapter ${index + 1}`);
        const stem = uniqueSlug(chapter.title, "chapter", taken);
        taken.push(stem);
        const doc = MarkdownFile.create({
          id: stem, title: chapter.title, order: rank + index + 1, status: "planned", version: 1, words: 0,
          synopsis: chapter.synopsis, ...(pov ? { pov } : {}),
          ...(chapter.when ? { when: chapter.when } : {}),
          created: store.now().slice(0, 10), updated: store.now().slice(0, 10),
        }, "");
        ChapterFrontmatterSchema.parse(doc.data);
        return { path: `productions/${production.meta.id}/chapters/${stem}.md`, content: doc.serialize(), expectedBaseHash: null };
      });
      const summary = `Plan ${targets.length} chapters` + (unmatched.length
        ? ` — viewpoint character left unset for ${unmatched.join(", ")}: no unique character matched.` : "");
      return gate.stage({ kind: "chapter-draft", summary, ...context, targets }, precondition);
    }
    if (change.operation === "create") {
      requireDraws(store, change.draws);
      const pov = resolveViewpointCharacter(store, production.meta.id, change.viewpointCharacter);
      const stem = uniqueSlug(change.title, "chapter", [
        ...production.chapters.map((chapter) => chapter.file),
        ...proposedTargetStems(store, new RegExp(`^productions/${production.meta.id}/chapters/([^/]+)\\.md$`)),
      ]);
      const body = change.body;
      const doc = MarkdownFile.create({
        id: stem,
        title: change.title,
        order: change.order,
        status: change.status,
        version: 1,
        words: body.trim() === "" ? 0 : body.trim().split(/\s+/).length,
        ...(change.draws ? { draws: change.draws } : {}),
        // The plan and what the draft implied ride with it (turn 127); the overview version the
        // draft was written against is stamped here, by the coordinator, never by the client.
        ...(change.synopsis !== undefined && change.synopsis !== "" ? { synopsis: change.synopsis } : {}),
        ...(pov ? { pov } : {}),
        ...(change.when !== undefined && change.when !== "" ? { when: change.when } : {}),
        ...(change.implies !== undefined && change.implies.length > 0 ? { implies: withImpliedIds(change.implies) } : {}),
        ...(body.trim() !== "" && production.story ? { draftedAgainst: production.story.version } : {}),
        created: store.now().slice(0, 10),
        updated: store.now().slice(0, 10),
      }, body);
      ChapterFrontmatterSchema.parse(doc.data);
      return gate.stage({
        kind: "chapter-draft",
        summary: `New chapter: ${change.title}` + (change.viewpointCharacter !== undefined && !pov
          ? " — viewpoint character left unset: no unique character matched." : ""),
        ...context,
        targets: [{ path: `productions/${production.meta.id}/chapters/${stem}.md`, content: doc.serialize() }],
      }, precondition);
    }
    const chapter = production.chapters.find((candidate) =>
      candidate.id === change.chapterId || candidate.file === change.chapterId);
    if (!chapter) throw refuse(`chapter ${change.chapterId} is not in ${production.meta.id}`);
    requireDraws(store, change.changes.draws);
    const pov = resolveChapterViewpointEdit(store, production.meta.id, change.changes.viewpointCharacter);
    const path = `productions/${production.meta.id}/chapters/${chapter.file}.md`;
    const doc = MarkdownFile.parse(await readLive(store, path));
    const changes = change.changes;
    /*
     * A revision is a passage, never a chapter (turn 128). The one span it names is replaced in
     * the live body here, so the staged file is the whole chapter with one change and the card
     * can say exactly that. It is not a draft: the words are restamped, the overview version the
     * chapter was drafted against is not.
     */
    const body = changes.passage === undefined
      ? changes.body
      : replacePassage(doc.body, changes.passage, `chapter ${String(chapter.order).padStart(2, "0")}`);
    const status = changes.status ?? (doc.data["status"] === "outlined" && changes.body !== undefined &&
      changes.body.trim() !== "" && changes.body.trim() !== doc.body.trim() ? "drafted" : undefined);
    doc.setData({
      ...(changes.title !== undefined ? { title: changes.title } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(changes.draws !== undefined ? { draws: changes.draws ?? undefined } : {}),
      ...(changes.synopsis !== undefined ? { synopsis: changes.synopsis || undefined } : {}),
      ...(changes.viewpointCharacter !== undefined ? { pov } : {}),
      ...(changes.when !== undefined ? { when: changes.when || undefined } : {}),
      ...(changes.implies !== undefined ? { implies: changes.implies && changes.implies.length > 0 ? withImpliedIds(changes.implies) : undefined } : {}),
      ...(body !== undefined ? { words: countWords(body) } : {}),
      // A new draft is against the overview as it is now; a plan edit alone restamps nothing.
      ...(changes.body !== undefined && changes.body.trim() !== "" && production.story ? { draftedAgainst: production.story.version } : {}),
    });
    // Cleared fields are dropped, not left as nulls the read schema would refuse.
    for (const key of ["draws", "synopsis", "pov", "when", "implies"] as const) if (doc.data[key] === undefined) delete doc.data[key];
    if (body !== undefined) doc.setBody(body);
    ChapterFrontmatterSchema.parse(doc.data);
    // The gesture says a passage was revised (codex, round two): the card and the manuscript draw
    // a passage only when the action was one, never from a common head and tail alone — a whole
    // chapter recast between an untouched opening and closing is a draft, and is said to be.
    return gate.stage({
      kind: "chapter-draft",
      summary: changes.passage === undefined ? `Edit chapter: ${chapter.title}` : `Revise a passage: ${chapter.title}`,
      ...(changes.passage === undefined ? context : { ...context, origin: { ...context.origin, gesture: "passage-revision" } }),
      targets: [{ path, content: doc.serialize() }],
    }, precondition);
  }

  const change = payload.action.change;
  if (!productionShape(production.meta).hasScenes) {
    throw refuse(`${production.meta.title} does not use scenes`);
  }
  if (change.operation === "create") {
    requireSceneLocation(store, change.inherits?.location);
    const episode = change.episodeId === undefined
      ? undefined
      : production.episodes.find((candidate) => candidate.id === change.episodeId);
    const episodeStem = episode ? production.episodeFiles[episode.id] : undefined;
    if (change.episodeId !== undefined && (!episode || !episodeStem)) {
      throw refuse(`episode ${change.episodeId} is not in ${production.meta.id}`);
    }
    const claimedStems = proposedTargetStems(
      store,
      new RegExp(`^productions/${production.meta.id}/scenes/([^/]+)\\.json$`),
    );
    const base = slugify(change.title).slice(0, 40) || "scene";
    const ids = new Set(production.scenes.map((scene) => scene.id));
    const stems = new Set([...Object.values(production.sceneFiles), ...claimedStems]);
    let id = `sc_${base}`;
    let stem = base;
    for (let n = 2; ids.has(id) || stems.has(stem); n++) {
      id = `sc_${base}-${n}`;
      stem = `${base}-${n}`;
    }
    const number = production.scenes.reduce((highest, scene) => Math.max(highest, scene.number), 0) + claimedStems.length + 1;
    const record = SceneRecordSchema.parse({
      ...newGraphScene({
        id,
        number,
        order: number,
        slug: stem,
        title: change.title,
        status: change.status,
        version: 1,
      }),
      ...(change.synopsis !== undefined ? { synopsis: change.synopsis } : {}),
      ...(change.inherits !== undefined ? { inherits: change.inherits } : {}),
      ...(change.defaults !== undefined ? { defaults: change.defaults } : {}),
      ...(change.scriptBlocks !== undefined ? { script: { blocks: change.scriptBlocks } } : {}),
    });
    const targets = [{
      path: `productions/${production.meta.id}/scenes/${stem}.json`,
      content: `${JSON.stringify(record, null, 2)}\n`,
    }];
    if (episode && episodeStem) {
      targets.push({
        path: `productions/${production.meta.id}/episodes/${episodeStem}.json`,
        content: `${JSON.stringify(EpisodeSchema.parse({
          ...episode,
          scenes: [...episode.scenes.filter((sceneId) => sceneId !== id), id],
        }), null, 2)}\n`,
      });
    }
    return gate.stage({
      kind: "scene-edit",
      summary: `New scene: ${change.title}`,
      ...context,
      targets,
    }, precondition);
  }
  const current = production.scenes.find((scene) => scene.id === change.sceneId);
  const stem = production.sceneFiles[change.sceneId];
  if (!current || !stem) throw refuse(`scene ${change.sceneId} is not in ${production.meta.id}`);
  const graph = isGraphScene(current) ? current : migrateLegacyScene(current);
  if (change.operation === "edit") requireSceneLocation(store, change.changes.inherits?.location);
  if (change.operation === "replace-script") {
    const oldBlocks = graph.script?.blocks ?? [];
    const oldIds = new Set(oldBlocks.map((block) => block.id));
    const nextIds = new Set(change.blocks.map((block) => block.id));
    for (const block of change.blocks) {
      if (oldIds.has(block.id)) continue;
      const reminted = oldBlocks.find((existing) =>
        existing.kind === block.kind && existing.speaker === block.speaker && existing.text === block.text);
      if (reminted) {
        throw refuse(`unchanged script block ${reminted.id} must keep its stable id`);
      }
    }
    for (const [index, oldBlock] of oldBlocks.entries()) {
      const nextBlock = change.blocks[index];
      if (
        nextBlock &&
        !nextIds.has(oldBlock.id) &&
        !oldIds.has(nextBlock.id) &&
        nextBlock.kind === oldBlock.kind &&
        nextBlock.speaker === oldBlock.speaker
      ) throw refuse(`edited script block ${oldBlock.id} must keep its stable id`);
    }
  }
  // An adaptation's Score rides with its script (epic 3511 slice 8): what the new script no longer
  // holds is let go of, and the card's patch is written over the new blocks, refused by the line.
  let score = graph.score;
  if (change.operation === "replace-script") {
    const kept = new Set(change.blocks.map((block) => block.id));
    score = scoreWithin(score, kept);
    if (change.score !== undefined) {
      try { score = applyScorePatch(score, change.score, change.blocks.map((block) => block.id)); }
      catch (error) { if (error instanceof ScorePatchRefused) throw refuse(error.reasons.join("; ")); throw error; }
    }
  }
  const { score: _was, ...unscored } = graph;
  const record = change.operation === "replace-script"
    ? SceneRecordSchema.parse({ ...unscored, ...(score === undefined ? {} : { score }), script: { blocks: change.blocks } })
    : SceneRecordSchema.parse(withoutCleared(graph, sceneEditChanges(graph, change.changes)));
  return gate.stage({
    kind: "scene-edit",
    summary: change.operation === "replace-script" ? `Scene script: ${current.title}` : `Edit scene: ${current.title}`,
    ...context,
    targets: [{
      path: `productions/${production.meta.id}/scenes/${stem}.json`,
      content: `${JSON.stringify(record, null, 2)}\n`,
    }],
  }, precondition);
}
