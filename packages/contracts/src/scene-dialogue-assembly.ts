import { DialogueTimingIntentSchema } from "./cut.js";
import { dialogueSlots, performanceClipFrames } from "./dialogue-timing.js";
import { performanceLineKey, resolvePerformanceLine, type PerformanceRecord } from "./performance.js";
import { sha256Hex } from "./sha256.js";
import { applyTimelineCommands, assembleSceneCommands, effectiveAudioRole, freeSceneSoundTracks, newAudioTrack, sceneStretches,
  type SceneAssembly } from "./timeline.js";

/** SPEC-069 R-12, R-17. Only a fresh scene can be timed this way. Keep the
 * longer of the directed hold and the full read. Several reads on one shot
 * need individual starts, which the director sets in the existing editor. */
export function assembleSceneWithReads(input: Pick<Parameters<typeof assembleSceneCommands>[0],
  "production" | "timeline" | "sceneId" | "artifacts">): SceneAssembly | { refused: string } {
  const { production, timeline, sceneId } = input;
  const scene = production.scenes.find(item => item.id === sceneId);
  if (!scene || sceneStretches(production, timeline).has(sceneId)) return { refused: "Choose a scene that is not laid out yet." };
  const reads = new Map<string, { read: PerformanceRecord; label: string }>();
  const minimumFrames = new Map<string, number>();
  const blocks = new Set<string>();
  for (const [key, selection] of Object.entries(production.performanceReview.selections)) {
    if (selection.target.sceneId !== sceneId || !selection.performanceId) continue;
    const read = production.performances.find(item => item.id === selection.performanceId);
    if (!read || read.target.productionId !== production.meta.id || read.target.sceneId !== sceneId || performanceLineKey(read.target) !== key ||
      production.performanceReview.reviews.findLast(item => item.performanceId === read.id)?.decision !== "accept") {
      return { refused: "Review the selected recordings for this scene first." };
    }
    const { shotId, blockId, speakerSheetId, authoredTextHash } = read.target;
    const line = resolvePerformanceLine(scene, shotId, blockId);
    if (!line.ok || line.blockId !== blockId || line.speakerSheetId !== speakerSheetId || "sha256:" + sha256Hex(line.text) !== authoredTextHash) {
      return { refused: "The line or speaker changed. Review the selected read first." };
    }
    if (reads.has(shotId) || (blockId && blocks.has(blockId))) {
      return { refused: "Lay out the shots first, then place each reading separately to choose its start." };
    }
    const duration = read.provenance.outputTechnical.durationSec;
    if (!duration || !Number.isFinite(duration) || duration <= 0) return { refused: "Measure each selected recording first." };
    if (blockId) blocks.add(blockId);
    reads.set(shotId, { read, label: `${speakerSheetId} · ${line.text}` });
    minimumFrames.set(shotId, performanceClipFrames(duration, timeline.frameRate));
  }
  if (!reads.size) return { refused: "Select a reading for this scene first." };
  if (timeline.tracks.some(track => track.solo)) return { refused: "Clear Solo to review the new dialogue in the mix." };
  const plan = assembleSceneCommands({ production, timeline, sceneId, artifacts: input.artifacts, minimumFrames });
  if ("refused" in plan) return plan;
  // A drawing can gain a movie later. Keep its selected voice then too.
  for (const command of plan.commands) {
    if (command.kind !== "place" || command.clip.source.kind !== "shot") continue;
    const { shotId } = command.clip.source;
    if (reads.has(shotId)) command.clip.audio = "mute";
  }
  let picture;
  try { picture = applyTimelineCommands(timeline, plan.commands); }
  catch (error) { return { refused: error instanceof Error ? error.message : "Check the placement on Picture." }; }
  const placed = plan.commands.flatMap(command => command.kind === "place" && command.clip.source.kind === "shot" &&
    reads.has(command.clip.source.shotId) ? [{ shotId: command.clip.source.shotId, startFrame: command.clip.startFrame }] : []);
  if (placed.length !== reads.size) return { refused: "Check that every spoken shot is new to Picture." };
  const clips = picture.tracks.flatMap(track => track.clips.map(clip => ({ track, clip })));
  // Legacy scenes may reuse a shot id. Playback identifies a dialogue
  // slot by that id alone, including for reads already on the Cut.
  const slots = dialogueSlots({ ...production, timeline: { status: "ready", timeline: picture } });
  const spoken = new Set(reads.keys());
  for (const { clip } of clips) if (clip.source.kind === "performance") spoken.add(clip.source.shotId);
  for (const shotId of spoken) {
    if (slots.filter(slot => slot.shotId === shotId).length !== 1) {
      return { refused: "Each spoken shot needs exactly one picture slot. Check for missing or repeated shots." };
    }
  }
  for (const { shotId, startFrame } of placed) {
    const end = startFrame + minimumFrames.get(shotId)!;
    if (clips.some(({ track, clip }) => (clip.source.kind === "performance" && clip.source.shotId === shotId) ||
      (clip.startFrame < end && clip.startFrame + clip.durationFrames > startFrame &&
        (track.kind === "dialogue" || effectiveAudioRole(track, clip) === "dialogue")))) {
      return { refused: "Check the existing dialogue before placing another reading." };
    }
  }
  const spans = placed.map(({ shotId, startFrame }) => ({ startFrame, durationFrames: minimumFrames.get(shotId)! }));
  const lane = freeSceneSoundTracks(picture, spans).find(track => (track.defaultRole ?? track.kind) === "dialogue");
  const added = newAudioTrack(picture);
  if (!lane) plan.commands.push({ ...added, trackKind: "dialogue", name: "Dialogue" });
  for (const { shotId, startFrame } of placed) {
    const { read, label } = reads.get(shotId)!;
    plan.commands.push({ kind: "place", trackId: lane?.id ?? added.trackId, clip: {
      id: `cl_read_${read.id}`, startFrame, durationFrames: minimumFrames.get(shotId)!, sourceInFrames: 0, role: "dialogue",
      source: { kind: "performance", performanceId: read.id, shotId, label, sourceHash: read.provenance.outputHash,
        timing: DialogueTimingIntentSchema.parse({}), leadInSec: 0 },
    } });
  }
  plan.notes.push(`Placed ${reads.size} selected reading${reads.size === 1 ? "" : "s"} on Dialogue.`);
  return plan;
}
