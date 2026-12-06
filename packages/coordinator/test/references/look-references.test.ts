import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lookReferenceCarries, type ManifestModel, type ReferenceKit, type Sheet, type ViewReference, type WorldBundle } from "@arke-studio/contracts";
import { characterLookRequests, lookDrawnFrom } from "../../src/references/generate.js";

/**
 * What a new look is drawn from once it may name pictures (issue 3464). A look was drawn from the
 * main photo and the kit's body reference and nothing more, so a coat worn in another look, or a
 * lantern carried, could only be described in words. The tests ask what the fix can get wrong:
 * that a look naming nothing is the request it was to the byte, that the named pictures ride after
 * the face and the body in the order named and never past the model's room, that neither the face
 * nor the body is ever the one left behind for them, and that the words say which picture is the
 * face, which the body and what each named one gives.
 */

const MAIN = "references/maren-kest/main-photo.png";
const BODY = "references/maren-kest/takes/figure/full.png";
const COAT = "references/maren-kest/looks/coat.png";
const LANTERN = "references/dash-lantern/states/lit/reference.png";
const STAGED = "artifacts/garment.png";
/** The words a look carries when its body reference rides: which picture is which, and no word about the body. */
const WORDS = " Use the first reference picture for the face. Use the second reference picture for the body shape and proportions only: dress the figure in the clothes these words name, not the clothes in that picture.";

const model = (referenceImages: number): ManifestModel => ({
  id: "flux-pro-1.1", provider: "fal", capability: "image", displayName: "FLUX Pro 1.1",
  accepts: { referenceImages, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40000 },
});
const WORLD_META = {
  worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", slug: "the-undersong", schemaVersion: 1, name: "The Undersong", tone: "quiet dread", genre: "coastal fantasy",
  canonRevision: 42, nextCanonId: 45, created: "2026-05-02T09:14:00Z", updated: "2026-07-30T18:22:00Z",
} as never;
const SHEET = {
  id: "maren-kest", type: "character", name: "Maren Kest", version: 4, status: "locked", canonRules: [], links: [], created: "2026-05-02", updated: "2026-07-14",
  sections: [{ heading: "Essence", body: "Tide-caller." }, { heading: "Appearance", body: "Salt-crusted braids, pale grey eyes." }],
} as unknown as Sheet;
const DIRECTION = {
  version: 3, description: "Painterly, tidal, restrained.", masterLook: "world-art.png", acceptedAt: "2026-07-18T10:00:00Z",
  audio: { music: "environmental-only" as const, subtitles: "never" as const }, failureModes: [], history: [], derived: false,
  reach: { visualAssets: 1, referenceKits: 1, productions: 1, earlierAcceptedTakes: 0 }, overrides: [],
};
/** A kit with a main photo and two accepted looks, none named the body reference. */
const PLAIN: ReferenceKit = {
  sheetId: "maren-kest", tiles: [], compilations: [], anchor: "main-photo.png",
  mainPhoto: { file: "main-photo.png", source: "generated", sheetVersion: 4 },
  looks: [
    { id: "figure", file: "takes/figure/full.png", kind: "costume", name: "Grey dress", prompt: "A plain grey dress", acceptedAt: "2026-08-01T10:00:00Z" },
    { id: "coat", file: "looks/coat.png", kind: "costume", prompt: "A charcoal coat", acceptedAt: "2026-08-01T11:00:00Z" },
  ],
};
const NAMED: ReferenceKit = { ...PLAIN, bodyReference: "figure" };

type Ask = Partial<Parameters<typeof characterLookRequests>[5]>;
const requests = (kit: ReferenceKit, room: number, ask: Ask = {}) =>
  characterLookRequests(WORLD_META, DIRECTION, SHEET, kit, model(room), { kind: "costume", mode: "stay-close", prompt: "Formal council coat", count: 1, generationKey: "g1", ...ask });
const sent = (kit: ReferenceKit, room: number, ask: Ask = {}) => {
  const params = requests(kit, room, ask)[0]!.input.params as { prompt: string; references: string[]; referenceRoles: Array<{ file: string; role: string; gives?: string }> };
  return { references: params.references, roles: params.referenceRoles, prompt: params.prompt };
};
const coat: ViewReference = { file: COAT, gives: "the cut of the coat" };
const lantern: ViewReference = { file: LANTERN, gives: "the lantern she carries" };

describe("what a new look is drawn from when it names pictures", () => {
  it("is the request it always was when the look names no picture", () => {
    // Written out, never computed: this is what a look with a body reference sent before the change.
    assert.deepEqual(requests(NAMED, 4), [{
      estimatedMicroUsd: 40000,
      input: {
        worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
        target: { kind: "character-look", id: "maren-kest/g1/1" },
        capability: "image",
        provider: "fal",
        model: "flux-pro-1.1",
        params: {
          prompt: "Painterly, tidal, restrained.. Maren Kest — Tide-caller. Salt-crusted braids, pale grey eyes.. Formal council coat. Use the first reference picture for the face. Use the second reference picture for the body shape and proportions only: dress the figure in the clothes these words name, not the clothes in that picture. Stay close to the accepted identity and proportions. Optional costume exploration; do not redefine identity.",
          references: [MAIN, BODY],
          referenceRoles: [{ file: MAIN, role: "identity" }, { file: BODY, role: "body" }],
          output: { width: 1024, height: 1820, aspect: "9:16" },
          lookKind: "costume",
          lookPrompt: "Formal council coat",
          artDirection: { version: 3, source: "world", transport: "text", identityTransport: "image" },
          provenance: { canonRevision: 42, sheets: { "maren-kest": 4 }, artDirectionVersion: 3, anchorFile: "main-photo.png" },
        },
        estimatedMicroUsd: 40000,
        landing: { dir: "references/maren-kest/looks/incoming", name: "look-g1-1.png" },
      },
    }]);
    // To the byte, and for a list the caller left empty as for one it left out.
    for (const kit of [PLAIN, NAMED]) {
      for (const room of [1, 2, 4]) {
        for (const ask of [{}, { staged: STAGED }, { mode: "push-it" as const }, { framing: "full-body" as const }]) {
          assert.equal(JSON.stringify(requests(kit, room, { ...ask, references: [] })), JSON.stringify(requests(kit, room, ask)), `${kit.bodyReference ?? "none"} ${room} ${JSON.stringify(ask)}`);
          assert.equal(JSON.stringify(requests(kit, room, { ...ask, references: undefined })), JSON.stringify(requests(kit, room, ask)));
        }
      }
    }
    assert.deepEqual(sent(PLAIN, 4).references, [MAIN]);
    assert.equal(sent(PLAIN, 4).prompt.includes("reference picture"), false);
  });

  it("carries one named picture after the face and the body, and says what it gives", () => {
    const look = sent(NAMED, 4, { references: [coat] });
    assert.deepEqual(look.references, [MAIN, BODY, COAT]);
    assert.deepEqual(look.roles, [
      { file: MAIN, role: "identity" },
      { file: BODY, role: "body" },
      { file: COAT, role: "borrowed", gives: "the cut of the coat" },
    ], "recorded on the take as a staged picture's role is: a take keeps its job's params");
    assert.equal(look.prompt, sent(NAMED, 4).prompt.replace(WORDS, `${WORDS} Use the third reference picture only for the cut of the coat.`), "the request gains one sentence and no other word changes");
    assert.ok(look.prompt.includes("only for the cut of the coat. Stay close to the accepted identity and proportions."));
    assert.ok(requests(NAMED, 4, { references: [coat], count: 3 }).every((request) => (request.input.params["references"] as string[]).join() === look.references.join()), "every candidate of the batch");

    // With no body reference, the named picture is the second, and the face is said to be the first.
    const plain = sent(PLAIN, 4, { references: [coat] });
    assert.deepEqual(plain.references, [MAIN, COAT]);
    assert.deepEqual(plain.roles, [{ file: MAIN, role: "identity" }, { file: COAT, role: "borrowed", gives: "the cut of the coat" }]);
    assert.equal(plain.prompt, sent(PLAIN, 4).prompt.replace("Formal council coat.", "Formal council coat. Use the first reference picture for the face. Use the second reference picture only for the cut of the coat."));
  });

  it("carries two named pictures in the order named, and lets the face and the body say what more they give", () => {
    const look = sent(NAMED, 4, { references: [coat, lantern] });
    assert.deepEqual(look.references, [MAIN, BODY, COAT, LANTERN]);
    assert.deepEqual(look.roles.map((entry) => entry.role), ["identity", "body", "borrowed", "borrowed"]);
    assert.equal(look.prompt, sent(NAMED, 4).prompt.replace(WORDS,
      `${WORDS} Use the third reference picture only for the cut of the coat. Use the fourth reference picture only for the lantern she carries.`));
    assert.deepEqual(sent(NAMED, 4, { references: [lantern, coat] }).references, [MAIN, BODY, LANTERN, COAT]);

    // Wherever the face or the body is named, it rides where it always does, and says what more it gives.
    const said = sent(NAMED, 4, { references: [coat, { file: BODY, gives: "the coat she wears." }, { file: MAIN, gives: "the hair as it is worn" }] });
    assert.deepEqual(said.references, [MAIN, BODY, COAT]);
    assert.deepEqual(said.roles, [
      { file: MAIN, role: "identity", gives: "the hair as it is worn" },
      { file: BODY, role: "body", gives: "the coat she wears" },
      { file: COAT, role: "borrowed", gives: "the cut of the coat" },
    ]);
    assert.ok(said.prompt.includes("Formal council coat. Use the first reference picture for the face, and for the hair as it is worn. Use the second reference picture for the body shape and proportions, and for the coat she wears: dress the figure in the clothes these words name. Use the third reference picture only for the cut of the coat. Stay close"),
      "a body the author names for what it gives is no longer told to leave its clothes");
  });

  it("stays inside the model's room: the face and the body are never the ones left behind", () => {
    // Room for one: the face alone, and the request is the one that named none.
    assert.deepEqual(requests(NAMED, 1, { references: [coat, lantern] }), requests(NAMED, 1));
    assert.deepEqual(requests(PLAIN, 1, { references: [coat], staged: STAGED }), requests(PLAIN, 1, { staged: STAGED }));
    // Room for one with the face named: one picture is told by no position.
    assert.ok(sent(NAMED, 1, { references: [{ file: MAIN, gives: "the hair" }] }).prompt.includes("Formal council coat. Use the reference picture for the face, and for the hair. Stay close"));

    // Room for two: the face and the body fill it, and the request is the one that named none.
    assert.deepEqual(requests(NAMED, 2, { references: [coat, lantern], staged: STAGED }), requests(NAMED, 2, { staged: STAGED }));
    // Without a body reference the first named rides second; the second named and the staged picture stay behind.
    const two = sent(PLAIN, 2, { references: [coat, lantern], staged: STAGED });
    assert.deepEqual(two.references, [MAIN, COAT]);
    assert.equal(two.prompt.includes("third reference picture"), false, "a picture left behind is never described");

    // Room for three: the first named rides after the face and the body.
    assert.deepEqual(sent(NAMED, 3, { references: [coat, lantern], staged: STAGED }).references, [MAIN, BODY, COAT]);
    // Room for four: both named, and the staged picture is the one that gives way.
    assert.deepEqual(sent(NAMED, 4, { references: [coat, lantern], staged: STAGED }).references, [MAIN, BODY, COAT, LANTERN]);
    // With room left, the staged picture rides last, with its own role and no sentence, as before.
    const staged = sent(NAMED, 4, { references: [coat], staged: { file: STAGED, role: "style" } });
    assert.deepEqual(staged.references, [MAIN, BODY, COAT, STAGED]);
    assert.deepEqual(staged.roles.at(-1), { file: STAGED, role: "style" });
    assert.equal(staged.prompt, sent(NAMED, 4, { references: [coat] }).prompt);

    assert.throws(() => requests(NAMED, 0, { references: [coat] }), /cannot receive the accepted main photo/);
  });

  it("leaves a close view as it was: the look it is the close of, and nothing named", () => {
    const closeOf = { file: COAT, lookId: "coat" };
    assert.throws(() => requests(NAMED, 4, { framing: "close", closeOf, references: [lantern] }), /made from its look alone/);
    assert.deepEqual(requests(NAMED, 4, { framing: "close", closeOf, references: [] }), requests(NAMED, 4, { framing: "close", closeOf }));
  });
});

describe("the one rule for what a look carries", () => {
  it("puts the face first, the body second, then the named pictures, each once", () => {
    assert.deepEqual(lookReferenceCarries("maren-kest", NAMED, undefined, 4), [
      { file: MAIN, part: "face", rides: true },
      { file: BODY, part: "body", rides: true },
    ]);
    assert.deepEqual(lookReferenceCarries("maren-kest", NAMED, [lantern, { file: MAIN, gives: "the hair." }, coat], 3), [
      { file: MAIN, part: "face", gives: "the hair", rides: true },
      { file: BODY, part: "body", rides: true },
      { file: LANTERN, part: "named", gives: "the lantern she carries", rides: true },
      { file: COAT, part: "named", gives: "the cut of the coat", rides: false },
    ]);
    assert.deepEqual(lookReferenceCarries("maren-kest", NAMED, [coat], 1).map((carry) => carry.rides), [true, false, false]);
    assert.deepEqual(lookReferenceCarries("maren-kest", PLAIN, [coat, lantern], 2).map((carry) => [carry.part, carry.rides]), [["face", true], ["named", true], ["named", false]]);
    assert.deepEqual(lookReferenceCarries("maren-kest", null, undefined, 4), []);
  });
});

describe("what a look's card says it is drawn from", () => {
  const WORLD = {
    sheets: [SHEET], referenceKits: [NAMED], referenceCandidates: {}, referenceTakes: [], keyArtCandidates: [], masterLookCandidates: [],
    artDirection: DIRECTION, productions: [], artifacts: [],
    props: [{ id: "dash-lantern", name: "Dash lantern", states: [{ id: "lit", name: "Lit", reference: { file: "states/lit/reference.png" } }] }],
  } as unknown as WorldBundle;
  const card = (room: number, references: ViewReference[] | undefined, mode: "stay-close" | "push-it" = "stay-close", ask: Ask = {}) =>
    lookDrawnFrom(WORLD, model(room), "maren-kest", NAMED, mode, references, sent(NAMED, room, { ...ask, ...(references ? { references } : {}), mode }).references);

  it("names each picture sent, in order, and what stay close is measured against", () => {
    assert.deepEqual(card(4, undefined), { leftBehind: [], options: [
      { label: "Drawn from", value: 'Main photo (the face); Body reference "Grey dress" (the figure)' },
      { label: "Stay close", value: "to the face in the main photo and the figure in the body reference" },
    ] });
    assert.deepEqual(card(4, [coat, lantern]).options[0], { label: "Drawn from",
      value: 'Main photo (the face); Body reference "Grey dress" (the figure); Maren Kest · Look · costume (the cut of the coat); Dash lantern · Lit (the lantern she carries)' });
    assert.deepEqual(card(4, [coat], "push-it").options[1], { label: "Push it", value: "the styling, keeping the face in the main photo" });
    assert.equal(card(4, [coat], "stay-close", { staged: STAGED }).options[0]!.value.endsWith("; Staged: artifacts/garment.png"), true);
  });

  it("says what the model has no room for, the body reference included", () => {
    const one = card(1, [coat]);
    assert.deepEqual(one.options, [
      { label: "Drawn from", value: "Main photo (the face)" },
      { label: "Stay close", value: "to the face in the main photo" },
    ], "measured against what is sent, not what is named");
    assert.deepEqual(one.leftBehind, [
      'Body reference "Grey dress": not sent · FLUX Pro 1.1 carries 1 image',
      "Maren Kest · Look · costume: not sent · FLUX Pro 1.1 carries 1 image",
    ]);
    assert.deepEqual(card(2, [coat, lantern]).leftBehind, [
      "Maren Kest · Look · costume: not sent · FLUX Pro 1.1 carries 2 images",
      "Dash lantern · Lit: not sent · FLUX Pro 1.1 carries 2 images",
    ]);
  });
});
