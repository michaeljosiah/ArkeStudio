import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defaultEffectClip, sendCopyRate, type ExportPlan } from "@arke-studio/contracts";
import { runEffectExport } from "../../src/productions/editor-effect-export.js";
import { WorldStore } from "../../src/world/store.js";
import type { EffectRasterHost } from "../../src/media/node-effect-renderer.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { tempDir } from "../tmp.js";

const effect = defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", seed: 42, startFrame: 0, durationFrames: 24 });
const plan = (): ExportPlan => ({ preset: "review-cut", frameRate: 24, totalSec: 1, items: [], overlays: [], audio: [], effectRender: {
  rendererVersion: "software-rgba-v2", width: 64, height: 64, frameRate: 24, startFrame: 0, endFrame: 24,
  effectLayers: [{ effect, trackId: "tr_fx", trackOrder: 0 }], issues: [], pictureLayers: [{ clipId: "cl_picture", trackId: "tr_picture", order: 0,
    kind: "media", label: "picture", path: "artifacts/effect-picture.png", still: true, sourceInSec: 0, startFrame: 0, endFrame: 24, fit: "contain", matte: "source-alpha" }] } });
async function world() { const store = await WorldStore.open(await makeTempWorld()); closeOnCleanup(() => store.close());
  await writeFile(join(store.dir, "artifacts/effect-picture.png"), "source-v1"); return store; }
const host: EffectRasterHost = { probePicture: async () => ({ width: 128, height: 64 }),
  renderAlpha: async request => { assert.equal(request.startFrame, 0); await writeFile(request.output, "alpha", { flag: "wx" }); } };
const runner: FfmpegRunner = { slateFont: "font.ttf", graphFileOption: async () => "-/filter_complex", run: async args => { await writeFile(args.at(-1)!, "video"); } };

test("two seconds of atmosphere in a ten-minute cut requests only 48 absolute alpha frames", async () => {
  const store = await world(), sparse = structuredClone(plan()), projection = sparse.effectRender!;
  sparse.totalSec = 600; projection.endFrame = 14_400; projection.pictureLayers = [];
  const dust = projection.effectLayers[0]!.effect;
  dust.startFrame = 7_200; dust.durationFrames = 48;
  const requested: number[][] = [], progress: number[] = [];
  const counted: EffectRasterHost = { ...host, async renderAlpha(request) {
    requested.push([request.startFrame, request.frameCount]);
    for (let frame = 1; frame <= request.frameCount; frame++) { request.onProgress?.(frame); request.onProgress?.(frame); }
    await writeFile(request.output, "alpha");
  } };
  const exported = await runEffectExport(store, sparse, "sparse.mp4", runner, counted, value => progress.push(value)).done;
  assert.equal(exported.status, "done");
  assert.deepEqual(requested, [[7_200, 48]]);
  assert.deepEqual(progress, [...new Set(progress)].sort((a, b) => a - b));
  assert.equal(progress.at(-1), 60);
  const original = projection.effectLayers[0]!;
  projection.effectLayers.push({ ...original, effect: { ...dust, id: "cl_overlap", startFrame: 7_224, durationFrames: 12 } },
    { ...original, effect: { ...dust, id: "cl_later", startFrame: 7_400, durationFrames: 12 } });
  requested.length = 0;
  assert.equal((await runEffectExport(store, sparse, "separate.mp4", runner, counted, () => {}).done).status, "done");
  assert.deepEqual(requested, [[7_200, 48], [7_400, 12]], "overlap shares a window and no frames are requested in the gap");
});

test("effect export uses the host's graph-file option and refuses unknown support before rasterizing", async () => {
  const store = await world();
  for (const option of ["-/filter_complex", "-filter_complex_script"] as const) {
    let checked = false;
    const selected: FfmpegRunner = { ...runner, graphFileOption: async () => option, run: async (args, progress, signal) => {
      const at = args.indexOf(option);
      assert.ok(at >= 0); assert.ok(!args.includes("-filter_complex"));
      assert.match(await readFile(args[at + 1]!, "utf8"), /overlay=/);
      checked = true; await runner.run(args, progress, signal);
    } };
    const result = await runEffectExport(store, plan(), "graph-option.mp4", selected, host, () => {}).done;
    assert.equal(result.status, "done", result.status === "failed" ? result.error : undefined); assert.ok(checked);
  }
  let rasterized = false;
  const missing: FfmpegRunner = { slateFont: runner.slateFont, run: runner.run };
  const refused = await runEffectExport(store, plan(), "unsupported.mp4", missing,
    { ...host, renderAlpha: async () => { rasterized = true; } }, () => {}).done;
  assert.equal(refused.status, "failed");
  if (refused.status === "failed") assert.match(refused.error, /graph-file support/);
  assert.equal(rasterized, false);
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
});

test("effect export freezes plan, measures source geometry, publishes under ownership and removes derived files", async () => {
  const store = await world(), authored = plan();
  authored.effectRender!.pictureLayers.push({ ...authored.effectRender!.pictureLayers[0]!, clipId: "outside", path: "artifacts/does-not-exist.png", startFrame: 24, endFrame: 48 });
  const before = JSON.stringify(authored);
  const handle = runEffectExport(store, authored, "effects.mp4", runner, host, () => {}, { name: "effects.srt", text: "subtitle" });
  assert.equal((await handle.done).status, "done");
  assert.equal(JSON.stringify(authored), before);
  assert.equal(await readFile(join(store.dir, "exports/effects.mp4"), "utf8"), "video");
  assert.equal(await readFile(join(store.dir, "exports/effects.srt"), "utf8"), "subtitle");
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
});

test("changed source bytes refuse publication and clean the video, sidecar, alpha and graph", async () => {
  const store = await world();
  const changed: FfmpegRunner = { ...runner, run: async args => { await runner.run(args, () => {}, new AbortController().signal);
    await writeFile(join(store.dir, "artifacts/effect-picture.png"), "source-v2"); } };
  const result = await runEffectExport(store, plan(), "changed.mp4", changed, host, () => {}, { name: "changed.srt", text: "subtitle" }).done;
  assert.equal(result.status, "failed"); if (result.status === "failed") assert.match(result.error, /source changed/);
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
  assert.ok(!(await readdir(join(store.dir, "exports"))).includes("changed.mp4"));
  assert.ok(!(await readdir(join(store.dir, "exports"))).includes("changed.srt"));
});

test("world close cancels a running effect encode before publication", async () => {
  const store = await world();
  let started!: (signal: AbortSignal) => void; const ready = new Promise<AbortSignal>(resolve => { started = resolve; });
  let exit!: () => void; const exited = new Promise<void>(resolve => { exit = resolve; });
  const slow: FfmpegRunner = { ...runner, run: async (args, _progress, signal) => {
    await writeFile(args.at(-1)!, "unfinished encode");
    started(signal); await exited; signal.throwIfAborted();
  } };
  const job = runEffectExport(store, plan(), "closed.mp4", slow, host, () => {});
  const signal = await ready, close = store.close();
  try {
    assert.ok(signal.aborted);
    assert.ok((await readdir(join(store.dir, ".cache/exports"))).some(file => file.endsWith(".mkv")));
  } finally { exit(); await close; }
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
  assert.equal((await job.done).status, "cancelled");
  assert.ok(!(await readdir(join(store.dir, "exports"))).includes("closed.mp4"));
});

test("missing host and unready reaction have named refusals, with no ordinary-export fallback", async () => {
  const store = await world();
  const missing = await runEffectExport(store, plan(), "missing.mp4", runner, undefined, () => {}).done;
  assert.equal(missing.status, "failed"); if (missing.status === "failed") assert.match(missing.error, /no deterministic effect renderer/);
  const reactive = plan(); reactive.effectRender!.effectLayers[0]!.effect = { ...effect, reaction: { ...effect.reaction, enabled: true } };
  const unready = await runEffectExport(store, reactive, "unready.mp4", runner, host, () => {}).done;
  assert.equal(unready.status, "failed"); if (unready.status === "failed") assert.match(unready.error, /Audio reaction analysis is required/);
});

test("a redirected cache is refused without deleting the other directory's matching file", async () => {
  const store = await world(), outside = await tempDir("arke-effect-outside-");
  await mkdir(join(outside, "exports"));
  const id = "ex_01ARZ3NDEKTSV4RRFFQ69G5FAV", marker = join(outside, "exports", `${id}.mp4`);
  await writeFile(marker, "belongs-to-another-job");
  await symlink(outside, join(store.dir, ".cache"), process.platform === "win32" ? "junction" : "dir");
  const result = await runEffectExport(store, plan(), "refused.mp4", runner, host, () => {}, undefined, id).done;
  assert.equal(result.status, "failed");
  assert.equal(await readFile(marker, "utf8"), "belongs-to-another-job");
});


test("ready reaction freezes its manifest and fences muted descriptor sources omitted from the export sound graph", async () => {
  const { analysisFixture } = await import("../media/effect-analysis-fixture.js");
  const { hashMediaFile } = await import("../../src/media/node-media-host.js");
  const store = await world(), authored = plan(), source = "artifacts/muted-source.wav";
  await writeFile(join(store.dir, source), "audio-v1");
  const manifest = analysisFixture({ sources: [{ path: source, sha256: await hashMediaFile(join(store.dir, source), new AbortController().signal) }] });
  authored.effectRender!.effectLayers[0]!.effect = { ...effect, audioInput: { kind: "composition-mix" }, reaction: { ...effect.reaction, enabled: true } };
  let checked = false;
  const reactive: EffectRasterHost = { ...host, renderAlpha: async request => {
    assert.equal(request.manifestsByKey?.[manifest.manifestKey]?.features.energy[0], .7);
    checked = true; await host.renderAlpha(request);
  } };
  const job = runEffectExport(store, authored, "ready.mp4", runner, reactive, () => {}, undefined, undefined, new Map([[effect.id, manifest]]));
  manifest.features.energy[0] = 0;
  assert.equal((await job.done).status, "done"); assert.ok(checked);
  const ready = analysisFixture({ sources: [{ path: source, sha256: await hashMediaFile(join(store.dir, source), new AbortController().signal) }] });
  const changed: FfmpegRunner = { ...runner, run: async args => { await runner.run(args, () => {}, new AbortController().signal); await writeFile(join(store.dir, source), "audio-v2"); } };
  const refused = await runEffectExport(store, authored, "changed-audio.mp4", changed, host, () => {}, undefined, undefined, new Map([[effect.id, ready]])).done;
  assert.equal(refused.status, "failed"); if (refused.status === "failed") assert.match(refused.error, /source changed/);
  const stale = await runEffectExport(store, authored, "stale-audio.mp4", runner, host, () => {}, undefined, undefined, new Map([[effect.id, ready]])).done;
  assert.equal(stale.status, "failed"); if (stale.status === "failed") assert.match(stale.error, /source changed before export/);
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
});

// A copy that fits a size (issue 3354): both passes read the one graph the compositor wrote, the
// second makes the film, and the pass log the encoder named itself goes with the rest.
test("a composited copy's two passes share one graph and leave no pass log", async () => {
  const store = await world(), seen: Array<{ pass: string; graph: string; text: string }> = [];
  const fit = sendCopyRate(1, 1, false);
  assert.ok(fit.ok);
  const twoPass: FfmpegRunner = { ...runner, run: async args => {
    const graph = args[args.indexOf("-/filter_complex") + 1]!, log = args[args.indexOf("-passlogfile") + 1]!, pass = args[args.indexOf("-pass") + 1]!;
    seen.push({ pass, graph, text: await readFile(graph, "utf8") });
    if (pass === "1") { await writeFile(`${log}-0.log`, "stats"); await writeFile(`${log}-0.log.mbtree`, "tree"); return; }
    await writeFile(args.at(-1)!, "video");
  } };
  const result = await runEffectExport(store, plan(), "copy.mp4", twoPass, host, () => {}, undefined, undefined, undefined, fit.copy).done;
  assert.deepEqual(result, { status: "done", output: "exports/copy.mp4", bytes: 5 });
  assert.deepEqual(seen.map(entry => entry.pass), ["1", "2"]);
  assert.equal(seen[0]!.graph, seen[1]!.graph, "written once, named by both");
  assert.match(seen[0]!.text, /overlay=/);
  assert.equal(await readFile(join(store.dir, "exports/copy.mp4"), "utf8"), "video");
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
});

// A copy's sound (issue 3430): the first pass meters the mix and the second raises a quiet one, so the
// two passes read two graphs, each written once, and a retry made over its size reads the second's.
test("a composited copy meters its sound in its first graph and raises it in its second, which its retry reads", async () => {
  const store = await world(), seen: Array<{ pass: string; graph: string; text: string }> = [];
  await writeFile(join(store.dir, "artifacts/bells.wav"), "audio");
  const sounding: ExportPlan = { ...plan(), audio: [{ path: "artifacts/bells.wav", startSec: 0, endSec: 1, gainDb: 0 }] };
  const fit = sendCopyRate(1, 1, true);
  assert.ok(fit.ok);
  const sizes = [fit.copy.limitBytes + 60_000, 5];
  const twoPass: FfmpegRunner = { ...runner, run: async args => {
    const graph = args[args.indexOf("-/filter_complex") + 1]!, log = args[args.indexOf("-passlogfile") + 1]!, pass = args[args.indexOf("-pass") + 1]!;
    seen.push({ pass, graph, text: await readFile(graph, "utf8") });
    if (pass === "1") { await writeFile(`${log}-0.log`, "stats"); await writeFile(`${log}-loudness.txt`, "lavfi.r128.I=-26.000\n"); return; }
    await writeFile(args.at(-1)!, Buffer.alloc(sizes.shift()!));
  } };
  const result = await runEffectExport(store, sounding, "copy.mp4", twoPass, host, () => {}, undefined, undefined, undefined, fit.copy).done;
  assert.deepEqual(result, { status: "done", output: "exports/copy.mp4", bytes: 5, loudness: { measuredLufs: -26, gainDb: 6 } });
  assert.deepEqual(seen.map(entry => entry.pass), ["1", "2", "2"]);
  assert.match(seen[0]!.text, /,ebur128=metadata=1:framelog=quiet,ametadata=mode=print/);
  assert.match(seen[1]!.text, /asetpts=PTS-STARTPTS,alimiter=limit=0\.891251:level=false:latency=true,volume=6dB,alimiter=/);
  assert.notEqual(seen[0]!.graph, seen[1]!.graph, "the meter's graph is not the raise's");
  assert.equal(seen[2]!.graph, seen[1]!.graph, "the retry reads the raise's graph");
  assert.deepEqual(await readdir(join(store.dir, ".cache/exports")), []);
});

// SPEC-053 export cleanup keeps ownership checks when the world was opened through an alias.
test("effect export cleans its owned intermediates through a world directory alias", async () => {
  const target = await makeTempWorld(), aliases = await tempDir("arke-effect-alias-");
  const alias = join(aliases, "world");
  await symlink(target, alias, process.platform === "win32" ? "junction" : "dir");
  const store = await WorldStore.open(alias); closeOnCleanup(() => store.close());
  await writeFile(join(store.dir, "artifacts/effect-picture.png"), "source-v1");
  const result = await runEffectExport(store, plan(), "alias.mp4", runner, host, () => {}).done;
  assert.equal(result.status, "done", result.status === "failed" ? result.error : undefined);
  assert.deepEqual(await readdir(join(target, ".cache/exports")), []);
  assert.equal(await readFile(join(target, "exports/alias.mp4"), "utf8"), "video");
});
