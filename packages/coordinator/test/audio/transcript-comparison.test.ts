import assert from "node:assert/strict";
import { it } from "node:test";
import { compareAudioTranscript, transcribeReading, transcriptCacheKey } from "../../src/audio/transcript-comparison.js";
import { readSpeechWav, writeSpeechWav } from "../../src/audio/speech-wav.js";
const hash = `sha256:${"a".repeat(64)}`;
const transcriber = { id: "local", version: "1" };

it("checks only the longest internal pause and requires the full line on both sides (#3819)", async () => {
  // 0.6 s initial quiet, 0.2 s pause, 0.4 s pause, 0.8 s trailing quiet.
  const samples = new Float32Array(28000).fill(.2, 6000, 8000).fill(.2, 10000, 12000).fill(.2, 16000, 20000);
  const check = async (text: string, results: string[], pcm = samples) => {
    const parts: number[] = [];
    const observed = await transcribeReading(writeSpeechWav({ rate: 10000, samples: pcm }), text, async bytes => {
      parts.push(readSpeechWav(bytes).samples.length);
      return results[parts.length - 1]!;
    }, new AbortController().signal);
    assert.deepEqual(parts, [28000, 14000, 14000].slice(0, results.length));
    return observed;
  };
  assert.equal(await check("Wait.", ["Wait.", "wait", "WAIT!"]), "wait WAIT!");
  assert.equal(await check("Wait. Wait.", ["Wait. Wait.", "Wait."]), "Wait. Wait.");
  assert.equal(await check("Hold on. I see it.", ["Hold on. I see it.", "Hold on."]), "Hold on. I see it.");
  assert.equal(await check("Wait.", ["Wait.", "Wait.", ""]), "Wait.");
  assert.equal(await check("Wait.", ["Whisper. Wait."]), "Whisper. Wait.");
  assert.equal(await check("Wait.", ["Wait. Wait."]), "Wait. Wait.");
  assert.equal(await check("Wait.", ["Wait."], new Float32Array(28000).fill(.2)), "Wait.");
  assert.equal(await check("Wait.", [""], new Float32Array(28000)), "");
});

it("stops checking a repeat on cancellation or unusable recognition (#3819)", async () => {
  const audio = writeSpeechWav({ rate: 16000, samples: new Float32Array(16000).fill(.2).fill(0, 4000, 12000) });
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(transcribeReading(audio, "Wait.", async () => {
    if (++calls === 2) controller.abort();
    return "Wait.";
  }, controller.signal), { name: "AbortError" });
  assert.equal(calls, 2);
  await assert.rejects(transcribeReading(audio, "Wait.", async bytes =>
    bytes === audio ? "Wait." : "x".repeat(100001), new AbortController().signal), /audio-text-too-large/);
});

it("normalizes whitespace and NFKC while retaining wording changes without timestamps", () => {
  const exact = compareAudioTranscript({ audioHash: hash, authoredText: "Hello  world", observedText: "Hello\nworld", transcriber });
  assert.equal(exact.status, "compared");
  if (exact.status === "compared") { assert.equal(exact.result, "exact"); assert.equal(exact.boundaryAlignment, "unavailable"); }
  const mismatch = compareAudioTranscript({ audioHash: hash, authoredText: "Hello old world", observedText: "Hello new world!", transcriber });
  if (mismatch.status === "compared") assert.deepEqual(mismatch.differences, [{ kind: "changed", authored: "old world", observed: "new world!" }]);
});
it("represents unavailable STT honestly and keys caches by all comparison inputs", () => {
  const missing = compareAudioTranscript({ audioHash: hash, authoredText: "Hello", transcriber });
  assert.equal(missing.status, "unavailable");
  assert.notEqual(transcriptCacheKey(hash, "Hello", transcriber), transcriptCacheKey(hash, "hello", transcriber));
  assert.notEqual(transcriptCacheKey(hash, "Hello", transcriber), transcriptCacheKey(hash, "Hello", { ...transcriber, version: "2" }));
});
