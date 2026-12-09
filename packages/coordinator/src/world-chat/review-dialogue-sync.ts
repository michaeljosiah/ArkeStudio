import { AGENT_MEDIA_LIMITS, AGENT_REVIEW_LIMITS, AGENT_SYNC_LIMITS, clipSourceInSec, resolvePictureTimeline, windowPlan,
  type AgentDialogueSync, type AgentMediaInventory, type AgentMediaRegion, type AgentMediaSource, type AgentMouthSync, type RenderPlan, type TimelineClip, type WorldBundle } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { measureMouthSync, measureSoundtrackSync } from "../media/measure-sync.js";
import { hashContainedProductionMedia, withContainedProductionMedia } from "../world/reference-files.js";
import type { InspectionSource } from "./media-inspection.js";
import { soundSourceOf } from "./review-sound.js";

type Resolve = (source: AgentMediaSource) => Promise<InspectionSource>;
type Shot = { startSec: number; endSec: number; clip: (TimelineClip & { startSec: number }) | null };
const RATE = 16000;
const unavailable = (reason: string): AgentDialogueSync => ({ status: "unavailable", reason });
const millis = (sec: number) => Math.round(sec * 1000) / 1000;

/** The canonical graph needs all its inputs alive together, including when one file is placed twice. */
async function renderDialogue(worldDir: string, window: RenderPlan, bundle: WorldBundle, productionId: string, resolve: Resolve, signal: AbortSignal,
  render: NonNullable<AgentMediaTools["dialoguePcm"]>): Promise<Float32Array> {
  const paths = window.audio.map(item => item.path);
  const unique = [...new Set(paths)], opened = new Map<string, string>();
  async function open(i: number): Promise<Float32Array> {
    signal.throwIfAborted();
    const path = unique[i];
    if (path === undefined) return render(window, paths.map(file => opened.get(file)!), signal);
    const identity = soundSourceOf(bundle, productionId, path);
    if (!identity) throw new Error("Unidentified dialogue source");
    const source = await resolve(identity);
    if (source.path !== path) throw new Error("Dialogue source identity changed");
    return withContainedProductionMedia(worldDir, path, source.expectedHash, signal, async snapshot => {
      opened.set(path, snapshot.path);
      const samples = await open(i + 1);
      await hashContainedProductionMedia(worldDir, path, snapshot.sourceHash, signal);
      return samples;
    });
  }
  return open(0);
}

/** Clip the placed dialogue, including its source trims and mix automation, onto the local comparison clock. */
function dialogueWindow(plan: RenderPlan, rows: RenderPlan["audio"], shot: Pick<Shot, "startSec" | "endSec">, mode: "soundtrack" | "mouth") {
  const inside = rows.filter(item => item.role === "dialogue" && item.endSec > shot.startSec && item.startSec < shot.endSec);
  if (!inside.length) return { reason: "No placed dialogue overlaps this shot." } as const;
  const startSec = Math.max(shot.startSec, Math.min(...inside.map(item => item.startSec)));
  let endSec = Math.min(shot.endSec, Math.max(...inside.map(item => item.endSec)));
  if (mode === "mouth" && endSec - startSec > AGENT_MEDIA_LIMITS.intervalSeconds + .000001)
    return { reason: "The mouth comparison covers at most 60 s. Choose a shorter review window." } as const;
  endSec = Math.min(endSec, startSec + AGENT_MEDIA_LIMITS.intervalSeconds);
  if (endSec - startSec < AGENT_SYNC_LIMITS.minOverlapSec) return { reason: "Too little overlapping dialogue for a correlation." } as const;
  // windowPlan advances sourceInSec for a cut head. Keep the original delivered seek on each
  // placement too: the renderer may have started with an audio stream later than that seek.
  const inputs = inside.map(item => ({ ...item, deliverySourceInSec: item.sourceInSec }));
  const window = windowPlan({ ...plan, audio: inputs }, startSec, endSec, plan.scope);
  if (!window.audio.length) return { reason: "No placed dialogue overlaps the measured interval." } as const;
  if (window.audio.length > 32) return { reason: "The dialogue comparison budget is full; review a shorter window." } as const;
  return { startSec, endSec, window } as const;
}

/** The caller identified a region in the delivered film. Neither a take's own audio nor its individual pixels enter this measurement. */
export async function mouthSyncOnExport(worldDir: string, bundle: WorldBundle, productionId: string, plan: RenderPlan, tools: AgentMediaTools, resolve: Resolve,
  film: { path: string; video: AgentMediaInventory["streams"][number]; decodeOffsetSec: number }, shot: Pick<Shot, "startSec" | "endSec">,
  region: AgentMediaRegion, signal: AbortSignal): Promise<AgentMouthSync> {
  const refuse = (reason: string) => ({ status: "unavailable" as const, region, reason });
  if (!tools.dialoguePcm || !tools.grayFrames) return refuse("Local mouth-region or dialogue measurement is unavailable.");
  if (shot.endSec <= shot.startSec) return refuse("The export has no audio covering this shot.");
  const span = dialogueWindow(plan, plan.audio, shot, "mouth");
  if (span.reason) return refuse(span.reason);
  const { startSec, endSec, window } = span;
  const fps = AGENT_SYNC_LIMITS.mouthFps;
  try {
    const reference = await renderDialogue(worldDir, window, bundle, productionId, resolve, signal, tools.dialoguePcm);
    const video = await tools.grayFrames(film.path, film.video, film.decodeOffsetSec + startSec, film.decodeOffsetSec + endSec,
      { fps, edge: AGENT_SYNC_LIMITS.mouthEdge, region }, signal);
    const covered = Math.min(video.frames.length / fps, reference.length / RATE, endSec - startSec);
    // The reported interval is what both decoders covered. The estimator uses its complete 40 ms steps.
    const frames = Math.floor(covered * fps + 1e-6);
    const measured = measureMouthSync(video.frames.slice(0, frames), fps, reference.subarray(0, Math.round(frames / fps * RATE)), RATE, AGENT_SYNC_LIMITS.defaultMaxLagSec);
    if (measured.lagSec === null || measured.correlation === null) return refuse("The selected region or placed dialogue has too little changing signal for a correlation.");
    return { status: "measured", region, range: { startSec: millis(startSec), endSec: millis(startSec + covered) },
      stepSec: measured.stepSec, lagSec: measured.lagSec, correlation: measured.correlation, follows: measured.follows };
  } catch (error) {
    if (signal.aborted) throw error;
    return refuse("The exported region or placed dialogue could not be verified and decoded.");
  }
}

/** The matched export's plan is on its own film clock, including when it begins partway through the production. */
export function dialogueSyncReader(worldDir: string, bundle: WorldBundle, productionId: string, plan: RenderPlan, rate: number,
  from: number, to: number, tools: AgentMediaTools, resolve: Resolve): ((shot: Shot, signal: AbortSignal) => Promise<AgentDialogueSync>) | null {
  const dialogue = plan.audio.filter(item => item.role === "dialogue" && item.endSec > from && item.startSec < to);
  if (!dialogue.length) return null;
  const production = bundle.productions.find(item => item.meta.id === productionId);
  const entries = production?.timeline?.status === "ready" ? resolvePictureTimeline(production, production.timeline, bundle.artifacts).entries : [];
  const selected = new Map(entries.filter(entry => !entry.hole && entry.media).map(entry => [entry.clipId, entry]));
  // Layered pictures can repeat the same seconds many times. Bound both the derivative seconds
  // and the number of opened inputs across one review, in addition to its existing shot limit.
  let secondsLeft = AGENT_REVIEW_LIMITS.maxSeconds, placementsLeft = AGENT_REVIEW_LIMITS.maxShots * 2;
  return async (shot, signal) => {
    const clip = shot.clip;
    if (!clip || clip.reverse || (clip.speed ?? 1) !== 1) return unavailable("No normal-speed picture soundtrack could be established for this shot.");
    const span = dialogueWindow(plan, dialogue, shot, "soundtrack");
    if (span.reason) return unavailable(span.reason);
    const { startSec, endSec, window } = span;
    const duration = endSec - startSec;
    const picked = clip.source.kind === "shot" ? selected.get(clip.id) : undefined;
    const takeId = clip.source.kind === "take" ? clip.source.takeId : picked?.takeId;
    const source: AgentMediaSource | null = clip.source.kind === "artifact" ? { kind: "artifact", id: clip.source.artifactId }
      : takeId ? { kind: "production-take", productionId, takeId } : null;
    if (!source) return unavailable("The matching export does not identify an immutable picture soundtrack.");
    if (!tools.dialoguePcm || !tools.monoAudio) return unavailable("The local dialogue measurement is unavailable.");
    if (window.audio.length > placementsLeft || duration > secondsLeft + .000001)
      return unavailable("The dialogue comparison budget is full; review a shorter window.");
    secondsLeft -= duration;
    placementsLeft -= window.audio.length;
    try {
      const own = await resolve(source);
      if (picked?.media && picked.media.path !== own.path) return unavailable("The selected take no longer names the exported picture source.");
      return await withContainedProductionMedia(worldDir, own.path, own.expectedHash, signal, async snapshot => {
        const inventory = await tools.probe(snapshot.path, signal), streams = inventory.streams.filter(stream => stream.kind === "audio");
        if (streams.length !== 1) return unavailable(streams.length ? "The picture source has multiple possible audio streams." : "The picture source has no audio stream.");
        const stream = streams[0]!, offset = clip.source.kind === "take" ? clip.source.offsetSec ?? 0 : 0;
        const sourceIn = (picked?.media ? picked.media.inSec ?? 0 : own.startSec + offset + clipSourceInSec(clip, rate)) + startSec - clip.startSec;
        const sourceEnd = Math.min(picked?.media?.outSec ?? Infinity, own.endSec ?? Infinity,
          stream.durationSec === null ? inventory.durationSec ?? Infinity : (stream.startTimeSec ?? 0) + stream.durationSec);
        const head = Math.max(0, (stream.startTimeSec ?? 0) - sourceIn);
        const usable = Math.min(duration, sourceEnd - sourceIn) - head;
        if (usable < AGENT_SYNC_LIMITS.minOverlapSec) return unavailable("The picture source has too little audio inside the dialogue interval.");
        const original = await tools.monoAudio!(snapshot.path, stream, sourceIn + head, sourceIn + head + usable, RATE, signal);
        const reference = await renderDialogue(worldDir, window, bundle, productionId, resolve, signal, tools.dialoguePcm!);
        await hashContainedProductionMedia(worldDir, own.path, snapshot.sourceHash, signal);
        const offsetFrames = Math.round(head * RATE);
        const frames = Math.min(original.length, reference.length - offsetFrames, Math.round(usable * RATE));
        const measured = measureSoundtrackSync(original.subarray(0, frames), reference.subarray(offsetFrames, offsetFrames + frames), RATE, AGENT_SYNC_LIMITS.defaultMaxLagSec);
        if (measured.lagSec === null || measured.correlation === null) return unavailable("The source or isolated dialogue has too little changing signal for a correlation.");
        return { status: "measured", source, sourceHash: snapshot.sourceHash, range: { startSec: millis(startSec + head), endSec: millis(startSec + head + frames / RATE) },
          lagSec: measured.lagSec, correlation: measured.correlation, follows: measured.follows };
      });
    } catch (error) {
      if (signal.aborted) throw error;
      return unavailable("The picture soundtrack or a placed dialogue source could not be verified and decoded.");
    }
  };
}
