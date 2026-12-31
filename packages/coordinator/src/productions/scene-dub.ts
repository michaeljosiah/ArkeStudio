import { createHash } from "node:crypto";
import { access, mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  ArtifactDubGenerationSchema, buildFfmpegArgs, buildRenderPlan, dubPictureTimeline, estimateMicroUsd, orderedShots, resolveDesignedVoice, sceneScore, sceneSoundBoard,
  sceneUnderLook, scoreDubPlan, ulid, DUB_SAMPLE_SEC, DUB_VOICES_MAX,
  type ArtifactSidecar, type DubPartPlan, type DubSpeaker, type Job, type ManifestModel, type ProductionBundle, type ProductionTimeline,
} from "@arke-studio/contracts";
import { fileGeneratedArtifact } from "../artifacts/filing.js";
import { clearAudioDispatch } from "../audio/dispatch-gate.js";
import { readAudioBytes } from "../audio/media-tools.js";
import { readAudioRights } from "../audio/rights.js";
import { audioWorldPath } from "../audio/storage.js";
import type { MediaProbe } from "../media/probe.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import { graphInFile, type FfmpegRunner } from "../takes/export.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";

/*
 * A scene's dub (design turn 294, step 4; SPEC-036 R-53). Seed Audio 1.5's video dubbing is sent the
 * scene's stretch of the cut, its people's voice clips and a prompt the Studio makes from the Score's
 * cues, and answers with the scene's sound. Everything it is sent is settled when the card is priced:
 * the picture is drawn then, from the cut as it stands, and its bytes are what the card approves, so
 * Approve sends that file and nothing drawn later. A cut changed since makes the card stale.
 */

export const SCENE_DUB_TARGET = "scene-dub";

/** A speaker's voice clip for the dub: their designated sample, else the voice designed for them. */
export interface DubVoice extends DubSpeaker { file: string; hash: string; durationSec: number }

/** The first sentence of a designed voice's description: how the prompt names their voice. */
function voiceNote(description: string): string {
  const first = description.trim().split(/(?<=[.!?])\s+/)[0] ?? "";
  return first.length <= 200 ? first.replace(/[.!?]$/, "") : `${first.slice(0, 197).trimEnd()}…`;
}

/**
 * A person's recording goes to a provider only while its right to be sent stands (codex on PR 3731):
 * the effective rights are read, so a right withdrawn after it was given refuses, as a take's voice
 * does. Asked when the card is priced and again just before the job is sent, with the bytes that go.
 * A designed voice is the Studio's own, and needs none. A file that was a person's sample and is no
 * longer the designated one refuses: the card must be priced again.
 */
export async function clearDubVoice(store: WorldStore, file: string, bytes?: Uint8Array): Promise<void> {
  const match = /^references\/([^/]+)\/voice\//.exec(file);
  if (match === null) return;
  const kit = store.getBundle().referenceKits.find(candidate => candidate.sheetId === match[1]);
  const sample = kit?.designatedVoiceSample;
  if (sample === undefined || !("schemaVersion" in sample) || `references/${match[1]}/${sample.file}` !== file) throw new Error("A voice sample changed since this dub was priced. Ask for the dub again.");
  const data = bytes ?? await readAudioBytes(await audioWorldPath(store.dir, file), store.closingSignal, 15_000_000);
  clearAudioDispatch({ bytes: Buffer.from(data), hash: sample.provenance.outputHash, report: sample.provenance.qualityReport, rights: await readAudioRights(store),
    scope: "cloud-reference-upload", warningCodes: sample.warningCodes, attestations: sample.attestations,
    requiredAttestations: ["single-speaker", "no-music"], statementVersion: 1, acknowledgementId: sample.acknowledgementId });
}

export async function dubVoices(store: WorldStore, sheetIds: readonly string[], probe: MediaProbe | null): Promise<{ voices: DubVoice[]; problems: string[] }> {
  const bundle = store.getBundle();
  const voices: DubVoice[] = [];
  const problems: string[] = [];
  for (const sheetId of sheetIds) {
    const sheet = bundle.sheets.find(candidate => candidate.id === sheetId);
    const name = sheet?.name ?? sheetId;
    const sample = bundle.referenceKits.find(kit => kit.sheetId === sheetId)?.designatedVoiceSample;
    const designed = sheet?.voice?.voiceId === undefined ? undefined : resolveDesignedVoice(bundle.designedVoices ?? [], sheet.voice.voiceId);
    let voice: DubVoice | null = null;
    if (sample !== undefined && "schemaVersion" in sample) {
      voice = { sheetId, name, file: `references/${sheetId}/${sample.file}`, hash: sample.provenance.outputHash,
        durationSec: sample.provenance.outputTechnical.durationSec ?? 0 };
      try { await clearDubVoice(store, voice.file); }
      catch { problems.push(`${name}'s voice sample has no right to be sent to a provider.`); continue; }
    } else if (designed !== undefined) {
      // A designed voice's record holds no hash or length: its audition's own bytes are read for both.
      const { sourceHash } = await hashContainedProductionMedia(store.dir, designed.sample, "sha256:", store.closingSignal);
      const info = await probe?.info?.(join(store.dir, fromPortable(designed.sample))).catch(() => null);
      voice = { sheetId, name, note: voiceNote(designed.description), file: designed.sample, hash: sourceHash, durationSec: info?.durationSec ?? 0 };
    }
    if (voice === null) { problems.push(`${name} has no voice sample or designed voice to dub with.`); continue; }
    if (voice.durationSec < DUB_SAMPLE_SEC.min || voice.durationSec > DUB_SAMPLE_SEC.max) {
      problems.push(`${name}'s voice clip is ${voice.durationSec.toFixed(1)} s; a dub takes clips of ${DUB_SAMPLE_SEC.min} to ${DUB_SAMPLE_SEC.max} s.`);
      continue;
    }
    voices.push(voice);
  }
  return { voices, problems };
}

export interface DubPicture { file: string; hash: string; durationSec: number; bytes: number }

/**
 * A part's picture, drawn from the dub's cut (`dubPictureTimeline`) at the review size, and kept by
 * its card and what it shows: the same stretch of the same cut is the same file for that card, so
 * checking the card again at Approve finds it rather than drawing it twice.
 */
export async function renderDubPicture(store: WorldStore, production: ProductionBundle, timeline: ProductionTimeline,
  range: { startFrame: number; endFrame: number }, runner: FfmpegRunner, probe: MediaProbe, signal: AbortSignal, owner: string): Promise<DubPicture> {
  const picture = dubPictureTimeline(timeline, range);
  if (picture === null) throw new Error("The cut has no picture to dub.");
  const planned = buildRenderPlan({ production: { ...production, cut: { audio: [], overlays: [] } }, artifacts: store.getBundle().artifacts,
    timeline: { status: "ready", timeline: picture }, scope: { kind: "range", ...range }, preset: "review-cut" });
  if (!planned.ok) throw new Error(planned.reason);
  const plan = planned.plan;
  // A clip whose sound was never measured is left out of a render, and the dub would be timed to silence
  // there (codex on PR 3731): refused in words, until the Studio measures it when the world next opens.
  if ((plan.unmeasuredAudio ?? []).length > 0) {
    const named = plan.unmeasuredAudio!.map(item => item.label).slice(0, 3).join(", ");
    throw new Error(`The sound of ${named} is not measured yet, so the dub would be timed to silence there. Reopen the world so the Studio measures it, then ask for the dub again.`);
  }
  if (plan.effectRender) throw new Error("A clip in this stretch plays at another speed or backwards, which the dub's picture cannot draw yet.");
  // Each card keeps its own copy (codex on PR 3731): a card's filed dub takes its picture away, and
  // another card for the same stretch may still be waiting to send it.
  const key = createHash("sha256").update(JSON.stringify(plan)).digest("hex").slice(0, 16);
  const file = `.staging/scene-dub/${production.meta.id}/${owner}-${key}.mp4`;
  const path = join(store.dir, fromPortable(file));
  if (!await access(toExtendedLength(path)).then(() => true, () => false)) {
    await mkdir(toExtendedLength(join(store.dir, fromPortable(`.staging/scene-dub/${production.meta.id}`))), { recursive: true });
    const drawing = `${path}.${ulid()}.mp4`, graph = `${drawing}.ffgraph`;
    try {
      const args = buildFfmpegArgs(plan, store.dir, drawing, runner.slateFont);
      await runner.run(await graphInFile(args, runner, graph, signal), () => {}, signal);
      await rename(toExtendedLength(drawing), toExtendedLength(path));
    } finally {
      await rm(toExtendedLength(drawing), { force: true }).catch(() => {});
      await rm(toExtendedLength(graph), { force: true }).catch(() => {});
    }
  }
  const bytes = await readFile(toExtendedLength(path));
  const info = await probe.info?.(path, { signal });
  if (!info || info.hasVideo !== true || !Number.isFinite(info.durationSec)) throw new Error("The dub's picture could not be read back.");
  return { file, hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, durationSec: info.durationSec, bytes: bytes.byteLength };
}

export interface SceneDubQuote {
  parts: Array<DubPartPlan & { startFrame: number; endFrame: number; picture: DubPicture }>;
  voices: DubVoice[];
  inputs: EnqueueInput[];
  estimatedMicroUsd: number;
}

/**
 * The dub of a scene as a card prices it: the parts its cut is sent in, each drawn and timed, the
 * voices, the prompts and the jobs, or what stands in the way, in the words the card shows.
 */
/**
 * The scene's Sound board as `get_scene_sound` reads it: its cut, its lines and its cues on the scene's
 * clock. The dub is planned from it, and Lay on Cut names the scene's sounds to the split from it.
 */
export function sceneBoardFor(store: WorldStore, productionId: string, sceneId: string) {
  const bundle = store.getBundle();
  const production = bundle.productions.find(candidate => candidate.meta.id === productionId);
  const scene = production?.scenes.find(candidate => candidate.id === sceneId);
  if (!production || !scene) return { ok: false, refusal: "That scene is no longer in this production." } as const;
  const timeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  if (timeline === null) return { ok: false, refusal: "The production has no cut to dub from." } as const;
  const names = new Map(bundle.sheets.map(sheet => [sheet.id, sheet.name]));
  const score = sceneScore({ scene, beats: [], defaults: sceneUnderLook(scene, production.meta.look).defaults, nameOf: id => names.get(id) });
  const board = sceneSoundBoard({ production, timeline, sceneId: scene.id, score, spots: scene.score?.spots ?? [], shots: orderedShots(scene), artifacts: bundle.artifacts });
  if (board === null) return { ok: false, refusal: `Scene ${scene.number} has no stretch of the cut to dub.` } as const;
  return { ok: true, production, scene, timeline, score, names, board } as const;
}

export async function sceneDubQuote(store: WorldStore, input: {
  productionId: string; sceneId: string; model: ManifestModel; landingStem: string;
  runner: FfmpegRunner; probe: MediaProbe; signal: AbortSignal;
}): Promise<SceneDubQuote | { refusals: string[] }> {
  const read = sceneBoardFor(store, input.productionId, input.sceneId);
  if (!read.ok) return { refusals: [read.refusal] };
  const { production, scene, timeline, score, names, board } = read;
  const playing = new Map(score.beats.flatMap(beat => beat.lines).flatMap(line => line.blockId !== undefined && line.staves?.playing ? [[line.blockId, line.staves.playing] as const] : []));
  const speakerIds = [...new Set(board.lanes.map(lane => lane.speaker))];
  const { voices, problems } = await dubVoices(store, speakerIds, input.probe);
  const plan = scoreDubPlan({ board, speakers: [...voices, ...speakerIds.filter(id => !voices.some(voice => voice.sheetId === id)).map(id => ({ sheetId: id, name: names.get(id) ?? id }))],
    acting: blockId => playing.get(blockId) });
  const refusals = [...problems, ...plan.refusals];
  // Each part is its own job, sent only its own speakers' voices: the limits are each part's (codex on PR 3731).
  for (const [index, part] of plan.parts.entries()) {
    const name = plan.parts.length === 1 ? "the dub" : `part ${index + 1}`;
    if (part.speakers.length > DUB_VOICES_MAX) refusals.push(`${part.speakers.length} people speak in ${name}; a dub carries at most ${DUB_VOICES_MAX} voices.`);
    const seconds = part.speakers.reduce((sum, speaker) => sum + (voices.find(voice => voice.sheetId === speaker.sheetId)?.durationSec ?? 0), 0);
    if (seconds > DUB_SAMPLE_SEC.total) refusals.push(`The voice clips for ${name} run ${Math.round(seconds)} s; a dub takes ${DUB_SAMPLE_SEC.total} s in all.`);
  }
  if (refusals.length > 0) return { refusals: [...new Set(refusals)] };
  const at = (sec: number) => board.startFrame + Math.round(sec * board.frameRate);
  const parts: SceneDubQuote["parts"] = [];
  for (const part of plan.parts) {
    const range = { startFrame: at(part.fromSec), endFrame: Math.min(board.endFrame, at(part.toSec)) };
    // What the picture cannot be drawn from is said on the card, as every other refusal here is.
    try { parts.push({ ...part, ...range, picture: await renderDubPicture(store, production, timeline, range, input.runner, input.probe, input.signal, `${input.landingStem}-${parts.length}`) }); }
    catch (error) { return { refusals: [error instanceof Error ? error.message : String(error)] }; }
  }
  const inputs: EnqueueInput[] = parts.map((part, index) => {
    const sent = part.speakers.map(speaker => voices.find(voice => voice.sheetId === speaker.sheetId)!);
    return {
      worldId: store.worldId, productionId: production.meta.id, target: { kind: SCENE_DUB_TARGET, id: scene.id },
      capability: "scene-dub", provider: input.model.provider, model: input.model.id,
      params: {
        prompt: part.prompt, videoReferences: [part.picture.file],
        referenceMedia: [{ kind: "video", file: part.picture.file, hash: part.picture.hash, durationSec: part.picture.durationSec },
          ...sent.map(voice => ({ kind: "audio" as const, file: voice.file, hash: voice.hash, durationSec: voice.durationSec }))],
        sceneId: scene.id, part: index + 1, parts: parts.length, fromSec: part.fromSec, toSec: part.toSec,
        startFrame: part.startFrame, endFrame: part.endFrame, voices: sent.map(voice => voice.sheetId),
      },
      // Billed on the longer of the picture and the sound it returns, which at normal speed is the picture.
      estimatedMicroUsd: estimateMicroUsd(input.model, { durationSec: Math.ceil(part.picture.durationSec) }),
      landing: { dir: `.staging/scene-dub/${production.meta.id}`, name: `${input.landingStem}-${index}.wav` },
    };
  });
  return { parts, voices, inputs, estimatedMicroUsd: inputs.reduce((sum, job) => sum + job.estimatedMicroUsd, 0) };
}

/** The dub artifact a job filed, found by its job. */
export function filedDub(bundle: { artifacts: readonly ArtifactSidecar[] }, jobId: string): ArtifactSidecar | undefined {
  return bundle.artifacts.find(artifact => artifact.generation?.source === "dub" && artifact.generation.jobId === jobId);
}

/**
 * Each part's dub filed as its job lands, once: on the production's shelf, named for its scene and
 * part, with what it was made from. Its picture goes once it is filed; the landed file goes with it.
 */
export async function fileLandedDubs(store: WorldStore, productionId: string, sceneTitle: string, inputs: readonly EnqueueInput[],
  jobs: readonly Job[], probe: MediaProbe | null): Promise<void> {
  for (const input of inputs) {
    const job = jobs.find(candidate => candidate.worldId === store.worldId && candidate.idempotencyKey === (input as { idempotencyKey?: string }).idempotencyKey);
    if (job?.status !== "succeeded" || job.landedFiles?.[0] === undefined || filedDub(store.getBundle(), job.id)) continue;
    const landed = join(store.dir, fromPortable(job.landedFiles[0]));
    if (!await access(toExtendedLength(landed)).then(() => true, () => false)) continue;
    const params = input.params as { sceneId: string; part: number; parts: number; fromSec: number; toSec: number; startFrame: number; endFrame: number; voices: string[]; prompt: string };
    // A record the scan cannot read is a paid dub lost from the shelf (codex on PR 3731): the name is
    // held to its 120 characters, the title giving way, and the whole is checked before it is written.
    const suffix = params.parts === 1 ? "" : ` · part ${params.part} of ${params.parts}`, room = 120 - "Dub · ".length - suffix.length;
    const title = sceneTitle.length <= room ? sceneTitle : `${sceneTitle.slice(0, room - 1).trimEnd()}…`;
    const generation = ArtifactDubGenerationSchema.parse({
      source: "dub", jobId: job.id, productionId, sceneId: params.sceneId, name: `Dub · ${title}${suffix}`,
      part: params.part, parts: params.parts, fromSec: params.fromSec, toSec: params.toSec, startFrame: params.startFrame, endFrame: params.endFrame,
      voices: params.voices, prompt: params.prompt, provider: job.provider, model: job.model,
      estimatedMicroUsd: job.estimatedMicroUsd, costMicroUsd: job.providerCostMicroUsd ?? null,
    });
    await fileGeneratedArtifact(store, { sourcePath: landed, production: productionId, mediaProbe: probe, generation });
    await rm(toExtendedLength(landed), { force: true }).catch(() => {});
    const picture = Array.isArray(input.params.videoReferences) ? input.params.videoReferences[0] : undefined;
    if (typeof picture === "string") await rm(toExtendedLength(join(store.dir, fromPortable(picture))), { force: true }).catch(() => {});
  }
}
