import { readdir, readFile, rename, rm, rmdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import {
  ProvenanceSchema,
  RETURN_STRIP_FILE,
  returnTailFrames,
  TopviewDecisionSchema,
  topviewCutScan,
  TakeIdSchema,
  TakeSchema,
  TAKE_MEDIA_IDENTITY_SCHEMA_VERSION,
  ulid,
  type Job,
  type Provenance,
  type SegmentCut,
  type ShotPlanEntry,
  type Take,
  type TakeQc,
  orderedShots,
  segmentCutOf,
} from "@arke-studio/contracts";
import { atomicWriteFile } from "../world/atomic.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { hashMedia } from "../world/scan.js";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import type { TakeQcAnalyzer, TakeQcUnavailableReason } from "./qc.js";
import { POSTER_NAME, writePosterFor, type TakePosterMaker, type TakePosterUnavailableReason } from "./poster.js";
import { measureReturnPicture, type PictureScan, type PictureTools } from "./return-picture.js";
import { takeScoreChangesAtArrival } from "../productions/take-request.js";
import { measureProductionMedia } from "../media/measurement.js";
import type { MediaProbe } from "../media/probe.js";
import type { MediaMeasurementResult } from "@arke-studio/contracts";
import { boardSegmentBounds, type BoardCuts, type BoardCutsMeasure, type FixedBoundary } from "./board-cuts.js";

/**
 * Take arrival (SPEC-013 §2.2, §2.3): SPEC-009 landed verified media; this writes the
 * immutable take record beside it and, for passes, derives virtual segments — ranges, never
 * files (R-3, D2), each boundary at the cut its picture makes for it where that cut is plainly
 * its own and at the pre-dispatch plan's second where it is not (issue 3410, amending R-4).
 */

function provenanceOf(job: Job): Provenance {
  const frozen = job.params["provenance"] as Partial<Provenance> | undefined;
  // The recipe version a local-recipe take was made with (SPEC-021 R-13), read from the
  // identity frozen on the job at enqueue — never looked up at arrival, because a job that
  // outlives an app update must land as what it was dispatched as.
  return ProvenanceSchema.parse({
    ...(job.recipe?.adapters?.length ? { recipe: job.recipe } : {}),
    canonRevision: frozen?.canonRevision ?? 0,
    ...(frozen?.dialogueAssessments ? { dialogueAssessments: frozen.dialogueAssessments } : {}),
    sheets: frozen?.sheets ?? {},
    ...(frozen?.borrowedImages ? { borrowedImages: frozen.borrowedImages } : {}),
    ...(frozen?.artDirectionVersion !== undefined ? { artDirectionVersion: frozen.artDirectionVersion } : {}),
    ...(frozen?.sceneId !== undefined ? { sceneId: frozen.sceneId } : {}),
    ...(frozen?.sceneVersion !== undefined ? { sceneVersion: frozen.sceneVersion } : {}),
    // The prop states the pass compiled with (design turn 105; issue 536) — frozen at dispatch
    // like the sheet versions beside them, never re-resolved against the scene at arrival.
    ...(frozen?.propStates !== undefined ? { propStates: frozen.propStates } : {}),
    ...(job.recipe !== undefined
      ? { recipeVersion: job.recipe.version }
      : frozen?.recipeVersion !== undefined
        ? { recipeVersion: frozen.recipeVersion }
        : {}),
  });
}

function takeKindFor(job: Job): Take["kind"] {
  if (job.target.kind === "voice-line" || job.target.kind === "voice-preview") return "voice";
  if (job.capability === "image") return "frame";
  return "clip";
}

/** The exact predecessor frozen by a continuation dispatch, validated before landed media moves. */
function continuedFromOf(store: WorldStore, job: Job): Take["continuedFrom"] {
  const raw = job.params["continuedFrom"];
  if (raw === undefined) return undefined;
  if (
    job.capability !== "video" ||
    job.target.kind !== "shot" ||
    job.target.id === undefined ||
    job.target.coversShots?.length !== 1 ||
    job.target.coversShots[0] !== job.target.id
  ) {
    throw new Error("continuedFrom is valid only for one exact video shot");
  }
  const parsed = TakeIdSchema.safeParse(raw);
  if (!parsed.success) throw new Error("continuedFrom must be a take id");
  const production = store.getBundle().productions.find((candidate) => candidate.meta.id === job.productionId);
  const predecessor = production?.takes.find((candidate) => candidate.id === parsed.data);
  if (predecessor === undefined) throw new Error("continuedFrom must name a take in this production");
  if (predecessor.continuedFrom !== undefined) {
    throw new Error("continuedFrom cannot name a take that was itself continued");
  }
  const scene = production?.scenes.find((candidate) =>
    orderedShots(candidate).some((shot) => shot.id === job.target.id),
  );
  const ordered = scene === undefined ? [] : orderedShots(scene);
  const targetIndex = ordered.findIndex((shot) => shot.id === job.target.id);
  const previousShot = targetIndex > 0 ? ordered[targetIndex - 1] : undefined;
  if (previousShot === undefined || !predecessor.coversShots.includes(previousShot.id)) {
    throw new Error("continuedFrom must name footage for the immediately previous shot in this scene");
  }
  return parsed.data;
}

export interface TakeArrivalOptions {
  mediaProbe?: MediaProbe;
  mediaSignal?: AbortSignal;
  onMediaUnavailable?: (reason: Extract<MediaMeasurementResult, { status: "failed" }>["reason"]) => void;
  /** Absent on any build without ffmpeg, which is most of them — see takes/qc.ts. */
  analyzer?: TakeQcAnalyzer;
  /** Told why a measurement is missing, so "not measured" is explicable rather than silent. */
  onQcUnavailable?: (reason: TakeQcUnavailableReason) => void;
  /** Absent on any build without ffmpeg, exactly as the analyzer is — see takes/poster.ts. */
  poster?: TakePosterMaker;
  /** Told why a video take has no picture beside it, for the same reason as the measurement. */
  onPosterUnavailable?: (reason: TakePosterUnavailableReason) => void;
  /**
   * Where a board's picture cuts (issue 3410). Absent on a host without picture tools, as the
   * analyzer is; a board's segments are then cut at its plan's seconds and say so.
   */
  boardCuts?: BoardCutsMeasure;
  pictureTools?: PictureTools;
}

async function measureTake(store: WorldStore, productionId: string, take: Take, options: TakeArrivalOptions): Promise<void> {
  if (take.kind !== "clip" && take.kind !== "voice") return;
  const result = options.mediaProbe?.info ? await measureProductionMedia(store, productionId, { kind: "take", takeId: take.id }, options.mediaProbe, take.mediaHash, options.mediaSignal)
    : { status: "failed" as const, reason: "not-configured" as const };
  if (result.status === "failed") try { options.onMediaUnavailable?.(result.reason); } catch { /* Diagnostic failure cannot lose a paid take. */ }
}

async function takeForJob(store: WorldStore, productionId: string, jobId: string): Promise<Take | null> {
  const root = join(store.dir, "productions", productionId, "takes");
  for (const entry of await readdir(toExtendedLength(root), { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const path = join(root, entry.name, "take.json");
    const value = await readFile(toExtendedLength(path), "utf8")
      .then((raw) => JSON.parse(raw) as unknown)
      .catch(() => null);
    const parsed = TakeSchema.safeParse(value);
    if (
      parsed.success &&
      parsed.data.jobId === jobId &&
      parsed.data.segment === undefined &&
      parsed.data.panel === undefined
    ) return parsed.data;
  }
  return null;
}

/**
 * The parts of a dispatch that already have somewhere better to live, and so are not settings.
 *
 * `prompt` and `text` are the take's prompt, `references` its references, `provenance` its
 * provenance, `shotPlan` describes a pass's segments rather than how it was generated, and
 * `startFrame` is the take's own seeding-frame field (§10.4, issue 154). Everything else —
 * duration, aspect, resolution, sound, seed, voice — describes how to make this again, which is
 * the whole point of keeping it.
 */
const NOT_A_SETTING = new Set([
  "topviewCuts", // local evidence only, never a provider setting
  "topviewPicture",
  "topviewScoreChanges",
  "prompt",
  "text",
  "authoredText",
  "references",
  "provenance",
  "shotPlan",
  "startFrame",
  "continuedFrom",
  "videoReferences",
  "generationQuoteProduction", "generationQuoteLocalIdentity",
  "generationQuoteReferences",
  "generationQuoteVideoReferences",
]);

function settingsFrom(params: Job["params"]): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (NOT_A_SETTING.has(key) || value === undefined) continue;
    settings[key] = value;
  }
  // A compiled read (design turn 181) keeps what the reader was sent beside the words it says.
  if (typeof params["authoredText"] === "string" && typeof params["text"] === "string") settings["sentText"] = params["text"];
  return settings;
}

/** Only a video clip has motion to measure; a still or a voice line has no question to ask. */
function qcApplies(job: Job): boolean {
  return job.capability === "video" && (job.target.kind === "shot" || job.target.kind === "scene-pass");
}

/**
 * The measurement, or null with the reason reported. Total: every path here returns rather than
 * throws, including the reporting itself — a logging failure that lost a paid take would be an
 * absurd trade, and this is the boundary where that trade would otherwise be made.
 */
async function measureArrival(file: string | null, options: TakeArrivalOptions): Promise<TakeQc | null> {
  const notify = (reason: TakeQcUnavailableReason): void => {
    try {
      options.onQcUnavailable?.(reason);
    } catch {
      /* a diagnostic that fails is still only a diagnostic */
    }
  };
  if (file === null) return null; // Not a video shot or pass: no reason to report, nothing asked.
  if (options.analyzer === undefined) {
    notify("not-configured");
    return null;
  }
  try {
    const analysis = await options.analyzer.analyze(file);
    if (analysis.ok) return analysis.qc;
    notify(analysis.reason);
    return null;
  } catch {
    notify("process-failed");
    return null;
  }
}

/** What an arrival reads from its clip, worked out before the gate. */
interface PreparedArrival { identity: string; mediaHash: string | null; qc: TakeQc | null; poster: boolean; cuts: BoardCuts | null; picture: PictureScan | null }

function pictureAtArrival(file: string, job: Job, hash: string | null, options: TakeArrivalOptions, signal: AbortSignal, cuts: BoardCuts | null) {
  if (job.provider !== "topview" || job.capability !== "video" || !hash || !options.pictureTools) return null;
  return measureReturnPicture(options.pictureTools, file, hash,
    options.mediaSignal ? AbortSignal.any([signal, options.mediaSignal]) : signal, cuts);
}

const fileIdentity = (s: { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number }) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;

/** A board's shot plan when it has a boundary to cut at: a pass of two shots or more. */
function boardPlan(job: Job): ShotPlanEntry[] | null {
  const plan = job.params["shotPlan"] as ShotPlanEntry[] | undefined;
  return job.target.kind === "scene-pass" && job.capability === "video" && Array.isArray(plan) && plan.length > 1 ? plan : null;
}

/** A board's cuts, or null: total, as the measurement is, since a board is paid for whether or not its cuts can be read. */
async function measureBoardArrival(file: string, job: Job, options: TakeArrivalOptions, signal: AbortSignal): Promise<BoardCuts | null> {
  // Even a one-shot Take Score can come back with an unexpected edit.
  const single = job.provider === "topview" && job.capability === "video" && job.target.kind === "shot";
  if ((!single && boardPlan(job) === null) || options.boardCuts === undefined) return null;
  return options.boardCuts(file, signal).catch(() => null);
}

/**
 * Hashing, QC, the poster and a board's cuts read the landed clip for seconds, and for up to 30 s
 * when ffmpeg times out. Inside the world write gate, every edit and world switch waited behind
 * them (issue 2794), so they run here first, in the landing directory, which no scan reads. The
 * identity is taken before any of them reads the file, so a file changed while they ran no longer
 * has it.
 */
async function prepareArrival(source: string, job: Job, options: TakeArrivalOptions, signal: AbortSignal): Promise<PreparedArrival | null> {
  const before = await stat(toExtendedLength(source)).catch(() => null);
  if (before === null || !before.isFile()) return null;
  const mediaHash = await hashMedia(source, signal).catch(() => null);
  const qc = await measureArrival(qcApplies(job) ? source : null, options);
  const poster = await writePosterFor(source, options.poster, options.onPosterUnavailable);
  const cuts = await measureBoardArrival(source, job, options, signal);
  const picture = await pictureAtArrival(source, job, mediaHash, options, signal, cuts);
  return { identity: fileIdentity(before), mediaHash, qc, poster, cuts, picture };
}

/**
 * Write the take (and segments for a pass) from a succeeded job. Media is moved from the
 * landing dir into the take's own directory; take.json is written once and never again (R-1).
 * Returns every take written, pass first.
 */
export async function recordTakesFromJob(
  store: WorldStore,
  job: Job,
  actualMicroUsd: number | null,
  options: TakeArrivalOptions = {},
  /**
   * Where the ledger said the actual figure came from (SPEC-021 §2.9): a local job's take must
   * agree with its ledger row about `local-zero` rather than stamping every known actual as
   * manifest-derived. Absent means the caller had no ledger entry to read, and the old label
   * stands — a derived figure is still an honest description of a derived figure.
   */
  actualSource: Take["cost"]["actualSource"] = "manifest-derived",
): Promise<Take[]> {
  if (job.status !== "succeeded" || job.productionId === undefined) return [];
  const continuedFrom = continuedFromOf(store, job);
  /*
   * Replayable finalizations rejoin the take they already wrote instead of minting a second.
   * Voice lines, frame slots and quoted production jobs can fail after media moves. Their
   * retries retain the same identities; quoted passes also repair any missing segments.
   */
  const quoted = job.params.generationQuoteProduction === true;
  const rejoins = quoted || job.target.kind === "voice-line" || job.params["landing"] === "frame-slot";
  const filed = rejoins ? await takeForJob(store, job.productionId, job.id) : null;
  if (filed && !(quoted && job.target.kind === "scene-pass")) {
    await measureTake(store, job.productionId, filed, options);
    return [filed];
  }
  const media = job.landedFiles?.[0];
  if (media === undefined) return [];
  const shotPlan = job.params["shotPlan"] as ShotPlanEntry[] | undefined;
  const provenance = provenanceOf(job);
  const now = store.now();
  const mediaName = media.split("/").pop()!;
  const written: Take[] = [];
  const sourceMedia = join(store.dir, media);
  const prepared = await prepareArrival(sourceMedia, job, options, store.closingSignal);
  // Inspection takes the world's read lock. Keep it outside the filing gate.
  // Failed inspection must not strand paid media or be mistaken for a match.
  const topview = job.provider === "topview" && job.capability === "video";
  const scoreChanges = topview && !filed ? await takeScoreChangesAtArrival(store, job).catch(() => null) : null;

  await store.gateOp(async () => {
    const existingPrimary = rejoins ? await takeForJob(store, job.productionId!, job.id) : null;
    // Once per world, not per take: a commit that raised nothing still rescanned the world inside
    // the gate, which was most of what an arrival held it for once the clip was read before it.
    if (!existingPrimary && store.schemaVersion < TAKE_MEDIA_IDENTITY_SCHEMA_VERSION) {
      await store.commitUnserialised({ kind: "take-media-identity", source: "app", files: [], raiseSchemaVersion: TAKE_MEDIA_IDENTITY_SCHEMA_VERSION });
    }
    // A replayable finalization needs a deterministic id, so a retry can recover the window
    // after media moved into its take directory but before take.json became durable.
    const primaryId = rejoins ? `tk_${job.id.slice(3)}` : `tk_${ulid()}`;
    const takeDir = join(store.dir, "productions", job.productionId!, "takes", primaryId);
    const finalMedia = join(takeDir, mediaName);
    // The landed file moves into the take's own directory — one stored artifact (R-3).
    await atomicWriteFile(join(takeDir, ".keep"), "");
    const mediaAlreadyMoved = await stat(toExtendedLength(finalMedia)).then((value) => value.isFile()).catch(() => false);
    // What was read before the gate stands only for the very file it read; otherwise it is read
    // again here, as it always was.
    const ready = !existingPrimary && !mediaAlreadyMoved && prepared !== null &&
      await stat(toExtendedLength(sourceMedia)).then((value) => fileIdentity(value) === prepared.identity, () => false) ? prepared : null;
    if (!mediaAlreadyMoved) await rename(toExtendedLength(sourceMedia), toExtendedLength(finalMedia));
    if (ready?.poster) await rename(toExtendedLength(join(dirname(sourceMedia), POSTER_NAME)), toExtendedLength(join(takeDir, POSTER_NAME))).catch(() => {});
    await rm(toExtendedLength(join(takeDir, ".keep")), { force: true }).catch(() => {});
    // A pass consumes one file. Other outputs, a pending retry or a user's
    // own files may still occupy the same folder. Remove only an empty
    // landing directory belonging to this job, never its contents.
    const landing = job.landing?.dir;
    if (landing?.startsWith(`productions/${job.productionId}/incoming/`) && media === `${landing}/${mediaName}`) {
      const moved = await containedWorldFilePath(store.dir, media, false, "landing", true).catch(() => null);
      if (moved) await rmdir(toExtendedLength(dirname(moved))).catch(() => {});
    }

    // Failed checksum work must not strand paid media after it has moved. Such a take remains
    // metadata-only; never attest its current bytes on a later read. Capture before diagnostics.
    const mediaHash = existingPrimary?.mediaHash ?? (existingPrimary ? null : ready ? ready.mediaHash : await hashMedia(finalMedia, store.closingSignal).catch(() => null));

    // Measured once, against the file that arrived, before any take.json exists — a take is
    // immutable, so the only moment to record this is before it is written (#248). Every
    // failure below is swallowed by design: a paid clip must never be lost to a diagnostic that
    // could not run, whether or not its domain finalization can later be replayed.
    const qc = existingPrimary?.qc ?? (existingPrimary ? null : ready ? ready.qc : await measureArrival(qcApplies(job) ? join(takeDir, mediaName) : null, options));

    // The picture every screen shows for this take. Drawn beside the clip, for the same reason
    // the measurement is: the take is about to become immutable, and this is the last moment its
    // media is known to be in one known place. Best-effort throughout — a take with no poster is
    // the state every reader already handles. One drawn before the gate moved in with the clip.
    if (!existingPrimary && !ready) await writePosterFor(join(takeDir, mediaName), options.poster, options.onPosterUnavailable);

    // SPEC-069 R-31. Keep even cuts that didn't win a boundary match. On
    // recovery reuse the original scan when finishing a partially filed pass.
    const scan = job.provider !== "topview" ? null : existingPrimary ? topviewCutScan(existingPrimary)
      : ready ? ready.cuts : await measureBoardArrival(finalMedia, job, options, store.closingSignal);
    // File one strip beside the source, never per segment. Keep the measured
    // findings and seek points even if writing the optional thumbnails fails.
    const picture = existingPrimary || mediaName.toLowerCase() === RETURN_STRIP_FILE ? null : ready ? ready.picture
      : await pictureAtArrival(finalMedia, job, mediaHash, options, store.closingSignal, scan);
    if (picture) await atomicWriteFile(join(takeDir, RETURN_STRIP_FILE), picture.png).catch(() => {});
    const request = job.provider === "topview" ? TopviewDecisionSchema.parse(job.params.topviewDecision).request : null;
    const base = {
      jobId: job.id,
      provider: job.provider,
      model: job.model,
      provenance,
      // A spoken job's prompt is its line: it travels as `text`, because that is what a
      // synthesis endpoint calls it. Without this fallback a landed read recorded no words at
      // all, and nothing on disk could say what had been said.
      // A compiled read's `text` carries its reader's tags (design turn 181); the line is the
      // words as written, which it sends as `authoredText`.
      ...(typeof job.params["prompt"] === "string"
        ? { prompt: job.params["prompt"] as string }
        : typeof job.params["authoredText"] === "string"
          ? { prompt: job.params["authoredText"] as string }
          : typeof job.params["text"] === "string"
          ? { prompt: job.params["text"] as string }
          : {}),
      references: request
        ? request.inputImages.map(image => image.bindings[0]!.path)
        : (job.params["references"] as string[] | undefined) ?? [],
      // The seeding frame this clip opened on (§10.4, issue 154), when the dispatch carried one.
      // The schema declared this field long before anything wrote it; the strict frame dispatch
      // is its producer.
      ...(typeof job.params["startFrame"] === "string" ? { startFrame: job.params["startFrame"] as string } : {}),
      // How it was made: everything the dispatch carried that is not already a field of its own.
      //
      // Stated as an exclusion rather than a list of settings to keep. A list would have to be
      // edited every time a model gains a control — and the one that was missed would be missing
      // from the record silently, which is exactly how `durationSec`, the aspect and the
      // resolution came to be dropped while the schema and the fixtures both showed them being
      // kept. A new setting is recorded the day it is dispatched, with nobody remembering to.
      params: settingsFrom(job.params),
      dispatchedAt: job.createdAt,
      completedAt: now,
    };

    const primary: Take = existingPrimary ?? {
      id: primaryId,
      ...base,
      coversShots: (job.target.coversShots ?? (job.target.id !== undefined ? [job.target.id] : [])) as Take["coversShots"],
      kind: takeKindFor(job),
      ...(job.target.kind === "board-sheet" ? { boardSheetParent: true as const } : {}),
      // The edge, and how it was made (issue 852): `taskMode: "continue"` is what the compiler
      // writes for an extend route and nothing else, so its absence beside the edge is the carry
      // — a motion reference on the reference route, which the take must not pass off as an
      // extension.
      ...(continuedFrom !== undefined
        ? { continuedFrom, continuation: job.params["taskMode"] === "continue" ? ("extended" as const) : ("carried" as const) }
        : {}),
      cost: {
        estimatedMicroUsd: job.estimatedMicroUsd,
        actualMicroUsd,
        ...(actualMicroUsd !== null ? { actualSource } : {}),
      },
      media: mediaName,
      params: { ...base.params, ...(scan && mediaHash ? { topviewCuts: { ...scan, sourceHash: mediaHash } } : {}),
        // A new return with no usable scan must not look like a historical take
        // from before picture checks. Keep the candidate and the settled charge.
        ...(topview ? { topviewPicture: picture?.evidence ?? null, topviewScoreChanges: scoreChanges } : {}) },
      ...(mediaHash ? { mediaHash } : {}),
      ...(qc !== null ? { qc } : {}),
    };
    if (!existingPrimary) await atomicWriteFile(join(takeDir, "take.json"), JSON.stringify(primary, null, 2) + "\n");
    written.push(primary);

    // A pass derives per-shot segment takes: ranges within the pass media (R-3), each boundary
    // at its own cut in the picture or else the plan's second (issue 3410), costs pro-rata by
    // the plan, which is what was bought, and marked allocated, summing exactly (R-5, D4).
    if (job.target.kind === "scene-pass" && shotPlan && shotPlan.length > 0) {
      const chargeBase = primary.cost.actualMicroUsd ?? primary.cost.estimatedMicroUsd;
      const unconfirmed = job.provider === "topview" && primary.cost.actualMicroUsd === null;
      const totalSec = shotPlan.reduce((a, p) => a + (p.endSec - p.startSec), 0);
      const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
      const segmentIds = shotPlan.map((_, i) => {
        if (!quoted) return `tk_${ulid()}`;
        const digest = createHash("sha256").update(`${job.id}:segment:${i}`).digest();
        return `tk_${Array.from({ length: 26 }, (_, index) => alphabet[digest[index]! % 32]).join("")}`;
      });
      const segmentFile = (id: string) => join(store.dir, "productions", job.productionId!, "takes", id, "take.json");
      // A quoted board replayed keeps every segment it already wrote, where it was cut then.
      const kept = await Promise.all(segmentIds.map(async (id, i) => {
        if (!quoted) return null;
        const raw = await readFile(segmentFile(id), "utf8").catch(error => {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error;
        });
        if (!raw) return null;
        const existing = TakeSchema.parse(JSON.parse(raw));
        if (existing.jobId !== job.id || existing.segment?.passTakeId !== primaryId || existing.coversShots.length !== 1 || existing.coversShots[0] !== shotPlan[i]!.shotId) {
          throw new Error("The quoted board segment identity is already occupied.");
        }
        return existing;
      }));
      // The cuts were read before the gate from the very file now moved in; a file that changed
      // since, or a replay that finds its media already moved, is read again here.
      const cuts = shotPlan.length < 2 || kept.every((existing) => existing !== null) ? null
        : job.provider === "topview" && (!existingPrimary || scan) ? scan
        : ready !== null ? ready.cuts
        : await measureBoardArrival(finalMedia, job, options, store.closingSignal);
      // An edge a kept segment already cut stays where that segment has it, so no frame is in two
      // segments or in none, and the segments still owed are cut to meet it or not at all.
      const fixed = shotPlan.slice(0, -1).map((_, b): FixedBoundary | undefined => {
        const before = kept[b], after = kept[b + 1];
        if (before?.segment) return { sec: before.segment.outSec, edge: segmentCutOf(before)?.out ?? "plan" };
        if (after?.segment) return { sec: after.segment.inSec, edge: segmentCutOf(after)?.in ?? "plan" };
        return undefined;
      });
      // A shot the clip was asked to play on from the one before it has no cut to find at its start (issue 3455).
      const bounds = boardSegmentBounds(shotPlan.map((entry) => ({ shotId: entry.shotId, inSec: entry.startSec, outSec: entry.endSec, playsOn: entry.playsOn === true })), cuts, undefined, fixed);
      const { topviewCuts: _scan, topviewPicture: _picture, topviewScoreChanges: _changes, ...segmentParams } = primary.params;
      // Keep the plan and its cost shares unchanged. Only a new final
      // segment can own the measured frames after the planned end.
      const tail = request && scan && bounds.length === request.pieces.length &&
        bounds.every((bound, i) => !i || (bound.cut.in === "cut" && bound.inSec === scan.cuts[i - 1]))
        ? returnTailFrames(request, scan, "file") / request.frameRate : 0;
      let allocatedSoFar = 0;
      for (const [i, entry] of shotPlan.entries()) {
        const isLast = i === shotPlan.length - 1;
        const share = isLast
          ? chargeBase - allocatedSoFar // the remainder lands on the last segment: exact sum
          : Math.floor((chargeBase * (entry.endSec - entry.startSec)) / totalSec);
        allocatedSoFar += share;
        const existing = kept[i];
        if (existing) {
          written.push(existing);
          continue;
        }
        const bound = bounds[i]!, cut: SegmentCut = bound.cut;
        const segment: Take = {
          id: segmentIds[i]!,
          ...base,
          provenance: primary.provenance,
          ...(primary.prompt !== undefined ? { prompt: primary.prompt } : {}),
          // A pass of one shot has no edge between shots to say anything of.
          references: primary.references, params: shotPlan.length > 1 ? { ...segmentParams, segmentCut: cut } : segmentParams,
          dispatchedAt: primary.dispatchedAt, ...(primary.completedAt ? { completedAt: primary.completedAt } : {}),
          coversShots: [entry.shotId] as Take["coversShots"],
          kind: "clip",
          cost: {
            estimatedMicroUsd: share,
            actualMicroUsd: unconfirmed ? null : share,
            // Pass segments carry the same source as the pass they divide (SPEC-021 §2.9):
            // a local pass's segments are local-zero shares, not manifest-derived ones.
            ...(unconfirmed ? {} : { actualSource: primary.cost.actualSource ?? actualSource }),
            allocated: true,
          },
          segment: { passTakeId: primaryId, inSec: bound.inSec, outSec: bound.outSec + (isLast ? tail : 0) },
          // The same source-media measurement, not a per-segment one: the pass media was
          // analyzed once, and decoding each range separately would report numbers nobody took.
          ...(primary.qc ? { qc: primary.qc } : {}),
        };
        await atomicWriteFile(segmentFile(segment.id), JSON.stringify(segment, null, 2) + "\n");
        written.push(segment);
      }
    }
  });
  const primary = written[0];
  if (primary) await measureTake(store, job.productionId, primary, options);
  return written;
}
