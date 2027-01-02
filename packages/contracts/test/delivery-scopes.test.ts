import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkDialogueExport } from "./dialogue-export.js";
import { checkFilmMix, mixCues, mixShots } from "./film-mix.js";
import { supperScene } from "./supper-scene.js";
import {
  applyTimelineCommands,
  ArtifactSidecarSchema,
  AudioTranscriptComparisonSchema,
  buildAnimaticPreview,
  draftSlateFrame,
  basePictureTrack,
  genericEditorRequestRefusal,
  ProductionTimelineSchema,
  redoTimelineHistory,
  captureAnimaticRange,
  drawingRehearsal,
  returnSlotClip,
  sceneDialogueGuides,
  sceneScore,
  sceneSoundBoard,
  scoreClock,
  soundBoardRead,
  calculateDialogueTiming,
  performanceClipFrames,
  secondsToFrames,
  dialogueSlots,
  planPictureCut,
  sceneFootageIssue,
  finalSceneForReview,
  episodeAnimaticProgress,
  filmReviewEvidence,
  filmReadingPlan,
  screenplayEntryShots,
  filmDraftReason,
  FilmDeliveryReviewSchema,
  filmDeliveryOptions,
  ulid,
  animaticContinuity,
  animaticDecision,
  sha256Hex,
  STAGE_CAMERA_EVALUATOR_VERSION,
  stageSourceFingerprintInput,
  matchesAnimatic,
  sceneMaterial,
  animaticPictureChanges,
  animaticScriptChanges,
  animaticSoundChanges,
  directTake,
  dialogueRequestIssue,
  happyWanEstimate,
  takeSizes,
  takeInputs,
  castCompositionMatches,
  compositionReview,
  returnConforms, returnPictureEdits, returnWindows, sourceLengthFramesFor, undoTimelineHistory,
  type WorldBundle,
  suggestTakeGroups,
  takeTiming,
  resolvePictureTimeline,
  AudioQcReportSchema,
  audioAtSec,
  buildFfmpegArgs,
  buildRenderPlan,
  buildVideoPublicationPlan,
  ClientMessageSchema,
  CUT_RANGE_NEEDS_TIMELINE,
  cutEndFrame,
  DEFAULT_MIX,
  defaultEffectClip,
  VideoPublicationRequestSchema,
  cueAtSec,
  episodePictureClips,
  episodeTimelineRange,
  serializeTimedText,
  pictureAtSec,
  pictureWindows,
  PerformanceRecordSchema,
  DialogueTimingIntentSchema,
  seedEmptyPictureTimeline,
  seedSpinePictureTimeline,
  seedStoryPictureTimeline,
  spineTimelineFingerprint,
  textLabel,
  timelineSourceFingerprint,
  windowPlan,
  type Episode,
  type ProductionBundle,
  type ProductionSpine,
  type RenderArtifact,
  type RenderPlan,
  type Scene,
  type TextLook,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineState,
  type VideoPublicationRequest,
} from "../src/index.js";

describe("video publication scope parity (SPEC-048)", () => {
  const request = (revision: number | null): VideoPublicationRequest => ({
    productionId: "bell-watch", id: "urn:uuid:12345678-1234-1234-1234-123456789012", title: "Bell Watch", edition: "1", language: "en",
    preset: "review-cut", timelineRevision: revision, scope: { kind: "episode", episodeId: "ep_two" },
    textTracks: [{ trackId: "tr_en", kind: "captions", label: "English CC", default: true },
      { trackId: "tr_fr", kind: "subtitles", label: "French", default: false }],
  });

  it("rebases and clips each selected track exactly like the episode RenderPlan", () => {
    const value = production();
    const timeline = applyTimelineCommands(seedStoryPictureTimeline(value), [
      { kind: "set-track", trackId: "tr_picture", muted: true },
      { kind: "add-subtitle-track", trackId: "tr_en", name: "English", language: "en" },
      { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_cross", text: "Across the cut", startFrame: 75, endFrame: 125 } },
      { kind: "add-subtitle-track", trackId: "tr_fr", name: "French", language: "fr" },
      { kind: "add-cue", trackId: "tr_fr", cue: { id: "cu_end", text: "Fin", startFrame: 225, endFrame: 300 } },
    ]);
    const input = { production: value, artifacts, timeline: { status: "ready" as const, timeline } };
    const settings = request(timeline.revision);
    const { plan } = ok(buildVideoPublicationPlan(input, settings));
    assert.equal(plan.render.totalSec, 6);
    assert.equal(plan.render.subtitles, null);
    assert.equal(plan.render.burnIn, undefined);
    assert.deepEqual(plan.media, [], "intentional blank picture needs no source media");
    for (const [index, track] of settings.textTracks.entries()) {
      const expected = ok(buildRenderPlan({ ...input, scope: settings.scope, preset: settings.preset,
        subtitles: { trackId: track.trackId, mode: "sidecar", sidecar: "vtt" } })).plan.subtitles!;
      assert.deepEqual(plan.textTracks[index]!.cues, expected.cues);
    }
    assert.equal(plan.textTracks[0]!.cues[0]!.startSec, 0);
    assert.equal(plan.textTracks[1]!.cues[0]!.endSec, 6);
  });

  it("refuses gaps representing missing footage, unknown sound, stale revisions and legacy captions", () => {
    const value = production(), timeline = seedStoryPictureTimeline(value);
    const input = { production: value, artifacts, timeline: { status: "ready" as const, timeline } };
    const settings = { ...request(timeline.revision), textTracks: [] };
    let result = buildVideoPublicationPlan(input, settings);
    assert.ok(!result.ok); assert.match(result.reason, /Missing picture/);
    timeline.tracks[0]!.clips = timeline.tracks[0]!.clips.filter(clip => clip.id === "cl_sh-3");
    delete value.takeMediaInfo[TAKE_C];
    result = buildVideoPublicationPlan(input, settings);
    assert.ok(!result.ok); assert.match(result.reason, /Unmeasured audio/);
    result = buildVideoPublicationPlan(input, { ...settings, timelineRevision: 999 });
    assert.ok(!result.ok); assert.match(result.reason, /revision changed/);
    // A saved timeline's absent state must not drop a requested caption choice on the
    // legacy episode branch, even when the legacy movie itself resolves successfully.
    value.episodes[1]!.scenes = ["sc_b"];
    value.scenes[1] = scene("sc_b", 2, [{ id: "sh_3" }]);
    result = buildVideoPublicationPlan({ ...input, timeline: { status: "absent" } }, request(null));
    assert.ok(!result.ok); assert.match(result.reason, /saved timeline/);
  });

  it("rejects duplicate track choices and more than one default before capture", () => {
    const settings = request(1);
    assert.equal(VideoPublicationRequestSchema.safeParse({ ...settings, textTracks: [settings.textTracks[0], settings.textTracks[0]] }).success, false);
    assert.equal(VideoPublicationRequestSchema.safeParse({ ...settings, textTracks: settings.textTracks.map(track => ({ ...track, default: true })) }).success, false);
  });

  it("refuses leading and internal blank lines that would terminate a WebVTT cue", () => {
    const value = production();
    for (const text of ["\nHello", " \t\nHello", "Hello\n\nWorld", "Hello\n \nWorld", "Hello\0"]) {
      const timeline = applyTimelineCommands(seedStoryPictureTimeline(value), [
        { kind: "set-track", trackId: "tr_picture", muted: true },
        { kind: "add-subtitle-track", trackId: "tr_en", name: "English", language: "en" },
        { kind: "add-cue", trackId: "tr_en", cue: { id: "cu_invalid", text, startFrame: 100, endFrame: 125 } },
      ]);
      const settings = request(timeline.revision);
      settings.textTracks = [settings.textTracks[0]!];
      const result = buildVideoPublicationPlan({ production: value, artifacts, timeline: { status: "ready", timeline } }, settings);
      assert.ok(!result.ok); assert.match(result.reason, /blank line or unsupported control/);
    }
  });

  // The publication compiler has no effect host, and a kept text picture is a cache rather than
  // captured media, so a cut with text is refused before capture, by name, and not part-way through.
  const look: TextLook = { typeface: "geist", weight: "regular", italic: false, size: 0.08, tracking: 0, leading: 1.2, capitals: false, align: "center",
    x: 0.5, y: 0.5, room: 0.8, fill: { kind: "solid", color: "#ffffff" } };
  const words = (id: `cl_${string}`, startFrame: number, text: string): TimelineClip =>
    ({ id, startFrame, durationFrames: 50, sourceInFrames: 0, source: { kind: "text", label: textLabel(text), text, look } });
  const still = (id: `cl_${string}`, startFrame: number): TimelineClip =>
    ({ id, startFrame, durationFrames: 100, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } });
  const whole = (timeline: { revision: number }): VideoPublicationRequest => ({ ...request(timeline.revision), scope: { kind: "production" }, textTracks: [] });

  it("a cut holding text is refused for video publication by name", () => {
    const value = production();
    const refusal = { ok: false, reason: "Text cannot be published as a video yet. Export the cut instead." };
    const upper = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: still("cl_plate", 0) },
      { kind: "add-track", trackId: "tr_names", trackKind: "picture", name: "Names" },
      { kind: "place", trackId: "tr_names", clip: words("cl_ade", 25, "Ade") },
    ]);
    assert.deepEqual(buildVideoPublicationPlan({ production: value, artifacts, timeline: { status: "ready", timeline: upper } }, whole(upper)), refusal);
    const lowest = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: words("cl_title", 0, "Bell Watch") },
      { kind: "place", trackId: "tr_picture", clip: still("cl_plate", 50) },
    ]);
    assert.deepEqual(buildVideoPublicationPlan({ production: value, artifacts, timeline: { status: "ready", timeline: lowest } }, whole(lowest)), refusal);
  });

  // A hidden track draws nothing, and an episode's plan is cut to the episode, so neither film shows
  // the words. Both still go through the compositor, which reads every text clip in the cut, and the
  // compiler would fail on it after capture with an internal error rather than this refusal.
  it("text the film does not show, hidden or in another episode, is refused by name too", () => {
    const value = production();
    const refusal = { ok: false, reason: "Text cannot be published as a video yet. Export the cut instead." };
    const publish = (timeline: ReturnType<typeof applyTimelineCommands>, settings = whole(timeline)) =>
      buildVideoPublicationPlan({ production: value, artifacts, timeline: { status: "ready", timeline } }, settings);
    const upper = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: still("cl_plate", 0) },
      { kind: "add-track", trackId: "tr_names", trackKind: "picture", name: "Names" },
      { kind: "place", trackId: "tr_names", clip: words("cl_ade", 25, "Ade") },
      { kind: "set-track", trackId: "tr_names", muted: true },
    ]);
    assert.deepEqual(publish(upper), refusal, "on a hidden track of its own");
    const lowest = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: words("cl_title", 0, "Bell Watch") },
      { kind: "add-track", trackId: "tr_upper", trackKind: "picture", name: "Upper" },
      { kind: "place", trackId: "tr_upper", clip: still("cl_plate", 0) },
      { kind: "set-track", trackId: "tr_picture", muted: true },
    ]);
    assert.deepEqual(publish(lowest), refusal, "on the lowest track, hidden under a still that shows");

    const seeded = applyTimelineCommands(seedStoryPictureTimeline(value), [{ kind: "set-track", trackId: "tr_picture", muted: true }]);
    const two = episodeTimelineRange(value, seeded, "ep_two");
    assert.ok(two.ok, two.ok ? undefined : two.reason);
    const story = applyTimelineCommands(seeded, [
      { kind: "add-track", trackId: "tr_names", trackKind: "picture", name: "Names" },
      { kind: "place", trackId: "tr_names", clip: words("cl_ade", two.startFrame + 10, "Ade") },
    ]);
    const episode = (timeline: { revision: number }, episodeId: string): VideoPublicationRequest => ({ ...whole(timeline), scope: { kind: "episode", episodeId } });
    assert.deepEqual(publish(story, episode(story, "ep_two")), refusal, "in the episode");
    assert.deepEqual(publish(story, episode(story, "ep_one")), refusal, "in another episode");
    // Without the words, episode one plans as it did, with nothing for the compositor to do.
    const { plan } = ok(publish(seeded, episode(seeded, "ep_one")));
    assert.equal(plan.render.effectRender, undefined);
  });

  it("a cut with no text plans for publication as it did", () => {
    const value = production();
    const timeline = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: still("cl_plate", 0) },
      { kind: "add-track", trackId: "tr_upper", trackKind: "picture", name: "Upper" },
      { kind: "place", trackId: "tr_upper", clip: still("cl_upper", 25) },
    ]);
    const input = { production: value, artifacts, timeline: { status: "ready" as const, timeline } };
    const { plan } = ok(buildVideoPublicationPlan(input, whole(timeline)));
    assert.deepEqual(plan.render, ok(buildRenderPlan({ ...input, scope: { kind: "production" }, preset: "review-cut" })).plan);
    assert.deepEqual(plan.media, ["artifacts/plate.png"]);
    assert.equal(plan.render.effectRender, undefined);
  });
});

/**
 * Every visible track in production, episode and music-timed delivery (SPEC-037 R-32..R-34,
 * SPEC-038 R-3, R-30..R-36; issue #682): one timeline fixture reaches all three scopes through
 * one plan, an episode is that plan windowed to a validated contiguous range, and a music-timed
 * production's first assembly is its anchors plus the master as a Music clip.
 */

const AT = "2026-09-02T10:00:00Z";
const TAKE_A = "tk_01J8E0000000000000000000T1";
const TAKE_C = "tk_01J8E0000000000000000000T3";
const SONG = "ar_01J8G0000000000000000000A6";
const BELLS = "ar_01J8G0000000000000000000A3";
const PLATE = "ar_01J8G0000000000000000000A1";

const artifacts: RenderArtifact[] = [
  { id: PLATE, file: "plate.png", kind: "image" },
  { id: BELLS, file: "bells.wav", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 20 } },
  { id: SONG, file: "song.mp3", kind: "audio", mediaInfo: { hasAudio: true, durationSec: 12 } },
];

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

function episode(id: string, order: number, scenes: string[]): Episode {
  return { id, version: 1, order, title: id.replace(/^ep_/, ""), scenes };
}

function take(id: string, shotId: string) {
  return {
    id,
    jobId: "jb_01J8E0000000000000000000J1",
    coversShots: [shotId],
    kind: "clip" as const,
    provider: "fal",
    model: "seedance-2.0",
    provenance: { canonRevision: 1, sheets: {} },
    prompt: "a shot",
    references: [],
    params: {},
    cost: { estimatedMicroUsd: 1000, actualMicroUsd: null },
    dispatchedAt: AT,
    media: "clip.mp4",
  };
}

/** Two scenes in two episodes: sc_a (sh_1 2s, sh_2 1.5s) and sc_b (sh_3 4s, sh_4 2s) at 25 fps. */
function production(over: Partial<ProductionBundle> = {}): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "bell-watch", format: "video", medium: "video", kind: "microdrama", title: "Bell Watch", status: "in-progress", frameRate: 25, failureModes: [], created: AT, updated: AT },
    story: null,
    season: null,
    routing: null,
    treatment: null,
    chapters: [],
    scenes: [
      scene("sc_a", 1, [{ id: "sh_1", durationSec: 2 }, { id: "sh_2", durationSec: 1.5 }]),
      scene("sc_b", 2, [{ id: "sh_3" }, { id: "sh_4", durationSec: 2 }]),
    ],
    sceneFiles: {},
    episodes: [episode("ep_one", 1, ["sc_a"]), episode("ep_two", 2, ["sc_b"])],
    episodeFiles: {},
    takes: [take(TAKE_A, "sh_1"), take(TAKE_C, "sh_3")],
    reviews: [],
    selections: { sh_1: { acceptedTakeId: TAKE_A, trimInSec: 0 }, sh_3: { acceptedTakeId: TAKE_C, trimInSec: 0 } },
    spine: null,
    cut: { audio: [], overlays: [] },
    editorRequests: [],
    takeMediaInfo: {
      [TAKE_A]: { sourceHash: `sha256:${"a".repeat(64)}`, mediaInfo: { durationSec: 3, hasAudio: true }, probedAt: AT },
      [TAKE_C]: { sourceHash: `sha256:${"c".repeat(64)}`, mediaInfo: { durationSec: 6, hasAudio: true }, probedAt: AT },
    },
    ...over,
  };
}

it("offers screenplay entry only on unambiguous film and episode shots (#3818)", () => {
  const page = scene("sc_a", 1, [{ id: "sh_1" }, { id: "sh_2" }]);
  const film = production({ scenes: [page] });
  assert.deepEqual(screenplayEntryShots(film, page), page.shots);
  for (const kind of ["interactive", "visual-novel", "music-video", "stills"]) {
    assert.deepEqual(screenplayEntryShots({ ...film, meta: { ...film.meta, kind } }, page), []);
  }
  const first = page.shots[0]!;
  assert.deepEqual(screenplayEntryShots(film, { ...page, shots: [first, first] }), []);
  for (const kind of [" Dialogue ", "VO"]) {
    first.audio = { kind, line: "Look up." };
    assert.deepEqual(screenplayEntryShots(film, page), [], "preserve spoken words in Read");
  }
  first.audio = { kind: "sfx", line: "water on stones" };
  assert.deepEqual(screenplayEntryShots(film, page), page.shots, "effects are not spoken words");
  first.covers = [{ blockId: "blk_line-1", textDigest: "sha256:" + sha256Hex("Look up.") }];
  assert.deepEqual(screenplayEntryShots(film, page), [], "a new line must not inherit a missing block's links");
  const line = { kind: "action" as const, id: "blk_line-1", text: "Look up." };
  page.script = { blocks: [line] };
  assert.deepEqual(screenplayEntryShots(film, page), page.shots);
  page.script.blocks.push(line);
  assert.deepEqual(screenplayEntryShots(film, page), []);
});

it("locates an unlinked reply by dialogue order and never offers a recording for it (#3819)", () => {
  const page = scene("sc_a", 1, [{ id: "sh_1" }]);
  const value = production({ scenes: [page] });
  const speaker = { id: "ife", type: "character" as const };
  const line = { kind: "dialogue" as const, id: "blk_ask", text: "Wait.", speaker: speaker.id };
  page.script = { blocks: [line, { kind: "action", id: "blk_bell", text: "The bell rings." }, { ...line, id: "blk_reply" }] };
  page.shots[0]!.covers = [{ blockId: line.id, textDigest: "sha256:" + sha256Hex(line.text) }];
  const plan = () => filmReadingPlan(value, page, [speaker]);
  assert.deepEqual([...plan().unlinked], [["blk_reply", { number: 2, text: line.text }]]);
  assert.deepEqual([...plan().missing.keys()], ["sc_a/sh_1/blk_ask"]);
  assert.equal(filmReadingPlan({ ...value, meta: { ...value.meta, kind: "music-video" } }, page, [speaker]).unlinked.size, 0);
  page.script.blocks.push({ ...line, id: "blk_reply" });
  assert.equal(plan().unlinked.size, 0, "never navigate to a repeated block ID");
});

it("keeps a retake on one current angle and a first reading on its own occurrence (#3819)", () => {
  const page = scene("sc_a", 1, [{ id: "sh_1" }, { id: "sh_2" }]);
  const value = production({ scenes: [page] });
  const speaker = { id: "ife", type: "character" as const };
  const text = "It has.", textDigest = "sha256:" + sha256Hex(text);
  const blockId = "blk_answer";
  page.script = { blocks: [blockId, "blk_again"].map(id => ({ id, kind: "dialogue", speaker: speaker.id, text })) };
  const first = page.shots[0]!, second = page.shots[1]!;
  first.covers = [{ blockId, textDigest }, { blockId: "blk_again", textDigest }];
  second.covers = [{ blockId, textDigest }];
  const select = (shotId: string) => {
    const target = { productionId: value.meta.id, sceneId: page.id, sceneVersion: 1, shotId,
      speakerSheetId: speaker.id, authoredTextHash: textDigest, blockId };
    value.performanceReview.selections["sc_a/" + shotId + "/" + blockId] = {
      target, performanceId: "pf_" + ulid(), selectedAt: AT, selectedBy: "user",
    };
  };
  const plan = () => filmReadingPlan(value, page, [speaker]);
  select(second.id);
  assert.deepEqual([...plan().missing.keys()], ["sc_a/sh_1/blk_again"]);
  assert.deepEqual(plan().retakes.map(line => line.id), ["sc_a/sh_2/blk_answer"]);
  assert.deepEqual(filmReadingPlan(value, page, []).retakes, []);
  assert.deepEqual(filmReadingPlan({ ...value, meta: { ...value.meta, kind: "music-video" } }, page, [speaker]).retakes, []);
  first.covers.push({ blockId, textDigest });
  assert.deepEqual(plan().retakes, [], "ambiguous coverage");
  first.covers.pop();
  select(first.id);
  assert.deepEqual(plan().retakes, [], "two live selections need resolving");
  first.covers.shift();
  assert.deepEqual(plan().retakes.map(line => line.shotId), [second.id], "ignore a shot that no longer covers this block");
});

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.equal(result.ok, true, "reason" in result ? String((result as { reason?: string }).reason) : "");
  return result as Extract<T, { ok: true }>;
}

describe("one timeline, three delivery scopes (#682)", () => {
  const board = ArtifactSidecarSchema.parse({ id: PLATE, file: "drawing.png", kind: "image", created: AT,
    hash: "sha256:" + "d".repeat(64), origin: { by: "user" }, links: [] });

  it("checks declared positions at real picture cuts in edit order, leaving jumps and continuous footage alone (#3823)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 3 }]);
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    page.shots[1]!.whereabouts = { ends: "@ade by the door; @box on the table; @ife waiting." };
    page.shots[0]!.whereabouts = { opens: "@ade in the car; @box On the table.; @lamp off" };
    assert.deepEqual(animaticContinuity(value, range), [], "the opposite sides of the shots are unrelated");
    const slots = range.slots.map((slot, index) => ({
      ...range.slots[1 - index]!, startFrame: slot.startFrame, endFrame: slot.endFrame,
    }));
    const reversed = { ...range, slots };
    assert.deepEqual(animaticContinuity(value, reversed), [{ before: slots[0], after: slots[1],
      moved: [{ sheet: "ade", ends: "by the door", opens: "in the car" }] }]);
    page.shots[0]!.whereabouts.jump = true;
    assert.deepEqual(animaticContinuity(value, reversed), []);
    delete page.shots[0]!.whereabouts.jump;
    const movie = slots.map((slot, i) => ({ ...slot, path: "single.mp4", still: false, sourceInSec: i * 3 }));
    assert.deepEqual(animaticContinuity(value, { ...range, slots: movie }), []);
    movie[1]!.sourceInSec += 1 / range.plan.frameRate;
    assert.equal(animaticContinuity(value, { ...range, slots: movie }).length, 1);
  });

  it("marks a draft only for an approved scene's slate in the selected delivery (#3828)", () => {
    const value = production();
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const render = (scope: RenderPlan["scope"], preset: RenderPlan["preset"] = "master") =>
      ok(buildRenderPlan({ production: value, timeline: value.timeline, artifacts: [board], scope, preset })).plan;
    const check = (startFrame: number, endFrame: number) =>
      draftSlateFrame(value, render({ kind: "range", startFrame, endFrame }));
    const entire = { kind: "production" } as const;
    assert.equal(draftSlateFrame(value, render(entire)), null, "legacy export with gaps");
    value.animaticApprovals = [{ format: 1, requestId: "01J8G0000000000000000000T1", productionId: value.meta.id,
      sceneId: "sc_b", revision: timeline.revision, sceneVersion: 1, approvedAt: AT, digest: `sha256:${"a".repeat(64)}`, snapshot: "{}", media: [] }];
    assert.equal(draftSlateFrame(value, render(entire, "review-cut")), 188);
    assert.equal(draftSlateFrame(value, render({ kind: "episode", episodeId: "ep_one" })), null);
    assert.equal(draftSlateFrame(value, render(entire)), 188);
    assert.equal(draftSlateFrame(value, render({ kind: "episode", episodeId: "ep_two" }, "vertical-master")), 188);
    assert.equal(check(187, 188), null);
    assert.equal(check(231, 232), 231);
    const clip = basePictureTrack(timeline)!.clips.at(-1)!;
    clip.startFrame += 12;
    assert.equal(check(188, 200), null, "the authored gap stays black");
    assert.equal(check(200, 201), 200);
    clip.source = { kind: "artifact", artifactId: PLATE, label: "Still" };
    assert.equal(draftSlateFrame(value, render(entire)), null, "a placed still is black under an image, never a slate");
  });

  it("keeps picture fades during drawing rehearsal and protects linked or reviewed footage (#3822)", () => {
    const value = production();
    const take = value.takes.find(item => item.id === TAKE_C)!;
    take.mediaHash = value.takeMediaInfo[TAKE_C]!.sourceHash;
    value.selections.sh_4 = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    const clip = basePictureTrack(timeline)!.clips[2]!;
    clip.fade = { inFrames: 12 };
    clip.audio = "mute";
    value.timeline = { status: "ready", timeline };
    const capture = () => ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const range = capture();
    const preview = () => drawingRehearsal(value, [board], range, clip.id);
    assert.match(preview()?.reason ?? "", /Choose a drawing/);
    value.selections.sh_3!.startFrameArtifactId = PLATE;
    value.selections.sh_4!.startFrameTakeId = TAKE_C;
    assert.match(preview()?.reason ?? "", /Another shot/);
    delete value.selections.sh_4!.startFrameTakeId;
    const next = value.takes[0]!;
    next.continuedFrom = TAKE_C;
    assert.match(preview()?.reason ?? "", /Another shot/);
    delete next.continuedFrom;
    take.continuedFrom = TAKE_A;
    assert.equal(preview(), null);
    delete take.continuedFrom;
    take.params.topviewDecision = {};
    assert.equal(preview(), null);
    delete take.params.topviewDecision;
    const plan = preview();
    assert.ok(plan?.command);
    assert.equal(returnSlotClip(timeline, "sh_3", clip.id, clip.durationFrames), null, "never retime a fade");
    const edited = applyTimelineCommands(timeline, [plan.command], { selections: [plan.change] });
    assert.deepEqual(edited.tracks, timeline.tracks);
    value.timeline.timeline = edited;
    value.selections.sh_3 = plan.change.after;
    const after = capture();
    assert.equal(after.slots[0]!.sourceId, PLATE);
    assert.deepEqual(after.plan.audio, range.plan.audio);
    assert.deepEqual(after.slots[1], range.slots[1]);
  });

  it("keeps only the chosen shot still in delivery, on its own clock, outside generation (#3828)", () => {
    const value = production();
    value.selections.sh_4 = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.takeMediaInfo[TAKE_C]!.mediaInfo.hasVideo = true;
    const timeline = seedStoryPictureTimeline(value);
    const clip = basePictureTrack(timeline)!.clips[3]!;
    value.timeline = { status: "ready", timeline };
    const capture = () => ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const render = (scope: RenderPlan["scope"]) => ok(buildRenderPlan({
      production: value, artifacts: [board], timeline: value.timeline, scope, preset: "master",
    })).plan;
    const episode = { kind: "episode" as const, episodeId: "ep_two" };
    const provisional = ok(animaticDecision(value, capture()));
    assert.equal(render(episode).items.at(-1)?.type, "slate");
    const keep = { kind: "choose-animatic-picture", clipId: clip.id, picture: "still", drawingId: PLATE, blockoutId: null } as const;
    assert.match(genericEditorRequestRefusal(timeline, [keep])!, /Animatic/);
    const saved = applyTimelineCommands(timeline, [keep]);
    value.timeline.timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(saved)));
    const still = basePictureTrack(saved)!.clips[3]!;
    const cut = resolvePictureTimeline(value, value.timeline, [board]);
    assert.equal(cut.covered, 3);
    assert.equal(cut.gaps, 1);
    assert.match(genericEditorRequestRefusal(timeline, [{ kind: "place", trackId: "tr_picture", clip: still }])!, /Animatic/);
    const range = capture();
    const { snapshot } = ok(animaticDecision(value, range));
    assert.equal(matchesAnimatic(provisional, snapshot), false);
    assert.deepEqual(animaticPictureChanges(provisional, range)?.map(change => change.after?.kind), ["Final still"]);
    assert.equal(sceneFootageIssue(value, range), null);
    assert.deepEqual(suggestTakeGroups(range), [], "existing footage and a final still need no generation");
    assert.equal(takeTiming(range, [clip.id]).ok, false);
    const path = "artifacts/drawing.png";
    assert.deepEqual(render(episode).overlays, [{ path, startSec: 4, endSec: 6, still: true }]);
    const single = { kind: "range" as const, startFrame: clip.startFrame, endFrame: clip.startFrame + 1 };
    assert.equal(pictureAtSec(render(single), 0)?.path, path);
    assert.equal(pictureAtSec(render({ kind: "production" }), clip.startFrame / 25)?.path, path);
    const approvalId = ulid();
    value.animaticApprovals = [{ format: 1, requestId: approvalId, productionId: value.meta.id, sceneId: range.sceneId,
      sceneVersion: range.sceneVersion, revision: saved.revision, approvedAt: AT, digest: "sha256:" + sha256Hex(snapshot),
      snapshot, media: [] }];
    const first = ok(finalSceneForReview(value, [board], range));
    assert.equal(first.reviewed, false);
    assert.deepEqual(filmReviewEvidence(value, [board], render(single)), { draftReviewFrame: clip.startFrame });
    value.finalSceneReviews = [{ format: 1, requestId: ulid(), productionId: value.meta.id, sceneId: range.sceneId,
      approvalId, digest: first.digest, by: "user", ts: AT, startFrame: range.startFrame, endFrame: range.endFrame }];
    assert.deepEqual(filmReviewEvidence(value, [board], render(single)), { finalReviewIds: [value.finalSceneReviews[0]!.requestId] });
    value.selections.sh_4.startFrameArtifactId = BELLS;
    assert.equal(render(episode).items.at(-1)?.type, "slate", "a new selection cannot inherit the choice");
    const changed = ok(captureAnimaticRange(value, [board, { ...board, id: BELLS }], "sc_b")).range;
    assert.match(sceneFootageIssue(value, changed)!.reason, /provisional/);
    value.selections.sh_4.startFrameArtifactId = PLATE;
    value.timeline.timeline = undoTimelineHistory(saved);
    assert.equal(render(episode).items.at(-1)?.type, "slate");
    assert.equal(matchesAnimatic(provisional, ok(animaticDecision(value, capture())).snapshot), true);
  });

  it("checks every frame of working footage against both the filed segment and the measured movie (#3828)", () => {
    const value = production();
    const fourth = take("tk_01J8E0000000000000000000T4", "sh_4");
    value.takes.push(fourth);
    value.selections.sh_4 = { acceptedTakeId: fourth.id, trimInSec: 0 };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const check = () => sceneFootageIssue(value, ok(captureAnimaticRange(value, [], "sc_b")).range);
    const info = value.takeMediaInfo[TAKE_C]!;
    assert.match(check()!.reason, /verified video/);
    info.mediaInfo.hasVideo = true;
    assert.equal(check()?.measure, fourth.id);
    value.takeMediaInfo[fourth.id] = structuredClone(info);
    assert.equal(check(), null, "another episode’s slate is outside this range");
    const pass = value.takes.find(item => item.id === TAKE_C)!;
    pass.mediaHash = "sha256:" + "a".repeat(64);
    assert.match(check()!.reason, /original video/);
    pass.mediaHash = info.sourceHash.slice(0, 15);
    const segment = { ...fourth, media: undefined, segment: { passTakeId: TAKE_C, inSec: 4, outSec: 6 } };
    value.takes[value.takes.indexOf(fourth)] = segment;
    assert.equal(check(), null, "an exact end and a matching legacy hash are valid");
    segment.segment.outSec -= 1 / 25;
    assert.equal(check()?.frame, 237, "another frame of the pass is outside the filed piece");
    segment.segment.outSec = 6;
    info.mediaInfo.durationSec = 6 - 1 / 25;
    assert.equal(check()?.frame, 237, "a segment cannot run past its file");
    info.mediaInfo.durationSec = 6;
    value.selections.sh_4!.trimInSec = 1 / 25;
    assert.equal(check()?.frame, 237);
    const clip = basePictureTrack(timeline)!.clips.at(-1)!;
    value.selections.sh_4!.trimInSec = 0;
    clip.sourceInFrames = 1;
    assert.equal(check()?.frame, 237);
    clip.sourceInFrames = 0;
    clip.speed = 2;
    assert.equal(check()?.frame, 213);
    clip.reverse = true;
    assert.equal(check()?.frame, 188, "the held tail plays first in reverse");
  });

  it("rehearses a current Stage blockout on the shot clock without filling a delivery gap (#3822)", () => {
    const value = production({ selections: {}, takes: [] });
    value.meta.aspect = "16:9";
    const page = value.scenes[1]!;
    assert.ok("shots" in page);
    const shot = page.shots[0]!;
    value.selections.sh_4 = { trimInSec: 0, startFrameArtifactId: PLATE };
    const movie = { ...board, id: BELLS, file: "blockout.mp4", kind: "video" as const, production: value.meta.id,
      origin: { by: "system" as const, producedBy: "stage:" + shot.id },
      mediaInfo: { durationSec: 4, hasAudio: true, frameRate: 30, width: 1280, height: 720 } };
    shot.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] };
    shot.staging.playblast = { artifactId: movie.id, version: 1, durationSec: 4, aspect: value.meta.aspect,
      evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, sourceFingerprint: sha256Hex(stageSourceFingerprintInput(page, shot, value.meta.aspect)) };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const input = { production: value, timeline: value.timeline, artifacts: [board, movie], preset: "review-cut" as const,
      scope: { kind: "episode" as const, episodeId: "ep_two" } };
    const capture = () => captureAnimaticRange(value, input.artifacts, page.id);
    const range = ok(capture()).range;
    assert.deepEqual(range.slots.map(s => [s.sourceId, s.still]), [[BELLS, false], [PLATE, true]]);
    assert.match(sceneFootageIssue(value, range)!.reason, /Stage blockout/);
    assert.match(sceneFootageIssue(value, { ...range, slots: range.slots.slice(1) })!.reason, /provisional drawing/);
    assert.ok(animaticDecision(value, range).ok);
    const world = { sheets: [], props: [], referenceKits: [], artifacts: input.artifacts } as unknown as WorldBundle;
    assert.throws(() => directTake(world, value, range, [range.slots[0]!.clipId], 720), /Stage blockout.*drawing/);
    const group = range.slots.map(slot => slot.clipId);
    const camera = () => directTake(world, value, ok(capture()).range, group, 720, undefined, group[0]);
    assert.throws(camera, /silent Stage blockout/, "the monitor can mute an audio track but a reference would send it");
    movie.mediaInfo.hasAudio = false;
    assert.deepEqual(camera().bindings.map(item => [item.role, item.shotId]), [["composition", "sh_4"], ["camera", "sh_3"]]);
    assert.throws(() => directTake(world, value, range, group, 720, undefined, group[1]), /Stage blockout/);
    movie.mediaInfo.hasAudio = true;
    assert.deepEqual(directTake(world, value, range, [range.slots[1]!.clipId], 720).bindings.map(b => b.path), ["artifacts/drawing.png"]);
    const plan = ok(buildAnimaticPreview(input)).plan;
    assert.equal(pictureAtSec(plan, 99 / 25)?.path, "artifacts/blockout.mp4");
    assert.equal(pictureAtSec(plan, 4)?.path, "artifacts/drawing.png");
    assert.deepEqual(plan.audio, []);
    const seek = ok(buildAnimaticPreview({ ...input, scope: { kind: "range", startFrame: 113, endFrame: 138 } })).plan;
    assert.ok(seek.items[0]?.type === "clip");
    assert.ok(Math.abs(seek.items[0].inSec! - 1) < 1e-9, JSON.stringify(seek.items[0]));
    assert.equal(ok(buildRenderPlan(input)).plan.items[0]?.type, "slate");
    const pin = shot.staging.playblast;
    for (const change of [{ version: 2 }, { durationSec: 3 }, { aspect: "1:1" }, { lens: "24mm" }, { sourceFingerprint: "0".repeat(64) }]) {
      shot.staging.playblast = { ...pin, ...change };
      assert.equal(capture().ok, false);
    }
    shot.staging.playblast = pin;
    shot.staging.keys[0]!.p[0]++;
    assert.equal(capture().ok, false, "same version, different camera");
    shot.staging.keys[0]!.p[0]--;
    const missing = captureAnimaticRange(value, [board], page.id);
    assert.ok(!missing.ok && missing.pictureGaps?.[0]?.repair.includes("Stage"));
    const clip = basePictureTrack(timeline)!.clips.find(item => item.id === range.slots[0]!.clipId)!;
    clip.sourceInFrames++;
    assert.equal(capture().ok, false, "never restart a trimmed shot");
    clip.sourceInFrames--;
    clip.durationFrames--;
    assert.equal(capture().ok, false, "never stretch the movie");
    clip.durationFrames++;
    assert.ok(capture().ok);
    assert.equal(captureAnimaticRange(value, [board, { ...movie, retiredAt: AT }], page.id).ok, false);
    assert.equal(captureAnimaticRange(value, [board, { ...movie, production: "elsewhere" }], page.id).ok, false);
    assert.equal(captureAnimaticRange(value, [board, { ...movie, origin: board.origin }], page.id).ok, false);
    assert.equal(captureAnimaticRange(value, [board, movie, { ...board, supersedes: movie.id }], page.id).ok, false);
    value.selections.sh_3 = { trimInSec: 0, acceptedTakeId: TAKE_A };
    assert.equal(capture().ok, false, "a vanished accepted clip stays visible as a fault");
    value.selections.sh_3 = { trimInSec: 0, startFrameArtifactId: null, startFrameTakeId: null };
    assert.equal(capture().ok, false, "clearing a drawing cannot select a movie");
    value.selections.sh_3 = { trimInSec: 0, startFrameArtifactId: PLATE };
    assert.equal(ok(capture()).range.slots[0]?.sourceId, PLATE, "preserve the selected drawing");
    const decision = () => ok(animaticDecision(value, ok(capture()).range));
    const drawing = decision();
    const choose = { kind: "choose-animatic-picture", clipId: clip.id, picture: "blockout", blockoutId: movie.id, drawingId: PLATE } as const;
    assert.match(genericEditorRequestRefusal(timeline, [choose])!, /Animatic/);
    const switched = applyTimelineCommands(timeline, [choose]);
    value.timeline.timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(switched)));
    assert.equal(ok(capture()).range.slots[0]?.sourceId, BELLS);
    assert.equal(matchesAnimatic(drawing, decision().snapshot), false);
    const selected = basePictureTrack(switched)!.clips.find(item => item.id === clip.id)!;
    assert.match(genericEditorRequestRefusal(timeline, [{ kind: "place", trackId: "tr_picture", clip: selected }])!, /Animatic/);
    value.selections.sh_3.startFrameArtifactId = null;
    assert.equal(ok(capture()).range.slots[0]?.sourceId, BELLS, "an explicit movie survives clearing the drawing");
    value.selections.sh_3.startFrameArtifactId = "ar_01J8G0000000000000000000ZW";
    assert.equal(capture().ok, false, "a missing selected drawing remains a fault");
    value.selections.sh_3.startFrameArtifactId = PLATE;
    value.timeline.timeline = undoTimelineHistory(switched);
    assert.ok(matchesAnimatic(drawing, decision().snapshot));
    value.timeline.timeline = redoTimelineHistory(value.timeline.timeline);
    assert.equal(ok(capture()).range.slots[0]?.sourceId, BELLS);
    shot.staging.version++;
    assert.equal(ok(capture()).range.slots[0]?.sourceId, PLATE, "stale movie falls back to the drawing");
    assert.throws(camera, /Stage blockout/, "the drawing fallback cannot silently become the new reference");
    shot.staging.version--;
    value.timeline.timeline = applyTimelineCommands(switched, [{ ...choose, picture: "drawing" }]);
    assert.ok(matchesAnimatic(drawing, decision().snapshot));
    assert.equal(value.selections.sh_3.startFrameArtifactId, PLATE);
  });

  it("delivers a trimmed one-frame insert, two overlapping voices and independent tails through either sound path (#3828)", () => {
    const shots = mixShots.map(([start, end], i) => ({ id: "sh_" + (i + 1), durationSec: (end - start) / 24 }));
    const takes = shots.map((shot, i) => take(TAKE_A.slice(0, -1) + (i + 1), shot.id));
    const value = production({ scenes: [scene("sc_a", 1, shots)], episodes: [], takes, selections: {} });
    value.meta.frameRate = 24;
    for (const [i, item] of takes.entries()) {
      value.selections[item.coversShots[0]!] = { acceptedTakeId: item.id, trimInSec: 3 / 24 };
      value.takeMediaInfo[item.id] = { sourceHash: board.hash, probedAt: AT,
        mediaInfo: { durationSec: shots[i]!.durationSec + 6 / 24, hasAudio: true, audioSampleRateHz: 48000 } };
    }
    const cut = seedStoryPictureTimeline(value);
    cut.mix = { ...cut.mix, speechFirst: false };
    const sources = mixCues.map(([name, kind, start, end], i) => {
      const id = PLATE.slice(0, -1) + (i + 1);
      cut.tracks.push({ id: `tr_${name}`, name, kind, order: i + 1, muted: false, clips: [{
        id: `cl_${name}`, startFrame: start, durationFrames: end - start, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: id, label: name },
      }] });
      return { ...board, id, file: name + ".wav", kind: "audio" as const,
        mediaInfo: { hasAudio: true, audioSampleRateHz: 48000, durationSec: (end - start) / 24 } };
    });
    const sound = (keep: boolean) => [
      ...cut.tracks[0]!.clips.map(clip => ({ kind: "set-clip-audio" as const, clipId: clip.id, audio: keep ? "keep" as const : "mute" as const })),
      ...cut.tracks.filter(track => track.kind === "dialogue").map(track => ({ kind: "set-track" as const, trackId: track.id, muted: keep })),
    ];
    const master = applyTimelineCommands(cut, sound(false));
    const takeSound = applyTimelineCommands(master, sound(true));
    const render = (timeline: typeof cut, catalog = sources) => buildRenderPlan({ production: value, artifacts: catalog,
      timeline: { status: "ready", timeline }, scope: { kind: "production" }, preset: "review-cut" });
    const a = ok(render(master)).plan, b = ok(render(takeSound)).plan;
    assert.deepEqual(a.items, b.items);
    assert.deepEqual(a.items.map(item => Math.round(item.durationSec * 24)), [36, 36, 1, 23]);
    assert.equal(a.totalSec, 4);
    assert.deepEqual(a.audio.map(item => item.role), ["dialogue", "dialogue", "ambience", "unspecified", "music"]);
    assert.equal(b.audio.filter(item => item.role === "picture").length, 4);
    assert.equal(b.audio.some(item => item.role === "dialogue"), false);
    assert.equal(render(master, sources.slice(1)).ok, false);
    assert.equal(render(takeSound, sources.slice(1)).ok, true, "the unused master stays muted");
    const missingEffect = sources.filter(source => source.file !== "hit.wav");
    for (const [timeline, expected] of [[master, a], [takeSound, b]] as const) {
      assert.equal(render(timeline, missingEffect).ok, false, "both mixes need the insert effect");
      assert.deepEqual(ok(render(timeline)).plan.audio, expected.audio, "restoring the source keeps its placement");
    }
    assert.deepEqual(ok(render(applyTimelineCommands(takeSound, sound(false)))).plan.audio, a.audio);
    if (process.env.ARKE_TEST_FFMPEG) checkFilmMix(process.env.ARKE_TEST_FFMPEG, a, b);
  });

  // SPEC-069 §3.1. These are local fixture identities for placed audio on the Cut.
  // This proves the reference clock only. It says nothing about a provider's sync.
  for (const cut of [72, 66] as const) it(`holds the first voice across a reaction at frame ${cut} (#3816, #3822)`, () => {
    const { lengths, cues, fps } = supperScene(cut);
    const shots = lengths.map((frames, i) => ({ id: `sh_${i + 1}`, durationSec: frames / fps }));
    const page = scene("sc_a", 1, shots);
    const value = production({ scenes: [page], episodes: [episode("ep_one", 1, ["sc_a"])], selections: {} });
    value.meta.kind = "series";
    value.meta.frameRate = 24;
    const drawings = shots.map((shot, i) => {
      const id = PLATE.slice(0, -1) + (i + 1);
      value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: id };
      return { ...board, id, file: `board-${i}.png` };
    });
    const sources = cues.map(([name, start, end], i) => ({ ...board, id: PLATE.slice(0, -1) + (i + 5),
      file: name + ".wav", kind: "audio" as const, mediaInfo: { durationSec: (end - start) / 24, hasAudio: true, audioSampleRateHz: 48000 } }));
    const timeline = seedStoryPictureTimeline(value);
    for (const [i, [name, start, end]] of cues.entries()) {
      timeline.tracks.push({ id: `tr_${name}`, name, kind: name === "click" ? "audio" : "dialogue", order: i + 1, muted: false,
        clips: [{ id: `cl_${name}`, startFrame: start, durationFrames: end - start, sourceInFrames: 0,
          source: { kind: "artifact", artifactId: sources[i]!.id, label: name } }] });
    }
    const input = { production: value, artifacts: [...drawings, ...sources], timeline: { status: "ready" as const, timeline },
      scope: { kind: "episode" as const, episodeId: "ep_one" }, preset: "review-cut" as const };
    const preview = ok(buildAnimaticPreview(input)).plan;
    assert.equal(preview.totalSec, 228 / 24);
    for (const [frame, picture] of [[cut - 1, 0], [cut, 1], [120, 2], [156, 3]] as const) {
      assert.equal(pictureAtSec(preview, frame / 24)?.path, `artifacts/board-${picture}.png`);
    }
    const idsAt = (frame: number) => audioAtSec(preview, frame / 24).map(clip => clip.clipId);
    for (const frame of [11, 108, 143, 145, 161, 222]) assert.deepEqual(idsAt(frame), []);
    for (const [name, start, end] of cues) {
      assert.deepEqual(idsAt(start), ["cl_" + name]);
      assert.deepEqual(idsAt(end - 1), ["cl_" + name]);
    }
    const range = ok(buildAnimaticPreview({ ...input, scope: { kind: "range", startFrame: cut, endFrame: 120 } })).plan;
    assert.equal(range.audio.length, 1);
    assert.equal(Math.round(range.audio[0]!.sourceInSec * 48000), cut === 72 ? 120000 : 108000);
    assert.equal(Math.round((range.audio[0]!.sourceInSec + range.audio[0]!.endSec) * 48000), 192000);
    value.timeline = input.timeline;
    const alias = { ...sources[0]!, id: PLATE.slice(0, -1) + "Z", mediaInfo: { ...sources[0]!.mediaInfo, audioSampleRateHz: 44100 } };
    const pinned = ok(captureAnimaticRange(value, [alias, ...input.artifacts], "sc_a")).range;
    assert.equal(pinned.slots[0]!.sourceId, drawings[0]!.id);
    const ids = pinned.slots.map(slot => slot.clipId);
    const other = cut === 72 ? 66 : 72;
    const change = ok(planPictureCut(value, input.artifacts, pinned, ids[1]!, other));
    const changed = applyTimelineCommands(timeline, change.commands);
    const result = ok(captureAnimaticRange({ ...value, timeline: { status: "ready", timeline: changed } }, input.artifacts, "sc_a")).range;
    assert.deepEqual(result.slots.map(slot => slot.startFrame), [0, other, 120, 156]);
    assert.equal(result.endFrame, 228);
    assert.deepEqual(result.plan.audio, pinned.plan.audio);
    const excerpt = ok(takeTiming(result, ids.slice(1, 2))).audio[0]!;
    assert.equal(excerpt.sourceSample, other === 66 ? 108000 : 120000);
    assert.equal(other + Math.round(excerpt.endSec * 24), 108);
    assert.deepEqual(undoTimelineHistory(changed).tracks, timeline.tracks);
    for (const frame of [0, cut, 120, 65.5]) assert.equal(planPictureCut(value, input.artifacts, pinned, ids[1]!, frame).ok, false);
    const suggestions = suggestTakeGroups(pinned);
    assert.deepEqual(suggestions.map(group => group.slots.map(slot => slot.clipId)), [ids.slice(0, 2), ids.slice(2)]);
    assert.deepEqual(suggestions.map(group => group.seconds), [5, 5]);
    const pair = ok(takeTiming(pinned, ids.slice(0, 2)));
    assert.equal(pair.durationFrames, 120);
    assert.deepEqual(pair.pieces.map(piece => [piece.takeStart, piece.takeEnd]), [[0, cut], [cut, 120]]);
    assert.equal(pair.audio.length, 1);
    assert.equal(pair.audio[0]!.sourceSample, 0);
    const reaction = ok(takeTiming(pinned, ids.slice(1, 2)));
    assert.equal(reaction.audio[0]!.sourceId, sources[0]!.id);
    assert.equal(reaction.audio[0]!.sourceSample, cut === 72 ? 120000 : 108000);
    assert.equal(reaction.audio[0]!.startSec, 0);
    assert.equal(Math.round(reaction.audio[0]!.endSec * 24), 108 - cut);
    assert.equal(takeTiming(pinned, [ids[0]!, ids[2]!]).ok, false);
    assert.equal(takeTiming(pinned, [ids[0]!, ids[0]!]).ok, false);
    assert.equal(takeTiming(pinned, [...ids].reverse()).ok, false);
    assert.equal(captureAnimaticRange(value, input.artifacts.slice(1), "sc_a").ok, false);
    // Imported audio above exercises catalogue identity. Now use the actual selected-read
    // sources through approval, the Take Score, picture replacement and decoded export.
    for (const [index, speaker, text, leadInSec] of [[0, "ade", "Has the letter arrived?", 0.5], [3, "ife", "It has.", 0.25]] as const) {
      const shot = page.shots[index]!;
      shot.audio = { kind: "vo", speaker, line: text };
      const clip = timeline.tracks.find(track => track.id === "tr_" + speaker)!.clips[0]!;
      const id = "pf_01J8G0000000000000000000P" + index;
      const target = { productionId: value.meta.id, sceneId: "sc_a", sceneVersion: 1, shotId: shot.id,
        speakerSheetId: speaker, authoredTextHash: "sha256:" + sha256Hex(text) };
      value.performances.push({ id, target, kind: "scratch", file: speaker + ".wav",
        transcript: AudioTranscriptComparisonSchema.parse({ status: "compared", observedText: text, audioHash: board.hash, targetTextHash: target.authoredTextHash,
          transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "exact",
          differences: [], boundaryAlignment: "unavailable" }),
        provenance: { outputHash: board.hash, outputTechnical: { durationSec: clip.durationFrames / 24, sampleRateHz: 48000 } },
      } as ProductionBundle["performances"][number]);
      value.performanceReview.selections["sc_a/" + shot.id + "/legacy"] = { target, performanceId: id, selectedAt: AT, selectedBy: "user" };
      value.performanceReview.reviews.push({ target, performanceId: id, decision: "accept", by: "user", requestId: id.slice(3), ts: AT });
      clip.source = { kind: "performance", performanceId: id, shotId: shot.id, sourceHash: board.hash, label: speaker, leadInSec,
        timing: DialogueTimingIntentSchema.parse(index === 0 ? { overflow: { mode: "across-cuts" } } : {}) };
    }
    const selected = ok(captureAnimaticRange(value, input.artifacts, "sc_a")).range;
    assert.equal(ok(animaticDecision(value, selected)).reads.length, 2);
    // Split the speaking picture twice while Ade is talking. Picture still
    // has three pieces. The line keeps one anchor and one source interval.
    const parts = applyTimelineCommands(timeline, [
      { kind: "split", clipId: basePictureTrack(timeline)!.clips[0]!.id, atFrame: 24, newClipId: "cl_middle" },
      { kind: "split", clipId: "cl_middle", atFrame: 48, newClipId: "cl_end" },
    ]);
    const split = { ...value, timeline: { status: "ready" as const, timeline: parts } };
    assert.deepEqual(dialogueSlots(split), dialogueSlots(value));
    const splitScene = ok(captureAnimaticRange(split, input.artifacts, "sc_a")).range;
    assert.deepEqual(splitScene.slots.map(item => item.startFrame), [0, 24, 48, cut, 120, 156]);
    assert.deepEqual(splitScene.plan.audio, selected.plan.audio);
    assert.equal(ok(animaticDecision(split, splitScene)).reads.length, 2);
    const divided = ok(takeTiming(splitScene, splitScene.slots.slice(0, 4).map(item => item.clipId)));
    assert.deepEqual(divided.audio, ok(takeTiming(selected, ids.slice(0, 2))).audio);
    assert.deepEqual(undoTimelineHistory(parts).tracks, timeline.tracks);
    const unavailable = captureAnimaticRange({ ...value, performances: value.performances.slice(1) }, input.artifacts, "sc_a");
    assert.ok(!unavailable.ok);
    assert.match(unavailable.reason, /Cut frames 12–107 · .*recording.*missing.*choose another reading/);
    const repeated = structuredClone(value);
    assert.ok(repeated.timeline?.status === "ready");
    const tracks = repeated.timeline.timeline.tracks;
    const question = tracks.find(track => track.id === "tr_ade")!;
    const copy = structuredClone(question);
    const clip = copy.clips[0]!;
    clip.id = "cl_repeat";
    tracks.push({ ...copy, id: "tr_repeat", order: tracks.length });
    const duplicate = captureAnimaticRange(repeated, input.artifacts, "sc_a");
    assert.ok(!duplicate.ok);
    assert.match(duplicate.reason, /Duplicate dialogue placements at Cut frames 12–107\. Keep one/);
    assert.doesNotMatch(duplicate.reason, /Move one/);
    clip.startFrame++;
    const moved = captureAnimaticRange(repeated, input.artifacts, "sc_a");
    assert.ok(!moved.ok);
    assert.match(moved.reason, /Cut frames 13–108.*trim moved/);
    const world = { sheets: [], props: [], referenceKits: [] } as unknown as WorldBundle;
    const request = directTake(world, value, selected, ids.slice(1, 2), 720);
    assert.equal(request.dialogueCues?.[0]?.endFrame, 108 - cut);
    assert.ok(request.direction.includes("sample " + (cut === 72 ? 120000 : 108000)));
    const times = (plan: RenderPlan) => plan.audio.map(({ clipId, startSec, endSec, sourceInSec }) => [clipId, startSec, endSec, sourceInSec]);
    assert.deepEqual(times(selected.plan), times(preview));

    // A longer reply takes 600 ms from the pause. Keep the drawings and the question (#3820).
    const longer = structuredClone(value);
    assert.ok(longer.timeline?.status === "ready");
    const reply = longer.timeline.timeline.tracks.find(track => track.id === "tr_ife")!.clips[0]!;
    assert.ok(reply.source.kind === "performance");
    const choice = longer.performanceReview.selections["sc_a/sh_4/legacy"]!;
    const alternate = structuredClone(longer.performances.find(p => p.id === choice.performanceId)!);
    alternate.id = "pf_01J8G0000000000000000000P8";
    alternate.provenance.outputHash = "sha256:" + sha256Hex("longer reply");
    alternate.provenance.outputTechnical.durationSec = 3.1;
    assert.ok(alternate.transcript?.status === "compared");
    alternate.transcript.audioHash = alternate.provenance.outputHash;
    longer.performances.push(alternate);
    longer.performanceReview.reviews.push({ target: alternate.target, performanceId: alternate.id,
      decision: "accept", by: "user", requestId: alternate.id.slice(3), ts: AT });
    choice.performanceId = alternate.id;
    const leadInSec = 0.25 - 0.6;
    reply.source = { ...reply.source, performanceId: alternate.id, sourceHash: alternate.provenance.outputHash, leadInSec };
    reply.startFrame = secondsToFrames(156 / fps + leadInSec, timeline.frameRate);
    reply.durationFrames = performanceClipFrames(3.1, timeline.frameRate);
    const revised = ok(captureAnimaticRange(longer, input.artifacts, "sc_a")).range;
    assert.notEqual(ok(animaticDecision(longer, revised)).snapshot, ok(animaticDecision(value, selected)).snapshot);
    assert.deepEqual(revised.slots, selected.slots);
    const passage = revised.plan.audio.find(clip => clip.clipId === reply.id)!;
    assert.equal(Math.round(passage.startSec * 48000), 162 * 2000 - 28800);
    assert.equal(Math.round(passage.endSec * 48000), 222 * 2000);
    assert.deepEqual(directTake(world, longer, revised, ids.slice(1, 2), 720), request);
    const guide = directTake(world, longer, revised, ids.slice(3), 720).dialogueCues![0]!.guide!;
    assert.equal(guide.startSample, 16800);
    assert.equal(guide.endSample, 148800);

    value.selections.sh_1!.acceptedTakeId = TAKE_A;
    const mixed = ok(buildAnimaticPreview(input)).plan;
    assert.match(pictureAtSec(mixed, 0)!.path!, /clip\.mp4$/);
    assert.equal(pictureAtSec(mixed, cut / 24)?.path, "artifacts/board-1.png");
    assert.deepEqual(mixed.audio.filter(item => item.role !== "picture"), selected.plan.audio);
    assert.match(ok(captureAnimaticRange(value, input.artifacts, "sc_a")).range.slots[0]!.path, /clip\.mp4$/);
    value.takeMediaInfo[TAKE_A]!.mediaInfo.durationSec = 4;
    const audible = ok(captureAnimaticRange(value, input.artifacts, "sc_a")).range;
    const blocked = planPictureCut(value, input.artifacts, audible, ids[1]!, other);
    assert.ok(!blocked.ok && /change sound/.test(blocked.reason));
    assert.equal(pictureAtSec(pinned.plan, 0)?.path, "artifacts/board-0.png");
    assert.equal(pinned.sources.find(source => source.id === sources[0]!.id)?.hash, board.hash);
    // Finish the same Cut with local footage. Preview drawings never count as delivery media.
    value.takes = shots.map((shot, i) => take(TAKE_A.slice(0, -1) + (i + 1), shot.id));
    for (const item of value.takes) {
      value.selections[item.coversShots[0]!]!.acceptedTakeId = item.id;
      value.takeMediaInfo[item.id] = { ...value.takeMediaInfo[TAKE_A]!, mediaInfo: { durationSec: 3, hasAudio: false } };
    }
    const returned = value.takes[1]!;
    value.takeMediaInfo[returned.id]!.mediaInfo.hasAudio = true;
    assert.ok(ok(buildRenderPlan(input)).plan.audio.some(item => item.role === "picture" && item.clipId === ids[1]));
    const reactionClip = timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === ids[1])!;
    const muteReaction = (edit: typeof timeline) => ({
      status: "ready" as const,
      timeline: applyTimelineCommands(edit, [{ kind: "set-clip-audio", clipId: reactionClip.id, audio: "mute" }]),
    });
    const delivery = ok(buildRenderPlan({ ...input, timeline: muteReaction(timeline) })).plan;
    assert.deepEqual(delivery.audio, selected.plan.audio);
    assert.equal(delivery.totalSec, preview.totalSec);
    const dividedCut = { ...value, timeline: muteReaction(parts) };
    const dividedPlan = ok(buildRenderPlan({ ...input, production: dividedCut, timeline: dividedCut.timeline })).plan;
    assert.deepEqual(dividedPlan.audio, delivery.audio);
    assert.equal(dividedPlan.totalSec, delivery.totalSec);
    const replacement = { ...value, performances: longer.performances, performanceReview: longer.performanceReview,
      timeline: muteReaction(longer.timeline.timeline) };
    const recut = ok(buildRenderPlan({ ...input, production: replacement, timeline: replacement.timeline })).plan;
    assert.deepEqual(recut.items, delivery.items);
    assert.deepEqual(recut.audio, revised.plan.audio);
    // Compare the two voice-overs on the actual edit that feeds each decode.
    // Actions and the click still have their own time. Never infer dialogue from them.
    const score = sceneScore({ scene: page, beats: [shots.map(shot => shot.id)], defaults: undefined, nameOf: id => id });
    const lines = score.beats.flatMap(beat => beat.lines);
    function compareReadings(film: ProductionBundle, plan: RenderPlan, reaction: number) {
      assert.ok(film.timeline?.status === "ready");
      const direct = scoreClock({ shots: page.shots, lines, saved: { production: film, sceneId: page.id } });
      const sound = sceneSoundBoard({ production: film, sceneId: page.id, timeline: film.timeline.timeline, score, shots })!;
      assert.equal(direct.cut[1]!.start * fps, reaction);
      assert.equal(sound.shots.find(item => item.clipId === ids[1])!.atSec * fps, reaction);
      const samples = (start: number, end: number) => [Math.round(start * 48000), Math.round(end * 48000)] as const;
      const expected = plan.audio.filter(item => item.role === "dialogue").map(item => samples(item.startSec, item.endSec));
      assert.equal(expected.length, 2);
      assert.deepEqual(direct.lines.filter(item => item.cutFrames).map(item => samples(item.start, item.end)), expected);
      assert.deepEqual(sound.lanes.flatMap(lane => lane.lines.map(item => samples(item.atSec, item.endSec))), expected);
      assert.deepEqual(soundBoardRead(sound).lines.map(item => item.cutFrames),
        expected.map(([start, end]) => ({ start: Math.floor(start / 2000), end: Math.ceil(end / 2000) })));
    }
    compareReadings({ ...value, timeline: muteReaction(timeline) }, delivery, cut);
    compareReadings(dividedCut, dividedPlan, cut);
    compareReadings(replacement, recut, cut);
    if (process.env.ARKE_TEST_FFMPEG) {
      checkDialogueExport(process.env.ARKE_TEST_FFMPEG, delivery, cut, cues);
      checkDialogueExport(process.env.ARKE_TEST_FFMPEG, dividedPlan, cut, cues, delivery.items);
      checkDialogueExport(process.env.ARKE_TEST_FFMPEG, recut, cut, [cues[0], cues[1], ["ife", 147.6, 222]]);
    }
    value.takeMediaInfo[returned.id]!.mediaInfo.hasAudio = false;
    // An imported voice moved in after placement must meet the same overlap rule.
    const later: typeof timeline.tracks[number] = { id: "tr_later", name: "Imported reply", kind: "dialogue", order: 4, muted: false,
      clips: [{ id: "cl_later", startFrame: 107, durationFrames: 12, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: sources[2]!.id, label: "Reply" } }] };
    timeline.tracks.push(later);
    for (const result of [buildAnimaticPreview(input), buildRenderPlan(input)]) {
      assert.ok(!result.ok);
      assert.match(result.reason, /Dialogue already plays/);
    }
    later.muted = true;
    assert.deepEqual(ok(buildRenderPlan(input)).plan.audio, delivery.audio);
    later.muted = false;
    later.clips[0]!.startFrame = 108;
    assert.ok(buildRenderPlan(input).ok);
    // The clip extends under the question, but its filed sound ends exactly at frame 12.
    const precedingTake = { ...take(TAKE_A.slice(0, -1) + "9", "sh_1"),
      segment: { passTakeId: returned.id, inSec: 1, outSec: 2 } };
    value.takes.push(precedingTake);
    later.clips[0] = { id: "cl_excerpt", startFrame: 0, durationFrames: 48, sourceInFrames: 6,
      source: { kind: "take", label: "Prior exchange", takeId: precedingTake.id, offsetSec: 0.25 } };
    for (const result of [buildAnimaticPreview(input), buildRenderPlan(input)]) {
      const audio = ok(result).plan.audio.find(item => item.clipId === "cl_excerpt");
      assert.equal(audio?.endSec, 12 / 24);
    }
    precedingTake.segment.outSec += 1 / 48000;
    const overlap = buildRenderPlan(input);
    assert.ok(!overlap.ok);
    assert.match(overlap.reason, /Dialogue already plays/);
    value.takes.pop();
    timeline.tracks.pop();

    // Two segments of one returned movie cut six frames away from the
    // approved drawings. Keep the spoken line, click and reply in place.
    const actual = cut === 72 ? 66 : 72;
    const pass = { ...take("tk_01J8E0000000000000000000T5", "sh_1"), coversShots: ["sh_1", "sh_2"] };
    const mapped = structuredClone(value);
    mapped.takes.push(pass);
    mapped.takeMediaInfo[pass.id] = { ...value.takeMediaInfo[TAKE_A]!, mediaInfo: { durationSec: 5, hasAudio: true } };
    const selections = pair.pieces.map(({ shotId }) => ({ shotId, before: { startFrameArtifactId: value.selections[shotId]!.startFrameArtifactId, trimInSec: 0 },
      after: mapped.selections[shotId]! }));
    const filed = pair.pieces.map((piece, i) => {
      const segment = mapped.takes[i]!;
      const inSec = i ? actual / fps : 0, outSec = i ? 5 : actual / fps;
      delete segment.media;
      segment.segment = { passTakeId: pass.id, inSec, outSec };
      return { ...piece, picture: piece.path, segmentId: segment.id, filed: { inSec, outSec,
        cut: { planned: { inSec: piece.takeStart / fps, outSec: piece.takeEnd / fps }, in: "cut" as const, out: "cut" as const } } };
    });
    const { windows } = returnWindows(filed, { durationSec: 5, cuts: [actual / fps] }, fps, 5);
    const [proposal] = returnConforms(windows);
    assert.ok(proposal);
    const commands = returnPictureEdits(timeline, filed, proposal);
    assert.ok(commands);
    const next = applyTimelineCommands(timeline, commands, { selections, sourceLength: sourceLengthFramesFor(mapped, input.artifacts) });
    const applied = ok(buildRenderPlan({ ...input, production: mapped, timeline: { status: "ready", timeline: next } })).plan;
    assert.deepEqual(applied.audio, selected.plan.audio);
    compareReadings({ ...mapped, timeline: { status: "ready", timeline: next } }, applied, actual);
    assert.equal(applied.totalSec, preview.totalSec);
    const movie = `productions/bell-watch/takes/${pass.id}/clip.mp4`;
    assert.deepEqual(applied.items.slice(0, 2).map(item => item.type === "clip" && item.path), [movie, movie]);
    assert.deepEqual(undoTimelineHistory(next).tracks, timeline.tracks);
    if (process.env.ARKE_TEST_FFMPEG) checkDialogueExport(process.env.ARKE_TEST_FFMPEG, applied, actual, cues);
    timeline.mix.speechFirst = !timeline.mix.speechFirst;
    assert.notEqual(pinned.plan.mix.speechFirst, timeline.mix.speechFirst);
  });

  it("reopens one mixed animatic on the same frames and samples in every playback scope (#3822)", () => {
    const shots = mixShots.map(([start, end], i) => ({ id: "sh_" + (i + 1), durationSec: (end - start) / 24 }));
    const value = production({
      scenes: [scene("sc_a", 1, [{ id: "sh_intro", durationSec: 1 }]),
        scene("sc_b", 2, [{ id: "sh_lead", durationSec: 0.5 }]), scene("sc_c", 3, shots)],
      episodes: [episode("ep_one", 1, ["sc_a"]), episode("ep_two", 2, ["sc_b", "sc_c"])],
      takes: [take(TAKE_A, "sh_1"), take(TAKE_C, "sh_4")],
      selections: { sh_1: { acceptedTakeId: TAKE_A, trimInSec: 0 }, sh_2: { startFrameArtifactId: PLATE, trimInSec: 0 },
        sh_4: { acceptedTakeId: TAKE_C, trimInSec: 0 } },
    });
    value.meta.frameRate = 24;
    value.meta.kind = "series";
    const cut = seedStoryPictureTimeline(value);
    const picture = basePictureTrack(cut)!;
    picture.endFrame = 144; // The film has twelve frames of black after the last shot.
    for (const clip of picture.clips) clip.audio = "mute";
    const sounds = mixCues.map(([name, kind, start, end], i) => {
      const id = PLATE.slice(0, -1) + (i + 2);
      const from = 36 + start - (name === "room" ? 6 : 0);
      const until = 36 + end + (name === "tail" ? 12 : 0);
      cut.tracks.push({ id: `tr_${name}`, name, kind, order: i + 1, muted: false, ...(kind === "music" && { temporary: true as const }), clips: [{
        id: `cl_${name}`, startFrame: from, durationFrames: until - from, sourceInFrames: 3,
        source: { kind: "artifact", artifactId: id, label: name },
      }] });
      return { ...board, id, file: name + ".wav", kind: "audio" as const, mediaInfo: { hasAudio: true, durationSec: 6 } };
    });
    const timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(cut)));
    const preview = (scope: RenderPlan["scope"]) => ok(buildAnimaticPreview({ production: value,
      timeline: { status: "ready", timeline }, artifacts: [board, ...sounds], scope, preset: "review-cut" })).plan;
    const film = preview({ kind: "production" });
    assert.equal(film.totalSec * 24, 144);
    assert.equal(pictureAtSec(film, 72 / 24)?.path, "artifacts/drawing.png");
    assert.equal(pictureAtSec(film, 108 / 24)?.path, null, "one missing picture while the hit sounds");
    assert.deepEqual(audioAtSec(film, 29 / 24), []);
    assert.deepEqual(audioAtSec(film, 30 / 24).map(item => item.role), ["ambience"]);
    assert.deepEqual(audioAtSec(film, 108 / 24).map(item => item.path), ["artifacts/room.wav", "artifacts/hit.wav", "artifacts/tail.wav"]);
    assert.deepEqual(audioAtSec(film, 143 / 24).map(item => item.role), ["music"]);
    const at = (plan: RenderPlan, frame: number) => {
      const sec = frame / 24, image = pictureAtSec(plan, sec);
      return [image?.path, Math.round((image?.sourceSec ?? 0) * 24), audioAtSec(plan, sec).map(item =>
        [item.path, Math.round((item.sourceInSec + sec - item.startSec) * 48000), item.effectiveGainDb.toFixed(6)])];
    };
    for (const [plan, start, end] of [[preview({ kind: "episode", episodeId: "ep_two" }), 24, 132],
      [preview({ kind: "range", startFrame: 36, endFrame: 132 }), 36, 132],
      [preview({ kind: "range", startFrame: 69, endFrame: 112 }), 69, 112]] as const) {
      assert.equal(Math.round(plan.totalSec * 24), end - start);
      for (let frame = start; frame < end; frame++) {
        assert.deepEqual(at(plan, frame - start), at(film, frame), `scope at ${start}, Cut frame ${frame}`);
      }
    }
  });

  it("sets aside only a whole independent dialogue guide and keeps the episode mix reversible (#3822)", () => {
    const value = production({ scenes: [scene("sc_a", 1, [{ id: "sh_1", durationSec: 4 }]),
      scene("sc_b", 2, [{ id: "sh_2", durationSec: 6 }])], episodes: [episode("ep_one", 1, ["sc_a", "sc_b"])],
      selections: { sh_1: { trimInSec: 0, startFrameArtifactId: PLATE }, sh_2: { trimInSec: 0, startFrameArtifactId: PLATE } } });
    value.meta.kind = "series";
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const source = { kind: "artifact" as const, artifactId: BELLS, label: "Voices" };
    timeline.tracks.push({ id: "tr_voice", name: "Voices", kind: "dialogue", order: 1, muted: false,
      levelDb: -2, ducks: false, temporary: true, clips: [
        { id: "cl_before", source, startFrame: 0, durationFrames: 70, sourceInFrames: 0 },
        { id: "cl_mix", source, startFrame: 100, durationFrames: 149, sourceInFrames: 12, gainDb: -3,
          soundFade: { inFrames: 4, outFrames: 5 } },
      ] });
    const artifacts = [board, { ...board, id: BELLS, file: "voices.wav", kind: "audio" as const,
      mediaInfo: { durationSec: 12, hasAudio: true } }];
    const { range } = ok(captureAnimaticRange(value, artifacts, "sc_b"));
    const choices = () => sceneDialogueGuides(value, range, artifacts);
    assert.equal(choices().length, 1);
    const track = timeline.tracks.at(-1)!;
    const [before, mix] = track.clips;
    assert.ok(before && mix);
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(
      applyTimelineCommands(timeline, choices()[0]!.commands("cl_kept")))));
    const guide = saved.tracks.at(-1)!;
    assert.equal(guide.muted, true);
    assert.equal(guide.levelDb, -2);
    assert.equal(guide.ducks, false);
    assert.equal(guide.temporary, true);
    assert.deepEqual(guide.clips, [{ ...mix, id: "cl_kept", role: "dialogue" }]);
    const episodeAudio = (cut: typeof timeline) => ok(buildAnimaticPreview({ production: value, artifacts,
      timeline: { status: "ready", timeline: cut }, preset: "review-cut", scope: { kind: "episode", episodeId: "ep_one" } })).plan.audio;
    assert.deepEqual(episodeAudio(saved), episodeAudio(timeline).filter(item => item.clipId !== mix.id));
    const undone = undoTimelineHistory(saved);
    assert.deepEqual(undone.tracks, timeline.tracks);
    assert.deepEqual(redoTimelineHistory(undone).tracks, saved.tracks);
    for (const change of [{ startFrame: 99 }, { durationFrames: 151 }, { linkedClipId: before.id },
      { anchor: { clipId: before.id, atFrame: 0 } }, { source: { ...source, artifactId: PLATE } }]) {
      track.clips[1] = { ...mix, ...change };
      assert.deepEqual(choices(), []);
    }
    track.clips[1] = mix;
    before.performanceSourceClipId = mix.id;
    assert.deepEqual(choices(), []);
    delete before.performanceSourceClipId;
    assert.deepEqual(sceneDialogueGuides(value, range, [board]), []);
  });

  it("seeks to the same drawing, footage and sound on exact scene and episode frames (#3822)", () => {
    const fps = 24;
    const lengths = [97, 73, 109, 317, 97, 72, 48];
    const page = scene("sc_c", 3, lengths.map((length, i) => ({ id: "sh_" + i, durationSec: length / fps })));
    const value = production({ scenes: [scene("sc_a", 1, [{ id: "sh_open", durationSec: 40001 / fps }]),
      scene("sc_b", 2, [{ id: "sh_lead", durationSec: 4103 / fps }]), page],
      episodes: [episode("ep_one", 1, ["sc_a"]), episode("ep_two", 2, ["sc_b", page.id])], selections: {}, takes: [] });
    value.meta.kind = "series";
    value.meta.frameRate = fps;
    const paths = page.shots.map((shot, index) => {
      if (index === 2) {
        value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
        return "artifacts/drawing.png";
      }
      const id = TAKE_A.slice(0, -1) + index;
      value.takes.push(take(id, shot.id));
      value.selections[shot.id] = { trimInSec: 0, acceptedTakeId: id };
      value.takeMediaInfo[id] = { ...value.takeMediaInfo[TAKE_A]!, mediaInfo: { durationSec: 15, hasAudio: false } };
      return "productions/bell-watch/takes/" + id + "/clip.mp4";
    });
    const timeline = seedStoryPictureTimeline(value);
    const startFrame = 40001 + 4103;
    const endFrame = startFrame + lengths.reduce((a, b) => a + b);
    timeline.tracks.push({ id: "tr_voice", name: "Voices", kind: "dialogue", order: 1, muted: false,
      clips: [{ id: "cl_voice", startFrame: startFrame + 101, durationFrames: 419, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Voices" } }] });
    const input = { production: value, timeline: { status: "ready" as const, timeline }, preset: "review-cut" as const,
      artifacts: [board, { ...board, id: BELLS, kind: "audio" as const, file: "voice.wav", mediaInfo: { durationSec: 20, hasAudio: true } }] };
    const scenePlan = ok(buildAnimaticPreview({ ...input, scope: { kind: "range", startFrame, endFrame } })).plan;
    const episodePlan = ok(buildAnimaticPreview({ ...input, scope: { kind: "episode", episodeId: "ep_two" } })).plan;
    for (const [plan, offset] of [[scenePlan, 0], [episodePlan, 4103]] as const) {
      const windows = [...pictureWindows(plan)];
      let frame = offset;
      for (const [i, length] of lengths.entries()) {
        for (const at of [frame, frame + length - 1]) {
          const sec = at / fps;
          assert.equal(pictureAtSec(plan, sec)?.path, paths[i], "seek to frame " + at);
          assert.equal(windows.find(span => span.startSec <= sec && sec < span.endSec)?.layers.at(-1)?.path, paths[i], "play frame " + at);
        }
        frame += length;
      }
      for (const at of [100, 101, 519, 520]) {
        assert.equal(audioAtSec(plan, (at + offset) / fps).length, Number(at >= 101 && at < 520), "sound at frame " + at);
      }
    }
    // A physical sound edge one sample beyond a frame must stay there.
    const clip = episodePlan.audio[0]!;
    const shifted = windowPlan({ ...episodePlan, audio: [{ ...clip, endSec: clip.endSec + 1 / 48000 }] },
      4103 / fps, episodePlan.totalSec, scenePlan.scope);
    assert.equal(audioAtSec(shifted, 520 / fps).length, 1);
    assert.equal(Math.round(shifted.audio[0]!.endSec * 48000), 520 * 2000 + 1);
  });

  it("picks neighbouring groups on the scene clock and keeps every shot, even one over the route limit (#3824)", () => {
    const page = scene("sc_b", 2, [1, 2, 3, 4, 5].map(number => ({ id: "sh_" + number, durationSec: 1 })));
    const value = production({ scenes: [scene("sc_a", 1, [{ id: "sh_9", durationSec: 2 }]), page], selections: {} });
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const slots = range.slots.map((slot, i) => ({ ...slot, setUp: i < 2 ? "A" : "B" }));
    const sizes = () => suggestTakeGroups({ ...range, slots }).map(group => group.slots.length);
    assert.deepEqual(sizes(), [2, 3], "keep a shared set-up together");
    const line = { path: "guide.wav", startSec: 1.5, endSec: 2, sourceInSec: 0, role: "dialogue" as const, gainDb: 0 };
    range.plan.audio.push(line);
    assert.deepEqual(sizes(), [2, 3], "a reading can finish on the cut");
    line.endSec += 1 / 48000;
    assert.deepEqual(sizes(), [3, 2], "one more sample crosses the boundary");
    const fps = range.plan.frameRate;
    range.plan.audio.pop();
    slots[1]!.endFrame -= 1;
    slots[2]!.startFrame -= 1;
    assert.deepEqual(sizes(), [3, 2], "save one whole billed second when the first pair would leave a longer second request");
    let frame = range.startFrame;
    for (const [i, length] of [1, 44, 46, 43, 3].entries()) {
      slots[i]!.startFrame = frame;
      slots[i]!.endFrame = frame += length * fps;
    }
    const groups = suggestTakeGroups({ ...range, slots, endFrame: frame });
    assert.deepEqual(groups.map(group => group.seconds), [45, null, 43, 3]);
    assert.deepEqual(groups.flatMap(group => group.slots), slots);
  });

  it("allows one Stage camera per suggested take, even across a reading (#3824)", () => {
    const page = scene("sc_b", 2, [1, 2, 3].map(i => ({ id: "sh_" + i, durationSec: 1 })));
    const value = production({ scenes: [page], selections: {} });
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const slots = range.slots.map(slot => ({ ...slot }));
    const groups = () => suggestTakeGroups({ ...range, slots }).map(group => group.slots.map(slot => slot.number));
    Object.assign(slots[0]!, { path: "artifacts/rail.mp4", still: false });
    Object.assign(slots[1]!, { path: "productions/film/footage.mp4", still: false });
    assert.deepEqual(groups(), [[1], [3]], "ordinary footage separates the two references");
    assert.deepEqual(suggestTakeGroups({ ...range, slots }).map(group => group.slots[0]!.startFrame),
      [slots[0]!.startFrame, slots[2]!.startFrame], "keep the gap on the film clock");
    assert.equal(ok(takeTiming({ ...range, slots }, slots.map(slot => slot.clipId))).pieces.length, 3);
    slots[1]!.path = "artifacts/dolly.mp4";
    range.plan.audio.push({ path: "guide.wav", startSec: .8, endSec: 1.2, sourceInSec: 0, role: "dialogue", gainDb: 0 });
    assert.deepEqual(groups(), [[1], [2, 3]]);
    Object.assign(slots[2]!, { path: "artifacts/pan.mp4", still: false });
    assert.deepEqual(groups(), [[1], [2], [3]]);
  });

  it("counts whole distinct guides when suggesting neighbours, even for brief excerpts (#3824)", () => {
    const page = scene("sc_b", 2, [1, 2, 3].map(i => ({ id: "sh_" + i, durationSec: 1 })));
    const value = production({ scenes: [page], selections: {} });
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const saved = ok(captureAnimaticRange(value, [board], page.id)).range;
    const cues: Record<string, { label: string; sourceId: string }> = {};
    const range = { ...saved, cues };
    const add = (startSec: number, durationSec: number) => {
      const id = "pf_" + value.performances.length, clipId = `cl_${id}` as const;
      cues[clipId] = { label: "Line", sourceId: id };
      range.plan.audio.push({ clipId, path: id + ".wav", startSec, endSec: startSec + .2, sourceInSec: 0, role: "dialogue", gainDb: 0 });
      const read = { id, provenance: { outputHash: "sha256:" + sha256Hex(id), outputTechnical: { durationSec } } } as ProductionBundle["performances"][number];
      value.performances.push(read);
      return read.provenance;
    };
    const groups = () => suggestTakeGroups(range, value.performances).map(group => group.slots.map(slot => slot.number));
    const a = add(0, 24);
    const b = add(2, 21);
    assert.deepEqual(groups(), [[1, 2, 3]], "45 seconds in two full guides fits");
    b.outputTechnical.durationSec = 22;
    assert.equal(groups().length, 2, "a three-second picture can exceed the guide limit");
    const first = range.plan.audio.find(cue => cue.startSec === 0 && cue.role === "dialogue")!;
    first.endSec = 1;
    assert.deepEqual(groups(), [[1], [2, 3]], "a guide ending exactly at a cut stays on the left");
    first.endSec += 1 / 48000;
    assert.deepEqual(groups(), [[1, 2], [3]], "one sample crossing the cut also counts on the right");
    b.outputHash = a.outputHash;
    assert.equal(groups().length, 2, "conflicting measurements cannot share an upload");
    b.outputTechnical.durationSec = 24;
    assert.deepEqual(groups(), [[1, 2, 3]], "identical bytes count once");
    for (let i = 0; i < 9; i++) add(i * .25, 2);
    assert.equal(groups().length, 1, "ten guides fit");
    add(2.5, 2);
    assert.equal(groups().length, 2, "eleven guides require a split");
    assert.deepEqual(groups().flat(), [1, 2, 3], "no shot is dropped");
  });

  it("returns three nights at one gate to their own frames without the intervening sound (#3824)", () => {
    const gate = scene("sc_b", 2, [1, 2, 3, 4, 5].map(number => ({ id: "sh_" + number, durationSec: 1 })));
    gate.shots.forEach((shot, i) => { shot.camera = i % 2 === 0 ? "Wide at gate" : "Inside the house"; });
    gate.shots[0]!.description = "First night. A key turns.";
    gate.shots[1]!.continuity = { keepOut: "Paper lanterns" };
    gate.shots[2]!.description = "Second night. A hand knocks.";
    gate.shots[2]!.continuity = { keepOut: "Rain,   puddles" };
    gate.shots[2]!.whereabouts = { jump: true, opens: "Private opening", ends: "Private ending" };
    gate.shots[4]!.description = "Third night. The latch lifts.";
    const value = production({ scenes: [scene("sc_a", 1, [{ id: "sh_9", durationSec: 2 }]), gate], selections: {} });
    for (const shot of gate.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    const sound = { ...board, id: PLATE.slice(0, -1) + "Z", kind: "audio" as const, file: "gate.wav" };
    timeline.tracks.push({ id: "tr_gate", name: "Gate", kind: "audio", order: 1, muted: false, clips: [
      { id: "cl_gate", startFrame: 25, durationFrames: 150, sourceInFrames: 0, source: { kind: "artifact", artifactId: sound.id, label: "Gate" } }] });
    value.timeline = { status: "ready", timeline };
    const range = ok(captureAnimaticRange(value, [board, sound], gate.id)).range;
    const take = ok(takeTiming(range, range.slots.filter((_, i) => i % 2 === 0).map(slot => slot.clipId)));
    assert.deepEqual(take.pieces.map(piece => [piece.startFrame, piece.sceneStart, piece.takeStart]), [[50, 0, 0], [100, 50, 25], [150, 100, 50]]);
    assert.deepEqual(take.audio.map(item => [item.sourceInSec, item.startSec, item.endSec, item.sourceSample]),
      [[1, 0, 1, null], [3, 1, 2, null], [5, 2, 3, null]]);
    const world = { sheets: [], referenceKits: [], props: [] } as unknown as WorldBundle;
    const inspect = (ids: string[]) => directTake(world, value, range, ids, 720);
    const ids = take.pieces.map(piece => piece.clipId);
    const draft = inspect(ids);
    assert.match(draft.direction, /First night[\s\S]*Second night[\s\S]*Do not show: Rain, puddles\.[\s\S]*Third night/);
    assert.doesNotMatch(JSON.stringify(draft), /Paper lanterns|Private/);
    const single = inspect(ids.slice(0, 1));
    assert.doesNotMatch(single.direction, /Rain|puddles|Second night|Third night/);
    gate.shots[2]!.continuity = { keepOut: "Never show the road" };
    assert.deepEqual(inspect(ids.slice(0, 1)), single);
    assert.match(inspect(ids).direction, /Never show the road\./);
    timeline.tracks[0]!.clips.at(-1)!.startFrame++;
    assert.equal(captureAnimaticRange(value, [board, sound], gate.id).ok, false);
  });

  it("takes the lowest supported draft size and only larger remake sizes (#3850)", () => {
    const route = [1080, 480] as const;
    assert.deepEqual(takeSizes(route), [480, 1080]);
    assert.deepEqual(takeSizes(route, 480), [1080]);
    assert.deepEqual(takeSizes([720], 720), []);
    assert.deepEqual(takeSizes([], 480), []);
  });

  it("prices whole seconds, checks guide limits and retains every role of one file (#3824, #3826)", () => {
    const short = happyWanEstimate(12, 24, 480);
    assert.equal(short.duration, 2);
    assert.equal(short.tailFrames, 36);
    assert.equal(short.estimate.totalHundredths, 60);
    assert.equal(happyWanEstimate(228, 24, 720).estimate.totalHundredths, 500);
    assert.equal(happyWanEstimate(1080, 24, 1080).estimate.totalHundredths, 4500);
    assert.throws(() => happyWanEstimate(1081, 24, 720), /45/);
    const binding = { role: "face" as const, subject: "Ade", shotId: "sh_1", path: "a.png" };
    const pair = takeInputs([{ binding, digest: board.hash },
      { binding: { ...binding, role: "wardrobe", path: "b.png" }, digest: board.hash }]);
    assert.equal(pair.inputImages.length, 1);
    assert.deepEqual(pair.inputImages[0]?.bindings.map(entry => entry.role), ["face", "wardrobe"]);
    const voice = { binding: { ...binding, role: "guide" as const, path: "voice.wav" }, durationSec: 23, digest: board.hash };
    assert.throws(() => takeInputs([voice, { ...voice, digest: "sha256:" + "e".repeat(64) }]), /45/);
    assert.throws(() => takeInputs([{ ...voice, durationSec: 1 }]), /2–45/);
    assert.throws(() => takeInputs(Array.from({ length: 51 }, (_, i) => ({ binding, digest: String(i) }))), /50/);
  });

  it("flags a cast reference used as a composition by content, including across shots (#3824)", () => {
    const frame = { role: "composition" as const, subject: "shot 1", shotId: "sh_1", path: "one.png" };
    for (const role of ["face", "body", "wardrobe"] as const) {
      const cast = { role, subject: "Ade", shotId: "sh_2", path: "other.png" };
      const match = takeInputs([{ binding: frame, digest: board.hash }, { binding: cast, digest: board.hash }]);
      assert.deepEqual(castCompositionMatches(match), [{ name: "Image1", compositions: [frame], cast: [cast] }]);
      assert.deepEqual(match.inputImages[0]!.bindings, [frame, cast]);
      assert.deepEqual(castCompositionMatches(takeInputs([{ binding: frame, digest: board.hash },
        { binding: cast, digest: "sha256:" + "e".repeat(64) }])), []);
    }
    assert.deepEqual(castCompositionMatches(takeInputs([{ binding: frame, digest: board.hash },
      { binding: { ...frame, role: "room" }, digest: board.hash }])), []);
  });

  it("keeps manual likeness marks in picture order and separate from exact cast matches (#3824)", () => {
    const frame = { role: "composition" as const, subject: "shot 1", shotId: "sh_1", path: "one.png" };
    const first = "sha256:" + sha256Hex("first"), last = "sha256:" + sha256Hex("last");
    const request = takeInputs([
      { binding: frame, digest: first },
      { binding: { ...frame, shotId: "sh_2", subject: "shot 2" }, digest: board.hash },
      { binding: { ...frame, shotId: "sh_3", subject: "shot 3" }, digest: last },
      { binding: { ...frame, role: "face", subject: "Ade" }, digest: board.hash },
    ]);
    const result = compositionReview(request, [last, first, board.hash]);
    assert.deepEqual(result.flagged, [first, last]);
    assert.deepEqual(result.choices.map(image => image.name), ["Image1", "Image3"]);
    assert.deepEqual(result.matches.map(image => image.name), ["Image2"]);
    assert.ok(compositionReview(request, []).needsOverride);
  });

  it("directs a shared action once across angles and includes it when taking only the reverse (#3818, #3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    const text = "The latch rises slowly.";
    page.script = { blocks: [{ id: "blk_latch", kind: "action", text }, { id: "blk_bell", kind: "action", text: "The bell swings." }] };
    const cover = { blockId: "blk_latch", textDigest: "sha256:" + sha256Hex(text) };
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const shot of page.shots) {
      value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
      shot.covers = [{ ...cover }];
    }
    page.shots[0]!.covers!.push({ blockId: "blk_bell", textDigest: "sha256:" + sha256Hex("The bell swings.") });
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const ids = range.slots.map(slot => slot.clipId);
    const world = { sheets: [], props: [], referenceKits: [] } as unknown as WorldBundle;
    const take = (selection: string[]) => directTake(world, value, range, selection, 720).direction;
    const reverse = ids.slice(1);
    assert.match(take(reverse), /Shot 2[\s\S]*The latch rises slowly\./);
    assert.doesNotMatch(take(reverse), /bell|Continue|Shot 1/);
    assert.equal(take(ids).split(text).length, 2);
    assert.match(take(ids), /Action 1\. The latch rises slowly\.[\s\S]*The bell swings\.[\s\S]*Shot 2[\s\S]*Continue action 1 from shot 1/);
    const swapped = { ...range, slots: range.slots.map((slot, index) => ({
      ...range.slots[1 - index]!, startFrame: slot.startFrame, endFrame: slot.endFrame,
    })) };
    const reordered = directTake(world, value, swapped, ids.toReversed(), 720);
    assert.match(reordered.direction, /Shot 2[\s\S]*The latch rises slowly\.[\s\S]*Shot 1[\s\S]*Continue action 1 from shot 2/);
    page.shots[0]!.promptOverride = { capability: "video", text: "Keep the hand still.", sheetVersions: {} };
    const mixed = take(ids);
    assert.match(mixed, /Keep the hand still\.[\s\S]*Shot 2[\s\S]*The latch rises slowly\./);
    assert.doesNotMatch(mixed, /Continue action|The bell swings/);
    delete page.shots[0]!.promptOverride;
    page.shots[0]!.covers![0]!.textDigest = "sha256:00000000";
    assert.throws(() => take(ids), /shot 1.*Shot coverage/);
    assert.equal(take(reverse).includes(text), true, "another shot's stale link does not block this angle");
    page.shots[1]!.covers!.push(cover);
    assert.throws(() => take(reverse), /ambiguous.*shot 2/i);
  });

  it("keeps prop choices distinct when their labels and pictures match and refuses a conflicting shot (#3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    const propId = "prop_" + ulid();
    const states = ["one", "two"].map(id => ({ id: "pst_" + ulid(), name: "Sealed",
      reference: { id, file: "seal.png", acceptedAt: AT } }));
    const world = { sheets: [], referenceKits: [], props: [{ id: propId, name: "Letter", states }] } as unknown as WorldBundle;
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const [i, shot] of page.shots.entries()) {
      value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
      shot.description = "Open the @letter.";
      shot.propStates = [{ propId, stateId: states[i]!.id }];
    }
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const ids = range.slots.map(item => item.clipId);
    const inspect = (clips = ids) => directTake(world, value, range, clips, 720);
    const first = inspect([ids[0]!]);
    assert.match(first.direction, /Open the Letter\./);
    const bindings = inspect().bindings.filter(item => item.role === "prop");
    const inputs = takeInputs(bindings.map(binding => ({ binding, digest: board.hash })));
    assert.equal(inputs.inputImages.length, 1);
    assert.deepEqual(inputs.inputImages[0]!.bindings.map(item => [item.shotId, item.propState?.stateId, item.propState?.referenceId]),
      states.map((state, i) => [page.shots[i]!.id, state.id, state.reference.id]));
    states[1]!.reference.id = "later";
    assert.notDeepEqual(inspect().bindings.filter(item => item.role === "prop"), bindings);
    page.shots[1]!.propStates!.push({ propId, stateId: states[0]!.id });
    assert.throws(() => inspect(), /shot 2.*one state.*Letter/i);
    assert.deepEqual(inspect([ids[0]!]), first);
  });

  it("keeps reverse angles and two wardrobe choices tied to the right shot (#3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    page.inherits = { location: "gate" };
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const [i, shot] of page.shots.entries()) {
      value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
      shot.description = "@ade at the @gate";
      shot.view = { location: "gate", viewId: i ? "inside" : "street" };
      shot.looks = [{ sheetId: "ade", lookId: i ? "shirt" : "coat" }];
    }
    const world = { sheets: [{ id: "gate", name: "Gate", type: "location" }, { id: "ade", name: "Ade", type: "character" }],
      referenceKits: [
        { sheetId: "gate", compilations: [], tiles: [], locationViews: ["street", "inside"].map(id => ({ id, name: id, status: "active", file: id + ".jpg" })) },
        { sheetId: "ade", compilations: [], tiles: [], mainPhoto: { file: "face.jpg" }, bodyReference: "build",
          looks: ["coat", "shirt", "build"].map(id => ({ id, kind: "costume", file: id + ".png" })) },
      ], props: [] } as unknown as WorldBundle;
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const ids = range.slots.map(item => item.clipId);
    const draft = directTake(world, value, range, ids, 720);
    for (const aspect of ["9:16", "3:4", "1:1", "4:3", "16:9", "21:9"]) {
      assert.deepEqual(directTake(world, value, { ...range, aspect }, ids, 720).pieces, draft.pieces);
    }
    assert.throws(() => directTake(world, value, { ...range, aspect: "5:4" }, ids, 720), /HappyWan.*16:9.*21:9/);
    assert.deepEqual(draft.bindings.map(item => item.path.split("/").at(-1)), ["drawing.png", "drawing.png",
      "street.jpg", "inside.jpg", "face.jpg", "face.jpg", "build.png", "build.png", "coat.png", "shirt.png"]);
    const first = page.shots[0]!, reverse = page.shots[1]!;
    assert.match(draft.direction, /Ade at the Gate/);
    assert.doesNotMatch(draft.direction, /@ade|@gate/);
    assert.equal(first.description, "@ade at the @gate", "keep the editable shot's references");
    first.visualFacts = { composition: "single", confirmedAt: AT, onScreenCharacters: [
      { characterId: "ade", presentation: "face-profile", depth: "midground" },
    ] };
    reverse.visualFacts = { composition: "over-the-shoulder", confirmedAt: AT, onScreenCharacters: [
      { characterId: "ade", presentation: "back-of-head", depth: "foreground" },
    ] };
    const inspect = (clips = ids) => directTake(world, value, range, clips, 720);
    const both = inspect();
    assert.deepEqual(both.bindings, draft.bindings);
    assert.match(both.direction, /Shot 1[\s\S]*Ade in the midground, face in profile[\s\S]*Shot 2[\s\S]*Ade in the foreground, back of head/);
    const single = inspect([ids[1]!]).direction;
    assert.match(single, /over-the-shoulder.*Ade in the foreground, back of head/);
    assert.doesNotMatch(single, /profile|midground/);
    reverse.visualFacts.onScreenCharacters[0]!.presentation = "body-only";
    assert.match(inspect([ids[1]!]).direction, /body only, keep the face out of frame/);
    reverse.promptOverride = { text: "Frame the coat buttons. @ade", sheetVersions: {}, capability: "video" };
    const manual = inspect([ids[1]!]).direction;
    assert.match(manual, /Frame the coat buttons\. @ade/);
    assert.doesNotMatch(manual, /body only|foreground|over-the-shoulder/);
    const opening = inspect([ids[0]!]);
    const pinned = inspect([ids[1]!]);
    const cast = world.referenceKits.find(kit => kit.sheetId === "ade")!;
    const shirt = cast.looks!.find(look => look.id === "shirt")!;
    const other = { ...shirt, id: "other-shirt" };
    cast.looks!.push(other);
    reverse.looks![0]!.lookId = other.id;
    assert.deepEqual(inspect([ids[0]!]), opening, "the other shot keeps its coat");
    const changed = inspect([ids[1]!]);
    assert.notDeepEqual(changed.bindings, pinned.bindings, "a different wardrobe choice can share the very same file");
    assert.equal(changed.direction, pinned.direction);
    assert.deepEqual(changed.bindings.filter(b => b.lookId).map(b => [b.role, b.lookId]), [["body", "build"], ["wardrobe", other.id]]);
    other.attachedTo = { kind: "scene", productionId: value.meta.id, sceneId: page.id };
    reverse.looks = [];
    assert.deepEqual(inspect([ids[1]!]), changed, "the attached look wins over the first one with that filename");
    reverse.looks = [{ sheetId: "ade", lookId: "gone" }];
    assert.throws(() => inspect(), /Shot 2 needs a supported wardrobe image for Ade/);
    assert.deepEqual(inspect([ids[0]!]), opening);
    reverse.looks![0]!.lookId = "shirt";
    reverse.view!.viewId = "gone";
    assert.throws(() => inspect(), /shot 2 names a view Gate no longer has.*choose its view again/);
    assert.deepEqual(inspect([ids[0]!]), opening);
  });

  it("keeps authored video directions per shot, warns about newer sheets and leaves still prompts alone (#3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const first = page.shots[0]!, second = page.shots[1]!;
    first.description = "Discarded direction";
    first.framing = { movement: "Whip pan" };
    first.performance = "Look away";
    second.description = "The latch drops.";
    const text = "Hold on the hands.\n  Follow the key.";
    first.promptOverride = { text, capability: "video", sheetVersions: { gate: 2 } };
    second.promptOverride = { text: "Sketch in charcoal.", capability: "image", sheetVersions: { gate: 1 } };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const world = { sheets: [{ id: "gate", name: "Gate", type: "location", version: 3 }], referenceKits: [], props: [] } as unknown as WorldBundle;
    const ids = range.slots.map(item => item.clipId);
    const inspect = (clips = ids) => directTake(world, value, range, clips, 720);
    const draft = inspect();
    assert.ok(draft.direction.includes(text));
    assert.doesNotMatch(draft.direction, /Discarded|Whip pan|Look away|charcoal/);
    assert.match(draft.direction, /The latch drops/);
    assert.deepEqual(draft.promptOverrides, [{ clipId: ids[0], staleSheets: [{ sheetId: "gate", from: 2, to: 3 }] }]);
    assert.equal(inspect(ids.slice(1)).promptOverrides, undefined);
    delete first.promptOverride.capability;
    assert.deepEqual(inspect(), draft, "an older unscoped override is still the video prompt");
    delete first.promptOverride;
    const reset = inspect();
    assert.equal(reset.promptOverrides, undefined);
    assert.match(reset.direction, /Whip pan.*Discarded/);
    assert.deepEqual(reset.bindings, draft.bindings);
    assert.deepEqual(reset.pieces, draft.pieces);
  });

  it("keeps a repeated camera at one location while allowing a longer take through both rooms (#3824)", () => {
    const page = scene("sc_a", 1, [1, 2, 3, 4, 5].map(number => ({ id: "sh_" + number, durationSec: 1 })));
    page.inherits = { location: "hall" };
    const value = production({ scenes: [page], selections: {}, takes: [] });
    for (const shot of page.shots) {
      shot.camera = "Wide from the door";
      value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    }
    page.shots[2]!.description = "The lights come on in the @kitchen.";
    page.shots[4]!.description = "From the @hall we see the @kitchen.";
    const world = { sheets: ["hall", "kitchen"].map(id => ({ id, name: id, type: "location" })),
      referenceKits: ["hall", "kitchen"].map(sheetId => ({ sheetId, tiles: [], compilations: [], establishingViewId: "door",
        locationViews: [{ id: "door", file: "door.png", status: "active", acceptedAt: AT }] })), props: [] } as unknown as WorldBundle;
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const ids = range.slots.map(slot => slot.clipId);
    const inspect = (clips: string[]) => directTake(world, value, range, clips, 720);
    assert.deepEqual(inspect(ids).pieces.map(piece => piece.takeStart), [0, 25, 50, 75, 100]);
    const repeat = inspect([ids[0]!, ids[4]!]);
    assert.deepEqual(repeat.pieces.map(piece => [piece.sceneStart, piece.takeStart]), [[0, 0], [100, 25]]);
    assert.deepEqual(repeat.bindings.filter(item => item.role === "room").map(item => item.shotId), ["sh_1", "sh_5", "sh_5"]);
    assert.throws(() => inspect([ids[0]!, ids[2]!]), /different locations/);
    assert.deepEqual(inspect(ids.slice(2, 3)).pieces.map(piece => [piece.sceneStart, piece.takeStart]), [[50, 0]]);
  });

  it("uses the chosen wall, scene plate or establishing picture and never a labelled room sheet (#3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }]);
    page.inherits = { location: "kitchen" };
    const shot = page.shots[0]!;
    const value = production({ scenes: [page], selections: { sh_1: { trimInSec: 0, startFrameArtifactId: PLATE } }, takes: [] });
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], page.id)).range;
    const world = { sheets: [{ id: "kitchen", name: "Kitchen", type: "location", version: 1 },
      { id: "gate", name: "Gate", type: "location" }], referenceKits: [{
      sheetId: "kitchen", tiles: [], compilations: [], establishingViewId: "door",
      locationViews: ["hob", "door"].map(id => ({ id, name: id, file: id + ".png", status: "active", acceptedAt: AT })),
    }], props: [] } as unknown as WorldBundle;
    const kit = world.referenceKits[0]!;
    const rooms = () => directTake(world, value, range, [range.slots[0]!.clipId], 720)
      .bindings.filter(binding => binding.role === "room").map(({ path, viewId, lookId }) => [path, viewId, lookId]);
    assert.deepEqual(rooms(), [["references/kitchen/door.png", "door", undefined]], "no compilation required");
    kit.looks = [{ id: "night", kind: "view", prompt: "Night", file: "night.png", acceptedAt: AT,
      attachedTo: { kind: "scene", productionId: value.meta.id, sceneId: page.id } }];
    assert.deepEqual(rooms(), [["references/kitchen/night.png", undefined, "night"]]);
    shot.view = { location: "kitchen", viewId: "hob" };
    assert.deepEqual(rooms(), [["references/kitchen/hob.png", "hob", undefined]]);
    kit.looks[0]!.id = "different-plate";
    assert.deepEqual(rooms(), [["references/kitchen/hob.png", "hob", undefined]], "an unused plate has no effect");
    kit.locationViews![0]!.status = "superseded";
    assert.throws(rooms, /shot 1's view "hob" of Kitchen was replaced.*choose its view again/);
    shot.view = { location: "gate", viewId: "outside" };
    assert.deepEqual(rooms(), [["references/kitchen/night.png", undefined, "different-plate"]], "a shot no longer at the gate keeps its current plate");
    delete kit.looks;
    delete kit.locationViews;
    delete kit.establishingViewId;
    kit.compilations.push({ file: "panels.png", format: "location-sheet", sheetVersion: 1, tiles: ["old.png"],
      compiledAt: AT, source: "local", accepted: true });
    assert.throws(rooms, /room image/);
    kit.mainPhoto = { file: "original.jpg", source: "legacy" };
    assert.deepEqual(rooms(), [["references/kitchen/original.jpg", undefined, undefined]]);
  });

  it("keeps a final review on its scene through a ripple but rechecks the visible fade, voice mix and footage (#3828)", () => {
    const value = production();
    value.meta.frameRate = 24;
    const fourth = take("tk_01J8E0000000000000000000T4", "sh_4");
    value.takes.push(fourth);
    value.selections.sh_4 = { acceptedTakeId: fourth.id, trimInSec: 4 };
    const info = value.takeMediaInfo[TAKE_C]!;
    info.mediaInfo.hasVideo = true;
    value.takeMediaInfo[fourth.id] = structuredClone(info);
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const clips = basePictureTrack(timeline)!.clips;
    clips[2]!.fade = { inFrames: 12 };
    clips[2]!.audio = clips[3]!.audio = "mute";
    value.takeMediaInfo[fourth.id]!.mediaInfo.durationSec = 6.25;
    clips[3]!.sourceInFrames = 6;
    const capture = () => ok(captureAnimaticRange(value, [], "sc_b")).range;
    const range = capture();
    const review = () => finalSceneForReview(value, [], capture());
    const progress = () => episodeAnimaticProgress(value, [], "ep_two");
    assert.equal(progress().next?.step, "watch");
    assert.equal(review().ok, false, "an unapproved scene cannot have a delivery review");
    const { snapshot } = ok(animaticDecision(value, range));
    const approvalId = ulid();
    value.animaticApprovals = [{ format: 1, requestId: approvalId, productionId: value.meta.id, sceneId: range.sceneId,
      sceneVersion: range.sceneVersion, revision: timeline.revision, approvedAt: AT, digest: "sha256:" + sha256Hex(snapshot),
      snapshot, media: range.slots.map(slot => ({ path: slot.path, hash: info.sourceHash, file: info.sourceHash.slice(7) + ".mp4" })) }];
    const first = ok(review());
    assert.equal(first.reviewed, false);
    assert.equal(progress().next?.step, "review");
    assert.equal(first.plan.preset, "master");
    const evidence = (scope: RenderPlan["scope"]) => filmReviewEvidence(value, [], ok(buildRenderPlan({
      production: value, artifacts: [], timeline: value.timeline, scope, preset: "master",
    })).plan);
    const episode = { kind: "episode" as const, episodeId: "ep_two" };
    const one = (startFrame: number) => evidence({ kind: "range", startFrame, endFrame: startFrame + 1 });
    assert.deepEqual(one(range.startFrame - 1), {});
    assert.deepEqual(one(range.startFrame), { draftReviewFrame: range.startFrame });
    assert.deepEqual(one(range.endFrame - 1), { draftReviewFrame: range.endFrame - 1 });
    assert.deepEqual(evidence(episode), { draftReviewFrame: range.startFrame });
    value.finalSceneReviews = [{ format: 1, requestId: ulid(), productionId: value.meta.id, sceneId: range.sceneId,
      approvalId, digest: first.digest, by: "user", ts: AT, startFrame: range.startFrame, endFrame: range.endFrame }];
    const receipt = { finalReviewIds: [value.finalSceneReviews[0]!.requestId] };
    assert.deepEqual(evidence(episode), receipt);
    assert.deepEqual(one(range.startFrame), receipt);
    timeline.tracks.push({ id: "tr_before", name: "Previous scene", kind: "dialogue", order: 2, muted: false, clips: [
      { id: "cl_before", startFrame: 0, durationFrames: range.startFrame, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Earlier voice" } },
    ] });
    assert.equal(capture().plan.speech.at(-1)?.endSec, 0);
    assert.deepEqual(evidence(episode), receipt, "an earlier voice cannot duck silence");
    const existing = ok(review());
    const { revision: _revision, ...render } = existing.plan;
    const old = JSON.stringify({ ...capture(), plan: render, sources: [...existing.media], approvalId,
      approvalDigest: value.animaticApprovals[0]!.digest });
    const saved = value.finalSceneReviews[0]!;
    saved.digest = "sha256:" + sha256Hex(sceneMaterial(old, "legacy"));
    assert.notEqual(saved.digest, existing.digest);
    assert.deepEqual(evidence(episode), receipt, "keep an exact review written with all neighbouring speech");
    saved.digest = existing.digest;
    timeline.tracks.pop();
    const firstEpisode = { kind: "episode" as const, episodeId: "ep_one" };
    const second = value.episodes[1]!;
    value.scenes.push(scene("sc_waiting", 3, [{ id: "sh_5" }]));
    second.scenes.push("sc_waiting");
    const draft = evidence(episode);
    assert.deepEqual(draft, { draftMissingScene: 2 }, "a listed scene is absent from Picture");
    const recorded = FilmDeliveryReviewSchema.parse({ ...draft, timelineRevision: timeline.revision, options: filmDeliveryOptions("master") });
    assert.match(filmDraftReason(recorded)!, /Scene 2 .*missing from Picture/);
    assert.deepEqual(evidence(firstEpisode), {}, "the other episode has no animatic approval");
    assert.deepEqual(one(range.startFrame), receipt, "the reviewed scene can still deliver independently");
    second.scenes.pop();
    value.episodes[0]!.scenes = ["sc_waiting"];
    assert.deepEqual(evidence(episode), receipt, "another episode can remain unfinished");
    second.scenes.unshift("sc_a");
    assert.deepEqual(evidence(episode), { draftReviewFrame: 0 }, "a second scene on Picture still needs its own review");
    second.scenes.shift();
    value.episodes[0]!.scenes = ["sc_a"];
    value.scenes.pop();
    clips[0]!.durationFrames += 7;
    for (const clip of clips.slice(1)) clip.startFrame += 7;
    timeline.revision++;
    assert.equal(ok(review()).reviewed, true);
    assert.equal(ok(review()).plan.effectRender!.startFrame, range.startFrame + 7);
    assert.equal(progress().next, undefined, "another episode's unfinished scene stays outside this one");
    assert.equal(progress().rows[0]?.step, "reviewed");
    assert.deepEqual(evidence(episode), receipt);
    assert.deepEqual(one(range.startFrame), {});
    const shifted = capture(), reaction = shifted.slots[1]!;
    const earlier = ok(planPictureCut(value, [], shifted, reaction.clipId, reaction.startFrame - shifted.startFrame - 6));
    const moved = applyTimelineCommands(timeline, earlier.commands);
    value.timeline = { status: "ready", timeline: moved };
    assert.equal(review().ok, false, "changing a shot boundary invalidates the approved viewing");
    assert.equal(progress().next?.step, "compare", "the retimed scene needs attention again");
    assert.deepEqual(evidence(episode), { draftReviewFrame: shifted.startFrame });
    value.timeline = { status: "ready", timeline: undoTimelineHistory(moved) };
    assert.ok(ok(review()).reviewed, "Undo restores the reviewed frames");
    assert.equal(progress().next, undefined, "Undo also restores episode progress");
    assert.deepEqual(evidence(episode), receipt, "Undo restores the original review on the receipt");
    value.timeline = { status: "ready", timeline };
    const effect = defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", seed: 42,
      startFrame: 0, durationFrames: capture().startFrame });
    effect.reaction.enabled = true;
    timeline.tracks.push({ id: "tr_fx", kind: "effect", name: "Dust", order: 4, muted: false, clips: [], effects: [effect] });
    assert.ok(ok(review()).reviewed, "a reaction ending at the scene is outside the review");
    effect.durationFrames++;
    const blocked = review();
    assert.ok(!blocked.ok && /Audio-reactive/.test(blocked.reason), "a base effect cannot stand in for a reaction");
    timeline.tracks.pop();
    clips[2]!.fade = { inFrames: 13 };
    assert.equal(review().ok, false);
    assert.equal(progress().next?.step, "compare");
    clips[2]!.fade = { inFrames: 12 };
    timeline.mix.speechFirst = !timeline.mix.speechFirst;
    assert.equal(review().ok, false);
    timeline.mix.speechFirst = !timeline.mix.speechFirst;
    assert.equal(ok(review()).reviewed, true);
    info.sourceHash = "sha256:" + "d".repeat(64);
    assert.equal(review().ok, false);
    assert.deepEqual(evidence(episode), { draftReviewFrame: range.startFrame + 7 });
  });

  it("keeps every episode position, including missing and unplaced scenes, without inventing approvals (#3834)", () => {
    const value = production({ takes: [], selections: {} });
    value.episodes = [episode("ep_two", 2, ["sc_absent", "sc_b", "sc_a"])];
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    basePictureTrack(value.timeline.timeline)!.clips.splice(2);
    const progress = () => episodeAnimaticProgress(value, [board], "ep_two");
    assert.deepEqual(progress().rows.map(row => row.step), ["missing", "layout", "coverage"]);
    assert.equal(progress().next?.sceneId, "sc_b");
    for (const id of ["sh_1", "sh_2"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    assert.equal(progress().rows[2]?.step, "watch");
    const range = ok(captureAnimaticRange(value, [board], "sc_a")).range;
    const { snapshot } = ok(animaticDecision(value, range));
    value.animaticApprovals = [{ format: 1, requestId: ulid(), productionId: value.meta.id, sceneId: "sc_a",
      sceneVersion: range.sceneVersion, revision: value.timeline.timeline.revision, approvedAt: AT, digest: "sha256:" + sha256Hex(snapshot),
      snapshot, media: [] }];
    assert.equal(progress().rows[2]?.step, "footage");
    assert.match(progress().rows[2]!.action, /drawing/);
  });

  it("pairs identical speeches by block and separates a rewrite from a move or an insertion (#3818, #3823)", () => {
    const page = scene("sc_a", 1, []);
    const one = { id: "blk_one", kind: "dialogue" as const, speaker: "mira", text: "Yes." };
    const two = { ...one, id: "blk_two", speaker: "niko" };
    const note = { id: "blk_note", kind: "action" as const, text: "A letter falls." };
    const prior = { productionId: "saltlight", sceneId: page.id, script: { blocks: [one, two] } };
    const saved = { productionId: prior.productionId, snapshot: JSON.stringify(prior) };
    const compare = (blocks: NonNullable<Scene["script"]>["blocks"]) =>
      animaticScriptChanges(saved, { ...page, script: { blocks } })?.map(item => [item.id, item.reasons]);
    assert.deepEqual(compare([one, two]), []);
    assert.deepEqual(compare([note, one, { ...two, text: "No." }]), [["blk_note", ["Added"]], ["blk_two", ["Words"]]]);
    assert.deepEqual(compare([two]), [["blk_one", ["Removed"]]]);
    assert.deepEqual(compare([two, { ...one, speaker: "niko" }]), [["blk_two", ["Order"]], ["blk_one", ["Speaker", "Order"]]]);
    assert.deepEqual(animaticScriptChanges(saved, page)?.map(item => item.reasons), [["Removed"], ["Removed"]]);
    assert.equal(compare([one, one]), undefined, "ambiguous new blocks");
    for (const value of [{}, { ...prior, sceneId: "sc_b" }, { ...prior, productionId: "other" },
      { ...prior, script: { blocks: [one, one] } }]) {
      assert.equal(animaticScriptChanges({ ...saved, snapshot: JSON.stringify(value) }, page), null);
    }
  });

  it("keeps scene approval only when neighbouring speech cannot change the mix (#3817)", () => {
    const value = production({ takes: [], selections: {} });
    for (const id of ["sh_1", "sh_2", "sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const files = [board, { ...board, id: BELLS, kind: "audio" as const, file: "guide.wav", mediaInfo: { durationSec: 10, hasAudio: true } }];
    const capture = (id: string) => ok(captureAnimaticRange(value, files, id)).range;
    const join = capture("sc_b").startFrame;
    const source = { kind: "artifact" as const, artifactId: BELLS, label: "Guide" };
    for (const sceneId of ["sc_a", "sc_b"]) {
      const first = sceneId === "sc_a";
      timeline.tracks.push({ id: "tr_voice", kind: "dialogue", name: "Other scene", order: 1, muted: true, clips: [
        { id: "cl_voice", startFrame: first ? join : join - 25, durationFrames: 25, sourceInFrames: 0, source },
      ] });
      const voice = timeline.tracks.at(-1)!;
      timeline.tracks.push({ id: "tr_bed", kind: "ambience", name: "Room", order: 2, muted: true, clips: [
        { id: "cl_bed", startFrame: 0, durationFrames: 238, sourceInFrames: 0, source },
      ] });
      const room = timeline.tracks.at(-1)!;
      for (const enabled of [false, true]) {
        room.muted = !enabled;
        voice.muted = true;
        const saved = ok(animaticDecision(value, capture(sceneId)));
        voice.muted = false;
        const working = capture(sceneId);
        assert.equal(working.plan.speech.length, 1, "preserve the full envelope in the player");
        const current = ok(animaticDecision(value, working));
        assert.equal(matchesAnimatic(saved, current.snapshot), !enabled);
        assert.equal(matchesAnimatic(current, saved.snapshot), !enabled, "reopen an existing approval");
        if (enabled) assert.ok(audioAtSec(working.plan, first ? working.plan.totalSec - .01 : 0)[0]!.effectiveGainDb < 0);
      }
      room.ducks = false;
      const held = ok(animaticDecision(value, capture(sceneId)));
      voice.muted = true;
      assert.ok(matchesAnimatic(held, ok(animaticDecision(value, capture(sceneId))).snapshot), "room level held under speech");
      voice.muted = false;
      voice.clips[0]!.startFrame += first ? -1 : 1;
      assert.equal(animaticDecision(value, capture(sceneId)).ok, false, "one frame of the guide is audible");
      timeline.tracks.splice(-2);
    }
  });

  it("retains a later scene approval when only the earlier scene changes length (#3823)", () => {
    const value = production({ takes: [], selections: {} });
    value.meta.frameRate = 24;
    for (const id of ["sh_1", "sh_2", "sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const capture = () => ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const before = capture();
    const record = ok(animaticDecision(value, before));
    const clips = timeline.tracks.find(track => track.kind === "picture")!.clips;
    clips[0]!.durationFrames += 7;
    for (const clip of clips.slice(1)) clip.startFrame += 7;
    timeline.revision++;
    const moved = capture();
    assert.equal(moved.startFrame, before.startFrame + 7);
    assert.equal(matchesAnimatic(record, ok(animaticDecision(value, moved)).snapshot), true);
    assert.deepEqual(animaticPictureChanges(record, moved), [], "an earlier edit changes no picture inside this scene");
    assert.deepEqual(animaticSoundChanges(record, moved), { cues: [], mix: [] });
    moved.plan.mix.speechFirst = !moved.plan.mix.speechFirst;
    assert.equal(matchesAnimatic(record, ok(animaticDecision(value, moved)).snapshot), false);
    assert.deepEqual(animaticPictureChanges(record, moved), [], "a mix change is not a picture change");
    assert.deepEqual(animaticSoundChanges(record, moved)?.mix.map(change => change.key), ["speechFirst"]);
    clips[2]!.durationFrames++;
    clips[3]!.startFrame++;
    clips[3]!.durationFrames--;
    assert.equal(matchesAnimatic(record, ok(animaticDecision(value, capture())).snapshot), false);
    const changes = animaticPictureChanges(record, capture())!;
    assert.deepEqual(changes.map(change => change.reasons), [["Timing"], ["Timing"]]);
    assert.equal(changes[0]!.after!.end, changes[0]!.before!.end + 1);
    assert.equal(changes[1]!.after!.start, changes[1]!.before!.start + 1);
    assert.equal(changes[1]!.after!.end, changes[1]!.before!.end);
  });

  it("compares only changed sound against the saved scene, including partial frames and changed bytes (#3823)", () => {
    const value = production({ takes: [], selections: {} });
    value.meta.frameRate = 24;
    for (const id of ["sh_1", "sh_2", "sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const scene = ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const source = { id: "pf_ade", path: "ade.wav", hash: board.hash, sampleRateHz: 48000, kind: "performance" as const };
    const voice = { clipId: "cl_line", path: source.path, role: "dialogue" as const, startSec: 1, endSec: 2, sourceInSec: 0, gainDb: 0 };
    const approved = { ...scene, sources: [...scene.sources, source], cues: { cl_line: { sourceId: source.id, label: "Ade" } },
      plan: { ...scene.plan, audio: [voice] } };
    const record = { snapshot: JSON.stringify(approved) };
    const now = structuredClone(approved);
    now.startFrame += 7;
    now.plan.audio[0]!.startSec += 1e-12;
    assert.deepEqual(animaticSoundChanges(record, now), { cues: [], mix: [] });
    now.sources[now.sources.length - 1] = { ...source, hash: "sha256:" + "4".repeat(64) };
    assert.deepEqual(animaticSoundChanges(record, now)?.cues[0]?.reasons, ["Recording"]);
    Object.assign(now.plan.audio[0]!, { startSec: 18 / 24, endSec: 2 + 1 / 48000, sourceInSec: .25, gainDb: -3, fadeIn: { startSec: .75, durationSec: .1 } });
    const change = animaticSoundChanges(record, now)!.cues[0]!;
    assert.deepEqual(change.reasons, ["Timing", "Recording", "Trim", "Level", "Fade in"]);
    assert.deepEqual([change.before?.start, change.before?.end, change.after?.start, change.after?.end], [24, 48, 18, 49]);
    assert.deepEqual(animaticSoundChanges(record, scene)?.cues[0]?.reasons, ["Removed"]);
    assert.deepEqual(animaticSoundChanges({ snapshot: JSON.stringify(scene) }, now)?.cues[0]?.reasons, ["Added"]);
    assert.equal(animaticSoundChanges(record, { ...now, sceneId: "sc_a" }), null);
    assert.equal(animaticSoundChanges({ snapshot: "{}" }, now), null);
    assert.equal(animaticSoundChanges(record, { ...now, cues: {} }), null);
    now.plan.audio.push(voice);
    assert.equal(animaticSoundChanges(record, now), null, "uncertain pairing");
    assert.equal(record.snapshot, JSON.stringify(approved));
  });

  it("compares drawing bytes, source trims and split clips without mutating the approval (#3823)", () => {
    const value = production({ takes: [], selections: {} });
    for (const id of ["sh_1", "sh_2", "sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const range = ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const record = ok(animaticDecision(value, range));
    const before = record.snapshot;
    const replaced = { ...range, sources: range.sources.map(source => ({ ...source, hash: "sha256:" + "a".repeat(64) })) };
    assert.deepEqual(animaticPictureChanges(record, replaced)?.map(change => change.reasons), [["Picture"], ["Picture"]]);
    const original = range.slots[0]!;
    const movie = { ...range, slots: [{ ...original, still: false }, range.slots[1]!] };
    const movieRecord = { snapshot: JSON.stringify(movie) };
    const trim = { ...movie, slots: [{ ...movie.slots[0]!, sourceInSec: 1 / range.plan.frameRate }, movie.slots[1]!] };
    assert.deepEqual(animaticPictureChanges(movieRecord, trim)?.map(change => change.reasons), [["Trim"]]);
    const split = { ...range, slots: [{ ...original, endFrame: original.startFrame + 1 },
      { ...original, clipId: "cl_extra", startFrame: original.startFrame + 1 }, range.slots[1]!] };
    assert.deepEqual(animaticPictureChanges(record, split)?.map(change => change.reasons), [["Timing"], ["Added"]]);
    assert.deepEqual(animaticPictureChanges({ snapshot: JSON.stringify(split) }, range)?.map(change => change.reasons), [["Timing"], ["Removed"]]);
    assert.equal(animaticPictureChanges({ snapshot: "{}" }, range), null);
    assert.equal(animaticPictureChanges(record, { ...range, sceneId: "sc_a" }), null);
    assert.equal(record.snapshot, before);
  });

  it("preserves the watched edit across a prompt change but still checks the screenplay and stale reads (#3823)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }]);
    page.script = { blocks: [{ id: "blk_gate", kind: "action", text: "The gate opens." }] };
    const value = production({ scenes: [page], selections: { sh_1: { trimInSec: 0, startFrameArtifactId: PLATE } }, takes: [] });
    value.timeline = { status: "ready", timeline: seedStoryPictureTimeline(value) };
    const capture = () => ok(captureAnimaticRange(value, [board], page.id)).range;
    const before = capture();
    const record = ok(animaticDecision(value, before));
    const current = () => ok(animaticDecision(value, capture())).snapshot;
    page.shots[0]!.promptOverride = { capability: "video", text: "Slow push.", sheetVersions: {} };
    page.version++;
    assert.equal(animaticDecision(value, before).ok, false, "a stale capture cannot be approved");
    const revised = current();
    assert.notEqual(record.snapshot, revised, "each saved decision retains its scene version");
    assert.equal(matchesAnimatic(record, revised), true);
    const description = page.shots[0]!.description;
    page.shots[0]!.description += " She enters.";
    assert.equal(matchesAnimatic(record, current()), false);
    page.shots[0]!.description = description;
    page.script.blocks[0]!.text = "The gate closes.";
    assert.equal(matchesAnimatic(record, current()), false);
  });

  it("keeps a faded scene current when an earlier scene changes, including older saved approvals (#3823)", () => {
    const value = production({ takes: [], selections: {} });
    value.meta.frameRate = 24;
    for (const id of ["sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const clips = timeline.tracks.find(track => track.kind === "picture")!.clips;
    clips[2]!.fade = { inFrames: 12 };
    clips[3]!.fade = { outFrames: 8 };
    const capture = () => ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const before = capture();
    const record = ok(animaticDecision(value, before));
    const signed = record.snapshot;
    const old = JSON.parse(signed);
    old.plan.effectRender.pictureLayers = ok(buildAnimaticPreview({ production: value, timeline: value.timeline,
      artifacts: [board], scope: { kind: "production" }, preset: before.plan.preset })).plan.effectRender!.pictureLayers;
    const legacy = { snapshot: JSON.stringify(old) };
    value.selections.sh_1 = { trimInSec: 0, startFrameArtifactId: PLATE };
    clips[0]!.durationFrames += 7;
    for (const clip of clips.slice(1)) clip.startFrame += 7;
    timeline.revision++;
    const moved = capture();
    assert.equal(moved.startFrame, before.startFrame + 7);
    const current = ok(animaticDecision(value, moved));
    assert.ok(matchesAnimatic(record, current.snapshot));
    assert.ok(matchesAnimatic(legacy, current.snapshot));
    assert.deepEqual(moved.plan.effectRender!.pictureLayers.map(p => p.clipId), clips.slice(2).map(c => c.id));
    assert.equal(moved.plan.effectRender!.pictureLayers[0]!.fadeIn!.startFrame, moved.startFrame);
    assert.equal(record.snapshot, signed);
    clips[2]!.fade = { inFrames: 13 };
    assert.equal(matchesAnimatic(record, ok(animaticDecision(value, capture())).snapshot), false);
  });

  it("ignores pending effects outside the scene but keeps active effects on the film clock (#3823)", () => {
    const value = production({ takes: [], selections: {} });
    for (const id of ["sh_3", "sh_4"]) value.selections[id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const clips = timeline.tracks.find(track => track.kind === "picture")!.clips;
    const start = clips[2]!.startFrame;
    const effect = defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", seed: 42, startFrame: 0, durationFrames: start });
    effect.reaction.enabled = true;
    timeline.tracks.push({ id: "tr_fx", kind: "effect", name: "Dust", order: 4, muted: false, clips: [], effects: [effect] });
    const capture = () => ok(captureAnimaticRange(value, [board], "sc_b")).range;
    const decision = () => animaticDecision(value, capture());
    assert.ok(decision().ok, "the earlier effect ends exactly at this scene");
    effect.durationFrames += 24;
    assert.equal(decision().ok, false, "a crossing effect still needs analysis");
    effect.reaction.enabled = false;
    const approved = ok(decision());
    clips[0]!.durationFrames++;
    for (const clip of clips.slice(1)) clip.startFrame++;
    assert.equal(matchesAnimatic(approved, ok(decision()).snapshot), false, "the scene now sees a different phase");
  });

  it("requires a selected master, retains a crossing read and adds no face for off-screen speech (#3823, #3824)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    page.shots[0]!.audio = { kind: "vo", line: "The gate is open.", speaker: "ade" };
    const value = production({ scenes: [page], selections: {}, takes: [] });
    value.meta.frameRate = 24;
    for (const shot of page.shots) value.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: PLATE };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const original = ok(captureAnimaticRange(value, [board], page.id)).range;
    assert.equal(animaticDecision(value, original).ok, false);
    const id = "pf_01J8G0000000000000000000P1";
    const target = { sceneId: page.id, productionId: value.meta.id, shotId: "sh_1", sceneVersion: 1,
      speakerSheetId: "ade", authoredTextHash: "sha256:" + sha256Hex("The gate is open.") };
    value.performances.push({ id, target, kind: "scratch", file: "ade.wav",
      provenance: { outputHash: board.hash, outputTechnical: { durationSec: 4, sampleRateHz: 48000 } } } as ProductionBundle["performances"][number]);
    value.performanceReview.selections["sc_a/sh_1/legacy"] = { target, performanceId: id, selectedAt: AT, selectedBy: "user" };
    const path = "productions/bell-watch/performances/" + id + "/ade.wav";
    const range = { ...original, cues: { cl_ade: { label: "Ade", sourceId: id } },
      sources: [...original.sources, { kind: "performance" as const, id, path, hash: board.hash, sampleRateHz: 48000 }],
      plan: { ...original.plan, audio: [{ clipId: "cl_ade", role: "dialogue" as const, path, startSec: .5, endSec: 4.5, sourceInSec: 0, gainDb: 0 }] } };
    const unchecked = animaticDecision(value, range);
    assert.ok(!unchecked.ok && unchecked.issues[0]?.words?.performanceId === id);
    const read = value.performances[0]!;
    const transcript = (observedText: string) => ({
      status: "compared" as const, observedText, audioHash: board.hash, targetTextHash: target.authoredTextHash,
      transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "mismatch" as const,
      differences: [], boundaryAlignment: "unavailable" as const,
    });
    for (const [heard, reason] of [
      ["The gate is open. The gate is open.", /Extra “the gate is open”/],
      ["The gate open", /Missing “is”/],
      ["Quietly, the gate is open", /Extra “quietly”/],
      ["The open gate is", /Missing “open”. Extra “open”/],
      ["", /No usable word comparison/],
    ] as const) {
      read.transcript = transcript(heard);
      const checked = animaticDecision(value, range);
      assert.ok(!checked.ok);
      assert.match(checked.reason, reason);
      assert.deepEqual(checked.issues.map(issue => [issue.startFrame, issue.endFrame]), [[12, 108]]);
    }
    read.transcript = { ...transcript("The gate is open."), audioHash: "sha256:" + "9".repeat(64) };
    assert.equal(animaticDecision(value, range).ok, false);
    read.transcript = { ...transcript("The gate is open."), targetTextHash: "sha256:" + "9".repeat(64) };
    assert.equal(animaticDecision(value, range).ok, false);
    read.transcript = transcript("THE gate is open!");
    assert.equal(animaticDecision(value, range).ok, true);
    value.performanceWordChecks = [{ requestId: "01J8G0000000000000000000P3", ts: AT, performanceId: id,
      comparison: transcript("The gate is open."), speech: { startSec: .25, endSec: 3.5,
        engine: { id: "whisper.cpp/dtw-word-boundaries-v1", version: "1", model: "test" } } }];
    const trimmed = (sourceInSec: number, endSec: number) => {
      const result = animaticDecision(value, { ...range, plan: { ...range.plan,
        audio: [{ ...range.plan.audio[0]!, sourceInSec, endSec }] } });
      assert.ok(result.ok);
      return result;
    };
    const full = trimmed(.25, 3.75);
    assert.deepEqual(full.readings[0]!.measured, { startFrame: 12, endFrame: 90, clipped: false });
    assert.deepEqual(full.speechTrims, []);
    const first = trimmed(.25 + 1 / 48000, 3.75), last = trimmed(.25, 3.75 - 1 / 48000);
    assert.ok(first.readings[0]!.measured?.clipped && last.readings[0]!.measured?.clipped);
    assert.deepEqual(first.speechTrims[0]?.frames, [12], "first sample missing");
    assert.deepEqual(last.speechTrims[0]?.frames, [89], "last sample missing");
    assert.deepEqual(trimmed(.5, 3).speechTrims[0]?.frames, [12, 71]);
    assert.deepEqual(trimmed(.5, .5 + 1 / 24).speechTrims[0]?.frames, [12], "both ends on one frame");
    assert.ok(trimmed(3.75, .75).readings[0]!.measured?.clipped, "only the tail remains");
    value.performanceWordChecks = [];
    page.shots[0]!.audio!.line = "The gate was open.";
    assert.equal(animaticDecision(value, range).ok, false);
    page.shots[0]!.audio!.line = "The gate is open.";
    value.performanceReview.reviews.push({ requestId: "01J8G0000000000000000000P2", target, performanceId: id, decision: "reject", by: "user", ts: AT });
    assert.equal(animaticDecision(value, range).ok, false);
    value.performanceReview.reviews = [];
    const repeat = animaticDecision(value, { ...range, plan: { ...range.plan, audio: [...range.plan.audio,
      { ...range.plan.audio[0]!, startSec: 4.5, endSec: 5 }], unmeasuredAudio: [
        { clipId: "cl_temp", label: "Temporary score", startSec: 5 / 24 + 1e-12, endSec: 6 / 24 + 1 / 48000 },
      ] } });
    assert.ok(!repeat.ok);
    assert.deepEqual(repeat.issues.map(issue => [issue.startFrame, issue.endFrame]), [[5, 7], [12, 108], [108, 120]]);
    assert.match(repeat.issues[0]!.reason, /Measure.*Temporary score/);
    assert.match(repeat.issues[2]!.reason, /more than once/);
    const world = { sheets: [], props: [], referenceKits: [] } as unknown as WorldBundle;
    const draft = directTake(world, value, range, [range.slots[1]!.clipId], 720);
    assert.throws(() => directTake(world, value, range, [range.slots[1]!.clipId], 720, "checked-return-or-master"),
      /complete, separate readings/);
    assert.deepEqual(draft.dialogueCues, [{ performanceId: id, speaker: "ade", text: "The gate is open.",
      startFrame: 0, endFrame: 36, wholeReading: false,
      guide: { name: "Audio1", sourceInSec: 2.5, sourceOutSec: 4, startSample: 120000, endSample: 192000 } }]);
    const whole = directTake(world, value, range, range.slots.map(item => item.clipId), 720);
    assert.match(dialogueRequestIssue(draft)!, /Only part of ade’s line/);
    assert.equal(dialogueRequestIssue(whole), null);
    const cue = whole.dialogueCues![0]!;
    assert.match(dialogueRequestIssue({ ...whole, dialogueCues: [{ ...cue, guide: undefined }] })!, /voice guide/);
    assert.match(dialogueRequestIssue({ ...whole, dialogueCues: [cue, { ...cue, speaker: "Ife", startFrame: 107 }] })!,
      /Ife’s line overlaps/);
    assert.match(dialogueRequestIssue({ ...whole, pieces: whole.pieces.map((piece, i) =>
      ({ ...piece, startFrame: piece.startFrame + i })) })!, /skip part of the Cut/);
    assert.deepEqual(whole.dialogueCues, [{ performanceId: id, speaker: "ade", text: "The gate is open.",
      startFrame: 12, endFrame: 108, wholeReading: true,
      guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 4, startSample: 0, endSample: 192000 } }]);
    assert.deepEqual(draft.bindings.map(item => item.role), ["composition", "guide"]);
    assert.equal(draft.bindings[1]!.shotId, "sh_1", "the recording still belongs to the original line");
    assert.deepEqual(draft.bindings[1]!.playsIn, ["sh_2"]);
    assert.deepEqual(whole.bindings.find(item => item.role === "guide")!.playsIn, ["sh_1", "sh_2"]);
    const opening = directTake(world, value, range, [range.slots[0]!.clipId], 720);
    assert.ok(!("playsIn" in opening.bindings.at(-1)!), "keep a same-shot request unchanged");
    assert.match(draft.direction, /<<<Audio1>>>.*2\.500.*4\.000.*sample 120000/);
    assert.match(draft.direction, /speaks off screen/);
    assert.match(draft.direction, /The gate is open/);
    // The same recording crosses the cut by one sample on either side.
    const edge = (shot: number, startSec: number, endSec: number) => directTake(world, value,
      { ...range, plan: { ...range.plan, audio: [{ ...range.plan.audio[0]!, startSec, endSec }] } },
      [range.slots[shot]!.clipId], 720);
    const before = edge(0, 3 - 1 / 48000, 4.5);
    assert.match(before.direction, /\[2\.999979–3\.000000s\].*from 0\.000000s to 0\.000021s \(start sample 0\)/);
    const after = edge(1, .5, 3 + 1 / 48000);
    assert.match(after.direction, /\[0\.000000–0\.000021s\].*from 2\.500000s to 2\.500021s \(start sample 120000\)/);
    assert.deepEqual([before, after].map(take => {
      const cue = take.dialogueCues![0]!;
      return [cue.startFrame, cue.endFrame, cue.guide!.startSample, cue.guide!.endSample, cue.wholeReading];
    }), [[71, 72, 0, 1, false], [0, 1, 120000, 120001, false]]);
    assert.throws(() => edge(0, 3 - .25 / 48000, 4.5), /shorter than one sample.*neighbouring shot/);
    page.script = { blocks: [{ id: "blk_gate", kind: "dialogue", text: "The gate is open.", speaker: "ade" }] };
    page.shots[0]!.covers = [{ blockId: "blk_gate", textDigest: target.authoredTextHash }];
    page.score = { lines: { blk_gate: { playing: "Fight a smile.", listener: "Reach for the latch." } } };
    page.shots[1]!.promptOverride = { capability: "video", text: "Hold the gate.", sheetVersions: {} };
    const overlap = directTake(world, value, range, range.slots.map(item => item.clipId), 720);
    const direction = { shots: [1], playing: "Fight a smile.", listener: "Reach for the latch." };
    assert.deepEqual(overlap.dialogueCues, [{ ...whole.dialogueCues![0], direction }]);
    assert.match(overlap.direction, /In shot 1 only · Fight a smile/);
    assert.match(overlap.direction, /Hold the gate/);
    const reaction = directTake(world, value, range, [range.slots[1]!.clipId], 720);
    assert.doesNotMatch(reaction.direction, /Fight a smile/);
    assert.deepEqual(reaction.dialogueCues, draft.dialogueCues);
    delete page.shots[1]!.promptOverride;
    const directed = directTake(world, value, range, range.slots.map(item => item.clipId), 720);
    assert.deepEqual(directed.dialogueCues![0]!.direction, { ...direction, shots: [1, 2] });
    delete page.script;
    delete page.shots[0]!.covers;
    delete page.score;
    page.shots[1]!.description = "A pause as @ade speaks from outside.";
    page.shots[1]!.visualFacts = { composition: "other", confirmedAt: AT, onScreenCharacters: [] };
    const castWorld = { ...world, sheets: [{ id: "ade", type: "character", name: "Ade" }] } as WorldBundle;
    const inspect = () => directTake(castWorld, value, range, [range.slots[1]!.clipId], 720);
    const alone = inspect();
    assert.deepEqual(alone.bindings.map(item => item.role), ["composition", "guide"]);
    // Another Ade can appear in the reaction without becoming the person speaking off screen.
    castWorld.sheets.push({ ...castWorld.sheets[0]!, id: "ade-young", name: "ADE" });
    castWorld.referenceKits.push({ sheetId: "ade-young", compilations: [], tiles: [], mainPhoto: { file: "face.jpg" },
      bodyReference: "build", looks: ["coat", "build"].map(id => ({ id, kind: "costume", file: id + ".png" })) } as unknown as WorldBundle["referenceKits"][number]);
    assert.deepEqual(inspect(), alone, "a namesake outside the take changes nothing");
    const listener = page.shots[1]!;
    listener.visualFacts!.onScreenCharacters.push({ characterId: "ade-young", presentation: "face-profile", depth: "midground" });
    listener.looks = [{ sheetId: "ade-young", lookId: "coat" }];
    const together = inspect();
    assert.deepEqual(together.bindings.slice(1).map(item => [item.role, item.subject]), [
      ["face", "ADE (@ade-young)"], ["body", "ADE (@ade-young)"], ["wardrobe", "ADE (@ade-young)"], ["guide", "Ade (@ade)"],
    ]);
    assert.match(together.direction, /ADE \(@ade-young\) in the midground, face in profile/);
    assert.match(together.direction, /A pause as Ade \(@ade\) speaks from outside\./);
    assert.match(together.direction, /Ade \(@ade\) speaks off screen/);
    assert.deepEqual(together.dialogueCues, [{ ...alone.dialogueCues![0], speaker: "Ade (@ade)" }]);
    castWorld.sheets.reverse();
    assert.deepEqual(inspect(), together, "sheet order must not change a quote");
    delete listener.looks;
    delete page.shots[1]!.visualFacts;
    assert.throws(() => directTake(castWorld, value, range, [range.slots[1]!.clipId], 720), /face image.*body image.*wardrobe image/);
    value.performanceReview.selections = {};
    assert.equal(animaticDecision(value, range).ok, false);
  });

  it("distinguishes unplaced shots, empty frames and a placed shot without its picture (#3823)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1" }, { id: "sh_2" }, { id: "sh_3" }, { id: "sh_4" }]);
    const value = production({ scenes: [page], selections: {}, takes: [] });
    const timeline = seedStoryPictureTimeline(value);
    const picture = timeline.tracks.find(track => track.kind === "picture")!;
    const [first, second, third, fourth] = picture.clips;
    const capture = () => captureAnimaticRange(value, [board], page.id);
    value.timeline = { status: "ready", timeline };
    value.selections.sh_3 = { trimInSec: 0, startFrameArtifactId: PLATE };
    picture.clips = [first!, third!];
    const before = structuredClone(timeline);
    const mixed = capture();
    assert.ok(!mixed.ok);
    assert.deepEqual(mixed.layout?.unplaced, [{ shotId: "sh_2", number: 2 }, { shotId: "sh_4", number: 4 }]);
    assert.deepEqual(mixed.layout?.gaps, [{ startFrame: second!.startFrame, endFrame: third!.startFrame }]);
    assert.deepEqual(mixed.pictureGaps?.map(gap => gap.shotId), ["sh_1"]);
    assert.deepEqual(timeline, before);
    value.selections.sh_1 = value.selections.sh_2 = value.selections.sh_4 = value.selections.sh_3;
    picture.clips = [first!, second!, third!];
    const short = capture();
    assert.ok(!short.ok);
    assert.deepEqual(short.layout, { unplaced: [{ shotId: "sh_4", number: 4 }], gaps: [] });
    picture.clips.push(fourth!);
    first!.durationFrames--;
    const frame = capture();
    assert.ok(!frame.ok);
    assert.deepEqual(frame.layout, { unplaced: [], gaps: [{ startFrame: second!.startFrame - 1, endFrame: second!.startFrame }] });
    first!.durationFrames++;
    assert.ok(capture().ok);
  });

  it("reports every missing scene picture without shortening the sound under a three-second gap (#3823)", () => {
    const page = scene("sc_a", 1, [{ id: "sh_1", durationSec: 3 }, { id: "sh_2", durationSec: 2 }]);
    const value = production({ scenes: [page], selections: {}, takes: [] });
    value.meta.frameRate = 24;
    const timeline = seedStoryPictureTimeline(value);
    timeline.tracks.push({ id: "tr_room", kind: "ambience", name: "Room", order: 1, muted: false, clips: [{
      id: "cl_room", startFrame: 0, durationFrames: 120, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: BELLS, label: "Bells" },
    }] });
    value.timeline = { status: "ready", timeline };
    const media = [board, { ...board, id: BELLS, kind: "audio" as const, file: "bells.wav",
      mediaInfo: { hasAudio: true, durationSec: 5 } }];
    const capture = () => captureAnimaticRange(value, media, page.id);
    const preview = () => ok(buildAnimaticPreview({ production: value, timeline: value.timeline!, artifacts: media,
      scope: { kind: "production" }, preset: "review-cut" })).plan;
    const before = preview();
    const missing = capture();
    assert.ok(!missing.ok);
    assert.deepEqual(missing.pictureGaps?.map(gap => [gap.shotId, gap.startFrame, gap.endFrame]),
      [["sh_1", 0, 72], ["sh_2", 72, 120]]);
    assert.ok(missing.pictureGaps?.every(gap => gap.canDraw));
    const room = timeline.tracks.find(track => track.id === "tr_room")!;
    room.temporary = true;
    const guide = capture();
    assert.ok(!guide.ok);
    assert.deepEqual(guide.temporary, [{ name: "Room", clipId: "cl_room", startFrame: 0, endFrame: 120 }]);
    delete room.temporary;
    value.selections.sh_1 = { trimInSec: 0, startFrameArtifactId: PLATE };
    value.selections.sh_2 = { trimInSec: 0, acceptedTakeId: TAKE_A, startFrameArtifactId: PLATE };
    const broken = capture();
    assert.ok(!broken.ok && broken.pictureGaps?.length === 1);
    assert.match(broken.pictureGaps[0]!.repair, /accepted take/);
    assert.ok(!broken.pictureGaps[0]!.canDraw);
    value.selections.sh_2 = { trimInSec: 0, startFrameArtifactId: BELLS };
    const lost = capture();
    assert.ok(!lost.ok && lost.pictureGaps?.length === 1 && !lost.pictureGaps[0]!.canDraw);
    value.selections.sh_2 = { trimInSec: 0, startFrameTakeId: TAKE_A };
    const legacy = capture();
    assert.ok(!legacy.ok && legacy.pictureGaps?.length === 1 && !legacy.pictureGaps[0]!.canDraw);
    value.selections.sh_2 = { trimInSec: 0, startFrameArtifactId: PLATE };
    assert.equal(ok(capture()).range.slots.length, 2);
    assert.equal(before.totalSec, 5);
    assert.equal(audioAtSec(before, 2)[0]?.clipId, "cl_room");
    assert.deepEqual(preview().audio, before.audio);

    // A legacy scene can reuse the ID even when its own shot isn't on the Cut (#718).
    value.scenes.push(scene("sc_b", 2, [{ id: "sh_1" }]));
    const shared = capture();
    assert.ok(!shared.ok);
    assert.deepEqual(shared.pictureGaps?.map(gap => gap.shotId), ["sh_1"]);
    assert.match(shared.pictureGaps![0]!.repair, /share.*ID/i);
    assert.ok(!shared.pictureGaps![0]!.canDraw);
    assert.deepEqual(preview().audio, before.audio);
  });

  it("holds drawings only for unfilmed shots, preserving media, silence, gaps and export (#3822)", () => {
    const value = production();
    value.selections.sh_1!.startFrameArtifactId = PLATE;
    value.selections.sh_2 = { startFrameArtifactId: PLATE, trimInSec: 0 };
    const timeline = seedStoryPictureTimeline(value);
    const input = { production: value, artifacts: [board], timeline: { status: "ready" as const, timeline },
      scope: { kind: "production" as const }, preset: "review-cut" as const };
    const before = structuredClone(input);
    const ordinary = ok(buildRenderPlan(input)).plan;
    const preview = ok(buildAnimaticPreview(input)).plan;
    assert.deepEqual(preview.overlays, [{ path: "artifacts/drawing.png", startSec: 2, endSec: 3.52, still: true }]);
    for (const time of [0, 1.99, 3.52, 8]) assert.deepEqual(pictureAtSec(preview, time), pictureAtSec(ordinary, time));
    assert.deepEqual(preview.audio, ordinary.audio);
    assert.equal(preview.totalSec, ordinary.totalSec);
    assert.deepEqual(input, before);
    assert.deepEqual(ok(buildRenderPlan(input)).plan, ordinary);
    assert.deepEqual(ordinary.overlays, []);
    for (const catalog of [[], [{ ...board, retiredAt: AT }], [{ ...board, production: "another" }],
      [board, { ...board, id: BELLS, supersedes: PLATE }]]) {
      assert.deepEqual(ok(buildAnimaticPreview({ ...input, artifacts: catalog })).plan, ordinary);
    }
    timeline.tracks[0]!.muted = true;
    assert.deepEqual(buildAnimaticPreview(input), buildRenderPlan(input));
    timeline.tracks[0]!.muted = false;
    value.selections.sh_2!.acceptedTakeId = "tk_01J8E0000000000000000000T2";
    assert.deepEqual(buildAnimaticPreview(input), buildRenderPlan(input), "keep a broken acceptance visible");
  });

  it("keeps speech ducking at episode edges without reading an excluded artifact (#895)", () => {
    for (const [episodeId, voiceStartFrame, startSec, endSec] of [["ep_one", 89, 0, 3.52], ["ep_two", 60, 3.52, 9.52]] as const) {
      const value = production(), timeline = seedStoryPictureTimeline(value);
      timeline.migratedCut = true;
      timeline.tracks.push({ id: "tr_voice", kind: "dialogue", name: "Voice", order: 1, muted: false, clips: [{
        id: "cl_voice", startFrame: voiceStartFrame, durationFrames: 25, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Voice" },
      }] }, { id: "tr_music", kind: "music", name: "Music", order: 2, muted: false, clips: [{
        id: "cl_music", startFrame: 0, durationFrames: 238, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: SONG, label: "Music" },
      }] });
      const scope = { kind: "episode" as const, episodeId }, state = { status: "ready" as const, timeline };
      const full = ok(buildRenderPlan({ production: value, artifacts, timeline: state, scope: { kind: "production" }, preset: "review-cut" }));
      const expected = windowPlan(full.plan, startSec, endSec, scope);
      for (const catalog of [artifacts, artifacts.filter(artifact => artifact.id !== BELLS),
        artifacts.map(artifact => artifact.id === BELLS ? { ...artifact, production: "another-production" } : artifact)]) {
        const result = ok(buildRenderPlan({ production: value, artifacts: catalog, timeline: state, scope, preset: "review-cut" }));
        assert.deepEqual(result.plan, expected);
        assert.ok(!result.plan.audio.some(item => item.clipId === "cl_voice"));
      }
      const edge = episodeId === "ep_one" ? endSec - 0.01 : 0;
      assert.ok(audioAtSec(expected, edge).find(item => item.clipId === "cl_music")!.effectiveGainDb < 0);
    }
  });

  it("keeps the pre-lap over a split shot without accepting a second placement (#3818)", () => {
    const value = production();
    value.meta.kind = "film";
    const timeline = seedStoryPictureTimeline(value);
    const first = basePictureTrack(timeline)!.clips[0]!;
    const parts = applyTimelineCommands(timeline, [
      { kind: "split", clipId: first.id, atFrame: first.durationFrames - 1, newClipId: "cl_last" },
    ]);
    value.timeline = { status: "ready", timeline: parts };
    const early = () => calculateDialogueTiming(dialogueSlots(value).find(slot => slot.shotId === "sh_2")!, 1, -.25);
    assert.ok(early().ok);
    const last = basePictureTrack(parts)!.clips.find(clip => clip.id === "cl_last")!;
    const count = () => dialogueSlots(value).filter(slot => slot.shotId === "sh_1").length;
    assert.equal(count(), 1);
    last.sourceInFrames--;
    assert.equal(count(), 2, "the same source frame plays twice");
    last.sourceInFrames++;
    last.visualOriginId = last.id;
    assert.equal(count(), 2, "an independent copy stays a separate placement");
    assert.equal(early().ok, false);
    last.visualOriginId = first.id;
    last.speed = 1.5;
    assert.equal(count(), 2, "the second piece runs at a different speed");
    delete last.speed;
    last.reverse = true;
    assert.equal(count(), 2, "the second piece plays backwards");
    delete last.reverse;
    value.meta.kind = "microdrama";
    assert.equal(count(), 2, "leave other production workflows alone");
    value.meta.kind = "film";
    for (const clip of basePictureTrack(parts)!.clips) if (clip.id !== first.id) clip.startFrame++;
    assert.equal(count(), 2, "even a one-frame gap breaks continuity");
  });

  it("offers a pre-lap only across touching pictures in the same scene (#3820)", () => {
    const value = production();
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const early = (shotId: string) => calculateDialogueTiming(dialogueSlots(value).find(s => s.shotId === shotId)!, 1, -.25);
    assert.equal(early("sh_2").ok, false, "leave the microdrama workflow unchanged");
    value.meta.kind = "series";
    assert.equal(early("sh_1").ok, false);
    assert.equal(early("sh_2").ok, true);
    assert.equal(early("sh_3").ok, false, "different episode");
    const first = basePictureTrack(timeline)!.clips.find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_1")!;
    first.durationFrames--;
    assert.equal(early("sh_2").ok, false, "one frame without picture");
  });

  it("keeps a ready scene and episode playable when a distant reading is missing (#3823)", () => {
    const value = production({ selections: {}, takes: [] });
    value.meta.kind = "series";
    for (const id of ["sh_1", "sh_2", "sh_3", "sh_4"]) value.selections[id] = { startFrameArtifactId: PLATE, trimInSec: 0 };
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const scene = (id: string) => captureAnimaticRange(value, [board], id);
    const episode = (episodeId: string) => buildAnimaticPreview({ production: value, timeline: value.timeline, artifacts: [board],
      scope: { kind: "episode", episodeId }, preset: "review-cut" });
    const ready = ok(scene("sc_b")), expected = ok(episode("ep_two"));
    const clip = { id: "cl_missing", startFrame: 0, durationFrames: 25, sourceInFrames: 0,
      source: { kind: "performance", performanceId: "pf_01J8G0000000000000000000P1", shotId: "sh_1", sourceHash: board.hash,
        label: "Missing line", leadInSec: 0, timing: DialogueTimingIntentSchema.parse({}) } } satisfies TimelineClip;
    timeline.tracks.push({ id: "tr_dialogue", kind: "dialogue", name: "Dialogue", order: 1, muted: false, clips: [clip] });
    const missing = scene("sc_a");
    assert.ok(!missing.ok);
    assert.match(missing.reason, /Cut frames 0–24 · .*recording is missing/);
    assert.equal(episode("ep_one").ok, false);
    assert.equal(buildAnimaticPreview({ production: value, timeline: value.timeline, artifacts: [board],
      scope: { kind: "production" }, preset: "review-cut" }).ok, false);
    assert.deepEqual(ok(scene("sc_b")), ready);
    assert.deepEqual(ok(episode("ep_two")), expected);
    const picture = basePictureTrack(timeline)!.clips.find(item => item.source.kind === "shot" && item.source.shotId === "sh_3")!;
    picture.performanceSourceClipId = clip.id;
    assert.equal(scene("sc_b").ok, false, "a picture in this scene names the missing master");
    delete picture.performanceSourceClipId;
    clip.source.timing.overflow = { mode: "overlap", withShotId: "sh_3" };
    assert.equal(scene("sc_b").ok, false, "keep the named partner");
    clip.source.timing.overflow = { mode: "forbid" };
    timeline.mix = { ...timeline.mix, releaseMs: 3000 };
    assert.equal(scene("sc_b").ok, false, "the director extended the speech release");
    timeline.mix.releaseMs = DEFAULT_MIX.releaseMs;
    clip.source.shotId = "sh_3";
    assert.equal(scene("sc_b").ok, false, "the shot still needs its recording after an edit moved the clip");
    clip.source.shotId = "sh_2";
    clip.startFrame = 50;
    clip.durationFrames = 37;
    assert.equal(scene("sc_b").ok, false, "speech release can still duck the next scene");
    clip.durationFrames = 39;
    assert.equal(scene("sc_b").ok, false, "one frame crosses into the next scene");
    clip.source.shotId = "sh_4";
    clip.startFrame = 188;
    assert.equal(scene("sc_a").ok, true, "an unavailable later line stays in its own scene too");
    clip.source.shotId = "sh_3";
    clip.startFrame = 88;
    assert.equal(scene("sc_a").ok, false, "the next line can duck the end of this scene");
  });

  it("retains mutual dialogue approval across an episode boundary without delivering the partner's excluded sound (#895)", () => {
    const value = production();
    const timeline = seedStoryPictureTimeline(value);
    value.timeline = { status: "ready", timeline };
    const clips: TimelineClip[] = [];
    for (const [shotId, partner, startFrame, durationSec, suffix] of [["sh_2", "sh_3", 50, 2, "1"], ["sh_3", "sh_2", 88, 1, "2"]] as const) {
      const id = `pf_01J8G0000000000000000000P${suffix}`, hash = `sha256:${suffix.repeat(64)}`;
      const technical = { container: "wav", codec: "pcm_s16le", sampleFormat: "s16", sampleRateHz: 48000, channels: 1, bitDepth: 16, durationSec, sizeBytes: 96000 * durationSec };
      value.performances.push(PerformanceRecordSchema.parse({ id, kind: "scratch", file: `sha256-${suffix.repeat(64)}.wav`, createdAt: AT, recordedAt: AT,
        target: { productionId: value.meta.id, sceneId: shotId === "sh_2" ? "sc_a" : "sc_b", sceneVersion: 1, shotId, speakerSheetId: "speaker", authoredTextHash: hash },
        captureAcknowledgement: { basis: "self", statementVersion: 1, at: AT },
        provenance: { schemaVersion: 1, source: { kind: "performance-recording", productionId: value.meta.id, performanceId: id, sourceFile: "capture.wav", sourceMediaHash: hash },
          sourceTechnical: technical, outputHash: hash, outputTechnical: technical, preparation: [], createdAt: AT,
          qualityReport: { schemaVersion: 1, sourceHash: hash, analyzer: { id: "arke-pcm-qc", version: 1, policyVersion: 1 }, analyzedAt: AT, technical,
            measurements: Object.fromEntries(Object.keys(AudioQcReportSchema.shape.measurements.shape).map(key => [key, null])),
            checks: Object.fromEntries(Object.keys(AudioQcReportSchema.shape.checks.shape).map(key => [key, { outcome: "unavailable", code: "fixture" }])),
          },
        },
      }));
      clips.push({ id: `cl_dialogue-${suffix}`, startFrame, durationFrames: durationSec * 25, sourceInFrames: 0,
        source: { kind: "performance", performanceId: id, shotId, sourceHash: hash, label: shotId, leadInSec: 0,
          timing: DialogueTimingIntentSchema.parse({ overflow: { mode: "overlap", withShotId: partner } }) } });
    }
    // Performance overlaps live on separate lanes, as the atomic placement command writes them.
    clips.forEach((clip, index) => timeline.tracks.push({ id: `tr_dialogue-${index}`, kind: "dialogue", name: "Dialogue", order: index + 1, muted: false, clips: [clip] }));
    const input = { production: value, artifacts, timeline: value.timeline, preset: "review-cut" as const };
    const full = ok(buildRenderPlan({ ...input, scope: { kind: "production" } }));
    for (const [episodeId, startSec, endSec] of [["ep_one", 0, 3.52], ["ep_two", 3.52, 9.52]] as const) {
      const scope = { kind: "episode" as const, episodeId };
      assert.deepEqual(ok(buildRenderPlan({ ...input, scope })).plan, windowPlan(full.plan, startSec, endSec, scope));
    }
    const first = ok(buildRenderPlan({ ...input, scope: { kind: "episode", episodeId: "ep_one" } }));
    assert.deepEqual(first.plan.audio.filter(item => item.role === "dialogue").map(item => item.clipId), ["cl_dialogue-1"]);
    value.selections.sh_2 = { startFrameArtifactId: PLATE, trimInSec: 0 };
    const previewInput = { ...input, artifacts: [board] };
    const episode = ok(buildAnimaticPreview({ ...previewInput, scope: { kind: "episode", episodeId: "ep_one" } })).plan;
    assert.deepEqual(episode.audio, first.plan.audio);
    assert.deepEqual(episode.overlays, [{ path: "artifacts/drawing.png", startSec: 2, endSec: 3.52, still: true }]);
    const range = { kind: "range" as const, startFrame: 75, endFrame: 88 };
    const partial = ok(buildAnimaticPreview({ ...previewInput, scope: range })).plan;
    assert.deepEqual(partial, windowPlan(episode, 3, 3.52, range));
    assert.equal(partial.audio.find(item => item.clipId === "cl_dialogue-1")!.sourceInSec, 1);
    const source = clips[1]!.source; assert.ok(source.kind === "performance");
    source.timing.overflow = { mode: "forbid" };
    const refused = buildRenderPlan({ ...input, scope: { kind: "episode", episodeId: "ep_one" } });
    assert.ok(!refused.ok); assert.match(refused.reason, /mutual approval/);
  });

  for (const lane of ["base", "overlay", "audio"] as const) {
    it(`ignores unavailable ${lane} media outside an episode, but refuses it inside (#895)`, () => {
      const value = production();
      const timeline = seedStoryPictureTimeline(value);
      timeline.migratedCut = true;
      const artifactId = lane === "audio" ? BELLS : PLATE;
      const clip = { id: "cl_scoped" as const, startFrame: 250, durationFrames: 25, sourceInFrames: 0,
        source: { kind: "artifact" as const, artifactId, label: "Scoped media" } };
      if (lane === "base") timeline.tracks[0]!.clips.push(clip);
      else timeline.tracks.push({ id: "tr_scoped", kind: lane === "audio" ? "audio" : "picture", name: "Scoped", order: 10, muted: false, clips: [clip] });
      const scope = { kind: "episode" as const, episodeId: "ep_one" };
      const state = { status: "ready" as const, timeline };
      const expected = ok(buildRenderPlan({ production: value, artifacts, timeline: state, scope, preset: "review-cut" }));
      const catalogs = [artifacts.filter(artifact => artifact.id !== artifactId),
        artifacts.map(artifact => artifact.id === artifactId ? { ...artifact, production: "another-production" } : artifact)];
      for (const catalog of catalogs) {
        assert.deepEqual(buildRenderPlan({ production: value, artifacts: catalog, timeline: state, scope, preset: "review-cut" }), expected);
        assert.equal(buildRenderPlan({ production: value, artifacts: catalog, timeline: state, scope: { kind: "production" }, preset: "review-cut" }).ok, false);
      }
      clip.startFrame = lane === "base" ? 25 : 0;
      if (lane === "base") timeline.tracks[0]!.clips.find(candidate => candidate.id === "cl_sh-1")!.durationFrames = 25;
      for (const catalog of catalogs) {
        const refused = buildRenderPlan({ production: value, artifacts: catalog, timeline: state, scope, preset: "review-cut" });
        assert.ok(!refused.ok); assert.match(refused.reason, /Scoped media cites /);
      }
    });
  }

  it("ignores unmigrated legacy overlays outside a saved episode window (#895)", () => {
    const value = production({ cut: { audio: [], overlays: [{ id: "ov_01J8G0000000000000000000B1", artifactId: PLATE, startSec: 6, endSec: 7, lane: 0, audio: "keep" }] } });
    const timeline = { status: "ready" as const, timeline: seedStoryPictureTimeline(value) };
    const scope = { kind: "episode" as const, episodeId: "ep_one" };
    assert.ok(buildRenderPlan({ production: value, artifacts: [], timeline, scope, preset: "review-cut" }).ok);
    value.cut.overlays[0]!.startSec = 1;
    const refused = buildRenderPlan({ production: value, artifacts: [], timeline, scope, preset: "review-cut" });
    assert.ok(!refused.ok); assert.match(refused.reason, /which this world does not have/);
  });

  it("derives a contiguous episode range and refuses an interleaved one by name", () => {
    const value = production();
    const seeded = seedStoryPictureTimeline(value);
    assert.deepEqual(episodeTimelineRange(value, seeded, "ep_one"), { ok: true, startFrame: 0, endFrame: 88 });
    assert.deepEqual(episodeTimelineRange(value, seeded, "ep_two"), { ok: true, startFrame: 88, endFrame: 238 });
    // sh_3 (episode two) moves between sh_1 and sh_2: episode one is no longer one range.
    const interleaved = applyTimelineCommands(seeded, [{ kind: "move-to-order", clipId: "cl_sh-3", index: 1 }]);
    const refused = episodeTimelineRange(value, interleaved, "ep_one");
    assert.deepEqual(refused, { ok: false, reason: "one is interleaved with sh_3 (two); an episode delivers one contiguous range" });
    // Episode two is interleaved from its side as well: sh_2 now sits between sh_3 and sh_4.
    assert.deepEqual(episodeTimelineRange(value, interleaved, "ep_two"), { ok: false, reason: "two is interleaved with sh_2 (one); an episode delivers one contiguous range" });
    // Moving the whole of episode two ahead of episode one keeps both contiguous.
    const swapped = applyTimelineCommands(seeded, [
      { kind: "move-to-order", clipId: "cl_sh-3", index: 0 },
      { kind: "move-to-order", clipId: "cl_sh-4", index: 1 },
    ]);
    assert.deepEqual(episodeTimelineRange(value, swapped, "ep_two"), { ok: true, startFrame: 0, endFrame: 150 });
    assert.deepEqual(episodeTimelineRange(value, swapped, "ep_one"), { ok: true, startFrame: 150, endFrame: 238 });
    const emptied = applyTimelineCommands(seeded, [{ kind: "delete", clipId: "cl_sh-1" }, { kind: "delete", clipId: "cl_sh-2" }]);
    assert.deepEqual(episodeTimelineRange(value, emptied, "ep_one"), { ok: false, reason: "one has no Picture clips on the timeline", empty: true });
    assert.equal(episodeTimelineRange(value, seeded, "ep_nine").ok, false);
  });

  it("finds an episode laid out from whole takes, as the Cut's scene stretches do", () => {
    // Boards: one take covers both shots of a scene. Counting shot clips alone, both episodes had
    // "no Picture clips" and Export episode refused a cut the scene bands showed laid out.
    const value = production({ takes: [{ ...take(TAKE_A, "sh_1"), coversShots: ["sh_1", "sh_2"] }, { ...take(TAKE_C, "sh_3"), coversShots: ["sh_3", "sh_4"] }] });
    const board = (id: `cl_${string}`, takeId: string, startFrame: number, durationFrames: number) =>
      ({ kind: "place", trackId: "tr_picture", clip: { id, startFrame, durationFrames, sourceInFrames: 0, source: { kind: "take", takeId, label: id } } }) as TimelineClipCommand;
    const cleared = applyTimelineCommands(seedStoryPictureTimeline(value), (["cl_sh-1", "cl_sh-2", "cl_sh-3", "cl_sh-4"] as const).map((clipId): TimelineClipCommand => ({ kind: "delete", clipId })));
    const boards = applyTimelineCommands(cleared, [board("cl_one", TAKE_A, 0, 75), board("cl_two", TAKE_C, 75, 150)]);
    assert.deepEqual(episodeTimelineRange(value, boards, "ep_one"), { ok: true, startFrame: 0, endFrame: 75 });
    assert.deepEqual(episodeTimelineRange(value, boards, "ep_two"), { ok: true, startFrame: 75, endFrame: 225 });
    // A take is named as an intruder as a shot is: episode one's board laid between two of episode two's.
    const inside = applyTimelineCommands(cleared, [board("cl_two_a", TAKE_C, 0, 50), board("cl_one", TAKE_A, 50, 25), board("cl_two_b", TAKE_C, 75, 50)]);
    assert.deepEqual(episodeTimelineRange(value, inside, "ep_two"), { ok: false, reason: "two is interleaved with cl_one (one); an episode delivers one contiguous range" });
    // A take covering scenes of two episodes belongs to neither, and stands in either's way.
    const across = production({ takes: [{ ...take(TAKE_A, "sh_1"), coversShots: ["sh_1"] }, { ...take(TAKE_C, "sh_3"), coversShots: ["sh_2", "sh_3"] }] });
    const straddle = applyTimelineCommands(cleared, [board("cl_one", TAKE_A, 0, 50), board("cl_mid", TAKE_C, 50, 60), board("cl_end", TAKE_A, 110, 25)]);
    assert.deepEqual(episodeTimelineRange(across, straddle, "ep_one"), { ok: false, reason: "one is interleaved with cl_mid (no episode); an episode delivers one contiguous range" });
  });

  it("counts a take across two scenes of one episode as that episode's clip, though it is neither scene's (codex on PR 3688)", () => {
    // Both scenes in episode one; one take covers sh_2 (scene a) and sh_3 (scene b), so clipSceneIds gives it no scene.
    const value = production({ episodes: [episode("ep_one", 1, ["sc_a", "sc_b"])],
      takes: [{ ...take(TAKE_A, "sh_1"), coversShots: ["sh_1"] }, { ...take(TAKE_C, "sh_3"), coversShots: ["sh_2", "sh_3"] }] });
    const board = (id: `cl_${string}`, takeId: string, startFrame: number, durationFrames: number) =>
      ({ kind: "place", trackId: "tr_picture", clip: { id, startFrame, durationFrames, sourceInFrames: 0, source: { kind: "take", takeId, label: id } } }) as TimelineClipCommand;
    const cleared = applyTimelineCommands(seedStoryPictureTimeline(value), (["cl_sh-1", "cl_sh-2", "cl_sh-3", "cl_sh-4"] as const).map((clipId): TimelineClipCommand => ({ kind: "delete", clipId })));
    const across = applyTimelineCommands(cleared, [board("cl_across", TAKE_C, 0, 100)]);
    assert.deepEqual(episodePictureClips(value, across, "ep_one").map(clip => clip.id), ["cl_across"]);
    assert.deepEqual(episodeTimelineRange(value, across, "ep_one"), { ok: true, startFrame: 0, endFrame: 100 });
    // Nothing of it on the timeline is the one refusal that says only that.
    assert.deepEqual(episodeTimelineRange(value, cleared, "ep_one"), { ok: false, reason: "one has no Picture clips on the timeline", empty: true });
  });

  it("windows the production plan to an episode so every scope agrees at named frames", () => {
    const value = production({
      cut: {
        audio: [],
        overlays: [{ id: "ov_01J8G0000000000000000000B1", artifactId: PLATE, startSec: 3, endSec: 5, lane: 0, audio: "keep" }],
      },
    });
    const seeded = seedStoryPictureTimeline(value);
    const timeline = applyTimelineCommands(seeded, [
      { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
      { kind: "place", trackId: "tr_music", clip: { id: "cl_bed", startFrame: 50, durationFrames: 150, sourceInFrames: 0, source: { kind: "artifact", artifactId: BELLS, label: "bells" }, gainDb: -3 } },
      { kind: "add-subtitle-track", trackId: "tr_subs-en", name: "English", language: "en" },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_1", text: "Across the cut", startFrame: 75, endFrame: 125 } },
    ]);
    const state = { status: "ready" as const, timeline };
    const whole = ok(buildRenderPlan({ production: value, artifacts, timeline: state, scope: { kind: "production" }, preset: "review-cut", subtitles: { trackId: "tr_subs-en", mode: "burn-in" } })).plan;
    const two = ok(buildRenderPlan({ production: value, artifacts, timeline: state, scope: { kind: "episode", episodeId: "ep_two" }, preset: "review-cut", subtitles: { trackId: "tr_subs-en", mode: "burn-in" } })).plan;
    assert.deepEqual(two.range, { startSec: 3.52, endSec: 9.52 });
    assert.equal(two.totalSec, 6);
    assert.equal(two.scope.kind, "episode");
    for (const offset of [0, 0.2, 1, 1.4, 2, 3.9, 5.9]) {
      const inWhole = pictureAtSec(whole, 3.52 + offset);
      const inTwo = pictureAtSec(two, offset);
      assert.deepEqual(inTwo && { path: inTwo.path, sourceSec: Math.round(inTwo.sourceSec * 1000), layer: inTwo.layer }, inWhole && { path: inWhole.path, sourceSec: Math.round(inWhole.sourceSec * 1000), layer: inWhole.layer }, `picture at +${offset}s`);
      assert.deepEqual(
        audioAtSec(two, offset).map((clip) => [clip.path, Math.round(clip.effectiveGainDb * 100), Math.round((clip.sourceInSec + (offset - clip.startSec)) * 1000)]),
        audioAtSec(whole, 3.52 + offset).map((clip) => [clip.path, Math.round(clip.effectiveGainDb * 100), Math.round((clip.sourceInSec + (3.52 + offset - clip.startSec)) * 1000)]),
        `sound at +${offset}s`,
      );
      assert.equal(cueAtSec(two, offset)?.text ?? null, cueAtSec(whole, 3.52 + offset)?.text ?? null, `cue at +${offset}s`);
    }
    // The plate straddles the cut: its head is gone, the rest is there, held as a still.
    assert.deepEqual(two.overlays, [{ path: "artifacts/plate.png", startSec: 0, endSec: 1.48, still: true }]);
    // The bed started 1.52s before the episode: it enters 1.52s into its source.
    assert.deepEqual(two.audio.map((clip) => [clip.startSec, Math.round(clip.endSec * 100) / 100, Math.round(clip.sourceInSec * 100) / 100]), [[0, 4, 0], [0, 4.48, 1.52]]);
    assert.deepEqual(two.burnIn?.cues.map((cue) => [Math.round(cue.startSec * 100) / 100, Math.round(cue.endSec * 100) / 100]), [[0, 1.48]]);
    const graph = buildFfmpegArgs(two, "/w", "/out.mp4", "/f.ttf");
    assert.match(graph[graph.indexOf("-filter_complex") + 1]!, /concat=n=2:v=1:a=0/, "the two episode-two shots and nothing of episode one");
    const refused = buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: applyTimelineCommands(timeline, [{ kind: "move-to-order", clipId: "cl_sh-3", index: 1 }]) }, scope: { kind: "episode", episodeId: "ep_one" }, preset: "master" });
    assert.deepEqual(refused, { ok: false, reason: "episode export refused: one is interleaved with sh_3 (two); an episode delivers one contiguous range" });
  });

  it("seeds a music-timed assembly from the anchors and mixes the master with the edited picture", () => {
    const spine: ProductionSpine = {
      schemaVersion: 1,
      revision: 3,
      trackArtifactId: SONG,
      markers: [],
      anchors: {
        sh_3: { startSec: 4, endSec: 9, clipAudio: { mode: "keep-diegetic", gainDb: -12 } },
        sh_1: { startSec: 1, endSec: 5, clipAudio: { mode: "mute" } },
        sh_9: { startSec: 10, endSec: 11, clipAudio: { mode: "mute" } },
      },
      updatedAt: AT,
    };
    const value = production({ spine, episodes: [] });
    const seeded = seedSpinePictureTimeline(value, spine, 12);
    assert.deepEqual(
      seeded.tracks[0]!.clips.map((clip) => [clip.id, clip.startFrame, clip.durationFrames, clip.audio, clip.gainDb]),
      [
        ["cl_sh-1", 25, 100, "mute", undefined],
        ["cl_sh-3", 125, 100, "keep", -12],
      ],
      "anchors in play order, the later one starting where the earlier ends; a deleted shot is no clip",
    );
    assert.equal(seeded.tracks[0]!.endFrame, 300, "the picture track remembers the song's end");
    assert.deepEqual(seeded.tracks[1]!.clips.map((clip) => [clip.id, clip.startFrame, clip.durationFrames]), [["cl_master", 0, 300]]);
    assert.equal(seeded.tracks[1]!.kind, "audio");

    const print = spineTimelineFingerprint(value, spine, 12);
    assert.match(print, /^spine-picture-v1:[0-9a-f]{16}$/);
    assert.notEqual(print, spineTimelineFingerprint(value, spine, 13), "the measured length is part of the source");
    assert.notEqual(print, spineTimelineFingerprint(value, { ...spine, anchors: { ...spine.anchors, sh_1: { startSec: 2, endSec: 5, clipAudio: { mode: "mute" } } } }, 12));
    assert.equal(timelineSourceFingerprint(value, null), null, "an unmeasured master has no first assembly");
    assert.equal(timelineSourceFingerprint(value, 12), print);
    assert.match(timelineSourceFingerprint(production(), null) ?? "", /^story-picture-v1:/);

    assert.equal(buildRenderPlan({ production: value, artifacts, timeline: { status: "absent" }, scope: { kind: "production" }, preset: "master" }).ok, false, "absent still means the spine plan");
    const plan = ok(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: seeded }, scope: { kind: "production" }, preset: "master" })).plan;
    assert.equal(plan.totalSec, 12, "the song is the film's length");
    assert.deepEqual(plan.items.map((item) => [item.type, Math.round(item.durationSec * 100) / 100]), [["black", 1], ["clip", 4], ["clip", 4], ["black", 3]]);
    assert.deepEqual(
      plan.audio.map((clip) => [clip.clipId, clip.role, clip.gainDb, clip.startSec, clip.endSec]),
      [
        ["cl_sh-3", "picture", -12, 5, 9],
        ["cl_master", "music", 0, 0, 12],
      ],
      "the kept diegetic sound rides under the master at its stated gain; the muted shot is silent",
    );
    // Edited picture order is what the music-timed delivery mixes the master with (R-32).
    const edited = applyTimelineCommands(seeded, [{ kind: "move-adjacent", clipId: "cl_sh-3", direction: "earlier" }]);
    const editedPlan = ok(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: edited }, scope: { kind: "production" }, preset: "master" })).plan;
    assert.equal(pictureAtSec(editedPlan, 2)?.path, `productions/bell-watch/takes/${TAKE_C}/clip.mp4`);
    assert.equal(editedPlan.audio.find((clip) => clip.clipId === "cl_master")?.endSec, 12);
  });

  it("windows nothing when the range is empty and keeps a full-range window identical", () => {
    const value = production();
    const plan = ok(buildRenderPlan({ production: value, artifacts, timeline: { status: "ready", timeline: seedStoryPictureTimeline(value) }, scope: { kind: "production" }, preset: "review-cut" })).plan;
    const same = windowPlan(plan, 0, plan.totalSec, { kind: "production" });
    assert.deepEqual(same.items, plan.items);
    assert.equal(same.totalSec, plan.totalSec);
    const none = windowPlan(plan, 2, 2, { kind: "production" });
    assert.deepEqual(none.items, []);
    assert.equal(none.totalSec, 0);
  });
});

/**
 * A stretch of the cut alone (issue 3427): the frames asked for, windowed out of the whole cut's
 * plan as an episode is, so a shot, a room's fade or a cue that crosses an edge is cut there and
 * plays in the stretch as it plays at those frames of the whole film.
 */
describe("a stretch of the cut alone (issue 3427)", () => {
  // A room laid from 1 s to 8 s, fading in and out over 3 s each, and cues before, across the start
  // of, inside, across the end of and after the stretch from frame 75 (3 s) to frame 150 (6 s).
  const film = () => {
    const value = production();
    const timeline = applyTimelineCommands(seedStoryPictureTimeline(value), [
      { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
      { kind: "place", trackId: "tr_room", clip: { id: "cl_room", startFrame: 25, durationFrames: 175, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Room" }, gainDb: -6, soundFade: { inFrames: 75, outFrames: 75, power: true } } },
      { kind: "add-subtitle-track", trackId: "tr_subs-en", name: "English", language: "en" },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_before", text: "Before", startFrame: 0, endFrame: 40 } },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_start", text: "Across the start", startFrame: 60, endFrame: 100 } },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_inside", text: "Inside", startFrame: 110, endFrame: 130 } },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_end", text: "Across the end", startFrame: 140, endFrame: 200 } },
      { kind: "add-cue", trackId: "tr_subs-en", cue: { id: "cu_after", text: "After", startFrame: 210, endFrame: 230 } },
    ]);
    return { production: value, artifacts, timeline: { status: "ready" as const, timeline }, preset: "review-cut" as const,
      subtitles: { trackId: "tr_subs-en" as const, mode: "burn-in+sidecar" as const, sidecar: "srt" as const } };
  };
  const stretch = (startFrame: number, endFrame: number) => ({ kind: "range" as const, startFrame, endFrame });
  const rounded = (value: number) => Math.round(value * 1000) / 1000;

  it("is the whole cut's plan windowed to its frames, with what crosses an edge cut there and shifted to its start", () => {
    const input = film(), scope = stretch(75, 150);
    const whole = ok(buildRenderPlan({ ...input, scope: { kind: "production" } })).plan;
    const part = ok(buildRenderPlan({ ...input, scope })).plan;
    assert.deepEqual(part, windowPlan(whole, 3, 6, scope), "windowed as an episode is, so the two can never disagree");
    assert.deepEqual([part.range, part.totalSec, part.scope], [{ startSec: 3, endSec: 6 }, 3, scope]);
    // The end of sh_2's slate and the start of sh_3's take, and nothing of the shots either side.
    assert.deepEqual(part.items.map((item) => [item.type, rounded(item.durationSec)]), [["slate", 0.52], ["clip", 2.48]]);
    // The room began 2 s before the stretch: it enters 2 s into its file, two thirds up its fade in,
    // and the stretch ends one third down its fade out. Neither fade is cut to the stretch.
    const room = part.audio.find((clip) => clip.clipId === "cl_room")!;
    assert.deepEqual([room.startSec, room.endSec, room.sourceInSec, room.fadeIn, room.fadeOut],
      [0, 3, 2, { startSec: -2, durationSec: 3, power: true }, { startSec: 2, durationSec: 3, power: true }]);
    assert.deepEqual(part.audio.map((clip) => clip.clipId).sort(), ["cl_room", "cl_sh-3"], "sh_1's sound is not in it");
    for (const offset of [0, 0.4, 0.52, 1.5, 2, 2.6, 2.96]) {
      const sounding = (plan: RenderPlan, sec: number) => audioAtSec(plan, sec).map((clip) =>
        [clip.path, Math.round(clip.fade * 1000), Math.round(clip.effectiveGainDb * 100), Math.round((clip.sourceInSec + sec - clip.startSec) * 1000)]);
      assert.deepEqual(sounding(part, offset), sounding(whole, 3 + offset), `sound at +${offset}s`);
      assert.equal(cueAtSec(part, offset)?.text ?? null, cueAtSec(whole, 3 + offset)?.text ?? null, `cue at +${offset}s`);
      assert.equal(pictureAtSec(part, offset)?.path ?? null, pictureAtSec(whole, 3 + offset)?.path ?? null, `picture at +${offset}s`);
    }
    // Burned in and as a sidecar alike: clipped at both edges, counted from the stretch's start.
    const cues = [["Across the start", 0, 1], ["Inside", 1.4, 2.2], ["Across the end", 2.6, 3]];
    assert.deepEqual(part.subtitles!.cues.map((cue) => [cue.text, rounded(cue.startSec), rounded(cue.endSec)]), cues);
    assert.deepEqual(part.burnIn!.cues.map((cue) => [cue.text, rounded(cue.startSec), rounded(cue.endSec)]), cues);
    assert.match(serializeTimedText(part.subtitles!.cues, "srt"), /^1\n00:00:00,000 --> 00:00:01,000\nAcross the start\n/);
    const graph = buildFfmpegArgs(part, "/w", "/out.mp4", "/f.ttf");
    assert.match(graph[graph.indexOf("-filter_complex") + 1]!, /concat=n=2:v=1:a=0/, "the slate's end and the take's start, and nothing else");
  });

  it("from the cut's first frame to its last is the whole cut", () => {
    const input = film();
    const whole = ok(buildRenderPlan({ ...input, scope: { kind: "production" } })).plan;
    assert.equal(cutEndFrame(whole), 238);
    const all = ok(buildRenderPlan({ ...input, scope: stretch(0, 238) })).plan;
    assert.deepEqual({ ...all, scope: whole.scope }, whole);
  });

  it("refuses an empty stretch, one turned round, one past the cut's end and one with no saved timeline, in words", () => {
    const input = film();
    const refusal = (scope: ReturnType<typeof stretch>, timeline: TimelineState = input.timeline) => {
      const result = buildRenderPlan({ ...input, timeline, scope });
      assert.ok(!result.ok, JSON.stringify(scope));
      return result.reason;
    };
    assert.equal(refusal(stretch(75, 75)), "The stretch is empty: it starts and ends at frame 75");
    assert.equal(refusal(stretch(150, 75)), "The stretch ends at frame 75, before it starts at frame 150");
    assert.equal(refusal(stretch(200, 239)), "The stretch runs to frame 239, past the end of the cut at frame 238");
    assert.equal(refusal(stretch(300, 400)), "The stretch runs to frame 400, past the end of the cut at frame 238");
    assert.equal(refusal(stretch(0, 25), { status: "absent" }), CUT_RANGE_NEEDS_TIMELINE);
  });

  it("is not refused for a file missing outside it, and is for one missing inside it", () => {
    const input = film();
    input.timeline.timeline.migratedCut = true;
    input.timeline.timeline.tracks.push({ id: "tr_plates", kind: "picture", name: "Plates", order: 9, muted: false,
      clips: [{ id: "cl_plate", startFrame: 200, durationFrames: 25, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } }] });
    const missing = { ...input, artifacts: artifacts.filter((artifact) => artifact.id !== PLATE) };
    assert.equal(buildRenderPlan({ ...missing, scope: { kind: "production" } }).ok, false, "the whole film cannot go");
    assert.ok(buildRenderPlan({ ...missing, scope: stretch(75, 150) }).ok, "the stretch before the plate can");
    const refused = buildRenderPlan({ ...missing, scope: stretch(150, 238) });
    assert.ok(!refused.ok); assert.match(refused.reason, /Plate cites /);
  });

  it("keeps the cut as long as it was when a picture outside it is left out (codex on PR 3429)", () => {
    // A still to frame 100, a plate over black from 200 to 250 and a bell under the black between.
    const value = production(), STILL = "ar_01J8G0000000000000000000A9";
    const catalog: RenderArtifact[] = [...artifacts, { id: STILL, file: "still.png", kind: "image" }];
    const timeline = applyTimelineCommands(seedEmptyPictureTimeline(value), [
      { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 100, sourceInFrames: 0, source: { kind: "artifact", artifactId: STILL, label: "Still" } } },
      { kind: "add-track", trackId: "tr_upper", trackKind: "picture", name: "Upper" },
      { kind: "place", trackId: "tr_upper", clip: { id: "cl_plate", startFrame: 200, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLATE, label: "Plate" } } },
      { kind: "add-track", trackId: "tr_bell", trackKind: "audio", name: "Bell" },
      { kind: "place", trackId: "tr_bell", clip: { id: "cl_bell", startFrame: 100, durationFrames: 100, sourceInFrames: 0, source: { kind: "artifact", artifactId: BELLS, label: "Bell" } } },
    ]);
    const state = { status: "ready" as const, timeline }, scope = stretch(100, 150);
    const whole = ok(buildRenderPlan({ production: value, artifacts: catalog, timeline: state, scope: { kind: "production" }, preset: "review-cut" })).plan;
    assert.equal(cutEndFrame(whole), 250);
    // Without the plate's file the stretch before it is the whole film's black and bell, not refused as past a cut ending at 100.
    const missing = catalog.filter((artifact) => artifact.id !== PLATE);
    const part = ok(buildRenderPlan({ production: value, artifacts: missing, timeline: state, scope, preset: "review-cut" })).plan;
    assert.deepEqual(part, windowPlan(whole, 4, 6, scope));
    assert.deepEqual([part.items, part.audio.map((clip) => [clip.clipId, clip.startSec, clip.endSec])], [[{ type: "black", durationSec: 2 }], [["cl_bell", 0, 2]]]);
    assert.ok(buildRenderPlan({ production: value, artifacts: missing, timeline: state, scope: stretch(100, 250), preset: "review-cut" }).ok === false, "the plate's own frames still need it");
  });

  it("is asked for on export-cut in whole frames, and nothing else", () => {
    const command = { kind: "export-cut", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", productionId: "bell-watch", preset: "master", timelineRevision: 4 };
    assert.equal(ClientMessageSchema.safeParse(command).success, true, "absent is the whole cut, as an older client asks");
    assert.equal(ClientMessageSchema.safeParse({ ...command, range: { startFrame: 6123, endFrame: 17900 } }).success, true);
    for (const range of [{ startFrame: -1, endFrame: 10 }, { startFrame: 0, endFrame: 2.5 }, { startFrame: 0 }, { startFrame: 0, endFrame: 10, startSec: 0 }]) {
      assert.equal(ClientMessageSchema.safeParse({ ...command, range }).success, false, JSON.stringify(range));
    }
    // Turned round or empty, it reaches the export, which says what is wrong with it.
    assert.equal(ClientMessageSchema.safeParse({ ...command, range: { startFrame: 10, endFrame: 10 } }).success, true);
  });

  it("counts a cut that ends inside a frame to that frame", () => {
    assert.equal(cutEndFrame({ totalSec: 6123 / 24, frameRate: 24 }), 6123);
    assert.equal(cutEndFrame({ totalSec: 17900 / 24, frameRate: 24 }), 17900);
    assert.equal(cutEndFrame({ totalSec: 10.02, frameRate: 24 }), 241, "240.48 frames: the last is a part of one");
    assert.equal(cutEndFrame({ totalSec: 0, frameRate: 25 }), 0);
  });

  /*
   * The base sequence's seconds are its clips' lengths added up, and those land a hair either side
   * of a frame: at 30 fps, 0.1 + 0.2 is 0.30000000000000004 against frame 9's 0.3, and 0.7 + 0.1 is
   * 0.7999999999999999 against frame 24's 0.8. A window cut at such a frame kept a sliver of the clip
   * before it or after it, or started the clip after it a hair in; FFmpeg reads no such number.
   */
  it("is cut at its frames, not at a residue of the seconds the cut's clips add up to", () => {
    const sequence = (clips: Array<[string, number]>): RenderPlan => {
      const items: RenderPlan["items"] = [], audio: RenderPlan["audio"] = [];
      let at = 0;
      for (const [path, durationSec] of clips) {
        items.push({ type: "clip", path, durationSec, label: path });
        audio.push({ path, startSec: at, endSec: at + durationSec, gainDb: 0, role: "picture", sourceInSec: 0, clipId: `cl_${path}` });
        at += durationSec;
      }
      return { preset: "review-cut", frameRate: 30, items, overlays: [], audio, totalSec: at, revision: 1, range: { startSec: 0, endSec: at },
        scope: { kind: "production" }, mix: DEFAULT_MIX, speech: [], subtitles: null };
    };
    const shown = (plan: RenderPlan) => [plan.items.map((item) => item.type === "clip" ? [item.path, item.durationSec, item.inSec ?? 0] : [item.type]),
      plan.audio.map((clip) => [clip.path, clip.startSec, clip.sourceInSec])];
    const over = sequence([["a", 0.1], ["b", 0.2], ["c", 0.4]]);
    assert.ok(0.1 + 0.2 > 9 / 30, "b ends a hair after frame 9");
    assert.deepEqual(shown(windowPlan(over, 9 / 30, over.totalSec, stretch(9, 21))), [[["c", 0.4, 0]], [["c", 0, 0]]], "no sliver of b");
    const under = sequence([["a", 0.7], ["b", 0.1], ["c", 0.5]]);
    assert.ok(0.7 + 0.1 < 24 / 30, "c starts a hair before frame 24");
    assert.deepEqual(shown(windowPlan(under, 24 / 30, under.totalSec, stretch(24, 39))), [[["c", 0.5, 0]], [["c", 0, 0]]], "c from its first frame and sample");
    assert.deepEqual(shown(windowPlan(under, 0, 24 / 30, stretch(0, 24))), [[["a", 0.7, 0], ["b", 0.1, 0]], [["a", 0, 0], ["b", 0.7, 0]]], "b whole, and no sliver of c");
  });
});
