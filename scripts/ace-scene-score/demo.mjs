import { rate } from "./score.mjs";

// Three original, deterministic listening examples for the bundled Saltlight board.
// No model, network or recordings. Never substitute them for a failed generation.
export function example(index, seconds) {
  const frames = Math.round(rate * seconds);
  const left = new Float32Array(frames), right = new Float32Array(frames);
  const tau = 2 * Math.PI;
  function voice(note, start, length, pan, level, struck = false) {
    const step = tau * 440 * 2 ** ((note - 69) / 12) / rate;
    const offset = Math.floor(rate * start), n = Math.min(frames - offset, Math.ceil(rate * length));
    for (let i = 0; i < n; i++) {
      const t = i / rate, p = i * step;
      const tail = Math.min(1, (n - i) / rate / 0.8);
      const envelope = struck ? Math.min(1, t * 90) * Math.exp(-1.1 * t) : Math.sin(Math.PI * i / n) ** 2;
      const mod = 0.17 * Math.sin(t * 2 + pan);
      const sample = level * envelope * tail * (Math.sin(p + mod) + 0.32 * Math.sin(p * 2.001)
        + 0.15 * Math.sin(p * 3.003) + (struck ? 0.3 * Math.exp(-3 * t) * Math.sin(p * 5.04) : 0));
      left[offset + i] += sample * (1 - pan);
      right[offset + i] += sample * (1 + pan);
    }
  }
  const root = [38, 41, 36][index];
  const notes = [[19, 26, 27, 15, 24, 19], [24, 31, 28, 19, 26, 24], [12, 13, 19, 22, 13, 12]][index];
  for (let i = 0; i < 6; i++) {
    const start = i * seconds / 6;
    voice(root, start, 7.8, -0.04, 0.14);
    voice(root + (i < 3 ? 7 : index === 1 ? 9 : 6), start + 0.2, 7.6, 0.23, 0.09);
    voice(root + notes[i], start + 0.65, 5, -0.32, 0.19, true);
    voice(root + notes[i], start + 1.13, 5, 0.5, 0.054, true);
    voice(root + notes[i] - 12, start, 5, -0.28, 0.07);
    if (index === 2) for (let j = 0; j < 4; j++) voice(root - 5, start + j * 0.81, 0.75, 0, 0.16, true);
  }
  return { left, right };
}
