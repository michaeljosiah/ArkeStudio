import type { ReturnConform } from "./return-conform.js";
import type { ReturnSlot } from "./return-mapping.js";
import { basePictureTrack, type ProductionTimeline, type TimelineClipCommand } from "./timeline.js";

/** R-32–R-33. Translate a freshly measured preview into ordinary Cut edits.
 * The caller switches the corresponding filed segments in the same batch.
 * Keep the original clip IDs and every other track. No ripple or speed edits.
 */
export function returnPictureEdits(timeline: ProductionTimeline, slots: readonly ReturnSlot[], proposal: ReturnConform) {
  const picture = basePictureTrack(timeline);
  if (!picture || picture.muted || proposal.slots.length < 2) return null;
  const shrink: TimelineClipCommand[] = [], left: TimelineClipCommand[] = [];
  const right: TimelineClipCommand[] = [], grow: TimelineClipCommand[] = [];
  let origin: number | undefined;
  let before = proposal.sceneStart, after = proposal.sceneStart;
  const seen = new Set<string>();
  for (const part of proposal.slots) {
    const slot = slots.find(item => item.clipId === part.clipId);
    if (!slot?.segmentId || !slot.filed || slot.shotId !== part.shotId || seen.has(slot.shotId) ||
      slot.sceneStart !== before || part.approvedStart !== before || part.sceneStart !== after) return null;
    seen.add(slot.shotId);
    const matches = picture.clips.filter(item => item.source.kind === "shot" && item.source.shotId === slot.shotId);
    const clip = matches[0];
    if (!clip || matches.length !== 1 || clip.id !== part.clipId || clip.durationFrames !== slot.takeEnd - slot.takeStart ||
      clip.sourceInFrames || clip.speed || clip.reverse || clip.loop || clip.linkedClipId || clip.performanceSourceClipId ||
      clip.motion || clip.fade || clip.soundFade || clip.soundGate || clip.soundTame ||
      timeline.transitions?.some(edge => edge.leftClipId === clip.id || edge.rightClipId === clip.id) ||
      timeline.tracks.some(track => track.clips.some(item => item.anchor?.clipId === clip.id ||
        item.linkedClipId === clip.id || item.performanceSourceClipId === clip.id))) return null;
    origin ??= clip.startFrame - before;
    if (origin < 0 || clip.startFrame !== origin + before) return null;

    // Preview has the entire pass. A filed segment may own fewer frames,
    // particularly at the tail. Never stretch it into the next shot.
    const sourceIn = slot.filed.inSec * timeline.frameRate;
    const skip = part.takeStart - Math.round(sourceIn);
    const duration = part.takeEnd - part.takeStart;
    if (Math.abs(sourceIn - Math.round(sourceIn)) > 1e-6 || skip < 0 || skip >= clip.durationFrames ||
      part.takeEnd > slot.filed.outSec * timeline.frameRate + 1e-6 || duration < 1 ||
      part.takeStart !== proposal.sourceIn + after - proposal.sceneStart) return null;
    const clipId = clip.id;
    if (clip.audio !== "mute") shrink.push({ kind: "set-clip-audio", clipId, audio: "mute" });
    if (skip) shrink.push({ kind: "trim", clipId, edge: "start", deltaFrames: skip });
    const deltaFrames = duration - (clip.durationFrames - skip);
    if (deltaFrames) (deltaFrames < 0 ? shrink : grow).push({ kind: "trim", clipId, edge: "end", deltaFrames });
    const startFrame = origin + after;
    if (startFrame !== clip.startFrame + skip) {
      (startFrame < clip.startFrame + skip ? left : right).push({ kind: "move-to-frame", clipId, startFrame });
    }
    before += clip.durationFrames;
    after += duration;
  }
  if (before !== after || after !== proposal.sceneStart + proposal.duration) return null;
  // Make room first. Moving left from the front and right from the back
  // keeps every intermediate placement clear of its neighbours.
  return [...shrink, ...left, ...right.reverse(), ...grow];
}
