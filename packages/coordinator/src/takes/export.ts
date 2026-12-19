import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildMasterLoudnessArgs, BYTES_PER_MB, MASTER_DELIVERED_FILE, MASTER_LOUDNESS_FILE, masterLoudnessGainDb, masterLoudnessLabel, measuredLufsFromLog, megabytesLabel, SEND_COPY_LOUDNESS_FILE, sendCopyGainDb,
  sendCopyLoudnessLabel, sendCopyMeasuredLufs, sendCopyRetryKbps, ulid, type CutRange, type ExportPlan, type MasterLoudness, type MasterLoudnessPass, type SendCopyLoudness, type SendCopyPass,
  type SendCopyRate } from "@arke-studio/contracts";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
export { exportWorld, WORLD_EXPORT_EXCLUDED } from "./export-world.js";

/**
 * Exports (SPEC-013 §2.10, §2.11): one local encode over accepted material, staged so a
 * cancelled export leaves nothing partial (R-19, R-21, D11); and the world export — a folder
 * that reopens identically elsewhere, history included, caches excluded (R-22, D12).
 */

export interface FfmpegRunner {
  /** Host path to the redistributed font every generated slate uses. */
  slateFont: string;
  /** Stable encoder build identity retained by retryable private editions. */
  identity?(signal: AbortSignal): Promise<string>;
  /** Resolve the installed encoder's supported graph-file option before preparing effects. */
  graphFileOption?(signal: AbortSignal): Promise<"-/filter_complex" | "-filter_complex_script">;
  /**
   * Run one encode; resolve on success, reject on failure, honour the signal for cancel.
   * `onProgress` has only ever had ffmpeg's elapsed seconds, capped at 99; `onSeconds`, where a
   * runner gives it, is the same clock uncapped, which a caller that knows the length can turn
   * into a true percent (design turn 197d).
   */
  run(args: string[], onProgress: (percent: number) => void, signal: AbortSignal, onSeconds?: (seconds: number) => void): Promise<void>;
  /**
   * One run with raw bytes through it (Fix a spot on a take, design turn 297c): what it writes to
   * standard output, read as fast as the caller takes it, and `input`, where given, written to its
   * standard input as fast as it reads. `done` settles when it exits. Absent where the host cannot
   * pipe, and Fix a spot on a take says it needs FFmpeg.
   */
  stream?(args: string[], signal: AbortSignal, input?: AsyncIterable<Uint8Array>): { output: AsyncIterable<Uint8Array>; done: Promise<void> };
}

/**
 * Past this many characters of arguments, an encode's filter graph goes to FFmpeg in a file.
 * Windows gives a process 32,767 characters in all, counting the program's own path and every
 * quote and space. A cut of one scene reaches that long before it is large: each sound is a chain
 * in the graph, a gated take's chain spells every stretch it keeps, and a room laid from pieces
 * is a chain a piece. The effects export has always written its graph to a file for this reason;
 * the plain export did not, and failed before it started (`spawn ENAMETOOLONG`).
 */
export const INLINE_ARGUMENTS_MOST = 24_000;

/**
 * The arguments as the encoder should get them: as they were built while they are short, and
 * with the graph in `graphFile` once they are long and the runner can say which option reads
 * one. The graph is local job data, never shell code. The caller removes the file.
 */
export async function graphInFile(args: string[], runner: Pick<FfmpegRunner, "graphFileOption">, graphFile: string, signal: AbortSignal): Promise<string[]> {
  const at = args.indexOf("-filter_complex");
  if (at < 0 || at + 1 >= args.length || !runner.graphFileOption || args.reduce((sum, arg) => sum + arg.length + 3, 0) <= INLINE_ARGUMENTS_MOST) return args;
  const option = await runner.graphFileOption(signal);
  await writeFile(toExtendedLength(graphFile), args[at + 1]!, "utf8");
  return [...args.slice(0, at), option, graphFile, ...args.slice(at + 2)];
}

export interface ExportHandle {
  id: string;
  cancel(): void;
  done: Promise<
    /**
     * `bytes` is how big the film it made is (issue 3354), where the export measured it; `loudness`
     * is what a copy's first pass measured of its sound and its second applied (issue 3430); `master`
     * what a master's loudness pass measured and the gain it was brought to its target by (R-107).
     */
    { status: "done"; output: string; sidecar?: string; bytes?: number; loudness?: SendCopyLoudness; master?: MasterLoudness } | { status: "cancelled" } | { status: "failed"; error: string }
  >;
}

/**
 * What the encoder leaves at a copy's pass log: the first pass's log and macroblock tree, named for
 * the video's stream, and the same two as `.temp` while that pass is still writing them, which is
 * what a cancelled first pass leaves behind; and the loudness the first pass measured (issue 3430).
 * The export removes them all, whatever the encode did.
 */
export const SEND_COPY_PASS_FILES = ["-0.log", "-0.log.mbtree", "-0.log.temp", "-0.log.mbtree.temp", SEND_COPY_LOUDNESS_FILE] as const;

/** A pass's progress as the runner gives it: its capped percent, and its clock where it has one. */
export interface PassProgress {
  percent(percent: number): void;
  seconds(seconds: number): void;
}

/** One pass of a copy, run by whichever export is making it. */
export type SendCopyEncode = (pass: SendCopyPass, progress: PassProgress) => Promise<void>;

/**
 * A copy that fits a size, in two passes (issue 3354, SPEC-038 R-79), measured before it is published.
 *
 * The rate was worked out from the film's length, aimed short of the size, but an encoder lands near
 * its aim and not on it: eight seconds of film came out 3.5% over its aim, and three seconds of pure
 * noise nine times over. So the file is weighed. One over its size is made again from the first pass's log at a
 * rate cut by the share it overspent, and one still over is refused: a copy said to fit a size never
 * reaches the exports bigger than it.
 *
 * Its sound is measured by the first pass and, quieter than a phone plays well, raised by the second
 * (issue 3430). The retry is the second pass again, so it carries the same raise. What was measured
 * and applied comes back, for a copy that has sound to measure.
 */
export async function encodeSendCopy(copy: SendCopyRate, stage: string, passLog: string, encode: SendCopyEncode, onProgress: (percent: number) => void): Promise<SendCopyLoudness | undefined> {
  await encode({ pass: 1, videoKbps: copy.videoKbps, passLog }, exportPassProgress(copy.durationSec, onProgress, 0, 50));
  // A film with no sound has no meter in its graph, and nothing to raise.
  const measuredLufs = copy.audioKbps === null ? null
    : sendCopyMeasuredLufs(await readFile(toExtendedLength(passLog + SEND_COPY_LOUDNESS_FILE), "utf8").catch(() => ""));
  const gainDb = sendCopyGainDb(measuredLufs);
  const second = (videoKbps: number): SendCopyPass => ({ pass: 2, videoKbps, passLog, ...(gainDb > 0 ? { gainDb } : {}) });
  const loudness = measuredLufs === null ? undefined : { measuredLufs, gainDb };
  await encode(second(copy.videoKbps), exportPassProgress(copy.durationSec, onProgress, 50, 100));
  let made = (await stat(toExtendedLength(stage))).size;
  if (made <= copy.limitBytes) return loudness;
  const lower = sendCopyRetryKbps(copy, made);
  if (lower !== null) {
    // The bar holds where the second pass left it: a third half would run it backwards.
    await encode(second(lower), { percent() {}, seconds() {} });
    made = (await stat(toExtendedLength(stage))).size;
    if (made <= copy.limitBytes) return loudness;
  }
  // Rounded up, so the figure it names is over the size however little the file is.
  throw new Error(`the copy came out at ${(Math.ceil(made / BYTES_PER_MB * 100) / 100).toFixed(2)} MB, over ${copy.megabytes} MB`);
}

/**
 * What Arke's receipt says of a finished film: the stretch it holds where it is one, so it is not
 * taken for the whole film (issue 3427); what a copy made to fit a size came to, so Arke can tell the
 * person it fits (issue 3354); and what was done to a copy's sound (issue 3430).
 */
export function exportReceiptSummary(range: CutRange | undefined, fitsInMb: number | undefined, result: { bytes?: number; loudness?: SendCopyLoudness; master?: MasterLoudness }): string {
  const what = range === undefined ? "The local production export" : `The local export of frames ${range.startFrame} to ${range.endFrame}`;
  const made = fitsInMb !== undefined && result.bytes !== undefined ? ` It came to ${megabytesLabel(result.bytes)} of ${fitsInMb} MB.` : "";
  // The master's target first: a copy's raise, where there is one, is made from the master's sound (R-107).
  const master = result.master === undefined ? "" : ` ${masterLoudnessLabel(result.master)}`;
  const sound = result.loudness === undefined ? "" : ` ${sendCopyLoudnessLabel(result.loudness)}`;
  return `${what} completed.${made}${master}${sound}`;
}

/** A master's loudness target, as an export is asked for it (R-107): the figure, and its pass's arguments for a meter file. */
export interface MasterLoudnessTarget {
  targetLufs: number;
  /** Null for a film with no sound to bring anywhere. */
  meterArgs(meterFile: string): string[] | null;
}

/** The target an export plan's mix carries, as an export takes it; undefined where it has none (R-107). */
export function masterLoudnessTarget(plan: ExportPlan, worldDir: string): MasterLoudnessTarget | undefined {
  const targetLufs = plan.mix?.targetLufs;
  return targetLufs === undefined ? undefined : { targetLufs, meterArgs: file => buildMasterLoudnessArgs(plan, worldDir, file) };
}

/**
 * What a master delivered (R-109): its encode's meter, or, for a copy, what the copy's first pass
 * measured, which is the master's sound with its gain; the copy's second pass is not metered.
 */
export async function withDelivered(master: MasterLoudness, from: string | SendCopyLoudness | undefined): Promise<MasterLoudness> {
  const deliveredLufs = typeof from === "string" ? measuredLufsFromLog(await readFile(toExtendedLength(from), "utf8").catch(() => "")) : from?.measuredLufs ?? null;
  return deliveredLufs === null ? master : { ...master, deliveredLufs };
}

/** The share of the bar a master's loudness pass takes: its sound alone, decoded in a fraction of the encode's time. */
export const MASTER_LOUDNESS_SHARE = 10;

/**
 * A master's loudness pass (R-107): the mix alone through the export's own graph, metered. What it
 * measured and the gain that brings it to its target, or undefined where it had nothing to meter.
 */
export async function measureMasterLoudness(target: MasterLoudnessTarget, meterFile: string,
  run: (args: string[]) => Promise<void>): Promise<MasterLoudness | undefined> {
  const args = target.meterArgs(meterFile);
  if (args === null) return undefined;
  await run(args);
  const measuredLufs = measuredLufsFromLog(await readFile(toExtendedLength(meterFile), "utf8").catch(() => ""));
  return measuredLufs === null ? undefined : { targetLufs: target.targetLufs, measuredLufs, gainDb: masterLoudnessGainDb(target.targetLufs, measuredLufs) };
}

/**
 * A pass's share of the bar, counted against the film's length: the first pass is its first half and
 * the second the rest. A runner's percent has only ever been its clock capped at 99 (`FfmpegRunner`),
 * so it is read as seconds too, and only from a runner that never gives the clock itself.
 */
export function exportPassProgress(durationSec: number, onProgress: (percent: number) => void, from = 0, to = 100): PassProgress {
  let timed = false, last = -1;
  const at = (seconds: number) => {
    if (!Number.isFinite(seconds) || !Number.isFinite(durationSec) || durationSec <= 0) return;
    const percent = Math.max(from, Math.min(to - 1, from + Math.floor((to - from) * seconds / durationSec)));
    if (percent > last) { last = percent; onProgress(percent); }
  };
  return {
    percent: (percent) => {
      if (!timed) at(percent);
    },
    seconds: (seconds) => {
      timed = true;
      at(seconds);
    },
  };
}

/** A subtitle sidecar delivered beside the video (SPEC-038 R-27): its name and its whole text. */
export interface ExportSidecar {
  name: string;
  text: string;
}

/** Host lifecycle for derived rendering that must revalidate sources before publication. */
export interface ExportLifecycle {
  signal: AbortSignal;
  prepare?(): Promise<void>;
  /** Resolves with a copy's loudness where it made a copy (issue 3430), and a master's where it had a target (R-107). */
  render(stage: string, signal: AbortSignal): Promise<{ loudness?: SendCopyLoudness | undefined; master?: MasterLoudness | undefined } | undefined>;
  publish(write: () => Promise<void>, signal: AbortSignal): Promise<void>;
  cleanup(): Promise<void>;
  cleanupStaging(): Promise<void>;
  rollbackOutput(path: string): Promise<void>;
}

/**
 * Render an export plan to `<world>/exports/` via a staging path (R-21): the output appears
 * whole or not at all, and cancellation deletes the stage.
 */
export function runExport(
  world: WorldStore | string,
  /**
   * The encode, built against the staging path rather than the destination.
   *
   * Taking a builder instead of a plan is what lets a spine production render through its own
   * assembly: the staging discipline here -- whole or not at all -- has nothing to do with which
   * timeline produced the arguments, and there is no reason for it to know. A copy that fits a size
   * asks it for each of its two passes.
   */
  buildArgs: (stage: string, pass?: SendCopyPass, master?: MasterLoudnessPass) => string[],
  outName: string,
  runner: FfmpegRunner,
  onProgress: (percent: number) => void,
  /**
   * A sidecar that lands with the video or not at all (SPEC-038 R-30, A-10): staged beside the
   * encode, renamed after it, removed with it on cancellation or failure.
   */
  sidecar?: ExportSidecar,
  exportId?: string,
  lifecycle?: ExportLifecycle,
  /** A copy that fits a size (issue 3354), its rate worked out before this was called. A lifecycle encodes its own. */
  copy?: SendCopyRate,
  /** Frozen output range; legacy opaque argument builders may omit its duration. */
  durationSec?: number,
  /** A master's loudness target (R-107), measured before the encode. A lifecycle measures its own. */
  master?: MasterLoudnessTarget,
): ExportHandle {
  const id = exportId ?? `ex_${ulid()}`;
  if (!/^ex_[0-9A-HJKMNP-TV-Z]{26}$/.test(id)) throw new Error("invalid export id");
  const store = typeof world === "string" ? undefined : world;
  const worldDir = typeof world === "string" ? world : world.dir;
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(store ? [store.closingSignal] : []), ...(lifecycle ? [lifecycle.signal] : [])]);
  const stage = join(worldDir, ".cache", "exports", `${id}.mp4`);
  const output = join(worldDir, "exports", outName);
  const sidecarStage = sidecar === undefined ? null : join(worldDir, ".cache", "exports", `${id}-${sidecar.name}`);
  const sidecarOutput = sidecar === undefined ? null : join(worldDir, "exports", sidecar.name);
  // Where a long graph waits while the encoder reads it; gone with the stage, whatever the encode did.
  const graphStage = join(worldDir, ".cache", "exports", `${id}.ffgraph`);
  // Where a copy's first pass leaves what it measured for the second; gone the same way.
  const passLog = join(worldDir, ".cache", "exports", `${id}-pass`);
  // Where a master's loudness pass writes what it measured, and its encode what it delivered; gone the same way.
  const meterFile = join(worldDir, ".cache", "exports", `${id}${MASTER_LOUDNESS_FILE}`);
  const deliveredFile = join(worldDir, ".cache", "exports", `${id}${MASTER_DELIVERED_FILE}`);
  const render = async (): ExportHandle["done"] => {
    try {
      signal.throwIfAborted();
      await lifecycle?.prepare?.();
      await mkdir(toExtendedLength(join(worldDir, ".cache", "exports")), { recursive: true });
      await mkdir(toExtendedLength(join(worldDir, "exports")), { recursive: true });
      // A cancel that lands before the encoder starts must still cancel: an already-aborted
      // signal never invokes listeners added later, so the check happens here.
      signal.throwIfAborted();
      if (sidecar !== undefined && sidecarStage !== null) await writeFile(toExtendedLength(sidecarStage), sidecar.text, "utf8");
      let loudness: SendCopyLoudness | undefined, measured: MasterLoudness | undefined;
      // A master with a target is measured first, on the front of the bar, and the encode takes the rest (R-107).
      const from = master !== undefined && !lifecycle ? MASTER_LOUDNESS_SHARE : 0;
      if (from > 0) {
        const metered = durationSec === undefined ? undefined : exportPassProgress(durationSec, onProgress, 0, from);
        measured = await measureMasterLoudness(master!, meterFile, async args => runner.run(await graphInFile(args, runner, graphStage, signal),
          metered?.percent ?? (() => {}), signal, metered?.seconds));
      }
      const masterPass = measured === undefined ? undefined : { gainDb: measured.gainDb, meterFile: deliveredFile };
      if (lifecycle) ({ loudness, master: measured } = (await lifecycle.render(stage, signal)) ?? {});
      else if (copy === undefined) {
        const progress = durationSec === undefined ? undefined : exportPassProgress(durationSec, onProgress, from, 100);
        await runner.run(await graphInFile(buildArgs(stage, undefined, masterPass), runner, graphStage, signal), progress?.percent ?? onProgress, signal, progress?.seconds);
      } else {
        loudness = await encodeSendCopy(copy, stage, passLog, async (pass, progress) => runner.run(
          await graphInFile(buildArgs(stage, pass, masterPass), runner, graphStage, signal),
          progress.percent, signal, progress.seconds,
        ), percent => onProgress(from + Math.floor(percent * (100 - from) / 100)));
      }
      if (!lifecycle && measured !== undefined) measured = await withDelivered(measured, copy === undefined ? deliveredFile : loudness);
      signal.throwIfAborted();
      // What it made, said with it: a film's size was otherwise found only by opening its folder.
      const bytes = (await stat(toExtendedLength(stage))).size;
      const publish = async () => {
        signal.throwIfAborted();
        await rename(toExtendedLength(stage), toExtendedLength(output));
        if (sidecar !== undefined && sidecarStage !== null && sidecarOutput !== null) {
          try {
            await rename(toExtendedLength(sidecarStage), toExtendedLength(sidecarOutput));
          } catch (error) {
            // The video and subtitles are one delivery. If the second rename fails, remove the first.
            if (lifecycle) await lifecycle.rollbackOutput(output).catch(() => {});
            else await rm(toExtendedLength(output), { force: true }).catch(() => {});
            throw error;
          }
        }
      };
      if (lifecycle) await lifecycle.publish(publish, signal);
      else if (store) await store.ownedWrite(publish);
      else await publish();
      return { status: "done" as const, output: `exports/${outName}`, ...(sidecar ? { sidecar: `exports/${sidecar.name}` } : {}), bytes, ...(loudness ? { loudness } : {}),
        ...(measured ? { master: measured } : {}) };
    } catch (err) {
      if (lifecycle) await lifecycle.cleanupStaging().catch(() => {});
      else {
        await rm(toExtendedLength(stage), { force: true }).catch(() => {});
        if (sidecarStage !== null) await rm(toExtendedLength(sidecarStage), { force: true }).catch(() => {});
      }
      if (signal.aborted) return { status: "cancelled" as const };
      return { status: "failed" as const, error: err instanceof Error ? err.message : String(err) };
    } finally {
      if (!lifecycle) await rm(toExtendedLength(graphStage), { force: true }).catch(() => {});
      if (!lifecycle && copy !== undefined) {
        for (const file of SEND_COPY_PASS_FILES) await rm(toExtendedLength(passLog + file), { force: true }).catch(() => {});
      }
      if (!lifecycle && master !== undefined) for (const file of [meterFile, deliveredFile]) await rm(toExtendedLength(file), { force: true }).catch(() => {});
      await lifecycle?.cleanup().catch(() => {});
    }
  };
  const done = store ? store.withExportStaging(render).catch((error: unknown) => signal.aborted
    ? { status: "cancelled" as const }
    : { status: "failed" as const, error: error instanceof Error ? error.message : String(error) }) : render();
  return { id, cancel: () => controller.abort(), done };
}
