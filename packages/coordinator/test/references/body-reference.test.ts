import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  bodyReferenceLook, lookCarries, ReferenceKitSchema,
  type ClientMessage, type DomainEvent, type ManifestModel, type ReferenceKit, type Sheet,
} from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { characterLookRequests } from "../../src/references/generate.js";
import { acceptCharacterLook, readKit, setBodyReference } from "../../src/references/kit.js";
import { BODY_REFERENCE_SCHEMA_VERSION } from "../../src/world/commit.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempRoot, makeTempWorld, WORLD_ID } from "../world/helpers.js";

/**
 * A character's body reference (issue 3473). A new look was drawn from the main photo alone, a
 * head and shoulders, so the model invented the figure under the face. The tests ask the three
 * things the fix can get wrong: that the kit names one look and no more, that the request carries
 * the pictures in the order its words describe and never past the model's room, and that a kit
 * and a request from before the field are what they were.
 */

const MAIN = "references/maren-kest/main-photo.png";
const BODY = "references/maren-kest/takes/figure/full.png";
const STAGED = "artifacts/garment.png";
/** The words a request gains when the body reference rides: which picture is which, and no word about the body. */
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
/** A kit as one from before the field reads: a main photo and two accepted looks, none named. */
const BEFORE: ReferenceKit = {
  sheetId: "maren-kest", tiles: [], compilations: [], anchor: "main-photo.png",
  mainPhoto: { file: "main-photo.png", source: "generated", sheetVersion: 4 },
  looks: [
    { id: "figure", file: "takes/figure/full.png", kind: "costume", prompt: "A plain grey dress", acceptedAt: "2026-08-01T10:00:00Z" },
    { id: "coat", file: "looks/coat.png", kind: "costume", prompt: "A charcoal coat", acceptedAt: "2026-08-01T11:00:00Z" },
  ],
};
const NAMED: ReferenceKit = { ...BEFORE, bodyReference: "figure" };

type Ask = Partial<Parameters<typeof characterLookRequests>[5]>;
const requests = (kit: ReferenceKit, room: number, ask: Ask = {}) =>
  characterLookRequests(WORLD_META, DIRECTION, SHEET, kit, model(room), { kind: "costume", mode: "stay-close", prompt: "Formal council coat", count: 2, generationKey: "g1", ...ask });
const sent = (kit: ReferenceKit, room: number, ask: Ask = {}) => {
  const params = requests(kit, room, ask)[0]!.input.params as { prompt: string; references: string[]; referenceRoles: Array<{ file: string; role: string }> };
  return { references: params.references, roles: params.referenceRoles.map((entry) => entry.role), prompt: params.prompt };
};

describe("what a new look is drawn from", () => {
  it("carries the main photo, then the body reference, then the staged picture, and says which is which", () => {
    const look = sent(NAMED, 4, { staged: STAGED });
    assert.deepEqual(look.references, [MAIN, BODY, STAGED]);
    assert.deepEqual(look.roles, ["identity", "body", "style"], "recorded on the take as a staged picture's role is: a take keeps its job's params");
    const plain = sent(BEFORE, 4, { staged: STAGED });
    assert.equal(look.prompt, plain.prompt.replace("Formal council coat.", `Formal council coat.${WORDS}`), "the request gains those words and no others");
    assert.ok(look.prompt.includes(`Formal council coat.${WORDS} Stay close to the accepted identity and proportions.`));
    assert.equal(requests(NAMED, 4, { staged: STAGED }).every((request) => (request.input.params["references"] as string[]).join() === look.references.join()), true, "every candidate of the batch");
    // A full-length look for a chapter's pictures is the same case: it is the figure being drawn.
    assert.deepEqual(sent(NAMED, 4, { framing: "full-body" }).references, [MAIN, BODY]);
    assert.ok(sent(NAMED, 4, { framing: "full-body" }).prompt.includes(WORDS));
  });

  it("sends what it sent before for a kit that names none", () => {
    assert.deepEqual(sent(BEFORE, 4).references, [MAIN]);
    assert.deepEqual(sent(BEFORE, 4).roles, ["identity"]);
    assert.deepEqual(sent(BEFORE, 4, { staged: STAGED }).references, [MAIN, STAGED]);
    assert.equal(sent(BEFORE, 4).prompt.includes("reference picture for"), false);
    // A pointer whose look has gone is none, never a refusal and never a missing file on the wire.
    assert.deepEqual(requests({ ...BEFORE, bodyReference: "gone" }, 4, { staged: STAGED }), requests(BEFORE, 4, { staged: STAGED }));
  });

  it("stays inside the model's room: the face is never displaced, and the staged picture goes first", () => {
    const two = sent(NAMED, 2, { staged: STAGED });
    assert.deepEqual(two.references, [MAIN, BODY], "room for two: the staged picture is the one left behind");
    assert.deepEqual(two.roles, ["identity", "body"]);
    assert.ok(two.prompt.includes(WORDS));
    // Room for one: the request is the one a kit with no body reference makes, words and all.
    assert.deepEqual(requests(NAMED, 1, { staged: STAGED }), requests(BEFORE, 1, { staged: STAGED }));
    assert.deepEqual(sent(NAMED, 1).references, [MAIN]);
    assert.throws(() => requests(NAMED, 0), /cannot receive the accepted main photo/);
  });

  it("leaves a close view as it was: the look it is the close of, and no second figure", () => {
    const closeOf = { file: "references/maren-kest/takes/coat/full.png", takeId: "tk_01J8E0000000000000000000T3" };
    assert.deepEqual(requests(NAMED, 4, { framing: "close", closeOf, count: 1 }), requests(BEFORE, 4, { framing: "close", closeOf, count: 1 }));
    assert.deepEqual(sent(NAMED, 4, { framing: "close", closeOf, count: 1 }).references, [MAIN, closeOf.file]);
    // The close of the body reference itself: that picture once, as the look it is the close of.
    const own = sent(NAMED, 4, { framing: "close", closeOf: { file: BODY, lookId: "figure" }, count: 1 });
    assert.deepEqual(own.references, [MAIN, BODY]);
    assert.deepEqual(own.roles, ["identity", "identity"]);
    assert.equal(own.prompt.includes(WORDS), false);
  });

  it("sends a look that is also the main photo once", () => {
    const promoted: ReferenceKit = { ...NAMED, anchor: "takes/figure/full.png", mainPhoto: { file: "takes/figure/full.png", source: "generated", sheetVersion: 4 } };
    const look = sent(promoted, 4);
    assert.deepEqual(look.references, [BODY]);
    assert.equal(look.prompt.includes(WORDS), false, "one picture needs no telling apart");
  });
});

describe("the kit's body reference", () => {
  it("is one look, read as none when it names nothing a figure can be read from", () => {
    assert.equal(bodyReferenceLook(BEFORE), null);
    assert.equal(bodyReferenceLook(NAMED)?.id, "figure");
    assert.equal(bodyReferenceLook({ ...BEFORE, bodyReference: "gone" }), null);
    assert.equal(bodyReferenceLook({ bodyReference: "dusk", looks: [{ id: "dusk", file: "looks/dusk.png", kind: "view", prompt: "The vigil at dusk", acceptedAt: "2026-08-01T10:00:00Z" }] }), null, "a place's plate is nobody's body");
    assert.deepEqual(lookCarries(NAMED, 2), { main: "main-photo.png", body: { look: NAMED.looks![0], rides: true } });
    assert.deepEqual(lookCarries(NAMED, 1), { main: "main-photo.png", body: { look: NAMED.looks![0], rides: false } });
    assert.deepEqual(lookCarries(BEFORE, 4), { main: "main-photo.png", body: null });
    assert.deepEqual(lookCarries(null, 4), { main: null, body: null });
  });

  it("reads a kit from before the field exactly as it did, and never refuses a pointer", () => {
    assert.deepEqual(ReferenceKitSchema.parse(BEFORE), BEFORE);
    assert.equal("bodyReference" in ReferenceKitSchema.parse(BEFORE), false);
    assert.deepEqual(ReferenceKitSchema.parse(NAMED), NAMED);
    // The read path is never tightened: a pointer to a look since removed still reads.
    assert.equal(ReferenceKitSchema.parse({ ...BEFORE, bodyReference: "gone" }).bodyReference, "gone");
  });

  const look = (id: string, n: number) => ({ id, kind: "costume" as const, file: `takes/${id}/full.png`, prompt: `Look ${id}`, takeId: `tk_01J8E0000000000000000000T${n}` as const, artDirectionVersion: 3 });

  it("is set, moved and cleared in the kit, raising the world's schema with the first kit that carries it", async () => {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir);
    try {
      await acceptCharacterLook(store, "maren-kest", look("figure", 3));
      await acceptCharacterLook(store, "maren-kest", look("coat", 4));
      const before = (await readKit(store, "maren-kest"))!.kit;
      const fence = (await readWorldMeta(dir)).schemaVersion;
      assert.ok(fence < BODY_REFERENCE_SCHEMA_VERSION, "accepting looks is what it was: nothing raised");
      assert.equal("bodyReference" in JSON.parse(await readFile(join(dir, "references", "maren-kest", "kit.json"), "utf8")), false);

      await setBodyReference(store, "maren-kest", "figure");
      assert.deepEqual((await readKit(store, "maren-kest"))!.kit, { ...before, bodyReference: "figure" }, "one field, and every other field kept");
      assert.equal((await readWorldMeta(dir)).schemaVersion, BODY_REFERENCE_SCHEMA_VERSION);
      await assert.rejects(readWorldMeta(dir, { supports: BODY_REFERENCE_SCHEMA_VERSION - 1 }), /newer|schema|version/i, "a build whose kit record has no such field refuses the world by name");

      // One per character: naming another look moves it.
      await setBodyReference(store, "maren-kest", "coat");
      assert.equal((await readKit(store, "maren-kest"))!.kit.bodyReference, "coat");
      const file = join(dir, "references", "maren-kest", "kit.json");
      const named = await readFile(file, "utf8");
      await setBodyReference(store, "maren-kest", "coat");
      assert.equal(await readFile(file, "utf8"), named, "naming the one it is writes nothing");

      await assert.rejects(setBodyReference(store, "maren-kest", "missing"), /no longer available/);
      await assert.rejects(setBodyReference(store, "the-chorister", "coat"), /no longer available/, "a character with no kit has no look to name");
      assert.equal(await readFile(file, "utf8"), named, "a refusal leaves the kit as it was");

      await setBodyReference(store, "maren-kest", null);
      assert.deepEqual((await readKit(store, "maren-kest"))!.kit, before, "cleared, the kit is the one from before the field");
      assert.equal((await readWorldMeta(dir)).schemaVersion, BODY_REFERENCE_SCHEMA_VERSION, "clearing never lowers the write fence");
      await setBodyReference(store, "maren-kest", null);
    } finally { await store.close(); }
  });

  it("refuses a place's plate", async () => {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir);
    try {
      await acceptCharacterLook(store, "the-vigil", { id: "dusk", file: "looks/dusk.png", kind: "view", prompt: "The vigil at dusk", takeId: "tk_01J8E0000000000000000000T9", artDirectionVersion: 3 });
      await assert.rejects(setBodyReference(store, "the-vigil", "dusk"), /no longer available/);
      assert.equal((await readKit(store, "the-vigil"))!.kit.bodyReference, undefined);
    } finally { await store.close(); }
  });

  it("is named by one command, which the snapshot answers and a refusal says", async () => {
    const { root } = await makeTempRoot();
    const provider = new FsWorldProvider(root, { clock: () => "2026-12-06T12:00:00.000Z" });
    await provider.listWorlds();
    await provider.loadWorld(WORLD_ID);
    // The world's lock beats until it is closed: left open, the file never ends.
    closeOnCleanup(() => provider.close());
    const events: DomainEvent[] = [];
    const coordinator = new Coordinator({ provider, adapter: null, changeLogPath: join(root, "logs", "changes.jsonl"), appVersion: "test", observeEvent: (event) => events.push(event) });
    const store = provider.openStore()!;
    await acceptCharacterLook(store, "maren-kest", look("figure", 3));
    const name = (lookId: string | null) => coordinator.dispatch({ kind: "set-character-body-reference", worldId: WORLD_ID, sheetId: "maren-kest", lookId } satisfies ClientMessage);
    const kit = () => store.getBundle().referenceKits.find((entry) => entry.sheetId === "maren-kest")!;

    await name("figure");
    assert.equal(kit().bodyReference, "figure");
    assert.deepEqual(events.filter((event) => event.type === "command.failed"), []);
    await name("missing");
    const failed = events.filter((event): event is Extract<DomainEvent, { type: "command.failed" }> => event.type === "command.failed");
    assert.equal(failed.length, 1);
    assert.equal(failed[0]!.command, "set-character-body-reference");
    assert.match(failed[0]!.reason, /no longer available/);
    assert.equal(kit().bodyReference, "figure", "the refusal changed nothing");
    await name(null);
    assert.equal(kit().bodyReference, undefined);
  });
});
