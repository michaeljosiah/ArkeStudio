import { z } from "zod";

/*
 * A letterbox over the whole film (SPEC-038 R-72..R-75): a black bar at the top of the frame and
 * one at the bottom, the same height, over every picture.
 *
 * The film's first chapter plays in a letterbox, 40 lines of 720 and 60 of 1080, drawn by the
 * script that cut it over every shot after any reframing. Its takes came with bars of their own
 * that differed from board to board, and a reframed shot lost them, so the frame's top and bottom
 * edges jumped at cut after cut until one letterbox was drawn over all of them. The only way to do
 * it in the Cut was a full-frame picture with a transparent middle laid on an upper track.
 *
 * It belongs to the timeline, as the look and the mix do, and not to the production: it is drawn
 * by the plan both executors read, it changes with an edit and goes back with Undo, Arke asks for
 * it the way it asks for any edit, and the export fingerprint already reads the timeline. A clip's
 * own bars would be the jumping edges again.
 *
 * Its height is a share of the frame's height, so one setting gives the same shape at every
 * delivery size. Each bar is laid over the finished picture, after the look and before the
 * subtitles: the grain does not crawl over it, and a subtitle may sit on it.
 */

export const LETTERBOX_MIN = 0.01;
export const LETTERBOX_MAX = 0.25;

/** Each bar's height as a share of the frame's: 0.0556 is 40 lines of 720 and 60 of 1080. */
export interface TimelineLetterbox { height: number }
// Named, not inferred: the timeline record is embedded in requests and events, and the engine's
// declaration build writes an inferred member out in full wherever it is embedded (TS7056).
export const TimelineLetterboxSchema: z.ZodType<TimelineLetterbox> = z.object({ height: z.number().finite().min(LETTERBOX_MIN).max(LETTERBOX_MAX) }).strict();

// The whole setting, never a patch: `null` takes the bars away.
export const TimelineLetterboxCommandSchema = z.object({ kind: z.literal("set-letterbox"), letterbox: TimelineLetterboxSchema.nullable() }).strict();
export type TimelineLetterboxCommand = z.infer<typeof TimelineLetterboxCommandSchema>;
export const isTimelineLetterboxCommand = (value: { kind: string }): value is TimelineLetterboxCommand => value.kind === "set-letterbox";

/**
 * The letterbox as the record holds it: its height to a hundredth of a percent of the frame, so
 * 40/720 asked for is the 0.0556 a person types, or nothing at all where there are no bars.
 */
export function timelineLetterboxWritten(letterbox: TimelineLetterbox | null | undefined): TimelineLetterbox | undefined {
  return letterbox ? { height: Math.round(letterbox.height * 10000) / 10000 } : undefined;
}

/** The share as a person reads it: 0.0556 is 5.56. */
export const letterboxPercent = (letterbox: TimelineLetterbox): number => Math.round(letterbox.height * 10000) / 100;

export function describeLetterboxCommand(command: TimelineLetterboxCommand): string {
  return command.letterbox === null ? "Clear the letterbox" : `Set the letterbox to ${letterboxPercent(command.letterbox)}%`;
}

/**
 * One bar's height in whole rows of a frame `frameHeight` high. Even, so neither bar's inner edge
 * shares a row of colour with the picture in 4:2:0: at an odd height FFmpeg greys the colour of
 * the picture's first row under the bar. The Viewer draws its bars this tall at the same frame.
 */
export function letterboxBarRows(letterbox: TimelineLetterbox, frameHeight: number): number {
  return Math.max(2, 2 * Math.round(frameHeight * letterbox.height / 2));
}

/** The bars as one FFmpeg filter chain, from the picture labelled `inLabel` to one labelled `outLabel` (SPEC-038 R-73). */
export function letterboxFilters(letterbox: TimelineLetterbox, width: number, height: number, inLabel: string, outLabel: string): string {
  const bar = letterboxBarRows(letterbox, height);
  return `[${inLabel}]drawbox=x=0:y=0:w=${width}:h=${bar}:color=black:t=fill,drawbox=x=0:y=${height - bar}:w=${width}:h=${bar}:color=black:t=fill[${outLabel}]`;
}
