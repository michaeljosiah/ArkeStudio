import { z } from "zod";
import { canonicalJson } from "./canonical-json.js";
import { PropStateProvenanceSchema } from "./prop.js";
import { ScoreStavesSchema } from "./score-record.js";
import { UlidSchema, SceneIdSchema, SlugSchema, TakeIdSchema } from "./ids.js";

const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const resolution = z.union([z.literal(480), z.literal(720), z.literal(1080)]);
const sound = z.enum(["mute-return-keep-master", "checked-return-or-master", "local-master"]);
export const InspectTakeSchema = z.object({
  kind: z.literal("inspect-take-score"), requestId: UlidSchema, worldId: UlidSchema,
  productionId: SlugSchema, sceneId: SceneIdSchema, approvalId: UlidSchema,
  clipIds: z.array(z.string().min(1).max(200)).min(1).max(512), resolution,
  cameraClipId: z.string().min(1).max(200).optional(),
  retakeFor: TakeIdSchema.optional(),
  sound: sound.optional(),
}).strict();

const binding = z.object({
  role: z.enum(["composition", "camera", "room", "face", "body", "wardrobe", "prop", "guide"]),
  subject: z.string(), shotId: z.string(), path: z.string(),
  /** Body, costume and location plate choices can share the same file. */
  lookId: z.string().min(1).optional(),
  /** Chosen or establishing location view. Earlier scores kept only the path and label. */
  viewId: z.string().min(1).optional(),
  /** Local choice behind this shot's prop. Older orders recorded only the label and file. */
  propState: PropStateProvenanceSchema.optional(),
  /** A guide's shotId identifies its recording for permissions. When the
   * picture changes, also name the shots over which the guide plays. */
  playsIn: z.array(z.string().min(1)).min(1).max(512).optional(),
  /** The selected composition was filed as a character image. Local review only. */
  characterReference: z.string().min(1).optional(),
}).strict();
export type TakeBinding = z.infer<typeof binding>;
const input = z.object({
  name: z.string(), digest: hash, bindings: z.array(binding).min(1),
  durationSec: z.number().positive().optional(),
  // An exact match found locally. This is a warning, never an upload role.
  guidePortraits: z.array(z.object({
    sheetId: SlugSchema, subject: z.string(), role: z.enum(["body", "wardrobe"]).optional(),
  }).strict()).min(1).optional(),
  // Local QC on the complete guide, independent of how much plays in the edit.
  boundarySilence: z.object({
    leadingSec: z.number().nonnegative(), trailingSec: z.number().nonnegative(),
  }).strict().optional(),
}).strict();
export type TakeInput = z.infer<typeof input>;

// Local review evidence bound to the Take Score. Never a provider body field.
const excerpt = {
  sourceInSec: z.number().nonnegative(), sourceOutSec: z.number().positive(),
  startSample: z.number().int().nonnegative().nullable(), endSample: z.number().int().positive().nullable(),
};
const dialogueCue = z.object({
  performanceId: z.string().min(1), speaker: z.string().min(1), text: z.string().min(1),
  startFrame: z.number().int().nonnegative(), endFrame: z.number().int().nonnegative(),
  wholeReading: z.boolean(),
  /** Only notes included in the reviewed prompt, scoped to the automatic shots. */
  direction: ScoreStavesSchema.pick({ playing: true, body: true, eyes: true, listener: true })
    .extend({ shots: z.array(z.number().int().positive()).min(1) }).optional(),
  // Older sealed scores did not name the guide at the cue. Bounds are half-open.
  guide: z.object({ name: z.string().min(1), ...excerpt }).strict().optional(),
  localMaster: z.object({ digest: hash, ...excerpt }).strict().optional(),
}).strict();
export type TakeDialogueCue = z.infer<typeof dialogueCue>;

export const TakeRequestSchema = z.object({
  approvalId: UlidSchema, approvalDigest: hash, productionId: SlugSchema, sceneId: SceneIdSchema,
  provider: z.literal("Topview"), endpoint: z.literal("/v1/common_task/omni_reference/task/submit"),
  model: z.literal("HappyWan"), omniReferenceTaskType: z.literal("auto"), generatingCount: z.literal(1),
  resolution, aspectRatio: z.string(), duration: z.number().int().min(2).max(45),
  frameRate: z.number().positive(), durationFrames: z.number().int().positive(),
  headFrames: z.literal(0), tailFrames: z.number().int().nonnegative(),
  pieces: z.array(z.object({ clipId: z.string(), shotId: z.string(), startFrame: z.number(), endFrame: z.number(),
    takeStart: z.number(), takeEnd: z.number(), sceneStart: z.number() }).strict()),
  sound, prompt: z.string().min(1).max(20000),
  /** The authored words are in prompt. Keep the review details local. */
  promptOverrides: z.array(z.object({
    clipId: z.string(),
    staleSheets: z.array(z.object({ sheetId: SlugSchema, from: z.number().int().positive(), to: z.number().int().positive() }).strict()),
  }).strict()).optional(),
  dialogueCues: z.array(dialogueCue).optional(),
  retakeFor: TakeIdSchema.optional(),
  inputImages: z.array(input).max(50), inputAudios: z.array(input).max(10),
  // SPEC-069 R-70. Omit on existing decisions to preserve the sealed digest.
  inputVideos: z.array(input).length(1).optional(),
  estimate: z.object({ basis: z.literal("published-rate"), hundredthsPerSecond: z.number().int().positive(),
    totalHundredths: z.number().int().positive(), balance: z.null(), bindingQuote: z.literal(false) }).strict(),
}).strict();
export type TakeRequest = z.infer<typeof TakeRequestSchema>;
type TakeMedia = Pick<TakeRequest, "inputImages" | "inputVideos" | "inputAudios">;
export const HAPPY_WAN_CAMERA_BYTES = 200 * 1024 * 1024;

/** Use the same order for inspection, verifying bytes and assigning upload handles. */
export function takeMediaInputs({ inputImages, inputVideos, inputAudios }: TakeMedia) {
  return [...inputImages, ...(inputVideos ?? []), ...inputAudios];
}

/** SPEC-069 R-23–24. Keep the picture clock separate from a guide's
 * source samples, including when the recording starts in another shot. */
export function takeReferencePieces(pieces: TakeRequest["pieces"], binding: TakeBinding) {
  const shots = new Set(binding.playsIn ?? [binding.shotId]);
  return pieces.filter(piece => shots.has(piece.shotId));
}

/** Only ask for speech we can check as a whole, in one continuous pass. */
export function dialogueRequestIssue({ pieces, dialogueCues }: Pick<TakeRequest, "pieces" | "dialogueCues">) {
  if (!dialogueCues?.length) return "This selection has no timed dialogue.";
  for (const [i, cue] of dialogueCues.entries()) {
    if (!cue.guide) return `Refresh the Take Score to check the voice guide for ${cue.speaker}.`;
    if (!cue.wholeReading) return `Only part of ${cue.speaker}’s line plays here. For spoken dialogue, choose consecutive shots that cover the full recording and check its trims.`;
    if (cue.startFrame < (dialogueCues[i - 1]?.endFrame ?? 0)) {
      return `${cue.speaker}’s line overlaps the previous reading. For spoken dialogue, choose a group with separate readings.`;
    }
  }
  if (pieces.some((piece, i) => i && piece.startFrame !== pieces[i - 1]!.endFrame)) {
    return "These shots skip part of the Cut. For spoken dialogue, choose consecutive shots or review each separately.";
  }
  return null;
}

export function canRequestDialogue(score: Pick<TakeRequest, "pieces" | "dialogueCues">) {
  return dialogueRequestIssue(score) === null;
}

// Topview Omni Reference, HappyWan. Integer hundredths of
// provider credits. A local estimate is never a binding quote or wallet reading.
// https://docs.topview.ai/reference/image-to-video-v2-text-to-video-omni-reference-api-usage
function happyWanRate(size: TakeRequest["resolution"], camera: boolean) {
  return (camera ? { 480: 60, 720: 100, 1080: 200 } : { 480: 30, 720: 50, 1080: 100 })[size];
}

export function happyWanPublishedMicros({ resolution, duration, inputVideos }: Pick<TakeRequest, "resolution" | "duration" | "inputVideos">) {
  return happyWanRate(resolution, !!inputVideos?.length) * duration * 10_000;
}

export function happyWanDuration(frames: number, rate: number) {
  if (!Number.isSafeInteger(frames) || !Number.isSafeInteger(rate) || frames <= 0 || rate <= 0) return null;
  const duration = Math.max(2, Math.ceil(frames / rate));
  return duration <= 45 ? duration : null;
}

export function happyWanEstimate(frames: number, rate: number, size: TakeRequest["resolution"], camera = false) {
  const duration = happyWanDuration(frames, rate);
  if (duration === null) {
    throw new Error("Choose a shorter group. HappyWan accepts 2 to 45 whole seconds.");
  }
  const hundredthsPerSecond = happyWanRate(size, camera);
  return { duration, headFrames: 0 as const, tailFrames: duration * rate - frames,
    estimate: { basis: "published-rate" as const, hundredthsPerSecond, totalHundredths: duration * hundredthsPerSecond,
      balance: null, bindingQuote: false as const } };
}

export function takeGuideName(index: number) {
  return "Audio" + (index + 1);
}

/** Keep a short excerpt visible in both the prompt and the guide review. */
export function takeCueTimes(startSec: number, endSec: number) {
  const digits = endSec - startSec < .001 ? 6 : 3;
  return [startSec.toFixed(digits), endSec.toFixed(digits)] as const;
}

const happyWanAspects = ["9:16", "3:4", "1:1", "4:3", "16:9", "21:9"];

export function checkHappyWanAspect(aspect: string) {
  if (!happyWanAspects.includes(aspect)) {
    throw new Error("HappyWan supports " + happyWanAspects.join(", ") + ". Choose a route that keeps this film’s aspect ratio.");
  }
}

export function takeInputs(entries: readonly { binding: TakeBinding; digest: string; durationSec?: number }[]) {
  const inputImages: TakeInput[] = [], inputVideos: TakeInput[] = [], inputAudios: TakeInput[] = [];
  for (const entry of entries) {
    if (entry.binding.role === "camera") {
      inputVideos.push({ name: "Video1", digest: entry.digest, bindings: [entry.binding], durationSec: entry.durationSec });
      continue;
    }
    const audio = entry.binding.role === "guide";
    const group = audio ? inputAudios : inputImages;
    const existing = group.find(item => item.digest === entry.digest);
    if (existing) {
      if (existing.durationSec !== entry.durationSec) throw new Error("Conflicting measurements for one recording.");
      existing.bindings.push(entry.binding);
      continue;
    }
    group.push({ name: audio ? takeGuideName(group.length) : "Image" + (group.length + 1), digest: entry.digest,
      bindings: [entry.binding], ...(audio ? { durationSec: entry.durationSec } : {}) });
  }
  const media = { inputImages, ...(inputVideos.length ? { inputVideos } : {}), inputAudios };
  checkHappyWanInputs(media);
  return media;
}

export function happyWanGuideIssue(durations: readonly number[]) {
  if (durations.some(seconds => !seconds || seconds < 2 || seconds > 45)) {
    return "Each guide must be 2–45 seconds. Review a different recording or route.";
  }
  if (durations.length > 10 || durations.reduce((sum, seconds) => sum + seconds, 0) > 45) {
    return "Split this group. HappyWan allows 10 guides totalling at most 45 seconds.";
  }
  return null;
}

// Recheck a saved manifest without rebuilding, renaming or reordering its inputs.
function checkHappyWanInputs(media: TakeMedia) {
  const { inputImages, inputVideos, inputAudios } = media;
  const issue = happyWanGuideIssue(inputAudios.map(item => item.durationSec ?? 0));
  if (issue) throw new Error(issue);
  if (inputImages.length > 50) throw new Error("Split this group. HappyWan allows 50 pictures.");
  if (inputImages.some((item, i) => item.name !== "Image" + (i + 1) || item.durationSec !== undefined ||
    item.bindings.some(binding => binding.role === "guide" || binding.role === "camera" || binding.playsIn || !/\.(png|jpe?g|webp)$/i.test(binding.path)))) {
    throw new Error("Use an ordered set of PNG, JPEG or WebP pictures.");
  }
  if (inputVideos) {
    const clip = inputVideos[0], camera = clip?.bindings[0];
    if (inputVideos.length !== 1 || !clip || clip.name !== "Video1" || clip.bindings.length !== 1 ||
      camera?.role !== "camera" || camera.playsIn || !/\.mp4$/i.test(camera.path) ||
      !(clip.durationSec && clip.durationSec >= 2 && clip.durationSec <= 45)) {
      throw new Error("Use a single MP4 camera reference lasting 2–45 seconds.");
    }
    if (inputImages.some(item => item.bindings.some(b => b.role === "composition" && b.shotId === camera.shotId))) {
      throw new Error("The camera reference replaces the composition picture for its shot.");
    }
  }
  if (inputAudios.some((item, i) => item.name !== takeGuideName(i) ||
    item.bindings.some(binding => binding.role !== "guide" || !/\.(wav|mp3)$/i.test(binding.path)))) {
    throw new Error("Review the ordered voice guides. Use WAV or MP3 recordings.");
  }
  const all = takeMediaInputs(media);
  if (new Set(all.map(item => item.digest)).size !== all.length) {
    throw new Error("Review the references. Each file must have one upload and one media type.");
  }
}

/** SPEC-069 R-24. The manifest already groups identical bytes, even across
 * shots and filenames. This can flag an exact cast reference, never certify
 * that a different picture contains no likeness. */
export function castCompositionMatches(request: Pick<TakeRequest, "inputImages">) {
  return request.inputImages.flatMap(({ name, bindings, guidePortraits }) => {
    const compositions = bindings.filter(item => item.role === "composition");
    const cast = [
      ...bindings.filter(item => item.role === "face" || item.role === "body" || item.role === "wardrobe"),
      ...compositions.flatMap(item => item.characterReference
        ? [{ subject: item.characterReference, role: "character reference" }] : []),
      ...(guidePortraits ?? []).map(({ subject, role }) => ({ subject, role: "speaker’s " + (role ?? "main photo") })),
    ];
    return compositions.length && cast.length ? [{ name, compositions, cast }] : [];
  });
}

/** A director can flag a different picture of the same person. Exact matches
 * stay mandatory and cannot be cleared by changing the manual list. */
export function compositionReview(request: Pick<TakeRequest, "inputImages">, marked: readonly string[] = []) {
  const matches = castCompositionMatches(request);
  const choices = request.inputImages.filter(image => image.bindings.some(b => b.role === "composition") &&
    !matches.some(match => match.name === image.name));
  const flagged = choices.filter(image => marked.includes(image.digest)).map(image => image.digest);
  return { matches, choices, flagged, needsOverride: matches.length > 0 || flagged.length > 0 };
}

// The rendered docs can collapse the angle brackets. The raw Omni Reference
// examples use the exact case-sensitive name inside three brackets on each side.
export function happyWanReference(item: Pick<TakeInput, "name">) {
  return `<<<${item.name}>>>`;
}

export function checkHappyWanReferences(request: TakeRequest) {
  checkHappyWanAspect(request.aspectRatio);
  checkHappyWanInputs(request);
  const cues = request.dialogueCues ?? [];
  if (request.sound === "local-master") {
    const local = new Set(cues.map(cue => cue.localMaster?.digest));
    if (request.inputAudios.length || cues.some(cue => cue.guide || !cue.localMaster) ||
      takeMediaInputs(request).some(input => local.has(input.digest))) {
      throw new Error("Keep the recordings out of the upload. Review the Take Score again.");
    }
  } else if (cues.some(cue => cue.localMaster)) throw new Error("Review the voice guides again.");
  const shots = new Set(request.pieces.map(piece => piece.shotId));
  if (shots.size !== request.pieces.length) throw new Error("Each returned segment needs a separate shot. Review the Take Score again.");
  const camera = request.inputVideos?.[0];
  if (camera && request.omniReferenceTaskType !== "auto") {
    throw new Error("Use the camera clip as a reference only.");
  }
  if (camera && (!shots.has(camera.bindings[0]!.shotId) || !request.prompt.includes(happyWanReference(camera)))) {
    throw new Error("The camera reference must match a shot and appear in the prompt.");
  }
  for (const audio of request.inputAudios) {
    if (audio.bindings.some(binding => binding.playsIn?.some(id => !shots.has(id)))) {
      throw new Error("Review the voice guide. Its playback refers to a shot outside this take.");
    }
  }
  const references = new Set(takeMediaInputs(request).map(happyWanReference));
  for (const token of request.prompt.match(/<+(?:image|audio|video)\d+>+/gi) ?? []) {
    if (!references.has(token)) throw new Error("Review the Take Score again. A Topview reference does not match its media.");
  }
}

/** Transport can only substitute a handle for the very same bytes. No local paths,
 * review metadata, credentials or pricing enter the provider body. */
export function happyWanBody(request: TakeRequest, fileIdFor: (digest: string) => string) {
  checkHappyWanReferences(request);
  const bind = (item: TakeInput) => {
    const fileId = fileIdFor(item.digest);
    if (!fileId) throw new Error("Missing file handle for " + item.name);
    return { name: item.name, fileId };
  };
  const { model, prompt, omniReferenceTaskType, generatingCount, duration, resolution, aspectRatio } = request;
  return { model, prompt, omniReferenceTaskType, generatingCount, duration, resolution, aspectRatio,
    ...(request.inputImages.length ? { inputImages: request.inputImages.map(bind) } : {}),
    ...(request.inputVideos ? { inputVideos: request.inputVideos.map(bind) } : {}),
    ...(request.inputAudios.length ? { inputAudios: request.inputAudios.map(bind) } : {}) };
}

export function takeRequestMaterial(request: TakeRequest): string {
  return canonicalJson(TakeRequestSchema.parse(request));
}

/** Local review only. Approval still binds the complete request digest. */
export function takeRequestChanges(before: TakeRequest, after: TakeRequest): string[] {
  const changes: string[] = [];
  if (before.resolution !== after.resolution) changes.push(`Resolution · ${before.resolution}p → ${after.resolution}p`);
  if (before.aspectRatio !== after.aspectRatio) changes.push(`Aspect · ${before.aspectRatio} → ${after.aspectRatio}`);
  if (before.prompt !== after.prompt) changes.push("Generation prompt changed");
  if (before.sound !== after.sound) changes.push(after.sound === "local-master" ? "Keep voice recordings local"
    : after.sound === "checked-return-or-master" ? "Request spoken dialogue for review"
    : before.sound === "local-master" ? "Send voice guides and mute the return" : "Mute the return and keep the master");
  if (canonicalJson(before.promptOverrides ?? []) !== canonicalJson(after.promptOverrides ?? [])) {
    changes.push("Manual prompts or their cited sheets changed");
  }
  if (before.retakeFor !== after.retakeFor) changes.push("Retake source changed");
  if (canonicalJson(before.pieces) !== canonicalJson(after.pieces) || before.frameRate !== after.frameRate ||
    before.durationFrames !== after.durationFrames || before.duration !== after.duration || before.tailFrames !== after.tailFrames) {
    changes.push("Picture order or timing changed");
  }
  if (canonicalJson(before.dialogueCues ?? []) !== canonicalJson(after.dialogueCues ?? [])) changes.push("Dialogue cues changed");
  for (const key of ["inputImages", "inputVideos", "inputAudios"] as const) {
    const previous = before[key] ?? [], current = after[key] ?? [];
    for (let i = 0; i < Math.max(previous.length, current.length); i++) {
      const a = previous[i], b = current[i];
      if (!b) changes.push(`${a!.name} removed`);
      else if (!a) changes.push(`${b.name} added`);
      else if (a.digest !== b.digest) {
        const source = previous.find(item => item.digest === b.digest);
        changes.push(source ? `${b.name} now uses the media from ${source.name}` : `${b.name} media changed`);
      } else if (canonicalJson(a) !== canonicalJson(b)) changes.push(`${b.name} reference details changed`);
    }
  }
  if (before.estimate.totalHundredths !== after.estimate.totalHundredths) {
    const credits = (score: TakeRequest) => (score.estimate.totalHundredths / 100).toFixed(2);
    changes.push(`Local estimate · ${credits(before)} → ${credits(after)} credits`);
  }
  if (!changes.length) {
    const current = takeRequestMaterial(after);
    if (takeRequestMaterial(before) !== current) {
      // Keep this difference nonempty. The same inputs under another
      // approval cannot authorize automatic placement of an old order.
      const sameInputs = takeRequestMaterial({ ...before, approvalId: after.approvalId, approvalDigest: after.approvalDigest }) === current;
      changes.push(sameInputs ? "Scene approved again. Take inputs unchanged." : "Approved edit or settings changed");
    }
  }
  return changes;
}

/** A remake may change only the resolution and its price. Compare the rebuilt
 * request, including the original retake exclusions, before offering a quote. */
export function remakeDifference(source: TakeRequest, next: TakeRequest): string | null {
  if (next.resolution <= source.resolution) return "Choose a higher resolution.";
  if (source.prompt !== next.prompt) return "The prompt changed.";
  if (canonicalJson(takeMediaInputs(source)) !== canonicalJson(takeMediaInputs(next))) {
    return "The references changed.";
  }
  const expected = { ...source, resolution: next.resolution, estimate: next.estimate };
  return takeRequestMaterial(expected) === takeRequestMaterial(next) ? null : "The approved edit or take settings changed.";
}

export function takeSizes(sizes: readonly TakeRequest["resolution"][], above?: TakeRequest["resolution"]) {
  return sizes.filter(size => above === undefined || size > above).sort((a, b) => a - b);
}
