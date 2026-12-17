import { createHash } from "node:crypto";
import { lstat, open, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { buildFfmpegArgs, containedPictureRect, effectCapabilityProblem, effectRenderCapabilityProblem, ulid, EFFECT_ANALYSIS_PROFILE, EffectFeatureManifestSchema, effectAudioSourceFingerprintMaterial, effectManifestFingerprintMaterial, prepareEffectReactions, type EffectFeatureManifest, type EffectAlphaInput, type EffectClip, type ExportPlan, type SendCopyRate } from "@arke-studio/contracts";
import { encodeSendCopy, exportPassProgress, masterLoudnessTarget, measureMasterLoudness, runExport, withDelivered, MASTER_LOUDNESS_SHARE, SEND_COPY_PASS_FILES, type ExportHandle, type ExportSidecar,
  type FfmpegRunner } from "../takes/export.js";
import type { EffectRasterHost } from "../media/node-effect-renderer.js";
import { MASTER_DELIVERED_FILE, MASTER_LOUDNESS_FILE, partitionEffectBlendLayers, type MasterLoudness, type PictureBlendMode } from "@arke-studio/contracts";
import { hashMediaFile } from "../media/node-media-host.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import type { WorldStore } from "../world/store.js";

const MAX_INTERMEDIATE_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_GROUPS = 128;

/** Merge overlapping and touching activity on the production clock, retaining authored layer order separately. */
function activeRanges(effects: EffectClip[], start: number, end: number) {
  const ranges: Array<{ startFrame: number; endFrame: number }> = [];
  for (const effect of [...effects].sort((a, b) => a.startFrame - b.startFrame)) {
    const startFrame = Math.max(start, effect.startFrame), endFrame = Math.min(end, effect.startFrame + effect.durationFrames);
    if (startFrame >= endFrame) continue;
    const previous = ranges.at(-1);
    if (previous && startFrame <= previous.endFrame) previous.endFrame = Math.max(previous.endFrame, endFrame);
    else ranges.push({ startFrame, endFrame });
  }
  return ranges;
}

/** Frozen effects use production frames throughout. Only the delivery graph rebases its clock.
 * The caller captures matching authored settings and ready analyses together. Subsequent edits
 * do not change that export snapshot; source bytes remain mutable and are fenced at publication. */
export function runEffectExport(store: WorldStore, authored: ExportPlan, outName: string, runner: FfmpegRunner,
  host: EffectRasterHost | undefined, notifyProgress: (percent: number) => void, sidecar?: ExportSidecar, exportId?: string, analysis?: ReadonlyMap<string, EffectFeatureManifest>,
  copy?: SendCopyRate): ExportHandle {
  const plan = structuredClone(authored), id = exportId ?? `ex_${ulid()}`;
  let lastPercent = -1;
  const onProgress = (percent: number) => { if (percent > lastPercent) { lastPercent = percent; notifyProgress(percent); } };
  const manifests: Record<string, EffectFeatureManifest> = {}, manifestKeys: Record<string, string> = {};
  let analysisError: Error | undefined, manifestBytes = 0;
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  try {
    for (const [effectId, value] of analysis ?? []) {
      if (!manifests[value.manifestKey]) {
        manifestBytes += Buffer.byteLength(JSON.stringify(value));
        if (manifestBytes > EFFECT_ANALYSIS_PROFILE.maxFrozenManifestBytes) throw new Error("Frozen effect analysis exceeds its 32 MiB budget");
        const manifest = EffectFeatureManifestSchema.parse(value);
        if (digest(effectAudioSourceFingerprintMaterial(manifest.descriptor)) !== manifest.sourceFingerprint || digest(effectManifestFingerprintMaterial(manifest)) !== manifest.manifestKey) throw new Error("Effect analysis manifest identity changed");
        manifests[manifest.manifestKey] = manifest;
      }
      manifestKeys[effectId] = value.manifestKey;
    }
  } catch (error) { analysisError = error instanceof Error ? error : new Error(String(error)); }
  if (plan.effectRender) plan.effectRender.pictureLayers = plan.effectRender.pictureLayers.filter(layer => layer.startFrame < plan.effectRender!.endFrame && layer.endFrame > plan.effectRender!.startFrame);
  const derivedPaths: string[] = [], identities = new Map<string, string>();
  const ownedFiles = new Map<string, { dev: bigint; ino: bigint; portable: string }>(), stages: string[] = [];
  const portablePaths = new Map<string, string>();
  const ownedPath = async (portable: string, create = false) => {
    const path = await containedWorldFilePath(store.dir, portable, create, "effect-export");
    portablePaths.set(path, portable); return path;
  };
  const remember = async (path: string) => {
    const portable = portablePaths.get(path);
    if (!portable) throw new Error("Effect export file has no validated authority path");
    const info = await lstat(path, { bigint: true }); ownedFiles.set(path, { dev: info.dev, ino: info.ino, portable });
  };
  const discard = async (path: string) => {
    try {
      const owned = ownedFiles.get(path);
      if (!owned) return;
      const validated = await ownedPath(owned.portable);
      const current = await lstat(validated, { bigint: true });
      if (current.dev === owned.dev && current.ino === owned.ino) await unlink(validated);
    } catch { /* A disappeared or redirected cache path is no longer ours to remove. */ }
  };
  const sources = [...new Set([...(plan.effectRender?.pictureLayers.flatMap(layer => layer.path ? [layer.path] : []) ?? []), ...plan.audio.map(clip => clip.path), ...Object.values(manifests).flatMap(manifest => manifest.descriptor.sources.map(source => source.path))])];
  return runExport(store, () => { throw new Error("effect export requires its renderer"); }, outName, runner, onProgress, sidecar, id, {
    signal: store.closingSignal,
    async prepare() {
      if (analysisError) throw analysisError;
      if (!host) throw new Error("This host has no deterministic effect renderer. Configure its media worker to export effects.");
      if (!plan.effectRender) throw new Error("Effect export requires a frozen effect plan");
      if (!outName || /[\\/]/.test(outName) || (sidecar && /[\\/]/.test(sidecar.name))) throw new Error("Invalid effect export filename");
      await store.assertOwnership();
      await ownedPath(`.cache/exports/${id}.mp4`, true);
      await ownedPath(`exports/${outName}`, true);
      if (sidecar) { await ownedPath(`.cache/exports/${id}-${sidecar.name}`, true); await ownedPath(`exports/${sidecar.name}`, true); }
      for (const name of [`${id}.mp4`, ...(sidecar ? [`${id}-${sidecar.name}`] : [])]) {
        const path = await ownedPath(`.cache/exports/${name}`, true);
        const reservation = await open(path, "wx"); await reservation.close();
        await remember(path); stages.push(path);
      }
    },
    async render(stage, signal) {
      const projection = plan.effectRender!;
      if (!runner.graphFileOption) throw new Error("This encoder host cannot determine effect graph-file support");
      const graphOption = await runner.graphFileOption(signal);
      if (projection.rendererVersion !== "software-rgba-v2") throw new Error("Unsupported effect renderer version");
      const activeReaction = projection.effectLayers.filter(({ effect }) => effect.reaction.enabled && effect.startFrame < projection.endFrame && effect.startFrame + effect.durationFrames > projection.startFrame &&
        (effect.target.kind === "composition" || projection.pictureLayers.some(picture => picture.kind === "media" &&
          (effect.target.kind === "picture-track" ? effect.target.trackId === picture.trackId : effect.target.kind === "visual-clip" && effect.target.clipId === picture.clipId) &&
          Math.max(projection.startFrame, picture.startFrame, effect.startFrame) < Math.min(projection.endFrame, picture.endFrame, effect.startFrame + effect.durationFrames))));
      for (const { effect } of activeReaction) {
        const manifest = manifests[manifestKeys[effect.id] ?? ""];
        if (!manifest) throw new Error("Audio reaction analysis is required before exporting enabled reaction.");
        if (manifest.descriptor.frameRate !== projection.frameRate || manifest.features.startFrame > Math.max(projection.startFrame, effect.startFrame) ||
          manifest.features.endFrame < Math.min(projection.endFrame, effect.startFrame + effect.durationFrames)) throw new Error("Audio reaction analysis does not cover this export's production clock.");
      }
      prepareEffectReactions(activeReaction.map(layer => layer.effect), manifests, manifestKeys, projection);
      const frames = projection.endFrame - projection.startFrame;
      if (!Number.isSafeInteger(frames) || frames < 1 || frames > 108_000) throw new Error("Effect export supports at most 108,000 frames per delivery");
      const problem = effectRenderCapabilityProblem(projection);
      if (problem) throw new Error(problem);
      for (const source of sources) identities.set(source, await hashMediaFile(await ownedPath(source), signal));
      for (const manifest of Object.values(manifests)) for (const source of manifest.descriptor.sources) {
        if (identities.get(source.path) !== source.sha256) throw new Error(`Audio reaction source changed before export: ${source.path}`);
      }
      for (const picture of projection.pictureLayers) if (picture.kind === "media" && picture.path) {
        const measured = await host!.probePicture(await ownedPath(picture.path), signal);
        picture.sourceSize = { width: measured.width, height: measured.height };
        if (!picture.still && measured.durationSec) picture.sourceOutSec = Math.min(picture.sourceOutSec ?? Infinity, measured.durationSec);
      }
      const groups: Array<{ pictureClipId?: string; effects: EffectClip[]; blendMode: PictureBlendMode; width: number; height: number; startFrame: number; endFrame: number }> = [];
      const intersects = (effect: EffectClip, start: number, end: number) => effect.startFrame < end && effect.startFrame + effect.durationFrames > start;
      for (const picture of projection.pictureLayers) {
        if (picture.kind !== "media" || !picture.sourceSize) continue;
        const start = Math.max(projection.startFrame, picture.startFrame), end = Math.min(projection.endFrame, picture.endFrame);
        const effects = projection.effectLayers.map(layer => layer.effect).filter(effect => intersects(effect, start, end) &&
          (effect.target.kind === "visual-clip" && effect.target.clipId === picture.clipId || effect.target.kind === "picture-track" && effect.target.trackId === picture.trackId));
        if (effects.length && start < end) for (const group of partitionEffectBlendLayers(effects)) groups.push({ pictureClipId: picture.clipId, ...group,
          ...containedPictureRect(picture.sourceSize.width, picture.sourceSize.height, projection.width, projection.height), startFrame: start, endFrame: end });
      }
      const composition = projection.effectLayers.map(layer => layer.effect).filter(effect => effect.target.kind === "composition" && intersects(effect, projection.startFrame, projection.endFrame));
      for (const group of partitionEffectBlendLayers(composition)) groups.push({ ...group, width: projection.width, height: projection.height, startFrame: projection.startFrame, endFrame: projection.endFrame });
      if (groups.length > MAX_GROUPS) throw new Error(`Effect export supports at most ${MAX_GROUPS} target groups per delivery`);
      // Keep the existing encoder input budget. A heavily fragmented group can use its enclosing
      // range, so adding gaps to an otherwise supported film cannot make it undeliverable.
      let spareInputs = MAX_GROUPS - groups.length;
      const windows = groups.flatMap(group => {
        let ranges = activeRanges(group.effects, group.startFrame, group.endFrame);
        if (ranges.length > spareInputs + 1) ranges = [{ startFrame: ranges[0]!.startFrame, endFrame: ranges.at(-1)!.endFrame }];
        spareInputs -= Math.max(0, ranges.length - 1);
        return ranges.map(range => ({ ...group, ...range, trimmed: range.startFrame !== group.startFrame || range.endFrame !== group.endFrame,
          effects: group.effects.filter(effect => intersects(effect, range.startFrame, range.endFrame)) }));
      });
      const alpha: EffectAlphaInput[] = [];
      let diskBytes = 0, completedFrames = 0;
      const totalFrames = windows.reduce((sum, group) => sum + group.endFrame - group.startFrame, 0);
      for (const [index, group] of windows.entries()) {
        // The worker checks simultaneous active layers too; checking here refuses before doing
        // an expensive encode. Sequential clips do not consume a simultaneous-layer budget.
        for (const frame of new Set(group.effects.flatMap(effect => [Math.max(effect.startFrame, group.startFrame), Math.min(effect.startFrame + effect.durationFrames - 1, group.endFrame - 1)]))) {
          const issue = effectCapabilityProblem(group.effects.filter(effect => effect.startFrame <= frame && effect.startFrame + effect.durationFrames > frame), group.width, group.height);
          if (issue) throw new Error(issue);
        }
        const path = await ownedPath(`.cache/exports/${id}-effects-${index}.mkv`, true);
        await host!.renderAlpha({ ...group, output: path, frameRate: projection.frameRate, frameCount: group.endFrame - group.startFrame, signal,
          manifestsByKey: manifests, manifestKeyByEffectId: manifestKeys,
          maxBytes: MAX_INTERMEDIATE_BYTES - diskBytes,
          onProgress: frame => onProgress(Math.floor(60 * (completedFrames + frame) / Math.max(1, totalFrames))) });
        derivedPaths.push(path);
        await remember(path);
        diskBytes += (await stat(path)).size;
        if (diskBytes > MAX_INTERMEDIATE_BYTES) throw new Error("Effect intermediates exceeded the 8 GiB job disk budget");
        completedFrames += group.endFrame - group.startFrame;
        alpha.push({ path, startFrame: group.startFrame, endFrame: group.endFrame, blendMode: group.blendMode,
          ...(group.trimmed ? { transparentOutsideWindow: true } : {}), ...(group.pictureClipId ? { pictureClipId: group.pictureClipId } : {}) });
      }
      // Windows command lines are bounded. The graph is local job data, never shell code. Each graph
      // is written once and named by every encode that runs it: a copy's first pass meters its sound
      // and its second may raise it (issue 3430), so the two can differ, and a retry runs the second's.
      const graphs = new Map<string, string>();
      const withGraph = async (args: string[]) => {
        const graphIndex = args.indexOf("-filter_complex");
        if (graphIndex < 0) return args;
        const text = args[graphIndex + 1]!;
        let graph = graphs.get(text);
        if (graph === undefined) {
          const path = await ownedPath(`.cache/exports/${id}-effects${graphs.size === 0 ? "" : `-${graphs.size + 1}`}.ffgraph`, true);
          await writeFile(path, text, { flag: "wx" }); derivedPaths.push(path); await remember(path);
          graphs.set(text, graph = path);
        }
        args.splice(graphIndex, 2, graphOption, graph);
        return args;
      };
      // A master with a target is measured before it is encoded (SPEC-038 R-107), on its own share of the bar.
      let master: MasterLoudness | undefined;
      const target = plan.mix?.targetLufs, from = target === undefined ? 60 : 60 + MASTER_LOUDNESS_SHARE / 2;
      if (target !== undefined) {
        const meterFile = await ownedPath(`.cache/exports/${id}${MASTER_LOUDNESS_FILE}`, true), metered = exportPassProgress(plan.totalSec, onProgress, 60, from);
        try {
          master = await measureMasterLoudness(masterLoudnessTarget(plan, store.dir)!, meterFile,
            async args => runner.run(await withGraph(args), metered.percent, signal, metered.seconds));
        } finally {
          await remember(meterFile).catch(() => {}); await discard(meterFile);
        }
      }
      const delivered = master === undefined ? undefined : await ownedPath(`.cache/exports/${id}${MASTER_DELIVERED_FILE}`, true);
      const masterPass = master === undefined ? undefined : { gainDb: master.gainDb, meterFile: delivered! };
      if (copy === undefined) {
        const progress = exportPassProgress(plan.totalSec, onProgress, from, 100);
        try {
          await runner.run(await withGraph(buildFfmpegArgs(plan, store.dir, stage, runner.slateFont, alpha, undefined, masterPass)), progress.percent, signal, progress.seconds);
          return { master: master === undefined ? undefined : await withDelivered(master, delivered) };
        } finally {
          if (delivered !== undefined) { await remember(delivered).catch(() => {}); await discard(delivered); }
        }
      }
      // A copy that fits a size (issue 3354): its pass log beside the stage this export already owns.
      const passLog = join(dirname(await ownedPath(`.cache/exports/${id}.mp4`)), `${id}-pass`);
      const loudness = await encodeSendCopy(copy, stage, passLog, async (pass, progress) => runner.run(
        await withGraph(buildFfmpegArgs(plan, store.dir, stage, runner.slateFont, alpha, pass, masterPass)),
        progress.percent, signal, progress.seconds,
      ), percent => onProgress(from + Math.floor(percent * (100 - from) / 100)));
      return { loudness, master: master === undefined ? undefined : await withDelivered(master, loudness) };
    },
    async publish(write, signal) {
      await store.ownedWrite(async () => {
        if (signal.aborted) throw new Error("Effect export cancelled before publication");
        for (const [source, hash] of identities) if (await hashMediaFile(await ownedPath(source), signal) !== hash) throw new Error(`Export source changed while rendering: ${source}`);
        await ownedPath(`.cache/exports/${id}.mp4`);
        await containedWorldFilePath(store.dir, `exports/${outName}`, false, "effect-export", true);
        if (sidecar) { await ownedPath(`.cache/exports/${id}-${sidecar.name}`); await containedWorldFilePath(store.dir, `exports/${sidecar.name}`, false, "effect-export", true); }
        await store.assertOwnership();
        if (signal.aborted) throw new Error("Effect export cancelled before publication");
        await write();
      });
    },
    async cleanupStaging() { for (const path of stages) await discard(path); },
    async rollbackOutput(path) {
      const source = stages[0] && ownedFiles.get(stages[0]);
      if (source) { ownedFiles.set(path, { ...source, portable: `exports/${outName}` }); await discard(path); }
    },
    async cleanup() {
      for (const path of derivedPaths) await discard(path);
      // The encoder names a copy's pass log itself, so it is found by name and removed only once the
      // world's own check says it is a file inside this export's staging.
      if (copy !== undefined) for (const suffix of SEND_COPY_PASS_FILES) {
        const path = await ownedPath(`.cache/exports/${id}-pass${suffix}`).catch(() => null);
        if (path !== null) { await remember(path).catch(() => {}); await discard(path); }
      }
    },
  });
}
