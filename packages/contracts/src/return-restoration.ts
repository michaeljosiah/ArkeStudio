import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { linearizeSceneFlow } from "./scene-flow.js";
import { masterTracks } from "./return-voices.js";
import { basePictureTrack, holdDialogueStart, undoTimelineHistory, type ProductionTimeline, type TimelineChangeHistoryEntry, type TimelineClip } from "./timeline.js";
import { TopviewDecisionSchema } from "./topview.js";

const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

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

function changesOtherSettings(entry: TimelineChangeHistoryEntry) {
  return entry.tracks.length || entry.cues.length || entry.effectClips?.length || entry.effectProtection ||
    entry.transitions || entry.pictureLook || entry.letterbox || entry.library;
}

/** SPEC-069 R-33, SPEC-037 R-16–17. Skip later edits only when confined
 * to mix settings, independent of picture and timing. Never infer a prior
 * drawing from the current story, or decide scope from an edit label. */
export function returnRestoration(production: ProductionBundle, takeId: string, shotId: string) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash || production.selections[shotId]?.acceptedTakeId !== takeId) return null;
  const { undo } = state.timeline.history;
  const index = undo.findLastIndex(item => item.kind === "change" && item.selections.length > 0);
  const entry = undo[index];
  if (entry?.kind !== "change" || !entry.selections.length || changesOtherSettings(entry) || entry.mix) return null;

  const takes = new Map(production.takes.map(item => [item.id, item]));
  const selected = takes.get(takeId);
  const source = selected?.segment ? takes.get(selected.segment.passTakeId) : selected;
  if (!source || source.segment || source.provider !== "topview" || source.kind !== "clip") return null;
  const parsed = TopviewDecisionSchema.safeParse(source.params.topviewDecision);
  if (!parsed.success || parsed.data.request.productionId !== production.meta.id) return null;
  const { request } = parsed.data;
  const mixes: TimelineChangeHistoryEntry[] = [];
  const soundEdits: TimelineChangeHistoryEntry[] = [];
  for (const later of undo.slice(index + 1)) {
    if (later.kind !== "change" || changesOtherSettings(later)) return null;
    if (later.mix && !later.clips.length) mixes.push(later);
    else if (!later.mix && later.clips.length) soundEdits.push(later);
    else return null;
  }
  // The director can compare the two voices repeatedly. Prove each switch
  // separately. Comparing just the endpoints would also hide a pair of
  // opposite manual trims and move both of them onto Redo.
  const cues = new Map(request.dialogueCues?.map(cue => [cue.performanceId, cue]));
  const voices = (cut: ProductionTimeline) => cut.tracks.flatMap(track => track.clips.flatMap(clip => {
    const read = clip.source;
    if (read.kind !== "performance" || read.takeSound?.takeId !== source.id) return [];
    const cue = cues.get(read.performanceId);
    return [{ clipId: clip.id, startFrame: clip.startFrame, source: read, speaker: cue?.speaker }];
  })).sort((a, b) => a.startFrame - b.startFrame);
  const dialogue = voices(state.timeline);
  const history = { ...state.timeline.history, undo: [...undo.slice(0, index), ...mixes, entry, ...soundEdits] };
  let timeline = { ...state.timeline, history };
  let playing = dialogue;
  for (let i = soundEdits.length; i > 0; i--) {
    try {
      const previous = undoTimelineHistory(timeline);
      const prior = voices(previous);
      if (request.sound !== "checked-return-or-master" || !!playing.length === !!prior.length) return null;
      const heard = playing.length ? playing : prior;
      const expected = new Set(cues.keys());
      if (expected.size !== heard.length || heard.some(item =>
        item.source.takeSound?.sourceHash !== source.mediaHash || !expected.delete(item.source.performanceId))) return null;
      const [take, masters] = playing.length ? [timeline, previous] : [previous, timeline];
      if (!same(masters.tracks, masterTracks(production, take, source.id))) return null;
      timeline = { ...previous, revision: state.timeline.revision };
      playing = prior;
    } catch { return null; }
  }
  if (playing.length) return null;
  const scene = production.scenes.find(item => item.id === request.sceneId);
  const base = basePictureTrack(timeline);
  if (!scene || !base) return null;
  const flow = linearizeSceneFlow(scene);
  if (flow.kind === "invalid") return null;
  const shots = flow.shots.map(item => item.shot);
  const switched = new Set<string>();
  const references = new Set<string>();
  const camera = request.inputVideos?.[0]?.bindings[0];
  const stageShot = camera?.role === "camera" ? camera.shotId : undefined;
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
    if ((before?.startFrameArtifactId || stageShot === id) && !before?.acceptedTakeId && !before?.trimInSec) references.add(id);
  }
  if (!switched.has(shotId)) return null;
  for (const id of continuity) {
    const prior = shots[shots.findIndex(shot => shot.id === id) - 1];
    if (!prior || !switched.has(prior.id)) return null;
  }

  const changes = [];
  for (const { before, after, trackId } of entry.clips) {
    if (!before || !after) return null;
    if (before.source.kind === "performance") {
      const { shotId } = before.source;
      const picture = entry.clips.find(item => item.before?.source.kind === "shot" && item.before.source.shotId === shotId);
      const track = timeline.tracks.find(item => item.id === trackId);
      if (!references.has(shotId) || !picture?.before || !picture.after ||
        picture.before.startFrame === picture.after.startFrame ||
        !same(track?.clips.find(item => item.id === after.id), after)) return null;
      // Only the derived lead-in can accompany the restored picture cut.
      try {
        if (!same(holdDialogueStart(before, picture.before.startFrame, picture.after.startFrame, timeline.frameRate), after)) return null;
      } catch { return null; }
      continue;
    }
    if (trackId !== base.id || before.source.kind !== "shot") return null;
    const id = before.source.shotId;
    // A silent Stage reference may have no drawing selection at all.
    // Never include a change to the sound of a previous take in this shortcut.
    const muted = references.has(id) && after.audio === "mute" && (!before.source.animaticBlockoutId || stageShot === id);
    if (!switched.has(id) || !same({ ...before, ...timing(after), ...(muted ? { audio: "mute" } : {}) }, after)) return null;
    const piece = request.pieces.find(item => item.shotId === id && item.clipId === before.id);
    if (!piece || before.durationFrames !== piece.takeEnd - piece.takeStart ||
      !same(base.clips.find(clip => clip.id === after.id), after)) return null;
    const actual = basePictureTrack(state.timeline)?.clips.find(clip => clip.id === after.id);
    if (!actual) return null;
    changes.push({ shotId: id, from: timing(actual), to: timing(before),
      ...(before.audio !== after.audio ? { restoreSound: true } : {}) });
  }
  // A switch over an already muted drawing may have no picture command.
  // Still show the source frames that the later dialogue slip consumed.
  const slip = dialogue[0]?.source.takeSound?.slip;
  if (slip && !changes.some(change => change.shotId === shotId)) {
    const original = base.clips.find(clip => clip.id === slip.clipId);
    const actual = basePictureTrack(state.timeline)?.clips.find(clip => clip.id === slip.clipId);
    if (original?.source.kind !== "shot" || original.source.shotId !== shotId || !actual) return null;
    changes.push({ shotId, from: timing(actual), to: timing(original) });
  }
  if (!same(edges(changes.map(change => change.from)), edges(changes.map(change => change.to)))) return null;
  return { baseRevision: timeline.revision, timelineHash: state.hash, laterMixEdits: mixes.length, changes,
    dialogue, pictureUndo: timeline, soundUndos: soundEdits.reverse(),
    selections: entry.selections.map(change => ({ shotId: change.shotId, previous: change.before,
      picture: switched.has(change.shotId), continuity: continuity.has(change.shotId) })) };
}
