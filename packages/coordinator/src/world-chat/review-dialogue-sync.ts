import { AGENT_MEDIA_LIMITS, AGENT_REVIEW_LIMITS, AGENT_SYNC_LIMITS, clipSourceInSec, resolvePictureTimeline, windowPlan,
  type AgentDialogueSync, type AgentMediaSource, type RenderPlan, type TimelineClip, type WorldBundle } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { measureSoundtrackSync } from "../media/measure-sync.js";
import { hashContainedProductionMedia, withContainedProductionMedia } from "../world/reference-files.js";
import type { InspectionSource } from "./media-inspection.js";
import { soundSourceOf } from "./review-sound.js";

type Resolve = (source: AgentMediaSource) => Promise<InspectionSource>;
type Shot = { startSec: number; endSec: number; clip: (TimelineClip & { startSec: number }) | null };
const RATE = 16000;
const unavailable = (reason: string): AgentDialogueSync => ({ status: "unavailable", reason });
const millis = (sec: number) => Math.round(sec * 1000) / 1000;

/** The canonical graph needs all its inputs alive together, including when one file is placed twice. */
async function withDialogueFiles(worldDir: string, paths: string[], bundle: WorldBundle, productionId: string, resolve: Resolve, signal: AbortSignal,
  render: (files: string[]) => Promise<Float32Array>): Promise<Float32Array> {
  const unique = [...new Set(paths)], opened = new Map<string, string>();
  async function open(i: number): Promise<Float32Array> {
    signal.throwIfAborted();
    const path = unique[i];
    if (path === undefined) return render(paths.map(file => opened.get(file)!));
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
    const inside = dialogue.filter(item => item.endSec > shot.startSec && item.startSec < shot.endSec);
    if (!inside.length) return unavailable("No placed dialogue overlaps this shot.");
    const startSec = Math.max(shot.startSec, Math.min(...inside.map(item => item.startSec)));
    const endSec = Math.min(shot.endSec, Math.max(...inside.map(item => item.endSec)), startSec + AGENT_MEDIA_LIMITS.intervalSeconds);
    const duration = endSec - startSec;
    if (duration < AGENT_SYNC_LIMITS.minOverlapSec) return unavailable("Too little overlapping dialogue for a correlation.");
    const picked = clip.source.kind === "shot" ? selected.get(clip.id) : undefined;
    const takeId = clip.source.kind === "take" ? clip.source.takeId : picked?.takeId;
    const source: AgentMediaSource | null = clip.source.kind === "artifact" ? { kind: "artifact", id: clip.source.artifactId }
      : takeId ? { kind: "production-take", productionId, takeId } : null;
    if (!source) return unavailable("The matching export does not identify an immutable picture soundtrack.");
    if (!tools.dialoguePcm || !tools.monoAudio) return unavailable("The local dialogue measurement is unavailable.");
    const window = windowPlan({ ...plan, audio: inside }, startSec, endSec, plan.scope);
    if (!window.audio.length) return unavailable("No placed dialogue overlaps the measured interval.");
    if (window.audio.length > 32 || window.audio.length > placementsLeft || duration > secondsLeft + .000001)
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
        const reference = await withDialogueFiles(worldDir, window.audio.map(item => item.path), bundle, productionId, resolve, signal,
          paths => tools.dialoguePcm!(window, paths, signal));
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
