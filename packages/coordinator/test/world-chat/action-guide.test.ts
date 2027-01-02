import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ModelEditorRequestSchema, ModelWorldChatActionSchema, WORLD_CHAT_SHAPE_EXAMPLES, type WorldChatContext } from "@arke-studio/contracts";
import {
  ACTION_GUIDE_ENTRIES,
  actionGuideScopes,
  describeAction,
  renderActionGuide,
} from "../../src/world-chat/action-guide.js";
import { TARGET_READ_TOOL_NAMES, TARGET_READ_TOOLS } from "../../src/world-chat/target-tool-catalog.js";

/**
 * The actions the model is told it can prepare (SPEC-050 R-1..R-6, issue 1404).
 *
 * The guide used to be handwritten and covered four domains; about thirty actions that worked end
 * to end were never mentioned, so a person asking for them was told they could not be done. These
 * tests are the guard that a new action cannot ship untold, and that the model is never told it
 * may prepare something the coordinator cannot approve.
 */

const SCHEMA_KINDS = ModelWorldChatActionSchema.options.map(
  (option) => (option.shape.kind as { value: string }).value,
);
const HUGE = 10_000_000;

it("keeps short cast-action guidance in the production prompt even with a compact catalogue", () => {
  const { text } = renderActionGuide(["world", "production"], 1_000);
  assert.match(text, /one costume-cropped picture per person in the Reference lane, name each person, and leave keyframes empty/);
  assert.match(text, /one continuous shot with one action and a beat either side/);
  assert.match(text, /Name Local · H3 Reference Video when list_generation_routes shows it ready/);
});

it("ordinary Cut chat receives effect vocabulary and a scoped proposal example without selecting a form", () => {
  const entry = describeAction("production-effects-propose")!;
  assert.ok("example" in entry && entry.example?.kind === "production-effects-propose");
  assert.equal(entry.example.scope?.kind, "effects-only");
  assert.ok(entry.fields?.some(field => field.startsWith("scope?")));
  for (const budget of [HUGE, 1000]) {
    const guide = renderActionGuide(["world", "production"], budget, { kind: "cut", productionId: "saltlight" }).text;
    assert.match(guide, /ordinary chat/); assert.match(guide, /Otherwise include action.scope/);
    assert.match(guide, /Applied and discarded families are history/);
    assert.match(guide, /Prior releases or review grants never transfer/);
    assert.match(guide, /build-with-energy/);
    assert.doesNotMatch(guide, /Only prepare production-effects-propose when/);
  }
});

it("advertises every complete receipt enforced by whole-cut actions", () => {
  const entry = ACTION_GUIDE_ENTRIES.find(value => value.kind === "production-timeline-operation")!;
  assert.match(describeAction(entry.kind)?.readInstructions ?? "", /list_artifacts with productionId and the same ordered sceneIds/);
  assert.deepEqual(entry.reads, ["get_timeline", "list_scenes", "get_scene", "list_takes", "list_artifacts"]);
  assert.equal(ModelWorldChatActionSchema.safeParse({ kind: "production-timeline-operation", productionId: "saltlight",
    request: { operation: "transcribe", trackId: "tr_subtitles", language: "English" }, checkReceiptIds: ["check_01J8G0000000000000000000C1"] }).success, false);
});

it("advertises available audio actions, dependent cues, spine verbs and the human audition boundary", () => {
  for (const kind of ["production-audio-generation", "production-performance-command", "production-audio-cue", "production-audio-edit"]) {
    const entry = describeAction(kind)!;
    assert.ok("example" in entry && !("unavailable" in entry), kind);
  }
  const guide = renderActionGuide(["world", "production"], 1000, { kind: "cut", productionId: "saltlight" }).text;
  assert.match(guide, /source.actionRef/); assert.match(guide, /after containing it/);
  assert.match(guide, /sample rights and purge remain human/); assert.match(guide, /attach\/detach/);
});

// A film's room tones and effects were made by a script outside the Studio, because Arke was told
// to refuse every sound-effect request (issue 3409). The Bench still has no such mode.
it("tells Arke a film's sounds are production-audio-generation operation sound, and what it reads and leaves", () => {
  for (const budget of [HUGE, 1000]) {
    const guide = renderActionGuide(["world", "production"], budget, { kind: "cut", productionId: "saltlight" }).text;
    assert.match(guide, /no sound-effects\/SFX mode, and music never stands in for one: a film's sounds are production-audio-generation operation sound/);
    assert.match(guide, /a place's room tone \(cue ambience: two seamless loops, 30 s and 23 s, neither field\)/);
    assert.match(guide, /within the route's maxPromptChars/);
    assert.match(guide, /its completed card's results are artifact ids for production-audio-cue source \{kind:"artifact"\} or lay-room/);
    assert.doesNotMatch(guide, /Refuse sound effects/);
  }
  // A world thread cannot prepare it, and is told where it is made.
  assert.match(renderActionGuide(["world"], HUGE).text, /a film's sounds are production-audio-generation operation sound, from its production's chat/);
  // Its operations share no read, so the kind names none and says each operation's.
  const entry = describeAction("production-audio-generation")!;
  assert.deepEqual(entry.reads, []);
  assert.equal(entry.readInstructions, "By operation: sound reads only list_generation_routes; dub reads get_scene_sound; the others read list_scenes, list_sheets and list_voices.");
  assert.match(renderActionGuide(["world", "production"], HUGE).text, /- production-audio-generation · generation · by operation, below\n/);
  assert.ok("fields" in entry && entry.fields!.some(field => /sound \{operation: "sound", cue: "sound" \| "ambience"/.test(field)));
  assert.match(describeAction("bench-generation")!.description, /a film's sound is production-audio-generation operation sound/);
});

it("tells Arke how a spine is created, how markers are named and when they can follow (issue 3081)", () => {
  const entry = describeAction("audio-spine-command")!;
  assert.match(entry.description, /create \{trackArtifactId\} with baseRevision null/);
  assert.match(entry.description, /mk_ and a 26-character ULID/);
  // Chained in one turn since issue 3103; before it, they had to wait for a later turn.
  assert.match(entry.description, /chain with after, each naming the revision the card before it leaves: a create leaves 1/);
  for (const budget of [HUGE, 1000]) {
    const guide = renderActionGuide(["world", "production"], budget, { kind: "cut", productionId: "saltlight" }).text;
    assert.match(guide, /The first master is create with baseRevision null/);
    assert.match(guide, /may follow in the same turn as cards chained with after/);
  }
});

/**
 * What a reply may say about a change (issue 3137). Asked to drop two scenes' shots, Arke replied
 * "I've dropped the intro and verse 1 shots we'd drafted" with no card in the turn, and the shots
 * were still there. Nothing after the turn can tell a false reply from a true one, so the wording
 * is the fix and these assertions are what keeps it.
 */
describe("what a reply may say about a change (issue 3137)", () => {
  const scene = { kind: "scene", productionId: "saltlight", sceneId: "sc_04" } as WorldChatContext;
  const threads: readonly (WorldChatContext | undefined)[] = [
    undefined, { kind: "world" }, { kind: "production", productionId: "saltlight" }, scene, { kind: "cut", productionId: "saltlight" },
  ];
  const guides = threads.flatMap(context => [HUGE, 1000].map(budget => renderActionGuide(actionGuideScopes(context), budget, context).text));

  it("a change exists only as a card, and a card only for what the result carries", () => {
    for (const guide of guides) {
      assert.match(guide, /a change to the world or a production exists only as a card, and this turn prepares/);
      assert.match(guide, /A card that costs or takes something away waits for their approval; any other may be applied as your answer ends/);
      assert.match(guide, /this turn prepares a card only for what this result carries in actions, candidateOperations, bibleEdits, sceneEdits or editorRequests/);
      assert.match(guide, /Check what the result carries before writing reply/);
    }
  });

  it("a change the result carries is said as what it changes, never as done, and approval only where it is asked for", () => {
    for (const guide of guides) {
      assert.match(guide, /So reply says what changes: "This renames scene 2", never "I've renamed scene 2"/);
      assert.match(guide, /A change of yours has been made only when its card is recorded as completed under Recorded action outcomes/);
    }
  });

  it("a change asked for and not carried is said as not done, with why", () => {
    for (const guide of guides) {
      assert.match(guide, /A change they asked for that the result does not carry is not done: say so plainly in reply, and why/);
    }
  });

  it("names every list of the result that carries a change", () => {
    // A group only says which candidates land together, so it is no change of its own.
    const lists = Object.keys(WORLD_CHAT_SHAPE_EXAMPLES.turnResult).filter(key => key !== "reply" && key !== "groupOperations");
    assert.deepEqual(lists.sort(), ["actions", "bibleEdits", "candidateOperations", "editorRequests", "sceneEdits"]);
    const said = guides[0]!.split("\n").find(line => line.startsWith("What reply may say about a change"))!;
    for (const list of lists) assert.ok(said.includes(list), `${list} is named`);
  });

  it("is said before the reads and the kinds, and not at all where nothing can be prepared", () => {
    for (const guide of guides) {
      const at = guide.indexOf("What reply may say about a change");
      assert.ok(at > 0 && at < guide.indexOf("Before drafting a change") && at < guide.indexOf("\n- "));
    }
    assert.equal(renderActionGuide(actionGuideScopes({ kind: "production-setup" } as WorldChatContext), HUGE).text, "");
  });
});

// Arke cannot hear the song, and asked the author where each verse and chorus starts (issue 3099).
it("tells Arke to read the song's sections rather than ask the person to time it", () => {
  const read = TARGET_READ_TOOLS.find(tool => tool.name === "get_spine")!;
  assert.match(read.description, /spine-song row gives the song's length, its tempo where it keeps one, and its sections/);
  assert.match(read.description, /Proposed starts are boundaries without names and are not on the spine/);
  for (const budget of [HUGE, 1000]) {
    const guide = renderActionGuide(["world", "production"], budget, { kind: "cut", productionId: "saltlight" }).text;
    assert.match(guide, /Never ask the person to time the song: get_spine's spine-song row gives its length, its tempo and its sections/);
    assert.match(guide, /say they are proposed, call them Section 1, Section 2 unless the person or the lyrics name them/);
  }
});

// Direct editor commands include human-only effect/protection operations. The model guide
// must follow the narrower request schema rather than advertise those commands (SPEC-053 R-36).
it("names only generic editor request commands in full and compact guides and states the effect review boundary", () => {
  const allowed = ModelEditorRequestSchema.shape.commands.element.options.map(option => option.shape.kind.value);
  for (const budget of [HUGE, 1000]) {
    const text = renderActionGuide(["world", "production"], budget).text;
    const vocabulary = text.split("\n").find(line => line.startsWith("Timeline command vocabulary: "))!;
    const advertised = [...vocabulary.matchAll(/(?:Timeline command vocabulary: | \| )([a-z-]+) \(/g)].map(match => match[1]);
    assert.deepEqual(advertised, allowed);
    assert.match(text, /detach-audio is excluded from editorRequests/);
    assert.match(text, /procedural effects and protection require their dedicated reviewed-version flow/);
    assert.match(text, /generic editorRequests cannot change effect tracks/);
    assert.match(text, /Generic Accept cannot apply effects or release protection/);
    assert.match(text, /set-performance-source \(clipId, sourceClipId\)/);
    assert.match(text, /import-cues \(trackId, cues, replace, provenance\)/);
  }
});

it("tells Arke how to propose a title in both guides: one typeface id, the look's bounds, Capitals, the named places and text-set (SPEC-065 R-35)", () => {
  for (const budget of [HUGE, 1000]) {
    const text = renderActionGuide(["world", "production"], budget).text;
    for (const said of ["text-set (clipIds, text, look)", "typeface is one id: geist regular, bold;", "size 0.01 to 0.4 of the frame's height",
      "capitals true draws upper case", "Lower third x 0.5, y 0.75, center", "only eb-garamond draws ẹ, ọ and ṣ"]) {
      assert.ok(text.includes(said), `${budget}: ${said}`);
    }
  }
});

function namedKinds(text: string): string[] {
  return [...text.matchAll(/^- ([a-z-]+) ·/gm)].map((match) => match[1]!);
}

describe("the action guide", () => {
  it("puts read prerequisites before drafting in full and compact guides (#1911)", () => {
    for (const budget of [HUGE, 1_000]) {
      const text = renderActionGuide(["world", "production"], budget).text;
      assert.match(text, /Before drafting a change, obtain all of its required reads/);
      assert.match(text, /Prop authoring needs both list_references and list_sheets/);
      assert.match(text, /include draws also need list_sheets and list_canon/);
      assert.match(text, /Cite only reads required or actually relied on by that action/);
      assert.match(text, /production-chapter-order needs only the final list_chapters receipt for that production/);
    }
    assert.deepEqual(describeAction("prop-authoring")?.reads, ["list_references", "list_sheets"]);
  });

  // Told only "list_references", Arke began a library of 1,315 rows and put up none of its five
  // looks and nine place pictures (issue 3295, SPEC-041 R-121). The narrow read is named where each
  // kit action is.
  it("names one kit's read for every action on that kit alone, and for no other", () => {
    const kitKinds = ["reference-generation", "reference-import", "reference-result-use", "reference-review",
      "reference-change", "reference-tile-lock", "reference-compile", "reference-style"];
    for (const kind of kitKinds) {
      assert.match(describeAction(kind)?.readInstructions ?? "", /Read list_references with sheetId set to .+ the whole library is not needed/, kind);
    }
    assert.match(describeAction("reference-review")!.readInstructions!, /the take's sheet/);
    assert.match(describeAction("reference-generation")!.readInstructions!, /identityReferenceIds name another sheet's takes needs the whole list_references/);
    for (const kind of ["image-generation", "reference-image-import", "reference-image-discard", "build-item-run", "prop-authoring"]) {
      assert.doesNotMatch(describeAction(kind)?.readInstructions ?? "", /sheetId/, kind);
    }
    const full = renderActionGuide(["world"], HUGE).text;
    const entry = full.slice(full.indexOf("- reference-generation ·")).split(/\n(?=- )/)[0]!;
    assert.match(entry, /Read list_references with sheetId set to this action's sheetId/);
    for (const budget of [HUGE, 1_000]) {
      assert.match(renderActionGuide(["world", "production"], budget).text,
        /An action on one character's or location's kit \(a look, a location view, .+\) reads list_references with that sheetId and detail brief, not the whole library/);
    }
    const tool = TARGET_READ_TOOLS.find(one => one.name === "list_references")!;
    assert.ok("sheetId" in tool.inputSchema.properties);
    assert.match(tool.description, /sheetId reads only that character's or location's kit.+copyable view_image source \(viewImage\)/);
  });

  // A kit of 401 entries could not be read in a turn, so Arke put up no look (issue 3464). Every
  // kit card is told the brief read, which is fenced as the whole one, and a look's entry says what
  // the look is drawn from and what its two modes keep.
  it("tells every kit card the brief kit read, and a look what it is drawn from", () => {
    for (const kind of ["reference-generation", "reference-import", "reference-result-use", "reference-review", "reference-change", "reference-tile-lock", "reference-compile", "reference-style"]) {
      assert.match(describeAction(kind)!.readInstructions!, /Read list_references with sheetId set to .+ and detail brief, to its last page/, kind);
    }
    assert.match(describeAction("reference-generation")!.readInstructions!, /A look or view naming another kit's picture reads that kit too/);
    const look = describeAction("reference-generation")!.description;
    assert.match(look, /A look is drawn from the main photo \(the face\), then the body reference \(the figure\) if the model has room; stay-close keeps both, push-it pushes the styling, keeping the face/);
    assert.match(look, /A look or location view may name references: up to 4 more pictures/);
    const detail = (TARGET_READ_TOOLS.find(one => one.name === "list_references")!.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>)["detail"]!;
    assert.deepEqual(detail.enum, ["brief"]);
    assert.match(detail.description!, /fenced exactly as the whole read, so any kit card may cite it/);
  });

  // Told only "list_takes", Arke began the production's 805 rows, reached 380 and put up no video
  // card (issue 3380, SPEC-041 R-132). The scene's read is named where each card on one scene is.
  it("names one scene's takes read for every card on that scene, and one shot's where it covers the card", () => {
    for (const kind of ["production-take-generation", "production-take-import", "production-take-file", "production-shot-frame-clear",
      "production-frame-run-start", "production-scene-dispatch"]) {
      assert.match(describeAction(kind)?.readInstructions ?? "", /Read list_takes with this action's sceneId .+ so the production's whole take list is not needed/, kind);
    }
    assert.match(describeAction("production-take-generation")!.readInstructions!, /A shot target may read list_takes with that shotId instead; a board needs its scene's/);
    for (const kind of ["production-take-import", "production-shot-frame-clear"]) {
      assert.match(describeAction(kind)!.readInstructions!, /So does list_takes with this action's shotId/, kind);
    }
    for (const kind of ["production-take-file", "production-frame-run-start", "production-scene-dispatch"]) {
      assert.doesNotMatch(describeAction(kind)!.readInstructions!, /shotId/, kind);
    }
    // A review and a trim name no scene: they are told the scene that holds the shot.
    const review = describeAction("production-take-review")!.readInstructions!;
    assert.match(review, /Read list_takes with sceneId set to the scene that holds the review's shot/);
    assert.match(review, /A rejection, or a still's acceptance, may read list_takes with that shotId instead; accepting a clip needs the scene's/);
    assert.match(review, /A review for a shot the take was not made for needs the whole list_takes, as does accepting a clip for a shot whose id two scenes share/);
    assert.match(describeAction("production-take-trim")!.readInstructions!, /Read list_takes with this action's shotId, or with sceneId set to the scene that holds the shot/);
    for (const kind of ["production-board-compile", "production-board-export", "production-timeline-operation", "production-interactive-export", "production-audio-cue"]) {
      assert.doesNotMatch(describeAction(kind)?.readInstructions ?? "", /list_takes/, kind);
    }
    for (const budget of [HUGE, 1_000]) {
      const text = renderActionGuide(["world", "production"], budget).text;
      assert.match(text, /A card on one scene's shots \(.+\) reads list_takes with that sceneId, not the whole production/);
      assert.match(text, /A take review reads list_takes with the sceneId of the scene that holds its shot, or with the shotId for a rejection or a still's acceptance; a trim reads it with its shotId/);
    }
    const tool = TARGET_READ_TOOLS.find(one => one.name === "list_takes")!;
    assert.ok("sceneId" in tool.inputSchema.properties && "shotId" in tool.inputSchema.properties);
    assert.match(tool.description, /Give sceneId for one scene's takes.+without the whole production/);
  });

  // Put up unchained, every accept after a turn's first cited a read that accept changed, and a
  // scene of seventeen boards took seventeen turns (issue 3417).
  it("tells Arke to chain a turn's reviews, and a trim after the accept that selects its take", () => {
    const chain = /Several reviews in one turn: give each a ref and after the one before it, so each is checked against the choices those leave; unchained, all but the first go stale/;
    assert.match(describeAction("production-take-review")!.readInstructions!, chain);
    assert.match(describeAction("production-take-trim")!.readInstructions!, /It may chain after the accept selecting its take/);
    for (const guide of [renderActionGuide(["world", "production"], HUGE),
      renderActionGuide(["world", "production"], HUGE, { kind: "takes", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12" })]) {
      const entry = guide.text.slice(guide.text.indexOf("- production-take-review ·")).split(/\n(?=- )/)[0]!;
      assert.match(entry, chain, guide.mode);
    }
  });
  it("names every model action kind, and only those, in the full production-scope guide", () => {
    const named = namedKinds(renderActionGuide(["world", "production"], HUGE).text);
    assert.deepEqual([...named].sort(), [...SCHEMA_KINDS].sort());
  });

  it("names every kind in the collapsed guide too, so running short of room never hides one", () => {
    const guide = renderActionGuide(["world", "production"], 1_000);
    assert.equal(guide.mode, "compact");
    assert.deepEqual([...namedKinds(guide.text)].sort(), [...SCHEMA_KINDS].sort());
    assert.match(guide.text, /describe_action/, "and says how to get the fields back");
  });

  it("gives an available kind its fields and an example that the schema accepts", () => {
    for (const entry of ACTION_GUIDE_ENTRIES.filter((one) => one.unavailable === null)) {
      assert.ok(entry.description.length > 0, `${entry.kind} says what it does`);
      assert.ok(entry.fields.length > 0 || entry.kind === "world-archive" || entry.kind === "world-export", `${entry.kind} lists its fields`);
      assert.ok(!entry.fields.some((field) => field.startsWith("checkReceiptIds")), "the shared field is said once, not per entry");
      assert.equal(ModelWorldChatActionSchema.safeParse(entry.example).success, true, `${entry.kind} example parses`);
      assert.equal(entry.example.kind, entry.kind);
    }
  });

  it("names only real read tools", () => {
    const tools = new Set<string>(TARGET_READ_TOOL_NAMES);
    for (const entry of ACTION_GUIDE_ENTRIES) {
      for (const read of entry.reads) assert.ok(tools.has(read), `${entry.kind} names ${read}`);
    }
  });

  it("marks a kind whose approval is blocked as unavailable and gives it no example to copy", () => {
    const blocked = ACTION_GUIDE_ENTRIES.filter((entry) => entry.unavailable !== null).map((entry) => entry.kind);
    // Today these become cards nobody can approve (SPEC-050 G-3); the guide must not invite them.
    assert.ok(!blocked.includes("reference-generation"));
    assert.ok(!blocked.includes("image-generation"));
    assert.ok(!blocked.includes("build-item-run"));
    assert.ok(blocked.includes("voice-audition"));
    const text = renderActionGuide(["world"], HUGE).text;
    const entry = text.slice(text.indexOf("- voice-audition ·"), text.indexOf("\n- ", text.indexOf("- voice-audition ·") + 1));
    assert.match(entry, /Unavailable: .+ Do not prepare it/);
    assert.doesNotMatch(entry, /example:/);
  });

  it("tells a world thread world actions, a production thread both, and production setup none", () => {
    const world = namedKinds(renderActionGuide(actionGuideScopes({ kind: "world" }), HUGE).text);
    assert.ok(world.includes("canon"));
    assert.ok(world.includes("production-create"), "creating a production is a world act");
    assert.ok(!world.includes("production-scene-command"));
    assert.ok(!world.includes("production-place-plan"));
    assert.ok(!world.includes("voice-clip-review"), "a shot's voice take belongs to a production");

    const scene = { kind: "scene", productionId: "saltlight", sceneId: "sc_04" } as WorldChatContext;
    const both = namedKinds(renderActionGuide(actionGuideScopes(scene), HUGE).text);
    assert.ok(both.includes("canon") && both.includes("production-scene-command"));

    const setup = { kind: "production-setup" } as WorldChatContext;
    assert.deepEqual(renderActionGuide(actionGuideScopes(setup), HUGE), { text: "", mode: "none" });
  });

  it("stays whole on a large window and collapses on a small local one", () => {
    // 200k-token and 32k-token windows, through the same budget the turn uses.
    assert.equal(renderActionGuide(["world", "production"], 595_000).mode, "full");
    assert.equal(renderActionGuide(["world", "production"], 70_000).mode, "compact");
  });

  it("shows the scene command choices once for single and batched edits (#3818)", () => {
    const guide = renderActionGuide(["world", "production"], HUGE).text;
    assert.equal(guide.match(/split-script-block \{kind: "split-script-block", blockId: string, firstLine: string\}/g)?.length, 1);
    assert.match(guide, /commands\?: array<command>/);
    assert.equal(guide.match(/join-script-blocks \{kind: "join-script-blocks", blockId: string, nextBlockId: string\}/g)?.length, 1);
    const detail = describeAction("production-scene-command")!;
    assert.ok("fields" in detail && detail.fields.filter(field => field.includes("split-script-block")).length === 2);
  });
});

describe("describe_action", () => {
  it("returns an entry's fields and example", () => {
    const described = describeAction("artifact-import");
    assert.ok(described && "example" in described);
    assert.equal(described.card, "host-action");
    assert.deepEqual(described.reads, ["list_artifacts"]);
  });

  it("returns the refusal, not a payload, for an unavailable kind", () => {
    const described = describeAction("voice-audition");
    assert.ok(described && "unavailable" in described);
    assert.ok(!("example" in described));
  });

  it("knows nothing about a kind the schema does not take", () => {
    assert.equal(describeAction("delete-everything"), null);
    assert.equal(describeAction("world-chat-canon"), null, "the prepared kind is not what the model sends");
  });
});

it("details only the thread's prioritised kinds and keeps the rest discoverable (#2802)", () => {
  const production = renderActionGuide(["world", "production"], HUGE, { kind: "production", productionId: "saltlight" });
  const scene = renderActionGuide(["world", "production"], HUGE, { kind: "scene", productionId: "saltlight", sceneId: "sc_test" });
  assert.equal(production.mode, "focused"); assert.equal(scene.mode, "focused");
  assert.deepEqual(namedKinds(production.text).sort(), [...SCHEMA_KINDS].sort());
  assert.match(production.text, /call describe_action for its full requirements/);
  const entry = (text: string, kind: string) => text.slice(text.indexOf(`- ${kind} ·`)).split(/\n(?=- )/)[0]!;
  assert.match(entry(production.text, "production-episode"), /fields:.*\n  example:/);
  assert.doesNotMatch(entry(production.text, "production-scene-command"), /fields:|example:/);
  assert.match(entry(scene.text, "production-scene-command"), /fields:.*\n  example:/);
  assert.match(entry(scene.text, "production-place-plan"), /get_place_plan/);
  const plan = describeAction("production-place-plan")!;
  assert.deepEqual(plan.reads, ["get_place_plan"]);
  assert.match(plan.readInstructions!, /position's number/);
  assert.doesNotMatch(entry(scene.text, "production-episode"), /fields:|example:/);
  assert.ok(production.text.length < renderActionGuide(["world", "production"], HUGE).text.length / 2);
  assert.equal(renderActionGuide(["world", "production"], 1000, { kind: "production", productionId: "saltlight" }).mode, "compact");
  for (const refused of ACTION_GUIDE_ENTRIES.filter(item => item.unavailable !== null)) assert.ok(production.text.includes(refused.unavailable!));
});

it("tells Arke a shot says how it is played, on the fields a scene command takes (issue 3449)", () => {
  const entry = describeAction("production-scene-command")!;
  assert.match(entry.description, /A shot's performance says how its people play it: what each wants in the beat, what they feel and how it changes, what the body does on which words/);
  assert.match(entry.description, /Every shot with a person in it has one; clear \["performance"\] removes it/);
  assert.ok("fields" in entry);
  const fields = entry.fields.join("\n");
  // On a new shot and on an edit, and clearable as its other optional words are.
  assert.equal(fields.match(/intent: string\?, performance: string\?, beats:/g)?.length, 2, "insert-shot's shot and edit-shot's change");
  assert.match(fields, /clear: array<[^>]*"intent" \| "performance" \| "beats"/);
});

it("names each alternative of a field once (issue 3449)", () => {
  // A shot named by its id or by another card's ref is two strings, and read "string | string" at every
  // shot target: words that said nothing, in a guide two characters under its share of a large window.
  for (const entry of ACTION_GUIDE_ENTRIES) {
    for (const field of entry.fields) {
      assert.doesNotMatch(field, /\b(string|number|boolean|object) \| \1\b/, `${entry.kind}: ${field.slice(0, 80)}`);
    }
  }
  const scene = describeAction("production-scene-command")!;
  assert.ok("fields" in scene);
  assert.match(scene.fields.join("\n"), /move-shot \{kind: "move-shot", shotId: string, to: object\}/);
});

it("tells Arke where a new shot can go and how several go in order on one card (issue 3084)", () => {
  const entry = describeAction("production-scene-command")!;
  assert.match(entry.description, /\{"atStart":true\}, \{"after":shotId\} or \{"before":shotId\}, nothing else: there is no end or index/);
  assert.match(entry.description, /one production-scene-command per new shot on the same scene, each with its own ref and no after/);
  assert.match(entry.description, /each next at \{"after":"ref:<previous ref>"\}/);
  assert.ok("example" in entry && entry.example?.kind === "production-scene-command" && entry.example.command?.kind === "insert-shot");
});
