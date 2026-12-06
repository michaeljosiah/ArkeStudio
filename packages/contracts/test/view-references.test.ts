import assert from "node:assert/strict";
import { it } from "node:test";
import { ClientMessageSchema, LOOK_REFERENCES_SCHEMA_VERSION, MAX_VIEW_REFERENCES, ModelWorldChatActionSchema, TakeSchema, VIEW_REFERENCES_SCHEMA_VERSION, ViewReferencesSchema } from "../src/index.js";

// The pictures a new view of a place names to be drawn from (issue 3456). The field is new on the
// dialog's command and on Arke's card, and both are read strictly, so what matters here is that a
// request and a record from before it read exactly as they did.

const ID = "01J8F3K2QW9VZX4N7M0RTYB6HC";
const CHECK = "check_01J8F3K2QW9VZX4N7M0RTYB6HC";
const CREEK = "references/the-creek/takes/tk_01J8E0000000000000000000V1/view.png";
const frame = (extra: Record<string, unknown> = {}) => ({ kind: "generate-location-view", requestId: ID, worldId: ID, sheetId: "the-cruiser", name: "Windscreen", prompt: "through the windscreen", count: 2, modelId: "flux-pro-1.1", ...extra });
const card = (extra: Record<string, unknown> = {}) => ({ kind: "reference-generation", modelId: "test-image", checkReceiptIds: [CHECK],
  request: { operation: "location-view", sheetId: "the-cruiser", name: "Windscreen", prompt: "through the windscreen", count: 1, ...extra } });
const look = (extra: Record<string, unknown> = {}) => ({ kind: "reference-generation", modelId: "test-image", checkReceiptIds: [CHECK],
  request: { operation: "character-looks", sheetId: "maren-kest", lookKind: "costume", mode: "stay-close", prompt: "Blue jacket", count: 1, ...extra } });

it("reads a view request, a view card and a view's take from before the names exactly as it did", () => {
  assert.deepEqual(ClientMessageSchema.parse(frame()), frame());
  assert.deepEqual(ClientMessageSchema.parse(frame({ establishing: true })), frame({ establishing: true }));
  assert.deepEqual(ModelWorldChatActionSchema.parse(card()), card());
  assert.deepEqual(ModelWorldChatActionSchema.parse(card({ establishing: true })), card({ establishing: true }));
  // A take keeps its job's params as they were sent: the roles from before carry no `gives`, and
  // the ones a view records now are read by the same free-form field.
  const take = (referenceRoles: unknown[]) => ({ id: "tk_01J8E0000000000000000000V2", coversShots: [], kind: "location-view", reference: { sheetId: "the-cruiser" }, provider: "fal", model: "flux-pro-1.1",
    provenance: { canonRevision: 42, sheets: { "the-cruiser": 2 } }, references: [], params: { references: referenceRoles.map((entry) => (entry as { file: string }).file), referenceRoles },
    cost: { estimatedMicroUsd: 40000, actualMicroUsd: 40000 }, dispatchedAt: "2026-12-06T12:00:00.000Z", media: "view.png" });
  const before = take([{ file: "references/the-cruiser/takes/tk1/view.png", role: "environment" }]);
  assert.deepEqual(TakeSchema.parse(before), before);
  const named = take([{ file: "references/the-cruiser/takes/tk1/view.png", role: "environment", gives: "the car alone" }, { file: CREEK, role: "borrowed", gives: "the setting and the light" }]);
  assert.deepEqual(TakeSchema.parse(named), named);
});

it("takes up to four pictures, each once, each with what it gives", () => {
  const references = [{ file: CREEK, gives: "the setting and the light" }, { file: "references/maren-kest/head-front.png", gives: "who sits at the wheel" }];
  assert.deepEqual(ClientMessageSchema.parse(frame({ references })), frame({ references }));
  assert.deepEqual(ModelWorldChatActionSchema.parse(card({ references })), card({ references }));
  assert.deepEqual(ViewReferencesSchema.parse([{ file: CREEK, gives: "  the setting and the light " }]), [{ file: CREEK, gives: "the setting and the light" }]);
  assert.equal(MAX_VIEW_REFERENCES, 4);
  const four = Array.from({ length: 4 }, (_, n) => ({ file: `artifacts/picture-${n}.png`, gives: "the paint" }));
  assert.ok(ViewReferencesSchema.safeParse(four).success);
  const refused: unknown[] = [
    [],
    [...four, { file: "artifacts/picture-4.png", gives: "the paint" }],
    [{ file: CREEK, gives: "the light" }, { file: CREEK, gives: "the water" }],
    [{ file: CREEK, gives: "" }],
    [{ file: CREEK, gives: "   " }],
    [{ file: CREEK, gives: "..." }],
    [{ file: CREEK, gives: "a".repeat(121) }],
    [{ file: CREEK }],
    [{ file: "", gives: "the light" }],
    // The role is the app's to give, by where the picture is kept; a request cannot claim one.
    [{ file: CREEK, gives: "the light", role: "environment" }],
  ];
  for (const value of refused) {
    assert.equal(ViewReferencesSchema.safeParse(value).success, false, JSON.stringify(value));
    assert.equal(ClientMessageSchema.safeParse(frame({ references: value })).success, false, JSON.stringify(value));
    assert.equal(ModelWorldChatActionSchema.safeParse(card({ references: value })).success, false, JSON.stringify(value));
  }
  // A look's card names them as a view's does (issue 3464), by the same rule.
  for (const value of refused) assert.equal(ModelWorldChatActionSchema.safeParse(look({ references: value })).success, false, JSON.stringify(value));
});

// A look's card may name pictures to be drawn from after the face and the body (issue 3464). The
// card is read strictly, so one from before the field reads exactly as it did and gains no key.
it("reads a look card from before the names exactly as it did, and one that names them", () => {
  assert.deepEqual(ModelWorldChatActionSchema.parse(look()), look());
  assert.equal("references" in (ModelWorldChatActionSchema.parse(look()) as { request: object }).request, false);
  assert.deepEqual(ModelWorldChatActionSchema.parse(look({ mode: "push-it" })), look({ mode: "push-it" }));
  const references = [{ file: "references/maren-kest/looks/coat.png", gives: "the cut of the coat" }, { file: CREEK, gives: "the light" }];
  assert.deepEqual(ModelWorldChatActionSchema.parse(look({ references })), look({ references }));
  assert.equal(LOOK_REFERENCES_SCHEMA_VERSION > VIEW_REFERENCES_SCHEMA_VERSION, true, "a number of its own, above the view's");
});
