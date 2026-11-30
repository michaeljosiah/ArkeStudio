import { createHash } from "node:crypto";
import { access, unlink } from "node:fs/promises";
import { join } from "node:path";
import { estimateMicroUsd, productionShape, ulid, type ArtifactSidecar, type Job, type ManifestModel, type WorldBundle } from "@arke-studio/contracts";
import { fileGeneratedArtifact } from "../artifacts/filing.js";
import type { MediaProbe } from "../media/probe.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";

/**
 * A sound for an audio drama's cue (SPEC-057 R-39..R-42, design turn 230x/y): priced before it is
 * sent, made by ElevenLabs, and saved as a production artifact every cue that wants it can place.
 * A sound is one request of up to 30 seconds; an ambience is two seamless loops of different
 * lengths, so a long scene never audibly repeats; music is Eleven Music.
 *
 * A film's sounds are made the same way from Arke's card (issue 3409): the plan, the job each
 * request is sent as and the filing below are shared, and only the drama's own press is held to
 * an audio drama here.
 */
export const SOUND_MODEL = "eleven_text_to_sound_v2";
export const MUSIC_MODEL = "music_v1";
/** An ambience's two loops (R-42): 30 s and 23 s, which line up again only after 690 s. */
export const AMBIENCE_LOOPS = [30, 23] as const;
/**
 * What an automatic length is: priced at, and sent as (codex on PR 1872) — a length left to the
 * model could run three times what the quote said, with the ledger still holding the quote.
 */
export const AUTOMATIC_SOUND_SECONDS = 10;
const AUTOMATIC_MUSIC_SECONDS = 30;

export interface DramaSoundInput {
  cue: "sound" | "ambience" | "music";
  heard: string;
  prompt: string;
  durationSec: number | null;
  loop?: boolean;
  name: string;
  quoteOnly?: boolean;
  quoteToken?: string;
}
export interface DramaSoundDeps {
  worldId: string;
  models: readonly ManifestModel[];
  enqueue: (input: EnqueueInput) => Promise<string>;
  waitForJob: (jobId: string) => Promise<Job>;
  /** The queue's jobs that match, in any state: a sound paid for and landed but never filed. */
  jobs?: (match: (job: Job) => boolean) => Job[];
}
/** One request as it is priced and sent. */
export type SoundRequest = { model: ManifestModel; durationSec: number; loop: boolean; estimatedMicroUsd: number };
/** What a made sound is filed under: the words it was made for, what was sent, and its name. */
export type MadeSound = Pick<DramaSoundInput, "cue" | "heard" | "prompt" | "name">;

export type DramaSoundResult =
  | { disposition: "quoted"; quote: { token: string; estimatedMicroUsd: number;
      requests: Array<{ engine: string; prompt: string; durationSec?: number; loop?: boolean; estimatedMicroUsd: number }> } }
  | { disposition: "made"; artifactIds: string[]; reason?: string };

export function planSound(input: Pick<DramaSoundInput, "cue" | "prompt" | "durationSec" | "loop">, models: readonly ManifestModel[]): SoundRequest[] {
  const find = (id: string) => {
    const model = models.find((candidate) => candidate.provider === "elevenlabs" && candidate.id === id);
    if (!model) throw new Error(`${id} is not available on this host`);
    // The row's own limit on what is sent (codex on PR 1872): refused here, never sent to fail there.
    const most = model.limits.maxPromptChars;
    if (most !== undefined && input.prompt.length > most) throw new Error(`What's sent is ${input.prompt.length} characters; ${model.displayName} takes ${most}.`);
    return model;
  };
  if (input.cue === "music") {
    const model = find(MUSIC_MODEL);
    if (input.durationSec !== null && (input.durationSec < 3 || input.durationSec > 300)) throw new Error("music is 3 seconds to 5 minutes here");
    const durationSec = input.durationSec ?? AUTOMATIC_MUSIC_SECONDS;
    return [{ model, durationSec, loop: false, estimatedMicroUsd: estimateMicroUsd(model, { durationSec }) }];
  }
  const model = find(SOUND_MODEL);
  if (input.cue === "ambience") {
    return AMBIENCE_LOOPS.map((seconds) => ({ model, durationSec: seconds, loop: true, estimatedMicroUsd: estimateMicroUsd(model, { durationSec: seconds }) }));
  }
  // No request is ever more than 30 seconds (R-39): a longer one is refused, never cut short.
  if (input.durationSec !== null && (input.durationSec < 0.5 || input.durationSec > 30)) throw new Error("a sound is 0.5 to 30 seconds");
  const durationSec = input.durationSec ?? AUTOMATIC_SOUND_SECONDS;
  return [{ model, durationSec, loop: input.loop === true, estimatedMicroUsd: estimateMicroUsd(model, { durationSec }) }];
}

/** The job one request is sent as. Where it is filed under and lands is the caller's: a drama's cue, or a film's card. */
export function soundJob(worldId: string, productionId: string, prompt: string, request: SoundRequest,
  place: { target: EnqueueInput["target"]; landing: NonNullable<EnqueueInput["landing"]> }): EnqueueInput {
  const music = request.model.capability === "music";
  return {
    worldId,
    productionId,
    target: place.target,
    capability: music ? "music" : "sound-effect",
    provider: "elevenlabs",
    model: request.model.id,
    params: music
      ? { prompt, durationSec: request.durationSec }
      : { text: prompt, durationSec: request.durationSec, ...(request.loop ? { loop: true } : {}) },
    estimatedMicroUsd: request.estimatedMicroUsd,
    landing: place.landing,
  };
}

/** The name one request is saved as: an ambience's loops each carry their seconds, so the two are told apart on the shelf. */
export function soundName(name: string, durationSec: number, requests: number): string {
  return requests > 1 ? `${name} ${durationSec} s` : name;
}

/** The artifact a sound's job was filed as, if it has been. */
export function filedSound(bundle: Pick<WorldBundle, "artifacts">, jobId: string): ArtifactSidecar | undefined {
  return bundle.artifacts.find((artifact) => artifact.generation?.source === "sound" && artifact.generation.jobId === jobId);
}

/**
 * One landed sound filed as the production's artifact, and its landed file let go. Filing the same
 * job again returns the artifact it already made, so a press or a card that stopped between the
 * two files it once. `request` is what was priced and sent; `pair` is an ambience's first loop.
 */
export async function fileSound(store: WorldStore, productionId: string, made: MadeSound,
  request: { model: string; durationSec: number; loop: boolean; estimatedMicroUsd: number }, job: Job,
  options: { pair?: string; mediaProbe?: MediaProbe | null } = {}): Promise<ArtifactSidecar> {
  const landed = join(store.dir, fromPortable(job.landedFiles![0]!));
  const artifact = await fileGeneratedArtifact(store, {
    sourcePath: landed,
    production: productionId,
    generation: {
      source: "sound", jobId: job.id as never, productionId, name: made.name,
      cue: made.cue, heard: made.heard, prompt: made.prompt, provider: "elevenlabs", model: request.model,
      durationSec: request.durationSec, ...(request.loop ? { loop: true } : {}),
      outputFormat: "mp3_44100_128", estimatedMicroUsd: request.estimatedMicroUsd, costMicroUsd: null,
      // The ambience's second loop names the first: the cue places the first, and the mix finds both.
      ...(options.pair !== undefined ? { pair: options.pair as never } : {}),
    },
    ...(options.mediaProbe ? { mediaProbe: options.mediaProbe } : {}),
  });
  await unlink(toExtendedLength(landed)).catch(() => {});
  return artifact;
}

export async function generateDramaSound(store: WorldStore, productionId: string, input: DramaSoundInput, deps: DramaSoundDeps): Promise<DramaSoundResult> {
  const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
  if (!production) throw new Error("that production is no longer in this world");
  // A drama's sounds are a drama's (codex on PR 1872): nothing is priced or bought for another kind.
  if (!productionShape(production.meta).isAudioDrama) throw new Error(`${production.meta.title} is not an audio drama.`);
  const requests = planSound(input, deps.models);
  const shown = requests.map((request) => ({
    engine: request.model.displayName, prompt: input.prompt,
    durationSec: request.durationSec,
    ...(request.loop ? { loop: true } : {}), estimatedMicroUsd: request.estimatedMicroUsd,
  }));
  const token = createHash("sha256").update(JSON.stringify([deps.worldId, productionId, input.cue, input.name, shown])).digest("hex");
  const estimatedMicroUsd = requests.reduce((sum, request) => sum + request.estimatedMicroUsd, 0);
  if (input.quoteOnly || input.quoteToken !== token) return { disposition: "quoted", quote: { token, estimatedMicroUsd, requests: shown } };

  const artifactIds: string[] = [];
  for (const [index, request] of requests.entries()) {
    const sent = soundJob(deps.worldId, productionId, input.prompt, request, {
      target: { kind: "drama-sound", id: `${input.cue}/${input.name}` },
      // Unique per request (codex on PR 1872): two presses in one millisecond never share a file.
      landing: { dir: `.staging/drama-sound/${productionId}`, name: `${ulid()}-${index}.mp3` },
    });
    // A sound paid for and landed but never filed — the process stopped between — is filed now
    // rather than bought again (codex on PR 1872).
    const recovered = await landedUnfiled(store, productionId, request, sent.params, deps);
    const jobId = recovered?.id ?? await deps.enqueue(sent);
    const job = recovered ?? await deps.waitForJob(jobId);
    if (job.status !== "succeeded" || job.landedFiles?.[0] === undefined) {
      const why = job.status === "cancelled" ? "stopped" : "the sound job failed · open Activity for details";
      // A loop already made is paid for and kept (codex on PR 1872): placed, and the rest said.
      if (artifactIds.length > 0) return { disposition: "made", artifactIds, reason: `The second loop was not made (${why}). The first is kept.` };
      throw new Error(why);
    }
    const artifact = await fileSound(store, productionId,
      { cue: input.cue, heard: input.heard, prompt: input.prompt, name: soundName(input.name, request.durationSec, requests.length) },
      { model: request.model.id, durationSec: request.durationSec, loop: request.loop, estimatedMicroUsd: request.estimatedMicroUsd }, job,
      index > 0 && artifactIds[0] !== undefined ? { pair: artifactIds[0] } : {});
    artifactIds.push(artifact.id);
  }
  return { disposition: "made", artifactIds };
}

/** A succeeded job for exactly this request whose landed file is still there and filed by no artifact. */
async function landedUnfiled(store: WorldStore, productionId: string, request: SoundRequest, params: Record<string, unknown>, deps: DramaSoundDeps): Promise<Job | null> {
  const filed = new Set(store.getBundle().artifacts.flatMap((artifact) => artifact.generation?.source === "sound" && artifact.generation.jobId ? [artifact.generation.jobId] : []));
  const same = (job: Job) => job.status === "succeeded" && job.target.kind === "drama-sound" && job.worldId === deps.worldId &&
    job.productionId === productionId && job.provider === "elevenlabs" && job.model === request.model.id && !filed.has(job.id) &&
    JSON.stringify(Object.keys(params).sort().map((key) => [key, job.params[key]])) === JSON.stringify(Object.keys(params).sort().map((key) => [key, params[key]]));
  for (const job of [...(deps.jobs?.(same) ?? [])].reverse()) {
    const landed = job.landedFiles?.[0];
    if (landed && await access(toExtendedLength(join(store.dir, fromPortable(landed)))).then(() => true, () => false)) return job;
  }
  return null;
}
