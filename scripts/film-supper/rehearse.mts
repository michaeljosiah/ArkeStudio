// A new practice profile every time. No app settings, user worlds or provider credentials.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AcousticWordsSchema, ArtifactSidecarSchema, buildFfmpegArgs, compareReturnWords,
  newId, ProductionTimelineSchema, PropSchema, resolvePropStates, seedStoryPictureTimeline,
  TakeSchema, ulid, WorldBundleSchema,
} from "@arke-studio/contracts";
import { WorldStore } from "../../packages/coordinator/src/world/store.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../packages/coordinator/src/world/schema-versions.js";
import { ffprobeArgs, parseFfprobeJson } from "../../packages/coordinator/src/media/probe.js";
import { sha256 } from "../../packages/coordinator/src/world/text-files.js";
import { supperScene } from "../../packages/contracts/test/supper-scene.js";
import { rehearseCut } from "./cut.mjs";
import { placeReadings } from "./readings.mjs";
import { supperPicture } from "./pictures.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const resources = process.env.ARKE_SUPPER_RESOURCES ?? join(homedir(), "AppData/Local/Programs/Arke Studio/resources");
const model = process.env.ARKE_SUPPER_MODEL ?? join(homedir(), "ArkeStudio/models/kokoro-82m");
const ffmpeg = process.env.ARKE_TEST_FFMPEG ?? join(resources, "ffmpeg/ffmpeg.exe");
const ffprobe = process.env.ARKE_TEST_FFPROBE ?? join(resources, "ffmpeg/ffprobe.exe");
const python = join(resources, "speech/python/python.exe"), espeak = join(resources, "espeak-ng/espeak-ng.exe");
for (const path of [python, espeak, model]) {
  await access(path).catch(() => { throw new Error("Missing local speech files at " + path + ". See docs/make-your-first-dialogue-scene.md."); });
}
const run = (args: string[], input?: Buffer) => execFileSync(ffmpeg, ["-v", "error", "-nostdin", ...args],
  { input, windowsHide: true, timeout: 90000, maxBuffer: 24 * 1024 * 1024 });
const masters = process.argv.includes("--masters");
const reviewReturn = process.argv.includes("--review-return");
const { fps, shots, lengths, cues, lines } = supperScene(72);
// Keep the full question in its own shot for the approval exercise.
// Both edits still have six frames of headroom on the listener.
if (masters) {
  lengths[0] = 114;
  lengths[1] = 6;
  shots[1]![1] = "Hold on Niko in the silence before the click.";
}
const firstCut = lengths[0]!;
const reactionStart = firstCut - 6;
const at = new Date().toISOString(), productionId = "the-letter", sceneId = "sc_supper";
const dev = resolve(repo, ".dev");
await mkdir(dev, { recursive: true });
const profile = await mkdtemp(join(dev, "supper-"));
console.log("Practice profile", profile);
const world = join(profile, "worlds/supper"), film = join(world, "productions", productionId);
const media = join(world, "artifacts");
for (const dir of [media, join(world, "characters"), join(film, "scenes")]) await mkdir(dir, { recursive: true });
const save = (path: string, data: unknown) => writeFile(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
await save(join(world, "world.json"), { worldId: ulid(), slug: "supper", name: reviewReturn ? "Supper · Offline return" : "Supper · Practice", schemaVersion: SUPPORTED_SCHEMA_VERSION,
  canonRevision: 0, nextCanonId: 1, created: at, updated: at });
await save(join(film, "production.json"), { id: productionId, format: "video", medium: "video", kind: "film",
  frameRate: fps, aspect: "16:9", title: "The Letter", status: "in-progress", created: at, updated: at });
for (const person of lines) {
  const sheet = ["---", "id: " + person.speaker, "type: character", "name: " + person.name,
    "role: Dinner guest", "billing: lead", "version: 1", "status: locked", "canonRules: []", "links: []", "voice:", "  provider: kokoro",
    "  model: kokoro-82m", "  voiceId: " + person.voice, "  assignedAtVersion: 1", "created: " + JSON.stringify(at.slice(0, 10)),
    "updated: " + JSON.stringify(at.slice(0, 10)), "---", "", "## Essence",
    person.shot === 0 ? "Mira wants an answer before supper ends." : "Niko has kept the letter safe all day.", ""];
  await writeFile(join(world, "characters", person.speaker + ".md"), sheet.join("\n"), { flag: "wx" });
  // Two local silhouette views per diner. One seated view intentionally
  // serves as both the body and wardrobe reference for the same costume.
  const kit = join(world, "references", person.speaker);
  await mkdir(kit, { recursive: true });
  const x = person.shot === 0 ? 187 : 738;
  await writeFile(join(kit, "profile.png"), supperPicture(0, 0, [x, 176, 2.55]), { flag: "wx" });
  await writeFile(join(kit, "seated.png"), supperPicture(0, 0, [x, 233, 1.55]), { flag: "wx" });
  await save(join(kit, "kit.json"), { sheetId: person.speaker, tiles: [], anchor: "profile.png", bodyReference: "seated",
    looks: [{ id: "seated", kind: "costume", file: "seated.png", prompt: person.name + " at supper", acceptedAt: at }] });
}
const propId = newId("prop"), stateId = newId("pst");
const box = join(world, "references", propId);
const reference = { id: ulid(), file: "open.png", acceptedAt: at };
const boxImage = supperPicture(2, 120);
await mkdir(box, { recursive: true });
await writeFile(join(box, reference.file), boxImage, { flag: "wx" });
await save(join(box, "prop.json"), PropSchema.parse({ id: propId, name: "Letter box",
  states: [{ id: stateId, name: "Open", reference }] }));
const blocks = lines.map(({ speaker, text }) => ({ id: "blk_" + speaker, kind: "dialogue", speaker, text }));
const story = shots.map(([title, description], i) => {
  const block = blocks[lines.findIndex(line => line.shot === i)];
  const cast = i === 0 ? ["mira", "niko"] : i === 2 ? [] : ["niko"];
  return { id: "sh_" + (i + 1), number: i + 1, title, description, durationSec: lengths[i]! / fps,
    visualFacts: { confirmedAt: at, composition: i === 0 ? "two-shot" : i === 2 ? "other" : "single",
      onScreenCharacters: cast.map(characterId => ({ characterId, presentation: "face-profile", depth: "foreground" })) },
    looks: cast.map(sheetId => ({ sheetId, lookId: "seated" })),
    camera: ["Wide", "Close reaction", "Insert", "Close reply"][i],
    ...(i === 0 || i === 2 ? { propStates: [{ propId, stateId }] } : {}),
    ...(i === 1 ? { performance: "Keep your hand on the lid. Listen to Mira, look down on ‘morning’ and wait before you close it." } : {}),
    ...(block ? { covers: [{ blockId: block.id, textDigest: sha256(block.text) }] } : {}) };
});
await save(join(film, "scenes/01-supper.json"), { id: sceneId, number: 1, slug: "supper", title: "Supper",
  status: "draft", version: 1, script: { blocks }, shots: story });

async function artifact(file: string, bytes: Buffer, frames?: number) {
  const entry = ArtifactSidecarSchema.parse({ id: "ar_" + ulid(), file, kind: frames ? "audio" : "image",
    hash: sha256(bytes), origin: { by: "user" }, links: [], created: at, production: productionId,
    ...(frames ? { mediaInfo: { durationSec: frames / fps, hasAudio: true, audioSampleRateHz: 48000 } } : {}) });
  await writeFile(join(media, file), bytes, { flag: "wx" });
  await save(join(media, file + ".json"), entry);
  return entry.id;
}

// The installed speech engine is local only. Pad a short reading with silence, never trim a word.
const speech = `
from pathlib import Path
import sys
sys.path.insert(0, sys.argv[1])
from engines import Kokoro
voice = Kokoro(Path(sys.argv[2]), Path(sys.argv[3]))
sys.stdout.buffer.write(voice.synthesize(sys.argv[4], sys.argv[5], float(sys.argv[6])))
`;
const recordings = new Map<string, Buffer>();
let latch: string;
const check = reviewReturn || masters || process.argv.includes("--check-words");
const originals: Buffer[] = [];
for (const [i, [name, start, end]] of cues.entries()) {
  const line = lines.find(item => item.cue === i);
  const samples = (end - start) * 48000 / fps;
  const pcm = Buffer.alloc(samples * 2);
  if (line) {
    const raw = execFileSync(python, ["-I", "-B", "-c", speech,
      join(repo, "packages/voice/runtime"), model, espeak,
      line.text, line.voice, i === 0 ? "0.92" : "1"], { windowsHide: true, timeout: 60000 });
    const read = run(["-i", "pipe:0", "-ar", "48000", "-ac", "1", "-f", "s16le", "pipe:1"], raw);
    assert.ok(read.length > 0 && read.length <= pcm.length, "Local reading exceeds the allotted time. Check the installed voice model.");
    read.copy(pcm);
  } else {
    for (let n = 0; n < samples; n++) pcm.writeInt16LE(Math.round(17000 * Math.exp(-n / 230) * Math.sin(n * .57)), n * 2);
  }
  const file = (line?.speaker ?? name) + ".wav";
  originals.push(pcm);
  run(["-f", "s16le", "-ar", "48000", "-ac", "1", "-i", "pipe:0", join(profile, file)], pcm);
  const bytes = await readFile(join(profile, file));
  if (line) recordings.set(line.speaker, bytes);
  else latch = await artifact(file, bytes, end - start);
}
const selections: Record<string, unknown> = {};
const localTakes: string[] = [];
const grey = (path: string) => run(["-i", path, "-vf", "scale=64:36", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"]);
const pictures: Buffer[] = [];
let frame = 0;
for (const [i, shot] of story.entries()) {
  const picture = await artifact(shot.id + ".png", supperPicture(i, [42, masters ? 115 : 102, 135, 177][i]));
  selections[shot.id] = { trimInSec: 0, startFrameArtifactId: picture };
  const id = "tk_" + ulid(), folder = join(film, "takes", id), file = "clip.mp4";
  await mkdir(folder, { recursive: true });
  const start = i === 1 ? reactionStart : frame, end = frame + lengths[i]!;
  const frames = Array.from({ length: end - start }, (_, n) => supperPicture(i, start + n));
  run(["-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "pipe:0", "-an",
    "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "14", join(folder, file)], Buffer.concat(frames));
  const hash = sha256(await readFile(join(folder, file)));
  if (i === 0) await copyFile(join(folder, file), join(profile, "wide.mp4"));
  const info = parseFfprobeJson(execFileSync(ffprobe, ffprobeArgs(join(folder, file)),
    { windowsHide: true, timeout: 30000, encoding: "utf8" }));
  assert.ok(info?.hasVideo && !info.hasAudio && Math.round(info.durationSec * fps) === frames.length);
  await save(join(folder, "media-info.json"), { sourceHash: hash, mediaInfo: info, probedAt: at });
  pictures.push(grey(join(folder, file)));
  await save(join(folder, "take.json"), TakeSchema.parse({ id, coversShots: [shot.id], kind: "clip", provider: "user",
    model: "upload", provenance: { canonRevision: 0, sheets: {} }, references: [], params: { madeWith: "Supper practice animation" },
    cost: { estimatedMicroUsd: 0, actualMicroUsd: 0, actualSource: "local-zero" },
    dispatchedAt: at, completedAt: at, media: file, mediaHash: hash }));
  localTakes.push(id);
  frame = end;
}
await save(join(film, "selections.json"), selections);
let store = await WorldStore.open(world);
try {
  const production = () => store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const timeline = seedStoryPictureTimeline(production());
  // The reaction has six frames of headroom. Use them when pulling the cut earlier.
  timeline.tracks.find(track => track.kind === "picture")!.clips[1]!.sourceInFrames = 6;
  const [, start, end] = cues[1];
  timeline.tracks.push({ id: "tr_dialogue", name: "Dialogue", kind: "dialogue", order: 1, muted: false, clips: [] });
  timeline.tracks.push({ id: "tr_click", name: "Latch", kind: "audio", order: 2, muted: false,
    clips: [{ id: "cl_click", startFrame: start, durationFrames: end - start, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: latch!, label: "Latch" } }] });
  await store.gateOp(() => store.commitUnserialised({ kind: "edit-timeline", source: "system", files: [{
    path: "productions/" + productionId + "/timeline.json", baseHash: null, action: "create",
    content: JSON.stringify(ProductionTimelineSchema.parse(timeline), null, 2) + "\n" }] }));
  await placeReadings(store, recordings, check ? {
    id: "whisper.cpp", version: "base.en", async transcribe(bytes) {
      return hear(run(["-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], Buffer.from(bytes))).text;
    },
  } : undefined);
  await store.close();
  store = await WorldStore.open(world);
  const bundle = WorldBundleSchema.parse(store.getBundle());
  assert.deepEqual(bundle.problems, []);
  assert.deepEqual(bundle.sheets.map(sheet => sheet.id).sort(), ["mira", "niko"]);
  assert.equal(bundle.artifacts.filter(item => item.kind === "audio").length, 1);
  assert.equal(production().performances.length, 2);
  assert.equal(production().animaticApprovals?.length ?? 0, 0);
  assert.equal(bundle.artifacts.filter(item => item.kind === "image").length, 4);
  const p = production();
  assert.deepEqual(p.scenes[0]?.script?.blocks, blocks);
  assert.deepEqual(p.selections, selections);
  const scene = p.scenes[0]!;
  assert.ok("shots" in scene);
  for (const index of [0, 2]) {
    const [resolved] = resolvePropStates(scene.shots[index]!, bundle.props);
    assert.ok(resolved?.referenceFile && resolved.referenceId === reference.id);
    assert.equal(sha256(await readFile(join(world, resolved.referenceFile))), sha256(boxImage));
  }
  assert.ok(p.timeline?.status === "ready");
  assert.ok(localTakes.every(id => p.takeMediaInfo[id]?.mediaInfo.hasAudio === false));
} finally {
  await store.close();
}

await rehearseCut(world, firstCut, { ffmpeg, ffprobe }, (plan, copy, cut) => {
  const path = join(profile, "supper-" + cut + ".mp4");
  run(buildFfmpegArgs(plan, copy, path, "", []));
  verify(path, cut);
  if (check) checkWords(path);
  console.log("Verified 228 pictures and three sound cues", path);
}, reviewReturn);
if (reviewReturn) {
  console.log("Simulated return ready. No live order or spend. Open Supper · Offline return → The Letter → Supper → Film workflow → Takes.");
  console.log("Practice profile", profile);
}

function hear(input: Buffer) {
  const helper = join(resources, "speech/alignment/Arke.LocalAlignment.exe");
  const whisper = resolve(process.env.ARKE_SUPPER_WHISPER ?? join(model, "../whisper-base-en/ggml-base.en.bin"));
  const result = JSON.parse(execFileSync(helper, ["--model", whisper], {
    input, windowsHide: true, timeout: 60000, encoding: "utf8",
  }));
  assert.equal(result.status, 200, result.detail);
  return AcousticWordsSchema.parse(result.data);
}

// A single pass over the film can miss the reply after the pause. Check each
// decoded cue independently. checkSound still covers the gaps and both channels.
function checkWords(path: string) {
  const pcm = run(["-i", path, "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"]);
  const offset = (frame: number) => 2 * Math.round(frame * 16000 / fps);
  for (const line of lines) {
    const [performanceId, startFrame, endFrame] = cues[line.cue]!;
    const input = pcm.subarray(offset(startFrame), offset(endFrame));
    const heard = hear(input);
    const cue = { performanceId, speaker: line.speaker, text: line.text, startFrame, endFrame, wholeReading: true };
    const comparison = compareReturnWords([cue], heard.words.map(word => ({
      text: word.text, probability: word.probability,
      frame: startFrame + Math.floor(word.startSec * fps),
      endFrame: startFrame + Math.ceil(word.endSec * fps),
    })));
    console.log(line.name, `[${startFrame}, ${endFrame})`, heard.text);
    assert.equal(comparison.unavailable, undefined);
    assert.deepEqual(comparison.differences, [], "Listen to the exported line and check the local transcript for " + line.name);
  }
}

function verify(path: string, cut: number) {
  const frames = grey(path), pixels = 64 * 36;
  assert.equal(frames.length, 228 * pixels);
  for (let f = 0; f < 228; f++) {
    const shot = f < cut ? 0 : f < 120 ? 1 : f < 156 ? 2 : 3;
    const source = f - [0, reactionStart, 120, 156][shot]!;
    let error = 0;
    for (let i = 0; i < pixels; i++) {
      error += Math.abs(frames[f * pixels + i]! - pictures[shot]![source * pixels + i]!);
    }
    assert.ok(error / pixels < 4, "Wrong picture at frame " + f);
  }
  // The film places a mono recording at full level on each channel.
  for (const channel of ["FL", "FR"]) {
    const sound = run(["-i", path, "-af", "pan=mono|c0=" + channel, "-ar", "48000", "-f", "s16le", "pipe:1"]);
    checkSound(sound);
    // Prove that playing Mira a second time in place of Niko fails this same check.
    originals[0]!.copy(sound, cues[2][1] * 4000, 0, originals[2]!.length);
    assert.throws(() => checkSound(sound), /Check timing and sound/);
  }
}

function checkSound(sound: Buffer) {
  // 48 kHz mono, two bytes per sample, 24 fps. AAC can pad the last packet.
  assert.ok(sound.length >= 228 * 4000 && sound.length < 229 * 4000);
  for (let f = 0; f < 228; f++) {
    if (!cues.some(([, start, end]) => f >= start && f < end)) {
      // Ignore AAC ringing at the edges of the silent frames.
      for (let n = 250; n < 1750; n++) assert.ok(Math.abs(sound.readInt16LE(f * 4000 + n * 2)) < 200, "Unexpected sound at frame " + f);
    }
  }
  for (const [i, [name, start]] of cues.entries()) {
    const original = originals[i]!;
    let xx = 0, xy = 0, yy = 0;
    for (let n = 0; n < original.length; n += 2) {
      const x = original.readInt16LE(n), y = sound.readInt16LE(start * 4000 + n);
      xx += x * x;
      xy += x * y;
      yy += y * y;
    }
    assert.ok(xy / Math.sqrt(xx * yy) > .97, "Check timing and sound for " + name);
    assert.ok(yy / xx > .3 && yy / xx < 1.6, "Check level or doubled sound for " + name);
  }
}
