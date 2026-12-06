import { z } from "zod";
import type { ManifestModel } from "./manifest.js";
import type { SheetKind } from "./world.js";

/**
 * The reference budget (SPEC-010 §2.9, R-15, D9): a shot citing more sheets than the model
 * accepts. Selection is deterministic and the drop is always named before commit — a silent
 * cap reads as full coverage, and the user blames the model for drift caused by a policy they
 * never saw.
 */

/** What a carried asset is (SPEC-019 R-41). Each kind is budgeted against its own limits. */
export const ReferenceKindSchema = z.enum(["image", "video", "audio"]);
export type ReferenceKind = z.infer<typeof ReferenceKindSchema>;

export interface BudgetCandidate {
  /** Defaults to "image": every existing candidate is one, and every caller wrote it that way. */
  kind_?: ReferenceKind;
  sheetId: string;
  /** A prop-state reference ranks between a location and the other mentions (design turn 105; issue 536). */
  kind: SheetKind | "prop";
  /** Characters: "lead" | "support" | … Anything unstated sorts after "lead". */
  billing?: string;
  /** Order of first appearance in the shot description; lower first. */
  appearanceOrder: number;
  /** Whether a reference image actually exists to carry (a designated compilation). */
  hasReference: boolean;
  /** A character with both sheet and main photo may spend a spare slot on identity depth. */
  hasSecondaryReference?: boolean;
  referenceRole?: "primary" | "secondary";
  /** How a notice names it when it is not a sheet: a prop reads `Polaroid · on-fridge`, not its id. */
  label?: string;
  /**
   * Which of a sheet's pictures this is, where one sheet sends several as primaries (issue 3367):
   * the file of one view of a place, beside another view of it for another shot in the same clip.
   * Absent for every sheet that sends one picture, which is every candidate made before it.
   */
  variant?: string;
}

export interface BudgetResult {
  /** Carried, in rank order. */
  carried: BudgetCandidate[];
  /** Dropped, in rank order — named before the user commits, never silent (R-15). */
  dropped: BudgetCandidate[];
  /** Human notice; empty when everything fits. */
  notice: string | null;
  /**
   * Which of the four dimensions actually bound this request (SPEC-019 R-40).
   *
   * Named because they behave differently and the user needs to know which one to act on:
   * assets truncate, subjects only warn, duration truncates, and bytes block. A notice that says
   * "something was dropped" without saying what ran out is not actionable.
   */
  boundBy: "assets" | "subjects" | "duration" | "bytes" | null;
  /**
   * Distinct subjects carried. Not the same number as assets — a character with a model sheet
   * and a main photo spends two assets and is one subject (R-42).
   */
  subjects: number;
  /** Subject count past the model's stated reliable range: a warning, never a truncation. */
  subjectsOverRange: { carried: number; reliableTo: number } | null;
}

const KIND_RANK: Record<SheetKind | "prop", number> = { character: 0, location: 1, prop: 2, faction: 3 };

function rank(a: BudgetCandidate, b: BudgetCandidate): number {
  // 1 — characters before locations and factions: a face drifting is noticed most (§2.9).
  const kind = KIND_RANK[a.kind] - KIND_RANK[b.kind];
  if (kind !== 0) return kind;
  // 2 — billing: leads before supporting.
  const aLead = a.billing === "lead" ? 0 : 1;
  const bLead = b.billing === "lead" ? 0 : 1;
  if (aLead !== bLead) return aLead - bLead;
  // 3 — order of first appearance.
  return a.appearanceOrder - b.appearanceOrder;
}

function referenceLabel(candidate: BudgetCandidate): string {
  return candidate.referenceRole === "secondary"
    ? `${candidate.sheetId} (second reference)`
    : (candidate.label ?? candidate.sheetId);
}

/**
 * Deterministic selection under the model's accepted count (R-15). Candidates without a
 * reference to carry never consume budget; existing sheet prose still remains in the prompt.
 *
 * `held` is a picture that rides whatever the sheets ask for (issue 3450): the last frame of the
 * shot before, which a clip made from references opens on. It takes its slot before anything is
 * ranked, so it is never the one dropped, and the notice names it first among what is carried.
 * The caller holds it only on a model that takes a picture at all.
 */
export function referenceBudget(candidates: BudgetCandidate[], model: ManifestModel, held?: { label: string }): BudgetResult {
  const limit = model.accepts.referenceImages;
  const accepted = held !== undefined && limit > 0 ? limit - 1 : limit;
  const primaries = candidates
    .filter((c) => c.hasReference)
    .map((candidate) => ({ ...candidate, referenceRole: "primary" as const }))
    .sort(rank);
  const secondaries = primaries
    .filter((candidate) => candidate.hasSecondaryReference === true)
    .map((candidate) => ({ ...candidate, referenceRole: "secondary" as const }));
  const carriable = [...primaries, ...secondaries];
  if (limit === 0) {
    return {
      carried: [],
      dropped: carriable,
      boundBy: carriable.length > 0 ? "assets" : null,
      subjects: 0,
      subjectsOverRange: null,
      notice:
        carriable.length > 0
          ? `${model.displayName} accepts no reference images — those images are omitted; only existing sheet descriptions remain for ${carriable
              .map(referenceLabel)
              .join(", ")}`
          : null,
    };
  }
  // Breadth before depth: every cited sheet gets its primary before any character gets a second.
  const carriedPrimaries = primaries.slice(0, accepted);
  const remaining = Math.max(0, accepted - carriedPrimaries.length);
  const eligibleSecondaries = secondaries.filter((secondary) =>
    carriedPrimaries.some((primary) => primary.sheetId === secondary.sheetId),
  );
  const carried = [...carriedPrimaries, ...eligibleSecondaries.slice(0, remaining)];
  // Keyed by picture, not only by sheet: two views of one place are two candidates (issue 3367).
  const key = (candidate: BudgetCandidate) => `${candidate.sheetId}:${candidate.referenceRole}:${candidate.variant ?? ""}`;
  const carriedKeys = new Set(carried.map(key));
  const dropped = carriable.filter((candidate) => !carriedKeys.has(key(candidate)));
  const subjects = new Set(carried.map((candidate) => candidate.sheetId)).size;
  // Subjects warn; they never truncate (R-42, D35). The range describes degradation, not a
  // limit, and dropping a character the user wrote into the shot produces a stable take of the
  // wrong scene — with the warning that would have explained it replaced by the action.
  const reliableTo = model.limits.reliableSubjects;
  const subjectsOverRange =
    reliableTo !== undefined && subjects > reliableTo ? { carried: subjects, reliableTo } : null;
  const truncationNotice =
    dropped.length > 0
      ? `${model.displayName} accepts ${limit} reference${limit === 1 ? "" : "s"}: carrying ${[
          ...(held !== undefined ? [held.label] : []),
          ...carried.map(referenceLabel),
        ].join(", ")} — dropping ${dropped.map(referenceLabel).join(", ")}`
      : null;
  const rangeNotice = subjectsOverRange
    ? `${subjects} subjects is past the ${reliableTo} ${model.displayName} holds apart reliably — all ${subjects} are carried and the take may be less stable`
    : null;
  return {
    carried,
    dropped,
    subjects,
    subjectsOverRange,
    boundBy: dropped.length > 0 ? "assets" : subjectsOverRange ? "subjects" : null,
    notice: [truncationNotice, rangeNotice].filter((n): n is string => n !== null).join(" · ") || null,
  };
}

// ---------------------------------------------------------------------------
// Payload bytes (SPEC-019 R-43, D37) — a hard limit, not a degradation range
// ---------------------------------------------------------------------------

/**
 * base64 costs about a third again on top of the file, and the transport inlines references that
 * way against a fixed ceiling. Four small images could not plausibly breach it; thirty large ones
 * routinely will.
 */
export function encodedBytes(rawBytes: number): number {
  return Math.ceil(rawBytes / 3) * 4;
}

export interface PayloadVerdict {
  encodedBytes: number;
  ceilingBytes: number;
  /** True when the request is over the ceiling — which the client already refuses. */
  over: boolean;
  notice: string | null;
}

/**
 * Whether this payload can be sent at all (R-43).
 *
 * Unlike every other dimension here, this one does not degrade: a request over the ceiling is one
 * the transport is already known to reject. Naming a certain failure and then letting the user
 * commit is the enforce/warn distinction applied backwards, so planning either reduces by rank or
 * blocks — and this function is what tells it which case it is in.
 */
export function payloadVerdict(rawBytes: number, ceilingBytes: number): PayloadVerdict {
  const encoded = encodedBytes(rawBytes);
  const over = encoded > ceilingBytes;
  return {
    encodedBytes: encoded,
    ceilingBytes,
    over,
    notice: over
      ? `references total ${Math.round(encoded / 1024 / 1024)}MB encoded, over the ${Math.round(
          ceilingBytes / 1024 / 1024,
        )}MB the provider accepts — drop some, or use smaller reference images`
      : null,
  };
}

// ---------------------------------------------------------------------------
// Multimedia admission (issue 305 §5.2) — the bench's references, one at a time
// ---------------------------------------------------------------------------

/**
 * One reference the bench wants to carry. Images are budgeted by count against
 * `accepts.referenceImages`; sound and motion are budgeted by aggregate seconds against
 * `limits.maxReferenceAudioSec` / `maxReferenceVideoSec`, because that is the unit the
 * manifest can actually prove (#306, #309).
 */
export interface MultimediaReference {
  kind: ReferenceKind;
  /**
   * Measured seconds, for audio and video. `null` means measurement was attempted and failed;
   * `undefined` means nobody has measured yet. Both refuse — a duration nobody knows must never
   * be assumed to be zero, because zero is what makes it fit.
   */
  durationSec?: number | null;
}

export interface MultimediaCapacity {
  imageCeiling: number;
  imagesUsed: number;
  /** 0 means the model states no verified support for the kind, which refuses, not "unlimited". */
  audioCeilingSec: number;
  audioUsedSec: number;
  videoCeilingSec: number;
  videoUsedSec: number;
}

export function multimediaCapacity(carried: readonly MultimediaReference[], model: Pick<ManifestModel, "accepts" | "limits" | "unverified"> & Partial<Pick<ManifestModel, "provider">>): MultimediaCapacity {
  let images = 0;
  let audio = 0;
  let video = 0;
  for (const item of carried) {
    if (item.kind === "image") images += 1;
    else if (item.kind === "audio") audio += typeof item.durationSec === "number" ? item.durationSec : 0;
    else video += typeof item.durationSec === "number" ? item.durationSec : 0;
  }
  return {
    imageCeiling: model.unverified === true ? 0 : model.accepts.referenceImages,
    imagesUsed: images,
    audioCeilingSec: model.unverified === true || (model.provider === "fal" && !model.limits.referenceAudioField)
      ? 0 : (model.limits.maxReferenceAudioSec ?? (model.limits.durationFromAudio ? Infinity : 0)),
    audioUsedSec: audio,
    // Seconds the route publishes count only where the row names the field the clip goes in
    // (issue 852): an allowance with nowhere to put the bytes would admit a clip at the tile
    // and never send it, which is the failure this budget exists to prevent.
    videoCeilingSec:
      model.unverified === true || !((model.accepts.referenceVideos ?? 0) > 0 || model.limits.referenceVideoField !== undefined)
        ? 0
        : (model.limits.maxReferenceVideoSec ?? 0),
    videoUsedSec: video,
  };
}

/**
 * Whether a clip can ride on this row as a reference (issue 852): the provider's transport maps
 * motion, the row says which field takes it, and the route publishes seconds for it. One
 * question, asked by the planner's carry, the bench's tile and the gate before enqueue alike.
 */
export function carriesVideoReferences(model: ManifestModel, mapped: readonly ReferenceKind[]): boolean {
  return (
    mapped.includes("video") &&
    model.unverified !== true &&
    ((model.accepts.referenceVideos ?? 0) > 0 || model.limits.referenceVideoField !== undefined) &&
    (model.limits.maxReferenceVideoSec ?? 0) > 0
  );
}

export type MultimediaRefusal =
  | { ok: true }
  | {
      ok: false;
      /** Which dimension refused, so the surface knows whether replacing helps. */
      binding: "images" | "audio-seconds" | "video-seconds" | "unsupported-kind" | "unknown-duration";
      /** The verbatim tile copy where the spec fixes it; a sentence to build from otherwise. */
      reason: string;
    };

/**
 * May this ONE reference join what is already carried? The bench asks at the tile, and the
 * coordinator asks the same function again for the whole set immediately before enqueue —
 * renderer state is not an authority. Nothing here truncates: over a ceiling the answer is a
 * refusal that names the dimension, and for images the surface offers replacement instead.
 */
export function admitReference(
  item: MultimediaReference,
  carried: readonly MultimediaReference[],
  model: ManifestModel,
): MultimediaRefusal {
  const capacity = multimediaCapacity(carried, model);
  if (model.limits.maxCombinedReferences !== undefined && carried.length >= model.limits.maxCombinedReferences) {
    return { ok: false, binding: "unsupported-kind", reason: `at most ${model.limits.maxCombinedReferences} combined references` };
  }
  const countLimit = item.kind === "video" ? model.accepts.referenceVideos : item.kind === "audio" ? model.accepts.referenceAudio : undefined;
  if (countLimit !== undefined && carried.filter(ref => ref.kind === item.kind).length >= countLimit) {
    return { ok: false, binding: "unsupported-kind", reason: `at most ${countLimit} ${item.kind} references` };
  }
  if (item.kind === "image") {
    if (capacity.imageCeiling === 0) {
      return { ok: false, binding: "unsupported-kind", reason: `${model.displayName} accepts no reference images` };
    }
    if (capacity.imagesUsed >= capacity.imageCeiling) {
      return {
        ok: false,
        binding: "images",
        reason: `${capacity.imageCeiling} of ${capacity.imageCeiling} images.`,
      };
    }
    return { ok: true };
  }
  const ceiling = item.kind === "audio" ? capacity.audioCeilingSec : capacity.videoCeilingSec;
  if (ceiling <= 0) {
    return {
      ok: false,
      binding: "unsupported-kind",
      reason: item.kind === "audio" ? "this model takes no audio" : "this model takes no video",
    };
  }
  if (typeof item.durationSec !== "number" || !Number.isFinite(item.durationSec) || item.durationSec <= 0) {
    return { ok: false, binding: "unknown-duration", reason: "duration could not be read" };
  }
  const minimum = item.kind === "video" ? model.limits.minReferenceVideoFileSec : model.limits.minReferenceAudioFileSec;
  const maximum = item.kind === "video" ? model.limits.maxReferenceVideoFileSec : model.limits.maxReferenceAudioFileSec;
  if ((minimum !== undefined && item.durationSec < minimum) || (maximum !== undefined && item.durationSec > maximum)) {
    return { ok: false, binding: item.kind === "video" ? "video-seconds" : "audio-seconds", reason: `${item.kind} reference must be ${minimum ?? 0}–${maximum ?? "unlimited"} seconds` };
  }
  const used = item.kind === "audio" ? capacity.audioUsedSec : capacity.videoUsedSec;
  if (used + item.durationSec > ceiling) {
    return {
      ok: false,
      binding: item.kind === "audio" ? "audio-seconds" : "video-seconds",
      reason: `${formatSeconds(item.durationSec)} — over the ${formatSeconds(ceiling - used)} left`,
    };
  }
  return { ok: true };
}

/**
 * The whole set at once, for the gate before enqueue. Order matters the way attaching did:
 * each item is admitted against everything before it, so the first offender is named rather
 * than the set being judged in some other order than the one the user built it in.
 */
export function validateReferences(
  items: readonly MultimediaReference[],
  model: ManifestModel,
): { ok: true } | { ok: false; index: number; refusal: Exclude<MultimediaRefusal, { ok: true }> } {
  for (let index = 0; index < items.length; index++) {
    const refusal = admitReference(items[index]!, items.slice(0, index), model);
    if (!refusal.ok) return { ok: false, index, refusal };
  }
  return { ok: true };
}

/** "0:12", "1:00" — the clock words the capacity chip speaks (design 69). */
export function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
