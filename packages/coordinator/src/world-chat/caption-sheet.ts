import { z } from "zod";
import { AGENT_MEDIA_LIMITS, MAX_TRACK_CLIPS, TimelineTrackIdSchema, buildRenderPlan, defaultExportPreset, episodeTimelineRange,
  productionExportFingerprint, type ReadinessExport, type SubtitleChoice } from "@arke-studio/contracts";
import { parseStreamRate, type AgentMediaTools } from "../media/agent-media-tools.js";
import { composeCaptionPage, tileLabel } from "../media/contact-sheet.js";
import { completedFilmCutScope, readCompletedExports, uniqueCompletedVideoExport } from "../productions/export-receipts.js";
import { decodePngAsync, encodePngAsync } from "../references/png-runner.js";
import { hashContainedProductionMedia, withContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { RetrievalError } from "./retrieval.js";

export const CAPTIONS_PER_PAGE = 2;
export const CaptionSheetArgsSchema = z.object({
  exportId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  trackId: TimelineTrackIdSchema.optional(),
  page: z.number().int().min(1).max(Math.ceil(MAX_TRACK_CLIPS / CAPTIONS_PER_PAGE)).default(1),
  sourceHash: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
}).strict();

function matchingCut(store: WorldStore, record: ReadinessExport) {
  const bundle = store.getBundle(), production = bundle.productions.find(row => row.meta.id === record.productionId);
  const delivery = completedFilmCutScope(record);
  if (!delivery && record.episodeId) throw new RetrievalError("unavailable", "This older episode export did not record its delivered frame range. Export the episode again to inspect its captions.");
  if (!production || production.timeline?.status !== "ready" || !delivery || productionExportFingerprint(bundle, production) !== delivery.fingerprint ||
    (record.filmDelivery && record.filmDelivery.timelineRevision !== production.timeline.timeline.revision)) {
    throw new RetrievalError("unavailable", "This export has no matching saved cut and subtitle cues. Export the current cut to inspect its captions.");
  }
  const { scope } = delivery;
  const now = record.episodeId ? episodeTimelineRange(production, production.timeline.timeline, record.episodeId) : null;
  const episodeRangeChanged = now !== null && scope.kind === "range" && (!now.ok || now.startFrame !== scope.startFrame || now.endFrame !== scope.endFrame);
  return { bundle, production, timeline: production.timeline, scope, episodeRangeChanged };
}

function captionPlan(store: WorldStore, record: ReadinessExport, requestedTrack?: z.infer<typeof TimelineTrackIdSchema>) {
  const { bundle, production, timeline: saved, scope, episodeRangeChanged } = matchingCut(store, record);
  const timeline = saved.timeline, choice = record.filmDelivery?.options.subtitles;
  const delivered = choice?.mode === "none" ? null : choice;
  const tracks = timeline.tracks.filter(track => track.kind === "subtitle" && !track.muted && track.cues?.length);
  const trackId = requestedTrack ?? delivered?.trackId ?? (tracks.length === 1 ? tracks[0]!.id : undefined);
  if (!trackId) throw new RetrievalError("bad-argument", tracks.length
    ? "This export has no recorded subtitle track choice. Name an authored trackId from get_timeline."
    : "This saved cut has no unmuted subtitle track with cues.");
  const track = tracks.find(candidate => candidate.id === trackId);
  if (!track) throw new RetrievalError("bad-argument", "That subtitle track is absent, muted or has no cues in the cut.");
  const delivery = delivered?.trackId === track.id ? delivered.mode : record.filmDelivery ? "authored-only" : "unrecorded";
  const subtitles: SubtitleChoice = { trackId: track.id, mode: delivered?.trackId === track.id ? delivered.mode : "sidecar" };
  const built = buildRenderPlan({ production, timeline: production.timeline, artifacts: bundle.artifacts, scope,
    preset: record.filmDelivery?.options.preset ?? defaultExportPreset(production.meta), subtitles });
  if (!built.ok || !built.plan.subtitles) throw new RetrievalError("unavailable", "The saved cut cannot reconstruct this export's caption times.");
  return { cues: built.plan.subtitles.cues, rate: built.plan.frameRate, duration: built.plan.totalSec, delivery, scope, episodeRangeChanged,
    track: { id: track.id, name: track.name.slice(0, 160), language: built.plan.subtitles.language } };
}

/** Rebuild the export's own scope so a cue crossing a range/episode boundary is sampled on the delivered film clock. */
export async function captionSheetInWorld(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal,
  args: z.infer<typeof CaptionSheetArgsSchema>, productionId?: string) {
  const records = await readCompletedExports(store), record = records.find(row => row.id === args.exportId);
  if (!record?.output || record.deliveryKind !== "video" || productionId && record.productionId !== productionId) {
    throw new RetrievalError("not-found", "That completed film is unavailable in this production.");
  }
  const ambiguous = "The export file no longer has a unique completed receipt. Its caption delivery cannot be attributed to this export.";
  if (!uniqueCompletedVideoExport(records, record.id)) throw new RetrievalError("unavailable", ambiguous);
  const plan = captionPlan(store, record, args.trackId), pages = Math.ceil(plan.cues.length / CAPTIONS_PER_PAGE);
  if (!pages) throw new RetrievalError("bad-argument", "This subtitle track has no cues inside the exported film.");
  if (args.page > pages) throw new RetrievalError("bad-argument", `This subtitle track has ${pages} ${pages === 1 ? "page" : "pages"} of caption frames.`);
  const first = (args.page - 1) * CAPTIONS_PER_PAGE, selected = plan.cues.slice(first, first + CAPTIONS_PER_PAGE);
  const output = record.output;
  return withContainedProductionMedia(store.dir, output, "sha256:", signal, async snapshot => {
    if (args.sourceHash && snapshot.sourceHash !== args.sourceHash) throw new RetrievalError("unavailable", "The film's bytes changed since the previous page. Start again at page 1.");
    const inventory = await tools.probe(snapshot.path, signal), pictures = inventory.streams.filter(stream => stream.kind === "video");
    const picture = pictures.length === 1 ? pictures[0] : undefined, length = picture?.durationSec ?? inventory.durationSec;
    if (!picture || length === null || Math.abs(length - plan.duration) > 1 / plan.rate + .001 ||
      Math.abs((parseStreamRate(picture.frameRate) ?? 0) - plan.rate) > .001) {
      throw new RetrievalError("unavailable", "The export's measured picture clock does not match the saved cut.");
    }
    const tiles = [];
    for (const [index, cue] of selected.entries()) {
      signal.throwIfAborted();
      const midpointSec = (cue.startSec + cue.endSec) / 2;
      const frame = Math.max(Math.round(cue.startSec * plan.rate), Math.floor(midpointSec * plan.rate + 1e-7));
      const frameSec = frame / plan.rate;
      // Seek just before the target PTS. FFmpeg's rounded decimal seek must not skip an exact one-frame cue.
      const sample = await tools.frame(snapshot.path, picture.index, Math.max(0, (frame - .25) / plan.rate), cue.endSec, signal);
      if (Math.abs(sample.sourceTimeSec - frameSec) >= .25 / plan.rate || frameSec >= cue.endSec) {
        throw new RetrievalError("unavailable", `No matching midpoint frame was decoded for caption cue ${cue.id}.`);
      }
      const number = first + index + 1;
      tiles.push({ frame: await decodePngAsync(sample.bytes, AGENT_MEDIA_LIMITS.edge ** 2, signal), label: tileLabel(number, frameSec, 2),
        cue: { number, ...cue, midpointSec, frameSec, decodedSec: sample.sourceTimeSec } });
    }
    const bytes = await encodePngAsync(composeCaptionPage(tiles), {}, signal);
    const verify = async () => {
      const current = uniqueCompletedVideoExport(await readCompletedExports(store), record.id);
      if (!current) throw new RetrievalError("unavailable", ambiguous);
      if (JSON.stringify(current) !== JSON.stringify(record)) throw new RetrievalError("unavailable", "The export receipt or its caption delivery changed while the frames were being read.");
      await hashContainedProductionMedia(store.dir, output, snapshot.sourceHash, signal);
      if (matchingCut(store, record).episodeRangeChanged !== plan.episodeRangeChanged) throw new RetrievalError("unavailable", "The episode moved during this read. Ask for its exported captions again.");
    };
    const next = args.page < pages ? { exportId: record.id, trackId: plan.track.id, page: args.page + 1, sourceHash: snapshot.sourceHash } : null;
    return { id: `caption:${record.id}:${plan.track.id}:${args.page}`, label: `Caption frames, cues ${first + 1}–${first + tiles.length} of ${plan.track.name}`,
      sourceHash: snapshot.sourceHash, bytes, verify, result: { exportId: record.id, productionId: record.productionId, track: plan.track, delivery: plan.delivery, scope: plan.scope,
        ...(record.episodeId ? { episodeId: record.episodeId, episodeRangeChanged: plan.episodeRangeChanged } : {}),
        page: args.page, pages, totalCues: plan.cues.length, cues: tiles.map(tile => tile.cue), next,
        limitations: ["The table contains authored words. Each still is the exported picture at that cue's midpoint frame. Sidecar text is not drawn onto the picture. Readability and wording are for the viewer to judge."] } };
  });
}
