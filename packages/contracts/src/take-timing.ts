import { sceneSetUps } from "./arke-score.js";
import type { ArtifactSidecar } from "./artifact.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { defaultExportPreset } from "./cut.js";
import { soundFrames } from "./dialogue-timing.js";
import type { EffectRenderProjection } from "./editor-effect-render-plan.js";
import { sceneUnderLook } from "./production-look.js";
import { happyWanDuration, happyWanGuideIssue } from "./take-request.js";
import { productionAspect, productionShape } from "./production-shape.js";
import { buildAnimaticWithSlots, timelineUsesCompositor, windowPlan, type RenderPlan } from "./render-plan.js";
import { linearizeSceneFlow } from "./scene-flow.js";
import { applyTimelineCommands, AUDIO_TRACK_KINDS, basePictureTrack, holdDialogueStart, newAudioTrack, orderedTrackClips, sceneStretches, sourceLengthFramesFor,
  TimelineOperationRefused, type TimelineClip, type TimelineClipCommand } from "./timeline.js";
import { productionFrameRate } from "./world.js";
import { whereaboutsIn, whereaboutsMoved } from "./whereabouts.js";

interface Slot {
  clipId: string;
  shotId: string;
  number: number;
  title: string;
  setUp: string;
  /** Half-open bounds on the film clock, including any preceding scenes. */
  startFrame: number;
  endFrame: number;
  path: string;
  sourceId: string;
  sourceInSec: number;
  still: boolean;
  finalStill?: true;
}

interface Source {
  kind: "artifact" | "take" | "performance";
  id: string;
  path: string;
  hash: string | null;
  sampleRateHz: number | null;
  separated?: "effects" | "room";
}

/** A detached reading of the saved edit, never an approval or authority to send media. */
export interface AnimaticRange {
  readonly productionId: string;
  readonly sceneId: string;
  readonly sceneVersion: number;
  readonly aspect: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly slots: readonly Readonly<Slot>[];
  readonly sources: readonly Readonly<Source>[];
  readonly cues: Readonly<Record<string, { label: string; sourceId: string | undefined }>>;
  readonly plan: RenderPlan;
}

/** Compare the two sides of actual cuts. The director can reorder Picture,
 * split a clip, or run one uninterrupted piece of footage across two shots. */
export function animaticContinuity(production: ProductionBundle, range: AnimaticRange) {
  const scene = production.scenes.find(item => item.id === range.sceneId);
  if (!scene) return [];
  const flow = linearizeSceneFlow(scene);
  if (flow.kind !== "linear") return [];
  const notes = new Map(flow.shots.map(({ shot }) => [shot.id, shot.whereabouts]));
  return range.slots.flatMap((after, index) => {
    const before = range.slots[index - 1];
    if (!before || before.shotId === after.shotId || before.endFrame !== after.startFrame) return [];
    const opening = notes.get(after.shotId);
    if (opening?.jump || !opening?.opens) return [];
    const sourceEnd = before.sourceInSec + (before.endFrame - before.startFrame) / range.plan.frameRate;
    if (!before.still && !after.still && before.path === after.path && Math.abs(sourceEnd - after.sourceInSec) < 1e-6) return [];
    const { moved } = whereaboutsMoved(whereaboutsIn(notes.get(before.shotId)?.ends), whereaboutsIn(opening.opens));
    return moved.length ? [{ before, after, moved }] : [];
  });
}

// R-20, R-36. Follow the actual mix after mute, solo and range trimming.
// A track label is editorial metadata. It does not alter the approved sound.
export function temporaryAudio(production: ProductionBundle, plan: RenderPlan) {
  if (production.timeline?.status !== "ready") return [];
  const tracks = new Map<string, string>();
  for (const track of production.timeline.timeline.tracks) {
    if (track.temporary) for (const clip of track.clips) tracks.set(clip.id, track.name);
  }
  if (!tracks.size) return [];
  return plan.audio.flatMap(cue => {
    if (!cue.clipId) return [];
    const name = tracks.get(cue.clipId);
    if (!name) return [];
    const { start, end } = soundFrames(cue, plan.frameRate, plan.range.startSec);
    return [{ name, clipId: cue.clipId, startFrame: start, endFrame: end }];
  }).sort((a, b) => a.startFrame - b.startFrame);
}

/** An imported mix can share Dialogue with the rest of the episode. Only
 * move a whole, independent clip. The rendered cue alone is windowed. */
export function sceneDialogueGuides(production: ProductionBundle, range: AnimaticRange, artifacts: readonly ArtifactSidecar[]) {
  if (production.timeline?.status !== "ready" || range.productionId !== production.meta.id) return [];
  const { timeline } = production.timeline;
  const audible = new Set(range.plan.audio.filter(item => item.role === "dialogue").map(item => item.clipId));
  const linked = new Set(timeline.tracks.flatMap(track => track.clips.flatMap(clip => [clip.linkedClipId, clip.performanceSourceClipId])));
  return timeline.tracks.flatMap(track => {
    if (!AUDIO_TRACK_KINDS.has(track.kind) || track.muted || track.rides?.length) return [];
    return track.clips.flatMap(clip => {
      const { source, startFrame, durationFrames } = clip;
      if (source.kind !== "artifact" || !audible.has(clip.id) || range.cues[clip.id]?.sourceId !== source.artifactId ||
        clip.anchor || clip.linkedClipId || clip.performanceSourceClipId || linked.has(clip.id) || startFrame < range.startFrame ||
        startFrame + durationFrames > range.endFrame) return [];
      const file = artifacts.find(item => item.id === source.artifactId);
      if (file?.kind !== "audio" || file.origin.by !== "user") return [];
      const added = newAudioTrack(timeline);
      return [{ clip, track: track.name, revision: timeline.revision,
        // Undo records one track per clip ID. Preserve the file, trims and
        // mix settings under a fresh placement on the muted track.
        commands(id: TimelineClip["id"]): TimelineClipCommand[] {
          return [
            { ...added, name: "Guide · " + source.label },
            { kind: "set-track", trackId: added.trackId, muted: true, levelDb: track.levelDb, ducks: track.ducks, temporary: track.temporary },
            { kind: "delete", clipId: clip.id },
            { kind: "place", trackId: added.trackId, clip: { ...clip, id, role: "dialogue" } },
          ];
        } }];
    });
  });
}

/** R-11. Audition the dry source of a muted dialogue guide, within its
 * saved trim. No track mix or speech separation is applied to the copy. */
export function mutedDialogueGuides(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], sceneId: string) {
  const shape = productionShape(production.meta);
  if (shape.medium !== "video" || (shape.kind !== "film" && shape.kind !== "series") || production.spine ||
    production.timeline?.status !== "ready") return [];
  const { timeline } = production.timeline;
  const scene = sceneStretches(production, timeline).get(sceneId);
  if (!scene || timeline.frameRate !== productionFrameRate(production.meta)) return [];
  return timeline.tracks.flatMap(track => !track.muted || !AUDIO_TRACK_KINDS.has(track.kind) ? [] :
    track.clips.flatMap(clip => {
      const { source, startFrame, durationFrames, sourceInFrames } = clip;
      if (clip.role !== "dialogue" || source.kind !== "artifact" || clip.linkedClipId || clip.performanceSourceClipId ||
        clip.loop || clip.speed || clip.reverse || clip.anchor || startFrame < scene.startFrame ||
        startFrame + durationFrames > scene.endFrame) return [];
      const file = artifacts.find(item => item.id === source.artifactId);
      if (file?.kind !== "audio" || file.origin.by !== "user" || file.retiredAt || !file.mediaInfo?.hasAudio ||
        artifacts.some(item => item.supersedes === file.id)) return [];
      const inSec = sourceInFrames / timeline.frameRate;
      const outSec = Math.min(file.mediaInfo.durationSec, (sourceInFrames + durationFrames) / timeline.frameRate);
      return outSec > inSec ? [{ clipId: clip.id, revision: timeline.revision, file, label: source.label, inSec, outSec }] : [];
    }));
}

type Refusal = { ok: false; reason: string };
type PictureGap = { shotId: string; number: number; startFrame: number; endFrame: number; repair: string; replacementClipId?: string; canDraw?: boolean };
type IncompleteLayout = {
  unplaced: { shotId: string; number: number }[];
  gaps: { startFrame: number; endFrame: number }[];
};
const refuse = (reason: string): Refusal => ({ ok: false, reason });

// The compositor keeps the entire film on its original clock. A scene owns only
// the layers that reach it, including the extended edges of a crossfade.
export function animaticLayers(plan: EffectRenderProjection): EffectRenderProjection {
  const { startFrame, endFrame } = plan;
  const pictureLayers = plan.pictureLayers.filter(p => p.startFrame < endFrame && p.endFrame > startFrame);
  const effectLayers = plan.effectLayers.filter(({ effect }) =>
    effect.startFrame < endFrame && effect.startFrame + effect.durationFrames > startFrame);
  const ids = new Set(effectLayers.map(layer => layer.effect.id));
  return { ...plan, pictureLayers, effectLayers, issues: plan.issues.filter(issue => ids.has(issue.effectId)) };
}

// Pin only identities used by this range. A missing measurement stays unknown, including
// for older accepted footage. A path by itself is never proof of identical bytes.
function sourcesFor(plan: RenderPlan, production: ProductionBundle, artifacts: readonly ArtifactSidecar[]): Source[] {
  const paths = new Set([...plan.audio, ...plan.overlays].map(item => item.path));
  for (const item of plan.items) if ("path" in item) paths.add(item.path);
  for (const layer of plan.effectRender?.pictureLayers ?? []) if (layer.path) paths.add(layer.path);
  const sources: Source[] = [];
  for (const item of artifacts) {
    if (item.production && item.production !== production.meta.id) continue;
    const path = `artifacts/${item.file}`;
    if (paths.has(path)) sources.push({ kind: "artifact", id: item.id, path, hash: item.hash,
      sampleRateHz: item.mediaInfo?.audioSampleRateHz ?? null });
  }
  const root = `productions/${production.meta.id}`;
  for (const take of production.takes) {
    const path = `${root}/takes/${take.id}/${take.media}`;
    const info = production.takeMediaInfo[take.id];
    if (paths.has(path)) sources.push({ kind: "take", id: take.id, path, hash: info?.sourceHash ?? null,
      sampleRateHz: info?.mediaInfo.audioSampleRateHz ?? null });
  }
  for (const read of production.performances) {
    const path = `${root}/performances/${read.id}/${read.file}`;
    if (paths.has(path)) sources.push({ kind: "performance", id: read.id, path, hash: read.provenance.outputHash,
      sampleRateHz: read.provenance.outputTechnical.sampleRateHz });
  }
  return sources;
}

/** SPEC-069 R-21. Refuse ambiguous coverage here without changing what the Cut can play. */
export function captureAnimaticRange(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], sceneId: string):
  { ok: true; range: AnimaticRange } | (Refusal & {
    pictureGaps?: PictureGap[]; layout?: IncompleteLayout; temporary?: ReturnType<typeof temporaryAudio>;
  }) {
  const state = production.timeline;
  if (production.spine || state?.status !== "ready") return refuse("Lay out this scene on the film timeline first.");
  const timeline = state.timeline;
  if (timeline.frameRate !== productionFrameRate(production.meta)) return refuse("Check the saved Cut’s frame rate.");
  const scene = production.scenes.find(item => item.id === sceneId);
  const stretch = sceneStretches(production, timeline).get(sceneId);
  const base = basePictureTrack(timeline);
  if (!scene || !stretch || !base || base.muted) return refuse("This scene needs a visible Picture track.");
  const flow = linearizeSceneFlow(scene);
  if (flow.kind === "invalid") return refuse("Resolve this scene’s shot order first.");
  const shots = flow.shots.map(item => item.shot);
  const byId = new Map(shots.map(shot => [shot.id, shot]));
  const { setUpOf } = sceneSetUps(shots, sceneUnderLook(scene, production.meta.look).defaults, scene.score?.setUps);
  const { startFrame, endFrame } = stretch;
  // A crossing line can prevent a preview precisely when the director
  // needs to find a hole in Picture. Read the saved placements first.
  const placements = [];
  const gaps: IncompleteLayout["gaps"] = [];
  const owned = new Set(stretch.clipIds);
  let next = startFrame;
  for (const clip of orderedTrackClips(base)) {
    const end = clip.startFrame + clip.durationFrames;
    if (end <= startFrame || clip.startFrame >= endFrame) continue;
    const shot = clip.source.kind === "shot" && byId.get(clip.source.shotId);
    if (!shot || !owned.has(clip.id) || clip.startFrame < next || end > endFrame) {
      return refuse("Take timing needs consecutive shot clips from this scene on Picture.");
    }
    if (clip.startFrame > next) gaps.push({ startFrame: next, endFrame: clip.startFrame });
    placements.push({ clip, shot, end });
    next = end;
  }
  // Never assign a gap to an unplaced shot by position.
  const placed = new Set(placements.map(item => item.shot.id));
  const unplaced = shots.filter(shot => !placed.has(shot.id)).map(shot => ({ shotId: shot.id, number: shot.number }));
  const layout = unplaced.length || gaps.length ? { unplaced, gaps } : undefined;
  const preview = buildAnimaticWithSlots({ production, artifacts, timeline: state, scope: { kind: "range", startFrame, endFrame },
    preset: timelineUsesCompositor(timeline) ? defaultExportPreset(production.meta) : "review-cut" });
  if (!preview.ok) return layout ? { ok: false, reason: preview.reason, layout } : preview;
  if (preview.plan.effectRender) preview.plan.effectRender = animaticLayers(preview.plan.effectRender);
  const sources = sourcesFor(preview.plan, production, artifacts);
  // The same file can be filed twice. Follow the selected record, never the first
  // catalogue entry with the same path. Take and performance paths include the ID.
  const resolve = (path: string, artifactId?: string | null) => {
    const matches = sources.filter(source => source.path === path &&
      (source.kind !== "artifact" || !artifactId || source.id === artifactId));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const clips = new Map<string, TimelineClip>(timeline.tracks.flatMap(track => track.clips.map(clip => [clip.id, clip] as const)));
  const cues: Record<string, { label: string; sourceId: string | undefined }> = {};
  for (const item of preview.plan.audio) {
    const clip = item.clipId && clips.get(item.clipId);
    if (!clip) continue;
    const source = resolve(item.path, clip.source.kind === "artifact" ? clip.source.artifactId : undefined);
    cues[clip.id] = { label: clip.source.label, sourceId: source?.id };
    // Only the selected artifact in the audible range needs a speech check.
    // Repeated clips and loops share one audition of the complete source.
    if (source?.kind === "artifact") {
      const generation = artifacts.find(artifact => artifact.id === source.id)?.generation;
      if (generation?.source === "stem" && generation.kept !== "dialogue") source.separated = generation.kept;
    }
  }
  const pictures = new Map(preview.basePictures?.map(layer => [layer.clipId, layer]));
  const slots: Slot[] = [];
  const pictureGaps: PictureGap[] = [];
  for (const { clip, shot, end } of placements) {
    const picture = pictures.get(clip.id);
    const selection = production.selections[shot.id];
    const source = picture?.path && resolve(picture.path, picture.still ? selection?.startFrameArtifactId : shot.staging?.playblast?.artifactId);
    if (picture?.path && source) {
      slots.push({ clipId: clip.id, shotId: shot.id, number: shot.number, title: shot.title, setUp: setUpOf.get(shot.id)!,
        ...(picture.still && preview.choices?.get(clip.id)?.finalStill ? { finalStill: true } : {}),
        startFrame: clip.startFrame, endFrame: end, path: picture.path, sourceId: source.id, still: picture.still, sourceInSec: picture.sourceInSec });
    } else {
      const ambiguous = preview.ambiguousShotIds?.has(shot.id);
      // A missing selection needs repair. Offer a new drawing only for an empty slot.
      const canDraw = !ambiguous && !picture?.path && !selection?.acceptedTakeId && !selection?.startFrameArtifactId && !selection?.startFrameTakeId &&
        clip.source.kind === "shot" && !clip.source.animaticBlockoutId && !clip.source.finalStillId;
      const replacement = !ambiguous && !selection?.acceptedTakeId && !picture?.path && preview.choices?.get(clip.id)?.blockoutId;
      const repair = ambiguous
        ? "Another shot shares this ID. Check a backup for distinct shot IDs before choosing a picture."
        : selection?.acceptedTakeId ? "Restore the accepted take or choose another take."
        : selection?.startFrameTakeId ? "Check the selected opening frame on the shot."
        : picture?.path ? "Check the selected picture source."
        : replacement ? "The blockout changed. Check the shot before choosing Use new blockout."
        : shot.staging?.playblast && (selection?.startFrameArtifactId === undefined || preview.choices?.has(clip.id))
          ? "Check the shot length and export the blockout again in Stage, or choose a drawing."
          : "Choose a drawing or footage for this shot.";
      pictureGaps.push({ shotId: shot.id, number: shot.number, startFrame: clip.startFrame, endFrame: end, repair,
        ...(canDraw ? { canDraw } : {}),
        ...(replacement ? { replacementClipId: clip.id } : {}) });
    }
  }
  if (layout || pictureGaps.length) {
    const temporary = temporaryAudio(production, preview.plan);
    const first = pictureGaps[0]!;
    const reason = unplaced.length ? "Place every shot in this scene on Picture first."
      : gaps.length ? "Close the empty frames on Picture before approving this scene."
      : `Shot ${first.number} needs a picture. ${first.repair}`;
    return { ok: false, reason, ...(layout && { layout }),
      ...(pictureGaps.length && { pictureGaps }), ...(temporary.length && { temporary }) };
  }
  if (!slots.length || next !== endFrame || placed.size !== shots.length) {
    return refuse("Place every shot in this scene on Picture first.");
  }
  return { ok: true, range: structuredClone({ productionId: production.meta.id, sceneId, sceneVersion: scene.version,
    aspect: productionAspect(production.meta), startFrame, endFrame, slots, sources, cues, plan: preview.plan }) };
}

/** Count each complete recorded file once, even for a brief reaction shot.
 * Unlinked dialogue still needs inspection before a request can be built. */
export function takeGuideIssue(performances: ProductionBundle["performances"], sourceIds: readonly (string | undefined)[]) {
  const ids = new Set(sourceIds);
  const files = new Map<string, number>();
  for (const read of performances) {
    if (!ids.has(read.id)) continue;
    const { outputHash, outputTechnical } = read.provenance;
    const seconds = outputTechnical.durationSec ?? 0;
    if (files.has(outputHash) && files.get(outputHash) !== seconds) return "Conflicting measurements for one recording.";
    files.set(outputHash, seconds);
  }
  return happyWanGuideIssue([...files.values()]);
}

/** SPEC-069 R-14. Move one boundary, keeping both outer frames and the mix.
 * Shorten before extending so the two neighbours never overlap. */
export function planPictureCut(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange,
  rightId: string, sceneFrame: number) {
  const index = range.slots.findIndex(slot => slot.clipId === rightId);
  const left = range.slots[index - 1], right = range.slots[index];
  if (!left || !right || production.timeline?.status !== "ready") return refuse("Choose two neighbouring shots.");
  const timeline = production.timeline.timeline;
  const base = basePictureTrack(timeline);
  const outgoing = base?.clips.find(clip => clip.id === left.clipId);
  const incoming = base?.clips.find(clip => clip.id === rightId);
  if (!base || !outgoing || !incoming || incoming.startFrame !== right.startFrame ||
    outgoing.startFrame + outgoing.durationFrames !== incoming.startFrame) return refuse("Review the changed Cut.");
  const at = sceneFrame + range.startFrame;
  if (!Number.isSafeInteger(at) || at <= left.startFrame || at >= right.endFrame) return refuse("Keep at least one frame in each shot.");
  const delta = at - right.startFrame;
  if (!delta) return refuse("Choose a different starting frame.");
  if (!right.still && !incoming.reverse && incoming.sourceInFrames + delta < 0) {
    return refuse("Shot " + right.number + " has " + incoming.sourceInFrames + " spare frames at the start. Choose a later cut.");
  }
  const end: TimelineClipCommand = { kind: "trim", clipId: outgoing.id, edge: "end", deltaFrames: delta };
  const start: TimelineClipCommand = { kind: "trim", clipId: incoming.id, edge: "start", deltaFrames: delta };
  let commands: TimelineClipCommand[] = delta < 0 ? [end, start] : [start, end];
  if (right.still && incoming.sourceInFrames === 0) {
    // A drawing has no earlier source frames. Keep its in-point at zero.
    const move: TimelineClipCommand = { kind: "move-to-frame", clipId: incoming.id, startFrame: at };
    const resize: TimelineClipCommand = { kind: "trim", clipId: incoming.id, edge: "end", deltaFrames: -delta };
    commands = delta < 0 ? [end, move, resize] : [resize, move, end];
  }
  try {
    const heldIds = new Set<string>();
    let createsPreLap = false;
    const expected = timeline.tracks.filter(track => track.id !== base.id).map(track => ({
      ...track, clips: track.clips.map(clip => {
        if (clip.source.kind !== "performance" || clip.source.shotId !== right.shotId) return clip;
        heldIds.add(clip.id);
        const held = holdDialogueStart(clip, right.startFrame, at, timeline.frameRate);
        if (held.source.kind === "performance" && held.source.leadInSec < 0 && clip.source.leadInSec >= 0) createsPreLap = true;
        return held;
      }),
    }));
    if (heldIds.size) commands.push({ kind: "keep-dialogue-start", clipId: incoming.id });
    const next = applyTimelineCommands(timeline, commands, { effectAuthority: "human",
      sources: { production, artifacts }, sourceLength: sourceLengthFramesFor(production, artifacts) });
    const after = captureAnimaticRange({ ...production, timeline: { status: "ready", timeline: next } }, artifacts, range.sceneId);
    if (!after.ok) return refuse(after.reason);
    if (after.range.slots.some((slot, i) => slot.path !== range.slots[i]?.path)) {
      return refuse("This changes the working picture. Check the drawing or Stage blockout first.");
    }
    // Subtracting and adding the new picture start can leave floating-point residue.
    // Compare only the held readings' two edges this way. All other fields stay exact.
    const audio = after.range.plan.audio.map((item, index) => {
      const prior = range.plan.audio[index];
      if (!item.clipId || !heldIds.has(item.clipId) || prior?.clipId !== item.clipId) return item;
      const rate = range.sources.find(source => source.path === item.path)?.sampleRateHz;
      const edge = (a: number, b: number) => Math.abs(a - b) < 1e-9 &&
        (!rate || Math.round(a * rate) === Math.round(b * rate)) ? a : b;
      return { ...item, startSec: edge(prior.startSec, item.startSec), endSec: edge(prior.endSec, item.endSec) };
    });
    if (canonicalJson(audio) !== canonicalJson(range.plan.audio) ||
      canonicalJson(after.range.plan.unmeasuredAudio ?? []) !== canonicalJson(range.plan.unmeasuredAudio ?? []) ||
      canonicalJson(next.tracks.filter(track => track.id !== base.id)) !== canonicalJson(expected)) {
      return refuse("This would change sound or another track. Check the linked clips first.");
    }
    return { ok: true as const, commands, delta, createsPreLap };
  } catch (error) {
    if (error instanceof TimelineOperationRefused) return refuse(error.message);
    throw error;
  }
}

/** The only moving artifact in an animatic slot is a Stage blockout. */
export function isStagePicture(slot: Pick<Slot, "still" | "path">) {
  return !slot.still && slot.path.startsWith("artifacts/");
}

/** Plan from the approved reference when available. Existing footage can
 * play in a timing preview but cannot supply a composition or Stage camera. */
export function canSuggestTake(slot: Slot) {
  return !slot.finalStill && (slot.still || isStagePicture(slot));
}

/** SPEC-069 R-22, R-70. Suggest a partition, never a booking. At each cut compare
 * up to three neighbours plus the best remaining groups. In order, avoid
 * splitting speech, isolated shots, extra paid seconds, breaking a shared
 * set-up, then extra requests. Keep an overlong shot visible for repair. */
export function suggestTakeGroups({ slots, plan, startFrame, cues }: AnimaticRange, performances: ProductionBundle["performances"] = []) {
  const speech = plan.audio.filter(item => item.role === "dialogue");
  const ids = new Set(Object.values(cues).map(cue => cue.sourceId));
  const reads = performances.filter(read => ids.has(read.id));
  const best: { end: number; seconds: number | null; splits: number; singles: number; total: number; breaks: number; jobs: number }[] = [];
  best[slots.length] = { end: slots.length, seconds: 0, splits: 0, singles: 0, total: 0, breaks: 0, jobs: 0 };
  for (let i = slots.length - 1; i >= 0; i--) {
    if (!canSuggestTake(slots[i]!)) {
      best[i] = { ...best[i + 1]!, end: i + 1 };
      continue;
    }
    const choices = [];
    const from = (slots[i]!.startFrame - startFrame) / plan.frameRate;
    let cameras = 0;
    for (let end = i + 1; end <= Math.min(i + 3, slots.length); end++) {
      const last = slots[end - 1]!, rest = best[end]!;
      if (!canSuggestTake(last)) break;
      if (isStagePicture(last) && ++cameras > 1) break;
      const seconds = happyWanDuration(last.endFrame - slots[i]!.startFrame, plan.frameRate);
      if (seconds === null && end > i + 1) break;
      const at = (last.endFrame - startFrame) / plan.frameRate;
      if (end > i + 1 && reads.length) {
        const guides = speech.filter(line => Math.min(line.endSec, at) - Math.max(line.startSec, from) >= 1e-6);
        if (takeGuideIssue(reads, guides.map(line => line.clipId ? cues[line.clipId]?.sourceId : undefined))) break;
      }
      const split = end < slots.length && speech.some(line => line.startSec < at - 1e-6 && line.endSec > at + 1e-6);
      choices.push({ end, seconds, splits: rest.splits + Number(split), singles: rest.singles + Number(end === i + 1),
        total: rest.total + (seconds ?? 0), breaks: rest.breaks + Number(last.setUp === slots[end]?.setUp), jobs: rest.jobs + 1 });
    }
    best[i] = choices.sort((a, b) => a.splits - b.splits || a.singles - b.singles || a.total - b.total ||
      a.breaks - b.breaks || a.jobs - b.jobs)[0]!;
  }
  const groups = [];
  for (let i = 0; i < slots.length; i = best[i]!.end) {
    if (!canSuggestTake(slots[i]!)) continue;
    const { end, seconds } = best[i]!;
    groups.push({ slots: slots.slice(i, end), seconds });
  }
  return groups;
}

/** SPEC-069 R-22–23. Join neighbours before clipping sound. A repeated camera set-up
 * skips the intervening shots and their audio, keeping each original film destination. */
export function takeTiming(range: AnimaticRange, clipIds: readonly string[]) {
  const selected = new Set(clipIds);
  const slots = range.slots.filter(slot => selected.has(slot.clipId));
  if (slots.some(slot => slot.finalStill)) return refuse("Remove the final still from this take or switch it back to a drawing on Picture.");
  if (!slots.length || slots.length !== clipIds.length || slots.some((slot, i) => slot.clipId !== clipIds[i])) {
    return refuse("Choose clips from this scene once each, in Cut order.");
  }
  const runs: Array<{ startFrame: number; endFrame: number; takeStart: number }> = [];
  let durationFrames = 0;
  const pieces = slots.map(slot => {
    const takeStart = durationFrames;
    const last = runs.at(-1);
    if (last && last.endFrame === slot.startFrame) last.endFrame = slot.endFrame;
    else runs.push({ startFrame: slot.startFrame, endFrame: slot.endFrame, takeStart });
    durationFrames += slot.endFrame - slot.startFrame;
    return { ...slot, sceneStart: slot.startFrame - range.startFrame, takeStart, takeEnd: durationFrames };
  });
  if (runs.length > 1 && new Set(slots.map(slot => slot.setUp)).size !== 1) {
    return refuse("Shots apart in the Cut must repeat the same camera set-up.");
  }
  const fps = range.plan.frameRate;
  const audio = runs.flatMap(({ startFrame, endFrame, takeStart }) => {
    const part = windowPlan(range.plan, (startFrame - range.startFrame) / fps, (endFrame - range.startFrame) / fps,
      { kind: "range", startFrame, endFrame });
    return part.audio.map(item => {
      const cue = item.clipId ? range.cues[item.clipId] : undefined;
      const source = range.sources.find(entry => entry.id === cue?.sourceId && entry.path === item.path);
      const rate = source?.sampleRateHz;
      return { clipId: item.clipId, label: cue?.label, sourceId: source?.id,
        role: item.role, path: item.path, startSec: takeStart / fps + item.startSec,
        endSec: takeStart / fps + item.endSec, sourceInSec: item.sourceInSec,
        sourceSample: rate ? Math.round(item.sourceInSec * rate) : null };
    });
  });
  return { ok: true as const, durationFrames, pieces, audio };
}
