import { ffmpegFilterPath } from "./ffmpeg-filter.js";

/*
 * A master brought to a loudness (SPEC-038 R-107 – R-110).
 *
 * A film is mixed clip by clip: each line matched to about −20 LUFS, the rooms and the score under
 * them, and nothing sets the whole. Chapter 2 of the owner's film measured −23.9 LUFS integrated,
 * and on a phone it played about 5 dB under what the owner had heard before (R-79). The Audio
 * Studio has had a master target for an audiobook's chapter all along; the Cut had none.
 *
 * A target is one figure on the mix. The export measures the mix it is about to make, alone and
 * quickly, by the same graph the film's sound comes from, and brings it to the target with one gain
 * on what it measured, after the mix's limiter: up or down, never compressed. It is a copy's raise (R-79) with a
 * figure the person chose, and both may happen to one film: a copy then measures the master's
 * sound, already at its target, and raises it only if it is still under the copy's floor.
 */

/** Where an export's loudness pass writes what it measured: beside the stage, and gone with it. */
export const MASTER_LOUDNESS_FILE = "-master-loudness.txt";
/** Where its encode writes the loudness it delivered, the same way. */
export const MASTER_DELIVERED_FILE = "-master-delivered.txt";

/** The step that ends a loudness pass's sound: the mix metered, its integrated loudness written each 100 ms. */
export function loudnessMeter(file: string): string {
  return `ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi.r128.I:file=${ffmpegFilterPath(file)}`;
}

/**
 * The integrated loudness a meter wrote, to a tenth of a LU: the last value in its file, which is the
 * whole film's. Null when it wrote none, or nothing above the meter's −70 LUFS floor.
 */
export function measuredLufsFromLog(log: string): number | null {
  const last = [...log.matchAll(/lavfi\.r128\.I=(-?\d+(?:\.\d+)?)/g)].at(-1)?.[1];
  const lufs = last === undefined ? NaN : Number(last);
  return Number.isFinite(lufs) && lufs > -70 ? Math.round(lufs * 10) / 10 : null;
}

/** The gain that brings a mix measured at `lufs` to `targetLufs`, in tenths of a dB: none where nothing was measured. */
export function masterLoudnessGainDb(targetLufs: number, lufs: number | null): number {
  return lufs === null ? 0 : Math.round((targetLufs - lufs) * 10) / 10;
}

/** What an export measured of its master's sound, did to it, and delivered. */
export interface MasterLoudness {
  targetLufs: number;
  measuredLufs: number;
  /** Up or down; zero for a mix already at its target. */
  gainDb: number;
  /**
   * What the film's sound measured as it was encoded, after the gain and the limiter (R-109). A
   * raise ends at the limiter, and a mix whose loudness is all in its peaks loses there what the gain
   * gave it: a hum under knocks near full scale, raised 6.7 dB to a −16 target, came out at −29.4.
   * Absent where nothing was metered.
   */
  deliveredLufs?: number;
}

/** How near its target a delivered master is said to have reached it, in LU. */
export const MASTER_LOUDNESS_TOLERANCE_LU = 0.5;

/** A master's loudness in a sentence, as Arke's receipt says it: what it reached, never only what was asked. */
export function masterLoudnessLabel(loudness: MasterLoudness): string {
  const lufs = (value: number) => (value < 0 ? `−${Math.abs(value)}` : String(value));
  const delivered = loudness.deliveredLufs;
  if (delivered !== undefined && Math.abs(delivered - loudness.targetLufs) > MASTER_LOUDNESS_TOLERANCE_LU) {
    return `The mix measured ${lufs(loudness.measuredLufs)} LUFS and was ${loudness.gainDb > 0 ? "raised" : "lowered"} toward ${lufs(loudness.targetLufs)}; it came out at ${lufs(delivered)}.`;
  }
  return loudness.gainDb === 0
    ? `The mix measured ${lufs(loudness.measuredLufs)} LUFS, its target.`
    : `The mix was brought from ${lufs(loudness.measuredLufs)} to ${lufs(loudness.targetLufs)} LUFS.`;
}
