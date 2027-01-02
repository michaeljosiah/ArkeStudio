import { createHmac, timingSafeEqual } from "node:crypto";
import { dramaSoundRows } from "./drama-sound-reads.js";
import { currentTakeLook, type TakeLookKits, type TakeLookRecord } from "@arke-studio/contracts";
import {
  placedShotWindows,
  scriptCoverageDigests,
  isSceneBed,
  currentTakeChecks,
  cutChecks, cutChecksCount, CUT_CHECK_NAMES, type ProductionTimeline,
  migrateLegacyCut,
  deriveProductionReadiness,
  episodeScriptFile,
  productionShape,
  EMPTY_MUSIC_RECORD,
  FrameRunIdSchema,
  CandidateIdSchema,
  PropIdSchema,
  ArtifactIdSchema,
  SceneIdSchema,
  ShotIdSchema,
  SlugSchema,
  STAGED_REFERENCE_KEY,
  bodyReferenceLook,
  isWorldImagePath,
  orderedShots,
  packBoards,
  packShotsFor,
  resolveCast,
  DEFAULT_SHOT_SEC,
  canonicalSceneFlow,
  chapterParagraphs,
  chapterCalled,
  isGraphScene,
  productionFrameRate,
  seedFirstPictureTimeline,
  seedSpinePictureTimeline,
  shotCast,
  shotPlaceId,
  sortScenes,
  spineTimelineFingerprint,
  storyShotFrames,
  storyTimelineFingerprint,
  summariseVoices,
  pictureJoins, transitionStill, maxCrossfadeFrames,
  type ArkeReadRequirement,
  type ArkeReadTarget,
  type ArkeTargetReadPage,
  type ArkeTargetReadTool,
  type AudioRightsEvent,
  type ChapterVoices,
  type ChapterSummary,
  type Job,
  type ProductionBundle,
  type CharacterLook,
  type ReferenceKit,
  type ReviewDecision,
  type SceneRecord,
  type Sheet,
  type Take,
  type WorldBundle,
  ArkeVersionTargetSchema,
  type ArkeVersionTarget,
  type VoiceCandidate,
  type WorldChangeCandidate,
  type CandidateGroup,
  proposedSectionLabel,
  type SongSectionsResult,
} from "@arke-studio/contracts";
import { conversationActionDigest } from "../arke-actions/digest.js";
import type { QueryLease } from "./lease.js";
import type { DispatchPlanReadRecord } from "../productions/plans.js";
import { isBackingPass } from "../takes/review.js";
import { scriptAgainstChapter, type BookLine, type ScriptAgainstChapter } from "../productions/script-against-chapter.js";

import { audioCutReadRows, editorRequestReadRows, performanceReadRows, voiceSampleReadRows, productionReadFence, type ProductionReadRow } from "./production-reads.js";
import { effectReadRows } from "./effect-proposal-reads.js";
import { placePlanReadRows, placePlanTargetId } from "./place-plan-read.js";
import { sceneSoundRows, sceneSoundTargetId } from "./scene-sound-read.js";
import { animaticRows, animaticTargetId, takeScoreTarget } from "./animatic-read.js";
import { InspectTakeSchema, topviewReturnReview, ulid } from "@arke-studio/contracts";
import type { inspectTakeScore } from "../productions/take-request.js";
export { placePlanTargetId, placePlanFence } from "./place-plan-read.js";
import { sha256 } from "../world/text-files.js";
import { productionTakeImageSources } from "./production-take-images.js";
import { versionTargetId, type VersionRow } from "./version-history.js";

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 20;
const TEXT_CHUNK_CHARS = 4_000;
/**
 * How much of a page's items, as the pretty-printed JSON the agent is handed, a read returns before
 * it stops at a cursor (issue 3214). The row limit alone let a full chapter read put metadata, the
 * continuity record and the cast lines ahead of 4,000-character prose chunks: a 20-row page of Iwo
 * Road passed 80 KB, the harness did not pass it on whole (Claude Code takes an MCP result of up to
 * about 25,000 tokens), and Arke was left to say part of the narration had gone missing. Pretty JSON
 * of prose and records runs at three to four characters a token, so 32,000 characters is roughly
 * 8,000 to 11,000 tokens: under half the cap even for text that tokenises at two characters a token,
 * with room left for the citation block, and close to the eight prose chunks a default page held.
 */
export const TARGET_READ_PAGE_CHARS = 32_000;
/** Inventory pages stay tighter: their records were split for exactly this before every read had a budget. */
const INVENTORY_PAGE_CHARS = 12_000;

interface Row {
  readonly key: string;
  readonly value: unknown;
}

interface CursorPayload {
  readonly version: 1;
  readonly runId: string;
  readonly requirement: ArkeReadRequirement;
  readonly targetId: string;
  readonly fence: string;
  readonly after: string;
}

export interface ArkeExportReadRecord {
  readonly id: string;
  readonly worldId: string;
  readonly productionId?: string;
  readonly episodeId?: string;
  readonly status: "running" | "done" | "cancelled" | "failed";
  readonly percent?: number;
  readonly output?: string | null;
  readonly error?: string | null;
  readonly createdAt?: string;
  readonly sourceFingerprint?: string;
  readonly filmDelivery?: import("@arke-studio/contracts").FilmDeliveryReview;
  readonly deliveryKind?: "video" | "manuscript" | "interactive" | "audiobook-video";
  /**
   * How big a finished film is (issue 3354), for the Made list a reload or a restart replays. It is
   * not part of what Arke reads: `safeExportRecord` names its fields, so the signed reads are unchanged.
   */
  readonly bytes?: number;
}

export interface TargetReadDeps {
  readonly inspectTake?: (message: Parameters<typeof inspectTakeScore>[1]) => ReturnType<typeof inspectTakeScore>;
  readonly getCutRepeatRows?: (lease: QueryLease, productionId: string, revision: number, block: number, pictureFingerprint?: string) => Promise<ProductionReadRow[]>;
  /** Changes on a scan that can affect the timeline projection. Mutable callers omit it. */
  readonly timelineReadGeneration?: () => object | undefined;
  readonly getVersions?: (target: ArkeVersionTarget) => Promise<readonly VersionRow[]>;
  readonly getConversationDrafts?: (lease: QueryLease) => Promise<Pick<import("@arke-studio/contracts").WorldChatLoaded, "candidates" | "groups">>;
  readonly getAudioStudio?: (productionId: string, chapterFile: string) => Promise<import("@arke-studio/contracts").AudioStudioSnapshot>;
  readonly getBenchRows?: (sessionId?: string) => readonly ProductionReadRow[];
  readonly getGenerationRouteRows?: () => readonly ProductionReadRow[];
  readonly getVoiceCatalogue?: () => Promise<readonly VoiceCandidate[]>;
  readonly getAudioRights?: () => Promise<readonly AudioRightsEvent[]>;
  readonly getFrameRunRows?: (productionId: string) => readonly ProductionReadRow[] | Promise<readonly ProductionReadRow[]>;
  readonly getBuildItems?: () => readonly ArkeBuildItemRead[];
  readonly getPlans?: (productionId: string) => Promise<readonly DispatchPlanReadRecord[]>;
  readonly getJobs?: () => readonly Job[];
  readonly getExports?: () => readonly ArkeExportReadRecord[] | Promise<readonly ArkeExportReadRecord[]>;
  readonly getChapterBody?: (productionId: string, chapterFile: string) => Promise<string | null>;
  /** The continuity record beside a chapter (turn 129), so an ask can be answered from the record rather than the whole prose. */
  readonly getChapterContinuity?: (productionId: string, chapterFile: string) => Promise<import("@arke-studio/contracts").ChapterContinuity | null>;
  /** The cast of lines beside a chapter (turn 130), so who speaks can be answered from the record. */
  readonly getChapterVoices?: (productionId: string, chapterFile: string) => Promise<import("@arke-studio/contracts").ChapterVoices | null>;
  /** The beats a chapter was grouped by for its audiobook (design turn 201), the units an adaptation judges (SPEC-052 R-17). */
  readonly getChapterBeats?: (productionId: string, chapterFile: string) => Promise<readonly import("@arke-studio/contracts").AudiobookBeat[] | null>;
  /** Where the chapter's audiobook reading goes quiet and breathy, beside its direction (SPEC-047 R-196). */
  readonly getChapterQuiet?: (productionId: string, chapterFile: string) => Promise<import("../productions/audiobook-quiet.js").AudiobookQuietRead>;
  /** The production's song as the Studio measures it (issue 3099): its tempo and where it changes, for get_spine. */
  readonly getSongSections?: (productionId: string) => Promise<SongSectionsResult>;
  /** The production's video route, its clip cap and sheet panel count, so get_scene_boards can show the boards it packs. */
  readonly getBoardLimits?: (productionId: string) => Promise<BoardLimits | null>;
}
export interface BoardLimits { readonly model: string; readonly capSec: number; readonly panelCap?: number | undefined }
export interface ArkeBuildItemRead { readonly key: string; readonly kind: string; readonly subject: string; readonly state: string; readonly detail: string | null }
export const buildItemsFence = (items: readonly ArkeBuildItemRead[]) => conversationActionDigest(items);

export interface TargetReadOutcome {
  readonly result: ArkeTargetReadPage;
  readonly status: "complete" | "empty";
}

export class TargetReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TargetReadError";
  }
}

const padded = (value: number): string => String(value).padStart(10, "0");
export const productionReadinessFence = (readiness: ReturnType<typeof deriveProductionReadiness> | null) => conversationActionDigest(readiness);

function target(requirement: ArkeReadRequirement, id: string): ArkeReadTarget {
  return { requirement, id };
}

export const sceneTargetId = (productionId: string, sceneId: string): string =>
  `${productionId}:${sceneId}`;

export const sceneScriptTargetId = (productionId: string, sceneId: string): string =>
  `${sceneTargetId(productionId, sceneId)}:script`;

function fence(value: unknown, version?: string | number): string {
  const digest = conversationActionDigest(value);
  return version === undefined ? digest : `${typeof version === "number" ? `v${version}` : version}:${digest}`;
}

export function conversationCandidateRecord(candidate: WorldChangeCandidate, groups: readonly CandidateGroup[]) {
  return { candidate, groups: groups.filter(group => group.conversationId === candidate.conversationId && group.members.some(member => member.candidateId === candidate.id)) };
}

export const conversationCandidateFence = (candidate: WorldChangeCandidate, groups: readonly CandidateGroup[]) =>
  fence(conversationCandidateRecord(candidate, groups));

/** Shared with whole-target guards, so "current" means exactly what retrieval signed. */
export function sceneScriptFence(production: ProductionBundle | undefined, sceneId: string): string {
  const scene = production?.scenes.find((entry) => entry.id === sceneId);
  return fence(scene?.script?.blocks ?? [], scene ? scene.version : "absent");
}

/**
 * A scene's script held to a chapter (issue 3509): `production:scene:against:book:chapter`, fenced on
 * the script and the chapter both, so a card that cites it is checked again as get_scene_script's
 * and get_chapter's are. Its own suffix, so it never stands for the script's read.
 */
export const SCRIPT_AGAINST_CHAPTER_SUFFIX = "against";
export const scriptAgainstChapterTargetId = (productionId: string, sceneId: string, bookId: string, chapterId: string): string =>
  `${sceneTargetId(productionId, sceneId)}:${SCRIPT_AGAINST_CHAPTER_SUFFIX}:${bookId}:${chapterId}`;
export function scriptAgainstChapterFence(bundle: WorldBundle, productionId: string, sceneId: string, bookId: string, chapterId: string): string {
  return fence({ script: sceneScriptFence(productionOf(bundle, productionId), sceneId), chapter: chapterFence(productionOf(bundle, bookId), chapterId) });
}

/**
 * The look as its own record holds it, not the facts the scan counts around it (issue 3187).
 * `reach` counts every picture, kit, production and accepted take in the world, and `overrides`
 * repeats the style each kit and production carries, so a frame landing from a run moved this
 * fence while the look stood at its version, and every card that had read the look went stale on
 * Approve with nothing it read changed. A card that depends on one of those reads it from its own
 * authority and is fenced there. The read still shows them.
 */
export function artDirectionFence(bundle: WorldBundle): string {
  const { reach: _reach, overrides: _overrides, ...look } = bundle.artDirection;
  return fence(look, look.version);
}

export function worldMetadataFence(bundle: WorldBundle): string {
  return fence(bundle.meta, bundle.meta.updated);
}

export function canonFence(bundle: WorldBundle): string {
  return fence(bundle.canon, bundle.meta.canonRevision);
}

export function sheetsFence(bundle: WorldBundle): string {
  return fence(bundle.sheets);
}

export function referencesFence(bundle: WorldBundle, propId?: string): string {
  if (propId) return fence(bundle.props.find(prop => prop.id === propId) ?? null);
  return fence({
    props: bundle.props,
    kits: bundle.referenceKits,
    takes: bundle.referenceTakes,
    reviews: bundle.referenceReviews,
    candidates: bundle.referenceCandidates,
    keyArtCandidates: bundle.keyArtCandidates,
    masterLookCandidates: bundle.masterLookCandidates,
    staged: bundle.stagedReferences,
  });
}

/** The target of a read of one sheet's kit, beside a prop's `prop:<id>`; never a world id, which has no colon. */
export const REFERENCE_KIT_TARGET_PREFIX = "sheet:";
export const referenceKitTargetId = (sheetId: string): string => `${REFERENCE_KIT_TARGET_PREFIX}${sheetId}`;

/** The sheet a staged picture's surface key is for (`look--ife`); none for a world surface or a key no surface makes. */
function stagedReferenceSheet(key: string): string | undefined {
  return STAGED_REFERENCE_KEY.exec(key)?.[2]?.slice(2);
}

/**
 * One sheet's share of the reference library (issue 3295, SPEC-041 R-117): its kit, the takes made
 * for it, the reviews of those takes, its previews and the pictures staged for its surfaces. These
 * are the records the whole library's read and fence cover, kept to the one sheet, so a read of the
 * kit misses nothing about that kit the whole read would have shown.
 */
function referenceKitRecords(bundle: WorldBundle, sheetId: string) {
  const takes = bundle.referenceTakes.filter((take) => take.reference?.sheetId === sheetId).sort((a, b) => a.id.localeCompare(b.id));
  const made = new Set(takes.map((take) => take.id));
  return {
    kit: bundle.referenceKits.find((kit) => kit.sheetId === sheetId) ?? null,
    takes,
    // Each keeps its place in the shared review log, which is what the whole read keys it by.
    reviews: bundle.referenceReviews.flatMap((review, index) => made.has(review.takeId) ? [{ review, index }] : []),
    candidates: bundle.referenceCandidates[sheetId] ?? [],
    staged: Object.entries(bundle.stagedReferences)
      .filter(([key]) => stagedReferenceSheet(key) === sheetId)
      .sort(([a], [b]) => a.localeCompare(b)),
  };
}

/**
 * The fence of one kit's read (SPEC-041 R-119): a change to that kit stales it, and a change to any
 * other kit, a prop or a world picture does not. Shared with the check of a cited read, so "current"
 * means exactly what retrieval signed.
 */
export function referenceKitFence(bundle: WorldBundle, sheetId: string): string {
  const { kit, takes, reviews, candidates, staged } = referenceKitRecords(bundle, sheetId);
  return fence({ kit, takes, reviews: reviews.map((entry) => entry.review), candidates, staged });
}

/** What view_image takes for a picture, or nothing for a file that is not one (a voice sample). */
const viewImageOf = (file: string) => isWorldImagePath(file) ? { viewImage: { kind: "reference" as const, file } } : {};

/**
 * Every picture a kit records, ready for view_image, each saying what it is (issue 3295, SPEC-041
 * R-120). A kit names its files inside its own folder, so a read that handed over the record alone
 * left the path to be worked out, and asked to set Ife's "Gold on gold" look beside her sheet, Arke
 * could not open the look. Given first, so a page shows them before the kit's long record; they are
 * worked out from the records the fence covers, so they need no fence of their own.
 */
function kitPictureRows(kit: ReferenceKit): Row[] {
  const rows: Row[] = [];
  const listed = new Set<string>();
  const add = (file: string | undefined, label: string) => {
    const path = file === undefined ? undefined : `references/${kit.sheetId}/${file}`;
    if (path === undefined || !isWorldImagePath(path) || listed.has(path)) return;
    listed.add(path);
    rows.push({ key: `picture:${padded(rows.length)}`, value: { kind: "picture", label, viewImage: { kind: "reference", file: path } } });
  };
  // The body reference is said on its picture (issue 3473): the kit's record names it by id, and
  // the picture is what Arke opens to see the figure a new look will be drawn with.
  const body = bodyReferenceLook(kit);
  const look = (entry: CharacterLook) => `Look ${entry.name ? `"${entry.name}" ` : ""}(${entry.kind}, ${entry.id}${entry.id === body?.id ? ", body reference" : ""})`;
  add(kit.mainPhoto?.file, "Main photo");
  add(kit.anchor, "Anchor");
  for (const entry of kit.looks ?? []) {
    add(entry.file, look(entry));
    add(entry.closeFile, `${look(entry)}, close view`);
  }
  for (const view of kit.locationViews ?? []) {
    add(view.file, `View "${view.name}" (${view.id}${view.id === kit.establishingViewId ? ", establishing" : ""}${view.status === "superseded" ? ", superseded" : ""})`);
  }
  for (const compilation of kit.compilations) {
    add(compilation.file, `Sheet (${compilation.format}${compilation.file === kit.designatedCompilation ? ", designated" : ""}${compilation.accepted ? "" : ", not accepted"})`);
  }
  add(kit.designatedCompilation, "Sheet (designated)");
  for (const tile of kit.tiles) add(tile.file, `Tile ${tile.angle}${tile.name ? ` "${tile.name}"` : ""} (${tile.status})`);
  // An earlier face a look or a sheet was made from, where it is not the main photo above.
  for (const entry of kit.looks ?? []) add(entry.mainFile, `${look(entry)}, the main photo it was made from`);
  for (const compilation of kit.compilations) add(compilation.anchorFile, `Sheet (${compilation.format}), the main photo it was made from`);
  return rows;
}

/** One kit's rows, shaped as the whole library's rows are, with a copyable view_image source on each picture. */
function referenceKitRows(bundle: WorldBundle, sheetId: string): Row[] {
  const { kit, takes, reviews, candidates, staged } = referenceKitRecords(bundle, sheetId);
  return [
    ...(kit ? [...kitPictureRows(kit), { key: `kit:${sheetId}`, value: { kind: "kit", kit } }] : []),
    ...takes.map((take) => ({ key: `take:${take.id}`, value: { kind: "take", take,
      ...(take.media ? viewImageOf(`references/${sheetId}/takes/${take.id}/${take.media}`) : {}) } })),
    ...reviews.map(({ review, index }) => ({ key: `review:${review.ts}:${padded(index)}`, value: { kind: "review", review } })),
    ...candidates.map((file, index) => ({
      key: `candidate:${sheetId}:${padded(index)}`,
      value: { kind: "reference-candidate", sheetId, candidateIndex: index + 1, file, ...viewImageOf(file) },
    })),
    ...staged.map(([key, file]) => ({ key: `staged-reference:${key}`, value: { kind: "staged-reference", key, file, ...viewImageOf(file) } })),
  ];
}

// Keep the receipt under the semantic ID length limit even for a forty-scene edit.
export const assemblyTargetId = (productionId: string, sceneIds: readonly string[]) =>
  "assembly:" + conversationActionDigest({ productionId, sceneIds });

export function artifactsFence(bundle: WorldBundle, artifactId?: string): string {
  return fence(artifactId ? bundle.artifacts.find(artifact => artifact.id === artifactId) ?? null : bundle.artifacts);
}

/** What a page's items come to in the pretty-printed JSON the agent is handed. */
const pageChars = (rows: readonly Row[]): number => JSON.stringify({ items: rows.map(row => row.value) }, null, 2).length;

/** Large records remain exact, but cannot bury the next cursor beyond a tool output limit. */
function splitRows(rows: readonly Row[], tooLarge: (row: Row) => boolean): Row[] {
  return rows.flatMap(row => {
    if (!tooLarge(row)) return [row];
    const text = JSON.stringify(row.value);
    const parts = Math.ceil(text.length / TEXT_CHUNK_CHARS);
    return Array.from({ length: parts }, (_, part) => ({ key: `${row.key}:part:${padded(part)}`,
      value: { kind: "record-chunk", recordKey: row.key, part: part + 1, parts, text: text.slice(part * TEXT_CHUNK_CHARS, (part + 1) * TEXT_CHUNK_CHARS) } }));
  });
}

/** Inventory sidecars are split whenever they pass a text chunk, as they always were. */
const inventoryRows = (rows: readonly Row[]): Row[] => splitRows(rows, row => JSON.stringify(row.value, null, 2).length > TEXT_CHUNK_CHARS);

/**
 * Any other read keeps its records whole, and splits only one that could not fit a page on its own
 * (issue 3214): a page always takes its first row, so without this one long character sheet would
 * still be a page past the budget. Paged by rows alone, list_sheets sent 82 KB in one page, and
 * OpenCode saved it to a file and showed the model only a preview.
 */
const pageableRows = (rows: readonly Row[]): Row[] => splitRows(rows, row => pageChars([row]) > TARGET_READ_PAGE_CHARS);

export function voicesFence(bundle: WorldBundle): string {
  return fence({
    cloned: bundle.clonedVoices,
    assignments: bundle.sheets
      .filter((sheet) => sheet.voice !== undefined)
      .map((sheet) => ({ sheetId: sheet.id, version: sheet.version, voice: sheet.voice })),
  });
}

export function jobsFence(jobs: readonly Job[], worldId: string, productionId?: string): string {
  return fence(jobs
    .filter((job) => job.worldId === worldId && (productionId === undefined || job.productionId === productionId))
    .map(safeJob));
}
export const plansFence = (plans: readonly DispatchPlanReadRecord[]) => fence(plans);

export function productionMetadataFence(bundle: WorldBundle, productionId: string): string {
  const production = productionOf(bundle, productionId);
  // A music production's album is read with its metadata (SPEC-060 R-19), so a track added since
  // the read makes a card prepared from it stale.
  const music = production !== undefined && productionShape(production.meta).isMusic;
  return fence(music ? { meta: production.meta, music: production.music ?? null } : production?.meta ?? null, production?.meta.updated ?? "absent");
}

export function productionsFence(bundle: WorldBundle): string {
  return fence(
    [...bundle.productions]
      .sort((a, b) => a.meta.id.localeCompare(b.meta.id))
      .map((production) => production.meta),
  );
}

export function seriesFence(bundle: WorldBundle): string {
  return fence(bundle.series);
}

function chapterPlans(chapters: readonly ChapterSummary[]) {
  // Authoring still depends on every chapter's prose hash, plan and membership, but not on
  // derived media progress. Full reads keep those fields and their original freshness guard.
  return chapters.map(({ audiobook: _audiobook, voices: _voices, continuity: _continuity, ...plan }) => plan);
}

export function chaptersFence(production: ProductionBundle | undefined, section?: "plan"): string {
  const chapters = production?.chapters ?? [];
  return fence(section === "plan" ? chapterPlans(chapters) : chapters);
}

/**
 * One chapter's fence (turn 128): the summary, which carries the file's content hash, so a
 * receipt for `get_chapter` can be re-observed from the bundle without reading the body again.
 */
export function chapterFence(production: ProductionBundle | undefined, chapterId: string): string {
  const chapter = production?.chapters.find((entry) => entry.id === chapterId || entry.file === chapterId) ?? null;
  return fence(chapter, chapter === null ? "absent" : `${chapter.version}:${chapter.hash ?? "unhashed"}`);
}

/**
 * The episode Audio Studio arranges (issue 1882), named `episode-NNN` where a chapter id would be,
 * when this production is an audio drama with that episode's script; otherwise none.
 */
export function studioEpisode(production: ProductionBundle | undefined, id: string): string | undefined {
  if (!production || !productionShape(production.meta).isAudioDrama || !/^episode-\d{3}$/.test(id)) return undefined;
  return production.episodeScripts?.some((entry) => episodeScriptFile(entry.script.episode) === `${id}.json`) ? id : undefined;
}

/**
 * The fence of what Audio Studio arranges: a chapter's summary, or an episode's script by version
 * and hash, as a chapter's summary carries its own (issue 1882).
 */
export function audioStudioSubjectFence(production: ProductionBundle | undefined, id: string): string {
  if (!studioEpisode(production, id)) return chapterFence(production, id);
  const entry = production!.episodeScripts!.find((candidate) => episodeScriptFile(candidate.script.episode) === `${id}.json`)!;
  return fence({ file: entry.file, hash: entry.hash }, `${entry.script.version}:${entry.hash}`);
}

export function scenesFence(production: ProductionBundle | undefined): string {
  return fence(sortScenes(production?.scenes ?? []));
}

/** The observation target a one-scene card's scene-order fence is kept under (issue 3149); never a read's target. */
export const SCENE_ORDER_TARGET_SUFFIX = "::order";

/**
 * Which scenes the production holds and where each sits, without what is in them (issue 3149):
 * what a card for one scene still takes from the scene list it cited beside its own scene's read.
 */
export function sceneOrderFence(production: ProductionBundle | undefined): string {
  return fence(sortScenes(production?.scenes ?? []).map((scene) => ({ id: scene.id, number: scene.number, order: scene.order ?? null })), "order");
}

export function routingFence(production: ProductionBundle | undefined): string {
  return fence(production?.routing ?? null, production?.routing?.version ?? "absent");
}

/*
 * A scene's shots, stage and boards reads each have their own fence, and a change that cites one
 * is checked against it again when it is prepared. Those three had no fence to check against, so
 * a change that cited any of them was refused as "no longer current" with nothing changed: on
 * 0.5.140 Arke read Gold on Gold's boards, prepared the board target, a split and three shot
 * rewrites, and lost the whole turn. Each fence is computed here, once, for the read and the check.
 */
export function shotsFence(production: ProductionBundle | undefined, sceneId: string): string {
  const scene = sceneOf(production, sceneId);
  return fence(scene ? orderedShots(scene) : [], scene?.version ?? "absent");
}

function stageRows(scene: SceneRecord | undefined): Row[] {
  return scene ? [
    { key: "blocking", value: { kind: "scene-blocking", blocking: scene.blocking ?? null } },
    ...orderedShots(scene).map((shot, index) => ({ key: `shot:${padded(index)}:${shot.id}`, value: { kind: "shot-staging", shotId: shot.id, staging: shot.staging ?? null } })),
  ] : [];
}

/** The read of a scene's script against a chapter (issue 3509): counts, the lines changed or missing, then the reported talk. */
function scriptAgainstChapterRows(scene: SceneRecord, productionId: string, bookId: string, chapter: ChapterSummary, measure: ScriptAgainstChapter): Row[] {
  const blocks = scene.script?.blocks ?? [];
  const count = (status: BookLine["status"]) => measure.lines.filter((line) => line.status === status).length;
  return [
    { key: "0:counts", value: { kind: "counts",
      scene: { productionId, sceneId: scene.id, title: scene.title, blocks: blocks.length, added: blocks.filter((block) => block.id.startsWith("blk_added-")).length },
      chapter: { productionId: bookId, chapterId: chapter.id, title: chapter.title },
      bookLines: measure.lines.length, found: count("found"), changed: count("changed"), missing: count("missing"), reportedTalk: measure.reported.length } },
    ...measure.lines.filter((line) => line.status !== "found").map(({ status, ...line }) => ({ key: `1:${padded(line.number)}`, value: {
      kind: "book-line", status, number: line.number, text: line.text, paragraph: line.paragraph, context: line.context,
      ...(status === "changed" ? { blockId: line.blockId, share: line.share } : { after: line.after ?? null, before: line.before ?? null }) } })),
    ...measure.reported.map((talk, index) => ({ key: `2:${padded(index)}`, value: { kind: "reported-talk", ...talk } })),
  ];
}

export function stageFence(production: ProductionBundle | undefined, sceneId: string): string {
  const scene = sceneOf(production, sceneId);
  return fence(stageRows(scene).map((row) => row.value), scene?.version ?? "absent");
}

/**
 * The boards read, fenced on what is authored: the board controls, the compiled board and the
 * storyboard, at the scene's version. Not on the packed boards, which the route's limits shape and
 * which the check of a cited read cannot reach.
 */
export function boardsFence(production: ProductionBundle | undefined, sceneId: string): string {
  const scene = sceneOf(production, sceneId);
  return fence(scene ? { controls: scene.boards ?? null, board: scene.board ?? null, storyboard: scene.storyboard ?? null } : null, scene?.version ?? "absent");
}

export function sceneFence(production: ProductionBundle | undefined, sceneId: string): string {
  const scene = sceneOf(production, sceneId);
  return fence(scene ?? null, scene?.version ?? "absent");
}

/**
 * Which of a production's takes, reviews and choices a read keeps; the whole production's when no
 * share is given. Each row kept is the row the whole read shows, so a read of a share misses
 * nothing about what it covers that the whole read would have shown.
 */
interface TakeShare {
  take(take: Take): boolean;
  review(review: ReviewDecision): boolean;
  selection(shotId: string): boolean;
}

function takeRows(production: ProductionBundle | undefined, share?: TakeShare, untimed = false): Row[] {
  return [
    // A take's checks (design turn 287) ride with it, when they are of the media it has now, so
    // Arke reads what was measured on arrival rather than measuring the take again.
    ...(production?.takes ?? []).flatMap((take) => share && !share.take(take) ? [] : [{ key: `take:${take.id}`, value: { kind: "take", take,
      mediaInfo: production?.takeMediaInfo[take.id] ?? null, imageSources: productionTakeImageSources(production!, take), checks: currentTakeChecks(production!, take) } }]),
    // Each keeps its place in the shared review log, which is what the whole read keys it by.
    ...(production?.reviews ?? []).flatMap((review, index) => share && !share.review(review) ? [] : [reviewRow(review, index, untimed)]),
    ...Object.entries(production?.selections ?? {}).flatMap(([shotId, selection]) => share && !share.selection(shotId) ? [] : [{ key: `selection:${shotId}`, value: { kind: "selection", shotId, selection } }]),
  ].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * A take row with what was seen of its acting (issue 3452), where a look stands for the take as it
 * is: its answers and when they were filed. Added after the read's fence is taken, as a brief
 * read's cut is: a look is a judgement of the take, not a change to the takes a card acts on, and
 * fenced, filing one would turn an accept put up beside it stale. A take nobody looked at keeps its row.
 *
 * Places, likeness and the set ride where the look answered them (issues 3496, 3498 and 3500): a
 * take's likeness says whether its faces can be carried into the next shot, and its set whether its
 * world can, and both are read here before that shot is made.
 */
function withLook(production: ProductionBundle | undefined, row: Row, kits: TakeLookKits): Row {
  const value = row.value as { kind?: unknown; take?: Take };
  const look = production !== undefined && value.kind === "take" && value.take !== undefined ? currentTakeLook(production, value.take, kits) : null;
  if (look === null) return row;
  const seen: Pick<TakeLookRecord, "ts" | "performance" | "presence" | "places" | "likeness" | "set" | "light" | "camera"> = { ts: look.ts, performance: look.performance, presence: look.presence,
    ...(look.places !== undefined ? { places: look.places } : {}), ...(look.likeness !== undefined ? { likeness: look.likeness } : {}),
    ...(look.set !== undefined ? { set: look.set } : {}), light: look.light, camera: look.camera };
  return { key: row.key, value: { ...value, look: seen } };
}

/**
 * A review's row, or without its time for a chained card's check (issue 3417): there it is keyed
 * by what it says, so a review is matched whatever order the cards a card waits on were approved in.
 */
function reviewRow(review: ReviewDecision, index: number, untimed: boolean): Row {
  if (!untimed) return { key: `review:${review.ts}:${padded(index)}`, value: { kind: "review", review } };
  const { ts: _ts, ...said } = review;
  return { key: `review:${conversationActionDigest(said)}`, value: { kind: "review", review: said } };
}

/**
 * A take row without the take's prompt and request (issue 3406). A board's pass and every segment
 * cut from it each carried the whole compiled prompt and every voice sample's record, so one scene
 * of seventeen boards read as some seventy pages and Arke stopped before reaching a segment's id.
 */
function briefTakeRow(row: Row): Row {
  const value = row.value as { kind?: unknown; take?: Record<string, unknown> };
  if (value.kind !== "take" || value.take === undefined) return row;
  const take = { ...value.take };
  // Where a board's segment was cut, and which segment a later cut replaced, is a few words, and
  // is what says which of a shot's segments is the board as it is cut now (issue 3410).
  const segmentCut = (take["params"] as Record<string, unknown> | undefined)?.["segmentCut"];
  delete take["prompt"];
  delete take["params"];
  return { key: row.key, value: { ...value, take, ...(segmentCut !== undefined ? { segmentCut } : {}), omitted: ["prompt", "params"] } };
}

/** What a reference take keeps in a brief read (issue 3464): which take it is and when it was made; its picture is the row's viewImage. */
const BRIEF_REFERENCE_TAKE: ReadonlySet<string> = new Set(["id", "kind", "media", "dispatchedAt"]);
/** And, read beyond one kit, whose kit or prop it is: a kit's own read already says. */
const BRIEF_LIBRARY_TAKE: ReadonlySet<string> = new Set([...BRIEF_REFERENCE_TAKE, "reference", "prop"]);

/**
 * A reference take with only what tells it apart (issue 3464). Every look take holds its whole
 * prompt, which repeats the character's sheet, and again in its request, so a kit of 401 entries
 * read as some four hundred pages: asked for one costume, Arke read a tenth of it and put up no
 * card. Leaving out the prompt and request alone, as a scene's takes do, still left four hundred
 * takes at fifty pages. A card on a kit names a take by its id and sees it by its picture, so the
 * brief row keeps those and says by name what it left out.
 *
 * The whole library's rows carry no viewImage, which only a kit's read adds, so a brief one gives
 * the take's own and keeps whose it is (codex on PR 3493): with both gone, a take no kit has
 * accepted yet could be neither opened nor traced to the kit to read next. A kit's read keeps no
 * owner: it is that kit's, and four hundred of them were twenty thousand characters.
 */
function briefReferenceTakeRow(row: Row): Row {
  const value = row.value as { kind?: unknown; take?: Record<string, unknown>; viewImage?: unknown };
  if (value.kind !== "take" || value.take === undefined) return row;
  const take = value.take as Partial<Take>;
  const owner = take.reference?.sheetId ?? take.prop?.propId;
  const kept = value.viewImage === undefined ? BRIEF_LIBRARY_TAKE : BRIEF_REFERENCE_TAKE;
  const picture = value.viewImage === undefined && owner !== undefined && typeof take.media === "string"
    ? viewImageOf(`references/${owner}/takes/${String(take.id)}/${take.media}`) : {};
  const fields = Object.entries(value.take);
  return { key: row.key, value: { ...value, ...picture,
    take: Object.fromEntries(fields.filter(([field]) => kept.has(field))),
    omitted: fields.flatMap(([field]) => kept.has(field) ? [] : [field]) } };
}

export function takesFence(production: ProductionBundle | undefined): string {
  return fence(takeRows(production).map((row) => row.value));
}

/**
 * One shot's takes, its choice, and the reviews that name it or any of its takes: the read Arke
 * was given for one shot on 0.5.137, with the reviews of its takes that name no shot added (issue
 * 3380), since a review card shows its take's whole history.
 */
function shotTakeShare(production: ProductionBundle | undefined, shotId: string): TakeShare {
  const made = new Set((production?.takes ?? []).filter((take) => take.coversShots.includes(shotId)).map((take) => take.id));
  return {
    take: (take) => made.has(take.id),
    review: (review) => review.shotId === shotId || made.has(review.takeId),
    selection: (id) => id === shotId,
  };
}

/**
 * One scene's share of the production's takes (issue 3380, SPEC-041 R-129): every take made for
 * one of its shots, the shots' choices and the reviews of either, followed through the take graph
 * to what a choice names, what a take was cut from or continues, what continues it, and the
 * choices that name any of those. A card on the scene reads nothing of the takes outside it: a
 * board packs the scene's own shots, a frame run and a dispatch plan read its choices and the
 * footage chosen before each shot in it, and an accept seeds the scene's next shot and clears the
 * choices that continued the take it replaces, which the production-wide scan in `supersededBy`
 * finds. Where every shot is one scene's, following the graph adds nothing. It is there for scenes
 * drafted before shot ids were minted production-wide, which can share an id, and with it that
 * shot's takes and choice (`collidingShotIds` in gate/proposals.ts).
 */
function sceneTakeShare(production: ProductionBundle | undefined, sceneId: string): TakeShare | null {
  const scene = sceneOf(production, sceneId);
  if (production === undefined || scene === undefined) return null;
  const shots = new Set(orderedShots(scene).map((shot) => shot.id));
  const byId = new Map(production.takes.map((take) => [take.id, take]));
  const takes = new Set(production.takes.filter((take) => take.coversShots.some((id) => shots.has(id))).map((take) => take.id));
  const chosen = new Set(shots);
  for (let grew = true; grew;) {
    grew = false;
    const add = (id: string | null | undefined) => {
      if (id && byId.has(id) && !takes.has(id)) { takes.add(id); grew = true; }
    };
    for (const shotId of chosen) {
      add(production.selections[shotId]?.acceptedTakeId);
      add(production.selections[shotId]?.startFrameTakeId);
    }
    // A take added while the set is walked is walked too, so a chain of passes is followed in one sweep.
    for (const id of takes) {
      const take = byId.get(id)!;
      add(take.segment?.passTakeId);
      add(take.panel?.parentTakeId);
      add(take.continuedFrom);
    }
    for (const take of production.takes) if (take.continuedFrom !== undefined && takes.has(take.continuedFrom)) add(take.id);
    for (const [shotId, selection] of Object.entries(production.selections)) {
      if (chosen.has(shotId) || ![selection.acceptedTakeId, selection.startFrameTakeId].some((id) => id && takes.has(id))) continue;
      chosen.add(shotId);
      grew = true;
    }
  }
  return {
    take: (take) => takes.has(take.id),
    review: (review) => takes.has(review.takeId) || (review.shotId !== undefined && chosen.has(review.shotId)),
    selection: (shotId) => chosen.has(shotId),
  };
}

function sceneTakeRows(production: ProductionBundle | undefined, sceneId: string, untimed = false): Row[] {
  const share = sceneTakeShare(production, sceneId);
  return share === null ? [] : takeRows(production, share, untimed);
}

/**
 * A share's fence, marked with what it is a share of. A build before these reads checks every
 * takes target as a production's, against an empty list when no production has that id, and the
 * bare digest of a share with nothing in it is that list's: such a build would keep a card on an
 * empty scene current through any take that landed after it. Marked, it refuses the card as stale.
 */
const shareFence = (scope: "scene" | "shot", rows: readonly Row[]): string => fence(rows.map((row) => row.value), scope);

/** The target of a read of one scene's or one shot's takes, `<production>:<scene or shot id>`, as a scene's own read is named. */
export const takesTargetId = (productionId: string, scopeId: string): string => `${productionId}:${scopeId}`;

/** Whether a takes read is one scene's, whose share follows the shots the scene holds. */
export function isSceneTakesTarget(targetId: string): boolean {
  const [, scope, ...rest] = targetId.split(":");
  return scope !== undefined && rest.length === 0 && SceneIdSchema.safeParse(scope).success;
}

/**
 * The fence of a takes read by its target: the production's, one scene's or one shot's (SPEC-041
 * R-131). Shared with the check of a cited read, so "current" means exactly what retrieval signed.
 * A shot's read was once checked as though its target were a production, against an empty list:
 * a shot with takes read as changed the moment it was read. Null for a target no read makes.
 */
export function takesReadFence(bundle: WorldBundle, targetId: string): string | null {
  const read = takesReadRows(bundle, targetId);
  if (read === null) return null;
  return read.scope === "production" ? fence(read.rows.map((row) => row.value)) : shareFence(read.scope, read.rows);
}

/** A takes read's rows by its target, and what they are a share of; null for a target no read makes. */
function takesReadRows(bundle: WorldBundle, targetId: string, untimed = false): { scope: "production" | "scene" | "shot"; rows: Row[] } | null {
  const [productionId, scope, ...rest] = targetId.split(":");
  const production = productionOf(bundle, productionId!);
  if (scope === undefined) return { scope: "production", rows: takeRows(production, undefined, untimed) };
  if (rest.length > 0) return null;
  if (SceneIdSchema.safeParse(scope).success) return { scope: "scene", rows: sceneTakeRows(production, scope, untimed) };
  if (ShotIdSchema.safeParse(scope).success) return { scope: "shot", rows: takeRows(production, shotTakeShare(production, scope), untimed) };
  return null;
}

/**
 * The observation target of a takes read cited by a card chained after take cards in its turn
 * (issue 3417): the read's own target with this suffix. Never a read's target, so a build before
 * it finds nothing to check there and refuses the card as stale.
 */
export const CHAINED_TAKES_TARGET_SUFFIX = "::chained";
export const chainedTakesTargetId = (readTargetId: string): string => `${readTargetId}${CHAINED_TAKES_TARGET_SUFFIX}`;
export const isChainedTakesTarget = (targetId: string): boolean => targetId.endsWith(CHAINED_TAKES_TARGET_SUFFIX);

/**
 * A chained card's takes read, fenced as the cards it waits on leave the takes (issue 3417,
 * SPEC-041 R-131). Arke read a scene's takes once and put up an accept card for each of its
 * seventeen boards; the first accept changed the read the other sixteen cited, so each went stale
 * and a scene took seventeen turns. The fence is worked out when the turn is prepared, from those
 * cards' own changes, and each review's time is not known until the card that writes it is
 * approved: so the rows are the read's, every review without its time. Anything else that moves
 * a row of the read, from inside the chain or outside it, still makes the card stale.
 */
export function chainedTakesFence(bundle: WorldBundle, targetId: string): string | null {
  if (!isChainedTakesTarget(targetId)) return null;
  const read = takesReadRows(bundle, targetId.slice(0, -CHAINED_TAKES_TARGET_SUFFIX.length), true);
  return read === null ? null : fence(read.rows.map((row) => row.value), `chained-${read.scope}`);
}

export function bibleFence(bundle: WorldBundle): string {
  return fence(bundle.bible, bundle.bible.version);
}

export function storyFence(production: ProductionBundle | undefined, section?: "overview"): string {
  // The style is in the read, so it is in the fence: a draft asked for against a style that has
  // since been settled reads again rather than drafting against the old one.
  return fence(
    { story: production?.story ?? null, style: production?.proseStyle ?? null, ...(section === "overview" ? {} : { treatment: production?.treatment ?? null }) },
    `${production?.story ? `v${production.story.version}` : "absent"}+${production?.proseStyle ? `v${production.proseStyle.version}` : "absent"}`,
  );
}

export function seasonFence(production: ProductionBundle | undefined): string {
  return fence(production?.season ?? null, production?.season?.version ?? "absent");
}

export function episodesFence(production: ProductionBundle | undefined): string {
  return fence(production?.episodes ?? []);
}

function visibleArtifacts(
  production: ProductionBundle | undefined,
  artifacts: WorldBundle["artifacts"],
) {
  if (production === undefined) return [];
  return artifacts.filter((artifact) => artifact.production === undefined || artifact.production === production.meta.id);
}

function editableTimeline(
  production: ProductionBundle | undefined,
  artifacts: WorldBundle["artifacts"],
) {
  if (production === undefined || production.timeline?.status === "invalid") return null;
  let timeline;
  if (production.timeline?.status === "ready") {
    timeline = production.timeline.timeline;
  } else if (production.spine !== null) {
    const durationSec = artifacts.find((artifact) => artifact.id === production.spine!.trackArtifactId)?.mediaInfo?.durationSec;
    if (durationSec === undefined) return null;
    timeline = seedSpinePictureTimeline(production, production.spine, durationSec);
  } else {
    timeline = seedFirstPictureTimeline(production);
  }
  return migrateLegacyCut(timeline, production, artifacts).timeline;
}

/**
 * `sheets` is given by the read alone, never by the fence: scene, cast and place are read off the
 * story as it stands, and a renamed scene or a new sheet must not stale an edit to the timeline.
 */
/** The cut's checks as one row: the count, and each item with the name its list shows. None when the cut has nothing to read. */
function cutCheckRows(production: ProductionBundle, timeline: ProductionTimeline, artifacts: WorldBundle["artifacts"]): Row[] {
  const items = cutChecks({ production, timeline, artifacts });
  return items.length === 0 ? [] : [{ key: "02:cut-checks", value: { kind: "cut-checks", ...cutChecksCount(items), items: items.map((item) => ({ ...item, name: CUT_CHECK_NAMES[item.id] })) } }];
}

function timelineRows(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"], sheets?: readonly Sheet[], cutOnly = false): Row[] {
  const story = new Map<string, { scene: { id: string; number: number; title: string }; cast: string[]; place: string | null }>();
  const shotNamed = new Map<string, { number: number; title: string }>();
  if (production !== undefined && sheets !== undefined) {
    for (const scene of sortScenes(production.scenes)) {
      for (const shot of orderedShots(scene)) {
        story.set(shot.id, { scene: { id: scene.id, number: scene.number, title: scene.title }, cast: shotCast(scene, shot, sheets), place: shotPlaceId(scene, shot, sheets) ?? null });
        shotNamed.set(shot.id, { number: shot.number, title: shot.title });
      }
    }
  }
  // A board's take placed whole is several shots in one clip, and it carried no story at all: the
  // film's gate, hall and kitchen were mapped onto its boards by guesswork, and two boards went
  // under the wrong room (issue 3422). Each shot is said where the board's segments cut it now:
  // at its picture's cuts once it is cut there, and a board cut again names the segments it
  // replaced (issue 3410), so the old are passed over however the takes happen to be ordered.
  const takesById = new Map((production?.takes ?? []).map((take) => [take.id as string, take]));
  const windows = placedShotWindows(production?.takes ?? []);
  // A clip whose shot is gone carries no story: its sceneNumber is what the cut remembers, not what the story says now.
  const storyOf = (clip: ProductionTimeline["tracks"][number]["clips"][number], rate: number) => {
    const source = clip.source;
    if (source.kind === "shot" || source.kind === "performance") return story.get(source.shotId ?? "");
    if (source.kind !== "take") return undefined;
    const take = takesById.get(source.takeId);
    if (take === undefined) return undefined;
    if (take.coversShots.length === 1) return story.get(take.coversShots[0]!);
    if (!isBackingPass(take) || !take.coversShots.every((shotId) => story.has(shotId))) return undefined;
    const shots = windows(clip, rate).map(({ shotId, ...window }) => {
      const { scene: _scene, ...told } = story.get(shotId)!;
      return { shotId, ...shotNamed.get(shotId)!, ...told, ...window };
    });
    return { scene: story.get(take.coversShots[0]!)!.scene, shots };
  };
  const state = production?.timeline ?? { status: "absent" as const };
  const timeline = editableTimeline(production, artifacts);
  const frameRate = timeline?.frameRate ?? (production ? productionFrameRate(production.meta) : null);
  const trackDurationSec = production?.spine === null || production?.spine === undefined
    ? null
    : artifacts.find((artifact) => artifact.id === production.spine!.trackArtifactId)?.mediaInfo?.durationSec ?? null;
  const sourceFingerprint = production === undefined
    ? null
    : production.spine === null
      ? storyTimelineFingerprint(production)
      : trackDurationSec === null
        ? null
        : spineTimelineFingerprint(production, production.spine, trackDurationSec);
  const rows: Row[] = [{
    key: "00:state",
    value: {
      kind: "timeline-state",
      status: state.status,
      ...(state.status === "invalid" ? { message: state.message } : {}),
      baseRevision: state.status === "ready" ? state.timeline.revision : null,
      sourceFingerprint,
      frameRate,
      undoAvailable: state.status === "ready" && state.timeline.history.undo.length > 0,
      redoAvailable: state.status === "ready" && state.timeline.history.redo.length > 0,
    },
  }];
  if (timeline !== null) {
    const tracks = [...timeline.tracks].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    rows.push(
      { key: "01:timeline", value: { kind: "timeline", revision: timeline.revision, frameRate: timeline.frameRate, mix: timeline.mix, migratedCut: timeline.migratedCut ?? false } },
      // The cut's own checks (design turn 288d) ride with the read, as each clip's story does: they
      // are read off the scene and the look as they stand, so they stay out of the fence, where a
      // changed look would otherwise stale an edit to the timeline.
      ...(production !== undefined && sheets !== undefined ? cutCheckRows(production, timeline, artifacts) : []),
      ...(cutOnly ? [] : timeline.library.map((item, index) => ({ key: `10:library:${padded(index)}:${item.kind}:${item.kind === "shot" ? item.shotId : item.artifactId}`, value: { kind: "library-item", item } }))),
      ...tracks.flatMap((track, trackIndex) => [
        { key: `20:track:${padded(trackIndex)}:${track.id}`, value: { kind: "track", track: { ...track, clips: undefined, cues: undefined, effects: undefined } } },
        ...[...track.clips].sort((a, b) => a.startFrame - b.startFrame || a.id.localeCompare(b.id)).map((clip, clipIndex) => {
          const told = storyOf(clip, timeline.frameRate);
          return { key: `30:clip:${padded(trackIndex)}:${padded(clipIndex)}:${clip.id}`, value: { kind: "clip", trackId: track.id, clip, ...(told ? { story: told } : {}) } };
        }),
        ...(track.cues ?? []).map((cue, cueIndex) => ({ key: `40:cue:${padded(trackIndex)}:${padded(cueIndex)}:${cue.id}`, value: { kind: "cue", trackId: track.id, cue } })),
        ...(track.effects ?? []).flatMap(effect => effectReadRows(`41:effect:${track.id}:${effect.id}`, effect)),
      ]),
      ...(timeline.effectProtection ?? []).map(rule => { const { baselineFingerprint, ...scope } = rule;
        return { key: `42:protection:${rule.id}`, value: { kind: "effect-protection", rule: scope, baselineHash: sha256(baselineFingerprint) } }; }),
      ...(timeline.transitions ?? []).map((transition, index) => ({ key: `43:transition:${padded(index)}`, value: { kind: "transition", transition } })),
      ...pictureJoins(timeline.tracks, clip => transitionStill(clip, artifacts)).map((join, index) => ({ key: `44:join:${padded(index)}`, value: {
        kind: "picture-join", trackId: join.trackId, leftClipId: join.leftClipId, rightClipId: join.rightClipId, cutFrame: join.cutFrame,
        labels: [join.left.source.label, join.right.source.label], ...(join.reason ? { ineligible: join.reason } : { maxDurationFrames: maxCrossfadeFrames(timeline.tracks, timeline.transitions ?? [], join) }),
      } })),
    );
  }
  if (cutOnly) return rows.sort((a, b) => a.key.localeCompare(b.key));
  if (production !== undefined) {
    for (const scene of sortScenes(production.scenes)) {
      for (const [index, shot] of orderedShots(scene).entries()) {
        rows.push({
          key: `50:shot:${padded(scene.number)}:${padded(index)}:${shot.id}`,
          value: {
            kind: "available-shot",
            scene: { id: scene.id, number: scene.number, title: scene.title },
            ...(story.has(shot.id) ? { cast: story.get(shot.id)!.cast, place: story.get(shot.id)!.place } : {}),
            shot,
            durationFrames: storyShotFrames(shot.durationSec, productionFrameRate(production.meta)),
            selection: production.selections[shot.id] ?? null,
            source: { kind: "shot", shotId: shot.id, sceneNumber: scene.number, shotNumber: shot.number, label: shot.title },
          },
        });
      }
    }
    for (const take of production.takes) {
      const sheetId = typeof take.params["sheetId"] === "string" ? take.params["sheetId"] : undefined;
      rows.push({
        key: `60:take:${take.id}`,
        value: {
          kind: "available-take",
          take,
          mediaInfo: production.takeMediaInfo[take.id] ?? null,
          source: {
            kind: "take",
            takeId: take.id,
            label: take.media ?? take.id,
            ...(sheetId !== undefined ? { sheetId, voiceAssignedAtVersion: take.provenance.sheets[sheetId] } : {}),
          },
        },
      });
    }
  }
  for (const artifact of visibleArtifacts(production, artifacts)) {
    rows.push({
      key: `70:artifact:${artifact.id}`,
      value: { kind: "available-artifact", artifact, source: { kind: "artifact", artifactId: artifact.id, label: artifact.file } },
    });
  }
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

type TimelineProjection = { proof?: string; cut?: Row[] };
const timelineScans = new WeakMap<object, Map<ProductionBundle | undefined, TimelineProjection>>();

function timelineProjection(generation: object | undefined, production: ProductionBundle | undefined): TimelineProjection {
  if (!generation) return {};
  let scans = timelineScans.get(generation);
  if (!scans) { scans = new Map(); timelineScans.set(generation, scans); }
  let projection = scans.get(production);
  if (!projection) { projection = {}; scans.set(production, projection); }
  return projection;
}

export function timelineFence(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"] = [], generation?: object): string {
  const projection = timelineProjection(generation, production);
  if (projection.proof) return projection.proof;
  const state = production?.timeline ?? { status: "absent" as const };
  const version = state.status === "ready" ? state.timeline.revision : state.status;
  projection.proof = fence(timelineRows(production, artifacts).map((row) => row.value), version);
  return projection.proof;
}

function spineRows(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"]): Row[] {
  const spine = production?.spine ?? null;
  const rows: Row[] = [{
    key: "00:state",
    value: { kind: "spine-state", status: spine === null ? "absent" : "ready", baseRevision: spine?.revision ?? null },
  }];
  if (spine !== null) {
    rows.push(
      { key: "01:metadata", value: { kind: "spine", schemaVersion: spine.schemaVersion, revision: spine.revision, trackArtifactId: spine.trackArtifactId, updatedAt: spine.updatedAt } },
      ...spine.markers.map((marker, index) => ({ key: `10:marker:${padded(index)}:${marker.id}`, value: { kind: "spine-marker", marker } })),
      ...Object.entries(spine.anchors).sort(([a], [b]) => a.localeCompare(b)).map(([shotId, anchor]) => ({ key: `20:anchor:${shotId}`, value: { kind: "spine-anchor", shotId, anchor } })),
    );
  }
  if (production !== undefined) {
    for (const scene of sortScenes(production.scenes)) {
      for (const shot of orderedShots(scene)) {
        rows.push({ key: `30:shot:${shot.id}`, value: { kind: "available-spine-shot", scene: { id: scene.id, number: scene.number, title: scene.title }, shot } });
      }
    }
  }
  for (const artifact of visibleArtifacts(production, artifacts)) {
    if (artifact.kind !== "audio" && !(artifact.kind === "video" && artifact.mediaInfo?.hasAudio === true)) continue;
    rows.push({ key: `40:track:${artifact.id}`, value: { kind: "available-spine-track", artifact } });
  }
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

const SONG_MEASURE_WAIT_MS = 20_000;

/** `work`, or `late` once `ms` have passed; the timer never outlives the answer. */
async function within<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(late), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The song itself, beside the spine (issue 3099): its length, its tempo where it keeps one, and
 * its sections. Arke cannot hear the song, and asked the author to time its verses; this is what
 * the Studio measured instead. Marked sections are the spine's own marker rows. Until one is
 * marked, the starts the Studio proposes are listed here and said to be proposals: places the
 * sound changes, with no names, on nobody's spine.
 *
 * Given by the read alone, never by the fence: a measure that arrives between a card's read and
 * its approval changes nothing that card would write.
 */
function spineSongRow(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"], measured: SongSectionsResult | undefined): Row | null {
  const spine = production?.spine ?? null;
  if (spine === null) return null;
  const song = measured?.status === "measured" && measured.song.trackArtifactId === spine.trackArtifactId ? measured.song : null;
  const marked = spine.markers.filter((marker) => marker.kind === "section").length;
  return {
    key: "02:song",
    value: {
      kind: "spine-song",
      trackArtifactId: spine.trackArtifactId,
      durationSec: song?.durationSec ?? artifacts.find((artifact) => artifact.id === spine.trackArtifactId)?.mediaInfo?.durationSec ?? null,
      tempoBpm: song?.tempoBpm ?? null,
      sections: marked > 0
        ? { status: "marked", count: marked }
        : song === null
          ? { status: "not-measured", reason: measured?.status === "unavailable" ? measured.reason : "The song could not be measured here." }
          : song.startsSec.length < 2
            ? { status: "none-found" }
            : { status: "proposed", starts: song.startsSec.map((atSec, index) => ({ label: proposedSectionLabel(index), atSec })) },
    },
  };
}

export function spineFence(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"] = []): string {
  const spine = production?.spine ?? null;
  return fence(spineRows(production, artifacts).map((row) => row.value), spine?.revision ?? "absent");
}

/** The observation target a chained spine card's shots-and-tracks fence is kept under (issue 3103). */
export const SPINE_MEDIA_TARGET_SUFFIX = ":shots-and-tracks";

/**
 * The spine read's shots and tracks without the spine itself (issue 3103): what a spine card that
 * waits on other spine cards is still fenced by, once the spine it read has moved under them.
 */
export function spineMediaFence(production: ProductionBundle | undefined, artifacts: WorldBundle["artifacts"] = []): string {
  return fence(spineRows(production, artifacts).filter((row) => row.key.startsWith("30:") || row.key.startsWith("40:")).map((row) => row.value), "shots-and-tracks");
}

function boundedLimit(raw: unknown): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : DEFAULT_LIMIT;
  return Math.min(Math.max(1, value), MAX_LIMIT);
}

/**
 * A brief kit page's rows (issue 3464): as many as its size allows unless fewer are asked for. Every
 * other read stops at twenty, and Arke asks for twenty to mean the most a page gives, so twenty or
 * more is read as this read's most.
 */
const BRIEF_KIT_LIMIT = 100;
function briefLimit(raw: unknown): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : BRIEF_KIT_LIMIT;
  return value >= MAX_LIMIT ? BRIEF_KIT_LIMIT : Math.max(1, value);
}

function requireString(args: Record<string, unknown>, name: string): string {
  const value = args[name];
  if (typeof value !== "string" || value.trim() === "") throw new TargetReadError(`${name} must be a non-empty string`);
  return value;
}

function optionalString(args: Record<string, unknown>, name: string): string | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") throw new TargetReadError(`${name} must be a non-empty string`);
  return value;
}

/**
 * The boards as the packer makes them, for the scene's video route (SPEC-035): which shots each
 * clip holds, how long it runs and why it begins. The authored controls alone said where a hand
 * had put a seam, not where the seams fall, and choosing seams needs the second.
 */
function packedBoardsRead(scene: SceneRecord, production: ProductionBundle, sheets: readonly Sheet[], limits: BoardLimits | null) {
  if (limits === null) return { unavailable: "No video route is chosen for this production, so its boards cannot be packed." };
  const shots = orderedShots(scene);
  const numberOf = new Map(shots.map((shot) => [shot.id, shot.number]));
  const pool = [...sheets];
  const packed = packBoards(
    packShotsFor({
      scene,
      shots,
      selections: production.selections,
      takes: production.takes,
      castOf: (shot) => resolveCast(shot.description, pool).cast
        .filter((entry) => entry.sheet.type === "character").map((entry) => entry.sheet.id),
      defaultDurationSec: DEFAULT_SHOT_SEC,
    }),
    limits.capSec,
    new Set(scene.boards?.splits ?? []),
    new Set(scene.boards?.merges ?? []),
    () => true,
    limits.panelCap,
    scene.boards?.targetSec,
  );
  const route = { model: limits.model, capSec: limits.capSec, targetSec: scene.boards?.targetSec ?? null, ...(limits.panelCap !== undefined ? { panelCap: limits.panelCap } : {}) };
  if (!packed.ok) {
    return { ...route, refused: `Shot ${packed.oversizeShot.number} is ${packed.oversizeShot.durationSec}s, over the ${packed.oversizeShot.capSec}s clip limit.` };
  }
  return { ...route, boards: packed.boards.map((board) => ({
    letter: board.letter,
    shots: board.memberShotIds.map((id) => ({ shotId: id, number: numberOf.get(id) ?? null })),
    seconds: board.durationSec,
    startsBecause: board.reason,
    notes: board.notes.map((note) => note.text),
  })) };
}

function assertArgs(args: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set([...allowed, "cursor", "limit"]);
  const unexpected = Object.keys(args).find((key) => !allowedSet.has(key));
  if (unexpected) throw new TargetReadError(`unexpected argument: ${unexpected}`);
  if (args["cursor"] !== undefined && typeof args["cursor"] !== "string") {
    throw new TargetReadError("cursor must be a string");
  }
  if (
    args["limit"] !== undefined &&
    (typeof args["limit"] !== "number" || !Number.isFinite(args["limit"]) || !Number.isInteger(args["limit"]))
  ) throw new TargetReadError("limit must be a finite integer");
}

function chunks(text: string): Row[] {
  const rows: Row[] = [];
  for (let offset = 0; offset < text.length; offset += TEXT_CHUNK_CHARS) {
    rows.push({ key: `text:${padded(offset)}`, value: { offset, text: text.slice(offset, offset + TEXT_CHUNK_CHARS) } });
  }
  return rows;
}

/**
 * A cast in bounded rows (codex on PR 914): the stamp, then the lines fifty at a time, so the
 * row limit and the cursor can split a record of four hundred lines that would otherwise reach
 * a turn as one row twice the fallback budget.
 */
function voiceRows(voices: ChapterVoices): Row[] {
  const rows: Row[] = [{ key: "voices", value: summariseVoices(voices) }];
  let offset = 0;
  while (offset < voices.lines.length) {
    // As many lines as fit the text chunk a body row holds, and at least one: a row's size is
    // its characters, not its count (codex on PR 914, round two).
    let end = offset;
    let size = 0;
    while (end < voices.lines.length && (end === offset || size + JSON.stringify(voices.lines[end]).length <= TEXT_CHUNK_CHARS)) {
      size += JSON.stringify(voices.lines[end]).length;
      end += 1;
    }
    rows.push({ key: `voices:${padded(offset)}`, value: { offset, lines: voices.lines.slice(offset, end) } });
    offset = end;
  }
  return rows;
}

function productionOf(bundle: WorldBundle, productionId: string): ProductionBundle | undefined {
  return bundle.productions.find((production) => production.meta.id === productionId);
}

function sceneOf(production: ProductionBundle | undefined, sceneId: string) {
  return production?.scenes.find((scene) => scene.id === sceneId);
}

/**
 * The words an accepted job was made from, on a row whose result the Studio never filed (issue
 * 3397). A job its provider took and that then failed or was cancelled may still have a result at
 * the provider; one brought in by hand is filed with its own prompt only if the read carries it,
 * and on 2026-11-30 it had to be copied out of the provider-call log. Read as a take's prompt is
 * (takes/arrival.ts). Every other row leaves it out, as a brief take row does (issue 3406): a
 * board's compiled prompt runs to pages, and a filed take already carries its own.
 */
function unfiledPrompt(job: Job): { prompt: string } | Record<string, never> {
  if (job.providerJobId === null || (job.status !== "failed" && job.status !== "cancelled")) return {};
  const prompt = [job.params["prompt"], job.params["authoredText"], job.params["text"]].find((value) => typeof value === "string");
  return typeof prompt === "string" ? { prompt } : {};
}

function safeJob(job: Job): Record<string, unknown> {
  const runId = FrameRunIdSchema.safeParse(job.params.frameRun);
  const stepIndex = job.params.frameRunStep;
  return {
    id: job.id,
    worldId: job.worldId,
    ...(job.productionId !== undefined ? { productionId: job.productionId } : {}),
    target: job.target,
    capability: job.capability,
    provider: job.provider,
    model: job.model,
    estimatedMicroUsd: job.estimatedMicroUsd,
    status: job.status,
    step: job.step ?? null,
    attempt: job.attempt,
    finalization: job.finalization,
    error: job.error === null || job.error === undefined ? job.error : "job failed",
    failureClass: job.failureClass,
    providerCostMicroUsd: job.providerCostMicroUsd,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    ...(runId.success && typeof stepIndex === "number" && Number.isInteger(stepIndex) && stepIndex >= 0
      ? { frameRun: { runId: runId.data, stepIndex } } : {}),
    ...unfiledPrompt(job),
  };
}

function safeExportOutput(output: string | null | undefined): string | null | undefined {
  if (output === null || output === undefined) return output;
  const normalized = output.replace(/\\/g, "/");
  const parts = normalized.split("/");
  return parts[0] === "exports" && parts.length > 1 && parts.every((part) => part !== "" && part !== "." && part !== "..")
    ? normalized
    : null;
}

function safeExportRecord(entry: ArkeExportReadRecord) {
  return {
    id: entry.id,
    worldId: entry.worldId,
    ...(entry.productionId !== undefined ? { productionId: entry.productionId } : {}),
    ...(entry.episodeId !== undefined ? { episodeId: entry.episodeId } : {}),
    status: entry.status,
    ...(entry.createdAt !== undefined ? { createdAt: entry.createdAt } : {}),
    ...(entry.sourceFingerprint !== undefined ? { sourceFingerprint: entry.sourceFingerprint } : {}),
    ...(entry.deliveryKind !== undefined ? { deliveryKind: entry.deliveryKind } : {}),
    ...(entry.percent !== undefined ? { percent: entry.percent } : {}),
    ...(entry.output !== undefined ? { output: safeExportOutput(entry.output) } : {}),
    ...(entry.error !== undefined ? { error: entry.error === null ? null : "export failed" } : {}),
  };
}

/** The exact path-free projection signed by list_exports and action observations. */
export function exportsFence(
  records: readonly ArkeExportReadRecord[],
  worldId: string,
  productionId?: string,
): string {
  return fence(records
    .filter((entry) => entry.worldId === worldId && (productionId === undefined || entry.productionId === productionId))
    .sort((a, b) => a.id.localeCompare(b.id))
    // Progress is advisory, not target identity. Including it made a cancellation card stale
    // every time FFmpeg reported another percent while the person was reading the card.
    .map((entry) => {
      const { percent: _percent, ...stable } = safeExportRecord(entry);
      return stable;
    }));
}

export class WorldChatTargetReads {
  constructor(private readonly deps: TargetReadDeps = {}) {}

  async call(
    lease: QueryLease,
    bundle: WorldBundle,
    tool: ArkeTargetReadTool,
    args: Record<string, unknown>,
  ): Promise<TargetReadOutcome> {
    let readTarget: ArkeReadTarget;
    let revisionOrDigest: string;
    let cursorFence: string | undefined;
    let rows: Row[];
    let briefTakes = false;
    // The production whose takes are read, for the looks shown with them after the fence is taken.
    let lookedAt: ProductionBundle | undefined;

    switch (tool) {
      case "list_versions": {
        assertArgs(args, ["target"]);
        const requested = ArkeVersionTargetSchema.parse(args["target"]);
        if (!this.deps.getVersions) throw new TargetReadError("Version history is unavailable on this host.");
        const versions = await this.deps.getVersions(requested);
        // This discovery receipt cannot stand in for a current world/Canon/sheet read.
        readTarget = target("world-metadata", `versions:${versionTargetId(requested)}`);
        rows = versions.map(version => ({ key: padded(version.version), value: version }));
        revisionOrDigest = fence(versions);
        break;
      }
      case "get_candidate": {
        assertArgs(args, ["candidateId", "expectedRevision"]);
        const id = CandidateIdSchema.parse(args["candidateId"]);
        const revision = args["expectedRevision"];
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new TargetReadError("expectedRevision must be the positive revision from the registry");
        if (!this.deps.getConversationDrafts) throw new TargetReadError("Conversation drafts are unavailable on this host.");
        const retained = await this.deps.getConversationDrafts(lease);
        const candidate = retained.candidates.find(entry => entry.id === id && entry.conversationId === lease.conversationId);
        if (candidate && candidate.revision !== revision) throw new TargetReadError("That proposition changed; use its current registry revision and start again without a cursor.");
        const record = candidate ? conversationCandidateRecord(candidate, retained.groups) : null;
        readTarget = target("conversation-candidate", `${lease.conversationId}:${id}`);
        revisionOrDigest = fence(record);
        rows = record ? chunks(JSON.stringify(record)) : [];
        break;
      }
      case "get_world_metadata":
        assertArgs(args, []);
        readTarget = target("world-metadata", bundle.meta.worldId);
        rows = [{ key: "metadata", value: bundle.meta }];
        revisionOrDigest = worldMetadataFence(bundle);
        break;
      case "list_world_index": {
        assertArgs(args, []);
        readTarget = target("world-metadata", bundle.meta.worldId);
        rows = [
          ...bundle.canon.map((entry) => ({ key: `canon:${entry.id}`, value: { kind: "canon", id: entry.id, title: entry.title } })),
          ...bundle.sheets.map((sheet) => ({ key: `sheet:${sheet.id}`, value: { kind: "sheet", id: sheet.id, type: sheet.type, name: sheet.name } })),
          ...bundle.productions.map((production) => ({ key: `production:${production.meta.id}`, value: { kind: "production", id: production.meta.id, title: production.meta.title } })),
          ...bundle.series.map((series) => ({ key: `series:${series.id}`, value: { kind: "series", id: series.id, title: series.title } })),
        ];
        revisionOrDigest = fence(rows.map((row) => row.value));
        break;
      }
      case "list_canon":
        assertArgs(args, []);
        readTarget = target("canon", bundle.meta.worldId);
        rows = [...bundle.canon].sort((a, b) => a.id.localeCompare(b.id)).map((entry) => ({ key: entry.id, value: entry }));
        revisionOrDigest = canonFence(bundle);
        break;
      case "list_sheets":
        assertArgs(args, []);
        readTarget = target("sheets", bundle.meta.worldId);
        rows = [...bundle.sheets].sort((a, b) => a.id.localeCompare(b.id)).map((sheet) => ({ key: sheet.id, value: sheet }));
        revisionOrDigest = sheetsFence(bundle);
        break;
      case "get_bible":
        assertArgs(args, []);
        readTarget = target("bible", "bible");
        rows = [{ key: "metadata", value: { present: bundle.bible.present, version: bundle.bible.version } }, ...chunks(bundle.bible.text)];
        revisionOrDigest = bibleFence(bundle);
        break;
      case "get_art_direction":
        assertArgs(args, []);
        readTarget = target("art-direction", "art-direction");
        rows = [{ key: "art-direction", value: bundle.artDirection }];
        revisionOrDigest = artDirectionFence(bundle);
        break;
      case "list_references": {
        assertArgs(args, ["propId", "sheetId", "detail"]);
        if (args["propId"] !== undefined && args["sheetId"] !== undefined) throw new TargetReadError("Give propId or sheetId, not both.");
        if (args["detail"] !== undefined && args["detail"] !== "brief") throw new TargetReadError("detail may only be brief.");
        briefTakes = args["detail"] === "brief";
        // One character's or location's kit (issue 3295, SPEC-041 R-117): the whole library had
        // grown past 1,300 rows, twenty at a time, and a look or a location view needs only its kit.
        if (args["sheetId"] !== undefined) {
          const sheetId = SlugSchema.safeParse(args["sheetId"]);
          if (!sheetId.success) throw new TargetReadError("sheetId must be a character's or location's sheet id");
          readTarget = target("references", referenceKitTargetId(sheetId.data));
          rows = referenceKitRows(bundle, sheetId.data);
          revisionOrDigest = referenceKitFence(bundle, sheetId.data);
          break;
        }
        if (args["propId"] !== undefined) {
          const propId = PropIdSchema.parse(args["propId"]), prop = bundle.props.find(prop => prop.id === propId);
          readTarget = target("references", `prop:${propId}`);
          rows = prop ? [{ key: `prop:${propId}`, value: { kind: "prop", prop } }] : [];
          revisionOrDigest = referencesFence(bundle, propId);
          break;
        }
        readTarget = target("references", bundle.meta.worldId);
        rows = [
          ...[...bundle.props].sort((a, b) => a.id.localeCompare(b.id)).map(prop => ({ key: `prop:${prop.id}`, value: { kind: "prop", prop } })),
          ...[...bundle.referenceKits]
            .sort((a, b) => a.sheetId.localeCompare(b.sheetId))
            .map((kit) => ({ key: `kit:${kit.sheetId}`, value: { kind: "kit", kit } })),
          ...[...bundle.referenceTakes]
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((take) => ({ key: `take:${take.id}`, value: { kind: "take", take } })),
          ...bundle.referenceReviews.map((review, index) => ({
            key: `review:${review.ts}:${padded(index)}`,
            value: { kind: "review", review },
          })),
          ...Object.entries(bundle.referenceCandidates).sort(([a], [b]) => a.localeCompare(b)).flatMap(([sheetId, files]) =>
            files.map((file, index) => ({
              key: `candidate:${sheetId}:${padded(index)}`,
              value: { kind: "reference-candidate", sheetId, candidateIndex: index + 1, file },
            }))),
          ...bundle.keyArtCandidates.map((file, index) => ({
            key: `world-image-candidate:${padded(index)}`,
            value: { kind: "world-image-candidate", candidateIndex: index + 1, file },
          })),
          ...bundle.masterLookCandidates.map((file, index) => ({
            key: `master-look-candidate:${padded(index)}`,
            value: { kind: "master-look-candidate", candidateIndex: index + 1, file },
          })),
          ...Object.entries(bundle.stagedReferences).sort(([a], [b]) => a.localeCompare(b)).map(([key, file]) => ({
            key: `staged-reference:${key}`,
            value: { kind: "staged-reference", key, file },
          })),
        ];
        revisionOrDigest = referencesFence(bundle);
        break;
      }
      case "list_artifacts": {
        if (args["productionId"] !== undefined || args["sceneIds"] !== undefined) {
          assertArgs(args, ["productionId", "sceneIds"]);
          const productionId = SlugSchema.parse(args["productionId"]);
          const sceneIds = SceneIdSchema.array().min(1).max(40).parse(args["sceneIds"]);
          const production = productionOf(bundle, productionId);
          if (new Set(sceneIds).size !== sceneIds.length || !sceneIds.every(id => sceneOf(production, id))) {
            throw new TargetReadError("Name each scene once in the production being assembled.");
          }
          readTarget = target("artifacts", assemblyTargetId(productionId, sceneIds));
          rows = bundle.artifacts.filter(item => sceneIds.some(id => isSceneBed(item, productionId, id)))
            .sort((a, b) => a.id.localeCompare(b.id)).map(item => ({ key: item.id, value: item }));
          // Narrow the response only. Retain the existing full-inventory freshness check.
          revisionOrDigest = artifactsFence(bundle);
          break;
        }
        assertArgs(args, ["artifactId"]);
        const artifactId = args["artifactId"] === undefined ? undefined : ArtifactIdSchema.parse(args["artifactId"]);
        readTarget = target("artifacts", artifactId ? `artifact:${artifactId}` : bundle.meta.worldId);
        rows = bundle.artifacts.filter(artifact => !artifactId || artifact.id === artifactId).sort((a, b) => a.id.localeCompare(b.id)).map((artifact) => ({ key: artifact.id, value: artifact }));
        revisionOrDigest = artifactsFence(bundle, artifactId);
        break;
      }
      case "list_voices": {
        assertArgs(args, []);
        readTarget = target("voices", bundle.meta.worldId);
        rows = [
          ...(await this.deps.getVoiceCatalogue?.() ?? []).filter(voice => !voice.unavailableReason && !voice.narratorCopy).map(voice => ({
            key: `catalogue:${JSON.stringify([voice.provider, voice.model, voice.voiceId])}`,
            value: { kind: "catalogue", voice: { provider: voice.provider, model: voice.model, voiceId: voice.voiceId,
              label: voice.label, attributes: voice.attributes, facets: voice.facets, local: voice.local,
              readsClone: voice.readsClone, readsDesigned: voice.readsDesigned } },
          })),
          ...bundle.clonedVoices.map((voice) => ({ key: `cloned:${voice.id}`, value: { kind: "cloned", voice } })),
          ...bundle.sheets.filter((sheet) => sheet.voice !== undefined).map((sheet) => ({ key: `sheet:${sheet.id}`, value: { kind: "assignment", sheetId: sheet.id, version: sheet.version, voice: sheet.voice } })),
        ].sort((a, b) => a.key.localeCompare(b.key));
        revisionOrDigest = voicesFence(bundle);
        // The receipt fences world assignments; the selected catalogue target is checked at
        // quote and approval. Pagination also fences the advisory runtime catalogue itself.
        cursorFence = conversationActionDigest({ world: revisionOrDigest, rows });
        break;
      }
      case "list_productions":
        assertArgs(args, []);
        readTarget = target("production-metadata", bundle.meta.worldId);
        rows = [...bundle.productions].sort((a, b) => a.meta.id.localeCompare(b.meta.id)).map((production) => ({ key: production.meta.id, value: production.meta }));
        revisionOrDigest = productionsFence(bundle);
        break;
      case "list_series":
        assertArgs(args, []);
        readTarget = target("series", bundle.meta.worldId);
        rows = [...bundle.series].sort((a, b) => a.id.localeCompare(b.id)).map((series) => ({ key: series.id, value: series }));
        revisionOrDigest = seriesFence(bundle);
        break;
      case "get_production_metadata": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const production = productionOf(bundle, productionId);
        readTarget = target("production-metadata", productionId);
        // A music production's album beside its metadata: its tracks by id, their lyrics and its cover.
        rows = production ? [
          { key: "metadata", value: production.meta },
          ...(productionShape(production.meta).isMusic ? [{ key: "music", value: production.music ?? EMPTY_MUSIC_RECORD }] : []),
        ] : [];
        revisionOrDigest = productionMetadataFence(bundle, productionId);
        break;
      }
      case "get_readiness": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId"), production = productionOf(bundle, productionId);
        const readiness = production ? deriveProductionReadiness(bundle, production, await this.deps.getExports?.() ?? []) : null;
        readTarget = target("readiness", productionId);
        rows = readiness ? [{ key: "0:production", value: { kind: "production", productionId, title: readiness.title, ready: readiness.ready, checks: readiness.checks, lastExport: readiness.lastExport } },
          ...readiness.scenes.map((scene,index) => ({ key: `1:${padded(index)}`, value: { kind: "scene", ...scene } }))] : [];
        revisionOrDigest = productionReadinessFence(readiness);
        break;
      }
      case "get_story": {
        assertArgs(args, ["productionId", "section"]);
        const productionId = requireString(args, "productionId");
        const production = productionOf(bundle, productionId);
        const section = args["section"];
        if (section !== undefined && section !== "overview") throw new TargetReadError("section must be overview");
        readTarget = target("story", `${productionId}${section === "overview" ? ":overview" : ""}`);
        rows = [
          ...(production?.story ? [{ key: "overview", value: production.story }] : []),
          // The style the book is written in rides with the overview (turn 128), so every draft
          // and every revision reads it in the one read they already make.
          ...(production?.proseStyle ? [{ key: "style", value: production.proseStyle }] : []),
          ...(section === "overview" ? [] : chunks(production?.treatment ?? "")),
        ];
        revisionOrDigest = storyFence(production, section);
        break;
      }
      case "get_season": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const season = productionOf(bundle, productionId)?.season;
        readTarget = target("seasons", productionId);
        rows = season
          ? [
              { key: "metadata", value: { ...season, arcs: undefined } },
              ...(season.arcs ?? []).map((arc, index) => ({ key: `arc:${padded(index)}:${arc.id}`, value: arc })),
            ]
          : [];
        revisionOrDigest = seasonFence(productionOf(bundle, productionId));
        break;
      }
      case "list_episodes": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const episodes = productionOf(bundle, productionId)?.episodes ?? [];
        readTarget = target("episodes", productionId);
        rows = [...episodes].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((episode) => ({ key: `${padded(episode.order)}:${episode.id}`, value: episode }));
        revisionOrDigest = episodesFence(productionOf(bundle, productionId));
        break;
      }
      case "list_chapters": {
        assertArgs(args, ["productionId", "section"]);
        const productionId = requireString(args, "productionId");
        const section = args["section"];
        if (section !== undefined && section !== "plan") throw new TargetReadError("section must be plan");
        const production = productionOf(bundle, productionId);
        const chapters = section === "plan" ? chapterPlans(production?.chapters ?? []) : production?.chapters ?? [];
        readTarget = target("chapters", section === "plan" ? `${productionId}::plan` : productionId);
        // Each summary says what the book calls the chapter (issue 3215): order counts an unnumbered
        // prologue, and Arke cited the book's Chapter 1 as chapter 2. It is derived from the titles
        // and order the fence already covers.
        rows = [...chapters].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
          .map((chapter) => ({ key: `${padded(chapter.order)}:${chapter.id}`, value: { ...chapter, called: chapterCalled(production?.chapters ?? [], chapter) } }));
        revisionOrDigest = chaptersFence(production, section);
        break;
      }
      case "get_chapter": {
        assertArgs(args, ["productionId", "chapterId", "section"]);
        const productionId = requireString(args, "productionId");
        const chapterId = requireString(args, "chapterId");
        const chapter = productionOf(bundle, productionId)?.chapters.find((entry) => entry.id === chapterId || entry.file === chapterId);
        const section = args["section"];
        if (section !== undefined && section !== "plan" && section !== "ending" && section !== "beats" && section !== "audio-studio" && section !== "audiobook") throw new TargetReadError("section must be plan, ending, beats, audio-studio or audiobook");
        if (section === "audiobook") {
          // Measured from each block's current take on every read, so it is fenced on the takes
          // as well as the chapter: a reread between pages starts the read again.
          if (!chapter || !this.deps.getChapterQuiet) throw new TargetReadError("The audiobook reading is unavailable for this chapter");
          const quiet = await this.deps.getChapterQuiet(productionId, chapter.file);
          readTarget = target("chapters", `${productionId}:${chapter.id}:audiobook`);
          revisionOrDigest = chapterFence(productionOf(bundle, productionId), chapterId);
          cursorFence = fence({ chapter: revisionOrDigest, takes: quiet.takes });
          rows = [{ key: "metadata", value: { chapterId: quiet.chapterId, title: quiet.title, usualDb: quiet.usualDb, measured: quiet.measured, unmeasured: quiet.unmeasured } },
            ...quiet.blocks.map((block) => ({ key: `block:${block.key}`, value: block }))];
          break;
        }
        if (section === "audio-studio") {
          // An audio drama's episode is arranged as a chapter is, by its stem (issue 1882).
          const episode = chapter ? undefined : studioEpisode(productionOf(bundle, productionId), chapterId);
          if (!chapter && !episode || !this.deps.getAudioStudio) throw new TargetReadError("Audio Studio is unavailable for this chapter or episode");
          const subject = chapter?.id ?? episode!;
          const studio = await this.deps.getAudioStudio(productionId, chapter?.file ?? episode!);
          const score = episode ? productionOf(bundle, productionId)?.episodeScripts?.find(e => episodeScriptFile(e.script.episode) === episode + ".json") : undefined;
          readTarget = target("chapters", `${productionId}:${subject}:audio-studio`);
          cursorFence = fence({ base: studio.base, proposals: studio.proposals, unavailable: studio.unavailable, ...(score ? { score: score.hash } : {}) });
          rows = [{ key: "metadata", value: { chapterId: subject, base: studio.base, revision: studio.revision, sampleRate: 48000, manuscriptHash: studio.state.manuscriptHash, master: studio.state.master } },
            ...(score ? dramaSoundRows(score.script, score.hash, studio) : []),
            ...studio.state.tracks.map(track => ({ key: `track:${track.id}`, value: track })),
            ...studio.state.clips.map(clip => ({ key: `clip:${clip.id}`, value: clip })),
            ...studio.state.passages.map(passage => ({ key: `passage:${passage.id}`, value: { ...passage, text: studio.passages.find(entry => entry.key === passage.key)?.text } })),
            ...studio.state.omissions.map(omission => ({ key: `omission:${omission.id}`, value: omission })),
            ...(studio.proposals ?? []).flatMap(proposal => [{ key: `proposal:${proposal.id}`, value: { id: proposal.id, status: proposal.status, resultRevision: proposal.resultRevision, versions: proposal.versions.map(({ commands, ...version }) => ({ ...version, commandCount: commands.length })) } }, ...proposal.versions.flatMap(version => version.commands.map((command, index) => ({ key: `proposal:${proposal.id}:${padded(version.number)}:${padded(index)}`, value: command })))])];
          revisionOrDigest = chapter ? chapterFence(productionOf(bundle, productionId), chapterId) : audioStudioSubjectFence(productionOf(bundle, productionId), subject);
          break;
        }
        if (section === "plan") {
          readTarget = target("chapters", `${productionId}:${chapter?.id ?? chapterId}:plan`);
          rows = chapter ? [{ key: "plan", value: chapter }] : [];
          revisionOrDigest = chapterFence(productionOf(bundle, productionId), chapterId);
          break;
        }
        const body = chapter && this.deps.getChapterBody ? await this.deps.getChapterBody(productionId, chapter.file) : null;
        if (section === "beats") {
          // The beats the audiobook's director named (design turn 201), each placed at the paragraph
          // its first block begins: a key is `p<paragraph>.<n>`. They are the units an adaptation
          // judges (SPEC-052 R-17); a chapter never grouped by beats has none, and says so.
          const beats = chapter && this.deps.getChapterBeats ? await this.deps.getChapterBeats(productionId, chapter.file) : null;
          const paragraphs = chapterParagraphs(body ?? "");
          readTarget = target("chapters", `${productionId}:${chapter?.id ?? chapterId}:beats`);
          rows = chapter ? [{ key: "beats", value: { chapterId: chapter.id, title: chapter.title, beats: (beats ?? []).map((beat) => {
            const at = /^p(\d+)\./.exec(beat.start);
            const paragraph = at ? Number(at[1]) : null;
            const opens = paragraph !== null ? paragraphs[paragraph]?.slice(0, 160) : undefined;
            return { ...(beat.name !== undefined ? { name: beat.name } : {}), ...(beat.whose !== undefined ? { whose: beat.whose } : {}),
              ...(paragraph !== null ? { paragraph: paragraph + 1 } : {}), ...(opens !== undefined ? { opens } : {}) };
          }) } }] : [];
          revisionOrDigest = chapterFence(productionOf(bundle, productionId), chapterId);
          break;
        }
        if (section === "ending") {
          if (chapter && body === null) throw new TargetReadError("The previous chapter could not be read.");
          const paragraphs = (body ?? "").trim().split(/\n\s*\n/).slice(-3).join("\n\n");
          readTarget = target("chapters", `${productionId}:${chapter?.id ?? chapterId}:ending`);
          rows = chapter ? [{ key: "ending", value: { chapterId: chapter.id, title: chapter.title, ending: paragraphs.slice(-6_000), truncated: paragraphs.length > 6_000 } }] : [];
          revisionOrDigest = chapterFence(productionOf(bundle, productionId), chapterId);
          break;
        }
        // The full record beside the chapter (turn 129): the summary carries only its stamp and
        // placings, and a question about what a character learned is answered from the lines.
        const continuity = chapter && this.deps.getChapterContinuity ? await this.deps.getChapterContinuity(productionId, chapter.file) : null;
        const voices = chapter && this.deps.getChapterVoices ? await this.deps.getChapterVoices(productionId, chapter.file) : null;
        // The receipt names the chapter by its id whichever spelling was asked for, so an edit
        // that names it the other way still matches (codex on PR 899).
        readTarget = target("chapters", `${productionId}:${chapter?.id ?? chapterId}`);
        rows = chapter
          ? [
              { key: "metadata", value: chapter },
              ...(continuity !== null ? [{ key: "continuity", value: continuity }] : []),
              ...(voices !== null ? voiceRows(voices) : []),
              ...chunks(body ?? ""),
            ]
          : [];
        // Fenced on the summary's content hash rather than the body read here, so the action
        // check can re-observe the same fence from the bundle (codex on PR 899).
        revisionOrDigest = chapterFence(productionOf(bundle, productionId), chapterId);
        break;
      }
      case "list_scenes": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const scenes = sortScenes(productionOf(bundle, productionId)?.scenes ?? []);
        readTarget = target("scenes", productionId);
        rows = scenes.map((scene, index) => ({
          key: `${padded(index)}:${scene.id}`,
          value: {
            id: scene.id,
            number: scene.number,
            order: scene.order,
            slug: scene.slug,
            title: scene.title,
            synopsis: scene.synopsis,
            status: scene.status,
            version: scene.version,
            scriptBlocks: scene.script?.blocks.length ?? 0,
            shots: orderedShots(scene).length,
            structure: "flow" in scene ? "graph" : "linear",
          },
        }));
        revisionOrDigest = scenesFence(productionOf(bundle, productionId));
        break;
      }
      case "get_scene": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const scene = sceneOf(productionOf(bundle, productionId), sceneId);
        readTarget = target("scenes", sceneTargetId(productionId, sceneId));
        const coverage = scene && scriptCoverageDigests(scene);
        rows = scene
          ? [
               { key: "metadata", value: Object.fromEntries(Object.entries(scene).filter(([key]) => !["script", "shots", "flow"].includes(key))) },
               ...(isGraphScene(scene)
                 ? [{ key: "structure", value: { kind: "scene-flow", flow: canonicalSceneFlow(scene.flow) } }]
                 : []),
               ...(scene.script?.blocks ?? []).map((block, index) => ({
                 key: `script:${padded(index)}:${block.id}`,
                 value: { kind: "script-block", block, citation: !coverage || coverage.ambiguous.has(block.id)
                   ? null : { blockId: block.id, textDigest: coverage.digests.get(block.id) } },
               })),
              ...orderedShots(scene).map((shot, index) => ({ key: `shot:${padded(index)}:${shot.id}`, value: { kind: "shot", shot } })),
            ]
          : [];
        revisionOrDigest = sceneFence(productionOf(bundle, productionId), sceneId);
        break;
      }
      case "prepare_take_score": {
        assertArgs(args, ["productionId", "sceneId", "approvalId", "clipIds", "resolution", "sound", "retakeFor"]);
        const { cursor: _cursor, limit: _limit, ...input } = args;
        const message = InspectTakeSchema.parse({ ...input, kind: "inspect-take-score", worldId: lease.worldId, requestId: ulid() });
        if (!this.deps.inspectTake) throw new Error("Open the scene in Studio to prepare a Take Score.");
        const result = await this.deps.inspectTake(message);
        // Keep the exact prompt, media, paths and authorizations on the director's screen.
        const scene = message.productionId + ":" + message.sceneId;
        const prepared = result.ok ? takeScoreTarget(result.request) : null;
        readTarget = target("scenes", prepared ?? scene + ":take-score");
        const value = result.ok ? {
          status: "prepared", provider: result.request.provider, model: result.request.model,
          duration: result.request.duration, resolution: result.request.resolution, sound: result.request.sound,
          pictures: result.request.inputImages.length, recordings: result.request.inputAudios.length,
          estimatedCredits: result.request.estimate.totalHundredths / 100, liveQuote: false, sent: false,
          review: !prepared ? "Open Takes and select this group to review the request." :
            message.retakeFor ? "Review the retake from the original return." :
            "Choose Review Take Score on this reply to check the exact request in Takes before getting a live price.",
        } : { status: "blocked", reason: result.reason };
        rows = [{ key: "take-score", value }];
        revisionOrDigest = result.ok ? result.digest : productionReadFence(rows);
        break;
      }
      case "get_returned_take_review": {
        assertArgs(args, ["productionId", "sceneId", "shotId", "takeId"]);
        const productionId = requireString(args, "productionId"), sceneId = requireString(args, "sceneId");
        const shotId = requireString(args, "shotId"), takeId = requireString(args, "takeId");
        const production = productionOf(bundle, productionId);
        const take = production?.takes.find(item => item.id === takeId);
        const review = production && take && topviewReturnReview(production, take, shotId, bundle.artifacts);
        readTarget = target("scenes", productionId + ":" + sceneId + ":return:" + takeId + ":" + shotId);
        rows = review && review.decision.request.sceneId === sceneId ? [{ key: "return", value: {
          takeId, shotId, requestedFrames: review.requestedFrames, sourceFrames: review.sourceFrames,
          hasAudio: review.info?.hasAudio ?? null, dialogueCues: review.dialogue.cues.length,
          issues: review.issues, changedScene: !!review.changedScene, sound: review.decision.request.sound,
          review: "Open the returned take in Takes to compare picture and sound before placement.",
        } }] : [];
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "get_scene_animatic": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        readTarget = target("scenes", animaticTargetId(productionId, sceneId));
        rows = animaticRows(bundle, productionId, sceneId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "get_scene_sound": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        readTarget = target("scenes", sceneSoundTargetId(productionId, sceneId));
        rows = sceneSoundRows(bundle, productionId, sceneId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "get_scene_script": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const production = productionOf(bundle, productionId);
        const scene = sceneOf(production, sceneId);
        readTarget = target("scenes", sceneScriptTargetId(productionId, sceneId));
        rows = (scene?.script?.blocks ?? []).map((block, index) => ({ key: `${padded(index)}:${block.id}`, value: block }));
        revisionOrDigest = sceneScriptFence(production, sceneId);
        break;
      }
      case "get_script_against_chapter": {
        /*
         * A scene's script held to the chapter it was adapted from (issue 3509). A scene does not
         * record its chapter, so the chapter is named, by the book's production and its id. Compact,
         * as a chapter's beats are: counts, then only the lines changed or missing, each with its
         * paragraph cut short, then the narration that reports talk. Found lines are counted: a
         * re-adaptation keeps them, and the script read already shows where.
         */
        assertArgs(args, ["productionId", "sceneId", "chapter"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const named = args["chapter"] as Record<string, unknown> | null | undefined;
        const bookId = named?.["productionId"], chapterId = named?.["chapterId"];
        if (typeof named !== "object" || named === null || Array.isArray(named) || Object.keys(named).some((key) => key !== "productionId" && key !== "chapterId") ||
          typeof bookId !== "string" || !bookId.trim() || typeof chapterId !== "string" || !chapterId.trim()) {
          throw new TargetReadError("chapter must name the chapter, by the book's production and its own id: { productionId, chapterId }");
        }
        const scene = sceneOf(productionOf(bundle, productionId), sceneId);
        const chapter = productionOf(bundle, bookId)?.chapters.find((entry) => entry.id === chapterId || entry.file === chapterId);
        // The receipt names the chapter by its id whichever spelling was asked for, as get_chapter's does.
        readTarget = target("scenes", scriptAgainstChapterTargetId(productionId, sceneId, bookId, chapter?.id ?? chapterId));
        revisionOrDigest = scriptAgainstChapterFence(bundle, productionId, sceneId, bookId, chapter?.id ?? chapterId);
        if (!scene || !chapter) { rows = []; break; }
        const body = this.deps.getChapterBody ? await this.deps.getChapterBody(bookId, chapter.file) : null;
        if (body === null) throw new TargetReadError("The chapter's prose could not be read.");
        rows = scriptAgainstChapterRows(scene, productionId, bookId, chapter, scriptAgainstChapter(body, scene.script?.blocks ?? []));
        break;
      }
      case "get_scene_shots": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const scene = sceneOf(productionOf(bundle, productionId), sceneId);
        const shots = scene ? orderedShots(scene) : [];
        readTarget = target("shots", `${sceneTargetId(productionId, sceneId)}:shots`);
        rows = shots.map((shot, index) => ({ key: `${padded(index)}:${shot.id}`, value: shot }));
        revisionOrDigest = shotsFence(productionOf(bundle, productionId), sceneId);
        break;
      }
      case "get_scene_stage": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const scene = sceneOf(productionOf(bundle, productionId), sceneId);
        readTarget = target("stage", `${sceneTargetId(productionId, sceneId)}:stage`);
        rows = stageRows(scene);
        revisionOrDigest = stageFence(productionOf(bundle, productionId), sceneId);
        break;
      }
      case "get_place_plan": {
        assertArgs(args, ["productionId", "sheetId", "sceneId"]);
        const productionId = SlugSchema.parse(args["productionId"]);
        const sheetId = SlugSchema.parse(args["sheetId"]);
        const sceneId = SceneIdSchema.optional().parse(args["sceneId"]);
        if (bundle.meta.worldId !== lease.worldId || lease.productionId !== productionId)
          throw new TargetReadError("Read the place Plan from its production conversation in the open world.");
        const records = placePlanReadRows(bundle, productionId, sheetId, sceneId);
        if (!records) throw new TargetReadError("That location or scene is unavailable in this production, or the scene is set somewhere else.");
        readTarget = target("place-plan", placePlanTargetId(productionId, sheetId, sceneId));
        rows = records;
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "get_scene_boards": {
        assertArgs(args, ["productionId", "sceneId"]);
        const productionId = requireString(args, "productionId");
        const sceneId = requireString(args, "sceneId");
        const scene = sceneOf(productionOf(bundle, productionId), sceneId);
        readTarget = target("boards", `${sceneTargetId(productionId, sceneId)}:boards`);
        const production = productionOf(bundle, productionId);
        // Without the host's routes (a bare read in tests or tools) nothing is packed: a guessed cap
        // would show seams the frame run never cuts at.
        const limits = scene && production && this.deps.getBoardLimits ? await this.deps.getBoardLimits(productionId) : undefined;
        rows = scene ? [{ key: "boards", value: { controls: scene.boards ?? null, board: scene.board ?? null, storyboard: scene.storyboard ?? null,
          packed: production && limits !== undefined ? packedBoardsRead(scene, production, bundle.sheets, limits) : null } }] : [];
        revisionOrDigest = boardsFence(production, sceneId);
        break;
      }
      case "list_takes": {
        assertArgs(args, ["productionId", "sceneId", "shotId", "detail"]);
        const productionId = requireString(args, "productionId");
        const production = productionOf(bundle, productionId);
        if (args["sceneId"] !== undefined && args["shotId"] !== undefined) throw new TargetReadError("Give sceneId or shotId, not both.");
        if (args["detail"] !== undefined && args["detail"] !== "brief") throw new TargetReadError("detail may only be brief.");
        briefTakes = args["detail"] === "brief";
        lookedAt = production;
        /*
         * One scene's takes (issue 3380, SPEC-041 R-129). The owner's film had 805 rows. Past the
         * reviews and choices each row is a take with its whole prompt and request, a page of them
         * ten times a review page, and Arke reached 380 before its turn ran out: no video card
         * could be put up at all. A card on one scene reads no take of another.
         */
        if (args["sceneId"] !== undefined) {
          const sceneId = SceneIdSchema.safeParse(args["sceneId"]);
          if (!sceneId.success) throw new TargetReadError("sceneId must be a scene id, such as sc_04");
          readTarget = target("takes", takesTargetId(productionId, sceneId.data));
          rows = sceneTakeRows(production, sceneId.data);
          revisionOrDigest = shareFence("scene", rows);
          break;
        }
        const shotId = optionalString(args, "shotId");
        /*
         * One shot's takes, its reviews and its choice. Asked for shot 3's chosen take on 0.5.137,
         * Arke met 749 rows twenty at a time, reviews first, and gave up and transcribed an export
         * instead. A shot's read is its own target: it stands for the production's only on a card
         * that reads nothing of the takes but that shot's (issue 3380).
         */
        if (shotId !== undefined) {
          // A scene's read and a shot's are told apart by their ids, so neither may pass for the other.
          if (!ShotIdSchema.safeParse(shotId).success) throw new TargetReadError("shotId must be a shot id, such as sh_12");
          rows = takeRows(production, shotTakeShare(production, shotId));
          readTarget = target("takes", takesTargetId(productionId, shotId));
          revisionOrDigest = shareFence("shot", rows);
          break;
        }
        readTarget = target("takes", productionId);
        rows = takeRows(production);
        revisionOrDigest = takesFence(production);
        break;
      }
      case "list_generation_routes": {
        assertArgs(args, []);
        if (!this.deps.getGenerationRouteRows) throw new TargetReadError("Generation routes are unavailable.");
        rows = [...this.deps.getGenerationRouteRows()];
        readTarget = target("generation-routes", lease.worldId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "list_bench_sessions":
      case "get_bench_session": {
        assertArgs(args, tool === "get_bench_session" ? ["sessionId"] : []);
        const sessionId = tool === "get_bench_session" ? requireString(args, "sessionId") : undefined;
        if (!this.deps.getBenchRows) throw new TargetReadError("Bench records are unavailable.");
        rows = [...this.deps.getBenchRows(sessionId)];
        readTarget = target("bench", sessionId ?? lease.worldId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "list_frame_runs": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        productionOf(bundle, productionId);
        if (!this.deps.getFrameRunRows) throw new TargetReadError("Frame run records are unavailable.");
        const records = await this.deps.getFrameRunRows(productionId);
        rows = [...records];
        readTarget = target("frame-runs", productionId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "list_voice_samples": {
        assertArgs(args, []);
        if (!this.deps.getAudioRights) throw new TargetReadError("Current voice-sample rights are unavailable.");
        rows = voiceSampleReadRows(bundle, await this.deps.getAudioRights());
        readTarget = target("voice-samples", lease.worldId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "list_performances":
      case "get_audio_cut":
      case "list_editor_requests": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const production = productionOf(bundle, productionId);
        rows = tool === "list_performances" ? performanceReadRows(production)
          : tool === "get_audio_cut" ? audioCutReadRows(production) : editorRequestReadRows(production);
        readTarget = target(tool === "list_performances" ? "performances" : tool === "get_audio_cut" ? "audio-cut" : "editor-requests", productionId);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "review_cut_repeats": {
        assertArgs(args, ["productionId", "revision", "block", "pictureFingerprint"]);
        const productionId = SlugSchema.parse(args["productionId"]), revision = args["revision"], block = args["block"] ?? 0;
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
          typeof block !== "number" || !Number.isSafeInteger(block) || block < 0) throw new TargetReadError("Use the saved timeline revision and a non-negative comparison block.");
        if (lease.worldId !== bundle.meta.worldId || (lease.productionId !== undefined && productionId !== lease.productionId))
          throw new TargetReadError("Review the cut in the leased world and production.");
        if (!this.deps.getCutRepeatRows) throw new TargetReadError("Cut repeat measurement is unavailable on this host.");
        const fingerprint = optionalString(args, "pictureFingerprint");
        if (fingerprint !== undefined && !/^sha256:[a-f0-9]{64}$/.test(fingerprint)) throw new TargetReadError("Use the pictureFingerprint from the first comparison block.");
        rows = await this.deps.getCutRepeatRows(lease, productionId, revision, block, fingerprint);
        // An editor request requires the full timeline target, whose id is the production slug.
        readTarget = target("timeline", `${productionId}:cut-repeats:${revision}:${block}`);
        revisionOrDigest = productionReadFence(rows);
        break;
      }
      case "get_timeline": {
        assertArgs(args, ["productionId", "section"]);
        const productionId = requireString(args, "productionId");
        if (args["section"] !== undefined && args["section"] !== "cut") throw new TargetReadError("section may only be cut.");
        const production = productionOf(bundle, productionId);
        readTarget = target("timeline", productionId);
        /*
         * The cut alone (issue 3414): the owner's film read as 3,500 rows, most of them what could
         * be placed rather than what is — the library, every shot of every scene, every take with
         * its whole compiled prompt, the shelf — and Arke stopped at the first of 175 pages before
         * it could put a board on the timeline. Fenced as the whole read, so it stands where that does.
         */
        const generation = this.deps.timelineReadGeneration?.();
        if (args["section"] === "cut") {
          const projection = timelineProjection(generation, production);
          rows = projection.cut ??= timelineRows(production, bundle.artifacts, bundle.sheets, true);
        } else {
          rows = timelineRows(production, bundle.artifacts, bundle.sheets);
        }
        revisionOrDigest = timelineFence(production, bundle.artifacts, generation);
        break;
      }
      case "get_spine": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const production = productionOf(bundle, productionId);
        readTarget = target("spine", productionId);
        rows = spineRows(production, bundle.artifacts);
        // A song is measured in a second or two and then kept. A read never waits out a long
        // one: it says the song is still being measured, and the next read has it.
        const measuring = production?.spine ? this.deps.getSongSections?.(productionId) : undefined;
        const song = spineSongRow(production, bundle.artifacts, measuring === undefined ? undefined
          : await within(measuring, SONG_MEASURE_WAIT_MS, { status: "unavailable", reason: "The song is still being measured. Read get_spine again shortly." }));
        if (song !== null) rows = [...rows, song].sort((a, b) => a.key.localeCompare(b.key));
        revisionOrDigest = spineFence(production, bundle.artifacts);
        break;
      }
      case "get_routing": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const routing = productionOf(bundle, productionId)?.routing;
        readTarget = target("routing", productionId);
        rows = routing
          ? [
              { key: "metadata", value: { version: routing.version, start: routing.start, ...(routing.schemaVersion ? { schemaVersion: routing.schemaVersion } : {}) } },
              ...(routing.facts ?? []).map((fact, index) => ({ key: `fact:${padded(index)}:${fact.id}`, value: { kind: "fact", fact } })),
              ...(routing.presentation ?? []).map((presentation, index) => ({ key: `presentation:${padded(index)}:${presentation.sceneId}`, value: { kind: "presentation", presentation } })),
              ...routing.choices.map((choice, index) => ({ key: `choice:${padded(index)}:${choice.id}`, value: { kind: "choice", choice } })),
              ...routing.endings.map((ending, index) => ({ key: `ending:${padded(index)}:${ending.sceneId}`, value: { kind: "ending", ending } })),
              ...routing.excluded.map((excluded, index) => ({ key: `excluded:${padded(index)}:${excluded.sceneId}`, value: { kind: "excluded", excluded } })),
              ...routing.groups.map((group, index) => ({ key: `group:${padded(index)}:${group.id}`, value: { kind: "group", group } })),
            ]
          : [];
        revisionOrDigest = routingFence(productionOf(bundle, productionId));
        break;
      }
      case "list_plans": {
        assertArgs(args, ["productionId"]);
        const productionId = requireString(args, "productionId");
        const plans = this.deps.getPlans ? await this.deps.getPlans(productionId) : [];
        readTarget = target("plans", productionId);
        rows = plans.map(record => ({ key: `${record.plan.createdAt}:${record.plan.planId}`, value: record }));
        revisionOrDigest = plansFence(plans);
        break;
      }
      case "list_jobs": {
        assertArgs(args, ["productionId"]);
        const productionId = optionalString(args, "productionId");
        const jobs = (this.deps.getJobs?.() ?? []).filter((job) =>
          job.worldId === lease.worldId && (productionId === undefined || job.productionId === productionId));
        readTarget = target("jobs", productionId ?? lease.worldId);
        rows = [...jobs].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map((job) => ({ key: `${job.createdAt}:${job.id}`, value: safeJob(job) }));
        revisionOrDigest = jobsFence(jobs, lease.worldId, productionId);
        break;
      }
      case "list_build_items": {
        assertArgs(args, []);
        const items = this.deps.getBuildItems?.() ?? [];
        readTarget = target("founding-build", lease.worldId);
        rows = [...items].sort((a, b) => a.key.localeCompare(b.key)).map(item => ({ key: item.key, value: item }));
        revisionOrDigest = buildItemsFence(items);
        break;
      }
      case "list_exports": {
        assertArgs(args, ["productionId"]);
        const productionId = optionalString(args, "productionId");
        const exports = (await this.deps.getExports?.() ?? []).filter((entry) =>
          entry.worldId === lease.worldId && (productionId === undefined || entry.productionId === productionId));
        readTarget = target("exports", productionId ?? lease.worldId);
        rows = [...exports].sort((a, b) => a.id.localeCompare(b.id)).map((entry) => ({
          key: entry.id,
          value: safeExportRecord(entry),
        }));
        revisionOrDigest = exportsFence(exports, lease.worldId, productionId);
        break;
      }
    }

    // A brief takes read shows less of each take, never fewer takes, and keeps the whole read's
    // fence: what a card cites is the takes, not how much of them was shown (issue 3406). A kit's
    // brief read is the same promise for its reference takes (issue 3464).
    if (lookedAt !== undefined) rows = rows.map((row) => withLook(lookedAt, row, bundle));
    const briefKit = briefTakes && tool === "list_references";
    if (briefTakes) rows = rows.map(briefKit ? briefReferenceTakeRow : briefTakeRow);
    const inventory = tool === "list_references" || tool === "list_artifacts";
    return this.page(lease, args, readTarget, revisionOrDigest, inventory ? inventoryRows(rows) : pageableRows(rows), cursorFence, inventory, briefKit);
  }

  private page(
    lease: QueryLease,
    args: Record<string, unknown>,
    readTarget: ArkeReadTarget,
    revisionOrDigest: string,
    rows: readonly Row[],
    cursorFence = revisionOrDigest,
    inventory = false,
    briefKit = false,
  ): TargetReadOutcome {
    const cursor = args["cursor"] as string | undefined;
    let start = 0;
    if (cursor !== undefined) {
      const decoded = this.decodeCursor(lease, cursor);
      if (
        decoded.runId !== lease.runId ||
        decoded.requirement !== readTarget.requirement ||
        decoded.targetId !== readTarget.id
      ) {
        throw new TargetReadError("that cursor belongs to a different target");
      }
      if (decoded.fence !== cursorFence) {
        throw new TargetReadError("that target changed while it was being read; start again without a cursor");
      }
      const found = rows.findIndex((row) => row.key === decoded.after);
      if (found < 0) throw new TargetReadError("that cursor no longer identifies a row in this target");
      start = found + 1;
    }

    // A brief kit's rows are a few lines each, so its page is filled by size, as any other read's
    // is: twenty to a page still took four hundred takes and their reviews to thirty-odd pages.
    const limit = briefKit ? briefLimit(args["limit"]) : boundedLimit(args["limit"]);
    const budget = inventory && !briefKit ? INVENTORY_PAGE_CHARS : TARGET_READ_PAGE_CHARS;
    const selected: Row[] = [];
    for (const row of rows.slice(start, start + limit)) {
      // Reserve room for the target, digest, cursor and separate citation block. A page always
      // takes its first row, so a read never stalls on a cursor; records too large for a page were
      // split above, so even a single row cannot exceed the read's output budget.
      if (selected.length && pageChars([...selected, row]) > budget) break;
      selected.push(row);
    }
    const hasMore = start + selected.length < rows.length;
    const nextCursor = hasMore
      ? this.encodeCursor(lease, {
          version: 1,
          runId: lease.runId,
          requirement: readTarget.requirement,
          targetId: readTarget.id,
          fence: cursorFence,
          after: selected.at(-1)!.key,
        })
      : null;
    const result: ArkeTargetReadPage = {
      target: readTarget,
      observedRevisionOrDigest: revisionOrDigest,
      total: rows.length,
      nextCursor,
      complete: nextCursor === null,
      items: selected.map((row) => row.value),
    };
    return { result, status: rows.length === 0 ? "empty" : "complete" };
  }

  private encodeCursor(lease: QueryLease, payload: CursorPayload): string {
    const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const signature = createHmac("sha256", lease.token).update(body).digest("base64url");
    return `${body}.${signature}`;
  }

  private decodeCursor(lease: QueryLease, cursor: string): CursorPayload {
    const [body, signature, extra] = cursor.split(".");
    if (!body || !signature || extra !== undefined) throw new TargetReadError("that cursor is not valid");
    const expected = createHmac("sha256", lease.token).update(body).digest();
    let supplied: Buffer;
    try {
      supplied = Buffer.from(signature, "base64url");
    } catch {
      throw new TargetReadError("that cursor is not valid");
    }
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new TargetReadError("that cursor is not valid");
    }
    try {
      const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as CursorPayload;
      if (
        parsed.version !== 1 ||
        typeof parsed.runId !== "string" ||
        typeof parsed.requirement !== "string" ||
        typeof parsed.targetId !== "string" ||
        typeof parsed.fence !== "string" ||
        typeof parsed.after !== "string"
      ) {
        throw new Error("invalid cursor fields");
      }
      return parsed;
    } catch {
      throw new TargetReadError("that cursor is not valid");
    }
  }
}
