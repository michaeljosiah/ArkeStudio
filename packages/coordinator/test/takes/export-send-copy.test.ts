import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildFfmpegArgs, sendCopyRate, sendCopyRetryKbps, type DomainEvent, type ExportPlan, type SendCopyPass, type SendCopyRate } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { exportReceiptSummary, runExport, type FfmpegRunner } from "../../src/takes/export.js";
import { WorldStore } from "../../src/world/store.js";
import { assembleStory } from "../productions/assemble.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";

/**
 * A copy that fits a size (issue 3354, SPEC-038 R-76 – R-79): two passes over the film, the first
 * measuring it into a pass log in the export's own staging and the second making the file at the
 * rate worked out from its length. The file is weighed before it is published; the pass log goes
 * with the stage whatever the encode did; and a film too long to fit is refused before anything runs.
 */

const font = "/fonts/Geist-Regular.ttf", exportId = "ex_01J8F3K2QW9VZX4N7M0RTYB6HC";
const plan: ExportPlan = { preset: "master", frameRate: 24, items: [{ type: "slate", label: "SHOT 1 · 4.0s", durationSec: 4 }], overlays: [], audio: [], totalSec: 4 };
const build = (worldDir: string) => (stage: string, pass?: SendCopyPass) => buildFfmpegArgs(plan, worldDir, stage, font, undefined, pass);
const option = (args: string[], name: string) => args[args.indexOf(name) + 1]!;
const copyOf = (durationSec: number, megabytes: number): SendCopyRate => {
  const fit = sendCopyRate(durationSec, megabytes, false);
  assert.ok(fit.ok);
  return fit.copy;
};

/** An encoder that keeps a pass log as x264 does and writes the second pass at the sizes given, in turn. */
function encoder(sizes: number[], calls: string[][]): FfmpegRunner {
  return {
    slateFont: font,
    run: async (args, _progress, _signal, onSeconds) => {
      calls.push(args);
      const log = option(args, "-passlogfile");
      onSeconds?.(2);
      if (option(args, "-pass") === "1") {
        await writeFile(`${log}-0.log`, "stats");
        await writeFile(`${log}-0.log.mbtree`, "tree");
        return;
      }
      await writeFile(args.at(-1)!, Buffer.alloc(sizes.shift()!));
    },
  };
}

describe("a copy encoded in two passes", () => {
  it("measures, then makes the copy, says its size, and leaves no pass log", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [], percents: number[] = [];
    const copy = copyOf(4, 1);
    const result = await runExport(worldDir, build(worldDir), "copy.mp4", encoder([900_000], calls), (percent) => percents.push(percent), undefined, exportId, undefined, copy).done;
    assert.deepEqual(result, { status: "done", output: "exports/copy.mp4", bytes: 900_000 });
    assert.deepEqual(calls.map((args) => option(args, "-pass")), ["1", "2"]);
    assert.equal(option(calls[0]!, "-passlogfile"), join(worldDir, ".cache", "exports", `${exportId}-pass`), "in the export's own staging");
    assert.deepEqual(calls.map((args) => option(args, "-b:v")), [`${copy.videoKbps}k`, `${copy.videoKbps}k`]);
    assert.deepEqual(calls[0]!.slice(-3), ["-f", "null", "-"], "the first pass writes nothing");
    assert.equal(calls[1]!.at(-1), join(worldDir, ".cache", "exports", `${exportId}.mp4`), "the second writes the stage");
    // Two seconds into a four-second film is a quarter of the way, and three quarters in the second pass.
    assert.deepEqual(percents, [25, 75]);
    assert.equal((await stat(join(worldDir, "exports", "copy.mp4"))).size, 900_000);
    assert.deepEqual(await readdir(join(worldDir, ".cache", "exports")), [], "the stage, its graph and the pass log are gone");
  });

  it("makes the second pass again, lower, when the copy came out over its size", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [];
    const copy = copyOf(4, 1), over = copy.limitBytes + 51_424;
    const result = await runExport(worldDir, build(worldDir), "retry.mp4", encoder([over, 1_000_000], calls), () => {}, undefined, exportId, undefined, copy).done;
    assert.deepEqual(result, { status: "done", output: "exports/retry.mp4", bytes: 1_000_000 });
    assert.deepEqual(calls.map((args) => option(args, "-pass")), ["1", "2", "2"], "from the first pass's log; it is not measured again");
    assert.equal(option(calls[2]!, "-b:v"), `${sendCopyRetryKbps(copy, over)}k`);
    assert.ok(sendCopyRetryKbps(copy, over)! < copy.videoKbps);
    assert.deepEqual(await readdir(join(worldDir, ".cache", "exports")), []);
  });

  it("refuses a copy still over its size, and publishes nothing", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [];
    const copy = copyOf(4, 1);
    const result = await runExport(worldDir, build(worldDir), "over.mp4", encoder([copy.limitBytes + 60_000, copy.limitBytes + 1], calls), () => {}, undefined, exportId, undefined, copy).done;
    assert.deepEqual(result, { status: "failed", error: "the copy came out at 1.01 MB, over 1 MB" });
    assert.equal(calls.length, 3);
    await assert.rejects(() => stat(join(worldDir, "exports", "over.mp4")), "nothing over its size reaches the exports");
    assert.deepEqual(await readdir(join(worldDir, ".cache", "exports")), []);
  });

  it("takes the first pass's partial log with it when cancelled", async () => {
    const worldDir = await tempDir("arke-send-copy-");
    let started!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const slow: FfmpegRunner = {
      slateFont: font,
      run: async (args, _progress, signal) => {
        const log = option(args, "-passlogfile");
        // What x264 holds while its first pass runs: the log and the tree, both still `.temp`.
        await writeFile(`${log}-0.log.temp`, "partial");
        await writeFile(`${log}-0.log.mbtree.temp`, "partial");
        await new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          started();
        });
      },
    };
    const handle = runExport(worldDir, build(worldDir), "cancelled.mp4", slow, () => {}, undefined, exportId, undefined, copyOf(4, 1));
    await ready;
    handle.cancel();
    assert.equal((await handle.done).status, "cancelled");
    assert.deepEqual(await readdir(join(worldDir, ".cache", "exports")), []);
  });
});

/**
 * A copy's sound (issue 3430): its first pass meters the mix and, quieter than −20 LUFS, its second
 * raises it by one gain ahead of the mix's limiter. The encoder here writes what FFmpeg's meter writes.
 */
describe("a copy's sound", () => {
  const sounding: ExportPlan = { ...plan, audio: [{ path: "artifacts/bells.wav", startSec: 0, endSec: 4, gainDb: 0 }] };
  const buildSounding = (worldDir: string) => (stage: string, pass?: SendCopyPass) => buildFfmpegArgs(sounding, worldDir, stage, font, undefined, pass);
  const soundOf = (args: string[]) => option(args, "-filter_complex").split(";").find((step) => step.endsWith("[aout]"))!;
  const limiter = "alimiter=limit=0.891251:level=false:latency=true[aout]";
  // A raised copy's limiter holds a decibel lower, at −2, so its encode stays under −1 dBTP (issue 3437).
  const held = "alimiter=limit=0.794328:level=false:latency=true[aout]";
  const sizedCopy = () => {
    const fit = sendCopyRate(4, 1, true);
    assert.ok(fit.ok);
    return fit.copy;
  };
  /** An encoder whose first pass meters the mix at `lufs` (nothing, for null) and whose later passes write the sizes given, in turn. */
  function metering(lufs: number | null, sizes: number[], calls: string[][]): FfmpegRunner {
    return {
      slateFont: font,
      run: async (args) => {
        calls.push(args);
        const log = option(args, "-passlogfile");
        if (option(args, "-pass") === "1") {
          await writeFile(`${log}-0.log`, "stats");
          if (lufs !== null) await writeFile(`${log}-loudness.txt`, `frame:0    pts:0       pts_time:0\nlavfi.r128.I=-70.000\nframe:39   pts:187200  pts_time:3.9\nlavfi.r128.I=${lufs.toFixed(3)}\n`);
          return;
        }
        await writeFile(args.at(-1)!, Buffer.alloc(sizes.shift()!));
      },
    };
  }

  it("raises a quiet copy to −20 LUFS after the mix's limiter, says what it did, and keeps the raise when it is made again", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [], copy = sizedCopy();
    const result = await runExport(worldDir, buildSounding(worldDir), "quiet.mp4", metering(-23.94, [copy.limitBytes + 51_424, 900_000], calls), () => {}, undefined, exportId, undefined, copy).done;
    assert.deepEqual(result, { status: "done", output: "exports/quiet.mp4", bytes: 900_000, loudness: { measuredLufs: -23.9, gainDb: 3.9 } });
    assert.deepEqual(calls.map((args) => option(args, "-pass")), ["1", "2", "2"], "made again from the first pass's log");
    assert.match(soundOf(calls[0]!), /,alimiter=limit=0\.891251:level=false:latency=true,ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi\.r128\.I:file=.+-pass-loudness\.txt\[aout\]$/, "the first pass meters the mix after its limiter");
    for (const second of calls.slice(1)) assert.ok(soundOf(second).endsWith(`asetpts=PTS-STARTPTS,alimiter=limit=0.891251:level=false:latency=true,volume=3.9dB,${held}`),
      "the raise is applied to the sound the first pass measured, held lower, in the retry too");
    assert.deepEqual(await readdir(join(worldDir, ".cache", "exports")), [], "the meter's file goes with the pass log");
  });

  it("leaves a copy already at −20 or louder as mixed, and still says what it measured", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [];
    const result = await runExport(worldDir, buildSounding(worldDir), "loud.mp4", metering(-18.2, [900_000], calls), () => {}, undefined, exportId, undefined, sizedCopy()).done;
    assert.deepEqual(result, { status: "done", output: "exports/loud.mp4", bytes: 900_000, loudness: { measuredLufs: -18.2, gainDb: 0 } });
    assert.ok(soundOf(calls[1]!).endsWith(`asetpts=PTS-STARTPTS,${limiter}`), "nothing between the mix and its limiter");
    assert.equal(calls[1]!.some((arg) => arg.includes("volume=-")), false, "and never a cut");
  });

  it("raises nothing it could not measure, and never touches the master", async () => {
    const worldDir = await tempDir("arke-send-copy-"), calls: string[][] = [];
    const unmetered = await runExport(worldDir, buildSounding(worldDir), "unmetered.mp4", metering(null, [900_000], calls), () => {}, undefined, exportId, undefined, sizedCopy()).done;
    assert.deepEqual(unmetered, { status: "done", output: "exports/unmetered.mp4", bytes: 900_000 });
    assert.ok(soundOf(calls[1]!).endsWith(`asetpts=PTS-STARTPTS,${limiter}`));
    const masterCalls: string[][] = [];
    const master = await runExport(worldDir, buildSounding(worldDir), "master.mp4", encoder([1], masterCalls), () => {}, undefined, "ex_01J8F3K2QW9VZX4N7M0RTYB6HD").done;
    assert.equal(master.status, "done");
    assert.equal("loudness" in master, false);
    assert.ok(soundOf(masterCalls[0]!).endsWith(`asetpts=PTS-STARTPTS,${limiter}`), "the master is mixed as it always was");
    assert.equal(masterCalls[0]!.some((arg) => arg.includes("ebur128")), false);
  });

  it("is named in Arke's receipt", () => {
    assert.equal(exportReceiptSummary(undefined, 30, { bytes: 29_987_123, loudness: { measuredLufs: -23.9, gainDb: 3.9 } }),
      "The local production export completed. It came to 28.6 MB of 30 MB. Its sound was brought from −23.9 to −20 LUFS.");
    assert.equal(exportReceiptSummary({ startFrame: 6123, endFrame: 17900 }, 30, { bytes: 1_048_576, loudness: { measuredLufs: -18.9, gainDb: 0 } }),
      "The local export of frames 6123 to 17900 completed. It came to 1.0 MB of 30 MB. Its sound measured −18.9 LUFS and was left as mixed.");
    assert.equal(exportReceiptSummary(undefined, undefined, { bytes: 1_048_576 }), "The local production export completed.", "a master says nothing of either");
  });
});

describe("a copy asked for through export-cut", () => {
  it("is refused before anything runs when the film is too long, and otherwise made, named by its size and weighed", async () => {
    const dir = await makeTempWorld(), store = await WorldStore.open(dir);
    closeOnCleanup(() => store.close());
    const events: DomainEvent[] = [], calls: string[][] = [];
    const coordinator = new Coordinator({ provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store }, adapter: null, appVersion: "test",
      changeLogPath: join(dir, ".cache/test-events.jsonl"), observeEvent: (event) => { events.push(event); }, ffmpeg: encoder([2048], calls) });
    const timeline = await assembleStory(store, "saltlight");
    const progress = (from: number) => events.slice(from).filter((event): event is Extract<DomainEvent, { type: "export.progress" }> => event.type === "export.progress");

    // The story's shots run over a minute, and 1 MB of that would leave the picture under its floor.
    const before = events.length;
    await coordinator.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", preset: "master", timelineRevision: timeline.revision, fitsInMb: 1 });
    const [refused, ...rest] = progress(before);
    assert.deepEqual(rest, []);
    assert.equal(refused?.status, "failed");
    assert.match(refused?.error ?? "", /^Too long for 1 MB · needs \d+ MB$/);
    assert.equal(calls.length, 0, "nothing ran");

    const after = events.length;
    await coordinator.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", preset: "master", timelineRevision: timeline.revision, fitsInMb: 30 });
    await Promise.all(coordinator["backgroundWork"]);
    const done = progress(after).find((event) => event.status === "done");
    assert.ok(done, JSON.stringify(progress(after)));
    assert.match(done.output ?? "", /^exports\/saltlight-master-30mb-\d{14}\.mp4$/, "the copy's name says the size it fits");
    assert.equal(done.bytes, 2048, "and its event, what it came to");
    assert.deepEqual(calls.map((args) => option(args, "-pass")), ["1", "2"]);
    assert.ok(option(calls[1]!, "-filter_complex").includes("scale=1280:720,setsar=1[copy]"), "a 1080p master's copy is 720p");
    assert.equal(await readFile(join(dir, done.output!), "utf8"), "\0".repeat(2048));
    assert.deepEqual((await readdir(join(dir, ".cache", "exports"))).filter((name) => name.includes("-pass")), []);
    await coordinator["changeLog"].drain();
  });
});

describe("a film's size after a reload or a restart", () => {
  it("is replayed to a window that rejoins and read from the film after a restart, while the receipt keeps the shape older builds read", async () => {
    const dir = await makeTempWorld(), store = await WorldStore.open(dir), log = join(dir, ".cache/test-events.jsonl");
    closeOnCleanup(() => store.close());
    const host = (events: DomainEvent[]) => new Coordinator({ provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store }, adapter: null, appVersion: "test",
      changeLogPath: log, observeEvent: (event) => { events.push(event); }, ffmpeg: encoder([2048], []) });
    const sizes = (events: readonly DomainEvent[], exportId: string) => events.flatMap((event) => event.type === "export.progress" && event.exportId === exportId ? [event.bytes] : []);
    const events: DomainEvent[] = [];
    const coordinator = host(events);
    const timeline = await assembleStory(store, "saltlight");
    await coordinator.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", preset: "master", timelineRevision: timeline.revision, fitsInMb: 30 });
    await Promise.all(coordinator["backgroundWork"]);
    const done = events.find((event): event is Extract<DomainEvent, { type: "export.progress" }> => event.type === "export.progress" && event.status === "done");
    assert.ok(done, "the copy was made");
    // A window that reloads or reconnects is told the film again, with what it came to.
    await coordinator["refreshWorldSnapshot"](WORLD_ID);
    assert.deepEqual(sizes(coordinator.serverApplication.getInitialEvents!(), done.exportId), [2048]);
    // The receipt keeps the shape a build from before the size reads: it is strict, and that build would skip it.
    const receipt = JSON.parse(await readFile(join(dir, "exports/.completed", `${done.exportId}.json`), "utf8")) as Record<string, unknown>;
    assert.equal("bytes" in receipt, false);
    await coordinator["changeLog"].drain();

    // A restart that has lost the log reads the size from the film itself, and says it on both replays.
    await rm(log, { force: true });
    const restoredEvents: DomainEvent[] = [];
    const restarted = host(restoredEvents);
    await restarted["durableExportReads"](WORLD_ID);
    assert.deepEqual(sizes(restoredEvents, done.exportId), [2048], "announced as the world opens");
    await restarted["refreshWorldSnapshot"](WORLD_ID);
    assert.deepEqual(sizes(restarted.serverApplication.getInitialEvents!(), done.exportId), [2048], "and replayed to a window that joins after");
    await restarted["changeLog"].drain();
  });
});
