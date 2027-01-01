import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  applyTimelineCommands,
  ArtifactSidecarSchema,
  audioAtSec,
  buildExportPlan,
  buildFfmpegArgs,
  buildRenderPlan,
  calculateDialogueTiming,
  dialogueOverlapIssue,
  defaultExportPreset,
  defaultEffectClip,
  deriveCut,
  exportAudioClips,
  exportOverlays,
  PICTURE_SAMPLE_TOLERANCE_SEC,
  pictureAtSec,
  pictureEdges,
  pictureStackAtFrame,
  pictureTransitionWeight,
  effectsForPicture,
  migrateLegacyCut,
  legacyArtifactScopeRefusal,
  resolvePictureTimeline,
  seedEmptyPictureTimeline,
  seedStoryPictureTimeline,
  textLabel,
  textPicturePath,
  timelineUsesCompositor,
  transitionSourceKey,
  windowPlan,
  TEXT_PICTURE_PATH,
  type ExportPlan,
  type ExportPreset,
  type ProductionBundle,
  type ProductionTimeline,
  type RenderArtifact,
  type RenderPlan,
  type Scene,
  type SubtitleChoice,
  type TextLook,
  type TimelineClip,
  type TimelineClipCommand,
} from "../src/index.js";
import { RENDER_PLAN_NO_TEXT_CASES, replayNoTextCase } from "./fixtures/render-plan-no-text-cases.js";

/**
 * One render plan, two executors (SPEC-038 R-1..R-11, issue #680; closes GitHub issue #486).
 *
 * The parity fixture asks the plan what is visible at named seconds and asks the FFmpeg graph
 * the same question by reading it back, so a disagreement between preview and export is found
 * here rather than by watching the file beside the screen.
 */

const AT = "2026-09-01T12:00:00Z";
const TAKE = "tk_01J8E0000000000000000000T1";
const PLATE = "ar_01J8G0000000000000000000A1";
const INSERT = "ar_01J8G0000000000000000000A2";
const BELLS = "ar_01J8G0000000000000000000A3";
const NOTES = "ar_01J8G0000000000000000000A4";

it("defaults portrait exports to master quality and keeps the production clock", () => {
  const value = production();
  value.meta.aspect = "9:16";
  const preset = defaultExportPreset(value.meta);
  assert.equal(preset, "vertical-master");
  assert.equal(defaultExportPreset({}), "review-cut");
  assert.equal(defaultExportPreset({ aspect: "16:9" }), "review-cut");
  const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "absent" }, scope: { kind: "production" }, preset });
  assert.ok(result.ok);
  assert.equal(result.plan.frameRate, 25);
  const args = buildFfmpegArgs(result.plan, "/world", "/film.mp4", "/font.ttf");
  assert.match(args.join(" "), /1080[:x]1920/);
  assert.equal(args[args.indexOf("-crf") + 1], "18");
});

const artifacts: RenderArtifact[] = [
  { id: PLATE, file: "plate.png", kind: "image" },
  { id: INSERT, file: "insert.mp4", kind: "video", mediaInfo: { hasAudio: true, durationSec: 9 } },
  { id: BELLS, file: "bells.wav", kind: "audio" },
  { id: NOTES, file: "notes.md", kind: "document" },
];

it("placeholder shot slates retain their authored blend mode and opacity in preview and export", () => {
  const value = production();
  const timeline = applyTimelineCommands(seedStoryPictureTimeline(value), [
    { kind: "picture-appearance", clipId: "cl_sh-3", patch: { blendMode: "screen", opacity: 0 } },
  ], { effectAuthority: "human" });
  const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(result.ok);
  const slate = result.plan.effectRender!.pictureLayers.find(row => row.clipId === "cl_sh-3")!;
  assert.equal(slate.kind, "slate"); assert.equal(slate.blendMode, "screen"); assert.equal(slate.opacity, 0);
});

it("a move or an edge fade alone sends a stills film through the compositor, where the still carries its move", () => {
  const value = production({ cut: { audio: [], overlays: [] } });
  const placed = applyTimelineCommands(seedEmptyPictureTimeline(value), [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_plate", startFrame: 0, durationFrames: 72, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } } },
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_insert", startFrame: 72, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId: INSERT, label: "Insert" } } },
  ]);
  const plan = (timeline: typeof placed) => {
    const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "vertical-master" });
    assert.ok(result.ok); return result.plan;
  };
  assert.equal(plan(placed).effectRender, undefined, "a plain cut keeps the plan it always exported");
  const moved = plan(applyTimelineCommands(placed, [{ kind: "picture-motion", clipId: "cl_plate", motion: { kind: "push-in", amount: .08 } }], { effectAuthority: "human" }));
  assert.deepEqual(moved.effectRender!.pictureLayers.map(layer => layer.motion), [{ kind: "push-in", amount: .08 }, undefined]);
  const faded = plan(applyTimelineCommands(placed, [{ kind: "picture-fade", clipId: "cl_insert", outFrames: 12 }], { effectAuthority: "human" }));
  assert.deepEqual(faded.effectRender!.pictureLayers.map(layer => layer.fadeOut), [undefined, { startFrame: 108, durationFrames: 12 }]);
  assert.equal(faded.totalSec, 4.8, "a fade shortens nothing");
});

it("effects alone do not create a delivery range (SPEC-053 R-19)", () => {
  const value = production({ cut: { audio: [], overlays: [] } });
  const timeline = seedEmptyPictureTimeline(value);
  timeline.tracks.push({ id: "tr_effects", kind: "effect", name: "Effects", order: 1, muted: false, clips: [], effects: [
    defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", startFrame: 0, durationFrames: 120, seed: 3 }),
  ] });
  const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(result.ok);
  assert.equal(result.plan.totalSec, 0);
  assert.equal(result.plan.effectRender?.endFrame, 0);
  assert.deepEqual(effectsForPicture(result.plan.effectRender!, null, 12), []);
});

it("freezes the entire picture stack and independent effect clock across delivery windows", () => {
  const value = production({ cut: { audio: [], overlays: [] } });
  const timeline = applyTimelineCommands(seedEmptyPictureTimeline(value), [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_base", startFrame: 0, durationFrames: 100, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } } },
    { kind: "add-track", trackId: "tr_insert", trackKind: "picture", name: "Insert" },
    { kind: "place", trackId: "tr_insert", clip: { id: "cl_insert", startFrame: 25, durationFrames: 50, sourceInFrames: 25, source: { kind: "artifact", artifactId: INSERT, label: "Insert" } } },
    { kind: "add-track", trackId: "tr_effects", trackKind: "effect", name: "Effects" },
    { kind: "effect-create", trackId: "tr_effects", effect: defaultEffectClip({ id: "cl_whole", lineageId: "ef_whole", startFrame: 0, durationFrames: 500, seed: 71 }) },
    { kind: "effect-create", trackId: "tr_effects", effect: { ...defaultEffectClip({ id: "cl_local", lineageId: "ef_local", startFrame: 0, durationFrames: 500, seed: 72 }), target: { kind: "visual-clip", clipId: "cl_base" } } },
  ]);
  const before = JSON.stringify(timeline);
  const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(result.ok);
  assert.equal(result.plan.totalSec, 4);
  const projection = result.plan.effectRender!;
  assert.deepEqual(pictureStackAtFrame(projection, 40).map(layer => layer.clipId), ["cl_base", "cl_insert"]);
  assert.equal(projection.pictureLayers[1]!.sourceInSec, 1);
  assert.equal(projection.pictureLayers[1]!.sourceOutSec, 9);
  assert.equal(projection.pictureLayers[0]!.matte, "source-alpha");
  assert.deepEqual(effectsForPicture(projection, projection.pictureLayers[0]!, 40).map(layer => layer.effect.id), ["cl_local"]);
  assert.deepEqual(effectsForPicture(projection, projection.pictureLayers[1]!, 40), []);
  assert.deepEqual(effectsForPicture(projection, null, 40).map(layer => layer.effect.id), ["cl_whole"]);
  const scoped = windowPlan(result.plan, 1, 3, { kind: "production" });
  assert.equal(scoped.effectRender!.startFrame, 25);
  assert.equal(scoped.effectRender!.endFrame, 75);
  assert.deepEqual(scoped.effectRender!.effectLayers, projection.effectLayers);
  assert.deepEqual(scoped.effectRender!.pictureLayers, projection.pictureLayers);
  assert.equal(JSON.stringify(timeline), before, "projection never edits authored state");
  timeline.tracks.find(track => track.id === "tr_effects")!.effects![0]!.seed = 99;
  assert.equal(projection.effectLayers.find(layer => layer.effect.id === "cl_whole")!.effect.seed, 71, "later authoring cannot change frozen inputs");
});

it("retains missing-target diagnostics and omits hidden targets without retargeting", () => {
  const value = production({ cut: { audio: [], overlays: [] } });
  const timeline = seedEmptyPictureTimeline(value);
  timeline.tracks[0]!.clips.push({ id: "cl_plate", startFrame: 25, durationFrames: 25, sourceInFrames: 0,
    source: { kind: "artifact", artifactId: PLATE, label: "Plate" } });
  timeline.tracks.push({ id: "tr_effects", kind: "effect", name: "Effects", order: 10, muted: false, clips: [], effects: [
    { ...defaultEffectClip({ id: "cl_missing", lineageId: "ef_missing", startFrame: 0, durationFrames: 500, seed: 1 }), target: { kind: "visual-clip", clipId: "cl_gone" } },
    { ...defaultEffectClip({ id: "cl_track", lineageId: "ef_track", startFrame: 0, durationFrames: 500, seed: 2 }), target: { kind: "picture-track", trackId: "tr_picture" } },
  ] });
  const build = () => {
    const result = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "vertical-master" });
    assert.ok(result.ok); return result.plan.effectRender!;
  };
  const projection = build();
  assert.equal(projection.width, 1080); assert.equal(projection.height, 1920);
  assert.deepEqual(projection.issues.map(issue => issue.effectId), ["cl_missing"]);
  assert.deepEqual(pictureStackAtFrame(projection, 10), [], "a picture gap has no scoped matte");
  assert.deepEqual(effectsForPicture(projection, null, 30), [], "missing target never becomes whole composition");
  timeline.tracks[0]!.muted = true;
  assert.deepEqual(build().pictureLayers, []);
});

describe("production-owned media in render plans and migration (#895)", () => {
  it("does not resolve legacy media omitted from episode and song-clock delivery", () => {
    const value = production({ episodes: [{ id: "ep_one", version: 1, order: 1, title: "One", scenes: ["sc_one"] }] });
    value.cut.audio = [{ kind: "score", label: "Legacy score", entries: [{ artifactId: INSERT, offsetSec: 0 }] }];
    const scope = { kind: "episode" as const, episodeId: "ep_one" };
    const expected = buildRenderPlan({ production: { ...value, cut: { audio: [], overlays: [] } }, artifacts: [], timeline: { status: "absent" }, scope, preset: "review-cut" });
    assert.ok(expected.ok);
    for (const catalog of [[], artifacts.map(artifact => ({ ...artifact, production: "another-production" }))]) {
      assert.deepEqual(buildRenderPlan({ production: value, artifacts: catalog, timeline: { status: "absent" }, scope, preset: "review-cut" }), expected);
    }
    value.spine = { schemaVersion: 1, revision: 1, trackArtifactId: BELLS, markers: [], anchors: {}, updatedAt: AT };
    const catalog = artifacts.map(artifact => ({ ...artifact, production: artifact.id === BELLS ? value.meta.id : "another-production" }));
    assert.equal(legacyArtifactScopeRefusal(value, catalog), null, "the legacy song clock does not read cut overlays");
    assert.match(legacyArtifactScopeRefusal(value, catalog.map(artifact => ({ ...artifact, production: "another-production" })))!, /Master track.*belongs to another production/);
  });
  for (const lane of ["base", "overlay", "audio"] as const) {
    it(`distinguishes missing and scoped media on ${lane}, while allowing own and world media`, () => {
      const value = production({ cut: { audio: [], overlays: [] } });
      const seed = seedEmptyPictureTimeline(value);
      const trackId = lane === "base" ? "tr_picture" : "tr_media";
      const timeline = applyTimelineCommands(seed, [
        ...(lane === "base" ? [] : [{ kind: "add-track" as const, trackId: "tr_media" as const, trackKind: lane === "audio" ? "audio" as const : "picture" as const, name: "Media" }]),
        { kind: "place", trackId, clip: { id: "cl_scoped", startFrame: 0, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact", artifactId: INSERT, label: "insert.mp4" } } },
      ]);
      const plan = (catalog: RenderArtifact[]) => buildRenderPlan({ production: value, artifacts: catalog, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
      for (const owner of [undefined, null, value.meta.id]) {
        assert.equal(plan(artifacts.map(artifact => ({ ...artifact, production: owner }))).ok, true);
      }
      const foreign = plan(artifacts.map(artifact => ({ ...artifact, production: "another-production" })));
      assert.ok(!foreign.ok);
      assert.match(foreign.reason, /insert\.mp4 cites .*belongs to another production/);
      assert.match(foreign.reason, /Import the file into this production or remove this reference/);
      assert.doesNotMatch(foreign.reason, /which this world does not have/);
      const missing = plan([]);
      assert.ok(!missing.ok); assert.match(missing.reason, /which this world does not have/);
      // Muted/excluded media contributes nothing to delivery; disabling a bad reference is a
      // valid recovery option, while re-enabling it restores the actionable refusal.
      const track = timeline.tracks.find(candidate => candidate.id === trackId)!;
      track.muted = true;
      const muted = plan(artifacts);
      assert.ok(muted.ok);
      assert.deepEqual(plan(artifacts.map(artifact => ({ ...artifact, production: "another-production" }))), muted);
      assert.deepEqual(plan([]), muted);
      track.muted = false;
      assert.equal(plan(artifacts.map(artifact => ({ ...artifact, production: "another-production" }))).ok, false);
      if (lane === "audio") {
        timeline.tracks.push({ ...track, id: "tr_solo", name: "Solo", order: 99, clips: [], solo: true });
        const soloed = plan(artifacts); assert.ok(soloed.ok);
        assert.deepEqual(plan(artifacts.map(artifact => ({ ...artifact, production: "another-production" }))), soloed);
      }
    });
  }

  it("names scoped legacy overlays and audio entries during migration and refuses legacy delivery", () => {
    const value = production({ cut: {
      overlays: [{ id: "ov_01J8G0000000000000000000B1", artifactId: INSERT, startSec: 0, endSec: 2, lane: 0, audio: "keep" }],
      audio: [{ kind: "score", label: "Legacy score", entries: [{ artifactId: BELLS, offsetSec: 0 }] }],
    } });
    const catalog = artifacts.map(artifact => ({ ...artifact, production: "another-production" }));
    const plan = buildRenderPlan({ production: value, artifacts: catalog, timeline: { status: "absent" }, scope: { kind: "production" }, preset: "review-cut" });
    assert.ok(!plan.ok); assert.match(plan.reason, /ov_.*belongs to another production/);
    const migrated = migrateLegacyCut(seedEmptyPictureTimeline(value), value, catalog);
    assert.equal(migrated.dropped.length, 2);
    assert.match(migrated.dropped[0]!, /ov_.*belongs to another production/);
    assert.match(migrated.dropped[1]!, /Legacy score entry 1.*belongs to another production/);
    assert.equal(migrated.timeline.tracks.flatMap(track => track.clips).length, 0);
    const missing = buildRenderPlan({ production: value, artifacts: [], timeline: { status: "absent" }, scope: { kind: "production" }, preset: "review-cut" });
    assert.ok(!missing.ok); assert.match(missing.reason, /ov_.*which this world does not have/);
  });

  for (const entry of [{ artifactId: BELLS, offsetSec: 0 }, { source: { kind: "artifact" as const, artifactId: BELLS }, offsetSec: 0 }]) {
  it(`resolves ${"source" in entry ? "typed" : "compatibility"} legacy audio ownership before planning or migration`, () => {
    const value = production({ cut: { overlays: [], audio: [{ kind: "score", label: "Legacy score", entries: [entry] }] } });
    const catalog = artifacts.map(artifact => ({ ...artifact, production: "another-production" }));
    for (const timeline of [{ status: "absent" as const }, { status: "ready" as const, timeline: seedEmptyPictureTimeline(value) }]) {
      const plan = buildRenderPlan({ production: value, artifacts: catalog, timeline, scope: { kind: "production" }, preset: "review-cut" });
      assert.ok(!plan.ok); assert.match(plan.reason, /Legacy score entry 1.*belongs to another production.*Import the file/);
      const missing = buildRenderPlan({ production: value, artifacts: [], timeline, scope: { kind: "production" }, preset: "review-cut" });
      assert.ok(!missing.ok); assert.match(missing.reason, /Legacy score entry 1.*which this world does not have/);
    }
    const refused = migrateLegacyCut(seedEmptyPictureTimeline(value), value, catalog);
    assert.match(refused.dropped[0]!, /Legacy score entry 1.*belongs to another production.*Import the file/);
    const allowed = migrateLegacyCut(seedEmptyPictureTimeline(value), value, artifacts);
    assert.deepEqual(allowed.dropped, []);
    assert.equal(allowed.timeline.tracks.flatMap(track => track.clips).filter(clip => clip.source.kind === "artifact" && clip.source.artifactId === BELLS).length, 1);
  });
  }
});

function scene(id: string, order: number, shots: Array<{ id: string; durationSec?: number }>): Scene {
  return {
    id,
    number: order,
    order,
    slug: id.replace(/^sc_/, ""),
    title: id,
    status: "accepted",
    version: 1,
    shots: shots.map((shot, index) => ({
      id: shot.id,
      number: index + 1,
      title: shot.id,
      description: `Story beat ${shot.id}`,
      ...(shot.durationSec === undefined ? {} : { durationSec: shot.durationSec }),
    })),
  };
}

function production(over: Partial<ProductionBundle> = {}): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: {
      id: "bell-watch",
      format: "video",
      title: "Bell Watch",
      status: "in-progress",
      frameRate: 25,
      failureModes: [],
      created: AT,
      updated: AT,
    },
    story: null,
    season: null,
    routing: null,
    treatment: null,
    chapters: [],
    scenes: [
      scene("sc_one", 1, [
        { id: "sh_1", durationSec: 2 },
        { id: "sh_2", durationSec: 1.5 },
        { id: "sh_3" },
      ]),
    ],
    sceneFiles: {},
    episodes: [],
    episodeFiles: {},
    takes: [
      {
        id: TAKE,
        jobId: "jb_01J8E0000000000000000000J1",
        coversShots: ["sh_1"],
        kind: "clip",
        provider: "fal",
        model: "seedance-2.0",
        provenance: { canonRevision: 1, sheets: {} },
        prompt: "a shot",
        references: [],
        params: {},
        cost: { estimatedMicroUsd: 1000, actualMicroUsd: null },
        dispatchedAt: AT,
        media: "clip.mp4",
      },
    ],
    reviews: [],
    selections: { sh_1: { acceptedTakeId: TAKE, trimInSec: 0 } },
    spine: null,
    cut: {
      audio: [],
      overlays: [
        { id: "ov_01J8G0000000000000000000B1", artifactId: PLATE, startSec: 1, endSec: 3, lane: 1, audio: "keep" },
        { id: "ov_01J8G0000000000000000000B2", artifactId: INSERT, startSec: 2.5, endSec: 4, lane: 0, audio: "keep" },
        { id: "ov_01J8G0000000000000000000B3", artifactId: NOTES, startSec: 0, endSec: 9, lane: 2, audio: "keep" },
      ],
    },
    editorRequests: [],
    takeMediaInfo: {},
    ...over,
  };
}

describe("video sound defaults and export diagnostics (#908)", () => {
  it("locates only the part of a guide that plays before the segment ends (#3823)", () => {
    const p = production(), parent = p.takes[0]!;
    const takeId = "tk_01J8E0000000000000000000S1";
    const segment = { passTakeId: parent.id, inSec: 1, outSec: 2 };
    p.takes.push({ ...parent, id: takeId, media: undefined, segment });
    const clip = { id: "cl_segment", startFrame: 48, durationFrames: 96, sourceInFrames: 6,
      source: { kind: "take", takeId, label: "Guide", offsetSec: .25 } } as const;
    const read = calculateDialogueTiming({ shotId: "sh_1", startSec: 2, endSec: 6, source: "timeline-clip" }, 2, .5);
    assert.ok(read.ok);
    assert.equal(dialogueOverlapIssue(clip, 24, read.timing, p.takes), null);
    segment.outSec += 1 / 48000;
    assert.match(dialogueOverlapIssue(clip, 24, read.timing, p.takes)!, /Cut frame 60 · Dialogue already plays/);
  });

  for (const lane of ["shot", "take", "upper", "audio"] as const) {
    it(`stops ${lane} segment sound before the next shot in its parent file`, () => {
      const p = production({ cut: { audio: [], overlays: [] } }), parent = p.takes[0]!;
      const child = { ...parent, id: "tk_01J8E0000000000000000000S1", media: undefined,
        segment: { passTakeId: parent.id, inSec: 1, outSec: 2 } };
      p.takes.push(child);
      p.selections.sh_1 = { acceptedTakeId: child.id, trimInSec: .2 };
      p.takeMediaInfo[parent.id] = { sourceHash: `sha256:${"a".repeat(64)}`, probedAt: AT, mediaInfo: { durationSec: 5, hasAudio: true } };
      const source = lane === "shot" ? seedStoryPictureTimeline(p).tracks[0]!.clips[0]!.source
        : { kind: "take" as const, takeId: child.id, label: "Segment", offsetSec: .2 };
      const trackId: "tr_test" | "tr_picture" = lane === "upper" || lane === "audio" ? "tr_test" : "tr_picture";
      const timeline = applyTimelineCommands(seedEmptyPictureTimeline(p), [
        ...(trackId === "tr_picture" ? [] : [{ kind: "add-track" as const, trackId, trackKind: lane === "audio" ? "audio" as const : "picture" as const, name: "Test" }]),
        { kind: "place", trackId, clip: { id: "cl_segment", startFrame: 0, durationFrames: 50, sourceInFrames: 0, source } },
      ]);
      const result = buildRenderPlan({ production: p, artifacts: [], timeline: { status: "ready", timeline },
        scope: { kind: "production" }, preset: "review-cut" });
      assert.ok(result.ok);
      assert.equal(result.plan.audio[0]!.sourceInSec, 1.2);
      assert.equal(result.plan.audio[0]!.endSec, .8);
      assert.equal(audioAtSec(result.plan, .7).length, 1);
      assert.equal(audioAtSec(result.plan, .9).length, 0, "preview is silent after the segment");
      const args = buildFfmpegArgs(result.plan, "/world", "/export.mp4", "/font.ttf");
      assert.match(args[args.indexOf("-filter_complex") + 1]!, /atrim=duration=0.8/, "export stops at the same physical boundary");
      if (lane !== "audio") {
        delete p.takeMediaInfo[parent.id];
        const unmeasured = buildRenderPlan({ production: p, artifacts: [], timeline: { status: "ready", timeline },
          scope: { kind: "production" }, preset: "review-cut" });
        assert.ok(unmeasured.ok);
        assert.deepEqual(unmeasured.plan.unmeasuredAudio, [{ clipId: "cl_segment", label: source.label, startSec: 0, endSec: .8, source: { kind: "take", takeId: parent.id } }]);
        const scope = { kind: "episode" as const, episodeId: "ep_two" };
        assert.deepEqual(windowPlan(unmeasured.plan, .4, 1.4, scope).unmeasuredAudio,
          [{ clipId: "cl_segment", label: source.label, startSec: 0, endSec: .4, source: { kind: "take", takeId: parent.id } }]);
        assert.deepEqual(windowPlan(unmeasured.plan, .8, 2, scope).unmeasuredAudio, [],
          "an episode containing only the silent remainder has no missing-sound notice");
        timeline.tracks.find(track => track.id === trackId)!.clips[0]!.sourceInFrames = 25;
        const exhausted = buildRenderPlan({ production: p, artifacts: [], timeline: { status: "ready", timeline },
          scope: { kind: "production" }, preset: "review-cut" });
        assert.ok(exhausted.ok);
        assert.equal(exhausted.plan.unmeasuredAudio, undefined, "a trim past the segment has no possible sound to diagnose");
      }
    });
  }

  it("names unmeasured kept legacy videos until their placements are migrated", () => {
    const p = production({ cut: { audio: [], overlays: [
      { id: "ov_01J8G0000000000000000000B1", artifactId: INSERT, startSec: 1, endSec: 2, audio: "keep", lane: 0 },
    ] } });
    const timeline = seedEmptyPictureTimeline(p); delete timeline.migratedCut;
    const catalog = [{ id: INSERT, file: "unmeasured.mp4", kind: "video" as const }];
    const render = () => buildRenderPlan({ production: p, artifacts: catalog, timeline: { status: "ready" as const, timeline }, scope: { kind: "production" as const }, preset: "review-cut" as const });
    let result = render(); assert.ok(result.ok);
    assert.deepEqual(result.plan.unmeasuredAudio, [{ clipId: p.cut.overlays[0]!.id, label: "unmeasured.mp4", startSec: 1, endSec: 2 }]);
    p.cut.overlays[0]!.audio = "only";
    result = render(); assert.ok(result.ok);
    assert.equal(result.plan.totalSec, 0, "unknown sound cannot establish playable duration");
    assert.equal(result.plan.unmeasuredAudio?.[0]?.label, "unmeasured.mp4", "the omission's cause survives the empty plan");
    p.cut.overlays[0]!.audio = "mute";
    result = render(); assert.ok(result.ok); assert.equal(result.plan.unmeasuredAudio, undefined);
    p.cut.overlays[0]!.audio = "keep"; timeline.migratedCut = true;
    result = render(); assert.ok(result.ok); assert.equal(result.plan.unmeasuredAudio, undefined);
  });
  it("keeps a filed shot segment's measured parent sound without an explicit audio setting", () => {
    const p = production({ cut: { audio: [], overlays: [] } });
    const parent = p.takes[0]!;
    const child = { ...parent, id: "tk_01J8E0000000000000000000S1", media: undefined,
      segment: { passTakeId: parent.id, inSec: 1, outSec: 4 } };
    p.takes.push(child);
    p.selections.sh_1 = { acceptedTakeId: child.id, trimInSec: .213 };
    p.takeMediaInfo[parent.id] = { sourceHash: `sha256:${"a".repeat(64)}`, probedAt: AT,
      mediaInfo: { durationSec: 5, hasAudio: true } };
    const timeline = seedStoryPictureTimeline(p);
    assert.equal(timeline.tracks[0]!.clips[0]!.audio, undefined);
    const render = (value = timeline) => {
      const result = buildRenderPlan({ production: p, artifacts: [], timeline: { status: "ready", timeline: value },
        scope: { kind: "production" }, preset: "review-cut" });
      assert.ok(result.ok); return result.plan;
    };
    const plan = render();
    assert.equal(plan.audio.length, 1);
    assert.equal(plan.audio[0]!.path, `productions/${p.meta.id}/takes/${parent.id}/clip.mp4`);
    assert.equal(plan.audio[0]!.sourceInSec, 1.213);
    assert.equal(plan.unmeasuredAudio, undefined, "the child needs no duplicate measurement");
    assert.equal(render(applyTimelineCommands(timeline, [{ kind: "set-clip-audio", clipId: "cl_sh-1", audio: "mute" }])).audio.length, 0);
    assert.equal(render(applyTimelineCommands(timeline, [{ kind: "set-track", trackId: "tr_picture", muted: true }])).audio.length, 0);
    p.takeMediaInfo[parent.id]!.mediaInfo.hasAudio = false;
    assert.equal(render().unmeasuredAudio, undefined, "known silent media is not unmeasured");
    assert.equal(render().audio.length, 0);
    delete p.takeMediaInfo[parent.id];
    assert.deepEqual(render().unmeasuredAudio?.map(item => item.clipId), ["cl_sh-1"]);
  });

  it("reports unmeasured base and upper videos only within the delivered audible range", () => {
    const p = production({ cut: { audio: [], overlays: [] } });
    const timeline = applyTimelineCommands(seedEmptyPictureTimeline(p), [
      { kind: "place", trackId: "tr_picture", clip: { id: "cl_base", startFrame: 0, durationFrames: 50, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: INSERT, label: "Base" } } },
      { kind: "add-track", trackId: "tr_upper", trackKind: "picture", name: "Upper" },
      { kind: "place", trackId: "tr_upper", clip: { id: "cl_upper", startFrame: 75, durationFrames: 50, sourceInFrames: 0,
        source: { kind: "take", takeId: TAKE, label: "Upper" } } },
    ]);
    const result = buildRenderPlan({ production: p, artifacts: [{ id: INSERT, kind: "video", file: "insert.mp4" }],
      timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
    assert.ok(result.ok);
    assert.deepEqual(result.plan.unmeasuredAudio?.map(item => item.clipId).sort(), ["cl_base", "cl_upper"]);
    const window = windowPlan(result.plan, 3.5, 5, { kind: "episode", episodeId: "ep_two" });
    assert.deepEqual(window.unmeasuredAudio, [{ clipId: "cl_upper", label: "Upper", startSec: 0, endSec: 1.5, source: { kind: "take", takeId: TAKE } }]);
    assert.deepEqual(windowPlan(result.plan, 2, 3, { kind: "production" }).unmeasuredAudio, []);
  });
});

interface GraphInput {
  path: string;
  still: boolean;
  inSec: number;
}

interface GraphPicture {
  path: string | null;
  layer: number;
  sourceSec: number;
}

/**
 * Read the picture back out of the arguments FFmpeg would be given.
 *
 * The concat lays inputs end to end at their conformed durations; each `overlay` in the chain
 * is confined to its frame window and lands over everything before it. The reading
 * is deliberately independent of how the plan was built: it parses the argv, nothing else.
 */
function ffmpegPictureAtSec(args: string[], sec: number): GraphPicture | null {
  const inputs: GraphInput[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== "-i") continue;
    let still = false;
    let inSec = 0;
    for (let back = index - 1; back >= 0 && back > index - 8; back -= 1) {
      if (args[back] === "-loop") still = true;
      if (args[back] === "-ss") inSec = Number(args[back + 1]);
      if (args[back] === "-i") break;
    }
    inputs.push({ path: args[index + 1]!, still, inSec });
  }
  const graph = args[args.indexOf("-filter_complex") + 1] ?? "";
  const filters = graph.split(";");
  // A clip on the base says its in-point on its own clock (issue 3808): from the file's first
  // frame, or from a read that started a lead before it. Both carry the Viewer's tolerance.
  for (const [input, source] of inputs.entries()) {
    const clock = /setpts=PTS-(STARTPTS-)?([0-9.]+)\/TB,fps=fps=/.exec(filters.find((candidate) => candidate.startsWith(`[${input}:v]`)) ?? "");
    if (clock) source.inSec = Math.round(((clock[1] ? 0 : source.inSec) + Number(clock[2]) - PICTURE_SAMPLE_TOLERANCE_SEC) * 1e6) / 1e6;
  }
  const concat = filters.find((filter) => filter.includes("concat=n="));
  assert.ok(concat, "one concat");
  const order = [...concat.matchAll(/\[v(\d+)\]/g)].map((match) => Number(match[1]));
  const durationOf = (input: number): number => {
    const filter = filters.find((candidate) => candidate.startsWith(`[${input}:v]`)) ?? "";
    const trimmed = /trim=duration=([0-9.]+)/.exec(filter);
    if (trimmed) return Number(trimmed[1]);
    // A generated source has no trim; its length is the `-t` before its `-i`.
    const at = args.findIndex((arg, position) => arg === "-i" && args.slice(0, position).filter((a) => a === "-i").length === input);
    return Number(args[at - 1]);
  };
  let picture: GraphPicture | null = null;
  let cursor = 0;
  for (const input of order) {
    const duration = durationOf(input);
    if (sec >= cursor && sec < cursor + duration) {
      const source = inputs[input]!;
      picture = source.path.includes("color=c=black")
        ? { path: null, layer: 0, sourceSec: 0 }
        : { path: source.path.replace(/^\/w\//, ""), layer: 0, sourceSec: source.inSec + (sec - cursor) };
      break;
    }
    cursor += duration;
  }
  const overlays = filters
    .map((filter) => /\[(\d+):v\]scale=[^;]*?(?:setpts=PTS-STARTPTS\+([0-9.]+)\/TB)?\[o(\d+)\]/.exec(filter))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ input: Number(match[1]), shift: match[2] === undefined ? null : Number(match[2]), layer: Number(match[3]) + 1 }));
  for (const overlay of overlays) {
    const filter = filters.find(value => value.includes(`[o${overlay.layer - 1}]overlay=`))!;
    const window = /enable='gte\(round\(t\*([0-9.]+)\),(\d+)\)\*lt\(round\(t\*([0-9.]+)\),(\d+)\)'/.exec(filter);
    assert.ok(window, "the graph contains an inclusive start and exclusive end");
    assert.equal(window[1], window[3]);
    const frame = Math.round(sec * Number(window[1]));
    if (frame >= Number(window[2]) && frame < Number(window[4])) {
      const source = inputs[overlay.input]!;
      picture = { path: source.path.replace(/^\/w\//, ""), layer: overlay.layer, sourceSec: source.still ? 0 : source.inSec + sec - (overlay.shift ?? 0) };
    }
  }
  return picture;
}

function planOf(result: ReturnType<typeof buildRenderPlan>) {
  assert.equal(result.ok, true, result.ok ? "" : result.reason);
  return result.ok ? result.plan : (undefined as never);
}

/** The plan as the FFmpeg builder reads it: the render fields and the audio roles set aside. */
function stripRender(plan: RenderPlan): ExportPlan {
  const { preset, frameRate, items, overlays, audio, totalSec } = plan;
  return {
    preset,
    frameRate,
    items,
    overlays,
    audio: audio.map(({ path, startSec, endSec, gainDb }) => ({ path, startSec, endSec, gainDb })),
    totalSec,
  };
}

describe("one render plan for preview and export (#680)", () => {
  it("projects a legacy production to exactly the plan it always exported", () => {
    const value = production();
    const plan = planOf(buildRenderPlan({ production: value, artifacts, timeline: { status: "absent" }, scope: { kind: "production" }, preset: "review-cut" }));
    const legacy = buildExportPlan(deriveCut(value), "review-cut", exportOverlays(value.cut.overlays, artifacts), exportAudioClips(value.cut.overlays, artifacts), 25);
    assert.deepEqual(stripRender(plan), legacy);
    assert.deepEqual(
      buildFfmpegArgs(plan, "/w", "/out.mp4", "/fonts/Geist-Regular.ttf"),
      buildFfmpegArgs(legacy, "/w", "/out.mp4", "/fonts/Geist-Regular.ttf"),
      "the encode a legacy world gets is byte for byte the one it always got",
    );
    assert.deepEqual(plan.speech, []);
    assert.deepEqual(plan.audio.map((clip) => clip.role), ["picture"], "legacy placed sound has no role and is never lowered");
    assert.equal(plan.revision, null);
    assert.deepEqual(plan.range, { startSec: 0, endSec: 7.5 });
  });

  it("names invalid timeline state and never falls back to story order", () => {
    const result = buildRenderPlan({
      production: production(),
      artifacts,
      timeline: { status: "invalid", message: "history cannot be replayed" },
      scope: { kind: "production" },
      preset: "master",
    });
    assert.deepEqual(result, { ok: false, reason: "timeline is invalid: history cannot be replayed" });
  });

  it("agrees with the FFmpeg graph about source, stacking and gaps at named seconds", () => {
    const value = production();
    const seeded = seedStoryPictureTimeline(value);
    // sh_3 (a gap) moves first, sh_2 is deleted so frames 100–138 are a hole, sh_1 gets a head trim.
    const edited = applyTimelineCommands(seeded, [
      { kind: "move-adjacent", clipId: "cl_sh-3", direction: "earlier" },
      { kind: "move-adjacent", clipId: "cl_sh-3", direction: "earlier" },
      { kind: "delete", clipId: "cl_sh-2" },
      { kind: "trim", clipId: "cl_sh-1", edge: "start", deltaFrames: 5 },
    ]);
    const plan = planOf(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: edited }, scope: { kind: "production" }, preset: "review-cut" }));
    assert.equal(plan.revision, 1, "four commands in one batch are one revision");
    assert.deepEqual(
      plan.items.map((item) => [item.type, item.durationSec]),
      [
        ["slate", 4],
        ["black", 0.2],
        ["clip", 1.8],
        ["black", 1.52],
      ],
      "gap slate, the hole a head trim opened, the trimmed clip, then the hole the deleted last clip left",
    );
    assert.equal(plan.totalSec, 7.52, "Delete is not Ripple delete at the end of the track either");
    const args = buildFfmpegArgs(plan, "/w", "/out.mp4", "/fonts/Geist-Regular.ttf");
    const named = [0.5, 1.5, 2.9, 3.5, 4.1, 4.5, 5.9, 6.5, 7.4];
    for (const sec of named) {
      const expected = pictureAtSec(plan, sec);
      const graph = ffmpegPictureAtSec(args, sec);
      assert.ok(expected, `plan answers at ${sec}s`);
      assert.deepEqual(
        graph,
        { path: expected.path, layer: expected.layer, sourceSec: expected.sourceSec },
        `preview and FFmpeg agree at ${sec}s`,
      );
    }
    // The placed still shows where the export window says, above the base picture (issue 486).
    assert.equal(pictureAtSec(plan, 1.5)?.path, "artifacts/plate.png");
    assert.equal(pictureAtSec(plan, 1.5)?.layer, 2, "lane 1 composites after lane 0, so it is the second overlay");
    // The video insert composites over the still while both cover a moment: lane 0 is under
    // lane 1 in the legacy order, and the plan keeps that order.
    assert.equal(pictureAtSec(plan, 2.9)?.path, "artifacts/plate.png");
    assert.equal(pictureAtSec(plan, 3.5)?.path, "artifacts/insert.mp4");
    assert.equal(pictureAtSec(plan, 3.5)?.sourceSec, 1);
    // The trimmed clip plays from its source offset.
    const clipAt = pictureAtSec(plan, 4.5);
    assert.equal(clipAt?.path, `productions/bell-watch/takes/${TAKE}/clip.mp4`);
    assert.equal(clipAt?.sourceSec, 0.2 + (4.5 - 4.2));
    assert.equal(pictureAtSec(plan, 4.1)?.path, null, "the hole a trim opened is black, not a slate");
    assert.equal(pictureAtSec(plan, 6.5)?.path, null, "the deleted last clip's range is black, not a slate");
    assert.equal(pictureAtSec(plan, 7.6), null, "nothing plays past the film");
    assert.equal(pictureAtSec(plan, 0.5)?.label, "SHOT 3 · sh_3 · 4.0s", "an unresolved shot is a labelled slate");
    assert.deepEqual(pictureEdges(plan), [0, 1, 2.5, 3, 4, 4.2, 6, 7.52]);
  });

  it("refuses a placed clip whose artifact is missing or has no picture, by name", () => {
    const value = production();
    const seeded = seedStoryPictureTimeline(value);
    const withTrack = {
      ...seeded,
      tracks: [
        ...seeded.tracks,
        {
          id: "tr_inserts" as const,
          kind: "picture" as const,
          name: "Inserts",
          order: 1,
          muted: false,
          clips: [
            {
              id: "cl_ghost" as const,
              startFrame: 10,
              durationFrames: 20,
              sourceInFrames: 0,
              source: { kind: "artifact" as const, artifactId: "ar_01J8G0000000000000000000ZZ", label: "gone.mp4" },
            },
          ],
        },
      ],
    };
    const missing = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: withTrack }, scope: { kind: "production" }, preset: "review-cut" });
    assert.deepEqual(missing, { ok: false, reason: "gone.mp4 cites a file which this world does not have" });

    const document = {
      ...withTrack,
      tracks: withTrack.tracks.map((track) =>
        track.id === "tr_inserts"
          ? { ...track, clips: [{ ...track.clips[0]!, source: { kind: "artifact" as const, artifactId: NOTES, label: "notes.md" } }] }
          : track,
      ),
    };
    const paper = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: document }, scope: { kind: "production" }, preset: "review-cut" });
    assert.deepEqual(paper, { ok: false, reason: "notes.md is document and has no picture" });

    const insert = {
      ...withTrack,
      tracks: withTrack.tracks.map((track) =>
        track.id === "tr_inserts"
          ? { ...track, clips: [{ ...track.clips[0]!, source: { kind: "artifact" as const, artifactId: INSERT, label: "insert.mp4" } }] }
          : track,
      ),
    };
    const plan = planOf(buildRenderPlan({ production: production({ cut: { audio: [], overlays: [] } }), artifacts, timeline: { status: "ready", timeline: insert }, scope: { kind: "production" }, preset: "review-cut" }));
    assert.deepEqual(plan.overlays, [{ path: "artifacts/insert.mp4", startSec: 0.4, endSec: 1.2, still: false }]);
    const args = buildFfmpegArgs(plan, "/w", "/out.mp4", "/fonts/Geist-Regular.ttf");
    assert.deepEqual(ffmpegPictureAtSec(args, 1), { path: "artifacts/insert.mp4", layer: 1, sourceSec: 0.6 });
    assert.deepEqual(ffmpegPictureAtSec(args, 1.3), { path: `productions/bell-watch/takes/${TAKE}/clip.mp4`, layer: 0, sourceSec: 1.3 });
  });

  it("keeps placed picture past the last clip inside the film, and conforms sound to it", () => {
    const value = production({
      cut: {
        audio: [],
        overlays: [
          { id: "ov_01J8G0000000000000000000B8", artifactId: PLATE, startSec: 9, endSec: 12, lane: 1, audio: "keep" },
          { id: "ov_01J8G0000000000000000000B9", artifactId: BELLS, startSec: 6, endSec: 20, lane: 0, audio: "keep" },
        ],
      },
    });
    const plan = planOf(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: seedStoryPictureTimeline(value) }, scope: { kind: "production" }, preset: "master" }));
    assert.equal(plan.totalSec, 12, "the placed plate reaches 12s; the bells do not lengthen anything");
    assert.deepEqual(plan.items.at(-1), { type: "black", durationSec: 4.48 }, "from the frame-quantised 7.52s end of the picture");
    assert.deepEqual(plan.audio.map((clip) => [clip.startSec, clip.endSec]), [[6, 12]], "sound is conformed to the picture's end");
    assert.deepEqual(plan.range, { startSec: 0, endSec: 12 });
  });

  it("plays a trimmed upper-track video from its source in-point in both executors", () => {
    const value = production({ cut: { audio: [], overlays: [] } });
    const seeded = seedStoryPictureTimeline(value);
    const trimmed = applyTimelineCommands(
      {
        ...seeded,
        tracks: [
          ...seeded.tracks,
          {
            id: "tr_inserts" as const,
            kind: "picture" as const,
            name: "Inserts",
            order: 1,
            muted: false,
            clips: [{ id: "cl_ins" as const, startFrame: 25, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact" as const, artifactId: INSERT, label: "insert.mp4" } }],
          },
        ],
      },
      [{ kind: "trim", clipId: "cl_ins", edge: "start", deltaFrames: 10 }],
    );
    const plan = planOf(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: trimmed }, scope: { kind: "production" }, preset: "review-cut" }));
    assert.deepEqual(plan.overlays, [{ path: "artifacts/insert.mp4", startSec: 1.4, endSec: 3, still: false, sourceInSec: 0.4 }]);
    assert.equal(pictureAtSec(plan, 2)?.sourceSec, 1, "0.4s into the source at its window's start, 0.6s later");
    const args = buildFfmpegArgs(plan, "/w", "/out.mp4", "/fonts/Geist-Regular.ttf");
    assert.deepEqual(ffmpegPictureAtSec(args, 2), { path: "artifacts/insert.mp4", layer: 1, sourceSec: 1 });
    const input = args.indexOf("/w/artifacts/insert.mp4");
    assert.deepEqual(args.slice(input - 5, input), ["-ss", "0.4", "-t", "2.6", "-i"], "sought to the in-point and read for its window and a second");
  });

  it("lets a muted base Picture track contribute no picture while keeping the film's length", () => {
    const value = production({ cut: { audio: [], overlays: [] } });
    const seeded = seedStoryPictureTimeline(value);
    const muted = applyTimelineCommands(seeded, [{ kind: "set-track", trackId: "tr_picture", muted: true }]);
    const plan = planOf(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: muted }, scope: { kind: "production" }, preset: "review-cut" }));
    assert.deepEqual(plan.items.map((item) => item.type), ["black", "black", "black"]);
    assert.equal(plan.totalSec, 7.52);
  });
});

/**
 * A text clip in the plan (SPEC-065 slices 2 and 3). It is a transparent still the compositor
 * places: its kept picture, named for the delivery's frame, over black on the lowest track and over
 * the tracks below above it, never a slate (R-2, R-3). Its fades and appearance are a still's (R-15,
 * R-16), and so are its crossfades and its move, which reads a picture painted at twice the frame
 * (R-17). Nothing here paints: the plan names the picture and the host keeps it before rendering.
 */
describe("text in the cut's plan (SPEC-065)", () => {
  const LOOK: TextLook = { typeface: "geist", weight: "regular", italic: false, size: 0.08, tracking: 0, leading: 1.2, capitals: false, align: "center",
    x: 0.5, y: 0.5, room: 0.8, fill: { kind: "solid", color: "#ffffff" } };
  const BOLD: TextLook = { ...LOOK, typeface: "bangers", weight: "bold" };
  const text = (id: `cl_${string}`, startFrame: number, durationFrames: number, words: string, look: TextLook = LOOK): TimelineClip =>
    ({ id, startFrame, durationFrames, sourceInFrames: 0, source: { kind: "text", label: textLabel(words), text: words, look } });
  const plate = (id: `cl_${string}`, startFrame: number, durationFrames: number): TimelineClip =>
    ({ id, startFrame, durationFrames, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } });
  const bare = () => production({ cut: { audio: [], overlays: [] } });
  /** A plate below and the names above, placed through the reducer as an author places them. */
  const names = (clips: TimelineClip[], below: TimelineClip[] = [plate("cl_plate", 0, 250)]): ProductionTimeline =>
    applyTimelineCommands(seedEmptyPictureTimeline(bare()), [
      ...below.map(clip => ({ kind: "place" as const, trackId: "tr_picture" as const, clip })),
      { kind: "add-track", trackId: "tr_names", trackKind: "picture", name: "Names" },
      ...clips.map(clip => ({ kind: "place" as const, trackId: "tr_names" as const, clip })),
    ], { effectAuthority: "human" });
  const plan = (timeline: ProductionTimeline, preset: ExportPreset = "review-cut", subtitles?: SubtitleChoice) =>
    buildRenderPlan({ production: bare(), artifacts, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset, ...(subtitles ? { subtitles } : {}) });
  const kept = (words: string, width = 1280, height = 720) => {
    const ref = textPicturePath({ text: words, look: LOOK }, { width, height });
    assert.ok(ref.ok); return ref.path;
  };
  /** The same record with one clip changed in place: what the reducer would refuse, read as a hand-edited file would be. */
  const edited = (timeline: ProductionTimeline, clipId: string, change: (clip: TimelineClip) => TimelineClip): ProductionTimeline =>
    ({ ...timeline, tracks: timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => clip.id === clipId ? change(clip) : clip) })) });
  const bold = (timeline: ProductionTimeline, clipId: string) => edited(timeline, clipId, clip => clip.source.kind === "text" ? { ...clip, source: { ...clip.source, look: BOLD } } : clip);
  const isKept = (path: string) => TEXT_PICTURE_PATH.test(path);
  const push = { kind: "push-in", amount: .08 } as const;
  /** The plate as the world's sidecar holds it, so the reducer's still test is the one an author meets. */
  const sources = { production: bare(), artifacts: [ArtifactSidecarSchema.parse({ id: PLATE, kind: "image", file: "plate.png", hash: `sha256:${"a".repeat(64)}`,
    origin: { by: "system", producedBy: "accepted-still" }, links: [], created: AT })] };
  const author = (timeline: ProductionTimeline, commands: TimelineClipCommand[]) => applyTimelineCommands(timeline, commands, { sources, effectAuthority: "human" });
  const layerOf = (result: RenderPlan, clipId: string) => {
    const found = result.effectRender!.pictureLayers.find(row => row.clipId === clipId);
    assert.ok(found, clipId); return found;
  };
  /** What a blend keys a clip's side by: a title by its words and look, an image by its artifact. */
  const keyOf = (timeline: ProductionTimeline, clipId: string) => {
    const found = timeline.tracks.flatMap(track => track.clips).find(row => row.id === clipId);
    assert.ok(found, clipId); return transitionSourceKey(found);
  };

  it("a timeline with no text plans and encodes exactly as it did (R-40)", () => {
    // Recorded from the planner before the text member existed; never regenerated after it.
    // The nine composited graphs include the HD conversion (#3839) and the same picture limit
    // moved from the output into the filter so audio can finish (#3828), both added by hand.
    // Picture timestamps use the same 1/3000000 time base as the plain Cut (#3828).
    // Plain picture (#3542) and burned caption (#3073) windows exclude their end frame.
    // Sound chains gained 48 kHz stereo (SPEC-038 R-51) and sample timestamps after the delay and the limiter (R-19).
    // When every sound ends early, the mixer carries silence to the final picture (R-19, #3828).
    // A Cut with audio writes its MP4 duration on the sample clock (#3828).
    // These edits were made by hand. See the cases' header.
    // Every master's encode carries masterOutput's H.264, 4:2:0 and fast start, also added by hand (the editor review, 2026-12-17).
    // A plain cut's placed pictures are read for their own windows and a second, a still shifted to its start as a clip is, also by hand (the editor review, 2026-12-17).
    const recorded: unknown = JSON.parse(readFileSync(new URL("./fixtures/render-plan-no-text.json", import.meta.url), "utf8"));
    assert.ok(Array.isArray(recorded));
    assert.equal(recorded.length, RENDER_PLAN_NO_TEXT_CASES.length);
    for (const [index, entry] of RENDER_PLAN_NO_TEXT_CASES.entries()) assert.deepEqual(replayNoTextCase(entry), recorded[index], entry.name);
  });

  it("text on an upper track is the entry a transparent picture gets: its kept picture, contained, source alpha (R-3, §2.4)", () => {
    const result = planOf(plan(names([text("cl_ade", 25, 50, "Ade")])));
    const path = kept("Ade");
    assert.match(path, TEXT_PICTURE_PATH);
    assert.deepEqual(result.overlays.filter(overlay => isKept(overlay.path)), [{ path, startSec: 1, endSec: 3, still: true }]);
    const layer = result.effectRender!.pictureLayers.find(row => row.clipId === "cl_ade")!;
    assert.deepEqual({ ...layer, order: 0 }, { clipId: "cl_ade", trackId: "tr_names", order: 0, kind: "media", label: "Ade", path, still: true,
      startFrame: 25, endFrame: 75, sourceInSec: 0, sourceSize: { width: 1280, height: 720 }, fit: "contain", matte: "source-alpha" });
    assert.deepEqual(pictureStackAtFrame(result.effectRender!, 40).map(row => row.clipId), ["cl_plate", "cl_ade"], "the words draw over the track below");
  });

  it("text on the lowest Picture track is held over black and is never a slate (R-2, R-3)", () => {
    const timeline = names([], [text("cl_title", 0, 50, "The Names\nA film"), plate("cl_plate", 50, 50)]);
    const result = planOf(plan(timeline));
    assert.deepEqual(result.items, [{ type: "black", durationSec: 2 }, { type: "black", durationSec: 2 }]);
    assert.deepEqual(result.overlays, [
      { path: kept("The Names\nA film"), startSec: 0, endSec: 2, still: true },
      { path: "artifacts/plate.png", startSec: 2, endSec: 4, still: true },
    ]);
    const layer = result.effectRender!.pictureLayers.find(row => row.clipId === "cl_title")!;
    assert.equal(layer.kind, "media"); assert.equal(layer.label, "The Names"); assert.equal(layer.trackId, "tr_picture");
  });

  it("a text clip on the lowest Picture track is not a gap", () => {
    const timeline = names([], [text("cl_title", 0, 50, "The Names"), plate("cl_plate", 50, 50)]);
    const resolved = resolvePictureTimeline(bare(), { status: "ready", timeline }, artifacts);
    assert.equal(resolved.gaps, 0);
    assert.equal(resolved.uncoveredSec, 0);
    assert.equal(resolved.entries[0]!.text, true);
  });

  it("four names on an upper track come in and go out on the frames their pictures held", () => {
    const four = [text("cl_ade", 0, 50, "Ade"), text("cl_ife", 60, 50, "Ife"), text("cl_kemi", 120, 50, "Kemi"), text("cl_tolu", 180, 50, "Tolu")];
    const result = planOf(plan(names(four)));
    assert.deepEqual(result.overlays.filter(overlay => isKept(overlay.path)).map(overlay => [overlay.path, overlay.startSec, overlay.endSec]),
      [[kept("Ade"), 0, 2], [kept("Ife"), 2.4, 4.4], [kept("Kemi"), 4.8, 6.8], [kept("Tolu"), 7.2, 9.2]]);
    const showing = (frame: number) => pictureStackAtFrame(result.effectRender!, frame).map(row => row.clipId).filter(id => id !== "cl_plate");
    for (const clip of four) {
      assert.deepEqual(showing(clip.startFrame), [clip.id], `${clip.id} comes in on frame ${clip.startFrame}`);
      assert.deepEqual(showing(clip.startFrame + clip.durationFrames - 1), [clip.id], `${clip.id} holds to its last frame`);
      assert.deepEqual(showing(clip.startFrame + clip.durationFrames), [], `${clip.id} goes out on frame ${clip.startFrame + clip.durationFrames}`);
    }
    assert.equal(new Set(["Ade", "Ife", "Kemi", "Tolu"].map(words => kept(words))).size, 4, "four words, four pictures");
  });

  it("the name follows the preset's frame, so the Viewer and an export at its size name one picture (§2.3)", () => {
    const timeline = names([text("cl_ade", 0, 50, "Ade")]);
    const named = (preset: ExportPreset) => {
      const layer = planOf(plan(timeline, preset)).effectRender!.pictureLayers.find(row => row.clipId === "cl_ade")!;
      return { path: layer.path, size: layer.sourceSize };
    };
    assert.deepEqual(named("review-cut"), { path: kept("Ade", 1280, 720), size: { width: 1280, height: 720 } });
    assert.deepEqual(named("master"), { path: kept("Ade", 1920, 1080), size: { width: 1920, height: 1080 } });
    assert.deepEqual(named("vertical-master"), { path: kept("Ade", 1080, 1920), size: { width: 1080, height: 1920 } });
    assert.deepEqual(named("social-excerpt"), named("vertical-master"), "both portrait presets are one frame, so one picture");
    assert.notEqual(named("review-cut").path, named("master").path);
  });

  it("plain text alone sends the film through the compositor", () => {
    const without = names([]);
    const withText = names([text("cl_ade", 0, 50, "Ade")]);
    assert.equal(timelineUsesCompositor(without), false);
    assert.equal(planOf(plan(without)).effectRender, undefined, "a plain cut keeps the plan it always exported");
    assert.equal(timelineUsesCompositor(withText), true);
    assert.ok(planOf(plan(withText)).effectRender, "no fade, blend or effect, and still the compositor draws it");
    assert.equal(timelineUsesCompositor(names([], [text("cl_title", 0, 50, "Title")])), true, "on the lowest track too");
  });

  it("a fade, a blend and an opacity ride a text clip as they ride a still (R-15, R-16)", () => {
    const dressed: Array<TimelineClip["id"]> = ["cl_ade", "cl_still"];
    const timeline = applyTimelineCommands(names([text("cl_ade", 0, 100, "Ade"), plate("cl_still", 100, 100)]),
      dressed.flatMap((clipId): TimelineClipCommand[] => [
        { kind: "picture-fade", clipId, inFrames: 12, outFrames: 20 },
        { kind: "picture-appearance", clipId, patch: { blendMode: "screen", opacity: 0.5 } },
      ]), { effectAuthority: "human" });
    const layers = planOf(plan(timeline)).effectRender!.pictureLayers;
    const dressing = (clipId: string) => {
      const layer = layers.find(row => row.clipId === clipId)!;
      const local = (edge: typeof layer.fadeIn) => edge && { ...edge, startFrame: edge.startFrame - layer.startFrame };
      return { fadeIn: local(layer.fadeIn), fadeOut: local(layer.fadeOut), blendMode: layer.blendMode, opacity: layer.opacity,
        still: layer.still, fit: layer.fit, matte: layer.matte };
    };
    assert.deepEqual(dressing("cl_ade"), dressing("cl_still"));
    assert.deepEqual(dressing("cl_ade").fadeOut, { startFrame: 80, durationFrames: 20 });
    assert.equal(dressing("cl_ade").blendMode, "screen"); assert.equal(dressing("cl_ade").opacity, 0.5);
  });

  it("a typeface that refuses is the plan's refusal, by name, and no slate stands in (R-3, R-21)", () => {
    assert.deepEqual(plan(bold(names([text("cl_ade", 0, 50, "Ade")]), "cl_ade")), { ok: false, reason: "Ade on Names: Bangers has no bold" });
    assert.deepEqual(plan(bold(names([], [text("cl_title", 0, 50, "Title")]), "cl_title")), { ok: false, reason: "Title on Picture: Bangers has no bold" });
  });

  it("text on a sound track is refused in its own words, not as a shot (R-2)", () => {
    const timeline = names([]);
    const sound: ProductionTimeline = { ...timeline, tracks: [...timeline.tracks,
      { id: "tr_music", kind: "music", name: "Music", order: 9, muted: false, clips: [text("cl_ade", 0, 50, "Ade")] }] };
    assert.deepEqual(plan(sound), { ok: false, reason: "Ade on Music is text; text lives on a Picture track" });
  });

  it("a moving text clip names its picture at twice the frame, and a crossfaded one carries the blend's windows (R-17)", () => {
    const moved = author(names([text("cl_ade", 0, 50, "Ade"), text("cl_ife", 60, 50, "Ife")]), [{ kind: "picture-motion", clipId: "cl_ade", motion: push }]);
    const result = planOf(plan(moved));
    const ade = layerOf(result, "cl_ade"), ife = layerOf(result, "cl_ife");
    assert.equal(ade.path, kept("Ade", 2560, 1440));
    assert.deepEqual(ade.sourceSize, { width: 2560, height: 1440 });
    assert.deepEqual(ade.motion, push);
    assert.deepEqual(result.overlays.filter(overlay => isKept(overlay.path)).map(overlay => overlay.path), [kept("Ade", 2560, 1440), kept("Ife")],
      "the overlay an export finds names the same picture");
    assert.equal(ife.path, kept("Ife"), "a still name beside it keeps its frame");
    assert.deepEqual(ife.sourceSize, { width: 1280, height: 720 });
    assert.equal(ife.motion, undefined);

    const crossed = author(names([text("cl_ade", 0, 50, "Ade"), text("cl_ife", 50, 50, "Ife")]),
      [{ kind: "transition-set", trackId: "tr_names", leftClipId: "cl_ade", rightClipId: "cl_ife", durationFrames: 12 }]);
    assert.deepEqual(crossed.transitions?.map(row => [row.leftSourceKey, row.rightSourceKey]), [[keyOf(crossed, "cl_ade"), keyOf(crossed, "cl_ife")]]);
    const blended = planOf(plan(crossed));
    const left = layerOf(blended, "cl_ade"), right = layerOf(blended, "cl_ife");
    assert.deepEqual([left.endFrame, left.fadeOut], [56, { startFrame: 44, durationFrames: 12 }]);
    assert.deepEqual([right.startFrame, right.fadeIn], [44, { startFrame: 44, durationFrames: 12 }]);
    assert.deepEqual([pictureTransitionWeight(left, 50), pictureTransitionWeight(right, 50)], [.5, .5]);
    assert.deepEqual([left.path, right.path], [kept("Ade"), kept("Ife")], "a blend reads each picture at its frame");
  });

  it("a moving title on the lowest Picture track is read from the doubled picture too, and its held overlay names the same one (R-17)", () => {
    // The base track reaches the picture by its own path, black under a held overlay, so it is asked on its own.
    const timeline = author(names([], [plate("cl_plate", 0, 50), text("cl_title", 50, 50, "Title")]), [{ kind: "picture-motion", clipId: "cl_title", motion: push }]);
    const result = planOf(plan(timeline));
    const title = layerOf(result, "cl_title");
    assert.equal(title.path, kept("Title", 2560, 1440));
    assert.deepEqual(title.sourceSize, { width: 2560, height: 1440 });
    assert.deepEqual(title.motion, push);
    assert.deepEqual(result.items, [{ type: "black", durationSec: 2 }, { type: "black", durationSec: 2 }], "black under the held overlays");
    assert.deepEqual(result.overlays.filter(overlay => isKept(overlay.path)), [{ path: kept("Title", 2560, 1440), startSec: 2, endSec: 4, still: true }]);
  });

  it("a moving clip's name follows the preset's frame, doubled, so the Viewer and an export at its size still name one picture", () => {
    const timeline = author(names([text("cl_ade", 0, 50, "Ade")]), [{ kind: "picture-motion", clipId: "cl_ade", motion: push }]);
    const named = (preset: ExportPreset) => {
      const layer = layerOf(planOf(plan(timeline, preset)), "cl_ade");
      return { path: layer.path, size: layer.sourceSize };
    };
    assert.deepEqual(named("review-cut"), { path: kept("Ade", 2560, 1440), size: { width: 2560, height: 1440 } });
    assert.deepEqual(named("master"), { path: kept("Ade", 3840, 2160), size: { width: 3840, height: 2160 } });
    assert.deepEqual(named("vertical-master"), { path: kept("Ade", 2160, 3840), size: { width: 2160, height: 3840 } });
    assert.deepEqual(named("social-excerpt"), named("vertical-master"), "both portrait presets are one frame, so one picture");
  });

  it("a crossfade between a text clip and an image on the lowest Picture track plans, and neither becomes a slate", () => {
    const timeline = author(names([], [plate("cl_plate", 0, 50), text("cl_title", 50, 50, "Title")]),
      [{ kind: "transition-set", trackId: "tr_picture", leftClipId: "cl_plate", rightClipId: "cl_title", durationFrames: 12 }]);
    assert.deepEqual(timeline.transitions?.map(row => [row.leftSourceKey, row.rightSourceKey]), [[`artifact/${PLATE}`, keyOf(timeline, "cl_title")]]);
    const result = planOf(plan(timeline));
    assert.deepEqual(result.items, [{ type: "black", durationSec: 2 }, { type: "black", durationSec: 2 }], "black under the held overlays");
    assert.deepEqual(result.overlays, [
      { path: "artifacts/plate.png", startSec: 0, endSec: 2, still: true },
      { path: kept("Title"), startSec: 2, endSec: 4, still: true },
    ]);
    const plateLayer = layerOf(result, "cl_plate"), title = layerOf(result, "cl_title");
    assert.deepEqual([plateLayer.kind, plateLayer.endFrame, plateLayer.fadeOut], ["media", 56, { startFrame: 44, durationFrames: 12 }]);
    assert.deepEqual([title.kind, title.startFrame, title.fadeIn], ["media", 44, { startFrame: 44, durationFrames: 12 }]);
    assert.equal(title.path, kept("Title"));
  });

  it("a moving title is read at its own size: the export's scale is no enlargement", () => {
    const timeline = author(names([text("cl_ade", 0, 50, "Ade")]), [
      { kind: "picture-motion", clipId: "cl_ade", motion: push }, { kind: "picture-motion", clipId: "cl_plate", motion: push }]);
    const result = planOf(plan(timeline));
    // The effect host measures every picture before the graph is built: a 640 by 360 plate, say.
    for (const layer of result.effectRender!.pictureLayers) if (layer.clipId === "cl_plate") layer.sourceSize = { width: 640, height: 360 };
    const args = buildFfmpegArgs(result, "/world", "/film.mp4", "/font.ttf", []);
    const inputs = args.flatMap((arg, at) => args[at - 1] === "-i" && !arg.startsWith("color=") ? [arg] : []);
    assert.deepEqual(inputs, ["/world/artifacts/plate.png", `/world/${kept("Ade", 2560, 1440)}`]);
    const graph = args[args.indexOf("-filter_complex") + 1]!.split(";");
    const reads = (input: number) => graph.find(filter => filter.startsWith(`[${input}:v]`)) ?? "";
    // Input 0 is the black ground, the plate 1 and the title 2. Each is scaled to twice the frame's
    // contain rectangle; for the title that is its own size, so nothing is enlarged.
    assert.match(reads(1), /^\[1:v\]format=gbrap,scale=2560:1440:flags=bicubic,setsar=1,zoompan=.*:s=1280x720:/);
    assert.match(reads(2), /^\[2:v\]format=gbrap,scale=2560:1440:flags=bicubic,setsar=1,zoompan=.*:s=1280x720:/);
  });

  it("a subtitle choice changes no text entry (§3.2)", () => {
    const timeline = applyTimelineCommands(names([text("cl_ade", 0, 50, "Ade")], [text("cl_title", 0, 100, "Title")]), [
      { kind: "add-subtitle-track", trackId: "tr_en", name: "English", language: "en" },
      { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_one", text: "Ade speaks", startFrame: 10, endFrame: 40 } },
    ]);
    const picture = (result: RenderPlan) => ({ items: result.items, overlays: result.overlays, layers: result.effectRender!.pictureLayers });
    const none = picture(planOf(plan(timeline)));
    assert.deepEqual(picture(planOf(plan(timeline, "review-cut", { trackId: "tr_en", mode: "burn-in" }))), none);
    assert.deepEqual(picture(planOf(plan(timeline, "review-cut", { trackId: "tr_en", mode: "sidecar", sidecar: "vtt" }))), none);
    assert.equal(none.overlays.filter(overlay => isKept(overlay.path)).length, 2);
  });

  it("a muted Picture track hides its text, lowest or upper, and never asks its typeface (§3.2)", () => {
    // A bold look Geist cannot draw: had the plan asked the typeface, it would have refused.
    const mute = (timeline: ProductionTimeline, trackId: string): ProductionTimeline =>
      ({ ...timeline, tracks: timeline.tracks.map(track => track.id === trackId ? { ...track, muted: true } : track) });
    const upper = planOf(plan(mute(bold(names([text("cl_ade", 0, 50, "Ade")]), "cl_ade"), "tr_names")));
    assert.deepEqual(upper.overlays, [{ path: "artifacts/plate.png", startSec: 0, endSec: 10, still: true }]);
    assert.equal(upper.effectRender!.pictureLayers.some(row => row.clipId === "cl_ade"), false);
    const lowest = planOf(plan(mute(bold(names([], [text("cl_title", 0, 50, "Title")]), "cl_title"), "tr_picture")));
    assert.deepEqual(lowest.items, [{ type: "black", durationSec: 2 }]);
    assert.deepEqual(lowest.overlays, []);
    assert.equal(lowest.totalSec, 2, "the hidden words keep their time");
  });
});

describe("a film at another speed or backwards (SPEC-037 R-40, R-41)", () => {
  const value = production({ cut: { audio: [], overlays: [] } });
  const placed = (trackId: "tr_picture" | "tr_over") => applyTimelineCommands(seedEmptyPictureTimeline(value), [
    ...(trackId === "tr_over" ? [{ kind: "add-track" as const, trackId, trackKind: "picture" as const, name: "Over" }] : []),
    { kind: "place", trackId, clip: { id: "cl_insert", startFrame: 0, durationFrames: 50, sourceInFrames: 25, source: { kind: "artifact", artifactId: INSERT, label: "Insert" } } },
  ]);
  const planFor = (timeline: ProductionTimeline, list: RenderArtifact[] = artifacts) =>
    planOf(buildRenderPlan({ production: value, artifacts: list, timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" }));

  for (const trackId of ["tr_picture", "tr_over"] as const) {
    it(`a re-timed, reversed film on ${trackId} is one compositor layer at its speed, from the same source second, with no sound`, () => {
      const plain = planFor(placed(trackId));
      assert.equal(plain.effectRender, undefined, "a film at its own speed needs no compositor");
      assert.deepEqual(plain.audio.map(item => [item.clipId, item.sourceInSec, item.endSec]), [["cl_insert", 1, 2]]);
      const timeline = applyTimelineCommands(placed(trackId), [{ kind: "set-clip-speed", clipId: "cl_insert", speed: .5 }, { kind: "set-clip-reverse", clipId: "cl_insert", reverse: true }]);
      const plan = planFor(timeline), layer = plan.effectRender!.pictureLayers.find(row => row.clipId === "cl_insert")!;
      // Two seconds of source from one second in, now four seconds on screen.
      assert.deepEqual([layer.startFrame, layer.endFrame, layer.sourceInSec, layer.speed, layer.reverse], [0, 100, 1, .5, true]);
      assert.equal(plan.totalSec, 4);
      assert.deepEqual(plan.audio, [], "sound slowed and turned round is not the clip's sound");
      // Unmeasured, it is not named as sound left out either: there is none to leave out.
      assert.equal(planFor(timeline, artifacts.map(row => row.id === INSERT ? { id: row.id, file: row.file, kind: row.kind } : row)).unmeasuredAudio, undefined);
      // Back at its own speed and forwards, the sound is back: the record's `audio` was never touched.
      const back = applyTimelineCommands(timeline, [{ kind: "set-clip-speed", clipId: "cl_insert", speed: 1 }, { kind: "set-clip-reverse", clipId: "cl_insert", reverse: false }]);
      assert.deepEqual(planFor(back).audio.map(item => [item.clipId, item.sourceInSec, item.endSec]), [["cl_insert", 1, 2]]);
    });
  }
});
