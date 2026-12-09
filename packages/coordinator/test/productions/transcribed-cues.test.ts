import assert from "node:assert/strict";
import { it } from "node:test";
import { cueOverlaps, MEASURED_WORD_TIMING_ENGINE, parseSubtitles, serializeSubtitles, SubtitleCueSchema } from "@arke-studio/contracts";
import { transcribedCues } from "../../src/productions/transcribed-cues.js";

const at = "2026-12-09T00:00:00Z";

it("retains the full 630-character, 40-second transcript through SRT export", () => {
  const text = "One two three four five six seven eight. ".repeat(15) + "THE FINAL LINE.";
  assert.equal(text.length, 630);
  const cues = transcribedCues([{clipId:"cl_line", text, speaker:"maren", startFrame:0, endFrame:960}], 24, at);
  assert.ok(cues.length > 1);
  assert.equal(cues[0]!.startFrame, 0);
  assert.equal(cues.at(-1)!.endFrame, 960);
  assert.deepEqual(cueOverlaps(cues), []);
  for (const cue of cues) {
    SubtitleCueSchema.parse(cue);
    assert.equal(cue.speaker, "maren");
    assert.deepEqual(cue.citation, {kind:"clip", clipId:"cl_line"});
    assert.ok(cue.provenance?.kind === "speech-to-text" && cue.provenance.timing === "estimated");
    assert.ok(cue.endFrame - cue.startFrame <= 96);
  }
  assert.equal(cues.map(cue => cue.text).join(" "), text);
  const roundTrip = parseSubtitles(serializeSubtitles(cues, "srt", 24), "srt", 24);
  assert.equal(roundTrip.cues.map(cue => cue.text).join(" "), text);
});

it("preserves overlapping speakers, Unicode and measured whole-frame boundaries", () => {
  const measured = {text:"Écoute 🌊", seconds:4, engine:{id:MEASURED_WORD_TIMING_ENGINE, version:"1", model:"local"},
    words:[{text:"Écoute", startSec:1, endSec:2, probability:1}]};
  const cues = transcribedCues([
    {clipId:"cl_a", speaker:"maren", text:measured.text, measured, startFrame:24, endFrame:120},
    {clipId:"cl_b", speaker:"isha", text:"海に行こう", startFrame:48, endFrame:72},
  ], 24, at);
  assert.deepEqual(cueOverlaps(cues), []);
  const mixed = cues.find(cue => cue.provenance?.kind === "speech-to-text" && cue.provenance.lines);
  assert.ok(mixed?.provenance?.kind === "speech-to-text");
  assert.deepEqual(mixed.provenance.lines?.map(line => [line.clipId, line.speaker]), [["cl_a","maren"], ["cl_b","isha"]]);
  const srt = serializeSubtitles(cues, "srt", 24);
  for (const word of ["Écoute","🌊","海に行こう"]) assert.ok(srt.includes(word));
  const [solo] = transcribedCues([{clipId:"cl_a", text:"Écoute", measured:{...measured,text:"Écoute"}, startFrame:24, endFrame:120}], 24, at);
  assert.deepEqual([solo!.startFrame, solo!.endFrame], [48, 72]);
  assert.ok(solo!.provenance?.kind === "speech-to-text" && solo!.provenance.timing === "measured");
});

it("spreads a long unspaced Japanese line across its full window without adding spaces", () => {
  const text = "夕暮れの水面に小さな船が浮かぶ".repeat(8);
  const cues = transcribedCues([{clipId:"cl_jp", text, startFrame:0, endFrame:480}], 24, at);
  assert.ok(cues.length >= 5);
  assert.equal(cues[0]!.startFrame, 0);
  assert.equal(cues.at(-1)!.endFrame, 480);
  assert.equal(cues.map(cue => cue.text).join(""), text);
});

it("keeps measured word boundaries across display windows and within the placed clip", () => {
  const measured = (text: string, startSec: number, endSec: number) => ({
    text, seconds: 6, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "local" },
    words: [{ text, startSec, endSec, probability: 1 }],
  });
  const first = { clipId: "cl_first", speaker: "maren", text: "Vigil", measured: measured("Vigil", 3.5, 4.5), startFrame: 0, endFrame: 144 };
  const [solo] = transcribedCues([first], 24, at);
  assert.deepEqual([solo!.startFrame, solo!.endFrame, solo!.text], [84, 108, "Vigil"]);
  assert.ok(solo!.provenance?.kind === "speech-to-text" && solo!.provenance.timing === "measured");
  assert.match(serializeSubtitles([solo!], "srt", 24), /00:00:03,500 --> 00:00:04,500/);

  const second = { clipId: "cl_second", speaker: "isha", text: "東京", measured: measured("東京", 1, 2), startFrame: 78, endFrame: 114 };
  const [clipped] = transcribedCues([second], 24, at);
  assert.deepEqual([clipped!.startFrame, clipped!.endFrame, clipped!.text], [102, 114, "東京"]);
  assert.ok(clipped!.provenance?.kind === "speech-to-text" && clipped!.provenance.timing === "measured");

  const both = transcribedCues([second, first], 24, at);
  assert.deepEqual(both.map(cue => [cue.startFrame, cue.endFrame, cue.text]), [[84, 114, "Vigil\n東京"]]);
  const provenance = both[0]!.provenance;
  assert.ok(provenance?.kind === "speech-to-text");
  assert.deepEqual(provenance.lines?.map(line => [line.clipId, line.speaker]), [["cl_first", "maren"], ["cl_second", "isha"]]);
});

it("keeps sustained overlapping measured dialogue in short readable cues", () => {
  const voices = [0.1, 0.4].map((offset, voice) => {
    const words = Array.from({ length: 20 }, (_, i) => ({ text: `word${i}`, startSec: i + offset, endSec: i + offset + 0.7, probability: 1 }));
    const text = words.map(word => word.text).join(" ");
    return { clipId: `cl_voice${voice}`, text, startFrame: 0, endFrame: 504, measured: {
      text, seconds: 21, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "local" }, words,
    } };
  });
  const cues = transcribedCues(voices, 24, at);
  assert.deepEqual(cueOverlaps(cues), []);
  assert.equal(cues[0]!.startFrame, 2);
  assert.equal(cues.at(-1)!.endFrame, 483);
  assert.ok(cues.every(cue => cue.endFrame - cue.startFrame <= 4 * 24 + 1));
  const text = cues.map(cue => cue.text).join(" ");
  for (const word of voices[0]!.measured.words) assert.equal(text.split(/\s+/).filter(token => token === word.text).length, 2);
});
