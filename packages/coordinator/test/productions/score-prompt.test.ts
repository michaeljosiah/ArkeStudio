import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scorePromptFor, type ManifestModel, type ModelManifest, type Scene, type Shot, type WorldBundle } from "@arke-studio/contracts";
import { prepareBenchSubject } from "../../src/bench/subject.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * A shot's clip is sent its Score, translated by code (design turn 291 rule 12, epic 3511 slice 5;
 * SPEC-019). Scene 4 of the fixture, scored as a director would run it: the bench's brief for the
 * clip is the translator's, a still's is the shot's own words, and a prompt written by hand still
 * owns its words.
 */

const CLOCK = () => "2026-12-07T12:00:00.000Z";
const PRODUCTION = "saltlight";
const WAN: ManifestModel = {
  id: "wan-test", provider: "higgsfield", capability: "video", displayName: "Wan Test",
  accepts: { referenceImages: 9, startFrame: false, endFrame: false },
  limits: { maxDurationSec: 30, durations: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [String(i + 2), String(i + 2)])), soundChoice: true, aspects: ["16:9"], referenceSyntax: "wan3" },
  pricing: { kind: "perSecond", microUsdPerSecond: 100_000 },
  family: "wan",
};
const MANIFEST = { manifestVersion: 1, generated: "2026-12-07", models: [WAN] } satisfies ModelManifest;
const reader = { read: async () => ({ hash: "sha256:deadbeefdeadbeef" }), durationSec: async () => 9 };
const digest = `sha256:${"a".repeat(64)}` as never;

async function world(shot: Partial<Shot> = {}): Promise<WorldBundle> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  const bundle = structuredClone(store.getBundle());
  await store.close();
  const production = bundle.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  production.meta = { ...production.meta, models: { video: WAN.id } };
  const scene: Scene = {
    id: "sc_04", number: 4, slug: "the-verse-rises", title: "The verse rises", status: "draft", version: 9,
    inherits: { location: "the-vigil", timeOfDay: "night" },
    script: { blocks: [
      { id: "blk_rail", kind: "action", text: "@maren-kest grips the rail." },
      { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    ] },
    shots: [{ id: "sh_12", number: 12, title: "She hears it first", description: "@maren-kest grips the rail of @the-vigil.", durationSec: 4,
      camera: "medium close-up at the rail, handheld", covers: [{ blockId: "blk_rail", textDigest: digest }, { blockId: "blk_verse", textDigest: digest }], ...shot }],
    score: {
      goingIn: "The bells have stopped. Maren has not slept.",
      lines: { blk_verse: { playing: "to deny it", body: "low, to herself", eyes: "on the water, then the lamps" } },
      locks: [{ kind: "light", text: "The lamps are the only light" }],
      sound: { bed: "water against the hull", music: "none" },
    },
  };
  production.scenes = production.scenes.map((candidate) => (candidate.id === "sc_04" ? scene : candidate));
  return bundle;
}

const brief = async (bundle: WorldBundle, mode: "image" | "video") => {
  const prepared = await prepareBenchSubject(bundle, { productionId: PRODUCTION, sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_12" }, mode, settings: null, manifest: MANIFEST, sources: reader });
  assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
  return prepared.ok ? prepared.prefill.composer.brief : "";
};

describe("a scored shot's clip, as the bench sends it (epic 3511)", () => {
  it("is the Score translated: going in, the place and its lock, the camera, the line with how it is played, the dialogue, the sound", async () => {
    const bundle = await world();
    const sent = await brief(bundle, "video");
    const production = bundle.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = (scene as Scene).shots[0]!;
    assert.equal(sent, scorePromptFor({ sheets: bundle.sheets, look: production.meta.look, scene, shot, family: "wan", aspect: "16:9" }), "the one translator, here and on the page");
    assert.match(sent, /^A 4-second shot from a feature film, 16:9\. One unbroken take/);
    assert.match(sent, /Going in: The bells have stopped\. Maren has not slept\./);
    assert.match(sent, /The lamps are the only light\./);
    assert.match(sent, /CAMERA: Medium close-up at the rail, handheld\./);
    assert.match(sent, /: Maren, low, to herself: "The verse, under the water\." Maren says it to deny it\. On the water, then the lamps\./);
    assert.match(sent, /1\. Maren: "The verse, under the water\."\nAfter line 1 nobody says anything more\./);
    assert.match(sent, /Ambience: water against the hull\.\nNo background music\./);
  });

  it("leaves a still to the shot's own words, and a prompt written by hand to its own", async () => {
    assert.doesNotMatch(await brief(await world(), "image"), /WHAT HAPPENS/);
    const byHand = await brief(await world({ promptOverride: { text: "Maren at the rail, as I wrote it.", capability: "video", sheetVersions: {} } }), "video");
    assert.match(byHand, /Maren at the rail, as I wrote it\./);
    assert.doesNotMatch(byHand, /WHAT HAPPENS/);
  });
});
