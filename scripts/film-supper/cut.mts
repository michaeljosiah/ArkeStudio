import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  animaticDecision, buildAnimaticPreview, buildRenderPlan, captureAnimaticRange, latestAnimatic, pictureAtSec,
  retainedMediaPath, storyTimelineFingerprint, ulid,
  type RenderPlan, type TimelineCommand,
} from "@arke-studio/contracts";
import { WorldStore } from "../../packages/coordinator/src/world/store.js";
import { sha256 } from "../../packages/coordinator/src/world/text-files.js";
import { approveAnimatic } from "../../packages/coordinator/src/productions/animatic-approval.js";
import { applyHumanTimelineCommand } from "../../packages/coordinator/src/productions/timeline.js";

/** Exercise Use and Undo on a disposable copy. Leave all four choices to the viewer in the tutorial. */
export async function rehearseCut(original: string, firstCut: number, exportFilm: (plan: RenderPlan, world: string, cut: number) => void) {
  const temp = await mkdtemp(join(tmpdir(), "arke-supper-"));
  const world = join(temp, "supper");
  try {
    await cp(original, world, { recursive: true, force: false, errorOnExist: true });
    let store = await WorldStore.open(world);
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
      const reopen = async () => {
        await store.close();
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
      if (production().performances.length) {
        const decision = animaticDecision(production(), range.range);
        assert.ok(decision.ok, decision.ok ? "" : decision.reason);
        assert.equal(decision.reads.length, 2);
        await approveAnimatic(store, { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId,
          productionId: production().meta.id, sceneId: "sc_supper", previousId: null, expectedDigest: sha256(decision.snapshot) });
      }
      const approved = latestAnimatic(production(), "sc_supper");
      assert.equal(!!approved, Object.keys(readings).length === 2);
      const switches = range.range.slots.map(slot => {
        const candidate = production().takes.find(take => take.coversShots.includes(slot.shotId));
        assert.ok(slot.still && candidate);
        return { kind: "switch-take" as const, shotId: slot.shotId, takeId: candidate.id };
      });
      assert.equal(switches.length, 4);
      await apply([switches[0]!]);
      await reopen();
      assert.match(pictureAtSec(preview(), 0)!.path!, /clip\.mp4$/);
      if (approved) {
        assert.deepEqual(latestAnimatic(production(), "sc_supper"), approved);
        const at = 1;
        const drawing = pictureAtSec(drawings, at)!.path!;
        const retained = retainedMediaPath(approved, drawing);
        assert.ok(retained);
        assert.deepEqual(await readFile(join(world, retained)), await readFile(join(world, drawing)));
        assert.match(pictureAtSec(preview(), at)!.path!, /clip\.mp4$/);
        assert.deepEqual(production().performanceReview.selections, readings);
      }
      assert.deepEqual(preview().audio, drawings.audio);
      await applyHumanTimelineCommand(store, production().meta.id, { kind: "undo", baseRevision: timeline().revision });
      await reopen();
      assert.deepEqual(production().selections, saved);
      assert.deepEqual(production().performanceReview.selections, readings);
      assert.deepEqual(latestAnimatic(production(), "sc_supper"), approved);
      assert.deepEqual(preview().overlays, drawings.overlays);
      assert.deepEqual(preview().audio, drawings.audio);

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
        exportFilm(result.plan, world, cut);
      }
    } finally {
      await store.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
