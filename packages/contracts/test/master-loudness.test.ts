import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_MIX,
  ProductionTimelineSchema,
  applyTimelineCommands,
  buildFfmpegArgs,
  buildMasterLoudnessArgs,
  masterLoudnessGainDb,
  masterLoudnessLabel,
  measuredLufsFromLog,
  redoTimelineHistory,
  sendCopyMeasuredLufs,
  undoTimelineHistory,
  type ExportPlan,
  type ProductionTimeline,
} from "../src/index.js";

/**
 * A master's loudness target (SPEC-038 R-107 – R-110): one figure on the mix, set and taken away by
 * set-mix and held through Undo; and the export's graph, which meters a loudness pass, brings the
 * master to its target by one gain ahead of the limiter, and meters what it delivers.
 */

const empty = (): ProductionTimeline => ProductionTimelineSchema.parse({ schemaVersion: 1, revision: 0, frameRate: 24, tracks: [], history: { undo: [], redo: [] } });
const plan = (mix: ExportPlan["mix"] = { ...DEFAULT_MIX, speechFirst: false }): ExportPlan => ({ preset: "review-cut", frameRate: 24, totalSec: 6,
  items: [{ type: "black", durationSec: 6 }], overlays: [], audio: [{ path: "artifacts/sound.wav", startSec: 0, endSec: 6, gainDb: 0 }], mix, speech: [] });
const graphOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1]!;
const ending = (args: string[]) => graphOf(args).split(";").find(chain => chain.endsWith("[aout]"))!;

describe("a master's loudness target", () => {
  it("is one figure on the mix in tenths, set and taken away by set-mix, and held through Undo", () => {
    const set = applyTimelineCommands(empty(), [{ kind: "set-mix", mix: { targetLufs: -16 } }]);
    assert.equal(set.mix.targetLufs, -16);
    // Another figure of the mix leaves the target where it is.
    const ducked = applyTimelineCommands(set, [{ kind: "set-mix", mix: { duckingDb: -12 } }]);
    assert.deepEqual([ducked.mix.targetLufs, ducked.mix.duckingDb], [-16, -12]);
    const cleared = applyTimelineCommands(ducked, [{ kind: "set-mix", mix: { targetLufs: null } }]);
    assert.equal("targetLufs" in cleared.mix, false, "absent, not null: the record holds no target");
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(cleared)));
    assert.equal(undoTimelineHistory(saved).mix.targetLufs, -16);
    assert.equal("targetLufs" in redoTimelineHistory(undoTimelineHistory(saved)).mix, false);
    for (const targetLufs of [-31, -9, -16.25]) assert.throws(() => applyTimelineCommands(empty(), [{ kind: "set-mix", mix: { targetLufs } }]));
    assert.equal(applyTimelineCommands(empty(), [{ kind: "set-mix", mix: { targetLufs: -23.5 } }]).mix.targetLufs, -23.5);
  });

  it("is measured by a pass of the mix alone, through the export's own limiter", () => {
    const args = buildMasterLoudnessArgs(plan(), "/w", "/w/.cache/exports/ex-master-loudness.txt")!;
    assert.deepEqual(args.slice(-4), ["[aout]", "-f", "null", "-"]);
    assert.ok(!args.includes("-c:v") && !args.some(arg => arg.startsWith("color=")), "no picture is made");
    assert.match(ending(args), /alimiter=limit=0\.891251:level=false:latency=true,ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi\.r128\.I:file=.*ex-master-loudness\.txt\[aout\]$/);
    assert.doesNotMatch(ending(args), /volume=/, "the pass measures the mix as it is");
    assert.equal(buildMasterLoudnessArgs({ ...plan(), audio: [] }, "/w", "/w/m.txt"), null, "a film with no sound has nothing to measure");
  });

  it("is reached by one gain after the mix's limiter, up or down, and the encode meters what it delivers", () => {
    // The gain goes on the signal its pass measured. Ahead of the limiter, lowering a mix in it took the limiting away (codex on PR 3695).
    const lowered = ending(buildFfmpegArgs(plan(), "/w", "/out.mp4", "/f.ttf", undefined, undefined, { gainDb: -6.5, meterFile: "/w/d.txt" }));
    assert.match(lowered, /alimiter=limit=0\.891251:level=false:latency=true,volume=-6\.5dB,ebur128=.*d\.txt\[aout\]$/, "lowered, it needs no limiter past the mix's");
    const raised = ending(buildFfmpegArgs(plan(), "/w", "/out.mp4", "/f.ttf", undefined, undefined, { gainDb: 8.2 }));
    assert.match(raised, /alimiter=limit=0\.891251:level=false:latency=true,volume=8\.2dB,alimiter=limit=0\.794328:level=false:latency=true\[aout\]$/, "raised, a second limiter holds its peaks a decibel lower, as a raised copy's does");
    assert.doesNotMatch(ending(buildFfmpegArgs(plan(), "/w", "/out.mp4", "/f.ttf")), /volume=|ebur128/, "a master with no target is the graph it always was");
    // A copy's second pass carries the master's gain and its own raise as one, and is not metered.
    const copy = ending(buildFfmpegArgs(plan(), "/w", "/out.mp4", "/f.ttf", undefined, { pass: 2, videoKbps: 900, passLog: "/w/p", gainDb: 4 }, { gainDb: -13.8, meterFile: "/w/d.txt" }));
    assert.match(copy, /alimiter=limit=0\.891251:level=false:latency=true,volume=-9\.8dB\[aout\]$/);
    // Its first pass meters the master's sound, its gain on, and the copy's own meter is the one written.
    const first = ending(buildFfmpegArgs(plan(), "/w", "/out.mp4", "/f.ttf", undefined, { pass: 1, videoKbps: 900, passLog: "/w/p" }, { gainDb: -13.8, meterFile: "/w/d.txt" }));
    assert.match(first, /alimiter=limit=0\.891251:level=false:latency=true,volume=-13\.8dB,ebur128=.*file=.*p-loudness\.txt\[aout\]$/);
  });

  it("says what the master reached, never only what was asked", () => {
    assert.equal(measuredLufsFromLog("frame:1 lavfi.r128.I=-30.0\nframe:2 lavfi.r128.I=-32.66\n"), -32.7);
    assert.equal(measuredLufsFromLog("lavfi.r128.I=-70.0"), null);
    assert.equal(sendCopyMeasuredLufs("lavfi.r128.I=-23.94"), -23.9, "a copy reads its meter the same way");
    assert.deepEqual([masterLoudnessGainDb(-16, -32.7), masterLoudnessGainDb(-24, -10.2), masterLoudnessGainDb(-16, null)], [16.7, -13.8, 0]);
    assert.equal(masterLoudnessLabel({ targetLufs: -16, measuredLufs: -32.7, gainDb: 16.7, deliveredLufs: -16 }), "The mix was brought from −32.7 to −16 LUFS.");
    assert.equal(masterLoudnessLabel({ targetLufs: -16, measuredLufs: -16, gainDb: 0 }), "The mix measured −16 LUFS, its target.");
    assert.equal(masterLoudnessLabel({ targetLufs: -16, measuredLufs: -22.7, gainDb: 6.7, deliveredLufs: -29.4 }),
      "The mix measured −22.7 LUFS and was raised toward −16; it came out at −29.4.");
  });
});
