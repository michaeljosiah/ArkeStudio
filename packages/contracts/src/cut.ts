import { PerformanceIdSchema } from "./performance.js";
import { resolvedAuthoredDuration } from "./scene.js";
import { z } from "zod";
import { orderedShots } from "./scene-flow.js";
import { ArtifactIdSchema, ShotIdSchema, SlugSchema, TakeIdSchema, prefixedIdSchema } from "./ids.js";
import type { ProductionBundle } from "./client-state.js";
import { assertSlateLabelSupported, ffmpegDrawtextText, ffmpegFilterPath } from "./ffmpeg-filter.js";
import { sortScenes } from "./scene.js";
import type { Shot } from "./scene.js";
import type { Take } from "./take.js";
import type { FrameRate } from "./world.js";
import { containedPictureRect, EFFECT_SLATE_STYLE, type EffectRenderProjection, type RenderPictureLayer } from "./editor-effect-render-plan.js";
import type { PictureBlendMode } from "./editor-effects.js";
import { pictureMotionAt } from "./editor-picture-motion.js";
import type { SoundFadeWindow } from "./editor-sound-fade.js";
import { SOUND_GATE, type SoundGateWindow } from "./editor-sound-gate.js";
import { soundRideExpression, type SoundRideWindow } from "./editor-sound-ride.js";
import { pictureSourceSec, PICTURE_SAMPLE_TOLERANCE_SEC } from "./editor-clip-speed.js";
import { timelinePictureLookFilters, type TimelinePictureLook } from "./editor-picture-look.js";
import { SEND_COPY, masterOutput, sendCopyMeter, sendCopyOutput, sendCopyScale, type SendCopyPass } from "./send-copy.js";
import { loudnessMeter } from "./master-loudness.js";
import { pictureReframeFilters } from "./editor-picture-reframe.js";
import { letterboxFilters, type TimelineLetterbox } from "./editor-letterbox.js";

/**
 * The cut (SPEC-013 §2.8, D9): derived from selections and scene order, never stored — a
 * stored sequence would be a second answer to what the film is. `cut.json` holds audio tracks
 * and their placement only (R-16). Pure and isomorphic: the Cut screen and the exporter both
 * derive from here.
 */

// ---------------------------------------------------------------------------
// Audio (R-17, R-18) — the one thing cut.json stores
// ---------------------------------------------------------------------------

export const AudioTrackKindSchema = z.enum(["dialogue", "score", "ambience"]);
export type AudioTrackKind = z.infer<typeof AudioTrackKindSchema>;

export const CutAudioSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("performance"), performanceId: PerformanceIdSchema }).strict(),
  z.object({ kind: z.literal("take"), takeId: TakeIdSchema }).strict(),
  z.object({ kind: z.literal("artifact"), artifactId: ArtifactIdSchema }).strict(),
]);
export const DialogueTimingIntentSchema = z.object({
  sourceRange: z.object({ inSec: z.number().finite().nonnegative(), outSec: z.number().finite().positive() }).strict()
    .refine(r => r.outSec > r.inSec, "outSec must exceed inSec").optional(),
  postHandle: z.object({ kind: z.enum(["tail", "reaction", "hold"]), durationSec: z.number().finite().nonnegative() }).strict().default({ kind: "tail", durationSec: 0 }),
  overflow: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("forbid") }).strict(),
    z.object({ mode: z.literal("across-cuts") }).strict(),
    z.object({ mode: z.literal("overlap"), withShotId: ShotIdSchema }).strict(),
  ]).default({ mode: "forbid" }),
}).strict();
export type DialogueTimingIntent = z.infer<typeof DialogueTimingIntentSchema>;

export const AudioEntrySchema = z
  .object({
    /** Placement is track-level against shot boundaries in v1 (§1.4). */
    shotId: ShotIdSchema.optional(),
    source: CutAudioSourceSchema.optional(),
    timing: DialogueTimingIntentSchema.optional(),
    /** Dialogue references the voice take; beds may reference a filed artifact. */
    takeId: TakeIdSchema.optional(),
    artifactId: ArtifactIdSchema.optional(),
    /** Dialogue: the speaking sheet, and the sheet version the voice was assigned at (R-18). */
    sheetId: SlugSchema.optional(),
    voiceAssignedAtVersion: z.number().int().min(1).optional(),
    offsetSec: z.number().min(0).default(0),
    note: z.string().optional(),
  })
  .strict().superRefine((entry, ctx) => {
    if ([entry.source, entry.takeId, entry.artifactId].filter(x => x !== undefined).length > 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["source"], message: "Use one audio source representation." });
    }
  });
export type AudioEntry = z.infer<typeof AudioEntrySchema>;
export function audioSourceOf(entry: AudioEntry): z.infer<typeof CutAudioSourceSchema> | null {
  return entry.source ?? (entry.takeId ? { kind: "take", takeId: entry.takeId } : entry.artifactId ? { kind: "artifact", artifactId: entry.artifactId } : null);
}


export const AudioTrackSchema = z
  .object({
    kind: AudioTrackKindSchema,
    label: z.string().min(1),
    entries: z.array(AudioEntrySchema),
  })
  .strict();
export type AudioTrack = z.infer<typeof AudioTrackSchema>;

// ---------------------------------------------------------------------------
// Placed clips (82a, then lanes) — the part of the cut whose position a person chooses
// ---------------------------------------------------------------------------

/**
 * An artifact placed on a lane for a window you dropped it in (82a, extended to lanes).
 *
 * It is deliberately small. A clip cites an artifact and says when, where and what to do with its
 * sound; it carries no provenance, no canon revision, no cost and no review, because nothing
 * about it was dispatched or judged — it is not a take and never becomes one. Deleting it removes
 * the placement and never the artifact.
 *
 * The kind is never stored, because the artifact already knows it. A lane therefore has no type
 * of its own: what a clip does at export time is read from the artifact it cites, which is why
 * one lane can hold a picture and the lane under it the sound split out of that same file.
 *
 * These are the only stored *positions* on the cut, and that is why they live on lanes of their
 * own: the picture stays derived (R-14), so there is still exactly one answer to where a shot
 * sits. `overlays` is the name the file has always used and keeps, so a cut.json written before
 * lanes existed still parses.
 */
/**
 * What a placed clip does with the sound its own file carries.
 *
 * `keep` is the default because a dropped artifact is something a person chose, unlike a
 * generated take — the spine exporter mutes those by default precisely because "the sound is the
 * model's invention", and that reasoning does not reach a file somebody filed and placed
 * themselves. `mute` and `only` are the two halves a split leaves behind: the picture stays where
 * it was and the sound becomes its own clip on the next lane down.
 */
export const ClipAudioModeSchema = z.enum(["keep", "mute", "only"]);
export type ClipAudioMode = z.infer<typeof ClipAudioModeSchema>;

/** Enough lanes to edit in and few enough that a bad number is refused rather than drawn. */
export const MAX_CLIP_LANE = 15;

export const CutOverlaySchema = z
  .object({
    id: prefixedIdSchema("ov"),
    artifactId: ArtifactIdSchema,
    startSec: z.number().min(0),
    endSec: z.number().positive(),
    /**
     * Which lane holds it, and so what composites over what: a higher lane is nearer the viewer,
     * the same convention every editor this cut can be handed to already uses.
     *
     * Defaulted, because every overlay filed before lanes existed was on the only lane there was.
     * Sound ignores it — mixed audio has no stacking — so a lane is a picture decision that
     * audio clips are merely organised by.
     */
    lane: z.number().int().min(0).max(MAX_CLIP_LANE).default(0),
    audio: ClipAudioModeSchema.default("keep"),
  })
  .strict()
  .refine((v) => v.endSec > v.startSec, {
    message: "endSec must be greater than startSec",
    path: ["endSec"],
  });
export type CutOverlay = z.infer<typeof CutOverlaySchema>;

/**
 * cut.json: audio placement (R-16) and overlays (82a). The picture sequence is still derived and
 * still deliberately absent — an overlay is laid *over* the film, never a statement of what it is.
 */
export const CutFileSchema = z
  .object({
    audio: z.array(AudioTrackSchema).default([]),
    /**
     * Defaulted, never required: this file is the read path for every production written before
     * overlays existed, and a cut.json that fails to parse is a production that loses its audio.
     */
    overlays: z.array(CutOverlaySchema).default([]),
  })
  .strict();
export type CutFile = z.infer<typeof CutFileSchema>;

// ---------------------------------------------------------------------------
// The derived picture cut (R-14, R-15, D9)
// ---------------------------------------------------------------------------

export interface CutEntry {
  sceneNumber: number;
  shot: Shot;
  /** Accepted/generated take identity. Imported timeline artifacts have media without a take. */
  takeId: string | null;
  take: Take | null;
  /** World-relative media path plus the segment range when the take is a pass segment. */
  media: { path: string; inSec?: number; outSec?: number } | null;
  durationSec: number;
  label: string;
}

/**
 * The part of an entry's file that plays, in seconds of that file: from the trim or the segment's
 * in-point to its out-point or the end of the shot's slot, whichever comes first — the window the
 * export conforms each clip to. The branch map's preview and the interactive package both play
 * it, so neither runs a take's discarded head or tail. `to` is absent when nothing bounds it.
 */
export function playbackWindow(entry: Pick<CutEntry, "media" | "durationSec">): { from: number; to?: number } | null {
  if (!entry.media) return null;
  const from = entry.media.inSec ?? 0;
  const slot = entry.durationSec > 0 ? from + entry.durationSec : Infinity;
  const to = Math.min(entry.media.outSec ?? Infinity, slot);
  return Number.isFinite(to) ? { from, to } : { from };
}

export interface DerivedCut {
  entries: CutEntry[];
  covered: number;
  gaps: number;
  totalSec: number;
  uncoveredSec: number;
}

/**
 * The shots of a production another production of the same world may copy (issue 2953), in story
 * order: each with an accepted clip that is that one shot's and holds its own file. A segment of
 * a longer pass and a pass over several shots are left out, as the cut leaves the second out:
 * neither is a file that shows the one shot. The Library lists these and the coordinator checks
 * a request against the same list, so a row offered is a row that copies.
 */
export function borrowableTakes(production: ProductionBundle): Array<{ scene: ProductionBundle["scenes"][number]; shot: Shot; take: Take & { media: string } }> {
  const takesById = new Map(production.takes.map((take) => [take.id, take]));
  const rows: Array<{ scene: ProductionBundle["scenes"][number]; shot: Shot; take: Take & { media: string } }> = [];
  for (const scene of sortScenes(production.scenes)) {
    let shots: Shot[];
    // A scene whose flow does not read has no story order to list its shots in.
    try { shots = orderedShots(scene); } catch { continue; }
    for (const shot of shots) {
      const takeId = production.selections[shot.id]?.acceptedTakeId ?? null;
      const take = takeId === null ? undefined : takesById.get(takeId);
      if (take && take.kind === "clip" && take.media !== undefined && !/[\\/:]/.test(take.media) && take.segment === undefined &&
          take.boardSheetParent !== true && take.coversShots.length === 1 && take.coversShots[0] === shot.id) {
        rows.push({ scene, shot, take: take as Take & { media: string } });
      }
    }
  }
  return rows;
}

export function deriveCut(production: ProductionBundle): DerivedCut {
  // Explicit scene order, with the birth number as the legacy fallback (issue #387): the
  // ordinary cut follows the same sequence every display shows.
  return deriveCutOver(production, sortScenes(production.scenes));
}

/**
 * One episode's cut (SPEC-023 R-24, issue #396): the same pure derivation, narrowed to the
 * episode's ordered `scenes` array — which is the membership and within-episode order authority
 * (R-12), so the deliverable and the board can never disagree. Ids the production does not know
 * are skipped here; they are named findings, and `episodeExportRefusals` blocks the encode.
 */
export function deriveEpisodeCut(production: ProductionBundle, episodeId: string): DerivedCut {
  const episode = production.episodes.find((e) => e.id === episodeId);
  const scenesById = new Map(production.scenes.map((s) => [s.id, s]));
  const scenes = (episode?.scenes ?? []).map((id) => scenesById.get(id)).filter((s) => s !== undefined);
  return deriveCutOver(production, scenes);
}

/**
 * Why one episode cannot export yet, or null when it can (SPEC-023 R-24): named refusals,
 * never a score. Gaps do not refuse — they become labelled slates, exactly as the
 * production-wide cut treats them — but an episode whose membership is contradictory must not
 * encode, because the file would silently disagree with the board that promised it.
 */
export function episodeExportRefusals(
  production: ProductionBundle,
  episodeId: string,
): { detail: string } | null {
  const episode = production.episodes.find((e) => e.id === episodeId);
  if (!episode) return { detail: `${episodeId} is not an episode of this production` };
  if (production.spine) {
    return {
      detail:
        "a spine production is cut against its track, and no episode-to-spine range authority exists yet — export the production-wide cut instead",
    };
  }
  if (episode.scenes.length === 0) return { detail: `${episode.title} has no scenes yet` };
  // A scene listed twice inside ONE episode passed every other refusal and rendered twice in
  // the encoded file — the same double-ownership problem wearing a single episode's name.
  const doubled = episode.scenes.find((id, index) => episode.scenes.indexOf(id) !== index);
  if (doubled !== undefined) {
    return { detail: `${episode.title} lists ${doubled} more than once; a scene is listed exactly once` };
  }
  const known = new Set(production.scenes.map((s) => s.id));
  const dangling = episode.scenes.filter((id) => !known.has(id));
  if (dangling.length > 0) {
    return { detail: `${episode.title} lists ${dangling.join(", ")}, which ${dangling.length === 1 ? "is not a scene" : "are not scenes"} in this production` };
  }
  for (const other of production.episodes) {
    if (other.id === episode.id) continue;
    const shared = episode.scenes.filter((id) => other.scenes.includes(id));
    if (shared.length > 0) {
      return { detail: `${shared.join(", ")} also belong${shared.length === 1 ? "s" : ""} to ${other.title}; a scene belongs to exactly one episode` };
    }
  }
  return null;
}

function deriveCutOver(production: ProductionBundle, scenes: readonly ProductionBundle["scenes"][number][]): DerivedCut {
  const takesById = new Map(production.takes.map((t) => [t.id, t]));
  const selectedFor = (shotId: string): Take | null => {
    const takeId = production.selections[shotId]?.acceptedTakeId ?? null;
    const take = takeId === null ? null : (takesById.get(takeId) ?? null);
    return take !== null &&
      take.kind === "clip" &&
      take.boardSheetParent !== true &&
      !(take.segment === undefined && take.coversShots.length > 1) &&
      take.coversShots.includes(shotId)
      ? take
      : null;
  };
  const entries: CutEntry[] = [];
  for (const scene of scenes) {
    const shots = orderedShots(scene);
    for (const [shotIndex, shot] of shots.entries()) {
      const selected = selectedFor(shot.id);
      const previousShot = shotIndex > 0 ? shots[shotIndex - 1] : undefined;
      const predecessorId = previousShot ? selectedFor(previousShot.id)?.id ?? null : null;
      // Scene edits can reorder or insert shots after review. A continuation only remains valid
      // while the exact take it extended is still selected immediately before it in this scene.
      const coversShot = selected?.coversShots.includes(shot.id) ?? false;
      const validContinuation =
        selected?.continuedFrom === undefined || selected.continuedFrom === predecessorId;
      const take = coversShot && validContinuation ? selected : null;
      /*
       * The in-point, on the story clock (R-8, #253).
       *
       * The shot's slot is still its authored duration -- the story orders the picture here, and
       * trim does not move a boundary. What it changes is which part of the take fills the slot,
       * so it only ever moves the window's start.
       *
       * `-to` is an absolute position in the source, verified against ffmpeg 8.1 rather than
       * assumed: `-ss 2 -to 6` yields exactly 4.0s, so advancing `inSec` past a segment's fixed
       * `outSec` shortens the window from the front instead of dragging it into the next shot.
       */
      const trim = production.selections[shot.id]?.trimInSec ?? 0;
      let media: CutEntry["media"] = null;
      if (take) {
        if (take.segment) {
          const pass = takesById.get(take.segment.passTakeId);
          const inSec = take.segment.inSec + trim;
          // A trim past the segment's own end leaves nothing to play, and an inverted window is
          // not something to hand an encoder. It becomes a gap, which R-15 already draws and
          // R-20 already slates -- the same answer the song clock gives.
          media =
            pass?.media && inSec < take.segment.outSec
              ? {
                  path: `productions/${production.meta.id}/takes/${pass.id}/${pass.media}`,
                  inSec,
                  outSec: take.segment.outSec,
                }
              : null;
        } else if (take.media) {
          // Unmeasured material bounds nothing (R-5a): absent is "not measured", never "zero".
          const measured = production.takeMediaInfo[take.id]?.mediaInfo.durationSec;
          const consumed = measured !== undefined && trim >= measured;
          // No `inSec` at all when nothing is trimmed, so trim adds nothing to the arguments of
          // an export that does not use it. (It once said the untrimmed export was byte-identical
          // to what this repo had always produced; conforming a clip to its shot's slot ended
          // that, and had to — the identical bytes were the ones that ignored the slot.)
          media = consumed
            ? null
            : {
                path: `productions/${production.meta.id}/takes/${take.id}/${take.media}`,
                ...(trim > 0 ? { inSec: trim } : {}),
              };
        }
      }
      const durationSec = resolvedAuthoredDuration(shot);
      entries.push({
        sceneNumber: scene.number,
        shot,
        takeId: take ? take.id : null,
        take,
        media,
        durationSec,
        label: `SHOT ${shot.number} · ${shot.title}`,
      });
    }
  }
  const gaps = entries.filter((e) => e.takeId === null);
  return {
    entries,
    covered: entries.length - gaps.length,
    gaps: gaps.length,
    totalSec: entries.reduce((a, e) => a + e.durationSec, 0),
    uncoveredSec: gaps.reduce((a, e) => a + e.durationSec, 0),
  };
}

// ---------------------------------------------------------------------------
// Export assembly (R-19..R-21, D10, D11): one encode, gaps as labelled slates
// ---------------------------------------------------------------------------

export const ExportPresetSchema = z.enum(["review-cut", "master", "vertical-master", "social-excerpt"]);
export type ExportPreset = z.infer<typeof ExportPresetSchema>;

export const PRESETS: Record<ExportPreset, { width: number; height: number; fps: FrameRate; crf: number }> = {
  "review-cut": { width: 1280, height: 720, fps: 24, crf: 28 },
  master: { width: 1920, height: 1080, fps: 24, crf: 18 },
  "vertical-master": { width: 1080, height: 1920, fps: 24, crf: 18 },
  "social-excerpt": { width: 1080, height: 1920, fps: 30, crf: 23 },
};

/**
 * How far before a clip's in-point the plain export starts reading its source (issue 3808): far
 * enough to hold the frame at or before the in-point in any film of a frame a second or more.
 */
export const PICTURE_SEEK_LEAD_SEC = 1;

// Three ticks per microsecond represent the Cut's 24, 25 and 30 fps and common
// 1001-based source rates exactly. At 24 fps a whole-microsecond clock can
// round a frame on the Viewer's tolerance boundary past it (#3828).
const PICTURE_CLOCK = "settb=expr=1/3000000";

/** Issue 1252: portrait productions start with a finishing preset, at their own frame rate. */
export function defaultExportPreset(production: { aspect?: string }): ExportPreset {
  return production.aspect === "9:16" ? "vertical-master" : "review-cut";
}

export type ExportItem =
  | { type: "clip"; path: string; inSec?: number; outSec?: number; durationSec: number; label: string }
  | { type: "slate"; label: string; durationSec: number }
  /**
   * Ground for a production that orders no picture (issue 453): black, and silent about it.
   *
   * Distinct from a slate rather than a slate with an empty label, because the two say opposite
   * things. A slate names work the story asked for and nobody has delivered; this names nothing,
   * because nothing was asked for — the clips are the film. Rendering the same black rectangle is
   * a coincidence, and folding them together would make "unfinished" and "finished" identical.
   */
  | { type: "black"; durationSec: number };

/**
 * One overlay, in the exporter's terms (82a): a file, a window, and whether it is a still.
 *
 * The distinction is the whole of it. A still has one frame and must be held for the film's
 * length so the window has something to show; a clip has its own timeline and must be *shifted*
 * to where it was placed, or it plays from the top of the film instead of from its own start.
 */
export interface ExportOverlay {
  path: string;
  startSec: number;
  endSec: number;
  still: boolean;
  /** Seconds into a video source where its window begins; absent reads as the top of the file. */
  sourceInSec?: number;
}

/** The first output sample at or after a timeline second. The monitor includes the start
 * and excludes the end, including legacy placements that fall between whole frames. Comparing
 * sample times handles a frame number whose round trip through seconds lands just off integer. */
function firstPictureFrame(seconds: number, rate: number): number {
  const below = Math.floor(seconds * rate);
  return below / rate < seconds ? below + 1 : below;
}

export interface ExportPlan {
  effectRender?: EffectRenderProjection;
  preset: ExportPreset;
  /** The production clock, which may differ from the preset's legacy default. */
  frameRate: FrameRate;
  items: ExportItem[];
  /** Laid over the assembled picture, in order; each covers only its own window. */
  overlays: ExportOverlay[];
  /** Mixed under the whole film, each delayed to its own window. */
  audio: ExportAudioClip[];
  totalSec: number;
  /**
   * Speech-first mixing (SPEC-038 R-14..R-17): where speech is expected and how far the
   * background drops. Absent on a legacy plan, which mixes exactly as it always did.
   */
  mix?: { speechFirst: boolean; duckingDb: number; lookAheadMs: number; releaseMs: number; limiterCeilingDb: number; targetLufs?: number };
  speech?: Array<{ startSec: number; endSec: number }>;
  /**
   * Cues to burn into the picture (SPEC-038 R-27): pixels in the output only. Absent on every
   * plan that delivers no burn-in, which leaves the video chain exactly as it was.
   */
  burnIn?: {
    style: { fontFamily: string; relativeSize: number; color: string; background: "none" | "box" | "outline"; bottomMargin: number };
    cues: Array<{ text: string; startSec: number; endSec: number }>;
  };
  /**
   * A grade and grain over the whole picture (SPEC-038 R-45..R-50). Absent on every plan whose film has
   * none, which leaves the video chain exactly as it was.
   */
  pictureLook?: TimelinePictureLook;
  /** Black bars at the top and bottom of every frame (SPEC-038 R-72). Absent, the video chain is as it was. */
  letterbox?: TimelineLetterbox;
}

// ---------------------------------------------------------------------------
// A production that is only media (issue 453)
// ---------------------------------------------------------------------------

/*
 * A production with no story still has a film: whatever somebody placed on a lane.
 *
 * The picture stays derived for a production that HAS a story — there is still exactly one answer
 * to what such a film is (R-14, D9), and none of this touches it. What it adds is the case that
 * derivation has nothing to work from: no scenes, so no shots, so no clock. Until now that meant
 * no timeline at all, because the ruler's only source was the sum of shot durations and every
 * gesture refuses at zero — you could not drop the first clip, which made the empty state a dead
 * end rather than a beginning.
 *
 * Two lengths, deliberately, because they answer different questions. The CANVAS is how much
 * timeline to draw: it has to extend past the last clip or there is nowhere to drop the next one.
 * The FILM is how long the thing actually is, and trailing empty canvas is not part of it — an
 * export that padded to the canvas would end in black nobody asked for, and would grow every time
 * the canvas did.
 */

/** Space kept past the last clip, so there is always somewhere to drop the next one. */
export const MEDIA_CANVAS_HEADROOM_SEC = 15;

/**
 * True when the production orders no picture of its own, so the clips ARE the film.
 *
 * Read off the derived cut rather than the production, because that is what both callers already
 * hold, and because "no entries" is the precise condition — a production with scenes that hold no
 * shots derives nothing either, and wants the same treatment as one with no scenes at all.
 */
export function isMediaOnly(cut: DerivedCut): boolean {
  return cut.entries.length === 0;
}

/**
 * How far the placed work reaches. Picture and sound both count: a bed laid past the last picture
 * is still part of the film, and cutting the film short of it would silently discard what someone
 * placed.
 */
export function placedExtentSec(placed: readonly { endSec: number }[]): number {
  return placed.reduce((furthest, one) => Math.max(furthest, one.endSec), 0);
}

/** Which artifact kinds are picture. A document is not a frame; audio has no picture to lay. */
const OVERLAY_STILL_KINDS: ReadonlySet<string> = new Set(["image", "board"]);

/** One clip's sound, in the exporter's terms: a file, a window, and how loud. */
export interface ExportAudioClip {
  path: string;
  startSec: number;
  endSec: number;
  gainDb: number;
  /** What the sound is for; only Music and Ambience are lowered under speech (SPEC-038 R-14). */
  role?: "dialogue" | "ambience" | "music" | "picture" | "unspecified";
  /** False on a sound whose track holds its level under speech, whatever its role (SPEC-038 R-53). */
  ducks?: false;
  /** Seconds into the source where the window starts; absent reads as the top of the file. */
  sourceInSec?: number;
  /**
   * The fades of the clip this sound came from, as windows in film seconds (SPEC-038 R-37, R-42).
   * They are the clip's and not this item's, so a delivery window that opens inside a fade, or a
   * source that ends before its clip does, leaves the slope where the whole film has it.
   */
  fadeIn?: SoundFadeWindow;
  fadeOut?: SoundFadeWindow;
  /** A gated clip's kept stretches, as windows in film seconds (SPEC-038 R-57). The clip's, like its fades: a part keeps the whole's. */
  gate?: SoundGateWindow[];
  /** Its track's rides and its own tamed dips, as windows in film seconds (SPEC-038 R-82, R-85). A part keeps the whole's, as a fade's. */
  rides?: SoundRideWindow[];  /**
   * A looped sound file's one pass, in seconds (SPEC-038 R-105): the sound plays from its in-point to
   * the end of its file, then from the top, for as long as its window runs. Absent plays the file once.
   */
  loopSec?: number;
}

/**
 * A clip's gate as an FFmpeg expression in film seconds (SPEC-038 R-57): the gate's floor, and the
 * rest of the way up inside a kept stretch, over the attack before one and the release after it.
 * The same lines `soundGateAt` draws for the browser. Only the stretches this item can hear are
 * written, and they are joined as a balanced tree of `max`: a take can keep dozens of stretches,
 * and one nested inside the next would be an expression as deep as it is long.
 */
function gateExpression(clip: ExportAudioClip): string | null {
  if (clip.gate === undefined) return null;
  const floor = Math.pow(10, SOUND_GATE.floorDb / 20), { attackSec: attack, releaseSec: release } = SOUND_GATE;
  let level = clip.gate.filter(window => window.endSec + release > clip.startSec && window.startSec - attack < clip.endSec).map(({ startSec: from, endSec: to }) =>
    `if(between(t,${from},${to}),1,if(between(t,${from - attack},${from}),1-((${from})-t)/${attack},if(between(t,${to},${to + release}),1-(t-(${to}))/${release},0)))`);
  while (level.length > 1) level = level.flatMap((value, i) => i % 2 ? [] : [i + 1 < level.length ? `max(${value},${level[i + 1]})` : value]);
  return `(${floor}+${1 - floor}*(${level[0] ?? "0"}))`;
}

/**
 * A clip's fade as an FFmpeg expression in film seconds, 0 through 1 (SPEC-038 R-37).
 *
 * The same two straight lines `soundFadeAt` draws for the browser, spelled for `volume=eval=frame`
 * after `adelay` has moved the clip to its window, so `t` is the film's clock as it is for the
 * duck. A fade that is over before the item starts, or begins after it ends, is left out: it
 * would multiply by one for the whole clip. Null when nothing is left, and the clip's chain is
 * then the one it always was.
 */
function fadeExpression(clip: ExportAudioClip): string | null {
  const lines: string[] = [];
  // An even-power fade is a quarter of a sine over the same line, as `soundFadeAt` draws it (R-54).
  const curve = (window: SoundFadeWindow, line: string) => window.power ? `sin(${line}*PI/2)` : line;
  if (clip.fadeIn && clip.fadeIn.startSec + clip.fadeIn.durationSec > clip.startSec) {
    lines.push(curve(clip.fadeIn, `clip((t-(${clip.fadeIn.startSec}))/${clip.fadeIn.durationSec},0,1)`));
  }
  if (clip.fadeOut && clip.fadeOut.startSec < clip.endSec) {
    lines.push(curve(clip.fadeOut, `clip(((${clip.fadeOut.startSec + clip.fadeOut.durationSec})-t)/${clip.fadeOut.durationSec},0,1)`));
  }
  return lines.length > 0 ? lines.join("*") : null;
}

/**
 * The ducking envelope as an FFmpeg expression in film seconds, 0 through 1 (SPEC-038 R-15).
 *
 * The browser evaluates `duckingEnvelope` from the same regions; this is the same piecewise
 * function spelled for `volume=eval=frame`, where `t` is the output timestamp because the
 * filter runs after `adelay` has moved the clip to its window.
 */
function duckingExpression(speech: ReadonlyArray<{ startSec: number; endSec: number }>, lookAheadSec: number, releaseSec: number): string {
  const regions = speech.map(({ startSec, endSec }) => {
    const from = Math.max(0, startSec - lookAheadSec);
    const inside = `between(t,${from},${endSec})`;
    if (releaseSec <= 0) return `if(${inside},1,0)`;
    return `if(${inside},1,if(between(t,${endSec},${endSec + releaseSec}),1-(t-${endSec})/${releaseSec},0))`;
  });
  return regions.length === 1 ? regions[0]! : regions.reduce((acc, region) => `max(${acc},${region})`);
}

/** What resolving a clip needs to know about the artifact it cites. */
type ClipArtifact = { id: string; file: string; kind: string; mediaInfo?: { hasAudio: boolean } };

/**
 * Lane first, then time.
 *
 * Both resolvers walk in this order so the picture composites bottom lane upward — a higher lane
 * is nearer the viewer — and two clips sharing a lane fall back to the order they play in. Audio
 * is merely organised by it: a mix has no stacking, so the lane changes nothing about how a sound
 * comes out, only where its clip is drawn.
 */
function byLaneThenStart(a: CutOverlay, b: CutOverlay): number {
  return (a.lane ?? 0) - (b.lane ?? 0) || a.startSec - b.startSec;
}

/**
 * Resolve the picture of each filed clip against the world's artifacts (82a).
 *
 * A clip citing an artifact this world does not have is dropped rather than guessed at, and one
 * citing something that is not picture — an audio file, a document — has no picture to lay, so
 * nothing is laid. A clip whose sound was split out keeps its picture here and is skipped only
 * when it is the sound half. All of it is silent and counted by the caller, never rendered as an
 * absence.
 */
/**
 * Where an artifact's bytes sit, relative to the world.
 *
 * A sidecar's `file` is a filename *within* `artifacts/` (R-WORLD-3) and the scanner files it
 * verbatim, so every consumer names the directory itself — the scan's own visual-asset list and
 * the spine exporter's master track both do. Omitting it hands ffmpeg a path one directory too
 * high and the encode dies on "No such file or directory" for a file that is plainly there.
 */
const artifactPath = (artifact: ClipArtifact): string => `artifacts/${artifact.file}`;

export function exportOverlays(
  overlays: readonly CutOverlay[],
  artifacts: readonly ClipArtifact[],
): ExportOverlay[] {
  const resolved: ExportOverlay[] = [];
  for (const overlay of [...overlays].sort(byLaneThenStart)) {
    // The sound half of a split carries no picture, even though it cites a file that has one.
    if ((overlay.audio ?? "keep") === "only") continue;
    const artifact = artifacts.find((a) => a.id === overlay.artifactId);
    if (artifact === undefined) continue;
    const still = OVERLAY_STILL_KINDS.has(artifact.kind);
    if (!still && artifact.kind !== "video") continue;
    resolved.push({ path: artifactPath(artifact), startSec: overlay.startSec, endSec: overlay.endSec, still });
  }
  return resolved;
}

/**
 * Resolve the sound of each filed clip (lanes).
 *
 * The mirror of `exportOverlays`, and deliberately a separate walk: picture composites and sound
 * mixes, which are different operations on different streams, so a single list that meant both
 * would have to be re-split by every caller anyway.
 *
 * A video contributes sound only when it is *known* to carry a stream. This is the same rule the
 * spine exporter learned the hard way: naming an audio input that is not there fails the whole
 * encode rather than the one clip, and an unprobed file is not evidence of audio. An artifact
 * filed as audio needs no probe — its kind is the evidence — so a machine with no ffprobe can
 * still lay a music bed.
 */
export function exportAudioClips(
  overlays: readonly CutOverlay[],
  artifacts: readonly ClipArtifact[],
): ExportAudioClip[] {
  const resolved: ExportAudioClip[] = [];
  for (const overlay of [...overlays].sort(byLaneThenStart)) {
    if ((overlay.audio ?? "keep") === "mute") continue;
    const artifact = artifacts.find((a) => a.id === overlay.artifactId);
    if (artifact === undefined) continue;
    const carries =
      artifact.kind === "audio" || (artifact.kind === "video" && artifact.mediaInfo?.hasAudio === true);
    if (!carries) continue;
    resolved.push({ path: artifactPath(artifact), startSec: overlay.startSec, endSec: overlay.endSec, gainDb: 0 });
  }
  return resolved;
}

/** Assemble from the derived cut: accepted material as clips, gaps as slates (D10, D11). */
export function buildExportPlan(
  cut: DerivedCut,
  preset: ExportPreset,
  overlays: readonly ExportOverlay[] = [],
  audio: readonly ExportAudioClip[] = [],
  frameRate: FrameRate = PRESETS[preset].fps,
): ExportPlan {
  /*
   * Nothing derived, so the placed work is the whole film (issue 453): one black bed as long as
   * the furthest thing reaches, with the clips laid over it exactly as they are laid over a
   * derived picture. The overlay and audio machinery below needs no special case — it already
   * works in absolute time and has never known what a shot is.
   *
   * An empty plan cannot be the answer here: `concat=n=0` is not a filter graph, so a production
   * with no story would fail the encode rather than export what it has.
   */
  if (isMediaOnly(cut)) {
    const film = placedExtentSec([...overlays, ...audio]);
    return {
      preset,
      frameRate,
      items: film > 0 ? [{ type: "black" as const, durationSec: film }] : [],
      overlays: [...overlays],
      audio: [...audio],
      totalSec: film,
    };
  }
  const items: ExportItem[] = cut.entries.map((entry) => {
    // Empty timeline space a saved timeline resolved (SPEC-037 R-21) is black: nothing asked for
    // picture there, so there is no shot to name on a slate.
    if ((entry as { hole?: boolean }).hole === true) return { type: "black" as const, durationSec: entry.durationSec };
    if (entry.media) {
      return {
        type: "clip" as const,
        path: entry.media.path,
        ...(entry.media.inSec !== undefined ? { inSec: entry.media.inSec } : {}),
        ...(entry.media.outSec !== undefined ? { outSec: entry.media.outSec } : {}),
        durationSec: entry.durationSec,
        label: entry.label,
      };
    }
    // A black slate reading "SHOT 15 · 6.0s" beats a silent omission (R-20, D10).
    return { type: "slate" as const, label: `${entry.label} · ${entry.durationSec.toFixed(1)}s`, durationSec: entry.durationSec };
  });
  return { preset, frameRate, items, overlays: [...overlays], audio: [...audio], totalSec: cut.totalSec };
}

/**
 * One ffmpeg invocation for the whole plan (D11): slates from the lavfi color source with a
 * drawtext label; clips trimmed by their ranges; everything concatenated in a single encode.
 */
export interface EffectAlphaInput {
  blendMode?: PictureBlendMode;
  /** This file holds an active run only. Its omitted mask samples are transparent. */
  transparentOutsideWindow?: true;
  /** Absent for the final composition layer; a clip id for a source-atop picture layer. */
  pictureClipId?: string;
  path: string;
  startFrame: number;
  endFrame: number;
}

/** Masked merges need a transparent sample on every backdrop frame. Synthesize the inactive
 * margins at composition time instead of storing and decoding them in an alpha intermediate. */
function maskedAlphaClock(alpha: EffectAlphaInput, from: number, to: number, deliveryStart: number) {
  if (!alpha.transparentOutsideWindow) return `setpts=N+${alpha.startFrame - deliveryStart}`;
  const before = alpha.startFrame - from, after = to - alpha.endFrame;
  const pad = before || after ? `setpts=N,tpad=start=${before}:stop=${after}:color=black@0,` : "";
  return `${pad}setpts=N+${from - deliveryStart}`;
}

/** A picture's opacity and fades as one expression of `N`, the frame counted from `first`. */
function pictureWeightExpression(picture: RenderPictureLayer, first: number): string {
  return [picture.opacity ?? 1, picture.fadeIn ? `max(0,min(1,(N+${first}-${picture.fadeIn.startFrame})/${picture.fadeIn.durationFrames}))` : "1",
    picture.fadeOut ? `1-max(0,min(1,(N+${first}-${picture.fadeOut.startFrame})/${picture.fadeOut.durationFrames}))` : "1"].map(value => `(${value})`).join("*");
}

/**
 * The same weight on a picture's own frames, the first of them `from`. ffmpeg's fade does it
 * without reading a pixel twice, and steps by a whole 65536th a frame: past 256 frames, or where
 * the export begins inside a fade, the expression above is the one that stays exact.
 */
function pictureWeightFilters(picture: RenderPictureLayer, from: number): string {
  // A fade in that ended before the export begins has nothing left to do.
  const fadeIn = picture.fadeIn && picture.fadeIn.startFrame + picture.fadeIn.durationFrames > from ? picture.fadeIn : undefined, fadeOut = picture.fadeOut;
  const counted = (fade?: { startFrame: number; durationFrames: number }) => !fade || fade.startFrame >= from && fade.durationFrames <= 256;
  if (!counted(fadeIn) || !counted(fadeOut)) return `geq=interpolation=nearest:r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${pictureWeightExpression(picture, from)}',`;
  return [fadeIn ? `fade=t=in:start_frame=${fadeIn.startFrame - from}:nb_frames=${fadeIn.durationFrames}:alpha=1,` : "",
    fadeOut ? `fade=t=out:start_frame=${fadeOut.startFrame - from}:nb_frames=${fadeOut.durationFrames}:alpha=1,` : "",
    picture.opacity !== undefined && picture.opacity !== 1 ? `colorchannelmixer=aa=${picture.opacity},` : ""].join("");
}

/** Alpha files are derived, bounded job intermediates, never authored timeline sources. */
function effectPictureGraph(plan: ExportPlan, worldDir: string, slateFont: string, alpha: readonly EffectAlphaInput[], args: string[], filters: string[]): { last: string; inputIndex: number } {
  const projection = plan.effectRender!;
  const { width, height, frameRate: fps, startFrame, endFrame } = projection;
  const duration = (endFrame - startFrame) / fps;
  let inputIndex = 0, last = "effectGround";
  args.push("-f", "lavfi", "-t", String(duration), "-i", `color=c=black:s=${width}x${height}:r=${fps}`);
  filters.push(`[${inputIndex++}:v]format=gbrap[${last}]`);
  const blending = projection.pictureLayers.some(picture => picture.fadeIn || picture.fadeOut || picture.blendMode && picture.blendMode !== "normal" || picture.opacity !== undefined && picture.opacity !== 1);
  const tracks = new Map<string, Array<{ source: string; label: string; picture: RenderPictureLayer; rect: { x: number; y: number }; from: number; to: number }>>();
  for (const [number, picture] of projection.pictureLayers.entries()) {
    const from = Math.max(startFrame, picture.startFrame), to = Math.min(endFrame, picture.endFrame);
    if (from >= to) continue;
    const count = to - from, shiftFrames = from - startFrame, seconds = count / fps;
    let source = `ep${number}`;
    let rect = { x: 0, y: 0, width, height };
    if (picture.kind === "slate") {
      assertSlateLabelSupported(picture.label);
      args.push("-f", "lavfi", "-t", String(seconds), "-i", `color=c=black:s=${width}x${height}:r=${fps}`);
      filters.push(`[${inputIndex++}:v]drawtext=expansion=none:fontfile=${ffmpegFilterPath(slateFont)}:text='${ffmpegDrawtextText(picture.label)}':fontcolor=${EFFECT_SLATE_STYLE.colour}:fontsize=${EFFECT_SLATE_STYLE.fontSize}:x=(w-tw)/2:y=(h-th)/2,format=gbrap,settb=expr=1/${fps},setpts=N+${shiftFrames}[${source}]`);
    } else {
      if (!picture.path || !picture.sourceSize) throw new Error(`Picture ${picture.clipId} needs measured dimensions before effect export`);
      rect = containedPictureRect(picture.sourceSize.width, picture.sourceSize.height, width, height);
      let sourceAt = 0;
      const speed = picture.still ? 1 : picture.speed ?? 1, reverse = !picture.still && picture.reverse === true;
      // A still is read once and held. Looped, it was decoded and scaled again for every frame.
      if (!picture.still) {
        // Backwards, the frames are read forwards from the last one shown and then turned round.
        sourceAt = pictureSourceSec(picture, reverse ? to - 1 : from, fps);
        sourceAt = Math.max(0, picture.sourceOutSec === undefined ? sourceAt : Math.min(sourceAt, picture.sourceOutSec - 0.0001));
        if (picture.sourceOutSec !== undefined) args.push("-to", String(picture.sourceOutSec));
      }
      args.push("-i", `${worldDir}/${picture.path}`);
      // A reframed or mirrored picture is cut and turned on its own frames, in planar RGB where
      // every column is its own, before anything scales it: the window then fills the place the
      // whole picture had, as the Viewer draws it (SPEC-038 R-69). Nothing for a clip with neither.
      const framed = pictureReframeFilters(picture);
      if (picture.still && picture.motion) {
        // zoompan places its window on whole source pixels, so it reads the picture at twice the
        // size: the move then steps by half a delivered pixel, where a same-size source shakes.
        // It moves across the picture as the crop and the mirror left it, which is the Viewer's reading.
        const a = pictureMotionAt(picture.motion, 0), b = pictureMotionAt(picture.motion, 1);
        const progress = `(on+${from - picture.startFrame})/${Math.max(1, picture.endFrame - picture.startFrame)}`, along = (start: number, end: number) => `(${start})+(${end - start})*${progress}`;
        filters.push(`[${inputIndex++}:v]format=gbrap,${framed}scale=${rect.width * 2}:${rect.height * 2}:flags=bicubic,setsar=1,zoompan=z='${along(a.zoom, b.zoom)}':x='(iw-iw/zoom)*(${along(a.x, b.x)})':y='(ih-ih/zoom)*(${along(a.y, b.y)})':d=${count}:s=${rect.width}x${rect.height}:fps=${fps},trim=end_frame=${count},settb=expr=1/${fps},setpts=N+${shiftFrames}[${source}]`);
      } else {
        // Keep the last source frame at or before the production sample, including a non-aligned
        // in-point. Input seeking would discard that predecessor and pick the following frame.
        // The stamps are read on a finer clock than the source's own. `setpts` drops what is
        // left of a tick, and in the source's ticks (a millisecond in Matroska, a whole frame in
        // a film whose time base is its frame rate) that moved a frame which starts just after a
        // sample onto it: a reversed film opened a frame late, and so did a film of frame-long
        // ticks trimmed anywhere its in-point was not a whole number of them (issue 3808).
        // So the stamps go to the picture clock first, and a frame within the Viewer's own tolerance
        // of the sample counts as on it. A frame that starts exactly on a sample (every other
        // one at 2x) then falls the same way in the Viewer and here (SPEC-037 R-40).
        // Its last frame is also held before the frames are counted, not only after. `fps` ends
        // its output where the source ends, rounded as every stamp is, and at 4x the last source
        // frames sit closer than the film's: the frame the film should end on was never let out,
        // and the hold after it held the frame before.
        const retime = speed === 1 && !reverse ? `${PICTURE_CLOCK},setpts=PTS-STARTPTS-${sourceAt + PICTURE_SAMPLE_TOLERANCE_SEC}/TB`
          : `${PICTURE_CLOCK},setpts=(PTS-STARTPTS-${sourceAt + PICTURE_SAMPLE_TOLERANCE_SEC}/TB)/${speed},tpad=stop_mode=clone:stop_duration=${seconds + 1}`;
        const conform = `${retime},fps=fps=${fps}:round=up:start_time=0,tpad=stop_mode=clone:stop_duration=${seconds},trim=end_frame=${count}`;
        const sized = `format=gbrap,${framed}scale=${rect.width}:${rect.height}:flags=bilinear,setsar=1`;
        // `reverse` holds every frame it turns round, so it takes them as the source made them,
        // before they are scaled to the frame and given an alpha plane.
        filters.push(`[${inputIndex++}:v]${reverse ? `${conform},reverse,${sized}` : `${sized},${conform}`},settb=expr=1/${fps},setpts=N+${shiftFrames}[${source}]`);
      }
      for (const [layer, overlay] of alpha.filter(value => value.pictureClipId === picture.clipId).entries()) {
        args.push("-i", overlay.path);
        const effect = `ea${number}_${layer}`, mask = `em${number}_${layer}`, next = `es${number}_${layer}`;
        filters.push(`[${inputIndex++}:v]format=gbrap,settb=expr=1/${fps},${maskedAlphaClock(overlay, from, to, startFrame)},split[${effect}][${mask}Source]`);
        filters.push(`[${mask}Source]alphaextract,format=gbrap[${mask}]`);
        // Source-atop preserves the picture's alpha. Multiplying both alphas and then using
        // ordinary overlay would wrongly increase coverage at transparent edges (R-18).
        if (overlay.blendMode && overlay.blendMode !== "normal") {
          filters.push(`[${source}]split[${next}Base][${next}Backdrop]`);
          filters.push(`[${next}Backdrop][${effect}]blend=all_mode=${overlay.blendMode === "add" ? "addition" : "screen"}:shortest=1[${next}Blend]`);
          filters.push(`[${next}Base][${next}Blend][${mask}]maskedmerge=planes=7[${next}]`);
        } else filters.push(`[${source}][${effect}][${mask}]maskedmerge=planes=7[${next}]`);
        source = next;
      }
    }
    const next = `ec${number}`;
    if (blending) {
      const entry = { source, label: next, picture, rect, from, to };
      const track = tracks.get(picture.trackId);
      if (track) track.push(entry);
      else tracks.set(picture.trackId, [entry]);
      continue;
    }
    // FFmpeg 6's overlay enable counter can diverge when its secondary stream starts late.
    // Recover the exact delivery frame from the master timestamp; rounding also avoids a
    // decimal-second boundary dropping the first frame at rates such as 24 or 30 fps.
    filters.push(`[${last}][${source}]overlay=x=${rect.x}:y=${rect.y}:format=gbrp:alpha=straight:eof_action=pass:enable='gte(round(t*${fps}),${shiftFrames})*lt(round(t*${fps}),${to - startFrame})'[${next}]`);
    last = next;
  }
  for (const [index, entries] of [...tracks.values()].entries()) {
    const styled = entries.filter(entry => entry.picture.blendMode && entry.picture.blendMode !== "normal");
    const straight = `transitionStraight${index}`, next = `transitionTrack${index}`;
    if (!styled.length) {
      // Nothing here reads the tracks beneath, so each picture is weighted on its own frames and
      // joins the track only while it is on screen. Carried at full size for the whole film, as
      // a picture that blends must be, fifty stills took hours to export. The base settles its
      // format inside the source: left to the input it arrives with no alpha, and an opaque
      // base hides every track beneath this one.
      args.push("-f", "lavfi", "-t", String(duration), "-i", `color=c=black@0:s=${width}x${height}:r=${fps},format=gbrap`);
      let track = `transitionBase${index}`;
      filters.push(`[${inputIndex++}:v]format=gbrap[${track}]`);
      // Touching clips contribute in sequence. Concatenate their exact frames so one crossfade
      // doesn't send every frame of the film through a separate addition filter for every clip.
      for (let first = 0; first < entries.length;) {
        let end = first + 1;
        while (end < entries.length && entries[end - 1]!.to === entries[end]!.from) end++;
        const count = end - first;
        let inputs = "";
        for (let i = first; i < end; i++) {
          const { source, picture, rect, from, to } = entries[i]!;
          const label = `pictureWeighted${index}_${i}`;
          // A source ending before its in-point can yield no frames to clone. Keep its empty
          // slot transparent so the next picture still starts at its authored frame.
          const clock = count > 1 ? `,tpad=stop=${to - from}:color=black@0,trim=end_frame=${to - from},setpts=PTS-STARTPTS` : "";
          filters.push(`[${source}]${pictureWeightFilters(picture, from)}premultiply=inplace=1,pad=${width}:${height}:${rect.x}:${rect.y}:color=black@0${clock}[${label}]`);
          inputs += `[${label}]`;
        }
        if (count > 1) {
          const run = `[pictureRun${index}_${first}]`;
          // Concat uses microseconds. Restore the production clock from the frame count, including
          // one-frame clips and delivery windows starting partway through the production.
          filters.push(`${inputs}concat=n=${count}:v=1:a=0,settb=expr=1/${fps},setpts=N+${entries[first]!.from - startFrame}${run}`);
          inputs = run;
        }
        const sum = `transitionSum${index}_${first}`;
        filters.push(`[${track}]${inputs}blend=all_mode=addition:eof_action=pass[${sum}]`); track = sum;
        first = end;
      }
      filters.push(`[${track}]unpremultiply=inplace=1[${straight}]`);
      filters.push(`[${last}][${straight}]overlay=0:0:format=gbrp:alpha=straight:eof_action=pass[${next}]`); last = next;
      continue;
    }
    filters.push(`[${last}]split=${styled.length + 1}[trackBase${index}]${styled.map((_, i) => `[trackBackdrop${index}_${i}]`).join("")}`);
    last = `trackBase${index}`;
    let styleIndex = 0;
    const pictures = entries.map(({ label, picture, rect, from, to, ...entry }, i) => {
      const prefix = `pictureStyle${index}_${i}`;
      filters.push(`[${entry.source}]pad=${width}:${height}:${rect.x}:${rect.y}:color=black@0,setpts=PTS-STARTPTS,tpad=start=${from - startFrame}:stop=${endFrame - to}:color=black@0,trim=end_frame=${endFrame - startFrame},settb=expr=1/${fps},setpts=N[${label}]`);
      let source = label;
      if (picture.blendMode && picture.blendMode !== "normal") {
        filters.push(`[${source}]split[${prefix}Colour][${prefix}MatteSource]`);
        filters.push(`[${prefix}MatteSource]alphaextract[${prefix}Matte]`);
        filters.push(`[trackBackdrop${index}_${styleIndex++}][${prefix}Colour]blend=all_mode=${picture.blendMode === "add" ? "addition" : "screen"}:shortest=1,format=gbrp[${prefix}Blend]`);
        filters.push(`[${prefix}Blend][${prefix}Matte]alphamerge[${prefix}Straight]`);
        source = `${prefix}Straight`;
      }
      // Each source blends against the same lower-track backdrop. Weight premultiplied
      // contributions, then composite the track once: opaque crossfades never dim midway.
      // These are exact pixel reads. Older geq bilinear sampling clamps edge coordinates to
      // the preceding pixel, changing picture alpha and colour even at integer coordinates.
      filters.push(`[${source}]geq=interpolation=nearest:r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${pictureWeightExpression(picture, startFrame)}',premultiply=inplace=1[${prefix}Weighted]`);
      return `${prefix}Weighted`;
    });
    let track = pictures[0]!;
    for (let number = 1; number < pictures.length; number++) {
      const sum = `transitionSum${index}_${number}`;
      filters.push(`[${track}][${pictures[number]}]blend=all_mode=addition:shortest=1[${sum}]`); track = sum;
    }
    filters.push(`[${track}]unpremultiply=inplace=1[${straight}]`);
    filters.push(`[${last}][${straight}]overlay=0:0:format=gbrp:alpha=straight:eof_action=pass[${next}]`); last = next;
  }
  for (const [layer, composition] of alpha.filter(value => value.pictureClipId === undefined).entries()) {
    args.push("-i", composition.path);
    const plate = `compositionAlpha${layer}`, next = `effectComposition${layer}`;
    const nonNormal = composition.blendMode && composition.blendMode !== "normal";
    const clock = nonNormal ? maskedAlphaClock(composition, startFrame, endFrame, startFrame) : `setpts=N+${composition.startFrame - startFrame}`;
    filters.push(`[${inputIndex++}:v]format=gbrap,settb=expr=1/${fps},${clock}[${plate}]`);
    if (nonNormal) {
      filters.push(`[${last}]split[${next}Base][${next}Backdrop]`);
      filters.push(`[${plate}]split[${next}Colour][${next}MaskSource]`);
      filters.push(`[${next}MaskSource]alphaextract,format=gbrap[${next}Mask]`);
      filters.push(`[${next}Backdrop][${next}Colour]blend=all_mode=${composition.blendMode === "add" ? "addition" : "screen"}:shortest=1[${next}Blend]`);
      filters.push(`[${next}Base][${next}Blend][${next}Mask]maskedmerge=planes=7[${next}]`);
    } else filters.push(`[${last}][${plate}]overlay=0:0:format=gbrp:alpha=straight:eof_action=pass:enable='gte(round(t*${fps}),${composition.startFrame - startFrame})*lt(round(t*${fps}),${composition.endFrame - startFrame})'[${next}]`);
    last = next;
  }
  // Convert the finished RGB picture before the look, subtitles or copy resize.
  // Implicit conversion can write BT.601 pixels without any colour tags (#3839).
  // Limit the picture here. An output -frames:v can stop the muxer before the last AAC packet (#3828).
  filters.push(`[${last}]trim=end_frame=${endFrame - startFrame},scale=out_color_matrix=bt709:out_range=tv,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1[hd]`);
  return { last: "hd", inputIndex };
}

/**
 * What every sound is converted to before the mix, and so what the film's sound is: 48 kHz in two
 * channels. `pan` and not `aformat`, for the one-channel sound: `aformat` puts it 3 dB down in each
 * channel, and the Viewer plays it at full level in both. Named channels let one step serve any
 * source without knowing its layout: a one-channel sound is its centre, so it lands whole in both;
 * a stereo one has no centre and passes as it is; surround keeps its front three.
 */
export const MIX_FORMAT = "aresample=48000,pan=stereo|FL=FL+FC|FR=FR+FC";

/**
 * Raised whenever the same sounds would mix to different samples. 2 is `MIX_FORMAT` on every sound
 * (SPEC-038 R-51). The sound analysis folds it into its decoder identity. Without it, an analysis
 * made on the mix before would pass for the mix after wherever the observed format is the same: a
 * film whose first sound was already 48 kHz stereo, whose one-channel sounds are now 3 dB up.
 * 3 is a delayed sound's timestamps counted again from its samples (R-19): the films it mends
 * were mixed with a take's sound at their start, or with none.
 * 4 places clips in samples and compensates the lookahead of every film limiter (#3828).
 * 5 decodes the lead into a movie's audio trim before cutting its first samples (#3828).
 * 6 evaluates speech ducking on the same short blocks as fades (#3828).
 * 7 carries a mixed film's silent tail through its final picture (#3828).
 */
export const MIX_GRAPH_REVISION = 7;

/** The mix's peak protection (R-17): a ceiling in dB, held by a limiter that never changes the level beneath it. */
export function limiterFilter(ceilingDb: number): string {
  return `alimiter=limit=${Math.pow(10, ceilingDb / 20).toFixed(6)}:level=false:latency=true`;
}

/**
 * What a master's loudness asks of the audio graph (R-107, R-109): the gain its loudness pass found,
 * and a meter at the end of the chain. The pass itself is a meter alone; the encode carries the gain
 * and meters what it delivers, which costs nothing, since the meter passes the sound through.
 */
export interface MasterLoudnessPass { gainDb?: number; meterFile?: string }

/** How much past its window a placed picture is read in a plain export: see its use. */
const OVERLAY_READ_MARGIN_SEC = 1;

/** The canonical audible graph shared by export and SPEC-053 analysis. Paths are resolved by the host.
 * Optional contribution taps preserve the complete mix; callers must consume every tap.
 * `preLimiter` replaces the final filter only when reconstructing a source's contribution. */
export function buildCanonicalAudioGraph(plan: Pick<ExportPlan, "audio" | "mix" | "speech" | "totalSec">,
  paths: readonly string[], inputIndex = 0, tapContributions = false,
  /** A copy that fits a size: its first pass meters the mix, its second may raise it (issue 3430). */
  copy?: SendCopyPass,
  /** A master with a target (SPEC-038 R-107): its loudness pass meters the mix, and the export then brings it there by a gain. */
  master?: MasterLoudnessPass): {
    args: string[]; filters: string[]; hasAudio: boolean; preLimiter: string; limiter: string;
  } {
  if (paths.length !== plan.audio.length) throw new Error("Every canonical audio input needs a resolved path");
  const args: string[] = [], filters: string[] = [], audioLabels: string[] = [];
  /*
   * Speech-first mixing (SPEC-038 R-14, R-15). A Music or Ambience clip under expected speech is
   * lowered by the production's ducking figure along the same look-ahead and release envelope the
   * browser applies, as a per-frame volume expression in film seconds. A plan with no speech, or
   * no mix at all, emits the plain `volume=<gain>dB` it always did.
   */
  const speech = plan.mix?.speechFirst && plan.mix.duckingDb ? (plan.speech ?? []) : [];
  plan.audio.forEach((clip, i) => {
    const index = inputIndex + i;
    const d = Math.max(clip.endSec - clip.startSec, 0);
    /*
     * A loop reads its file again from the top for as long as its window runs (R-105). The demuxer
     * does the looping, so the in-point below is a seek into the first pass and the next passes
     * start at the file's top, which is what a loop drawn from partway in plays. An endless input
     * is bounded at the read, its window and a second past it, as an overlay's is: the chain's
     * trim cuts it to the frame, and the margin keeps a seek's late first sample inside the read.
     */
    if (clip.loopSec !== undefined) args.push("-stream_loop", "-1");
    // A direct seek into AAC can lose the opening samples of the word.
    // Decode a short lead, trimming by timestamp before resetting the
    // clock so a stream that starts late keeps all of its available sound.
    const sourceIn = clip.sourceInSec ?? 0;
    const lead = clip.loopSec === undefined && /\.(mp4|m4v|mov|m4a)$/i.test(clip.path) ? Math.min(sourceIn, .25) : 0;
    if (sourceIn > lead) args.push("-ss", lead ? (sourceIn - lead).toFixed(6) : String(sourceIn));
    if (clip.loopSec !== undefined) args.push("-t", String(Number((d + OVERLAY_READ_MARGIN_SEC).toFixed(6))));
    args.push("-i", paths[i]!);
    // One frame at 24 fps is exactly 2,000 samples, but not a whole millisecond.
    const delaySamples = Math.round(clip.startSec * 48000);
    const regions = (clip.role === "music" || clip.role === "ambience") && clip.ducks !== false
      ? speech.filter(region => region.endSec + plan.mix!.releaseMs / 1000 > clip.startSec &&
        region.startSec - plan.mix!.lookAheadMs / 1000 < clip.endSec) : [];
    const volume = regions.length
      ? `volume=eval=frame:volume='pow(10,(${clip.gainDb}+(${plan.mix!.duckingDb})*(${duckingExpression(regions, plan.mix!.lookAheadMs / 1000, plan.mix!.releaseMs / 1000)}))/20)'`
      : `volume=${clip.gainDb}dB`;
    /*
     * FFmpeg evaluates volume once per audio frame. A 4,096-sample frame can swallow
     * the whole 80 ms look-ahead. Group the bed before its delay so the leading
     * silence of a late clip stays cheap. Keep both expressions on the film clock.
     * A fade can start partway up a slope, which `afade` cannot represent.
     *
     * The fade remains last and reuses those same blocks. Regrouping them
     * back to 1,024 made FFmpeg n8.1.2 stop the film's closing `apad` early: a four-second film
     * came out 3.54 seconds long. Keep one regroup per chain.
     */
    // A gate shares the fade's stage (R-57): it too moves faster than a decoder's frame, and one regroup a chain is the rule above.
    // So does a ride (R-82): a 10 dB rise over half a second at the decoder's frame is a staircase of half-decibel steps.
    const fade = [fadeExpression(clip), gateExpression(clip), soundRideExpression(clip.rides, clip)].filter((part): part is string => part !== null).join("*") || null;
    const blocks = "asetnsamples=n=64:p=0,";
    const faded = fade === null ? "" : `,${regions.length ? "" : blocks}volume=eval=frame:volume='${fade}'`;
    /*
     * Every sound is brought to the film's format before anything else is done to it (SPEC-038
     * R-51). FFmpeg's mixer takes its sample rate and channel count from its first input and
     * converts the rest to that, so a film whose first sound was a voice take, 24 kHz in one
     * channel, was mixed whole at 24 kHz in one channel: its music lost everything above 12 kHz
     * and its stereo, and a film was delivered that way before anyone measured it. Converting
     * after the mixer does not mend this; it converts a mix already made narrow. So the step
     * heads each chain, which also leaves the fade the last stage, as it has to be.
     *
     * After the delay the chain's timestamps are counted again from its samples (R-19). A take's
     * own file holds picture as well as sound, and a clip cut from partway into one delivers its
     * first sound late: the seek has to read picture up to the in-point before any sound comes.
     * `adelay`, asked for output before that first frame, writes its silence with no timestamps
     * at all, and the film's closing `atrim` throws frames like that away. So a film whose only
     * sound was one such clip played it from the film's first frame and ended early by the delay,
     * and a film with two of them and nothing placed at its start came out silent, one second
     * long. The samples were always right and in order; only their clock was wrong, and counting
     * it from them is exact. The expressions after this read `t`, which is now the film's clock
     * on every such film and is what it always was on the rest.
     */
    /*
     * Each pass of a loop counts its timestamps from the file's top again, so the chain's trim, which
     * reads them, saw the second pass as earlier than the first and let a seven-second window run to
     * ten. A loop's clock is counted from its samples before anything reads it (R-105); a sound read
     * once keeps the clock it always had, which the delay below relies on.
     */
    const counted = clip.loopSec !== undefined ? "asetpts=N/SR/TB," :
      lead ? `atrim=start=${lead.toFixed(6)},asetpts=PTS-STARTPTS,` : "";
    filters.push(
      `[${index}:a]${counted}${MIX_FORMAT},apad=whole_dur=${d},atrim=duration=${d},asetpts=PTS-STARTPTS,${regions.length ? blocks : ""}adelay=${delaySamples}S:all=1,asetpts=N/SR/TB,${volume}${faded}[ac${i}]`,
    );
    if (tapContributions) filters.push(`[ac${i}]asplit[am${i}][at${i}]`);
    audioLabels.push(tapContributions ? `[am${i}]` : `[ac${i}]`);
  });
  let preLimiter = "", limiter = "";
  if (audioLabels.length > 0) {
    // One clip needs no mixer; asking amix for a single input is a filter that does nothing.
    const mixed = audioLabels.length === 1 ? audioLabels[0]! : "[amix]";
    if (audioLabels.length > 1) {
      // With delayed voices and a ducked bed, FFmpeg sometimes ended the audio
      // at the last voice despite the final apad (#3828). Give the mixer an
      // input that lasts the whole Cut when every real clip ends early.
      const silentTail = plan.audio.every(clip => clip.endSec < plan.totalSec);
      if (silentTail) {
        filters.push(`anullsrc=r=48000:cl=stereo:d=${plan.totalSec}[silence]`);
        audioLabels.unshift("[silence]");
      }
      filters.push(
        `${audioLabels.join("")}amix=inputs=${audioLabels.length}:normalize=0:duration=${silentTail ? "first" : "longest"}[amix]`,
      );
    }
    // Conformed to the film, so a sound placed near the end cannot extend it and one that stops
    // early does not shorten it. Peak protection last (R-17): the same ceiling the browser's
    // limiter holds, applied after every gain and duck, and transparent when nothing reaches it.
    preLimiter = `${mixed}apad=whole_dur=${plan.totalSec},atrim=duration=${plan.totalSec},asetpts=PTS-STARTPTS`;
    limiter = limiterFilter(plan.mix?.limiterCeilingDb ?? -1);
    /*
     * A master with a target is brought to it by a gain (R-107), and a copy's second pass raises a
     * quiet mix (issue 3430); a copy of a master with a target raises what is left. Both figures were
     * measured after the mix's limiter, so both are applied after it, to the signal that was
     * measured. Ahead of it, a gain that lowered a mix already in its limiter took the limiting away
     * with it: a mix measured at −3.2 LUFS, lowered 15 dB toward −18.2, came out at −6.1 (codex on
     * PR 3695). A raise then meets a second limiter, which holds only the peaks the raise lifts past
     * it. A master that asks for neither is the graph it always was.
     */
    const masterDb = master?.gainDb ?? 0;
    const copyDb = copy?.pass === 2 && copy.gainDb !== undefined && copy.gainDb > 0 ? copy.gainDb : 0;
    const gainDb = Math.round((masterDb + copyDb) * 10) / 10;
    // A raised sound holds its peaks lower, so the encode's overshoot between samples stays under a
    // true peak of −1 dB; one left as mixed, or lowered, needs nothing past the mix's own (issue 3437).
    const after = gainDb === 0 ? "" : `,volume=${gainDb}dB${gainDb > 0 ? `,${limiterFilter(Math.min(plan.mix?.limiterCeilingDb ?? -1, SEND_COPY.raisedCeilingDb))}` : ""}`;
    // A copy meters its own first pass, which is the master's sound with its gain; its second is not metered (R-109).
    const meter = copy?.pass === 1 ? `,${sendCopyMeter(copy.passLog)}` : copy === undefined && master?.meterFile !== undefined ? `,${loudnessMeter(master.meterFile)}` : "";
    filters.push(`${preLimiter},${limiter}${after}${meter}[aout]`);
  }

  return { args, filters, hasAudio: audioLabels.length > 0, preLimiter, limiter };
}

/**
 * A master's loudness pass (SPEC-038 R-107): its sound alone, through the export's own graph and
 * limiter, metered and thrown away. Seconds of decoding against minutes of encoding, so a target
 * costs a film little. Null for a film with no sound, which has nothing to bring anywhere.
 */
export function buildMasterLoudnessArgs(plan: ExportPlan, worldDir: string, meterFile: string): string[] | null {
  const graph = buildCanonicalAudioGraph(plan, plan.audio.map(clip => `${worldDir}/${clip.path}`), 0, false, undefined, { meterFile });
  return graph.hasAudio ? ["-y", ...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-f", "null", "-"] : null;
}

export function buildFfmpegArgs(plan: ExportPlan, worldDir: string, outFile: string, slateFont: string, effectAlpha?: readonly EffectAlphaInput[], copy?: SendCopyPass,
  /** A master with a target (R-107): the gain its loudness pass found, and where to meter what it delivers. Absent leaves the mix as it is. */
  master?: MasterLoudnessPass): string[] {
  const p = PRESETS[plan.preset];
  const fps = plan.frameRate;
  const args: string[] = ["-y"];
  const filters: string[] = [];
  let inputIndex = 0;
  let last = "out";
  if (plan.effectRender) {
    if (effectAlpha === undefined) throw new Error("Effects require the prepared deterministic renderer before export");
    ({ last, inputIndex } = effectPictureGraph(plan, worldDir, slateFont, effectAlpha, args, filters));
  } else {
  for (const item of plan.items) {
    if (item.type === "clip") {
      /*
       * Its first frame is the one the Viewer shows there: the last source frame at or before the
       * in-point, as the compositor reads it (issue 3808). Seeking the input to the in-point
       * threw that frame away whenever the in-point fell between two frames, and the clip opened
       * on the next one: the same cut delivered different frames with a fade somewhere in the
       * film and without one. So the read starts a little before the in-point, which costs a
       * second of decoding and not the whole head of a long source, and the frames are chosen on
       * the clip's own clock below. A read from the file's start counts from its first frame, as
       * the compositor's does; a seek counts from where it landed, which FFmpeg measures from
       * the file's start. The clock changes before anything is taken from it, as the
       * compositor's is: in a film whose ticks are a frame long, taking the Viewer's tolerance
       * off a stamp moved it a whole frame, and every clip opened a frame late.
       */
      const inSec = item.inSec ?? 0, seekSec = inSec > PICTURE_SEEK_LEAD_SEC ? inSec - PICTURE_SEEK_LEAD_SEC : 0;
      if (seekSec > 0) args.push("-ss", seekSec.toFixed(6));
      if (item.outSec !== undefined) args.push("-to", String(item.outSec));
      args.push("-i", `${worldDir}/${item.path}`);
      const clock = `${PICTURE_CLOCK},${seekSec > 0 ? `setpts=PTS-${PICTURE_SEEK_LEAD_SEC + PICTURE_SAMPLE_TOLERANCE_SEC}/TB` : `setpts=PTS-STARTPTS-${inSec + PICTURE_SAMPLE_TOLERANCE_SEC}/TB`}`;
      /*
       * Conformed to the shot's slot, which is what makes the slot binding (issue 450).
       *
       * Ranging the input is not enough and for an ordinary take there is nothing to range: only
       * a pass segment carries `outSec`, so an untrimmed take handed its whole source to the
       * concat and `durationSec` — the authored slot the story ordered — decided nothing. A 4s
       * shot holding an 8s take exported eight seconds of picture against a cut that said four,
       * and because a placed clip is positioned in absolute output time, every shot after it slid
       * out from under whatever had been laid over it while the sound, correctly conformed to
       * `totalSec`, stopped early and left the overrun silent.
       *
       * `tpad` then `trim` yields exactly the slot whether the source runs long or short — the
       * same conform the spine exporter arrived at, and for the same reason it records there:
       * `fps` alone rounds each clip from its own source length independently, so it cannot make
       * two clips agree about what four seconds is. Cloning the last frame is what fills a short
       * one, which beats both a black hole in the picture and a film that quietly changes length.
       */
      const slot = item.durationSec;
      filters.push(
        `[${inputIndex}:v]scale=${p.width}:${p.height}:force_original_aspect_ratio=decrease,pad=${p.width}:${p.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,${clock},fps=fps=${fps}:round=up:start_time=0,tpad=stop_mode=clone:stop_duration=${slot},trim=duration=${slot},setpts=PTS-STARTPTS[v${inputIndex}]`,
      );
    } else if (item.type === "black") {
      // Ground for a production with no story (issue 453). The same source a slate is drawn on
      // and nothing written on it: there is no missing work to name, so naming it would be a lie.
      args.push("-f", "lavfi", "-t", String(item.durationSec), "-i", `color=c=black:s=${p.width}x${p.height}:r=${fps}`);
      filters.push(`[${inputIndex}:v]null[v${inputIndex}]`);
    } else {
      args.push("-f", "lavfi", "-t", String(item.durationSec), "-i", `color=c=black:s=${p.width}x${p.height}:r=${fps}`);
      assertSlateLabelSupported(item.label);
      const text = item.label.replace(/[':\\]/g, " ");
      filters.push(`[${inputIndex}:v]drawtext=expansion=none:fontfile=${ffmpegFilterPath(slateFont)}:text='${text}':fontcolor=white:fontsize=48:x=(w-tw)/2:y=(h-th)/2[v${inputIndex}]`);
    }
    inputIndex += 1;
  }
  const concatInputs = plan.items.map((_, i) => `[v${i}]`).join("");
  /*
   * The film's clock is counted from its frames after the join, not taken from the join (issue 3808).
   *
   * `concat` gives a segment the length its stamps span, and one frame spans nothing: a one-frame
   * clip came out stamped the same as the frame that followed it. The encoder lets one such
   * collision through by moving the frame along, and drops a frame at every one after that, so a
   * film with six held frames was delivered five frames short of its cut, each loss sliding the
   * picture earlier against sound that is laid by the frame. Every item reaches the join conformed
   * to its slot, so counting the frames is the cut's own clock, and what is laid over the picture
   * after this reads its window from it.
   */
  filters.push(`${concatInputs}concat=n=${plan.items.length}:v=1:a=0,settb=expr=1/${fps},setpts=N[out]`);

  /*
   * Overlays, laid over the assembled picture (82a binding 4: one that does not reach the export
   * is decoration). Verified against ffmpeg 8.1 rather than assumed — a blue film with a red
   * plate placed 2s→4s reads blue, red, blue at 1s, 3s and 5s.
   *
   * `enable` is what confines each to its window; `eof_action=pass` is what stops a clip overlay
   * ending the whole film when it runs out. Untouched when there are none, so an export with no
   * overlays emits exactly the arguments it always did.
   */
  plan.overlays.forEach((overlay, i) => {
    const index = plan.items.length + i;
    /*
     * Each is read for its own window and a second more, no longer. A still held for the film's
     * length was scaled on every frame of the film, and a placed video was decoded to the end of
     * its file, whatever of it the window showed: an episode of a few hundred placed pictures paid
     * for each of them over its whole length (the editor review, 2026-12-17). The compositor's way
     * learnt the same when fifty stills took hours.
     */
    // A second more, not a frame: a still's loop runs at its own 25 fps and a video at its own rate,
    // and a frame of the film's at its window's end must still find one of theirs there. One frame of
    // margin left a still with a fractional start black on its last frame at 30 fps (the overlay
    // boundary smoke, scripts/smoke-cut-overlay-boundaries.mjs).
    const window = String(Number((overlay.endSec - overlay.startSec + OVERLAY_READ_MARGIN_SEC).toFixed(6)));
    // A still has one frame: held for its window, so the window has something to show.
    if (overlay.still) args.push("-loop", "1", "-t", window);
    // A trimmed video starts inside its source: input seeking, the same `-ss` a shot's take uses.
    if (!overlay.still && overlay.sourceInSec !== undefined && overlay.sourceInSec > 0) args.push("-ss", String(overlay.sourceInSec));
    if (!overlay.still) args.push("-t", window);
    args.push("-i", `${worldDir}/${overlay.path}`);
    // Each carries its own timeline from its first frame and must be moved to where it was placed,
    // or it plays from the top of the film and the window shows the wrong seconds of it, or nothing.
    const shift = `,setpts=PTS-STARTPTS+${overlay.startSec}/TB`;
    filters.push(`[${index}:v]scale=${p.width}:${p.height}:force_original_aspect_ratio=decrease${shift}[o${i}]`);
    const next = `ov${i}`;
    const frame = `round(t*${fps})`;
    const from = firstPictureFrame(overlay.startSec, fps), to = firstPictureFrame(overlay.endSec, fps);
    filters.push(
      `[${last}][o${i}]overlay=(W-w)/2:(H-h)/2:eof_action=pass:enable='gte(${frame},${from})*lt(${frame},${to})'[${next}]`,
    );
    last = next;
  });
  inputIndex = plan.items.length + plan.overlays.length;
  }

  /*
   * The look (SPEC-038 R-45..R-50), where the two ways of making the picture have met: over everything
   * the film shows, and before the subtitles, which are words about the film and not part of its
   * picture. Graded and grained with it they would soften and lose their colour. The compositor's
   * frame is its own size and rate; any other film's are the preset's and the plan's.
   */
  if (plan.pictureLook !== undefined) {
    const frame = plan.effectRender ?? { width: p.width, height: p.height, frameRate: fps };
    filters.push(...timelinePictureLookFilters(plan.pictureLook, frame.width, frame.height, frame.frameRate, last, "look"));
    last = "look";
  }

  /*
   * The letterbox (SPEC-038 R-72..R-75), over the look so its bars stay black and no grain crawls
   * on them, and under the subtitles, which may sit on the lower bar. It is drawn on the whole
   * frame, so every picture shares its edges whatever the picture was or how it was reframed.
   */
  if (plan.letterbox !== undefined) {
    const frame = plan.effectRender ?? { width: p.width, height: p.height };
    filters.push(letterboxFilters(plan.letterbox, frame.width, frame.height, last, "letterbox"));
    last = "letterbox";
  }

  /*
   * Burned-in subtitles (SPEC-038 R-27, §2.3). Each cue is one drawtext confined to its window,
   * chained after the overlays so it sits over everything the film shows. The face is the one
   * bundled slate font, verified glyph by glyph before the encode rather than substituted; a cue
   * it cannot draw refuses by name. Size and margin are fractions of the picture, so the same
   * style reads the same at every preset.
   */
  const burnIn = plan.burnIn;
  if (burnIn !== undefined) {
    const style = burnIn.style;
    const fontsize = Math.max(8, Math.round(p.height * style.relativeSize));
    const margin = Math.round(p.height * style.bottomMargin);
    const colour = style.color.replace(/^#/, "0x");
    const decoration =
      style.background === "box"
        ? ":box=1:boxcolor=black@0.6:boxborderw=8"
        : style.background === "outline"
          ? ":borderw=2:bordercolor=black"
          : "";
    burnIn.cues.forEach((cue, i) => {
      // The cue's own lines: a quoted run in the filter graph carries a newline verbatim, and
      // drawtext breaks on it, so a two-line cue is two lines in the pixels as it is in the
      // preview and the sidecar (round eight). Each line is checked against the face; the
      // punctuation stays, escaped through both parsers, never replaced (round three).
      const lines = cue.text.split(/\s*\n\s*/).map((line) => line.trim()).filter((line) => line.length > 0);
      for (const line of lines) assertSlateLabelSupported(line);
      const text = ffmpegDrawtextText(lines.join("\n"));
      const next = `st${i}`;
      // Use the same half-open frame clock as overlays, including one-frame cues at the end.
      const frame = `round(t*${fps})`;
      const from = Math.round(cue.startSec * fps), to = Math.round(cue.endSec * fps);
      filters.push(
        `[${last}]drawtext=expansion=none:fontfile=${ffmpegFilterPath(slateFont)}:text='${text}':fontcolor=${colour}:fontsize=${fontsize}:x=(w-tw)/2:y=h-th-${margin}${decoration}:enable='gte(${frame},${from})*lt(${frame},${to})'[${next}]`,
      );
      last = next;
    });
  }

  /*
   * A copy that fits a size (issue 3354, SPEC-038 R-78) ends its picture at the copy's frame: after
   * the subtitles, so they shrink with the picture they were drawn on. The compositor's frame is its
   * own size, as it is for the look.
   */
  if (copy !== undefined) {
    const frame = plan.effectRender ?? p;
    const scaled = sendCopyScale(frame.width, frame.height, last, "copy");
    if (scaled !== null) {
      filters.push(scaled);
      last = "copy";
    }
  }

  /*
   * Sound (lanes). Every clip that carries any is delayed to where it was placed and mixed under
   * the whole film; nothing else on the story clock makes a sound, so a cut with no placed audio
   * adds none of these arguments — the same promise trim makes about an export that does not use
   * it.
   *
   * `normalize=0` is load-bearing and is the one thing to be careful about here: amix divides
   * every input by the number of inputs by default, so laying a second sound anywhere would
   * quietly duck the first for its whole duration — an automatic mix nobody asked for.
   *
   * Each clip is conformed before it is delayed. `apad` then `atrim` yields exactly the window's
   * length whether the file runs long or short, so a bed that is thirty seconds of a four-minute
   * track occupies thirty seconds rather than the rest of the film.
   */
  const audioGraph = buildCanonicalAudioGraph(plan, plan.audio.map(clip => `${worldDir}/${clip.path}`), inputIndex, false, copy, master);
  args.push(...audioGraph.args); filters.push(...audioGraph.filters);
  // A limiter can leave a gap in the timestamps even on a plain Cut (#3828).
  // Count delivered samples after it so the audio clock stays continuous.
  if (audioGraph.hasAudio) filters.push("[aout]asetpts=N/SR/TB[delivered]");
  args.push("-filter_complex", filters.join(";"), "-map", `[${last}]`);
  if (audioGraph.hasAudio) args.push("-map", "[delivered]", ...(copy === undefined ? ["-c:a", "aac", "-b:a", "192k"] : []));
  // MP4's default millisecond clock can hide the last 32 samples of a 24 fps Cut.
  // Only the finished movie needs the mix clock. Pass one writes to the null muxer.
  if (audioGraph.hasAudio && copy?.pass !== 1) args.push("-movie_timescale", "48000");
  if (plan.effectRender) args.push("-pix_fmt", "yuv420p");
  // A copy is encoded to a rate in two passes, not to the preset's quality (R-79).
  if (copy === undefined) args.push(...masterOutput(PRESETS[plan.preset].crf, plan.effectRender === undefined), outFile);
  else args.push(...sendCopyOutput(copy, audioGraph.hasAudio, outFile, plan.effectRender === undefined));
  return args;
}
