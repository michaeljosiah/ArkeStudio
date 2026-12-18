import { createHash } from "node:crypto";
import { access, mkdir, readFile, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  dubSplitPrompt, dubStemLane, estimateMicroUsd, layDubCommands, migrateLegacyCut, parseStemFileName, ReferenceMediaBindingsSchema, sceneDubSet,
  storyTimelineFingerprint, ulid, DUB_LANES,
  type ArtifactSidecar, type DubLane, type DubLayPart, type DubSetPart, type Job, type ManifestModel,
} from "@arke-studio/contracts";
import { fileGeneratedArtifact } from "../artifacts/filing.js";
import type { MediaProbe } from "../media/probe.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import type { FfmpegRunner } from "../takes/export.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { sceneBoardFor } from "./scene-dub.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "./timeline.js";

/*
 * Lay on Cut (design turn 294, step 5; SPEC-036 R-54). Each part of a scene's filed dub is split by
 * Seed Audio 1.5's stem separation on fal into its voices, its effects and its room; each lane is
 * filed as the production's artifact and laid on a track of its own beside the scene's clips, with
 * the takes' own sound muted, as one timeline revision and one Undo.
 *
 * It is Remove music's shape (issue 3564): priced first, run only against the token quoted, a split
 * still running waited for and one landed and never filed filed, so a press is never bought twice.
 */

export const LAY_DUB_TARGET = "dub-split";
const SPLIT_MODEL = "seed-audio-1.5-separation";
const KEPT: Record<DubLane, "dialogue" | "effects" | "room"> = { voices: "dialogue", effects: "effects", room: "room" };
const LANE_NAME: Record<DubLane, string> = { voices: "voices", effects: "effects", room: "room" };

export interface LayDubInput { sceneId: string; quoteOnly?: boolean; quoteToken?: string }
export interface LayDubDeps {
  worldId: string;
  models: readonly ManifestModel[];
  ffmpeg: FfmpegRunner | null;
  mediaProbe: MediaProbe | null;
  /** Why the split cannot be sent now (fal not ready, the model turned off), or null. */
  unavailable?: (model: ManifestModel) => string | null;
  enqueue: (input: EnqueueInput) => Promise<string>;
  /** Resolves at the job's end; rejects, letting the job run on, when `signal` aborts. */
  waitForJob: (jobId: string, signal?: AbortSignal) => Promise<Job>;
  jobs?: (match: (job: Job) => boolean) => Job[];
  onRunning?: () => void;
  signal?: AbortSignal;
  /** The presses under way, by world, production, scene and dub: a second press joins the first. */
  running?: Map<string, Promise<LayDubResult>>;
}
export type LayDubResult =
  | { disposition: "quoted"; quote: { token: string; estimatedMicroUsd: number; durationSec: number } }
  | { disposition: "made"; placed: boolean; music: boolean; reason?: string };

interface PartToLay extends DubSetPart {
  dub: ArtifactSidecar;
  /** The lanes already filed from a split of this part, so a second press does not split it again. */
  filed: Partial<Record<DubLane, ArtifactSidecar>>;
  seconds: number;
}

/** The scene's dub as it would be laid now, or why it cannot be. */
function dubToLay(store: WorldStore, productionId: string, sceneId: string) {
  const read = sceneBoardFor(store, productionId, sceneId);
  if (!read.ok) throw new Error(read.refusal);
  const { production, scene, board } = read;
  const artifacts = store.getBundle().artifacts;
  // The Cut as the next write will read it, legacy placements folded in, as Remove music reads it.
  const timeline = migrateLegacyCut(read.timeline, production, artifacts).timeline;
  const set = sceneDubSet(artifacts, productionId, sceneId);
  if (set === null) throw new Error(`Scene ${scene.number} has no dub to lay. Dub it first.`);
  if ("refusal" in set) throw new Error(set.refusal);
  // The dub was timed to the scene as it was cut then: laid on a scene cut to another length, every
  // sound after the change would play off its picture. A scene moved whole along the Cut keeps its dub.
  const first = set.parts[0]!, last = set.parts.at(-1)!;
  const then = last.endFrame - first.startFrame, now = board.endFrame - board.startFrame;
  if (then !== now) {
    const rate = board.frameRate;
    throw new Error(`Scene ${scene.number} was ${(then / rate).toFixed(1)} s when it was dubbed and is ${(now / rate).toFixed(1)} s now. Dub it again.`);
  }
  const byId = new Map(artifacts.map(artifact => [artifact.id, artifact]));
  const parts: PartToLay[] = set.parts.map(part => {
    const dub = byId.get(part.artifactId)!;
    const filed: PartToLay["filed"] = {};
    for (const artifact of artifacts) {
      const generation = artifact.generation;
      if (artifact.retiredAt !== undefined || generation?.source !== "stem" || generation.from.kind !== "artifact" || generation.from.artifactId !== dub.id) continue;
      const lane = DUB_LANES.find(candidate => KEPT[candidate] === generation.kept);
      if (lane !== undefined && filed[lane] === undefined) filed[lane] = artifact;
    }
    return { ...part, dub, filed, seconds: dub.mediaInfo?.durationSec ?? part.toSec - part.fromSec };
  });
  // A dub laid already is said, not laid twice: its lanes are on the Cut.
  const laid = new Set(parts.flatMap(part => Object.values(part.filed).map(artifact => artifact.id)));
  if (laid.size > 0 && timeline.tracks.some(track => track.clips.some(clip => clip.source.kind === "artifact" && laid.has(clip.source.artifactId)))) {
    throw new Error(`Scene ${scene.number}'s dub is on the Cut already.`);
  }
  return { production, scene, board, timeline, parts, offset: board.startFrame - first.startFrame };
}

const splitDone = (part: PartToLay) => part.filed.voices !== undefined || part.filed.effects !== undefined || part.filed.room !== undefined;

export async function layDubOnCut(store: WorldStore, productionId: string, input: LayDubInput, deps: LayDubDeps): Promise<LayDubResult> {
  const model = deps.models.find(candidate => candidate.provider === "fal" && candidate.id === SPLIT_MODEL);
  if (!model) throw new Error("Lay on Cut needs Seed Audio's separation, which this build does not have");
  const { parts } = dubToLay(store, productionId, input.sceneId);
  const toSplit = parts.filter(part => !splitDone(part));
  const estimatedMicroUsd = toSplit.reduce((sum, part) => sum + estimateMicroUsd(model, { durationSec: Math.ceil(part.seconds) }), 0);
  const durationSec = Math.max(0.001, toSplit.reduce((sum, part) => sum + part.seconds, 0));
  const token = createHash("sha256").update(JSON.stringify([deps.worldId, productionId, input.sceneId, parts.map(part => part.dub.id), model.id, estimatedMicroUsd])).digest("hex");
  if (input.quoteOnly || input.quoteToken !== token) return { disposition: "quoted", quote: { token, estimatedMicroUsd, durationSec } };

  const key = JSON.stringify([deps.worldId, productionId, input.sceneId, parts.map(part => part.dub.id)]);
  const joined = deps.running?.get(key);
  if (joined !== undefined) {
    deps.onRunning?.();
    return joined;
  }
  const run = lay(store, productionId, input.sceneId, parts, model, deps);
  deps.running?.set(key, run);
  try { return await run; }
  finally { if (deps.running?.get(key) === run) deps.running.delete(key); }
}

async function lay(store: WorldStore, productionId: string, sceneId: string, parts: readonly PartToLay[], model: ManifestModel, deps: LayDubDeps): Promise<LayDubResult> {
  const refusal = deps.unavailable?.(model);
  if (refusal && parts.some(part => !splitDone(part))) throw new Error(refusal);
  if (!deps.ffmpeg || !deps.mediaProbe?.info) throw new Error("Lay on Cut needs the Studio's media tools");
  const read = sceneBoardFor(store, productionId, sceneId);
  if (!read.ok) throw new Error(read.refusal);
  let music = false;
  // Each part is split as its own job, all at once; a part split before keeps its lanes.
  const lanes = await Promise.all(parts.map(async part => {
    if (splitDone(part)) return part.filed;
    const job = await splitOf(store, productionId, sceneId, part, model, dubSplitPrompt(read.board, part), deps);
    const filed = await fileLanes(store, productionId, read.scene.title, part, model, job, deps);
    music ||= filed.music;
    return filed.lanes;
  }));
  return { disposition: "made", music, ...await place(store, productionId, sceneId, parts, lanes) };
}

/** The split of this part: one still running waited for, one landed and never filed taken, or a new one sent. */
async function splitOf(store: WorldStore, productionId: string, sceneId: string, part: PartToLay, model: ManifestModel, prompt: string, deps: LayDubDeps): Promise<Job> {
  const wait = async (jobId: string) => {
    try { return await deps.waitForJob(jobId, deps.signal); }
    catch (error) {
      if (deps.signal?.aborted) throw new Error("Stopped waiting. The split carries on, and the next press lays it");
      throw error;
    }
  };
  const same = (job: Job) => job.target.kind === LAY_DUB_TARGET && job.target.id === sceneId && job.worldId === deps.worldId &&
    job.productionId === productionId && job.model === model.id && job.params["dubArtifactId"] === part.dub.id;
  for (const job of [...(deps.jobs?.(same) ?? [])].reverse()) {
    if (["queued", "submitting", "running", "needs-reconciliation"].includes(job.status)) {
      deps.onRunning?.();
      return checked(await wait(job.id));
    }
    if (job.status === "succeeded" && await landedStill(store, job)) return job;
  }
  const queued = await sendSplit(store, productionId, sceneId, part, model, prompt, deps);
  deps.onRunning?.();
  return checked(await wait(queued));
}

function checked(job: Job): Job {
  if (job.status !== "succeeded" || (job.landedFiles?.length ?? 0) === 0) {
    throw new Error(job.status === "cancelled" ? "Stopped" : "The split failed · open Activity for details");
  }
  return job;
}

async function landedStill(store: WorldStore, job: Job): Promise<boolean> {
  const files = job.landedFiles ?? [];
  if (files.length === 0) return false;
  return (await Promise.all(files.map(file => access(toExtendedLength(join(store.dir, fromPortable(file)))).then(() => true, () => false)))).every(Boolean);
}

/**
 * The part's dub cut to MP3 inside the world and queued. MP3, because a recording the queue sends is
 * read whole and held to 15 MB, and three minutes of the dub as WAV is twice that; 320k stereo at
 * 44.1 kHz is the cut Remove music sends. Each split lands in a folder of its own, so its tracks keep
 * the names the fal client gives them.
 */
async function sendSplit(store: WorldStore, productionId: string, sceneId: string, part: PartToLay, model: ManifestModel, prompt: string, deps: LayDubDeps): Promise<string> {
  const name = ulid(), dir = `.staging/lay-dub/${productionId}`, cut = `${dir}/${name}.mp3`;
  const absolute = (path: string) => toExtendedLength(join(store.dir, fromPortable(path)));
  await mkdir(absolute(`${dir}/${name}`), { recursive: true });
  try {
    await deps.ffmpeg!.run(["-v", "error", "-y", "-i", join(store.dir, "artifacts", part.dub.file), "-vn", "-ac", "2", "-ar", "44100",
      "-c:a", "libmp3lame", "-b:a", "320k", join(store.dir, fromPortable(cut))], () => {}, deps.signal ?? store.closingSignal);
    const info = await deps.mediaProbe!.info!(absolute(cut), { signal: deps.signal ?? store.closingSignal });
    if (!info?.hasAudio || !(info.durationSec > 0)) throw new Error("The dub's sound could not be read");
    const bytes = await readFile(absolute(cut));
    return await deps.enqueue({
      worldId: deps.worldId, productionId, target: { kind: LAY_DUB_TARGET, id: sceneId }, capability: "sound-separation", provider: model.provider, model: model.id,
      params: {
        prompt,
        referenceMedia: [{ kind: "audio", file: cut, hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, durationSec: info.durationSec }],
        // Ours, never fal's: which dub part was split, so a second press finds this job.
        sceneId, dubArtifactId: part.dub.id, part: part.part, parts: part.parts,
      },
      estimatedMicroUsd: estimateMicroUsd(model, { durationSec: Math.ceil(part.seconds) }),
      landing: { dir: `${dir}/${name}` },
    });
  } catch (error) {
    await rm(absolute(`${dir}/${name}`), { recursive: true, force: true }).catch(() => {});
    await unlink(absolute(cut)).catch(() => {});
    throw error;
  }
}

/**
 * The split's tracks sorted into the dub's three lanes by what the split said of each, a lane of
 * several tracks mixed into one file, and each lane filed as the production's artifact. Music the
 * split heard is said and left off: the dub was told to play none. The landed tracks, the mixes and
 * the MP3 sent are let go once filed.
 */
async function fileLanes(store: WorldStore, productionId: string, sceneTitle: string, part: PartToLay, model: ManifestModel, job: Job, deps: LayDubDeps):
  Promise<{ lanes: Partial<Record<DubLane, ArtifactSidecar>>; music: boolean }> {
  const absolute = (path: string) => toExtendedLength(join(store.dir, fromPortable(path)));
  const sorted: Record<DubLane, string[]> = { voices: [], effects: [], room: [] };
  let music = false;
  for (const file of job.landedFiles ?? []) {
    const stem = parseStemFileName(file);
    const lane = stem === null ? "effects" : dubStemLane(stem);
    if (lane === "music") music = true;
    else sorted[lane].push(file);
  }
  const dir = (job.landedFiles?.[0] ?? "").split("/").slice(0, -1).join("/");
  const lanes: Partial<Record<DubLane, ArtifactSidecar>> = { ...part.filed };
  let charged = false;
  for (const lane of DUB_LANES) {
    if (lanes[lane] !== undefined || sorted[lane].length === 0) continue;
    const source = sorted[lane].length === 1 ? sorted[lane][0]! : `${dir}/mix-${lane}.wav`;
    if (sorted[lane].length > 1) {
      await deps.ffmpeg!.run(["-v", "error", "-y", ...sorted[lane].flatMap(file => ["-i", join(store.dir, fromPortable(file))]),
        "-filter_complex", `amix=inputs=${sorted[lane].length}:duration=longest:normalize=0`, "-c:a", "pcm_s16le", join(store.dir, fromPortable(source))],
        () => {}, deps.signal ?? store.closingSignal);
    }
    const label = `${sceneTitle.trim().slice(0, 80) || "Scene"} · dub ${LANE_NAME[lane]}${part.parts > 1 ? ` · part ${part.part}` : ""}`;
    lanes[lane] = await fileGeneratedArtifact(store, {
      sourcePath: join(store.dir, fromPortable(source)),
      production: productionId,
      generation: {
        source: "stem", jobId: job.id as never, productionId, name: label.slice(0, 120), kept: KEPT[lane],
        from: { kind: "artifact", artifactId: part.dub.id as never }, inSec: 0, durationSec: part.seconds,
        prompt: String(job.params["prompt"] ?? "").slice(0, 2_000) || "Split into voices, effects and room.", provider: model.provider, model: model.id,
        // The split is one purchase: it is counted on the first lane filed from it, so the shelf never adds it up three times.
        estimatedMicroUsd: charged ? 0 : job.estimatedMicroUsd, costMicroUsd: charged ? 0 : job.providerCostMicroUsd ?? null,
      },
      ...(deps.mediaProbe ? { mediaProbe: deps.mediaProbe } : {}),
    });
    charged = true;
  }
  // The landed folder (tracks and mixes) and the MP3 it was split from.
  if (dir.startsWith(".staging/lay-dub/")) {
    await rm(absolute(dir), { recursive: true, force: true }).catch(() => {});
    const sent = ReferenceMediaBindingsSchema.safeParse(job.params["referenceMedia"]);
    const file = sent.success ? sent.data[0]?.file : undefined;
    if (file?.startsWith(".staging/lay-dub/")) await unlink(absolute(file)).catch(() => {});
  }
  return { lanes, music };
}

/**
 * The lanes on the Cut through the editor's own write, so it is one revision and one Undo. Read
 * again first: the scene may have moved along the Cut or been recut while the split ran. A scene
 * recut to another length is said, and its lanes are kept on the shelf.
 */
async function place(store: WorldStore, productionId: string, sceneId: string, parts: readonly PartToLay[],
  lanes: ReadonlyArray<Partial<Record<DubLane, ArtifactSidecar>>>): Promise<{ placed: boolean; reason?: string }> {
  const kept = "The dub's voices, effects and room are on the production's shelf";
  for (let attempt = 0; attempt < 2; attempt++) {
    let now: ReturnType<typeof dubToLay>;
    try { now = dubToLay(store, productionId, sceneId); }
    catch (error) { return { placed: false, reason: `${error instanceof Error ? error.message : String(error)} ${kept}.` }; }
    const { timeline } = now;
    const laid: DubLayPart[] = parts.map((part, index) => ({
      startFrame: part.startFrame + now.offset, endFrame: part.endFrame + now.offset,
      lanes: Object.fromEntries(DUB_LANES.flatMap(lane => {
        const artifact = lanes[index]?.[lane];
        const label = artifact?.generation?.source === "stem" ? artifact.generation.name : `Dub ${LANE_NAME[lane]}`;
        return artifact === undefined ? [] : [[lane, { artifactId: artifact.id, label }]];
      })),
    }));
    try {
      await applyHumanTimelineCommand(store, productionId, {
        kind: "commands", commands: layDubCommands(timeline, { startFrame: now.board.startFrame, endFrame: now.board.endFrame }, laid, () => `cl_${ulid()}`),
        baseRevision: timeline.revision, sourceFingerprint: storyTimelineFingerprint(now.production), label: "Lay on Cut",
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
