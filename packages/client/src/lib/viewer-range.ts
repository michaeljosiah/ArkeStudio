/*
 * The Viewer over a scene open in the Cut (design turn 293c). The transport keeps the film's
 * clock; the Viewer starts Play at the scene's top and reads its time from the scene's first frame.
 */

export interface ViewerRange { startSec: number; endSec: number }

/** Where Play starts from: the top of the range (or film) once the playhead is at its end or outside it; null to play on. */
export function playFrom(time: number, totalSec: number, range: ViewerRange | null | undefined): number | null {
  if (range) return time >= range.endSec || time < range.startSec ? range.startSec : null;
  return time >= totalSec ? 0 : null;
}

/** The scene and episode readouts use the same nearest second as the Cut title and inspector.
 * Only the labels round. Playback, seeking and the saved range stay on the frame clock. */
export function viewerClock(time: number, totalSec: number, range: ViewerRange | null | undefined): { at: number; of: number } {
  return range ? { at: Math.round(Math.max(0, time - range.startSec)), of: Math.round(range.endSec - range.startSec) } : { at: time, of: totalSec };
}
