import assert from "node:assert/strict";
import { it } from "node:test";
import { sha256Hex, type ScreenSourceCitation } from "@arke-studio/contracts";
import { screenSourceChanges } from "../src/components/screen-source-notice.js";
import { FIXTURE_STATE } from "./fixture-state.js";

it("flags only changed or removed cited chapters, by saved prose, once per revision", () => {
  const story = structuredClone(FIXTURE_STATE.world!.productions[0]!);
  const now = `sha256:${sha256Hex("current")}`, old = `sha256:${sha256Hex("cited")}`;
  const first = { id: "first", order: 1, file: "01-first", title: "The quay", status: "drafted", bodyHash: now, version: 7 };
  story.chapters = [first, { ...first, id: "retired", retired: true }, { ...first, id: "unreadable", bodyHash: undefined }];
  const pins: ScreenSourceCitation[] = [
    { chapter: "first", hash: now, version: 2 },
    { chapter: "first", hash: old }, { chapter: "first", unit: "last-beat", hash: old },
    { chapter: "retired", hash: now }, { chapter: "unreadable", hash: old },
  ];
  assert.deepEqual(screenSourceChanges(story, pins).map(row => [row.pin.chapter, row.status]),
    [["first", "Source changed"], ["retired", "Source removed"], ["unreadable", "Source unavailable"]]);
  assert.deepEqual(screenSourceChanges(undefined, [pins[0]!]).map(row => row.status), ["Source removed"]);
});
