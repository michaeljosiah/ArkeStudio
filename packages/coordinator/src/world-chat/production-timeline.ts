import { applyTimelineCommands, assembleSceneCommands, detachAudioCommands, sourceLengthFramesFor, ModelEditorRequestSchema,
  ulid, AUDIO_TRACK_KINDS, type ModelWorldChatAction, type ModelEditorRequest, type WorldChatPreparedAction,
  type ConversationActionCard, type ArkeGenerationBody, type ArkeCommandBodySchema, type ProductionBundle, type TimelineClipSource, type TimelineLibraryItem, type ShotSelection } from "@arke-studio/contracts";
import { z } from "zod";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteFile } from "../world/atomic.js";
import { ConversationActionIdSchema } from "@arke-studio/contracts";
import { conversationActionDigest } from "../arke-actions/digest.js";
import type { ConversationActionExecutionOutcome } from "../arke-actions/lifecycle.js";
import { WorldStateStaleError, type WorldStore } from "../world/store.js";
import { requestBase } from "../productions/editor-requests.js";
import { applyTimelineCommand } from "../productions/timeline.js";
import { dialogueTranscriptionInputs, validateDialogueTranscription, draftDialogueSubtitles, type TranscriptionPorts } from "../productions/transcription.js";
import { hashAudioFile } from "../audio/media-tools.js";
import { audioWorldPath } from "../audio/storage.js";

type Action = Extract<ModelWorldChatAction, { kind: "production-timeline-operation" }>;
type Prepared = Extract<WorldChatPreparedAction, { kind: "world-chat-production-timeline-operation" | "world-chat-production-timeline-transcribe" }>;
const SourceQuoteSchema = z.object({ frozenHash: z.string().min(1), sources: z.array(z.object({ path: z.string().min(1), hash: z.string().min(1) }).strict()).max(500) }).strict();
const sourceQuotePath = (store: WorldStore, actionId: string) => join(store.dir, ".history", "timeline-transcription", "prepared", `${ConversationActionIdSchema.parse(actionId)}.json`);
export async function discardProductionTranscriptionQuote(store: WorldStore, actionId: string): Promise<void> {
  await rm(sourceQuotePath(store, actionId), { force: true });
}
export const historyDigestFromCommitSource = (source: string | undefined): string | undefined => source?.match(/^(?:undo|redo):(sha256:[0-9a-f]{64})$/)?.[1];
function productionFor(store: WorldStore, id: string) {
  const production = store.getBundle().productions.find(p => p.meta.id === id);
  if (!production) throw new Error("This production is unavailable.");
  return production;
}
/** Only the source records this history entry or spoken window actually refers to. */
function relevantMedia(store: WorldStore, production: ProductionBundle, sources: (TimelineClipSource | TimelineLibraryItem)[], selections: (ShotSelection | null)[] = []) {
  const shotIds = new Set<string>(), takeIds = new Set<string>(), artifactIds = new Set<string>(), performanceIds = new Set<string>();
  for (const source of sources) {
    if (source.kind === "shot") shotIds.add(source.shotId);
    if (source.kind === "take") takeIds.add(source.takeId);
    if (source.kind === "artifact") artifactIds.add(source.artifactId);
    if (source.kind === "performance") performanceIds.add(source.performanceId);
  }
  const current = [...shotIds].map(id => [id, production.selections[id] ?? null] as const);
  for (const selection of [...selections, ...current.map(([, selection]) => selection)]) {
    if (selection?.acceptedTakeId) takeIds.add(selection.acceptedTakeId);
    if (selection?.startFrameTakeId) takeIds.add(selection.startFrameTakeId);
    if (selection?.startFrameArtifactId) artifactIds.add(selection.startFrameArtifactId);
  }
  for (const take of production.takes) if (takeIds.has(take.id) && take.segment) takeIds.add(take.segment.passTakeId);
  return {current,
    takes:production.takes.filter(take => takeIds.has(take.id)).map(take => [take, production.takeMediaInfo[take.id] ?? null]),
    artifacts:store.getBundle().artifacts.filter(art => artifactIds.has(art.id) || art.supersedes && artifactIds.has(art.supersedes))
      .map(({id, file, hash, kind, production, retiredAt, mediaInfo, supersedes}) => ({id, file, hash, kind, production, retiredAt, mediaInfo, supersedes})),
    performances:production.performances.filter(performance => performanceIds.has(performance.id))};
}

export function freezeProductionTimeline(store: WorldStore, action: Action): string {
  const production = productionFor(store, action.productionId);
  if (production.timeline?.status !== "ready") throw new Error("This operation needs a saved timeline.");
  const timeline = production.timeline.timeline;
  const request = action.request;
  let evidence;
  if (request.operation === "transcribe") {
    const { dialogue, plan } = dialogueTranscriptionInputs(store, action.productionId);
    const clips = new Set<string>(dialogue.map(clip => clip.id));
    evidence = {rate:timeline.frameRate, language:request.language,
      destination:timeline.tracks.find(track => track.id === request.trackId) ?? request.trackId,
      dialogue, windows:plan.audio.filter(item => item.clipId && clips.has(item.clipId)),
      media:relevantMedia(store, production, dialogue.map(clip => clip.source))};
  } else if (request.operation === "undo" || request.operation === "redo") {
    const entry = timeline.history[request.operation].at(-1);
    if (!entry) throw new Error(`There is nothing to ${request.operation}.`);
    const sources: (TimelineClipSource | TimelineLibraryItem)[] = [];
    const selections: (ShotSelection | null)[] = [];
    if (entry.kind === "move") {
      for (const clip of timeline.tracks.find(track => track.id === entry.trackId)?.clips ?? []) {
        if (clip.id === entry.clipId || clip.id === entry.swappedWithClipId) sources.push(clip.source);
      }
    } else {
      for (const change of entry.clips) for (const clip of [change.before, change.after]) if (clip) sources.push(clip.source);
      // A mute/level changes what the track plays while leaving its clips in place.
      // A solo or master-mix change can also restore audio on the other tracks.
      const changedTracks = new Set(entry.tracks.map(change => change.trackId));
      const changesMix = !!entry.mix || entry.tracks.some(change => change.before?.solo !== change.after?.solo);
      for (const track of timeline.tracks) {
        if (changedTracks.has(track.id) || changesMix && (track.kind === "picture" || AUDIO_TRACK_KINDS.has(track.kind))) {
          for (const clip of track.clips) sources.push(clip.source);
        }
      }
      for (const change of entry.selections) {
        sources.push({kind:"shot", shotId:change.shotId});
        selections.push(change.before, change.after);
      }
      if (entry.library) sources.push(...entry.library.before, ...entry.library.after);
    }
    evidence = {revision:timeline.revision, operation:request.operation, entry, media:relevantMedia(store, production, sources, selections)};
  } else throw new Error("Only timeline history and dialogue transcription use this review fence.");
  return "timeline-v2:" + conversationActionDigest(evidence);
}

function stillCurrent(store: WorldStore, prepared: Prepared): boolean {
  if (prepared.frozenHash.startsWith("timeline-v2:")) return prepared.frozenHash === freezeProductionTimeline(store, prepared.action);
  // A previously approved card can only prove the broader snapshot it captured.
  return prepared.frozenHash === conversationActionDigest({production:productionFor(store, prepared.action.productionId), artifacts:store.getBundle().artifacts});
}
export function productionHistoryDigest(store: WorldStore, action: Action): string | undefined {
  const request = action.request;
  if (request.operation !== "undo" && request.operation !== "redo") return undefined;
  const state = productionFor(store, action.productionId).timeline;
  const entry = state?.status === "ready" ? state.timeline.history[request.operation].at(-1) : undefined;
  if (!entry) throw new Error(`There is nothing to ${request.operation}.`);
  return conversationActionDigest(entry);
}

/** SPEC-051 R-32/R-34: compile conveniences into the ordinary, atomically approved editor request. */
export function compileProductionTimelineRequest(store: WorldStore, action: Action, actionId = ulid()): ModelEditorRequest {
  const production = productionFor(store, action.productionId);
  const base = requestBase(store, production);
  const request = action.request;
  const suffix = actionId.replace(/^act_/, "");
  const commands: ModelEditorRequest["commands"] = [];
  let summary: string;
  if (request.operation === "assemble") {
    if (production.spine) throw new Error("Scene assembly is for a story timeline; this production follows a master song.");
    if (new Set(request.sceneIds).size !== request.sceneIds.length) throw new Error("Name each scene once, in the desired order.");
    let timeline = base.timeline;
    const titles: string[] = [];
    for (const sceneId of request.sceneIds) {
      // A single series scene follows Lay out. A sequence still promises the person's order (SPEC-051 T-7).
      const place = request.sceneIds.length === 1 && production.episodes.length > 0 ? "between" : "end";
      const result = assembleSceneCommands({ production, timeline, sceneId, artifacts: store.getBundle().artifacts, place });
      if ("refused" in result) throw new Error(result.refused);
      commands.push(...result.commands);
      if (commands.length > 50) throw new Error("This assembly exceeds 50 editor commands. Ask for fewer scenes per card.");
      timeline = applyTimelineCommands(timeline, result.commands);
      titles.push(production.scenes.find(s => s.id === sceneId)!.title);
    }
    summary = `Assemble scenes in order: ${titles.join(" → ")}`;
  } else if (request.operation === "overlay-place") {
    const track = base.timeline.tracks.find(t => t.id === request.trackId);
    if (track?.kind !== "picture") throw new Error("Place a picture overlay on a named picture track.");
    const artifact = store.getBundle().artifacts.find(a => a.id === request.artifactId && !a.retiredAt && (!a.production || a.production === action.productionId));
    if (!artifact || !["image", "video", "board"].includes(artifact.kind)) throw new Error("Choose an available picture artifact in this production.");
    const clip = { id: `cl_overlay_${suffix}` as const, source: { kind: "artifact" as const, artifactId: artifact.id, label: artifact.file },
      startFrame: request.startFrame, durationFrames: request.durationFrames, sourceInFrames: request.sourceInFrames, gainDb: 0, audio: "keep" as const };
    const available = artifact.kind === "video" ? sourceLengthFramesFor(production, store.getBundle().artifacts)(clip) : undefined;
    if (available !== undefined && clip.sourceInFrames + clip.durationFrames > available) throw new Error("The overlay window extends beyond the measured video. Choose a shorter window or earlier source in.");
    commands.push({ kind: "place", trackId: request.trackId, clip });
    summary = `Place ${artifact.file} at frame ${request.startFrame}`;
  } else if ("clipId" in request) {
    const track = base.timeline.tracks.find(t => t.clips.some(c => c.id === request.clipId));
    const clip = track?.clips.find(c => c.id === request.clipId);
    if (track?.kind !== "picture" || clip?.source.kind !== "artifact") throw new Error("Choose a picture overlay artifact clip.");
    summary = `${request.operation.replaceAll("-", " ")}: ${clip.source.label ?? clip.id}`;
    if (request.operation === "overlay-move") commands.push({ kind: "move-to-frame", clipId: clip.id, startFrame: request.startFrame });
    else if (request.operation === "overlay-remove") commands.push({ kind: "delete", clipId: clip.id });
    else if (request.operation === "overlay-split-audio") {
      // A new neutral audio track preserves the overlay sound's role instead of adopting an
      // unrelated music/dialogue track's default; rejoin can then verify the unchanged twin.
      const split = detachAudioCommands(production, base.timeline, store.getBundle().artifacts, clip.id, `cl_overlay_audio_${suffix}`, true);
      if (split.some(c => c.kind === "detach-audio")) throw new Error("Audio split must resolve to ordinary editor commands.");
      commands.push(...split as ModelEditorRequest["commands"]);
    } else if (request.operation === "overlay-rejoin-audio") {
      const audioTrack = base.timeline.tracks.find(t => t.clips.some(c => c.id === request.audioClipId));
      const audio = audioTrack?.clips.find(c => c.id === request.audioClipId);
      if (!audioTrack || !AUDIO_TRACK_KINDS.has(audioTrack.kind) || audioTrack.muted || audioTrack.solo || audio?.source.kind !== "artifact" || audio.source.artifactId !== clip.source.artifactId ||
        audio.startFrame !== clip.startFrame || audio.durationFrames !== clip.durationFrames || audio.sourceInFrames !== clip.sourceInFrames ||
        // A faded twin is edited sound: kept picture sound has no fade to carry it (SPEC-038 R-39), so rejoining would drop it. A tamed one the same (R-85).
        (audio.gainDb ?? 0) !== (clip.gainDb ?? 0) || audio.soundFade !== undefined || audio.soundGate !== undefined || audio.soundTame !== undefined || (audio.role ?? "unspecified") !== (clip.role ?? "unspecified") || audio.audio === "mute" || clip.audio !== "mute" ||
        // And a twin under a ride on its track: a picture's own sound has no level to ride (R-83), so rejoining would drop the ride over it.
        (audioTrack.rides ?? []).some(ride => ride.startFrame < audio.startFrame + audio.durationFrames && ride.startFrame + ride.durationFrames > audio.startFrame)) throw new Error("Rejoin requires the unchanged audio twin of this muted overlay. Independently edited audio must be kept.");
      commands.push({ kind: "set-clip-audio", clipId: clip.id, audio: "keep" }, { kind: "delete", clipId: audio.id });
      if (audioTrack.clips.length === 1 && !(audioTrack.cues?.length)) commands.push({ kind: "remove-track", trackId: audioTrack.id });
    }
  } else throw new Error("Transcription and history use their own approval card.");
  return ModelEditorRequestSchema.parse({ summary: summary.slice(0, 500), commands });
}

export async function productionTimelineBody(store: WorldStore, prepared: Prepared, ports: TranscriptionPorts, actionId: string): Promise<ArkeGenerationBody | z.infer<typeof ArkeCommandBodySchema>> {
  if (!stillCurrent(store, prepared)) throw new Error("The timeline, sources or history changed. Prepare a fresh card.");
  const production = productionFor(store, prepared.action.productionId);
  if (production.timeline?.status !== "ready") throw new Error("This operation needs a saved timeline.");
  const request = prepared.action.request;
  if (request.operation === "transcribe") {
    if (!ports.transcribe) throw new Error("Local Voxa speech-to-text is unavailable in this host.");
    const { dialogue, plan } = validateDialogueTranscription(store, production.meta.id, request.trackId, request.language, ports);
    const paths = [...new Set(dialogue.map(clip => plan.audio.find(item => item.clipId === clip.id)!.path))];
    if (paths.length > 500) throw new Error("This transcription exceeds 500 source files. Prepare a smaller dialogue cut first.");
    const sources = await Promise.all(paths.map(async path => ({ path, hash: (await hashAudioFile(await audioWorldPath(store.dir, path), store.closingSignal)).hash })));
    const quote = SourceQuoteSchema.parse({ frozenHash: prepared.frozenHash, sources });
    const quotePath = sourceQuotePath(store, actionId);
    const raw = await readFile(quotePath, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return null; throw error; });
    if (raw !== null && conversationActionDigest(SourceQuoteSchema.parse(JSON.parse(raw))) !== conversationActionDigest(quote)) throw new Error("The approved dialogue source bytes changed.");
    if (raw === null) await store.ownedWrite(() => atomicWriteFile(quotePath, `${JSON.stringify(quote, null, 2)}\n`));
    return { family: "generation", medium: "document", purpose: "Draft subtitles from dialogue", prompt: "Transcribe only the audible dialogue windows in this cut.",
      provider: "Local Voxa", model: "Voxa speech-to-text", references: dialogue.map(c => ({ id: c.id, role: `Audible dialogue · frames ${c.startFrame}–${c.startFrame + c.durationFrames} · source in ${plan.audio.find(item => item.clipId === c.id)!.sourceInSec}s` })), quantity: dialogue.length,
      options: [{ label: "Subtitle track", value: request.trackId }, { label: "Language", value: request.language }],
      output: "Editable subtitle cues, cited to their dialogue clips, in one undoable timeline revision.", privacy: ["Audio is processed by the local Voxa sidecar. No provider upload or network transcription request."],
      cost: "$0 provider charge · local compute", estimatedMicroUsd: 0, currency: "USD", enforceableCapMicroUsd: 0, estimateMayVary: false,
      quoteDigest: conversationActionDigest(quote),
      cancellationSupported: false, deterministicInputs: [prepared.frozenHash.startsWith("timeline-v2:") ? "Audible dialogue windows and destination" : `Timeline r${production.timeline.timeline.revision}`, `${sources.length} immutable source files`] };
  }
  if (request.operation !== "undo" && request.operation !== "redo") throw new Error("Use an editor request for assembly and overlays.");
  const entry = production.timeline.timeline.history[request.operation].at(-1);
  if (!entry) throw new Error(`There is nothing to ${request.operation}.`);
  const label = entry.kind === "change" ? entry.label : `Move ${entry.clipId} ${entry.direction}`;
  return { family: "command", commands: [{ label: `${request.operation === "undo" ? "Undo" : "Redo"} ${label}`.slice(0,200), detail: `Exactly this history entry at timeline r${production.timeline.timeline.revision}` }],
    expectedResult: `${request.operation === "undo" ? "Restore the state before" : "Reapply"} “${label}” as one native history operation.`, undoAvailable: true };
}

export async function executeProductionTimeline(store: WorldStore, prepared: Prepared, card: ConversationActionCard, ports: TranscriptionPorts): Promise<ConversationActionExecutionOutcome> {
  const body = await productionTimelineBody(store, prepared, ports, card.actionId);
  if (conversationActionDigest(body) !== conversationActionDigest(card.shown.body)) return { status: "stale", detail: "The approved timeline operation or dialogue quote changed. Prepare a fresh card." };
  const production = productionFor(store, prepared.action.productionId);
  if (production.timeline?.status !== "ready") throw new Error("The saved timeline is unavailable.");
  const request = prepared.action.request;
  const quote = request.operation === "transcribe" ? SourceQuoteSchema.parse(JSON.parse(await readFile(sourceQuotePath(store, card.actionId), "utf8"))) : null;
  const validate = async () => {
    if (!stillCurrent(store, prepared)) throw new WorldStateStaleError("The approved timeline changed before it could be written.");
    for (const source of quote?.sources ?? []) if ((await hashAudioFile(await audioWorldPath(store.dir, source.path), store.closingSignal)).hash !== source.hash) throw new WorldStateStaleError("The approved dialogue bytes changed before they could be written.");
  };
  if (request.operation === "transcribe") {
    const commands = await draftDialogueSubtitles(store, production.meta.id, request.trackId, request.language, ports);
    await applyTimelineCommand(store, production.meta.id, { kind: "commands", commands, baseRevision: production.timeline.timeline.revision,
      sourceFingerprint: requestBase(store, production).sourceFingerprint, requestId: card.actionId, label: "Draft subtitles from dialogue" }, validate);
  } else if (request.operation === "undo" || request.operation === "redo") {
    await applyTimelineCommand(store, production.meta.id, { kind: request.operation, baseRevision: production.timeline.timeline.revision, requestId: card.actionId,
      expectedEntryDigest: prepared.historyEntryDigest }, validate);
  } else throw new Error("This operation needs the editor request authority.");
  return { status: "completed", receipt: { kind: request.operation === "transcribe" ? "timeline-command" : "timeline-history", id: card.actionId,
    ...(prepared.historyEntryDigest ? { digest: prepared.historyEntryDigest } : {}),
    summary: request.operation === "transcribe" ? "Editable local subtitle drafts were added to the timeline." : `The named ${request.operation} completed.` } };
}
