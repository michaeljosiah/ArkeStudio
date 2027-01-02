import { z } from "zod";
import { canonicalJson } from "./canonical-json.js";
import { effectPresetDefinition } from "./editor-effect-catalogue.js";
import { filmDialogueOverlaps } from "./film-delivery.js";
import { SceneIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { performanceLineKey } from "./performance.js";
import { performanceWords, wordDifferences } from "./performance-words.js";
import { ScriptBlockSchema, type ScriptBlock } from "./scene.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import type { ProductionBundle } from "./client-state.js";
import { soundFrames } from "./dialogue-timing.js";
import { isDuckable } from "./render-plan.js";
import { animaticLayers, type AnimaticRange } from "./take-timing.js";
import { MixSettingsSchema } from "./timeline.js";

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const AnimaticApprovalSchema = z.object({
  format: z.literal(1), requestId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
  approvedAt: z.string().datetime(), sceneVersion: z.number().int().positive(),
  revision: z.number().int().nonnegative(), digest,
  snapshot: z.string().min(1),
  media: z.array(z.object({ path: z.string().min(1), hash: digest,
    file: z.string().regex(/^[0-9a-f]{64}\.(png|jpe?g|webp|avif|gif|mp4|mov|webm|m4v|mp3|wav|flac|ogg|m4a|aac)$/) }).strict()),
}).strict().superRefine((record, ctx) => {
  // Snapshot text is portable world data. Never hand a malformed record to the monitor.
  try {
    const snapshot = JSON.parse(record.snapshot);
    const plan = snapshot.plan;
    if (snapshot.sceneId === record.sceneId && snapshot.productionId === record.productionId &&
      snapshot.sceneVersion === record.sceneVersion && [24, 25, 30].includes(plan.frameRate) &&
      Number.isFinite(plan.totalSec) && plan.totalSec > 0 && Array.isArray(plan.items) &&
      Array.isArray(plan.audio) && Array.isArray(plan.overlays) && Array.isArray(plan.speech) &&
      plan.mix && Array.isArray(snapshot.slots) && snapshot.slots.length &&
      record.media.every(item => item.file.startsWith(item.hash.slice(7) + ".")) &&
      [...plan.audio, ...plan.overlays, ...snapshot.slots].every(item =>
        typeof item.path === "string" && record.media.some(media => media.path === item.path))) return;
  } catch { /* The scan reports an invalid review against its own file. */ }
  ctx.addIssue({ code: "custom", message: "Invalid animatic snapshot or retained media." });
});
export type AnimaticApproval = z.infer<typeof AnimaticApprovalSchema>;

export function latestAnimatic(production: ProductionBundle, sceneId: string) {
  return production.animaticApprovals?.findLast(record => record.sceneId === sceneId);
}

/** Half-open film frames so review can seek on the same clock as Picture. */
export interface AnimaticIssue {
  reason: string;
  startFrame: number;
  endFrame: number;
  shotId?: string;
  missingLine?: string;
  unlinkedBlockId?: string;
  words?: { performanceId: string; expectedHash: string; expectedTextHash: string; transcript?: string };
}

export interface SpokenInterval {
  startFrame: number;
  endFrame: number;
  clipped: boolean;
  pauseFrames?: number;
}

// Check source time before rounding to frames. A trim may remove a single
// sample without moving the visible frame. Seek inside the cue, even if
// the missing words would fall outside the scene.
function spokenInterval(range: AnimaticRange, cue: AnimaticRange["plan"]["audio"][number],
  speech: { startSec: number; endSec: number }) {
  const offset = cue.startSec - cue.sourceInSec;
  const head = speech.startSec + offset < cue.startSec - 1e-8;
  const tail = speech.endSec + offset > cue.endSec + 1e-8;
  const clipped = head || tail;
  const { start, end } = soundFrames(clipped ? cue : {
    startSec: speech.startSec + offset, endSec: speech.endSec + offset,
  }, range.plan.frameRate);
  const measured: SpokenInterval = { startFrame: range.startFrame + start, endFrame: range.startFrame + end, clipped };
  if (!clipped) return { measured };
  const frames: number[] = [];
  if (head) frames.push(measured.startFrame);
  if (tail && frames[0] !== measured.endFrame - 1) frames.push(measured.endFrame - 1);
  const edge = head && tail ? "extends past both ends of" : head ? "starts before" : "ends after";
  return { measured, trim: { frames, edge } };
}

/** SPEC-069 R-21, R-66. The reviewed choices come from the saved scene and the
 * audible edit. No second approval is needed for a chosen read or picture. */
export function animaticDecision(production: ProductionBundle, range: AnimaticRange) {
  // Optional measurements can arrive after approval. Keep them out of the signed edit.
  const speechTrims: { performanceId: string; frames: number[]; reason: string }[] = [];
  const scene = production.scenes.find(item => item.id === range.sceneId);
  if (!scene || !scene.version || range.productionId !== production.meta.id || range.sceneVersion !== scene.version) {
    return { ok: false as const, reason: "Reopen the saved scene before reviewing it.", issues: [] as AnimaticIssue[], speechTrims };
  }
  const shots = orderedShots(scene);
  const issues: AnimaticIssue[] = [];
  const readings: (NonNullable<AnimaticIssue["words"]> & { label: string; measured?: SpokenInterval })[] = [];
  const { startFrame, endFrame } = range;
  const soundIssue = (cue: { startSec: number; endSec: number }, reason: string, words?: AnimaticIssue["words"]) => {
    const { start, end } = soundFrames(cue, range.plan.frameRate);
    issues.push({ reason, startFrame: startFrame + start, endFrame: startFrame + end, ...(words ? { words } : {}) });
  };
  const reads = new Set<string>();
  const wordExceptions: string[] = [];
  const voices = range.plan.audio.filter(item => item.role === "dialogue");
  // A take can occupy the selected reading's clip. Follow that binding for
  // repairs only. approvedTakeRange must still verify it against the master.
  const takeReadings = new Map<string, string>();
  if (production.timeline?.status === "ready") {
    for (const track of production.timeline.timeline.tracks) for (const { id, source } of track.clips) {
      if (source.kind === "performance" && source.takeSound && range.cues[id]?.sourceId === source.takeSound.takeId) {
        takeReadings.set(id, source.performanceId);
      }
    }
  }
  const readingId = ({ clipId }: typeof voices[number]) => clipId && (takeReadings.get(clipId) ?? range.cues[clipId]?.sourceId);
  const lines = scene.script?.blocks.length
    ? scene.script.blocks.filter(block => block.kind === "dialogue").map(block => ({
      blockId: block.id, speaker: block.speaker, text: block.text,
      covered: shots.filter(shot => shot.covers?.some(cover => cover.blockId === block.id)),
    }))
    : shots.flatMap(shot => shot.audio && ["vo", "dialogue"].includes(shot.audio.kind)
      ? [{ blockId: undefined, speaker: shot.audio.speaker, text: shot.audio.line, covered: [shot] }] : []);
  for (const line of lines) {
    const choices = line.covered.flatMap(shot => {
      const key = performanceLineKey({ sceneId: scene.id, shotId: shot.id, ...(line.blockId ? { blockId: line.blockId } : {}) });
      const id = production.performanceReview.selections[key]?.performanceId;
      const read = production.performances.find(item => item.id === id);
      return read && performanceLineKey(read.target) === key && read.target.speakerSheetId === line.speaker ? [read] : [];
    });
    const read = choices[0];
    const label = line.text?.trim().slice(0, 65) || line.blockId || "Unwritten dialogue";
    const shotId = read?.target.shotId ?? line.covered[0]?.id;
    const slot = range.slots.find(item => item.shotId === shotId);
    const placement = slot ? { startFrame: slot.startFrame, endFrame: slot.endFrame, shotId } : { startFrame, endFrame };
    if (!read || !line.text?.trim() || choices.length !== 1 || reads.has(read.id)) {
      const reason = !line.covered.length ? `Link “${label}” to a shot before choosing its reading.`
        : !line.speaker || !line.text?.trim() ? `Check the words and speaker for “${label}”.`
        : `Choose one master reading for “${label}”.`;
      // Identical words can occur twice in one shot. Use the same occurrence as the reading picker.
      const missingLine = !read && shotId && line.speaker && line.text?.trim()
        ? performanceLineKey({ sceneId: scene.id, shotId, blockId: line.blockId }) : undefined;
      issues.push({ ...placement, reason, ...(missingLine && { missingLine }),
        ...(!shotId && line.blockId && { unlinkedBlockId: line.blockId }) });
      continue;
    }
    reads.add(read.id);
    const played = voices.filter(item => readingId(item) === read.id);
    // A selected alternate may need its first word check before it can replace a clip.
    // Keep a reviewed exception tied to listening on the Cut.
    const words = performanceWords(read, line.text, production.performanceWordChecks);
    const target = { performanceId: read.id, expectedHash: read.provenance.outputHash, expectedTextHash: read.target.authoredTextHash };
    if (!played.length) {
      if (words.status === "unchecked") {
        issues.push({ ...placement, reason: `Check the selected reading for “${label}” before placement.`, words: target });
      } else if (words.status === "match" || words.status === "exception") {
        issues.push({ ...placement, reason: `Place the selected reading for “${label}” on Dialogue from the Cut Library.` });
      } else {
        issues.push({ ...placement, reason: `Choose another reading for “${label}”. The selected recording could not be matched to the script.` });
      }
    }
    if (played.length > 1) {
      for (const cue of played) soundIssue(cue, `“${label}” plays more than once. Keep one placement on Dialogue.`);
    }
    if (played.length !== 1) continue;
    const cue = played[0]!;
    if (cue.clipId && takeReadings.has(cue.clipId)) {
      soundIssue(cue, `Check the take dialogue for “${label}” in Take diagnostics or restore the master there.`);
      continue;
    }
    if (words.status === "stale" || production.performanceReview.reviews.findLast(item => item.performanceId === read.id)?.decision === "reject") {
      issues.push({ ...placement, reason: `Choose a current, accepted reading for “${label}”.` });
    } else if (words.status === "unchecked") {
      soundIssue(cue, `Check the words in “${label}” before approval.`, target);
    } else if (words.status === "unavailable") {
      soundIssue(cue, `No usable word comparison for “${label}”. Check the line and choose another reading.`);
    } else if (words.status === "mismatch") {
      soundIssue(cue, `Script “${line.text}”. ${wordDifferences(words)}`, { ...target, transcript: words.comparison.observedText });
    } else if (words.status === "exception") {
      wordExceptions.push(words.check.requestId);
    } else if (read.file.endsWith(".wav")) {
      const span = words.speech && spokenInterval(range, cue, words.speech);
      if (span?.trim) speechTrims.push({ performanceId: read.id, frames: span.trim.frames,
        reason: `“${label}” · Speech ${span.trim.edge} this cue. Extend the cue or choose another reading before final review.` });
      readings.push({ ...target, label, measured: span?.measured });
    }
  }
  for (const cue of voices) {
    const id = readingId(cue);
    if (!id || !reads.has(id)) {
      const name = cue.clipId && range.cues[cue.clipId]?.label || "Dialogue";
      soundIssue(cue, lines.length
        ? `“${name}” is extra Dialogue. Check it against the selected readings or correct its sound role.`
        : `“${name}” plays on Dialogue but this scene has no spoken lines. Add the lines and choose their readings, or correct the sound role.`);
    }
  }
  for (const cue of range.plan.unmeasuredAudio ?? []) soundIssue(cue, `Measure “${cue.label}” or mute it before approval.`);
  for (const overlap of filmDialogueOverlaps(production, range.plan)) {
    soundIssue(overlap, "Take audio plays over its approved recording. Mute the take or its separate audio clip. Keep the selected reading on Dialogue.");
  }
  // Effect layers stay on the film clock. A reaction or a broken target
  // can hold just one frame, even when the effect spans two scenes.
  const effects = range.plan.effectRender;
  if (effects?.issues.length) {
    const layers = new Map(effects.effectLayers.map(layer => [layer.effect.id, layer.effect]));
    for (const issue of effects.issues) {
      const effect = layers.get(issue.effectId);
      const name = effect ? effectPresetDefinition(effect.preset).label : "Picture effect";
      const repair = issue.kind === "missing-target"
        ? "The effect’s picture target is missing. Select the effect and choose a Visual target in the Inspector."
        : "The animatic can’t save the audio reaction. To use the base effect, turn off React to audio in the Inspector.";
      issues.push({ startFrame: effect ? Math.max(startFrame, effect.startFrame) : startFrame,
        endFrame: effect ? Math.min(endFrame, effect.startFrame + effect.durationFrames) : endFrame,
        reason: `${name} · ${repair}` });
    }
  }
  if (issues.length) {
    issues.sort((a, b) => a.startFrame - b.startFrame);
    return { ok: false as const, reason: [...new Set(issues.map(issue => issue.reason))].join(" "), issues, speechTrims };
  }

  // A missing measurement or a partial line could fill an apparent pause.
  // Use the latest end across overlapping speakers, even in a different script order.
  const spans = readings.flatMap(item => item.measured && !item.measured.clipped ? [item.measured] : []);
  if (spans.length === lines.length) {
    let previousEnd: number | undefined;
    for (const span of spans.sort((a, b) => a.startFrame - b.startFrame)) {
      if (previousEnd !== undefined && span.startFrame > previousEnd) span.pauseFrames = span.startFrame - previousEnd;
      previousEnd = Math.max(previousEnd ?? 0, span.endFrame);
    }
  }
  // Timeline revisions and unrelated scenes can move without changing these frames.
  const { revision: _revision, ...plan } = range.plan;
  const snapshot = canonicalJson({
    ...range, plan, script: scene.script ?? null, readings: [...reads],
    ...(wordExceptions.length ? { wordExceptions } : {}),
    screenplay: shots.map(shot => ({ id: shot.id, description: shot.description, audio: shot.audio, covers: shot.covers })),
    sources: [...range.sources].sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1),
  });
  return { ok: true as const, snapshot, reads: [...reads], wordExceptions, readings, speechTrims };
}

// Keep the signed snapshot and its original place in the film intact. Only the
// comparison runs on scene time, including for approvals made before this change.
export function sceneMaterial(snapshot: string, speechContext: "audible" | "legacy" = "audible") {
  const value = JSON.parse(snapshot) as AnimaticRange;
  const origin = value.startFrame;
  const { plan } = value;
  if (!Number.isSafeInteger(origin) || plan.scope.kind !== "range") throw new Error("Invalid scene range.");
  const relative = <T extends { startFrame: number; endFrame: number }>(item: T) =>
    ({ ...item, startFrame: item.startFrame - origin, endFrame: item.endFrame - origin });
  const fade = (item?: { startFrame: number; durationFrames: number }) =>
    item && { ...item, startFrame: item.startFrame - origin };
  // Older approvals retained layers from other scenes. Preserve stack order
  // within this scene. Procedural effects still depend on absolute film time.
  const layers = plan.effectRender && animaticLayers(plan.effectRender);
  const effectRender = layers && {
    ...(layers.effectLayers.length ? layers : relative(layers)),
    pictureLayers: layers.pictureLayers.map((picture, order) => ({
      ...relative(picture), order, fadeIn: fade(picture.fadeIn), fadeOut: fade(picture.fadeOut),
    })),
  };
  const sec = origin / plan.frameRate;
  // windowPlan keeps neighbouring speech for look-ahead and release.
  // A voice entirely outside the scene only matters to the review if
  // its envelope reaches music or ambience that follows speech.
  const { mix } = plan;
  const speech = speechContext === "legacy" ? plan.speech : plan.speech.filter(region =>
    (region.startSec < plan.totalSec && region.endSec > 0) ||
    (mix.speechFirst && mix.duckingDb !== 0 && plan.audio.some(item =>
      isDuckable(item.role) && item.ducks !== false &&
      item.startSec < region.endSec + mix.releaseMs / 1000 &&
      item.endSec > region.startSec - mix.lookAheadMs / 1000)));
  // SPEC-069 §3.2. A prompt edit advances the scene version. Compare the
  // actual screenplay, pictures and mix here. Keep the version in the
  // signed record and in the stale capture check before a new approval.
  const { sceneVersion: _sceneVersion, ...edit } = value;
  const local = { ...relative(edit), slots: value.slots.map(relative), plan: {
    ...plan, speech, scope: relative(plan.scope),
    range: { startSec: plan.range.startSec - sec, endSec: plan.range.endSec - sec },
    effectRender,
  } };
  return comparisonKey(local);
}

// Subtracting a film offset can leave binary residue in windowed cue times.
function comparisonKey(value: unknown) {
  return canonicalJson(JSON.parse(JSON.stringify(value, (key, item) =>
    key.endsWith("Sec") && typeof item === "number" ? Math.round(item * 1e9) / 1e9 : item)));
}

export function matchesAnimatic(record: Pick<AnimaticApproval, "snapshot">, snapshot: string): boolean {
  if (record.snapshot === snapshot) return true;
  try { return sceneMaterial(record.snapshot) === sceneMaterial(snapshot); }
  catch { return false; }
}

// A prior approval can come from an older world. Compare only the fields
// we can identify on both sides. Never use this summary to grant approval.
const scriptReview = z.object({
  productionId: z.string(), sceneId: z.string(),
  script: z.object({ blocks: z.array(ScriptBlockSchema) }).nullable(),
});

/** SPEC-023 R-13. Pair even identical speeches by block. An insertion or
 * removal shifts line numbers without reordering the surviving lines. */
export function animaticScriptChanges(record: Pick<AnimaticApproval, "snapshot" | "productionId">, scene: SceneRecord) {
  let old;
  try { old = scriptReview.parse(JSON.parse(record.snapshot)); }
  catch { return null; }
  if (old.sceneId !== scene.id || old.productionId !== record.productionId) return null;
  return screenplayChanges(old.script?.blocks ?? [], scene.script?.blocks ?? []);
}

/** Compare a proposal and a pinned edit by the same stable line identities. */
export function screenplayChanges(prior: readonly ScriptBlock[], current: readonly ScriptBlock[]) {
  const index = (blocks: readonly ScriptBlock[]) => new Map(blocks.map((block, i) => [block.id, { ...block, number: i + 1 }]));
  const approved = index(prior);
  const now = index(current);
  if (approved.size !== prior.length || now.size !== current.length) return null;
  const shared = prior.filter(block => now.has(block.id));
  const moved = new Set(current.filter(block => approved.has(block.id))
    .filter((block, i) => block.id !== shared[i]?.id).map(block => block.id));
  return [...new Set([...now.keys(), ...approved.keys()])].flatMap(id => {
    const before = approved.get(id);
    const after = now.get(id);
    const reasons: string[] = [];
    if (!before || !after) reasons.push(before ? "Removed" : "Added");
    else {
      if (before.kind !== after.kind) reasons.push("Line type");
      if (before.speaker !== after.speaker) reasons.push("Speaker");
      if (before.text !== after.text) reasons.push("Words");
      if (moved.has(id)) reasons.push("Order");
    }
    return reasons.length ? [{ id, before, after, reasons }] : [];
  });
}

const pictureReview = z.object({
  sceneId: z.string(), productionId: z.string(), startFrame: z.number().int(),
  plan: z.object({ frameRate: z.number().positive() }),
  sources: z.array(z.object({ id: z.string(), path: z.string(), kind: z.string(), hash: z.string().nullable() })).readonly(),
  slots: z.array(z.object({
    clipId: z.string(), shotId: z.string(), number: z.number().int(), startFrame: z.number().int().nonnegative(), endFrame: z.number().int().positive(),
    still: z.boolean(), finalStill: z.literal(true).optional(), sourceId: z.string(), path: z.string(), sourceInSec: z.number().finite(),
  })).min(1).readonly(),
});

function pictureWindows(range: z.infer<typeof pictureReview>) {
  const sources = new Map(range.sources.map(source => [source.id, source]));
  if (range.slots.some(slot => sources.get(slot.sourceId)?.path !== slot.path ||
    slot.startFrame < range.startFrame || slot.startFrame >= slot.endFrame)) return null;
  return new Map(range.slots.map(slot => {
    const source = sources.get(slot.sourceId)!;
    const key = JSON.stringify([slot.clipId, slot.shotId]);
    return [key, {
      number: slot.number, start: slot.startFrame - range.startFrame, end: slot.endFrame - range.startFrame,
      fps: range.plan.frameRate, sourceInSec: slot.sourceInSec, sourceId: slot.sourceId, hash: source.hash, path: slot.path,
      kind: slot.finalStill ? "Final still" : slot.still ? "Drawing" : source.kind === "take" ? "Footage" : "Blockout",
    }];
  }));
}

export function animaticPictureChanges(record: Pick<AnimaticApproval, "snapshot">, range: AnimaticRange) {
  let old;
  try { old = pictureReview.parse(JSON.parse(record.snapshot)); }
  catch { return null; }
  if (old.sceneId !== range.sceneId || old.productionId !== range.productionId) return null;
  const prior = pictureWindows(old);
  const current = pictureWindows(range);
  if (!prior || !current || prior.size !== old.slots.length || current.size !== range.slots.length) return null;
  return [...new Set([...current.keys(), ...prior.keys()])].flatMap(key => {
    const before = prior.get(key), after = current.get(key);
    const reasons: string[] = [];
    if (!before || !after) reasons.push(after ? "Added" : "Removed");
    else {
      if (before.start !== after.start || before.end !== after.end || before.fps !== after.fps) reasons.push("Timing");
      if (before.sourceId !== after.sourceId || before.path !== after.path || before.hash !== after.hash || before.kind !== after.kind) reasons.push("Picture");
      if (Math.abs(before.sourceInSec - after.sourceInSec) > 1e-9) reasons.push("Trim");
    }
    return reasons.length ? [{ key, before, after, reasons }] : [];
  });
}

const soundReview = pictureReview.pick({ sceneId: true, productionId: true, sources: true }).extend({
  cues: z.record(z.string(), z.object({ label: z.string(), sourceId: z.string().optional() })),
  plan: z.object({
    frameRate: z.number().positive(), mix: MixSettingsSchema,
    audio: z.array(z.object({
      clipId: z.string().optional(), path: z.string(), role: z.string(), gainDb: z.number().finite(),
      startSec: z.number().nonnegative(), endSec: z.number().positive(), sourceInSec: z.number().nonnegative(),
      ducks: z.boolean().optional(), loopSec: z.number().positive().optional(),
      fadeIn: z.unknown().optional(), fadeOut: z.unknown().optional(), gate: z.unknown().optional(), rides: z.unknown().optional(),
    })),
  }),
});

// A different selection can reuse a filename. Pair the saved clips, then
// compare their filed sources. Never guess from a speaker or label.
function soundWindows(range: z.infer<typeof soundReview>) {
  const sources = new Map(range.sources.map(source => [source.id, source]));
  const fps = range.plan.frameRate;
  return new Map(range.plan.audio.flatMap(item => {
    const { clipId, path, startSec, endSec, sourceInSec, gainDb, role, ...processing } = item;
    const cue = clipId && range.cues[clipId];
    const source = cue && cue.sourceId && sources.get(cue.sourceId);
    if (!clipId || !cue || !source || source.path !== path || startSec >= endSec) return [];
    return [[clipId, {
      ...soundFrames(item, fps), fps, label: cue.label, sourceId: source.id, hash: source.hash, path, gainDb, role, sourceInSec,
      timing: comparisonKey({ fps, startSec, endSec }), processing,
    }] as const];
  }));
}

export function animaticSoundChanges(record: Pick<AnimaticApproval, "snapshot">, range: AnimaticRange) {
  let old;
  try { old = soundReview.parse(JSON.parse(record.snapshot)); }
  catch { return null; }
  if (old.sceneId !== range.sceneId || old.productionId !== range.productionId) return null;
  const prior = soundWindows(old), current = soundWindows(range);
  if (prior.size !== old.plan.audio.length || current.size !== range.plan.audio.length) return null;
  const cues = [...new Set([...current.keys(), ...prior.keys()])].flatMap(key => {
    const before = prior.get(key), after = current.get(key);
    const reasons: string[] = [];
    if (!before || !after) reasons.push(after ? "Added" : "Removed");
    else {
      if (before.timing !== after.timing) reasons.push("Timing");
      if (before.sourceId !== after.sourceId || before.hash !== after.hash || before.path !== after.path) reasons.push("Recording");
      if (Math.abs(before.sourceInSec - after.sourceInSec) > 1e-9) reasons.push("Trim");
      if (before.role !== after.role) reasons.push("Role");
      if (before.gainDb !== after.gainDb) reasons.push("Level");
      const controls = { fadeIn: "Fade in", fadeOut: "Fade out", gate: "Gate", rides: "Level rides", ducks: "Ducking", loopSec: "Loop" };
      for (const key of Object.keys(controls) as (keyof typeof controls)[]) {
        if (comparisonKey(before.processing[key] ?? null) !== comparisonKey(after.processing[key] ?? null)) reasons.push(controls[key]);
      }
    }
    return reasons.length ? [{ key, before, after, reasons }] : [];
  });
  const mix = MixSettingsSchema.keyof().options.flatMap(key => {
    const before = old.plan.mix[key], after = range.plan.mix[key];
    return before === after ? [] : [{ key, before, after }];
  });
  return { cues, mix };
}

export async function animaticDigest(snapshot: string): Promise<string> {
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot));
  return "sha256:" + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function retainedMediaPath(record: AnimaticApproval, path: string): string | null {
  const item = record.media.find(media => media.path === path);
  return item ? `productions/${record.productionId}/animatics/${item.file}` : null;
}
