import assert from "node:assert/strict";
import { it } from "node:test";
import type { Sheet } from "../src/world.js";
import { AudioUseRequestSchema, castSampleRiding, castVoiceRequests, shotCast, characterAudioRoute, planCastCharacterAudio, planCharacterAudio, type FrozenPerformanceAudio } from "../src/audio-reference.js";
import { providerCreditsLabel, type ManifestModel, type ProductionBundle, type SceneRecord, type Shot } from "../src/index.js";

it("voice guidance and performance sync enforce distinct source authorities", () => {
  const hash = `sha256:${"a".repeat(64)}`;
  const sample = { kind: "character-sample", sheetId: "maren-kest", hash };
  const slice = { kind: "master-slice", sliceId: "slice-1", hash };
  assert.ok(AudioUseRequestSchema.safeParse({ intent: "voice-reference", source: sample }).success);
  assert.equal(AudioUseRequestSchema.safeParse({ intent: "performance-sync", source: sample }).success, false);
  assert.ok(AudioUseRequestSchema.safeParse({ intent: "performance-sync", source: slice }).success);
  assert.equal(AudioUseRequestSchema.safeParse({ intent: "voice-reference", source: slice }).success, false);
  assert.equal(AudioUseRequestSchema.safeParse({ intent: "exact-dialogue", source: sample }).success, false);
});
it("verified voice guidance routes retain truthful limits and effects", () => {
  for (const id of ["seedance-2.0", "seedance-2.0-fast"]) {
    const route = characterAudioRoute({ provider: "fal", id })!;
    assert.equal(route.endpoint, id === "seedance-2.0-fast" ? "bytedance/seedance-2.0/fast/reference-to-video" : "bytedance/seedance-2.0/reference-to-video");
    assert.equal(route.maxFiles, 3); assert.equal(route.maxTotalDurationSec, 15);
    assert.equal(route.maxCombinedReferences, 12);
    assert.equal(route.maxImages, 9); assert.equal(route.maxBytesPerFile, 15_000_000);
    assert.equal(route.effects.suppliedAudioPreserved, false);
    assert.equal(route.effects.generatedAudio, true);
    assert.equal(characterAudioRoute({ provider: "fal", id }, "first-frame"), null);
    assert.equal(characterAudioRoute({ provider: "fal", id }, "continue"), null);
  }
  assert.equal(characterAudioRoute({ provider: "fal", id: "seedance-2.5" }), null);
});
it("a Higgsfield price is also said in its credits, and nobody else's is (issue 3348)", () => {
  assert.equal(providerCreditsLabel("higgsfield", 900_000), "18 credits");
  assert.equal(providerCreditsLabel("higgsfield", 75_000), "1.5 credits");
  assert.equal(providerCreditsLabel("higgsfield", 50_000), "1 credit");
  assert.equal(providerCreditsLabel("fal", 900_000), null);
});
it("Wan 3.0 on Higgsfield carries two voice samples beside nine pictures, as the film's boards did (issue 3348)", () => {
  const route = characterAudioRoute({ provider: "higgsfield", id: "wan3_0" })!;
  assert.equal(route.endpoint, "wan3_0"); assert.equal(route.field, "audio_references");
  assert.equal(route.maxFiles, 2); assert.equal(route.maxImages, 9); assert.equal(route.maxVideos, 0);
  assert.equal(route.maxCombinedReferences, 11); assert.equal(route.maxTotalDurationSec, 15);
  assert.equal(route.requiresImages, true);
  assert.equal(route.supportsPerformanceSync, false, "playback was measured on topview's Wan, never on Higgsfield's");
  assert.equal(route.effects.generatedAudio, true);
  assert.equal(characterAudioRoute({ provider: "higgsfield", id: "wan3_0" }, "first-frame"), null);
  assert.equal(characterAudioRoute({ provider: "higgsfield", id: "text2image_soul_v2" }), null);
});
it("Happy Wan on Higgsfield carries voices at the model's own ceilings, not Wan 3's (issue 3537)", () => {
  const route = characterAudioRoute({ provider: "higgsfield", id: "happy_wan" })!;
  assert.equal(route.endpoint, "happy_wan"); assert.equal(route.field, "audio_references");
  // fal's published schema for the same model: ten voices of 2 to 45 s, 45 s in all, fifty pictures.
  assert.equal(route.maxFiles, 10); assert.equal(route.maxImages, 50); assert.equal(route.maxVideos, 0);
  assert.equal(route.maxFileDurationSec, 45); assert.equal(route.maxTotalDurationSec, 45);
  assert.equal(route.maxCombinedReferences, 60);
  assert.equal(route.requiresImages, true);
  assert.equal(route.supportsPerformanceSync, false, "the film's takes guided a voice; playback was never measured");
  assert.equal(characterAudioRoute({ provider: "higgsfield", id: "happy_wan" }, "first-frame"), null);
});

/* A read chosen on the scene's cast rides in every pass where its character speaks and in none
   where they do not (SPEC-044 R-27), and a route with no audio takes no read without refusing. */
const SPEAKING = { id: "sh_1", number: 1, title: "One", description: "a", audio: { kind: "dialogue", speaker: "maren-kest" } };
const SILENT = { id: "sh_2", number: 2, title: "Two", description: "b", audio: { kind: "sfx" } };
const SCENE = { id: "sc_1", number: 1, slug: "s", title: "S", status: "draft", version: 3, shots: [SPEAKING, SILENT] } as unknown as SceneRecord;
const SHEETS = [{ id: "maren-kest", type: "character", name: "Maren Kest", version: 1 }] as never;
const HASH = `sha256:${"b".repeat(64)}`;
const RECORD = { id: "pf_01J8E0000000000000000000P1", kind: "scratch", target: { productionId: "saltlight", sceneId: "sc_1", shotId: "sh_1", sceneVersion: 2, speakerSheetId: "maren-kest", authoredTextHash: HASH },
  provenance: { outputHash: HASH, outputTechnical: { sizeBytes: 1000, durationSec: 1 }, qualityReport: { checks: { level: { outcome: "warning", code: "audio-level-low" } } } },
  attestations: [{ kind: "single-speaker", audioHash: HASH }, { kind: "no-music", audioHash: HASH }], cloudBasis: "self" };
const production = (overrides: Record<string, unknown> = {}) => ({ performances: [RECORD], performanceReview: { reviews: [{ performanceId: RECORD.id, decision: "accept", ts: "2026-09-09T10:00:00.000Z" }], selections: {} }, ...overrides }) as unknown as ProductionBundle;
const castScene = (voice: unknown) => ({ ...SCENE, cast: { "maren-kest": { voice } } }) as SceneRecord;
const model = (id: string) => ({ id, provider: "fal", capability: "video" }) as unknown as ManifestModel;
const READ = { intent: "voice-reference", sheetId: "maren-kest", characterName: "Maren Kest", label: "@Audio1", performance: RECORD, acceptedReviewAt: "2026-09-09T10:00:00.000Z",
  warningCodes: [], attestations: [], acknowledgementId: "x", source: "scene-cast" } as unknown as FrozenPerformanceAudio;

it("a scene-cast read rides where its character speaks, stays out where nobody does, and yields to a route with no audio", () => {
  const rides = planCharacterAudio({ scene: SCENE, shots: [SPEAKING as never], sheets: SHEETS, kits: [], model: model("seedance-2.0"), imageCount: 1, performanceReferences: [READ] });
  assert.deepEqual(rides.problems, []);
  assert.deepEqual(rides.references.map(r => "performance" in r && r.performance.id), [RECORD.id]);
  const quiet = planCharacterAudio({ scene: SCENE, shots: [SILENT as never], sheets: SHEETS, kits: [], model: model("seedance-2.0"), imageCount: 1, performanceReferences: [READ] });
  assert.deepEqual(quiet.references, []); assert.deepEqual(quiet.problems, []);
  const deaf = planCharacterAudio({ scene: SCENE, shots: [SPEAKING as never], sheets: SHEETS, kits: [], model: model("seedance-2.5"), imageCount: 1, performanceReferences: [READ] });
  assert.deepEqual(deaf.references, []); assert.deepEqual(deaf.problems, [], "no route is a clause on the card, not a refusal");
  const explicit = planCharacterAudio({ scene: SCENE, shots: [SPEAKING as never], sheets: SHEETS, kits: [], model: model("seedance-2.5"), imageCount: 1, performanceReferences: [{ ...READ, source: undefined } as never] });
  assert.match(explicit.problems.join(" "), /cannot carry/, "one chosen per dispatch keeps its refusal");
});

it("character voices can ride a motion reference and share its combined budget", () => {
  const base = { scene: SCENE, shots: [SPEAKING as never], sheets: SHEETS, kits: [], model: model("seedance-2.0"), performanceReferences: [READ] };
  assert.deepEqual(planCharacterAudio({ ...base, imageCount: 0, videoCount: 1 }).problems, []);
  assert.match(planCharacterAudio({ ...base, imageCount: 0, videoCount: 0 }).problems.join(" "), /image or video/);
  assert.match(planCharacterAudio({ ...base, imageCount: 9, videoCount: 3 }).problems.join(" "), /shared input budget/);
});

it("the cast authority says why a read will not be asked for, in the card's words (SPEC-044 R-28)", () => {
  const chosen = { kind: "performance", performanceId: RECORD.id, hash: HASH };
  const asked = castVoiceRequests(SHEETS, production(), castScene(chosen));
  assert.deepEqual(asked.notSent, []);
  assert.deepEqual(asked.requests.map(r => [r.performanceId, r.source, r.cloudBasis, r.warningCodes]), [[RECORD.id, "scene-cast", "self", ["audio-level-low"]]]);
  const reason = (bundle: ProductionBundle, scene: SceneRecord) => castVoiceRequests(SHEETS, bundle, scene).notSent.map(n => `${n.name}: ${n.reason}`);
  assert.deepEqual(reason(production(), castScene({ ...chosen, hash: `sha256:${"c".repeat(64)}` })), ["Maren Kest: read missing"]);
  assert.deepEqual(reason(production({ performanceReview: { reviews: [], selections: {} } }), castScene(chosen)), ["Maren Kest: read not accepted"]);
  assert.deepEqual(reason(production({ performances: [{ ...RECORD, attestations: [] }] }), castScene(chosen)), ["Maren Kest: attest one speaker and no music"]);
  assert.deepEqual(reason(production({ performances: [{ ...RECORD, cloudBasis: undefined }] }), castScene(chosen)), ["Maren Kest: no permission to send it"]);
  // A local route sends nothing anywhere, so a read kept for local use rides it without a cloud basis (codex round 3).
  const localOnly = castVoiceRequests(SHEETS, production({ performances: [{ ...RECORD, cloudBasis: undefined }] }), castScene(chosen), undefined, true);
  assert.deepEqual([localOnly.notSent, localOnly.requests.map(r => [r.performanceId, r.cloudBasis])], [[], [[RECORD.id, undefined]]]);
  assert.deepEqual(reason(production(), castScene({ kind: "sample" })), [], "the sample asks for nothing");
  // A read made with an earlier voice assignment is another voice's (codex round 4); one made with the current one rides.
  const made = { provider: "elevenlabs", voiceId: "v_1", assignedAtVersion: 1 };
  assert.deepEqual(reason(production({ performances: [{ ...RECORD, kind: "generated-tts", voiceAssignment: made }] }), castScene(chosen)), ["Maren Kest: voice changed"]);
  const voiced = [{ ...(SHEETS as unknown as Sheet[])[0]!, voice: made }] as never;
  assert.deepEqual(castVoiceRequests(voiced, production({ performances: [{ ...RECORD, kind: "generated-tts", voiceAssignment: made }] }), castScene(chosen)).notSent, []);
  // Narrowed to a subject's shots (codex round 2): asked for where the member speaks, silent elsewhere.
  assert.equal(castVoiceRequests(SHEETS, production(), castScene(chosen), ["sh_1"]).requests.length, 1);
  assert.deepEqual(castVoiceRequests(SHEETS, production(), castScene(chosen), ["sh_2"]), { requests: [], notSent: [] });
});

/* A world Bench voices the characters its Cast pictures are (owner, 2026-10-01). A picture is not a
   speaking line: where the voice cannot go it stays home, rather than refusing the take. */
it("a Cast picture's On screen voice rides a world Bench take, and stays home where it cannot go", () => {
  const sample = (extra: Record<string, unknown> = {}, durationSec = 11.9) => ({ schemaVersion: 1, file: "voice/ife.wav",
    provenance: { outputTechnical: { sizeBytes: 1_000_000, durationSec } }, ...extra });
  const kits = (s: unknown) => [{ sheetId: "maren-kest", designatedVoiceSample: s }] as never;
  const local = { id: "comfyui-h3-reference-video", provider: "comfyui", capability: "video" } as unknown as ManifestModel;
  const plan = (m: ManifestModel, s: unknown, sheetIds = ["maren-kest", "maren-kest", "nobody"], disabled = false) =>
    planCastCharacterAudio({ sheetIds, sheets: SHEETS, kits: kits(s), model: m, imageCount: 2, disabled });

  const rides = plan(local, sample());
  assert.deepEqual(rides.problems, []);
  assert.deepEqual(rides.references.map(r => [r.characterName, r.label, r.intent]), [["Maren Kest", "@Audio1", "voice-reference"]], "once, however many of their pictures ride");
  assert.equal(rides.effects?.generatedAudio, true);

  for (const [what, result] of [
    ["H3 Video carries no audio", plan({ id: "comfyui-h3-video", provider: "comfyui", capability: "video" } as never, sample())],
    ["a legacy sample", plan(local, { file: "voice.wav", source: "cloning-recording", designatedAt: "2026-08-09T00:00:00.000Z" })],
    ["a local-only sample on a cloud route", plan(model("seedance-2.0"), sample())],
    ["no Cast picture", plan(local, sample(), ["nobody"])],
    ["switched off", plan(local, sample(), undefined, true)],
  ] as const) {
    assert.deepEqual(result.references, [], what);
    assert.deepEqual(result.problems, [], `${what}: left out, not refused`);
  }
  assert.equal(plan(model("seedance-2.0"), sample({ acknowledgementId: "ack" })).references.length, 1, "cleared for cloud reuse, it rides Seedance");
  assert.match(plan(local, sample({}, 16)).problems.join(" "), /15 second file limit/, "what rides is held to the route's limits");
});
/* A Bench subject's voice tile is the sample the cast plan sends (issue 3381): it rides exactly when
   the plan carries that sample, and otherwise says why in the plan card's words. */
it("a speaker's voice tile rides when its plan sends the sample, and says why when it does not", () => {
  const kits = [{ sheetId: "maren-kest", designatedVoiceSample: { schemaVersion: 1, file: "voice/maren.wav", acknowledgementId: "ack",
    provenance: { outputTechnical: { sizeBytes: 1_000_000, durationSec: 9 } } } }] as never;
  const plan = (input: { shot?: unknown; id?: string; disabled?: boolean; reads?: FrozenPerformanceAudio[] } = {}) =>
    planCharacterAudio({ scene: SCENE, shots: [(input.shot ?? SPEAKING) as never], sheets: SHEETS, kits, model: model(input.id ?? "seedance-2.0"),
      imageCount: 1, ...(input.disabled ? { disabled: true } : {}), ...(input.reads ? { performanceReferences: input.reads } : {}) });
  assert.deepEqual(castSampleRiding(plan(), "maren-kest"), { rides: true });
  assert.deepEqual(castSampleRiding(plan(), "bray-half-hitch"), { rides: false, reason: "not speaking" });
  assert.deepEqual(castSampleRiding(plan({ disabled: true }), "maren-kest"), { rides: false, reason: "audio off" });
  assert.deepEqual(castSampleRiding(plan({ id: "seedance-2.5" }), "maren-kest"), { rides: false, reason: "takes no audio" });
  assert.deepEqual(castSampleRiding(plan({ reads: [READ] }), "maren-kest"), { rides: false, reason: "read rides" });
  assert.deepEqual(castSampleRiding(plan({ shot: SILENT }), "maren-kest"), { rides: false, reason: "not speaking" });
  assert.deepEqual(castSampleRiding(undefined, "maren-kest"), { rides: false, reason: "not speaking" });
});
it("a shot's cast is the characters it mentions, then those who speak, each once", () => {
  const sheets = [{ id: "maren-kest", type: "character" }, { id: "bray-half-hitch", type: "character" }, { id: "the-vigil", type: "location" }] as unknown as Sheet[];
  const shot = (description: string, audio?: unknown) => ({ id: "sh_1", description, audio }) as unknown as Shot;
  const scene = {} as unknown as SceneRecord;
  assert.deepEqual(shotCast(scene, shot("@maren-kest at the rail of @the-vigil.", { kind: "dialogue", speaker: "bray-half-hitch", line: "say again?" }), sheets), ["maren-kest", "bray-half-hitch"], "a place is not cast; an unmentioned speaker is");
  assert.deepEqual(shotCast(scene, shot("@maren-kest listens.", { kind: "vo", speaker: "maren-kest", line: "the verse" }), sheets), ["maren-kest"]);
  assert.deepEqual(shotCast(scene, shot("The harbour, flat as glass. @nobody-here", { kind: "silence" }), sheets), []);
});
