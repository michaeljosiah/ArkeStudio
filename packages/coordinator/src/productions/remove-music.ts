import { createHash } from "node:crypto";
import { access, mkdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  clipMusicSource, estimateMicroUsd, migrateLegacyCut, removeMusicCommands, ReferenceMediaBindingsSchema, separationPricedSeconds,
  storyTimelineFingerprint, TimelineOperationRefused, ulid,
  type ArtifactSidecar, type ClipMusicSource, type Job, type ManifestModel, type ProductionBundle, type ProductionTimeline, type TimelineClipId,
} from "@arke-studio/contracts";
import { fileGeneratedArtifact } from "../artifacts/filing.js";
import type { MediaProbe } from "../media/probe.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import type { FfmpegRunner } from "../takes/export.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "./timeline.js";

/**
 * Remove music (issue 3564): a clip's own sound is sent to Seed Audio 1.5's stem separation on
 * Higgsfield, and the dialogue that comes back replaces it in the Cut. Priced first, made only
 * against the token quoted, filed as the production's artifact, and placed by ordinary timeline
 * commands, so one Undo takes the placement back and the dialogue stays on the shelf.
 */
export const REMOVE_MUSIC_MODEL = "seed_audio_1_5_separation";
/** The words that kept every word and laugh of the film's twelve clips on 2026-12-08. */
export const REMOVE_MUSIC_PROMPT =
  "Separate the dialogue from the background music. Keep every spoken word and the room's own sounds (crowd voices, glasses, footsteps); remove the music completely.";
const TARGET = "clip-stem";

export interface RemoveMusicInput {
  clipId: TimelineClipId;
  quoteOnly?: boolean;
  quoteToken?: string;
}
export interface RemoveMusicDeps {
  worldId: string;
  models: readonly ManifestModel[];
  ffmpeg: FfmpegRunner | null;
  mediaProbe: MediaProbe | null;
  /** Why the separation cannot be sent now (Higgsfield signed out, the model turned off), or null. */
  unavailable?: (model: ManifestModel) => string | null;
  enqueue: (input: EnqueueInput) => Promise<string>;
  /** Resolves at the job's end; rejects, letting the job run on, when `signal` aborts. */
  waitForJob: (jobId: string, signal?: AbortSignal) => Promise<Job>;
  /** The queue's jobs that match, in any state: one still running, or paid for and never filed. */
  jobs?: (match: (job: Job) => boolean) => Job[];
  /** Said once a separation is under way, so the Cut can show it. */
  onRunning?: () => void;
  /**
   * Aborts when the world closes or the Studio stops. The press stops waiting then and lets its
   * command end, so shutdown is not held on a separation that may take minutes; the job stays in
   * the queue, and the next press files what it made (codex on PR 3565).
   */
  signal?: AbortSignal;
  /**
   * The presses under way, by world, production, clip and stretch: a second press on the same
   * stretch joins the first rather than buying it again. Two presses can both miss each other's
   * job in the queue while the first is still cutting its MP3 (codex on PR 3565).
   */
  running?: Map<string, Promise<RemoveMusicResult>>;
}
export type RemoveMusicResult =
  | { disposition: "quoted"; quote: { token: string; estimatedMicroUsd: number; durationSec: number } }
  | { disposition: "made"; artifactId: string; placed: boolean; reason?: string };

/** What a separation is of: the recording and the stretch of its file. Two presses on the same stretch are one purchase. */
type Stretch = Pick<ClipMusicSource, "from" | "path"> & { inSec: number; durationSec: number };
const stretchOf = (source: ClipMusicSource): Stretch => ({
  from: source.from, path: source.path, inSec: Math.round(source.inSec * 1000) / 1000, durationSec: Math.round(source.durationSec * 1000) / 1000,
});
const sameStretch = (a: Stretch, b: Stretch) => JSON.stringify([a.from, a.path, a.inSec, a.durationSec]) === JSON.stringify([b.from, b.path, b.inSec, b.durationSec]);

/** The Cut as the next write will read it, legacy placements folded in, as the editor shows it. */
function cutOf(store: WorldStore, productionId: string): { production: ProductionBundle; timeline: ProductionTimeline } {
  const production = store.getBundle().productions.find(candidate => candidate.meta.id === productionId);
  if (!production) throw new Error("That production is no longer in this world");
  if (production.timeline?.status !== "ready") throw new Error("This production's Cut has no clips yet");
  return { production, timeline: migrateLegacyCut(production.timeline.timeline, production, store.getBundle().artifacts).timeline };
}

function sourceFor(store: WorldStore, productionId: string, clipId: TimelineClipId, model: ManifestModel) {
  const { production, timeline } = cutOf(store, productionId);
  try {
    return { production, timeline, source: clipMusicSource(production, timeline, store.getBundle().artifacts, clipId, model.limits.maxReferenceAudioFileSec ?? 0) };
  } catch (error) {
    throw new Error(error instanceof TimelineOperationRefused ? error.reason : error instanceof Error ? error.message : String(error));
  }
}

export async function removeClipMusic(store: WorldStore, productionId: string, input: RemoveMusicInput, deps: RemoveMusicDeps): Promise<RemoveMusicResult> {
  const model = deps.models.find(candidate => candidate.provider === "higgsfield" && candidate.id === REMOVE_MUSIC_MODEL);
  if (!model) throw new Error("Remove music is not available in this build");
  const { source } = sourceFor(store, productionId, input.clipId, model);
  const stretch = stretchOf(source);
  // Priced a second past the recording's own whole seconds (separationPricedSeconds), which also
  // holds the few milliseconds the MP3 cut may run past the stretch it was asked for.
  const estimatedMicroUsd = estimateMicroUsd(model, { durationSec: separationPricedSeconds(stretch.durationSec) });
  const token = createHash("sha256").update(JSON.stringify([deps.worldId, productionId, input.clipId, stretch, model.id, estimatedMicroUsd])).digest("hex");
  if (input.quoteOnly || input.quoteToken !== token) return { disposition: "quoted", quote: { token, estimatedMicroUsd, durationSec: stretch.durationSec } };

  // Taken before anything awaits, so a second press on the same stretch finds this one.
  const key = JSON.stringify([deps.worldId, productionId, input.clipId, stretch]);
  const joined = deps.running?.get(key);
  if (joined !== undefined) {
    deps.onRunning?.();
    return joined;
  }
  const run = separate(store, productionId, input.clipId, source, stretch, model, estimatedMicroUsd, deps);
  deps.running?.set(key, run);
  try { return await run; }
  finally { if (deps.running?.get(key) === run) deps.running.delete(key); }
}

async function separate(store: WorldStore, productionId: string, clipId: TimelineClipId, source: ClipMusicSource, stretch: Stretch,
  model: ManifestModel, estimatedMicroUsd: number, deps: RemoveMusicDeps): Promise<RemoveMusicResult> {
  const refusal = deps.unavailable?.(model);
  if (refusal) throw new Error(refusal);
  const wait = async (jobId: string) => {
    try { return await deps.waitForJob(jobId, deps.signal); }
    catch (error) {
      if (deps.signal?.aborted) throw new Error("Stopped waiting. The separation carries on, and the next press files it");
      throw error;
    }
  };
  // A separation of this stretch still running is waited for, and one paid for and landed but
  // never filed — the process stopped between — is filed, rather than either being bought again.
  let job = await priorSeparation(store, productionId, clipId, stretch, deps);
  if (job === null) {
    const queued = await sendSeparation(store, productionId, clipId, source, stretch, model, estimatedMicroUsd, deps);
    deps.onRunning?.();
    job = await wait(queued);
  } else if (job.status !== "succeeded") {
    deps.onRunning?.();
    job = await wait(job.id);
  }
  const sent = sentFile(job);
  if (job.status !== "succeeded" || job.landedFiles?.[0] === undefined) {
    if (sent !== null) await unlink(toExtendedLength(join(store.dir, fromPortable(sent)))).catch(() => {});
    throw new Error(job.status === "cancelled" ? "Stopped" : "The separation failed · open Activity for details");
  }
  const artifact = await fileStem(store, productionId, source, stretch, model, job, deps.mediaProbe);
  if (sent !== null) await unlink(toExtendedLength(join(store.dir, fromPortable(sent)))).catch(() => {});
  return { disposition: "made", artifactId: artifact.id, ...await placeStem(store, productionId, clipId, stretch, model, artifact) };
}

/** A job for exactly this stretch of this clip that is still under way, or landed and unfiled. */
async function priorSeparation(store: WorldStore, productionId: string, clipId: string, stretch: Stretch, deps: RemoveMusicDeps): Promise<Job | null> {
  const filed = new Set(store.getBundle().artifacts.flatMap(artifact => artifact.generation?.source === "stem" && artifact.generation.jobId ? [artifact.generation.jobId] : []));
  const same = (job: Job) => job.target.kind === TARGET && job.target.id === clipId && job.worldId === deps.worldId && job.productionId === productionId &&
    job.model === REMOVE_MUSIC_MODEL && !filed.has(job.id) &&
    sameStretch({ from: job.params["from"] as Stretch["from"], path: String(job.params["path"]), inSec: Number(job.params["inSec"]), durationSec: Number(job.params["durationSec"]) }, stretch);
  for (const job of [...(deps.jobs?.(same) ?? [])].reverse()) {
    if (["queued", "submitting", "running", "needs-reconciliation"].includes(job.status)) return job;
    const landed = job.status === "succeeded" ? job.landedFiles?.[0] : undefined;
    if (landed && await access(toExtendedLength(join(store.dir, fromPortable(landed)))).then(() => true, () => false)) return job;
  }
  return null;
}

/**
 * The clip's stretch cut to MP3 inside the world and queued. MP3, because a WAV sent to
 * Higgsfield's upload fails its signature check (issue 3394); 320k stereo at 44.1 kHz, the cut the
 * film's clips were separated from. The cut is made under the world's `.staging`, where the queue
 * reads a recording at submit, byte for byte against the hash bound here.
 */
async function sendSeparation(store: WorldStore, productionId: string, clipId: string, source: ClipMusicSource, stretch: Stretch,
  model: ManifestModel, estimatedMicroUsd: number, deps: RemoveMusicDeps): Promise<string> {
  if (!deps.ffmpeg || !deps.mediaProbe?.info) throw new Error("Remove music needs the Studio's media tools");
  const dir = `.staging/remove-music/${productionId}`, name = ulid();
  const cut = `${dir}/${name}.mp3`, absolute = (path: string) => toExtendedLength(join(store.dir, fromPortable(path)));
  await mkdir(absolute(dir), { recursive: true });
  try {
    await deps.ffmpeg.run(["-v", "error", "-y", "-ss", stretch.inSec.toFixed(3), "-t", stretch.durationSec.toFixed(3), "-i", join(store.dir, fromPortable(source.path)),
      "-vn", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "320k", join(store.dir, fromPortable(cut))], () => {}, deps.signal ?? store.closingSignal);
    const info = await deps.mediaProbe.info(absolute(cut), { signal: deps.signal ?? store.closingSignal });
    if (!info?.hasAudio || !(info.durationSec > 0)) throw new Error("The clip's sound could not be read");
    const bytes = await readFile(absolute(cut));
    return await deps.enqueue({
      worldId: deps.worldId, productionId, target: { kind: TARGET, id: clipId }, capability: "sound-separation", provider: model.provider, model: model.id,
      params: {
        prompt: REMOVE_MUSIC_PROMPT,
        referenceMedia: [{ kind: "audio", file: cut, hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, durationSec: info.durationSec }],
        // Ours, never Higgsfield's: what was separated, so a second press finds this job.
        clipId, from: stretch.from, path: stretch.path, inSec: stretch.inSec, durationSec: stretch.durationSec,
      },
      estimatedMicroUsd,
      landing: { dir, name: `${name}.wav` },
    });
  } catch (error) {
    await unlink(absolute(cut)).catch(() => {});
    throw error;
  }
}

/** The recording the job sent, under `.staging`, to let go once the job is done with it. */
function sentFile(job: Job): string | null {
  const parsed = ReferenceMediaBindingsSchema.safeParse(job.params["referenceMedia"]);
  const file = parsed.success ? parsed.data[0]?.file : undefined;
  return file !== undefined && file.startsWith(".staging/remove-music/") ? file : null;
}

/** The landed dialogue filed as the production's artifact, and its landed file let go. Filing a job twice returns the first. */
async function fileStem(store: WorldStore, productionId: string, source: ClipMusicSource, stretch: Stretch, model: ManifestModel, job: Job,
  mediaProbe: MediaProbe | null): Promise<ArtifactSidecar> {
  const landed = join(store.dir, fromPortable(job.landedFiles![0]!));
  const artifact = await fileGeneratedArtifact(store, {
    sourcePath: landed,
    production: productionId,
    generation: {
      source: "stem", jobId: job.id as never, productionId, name: stemName(source), kept: "dialogue",
      from: stretch.from as never, inSec: stretch.inSec, durationSec: stretch.durationSec,
      prompt: String(job.params["prompt"] ?? REMOVE_MUSIC_PROMPT), provider: model.provider, model: model.id,
      estimatedMicroUsd: job.estimatedMicroUsd, costMicroUsd: job.providerCostMicroUsd ?? null,
    },
    ...(mediaProbe ? { mediaProbe } : {}),
  });
  await unlink(toExtendedLength(landed)).catch(() => {});
  return artifact;
}

function stemName(source: ClipMusicSource): string {
  const label = source.clip.source.kind === "text" ? "Clip" : source.clip.source.label;
  return `${label.slice(0, 100)} · dialogue`;
}

/**
 * The dialogue in the clip's place, through the editor's own write, so it is one revision and one
 * Undo. Read again first: the clip may have moved, been trimmed past what was sent, or gone while
 * the separation ran, and a placement against the Cut as it was would land in the wrong place. A
 * dialogue that cannot be placed is still kept, and the reason said.
 */
async function placeStem(store: WorldStore, productionId: string, clipId: TimelineClipId, stretch: Stretch, model: ManifestModel,
  artifact: ArtifactSidecar): Promise<{ placed: boolean; reason?: string }> {
  const kept = "The dialogue is on the production's shelf";
  for (let attempt = 0; attempt < 2; attempt++) {
    let now: ReturnType<typeof sourceFor>;
    try { now = sourceFor(store, productionId, clipId, model); }
    catch (error) { return { placed: false, reason: `${error instanceof Error ? error.message : String(error)}. ${kept}.` }; }
    if (!sameStretch(stretchOf(now.source), stretch)) return { placed: false, reason: `The clip changed while its music was removed. ${kept}.` };
    const label = artifact.generation?.source === "stem" ? artifact.generation.name : "Dialogue";
    try {
      await applyHumanTimelineCommand(store, productionId, {
        kind: "commands", commands: removeMusicCommands(now.timeline, now.source, artifact.id, label, `cl_${ulid()}`),
        baseRevision: now.timeline.revision, sourceFingerprint: storyTimelineFingerprint(now.production), label: "Remove music",
      });
      return { placed: true };
    } catch (error) {
      // Another edit landed between the read and the write: read the Cut again, once.
      const moved = error instanceof TimelineCommandRefused && /while this edit was being made/.test(error.reason);
      if (!moved || attempt === 1) return { placed: false, reason: `${error instanceof TimelineCommandRefused ? error.reason : error instanceof Error ? error.message : String(error)}. ${kept}.` };
    }
  }
  return { placed: false, reason: `${kept}.` };
}
