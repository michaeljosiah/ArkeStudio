import { GUIDE_RECORD_FILE, PLACE_PLAN_SCHEMA_VERSION, SCREEN_ADAPTATION_RECORD_SCHEMA_VERSION, SCREEN_INVENT_QUOTE_SCHEMA_VERSION, ScreenAdaptationRecordSchema, hasScreenInventQuote } from "@arke-studio/contracts";
import { EXTENSION_DATA_FILE, EXTENSION_DATA_SCHEMA_VERSION } from "./extension-data.js";
import { mkdir, readdir, readFile, rm, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  ART_DIRECTION_PATH,
  CHARACTER_ALIASES_SCHEMA_VERSION,
  FOUNDING_IMAGES_SCHEMA_VERSION,
  ArtDirectionRecordSchema,
  BIBLE_PATH,
  deriveArtDirectionDescription,
  isGraphScene,
  migrateLegacyScene,
  newId,
  SceneRecordSchema,
  WorldMetaSchema,
  canonicalSceneFlow,
  type SceneRecord,
} from "@arke-studio/contracts";
import {
  carriesSceneFlow,
  carriesStageBlocking,
  carriesStageConstruction,
  carriesStageReferenceFrames,
  carriesStageSpeed,
  carriesStagePerformanceEase,
  carriesStageEvaluatorVersion,
  carriesStagePlate,
  STAGE_PLATE_SCHEMA_VERSION,
  carriesStageKit,
  STAGE_KIT_SCHEMA_VERSION,
  carriesStageLook,
  STAGE_LOOK_SCHEMA_VERSION,
  carriesStageWords,
  STAGE_WORDS_SCHEMA_VERSION,
  carriesStagePose,
  STAGE_POSE_SCHEMA_VERSION,
  carriesStageAnimatic,
  STAGE_ANIMATIC_SCHEMA_VERSION,
  carriesSongWindow,
  carriesBoardTarget,
  carriesShotView,
  carriesShotPerformance,
  carriesShotWhereabouts,
  carriesSceneScore,
  carriesScoreSpots,
  carriesScoreWordLink,
  carriesStagePosition,
  SCENE_SONG_WINDOW_SCHEMA_VERSION,
  BOARD_TARGET_SCHEMA_VERSION,
  SHOT_VIEW_SCHEMA_VERSION,
  SHOT_PERFORMANCE_SCHEMA_VERSION,
  SHOT_WHEREABOUTS_SCHEMA_VERSION,
  SCENE_SCORE_SCHEMA_VERSION,
  SCENE_SCORE_SPOTS_SCHEMA_VERSION,
  SCORE_WORD_LINK_SCHEMA_VERSION,
  carriesStageEasing,
  carriesStagePerformance,
  carriesStageRig,
  carriesBeat,
  carriesVisualNovel,
  upgradeLegacySceneCandidate,
  VISUAL_NOVEL_SCHEMA_VERSION,
  GRAPH_SCENE_SCHEMA_VERSION,
  STAGE_BLOCKING_SCHEMA_VERSION,
  STAGE_EASING_SCHEMA_VERSION,
  STAGE_PERFORMANCE_SCHEMA_VERSION,
  STAGE_RIG_SCHEMA_VERSION,
} from "../productions/scene-record.js";
import { atomicWriteFile, renameWithRetry } from "./atomic.js";
import { completesFoundingLook } from "../references/master-look.js";
import { carriesEditorEffects, carriesEditorTransitions, carriesEditorAppearance, carriesPictureMotion, carriesEditorText, carriesClipSpeed, carriesSoundFade, carriesPictureLook, carriesSoundLevels, carriesSoundGate, carriesLaidRoom, carriesPictureFraming, carriesSoundRides, carriesClipLoop, carriesMasterLoudness, carriesSoundAnchor, carriesTemporaryTrack, carriesPreLap } from "../productions/timeline-record.js";
import { carriesTranscriptionTiming } from "../productions/timeline-record.js";
import { appendChanges, readChanges } from "./change-writer.js";
import { fromPortable, toExtendedLength } from "./paths.js";
import { JsonFile, MarkdownFile, sha256 } from "./text-files.js";

/**
 * The commit primitive (SPEC-002 §2.5, D1): every mutation to a world goes through here, and
 * atomicity, base-hash verification, history, versioning and the change log live here — once.
 *
 * A commit is a journalled transaction (R-15, master spec §3.5):
 *   planning   — journal and staging on disk; nothing canonical touched
 *   committing — snapshots and staged files may have begun landing
 *   done       — everything renamed and logged; cleanup only
 *
 * Recovery on open rolls back from `planning` (world byte-identical to before) and rolls
 * forward from `committing` (idempotent — every step checks recorded hashes).
 */

/** Thrown by test hooks to simulate a kill: recovery, not in-process rollback, must handle it. */
export class CrashSignal extends Error {}

export class CommitStaleError extends Error {
  constructor(readonly stale: Array<{ path: string; expected: string | null; found: string | null }>) {
    super(
      `commit refused: base moved for ${stale.map((s) => s.path).join(", ")} — staleness is detected, never merged`,
    );
  }
}

export class CommitPlanError extends Error {}

export interface CommitFileInput {
  /** World-relative portable path, e.g. "characters/maren-kest.md". Never world.json. */
  path: string;
  action: "replace" | "create" | "delete";
  /** Full proposed content for replace/create. The committer stamps version fields itself. */
  content?: string;
  /** Binary, unversioned files carry base64 in the journal and land as their original bytes. */
  encoding?: "base64";
  /** sha256 of the base content this change was drafted against; null for create (R-27). */
  baseHash: string | null;
  /**
   * The last committed content when the physical live file is an outside edit. The live bytes
   * still satisfy `baseHash`; this value supplies the version, diff and outgoing history snapshot.
   * Explicit null means the outside edit created the file.
   */
  committedBase?: string | null;
  /** Last committed hash when those bytes are unavailable for an unversioned outside edit. */
  committedBaseHash?: string | null;
  /**
   * Save without cutting a version (SPEC-012 R-5): direct chapter authoring and shot prompt
   * overrides are production output, not gated change. The history snapshot for the current
   * version is refreshed rather than a new one cut.
   * Art direction permits only completion of founding v1 with its approved preview.
   */
  preserveVersion?: boolean;
}

export interface CommitInput {
  kind: string;
  source: string;
  proposalId?: string;
  files: CommitFileInput[];
  /** Reserve this many canon ids in the same transaction (world.json nextCanonId). */
  allocateCanonIds?: number;
  /**
   * Raise world.json.schemaVersion to this value in the same transaction (SPEC-023 R-23,
   * issue #403). Only ever raises — a world already at or above the requested version is left
   * alone — so the first feature write that needs the newer boundary carries it, and a retry
   * is a no-op.
   */
  raiseSchemaVersion?: number;
  /**
   * The client request this commit answers (issue #384). Stamped on the change lines so a
   * redelivered request can find the commit that already served it and return the same result
   * instead of creating a second entity.
   */
  requestId?: string;
  /**
   * Fields to set on world.json in the same transaction — the world's own label, never its
   * identity. The folder name is the address every path, artifact and lock hangs off, so
   * nothing here may rename it (SPEC-002's stable-identity rule applied to the world itself).
   */
  worldFields?: Record<string, unknown>;
  /**
   * Recheck a production read set after staging, while rollback is still legal (SPEC-053 R-36).
   * This host-only callback is never serialized into the journal. Recovery after the committing
   * marker must finish the recorded transaction even if a source has subsequently changed.
   */
  validateBeforeCommit?: () => Promise<void>;
}

export interface CommitResult {
  commitId: string;
  canonRevision: number;
  /** Canon ids reserved by this commit, in order. */
  allocatedCanonIds: string[];
  /** path → new version (sheets, scenes, chapters, story). */
  versions: Record<string, number>;
  /**
   * path → hash of the bytes this commit wrote, for every file it wrote. A caller that reads
   * the file back to learn its base can be handed an outside edit that landed in between; the
   * transaction knows what it committed (codex, PR 879).
   */
  hashes?: Record<string, string>;
}

interface JournalFile {
  path: string;
  encoding?: "base64";
  action: "replace" | "create" | "delete";
  baseHash: string | null;
  newHash: string | null;
  /** Snapshot of the outgoing content (world-relative), when the entity is versioned. */
  historyPrev: string | null;
  /** Snapshot of the incoming content — what makes closed-world reconciliation able to name a prior version. */
  historyNew: string | null;
  prevContent?: string;
  newContent?: string;
}

interface Journal {
  protocolVersion?: 2;
  commitId: string;
  phase: "planning" | "prepared" | "committing" | "done";
  kind: string;
  source: string;
  proposalId?: string;
  at: string;
  canonRevisionFrom: number;
  canonRevisionTo: number;
  worldJsonBaseHash: string;
  worldJsonNewContent: string;
  files: JournalFile[];
  changes: object[];
  allocatedCanonIds: string[];
}

export interface CommitHooks {
  /** Test hook: throw from a point to simulate a kill exactly there. */
  at?: (point: string) => void;
}

/** An interrupted commit still on disk, named but not acted on (see `Committer.pendingRecovery`). */
export interface PendingCommit {
  commitId: string;
  phase: "prepared" | "committing";
}

const COMMIT_DIR = ".commit";

function fileBytes(content: string, encoding?: "base64"): string | Buffer {
  return encoding === "base64" ? Buffer.from(content, "base64") : content;
}

function fileHash(content: string, encoding?: "base64"): string {
  return sha256(fileBytes(content, encoding));
}

// ---------------------------------------------------------------------------
// Path classification — which track a file belongs to (§2.6)
// ---------------------------------------------------------------------------

type Classified =
  | { track: "canon"; id: string }
  | { track: "sheet"; collection: "characters" | "locations" | "factions"; id: string }
  | { track: "scene"; production: string; file: string }
  | { track: "chapter"; production: string; file: string }
  | { track: "story"; production: string }
  | { track: "prose-style"; production: string }
  | { track: "routing"; production: string }
  | { track: "season"; production: string }
  | { track: "narrative"; production: string }
  | { track: "adaptation"; production: string }
  | { track: "episode"; production: string; file: string }
  | { track: "episode-script"; production: string; file: string }
  | { track: "comic-script"; production: string; file: string }
  | { track: "series"; id: string }
  | { track: "production-meta"; production: string }
  | { track: "art-direction" }
  | { track: "bible" }
  | { track: "guide" }
  | { track: "unversioned" };

export function classify(path: string): Classified {
  const narrative = /^productions\/([a-z0-9-]+)\/narrative\.json$/.exec(path);
  if (narrative) return { track: "narrative", production: narrative[1]! };
  const adaptation = /^productions\/([a-z0-9-]+)\/adaptation\.json$/.exec(path);
  if (adaptation) return { track: "adaptation", production: adaptation[1]! };
  if (path === BIBLE_PATH) return { track: "bible" };
  // A world's Guide (SPEC-059 R-8) is versioned as a sheet is, a JSON record like a story's.
  if (path === GUIDE_RECORD_FILE) return { track: "guide" };
  let m = /^canon\/(CANON-\d+)\.md$/.exec(path);
  if (m) return { track: "canon", id: m[1]! };
  m = /^(characters|locations|factions)\/([a-z0-9][a-z0-9-]*)\.md$/.exec(path);
  if (m) return { track: "sheet", collection: m[1] as "characters", id: m[2]! };
  m = /^productions\/([a-z0-9-]+)\/scenes\/([^/]+)\.json$/.exec(path);
  if (m) return { track: "scene", production: m[1]!, file: m[2]! };
  m = /^productions\/([a-z0-9-]+)\/chapters\/([^/]+)\.md$/.exec(path);
  if (m) return { track: "chapter", production: m[1]!, file: m[2]! };
  m = /^productions\/([a-z0-9-]+)\/story\.json$/.exec(path);
  if (m) return { track: "story", production: m[1]! };
  m = /^productions\/([a-z0-9-]+)\/prose-style\.json$/.exec(path);
  if (m) return { track: "prose-style", production: m[1]! };
  m = /^productions\/([a-z0-9-]+)\/routing\.json$/.exec(path);
  if (m) return { track: "routing", production: m[1]! };
  m = /^productions\/([a-z0-9-]+)\/season\.json$/.exec(path);
  if (m) return { track: "season", production: m[1]! };
  m = /^productions\/([a-z0-9-]+)\/episodes\/([^/]+)\.json$/.exec(path);
  if (m) return { track: "episode", production: m[1]!, file: m[2]! };
  // An audio drama's episode script (SPEC-057 R-83): versioned and snapshotted like an episode.
  m = /^productions\/([a-z0-9-]+)\/scripts\/([^/]+)\.json$/.exec(path);
  if (m) return { track: "episode-script", production: m[1]!, file: m[2]! };
  // A graphic novel chapter's comic script (SPEC-064 R-10): versioned and snapshotted the same way.
  m = /^productions\/([a-z0-9-]+)\/comic\/([^/]+)\.json$/.exec(path);
  if (m) return { track: "comic-script", production: m[1]!, file: m[2]! };
  m = /^series\/([a-z0-9-]+)\.json$/.exec(path);
  if (m) return { track: "series", id: m[1]! };
  m = /^productions\/([a-z0-9-]+)\/production\.json$/.exec(path);
  if (m) return { track: "production-meta", production: m[1]! };
  if (path === ART_DIRECTION_PATH) return { track: "art-direction" };
  return { track: "unversioned" };
}

/**
 * Fields the committer writes itself, so a proposal restating them says nothing (R-12, D7).
 *
 * `version` and `updated` are stamped below from the base and the clock, never from what was
 * staged — which is exactly why they cannot be read as evidence of a change. A file whose only
 * difference is the version it declares or the day it was written is a file that says the same
 * thing.
 */
const STAMPED_BY_COMMITTER = ["version", "updated"] as const;

/** World Chat's first conversation in a world; named when the registry was made (issue 2815). */
export const WORLD_CHAT_SCHEMA_VERSION = 2;
/** A terminal frame run's outcome on its scene; named when the registry was made (issue 2815). */
export const FRAME_RUN_OUTCOME_SCHEMA_VERSION = 4;
/** The world schema a landed prose style fences (turn 128); scan.ts's ladder names it. */
export const PROSE_STYLE_SCHEMA_VERSION = 10;
/**
 * A World Chat turn held to a passage or to a reply (turn 128) is recorded under a
 * `turn.constraints` event a build older than the constraints reads as corruption, so the
 * world is fenced here first and that build refuses it by name instead (codex on PR 903).
 * Past the style's and past the stage's, not the same as either (codex, round four): the build
 * that shipped the style supports 10, the one that shipped the stage's construction supports 11,
 * and neither has an arm for the event, so a world either can open must not hold one.
 */
export const TURN_CONSTRAINTS_SCHEMA_VERSION = 12;
/**
 * An imported chapter carries `source` (turn 131), a field of a strict record: a build without
 * it drops every imported chapter on scan rather than refusing, so the import commit fences the
 * world past the constraints' boundary and the older build refuses it by name (codex on PR 916).
 */
export const CHAPTER_SOURCE_SCHEMA_VERSION = 13;
/**
 * A measured `hasVideo` on an artifact sidecar (PR 944). `MediaInfoSchema` is strict, so a build
 * older than the field parses such a sidecar as a failure and drops the artifact on scan — and
 * with it every timeline clip that cites it. Encoded video metadata was fenced at eleven for the
 * same reason; this field arrives on every measurement, including the audio-only ones that
 * carry no width, so it needs a boundary of its own past the chapter's.
 */
export const MEDIA_HAS_VIDEO_SCHEMA_VERSION = 14;
/** Older strict sidecar readers omit retired artifacts, breaking retained citations. */
export const ARTIFACT_RETIREMENT_SCHEMA_VERSION = 18;
/**
 * An audiobook take's sidecar carries `generation.source: "audiobook"` (design turn 146,
 * SPEC-047 R-3), a member of a union a build older than the audiobook cannot parse: the strict
 * sidecar read fails and the artifact drops on scan, and with it every take of the book. Fenced
 * with the sidecar that introduces it, as `hasVideo` and retirement are.
 */
export const AUDIOBOOK_TAKE_SCHEMA_VERSION = 23;
/**
 * A directed take's sidecar names its direction (SPEC-047 R-6, R-8): `directionHash`,
 * `delivery` and `providerTextHash` on the generation, fields the audiobook's first build
 * reads as unknown and refuses with the whole sidecar. Fenced with the first sidecar that
 * carries them, as the take itself was.
 */
export const AUDIOBOOK_DIRECTION_SCHEMA_VERSION = 24;
/**
 * A remade take's sidecar names the take it stands beside (SPEC-047 R-4, issue 1190):
 * `remakeOf` on the generation, a field the builds before it read as unknown and refuse with
 * the whole sidecar. Fenced with the first sidecar that carries it, as the direction was.
 */
export const AUDIOBOOK_REMAKE_SCHEMA_VERSION = 25;
/**
 * A world's own models (design turn 153): `models` on world.json, and on a production setup
 * draft. Both schemas are strict, so a build that predates the field fails the parse — for
 * world.json that drops the whole world from the list rather than saying an update is needed.
 * Fenced with the first write that carries it, including a world founded with a choice.
 */
export const WORLD_MODELS_SCHEMA_VERSION = 27;
/**
 * A chapter's cast carries the author's corrections (design turn 155, SPEC-012 R-62): `pins`
 * and `lost` on `.voices/<chapter>.json`, a strict record the builds before it read as
 * unreadable — which makes a chapter refused under `Cast` until it is cast again, paid again.
 * Raised before the first record with pins is written. 28–30 are claimed by unmerged branches
 * (worldbuilding chat, approvals, images), so this takes the next number clear of them.
 */
export const VOICE_PINS_SCHEMA_VERSION = 31;
/**
 * A take a person recorded (design turn 155c, SPEC-047 R-34..R-36): `source` and `recording` on
 * the chapter's audiobook take, `recording` on the take's sidecar generation, and the
 * `recorded-take` rights scope in `audio/rights.jsonl`. All three are read strictly by the builds
 * before it — a take record unreadable, a sidecar dropped with its take, the rights log refused
 * as damaged — so the world is raised before the first of them is written.
 */
export const RECORDED_TAKE_SCHEMA_VERSION = 32;
/**
 * Markers and the words a direction was written for (design turn 155e/f, SPEC-047 R-40, R-43):
 * the `delivery` cue kind in a block's plan, and `text` and `dropped` on the direction entry. The
 * builds before it read the chapter's audiobook record strictly and would take it for
 * unreadable — every take of the chapter lost to a run that makes them again — so the world is
 * raised before the first direction carrying any of them is written.
 */
export const AUDIOBOOK_MARKERS_SCHEMA_VERSION = 33;
/**
 * One narrator performs the cast, and a narrator for the book (design turn 155g/h, SPEC-047
 * R-44..R-46): `reading: "performed"`, `notes` and `narrator` on the strict book record, and
 * `noteHeld` on a take. A build before it reads the book record as unreadable — the reading
 * lost, the narrator the app's — and the chapter's record as unreadable, every take lost.
 */
export const AUDIOBOOK_PERFORMED_SCHEMA_VERSION = 34;
/**
 * One voice direction (design turn 181, SPEC-047 R-7, SPEC-049 R-22): a block's note longer
 * than the phrase it replaced, a `sound` cue, or a plan with no delivery. The builds before it
 * read the chapter's audiobook record strictly and would take it for unreadable — every take of
 * the chapter lost — so the world is raised before the first such direction is written. A note
 * that fits the old phrase is written under that key and raises nothing. 35–42 are claimed.
 */
export const AUDIOBOOK_NOTE_SCHEMA_VERSION = 43;
/**
 * The director reads the book (design turn 184, SPEC-047 R-53, R-54): `note`, `chapterNotes`
 * and `noteSources` on the strict book record. A build before it reads the record as unreadable
 * — the reading lost, the narrator the app's, every performed note gone — so the world is raised
 * before the first book record carrying any of them is written. 44 is the conversation inputs'.
 */
export const AUDIOBOOK_READING_NOTES_SCHEMA_VERSION = 45;
/**
 * Grouped reads and one loudness (design turn 185): `grouped` and `loudness` on a take and its
 * sidecar's generation, `split` on a flag, and `requests` on the strict book record. A build
 * before it reads each strictly — a chapter's record unreadable and every take lost, a sidecar
 * dropped with its take, the book's reading lost — so the world is raised before the first.
 */
export const AUDIOBOOK_GROUPED_SCHEMA_VERSION = 46;
/**
 * Pictures that follow the words (design turn 186, SPEC-047 R-73): `pictures` on the chapter's
 * strict audiobook record. A build before it reads such a record as unreadable — every take of the
 * chapter lost to a run that would make them again — so the world is raised before the first
 * record carrying a picture is written. A record with none is written without the field.
 */
export const AUDIOBOOK_PICTURES_SCHEMA_VERSION = 47;
/**
 * Timing held to the blocks (design turn 187, SPEC-047 R-89): `timing`, `reactions`, `beds` and
 * `sounds` on the chapter's strict audiobook record, and a reaction's take under its own key. A
 * build before it reads such a record as unreadable — every take of the chapter lost to a run that
 * would make them again — so the world is raised before the first record carrying any of them.
 */
export const AUDIOBOOK_TIMING_SCHEMA_VERSION = 48;
/**
 * The chapter's look (design turn 191c, SPEC-047 R-98): `look` on the chapter's strict audiobook
 * record, and `look` on a picture that keeps the lines it was made under. A build before it reads
 * such a record as unreadable — every take of the chapter lost to a run that would make them
 * again — so the world is raised before the first record carrying either.
 */
export const AUDIOBOOK_LOOK_SCHEMA_VERSION = 49;
/**
 * Looks per character (design turn 193, SPEC-047 R-112..R-117): `lookId`, `from`, `reading` and
 * `conflicts` on a chapter look's characters, `mood` on the look, the look each person rode on a
 * picture's stamp, and on a kit look `framing`, `mainFile`, `closeFile` and `closeTakeId`. A
 * build before it reads the chapter's record, and a kit that holds such a look, as unreadable, so
 * the world is raised before the first write of any of them. The design drew this as 50; 50 and
 * 51 were taken by world chat while it waited, so it is 52.
 */
export const AUDIOBOOK_LOOKS_SCHEMA_VERSION = 52;
/**
 * A character's `shortName` (design turn 194, rule 12b), a field of a strict sheet: a build
 * without it drops the sheet on scan, and with it the character, so the world is fenced with the
 * first sheet that carries one — whoever wrote it, a form, a conversation or an external edit.
 */
export const SHEET_SHORT_NAME_SCHEMA_VERSION = 59;
/**
 * The shot a picture was made from (design turn 194g, SPEC-047 R-120, R-121): `shot` on a picture
 * in the chapter's strict audiobook record, so a made picture's card keeps its frame, who was not
 * in it and its checks. A build before it reads such a record as unreadable — every take of the
 * chapter lost to a run that would make them again — so the world is raised before the first.
 * Sixty is production readiness's (SPEC-051 T-9), so this is 61.
 */
export const AUDIOBOOK_PICTURE_SHOT_SCHEMA_VERSION = 61;
/** The prompt a picture's historical checks examined; earlier readers reject the added field. */
export const AUDIOBOOK_PICTURE_CHECK_PROMPT_SCHEMA_VERSION = 101;
/** Explicit retained-picture look review: older strict chapter readers reject the added field. */
export const AUDIOBOOK_PICTURE_LOOK_REVIEW_SCHEMA_VERSION = 105;
/**
 * Picture shapes (design turn 235): a picture's Tall and a book's shapes. Both records are read
 * strictly by the builds before them, which would read a whole chapter or book as unreadable and
 * then write defaults over it (codex on PR 2166), so the world is raised before the first of either.
 */
export const AUDIOBOOK_PICTURE_SHAPES_SCHEMA_VERSION = 106;
/**
 * A chapter's own narrator (SPEC-047 R-195): `chapterNarrators` on the strict book record. A
 * build before it reads such a record as unreadable, and every chapter then loses the book's
 * narrator and notes along with it, so the world is raised before the first write (R-49).
 * Picture shapes took 106 first, so this is 107.
 */
export const AUDIOBOOK_CHAPTER_NARRATOR_SCHEMA_VERSION = 107;
/**
 * A world's teasers (design turn 236, SPEC-059 R-24): `teasers` on the strict Guide record. A build
 * before it reads such a record as unreadable, and the Guide then refuses every write until it is
 * fixed by hand, so the world is raised before the first teaser is kept.
 */
export const GUIDE_TEASERS_SCHEMA_VERSION = 108;
/**
 * Picture marks (design turn 237, SPEC-047 R-202): `mark` on a picture in the chapter's strict
 * audiobook record, a picture set at a sentence inside its block. A build before it reads such a
 * record as unreadable, and every take of the chapter then reads as lost, so the world is raised
 * before the first mark is written.
 */
export const AUDIOBOOK_PICTURE_MARKS_SCHEMA_VERSION = 109;
/**
 * Music productions (design turn 238, SPEC-060 R-1, R-4): `medium: "music"` on a production and
 * its `music.json`. A build before it cannot read the medium, so it would drop the production from
 * the world without a word; the world is raised when the first music production is made.
 */
export const MUSIC_SCHEMA_VERSION = 110;
/**
 * Music in the Guide (design turn 238f, 238g, SPEC-059 R-35, R-36): `theme` on a Guide entry and a
 * `song` teaser, both on the strict Guide record. A build before it reads such a record as
 * unreadable and the Guide then refuses every write, so the world is raised before the first is kept.
 * World Chat's music cards (SPEC-060 R-19) share it: a creation plan carrying an album's start, and
 * an album card, are preparations a build before it cannot read.
 */
export const GUIDE_THEMES_SCHEMA_VERSION = 111;
/**
 * A music track's composer (design turn 238i, SPEC-060 R-9): `session` on `music.json`, and the
 * length, instrumental and track a music take's params carry in the album's Bench session. A build
 * before it reads the strict record and the session's takes as unreadable, so the world is raised
 * before the first is written.
 */
export const MUSIC_COMPOSER_SCHEMA_VERSION = 112;

/** Do these production.json bytes make the production music (SPEC-060 R-1)? */
function carriesMusic(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === "object" && value !== null && (value as Record<string, unknown>)["medium"] === "music";
  } catch {
    return false;
  }
}

/** Do these guide.json bytes keep a description, a draft's mark or a story (SPEC-059 R-39 – R-41)? */
function carriesGuideDescriptions(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    const entries = ["characters", "locations", "factions"].flatMap((kind) => (typeof record[kind] === "object" && record[kind] !== null ? Object.values(record[kind] as Record<string, unknown>) : []));
    return "story" in record || entries.some((entry) => typeof entry === "object" && entry !== null && ("description" in entry || "drafted" in entry));
  } catch {
    return false;
  }
}

/** Do these guide.json bytes keep a theme or a song teaser (SPEC-059 R-35, R-36)? */
function carriesGuideMusic(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    const entries = ["characters", "locations", "factions"].flatMap((kind) => (typeof record[kind] === "object" && record[kind] !== null ? Object.values(record[kind] as Record<string, unknown>) : []));
    const themed = entries.some((entry) => typeof entry === "object" && entry !== null && "theme" in entry);
    const sung = Array.isArray(record["teasers"]) && record["teasers"].some((teaser: unknown) => typeof teaser === "object" && teaser !== null && (teaser as Record<string, unknown>)["kind"] === "song");
    return themed || sung;
  } catch {
    return false;
  }
}
/**
 * Where a picture's subject stands (design turn 197b): `focus` on a picture in the chapter's
 * strict audiobook record, which the video's vertical crop and Slow push follow. A build before
 * it reads such a record as unreadable, so the world is raised before the first. Sixty-two and
 * sixty-three are the production cards' (SPEC-051), so this is 64.
 */
export const AUDIOBOOK_PICTURE_FOCUS_SCHEMA_VERSION = 64;
/**
 * Looks chosen for one picture and not yet made (design turn 193d, SPEC-047 R-146): `ownLooks` on
 * the chapter's strict audiobook record, held on the block until the picture is made. A build
 * before it reads such a record as unreadable, so the world is raised before the first.
 */
export const AUDIOBOOK_OWN_LOOKS_SCHEMA_VERSION = 65;
/**
 * Seams set by hand between a chapter's blocks (design turn 198, SPEC-047 R-147): `seams` on the
 * chapter's strict audiobook record. A build before it reads such a record as unreadable, and
 * would read every take of the chapter as lost, so the world is raised before the first.
 */
export const AUDIOBOOK_SEAMS_SCHEMA_VERSION = 66;
/**
 * The hash of each paragraph beside a chapter's cast (design turn 198, SPEC-012 R-66):
 * `paragraphs` on the strict `.voices/<chapter>.json`, which a build before it reads as
 * unreadable — the chapter refused under `Cast` until it is cast again, paid again — so the world
 * is raised before the first record carrying it. Sixty-six is the same turn's block seams.
 */
export const CAST_PARAGRAPHS_SCHEMA_VERSION = 67;
/**
 * A character's `narration` (design turn 200, SPEC-047 R-165), a field of a strict sheet: a build
 * without it drops the sheet on scan, and with it the character, so the world is fenced with the
 * first sheet that carries one, however it was written — the Voice tab, a draft, or by hand.
 */
export const SHEET_NARRATION_SCHEMA_VERSION = 68;
/**
 * The beats the director named when a chapter was grouped by beats (design turn 201, SPEC-047
 * R-175): `beats` on the chapter's strict audiobook record, which a build before it reads as
 * unreadable — every take of the chapter read as lost — so the world is raised before the first.
 */
export const AUDIOBOOK_BEATS_SCHEMA_VERSION = 69;
/** Turn 208: strict old readers must not drop a record containing motion or acoustic word timing. */
export const AUDIOBOOK_MOTION_SCHEMA_VERSION = 73;
/**
 * The story a production setup is adapted from (design turn 205, SPEC-052 R-2): `source` on the
 * strict setup draft in its conversation, which a build before it reads as an unreadable setup —
 * so the world is raised before the first draft that names one, from the rail or from Arke.
 */
export const ADAPT_FROM_SCHEMA_VERSION = 70;
/**
 * A micro drama's Target (design turn 205, SPEC-052 R-6): `target` on the strict setup draft and on
 * the strict season.json, which a build before it reads as an unreadable setup or season. The
 * world is raised before the first draft that carries one, which becoming a micro drama seeds,
 * and before a creation that writes one.
 */
export const PRODUCTION_TARGET_SCHEMA_VERSION = 71;
/**
 * An audio drama (SPEC-057, issue 1857): the `audio-drama` kind on the strict setup draft, and
 * `audio-drama.json` beside its production. A build before it reads the kind as a story with
 * chapters and the draft as unreadable, so the world is raised before either is written.
 */
export const AUDIO_DRAMA_SCHEMA_VERSION = 90;
/**
 * An audio drama's episode scripts (SPEC-057 R-83, codex on PR 1870): a build before them reads
 * the world and shows every script as absent, so any landing of one — a save, an accepted
 * proposal, a restore or an adopted edit — raises the world first.
 */
export const EPISODE_SCRIPT_SCHEMA_VERSION = 91;
/**
 * A graphic novel (SPEC-064): the kind, `comic.json`, its chapters' comic scripts and its pages'
 * takes. An older scanner would open the production as a plain book and drop the comic files.
 */
export const GRAPHIC_NOVEL_SCHEMA_VERSION = 114;
const GRAPHIC_NOVEL_FILE = /^productions\/[^/]+\/(comic\.json$|comic\/|comic-pages\/)/;
/**
 * A graphic novel's style and adaptation (design turns 248, 249): `style` and `adapts` in its strict
 * `comic.json`, a panel's `source` in its strict comic script, Arke's drafted pages staged as a
 * `comic-script` proposal, and a graphic novel's setup draft. A build of 114 refuses each of them
 * as unreadable, so any landing of one raises the world first.
 */
export const COMIC_ADAPTATION_SCHEMA_VERSION = 115;
/**
 * The audiobook's opening and closing credits (design turn 252, SPEC-047 R-215): the production's
 * `.audiobook/credits.json`, and the credits' reading record beside the chapters'. A build of 115
 * neither reads nor keeps them, so the first write of either raises the world.
 */
export const AUDIOBOOK_CREDITS_SCHEMA_VERSION = 116;
const COMIC_ADAPTATION_KEYS = /"(style|adapts|source)"\s*:/;
/**
 * A comic page's picture review (design turn 253, SPEC-064 R-67 – R-73): `review` on a take and a
 * `likeness` warning marked Seen, strict fields of the page record a build of 116 refuses, which
 * would drop every take on the page.
 */
export const COMIC_PAGE_REVIEW_SCHEMA_VERSION = 117;
const COMIC_PAGE_REVIEW_KEYS = /"review"\s*:|"likeness"/;
/**
 * A comic chapter's page plan and the cold read of Arke's draft (design turn 254, SPEC-064 R-60 –
 * R-66): `plan` and `read` on the strict comic script, which a build of 117 refuses, dropping the
 * chapter's pages with them.
 */
export const COMIC_PLAN_SCHEMA_VERSION = 118;
/**
 * The usual settings as one card in a graphic novel's setup (design turn 256a): `comicAsk: "usual"`
 * on the strict setup draft, which a build of 118 refuses as an unreadable setup. A chapter plan's
 * `mysteries` rides here too: a build of 118 refuses it in the strict plan.
 */
export const COMIC_USUAL_SCHEMA_VERSION = 119;
/** An explicit pilot on the strict setup plan cannot be read by builds through 119 (issue 2252). */
export const COMIC_PILOT_SCHEMA_VERSION = 120;
const COMIC_PLAN_KEYS = /"(plan|read)"\s*:/;
/**
 * Panel by panel (design turn 269, SPEC-064 R-36a – R-48a): the panels and placed words on the strict
 * page record, and the typeface on the strict settings, which a build of 122 refuses, dropping the
 * page's takes or the book's settings with them. An overlay take is refused by no reader, but a
 * build of 122 holds its export, so it rides here too.
 */
export const COMIC_PANELS_SCHEMA_VERSION = 123;
/** An original book's plan (design turn 272): `about` and `noPicture` on the strict setup plan, which a build of 123 refuses as an unreadable setup. */
export const COMIC_ORIGINAL_SCHEMA_VERSION = 124;
/**
 * A reader's description and the story's end in the Guide (design turn 274, SPEC-059 R-39 – R-42):
 * `description` and `drafted` on an entry and `story` on the strict Guide record. A build of 124
 * reads such a record as unreadable and its Guide then refuses every write, so the world is raised
 * before the first is kept.
 */
export const GUIDE_DESCRIPTIONS_SCHEMA_VERSION = 125;
const COMIC_PANELS_KEYS = /"(panelTakes|placements|typeface)"\s*:|"mode"\s*:\s*"overlay"/;
/**
 * An audio drama's takes (SPEC-057 R-29, codex on PR 1871): `drama-takes/` and the `episode` on a
 * take's strict audiobook sidecar. A build before them drops each such artifact as unreadable.
 */
export const DRAMA_TAKE_SCHEMA_VERSION = 92;
/** A generated sound's sidecar (SPEC-057 R-48): `source: "sound"` is unreadable to a build before it. */
export const SOUND_ARTIFACT_SCHEMA_VERSION = 93;
/**
 * A clip's dialogue without its music (issue 3564): `source: "stem"` on an artifact's strict
 * sidecar. A build before it drops the artifact as unreadable, and the Cut that places it then
 * refuses to play, so the world is raised with the first one filed. (176 follows 175, a scene's
 * score; renumber at merge if another branch lands first.)
 */
export const DIALOGUE_STEM_SCHEMA_VERSION = 176;
/**
 * A scene's dub (design turn 294, step 4; SPEC-036 R-53): `source: "dub"` on an artifact's strict
 * sidecar, which a build before it drops as unreadable, so the world is raised with the first one
 * filed. (196 follows 195, the Score's spots; renumber at merge if another branch lands first.)
 */
export const SCENE_DUB_SCHEMA_VERSION = 196;
/**
 * A scene's dub laid on the Cut (design turn 294, step 5; SPEC-036 R-54): a stem artifact that keeps
 * a dub's effects or room (`kept: "effects" | "room"`), which a build before it drops as unreadable
 * from its strict sidecar, so the world is raised with the first one filed. A dub's voices keep
 * `kept: "dialogue"`, which builds from 176 read. (198 follows 197, extension data.)
 */
export const DUB_STEMS_SCHEMA_VERSION = 198;
/**
 * An audio drama's cast notes and review decisions (SPEC-057 R-53, R-85): strict fields of
 * `audio-drama.json`, which a build before them refuses to parse, dropping the whole plan.
 */
export const DRAMA_CAST_SCHEMA_VERSION = 94;
/**
 * An audio drama's adaptation (SPEC-057 R-61, R-65): chapter verdicts in `audio-drama.json`, and a
 * kept reason on a scene's source pin — strict fields a build before them refuses.
 */
export const DRAMA_ADAPTATION_SCHEMA_VERSION = 95;
/** An audio drama episode's arrangement in Audio Studio (SPEC-057 R-67): `drama-mix/`, unknown before it. */
export const DRAMA_MIX_SCHEMA_VERSION = 96;
/** The narrator question's samples on the strict setup draft (230c, issue 1882): unreadable before it. */
export const NARRATOR_SAMPLES_SCHEMA_VERSION = 97;
/** What of an episode's mix was heard, with its notes (230o, issue 1882): a strict drama-mix field. */
export const DRAMA_HEARD_SCHEMA_VERSION = 98;
/** Optional look names are strict kit fields; older readers must refuse instead of dropping the kit. */
export const LOOK_NAMES_SCHEMA_VERSION = 72;
/**
 * Issue 3473: a kit's body reference is a strict kit field. A build before it reads the kit that
 * carries one as unreadable and opens the character with no main photo, no sheet and no looks, so
 * the world is raised with the first kit written carrying it. Clearing it leaves the world where
 * it is. (171 follows 170, a shot's performance note; 169 is PR 3462's. Renumber at merge if
 * another branch lands first.)
 */
export const BODY_REFERENCE_SCHEMA_VERSION = 171;
/**
 * Procedural effects and their protection/history are strict timeline fields (SPEC-053 R-21).
 * Fence their first transaction, including an adopted file or a record holding only an inverse,
 * so older readers refuse the world instead of discarding its editor state.
 */
export const EDITOR_EFFECTS_SCHEMA_VERSION = 74;
/** SPEC-053 R-26–38: immutable effect proposal families, scoped human decisions and receipts. */
export const EDITOR_EFFECT_PROPOSALS_SCHEMA_VERSION = 75;
/** SPEC-054: exact-pair transitions and their durable protected history. */
export const EDITOR_TRANSITIONS_SCHEMA_VERSION = 76;
export const EDITOR_APPEARANCE_SCHEMA_VERSION = 77;
/** A still's motion and a clip's edge fades are strict clip fields an older Cut would refuse to read. */
export const EDITOR_PICTURE_MOTION_SCHEMA_VERSION = 129;
/** SPEC-065 R-27: a text source is a clip source an older Cut cannot read, on a clip, in Undo or Redo, or in a request. */
export const EDITOR_TEXT_SCHEMA_VERSION = 130;
/** SPEC-066 R-37: an older build skips `take-restored`, folds the take as deleted and sweeps its restored files. */
export const BENCH_TAKE_RESTORED_SCHEMA_VERSION = 131;
/** SPEC-037 R-42: a clip's speed and direction are strict clip fields an older Cut would refuse to read, on a clip, in Undo or Redo, or in a request. */
export const EDITOR_CLIP_SPEED_SCHEMA_VERSION = 132;
/** SPEC-038 R-43: a sound clip's fades are a strict clip field an older Cut would refuse to read, on a clip, in Undo or Redo, or in a request. */
export const EDITOR_SOUND_FADE_SCHEMA_VERSION = 133;
/** SPEC-038 R-45..R-50: a cut's picture look is a strict timeline field an older Cut would refuse to read, on the record or in Undo or Redo. */
export const EDITOR_PICTURE_LOOK_SCHEMA_VERSION = 134;
/** Older builds can read a graded timeline but reject a saved generic request asking for that grade. */
export const EDITOR_PICTURE_LOOK_REQUEST_SCHEMA_VERSION = 180;
/**
 * SPEC-038 R-55: a track's level and hold under speech, and a fade's even-power shape, are strict
 * fields an older Cut would refuse to read, on the record, in Undo or Redo, or in a request.
 * (153 follows 152, the film review's speech; no open branch held it.)
 */
export const EDITOR_SOUND_LEVELS_SCHEMA_VERSION = 153;
/** SPEC-038 R-60: a sound clip's gate is a strict clip field an older Cut would refuse to read, on a clip, in Undo or Redo, or in a request. */
export const EDITOR_SOUND_GATE_SCHEMA_VERSION = 154;
/** SPEC-038 R-64: a request that lays a room carries a command an older build's request reader refuses. */
export const EDITOR_ROOM_SCHEMA_VERSION = 155;
/**
 * SPEC-038 R-75: a clip's reframe and mirror, and the film's letterbox, are strict fields an older
 * Cut would refuse to read, on the record, in Undo or Redo, or in a request. (156 is the clip
 * storyboard's; renumber at merge if another branch lands first.)
 */
export const EDITOR_FRAMING_SCHEMA_VERSION = 157;
/**
 * SPEC-038 R-91: a track's rides and a clip's tame are strict fields an older Cut would refuse to
 * read, and a room laid tamed, a tame asked for and a loudness set on a whole track are commands it
 * would refuse, on the record, in Undo or Redo, or in a request. (158 is the copy that fits a
 * size's, PR 3365; renumber at merge if another branch lands first.)
 */
export const EDITOR_SOUND_RIDES_SCHEMA_VERSION = 159;
/**
 * SPEC-038 R-106: a sound file's loop is a strict clip field an older Cut would refuse to read, and
 * Set loop a command it would refuse, on the record, in Undo or Redo, or in a request. (191 is the
 * Cut's music, from contracts; renumber at merge if another branch lands first.)
 */
export const EDITOR_CLIP_LOOP_SCHEMA_VERSION = 192;
/**
 * SPEC-038 R-110: a master's loudness target is a strict field of the mix an older Cut would refuse
 * to read, on the record, in Undo or Redo, or in a request's set-mix. (192 is a sound file's loop,
 * PR 3694; renumber at merge if another branch lands first.)
 */
export const EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION = 193;
/**
 * SPEC-043 R-27: a sound's anchor to its picture is a strict clip field an older Cut would refuse to
 * read, and Anchor sound a command it would refuse, on the record, in Undo or Redo. (193 is the
 * master's loudness target, PR 3695; renumber at merge if another branch lands first.)
 */
export const EDITOR_SOUND_ANCHOR_SCHEMA_VERSION = 194;
/** Earlier builds reject temporary sound on tracks, in history and in editor requests. */
export const EDITOR_TEMPORARY_TRACK_SCHEMA_VERSION = 202;
/** SPEC-069 R-12. Older editors reject this saved intent, including Undo and Redo. */
export const DIALOGUE_ACROSS_CUTS_SCHEMA_VERSION = 203;
const DIALOGUE_ACROSS_CUTS_KEY = /"overflow"\s*:\s*\{\s*"mode"\s*:\s*"across-cuts"/;
/** SPEC-069 R-12. Earlier readers reject a performance that starts before its shot. */
export const EDITOR_PRE_LAP_SCHEMA_VERSION = 204;
/** Older readers refuse strict measured/estimated and per-line subtitle provenance. */
export const SUBTITLE_TIMING_SCHEMA_VERSION = 177;
/**
 * Issue 3185: what a production's or a shot's clips are made from is a strict field on
 * production.json and on a shot's continuity. An older build would refuse the production or the
 * scene over it, so the world is raised with the first one written. (135 is PR 3133's.)
 */
export const CLIPS_FROM_SCHEMA_VERSION = 136;
const CLIPS_FROM_KEY = /"clipsFrom"\s*:/;
/**
 * Design turn 287: a production's look is a strict field of production.json. An older build would
 * refuse the production over it, so the world is raised with the first look written. (147 is PR
 * 3270's; renumber at merge if they land in another order.) `look` is no other key of
 * production.json, so the key is the fence.
 */
export const PRODUCTION_LOOK_SCHEMA_VERSION = 148;
const PRODUCTION_LOOK_KEY = /"look"\s*:/;
/** Issue 3186: a shot's `audio.lipSync` opt-out is a strict sound field an older scene reader refuses. */
export const LIP_SYNC_SCHEMA_VERSION = 137;
const LIP_SYNC_KEY = /"lipSync"\s*:/;
/**
 * Issue 3178: what a person wears in one shot is a strict shot field. A build that predates it
 * refuses the whole scene over it, so the world is raised with the first scene written carrying
 * it. A scene already holding looks below the boundary still opens: the fence is on the write,
 * and the next write of that scene raises the world. (135 to 137 are PRs 3133, 3191 and 3193's;
 * renumber at merge if they land in another order.)
 */
export const SHOT_LOOKS_SCHEMA_VERSION = 138;
const SHOT_LOOKS_KEY = /"looks"\s*:/;
/**
 * Issue 3154 (codex on PR 3265): the size a board sheet came back at is a strict field of a
 * panel take (`panel.returnedSize`), and why a board could not be split is a strict field of a
 * frame-run step (`landingRefusal`). A build that predates them opens the world all the same,
 * drops each such take on scan and reads each such run as absent, so work already paid for goes
 * unseen where the world should have been refused. Neither record is a commit's file: the code
 * that lands a board writes both in place, so it raises the world itself, before the first of
 * either and for nothing else it writes. A board that lands at its frozen canvas leaves the
 * world where it is. (146 follows 145, a scene's place in the song; no branch held it.)
 */
export const BOARD_LANDING_SCHEMA_VERSION = 146;
/** SPEC-047 R-191: older readers cannot discard the chapter's authoritative arrangement. */
export const AUDIO_STUDIO_SCHEMA_VERSION = 83;

/** Fence strict sidecar fields atomically with the bytes that introduce them. */
function sidecarBoundary(files: ReadonlyArray<{ path: string; newContent?: string | null }>): number {
  let boundary = 0;
  for (const file of files) {
    if (!file.newContent || !file.path.endsWith(".json")) continue;
    try {
      if (/^productions\/[^/]+\/routing\.json$/.test(file.path) && JSON.parse(file.newContent)?.schemaVersion === 2) boundary = Math.max(boundary, 113);
      if (/^productions\/[^/]+\/editor-requests\.json$/.test(file.path) && JSON.parse(file.newContent)?.schemaVersion === 2)
        boundary = Math.max(boundary, EDITOR_EFFECT_PROPOSALS_SCHEMA_VERSION);
      if (/^references\/[^/]+\/kit\.json$/.test(file.path)) {
        const kit = JSON.parse(file.newContent) as { looks?: Array<{ name?: unknown }>; bodyReference?: unknown };
        if (kit.looks?.some((look) => look.name !== undefined)) boundary = Math.max(boundary, LOOK_NAMES_SCHEMA_VERSION);
        if (kit.bodyReference !== undefined) boundary = Math.max(boundary, BODY_REFERENCE_SCHEMA_VERSION);
      }
      // A place's plan (design turn 285): a file a build before it never looks for, so the set and
      // positions a person made there would simply not be in the world it opened.
      if (/^references\/[^/]+\/plan\.json$/.test(file.path)) boundary = Math.max(boundary, PLACE_PLAN_SCHEMA_VERSION);
      const record = JSON.parse(file.newContent) as { mediaInfo?: Record<string, unknown>; retiredAt?: unknown; generation?: { source?: unknown; workflow?: unknown; directionHash?: unknown; remakeOf?: unknown; recording?: unknown; grouped?: unknown; loudness?: unknown; episode?: unknown; kept?: unknown } } | null;
      if (file.path.startsWith("artifacts/") && (record?.generation?.source === "founding" || record?.generation?.workflow === "location-view-candidate")) boundary = Math.max(boundary, FOUNDING_IMAGES_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.retiredAt !== undefined) boundary = Math.max(boundary, ARTIFACT_RETIREMENT_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook") boundary = Math.max(boundary, AUDIOBOOK_TAKE_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook" && record.generation.directionHash !== undefined) boundary = Math.max(boundary, AUDIOBOOK_DIRECTION_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook" && record.generation.remakeOf !== undefined) boundary = Math.max(boundary, AUDIOBOOK_REMAKE_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook" && record.generation.recording !== undefined) boundary = Math.max(boundary, RECORDED_TAKE_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook" && (record.generation.grouped !== undefined || record.generation.loudness !== undefined)) boundary = Math.max(boundary, AUDIOBOOK_GROUPED_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "audiobook" && record.generation.episode !== undefined) boundary = Math.max(boundary, DRAMA_TAKE_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "sound") boundary = Math.max(boundary, SOUND_ARTIFACT_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "stem") boundary = Math.max(boundary, DIALOGUE_STEM_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "dub") boundary = Math.max(boundary, SCENE_DUB_SCHEMA_VERSION);
      if (file.path.startsWith("artifacts/") && record?.generation?.source === "stem" && record.generation.kept !== undefined && record.generation.kept !== "dialogue") boundary = Math.max(boundary, DUB_STEMS_SCHEMA_VERSION);
      const info = record?.mediaInfo;
      if (info == null) continue;
      if ("hasVideo" in info) boundary = Math.max(boundary, MEDIA_HAS_VIDEO_SCHEMA_VERSION);
      else if (["width", "height", "frameRate"].some((field) => field in info)) boundary = Math.max(boundary, 11);
    } catch {
      /* not JSON, so not a sidecar */
    }
  }
  return boundary;
}

/**
 * Would writing this actually change what the world says?
 *
 * The gate used to ask this by comparing bytes, and bytes answer a different question. Three
 * things move without anything changing: the committer stamps `version` and `updated`, and a
 * document that has been rebuilt rather than edited comes back in canonical key order with YAML
 * arrays in block style where the file on disk had them inline. Any one of them is enough to make
 * an identical sheet look like an edit — so an accept that changed nothing passed the no-op check,
 * committed, cut v2, wrote a history snapshot and logged a commit, over a file whose body was
 * byte-identical to v1 (driven 2026-08-23, `king-s-daughter` / `adaeze-working-name`).
 *
 * Asked of the parsed document instead, which is the form the question is actually about. Parsing
 * failures fall back to the byte comparison: a file this cannot read is one whose meaning it
 * cannot judge, and calling it unchanged on those grounds would drop a real edit — much the worse
 * of the two mistakes.
 */
export function changesAnything(path: string, live: string, proposed: string): boolean {
  if (live === proposed) return false;
  const track = classify(path).track;
  try {
    if (track === "sheet" || track === "chapter" || track === "bible" || track === "canon") {
      const before = MarkdownFile.parse(live);
      const after = MarkdownFile.parse(proposed);
      if (before.body.trim() !== after.body.trim()) return true;
      const keys = new Set([...Object.keys(before.data), ...Object.keys(after.data)]);
      for (const key of STAMPED_BY_COMMITTER) keys.delete(key);
      // Canon's lifecycle stamps are the committer's too, and it decides which of them moves
      // from the transition rather than from the file it was handed.
      if (track === "canon") for (const key of ["introducedAt", "settledAt", "amendedAt"]) keys.delete(key);
      return [...keys].some((k) => JSON.stringify(before.data[k]) !== JSON.stringify(after.data[k]));
    }
    /*
     * A scene is compared as the graph scene each side means (SPEC-029).
     *
     * Persisted proposals from before direct whole-scene authorship retired can still reach this
     * comparison in the legacy shape. The honest comparison is not between file spellings but
     * between what each record means once it is a graph: the live scene as it stands or as it
     * would deterministically migrate, and the proposal as itself if it carries a flow, or as the
     * compatibility acceptance path would land it if it does not.
     *
     * A persisted legacy proposal over an existing graph must compare equal when it says what the
     * world already says, or it can never be settled. A graph proposal must be compared with its
     * flow, or a beat, edge or node identity vanishes into the projection and the proposal is
     * retired as a no-op — reviewed, approved, and silently thrown away.
     */
    if (track === "scene") {
      const liveRecord = SceneRecordSchema.parse(JSON.parse(live));
      const proposedRecord = SceneRecordSchema.parse(JSON.parse(proposed));
      const before = isGraphScene(liveRecord) ? liveRecord : migrateLegacyScene(liveRecord);
      const after = isGraphScene(proposedRecord)
        ? proposedRecord
        : upgradeLegacySceneCandidate(liveRecord, proposedRecord);
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      keys.delete("version");
      /*
       * The flow is compared as a TOPOLOGY, not as two arrays (R-18).
       *
       * Node and edge storage order carries no meaning — permuting it changes nothing any
       * consumer answers — so comparing the raw arrays reports a change where there is none:
       * a needless version for a reordering proposal, and worse, a staleness refusal when the
       * live file was reordered after staging and says exactly what the proposal says.
       */
      const fieldsBefore: Record<string, unknown> = { ...asFields(before), flow: canonicalSceneFlow(before.flow) };
      const fieldsAfter: Record<string, unknown> = { ...asFields(after), flow: canonicalSceneFlow(after.flow) };
      return [...keys].some((k) => JSON.stringify(fieldsBefore[k]) !== JSON.stringify(fieldsAfter[k]));
    }
    if (
      track === "story" ||
      track === "prose-style" ||
      track === "routing" ||
      track === "season" ||
      track === "narrative" ||
      track === "adaptation" ||
      track === "episode" ||
      track === "episode-script" ||
      track === "comic-script" ||
      track === "series" ||
      track === "guide"
    ) {
      const before = JsonFile.parse(live).value;
      const after = JsonFile.parse(proposed).value;
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      keys.delete("version");
      return [...keys].some((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    }
    if (track === "art-direction") {
      // The record the committer rebuilds field by field: the version, the acceptance stamp and
      // the history are its own, and what a proposal actually proposes is the other four.
      const before = ArtDirectionRecordSchema.parse(JSON.parse(live));
      const after = ArtDirectionRecordSchema.parse(JSON.parse(proposed));
      return (
        before.description !== after.description ||
        before.masterLook !== after.masterLook ||
        JSON.stringify(before.keyArtIntent) !== JSON.stringify(after.keyArtIntent) ||
        JSON.stringify(before.audio) !== JSON.stringify(after.audio) ||
        JSON.stringify(before.failureModes) !== JSON.stringify(after.failureModes)
      );
    }
  } catch {
    /* unreadable either side — fall through to the bytes, which already differ */
  }
  return true;
}

const asFields = (record: SceneRecord): Record<string, unknown> =>
  record as unknown as Record<string, unknown>;

/** The revision stamp a canon entry's content carries — what addresses its history snapshot. */
function canonStamp(data: Record<string, unknown>): number {
  const nums = [data["introducedAt"], data["settledAt"], data["amendedAt"]].filter(
    (v): v is number => typeof v === "number",
  );
  return nums.length ? Math.max(...nums) : 0;
}

// ---------------------------------------------------------------------------

export class Committer {
  constructor(
    private readonly worldDir: string,
    private readonly clock: () => string = () => new Date().toISOString(),
    private readonly assertOwned: () => Promise<void> = async () => {},
  ) {}

  private abs(portable: string): string {
    return join(this.worldDir, fromPortable(portable));
  }

  private async readLive(portable: string, encoding?: "base64"): Promise<string | null> {
    try {
      return await readFile(toExtendedLength(this.abs(portable)), encoding ?? "utf8");
    } catch {
      return null;
    }
  }

  /** Run a full journalled commit. Callers serialise; WorldStore supplies the ownership check.
   * Rechecking narrows stale-owner races but is not atomic with filesystem writes (ADR-002). */
  async commit(input: CommitInput, hooks: CommitHooks = {}): Promise<CommitResult> {
    await this.assertOwned();
    const at = this.clock();
    const commitId = newId("cm");

    for (const f of input.files) {
      if (f.path === "world.json" || f.path.startsWith(".")) {
        throw new CommitPlanError(`callers never write ${f.path}; the committer owns it`);
      }
      if (f.action !== "delete" && typeof f.content !== "string") {
        throw new CommitPlanError(`${f.path}: ${f.action} requires content`);
      }
      if (f.encoding !== undefined && classify(f.path).track !== "unversioned") {
        throw new CommitPlanError(`${f.path}: binary content cannot bypass versioned records`);
      }
      if (f.committedBase !== undefined && f.action === "create") {
        throw new CommitPlanError(`${f.path}: a committed base is only valid for an outside edit`);
      }
    }

    // ---- verify bases under the lock (R-27) --------------------------------
    const worldRaw = await this.readLive("world.json");
    if (worldRaw === null) throw new CommitPlanError("world.json missing — not a world");
    const worldDoc = JsonFile.parse(worldRaw);
    const worldBefore = { ...worldDoc.value };
    const stale: CommitStaleError["stale"] = [];
    const liveByPath = new Map<string, string | null>();
    for (const f of input.files) {
      const live = await this.readLive(f.path, f.encoding);
      liveByPath.set(f.path, live);
      const found = live === null ? null : fileHash(live, f.encoding);
      if (f.action === "create") {
        if (live !== null) stale.push({ path: f.path, expected: null, found });
      } else if (found !== f.baseHash) {
        stale.push({ path: f.path, expected: f.baseHash, found });
      }
    }
    if (stale.length > 0) throw new CommitStaleError(stale);

    // ---- plan: versions, stamps, history, change lines ---------------------
    const revisionFrom = worldDoc.value["canonRevision"] as number;
    const touchesCanon = input.files.some((f) => classify(f.path).track === "canon");
    const revisionTo = touchesCanon ? revisionFrom + 1 : revisionFrom; // once, regardless of count (R-16)

    const files: JournalFile[] = [];
    const changes: object[] = [];
    const versions: Record<string, number> = {};
    const hashes: Record<string, string> = {};

    for (const f of input.files) {
      const kind = classify(f.path);
      const live = liveByPath.get(f.path) ?? null;
      const base = f.committedBase === undefined ? live : f.committedBase;
      const logicalCreate = f.action === "create" || (f.action === "replace" && f.committedBase === null);
      let newContent: string | null = f.action === "delete" ? null : f.content!;
      let historyPrev: string | null = null;
      let historyNew: string | null = null;
      let fromVersion: number | null = null;
      let toVersion: number | undefined;
      let fieldsChanged: string[] | undefined;

      if (kind.track === "sheet" || kind.track === "chapter" || kind.track === "bible") {
        // The bible rides the sheet track: Markdown, a monotonic version in frontmatter, a full
        // snapshot per version. It is ungated (§3.1, direct authored), so the version and the
        // snapshot are the *only* things standing between an agent edit and lost work — which is
        // why it never passes `preserveVersion`, unlike chapter prose. Every save is restorable.
        const dirPath =
          kind.track === "sheet"
            ? `.history/${kind.collection}/${kind.id}`
            : kind.track === "bible"
              ? ".history/bible"
              : `.history/productions/${kind.production}/chapters/${kind.file}`;
        const baseDoc = base !== null ? MarkdownFile.parse(base) : null;
        fromVersion = baseDoc ? ((baseDoc.data["version"] as number) ?? 1) : null;
        if (f.action !== "delete") {
          const doc = MarkdownFile.parse(newContent!);
          toVersion =
            logicalCreate ? 1 : f.preserveVersion === true ? (fromVersion ?? 1) : (fromVersion ?? 0) + 1; // R-17; SPEC-012 R-5
          doc.setData({ version: toVersion, updated: at.slice(0, 10) });
          newContent = doc.serialize();
          historyNew = `${dirPath}/v${toVersion}.md`;
          fieldsChanged = baseDoc ? diffMarkdown(baseDoc, doc) : undefined;
          versions[f.path] = toVersion;
        }
        if (baseDoc) historyPrev = `${dirPath}/v${fromVersion}.md`;
      } else if (kind.track === "canon") {
        const dirPath = `.history/canon/${kind.id}`;
        const baseDoc = base !== null ? MarkdownFile.parse(base) : null;
        fromVersion = baseDoc ? canonStamp(baseDoc.data) : null;
        if (f.action !== "delete") {
          const doc = MarkdownFile.parse(newContent!);
          // Stamp the lifecycle field the transition implies (R-16).
          if (logicalCreate) {
            doc.setData({ introducedAt: revisionTo });
          } else if (doc.data["status"] === "settled" && baseDoc?.data["status"] !== "settled") {
            doc.setData({ settledAt: revisionTo });
          } else {
            doc.setData({ amendedAt: revisionTo });
          }
          newContent = doc.serialize();
          toVersion = revisionTo;
          historyNew = `${dirPath}/v${revisionTo}.md`;
          fieldsChanged = baseDoc ? diffMarkdown(baseDoc, doc) : undefined;
        }
        if (baseDoc) historyPrev = `${dirPath}/v${canonStamp(baseDoc.data)}.md`;
      } else if (
        kind.track === "scene" ||
        kind.track === "story" ||
        kind.track === "prose-style" ||
        kind.track === "routing" ||
        kind.track === "season" ||
        kind.track === "narrative" ||
        kind.track === "adaptation" ||
        kind.track === "episode" ||
        kind.track === "episode-script" ||
        kind.track === "comic-script" ||
        kind.track === "series" ||
        kind.track === "guide"
      ) {
        // Season, episode, and series ride the same JSON version/history machinery the story
        // track proved (SPEC-023 R-17): the committer stamps `version`, snapshots whole files.
        const dirPath =
          kind.track === "guide"
            ? ".history/guide"
            : kind.track === "series"
            ? `.history/series/${kind.id}`
            : `.history/productions/${kind.production}/${
                kind.track === "scene"
                  ? `scenes/${kind.file}`
                  : kind.track === "episode"
                    ? `episodes/${kind.file}`
                    : kind.track === "episode-script"
                      ? `scripts/${kind.file}`
                      : kind.track === "comic-script"
                        ? `comic/${kind.file}`
                        : kind.track
              }`;
        const baseDoc = base !== null ? JsonFile.parse(base) : null;
        fromVersion = baseDoc ? ((baseDoc.value["version"] as number) ?? 1) : null;
        if (f.action !== "delete") {
          const doc = JsonFile.parse(newContent!);
          toVersion =
            logicalCreate ? 1 : f.preserveVersion === true ? (fromVersion ?? 1) : (fromVersion ?? 0) + 1;
          doc.set({ version: toVersion });
          newContent = doc.serialize();
          historyNew = `${dirPath}/v${toVersion}.json`;
          versions[f.path] = toVersion;
        }
        if (baseDoc) historyPrev = `${dirPath}/v${fromVersion}.json`;
      } else if (kind.track === "art-direction") {
        const baseRecord = base !== null ? ArtDirectionRecordSchema.parse(JSON.parse(base)) : null;
        // Even without a physical record the world has a derived v1 look. The first authored
        // record therefore replaces that logical baseline as v2 rather than being born at v1.
        fromVersion = baseRecord?.version ?? 1;
        historyPrev = baseRecord ? `.history/art-direction/v${fromVersion}.json` : null;
        if (f.action !== "delete") {
          const proposed = ArtDirectionRecordSchema.parse(JSON.parse(newContent!));
          const worldMeta = WorldMetaSchema.parse(worldDoc.value);
          const effectiveFrom = baseRecord?.version ?? 1;
          const completingFounding = f.preserveVersion === true;
          if (completingFounding && (base === null || !completesFoundingLook(base, newContent!))) {
            throw new CommitPlanError("Only the founding preview may complete art direction without a new version");
          }
          toVersion = completingFounding ? effectiveFrom : effectiveFrom + 1;
          // Rebuilt field by field, which is why the standing constraints have to be named here
          // too (#244). This is the authoritative author of the record — the version and the
          // history are decided here, not by whatever the proposal staged.
          const previous = baseRecord
            ? {
                version: baseRecord.version,
                description: baseRecord.description,
                ...(baseRecord.masterLook ? { masterLook: baseRecord.masterLook } : {}),
                ...(baseRecord.keyArtIntent !== undefined ? { keyArtIntent: baseRecord.keyArtIntent } : {}),
                acceptedAt: baseRecord.acceptedAt,
                audio: baseRecord.audio,
                failureModes: baseRecord.failureModes,
              }
            : {
                version: 1,
                description: deriveArtDirectionDescription(worldMeta),
                acceptedAt: worldMeta.created,
              };
          const next = ArtDirectionRecordSchema.parse({
            version: toVersion,
            description: proposed.description,
            ...(proposed.masterLook ? { masterLook: proposed.masterLook } : {}),
            ...(proposed.keyArtIntent !== undefined ? { keyArtIntent: proposed.keyArtIntent } : {}),
            acceptedAt: completingFounding ? baseRecord!.acceptedAt : at,
            audio: proposed.audio,
            failureModes: proposed.failureModes,
            history: completingFounding ? baseRecord!.history : [...(baseRecord?.history ?? []), previous],
          });
          newContent = `${JSON.stringify(next, null, 2)}\n`;
          historyNew = `.history/art-direction/v${toVersion}.json`;
          fieldsChanged = [
            ...(baseRecord?.description !== next.description ? ["description"] : []),
            ...(baseRecord?.masterLook !== next.masterLook ? ["master-look"] : []),
            ...(JSON.stringify(baseRecord?.keyArtIntent) !== JSON.stringify(next.keyArtIntent) ? ["key-art-intent"] : []),
            ...(JSON.stringify(baseRecord?.audio) !== JSON.stringify(next.audio) ? ["audio-policy"] : []),
            ...(JSON.stringify(baseRecord?.failureModes ?? []) !== JSON.stringify(next.failureModes)
              ? ["failure-modes"]
              : []),
          ];
          versions[f.path] = toVersion;
        }
      }
      // production-meta and unversioned: change-logged only, no history, no stamps (§2.4.1).
      // production.json is unversioned, so the change line IS its entire history — it has to
      // say which fields moved (issue 389), or an edited aspect leaves an audit line that
      // records only that something happened. `updated` is excluded: every edit moves it, and
      // a field that always changes says nothing.
      if (kind.track === "production-meta" && f.action === "replace" && base !== null && newContent !== null) {
        try {
          const before = JSON.parse(base) as Record<string, unknown>;
          const after = JSON.parse(newContent) as Record<string, unknown>;
          const moved = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
            (key) => key !== "updated" && JSON.stringify(before[key]) !== JSON.stringify(after[key]),
          );
          if (moved.length > 0) fieldsChanged = moved;
        } catch {
          /* an unparseable side leaves the line fieldless, as before */
        }
      }

      changes.push({
        ts: at,
        commitId,
        entity: f.path.replace(/\.(md|json)$/, ""),
        path: f.path,
        contentHashBefore:
          f.committedBaseHash !== undefined ? f.committedBaseHash : base === null ? null : fileHash(base, f.encoding),
        contentHashAfter: newContent === null ? null : fileHash(newContent, f.encoding),
        // Same-version autosaves can replace the live words after a keep. The review compares
        // the words actually committed here with the candidate its checker read.
        ...(kind.track === "chapter" && input.proposalId && input.source === "Arke rewrite" && newContent !== null
          ? { chapterBodyHash: sha256(MarkdownFile.parse(newContent).body) } : {}),
        ...(f.action === "delete" ? { deleted: true } : {}),
        fromVersion,
        ...(toVersion !== undefined ? { toVersion } : {}),
        ...(fieldsChanged && fieldsChanged.length ? { fieldsChanged } : {}),
        source: input.source,
        canonRevisionAfter: revisionTo,
        ...(input.proposalId ? { proposalId: input.proposalId } : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
      });

      if (newContent !== null) hashes[f.path] = fileHash(newContent, f.encoding);
      files.push({
        path: f.path,
        ...(f.encoding ? { encoding: f.encoding } : {}),
        action: f.action,
        baseHash: f.baseHash,
        newHash: newContent !== null ? fileHash(newContent, f.encoding) : null,
        historyPrev,
        historyNew,
        ...(base !== null ? { prevContent: base } : {}),
        ...(newContent !== null ? { newContent } : {}),
      });
    }

    // ---- world.json: revision, allocation, schema version, updated ---------
    const allocatedCanonIds: string[] = [];
    const worldUpdates: Record<string, unknown> = { updated: at };
    if (touchesCanon) worldUpdates["canonRevision"] = revisionTo;
    /*
     * A commit that lands a graph-backed scene fences the world (SPEC-029 R-9), whoever asked
     * for it and whether or not they thought about it.
     *
     * Derived from the bytes rather than taken from the caller, because the boundary is not an
     * intention — it is a fact about what is now on disk. A build that knows only `shots[]`
     * reads a `flow` scene as a parse failure and opens the world one scene short of itself, so
     * every route by which such a file can appear has to fence it: semantic scene operations, a
     * compatibility proposal upgrade, a restore, and the two that would never have thought to —
     * adopting a hand-written graph scene through closed-world reconciliation, and landing a board on a
     * scene that is already one. One rule at the funnel every write passes through beats five
     * callers each remembering.
     */
    const landsGraphScene = files.some(
      (f) => classify(f.path).track === "scene" && f.newContent != null && carriesSceneFlow(f.newContent),
    );
    const landsStageBlocking = files.some(
      (f) => classify(f.path).track === "scene" && f.newContent != null && carriesStageBlocking(f.newContent),
    );
    const landsStagePerformance = files.some(
      (f) => classify(f.path).track === "scene" && f.newContent != null && carriesStagePerformance(f.newContent),
    );
    const landsStageEasing = files.some(
      (f) => classify(f.path).track === "scene" && f.newContent != null && carriesStageEasing(f.newContent),
    );
    const landsStageRig = files.some(
      (f) => classify(f.path).track === "scene" && f.newContent != null && carriesStageRig(f.newContent),
    );
    // The style a book is written in (turn 128) is its own boundary, decided here at the funnel
    // rather than by each caller: an accept, a direct write and an external edit adopted into the
    // world all land the same bytes, and a build older than the style must refuse all three.
    const landsProseStyle = files.some((f) => classify(f.path).track === "prose-style" && f.newContent != null);
    const raiseSchemaVersion = Math.max(
      input.raiseSchemaVersion ?? 0,
      files.some(file => file.path === EXTENSION_DATA_FILE && file.newContent != null) ? EXTENSION_DATA_SCHEMA_VERSION : 0,
      files.some((f) => classify(f.path).track === "episode-script" && f.newContent != null) ? EPISODE_SCRIPT_SCHEMA_VERSION : 0,
      files.some((f) => GRAPHIC_NOVEL_FILE.test(f.path) && f.newContent != null) ? GRAPHIC_NOVEL_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/(comic\.json$|comic\/)/.test(f.path) && f.newContent != null && COMIC_ADAPTATION_KEYS.test(f.newContent)) ? COMIC_ADAPTATION_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/comic-pages\//.test(f.path) && f.newContent != null && COMIC_PAGE_REVIEW_KEYS.test(f.newContent)) ? COMIC_PAGE_REVIEW_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/(comic\.json$|comic-pages\/)/.test(f.path) && f.newContent != null && COMIC_PANELS_KEYS.test(f.newContent)) ? COMIC_PANELS_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/comic\//.test(f.path) && f.newContent != null && COMIC_PLAN_KEYS.test(f.newContent)) ? COMIC_PLAN_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/comic\//.test(f.path) && f.newContent != null && /"mysteries"\s*:\s*\[\s*"/.test(f.newContent)) ? COMIC_USUAL_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/drama-takes\//.test(f.path) && f.newContent != null) ? DRAMA_TAKE_SCHEMA_VERSION : 0,
      files.some((f) => {
        if (!f.newContent) return false;
        // A take's instruction digest is the same boundary (codex on PR 1873): strict on the takes file.
        if (/^productions\/[^/]+\/drama-takes\//.test(f.path)) return f.newContent.includes('"instructionsHash"');
        if (!/^productions\/[^/]+\/audio-drama\.json$/.test(f.path)) return false;
        const record = JsonFile.parse(f.newContent).value;
        return "cast" in record || "review" in record;
      }) ? DRAMA_CAST_SCHEMA_VERSION : 0,
      files.some((f) => !!f.newContent && ((/^productions\/[^/]+\/audio-drama\.json$/.test(f.path) && "verdicts" in JsonFile.parse(f.newContent).value) ||
        (classify(f.path).track === "episode-script" && f.newContent.includes('"keptReason"')))) ? DRAMA_ADAPTATION_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/drama-mix\//.test(f.path) && f.newContent != null) ? DRAMA_MIX_SCHEMA_VERSION : 0,
      files.some((f) => /^productions\/[^/]+\/drama-mix\//.test(f.path) && !!f.newContent && "heard" in JsonFile.parse(f.newContent).value) ? DRAMA_HEARD_SCHEMA_VERSION : 0,
      landsGraphScene ? GRAPH_SCENE_SCHEMA_VERSION : 0,
      landsStageBlocking ? STAGE_BLOCKING_SCHEMA_VERSION : 0,
      landsStagePerformance ? STAGE_PERFORMANCE_SCHEMA_VERSION : 0,
      landsStageEasing ? STAGE_EASING_SCHEMA_VERSION : 0,
      landsStageRig ? STAGE_RIG_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/timeline\.json$/.test(f.path) && f.newContent != null && carriesEditorEffects(f.newContent)) ? EDITOR_EFFECTS_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/timeline\.json$/.test(f.path) && f.newContent != null && carriesEditorTransitions(f.newContent)) ? EDITOR_TRANSITIONS_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesEditorAppearance(f.newContent)) ? EDITOR_APPEARANCE_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesPictureMotion(f.newContent)) ? EDITOR_PICTURE_MOTION_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesEditorText(f.newContent)) ? EDITOR_TEXT_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesClipSpeed(f.newContent)) ? EDITOR_CLIP_SPEED_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesSoundFade(f.newContent)) ? EDITOR_SOUND_FADE_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/timeline\.json$/.test(f.path) && f.newContent != null && carriesPictureLook(f.newContent)) ? EDITOR_PICTURE_LOOK_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/editor-requests\.json$/.test(f.path) && f.newContent != null && carriesPictureLook(f.newContent)) ? EDITOR_PICTURE_LOOK_REQUEST_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesSoundLevels(f.newContent)) ? EDITOR_SOUND_LEVELS_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesSoundGate(f.newContent)) ? EDITOR_SOUND_GATE_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/editor-requests\.json$/.test(f.path) && f.newContent != null && carriesLaidRoom(f.newContent)) ? EDITOR_ROOM_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesPictureFraming(f.newContent)) ? EDITOR_FRAMING_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesSoundRides(f.newContent)) ? EDITOR_SOUND_RIDES_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesClipLoop(f.newContent)) ? EDITOR_CLIP_LOOP_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesMasterLoudness(f.newContent)) ? EDITOR_MASTER_LOUDNESS_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesSoundAnchor(f.newContent)) ? EDITOR_SOUND_ANCHOR_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesTemporaryTrack(f.newContent)) ? EDITOR_TEMPORARY_TRACK_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests|cut)\.json$/.test(f.path) && f.newContent != null && DIALOGUE_ACROSS_CUTS_KEY.test(f.newContent)) ? DIALOGUE_ACROSS_CUTS_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesPreLap(f.newContent)) ? EDITOR_PRE_LAP_SCHEMA_VERSION : 0,
      files.some(f => /^productions\/[^/]+\/(timeline|editor-requests)\.json$/.test(f.path) && f.newContent != null && carriesTranscriptionTiming(f.newContent)) ? SUBTITLE_TIMING_SCHEMA_VERSION : 0,
      files.some(f => (classify(f.path).track === "production-meta" || classify(f.path).track === "scene") && f.newContent != null && CLIPS_FROM_KEY.test(f.newContent)) ? CLIPS_FROM_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "production-meta" && f.newContent != null && PRODUCTION_LOOK_KEY.test(f.newContent)) ? PRODUCTION_LOOK_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && LIP_SYNC_KEY.test(f.newContent)) ? LIP_SYNC_SCHEMA_VERSION : 0,
      // `looks` is a shot field and nothing else in a scene record, so the key is the fence; an
      // empty list is still a key an older reader refuses.
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && SHOT_LOOKS_KEY.test(f.newContent)) ? SHOT_LOOKS_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageConstruction(f.newContent)) ? 11 : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageReferenceFrames(f.newContent)) ? 20 : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageSpeed(f.newContent)) ? 21 : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStagePerformanceEase(f.newContent)) ? 22 : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageEvaluatorVersion(f.newContent)) ? 26 : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStagePlate(f.newContent)) ? STAGE_PLATE_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageKit(f.newContent)) ? STAGE_KIT_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageLook(f.newContent)) ? STAGE_LOOK_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageWords(f.newContent)) ? STAGE_WORDS_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStagePose(f.newContent)) ? STAGE_POSE_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStageAnimatic(f.newContent)) ? STAGE_ANIMATIC_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesSongWindow(f.newContent)) ? SCENE_SONG_WINDOW_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesBoardTarget(f.newContent)) ? BOARD_TARGET_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesShotView(f.newContent)) ? SHOT_VIEW_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesShotPerformance(f.newContent)) ? SHOT_PERFORMANCE_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesShotWhereabouts(f.newContent)) ? SHOT_WHEREABOUTS_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesSceneScore(f.newContent)) ? SCENE_SCORE_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesScoreSpots(f.newContent)) ? SCENE_SCORE_SPOTS_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesScoreWordLink(f.newContent)) ? SCORE_WORD_LINK_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesStagePosition(f.newContent)) ? PLACE_PLAN_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "scene" && f.newContent != null && carriesBeat(f.newContent)) ? VISUAL_NOVEL_SCHEMA_VERSION : 0,
      // The kind as much as the beat: a visual novel created or converted, before any beat is set.
      files.some(f => classify(f.path).track === "production-meta" && f.newContent != null && carriesVisualNovel(f.newContent)) ? VISUAL_NOVEL_SCHEMA_VERSION : 0,
      // A music production, however it is written (SPEC-060 R-1): the dialog, World Chat's
      // prepared create, a metadata edit, or its record. An older build refuses the world by name
      // rather than reading a production whose medium it does not know.
      files.some(f => f.newContent != null && ((classify(f.path).track === "production-meta" && carriesMusic(f.newContent)) || /^productions\/[^/]+\/music\.json$/.test(f.path))) ? MUSIC_SCHEMA_VERSION : 0,
      // A theme or a song in the Guide (SPEC-059 R-35, R-36), at the one boundary every write of
      // the record passes, so no path to it can keep one in a world an older build would open.
      files.some(f => classify(f.path).track === "guide" && f.newContent != null && carriesGuideMusic(f.newContent)) ? GUIDE_THEMES_SCHEMA_VERSION : 0,
      // A description or the story's end in the Guide (SPEC-059 R-39 – R-41), at the same boundary.
      files.some(f => classify(f.path).track === "guide" && f.newContent != null && carriesGuideDescriptions(f.newContent)) ? GUIDE_DESCRIPTIONS_SCHEMA_VERSION : 0,
      // The album's own session, however it is first written (SPEC-060 R-9).
      files.some(f => f.newContent != null && /^productions\/[^/]+\/music\.json$/.test(f.path) && "session" in JsonFile.parse(f.newContent).value) ? MUSIC_COMPOSER_SCHEMA_VERSION : 0,
      files.some((f) => classify(f.path).track === "sheet" && f.newContent != null && "shortName" in MarkdownFile.parse(f.newContent).data) ? SHEET_SHORT_NAME_SCHEMA_VERSION : 0,
      files.some((f) => classify(f.path).track === "sheet" && f.newContent != null && "aliases" in MarkdownFile.parse(f.newContent).data) ? CHARACTER_ALIASES_SCHEMA_VERSION : 0,
      files.some((f) => classify(f.path).track === "sheet" && f.newContent != null && "narration" in MarkdownFile.parse(f.newContent).data) ? SHEET_NARRATION_SCHEMA_VERSION : 0,
      // Probe metadata is also written by ordinary artifact filing/backfill.
      sidecarBoundary(files),
      landsProseStyle ? PROSE_STYLE_SCHEMA_VERSION : 0,
      files.some(f => classify(f.path).track === "narrative" && f.newContent != null) ? 19 : 0,
      files.some(f => {
        if (f.newContent == null) return false;
        const track = classify(f.path).track;
        return track === "adaptation" || ((track === "scene" || track === "episode") && f.newContent.includes('"source"')
          && Array.isArray(JsonFile.parse(f.newContent).value["source"]));
      }) ? SCREEN_ADAPTATION_RECORD_SCHEMA_VERSION : 0,
      files.some(f => f.newContent != null && classify(f.path).track === "adaptation" &&
        hasScreenInventQuote(ScreenAdaptationRecordSchema.parse(JsonFile.parse(f.newContent).value).plan)) ? SCREEN_INVENT_QUOTE_SCHEMA_VERSION : 0,
      // Any presence of this strict field needs the retirement-aware scanner, including
      // retired: false adopted from a portable chapter (issue 888).
      files.some((f) => classify(f.path).track === "chapter" && f.newContent != null &&
        "retired" in MarkdownFile.parse(f.newContent).data) ? 15 : 0,
      // Older scanners drop an overview with these new strict fields (issue 889).
      files.some((f) => {
        if (classify(f.path).track !== "story" || !f.newContent) return false;
        const record = JsonFile.parse(f.newContent).value;
        return "question" in record || "ending" in record;
      }) ? 16 : 0,
    );
    if (raiseSchemaVersion > 0) {
      const current = (worldDoc.value["schemaVersion"] as number) ?? 1;
      if (raiseSchemaVersion > current) {
        worldUpdates["schemaVersion"] = raiseSchemaVersion;
        // The audit trail names the boundary crossing: older builds refuse this world from
        // here on, and the log is where "since when?" gets answered.
        changes.push({
          ts: at,
          commitId,
          entity: "world",
          fieldsChanged: ["schemaVersion"],
          fromVersion: current,
          toVersion: raiseSchemaVersion,
          source: input.source,
        });
      }
    }
    if (input.allocateCanonIds && input.allocateCanonIds > 0) {
      const next = worldDoc.value["nextCanonId"] as number;
      for (let i = 0; i < input.allocateCanonIds; i++) {
        allocatedCanonIds.push(`CANON-${String(next + i).padStart(3, "0")}`);
      }
      worldUpdates["nextCanonId"] = next + input.allocateCanonIds;
      for (const id of allocatedCanonIds) {
        changes.push({ ts: at, commitId, allocation: id, source: input.source, canonRevisionAfter: revisionTo });
      }
    }
    // The caller's own fields last, so a rename cannot be undone by bookkeeping above it —
    // and `id`, `slug` and `schemaVersion` are refused by name rather than quietly dropped.
    const clearedWorldFields: string[] = [];
    if (input.worldFields) {
      for (const [key, value] of Object.entries(input.worldFields)) {
        if (key === "id" || key === "slug" || key === "schemaVersion" || key === "canonRevision") {
          throw new Error(`world.${key} is not a label and cannot be set this way`);
        }
        if (value === null) clearedWorldFields.push(key);
        else worldUpdates[key] = value;
      }
    }
    worldDoc.set(worldUpdates);
    for (const key of clearedWorldFields) delete worldDoc.value[key];
    worldDoc.set({});
    WorldMetaSchema.parse(worldDoc.value);
    if (input.worldFields) {
      const fieldsChanged = Object.keys(input.worldFields).filter(
        (key) => JSON.stringify(worldBefore[key]) !== JSON.stringify(worldDoc.value[key]),
      );
      changes.push({
        ts: at,
        commitId,
        entity: "world",
        fieldsChanged,
        source: input.source,
        canonRevisionAfter: revisionTo,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      });
    }
    const worldNew = worldDoc.serialize();

    const journal: Journal = {
      protocolVersion: 2,
      commitId,
      phase: "planning",
      kind: input.kind,
      source: input.source,
      ...(input.proposalId ? { proposalId: input.proposalId } : {}),
      at,
      canonRevisionFrom: revisionFrom,
      canonRevisionTo: revisionTo,
      worldJsonBaseHash: sha256(worldRaw),
      worldJsonNewContent: worldNew,
      files,
      changes: changes.map((change, commitIndex) => ({ ...change, commitIndex })),
      allocatedCanonIds,
    };

    // ---- planning ----------------------------------------------------------
    const journalPath = this.abs(`${COMMIT_DIR}/${commitId}.json`);
    await atomicWriteFile(journalPath, JSON.stringify(journal, null, 2));
    hooks.at?.("prepared-written");

    try {
      // The planning journal already carries snapshot bytes. Validate every canonical destination
      // now; roll-forward installs the final bytes idempotently after the point of no return.
      const snapshots = this.snapshotPlan(files);
      for (const [path, snapshot] of snapshots) {
        const existing = await this.readLive(path);
        if (existing !== null && !snapshot.allowedExisting.has(sha256(existing))) {
          throw new CommitPlanError(`${path}: history snapshot conflicts with this commit`);
        }
      }
      hooks.at?.("snapshots-written");

      // staging
      for (const f of files) {
        if (f.newContent !== undefined) {
          await atomicWriteFile(this.abs(`${COMMIT_DIR}/staging/${commitId}/${f.path}`), fileBytes(f.newContent, f.encoding));
        }
      }
      await atomicWriteFile(this.abs(`${COMMIT_DIR}/staging/${commitId}/world.json`), worldNew);
      hooks.at?.("staged-written");

      // The first check protects proposal staleness; this one closes the asynchronous staging
      // window before the transaction crosses its point of no return.
      for (const [path, snapshot] of snapshots) {
        const existing = await this.readLive(path);
        if (existing !== null && !snapshot.allowedExisting.has(sha256(existing))) {
          throw new CommitPlanError(`${path}: history snapshot moved while this commit was staged`);
        }
      }
      const moved: CommitStaleError["stale"] = [];
      for (const f of input.files) {
        const live = await this.readLive(f.path, f.encoding);
        const found = live === null ? null : fileHash(live, f.encoding);
        if ((f.action === "create" && live !== null) || (f.action !== "create" && found !== f.baseHash)) {
          moved.push({ path: f.path, expected: f.action === "create" ? null : f.baseHash, found });
        }
      }
      const worldNow = await this.readLive("world.json");
      const worldFound = worldNow === null ? null : sha256(worldNow);
      if (worldFound !== journal.worldJsonBaseHash) {
        moved.push({ path: "world.json", expected: journal.worldJsonBaseHash, found: worldFound });
      }
      if (moved.length > 0) throw new CommitStaleError(moved);
      await input.validateBeforeCommit?.();
    } catch (err) {
      if (err instanceof CrashSignal) throw err; // a real kill leaves debris for recover()
      await this.assertOwned(); // a successor, not a deposed process, owns rollback too
      // Still fully in `planning` — roll back so the world is byte-identical (R-15).
      await this.rollback(journal).catch(() => {});
      throw err;
    }

    // Ownership loss leaves the prepared journal for the successor, never rolls it back
    // under a different owner. This check still is not atomic with the following rename.
    await this.assertOwned();

    // ---- committing: the point of no return --------------------------------
    await atomicWriteFile(journalPath, JSON.stringify({ ...journal, phase: "committing" }, null, 2));
    hooks.at?.("committing-marked");

    await this.rollForward(journal, hooks);
    return { commitId, canonRevision: revisionTo, allocatedCanonIds, versions, hashes };
  }

  /** Idempotent completion from `committing` — every step checks recorded hashes. */
  private async rollForward(journal: Journal, hooks: CommitHooks = {}): Promise<void> {
    await this.assertOwned();
    const staging = (p: string) => this.abs(`${COMMIT_DIR}/staging/${journal.commitId}/${p}`);

    for (const [path, snapshot] of this.snapshotPlan(journal.files)) {
      const existing = await this.readLive(path);
      if (existing !== null && sha256(existing) === sha256(snapshot.content)) continue;
      await atomicWriteFile(this.abs(path), snapshot.content);
    }
    hooks.at?.("snapshots-installed");

    let i = 0;
    for (const f of journal.files) {
      const live = await this.readLive(f.path, f.encoding);
      if (f.action === "delete") {
        if (live !== null) await unlink(toExtendedLength(this.abs(f.path)));
      } else if (live === null || fileHash(live, f.encoding) !== f.newHash) {
        await mkdir(toExtendedLength(dirname(this.abs(f.path))), { recursive: true });
        await renameWithRetry(staging(f.path), this.abs(f.path));
      }
      hooks.at?.(`renamed:${i++}`);
    }

    // world.json last — its revision advancing is the world-level signal the commit landed.
    const worldLive = await this.readLive("world.json");
    if (worldLive === null || sha256(worldLive) !== sha256(journal.worldJsonNewContent)) {
      await renameWithRetry(staging("world.json"), this.abs("world.json"));
    }
    hooks.at?.("world-renamed");

    const changesPath = this.abs("changes.jsonl");
    const logged = (await readChanges(changesPath)).filter((line) => line.commitId === journal.commitId);
    const missing = journal.changes.filter((change, index) => {
      const commitIndex = (change as { commitIndex?: number }).commitIndex ?? index;
      return !logged.some(
        (line) => line["commitIndex"] === commitIndex || isDeepStrictEqual(line, change),
      );
    });
    await appendChanges(changesPath, missing);
    hooks.at?.("changes-appended");

    const journalPath = this.abs(`${COMMIT_DIR}/${journal.commitId}.json`);
    await atomicWriteFile(journalPath, JSON.stringify({ ...journal, phase: "done" }, null, 2));
    await this.cleanup(journal.commitId);
  }

  /** Roll back a `planning` commit: snapshots and live files were never installed. */
  private async rollback(journal: Journal): Promise<void> {
    await this.cleanup(journal.commitId);
  }

  /** Restore canonical history touched by protocol-v1 `prepared` journals before cleanup. */
  private async rollbackLegacyPrepared(journal: Journal): Promise<void> {
    for (const file of journal.files) {
      if (file.historyPrev && file.prevContent !== undefined) {
        await atomicWriteFile(this.abs(file.historyPrev), file.prevContent);
      }
      if (file.historyNew && file.historyNew !== file.historyPrev) {
        await rm(toExtendedLength(this.abs(file.historyNew)), { force: true }).catch(() => {});
      }
    }
    await this.cleanup(journal.commitId);
  }

  private snapshotPlan(files: JournalFile[]): Map<string, { content: string; allowedExisting: Set<string> }> {
    const snapshots = new Map<string, { content: string; allowedExisting: Set<string> }>();
    for (const file of files) {
      for (const [path, content] of [
        [file.historyPrev, file.prevContent],
        [file.historyNew, file.newContent],
      ] as const) {
        if (path === null || content === undefined) continue;
        const hash = sha256(content);
        const existing = snapshots.get(path);
        if (existing) {
          existing.content = content;
          existing.allowedExisting.add(hash);
        } else {
          snapshots.set(path, { content, allowedExisting: new Set([hash]) });
        }
      }
    }
    return snapshots;
  }

  private async cleanup(commitId: string): Promise<void> {
    await rm(toExtendedLength(this.abs(`${COMMIT_DIR}/staging/${commitId}`)), {
      recursive: true,
      force: true,
    }).catch(() => {});
    await rm(toExtendedLength(this.abs(`${COMMIT_DIR}/${commitId}.json`)), { force: true }).catch(() => {});
  }

  /**
   * What recovery would resolve, without resolving it — for a read-only open, which holds no
   * lock and so must not rename a live file (R-15). It reports the unresolved commit and leaves
   * it for whoever opens the world for writing.
   *
   * A journal too damaged to parse is reported as `prepared`, which is the only phase it can
   * have reached: nothing live moves before the journal is wholly on disk.
   */
  async pendingRecovery(): Promise<PendingCommit[]> {
    const out: PendingCommit[] = [];
    let entries: string[];
    try {
      entries = await readdir(toExtendedLength(this.abs(COMMIT_DIR)));
    } catch {
      return out;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      let journal: Journal;
      try {
        journal = JSON.parse(await readFile(toExtendedLength(this.abs(`${COMMIT_DIR}/${entry}`)), "utf8")) as Journal;
      } catch {
        out.push({ commitId: entry.slice(0, -".json".length), phase: "prepared" });
        continue;
      }
      // `done` is debris awaiting a sweep, not an unresolved commit — the world is already whole.
      if (journal.phase === "done") continue;
      out.push({
        commitId: journal.commitId,
        phase: journal.phase === "planning" ? "prepared" : journal.phase,
      });
    }
    return out;
  }

  /**
   * Recovery on open (R-15): the journal phase decides — roll back from `prepared`, roll
   * forward from `committing`, clean up from `done`. The world lock guarantees at most one
   * journal author, so what is found is never ambiguous — which is why this runs *after* the
   * lock is acquired and never on a read-only open (see `pendingRecovery`).
   */
  async recover(): Promise<Array<{ commitId: string; action: "rolled-back" | "rolled-forward" | "cleaned" }>> {
    await this.assertOwned();
    const out: Array<{ commitId: string; action: "rolled-back" | "rolled-forward" | "cleaned" }> = [];
    let entries: string[];
    try {
      entries = await readdir(toExtendedLength(this.abs(COMMIT_DIR)));
    } catch {
      return out;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      let journal: Journal;
      try {
        journal = JSON.parse(await readFile(toExtendedLength(this.abs(`${COMMIT_DIR}/${entry}`)), "utf8")) as Journal;
      } catch {
        // An unreadable journal can only be a partially written `prepared` — nothing live moved.
        await rm(toExtendedLength(this.abs(`${COMMIT_DIR}/${entry}`)), { force: true }).catch(() => {});
        continue;
      }
      if (journal.phase === "planning") {
        await this.rollback(journal);
        out.push({ commitId: journal.commitId, action: "rolled-back" });
      } else if (journal.phase === "prepared") {
        await this.rollbackLegacyPrepared(journal);
        out.push({ commitId: journal.commitId, action: "rolled-back" });
      } else if (journal.phase === "committing") {
        await this.rollForward(journal);
        out.push({ commitId: journal.commitId, action: "rolled-forward" });
      } else {
        await this.cleanup(journal.commitId);
        out.push({ commitId: journal.commitId, action: "cleaned" });
      }
    }
    // Orphaned staging directories with no journal are pre-`prepared` debris — discard.
    try {
      const staged = await readdir(toExtendedLength(this.abs(`${COMMIT_DIR}/staging`)));
      const journalled = new Set(out.map((o) => o.commitId));
      for (const dir of staged) {
        if (!journalled.has(dir)) {
          await rm(toExtendedLength(this.abs(`${COMMIT_DIR}/staging/${dir}`)), { recursive: true, force: true });
        }
      }
    } catch {
      /* no staging dir */
    }
    return out;
  }
}

/** Shallow, honest field diff for the change line: frontmatter keys plus changed section headings. */
function diffMarkdown(base: MarkdownFile, next: MarkdownFile): string[] {
  const changed = new Set<string>();
  const keys = new Set([...Object.keys(base.data), ...Object.keys(next.data)]);
  for (const k of keys) {
    if (k === "version" || k === "updated") continue;
    if (JSON.stringify(base.data[k]) !== JSON.stringify(next.data[k])) changed.add(k);
  }
  // Sheets have `## ` sections; canon bodies are plain prose — diff whichever this is.
  let baseSections: Map<string, string> | null = null;
  let nextSections: Map<string, string> | null = null;
  try {
    baseSections = new Map(base.sections().map((s) => [s.heading, s.body]));
    nextSections = new Map(next.sections().map((s) => [s.heading, s.body]));
  } catch {
    if (base.body.trim() !== next.body.trim()) changed.add("body");
  }
  if (baseSections && nextSections) {
    for (const [heading, body] of nextSections) {
      if (baseSections.get(heading) !== body) changed.add(sectionSlug(heading));
    }
    for (const heading of baseSections.keys()) {
      if (!nextSections.has(heading)) changed.add(sectionSlug(heading));
    }
  }
  return [...changed];
}

function sectionSlug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
