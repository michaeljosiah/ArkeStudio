import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentPassSegments, segmentCutOf, segmentPlanEdges, type Take } from "../src/index.js";

/* A board's segments, cut where its picture cuts and cut again (issue 3410). */

const base: Omit<Take, "id" | "coversShots"> = {
  kind: "clip", provider: "higgsfield", model: "wan-3.0", provenance: { canonRevision: 1, sheets: {} }, references: [], params: {},
  cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: "2026-12-01T11:00:00.000Z",
};
const id = (n: number) => `tk_01M8B0ARD${String(n).padStart(17, "0")}`;
const pass: Take = { ...base, id: id(1), coversShots: ["sh_1", "sh_2", "sh_3"], media: "clip.mp4" };
const segment = (n: number, shotId: string, inSec: number, outSec: number, params: Record<string, unknown> = {}): Take =>
  ({ ...base, id: id(n), coversShots: [shotId], params, segment: { passTakeId: pass.id, inSec, outSec } });

describe("a board's segments (issue 3410)", () => {
  it("reads what a segment says of its cut, and more than it knows of without losing the rest", () => {
    const cut = { planned: { inSec: 4, outSec: 9 }, in: "cut", out: "plan", replaces: id(2) };
    assert.deepEqual(segmentCutOf(segment(5, "sh_2", 5.13, 9, { segmentCut: cut })), cut);
    // A later build's words for an edge, or of the cut, leave which segment it replaced readable.
    const later = segmentCutOf(segment(5, "sh_2", 5.13, 9, { segmentCut: { ...cut, in: "dissolve", by: "eye" } }));
    assert.deepEqual([later?.planned, later?.in, later?.out, later?.replaces], [{ inSec: 4, outSec: 9 }, undefined, "plan", id(2)]);
    assert.equal(later !== null && "by" in later, false);
    assert.equal(segmentCutOf(segment(5, "sh_2", 5.13, 9)), null, "cut before it was recorded");
    assert.equal(segmentCutOf(pass), null, "a pass is no segment");
  });

  it("is cut now at the segments no later cut replaced, shot by shot", () => {
    const first = segment(2, "sh_1", 0, 4), second = segment(3, "sh_2", 4, 9), third = segment(4, "sh_3", 9, 13);
    const recut = segment(5, "sh_2", 5.13, 9, { segmentCut: { planned: { inSec: 4, outSec: 9 }, in: "cut", out: "plan", replaces: second.id } });
    // A record naming another shot's segment retires nothing.
    const stray = segment(6, "sh_3", 9, 13, { segmentCut: { planned: { inSec: 9, outSec: 13 }, replaces: first.id } });
    const now = currentPassSegments([pass, first, second, third, recut, stray], pass.id);
    assert.deepEqual([...now.entries()].map(([shotId, takes]) => [shotId, takes.map((take) => take.id)]),
      [["sh_1", [first.id]], ["sh_3", [third.id, stray.id]], ["sh_2", [recut.id]]]);
  });

  it("says which edges sit on the plan: as recorded, every inner edge of a segment cut before, and none of an imported clip cut at its cuts", () => {
    const takes = [pass];
    assert.deepEqual(segmentPlanEdges(takes, segment(5, "sh_2", 5.13, 9, { segmentCut: { planned: { inSec: 4, outSec: 9 }, in: "cut", out: "plan" } })), { start: false, end: true });
    assert.deepEqual(segmentPlanEdges(takes, segment(2, "sh_1", 0, 4)), { start: false, end: true }, "the first shot starts where the clip does");
    assert.deepEqual(segmentPlanEdges(takes, segment(3, "sh_2", 4, 9)), { start: true, end: true });
    assert.deepEqual(segmentPlanEdges(takes, segment(4, "sh_3", 9, 13)), { start: true, end: false });
    assert.deepEqual(segmentPlanEdges(takes, segment(3, "sh_2", 4, 9, { segmentsFrom: "cuts" })), { start: false, end: false });
    assert.deepEqual(segmentPlanEdges(takes, segment(3, "sh_2", 4, 9, { segmentsFrom: "plan" })), { start: true, end: true });
    assert.deepEqual(segmentPlanEdges([], segment(3, "sh_2", 4, 9)), { start: false, end: false }, "no board to read it against");
  });
});
