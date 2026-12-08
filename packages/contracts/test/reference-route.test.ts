import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BenchRequestSnapshotSchema,
  BenchVideoParamsSchema,
  ManifestModelSchema,
  admitReference,
  castNameFor,
  cleanWho,
  referenceInputProblem,
  referencePrompt,
  referenceRouteModel,
  referenceRouteRefusal,
  referenceSheetId,
  referenceSubjectLines,
  whoFor,
  type ManifestModel,
} from "../src/index.js";

/* The reference route's shared rules (design turn 179): one set, for the composer and the gate. */

const row = (over: Partial<ManifestModel> = {}): ManifestModel => ManifestModelSchema.parse({
  id: "comfyui-h3-video", provider: "comfyui", capability: "video", displayName: "Local · H3 Video",
  accepts: { referenceImages: 1, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 2000, durations: { "15": "15" }, resolutions: ["480p"] },
  pricing: { kind: "unmetered" },
  referenceRoute: { maxImages: 1, referenceSyntax: "minimax-h3" },
  ...over,
});
const h3 = row();
const h3768 = row({ id: "comfyui-h3-video-768", displayName: "Local · H3 Video 768p", accepts: { referenceImages: 0, startFrame: false, endFrame: false }, referenceRoute: undefined });

describe("the reference route's view of a row", () => {
  it("budgets and cites as the route, and leaves a row without one alone", () => {
    const view = referenceRouteModel(h3);
    assert.equal(view.accepts.referenceImages, 1);
    assert.equal(view.limits.referenceSyntax, "minimax-h3");
    assert.equal(h3.limits.referenceSyntax, undefined, "the row itself is untouched");
    assert.equal(referenceRouteModel(h3768), h3768);
    assert.equal(admitReference({ kind: "image", durationSec: 0 }, [{ kind: "image", durationSec: 0 }], view).ok, false);
    assert.equal(referencePrompt("The woman is @Image 1.", view), "The woman is <Picture 1>.");
  });

  it("Wan 3.0 cites pictures and voices by their order in each kind, and keeps a voice beside its pictures (issue 3348)", () => {
    const wan = ManifestModelSchema.parse({ id: "wan3_0", provider: "higgsfield", capability: "video", displayName: "Wan 3.0",
      accepts: { referenceImages: 9, referenceAudio: 2, startFrame: false, endFrame: false },
      limits: { referenceSyntax: "wan3", maxCombinedReferences: 11, maxReferenceAudioSec: 15 }, pricing: { kind: "perSecond", microUsdPerSecond: 75_000 } });
    assert.equal(referencePrompt("Ade is the man in @image2; he speaks as @Audio 1.", wan), "Ade is the man in @Image2; he speaks as @Audio1.");
    const voice = [{ kind: "audio", file: "voice/ade.wav", hash: `sha256:${"a".repeat(64)}`, durationSec: 4 }];
    assert.equal(referenceInputProblem(wan, { references: [], referenceMedia: voice }), "Wan 3.0 voice references need the speakers' pictures beside them.");
    assert.equal(referenceInputProblem(wan, { references: ["a.png"], referenceMedia: voice }), null);
    assert.equal(referenceInputProblem(wan, { references: ["a.png"], videoReferences: ["c.mp4"] }), "Wan 3.0 on Higgsfield takes no video references.");
  });

  it("Happy Wan shares Wan 3's citations, is refused in its own name, and holds each voice to 2–45 s (issue 3537)", () => {
    const happy = ManifestModelSchema.parse({ id: "happy_wan", provider: "higgsfield", capability: "video", displayName: "Happy Wan",
      accepts: { referenceImages: 50, referenceAudio: 10, startFrame: false, endFrame: false },
      limits: { referenceSyntax: "wan3", maxCombinedReferences: 60, maxReferenceAudioSec: 45, minReferenceAudioFileSec: 2, maxReferenceAudioFileSec: 45 },
      pricing: { kind: "perSecond", microUsdPerSecond: 137_500 } });
    assert.equal(referencePrompt("Ife is @image3; she speaks as @Audio 1.", happy), "Ife is @Image3; she speaks as @Audio1.");
    const voice = (durationSec: number) => [{ kind: "audio", file: "voice/ife.mp3", hash: `sha256:${"b".repeat(64)}`, durationSec }];
    assert.equal(referenceInputProblem(happy, { references: [], referenceMedia: voice(7) }), "Happy Wan voice references need the speakers' pictures beside them.");
    assert.equal(referenceInputProblem(happy, { references: ["a.png"], videoReferences: ["c.mp4"] }), "Happy Wan on Higgsfield takes no video references.");
    // The film's samples: Ife's 7 s and Ade's 4.2 s ride; a 1.5 s scrap is under the model's floor.
    assert.equal(referenceInputProblem(happy, { references: ["a.png"], referenceMedia: voice(7) }), null);
    assert.equal(referenceInputProblem(happy, { references: ["a.png"], referenceMedia: voice(1.5) }), "A voice reference is outside this route's per-clip duration limits.");
    // Thirty seconds of one voice is past Wan 3's whole budget and inside Happy Wan's.
    assert.equal(referenceInputProblem(happy, { references: ["a.png"], referenceMedia: voice(30) }), null);
  });

  it("a local video row without the route refuses pictures in exactly one clause", () => {
    assert.equal(referenceRouteRefusal(h3768, 1), "H3 Video 768p takes no reference pictures yet");
    assert.equal(referenceRouteRefusal(h3768, 0), null);
    assert.equal(referenceRouteRefusal(h3, 1), null);
    assert.equal(referenceRouteRefusal({ ...h3768, provider: "fal" }, 1), null, "a cloud row says what it takes itself");
  });

  it("rejects a route the manifest cannot describe", () => {
    assert.throws(() => row({ referenceRoute: { maxImages: 0, referenceSyntax: "minimax-h3" } }));
    assert.throws(() => row({ referenceRoute: { maxImages: 1, referenceSyntax: "seedance" as never } }));
  });
});

describe("who a picture is", () => {
  const world = {
    sheets: [{ id: "mara", name: "Mara Vey" }],
    artifacts: [{ id: "ar_01JKKKKKKKKKKKKKKKKKKKKKKK", generation: { source: "character-reference", sheetId: "mara" } as never }],
  };
  const hash = "sha256:deadbeefdeadbeef" as const;

  it("a Cast picture is its character, by prefill, folder or filing", () => {
    assert.equal(castNameFor({ sheetId: "mara", source: { source: "take", takeId: "tk_x" as never, hash } }, world), "Mara Vey");
    assert.equal(castNameFor({ source: { source: "world-file", path: "references/mara/identity.png" as never, hash } }, world), "Mara Vey");
    assert.equal(castNameFor({ source: { source: "artifact", artifactId: "ar_01JKKKKKKKKKKKKKKKKKKKKKKK" as never, hash } }, world), "Mara Vey");
    assert.equal(referenceSheetId({ source: { source: "world-file", path: "artifacts/dancer.png" as never, hash } }, world.artifacts), undefined);
  });

  it("the Cast name wins, then what was typed, then the person", () => {
    assert.equal(whoFor("Mara Vey", "the woman"), "Mara Vey");
    assert.equal(whoFor(undefined, " the   woman "), "the woman");
    assert.equal(whoFor(undefined, ""), "the person");
    assert.equal(whoFor(undefined, undefined), "the person");
    assert.equal(cleanWho("<Picture 2>\nher"), "Picture 2 her");
    assert.equal(cleanWho("x".repeat(100)).length, 80);
  });

  it("one subject line per picture, numbered as they ride", () => {
    assert.deepEqual(referenceSubjectLines(["the woman", "Mara Vey"]), [
      "<Subject 1> is the woman, shown in <Picture 1>.",
      "<Subject 2> is Mara Vey, shown in <Picture 2>.",
    ]);
  });
});

describe("what a take keeps", () => {
  it("the composer's labels and the snapshot's record parse, and the record refuses a bare picture", () => {
    assert.ok(BenchVideoParamsSchema.safeParse({ kind: "video", who: { "Image 1": "the woman", "Image 2": "" } }).success);
    assert.equal(BenchVideoParamsSchema.safeParse({ kind: "video", who: { "Video 1": "x" } }).success, false);
    const snapshot = {
      mode: "video", brief: "x", references: [], keyframes: [], provider: "comfyui", model: "comfyui-h3-video",
      params: { kind: "video" },
      referenceRoute: { route: "reference", prompt: "p", pictures: [{ token: "Image 1", file: "a.png", hash: "sha256:deadbeefdeadbeef", who: "the person" }] },
    };
    assert.ok(BenchRequestSnapshotSchema.safeParse(snapshot).success);
    assert.equal(BenchRequestSnapshotSchema.safeParse({ ...snapshot, referenceRoute: { ...snapshot.referenceRoute, pictures: [] } }).success, false);
  });
});
