import { EMPTY_GUIDE_RECORD, GUIDE_RECORD_FILE, GuideRecordSchema } from "@arke-studio/contracts";
import { ProductionSetupOriginSchema, ScreenAdaptationRecordSchema } from "@arke-studio/contracts";
import { ComicPageRecordSchema, ComicScriptSchema, ComicSettingsSchema, type ComicPageRecord, type ComicScript } from "@arke-studio/contracts";
import { parseDesignedVoices, type WorldDesignedVoice } from "@arke-studio/contracts";
import { isWorldImagePath } from "@arke-studio/contracts";
import { BorrowedImageOriginSchema, type BorrowedImageOrigin, TakeDialogueFeedbackSchema, type TakeDialogueFeedback, TakeChecksRecordSchema, JoinVerdictRecordSchema } from "@arke-studio/contracts";
import { TakeLookRecordSchema } from "@arke-studio/contracts";
import { RehearsalSessionSchema, deriveRehearsalLines, PerformanceBibleEventSchema, foldPerformanceBible } from "@arke-studio/contracts";
import { AnimaticApprovalSchema, parseFinalSceneReviews, parseFindingReviews, parseReturnSyncReviews } from "@arke-studio/contracts";
import { PerformanceReviewDecisionSchema, PerformanceSelectionsSchema, PerformanceWordCheckSchema } from "@arke-studio/contracts";
import { PerformanceRecordSchema } from "@arke-studio/contracts";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { readTraversalFromDirectory } from "../productions/interactive.js";
import { readEditorRequestFileAt } from "../productions/editor-request-file.js";
import { basename, extname } from "node:path";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { join, sep } from "node:path";
import { discoverConversations } from "../world-chat/discover.js";
import { discoverBenchSessions } from "../bench/service.js";
import {
  BIBLE_PATH,
  CLONED_VOICES_PATH,
  parseVoiceLibrary,
  type ClonedVoice,
  ART_DIRECTION_PATH,
  ArtDirectionRecordSchema,
  ArtifactSidecarSchema,
  CanonEntrySchema,
  ChangeRecordSchema,
  ChapterFrontmatterSchema,
  type ChapterFrontmatter,
  chapterManuscriptWords,
  EpisodeSchema,
  ProductionNarrativeSchema,
  AudioDramaRecordSchema,
  MUSIC_RECORD_FILE,
  MusicRecordSchema,
  EpisodeScriptSchema,
  EpisodeTakesSchema,
  episodeScriptFile,
  episodeTakesFile,
  type EpisodeScript,
  type EpisodeTakes,
  type Episode,
  ProductionSchema,
  ProposalSchema,
  PropSchema,
  type Prop,
  PlacePlanSchema,
  type PlacePlan,
  checkPropName,
  propSlug,
  ReferenceKitSchema,
  HistoricalReviewDecisionSchema as ReviewDecisionSchema,
  RipplePreviewSchema,
  SeasonSchema,
  SeriesSchema,
  sortScenes,
  SelectionsSchema,
  ProductionSpineSchema,
  ProductionTimelineSchema,
  effectProposalFamilyView,
  CutFileSchema,
  TakeMediaInfoRecordSchema,
  type TakeMediaInfoRecord,
  SheetSchema,
  RoutingSchema,
  ChapterContinuitySchema,
  ChapterVoicesSchema,
  summariseVoices,
  type ChapterVoicesState,
  AudiobookBookSchema,
  ChapterAudiobookSchema,
  summariseAudiobook,
  type ChapterAudiobookState,
  ProseStyleSchema,
  StoryOverviewSchema,
  StoryProgressSchema,
  summariseContinuity,
  type ChapterContinuityState,
  TakeSchema,
  WorldMetaSchema,
  resolveArtDirection,
  type ArtDirectionOverride,
  type ArtDirectionRecord,
  type ProductionBundle,
  type Sheet,
  type SheetKind,
  type StagedProposal,
  type WorldBundle,
  type WorldMeta,
  type WorldProblem,
  linearizeSceneFlow,
  type SceneRecord,
} from "@arke-studio/contracts";
import { MarkdownFile, sha256 } from "./text-files.js";
import type { ScanCache } from "./scan-cache.js";
import { readBible } from "./bible.js";
import { projectReview } from "../gate/review.js";
import { SETTLED_FILE } from "../gate/proposals.js";
import { toExtendedLength, toPortable } from "./paths.js";
import { readChanges } from "./change-writer.js";
import { parseSceneRecord, SceneFlowRefused } from "../productions/scene-record.js";
import { SUPPORTED_SCHEMA_VERSION } from "./schema-versions.js";

/**
 * The world scan (SPEC-002 R-2, §2.12): parse and validate every entity, collecting per-file
 * failures instead of dying on the first — for a hand-editable format, one stray character
 * must never make a world inaccessible. Also produces the manifest (path → content hash) that
 * closed-world reconciliation compares against (R-28).
 */

/**
 * The newest world schema this build understands (SPEC-023 R-23, issue #403). Version 2 marks
 * a world that may contain durable conversations (`.conversations`, #70 §4.1) or the new-model
 * production entities (`medium`/`kind`, `series/`, `season.json`, `episodes/`, scene scripts).
 * Version 3 marks a world that may contain graph-backed scenes (SPEC-029 R-9, issue 583) —
 * scene files carrying `flow` and no `shots[]`.
 * Version 4 marks durable frame-run outcomes; version 5, typed Picture timelines; version 6,
 * scene-owned Stage blocking; version 7, Stage figure posture; version 8, camera-key easing;
 * version 9, deterministic camera rigs; version 10, the prose style a book is written in
 * (`prose-style.json`, turn 128) — fenced so a build that cannot read it refuses the world rather
 * than drafting without the style every draft is promised to hold to. Version 11 fences AI Stage
 * geometry, animation, inspection provenance and encoded video metadata.
 * Worlds are born at 1 and raised lazily by the first write that needs the boundary, so a
 * world that never uses those features stays openable by older builds; a build older than the
 * boundary refuses a newer-schema world by name instead of silently dropping strict-parse
 * failures or exporting private conversation state. That refusal is the whole point of the
 * boundary here: a build that only knows `shots[]` reads a graph scene as a parse failure and
 * drops it, so the scene would vanish from a world it was never meant to open.
 */
// Thirteen is a chapter's `source` (turn 131): an imported chapter's strict frontmatter names
// the file it came from, and a build without the field would drop the chapter on scan.
// Fourteen is a measured `hasVideo` on an artifact sidecar (PR 944): the strict sidecar parse
// fails on a build without the field, which drops the artifact and every clip that cites it.
// Fifteen adds chapter retirement to strict frontmatter (issue 888).
// Sixteen adds the dramatic question and ending to the strict story overview (issue 889).
// Seventeen persists chapter subjects on retriable conversation turns (issue 890).
// Eighteen adds artifact retirement to strict sidecars (issue 957).
// Twenty adds the last/key/overview images to the strict Stage playblast pin (issue 1043).
// Twenty-one adds gait/object speed ceilings; twenty-two adds performance ease/hold (#1044, #1046).
// Twenty-three is an audiobook take's sidecar (turn 146, SPEC-047 R-3): `generation.source`
// gains a member the strict union of an older build cannot parse, so it would drop every take.
// Twenty-four is a directed take's sidecar (SPEC-047 R-6, R-8): the direction's name, delivery
// and provider-text digest on the generation, which the first audiobook build reads as unknown.
// Twenty-six adds the evaluator version to the strict playblast pin (#1128).
// Twenty-seven is a world's own `models` on strict world.json and setup drafts (turn 153, #1235).
// Thirty-three is a direction's markers and words on a chapter audiobook (SPEC-047 R-40, R-43).
// Thirty-four is the performed reading, notes and book narrator (SPEC-047 R-44..R-46).
// Thirty-five adds the durable founding conversation carried into world chat.
// Forty-one adds a visual novel's beat to strict shots (turn 174).
// Forty-three is a direction's longer note, sounds and absent delivery (turn 181).
// Forty-four fences durable conversation inputs and their promotion (SPEC-045, issue 1138): an
// older build reads the conversation log tolerantly and would skip them, losing queued words.
// Forty-five is the book note, the chapter notes and where a speaker's note came from (turn 184).
// Forty-six is grouped reads and one loudness on takes, flags and the book (turn 185).
// Forty-seven is a picture set on a block of a chapter's audiobook (turn 186).
// Forty-eight is timing on an audiobook's blocks, its reactions, beds and sounds (turn 187).
// Forty-nine is a chapter's look and the look a picture was made under (turn 191c).
// Fifty and fifty-one are world chat's (production contexts; the Bench conversation).
// Fifty-two is a look chosen per character, the mood line and a look's close view (turn 193).
// Fifty-three protects durable conversation image receipts/disclosures and world image privacy.
// Fifty-four retains original landed-media hashes on immutable production takes.
// Fifty-five protects turn-local dependencies, frozen scene batches and prospective generation quotes.
// Fifty-six protects retained human Stage-review drafts and their Keep/discard binding.
// Fifty-eight adds durable chat transcription and exact timeline history cards (SPEC-051 T-7).
// Fifty-nine is a character's `shortName` on a strict sheet (design turn 194, rule 12b): a build
// without the field drops the sheet on scan, and with it the character.
// Sixty adds non-authorizing plan suggestions and derived-readiness receipts (SPEC-051 T-9).
// Sixty-one is the shot a made picture keeps on the chapter's audiobook record (design turn 194g).
// Sixty-two and sixty-three are the production conversation's frozen cards (SPEC-051).
// Sixty-four is where a picture's subject stands, for the audiobook's video (design turn 197b).
// Sixty-five is the looks chosen for one picture and held on its block until made (turn 193d).
// Sixty-six is the seams set by hand between a chapter's audiobook blocks (turn 198).
// Sixty-seven is the hash of each paragraph beside a chapter's cast, so an edit makes stale only
// the paragraphs it touches (turn 198, part B).
// Sixty-eight is a character's `narration` on a strict sheet (design turn 200): how a narrator plays
// them, which a build without the field would drop the sheet over.
// Sixty-nine is the beats a chapter was grouped by, named on its audiobook record (design turn 201).
// Seventy is the story a production setup is adapted from, on its strict draft (design turn 205).
// Seventy-one is a micro drama's Target, on the draft and on season.json (design turn 205).
// Seventy-two is a saved kit look's optional name (turn 207); seventy-three adds retained
// audiobook motion and exact-audio word timing to the strict chapter record (turn 208).
// Seventy-four adds procedural editor effects, independent audio reaction and granular
// protection, including retained Undo/Redo state (SPEC-053 R-17, R-21).
// 75: SPEC-053 immutable editor effect families and reviewed human decisions in request v2.
// 76: SPEC-054 exact-pair crossfades, independent protection and durable transition history.
// 77: SPEC-055 Air Particles, Pattern, physics, picture appearance and protected review.
// 78: expressive audiobook direction: longer character briefs, phrases and vocalizations.
// 79: immutable, leased agent media evidence and durable coverage receipts.
// 80: local measured speech evidence and transcript-grounded content review receipts.
// 82: expanded provider vocal events in persisted cadence plans and reactions.
// 84: a Stage location plate on the scene's strict blocking (issue 1818, design turn 229c).
// 85: a Stage set kit item on a strict set entry (issue 1819, design turn 229e).
// 86: the Stage's look — set materials and surfaces, lights and atmosphere on the blocking, and the
// look a playblast pin was drawn in (issue 1825, design turn 229a).
// 87: a camera key written in words (issue 1820, design turn 229a).
// 88: named poses, hand contacts and looks on performance marks (issue 1821, design turn 229d).
// 89: a board's cut animatic pinned on the scene's boards (issue 1824, design turn 229g).
// 90: an audio drama — the setup kind and its audio-drama.json plan (SPEC-057, issue 1857).
// 91: an audio drama's episode scripts (SPEC-057 R-83, issue 1858).
// 92: an audio drama's takes — drama-takes and the episode on a take's sidecar (SPEC-057 R-29, issue 1859).
// 93: a generated sound artifact (SPEC-057 R-48, issue 1860).
// 94: an audio drama's cast notes and review decisions in audio-drama.json (SPEC-057 R-85, issue 1861).
// 95: an audio drama's adaptation — chapter verdicts and kept reasons (SPEC-057 R-61, issue 1862).
// 96: an audio drama episode's Audio Studio arrangement — drama-mix (SPEC-057 R-67, issue 1863).
// 97: setup's narrator samples on the draft (SPEC-057 R-6, issue 1882).
// 98: what of an episode's mix was heard, with its notes — drama-mix `heard` (issue 1882).
// 99: retained prose-first sheet creation review on conversation action bindings (#2047).
// 100: exact retained conversation-candidate read receipts (#2048).
// 101: the exact prompt saved picture checks examined (#2011).
// 102: explicit chapter drafting intent survives queued turns and retries (#1928).
// 103: explicitly authored character identity aliases (#1944).
// 104: immutable performance identities in shared agent media receipts (#2103).
// 105: an explicit retained-picture look review on a chapter's pictures (#2126).
// 106: picture shapes — a picture's Tall and a book's shapes (design turn 235, #2164).
// 107: a chapter's own audiobook narrator, `chapterNarrators` on the book (SPEC-047 R-195).
// 108: a world's teasers, `teasers` on the Guide record (design turn 236, SPEC-059 R-24).
// 109: picture marks — a picture set at a sentence inside its block (design turn 237, SPEC-047 R-202).
// 110: music productions — `medium: "music"` and `music.json` (design turn 238, SPEC-060 R-1, R-4).
// 111: music in the Guide — a character's or place's `theme` and a `song` teaser (design turn 238, SPEC-059 R-35, R-36) —
// and World Chat's music cards (SPEC-060 R-19).
// 112: a music track's composer — the album's session and a take's length, instrumental and track (SPEC-060 R-9).
// 113: remembered story facts and conditional routing (SPEC-063, turn 240).
// 114: the graphic novel — comic.json, comic scripts and page takes (SPEC-064, issue 2219).
// 115: a graphic novel's style and adaptation — `style`, `adapts`, a panel's `source`, Arke's drafted pages (turns 248, 249).
// 116: the audiobook's opening and closing credits — `.audiobook/credits.json` and their reading record (turn 252, SPEC-047 R-215).
// 117: a comic page's picture review — `review` on a take and a `likeness` warning seen (turn 253, SPEC-064 R-67 – R-73).
// 118: a comic chapter's page plan and the cold read of Arke's draft — `plan` and `read` on its script (turn 254, SPEC-064 R-60 – R-66).
// 119: a graphic novel's setup offering the usual as one card, and a chapter plan's kept mysteries (turn 256).
// 120: an explicit source chapter for a graphic novel's pilot in its setup plan (issue 2252).
// 121: queued conversation inputs preserve the submitted model effort (issue 1138).
// 125: a reader's description and the story's end in the Guide — `description`, `drafted` and `story` (design turn 274, SPEC-059 R-39 – R-41).
// The numbers themselves are allocated in schema-versions.ts, which derives the newest.
export { SUPPORTED_SCHEMA_VERSION };

export class WorldOpenError extends Error {
  constructor(
    message: string,
    readonly reason: "not-a-world" | "schema-newer" | "unreadable",
  ) {
    super(message);
  }
}

export interface ScanResult {
  meta: WorldMeta;
  bundle: WorldBundle;
  problems: WorldProblem[];
  /** Authored text hashes; Bible participates in history checks but not reconciliation. */
  manifest: Record<string, string>;
  /** Hashes of measured take media — for staleness only; never an adoptable text path. */
  mediaManifest: Record<string, string>;
  /** Complete durable change-line count; the bundle carries only the latest 50 records. */
  changeCount: number;
  /** Latest durable file receipt, reused by history checks without retaining or rereading the log. */
  historyCommits: Record<string, { hash: string | null; version?: number; changeCount: number }>;
}

/** What counts as an image when reading a candidate off the disk rather than out of a record. */
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

/** The accepted key art, whatever format it came in as. `world-art.png` remains the usual one. */
const KEY_ART_NAMES = new Set([...IMAGE_EXTENSIONS].map((extension) => `world-art${extension}`));

/**
 * The world's accepted key art, or null. Exported because the picker's summaries are built
 * without a full scan — the registry has to answer this question the same way the bundle does,
 * or a card and the screen behind it disagree about which image the world has.
 */
export async function findKeyArt(dir: string): Promise<string | null> {
  return readdir(toExtendedLength(dir))
    .then((entries) => entries.filter((entry) => KEY_ART_NAMES.has(entry.toLowerCase())).sort()[0] ?? null)
    .catch(() => null);
}

/**
 * The one image waiting in a directory, as a portable path — or null for an absent directory,
 * an empty one, or one holding nothing we would serve. Sorted so the answer is stable rather
 * than whatever order the filesystem happened to hand back.
 */
async function firstImageIn(dir: string, relative: string, portable: string): Promise<string | null> {
  return (await imagesIn(dir, relative, portable))[0] ?? null;
}

/**
 * Every image in a landing directory, by name (design 65).
 *
 * Sorted by filename rather than by mtime, so the set is stable across scans and reads back in
 * the order the jobs were numbered — `candidate-1` before `candidate-2`, whichever finished
 * first. A directory that does not exist is an empty set, not an error: nothing is waiting.
 */
async function imagesIn(dir: string, relative: string, portable: string): Promise<string[]> {
  const entries = await readdir(toExtendedLength(join(dir, relative)))
    .then((names) => names.filter((name) => IMAGE_EXTENSIONS.has(extname(name).toLowerCase())).sort())
    .catch(() => [] as string[]);
  return entries.map((name) => `${portable}/${name}`);
}

/**
 * Every image staged for a generation to look at, by surface key (design 67).
 *
 * One image per key, and the key is the directory name. A world holding the pre-67 master-look
 * reference is read into the `master-look` key rather than losing it — nothing writes to that
 * path any more, so this fades on its own once the staged image is used or cleared.
 */
async function readStagedReferences(dir: string): Promise<Record<string, string>> {
  const staged: Record<string, string> = {};
  const legacy = await firstImageIn(dir, join("incoming", "master-look-ref"), "incoming/master-look-ref");
  if (legacy !== null) staged["master-look"] = legacy;
  const root = join("incoming", "staged-refs");
  for (const key of await listDir(join(dir, root))) {
    const image = await firstImageIn(dir, join(root, key), `incoming/staged-refs/${key}`);
    if (image !== null) {
      staged[key] = image;
      continue;
    }
    try {
      const parsed = JSON.parse(await readFile(join(dir, root, key, "world.json"), "utf8")) as { file?: unknown };
      if (typeof parsed.file === "string" && isWorldImagePath(parsed.file)) {
        const worldRoot = await realpath(dir);
        const target = await realpath(join(dir, parsed.file));
        if (target.startsWith(worldRoot + sep) && (await stat(target)).isFile()) {
          staged[key] = parsed.file;
          continue;
        }
      }
    } catch { /* A removed image leaves an empty slot. */ }
    // An artifact-backed slot (issue 305 §4) holds a pointer, never a copy: the staged path is
    // the artifact's own file, so clearing the slot removes this directory and nothing else.
    try {
      const raw = await readFile(toExtendedLength(join(dir, root, key, "artifact.json")), "utf8");
      const parsed = JSON.parse(raw) as { file?: unknown };
      if (typeof parsed.file === "string" && parsed.file.length > 0 && !parsed.file.includes("/") && !parsed.file.includes("\\")) {
        const target = join(dir, "artifacts", parsed.file);
        if (await stat(toExtendedLength(target)).then(() => true, () => false)) {
          staged[key] = `artifacts/${parsed.file}`;
        }
      }
    } catch {
      /* an empty or malformed slot simply stages nothing */
    }
  }
  return staged;
}

const SHEET_DIRS: ReadonlyArray<{ dir: string; type: SheetKind }> = [
  { dir: "characters", type: "character" },
  { dir: "locations", type: "location" },
  { dir: "factions", type: "faction" },
];

/**
 * The media hash a scan checks a measurement against, streamed and cached (Codex round 2).
 *
 * Read whole into a Buffer first, which is fine for a sidecar and ruinous for footage: a world
 * reload happens after routine mutations, so a multi-gigabyte take was re-read and re-hashed into
 * memory on every one of them — stalling the Electron main process to rebuild a snapshot.
 *
 * Streamed so the file never lands in memory at once, and memoised on identity — path, size and
 * mtime — so an unchanged take is hashed once per session rather than once per scan. Identity is
 * a cheap proxy and deliberately not the authority: when it changes the file is re-hashed, and
 * the hash is still what decides whether the measurement is believed.
 */
const mediaHashCache = new Map<string, { size: number; mtimeMs: number; ctimeMs: number; hash: string }>();

export async function hashMedia(absolutePath: string, signal?: AbortSignal): Promise<string | null> {
  signal?.throwIfAborted();
  const path = toExtendedLength(absolutePath);
  let identity;
  try {
    identity = await stat(path);
  } catch {
    signal?.throwIfAborted();
    return null;
  }
  signal?.throwIfAborted();
  const cached = mediaHashCache.get(path);
  // ctime as well as size and mtime (Codex round 3): copy, restore and repair tools preserve
  // mtime, and a same-size rewrite with a restored timestamp would otherwise return the previous
  // digest and keep a stale measurement alive. ctime moves whenever the bytes are written.
  // A heuristic still — a filesystem that reports none of the three faithfully would defeat it —
  // but one that costs nothing and closes the case a backup tool actually produces.
  if (
    cached &&
    cached.size === identity.size &&
    cached.mtimeMs === identity.mtimeMs &&
    cached.ctimeMs === identity.ctimeMs
  ) {
    return cached.hash;
  }
  try {
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(path, { signal })) digest.update(chunk as Buffer);
    signal?.throwIfAborted();
    const hash = `sha256:${digest.digest("hex")}`;
    mediaHashCache.set(path, { size: identity.size, mtimeMs: identity.mtimeMs, ctimeMs: identity.ctimeMs, hash });
    return hash;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

async function exists(path: string, signal?: AbortSignal): Promise<boolean> {
  signal?.throwIfAborted();
  try {
    await stat(toExtendedLength(path));
    signal?.throwIfAborted();
    return true;
  } catch {
    signal?.throwIfAborted();
    return false;
  }
}

async function listDir(path: string, signal?: AbortSignal): Promise<string[]> {
  signal?.throwIfAborted();
  try {
    const entries = await readdir(toExtendedLength(path));
    signal?.throwIfAborted();
    return entries;
  } catch {
    signal?.throwIfAborted();
    return [];
  }
}

async function read(path: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  return readFile(toExtendedLength(path), { encoding: "utf8", signal });
}

const scanIo = { exists, listDir, read };

/**
 * How many record files one of the scan's loops has in flight at once (issue 1841).
 *
 * Read one at a time, a large world's scan sat about 70% idle waiting on the disk: na-love-or-juju's
 * 3,898 artifact sidecars took 2.6 s in turn and 0.71 s sixteen at once. Sixteen is the figure
 * that was measured, and few enough open files at once that no platform minds. The one loop
 * inside another is a sheet's takes, read while the references walk is on that sheet, so that
 * walk can briefly hold two windows: thirty-two, still few.
 */
const SCAN_READ_AHEAD = 16;

/**
 * Each item beside what `load` found for it, in the order given, with up to sixteen loads ahead.
 *
 * Only the reading moves. The loop that consumes this still takes one item at a time in the order
 * it always has, so problems, the manifest's key order and every record list come out exactly as
 * a scan reading in turn made them — which is why `load` does I/O and pure parsing only, and never
 * touches the scan's shared state: a load runs out of turn, and its effects would too.
 *
 * Loads start in item order, so the one the loop waits on is never queued behind later ones, and
 * none starts more than sixteen ahead of the loop: read or reading, at most sixteen items' text is
 * held here at once, however slowly the loop gets through them (codex on PR 1887) — the take loop
 * hashes media between items, and unchecked the loads would read every remaining take meanwhile.
 */
async function* readAhead<T, R>(items: readonly T[], load: (item: T) => Promise<R>): AsyncGenerator<[T, R]> {
  const settle: Array<{ resolve: (value: R) => void; reject: (error: unknown) => void }> = [];
  const loads: Array<Promise<R> | null> = items.map(() => {
    const loaded = new Promise<R>((resolve, reject) => settle.push({ resolve, reject }));
    // A loop that stops early — an aborted scan — leaves later loads that nobody will await, and
    // their failure is that same abort, already being reported.
    loaded.catch(() => {});
    return loaded;
  });
  let next = 0, consumed = 0;
  let waiting: Array<() => void> = [];
  const wake = () => { const woken = waiting; waiting = []; for (const resolve of woken) resolve(); };
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      if (next >= consumed + SCAN_READ_AHEAD) {
        await new Promise<void>((resolve) => waiting.push(resolve));
        continue;
      }
      const index = next++;
      try {
        settle[index]!.resolve(await load(items[index]!));
      } catch (error) {
        settle[index]!.reject(error);
      }
    }
  };
  const workers = Array.from({ length: Math.min(SCAN_READ_AHEAD, items.length) }, worker);
  try {
    for (const [index, item] of items.entries()) {
      const found = await loads[index]!;
      // Handed on, it is the loop's to keep, and it makes room for one more load.
      loads[index] = null;
      consumed = index + 1;
      wake();
      yield [item, found];
    }
  } finally {
    // Nor does it leave a read still open behind it: nothing new starts, and what had started is
    // waited out, so a scan that has refused holds no file a caller may be about to remove.
    next = items.length;
    wake();
    await Promise.allSettled(workers);
  }
}

/** What one read found: the text, or why there is none. The scan decides which it is owed. */
type ReadAttempt = { raw: string; hash?: string } | { error: unknown };

/**
 * Read world.json alone — the openability gate (R-1, R-25).
 *
 * `supports` is the newest schema this reader accepts. It exists so an older build's refusal can
 * be proven against a world that really is newer, rather than against a number raised by hand
 * (SPEC-029 T-6); every caller in the app leaves it alone.
 */
export async function readWorldMeta(
  dir: string,
  { supports = SUPPORTED_SCHEMA_VERSION, signal }: { supports?: number; signal?: AbortSignal } = {},
): Promise<WorldMeta> {
  let raw: string;
  try {
    raw = await read(join(dir, "world.json"), signal);
  } catch {
    signal?.throwIfAborted();
    throw new WorldOpenError(`${dir} has no world.json`, "not-a-world");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^﻿/, ""));
  } catch (err) {
    throw new WorldOpenError(`world.json does not parse: ${String(err)}`, "unreadable");
  }
  const schemaVersion = (parsed as { schemaVersion?: unknown }).schemaVersion;
  if (typeof schemaVersion === "number" && schemaVersion > supports) {
    throw new WorldOpenError(
      `this world was written by a newer Arke Studio (schema ${schemaVersion}; this build supports ${supports}). Update the app — the world has not been modified.`,
      "schema-newer",
    );
  }
  return WorldMetaSchema.parse(parsed);
}

/**
 * Take kinds whose generation lands in `candidates/`, and whose take therefore owns a copy of a
 * file this scan would otherwise read back as loose (issue 274).
 *
 * Named as a set rather than tested one kind at a time: this was written when main photos were
 * the only thing that landed there, location views were added to `candidates/` later, and every
 * accepted view came back as an unreviewed candidate waiting for a decision it had already had.
 * The remaining kinds land in `incoming/`, so listing them here would only risk a look's
 * basename suppressing an unrelated upload that happened to match it.
 */
const CANDIDATE_BACKED_TAKE_KINDS: ReadonlySet<string> = new Set(["main-photo", "location-view"]);

/**
 * Input discovery can omit operational/session projections and cancel authored reads and media
 * hashing. The ordinary world scan retains those projections and its existing default behavior.
 * `onProgress` hears how many record files have been read so far, once per file (issue 1844).
 */
export async function scanWorld(
  dir: string,
  opts: { supports?: number; signal?: AbortSignal; includeOperationalState?: boolean; benchSessions?: WorldBundle["benchSessions"]; onProgress?: (read: number) => void;
    /** An open store's memory of what its scans read (issue 2793): unchanged files are not read again. */
    cache?: ScanCache } = {},
): Promise<ScanResult> {
  const { signal, cache } = opts;
  const operational = opts.includeOperationalState !== false;
  const read = (path: string) => scanIo.read(path, signal);
  const exists = (path: string) => scanIo.exists(path, signal);
  const listDir = (path: string) => scanIo.listDir(path, signal);
  signal?.throwIfAborted();
  // The boundary first, and nothing before it (R-9): a build that refuses this world must not
  // have read one scene file by the time it says so, or the refusal is a report about strict
  // shapes it does not understand rather than about the version that fences them.
  const meta = await readWorldMeta(dir, opts);
  const problems: WorldProblem[] = [];
  const manifest: Record<string, string> = {};
  /*
   * Media identities, kept out of the text manifest (Codex round 3).
   *
   * Round 2 put them *in* it so reconciliation could see replaced footage — and the manifest is
   * also where external edits come from, so a changed take offered an Adopt button that reads the
   * whole file as UTF-8. That is the buffering hazard again, moved from the scanner into the
   * adoption path, where it would freeze the coordinator on a gigabyte of video.
   *
   * Compared for staleness, never adopted as text.
   */
  const mediaManifest: Record<string, string> = {};

  // A record file read and settled are two steps (issue 1841), so a loop can read ahead and still
  // settle in turn. `attempt` is the read, safe to run out of order; `settle` is everything that
  // touches the manifest and problems, and runs in the order the loop walks.
  const attempt = async (rel: string): Promise<ReadAttempt> => {
    try {
      if (cache) return await cache.read(join(dir, rel), sha256, signal);
      return { raw: await read(join(dir, rel)) };
    } catch (error) {
      return { error };
    }
  };
  // Every file the manifest takes is counted for the open's progress (issue 1844), so the count
  // ends where the last open's manifest did: settled records, and the media measurements, editor
  // requests, world.json and Bible written beside them. Proposals leave the manifest below, so they
  // are not counted.
  let recorded = 0;
  const manifested = (path: string, raw: string, hash?: string): void => {
    manifest[path] = hash ?? sha256(raw);
    if (!path.startsWith(".proposals/")) opts.onProgress?.(++recorded);
  };
  const settle = <T>(rel: string, found: ReadAttempt, parse: (raw: string) => T): T | null => {
    try {
      if ("error" in found) throw found.error;
      manifested(toPortable(rel), found.raw, found.hash);
      return parse(found.raw);
    } catch (err) {
      signal?.throwIfAborted();
      problems.push({ path: toPortable(rel), message: (err as Error).message.slice(0, 500) });
      return null;
    }
  };
  const tryParse = async <T>(rel: string, parse: (raw: string) => T): Promise<T | null> => settle(rel, await attempt(rel), parse);
  // For the records there are thousands of and nothing writes into after the scan — artifacts and
  // takes — the parsed value itself is kept while the file is unchanged, and shared between scans.
  const settleShared = <T>(rel: string, found: ReadAttempt, parse: (raw: string) => T): T | null =>
    settle(rel, found, cache ? (raw) => cache.parsed(join(dir, rel), raw, parse) : parse);
  // For a record whose absence is ordinary: null when there is no file, which is never a problem.
  const attemptIfPresent = async (rel: string): Promise<ReadAttempt | null> => {
    if (!cache) return (await exists(join(dir, rel))) ? attempt(rel) : null;
    try {
      return await cache.readIfPresent(join(dir, rel), sha256, signal);
    } catch (error) {
      return { error };
    }
  };

  manifested("world.json", await read(join(dir, "world.json")));

  // Bible bytes participate in history integrity checks. Outside-edit reconciliation still
  // excludes this ungated document; the store adopts its hand-edits directly.
  const bible = await readBible(dir, signal);
  if (bible.present) manifested(BIBLE_PATH, await read(join(dir, BIBLE_PATH)));

  // A world's Guide (SPEC-059 R-8). One that will not read is a problem and chooses nothing,
  // and the Guide's write refuses to replace it.
  const guide = (await exists(join(dir, GUIDE_RECORD_FILE))) ? ((await tryParse(GUIDE_RECORD_FILE, (raw) => GuideRecordSchema.parse(JSON.parse(raw)))) ?? EMPTY_GUIDE_RECORD) : EMPTY_GUIDE_RECORD;

  let artDirectionRecord: ArtDirectionRecord | null = null;
  const artDirectionPath = ART_DIRECTION_PATH;
  if (await exists(join(dir, artDirectionPath))) {
    artDirectionRecord = await tryParse(artDirectionPath, (raw) =>
      ArtDirectionRecordSchema.parse(JSON.parse(raw)),
    );
  }

  // The world's cloned voices (SPEC-022 §2.3). `parseVoiceLibrary` keeps what parses rather than
  // refusing the file, so a hand-edited line costs one voice instead of every voice the world
  // owns — which is also why this does not go through `tryParse`'s all-or-nothing shape. A world
  // with no file simply has none, and that is the normal state until somebody clones something.
  let clonedVoices: ClonedVoice[] = [];
  let designedVoices: WorldDesignedVoice[] = [];
  if (await exists(join(dir, CLONED_VOICES_PATH))) {
    const parsed = await tryParse(CLONED_VOICES_PATH, (raw) => {
      const doc = JSON.parse(raw) as { voices?: unknown };
      const voices = parseVoiceLibrary(doc);
      const designed = parseDesignedVoices(doc);
      // Valid JSON whose entries are all unreadable is not an empty library — it is a broken one,
      // and reading it as "nothing was ever cloned" hides the failure SPEC-002 R-2 requires named.
      if (voices.length + designed.length === 0 && Array.isArray(doc.voices) && doc.voices.length > 0) {
        throw new Error(`${doc.voices.length} voice entries could not be read`);
      }
      return { voices, designed };
    });
    clonedVoices = parsed?.voices ?? [];
    designedVoices = parsed?.designed ?? [];
  }

  const sheets: Sheet[] = [];
  for (const { dir: sub, type } of SHEET_DIRS) {
    const files = (await listDir(join(dir, sub))).filter((f) => f.endsWith(".md")).sort();
    for await (const [file, found] of readAhead(files, (file) => attempt(`${sub}/${file}`))) {
      const sheet = settle(`${sub}/${file}`, found, (raw) => {
        const doc = MarkdownFile.parse(raw);
        return SheetSchema.parse({ ...doc.data, type, sections: doc.sections() });
      });
      if (sheet) sheets.push(sheet);
    }
  }

  const canon = [];
  const canonFiles = (await listDir(join(dir, "canon"))).filter((f) => f.endsWith(".md")).sort();
  for await (const [file, found] of readAhead(canonFiles, (file) => attempt(`canon/${file}`))) {
    const entry = settle(`canon/${file}`, found, (raw) => {
      const doc = MarkdownFile.parse(raw);
      return CanonEntrySchema.parse({ ...doc.data, body: doc.body.trim() });
    });
    if (entry) canon.push(entry);
  }

  const referenceKits = [];
  const placePlans: PlacePlan[] = [];
  const props = [];
  // Each prop record beside the path it was read from, in scan order — a hand-edited file may
  // claim another id than its directory's, two files may even claim one id, and a report has to
  // name the file a person can open, so the path rides the record rather than a map by id.
  const propEntries: Array<{ prop: Prop; path: string }> = [];
  const referenceCandidates: Record<string, string[]> = {};
  const referenceTakes = [];
  // One sheet's directory is one load: its records and listings are read ahead together, and
  // settled below in the order this walk has always taken them. Its takes are listed here and
  // read below, ahead of their own loop (codex on PR 1887): read inside this load, a sheet with
  // hundreds of takes held the open's count still until the last of them, then jumped past them.
  const readReferenceDir = async (sheetId: string) => {
    const kit = await attemptIfPresent(`references/${sheetId}/kit.json`);
    const prop = await attemptIfPresent(`references/${sheetId}/prop.json`);
    const plan = await attemptIfPresent(`references/${sheetId}/plan.json`);
    const candidates = await listDir(join(dir, "references", sheetId, "candidates"));
    const takeDirs = await listDir(join(dir, "references", sheetId, "takes"));
    return { kit, prop, plan, candidates, takeDirs };
  };
  for await (const [sheetId, found] of readAhead(await listDir(join(dir, "references")), readReferenceDir)) {
    if (found.kit) {
      const kit = settle(`references/${sheetId}/kit.json`, found.kit, (raw) =>
        ReferenceKitSchema.parse(JSON.parse(raw)),
      );
      if (kit) referenceKits.push(kit);
    }
    // A place's plan (design turn 285) sits beside its kit. One that claims another place's id was
    // moved by hand: reported by the path a person can open, and left out rather than drawn on
    // the wrong location.
    if (found.plan) {
      const plan = settle(`references/${sheetId}/plan.json`, found.plan, (raw) => {
        const value = PlacePlanSchema.parse(JSON.parse(raw));
        if (value.sheetId !== sheetId) throw new Error(`plan.json names "${value.sheetId}", not the folder it is in`);
        return value;
      });
      if (plan) placePlans.push(plan);
    }
    // A prop keeps the directory shape a sheet's kit does — record, candidates, takes — so the
    // walk below finds its takes and candidates without learning what a prop is (issue 535).
    if (found.prop) {
      const prop = settle(`references/${sheetId}/prop.json`, found.prop, (raw) => PropSchema.parse(JSON.parse(raw)));
      if (prop) {
        props.push(prop);
        propEntries.push({ prop, path: toPortable(`references/${sheetId}/prop.json`) });
      }
    }
    const candidates = found.candidates
      .filter((file) => /\.(png|jpe?g|webp)$/i.test(file))
      .sort();
    const sheetTakes = [];
    const readTake = (takeDir: string) => attemptIfPresent(`references/${sheetId}/takes/${takeDir}/take.json`);
    for await (const [takeDir, takeFound] of readAhead(found.takeDirs, readTake)) {
      if (takeFound === null) continue;
      const take = settleShared(`references/${sheetId}/takes/${takeDir}/take.json`, takeFound, (raw) =>
        TakeSchema.parse(JSON.parse(raw)),
      );
      if (take) {
        referenceTakes.push(take);
        sheetTakes.push(take);
      }
    }
    // Generated media is copied into its immutable take. The source candidate is staging, not
    // a second creative result, and must not reappear after restart if queue state is absent.
    const generatedSources = new Set(
      sheetTakes
        .filter((take) => CANDIDATE_BACKED_TAKE_KINDS.has(take.kind) && take.jobId !== undefined)
        .map((take) =>
          typeof take.params["sourceCandidate"] === "string"
            ? take.params["sourceCandidate"]
            : take.media
              ? `references/${sheetId}/candidates/${take.media}`
              : undefined,
        )
        .filter((path): path is string => typeof path === "string"),
    );
    const visibleCandidates = candidates
      .map((file) => `references/${sheetId}/candidates/${file}`)
      .filter((path) => !generatedSources.has(path));
    if (visibleCandidates.length > 0) referenceCandidates[sheetId] = visibleCandidates;
  }

  const artifacts = [];
  const artifactFiles = (await listDir(join(dir, "artifacts"))).filter((f) => f.endsWith(".json")).sort();
  for await (const [file, found] of readAhead(artifactFiles, (file) => attempt(`artifacts/${file}`))) {
    const sidecar = settleShared(`artifacts/${file}`, found, (raw) => ArtifactSidecarSchema.parse(JSON.parse(raw)));
    if (sidecar) artifacts.push(sidecar);
  }

  const productions: ProductionBundle[] = [];
  for (const id of (await listDir(join(dir, "productions"))).sort()) {
    const pdir = join(dir, "productions", id);
    if (!(await exists(join(pdir, "production.json")))) continue;
    const metaDoc = await tryParse(`productions/${id}/production.json`, (raw) => {
      const value = ProductionSchema.parse(JSON.parse(raw));
      if (value.id !== id) throw new Error(`production.json id "${value.id}" does not match directory "${id}"`);
      return value;
    });
    if (!metaDoc) continue;

    const story = (await exists(join(pdir, "story.json")))
      ? await tryParse(`productions/${id}/story.json`, (raw) => StoryOverviewSchema.parse(JSON.parse(raw)))
      : null;
    // prose-style.json — the style the book is written in, beside the overview (turn 128).
    const proseStyle = (await exists(join(pdir, "prose-style.json")))
      ? await tryParse(`productions/${id}/prose-style.json`, (raw) => ProseStyleSchema.parse(JSON.parse(raw)))
      : null;
    const routing = (await exists(join(pdir, "routing.json")))
      ? await tryParse(`productions/${id}/routing.json`, (raw) => RoutingSchema.parse(JSON.parse(raw)))
      : null;
    // .audiobook/book.json — the book's reading (turn 146, SPEC-047 R-11): derived-and-authored
    // like the records beside it, so read plainly rather than through `tryParse`, and absent or
    // unreadable it is the narrator's, which the default says.
    const audiobook = await read(join(pdir, ".audiobook", "book.json"))
      .then((raw) => {
        const parsed = AudiobookBookSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : null;
      })
      .catch(() => null);
    const treatment = (await exists(join(pdir, "story.md")))
      ? (await read(join(pdir, "story.md"))).replace(/\r\n/g, "\n")
      : null;

    // Chapter order (SPEC-012 D3): `order` is the authority, legacy `number` is read when it is
    // absent, and anything unresolvable — a tie, a missing value, a value that is not a positive
    // integer — falls back to filename order. The summary carries the resolved dense sequence, so
    // no display surface has to reapply this rule.
    const chapterEntries: Array<{ file: string; fm: ChapterFrontmatter; bodyHash: string; continuity: ChapterContinuityState | null; voices: ChapterVoicesState | null; audiobook: ChapterAudiobookState | null }> = [];
    // A chapter and the derived records beside it are one load. The records are read whether or
    // not the chapter parses, and dropped with it when it does not: they touch no shared state,
    // so reading one for nothing costs a read and changes no result.
    const readChapter = async (file: string) => {
      const found = await attempt(`productions/${id}/chapters/${file}`);
      const stem = file.slice(0, -".md".length);
      // The continuity record beside the chapter (turn 129, SPEC-012 §2.4.1): derived, not
      // authored, so it is read plainly rather than through `tryParse` — it belongs in no
      // manifest and is no external edit, and a record that does not parse is simply no record.
      // Only its stamp and placings ride on the summary (R-42); the lines come with the chapter.
      // A file that is there but cannot be read is not no record (codex on turn 129): it is a
      // paid run, and the summary says it is unreadable rather than inviting another.
      const continuity: ChapterContinuityState | null = await read(join(pdir, ".continuity", `${stem}.json`))
        .then((raw) => {
          const parsed = ChapterContinuitySchema.safeParse(JSON.parse(raw));
          return parsed.success ? summariseContinuity(parsed.data) : { unreadable: true as const };
        })
        .catch((err: NodeJS.ErrnoException) => (err.code === "ENOENT" ? null : { unreadable: true as const }));
      // The cast of lines beside the chapter (turn 130), the same way: its stamp on the summary.
      const voices: ChapterVoicesState | null = await read(join(pdir, ".voices", `${stem}.json`))
        .then((raw) => {
          const parsed = ChapterVoicesSchema.safeParse(JSON.parse(raw));
          return parsed.success ? summariseVoices(parsed.data) : { unreadable: true as const };
        })
        .catch((err: NodeJS.ErrnoException) => (err.code === "ENOENT" ? null : { unreadable: true as const }));
      // The audiobook record beside the chapter (turn 146, SPEC-047 R-1), the same way: its
      // stamp. Under `chapters/`, apart from the book's file, so a chapter named `book` is its
      // own; a record the first build wrote beside the book's file is read from there until a
      // write moves it (codex on PR 1183), except for that one stem, whose old path is the book's.
      const audiobook: ChapterAudiobookState | null = await read(join(pdir, ".audiobook", "chapters", `${stem}.json`))
        .catch((err: NodeJS.ErrnoException) => (err.code === "ENOENT" && stem !== "book" ? read(join(pdir, ".audiobook", `${stem}.json`)) : Promise.reject(err)))
        .then((raw) => {
          const parsed = ChapterAudiobookSchema.safeParse(JSON.parse(raw));
          return parsed.success ? summariseAudiobook(parsed.data) : { unreadable: true as const };
        })
        .catch((err: NodeJS.ErrnoException) => (err.code === "ENOENT" ? null : { unreadable: true as const }));
      return { found, continuity, voices, audiobook };
    };
    const chapterFiles = (await listDir(join(pdir, "chapters"))).filter((f) => f.endsWith(".md")).sort();
    for await (const [file, { found, continuity, voices, audiobook }] of readAhead(chapterFiles, readChapter)) {
      const parsed = settle(`productions/${id}/chapters/${file}`, found, (raw) => {
        const doc = MarkdownFile.parse(raw);
        // The hash of the prose alone rides beside the file's (turn 129, R-39): a continuity
        // record is keyed to what it read, and a plan typed into the frontmatter moves nothing.
        // Normalised as `openChapter` normalises the body, so the two hashes are of one text.
        // Imported chapters can carry planned or stale counts. Summaries measure saved prose
        // without rewriting the file or treating an explicit outline as a draft (#1922).
        const fm = ChapterFrontmatterSchema.parse(doc.data);
        return {
          fm: { ...fm, words: chapterManuscriptWords(doc.body, fm.status) },
          bodyHash: sha256(doc.body.trim() === "" ? "" : doc.body),
        };
      });
      if (!parsed) continue;
      const { fm, bodyHash } = parsed;
      chapterEntries.push({ file: file.slice(0, -".md".length), fm, bodyHash, continuity, voices, audiobook });
    }
    const chapterRank = (fm: ChapterFrontmatter): number => {
      const v = fm.order ?? fm.number;
      return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : Infinity;
    };
    chapterEntries.sort((a, b) => chapterRank(a.fm) - chapterRank(b.fm) || (a.file < b.file ? -1 : 1));
    const chapters = chapterEntries.map(({ file, fm, bodyHash, continuity, voices, audiobook }, i) => ({
      id: fm.id,
      file,
      order: i + 1,
      title: fm.title,
      status: fm.status ?? "planned",
      version: fm.version,
      // The content hash rides on the summary (turn 128) so one chapter's read can be fenced
      // and re-observed from the bundle alone.
      ...(manifest[`productions/${id}/chapters/${file}.md`] !== undefined ? { hash: manifest[`productions/${id}/chapters/${file}.md`]! } : {}),
      bodyHash,
      ...(continuity !== null ? { continuity } : {}),
      ...(voices !== null ? { voices } : {}),
      ...(audiobook !== null ? { audiobook } : {}),
      ...(fm.words !== undefined ? { words: fm.words } : {}),
      ...(fm.draws !== undefined ? { draws: fm.draws } : {}),
      // The plan rides on the summary (turn 127): the door and Arke's list_chapters read it.
      ...(fm.synopsis !== undefined ? { synopsis: fm.synopsis } : {}),
      ...(fm.pov !== undefined ? { pov: fm.pov } : {}),
      ...(fm.when !== undefined ? { when: fm.when } : {}),
      ...(fm.implies !== undefined ? { implies: fm.implies } : {}),
      ...(fm.draftedAgainst !== undefined ? { draftedAgainst: fm.draftedAgainst } : {}),
      ...(fm.retired !== undefined ? { retired: fm.retired } : {}),
      ...(fm.source !== undefined ? { source: fm.source } : {}),
      // The chapter's own goal and picture (SPEC-056 R-49) ride with the plan.
      ...(fm.goal !== undefined ? { goal: fm.goal } : {}),
      ...(fm.picture !== undefined ? { picture: fm.picture } : {}),
    }));

    // Scene order (issue #387): explicit `order` wins, the birth number is the fallback, ties
    // break by id — never by filename. The actual on-disk stem is captured beside each scene so
    // no consumer ever reconstructs a path from number and slug.
    //
    // Read through the R-1 union and carried forward AS the union (SPEC-029 §3.3 step 3): the
    // record is what the bundle holds, and order is derived where it is read — every consumer
    // goes through `linearizeSceneFlow` / `orderedShots`, so no legacy projection rides beside
    // the graph as a second authority. The flow is still validated here: an invalid graph is
    // this file's problem entry, named finding by finding, and the rest of the world opens
    // (R-59, R-60) — no consumer downstream ever meets a graph it would have to guess about.
    const sceneEntries: Array<{ file: string; scene: SceneRecord }> = [];
    const sceneFiles: Record<string, string> = {};
    const sceneFileNames = (await listDir(join(pdir, "scenes"))).filter((f) => f.endsWith(".json")).sort();
    for await (const [file, found] of readAhead(sceneFileNames, (file) => attempt(`productions/${id}/scenes/${file}`))) {
      const scene = settle(`productions/${id}/scenes/${file}`, found, (raw) => {
        const record = parseSceneRecord(raw);
        const sequence = linearizeSceneFlow(record);
        if (sequence.kind === "invalid") throw new SceneFlowRefused(sequence.findings);
        return record;
      });
      if (!scene) continue;
      const stem = file.slice(0, -".json".length);
      if (sceneFiles[scene.id] !== undefined) {
        problems.push({
          path: toPortable(`productions/${id}/scenes/${file}`),
          message: `duplicate scene id ${scene.id} — already carried by ${sceneFiles[scene.id]}.json`,
        });
        continue;
      }
      sceneFiles[scene.id] = stem;
      sceneEntries.push({ file: stem, scene });
    }
    const scenes = sortScenes(sceneEntries.map((e) => e.scene));

    // Episodes (SPEC-023 R-12): explicit order with stem tie-break; stems captured like scenes'.
    const episodeEntries: Array<{ file: string; episode: Episode }> = [];
    const episodeFiles: Record<string, string> = {};
    const episodeFileNames = (await listDir(join(pdir, "episodes"))).filter((f) => f.endsWith(".json")).sort();
    for await (const [file, found] of readAhead(episodeFileNames, (file) => attempt(`productions/${id}/episodes/${file}`))) {
      const episode = settle(`productions/${id}/episodes/${file}`, found, (raw) => EpisodeSchema.parse(JSON.parse(raw)));
      if (!episode) continue;
      const stem = file.slice(0, -".json".length);
      if (episodeFiles[episode.id] !== undefined) {
        problems.push({
          path: toPortable(`productions/${id}/episodes/${file}`),
          message: `duplicate episode id ${episode.id} — already carried by ${episodeFiles[episode.id]}.json`,
        });
        continue;
      }
      episodeFiles[episode.id] = stem;
      episodeEntries.push({ file: stem, episode });
    }
    episodeEntries.sort((a, b) => a.episode.order - b.episode.order || (a.file < b.file ? -1 : 1));
    const episodes = episodeEntries.map((e) => e.episode);

    const takes = [];
    const takeMediaInfo: ProductionBundle["takeMediaInfo"] = {};
    // A take and its measurement are one load. The measurement is read straight through, absent
    // or not, and is dropped with a take that will not parse; what it means is settled below.
    const readTake = async (takeDir: string) => {
      const found = await attemptIfPresent(`productions/${id}/takes/${takeDir}/take.json`);
      if (found === null) return null;
      const info = await read(join(dir, `productions/${id}/takes/${takeDir}/media-info.json`)).catch(
        (err: NodeJS.ErrnoException) => (err.code === "ENOENT" ? null : err),
      );
      return { found, info };
    };
    for await (const [takeDir, loaded] of readAhead((await listDir(join(pdir, "takes"))).sort(), readTake)) {
      if (loaded === null) continue;
      const take = settleShared(`productions/${id}/takes/${takeDir}/take.json`, loaded.found, (raw) =>
        TakeSchema.parse(JSON.parse(raw)),
      );
      if (take) takes.push(take);
      // The probe result lives beside take.json, never inside it (#253): a take is the immutable
      // record of what was dispatched and what came back, and a measurement taken afterwards is
      // neither. A take with no sidecar is simply one nobody has measured.
      // Every take, not only those with media (Codex round 3). Guarding on `take.media` meant a
      // valid take whose media never landed kept a leftover malformed sidecar that was neither
      // reported nor in the manifest — contradicting the "only absence passes quietly" contract
      // the previous commit claimed to restore, one line above where it said so.
      if (take) {
        /*
         * One read, and everything tryParse used to give (Codex round 2).
         *
         * Read straight through rather than stat-then-read: most takes have no sidecar, and an
         * existence check on each is a second syscall spent proving a negative — enough to push
         * a 500-take world past its cold-scan budget.
         *
         * But absence is the *only* thing that may pass quietly. A sidecar that is present and
         * malformed is a file somebody has to fix, so it keeps the scanner's per-file error
         * contract; and a sidecar that was read must enter the manifest, or editing one while
         * the world is open changes nothing reconciliation can see and the old duration is
         * served until an unrelated reload.
         */
        const rel = `productions/${id}/takes/${takeDir}/media-info.json`;
        const raw = loaded.info;
        let record: TakeMediaInfoRecord | null = null;
        if (raw instanceof Error) {
          problems.push({ path: toPortable(rel), message: raw.message.slice(0, 500) });
        } else if (raw !== null) {
          manifested(toPortable(rel), raw);
          try {
            record = TakeMediaInfoRecordSchema.parse(JSON.parse(raw));
          } catch (err) {
            problems.push({ path: toPortable(rel), message: (err as Error).message.slice(0, 500) });
          }
        }
        /*
         * The hash is checked, not merely stored (Codex round 1).
         *
         * `sourceHash` exists so a record that outlived its media is detectable — and nothing
         * detected it, so a replaced or re-landed file kept reporting the old duration as a
         * current measurement. A stale duration is worse than none: the spine would anchor a
         * shot to a window it fits, and the export would find footage of another length.
         *
         * Keyed by the take's own id rather than the directory name, because the snapshot is
         * validated against `TakeIdSchema` — a hand-renamed directory would otherwise put a key
         * in the map that no frame can carry, and the world would stop sending snapshots
         * entirely rather than losing one measurement.
         */
        // `take.media` is an unrestricted string in the schema, so a hand-edited or imported
        // take.json can name `../../..` and make every scan stream a file outside the world.
        // A take's media is a plain filename inside its own directory; anything else is not it.
        const safeMedia = take.media !== undefined && basename(take.media) === take.media && take.media !== "..";
        if (record && take.media && safeMedia) {
          const mediaPath = join(pdir, "takes", takeDir, take.media);
          const actual = await hashMedia(mediaPath, signal);
          if (actual === record.sourceHash) takeMediaInfo[take.id] = record;
          /*
           * The media's identity joins the manifest (Codex round 2).
           *
           * Reconciliation compares manifests, not bundles — so replacing a take's media while
           * the world was open changed nothing the watcher could see, and the stale measurement
           * stayed in the live snapshot until an unrelated rescan or a restart. The manifest is
           * what "did anything change" is asked of, so what changed has to be in it.
           */
          mediaManifest[`productions/${id}/takes/${takeDir}/${take.media}`] = actual ?? "missing";
        }
      }
    }
    takes.sort((a, b) => a.dispatchedAt.localeCompare(b.dispatchedAt));

    let reviews: ProductionBundle["reviews"] = [];
    if (await exists(join(pdir, "reviews.jsonl"))) {
      reviews = (await readChanges(join(pdir, "reviews.jsonl"), signal))
        .map((line) => {
          const r = ReviewDecisionSchema.safeParse(line);
          return r.success ? r.data : null;
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
    }

    const selections = (await exists(join(pdir, "selections.json")))
      ? ((await tryParse(`productions/${id}/selections.json`, (raw) => SelectionsSchema.parse(JSON.parse(raw)))) ?? {})
      : {};

    // No spine is the ordinary case, not a fault: a short film or a dialogue production keeps the
    // scene-order cut it has always had, and absence needs no migration and no rewrite (#253).
    // A spine.json that will not parse also reads as null here — tryParse reports it as a world
    // problem, and a production is better off on the legacy path than on half a timeline.
    const spine = (await exists(join(pdir, "spine.json")))
      ? ((await tryParse(`productions/${id}/spine.json`, (raw) => ProductionSpineSchema.parse(JSON.parse(raw)))) ??
        null)
      : null;

    // cut.json keeps owning dialogue, score and ambience placement; the spine owns the master
    // track alone. Loading it here is what lets the two be mixed in one graph at export.
    const cut = (await exists(join(pdir, "cut.json")))
      ? // Both fallbacks carry every field the schema does: a production with no cut.json — or
        // one whose cut.json no longer parses — must still answer `overlays` with an empty list
        // rather than `undefined`, or every reader crashes on the productions that have none.
        ((await tryParse(`productions/${id}/cut.json`, (raw) => CutFileSchema.parse(JSON.parse(raw)))) ?? {
          audio: [],
          overlays: [],
        })
      : { audio: [], overlays: [] };

    const timelinePath = `productions/${id}/timeline.json`;
    const timeline: ProductionBundle["timeline"] = (await exists(join(pdir, "timeline.json")))
      ? await tryParse(timelinePath, (raw) => ({ timeline: ProductionTimelineSchema.parse(JSON.parse(raw)), hash: sha256(raw) })).then((parsed) =>
          parsed === null
            ? { status: "invalid", message: "timeline.json is invalid; see the world problems for details" }
            : { status: "ready", ...parsed },
        )
      : { status: "absent" };

    // A damaged authority is not an absent one. Bounded reads preserve pending work instead of
    // allowing a later writer to replace unreadable families with an empty v1 file.
    let editorRequests: ProductionBundle["editorRequests"] = [], effectFamilies: NonNullable<ProductionBundle["effectFamilies"]> = [];
    let transitionFamilies: NonNullable<ProductionBundle["transitionFamilies"]> = [];
    let pictureFamilies: NonNullable<ProductionBundle["pictureFamilies"]> = [];
    let editorRequestState: ProductionBundle["editorRequestState"] = { status: "absent" };
    try {
      const { raw, file } = await readEditorRequestFileAt(dir, id);
      if (raw !== null) { manifested(`productions/${id}/editor-requests.json`, raw); editorRequestState = { status: "ready" }; }
      editorRequests = file.requests;
      if (file.schemaVersion === 2) effectFamilies = file.effectFamilies.map(effectProposalFamilyView);
      if (file.schemaVersion === 2) transitionFamilies = file.transitionFamilies ?? [];
      if (file.schemaVersion === 2) pictureFamilies = file.pictureFamilies ?? [];
    } catch (error) {
      const message = (error instanceof Error ? error.message : "Editor requests are unavailable").slice(0, 500);
      editorRequestState = { status: "invalid", message };
      problems.push({ path: `productions/${id}/editor-requests.json`, message });
    }

    // season.json — the season beside its production (SPEC-023 R-10); null when none.
    const season = (await exists(join(pdir, "season.json")))
      ? await tryParse(`productions/${id}/season.json`, (raw) => SeasonSchema.parse(JSON.parse(raw)))
      : null;

    const performances: ProductionBundle["performances"] = [];
    const performanceEntries = await readdir(join(pdir, "performances"), { withFileTypes: true }).catch(() => []);
    // These are record inventories, not authored order. Stable path order keeps a copied world
    // independent of directory enumeration and also breaks equal-time take ordering ties above.
    performanceEntries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    const performanceDirs = performanceEntries
      .filter(entry => entry.isDirectory() && /^pf_[0-9A-HJKMNP-TV-Z]{26}$/.test(entry.name)).map(entry => entry.name);
    for await (const [name, found] of readAhead(performanceDirs, name => attemptIfPresent(`productions/${id}/performances/${name}/performance.json`))) {
      if (found === null) continue;
      const record = settle(`productions/${id}/performances/${name}/performance.json`, found, raw => PerformanceRecordSchema.parse(JSON.parse(raw)));
      if (record && record.id === name && record.target.productionId === id) performances.push(record);
    }
    const rehearsals: ProductionBundle["rehearsals"] = [], rehearsalHashes: Record<string, string> = {};
    const rehearsalFiles = (await readdir(join(pdir, "rehearsals")).catch(() => [])).sort()
      .filter(file => /^rh_[0-9A-HJKMNP-TV-Z]{26}\.json$/.test(file));
    for await (const [file, found] of readAhead(rehearsalFiles, file => attempt(`productions/${id}/rehearsals/${file}`))) {
      const path = `productions/${id}/rehearsals/${file}`;
      const rehearsal = settle(path, found, raw => RehearsalSessionSchema.parse(JSON.parse(raw)));
      if (!rehearsal || `${rehearsal.id}.json` !== file) continue;
      rehearsals.push(rehearsal); if (manifest[path]) rehearsalHashes[rehearsal.id] = manifest[path]!;
      const scene = scenes.find(s => s.id === rehearsal.sceneId);
      const ids = scene ? new Set(deriveRehearsalLines(scene, sheets).map(line => line.id)) : new Set<string>();
      if (Object.keys(rehearsal.notes).some(key => !ids.has(key))) problems.push({ path, message: "This rehearsal has an orphaned line note. Remove it explicitly in the table read." });
    }
    const feedbackPath = `productions/${id}/take-feedback.jsonl`;
    const feedback: TakeDialogueFeedback[] = [];
    if (await exists(join(pdir, "take-feedback.jsonl"))) await tryParse(feedbackPath, raw => {
      raw.split("\n").forEach((line, index) => {
        if (!line.trim()) return;
        try { feedback.push(TakeDialogueFeedbackSchema.parse(JSON.parse(line))); }
        catch { problems.push({ path: feedbackPath, message: `Malformed dialogue feedback at line ${index + 1}. Valid records remain available.` }); }
      });
      if (raw && !raw.endsWith("\n")) problems.push({ path: feedbackPath, message: "Incomplete dialogue feedback tail. Repair before adding feedback." });
      return feedback;
    });
    // The checks after each take (design turn 287): one file for the production, not one beside
    // every take, so a world with hundreds of takes opens with one more read rather than hundreds.
    // The newest line for a take is its checks; a damaged line is reported and the rest stand.
    const checksPath = `productions/${id}/take-checks.jsonl`;
    const takeChecks: NonNullable<ProductionBundle["takeChecks"]> = {};
    if (await exists(join(pdir, "take-checks.jsonl"))) await tryParse(checksPath, raw => {
      raw.split("\n").forEach((line, index) => {
        if (!line.trim()) return;
        try {
          const record = TakeChecksRecordSchema.parse(JSON.parse(line));
          takeChecks[record.takeId] = record;
        } catch { problems.push({ path: checksPath, message: `Malformed take checks at line ${index + 1}. Valid records remain available.` }); }
      });
      if (raw && !raw.endsWith("\n")) problems.push({ path: checksPath, message: "Incomplete take checks tail. Repair before more takes are checked." });
      return takeChecks;
    });
    /*
     * What was said of the cut's joins once they were looked at (issue 3451), the newest line for
     * each join's key. Read here and kept out of the manifest: a build from before this file does
     * not read it, and a path its scan does not find in the state a newer build left behind is
     * taken for a file somebody deleted by hand, which holds every write until it is adopted.
     */
    const verdictsPath = `productions/${id}/join-verdicts.jsonl`;
    const joinVerdicts: NonNullable<ProductionBundle["joinVerdicts"]> = {};
    if (await exists(join(pdir, "join-verdicts.jsonl"))) {
      try {
        const raw = await read(join(pdir, "join-verdicts.jsonl"));
        raw.split("\n").forEach((line, index) => {
          if (!line.trim()) return;
          try {
            const record = JoinVerdictRecordSchema.parse(JSON.parse(line));
            joinVerdicts[record.key] = record;
          } catch { problems.push({ path: verdictsPath, message: `Malformed join verdict at line ${index + 1}. Valid records remain available.` }); }
        });
        if (raw && !raw.endsWith("\n")) problems.push({ path: verdictsPath, message: "Incomplete join verdicts tail. Repair before more joins are filed." });
      } catch (err) {
        signal?.throwIfAborted();
        problems.push({ path: verdictsPath, message: (err as Error).message.slice(0, 500) });
      }
    }
    // What was seen of each take's acting (issue 3452), read as the joins' verdicts are and kept
    // out of the manifest for the same reason: a build from before it must not take it for a file removed by hand.
    const looksPath = `productions/${id}/take-looks.jsonl`;
    const takeLooks: NonNullable<ProductionBundle["takeLooks"]> = {};
    if (await exists(join(pdir, "take-looks.jsonl"))) {
      try {
        const raw = await read(join(pdir, "take-looks.jsonl"));
        raw.split("\n").forEach((line, index) => {
          if (!line.trim()) return;
          try {
            const record = TakeLookRecordSchema.parse(JSON.parse(line));
            takeLooks[record.key] = record;
          } catch { problems.push({ path: looksPath, message: `Malformed take look at line ${index + 1}. Valid records remain available.` }); }
        });
        if (raw && !raw.endsWith("\n")) problems.push({ path: looksPath, message: "Incomplete take looks tail. Repair before more takes are looked at." });
      } catch (err) {
        signal?.throwIfAborted();
        problems.push({ path: looksPath, message: (err as Error).message.slice(0, 500) });
      }
    }
    const reviewPath = `productions/${id}/return-reviews.jsonl`;
    const findingReviews = (await exists(join(pdir, "return-reviews.jsonl")))
      ? await tryParse(reviewPath, raw => parseFindingReviews(raw, id)) : null;
    const syncPath = `productions/${id}/return-sync.jsonl`;
    const returnSyncReviews = (await exists(join(pdir, "return-sync.jsonl")))
      ? await tryParse(syncPath, raw => parseReturnSyncReviews(raw, id)) : null;
    const finalReviewsPath = `productions/${id}/final-scene-reviews.jsonl`;
    const finalSceneReviews = (await exists(join(pdir, "final-scene-reviews.jsonl")))
      ? await tryParse(finalReviewsPath, raw => parseFinalSceneReviews(raw, id)) : null;
    const animaticPath = `productions/${id}/animatic-approvals.jsonl`;
    const animaticApprovals = (await exists(join(pdir, "animatic-approvals.jsonl"))) ? await tryParse(animaticPath, raw => {
      if (!raw.endsWith("\n")) throw new Error("Incomplete animatic approval history.");
      return raw.split("\n").filter(Boolean).map(line => {
        const record = AnimaticApprovalSchema.parse(JSON.parse(line));
        if (record.productionId !== id || sha256(record.snapshot) !== record.digest) throw new Error("Invalid animatic approval.");
        return record;
      });
    }) : null;
    const wordsPath = `productions/${id}/performance-words.jsonl`;
    const performanceWordChecks = (await exists(join(pdir, "performance-words.jsonl"))) ? await tryParse(wordsPath, raw => {
      if (!raw.endsWith("\n")) throw new Error("Incomplete performance word check.");
      return raw.split("\n").filter(Boolean).map(line => PerformanceWordCheckSchema.parse(JSON.parse(line)));
    }) : null;
    const performanceReviewPath = `productions/${id}/performance-reviews.jsonl`;
    const performanceSelectionPath = `productions/${id}/performance-selections.json`;
    const performanceReviews = (await exists(join(pdir, "performance-reviews.jsonl"))) ? await tryParse(performanceReviewPath, raw => {
      if (raw && !raw.endsWith("\n")) throw new Error("Incomplete performance review history.");
      return raw.split("\n").filter(Boolean).map(line => PerformanceReviewDecisionSchema.parse(JSON.parse(line)));
    }) : [];
    const performanceSelections = (await exists(join(pdir, "performance-selections.json"))) ? await tryParse(performanceSelectionPath, raw => PerformanceSelectionsSchema.parse(JSON.parse(raw))) : {};
    // The journal's change hashes include this operational file. Scan it too, or recovery
    // mistakes a landed association for an external deletion before it can attach the chat.
    if (await exists(join(pdir, "setup-origin.json"))) {
      await tryParse(`productions/${id}/setup-origin.json`, raw => ProductionSetupOriginSchema.parse(JSON.parse(raw)));
    }
    // An audio drama's episode scripts (SPEC-057 R-83), whole, with the hash a save is fenced on.
    const episodeScripts: Array<{ file: string; hash: string; script: EpisodeScript }> = [];
    const scriptFiles = (await listDir(join(pdir, "scripts"))).filter((f) => f.endsWith(".json")).sort();
    for await (const [file, found] of readAhead(scriptFiles, (file) => attempt(`productions/${id}/scripts/${file}`))) {
      const rel = `productions/${id}/scripts/${file}`;
      const script = settle(rel, found, (raw) => EpisodeScriptSchema.parse(JSON.parse(raw)));
      // A file is the script of the episode it is named for (codex on PR 1870): a copied or renamed
      // one would open as another episode and every save would land elsewhere, so it is reported.
      if (script && file !== episodeScriptFile(script.episode)) {
        problems.push({ path: toPortable(rel), message: `this file holds episode ${script.episode}'s script; it must be named ${episodeScriptFile(script.episode)}` });
        continue;
      }
      if (script) episodeScripts.push({ file, hash: manifest[toPortable(rel)]!, script });
    }
    // Its takes (SPEC-057 R-29), by episode.
    const episodeTakes: EpisodeTakes[] = [];
    const dramaTakeFiles = (await listDir(join(pdir, "drama-takes"))).filter((f) => f.endsWith(".json")).sort();
    for await (const [file, found] of readAhead(dramaTakeFiles, (file) => attempt(`productions/${id}/drama-takes/${file}`))) {
      const rel = `productions/${id}/drama-takes/${file}`;
      const takes = settle(rel, found, (raw) => EpisodeTakesSchema.parse(JSON.parse(raw)));
      // Named for its episode, as a script is (codex on PR 1871): a stale copy never shadows the file.
      if (takes && file !== episodeTakesFile(takes.episode)) {
        problems.push({ path: toPortable(rel), message: `this file holds episode ${takes.episode}'s takes; it must be named ${episodeTakesFile(takes.episode)}` });
        continue;
      }
      if (takes) episodeTakes.push(takes);
    }
    // A graphic novel's chapter scripts and page records (SPEC-064 R-10, R-26). Each is named for
    // what it holds, and a page record names the take ids its accepts point at, so a stray copy is
    // reported here rather than shadowing the real file.
    const comicScripts: Array<{ chapter: string; hash: string; script: ComicScript }> = [];
    for (const file of (await listDir(join(pdir, "comic"))).filter((f) => f.endsWith(".json")).sort()) {
      const rel = `productions/${id}/comic/${file}`;
      const script = await tryParse(rel, (raw) => ComicScriptSchema.parse(JSON.parse(raw)));
      if (script) comicScripts.push({ chapter: file.slice(0, -5), hash: manifest[toPortable(rel)]!, script });
    }
    const comicPages: Array<{ page: string; hash: string; record: ComicPageRecord }> = [];
    for (const file of (await listDir(join(pdir, "comic-pages"))).filter((f) => f.endsWith(".json")).sort()) {
      const rel = `productions/${id}/comic-pages/${file}`;
      const record = await tryParse(rel, (raw) => ComicPageRecordSchema.parse(JSON.parse(raw)));
      if (record) comicPages.push({ page: file.slice(0, -5), hash: manifest[toPortable(rel)]!, record });
    }
    const adaptationPath = `productions/${id}/adaptation.json`;
    const adaptationFile = await attemptIfPresent(adaptationPath);
    const adaptation = adaptationFile && settleShared(adaptationPath, adaptationFile, raw => ScreenAdaptationRecordSchema.parse(JSON.parse(raw)));
    productions.push({
      ...(episodeScripts.length > 0 ? { episodeScripts } : {}),
      ...(comicScripts.length > 0 ? { comicScripts } : {}),
      ...(comicPages.length > 0 ? { comicPages } : {}),
      comic: await exists(join(pdir, "comic.json"))
        ? await tryParse(`productions/${id}/comic.json`, raw => ComicSettingsSchema.parse(JSON.parse(raw)))
        : null,
      ...(episodeTakes.length > 0 ? { episodeTakes } : {}),
      rehearsals, rehearsalHashes, feedback,
      ...(animaticApprovals ? { animaticApprovals } : {}),
      ...(finalSceneReviews ? { finalSceneReviews } : {}),
      ...(performanceWordChecks ? { performanceWordChecks } : {}),
      ...(findingReviews ? { findingReviews } : {}),
      ...(returnSyncReviews ? { returnSyncReviews } : {}),
      performanceReview: { reviews: performanceReviews ?? [], selections: performanceSelections ?? {},
        reviewHash: manifest[performanceReviewPath] ?? null, selectionHash: manifest[performanceSelectionPath] ?? null },
      performances,
      meta: metaDoc,
      narrative: await exists(join(pdir, "narrative.json"))
        ? await tryParse(`productions/${id}/narrative.json`, raw => ProductionNarrativeSchema.parse(JSON.parse(raw)))
        : null,
      audioDrama: await exists(join(pdir, "audio-drama.json"))
        ? await tryParse(`productions/${id}/audio-drama.json`, raw => AudioDramaRecordSchema.parse(JSON.parse(raw)))
        : null,
      ...(adaptation ? { adaptation } : {}),
      music: await exists(join(pdir, MUSIC_RECORD_FILE))
        ? await tryParse(`productions/${id}/${MUSIC_RECORD_FILE}`, raw => MusicRecordSchema.parse(JSON.parse(raw)))
        : null,
      story,
      proseStyle,
      ...(audiobook !== null ? { audiobook } : {}),
      ...((await exists(join(pdir, "progress.json"))) ? {
        progress: await tryParse(`productions/${id}/progress.json`, (raw) => StoryProgressSchema.parse(JSON.parse(raw))) ?? { unreadable: true as const },
      } : {}),
      season,
      routing,
      routingTraversals: routing ? await readTraversalFromDirectory(dir,id,routing) : [],
      treatment,
      chapters,
      scenes,
      sceneFiles,
      episodes,
      episodeFiles,
      takes,
      reviews,
      selections,
      spine,
      cut,
      timeline,
      editorRequests,
      effectFamilies,
      transitionFamilies,
      pictureFamilies,
      editorRequestState,
      takeMediaInfo,
      ...(Object.keys(takeChecks).length > 0 ? { takeChecks } : {}),
      ...(Object.keys(joinVerdicts).length > 0 ? { joinVerdicts } : {}),
      ...(Object.keys(takeLooks).length > 0 ? { takeLooks } : {}),
    });
  }

  // series/<slug>.json — thin Series records (SPEC-023 R-9). A file that fails to parse is a
  // named problem and the row is dropped; the seasons it referenced remain ordinary productions.
  const series = [];
  const seriesFiles = (await listDir(join(dir, "series"))).filter((f) => f.endsWith(".json")).sort();
  for await (const [file, found] of readAhead(seriesFiles, (file) => attempt(`series/${file}`))) {
    const record = settle(`series/${file}`, found, (raw) => {
      const value = SeriesSchema.parse(JSON.parse(raw));
      const stem = file.slice(0, -".json".length);
      if (value.id !== stem) throw new Error(`series id "${value.id}" does not match file "${stem}"`);
      return value;
    });
    if (record) series.push(record);
  }

  let referenceReviews: WorldBundle["referenceReviews"] = [];
  if (await exists(join(dir, "references", "reviews.jsonl"))) {
    referenceReviews = (await readChanges(join(dir, "references", "reviews.jsonl"), signal))
      .map((line) => {
        const parsed = ReviewDecisionSchema.safeParse(line);
        return parsed.success ? parsed.data : null;
      })
      .filter((review): review is NonNullable<typeof review> => review !== null);
  }

  const proposals: StagedProposal[] = [];
  for (const pid of operational ? await listDir(join(dir, ".proposals")) : []) {
    // A settled proposal is over, whatever is still on disk. `accept` writes the tombstone and
    // then deletes best-effort, so a directory that lost its delete to a busy handle lingers with
    // the decision already recorded — and a founding build, accepting several in quick succession
    // under its own write pressure, leaves a whole set of them. Counting those would ask the
    // author again for a yes already given (SPEC-031 R-25, R-30). The gate's `listOpen` reads the
    // same file; this is the other reader, and every screen renders this snapshot.
    if (await exists(join(dir, ".proposals", pid, SETTLED_FILE))) continue;
    if (!(await exists(join(dir, ".proposals", pid, "proposal.json")))) continue;
    const proposal = await tryParse(`.proposals/${pid}/proposal.json`, (raw) => ProposalSchema.parse(JSON.parse(raw)));
    if (!proposal) continue;
    const ripple = (await exists(join(dir, ".proposals", pid, "ripple.json")))
      ? await tryParse(`.proposals/${pid}/ripple.json`, (raw) => RipplePreviewSchema.parse(JSON.parse(raw)))
      : null;
    const proposedArtDirection =
      proposal.kind === "art-direction"
        ? await tryParse(`.proposals/${pid}/${artDirectionPath}`, (raw) =>
            ArtDirectionRecordSchema.parse(JSON.parse(raw)),
          )
        : null;
    // The review is computed here because this is the one place that has both halves: the
    // proposed file and the base captured beside it.
    const readStaged = async (rel: string): Promise<string | null> =>
      (await exists(join(dir, ".proposals", pid, ...rel.split("/"))))
        ? await read(join(dir, ".proposals", pid, ...rel.split("/"))).catch(() => null)
        : null;
    const proposedByPath = new Map<string, string | null>();
    const baseByPath = new Map<string, string | null>();
    for (const t of proposal.targets) {
      proposedByPath.set(t.path, await readStaged(t.path));
      baseByPath.set(t.path, await readStaged(`_base/${t.path}`));
    }
    const review = projectReview({
      proposal,
      proposed: (path) => proposedByPath.get(path) ?? null,
      base: (path) => baseByPath.get(path) ?? null,
    });
    const proposedScenes: Record<string, SceneRecord> = {};
    if (proposal.kind === "scene-edit") {
      for (const target of proposal.targets) {
        if (!/^productions\/[^/]+\/scenes\/[^/]+\.json$/.test(target.path)) continue;
        const raw = proposedByPath.get(target.path);
        if (raw === null || raw === undefined) continue;
        try {
          const candidate = parseSceneRecord(raw);
          const sequence = linearizeSceneFlow(candidate);
          if (sequence.kind === "invalid") throw new SceneFlowRefused(sequence.findings);
          proposedScenes[target.path] = candidate;
        } catch (error) {
          problems.push({
            path: `.proposals/${pid}/${target.path}`,
            message: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          });
        }
      }
    }

    // Arke's episode script, whole, so the score can show it as a tracked draft (SPEC-057 R-54).
    const proposedScripts: Record<string, EpisodeScript> = {};
    if (proposal.kind === "episode-script") {
      for (const target of proposal.targets) {
        const raw = proposedByPath.get(target.path);
        if (raw === null || raw === undefined) continue;
        let json: unknown = null;
        try { json = JSON.parse(raw); } catch { /* reported below as unreadable */ }
        const parsed = EpisodeScriptSchema.safeParse(json);
        if (parsed.success) proposedScripts[target.path] = parsed.data;
        else problems.push({ path: `.proposals/${pid}/${target.path}`, message: parsed.error.issues[0]?.message ?? "unreadable script" });
      }
    }

    // Arke's chapter of comic pages, whole, so Pages can show it as a draft (SPEC-064 R-13).
    const proposedComics: Record<string, ComicScript> = {};
    if (proposal.kind === "comic-script") {
      for (const target of proposal.targets) {
        const raw = proposedByPath.get(target.path);
        if (raw === null || raw === undefined) continue;
        let json: unknown = null;
        try { json = JSON.parse(raw); } catch { /* reported below as unreadable */ }
        const parsed = ComicScriptSchema.safeParse(json);
        if (parsed.success) proposedComics[target.path] = parsed.data;
        else problems.push({ path: `.proposals/${pid}/${target.path}`, message: parsed.error.issues[0]?.message ?? "unreadable pages" });
      }
    }

    proposals.push({
      proposal,
      ripple,
      ...(Object.keys(proposedComics).length > 0 ? { comicScripts: proposedComics } : {}),
      ...(proposedArtDirection ? { artDirection: proposedArtDirection } : {}),
      ...(Object.keys(proposedScenes).length > 0 ? { scenes: proposedScenes } : {}),
      ...(Object.keys(proposedScripts).length > 0 ? { episodeScripts: proposedScripts } : {}),
      ...(review.targets.length > 0 || review.requiresDraft ? { review } : {}),
    });
  }
  // Proposals are operational staging, not committed entities. Keep parsing and reporting them,
  // but never offer their dot-prefixed files to the generic external-edit committer.
  for (const path of Object.keys(manifest)) {
    if (path.startsWith(".proposals/")) delete manifest[path];
  }

  const changesPath = join(dir, "changes.jsonl");
  const allChanges = !operational ? [] : cache
    ? await cache.derived("changes.jsonl", [changesPath], () => readChanges(changesPath, signal))
    : await readChanges(changesPath, signal);
  const historyCommits: ScanResult["historyCommits"] = {};
  for (const [index, change] of allChanges.entries()) {
    const path = change["path"];
    const hash = change["contentHashAfter"];
    if (typeof path !== "string" || (hash !== null && typeof hash !== "string")) continue;
    historyCommits[path] = { hash, changeCount: index + 1,
      ...(typeof change["toVersion"] === "number" ? { version: change["toVersion"] } : {}) };
  }
  const changes = allChanges
    .map((line) => {
      const r = ChangeRecordSchema.safeParse(line);
      return r.success ? r.data : null;
    })
    .filter((c): c is NonNullable<typeof c> => c !== null)
    .slice(-50);

  /*
   * The two candidates and the accepted key art, read by listing rather than by stat.
   *
   * Each of these arrives two ways: generated, where the dispatcher writes the name the job
   * asked for, and uploaded, where the file is named for the format its bytes actually carry.
   * A stat on `candidate.png` finds the first and silently loses the second — and the accepted
   * key art stopped being `world-art.png` for the same reason.
   */
  const keyArtCandidates = await imagesIn(dir, join("incoming", "world-image"), "incoming/world-image");
  const masterLookCandidates = await imagesIn(dir, join("incoming", "master-look"), "incoming/master-look");
  const stagedReferences = operational ? await readStagedReferences(dir) : {};
  const stagedReferenceOrigins: Record<string, BorrowedImageOrigin> = {};
  for (const file of Object.values(stagedReferences)) {
    if (!file.startsWith("incoming/staged-refs/")) continue;
    try {
      const origin = BorrowedImageOriginSchema.parse(JSON.parse(await read(join(dir, file + ".origin.json"))));
      stagedReferenceOrigins[file] = origin;
    } catch { /* Uploaded and local pictures have no borrowed origin. */ }
  }
  const keyArt = await findKeyArt(dir);
  /*
   * When the key art last changed, so the renderer can tell a new picture from the old one.
   *
   * The path alone cannot say: an uploaded PNG replacing a PNG keeps the name, and an <img> the
   * browser already holds at that URL is never re-requested — the frame you are standing on goes
   * on showing the picture you just replaced. The mtime moves whenever the bytes do.
   */
  const keyArtVersion =
    keyArt === null ? null : ((await stat(toExtendedLength(join(dir, keyArt))).catch(() => null))?.mtimeMs ?? null);

  const resolved = resolveArtDirection(meta, artDirectionRecord);
  const overrides: ArtDirectionOverride[] = [];
  for (const kit of referenceKits) {
    if (!kit.styleOverride?.trim()) continue;
    const sheet = sheets.find((candidate) => candidate.id === kit.sheetId);
    if (!sheet) continue;
    overrides.push({
      id: sheet.id,
      name: sheet.name,
      kind: sheet.type,
      description: kit.styleOverride.trim(),
    });
  }
  for (const production of productions) {
    if (!production.meta.styleOverride?.trim()) continue;
    overrides.push({
      id: production.meta.id,
      name: production.meta.title,
      kind: "production",
      description: production.meta.styleOverride.trim(),
    });
  }
  overrides.sort((a, b) => a.name.localeCompare(b.name));

  const visualAssets = new Set<string>();
  if (resolved.masterLook) visualAssets.add(resolved.masterLook);
  for (const entry of resolved.history) if (entry.masterLook) visualAssets.add(entry.masterLook);
  for (const artifact of artifacts) {
    if (artifact.kind === "image" || artifact.kind === "board") visualAssets.add(`artifacts/${artifact.file}`);
  }
  for (const kit of referenceKits) {
    for (const tile of kit.tiles) if (tile.file) visualAssets.add(`references/${kit.sheetId}/${tile.file}`);
    for (const compilation of kit.compilations) {
      visualAssets.add(`references/${kit.sheetId}/${compilation.file}`);
    }
  }
  for (const take of referenceTakes) {
    if (take.media && take.reference) {
      visualAssets.add(`references/${take.reference.sheetId}/takes/${take.id}/${take.media}`);
    }
  }
  for (const production of productions) {
    for (const scene of production.scenes) {
      if (scene.board) visualAssets.add(`productions/${production.meta.id}/${scene.board.image}`);
    }
    for (const take of production.takes) {
      if (take.kind !== "voice" && take.media) {
        visualAssets.add(`productions/${production.meta.id}/takes/${take.id}/${take.media}`);
      }
    }
  }

  let earlierAcceptedTakes = 0;
  // Counted alongside, because a proposal replacing the current look turns all of these into
  // earlier ones the moment it lands — see acceptedTakesAtCurrentVersion.
  let acceptedTakesAtCurrentVersion = 0;
  const countTake = (take: {
    kind?: string;
    provenance: { artDirectionVersion?: number };
    params?: Record<string, unknown>;
  }): void => {
    // Voice is not a look. A line of audio records no art direction version — nothing about it
    // depends on one — and the fallback below would otherwise read that silence as "made under
    // the current look" and count it among the work a new look strands. The same scan already
    // leaves voice out of visual assets for the same reason.
    if (take.kind === "voice") return;
    const style = take.params?.["artDirection"] as { source?: unknown } | undefined;
    if (style?.source !== undefined && style.source !== "world") return;
    // A visual take with no recorded version is a legacy or uploaded one, and the rest of the app
    // resolves that to the current look — accepting a character reference does exactly this.
    // Dropping it from both counts told somebody less work would be pinned than actually is.
    const at = take.provenance.artDirectionVersion ?? resolved.version;
    if (at < resolved.version) earlierAcceptedTakes += 1;
    else if (at === resolved.version) acceptedTakesAtCurrentVersion += 1;
  };

  const latestReferenceReviews = new Map<string, "accept" | "reject">();
  for (const review of referenceReviews) latestReferenceReviews.set(review.takeId, review.decision);
  for (const take of referenceTakes) {
    if (latestReferenceReviews.get(take.id) !== "accept") continue;
    countTake(take);
  }
  for (const production of productions) {
    const latest = new Map<string, "accept" | "reject">();
    for (const review of production.reviews) latest.set(review.takeId, review.decision);
    for (const take of production.takes) {
      if (latest.get(take.id) !== "accept") continue;
      countTake(take);
    }
  }

  const performanceBibles: NonNullable<WorldBundle["performanceBibles"]> = [];
  const bibleSheetIds = new Set([...sheets.filter(s => s.type === "character").map(s => s.id),
    ...(await readdir(join(dir, "references")).catch(() => [])).filter(id => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))]);
  const readPerformanceBible = (sheetId: string) => attemptIfPresent(`references/${sheetId}/performance-bible.jsonl`);
  for await (const [sheetId, found] of readAhead([...bibleSheetIds], readPerformanceBible)) {
    const path = `references/${sheetId}/performance-bible.jsonl`;
    if (found === null) continue;
    const raw = settle(path, found, text => text);
    const events: NonNullable<WorldBundle["performanceBibles"]>[number]["events"] = [];
    let damaged = raw === null || (Boolean(raw) && !raw!.endsWith("\n"));
    const lines = (raw ?? "").split("\n");
    if (raw && !raw.endsWith("\n")) lines.pop();
    for (const line of lines.filter(Boolean)) {
      try {
        const event = PerformanceBibleEventSchema.parse(JSON.parse(line));
        foldPerformanceBible([...events, event]); events.push(event);
      } catch { damaged = true; }
    }
    if (damaged) problems.push({ path, message: "Performance bible history needs repair. Intact revisions remain visible." });
    performanceBibles.push({ sheetId, events, hash: manifest[path] ?? null,
      ...(damaged ? { problem: "Performance bible history needs repair." } : {}) });
  }
  // One mention cites one thing (issue 1116): creation refuses a prop whose slug another prop
  // or a sheet holds, but a world written before that gate — or by hand — can still carry the
  // collision, and every reader would take it as it finds it (`resolvePropStates` cites both).
  // Both records stay loaded, since either may be cited by a shot's own control; the later one
  // is reported as a conflict — not as a file that could not be read, which it was not — naming
  // what holds the word, so a person can rename it.
  for (const [index, { prop, path }] of propEntries.entries()) {
    const earlier = propEntries.slice(0, index);
    // Two files claiming one id: a shot's own control cites a prop by id, and would find either.
    const sameId = earlier.find((entry) => entry.prop.id === prop.id);
    if (sameId) {
      problems.push({ kind: "conflict", path, message: `prop "${prop.name}" carries the id ${prop.id}, as does "${sameId.prop.name}" (${sameId.path}) — one record per id; remove or re-id one` });
    }
    const check = checkPropName(prop.name, earlier.map((entry) => entry.prop), sheets);
    if (check.ok) continue;
    const holder = check.reason === "prop" ? earlier.find((entry) => propSlug(entry.prop.name) === check.slug) : undefined;
    problems.push({
      kind: "conflict",
      path,
      message:
        check.reason === "empty"
          ? `prop "${prop.name}" has no letter or number to be cited by — rename it`
          : check.reason === "sheet"
            ? `prop "${prop.name}" answers to @${check.slug}, the sheet ${check.holder.name}'s id — rename the prop; a mention cites one thing`
            : `prop "${prop.name}" answers to @${check.slug}, as does "${holder?.prop.name ?? check.holder.name}" (${holder?.path ?? "another record"}) — rename one; a mention cites one thing`,
    });
  }

  const bundle: WorldBundle = {
    meta,
    bible,
    guide,
    artDirection: {
      ...resolved,
      reach: {
        visualAssets: visualAssets.size,
        referenceKits: referenceKits.filter((kit) => !kit.styleOverride?.trim()).length,
        productions: productions.filter((production) => !production.meta.styleOverride?.trim()).length,
        earlierAcceptedTakes,
        acceptedTakesAtCurrentVersion,
      },
      overrides,
    },
    keyArtCandidates,
    keyArt,
    keyArtVersion,
    masterLookCandidates,
    stagedReferences,
    stagedReferenceOrigins,
    sheets,
    canon,
    referenceKits,
    performanceBibles,
    referenceCandidates,
    props,
    placePlans,
    referenceTakes,
    referenceReviews,
    artifacts,
    clonedVoices,
    designedVoices,
    productions,
    series,
    proposals,
    // Rows only. discoverConversations reads summaries, never transcripts.
    conversations: operational ? (await discoverConversations(dir, cache)).summaries : [],
    // Same split for the bench (issue 305): rows to resume from, never the takes.
    benchSessions: operational ? opts.benchSessions ?? await discoverBenchSessions(dir) : [],
    changes,
    problems,
    externalEdits: [],
  };
  signal?.throwIfAborted();
  // A file this complete scan did not read was deleted or renamed; its entry goes with it.
  cache?.sweep();
  return { meta, bundle, problems, manifest, mediaManifest, changeCount: allChanges.length, historyCommits };
}
