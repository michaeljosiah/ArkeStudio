import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCanonicalAudioGraph, DEFAULT_MIX, loopSourceSec, type ExportPlan, type RenderAudioItem } from "@arke-studio/contracts";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";

/**
 * The export's graph plays a loop round its file, as the plan says (SPEC-038 R-105).
 *
 * The file is three tones a second each, so what is playing at any moment says where in the file
 * it is. Before the graph counted a loop's clock from its samples, each pass came back with the
 * file's own timestamps, the trim read the second pass as earlier than the first, and a window of
 * seven seconds ran to ten. This runs the graph and listens to it.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const signal = () => new AbortController().signal;
const version = await media.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

async function run(args: string[]): Promise<Uint8Array> {
  const result = await media.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], {
    signal: signal(), timeoutMs: 30000, maxStdoutBytes: 8 * 1024 * 1024, maxStderrBytes: 16384,
  });
  assert.equal(result.code, 0, result.stderr); return result.stdout;
}

const RATE = 48000, TONES = [200, 400, 800];
type Mix = Pick<ExportPlan, "audio" | "mix" | "speech" | "totalSec">;

/** The mix's left channel, before the limiter, which is transparent here and delays what it passes. */
async function heard(plan: Mix): Promise<Float32Array> {
  const graph = buildCanonicalAudioGraph(plan, plan.audio.map(clip => clip.path));
  graph.filters[graph.filters.length - 1] = `${graph.preLimiter}[aout]`;
  const bytes = await run([...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-ar", String(RATE), "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"]);
  const both = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return both.filter((_, index) => index % 2 === 0);
}

/** The tone playing a tenth of a second either side of `sec`, by its zero crossings; 0 for silence. */
function toneAt(samples: Float32Array, sec: number): number {
  const from = Math.round((sec - .1) * RATE), window = samples.slice(from, from + Math.round(.2 * RATE));
  if (Math.max(...window.map(Math.abs)) < .01) return 0;
  let crossings = 0;
  for (let i = 1; i < window.length; i++) if ((window[i - 1]! < 0) !== (window[i]! < 0)) crossings++;
  return crossings / 2 / .2;
}
const nearest = (hz: number) => hz === 0 ? 0 : TONES.reduce((best, tone) => Math.abs(tone - hz) < Math.abs(best - hz) ? tone : best);

test("the export plays a loop round its file from its in-point, for exactly as long as it is drawn", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-clip-loop-"));
  try {
    const path = join(dir, "room.wav");
    // 200 Hz, then 400, then 800, a second each: a three-second room.
    await run(["-y", "-f", "lavfi", "-i", `aevalsrc=0.5*sin(2*PI*if(lt(t\\,1)\\,200\\,if(lt(t\\,2)\\,400\\,800))*t):s=${RATE}:d=3`, "-c:a", "pcm_f32le", path]);
    // Drawn from half a second to seven and a half, a second and a half into the file.
    const room: RenderAudioItem = { path, clipId: "cl_room", startSec: .5, endSec: 7.5, gainDb: 0, role: "ambience", sourceInSec: 1.5, loopSec: 3 };
    const film = await heard({ audio: [room], totalSec: 8, mix: { ...DEFAULT_MIX }, speech: [] });
    assert.equal(film.length, 8 * RATE, "a loop changes no length");
    // Away from each turn between tones, what plays is the tone the plan puts there.
    for (const sec of [.25, .75, 1.5, 2.25, 3.5, 4.5, 5.5, 6.5, 7.25, 7.75]) {
      const want = sec < room.startSec || sec >= room.endSec ? 0 : TONES[Math.floor(loopSourceSec(room.sourceInSec + sec - room.startSec, 3))]!;
      assert.equal(nearest(toneAt(film, sec)), want, `at ${sec}s the export plays ${toneAt(film, sec).toFixed(0)} Hz; the plan says ${want}`);
    }
    // A sound read once still stops at its file's end and leaves silence after it.
    const { loopSec: _loop, ...played } = room, once = await heard({ audio: [played], totalSec: 8, mix: { ...DEFAULT_MIX }, speech: [] });
    assert.equal(once.length, 8 * RATE);
    assert.deepEqual([1.5, 2.5, 4].map(sec => nearest(toneAt(once, sec))), [800, 0, 0], "a second and a half of file, then nothing");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
