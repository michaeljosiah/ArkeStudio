import { ProposalManager } from "../gate/proposals.js";
import { SceneRecordSchema, editShot, stagingRetimed, orderedShots, resolvedAuthoredDuration, newAudioTrack, applyTimelineCommands, sameShotReading } from "@arke-studio/contracts";
import { readFile } from "node:fs/promises";
import { calculateDialogueTiming, dialogueSlots, dialogueTimingProblems, performanceLineKey, framesToSeconds, secondsToFrames,
  type PerformanceRecord, type DialogueTimingIntent, type ClientMessage, type DialogueTiming, type TimelineClipCommand, type ProductionBundle,
  type RenderPlan, deliveredEffectLayers } from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import { audioWorldPath } from "./storage.js";
import { readAudioBytes } from "./media-tools.js";
import { audioHash } from "./qc.js";
import { currentPerformanceTarget, readPerformance } from "./performances.js";
import { applyTimelineCommand } from "../productions/timeline.js";

/** Review placement on the existing editor authority. Selection alone never changes this source. */
export async function placeSelectedPerformance(store: WorldStore, request: Extract<ClientMessage,{kind:"place-selected-performance"}>) {
  const production = store.getBundle().productions.find(p => p.meta.id === request.productionId);
  if (!production || production.timeline?.status !== "ready") throw new Error("Open and assemble the production timeline before placing dialogue.");
  const timeline = production.timeline.timeline;
  const placements: Array<{ performance: PerformanceRecord; calculated: DialogueTiming; leadInSec: number; timing: DialogueTimingIntent }> = [];
  const commands: TimelineClipCommand[] = [];
  let allocation = timeline;
  for (const [index, choice] of [request, ...(request.partner ? [request.partner] : [])].entries()) {
    const performance = await readPerformance(store, request.productionId, choice.performanceId);
    if (placements.some(p => p.performance.target.shotId === performance.target.shotId)) throw new Error("Paired placement needs two different shots.");
    const slots = dialogueSlots(production).filter(s => s.shotId === performance.target.shotId);
    if (slots.length !== 1) throw new Error("Place each shot exactly once on the Picture track before adding dialogue.");
    const result = calculateDialogueTiming(slots[0]!, performance.provenance.outputTechnical.durationSec, choice.leadInSec, choice.timing);
    if (!result.ok) throw new Error(result.reason);
    const t = { ...result.timing, blockId: performance.target.blockId };
    placements.push({ performance, calculated: t, leadInSec: choice.leadInSec, timing: choice.timing });
    const current = timeline.tracks.flatMap(track => track.clips.filter(({ source }) => {
      if (source.kind !== "performance" || source.shotId !== performance.target.shotId) return false;
      const line = sameShotReading(production, source.performanceId, performance);
      if (line === "unknown") throw new Error("Review the unidentified reading on this shot before placing another line.");
      return line === "same";
    }));
    if (current.length > 1) throw new Error("Remove duplicate dialogue placements for this line first.");
    if (current[0]?.source.kind === "performance" && current[0].source.takeSound) {
      throw new Error("This line plays the checked take. Choose Restore master dialogue in Take diagnostics before placing a reading.");
    }
    const existingTrack = timeline.tracks.find(track => current.some(clip => track.clips.includes(clip)));
    const removals = current.map(clip => ({ kind: "delete" as const, clipId: clip.id }));
    commands.push(...removals);
    const remaining = removals.length ? applyTimelineCommands(allocation, removals) : allocation;
    const startFrame = secondsToFrames(t.speechStartSec, timeline.frameRate);
    const durationFrames = Math.max(1, Math.ceil(t.spokenSec / framesToSeconds(1, timeline.frameRate)));
    const free = (track: typeof timeline.tracks[number]) => !track.clips.some(clip =>
      clip.startFrame < startFrame + durationFrames && clip.startFrame + clip.durationFrames > startFrame);
    const previous = remaining.tracks.find(track => track.id === existingTrack?.id);
    // Preserve an existing placement on repair. For a new read, a hole in a
    // music or ambience lane is not permission to put dialogue through its mix.
    const available = (track: typeof timeline.tracks[number]) => !track.muted && !track.solo && free(track);
    const destination = previous && free(previous) ? previous :
      remaining.tracks.find(track => track.kind === "dialogue" && available(track)) ??
      remaining.tracks.find(track => track.kind === "audio" &&
        (!track.defaultRole || track.defaultRole === "unspecified" || track.defaultRole === "dialogue") && available(track));
    const added = destination ? null : newAudioTrack(remaining);
    const trackId = destination?.id ?? added!.trackId;
    const placementCommands: TimelineClipCommand[] = [...(added ? [added] : []), { kind: "place", trackId, clip: {
      // A relocated placement gets a new clip id so one atomic history entry can restore both tracks.
      id: (trackId === existingTrack?.id ? current[0]?.id : undefined) ?? `cl_performance_${request.requestId}_${index}`, startFrame, durationFrames,
      sourceInFrames: secondsToFrames(t.sourceInSec,timeline.frameRate), role: "dialogue",
      source: { kind: "performance", performanceId: performance.id, shotId: performance.target.shotId,
        label: `Performance ${performance.id}`, sourceHash: performance.provenance.outputHash, leadInSec: choice.leadInSec, timing: choice.timing },
    } }];
    commands.push(...placementCommands);
    allocation = applyTimelineCommands(remaining, placementCommands);
  }
  if (request.partner && placements.some((placement, index) => placement.timing.overflow.mode !== "overlap" ||
    placement.timing.overflow.withShotId !== placements[1-index]!.performance.target.shotId)) throw new Error("Both performances must explicitly approve each other as overlap partners.");
  await applyTimelineCommand(store,request.productionId,{ kind:"commands",commands,baseRevision:request.expectedTimelineRevision,sourceFingerprint:"",
    label: request.partner ? "Place mutually approved dialogue overlap" : "Place selected dialogue performance", requestId: request.requestId },async latest => {
    const raw = await readFile(await audioWorldPath(store.dir,`productions/${request.productionId}/timeline.json`),"utf8");
    if (sha256(raw) !== request.expectedTimelineHash) throw new Error("The cut changed. Review the current placement before applying again.");
    if (latest.performanceReview.selectionHash !== request.expectedSelectionHash) throw new Error("The performance selection changed. Review the selected sources again.");
    for (const { performance } of placements) {
      if (latest.performanceReview.selections[performanceLineKey(performance.target)]?.performanceId !== performance.id) throw new Error("The selected performance changed.");
      if (!currentPerformanceTarget(store,performance.target)) throw new Error("This performance targets an earlier authored line.");
      if (performance.kind !== "scratch") {
        const voice=store.getBundle().sheets.find(s=>s.id===performance.target.speakerSheetId)?.voice, frozen=performance.voiceAssignment;
        if (!voice || voice.provider!==frozen.provider || voice.voiceId!==frozen.voiceId || voice.model!==frozen.model || voice.assignedAtVersion!==frozen.assignedAtVersion) throw new Error("This performance uses an earlier character voice. Review a current performance before placement.");
      }
      const accepted = latest.performanceReview.reviews.filter(r => r.performanceId === performance.id).at(-1);
      if (accepted?.decision !== "accept") throw new Error("Accept both performances before placing an overlap.");
      const bytes = await readAudioBytes(await audioWorldPath(store.dir,`productions/${request.productionId}/performances/${performance.id}/${performance.file}`),store.closingSignal);
      if (audioHash(bytes) !== performance.provenance.outputHash) throw new Error("Performance bytes changed; placement refused.");
    }
    const timings = placedPerformanceTimings(latest).filter(p => !placements.some(placed =>
      placed.calculated.shotId === p.shotId && placed.calculated.blockId === p.blockId));
    const allSlots = dialogueSlots(latest);
    const problems = dialogueTimingProblems([...timings,...placements.map(p => p.calculated)],allSlots,Math.max(0,...allSlots.map(s => s.endSec)));
    if (problems.length) throw new Error(problems.join(" "));
  });
}

export function placedPerformanceTimings(production: ProductionBundle): DialogueTiming[] {
  if (production.timeline?.status !== "ready") return [];
  const slots = dialogueSlots(production), result: DialogueTiming[] = [];
  for (const track of production.timeline.timeline.tracks) for (const clip of track.clips) {
    if (clip.source.kind !== "performance") continue;
    const source = clip.source;
    const performance = production.performances.find(p => p.id === source.performanceId);
    const slot = slots.filter(s => s.shotId === source.shotId);
    if (!performance || slot.length !== 1) throw new Error(`${clip.id}: performance or picture slot is missing or ambiguous.`);
    const timing = calculateDialogueTiming(slot[0]!,performance.provenance.outputTechnical.durationSec,source.leadInSec,source.timing);
    if (!timing.ok) throw new Error(`${clip.id}: ${timing.reason}`);
    result.push({ ...timing.timing, blockId: performance.target.blockId });
  }
  return result;
}

/** Revalidate immutable local bytes immediately before the existing export runner reads them. */
export async function validatePlacedPerformanceBytes(store: WorldStore, production: ProductionBundle,
  signal: AbortSignal = store.closingSignal, plan?: RenderPlan): Promise<void> {
  signal.throwIfAborted();
  if (production.timeline?.status !== "ready") return;
  // SPEC-038 R-93. The planned sound uses measured sample boundaries. A
  // rounded clip edge can miss speech that reaches the delivered window.
  // Audio-reactive effects also consume the original full-length analysis.
  const reaction = plan?.effectRender && deliveredEffectLayers(plan.effectRender).some(({ effect }) => effect.reaction.enabled);
  const delivered = plan && plan.scope.kind !== "production" && !reaction ? new Set(plan.audio.map(item => item.clipId)) : null;
  const checked = new Set<string>();
  const seen=new Set<string>();
  for (const track of production.timeline.timeline.tracks) for (const clip of track.clips) {
    signal.throwIfAborted();
    if (delivered && !delivered.has(clip.id)) continue;
    if (clip.source.kind !== "performance") continue;
    const choice = clip.source.takeSound;
    if (choice && !checked.has(choice.takeId)) {
      const pass = production.takes.find(item => item.id === choice.takeId);
      const path = pass?.media && `productions/${production.meta.id}/takes/${pass.id}/${pass.media}`;
      if (!path || !await hashContainedProductionMedia(store.dir, path, choice.sourceHash, signal).catch(() => null)) {
        throw new Error("Restore the original take audio or switch back to the master recordings.");
      }
      checked.add(choice.takeId);
    }
    if (seen.has(clip.source.performanceId)) continue;
    const source=clip.source; seen.add(source.performanceId);
    const performance=await readPerformance(store,production.meta.id,source.performanceId);
    const bytes=await readAudioBytes(await audioWorldPath(store.dir,`productions/${production.meta.id}/performances/${performance.id}/${performance.file}`),signal);
    if (audioHash(bytes)!==source.sourceHash || source.sourceHash!==performance.provenance.outputHash) throw new Error(`${performance.id}: immutable performance media changed; export refused.`);
  }
}

/** Duration suggestions enter the existing scene JSON proposal/rebase path, never direct authorship. */
export async function proposePerformanceDuration(store: WorldStore, request: Extract<ClientMessage,{kind:"propose-performance-duration"}>,
  worldChatOrigins?: import("@arke-studio/contracts").WorldChatProposalOrigin[]) {
  const production=store.getBundle().productions.find(p=>p.meta.id===request.productionId);
  const performance=await readPerformance(store,request.productionId,request.performanceId);
  const scene=production?.scenes.find(s=>s.id===performance.target.sceneId);
  const stem=production?.sceneFiles[performance.target.sceneId];
  if (!production || !scene || !stem || scene.version!==request.expectedSceneVersion || !currentPerformanceTarget(store,performance.target)) throw new Error("The authored line changed. Review the current scene before proposing timing.");
  const slot=dialogueSlots(production).find(s=>s.shotId===performance.target.shotId);
  if (slot && slot.source!=="shot-duration") throw new Error("This shot has an operational picture slot. Edit that slot on the timeline; authored fallback does not change anchored picture.");
  const path=`productions/${request.productionId}/scenes/${stem}.json`;
  const raw=await readFile(await audioWorldPath(store.dir,path),"utf8");
  const record=SceneRecordSchema.parse(JSON.parse(raw));
  if (record.version!==request.expectedSceneVersion) throw new Error("The scene changed before this proposal could be prepared.");
  const shot=orderedShots(record).find(s=>s.id===performance.target.shotId);
  if (!shot) throw new Error("The shot no longer exists.");
  const calculated=calculateDialogueTiming({shotId:shot.id,startSec:0,endSec:resolvedAuthoredDuration(shot),source:"shot-duration"},performance.provenance.outputTechnical.durationSec,request.leadInSec,request.timing);
  if (!calculated.ok) throw new Error(calculated.reason);
  const durationSec=calculated.timing.requiredMinimumSec;
  if (durationSec===resolvedAuthoredDuration(shot)) throw new Error("The authored duration already fits this performance and handle exactly.");
  const retimed=shot.staging ? stagingRetimed(shot.staging,durationSec,resolvedAuthoredDuration(shot)) : undefined;
  const next=editShot(record,{shotId:shot.id,change:{durationSec,...(retimed ? {staging:{...retimed,version:retimed.version+1}} : {})}});
  return new ProposalManager(store).stage({kind:"scene-edit",summary:`Set ${shot.id} to ${durationSec}s for reviewed dialogue timing`,source:"performance-timing",production:request.productionId,
    targets:[{path,content:JSON.stringify(next,null,2)+"\n",expectedBaseHash:sha256(raw)}], ...(worldChatOrigins ? { worldChatOrigins } : {})});
}
