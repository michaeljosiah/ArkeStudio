import type { AgentMediaInventory, SegmentCut, SegmentEdge } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { findCuts } from "../media/contact-sheet.js";
import { findDissolves, outsideDissolves } from "../media/dissolves.js";
import { frameMotion } from "../media/measure-sync.js";

/*
 * A board's segments cut where its picture cuts (issue 3410).
 *
 * Chapter 2's seventeen boards came back from Wan 3.0 with their cuts up to 1.3 s from where the
 * plan asked for them, later and later across a board, and with cuts of their own inside shots.
 * Cut at the plan's seconds, 46 of their segments held a cut inside: a shot opened on the tail of
 * the one before, and a trim could only throw away the shot's own tail, lines and all. So a board's
 * picture is read for its cuts as the checks after a take read one, each cut is placed on the
 * clip's own frames, and each boundary of the plan takes the cut that is plainly its own.
 */

/** Where a board's picture cuts, and how long it is. Each cut is the time of the first frame of the shot it leads into. */
export interface BoardCuts { durationSec: number; cuts: number[] }

/** A board's cuts read from a file, or null where they cannot be: no picture tools, no picture, too long a clip. */
export type BoardCutsMeasure = (path: string, signal: AbortSignal) => Promise<BoardCuts | null>;

/** Read as the checks read a take: ten frames a second at 256 px, a minute at a time, each a second inside the last so a cut on the join is in one. */
const FPS = 10, EDGE = 256, SCAN_SEC = 60, SCAN_OVERLAP_SEC = 1;
/** A clip longer than this is not a board made as one clip, as an imported clip's reading says. */
const LONGEST_SCAN_SEC = 600;
/** The clip's own frames are read this far either side of a cut found at tenths: the resampler's frame for a tenth lies up to a twentieth past it. */
const PLACE_BEFORE_SEC = .3, PLACE_AFTER_SEC = .1;

/**
 * The cuts in a board's picture, each on the clip's own frames. Found as the checks after a take
 * find them, so a segment cut here reads "none" in its own checks: one large step between two
 * frames, half a second clear of the last, and none inside a dissolve the model made, which is a
 * change spread over a third of a second and no cut to put an edge on.
 */
export async function measureBoardCuts(tools: AgentMediaTools, path: string, signal: AbortSignal): Promise<BoardCuts | null> {
  if (!tools.grayFrames) return null;
  const inventory = await tools.probe(path, signal), video = inventory.streams.find((stream) => stream.kind === "video");
  const durationSec = inventory.durationSec;
  if (!video || durationSec === null || !(durationSec > 0) || durationSec > LONGEST_SCAN_SEC) return null;
  const found: number[] = [];
  for (let from = 0; from < durationSec; from += SCAN_SEC - SCAN_OVERLAP_SEC) {
    const picture = await tools.grayFrames(path, video, from, Math.min(durationSec, from + SCAN_SEC), { fps: FPS, edge: EDGE }, signal);
    const dissolves = findDissolves(picture.frames, picture.width, picture.height, FPS);
    for (const cut of outsideDissolves(findCuts([...frameMotion(picture.frames)], FPS), dissolves)) {
      const at = from + cut;
      // The second the two readings share finds the same cut twice.
      if (!found.some((other) => Math.abs(other - at) < .15)) found.push(at);
    }
    if (from + SCAN_SEC >= durationSec) break;
  }
  const cuts: number[] = [];
  for (const at of found.sort((a, b) => a - b)) {
    const placed = await placeCut(tools, path, video, durationSec, at, signal);
    if (placed !== null && placed > 0 && placed < durationSec && !cuts.some((other) => Math.abs(other - placed) < 1e-6)) cuts.push(placed);
  }
  return { durationSec, cuts: cuts.sort((a, b) => a - b) };
}

type Stream = AgentMediaInventory["streams"][number];

/**
 * A cut found at tenths, placed on the clip's own frames: the time of the first frame after the
 * largest step among every frame round it. Found cuts are half a second apart at least, so no
 * other is in the read. Null when the frames carry no times to place it by.
 *
 * The time is the frame's own, on the stream's clock where the probe gives one. A read that starts
 * between two ticks of it shifts every frame's time by part of a tick, and an edge a hair after a
 * frame's own time drops that frame from a reader that keeps frames at or after it, and puts it at
 * the end of the shot before: the one frame of the next shot a cut here exists to keep out.
 */
async function placeCut(tools: AgentMediaTools, path: string, video: Stream, durationSec: number, atSec: number, signal: AbortSignal): Promise<number | null> {
  const from = Math.max(0, atSec - PLACE_BEFORE_SEC), to = Math.min(durationSec, atSec + PLACE_AFTER_SEC);
  if (!(to > from)) return null;
  const read = await tools.grayFrames!(path, video, from, to, { fps: null, edge: 64, times: true }, signal).catch((error: unknown) => {
    if (signal.aborted) throw error;
    return null;
  });
  const times = read?.times;
  if (!read || !times || times.length !== read.frames.length || read.frames.length < 2) return null;
  const steps = frameMotion(read.frames);
  let most = 0;
  for (let i = 1; i < steps.length; i++) if (steps[i]! > steps[most]!) most = i;
  return onStreamClock(from + times[most + 1]!, video.timeBase);
}

/** A time put on the stream's own ticks ("1/12288"), or to the microsecond where it names none. */
export function onStreamClock(sec: number, timeBase: string | undefined): number {
  const match = timeBase?.match(/^(\d+)\/(\d+)$/), num = Number(match?.[1]), den = Number(match?.[2]);
  if (!match || !(num > 0) || !(den > 0)) return Math.round(sec * 1e6) / 1e6;
  return Math.round(sec * den / num) * num / den;
}

/**
 * How far from the plan's second a model's cut can land and still be that cut. Chapter 2's boards
 * put their cuts up to 1.3 s from the plan (40 frames at 30 a second); half a second more is the
 * margin, and it is the reach an imported clip's division uses. Further, and a shot of three seconds
 * or less has the cuts at both its ends within reach of each of its boundaries.
 */
export const CUT_REACH_SEC = 1.5;
/** No segment is cut shorter than this, as an imported clip's are not: a cut that close to another edge is a flash, or the same cut. */
export const SHORTEST_SEGMENT_SEC = .3;

/**
 * Each planned boundary's cut, or null where it has none of its own: the plan's boundaries and the
 * found cuts paired one to one, in order, each pair within reach. A boundary takes a cut only where
 * every largest such pairing gives it that same cut. So a boundary with no cut near it keeps the
 * plan; so does one with two near it, as when the model cut once inside a shot as well as at its
 * end, since which of the two is the shot's own cannot be told from the times; and a cut the model
 * made inside a shot, out of reach of every boundary, pairs with none and moves nothing.
 */
export function matchBoundaries(boundaries: readonly number[], cuts: readonly number[], reachSec = CUT_REACH_SEC): Array<number | null> {
  const n = boundaries.length, m = cuts.length;
  const near = (i: number, j: number) => Math.abs(cuts[j]! - boundaries[i]!) <= reachSec + 1e-9;
  // before[i][j]: the largest pairing of the first i boundaries with the first j cuts; after[i][j]: of the rest.
  const before = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0));
  const after = Array.from({ length: n + 2 }, () => Array.from({ length: m + 2 }, () => 0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    before[i]![j] = Math.max(before[i - 1]![j]!, before[i]![j - 1]!, before[i - 1]![j - 1]! + (near(i - 1, j - 1) ? 1 : 0));
  }
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    after[i]![j] = Math.max(after[i + 1]![j]!, after[i]![j + 1]!, after[i + 1]![j + 1]! + (near(i, j) ? 1 : 0));
  }
  const most = before[n]![m]!;
  return boundaries.map((_, i) => {
    // Left unpaired by some largest pairing: its cut is not plainly its own.
    for (let j = 0; j <= m; j++) if ((before[i]![j]! + after[i + 1]![j]!) === most) return null;
    const paired: number[] = [];
    for (let j = 0; j < m; j++) if (near(i, j) && (before[i]![j]! + 1 + after[i + 1]![j + 1]!) === most) paired.push(j);
    return paired.length === 1 ? cuts[paired[0]!]! : null;
  });
}

/**
 * One shot of a board as its plan put it, in the board's own seconds. `playsOn` is a shot the clip
 * was asked to play on from the one before it in one unbroken take (issue 3455), with no cut
 * between them.
 */
export interface PlannedShot { shotId: string; inSec: number; outSec: number; playsOn?: boolean | undefined }

/** One shot's segment as cut, and the record it keeps of how. */
export interface SegmentBounds { shotId: string; inSec: number; outSec: number; cut: SegmentCut }

/** A boundary a segment already filed has fixed: where it is, and whether that is a cut or the plan's second. */
export interface FixedBoundary { sec: number; edge: SegmentEdge }

/** A board's boundaries that cannot be cut consistently with the segments of it already filed. */
export class BoardBoundsError extends Error {}

/**
 * A board's segments, shot by shot: each boundary at its own cut where it has one, at the plan's
 * second where it has not. A cut that would leave a segment shorter than a flash beside an edge
 * kept on the plan goes back to the plan too. With no cuts read, every boundary is the plan's.
 *
 * `fixed` holds boundaries a segment already filed has decided, one entry an inner boundary: a
 * replayed finalization keeps its earlier segments, and the segments it still owes have to meet
 * them. Those never move, so they are in place before the flash guard runs, and the result is
 * checked whole afterwards: an owed segment that would run backwards against a fixed boundary,
 * because the cut that made it cannot be read again, is refused rather than filed (codex on PR
 * 3438).
 *
 * A boundary inside an unbroken take (issue 3455) is the plan's second and says `take`: the clip
 * was asked for no cut there. It is left out of the matching as well as kept off the cuts. Left
 * in, it is one more boundary within reach of its neighbours' cuts, and where the shots are short
 * a cut the model made for the take's own start or end could be given to it, or to neither.
 */
export function boardSegmentBounds(plan: readonly PlannedShot[], measured: BoardCuts | null, reachSec = CUT_REACH_SEC,
  fixed: ReadonlyArray<FixedBoundary | undefined> = []): SegmentBounds[] {
  const inner = plan.slice(0, -1).map((shot) => shot.outSec);
  const inTake = (i: number) => plan[i + 1]!.playsOn === true;
  const asked = inner.filter((_, i) => !inTake(i));
  const found = measured === null ? asked.map(() => null) : matchBoundaries(asked, measured.cuts, reachSec);
  let next = 0;
  const matched: Array<number | null> = inner.map((_, i) => (inTake(i) ? null : found[next++]!));
  for (const [i, at] of fixed.entries()) if (at !== undefined && i < matched.length) matched[i] = at.sec;
  const isFixed = (i: number) => fixed[i] !== undefined;
  const edgeAt = (i: number) => matched[i] ?? null;
  const span = (i: number) => {
    const start = i === 0 ? plan[0]!.inSec : edgeAt(i - 1) ?? plan[i]!.inSec;
    const end = i === plan.length - 1 ? plan[i]!.outSec : edgeAt(i) ?? plan[i]!.outSec;
    return end - start;
  };
  // Shorter than a flash, or out of order against an edge kept on the plan: put back on the plan, until nothing is.
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < plan.length; i++) {
      if (span(i) >= SHORTEST_SEGMENT_SEC - 1e-9) continue;
      if (i > 0 && matched[i - 1] !== null && !isFixed(i - 1)) { matched[i - 1] = null; changed = true; }
      if (i < plan.length - 1 && matched[i] !== null && !isFixed(i)) { matched[i] = null; changed = true; }
    }
  }
  if (fixed.some((at) => at !== undefined) && plan.some((_, i) => span(i) < SHORTEST_SEGMENT_SEC - 1e-9)) {
    throw new BoardBoundsError("The board's remaining segments cannot be cut to meet those already filed until its picture can be read again.");
  }
  const edgeOf = (i: number): SegmentEdge => fixed[i]?.edge ?? (inTake(i) ? "take" : matched[i] === null ? "plan" : "cut");
  return plan.map((shot, i) => {
    const inEdge = i === 0 ? undefined : edgeOf(i - 1), outEdge = i === plan.length - 1 ? undefined : edgeOf(i);
    return {
      shotId: shot.shotId,
      inSec: i === 0 ? shot.inSec : edgeAt(i - 1) ?? shot.inSec,
      outSec: i === plan.length - 1 ? shot.outSec : edgeAt(i) ?? shot.outSec,
      cut: { planned: { inSec: shot.inSec, outSec: shot.outSec }, ...(inEdge ? { in: inEdge } : {}), ...(outEdge ? { out: outEdge } : {}) },
    };
  });
}

/**
 * Of a board's cuts, how many sit on a cut in its picture: what a receipt says of a cut. A
 * boundary inside an unbroken take is no cut, so it is not one of them.
 */
export function boundariesOnCuts(bounds: readonly SegmentBounds[]): { onCuts: number; of: number } {
  const inner = bounds.slice(0, -1).filter((bound) => bound.cut.out !== "take");
  return { onCuts: inner.filter((bound) => bound.cut.out === "cut").length, of: inner.length };
}
