import type { ScoreLine } from "./arke-score.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import { dialogueSlots, performanceClipTiming, performanceSound, soundFrames } from "./dialogue-timing.js";
import { performanceLineKey, resolvePerformanceLine } from "./performance.js";
import { performanceWords } from "./performance-words.js";
import { audibleTracks } from "./render-plan.js";
import { confirmedCueFrames } from "./return-voices.js";
import { linkedSoundCues, type ScoreSpot } from "./score-record.js";
import { sha256Hex } from "./sha256.js";
import { effectiveAudioRole, sceneStretches } from "./timeline.js";

/** SPEC-069 R-12–14. Read the same physical windows as playback. A selected
 * recording alone supplies neither placement nor permission to move a cue. */
export function scoreReadings(production: ProductionBundle, sceneId: string, lines: readonly ScoreLine[], artifacts?: readonly ArtifactSidecar[],
  spots?: readonly ScoreSpot[]) {
  const state = production.timeline;
  if (state?.status !== "ready" || !production.performances.length) return null;
  const scene = production.scenes.find(item => item.id === sceneId);
  const { timeline } = state;
  const stretch = sceneStretches(production, timeline).get(sceneId);
  if (!scene || !stretch) return null;
  const slots = dialogueSlots(production);
  const rate = timeline.frameRate;
  const links = linkedSoundCues(spots ?? scene.score?.spots);
  const byLine = new Map<string, { start: number; end: number; frames: ReturnType<typeof soundFrames>; cueFrame?: number }>();
  let confirmed: Map<string, number> | undefined;
  const seen = new Set<string>();
  const review = production.performanceReview;
  for (const track of audibleTracks(timeline)) for (const clip of track.clips) {
    const source = clip.source;
    if (source.kind !== "performance" || effectiveAudioRole(track, clip) !== "dialogue") continue;
    const read = production.performances.find(item => item.id === source.performanceId);
    if (!read || read.target.productionId !== production.meta.id || read.target.sceneId !== sceneId) continue;
    const { shotId, blockId, speakerSheetId, authoredTextHash } = read.target;
    const line = lines.find(item => item.kind === "dialogue" && item.blockId === blockId &&
      (blockId !== undefined || item.shotId === shotId));
    if (!line) continue;
    if (seen.has(line.key)) { byLine.delete(line.key); continue; }
    seen.add(line.key);
    const words = resolvePerformanceLine(scene, shotId, blockId);
    // The Score expands mentions for display. Check the original words against the recording.
    if (!words.ok || words.blockId !== blockId ||
      line.speaker !== speakerSheetId || words.speakerSheetId !== speakerSheetId ||
      !slots.some(slot => slot.shotId === shotId && slot.sceneId === sceneId) ||
      "sha256:" + sha256Hex(words.text) !== authoredTextHash ||
      review.selections[performanceLineKey(read.target)]?.performanceId !== read.id ||
      review.reviews.findLast(item => item.performanceId === read.id)?.decision !== "accept") continue;
    const placement = performanceClipTiming(clip, production.performances, slots, rate);
    if (!placement.ok || !performanceSound(production, source, read)) continue;
    const { speechStartSec: start, speechEndSec: end } = placement.timing;
    const frames = soundFrames({ startSec: start, endSec: end }, rate);
    if (frames.start < stretch.startFrame || frames.end > stretch.endFrame) continue;
    const interval = { start, end, frames };
    byLine.set(line.key, interval);
    // R-32. Only explicit links and the Score's own cue notes follow words.
    if (!blockId || (!scene.score?.sound?.cues?.some(cue => cue.blockId === blockId) &&
      !links.some(link => link.blockId === blockId))) continue;
    const choice = source.takeSound;
    if (choice?.pauseDigest) {
      if (!artifacts) continue;
      confirmed ??= confirmedCueFrames(production, artifacts, sceneId) ?? new Map();
      const cueFrame = confirmed.get(clip.id);
      if (cueFrame !== undefined) byLine.set(line.key, { ...interval, cueFrame });
    } else {
      const check = performanceWords(read, words.text, production.performanceWordChecks);
      const { sourceInSec, sourceOutSec } = placement.timing;
      if (check.status !== "match" || !check.speech || check.speech.startSec < sourceInSec || check.speech.endSec > sourceOutSec) continue;
      const onset = start + (check.speech.startSec - sourceInSec);
      byLine.set(line.key, { ...interval, cueFrame: soundFrames({ startSec: onset, endSec: end }, rate).start });
    }
  }
  if (!byLine.size) return null;
  // Resolve after duplicate readings have been ruled out. Keep a dip whole or hold it for review.
  const linked = new Map<string, { text: string; cutFrame: number; atSec: number; endSec?: number }>();
  for (const { spot, text, blockId } of links) {
    const line = lines.find(item => item.blockId === blockId);
    const cutFrame = line && byLine.get(line.key)?.cueFrame;
    if (cutFrame === undefined || cutFrame < stretch.startFrame || cutFrame >= stretch.endFrame) continue;
    const atSec = (cutFrame - stretch.startFrame) / rate;
    const endSec = spot.endSec === undefined ? undefined : atSec + (spot.endSec - spot.atSec);
    if (endSec !== undefined && endSec > (stretch.endFrame - stretch.startFrame) / rate + 1e-6) continue;
    linked.set(spot.id, { text, cutFrame, atSec, ...(endSec !== undefined && { endSec }) });
  }
  return { slots, byLine, rate, linked };
}
