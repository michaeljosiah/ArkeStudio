import { it } from "node:test";
import assert from "node:assert/strict";
import {
  compareReturnWords, previewReturnSlot, returnCueSlip, returnLineGaps, returnWindows, topviewFrame,
  type ReturnSlot, type TakeDialogueCue,
} from "../src/index.js";

function slot(clipId: string, takeStart: number, takeEnd: number, sceneStart: number, from = takeStart, to = takeEnd): ReturnSlot {
  return { clipId, shotId: "sh_" + clipId, takeStart, takeEnd, sceneStart,
    startFrame: 300 + sceneStart, endFrame: 300 + sceneStart + takeEnd - takeStart,
    picture: clipId + ".png", segmentId: "tk_" + clipId,
    filed: { inSec: from / 24, outSec: to / 24, cut: { planned: { inSec: takeStart / 24, outSec: takeEnd / 24 },
      in: "cut", out: "cut" } } };
}
const scan = (frames: number, ...cuts: number[]) => ({ durationSec: frames / 24, cuts: cuts.map(at => at / 24) });
const guide = (startFrame: number, text = "Wait"): TakeDialogueCue => ({
  performanceId: "reading", speaker: "Ife", text, startFrame, endFrame: startFrame + 12, wholeReading: true,
});
const word = (frame: number, text = "Wait") => ({ frame, endFrame: frame + 6, text, probability: .95 });

it("maps a repeated setup to its own scene slot and holds a short neighbour without rippling it", () => {
  const slots = [slot("12", 0, 48, 0, 0, 24), slot("14", 48, 96, 120, 24, 96)];
  const before = structuredClone(slots);
  const { windows, reason } = returnWindows(slots, scan(108, 24), 24, 108 / 24);
  assert.equal(reason, null);
  assert.equal(windows[0]!.missing, 24);
  assert.equal(windows[0]!.suggestedIn, null);
  assert.equal(previewReturnSlot(windows[0]!, 0), null);
  const second = windows[1]!;
  assert.equal(second.suggestedIn, 48);
  const slipped = previewReturnSlot(second, 24)!;
  assert.deepEqual(topviewFrame([slipped], 24), { shotId: "sh_14", sceneFrame: 120, picture: "14.png" });
  assert.equal(topviewFrame([slipped], 71)?.sceneFrame, 167);
  assert.equal(topviewFrame([slipped], 72), null);
  assert.equal(previewReturnSlot(second, 23), null);
  assert.equal(previewReturnSlot(second, 24.25), null);
  assert.equal(previewReturnSlot(second, 61), null);
  assert.equal(previewReturnSlot(second, 60)?.takeEnd, 108);
  assert.deepEqual(slots, before);
});

it("does not stretch a partial frame, cross an unmatched cut or trust inconsistent segment evidence", () => {
  const pair = [slot("1", 0, 48, 0), slot("2", 48, 96, 48)];
  const windows = returnWindows(pair, scan(100, 30.75, 48, 95.75), 24, 100 / 24).windows;
  assert.deepEqual(windows.map(item => item.missing), [18, 1]);
  const single = [slot("1", 0, 48, 0)];
  assert.equal(returnWindows(single, scan(47.9), 24, 47.9 / 24).windows[0]!.missing, 1);
  assert.equal(returnWindows(pair, null, 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(120, 48), 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(96, 45), 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(96, 48, 46), 24, 4).windows.length, 0);
  assert.equal(returnWindows([pair[0]!, { ...pair[1]!, segmentId: pair[0]!.segmentId }], scan(96, 48), 24, 4).windows.length, 0);
  pair[1]!.filed!.cut!.in = "plan";
  assert.equal(returnWindows(pair, scan(96, 48), 24, 4).windows.length, 0);
});

it("compares a line one second early with and without head handles and one second late with tail handles", () => {
  const second = (at: number) => returnWindows([slot("1", 0, 48, 0, 0, at), slot("2", 48, 120, 48, at, 120)],
    scan(144, at), 24, 6).windows[1]!;
  const early = compareReturnWords([guide(78)], [word(54)]);
  assert.deepEqual(returnCueSlip(second(24), early), { kind: "fits", start: 24, shift: -24 });
  assert.deepEqual(returnCueSlip(second(48), early), { kind: "short", before: 24, after: 0 });
  const late = compareReturnWords([guide(78)], [word(102)]);
  assert.deepEqual(returnCueSlip(second(48), late), { kind: "fits", start: 72, shift: 24 });
  const short = returnWindows([slot("1", 0, 120, 0)], scan(132), 24, 132 / 24).windows[0]!;
  assert.deepEqual(returnCueSlip(short, late), { kind: "short", before: 0, after: 12 });
});

it("withholds a cue slip for ambiguous words, excerpts, low confidence, split lines or different offsets", () => {
  const interval = returnWindows([slot("1", 0, 96, 0)], scan(120), 24, 5).windows[0]!;
  const cue = guide(12);
  const proposed = (cues: TakeDialogueCue[], words: ReturnType<typeof word>[]) =>
    returnCueSlip(interval, compareReturnWords(cues, words));
  assert.equal(proposed([cue], [word(12), word(26)]), null);
  assert.equal(proposed([{ ...cue, wholeReading: false }], [word(12)]), null);
  assert.equal(proposed([cue], [{ ...word(12), probability: .1 }]), null);
  assert.equal(proposed([guide(90)], [word(90)]), null);
  assert.equal(proposed([guide(12, "Wait here")], [word(12), word(92, "here")])?.kind, "split");
  assert.equal(proposed([cue, guide(46, "Now")], [word(16), word(58, "Now")])?.kind, "different");
});

it("keeps word gaps separate from guide margins and never measures across an omitted reaction", () => {
  const lines = compareReturnWords([guide(12), guide(46, "Now")], [word(16), word(58, "Now")]);
  const a = slot("1", 0, 32, 0);
  const b = slot("2", 32, 96, 32);
  assert.deepEqual(returnLineGaps([a, b], lines), [{ cue: 1, guideFrames: 22, wordFrames: 36 }]);
  assert.deepEqual(returnLineGaps([a, { ...b, sceneStart: 56 }], lines), []);
  lines.heard[0]!.probability = .3;
  assert.deepEqual(returnLineGaps([a, b], lines), []);
});
