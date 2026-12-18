import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ModelWorldChatActionSchema,
  SceneCommandSchema,
  WORLD_ACTION_DESCRIPTIONS,
  WorldChatProductionSceneCommandActionSchema,
  WorldChatProductionPlacePlanActionSchema,
  WorldChatProductionPlacePlanRemoveActionSchema,
  WorldAuthoredFieldChangesSchema,
  WorldAuthoredFieldsSchema,
} from "../src/index.js";

const CHECK = "check_01J8F3K2QW9VZX4N7M0RTYB6HC";

it("limits shared camera edits to geometry and names and binds removal to the destructive action", () => {
  const worldId = "01J8F3K2QW9VZX4N7M0RTYB6HC";
  const move = { kind: "production-place-plan", productionId: "saltlight", sheetId: "the-vigil", checkReceiptIds: [CHECK],
    change: { op: "edit-position", n: 2, p: [1, 2, 3] } };
  const remove = { ...move, change: { op: "remove-position", n: 2 } };
  assert.ok(ModelWorldChatActionSchema.safeParse(move).success);
  for (const change of [{ ...move.change, words: null }, { ...move.change, pictures: [] }, { op: "move-prop", n: 2 }]) {
    assert.equal(ModelWorldChatActionSchema.safeParse({ ...move, change }).success, false);
  }
  assert.equal(ModelWorldChatActionSchema.safeParse({ ...move, sceneFile: "a-scene" }).success, false);
  assert.equal(WorldChatProductionPlacePlanActionSchema.safeParse({ kind: "world-chat-production-place-plan", worldId, action: remove }).success, false);
  assert.ok(WorldChatProductionPlacePlanRemoveActionSchema.safeParse({ kind: "world-chat-production-place-plan-remove", worldId, action: remove }).success);
});

it("accepts typed production audio operations but refuses invented consent, prices, raw cut JSON and SFX", () => {
  const generation = { kind: "production-audio-generation", productionId: "saltlight", request: { operation: "voice-line", shotId: "sh_12" }, checkReceiptIds: [CHECK] };
  assert.ok(ModelWorldChatActionSchema.safeParse(generation).success);
  for (const extra of [{ confirmedMicroUsd: 1 }, { voiceUploadConfirmedFor: "token" }, { rightsBasis: "authorized" }, { singleSpeaker: true }, { heard: true }]) {
    assert.equal(ModelWorldChatActionSchema.safeParse({ ...generation, request: { ...generation.request, ...extra } }).success, false);
  }
  const edit = { kind: "production-audio-edit", productionId: "saltlight", request: { summary: "Mute music", commands: [{ kind: "set-track", trackId: "tr_music", muted: true }] }, checkReceiptIds: [CHECK] };
  assert.ok(ModelWorldChatActionSchema.safeParse(edit).success);
  assert.equal(ModelWorldChatActionSchema.safeParse({ ...edit, request: { summary: "Replace audio", tracks: [] } }).success, false);
  assert.equal(ModelWorldChatActionSchema.safeParse({ ...generation, request: { operation: "sfx", prompt: "Bell" } }).success, false);
  assert.equal(ModelWorldChatActionSchema.safeParse({ ...generation, request: { operation: "review-performance", decision: "accept" } }).success, false);
});

it("takes a film's sound or ambience with its words and a length a request can be, and nothing priced or attested (issue 3409)", () => {
  const sound = (request: Record<string, unknown>) => ModelWorldChatActionSchema.safeParse({ kind: "production-audio-generation", productionId: "saltlight",
    request: { operation: "sound", cue: "sound", name: "Pan on the hob", heard: "A pan set down on the hob.", prompt: "A heavy pan on a gas hob.", ...request }, checkReceiptIds: [CHECK] });
  assert.ok(sound({}).success);
  assert.ok(sound({ durationSec: 0.5, loop: true }).success);
  assert.ok(sound({ durationSec: null }).success, "null is the length it is priced at");
  assert.ok(sound({ cue: "ambience" }).success);
  assert.equal(sound({ durationSec: 30.5 }).success, false, "no request is over 30 seconds");
  assert.equal(sound({ durationSec: 0.4 }).success, false);
  assert.equal(sound({ cue: "music" }).success, false, "music is the Bench's");
  assert.equal(sound({ name: "n".repeat(101) }).success, false, "a loop's name and its seconds fit a sound's record");
  assert.equal(sound({ heard: " " }).success, false, "what is heard is said");
  assert.equal(sound({ prompt: "p".repeat(2_001) }).success, false);
  for (const extra of [{ estimatedMicroUsd: 1 }, { quoteToken: "token" }, { model: "eleven_text_to_sound_v2" }]) {
    assert.equal(sound(extra).success, false, `${Object.keys(extra)[0]} is the coordinator's`);
  }
});

describe("the craft loop's actions (design turn 128, issue 896)", () => {
  const edit = (changes: Record<string, unknown>) =>
    ModelWorldChatActionSchema.safeParse({
      kind: "production-chapter",
      productionId: "saltlight",
      change: { operation: "edit", chapterId: "the-vigil", changes },
      checkReceiptIds: [CHECK],
    });

  it("a chapter edit carries a passage, sized, and never beside a body", () => {
    assert.ok(edit({ passage: { find: "the seventh bell", with: "the last bell" } }).success);
    assert.ok(edit({ passage: { find: "the seventh bell", with: "" } }).success, "an empty replacement removes the passage");
    assert.ok(edit({ passage: { find: "the seventh bell", with: "the last bell", paragraph: 3 } }).success, "anchored to the paragraph the ask named");
    assert.equal(edit({ passage: { find: "the seventh bell", with: "the last bell", paragraph: 0 } }).success, false, "paragraphs are counted from one");
    assert.equal(edit({ passage: { find: "", with: "x" } }).success, false, "a passage names what it replaces");
    assert.equal(edit({ passage: { find: "x".repeat(1_201), with: "y" } }).success, false, "at most 1,200 characters found");
    assert.equal(edit({ passage: { find: "x", with: "y".repeat(2_401) } }).success, false, "at most 2,400 put in its place");
    assert.equal(edit({ body: "Whole.", passage: { find: "x", with: "y" } }).success, false, "a body or a passage, never both");
    assert.equal(edit({ status: "revised", passage: { find: "x", with: "y" } }).success, false, "a passage travels alone: nothing rides beside it");
  });

  it("the prose style action settles each field, clears with null, and refuses an empty change", () => {
    const style = (changes: Record<string, unknown>) =>
      ModelWorldChatActionSchema.safeParse({ kind: "production-prose-style", productionId: "saltlight", changes, checkReceiptIds: [CHECK] });
    assert.ok(style({ pov: "close third", tense: "past", voice: "Short declaratives.", samples: ["Six, and the tide not yet called."] }).success);
    assert.ok(style({ samples: null }).success, "null clears");
    assert.equal(style({}).success, false, "at least one field");
    assert.equal(style({ voice: "v".repeat(2_001) }).success, false, "voice at most 2,000");
    assert.equal(style({ samples: Array.from({ length: 7 }, () => "s") }).success, false, "at most six samples");
    assert.equal(style({ samples: ["s".repeat(1_201)] }).success, false, "each at most 1,200");
    assert.equal(style({ mood: "dark" }).success, false, "nothing outside the record");
  });
});

describe("World Chat authored action contracts", () => {
  it("accepts an implicit Bench session and typed reference roles while refusing authored file paths", () => {
    const action = { kind: "bench-generation", checkReceiptIds: [CHECK], composer: {
      mode: "image", brief: "A tide clock", provider: "fal", model: "read-image-model", params: { kind: "image", count: 1 },
      references: [{ kind: "kit", sheetId: "maren-kest", image: "main-photo", role: "reference" }],
    } };
    assert.ok(ModelWorldChatActionSchema.safeParse(action).success);
    assert.equal(ModelWorldChatActionSchema.safeParse({ ...action, composer: { ...action.composer,
      references: [{ kind: "world-file", path: "private.png", role: "reference" }] } }).success, false);
    assert.equal(ModelWorldChatActionSchema.safeParse({ ...action, composer: { ...action.composer,
      references: [{ ...action.composer.references[0], role: "invented-role" }] } }).success, false);
    assert.ok(ModelWorldChatActionSchema.safeParse({ ...action, composer: { ...action.composer, references: undefined },
      sessionId: "sess_01J8F3K2QW9VZX4N7M0RTYB6HC" }).success, "legacy prepared composers stay readable");
  });

  it("keeps visual facts on the human scene path and rejects chat insert and edit attempts", () => {
    const visualFacts = { onScreenCharacters: [], composition: "wide", confirmedAt: "2026-10-03T12:00:00Z" };
    const commands = [
      { kind: "edit-shot", shotId: "sh_12", change: { visualFacts } },
      { kind: "insert-shot", at: { after: "sh_12" }, shot: { title: "The lobby", description: "The lobby.", visualFacts } },
    ];
    for (const command of commands) {
      assert.ok(SceneCommandSchema.safeParse(command).success, "the human panel retains its existing vocabulary");
      const action = { kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_04", command, checkReceiptIds: [CHECK] };
      const checked = ModelWorldChatActionSchema.safeParse(action);
      assert.equal(checked.success, false);
      if (!checked.success) assert.ok(checked.error.issues.some((issue) => issue.code === "unrecognized_keys" && issue.keys.includes("visualFacts")));
      assert.ok(WorldChatProductionSceneCommandActionSchema.safeParse({
        kind: "world-chat-production-scene-command", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", action,
      }).success, "old pending cards remain readable for safe refusal or denial");
    }
  });

  it("lets Arke's set-score spot a scene, never say who placed a spot, and keeps spots off an adaptation (turn 294, step 3)", () => {
    const spot = { lane: "effect", takeId: "tk_01J8E0000000000000000000T1", atSec: 1, what: "A knock" };
    const command = { kind: "set-score", score: { goingIn: "Quiet.", spots: { sp_knock: spot } } };
    assert.ok(SceneCommandSchema.safeParse(command).success, "the person places spots by hand");
    const action = { kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_04", command, checkReceiptIds: [CHECK] };
    assert.ok(ModelWorldChatActionSchema.safeParse(action).success, "Arke spots the scene");
    const claimed = ModelWorldChatActionSchema.safeParse({ ...action, command: { kind: "set-score", score: { spots: { sp_knock: { ...spot, by: "person" } } } } });
    assert.equal(claimed.success, false, "a spot a conversation places is Arke's, whatever it says");
    if (!claimed.success) assert.ok(claimed.error.issues.some((issue) => issue.code === "unrecognized_keys" && issue.keys.includes("by")));
    const adapted = ModelWorldChatActionSchema.safeParse({ kind: "production-scene", productionId: "saltlight", checkReceiptIds: [CHECK], change: {
      operation: "replace-script", sceneId: "sc_04", blocks: [{ id: "blk_knock", kind: "action", text: "A knock." }], score: { spots: { sp_knock: spot } } } });
    assert.equal(adapted.success, false, "an adapted scene has no takes on the cut to spot");
  });

  it("inherits every registered authored world field", () => {
    const changes = Object.fromEntries(
      WorldAuthoredFieldsSchema.keyof().options.map((field) => [field, `Changed ${field}`]),
    );
    assert.deepEqual(WorldAuthoredFieldChangesSchema.parse(changes), changes);
  });

  it("accepts every Canon operation", () => {
    const changes = [
      { operation: "create", entryType: "lore", title: "Slack water", statement: "The bells answer.", links: ["CANON-001"] },
      { operation: "amend", entryId: "CANON-001", changes: { entryType: "rule", title: "The bell rule", statement: "Only at slack water.", links: ["maren-kest"] } },
      { operation: "open-thread", title: "Who rang first?", question: "Which keeper began it?", consideredEntryIds: ["CANON-001"] },
      { operation: "settle-thread", entryId: "CANON-002", resolvedType: "timeline", statement: "Maren rang first." },
      { operation: "set-status", entryId: "CANON-001", change: { status: "open" } },
      { operation: "set-status", entryId: "CANON-001", change: { status: "settled", resolvedType: "rule" } },
      { operation: "set-considered-entries", entryId: "CANON-002", consideredEntryIds: ["CANON-001"] },
    ];
    for (const change of changes) {
      assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ kind: "canon", change, checkReceiptIds: [CHECK] }));
    }
  });

  it("accepts every sheet and relationship operation", () => {
    const changes = [
      { operation: "create", sheetType: "character", name: "Sera Kest", role: "Bell keeper", canonRules: ["CANON-001"], links: ["maren-kest"], sections: [{ heading: "Essence", body: "Patient." }] },
      { operation: "edit", sheetType: "character", sheetId: "maren-kest", changes: { billing: "lead", role: null, sections: [{ heading: "Essence", body: "Changed." }] } },
      { operation: "relationship", from: { sheetType: "character", sheetId: "maren-kest" }, to: { kind: "sheet", sheetId: "sera-kest" }, linkAction: "add", proseEdits: [] },
      { operation: "relationship", from: { sheetType: "character", sheetId: "maren-kest" }, to: { kind: "canon", entryId: "CANON-001" }, linkAction: "remove", proseEdits: [{ sheetType: "character", sheetId: "maren-kest", sectionHeading: "Relationships", body: "No longer bound." }] },
      { operation: "rename", sheetType: "location", sheetId: "the-vigil", name: "The High Vigil" },
      { operation: "set-status", sheetType: "location", sheetId: "the-vigil", status: "locked" },
      { operation: "duplicate", sheetType: "location", sheetId: "the-vigil", newName: "The Lower Vigil" },
      { operation: "promote-guest", sheetType: "character", sheetId: "the-chorister" },
    ];
    for (const change of changes) {
      assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ kind: "sheet", change, checkReceiptIds: [CHECK] }));
    }
  });

  it("keeps restore versions, nested objects and key-art intent strict", () => {
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "canon-restore",
      entryId: "CANON-001",
      version: 0,
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "art-direction",
      changes: { keyArtIntent: {} },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "art-direction",
      changes: { keyArtIntent: { stakes: "The city wakes", characters: ["Maren Kest"] } },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "world-metadata",
      changes: { tone: "quiet", invented: "field" },
      checkReceiptIds: [CHECK],
    }));
  });

  it("keeps host paths, private bytes, and implicit voice consent out of shared-resource intents", () => {
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "artifact-import",
      source: "files",
      sourcePath: "C:\\private\\source.txt",
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "artifact-import",
      source: "files",
      supersedes: "ar_01J8F3K2QW9VZX4N7M0RTYB6HC",
      allowLarge: true,
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "reference-import",
      change: { operation: "main-photo", sheetId: "maren-kest", path: "/private/portrait.png" },
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-image-import",
      target: { surface: "staged-reference", key: "main-photo--maren-kest" },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "reference-image-import",
      target: { surface: "world-image", sourcePath: "C:\\private\\key-art.png" },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "voice-clone",
      name: "Maren",
      description: "Low and measured",
      recordingGesture: "required",
      recordingBytes: "private-audio",
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "voice-clone",
      name: "Maren",
      description: "Low and measured",
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "world-export",
      targetPath: "/private/export",
      checkReceiptIds: [CHECK],
    }));
  });

  it("separates generated reference intent from selection of an observed result", () => {
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-generation",
      request: {
        operation: "main-photo",
        sheetId: "maren-kest",
        prompt: "Salt-lit portrait",
        count: 2,
        identityReferenceIds: [],
      },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "reference-generation",
      request: {
        operation: "main-photo",
        sheetId: "maren-kest",
        prompt: "Salt-lit portrait",
        count: 2,
        identityReferenceIds: [],
        chooseTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
      },
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-result-use",
      change: {
        operation: "choose-anchor",
        sheetId: "maren-kest",
        selection: { source: "take", takeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC" },
      },
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-result-use",
      change: {
        operation: "choose-anchor",
        sheetId: "maren-kest",
        selection: { source: "candidate", candidateIndex: 1 },
      },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "reference-result-use",
      change: {
        operation: "choose-anchor",
        sheetId: "maren-kest",
        selection: { source: "candidate", file: "private.png" },
      },
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-world-image-result-use",
      candidateIndex: 2,
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-master-look-result-use",
      candidateIndex: 1,
      checkReceiptIds: [CHECK],
    }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "reference-image-discard",
      target: { surface: "master-look" },
      checkReceiptIds: [CHECK],
    }));
  });

  it("admits the complete Production Development operation shapes", () => {
    const actions = [
      {
        kind: "production-series",
        productionId: "bell-watch-season-one",
        change: { operation: "create", title: "Bell Watch", seasons: ["bell-watch-season-one"] },
      },
      {
        kind: "production-episode",
        productionId: "bell-watch-season-one",
        change: { operation: "create", title: "The Missing Night", scenes: [], release: { tags: ["harbour"] } },
      },
      {
        kind: "production-chapter",
        productionId: "saltlight",
        change: { operation: "create", title: "The Vigil", order: 1, body: "The ledger opens." },
      },
      {
        kind: "production-scene",
        productionId: "saltlight",
        change: { operation: "create", title: "The Ledger", scriptBlocks: [{ id: "blk_opening", kind: "action", text: "The ledger opens." }] },
      },
    ];
    for (const action of actions) {
      assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: [CHECK] }));
    }
  });

  it("carries a shot's looks on Arke's shot cards, one per character (issue 3178)", () => {
    const looks = [{ sheetId: "maren-kest", lookId: "storm-oilskin" }];
    const action = (command: unknown) => ({ kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_04", command, checkReceiptIds: [CHECK] });
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "insert-shot", at: { after: "sh_12" }, shot: { title: "Dressed", description: "@maren-kest waits.", looks } })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: { looks } })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["looks"] })));
    assert.throws(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: { looks: [...looks, { sheetId: "maren-kest", lookId: "council-coat" }] } })), /one look per character/);
  });

  it("lets Arke write which view of its place a shot is seen from, and clear it (issue 3367)", () => {
    const view = { location: "the-vigil", viewId: "lv_rail" };
    const action = (command: unknown) => ({ kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_04", command, checkReceiptIds: [CHECK] });
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "insert-shot", at: { after: "sh_12" }, shot: { title: "The reverse", description: "@maren-kest at @the-vigil.", view } })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: { view } })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["view"] })));
    // One view, of one place, by id: a name or a list is not a view.
    for (const wrong of [{ location: "the-vigil" }, { location: "the-vigil", viewId: "lv_rail", name: "From the rail" }, [view]]) {
      assert.throws(() => ModelWorldChatActionSchema.parse(action({ kind: "edit-shot", shotId: "sh_12", change: { view: wrong } })));
    }
    assert.match(WORLD_ACTION_DESCRIPTIONS["production-scene-command"], /A shot's view says which side of its place the camera faces/);
  });

  it("lets a scene edit clear its location with null, and still refuses an empty one (issue 3153)", () => {
    const edit = (inherits: unknown) => ({
      kind: "production-scene",
      productionId: "saltlight",
      change: { operation: "edit", sceneId: "sc_04", changes: { inherits } },
      checkReceiptIds: [CHECK],
    });
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(edit({ location: null })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(edit({ timeOfDay: null, tone: "hushed" })));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse(edit(null)));
    assert.throws(() => ModelWorldChatActionSchema.parse(edit({ location: "" })));
    // A new scene has nothing to clear, so its context stays plain values.
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-scene",
      productionId: "saltlight",
      change: { operation: "create", title: "The Ledger", inherits: { location: null } },
      checkReceiptIds: [CHECK],
    }));
  });

  it("requires unique stable ids in a complete scene-script replacement", () => {
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-scene",
      productionId: "saltlight",
      change: {
        operation: "replace-script",
        sceneId: "sc_01",
        blocks: [
          { id: "blk_same", kind: "action", text: "The ledger opens." },
          { id: "blk_same", kind: "dialogue", speaker: "maren-kest", text: "One night is missing." },
        ],
      },
      checkReceiptIds: [CHECK],
    }), /script block ids must be unique/i);
  });

  it("admits every scene, board, and take action without admitting host paths or generic scene payloads", () => {
    const actions = [
      {
        kind: "production-scene-command",
        productionId: "saltlight",
        sceneId: "sc_04",
        command: { kind: "set-prompt-override", shotId: "sh_12", text: "Hold on the listening face." },
      },
      { kind: "production-board-compile", productionId: "saltlight", sceneId: "sc_04" },
      { kind: "production-board-export", productionId: "saltlight", sceneId: "sc_04" },
      { kind: "production-take-import", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12" },
      {
        kind: "production-take-generation",
        productionId: "saltlight",
        sceneId: "sc_04",
        target: { kind: "board", memberShotIds: ["sh_12", "sh_13"] },
        mode: "video",
        retakeOf: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
        instruction: "Keep the bell reflection stable.",
      },
      {
        kind: "production-take-review",
        productionId: "saltlight",
        takeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
        review: { decision: "reject", shotId: "sh_12", citation: { sheet: "maren-kest", field: "appearance" } },
      },
      {
        kind: "production-take-trim",
        productionId: "saltlight",
        shotId: "sh_12",
        takeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
        trimInSec: 0.5,
      },
      { kind: "production-stage-playblast", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12" },
    ];
    for (const action of actions) {
      assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: [CHECK] }));
    }

    assert.throws(() => ModelWorldChatActionSchema.parse({
      ...actions[3],
      sourcePath: "C:\\private\\frame.png",
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-scene-command",
      productionId: "saltlight",
      sceneId: "sc_04",
      command: { kind: "replace-graph", graph: {} },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-take-review",
      productionId: "saltlight",
      takeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
      review: { decision: "reject", shotId: "sh_12" },
      checkReceiptIds: [CHECK],
    }));
  });

  it("admits every semantic routing operation and path-free delivery option", () => {
    const commands = [
      { operation: "set-start", sceneId: "sc_01" },
      { operation: "add-choice", choice: { id: "ch_wait", from: "sc_01", label: "Wait", to: "sc_02" } },
      { operation: "edit-choice", choiceId: "ch_wait", changes: { label: "Keep waiting" } },
      { operation: "remove-choice", choiceId: "ch_wait" },
      { operation: "set-ending", sceneId: "sc_02", title: "The quiet ending" },
      { operation: "clear-ending", sceneId: "sc_02" },
      { operation: "exclude-scene", sceneId: "sc_03", reason: "Alternate draft" },
      { operation: "include-scene", sceneId: "sc_03" },
      { operation: "add-group", group: { id: "grp_harbour", title: "Harbour", scenes: ["sc_01", "sc_02"] } },
      { operation: "edit-group", groupId: "grp_harbour", changes: { scenes: ["sc_02"] } },
      { operation: "remove-group", groupId: "grp_harbour" },
    ];
    for (const command of commands) {
      assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
        kind: "production-routing",
        productionId: "saltlight",
        command,
        checkReceiptIds: [CHECK],
      }));
    }

    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({
      kind: "production-cut-export",
      productionId: "saltlight",
      scope: { kind: "episode", episodeId: "ep_opening" },
      preset: "review-cut",
      subtitles: { trackId: "tr_subtitles", mode: "burn-in+sidecar", sidecar: "srt" },
      checkReceiptIds: [CHECK],
    }));
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-cut-export",
      productionId: "saltlight",
      scope: { kind: "production" },
      preset: "review-cut",
      destination: "C:\\private\\delivery.mp4",
      checkReceiptIds: [CHECK],
    }));
    // One chapter, in whole frames of the timeline (issue 3427). An empty or turned-round stretch
    // reaches the card's preparation, which refuses it in the export's words; nothing else gets in.
    const chapter = { kind: "production-cut-export", productionId: "saltlight", preset: "master", fitsInMb: 30, checkReceiptIds: [CHECK] };
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ ...chapter, scope: { kind: "range", startFrame: 6123, endFrame: 17900 } }));
    assert.doesNotThrow(() => ModelWorldChatActionSchema.parse({ ...chapter, scope: { kind: "range", startFrame: 900, endFrame: 900 } }));
    for (const scope of [{ kind: "range", startFrame: 0.5, endFrame: 10 }, { kind: "range", startFrame: -1, endFrame: 10 }, { kind: "range", startFrame: 0 },
      { kind: "range", startFrame: 0, endFrame: 10, episodeId: "ep_opening" }]) {
      assert.throws(() => ModelWorldChatActionSchema.parse({ ...chapter, scope }), JSON.stringify(scope));
    }
  });
});
