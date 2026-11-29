import { z } from "zod";
import { pictureMotionWindow, type PictureMotionPosition } from "./editor-picture-motion.js";
import type { TimelineClip, TimelineClipId, TimelineTrack } from "./timeline.js";

/*
 * A picture clip reframed and mirrored (SPEC-038 R-67..R-71).
 *
 * The film's first chapter was cut outside the Studio, and eight of its shots were saved there by
 * reframing: a close enlarged a third from its top right corner to lose a raised wrist, a car shot
 * enlarged half again from its top left and turned over to lose a steering wheel the model drew in
 * front of the driver, singles turned over to keep their screen direction. The Cut fitted every
 * picture whole and could do none of it, so a script did, and the cut it made was one the Cut
 * could not open.
 *
 * A reframe is a fixed enlargement: `zoom` times closer than the whole picture, its window `x` and
 * `y` of the way across the room the enlargement leaves (0 keeps the left or top edge, 1 the right
 * or bottom, 0.5 centres it). It is the window a moving still holds at one moment, held for the
 * clip's whole time on screen.
 *
 * The anchor is read on the picture as it was shot, and the mirror turns over what the reframe
 * kept. So the two are set apart: mirroring a clip framed to lose something at its right edge does
 * not bring that thing back, and moving the anchor does not depend on whether the clip is mirrored.
 * It is also the order the chapter's script ran them in (`crop`, then `hflip`), so its figures
 * carry over as they are. A still that also moves moves across what is then on screen: a drift
 * left still drifts left in a mirrored clip.
 */

const clipId = z.string().regex(/^cl_[A-Za-z0-9][A-Za-z0-9_-]*$/) as z.ZodType<TimelineClipId>;

export const PICTURE_REFRAME_MAX = 3;

/** In hundredths, as a speed is (SPEC-037 R-35): a figure a person types is the figure the record holds. */
const hundredths = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/** How much closer than the whole picture, and where in the room that leaves the window sits. */
export interface PictureReframe { zoom: number; x: number; y: number }
// Named, not inferred: a clip is embedded in every history entry and request, and the engine's
// declaration build writes an inferred member out in full wherever it is embedded, past the
// 1,000,000 characters it will write for one type (TS7056). `TimelinePictureLookSchema` met the same.
/** A record holds one only where it enlarges: a size of 1 is the picture as it was shot, which no record writes. */
export const PictureReframeSchema: z.ZodType<PictureReframe> = z.object({
  zoom: z.number().finite().gt(1).max(PICTURE_REFRAME_MAX).refine(hundredths, "a size is given in hundredths"),
  x: z.number().finite().min(0).max(1).refine(hundredths, "an anchor is given in hundredths"),
  y: z.number().finite().min(0).max(1).refine(hundredths, "an anchor is given in hundredths"),
}).strict();
/** What a command may ask for: any size from 1 and any anchor, each written to hundredths. 1 takes the reframe away. */
const PictureReframeAskSchema: z.ZodType<PictureReframe> = z.object({
  zoom: z.number().finite().min(1).max(PICTURE_REFRAME_MAX),
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
}).strict();

// The whole reframe, never a patch: the three figures are one window, and `null` takes it away.
export const PictureReframeCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set-clip-reframe"), clipId, reframe: PictureReframeAskSchema.nullable() }).strict(),
  z.object({ kind: z.literal("set-clip-mirror"), clipId, mirror: z.boolean() }).strict(),
]);
export type PictureReframeCommand = z.infer<typeof PictureReframeCommandSchema>;
export const isPictureReframeCommand = (value: { kind: string }): value is PictureReframeCommand => value.kind === "set-clip-reframe" || value.kind === "set-clip-mirror";

/** A reframe as the record holds it: each figure to hundredths, and none where the size comes to 1. */
export function pictureReframeWritten(reframe: PictureReframe | null): PictureReframe | undefined {
  if (reframe === null) return undefined;
  const round = (value: number) => Math.round(value * 100) / 100;
  const zoom = round(reframe.zoom);
  return zoom <= 1 ? undefined : { zoom, x: round(reframe.x), y: round(reframe.y) };
}

const NAMED_X: Record<number, string> = { 0: "left", 0.5: "", 1: "right" }, NAMED_Y: Record<number, string> = { 0: "top", 0.5: "", 1: "bottom" };
/** Where a reframe is held from, in words where it is a corner, an edge or the centre, and as figures otherwise. */
export function pictureReframeAnchor(reframe: Pick<PictureReframe, "x" | "y">): string {
  const across = NAMED_X[reframe.x], down = NAMED_Y[reframe.y];
  if (across === undefined || down === undefined) return `${reframe.x}, ${reframe.y}`;
  return [down, across].filter(Boolean).join(" ") || "centre";
}

export function describePictureReframeCommand(command: PictureReframeCommand): string {
  if (command.kind === "set-clip-mirror") return command.mirror ? "Mirror the picture" : "Remove mirror";
  const reframe = pictureReframeWritten(command.reframe);
  if (!reframe) return "Remove reframe";
  const anchor = pictureReframeAnchor(reframe);
  return `Reframe ${reframe.zoom}x from ${/\d/.test(anchor) ? anchor : `the ${anchor}`}`;
}

export function applyPictureReframeCommand(tracks: readonly TimelineTrack[], command: PictureReframeCommand): TimelineTrack[] {
  const track = tracks.find(row => row.clips.some(clip => clip.id === command.clipId)), clip = track?.clips.find(row => row.id === command.clipId);
  if (track?.kind !== "picture" || !clip) throw new Error("Choose an existing picture clip");
  // Drawn words have no frame of their own to enlarge, and turned over they read backwards.
  if (clip.source.kind === "text") throw new Error("Text has no reframe or mirror");
  let next: TimelineClip;
  if (command.kind === "set-clip-reframe") {
    const reframe = pictureReframeWritten(command.reframe), held = clip.reframe;
    // The window the clip already has, or none where it has none, comes back as the same clip and writes no revision.
    if (reframe ? held !== undefined && held.zoom === reframe.zoom && held.x === reframe.x && held.y === reframe.y : held === undefined) return [...tracks];
    const { reframe: _was, ...rest } = clip;
    next = reframe ? { ...rest, reframe } : rest;
  } else {
    if (command.mirror === (clip.mirror === true)) return [...tracks];
    const { mirror: _was, ...rest } = clip;
    next = command.mirror ? { ...rest, mirror: true } : rest;
  }
  return tracks.map(row => row.id !== track.id ? row : { ...row, clips: row.clips.map(value => value.id !== clip.id ? value : next) });
}

export function pictureReframeStructureProblem(tracks: readonly TimelineTrack[]): string | null {
  return tracks.some(track => track.kind !== "picture" && track.clips.some(clip => clip.reframe !== undefined || clip.mirror !== undefined))
    ? "Reframe and mirror belong only to picture clips" : null;
}

export interface PictureRect { x: number; y: number; width: number; height: number }

/**
 * The part of a `width` by `height` picture a reframe keeps, in whole pixels of the picture. The
 * export's crop spells the same arithmetic out for FFmpeg on the frames it decodes, and the
 * Viewer draws this from the frames it decodes, so the two take the same pixels.
 */
export function pictureReframeWindow(reframe: PictureReframe, width: number, height: number): PictureRect {
  const w = Math.max(1, Math.round(width / reframe.zoom)), h = Math.max(1, Math.round(height / reframe.zoom));
  return { x: Math.round((width - w) * reframe.x), y: Math.round((height - h) * reframe.y), width: w, height: h };
}

/**
 * The part of a `width` by `height` picture a layer shows at one moment, in the picture's own
 * pixels: the reframe's window, and inside it a moving still's window. The move is read on the
 * picture as it is then on screen, so across a mirrored picture its window is counted from the
 * other side; the caller draws the part turned over.
 */
export function pictureSourceWindow(frame: { reframe?: PictureReframe; mirror?: true }, motion: PictureMotionPosition | undefined, width: number, height: number): PictureRect {
  const kept = frame.reframe ? pictureReframeWindow(frame.reframe, width, height) : { x: 0, y: 0, width, height };
  if (!motion) return kept;
  const moved = pictureMotionWindow(motion, kept.width, kept.height);
  return { x: kept.x + (frame.mirror ? kept.width - moved.x - moved.width : moved.x), y: kept.y + moved.y, width: moved.width, height: moved.height };
}

/**
 * The reframe and the mirror as FFmpeg filters on a picture's own frames, each followed by a comma,
 * or nothing for a clip with neither (SPEC-038 R-69). `crop` takes the window `pictureReframeWindow`
 * takes: `round` in FFmpeg's arithmetic is the same as here for the positive figures a frame has,
 * so a frame decoded at the size the Viewer decodes loses the same columns and rows. It is written
 * as arithmetic on `iw` and `ih` rather than as figures, so a file whose decoded size is not the
 * size it was measured at is cut by the same rule rather than refused by FFmpeg. The mirror
 * follows the crop, which is what reads the anchor on the picture as it was shot.
 */
export function pictureReframeFilters(frame: { reframe?: PictureReframe; mirror?: true }): string {
  const parts: string[] = [];
  if (frame.reframe) {
    const { zoom, x, y } = frame.reframe;
    parts.push(`crop=w=round(iw/${zoom}):h=round(ih/${zoom}):x=round((iw-ow)*${x}):y=round((ih-oh)*${y})`);
  }
  if (frame.mirror) parts.push("hflip");
  return parts.map(part => `${part},`).join("");
}
