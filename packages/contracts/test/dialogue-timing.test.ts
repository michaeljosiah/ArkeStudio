import assert from "node:assert/strict";
import { it } from "node:test";
import { AudioEntrySchema, audioSourceOf, calculateDialogueTiming, DialogueTimingIntentSchema, dialogueTimingProblems, performanceClipFrames, resolvedAuthoredDuration } from "../src/index.js";
const slot={shotId:"sh_a",startSec:2,endSec:6,source:"shot-duration" as const};
it("keeps exact dialogue ends and a single trailing sample at every Cut frame rate (#3820)", () => {
  for (const rate of [24, 25, 30] as const) {
    for (const frames of [5, 7, 23, 50, 151, 3601, rate * 7200 + 7]) {
      const samples = frames * (48000 / rate);
      assert.equal(performanceClipFrames(samples / 48000, rate), frames);
      assert.equal(performanceClipFrames((samples - 1) / 48000, rate), frames);
      assert.equal(performanceClipFrames((samples + 1) / 48000, rate), frames + 1);
    }
  }
});

it("physical trim, lead-in and reaction handle retain full precision",()=>{
  const result=calculateDialogueTiming(slot,5,0.125,DialogueTimingIntentSchema.parse({sourceRange:{inSec:1,outSec:4.123},postHandle:{kind:"reaction",durationSec:0.5}}));
  assert.ok(result.ok); assert.equal(result.timing.spokenSec,3.123);assert.equal(result.timing.requiredMinimumSec,3.748);
  assert.equal(result.timing.speechStartSec,2.125);assert.equal(result.timing.deltaSec,0.2519999999999998);
  assert.equal(resolvedAuthoredDuration({}),4);assert.equal(resolvedAuthoredDuration({durationSec:2.123}),2.123);
  assert.equal(calculateDialogueTiming(slot,null,0).ok,false);assert.equal(calculateDialogueTiming(slot,2,-1).ok,false);
  assert.equal(calculateDialogueTiming(slot,2,0,DialogueTimingIntentSchema.parse({sourceRange:{inSec:0,outSec:3}})).ok,false);
});
it("allows a reply exactly on the next frame but catches one sample past it (#3822)", () => {
  const first = { ...slot, startSec: 4, endSec: 203 / 25 };
  const next = { ...slot, shotId: "sh_b", startSec: first.endSec, endSec: 10 };
  const b = calculateDialogueTiming(next, 1, 0);
  assert.ok(b.ok);
  for (const samples of [0, 1]) {
    const a = calculateDialogueTiming(first, 2 + samples / 48000, 53 / 25);
    assert.ok(a.ok);
    const boundary = dialogueTimingProblems([a.timing], [first], first.endSec);
    const pair = dialogueTimingProblems([a.timing, b.timing], [first, next], next.endSec);
    const cut = dialogueTimingProblems([a.timing, b.timing], [first, next], next.endSec, { tracks: [], frameRate: 25, takes: [] });
    if (!samples) {
      assert.deepEqual(boundary, []);
      assert.deepEqual(pair, []);
      assert.deepEqual(cut, []);
    } else {
      assert.match(boundary.join(" "), /exceeds the production/);
      assert.match(boundary.join(" "), /exceeds its slot/);
      assert.match(pair.join(" "), /overlap lacks mutual approval/);
      assert.match(cut.join(" "), /overlap lacks mutual approval.*Cut frame 203\./);
      assert.match(cut.join(" "), /Cut frame 203 · .*speech exceeds its slot.*extend Picture/i);
    }
  }
});
it("overlap needs two positive mutually approved intervals and cannot exceed the timeline",()=>{
  const second={...slot,shotId:"sh_b",startSec:6,endSec:10};
  const a=calculateDialogueTiming(slot,5,0,DialogueTimingIntentSchema.parse({overflow:{mode:"overlap",withShotId:second.shotId}}));
  const b=calculateDialogueTiming(second,2,0,DialogueTimingIntentSchema.parse({overflow:{mode:"overlap",withShotId:slot.shotId}}));
  assert.ok(a.ok&&b.ok);assert.deepEqual(dialogueTimingProblems([a.timing,b.timing],[slot,second],10),[]);
  const one={...b.timing,intent:DialogueTimingIntentSchema.parse({})};
  assert.match(dialogueTimingProblems([a.timing,one],[slot,second],10).join(" "),/mutual/);
  assert.match(dialogueTimingProblems([a.timing,b.timing],[slot,second],6).join(" "),/exceeds the production/);
});
it("lets a reviewed line cross picture cuts within a scene without authorizing a second voice (#3820)", () => {
  const first = { ...slot, source: "timeline-clip" as const, sceneId: "sc_gate" };
  const reaction = { ...first, shotId: "sh_b", startSec: 6, endSec: 7 };
  const insert = { ...first, shotId: "sh_c", startSec: 7, endSec: 9 };
  const slots = [first, reaction, insert];
  const intent = DialogueTimingIntentSchema.parse({ overflow: { mode: "across-cuts" } });
  const read = calculateDialogueTiming(first, 5, 0.5, intent);
  const old = calculateDialogueTiming(first, 5, 0.5);
  const second = calculateDialogueTiming(insert, 1, 0);
  assert.ok(read.ok && old.ok && second.ok);
  assert.match(dialogueTimingProblems([old.timing], slots, 9).join(" "), /exceeds its slot/);
  assert.deepEqual(dialogueTimingProblems([read.timing], slots, 9), []);
  assert.match(dialogueTimingProblems([read.timing, second.timing], slots, 9).join(" "), /mutual approval/);
  assert.match(dialogueTimingProblems([read.timing], [first, insert], 9).join(" "), /continuous Picture/);
  const mix = { frameRate: 24 as const, tracks: [], takes: [] };
  assert.match(dialogueTimingProblems([read.timing], [first, insert], 9, mix).join(" "), /Cut frames 144–167 · .*continuous Picture/);
  assert.match(dialogueTimingProblems([read.timing], [first, reaction, { ...insert, sceneId: "sc_next" }], 9, mix).join(" "),
    /Cut frames 168–179 · .*continuous Picture/);
  assert.match(dialogueTimingProblems([read.timing], [first, reaction, { ...insert, sceneId: "sc_next" }], 9).join(" "), /continuous Picture/);
  assert.equal(calculateDialogueTiming(first, 1, 4, intent).ok, false);
  assert.match(dialogueTimingProblems([read.timing], slots, 7).join(" "), /exceeds the production/);
});
it("accepts a read ending exactly at a final scene frame but rejects one extra sample (#3820)", () => {
  const first = { ...slot, startSec: 0, endSec: 2, source: "timeline-clip" as const, sceneId: "sc_gate" };
  const reaction = { ...first, shotId: "sh_b", startSec: 2, endSec: 98 / 24 };
  const intent = DialogueTimingIntentSchema.parse({ overflow: { mode: "across-cuts" } });
  const read = calculateDialogueTiming(first, 97 / 24, 1 / 24, intent);
  const long = calculateDialogueTiming(first, 97 / 24 + 1 / 48000, 1 / 24, intent);
  assert.ok(read.ok && long.ok);
  assert.deepEqual(dialogueTimingProblems([read.timing], [first, reaction], reaction.endSec), []);
  assert.match(dialogueTimingProblems([long.timing], [first, reaction], reaction.endSec).join(" "), /continuous Picture/);
  const mix = { frameRate: 24 as const, tracks: [], takes: [] };
  assert.deepEqual(dialogueTimingProblems([read.timing], [first, reaction], reaction.endSec, mix), []);
  const tail = dialogueTimingProblems([long.timing], [first, reaction], reaction.endSec, mix);
  assert.equal(tail.length, 1);
  assert.match(tail[0]!, /Cut frame 98 · .*continuous Picture.*extend Picture/);
  const next = { ...reaction, shotId: "sh_c", startSec: reaction.endSec, endSec: 7, sceneId: "sc_next" };
  const reply = calculateDialogueTiming(next, 1, 0);
  assert.ok(reply.ok);
  assert.deepEqual(dialogueTimingProblems([read.timing, reply.timing], [first, reaction, next], next.endSec), []);
});
it("permits adjacent distinct blocks on one shot and refuses duplicate, unidentified or colliding reads", () => {
  const a = calculateDialogueTiming(slot, 2, 0), b = calculateDialogueTiming(slot, 2, 2);
  assert.ok(a.ok && b.ok);
  const first = { ...a.timing, blockId: "blk_one" }, second = { ...b.timing, blockId: "blk_two" };
  const check = (other: typeof b.timing) => dialogueTimingProblems([first, other], [slot], 6);
  assert.deepEqual(check(second), []);
  assert.match(check({ ...second, blockId: first.blockId }).join(" "), /duplicate/);
  assert.match(check(b.timing).join(" "), /duplicate/);
  assert.match(check({ ...second, speechStartSec: 3.9 }).join(" "), /mutual/);
});
it("locates both placements of a line and only the audible overlap on the film clock (#3823)", () => {
  const a = calculateDialogueTiming(slot, 2, 0), b = calculateDialogueTiming(slot, 2, 2);
  assert.ok(a.ok && b.ok);
  const mix = { tracks: [], frameRate: 24 as const, takes: [] };
  const repeated = dialogueTimingProblems([b.timing, a.timing], [slot], 6, mix);
  assert.equal(repeated.length, 1);
  assert.match(repeated[0]!, /Cut frames 48–95 and Cut frames 96–143.*Keep one/);
  const earlier = calculateDialogueTiming(slot, 2, 1.5);
  assert.ok(earlier.ok);
  const collision = dialogueTimingProblems([{ ...a.timing, blockId: "blk_a" }, { ...earlier.timing, blockId: "blk_b" }], [slot], 6, mix);
  assert.equal(collision.length, 1);
  assert.match(collision[0]!, /Cut frames 84–95.*Move one/);
});
it("checks the intersecting partner when a neighbouring shot contains a second read", () => {
  const next = { ...slot, shotId: "sh_b", startSec: 6, endSec: 10 };
  const partner = (withShotId: string) => DialogueTimingIntentSchema.parse({ overflow: { mode: "overlap", withShotId } });
  const a = calculateDialogueTiming(slot, 5, 0, partner(next.shotId));
  const b = calculateDialogueTiming(next, 2, 0, partner(slot.shotId));
  const c = calculateDialogueTiming(next, 2, 2);
  assert.ok(a.ok && b.ok && c.ok);
  const timings = [a.timing, { ...c.timing, blockId: "blk_later" }, { ...b.timing, blockId: "blk_reply" }];
  assert.deepEqual(dialogueTimingProblems(timings, [slot, next], 10), []);
});
it("legacy sources remain readable while multiple source representations refuse",()=>{
  const old=AudioEntrySchema.parse({takeId:"tk_01ARZ3NDEKTSV4RRFFQ69G5FAV",offsetSec:0});
  assert.deepEqual(audioSourceOf(old),{kind:"take",takeId:old.takeId});assert.equal(old.source,undefined);
  assert.equal(AudioEntrySchema.safeParse({...old,source:{kind:"performance",performanceId:"pf_01ARZ3NDEKTSV4RRFFQ69G5FAV"}}).success,false);
});
