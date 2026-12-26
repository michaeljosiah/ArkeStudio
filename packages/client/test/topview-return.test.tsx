import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { happyWanEstimate, TopviewDecisionSchema, topviewReturnReview, ulid, type Take } from "@arke-studio/contracts";
import { TopviewReturn } from "../src/components/topview-return.js";
import { cutLayoutFixture } from "./cut-layout-fixture.js";

it("compares a returned take on the approved frame clock without selecting or placing it (#3827)", () => {
  const production = cutLayoutFixture().world!.productions[0]!;
  const take = production.takes.find(item => item.kind === "clip" && item.coversShots.includes("sh_12"))!;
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
  take.params = { topviewDecision: decision };
  take.provider = "topview";
  take.coversShots = ["sh_12", "sh_13"];
  take.cost = { estimatedMicroUsd: 150000, actualMicroUsd: null };
  take.mediaHash = digest;
  const probe = production.takeMediaInfo[take.id] = { sourceHash: digest, probedAt: at,
    mediaInfo: { durationSec: 145 / 24, hasAudio: true, hasVideo: true } };
  production.animaticApprovals = [{ productionId, format: 1, requestId: approvalId, digest, sceneId: "sc_04",
    revision: 1, sceneVersion: 1, snapshot: "fixture", approvedAt: at, media: [] }];
  const segment: Take = { ...take, id: "tk_" + ulid(), coversShots: ["sh_13"],
    params: { segmentCut: { planned: { inSec: 50 / 24, outSec: 133 / 24 }, in: "cut" } },
    segment: { passTakeId: take.id, inSec: 50 / 24, outSec: 133 / 24 } };
  const before = structuredClone(production);
  const review = () => topviewReturnReview(production, segment, "sh_13")!;
  const html = renderToStaticMarkup(<TopviewReturn production={production} take={segment} shotId="sh_13" />);
  assert.match(html, /Scene frame 120 · 83 frames needed/);
  assert.match(html, /Planned source frames 50–132 · Filed segment 50–132/);
  assert.match(html, /Detected cut/);
  assert.match(html, /Requested 144 frames.*145 frames at Cut speed/);
  assert.match(html, /Estimate 2.40 credits · Budget 3.00 credits · Charge unconfirmed/);
  assert.deepEqual(review().issues, []);
  assert.deepEqual(production, before);
  assert.equal(topviewReturnReview(production, segment, "sh_12"), null);
  probe.mediaInfo.durationSec = 132 / 24;
  assert.match(review().issues.join(" "), /Short by 1 frame at/);
  segment.segment!.inSec = 51 / 24;
  assert.match(review().issues.join(" "), /Start moved/);
  probe.sourceHash = "sha256:" + "b".repeat(64);
  production.animaticApprovals[0]!.requestId = ulid();
  assert.equal(review().sourceFrames, null);
  assert.match(review().issues.join(" "), /earlier approval.*No matching measurement/);
});
