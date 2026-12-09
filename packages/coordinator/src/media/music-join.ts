import { MUSIC_JOIN_WINDOW_SEC } from "@arke-studio/contracts";
import { fft } from "./song-map.js";

export type MusicWindow = { chroma: Float64Array; loudnessLufs: number | null };
export const MUSIC_CHROMA_RATE = 16000;

/** Sum the two channels' spectral powers by pitch class. Opposite-phase channels still count. */
export function musicChroma(pcm: Uint8Array): Float64Array {
  const rate = MUSIC_CHROMA_RATE, frames = rate * MUSIC_JOIN_WINDOW_SEC, size = 8192;
  if (pcm.byteLength !== frames * 2 * 4) throw new Error("Audio does not cover a half-second music window");
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), chroma = new Float64Array(12);
  for (let channel = 0; channel < 2; channel++) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < frames; i++) {
      const sample = samples.getFloat32((2 * i + channel) * 4, true);
      if (!Number.isFinite(sample)) throw new Error("Non-finite music samples");
      re[i] = sample * (.5 - .5 * Math.cos(2 * Math.PI * i / (frames - 1)));
    }
    fft(re, im);
    for (let bin = Math.ceil(55 * size / rate); bin <= Math.floor(4000 * size / rate); bin++) {
      const pitchClass = Math.round(69 + 12 * Math.log2(bin * rate / size / 440)) % 12;
      chroma[pitchClass] = chroma[pitchClass]! + re[bin]! ** 2 + im[bin]! ** 2;
    }
  }
  return chroma;
}

export function compareMusicWindows(before: MusicWindow, after: MusicWindow) {
  const norm = Math.hypot(...before.chroma) * Math.hypot(...after.chroma);
  const dot = before.chroma.reduce((sum, energy, pitch) => sum + energy * after.chroma[pitch]!, 0);
  return { chromaSimilarity: norm > 0 ? Math.min(1, Math.round(1000 * dot / norm) / 1000) : null, afterLufs: after.loudnessLufs,
    loudnessStepLu: before.loudnessLufs === null || after.loudnessLufs === null ? null : Math.round((after.loudnessLufs - before.loudnessLufs) * 10) / 10 };
}
