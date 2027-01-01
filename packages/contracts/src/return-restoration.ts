import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { linearizeSceneFlow } from "./scene-flow.js";
import { clipTakeClock } from "./score-sound.js";
import { masterTracks } from "./return-voices.js";
import { basePictureTrack, holdDialogueStart, undoTimelineHistory, type ProductionTimeline, type TimelineChangeHistoryEntry, type TimelineClip, type TimelineHistoryEntry } from "./timeline.js";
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

/** SPEC-069 R-33, R-48. A later return can stay on the Cut if it is
 * independently reversible and neither order uses the other's shots,
 * continuity selections, clips or readings. Never trust an edit label. */
export function returnRestoration(production: ProductionBundle, takeId: string, shotId: string) {
  if (production.timeline?.status !== "ready") return null;
  const result = placement(production, takeId, shotId, production.timeline.timeline.history.undo);
  if (!result) return null;
  const { plan, later, scope } = result;
  for (const entry of later) {
    const change = entry.selections.find(item => item.after?.acceptedTakeId !== item.before?.acceptedTakeId);
    if (!change?.after?.acceptedTakeId) return null;
    const other = placement(production, change.after.acceptedTakeId, change.shotId, [entry]);
    if (!other || other.scope.some(id => scope.includes(id))) return null;
  }
  return { ...plan, laterPlacements: later.length };
}

// SPEC-037 R-16–17. Rebuild one exact inverse from the journal. Retain
// independent edits in their original order on Undo.
function placement(production: ProductionBundle, takeId: string, shotId: string, undo: TimelineHistoryEntry[]) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash || production.selections[shotId]?.acceptedTakeId !== takeId) return null;
  const index = undo.findLastIndex(item => item.kind === "change" && item.selections.some(change => change.shotId === shotId));
  const entry = undo[index];
  if (entry?.kind !== "change" || !entry.selections.length || changesOtherSettings(entry) || entry.mix) return null;

  const takes = new Map(production.takes.map(item => [item.id, item]));
  const selected = takes.get(takeId);
  const source = selected?.segment ? takes.get(selected.segment.passTakeId) : selected;
  if (!source || source.segment || source.provider !== "topview" || source.kind !== "clip") return null;
  const parsed = TopviewDecisionSchema.safeParse(source.params.topviewDecision);
  if (!parsed.success || parsed.data.request.productionId !== production.meta.id) return null;
  const { request } = parsed.data;
  const kept: TimelineChangeHistoryEntry[] = [];
  const soundEdits: TimelineChangeHistoryEntry[] = [];
  for (const later of undo.slice(index + 1)) {
    if (later.kind !== "change" || changesOtherSettings(later)) return null;
    if (later.selections.length || (later.mix && !later.clips.length)) kept.push(later);
    else if (!later.mix && later.clips.length) soundEdits.push(later);
    else return null;
  }
  // The director can compare the two voices repeatedly. Prove each switch
  // separately. Comparing just the endpoints would also hide a pair of
  // opposite manual trims and move both of them onto Redo.
  // Resolve the scope from the journalled selections. A reply taken on
  // its own replaces only complete lines from that one approved shot.
  const switches = entry.selections.filter(item => item.after?.acceptedTakeId !== item.before?.acceptedTakeId);
  const part = selected?.segment && request.pieces.length > 1 && switches.length === 1 && switches[0]?.shotId === shotId
    ? request.pieces.find(item => item.shotId === shotId) : undefined;
  const clip = part && basePictureTrack(state.timeline)?.clips.find(item => item.id === part.clipId);
  // For a whole pass the first clip's journalled trim is the offset of
  // every reading, including when Undo is opened from the final shot.
  const first = switches.length === request.pieces.length && switches.length > 1
    ? entry.clips.find(item => item.after?.id === request.pieces[0]!.clipId)?.after : undefined;
  const shift = part && clip && selected?.segment
    ? Math.round(selected.segment.inSec * request.frameRate) + clip.sourceInFrames - part.takeStart : first?.sourceInFrames ?? 0;
  const cues = new Map(request.dialogueCues?.filter(cue => !part ||
    cue.startFrame >= part.takeStart && cue.endFrame <= part.takeEnd).map(cue => [cue.performanceId, cue]));
  const voices = (cut: ProductionTimeline) => cut.tracks.flatMap(track => track.clips.flatMap(clip => {
    const read = clip.source;
    if (read.kind !== "performance" || read.takeSound?.takeId !== source.id) return [];
    const cue = cues.get(read.performanceId);
    // An earlier shot from the same pass can already be playing its own voice.
    if (part && !cue) return [];
    return [{ clipId: clip.id, startFrame: clip.startFrame, source: read, speaker: cue?.speaker }];
  })).sort((a, b) => a.startFrame - b.startFrame);
  const dialogue = voices(state.timeline);
  const history = { ...state.timeline.history, undo: [...undo.slice(0, index), ...kept, entry, ...soundEdits] };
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
  // Earlier placements put the voices in their own history entry. A single
  // picture-and-dialogue entry must cover every line in its scope.
  const combined = playing.length > 0;
  const replaced = new Set(playing.map(item => item.source.performanceId));
  if (combined && (request.sound !== "checked-return-or-master" || playing.length !== cues.size ||
    replaced.size !== playing.length || playing.some(item => !cues.has(item.source.performanceId)))) return null;
  const scene = production.scenes.find(item => item.id === request.sceneId);
  const base = basePictureTrack(timeline);
  if (!scene || !base) return null;
  const flow = linearizeSceneFlow(scene);
  if (flow.kind === "invalid") return null;
  const shots = flow.shots.map(item => item.shot);
  const priorSelections: ProductionBundle["selections"] = {};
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
    if (before) priorSelections[id] = before;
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
  if (combined && (part ? !clip || clip.source.kind !== "shot" || clip.source.shotId !== shotId ||
    clip.audio !== "mute" || clip.durationFrames !== part.takeEnd - part.takeStart || !references.has(shotId) :
    request.pieces.some(piece => !references.has(piece.shotId)))) return null;
  for (const id of continuity) {
    const prior = shots[shots.findIndex(shot => shot.id === id) - 1];
    if (!prior || !switched.has(prior.id)) return null;
  }

  // A clip trim starts at zero inside a filed segment. Review the same
  // movie frame as the player, using each side's own selection and trim.
  function preview(clip: TimelineClip, selections: ProductionBundle["selections"]) {
    const rate = timeline.frameRate;
    const clock = clipTakeClock(clip, { takes: production.takes, selections }, rate);
    const start = clock && clock.speed === 1 && !clip.loop ? clock.inSec * rate : null;
    const sourceFrame = start !== null && Math.abs(start - Math.round(start)) < 1e-6 ? Math.round(start) : null;
    return { ...timing(clip), sourceFrame };
  }
  const changes = [];
  for (const { before, after, trackId } of entry.clips) {
    if (!before || !after) return null;
    if (before.source.kind === "performance") {
      const { shotId } = before.source;
      const picture = entry.clips.find(item => item.before?.source.kind === "shot" && item.before.source.shotId === shotId);
      const track = timeline.tracks.find(item => item.id === trackId);
      if (!same(track?.clips.find(item => item.id === after.id), after)) return null;
      let expected = before;
      if (picture?.before && picture.after && picture.before.startFrame !== picture.after.startFrame) {
        if (!references.has(shotId)) return null;
        try {
          expected = holdDialogueStart(before, picture.before.startFrame, picture.after.startFrame, timeline.frameRate);
        } catch { return null; }
      }
      if (combined && after.source.kind === "performance" && after.source.takeSound?.takeId === source.id) {
        const { takeSound } = after.source;
        const cue = cues.get(before.source.performanceId);
        if (!cue || before.source.takeSound || expected.source.kind !== "performance" ||
          takeSound.sourceHash !== source.mediaHash || !replaced.delete(before.source.performanceId) ||
          (part && (takeSound.slip || takeSound.pauseDigest || takeSound.dip)) ||
          takeSound.offsetSec !== (cue.startFrame + (takeSound.slip?.frames ?? shift)) / request.frameRate) return null;
        expected = { ...expected, source: { ...expected.source, takeSound } };
      }
      if (expected === before || !same(expected, after)) return null;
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
    changes.push({ shotId: id, from: preview(actual, production.selections), to: preview(before, priorSelections),
      ...(before.audio !== after.audio ? { restoreSound: true } : {}) });
  }
  // A switch over an already muted drawing may have no picture command.
  // Still show the source frames that the later dialogue slip consumed.
  const slip = dialogue[0]?.source.takeSound?.slip;
  if (slip && !changes.some(change => change.shotId === shotId)) {
    const original = base.clips.find(clip => clip.id === slip.clipId);
    const actual = basePictureTrack(state.timeline)?.clips.find(clip => clip.id === slip.clipId);
    if (original?.source.kind !== "shot" || original.source.shotId !== shotId || !actual) return null;
    changes.push({ shotId, from: preview(actual, production.selections), to: preview(original, priorSelections) });
  }
  if (replaced.size || !same(edges(changes.map(change => change.from)), edges(changes.map(change => change.to)))) return null;
  const later = kept.filter(item => item.selections.length);
  const scope = [source.id, ...seen, ...request.pieces.flatMap(piece => [piece.shotId, piece.clipId]),
    ...entry.clips.map(item => item.after!.id), ...cues.keys()];
  const plan = { baseRevision: timeline.revision, timelineHash: state.hash, laterMixEdits: kept.length - later.length, changes,
    dialogue, combined, pictureUndo: timeline, soundUndos: soundEdits.reverse(),
    selections: entry.selections.map(change => ({ shotId: change.shotId, previous: change.before,
      picture: switched.has(change.shotId), continuity: continuity.has(change.shotId) })) };
  return { plan, later, scope };
}
