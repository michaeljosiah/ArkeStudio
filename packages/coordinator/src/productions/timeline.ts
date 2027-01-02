import { readFile } from "node:fs/promises";
import { validateSelectedRead } from "../audio/performances.js";
import { join } from "node:path";
import {
  AUDIO_TRACK_KINDS,
  animaticPictures,
  basePictureTrack,
  captureAnimaticRange,
  drawingRehearsal,
  assembleSceneCommands,
  assembleSceneWithReads,
  sceneAssemblyDigest,
  assemblyLabel,
  ProductionTimelineSchema,
  SelectionsSchema,
  TimelineOperationRefused,
  orderedShots,
  applyTimelineCommands,
  describeTimelineCommand,
  historySelectionChanges,
  migrateLegacyCut,
  redoTimelineHistory,
  returnPictureHold,
  returnRestoration,
  resolveProductionArtifact,
  seedSpinePictureTimeline,
  seedFirstPictureTimeline,
  sourceLengthFramesFor,
  spineTimelineFingerprint,
  storyTimelineFingerprint,
  timelineCarriesEffects,
  timelineCarriesTransitions,
  timelineCarriesPictureAppearance,
  undoTimelineHistory,
  type ArtifactSidecar,
  type ProductionBundle,
  type ProductionTimeline,
  type ReviewDecision,
  type Selections,
  type ShotSelection,
  type TimelineChangeHistoryEntry,
  type TimelineClipCommand,
  type TimelineClipId,
  type TimelineCommand,
  type TimelineMoveDirection,
  type TimelineSelectionChange,
  canonicalJson,
  defaultExportPreset,
  PRESETS,
} from "@arke-studio/contracts";
import { applyTakeAcceptance, takeRejection } from "../takes/review.js";
import { returnSelectionRefusal } from "./return-delivery.js";
import { hashFile } from "./package-writer.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { refuseUnknownEffectAudioBindings, refuseUnsupportedEffectRender } from "./effect-bindings.js";
import { markEditorRequestHistory, readRequestFile, requestFileInput } from "./editor-request-file.js";
import { refuseUnpaintableText } from "./editor-text-cache.js";
import type { WorldStore } from "../world/store.js";
import type { CommitFileInput } from "../world/commit.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { sha256 } from "../world/text-files.js";

/**
 * What the coordinator will do to a timeline (SPEC-037 §1.8, §1.9).
 *
 * `commands` is the general form: a batch of semantic commands, fenced by revision (or by the
 * source fingerprint when the record does not exist yet), landing as one revision and one Undo
 * entry. `move-picture` is the first slice's spelling of a one-clip batch and is kept for its
 * callers. `undo` and `redo` move one durable entry between the stacks.
 */
export type TimelineWrite =
  | {
      kind: "commands";
      commands: readonly TimelineCommand[];
      baseRevision: number | null;
      sourceFingerprint: string;
      label?: string;
      /** The checked batch verifies the proposed slot lengths and keeps the next shot's frame source. */
      reviewedConform?: true;
      /** The accepted Arke request this batch lands (SPEC-039 R-30); recorded on the entry. */
      requestId?: string;
      /** What the batch did, in plain lines, for the entry that explains it (Arke's assembly). */
      notes?: readonly string[];
      /** Files that land in the same commit as the timeline — the request's own status change. */
      attach?: readonly CommitFileInput[];
    }
  | {
      kind: "move-picture";
      clipId: TimelineClipId;
      direction: TimelineMoveDirection;
      baseRevision: number | null;
      sourceFingerprint: string;
    }
  | { kind: "undo" | "redo"; baseRevision: number; requestId?: string; expectedEntryDigest?: string;
      restoreReturn?: { takeId: string; shotId: string; timelineHash: string;
        citation?: { sheet: string; field: "appearance"; note?: string } } };

export class TimelineCommandRefused extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "TimelineCommandRefused";
  }
}

const missing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT";

async function readOptional(store: WorldStore, path: string): Promise<string | null> {
  try {
    return await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

function fileFor(path: string, raw: string | null, content: string): CommitFileInput {
  return { path, action: raw === null ? "create" : "replace", content, baseHash: raw === null ? null : sha256(raw) };
}

/** Selections after `changes` are applied, writing each `after`; a null `after` clears the shot. */
function applySelectionChanges(selections: Selections, changes: readonly TimelineSelectionChange[]): Selections {
  const next: Selections = { ...selections };
  for (const change of changes) {
    if (change.after === null) delete next[change.shotId];
    else next[change.shotId] = change.after;
  }
  return next;
}

/** Key-order-independent, because a selection read from disk and one that went through the schema spell their keys differently. */
const canonical = (value: unknown) => canonicalJson(value);

function sameSelection(a: ShotSelection | null | undefined, b: ShotSelection | null | undefined): boolean {
  return canonical(a ?? null) === canonical(b ?? null);
}

/** Recheck even on Redo. A new continuation or missing file need not move the Cut revision. */
async function checkedRehearsals(store: WorldStore, production: ProductionBundle, sceneId: string, clipIds: string[]) {
  const { artifacts } = store.getBundle();
  const capture = captureAnimaticRange(production, artifacts, sceneId);
  const plans = clipIds.map(clipId => {
    const plan = capture.ok && drawingRehearsal(production, artifacts, capture.range, clipId);
    if (!plan || !plan.command) throw new TimelineCommandRefused("The take, drawing or edit changed. Review the shot again.");
    return plan;
  });
  for (const source of plans.flatMap(plan => plan.media)) {
    const file = await containedWorldFilePath(store.dir, source.path).then(path => hashFile(path)).catch(() => null);
    if (!file?.bytes || !("sha256:" + file.sha256).startsWith(source.hash)) {
      throw new TimelineCommandRefused("Restore the original take and drawing before rehearsing this shot.");
    }
  }
  return plans;
}

/**
 * Run every take switch in the batch through the ordinary acceptance rules (SPEC-037 R-16),
 * collecting the review lines to append and the net selection change per shot. A continuation
 * the switch supersedes is a selection change too, so Undo restores it with the rest.
 */
function planTakeSwitches(
  production: ProductionBundle,
  artifacts: Parameters<typeof applyTakeAcceptance>[1],
  selections: Selections,
  switches: readonly Extract<TimelineCommand, { kind: "switch-take" }>[],
  now: string,
  reviewedConform: boolean,
): { decisions: ReviewDecision[]; selections: Selections; changes: TimelineSelectionChange[] } {
  const decisions: ReviewDecision[] = [];
  const before = new Map<string, ShotSelection | null>();
  let current = selections;
  for (const command of switches) {
    let applied: ReturnType<typeof applyTakeAcceptance>;
    try {
      applied = applyTakeAcceptance(production, artifacts, current, {
        takeId: command.takeId,
        shotId: command.shotId,
        by: "user",
        at: now,
        reviewedConform,
      });
    } catch (error) {
      throw new TimelineCommandRefused(error instanceof Error ? error.message : String(error));
    }
    decisions.push(applied.decision);
    for (const shotId of new Set([...Object.keys(current), ...Object.keys(applied.selections)])) {
      if (!before.has(shotId) && !sameSelection(current[shotId], applied.selections[shotId])) {
        before.set(shotId, current[shotId] ?? null);
      }
    }
    current = applied.selections;
  }
  const changes: TimelineSelectionChange[] = [];
  for (const [shotId, previous] of before) {
    const after = current[shotId] ?? null;
    if (!sameSelection(previous, after)) changes.push({ shotId, before: previous, after });
  }
  return { decisions, selections: current, changes };
}

/** Both checks must see the same track identities, even before the first timeline write. */
function assemblyTimeline(production: ProductionBundle, artifacts: readonly ArtifactSidecar[]) {
  const seed = production.timeline?.status === "ready" ? production.timeline.timeline : seedFirstPictureTimeline(production);
  return migrateLegacyCut(seed, production, artifacts).timeline;
}

export async function assembleTimelineScene(store: WorldStore, productionId: string, sceneId: string,
  fence: { baseRevision: number | null; sourceFingerprint: string }, again = false, assemblyDigest?: string): Promise<{ dropped: string[] }> {
  const production = store.getBundle().productions.find(candidate => candidate.meta.id === productionId);
  if (!production) throw new TimelineCommandRefused("This production is no longer open");
  if (production.spine !== null) throw new TimelineCommandRefused("this production is cut to a song; open it on the timeline and place its shots there");
  const scene = production.scenes.find(candidate => candidate.id === sceneId);
  if (!scene) throw new TimelineCommandRefused(`${sceneId} is not a scene of this production`);
  const artifacts = store.getBundle().artifacts;
  const timeline = assemblyTimeline(production, artifacts);
  // A reviewed layout can also add missing readings to existing shots without a ripple.
  const plan = assemblyDigest && !again ? assembleSceneWithReads : assembleSceneCommands;
  const assembly = plan({ production, timeline, sceneId, artifacts, again });
  if ("refused" in assembly) throw new TimelineCommandRefused(assembly.refused);
  const changed = "The scene layout changed. Review the replacement again before applying it.";
  if (assemblyDigest && assemblyDigest !== sceneAssemblyDigest(production, timeline, sceneId, assembly)) {
    throw new TimelineCommandRefused(changed);
  }
  // Laid out again is still Arke's assembly, so the Cut's banner says what it did (SPEC-039 R-46).
  return applyTimelineCommand(store, productionId, { kind: "commands", commands: assembly.commands, ...fence,
    label: assemblyLabel(scene.title, again), notes: assembly.notes }, async current => {
    // An episode reorder changes the proposed ripple without editing the Cut.
    if (current.spine || storyTimelineFingerprint(current) !== fence.sourceFingerprint) {
      throw new TimelineCommandRefused("The story order changed. Check the scene’s neighbours before laying it out again.");
    }
    // The write gate may have waited behind a scene or media edit.
    if (assemblyDigest) {
      const artifacts = store.getBundle().artifacts;
      const timeline = assemblyTimeline(current, artifacts);
      const latest = plan({ production: current, timeline, sceneId, artifacts, again });
      if ("refused" in latest || assemblyDigest !== sceneAssemblyDigest(current, timeline, sceneId, latest)) {
        throw new TimelineCommandRefused(changed);
      }
      for (const command of latest.commands) {
        if (command.kind !== "place" || command.clip.source.kind !== "performance") continue;
        const source = command.clip.source;
        const read = current.performances.find(item => item.id === source.performanceId);
        if (!read || read.provenance.outputHash !== source.sourceHash) throw new TimelineCommandRefused(changed);
        await validateSelectedRead(store, current, read);
      }
    }
  });
}

/**
 * Materialise or update one production timeline under the world's existing atomic write gate.
 *
 * Returns what the legacy `cut.json` migration could not carry, when this write was the one that
 * folded it in (SPEC-037 R-30): named placements, never a count, so the caller can say them.
 */
export function applyTimelineCommand(
  store: WorldStore,
  productionId: string,
  write: TimelineWrite,
  validate?: (production: ProductionBundle) => Promise<void>,
): Promise<{ dropped: string[] }> {
  return writeTimeline(store, productionId, write, "suggestion", validate);
}

type CheckEditorBatch = (production: ProductionBundle, next: ProductionTimeline, selections: Selections, hash: string | null) => Promise<void>;

/**
 * Called only from the authenticated editor command route. This authority is chosen by the
 * transport owner, never from a command label, request id or model-provided flag (SPEC-053 R-26).
 */
export function applyHumanTimelineCommand(
  store: WorldStore,
  productionId: string,
  write: TimelineWrite,
  checkBatch?: CheckEditorBatch,
): Promise<{ dropped: string[] }> {
  return editorBatch(store, productionId, write, "human", checkBatch);
}

/** A checked return has no authority to release protections or record a
 * human acceptance. Its caller must verify both the live order and the edit. */
export function applyWorkingReturnBatch(store: WorldStore, productionId: string, write: TimelineWrite, checkBatch: CheckEditorBatch) {
  if (write.kind !== "commands" || !write.reviewedConform || !write.commands.some(c => c.kind === "switch-take")) {
    throw new TimelineCommandRefused("Check the returned picture before placing it.");
  }
  return editorBatch(store, productionId, write, "suggestion", checkBatch);
}

function editorBatch(store: WorldStore, productionId: string, write: TimelineWrite,
  authority: "human" | "suggestion", checkBatch?: CheckEditorBatch) {
  // Only the coordinator's reviewed return supplies both the derived
  // commands and a check of the resulting picture and sound. Keep arbitrary
  // editor placement of a performance refused, including a takeSound copy.
  const validate = write.kind === "commands" && write.reviewedConform && checkBatch
    ? async (production: ProductionBundle) => {
      for (const command of write.commands) {
        if (command.kind !== "place" || command.clip.source.kind !== "performance") continue;
        const source = command.clip.source;
        const read = production.performances.find(item => item.id === source.performanceId);
        if (!source.takeSound || !read || read.provenance.outputHash !== source.sourceHash) {
          throw new TimelineCommandRefused("Restore the selected recording before using take dialogue.");
        }
        await validateSelectedRead(store, production, read);
      }
    } : undefined;
  return writeTimeline(store, productionId, write, authority, validate, checkBatch);
}

async function writeTimeline(
  store: WorldStore,
  productionId: string,
  write: TimelineWrite,
  effectAuthority: "human" | "suggestion",
  validate?: (production: ProductionBundle) => Promise<void>,
  checkBatch?: CheckEditorBatch,
): Promise<{ dropped: string[] }> {
  const timelinePath = `productions/${productionId}/timeline.json`;
  const reviewsPath = `productions/${productionId}/reviews.jsonl`;
  const selectionsPath = `productions/${productionId}/selections.json`;
  const command: TimelineWrite =
    write.kind === "move-picture"
      ? {
          kind: "commands",
          commands: [{ kind: "move-adjacent", clipId: write.clipId, direction: write.direction }],
          baseRevision: write.baseRevision,
          sourceFingerprint: write.sourceFingerprint,
        }
      : write;

  const restore = command.kind === "undo" || command.kind === "redo" ? command.restoreReturn : undefined;
  return store.gateOp(async () => {
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
    if (!production) throw new TimelineCommandRefused(`production ${productionId} is not in this world`);

    if (!validate && command.kind === "commands" && command.commands.some(c => c.kind === "place" && c.clip.source.kind === "performance")) {
      throw new TimelineCommandRefused("Use the reviewed selected-performance placement action for exact dialogue.");
    }
    if (command.kind === "commands" && command.commands.some(c =>
      (c.kind === "choose-animatic-picture" && effectAuthority !== "human") ||
      (c.kind === "place" && c.clip.source.kind === "shot" && (c.clip.source.animaticBlockoutId || c.clip.source.finalStillId)))) {
      throw new TimelineCommandRefused("Choose the drawing, final still or blockout in the Cut’s Animatic inspector.");
    }
    await validate?.(production);
    const raw = await readOptional(store, timelinePath);
    if (restore && (effectAuthority !== "human" || command.kind !== "undo" || raw === null ||
      production.timeline?.status !== "ready" || production.timeline.hash !== restore.timelineHash || sha256(raw) !== restore.timelineHash)) {
      throw new TimelineCommandRefused("The return, selection or latest Cut edit changed. Review it again before restoring.");
    }
    let dropped: string[] = [];

    let current: ProductionTimeline;
    if (raw === null) {
      if (command.kind !== "commands" || command.baseRevision !== null) {
        throw new TimelineCommandRefused("the timeline has not been materialised yet");
      }
      const spine = production.spine;
      if (spine !== null) {
        /*
         * The first music-timed assembly (SPEC-037 R-13, R-32): the anchors as they stand,
         * against the master as measured. The measurement recorded when the track was assigned
         * is the one answer to how long the song is; without it there is no first assembly.
         */
        const master = resolveProductionArtifact(store.getBundle().artifacts, spine.trackArtifactId, productionId);
        if (!master.ok) throw new TimelineCommandRefused(`Master track cites ${master.reason}`);
        const measured = master.artifact.mediaInfo?.durationSec ?? null;
        if (measured === null) throw new TimelineCommandRefused("measure the master track before editing a music-timed timeline");
        if (spineTimelineFingerprint(production, spine, measured) !== command.sourceFingerprint) {
          throw new TimelineCommandRefused("the spine changed while this edit was being made");
        }
        current = seedSpinePictureTimeline(production, spine, measured);
      } else {
        const fingerprint = storyTimelineFingerprint(production);
        if (fingerprint !== command.sourceFingerprint) {
          throw new TimelineCommandRefused("the story order changed while this move was being made");
        }
        // The first state is empty (decided 2026-09-02): Arke's assembly or a person's own
        // placements fill it, so the story guides the order without writing the cut itself. A
        // production already cut in `cut.json` keeps the story seed its placements anchor to.
        current = seedFirstPictureTimeline(production);
      }
    } else {
      try {
        current = ProductionTimelineSchema.parse(JSON.parse(raw));
      } catch (error) {
        throw new TimelineCommandRefused(
          `timeline.json is invalid: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (command.baseRevision !== current.revision) {
        throw new TimelineCommandRefused(
          `the timeline moved from revision ${command.baseRevision ?? "none"} to ${current.revision} while this edit was being made`,
        );
      }
    }
    /*
     * The legacy placements fold into typed tracks with the first write that reaches a record
     * that has not yet absorbed them (SPEC-037 R-30, R-31): the first materialisation, or the
     * first command against a first-slice timeline. It lands in the same commit as the command,
     * as part of the base the command applies to rather than as a history entry of its own —
     * nobody chose it, so nobody undoes it — and from then on `cut.json` has no writer.
     */
    if (current.migratedCut !== true) {
      const migrated = migrateLegacyCut(current, production, store.getBundle().artifacts);
      current = migrated.timeline;
      dropped = migrated.dropped;
    }

    // Rebuild the reviewed inverse from the saved Cut. The intermediate
    // master mix is never published on its own.
    let soundUndos: TimelineChangeHistoryEntry[] = [];
    if (restore) {
      const plan = returnRestoration({ ...production, timeline: { status: "ready", hash: restore.timelineHash, timeline: current } },
        restore.takeId, restore.shotId);
      if (!plan) throw new TimelineCommandRefused("The return or latest Cut edit changed. Review it again before restoring.");
      for (const { source } of plan.dialogue) {
        const read = production.performances.find(item => item.id === source.performanceId);
        if (!read || read.provenance.outputHash !== source.sourceHash) throw new TimelineCommandRefused("Restore the original master first.");
        await validateSelectedRead(store, production, read);
      }
      current = plan.pictureUndo;
      soundUndos = plan.soundUndos;
    }

    const files: CommitFileInput[] = [];
    let next: ProductionTimeline;
    try {
      if (command.kind === "commands" && command.commands.length === 0) {
        /*
         * Materialise as it stands (SPEC-037 R-13): the first music-timed assembly opens on the
         * timeline before anyone edits it, so the spine stops ordering the picture from here
         * on. Against a saved record the same batch would change nothing, and says so.
         */
        if (raw !== null) throw new TimelineCommandRefused("an empty batch changes nothing");
        next = current;
      } else if (command.kind === "commands") {
        const switches = command.commands.filter(
          (candidate): candidate is Extract<TimelineCommand, { kind: "switch-take" }> => candidate.kind === "switch-take",
        );
        const clipCommands = command.commands.filter(
          (candidate): candidate is TimelineClipCommand => candidate.kind !== "switch-take",
        );
        let selectionChanges: TimelineSelectionChange[] = [];
        // Trim bounds follow the take this batch commits, not the one it replaces: a switch to a
        // shorter take and a tail trim in one batch must be judged against the shorter source.
        let boundedBy: ProductionBundle = production;
        // Accepting or trimming a take does not advance the timeline revision. Resolve a
        // detachment from selections read under this gate, never from a renderer snapshot.
        const pictures = clipCommands.filter(edit => edit.kind === "choose-animatic-picture");
        if (pictures.length || clipCommands.some(edit => edit.kind === "detach-audio")) {
          const selectionsRaw = await readOptional(store, selectionsPath);
          boundedBy = { ...production, selections: SelectionsSchema.parse(JSON.parse(selectionsRaw ?? "{}")) };
          const rehearsal = pictures.find(item => item.setAside)?.setAside;
          if (rehearsal) {
            const clipIds = pictures.map(item => item.clipId);
            if (pictures.length !== command.commands.length || new Set(clipIds).size !== clipIds.length ||
              pictures.some(item => item.setAside?.sceneId !== rehearsal.sceneId) ||
              !raw || production.timeline?.status !== "ready" || production.timeline.hash !== sha256(raw)) {
              throw new TimelineCommandRefused("Review each shot once in the same saved scene before changing its picture.");
            }
            const plans = await checkedRehearsals(store, boundedBy, rehearsal.sceneId, clipIds);
            if (canonical(plans.map(plan => plan.command)) !== canonical(pictures)) {
              throw new TimelineCommandRefused("The take, drawing or edit changed. Review the shot again.");
            }
            // One history entry restores all original takes and trims. Keep their reviews.
            selectionChanges = plans.map(plan => plan.change);
            boundedBy = { ...boundedBy, selections: applySelectionChanges(boundedBy.selections, selectionChanges) };
            files.push(fileFor(selectionsPath, selectionsRaw, JSON.stringify(boundedBy.selections, null, 2) + "\n"));
          }
        }
        const reviewedConform = switches.length > 0 && !!checkBatch && command.reviewedConform === true;
        if (switches.length > 0) {
          const reviewsRaw = await readOptional(store, reviewsPath);
          const selectionsRaw = await readOptional(store, selectionsPath);
          const planned = planTakeSwitches(
            production,
            store.getBundle().artifacts,
            JSON.parse(selectionsRaw ?? "{}") as Selections,
            switches,
            store.now(),
            reviewedConform,
          );
          // A conform already verifies this file and the retained approval in checkBatch.
          if (!reviewedConform) {
            const refusal = await returnSelectionRefusal(store, production, switches.map(item => item.takeId));
            if (refusal) throw new TimelineCommandRefused(refusal);
          }
          selectionChanges = planned.changes;
          boundedBy = { ...production, selections: planned.selections };
          if (effectAuthority === "human" || !reviewedConform) {
            files.push(fileFor(reviewsPath, reviewsRaw, (reviewsRaw ?? "") + planned.decisions.map((decision) => JSON.stringify(decision)).join("\n") + "\n"));
          }
          files.push(fileFor(selectionsPath, selectionsRaw, JSON.stringify(planned.selections, null, 2) + "\n"));
        }
        const label =
          command.label ??
          (command.commands.length === 1 ? describeTimelineCommand(command.commands[0]!) : `${command.commands.length} edits`);
        refuseUnrenderablePlacements(clipCommands, current, boundedBy, store.getBundle().artifacts);
        refuseUnknownLibraryItems(clipCommands, boundedBy, store.getBundle().artifacts);
        next = applyTimelineCommands(current, clipCommands, {
          effectAuthority,
          reviewedConform,
          label,
          selections: selectionChanges,
          sourceLength: sourceLengthFramesFor(boundedBy, store.getBundle().artifacts),
          sources: { production: boundedBy, artifacts: store.getBundle().artifacts },
          ...(command.requestId !== undefined ? { requestId: command.requestId } : {}),
          ...(command.notes !== undefined ? { notes: command.notes } : {}),
        });
        // Filing a new movie or changing the drawing need not move the Cut's revision.
        if (pictures.length) {
          const { choices } = animaticPictures(boundedBy, store.getBundle().artifacts, next);
          for (const edit of pictures) {
            const choice = choices.get(edit.clipId);
            if (choice?.drawingId !== edit.drawingId || choice.blockoutId !== edit.blockoutId ||
              (edit.picture === "still" && !choice.finalStill)) {
              throw new TimelineCommandRefused("The rehearsal pictures changed. Check the shot and choose again.");
            }
          }
        }
        refuseUnknownEffectAudioBindings(current, next, boundedBy, store.getBundle().artifacts);
        refuseUnsupportedEffectRender(next, boundedBy, store.getBundle().artifacts);
        // Laid out, not painted, at the size the film is delivered at: the painter's own words
        // refuse new or changed text before anything is written (SPEC-065 R-21). Undo and Redo
        // below are never asked, since they restore what was once accepted.
        refuseUnpaintableText(current, next, PRESETS[defaultExportPreset(boundedBy.meta)]);
        await checkBatch?.(production, next, boundedBy.selections, raw === null ? null : sha256(raw));
      } else {
        const entry = current.history[command.kind].at(-1);
        if (entry === undefined) throw new TimelineCommandRefused(`timeline has nothing to ${command.kind}`);
        next = command.kind === "undo" ? undoTimelineHistory(current) : redoTimelineHistory(current);
        // Generic approval cannot inverse protected authoring or release its rules (SPEC-053/055).
        if (effectAuthority !== "human" && [current, next].some(value => timelineCarriesEffects(value) || timelineCarriesTransitions(value) || timelineCarriesPictureAppearance(value))) {
          throw new TimelineCommandRefused("Use the editor's Undo or Redo for effects, transitions or picture appearance.");
        }
        /*
         * An accepted request whose revision is undone stays accepted and says so (SPEC-039
         * R-36), durably: the redo stack is transient — the next edit clears it — so the mark
         * lives on the record, in the same commit as the history move (round eight).
         */
        const requests = [...soundUndos, entry].flatMap(item => item.kind === "change" && item.requestId !== undefined
          ? [{ requestId: item.requestId, digest: sha256(canonical(item)).slice("sha256:".length) }] : []);
        if (requests.length) {
          const { raw: requestsRaw, file } = await readRequestFile(store, productionId);
          let marked = file;
          for (const { requestId, digest } of requests) marked = markEditorRequestHistory(marked, requestId, digest, command.kind, store.now());
          if (marked !== file) files.push(requestFileInput(productionId, requestsRaw, marked));
        }
        // Undo and Redo move the selection. Prior review decisions stay on file (R-17).
        const changes = historySelectionChanges(entry, command.kind);
        if (changes.length > 0) {
          const selectionsRaw = await readOptional(store, selectionsPath);
          const live = JSON.parse(selectionsRaw ?? "{}") as Selections;
          const replay: string[] = [];
          // A rehearsal sets aside every take in the batch. A take switch can also
          // clear a dependent selection, but it always selects a take somewhere.
          if (command.kind === "redo" && changes.every(change => change.before?.acceptedTakeId &&
            change.after?.acceptedTakeId === null && change.after.startFrameArtifactId)) {
            const scene = production.scenes.find(item => orderedShots(item).some(shot => shot.id === changes[0]!.shotId));
            if (!scene) throw new TimelineCommandRefused("Check the scene on Picture before rehearsing.");
            const clips = basePictureTrack(current)?.clips;
            const clipIds = changes.map(change => {
              const clip = clips?.find(item => item.source.kind === "shot" && item.source.shotId === change.shotId);
              if (!clip) throw new TimelineCommandRefused("Check the shot on Picture before rehearsing.");
              return clip.id;
            });
            const plans = await checkedRehearsals(store, { ...production, selections: live }, scene.id, clipIds);
            if (plans.some((plan, i) => !sameSelection(plan.change.after, changes[i]!.after))) {
              throw new TimelineCommandRefused("Review the drawing again.");
            }
          }
          // The timeline revision fences the timeline; the selection has other writers
          // (accept-take, set-trim) that leave the revision alone. A switch undone over a
          // selection somebody has since changed would silently discard their choice, so each
          // shot must still read as the entry recorded it before anything is written.
          for (const change of changes) {
            // Undo still restores the prior selection. Redo cannot reinstate
            // a returned picture whose watched exception was reopened.
            const id = change.after?.acceptedTakeId;
            if (command.kind === "redo" && id && id !== change.before?.acceptedTakeId) {
              const take = production.takes.find(item => item.id === id);
              const hold = take && returnPictureHold(production, take);
              if (hold) throw new TimelineCommandRefused(hold);
              replay.push(id);
            }
            if (!sameSelection(live[change.shotId], change.before)) {
              throw new TimelineCommandRefused(
                `shot ${change.shotId}'s selection changed since this take switch was made; ${command.kind} would discard that choice`,
              );
            }
          }
          if (replay.length) {
            const refusal = await returnSelectionRefusal(store, production, replay);
            if (refusal) throw new TimelineCommandRefused(refusal);
          }
          const selections = applySelectionChanges(live, changes);
          files.push(fileFor(selectionsPath, selectionsRaw, JSON.stringify(selections, null, 2) + "\n"));
          // A director can reject one segment while restoring the whole placement.
          // Append once with the inverse, never on an ordinary Undo or Redo.
          if (restore?.citation) {
            const { takeId, shotId, citation } = restore;
            const take = production.takes.find(item => item.id === takeId);
            if (!take || !Object.hasOwn(take.provenance.sheets, citation.sheet)) {
              throw new TimelineCommandRefused("Choose a sheet used by this take.");
            }
            const decision = takeRejection(store.now(), { takeId, shotId, citation, by: "user" });
            const rawReviews = await readOptional(store, reviewsPath);
            files.push(fileFor(reviewsPath, rawReviews, (rawReviews ?? "") + JSON.stringify(decision) + "\n"));
          }
        }
      }
    } catch (error) {
      if (error instanceof TimelineOperationRefused) throw new TimelineCommandRefused(error.reason);
      throw error;
    }
    ProductionTimelineSchema.parse(next);

    const historyEntry = command.kind === "undo" || command.kind === "redo" ? current.history[command.kind].at(-1) : null;
    const historyDigest = historyEntry ? sha256(canonical(soundUndos.length ? [...soundUndos, historyEntry] : historyEntry)) : undefined;
    if ((command.kind === "undo" || command.kind === "redo") && command.expectedEntryDigest && command.expectedEntryDigest !== historyDigest) {
      throw new TimelineCommandRefused("the approved history entry changed; prepare a fresh inverse");
    }

    await store.commitUnserialised({
      kind: "timeline-command",
      // Keep the exact inverse identity in the durable change journal, after preparation cleanup.
      source: command.requestId && historyDigest ? `${command.kind}:${historyDigest}` : command.kind,
      ...(command.requestId ? { requestId: command.requestId } : {}),
      // A build that does not understand timeline authority must refuse this world rather than
      // export the old derived order. The boundary lands atomically with first materialisation.
      raiseSchemaVersion: 5,
      files: [fileFor(timelinePath, raw, `${JSON.stringify(next, null, 2)}\n`), ...files, ...(command.kind === "commands" ? (command.attach ?? []) : [])],
    });
    return { dropped };
  }, restore || checkBatch ? () => null : undefined);
}

/**
 * Refuse a placement the world could not render (round seven): a source that is not in this
 * world, or one with no picture or sound for the track it lands on. The command layer checks
 * the shape; this is the check against the bundle, run before anything is written, so a
 * timeline never commits a clip every render would then refuse whole.
 */
/**
 * A Library item names something this world has (SPEC-039 R-8): a well-formed id for a shot or
 * artifact that does not exist would persist, count against the limit and sit in Undo with no
 * row to show for it.
 */
export function refuseUnknownLibraryItems(
  commands: readonly TimelineCommand[],
  production: ProductionBundle,
  artifacts: ReadonlyArray<{ id: string; production?: string | null }>,
): void {
  const shots = new Set(production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => shot.id)));
  for (const command of commands) {
    if (command.kind !== "add-to-library") continue;
    for (const item of command.items) {
      if (item.kind === "shot" && !shots.has(item.shotId)) throw new TimelineCommandRefused(`the library cannot hold ${item.shotId}: this production has no such shot`);
      if (item.kind === "artifact") {
        const resolved = resolveProductionArtifact(artifacts, item.artifactId, production.meta.id);
        if (!resolved.ok) throw new TimelineCommandRefused(`the library cannot hold ${resolved.reason}`);
      }
    }
  }
}

export function refuseUnrenderablePlacements(
  commands: readonly TimelineCommand[],
  timeline: Pick<ProductionTimeline, "tracks">,
  production: ProductionBundle,
  artifacts: ReadonlyArray<{ id: string; kind: string; file: string; production?: string | null; mediaInfo?: { hasAudio: boolean; durationSec: number } }>,
): void {
  const kinds = new Map(timeline.tracks.map((track) => [track.id, track.kind] as const));
  const sources = new Map(timeline.tracks.flatMap(track => track.clips.map(clip => [clip.id, clip.source] as const)));
  const takesById = new Map(production.takes.map((take) => [take.id, take] as const));
  const refuse = (reason: string): never => {
    throw new TimelineCommandRefused(reason);
  };
  for (const command of commands) {
    if (command.kind === "add-track") kinds.set(command.trackId, command.trackKind);
    if (command.kind === "add-subtitle-track") kinds.set(command.trackId, "subtitle");
    if (command.kind === "duplicate" || command.kind === "split") {
      const source = sources.get(command.clipId);
      if (source?.kind === "artifact") {
        const resolved = resolveProductionArtifact(artifacts, source.artifactId, production.meta.id);
        if (!resolved.ok) refuse(`${command.clipId} cites ${resolved.reason}`);
      }
      if (source) sources.set(command.newClipId, source);
    }
    // Accept applies against live sources and would refuse this; a request says so before its card is staged.
    if (command.kind === "picture-motion" && command.motion) {
      const source = sources.get(command.clipId);
      // Text is drawn into a still and moves as one (SPEC-065 R-17).
      const still = source?.kind === "text" || source?.kind === "artifact" && artifacts.some(artifact => artifact.id === source.artifactId && (artifact.kind === "image" || artifact.kind === "board"));
      if (source && !still) refuse("Motion needs a still image");
    }
    // The same for speed and direction (SPEC-037 R-36): a still or a title has no frames to re-time.
    if (command.kind === "set-clip-speed" || command.kind === "set-clip-reverse") {
      const source = sources.get(command.clipId);
      if (source?.kind === "text") refuse("Text has no speed");
      if (source?.kind === "artifact" && artifacts.some(artifact => artifact.id === source.artifactId && artifact.kind !== "video")) refuse("Speed and direction need a video");
    }
    // And for a loop (SPEC-038 R-105): a sound file comes round at its measured end, and one never measured has none.
    if (command.kind === "set-clip-loop" && command.loop) {
      const source = sources.get(command.clipId);
      const lengthSec = source?.kind === "artifact" ? artifacts.find(artifact => artifact.id === source.artifactId)?.mediaInfo?.durationSec : undefined;
      if (source?.kind === "artifact" && artifacts.some(artifact => artifact.id === source.artifactId && artifact.kind === "audio") && !(lengthSec !== undefined && lengthSec > 0)) {
        refuse("This sound's length is not measured, so it cannot loop");
      }
    }
    // A room's beds are held to what a placed sound clip is (SPEC-038 R-64): a file this production may use, that carries sound.
    if (command.kind === "lay-room") {
      for (const bed of command.sources) {
        const resolved = resolveProductionArtifact(artifacts, bed.artifactId, production.meta.id);
        if (!resolved.ok) refuse(`${bed.label} cites ${resolved.reason}`);
        else if (!(resolved.artifact.kind === "audio" || (resolved.artifact.kind === "video" && resolved.artifact.mediaInfo?.hasAudio === true))) refuse(`${bed.label} cites ${resolved.artifact.file}, which is not known to carry sound`);
      }
      for (const id of command.trackIds) if (!kinds.has(id)) kinds.set(id, "ambience");
    }
    if (command.kind !== "place") continue;
    sources.set(command.clip.id, command.clip.source);
    const kind = kinds.get(command.trackId);
    const audio = kind !== undefined && AUDIO_TRACK_KINDS.has(kind);
    const source = command.clip.source;
    if (source.kind === "artifact") {
      const resolved = resolveProductionArtifact(artifacts, source.artifactId, production.meta.id);
      if (!resolved.ok) throw new TimelineCommandRefused(`${command.clip.id} cites ${resolved.reason}`);
      const artifact = resolved.artifact;
      const carriesSound = artifact.kind === "audio" || (artifact.kind === "video" && artifact.mediaInfo?.hasAudio === true);
      const carriesPicture = artifact.kind === "image" || artifact.kind === "board" || artifact.kind === "video";
      if (audio && !carriesSound) refuse(`${command.clip.id} cites ${artifact.file}, which is not known to carry sound`);
      if (!audio && kind !== "subtitle" && !carriesPicture) refuse(`${command.clip.id} cites ${artifact.file}, which is ${artifact.kind} and has no picture`);
      if ((command.clip.speed !== undefined || command.clip.reverse !== undefined) && artifact.kind !== "video") refuse("Speed and direction need a video");
    } else if (source.kind === "take") {
      const take = takesById.get(source.takeId);
      const segment = take?.segment;
      const media = take === undefined ? undefined : segment === undefined ? take.media : takesById.get(segment.passTakeId)?.media;
      if (media === undefined) refuse(`${command.clip.id} cites take ${source.takeId}, which has no media`);
    } else if (source.kind === "performance") {
      const performance = production.performances.find(p => p.id === source.performanceId);
      if (!audio || !performance || performance.target.shotId !== source.shotId || performance.provenance.outputHash !== source.sourceHash) refuse(`${command.clip.id}: choose an existing immutable performance for this dialogue shot`);
    } else if (source.kind === "text") {
      // Text needs nothing from the world but its typeface, which the painter checks after the
      // reducer has stored the words (SPEC-065 R-2, R-7); only the track can be wrong here.
      if (kind !== undefined && kind !== "picture") refuse("Text belongs on a Picture track");
    } else if (!production.scenes.some((scene) => orderedShots(scene).some((shot) => shot.id === source.shotId))) {
      refuse(`${command.clip.id} cites shot ${source.shotId}, which is not in the story`);
    }
  }
}

/** True once the timeline owns every placement, so a legacy `cut.json` write must refuse (R-30). */
export function placementsLiveOnTimeline(production: ProductionBundle): boolean {
  return production.timeline?.status === "ready" && production.timeline.timeline.migratedCut === true;
}
