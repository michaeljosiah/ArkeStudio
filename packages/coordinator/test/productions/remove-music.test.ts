import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { estimateMicroUsd, newId, removeMusicCommands, storyTimelineFingerprint, ulid, type DomainEvent, type Job, type ProductionBundle, type TimelineClip, type TimelineCommand } from "@arke-studio/contracts";
import { SHIPPED_MANIFEST } from "@arke-studio/providers";
import { fileArtifact } from "../../src/artifacts/filing.js";
import { clipMusicCommands } from "../../src/commands/clip-music.js";
import type { MediaProbe } from "../../src/media/probe.js";
import { REMOVE_MUSIC_MODEL, removeClipMusic, type RemoveMusicDeps } from "../../src/productions/remove-music.js";
import { applyTimelineCommand } from "../../src/productions/timeline.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { DIALOGUE_STEM_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/** Remove music in the Cut (issue 3564): priced, separated against its token, filed and placed as one edit. */
const PRODUCTION = "saltlight";
const row = SHIPPED_MANIFEST.models.find(model => model.id === REMOVE_MUSIC_MODEL)!;
const productionOf = (store: WorldStore): ProductionBundle => store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
const timelineOf = (store: WorldStore) => {
  const timeline = productionOf(store).timeline;
  assert.ok(timeline?.status === "ready");
  return timeline.timeline;
};
const clipOf = (store: WorldStore, id: string): TimelineClip | undefined => timelineOf(store).tracks.flatMap(track => track.clips).find(clip => clip.id === id);

async function cut(options: { lengthSec?: number; hasAudio?: boolean } = {}) {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const lengthSec = options.lengthSec ?? 12;
  // A video's container length, and the MP3 cut from it a few milliseconds longer, as LAME makes it.
  const probe: MediaProbe = {
    durationSec: async () => lengthSec,
    info: async (path) => path.endsWith(".mp3") ? { durationSec: 12.02, hasAudio: true } : { durationSec: lengthSec, hasAudio: options.hasAudio ?? true },
  };
  const source = join(store.dir, "club-take.mp4");
  await writeFile(source, "club take with a band under it");
  const filed = await fileArtifact(store, { sourcePath: source, mediaProbe: probe, production: PRODUCTION });
  assert.ok(filed.outcome === "filed");
  const video = filed.artifact;
  await applyTimelineCommand(store, PRODUCTION, {
    kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
    commands: [{ kind: "place", trackId: "tr_picture", clip: { id: "cl_video", startFrame: 24, durationFrames: 120, sourceInFrames: 48,
      source: { kind: "artifact", artifactId: video.id, label: "Club take" } } }],
  });
  const sent: EnqueueInput[] = [];
  const encoded: string[][] = [];
  const deps: RemoveMusicDeps = {
    worldId: store.worldId, models: SHIPPED_MANIFEST.models, mediaProbe: probe,
    ffmpeg: { slateFont: "", run: async (args) => { encoded.push(args); await writeFile(args.at(-1)!, "ID3 the clip's sound"); } },
    enqueue: async (input) => {
      sent.push(input);
      await mkdir(join(store.dir, input.landing!.dir), { recursive: true });
      await writeFile(join(store.dir, input.landing!.dir, input.landing!.name!), "RIFF the dialogue alone");
      return newId("jb");
    },
    waitForJob: async (jobId) => {
      const input = sent.at(-1)!;
      return { id: jobId, status: "succeeded", params: input.params, estimatedMicroUsd: input.estimatedMicroUsd,
        landedFiles: [`${input.landing!.dir}/${input.landing!.name!}`] } as unknown as Job;
    },
  };
  return { store, video, sent, encoded, deps, probe };
}

async function quoted(store: WorldStore, deps: RemoveMusicDeps, clipId: `cl_${string}` = "cl_video") {
  const result = await removeClipMusic(store, PRODUCTION, { clipId, quoteOnly: true }, deps);
  assert.ok(result.disposition === "quoted");
  return result.quote;
}

describe("Remove music in the Cut (issue 3564)", () => {
  it("prices the clip's whole reach by its seconds and sends nothing until pressed with the token", async () => {
    const { store, sent, deps } = await cut();
    const quote = await quoted(store, deps);
    assert.equal(quote.durationSec, 12, "the clip can reach all twelve seconds of its file");
    assert.equal(quote.estimatedMicroUsd, estimateMicroUsd(row, { durationSec: 13 }), "its whole seconds and one more");
    const stale = await removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: "not-the-token" }, deps);
    assert.equal(stale.disposition, "quoted", "a press against another quote is quoted again, never sent");
    assert.equal(sent.length, 0);
  });

  it("cuts the sound to MP3 in the world, sends it as one separation, files the dialogue and places it under the muted picture", async () => {
    const { store, video, sent, encoded, deps } = await cut();
    const quote = await quoted(store, deps);
    const running: string[] = [];
    const made = await removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, { ...deps, onRunning: () => running.push("running") });
    assert.ok(made.disposition === "made");
    assert.equal(made.placed, true);
    assert.deepEqual(running, ["running"]);
    // The file the clip plays, from where its in-point is counted, as MP3: a WAV fails Higgsfield's upload.
    const args = encoded[0]!;
    assert.equal(args[args.indexOf("-ss") + 1], "0.000");
    assert.equal(args[args.indexOf("-t") + 1], "12.000");
    assert.equal(args[args.indexOf("-i") + 1], join(store.dir, "artifacts", video.file));
    for (const [flag, value] of [["-c:a", "libmp3lame"], ["-b:a", "320k"], ["-ar", "44100"], ["-ac", "2"]] as const) assert.equal(args[args.indexOf(flag) + 1], value);
    const input = sent[0]!;
    assert.deepEqual([input.capability, input.provider, input.model, input.target], ["sound-separation", "higgsfield", REMOVE_MUSIC_MODEL, { kind: "clip-stem", id: "cl_video" }]);
    assert.equal(input.estimatedMicroUsd, quote.estimatedMicroUsd, "the job carries the price the person saw");
    const [binding] = input.params["referenceMedia"] as Array<{ file: string; hash: string; durationSec: number }>;
    assert.match(binding!.file, /^\.staging\/remove-music\/saltlight\/.+\.mp3$/);
    assert.equal(binding!.durationSec, 12.02, "bound at the cut's own measured length");
    assert.equal(binding!.hash, `sha256:${createHash("sha256").update("ID3 the clip's sound").digest("hex")}`);
    assert.match(String(input.params["prompt"]), /Separate the dialogue from the background music/);
    await assert.rejects(access(join(store.dir, binding!.file)), "the cut is let go once the job is done with it");

    const artifact = store.getBundle().artifacts.find(candidate => candidate.id === made.artifactId)!;
    assert.equal(artifact.production, PRODUCTION);
    assert.equal(artifact.kind, "audio");
    assert.ok(artifact.generation?.source === "stem");
    assert.deepEqual([artifact.generation.kept, artifact.generation.from, artifact.generation.inSec, artifact.generation.durationSec],
      ["dialogue", { kind: "artifact", artifactId: video.id }, 0, 12]);
    assert.ok((await readWorldMeta(store.dir)).schemaVersion >= DIALOGUE_STEM_SCHEMA_VERSION);

    assert.equal(clipOf(store, "cl_video")!.audio, "mute", "the picture's own sound is muted");
    const dialogueTrack = timelineOf(store).tracks.find(track => track.kind === "dialogue")!;
    const dialogue = dialogueTrack.clips[0]!;
    assert.deepEqual([dialogue.startFrame, dialogue.durationFrames, dialogue.sourceInFrames, dialogue.role], [24, 120, 48, "dialogue"],
      "at the clip's start and in-point, in step with the picture");
    assert.deepEqual(dialogue.source, { kind: "artifact", artifactId: artifact.id, label: "Club take · dialogue" });
    const entry = timelineOf(store).history.undo.at(-1);
    assert.equal(entry?.kind === "change" ? entry.label : null, "Remove music", "one Undo step, named");

    // One Undo takes the placement back; the dialogue stays on the shelf.
    await applyTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: timelineOf(store).revision });
    assert.equal(clipOf(store, "cl_video")!.audio, undefined);
    assert.equal(clipOf(store, dialogue.id), undefined);
    assert.ok(store.getBundle().artifacts.some(candidate => candidate.id === artifact.id));
  });

  it("puts the dialogue in a sound clip's own place, with its level", async () => {
    const { store, deps } = await cut();
    await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
      commands: [{ kind: "detach-audio", clipId: "cl_video", newClipId: "cl_sound", newTrack: true }, { kind: "set-clip-gain", clipId: "cl_sound", gainDb: -4 }] });
    const before = timelineOf(store).tracks.find(track => track.clips.some(clip => clip.id === "cl_sound"))!;
    const quote = await quoted(store, deps, "cl_sound");
    const made = await removeClipMusic(store, PRODUCTION, { clipId: "cl_sound", quoteToken: quote.token }, deps);
    assert.ok(made.disposition === "made" && made.placed);
    const track = timelineOf(store).tracks.find(candidate => candidate.id === before.id)!;
    assert.equal(track.clips.length, 1);
    const [dialogue] = track.clips;
    assert.notEqual(dialogue!.id, "cl_sound");
    assert.deepEqual([dialogue!.startFrame, dialogue!.durationFrames, dialogue!.sourceInFrames, dialogue!.gainDb, dialogue!.role], [24, 120, 48, -4, "dialogue"]);
    assert.ok(dialogue!.source.kind === "artifact" && dialogue!.source.artifactId === made.artifactId);
  });

  it("sends only the clip's own span of a file longer than the route takes, and places it from its own zero", async () => {
    const { store, sent, encoded, deps } = await cut({ lengthSec: 600 });
    const quote = await quoted(store, deps);
    assert.equal(quote.durationSec, 5, "120 frames at 24 fps");
    const made = await removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, deps);
    assert.ok(made.disposition === "made" && made.placed);
    assert.equal(encoded[0]![encoded[0]!.indexOf("-ss") + 1], "2.000", "from the clip's in-point, 48 frames in");
    assert.equal(sent[0]!.params["durationSec"], 5);
    const dialogue = timelineOf(store).tracks.find(track => track.kind === "dialogue")!.clips[0]!;
    assert.equal(dialogue.sourceInFrames, 0);
  });

  it("says why a clip has nothing to separate", async () => {
    const silent = await cut({ hasAudio: false });
    await assert.rejects(removeClipMusic(silent.store, PRODUCTION, { clipId: "cl_video", quoteOnly: true }, silent.deps), /no sound/);
    const { store, deps } = await cut();
    await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
      commands: [{ kind: "set-clip-audio", clipId: "cl_video", audio: "mute" }] });
    await assert.rejects(removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteOnly: true }, deps), /muted/);
    await assert.rejects(removeClipMusic(store, PRODUCTION, { clipId: "cl_gone", quoteOnly: true }, deps), /no longer in the Cut/);
  });

  it("refuses to send while Higgsfield is not ready, before anything is cut", async () => {
    const { store, sent, encoded, deps } = await cut();
    const quote = await quoted(store, deps);
    await assert.rejects(removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, { ...deps, unavailable: () => "Higgsfield is not ready. Check it in Settings" }),
      /not ready/);
    assert.equal(sent.length + encoded.length, 0);
  });

  it("files a separation paid for and landed before the process stopped, and waits for one still running, buying nothing again", async () => {
    const { store, video, sent, encoded, deps } = await cut();
    const quote = await quoted(store, deps);
    await mkdir(join(store.dir, ".staging/remove-music/saltlight"), { recursive: true });
    await writeFile(join(store.dir, ".staging/remove-music/saltlight/paid.wav"), "RIFF paid for");
    const paid = { id: newId("jb"), status: "succeeded", target: { kind: "clip-stem", id: "cl_video" }, worldId: store.worldId, productionId: PRODUCTION,
      provider: "higgsfield", model: REMOVE_MUSIC_MODEL, estimatedMicroUsd: quote.estimatedMicroUsd,
      params: { prompt: "Separate.", clipId: "cl_video", from: { kind: "artifact", artifactId: video.id }, path: `artifacts/${video.file}`, inSec: 0, durationSec: 12 },
      landedFiles: [".staging/remove-music/saltlight/paid.wav"] } as unknown as Job;
    const made = await removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, { ...deps, jobs: (match) => [paid].filter(match) });
    assert.ok(made.disposition === "made" && made.placed);
    assert.equal(sent.length + encoded.length, 0, "nothing is cut or sent again");
    assert.equal(store.getBundle().artifacts.find(candidate => candidate.id === made.artifactId)?.generation?.source === "stem", true);

    const second = await cut();
    const again = await quoted(second.store, second.deps);
    const runningJob = { ...paid, id: newId("jb"), status: "running", worldId: second.store.worldId,
      params: { ...paid.params, from: { kind: "artifact", artifactId: second.video.id }, path: `artifacts/${second.video.file}` } } as unknown as Job;
    const waited: string[] = [];
    await mkdir(join(second.store.dir, ".staging/remove-music/saltlight"), { recursive: true });
    await writeFile(join(second.store.dir, ".staging/remove-music/saltlight/paid.wav"), "RIFF paid for");
    const result = await removeClipMusic(second.store, PRODUCTION, { clipId: "cl_video", quoteToken: again.token }, {
      ...second.deps, jobs: (match) => [runningJob].filter(match),
      waitForJob: async (jobId) => { waited.push(jobId); return { ...runningJob, status: "succeeded" } as Job; },
    });
    assert.ok(result.disposition === "made");
    assert.deepEqual(waited, [runningJob.id], "the press waits on the separation already running");
    assert.equal(second.sent.length, 0);
  });

  it("answers every press with its own event, a closed world included, so the menu and the Cut's line never wait", async () => {
    const { store, deps } = await cut();
    const events: DomainEvent[] = [];
    const module = clipMusicCommands({ openStore: () => undefined, emit: event => events.push(event), nowIso: () => "2026-12-09T12:00:00.000Z",
      refreshWorldSnapshot: async () => {} }, { manifest: () => SHIPPED_MANIFEST, app: () => { throw new Error("not read"); }, ffmpeg: deps.ffmpeg,
      mediaProbe: deps.mediaProbe, enqueue: async () => ({ jobIds: [] }), waitForJob: deps.waitForJob, jobs: () => [], stillOpen: () => false,
      stopping: new AbortController().signal });
    assert.equal(module["remove-clip-music"].scope, "any-world");
    const requestId = ulid();
    await module["remove-clip-music"].handle({ kind: "remove-clip-music", requestId, worldId: store.worldId, productionId: PRODUCTION, clipId: "cl_video", quoteOnly: true });
    assert.deepEqual(events.map(event => event.type === "clip.music" ? [event.requestId, event.disposition, event.reason] : null),
      [[requestId, "refused", "That world is not open"]]);
  });

  it("keeps the dialogue on the shelf, and says so, when the clip changed while it was made", async () => {
    const { store, deps } = await cut();
    const quote = await quoted(store, deps);
    const made = await removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, {
      ...deps,
      waitForJob: async (jobId) => {
        const job = await deps.waitForJob(jobId);
        await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
          commands: [{ kind: "delete", clipId: "cl_video" }] });
        return job;
      },
    });
    assert.ok(made.disposition === "made");
    assert.equal(made.placed, false);
    assert.match(made.reason ?? "", /no longer in the Cut\. The dialogue is on the production's shelf/);
    assert.ok(store.getBundle().artifacts.some(candidate => candidate.id === made.artifactId));
    assert.equal(await readFile(join(store.dir, "productions", PRODUCTION, "timeline.json"), "utf8").then(raw => raw.includes(made.artifactId)), false);
  });
});

describe("codex round 1 on PR 3565", () => {
  it("stops waiting when the Studio stops, so its command ends, and leaves the job and its recording for the next press", async () => {
    const { store, sent, deps } = await cut();
    const quote = await quoted(store, deps);
    const stopping = new AbortController();
    const waiting: string[] = [];
    const run = removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, {
      ...deps, signal: stopping.signal, onRunning: () => { waiting.push("running"); stopping.abort(new Error("Local runtimes are stopping.")); },
      // A separation that would take minutes: it ends only if the wait is let go.
      waitForJob: (_jobId, signal) => new Promise((_resolve, reject) => {
        if (signal?.aborted) reject(signal.reason); else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    });
    await assert.rejects(run, /Stopped waiting\. The separation carries on, and the next press files it/);
    assert.deepEqual(waiting, ["running"]);
    assert.equal(sent.length, 1, "the job was queued and is left in the queue");
    const [binding] = sent[0]!.params["referenceMedia"] as Array<{ file: string }>;
    await access(join(store.dir, binding!.file));
  });

  it("joins a second press on the same stretch to the first, buying it once", async () => {
    const { store, sent, encoded, deps } = await cut();
    const quote = await quoted(store, deps);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const running = new Map();
    const said: string[] = [];
    const slow: RemoveMusicDeps = { ...deps, running, onRunning: () => said.push("running"),
      // The first press is still cutting its MP3 when the second arrives.
      ffmpeg: { slateFont: "", run: async (args) => { await gate; return deps.ffmpeg!.run(args, () => {}, new AbortController().signal); } } };
    const first = removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, slow);
    const second = removeClipMusic(store, PRODUCTION, { clipId: "cl_video", quoteToken: quote.token }, slow);
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.ok(a.disposition === "made" && b.disposition === "made");
    assert.equal(a.artifactId, b.artifactId);
    assert.equal(sent.length, 1, "one separation was bought");
    assert.equal(encoded.length, 1);
    assert.equal(running.size, 0, "the press is let go once it ends");
    assert.deepEqual(said, ["running", "running"], "both presses say it is running");
  });

  it("lays the dialogue only on a Dialogue track that plays its clips as they are", async () => {
    const { store } = await cut();
    const timeline = () => timelineOf(store);
    const write = (commands: TimelineCommand[]) =>
      applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timeline().revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)), commands });
    await write([{ kind: "add-track", trackId: "tr_quiet", trackKind: "dialogue", name: "Quiet", defaultRole: "dialogue" }]);
    await write([{ kind: "set-track", trackId: "tr_quiet", levelDb: -60 }]);
    const source = { track: timeline().tracks.find(track => track.id === "tr_picture")!, clip: clipOf(store, "cl_video")!, stemInFrames: 48 };
    const onQuiet = removeMusicCommands(timeline(), source, "ar_01J8G0000000000000000000ZZ", "Dialogue", "cl_new");
    assert.equal(onQuiet[0]!.kind, "add-track", "a track at −60 dB is passed over for a new one");
    assert.ok(onQuiet[1]!.kind === "place" && onQuiet[1]!.trackId !== "tr_quiet");
    await write([{ kind: "set-track", trackId: "tr_quiet", levelDb: 0 }]);
    const onLevel = removeMusicCommands(timeline(), source, "ar_01J8G0000000000000000000ZZ", "Dialogue", "cl_new");
    assert.ok(onLevel[0]!.kind === "place" && onLevel[0]!.trackId === "tr_quiet", "at 0 dB with no rides it is reused");
    await write([{ kind: "set-track", trackId: "tr_quiet", muted: true }]);
    assert.equal(removeMusicCommands(timeline(), source, "ar_01J8G0000000000000000000ZZ", "Dialogue", "cl_new")[0]!.kind, "add-track", "nor a muted one");
  });
});
