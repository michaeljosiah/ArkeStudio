import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  referenceRoleLabel, viewCarries, viewReferencePictures,
  type ClientMessage, type DomainEvent, type ManifestModel, type Sheet, type ViewReference, type WorldBundle,
} from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { locationViewRequests, unknownViewReference, viewReferencesLeftBehind } from "../../src/references/generate.js";
import { acceptLocationView } from "../../src/references/kit.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * What a new view of a place is drawn from (issue 3456). A view carried its own establishing
 * picture and one sentence calling it "this same place", so a car parked beside a creek could not
 * be asked for: the creek's picture had no way in, and the sentence would have called it the car.
 * The tests ask what the fix can get wrong: that a view naming nothing is the request it was to
 * the byte, that the pictures ride in the order the words describe and never past the model's
 * room, that the place's own view is never the one left behind, and that the words tell this
 * place from a borrowed one.
 */

const OWN = "references/the-cruiser/takes/tk1/view.png";
const REAR = "references/the-cruiser/takes/tk2/rear.png";
const CREEK = "references/the-creek/takes/tk9/bank.png";
const LANTERN = "references/dash-lantern/states/lit/reference.png";
const STAGED = "artifacts/sketch.png";
/** The one sentence every anchored view carried before a view could name a picture. */
const BEFORE = " The reference image is this same place; keep its architecture, materials, light and time of day, and show it from the stated angle.";

const model = (referenceImages: number): ManifestModel => ({
  id: "flux-pro-1.1", provider: "fal", capability: "image", displayName: "FLUX Pro 1.1",
  accepts: { referenceImages, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40000 },
});
const WORLD_META = {
  worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", slug: "the-undersong", schemaVersion: 1, name: "The Undersong", tone: "quiet dread", genre: "coastal fantasy",
  canonRevision: 42, nextCanonId: 45, created: "2026-05-02T09:14:00Z", updated: "2026-07-30T18:22:00Z",
} as never;
const CRUISER = {
  id: "the-cruiser", type: "location", name: "Ade's Land Cruiser", version: 2, status: "locked", canonRules: [], links: [], created: "2026-05-02", updated: "2026-07-14",
  sections: [{ heading: "Look", body: "A white Land Cruiser, dust on the sills." }],
} as unknown as Sheet;
const DIRECTION = {
  version: 3, description: "Painterly, tidal, restrained.", masterLook: "world-art.png", acceptedAt: "2026-07-18T10:00:00Z",
  audio: { music: "environmental-only" as const, subtitles: "never" as const }, failureModes: [], history: [], derived: false,
  reach: { visualAssets: 1, referenceKits: 1, productions: 1, earlierAcceptedTakes: 0 }, overrides: [],
};

type Ask = Partial<Parameters<typeof locationViewRequests>[5]>;
const requests = (room: number, ask: Ask = {}) =>
  locationViewRequests(WORLD_META, DIRECTION, CRUISER, null, model(room), { name: "Windscreen", prompt: "through the windscreen", count: 1, generationKey: "g1", anchorFile: "takes/tk1/view.png", ...ask });
const sent = (room: number, ask: Ask = {}) => {
  const params = requests(room, ask)[0]!.input.params as { prompt: string; references: string[]; referenceRoles: Array<{ file: string; role: string; gives?: string }> };
  return { references: params.references, roles: params.referenceRoles, prompt: params.prompt };
};
const creek: ViewReference = { file: CREEK, gives: "the setting and the light" };
const lantern: ViewReference = { file: LANTERN, gives: "the lantern on the dash" };

describe("what a new view of a place is drawn from", () => {
  it("is the request it always was when the view names no picture", () => {
    // Written out, never computed: this is what an anchored view sent before the change.
    assert.deepEqual(requests(4), [{
      estimatedMicroUsd: 40000,
      input: {
        worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
        target: { kind: "location-view-candidate", id: "the-cruiser/g1/1" },
        capability: "image",
        provider: "fal",
        model: "flux-pro-1.1",
        params: {
          prompt: "Painterly, tidal, restrained.. Ade's Land Cruiser — A white Land Cruiser, dust on the sills.. through the windscreen. Windscreen: an establishing photograph of this place with no people in frame, architecture and spatial layout legible, no text or montage. The reference image is this same place; keep its architecture, materials, light and time of day, and show it from the stated angle.",
          references: ["references/the-cruiser/takes/tk1/view.png"],
          referenceRoles: [{ file: "references/the-cruiser/takes/tk1/view.png", role: "environment" }],
          output: { width: 1536, height: 864, aspect: "16:9" },
          artDirection: { version: 3, source: "world", transport: "text" },
          provenance: { canonRevision: 42, sheets: { "the-cruiser": 2 }, artDirectionVersion: 3, anchorFile: "takes/tk1/view.png" },
          locationView: { name: "Windscreen" },
        },
        estimatedMicroUsd: 40000,
        landing: { dir: "references/the-cruiser/candidates", name: "location-view-g1-1.png" },
      },
    }]);
    // An empty list is none, and so is a list the caller left out.
    assert.deepEqual(requests(4, { references: [] }), requests(4));
    // The staged picture rides last and gets no sentence, as before.
    const staged = sent(4, { staged: { file: STAGED, role: "style" } });
    assert.deepEqual(staged.references, [OWN, STAGED]);
    assert.deepEqual(staged.roles, [{ file: OWN, role: "environment" }, { file: STAGED, role: "style" }]);
    assert.equal(staged.prompt, sent(4).prompt);
    // The establishing view is drawn from the place's words alone.
    const first = sent(4, { anchorFile: undefined });
    assert.deepEqual(first.references, []);
    assert.equal(first.prompt.includes("reference"), false);
  });

  it("carries one borrowed picture after the place's own, and says which is which", () => {
    const view = sent(4, { references: [creek] });
    assert.deepEqual(view.references, [OWN, CREEK]);
    assert.deepEqual(view.roles, [
      { file: OWN, role: "environment" },
      { file: CREEK, role: "borrowed", gives: "the setting and the light" },
    ], "recorded on the take as a staged picture's role is: a take keeps its job's params");
    const words = " The first reference picture is this same place: keep its architecture, materials, light and time of day. The second reference picture is not this place: use it only for the setting and the light. Show this place from the stated angle.";
    assert.equal(view.prompt, sent(4).prompt.replace(BEFORE, words), "the one sentence gives way to these, and no other word changes");
    assert.equal(view.prompt.includes(BEFORE), false);
    assert.equal(requests(4, { references: [creek], count: 3 }).every((request) => (request.input.params["references"] as string[]).join() === view.references.join()), true, "every candidate of the batch");
  });

  it("carries two borrowed pictures in the order named, and lets the place's own view say what it gives", () => {
    const view = sent(4, { references: [{ file: OWN, gives: "the car alone" }, { file: CREEK, gives: "  the setting   and the light. " }, lantern] });
    assert.deepEqual(view.references, [OWN, CREEK, LANTERN]);
    assert.deepEqual(view.roles, [
      { file: OWN, role: "environment", gives: "the car alone" },
      { file: CREEK, role: "borrowed", gives: "the setting and the light" },
      { file: LANTERN, role: "borrowed", gives: "the lantern on the dash" },
    ]);
    // Named, the place's own picture gives what the author said and no longer its light and time
    // of day: those were the creek's to give.
    const words = " The first reference picture is this same place: use it for the car alone. The second reference picture is not this place: use it only for the setting and the light. The third reference picture is not this place: use it only for the lantern on the dash. Show this place from the stated angle.";
    assert.equal(view.prompt, sent(4).prompt.replace(BEFORE, words));
    // Wherever the author put the place's own view in the list, it rides first.
    assert.deepEqual(sent(4, { references: [creek, { file: OWN, gives: "the car alone" }] }).references, [OWN, CREEK]);
    // A second picture of this same place is this place, by where it is kept.
    const rear = sent(4, { references: [{ file: REAR, gives: "the back seats" }] });
    assert.deepEqual(rear.roles[1], { file: REAR, role: "environment", gives: "the back seats" });
    assert.ok(rear.prompt.endsWith(" The first reference picture is this same place: keep its architecture, materials, light and time of day. The second reference picture is this same place: use it for the back seats. Show this place from the stated angle."));
  });

  it("stays inside the model's room: the place's own view is never the one left behind", () => {
    // Room for one: the borrowed picture stays behind, and the request is the one that named none.
    assert.deepEqual(requests(1, { references: [creek, lantern] }), requests(1));
    assert.deepEqual(requests(1, { references: [creek], staged: STAGED }), requests(1, { staged: STAGED }));
    // Room for one, and the place's own view named: one picture needs no telling apart by position.
    const alone = sent(1, { references: [{ file: OWN, gives: "the car alone" }, creek] });
    assert.deepEqual(alone.references, [OWN]);
    assert.equal(alone.prompt, sent(1).prompt.replace(BEFORE, " The reference picture is this same place: use it for the car alone. Show this place from the stated angle."));

    // Room for two: the first named rides, the second and the staged picture do not.
    const two = sent(2, { references: [creek, lantern], staged: STAGED });
    assert.deepEqual(two.references, [OWN, CREEK]);
    assert.deepEqual(two.roles.map((entry) => entry.role), ["environment", "borrowed"]);
    assert.equal(two.prompt.includes("third reference picture"), false, "a picture left behind is never described");
    assert.equal(two.prompt, sent(4, { references: [creek] }).prompt);

    // Room for four: both named, then the staged picture in the place that is left.
    const four = sent(4, { references: [creek, lantern], staged: { file: STAGED, role: "style" } });
    assert.deepEqual(four.references, [OWN, CREEK, LANTERN, STAGED]);
    assert.deepEqual(four.roles.map((entry) => entry.role), ["environment", "borrowed", "borrowed", "style"]);
    assert.equal(four.prompt.includes("fourth reference picture"), false, "the staged picture gets no sentence, as before");
    // Room for three: the staged picture is the one that gives way.
    assert.deepEqual(sent(3, { references: [creek, lantern], staged: STAGED }).references, [OWN, CREEK, LANTERN]);

    assert.throws(() => requests(0, { references: [creek] }), /cannot be anchored to the establishing view/);
  });

  it("lets the establishing view borrow, with no place of its own to keep", () => {
    const first = sent(4, { anchorFile: undefined, references: [creek] });
    assert.deepEqual(first.references, [CREEK]);
    assert.deepEqual(first.roles, [{ file: CREEK, role: "borrowed", gives: "the setting and the light" }]);
    assert.ok(first.prompt.endsWith("no text or montage. The reference picture is not this place: use it only for the setting and the light."));
    // A model with no room draws it from the words alone, as it would have.
    assert.deepEqual(requests(0, { anchorFile: undefined, references: [creek] }), requests(0, { anchorFile: undefined }));
  });
});

describe("the one rule for what a view carries", () => {
  it("puts the place's own view first, then the named pictures, each once", () => {
    assert.deepEqual(viewCarries("the-cruiser", "takes/tk1/view.png", undefined, 4), [{ file: OWN, place: true, rides: true }]);
    assert.deepEqual(viewCarries("the-cruiser", undefined, undefined, 4), []);
    assert.deepEqual(viewCarries("the-cruiser", "takes/tk1/view.png", [creek, { file: OWN, gives: "the car alone." }, lantern], 2), [
      { file: OWN, place: true, gives: "the car alone", rides: true },
      { file: CREEK, place: false, gives: "the setting and the light", rides: true },
      { file: LANTERN, place: false, gives: "the lantern on the dash", rides: false },
    ]);
    // Another sheet whose id only begins the same is another place.
    assert.equal(viewCarries("the-cruiser", undefined, [{ file: "references/the-cruiser-two/view.png", gives: "the paint" }], 4)[0]!.place, false);
    assert.equal(viewCarries("the-cruiser", "takes/tk1/view.png", [creek], 0).some((carry) => carry.rides), false);
  });

  it("names a picture's part on a card: its role, and what it gives", () => {
    assert.equal(referenceRoleLabel({ role: "borrowed", gives: "the setting and the light" }), "borrowed · the setting and the light");
    assert.equal(referenceRoleLabel({ role: "environment" }), "environment", "a role recorded before the change reads as it did");
    assert.equal(referenceRoleLabel({ role: "body", gives: "" }), "body");
    assert.equal(referenceRoleLabel(undefined), undefined);
    assert.equal(referenceRoleLabel({ gives: "the light" }), undefined);
  });
});

describe("the pictures a view may name", () => {
  const TAKE = "tk_01J8E0000000000000000000V";
  async function world() {
    const { root, worldDir } = await makeTempRoot();
    const provider = new FsWorldProvider(root, { clock: () => "2026-12-06T12:00:00.000Z" });
    await provider.listWorlds();
    await provider.loadWorld(WORLD_ID);
    // The world's lock beats until it is closed: left open, the file never ends.
    closeOnCleanup(() => provider.close());
    const store = provider.openStore()!;
    const accept = async (sheetId: string, n: number, name: string) => {
      const sheet = store.getBundle().sheets.find((candidate) => candidate.id === sheetId)!;
      const takeId = `${TAKE}${n}` as const;
      const file = `takes/${takeId}/view.png`;
      await mkdir(join(worldDir, "references", sheetId, "takes", takeId), { recursive: true });
      await writeFile(join(worldDir, "references", sheetId, file), Buffer.from(encodePng(solidImage(640, 360, [40 * n, 60, 120, 255]))));
      await acceptLocationView(store, sheet, { id: `lv_${n}`, name, file, takeId, sheetVersion: sheet.version, artDirectionVersion: store.getBundle().artDirection.version });
      return `references/${sheetId}/${file}`;
    };
    const vigil = await accept("the-vigil", 1, "Establishing");
    const market = await accept("the-saltmarket", 2, "Establishing");
    await store.reload();
    return { root, provider, store, vigil, market };
  }

  it("are the world's own pictures and its props', and nothing else", async () => {
    const { store, vigil, market } = await world();
    const bundle = store.getBundle();
    const prop = "references/tide-sword/states/broken/reference.png";
    const withProp = { ...bundle, props: [{ id: "tide-sword", name: "Tide sword", states: [{ id: "pst_1", name: "Broken", reference: { file: "states/broken/reference.png" } }, { id: "pst_2", name: "Whole" }] }] } as unknown as WorldBundle;
    const files = viewReferencePictures(withProp).map((picture) => picture.file);
    assert.ok(files.includes(vigil) && files.includes(market) && files.includes("references/maren-kest/head-front.png"));
    assert.deepEqual(viewReferencePictures(withProp).find((picture) => picture.file === prop), { file: prop, name: "Tide sword · Broken", group: "This world", role: "style" });
    assert.equal(new Set(files).size, files.length, "each picture once");

    assert.equal(unknownViewReference(bundle, undefined), null);
    assert.equal(unknownViewReference(bundle, [{ file: market, gives: "the stalls" }]), null);
    assert.equal(unknownViewReference(withProp, [{ file: prop, gives: "the blade" }]), null);
    assert.equal(unknownViewReference(bundle, [{ file: market, gives: "the stalls" }, { file: "world.json", gives: "the canon" }]), "world.json");
    assert.equal(unknownViewReference(bundle, [{ file: "references/the-saltmarket/../../world.json", gives: "the canon" }]), "references/the-saltmarket/../../world.json");

    // What a card says of a picture the model has no room for: the picture by name, and the room.
    const named = [{ file: market, gives: "the stalls" }, { file: "references/maren-kest/head-front.png", gives: "who stands at the rail" }];
    const anchor = vigil.replace("references/the-vigil/", "");
    assert.deepEqual(viewReferencesLeftBehind(bundle, model(4), "the-vigil", anchor, named), []);
    assert.deepEqual(viewReferencesLeftBehind(bundle, model(2), "the-vigil", anchor, named), ["Maren Kest · Main photo: not sent · FLUX Pro 1.1 carries 2 images"]);
    assert.deepEqual(viewReferencesLeftBehind(bundle, model(1), "the-vigil", anchor, named), [
      "The Saltmarket · Establishing: not sent · FLUX Pro 1.1 carries 1 image",
      "Maren Kest · Main photo: not sent · FLUX Pro 1.1 carries 1 image",
    ]);
    assert.deepEqual(viewReferencesLeftBehind(bundle, model(1), "the-vigil", anchor, undefined), [], "a view that names none leaves none behind");
  });

  it("are checked by the dialog's command before anything is built", async () => {
    const { root, provider, market } = await world();
    const events: DomainEvent[] = [];
    const image = { ...model(4), id: "test-image" };
    const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "logs", "changes.jsonl"), appVersion: "test",
      manifest: { manifestVersion: 1, generated: "2026-12-06", models: [image] }, observeEvent: (event) => events.push(event) });
    const ask = async (requestId: string, references: ViewReference[]) => {
      await coordinator.dispatch({ kind: "generate-location-view", worldId: WORLD_ID, requestId, sheetId: "the-vigil", name: "From the stair", count: 1, modelId: image.id, references } satisfies ClientMessage);
      const result = events.find((event): event is Extract<DomainEvent, { type: "queue.enqueue-result" }> => event.type === "queue.enqueue-result" && event.requestId === requestId);
      return result!.failures.map((failure) => failure.reason);
    };
    assert.deepEqual(await ask("01J8E1000000000000000000V1", [{ file: "references/the-saltmarket/gone.png", gives: "the stalls" }]),
      ["A reference picture is no longer in this world. Nothing was queued."]);
    // A picture the world holds passes the check and reaches the queue, which this test has none of.
    assert.match((await ask("01J8E1000000000000000000V2", [{ file: market, gives: "the stalls" }]))[0]!, /job queue is unavailable/);
  });
});
