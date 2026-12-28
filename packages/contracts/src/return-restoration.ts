import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import type { Take } from "./take.js";
import { linearizeSceneFlow } from "./scene-flow.js";
import { basePictureTrack, type TimelineClip, type TimelineCommand } from "./timeline.js";
import { TopviewDecisionSchema } from "./topview.js";

const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** A deliberate Cut switch, not an automatic pass or a claim about the
 * recording. A shot selection applies everywhere, so offer a one-clip mute
 * only for a unique matching slot. Never edit an existing sound lane. */
export function mutedReturnSwitch(production: ProductionBundle, take: Take, shotId: string): TimelineCommand[] | null {
  const state = production.timeline;
  if (state?.status !== "ready" || take.provider !== "topview" || take.kind !== "clip" ||
    take.coversShots.length !== 1 || take.coversShots[0] !== shotId || production.selections[shotId]?.acceptedTakeId === take.id) return null;
  const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
  if (!source || source.segment || source.provider !== "topview" || source.jobId !== take.jobId || source.kind !== "clip") return null;
  const parsed = TopviewDecisionSchema.safeParse(source.params.topviewDecision);
  if (!parsed.success) return null;
  const { request } = parsed.data;
  const pieces = request.pieces.filter(piece => piece.shotId === shotId);
  const piece = pieces[0];
  const base = basePictureTrack(state.timeline);
  const clips = base?.clips.filter(clip => clip.source.kind === "shot" && clip.source.shotId === shotId);
  const clip = clips?.[0];
  if (!piece || pieces.length !== 1 || !clip || clips.length !== 1 || clip.id !== piece.clipId ||
    clip.durationFrames !== piece.takeEnd - piece.takeStart || clip.audio === "mute" ||
    request.productionId !== production.meta.id || request.frameRate !== state.timeline.frameRate) return null;
  return [{ kind: "switch-take", shotId, takeId: take.id }, { kind: "set-clip-audio", clipId: clip.id, audio: "mute" }];
}

function timing(clip: TimelineClip) {
  const { startFrame, durationFrames, sourceInFrames } = clip;
  return { startFrame, durationFrames, sourceInFrames };
}

// A conform can move internal cuts, but must cover exactly the same
// intervals. In particular, never span an omitted reaction or a gap.
function edges(clips: ReturnType<typeof timing>[]) {
  const result: number[] = [];
  for (const clip of clips.sort((a, b) => a.startFrame - b.startFrame)) {
    if (clip.startFrame === result.at(-1)) result.pop();
    else result.push(clip.startFrame);
    result.push(clip.startFrame + clip.durationFrames);
  }
  return result;
}

/** SPEC-069 R-33, SPEC-037 R-16–17. Offer the Cut's exact inverse only
 * for a latest take switch belonging to this pass. Never infer a prior
 * drawing from the current story, or decide scope from an edit label. */
export function returnRestoration(production: ProductionBundle, takeId: string, shotId: string) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash || production.selections[shotId]?.acceptedTakeId !== takeId) return null;
  const { timeline } = state;
  const entry = timeline.history.undo.at(-1);
  if (entry?.kind !== "change" || !entry.selections.length || entry.tracks.length || entry.cues.length ||
    entry.effectClips?.length || entry.effectProtection || entry.transitions || entry.pictureLook ||
    entry.letterbox || entry.library || entry.mix) return null;

  const takes = new Map(production.takes.map(item => [item.id, item]));
  const selected = takes.get(takeId);
  const source = selected?.segment ? takes.get(selected.segment.passTakeId) : selected;
  if (!source || source.segment || source.provider !== "topview" || source.kind !== "clip") return null;
  const parsed = TopviewDecisionSchema.safeParse(source.params.topviewDecision);
  if (!parsed.success || parsed.data.request.productionId !== production.meta.id) return null;
  const { request } = parsed.data;
  const scene = production.scenes.find(item => item.id === request.sceneId);
  const base = basePictureTrack(timeline);
  if (!scene || !base) return null;
  const flow = linearizeSceneFlow(scene);
  if (flow.kind === "invalid") return null;
  const shots = flow.shots.map(item => item.shot);
  const switched = new Set<string>();
  const continuity = new Set<string>();
  const seen = new Set<string>();
  for (const change of entry.selections) {
    const { shotId: id, before, after } = change;
    if (!after || seen.has(id) || !same(production.selections[id], after) ||
      after.startFrameArtifactId !== before?.startFrameArtifactId) return null;
    seen.add(id);
    if (after.startFrameTakeId !== before?.startFrameTakeId) {
      if (after.startFrameTakeId !== source.id) return null;
      continuity.add(id);
    }
    if (after.acceptedTakeId === before?.acceptedTakeId) {
      if (!continuity.has(id) || after.trimInSec !== (before?.trimInSec ?? 0)) return null;
      continue;
    }
    const take = after.acceptedTakeId && takes.get(after.acceptedTakeId);
    if (!take || take.provider !== "topview" || take.kind !== "clip" || take.jobId !== source.jobId ||
      (take.segment?.passTakeId ?? take.id) !== source.id || take.coversShots.length !== 1 || take.coversShots[0] !== id ||
      !shots.some(shot => shot.id === id) || !request.pieces.some(piece => piece.shotId === id)) return null;
    switched.add(id);
  }
  if (!switched.has(shotId)) return null;
  for (const id of continuity) {
    const prior = shots[shots.findIndex(shot => shot.id === id) - 1];
    if (!prior || !switched.has(prior.id)) return null;
  }

  const changes = [];
  for (const { before, after, trackId } of entry.clips) {
    if (trackId !== base.id || !before || !after || before.source.kind !== "shot" || !switched.has(before.source.shotId)) return null;
    // Use muted only changes the sound of one clip and leaves its timing intact.
    const restoreSound = switched.size === 1 && entry.clips.length === 1 && same(timing(before), timing(after)) &&
      before.audio !== "mute" && after.audio === "mute";
    if (!same({ ...before, ...timing(after), ...(restoreSound ? { audio: "mute" } : {}) }, after)) return null;
    const id = before.source.shotId;
    const piece = request.pieces.find(item => item.shotId === id && item.clipId === before.id);
    if (!piece || before.durationFrames !== piece.takeEnd - piece.takeStart ||
      !same(base.clips.find(clip => clip.id === after.id), after)) return null;
    changes.push({ shotId: id, from: timing(after), to: timing(before), restoreSound });
  }
  if (!same(edges(changes.map(change => change.from)), edges(changes.map(change => change.to)))) return null;
  return { baseRevision: timeline.revision, timelineHash: state.hash, changes,
    selections: entry.selections.map(change => ({ shotId: change.shotId, previous: change.before,
      picture: switched.has(change.shotId), continuity: continuity.has(change.shotId) })) };
}
