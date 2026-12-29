import { readFile } from "node:fs/promises";
import { AnimaticApprovalSchema, animaticDecision, approvedTakeRange, captureAnimaticRange, latestAnimatic,
  soundFrames, type AnimaticApproval, type AnimaticRange, type ClientMessage } from "@arke-studio/contracts";
import { currentPerformanceTarget } from "../audio/performances.js";
import type { WorldStore } from "../world/store.js";
import type { CommitFileInput } from "../world/commit.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { sha256 } from "../world/text-files.js";

type Request = Extract<ClientMessage, { kind: "approve-animatic" }>;

// A file can disappear after playback. Point back into the saved edit without
// exposing a filesystem path. Audio is scene-local, picture layers use Cut time.
function mediaLocation(range: AnimaticRange, path: string) {
  const { plan, startFrame, endFrame } = range;
  const at = (label: string, first: number, end: number) =>
    label + (end === first + 1 ? ` · Cut frame ${first}` : ` · Cut frames ${first}–${end - 1}`);
  const cue = plan.audio.find(item => item.path === path);
  if (cue) {
    const stem = range.sources.find(source => source.path === path)?.separated;
    const label = stem === "room" ? "Room" : stem === "effects" ? "Effects" : cue.role === "dialogue" ? "Dialogue" : "Sound";
    const { start, end } = soundFrames(cue, plan.frameRate);
    return at(label, startFrame + start, startFrame + end);
  }
  const layer = plan.effectRender?.pictureLayers.find(item => item.path === path);
  const slot = range.slots.find(item => layer ? item.clipId === layer.clipId : item.path === path);
  const picture = layer ?? slot;
  if (picture) return at(slot ? "Shot " + slot.number : "Picture",
    Math.max(startFrame, picture.startFrame), Math.min(endFrame, picture.endFrame));
  const overlay = plan.overlays.find(item => item.path === path);
  if (!overlay) return at("Picture", startFrame, endFrame);
  const { start, end } = soundFrames(overlay, plan.frameRate);
  return at("Picture", startFrame + start, startFrame + end);
}

async function existing(store: WorldStore, path: string) {
  const file = await containedWorldFilePath(store.dir, path, true);
  return readFile(file).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

/** The screen sends only the decision and its preconditions. Rebuild everything from
 * the owned world. Keep the media and decision in the same recoverable commit. */
export async function approveAnimatic(store: WorldStore, request: Request) {
  if (request.worldId !== store.worldId) throw new Error("Reopen the scene’s world.");
  return store.gateOp(async () => {
    const bundle = store.getBundle();
    const production = bundle.productions.find(item => item.meta.id === request.productionId);
    if (!production) throw new Error("Reopen the production.");
    const root = `productions/${production.meta.id}`;
    const history = `${root}/animatic-approvals.jsonl`;
    const raw = (await existing(store, history))?.toString("utf8") ?? null;
    if (raw !== null && (!raw.endsWith("\n") || !production.animaticApprovals)) throw new Error("Repair the animatic history first.");
    const records = (raw ?? "").split("\n").filter(Boolean).map(line => AnimaticApprovalSchema.parse(JSON.parse(line)));
    if (JSON.stringify(records) !== JSON.stringify(production.animaticApprovals ?? [])) throw new Error("Reload the changed animatic history.");
    const prior = records.find(record => record.requestId === request.requestId);
    if (prior) {
      if (prior.sceneId !== request.sceneId || prior.digest !== request.expectedDigest) throw new Error("This decision ID was already used.");
      return;
    }
    const last = latestAnimatic(production, request.sceneId);
    if ((last?.requestId ?? null) !== request.previousId) throw new Error("Another approval was saved. Compare it first.");
    const capture = captureAnimaticRange(production, bundle.artifacts, request.sceneId);
    if (!capture.ok) throw new Error(capture.reason);
    const { range } = capture;
    const decision = animaticDecision(production, range);
    if (!decision.ok) throw new Error(decision.reason);
    if (sha256(decision.snapshot) !== request.expectedDigest) throw new Error("The saved edit changed. Watch it again before approving.");
    if (last && approvedTakeRange(production, bundle.artifacts, range, last, decision)) return;
    const stems = range.sources.filter(source => source.separated);
    const heard = new Map(request.speechFree?.map(item => [item.artifactId, item.hash]));
    if (heard.size !== stems.length || heard.size !== (request.speechFree?.length ?? 0) ||
      stems.some(source => !heard.has(source.id))) {
      throw new Error("Listen to each separated effect and room recording and check for speech before approving.");
    }
    for (const id of decision.reads) {
      const read = production.performances.find(item => item.id === id);
      if (!read || !currentPerformanceTarget(store, read.target)) throw new Error("Replace the reading made for an earlier line.");
    }
    const media: AnimaticApproval["media"] = [];
    const files: CommitFileInput[] = [];
    const paths = new Set([...range.plan.audio, ...range.plan.overlays].map(item => item.path));
    for (const slot of range.slots) paths.add(slot.path);
    for (const layer of range.plan.effectRender?.pictureLayers ?? []) if (layer.path) paths.add(layer.path);
    for (const path of paths) {
      const candidates = range.sources.filter(item => item.path === path);
      const selected = candidates.filter(item => range.slots.some(slot => slot.sourceId === item.id) ||
        Object.values(range.cues).some(cue => cue.sourceId === item.id));
      const expected = selected.length ? selected : candidates;
      if (!expected.length || expected.some(item => !item.hash || !/^sha256:[a-f0-9]{8,64}$/.test(item.hash))) {
        throw new Error(mediaLocation(range, path) + " · Measure the source media before approving.");
      }
      const bytes = await containedWorldFilePath(store.dir, path).then(file => readFile(file)).catch(() => null);
      if (!bytes) throw new Error(mediaLocation(range, path) + " · Cannot read the source. Restore it or choose a replacement and review the scene again.");
      const hash = sha256(bytes);
      if (!bytes.length || expected.some(item => !hash.startsWith(item.hash!))) {
        throw new Error(mediaLocation(range, path) + " · Media changed on disk. Restore the original or choose the replacement and review it again.");
      }
      if (stems.some(source => source.path === path && heard.get(source.id) !== hash)) {
        throw new Error(mediaLocation(range, path) + " · The separated sound changed. Listen again before approving.");
      }
      const file = hash.slice(7) + "." + path.split(".").at(-1)!.toLowerCase();
      if (!/^[a-f0-9]{64}\.[a-z0-9]+$/.test(file)) throw new Error("Unsupported media filename.");
      media.push({ path, hash, file });
      const copy = `${root}/animatics/${file}`;
      if (files.some(item => item.path === copy)) continue;
      const kept = await existing(store, copy);
      if (kept && sha256(kept) !== hash) throw new Error("An earlier animatic’s retained media needs repair.");
      if (!kept) files.push({ path: copy, action: "create", encoding: "base64", content: bytes.toString("base64"), baseHash: null });
    }
    const record = AnimaticApprovalSchema.parse({ format: 1, requestId: request.requestId, productionId: production.meta.id,
      sceneId: request.sceneId, approvedAt: new Date().toISOString(), sceneVersion: range.sceneVersion,
      revision: range.plan.revision, digest: request.expectedDigest, snapshot: decision.snapshot, media });
    files.push({ path: history, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
      content: (raw ?? "") + JSON.stringify(record) + "\n" });
    await store.commitUnserialised({ kind: "approve-animatic", source: "user", requestId: request.requestId, files });
  }, () => null);
}
