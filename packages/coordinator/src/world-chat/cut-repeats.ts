import { basePictureTrack, clipSourceInSec, clipSpeed, pictureSourceSec, resolvePictureTimeline,
  type AgentMediaSource, type WorldBundle } from "@arke-studio/contracts";
import { conversationActionDigest } from "../arke-actions/digest.js";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { hashContainedProductionMedia, withContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { inParallel } from "./media-measure.js";
import type { InspectionSource } from "./media-inspection.js";
import type { ProductionReadRow } from "./production-reads.js";

/** Each diagonal or off-diagonal block compares at most 32² pairs and decodes at most 64 middle frames. */
export const REPEAT_BLOCK = 32;
export const REPEAT_DISTANCE = 6;
const size = { width: 36, height: 32 };
const numberSec = (sec: number) => Math.round(sec * 1e6) / 1e6;

/** Difference hash: average each 4×4 patch, then compare 9 neighbouring columns on 8 rows. */
export function repeatHash(rgba: Uint8Array): bigint {
  if (rgba.length !== size.width * size.height * 4) throw new Error("The middle frame has the wrong dimensions.");
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    let previous = 0;
    for (let x = 0; x < 9; x++) {
      let luma = 0;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
        const i = ((4 * y + dy) * size.width + 4 * x + dx) * 4;
        luma += 299 * rgba[i]! + 587 * rgba[i + 1]! + 114 * rgba[i + 2]!;
      }
      if (x) bits = (bits << 1n) | BigInt(luma > previous);
      previous = luma;
    }
  }
  return bits;
}

export function hashDistance(a: bigint, b: bigint): number {
  let bits = a ^ b, count = 0;
  while (bits) { bits &= bits - 1n; count++; }
  return count;
}

function cutClips(bundle: WorldBundle, productionId: string, revision: number) {
  const production = bundle.productions.find(row => row.meta.id === productionId);
  if (production?.timeline?.status !== "ready" || production.timeline.timeline.revision !== revision)
    throw new Error("The saved timeline or its revision changed. Read get_timeline again.");
  const timeline = production.timeline.timeline, rate = timeline.frameRate;
  const base = basePictureTrack(timeline);
  const resolved = new Map(resolvePictureTimeline(production, production.timeline, bundle.artifacts).entries
    .filter(entry => !entry.hole).map(entry => [entry.clipId, entry]));
  const takes = new Map(production.takes.map(take => [take.id, take]));
  const artifacts = new Map(bundle.artifacts.map(item => [item.id, item]));
  const tracks = timeline.tracks.filter(track => track.kind === "picture")
    .sort((a, b) => Number(b.id === base?.id) - Number(a.id === base?.id) || a.order - b.order || a.id.localeCompare(b.id));
  const clips = tracks.flatMap((track, layer) => [...track.clips].sort((a, b) => a.startFrame - b.startFrame || a.id.localeCompare(b.id))
    .map((clip, trackIndex) => {
      const src = clip.source;
      const picked = src.kind === "shot" ? resolved.get(clip.id) : undefined;
      const take = src.kind === "take" ? takes.get(src.takeId) : picked?.take;
      const physical = take?.segment ? takes.get(take.segment.passTakeId) : take;
      const artifact = src.kind === "artifact" ? artifacts.get(src.artifactId) : undefined;
      const physicalTakeId = physical?.id ?? (src.kind === "take" ? src.takeId : null);
      const source: AgentMediaSource | null = src.kind === "artifact" ? { kind: "artifact", id: src.artifactId }
        : physicalTakeId ? { kind: "production-take", productionId, takeId: physicalTakeId } : null;
      const still = artifact ? artifact.kind === "image" || artifact.kind === "board" : physical?.kind === "frame" || physical?.kind === "still";
      const hash = artifact?.hash ?? physical?.panel?.hash ?? physical?.mediaHash ?? null;
      const mediaKey = hash ?? (source ? JSON.stringify(source) : null);
      const start = clip.startFrame, end = start + clip.durationFrames, speed = clipSpeed(clip);
      const sourceIn = picked?.media?.inSec ?? ((take?.segment?.inSec ?? 0) + (src.kind === "take" ? src.offsetSec ?? 0 : 0) + clipSourceInSec(clip, rate));
      const physicalEnd = artifact?.mediaInfo?.durationSec ?? (physical ? production.takeMediaInfo[physical.id]?.mediaInfo.durationSec : undefined);
      const sourceOut = Math.min(sourceIn + clip.durationFrames * speed / rate, picked?.media?.outSec ?? Infinity, take?.segment?.outSec ?? Infinity, physicalEnd ?? Infinity);
      const middle = still ? 0 : pictureSourceSec({ startFrame: start, endFrame: end, sourceInSec: sourceIn, speed, ...(clip.reverse ? { reverse: true } : {}) },
        start + Math.floor(clip.durationFrames / 2), rate);
      const active = !track.muted && src.kind !== "text";
      return { number: 0, clipId: clip.id, trackId: track.id, trackIndex, layer, label: src.label.slice(0, 160), active, kind: src.kind, start, end,
        startSec: numberSec(start / rate), endSec: numberSec(end / rate), mediaKey, source, hash, sourceIn: numberSec(sourceIn), sourceOut: numberSec(Math.max(sourceIn, sourceOut)),
        still, reverse: !!clip.reverse, speed, middle: numberSec(middle), sampleable: active && !!source && (still || middle < sourceOut),
        authoredId: src.kind === "artifact" ? src.artifactId : src.kind === "shot" ? src.shotId : src.kind === "take" ? src.takeId : null,
        takeId: take?.id ?? null };
    })).sort((a, b) => a.start - b.start || a.layer - b.layer || a.trackIndex - b.trackIndex);
  clips.forEach((clip, i) => { clip.number = i + 1; });
  return { rate, clips };
}
type Clip = ReturnType<typeof cutClips>["clips"][number];

function blockPair(total: number, block: number) {
  const sides = Math.max(1, Math.ceil(total / REPEAT_BLOCK)), blocks = sides * (sides + 1) / 2;
  if (!Number.isSafeInteger(block) || block < 0 || block >= blocks) throw new Error(`Comparison block must be between 0 and ${blocks - 1}.`);
  let row = 0, column = block;
  while (column >= sides - row) { column -= sides - row; row++; }
  return { left: row, right: row + column, blocks };
}

const clipRef = (c: Clip) => ({ number: c.number, clipId: c.clipId, startSec: c.startSec, endSec: c.endSec });

/** An uninterrupted A, insert(s), A on one track. Gaps and unresolved placements break the sequence. */
function cutInReturns(clips: Clip[]) {
  const tracks = new Map<string, Clip[]>();
  for (const c of clips) { const list = tracks.get(c.trackId) ?? []; list[c.trackIndex] = c; tracks.set(c.trackId, list); }
  const returns = new Map<number, { previous: number; insert: ReturnType<typeof clipRef>; insertCount: number }>();
  for (const track of tracks.values()) {
    const lastBySource = new Map<string, Clip>();
    for (const c of track) {
      if (track[c.trackIndex - 1]?.end !== c.start || !c.active || !c.mediaKey) lastBySource.clear();
      if (!c.active || !c.mediaKey) continue;
      const previous = lastBySource.get(c.mediaKey), insertCount = previous ? c.trackIndex - previous.trackIndex - 1 : 0;
      if (previous && insertCount > 0) returns.set(c.number, { previous: previous.number,
        insert: clipRef(track[previous.trackIndex + 1]!), insertCount });
      lastBySource.set(c.mediaKey, c);
    }
  }
  return returns;
}

/** Each pair belongs to exactly one block, including across tracks and across block boundaries. */
function compare(a: Clip, b: Clip, hashes: Map<number, bigint>, returns: ReturnType<typeof cutInReturns>): Array<Record<string, unknown>> {
  if (!a.active || !b.active) return [];
  const found: Array<Record<string, unknown>> = [];
  if (a.mediaKey && a.mediaKey === b.mediaKey) {
    found.push({ kind: "same-source" });
    const from = Math.max(a.sourceIn, b.sourceIn), to = Math.min(a.sourceOut, b.sourceOut);
    if (a.still && b.still) found.push({ kind: "overlapping-source-frames", still: true });
    else if (to > from) found.push({ kind: "overlapping-source-frames", fromSec: from, toSec: to });
    else if (!a.still && !b.still && a.trackId === b.trackId && a.end <= b.start && a.reverse === b.reverse &&
      a.sourceOut > a.sourceIn && b.sourceOut > b.sourceIn && (a.reverse ? b.sourceOut <= a.sourceIn : a.sourceOut <= b.sourceIn))
      found.push({ kind: "split-take", sourceGapSec: numberSec(a.reverse ? a.sourceIn - b.sourceOut : b.sourceIn - a.sourceOut) });
    const returned = returns.get(b.number);
    if (returned?.previous === a.number) found.push({ kind: "cut-in-return", insert: returned.insert, insertCount: returned.insertCount });
  } else if (a.layer < b.layer && a.start < b.start && b.end < a.end && a.mediaKey && b.mediaKey) {
    found.push({ kind: "cut-in-return", overlaidInsert: true, insert: clipRef(b), resumesSec: b.endSec });
  }
  const ah = hashes.get(a.number), bh = hashes.get(b.number);
  if (a.mediaKey !== b.mediaKey && ah !== undefined && bh !== undefined) {
    const distance = hashDistance(ah, bh);
    if (distance <= REPEAT_DISTANCE) found.push({ kind: "similar-composition", distance, bits: 64 });
  }
  return found;
}

export async function repeatRows(store: WorldStore, tools: AgentMediaTools | undefined, productionId: string, revision: number,
  block: number, expectedFingerprint: string | undefined, signal: AbortSignal, cache: Map<string, Promise<ProductionReadRow[]>>, onDecode: () => void,
  resolve: (source: AgentMediaSource) => Promise<InspectionSource>): Promise<ProductionReadRow[]> {
  const snapshot = () => cutClips(store.getBundle(), productionId, revision);
  const { rate, clips } = snapshot();
  const { left, right, blocks } = blockPair(clips.length, block);
  const blockClips = (index: number) => clips.slice(index * REPEAT_BLOCK, (index + 1) * REPEAT_BLOCK);
  const first = blockClips(left), second = left === right ? first : blockClips(right);
  const selected = left === right ? first : [...first, ...second];
  // The accepted take behind a shot can change without advancing the timeline revision.
  const fingerprint = conversationActionDigest(clips), cacheKey = `${productionId}:${revision}:${block}:${fingerprint}`;
  if ((block > 0 || expectedFingerprint !== undefined) && expectedFingerprint !== fingerprint)
    throw new Error("Read comparison block 0 again and use its current pictureFingerprint for the next blocks.");
  const prior = cache.get(cacheKey);
  if (prior) return prior;
  const measure = async () => {
    onDecode();
    const hashes = new Map<number, bigint>();
    const sources = new Map<string, Clip[]>();
    for (const c of selected) if (c.sampleable && c.hash && c.source) {
      const key = JSON.stringify(c.source);
      const group = sources.get(key) ?? []; group.push(c); sources.set(key, group);
    }
    if (tools?.tile) await inParallel([...sources.values()], signal, async (group, each) => {
      const c = group[0]!;
      try {
        const media = await resolve(c.source!);
        if (media.expectedHash !== c.hash) return;
        const measured = await withContainedProductionMedia(store.dir, media.path, media.expectedHash, each, async ({ path }) => {
          const pictures = (await tools.probe(path, each)).streams.filter(item => item.kind === "video");
          const stream = pictures.length === 1 ? pictures[0] : undefined;
          if (!stream?.width || !stream.height || Math.max(stream.width, stream.height) > 3840 || stream.width * stream.height > 3840 * 2160) return [];
          const stamps = new Map<number, bigint>();
          for (const clip of group) {
            each.throwIfAborted();
            if (!stamps.has(clip.middle)) {
              try { stamps.set(clip.middle, repeatHash(await tools.tile!(path, stream, clip.middle, size, each))); }
              catch { each.throwIfAborted(); }
            }
          }
          return group.flatMap(clip => { const value = stamps.get(clip.middle); return value === undefined ? [] : [[clip.number, value] as const]; });
        });
        await hashContainedProductionMedia(store.dir, media.path, media.expectedHash, each);
        for (const [n, h] of measured) hashes.set(n, h);
      } catch { each.throwIfAborted(); } // A missing or changed source cannot substantiate a visual comparison.
    });
    signal.throwIfAborted();
    if (conversationActionDigest(snapshot().clips) !== fingerprint) throw new Error("The picture sources changed during the review. Start again at the current revision.");
    const returns = cutInReturns(clips);
    const rows: ProductionReadRow[] = [];
    for (const c of selected) rows.push({ key: `clip:${c.number}`, value: { kind: "picture-clip", ...clipRef(c), trackId: c.trackId, label: c.label,
      active: c.active, authoredSource: { kind: c.kind, id: c.authoredId }, takeId: c.takeId, physicalSource: c.source, sourceHash: c.hash,
      sourceRange: c.source && !c.still ? { fromSec: c.sourceIn, toSec: c.sourceOut } : null, still: c.still, speed: c.speed, reverse: c.reverse,
      middleSec: c.sampleable ? c.middle : null, visual: !c.active ? "excluded" : hashes.has(c.number) ? "measured" : "unavailable" } });
    let findings = 0;
    for (const a of first) for (const b of second) {
      if (a.number >= b.number) continue;
      const evidence = compare(a, b, hashes, returns);
      if (!evidence.length) continue;
      findings += evidence.length;
      rows.push({ key: `pair:${a.number}:${b.number}`, value: { kind: "repeat-pair", clips: [clipRef(a), clipRef(b)], evidence } });
    }
    const missing = selected.filter(c => c.active && !hashes.has(c.number)).length;
    rows.unshift({ key: "summary", value: { kind: "repeat-review", productionId, revision, frameRate: rate, pictureClips: clips.length,
      block, blocks, nextBlock: block + 1 < blocks ? block + 1 : null, pictureFingerprint: fingerprint, findings, missingMiddleFrames: missing,
      result: findings ? "candidates" : missing ? "visual-comparison-incomplete" : "no-repeats-in-block",
      method: "Original media middle frames before timeline crops, mirrors, overlays or grades. Distinct sources within 6 bits of a 64-bit difference hash are candidates. Source windows are timeline placements, limited by measured duration where known. Text and muted tracks are listed but excluded. No image bytes leave the device. Repeats may be intentional." } });
    return rows;
  };
  cache.clear();
  const result = measure();
  cache.set(cacheKey, result);
  try { return await result; } catch (error) { if (cache.get(cacheKey) === result) cache.delete(cacheKey); throw error; }
}
