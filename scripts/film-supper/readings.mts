import assert from "node:assert/strict";
import { normalizeSpeechText, ulid } from "@arke-studio/contracts";
import { compilePerformanceGeneration, finalizeGeneratedPerformance } from "../../packages/coordinator/src/audio/performance-generation.js";
import { placeSelectedPerformance } from "../../packages/coordinator/src/audio/performance-placement.js";
import { reviewPerformance } from "../../packages/coordinator/src/audio/performance-review.js";
import { checkPerformanceWords } from "../../packages/coordinator/src/audio/performance-words.js";
import type { AudioTranscriber } from "../../packages/coordinator/src/audio/transcript-comparison.js";
import type { WorldStore } from "../../packages/coordinator/src/world/store.js";
import { sha256 } from "../../packages/coordinator/src/world/text-files.js";
import { SHIPPED_MANIFEST } from "../../packages/providers/src/manifest-data.js";
import { supperScene } from "../../packages/contracts/test/supper-scene.js";

// Both the voice and its timing come from the practice screenplay. Keep
// the real local output and measure its WAV, just as the editor does.
export async function placeReadings(store: WorldStore, recordings: Map<string, Buffer>, transcriber?: AudioTranscriber) {
  const { fps, lines, cues } = supperScene(72);
  const model = SHIPPED_MANIFEST.models.find(item => item.id === "kokoro-82m")!;
  const production = () => store.getBundle().productions[0]!;
  const base = { worldId: store.worldId, productionId: production().meta.id };
  for (const line of lines) {
    const scene = production().scenes[0]!;
    const [, start, end] = cues[line.cue]!;
    const quote = compilePerformanceGeneration(store, model, { ...base, kind: "prepare-performance-generation", requestId: ulid(),
      sceneId: scene.id, expectedSceneVersion: scene.version, shotId: "sh_" + (line.shot + 1), blockId: "blk_" + line.speaker,
      expectedVoiceId: line.voice, modelId: model.id, cadencePlan: { schemaVersion: 1, cues: [],
        ...(line.cue === 0 ? { delivery: "measured" } : {}), speed: 1, sourceTextHash: sha256(normalizeSpeechText(line.text)) } });
    assert.ok(quote.local && quote.estimatedMicroUsd === 0 && quote.mapping.providerText === line.text);
    assert.equal(quote.mapping.voiceSettings.speed ?? 1, line.cue === 0 ? .92 : 1);
    const read = await finalizeGeneratedPerformance(store, undefined, quote, "pf_" + ulid(), recordings.get(line.speaker)!,
      "wav", { estimatedMicroUsd: 0, actualMicroUsd: 0, actualSource: "local-zero" });
    assert.equal(read.provenance.outputTechnical.durationSec, (end - start) / fps);
    const review = production().performanceReview;
    const performanceId = read.id;
    await reviewPerformance(store, { ...base, kind: "review-performance", requestId: ulid(), decision: "accept", performanceId,
      expectedSelectionHash: review.selectionHash, expectedReviewHash: review.reviewHash });
    if (transcriber) await checkPerformanceWords(store, { ...base, kind: "check-performance-words", requestId: ulid(),
      performanceId, expectedHash: read.provenance.outputHash, expectedTextHash: read.target.authoredTextHash }, transcriber);
    const state = production().timeline;
    assert.ok(state?.status === "ready" && state.hash);
    const shot = state.timeline.tracks.find(track => track.kind === "picture")!.clips[line.shot]!;
    await placeSelectedPerformance(store, { ...base, kind: "place-selected-performance", requestId: ulid(), performanceId,
      expectedTimelineRevision: state.timeline.revision, expectedTimelineHash: state.hash,
      expectedSelectionHash: production().performanceReview.selectionHash, leadInSec: (start - shot.startFrame) / fps,
      timing: { postHandle: { kind: "tail", durationSec: 0 },
        overflow: { mode: end > shot.startFrame + shot.durationFrames ? "across-cuts" : "forbid" } } });
  }
}
