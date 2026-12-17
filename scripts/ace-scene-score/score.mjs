import { SceneRecordSchema, orderedShots } from "../../packages/contracts/src/scene-flow.ts";
import { sceneScore } from "../../packages/contracts/src/arke-score.ts";
import { scoreClock } from "../../packages/contracts/src/score-clock.ts";
import { audioGainDbAt } from "../../packages/contracts/src/render-plan.ts";
import { DEFAULT_MIX } from "../../packages/contracts/src/timeline.ts";
import { isRiffWave, pcm16WavHeader, wavChunks, wavFormat } from "../../packages/contracts/src/wav.ts";

// Keep three decoded stereo alternatives and their originals within a desktop audition budget.
export const maxSeconds = 120;
export const rate = 48000;
export const maxBytes = (maxSeconds + 10) * rate * 8 + 65536;

export function readScene(record) {
  const parsed = SceneRecordSchema.safeParse(record);
  if (!parsed.success) throw new Error("Choose a scene JSON from a production’s scenes folder.");
  const scene = parsed.data;
  const shots = orderedShots(scene);
  const score = sceneScore({ scene, beats: [], nameOf: () => undefined });
  const lines = score.beats.flatMap(beat => beat.lines);
  const clock = scoreClock({ shots, lines, sound: scene.score?.sound });
  const seconds = clock.cut.at(-1)?.end ?? clock.lengthSec;
  if (!seconds || seconds > maxSeconds) throw new Error("Choose a scene with up to two minutes of timed material.");
  const spoken = new Set(lines.filter(line => line.kind === "dialogue").map(line => line.key));
  const speech = clock.lines.filter(line => spoken.has(line.key) && line.start < seconds)
    .map(line => ({ startSec: line.start, endSec: Math.min(line.end, seconds) }));

  // Only musical direction goes into the editable caption. Neither spoken lines nor the
  // picture go to ACE. A shot labelled silence concerns its native audio, not the score.
  const music = scene.score?.sound?.music?.trim();
  const silent = /^(none|no music|no|silence|silent)[.!]?$/i.test(music ?? "");
  const tone = scene.inherits?.tone?.trim();
  const arc = score.beats.map(beat => [beat.feel, beat.tempo].filter(Boolean).join(", ")).filter(Boolean);
  const palette = /dread|fear|dark|uneas|tens|ominous/i.test(tone ?? "")
    ? "Low bowed strings and distant felt piano. Build tension slowly and leave the final chord unresolved."
    : "Soft piano and a warm string ensemble. Let a small motif unfold, then fall away gently.";
  const caption = silent ? "" : [
    "Instrumental film underscore. No vocals or sound effects.",
    tone && "Mood: " + tone + ".", music || palette,
    arc.length > 0 && "Progression: " + arc.join(" into ") + ".",
    spoken.size && "Keep the middle register sparse under speech.",
    clock.cues.length && "Leave room for the scene’s sound cues.",
  ].filter(Boolean).join(" ");
  return {
    title: scene.title, id: scene.id, seconds, speech, caption, silent, tone,
    shots: clock.cut.map((cut, i) => ({ ...cut, title: shots[i].title || "Shot " + shots[i].number })),
  };
}

export function gainAt(scene, db, duck, t) {
  const plan = { mix: DEFAULT_MIX, speech: scene.speech };
  return 10 ** (audioGainDbAt(plan, { role: "music", gainDb: db, ducks: duck }, t) / 20);
}

export function inspectWav(bytes) {
  if (bytes.length > maxBytes || !isRiffWave(bytes) || bytes.length < 44 ||
      new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) !== bytes.length - 8) throw new Error("Invalid or truncated WAV.");
  let format, size;
  for (const chunk of wavChunks(bytes)) {
    if (chunk.at + chunk.size > bytes.length) throw new Error("Truncated WAV chunk.");
    if (chunk.id === "fmt ") format = wavFormat(bytes, chunk.at, chunk.size);
    if (chunk.id === "data") size = chunk.size;
  }
  if (!format || !size || format.rate !== rate || format.channels !== 2 ||
      !(format.code === 1 && [16, 24, 32].includes(format.bits) || format.code === 3 && format.bits === 32) ||
      format.blockAlign !== format.bits / 4 || size % format.blockAlign !== 0) {
    throw new Error("Expected a 48 kHz stereo PCM WAV.");
  }
  return size / format.blockAlign / rate;
}

// Fade the music alone. The exported cue enters Studio at unity so the editor can own
// gain and speech-first mixing exactly once. A short take stays short and is flagged.
export function fitCue(left, right, seconds, sourceStartSec = 0) {
  const frames = Math.min(left.length, right.length, Math.round(seconds * rate));
  if (!Number.isSafeInteger(frames) || frames <= 0 || frames > maxSeconds * rate) throw new Error("Invalid cue length.");
  if (!Number.isFinite(sourceStartSec) || sourceStartSec < 0) throw new Error("Invalid cue start.");
  // Attaching a longer cut can move the latest viable in-point back towards the start.
  const offset = Math.min(Math.round(sourceStartSec * rate), Math.min(left.length, right.length) - frames);
  const bytes = new Uint8Array(44 + 4 * frames);
  bytes.set(pcm16WavHeader(frames * 4, rate, 2));
  const pcm = new DataView(bytes.buffer, 44);
  const attack = Math.min(rate * 0.25, frames / 4);
  const release = Math.min(rate * 1.25, frames / 3);
  const peaks = Array(100).fill(0);
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    const fade = Math.min(1, i / attack, (frames - 1 - i) / release);
    const bin = Math.floor(i * peaks.length / frames);
    for (let c = 0; c < 2; c++) {
      const sample = (c ? right[offset + i] : left[offset + i]) * fade;
      if (!Number.isFinite(sample)) throw new Error("Non-finite audio sample.");
      peaks[bin] = Math.max(peaks[bin], Math.abs(sample));
      peak = Math.max(peak, Math.abs(sample));
      pcm.setInt16(4 * i + 2 * c, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
    }
  }
  if (peak < 0.0001) throw new Error("The cue is silent.");
  return { bytes, seconds: frames / rate, sourceStartSec: offset / rate, peaks: peaks.map(v => v / peak), peak };
}
