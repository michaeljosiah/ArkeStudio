import type { AgentVoicePitch, VoicePitchArgs } from "@arke-studio/contracts";
import { setImmediate } from "node:timers/promises";

export const VOICE_PITCH_RATE = 8_000;
// YIN's cumulative mean-normalized difference. These are signal-analysis bounds, independent of the speaker.
const lowLag = Math.floor(VOICE_PITCH_RATE / 900), highLag = Math.ceil(VOICE_PITCH_RATE / 45);
const window = 320, hop = 160, frameSize = window + highLag;

function fundamental(pcm: Float32Array, start: number, curve: Float64Array): number | null {
  let mean = 0, square = 0;
  for (let i = start; i < start + frameSize; i++) {
    mean += pcm[i]!;
    square += pcm[i]! * pcm[i]!;
  }
  if (square / frameSize - (mean / frameSize) ** 2 < 0.002 ** 2) return null;
  let sum = 0;
  for (let lag = 1; lag <= highLag; lag++) {
    let difference = 0;
    for (let i = start; i < start + window; i++) {
      const delta = pcm[i]! - pcm[i + lag]!;
      difference += delta * delta;
    }
    sum += difference;
    curve[lag] = sum ? difference * lag / sum : 1;
  }
  for (let lag = lowLag; lag < highLag; lag++) {
    if (curve[lag]! >= .12) continue;
    while (lag < highLag && curve[lag + 1]! < curve[lag]!) lag++;
    const center = curve[lag]!, left = curve[lag - 1]!, right = curve[lag + 1] ?? center;
    const curvature = left + right - 2 * center;
    const shift = lag < highLag && curvature > 0 ? Math.min(.5, Math.max(-.5, (left - right) / (2 * curvature))) : 0;
    const hz = VOICE_PITCH_RATE / (lag + shift);
    return hz >= 45 && hz <= 900 ? hz : null;
  }
  return null;
}

/** Median and observed extrema over periodic frames. Quiet, noisy and incomplete frames supply no invented pitch. */
export async function measureVoicePitch(pcm: Float32Array, streamIndex: number, expectedRegister?: VoicePitchArgs["expectedRegister"], signal?: AbortSignal): Promise<AgentVoicePitch> {
  const voiced: number[] = [], curve = new Float64Array(highLag + 1);
  let frames = 0;
  for (let start = 0; start + frameSize <= pcm.length; start += hop) {
    // Keep the coordinator responsive during a long, voiced window, including to a closed lease.
    if (frames % 64 === 0) await setImmediate(undefined, { signal });
    frames++;
    const hz = fundamental(pcm, start, curve);
    if (hz !== null) voiced.push(hz);
  }
  voiced.sort((a, b) => a - b);
  const middle = Math.floor(voiced.length / 2);
  const rounded = (value: number) => Math.round(value * 10) / 10;
  const medianHz = voiced.length ? rounded((voiced[middle]! + voiced[Math.floor((voiced.length - 1) / 2)]!) / 2) : null;
  return { streamIndex, frames, voicedFrames: voiced.length, voicedFraction: frames ? voiced.length / frames : 0, medianHz,
    minHz: voiced.length ? rounded(voiced[0]!) : null, maxHz: voiced.length ? rounded(voiced.at(-1)!) : null,
    ...(expectedRegister ? { expectedRegister, comparison: medianHz === null ? "unmeasured" : medianHz < expectedRegister.minHz ? "below" : medianHz > expectedRegister.maxHz ? "above" : "within" } : {}) };
}
