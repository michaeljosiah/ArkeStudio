import { DialogueTimingIntentSchema } from "./cut.js";
import { dialogueSlots, performanceClipFrames, singleDialogueSlot } from "./dialogue-timing.js";
import { performanceLineKey, resolvePerformanceLine, type PerformanceRecord } from "./performance.js";
import { sha256Hex } from "./sha256.js";
import { applyTimelineCommands, assembleSceneCommands, basePictureTrack, clipSceneIds, effectiveAudioRole, framesToSeconds, freeSceneSoundTracks, newAudioTrack, sceneStretches,
  type SceneAssembly } from "./timeline.js";

/** SPEC-069 R-12, R-17. A new layout can extend a hold. With Picture already
 * laid out, fit only missing readings into the existing edit. */
export function assembleSceneWithReads(input: Pick<Parameters<typeof assembleSceneCommands>[0],
  "production" | "timeline" | "sceneId" | "artifacts">): SceneAssembly | { refused: string } {
  const { production, timeline, sceneId } = input;
  const scene = production.scenes.find(item => item.id === sceneId);
  if (!scene) return { refused: "Open this scene first." };
  const existing = sceneStretches(production, timeline).has(sceneId);
  const onCut = new Set(timeline.tracks.flatMap(track => track.clips.flatMap(({ source }) =>
    source.kind === "performance" ? [source.performanceId] : [])));
  const order = new Map(scene.script?.blocks.map((block, index) => [block.id, index]));
  const reads = new Map<string, { read: PerformanceRecord; label: string; frames: number; order: number }[]>();
  const minimumFrames = new Map<string, number>();
  const blocks = new Set<string>();
  let alreadyPlaced = false;
  for (const [key, selection] of Object.entries(production.performanceReview.selections)) {
    if (selection.target.sceneId !== sceneId || !selection.performanceId) continue;
    if (onCut.has(selection.performanceId)) { alreadyPlaced = true; continue; }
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
    if (blockId && blocks.has(blockId)) {
      return { refused: "Lay out the shots first, then place each reading separately to choose its start." };
    }
    const duration = read.provenance.outputTechnical.durationSec;
    if (!duration || !Number.isFinite(duration) || duration <= 0) return { refused: "Measure each selected recording first." };
    if (blockId) blocks.add(blockId);
    // The next reading starts on the first frame after this recording's last sample.
    const frames = performanceClipFrames(duration, timeline.frameRate);
    const lines = reads.get(shotId) ?? [];
    lines.push({ read, label: `${speakerSheetId} · ${line.text}`, frames, order: blockId ? order.get(blockId)! : 0 });
    reads.set(shotId, lines);
    minimumFrames.set(shotId, (minimumFrames.get(shotId) ?? 0) + frames);
  }
  if (!reads.size) return { refused: alreadyPlaced ? "The selected readings are already on the Cut." : "Select a reading for this scene first." };
  if (timeline.tracks.some(track => track.solo)) return { refused: "Clear Solo to review the new dialogue in the mix." };
  const plan: SceneAssembly | { refused: string } = existing
    ? { commands: [], notes: [], placed: [], gaps: [] }
    : assembleSceneCommands({ production, timeline, sceneId, artifacts: input.artifacts, minimumFrames });
  if ("refused" in plan) return plan;
  // Keep the selected voice when a drawing gains a movie later.
  for (const command of plan.commands) {
    if (command.kind === "place" && command.clip.source.kind === "shot" && reads.has(command.clip.source.shotId)) {
      command.clip.audio = "mute";
    }
  }
  let picture = timeline;
  try { if (!existing) picture = applyTimelineCommands(timeline, plan.commands); }
  catch (error) { return { refused: error instanceof Error ? error.message : "Check the placement on Picture." }; }
  const owners = clipSceneIds(production, picture);
  const placed = [];
  for (const clip of basePictureTrack(picture)?.clips ?? []) {
    if (clip.source.kind !== "shot" || owners.get(clip.id) !== sceneId || !reads.has(clip.source.shotId)) continue;
    const { shotId } = clip.source;
    if (clip.durationFrames < minimumFrames.get(shotId)!) {
      return { refused: "The readings are longer than this shot. In Library → Audio, review timing or extend the shot first." };
    }
    if (existing && clip.audio !== "mute") plan.commands.push({ kind: "set-clip-audio", clipId: clip.id, audio: "mute" });
    placed.push({ shotId, startFrame: clip.startFrame });
  }
  if (placed.length !== reads.size) return { refused: "Place each speaking shot once on Picture before adding readings." };
  const clips = picture.tracks.flatMap(track => track.clips.map(clip => ({ track, clip })));
  // Legacy scenes may reuse a shot id. Playback identifies a dialogue
  // slot by that id alone, including for reads already on the Cut.
  const slots = dialogueSlots({ ...production, timeline: { status: "ready", timeline: picture } });
  const spoken = new Set(reads.keys());
  for (const { clip } of clips) if (clip.source.kind === "performance") spoken.add(clip.source.shotId);
  for (const shotId of spoken) {
    if (!singleDialogueSlot(slots, shotId)) {
      return { refused: "Each spoken shot needs exactly one picture slot. Check for missing or repeated shots." };
    }
  }
  for (const { shotId, startFrame } of placed) {
    const end = startFrame + minimumFrames.get(shotId)!;
    if (clips.some(({ track, clip }) => (clip.source.kind === "performance" && clip.source.shotId === shotId) ||
      (!track.muted && clip.startFrame < end && clip.startFrame + clip.durationFrames > startFrame &&
        (track.kind === "dialogue" || effectiveAudioRole(track, clip) === "dialogue")))) {
      return { refused: "Check the existing dialogue before placing another reading. In Library → Audio, review its timing or replace the earlier reading." };
    }
  }
  const spans = placed.map(({ shotId, startFrame }) => ({ startFrame, durationFrames: minimumFrames.get(shotId)! }));
  const lane = freeSceneSoundTracks(picture, spans).find(track => (track.defaultRole ?? track.kind) === "dialogue");
  const added = newAudioTrack(picture);
  if (!lane) plan.commands.push({ ...added, trackKind: "dialogue", name: "Dialogue" });
  let count = 0;
  for (const { shotId, startFrame } of placed) {
    let offset = 0;
    for (const { read, label, frames } of reads.get(shotId)!.sort((a, b) => a.order - b.order)) {
      plan.commands.push({ kind: "place", trackId: lane?.id ?? added.trackId, clip: {
        id: `cl_read_${read.id}`, startFrame: startFrame + offset, durationFrames: frames, sourceInFrames: 0, role: "dialogue",
        source: { kind: "performance", performanceId: read.id, shotId, label, sourceHash: read.provenance.outputHash,
          timing: DialogueTimingIntentSchema.parse({}), leadInSec: framesToSeconds(offset, timeline.frameRate) },
      } });
      offset += frames;
      count++;
    }
  }
  plan.notes.push(`Placed ${count} selected reading${count === 1 ? "" : "s"} on Dialogue.`);
  return plan;
}
