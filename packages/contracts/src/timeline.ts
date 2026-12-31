import type { ArtifactSidecar } from "./artifact.js";
import { activeShotFrame } from "./shot-frame.js";
import { sha256Hex } from "./sha256.js";
import { EffectClipSchema, EFFECT_CLIP_LIMIT, type EffectClip } from "./editor-effects.js";
import { effectTimelineCapabilityProblem } from "./editor-effect-catalogue.js";
import { EffectCommandSchema, isEffectCommand, patchEffect, moveEffect, trimEffect, duplicateEffect, type EffectCommand } from "./editor-effect-commands.js";
import { PictureAppearanceSchema, PictureAppearanceCommandSchema, isPictureAppearanceCommand, applyPictureAppearanceCommand, duplicatePictureAppearance, pictureAppearanceStructureProblem, pictureAppearanceProtectionProblem, type PictureAppearanceCommand } from "./editor-picture-appearance.js";
import { PictureMotionSchema, PictureFadeSchema, PictureMotionCommandSchema, isPictureMotionCommand, applyPictureMotionCommand, splitPictureFade, pictureMotionStructureProblem, type PictureMotionCommand } from "./editor-picture-motion.js";
import { SoundFadeSchema, SoundFadeCommandSchema, isSoundFadeCommand, applySoundFadeCommand, splitSoundFade } from "./editor-sound-fade.js";
import { SoundGateSchema, SoundGateCommandSchema, MatchLoudnessCommandSchema, isSoundGateCommand, isMatchLoudnessCommand, applySoundGateCommand, matchLoudnessSteps,
  soundGateProblem } from "./editor-sound-gate.js";
import { SoundRidesSchema, SoundRideCommandSchema, isSoundRideCommand, applySoundRideCommand, describeSoundRideCommand, soundRideStructureProblem } from "./editor-sound-ride.js";
import { SoundTameSchema, SoundTameCommandSchema, isSoundTameCommand, applySoundTameCommand, soundTameProblem } from "./editor-sound-tame.js";
import { LayRoomCommandSchema, isLayRoomCommand, layRoomSteps } from "./editor-room.js";
import { ClipLoopCommandSchema, isClipLoopCommand, applyClipLoopCommand, clipLoopProblem } from "./editor-clip-loop.js";
import { SoundAnchorSchema, SoundAnchorCommandSchema, isSoundAnchorCommand, anchorFilmFrame, anchorFootageFrame, anchorFootageChanged, soundAnchorProblem } from "./editor-sound-anchor.js";
import { ClipSpeedSchema, ClipSpeedCommandSchema, isClipSpeedCommand, clipRetimed, clipSourceInSec, clipSpeedProblem, clipSpeedStructureProblem,
  retimedClip, retimedSourceFrames, reversedClip, splitSourceIns, trimmedSourceIn } from "./editor-clip-speed.js";
import { TimelinePictureLookSchema, TimelinePictureLookCommandSchema, timelinePictureLookWritten, type TimelinePictureLook, type TimelinePictureLookCommand } from "./editor-picture-look.js";
import { PictureReframeSchema, PictureReframeCommandSchema, isPictureReframeCommand, applyPictureReframeCommand, describePictureReframeCommand, pictureReframeStructureProblem } from "./editor-picture-reframe.js";
import { TimelineLetterboxSchema, TimelineLetterboxCommandSchema, describeLetterboxCommand, timelineLetterboxWritten, type TimelineLetterbox } from "./editor-letterbox.js";
import { TextSourceSchema, textSourceWritten } from "./editor-text.js";
import { TextSetCommandSchema, isTextSetCommand, applyTextSetCommand, textClipProblem, type TextSetCommand } from "./editor-text-set.js";
import { EffectProtectionRuleSchema, captureEffectProtectionRule, refreshEffectProtectionRules, checkEffectProtection, duplicateEffectProtectionRules, type EffectProtectionRule } from "./editor-effect-protection.js";
import { resolveProductionArtifact } from "./artifact-access.js";
import { FullSha256Schema } from "./audio.js";
import { PerformanceIdSchema } from "./performance.js";
import { DialogueTimingIntentSchema } from "./cut.js";
import { resolvedAuthoredDuration } from "./scene.js";
import { z } from "zod";
import { CrossfadeSchema, TransitionCommandSchema, isTransitionCommand, applyTransitionCommand, transitionStill, carryTextSourceKeys,
  transitionKey, transitionInactiveReason, transitionProtectionProblem, type Crossfade, type TransitionCommand } from "./editor-transitions.js";
import type { ProductionBundle } from "./client-state.js";
import { deriveCut, type CutEntry, type DerivedCut } from "./cut.js";
import { ArtifactIdSchema, SceneIdSchema, ShotIdSchema, SlugSchema, TakeIdSchema } from "./ids.js";
import { orderedShots } from "./scene-flow.js";
import { ShotSelectionSchema, sortScenes, type Shot } from "./scene.js";
import { orderedAnchors, type ProductionSpine } from "./spine.js";
import { FrameRateSchema, productionFrameRate, type FrameRate } from "./world.js";
import {
  DEFAULT_SUBTITLE_STYLE,
  LanguageTagSchema,
  SubtitleCueIdSchema,
  SubtitleCueSchema,
  SubtitleProvenanceSchema,
  SubtitleStyleSchema,
  cueOverlaps,
  orderedCues,
  type SubtitleCue,
  type SubtitleCueId,
} from "./subtitles.js";
import { canonicalJson } from "./canonical-json.js";

/** The saved track vocabulary includes legacy audio kinds so existing mixes retain their roles. */
export const TimelineTrackKindSchema = z.enum(["picture", "audio", "dialogue", "ambience", "music", "subtitle", "effect"]);
export type TimelineTrackKind = z.infer<typeof TimelineTrackKindSchema>;
export const AudioRoleSchema = z.enum(["unspecified", "dialogue", "ambience", "music"]);
export type AudioRole = z.infer<typeof AudioRoleSchema>;

export type TimelineTrackId = `tr_${string}`;
export type TimelineClipId = `cl_${string}`;
export const TimelineSourceFingerprintSchema = z.string().regex(/^(story|spine)-picture-v1:[0-9a-f]{16}$/);

export const TimelineTrackIdSchema = z
  .string()
  .regex(/^tr_[A-Za-z0-9][A-Za-z0-9_-]*$/, "expected a tr_<stable-id> id") as z.ZodType<TimelineTrackId>;
export const TimelineClipIdSchema = z
  .string()
  .regex(/^cl_[A-Za-z0-9][A-Za-z0-9_-]*$/, "expected a cl_<stable-id> id") as z.ZodType<TimelineClipId>;

const WholeFrameSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const DurationFramesSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

/**
 * Enough clips to cut a feature and few enough that a history entry naming every one of them is
 * still a record a person can open. The same bound sizes an entry: a reorder can touch every
 * clip on its track, so the entry's own limit is the track's, not a smaller number of its own.
 */
export const MAX_TRACK_CLIPS = 4000;

/**
 * What a clip plays. A shot resolves through its current accepted take at read time (SPEC-037
 * R-12, D4), so a take switch never rewrites the timeline; a take or an artifact is named
 * directly because nothing else decides what they are.
 */
export const TimelineClipSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("performance"), performanceId: PerformanceIdSchema, shotId: ShotIdSchema,
    label: z.string().min(1), sourceHash: FullSha256Schema,
    /** SPEC-069 R-34. A checked pass can supply the same line. Keep the master and its timing. */
    takeSound: z.object({ takeId: TakeIdSchema, sourceHash: FullSha256Schema, offsetSec: z.number().finite().nonnegative(),
      /** R-32. The exact word edges and neighbouring pauses confirmed by the director. */
      pauseDigest: FullSha256Schema.optional(),
      /** R-32. Confirmed source words for the automatic speech-first dip. */
      dip: z.object({ startFrame: WholeFrameSchema, endFrame: WholeFrameSchema.positive() }).strict()
        .refine(span => span.startFrame < span.endFrame).optional(),
      slip: z.object({ clipId: TimelineClipIdSchema, frames: WholeFrameSchema.positive(),
        duration: WholeFrameSchema.positive() }).strict().optional(),
    }).strict().optional(),
    // SPEC-069 R-12. A negative offset starts the reading over the previous shot.
    leadInSec: z.number().finite(), timing: DialogueTimingIntentSchema }).strict(),
  z
    .object({
      kind: z.literal("shot"),
      shotId: ShotIdSchema,
      /** SPEC-069 R-69. Only the chosen Stage movie can override this shot’s drawing in rehearsal. */
      animaticBlockoutId: ArtifactIdSchema.optional(),
      /** SPEC-069 R-36. Only this selected drawing may hold for the shot in delivery. */
      finalStillId: ArtifactIdSchema.optional(),
      /** Kept only so a later story deletion remains a labelled gap instead of blocking the edited cut. */
      sceneNumber: z.number().int().min(1),
      shotNumber: z.number().int().min(1),
      label: z.string().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal("take"),
      takeId: TakeIdSchema,
      label: z.string().min(1),
      /** A frozen selection's exact trim, before independent frame edits (SPEC-043 R-7). */
      offsetSec: z.number().finite().nonnegative().optional(),
      /** Dialogue keeps the speaking sheet and the version its voice was assigned at (SPEC-013 R-18, SPEC-038 R-20). */
      sheetId: SlugSchema.optional(),
      voiceAssignedAtVersion: z.number().int().min(1).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("artifact"), artifactId: ArtifactIdSchema, label: z.string().min(1) }).strict(),
  // Words drawn by the program: no file behind them, so no hash, take or artifact to name (SPEC-065 R-1).
  TextSourceSchema,
]);
export type TimelineClipSource = z.infer<typeof TimelineClipSourceSchema>;

const TimelineClipObjectSchema = z
  .object({
    id: TimelineClipIdSchema,
    startFrame: WholeFrameSchema,
    durationFrames: DurationFramesSchema,
    /**
     * Where the clip starts inside its source, in frames. A head trim advances it and a split's
     * right-hand clip inherits the left's plus the split offset, so the combined source range of
     * a split is exactly the range before it (R-21). Defaulted so a record written before trims
     * existed still parses; nothing here is invented on read.
     */
    sourceInFrames: WholeFrameSchema.default(0),
    source: TimelineClipSourceSchema,
    performanceSourceClipId: TimelineClipIdSchema.optional(),
    /** Audio clips: gain in dB, 0 when absent (SPEC-038 R-13). */
    gainDb: z.number().min(-60).max(12).optional(),
    role: AudioRoleSchema.optional(),
    /**
     * A placed video's own sound while it sits on a Picture track: kept or muted (SPEC-038 R-12).
     * `only` never lands here; a split's sound half is a typed audio clip linked back to it.
     */
    audio: z.enum(["keep", "mute"]).optional(),
    /** The other half of a split: the sound this picture lost, or the picture this sound left. */
    linkedClipId: TimelineClipIdSchema.optional(),
    visual: PictureAppearanceSchema.optional(),
    visualOriginId: TimelineClipIdSchema.optional(),
    /** A still's slow move across its time on screen, and its fades at an open edge. */
    motion: PictureMotionSchema.optional(),
    fade: PictureFadeSchema.optional(),
    /** Audio clips: a fade in and out of the clip's sound at its own edges (SPEC-038 R-37). */
    soundFade: SoundFadeSchema.optional(),
    /** Audio clips: where the clip's sound stands over its own floor, kept; the rest plays 15 dB down (SPEC-038 R-57). */
    soundGate: SoundGateSchema.optional(),
    /** Audio clips: where the sound's own loud events are pulled down to its median and 4 dB, measured (SPEC-038 R-85). */
    soundTame: SoundTameSchema.optional(),
    /** Audio clips: a sound file that plays from its in-point to its end, then from the top, for as long as it is drawn (SPEC-038 R-102). */
    loop: z.literal(true).optional(),
    /** Audio clips: the picture clip, and the frame of its footage, the sound is held to; it goes where that frame goes (SPEC-043 R-23). */
    anchor: SoundAnchorSchema.optional(),
    /**
     * A video's speed and direction on a Picture track (SPEC-037 R-35). Absent is its own speed,
     * forwards. At another speed `sourceInFrames` and `durationFrames` count frames of the
     * re-timed source, so every boundary stays a whole frame of the production clock.
     */
    speed: ClipSpeedSchema.optional(),
    reverse: z.literal(true).optional(),
    /**
     * A picture clip's fixed enlargement from an anchor, and its turn left to right (SPEC-038 R-67).
     * Absent is the picture whole and as it was shot.
     */
    reframe: PictureReframeSchema.optional(),
    mirror: z.literal(true).optional(),
  })
  .strict();
/**
 * A clip as a record or a history entry holds it: a text clip's words and label already as a
 * write stores them, and none of the fields text rules out (SPEC-065 R-2, R-4, R-6). The rule
 * spans fields, so it sits on the clip rather than in the source union, which takes plain objects.
 */
export const TimelineClipSchema = TimelineClipObjectSchema.superRefine((clip, ctx) => {
  const problem = textClipProblem(clip);
  if (problem !== null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["source"], message: problem });
});
export type TimelineClip = z.infer<typeof TimelineClipObjectSchema>;

export const TimelineTrackSchema = z
  .object({
    id: TimelineTrackIdSchema,
    kind: TimelineTrackKindSchema,
    name: z.string().min(1),
    order: WholeFrameSchema,
    muted: z.boolean(),
    /** Audio tracks only (SPEC-038 R-6, R-13). Never written for Picture or Subtitle tracks. */
    solo: z.boolean().optional(),
    /** SPEC-069 R-20, R-36. A delivery warning, independent of the mix. */
    temporary: z.literal(true).optional(),
    defaultRole: AudioRoleSchema.optional(),
    /**
     * Audio tracks only (SPEC-038 R-52, R-53): what the track adds to each of its clips' gain, and
     * whether speech lowers it. Absent is 0 dB, and lowered as its clips' roles say. A room laid
     * from forty pieces is brought down with one number, and the music a place plays holds its
     * level under a line while score on another track still drops.
     */
    levelDb: z.number().min(-60).max(12).optional(),
    ducks: z.literal(false).optional(),
    /**
     * Audio tracks only (SPEC-038 R-80): stretches of the timeline where the track rises or dips by
     * a set number of decibels, each with its own ramp in and out. Absent is none: a track with no
     * ride writes as it did.
     */
    rides: SoundRidesSchema.optional(),
    /**
     * Where the track's used range ends when that is past its last clip. Deleting the final clip
     * leaves a hole (R-21), and a hole with nothing after it has no clip to mark its far side, so
     * the track remembers it here. Absent means the last clip's end.
     */
    endFrame: WholeFrameSchema.optional(),
    clips: z.array(TimelineClipSchema).max(MAX_TRACK_CLIPS),
    /** Procedural clips stay separate from media source windows (SPEC-053 R-17). */
    effects: z.array(EffectClipSchema).max(EFFECT_CLIP_LIMIT).optional(),
    /** Subtitle tracks only (SPEC-038 R-21): the language, the shared style and the cues. */
    language: LanguageTagSchema.optional(),
    style: SubtitleStyleSchema.optional(),
    cues: z.array(SubtitleCueSchema).max(MAX_TRACK_CLIPS).optional(),
  })
  .strict();
export type TimelineTrack = z.infer<typeof TimelineTrackSchema>;

/** How far a track reaches: its remembered end, or its last clip's. */
export function trackEndFrame(track: Pick<TimelineTrack, "clips" | "endFrame">): number {
  return Math.max(track.endFrame ?? 0, ...track.clips.map((clip) => clip.startFrame + clip.durationFrames), 0);
}

/** The properties a track command may change; clips move by their own commands. */
export const TimelineTrackPropsSchema = z
  .object({
    name: z.string().min(1),
    order: WholeFrameSchema,
    muted: z.boolean(),
    solo: z.boolean().optional(),
    temporary: z.literal(true).optional(),
    defaultRole: AudioRoleSchema.optional(),
    levelDb: z.number().min(-60).max(12).optional(),
    ducks: z.literal(false).optional(),
    // A track's rides are its properties, so a ride set and undone is the track's before and after (SPEC-038 R-83).
    rides: SoundRidesSchema.optional(),
    endFrame: WholeFrameSchema.optional(),
    language: LanguageTagSchema.optional(),
    style: SubtitleStyleSchema.optional(),
  })
  .strict();
export type TimelineTrackProps = z.infer<typeof TimelineTrackPropsSchema>;

export function trackProps(track: TimelineTrack): TimelineTrackProps {
  return {
    name: track.name,
    order: track.order,
    muted: track.muted,
    ...(track.solo !== undefined ? { solo: track.solo } : {}),
    ...(track.temporary ? { temporary: true as const } : {}),
    ...(track.defaultRole !== undefined ? { defaultRole: track.defaultRole } : {}),
    ...(track.levelDb !== undefined ? { levelDb: track.levelDb } : {}),
    ...(track.ducks !== undefined ? { ducks: track.ducks } : {}),
    ...(track.rides !== undefined ? { rides: track.rides } : {}),
    ...(track.endFrame !== undefined ? { endFrame: track.endFrame } : {}),
    ...(track.language !== undefined ? { language: track.language } : {}),
    ...(track.style !== undefined ? { style: track.style } : {}),
  };
}

/**
 * One production-level mix policy (SPEC-038 §2.2, R-14, R-15, R-17). A clip stores only what
 * differs per clip; five clips do not carry five copies of the same rule.
 */
/**
 * The loudness a master is brought to, in LUFS integrated (SPEC-038 R-107): the Audio Studio's
 * range for a chapter's master, in tenths, so the figure a person types is the figure held.
 */
export const MASTER_LOUDNESS = Object.freeze({ minLufs: -30, maxLufs: -10 });
export const MasterLoudnessSchema = z.number().finite().min(MASTER_LOUDNESS.minLufs).max(MASTER_LOUDNESS.maxLufs)
  .refine(value => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6, "a loudness is given in tenths");

export const MixSettingsSchema = z
  .object({
    speechFirst: z.boolean(),
    /** How far Music and Ambience drop under speech, in dB: 0 through -24. */
    duckingDb: z.number().min(-24).max(0),
    lookAheadMs: z.number().int().min(0).max(2000),
    releaseMs: z.number().int().min(0).max(5000),
    limiterCeilingDb: z.number().min(-12).max(0),
    /** The master's loudness: the export measures its mix and brings it here with one gain. Absent exports the mix as it is (R-107). */
    targetLufs: MasterLoudnessSchema.optional(),
  })
  .strict();
export type MixSettings = z.infer<typeof MixSettingsSchema>;

export const DEFAULT_MIX: MixSettings = { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 };

export const AUDIO_TRACK_KINDS: ReadonlySet<TimelineTrackKind> = new Set(["audio", "dialogue", "ambience", "music"]);

/** Legacy track names retain their mix; a new default only affects future placements. */
export function effectiveAudioRole(track: Pick<TimelineTrack, "kind">, clip: Pick<TimelineClip, "role" | "source">): AudioRole {
  if (clip.source.kind === "performance") return "dialogue";
  return clip.role ?? (track.kind === "dialogue" || track.kind === "music" || track.kind === "ambience" ? track.kind : "unspecified");
}

export function placementAudioRole(track: Pick<TimelineTrack, "kind" | "defaultRole">): AudioRole {
  return track.defaultRole ?? "unspecified";
}

export const TimelineMoveDirectionSchema = z.enum(["earlier", "later"]);
export type TimelineMoveDirection = z.infer<typeof TimelineMoveDirectionSchema>;

/** The first slice's history shape. Still parsed and replayed so a timeline it wrote keeps its Undo. */
export const TimelineMoveHistoryEntrySchema = z
  .object({
    kind: z.literal("move"),
    trackId: TimelineTrackIdSchema,
    clipId: TimelineClipIdSchema,
    swappedWithClipId: TimelineClipIdSchema,
    direction: TimelineMoveDirectionSchema,
  })
  .strict();
export type TimelineMoveHistoryEntry = z.infer<typeof TimelineMoveHistoryEntrySchema>;

/** One clip as it read before and after a command; null on one side is a creation or a deletion. */
export const TimelineClipChangeSchema = z
  .object({
    trackId: TimelineTrackIdSchema,
    before: TimelineClipSchema.nullable(),
    after: TimelineClipSchema.nullable(),
  })
  .strict()
  .refine((change) => change.before !== null || change.after !== null, "a clip change must name a clip on at least one side");
export type TimelineClipChange = z.infer<typeof TimelineClipChangeSchema>;

export const TimelineEffectChangeSchema = z.object({ trackId: TimelineTrackIdSchema,
  before: EffectClipSchema.nullable(), after: EffectClipSchema.nullable(),
}).strict().refine(change => change.before !== null || change.after !== null, "an effect change must name a clip");
export type TimelineEffectChange = z.infer<typeof TimelineEffectChangeSchema>;

/**
 * A shot selection as it read before and after a take switch (R-16, R-17). Only the mutable
 * selection is recorded: the review decision that accompanied the switch is append-only and is
 * never named here, so Undo cannot reach it.
 */
export const TimelineSelectionChangeSchema = z
  .object({
    shotId: ShotIdSchema,
    before: ShotSelectionSchema.nullable(),
    after: ShotSelectionSchema.nullable(),
  })
  .strict();
export type TimelineSelectionChange = z.infer<typeof TimelineSelectionChangeSchema>;

/** A track's properties, or its existence, before and after a command. */
export const TimelineTrackChangeSchema = z
  .object({
    trackId: TimelineTrackIdSchema,
    kind: TimelineTrackKindSchema,
    before: TimelineTrackPropsSchema.nullable(),
    after: TimelineTrackPropsSchema.nullable(),
  })
  .strict()
  .refine((change) => change.before !== null || change.after !== null, "a track change must name a track on at least one side");
export type TimelineTrackChange = z.infer<typeof TimelineTrackChangeSchema>;

/** One cue as it read before and after a command. */
export const TimelineCueChangeSchema = z
  .object({
    trackId: TimelineTrackIdSchema,
    before: SubtitleCueSchema.nullable(),
    after: SubtitleCueSchema.nullable(),
  })
  .strict()
  .refine((change) => change.before !== null || change.after !== null, "a cue change must name a cue on at least one side");
export type TimelineCueChange = z.infer<typeof TimelineCueChangeSchema>;

/**
 * One completed action, whatever it did (R-24, D5). Recording the exact before and after of every
 * clip it touched is what lets Undo apply the exact inverse (R-25) without a second implementation
 * of every command, and what lets an accepted Arke request of several commands be one entry.
 */
/**
 * What the Library holds (SPEC-039 R-8): the shots and artifacts a person or Arke added to cut
 * with. A curated set, not everything filed — the editor opens empty and fills as scenes are
 * assembled or items are added, the way the target works.
 */
export const TimelineLibraryItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("shot"), shotId: ShotIdSchema }).strict(),
  z.object({ kind: z.literal("artifact"), artifactId: ArtifactIdSchema }).strict(),
]);
export type TimelineLibraryItem = z.infer<typeof TimelineLibraryItemSchema>;
export const MAX_LIBRARY_ITEMS = 4000;

export const libraryItemKey = (item: TimelineLibraryItem): string => (item.kind === "shot" ? `shot:${item.shotId}` : `artifact:${item.artifactId}`);

export const TimelineChangeHistoryEntrySchema = z
  .object({
    kind: z.literal("change"),
    label: z.string().min(1).max(160),
    clips: z.array(TimelineClipChangeSchema).max(MAX_TRACK_CLIPS * 8),
    selections: z.array(TimelineSelectionChangeSchema).max(MAX_TRACK_CLIPS).default([]),
    tracks: z.array(TimelineTrackChangeSchema).max(200).default([]),
    cues: z.array(TimelineCueChangeSchema).max(MAX_TRACK_CLIPS * 8).default([]),
    effectClips: z.array(TimelineEffectChangeSchema).max(EFFECT_CLIP_LIMIT * 8).optional(),
    transitions: z.object({ before: z.array(CrossfadeSchema).max(4000), after: z.array(CrossfadeSchema).max(4000) }).strict().optional(),
    effectProtection: z.object({ before: z.array(EffectProtectionRuleSchema).max(EFFECT_CLIP_LIMIT), after: z.array(EffectProtectionRuleSchema).max(EFFECT_CLIP_LIMIT) }).strict().optional(),
    mix: z.object({ before: MixSettingsSchema, after: MixSettingsSchema }).strict().optional(),
    /** The picture look before and after, when the action changed it; null on a side that had none (SPEC-038 R-45..R-50). */
    pictureLook: z.object({ before: TimelinePictureLookSchema.nullable(), after: TimelinePictureLookSchema.nullable() }).strict().optional(),
    /** The letterbox before and after, when the action changed it; null on a side that had none (SPEC-038 R-72). */
    letterbox: z.object({ before: TimelineLetterboxSchema.nullable(), after: TimelineLetterboxSchema.nullable() }).strict().optional(),
    /** The Library before and after, when the action changed it. */
    library: z
      .object({ before: z.array(TimelineLibraryItemSchema).max(MAX_LIBRARY_ITEMS), after: z.array(TimelineLibraryItemSchema).max(MAX_LIBRARY_ITEMS) })
      .strict()
      .optional(),
    /** Present when the entry landed an Arke editor request (SPEC-039 R-30, R-36). */
    requestId: z.string().min(1).max(80).optional(),
    /** What the action did, in plain lines — Arke's assembly says what it placed, left and laid. */
    notes: z.array(z.string().min(1).max(200)).max(8).optional(),
  })
  .strict()
  .refine(
    (entry) =>
      entry.clips.length > 0 ||
      entry.selections.length > 0 ||
      entry.tracks.length > 0 ||
      entry.cues.length > 0 ||
      (entry.effectClips?.length ?? 0) > 0 ||
      entry.effectProtection !== undefined ||
      entry.transitions !== undefined ||
      entry.mix !== undefined ||
      entry.pictureLook !== undefined ||
      entry.letterbox !== undefined ||
      entry.library !== undefined,
    "a history entry must change something",
  );
export type TimelineChangeHistoryEntry = z.infer<typeof TimelineChangeHistoryEntrySchema>;

export const TimelineHistoryEntrySchema = z.union([TimelineMoveHistoryEntrySchema, TimelineChangeHistoryEntrySchema]);
export type TimelineHistoryEntry = z.infer<typeof TimelineHistoryEntrySchema>;

export const TIMELINE_HISTORY_LIMIT = 100;

export const TimelineHistorySchema = z
  .object({
    undo: z.array(TimelineHistoryEntrySchema).max(TIMELINE_HISTORY_LIMIT),
    redo: z.array(TimelineHistoryEntrySchema).max(TIMELINE_HISTORY_LIMIT),
  })
  .strict();
export type TimelineHistory = z.infer<typeof TimelineHistorySchema>;

export const ProductionTimelineSchema = z
  .object({
    schemaVersion: z.literal(1),
    revision: WholeFrameSchema,
    /** Frozen when the record is first materialised; changing it requires an explicit conform. */
    frameRate: FrameRateSchema,
    tracks: z.array(TimelineTrackSchema),
    history: TimelineHistorySchema,
    transitions: z.array(CrossfadeSchema).max(4000).optional(),
    effectProtection: z.array(EffectProtectionRuleSchema).max(EFFECT_CLIP_LIMIT).optional(),
    /** Defaulted so a record written before the mix existed reads with the documented policy. */
    mix: MixSettingsSchema.default(DEFAULT_MIX),
    /** A grade and grain over the whole picture (SPEC-038 R-45..R-50). Absent means none: no record holds an empty one. */
    pictureLook: TimelinePictureLookSchema.optional(),
    /** Black bars at the top and bottom of every frame (SPEC-038 R-72). Absent means none. */
    letterbox: TimelineLetterboxSchema.optional(),
    /** The Library (SPEC-039 R-8). Defaulted, so a record from before it existed opens empty. */
    library: z.array(TimelineLibraryItemSchema).max(MAX_LIBRARY_ITEMS).default([]),
    /**
     * Set once `cut.json`'s placements and audio tracks have been folded into typed tracks (R-30).
     * Until then the render plan still reads `cut.json`; after it there is one writable copy.
     */
    migratedCut: z.literal(true).optional(),
  })
  .strict()
  .superRefine((timeline, ctx) => {
    const visualProblem = pictureAppearanceStructureProblem(timeline.tracks);
    if (visualProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: visualProblem });
    const motionProblem = pictureMotionStructureProblem(timeline.tracks);
    if (motionProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: motionProblem });
    const speedProblem = clipSpeedStructureProblem(timeline.tracks);
    if (speedProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: speedProblem });
    const reframeProblem = pictureReframeStructureProblem(timeline.tracks);
    if (reframeProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: reframeProblem });
    const rideProblem = soundRideStructureProblem(timeline.tracks);
    if (rideProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: rideProblem });
    const trackIds = new Set<TimelineTrackId>();
    if (new Set((timeline.transitions ?? []).map(transitionKey)).size !== (timeline.transitions?.length ?? 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["transitions"], message: "Each clip pair has at most one transition" });
    const trackOrders = new Set<number>();
    const clipIds = new Set<TimelineClipId>();

    for (const [trackIndex, track] of timeline.tracks.entries()) {
      if (track.kind === "effect") {
        if (track.clips.length > 0 || track.effects === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex], message: "an effect track holds procedural effects, not media clips" });
      } else if (track.effects !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "effects"], message: "procedural effects belong on effect tracks" });
      for (const [effectIndex, effect] of (track.effects ?? []).entries()) {
        if (clipIds.has(effect.id as TimelineClipId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "effects", effectIndex, "id"], message: "clip ids must be unique" });
        clipIds.add(effect.id as TimelineClipId);
      }
      if (track.defaultRole !== undefined && !AUDIO_TRACK_KINDS.has(track.kind)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "defaultRole"], message: "Only audio tracks have a default role" });
      }
      if (trackIds.has(track.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "id"], message: "track ids must be unique" });
      }
      if (trackOrders.has(track.order)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "order"], message: "track order must be unique" });
      }
      trackIds.add(track.id);
      trackOrders.add(track.order);

      if (track.solo !== undefined && !AUDIO_TRACK_KINDS.has(track.kind)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "solo"], message: "only audio tracks solo" });
      }
      if (track.temporary && !AUDIO_TRACK_KINDS.has(track.kind)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "temporary"], message: "Only audio tracks can be temporary" });
      }
      if (track.kind === "subtitle") {
        if (track.language === undefined) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "language"], message: "a Subtitle track names its language" });
        }
        const cueIds = new Set<string>();
        for (const [cueIndex, cue] of (track.cues ?? []).entries()) {
          if (cueIds.has(cue.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "cues", cueIndex, "id"], message: "cue ids must be unique" });
          cueIds.add(cue.id);
        }
        for (const overlap of cueOverlaps(track.cues ?? [])) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "cues"], message: overlap });
        }
      } else if (track.language !== undefined || track.style !== undefined || track.cues !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex], message: "language, style and cues belong to Subtitle tracks" });
      }
      for (const [clipIndex, clip] of track.clips.entries()) {
        const problem = sourceProblem(track.kind, clip);
        if (problem !== null) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "clips", clipIndex, "source"], message: problem });
        }
      }

      const ordered = orderedTrackClips(track);
      for (const [clipIndex, clip] of track.clips.entries()) {
        if (clipIds.has(clip.id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "clips", clipIndex, "id"], message: "clip ids must be unique" });
        }
        clipIds.add(clip.id);
        if (!Number.isSafeInteger(clip.startFrame + clip.durationFrames)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["tracks", trackIndex, "clips", clipIndex, "durationFrames"],
            message: "clip end must be a non-negative safe integer",
          });
        }
      }
      for (const overlap of trackOverlaps(ordered)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks", trackIndex, "clips"], message: overlap });
      }
    }

    if (timeline.revision < timeline.history.undo.length + timeline.history.redo.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["revision"],
        message: "timeline revision cannot predate its retained history",
      });
    }

    const ruleIds = new Set<string>();
    const effects = timeline.tracks.flatMap(track => track.effects ?? []);
    for (const [index, rule] of (timeline.effectProtection ?? []).entries()) {
      if (ruleIds.has(rule.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["effectProtection", index], message: "protection rule IDs must be unique" });
      ruleIds.add(rule.id);
      if (!effects.some(effect => effect.lineageId === rule.lineageId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["effectProtection", index], message: "protection must name an existing effect lineage" });
    }
    for (const problem of effectStructureProblems(effects)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tracks"], message: problem });

    for (const stack of ["undo", "redo"] as const) {
      const problem = replayProblem(timeline, stack);
      if (problem !== null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["history", stack, problem.index], message: problem.message });
      }
    }
  });
export type ProductionTimeline = z.infer<typeof ProductionTimelineSchema>;

/** Scanner-facing state. Absence is not encoded as a nullable or empty timeline document. */
export const TimelineStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("absent") }).strict(),
  z.object({ status: z.literal("ready"), timeline: ProductionTimelineSchema, hash: z.string().optional() }).strict(),
  z.object({ status: z.literal("invalid"), message: z.string().min(1).max(500) }).strict(),
]);
export type TimelineState = z.infer<typeof TimelineStateSchema>;

// ---------------------------------------------------------------------------
// Commands (R-18..R-23): the only way a timeline changes
// ---------------------------------------------------------------------------

const TrimEdgeSchema = z.enum(["start", "end"]);
const SignedFramesSchema = z
  .number()
  .int()
  .min(-Number.MAX_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER)
  .refine((value) => value !== 0, "a trim must move the edge");
const RippleFramesSchema = z
  .number()
  .int()
  .min(-Number.MAX_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER)
  .refine((value) => value !== 0, "a ripple must move the film");

/**
 * The semantic vocabulary (R-19, D5). Every pointer gesture, menu item, keyboard shortcut and
 * Arke request reduces to one of these, which is what lets the coordinator fence, validate and
 * undo all of them the same way. New ids for a split or a duplicate travel *in* the command so
 * applying it is deterministic: a ghost derived on the client and the record the coordinator
 * writes name the same clip.
 */
export const TimelineCommandSchema = z.discriminatedUnion("kind", [
  ...TransitionCommandSchema.options,
  ...EffectCommandSchema.options,
  ...PictureAppearanceCommandSchema.options,
  ...PictureMotionCommandSchema.options,
  SoundFadeCommandSchema,
  SoundGateCommandSchema,
  MatchLoudnessCommandSchema,
  LayRoomCommandSchema,
  SoundRideCommandSchema,
  SoundTameCommandSchema,
  ClipLoopCommandSchema,
  SoundAnchorCommandSchema,
  ...ClipSpeedCommandSchema.options,
  ...PictureReframeCommandSchema.options,
  TextSetCommandSchema,
  z.object({ kind: z.literal("set-performance-source"), clipId: TimelineClipIdSchema, sourceClipId: TimelineClipIdSchema.nullable() }).strict(),
  z.object({ kind: z.literal("keep-dialogue-start"), clipId: TimelineClipIdSchema }).strict(),
  z.object({ kind: z.literal("choose-animatic-picture"), clipId: TimelineClipIdSchema, picture: z.enum(["drawing", "blockout", "still"]),
    drawingId: z.string().min(1).nullable(), blockoutId: ArtifactIdSchema.nullable(),
    setAside: z.object({ sceneId: SceneIdSchema, digest: FullSha256Schema }).strict().optional() }).strict(),
  z.object({ kind: z.literal("move-adjacent"), clipId: TimelineClipIdSchema, direction: TimelineMoveDirectionSchema }).strict(),
  z.object({ kind: z.literal("move-to-order"), clipId: TimelineClipIdSchema, index: WholeFrameSchema }).strict(),
  z.object({ kind: z.literal("move-to-frame"), clipId: TimelineClipIdSchema, startFrame: WholeFrameSchema }).strict(),
  z.object({ kind: z.literal("trim"), clipId: TimelineClipIdSchema, edge: TrimEdgeSchema, deltaFrames: SignedFramesSchema }).strict(),
  z.object({ kind: z.literal("split"), clipId: TimelineClipIdSchema, atFrame: WholeFrameSchema, newClipId: TimelineClipIdSchema }).strict(),
  z.object({ kind: z.literal("duplicate"), clipId: TimelineClipIdSchema, newClipId: TimelineClipIdSchema }).strict(),
  z.object({ kind: z.literal("delete"), clipId: TimelineClipIdSchema }).strict(),
  z.object({ kind: z.literal("ripple-delete"), clipId: TimelineClipIdSchema }).strict(),
  /**
   * The film from a frame on moves (design turn 293d): everything on every track that starts at
   * or after `atFrame` moves by `deltaFrames`. Later opens room there; earlier takes the frames
   * just before `atFrame` out of the film, and what lay in them goes with them. A scene's trim in
   * the Cut sends one beside its trim, so the scenes after it keep their sound and words.
   */
  z.object({ kind: z.literal("ripple"), atFrame: WholeFrameSchema, deltaFrames: RippleFramesSchema }).strict(),
  /** Applied by the coordinator through the append-only review path (R-16); never pure. */
  z.object({ kind: z.literal("switch-take"), shotId: ShotIdSchema, takeId: TakeIdSchema }).strict(),
  /** Place a clip on a track (SPEC-039 R-10). The clip arrives whole so a ghost and the record agree. */
  // The plain clip: a text clip's words arrive as typed and the reducer stores them as a write
  // does, naming anything text rules out (SPEC-065 R-2, R-4) rather than failing the parse.
  z.object({ kind: z.literal("place"), trackId: TimelineTrackIdSchema, clip: TimelineClipObjectSchema }).strict(),
  z.object({ kind: z.literal("set-clip-gain"), clipId: TimelineClipIdSchema, gainDb: z.number().min(-60).max(12) }).strict(),
  z.object({ kind: z.literal("detach-audio"), clipId: TimelineClipIdSchema, newClipId: TimelineClipIdSchema, newTrack: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("set-clip-audio"), clipId: TimelineClipIdSchema, audio: z.enum(["keep", "mute"]) }).strict(),
  z.object({ kind: z.literal("set-clip-role"), clipId: TimelineClipIdSchema, role: AudioRoleSchema }).strict(),
  z
    .object({
      kind: z.literal("set-track"),
      trackId: TimelineTrackIdSchema,
      name: z.string().min(1).optional(),
      defaultRole: AudioRoleSchema.optional(),
      muted: z.boolean().optional(),
      solo: z.boolean().optional(),
      temporary: z.boolean().optional(),
      order: WholeFrameSchema.optional(),
      /** Audio tracks only (SPEC-038 R-52, R-53): the track's level, and whether speech lowers it. 0 dB and true are the track as it was made. */
      levelDb: z.number().min(-60).max(12).optional(),
      ducks: z.boolean().optional(),
      /** Subtitle tracks only. */
      language: LanguageTagSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("add-track"),
      trackId: TimelineTrackIdSchema,
      trackKind: TimelineTrackKindSchema,
      name: z.string().min(1),
      defaultRole: AudioRoleSchema.optional(),
      order: WholeFrameSchema.optional(),
    })
    .strict(),
  /** Only an empty track goes; its clips are removed by their own commands first. */
  z.object({ kind: z.literal("remove-track"), trackId: TimelineTrackIdSchema }).strict(),
  z.object({ kind: z.literal("add-to-library"), items: z.array(TimelineLibraryItemSchema).min(1).max(200) }).strict(),
  z.object({ kind: z.literal("remove-from-library"), items: z.array(TimelineLibraryItemSchema).min(1).max(200) }).strict(),
  // A target is taken away with null; every other figure of the mix always has one (R-107).
  z.object({ kind: z.literal("set-mix"), mix: MixSettingsSchema.partial().extend({ targetLufs: MasterLoudnessSchema.nullable().optional() }).strict() }).strict(),
  TimelinePictureLookCommandSchema,
  TimelineLetterboxCommandSchema,
  /** Subtitles (SPEC-038 R-21..R-26): a language track, and the cues on it. */
  z
    .object({
      kind: z.literal("add-subtitle-track"),
      trackId: TimelineTrackIdSchema,
      name: z.string().min(1),
      language: LanguageTagSchema,
      style: SubtitleStyleSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("add-cue"), trackId: TimelineTrackIdSchema, cue: SubtitleCueSchema }).strict(),
  z
    .object({
      kind: z.literal("edit-cue"),
      cueId: SubtitleCueIdSchema,
      text: z.string().min(1).max(500).optional(),
      startFrame: WholeFrameSchema.optional(),
      endFrame: WholeFrameSchema.optional(),
      /** Null clears the speaker. */
      speaker: SlugSchema.nullable().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("delete-cue"), cueId: SubtitleCueIdSchema }).strict(),
  /**
   * Cues that already parsed on the frame grid (R-24): the importer reports what it could not
   * read before this is sent, so the command carries only rows that are cues. `replace` clears
   * the track first; otherwise the rows join what is there and overlap refuses the whole batch.
   */
  z
    .object({
      kind: z.literal("import-cues"),
      trackId: TimelineTrackIdSchema,
      cues: z.array(SubtitleCueSchema).min(1).max(MAX_TRACK_CLIPS),
      replace: z.boolean(),
      provenance: SubtitleProvenanceSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("set-subtitle-style"), trackId: TimelineTrackIdSchema, style: SubtitleStyleSchema.partial().strict() }).strict(),
]);
export type TimelineCommand = z.infer<typeof TimelineCommandSchema>;
export type TimelineClipCommand = Exclude<TimelineCommand, { kind: "switch-take" }>;

/** Why a clip cannot sit on a track of this kind, or null when it can (R-22). */
export function sourceProblem(kind: TimelineTrackKind,
  clip: Pick<TimelineClip, "source" | "audio" | "performanceSourceClipId" | "role"> & Partial<Pick<TimelineClip, "gainDb" | "linkedClipId" | "sourceInFrames" | "soundFade" | "soundGate" | "soundTame" | "loop" | "anchor" | "speed" | "reverse" | "reframe" | "mirror">>): string | null {
  // A placed or pasted clip can arrive with one; a video's kept sound has no fade, as it has no gain (SPEC-038 R-39).
  if (clip.soundFade !== undefined && !AUDIO_TRACK_KINDS.has(kind)) return "A sound fade belongs only to a clip on an audio track";
  // A gate is a sound clip's too, and only of a take's or a file's own sound (R-57).
  if (clip.soundGate !== undefined && soundGateProblem(kind, clip) !== null) return "A gate belongs only to a take's or a file's sound on an audio track";
  // So is a tame, for the same reason: it is measured from that sound's own file (R-85).
  if (clip.soundTame !== undefined && soundTameProblem(kind, clip) !== null) return "Taming belongs only to a take's or a file's sound on an audio track";
  // A placed or pasted clip can arrive anchored; only a take's or a file's sound on an audio track follows a picture (SPEC-043 R-23).
  if (clip.anchor !== undefined) {
    const problem = soundAnchorProblem(kind, clip);
    if (problem !== null) return problem;
  }
  // A placed or pasted clip can arrive looped; only a sound file of its own, neither gated nor tamed, comes round again (R-103).
  if (clip.loop !== undefined) {
    const problem = clipLoopProblem(kind, clip);
    if (problem !== null) return problem;
  }
  // Text first, so it is named on whatever track it was put: it is picture, with no sound, gain, link or in-point (SPEC-065 R-2).
  if (clip.source.kind === "text") return kind === "picture" ? textClipProblem(clip) : "Text belongs on a Picture track";
  if (kind === "effect") return "an effect track holds procedural effects, not media clips";
  if ((clip.speed !== undefined || clip.reverse !== undefined) && kind !== "picture") return "Speed and direction belong to a video on a Picture track";
  // A placed or pasted clip can arrive with either; sound has no frame to enlarge or turn over (SPEC-038 R-67).
  if ((clip.reframe !== undefined || clip.mirror !== undefined) && kind !== "picture") return "Reframe and mirror belong to a picture on a Picture track";
  if (clip.role !== undefined && !AUDIO_TRACK_KINDS.has(kind)) return "Only audio clips have an audio role";
  if (clip.performanceSourceClipId && (kind !== "picture" || clip.source.kind !== "shot")) return "master playback belongs to a shot on a Picture track";
  if (kind === "subtitle") return "a Subtitle track holds cues, not clips";
  if (clip.source.kind === "performance" && !AUDIO_TRACK_KINDS.has(kind)) return "an exact performance belongs on an audio track";
  if (kind === "picture") return null;
  if (clip.source.kind === "shot") return `a shot belongs on a Picture track, not ${kind}`;
  if (clip.audio !== undefined) return "keep and mute describe a picture's own sound; an audio clip has gain";
  return null;
}

/** A text clip is named by its first line, as the write will store it, whatever label was sent (SPEC-065 R-6). */
function placedLabel(source: TimelineClipSource): string {
  if (source.kind !== "text") return source.label;
  const written = textSourceWritten(source.text, source.look);
  return written.ok ? written.source.label : source.label;
}

/** A plain, present-tense line for a history entry or a request card (SPEC-039 R-34). */
export function describeTimelineCommand(command: TimelineCommand): string {
  if (isTransitionCommand(command)) return command.kind === "transition-set" ? `Set crossfade to ${command.durationFrames} frames` : command.kind === "transition-remove" ? "Remove crossfade" : `${command.kind === "transition-protect" ? "Protect" : "Release"} transition ${command.setting}`;
  if (isEffectCommand(command)) return command.kind === "effect-create" ? `Add ${command.effect.preset.id}` : command.kind === "effect-protect" ? "Protect effect from suggestions" : command.kind === "effect-release" ? "Release effect protection" : `${command.kind.slice(7)} effect ${command.clipId}`;
  if (isPictureAppearanceCommand(command)) return command.kind === "picture-appearance" ? "Change picture appearance" : command.kind === "picture-protect" ? "Protect picture appearance" : "Release picture protection";
  if (isPictureMotionCommand(command)) return command.kind === "picture-fade" ? "Set picture fade" : command.motion ? "Set picture motion" : "Remove picture motion";
  if (isSoundFadeCommand(command)) return "Set sound fade";
  if (isSoundGateCommand(command)) return command.on ? "Gate sound" : "Remove gate";
  if (isMatchLoudnessCommand(command)) return command.trackId !== undefined ? `Set every clip on ${command.trackId} to ${command.lufs} LUFS` : `Set ${command.clipId} to ${command.lufs} LUFS`;
  if (isLayRoomCommand(command)) return command.tame ? "Lay a tamed room" : "Lay a room";
  if (isSoundRideCommand(command)) return describeSoundRideCommand(command);
  if (isSoundTameCommand(command)) return command.on ? "Tame sound" : "Remove tame";
  if (isClipLoopCommand(command)) return command.loop ? "Loop sound" : "Stop looping";
  if (isSoundAnchorCommand(command)) return command.to === null ? "Free sound from its picture" : "Anchor sound to its picture";
  if (isClipSpeedCommand(command)) return command.kind === "set-clip-speed" ? `Set speed to ${command.speed}x` : command.reverse ? "Play backwards" : "Play forwards";
  if (isPictureReframeCommand(command)) return describePictureReframeCommand(command);
  if (isTextSetCommand(command)) return command.clipIds.length === 1 ? "Change text" : `Change text on ${command.clipIds.length} clips`;
  switch (command.kind) {
    case "move-adjacent":
      return `Move ${command.clipId} ${command.direction}`;
    case "move-to-order":
      return `Move ${command.clipId} to position ${command.index + 1}`;
    case "move-to-frame":
      return `Move ${command.clipId} to frame ${command.startFrame}`;
    case "trim":
      return `Trim the ${command.edge} of ${command.clipId} by ${command.deltaFrames} frames`;
    case "split":
      return `Split ${command.clipId} at frame ${command.atFrame}`;
    case "duplicate":
      return `Duplicate ${command.clipId}`;
    case "delete":
      return `Delete ${command.clipId}`;
    case "ripple-delete":
      return `Ripple delete ${command.clipId}`;
    case "ripple":
      return `Move the film from frame ${command.atFrame} ${command.deltaFrames > 0 ? "later" : "earlier"} by ${Math.abs(command.deltaFrames)} frames`;
    case "switch-take":
      return `Use ${command.takeId} for ${command.shotId}`;
    case "place":
      return `Place ${placedLabel(command.clip.source)} on ${command.trackId}`;
    case "set-performance-source":
      return `Change performance playback for ${command.clipId}`;
    case "keep-dialogue-start":
      return `Keep the recording at its original start for ${command.clipId}`;
    case "choose-animatic-picture":
      if (command.picture === "still") return `Keep ${command.clipId} as a final still`;
      return `Rehearse ${command.clipId} with the ${command.picture}`;
    case "set-clip-gain":
      return `Set ${command.clipId} to ${command.gainDb} dB`;
    case "detach-audio":
      return "Detach audio";
    case "set-clip-audio":
      return `${command.audio === "mute" ? "Mute" : "Keep"} picture sound`;
    case "set-clip-role":
      return `Set audio role to ${command.role}`;
    case "set-track":
      return `Change track ${command.trackId}`;
    case "add-track":
      return `Add ${command.trackKind} track ${command.name}`;
    case "remove-track":
      return `Remove track ${command.trackId}`;
    case "add-to-library":
      return `Add ${command.items.length} item${command.items.length === 1 ? "" : "s"} to the library`;
    case "remove-from-library":
      return `Remove ${command.items.length} item${command.items.length === 1 ? "" : "s"} from the library`;
    case "set-mix":
      return "Change the mix";
    case "set-picture-look":
      return command.look === null ? "Clear the look" : "Change the look";
    case "set-letterbox":
      return describeLetterboxCommand(command);
    case "add-subtitle-track":
      return `Add ${command.language} subtitles`;
    case "add-cue":
      return `Add a subtitle at frame ${command.cue.startFrame}`;
    case "edit-cue":
      return `Edit subtitle ${command.cueId}`;
    case "delete-cue":
      return `Delete subtitle ${command.cueId}`;
    case "import-cues":
      return `Import ${command.cues.length} subtitle${command.cues.length === 1 ? "" : "s"}`;
    case "set-subtitle-style":
      return `Change subtitle style on ${command.trackId}`;
  }
}

/** A refused pure operation. Callers either persist the returned record whole or persist nothing. */
export class TimelineOperationRefused extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "TimelineOperationRefused";
  }
}

export function secondsToFrames(seconds: number, frameRate: FrameRate): number {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("seconds must be a non-negative finite number");
  FrameRateSchema.parse(frameRate);
  // A product that lands a hair under a half frame in binary (4.02 × 25 = 100.49999…) meant the
  // half frame; the nudge is far smaller than any frame and rounds it the way the figure reads.
  const frames = Math.round(seconds * frameRate + 1e-6);
  if (!Number.isSafeInteger(frames)) throw new RangeError("seconds exceed the safe whole-frame range");
  return frames;
}

export function framesToSeconds(frames: number, frameRate: FrameRate): number {
  if (!Number.isSafeInteger(frames) || frames < 0) throw new RangeError("frames must be a non-negative safe integer");
  FrameRateSchema.parse(frameRate);
  return frames / frameRate;
}

/** `HH:MM:SS:FF` at the production clock (R-9). */
export function formatFrames(frames: number, frameRate: FrameRate): string {
  const whole = Math.max(0, Math.floor(frames));
  const ff = whole % frameRate;
  const totalSeconds = Math.floor(whole / frameRate);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}


export const PICTURE_TRACK_ID: TimelineTrackId = "tr_picture";

// The series picker and Lay out follow the episode lists. Leave the older
// cut.json seed on its original clock so existing sound keeps its anchors.
function cutSceneOrder(production: Pick<ProductionBundle, "scenes" | "episodes">) {
  const scenes = sortScenes(production.scenes);
  if (!production.episodes.length) return scenes;
  const order = new Map<string, number>();
  for (const episode of [...production.episodes].sort((a, b) => a.order - b.order)) {
    for (const id of episode.scenes) if (!order.has(id)) order.set(id, order.size);
  }
  return scenes.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
}

function orderedStoryShots(production: ProductionBundle) {
  return sortScenes(production.scenes).flatMap((scene) =>
    orderedShots(scene).map((shot) => ({ sceneNumber: scene.number, shot })),
  );
}

function shotDurationFrames(durationSec: number | undefined, frameRate: FrameRate): number {
  return Math.max(1, secondsToFrames(resolvedAuthoredDuration({ durationSec }), frameRate));
}

function sourceFingerprint(value: string, clock: "story" | "spine" = "story"): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `${clock}-picture-v1:${hash.toString(16).padStart(16, "0")}`;
}

/** Cover both the original Picture seed and the order used to insert a scene. */
export function storyTimelineFingerprint(production: ProductionBundle): string {
  const frameRate = productionFrameRate(production.meta);
  return sourceFingerprint(
    JSON.stringify([
      frameRate,
      orderedStoryShots(production).map(({ shot }) => [shot.id, shotDurationFrames(shot.durationSec, frameRate)]),
      ...(production.episodes.length ? [cutSceneOrder(production).map(scene => scene.id)] : []),
    ]),
  );
}

/**
 * Exactly the source fields that determine the first music-timed assembly (SPEC-037 R-13, R-32):
 * the clock, the master and its measured length, and every anchor in play order with its sound
 * policy. Measured, not authored: a spine whose track is unmeasured has no first assembly yet.
 */
export function spineTimelineFingerprint(production: ProductionBundle, spine: ProductionSpine, trackDurationSec: number): string {
  const frameRate = productionFrameRate(production.meta);
  return sourceFingerprint(
    JSON.stringify([
      frameRate,
      spine.trackArtifactId,
      trackDurationSec,
      orderedAnchors(spine).map(({ shotId, anchor }) => [
        shotId,
        anchor.startSec,
        anchor.endSec,
        anchor.clipAudio.mode,
        anchor.clipAudio.mode === "keep-diegetic" ? anchor.clipAudio.gainDb : null,
      ]),
    ]),
    "spine",
  );
}

/**
 * The fence for the first materialising command, on whichever clock the production runs. A
 * music-timed production needs its master measured before it has a first assembly at all.
 */
export function timelineSourceFingerprint(production: ProductionBundle, trackDurationSec: number | null): string | null {
  if (production.spine === null) return storyTimelineFingerprint(production);
  if (trackDurationSec === null) return null;
  return spineTimelineFingerprint(production, production.spine, trackDurationSec);
}

/**
 * The first music-timed assembly (R-13): the spine's anchors as Picture clips, on the frame grid,
 * and the master as a Music clip across the whole song. Overlapping anchors resolve exactly as
 * the spine cut resolves them — the earlier one keeps the seconds, the later one starts where it
 * ends — and an anchor for a shot that no longer exists is not a clip, because there is nothing
 * for it to play. The track remembers the song's end, so a song that outruns its picture stays
 * the length of the song.
 */
export function seedSpinePictureTimeline(production: ProductionBundle, spine: ProductionSpine, trackDurationSec: number): ProductionTimeline {
  const frameRate = productionFrameRate(production.meta);
  const shots = new Map<string, { sceneNumber: number; shot: { id: string; number: number; title: string } }>();
  for (const scene of sortScenes(production.scenes)) {
    for (const shot of orderedShots(scene)) shots.set(shot.id, { sceneNumber: scene.number, shot });
  }
  const songFrames = Math.max(1, secondsToFrames(trackDurationSec, frameRate));
  const clips: TimelineClip[] = [];
  let cursor = 0;
  for (const { shotId, anchor } of orderedAnchors(spine)) {
    const known = shots.get(shotId);
    if (known === undefined) continue;
    const startFrame = Math.max(cursor, secondsToFrames(anchor.startSec, frameRate));
    const endFrame = Math.min(songFrames, secondsToFrames(anchor.endSec, frameRate));
    if (endFrame <= startFrame) continue;
    clips.push({
      id: `cl_${shotId.replace("_", "-")}`,
      startFrame,
      durationFrames: endFrame - startFrame,
      sourceInFrames: 0,
      source: { kind: "shot", shotId, sceneNumber: known.sceneNumber, shotNumber: known.shot.number, label: known.shot.title },
      audio: anchor.clipAudio.mode === "keep-diegetic" ? "keep" : "mute",
      ...(anchor.clipAudio.mode === "keep-diegetic" ? { gainDb: anchor.clipAudio.gainDb } : {}),
    });
    cursor = endFrame;
  }
  return {
    schemaVersion: 1,
    revision: 0,
    frameRate,
    tracks: [
      { id: PICTURE_TRACK_ID, kind: "picture", name: "Picture", order: 0, muted: false, endFrame: songFrames, clips },
      {
        id: "tr_master",
        kind: "audio",
        name: "Master track",
        order: 1,
        muted: false,
        solo: false,
        clips: [
          {
            id: "cl_master",
            startFrame: 0,
            durationFrames: songFrames,
            sourceInFrames: 0,
            source: { kind: "artifact", artifactId: spine.trackArtifactId, label: "Master track" },
            gainDb: 0, role: "music",
          },
        ],
      },
    ],
    history: { undo: [], redo: [] },
    mix: DEFAULT_MIX,
    library: [],
  };
}

/** `empty` marks the one refusal that says only that none of the episode is on the timeline yet. */
export type EpisodeRange = { ok: true; startFrame: number; endFrame: number } | { ok: false; reason: string; empty?: true };

/**
 * Which episode each base Picture clip is of: its id; null for a story clip no one episode claims;
 * undefined for a clip that is not the story's (a title, an imported file).
 */
function clipEpisodeReader(production: ProductionBundle, timeline: ProductionTimeline): (clip: TimelineClip) => string | null | undefined {
  /*
   * Which episode each Picture clip is of, read as the Cut's scene stretches read it (clipSceneIds):
   * a shot's own clip, a performance, or a whole take through the shots it covers. Counting shot
   * clips alone, an episode laid out from takes (the rough cut places takes, Arke's assembly places
   * boards) had "no Picture clips" and Export episode refused it, while the scene bands beside it
   * showed every scene on the timeline. A take covering shots of two scenes has no one scene; it
   * belongs to an episode only when both scenes do.
   */
  const episodeOfScene = new Map<string, string>();
  for (const candidate of production.episodes) for (const sceneId of candidate.scenes) episodeOfScene.set(sceneId, candidate.id);
  const sceneOf = clipSceneIds(production, timeline);
  const sceneOfShot = new Map<string, string>();
  for (const scene of production.scenes) {
    // A scene whose flow will not order owns no shots, as the scene stretches read it; it no longer throws here.
    try { for (const shot of orderedShots(scene)) sceneOfShot.set(shot.id, scene.id); } catch { continue; }
  }
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  const episodeOf = (clip: TimelineClip): string | null | undefined => {
    const source = clip.source;
    if (source.kind !== "shot" && source.kind !== "performance" && source.kind !== "take") return undefined;
    const sceneId = sceneOf.get(clip.id);
    if (sceneId !== undefined) return episodeOfScene.get(sceneId) ?? null;
    const shots = source.kind === "take" ? (takes.get(source.takeId)?.coversShots ?? []) : [source.shotId];
    const episodes = new Set(shots.map((shotId) => episodeOfScene.get(sceneOfShot.get(shotId) ?? "") ?? null));
    return episodes.size === 1 ? [...episodes][0]! : null;
  };
  return episodeOf;
}

/**
 * One episode's base Picture clips, in timeline order: what its stretch in the Cut is drawn from
 * (design turn 295), as Export episode delivers it. A whole take covering two scenes of the episode
 * is its clip though it is neither scene's, so the stretch is not the scenes' stretches added up
 * (codex on PR 3688).
 */
export function episodePictureClips(production: ProductionBundle, timeline: ProductionTimeline, episodeId: string): TimelineClip[] {
  const episodeOf = clipEpisodeReader(production, timeline);
  const base = basePictureTrack(timeline);
  return (base === null ? [] : orderedTrackClips(base)).filter((clip) => episodeOf(clip) === episodeId);
}

/**
 * One episode's delivery range on the timeline (SPEC-037 R-33): from the first through the last
 * base Picture clip sourced by one of its scenes. A clip from another episode inside that range
 * is a refusal that names the conflict, never a silent inclusion or omission.
 */
export function episodeTimelineRange(production: ProductionBundle, timeline: ProductionTimeline, episodeId: string): EpisodeRange {
  const episode = production.episodes.find((candidate) => candidate.id === episodeId);
  if (episode === undefined) return { ok: false, reason: `${episodeId} is not an episode of this production` };
  // A scene belongs to one episode; one listed in two would hand its footage to whichever came
  // later in the season file. Every episode that shares it refuses until the season is fixed.
  const owners = new Map<string, string[]>();
  for (const candidate of production.episodes) {
    for (const sceneId of candidate.scenes) owners.set(sceneId, [...(owners.get(sceneId) ?? []), candidate.id]);
  }
  const shared = episode.scenes.find((sceneId) => (owners.get(sceneId)?.length ?? 0) > 1);
  if (shared !== undefined) {
    const others = (owners.get(shared) ?? []).filter((id) => id !== episode.id);
    return { ok: false, reason: `${episode.title} shares ${shared} with ${others.join(", ")}; a scene belongs to one episode` };
  }
  const episodeOf = clipEpisodeReader(production, timeline);
  const base = basePictureTrack(timeline);
  const clips = base === null ? [] : orderedTrackClips(base);
  const mine = clips.filter((clip) => episodeOf(clip) === episode.id);
  if (mine.length === 0) return { ok: false, reason: `${episode.title} has no Picture clips on the timeline`, empty: true };
  const startFrame = mine[0]!.startFrame;
  const endFrame = clipEnd(mine[mine.length - 1]!);
  // Episode membership is the authority (SPEC-023 R-12): a shot from a scene no episode claims
  // is as much an intruder as one from another episode, since the episode cut never carried it.
  const intruders = clips.filter((clip) => {
    const of = episodeOf(clip);
    return of !== undefined && of !== episode.id && clip.startFrame < endFrame && clipEnd(clip) > startFrame;
  });
  if (intruders.length > 0) {
    const named = intruders
      .map((clip) => {
        const owned = production.episodes.find((candidate) => candidate.id === episodeOf(clip));
        return `${clip.source.label} (${owned?.title ?? "no episode"})`;
      })
      .join(", ");
    return { ok: false, reason: `${episode.title} is interleaved with ${named}; an episode delivers one contiguous range` };
  }
  return { ok: true, startFrame, endFrame };
}

/**
 * The editor's first state (SPEC-039 §1.1, decided 2026-09-02): nothing on the timeline and
 * nothing in the Library. A scene reaches the timeline when Arke assembles it from the scene
 * workspace, or when a person adds to the Library and places by hand — the story guides the
 * order without filling the cut by itself.
 */
export function seedEmptyPictureTimeline(production: Pick<ProductionBundle, "meta">): ProductionTimeline {
  return {
    schemaVersion: 1,
    revision: 0,
    frameRate: productionFrameRate(production.meta),
    tracks: [{ id: PICTURE_TRACK_ID, kind: "picture", name: "Picture", order: 0, muted: false, clips: [] }],
    history: { undo: [], redo: [] },
    mix: DEFAULT_MIX,
    library: [],
  };
}

/**
 * The first record for a story production: empty, unless `cut.json` already holds placements —
 * an existing film's shot-anchored sound has nothing to anchor to on an empty track, and the
 * migration would drop it and call the record migrated. A production that was already cut keeps
 * the story seed its placements were made against; a new one starts empty.
 */
export function seedFirstPictureTimeline(production: ProductionBundle): ProductionTimeline {
  const placed = production.cut.overlays.length > 0 || production.cut.audio.some((lane) => lane.entries.length > 0);
  return placed ? seedStoryPictureTimeline(production) : seedEmptyPictureTimeline(production);
}

/** How long a shot plays when the story names no length: the seed's own default, in frames. */
export function storyShotFrames(durationSec: number | undefined, frameRate: FrameRate): number {
  return shotDurationFrames(durationSec, frameRate);
}

/** Where one scene stands on the base Picture track: from its first clip to the end of its last. */
export interface SceneStretch {
  sceneId: string;
  startFrame: number;
  endFrame: number;
  /** The scene's clips on the base track, in play order. */
  clipIds: TimelineClipId[];
}

/**
 * The scene each clip on the base Picture track is of (design turn 293): a shot's or a
 * performance's own scene, or a take's when every shot it covers is of one scene, as a board's
 * take placed whole is. A placed file, a title or a take across two scenes is no scene's.
 */
export function clipSceneIds(production: Pick<ProductionBundle, "scenes" | "takes">, timeline: Pick<ProductionTimeline, "tracks">): Map<TimelineClipId, string> {
  const sceneOf = new Map<string, string>();
  // Two scenes can hold one shot id (#718); a shot clip names its scene's number, which settles it.
  const sceneOfNumbered = new Map<string, string>();
  for (const scene of production.scenes) {
    let shots: readonly Shot[];
    // A scene whose flow will not order has no shots to own a clip, as the cut's checks read it.
    try { shots = orderedShots(scene); } catch { continue; }
    for (const shot of shots) { sceneOf.set(shot.id, scene.id); sceneOfNumbered.set(`${scene.number}:${shot.id}`, scene.id); }
  }
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  const result = new Map<TimelineClipId, string>();
  const base = basePictureTrack(timeline);
  for (const clip of base?.clips ?? []) {
    const source = clip.source;
    const numbered = source.kind === "shot" ? sceneOfNumbered.get(`${source.sceneNumber}:${source.shotId}`) : undefined;
    if (numbered !== undefined) { result.set(clip.id, numbered); continue; }
    const shots = source.kind === "shot" || source.kind === "performance" ? [source.shotId]
      : source.kind === "take" ? (takes.get(source.takeId)?.coversShots ?? []) : [];
    const scenes = new Set(shots.flatMap((shotId) => (sceneOf.has(shotId) ? [sceneOf.get(shotId)!] : [])));
    if (scenes.size === 1) result.set(clip.id, [...scenes][0]!);
  }
  return result;
}

/**
 * Each scene's stretch of the one film timeline (design turn 293), keyed by scene id: a scene
 * with no clip on the base Picture track has none. A scene opened in the Cut is this stretch of
 * the film's own record, not a copy of it.
 */
export function sceneStretches(production: Pick<ProductionBundle, "scenes" | "takes">, timeline: Pick<ProductionTimeline, "tracks">): Map<string, SceneStretch> {
  const of = clipSceneIds(production, timeline);
  const stretches = new Map<string, SceneStretch>();
  const base = basePictureTrack(timeline);
  for (const clip of base === null ? [] : orderedTrackClips(base)) {
    const sceneId = of.get(clip.id);
    if (sceneId === undefined) continue;
    const stretch = stretches.get(sceneId);
    if (stretch === undefined) stretches.set(sceneId, { sceneId, startFrame: clip.startFrame, endFrame: clipEnd(clip), clipIds: [clip.id] });
    else { stretch.endFrame = Math.max(stretch.endFrame, clipEnd(clip)); stretch.clipIds.push(clip.id); }
  }
  return stretches;
}

/*
 * Arke's assembly of a scene is known on the Undo stack by its label (SPEC-039 R-46): the Cut puts
 * a banner over the preview saying what it did while it is still there to undo. The coordinator
 * writes the label and the Cut reads it, so both go through these two, and a change to its words
 * cannot leave the banner unshown with every test green.
 */
const ASSEMBLY_LABEL = "Arke assembled ";
/** The Undo label of Arke's assembly of a scene, or of its laying out again. */
export function assemblyLabel(sceneTitle: string, again = false): string {
  return `${ASSEMBLY_LABEL}${sceneTitle}${again ? " again" : ""}`;
}
/** Whether a history entry is one of Arke's assemblies, with the notes on what it did. */
export function isAssemblyEntry(entry: TimelineHistoryEntry): entry is TimelineChangeHistoryEntry & { notes: string[] } {
  return entry.kind === "change" && entry.label.startsWith(ASSEMBLY_LABEL) && entry.notes !== undefined;
}

/**
 * Where a scene not on the timeline goes (design turn 293e): straight after the nearest scene
 * before it in story order that is on the timeline, or, with none, where the first scene after
 * it starts. With neither, it goes after everything on the base track, as Arke's assembly always
 * placed one. `ripple` says whether what is already at that frame has to move later for it.
 */
export function sceneInsertionFrame(production: Pick<ProductionBundle, "scenes" | "takes" | "episodes">, timeline: Pick<ProductionTimeline, "tracks">, sceneId: string): { frame: number; ripple: boolean } {
  const stretches = sceneStretches(production, timeline);
  const ids = cutSceneOrder(production).map(scene => scene.id);
  const index = ids.indexOf(sceneId);
  const before = ids.slice(0, Math.max(0, index)).reverse().find((id) => stretches.has(id));
  if (before !== undefined) return { frame: stretches.get(before)!.endFrame, ripple: true };
  const after = ids.slice(index + 1).find((id) => stretches.has(id));
  if (after !== undefined) return { frame: stretches.get(after)!.startFrame, ripple: true };
  return endOfBase(timeline);
}

/**
 * After the base track's whole extent, not only its last clip: a hole a Delete deliberately left
 * at the tail is kept as the track's `endFrame`, and the next scene goes after it.
 */
function endOfBase(timeline: Pick<ProductionTimeline, "tracks">): { frame: number; ripple: false } {
  const base = basePictureTrack(timeline);
  return { frame: base === null ? 0 : Math.max(base.endFrame ?? 0, base.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0)), ripple: false };
}

export interface SceneAssembly {
  // An assembly places shots and beds; it never changes words, so a request can carry what it makes (SPEC-065 R-25 is a person's command in slice 2).
  // Nor does it set the film's look, which no request carries (SPEC-038 R-45..R-50), or anchor a sound (SPEC-043 R-23).
  commands: Exclude<TimelineClipCommand, { kind: "choose-animatic-picture" | "keep-dialogue-start" | "detach-audio" | "anchor-sound" } | EffectCommand | TransitionCommand | PictureAppearanceCommand | PictureMotionCommand | TextSetCommand | TimelinePictureLookCommand>[];
  /** What the assembly does, in the lines the banner and the Arke pane say (SPEC-039 R-34). */
  notes: string[];
  placed: string[];
  gaps: string[];
}

/** Whether anything on any track starts at or after `frame`, so that a ripple from it would move something. */
function anythingFrom(timeline: Pick<ProductionTimeline, "tracks">, frame: number): boolean {
  return timeline.tracks.some((track) => (track.endFrame ?? -1) >= frame
    || track.clips.some((clip) => clip.startFrame >= frame) || (track.cues ?? []).some((cue) => cue.startFrame >= frame)
    || (track.effects ?? []).some((effect) => effect.startFrame >= frame) || (track.rides ?? []).some((ride) => ride.startFrame >= frame));
}

/** Test the proposed intervals after making room for a scene. Existing
 * clips, rides and track levels must not alter a new bed or reading. */
export function freeSceneSoundTracks(timeline: ProductionTimeline, spans: readonly Pick<TimelineClip, "startFrame" | "durationFrames">[]) {
  const overlaps = (item: { startFrame: number; durationFrames: number }) => spans.some(span =>
    item.startFrame < span.startFrame + span.durationFrames && item.startFrame + item.durationFrames > span.startFrame);
  return timeline.tracks.filter(track => AUDIO_TRACK_KINDS.has(track.kind) && !track.muted && !track.temporary &&
    !track.levelDb && !track.rides?.some(overlaps) && !track.clips.some(overlaps)).sort((a, b) => a.order - b.order);
}

/** SPEC-020 R-13. Scene IDs can repeat across productions. The assembly read and edit must agree. */
export function isSceneBed(artifact: { kind: string; links: readonly string[]; production?: string | null; mediaInfo?: { hasAudio?: boolean } },
  productionId: string, sceneId: string): boolean {
  return (artifact.production == null || artifact.production === productionId) && artifact.links.includes(sceneId)
    && (artifact.kind === "audio" || (artifact.kind === "video" && artifact.mediaInfo?.hasAudio === true));
}

/**
 * Arke's assembly of one scene (decided 2026-09-02): the scene's shots go into the Library and
 * onto the base Picture track in script order; a shot with no accepted take is placed as the
 * same timed clip and resolves as a gap; a subtitle cue is conformed from each shot's spoken
 * line; audio filed against the scene is laid under it as a bed. Pure — the coordinator applies
 * the commands as one revision and one Undo entry, with the notes on the entry. A scene whose
 * shots are all on the timeline already is refused.
 *
 * The shots go where the scene stands in the story (design turn 293e): after the scenes before
 * it and before the scenes after it, which move later with everything under them to make the
 * room (`sceneInsertionFrame`). A scene already partly on the timeline gets its other shots at
 * its own end. `again` lays out a scene that is on the timeline afresh: its stretch comes out of
 * the film, with what lies under it, and the scene goes back in as the story has it now.
 *
 * `place: "end"` keeps the order it is asked for instead: after everything on the base track.
 * Arke's card that assembles several scenes in an order the person names asks for that, since
 * the person's order, not the story's, is what it promises (SPEC-051 T-7).
 */
export function assembleSceneCommands(input: {
  production: ProductionBundle;
  timeline: ProductionTimeline;
  sceneId: string;
  artifacts: ReadonlyArray<{ id: string; kind: string; file: string; links: readonly string[]; production?: string | null; mediaInfo?: { hasAudio: boolean; durationSec?: number } }>;
  language?: string;
  again?: boolean;
  /** SPEC-069 R-17. A proposed first layout can hold a picture for the whole selected read. */
  minimumFrames?: ReadonlyMap<string, number>;
  place?: "between" | "end";
}): SceneAssembly | { refused: string } {
  const { production, sceneId, artifacts } = input;
  let timeline = input.timeline;
  const scene = production.scenes.find((candidate) => candidate.id === sceneId);
  if (scene === undefined) return { refused: `${sceneId} is not a scene of this production` };
  const frameRate = timeline.frameRate;
  const shots = orderedShots(scene);
  if (shots.length === 0) return { refused: `${scene.title} has no shots yet` };
  /** What runs before the placements: the scene taken out, and room made for it. */
  const lead: Extract<TimelineClipCommand, { kind: "ripple" }>[] = [];
  /** Each lead step applied as it goes, so what follows is planned against the timeline it will meet. */
  const step = (ripple: Extract<TimelineClipCommand, { kind: "ripple" }>): string | null => {
    try {
      timeline = applyTimelineCommands(timeline, [ripple], { effectAuthority: "human" });
    } catch (error) {
      return error instanceof TimelineOperationRefused ? error.reason : String(error);
    }
    lead.push(ripple);
    return null;
  };
  /** Where a scene laid out again stood: it goes back there, whatever order the film is in (codex on PR 3532). */
  let againAt: number | null = null;
  if (input.again === true) {
    const stretch = sceneStretches(production, timeline).get(sceneId);
    if (stretch === undefined) return { refused: `${scene.title} is not on the timeline yet` };
    const refused = step({ kind: "ripple", atFrame: stretch.endFrame, deltaFrames: stretch.startFrame - stretch.endFrame });
    if (refused !== null) return { refused };
    againAt = stretch.startFrame;
  }
  const shotKey = (shotId: string, sceneNumber: number, shotNumber: number) => `${sceneNumber}:${shotNumber}:${shotId}`;
  const onTimeline = new Set(
    timeline.tracks.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.source.kind === "shot" ? [shotKey(clip.source.shotId, clip.source.sceneNumber, clip.source.shotNumber)] : [],
      ),
    ),
  );
  const fresh = shots.filter((shot) => !onTimeline.has(shotKey(shot.id, scene.number, shot.number)));
  if (fresh.length === 0) return { refused: `${scene.title} is already on the timeline` };
  const own = sceneStretches(production, timeline).get(sceneId);
  const at = input.place === "end" ? endOfBase(timeline) : againAt !== null ? { frame: againAt, ripple: true }
    : own !== undefined ? { frame: own.endFrame, ripple: true } : sceneInsertionFrame(production, timeline, sceneId);
  const durationOf = (shot: typeof fresh[number]) =>
    Math.max(shotDurationFrames(shot.durationSec, frameRate), input.minimumFrames?.get(shot.id) ?? 0);
  const length = fresh.reduce((sum, shot) => sum + durationOf(shot), 0);
  let moved = false;
  if (at.ripple && anythingFrom(timeline, at.frame)) {
    const refused = step({ kind: "ripple", atFrame: at.frame, deltaFrames: length });
    if (refused !== null) return { refused };
    moved = true;
  }
  /*
   * A clip id taken out above may come back only on the track it left: a batch that removes an id
   * from one track and places it on another is refused (`touch`). The scene's shots return to the
   * Picture track they left; a bed or a cue may land on another lane, so their old ids stay taken.
   */
  const existingIds = new Set([...timeline.tracks, ...input.timeline.tracks.filter((track) => track.id !== PICTURE_TRACK_ID)]
    .flatMap((track) => track.clips.map((clip) => clip.id)));
  let cursor = at.frame;
  const startFrame = cursor;
  const commands: SceneAssembly["commands"] = [];
  const placed: string[] = [];
  const gaps: string[] = [];
  const cues: Array<{ id: SubtitleCueId; text: string; startFrame: number; endFrame: number; speaker?: string }> = [];
  // Placed or a gap by the rule the preview and the export use: an accepted take that no longer
  // resolves to media is a gap, whatever the selection says.
  const playable = new Set(
    deriveCut(production).entries
      .filter((entry) => entry.media !== null)
      .map((entry) => shotKey(entry.shot.id, entry.sceneNumber, entry.shot.number)),
  );
  for (const shot of fresh) {
    const durationFrames = durationOf(shot);
    let id: TimelineClipId = `cl_${shot.id.replace("_", "-")}`;
    for (let n = 2; existingIds.has(id); n += 1) id = `cl_${shot.id.replace("_", "-")}-${n}`;
    existingIds.add(id);
    commands.push({
      kind: "place",
      trackId: PICTURE_TRACK_ID,
      clip: {
        id,
        startFrame: cursor,
        durationFrames,
        sourceInFrames: 0,
        source: { kind: "shot", shotId: shot.id, sceneNumber: scene.number, shotNumber: shot.number, label: shot.title },
      },
    });
    (playable.has(shotKey(shot.id, scene.number, shot.number)) ? placed : gaps).push(shot.title);
    // Only a spoken line becomes a subtitle (R-45): an sfx note like "wind under the door" is
    // direction for the mix, not words anyone says.
    const spoken = shot.audio?.kind === "vo" || shot.audio?.kind === "dialogue";
    const line = spoken ? (shot.audio?.line?.trim() ?? "") : "";
    if (line !== "") {
      cues.push({
        id: `cu_${id.slice(3)}`,
        text: line.slice(0, 500),
        startFrame: cursor,
        endFrame: cursor + durationFrames,
        ...(shot.audio?.speaker !== undefined ? { speaker: shot.audio.speaker } : {}),
      });
    }
    cursor += durationFrames;
  }
  const library: TimelineLibraryItem[] = shots.map((shot) => ({ kind: "shot", shotId: shot.id }));
  const beds = artifacts.filter(artifact => isSceneBed(artifact, production.meta.id, scene.id));
  for (const bed of beds) library.push({ kind: "artifact", artifactId: bed.id });
  commands.unshift({ kind: "add-to-library", items: library }, ...lead);
  const notes: string[] = [input.again === true
    ? `Laid out ${scene.title} again: ${fresh.length} shot${fresh.length === 1 ? "" : "s"} in script order, in place of what was there.`
    : `Placed ${fresh.length} shot${fresh.length === 1 ? "" : "s"} from ${scene.title} in script order.`];
  if (moved) notes.push(`Moved what comes after it ${(length / frameRate).toFixed(1)} s later to make the room.`);
  if (gaps.length > 0) {
    notes.push(`Left ${gaps.length === 1 ? "a gap" : `${gaps.length} gaps`} — ${gaps.slice(0, 4).join(", ")}${gaps.length > 4 ? ", …" : ""} — no accepted take yet, so it needs your call.`);
  }
  if (cues.length > 0) {
    const language = input.language ?? "en";
    // The track of this language, never another's: an English cue on a Spanish track is a wrong
    // deliverable. Of those, the first with the scene's span free of cues; a trailing cue someone
    // wrote past the picture would otherwise refuse the whole assembly.
    const sameLanguage = [...timeline.tracks].sort((a, b) => a.order - b.order).filter((track) => track.kind === "subtitle" && track.language === language);
    const subtitles = sameLanguage.find((track) => !(track.cues ?? []).some((cue) => cue.startFrame < cursor && cue.endFrame > startFrame));
    const takenIds = new Set(timeline.tracks.map((track) => track.id));
    let trackId: TimelineTrackId = subtitles?.id ?? `tr_subs-${language}`;
    for (let n = 2; subtitles === undefined && takenIds.has(trackId); n += 1) trackId = `tr_subs-${language}-${n}`;
    if (subtitles === undefined) {
      commands.push({ kind: "add-subtitle-track", trackId, name: sameLanguage.length > 0 ? `Subtitles ${sameLanguage.length + 1}` : "Subtitles", language });
    }
    // Every cue id the film holds or held at the start of this batch, but on the track the cues go to.
    const taken = new Set([...(subtitles?.cues ?? []), ...input.timeline.tracks.filter((track) => track.id !== trackId).flatMap((track) => track.cues ?? [])].map((cue) => cue.id));
    for (const cue of cues) {
      let cueId: SubtitleCueId = cue.id;
      for (let n = 2; taken.has(cueId); n += 1) cueId = `${cue.id}-${n}`;
      taken.add(cueId);
      commands.push({ kind: "add-cue", trackId, cue: { ...cue, id: cueId } });
    }
    notes.push(`Conformed ${cues.length} subtitle${cues.length === 1 ? "" : "s"} from the shot lines.`);
  }
  if (beds.length > 0 && cursor > startFrame) {
    // Place the bed on Ambience first. An Audio track assigned to Dialogue
    // can be needed for the selected readings in this same assembly.
    const free = freeSceneSoundTracks(timeline, [{ startFrame, durationFrames: cursor - startFrame }]);
    const ambience = free.find(track => (track.defaultRole ?? track.kind) === "ambience") ??
      free.find(track => track.kind === "audio" && placementAudioRole(track) === "unspecified");
    let trackId: TimelineTrackId = ambience?.id ?? "tr_ambience";
    if (ambience === undefined) {
      const added = newAudioTrack(timeline);
      trackId = added.trackId; commands.push(added);
    }
    // One bed per scene span on one track; a second file for the same scene waits in the Library.
    const bed = beds[0]!;
    let id: TimelineClipId = `cl_bed-${bed.id.slice(3, 11).toLowerCase()}`;
    for (let n = 2; existingIds.has(id); n += 1) id = `cl_bed-${bed.id.slice(3, 11).toLowerCase()}-${n}`;
    existingIds.add(id);
    commands.push({
      kind: "place",
      trackId,
      clip: {
        id,
        startFrame,
        durationFrames: cursor - startFrame,
        sourceInFrames: 0,
        source: { kind: "artifact", artifactId: bed.id, label: bed.file.split("/").pop() ?? bed.file },
        gainDb: -12, role: "ambience",
      },
    });
    notes.push(`Laid ${bed.file.split("/").pop()} under ${scene.title} at −12 dB.`);
  }
  notes.push(`Added ${library.length} item${library.length === 1 ? "" : "s"} to the Library.`);
  return { commands, notes, placed, gaps };
}

/** SPEC-069 R-17. Story order alone misses a new subtitle, bed or different
 * shot selection. Bind what the director would lose as well as the new edit. */
export function sceneAssemblyDigest(production: ProductionBundle, timeline: ProductionTimeline, sceneId: string, assembly: SceneAssembly) {
  const scene = production.scenes.find(item => item.id === sceneId);
  const selections = scene && orderedShots(scene).map(shot => [shot.id, production.selections[shot.id] ?? null]);
  return "sha256:" + sha256Hex(canonical({
    productionId: production.meta.id, sceneId, selections, timeline: { ...timeline, history: undefined }, assembly,
  }));
}

/** Materialize every story shot once. A shot without valid media remains the same timed clip and resolves as a gap. */
export function seedStoryPictureTimeline(production: ProductionBundle): ProductionTimeline {
  const frameRate = productionFrameRate(production.meta);
  const seen = new Set<string>();
  let startFrame = 0;
  const clips = orderedStoryShots(production).map(({ sceneNumber, shot }): TimelineClip => {
    if (seen.has(shot.id)) throw new TimelineOperationRefused(`story order contains duplicate shot ${shot.id}`);
    seen.add(shot.id);
    const durationFrames = shotDurationFrames(shot.durationSec, frameRate);
    const clip: TimelineClip = {
      id: `cl_${shot.id.replace("_", "-")}`,
      startFrame,
      durationFrames,
      sourceInFrames: 0,
      source: {
        kind: "shot",
        shotId: shot.id,
        sceneNumber,
        shotNumber: shot.number,
        label: shot.title,
      },
    };
    startFrame += durationFrames;
    return clip;
  });

  return {
    schemaVersion: 1,
    revision: 0,
    frameRate,
    tracks: [{ id: PICTURE_TRACK_ID, kind: "picture", name: "Picture", order: 0, muted: false, clips }],
    history: { undo: [], redo: [] },
    mix: DEFAULT_MIX,
    library: [],
  };
}

/** Clips in play order. Ties on the start frame cannot survive validation, but the sort stays total. */
export function orderedTrackClips(track: Pick<TimelineTrack, "clips">): TimelineClip[] {
  return [...track.clips].sort(
    (a, b) => a.startFrame - b.startFrame || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function clipEnd(clip: TimelineClip): number {
  return clip.startFrame + clip.durationFrames;
}

function trackOverlaps(ordered: readonly TimelineClip[]): string[] {
  const problems: string[] = [];
  for (let index = 1; index < ordered.length; index++) {
    const previous = ordered[index - 1]!;
    const clip = ordered[index]!;
    if (clip.startFrame < clipEnd(previous)) problems.push(`clips ${previous.id} and ${clip.id} overlap`);
  }
  return problems;
}

/**
 * The base Picture track (R-13): the one the story seeded, or the lowest-ordered Picture track
 * when a record was assembled another way. Higher-ordered Picture tracks composite over it.
 */
export function basePictureTrack(timeline: Pick<ProductionTimeline, "tracks">): TimelineTrack | null {
  const pictures = timeline.tracks.filter((track) => track.kind === "picture");
  return pictures.find((track) => track.id === PICTURE_TRACK_ID) ?? [...pictures].sort((a, b) => a.order - b.order)[0] ?? null;
}

function nextRevision(timeline: ProductionTimeline): number {
  if (timeline.revision >= Number.MAX_SAFE_INTEGER) throw new TimelineOperationRefused("timeline revision is exhausted");
  return timeline.revision + 1;
}

function bounded<T>(entries: T[]): T[] {
  return entries.slice(-TIMELINE_HISTORY_LIMIT);
}

/** Key-order-independent equality, because a clip read from disk may spell its keys in any order. */
const canonical = (value: unknown) => canonicalJson(value);

function sameClip(a: TimelineClip | null | undefined, b: TimelineClip | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  return canonical(a) === canonical(b);
}

/** Swap adjacent timeline windows without changing their combined range or either clip's duration. */
function swapAdjacent(clips: TimelineClip[], firstIndex: number, secondIndex: number): TimelineClip[] {
  const leftIndex = Math.min(firstIndex, secondIndex);
  if (Math.abs(firstIndex - secondIndex) !== 1) {
    throw new TimelineOperationRefused("a one-position move must swap adjacent clips");
  }
  const left = clips[leftIndex]!;
  const right = clips[leftIndex + 1]!;
  const gapFrames = right.startFrame - clipEnd(left);
  if (gapFrames < 0) throw new TimelineOperationRefused(`clips ${left.id} and ${right.id} overlap`);
  const swapped = [...clips];
  swapped[leftIndex] = { ...right, startFrame: left.startFrame };
  swapped[leftIndex + 1] = {
    ...left,
    startFrame: left.startFrame + right.durationFrames + gapFrames,
  };
  return swapped;
}

// ---------------------------------------------------------------------------
// Applying commands (R-21, R-22): pure, all-or-nothing
// ---------------------------------------------------------------------------

/**
 * How many frames a clip's source can supply from its first frame, when that is known (SPEC-038
 * R-10, SPEC-013 R-5a). Unknown is `undefined` — not measured, never zero — and bounds nothing.
 * Counted at the clip's own speed, as its in-point and length are (SPEC-037 R-37).
 */
export type SourceLengthFrames = (clip: TimelineClip) => number | undefined;

interface Working {
  timeline: ProductionTimeline;
  reviewedConform?: boolean;
  sources?: { production: ProductionBundle; artifacts: readonly ArtifactSidecar[] };
  tracks: TimelineTrack[];
  mix: MixSettings;
  /** Undefined while the film has none, as the record's absent field is. */
  pictureLook: TimelinePictureLook | undefined;
  /** Undefined while the film has no bars, the same way. */
  letterbox: TimelineLetterbox | undefined;
  library: TimelineLibraryItem[];
  sourceLength: SourceLengthFrames;
  /** Every clip touched so far, keyed by id, with the state it had before the first touch. */
  touched: Map<TimelineClipId, { trackId: TimelineTrackId; before: TimelineClip | null }>;
  /** Every track whose properties or existence changed, with what it was before the first touch. */
  touchedTracks: Map<TimelineTrackId, { kind: TimelineTrackKind; before: TimelineTrackProps | null }>;
  touchedCues: Map<SubtitleCueId, { trackId: TimelineTrackId; before: SubtitleCue | null }>;
  effectProtection: EffectProtectionRule[];
  transitions: Crossfade[];
  effectAuthority: "human" | "suggestion";
}

/** A lineage is one continuous simulation; segments may differ in authored settings, not seed. */
function effectStructureProblems(effects: readonly EffectClip[]): string[] {
  const problems: string[] = [];
  const groups = new Map<string, EffectClip[]>();
  for (const effect of effects) groups.set(effect.lineageId, [...(groups.get(effect.lineageId) ?? []), effect]);
  for (const [lineage, segments] of groups) {
    const sorted = [...segments].sort((a, b) => a.startFrame - b.startFrame);
    for (let index = 1; index < sorted.length; index++) {
      const previous = sorted[index - 1]!, next = sorted[index]!;
      if (previous.startFrame + previous.durationFrames > next.startFrame) problems.push(`effect lineage ${lineage} has overlapping segments`);
      if (previous.seed !== next.seed) problems.push(`effect lineage ${lineage} must retain its seed`);
    }
  }
  return problems;
}

const allEffects = (tracks: readonly TimelineTrack[]): EffectClip[] => tracks.flatMap(track => track.effects ?? []);

/** The persisted compatibility boundary includes Undo/Redo, even after the last effect is removed. */
export function timelineCarriesEffects(timeline: ProductionTimeline): boolean {
  return timeline.tracks.some(track => track.kind === "effect" || track.effects !== undefined) || timeline.effectProtection !== undefined ||
    [...timeline.history.undo, ...timeline.history.redo].some(entry => entry.kind === "change" &&
      (entry.effectClips !== undefined || entry.effectProtection !== undefined || entry.tracks.some(track => track.kind === "effect")));
}

function validateEffectBindings(working: Working, effect: EffectClip, choices: { target?: boolean; audio?: boolean }): void {
  if (choices.target) {
    const target = effect.target;
    if (target.kind === "picture-track" && !working.tracks.some(track => track.id === target.trackId && track.kind === "picture")) throw new TimelineOperationRefused("choose a Picture track in this production");
    if (target.kind === "visual-clip" && !working.tracks.some(track => track.kind === "picture" && track.clips.some(clip => clip.id === target.clipId))) throw new TimelineOperationRefused("choose a visual clip in this production");
  }
  if (choices.audio && effect.audioInput) {
    const input = effect.audioInput;
    if (input.kind === "audio-track" && !working.tracks.some(track => track.id === input.trackId && AUDIO_TRACK_KINDS.has(track.kind))) throw new TimelineOperationRefused("choose an audio track in this production");
    if (input.kind === "audio-clip" && !working.tracks.some(track => AUDIO_TRACK_KINDS.has(track.kind) && track.clips.some(clip => clip.id === input.clipId))) throw new TimelineOperationRefused("choose an audio clip in this production");
    if (input.kind === "video-sound" && !working.tracks.some(track => track.kind === "picture" && track.clips.some(clip => clip.id === input.clipId))) throw new TimelineOperationRefused("choose a visual video clip in this production");
  }
}

function applyEffectCommand(working: Working, command: EffectCommand): void {
  const parsed = EffectCommandSchema.parse(command);
  if (parsed.kind === "effect-protect") {
    if (working.effectAuthority !== "human") throw new TimelineOperationRefused("protection changes require an explicit human editor action");
    if (working.effectProtection.some(rule => rule.id === parsed.rule.id)) throw new TimelineOperationRefused("protection rule already exists; release it explicitly before replacing it");
    working.effectProtection = [...working.effectProtection, captureEffectProtectionRule(parsed.rule, allEffects(working.tracks), nextRevision(working.timeline))];
    return;
  }
  if (parsed.kind === "effect-release") {
    if (working.effectAuthority !== "human") throw new TimelineOperationRefused("Release requires an explicit human editor action");
    if (!working.effectProtection.some(rule => rule.id === parsed.ruleId)) throw new TimelineOperationRefused("protection rule is no longer present");
    working.effectProtection = working.effectProtection.filter(rule => rule.id !== parsed.ruleId);
    return;
  }
  const ensureNew = (id: string): void => {
    if (working.tracks.some(track => track.clips.some(clip => clip.id === id) || (track.effects ?? []).some(effect => effect.id === id))) throw new TimelineOperationRefused(`clip id ${id} is already on the timeline`);
  };
  if (parsed.kind === "effect-create") {
    ensureNew(parsed.effect.id);
    const track = working.tracks.find(item => item.id === parsed.trackId);
    if (!track || track.kind !== "effect") throw new TimelineOperationRefused("an effect must be created on an effect track");
    if (allEffects(working.tracks).some(effect => effect.lineageId === parsed.effect.lineageId)) throw new TimelineOperationRefused("a new effect must have a new lineage; use split to retain lineage");
    validateEffectBindings(working, parsed.effect, { target: true, audio: true });
    working.tracks = working.tracks.map(item => item.id === track.id ? { ...item, effects: [...(item.effects ?? []), parsed.effect].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) } : item);
    return;
  }
  const track = working.tracks.find(item => (item.effects ?? []).some(effect => effect.id === parsed.clipId));
  const effect = track?.effects?.find(item => item.id === parsed.clipId);
  if (!track || !effect) throw new TimelineOperationRefused(`effect ${parsed.clipId} is not on the timeline`);
  let replacements: EffectClip[];
  switch (parsed.kind) {
    case "effect-patch": {
      const next = patchEffect(effect, parsed.patch);
      validateEffectBindings(working, next, { target: parsed.patch.target !== undefined, audio: parsed.patch.audioInput !== undefined });
      replacements = [next];
      break;
    }
    case "effect-move": replacements = [moveEffect(effect, parsed.startFrame)]; break;
    case "effect-trim": replacements = [trimEffect(effect, parsed.edge, parsed.deltaFrames)]; break;
    case "effect-reorder": replacements = [{ ...effect, order: parsed.order }]; break;
    case "effect-remove": replacements = []; break;
    case "effect-split": {
      ensureNew(parsed.newClipId);
      const end = effect.startFrame + effect.durationFrames;
      if (parsed.atFrame <= effect.startFrame || parsed.atFrame >= end) throw new TimelineOperationRefused("split must be inside the effect interval");
      replacements = [{ ...effect, durationFrames: parsed.atFrame - effect.startFrame }, { ...effect, id: parsed.newClipId, startFrame: parsed.atFrame, durationFrames: end - parsed.atFrame }];
      break;
    }
    case "effect-duplicate": {
      ensureNew(parsed.newClipId);
      if (allEffects(working.tracks).some(item => item.lineageId === parsed.newLineageId)) throw new TimelineOperationRefused("duplicate needs a new lineage");
      if (parsed.seed === effect.seed) throw new TimelineOperationRefused("duplicate needs a new seed");
      replacements = [effect, duplicateEffect(effect, parsed)];
      break;
    }
  }
  working.tracks = working.tracks.map(item => item.id === track.id ? { ...item, effects: [...item.effects!.filter(item => item.id !== effect.id), ...replacements].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) } : item);
  if (parsed.kind === "effect-patch" && parsed.patch.seed !== undefined) {
    // Split segments share one simulation. Human and Arke Pattern edits update it atomically;
    // the coherent-segment protection check below still checks every affected passage.
    const seed = parsed.patch.seed;
    working.tracks = working.tracks.map(item => !item.effects?.some(value => value.lineageId === effect.lineageId) ? item : {
      ...item, effects: item.effects.map(value => value.lineageId === effect.lineageId ? { ...value, seed } : value),
    });
  }
  if (parsed.kind === "effect-duplicate") {
    let index = 0;
    const duplicated = duplicateEffectProtectionRules(working.effectProtection, effect.lineageId, parsed.newLineageId, parsed.startFrame - effect.startFrame, allEffects(working.tracks), nextRevision(working.timeline), () => `pr_${parsed.newClipId.slice(3)}-${index++}`);
    working.effectProtection = [...working.effectProtection, ...duplicated];
  }
}

function touchCue(working: Working, trackId: TimelineTrackId, cueId: SubtitleCueId, before: SubtitleCue | null): void {
  const touched = working.touchedCues.get(cueId);
  // One track per cue id per entry, for the reason clips have it (round eight).
  if (touched !== undefined && touched.trackId !== trackId) {
    throw new TimelineOperationRefused(`subtitle ${cueId} was on ${touched.trackId} earlier in this batch and cannot reappear on ${trackId}`);
  }
  if (touched === undefined) working.touchedCues.set(cueId, { trackId, before });
}

function findCue(working: Working, cueId: SubtitleCueId): { track: TimelineTrack; cue: SubtitleCue } {
  const matches = working.tracks.filter((track) => (track.cues ?? []).some((cue) => cue.id === cueId));
  if (matches.length !== 1) throw new TimelineOperationRefused(`timeline does not contain exactly one subtitle ${cueId}`);
  const track = matches[0]!;
  return { track, cue: track.cues!.find((cue) => cue.id === cueId)! };
}

function subtitleTrack(working: Working, trackId: TimelineTrackId): TimelineTrack {
  const track = working.tracks.find((candidate) => candidate.id === trackId);
  if (track === undefined) throw new TimelineOperationRefused(`track ${trackId} is not on the timeline`);
  if (track.kind !== "subtitle") throw new TimelineOperationRefused(`${track.name} is not a Subtitle track`);
  return track;
}

/** Replace a Subtitle track's cues, refusing overlap and inverted ranges by name (R-22, R-26). */
function replaceTrackCues(working: Working, trackId: TimelineTrackId, cues: SubtitleCue[]): void {
  for (const cue of cues) {
    if (cue.endFrame <= cue.startFrame) throw new TimelineOperationRefused(`subtitle ${cue.id} must end after it starts`);
    if (!Number.isSafeInteger(cue.endFrame)) throw new TimelineOperationRefused(`subtitle ${cue.id} would overflow the frame clock`);
  }
  const ids = new Set<string>();
  for (const cue of cues) {
    if (ids.has(cue.id)) throw new TimelineOperationRefused(`subtitle id ${cue.id} appears twice`);
    ids.add(cue.id);
  }
  const overlaps = cueOverlaps(cues);
  if (overlaps.length > 0) throw new TimelineOperationRefused(overlaps[0]!);
  working.tracks = working.tracks.map((track) => (track.id === trackId ? { ...track, cues: orderedCues(cues) } : track));
}

function assertNewCueId(working: Working, cueId: SubtitleCueId): void {
  if (working.tracks.some((track) => (track.cues ?? []).some((cue) => cue.id === cueId))) {
    throw new TimelineOperationRefused(`subtitle id ${cueId} is already on the timeline`);
  }
  SubtitleCueIdSchema.parse(cueId);
}

function touchTrack(working: Working, track: Pick<TimelineTrack, "id" | "kind">, before: TimelineTrackProps | null): void {
  const touched = working.touchedTracks.get(track.id);
  // A history entry records one kind per track id. A batch that removed a Music track and added
  // a Picture track under the same id would replay its undo onto the wrong kind, so the id is
  // refused rather than recorded half-right (round three).
  if (touched !== undefined && touched.kind !== track.kind) {
    throw new TimelineOperationRefused(`track ${track.id} was a ${touched.kind} track earlier in this batch and cannot return as ${track.kind}`);
  }
  if (touched === undefined) working.touchedTracks.set(track.id, { kind: track.kind, before });
}

/**
 * The base Picture track composites under every other Picture track (SPEC-038 R-8), whatever
 * the saved order says — so the saved order is not allowed to say otherwise (round seven).
 */
function assertBaseBelowOverlays(tracks: readonly TimelineTrack[]): void {
  const base = tracks.find((track) => track.id === PICTURE_TRACK_ID);
  if (base === undefined) return;
  const under = tracks.find((track) => track.kind === "picture" && track.id !== PICTURE_TRACK_ID && track.order < base.order);
  if (under !== undefined) throw new TimelineOperationRefused(`the base Picture track stays below every other Picture track; ${under.name} would sit under it`);
}

function findClip(working: Working, clipId: TimelineClipId): { track: TimelineTrack; clip: TimelineClip; ordered: TimelineClip[]; index: number } {
  const matches = working.tracks.filter((track) => track.clips.some((clip) => clip.id === clipId));
  if (matches.length !== 1) throw new TimelineOperationRefused(`timeline does not contain exactly one clip ${clipId}`);
  const track = matches[0]!;
  const ordered = orderedTrackClips(track);
  const index = ordered.findIndex((clip) => clip.id === clipId);
  return { track, clip: ordered[index]!, ordered, index };
}

function touch(working: Working, trackId: TimelineTrackId, clipId: TimelineClipId, before: TimelineClip | null): void {
  const touched = working.touched.get(clipId);
  // One track per clip id per entry: a batch that deleted a clip here and placed the same id
  // there would record only the deletion, and its Undo would restore a clip whose id is already
  // live on the other track (round six). Moving between tracks is its own batch.
  if (touched !== undefined && touched.trackId !== trackId) {
    throw new TimelineOperationRefused(`clip ${clipId} was on ${touched.trackId} earlier in this batch and cannot reappear on ${trackId}`);
  }
  if (touched === undefined) working.touched.set(clipId, { trackId, before });
}

/**
 * Each anchored sound goes where its picture's frame went (SPEC-043 R-23 – R-26), once a command has
 * done its own work: the picture is the authority over its sounds, except where the command was
 * about the sound itself. Run once per command a person or Arke sends, against the tracks before
 * it, so a compound command (a room laid, a take detached) is followed once, as a whole.
 */
function followPictures(working: Working, before: readonly TimelineTrack[], command: TimelineClipCommand): void {
  // A film with no anchored sound, which is every film made before this, pays nothing for it.
  if (!working.tracks.some(track => track.clips.some(clip => clip.anchor !== undefined))) return;
  const pictures = (tracks: readonly TimelineTrack[]) => new Map(tracks.filter(track => track.kind === "picture").flatMap(track => track.clips.map(clip => [clip.id, clip] as const)));
  const now = pictures(working.tracks), was = pictures(before);
  const soundsBefore = new Map<string, TimelineClip>(before.filter(track => AUDIO_TRACK_KINDS.has(track.kind)).flatMap(track => track.clips.map(clip => [clip.id, clip] as const)));
  // A sound the command was about, or one it made (a duplicate, a split's right half, a placement), keeps where it was put.
  const named = new Set<string>(["clipId" in command ? command.clipId : undefined, "newClipId" in command ? command.newClipId : undefined].filter((id): id is string => typeof id === "string"));
  // An edit of a sound moves only sounds: a swap or a reorder on an audio track moves its neighbour too, and
  // every sound it moved is where the person put it (codex on PR 3696).
  const target = "clipId" in command ? command.clipId : undefined, soundEdit = typeof target === "string" && soundsBefore.has(target);
  const split = command.kind === "split" && now.has(command.newClipId) ? { left: command.clipId, right: now.get(command.newClipId)! } : null;
  const changed = new Map<TimelineTrackId, Map<TimelineClipId, TimelineClip | null>>();
  for (const track of working.tracks) {
    if (!AUDIO_TRACK_KINDS.has(track.kind)) continue;
    for (const clip of track.clips) {
      if (clip.anchor === undefined) continue;
      let anchor = clip.anchor;
      const set = (next: TimelineClip | null) => { const row = changed.get(track.id) ?? new Map(); row.set(clip.id, next); changed.set(track.id, row); };
      const picture = now.get(anchor.clipId);
      if (picture === undefined) {
        // Its picture went: the sound goes with it (R-25). An anchor to a picture this edit did not
        // remove names nothing a person can see, and is let go rather than left to be read.
        if (was.has(anchor.clipId)) { set(null); continue; }
        const { anchor: _gone, ...free } = clip;
        set(free);
        continue;
      }
      let held = picture;
      // A split keeps the sound with the half its first frame plays in (R-25).
      if (split !== null && anchor.clipId === split.left && clip.startFrame >= split.right.startFrame) held = split.right;
      const footage = was.get(anchor.clipId);
      // A trim of the picture moves nothing it holds (R-24). For footage the frame arithmetic already
      // says so; a title has no footage, its in-point is always 0, so a trimmed head would carry its
      // sounds by the trim (codex on PR 3696). Held where they stand, they stay for both.
      const trimmed = command.kind === "trim" && command.clipId === anchor.clipId;
      const earlier = soundsBefore.get(clip.id);
      const moved = soundEdit && earlier?.startFrame !== clip.startFrame;
      // A sound whose own head the edit cut (a ripple that takes out the frames it starts in) starts
      // later in its own file: it keeps what the edit did, held where it now stands (codex on PR 3696).
      const cut = earlier !== undefined && earlier.sourceInFrames !== clip.sourceInFrames;
      const again = named.has(clip.id) || earlier === undefined || moved || cut || trimmed || held !== picture || (footage !== undefined && anchorFootageChanged(footage, picture));
      if (again) {
        // Held where it stands, to whatever of its picture now plays there (R-24, R-26).
        anchor = { clipId: held.id, atFrame: anchorFootageFrame(held, clip.startFrame) };
        if (anchor.clipId !== clip.anchor.clipId || anchor.atFrame !== clip.anchor.atFrame) set({ ...clip, anchor });
        continue;
      }
      const startFrame = anchorFilmFrame(picture, anchor.atFrame);
      if (startFrame === clip.startFrame) continue;
      if (startFrame < 0) throw new TimelineOperationRefused(`${clip.source.label} follows ${picture.id} and would start before the film`);
      set({ ...clip, startFrame });
    }
  }
  for (const [trackId, rows] of changed) {
    const track = working.tracks.find(candidate => candidate.id === trackId)!;
    for (const clip of track.clips) if (rows.has(clip.id)) touch(working, trackId, clip.id, clip);
    const next = track.clips.flatMap(clip => rows.has(clip.id) ? (rows.get(clip.id) === null ? [] : [rows.get(clip.id)!]) : [clip]);
    // Refused by name: a sound carried onto another would otherwise be refused as two clip ids that overlap (R-26).
    const ordered = orderedTrackClips({ clips: next });
    for (let index = 1; index < ordered.length; index++) {
      const previous = ordered[index - 1]!, clip = ordered[index]!;
      if (clip.startFrame >= clipEnd(previous)) continue;
      const moved = rows.has(clip.id) ? clip : previous, other = moved === clip ? previous : clip;
      throw new TimelineOperationRefused(`${moved.source.label} follows its picture and would land on ${other.source.label} on ${track.name}`);
    }
    replaceTrackClips(working, trackId, next);
  }
}

function replaceTrackClips(working: Working, trackId: TimelineTrackId, clips: TimelineClip[]): void {
  const track = working.tracks.find((candidate) => candidate.id === trackId);
  if (track === undefined) throw new TimelineOperationRefused(`track ${trackId} is not on the timeline`);
  for (const clip of clips) {
    // The kind of thing before the shape of the window: a shot on a Music track is refused as
    // that, not as an overlap with whatever the track already held.
    const problem = sourceProblem(track.kind, clip);
    if (problem !== null) throw new TimelineOperationRefused(problem);
    if (clip.startFrame < 0 || clip.durationFrames < 1 || clip.sourceInFrames < 0) {
      throw new TimelineOperationRefused(`${clip.id} would leave the frame clock`);
    }
    if (!Number.isSafeInteger(clipEnd(clip))) throw new TimelineOperationRefused(`${clip.id} would overflow the frame clock`);
  }
  const overlaps = trackOverlaps(orderedTrackClips({ clips }));
  if (overlaps.length > 0) throw new TimelineOperationRefused(overlaps[0]!);
  // Stored in play order so the file a person opens reads the way the track plays.
  const sorted = orderedTrackClips({ clips });
  // Filling the remembered tail clears endFrame. That property change belongs to the same
  // history entry as the placement, so Undo can restore the hole before replaying older entries.
  if (track.endFrame !== undefined && track.endFrame <= trackEndFrame({ clips: sorted }) && !working.touchedTracks.has(trackId)) {
    working.touchedTracks.set(trackId, { kind: track.kind, before: trackProps(track) });
  }
  working.tracks = working.tracks.map((candidate) => {
    if (candidate.id !== trackId) return candidate;
    const { endFrame, ...rest } = candidate;
    // A remembered end that no longer reaches past the clips says nothing, and is not written.
    return endFrame !== undefined && endFrame > trackEndFrame({ clips: sorted }) ? { ...rest, endFrame, clips: sorted } : { ...rest, clips: sorted };
  });
}

function assertNewClipId(working: Working, newClipId: TimelineClipId): void {
  if (working.tracks.some((track) => track.clips.some((clip) => clip.id === newClipId) || (track.effects ?? []).some(effect => effect.id === newClipId))) {
    throw new TimelineOperationRefused(`clip id ${newClipId} is already on the timeline`);
  }
  TimelineClipIdSchema.parse(newClipId);
}

/**
 * Re-lay a sequence after a reorder, keeping every hole where it was in the sequence (R-3, R-21).
 *
 * A hole belongs to its slot rather than to a clip: the empty second before the third clip stays
 * before whichever clip is third after the move. That is the same rule the adjacent swap follows,
 * and it is what stops a reorder from silently closing or opening timeline space.
 */
function relayPreservingHoles(before: readonly TimelineClip[], reordered: readonly TimelineClip[]): TimelineClip[] {
  const holes = before.map((clip, index) => clip.startFrame - (index === 0 ? 0 : clipEnd(before[index - 1]!)));
  let cursor = 0;
  return reordered.map((clip, index) => {
    const startFrame = cursor + (holes[index] ?? 0);
    cursor = startFrame + clip.durationFrames;
    return { ...clip, startFrame };
  });
}

/**
 * What a ripple does to one thing on the timeline, from `start` to `end` (design turn 293d). From
 * `at` on, everything moves by `delta`. Moving earlier takes the frames from `at + delta` to `at`
 * out of the film, the way a trim takes them out of a shot: what lay wholly in them goes, what
 * started in them loses its head, and what ran into them loses its tail, so a scene's room bed
 * ends where its scene now does. Moving later opens room, and what runs across `at` stays.
 */
type RippleFate = { kind: "keep" } | { kind: "move" } | { kind: "drop" } | { kind: "head" | "tail"; frames: number };

function rippleFate(start: number, end: number, at: number, delta: number): RippleFate {
  if (start >= at) return { kind: "move" };
  const from = at + delta;
  if (delta > 0 || end <= from) return { kind: "keep" };
  if (start >= from) return end <= at ? { kind: "drop" } : { kind: "head", frames: at - start };
  return { kind: "tail", frames: Math.min(end, at) - from };
}

/**
 * An edit to the base Picture track as a scene open in the Cut makes it (design turn 293d): a
 * trim or a ripple delete of one of its clips moves the film after the edge with it, on every
 * track, so the scenes after it keep their sound and words and only their place changes. The
 * ripple goes first when the edit needs room, after it when the edit gives frames back. Anything
 * else, and any batch of more than one command, is returned as it came.
 */
export function rippledEdit(timeline: Pick<ProductionTimeline, "tracks">, commands: readonly TimelineClipCommand[]): TimelineClipCommand[] {
  const command = commands.length === 1 ? commands[0]! : null;
  if (command === null || (command.kind !== "trim" && command.kind !== "ripple-delete")) return [...commands];
  const clip = basePictureTrack(timeline)?.clips.find((candidate) => candidate.id === command.clipId);
  if (clip === undefined) return [...commands];
  const start = clip.startFrame, end = clipEnd(clip);
  if (command.kind === "ripple-delete") return [{ kind: "delete", clipId: clip.id }, { kind: "ripple", atFrame: end, deltaFrames: start - end }];
  const delta = command.deltaFrames;
  if (command.edge === "end") {
    return delta < 0 ? [command, { kind: "ripple", atFrame: end, deltaFrames: delta }] : [{ kind: "ripple", atFrame: end, deltaFrames: delta }, command];
  }
  // A head trim keeps the clip's first frame where it was: what it loses or gains is taken from or given to everything after.
  return delta > 0 ? [command, { kind: "ripple", atFrame: start + delta, deltaFrames: -delta }] : [{ kind: "ripple", atFrame: start, deltaFrames: -delta }, command];
}

function applyRipple(working: Working, at: number, delta: number): void {
  if (at + delta < 0) throw new TimelineOperationRefused("the film cannot move before its first frame");
  const from = at + delta;
  // What the ripple does to each clip, read before any is changed: an effect's beat corrections follow the clip they are set on.
  const clipFates = new Map(working.tracks.flatMap((track) => track.clips.map((clip) => [clip.id as string, rippleFate(clip.startFrame, clipEnd(clip), at, delta)] as const)));
  // The tracks as they stood: each is replaced below, never changed in place.
  for (const track of working.tracks) {
    const clips: TimelineClip[] = [];
    let clipsChanged = false;
    for (const clip of track.clips) {
      const fate = rippleFate(clip.startFrame, clipEnd(clip), at, delta);
      if (fate.kind === "keep") { clips.push(clip); continue; }
      clipsChanged = true;
      touch(working, track.id, clip.id, clip);
      if (fate.kind === "drop") continue;
      if (fate.kind === "move") { clips.push({ ...clip, startFrame: clip.startFrame + delta }); continue; }
      // Text has no source to be partway into, so its in-point stays 0, as a trim leaves it (SPEC-065 R-2).
      const text = clip.source.kind === "text";
      clips.push(fate.kind === "head"
        ? { ...clip, startFrame: from, durationFrames: clip.durationFrames - fate.frames, sourceInFrames: text ? 0 : trimmedSourceIn(clip, "start", fate.frames) }
        : { ...clip, durationFrames: clip.durationFrames - fate.frames, sourceInFrames: text ? 0 : trimmedSourceIn(clip, "end", -fate.frames) });
    }
    // A track remembers a hole at its tail (R-21); the hole moves with what is after the frame.
    const endFrame = track.endFrame === undefined ? undefined
      : track.endFrame >= at ? track.endFrame + delta : delta < 0 && track.endFrame > from ? from : track.endFrame;
    /*
     * A ride and an effect are moved whole or not at all. A ride's ramps and an effect's
     * simulation are drawn across their whole length, so cutting frames out of one would change
     * what it does where it is kept; the person takes those apart first.
     */
    let rides = track.rides;
    if (rides !== undefined) {
      rides = rides.map((ride) => {
        const fate = rippleFate(ride.startFrame, ride.startFrame + ride.durationFrames, at, delta);
        if (fate.kind === "keep") return ride;
        if (fate.kind !== "move") throw new TimelineOperationRefused(`a ride on ${track.name} runs into the frames this takes out; move or remove the ride first`);
        return { ...ride, startFrame: ride.startFrame + delta };
      });
    }
    let effects = track.effects;
    if (effects !== undefined) {
      effects = effects.map((effect) => {
        const fate = rippleFate(effect.startFrame, effect.startFrame + effect.durationFrames, at, delta);
        if (fate.kind !== "keep" && fate.kind !== "move") throw new TimelineOperationRefused(`an effect on ${track.name} runs into the frames this takes out; move or remove the effect first`);
        /*
         * An effect's beat corrections are on the film's sound clock, which a move of the effect
         * alone leaves where it was (`moveEffect`). A ripple moves the sound too, so a correction
         * moves with the sound it was set on, and one on frames taken out goes with them (codex
         * on PR 3532). An effect that hears one clip follows that clip, moved or left whole; one
         * that hears a track or the mix hears whatever plays at each frame.
         */
        const input = effect.audioInput;
        const heard = input?.kind === "audio-clip" || input?.kind === "video-sound" ? clipFates.get(input.clipId) : undefined;
        const cueOverrides = effect.cueOverrides.flatMap((cue) => {
          if (heard?.kind === "keep") return [cue];
          if (heard?.kind === "move") return [{ ...cue, frame: cue.frame + delta }];
          const cueFate = rippleFate(cue.frame, cue.frame + cue.durationFrames, at, delta);
          return cueFate.kind === "keep" ? [cue] : cueFate.kind === "move" ? [{ ...cue, frame: cue.frame + delta }] : [];
        });
        const retimed = cueOverrides.some((cue, index) => cue !== effect.cueOverrides[index]) || cueOverrides.length !== effect.cueOverrides.length;
        const placed = fate.kind === "move" ? moveEffect(effect, effect.startFrame + delta) : effect;
        return retimed ? EffectClipSchema.parse({ ...placed, cueOverrides }) : placed;
      });
    }
    // A remembered end that no longer reaches past the clips says nothing, and is not written.
    const kept = endFrame !== undefined && endFrame > trackEndFrame({ clips }) ? endFrame : undefined;
    if (kept !== track.endFrame || rides !== track.rides) {
      touchTrack(working, track, trackProps(track));
      working.tracks = working.tracks.map((candidate) => {
        if (candidate.id !== track.id) return candidate;
        const { endFrame: _end, rides: _rides, ...rest } = candidate;
        return { ...rest, ...(kept !== undefined ? { endFrame: kept } : {}), ...(rides !== undefined ? { rides } : {}) };
      });
    }
    if (effects !== track.effects) working.tracks = working.tracks.map((candidate) => (candidate.id === track.id ? { ...candidate, effects: effects! } : candidate));
    if (clipsChanged) replaceTrackClips(working, track.id, clips);
    if (track.cues !== undefined && track.cues.length > 0) {
      const cues: SubtitleCue[] = [];
      let cuesChanged = false;
      for (const cue of track.cues) {
        const fate = rippleFate(cue.startFrame, cue.endFrame, at, delta);
        if (fate.kind === "keep") { cues.push(cue); continue; }
        cuesChanged = true;
        touchCue(working, track.id, cue.id, cue);
        if (fate.kind === "drop") continue;
        cues.push(fate.kind === "move" ? { ...cue, startFrame: cue.startFrame + delta, endFrame: cue.endFrame + delta }
          : fate.kind === "head" ? { ...cue, startFrame: from, endFrame: cue.endFrame + delta }
          : { ...cue, endFrame: cue.endFrame - fate.frames });
      }
      if (cuesChanged) replaceTrackCues(working, track.id, cues);
    }
  }
}

function applyClipCommand(working: Working, command: TimelineClipCommand): void {
  if (isPictureAppearanceCommand(command)) {
    try {
      const next = applyPictureAppearanceCommand(working.tracks, command, working.effectAuthority);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isPictureMotionCommand(command)) {
    try {
      const next = applyPictureMotionCommand(working.tracks, command, working.sources ? clip => transitionStill(clip, working.sources!.artifacts) : undefined);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isPictureReframeCommand(command)) {
    try {
      // A window or a mirror the clip already has comes back as the same clip and writes no revision (SPEC-038 R-70).
      const next = applyPictureReframeCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isSoundFadeCommand(command)) {
    try {
      // A value already held comes back as the same clip, touches nothing and writes no revision (SPEC-038 R-40).
      const next = applySoundFadeCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isSoundGateCommand(command)) {
    try {
      // A gate already held comes back as the same clip, touches nothing and writes no revision (SPEC-038 R-58).
      const next = applySoundGateCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isSoundAnchorCommand(command)) {
    const { track, clip, ordered } = findClip(working, command.clipId);
    const problem = soundAnchorProblem(track.kind, clip);
    if (problem !== null) throw new TimelineOperationRefused(problem);
    let next: TimelineClip;
    if (command.to === null) {
      if (clip.anchor === undefined) return;
      const { anchor: _was, ...rest } = clip;
      next = rest;
    } else {
      const picture = findClip(working, command.to);
      if (picture.track.kind !== "picture") throw new TimelineOperationRefused("A sound follows a clip on a Picture track");
      // Held to the footage frame under its first frame now: anchoring moves nothing (R-23).
      const anchor = { clipId: command.to, atFrame: anchorFootageFrame(picture.clip, clip.startFrame) };
      if (clip.anchor?.clipId === anchor.clipId && clip.anchor.atFrame === anchor.atFrame) return;
      next = { ...clip, anchor };
    }
    touch(working, track.id, clip.id, clip);
    replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id ? next : candidate));
    return;
  }
  if (isClipLoopCommand(command)) {
    try {
      /*
       * A loop comes round at its file's measured end (R-105): a file never measured has no end to
       * come round at. Asked only of a clip that could loop, so a still is told it is not a sound.
       */
      const track = command.loop ? working.tracks.find(row => row.clips.some(clip => clip.id === command.clipId)) : undefined;
      const source = track?.clips.find(clip => clip.id === command.clipId)?.source;
      const lengthSec = source?.kind === "artifact" ? working.sources?.artifacts.find(artifact => artifact.id === source.artifactId)?.mediaInfo?.durationSec : undefined;
      if (track !== undefined && source?.kind === "artifact" && clipLoopProblem(track.kind, track.clips.find(clip => clip.id === command.clipId)!) === null
        && working.sources !== undefined && !(lengthSec !== undefined && lengthSec > 0)) {
        throw new Error("This sound's length is not measured, so it cannot loop");
      }
      // A loop already held comes back as the same clip, touches nothing and writes no revision.
      const next = applyClipLoopCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isSoundTameCommand(command)) {
    try {
      // A tame already held comes back as the same clip, touches nothing and writes no revision (SPEC-038 R-86).
      const next = applySoundTameCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isSoundRideCommand(command)) {
    // A ride is the track's, so its before and after are the track's properties, and Undo puts them back (SPEC-038 R-83).
    const track = working.tracks.find((candidate) => candidate.id === command.trackId);
    let next: TimelineTrack[];
    try { next = applySoundRideCommand(working.tracks, command); }
    catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    if (track !== undefined) touchTrack(working, track, trackProps(track));
    working.tracks = next;
    return;
  }
  // Never applied as it is asked: the coordinator measures the clip, or every clip on the track, and applies the gain that
  // reaches the figure (R-59, R-89). A track measured carries its gains, set one after another as a person's gains are.
  if (isMatchLoudnessCommand(command)) {
    let steps: TimelineClipCommand[];
    try { steps = matchLoudnessSteps(working.tracks, command); }
    catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    for (const step of steps) applyClipCommand(working, step);
    return;
  }
  if (isLayRoomCommand(command)) {
    // A room is its tracks and its pieces, laid one step after another by the rules a hand-made batch is (SPEC-038 R-61): any step refused refuses the room.
    let steps: TimelineClipCommand[];
    try { steps = layRoomSteps(working.tracks, working.timeline.frameRate, command); }
    catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    for (const step of steps) applyClipCommand(working, step);
    return;
  }
  if (isTextSetCommand(command)) {
    try {
      // All of it or none: the command refuses before a clip is touched, and a clip that comes back
      // as it went in is not touched at all, so held values write no revision (SPEC-065 R-25).
      const next = applyTextSetCommand(working.tracks, command);
      for (const track of working.tracks) for (const clip of track.clips) {
        if (next.find(row => row.id === track.id)?.clips.find(row => row.id === clip.id) !== clip) touch(working, track.id, clip.id, clip);
      }
      // Its blends' keys move with it, so a retyped title keeps its crossfade (SPEC-065 R-25, SPEC-054 R-10).
      working.transitions = carryTextSourceKeys(working.tracks, next, working.transitions);
      working.tracks = next;
    } catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isTransitionCommand(command)) {
    try { working.transitions = applyTransitionCommand(working.tracks, working.transitions, command, working.effectAuthority,
      working.sources ? clip => transitionStill(clip, working.sources!.artifacts) : undefined); }
    catch (error) { throw new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  if (isEffectCommand(command)) {
    try { applyEffectCommand(working, command); }
    catch (error) { throw error instanceof TimelineOperationRefused ? error : new TimelineOperationRefused(error instanceof Error ? error.message : String(error)); }
    return;
  }
  switch (command.kind) {
    case "detach-audio": {
      if (!working.sources) throw new TimelineOperationRefused("Detaching audio requires current production sources");
      const current = { ...working.timeline, tracks: working.tracks, mix: working.mix, library: working.library };
      const { production, artifacts } = working.sources;
      for (const edit of detachAudioCommands(production, current, artifacts, command.clipId, command.newClipId, command.newTrack)) applyClipCommand(working, edit);
      return;
    }
    case "move-adjacent": {
      const { track, ordered, index } = findClip(working, command.clipId);
      const toIndex = index + (command.direction === "earlier" ? -1 : 1);
      if (toIndex < 0 || toIndex >= ordered.length) throw new TimelineOperationRefused(`${command.clipId} cannot move ${command.direction}`);
      const swapped = swapAdjacent(ordered, index, toIndex);
      for (const position of [index, toIndex]) touch(working, track.id, ordered[position]!.id, ordered[position]!);
      replaceTrackClips(working, track.id, swapped);
      return;
    }
    case "move-to-order": {
      const { track, clip, ordered, index } = findClip(working, command.clipId);
      if (command.index >= ordered.length) throw new TimelineOperationRefused(`${command.clipId} cannot move to position ${command.index + 1} of ${ordered.length}`);
      if (command.index === index) return;
      const without = ordered.filter((candidate) => candidate.id !== clip.id);
      without.splice(command.index, 0, clip);
      const relaid = relayPreservingHoles(ordered, without);
      // Every clip on the track is touched; the ones the re-lay left alone coalesce away below.
      for (const candidate of ordered) touch(working, track.id, candidate.id, candidate);
      replaceTrackClips(working, track.id, relaid);
      return;
    }
    case "move-to-frame": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (command.startFrame === clip.startFrame) return;
      const moved = { ...clip, startFrame: command.startFrame };
      const others = ordered.filter((candidate) => candidate.id !== clip.id);
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, [...others, moved]);
      return;
    }
    case "trim": {
      const { track, clip, ordered, index } = findClip(working, command.clipId);
      const delta = command.deltaFrames;
      // Backwards, the tail is where the source window starts, so the two edges trade places in
      // the source and keep them on the timeline (SPEC-037 R-39).
      const sourceIn = trimmedSourceIn(clip, command.edge, delta);
      // Asked of the sum, not of what is stored: a text clip's head extends no earlier than a still's at in-point 0.
      if (sourceIn < 0) throw new TimelineOperationRefused(`${clip.id} has no source before its first frame`);
      let next: TimelineClip;
      if (command.edge === "start") {
        next = {
          ...clip,
          startFrame: clip.startFrame + delta,
          durationFrames: clip.durationFrames - delta,
          // Text has no source to be partway into, so its in-point stays 0 wherever its head is cut (SPEC-065 R-2).
          sourceInFrames: clip.source.kind === "text" ? 0 : sourceIn,
        };
        const previous = ordered[index - 1];
        if (previous !== undefined && next.startFrame < clipEnd(previous)) {
          throw new TimelineOperationRefused(`${clip.id} cannot extend into ${previous.id}`);
        }
      } else {
        next = { ...clip, durationFrames: clip.durationFrames + delta, sourceInFrames: sourceIn };
        const following = ordered[index + 1];
        if (following !== undefined && clipEnd(next) > following.startFrame) {
          throw new TimelineOperationRefused(`${clip.id} cannot extend into ${following.id}`);
        }
      }
      // The edge that moves the far end of the source window: the tail forwards, the head backwards.
      if ((command.edge === "end") !== (clip.reverse === true)) {
        // A window that reaches past the measured source is an impossible range, not a held frame.
        const available = working.sourceLength(clip);
        if (available !== undefined && next.sourceInFrames + next.durationFrames > available) {
          throw new TimelineOperationRefused(`${clip.id} has only ${Math.max(0, available - next.sourceInFrames)} source frames from its in point`);
        }
      }
      if (next.durationFrames < 1) throw new TimelineOperationRefused(`${clip.id} must keep at least one frame`);
      if (next.startFrame < 0) throw new TimelineOperationRefused(`${clip.id} cannot start before the timeline`);
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map((candidate) => (candidate.id === clip.id ? next : candidate)));
      return;
    }
    case "split": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      assertNewClipId(working, command.newClipId);
      if (command.atFrame <= clip.startFrame || command.atFrame >= clipEnd(clip)) {
        throw new TimelineOperationRefused(`frame ${command.atFrame} is not inside ${clip.id}`);
      }
      const offset = command.atFrame - clip.startFrame;
      const visualIdentity = track.kind === "picture" ? { visualOriginId: clip.visualOriginId ?? clip.id } : {};
      // The right half of text starts at 0 as the left does: the words are whole on both (SPEC-065 R-2, R-14).
      // Backwards, the left half plays the later part of the window and the right the earlier (SPEC-037 R-39).
      const [leftIn, rightIn] = clip.source.kind === "text" ? [0, 0] : splitSourceIns(clip, offset);
      const left: TimelineClip = { ...clip, ...visualIdentity, durationFrames: offset, sourceInFrames: leftIn };
      const right: TimelineClip = {
        ...clip,
        ...visualIdentity,
        id: command.newClipId,
        startFrame: command.atFrame,
        durationFrames: clip.durationFrames - offset,
        sourceInFrames: rightIn,
      };
      // Each half keeps the fade at its own outer edge, picture or sound: the cut between them is hard.
      const [first, second] = splitSoundFade(...splitPictureFade(left, right));
      touch(working, track.id, clip.id, clip);
      touch(working, track.id, right.id, null);
      replaceTrackClips(working, track.id, [...ordered.map((candidate) => (candidate.id === clip.id ? first : candidate)), second]);
      return;
    }
    case "duplicate": {
      const { track, clip, ordered, index } = findClip(working, command.clipId);
      assertNewClipId(working, command.newClipId);
      const following = ordered[index + 1];
      const fitsAfter = following === undefined || following.startFrame - clipEnd(clip) >= clip.durationFrames;
      // Beside the original when the space is free, otherwise after everything: never a ripple.
      const startFrame = fitsAfter ? clipEnd(clip) : clipEnd(ordered[ordered.length - 1]!);
      const copy: TimelineClip = { ...clip, id: command.newClipId, startFrame, ...duplicatePictureAppearance(clip, command.newClipId, startFrame - clip.startFrame) };
      touch(working, track.id, copy.id, null);
      replaceTrackClips(working, track.id, [...ordered, copy]);
      return;
    }
    case "delete": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      touch(working, track.id, clip.id, clip);
      const remaining = ordered.filter((candidate) => candidate.id !== clip.id);
      // The hole a deleted last clip leaves has no clip after it to mark its far side, so the
      // track remembers where it reached (R-21): Delete is not Ripple delete at the end either.
      const end = trackEndFrame(track);
      if (end > trackEndFrame({ clips: remaining })) {
        touchTrack(working, track, trackProps(track));
        working.tracks = working.tracks.map((candidate) => (candidate.id === track.id ? { ...candidate, endFrame: end } : candidate));
      }
      replaceTrackClips(working, track.id, remaining);
      return;
    }
    case "ripple-delete": {
      const { track, clip, ordered, index } = findClip(working, command.clipId);
      touch(working, track.id, clip.id, clip);
      const shifted = ordered.filter((candidate) => candidate.id !== clip.id).map((candidate, position) => {
        if (position < index) return candidate;
        touch(working, track.id, candidate.id, candidate);
        return { ...candidate, startFrame: candidate.startFrame - clip.durationFrames };
      });
      if (track.endFrame !== undefined) {
        touchTrack(working, track, trackProps(track));
        const endFrame = Math.max(0, track.endFrame - clip.durationFrames);
        working.tracks = working.tracks.map((candidate) =>
          candidate.id === track.id ? { ...candidate, ...(endFrame > trackEndFrame({ clips: shifted }) ? { endFrame } : { endFrame: undefined }) } : candidate,
        );
      }
      replaceTrackClips(working, track.id, shifted);
      return;
    }
    case "ripple": {
      applyRipple(working, command.atFrame, command.deltaFrames);
      return;
    }
    case "place": {
      const track = working.tracks.find((candidate) => candidate.id === command.trackId);
      if (track === undefined) throw new TimelineOperationRefused(`track ${command.trackId} is not on the timeline`);
      assertNewClipId(working, command.clip.id);
      let placed = command.clip;
      if (placed.source.kind === "text") {
        // Before an audio track would give the clip a role: text on the wrong track is named, not a failed parse.
        if (track.kind !== "picture") throw new TimelineOperationRefused("Text belongs on a Picture track");
        // The words arrive as typed and are stored as a write keeps them: outer blank lines and
        // carriage returns gone, the label their first line whatever was sent (SPEC-065 R-4, R-6).
        const written = textSourceWritten(placed.source.text, placed.source.look);
        if (!written.ok) throw new TimelineOperationRefused(written.reason);
        // Laid over what was sent rather than in its place, so a field text does not have is still
        // there for the strict parse below to refuse, as the command's schema would (R-26).
        placed = { ...placed, source: { ...placed.source, ...written.source } };
        const problem = textClipProblem(placed);
        if (problem !== null) throw new TimelineOperationRefused(problem);
      }
      const clip = TimelineClipSchema.parse(AUDIO_TRACK_KINDS.has(track.kind)
        ? { ...placed, role: placed.role ?? placementAudioRole(track) } : placed);
      touch(working, track.id, clip.id, null);
      replaceTrackClips(working, track.id, [...track.clips, clip]);
      return;
    }
    case "keep-dialogue-start": {
      // R-14. Derive the lead-in from the picture starts. Only a measured return can also
      // move the far edge of an interior shot. Its caller checks the entire group and mix.
      if (working.effectAuthority !== "human") throw new TimelineOperationRefused("Keeping dialogue across a picture edit requires a human action.");
      const before = basePictureTrack(working.timeline)?.clips.find(item => item.id === command.clipId);
      if (before?.source.kind !== "shot") throw new TimelineOperationRefused("Choose a shot on Picture.");
      const shotId = before.source.shotId;
      const pictures = (tracks: TimelineTrack[]) => basePictureTrack({ tracks })?.clips.filter(item =>
        item.source.kind === "shot" && item.source.shotId === shotId) ?? [];
      const now = pictures(working.tracks), after = now[0];
      if (pictures(working.timeline.tracks).length !== 1 || now.length !== 1 || !after || before.id !== after.id ||
        before.startFrame === after.startFrame || (!working.reviewedConform && clipEnd(before) !== clipEnd(after))) {
        throw new TimelineOperationRefused("Move the start of one picture without changing its end.");
      }
      for (const track of working.tracks) {
        if (!AUDIO_TRACK_KINDS.has(track.kind)) continue;
        let changed = false;
        const clips = track.clips.map(clip => {
          if (clip.source.kind !== "performance" || clip.source.shotId !== shotId) return clip;
          if (working.touched.has(clip.id)) throw new TimelineOperationRefused("Review the changed dialogue before moving the picture.");
          touch(working, track.id, clip.id, clip);
          changed = true;
          return holdDialogueStart(clip, before.startFrame, after.startFrame, working.timeline.frameRate);
        });
        if (changed) replaceTrackClips(working, track.id, clips);
      }
      return;
    }
    case "choose-animatic-picture": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (track.kind !== "picture" || clip.source.kind !== "shot") throw new TimelineOperationRefused("Choose a shot on Picture");
      if (command.drawingId === null && (command.picture !== "blockout" || !clip.source.animaticBlockoutId ||
        clip.source.animaticBlockoutId === command.blockoutId)) {
        throw new TimelineOperationRefused("Choose a replacement blockout or add a drawing first");
      }
      const { animaticBlockoutId: _previous, finalStillId: _still, ...base } = clip.source;
      const source: typeof clip.source = base;
      if (command.picture === "blockout") {
        if (!command.blockoutId) throw new TimelineOperationRefused("Choose a current blockout");
        source.animaticBlockoutId = command.blockoutId;
      } else if (command.picture === "still") {
        const id = ArtifactIdSchema.safeParse(command.drawingId);
        if (!id.success) throw new TimelineOperationRefused("Choose a current drawing");
        source.finalStillId = id.data;
      }
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id
        ? { ...clip, source }
        : candidate));
      return;
    }
    case "set-performance-source": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (track.kind !== "picture" || clip.source.kind !== "shot") throw new TimelineOperationRefused("Performance playback belongs to a shot on the Picture track");
      if (command.sourceClipId !== null) {
        const source = findClip(working, command.sourceClipId);
        if (!AUDIO_TRACK_KINDS.has(source.track.kind) || source.clip.source.kind !== "artifact") throw new TimelineOperationRefused("Choose an audio artifact placed on an audio track");
        if (clip.startFrame < source.clip.startFrame || clipEnd(clip) > clipEnd(source.clip)) throw new TimelineOperationRefused("The soundtrack clip must cover the entire shot slot");
      }
      touch(working, track.id, clip.id, clip);
      const { performanceSourceClipId: _previous, ...rest } = clip;
      replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id
        ? { ...rest, ...(command.sourceClipId === null ? {} : { performanceSourceClipId: command.sourceClipId }) } : candidate));
      return;
    }
    case "set-clip-speed":
    case "set-clip-reverse": {
      const { track, clip, ordered, index } = findClip(working, command.clipId);
      const problem = clipSpeedProblem(track, clip, working.sources ? value => !transitionStill(value, working.sources!.artifacts) : undefined);
      if (problem !== null) throw new TimelineOperationRefused(problem);
      let next: TimelineClip;
      if (command.kind === "set-clip-reverse") {
        if (command.reverse === (clip.reverse === true)) return;
        next = reversedClip(clip, command.reverse);
      } else {
        const speed = Math.round(command.speed * 100) / 100;
        if (speed === (clip.speed ?? 1)) return;
        // The same stretch of source at the new speed (R-37): its length at that speed bounds it,
        // and it grows no further than the clip after it. Never a ripple.
        const following = ordered[index + 1];
        const available = working.sourceLength({ ...clip, speed });
        next = retimedClip(clip, speed, {
          ...(available !== undefined ? { available } : {}),
          ...(following !== undefined ? { room: following.startFrame - clip.startFrame } : {}),
        });
      }
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id ? next : candidate));
      return;
    }
    case "set-clip-audio": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (track.kind !== "picture") throw new TimelineOperationRefused("Only picture clips have embedded sound");
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id ? { ...candidate, audio: command.audio } : candidate));
      return;
    }
    case "set-clip-role": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (!AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused("Choose a clip on an audio track");
      if (clip.source.kind === "performance" && command.role !== "dialogue") throw new TimelineOperationRefused("Reviewed performances keep their Voice role");
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map(candidate => candidate.id === clip.id ? { ...candidate, role: command.role } : candidate));
      return;
    }
    case "set-clip-gain": {
      const { track, clip, ordered } = findClip(working, command.clipId);
      if (!AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused(`${clip.id} is on a ${track.kind} track, which has no gain`);
      touch(working, track.id, clip.id, clip);
      replaceTrackClips(working, track.id, ordered.map((candidate) => (candidate.id === clip.id ? { ...candidate, gainDb: command.gainDb } : candidate)));
      return;
    }
    case "set-track": {
      const track = working.tracks.find((candidate) => candidate.id === command.trackId);
      if (track === undefined) throw new TimelineOperationRefused(`track ${command.trackId} is not on the timeline`);
      if (command.solo !== undefined && !AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused(`${track.name} is not an audio track and cannot solo`);
      if (command.temporary !== undefined && !AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused("Only audio tracks can be temporary");
      if (command.defaultRole !== undefined && !AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused("Only audio tracks have a default role");
      if ((command.levelDb !== undefined || command.ducks !== undefined) && !AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused(`${track.name} is not an audio track and has no level`);
      if (command.language !== undefined && track.kind !== "subtitle") throw new TimelineOperationRefused(`${track.name} is not a Subtitle track and has no language`);
      if (command.order !== undefined && working.tracks.some((candidate) => candidate.id !== track.id && candidate.order === command.order)) {
        throw new TimelineOperationRefused(`another track already has order ${command.order}`);
      }
      touchTrack(working, track, trackProps(track));
      // 0 dB and "lowered under speech" are a track as it was made, so neither is written: a record holds only what differs (R-52, R-53).
      const { levelDb: wasLevel, ducks: wasDucks, temporary, ...plain } = track;
      const levelDb = command.levelDb ?? wasLevel, ducks = command.ducks === undefined ? wasDucks : command.ducks ? undefined : false;
      const next: TimelineTrack = {
        ...plain,
        ...(levelDb !== undefined && levelDb !== 0 ? { levelDb } : {}),
        ...(ducks === false ? { ducks } : {}),
        ...((command.temporary ?? temporary) ? { temporary: true as const } : {}),
        ...(command.name !== undefined ? { name: command.name } : {}),
        ...(command.defaultRole !== undefined ? { defaultRole: command.defaultRole } : {}),
        ...(command.muted !== undefined ? { muted: command.muted } : {}),
        ...(command.solo !== undefined ? { solo: command.solo } : {}),
        ...(command.order !== undefined ? { order: command.order } : {}),
        ...(command.language !== undefined ? { language: command.language } : {}),
      };
      working.tracks = working.tracks.map((candidate) => (candidate.id === track.id ? next : candidate));
      if (command.order !== undefined) assertBaseBelowOverlays(working.tracks);
      return;
    }
    case "add-track": {
      if (command.trackKind === "subtitle") throw new TimelineOperationRefused("a Subtitle track is added with its language");
      if (command.defaultRole !== undefined && !AUDIO_TRACK_KINDS.has(command.trackKind)) throw new TimelineOperationRefused("Only audio tracks have a default role");
      if (working.tracks.some((candidate) => candidate.id === command.trackId)) {
        throw new TimelineOperationRefused(`track ${command.trackId} is already on the timeline`);
      }
      TimelineTrackIdSchema.parse(command.trackId);
      const order = command.order ?? working.tracks.reduce((high, candidate) => Math.max(high, candidate.order + 1), 0);
      if (working.tracks.some((candidate) => candidate.order === order)) throw new TimelineOperationRefused(`another track already has order ${order}`);
      const track: TimelineTrack = {
        id: command.trackId,
        kind: command.trackKind,
        name: command.name,
        order,
        muted: false,
        ...(AUDIO_TRACK_KINDS.has(command.trackKind) ? { solo: false } : {}),
        ...(command.defaultRole !== undefined ? { defaultRole: command.defaultRole } : {}),
        clips: [],
        ...(command.trackKind === "effect" ? { effects: [] } : {}),
      };
      touchTrack(working, track, null);
      working.tracks = [...working.tracks, track];
      if (track.kind === "picture") assertBaseBelowOverlays(working.tracks);
      return;
    }
    case "remove-track": {
      const track = working.tracks.find((candidate) => candidate.id === command.trackId);
      if (track === undefined) throw new TimelineOperationRefused(`track ${command.trackId} is not on the timeline`);
      if (track.clips.length > 0) throw new TimelineOperationRefused(`${track.name} still holds ${track.clips.length} clip${track.clips.length === 1 ? "" : "s"}`);
      if ((track.effects ?? []).length > 0) throw new TimelineOperationRefused(`${track.name} still holds effects`);
      if ((track.cues ?? []).length > 0) throw new TimelineOperationRefused(`${track.name} still holds ${track.cues!.length} subtitle${track.cues!.length === 1 ? "" : "s"}`);
      if (track.id === PICTURE_TRACK_ID) throw new TimelineOperationRefused("the base Picture track stays");
      touchTrack(working, track, trackProps(track));
      working.tracks = working.tracks.filter((candidate) => candidate.id !== track.id);
      return;
    }
    case "set-mix": {
      const { targetLufs, ...rest } = command.mix;
      const { targetLufs: held, ...mix } = { ...working.mix, ...rest };
      const target = targetLufs === undefined ? held : targetLufs ?? undefined;
      working.mix = MixSettingsSchema.parse({ ...mix, ...(target === undefined ? {} : { targetLufs: target }) });
      return;
    }
    case "set-picture-look": {
      // The look the film already has, or none where it has none, changes nothing and writes no revision (SPEC-038 R-45..R-50).
      working.pictureLook = timelinePictureLookWritten(command.look);
      return;
    }
    case "set-letterbox": {
      // The same for the bars (SPEC-038 R-74): the height already held, or none where there are none, is no edit.
      working.letterbox = timelineLetterboxWritten(command.letterbox);
      return;
    }
    case "add-to-library": {
      const present = new Set(working.library.map(libraryItemKey));
      // The same item twice in one command is one item: the set is kept while accepting, not only before.
      const fresh = command.items.filter((item) => {
        const key = libraryItemKey(item);
        if (present.has(key)) return false;
        present.add(key);
        return true;
      });
      if (working.library.length + fresh.length > MAX_LIBRARY_ITEMS) throw new TimelineOperationRefused(`the library holds at most ${MAX_LIBRARY_ITEMS} items`);
      working.library = [...working.library, ...fresh];
      return;
    }
    case "remove-from-library": {
      const gone = new Set(command.items.map(libraryItemKey));
      working.library = working.library.filter((item) => !gone.has(libraryItemKey(item)));
      return;
    }
    case "add-subtitle-track": {
      if (working.tracks.some((candidate) => candidate.id === command.trackId)) {
        throw new TimelineOperationRefused(`track ${command.trackId} is already on the timeline`);
      }
      TimelineTrackIdSchema.parse(command.trackId);
      touchTrack(working, { id: command.trackId, kind: "subtitle" }, null);
      const order = working.tracks.reduce((high, candidate) => Math.max(high, candidate.order + 1), 0);
      const track: TimelineTrack = {
        id: command.trackId,
        kind: "subtitle",
        name: command.name,
        order,
        muted: false,
        clips: [],
        language: command.language,
        style: command.style ?? DEFAULT_SUBTITLE_STYLE,
        cues: [],
      };
      touchTrack(working, track, null);
      working.tracks = [...working.tracks, track];
      return;
    }
    case "add-cue": {
      const track = subtitleTrack(working, command.trackId);
      assertNewCueId(working, command.cue.id);
      const cue = SubtitleCueSchema.parse(command.cue);
      touchCue(working, track.id, cue.id, null);
      replaceTrackCues(working, track.id, [...(track.cues ?? []), cue]);
      return;
    }
    case "edit-cue": {
      const { track, cue } = findCue(working, command.cueId);
      const next: SubtitleCue = {
        ...cue,
        ...(command.text !== undefined ? { text: command.text } : {}),
        ...(command.startFrame !== undefined ? { startFrame: command.startFrame } : {}),
        ...(command.endFrame !== undefined ? { endFrame: command.endFrame } : {}),
      };
      if (command.speaker === null) delete next.speaker;
      else if (command.speaker !== undefined) next.speaker = command.speaker;
      touchCue(working, track.id, cue.id, cue);
      replaceTrackCues(working, track.id, (track.cues ?? []).map((candidate) => (candidate.id === cue.id ? next : candidate)));
      return;
    }
    case "delete-cue": {
      const { track, cue } = findCue(working, command.cueId);
      touchCue(working, track.id, cue.id, cue);
      replaceTrackCues(working, track.id, (track.cues ?? []).filter((candidate) => candidate.id !== cue.id));
      return;
    }
    case "import-cues": {
      const track = subtitleTrack(working, command.trackId);
      const kept = command.replace ? [] : (track.cues ?? []);
      if (command.replace) for (const cue of track.cues ?? []) touchCue(working, track.id, cue.id, cue);
      const incoming = command.cues.map((cue) => SubtitleCueSchema.parse({ ...cue, ...(command.provenance !== undefined && cue.provenance === undefined ? { provenance: command.provenance } : {}) }));
      for (const cue of incoming) {
        if (kept.some((candidate) => candidate.id === cue.id)) throw new TimelineOperationRefused(`subtitle id ${cue.id} is already on the track`);
        assertNewCueId(working, cue.id);
        touchCue(working, track.id, cue.id, null);
      }
      replaceTrackCues(working, track.id, [...kept, ...incoming]);
      return;
    }
    case "set-subtitle-style": {
      const track = subtitleTrack(working, command.trackId);
      touchTrack(working, track, trackProps(track));
      const style = SubtitleStyleSchema.parse({ ...(track.style ?? DEFAULT_SUBTITLE_STYLE), ...command.style });
      working.tracks = working.tracks.map((candidate) => (candidate.id === track.id ? { ...candidate, style } : candidate));
      return;
    }
  }
}

/** Host-created segments, never a model or transport authority field (SPEC-053 R-26, R-34). */
export interface TrustedTimelineStep {
  id: string;
  authority: "human" | "suggestion";
  commands: readonly TimelineClipCommand[];
}

export interface TrustedTimelineCompileOptions {
  /** SPEC-069 R-32. Only for the projection and verified batch of a returned pass. */
  reviewedConform?: boolean;
  /** Measured source lengths, so a tail trim cannot reach past what a source can supply. */
  sourceLength?: SourceLengthFrames;
  /** Live sources supplied by the coordinator while its write gate is held. */
  sources?: Working["sources"];
}

export interface TrustedTimelineFinishOptions {
  label?: string;
  requestId?: string;
  selections?: readonly TimelineSelectionChange[];
  /** What this action did, for the record that explains it (Arke's assembly). */
  notes?: readonly string[];
}

const trustedTimelineReductionBrand: unique symbol = Symbol("trusted timeline reduction");
export interface TrustedTimelineReduction {
  readonly [trustedTimelineReductionBrand]: true;
  /** A frozen authored result at the original revision, with no intermediate history. */
  readonly timeline: ProductionTimeline;
}
type TimelineNetChanges = Omit<TimelineChangeHistoryEntry, "kind" | "label" | "selections" | "requestId" | "notes">;
const trustedTimelineReductions = new WeakMap<TrustedTimelineReduction, {
  baseMaterial: string;
  changes: TimelineNetChanges;
  label: string;
}>();

function freezeTimelineValue<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freezeTimelineValue(child);
    Object.freeze(value);
  }
  return value;
}

/** Proposal bases deliberately omit Undo; Apply supplies the original live history separately. */
function authoredTimelineMaterial(timeline: ProductionTimeline): string {
  return canonical({ ...timeline, history: undefined });
}

/**
 * The record with `look` as its picture look and `letterbox` as its bars, and no key at all for
 * either where there is none: a cleared look or letterbox leaves nothing behind.
 */
function withPictureFinish(timeline: ProductionTimeline, look: TimelinePictureLook | undefined, letterbox: TimelineLetterbox | undefined): ProductionTimeline {
  const { pictureLook: _look, letterbox: _bars, ...record } = timeline;
  return { ...record, ...(look === undefined ? {} : { pictureLook: look }), ...(letterbox === undefined ? {} : { letterbox }) };
}

function workingTimeline(working: Working): ProductionTimeline {
  return withPictureFinish({
    ...working.timeline,
    tracks: working.tracks,
    mix: working.mix,
    library: working.library,
    ...(working.timeline.transitions !== undefined || working.transitions.length ? { transitions: working.transitions } : {}),
    ...(working.timeline.effectProtection !== undefined || working.effectProtection.length ? { effectProtection: working.effectProtection } : {}),
    history: { undo: [], redo: [] },
  }, working.pictureLook, working.letterbox);
}

/** Check the coherent segment, so an intermediate split or restored value grants no authority. */
function finishTrustedTimelineSegment(working: Working, timeline: ProductionTimeline): void {
  for (const value of working.transitions) {
    const old = timeline.transitions?.find(row => transitionKey(row) === transitionKey(value));
    if (old === undefined || canonical(old) !== canonical(value)) {
      const problem = transitionInactiveReason(working.tracks, working.transitions, value,
        working.sources ? clip => transitionStill(clip, working.sources!.artifacts) : undefined);
      if (problem && (!old || old.durationFrames !== value.durationFrames)) throw new TimelineOperationRefused(problem);
    }
  }
  if (working.effectAuthority === "suggestion") {
    const problem = transitionProtectionProblem(timeline, { tracks: working.tracks, transitions: working.transitions });
    if (problem) throw new TimelineOperationRefused(problem);
    const visualProblem = pictureAppearanceProtectionProblem(timeline, { tracks: working.tracks });
    if (visualProblem) throw new TimelineOperationRefused(visualProblem);
  }
  const structureProblems = effectStructureProblems(allEffects(working.tracks));
  if (structureProblems.length) throw new TimelineOperationRefused(structureProblems[0]!);
  if (working.effectAuthority === "suggestion") {
    for (const track of timeline.tracks) {
      const nextTrack = working.tracks.find(candidate => candidate.id === track.id);
      if (nextTrack && nextTrack.muted !== track.muted && (track.effects ?? []).some(effect => (timeline.effectProtection ?? []).some(rule => rule.lineageId === effect.lineageId))) throw new TimelineOperationRefused("track visibility cannot bypass effect protection");
    }
    const conflicts = checkEffectProtection(allEffects(timeline.tracks), allEffects(working.tracks), timeline.effectProtection ?? [], working.effectProtection);
    if (conflicts.length) throw new TimelineOperationRefused(conflicts.map(conflict => conflict.message).join("; "));
  }
  const retainedLineages = new Set(allEffects(working.tracks).map(effect => effect.lineageId));
  const retired = working.effectAuthority === "human" ? [...new Set(allEffects(timeline.tracks).map(effect => effect.lineageId))].filter(lineage => !retainedLineages.has(lineage)) : [];
  working.effectProtection = refreshEffectProtectionRules(allEffects(working.tracks), working.effectProtection, nextRevision(timeline), { retireLineages: retired });
}

function timelineNetChanges(timeline: ProductionTimeline, working: Working): TimelineNetChanges {
  const effectClips: TimelineEffectChange[] = [];
  for (const trackId of new Set([...timeline.tracks, ...working.tracks].map(track => track.id))) {
    const before = timeline.tracks.find(track => track.id === trackId)?.effects ?? [];
    const after = working.tracks.find(track => track.id === trackId)?.effects ?? [];
    for (const id of new Set([...before, ...after].map(effect => effect.id))) {
      const previous = before.find(effect => effect.id === id) ?? null;
      const next = after.find(effect => effect.id === id) ?? null;
      if (canonical(previous) !== canonical(next)) effectClips.push({ trackId, before: previous, after: next });
    }
  }
  const effectProtection = canonical(timeline.effectProtection ?? []) === canonical(working.effectProtection) ? undefined : { before: timeline.effectProtection ?? [], after: working.effectProtection };

  const clips: TimelineClipChange[] = [];
  for (const [clipId, { trackId, before }] of working.touched) {
    const after = working.tracks.find((track) => track.id === trackId)?.clips.find((clip) => clip.id === clipId) ?? null;
    if (sameClip(before, after)) continue;
    clips.push({ trackId, before, after });
  }
  const tracks: TimelineTrackChange[] = [];
  for (const [trackId, { kind, before }] of working.touchedTracks) {
    const track = working.tracks.find((candidate) => candidate.id === trackId);
    const after = track === undefined ? null : trackProps(track);
    if (canonical(before) === canonical(after)) continue;
    tracks.push({ trackId, kind, before, after });
  }
  const cues: TimelineCueChange[] = [];
  for (const [cueId, { trackId, before }] of working.touchedCues) {
    const after = working.tracks.find((track) => track.id === trackId)?.cues?.find((cue) => cue.id === cueId) ?? null;
    if (canonical(before) === canonical(after)) continue;
    cues.push({ trackId, before, after });
  }
  const mix = canonical(working.mix) === canonical(timeline.mix) ? undefined : { before: timeline.mix, after: working.mix };
  const pictureLook = canonical(working.pictureLook ?? null) === canonical(timeline.pictureLook ?? null) ? undefined
    : { before: timeline.pictureLook ?? null, after: working.pictureLook ?? null };
  const letterbox = canonical(working.letterbox ?? null) === canonical(timeline.letterbox ?? null) ? undefined
    : { before: timeline.letterbox ?? null, after: working.letterbox ?? null };
  const library = canonical(working.library) === canonical(timeline.library) ? undefined : { before: timeline.library, after: working.library };
  return {
    clips, tracks, cues,
    ...(canonical(timeline.transitions ?? []) === canonical(working.transitions) ? {} : { transitions: { before: timeline.transitions ?? [], after: working.transitions } }),
    ...(effectClips.length ? { effectClips } : {}),
    ...(effectProtection ? { effectProtection } : {}),
    ...(mix !== undefined ? { mix } : {}),
    ...(pictureLook !== undefined ? { pictureLook } : {}),
    ...(letterbox !== undefined ? { letterbox } : {}),
    ...(library !== undefined ? { library } : {}),
  };
}

/**
 * Replay trusted authority boundaries without making a revision or an Undo entry per segment.
 * Each segment checks protection against its own input. Human edits refresh only their actual
 * changed baselines, all at the one prospective revision (SPEC-053 R-26, R-32, R-34).
 */
export function compileTrustedTimelineSteps(
  timeline: ProductionTimeline,
  steps: readonly TrustedTimelineStep[],
  options: TrustedTimelineCompileOptions = {},
): TrustedTimelineReduction {
  const baseMaterial = authoredTimelineMaterial(timeline);
  const working: Working = {
    timeline: { ...timeline, history: { undo: [], redo: [] } },
    reviewedConform: options.reviewedConform,
    sources: options.sources,
    tracks: timeline.tracks,
    mix: timeline.mix,
    pictureLook: timeline.pictureLook,
    letterbox: timeline.letterbox,
    library: timeline.library,
    // A loop runs as long as it is drawn: no length of its file bounds a trim or a drag (R-104).
    sourceLength: clip => clip.loop === true ? undefined : options.sourceLength?.(clip),
    touched: new Map(),
    touchedTracks: new Map(),
    touchedCues: new Map(),
    effectProtection: [...(timeline.effectProtection ?? [])],
    transitions: [...(timeline.transitions ?? [])],
    effectAuthority: "suggestion",
  };
  let commandCount = 0;
  let onlyCommand: TimelineClipCommand | undefined;
  for (const step of steps) {
    if (step.authority !== "human" && step.authority !== "suggestion") throw new TimelineOperationRefused("timeline step needs trusted human or suggestion authority");
    const before = workingTimeline(working);
    working.timeline = before;
    working.effectAuthority = step.authority;
    for (const command of step.commands) {
      const tracks = working.tracks;
      applyClipCommand(working, command);
      followPictures(working, tracks, command);
      commandCount++;
      onlyCommand = command;
    }
    finishTrustedTimelineSegment(working, before);
  }
  // A pending edit restored to Current must not manufacture a protection-only Undo entry.
  // Segment checks above still see each human baseline; only equivalent final rules collapse.
  working.effectProtection = working.effectProtection.map(rule => {
    const original = timeline.effectProtection?.find(candidate => candidate.id === rule.id);
    return original && canonical({ ...original, baselineRevision: undefined }) === canonical({ ...rule, baselineRevision: undefined }) ? original : rule;
  });
  // Clone before freezing: neither the caller's base nor its commands acquire frozen objects.
  const saved = freezeTimelineValue(structuredClone({ timeline: workingTimeline(working), changes: timelineNetChanges(timeline, working) }));
  const reduction: TrustedTimelineReduction = Object.freeze({ [trustedTimelineReductionBrand]: true as const, timeline: saved.timeline });
  trustedTimelineReductions.set(reduction, { baseMaterial, changes: saved.changes, label: commandCount === 1 ? describeTimelineCommand(onlyCommand!) : `${commandCount} edits` });
  return reduction;
}

/** Finalize only an in-memory proof against its exact authored base and the original live history. */
export function finishTrustedTimelineSteps(
  timeline: ProductionTimeline,
  reduction: TrustedTimelineReduction,
  options: TrustedTimelineFinishOptions = {},
): { kind: "unchanged"; timeline: ProductionTimeline } | { kind: "changed"; timeline: ProductionTimeline; entry: TimelineChangeHistoryEntry } {
  const proof = trustedTimelineReductions.get(reduction);
  if (!proof) throw new TimelineOperationRefused("timeline reduction must be compiled from trusted steps");
  if (proof.baseMaterial !== authoredTimelineMaterial(timeline)) throw new TimelineOperationRefused("timeline reduction was compiled against a different authored base");
  const changes = structuredClone(proof.changes);
  const selections = [...(options.selections ?? [])].filter((change) => canonical(change.before) !== canonical(change.after));
  if (changes.clips.length === 0 && selections.length === 0 && changes.tracks.length === 0 && changes.cues.length === 0 && changes.mix === undefined && changes.pictureLook === undefined && changes.letterbox === undefined && changes.library === undefined && changes.effectClips === undefined && changes.effectProtection === undefined && changes.transitions === undefined) {
    return { kind: "unchanged", timeline };
  }
  const entry: TimelineChangeHistoryEntry = {
    kind: "change",
    label: (options.label ?? proof.label).slice(0, 160),
    ...changes,
    selections,
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    ...(options.notes !== undefined && options.notes.length > 0 ? { notes: options.notes.map((note) => note.slice(0, 200)).slice(0, 8) } : {}),
  };
  const next: ProductionTimeline = {
    ...structuredClone(reduction.timeline),
    revision: nextRevision(timeline),
    history: { undo: bounded([...timeline.history.undo, entry]), redo: [] },
  };
  const capabilityProblem = effectTimelineCapabilityProblem(next);
  if (capabilityProblem !== null) throw new TimelineOperationRefused(capabilityProblem);
  return { kind: "changed", timeline: next, entry };
}

/** A measured start may lie between two frames. Never rebuild it from the drawn clip. */
export function holdDialogueStart(clip: TimelineClip, from: number, to: number, rate: FrameRate): TimelineClip {
  if (clip.source.kind !== "performance") throw new TimelineOperationRefused("Choose a recorded line.");
  const start = framesToSeconds(from, rate) + clip.source.leadInSec;
  if (start < 0 || secondsToFrames(start, rate) !== clip.startFrame) {
    throw new TimelineOperationRefused("Review the existing dialogue placement before moving the picture.");
  }
  return { ...clip, source: { ...clip.source, leadInSec: start - framesToSeconds(to, rate) } };
}

/** Apply an ordinary batch as one action, retaining the existing no-change refusal contract. */
export function applyTimelineCommands(
  timeline: ProductionTimeline,
  commands: readonly TimelineClipCommand[],
  options: TrustedTimelineCompileOptions & TrustedTimelineFinishOptions & {
    /** Trusted coordinator provenance, never accepted from a model command payload (SPEC-053 R-26). */
    effectAuthority?: "human" | "suggestion";
  } = {},
): ProductionTimeline {
  const reduction = compileTrustedTimelineSteps(timeline, [{ id: "timeline-command", authority: options.effectAuthority ?? "suggestion", commands }], options);
  const result = finishTrustedTimelineSteps(timeline, reduction, options);
  if (result.kind === "unchanged") throw new TimelineOperationRefused("the command changes nothing");
  return result.timeline;
}

/** Move one Picture clip exactly one temporal position; a successful move is one revision and one undo entry. */
export function movePictureClip(
  timeline: ProductionTimeline,
  clipId: TimelineClipId,
  direction: TimelineMoveDirection,
): ProductionTimeline {
  const track = timeline.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === clipId));
  if (track !== undefined && track.kind !== "picture") throw new TimelineOperationRefused(`${clipId} is not on a Picture track`);
  return applyTimelineCommands(timeline, [{ kind: "move-adjacent", clipId, direction }]);
}

// ---------------------------------------------------------------------------
// Undo and Redo (R-25..R-27)
// ---------------------------------------------------------------------------

function replayMove(
  tracks: readonly TimelineTrack[],
  entry: TimelineMoveHistoryEntry,
  phase: "undo" | "redo",
): TimelineTrack[] {
  const track = tracks.find((candidate) => candidate.id === entry.trackId);
  if (track?.kind !== "picture") throw new TimelineOperationRefused(`Picture track ${entry.trackId} is unavailable`);
  const clips = orderedTrackClips(track);
  const clipIndex = clips.findIndex((clip) => clip.id === entry.clipId);
  const otherIndex = clips.findIndex((clip) => clip.id === entry.swappedWithClipId);
  if (clipIndex < 0 || otherIndex < 0 || Math.abs(clipIndex - otherIndex) !== 1) {
    throw new TimelineOperationRefused("saved move history no longer names adjacent clips");
  }
  const clipShouldBeBefore = phase === "undo" ? entry.direction === "earlier" : entry.direction === "later";
  if ((clipIndex < otherIndex) !== clipShouldBeBefore) {
    throw new TimelineOperationRefused(`saved move history is not in its ${phase} position`);
  }
  const swapped = swapAdjacent(clips, clipIndex, otherIndex);
  return tracks.map((candidate) => (candidate.id === track.id ? { ...candidate, clips: swapped } : candidate));
}

/**
 * Put every clip a change entry names back to the side asked for, refusing if the timeline does
 * not currently read as the other side. Exactness is the whole point: an undo that "mostly"
 * matches would be a new edit wearing history's name.
 */
function replayChange(
  tracks: readonly TimelineTrack[],
  entry: TimelineChangeHistoryEntry,
  phase: "undo" | "redo",
): TimelineTrack[] {
  let next = tracks.map((track) => ({ ...track, clips: [...track.clips] }));
  // A track comes back before the clips it held are put back, and goes only once they are gone:
  // an addition undone is applied after the clip changes, a removal undone before them.
  const applyTracks = (predicate: (change: TimelineTrackChange) => boolean): void => {
    for (const change of entry.tracks.filter(predicate)) {
      const expected = phase === "undo" ? change.after : change.before;
      const target = phase === "undo" ? change.before : change.after;
      const current = next.find((track) => track.id === change.trackId);
      if (canonical(current === undefined ? null : trackProps(current)) !== canonical(expected)) {
        throw new TimelineOperationRefused(`saved history is not in its ${phase} position for track ${change.trackId}`);
      }
      if (target === null) {
        if (current !== undefined && (current.clips.length > 0 || (current.cues ?? []).length > 0 || (current.effects ?? []).length > 0)) {
          throw new TimelineOperationRefused(`track ${change.trackId} still holds clips`);
        }
        next = next.filter((track) => track.id !== change.trackId);
      } else if (current === undefined) {
        next = [...next, { id: change.trackId, kind: change.kind, ...target, clips: [], ...(change.kind === "subtitle" ? { cues: [] } : {}), ...(change.kind === "effect" ? { effects: [] } : {}) }];
      } else {
        // Rebuilt from the recorded properties rather than spread over the live ones, so a
        // property the other side did not have (a remembered end) is gone and not carried.
        next = next.map((track) =>
          track.id === change.trackId ? { id: track.id, kind: track.kind, ...target, clips: track.clips, ...(track.cues !== undefined ? { cues: track.cues } : {}), ...(track.effects !== undefined ? { effects: track.effects } : {}) } : track,
        );
      }
    }
  };
  applyTracks((change) => (phase === "undo" ? change.before : change.after) !== null);
  for (const change of entry.clips) {
    const expected = phase === "undo" ? change.after : change.before;
    const target = phase === "undo" ? change.before : change.after;
    const track = next.find((candidate) => candidate.id === change.trackId);
    if (track === undefined) throw new TimelineOperationRefused(`track ${change.trackId} named by history is unavailable`);
    const clipId = (change.before ?? change.after)!.id;
    const current = track.clips.find((clip) => clip.id === clipId) ?? null;
    if (!sameClip(current, expected)) {
      throw new TimelineOperationRefused(`saved history is not in its ${phase} position for ${clipId}`);
    }
    const clips = track.clips.filter((clip) => clip.id !== clipId);
    if (target !== null) clips.push(target);
    next = next.map((candidate) => (candidate.id === track.id ? { ...candidate, clips: orderedTrackClips({ clips }) } : candidate));
  }
  for (const change of entry.effectClips ?? []) {
    const expected = phase === "undo" ? change.after : change.before;
    const target = phase === "undo" ? change.before : change.after;
    const track = next.find(candidate => candidate.id === change.trackId);
    if (track?.kind !== "effect") throw new TimelineOperationRefused(`effect track ${change.trackId} named by history is unavailable`);
    const id = (change.before ?? change.after)!.id;
    const current = track.effects?.find(effect => effect.id === id) ?? null;
    if (canonical(current) !== canonical(expected)) throw new TimelineOperationRefused(`saved history is not in its ${phase} position for effect ${id}`);
    const effects = (track.effects ?? []).filter(effect => effect.id !== id);
    if (target !== null) effects.push(target);
    effects.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    next = next.map(candidate => candidate.id === track.id ? { ...candidate, effects } : candidate);
  }
  for (const change of entry.cues) {
    const expected = phase === "undo" ? change.after : change.before;
    const target = phase === "undo" ? change.before : change.after;
    const track = next.find((candidate) => candidate.id === change.trackId);
    if (track === undefined) throw new TimelineOperationRefused(`track ${change.trackId} named by history is unavailable`);
    const cueId = (change.before ?? change.after)!.id;
    const current = (track.cues ?? []).find((cue) => cue.id === cueId) ?? null;
    if (canonical(current) !== canonical(expected)) {
      throw new TimelineOperationRefused(`saved history is not in its ${phase} position for subtitle ${cueId}`);
    }
    const cues = (track.cues ?? []).filter((cue) => cue.id !== cueId);
    if (target !== null) cues.push(target);
    next = next.map((candidate) => (candidate.id === track.id ? { ...candidate, cues: orderedCues(cues) } : candidate));
  }
  applyTracks((change) => (phase === "undo" ? change.before : change.after) === null);
  for (const track of next) {
    const overlaps = trackOverlaps(orderedTrackClips(track));
    if (overlaps.length > 0) throw new TimelineOperationRefused(overlaps[0]!);
    const cueProblems = cueOverlaps(track.cues ?? []);
    if (cueProblems.length > 0) throw new TimelineOperationRefused(cueProblems[0]!);
  }
  return next;
}

function replayMix(mix: MixSettings, entry: TimelineHistoryEntry, phase: "undo" | "redo"): MixSettings {
  if (entry.kind !== "change" || entry.mix === undefined) return mix;
  const expected = phase === "undo" ? entry.mix.after : entry.mix.before;
  if (canonical(mix) !== canonical(expected)) throw new TimelineOperationRefused(`saved history is not in its ${phase} position for the mix`);
  return phase === "undo" ? entry.mix.before : entry.mix.after;
}

function replayPictureLook(look: TimelinePictureLook | undefined, entry: TimelineHistoryEntry, phase: "undo" | "redo"): TimelinePictureLook | undefined {
  if (entry.kind !== "change" || entry.pictureLook === undefined) return look;
  const expected = phase === "undo" ? entry.pictureLook.after : entry.pictureLook.before;
  if (canonical(look ?? null) !== canonical(expected)) throw new TimelineOperationRefused(`saved history is not in its ${phase} position for the look`);
  return (phase === "undo" ? entry.pictureLook.before : entry.pictureLook.after) ?? undefined;
}

function replayLetterbox(letterbox: TimelineLetterbox | undefined, entry: TimelineHistoryEntry, phase: "undo" | "redo"): TimelineLetterbox | undefined {
  if (entry.kind !== "change" || entry.letterbox === undefined) return letterbox;
  const expected = phase === "undo" ? entry.letterbox.after : entry.letterbox.before;
  if (canonical(letterbox ?? null) !== canonical(expected)) throw new TimelineOperationRefused(`saved history is not in its ${phase} position for the letterbox`);
  return (phase === "undo" ? entry.letterbox.before : entry.letterbox.after) ?? undefined;
}

function replayLibrary(library: readonly TimelineLibraryItem[], entry: TimelineHistoryEntry, phase: "undo" | "redo"): TimelineLibraryItem[] {
  if (entry.kind !== "change" || entry.library === undefined) return [...library];
  const expected = phase === "undo" ? entry.library.after : entry.library.before;
  if (canonical(library) !== canonical(expected)) throw new TimelineOperationRefused(`saved history is not in its ${phase} position for the library`);
  return phase === "undo" ? [...entry.library.before] : [...entry.library.after];
}

function replayEffectProtection(rules: readonly EffectProtectionRule[] | undefined, entry: TimelineHistoryEntry, phase: "undo" | "redo"): EffectProtectionRule[] | undefined {
  if (entry.kind !== "change" || !entry.effectProtection) return rules === undefined ? undefined : [...rules];
  const expected = phase === "undo" ? entry.effectProtection.after : entry.effectProtection.before;
  if (canonical(rules ?? []) !== canonical(expected)) throw new TimelineOperationRefused(`saved protection history is not in its ${phase} position`);
  return [...(phase === "undo" ? entry.effectProtection.before : entry.effectProtection.after)];
}

function replayTransitions(values: readonly Crossfade[] | undefined, entry: TimelineHistoryEntry, phase: "undo" | "redo"): Crossfade[] | undefined {
  if (entry.kind !== "change" || !entry.transitions) return values === undefined ? undefined : [...values];
  const expected = phase === "undo" ? entry.transitions.after : entry.transitions.before;
  if (canonical(values ?? []) !== canonical(expected)) throw new TimelineOperationRefused(`saved transition history is not in its ${phase} position`);
  return [...(phase === "undo" ? entry.transitions.before : entry.transitions.after)];
}

function replayEntry(tracks: readonly TimelineTrack[], entry: TimelineHistoryEntry, phase: "undo" | "redo"): TimelineTrack[] {
  return entry.kind === "move" ? replayMove(tracks, entry, phase) : replayChange(tracks, entry, phase);
}

/** Whether the saved stack replays from the record it sits beside, and where it stops if not. */
function replayProblem(timeline: ProductionTimeline, stack: "undo" | "redo"): { index: number; message: string } | null {
  let tracks: readonly TimelineTrack[] = timeline.tracks;
  let mix = timeline.mix;
  let pictureLook = timeline.pictureLook;
  let letterbox = timeline.letterbox;
  let library: readonly TimelineLibraryItem[] = timeline.library;
  let protection = timeline.effectProtection;
  let transitions = timeline.transitions;
  for (let index = timeline.history[stack].length - 1; index >= 0; index -= 1) {
    try {
      const entry = timeline.history[stack][index]!;
      tracks = replayEntry(tracks, entry, stack);
      mix = replayMix(mix, entry, stack);
      pictureLook = replayPictureLook(pictureLook, entry, stack);
      letterbox = replayLetterbox(letterbox, entry, stack);
      library = replayLibrary(library, entry, stack);
      protection = replayEffectProtection(protection, entry, stack);
      transitions = replayTransitions(transitions, entry, stack);
    } catch (error) {
      if (error instanceof TimelineOperationRefused) {
        return { index, message: `saved history is not replayable from its ${stack} position: ${error.reason}` };
      }
      throw error;
    }
  }
  return null;
}

/**
 * The selection writes an entry asks for in `phase`, oriented so the caller always writes
 * `after`: undoing restores what the switch replaced, redoing reinstates what it chose.
 */
export function historySelectionChanges(entry: TimelineHistoryEntry, phase: "undo" | "redo"): TimelineSelectionChange[] {
  if (entry.kind !== "change") return [];
  return entry.selections.map((change) =>
    phase === "redo" ? change : { shotId: change.shotId, before: change.after, after: change.before },
  );
}

export function undoTimelineHistory(timeline: ProductionTimeline): ProductionTimeline {
  const entry = timeline.history.undo.at(-1);
  if (entry === undefined) throw new TimelineOperationRefused("timeline has nothing to undo");
  return withPictureFinish({
    ...timeline,
    revision: nextRevision(timeline),
    tracks: replayEntry(timeline.tracks, entry, "undo"),
    ...(timeline.transitions !== undefined || (entry.kind === "change" && entry.transitions) ? { transitions: replayTransitions(timeline.transitions, entry, "undo") } : {}),
    mix: replayMix(timeline.mix, entry, "undo"),
    library: replayLibrary(timeline.library, entry, "undo"),
    ...(timeline.effectProtection !== undefined || (entry.kind === "change" && entry.effectProtection) ? { effectProtection: replayEffectProtection(timeline.effectProtection, entry, "undo") } : {}),
    history: { undo: timeline.history.undo.slice(0, -1), redo: bounded([...timeline.history.redo, entry]) },
  }, replayPictureLook(timeline.pictureLook, entry, "undo"), replayLetterbox(timeline.letterbox, entry, "undo"));
}

export function redoTimelineHistory(timeline: ProductionTimeline): ProductionTimeline {
  const entry = timeline.history.redo.at(-1);
  if (entry === undefined) throw new TimelineOperationRefused("timeline has nothing to redo");
  return withPictureFinish({
    ...timeline,
    revision: nextRevision(timeline),
    tracks: replayEntry(timeline.tracks, entry, "redo"),
    ...(timeline.transitions !== undefined || (entry.kind === "change" && entry.transitions) ? { transitions: replayTransitions(timeline.transitions, entry, "redo") } : {}),
    mix: replayMix(timeline.mix, entry, "redo"),
    library: replayLibrary(timeline.library, entry, "redo"),
    ...(timeline.effectProtection !== undefined || (entry.kind === "change" && entry.effectProtection) ? { effectProtection: replayEffectProtection(timeline.effectProtection, entry, "redo") } : {}),
    history: { undo: bounded([...timeline.history.undo, entry]), redo: timeline.history.redo.slice(0, -1) },
  }, replayPictureLook(timeline.pictureLook, entry, "redo"), replayLetterbox(timeline.letterbox, entry, "redo"));
}

/** The first slice's names, kept for its callers. */
export const undoPictureMove = undoTimelineHistory;
export const redoPictureMove = redoTimelineHistory;

/** A filed segment's remaining slot is silence, never the next shot in its parent file. */
export function segmentSoundWindow<T extends { startSec: number; endSec: number }>(item: T, sourceInSec: number, sourceOutSec?: number): T[] {
  const endSec = sourceOutSec === undefined ? item.endSec : Math.min(item.endSec, item.startSec + Math.max(0, sourceOutSec - sourceInSec));
  return endSec > item.startSec ? [{ ...item, endSec }] : [];
}

/**
 * The source lengths a production knows (SPEC-013 R-5a): a pass segment's planned range, a
 * measured take, a measured artifact. Anything unmeasured is unknown and bounds nothing.
 */
export function sourceLengthFramesFor(
  production: ProductionBundle,
  artifacts: ReadonlyArray<{ id: string; mediaInfo?: { durationSec: number } }>,
): SourceLengthFrames {
  const frameRate = productionFrameRate(production.meta);
  const takesById = new Map(production.takes.map((take) => [take.id, take] as const));
  const measured = (takeId: string): number | undefined => {
    const seconds = production.takeMediaInfo[takeId]?.mediaInfo.durationSec;
    return seconds === undefined ? undefined : secondsToFrames(seconds, frameRate);
  };
  const own = (clip: TimelineClip): number | undefined => {
    // Text is drawn, not read from a file: no length bounds its tail (SPEC-065 R-1).
    if (clip.source.kind === "text") return undefined;
    // Nor does a loop's, which comes round again for as long as it is drawn (SPEC-038 R-104).
    if (clip.loop === true) return undefined;
    if (clip.source.kind === "artifact") {
      const seconds = artifacts.find((artifact) => artifact.id === (clip.source.kind === "artifact" ? clip.source.artifactId : ""))?.mediaInfo?.durationSec;
      return seconds === undefined ? undefined : secondsToFrames(seconds, frameRate);
    }
    if (clip.source.kind === "performance") {
      const id = clip.source.performanceId;
      const seconds = production.performances.find(p => p.id === id)?.provenance.outputTechnical.durationSec;
      return seconds == null ? undefined : secondsToFrames(seconds, frameRate);
    }
    if (clip.source.kind === "take") {
      const take = takesById.get(clip.source.takeId);
      const offset = clip.source.offsetSec ?? 0;
      if (!take?.segment) {
        const whole = production.takeMediaInfo[clip.source.takeId]?.mediaInfo.durationSec;
        return whole === undefined ? undefined : Math.max(0, secondsToFrames(whole - offset, frameRate));
      }
      const segment = take.segment;
      const physical = production.takeMediaInfo[segment.passTakeId]?.mediaInfo.durationSec;
      return Math.max(0, secondsToFrames(Math.min(segment.outSec, physical ?? segment.outSec) - segment.inSec - offset, frameRate));
    }
    const takeId = production.selections[clip.source.shotId]?.acceptedTakeId ?? null;
    const take = takeId === null ? undefined : takesById.get(takeId);
    if (take === undefined) return undefined;
    // The selection's own in-point has already consumed the head (round nine): rendering starts
    // there, so the tail can only grow into what the source has left after it.
    const trim = production.selections[clip.source.shotId]?.trimInSec ?? 0;
    if (take.segment !== undefined) return Math.max(1, secondsToFrames(take.segment.outSec - take.segment.inSec - trim, frameRate));
    const whole = measured(take.id);
    return whole === undefined ? undefined : Math.max(1, whole - secondsToFrames(trim, frameRate));
  };
  // A re-timed clip counts frames of the re-timed source, so its source is that many frames long.
  return (clip) => {
    const frames = own(clip);
    return frames === undefined || clip.speed === undefined ? frames : retimedSourceFrames(frames, clip.speed);
  };
}

// ---------------------------------------------------------------------------
// Story drift (R-4, D7): named, never blocking
// ---------------------------------------------------------------------------

export interface StoryOrderDrift {
  /** The base Picture track's shot order no longer matches scene and shot order. */
  reordered: boolean;
  /** Story shots the timeline no longer plays. */
  missing: string[];
  /** Shots the timeline plays more than once. */
  repeated: string[];
}

export function storyOrderDrift(production: ProductionBundle, timeline: ProductionTimeline): StoryOrderDrift {
  const story = cutSceneOrder(production).flatMap(scene => orderedShots(scene).map(shot => shot.id));
  const base = basePictureTrack(timeline);
  const played = base === null ? [] : orderedTrackClips(base).flatMap((clip) => (clip.source.kind === "shot" ? [clip.source.shotId] : []));
  const counts = new Map<string, number>();
  for (const shotId of played) counts.set(shotId, (counts.get(shotId) ?? 0) + 1);
  // Compared on first appearances only, so a repeat is reported as a repeat and not also as a
  // reorder, and a deleted shot is reported as missing rather than shifting everything after it.
  const storyIndex = new Map(story.map((shotId, index) => [shotId, index] as const));
  const firstAppearances = [...new Set(played)].filter((shotId) => storyIndex.has(shotId));
  const reordered = firstAppearances.some(
    (shotId, index) => index > 0 && storyIndex.get(shotId)! < storyIndex.get(firstAppearances[index - 1]!)!,
  );
  return {
    reordered,
    missing: story.filter((shotId) => !counts.has(shotId)),
    repeated: [...counts].filter(([, count]) => count > 1).map(([shotId]) => shotId),
  };
}

// ---------------------------------------------------------------------------
// Resolution: the DerivedCut compatibility path
// ---------------------------------------------------------------------------

export interface ResolvedPictureEntry extends CutEntry {
  /** Present only when a saved timeline, rather than legacy derivation, owns this entry. */
  clipId?: TimelineClipId;
  /** Empty timeline space between clips: no shot asked for it, so it is black rather than a slate. */
  hole?: boolean;
  /** A text clip: it has no media and is not a gap (SPEC-065 R-3). */
  text?: true;
  /** A deliberate hold uses the same image path as a still placed on Picture. */
  finalStillId?: string;
}

/** Structurally compatible with DerivedCut so existing preview and export builders can consume it. */
export interface ResolvedPictureCut extends Omit<DerivedCut, "entries"> {
  entries: ResolvedPictureEntry[];
}

/** Resolve saved Picture order, or preserve the exact legacy derivation when timeline.json is absent. */
export function resolvePictureTimeline(
  production: ProductionBundle,
  state: TimelineState | undefined,
  artifacts: readonly { id: string; file: string; kind: string }[] = [],
): ResolvedPictureCut {
  if (state === undefined || state.status === "absent") return deriveCut(production);
  if (state.status === "invalid") throw new TimelineOperationRefused(state.message);
  const frameRate = productionFrameRate(production.meta);
  if (state.timeline.frameRate !== frameRate) {
    throw new TimelineOperationRefused(
      `timeline is fixed at ${state.timeline.frameRate} fps but production.json says ${frameRate} fps; conform the timeline before changing its clock`,
    );
  }

  const base = basePictureTrack(state.timeline);
  const clips = base === null ? [] : orderedTrackClips(base);

  const derived = deriveCut(production);
  const shotKey = (entry: CutEntry) => `${entry.sceneNumber}:${entry.shot.number}:${entry.shot.id}`;
  const storyShots = new Set(derived.entries.map(shotKey));
  const byShotId = new Map<string, CutEntry[]>();
  for (const entry of derived.entries) {
    const candidates = byShotId.get(entry.shot.id) ?? [];
    candidates.push(entry);
    byShotId.set(entry.shot.id, candidates);
  }
  const entries: ResolvedPictureEntry[] = [];
  let sidecars: ArtifactSidecar[] | undefined;
  let cursor = 0;
  for (const clip of clips) {
    if (clip.startFrame > cursor) {
      const durationSec = framesToSeconds(clip.startFrame - cursor, frameRate);
      entries.push({
        clipId: clip.id,
        hole: true,
        sceneNumber: 0,
        shot: { id: `hole_${cursor}`, number: 0, title: "empty", description: "", durationSec },
        takeId: null,
        take: null,
        media: null,
        durationSec,
        label: `EMPTY · ${formatFrames(clip.startFrame - cursor, frameRate)}`,
      });
    }
    cursor = clipEnd(clip);
    const durationSec = framesToSeconds(clip.durationFrames, frameRate);
    if (clip.source.kind !== "shot") {
      const source = clip.source;
      const artifact = source.kind === "artifact" ? artifacts.find(item => item.id === source.artifactId) : undefined;
      const take = source.kind === "take" ? production.takes.find(item => item.id === source.takeId) : undefined;
      const pass = take?.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
      // Imported picture is playable footage, with no synthetic shot to fill or generate.
      const media: CutEntry["media"] = artifact && ["video", "image", "board"].includes(artifact.kind)
        ? { path: `artifacts/${artifact.file}`, inSec: clipSourceInSec(clip, frameRate) }
        : pass?.media ? { path: `productions/${production.meta.id}/takes/${pass.id}/${pass.media}`,
          inSec: (take?.segment?.inSec ?? 0) + (source.kind === "take" ? source.offsetSec ?? 0 : 0) + clipSourceInSec(clip, frameRate),
          ...(take?.segment ? { outSec: take.segment.outSec } : {}) } : null;
      entries.push({
        clipId: clip.id,
        sceneNumber: 0,
        shot: { id: clip.id, number: 0, title: clip.source.label, description: "", durationSec },
        takeId: media && take ? take.id : null,
        take: media ? take ?? null : null,
        media,
        durationSec,
        label: clip.source.label,
        ...(source.kind === "text" ? { text: true as const } : {}),
      });
      continue;
    }
    const source = clip.source;
    const candidates = byShotId.get(source.shotId) ?? [];
    const exact = candidates.filter(
      (candidate) =>
        candidate.sceneNumber === source.sceneNumber && candidate.shot.number === source.shotNumber,
    );
    // Scene and shot numbers disambiguate legacy duplicate ids. A unique id remains resolvable
    // after story renumbering; more than one plausible source is a gap rather than a refusal.
    const entry = exact.length === 1 ? exact[0] : candidates.length === 1 ? candidates[0] : undefined;
    if (entry === undefined) {
      const reason = candidates.length === 0 ? "MISSING" : "AMBIGUOUS";
      entries.push({
        clipId: clip.id,
        sceneNumber: source.sceneNumber,
        shot: {
          id: source.shotId,
          number: source.shotNumber,
          title: source.label,
          description: "",
          durationSec,
        },
        takeId: null,
        take: null,
        media: null,
        durationSec,
        label: `${reason} SHOT ${source.shotNumber} · ${source.label}`,
      });
      continue;
    }
    const sourceInSec = clipSourceInSec(clip, frameRate);
    let media = entry.media;
    if (media !== null && sourceInSec > 0) {
      const inSec = (media.inSec ?? 0) + sourceInSec;
      // Trimmed past the far side of its source, the clip has nothing left to play and is a gap.
      media = media.outSec !== undefined && inSec >= media.outSec ? null : { ...media, inSec };
    }
    // A final still belongs to one clip. Never cover missing footage with a
    // drawing or let a new drawing inherit the previous image's decision.
    if (source.finalStillId && !media && !production.spine && !source.animaticBlockoutId &&
      candidates.length === 1 && !production.selections[source.shotId]?.acceptedTakeId) {
      sidecars ??= artifacts.filter((item): item is ArtifactSidecar => "origin" in item);
      const image = activeShotFrame(production, sidecars, source.shotId);
      if (image?.kind === "own" && image.id === source.finalStillId) {
        entries.push({ ...entry, clipId: clip.id, finalStillId: image.id, durationSec });
        continue;
      }
    }
    entries.push({ ...entry, clipId: clip.id, media, takeId: media === null ? null : entry.takeId, take: media === null ? null : entry.take, durationSec });
  }
  const end = base === null ? 0 : trackEndFrame(base);
  if (end > cursor) {
    // The hole a deleted last clip left: timeline the track still reaches, with nothing on it.
    const durationSec = framesToSeconds(end - cursor, frameRate);
    entries.push({
      clipId: `cl_end`,
      hole: true,
      sceneNumber: 0,
      shot: { id: `hole_${cursor}`, number: 0, title: "empty", description: "", durationSec },
      takeId: null,
      take: null,
      media: null,
      durationSec,
      label: `EMPTY · ${formatFrames(end - cursor, frameRate)}`,
    });
  }
  const gaps = entries.filter((entry) => entry.media === null && !entry.hole && !entry.text && !entry.finalStillId);
  return {
    entries,
    // Split and duplicate make more clips, not more covered shots.
    covered: new Set(entries.filter((entry) => (entry.takeId !== null || entry.finalStillId) && storyShots.has(shotKey(entry))).map(shotKey)).size,
    gaps: gaps.length,
    totalSec: entries.reduce((total, entry) => total + entry.durationSec, 0),
    uncoveredSec: gaps.reduce((total, entry) => total + entry.durationSec, 0),
  };
}

/** Track identity is independent of its audio role (SPEC-043). */
export function newAudioTrack(timeline: ProductionTimeline): Extract<TimelineClipCommand, { kind: "add-track" }> {
  let number = 1;
  while (timeline.tracks.some(track => track.id === `tr_audio-${number}` || track.name === `Audio ${number}`)) number++;
  return { kind: "add-track", trackId: `tr_audio-${number}`, trackKind: "audio", name: `Audio ${number}` };
}

/** Detachment freezes embedded sound only; external performances and master bindings stay put. */
export function detachAudioCommands(production: ProductionBundle, timeline: ProductionTimeline,
  artifacts: readonly ArtifactSidecar[], clipId: TimelineClipId, newClipId: TimelineClipId, newTrack = false): TimelineClipCommand[] {
  const track = timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === clipId));
  const clip = track?.clips.find(candidate => candidate.id === clipId);
  if (!clip || track?.kind !== "picture") throw new TimelineOperationRefused("Select a video clip to detach its audio");
  if (clip.source.kind === "text") throw new TimelineOperationRefused("Text has no sound");
  if (clip.audio === "mute") throw new TimelineOperationRefused("This picture's embedded audio is already muted");
  // Its sound is not in the film to take (SPEC-037 R-41), and a sound clip has no speed to carry it at.
  if (clipRetimed(clip)) throw new TimelineOperationRefused("A clip at another speed or backwards plays no sound to detach");
  let source = clip.source;
  const sourceInFrames = clip.sourceInFrames;
  let measured: { hasAudio: boolean } | undefined;
  if (source.kind === "artifact") {
    const resolved = resolveProductionArtifact(artifacts, source.artifactId, production.meta.id);
    if (!resolved.ok) throw new TimelineOperationRefused(`${clip.id} cites ${resolved.reason}`);
    const artifact = resolved.artifact;
    if (artifact.kind !== "video") throw new TimelineOperationRefused("This clip has no embedded video audio");
    measured = artifact.mediaInfo;
  } else if (source.kind === "take" || source.kind === "shot") {
    let takeId = source.kind === "take" ? source.takeId : production.selections[source.shotId]?.acceptedTakeId;
    const offsetSec = source.kind === "take" ? source.offsetSec : production.selections[source.shotId]?.trimInSec;
    if (source.kind === "shot") {
      // Freeze the actually resolved take. Selection trims may be finer than a frame, so
      // preserve their exact seconds in the source and keep subsequent frame edits separate.
      const resolved = resolvePictureTimeline(production, { status: "ready", timeline }).entries.find(entry => entry.clipId === clip.id && !entry.hole);
      takeId = resolved?.takeId ?? undefined;
    }
    const take = production.takes.find(candidate => candidate.id === takeId);
    const pass = take?.segment ? production.takes.find(candidate => candidate.id === take.segment!.passTakeId) : take;
    if (!take || !pass?.media) throw new TimelineOperationRefused("The video's source is missing");
    measured = production.takeMediaInfo[pass.id]?.mediaInfo;
    source = { kind: "take", takeId: take.id, label: clip.source.label, ...(offsetSec ? { offsetSec } : {}) };
  } else throw new TimelineOperationRefused("This source is already independent performance audio");
  if (!measured) throw new TimelineOperationRefused("Measure the video before detaching its audio");
  if (!measured.hasAudio) throw new TimelineOperationRefused("This video has no audio stream");
  const destination = newTrack ? undefined : timeline.tracks.find(candidate => AUDIO_TRACK_KINDS.has(candidate.kind) && !candidate.muted && candidate.solo !== true &&
    !candidate.clips.some(other => other.startFrame < clip.startFrame + clip.durationFrames && other.startFrame + other.durationFrames > clip.startFrame));
  const added = destination ? null : newAudioTrack(timeline);
  const sound: TimelineClip = {
    id: newClipId, startFrame: clip.startFrame, durationFrames: clip.durationFrames, sourceInFrames,
    source, gainDb: clip.gainDb ?? 0, role: destination?.defaultRole ?? "unspecified",
  };
  return [
    ...(added ? [added] : []),
    { kind: "place", trackId: destination?.id ?? added!.trackId, clip: sound },
    { kind: "set-clip-audio", clipId, audio: "mute" },
  ];
}
