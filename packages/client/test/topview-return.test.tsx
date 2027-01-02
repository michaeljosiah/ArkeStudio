import assert from "node:assert/strict";
import { shotLabel } from "../src/lib/selectors.js";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { animaticDecision, captureAnimaticRange, happyWanBody, happyWanEstimate, TopviewDecisionSchema, topviewFrame, topviewReturnReview, ulid, type Take } from "@arke-studio/contracts";
import { ReturnMonitor, TopviewReturn } from "../src/components/topview-return.js";
import { ScoreSent } from "../src/components/score-sent.js";
import { ReturnPictureStrip } from "../src/components/return-picture-strip.js";
import { buildRenderPlan, DEFAULT_MIX, filmDeliveryRefusal, filmReturnWarning, returnConforms, returnDialogueAudition, returnPictureHold, returnPictureProposals, returnSlotConform } from "@arke-studio/contracts";
import { TakePicker } from "../src/screens/editor-timeline.js";
import { ReturnSyncReviewPanel } from "../src/components/return-sync-review.js";
import { ReturnRestoration } from "../src/components/return-restoration.js";
import { RejectTakeChoice } from "../src/components/reject-take-choice.js";
import { ReturnPauseDecision, ReturnVoiceAction } from "../src/components/return-conform-action.js";
import { MakeFinal, TakeRequestPanel } from "../src/screens/editor-take-request.js";
import { applyTimelineCommands, returnRestoration, sha256Hex, takeRequestChanges, takeRequestMaterial, topviewQuoteChanges, undoTimelineHistory } from "@arke-studio/contracts";
import { canonicalJson, ClientMessageSchema, compareReturnWords, DialogueTimingIntentSchema, retakeExclusions, returnSyncIntervals, returnWindows, syncRepairFrame, type ClientMessage } from "@arke-studio/contracts";
import { __connectionStatusForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { emitEvent } from "../src/lib/store/events.js";
import { cutLayoutFixture } from "./cut-layout-fixture.js";
import { approvedTakeRange, returnPictureChange, stageSourceFingerprintInput, STAGE_CAMERA_EVALUATOR_VERSION } from "@arke-studio/contracts";
import { AnimaticReview } from "../src/screens/editor-animatic-review.js";
import { previewLoaded } from "./take-preview-fixture.js";

async function confirmTopviewRights(container: HTMLElement, name = "referenceRights") {
  const checkbox = container.querySelector<HTMLInputElement>(`[aria-label="Topview approval"] input[name="${name}"]`)!;
  assert.ok(checkbox && !checkbox.disabled, name);
  const key = Object.keys(checkbox).find(name => name.startsWith("__reactProps"))!;
  const props = (checkbox as unknown as Record<string, { onChange(event: unknown): void }>)[key]!;
  await act(async () => props.onChange({ target: { checked: true } }));
}

function returnedPass(hasAudio = true) {
  const world = cutLayoutFixture().world!;
  const production = world.productions[0]!;
  const take = production.takes.find(item => item.kind === "clip" && item.coversShots.includes("sh_12"))!;
  take.id = "tk_" + ulid();
  const digest = "sha256:" + "a".repeat(64), approvalId = ulid(), quoteId = ulid(), at = new Date().toISOString();
  const productionId = production.meta.id;
  const decision = TopviewDecisionSchema.parse({
    approvedAt: at,
    quote: { id: quoteId, digest, payableMicros: 2400000, listMicros: 2400000, balanceMicros: 7000000, expiresAt: at, account: digest },
    approval: { kind: "approve-topview-take", requestId: ulid(), worldId: ulid(), productionId,
      quoteId, digest, payableMicros: 2400000, budgetMicros: 3000000, microUsdPerCredit: 50000,
      allowUploadAndSpend: true, reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true },
    request: { productionId, sceneId: "sc_04", approvalId, approvalDigest: digest,
      provider: "Topview", endpoint: "/v1/common_task/omni_reference/task/submit", model: "HappyWan",
      omniReferenceTaskType: "auto", generatingCount: 1, aspectRatio: "16:9", resolution: 720,
      frameRate: 24, durationFrames: 133, ...happyWanEstimate(133, 24, 720),
      pieces: [{ clipId: "one", shotId: "sh_12", startFrame: 300, endFrame: 350, takeStart: 0, takeEnd: 50, sceneStart: 0 },
        { clipId: "two", shotId: "sh_13", startFrame: 420, endFrame: 503, takeStart: 50, takeEnd: 133, sceneStart: 120 }],
      inputImages: [], inputAudios: [], sound: "mute-return-keep-master", prompt: "They walk on." },
  });
  const file = digest.slice(7) + ".png";
  const path = `productions/${productionId}/animatics/${file}`;
  decision.request.inputImages.push({ name: "Image1", digest, bindings: [{ role: "composition", shotId: "sh_13", path, subject: "shot 13" }] });
  const scan = { sourceHash: digest, durationSec: 145 / 24, cuts: [50 / 24] };
  const samples = [{ at: 0 }, { at: .125, finding: "flash" },
    ...Array.from({ length: 24 }, (_, index) => ({ at: (index + 1) / 4 }))];
  take.params = { topviewDecision: decision, topviewCuts: scan,
    topviewPicture: { format: 1, sourceHash: digest, durationSec: 145 / 24, width: 96, height: 54, samples } };
  take.media = "return.mp4";
  take.provider = "topview";
  take.coversShots = ["sh_12", "sh_13"];
  take.cost = { estimatedMicroUsd: 150000, actualMicroUsd: null };
  take.mediaHash = digest;
  const probe = production.takeMediaInfo[take.id] = { sourceHash: digest, probedAt: at,
    mediaInfo: { durationSec: 145 / 24, hasAudio, hasVideo: true } };
  production.animaticApprovals = [{ productionId, format: 1, requestId: approvalId, digest, sceneId: "sc_04",
    revision: 1, sceneVersion: 1, snapshot: "fixture", approvedAt: at, media: [{ path: "artifacts/old.png", file, hash: digest }] }];
  const first: Take = { ...take, id: "tk_" + ulid(), coversShots: ["sh_12"],
    params: { segmentCut: { planned: { inSec: 0, outSec: 50 / 24 }, out: "cut" } },
    segment: { passTakeId: take.id, inSec: 0, outSec: 50 / 24 } };
  const segment: Take = { ...take, id: "tk_" + ulid(), coversShots: ["sh_13"],
    params: { segmentCut: { planned: { inSec: 50 / 24, outSec: 133 / 24 }, in: "cut" } },
    segment: { passTakeId: take.id, inSec: 50 / 24, outSec: 133 / 24 } };
  production.takes.push(first, segment);
  const review = () => topviewReturnReview(production, segment, "sh_13")!;
  return { production, world, segment, first, review, probe, scan, path, take, decision };
}

it("uses scene numbers and explains approved sound on a silent return (#3827)", () => {
  const { production, world, review } = returnedPass(false);
  const scene = production.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected shot fixture");
  scene.shots.find(item => item.id === "sh_13")!.number = 37;
  const current = review();
  current.dialogue = compareReturnWords([
    { performanceId: "a", speaker: "Mira", text: "Wait", startFrame: 8, endFrame: 26, wholeReading: true },
  ], []);
  const { document } = parseHTML(renderToStaticMarkup(<ReturnMonitor world={world} review={current} />));
  const text = document.querySelector("section")!.textContent!;
  assert.match(text, /Source frame 50 · Shot 37 · Scene frame 120/);
  assert.match(text, /Cut to Shot 37/);
  assert.match(text, /This file is silent.*approved sound/);
  assert.doesNotMatch(text, /sh_13|Shot 13|Word comparison unavailable|Speaker identity is unverified|Missing from cue/);
});

it("compares original cuts and spoken frames independently of missing or uncertain evidence (#3816)", () => {
  const { world, review, first, segment, scan } = returnedPass();
  first.segment!.outSec = segment.segment!.inSec = scan.cuts[0] = 56 / 24;
  const current = review();
  current.mapping = returnWindows(current.slots, scan, 24, scan.durationSec);
  current.dialogue = compareReturnWords([
    { performanceId: "a", speaker: "Ife", text: "Wait", startFrame: 0, endFrame: 36, wholeReading: true },
    { performanceId: "b", speaker: "Ade", text: "Why", startFrame: 64, endFrame: 90, wholeReading: true },
  ], [{ text: "Wait", frame: 18, endFrame: 31, probability: .9 }, { text: "Why", frame: 70, endFrame: 88, probability: .9 }]);
  current.dialogue.cues[0]!.master = { firstWordFrame: 12, lastWordEnd: 32 };
  const read = () => {
    const { document } = parseHTML(renderToStaticMarkup(<ReturnMonitor world={world} review={current} />));
    return Array.from(document.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent === "Timing before trims")!.textContent!;
  };
  assert.match(read(), /Cut to Shot 13 · 50 → 56 · 6 frames late/);
  assert.match(read(), /Ife · First spoken frame 12 → 18 · 6 frames late · Last spoken frame 31 → 30 · 1 frame early/);
  assert.match(read(), /Ade · Word comparison unavailable/, "no fallback to the cue edge");
  current.dialogue.heard[1]!.probability = .3;
  assert.doesNotMatch(read(), /First spoken frame/);
  assert.match(read(), /50 → 56/);
  current.dialogue.heard[1]!.probability = .9;
  current.cuts!.unshift(30);
  assert.match(read(), /Cut to Shot 13 · 50 · No confirmed match/);
  assert.match(read(), /12 → 18/);
  current.cuts!.shift();
  current.mapping = null;
  assert.match(read(), /No confirmed match/);
  current.dialogue.differences.push({ kind: "extra", frame: 91, text: "Again" });
  assert.doesNotMatch(read(), /First spoken frame/);
});

it("shows the arrival comparison on either shot without revising the sent order (#3827)", () => {
  const { production, take, first, segment, decision } = returnedPass();
  const order = structuredClone(decision);
  const render = (item: Take) => renderToStaticMarkup(<TopviewReturn production={production} take={item} shotId={item.coversShots[0]!} />);
  assert.doesNotMatch(render(segment), /on arrival|when this take arrived/, "older take");
  take.params.topviewScoreChanges = null;
  assert.match(render(segment), /Could not compare the Take Score on arrival/);
  take.params.topviewScoreChanges = [];
  assert.doesNotMatch(render(segment), /on arrival|when this take arrived/);
  take.params.topviewScoreChanges = ["Generation prompt changed", "Image2 reference details changed"];
  for (const part of [first, segment]) {
    assert.match(render(part), /when this take arrived.*Generation prompt changed · Image2 reference details changed/);
  }
  assert.deepEqual(decision, order);
});

it("shows separate detections, checks changes inside a shot and resets only across a verified cut (#3827)", () => {
  const { production, take, first, segment, review, scan, decision, world } = returnedPass(false);
  const strip = take.params.topviewPicture as { samples: { at: number; finding?: string }[] };
  delete strip.samples[1]!.finding;
  const counts = strip.samples.map(({ at }) => ({ faces: at < 2.25 ? 1 : 0, bodies: at < 3 ? 0 : 1 }));
  take.params.topviewPicture = { ...strip, people: { method: "opencv-hog-haar-v1", counts } };
  const changes = () => review().picture!.samples.filter(s => s.peopleChanged).map(s => s.frame);
  assert.deepEqual(changes(), [72]);
  assert.equal(returnPictureHold(production, first), null);
  assert.match(returnPictureHold(production, segment)!, /picture at frame 72/);
  const html = renderToStaticMarkup(<ReturnMonitor world={world} review={review()} />);
  assert.match(html, /First · frame 0 · Faces 1 · Bodies 0/);
  assert.match(html, /Last · frame 144 · Faces 0 · Bodies 1/);
  assert.match(html, /Check people at frame 72/);
  assert.match(retakeExclusions(review()).join(" "), /appear or vanish/);
  const { approvalId, approvalDigest } = decision.request;
  production.findingReviews = [{ format: 1, ts: new Date().toISOString(), by: "user", requestId: ulid(),
    productionId: production.meta.id, sourceId: take.id, sourceHash: scan.sourceHash, approvalId, approvalDigest,
    previousId: null, at: 3, finding: "change", decision: { kind: "allow", startSec: 2, endSec: 4, reason: "She stands up." } }];
  assert.equal(returnPictureHold(production, segment), null);
  assert.doesNotMatch(retakeExclusions(review()).join(" "), /appear or vanish/);
  scan.cuts = [51 / 24];
  assert.deepEqual(changes(), [54, 72]);
  assert.match(returnPictureHold(production, segment)!, /picture at frame 54/);
  scan.cuts = [50 / 24];
  scan.sourceHash = "sha256:" + "b".repeat(64);
  assert.deepEqual(changes(), [54, 72]);
  counts.pop();
  assert.match(returnPictureHold(production, segment)!, /picture check changed/);
});

it("holds only the part containing the unreviewed picture, including after recutting (#3827)", () => {
  const { production, take, first, segment, probe } = returnedPass();
  assert.ok(production.timeline?.status === "ready");
  const clip = production.timeline.timeline.tracks.flatMap(track => track.clips).find(item => item.id === "cl_12")!;
  const picker = () => renderToStaticMarkup(<TakePicker production={production} artifacts={[]} clip={clip}
    disabled={false} onCommands={() => {}} />);
  assert.match(returnPictureHold(production, first)!, /picture at frame 3/);
  assert.match(picker(), /picture at frame 3/);
  assert.match(picker(), /class="fy-takepick__use" disabled=""/);
  assert.equal(returnPictureHold(production, segment), null);
  assert.match(returnPictureHold(production, segment, [])!, /changed since the approved edit/,
    "the approved scene cannot be rebuilt from these artifacts");
  first.segment!.outSec = segment.segment!.inSec = .125;
  assert.equal(returnPictureHold(production, first), null);
  assert.doesNotMatch(picker(), /picture at frame/);
  assert.match(picker(), /Short by 47 frames/);
  assert.match(picker(), /class="fy-takepick__use" disabled=""/);
  assert.match(returnPictureHold(production, segment)!, /picture at frame 3/);
  probe.sourceHash = "sha256:" + "b".repeat(64);
  assert.match(returnPictureHold(production, segment)!, /picture check changed/);
  delete take.params.topviewPicture;
  assert.equal(returnPictureHold(production, segment), null, "leave older unmeasured clips alone");
});

for (const fault of ["flash", "people change"]) it("checks the " + fault + " only on exported frames, including a reversed insert (#3828)", () => {
  const { production, world, first, probe, take } = returnedPass(false);
  if (fault === "people change") {
    const strip = take.params.topviewPicture as { samples: { at: number; finding?: string }[] };
    delete strip.samples[1]!.finding;
    take.params.topviewPicture = { ...strip, people: { method: "opencv-hog-haar-v1",
      counts: strip.samples.map(({ at }) => ({ faces: at ? 1 : 0, bodies: 0 })) } };
  }
  const state = production.timeline;
  if (state?.status !== "ready") throw new Error("Expected a saved Cut");
  state.timeline.tracks.push({ id: "tr_insert", kind: "picture", name: "Return", order: 5, muted: false, clips: [
    { id: "cl_insert", startFrame: 30, durationFrames: 6, sourceInFrames: 1, audio: "mute",
      source: { kind: "take", takeId: first.id, label: "Insert" } },
  ] });
  const layer = state.timeline.tracks.at(-1)!.clips[0]!;
  const plan = (frame: number, preset: "master" | "review-cut" = "master") => {
    const result = buildRenderPlan({ production, artifacts: world.artifacts, timeline: state, preset,
      scope: { kind: "range", startFrame: frame, endFrame: frame + 1 } });
    if (!result.ok) throw new Error(result.reason);
    return result.plan;
  };
  const held = (frame: number) => filmDeliveryRefusal(production, plan(frame));
  assert.equal(held(31), null);
  assert.match(held(32)!, /Cut frame 32.*Take diagnostics.*frame 3/);
  assert.equal(held(33), null);
  const review = plan(32, "review-cut");
  assert.match(filmReturnWarning(production, review)!, /Cut frame 32/);
  assert.equal(filmDeliveryRefusal(production, review), null);
  layer.reverse = true;
  assert.equal(held(32), null);
  assert.match(held(33)!, /Cut frame 33.*Take diagnostics.*frame 3/);
  layer.visual = { opacity: 0 };
  assert.equal(held(33), null);
  delete layer.visual;
  probe.sourceHash = "sha256:" + "b".repeat(64);
  assert.match(held(33)!, /picture check changed/);
  assert.equal(held(40), null, "another range needs no review of this insert");
  const source = production.takes.find(item => item.id === first.segment!.passTakeId)!;
  source.params.topviewPicture = null;
  assert.match(held(33)!, /picture check.*unavailable.*Cut frame 33/i);
  assert.equal(held(40), null);
  assert.match(filmReturnWarning(production, review)!, /picture check.*unavailable/i);
  assert.equal(filmDeliveryRefusal(production, review), null);
  delete source.params.topviewPicture;
  assert.equal(held(33), null, "earlier footage predating the picture check keeps its treatment");
});

it("checks the held frame of a short segment and a native 25 fps flash on a 24 fps Cut (#3828)", () => {
  const { production, world, first, take } = returnedPass(false);
  const state = production.timeline;
  if (state?.status !== "ready") throw new Error("Expected a saved Cut");
  const base = state.timeline.tracks.find(track => track.id === "tr_picture")!;
  base.clips = [{ id: "cl_short", startFrame: 0, durationFrames: 12, sourceInFrames: 0, audio: "mute",
    source: { kind: "take", takeId: first.id, label: "Short segment" } }];
  const held = (frame: number) => {
    const result = buildRenderPlan({ production, artifacts: world.artifacts, timeline: state, preset: "master",
      scope: { kind: "range", startFrame: frame, endFrame: frame + 1 } });
    if (!result.ok) throw new Error(result.reason);
    return filmDeliveryRefusal(production, result.plan);
  };
  first.segment!.outSec = 3 / 24;
  assert.equal(held(3), null, "a flash starting at the out-point is excluded");
  first.segment!.outSec = 4 / 24;
  assert.match(held(10)!, /Cut frame 10.*source frame 3/, "the last displayed frame is still held");
  base.clips[0]!.reverse = true;
  assert.match(held(0)!, /Cut frame 0.*source frame 3/);
  first.segment!.outSec = 3 / 24;
  assert.equal(held(8), null);
  delete base.clips[0]!.reverse;
  first.segment!.outSec = .5;
  const strip = take.params.topviewPicture as { samples: { at: number; endSec?: number }[] };
  Object.assign(strip.samples[1]!, { at: .12, endSec: .16 });
  assert.equal(held(2), null, "the preceding Cut frame is clear");
  assert.match(held(3)!, /Cut frame 3.*source frame 2/, "at 125 ms the 120 ms native frame is visible");
  assert.equal(held(4), null);
  first.segment!.inSec = .125;
  assert.match(returnPictureHold(production, first)!, /frame 2/, "the segment opens inside the same flash");
  strip.samples[1]!.endSec = .124;
  assert.equal(returnPictureHold(production, first), null);
  first.segment!.inSec = 0;
  assert.equal(held(3), null, "a shorter native frame has already ended");
  for (const finding of ["change", "flash", "flare"]) {
    first.segment!.inSec = 0;
    Object.assign(strip.samples[1]!, { finding, at: .2, endSec: .32 });
    assert.match(held(6)!, /Cut frame 6.*source frame 4/, finding + " spans the quarter-second strip sample");
    assert.equal(held(8), null);
    first.segment!.inSec = .28;
    assert.match(returnPictureHold(production, first)!, /frame 4/);
    first.segment!.inSec = .32;
    assert.equal(returnPictureHold(production, first), null);
  }
});

function approveSilentScene({ production, world }: ReturnType<typeof returnedPass>) {
  const page = production.scenes.find(scene => scene.id === "sc_04")!;
  if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene");
  delete page.script;
  for (const shot of page.shots) delete shot.audio;
  for (const track of production.timeline.timeline.tracks) if (track.kind !== "picture") track.muted = true;

  const capture = captureAnimaticRange(production, world.artifacts, page.id);
  assert.ok(capture.ok);
  const approval = animaticDecision(production, capture.range);
  assert.ok(approval.ok);
  production.animaticApprovals![0]!.snapshot = approval.snapshot;
  return capture.range;
}

for (const stage of [false, true]) it("keeps existing approved footage when a return replaces one " + (stage ? "blockout" : "drawing") + " (#3823)", () => {
  const pass = returnedPass(false);
  const { production, world, take, decision, scan, path } = pass;
  const shotId = "sh_12", digest = decision.request.approvalDigest;
  const scene = production.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected shot fixture");
  const shot = scene.shots.find(item => item.id === shotId)!;
  if (stage) {
    const movie = { ...world.artifacts[0]!, id: "ar_" + ulid(), file: "rail.mp4", hash: digest,
      kind: "video" as const, production: production.meta.id, origin: { by: "system" as const, producedBy: "stage:" + shotId },
      mediaInfo: { durationSec: 4, frameRate: 30, hasAudio: false, width: 1280, height: 720 } };
    world.artifacts.push(movie);
    shot.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] };
    shot.staging.playblast = { artifactId: movie.id, version: 1, durationSec: 4, aspect: "16:9",
      evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, sourceFingerprint: sha256Hex(stageSourceFingerprintInput(scene, shot, "16:9")) };
    production.selections[shotId] = { trimInSec: 0 };
    const file = digest.slice(7) + ".mp4";
    production.animaticApprovals![0]!.media = [{ path: "artifacts/rail.mp4", file, hash: digest }];
    decision.request.inputImages = [];
    decision.request.inputVideos = [{ name: "Video1", digest, durationSec: 4,
      bindings: [{ role: "camera", subject: "shot 12", shotId, path: path.replace(".png", ".mp4") }] }];
  } else {
    const drawing = { ...world.artifacts[0]!, id: "ar_" + ulid(), kind: "image" as const, file: "old.png", hash: digest };
    world.artifacts.push(drawing);
    production.selections[shotId] = { trimInSec: 0, startFrameArtifactId: drawing.id };
    decision.request.inputImages = [{ name: "Image1", digest, bindings: [{ role: "composition", shotId, path, subject: "shot 12" }] }];
  }
  assert.deepEqual(approveSilentScene(pass).slots.map(slot => slot.still), [!stage, false, false, false]);
  take.coversShots = [shotId];
  production.takes = production.takes.filter(item => item.segment?.passTakeId !== take.id);
  scan.cuts = [];
  const strip = take.params.topviewPicture as { samples: { finding?: string }[] };
  delete strip.samples[1]!.finding;
  decision.request.pieces = [{ clipId: "cl_12", shotId, startFrame: 420, endFrame: 516, takeStart: 0, takeEnd: 96, sceneStart: 0 }];
  Object.assign(decision.request, { durationFrames: 96 }, happyWanEstimate(96, 24, 720, stage));
  const matching = () => topviewReturnReview(production, take, shotId, world.artifacts)?.remake;
  assert.ok(matching());
  if (stage) {
    delete production.selections[shotId];
    assert.ok(production.timeline?.status === "ready");
    production.timeline.hash = digest;
    const preview = topviewReturnReview(production, take, shotId, world.artifacts)!;
    assert.ok(returnPictureChange(production, preview, "cl_12", 0), "a silent Stage shot can have no selection record");
    delete preview.decision.request.inputVideos;
    assert.equal(returnPictureChange(production, preview, "cl_12", 0), null, "no unrelated camera input can replace it");
    production.selections[shotId] = { trimInSec: 0 };
  }
  production.selections[shotId]!.acceptedTakeId = take.id;
  assert.ok(matching(), "the other three approved movies stay in the comparison");
  const played = captureAnimaticRange(production, world.artifacts, scene.id);
  assert.ok(played.ok);
  const current = approvedTakeRange(production, world.artifacts, played.range, production.animaticApprovals![0]!);
  assert.equal(current?.range.slots[0]?.path, stage ? "artifacts/rail.mp4" : "artifacts/old.png");
  const panel = renderToStaticMarkup(<MemoryRouter><AnimaticReview production={production} sceneId={scene.id} worldId={world.meta.worldId}
    range={played.range} current={current} decision={animaticDecision(production, played.range)} disabled={false}
    sceneFrame={0} onSeek={() => {}} urlFor={() => null} /></MemoryRouter>);
  assert.match(panel, /keeps the approved picture references/);
  const neighbour = production.selections.sh_13!;
  const id = neighbour.acceptedTakeId!;
  const measured = production.takeMediaInfo[id]!;
  const hash = measured.sourceHash;
  measured.sourceHash = "sha256:" + "b".repeat(64);
  assert.equal(matching(), null, "replacing an approved file requires review");
  measured.sourceHash = hash;
  assert.ok(matching());
  production.selections[shotId]!.trimInSec = 1 / 24;
  assert.equal(matching(), null, "a source trim changes the replacement");
  if (stage) {
    production.selections[shotId]!.trimInSec = 0;
    shot.staging!.version++;
    assert.equal(matching(), null, "a revised Stage needs a new approval");
  }
});

it("warns before using outside footage on an approved shot, without blocking the edit (#3823)", () => {
  const pass = returnedPass();
  const { production, world, take } = pass;
  approveSilentScene(pass);
  assert.ok(production.timeline?.status === "ready");
  const clip = production.timeline.timeline.tracks.flatMap(track => track.clips).find(item => item.id === "cl_12")!;
  const upload: Take = { ...take, id: "tk_" + ulid(), coversShots: ["sh_12"], model: "upload",
    mediaHash: "sha256:" + "e".repeat(64), provider: "user", params: {} };
  production.takes = [upload];
  const picker = () => renderToStaticMarkup(<TakePicker production={production} artifacts={world.artifacts} clip={clip}
    disabled={false} onCommands={() => {}} />);
  assert.match(picker(), /reviewing the animatic again/);
  assert.doesNotMatch(picker(), /disabled=""/);
  production.animaticApprovals = [];
  assert.doesNotMatch(picker(), /reviewing the animatic again/);
});

it("switches a Take Score picture and mutes it in the same Cut edit (#3828)", async () => {
  const pass = returnedPass();
  const { production, world, take, decision } = pass;
  approveSilentScene(pass);
  take.coversShots = ["sh_12"];
  decision.request.pieces = [{ clipId: "cl_12", shotId: "sh_12", startFrame: 420, endFrame: 516,
    takeStart: 0, takeEnd: 96, sceneStart: 0 }];
  decision.request.durationFrames = 96;
  delete (take.params.topviewPicture as { samples: { finding?: string }[] }).samples[1]!.finding;
  assert.ok(production.timeline?.status === "ready");
  const clip = production.timeline.timeline.tracks.flatMap(track => track.clips).find(item => item.id === "cl_12")!;
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: unknown[] = [];
  const show = (selected: typeof clip) => root.render(<TakePicker production={production} artifacts={world.artifacts} clip={selected}
    disabled={false} onCommands={commands => sent.push(commands)} />);
  try {
    await act(async () => show(clip));
    const use = container.querySelector<HTMLButtonElement>(".fy-takepick__use")!;
    assert.equal(use.textContent, "Use muted");
    assert.equal(use.disabled, false);
    await act(async () => use.click());
    assert.deepEqual(sent, [[{ kind: "switch-take", shotId: "sh_12", takeId: take.id },
      { kind: "set-clip-audio", clipId: clip.id, audio: "mute" }]]);
    await act(async () => show({ ...clip, audio: "mute" }));
    await act(async () => use.click());
    assert.deepEqual(sent[1], [{ kind: "switch-take", shotId: "sh_12", takeId: take.id }]);
    await act(async () => show({ ...clip, id: "cl_other" }));
    assert.equal(use.textContent, "Use", "the score does not control sound on a different clip");
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps one return player and its frame when playing selects the current take (#3828)", async () => {
  const pass = returnedPass();
  const { production, world, take, decision } = pass;
  approveSilentScene(pass);
  take.coversShots = ["sh_12"];
  decision.request.pieces = [
    { clipId: "cl_12", shotId: "sh_12", startFrame: 420, endFrame: 516, takeStart: 0, takeEnd: 96, sceneStart: 0 },
  ];
  decision.request.durationFrames = 96;
  assert.ok(topviewReturnReview(production, take, "sh_12", world.artifacts)?.remake);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const show = () => root.render(<TopviewReturn world={world} production={production} take={take} shotId="sh_12" onPlay={show} />);
  try {
    await act(async () => show());
    const player = container.querySelector<HTMLVideoElement>('[aria-label="Returned picture"]')!;
    player.pause = () => {};
    player.currentTime = .5;
    await act(async () => { player.dispatchEvent(new window.Event("play")); });
    assert.equal(container.querySelectorAll('[aria-label="Returned picture"]').length, 1);
    assert.ok(container.querySelector('[aria-label="Returned picture"]') === player);
    assert.equal(player.currentTime, .5);
    assert.match(container.textContent!, /Pause return/);
  } finally {
    for (const node of container.querySelectorAll("video")) node.pause = () => {};
    await act(async () => root.unmount());
  }
});

function switchedPass() {
  const pass = returnedPass();
  const { production, first, segment, take, decision } = pass;
  const state = production.timeline;
  if (state?.status !== "ready") throw new Error("Expected a saved Cut");
  const before = state.timeline;
  const a = { acceptedTakeId: first.id, trimInSec: 0 };
  const b = { acceptedTakeId: segment.id, trimInSec: 0, startFrameTakeId: take.id };
  // The timeline and selections are separate world files.
  production.selections.sh_12 = { ...a };
  production.selections.sh_13 = { ...b };
  const prior = { acceptedTakeId: "tk_" + ulid(), trimInSec: .25 };
  const [left, right] = decision.request.pieces;
  Object.assign(left!, { clipId: "cl_12", takeEnd: 96, endFrame: 396 });
  Object.assign(right!, { clipId: "cl_13", takeStart: 96, takeEnd: 240, sceneStart: 96, startFrame: 396, endFrame: 540 });
  const timeline = applyTimelineCommands(before, [
    { kind: "trim", edge: "start", clipId: "cl_13", deltaFrames: 8 },
    { kind: "trim", edge: "end", clipId: "cl_12", deltaFrames: 8 },
  ], { label: "Return from Topview", sourceLength: () => 480, selections: [
    { shotId: "sh_12", before: null, after: a }, { shotId: "sh_13", before: prior, after: b },
  ] });
  const hash = "sha256:" + "c".repeat(64);
  production.timeline = { status: "ready", hash, timeline };
  return { ...pass, before, timeline, hash, prior };
}

it("isolates one return and its internal cut from other selections, trims, mixes and edits", () => {
  const { production, first, segment, timeline, before, prior } = switchedPass();
  const plan = () => returnRestoration(production, segment.id, "sh_13");
  assert.equal(plan()?.changes.length, 2);
  assert.deepEqual(plan()?.selections.find(row => row.shotId === "sh_13")?.previous, prior);
  assert.ok(plan()?.selections.some(row => row.continuity));
  assert.deepEqual(undoTimelineHistory(timeline).tracks, before.tracks);
  const latest = timeline.history.undo.at(-1)!;
  assert.ok(latest.kind === "change");
  latest.mix = { before: before.mix, after: { ...before.mix, speechFirst: !before.mix.speechFirst } };
  assert.equal(plan(), null);
  delete latest.mix;
  production.selections.sh_12!.trimInSec = .5;
  assert.equal(plan(), null, "a later choice on either shot protects both");
  production.selections.sh_12!.trimInSec = 0;
  const original = first.segment!.passTakeId;
  first.segment!.passTakeId = "tk_" + ulid();
  assert.equal(plan(), null, "a different pass cannot travel with the restoration");
  first.segment!.passTakeId = original;
  assert.ok(plan());
  latest.clips.pop();
  assert.equal(plan(), null, "an isolated trim is not a boundary adjustment");
  timeline.history.undo.pop();
  assert.equal(plan(), null);
});

it("keeps later mix edits separate from picture restoration and refuses a later trim (#3827)", () => {
  const { production, segment, timeline, hash } = switchedPass();
  const plan = () => returnRestoration(production, segment.id, "sh_13");
  const mixed = applyTimelineCommands(timeline, [{ kind: "set-mix", mix: { duckingDb: -12 } }]);
  production.timeline = { status: "ready", hash, timeline: mixed };
  assert.equal(plan()?.laterMixEdits, 1);
  production.timeline.timeline = applyTimelineCommands(mixed, [{ kind: "trim", clipId: "cl_13", edge: "end", deltaFrames: -1 }]);
  assert.equal(plan(), null, "a later trim is never part of the picture shortcut");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, [
    { kind: "trim", clipId: "cl_13", edge: "end", deltaFrames: 1 },
  ], { sourceLength: () => 480 });
  assert.deepEqual(production.timeline.timeline.tracks, mixed.tracks);
  assert.equal(plan(), null, "equal endpoints cannot hide two manual edits");
  production.timeline.timeline = applyTimelineCommands(timeline, [
    { kind: "set-mix", mix: { speechFirst: false } },
    { kind: "trim", clipId: "cl_13", edge: "end", deltaFrames: -1 },
  ]);
  assert.equal(plan(), null, "a batch that also changes picture cannot be skipped");
});

it("keeps rejection alone and lets the director reject one segment with a reviewed restoration (#3827)", async () => {
  const { world, production, segment, timeline, hash, take, decision } = switchedPass();
  // A separate one-shot order arrived after the two shots under review.
  const order = structuredClone(decision);
  order.request.sceneId = "sc_03";
  order.request.inputImages = [];
  order.request.pieces = [{ clipId: "cl_06", shotId: "sh_06", startFrame: 0, endFrame: 216, takeStart: 0, takeEnd: 216, sceneStart: 0 }];
  Object.assign(order.request, { durationFrames: 216 }, happyWanEstimate(216, 24, 720));
  const later = { ...take, id: "tk_" + ulid(), jobId: "jb_" + ulid(), coversShots: ["sh_06"], params: { topviewDecision: order } };
  production.takes.push(later);
  const after = { ...production.selections.sh_06, acceptedTakeId: later.id, trimInSec: 0 };
  timeline.history.undo.push({ kind: "change", label: "Use take", clips: [], tracks: [], cues: [],
    selections: [{ shotId: "sh_06", before: production.selections.sh_06!, after }] });
  production.selections.sh_06 = after;
  // A selection-only switch has no clip edits. Check the order itself
  // for shared picture references before moving it past another entry.
  order.request.pieces[0]!.clipId = "cl_12";
  assert.ok(returnRestoration(production, later.id, "sh_06"));
  assert.equal(returnRestoration(production, segment.id, "sh_13"), null);
  order.request.pieces[0]!.clipId = "cl_06";
  assert.equal(returnRestoration(production, segment.id, "sh_13")?.laterPlacements, 1);
  segment.provenance.sheets = { "the-vigil": 2, "maren-kest": 5 };
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.querySelector("main")!);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent === label)!;
  const click = (label: string) => act(async () => button(label).click());
  let closed = 0;
  try {
    await act(async () => root.render(<RejectTakeChoice world={world} productionId={production.meta.id} take={segment}
      number={2} shotId="sh_13" onClose={() => { closed++; }} />));
    await act(async () => document.querySelector<HTMLButtonElement>(".fy-reject-take__citations button:last-child")!.click());
    await click("Review restoration");
    assert.match(document.body.textContent!, /Reject for Shot 13/);
    assert.match(document.body.textContent!, /Later independent takes will stay on the Cut/);
    const rows = Array.from(document.querySelectorAll("li"), row => row.textContent);
    assert.ok(rows.every(item => !item?.includes("sh_06")));
    assert.ok(rows.includes("Shot 12 · Cut frames 420–523 → 420–515 · Current take from source frame 0"));
    assert.ok(rows.includes("Shot 13 · Cut frames 524–659 → 516–659 · Current take from source frame 58"));
    await click("Back");
    await click("Review restoration");
    await act(async () => __connectionStatusForTest("closed"));
    assert.ok(button("Review restoration").disabled);
    assert.ok(button("Reject and keep picture").disabled);
    assert.equal(sent.length, 0);
    await act(async () => __connectionStatusForTest("open"));
    assert.equal(sent.shift()?.kind, "hello");
    await click("Review restoration");
    await click("Reject and restore picture");
    assert.ok(button("Reject and keep picture").disabled);
    assert.equal(closed, 0);
    const command = sent[0]!;
    assert.ok(command.kind === "restore-topview-return");
    const citation = { sheet: "maren-kest", field: "appearance", note: "" };
    assert.deepEqual(sent, [{ kind: "restore-topview-return", requestId: command.requestId, worldId: world.meta.worldId,
      productionId: production.meta.id, takeId: segment.id, shotId: "sh_13", baseRevision: timeline.revision, timelineHash: hash, citation }]);
    assert.equal(ClientMessageSchema.safeParse({ ...command, citation: { ...citation, field: "" } }).success, false);
    const result = { type: "return-restoration.result", at: new Date().toISOString(), worldId: command.worldId,
      requestId: command.requestId, productionId: command.productionId } as const;
    await act(async () => emitEvent({ ...result, status: "refused", reason: "Selection changed." }));
    assert.match(document.body.textContent!, /Selection changed/);
    assert.equal(closed, 0);
    await click("Reject and keep picture");
    assert.equal(sent[1]?.kind, "reject-take");
    assert.equal(closed, 1);
    await click("Review restoration");
    await click("Reject and restore picture");
    const retry = sent[2]!;
    assert.ok(retry.kind === "restore-topview-return");
    await act(async () => emitEvent({ ...result, requestId: retry.requestId, status: "restored", reason: "Restored." }));
    assert.equal(closed, 2);
  } finally {
    await act(async () => root.unmount());
    // This fake bridge never answers hello. Cancel its 15 s fallback before the next test installs a bridge.
    __connectionStatusForTest("connecting");
    __setBridgeForTest(null);
  }
});

it("shows the affected shots and masters before a single fenced restoration (#3827)", async () => {
  const { world, production, segment, timeline: placed, hash, take, decision, prior } = switchedPass();
  production.takes.push({ ...take, id: prior.acceptedTakeId, coversShots: ["sh_13"] });
  const before = { id: "cl_read", startFrame: 300, durationFrames: 48, sourceInFrames: 0, source:
    { kind: "performance", performanceId: "pf_" + ulid(), shotId: "sh_12", label: "Question", sourceHash: hash, leadInSec: 0,
      timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } } as const;
  decision.request.sound = "checked-return-or-master";
  decision.request.dialogueCues = [{ performanceId: before.source.performanceId, speaker: "Maren", text: "Question",
    wholeReading: true, startFrame: 0, endFrame: 48 }];
  const after = { ...before, source: { ...before.source, takeSound: {
    takeId: take.id, sourceHash: take.mediaHash!, offsetSec: 0, pauseDigest: hash } } };
  placed.tracks.push({ kind: "dialogue", id: "tr_test", name: "Voices", muted: false, order: 9, clips: [after] });
  placed.history.undo.push({ kind: "change", label: "Dialogue", clips: [{ trackId: "tr_test", before, after }],
    selections: [], tracks: [], cues: [] });
  const unrelated = structuredClone(production);
  if (unrelated.timeline?.status !== "ready") throw new Error("Expected a placed take");
  const last = unrelated.timeline.timeline.history.undo.at(-1)!;
  assert.ok(last.kind === "change");
  last.clips[0]!.before!.startFrame--;
  assert.equal(returnRestoration(unrelated, segment.id, "sh_13"), null, "do not undo a line edit along with the voice");
  const timeline = applyTimelineCommands(placed, [{ kind: "set-mix", mix: { speechFirst: false } }]);
  production.timeline = { status: "ready", hash, timeline };
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const click = (label: string) => act(async () => {
    Array.from(container.querySelectorAll("button")).find(button => button.textContent === label)!.click();
  });
  try {
    await act(async () => root.render(<ReturnRestoration worldId={world.meta.worldId} production={production}
      takeId={segment.id} shotId="sh_13" />));
    await click("Review restoration");
    assert.match(container.textContent!, /Shot 12 · Previous picture/);
    assert.match(container.textContent!, /trim 0.25 s · Restore continuity frame/);
    const reply = Array.from(container.querySelectorAll("li")).find(row => row.textContent?.startsWith("Shot 13 · Cut frames"));
    assert.match(reply!.textContent!, /Current take from source frame 58 · Previous take from source frame 6$/);
    assert.match(container.textContent!, /later mix settings will stay in place/);
    assert.match(container.textContent!, /Restore master dialogue · Maren · Cut frame 300 · Restore approved timing/);
    assert.match(container.textContent!, /Redo once for the picture and again for the take’s dialogue/);
    await click("Cancel");
    assert.equal(sent.length, 0);
    const choose = (clip: typeof before | typeof after) => {
      timeline.history.undo.push({ kind: "change", label: "Dialogue", clips: [{
        trackId: "tr_test", before: clip === before ? after : before, after: clip,
      }], selections: [], tracks: [], cues: [] });
      timeline.tracks.find(track => track.id === "tr_test")!.clips = [clip];
    };
    choose(before);
    await click("Review restoration");
    assert.match(container.textContent!, /picture first, then your 2 dialogue choices in order/);
    assert.doesNotMatch(container.textContent!, /Restore master dialogue/);
    await click("Cancel");
    choose(after);
    await click("Review restoration");
    assert.match(container.textContent!, /picture first, then your 3 dialogue choices in order/);
    await click("Restore previous picture and dialogue");
    assert.equal(sent.length, 1);
    const command = sent[0]!;
    assert.ok(command.kind === "restore-topview-return");
    assert.deepEqual(command, { kind: "restore-topview-return", worldId: world.meta.worldId, productionId: production.meta.id,
      requestId: command.requestId, baseRevision: timeline.revision, timelineHash: hash, takeId: segment.id, shotId: "sh_13" });
    await act(async () => emitEvent({ type: "return-restoration.result", at: new Date().toISOString(),
      worldId: command.worldId, requestId: command.requestId, productionId: command.productionId,
      status: "refused", reason: "Selection changed." }));
    assert.match(container.textContent!, /Selection changed/);
    assert.equal(production.selections.sh_13!.acceptedTakeId, segment.id);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("locates the confirmed word on the working Cut and keeps the approved frame for comparison (#3823, #3827)", async () => {
  const pass = returnedPass(false);
  const { production, world } = pass;
  const range = approveSilentScene(pass);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const times: number[] = [];
  const current = { range, replacements: new Map<string, string>(), conforms: new Map(), speech: null,
    pauses: [{ clipId: range.slots[0]!.clipId, approvedFrame: 438, workingFrame: 444,
      changes: [{ side: "after" as const, master: 36, words: 30 }] }] };
  try {
    await act(async () => root.render(<MemoryRouter><AnimaticReview production={production} sceneId={range.sceneId}
      worldId={world.meta.worldId} range={range} current={current} decision={animaticDecision(production, range)}
      disabled={false} sceneFrame={0} onSeek={time => times.push(time)} urlFor={() => null} /></MemoryRouter>));
    const summary = container.querySelector('[aria-label="Confirmed pause change"]')!;
    assert.match(summary.textContent!, /Shot 12.*from Cut frame 438 to 444/);
    assert.match(summary.textContent!, /After the line · Master pause 36 frames · Return pause 30 frames · 6 frames shorter/);
    await act(async () => summary.querySelector("button")!.click());
    assert.deepEqual(times, [444 / 24]);
    const ending = { ...current, pauses: [{ ...current.pauses[0]!, workingFrame: 438,
      lastWord: { approved: 461, working: 467 } }] };
    await act(async () => root.render(<MemoryRouter><AnimaticReview production={production} sceneId={range.sceneId}
      worldId={world.meta.worldId} range={range} current={ending} decision={animaticDecision(production, range)}
      disabled={false} sceneFrame={0} onSeek={time => times.push(time)} urlFor={() => null} /></MemoryRouter>));
    const changed = container.querySelector('[aria-label="Confirmed pause change"]')!;
    assert.match(changed.textContent!, /last word.*Cut frame 461 to 467/);
    await act(async () => changed.querySelector("button")!.click());
    assert.deepEqual(times, [444 / 24, 467 / 24]);
    const both = { ...current, pauses: [{ ...current.pauses[0]!, lastWord: { approved: 461, working: 465 } }] };
    await act(async () => root.render(<MemoryRouter><AnimaticReview production={production} sceneId={range.sceneId}
      worldId={world.meta.worldId} range={range} current={both} decision={animaticDecision(production, range)}
      disabled={false} sceneFrame={0} onSeek={time => times.push(time)} urlFor={() => null} /></MemoryRouter>));
    const moved = container.querySelector('[aria-label="Confirmed pause change"]')!;
    assert.match(moved.textContent!, /first word.*438 to 444.*last word.*461 to 465/);
    for (const button of moved.querySelectorAll("button")) await act(async () => button.click());
    assert.deepEqual(times.slice(2), [444 / 24, 465 / 24]);
  } finally {
    await act(async () => root.unmount());
  }
});

it("shows both pauses before a director confirms, cancels or reopens a changed comparison (#3827)", async () => {
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const confirmed: number[] = [];
  const draw = (frames: number) => act(async () => root.render(<ReturnPauseDecision connected key={frames}
    pauses={[{ speaker: "Ife", shift: -frames, approvedFrame: 120, workingFrame: 120 - frames,
      cues: ["Latch"],
      ...(frames < 0 && { dip: { startFrame: 24, endFrame: 60 } }), changes: [
      { side: "before", master: 91, words: 91 - frames }, { side: "after", master: 54, words: 54 + frames },
    ] }]} confirm={() => confirmed.push(frames)} />));
  const click = (name: string) => act(async () => {
    const button = Array.from(container.querySelectorAll("button")).find(item => item.textContent === name);
    assert.ok(button, name);
    button.click();
  });
  try {
    await draw(24);
    await click("Review pause change");
    assert.match(container.textContent!, /Ife starts 24 frames early/);
    assert.match(container.textContent!, /from Cut frame 120 to 96/);
    assert.match(container.textContent!, /Latch follows the first word to Cut frame 96/);
    assert.match(container.textContent!, /every line in this pass/);
    assert.doesNotMatch(container.textContent!, /Speech first/);
    assert.match(container.textContent!, /Before the line · Master pause 91 frames · Return pause 67 frames · 24 frames shorter/);
    assert.match(container.textContent!, /After the line · Master pause 54 frames · Return pause 78 frames · 24 frames longer/);
    await click("Cancel");
    await click("Review pause change");
    await draw(1);
    assert.doesNotMatch(container.textContent!, /Confirm timing/);
    assert.equal(confirmed.length, 0);
    await click("Review pause change");
    assert.match(container.textContent!, /Ife starts 1 frame early/);
    await click("Confirm timing and use take dialogue");
    assert.deepEqual(confirmed, [1]);
    await draw(-6);
    await click("Review pause change");
    assert.match(container.textContent!, /Ife starts 6 frames late/);
    assert.match(container.textContent!, /from Cut frame 120 to 126/);
    assert.match(container.textContent!, /Speech first lowers the background.*source frames 24–59/);
    assert.match(container.textContent!, /Before the line · Master pause 91 frames · Return pause 97 frames · 6 frames longer/);
    assert.match(container.textContent!, /After the line · Master pause 54 frames · Return pause 48 frames · 6 frames shorter/);
    await click("Cancel");
    assert.deepEqual(confirmed, [1]);
    await act(async () => root.render(<ReturnPauseDecision connected pauses={[
      { speaker: "Ife", shift: 6, approvedFrame: 18, workingFrame: 24, changes: [
        { side: "before", sceneEdge: true, master: 18, words: 24 }] },
      { speaker: "Ada", shift: -6, approvedFrame: 90, workingFrame: 84, changes: [
        { side: "before", master: 36, words: 24 }, { side: "after", sceneEdge: true, master: 30, words: 36 }] },
    ]} confirm={() => confirmed.push(2)} />));
    await click("Review pause change");
    assert.match(container.textContent!, /Ife starts 6 frames late.*18 to 24.*Ada starts 6 frames early.*90 to 84/);
    assert.match(container.textContent!, /Before the line · Master pause 36 frames · Return pause 24 frames · 12 frames shorter/);
    assert.match(container.textContent!, /Scene start to first word · Master pause 18 frames · Return pause 24 frames/);
    assert.match(container.textContent!, /Last word to scene end · Master pause 30 frames · Return pause 36 frames/);
    assert.equal(container.textContent!.match(/Master pause/g)?.length, 3);
    await click("Confirm timing and use take dialogue");
    assert.deepEqual(confirmed, [1, 2]);
    await act(async () => root.render(<ReturnPauseDecision withPicture connected key="combined" sourceIn={6}
      pauses={[{ speaker: "Ada", shift: -6, approvedFrame: 90, workingFrame: 84,
        cues: ["Latch"], lastWord: { approved: 113, working: 105 },
        changes: [{ side: "before", master: 36, words: 30 }] }]} confirm={() => confirmed.push(3)} />));
    await click("Review pause change");
    assert.match(container.textContent!, /source frame 6\. The cuts stay in place/);
    assert.doesNotMatch(container.textContent!, /to align the first word/);
    assert.match(container.textContent!, /Ada starts 6 frames early.*90 to 84.*last word.*113 to 105/);
    assert.match(container.textContent!, /Latch follows the first word to Cut frame 84/);
    assert.match(container.textContent!, /picture and voices will change together/);
    assert.doesNotMatch(container.textContent!, /picture stays on its approved frames/);
    await click("Cancel");
    assert.deepEqual(confirmed, [1, 2]);
    await click("Review pause change");
    await click("Confirm timing and use picture and dialogue");
    assert.deepEqual(confirmed, [1, 2, 3]);
    await act(async () => root.render(<ReturnPauseDecision withPicture connected key="moving" movesCuts sourceIn={2}
      pauses={[{ speaker: "Ada", shift: -3, approvedFrame: 94, workingFrame: 91,
        changes: [{ side: "before", master: 43, words: 40 }] }]} confirm={() => confirmed.push(4)} />));
    await click("Review pause change");
    assert.match(container.textContent!, /source frame 2\. Check the proposed cuts above/);
    assert.doesNotMatch(container.textContent!, /cuts stay in place/);
    await click("Cancel");
    assert.deepEqual(confirmed, [1, 2, 3]);
    await act(async () => root.render(<ReturnPauseDecision connected key="ending"
      pauses={[{ speaker: "Ada", shift: 0, approvedFrame: 90, workingFrame: 90,
        lastWord: { approved: 113, working: 111 },
        changes: [{ side: "after", sceneEdge: true, master: 30, words: 32 }] }]} confirm={() => confirmed.push(4)} />));
    await click("Review pause change");
    assert.match(container.textContent!, /Ada starts on time at Cut frame 90.*last word.*Cut frame 113 to 111/);
    assert.match(container.textContent!, /Last word to scene end.*2 frames longer/);
    assert.doesNotMatch(container.textContent!, /0 frames late|spare footage/);
    await click("Cancel");
    assert.deepEqual(confirmed, [1, 2, 3]);
    await act(async () => root.render(<ReturnPauseDecision connected key="slipped" sourceIn={24}
      pauses={[{ speaker: "Ife", shift: 0, approvedFrame: 18, workingFrame: 18,
        lastWord: { approved: 53, working: 54 }, changes: [{ side: "after", master: 36, words: 35 }] }]}
      confirm={() => confirmed.push(5)} />));
    await click("Review pause change");
    assert.match(container.textContent!, /source frame 24\. The cuts stay in place/);
    assert.match(container.textContent!, /starts on time at Cut frame 18.*last word.*53 to 54/);
    assert.match(container.textContent!, /1 frame shorter/);
    assert.doesNotMatch(container.textContent!, /spare footage|keep the approved pauses|picture stays/);
    await click("Confirm timing and use picture and dialogue");
    assert.deepEqual(confirmed, [1, 2, 3, 5]);
    await act(async () => root.render(<ReturnPauseDecision connected key="reply" withPicture singleShot sourceIn={48}
      pauses={[{ speaker: "Ife", shift: 0, approvedFrame: 90, workingFrame: 90,
        lastWord: { approved: 113, working: 111 }, changes: [
          { side: "before", master: 36, words: 36 }, { side: "after", sceneEdge: true, master: 30, words: 32 },
        ] }]} confirm={() => confirmed.push(6)} />));
    assert.doesNotMatch(container.textContent!, /Confirm timing/);
    await click("Review pause change");
    assert.match(container.textContent!, /Try slot dialogue in mix.*only in this shot/);
    assert.match(container.textContent!, /source frame 48.*starts on time at Cut frame 90.*113 to 111/);
    assert.match(container.textContent!, /Last word to scene end.*2 frames longer/);
    assert.doesNotMatch(container.textContent!, /every line in this pass/);
    await click("Cancel");
    assert.deepEqual(confirmed, [1, 2, 3, 5]);
    await click("Review pause change");
    await click("Confirm timing and use picture and dialogue");
    assert.deepEqual(confirmed, [1, 2, 3, 5, 6]);
  } finally {
    await act(async () => root.unmount());
  }
});

it("lets the director restore a master after losing the movie without sending clips or retrying (#3828)", async () => {
  const { production, world, take, timeline, hash } = switchedPass();
  timeline.tracks.push({ kind: "dialogue", id: "tr_test", name: "Voices", muted: false, order: 9,
    clips: [{ id: "cl_read", startFrame: 300, durationFrames: 48, sourceInFrames: 0, source:
      { kind: "performance", performanceId: "pf_" + ulid(), shotId: "sh_12", label: "Read", sourceHash: hash, leadInSec: 0,
        timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } },
        takeSound: { takeId: take.id, sourceHash: take.mediaHash!, offsetSec: 0 } } }] });
  delete take.media;
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  const state = { ...cutLayoutFixture(), world };
  __setStateForTest(state, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  try {
    await act(async () => root.render(<ReturnVoiceAction world={world} production={production} sourceId={take.id} />));
    const restore = container.querySelector("button")!;
    assert.equal(restore.textContent, "Restore master dialogue");
    await act(async () => { restore.click(); restore.click(); });
    const cmd = sent[0];
    assert.ok(cmd?.kind === "apply-return-conform" && cmd.sound === "master" && cmd.sourceId === take.id);
    assert.equal(cmd.groupId, "dialogue");
    assert.equal("commands" in cmd, false);
    await act(async () => __setStateForTest(state, { connection: "closed" }));
    assert.ok(container.querySelector("button")!.hasAttribute("disabled"));
    await act(async () => __setStateForTest(state, { connection: "open" }));
    assert.equal(sent.length, 1);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

function talkingPass() {
  const pass = returnedPass();
  const { production, take, first, segment, decision } = pass;
  const word = (text: string, at: number) => ({ text, startSec: at / 24, endSec: (at + 3) / 24, probability: .94 });
  const cue = { performanceId: "reading", speaker: "Ife", text: "Open the door!", startFrame: 45, endFrame: 80, wholeReading: true };
  const payload = happyWanBody(decision.request, () => "file");
  decision.request.dialogueCues = [cue];
  assert.deepEqual(happyWanBody(decision.request, () => "file"), payload, "review cues stay out of the provider body");
  const record = (part: Take, words: ReturnType<typeof word>[]) => ({
    schemaVersion: 1 as const, kind: "after-take" as const, ts: new Date().toISOString(), takeId: part.id,
    shotId: part.coversShots[0]!, sourceHash: take.mediaHash!, items: [], skipped: [],
    returnSpeech: { startSec: part.segment!.inSec, endSec: part.segment!.outSec, words },
  });
  const second = record(segment, [word("the", 3), word("door", 9)]);
  production.takeChecks = { [first.id]: record(first, [word("Open", 21)]), [segment.id]: second };
  return { ...pass, cue, second, word };
}

it("links a changed speaking passage back to its own Cut without enabling a stale review (#3828)", () => {
  const { world, production, segment, decision } = talkingPass();
  const approval = production.animaticApprovals![0]!;
  const before = structuredClone(production);
  const render = () => renderToStaticMarkup(<MemoryRouter>
    <TopviewReturn world={world} production={production} take={segment} shotId="sh_13" />
  </MemoryRouter>);
  const html = render();
  assert.match(html, /no longer matches the approved Take Score/);
  assert.ok(html.includes(`href="/w/${world.meta.worldId}/p/${production.meta.id}/cut?scene=${decision.request.sceneId}"`));
  assert.match(html, /Take Score timing/);
  assert.doesNotMatch(html, /Watch with master|Allow sync exception/);
  assert.deepEqual(production, before);
  const scenes = production.scenes;
  production.scenes = scenes.filter(scene => scene.id !== decision.request.sceneId);
  assert.doesNotMatch(render(), /Compare this scene/, "avoid a stale link after scene removal");
  production.scenes = scenes;
  approval.requestId = ulid();
  assert.doesNotMatch(render(), /Compare this scene/, "an older approval cannot be restored by undoing a trim");
});

it("reads the same Sent Take Score from a segment or the original after the scene changes (#3826)", async () => {
  const { world, production, segment, take, decision } = talkingPass();
  const scene = production.scenes.find(item => item.id === decision.request.sceneId)!;
  if (!("shots" in scene)) throw new Error("Expected a saved scene.");
  const shot = scene.shots.find(item => item.id === "sh_13")!;
  delete scene.score;
  delete production.animaticApprovals;
  shot.promptOverride = { capability: "video", text: "Today's direction.", sheetVersions: {} };
  shot.whereabouts = { opens: "Today's blocking" };
  segment.prompt = "A segment note.";
  decision.request.prompt = "Keep still.\nThey walk on. Follow <<<Video1>>>.";
  decision.approval.allowCastAsComposition = true;
  decision.approval.compositionLikenesses = [decision.request.inputImages[0]!.digest];
  const room = { role: "room", subject: "Kitchen", path: "references/kitchen/window.png" } as const;
  decision.request.inputImages[0]!.bindings.push({ ...room, shotId: "sh_12", lookId: "evening" },
    { ...room, shotId: "sh_13", viewId: "window" });
  const person = { subject: "Ife", path: "references/ife/coat.png", shotId: "sh_12" };
  const propId = "prop_" + ulid();
  const states = ["first", "second"].map(referenceId => ({ propId, stateId: "pst_" + ulid(), referenceId,
    resolutionSource: "shot" as const, overrideSource: null }));
  decision.request.inputImages.push({ name: "Image2", digest: "sha256:" + sha256Hex("coat"), bindings: [
    { ...person, role: "body", lookId: "standing" }, { ...person, role: "wardrobe", lookId: "coat" },
  ] }, { name: "Image3", digest: "sha256:" + sha256Hex("lamp"), bindings: states.map((propState, i) => ({
    role: "prop", subject: "Lamp · Open", shotId: "sh_" + (12 + i), path: "lamp.png", propState,
  })) });
  decision.request.inputVideos = [{ name: "Video1", digest: "sha256:" + sha256Hex("move"), durationSec: 50 / 24,
    bindings: [{ role: "camera", subject: "shot 12", shotId: "sh_12", path: "artifacts/move.mp4" }] }];
  Object.assign(decision.request, happyWanEstimate(133, 24, 720, true));
  decision.request.inputAudios.push({ name: "Audio1", digest: "sha256:" + sha256Hex("voice"), durationSec: 3,
    bindings: [{ role: "guide", shotId: "sh_12", playsIn: ["sh_12", "sh_13"], path: "guide.wav", subject: "Ife" }] });
  decision.request.dialogueCues!.push({ performanceId: "tail", speaker: "Ife", text: "Wait.",
    startFrame: 133, endFrame: 133, wholeReading: false,
    direction: { shots: [13], playing: "Stay calm.", listener: "Step back." },
    guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 1 / 48000, startSample: 0, endSample: 1 } });
  decision.request.promptOverrides = [{ clipId: decision.request.pieces[0]!.clipId,
    staleSheets: [{ sheetId: "maren-kest", from: 2, to: 3 }] }];
  decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
  const before = structuredClone(production);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const render = async (item: Take) => act(async () => root.render(<ScoreSent world={world} production={production}
    scene={scene} shot={shot} take={item} family="wan" onOpenScore={() => {}} />));
  try {
    await render(segment);
    const sent = container.querySelector('[aria-label="Sent Take Score"]');
    assert.ok(sent);
    assert.equal(sent.querySelector("pre")?.textContent, decision.request.prompt);
    assert.match(sent.textContent!, /HappyWan.*720p.*24 fps.*2.40 credits.*3.00 credits/);
    assert.match(sent.textContent!, /Keep 133 frames \(5\.542 s\).*No spare frames at the start.*Trim 11 frames from the end \(133–143\)/);
    assert.match(sent.textContent!, /Scene frames 50–119 stay in the Cut between these shots/);
    assert.match(sent.textContent!, /Take frames 50–132.*Scene frames 120–202.*Ife.*Open the door!/);
    assert.match(sent.textContent!, /Less than one frame · Take frame 132“Wait\.”/);
    assert.equal(decision.request.dialogueCues!.at(-1)!.startFrame, 133, "keep the old sealed cue unchanged");
    assert.match(sent.textContent!, /Direction for shot 13.*Playing · Stay calm\..*Listener · Step back\./);
    assert.match(sent.textContent!, /Image1.*composition.*shot 13.*Take picture frames 50–132/);
    assert.match(sent.textContent!, /room · Kitchen · Plate · Shot 1 in take.*room · Kitchen · View · Shot 2 in take/);
    assert.match(sent.textContent!, /Image1.*marked and kept a likeness/);
    assert.match(sent.textContent!, /body · Ife · Body reference · Shot 1 in take.*wardrobe · Ife · Costume · Shot 1 in take/);
    const uses = sent.querySelectorAll('[aria-label="Sent references"] details');
    assert.equal(uses.length, 2);
    for (const [i, state] of states.entries()) {
      const ids = uses[i]!;
      assert.ok(ids.querySelector("summary")!.textContent!.includes("Shot " + (1 + i) + " in take"));
      for (const id of [propId, state.stateId, state.referenceId]) assert.ok(ids.textContent!.includes(id));
      assert.ok(!ids.textContent!.includes(states[1 - i]!.stateId));
    }
    assert.match(sent.textContent!, /Image1.*Video1 · 2\.083 s.*camera · shot 12.*Take picture frames 0–49.*Audio1/);
    assert.match(sent.textContent!, /Recorded for Shot 1 in take · Plays over Shot 1 in take, Shot 2 in take · Take picture frames 0–49, 50–132/);
    assert.match(sent.textContent!, /Manual video prompt.*maren-kest changed from v2 to v3/);
    assert.doesNotMatch(sent.textContent!, /before pricing/);
    assert.ok(sent.textContent!.includes(decision.quote.digest));
    assert.doesNotMatch(sent.textContent!, /Today's direction|Today's blocking|segment note|balance|animatics\//i);
    assert.equal(sent.querySelector("input, button, img, audio, video"), null);
    const text = sent.textContent;
    await render(take);
    assert.equal(container.querySelector('[aria-label="Sent Take Score"]')?.textContent, text);
    await act(async () => root.render(<TopviewReturn world={world} production={production} take={segment} shotId={shot.id} />));
    container.querySelectorAll("video").forEach(player => { player.pause = () => {}; });
    assert.equal(container.querySelector('[aria-label="Sent Take Score"]')?.textContent, text);
    assert.deepEqual(production, before);
    assert.match(text!, /Mute the return/);
    delete decision.approval.compositionLikenesses;
    decision.request.inputImages[0]!.guidePortraits = [{ sheetId: "ife", subject: "Ife", role: "wardrobe" }];
    decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
    await render(segment);
    const checked = container.querySelector('[aria-label="Sent references"]')!.textContent!;
    assert.match(checked, /Image1 · shot 13 · Same image as Ife · speaker’s wardrobe/);
    assert.doesNotMatch(checked, /marked and kept|references\/ife|lamp\.png/);
    decision.request.sound = "checked-return-or-master";
    await render(segment);
    assert.match(container.textContent!, /Sent Take Score unavailable/, "sound is part of the sealed order");
    decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
    await render(segment);
    assert.match(container.textContent!, /Request spoken dialogue.*Voice matching is unverified/);
    const second = decision.request.pieces[1]!;
    Object.assign(second, { sceneStart: 51, startFrame: 351, endFrame: 444, takeEnd: 143 });
    Object.assign(decision.request, { durationFrames: 143 }, happyWanEstimate(143, 24, 720));
    decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
    await render(segment);
    assert.match(container.textContent!, /Trim the last frame \(143\).*Scene frame 50 stays in the Cut/);
    Object.assign(second, { sceneStart: 50, startFrame: 350, endFrame: 444, takeEnd: 144 });
    Object.assign(decision.request, { durationFrames: 144 }, happyWanEstimate(144, 24, 720));
    decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
    await render(segment);
    assert.match(container.textContent!, /No spare frames at either end/);
    assert.doesNotMatch(container.textContent!, /between these shots|Trim 0/);
    decision.request.prompt = "A later edit.";
    await render(segment);
    assert.match(container.textContent!, /Sent Take Score unavailable/);
    assert.doesNotMatch(container.textContent!, /A later edit/);
    delete take.params.topviewDecision;
    await render(segment);
    assert.match(container.textContent!, /Sent Take Score unavailable/);
    assert.doesNotMatch(container.textContent!, /Today's direction|segment note/);
  } finally { await act(async () => root.unmount()); }
});

it("compares one line over a shot change and identifies missing, wrong and repeated words on source time", () => {
  const { review, second, word, cue } = talkingPass();
  assert.equal(review().dialogue.cues[0]!.firstWordFrame, cue.startFrame - 24);
  assert.equal(review().dialogue.cues[0]!.lastWordEnd, 62);
  assert.deepEqual(review().dialogue.heard.map(item => item.frame), [21, 53, 59]);
  assert.deepEqual(review().dialogue.differences, []);
  second.returnSpeech.words = [word("the", 3), word("gate", 9), word("gate", 15)];
  assert.deepEqual(review().dialogue.differences, [
    { kind: "missing", text: "door", frame: 45 },
    { kind: "extra", text: "gate", frame: 59 },
    { kind: "extra", text: "gate", frame: 65 },
  ]);
  assert.equal(review().dialogue.cues[0]!.firstWordFrame, undefined);
});

it("withholds a word verdict for excerpts, overlap, gaps, older records and stale media", () => {
  const { review, second, cue, decision, production } = talkingPass();
  cue.wholeReading = false;
  assert.match(review().dialogue.unavailable!, /part of a line/);
  cue.wholeReading = true;
  decision.request.dialogueCues!.push({ ...cue, speaker: "Ade" });
  assert.match(review().dialogue.unavailable!, /overlap/);
  decision.request.dialogueCues!.pop();
  second.returnSpeech.startSec += .5;
  assert.match(review().dialogue.unavailable!, /intervals/);
  second.sourceHash = "sha256:" + "b".repeat(64);
  assert.match(review().dialogue.unavailable!, /incomplete/);
  delete production.takeChecks;
  assert.match(review().dialogue.unavailable!, /incomplete/);
  assert.deepEqual(review().dialogue.differences, []);
});

it("compares a returned take on the approved frame clock without selecting or placing it (#3827)", () => {
  const { production, segment, review, probe } = returnedPass();
  const before = structuredClone(production);
  const html = renderToStaticMarkup(<TopviewReturn production={production} take={segment} shotId="sh_13" />);
  assert.match(html, /Scene frame 120 · 83 frames needed/);
  assert.match(html, /Planned source frames 50–132 · Filed segment 50–132/);
  assert.match(html, /Detected cut/);
  assert.match(html, /Requested 144 frames.*145 frames at Cut speed/);
  assert.match(html, /Estimate 2.40 credits · Budget 3.00 credits · Charge unconfirmed/);
  assert.deepEqual(review().issues, []);
  assert.deepEqual(production, before);
  assert.equal(topviewReturnReview(production, segment, "sh_12"), null);
  segment.segment!.outSec = 132.9 / 24;
  assert.match(returnPictureHold(production, segment, [])!, /Short by 1 frame\./);
  assert.match(review().issues.join(" "), /Short by 1 frame at/);
  segment.segment!.outSec = 133 / 24;
  probe.mediaInfo.durationSec = 132 / 24;
  assert.match(review().issues.join(" "), /Short by 1 frame at/);
  assert.deepEqual(review().findings, [{ frame: 50, message: "sh_13 is short by 1 frame" }]);
  segment.segment!.inSec = 51 / 24;
  assert.match(review().issues.join(" "), /Start moved/);
  probe.sourceHash = "sha256:" + "b".repeat(64);
  production.animaticApprovals![0]!.requestId = ulid();
  assert.equal(review().sourceFrames, null);
  assert.match(review().issues.join(" "), /earlier approval.*No matching measurement/);
});

it("scrubs the whole return against pinned pictures, skipping the intervening scene frames and leaving handles blank", () => {
  const { world, production, segment, review, path, scan } = returnedPass();
  const { slots } = review();
  assert.equal(topviewFrame(slots, 49)?.sceneFrame, 49);
  assert.deepEqual(topviewFrame(slots, 50), { shotId: "sh_13", sceneFrame: 120, picture: path });
  assert.equal(topviewFrame(slots, 132)?.sceneFrame, 202);
  assert.equal(topviewFrame(slots, 133), null);
  assert.deepEqual(review().findings, []);
  scan.cuts = [12 / 24, 50 / 24, 140 / 24];
  assert.deepEqual(review().findings, [{ frame: 12, message: "Unmatched cut" }, { frame: 140, message: "Cut in the tail" }]);
  const html = renderToStaticMarkup(<TopviewReturn world={world} production={production} take={segment} shotId="sh_13" />);
  assert.match(html, /Source frame 50 · Shot 13 · Scene frame 120/);
  assert.match(html, /Planned cuts 1 · Detected in the file 3/);
  assert.match(html, /Return frame at Cut speed/);
  assert.ok(html.includes(path));
  assert.match(html, /return.mp4/);
  assert.doesNotMatch(html, /artifacts\/old.png/);
  production.animaticApprovals![0]!.media[0]!.hash = "sha256:" + "b".repeat(64);
  assert.equal(review().slots[1]!.picture, null);
});

// Chromium truncates seeks to microseconds. Each 24 fps fixture must land
// inside the requested picture, within one microsecond of the Cut's sample.
function expectPictureFrame(video: HTMLVideoElement, frame: number) {
  const us = Math.floor(video.currentTime * 1e6);
  assert.equal(Math.floor(us * 24 / 1e6), frame);
  assert.ok(Math.abs(us - frame * 1e6 / 24 - 100) <= 1);
}

it("starts the approved Stage movie at its own shot, follows single frames and clears the tail (#3827)", async () => {
  const { world, production, review, decision } = returnedPass(false);
  const digest = decision.request.approvalDigest, file = digest.slice(7) + ".mp4";
  const path = `productions/${production.meta.id}/animatics/${file}`;
  production.animaticApprovals![0]!.media = [{ path: "artifacts/gate.mp4", file, hash: digest }];
  decision.request.inputImages = [];
  decision.request.inputVideos = [{ name: "Video1", digest, durationSec: 83 / 24,
    bindings: [{ role: "camera", subject: "shot 13", shotId: "sh_13", path }] }];
  const { slots } = review();
  assert.equal(topviewFrame(slots, 49)?.picture, null);
  assert.deepEqual(topviewFrame(slots, 50), { shotId: "sh_13", sceneFrame: 120, picture: path, cameraFrame: 0 });
  assert.equal(topviewFrame(slots, 132)?.cameraFrame, 82);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const click = (label: string) => act(async () => {
    Array.from(container.querySelectorAll("button")).find(button => button.textContent === label)!.click();
  });
  try {
    await act(async () => root.render(<MemoryRouter><ReturnMonitor world={world} review={review()} /></MemoryRouter>));
    const camera = container.querySelector<HTMLVideoElement>('[aria-label="Approved Stage blockout"]')!;
    const source = container.querySelector<HTMLVideoElement>('[aria-label="Returned picture"]')!;
    source.pause = camera.pause = () => {};
    assert.ok(camera.src.endsWith(path));
    assert.equal(camera.muted, true);
    Object.defineProperty(camera, "readyState", { value: 2 });
    Object.defineProperty(source, "readyState", { value: 2 });
    await click("Next frame");
    assert.equal(camera.currentTime, .041767);
    expectPictureFrame(source, 51);
    await click("Previous frame");
    expectPictureFrame(camera, 0);
    expectPictureFrame(source, 50);
    await click("Last · 144");
    assert.equal(container.querySelector('[aria-label="Approved Stage blockout"]'), null);
    assert.equal(container.querySelector("video"), source);
    assert.match(container.textContent!, /Outside the planned edit/);
  } finally {
    await act(async () => root.unmount());
  }
  production.animaticApprovals![0]!.media[0]!.hash = "sha256:" + "b".repeat(64);
  assert.equal(review().slots[1]!.picture, null);
});

it("separates missing, ambiguous, moved and superseded segments and ignores scans of other bytes", () => {
  const { production, segment, first, review, scan } = returnedPass();
  scan.cuts = [];
  first.params.segmentCut = { planned: { inSec: 0, outSec: 50 / 24 }, out: "plan" };
  assert.deepEqual(review().findings, [{ frame: 50, message: "No confirmed cut between shots" }]);
  first.params.segmentCut = { planned: { inSec: 0, outSec: 50 / 24 }, out: "cut" };
  first.segment!.outSec = segment.segment!.inSec = 49 / 24;
  scan.cuts = [49 / 24];
  assert.deepEqual(review().findings, [{ frame: 0, message: "sh_12 is short by 1 frame" },
    { frame: 49, message: "Cut moved from frame 50" }]);
  const replacement = { ...segment, id: "tk_" + ulid() };
  production.takes.push(replacement);
  assert.ok(review().findings.some(item => item.message.includes("Conflicting")));
  assert.match(returnPictureHold(production, segment)!, /current cut/);
  assert.match(returnPictureHold(production, replacement)!, /current cut/);
  replacement.params = { segmentCut: { planned: { inSec: 50 / 24, outSec: 133 / 24 }, in: "cut", replaces: segment.id } };
  assert.equal(review().slots[1]!.segmentId, replacement.id);
  assert.equal(returnPictureHold(production, replacement), null);
  assert.match(returnPictureHold(production, segment)!, /current cut/);
  assert.match(review().issues.join(" "), /no longer the unique current/);
  production.takes = production.takes.filter(item => item.id !== first.id);
  assert.match(review().findings[0]!.message, /Missing segment/);
  scan.sourceHash = "sha256:" + "b".repeat(64);
  assert.equal(review().cuts, null);
  assert.match(review().issues.join(" "), /scan unavailable/);
});

it("keeps a late return visible but out of a newer scene approval (#3827)", () => {
  const { production, segment, review, take } = returnedPass();
  const saved = production.animaticApprovals![0]!;
  const later = { ...saved, requestId: ulid() };
  production.animaticApprovals!.push({ ...later, sceneId: "sc_05" });
  assert.equal(returnPictureHold(production, segment), null, "independent approvals can advance");
  production.animaticApprovals!.push(later);
  assert.match(returnPictureHold(production, segment)!, /latest animatic/);
  assert.equal(review().approved?.requestId, saved.requestId);
  delete take.params.topviewPicture;
  assert.match(returnPictureHold(production, segment)!, /latest animatic/);
  production.animaticApprovals!.pop();
  saved.digest = "sha256:" + "c".repeat(64);
  assert.match(returnPictureHold(production, segment)!, /latest animatic/);
  production.takes = production.takes.filter(item => item.id !== take.id);
  assert.match(returnPictureHold(production, segment)!, /Restore the original pass/);
});

it("holds the selected frame as local words arrive, but starts another segment at its own mark (#3827)", async () => {
  const { world, production, segment, first, second } = talkingPass();
  delete production.takeChecks![segment.id];
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const render = (take: Take) => act(async () => root.render(<MemoryRouter><TopviewReturn world={world}
    production={production} take={take} shotId={take.coversShots[0]!} /></MemoryRouter>));
  const player = () => container.querySelector("video")!;
  try {
    await render(segment);
    const initial = player();
    let stopped = false;
    initial.pause = () => { stopped = true; };
    await act(async () => { Array.from(container.querySelectorAll("button")).find(b => b.textContent === "Next frame")!.click(); });
    assert.match(container.querySelector("label")!.textContent!, /Source frame 51/);
    production.takeChecks![segment.id] = second;
    await render(segment);
    assert.ok(stopped, "the old review stops when its evidence changes");
    assert.notEqual(player(), initial);
    player().pause = () => {};
    assert.match(container.querySelector("label")!.textContent!, /Source frame 51/);
    await act(async () => { player().dispatchEvent(new window.Event("loadedmetadata")); });
    expectPictureFrame(player(), 51);
    await render(first);
    player().pause = () => {};
    assert.match(container.querySelector("label")!.textContent!, /Source frame 0\b/);
  } finally {
    await act(async () => root.unmount());
  }
});

it("steps across a scene gap and jumps to a finding on the muted source without changing a selection", async () => {
  const { world, production, segment, scan } = talkingPass();
  scan.cuts.unshift(12 / 24);
  const before = structuredClone(production);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const plays: HTMLVideoElement[] = [];
  let paused = true;
  try {
    await act(async () => root.render(<MemoryRouter><TopviewReturn world={world} production={production} take={segment} shotId="sh_13"
      onPlay={video => { plays.push(video); }} /></MemoryRouter>));
    const video = container.querySelector("video")!;
    Object.defineProperty(video, "readyState", { value: 1 });
    Object.defineProperty(video, "paused", { get: () => paused });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    const click = (label: string) => act(async () => {
      Array.from(container.querySelectorAll("button")).find(button => button.textContent === label)!.click();
    });
    await click("Previous frame");
    expectPictureFrame(video, 49);
    assert.match(container.querySelector("label")!.textContent!, /Scene frame 49/);
    await click("Next frame");
    expectPictureFrame(video, 50);
    assert.match(container.querySelector("label")!.textContent!, /Scene frame 120/);
    await click("Frame 12");
    expectPictureFrame(video, 12);
    await click("Possible flash · frame 3");
    assert.equal(video.currentTime, .125, "a finding keeps its measured timestamp");
    assert.match(container.textContent!, /People are not identified automatically/);
    assert.doesNotMatch(container.textContent!, /Prepare retake/, "a changed scene cannot prepare a retake");
    await click("Last · 144");
    assert.equal(video.currentTime, 6);
    await click("First · 0");
    assert.equal(video.currentTime, 0);
    assert.match(container.textContent!, /24 frames before cue start/);
    await click("First word · 21");
    expectPictureFrame(video, 21);
    assert.match(container.textContent!, /Heard here · Open/);
    await click("Cue · 45");
    expectPictureFrame(video, 45);
    await click("door · 59");
    expectPictureFrame(video, 59);
    assert.match(container.textContent!, /Heard here · door/);
    await click("Listen to return");
    assert.equal(plays[0], video);
    assert.equal(video.muted, false);
    expectPictureFrame(video, 59);
    await act(async () => { video.currentTime = 63 / 24; video.dispatchEvent(new window.Event("timeupdate")); });
    assert.match(container.querySelector("label")!.textContent!, /Source frame 63/);
    await click("Frame 12");
    assert.equal(paused, true);
    assert.equal(video.muted, true);
    await click("Listen to return");
    assert.equal(paused, false);
    assert.deepEqual(production, before);
  } finally {
    await act(async () => root.unmount());
  }
  assert.equal(paused, true);
});

it("tries one crossing line in the retained scene mix without changing the Cut or granting a sync review (#3828)", async () => {
  const { world, production, decision, review, first, segment, scan } = returnedPass();
  const record = production.animaticApprovals![0]!;
  const voice = "productions/film/performances/read/line.wav", room = "artifacts/room.wav";
  const digest = "sha256:" + "1".repeat(64);
  record.media.push({ path: voice, hash: digest, file: "1".repeat(64) + ".wav" },
    { path: room, hash: "sha256:" + "2".repeat(64), file: "2".repeat(64) + ".wav" });
  const audio = [
    { role: "dialogue", clipId: "cl_read", path: voice, startSec: 1.5, endSec: 3.5, sourceInSec: 0, gainDb: -3 },
    { role: "ambience", clipId: "cl_room", path: room, startSec: 0, endSec: 7, sourceInSec: 0, gainDb: -6 },
  ];
  record.snapshot = JSON.stringify({ cues: { cl_read: { sourceId: "read" } }, plan: {
    frameRate: 24, totalSec: 7, items: [], overlays: [], speech: [], audio, mix: DEFAULT_MIX, subtitles: null,
  } });
  const { request } = decision;
  request.pieces[0]!.sceneStart = 24;
  request.pieces[1]!.sceneStart = 74;
  const path = `productions/${record.productionId}/animatics/${"1".repeat(64)}.wav`;
  request.inputAudios.push({ name: "Audio1", digest, bindings: [{ role: "guide", subject: "Maren", shotId: "sh_12", path }] });
  request.dialogueCues = [{ performanceId: "read", speaker: "Maren", text: "Wait here", startFrame: 12, endFrame: 60,
    wholeReading: true, guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 2, startSample: 0, endSample: 96000 } }];
  const current = review();
  current.remake = { record, request };
  current.dialogue = compareReturnWords(request.dialogueCues, [
    { text: "Wait", frame: 16, endFrame: 24, probability: .95 }, { text: "here", frame: 46, endFrame: 58, probability: .95 },
  ]);
  const sound = returnDialogueAudition(current);
  assert.ok(sound);
  assert.equal(sound.sourceEnd, 133, "leave out the extra movie tail");
  assert.deepEqual(sound.mix.audio.map(item => [item.path, item.startSec, item.sourceInSec, item.gainDb]),
    [[current.sourcePath, .5, .5, -3], [room, 0, 1, -6]]);
  assert.deepEqual(sound.mix.mix, DEFAULT_MIX);
  for (const edit of ["uncertain", "late", "excerpt", "changed", "duplicate", "gap", "short"]) {
    const copy = structuredClone(current);
    if (edit === "uncertain") copy.dialogue.heard[0]!.probability = .4;
    if (edit === "late") copy.dialogue.cues[0]!.lastWordEnd = 61;
    if (edit === "excerpt") copy.dialogue.cues[0]!.wholeReading = false;
    if (edit === "changed") copy.remake!.request.inputAudios[0]!.digest = "sha256:" + "3".repeat(64);
    if (edit === "duplicate") copy.remake!.record.media.find(item => item.path === room)!.hash = digest;
    if (edit === "gap") copy.slots[1]!.sceneStart++;
    if (edit === "short") copy.sourceFrames = 132;
    assert.equal(returnDialogueAudition(copy), null, edit);
  }
  // The picture cut, the first spoken word and the end of the line are
  // all four frames late. The retained room must stay on the scene clock.
  first.segment!.outSec = segment.segment!.inSec = scan.cuts[0] = 54 / 24;
  const late = review();
  late.remake = current.remake;
  late.mapping = returnWindows(late.slots, scan, late.fps, scan.durationSec);
  late.dialogue = structuredClone(current.dialogue);
  late.dialogue.cues[0]!.master = { firstWordFrame: 12, lastWordEnd: 54 };
  const shifted = returnDialogueAudition(late);
  assert.ok(shifted);
  assert.deepEqual([shifted.sourceIn, shifted.sourceEnd], [4, 137]);
  assert.deepEqual(shifted.mix.audio.map(item => [item.startSec, item.sourceInSec]), [[.5, 16 / 24], [0, 1]]);
  // On a single shot the spare frames can fix the entrance even if
  // the line runs longer. Only the audition subtracts the trim from the dip.
  const single = structuredClone(late);
  single.slots = [{ ...single.slots[0]!, takeEnd: single.slots[1]!.takeEnd, segmentId: undefined, filed: null }];
  single.mapping = returnWindows(single.slots, { ...scan, cuts: [] }, single.fps, scan.durationSec);
  single.dialogue.cues[0]!.master!.lastWordEnd--;
  const approved = JSON.parse(single.remake!.record.snapshot);
  approved.plan.speech = [{ startSec: 1.5, endSec: 3.5 }];
  single.remake!.record.snapshot = JSON.stringify(approved);
  const slipped = returnDialogueAudition(single);
  assert.ok(slipped);
  assert.equal(slipped.sourceIn, 4);
  assert.deepEqual(slipped.dips, [{ startFrame: 16, endFrame: 58 }]);
  assert.deepEqual(slipped.mix.speech, [{ startSec: .5, endSec: 54 / 24 }]);
  assert.deepEqual(slipped.mix.audio, shifted.mix.audio);
  single.dialogue.cues[0]!.lastWordEnd = 65;
  assert.equal(returnDialogueAudition(single), null, "the last word must fit after the slip");
  const twice = structuredClone(late);
  const saved = JSON.parse(twice.remake!.record.snapshot);
  saved.plan.audio.push({ ...audio[0], clipId: "cl_again", startSec: 4.5, endSec: 6.5 });
  saved.cues.cl_again = { sourceId: "read" };
  twice.remake!.record.snapshot = JSON.stringify(saved);
  twice.dialogue.cues.push({ ...twice.dialogue.cues[0]!, startFrame: 84, endFrame: 132,
    firstWordFrame: 88, lastWordEnd: 130, master: { firstWordFrame: 84, lastWordEnd: 126 } });
  twice.dialogue.heard.push(...late.dialogue.heard.map(word => ({ ...word, frame: word.frame + 72, endFrame: word.endFrame + 72 })));
  assert.equal(returnDialogueAudition(twice)?.sourceIn, 4);
  twice.dialogue.cues[1]!.master!.firstWordFrame++;
  assert.equal(returnDialogueAudition(twice)?.sourceIn, 4, "keep the measured picture trim when the reply differs");
  assert.equal(returnDialogueAudition({ ...twice, tailSlip: 0 })?.sourceIn, 0, "no common trim without the measured cut");
  // A reply with a different entrance can move its own automatic dip.
  // Keep the first voice and the continuous bed on their original clocks.
  saved.plan.mix.releaseMs = 30;
  saved.plan.speech = [{ startSec: 1.5, endSec: 3.5 }, { startSec: 4.5, endSec: 6.5 }];
  twice.remake!.record.snapshot = JSON.stringify(saved);
  const trimmed = returnDialogueAudition(twice);
  assert.deepEqual(trimmed?.dips, [undefined, { startFrame: 88, endFrame: 130 }]);
  assert.deepEqual(trimmed?.mix.speech, [{ startSec: .5, endSec: 2.5 }, { startSec: 84 / 24, endSec: 126 / 24 }]);
  assert.deepEqual(trimmed?.mix.audio.map(item => item.sourceInSec), [16 / 24, 1, 88 / 24]);
  const reply = structuredClone(twice);
  reply.tailSlip = 0;
  reply.dialogue.cues[0]!.master = { firstWordFrame: 16, lastWordEnd: 58 };
  reply.dialogue.cues[1]!.master = { firstWordFrame: 90, lastWordEnd: 132 };
  const audition = returnDialogueAudition(reply);
  assert.deepEqual(audition?.dips, [undefined, { startFrame: 88, endFrame: 130 }]);
  assert.deepEqual(audition?.mix.speech, [{ startSec: .5, endSec: 2.5 }, { startSec: 88 / 24, endSec: 130 / 24 }]);
  assert.deepEqual(audition?.mix.audio.map(item => item.sourceInSec), [.5, 1, 3.5]);
  const ending = structuredClone(reply);
  ending.dialogue.cues[1]!.master!.firstWordFrame = 88;
  const shorter = returnDialogueAudition(ending);
  assert.deepEqual(shorter?.dips, [undefined, { startFrame: 88, endFrame: 130 }]);
  assert.deepEqual(shorter?.mix.speech, audition?.mix.speech);
  // A changed entrance and duration move the dip to the two measured
  // edges, even if the last word happens to end on time.
  ending.dialogue.cues[1]!.master!.firstWordFrame = 89;
  assert.deepEqual(returnDialogueAudition(ending)?.dips, audition?.dips);
  ending.dialogue.cues[1]!.master!.lastWordEnd = 130;
  assert.deepEqual(returnDialogueAudition(ending)?.dips, audition?.dips);
  reply.dialogue.cues[0]!.master = { firstWordFrame: 12, lastWordEnd: 54 };
  const both = returnDialogueAudition(reply);
  assert.deepEqual(both?.dips, [{ startFrame: 16, endFrame: 58 }, { startFrame: 88, endFrame: 130 }]);
  assert.deepEqual(both?.mix.speech, [{ startSec: 16 / 24, endSec: 58 / 24 }, { startSec: 88 / 24, endSec: 130 / 24 }]);
  const crossing = structuredClone(late);
  crossing.dialogue.cues[0]!.master!.lastWordEnd++;
  crossing.remake!.record.snapshot = JSON.stringify(approved);
  const aligned = returnDialogueAudition(crossing);
  assert.equal(aligned?.sourceIn, 4, "align the cut and first word before comparing the last word");
  assert.deepEqual(aligned.mix.audio, shifted.mix.audio);
  assert.deepEqual(aligned.mix.speech, [{ startSec: .5, endSec: 54 / 24 }]);
  assert.equal(returnDialogueAudition({ ...crossing, tailSlip: 0 })?.sourceIn, 0, "no verified group trim");
  for (const edit of ["short", "cut", "unmeasured"]) {
    const copy = structuredClone(late);
    if (edit === "short") copy.sourceFrames = 136;
    if (edit === "cut") copy.mapping!.windows[0]!.sourceEnd--;
    if (edit === "unmeasured") delete copy.dialogue.cues[0]!.master;
    assert.equal(returnDialogueAudition(copy)?.sourceIn, 0, edit);
  }
  const before = structuredClone(production);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: string[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) { sent.push(raw); } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
  try {
    await act(async () => root.render(<ReturnMonitor world={world} review={current} />));
    const video = container.querySelector("video")!;
    let paused = true;
    Object.defineProperties(video, { readyState: { value: 1 }, paused: { get: () => paused } });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    await act(async () => button("Try return dialogue in mix")!.click());
    expectPictureFrame(video, 0);
    assert.equal(video.muted, true);
    assert.match(container.textContent!, /Return audio during dialogue only · Master voices muted/);
    await act(async () => button("Pause return")!.click());
    assert.ok(button("Play with approved sound"));
    assert.ok(button("Listen to return"));
    // End the room recording during the reply's release. The first dip still moves.
    const short = structuredClone(reply);
    saved.plan.audio[1].endSec = 6.52;
    short.remake!.record.snapshot = JSON.stringify(saved);
    const trial = returnDialogueAudition(short);
    assert.deepEqual(trial?.dips, [{ startFrame: 16, endFrame: 58 }, undefined]);
    assert.deepEqual(trial?.mix.speech, [{ startSec: 16 / 24, endSec: 58 / 24 }, { startSec: 3.5, endSec: 5.5 }]);
    await act(async () => root.render(<ReturnMonitor world={world} review={short} />));
    assert.match(container.textContent!, /background clip is too short/i);
    assert.ok(button("Try return dialogue in mix"));
    assert.ok(!button("First word · frame 16"));
    await act(async () => button("First word · frame 88")!.click());
    expectPictureFrame(container.querySelector("video")!, 88);
    assert.deepEqual(sent, []);
    await act(async () => root.render(<ReturnMonitor world={world} review={reply} />));
    assert.doesNotMatch(container.textContent!, /background clip is too short/i);
    assert.ok(!button("First word · frame 88"));
    late.sceneSpeech = [
      { performanceId: "question", start: 3, end: 16 },
      { performanceId: "read", start: 36, end: 78 },
      { performanceId: "answer", start: 168, end: 195 },
    ];
    const trimmedEarly = structuredClone(late);
    trimmedEarly.dialogue.cues[0]!.master = { firstWordFrame: 40, lastWordEnd: 60 };
    trimmedEarly.sceneSpeech![1] = { performanceId: "read", start: 64, end: 84 };
    await act(async () => root.render(<ReturnMonitor world={world} review={trimmedEarly} />));
    assert.match(container.textContent!, /Before this take · Master pause 48 frames · Return pause 20 frames · 28 frames shorter/);
    assert.match(container.textContent!, /After this take · Master pause 84 frames · Return pause 90 frames · 6 frames longer/);
    const early = { ...trimmedEarly, tailSlip: 0 };
    await act(async () => root.render(<ReturnMonitor world={world} review={early} />));
    assert.match(container.textContent!, /Before this take · Master pause 48 frames · Return pause 24 frames · 24 frames shorter/);
    assert.match(container.textContent!, /After this take · Master pause 84 frames · Return pause 86 frames · 2 frames longer/);
    const closing = structuredClone(early);
    closing.sceneSpeech = early.sceneSpeech!.slice(0, 2).map(line => ({ ...line, sceneFrames: 240 }));
    await act(async () => root.render(<ReturnMonitor world={world} review={closing} />));
    assert.match(container.textContent!, /Before this take · Master pause 48 frames · Return pause 24 frames/);
    assert.match(container.textContent!, /Last word to scene end · Master pause 156 frames · Return pause 158 frames/);
    assert.doesNotMatch(container.textContent!, /After this take|Scene start to first word/);
    const solo = structuredClone(early);
    solo.sceneSpeech = [{ performanceId: "read", start: 64, end: 84, sceneFrames: 240 }];
    await act(async () => root.render(<ReturnMonitor world={world} review={solo} />));
    assert.match(container.textContent!, /Scene start to first word · Master pause 64 frames · Return pause 40 frames · 24 frames shorter/);
    assert.match(container.textContent!, /Last word to scene end · Master pause 156 frames · Return pause 158 frames · 2 frames longer/);
    assert.doesNotMatch(container.textContent!, /surrounding lines/);
    await act(async () => root.render(<ReturnMonitor world={world} review={late} />));
    assert.match(container.textContent!, /Before this take · Master pause 20 frames · Return pause 20 frames · same length/);
    await act(async () => button("Try return dialogue in mix · Start at source frame 4")!.click());
    expectPictureFrame(video, 4);
    assert.equal(video.muted, true);
    assert.match(container.textContent!, /Source frame 4 · Shot 12 · Scene frame 24/);
    assert.match(container.textContent!, /Picture and voice start at source frame 4/);
    assert.match(container.textContent!, /Cut to Shot 13 · 50 → 54 · 4 frames late/);
    assert.match(container.textContent!, /First spoken frame 12 → 16 · 4 frames late · Last spoken frame 53 → 57 · 4 frames late/);
    await act(async () => button("Pause return")!.click());
    assert.match(container.textContent!, /Source frame 4 · Shot 12 · Scene frame 28/);
    assert.deepEqual(sent, []);
    assert.deepEqual(production, before);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("hears a reply one second early on its approved frame without playing the skipped reaction (#3827)", async () => {
  const { world, production, decision, review, first, segment, scan, take } = returnedPass();
  const record = production.animaticApprovals![0]!;
  const { request } = decision;
  first.segment!.outSec = segment.segment!.inSec = scan.cuts[0] = 26 / 24;
  const path = "productions/film/performances/reply/line.wav", room = "artifacts/room.wav";
  const digest = "sha256:" + "1".repeat(64);
  record.media.push({ path, hash: digest, file: "1".repeat(64) + ".wav" },
    { path: room, hash: "sha256:" + "2".repeat(64), file: "2".repeat(64) + ".wav" });
  record.snapshot = JSON.stringify({ cues: { cl_reply: { sourceId: "reply" } },
    sources: [{ kind: "performance", id: "reply", path, hash: digest }], plan: {
    frameRate: 24, totalSec: 9, items: [], overlays: [], speech: [], mix: DEFAULT_MIX, subtitles: null,
    audio: [
      { role: "dialogue", clipId: "cl_reply", path, startSec: 5.5, endSec: 7.5, sourceInSec: 0, gainDb: -3 },
      { role: "ambience", clipId: "cl_room", path: room, startSec: 0, endSec: 9, sourceInSec: 0, gainDb: -6 },
    ],
  } });
  request.inputAudios.push({ name: "Audio1", digest, bindings: [{ role: "guide", subject: "Ade", shotId: "sh_13",
    path: `productions/${record.productionId}/animatics/${"1".repeat(64)}.wav` }] });
  request.dialogueCues = [
    { performanceId: "question", speaker: "Ife", text: "Stay?", startFrame: 0, endFrame: 24, wholeReading: true },
    { performanceId: "reply", speaker: "Ade", text: "Wait here", startFrame: 62, endFrame: 110, wholeReading: true,
      guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 2, startSample: 0, endSample: 96000 } },
  ];
  const current = review();
  current.remake = { record, request };
  current.mapping = returnWindows(current.slots, scan, current.fps, scan.durationSec);
  current.dialogue = compareReturnWords(request.dialogueCues, [
    { text: "Stay", frame: 3, endFrame: 17, probability: .95 },
    { text: "Wait", frame: 44, endFrame: 56, probability: .95 }, { text: "here", frame: 68, endFrame: 81, probability: .95 },
  ]);
  current.dialogue.cues[1]!.master = { firstWordFrame: 68, lastWordEnd: 105 };
  const before = structuredClone(production);
  const preview = { clipId: "two", start: 26 };
  assert.equal(returnDialogueAudition(current), null, "the two shots omit a reaction");
  assert.equal(returnDialogueAudition(current, { ...preview, start: 27 }), null);
  assert.equal(returnDialogueAudition(current, { ...preview, clipId: "missing" }), null);
  const mix = returnDialogueAudition(current, preview);
  assert.ok(mix);
  assert.deepEqual([mix.sourceIn, mix.sourceEnd], [26, 109]);
  assert.deepEqual(mix.mix.audio.map(item => [item.path, item.startSec, Math.round(item.sourceInSec * 48000), item.gainDb]),
    [[current.sourcePath, .5, 76000, -3], [room, 0, 240000, -6]]);
  for (const edit of ["short", "overlap", "uncertain", "crossing", "end", "guide", "unmeasured"]) {
    const copy = structuredClone(current);
    if (edit === "short") copy.mapping!.windows[1]!.sourceIn++;
    if (edit === "overlap") copy.dialogue.cues[0]!.lastWordEnd = 27;
    if (edit === "uncertain") copy.dialogue.heard[1]!.probability = .4;
    if (edit === "crossing") copy.dialogue.cues[1]!.startFrame = 49;
    if (edit === "end") copy.dialogue.cues[1]!.lastWordEnd = 82;
    if (edit === "guide") copy.remake!.request.inputAudios[0]!.digest = "sha256:" + "3".repeat(64);
    if (edit === "unmeasured") delete copy.dialogue.cues[1]!.master;
    assert.equal(returnDialogueAudition(copy, preview), null, edit);
  }
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: string[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) { sent.push(raw); } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
  const click = (label: string) => act(async () => button(label)!.click());
  const listen = "Try slot dialogue in mix · Start at source frame 26";
  try {
    await act(async () => root.render(<ReturnMonitor world={world} review={current} />));
    const video = container.querySelector("video")!;
    let paused = true;
    Object.defineProperties(video, { readyState: { value: 1 }, paused: { get: () => paused } });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    assert.equal(button(listen), undefined);
    await click("Compare first word with master");
    await click("Show last frame");
    await click(listen);
    expectPictureFrame(video, 26);
    assert.equal(video.muted, true);
    assert.match(container.textContent!, /Source frame 26 · Shot 13 · Scene frame 120 · Slot preview/);
    const advance = (frame: number) => act(async () => {
      video.currentTime = frame / 24;
      video.dispatchEvent(new window.Event("timeupdate"));
    });
    await advance(44);
    assert.match(container.textContent!, /Source frame 44 · Shot 13 · Scene frame 138 · Slot preview/);
    await advance(109);
    assert.ok(paused);
    expectPictureFrame(video, 108);
    await click("Use later frame");
    assert.equal(button(listen), undefined);
    await click("Restore plan");
    assert.equal(button(listen), undefined);
    // The same measured reply can be on its original frame. It still
    // needs its own audition when the reaction is outside this pass.
    const exact = structuredClone(current);
    exact.remake!.request.sound = "checked-return-or-master";
    exact.findings = [];
    exact.slots[0]!.filed!.outSec = exact.slots[1]!.filed!.inSec = 50 / 24;
    exact.mapping = returnWindows(exact.slots, { ...scan, cuts: [50 / 24] }, exact.fps, scan.durationSec);
    exact.dialogue = compareReturnWords(request.dialogueCues, [
      { text: "Stay", frame: 3, endFrame: 17, probability: .95 },
      { text: "Wait", frame: 68, endFrame: 80, probability: .95 }, { text: "here", frame: 92, endFrame: 105, probability: .95 },
    ]);
    exact.dialogue.cues[1]!.master = current.dialogue.cues[1]!.master;
    await act(async () => root.render(<ReturnMonitor world={world} review={exact} />));
    await click("Compare first word with master");
    await click("Try slot dialogue in mix · Start at source frame 50");
    expectPictureFrame(video, 50);
    await advance(133);
    assert.ok(paused);
    await click("Restore plan");
    assert.deepEqual(sent, []);
    assert.equal(returnDialogueAudition({ ...exact, findings: current.findings }, { clipId: "two", start: 50 }), null);
    exact.remake!.request.sound = "mute-return-keep-master";
    assert.equal(returnDialogueAudition(exact, { clipId: "two", start: 50 }), null);
    const placed = structuredClone(current);
    placed.retake = { record, sourceId: take.id, resolution: 720 };
    placed.conform = returnSlotConform(current.mapping.windows[1]!, preview.start)!;
    placed.remake!.speech = [{ performanceId: "reply", start: 138, end: 175 }];
    await act(async () => root.render(<ReturnMonitor world={world} review={placed} />));
    assert.match(container.textContent!, /The Cut uses Shot 13 from source frames 26–108/);
    assert.deepEqual(returnSyncIntervals(placed).map(({ interval }) =>
      [interval.takeId, interval.sourceIn, interval.sourceEnd]), [[segment.id, 38, 86]]);
    await click("Go to frame 38");
    assert.match(container.textContent!, /Source frame 38 · Shot 13 · Scene frame 132/);
    for (let i = 0; i < 6; i++) await click("Next frame");
    await click("Mark first");
    assert.match(container.textContent!, /First visible frame 44Master 44 · same frameBefore trim · Master 68 · 24 frames early/);
    assert.match(container.textContent!, /First spoken frame 68 → 44 · 24 frames early/);
    assert.deepEqual(sent, []);
    assert.deepEqual(production, before);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("previews a manual source interval at the approved scene slot and restores the plan without making an edit", async () => {
  const { world, review, production, scan, probe } = returnedPass(false);
  const approval = production.animaticApprovals![0]!;
  const file = "b".repeat(64) + ".wav";
  const path = "artifacts/reading.wav";
  approval.media.push({ file, hash: "sha256:" + "b".repeat(64), path });
  approval.snapshot = JSON.stringify({ plan: { frameRate: 24, totalSec: 10, items: [], overlays: [], subtitles: null, speech: [],
    audio: [{ path, startSec: 0, endSec: 10, sourceInSec: 0, role: "dialogue", gainDb: 0 }] } });
  const before = structuredClone(production);
  const current = review();
  assert.equal(current.mapping, null, "a return without a current scene match offers no mapping");
  current.mapping = returnWindows(current.slots, scan, current.fps, probe.mediaInfo.durationSec);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: string[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) { sent.push(raw); } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).filter(item => item.textContent === label).at(-1);
  const click = (label: string) => act(async () => button(label)!.click());
  try {
    await act(async () => root.render(<ReturnMonitor world={world} review={current} />));
    const video = container.querySelector("video")!;
    let paused = true;
    Object.defineProperties(video, { readyState: { value: 1 }, paused: { get: () => paused } });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    assert.match(container.textContent!, /Shot 13 · scene frames 120–202/);
    await click("Preview slot");
    assert.equal(button("Use earlier frame")!.disabled, true);
    await click("Use later frame");
    assert.match(container.textContent!, /Manual source frames 51–133/);
    assert.match(container.textContent!, /Source frame 51 · Shot 13 · Scene frame 120 · Slot preview/);
    await click("Play with approved sound");
    expectPictureFrame(video, 51);
    assert.equal(video.muted, true);
    assert.match(container.textContent!, /Approved mix · Return muted · Through source frame 133/);
    await click("Pause return");
    assert.ok(paused);
    assert.doesNotMatch(container.textContent!, /Approved mix/);
    await click("Next frame");
    assert.match(container.textContent!, /Scene frame 121 · Slot preview/);
    await click("Show last frame");
    expectPictureFrame(video, 133);
    assert.match(container.textContent!, /Scene frame 202 · Slot preview/);
    await click("Play slot muted");
    expectPictureFrame(video, 51);
    assert.equal(video.muted, true);
    assert.equal(paused, false);
    await act(async () => { video.currentTime = 134 / 24; video.dispatchEvent(new window.Event("timeupdate")); });
    assert.equal(paused, true);
    expectPictureFrame(video, 133);
    await click("Restore plan");
    expectPictureFrame(video, 50);
    assert.equal(button("Use earlier frame"), undefined);
    const dialogue = compareReturnWords([
      { performanceId: "one", speaker: "Ife", text: "Wait.", startFrame: 60, endFrame: 70, wholeReading: true },
      { performanceId: "two", speaker: "Ade", text: "Why?", startFrame: 90, endFrame: 100, wholeReading: true },
    ], [
      { frame: 65, endFrame: 69, text: "Wait", probability: .95 },
      { frame: 95, endFrame: 102, text: "Why", probability: .97 },
    ]);
    const audible = { ...current, dialogue, info: { ...current.info!, hasAudio: true } };
    await act(async () => root.render(<ReturnMonitor world={world} review={audible} />));
    await click("Shot 12 · 0");
    await click("Play with approved sound");
    assert.ok(video.muted);
    assert.match(container.textContent!, /Through source frame 49/);
    await act(async () => { video.currentTime = 50 / 24; video.dispatchEvent(new window.Event("timeupdate")); });
    assert.ok(paused);
    expectPictureFrame(video, 49);
    await click("Listen to return");
    assert.equal(video.muted, false);
    assert.doesNotMatch(container.textContent!, /Approved mix/);
    await click("Pause return");
    assert.equal(video.muted, true);
    await click("Shot 13 · 50");
    assert.match(container.textContent!, /Guide gap 20 frames · Words apart by 26 frames/);
    await click("Compare first word at cue");
    expectPictureFrame(video, 55);
    assert.match(container.textContent!, /First word source frames 55–137/);
    dialogue.cues[0]!.master = { firstWordFrame: 61, lastWordEnd: 65 };
    dialogue.cues[1]!.master = { firstWordFrame: 95, lastWordEnd: 99 };
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...audible }} />));
    assert.match(container.textContent!, /Master pause 30 frames · Return pause 26 frames · 4 frames shorter/);
    assert.match(container.textContent!, /Master starts at 61/);
    assert.match(container.textContent!, /Check pace · 3 frames longer than the master/);
    await click("Last spoken frame · 101");
    expectPictureFrame(video, 101);
    assert.match(container.textContent!, /One slip cannot align them all/);
    assert.doesNotMatch(container.textContent!, /First word source frames/);
    assert.equal(button("Compare first word at cue"), undefined);
    dialogue.cues[1]!.master.firstWordFrame = 91;
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...audible }} />));
    await click("Compare first word with master");
    expectPictureFrame(video, 54);
    assert.match(container.textContent!, /First word source frames 54–136/);
    await click("Next line · 95");
    expectPictureFrame(video, 95);
    const early = talkingPass().review().dialogue;
    early.cues[0]!.master = { firstWordFrame: 45, lastWordEnd: 86, wordStarts: [45, 75, 83] };
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...audible, dialogue: early }} />));
    assert.match(container.textContent!, /“the” · 53 starts 2 frames later when the first words align/);
    await click("“the” · 53");
    expectPictureFrame(video, 53);
    assert.match(container.textContent!, /Heard here · the/);
    assert.equal(button("Last spoken frame · 61"), undefined);
    assert.equal(button("Restore plan"), undefined);
    assert.deepEqual(production, before);
    assert.deepEqual(sent, []);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

for (const cut of [40, 50, 56]) it(cut === 56
  ? "previews the late group from the measured frame and keeps the master on its original cue (#3828)"
  : cut === 50
  ? "plays and places matching shots together, leaving the charge and sound alone (#3827)"
  : "applies only the compared cut, with a single fenced request and no automatic retry", async () => {
  const { world, production, review, first, segment, decision, scan, probe, take, path } = returnedPass(false);
  const state = production.timeline;
  assert.ok(state?.status === "ready");
  state.hash = "sha256:" + "c".repeat(64);
  for (const [index, piece] of decision.request.pieces.entries()) {
    const clipId = "cl_" + (12 + index);
    const clip = state.timeline.tracks[0]!.clips.find(c => c.id === clipId)!;
    Object.assign(piece, { clipId, sceneStart: piece.takeStart, startFrame: 300 + piece.takeStart, endFrame: 300 + piece.takeEnd });
    Object.assign(clip, { startFrame: piece.startFrame, durationFrames: piece.takeEnd - piece.takeStart });
    production.selections[piece.shotId] = { trimInSec: 0, startFrameArtifactId: "ar_" + ulid() };
  }
  first.segment!.outSec = segment.segment!.inSec = cut / 24;
  const skip = Math.max(0, cut - 50);
  segment.segment!.outSec = (133 + skip) / 24;
  scan.cuts = [cut / 24];
  const current = review();
  if (skip) current.dialogue = compareReturnWords([{ performanceId: "reading", speaker: "Ife", text: "Wait",
    startFrame: 60, endFrame: 90, wholeReading: true }], [{ text: "No", frame: 70, endFrame: 74, probability: .9 }]);
  current.retake = { record: production.animaticApprovals![0]!, sourceId: take.id, resolution: 720 };
  current.slots[0]!.picture = path;
  current.picture!.samples.forEach(sample => { sample.excepted = true; });
  current.retake.record.snapshot = JSON.stringify({ plan: { audio: [] } });
  current.mapping = returnWindows(current.slots, scan, current.fps, probe.mediaInfo.durationSec);
  const before = structuredClone(production);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
  const use = () => button(cut >= 50 ? "Use all shots muted" : "Use proposed cuts muted");
  try {
    await act(async () => root.render(<ReturnMonitor world={world} review={current} />));
    const video = container.querySelector("video")!;
    Object.defineProperties(video, { readyState: { value: 1 }, paused: { value: true } });
    video.pause = () => {};
    assert.equal(use(), undefined);
    if (cut >= 50) {
      assert.match(container.textContent!, skip ? /Start at source frame 6/ : /Picture cuts match the plan/);
      assert.equal(button("Play proposed cuts"), undefined);
      video.play = async () => { video.dispatchEvent(new window.Event("play")); };
      await act(async () => button("Play shots together")!.click());
      expectPictureFrame(video, skip);
      assert.ok(video.muted);
      assert.equal(use()!.disabled, true);
      await act(async () => { video.currentTime = (133 + skip) / 24; video.dispatchEvent(new window.Event("timeupdate")); });
      expectPictureFrame(video, 132 + skip);
    } else {
      await act(async () => button("Proposed cut · 40")!.click());
      expectPictureFrame(video, 40);
      await act(async () => { video.dispatchEvent(new window.Event("play")); });
    }
    assert.match(container.textContent!, /scene frames 0–132/);
    assert.equal(use()!.disabled, true);
    await act(async () => { video.dispatchEvent(new window.Event("pause")); });
    assert.equal(sent.length, 0);
    if (skip) {
      assert.match(container.textContent!, /Use source frames 6–138 for scene frames 0–132/);
      assert.match(container.textContent!, /Cut to Shot 13 · 50 → 56 · 6 frames late/);
      assert.match(container.textContent!, /Ife · Word comparison unavailable/);
      await act(async () => button("Shot 13 · 56")!.click());
      expectPictureFrame(video, 56);
      assert.match(container.textContent!, /Source frame 56 · Shot 13 · Scene frame 50/);
      await act(async () => button("Cue · 66")!.click());
      expectPictureFrame(video, 66);
      assert.match(container.textContent!, /Scene frame 60/);
      assert.match(container.textContent!, /In cue/);
      await act(async () => button("Extra word · 70")!.click());
      expectPictureFrame(video, 70);
      assert.match(container.textContent!, /Scene frame 64/);
      assert.ok(button("Missing from cue · 66"));
    }
    await act(async () => { use()!.click(); use()!.click(); });
    assert.equal(sent.length, 1);
    const msg = sent[0]!;
    assert.ok(msg.kind === "apply-return-conform");
    assert.deepEqual(msg, { kind: "apply-return-conform", requestId: msg.requestId, worldId: world.meta.worldId,
      productionId: production.meta.id, expectedDigest: msg.expectedDigest, sourceId: take.id, groupId: "cl_12" });
    await act(async () => emitEvent({ type: "return-conform.result", at: new Date().toISOString(),
      worldId: msg.worldId, requestId: msg.requestId, productionId: msg.productionId,
      status: "refused", reason: "Compare the changed Cut again." }));
    assert.match(container.textContent!, /Compare the changed Cut again/);
    assert.deepEqual(production, before);
    assert.equal(sent.length, 1);
    assert.equal(button("Use slot muted"), undefined);
    if (cut >= 50) {
      await act(async () => button("Return to approved plan")!.click());
      assert.equal(use(), undefined);
      await act(async () => button("Play shots together")!.click());
      await act(async () => { video.dispatchEvent(new window.Event("pause")); });
      const held = structuredClone(current);
      held.picture!.samples.forEach(sample => { sample.excepted = false; });
      await act(async () => root.render(<ReturnMonitor world={world} review={held} />));
      assert.equal(use(), undefined, "an open picture finding holds the group");
      assert.equal(sent.length, 1);
      if (skip) {
        const proposal = returnPictureChange(production, current, msg.groupId)!.proposal;
        await act(async () => root.render(<ReturnMonitor world={world} review={{ ...current, conform: proposal }} />));
        assert.match(container.textContent!, /The Cut uses source frames 6–138/);
        await act(async () => button("Detected · 56")!.click());
        expectPictureFrame(video, 56);
        assert.match(container.textContent!, /Source frame 56 · Shot 13 · Scene frame 50/);
        assert.equal(use(), undefined);
      }
      return;
    }
    await act(async () => button("Preview slot")!.click());
    await act(async () => button("Use earlier frame")!.click());
    expectPictureFrame(video, 49);
    assert.match(container.textContent!, /Use source frames 49–131 for scene frames 50–132/);
    assert.equal(sent.length, 1);
    await act(async () => { button("Use slot muted")!.click(); button("Use slot muted")!.click(); });
    assert.equal(sent.length, 2);
    const one = sent[1]!;
    assert.ok(one.kind === "apply-return-conform");
    assert.deepEqual(one, { ...msg, requestId: one.requestId, groupId: "cl_13", sourceInFrame: 49, expectedDigest: one.expectedDigest });
    assert.notEqual(one.expectedDigest, msg.expectedDigest);
    assert.deepEqual(production, before);
    await act(async () => emitEvent({ type: "return-conform.result", at: new Date().toISOString(),
      worldId: one.worldId, requestId: one.requestId, productionId: one.productionId, status: "refused", reason: "Changed." }));
    const record = { ...current.retake.record, snapshot: JSON.stringify({
      plan: { audio: [{ role: "dialogue", startSec: 49 / 24, endSec: 51 / 24 }] },
    }) };
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...current, retake: { ...current.retake!, record } }} />));
    assert.match(container.textContent!, /Moving picture under dialogue needs a new sync review/);
    assert.equal(button("Use slot muted"), undefined);
    await act(async () => button("Use later frame")!.click());
    assert.ok(button("Use slot muted"));
    assert.equal(sent.length, 2);
    const [conform] = returnConforms(current.mapping.windows);
    assert.ok(conform);
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...current, conform }} />));
    assert.match(container.textContent!, /measured transition at scene frame 40.*approved Take Score keeps frame 50/);
    assert.equal(button("Use slot muted"), undefined);
    assert.equal(sent.length, 2);
    const dialogue = compareReturnWords([
      { performanceId: "one", speaker: "Ife", text: "Wait.", startFrame: 60, endFrame: 100, wholeReading: true },
    ], [{ frame: 56, endFrame: 65, text: "Wait", probability: .95 }]);
    dialogue.cues[0]!.master = { firstWordFrame: 66, lastWordEnd: 77 };
    const approved = { ...record, snapshot: JSON.stringify({
      plan: { audio: [{ role: "dialogue", startSec: 60 / 24, endSec: 100 / 24 }] },
    }) };
    const signed = structuredClone(current.decision);
    signed.quote.digest = signed.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(signed.request));
    const reply = { ...current, dialogue, decision: signed, info: { ...current.info!, hasAudio: true },
      retake: { ...current.retake!, record: approved } };
    await act(async () => root.render(<ReturnMonitor world={world} review={reply} />));
    const master = () => button("Use this shot with master dialogue");
    assert.equal(master(), undefined);
    await act(async () => button("Compare first word with master")!.click());
    expectPictureFrame(video, 40);
    assert.equal(button("Use this shot and checked dialogue"), undefined);
    await act(async () => { video.dispatchEvent(new window.Event("play")); });
    assert.ok(master()!.disabled);
    await act(async () => { video.dispatchEvent(new window.Event("pause")); });
    await act(async () => { master()!.click(); master()!.click(); });
    assert.equal(sent.length, 3);
    const keep = sent[2]!;
    assert.ok(keep.kind === "apply-return-conform");
    assert.deepEqual(keep, { ...one, requestId: keep.requestId, sourceInFrame: 40, expectedDigest: keep.expectedDigest });
    assert.deepEqual(production, before);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("compares neighbouring cuts at the same approved scene frame, plays muted and cancels without edits", async () => {
  const { world, production, review, first, segment, decision, scan, probe } = returnedPass();
  const second = decision.request.pieces[1]!;
  second.sceneStart = 50;
  second.startFrame = 350;
  second.endFrame = 433;
  first.segment!.outSec = segment.segment!.inSec = 40 / 24;
  scan.cuts = [40 / 24];
  const before = structuredClone(production);
  const current = review();
  current.mapping = returnWindows(current.slots, scan, current.fps, probe.mediaInfo.durationSec);
  current.dialogue = compareReturnWords([
    { performanceId: "one", speaker: "Ife", text: "Wait.", startFrame: 12, endFrame: 22, wholeReading: true },
    { performanceId: "two", speaker: "Ade", text: "Why?", startFrame: 90, endFrame: 100, wholeReading: true },
  ], [
    { frame: 17, endFrame: 21, text: "Wait", probability: .95 },
    { frame: 95, endFrame: 102, text: "Why", probability: .97 },
  ]);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: string[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) { sent.push(raw); } });
  const click = (label: string) => act(async () => {
    Array.from(container.querySelectorAll("button")).find(button => button.textContent === label)!.click();
  });
  try {
    await act(async () => root.render(<ReturnMonitor world={world} review={current} />));
    const video = container.querySelector("video")!;
    let paused = true;
    Object.defineProperties(video, { readyState: { value: 1 }, paused: { get: () => paused } });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    assert.match(container.textContent!, /Shot 13 would start 15 frames earlier/);
    assert.match(container.textContent!, /Guide gap 68 frames · Word gap 74 frames · 6 frames longer/);
    await click("Proposed cut · 35");
    expectPictureFrame(video, 40);
    assert.match(container.textContent!, /Source frame 40 · Approved Shot 12 · Scene frame 35 · Proposed Shot 13/);
    await click("Previous frame");
    assert.match(container.textContent!, /Scene frame 34 · Proposed Shot 12/);
    await click("Approved cut · 50");
    expectPictureFrame(video, 55);
    assert.match(container.textContent!, /Approved Shot 13 · Scene frame 50 · Proposed Shot 13/);
    await click("Ade · first word 90");
    expectPictureFrame(video, 95);
    assert.match(container.textContent!, /In cue/);
    await click("Previous frame");
    expectPictureFrame(video, 94);
    assert.doesNotMatch(container.textContent!, /In cue/, "scene frame 89 is before the approved cue despite source time 94");
    await click("Play proposed cuts");
    expectPictureFrame(video, 5);
    assert.equal(video.muted, true);
    assert.equal(paused, false);
    await act(async () => { video.currentTime = 138 / 24; video.dispatchEvent(new window.Event("timeupdate")); });
    assert.equal(paused, true);
    expectPictureFrame(video, 137);
    assert.match(container.textContent!, /Scene frame 132 · Proposed Shot 13/);
    await click("Return to approved plan");
    expectPictureFrame(video, 0);
    assert.doesNotMatch(container.textContent!, /Return to approved plan/);
    const measured = structuredClone(current.dialogue);
    measured.cues[0]!.master = { firstWordFrame: 14, lastWordEnd: 20 };
    measured.cues[1]!.master = { firstWordFrame: 92, lastWordEnd: 99 };
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...current, dialogue: measured }} />));
    assert.match(container.textContent!, /Shot 13 would start 13 frames earlier/);
    assert.match(container.textContent!, /Master 92 · on cue/);
    assert.match(container.textContent!, /Master pause 72 frames · Return pause 74 frames · 2 frames longer/);
    await click("Proposed cut · 37");
    expectPictureFrame(video, 40);
    await click("Return to approved plan");

    // The guide follows the last cut's six-frame trim. The transcript
    // stays put even if the first cut arrived early.
    const late = structuredClone(current);
    const [a, b] = late.slots;
    assert.ok(a?.filed?.cut && b?.filed?.cut);
    b.takeEnd = 100;
    b.endFrame = 400;
    b.filed.outSec = 106 / 24;
    b.filed.cut.out = "cut";
    b.filed.cut.planned.outSec = 100 / 24;
    late.slots.push({ ...b, shotId: "sh_14", clipId: "three", segmentId: "tk_three",
      sceneStart: 100, startFrame: 400, endFrame: 433, takeStart: 100, takeEnd: 133,
      filed: { inSec: 106 / 24, outSec: 139 / 24, cut: { planned: { inSec: 100 / 24, outSec: 133 / 24 }, in: "cut" } } });
    late.tailSlip = 6;
    for (const [source, scene] of [[53, 47], [50, 44], [47, 41]] as const) {
      a.filed.outSec = b.filed.inSec = source / 24;
      late.cuts = [source, 106];
      late.mapping = returnWindows(late.slots, { ...scan, cuts: late.cuts.map(at => at / 24) }, late.fps, scan.durationSec);
      const preview = structuredClone(late);
      await act(async () => root.render(<ReturnMonitor world={world} review={preview} />));
      await click("Proposed cut · " + scene);
      expectPictureFrame(video, source);
      assert.ok(container.textContent!.includes(`Approved Shot 12 · Scene frame ${scene} · Proposed Shot 13`));
      await click("Cue · 18");
      expectPictureFrame(video, 18);
      await click("First word · 17");
      expectPictureFrame(video, 17);
      await click("Return to approved plan");
      const [conform] = returnPictureProposals(preview);
      assert.ok(conform);
      await act(async () => root.render(<ReturnMonitor world={world} review={{ ...preview, conform }} />));
      await click("Detected · " + source);
      assert.ok(container.textContent!.includes(`Approved Shot 12 · Scene frame ${scene} · On Cut Shot 13`));
      assert.doesNotMatch(container.textContent!, /The approved cuts stay in place/);
    }
    // The two readings can agree with each other and disagree with the last cut.
    late.dialogue = measured;
    assert.equal(returnPictureProposals(late)[0]?.sourceIn, 6, "a muted order keeps its camera trim");
    late.decision.request.sound = "checked-return-or-master";
    for (const [firstCut, lastCut, delay] of [[47, 106, 3], [47, 106, 0], [50, 100, 3], [47, 100, 3], [50, 97, 3]] as const) {
      const preview = structuredClone(late);
      if (lastCut <= 100) {
        // Only the spoken words need the reserved frames, even if a cut came early.
        preview.cuts = [firstCut, lastCut];
        preview.findings = preview.cuts.flatMap((frame, i) => frame === preview.slots[i + 1]!.takeStart
          ? [] : [{ frame, message: "Moved cut" }]);
        preview.tailSlip = 0;
        preview.filedTail = 6;
        preview.slots[0]!.filed!.outSec = preview.slots[1]!.filed!.inSec = firstCut / 24;
        preview.slots[1]!.filed!.outSec = preview.slots[2]!.filed!.inSec = lastCut / 24;
        preview.mapping = returnWindows(preview.slots, { ...scan, cuts: preview.cuts.map(at => at / 24) }, preview.fps, scan.durationSec);
      }
      for (const cue of preview.dialogue.cues) {
        cue.firstWordFrame = cue.master!.firstWordFrame + delay;
        cue.lastWordEnd = cue.master!.lastWordEnd + delay;
      }
      const [conform] = returnPictureProposals(preview);
      assert.equal(conform?.sourceIn, delay);
      await act(async () => root.render(<ReturnMonitor world={world} review={preview} />));
      await click("Proposed cut · " + (lastCut - delay));
      expectPictureFrame(video, lastCut);
      await click("Ife · first word 14");
      expectPictureFrame(video, 14 + delay);
      await click("Return to approved plan");
      await act(async () => root.render(<ReturnMonitor world={world} review={{ ...preview, conform }} />));
      await click("Detected · " + firstCut);
      assert.ok(container.textContent!.includes(`Approved Shot 12 · Scene frame ${firstCut - delay} · On Cut Shot 13`));
    }
    await act(async () => root.render(<ReturnMonitor world={world} review={{ ...current, mapping: null }} />));
    assert.doesNotMatch(container.textContent!, /Compare neighbouring cuts/);
    assert.deepEqual(production, before);
    assert.deepEqual(sent, []);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("saves only the reviewed voice and frames and requires another watch after reopening (#3828)", async () => {
  const { world, production, review, take, decision, scan } = returnedPass(false);
  const record = production.animaticApprovals![0]!;
  const path = "line.wav", hash = "sha256:" + "b".repeat(64);
  record.media.push({ path, hash, file: hash.slice(7) + ".wav" });
  record.snapshot = JSON.stringify({ plan: { frameRate: 24,
    audio: [{ path, role: "dialogue", clipId: "cl_voice", startSec: 5, endSec: 6 }] },
    cues: { cl_voice: { sourceId: "voice", label: "Answer" } }, sources: [{ kind: "performance", id: "voice", path, hash }] });
  const current = review();
  current.retake = { record, sourceId: take.id, resolution: 720 };
  current.remake = { record, request: decision.request, speech: [
    { performanceId: "voice", start: 125, end: 141, sceneFrames: 203 },
  ] };
  current.mapping = returnWindows(current.slots, scan, 24, scan.durationSec);
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
  const click = (label: string) => act(async () => button(label)!.click());
  let frame = -1, watched: string | null = null;
  const render = (voiceIds?: ReadonlySet<string>) => act(async () => root.render(<ReturnSyncReviewPanel shotName={shotId => shotLabel(production, shotId, "Shot")} worldId={world.meta.worldId}
    voiceIds={voiceIds ?? null}
    productionId={production.meta.id} playing={false} passages={returnSyncIntervals(current, production.returnSyncReviews)}
    frame={frame} watched={watched} seek={at => { frame = at; }} watch={item => { watched = canonicalJson([item.interval, null]); }} />));
  try {
    await render(new Set(["voice"]));
    assert.match(container.textContent!, /Take dialogue on Cut · Master comparison optional/);
    assert.ok(button("Watch with master"));
    await render();
    assert.match(container.textContent!, /Needs review/);
    assert.doesNotMatch(container.textContent!, /Master comparison optional/);
    await click("Go to frame 50");
    assert.equal(frame, 50);
    assert.ok(button("Mark first")!.disabled, "another shot");
    frame = 53;
    await render();
    await click("Mark first");
    assert.match(container.textContent!, /Master 55 · 2 frames early/);
    frame = 52;
    await render();
    assert.ok(button("Mark last")!.disabled);
    frame = 75;
    await render();
    await click("Mark last");
    assert.match(container.textContent!, /Master 70 · 5 frames late/);
    assert.equal(button("Matched"), undefined);
    await click("Watch with master");
    await render();
    assert.ok(button("Matched") && button("Needs repair") && button("Deliberately off-screen"));
    assert.ok(button("Deliberately off-screen")!.disabled);
    assert.ok(button("Allow sync exception")!.disabled);
    const reason = container.querySelector("textarea")!;
    await act(async () => { reason.value = "  Cut to hands  "; reason.dispatchEvent(new window.Event("input", { bubbles: true })); });
    await click("Allow sync exception");
    const command = sent[0]!;
    assert.ok(command.kind === "review-return-sync");
    assert.deepEqual(command.decision, { kind: "exception", reason: "Cut to hands",
      mouth: { first: { source: 53, master: 55 }, last: { source: 75, master: 70 } } });
    assert.equal(command.interval.sceneStart, 120);
    assert.equal(command.interval.sourceEnd, 74);
    const { kind: _kind, worldId, ...row } = command;
    const at = new Date().toISOString();
    production.returnSyncReviews = [{ ...row, format: 1, ts: at, by: "user" }];
    await act(async () => emitEvent({ type: "return-sync.result", at, worldId, requestId: command.requestId,
      productionId: command.productionId, status: "saved", reason: "Saved." }));
    await render();
    assert.match(container.textContent!, /Reviewed exception.*Cut to hands/);
    await click("Last visible frame 75");
    assert.equal(frame, 75);
    assert.equal(button("Mark first"), undefined);
    await click("Reopen sync review");
    const reopen = sent[1]!;
    assert.ok(reopen.kind === "review-return-sync");
    assert.equal(reopen.previousId, command.requestId);
    assert.equal(reopen.decision.kind, "reopen");
    assert.ok(!("mouth" in reopen.decision));
    production.returnSyncReviews.push({ ...row, format: 1, ts: at, by: "user", requestId: reopen.requestId,
      decision: reopen.decision, previousId: reopen.previousId });
    await render();
    assert.equal(button("Matched"), undefined);
    assert.equal(button("Last visible frame 75"), undefined);
    const repairId = ulid();
    production.returnSyncReviews.push({ ...row, format: 1, ts: at, by: "user", requestId: repairId,
      decision: { kind: "repair" }, previousId: reopen.requestId });
    const clip = { id: "two", startFrame: 427, durationFrames: 83 };
    assert.equal(syncRepairFrame(current, production.returnSyncReviews, repairId, clip), 427, "earlier scene grew by seven frames");
    assert.equal(syncRepairFrame(current, production.returnSyncReviews, repairId, { ...clip, durationFrames: 82 }), null);
    // The approved reading belongs to the preceding shot, not the reaction on screen.
    assert.ok(production.timeline?.status === "ready");
    const target = { productionId: production.meta.id, sceneId: "sc_04", shotId: "sh_12" };
    production.performances = [{ id: "voice", target, provenance: { outputHash: hash } }] as never;
    production.performanceReview.selections["sc_04/sh_12/legacy"] = { performanceId: "voice", target } as never;
    const voice = { kind: "performance" as const, performanceId: "voice", shotId: "sh_12", sourceHash: hash,
      leadInSec: 0, label: "Performance voice", timing: DialogueTimingIntentSchema.parse({}) };
    const dialogue = production.timeline.timeline.tracks.find(track => track.kind === "dialogue")!;
    dialogue.clips = [{ id: "cl_voice", source: voice, startFrame: 410, durationFrames: 41, sourceInFrames: 0 }];
    await act(async () => root.render(<MemoryRouter><ReturnMonitor review={current} world={world} /></MemoryRouter>));
    container.querySelector("video")!.pause = () => {};
    const link = container.querySelector('[aria-label="Review sync with the master"] a')!;
    assert.equal(link.getAttribute("href"), `/w/${worldId}/p/${production.meta.id}/cut?scene=sc_04&syncReview=${repairId}`);
    const timingLink = () => container.querySelector('a[href*="repair=reading"]');
    assert.equal(timingLink()?.getAttribute("href"), link.getAttribute("href") + "&repair=reading");
    const previews = [...container.querySelectorAll("button")].filter(item => item.textContent === "Preview slot");
    assert.equal(previews.length, 2);
    let focused = "";
    previews[1]!.focus = () => { focused = "second slot"; };
    button("Prepare retake")!.focus = () => { focused = "retake"; };
    await click("Go to slot preview");
    assert.equal(focused, "second slot");
    assert.equal(previews[1]!.textContent, "Show first frame");
    await click("Go to retake");
    assert.equal(focused, "retake");
    assert.ok(button("Prepare retake"), "the jump leaves the retake closed");
    voice.sourceHash = "sha256:" + "e".repeat(64);
    await act(async () => root.render(<MemoryRouter><ReturnMonitor review={current} world={world} /></MemoryRouter>));
    assert.equal(timingLink(), null, "a replacement file cannot take over the repair");
    voice.sourceHash = hash;
    dialogue.clips.push({ ...dialogue.clips[0]!, id: "cl_repeat", startFrame: 500 });
    await act(async () => root.render(<MemoryRouter><ReturnMonitor review={current} world={world} /></MemoryRouter>));
    assert.equal(timingLink(), null, "do not choose between two uses");
    production.returnSyncReviews.push({ ...row, format: 1, ts: at, by: "user", requestId: ulid(),
      decision: { kind: "reopen" }, previousId: repairId });
    assert.equal(syncRepairFrame(current, production.returnSyncReviews, repairId, clip), null);
    // The newly approved movie starts six frames into the source. Only
    // the current master can be reviewed here, never a new paid order.
    const revised = { ...current, mapping: null, remake: null, retake: null, revisedSync: {
      record: { ...record, requestId: ulid() }, sourceId: take.id, speech: current.remake.speech ?? null,
      windows: [{ clipId: clip.id, shotId: "sh_13", takeId: current.slots[1]!.segmentId,
        plannedIn: 56, suggestedIn: 56, sceneStart: 120, takeStart: 56, takeEnd: 139, duration: 83 }],
    } };
    await act(async () => root.render(<MemoryRouter><ReturnMonitor review={revised} world={world} /></MemoryRouter>));
    assert.match(container.textContent!, /source frames 56–79 · Needs review/);
    assert.ok(button("Watch with master"));
    assert.equal(button("Go to retake"), undefined);
    assert.equal(button("Preview slot"), undefined);
    await click("Go to frame 56");
    assert.match(container.textContent!, /Revised scene frame 120/);
    assert.equal(syncRepairFrame(revised, production.returnSyncReviews, repairId, clip), null);
    assert.equal(sent.length, 2);
  } finally { await act(async () => root.unmount()); }
});

for (const [measured, wrongSpeaker, name] of [
  [false, false, "requires continuous playback and a reason, including for silent footage, and can reopen a finding"],
  [true, false, "reports an impossible exit on a measured change without clearing the hold (#3827)"],
  [false, true, "holds a listener mouthing an off-screen line and prepares a targeted retake (#3827)"],
] as const) it(name, async () => {
  const { world, production, review, take, first, segment, decision } = returnedPass(false);
  if (wrongSpeaker) decision.request.dialogueCues = [{ performanceId: "read", speaker: "Niko", text: "Wait here.",
    startFrame: 45, endFrame: 70, wholeReading: true }];
  if (measured) {
    const strip = take.params.topviewPicture as { samples: { at: number; finding?: string }[] };
    strip.samples.find(item => item.at === 2.25)!.finding = "change";
  }
  const image = decision.request.inputImages[0]!;
  image.bindings.push(
    { role: "face", subject: "Ade", path: image.bindings[0]!.path, shotId: "sh_12" },
    { role: "body", subject: "Ife", path: image.bindings[0]!.path, shotId: "sh_13" },
    { role: "wardrobe", subject: "Ife", path: image.bindings[0]!.path, shotId: "sh_13" },
  );
  decision.request.inputAudios.push({ name: "Audio1", digest: image.digest, durationSec: 1, bindings: [
    { role: "guide", subject: "Niko", shotId: "sh_12", playsIn: ["sh_13"], path: "voice.wav" },
  ] });
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const record = production.animaticApprovals![0]!;
  const render = () => act(async () => root.render(<ReturnMonitor world={world}
    review={{ ...review(), retake: { record, sourceId: take.id, resolution: 720 } }} />));
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label);
  const click = (label: string) => act(async () => button(label)!.click());
  try {
    await render();
    const video = container.querySelector("video")!;
    let paused = true, start = .5;
    let present: VideoFrameRequestCallback;
    video.requestVideoFrameCallback = callback => { present = callback; return 1; };
    video.cancelVideoFrameCallback = () => {};
    Object.defineProperties(video, {
      readyState: { value: 1 }, paused: { get: () => paused },
      played: { get: () => ({ length: 1, start: () => start, end: () => video.currentTime }) },
    });
    video.play = async () => { paused = false; video.dispatchEvent(new window.Event("play")); };
    video.pause = () => { paused = true; video.dispatchEvent(new window.Event("pause")); };
    const end = () => act(async () => { video.currentTime = 1.25; video.dispatchEvent(new window.Event("timeupdate")); });
    assert.equal(button("Listen to return"), undefined);
    const strip = container.querySelector('[aria-label="Picture continuity"]')!;
    assert.match(strip.textContent!, /First · 0.*Planned scene frame 0 · Cast references · Ade/);
    assert.match(strip.textContent!, /Last · 144.*Outside the planned shots/);
    await click(measured ? "Abrupt picture change · frame 54" : "Frame · 54");
    assert.equal(button("Flag impossible entrance"), undefined);
    assert.equal(button("Flag wrong speaker"), undefined);
    assert.equal(video.currentTime, 2.25);
    assert.match(strip.textContent!, /Planned scene frame 124 · Cast references · Ife/);
    assert.doesNotMatch(strip.textContent!, /Cast references · (?:Ife, )?Niko|Ife, Ife/);
    if (wrongSpeaker) assert.match(strip.textContent!, /Expected speaker · Niko · Wait here. · Planned timing/);
    else assert.doesNotMatch(strip.textContent!, /Niko/);
    if (measured) {
      const group = strip.querySelector('[aria-label="Abrupt picture change at frame 54"]')!;
      await act(async () => [...group.querySelectorAll("button")].find(item => item.textContent === "Watch change")!.click());
    } else await click("Watch around frame 54");
    assert.equal(video.currentTime, 1.25);
    assert.equal(video.muted, true);
    const frame = (mediaTime: number) => act(async () => {
      video.currentTime = mediaTime;
      present(0, { mediaTime } as VideoFrameCallbackMetadata);
    });
    await frame(3.2);
    assert.equal(paused, false);
    await frame(3.25);
    assert.equal(paused, true, "stop on the last frame without waiting for a coarser timeupdate");
    if (!measured) assert.equal(button("Allow exception"), undefined, "watching a different sample cannot clear a finding");
    assert.equal(sent.length, 0);
    assert.ok(button("Flag impossible entrance"));
    assert.equal(!!button("Flag wrong speaker"), wrongSpeaker);
    await click(wrongSpeaker ? "Flag wrong speaker" : "Flag impossible exit");
    const flag = sent.pop()!;
    assert.ok(flag.kind === "review-return-finding" && flag.finding === "change");
    assert.equal(flag.at, 2.25);
    assert.deepEqual(flag.decision, { kind: "flag", issue: wrongSpeaker ? "wrong-speaker" : "exit", startSec: 1.25, endSec: 3.25 });
    const { kind: _flag, worldId: flaggedWorld, ...report } = flag;
    const reportedAt = new Date().toISOString();
    await act(async () => emitEvent({ type: "return-finding.result", at: reportedAt, worldId: flaggedWorld,
      requestId: flag.requestId, productionId: record.productionId, status: "saved", reason: "Picture held for review." }));
    production.findingReviews = [{ ...report, format: 1, by: "user", ts: reportedAt }];
    await render();
    assert.ok(button(wrongSpeaker ? "Reported wrong speaker · frame 54" : "Reported impossible exit · frame 54"));
    assert.ok(!button("Flag impossible exit"));
    assert.match(returnPictureHold(production, segment) ?? "", /picture at frame 54/);
    await click("Prepare retake");
    assert.match(container.textContent!, wrongSpeaker ? /Only the assigned speaker/ : /without a possible exit/);
    await click("Close retake");
    if (measured || wrongSpeaker) return;
    production.findingReviews = [];
    await render();
    await click("Possible flash · frame 3");
    assert.equal(button("Allow exception"), undefined);
    await click("Watch change");
    assert.equal(video.currentTime, 0);
    assert.equal(video.muted, true);
    await end();
    assert.equal(paused, true);
    assert.equal(button("Allow exception"), undefined, "gap in the played interval");
    start = 0;
    await click("Watch change");
    await click("Pause return");
    await end();
    assert.equal(button("Allow exception"), undefined);
    await click("Watch change");
    await end();
    assert.equal(button("Allow exception")!.disabled, true);
    assert.equal(button("Flag impossible exit"), undefined, "a flash keeps its own finding");
    const reason = container.querySelector("textarea")!;
    await act(async () => { reason.value = "  Planned lightning.  "; reason.dispatchEvent(new window.Event("input", { bubbles: true })); });
    await click("Allow exception");
    const command = sent[0]!;
    assert.ok(command.kind === "review-return-finding");
    assert.equal(command.sourceId, take.id);
    assert.equal(command.at, .125);
    assert.deepEqual(command.decision, { kind: "allow", reason: "Planned lightning.", startSec: 0, endSec: 1.125 });
    const { kind: _kind, worldId, ...row } = command;
    const at = new Date().toISOString();
    await act(async () => emitEvent({ type: "return-finding.result", at, worldId, requestId: command.requestId,
      productionId: record.productionId, status: "saved", reason: "Exception recorded." }));
    production.findingReviews = [{ ...row, format: 1, by: "user", ts: at }];
    await render();
    assert.equal(returnPictureHold(production, first), null);
    assert.match(container.textContent!, /Exception allowed · Planned lightning/);
    assert.equal(button("Prepare retake"), undefined);
    await act(async () => root.render(<ReturnMonitor world={world} review={review()} />));
    assert.equal(review().retake, null);
    await click("Reopen finding");
    assert.deepEqual(sent[1], { ...command, requestId: (sent[1] as typeof command).requestId,
      previousId: command.requestId, decision: { kind: "reopen" } });
    assert.equal(sent.length, 2);
    production.findingReviews[0]!.sourceId = "tk_" + ulid();
    await render();
    assert.match(returnPictureHold(production, first)!, /frame 3/);
    assert.ok(button("Prepare retake"), "another return of the same bytes does not inherit a decision");
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("compares ordered bytes, bindings, voice guides and quote expiry without changing saved decisions (#3826)", () => {
  const { request, quote } = returnedPass().decision;
  const image = request.inputImages[0]!;
  const other = "sha256:" + "b".repeat(64);
  request.inputImages.push({ ...image, name: "Image2", digest: other });
  request.inputAudios.push({ name: "Audio1", digest: other, durationSec: 3,
    bindings: [{ role: "guide", shotId: "sh_13", path: "guide.wav", subject: "Mira" }] });
  const original = structuredClone(request);
  const next = structuredClone(request);
  assert.deepEqual(takeRequestChanges(request, next), []);
  next.approvalId = ulid();
  next.approvalDigest = other;
  assert.deepEqual(takeRequestChanges(request, next), ["Scene approved again. Take inputs unchanged."]);
  // A field without its own display message must still count, even at the same total.
  const estimate = { ...next.estimate, hundredthsPerSecond: next.estimate.hundredthsPerSecond + 1 };
  assert.deepEqual(takeRequestChanges(request, { ...next, estimate }), ["Approved edit or settings changed"]);
  next.inputImages[0]!.digest = other;
  next.inputImages[1]!.digest = image.digest;
  next.inputAudios[0]!.digest = image.digest;
  assert.deepEqual(takeRequestChanges(request, next), [
    "Image1 now uses the media from Image2", "Image2 now uses the media from Image1", "Audio1 media changed",
  ]);
  next.inputImages = [structuredClone(image)];
  next.inputImages[0]!.bindings[0]!.role = "prop";
  assert.deepEqual(takeRequestChanges(request, next), [
    "Image1 reference details changed", "Image2 removed", "Audio1 media changed",
  ]);
  assert.deepEqual(request, original);
  const renewed = { ...quote, id: ulid(), expiresAt: new Date(Date.parse(quote.expiresAt) + 60000).toISOString() };
  assert.deepEqual(topviewQuoteChanges(quote, renewed, Date.parse(quote.expiresAt)), ["Previous quote expired"]);
  assert.deepEqual(topviewQuoteChanges(quote, renewed, Date.parse(quote.expiresAt) - 1), []);
});

it("requires one chosen playable Stage camera input and carries the same shot through pricing (#3824, #3826)", async t => {
  const { world, production, decision } = returnedPass();
  const record = production.animaticApprovals![0]!;
  const { request } = decision;
  const first = { clipId: "one", number: 12, still: false, path: "artifacts/move.mp4" };
  record.snapshot = JSON.stringify({ slots: [first, { ...first, clipId: "two", number: 13 }] });
  request.inputImages[0]!.digest = "sha256:" + sha256Hex("picture");
  request.inputVideos = [{ name: "Video1", digest: "sha256:" + sha256Hex("move"), durationSec: 50 / 24,
    bindings: [{ role: "camera", subject: "shot 12", shotId: "sh_12", path: "artifacts/move.mp4" }] }];
  Object.assign(request, happyWanEstimate(133, 24, 720, true));
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(url.endsWith(".mp4") ? "move" : "picture"));
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  const state = cutLayoutFixture();
  const route = (maxVideo: 0 | 1) => {
    state.app.manifest!.takeRoutes = [{ id: "topview-happywan", provider: "topview", model: "HappyWan",
      qualification: "preview", pricing: "live-credits", exactVoicePlayback: false, durationSeconds: [2, 45],
      resolutions: [480, 720, 1080], maxImages: 50, maxAudio: 10, maxAudioSeconds: 45, maxVideo }];
    __setStateForTest({ ...state, world }, { connection: "open" });
  };
  route(0);
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent === label)!;
  const toggle = (checked: boolean) => act(() => {
    const input = container.querySelector<HTMLInputElement>('[name="cameraReference"]')!;
    const key = Object.keys(input).find(name => name.startsWith("__reactProps"))!;
    (input as unknown as Record<string, { onChange(event: unknown): void }>)[key]!.onChange({ target: { checked } });
  });
  const props = { record, worldId: world.meta.worldId, urlFor: (path: string) => "/media/" + path };
  const panel = () => <TakeRequestPanel {...props} clipIds={["one", "two"]} disabled={false} />;
  try {
    await act(() => root.render(panel()));
    assert.match(container.textContent!, /cannot use a Stage movie/);
    assert.ok(button("Build Take Score").disabled);
    await act(() => route(1));
    assert.match(container.textContent!, /Split this take/);
    assert.equal(container.querySelector('[name="cameraReference"]'), null);
    record.snapshot = JSON.stringify({ slots: [first, { ...first, clipId: "two", still: true }] });
    await act(() => root.render(panel()));
    assert.match(container.textContent!, /Use the Stage camera clip for shot 12/);
    assert.ok(button("Draft · 480p").disabled);
    await toggle(true);
    assert.equal(sent.length, 0);
    await act(() => button("Build Take Score").click());
    const inspection = sent[0];
    assert.ok(inspection?.kind === "inspect-take-score" && inspection.cameraClipId === "one");
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId: world.meta.worldId,
      productionId: production.meta.id, requestId: inspection.requestId, result: { ok: true, digest: decision.quote.digest, request } }));
    await previewLoaded(container, "img");
    const rights = container.querySelector<HTMLInputElement>('[name="referenceRights"]')!;
    assert.ok(rights.disabled);
    const video = await previewLoaded(container, "video");
    assert.equal((video as HTMLVideoElement).muted, true);
    assert.equal(container.querySelector("audio"), null);
    assert.match(container.textContent!, /Image1.*Video1 · 2\.083 s.*camera · shot 12/s);
    assert.match(container.textContent!, /the silent Stage movie for shot 12/);
    assert.equal(rights.disabled, false);
    await toggle(false);
    assert.equal(container.querySelector("video"), null);
    assert.ok(button("Build Take Score").disabled);
    assert.equal(sent.length, 1);
    const original = structuredClone(decision);
    original.quote.digest = original.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(original.request));
    await act(() => root.render(<TakeRequestPanel key="retake" {...props} clipIds={["one", "two"]} disabled={false}
      retake={{ sourceId: "tk_" + ulid(), resolution: 720, sound: "checked-return-or-master", sent: original }} />));
    assert.ok(!container.querySelector<HTMLInputElement>('[name="cameraReference"]')!.checked);
    assert.equal(sent.length, 1, "the sent camera choice cannot start a retake");
    assert.ok(button("Build Take Score").disabled);
    assert.ok(button("Rebuild with master only").disabled);
    await toggle(true);
    assert.equal(button("Rebuild with master only").disabled, false);
    await act(() => button("Rebuild with master only").click());
    const retake = sent[1];
    assert.ok(retake?.kind === "inspect-take-score" && retake.retakeFor && retake.cameraClipId === "one");
    assert.equal(retake.sound, "mute-return-keep-master");
    const revised = { ...request, retakeFor: retake.retakeFor, prompt: "Keep the camera move. Avoid sudden flashes." };
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId: world.meta.worldId,
      productionId: production.meta.id, requestId: retake.requestId, result: { ok: true,
        digest: "sha256:" + sha256Hex(takeRequestMaterial(revised)), request: revised } }));
    await previewLoaded(container, "img");
    await previewLoaded(container, "video");
    assert.match(container.textContent!, /Since the sent Take Score/);
    assert.ok(!container.querySelector<HTMLInputElement>('[name="referenceRights"]')!.checked);
    assert.doesNotMatch(container.textContent!, /Approve and generate|API balance [0-9]/);
    await toggle(false);
    assert.equal(container.querySelector("video"), null);
    assert.ok(button("Build Take Score").disabled);
    assert.deepEqual(sent.map(message => message.kind), ["inspect-take-score", "inspect-take-score"]);
    await act(() => root.render(<MakeFinal {...props} request={request} />));
    await act(() => button("Make final").click());
    assert.ok(button("Build Take Score").disabled);
    await toggle(true);
    await act(() => button("Build Take Score").click());
    const remake = sent[2];
    assert.ok(remake?.kind === "inspect-take-score" && remake.cameraClipId === "one" && remake.resolution === 1080);
    const final = { ...request, resolution: 1080 as const, ...happyWanEstimate(133, 24, 1080, true) };
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId: world.meta.worldId,
      productionId: production.meta.id, requestId: remake.requestId, result: { ok: true, digest: decision.quote.digest, request: final } }));
    await previewLoaded(container, "img");
    await previewLoaded(container, "video");
    await confirmTopviewRights(container);
    await act(() => button("Check live price and balance").click());
    const quote = sent[3];
    assert.ok(quote?.kind === "quote-topview" && quote.cameraClipId === "one" && quote.resolution === 1080);
    assert.equal(sent.length, 4);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("rebuilds the whole draft at a higher resolution and refuses changed inputs before pricing (#3850)", async t => {
  const { world, production, decision } = returnedPass();
  const scene = production.scenes.find(item => item.id === decision.request.sceneId)!;
  if (!("shots" in scene)) throw new Error("Expected a saved scene.");
  // The reaction plays a line from shot 12. Two readings share a file.
  const text = "Has it arrived?", authoredTextHash = "sha256:" + sha256Hex(text);
  const target = { productionId: production.meta.id, sceneId: scene.id, shotId: "sh_12", blockId: "blk_ask",
    sceneVersion: scene.version, speakerSheetId: "mira", authoredTextHash };
  scene.script = { blocks: [{ id: "blk_ask", kind: "dialogue", text, speaker: "mira" }] };
  scene.shots.find(item => item.id === "sh_12")!.covers = [{ blockId: "blk_ask", textDigest: authoredTextHash }];
  production.performances = [
    { id: "answer", target: { ...target, authoredTextHash: "sha256:" + sha256Hex("Old words") }, file: "shared.wav" },
    { id: "read", target, file: "shared.wav" },
  ] as typeof production.performances;
  scene.shots.find(item => item.id === "sh_12")!.whereabouts = { ends: "@key on the hook" };
  scene.shots.find(item => item.id === "sh_13")!.whereabouts = {
    jump: true, opens: "@key in the lock\n@mira at the door", ends: "@key in the pocket",
  };
  decision.request.inputImages[0]!.digest = "sha256:" + sha256Hex("picture");
  t.mock.method(globalThis, "fetch", async () => new Response("picture"));
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  const state = cutLayoutFixture();
  state.app.manifest!.takeRoutes = [{ id: "topview-happywan", provider: "topview", model: "HappyWan",
    qualification: "preview", pricing: "live-credits", exactVoicePlayback: false, durationSeconds: [2, 45],
    resolutions: [480, 720, 1080], maxImages: 50, maxAudio: 10, maxAudioSeconds: 45, maxVideo: 0 }];
  __setStateForTest({ ...state, world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent === label);
  const click = (label: string) => act(async () => { button(label)!.click(); });
  const props = { record: production.animaticApprovals![0]!, worldId: world.meta.worldId, urlFor: () => "/media/frame" };
  const draft = { ...decision.request, resolution: 480 as const, ...happyWanEstimate(133, 24, 480) };
  const final = { ...draft, resolution: 1080 as const, ...happyWanEstimate(133, 24, 1080) };
  try {
    const seeks: number[] = [];
    const cut = { onSeek: (seconds: number) => seeks.push(seconds), slots: draft.pieces.map((piece, i) => ({
      ...piece, number: 12 + i, startFrame: piece.startFrame + 7, endFrame: piece.endFrame + 7 })) };
    await act(async () => root.render(<MemoryRouter><TakeRequestPanel {...props} clipIds={["one", "two"]} disabled={false} cut={cut} /></MemoryRouter>));
    await click("Draft · 480p");
    const inspection = sent[0];
    assert.ok(inspection?.kind === "inspect-take-score" && inspection.resolution === 480);
    const inspected = { ...draft, dialogueCues: [{ speaker: "Mira", text: "Has it arrived?", startFrame: 53, endFrame: 95,
      performanceId: "read", wholeReading: false,
      direction: { shots: [13], playing: "Lower the voice.", body: "Lean forward.", eyes: "Watch the door.", listener: "Look up." },
      guide: { name: "Audio1", sourceInSec: 2.5, sourceOutSec: 4.25, startSample: 120000, endSample: 204000 } },
      { speaker: "Ife", text: "Yes.", startFrame: 132, endFrame: 133, performanceId: "answer", wholeReading: false,
        guide: { name: "Audio2", sourceInSec: 0, sourceOutSec: 1 / 48000, startSample: 0, endSample: 1 } }] };
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId: world.meta.worldId,
      productionId: production.meta.id, requestId: inspection.requestId, result: { ok: true, digest: decision.quote.digest, request: inspected } }));
    assert.match(container.textContent!, /Take frames 50–132 · Scene frames 120–202/);
    assert.match(container.textContent!, /Keep 133 frames \(5\.542 s\).*Trim 11 frames from the end \(133–143\)/);
    assert.match(container.textContent!, /Scene frames 50–119 stay in the Cut between these shots/);
    assert.match(container.textContent!, /Cut frames 427–509/);
    assert.match(container.textContent!, /Go to shot 12.*Ends · @key on the hook.*Go to shot 13/s);
    assert.match(container.textContent!, /Cut frames 427–509.*Continuity · Local only.*Intentional jump.*Opens · @key in the lock\n@mira at the door.*Ends · @key in the pocket/s);
    assert.doesNotMatch(JSON.stringify([sent, inspected]), /@key|@mira/);
    assert.match(container.textContent!, /Mira · Excerpt · Take frames 53–94“Has it arrived\?”/);
    assert.match(container.textContent!, /Only part of Mira’s line plays here.*consecutive shots.*full recording/);
    assert.equal(button("Rebuild with spoken dialogue"), undefined);
    assert.equal(sent.length, 1, "the director still chooses the grouping and sound");
    assert.match(container.textContent!, /Audio1 · 2\.500–4\.250 s · Samples 120000–203999/);
    assert.match(container.textContent!, /Direction for shot 13.*Playing · Lower the voice\..*Body · Lean forward\..*Eyes · Watch the door\..*Listener · Look up\./);
    assert.match(container.textContent!, /Ife · Excerpt · Less than one frame · Take frame 132“Yes\.”/);
    assert.ok(Array.from(container.querySelectorAll("p")).some(p => p.textContent === "Audio2 · 0.000000–0.000021 s · Sample 0"));
    assert.equal(container.querySelectorAll("a")[1]?.getAttribute("href"), `/w/${world.meta.worldId}/p/${production.meta.id}/scenes/sc_04/shots/sh_13`);
    const sources = container.querySelectorAll('a[href$="?view=direction"]');
    assert.equal(sources.length, 1, "never point an earlier wording at today's line");
    assert.equal(sources[0]?.getAttribute("href"), `/w/${world.meta.worldId}/p/${production.meta.id}/scenes/sc_04/shots/sh_12?view=direction`);
    assert.equal(sources[0]?.textContent, "Edit direction in shot 12");
    await click("Go to shot 13");
    await click("Go to cue");
    assert.deepEqual(seeks, [427 / 24, 430 / 24], "seek on the current Cut even for non-neighbours after an earlier edit");
    await act(async () => container.querySelector<HTMLButtonElement>("[aria-label='Go to Ife’s cue at take frame 132']")!.click());
    assert.equal(seeks.at(-1), 509 / 24, "a final sample lands in the last picture, not the following shot");
    assert.equal(sent.length, 1, "navigation never refreshes a quote or sends media");
    assert.equal(draft.pieces[1]!.startFrame, 420, "the sealed request stays on its original clock");
    const image = await previewLoaded(container, "img");
    await confirmTopviewRights(container);
    assert.ok(!button("Check live price and balance")!.disabled);
    await act(() => { image.dispatchEvent(new window.Event("error")); });
    assert.ok(button("Check live price and balance")!.disabled);
    await click("Refresh Take Score");
    const retry = sent.at(-1)!;
    assert.ok(retry.kind === "inspect-take-score");
    const newDigest = "sha256:" + "b".repeat(64);
    const changed = { ...inspected, prompt: "Close the box.", inputImages: [{ ...inspected.inputImages[0]!, digest: newDigest }] };
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId: world.meta.worldId,
      productionId: production.meta.id, requestId: retry.requestId, result: { ok: true, digest: newDigest, request: changed } }));
    assert.match(container.textContent!, /Image1 media changed/);
    for (let i = 0; i < 100 && !container.textContent?.includes("Cannot verify Image1"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.match(container.textContent!, /Cannot verify Image1/);
    assert.equal(container.querySelector("figure img"), null, "do not fall back to the replaced picture");
    assert.ok(container.querySelector<HTMLInputElement>('input[name="referenceRights"]')!.disabled);
    assert.match(container.textContent!, /Previous generation promptThey walk on\./);
    assert.ok(button("Check live price and balance")!.hasAttribute("disabled"), "rebuild resets rights");
    assert.equal(sent.length, 2, "refresh only inspects the local request");
    const flagged = [draft.inputImages[0]!.digest];
    await act(async () => root.render(<MakeFinal {...props} request={draft} previousLikenesses={flagged} />));
    await click("Make final");
    await click("Close remake");
    assert.equal(sent.length, 2);
    await click("Make final");
    assert.deepEqual(Array.from(container.querySelectorAll("option"), item => item.textContent), ["720p", "1080p"]);
    for (const changed of [true, false]) {
      await click(changed ? "Build Take Score" : "Refresh Take Score");
      const cmd = sent.at(-1)!;
      assert.ok(cmd.kind === "inspect-take-score" && cmd.resolution === 1080 && !cmd.retakeFor);
      assert.deepEqual(cmd.clipIds, ["one", "two"]);
      await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(),
        worldId: cmd.worldId, productionId: cmd.productionId, requestId: cmd.requestId,
        result: { ok: true, digest: decision.quote.digest, request: changed ? { ...final, prompt: "Changed" } : final } }));
      if (changed) {
        assert.match(container.textContent!, /prompt changed/);
        assert.equal(button("Check live price and balance"), undefined);
      }
    }
    assert.match(container.textContent!, /480p → 1080p · Estimated credits 1.80 → 6.00/);
    await previewLoaded(container, "img");
    assert.ok(button("Check live price and balance")!.disabled);
    assert.ok(container.querySelector<HTMLInputElement>('[name="compositionLikeness"]')!.checked);
    assert.ok(container.querySelector<HTMLInputElement>('[name="referenceRights"]')!.disabled, "a warning carries over, permission does not");
    await confirmTopviewRights(container, "castComposition");
    await confirmTopviewRights(container);
    await click("Check live price and balance");
    const finalCheck = sent.at(-1)!;
    assert.ok(finalCheck.kind === "quote-topview");
    assert.deepEqual(finalCheck.compositionLikenesses, flagged);
    assert.deepEqual(sent.map(item => item.kind), ["inspect-take-score", "inspect-take-score", "inspect-take-score", "inspect-take-score", "quote-topview"]);
    await act(async () => __setStateForTest({ ...state, world }, { connection: "closed" }));
    assert.match(container.textContent!, /Reconnect and check Activity/);
    await act(async () => __setStateForTest({ ...state, world }, { connection: "open" }));
    assert.ok(button("Build Take Score"));
    assert.equal(sent.length, 5, "reconnection never retries the quote");
    await act(async () => root.render(<MakeFinal {...props} request={final} />));
    assert.equal(container.textContent, "");
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("offers a retake for missing or extra cuts and short footage without counting the tail (#3827)", () => {
  const { review, scan, decision, take, production, world, probe } = returnedPass(false);
  const original = structuredClone(decision);
  const clean = () => {
    const current = review();
    for (const sample of current.picture!.samples) sample.finding = undefined;
    current.retake = { record: production.animaticApprovals![0]!, sourceId: take.id, resolution: 720 };
    return current;
  };
  const render = () => renderToStaticMarkup(<ReturnPictureStrip review={clean()} worldId={world.meta.worldId}
    slug={world.meta.slug} seek={() => {}} />);
  scan.cuts = [52 / 24, 133 / 24];
  assert.deepEqual(retakeExclusions(clean()), [], "a shifted cut and an unused handle");
  scan.cuts = [];
  assert.deepEqual(retakeExclusions(clean()), ["Keep every planned shot separate. Do not merge shots."]);
  assert.match(render(), /Prepare retake/);
  assert.doesNotMatch(render(), /Review the dialogue/);
  scan.cuts = [50 / 24, 96 / 24];
  assert.deepEqual(retakeExclusions(clean()), ["Cut only at the planned shot boundaries. Do not add cuts."]);
  scan.durationSec += 1;
  assert.deepEqual(retakeExclusions(clean()), [], "inconsistent duration");
  scan.sourceHash = "sha256:" + "b".repeat(64);
  assert.deepEqual(retakeExclusions(clean()), [], "unavailable scan");
  const strip = take.params.topviewPicture as { durationSec: number; samples: { at: number }[] };
  strip.durationSec = probe.mediaInfo.durationSec = 132 / 24;
  strip.samples = [...strip.samples.filter(s => s.at < 5.5), { at: 131 / 24 }];
  assert.deepEqual(retakeExclusions(clean()), ["Hold the final shot through the full planned duration. Do not end early."]);
  assert.deepEqual(decision, original);
});

it("offers a retake for checked word differences without copying the transcript or requiring a flash (#3827)", async () => {
  const { world, production, review, take, second, word } = talkingPass();
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent === label);
  const render = async () => {
    const current = review();
    for (const sample of current.picture!.samples) sample.finding = undefined;
    current.retake = { record: production.animaticApprovals![0]!, sourceId: take.id, resolution: 720 };
    await act(async () => root.render(<ReturnPictureStrip review={current} worldId={world.meta.worldId}
      slug={world.meta.slug} seek={() => {}} />));
  };
  try {
    await render();
    assert.equal(button("Prepare retake"), undefined);
    const words = second.returnSpeech.words;
    second.returnSpeech.words = [word("the", 3), { ...word("gate", 9), probability: .2 }];
    await render();
    assert.equal(button("Prepare retake"), undefined);
    second.returnSpeech.words[1]!.probability = .94;
    await render();
    await act(async () => button("Prepare retake")!.click());
    assert.match(container.textContent!, /Do not skip any words/);
    assert.match(container.textContent!, /Do not repeat or add words/);
    assert.doesNotMatch(container.textContent!, /gate|Avoid sudden flashes/);
    assert.equal(sent.length, 0);
    await act(async () => button("Build Take Score")!.click());
    assert.ok(sent[0]?.kind === "inspect-take-score" && sent[0].retakeFor === take.id);
    assert.doesNotMatch(JSON.stringify(sent), /gate|prompt/);
    second.returnSpeech.words = words;
    await render();
    assert.doesNotMatch(container.textContent!, /retake|Take Score/i);
    assert.equal(sent.length, 1);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});

it("prepares a fresh inspection with measured exclusions before any quote or spend (#3827)", async t => {
  const { world, production, review, take, decision } = returnedPass();
  decision.approval.allowCastAsComposition = true;
  decision.approval.compositionLikenesses = [decision.request.inputImages[0]!.digest];
  decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
  const original = structuredClone(decision);
  const image = { ...decision.request.inputImages[0]!, digest: "sha256:" + sha256Hex("retake") };
  t.mock.method(globalThis, "fetch", async () => new Response("retake"));
  const { document, window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  const sent: ClientMessage[] = [];
  __setStateForTest({ ...cutLayoutFixture(), world }, { connection: "open" });
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(raw) {
    sent.push(ClientMessageSchema.parse(JSON.parse(raw)));
  } });
  const click = (label: string) => act(async () => {
    Array.from(container.querySelectorAll("button")).find(button => button.textContent === label)!.click();
  });
  const record = production.animaticApprovals![0]!;
  const current = { ...review(), retake: { record, sourceId: take.id, resolution: 1080 as const } };
  try {
    await act(async () => root.render(<ReturnPictureStrip review={current} worldId={world.meta.worldId}
      slug={world.meta.slug} seek={() => {}} />));
    await click("Prepare retake");
    assert.match(container.textContent!, /Avoid sudden flashes/);
    assert.equal(sent.length, 0);
    await click("Build Take Score");
    const inspection = sent[0]!;
    assert.ok(inspection.kind === "inspect-take-score");
    assert.equal(inspection.retakeFor, take.id);
    assert.deepEqual(inspection.clipIds, ["one", "two"]);
    assert.equal(inspection.resolution, 1080);
    const request = { ...decision.request, inputImages: [image], retakeFor: take.id, resolution: 1080 as const,
      ...happyWanEstimate(133, 24, 1080), prompt: "They walk on. Avoid sudden flashes." };
    const digest = "sha256:" + sha256Hex(takeRequestMaterial(request));
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(),
      worldId: inspection.worldId, productionId: inspection.productionId, requestId: inspection.requestId,
      result: { ok: true, digest, request } }));
    await previewLoaded(container, "img");
    assert.match(container.textContent!, /Since the sent Take Score/);
    assert.match(container.textContent!, /Resolution · 720p → 1080p/);
    assert.match(container.textContent!, /Image1 media changed/);
    assert.match(container.textContent!, /Previous generation promptThey walk on\./);
    assert.doesNotMatch(container.textContent!, /Approve and generate|API balance [0-9]|Refresh price|Budget ·/);
    assert.equal(sent.length, 1);
    await confirmTopviewRights(container);
    await click("Check live price and balance");
    assert.deepEqual(sent.map(item => item.kind), ["inspect-take-score", "quote-topview"]);
    assert.ok(sent[1]?.kind === "quote-topview" && sent[1].retakeFor === take.id);
    assert.equal(sent[1].compositionLikenesses, undefined, "the new Image1 has different bytes");
    const quote = { ...decision.quote, id: ulid(), digest, payableMicros: 3200000, listMicros: 3200000,
      balanceMicros: 9000000, expiresAt: new Date(Date.now() + 60000).toISOString() };
    const respond = async (requestId: string, price: number) => act(async () => emitEvent({ type: "topview.result",
      requestId, at: new Date().toISOString(), worldId: inspection.worldId, productionId: inspection.productionId,
      result: { kind: "quote", quote: { ...quote, id: ulid(), payableMicros: price } } }));
    await respond(sent[1].requestId, 3200000);
    assert.match(container.textContent!, /Since the sent quote/);
    assert.match(container.textContent!, /Topview estimate · 2.40 credits → 3.20 credits/);
    assert.match(container.textContent!, /API balance · 7.00 credits → 9.00 credits/);
    assert.ok(Array.from(container.querySelectorAll("button")).find(b => b.textContent?.startsWith("Approve and generate"))?.hasAttribute("disabled"));
    await click("Refresh price and balance");
    assert.ok(sent[2]?.kind === "quote-topview");
    await respond(sent[2].requestId, 3100000);
    assert.match(container.textContent!, /Since the previous live check/);
    assert.match(container.textContent!, /Topview estimate · 3.20 credits → 3.10 credits/);
    assert.doesNotMatch(container.textContent!, /Since the sent quote/);
    assert.equal(sent.length, 3);
    assert.deepEqual(decision, original);
    await click("Close retake");
    const changed = structuredClone(current);
    changed.decision.request.prompt = "Unverified prompt";
    await act(async () => root.render(<ReturnPictureStrip review={changed} worldId={world.meta.worldId}
      slug={world.meta.slug} seek={() => {}} />));
    await click("Prepare retake");
    await click("Build Take Score");
    const reopened = sent.at(-1)!;
    assert.ok(reopened.kind === "inspect-take-score");
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(),
      worldId: reopened.worldId, productionId: reopened.productionId, requestId: reopened.requestId,
      result: { ok: true, digest, request } }));
    assert.match(container.textContent!, /Sent comparison unavailable/);
    assert.doesNotMatch(container.textContent!, /Unverified prompt|Since the sent|Previous generation prompt|Approve and generate/);
    assert.equal(sent.length, 4);

    // An inspection can also start with just the source ID and resolution.
    await act(async () => root.render(<TakeRequestPanel record={record} worldId={world.meta.worldId} clipIds={["one", "two"]}
      urlFor={() => null} disabled={false} retake={{ sourceId: take.id, resolution: 720 }} />));
    await click("Build Take Score");
    const fresh = sent.at(-1);
    assert.ok(fresh?.kind === "inspect-take-score" && fresh.retakeFor === take.id && fresh.resolution === 720);
    assert.equal(sent.length, 5);
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
  }
});
