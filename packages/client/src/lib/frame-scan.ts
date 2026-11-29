import { pictureAtSec, type ExportPlan } from "@arke-studio/contracts";

/*
 * A frame scan in the editor (issue 3356, SPEC-039 R-47): the cut's picture at a fixed step over a stretch,
 * each frame stamped with its time. Chapter 1's continuity faults (a man still seated behind the
 * lead after he had left, a raised wrist with the watch, both napkins taken) were found on tiles
 * like these, a frame every 1.5 s across a stretch or two to four a second round a join, made by
 * a script outside the Studio. Arke's cut_contact_sheet scans a finished film; this scans the cut
 * as the editor holds it, from the clips' own frames, decoded here as the timeline's filmstrips are.
 */

/** The most frames a scan draws: a stretch read at once, and decodes a browser can keep up with. */
export const SCAN_MOST_FRAMES = 120;
/** The steps a scan offers: two to four a second round a join, and up to one every few seconds over a stretch. */
export const SCAN_STEPS = [.25, .5, 1, 1.5, 3] as const;

/** The times a scan shows, from `fromSec` a step apart while they are before `toSec`, the first `SCAN_MOST_FRAMES` of them. */
export function scanTimes(fromSec: number, toSec: number, stepSec: number): { times: number[]; cut: boolean } {
  if (!(stepSec > 0) || !(toSec > fromSec)) return { times: [], cut: false };
  const count = Math.ceil((toSec - fromSec) / stepSec - 1e-6), shown = Math.min(count, SCAN_MOST_FRAMES);
  return { times: Array.from({ length: shown }, (_, i) => Math.round((fromSec + i * stepSec) * 1000) / 1000), cut: count > shown };
}

/**
 * What a frame of the scan shows at a moment: a clip's frame at its own source time, a still, or
 * nothing (black, a slate, a hole). A still laid over a clip (a title, a logo) is drawn over that
 * clip's frame, as the export lays it; a clip laid over another (an insert) is the frame.
 */
export type ScanPicture = {
  base: { kind: "clip"; path: string; sourceSec: number } | { kind: "still"; path: string } | { kind: "none"; label: string };
  over: string | null;
};
export function scanPicture(plan: ExportPlan, sec: number): ScanPicture {
  const shown = pictureAtSec(plan, sec);
  if (shown === null || shown.path === null) return { base: { kind: "none", label: shown?.label ?? "" }, over: null };
  if (shown.still && shown.under) return { base: { kind: "clip", path: shown.under.path, sourceSec: shown.under.sourceSec }, over: shown.path };
  return { base: shown.still ? { kind: "still", path: shown.path } : { kind: "clip", path: shown.path, sourceSec: shown.sourceSec }, over: null };
}

/** "4:33.25": a scan's time to the hundredth, since four frames a second are a quarter apart. */
export function scanClock(sec: number): string {
  const hundredths = Math.round(sec * 100), minutes = Math.floor(hundredths / 6000), seconds = (hundredths % 6000) / 100;
  return `${minutes}:${seconds < 10 ? "0" : ""}${seconds.toFixed(2)}`;
}
