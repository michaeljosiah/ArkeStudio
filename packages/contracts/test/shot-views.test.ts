import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  boardViewLines,
  shotViewChoice,
  shotViewLabel,
  shotViewRefusal,
  staleShotViews,
  viewPicturesOf,
  type ReferenceKit,
  type Scene,
  type Sheet,
  type Shot,
} from "../src/index.js";

/**
 * Which view of its place a shot names (issue 3367), read against the place's kit: what rides,
 * what the cards say, and when the choice has gone stale.
 */

const SHEETS = [
  { id: "kitchen", type: "location", name: "Kitchen", version: 1, sections: [] },
  { id: "gate", type: "location", name: "Gate", version: 1, sections: [] },
  { id: "ife", type: "character", name: "Ife", version: 1, sections: [] },
] as unknown as Sheet[];

const view = (id: string, name: string, status: "active" | "superseded" = "active") => ({
  id, name, file: `takes/${id}/view.png`, sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 1, artDirectionVersion: 1,
  acceptedAt: "2026-11-01T12:00:00.000Z", status,
});
// As accepting a view leaves a kit: the views, and the labelled sheet built from the active ones.
const KITCHEN: ReferenceKit = {
  sheetId: "kitchen",
  tiles: [],
  compilations: [{ file: "location-sheet.png", format: "location-sheet", sheetVersion: 1, tiles: ["takes/lv_door/view.png", "takes/lv_hob/view.png"], compiledAt: "2026-11-01T12:00:00.000Z", source: "local", accepted: true }],
  locationViews: [view("lv_door", "From the doorway"), view("lv_hob", "From the hob"), view("lv_old", "Old hob", "superseded")],
  establishingViewId: "lv_door",
};

const shot = (number: number, description: string, extra: Partial<Shot> = {}): Shot => ({ id: `sh_${number}`, number, title: `Shot ${number}`, description, durationSec: 4, ...extra });
const scene = (shots: Shot[]): Scene => ({ id: "sc_3", number: 3, slug: "midnight-kitchen", title: "Midnight kitchen", status: "draft", version: 1, inherits: { location: "kitchen" }, shots });

describe("a shot's view of its place (issue 3367)", () => {
  it("names an active view of a place the shot is set in or cites, and nothing else", () => {
    const set = shot(1, "@ife at the hob.", { view: { location: "kitchen", viewId: "lv_hob" } });
    const choice = shotViewChoice(scene([set]), set, SHEETS, [KITCHEN]);
    assert.equal(choice?.view?.id, "lv_hob", "the scene's place, for a shot that cites none");
    assert.equal(shotViewLabel(choice!), "View: From the hob");
    // A shot at the gate is not in the kitchen, so its kitchen view names nothing it sends.
    const elsewhere = shot(2, "@ife at the @gate.", { view: { location: "kitchen", viewId: "lv_hob" } });
    assert.equal(shotViewChoice(scene([elsewhere]), elsewhere, SHEETS, [KITCHEN]), undefined);
    // A person is no place.
    const person = shot(3, "@ife waits.", { view: { location: "ife", viewId: "lv_hob" } });
    assert.equal(shotViewChoice(scene([person]), person, SHEETS, [KITCHEN]), undefined);
  });

  it("says a replaced or missing view is stale, by name, rather than reading it as another", () => {
    const replaced = shot(4, "@ife turns.", { view: { location: "kitchen", viewId: "lv_old" } });
    const gone = shot(5, "@ife turns.", { view: { location: "kitchen", viewId: "lv_nowhere" } });
    const record = scene([replaced, gone]);
    assert.equal(shotViewLabel(shotViewChoice(record, replaced, SHEETS, [KITCHEN])!), "View: Old hob · replaced");
    assert.equal(shotViewLabel(shotViewChoice(record, gone, SHEETS, [KITCHEN])!), "View missing");
    const stale = staleShotViews(record, [replaced, gone], SHEETS, [KITCHEN]);
    assert.deepEqual(stale.map(shotViewRefusal), [
      'shot 4\'s view "Old hob" of Kitchen was replaced · choose its view again',
      "shot 5 names a view Kitchen no longer has · choose its view again",
    ]);
  });

  it("sends one picture a side of the room, in the order the shots first face it", () => {
    const shots = [
      shot(1, "@ife at the door.", { view: { location: "kitchen", viewId: "lv_hob" } }),
      shot(2, "@ife at the door."),
      shot(3, "@ife back at the hob.", { view: { location: "kitchen", viewId: "lv_hob" } }),
    ];
    const pictures = viewPicturesOf({ sheet: SHEETS[0]!, kit: KITCHEN, scene: scene(shots), shots, sheets: SHEETS, kits: [KITCHEN], scope: { sceneId: "sc_3" }, capability: "video" });
    assert.deepEqual(pictures.map((picture) => [picture.decision.file, picture.decision.view?.name, picture.named, picture.shotIds]), [
      ["references/kitchen/takes/lv_hob/view.png", "From the hob", true, ["sh_1", "sh_3"]],
      // The shot that names none keeps the place's own picture, named for what it is.
      ["references/kitchen/takes/lv_door/view.png", "From the doorway", false, ["sh_2"]],
    ]);
    // Nobody names a view: the one picture it always was, unlabelled.
    const plain = viewPicturesOf({ sheet: SHEETS[0]!, kit: KITCHEN, scene: scene([shots[1]!]), shots: [shots[1]!], sheets: SHEETS, kits: [KITCHEN], scope: { sceneId: "sc_3" }, capability: "video" });
    assert.deepEqual(plain.map((picture) => [picture.decision.file, picture.decision.view, picture.named]), [["references/kitchen/takes/lv_door/view.png", undefined, false]]);
  });

  it("gives the board card a line a view, and one for a stale choice", () => {
    const shots = [
      shot(12, "@ife from the doorway."),
      shot(13, "@ife at the hob.", { view: { location: "kitchen", viewId: "lv_hob" } }),
      shot(14, "@ife at the doorway again."),
      shot(15, "@ife turns.", { view: { location: "kitchen", viewId: "lv_old" } }),
    ];
    assert.deepEqual(boardViewLines({ scene: scene(shots), shots, sheets: SHEETS, kits: [KITCHEN] }), [
      { text: "View: From the doorway · shots 12, 14", stale: false },
      { text: "View: From the hob · shot 13", stale: false },
      { text: "View: Old hob · replaced · shot 15", stale: true },
    ]);
    assert.deepEqual(boardViewLines({ scene: scene([shots[0]!]), shots: [shots[0]!], sheets: SHEETS, kits: [KITCHEN] }), [], "a board with no view says nothing new");
  });
});
