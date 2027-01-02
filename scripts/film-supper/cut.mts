import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  animaticDecision, buildAnimaticPreview, buildRenderPlan, captureAnimaticRange, castCompositionMatches, latestAnimatic, pictureAtSec,
  retainedMediaPath, storyTimelineFingerprint, ulid, type AnimaticRange, type RenderPlan, type TimelineCommand,
} from "@arke-studio/contracts";
import { WorldStore } from "../../packages/coordinator/src/world/store.js";
import { sha256 } from "../../packages/coordinator/src/world/text-files.js";
import { approveAnimatic } from "../../packages/coordinator/src/productions/animatic-approval.js";
import { inspectTakeScore } from "../../packages/coordinator/src/productions/take-request.js";
import { applyHumanTimelineCommand } from "../../packages/coordinator/src/productions/timeline.js";
import { supperScene } from "../../packages/contracts/test/supper-scene.js";
import { checkPracticeReturn, practiceReturn } from "./return.mjs";

// This decision belongs to the generated practice scene. No live pricing or generation.
async function reviewDrawings(store: WorldStore, range: AnimaticRange, firstCut: number) {
  const production = store.getBundle().productions[0]!;
  const decision = animaticDecision(production, range);
  if (!production.performanceWordChecks?.length) {
    assert.ok(!decision.ok && decision.issues.length === 2 && decision.issues.every(item => item.words));
    return;
  }
  assert.ok(decision.ok, decision.ok ? "" : decision.reason);
  const { lines, cues } = supperScene(72);
  const base = { worldId: store.worldId, productionId: production.meta.id, sceneId: range.sceneId };
  const approvalId = ulid();
  await approveAnimatic(store, { ...base, kind: "approve-animatic", requestId: approvalId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const inspect = (current: WorldStore) => inspectTakeScore(current, { ...base, kind: "inspect-take-score", requestId: ulid(),
    approvalId, clipIds: range.slots.map(slot => slot.clipId), resolution: 720 });
  const score = await inspect(store);
  assert.ok(score.ok, score.ok ? "" : score.reason);
  const { request } = score;
  assert.deepEqual(request.pieces.map(piece => piece.takeStart), [0, firstCut, 120, 156]);
  assert.deepEqual(request.dialogueCues?.map(item => [item.text, item.startFrame, item.endFrame, item.wholeReading]),
    lines.map(line => [line.text, cues[line.cue]![1], cues[line.cue]![2], true]));
  assert.equal(request.inputAudios.length, 2);
  assert.match(request.prompt, /In shot 1, Mira is in frame/);
  assert.equal(request.prompt.includes("In shot 2, Mira speaks off screen"), firstCut < cues[0][2]);
  assert.match(request.prompt, /In shot 4, Niko is in frame/);
  assert.deepEqual(castCompositionMatches(request), []);
  for (const role of ["face", "body", "wardrobe"]) {
    const cast = request.inputImages.flatMap(item => item.bindings.filter(b => b.role === role));
    assert.deepEqual(cast.map(b => [b.shotId, b.subject]), [["sh_1", "Mira"], ["sh_1", "Niko"], ["sh_2", "Niko"], ["sh_4", "Niko"]]);
  }
  assert.equal(request.tailFrames, 12);
  assert.equal(request.estimate.balance, null);
  const prop = request.inputImages.find(image => image.bindings.some(binding => binding.role === "prop"));
  assert.deepEqual(prop?.bindings.filter(b => b.role === "prop").map(b => b.shotId), ["sh_1", "sh_3"]);
  const approval = latestAnimatic(store.getBundle().productions[0]!, range.sceneId)!;
  assert.equal(approval.media.length, 7);
  return async (current: WorldStore) => {
    assert.deepEqual(latestAnimatic(current.getBundle().productions[0]!, range.sceneId), approval);
    for (const item of approval.media) {
      const path = retainedMediaPath(approval, item.path);
      assert.ok(path);
      assert.equal(sha256(await readFile(join(current.dir, path))), item.hash);
    }
    const next = await inspect(current);
    assert.ok(next.ok, next.ok ? "" : next.reason);
    assert.equal(next.digest, score.digest);
  };
}

/** Copy before approval normally, or after the simulated return to keep it available for review. */
export async function rehearseCut(original: string, firstCut: number, media: { ffmpeg: string; ffprobe: string },
  exportFilm: (plan: RenderPlan, world: string, cut: number) => void, reviewReturn = false) {
  const temp = await mkdtemp(join(tmpdir(), "arke-supper-"));
  const world = join(temp, "supper");
  try {
    const copy = () => cp(original, world, { recursive: true, force: false, errorOnExist: true });
    if (!reviewReturn) await copy();
    let store = await WorldStore.open(reviewReturn ? original : world);
    try {
      const production = () => store.getBundle().productions[0]!;
      const timeline = () => {
        const saved = production().timeline;
        assert.ok(saved?.status === "ready");
        return saved.timeline;
      };
      const input = () => ({ production: production(), artifacts: store.getBundle().artifacts, timeline: production().timeline,
        scope: { kind: "production" as const }, preset: "review-cut" as const });
      const preview = () => {
        const result = buildAnimaticPreview(input());
        assert.ok(result.ok, result.ok ? "" : result.reason);
        return result.plan;
      };
      const reopen = async (copyAfterReturn = false) => {
        await store.close();
        if (copyAfterReturn) await copy();
        store = await WorldStore.open(world);
        assert.deepEqual(store.getBundle().problems, []);
      };
      const apply = (commands: TimelineCommand[]) => applyHumanTimelineCommand(store, production().meta.id, {
        kind: "commands", commands, baseRevision: timeline().revision, sourceFingerprint: storyTimelineFingerprint(production()),
      });
      const saved = structuredClone(production().selections);
      const drawings = preview();
      const range = captureAnimaticRange(production(), input().artifacts, "sc_supper");
      assert.ok(range.ok, range.ok ? "" : range.reason);
      const readings = structuredClone(production().performanceReview.selections);
      if (reviewReturn) {
        assert.equal(store.getBundle().meta.name, "Supper · Offline return");
        assert.ok(production().performanceWordChecks?.length, "Check both readings before preparing a return.");
      }
      const checkApproval = await reviewDrawings(store, range.range, firstCut);
      const approved = latestAnimatic(production(), "sc_supper");
      assert.equal(!!approved, !!checkApproval);
      const switches = range.range.slots.map(slot => {
        const candidate = production().takes.find(take => take.coversShots.includes(slot.shotId));
        assert.ok(slot.still && candidate);
        return { kind: "switch-take" as const, shotId: slot.shotId, takeId: candidate.id };
      });
      assert.equal(switches.length, 4);
      if (checkApproval) {
        const id = await practiceReturn(store, range.range.slots[0]!.clipId, media, firstCut);
        await reopen(reviewReturn);
        checkPracticeReturn(store, id, firstCut);
        assert.deepEqual(production().selections, saved);
        assert.deepEqual(production().performanceReview.selections, readings);
        switches[0]!.takeId = id;
      }
      await apply([switches[0]!]);
      await reopen();
      assert.ok(pictureAtSec(preview(), 0)!.path!.includes("/takes/" + switches[0]!.takeId + "/"));
      if (approved) {
        assert.deepEqual(latestAnimatic(production(), "sc_supper"), approved);
        const at = 1;
        const drawing = pictureAtSec(drawings, at)!.path!;
        const retained = retainedMediaPath(approved, drawing);
        assert.ok(retained);
        assert.deepEqual(await readFile(join(world, retained)), await readFile(join(world, drawing)));
        assert.ok(pictureAtSec(preview(), at)!.path!.includes("/takes/" + switches[0]!.takeId + "/"));
        assert.deepEqual(production().performanceReview.selections, readings);
      }
      assert.deepEqual(preview().audio, drawings.audio);
      await checkApproval?.(store);
      await applyHumanTimelineCommand(store, production().meta.id, { kind: "undo", baseRevision: timeline().revision });
      await reopen();
      assert.deepEqual(production().selections, saved);
      assert.deepEqual(production().performanceReview.selections, readings);
      assert.deepEqual(latestAnimatic(production(), "sc_supper"), approved);
      assert.deepEqual(preview().overlays, drawings.overlays);
      assert.deepEqual(preview().audio, drawings.audio);
      await checkApproval?.(store);

      await apply(switches);
      for (const cut of [firstCut, firstCut - 6]) {
        if (cut !== firstCut) {
          const clips = timeline().tracks.find(track => track.kind === "picture")!.clips;
          await apply([{ kind: "trim", clipId: clips[0]!.id, edge: "end", deltaFrames: -6 },
            { kind: "trim", clipId: clips[1]!.id, edge: "start", deltaFrames: -6 }]);
        }
        await reopen();
        const result = buildRenderPlan(input());
        assert.ok(result.ok, result.ok ? "" : result.reason);
        assert.equal(result.plan.unmeasuredAudio?.length ?? 0, 0);
        assert.deepEqual(result.plan.audio, drawings.audio);
        assert.equal(result.plan.totalSec * result.plan.frameRate, 228);
        assert.ok(pictureAtSec(result.plan, 0)!.path!.includes("/takes/" + switches[0]!.takeId + "/"));
        exportFilm(result.plan, world, cut);
      }
    } finally {
      await store.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
