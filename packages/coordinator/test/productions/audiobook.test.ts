import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ChapterAudiobookSchema,
  audiobookBlockOptions,
  audiobookBlocks,
  audiobookDoorLine,
  audiobookHeading,
  audiobookRowLabel,
  audiobookTextHash,
  billableCharacters,
  castParagraphHashes,
  chapterParagraphs,
  normalizeSpeechText,
  paragraphHash,
  quoteSpeech,
  speechInputFits,
  type Job,
  type ChapterVoices,
  type ClientMessage,
  type DomainEvent,
  type ManifestModel,
  type VoiceCandidate,
} from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { geminiSpeechModel } from "@arke-studio/providers";
import { devCipher } from "../../src/credentials/dev-cipher.js";
import { assignReaders, audiobookBookPath, audiobookPath, legacyAudiobookPath, emptyAudiobook, writeAudiobook } from "../../src/productions/audiobook.js";
import { checkDirection, directionPlan, renderParts } from "../../src/voice/direction.js";
import { verifyDirections, type DirectionDeriver, type DirectableBlock } from "../../src/productions/audiobook-direction.js";
import { bookPriceLines } from "../../src/productions/audiobook-book.js";
import { listeningFixture } from "../extensions/listening.js";
import { listeningCopy, type ListeningHost } from "../../src/extensions/listening.js";
import { chapterPriceToken, chapterRoom, prepareChapter, priorPartJob, type PartIdentity } from "../../src/productions/audiobook-run.js";
import { anyNarrator } from "../../src/productions/audiobook-listening.js";
import { hearAudiobookLine } from "../../src/productions/audiobook-hear.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { fileGeneratedArtifact } from "../../src/artifacts/filing.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import type { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * A chapter read into kept takes (design turn 146, SPEC-047 R-16..R-19): every block that is
 * not made, in reading order, filed as the production's artifacts and written into the record
 * block by block; a second press makes nothing; a cloud voice is priced once and named before
 * anything leaves; and under `cast` a moved cast refuses the run rather than voicing a line the
 * door never said would fall to the narrator.
 */
const CLOCK = "2026-09-14T09:00:00.000Z";
const LEDGER = "the-ledger-of-nights";
const SPAN = "kept in a hand that changes every generation";
const ELEVEN: ManifestModel = {
  id: "eleven_multilingual_v2",
  provider: "elevenlabs",
  capability: "voice-tts",
  displayName: "ElevenLabs",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 5000, audioFormat: "mp3" },
  pricing: { kind: "perCharacter", microUsdPerCharacter: 300 },
};
const KOKORO: ManifestModel = {
  id: "kokoro-82m",
  provider: "kokoro",
  capability: "voice-tts",
  displayName: "Kokoro",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 5000, audioFormat: "wav" },
  pricing: { kind: "unmetered" },
  // The shipped row's cadence: measured and urgent as speeds, nothing else (SPEC-047 R-9).
  cadence: { deliveries: ["measured", "urgent"], speed: null, pause: "unsupported", emphasis: "unsupported", breath: "unsupported", outputTimestamps: "none",
    deliveryMappings: { measured: { settings: { speed: 0.92 } }, urgent: { settings: { speed: 1.15 } } } },
};
/** A reader that bills by the byte, as the shipped Fish row does (SPEC-046 R-8). */
const FISH: ManifestModel = {
  id: "fish-s2.1-pro",
  provider: "fishaudio",
  capability: "voice-tts",
  displayName: "Fish Audio S2.1 Pro",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 2000, audioFormat: "wav" },
  pricing: { kind: "perCharacter", microUsdPerCharacter: 15, unit: "utf8-byte" },
};
/** The shipped Eleven v3 row, as the manifest declares it: every delivery, a phrase as a tag, cues as tags. */
const V3: ManifestModel = {
  id: "eleven-v3",
  provider: "elevenlabs",
  capability: "voice-tts",
  displayName: "Eleven v3",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 5000, audioFormat: "mp3" },
  pricing: { kind: "perCharacter", microUsdPerCharacter: 100 },
  cadence: {
    deliveries: ["measured", "whispered", "breaking", "cold", "warm", "urgent"],
    speed: { min: 0.7, max: 1.2 },
    pause: "best-effort-audio-tag",
    emphasis: "best-effort-capitalization",
    breath: "best-effort-audio-tag",
    outputTimestamps: "none",
    phrase: "best-effort-tag",
    deliveryMappings: { measured: { settings: { stability: 0.5 } }, whispered: { settings: { stability: 0.5 }, tag: "whispers" }, cold: { settings: { stability: 1 }, tag: "coldly" } },
  },
};
const LOW_TIDE: VoiceCandidate = { provider: "elevenlabs", model: ELEVEN.id, voiceId: "v_8Kq2", label: "Low tide", attributes: [], local: false, canClone: false };
const HARBOUR: VoiceCandidate = { provider: "fishaudio", model: FISH.id, voiceId: "fv_harbour", label: "Harbour", attributes: [], local: false, canClone: false };
const castRecord = (hash: string): ChapterVoices => ({
  version: 4,
  hash,
  derivedAt: CLOCK,
  passes: 1,
  dropped: 0,
  omitted: 0,
  lines: [{ speaker: "Maren Kest", sheet: "maren-kest", paragraph: 0, occurrence: 0, quote: SPAN }],
});

function wav(seconds = 8 / 24_000): Uint8Array {
  const samples = Math.round(seconds * 24_000);
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(out.length - 8, 4);
  out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(24_000, 24);
  out.writeUInt32LE(48_000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(samples * 2, 40);
  return new Uint8Array(out);
}

type Finished = Extract<DomainEvent, { type: "audiobook.finished" }>;
type Progress = Extract<DomainEvent, { type: "audiobook.progress" }>;
type Priced = Extract<DomainEvent, { type: "audiobook.priced" }>;

async function withHarness(
  input: {
    cloud?: readonly VoiceCandidate[];
    fish?: readonly VoiceCandidate[];
    castHash?: string;
    /** Edits to the world's copy before it is loaded: a cloned voice, a sheet's voice. */
    before?: (worldDir: string) => Promise<void>;
    /** Records written once the world is read and before it is watched: a second chapter's cast, keyed to the hash the scan gave it. */
    seed?: (worldDir: string, bundle: import("@arke-studio/contracts").WorldBundle) => Promise<void>;
    /** A composition without voice at all. */
    voiceless?: boolean;
    cloudOnly?: boolean;
    /** The sidecar's synthesis, when a test needs to watch it or hold it. */
    synthesize?: (request: { voiceId: string; text: string }, options?: { signal?: AbortSignal }) => Promise<Uint8Array>;
    /** A measurement for every filed take, so a test can see a restored file measured afresh. */
    durations?: () => number;
    /** The direction model seam: what the model would say of a chapter's blocks. */
    direction?: DirectionDeriver;
    /** The manifest's voice rows, when a test needs a narrator the manifest lacks. */
    models?: readonly ManifestModel[];
    /** The engine's own voices, when a test needs a second local narrator. */
    localVoices?: Array<{ id: string; label: string; attributes: string[] }>;
    /** Counts every vendor voice list asked for, as a provider would see the calls. */
    lists?: { count: number };
    /** The cast's model seam (turn 130): what the model would say are a chapter's lines. */
    voices?: import("../../src/productions/voices.js").VoicesDeriver;
    /** What the local runtimes answer when they are asked, as the start-up probe asks them. */
    validators?: ConstructorParameters<typeof Coordinator>[0]["validators"];
  },
  run: (h: {
    root: string;
    worldDir: string;
    provider: FsWorldProvider;
    store: WorldStore;
    events: DomainEvent[];
    spoken: string[];
    /** Every request the sidecar was sent, with the settings beside the words. */
    requests: Array<{ text: string; params?: Record<string, number> }>;
    send: (message: ClientMessage) => Promise<void>;
    bundle: () => import("@arke-studio/contracts").WorldBundle;
    reload: () => Promise<void>;
    /** What a window connecting now would be told first: the runs going and the cards held. */
    replay: () => DomainEvent[];
    /** What every refresh of the world told the windows was still going, in order. */
    refreshes: DomainEvent[][];
    /** A provider answering mid-session that its credential no longer works: a 402, a revoked key. */
    fault: (provider: import("@arke-studio/contracts").ProviderId, message: string) => void;
    /** The local runtimes asked again, as the probe does on its tick. */
    probeLocal: () => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const { root, worldDir } = await makeTempRoot();
  await input.before?.(worldDir);
  const castDir = join(worldDir, "productions", LEDGER, ".voices");
  await mkdir(castDir, { recursive: true });
  const provider = new FsWorldProvider(root, { clock: () => CLOCK });
  await provider.loadWorld(WORLD_ID);
  const store = provider.openStore?.();
  assert.ok(store);
  const chapter = store.getBundle().productions.find((p) => p.meta.id === LEDGER)?.chapters.find((c) => c.id === "neap");
  assert.ok(chapter?.bodyHash, "the fixture's chapter carries its prose hash");
  await writeFile(join(castDir, "01-neap.json"), JSON.stringify(castRecord(input.castHash ?? chapter.bodyHash)), "utf8");
  await input.seed?.(worldDir, store.getBundle());
  await store.reload();
  const events: DomainEvent[] = [];
  const spoken: string[] = [];
  const requests: Array<{ text: string; params?: Record<string, number> }> = [];
  const coordinator = new Coordinator({
    provider,
    adapter: null,
    changeLogPath: join(root, "logs", "changes.jsonl"),
    appVersion: "test",
    appRoot: root,
    cipher: devCipher(),
    credentialsFileName: "credentials.dev.dat",
    manifest: { manifestVersion: 1, generated: "2026-09-14", models: [...(input.models ?? [ELEVEN, KOKORO, FISH])] },
    observeEvent: (event) => events.push(event),
    ...(input.durations ? { mediaProbe: { durationSec: async () => input.durations!(), info: async () => ({ durationSec: input.durations!(), hasAudio: true }) } } : {}),
    ...(input.direction ? { directionDeriver: input.direction } : {}),
    ...(input.voices ? { voicesDeriver: input.voices } : {}),
    ...(input.validators ? { validators: input.validators } : {}),
    ...(input.voiceless
      ? {}
      : {
          voice: {
            sidecar: input.cloudOnly ? null : {
              health: async () => ({ engineStatus: { kokoro: { ready: true } } }),
              listVoices: async () => input.localVoices ?? [{ id: "bm_george", label: "George", attributes: [] }],
              synthesize: async (request: { voiceId: string; text: string; params?: Record<string, number> }, options?: { signal?: AbortSignal }) => {
                spoken.push(request.text);
                requests.push({ text: request.text, ...(request.params !== undefined ? { params: request.params } : {}) });
                return input.synthesize ? input.synthesize(request, options) : wav(input.durations?.());
              },
              transcribe: async () => ({ text: "" }),
            } as never,
            localPresets: [],
            cloudSources: [
              { provider: "elevenlabs", list: async () => { if (input.lists) input.lists.count += 1; return [...(input.cloud ?? [])]; } },
              { provider: "fishaudio", list: async () => { if (input.lists) input.lists.count += 1; return [...(input.fish ?? [])]; } },
            ],
            hostedReaders: [{ provider: "fishaudio", model: FISH.id }],
          },
        }),
  });
  const send = (message: ClientMessage) =>
    coordinator.dispatch(message);
  // A refresh sends the snapshot and then replays every run on the register: what the replay
  // held at each refresh is what a window was told, so it is kept for the tests to read.
  const refreshes: DomainEvent[][] = [];
  let providersRead: Promise<void> | undefined;
  const replay = () => coordinator.serverApplication.getInitialEvents!();
  coordinator.serverApplication.attachTransport({
    broadcast() {},
    broadcastSnapshot() { refreshes.push(replay()); },
  });
  try {
    await run({
      root,
      worldDir,
      provider,
      store,
      events,
      spoken,
      requests,
      send,
      bundle: () => provider.openStore!()!.getBundle(),
      reload: async () => {
        await provider.openStore!()!.reload();
      },
      replay,
      refreshes,
      fault: (provider, message) => coordinator.reportProviderFault(provider, message),
      probeLocal: async () => {
        // `start()` reads the keyless providers in before its probe asks them; the harness never starts.
        providersRead ??= coordinator["providerService"].init();
        await providersRead;
        await coordinator["revalidateLocalRuntimes"]();
      },
    });
  } finally {
    await provider.close();
  }
}

const read = (send: (message: ClientMessage) => Promise<void>, extra: { confirmationToken?: string; voiceUploadConfirmedFor?: string; chapterFile?: string; blocks?: string[]; castFirst?: true } = {}) =>
  send({ kind: "read-audiobook-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", ...extra });
const recordPath = (worldDir: string, chapterFile = "01-neap") => join(worldDir, "productions", LEDGER, ".audiobook", "chapters", `${chapterFile}.json`);
const readRecord = async (worldDir: string, chapterFile = "01-neap") => ChapterAudiobookSchema.parse(JSON.parse(await readFile(recordPath(worldDir, chapterFile), "utf8")));

describe("a part already in the queue (codex on PR 1180)", () => {
  const identity: PartIdentity = { productionId: LEDGER, chapterId: "neap", block: "p0.0", textHash: "text-v1:abc", provider: "elevenlabs", model: ELEVEN.id, voiceId: "v_8Kq2", parts: 1, directionHash: null };
  const job = (id: string, status: string, extra: Record<string, unknown> = {}, params: Record<string, unknown> = {}) =>
    ({
      id,
      status,
      provider: "elevenlabs",
      model: ELEVEN.id,
      target: { kind: "voice-preview", id: "x" },
      params: { purpose: "audiobook", productionId: LEDGER, chapterId: "neap", block: "p0.0", textHash: "text-v1:abc", voiceId: "v_8Kq2", part: 0, parts: 1, ...params },
      ...extra,
    }) as unknown as import("@arke-studio/contracts").Job;

  it("finds a landed job to file rather than asking for the part again", () => {
    const found = priorPartJob([job("j1", "succeeded", { landedFiles: [".staging/audiobook/x/p0-0.mp3"] })], identity, 0);
    assert.equal(found?.kind, "landed");
    assert.equal(found?.job.id, "j1");
  });

  it("waits for a job still being made, and the newest row wins over an older failure", () => {
    const found = priorPartJob([job("j1", "failed"), job("j2", "running")], identity, 0);
    assert.equal(found?.kind, "running");
    assert.equal(found?.job.id, "j2");
  });

  it("does not adopt MP3 or unknown-format jobs for a WAV read", () => {
    const wavIdentity: PartIdentity = { ...identity, audioFormat: "wav" };
    const mp3 = job("old", "succeeded", { landedFiles: ["old.mp3"] }, { audioFormat: "mp3" });
    assert.equal(priorPartJob([mp3, job("unknown", "running")], wavIdentity, 0), null);
    assert.equal(priorPartJob([job("wav", "running", {}, { audioFormat: "wav" })], wavIdentity, 0)?.kind, "running");
  });

  it("adopts bounded speech only under the same compiled words, style and part boundaries", () => {
    const compiled = { ...identity, compiledSpeechHash: "sha256:new" };
    const old = job("old", "succeeded", { landedFiles: ["old.wav"] }, { compiledSpeechHash: "sha256:old" });
    const legacy = job("legacy", "succeeded", { landedFiles: ["legacy.wav"] });
    assert.equal(priorPartJob([old, legacy], compiled, 0), null);
    const same = job("same", "succeeded", { landedFiles: ["same.wav"] }, { compiledSpeechHash: "sha256:new" });
    assert.equal(priorPartJob([old, same], compiled, 0)?.job.id, "same");
    const uncertain = job("uncertain", "submitting", {}, { compiledSpeechHash: "sha256:new" });
    assert.equal(priorPartJob([uncertain], compiled, 0)?.kind, "running", "an ambiguous matching request is held, not repeated");
    assert.equal(priorPartJob([legacy], identity, 0)?.kind, "landed", "legacy readers retain their existing recovery identity");
  });

  it("nothing usable: a failed job, another part, other words, another voice or another chapter", () => {
    assert.equal(priorPartJob([job("j1", "failed")], identity, 0), null);
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { part: 1 })], identity, 0), null);
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { textHash: "text-v1:other" })], identity, 0), null);
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { voiceId: "other" })], identity, 0), null);
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { chapterId: "slack-water" })], identity, 0), null);
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { productionId: "other" })], identity, 0), null, "another production's job is not this one's part");
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { directionHash: "direction-v1:x" })], identity, 0), null, "a job made under a direction is not the undirected part");
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] })], { ...identity, directionHash: "direction-v1:x" }, 0), null, "nor the other way round");
    assert.equal(priorPartJob([job("j1", "succeeded", { landedFiles: ["a"] }, { directionHash: "direction-v1:x" })], { ...identity, directionHash: "direction-v1:x" }, 0)?.kind, "landed");
  });
});

describe("a direction held to its block and its reader (SPEC-047 R-10)", () => {
  const GEORGE = { provider: "kokoro", model: KOKORO.id, voiceId: "bm_george", label: "George" };
  const ANNA = { provider: "elevenlabs", model: "eleven-v3", voiceId: "v_anna", label: "Anna" };
  const narration: DirectableBlock = { key: "p0.0", text: "Maren counted the bells, and the bells did not answer.", reader: GEORGE, model: KOKORO };
  const line: DirectableBlock = { key: "p1.0", text: "“That is not how it works,” she said to the water.", reader: ANNA, model: V3 };

  it("keeps what the reader can do and drops the rest, counted: a delivery, a phrase, a speed, a cue", () => {
    const verified = verifyDirections(
      {
        blocks: [
          { block: "p0.0", delivery: "whispered", phrase: "under her breath", speed: 0.9, cues: [{ kind: "pause", after: "bells,", length: "long" }] },
          { block: "p1.0", delivery: "cold", phrase: "to the water, flat", speed: 0.9, cues: [{ kind: "pause", after: "works,”", length: "long" }, { kind: "emphasis", words: "not", level: "strong" }] },
        ],
      },
      [narration, line],
    );
    assert.equal(verified.directed, 2);
    assert.deepEqual(verified.proposed["p0.0"], { delivery: "measured", speed: 1, cues: [] }, "Kokoro reads measured or urgent, takes no phrase, no speed, no pause");
    assert.equal(verified.dropped, 4, "the whisper, the phrase, the speed and the pause");
    assert.deepEqual(verified.proposed["p1.0"], {
      delivery: "cold",
      speed: 0.9,
      note: "to the water, flat",
      cues: [
        { kind: "emphasis", span: { from: 9, to: 12, text: "not" }, level: "strong" },
        { kind: "pause", at: 27, length: "long" },
      ],
    }, "cues resolve to positions in the block's words, in position order");
  });

  it("drops a cue whose words the block does not hold exactly once, a phrase over the cap, an unknown block, and counts a block left out", () => {
    const verified = verifyDirections(
      {
        blocks: [
          { block: "p1.0", delivery: "measured", phrase: "x".repeat(61), cues: [{ kind: "pause", after: "a", length: "short" }, { kind: "breath", before: "nowhere at all", action: "inhale" }] },
          { block: "p9.9", delivery: "measured" },
        ],
      },
      [narration, line],
    );
    assert.deepEqual(verified.proposed["p1.0"], { delivery: "measured", speed: 1, cues: [] });
    assert.equal(verified.directed, 1);
    assert.equal(verified.dropped, 5, "the phrase, a cue at words the block holds three times, a cue at words it does not hold, the unknown block, the block not addressed");
    assert.equal(verified.proposed["p0.0"], undefined);
  });

  it("a directed block over the reader's cap carries its tags on every part, each within the cap after rendering (R-5; codex on PR 1186)", () => {
    const text = "The bells rang once for the tide. They rang again for the ledger, and nobody had called it. Maren held the rope and did not pull.";
    const plan = directionPlan(text, {
      delivery: "whispered",
      speed: 1,
      note: "to the water",
      cues: [
        { kind: "pause", at: text.indexOf("tide.") + 5, length: "long" },
        { kind: "emphasis", span: { from: text.indexOf("nobody"), to: text.indexOf("nobody") + 6, text: "nobody" }, level: "strong" },
      ],
    });
    // A cap the first sentence fits within but not with its tags: the split at sentence ends
    // leaves a piece whose rendering runs over, and that piece is split again until it fits.
    const parts = renderParts(text, plan, V3, undefined, 120).map((part) => part.text);
    assert.ok(parts.length >= 3, `split: ${parts.length}`);
    for (const part of parts) {
      assert.ok(part.startsWith("[whispers] [to the water] "), `every part leads with the delivery's tag then the phrase's: ${part}`);
      assert.ok(part.length <= 120, `bounded after rendering: ${part.length}`);
    }
    assert.ok(parts[0]!.includes("[long pause]"), "the pause fell in the first part, where its words are");
    assert.ok(parts.some((part) => part.includes("NOBODY")), "the emphasis fell in the part that holds its words");
    assert.equal(parts.join(" ").split("[long pause]").length, 2, "and once only");
    assert.deepEqual(renderParts("Short.", plan, V3, undefined, 5000).length, 1, "one part within the cap");
    // An emphasis a seam would cut is refused, never sent with the emphasis silently gone.
    const across = directionPlan(text, { delivery: "measured", speed: 1, cues: [{ kind: "emphasis", span: { from: text.indexOf("tide."), to: text.indexOf("They") + 4, text: "tide. They" }, level: "strong" }] });
    assert.throws(() => renderParts(text, across, V3, undefined, 60), /straddles the cap's split/, "a cap whose seam falls between the two sentences the span joins");
    assert.equal(checkDirection(text, across, { ...V3, limits: { ...V3.limits, maxPromptChars: 60 } }).ok, false, "and the check that guards every write says so");
    assert.equal(checkDirection(text, across, V3).ok, true, "within a cap that holds both sentences the span is whole");
  });

  it("a paren row's tags are offered only for a line stated English, in the prompt and the verification (codex on PR 1186)", () => {
    const BREEZE: ManifestModel = {
      id: "breeze-tts-2",
      provider: "breezeblue",
      capability: "voice-tts",
      displayName: "Breeze TTS 2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxPromptChars: 1000, audioFormat: "wav" },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 40 },
      cadence: { deliveries: ["measured", "whispered"], speed: { min: 0.7, max: 1.2 }, pause: "best-effort-audio-tag", emphasis: "unsupported", breath: "best-effort-audio-tag", outputTimestamps: "none", tagSyntax: "paren",
        phrase: "best-effort-instruction", deliveryMappings: { measured: { settings: {}, instruction: "Read it evenly." }, whispered: { settings: {}, tag: "whispers" } } },
    };
    const french: DirectableBlock = { key: "p1.0", text: line.text, reader: ANNA, model: BREEZE, language: "fr" };
    const english: DirectableBlock = { ...french, language: "en" };
    const raw = { blocks: [{ block: "p1.0", delivery: "whispered", cues: [{ kind: "pause" as const, after: "works,”", length: "long" as const }] }] };
    const fr = verifyDirections(raw, [french]);
    assert.deepEqual(fr.proposed["p1.0"], { delivery: "measured", speed: 1, cues: [] }, "a French line on a paren row: no tag goes in, so no whisper and no pause");
    assert.equal(fr.dropped, 2);
    const en = verifyDirections(raw, [english]);
    assert.equal(en.proposed["p1.0"]?.delivery, "whispered");
    assert.equal(en.proposed["p1.0"]?.cues.length, 1);
    assert.equal(en.dropped, 0);
  });

  it("a speed outside the plan's range is dropped to one, and a plan that cannot place its cues keeps the rest", () => {
    const verified = verifyDirections(
      { blocks: [{ block: "p1.0", delivery: "warm", speed: 1.5, cues: [{ kind: "emphasis", words: "not how", level: "strong" }, { kind: "emphasis", words: "how it", level: "moderate" }] }] },
      [line],
    );
    assert.equal(verified.directed, 1);
    // Two overlapping spans keep the first and drop the second (design turn 184, R-52), as a
    // wording change carries them: the plan keeps what still places rather than losing both.
    assert.deepEqual(verified.proposed["p1.0"], { delivery: "measured", speed: 1, cues: [{ kind: "emphasis", span: { from: 9, to: 16, text: "not how" }, level: "strong" }] }, "warm is not in this row; the second, overlapping span went");
    assert.equal(verified.dropped, 3, "the delivery, the speed and the overlapping cue");
    const plan = directionPlan(line.text, verified.proposed["p1.0"]!);
    assert.equal(plan.delivery, "measured");
  });
});

describe("the audiobook run (turn 146)", () => {
  it("reads every block in the narrator's voice, files each take as the production's artifact, and a second press makes nothing", () =>
    withHarness({}, async ({ worldDir, events, spoken, send, bundle, refreshes }) => {
      await read(send);
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished");
      assert.equal(finished.length, 1);
      assert.equal(finished[0]!.outcome, "read", finished[0]!.reason);
      assert.ok(refreshes.length > 0, "the run refreshes the world it wrote");
      assert.equal(refreshes.at(-1)!.some((e) => e.type === "audiobook.started"), false, "the refresh after the run replays no run: it is off the register first (the door's live check on slice 3)");
      const progress = events.filter((e): e is Progress => e.type === "audiobook.progress");
      assert.ok(progress.length >= 2, "the title and at least one paragraph");
      assert.ok(progress.every((e) => e.outcome === "made"), "every block made locally");
      assert.equal(progress[0]!.block, "title", "the title is the chapter's first block (R-2)");
      assert.ok(spoken[0]!.startsWith("Chapter "), "the narrator reads the title");
      assert.equal(finished[0]!.made, progress.length);
      const takes = bundle().artifacts.filter((a) => a.generation?.source === "audiobook");
      assert.equal(takes.length, progress.length, "a take an artifact, each");
      assert.ok(takes.every((a) => a.production === LEDGER && a.kind === "audio"), "owned by the production, listed as audio");
      assert.ok(takes.every((a) => a.links.includes("neap")), "linked to the chapter");
      const record = await readRecord(worldDir);
      assert.equal(Object.keys(record.takes).length, progress.length);
      const activity = events.filter(e => e.type === "audiobook.activity").map(e => e.run);
      assert.equal(activity[0]?.phase, "queued");
      assert.equal(activity.at(-1)?.phase, "ready");
      assert.equal(activity.at(-1)?.made, Object.keys(record.takes).length);
      assert.equal(activity.at(-1)?.worldId, WORLD_ID);
      assert.equal(activity.at(-1)?.chapterFile, "01-neap");
      assert.equal(activity.at(-1)?.local, true);
      assert.equal(new Set(activity.map(run => run.id)).size, 1, "all saved blocks belong to one read operation");
      assert.ok(record.takes["title"]?.reader.provider === "kokoro");
      assert.equal(bundle().productions.find((p) => p.meta.id === LEDGER)?.chapters.find((c) => c.id === "neap")?.audiobook && "takes" in bundle().productions.find((p) => p.meta.id === LEDGER)!.chapters.find((c) => c.id === "neap")!.audiobook!, true, "the summary carries the stamp");

      const before = spoken.length;
      await read(send);
      const again = events.filter((e): e is Finished => e.type === "audiobook.finished");
      assert.equal(again.length, 2);
      assert.equal(again[1]!.outcome, "read");
      assert.equal(spoken.length, before, "nothing made twice (R-16)");
      assert.equal(bundle().artifacts.filter((a) => a.generation?.source === "audiobook").length, takes.length);
    }));

  it("a block made again is a new take beside the kept one, which stands until purged; a directed remake is another reading of the same words (R-4; issue 1190)", () =>
    withHarness({}, async ({ worldDir, events, spoken, send, bundle, store }) => {
      await read(send);
      const first = (await readRecord(worldDir)).takes["title"];
      assert.ok(first);
      const shelf = () => bundle().artifacts.filter((a) => a.generation?.source === "audiobook" && a.generation.block === "title" && a.retiredAt === undefined);
      assert.equal(shelf().length, 1);

      // Make again, nothing changed: another performance of the same words in the same voice.
      const before = spoken.length;
      await read(send, { blocks: ["title"] });
      assert.equal(spoken.length, before + 1, "the title was read again");
      const second = (await readRecord(worldDir)).takes["title"];
      assert.ok(second && second.artifactId !== first.artifactId, "the record's choice moved to a new take");
      const takes = shelf();
      assert.equal(takes.length, 2, "the earlier take stands beside the new one");
      assert.ok(takes.some((a) => a.id === first.artifactId), "the first take is still on the shelf, unretired");
      assert.notEqual(takes.find((a) => a.id === first.artifactId)?.file, takes.find((a) => a.id === second.artifactId)?.file, "two files");

      // Directed, the block reads stale; made again it is a third take, named for its direction.
      await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "urgent", speed: 1, cues: [] } });
      await read(send, { blocks: ["title"] });
      const third = (await readRecord(worldDir)).takes["title"];
      assert.ok(third && third.artifactId !== second.artifactId && third.directionHash !== undefined);
      assert.equal(shelf().length, 3);
      const generationOf = (id: string) => bundle().artifacts.find((a) => a.id === id)?.generation as { delivery?: string; remakeOf?: string } | undefined;
      assert.equal(generationOf(third.artifactId)?.delivery, "urgent");
      // Each remake is named for the take it stands beside (codex on PR 1193): the first take
      // for none, the second for the first, the third for the second.
      assert.deepEqual([generationOf(first.artifactId)?.remakeOf, generationOf(second.artifactId)?.remakeOf, generationOf(third.artifactId)?.remakeOf], [undefined, first.artifactId, second.artifactId]);
      assert.equal(events.filter((e) => e.type === "audiobook.finished").length, 3);

      // A retry of the same remake — the file landed, the record never took it — finds the
      // take it made rather than filing another; a remake with the same name is one take.
      const retried = await fileGeneratedArtifact(store, {
        sourcePath: join(store.dir, "artifacts", bundle().artifacts.find((a) => a.id === third.artifactId)!.file),
        generation: generationOf(third.artifactId) as never,
        production: LEDGER,
      });
      assert.equal(retried.id, third.artifactId);
      assert.equal(shelf().length, 3, "no fourth copy");

      // The kept take retired, `Make again` is still a new performance: the older take of the
      // same words is not handed back for it (codex on PR 1193).
      await send({ kind: "retire-artifact", worldId: WORLD_ID, artifactId: third.artifactId });
      await read(send, { blocks: ["title"] });
      const fourth = (await readRecord(worldDir)).takes["title"];
      assert.ok(fourth && fourth.artifactId !== third.artifactId && fourth.artifactId !== second.artifactId && fourth.artifactId !== first.artifactId, "a fourth take, none of the three");
      assert.equal(generationOf(fourth.artifactId)?.remakeOf, third.artifactId, "named for the retired one it replaces");
      assert.equal(shelf().length, 3, "three unretired takes: the first, the second, the fourth");
    }));

  it("a speaker a person records: the book keeps them across a reading switch, and a run makes nothing that waits on a recording (SPEC-047 R-37, R-38)", () =>
    withHarness({}, async ({ worldDir, events, spoken, send, bundle }) => {
      await send({ kind: "set-audiobook-recorded", worldId: WORLD_ID, productionId: LEDGER, speaker: "narrator", recorded: true });
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const book = bundle().productions.find((p) => p.meta.id === LEDGER)?.audiobook;
      assert.deepEqual({ reading: book?.reading, recorded: book?.recorded }, { reading: "cast", recorded: ["narrator"] }, "switching the reading keeps who is recorded");
      await read(send);
      assert.equal(spoken.filter((text) => !text.includes(SPAN)).length, 0, "no narration is made: it waits on the narrator's recording");
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished");
      assert.deepEqual(finished.map((e) => [e.outcome, e.made]), [["read", 1]], "the run reads: the one cast line, and nothing of the narrator's");
      assert.equal(spoken.length, 1);
      void worldDir;
      await send({ kind: "set-audiobook-recorded", worldId: WORLD_ID, productionId: LEDGER, speaker: "narrator", recorded: false });
      assert.equal(bundle().productions.find((p) => p.meta.id === LEDGER)?.audiobook?.recorded, undefined, "given back to the voice, the list is gone");
    }));

  it("a listening workflow never spends when the chapter price is declined", () =>
    withHarness({ cloud: [LOW_TIDE] }, async ({ root, store, events, spoken, send }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const { registry, command } = await listeningFixture(root, store, LEDGER);
      let request: Promise<void> = Promise.resolve();
      const host: ListeningHost = { root, registry, current: () => true, jobs: () => [],
        recording: () => false, exporting: () => false, cancelExport: () => {},
        narrate: () => request = read(send), deliver: async () => assert.fail("Unapproved export") };
      command.run = (await listeningCopy(store, { ...command, action: "review" }, host)).run;
      await listeningCopy(store, { ...command, action: "narrate" }, host);
      await request;
      assert.equal(events.filter(event => event.type === "audiobook.priced").length, 1);
      assert.equal((await listeningCopy(store, { ...command, action: "cancel" }, host)).phase, "cancelled");
      assert.equal(spoken.length, 0);
      assert.equal(events.some(event => event.type === "job.updated" || event.type === "job.ready" || event.type === "ledger.appended" || event.type === "audiobook.request"), false);
    }));

  it("under cast, a cloud voice is priced once and named before anything leaves; confirmed, the narration is still made locally (R-17)", () =>
    withHarness({ cloud: [LOW_TIDE] }, async ({ events, spoken, send, bundle }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      assert.equal(bundle().productions.find((p) => p.meta.id === LEDGER)?.audiobook?.reading, "cast", "the reading is the book's, on the bundle");
      await read(send);
      const priced = events.find((e): e is Priced => e.type === "audiobook.priced");
      assert.ok(priced, "the run states its price once");
      assert.equal(priced.characters, SPAN.length, "only the cloud block is priced");
      assert.equal(priced.estimatedMicroUsd, SPAN.length * 300);
      assert.deepEqual(priced.voices.map((v) => [v.label, v.provider, v.characters]), [["Low tide", "elevenlabs", SPAN.length]]);
      assert.equal(spoken.length, 0, "nothing sounds while the price is on the table");
      assert.equal(events.filter((e) => e.type === "audiobook.finished").length, 0, "a priced run waits for its answer");

      await read(send, { confirmationToken: priced.confirmationToken });
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished");
      assert.equal(finished.length, 1);
      assert.equal(finished[0]!.outcome, "read");
      const progress = events.filter((e): e is Progress => e.type === "audiobook.progress");
      const line = progress.find((e) => e.block === "p0.1" || e.block === "p0.0");
      assert.ok(line, "Maren's line is a block of its own");
      // No provider client stands behind the queue here, so the cloud block cannot be made: it
      // is flagged with the reason and the narration around it is still made and kept.
      const flagged = progress.filter((e) => e.outcome === "flagged");
      assert.equal(flagged.length, 1, "the one cloud block is flagged, not silently narrated");
      assert.ok(spoken.length >= 2, "the title and the narration were made locally");
      assert.equal(finished[0]!.flagged, 1);
    }));

  it("the chapters' records sit under chapters/, so a chapter named book is not the book's file (codex on PR 1180)", () => {
    assert.notEqual(audiobookPath("p", "book"), audiobookBookPath("p"));
    assert.equal(audiobookPath("p", "01-neap"), "productions/p/.audiobook/chapters/01-neap.json");
  });

  it("a reader that bills by the byte is priced by the byte, the card counting the prose (codex on PR 1180)", () =>
    withHarness({ fish: [HARBOUR] }, async ({ worldDir, events, send, bundle }) => {
      await send({ kind: "set-credential", provider: "fishaudio", key: "k-test" });
      await send({ kind: "set-narrator", voice: { provider: "fishaudio", model: FISH.id, voiceId: HARBOUR.voiceId, label: "Harbour" } });
      await read(send);
      const priced = events.find((e): e is Priced => e.type === "audiobook.priced");
      assert.ok(priced, `every block is the narrator's, and the narrator is a cloud voice: ${events.map((e) => e.type).join(" | ")}`);
      const chapter = bundle().productions.find((p) => p.meta.id === LEDGER)!.chapters.find((c) => c.id === "neap")!;
      const raw = await readFile(join(worldDir, "productions", LEDGER, "chapters", "01-neap.md"), "utf8");
      const body = raw.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "");
      const texts = audiobookBlocks(body, castRecord(chapter.bodyHash!), audiobookHeading(chapter.order, chapter.title), audiobookBlockOptions(null)).blocks.map((block) => normalizeSpeechText(block.text));
      const characters = texts.reduce((sum, text) => sum + text.length, 0);
      const bytes = texts.reduce((sum, text) => sum + billableCharacters(FISH, text), 0);
      assert.ok(bytes > characters, "the fixture's dashes and quotes are more bytes than characters, or this proves nothing");
      assert.equal(priced.characters, characters, "the card counts the prose");
      assert.equal(priced.estimatedMicroUsd, bytes * 15, "the price is the vendor's count");
      assert.deepEqual(priced.voices.map((v) => [v.label, v.provider, v.estimatedMicroUsd]), [["Harbour", "fishaudio", bytes * 15]]);
    }));

  it("a hosted reader's cloned voice is asked for its consent by voice and vendor, once, before the price (codex on PR 1180)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          await mkdir(join(worldDir, "voices"), { recursive: true });
          await writeFile(join(worldDir, "voices", "harbour-glass.wav"), wav());
          await writeFile(
            join(worldDir, "voices", "voices.json"),
            JSON.stringify({ voices: [{ id: "harbour-glass", name: "Harbour glass", clip: "voices/harbour-glass.wav", description: "", attributes: [], consent: true, created: CLOCK }] }),
          );
          const sheet = join(worldDir, "characters", "maren-kest.md");
          const raw = await readFile(sheet, "utf8");
          const swapped = raw.replace(/voice:\r?\n  provider: elevenlabs\r?\n  voiceId: v_8Kq2\r?\n  label: Low tide\r?\n/, `voice:\n  provider: fishaudio\n  model: ${FISH.id}\n  voiceId: harbour-glass\n  label: Harbour glass\n`);
          assert.notEqual(swapped, raw, "the fixture sheet's voice is what this test swaps");
          await writeFile(sheet, swapped);
        },
      },
      async ({ worldDir, events, send }) => {
        await send({ kind: "set-credential", provider: "fishaudio", key: "k-test" });
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        await read(send);
        type Asked = Extract<DomainEvent, { type: "voice.upload-confirmation-required" }>;
        const asked = events.find((e): e is Asked => e.type === "voice.upload-confirmation-required");
        assert.ok(asked, `the recording is asked about before anything is priced: ${events.map((e) => e.type).join(" | ")}`);
        assert.equal(asked.confirmationToken, "vendor:fishaudio:harbour-glass", "per voice and vendor");
        assert.match(asked.destinationLabel, /Fish Audio · Harbour glass/);
        assert.equal(events.filter((e) => e.type === "audiobook.priced").length, 0);
        assert.equal(events.filter((e) => e.type === "audiobook.finished").length, 0, "the run waits for the answer");

        await read(send, { voiceUploadConfirmedFor: asked.confirmationToken });
        const priced = events.find((e): e is Priced => e.type === "audiobook.priced");
        assert.ok(priced, `answered, the run goes on to its price: ${events.map((e) => e.type).join(" | ")}`);
        assert.deepEqual(priced.voices.map((v) => [v.label, v.provider]), [["Harbour glass", "fishaudio"]]);
        const library = JSON.parse(await readFile(join(worldDir, "voices", "voices.json"), "utf8")) as { voices: { remote?: Record<string, { confirmedAt?: string }> }[] };
        assert.equal(typeof library.voices[0]!.remote?.["fishaudio"]?.confirmedAt, "string", "the answer is written onto the voice, so it is never asked twice");
        assert.equal(events.filter((e) => e.type === "voice.upload-confirmation-required").length, 1, "asked once");
      },
    ));

  it("a cloned voice as the app's narrator is asked about once before the price, reads every block, and the price says the first read's charge (issue 1215)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          await mkdir(join(worldDir, "voices"), { recursive: true });
          await writeFile(join(worldDir, "voices", "harbour-glass.wav"), wav());
          await writeFile(
            join(worldDir, "voices", "voices.json"),
            JSON.stringify({ voices: [{ id: "harbour-glass", name: "Harbour glass", clip: "voices/harbour-glass.wav", description: "", attributes: [], consent: true, created: CLOCK }] }),
          );
        },
      },
      async ({ worldDir, events, send }) => {
        await send({ kind: "set-credential", provider: "fishaudio", key: "k-test" });
        // The library's voice through Fish, chosen as the app's narrator: the run finds the
        // recording per block as it finds a cloned speaker's (SPEC-046 R-39).
        await send({ kind: "set-narrator", voice: { provider: "fishaudio", model: FISH.id, voiceId: "harbour-glass", label: "Harbour glass" } });
        assert.ok(events.some((e) => e.type === "narrator.changed"), "a hosted reader's clone is a narrator now");
        await read(send);
        type Asked = Extract<DomainEvent, { type: "voice.upload-confirmation-required" }>;
        const asked = events.find((e): e is Asked => e.type === "voice.upload-confirmation-required");
        assert.ok(asked, `the recording is asked about before anything is priced: ${events.map((e) => e.type).join(" | ")}`);
        assert.equal(asked.confirmationToken, "vendor:fishaudio:harbour-glass");
        assert.equal(events.filter((e) => e.type === "audiobook.priced").length, 0);

        await read(send, { voiceUploadConfirmedFor: asked.confirmationToken });
        const priced = events.find((e): e is Priced => e.type === "audiobook.priced");
        assert.ok(priced, `answered, the run goes on to its price: ${events.map((e) => e.type).join(" | ")}`);
        assert.ok(priced.voices.some((v) => v.label === "Harbour glass" && v.provider === "fishaudio"), "the narrator's blocks are the clone's");
        assert.deepEqual(priced.notices, ["Harbour glass · first read · voice made on Fish Audio"], "what the first read through a slot-keeping reader adds, on the read that incurs it (SPEC-046 R-40)");
        const library = JSON.parse(await readFile(join(worldDir, "voices", "voices.json"), "utf8")) as { voices: { remote?: Record<string, { confirmedAt?: string }> }[] };
        assert.equal(typeof library.voices[0]!.remote?.["fishaudio"]?.confirmedAt, "string", "the answer is written onto the voice");
        assert.equal(events.filter((e) => e.type === "voice.upload-confirmation-required").length, 1, "asked once");
      },
    ));

  it("without voice in the build, the press is answered as unavailable rather than with nothing (codex on PR 1180)", () =>
    withHarness({ voiceless: true }, async ({ events, send }) => {
      await read(send);
      const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
      assert.equal(finished?.outcome, "unavailable");
      assert.ok(finished?.reason);
    }));

  it("a cloud-only host refuses an unavailable local narrator before chapter or book synthesis", () =>
    withHarness({ cloudOnly: true }, async ({ events, send, spoken }) => {
      await read(send);
      const chapter = events.find((e): e is Finished => e.type === "audiobook.finished");
      assert.equal(chapter?.outcome, "unavailable");
      assert.match(chapter?.reason ?? "", /configured cloud narrator/);
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const book = events.find(e => e.type === "audiobook.book-finished");
      assert.equal(book?.outcome, "unavailable");
      assert.equal(events.some(e => e.type === "audiobook.book-started" || e.type === "audiobook.started" || e.type === "job.updated"), false);
      assert.deepEqual(spoken, []);
    }));

  it("local synthesis is one call at a time across chapters (codex on PR 1180)", async () => {
    let inFlight = 0;
    let most = 0;
    await withHarness(
      {
        synthesize: async () => {
          inFlight += 1;
          most = Math.max(most, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 8));
          inFlight -= 1;
          return wav();
        },
      },
      async ({ events, send }) => {
        await Promise.all([read(send), read(send, { chapterFile: "02-the-same-ink" })]);
        const finished = events.filter((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished.length, 2, "two chapters, two runs");
        assert.ok(finished.every((e) => e.outcome === "read"), finished.map((e) => e.reason ?? e.outcome).join(" | "));
        assert.equal(most, 1, "never two syntheses at once on the one small engine");
      },
    );
  });

  it("a stop ends the local block in flight rather than finishing it (codex on PR 1180)", async () => {
    let stop: (() => Promise<void>) | null = null;
    let sawAbort = false;
    await withHarness(
      {
        synthesize: (_request, options) =>
          new Promise<Uint8Array>((resolve, reject) => {
            options?.signal?.addEventListener(
              "abort",
              () => {
                sawAbort = true;
                reject(new Error("aborted"));
              },
              { once: true },
            );
            // The stop arrives while the first chunk is being made; without the signal the
            // engine would finish it and the run would keep the take before noticing.
            void stop?.().then(() => setTimeout(() => resolve(wav()), 300));
          }),
      },
      async ({ events, spoken, send, worldDir }) => {
        stop = () => send({ kind: "stop-audiobook", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        await read(send);
        const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished?.outcome, "stopped");
        assert.ok(sawAbort, "the chunk in flight was cancelled");
        assert.equal(spoken.length, 1, "no second chunk was asked for");
        assert.equal(finished?.made, 0, "a cancelled block is not kept");
        assert.ok(!existsSync(recordPath(worldDir)), "nothing was made, so nothing was written");
      },
    );
  });

  it("a local block over the engine's chunk records its parts, and a file the cache already held is adopted (codex on PR 1180)", () =>
    withHarness({}, async ({ worldDir, events, spoken, send }) => {
      const chapterFile = "04-her-own-hand";
      await read(send, { chapterFile });
      const record = await readRecord(worldDir, chapterFile);
      const takes = Object.values(record.takes);
      assert.ok(takes.some((take) => take.parts > 1), "a paragraph over 450 characters is made in more than one request");
      assert.equal(spoken.length, takes.reduce((sum, take) => sum + take.parts, 0), "the parts recorded are the requests made");
      assert.ok(takes.every((take) => take.adopted === undefined));

      // The record gone and the cache still holding every file: the next run adopts rather than makes.
      await rm(recordPath(worldDir, chapterFile));
      const before = spoken.length;
      await read(send, { chapterFile });
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished").at(-1)!;
      assert.equal(finished.outcome, "read", finished.reason);
      assert.equal(spoken.length, before, "nothing is synthesised twice");
      const again = await readRecord(worldDir, chapterFile);
      const adopted = Object.values(again.takes);
      assert.equal(adopted.length, takes.length);
      assert.ok(adopted.every((take) => take.adopted === true), "every take says it came from the cache");
      assert.deepEqual(adopted.map((take) => take.parts), takes.map((take) => take.parts), "a hit names the parts the file was made from");
      const progress = events.filter((e): e is Progress => e.type === "audiobook.progress").slice(-adopted.length);
      assert.ok(progress.every((e) => e.outcome === "adopted"), progress.map((e) => e.outcome).join(","));
    }));

  it("a take whose file is gone from the shelf is made again, not shown as made, and the open answer names it (codex on PR 1180, 1183)", () =>
    withHarness({}, async ({ worldDir, events, send, bundle }) => {
      await read(send);
      const record = await readRecord(worldDir);
      const title = bundle().artifacts.find((a) => a.id === record.takes["title"]!.artifactId);
      assert.ok(title, "the title's take is on the shelf");
      await rm(join(worldDir, "artifacts", title.file));
      // The window cannot look at the media, so opening the chapter says which takes are gone.
      type Opened = Extract<DomainEvent, { type: "chapter.open-result" }>;
      const requestId = "01J8F3K2QW9VZX4N7M0RTYB6H7";
      await send({ kind: "open-chapter", requestId, worldId: WORLD_ID, productionId: LEDGER, chapterId: "neap" });
      const opened = events.find((e): e is Opened => e.type === "chapter.open-result" && e.requestId === requestId);
      assert.ok(opened && opened.disposition === "opened");
      assert.deepEqual(opened.audiobookMissing, [title.id], "the title's take is named as gone");
      await read(send);
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished").at(-1)!;
      assert.equal(finished.outcome, "read", finished.reason);
      assert.equal(finished.made, 1, "the title alone is made again");
      const progress = events.filter((e): e is Progress => e.type === "audiobook.progress").at(-1)!;
      assert.equal(progress.block, "title");
      const again = await readRecord(worldDir);
      const kept = bundle().artifacts.find((a) => a.id === again.takes["title"]!.artifactId);
      assert.ok(kept && existsSync(join(worldDir, "artifacts", kept.file)), "the record names a take that is there");
      assert.equal(kept.id, title.id, "restored under the sidecar it always had, so the id every record names stays true");
      const requestId2 = "01J8F3K2QW9VZX4N7M0RTYB6H8";
      await send({ kind: "open-chapter", requestId: requestId2, worldId: WORLD_ID, productionId: LEDGER, chapterId: "neap" });
      const reopened = events.find((e): e is Opened => e.type === "chapter.open-result" && e.requestId === requestId2);
      assert.ok(reopened && reopened.disposition === "opened");
      assert.equal(reopened.audiobookMissing, undefined, "nothing is gone any more");
    }));

  it("a restored take is measured afresh: the last file's duration does not outlive its bytes (codex on PR 1183)", async () => {
    await withHarness({ durations: () => 3 }, async ({ worldDir, send, bundle, store }) => {
      await read(send);
      const record = await readRecord(worldDir);
      const title = bundle().artifacts.find((a) => a.id === record.takes["title"]!.artifactId);
      assert.equal(title?.mediaInfo?.durationSec, 3, "measured when filed");
      // Restoration adopts the original synthesis cache, so its bytes still last three
      // seconds, and the probe agrees with them. Seed obsolete metadata to prove it is
      // discarded. #2838 also moved the probe to five and expected three, which only holds
      // while filing reads a WAV's header itself; that was reverted (#2840), and a probe that
      // disagrees with the bytes it measures tests neither reading.
      const sidecarPath = join(worldDir, "artifacts", title!.file + ".json");
      const raw = await readFile(sidecarPath, "utf8");
      const sidecar = JSON.parse(raw);
      sidecar.mediaInfo.durationSec = 5;
      await store.commit({ kind: "artifact-file", source: "test", files: [{ path: `artifacts/${title!.file}.json`, action: "replace", content: JSON.stringify(sidecar, null, 2) + "\n", baseHash: sha256(raw) }] });
      assert.equal(bundle().artifacts.find((a) => a.id === title!.id)?.mediaInfo?.durationSec, 5, "the obsolete duration is persisted before restoration");
      await rm(join(worldDir, "artifacts", title!.file));
      await read(send);
      const restored = bundle().artifacts.find((a) => a.id === title!.id);
      assert.equal(restored?.mediaInfo?.durationSec, 3, "the cached bytes are measured afresh, not handed the old file's duration");
    });
  });

  it("a record the first build wrote beside the book's file is read from there and moved by the next write (codex on PR 1183)", () =>
    withHarness({}, async ({ worldDir, events, spoken, send, bundle, reload }) => {
      await read(send);
      const made = await readRecord(worldDir);
      const legacy = join(worldDir, legacyAudiobookPath(LEDGER, "01-neap"));
      await rename(recordPath(worldDir), legacy);
      await reload();
      const stamp = bundle().productions.find((p) => p.meta.id === LEDGER)!.chapters.find((c) => c.id === "neap")!.audiobook;
      assert.ok(stamp && "takes" in stamp && stamp.takes === Object.keys(made.takes).length, "the scanner's stamp reads the old path");
      type Opened = Extract<DomainEvent, { type: "chapter.open-result" }>;
      const requestId = "01J8F3K2QW9VZX4N7M0RTYB6H6";
      await send({ kind: "open-chapter", requestId, worldId: WORLD_ID, productionId: LEDGER, chapterId: "neap" });
      const opened = events.find((e): e is Opened => e.type === "chapter.open-result" && e.requestId === requestId);
      assert.ok(opened && opened.disposition === "opened");
      assert.deepEqual(opened.audiobook, made, "the chapter opens with its record");

      // Nothing to make: nothing is written, and the old file stays where it was.
      const before = spoken.length;
      await read(send);
      assert.equal(spoken.length, before, "every take is still made — nothing is paid for or spoken again");
      assert.ok(existsSync(legacy) && !existsSync(recordPath(worldDir)));

      // One take gone: the run makes it and writes the record to the chapter's own path, and the old file goes.
      const title = bundle().artifacts.find((a) => a.id === made.takes["title"]!.artifactId)!;
      await rm(join(worldDir, "artifacts", title.file));
      await read(send);
      const finished = events.filter((e): e is Finished => e.type === "audiobook.finished").at(-1)!;
      assert.equal(finished.outcome, "read", finished.reason);
      assert.equal(finished.made, 1);
      assert.ok(existsSync(recordPath(worldDir)) && !existsSync(legacy), "moved, not shadowed");
      assert.equal(Object.keys((await readRecord(worldDir)).takes).length, Object.keys(made.takes).length);
    }));

  it("the runtime's Test control takes its turn on the engine like every other synthesis (codex on PR 1183)", async () => {
    let inFlight = 0;
    let most = 0;
    await withHarness(
      {
        synthesize: async () => {
          inFlight += 1;
          most = Math.max(most, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 8));
          inFlight -= 1;
          return wav();
        },
      },
      async ({ events, send }) => {
        const requestId = "01J8F3K2QW9VZX4N7M0RTYB6H5";
        await Promise.all([read(send), send({ kind: "test-local-voice", requestId })]);
        type Tested = Extract<DomainEvent, { type: "voice.runtime-test" }>;
        const tested = events.filter((e): e is Tested => e.type === "voice.runtime-test" && e.requestId === requestId).at(-1);
        assert.equal(tested?.status, "ready", tested?.detail);
        assert.equal(most, 1, "the test never ran beside the run's synthesis");
      },
    );
  });

  it("a run stopped while it waits its turn behind another synthesis ends then, not when that synthesis does (codex on PR 1183)", async () => {
    let releaseFirst: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    await withHarness(
      {
        synthesize: async () => {
          calls += 1;
          if (calls === 1) await first;
          return wav();
        },
      },
      async ({ events, send }) => {
        const ahead = read(send);
        while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 5));
        const behind = read(send, { chapterFile: "02-the-same-ink" });
        while (!events.some((e) => e.type === "audiobook.started" && e.chapterId === "the-same-ink")) await new Promise((resolve) => setTimeout(resolve, 5));
        await new Promise((resolve) => setTimeout(resolve, 100));
        await send({ kind: "stop-audiobook", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "02-the-same-ink" });
        await behind;
        const stopped = events.find((e): e is Finished => e.type === "audiobook.finished" && e.chapterId === "the-same-ink");
        assert.equal(stopped?.outcome, "stopped");
        assert.equal(calls, 1, "the run behind asked the engine for nothing, and the one ahead is still on its first chunk");
        releaseFirst();
        await ahead;
        const done = events.find((e): e is Finished => e.type === "audiobook.finished" && e.chapterId === "neap");
        assert.equal(done?.outcome, "read", done?.reason);
      },
    );
  });

  it("Direct this chapter proposes a direction per block, accepted whole writes the record, and the run makes the blocks under it (R-6, R-10)", () =>
    withHarness(
      {
        direction: async (input) => ({
          blocks: input.blocks.map((block, index) => ({
            block: block.key,
            // The title urgent, the first paragraph whispered — which the narrator cannot do — the rest measured.
            delivery: index === 0 ? "urgent" : index === 1 ? "whispered" : "measured",
            ...(index === 1 ? { phrase: "under her breath" } : {}),
          })),
          summary: "Every block measured but the title, said with urgency.",
        }),
      },
      async ({ worldDir, events, requests, send, bundle }) => {
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished");
        assert.ok(directed && directed.outcome === "directed", directed?.reason);
        assert.ok(events.some((e) => e.type === "direction.started"));
        const blocks = bundle().productions.find((p) => p.meta.id === LEDGER)!.chapters.find((c) => c.id === "neap")!;
        assert.ok(directed.proposed && Object.keys(directed.proposed).length >= 2, "every block addressed");
        assert.equal(directed.proposed["title"]?.delivery, "urgent");
        assert.equal(directed.proposed["p0.0"]?.delivery, "measured", "the whisper fell to measured");
        assert.equal(directed.proposed["p0.0"]?.note, undefined, "Kokoro takes no phrase");
        assert.equal(directed.dropped, 2, "the whisper and the phrase, counted");
        assert.equal(directed.summary, "Every block measured but the title, said with urgency.");
        assert.equal(directed.hash, blocks.bodyHash);
        assert.ok(!existsSync(recordPath(worldDir)), "directing writes nothing");

        // Accepted whole: the record holds a direction per block, and nothing else changed.
        await send({ kind: "accept-direction", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H4", hash: directed.hash!, directions: directed.proposed! });
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        const accepted = events.find((e): e is Recorded => e.type === "audiobook.record");
        assert.ok(accepted?.record, accepted?.refused);
        assert.equal(Object.keys(accepted.record.direction).length, Object.keys(directed.proposed!).length);
        assert.equal(accepted.record.direction["title"]?.plan.delivery, "urgent");
        assert.equal(accepted.dropped, 0);
        const written = await readRecord(worldDir);
        assert.deepEqual(Object.keys(written.takes), [], "no take was made by accepting");
        // The run reads every block under its direction: the settings the delivery maps to go
        // with the words, the take names the direction, and a second press makes nothing.
        await read(send);
        const finished = events.filter((e): e is Finished => e.type === "audiobook.finished").at(-1)!;
        assert.equal(finished.outcome, "read", finished.reason);
        assert.ok(requests.length >= 2);
        assert.equal(requests[0]!.params?.["speed"], 1.15, "the title urgent: Kokoro's row maps it to a speed");
        assert.equal(requests[1]!.params?.["speed"], 0.92, "measured maps to the row's measured speed");
        const record = await readRecord(worldDir);
        assert.ok(record.takes["title"]?.directionHash, "the take names its direction");
        const take = bundle().artifacts.find((a) => a.id === record.takes["title"]!.artifactId);
        assert.equal(take?.generation?.source === "audiobook" ? take.generation.delivery : undefined, "urgent");
        assert.ok(take?.generation?.source === "audiobook" && take.generation.providerTextHash?.startsWith("sha256:"), "what the reader was sent is named on the take, never on the chapter");
        const before = requests.length;
        await read(send);
        assert.equal(requests.length, before, "made under the direction that stands, nothing is made twice");

        // One block redirected by hand: it alone reads stale, and the next press makes it alone.
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", direction: { delivery: "urgent", speed: 1, cues: [] } });
        const reset = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1)!;
        assert.ok(reset.record, reset.refused);
        assert.equal(reset.record.direction["p0.0"]?.plan.delivery, "urgent");
        await read(send);
        const again = events.filter((e): e is Finished => e.type === "audiobook.finished").at(-1)!;
        assert.equal(again.made, 1);
        assert.equal(requests.at(-1)?.params?.["speed"], 1.15);

        // A control the reader cannot express is refused in one clause, and the record stands.
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", direction: { delivery: "whispered", speed: 1, cues: [] } });
        const refused = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1)!;
        assert.equal(refused.record, undefined);
        assert.match(refused.refused ?? "", /^whispered · Kokoro/);
        assert.equal((await readRecord(worldDir)).direction["p0.0"]?.plan.delivery, "urgent");

        // Cleared: the direction goes; and a card made for other prose is refused.
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", direction: null });
        assert.equal((await readRecord(worldDir)).direction["p0.0"], undefined);
        await send({ kind: "accept-direction", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H4", hash: `sha256:${"0".repeat(64)}`, directions: {} });
        const moved = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1)!;
        assert.equal(moved.refused, "the prose moved · direct again");
      },
    ));

  it("a directed record raises the world past the first build, and an undirected one is written in that build's shape (codex on PR 1186)", () =>
    withHarness(
      { direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })) }) },
      async ({ worldDir, events, send }) => {
        const schema = async () => (JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")) as { schemaVersion: number }).schemaVersion;
        await read(send);
        const raw = JSON.parse(await readFile(recordPath(worldDir), "utf8")) as Record<string, unknown>;
        assert.equal("direction" in raw, false, "no direction, no field: the first build reads it");
        assert.ok((await schema()) < 24, `the world stays where it was: ${await schema()}`);
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished")!;
        await send({ kind: "accept-direction", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H4", hash: directed.hash!, directions: directed.proposed! });
        // A direction now keeps the words it was written for (R-43), a field the builds before
        // markers cannot read, so the world is fenced past them too.
        assert.equal(await schema(), 33, "a direction on the record fences the world past the builds that cannot read it");
        assert.ok("direction" in (JSON.parse(await readFile(recordPath(worldDir), "utf8")) as Record<string, unknown>));
      },
    ));

  it("a direction set while a run is going is kept beside the takes the run writes (codex on PR 1186)", async () => {
    let releaseFirst: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    await withHarness(
      {
        synthesize: async () => {
          calls += 1;
          if (calls === 1) await first;
          return wav();
        },
      },
      async ({ worldDir, events, send }) => {
        const run = read(send);
        while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 5));
        // The run holds its record from before this write; without one lane a chapter the run's
        // next write would put its snapshot over this direction, or this write over its take.
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p1.0", direction: { delivery: "urgent", speed: 1, cues: [] } });
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        assert.ok(events.find((e): e is Recorded => e.type === "audiobook.record")?.record, "written while the run was on its first block");
        releaseFirst();
        await run;
        const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished?.outcome, "read");
        const record = await readRecord(worldDir);
        assert.equal(record.direction["p1.0"]?.plan.delivery, "urgent", "the direction stands");
        assert.ok(Object.keys(record.takes).length >= 2 && record.takes["title"] !== undefined, "and so do the run's takes");
        assert.equal(record.takes["p1.0"]?.directionHash, undefined, "the take was made before the direction, so the block reads stale, not lost");
      },
    );
  });

  it("under cast, a direction is refused while the cast is not current, before a model turn is spent (codex on PR 1186)", async () => {
    let asked = 0;
    await withHarness(
      {
        castHash: `sha256:${"0".repeat(64)}`,
        direction: async (input) => {
          asked += 1;
          return { blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })) };
        },
      },
      async ({ events, send }) => {
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished");
        assert.equal(directed?.outcome, "failed");
        assert.equal(directed?.reason, "cast moved · cast again");
        assert.equal(asked, 0, "no model turn spent");
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "urgent", speed: 1, cues: [] } });
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        assert.equal(events.find((e): e is Recorded => e.type === "audiobook.record")?.refused, "cast moved · cast again");
      },
    );
  });

  it("under cast, a line whose voice cannot speak now is directed for the narrator it falls to (codex on PR 1186)", () =>
    withHarness(
      {
        // No cloud catalogue at all: Maren's ElevenLabs voice is assigned but cannot speak now.
        direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "whispered" })) }),
      },
      async ({ events, send }) => {
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished");
        assert.equal(directed?.outcome, "directed", directed?.reason);
        assert.ok(Object.values(directed!.proposed!).every((entry) => entry.delivery === "measured"), "every whisper fell to measured: the narrator is Kokoro, and Maren's line is the narrator's now");
        assert.equal(directed!.dropped, Object.keys(directed!.proposed!).length, "each one counted");
      },
    ));

  it("without the narrator's model in the manifest a direction is refused, never a card of nothing (codex on PR 1186)", () =>
    withHarness(
      { models: [ELEVEN, FISH], direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })) }) },
      async ({ events, send }) => {
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished");
        assert.equal(directed?.outcome, "failed");
        assert.equal(directed?.reason, "the narrator's voice model is not in the manifest");
        assert.equal(directed?.proposed, undefined);
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "measured", speed: 1, cues: [] } });
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        assert.equal(events.find((e): e is Recorded => e.type === "audiobook.record")?.refused, "the narrator's voice model is not in the manifest");
      },
    ));

  it("a proposal is held for a window that connects until it is accepted or discarded (R-10)", () =>
    withHarness(
      { direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })) }) },
      async ({ events, send, replay }) => {
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        type Directed = Extract<DomainEvent, { type: "direction.finished" }>;
        const directed = events.find((e): e is Directed => e.type === "direction.finished");
        assert.ok(directed?.proposed);
        const held = replay().find((e): e is Directed => e.type === "direction.finished");
        assert.ok(held, "a window that connects now sees the card again");
        assert.deepEqual(held.proposed, directed.proposed);
        await send({ kind: "discard-direction", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        assert.equal(replay().some((e) => e.type === "direction.finished"), false, "discarded, it is gone");
        await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
        const again = events.filter((e): e is Directed => e.type === "direction.finished").at(-1)!;
        assert.ok(replay().some((e) => e.type === "direction.finished"));
        await send({ kind: "accept-direction", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", requestId: "01J8F3K2QW9VZX4N7M0RTYB6H4", hash: again.hash!, directions: again.proposed! });
        assert.equal(replay().some((e) => e.type === "direction.finished"), false, "accepted, it is the record's now");
      },
    ));

  it("a direction the reader cannot express is held: the block is read without it and the record keeps it (R-47)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          // A record written by hand — the panel refuses this, so only a hand can write it.
          const text = "Chapter 1 · Neap";
          const plan = directionPlan(text, { delivery: "whispered", speed: 1, cues: [] });
          await mkdir(join(worldDir, "productions", LEDGER, ".audiobook", "chapters"), { recursive: true });
          await writeFile(
            join(worldDir, audiobookPath(LEDGER, "01-neap")),
            JSON.stringify({ schemaVersion: 1, chapterVersion: 4, hash: "sha256:x", updatedAt: CLOCK, takes: {}, flags: {}, direction: { title: { textHash: audiobookTextHash(text), plan, at: CLOCK } } }),
          );
        },
      },
      async ({ worldDir, events, send }) => {
        await read(send);
        const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished?.outcome, "read");
        assert.equal(finished?.flagged, 0, "a held control never reaches the reader, so it never flags the block");
        const record = await readRecord(worldDir);
        assert.equal(record.flags["title"], undefined);
        assert.ok(record.takes["title"], "made, without the whisper Kokoro cannot read");
        assert.equal(record.direction["title"]?.plan.delivery, "whispered", "kept for a reader that can");
      },
    ));

  it("a marker on a settings-only reader is made in parts, each read with its own delivery and joined into one take (R-41)", () =>
    withHarness({}, async ({ worldDir, events, requests, send }) => {
      const text = "Chapter 1 · Neap";
      await send({
        kind: "set-audiobook-block",
        worldId: WORLD_ID,
        productionId: LEDGER,
        chapterFile: "01-neap",
        block: "title",
        direction: { delivery: "measured", speed: 1, cues: [{ kind: "delivery", span: { from: text.indexOf("Neap"), to: text.length, text: "Neap" }, delivery: "urgent" }] },
      });
      type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
      const written = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1);
      assert.ok(written?.record, written?.refused);
      await read(send, { blocks: ["title"] });
      const title = requests.filter((r) => r.text === "Chapter 1 ·" || r.text === "Neap");
      assert.deepEqual(title.map((r) => [r.text, r.params?.speed]), [["Chapter 1 ·", 0.92], ["Neap", 1.15]], "Kokoro's measured, then its urgent over the marker");
      const record = await readRecord(worldDir);
      assert.ok(record.takes["title"], "one take of the block");
      assert.equal(record.takes["title"]?.parts, 2);
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 33, "a marker fences the world past the builds that cannot read it (R-49)");
    }));

  it("a marker the reader cannot express is refused where it is placed, and one already held is carried by a write of another control (R-42, R-47)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          // Held already: a whisper over the title, written when an Eleven voice read the book.
          const text = "Chapter 1 · Neap";
          const plan = directionPlan(text, { delivery: "measured", speed: 1, cues: [{ kind: "delivery", span: { from: 12, to: 16, text: "Neap" }, delivery: "whispered" }] });
          await mkdir(join(worldDir, "productions", LEDGER, ".audiobook", "chapters"), { recursive: true });
          await writeFile(
            join(worldDir, audiobookPath(LEDGER, "01-neap")),
            JSON.stringify({ schemaVersion: 1, chapterVersion: 4, hash: "sha256:x", updatedAt: CLOCK, takes: {}, flags: {}, direction: { title: { textHash: audiobookTextHash(text), plan, at: CLOCK, text } } }),
          );
        },
      },
      async ({ events, send }) => {
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        const last = () => events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1);
        const whisper = { kind: "delivery" as const, span: { from: 12, to: 16, text: "Neap" }, delivery: "whispered" as const };
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "urgent", speed: 1, cues: [whisper] } });
        assert.ok(last()?.record, `the held whisper rides along with the new delivery: ${last()?.refused}`);
        assert.equal(last()!.record!.direction["title"]?.plan.delivery, "urgent");
        const cold = { kind: "delivery" as const, span: { from: 0, to: 9, text: "Chapter 1" }, delivery: "cold" as const };
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "urgent", speed: 1, cues: [cold, whisper] } });
        assert.equal(last()?.refused, "[cold] · Kokoro reads measured · urgent", "a new marker Kokoro cannot read is refused, never accepted to be flagged");
      },
    ));

  it("changed words carry a direction's markers to their new place rather than dropping it (R-43)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          // Written for the title's earlier words; `Neap` is still found once in the new ones.
          const was = "Chapter One · Neap";
          const plan = directionPlan(was, { delivery: "measured", speed: 1, cues: [{ kind: "delivery", span: { from: 14, to: 18, text: "Neap" }, delivery: "urgent" }] });
          await mkdir(join(worldDir, "productions", LEDGER, ".audiobook", "chapters"), { recursive: true });
          await writeFile(
            join(worldDir, audiobookPath(LEDGER, "01-neap")),
            JSON.stringify({ schemaVersion: 1, chapterVersion: 4, hash: "sha256:x", updatedAt: CLOCK, takes: {}, flags: {}, direction: { title: { textHash: audiobookTextHash(was), plan, at: CLOCK, text: was } } }),
          );
        },
      },
      async ({ worldDir, requests, send }) => {
        await read(send, { blocks: ["title"] });
        assert.deepEqual(requests.filter((r) => r.text === "Neap").map((r) => r.params?.speed), [1.15], "the marker read where its word now is");
        const record = await readRecord(worldDir);
        assert.ok(record.takes["title"]);
        // Kept with the take it names, so the plan, which reads a direction only for its exact words, does not call that take stale.
        assert.equal(record.direction["title"]?.text, "Chapter 1 · Neap");
        // Carried on the next write of the record, with the words it now stands for.
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", direction: null });
        const after = await readRecord(worldDir);
        assert.equal(after.direction["title"]?.text, "Chapter 1 · Neap");
        const marker = after.direction["title"]?.plan.cues[0];
        assert.deepEqual(marker?.kind === "delivery" ? [marker.span.from, marker.span.to] : null, [12, 16]);
      },
    ));

  it("a direction wrong for its words still flags the block with the reason (R-9)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          const text = "Chapter 1 · Neap";
          const plan = directionPlan(text, { delivery: "measured", speed: 1, cues: [{ kind: "emphasis", span: { from: 0, to: 4, text: "Book" }, level: "strong" }] });
          await mkdir(join(worldDir, "productions", LEDGER, ".audiobook", "chapters"), { recursive: true });
          await writeFile(
            join(worldDir, audiobookPath(LEDGER, "01-neap")),
            JSON.stringify({ schemaVersion: 1, chapterVersion: 4, hash: "sha256:x", updatedAt: CLOCK, takes: {}, flags: {}, direction: { title: { textHash: audiobookTextHash(text), plan, at: CLOCK } } }),
          );
        },
      },
      async ({ worldDir, events, send }) => {
        await read(send);
        const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished?.flagged, 1);
        const record = await readRecord(worldDir);
        assert.match(record.flags["title"]?.reason ?? "", /Emphasis must match/);
        assert.equal(record.takes["title"], undefined, "not made neutral in silence");
      },
    ));

  it("under cast, a cast the prose moved under refuses the run by name (R-12)", () =>
    withHarness({ castHash: `sha256:${"0".repeat(64)}` }, async ({ events, spoken, send }) => {
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      await read(send);
      const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
      assert.ok(finished);
      assert.equal(finished.outcome, "refused");
      assert.equal(finished.reason, "cast moved · cast again");
      assert.equal(spoken.length, 0);
    }));

  describe("a cast stale only in the paragraphs an edit touched (design turn 198, SPEC-012 R-67, R-69)", () => {
    const LINE = "\"Six bells, and the tide not called,\" Maren said.";
    const WAS = "\"Six bells, and the tide not yet called.\"";
    // The chapter opens on a line Maren says; the cast was made when it read as WAS.
    const before = async (worldDir: string) => {
      const file = join(worldDir, "productions", LEDGER, "chapters", "01-neap.md");
      const text = await readFile(file, "utf8");
      await writeFile(file, text.replace("\nThe ledger of the Vigil", `\n${LINE}\n\nThe ledger of the Vigil`), "utf8");
    };
    const seed = async (worldDir: string) => {
      const text = await readFile(join(worldDir, "productions", LEDGER, "chapters", "01-neap.md"), "utf8");
      const body = text.slice(text.indexOf("---", 3) + 3);
      const paragraphs = castParagraphHashes(body);
      paragraphs[0] = paragraphHash(WAS);
      const record: ChapterVoices = {
        ...castRecord(`sha256:${"0".repeat(64)}`),
        lines: [
          { speaker: "Maren Kest", sheet: "maren-kest", paragraph: 0, occurrence: 0, quote: WAS },
          { speaker: "Maren Kest", sheet: "maren-kest", paragraph: 1, occurrence: 0, quote: SPAN },
        ],
        paragraphs,
      };
      assert.equal(chapterParagraphs(body)[0], LINE);
      await writeFile(join(worldDir, "productions", LEDGER, ".voices", "01-neap.json"), JSON.stringify(record), "utf8");
    };
    const casting = async () => ({ lines: [{ speaker: "maren-kest", quote: "\"Six bells, and the tide not called,\"" }] });

    it("refuses the read by the paragraphs left to cast, and still makes a block alone where the edit left its paragraph", () =>
      withHarness({ before, seed }, async ({ events, send }) => {
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        await read(send);
        assert.equal(events.find((e): e is Finished => e.type === "audiobook.finished")?.reason, "1 paragraph to cast");
        events.length = 0;
        await read(send, { blocks: ["p1.0"] });
        assert.equal(events.find((e): e is Finished => e.type === "audiobook.finished")?.outcome, "read", "its speaker is the cast's");
      }));

    it("Cast 1 paragraph first: priced as the cast stands and saying so, cast once the price is answered, then read", () =>
      withHarness({ before, seed, cloud: [LOW_TIDE], voices: casting }, async ({ events, send }) => {
        await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        await read(send, { castFirst: true });
        const priced = events.find((e): e is Priced => e.type === "audiobook.priced");
        assert.ok(priced, "the kept line is Maren's cloud voice, so the read asks");
        assert.equal(priced.toCast, 1, "and says the paragraph it will cast first");
        assert.ok(!events.some((e) => e.type === "voices.started"), "nothing cast before the answer");
        events.length = 0;
        await read(send, { confirmationToken: priced.confirmationToken, castFirst: true });
        type Cast = Extract<DomainEvent, { type: "voices.finished" }>;
        const cast = events.find((e): e is Cast => e.type === "voices.finished");
        assert.equal(cast?.outcome, "cast");
        assert.deepEqual(cast?.record?.lines.map((line) => [line.paragraph, line.quote]), [[0, "\"Six bells, and the tide not called,\""], [1, SPAN]]);
        const finished = events.find((e): e is Finished => e.type === "audiobook.finished");
        assert.equal(finished?.outcome, "read", "the cast kept the line its kept speaker, so the price answered stands");
        assert.ok(!events.some((e) => e.type === "audiobook.priced"), "not asked again");
      }));
  });
});

describe("the door and the book (turn 146, SPEC-047 R-15..R-17, R-29)", () => {
  type Door = Extract<DomainEvent, { type: "audiobook.door" }>;
  type BookStarted = Extract<DomainEvent, { type: "audiobook.book-started" }>;
  type BookPriced = Extract<DomainEvent, { type: "audiobook.book-priced" }>;
  type BookFinished = Extract<DomainEvent, { type: "audiobook.book-finished" }>;
  const openDoor = async (send: (message: ClientMessage) => Promise<void>, events: DomainEvent[], requestId = "01J8F3K2QW9VZX4N7M0RTYB6D1") => {
    await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
    const answer = events.filter((e): e is Door => e.type === "audiobook.door" && e.requestId === requestId).at(-1);
    assert.ok(answer, "the door answers");
    assert.ok(answer.door !== null, answer.refused);
    return answer.door;
  };
  const readBook = (send: (message: ClientMessage) => Promise<void>, extra: { confirmationToken?: string } = {}) => send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER, ...extra });
  /** Two chapters make a book here: the fixture's last two are retired, or a read of it is a minute of filing takes. */
  const twoChapters = async (worldDir: string) => {
    for (const file of ["03-nothing-wrong-with-it", "04-her-own-hand"]) {
      const path = join(worldDir, "productions", LEDGER, "chapters", `${file}.md`);
      const raw = await readFile(path, "utf8");
      await writeFile(path, raw.replace(/^---\r?\n/, "---\nretired: true\n"));
    }
  };

  it("excludes outline notes from book pricing and generation while keeping the planned row", () =>
    withHarness({ before: async worldDir => {
      await twoChapters(worldDir);
      const file = join(worldDir, "productions", LEDGER, "chapters", "02-the-same-ink.md");
      const raw = await readFile(file, "utf8");
      await writeFile(file, raw.replace(/^status:.*$/m, "status: outlined"));
      const manuscript = join(worldDir, "productions", LEDGER, "chapters", "01-neap.md");
      await writeFile(manuscript, (await readFile(manuscript, "utf8")).replace(/^status:.*$/m, "status: planned"));
    } }, async ({ worldDir, events, send, spoken, bundle }) => {
      const file = join(worldDir, "productions", LEDGER, "chapters", "02-the-same-ink.md");
      const outline = await readFile(file, "utf8");
      const door = await openDoor(send, events);
      assert.equal(door.price.chapters, 1);
      assert.deepEqual(door.rows.map(row => [row.chapterId, row.planned]), [["neap", false], ["the-same-ink", true]]);
      assert.ok(door.rows[0]!.total > 0, "planned status with saved prose remains eligible");
      assert.equal(door.rows[1]!.total, 0);
      assert.equal(bundle().productions.find(p => p.meta.id === LEDGER)!.chapters.find(c => c.id === "the-same-ink")!.words, 0);
      await readBook(send);
      assert.equal(events.find((event): event is BookFinished => event.type === "audiobook.book-finished")?.chaptersRead, 1);
      assert.deepEqual(events.filter((event): event is Extract<DomainEvent, { type: "audiobook.started" }> => event.type === "audiobook.started").map(event => event.chapterId), ["neap"]);
      assert.ok(spoken.length > 0, "the manuscript chapter still reads");
      assert.equal(existsSync(recordPath(worldDir, "02-the-same-ink")), false, "no outline narration is generated");
      assert.equal(await readFile(file, "utf8"), outline, "planning text is preserved");
    }));

  it("the door says what every chapter stands at, who reads, and what a press would spend, and the book reads every chapter in order", () =>
    withHarness({ durations: () => 3, before: twoChapters }, async ({ worldDir, events, spoken, send, refreshes }) => {
      const before = await openDoor(send, events);
      assert.equal(before.reading, "narrator");
      assert.deepEqual(before.rows.map((row) => [row.order, row.planned, audiobookRowLabel(row)]), [[1, false, "not read"], [2, false, "not read"]], "a retired chapter is no row");
      assert.deepEqual(before.voices.map((v) => [v.name, v.state, v.voice?.local]), [["George", "narrator", true]], "under the narrator's reading every block is the narrator's");
      assert.equal(before.price.chapters, 2);
      assert.equal(before.price.estimatedMicroUsd, 0, "a local narrator costs nothing");
      assert.deepEqual(before.price.voices.map((v) => [v.label, v.local, v.estimatedMicroUsd]), [["George", true, 0]]);
      const line = audiobookDoorLine(before.rows);
      assert.equal(line.line, "0 of 2 chapters read");

      await readBook(send);
      const started = events.find((e): e is BookStarted => e.type === "audiobook.book-started");
      assert.equal(started?.chapters, 2);
      assert.ok(started!.blocks > 2);
      const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
      assert.equal(finished?.outcome, "read", finished?.reason);
      assert.equal(finished?.chaptersRead, 2);
      assert.equal(events.filter((e) => e.type === "audiobook.finished").length, 2, "each chapter its own run");
      assert.equal(events.filter((e) => e.type === "audiobook.priced").length, 0, "no chapter asked its own price");
      assert.equal(events.filter((e) => e.type === "audiobook.book-progress").length, 2);
      const chapterOrder = events.filter((e): e is Extract<DomainEvent, { type: "audiobook.started" }> => e.type === "audiobook.started").map((e) => e.chapterId);
      assert.deepEqual(chapterOrder, ["neap", "the-same-ink"], "in the book's order");
      for (const file of ["01-neap", "02-the-same-ink"]) assert.ok(existsSync(recordPath(worldDir, file)));
      assert.ok(refreshes.length > 0, "the book refreshes the world it wrote");
      assert.equal(refreshes.at(-1)!.some((e) => e.type === "audiobook.book-started" || e.type === "audiobook.started"), false, "the refresh after the book replays no run");

      const after = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6D2");
      assert.ok(after.rows.every((row) => audiobookRowLabel(row).startsWith("read · ")), after.rows.map(audiobookRowLabel).join(" | "));
      assert.equal(after.price.chapters, 0, "nothing left to make");
      assert.match(audiobookDoorLine(after.rows).line, /^2 of 2 chapters read · \d+:\d\d$/);
      const count = spoken.length;
      await readBook(send);
      assert.equal(spoken.length, count, "a second press makes nothing");
      assert.equal(events.filter((e): e is BookStarted => e.type === "audiobook.book-started").at(-1)?.chapters, 0);

      // Under `cast` these chapters are refused — no cast — but the takes made stand, and so
      // does their running time in the line (issue 1191).
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const cast = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6D3");
      assert.equal(cast.rows[1]?.castTrouble, "not cast · cast the lines first", "the chapter with no cast is refused");
      assert.ok(cast.rows[1]!.seconds !== null && cast.rows[1]!.seconds > 0, "and keeps its running time");
      // The first chapter's cast line is Maren's under `cast` and was read by the narrator: stale (R-13), so one chapter reads whole.
      assert.match(audiobookDoorLine(cast.rows).line, /^1 of 2 chapters read · \d+:\d\d$/, "the time is the kept takes', whatever the reading");
    }));

  it("names every speaker in the order of their first line whatever the reading, and each chapter's first picture (design turn 199)", () =>
    withHarness({ before: twoChapters }, async ({ events, send }) => {
      const narrated = await openDoor(send, events);
      assert.equal(narrated.reading, "narrator");
      assert.deepEqual(narrated.voices.map((v) => v.name), ["George"], "the narrator's reading sets nobody apart");
      assert.deepEqual(narrated.cast, [{ sheet: "maren-kest", name: "Maren Kest" }], "yet the book's cast is the page's");
      assert.equal(narrated.rows[0]!.picture, undefined, "no picture yet");
      await send({ kind: "set-audiobook-picture", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p1.0", picture: { file: "world-art.png", source: "world" }, requestId: "01J8F3K2QW9VZX4N7M0RTYB6D9" });
      const pictured = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6D2");
      assert.equal(pictured.rows[0]!.picture, "world-art.png", "the chapter's first picture, for its thumbnail");
      assert.equal(pictured.rows[1]!.picture, undefined);
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const cast = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6D3");
      assert.deepEqual(cast.cast, narrated.cast, "the same cast under Cast");
    }));

  // UI audit A1 (0.5.60): every door, and every catalogue a window asked for, went to every
  // keyed vendor for its voice list — Google about twenty-eight times a minute — and the door's
  // answers came back a minute and more late. A door asks a vendor at most once, never a block
  // at a time, and doors after it read the list it got.
  it("the door asks each vendor for its voices at most once, never a block at a time, and the doors after it ask none", () => {
    const lists = { count: 0 };
    return withHarness({ cloud: [LOW_TIDE], lists }, async ({ events, send }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const before = lists.count;
      const door = await openDoor(send, events);
      const blocks = door.rows.reduce((sum, row) => sum + row.total, 0);
      assert.ok(blocks > 3, "a door over many blocks");
      assert.ok(lists.count - before <= 1, `one keyed vendor, asked at most once for ${blocks} blocks: ${lists.count - before}`);
      assert.deepEqual(door.voices.map((v) => [v.name, v.state]), [["George", "narrator"], ["Maren Kest", "reads"]], "the list it read says who can speak");
      const asked = lists.count;
      for (const id of ["01J8F3K2QW9VZX4N7M0RTYB6D2", "01J8F3K2QW9VZX4N7M0RTYB6D3", "01J8F3K2QW9VZX4N7M0RTYB6D4"]) await openDoor(send, events, id);
      await send({ kind: "voice-catalogue", worldId: WORLD_ID });
      assert.equal(lists.count, asked, "three more doors and a catalogue ask the vendor nothing");
    });
  });

  it("the book is priced once for every chapter's cloud blocks, and the chapters read on that answer", () =>
    withHarness({ cloud: [LOW_TIDE] }, async ({ events, send }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const door = await openDoor(send, events);
      assert.equal(door.reading, "cast");
      assert.deepEqual(door.voices.map((v) => [v.name, v.state, v.voice?.label]), [["George", "narrator", "George"], ["Maren Kest", "reads", "Low tide"]], "the speaker with the voice that reads her");
      assert.equal(door.price.estimatedMicroUsd, SPAN.length * 300, "the one cloud line");
      assert.deepEqual(door.price.voices.map((v) => [v.label, v.local, v.estimatedMicroUsd > 0]), [["George", true, false], ["Low tide", false, true]]);

      await readBook(send);
      const priced = events.find((e): e is BookPriced => e.type === "audiobook.book-priced");
      assert.ok(priced, "asked once");
      assert.equal(priced.estimatedMicroUsd, SPAN.length * 300);
      assert.equal(priced.chapters, 1, "the one chapter with a cast; the others are refused under cast and left to their rows");
      assert.equal(priced.cloudBlocks, 1);
      assert.equal(events.filter((e) => e.type === "audiobook.book-finished").length, 0, "a priced book waits for its answer");
      await readBook(send, { confirmationToken: priced.confirmationToken });
      const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
      assert.equal(finished?.outcome, "read", finished?.reason);
      assert.equal(finished?.chaptersRefused, 2, "the outline is planned, not refused for lacking a cast");
      assert.equal(events.filter((e) => e.type === "audiobook.priced").length, 0, "no chapter asked again");
      assert.equal(finished?.flagged, 1, "the cloud line has no provider behind the queue here, and is flagged as the chapter's own press would flag it");
    }));

  it("under cast, a chapter whose cast is not current is left to its row and counted, and a voice that cannot speak now is said on the voices row", () =>
    withHarness({ castHash: `sha256:${"0".repeat(64)}` }, async ({ events, send }) => {
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      const door = await openDoor(send, events);
      assert.equal(audiobookRowLabel(door.rows[0]!), "cast moved · cast again");
      assert.ok(door.rows.slice(1, 3).every((row) => audiobookRowLabel(row) === "not cast · cast the lines first"), "the other manuscript chapters have no cast at all");
      assert.equal(audiobookRowLabel(door.rows[3]!), "planned", "outline notes do not require casting for a book read");
      // Maren's ElevenLabs voice is assigned but no catalogue lists it: the narrator stands in, and the row says so.
      assert.deepEqual(door.voices.map((v) => [v.name, v.state]), [["George", "narrator"], ["Maren Kest", "voice unavailable"]]);
      await readBook(send);
      const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
      assert.equal(finished?.outcome, "read");
      assert.equal(finished?.chaptersRefused, 3);
      assert.equal(finished?.chaptersRead, 0);
    }));

  it("a stop leaves the takes made so far, and the next press reads the rest (R-18)", async () => {
    let releaseSecond: () => void = () => {};
    const second = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    let calls = 0;
    await withHarness(
      {
        before: twoChapters,
        synthesize: async (_request, options) => {
          calls += 1;
          if (calls === 2) {
            await Promise.race([second, new Promise<void>((resolve) => options?.signal?.addEventListener("abort", () => resolve(), { once: true }))]);
            if (options?.signal?.aborted) throw new Error("aborted");
          }
          return wav();
        },
      },
      async ({ worldDir, events, send }) => {
        const run = readBook(send);
        while (calls < 2) await new Promise((resolve) => setTimeout(resolve, 5));
        await send({ kind: "stop-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
        await run;
        const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
        assert.equal(finished?.outcome, "stopped");
        assert.equal(finished?.made, 1, "the title of the first chapter stands");
        assert.ok(existsSync(recordPath(worldDir, "01-neap")));
        assert.ok(!existsSync(recordPath(worldDir, "02-the-same-ink")), "the second chapter was never reached");
        releaseSecond();
        await readBook(send);
        const again = events.filter((e): e is BookFinished => e.type === "audiobook.book-finished").at(-1);
        assert.equal(again?.outcome, "read", again?.reason);
        assert.equal(again?.chaptersRead, 2);
        const first = await readRecord(worldDir, "01-neap");
        assert.ok(first.takes["title"] && Object.keys(first.takes).length > 1, "the first chapter's remaining blocks were made, the title kept");
      },
    );
  });

  /** Maren's voice on Eleven v3 (a row that takes a whisper and a phrase), and the fixture's last two chapters retired. */
  const marenOnV3 = async (worldDir: string) => {
    await twoChapters(worldDir);
    const sheet = join(worldDir, "characters", "maren-kest.md");
    const raw = await readFile(sheet, "utf8");
    const swapped = raw.replace(/voice:\r?\n  provider: elevenlabs\r?\n  voiceId: v_8Kq2\r?\n  label: Low tide\r?\n/, `voice:\n  provider: elevenlabs\n  model: ${V3.id}\n  voiceId: v_8Kq2\n  label: Low tide\n`);
    assert.notEqual(swapped, raw);
    await writeFile(sheet, swapped);
  };
  const V3_LOW_TIDE: VoiceCandidate = { provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide", attributes: [], local: false, canClone: false };
  /** A cast for the second chapter too: one of Maren's lines in its first paragraph, keyed to the hash the scan gave the chapter. */
  const secondChapterCast = async (worldDir: string, bundle: import("@arke-studio/contracts").WorldBundle) => {
    const chapter = bundle.productions.find((p) => p.meta.id === LEDGER)?.chapters.find((c) => c.id === "the-same-ink");
    assert.ok(chapter?.bodyHash);
    await writeFile(
      join(worldDir, "productions", LEDGER, ".voices", "02-the-same-ink.json"),
      JSON.stringify({ ...castRecord(chapter.bodyHash), lines: [{ speaker: "Maren Kest", sheet: "maren-kest", paragraph: 0, occurrence: 0, quote: "Somebody rebound it in the fifties" }] }),
      "utf8",
    );
  };

  it("a chapter that moved after the book was priced is refused rather than read on that answer, and the next press prices it afresh (R-17; codex on PR 1187)", async () => {
    let sendRef: ((message: ClientMessage) => Promise<void>) | null = null;
    let redirected = false;
    await withHarness(
      {
        models: [ELEVEN, KOKORO, FISH, V3],
        cloud: [V3_LOW_TIDE],
        before: marenOnV3,
        seed: secondChapterCast,
        // The first chapter's narration is where the book is: while it is being made, the
        // second chapter's cloud line is directed — a whisper and a phrase its row takes —
        // which changes what that chapter would send, and so its price.
        synthesize: async () => {
          if (!redirected && sendRef !== null) {
            redirected = true;
            await sendRef({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "02-the-same-ink", block: "p0.1", direction: { delivery: "whispered", speed: 1, cues: [], note: "under her breath" } });
          }
          return wav();
        },
      },
      async ({ events, send }) => {
        sendRef = send;
        await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        const door = await openDoor(send, events);
        assert.deepEqual(door.rows.map((row) => row.castTrouble), [undefined, undefined], "both chapters have a current cast");
        assert.equal(door.price.chapters, 2);
        assert.equal(door.price.cloudBlocks, 2, "Maren's line in each");
        await readBook(send);
        const priced = events.find((e): e is BookPriced => e.type === "audiobook.book-priced");
        assert.ok(priced);
        assert.equal(priced.chapters, 2);
        await readBook(send, { confirmationToken: priced.confirmationToken });
        assert.ok(redirected, "the second chapter was directed while the first was read");
        const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
        assert.equal(finished?.outcome, "read", finished?.reason);
        assert.equal(finished?.chaptersRead, 1);
        assert.equal(finished?.chaptersRefused, 1, "the chapter that moved is left to its row");
        const second = events.filter((e): e is Finished => e.type === "audiobook.finished" && e.chapterId === "the-same-ink");
        assert.deepEqual(second.map((e) => [e.outcome, e.reason]), [["refused", "moved since the book was priced"]]);
        assert.equal(events.filter((e) => e.type === "audiobook.priced").length, 0, "no chapter asks its own price under the book");
        type BookProgress = Extract<DomainEvent, { type: "audiobook.book-progress" }>;
        assert.deepEqual(
          events.filter((e): e is BookProgress => e.type === "audiobook.book-progress").map((e) => [e.chapterId, e.done]),
          [["neap", 1], ["the-same-ink", 2]],
          "the count on the door moves past the refused chapter too",
        );

        // The next press prices what stands now — the directed line — and reads it on that answer.
        await readBook(send);
        const again = events.filter((e): e is BookPriced => e.type === "audiobook.book-priced").at(-1);
        assert.ok(again && again !== priced, "priced afresh");
        assert.equal(again.chapters, 2, "the first chapter's cloud line was flagged behind the queue and is asked for again (R-16), beside the directed line");
        assert.notEqual(again.confirmationToken, priced.confirmationToken, "the directed line is another price");
        await readBook(send, { confirmationToken: again.confirmationToken });
        const last = events.filter((e): e is BookFinished => e.type === "audiobook.book-finished").at(-1);
        assert.equal(last?.outcome, "read", last?.reason);
        assert.equal(last?.chaptersRead, 2);
        assert.equal(last?.chaptersRefused, 0, "read on the price that names what stands now");
      },
    );
  });

  it("a chapter whose title was renamed after the book was priced is refused too: the spoken heading is in the price's name (R-17; codex on PR 1187)", async () => {
    let sendRef: ((message: ClientMessage) => Promise<void>) | null = null;
    let renamed = false;
    await withHarness(
      {
        cloud: [LOW_TIDE],
        before: async (worldDir) => {
          await twoChapters(worldDir);
          // Maren reads on the machine's engine, so the book has a local block to hold while the
          // narrator — a cloud voice here — is what the title costs.
          const sheet = join(worldDir, "characters", "maren-kest.md");
          const raw = await readFile(sheet, "utf8");
          const swapped = raw.replace(/voice:\r?\n  provider: elevenlabs\r?\n  voiceId: v_8Kq2\r?\n  label: Low tide\r?\n/, "voice:\n  provider: kokoro\n  model: kokoro-82m\n  voiceId: bm_george\n  label: George\n");
          assert.notEqual(swapped, raw);
          await writeFile(sheet, swapped);
        },
        seed: secondChapterCast,
        synthesize: async () => {
          if (!renamed && sendRef !== null) {
            renamed = true;
            await sendRef({ kind: "edit-chapter-plan", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "02-the-same-ink", changes: { title: "The same ink, and a longer title than the price was given" } });
          }
          return wav();
        },
      },
      async ({ events, send, bundle }) => {
        sendRef = send;
        await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
        await send({ kind: "set-narrator", voice: { provider: "elevenlabs", model: ELEVEN.id, voiceId: LOW_TIDE.voiceId, label: "Low tide" } });
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        const door = await openDoor(send, events);
        assert.equal(door.price.chapters, 2);
        assert.deepEqual(
          door.price.voices.map((v) => [v.label, v.narrator ?? false, v.local]),
          [["Low tide", true, false], ["George", false, true]],
          "the cloud narrator's own line, and Maren's local voice as its own",
        );
        await readBook(send);
        const priced = events.find((e): e is BookPriced => e.type === "audiobook.book-priced");
        assert.ok(priced);
        await readBook(send, { confirmationToken: priced.confirmationToken });
        assert.ok(renamed, "the second chapter was renamed while the first was read");
        const chapter = bundle().productions.find((p) => p.meta.id === LEDGER)?.chapters.find((c) => c.id === "the-same-ink");
        assert.equal(chapter?.version, 4, "a rename cuts no version");
        const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
        assert.equal(finished?.outcome, "read", finished?.reason);
        assert.equal(finished?.chaptersRead, 1);
        assert.equal(finished?.chaptersRefused, 1);
        const second = events.filter((e): e is Finished => e.type === "audiobook.finished" && e.chapterId === "the-same-ink");
        assert.deepEqual(second.map((e) => [e.outcome, e.reason]), [["refused", "moved since the book was priced"]]);
        await readBook(send);
        const again = events.filter((e): e is BookPriced => e.type === "audiobook.book-priced").at(-1);
        assert.ok(again && again !== priced);
        assert.ok(again.characters > priced.characters, "the longer heading is in the new price");
      },
    );
  });

  it("a chapter refused before the book begins is no chapter of its count, and the count moves past the ones read (codex on PR 1187)", () =>
    withHarness({ before: twoChapters, castHash: `sha256:${"0".repeat(64)}`, seed: secondChapterCast }, async ({ events, send }) => {
      // Under cast the first chapter's cast has moved and the second's is current: the first is
      // refused and the count on the door still moves past it.
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
      await readBook(send);
      const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
      assert.equal(finished?.outcome, "read", finished?.reason);
      assert.deepEqual([finished?.chaptersRead, finished?.chaptersRefused], [1, 1]);
      type BookProgress = Extract<DomainEvent, { type: "audiobook.book-progress" }>;
      const progress = events.filter((e): e is BookProgress => e.type === "audiobook.book-progress");
      assert.deepEqual(progress.map((e) => [e.chapterId, e.done, e.chapters]), [["the-same-ink", 1, 1]], "a chapter refused before the run is no chapter of the book's count; the one read is");
    }));

  it("a chapter retired after the book was priced is left out when the book reaches it (codex on PR 1187)", async () => {
    let sendRef: ((message: ClientMessage) => Promise<void>) | null = null;
    let retired = false;
    await withHarness(
      {
        before: twoChapters,
        synthesize: async () => {
          if (!retired && sendRef !== null) {
            retired = true;
            await sendRef({ kind: "retire-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "02-the-same-ink" });
          }
          return wav();
        },
      },
      async ({ worldDir, events, send, bundle }) => {
        sendRef = send;
        await readBook(send);
        assert.ok(retired);
        assert.equal(bundle().productions.find((p) => p.meta.id === LEDGER)?.chapters.find((c) => c.id === "the-same-ink")?.retired, true);
        const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
        assert.equal(finished?.outcome, "read", finished?.reason);
        assert.deepEqual([finished?.chaptersRead, finished?.chaptersRefused], [1, 1]);
        assert.equal(events.some((e) => e.type === "audiobook.started" && e.chapterId === "the-same-ink"), false, "never begun");
        assert.ok(!existsSync(recordPath(worldDir, "02-the-same-ink")), "nothing written for it");
      },
    );
  });

  it("a chapter changed to outlined while a book reads is skipped before its first request", async () => {
    let outline: (() => Promise<void>) | null = null;
    let changed = false;
    await withHarness({ before: twoChapters, synthesize: async () => {
      if (!changed && outline !== null) { changed = true; await outline(); }
      return wav();
    } }, async ({ worldDir, store, events, send }) => {
      outline = async () => {
        const path = `productions/${LEDGER}/chapters/02-the-same-ink.md`;
        const file = join(worldDir, path);
        await writeFile(file, (await readFile(file, "utf8")).replace(/^status:.*$/m, "status: outlined"));
        await store.reconcileExternalEdit(path);
      };
      await readBook(send);
      assert.ok(changed);
      const finished = events.find((event): event is BookFinished => event.type === "audiobook.book-finished");
      assert.deepEqual([finished?.chaptersRead, finished?.chaptersRefused], [1, 1]);
      assert.equal(events.some(event => event.type === "audiobook.started" && event.chapterId === "the-same-ink"), false);
      assert.equal(existsSync(recordPath(worldDir, "02-the-same-ink")), false);
    });
  });

  it("a new narrator re-checks every standing direction, as a reading switch does (R-13; codex on PR 1187)", () =>
    withHarness({ models: [ELEVEN, KOKORO, FISH, V3], cloud: [V3_LOW_TIDE] }, async ({ worldDir, events, send }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-narrator", voice: { provider: "elevenlabs", model: V3.id, voiceId: V3_LOW_TIDE.voiceId, label: "Low tide" } });
      // The title, narration, directed for Eleven v3: a whisper and a phrase.
      await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { delivery: "whispered", speed: 1, cues: [], note: "under her breath" } });
      type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
      const written = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1);
      assert.ok(written?.record, written?.refused);
      assert.equal(written.record.direction["title"]?.plan.delivery, "whispered");
      // Back to the shipped local voice: Kokoro reads measured or urgent, and takes no phrase.
      await send({ kind: "set-narrator", voice: null });
      type Conformed = Extract<DomainEvent, { type: "audiobook.conformed" }>;
      const conformed = events.find((e): e is Conformed => e.type === "audiobook.conformed");
      assert.ok(conformed, "said how many");
      assert.deepEqual([conformed.dropped, conformed.held, conformed.chapters], [0, 2, 1]);
      // Held, not dropped (R-47): kept for a narrator that can read them again.
      const record = await readRecord(worldDir);
      assert.equal(record.direction["title"]?.plan.delivery, "whispered");
      assert.equal(record.direction["title"]?.plan.note, "under her breath");
      // A note that fits the old phrase is written under that key (design turn 181), so the
      // builds before the rename still read the record, and the world is not raised for it.
      const raw = JSON.parse(await readFile(recordPath(worldDir), "utf8")) as { direction: Record<string, { plan: Record<string, unknown> }> };
      assert.equal(raw.direction["title"]?.plan["phrase"], "under her breath");
      assert.equal(raw.direction["title"]?.plan["note"], undefined);
      assert.ok(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion < 43);
    }));

  it("a direction older builds cannot read raises the world first: no delivery, a sound, a longer note (design turn 181)", () =>
    withHarness({}, async ({ worldDir, events, send }) => {
      // A plan that names no delivery: the reader's own reading.
      await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "title", direction: { speed: 1, cues: [] } });
      type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
      const written = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1);
      assert.ok(written?.record, written?.refused);
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 43);
      assert.equal((await readRecord(worldDir)).direction["title"]?.plan.delivery, undefined);
    }));

  it("a block note past sixty characters uses the note key and its legacy compatibility boundary", () =>
    withHarness({}, async ({ worldDir, store }) => {
      const note = "quiet and measured, letting the last words carry uncertainty without changing the narrator";
      const record = emptyAudiobook(1, `sha256:${"0".repeat(64)}`, CLOCK);
      record.direction.title = { textHash: audiobookTextHash("Neap"), at: CLOCK, plan: directionPlan("Neap", { delivery: "measured", note, speed: 1, cues: [] }) };
      await writeAudiobook(store, LEDGER, "01-neap", record);
      const raw = JSON.parse(await readFile(recordPath(worldDir), "utf8"));
      assert.equal(raw.direction.title.plan.note, note);
      assert.equal(raw.direction.title.plan.phrase, undefined);
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 43);
    }));

  it("a chapter read pressed while the book is being read is refused in a word, and a chapter its own run holds is left to that run (codex on PR 1187)", async () => {
    let releaseFirst: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    await withHarness(
      {
        before: twoChapters,
        synthesize: async () => {
          calls += 1;
          if (calls === 1) await first;
          return wav();
        },
      },
      async ({ events, send, replay, bundle }) => {
        const run = readBook(send);
        while (calls < 1) await new Promise((resolve) => setTimeout(resolve, 5));
        await read(send, { chapterFile: "02-the-same-ink" });
        const refused = events.filter((e): e is Finished => e.type === "audiobook.finished");
        assert.deepEqual(refused.map((e) => [e.chapterId, e.outcome, e.reason]), [["the-same-ink", "refused", "the book is being read"]], "the press is answered, and the book is not disturbed");
        // The reading holds while the book is read, whichever window asks (codex on PR 1187).
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        assert.notEqual(bundle().productions.find((p) => p.meta.id === LEDGER)?.audiobook?.reading, "cast", "a switch under the run is refused");
        // A window that rejoins now is told how far the book and the chapter are, not `0 of 0`.
        const replayedBook = replay().find((e): e is BookStarted => e.type === "audiobook.book-started");
        assert.deepEqual([replayedBook?.chapters, replayedBook?.done, replayedBook?.replayed], [2, 0, true]);
        const replayedChapter = replay().find((e): e is Extract<DomainEvent, { type: "audiobook.started" }> => e.type === "audiobook.started");
        assert.ok(replayedChapter && replayedChapter.toMake > 0 && replayedChapter.made === 0, "the chapter's counts, at its first block");
        releaseFirst();
        await run;
        const finished = events.find((e): e is BookFinished => e.type === "audiobook.book-finished");
        assert.equal(finished?.outcome, "read", finished?.reason);
        assert.equal(finished?.chaptersRead, 2, "the book read both chapters itself");
      },
    );
  });

  it("the door's reading is the book's own, with no chapter to read it off (R-11; codex on PR 1187)", () =>
    withHarness(
      {
        before: async (worldDir) => {
          for (const file of ["01-neap", "02-the-same-ink", "03-nothing-wrong-with-it", "04-her-own-hand"]) {
            const path = join(worldDir, "productions", LEDGER, "chapters", `${file}.md`);
            const raw = await readFile(path, "utf8");
            await writeFile(path, raw.replace(/^---\r?\n/, "---\nretired: true\n"));
          }
        },
      },
      async ({ events, send }) => {
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        const door = await openDoor(send, events);
        assert.deepEqual(door.rows, [], "every chapter is retired");
        assert.equal(door.reading, "cast", "the seg holds where it was put");
        assert.equal(door.price.chapters, 0);
      },
    ));

  it("the price's lines are one a voice: the narrator's own apart from a cast voice on the same engine, a cloud voice priced, a speaker stood in for apart (R-17; codex on PR 1187)", () => {
    type Line = Parameters<typeof bookPriceLines>[1][number];
    const george = { provider: "kokoro", model: KOKORO.id, voiceId: "bm_george", label: "George" };
    const tide = { provider: "kokoro", model: KOKORO.id, voiceId: "af_tide", label: "Tide" };
    const anna = { provider: "elevenlabs", model: ELEVEN.id, voiceId: "v_anna", label: "Anna" };
    let n = 0;
    const block = (text: string, reader: typeof george, extra: Partial<Line> & { speaker?: string } = {}): Line => {
      const { speaker, ...rest } = extra;
      return { block: { key: `p${n++}.0`, paragraph: n, text, ...(speaker !== undefined ? { speaker } : {}) }, reader, local: reader.provider === "kokoro", text, ...rest } as Line;
    };
    const speaking = [
      block("Chapter 1 · Neap", george),
      block("Maren counted the bells.", george),
      block("“Six,” said Maren.", tide, { sheet: "maren-kest", speaker: "Maren Kest" }),
      block("“Seven,” said Anna.", anna, { sheet: "anna-vale", speaker: "Anna Vale" }),
      block("“Eight,” said Odile.", george, { sheet: "odile-sarn", speaker: "Odile Sarn", substituted: "no voice" }),
      block("“Nine,” said Tam.", george, { speaker: "Tam Rusk", substituted: "no sheet" }),
    ];
    const misses = [speaking[3]!];
    const lines = bookPriceLines(george, speaking, misses, (b) => b.text.length * 300, (sheet) => (sheet === "odile-sarn" ? "Odile Sarn" : sheet));
    assert.deepEqual(
      lines.map((line) => [line.label, line.narrator ?? false, line.local, line.speaker ?? null, line.substituted ?? null, line.characters, line.estimatedMicroUsd]),
      [
        ["George", true, true, null, null, "Chapter 1 · Neap".length + "Maren counted the bells.".length, 0],
        ["Tide", false, true, null, null, "“Six,” said Maren.".length, 0],
        ["Anna", false, false, null, null, "“Seven,” said Anna.".length, "“Seven,” said Anna.".length * 300],
        ["George", false, true, "Odile Sarn", "no voice", "“Eight,” said Odile.".length, 0],
        ["George", false, true, "Tam Rusk", "no sheet", "“Nine,” said Tam.".length, 0],
      ],
      "Maren's Kokoro voice is her own line, not the narrator's; a speaker with no sheet is stood in for by name, never folded into the narrator's words",
    );
  });

  it("a designed voice is named by the world, never by its target, on the speaker's reader and the price's line (owner, 2026-10-03)", () => {
    // The door's Cast read `Ife / designed:dv_…:1 · Google · cloud · 16 blocks`: the sheet's
    // voice carried no label, and the target stood in for one.
    const target = "designed:dv_01M3WMVV9W7J85PPRYQJ0YB26G:1";
    const designedVoices = [{ id: "dv_01M3WMVV9W7J85PPRYQJ0YB26G", revision: 1, name: "Ife's voice" }];
    const narrator = { provider: "kokoro", model: KOKORO.id, voiceId: "bm_george", label: "George" };
    const ife = { id: "ife", name: "Ife", voice: { provider: "google", model: "gemini-3.8-flash-tts", voiceId: target, assignedAtVersion: 1 } } as unknown as Parameters<typeof assignReaders>[3][number];
    const [planned] = assignReaders([{ key: "p0.0", paragraph: 0, text: "“Wait,” said Ife.", speaker: "Ife", sheet: "ife" }], "cast", narrator, [ife], [], null, undefined, new Set(), {}, {}, designedVoices);
    assert.equal(planned?.assigned.voiceId, target, "the target still addresses the voice");
    assert.equal(planned?.assigned.label, "Ife's voice");
    type Line = Parameters<typeof bookPriceLines>[1][number];
    const unlabelled = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: target };
    const line = { block: { key: "p0.0", paragraph: 0, text: "“Wait,” said Ife.", speaker: "Ife" }, reader: unlabelled, local: false, text: "“Wait,” said Ife.", sheet: "ife" } as unknown as Line;
    const [priced] = bookPriceLines(narrator, [line], [line], () => 1, () => "Ife", { designedVoices });
    assert.equal(priced?.label, "Ife's voice");
  });

  it("switching the reading re-checks every standing direction against its new reader, holding what that row cannot carry and saying how many (R-13, R-47)", () =>
    withHarness(
      {
        models: [ELEVEN, KOKORO, FISH, V3],
        cloud: [{ provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide", attributes: [], local: false, canClone: false }],
        before: async (worldDir) => {
          const sheet = join(worldDir, "characters", "maren-kest.md");
          const raw = await readFile(sheet, "utf8");
          const swapped = raw.replace(/voice:\r?\n  provider: elevenlabs\r?\n  voiceId: v_8Kq2\r?\n  label: Low tide\r?\n/, `voice:\n  provider: elevenlabs\n  model: ${V3.id}\n  voiceId: v_8Kq2\n  label: Low tide\n`);
          assert.notEqual(swapped, raw);
          await writeFile(sheet, swapped);
        },
      },
      async ({ worldDir, events, send }) => {
        await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "cast" });
        // Maren's line, directed for Eleven v3: whispered, with a phrase — both beyond Kokoro.
        const door = await openDoor(send, events);
        const line = door.rows[0]!;
        assert.equal(line.castTrouble, undefined);
        await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.1", direction: { delivery: "whispered", speed: 1, cues: [], note: "under her breath" } });
        type Recorded = Extract<DomainEvent, { type: "audiobook.record" }>;
        const written = events.filter((e): e is Recorded => e.type === "audiobook.record").at(-1);
        assert.ok(written?.record, written?.refused);
        assert.equal(written.record.direction["p0.1"]?.plan.delivery, "whispered");

        await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "narrator" });
        // One reader, one block (design turn 190): under the narrator Maren's line is read inside its
        // paragraph, so the direction written for the line has no block of its own to re-check against
        // Kokoro. It stays on the record, inert, for when the cast is back; nothing is held or dropped.
        type Conformed = Extract<DomainEvent, { type: "audiobook.conformed" }>;
        const conformed = events.find((e): e is Conformed => e.type === "audiobook.conformed");
        assert.equal(conformed?.held ?? 0, 0);
        assert.equal(conformed?.dropped ?? 0, 0);
        const record = await readRecord(worldDir);
        assert.equal(record.direction["p0.1"]?.plan.delivery, "whispered", "kept on the record for the cast");
        assert.equal(record.direction["p0.1"]?.plan.note, "under her breath");
      },
    ));

  it("asks the transcriber afresh: a door opened before whisper answers has no Requests, and the ask after it answers does (design turn 185d, 2026-10-05)", () => {
    // Installed 0.5.60-local.24 opened the page before the start-up probe had heard whisper, and
    // the door it was given then had no Requests row and no request count until something else
    // asked again. Each ask reads the transcriber as it stands; a window asks again on the
    // `provider.status` the probe publishes.
    let whisper = false;
    const validators = { whispercpp: { validateKey: async () => [{ capability: "voice-stt" as const, available: whisper, ...(whisper ? {} : { reason: "whisper.cpp is not running on this machine" }) }] } };
    // George read grouped: a reader that groups, billed by the token, so only the transcriber decides.
    const groupable: ManifestModel = { ...KOKORO, cadence: { ...KOKORO.cadence!, groupable: true }, pricing: {
      kind: "perToken", microUsdPerMillionInput: 500000, microUsdPerMillionOutput: 9000000,
      speech: { tier: "standard", maxInputTokens: 8192, maxOutputTokens: 16384, audioTokensPerSecond: 25, rates: [
        { version: "intro", effectiveFrom: "2026-09-01T00:00:00.000Z", microUsdPerMillionInput: 500000, microUsdPerMillionOutput: 9000000 },
      ] },
    } };
    return withHarness({ models: [ELEVEN, groupable, FISH], validators }, async ({ events, send, probeLocal }) => {
      await probeLocal();
      const before = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6F1");
      assert.equal(before.requests, undefined, "no transcriber yet, so no Requests row");
      whisper = true;
      await probeLocal();
      type Status = Extract<DomainEvent, { type: "provider.status" }>;
      const status = events.filter((e): e is Status => e.type === "provider.status").at(-1);
      assert.ok(status?.providers.some((p) => p.id === "whispercpp" && p.probes.some((probe) => probe.capability === "voice-stt" && probe.available)), "the probe tells the windows whisper answers");
      const after = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6F2");
      assert.equal(after.requests, "grouped", "the next ask offers the book's requests");
    });
  });
});

describe("one narrator performs the cast, and a narrator for the book (turn 155g/h, SPEC-047 R-44..R-48)", () => {
  type Door = Extract<DomainEvent, { type: "audiobook.door" }>;
  const openDoor = async (send: (message: ClientMessage) => Promise<void>, events: DomainEvent[], requestId = "01J8F3K2QW9VZX4N7M0RTYB6E1") => {
    await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
    const answer = events.filter((e): e is Door => e.type === "audiobook.door" && e.requestId === requestId).at(-1);
    assert.ok(answer?.door, answer?.refused);
    return answer.door;
  };
  const HEART = { provider: "kokoro", model: KOKORO.id, voiceId: "af_heart", label: "Heart" };
  const TWO = [
    { id: "bm_george", label: "George", attributes: [] },
    { id: "af_heart", label: "Heart", attributes: [] },
  ];

  it("saves a complete character brief through the command without the old sixty-character truncation", () =>
    withHarness({}, async ({ worldDir, send }) => {
      const note = "same narrator, slightly higher register with clipped British articulation, preserve the narrator's familiar timbre";
      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note });
      const book = JSON.parse(await readFile(join(worldDir, "productions", LEDGER, ".audiobook", "book.json"), "utf8"));
      assert.equal(book.notes["maren-kest"], note);
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 78);
    }));

  it("under performed the narrator reads every line, a narrator that takes no phrase holds the note, and the take and the door say so (R-44, R-45)", () =>
    withHarness({}, async ({ worldDir, store, events, requests, send }) => {
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "performed" });
      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note: "low, clipped" });
      const book = JSON.parse(await readFile(join(worldDir, "productions", LEDGER, ".audiobook", "book.json"), "utf8"));
      assert.deepEqual([book.reading, book.notes], ["performed", { "maren-kest": "low, clipped" }]);
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 34, "the book's new fields fence the world past the builds that cannot read them (R-49)");
      const door = await openDoor(send, events);
      const maren = door.voices.find((row) => row.sheet === "maren-kest");
      assert.deepEqual([maren?.state, maren?.note, maren?.noteHeld], ["narrator", "low, clipped", true], "Kokoro takes no phrase: said before anything is made");
      await read(send);
      const line = normalizeSpeechText(SPAN);
      // One reader, one block (design turn 190): the line is read inside its paragraph, with the
      // narration around it, as one passage.
      assert.ok(requests.some((r) => r.text.includes(line) && r.text.length > line.length), "read plain, the note held");
      const record = await readRecord(worldDir);
      assert.equal(record.takes["p0.0"]?.noteHeld, true, "the take records the note was not played");
      assert.equal(record.takes["p0.1"], undefined, "the line is not a take of its own");

      // A narrator that takes a phrase plays it ahead of the line (R-45).
      const prepared = await prepareChapter(store, LEDGER, "neap", { narrator: { provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide" }, models: [ELEVEN, KOKORO, FISH, V3], catalogue: [{ provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide", attributes: [], local: false, canClone: false }] }, () => CLOCK, ["p0.0"]);
      assert.equal(prepared.kind, "ready");
      const speaking = prepared.kind === "ready" ? prepared.prepared.speaking.find((block) => block.block.key === "p0.0") : undefined;
      assert.ok(speaking?.parts[0]?.startsWith("[low, clipped] "), `the note leads: ${speaking?.parts[0]}`);
      assert.equal(speaking?.noteHeld, undefined);

      // A note changed makes the speaker's lines stale, and nobody else's.
      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note: "flat, far off" });
      const after = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6E2");
      const row = after.rows.find((candidate) => candidate.chapterId === "neap");
      assert.equal(row?.stale, 1, "the one block that holds Maren's line");
    }));

  it("a character's narration is the note every book inherits; the book's own wins, and emptying it falls back (design turn 200, R-165, R-166)", () =>
    withHarness({}, async ({ worldDir, store, events, send }) => {
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "performed" });
      await send({ kind: "set-sheet-narration", worldId: WORLD_ID, path: "characters/maren-kest.md", narration: "  low, clipped " });
      const sheet = await readFile(join(worldDir, "characters", "maren-kest.md"), "utf8");
      assert.match(sheet, /^narration: low, clipped$/m, "written trimmed onto the sheet");
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 68, "the sheet's new field fences the world past the builds that would drop the sheet");
      const narrator = { provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide" };
      const room = { narrator, models: [ELEVEN, KOKORO, FISH, V3], catalogue: [{ provider: "elevenlabs", model: V3.id, voiceId: "v_8Kq2", label: "Low tide", attributes: [], local: false, canClone: false }] };
      const lead = async () => {
        const prepared = await prepareChapter(store, LEDGER, "neap", room, () => CLOCK, ["p0.0"]);
        assert.equal(prepared.kind, "ready");
        return prepared.kind === "ready" ? prepared.prepared.speaking.find((block) => block.block.key === "p0.0")?.parts[0] : undefined;
      };
      assert.ok((await lead())?.startsWith("[low, clipped] "), "the book has no note of its own, so the character's leads");
      const door = await openDoor(send, events);
      assert.equal(door.voices.find((row) => row.sheet === "maren-kest")?.note, "low, clipped", "the door says the inherited note");

      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note: "flat, far off" });
      assert.ok((await lead())?.startsWith("[flat, far off] "), "the book's own wins for this book");
      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note: null });
      assert.ok((await lead())?.startsWith("[low, clipped] "), "emptied, it falls back to the character's");

      await send({ kind: "set-sheet-narration", worldId: WORLD_ID, path: "characters/maren-kest.md", narration: null });
      assert.doesNotMatch(await readFile(join(worldDir, "characters", "maren-kest.md"), "utf8"), /^narration:/m, "cleared, the field goes");
      assert.ok(!(await lead())?.startsWith("["), "no note anywhere: read plain");
    }));

  it("takes follow the reader: a narrator switched back makes its kept takes current again without a call (R-46, R-48)", () =>
    withHarness({ localVoices: TWO }, async ({ worldDir, events, spoken, send }) => {
      await read(send);
      const george = await readRecord(worldDir);
      const made = spoken.length;
      assert.ok(made > 0);
      // Before the switch, what it would do (R-46): every block goes stale, the takes stay.
      await send({ kind: "quote-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, requestId: "01J8F3K2QW9VZX4N7M0RTYB6E3", voice: HEART });
      type Quote = Extract<DomainEvent, { type: "audiobook.narrator-quote" }>;
      const quote = events.find((e): e is Quote => e.type === "audiobook.narrator-quote");
      assert.ok(quote && quote.refused === undefined, quote?.refused);
      assert.equal(quote.stale, Object.keys(george.takes).length);
      assert.equal(quote.kept, Object.keys(george.takes).length);
      assert.equal(quote.estimatedMicroUsd, 0, "a local narrator is free");

      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: HEART });
      const door = await openDoor(send, events);
      assert.equal(door.voices[0]?.name, "Heart");
      assert.equal(door.voices[0]?.book, true, "the book's own narrator, said on its chip");
      assert.equal(door.rows.find((row) => row.chapterId === "neap")?.made, 0, "George's takes are stale under Heart");
      await read(send);
      assert.ok(spoken.length > made, "Heart reads the chapter");
      const heart = await readRecord(worldDir);
      assert.equal(heart.takes["p0.0"]?.reader.voiceId, "af_heart");

      // Back to the app's narrator: George's takes are still on the shelf, and are chosen again.
      const before = spoken.length;
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: null });
      assert.equal(spoken.length, before, "no call");
      const back = await readRecord(worldDir);
      for (const [key, take] of Object.entries(george.takes)) assert.equal(back.takes[key]?.artifactId, take.artifactId, `${key} is George's take again`);
      const again = await openDoor(send, events, "01J8F3K2QW9VZX4N7M0RTYB6E4");
      const neap = again.rows.find((row) => row.chapterId === "neap");
      assert.equal(neap?.made, neap?.total, "every block made");
      assert.equal(again.voices[0]?.book, undefined);
    }));

  it("a line heard is a preview in the speech cache, never a take (R-45)", () =>
    withHarness({}, async ({ worldDir, events, send }) => {
      type Heard = Extract<DomainEvent, { type: "audiobook.heard" }>;
      const hear = async (requestId: string) => {
        await send({ kind: "hear-audiobook-line", worldId: WORLD_ID, productionId: LEDGER, requestId, chapterFile: "01-neap", block: "p0.0" });
        const heard = events.find((e): e is Heard => e.type === "audiobook.heard" && e.requestId === requestId);
        assert.ok(heard?.file, heard?.refused);
        return heard;
      };
      const first = await hear("01J8F3K2QW9VZX4N7M0RTYB6E5");
      assert.equal(first.cached, false);
      assert.ok(existsSync(join(worldDir, first.file!)));
      const second = await hear("01J8F3K2QW9VZX4N7M0RTYB6E6");
      assert.equal(second.cached, true, "the same line heard again is the cached file");
      assert.equal(second.file, first.file);
      assert.equal(existsSync(recordPath(worldDir)), false, "nothing on the record");
    }));

  it("reserves a performed note's UTF-8 bytes before directed Gemini parts are quoted", () =>
    withHarness({}, async ({ store, send }) => {
      await send({ kind: "set-audiobook-reading", worldId: WORLD_ID, productionId: LEDGER, reading: "performed" });
      const note = "穏やかに、低く";
      await send({ kind: "set-audiobook-note", worldId: WORLD_ID, productionId: LEDGER, speaker: "maren-kest", note });
      const model = geminiSpeechModel("flash");
      // The test's own sentence for the ordinary reading: the shipped row sends none (2026-10-08),
      // and what is under test is a style's bytes reserved, not its wording.
      model.cadence!.deliveryMappings.measured = { settings: {}, instruction: "Read calmly and evenly, at a steady pace." };
      model.limits.maxSpeechUtf8Bytes = 82;
      const narrator = { provider: "google", model: model.id, voiceId: "Charon", label: "Charon" };
      const room = { narrator, models: [model], catalogue: [{ ...narrator, attributes: [], local: false, canClone: false }] };
      for (const directed of [false, true]) {
        if (directed) await send({ kind: "set-audiobook-block", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", direction: { delivery: "measured", speed: 1, cues: [] } });
        const made = await prepareChapter(store, LEDGER, "neap", room, () => "2026-09-27T12:00:00Z", ["p0.0"]);
        assert.equal(made.kind, "ready");
        const block = made.prepared.speaking[0]!;
        assert.equal(block.refusal, undefined);
        // Styled Gemini turns retain separators inside each request; their words remain exact.
        assert.equal(normalizeSpeechText(block.parts.join(" ")), normalizeSpeechText(block.text), "the paragraph's words survive the request split");
        const instructions = block.parts.map((_, index) => block.styledParts?.[index]?.map(turn => turn.instructions ?? "").join(" ") ?? block.direction?.perPart[index]?.instructions);
        assert.ok(block.parts.every((part, index) => speechInputFits(part, model.limits, instructions[index])));
        const turns = block.styledParts!.flat(), performed = turns.filter(turn => turn.instructions?.startsWith(note));
        assert.equal(normalizeSpeechText(performed.map(turn => turn.text).join(" ")), normalizeSpeechText(block.block.rows!.filter(row => row.sheet === "maren-kest").map(row => row.text).join(" ")), "the character's note belongs only to her words");
        assert.ok(turns.filter(turn => !performed.includes(turn)).every(turn => turn.instructions?.startsWith("Natural narration.")));
        if (directed) {
          assert.ok(block.parts.length > 1);
          assert.ok(instructions.every(instruction => instruction?.includes("Read calmly")));
          const token = chapterPriceToken(WORLD_ID, LEDGER, "neap", made.prepared.plan.chapter, made.prepared.misses);
          model.cadence!.deliveryMappings.measured!.instruction = "Read softly and evenly, at a steady pace.";
          const changed = await prepareChapter(store, LEDGER, "neap", room, () => "2026-09-27T12:00:00Z", ["p0.0"]);
          assert.equal(changed.kind, "ready");
          assert.equal(changed.prepared.speaking[0]!.parts.length, block.parts.length);
          assert.equal(changed.prepared.estimate, made.prepared.estimate);
          assert.notEqual(changed.prepared.speaking[0]!.compiledSpeechHash, block.compiledSpeechHash);
          assert.notEqual(chapterPriceToken(WORLD_ID, LEDGER, "neap", changed.prepared.plan.chapter, changed.prepared.misses), token, "a same-price change of compiled style still needs a new quote");
        }
        // Each part priced at its estimate, its style counted; the service limits stay its cap.
        assert.equal(made.prepared.estimate, block.quotes.reduce((sum, quote) => sum + quote.expectedMicroUsd, 0));
        assert.ok(made.prepared.estimate < block.parts.length * 151552);
        for (const quote of block.quotes) assert.equal(quote.authorisedMicroUsd, 151552);
        assert.ok(block.quotes.every((quote, index) => quote.quantities.inputTextTokens! > quoteSpeech(model, block.parts[index]!, { at: "2026-09-27T12:00:00Z" }).quantities.inputTextTokens!), "the note's sentence is counted");
      }
      model.limits.maxSpeechUtf8Bytes = 8;
      const refused = await prepareChapter(store, LEDGER, "neap", room, () => "2026-09-27T12:00:00Z", ["p0.0"]);
      assert.equal(refused.kind, "ready");
      if (refused.kind === "ready") {
        assert.ok(refused.prepared.speaking[0]?.refusal);
        assert.equal(refused.prepared.estimate, 0, "impossible direction is not offered as paid work");
      }
    }));

  it("quotes every prepared token request before Hear spends, and rejects stale consent", () =>
    withHarness({}, async ({ store, worldDir }) => {
      const model: ManifestModel = { ...ELEVEN, limits: { maxPromptChars: 10, audioFormat: "wav" }, pricing: {
        kind: "perToken", microUsdPerMillionInput: 500000, microUsdPerMillionOutput: 9000000,
        speech: { tier: "standard", maxInputTokens: 8192, maxOutputTokens: 16384, audioTokensPerSecond: 25, rates: [
          { version: "intro", effectiveFrom: "2026-09-01T00:00:00.000Z", microUsdPerMillionInput: 500000, microUsdPerMillionOutput: 9000000 },
        ] },
      } };
      const room = { narrator: LOW_TIDE, models: [model], catalogue: [LOW_TIDE] };
      if (model.pricing.kind !== "perToken") throw new Error("fixture");
      model.pricing.speech!.rates.push({ version: "standard", effectiveFrom: "2027-01-01T00:00:00Z", microUsdPerMillionInput: 1000000, microUsdPerMillionOutput: 18000000 });
      const before = await prepareChapter(store, LEDGER, "neap", room, () => "2026-12-31T23:59:59Z", ["title"]);
      const after = await prepareChapter(store, LEDGER, "neap", room, () => "2027-01-01T00:00:00Z", ["title"]);
      assert.ok(before.kind === "ready" && after.kind === "ready");
      const tokenOf = (prepared: typeof before.prepared) => chapterPriceToken(WORLD_ID, LEDGER, "neap", prepared.plan.chapter, prepared.misses);
      // Twice the rate, twice the estimate, give or take each part's rounding up of a half micro-dollar.
      assert.ok(Math.abs(after.prepared.estimate - before.prepared.estimate * 2) <= before.prepared.misses.flatMap(block => block.quotes).length);
      assert.notEqual(tokenOf(before.prepared), tokenOf(after.prepared), "each token must encode its own displayed price, regardless of the wall clock when it is hashed");
      for (const prepared of [before.prepared, after.prepared]) {
        // The card asks the estimate; each part keeps the service-limit authorisation as its cap (SPEC-049 R-6).
        assert.equal(prepared.estimate, prepared.misses.flatMap(block => block.quotes).reduce((sum, quote) => sum + quote.expectedMicroUsd, 0));
        assert.ok(prepared.estimate < prepared.misses.flatMap(block => block.quotes).reduce((sum, quote) => sum + quote.authorisedMicroUsd, 0));
      }
      const queued: EnqueueInput[] = [];
      const deps = { worldId: WORLD_ID, local: async () => { throw new Error("cloud only"); },
        enqueue: async (input: EnqueueInput) => { queued.push(input); return "job"; },
        waitForJob: async () => { await writeFile(join(worldDir, "hear-part.wav"), wav()); return { status: "succeeded", landedFiles: ["hear-part.wav"] } as Job; } };
      const hear = (quoteToken?: string) => hearAudiobookLine(store, LEDGER, "01-neap", "title", room, { ...deps, quoteToken });
      const initial = await hear();
      assert.ok("quote" in initial);
      assert.ok(initial.quote.parts > 1);
      const parts = before.prepared.speaking.find(block => block.block.key === "title")!.quotes;
      assert.equal(initial.quote.estimatedMicroUsd, parts.reduce((sum, quote) => sum + quote.expectedMicroUsd, 0));
      assert.ok(initial.quote.estimatedMicroUsd < initial.quote.parts * quoteSpeech(model, "", { at: CLOCK }).authorisedMicroUsd, "never the ceiling");
      assert.equal(queued.length, 0);
      assert.ok("quote" in await hear("stale"));
      assert.equal(queued.length, 0);
      const result = await hear(initial.quote.token);
      assert.ok("file" in result);
      assert.equal(queued.length, initial.quote.parts);
      assert.equal(queued.reduce((sum, job) => sum + job.estimatedMicroUsd, 0), initial.quote.estimatedMicroUsd);
      assert.ok("file" in await hear(), "a cache hit needs no new paid consent");
      assert.equal(queued.length, initial.quote.parts);
    }));
});


describe("a chapter's own narrator (SPEC-047 R-195)", () => {
  type Door = Extract<DomainEvent, { type: "audiobook.door" }>;
  type Quote = Extract<DomainEvent, { type: "audiobook.narrator-quote" }>;
  const HEART = { provider: "kokoro", model: KOKORO.id, voiceId: "af_heart", label: "Heart" };
  const TWO = [
    { id: "bm_george", label: "George", attributes: [] },
    { id: "af_heart", label: "Heart", attributes: [] },
  ];
  const INK = "the-same-ink";
  const bookFile = (worldDir: string) => join(worldDir, "productions", LEDGER, ".audiobook", "book.json");

  it("reads its chapter in its own voice and the rest in the book's, and follows the book's again when let go", () =>
    withHarness({ localVoices: TWO }, async ({ worldDir, events, spoken, send }) => {
      const openDoor = async (requestId: string) => {
        await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
        const answer = events.filter((e): e is Door => e.type === "audiobook.door" && e.requestId === requestId).at(-1);
        assert.ok(answer?.door, answer?.refused);
        return answer.door;
      };
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const georgeInk = await readRecord(worldDir, "02-the-same-ink");
      const georgeNeap = await readRecord(worldDir);
      assert.ok(Object.values(georgeInk.takes).every((take) => take.reader.voiceId === "bm_george"));

      // The switch quoted as the chapter's alone: its blocks go stale, the other chapter's do not.
      await send({ kind: "quote-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, requestId: "01J8F3K2QW9VZX4N7M0RTYB6F1", voice: HEART, chapterId: INK });
      const quote = events.find((e): e is Quote => e.type === "audiobook.narrator-quote" && e.requestId === "01J8F3K2QW9VZX4N7M0RTYB6F1");
      assert.ok(quote && quote.refused === undefined, quote?.refused);
      assert.equal(quote.stale, Object.keys(georgeInk.takes).length);
      assert.equal(quote.kept, Object.keys(georgeInk.takes).length);

      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: INK, voice: HEART });
      assert.deepEqual(JSON.parse(await readFile(bookFile(worldDir), "utf8")).chapterNarrators, { [INK]: HEART });
      assert.equal(JSON.parse(await readFile(join(worldDir, "world.json"), "utf8")).schemaVersion, 107, "the new key fences the world past the builds that would drop it (R-49)");

      const door = await openDoor("01J8F3K2QW9VZX4N7M0RTYB6F2");
      const neap = door.rows.find((row) => row.chapterId === "neap")!;
      const ink = door.rows.find((row) => row.chapterId === INK)!;
      assert.equal(neap.made, neap.total, "George's takes stand where George still reads");
      assert.equal(ink.made, 0, "George's takes are stale under Heart");
      assert.equal(door.voices[0]?.name, "George");
      const rest = door.rows.filter((row) => row.chapterId !== INK).reduce((sum, row) => sum + row.total, 0);
      assert.equal(door.voices[0]?.blocks, rest, "the book's narrator counts only what it reads");
      assert.deepEqual(door.chapterNarrators?.map((row) => [row.name, row.chapters, row.blocks]), [["Heart", [INK], ink.total]]);

      const before = spoken.length;
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      assert.equal(spoken.length - before, ink.total, "only the chapter whose narrator changed is read again");
      const heartInk = await readRecord(worldDir, "02-the-same-ink");
      assert.ok(Object.values(heartInk.takes).every((take) => take.reader.voiceId === "af_heart"), "the chapter reads in Heart");
      assert.deepEqual((await readRecord(worldDir)).takes, georgeNeap.takes, "the other chapter is untouched");

      // Chosen for the book from the chapter: the chapter's own goes in the same write, and
      // George's kept takes are its choice again without a call (R-48).
      const made = spoken.length;
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: null, chapterId: INK });
      assert.equal(spoken.length, made, "no call");
      assert.equal(JSON.parse(await readFile(bookFile(worldDir), "utf8")).chapterNarrators, undefined);
      const back = await readRecord(worldDir, "02-the-same-ink");
      for (const [key, take] of Object.entries(georgeInk.takes)) assert.equal(back.takes[key]?.artifactId, take.artifactId, `${key} is George's take again`);
      const again = await openDoor("01J8F3K2QW9VZX4N7M0RTYB6F3");
      assert.equal(again.chapterNarrators, undefined);
      assert.equal(again.rows.find((row) => row.chapterId === INK)?.made, ink.total);
    }));

  it("quotes a book's switch from a chapter with its own as the write makes it, letting the chapter's go (codex on PR 2168)", () =>
    withHarness({ localVoices: TWO }, async ({ worldDir, events, send }) => {
      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: INK, voice: HEART });
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const quote = async (requestId: string, extra: { clears?: string }) => {
        await send({ kind: "quote-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, requestId, voice: null, ...extra });
        const answer = events.find((e): e is Quote => e.type === "audiobook.narrator-quote" && e.requestId === requestId);
        assert.ok(answer && answer.refused === undefined, answer?.refused);
        return answer;
      };
      const inkBlocks = (await quote("01J8F3K2QW9VZX4N7M0RTYB6G1", {})).stale;
      assert.equal(inkBlocks, 0, "the app's narrator for the book, with the chapter keeping Heart, changes nothing");
      const both = await quote("01J8F3K2QW9VZX4N7M0RTYB6G2", { clears: INK });
      const heart = await readRecord(worldDir, "02-the-same-ink");
      assert.equal(both.stale, Object.keys(heart.takes).length, "with the chapter's own let go, every one of Heart's blocks goes stale under George");
    }));

  it("an outlined chapter's own narrator does not hold the book while it cannot read (codex on PR 2168)", () =>
    withHarness({
      cloud: [],
      before: async (worldDir) => {
        const file = join(worldDir, "productions", LEDGER, "chapters", "02-the-same-ink.md");
        await writeFile(file, (await readFile(file, "utf8")).replace(/^status:.*$/m, "status: outlined"));
      },
    }, async ({ events, send, spoken }) => {
      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: INK, voice: { provider: LOW_TIDE.provider, model: LOW_TIDE.model, voiceId: LOW_TIDE.voiceId, label: LOW_TIDE.label } });
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const finished = events.find((e): e is Extract<DomainEvent, { type: "audiobook.book-finished" }> => e.type === "audiobook.book-finished");
      assert.equal(finished?.outcome, "read", finished?.reason);
      assert.ok(spoken.length > 0, "the chapters with prose are read");
    }));

  it("refuses a designed voice the world does not hold, and plans the chapter in its own voice for listening", () =>
    withHarness({ localVoices: TWO }, async ({ store, worldDir, send }) => {
      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: INK, voice: { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "designed:dv_01M5M286AZGETPNR4RV0QSD414:1", label: "Elsewhere" } });
      assert.equal(existsSync(bookFile(worldDir)), false, "nothing written for another world's voice");
      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: "no-such-chapter", voice: HEART });
      assert.equal(existsSync(bookFile(worldDir)), false, "nor for a chapter the book does not have");
      await send({ kind: "set-audiobook-chapter-narrator", worldId: WORLD_ID, productionId: LEDGER, chapterId: INK, voice: HEART });
      assert.equal((await anyNarrator(store, LEDGER, INK)).voiceId, "af_heart");
      assert.equal((await anyNarrator(store, LEDGER, "02-the-same-ink")).voiceId, "af_heart", "by its file as well as its id");
      assert.notEqual((await anyNarrator(store, LEDGER, "neap")).voiceId, "af_heart", "another chapter keeps the book's");
    }));
});

describe("the room a chapter reads in (R-195)", () => {
  it("swaps in the chapter's narrator with its binding, availability and description, and leaves another chapter the book's", () => {
    const book = { provider: "kokoro", model: KOKORO.id, voiceId: "bm_george" };
    const own = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "designed:dv_x:1" };
    const room = { narrator: book, models: [], catalogue: [], unavailable: "the book's reason", designedBinding: { target: "designed:dv_book:1", remoteId: "r", expiresAt: CLOCK }, narratorDescription: "the book's brief",
      chapterNarrators: { ink: { narrator: own, unavailable: "the chapter's reason" } } };
    const ink = chapterRoom(room, "ink");
    assert.deepEqual(ink.narrator, own);
    assert.equal(ink.unavailable, "the chapter's reason");
    assert.equal(ink.designedBinding, undefined, "the book's binding is not the chapter's");
    assert.equal(ink.narratorDescription, undefined, "nor its description");
    assert.equal(chapterRoom(room, "neap"), room);
  });

  it("names every narrator of the book as a narrator on the price", () => {
    const george = { provider: "kokoro", model: KOKORO.id, voiceId: "bm_george" };
    const heart = { provider: "kokoro", model: KOKORO.id, voiceId: "af_heart" };
    const block = (reader: typeof george, text: string) => ({ block: { key: text, text }, text, reader, local: true, parts: [text] }) as unknown as Parameters<typeof bookPriceLines>[1][number];
    const lines = bookPriceLines([george, heart], [block(george, "one"), block(heart, "two")], [], () => 0, (sheet) => sheet);
    assert.deepEqual(lines.map((line) => [line.label, line.narrator]), [["bm_george", true], ["af_heart", true]]);
  });
});

describe("an explicit book narrator never falls back (#1752)", () => {
  it("preserves the saved voice and refuses chapter, book and audition before a quote", () =>
    withHarness({ cloud: [] }, async ({ send, events, spoken, bundle }) => {
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: { provider: LOW_TIDE.provider, model: LOW_TIDE.model, voiceId: LOW_TIDE.voiceId, label: LOW_TIDE.label } });

      await read(send);
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      await send({ kind: "hear-audiobook-line", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap", block: "p0.0", requestId: "01J8F3K2QW9VZX4N7M0RTYB6E3" });
      assert.match(events.find(e => e.type === "audiobook.finished")?.reason ?? "", /Low tide is unavailable · ElevenLabs doesn't list this voice now/);
      assert.match(events.find(e => e.type === "audiobook.book-finished")?.reason ?? "", /Low tide.*unavailable/);
      assert.match(events.find(e => e.type === "audiobook.heard")?.refused ?? "", /Low tide.*unavailable/);
      assert.equal(events.some(e => e.type === "audiobook.priced" || e.type === "audiobook.book-priced"), false);
      assert.deepEqual(spoken, []);
      assert.equal(bundle().productions.find(p => p.meta.id === LEDGER)?.audiobook?.narrator?.voiceId, LOW_TIDE.voiceId);
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: null });
      await read(send);
      assert.ok(spoken.length > 0, "explicit reset permits the inherited reader");
    }));

  it("says a narrator's provider wants payment, holds Read and Direct on it, and the door says why (issue 1661)", () =>
    withHarness({ cloud: [LOW_TIDE], direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })), summary: "Measured." }) }, async ({ send, events, spoken, fault }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: { provider: LOW_TIDE.provider, model: LOW_TIDE.model, voiceId: LOW_TIDE.voiceId, label: LOW_TIDE.label } });
      fault("elevenlabs", "elevenlabs: HTTP 402 payment_required");

      await read(send);
      assert.match(events.find(e => e.type === "audiobook.finished")?.reason ?? "", /Low tide is unavailable · ElevenLabs needs payment\./);
      assert.equal(events.some(e => e.type === "audiobook.priced"), false, "refused before a price is asked");
      assert.deepEqual(spoken, []);

      // Directed for George, the chapter came back `0 directed, 5 dropped` and would have read in another voice.
      await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
      const directed = events.find((e): e is Extract<DomainEvent, { type: "direction.finished" }> => e.type === "direction.finished");
      assert.equal(directed?.outcome, "unavailable");
      assert.match(directed?.reason ?? "", /ElevenLabs needs payment/);
      assert.equal(directed?.proposed, undefined);

      const requestId = "01J8F3K2QW9VZX4N7M0RTYB6D9";
      await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
      const door = events.filter((e): e is Extract<DomainEvent, { type: "audiobook.door" }> => e.type === "audiobook.door" && e.requestId === requestId).at(-1)?.door;
      assert.ok(door);
      assert.equal(door.voices[0]?.name, "Low tide", "the book keeps its narrator");
      assert.equal(door.voices[0]?.unavailable, "ElevenLabs needs payment");
    }));

  it("a narrator no voice list could resolve holds Direct and is said on the door, as Read refuses it (codex on PR 1869)", () =>
    withHarness({ voiceless: true, direction: async (input) => ({ blocks: input.blocks.map((block) => ({ block: block.key, delivery: "measured" })), summary: "Measured." }) }, async ({ send, events }) => {
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: { provider: LOW_TIDE.provider, model: LOW_TIDE.model, voiceId: LOW_TIDE.voiceId, label: LOW_TIDE.label } });
      await send({ kind: "direct-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "01-neap" });
      const directed = events.find((e): e is Extract<DomainEvent, { type: "direction.finished" }> => e.type === "direction.finished");
      assert.equal(directed?.outcome, "unavailable");
      assert.match(directed?.reason ?? "", /voice list didn't load/);
      const requestId = "01J8F3K2QW9VZX4N7M0RTYB6DB";
      await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
      const door = events.filter((e): e is Extract<DomainEvent, { type: "audiobook.door" }> => e.type === "audiobook.door" && e.requestId === requestId).at(-1)?.door;
      assert.equal(door?.voices[0]?.unavailable, "the voice list didn't load");
    }));

  it("a book narrator that can read has nothing said of it on the door", () =>
    withHarness({ cloud: [LOW_TIDE] }, async ({ send, events }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: { provider: LOW_TIDE.provider, model: LOW_TIDE.model, voiceId: LOW_TIDE.voiceId, label: LOW_TIDE.label } });
      const requestId = "01J8F3K2QW9VZX4N7M0RTYB6DA";
      await send({ kind: "open-audiobook", worldId: WORLD_ID, productionId: LEDGER, requestId });
      const door = events.filter((e): e is Extract<DomainEvent, { type: "audiobook.door" }> => e.type === "audiobook.door" && e.requestId === requestId).at(-1)?.door;
      assert.ok(door);
      assert.equal(door.voices[0]?.name, "Low tide");
      assert.equal(door.voices[0]?.book, true);
      assert.equal(door.voices[0]?.unavailable, undefined);
    }));
  it("prices the exact v4 voice and refuses an old confirmation if the voice disappears", async () => {
    const calen = { ...LOW_TIDE, model: "eleven_v4", voiceId: "S44KQ3oLFckbxgyKfold", label: "Calen Voss" };
    const cloud = [calen];
    await withHarness({ cloud, models: [KOKORO, { ...ELEVEN, id: "eleven_v4" }] }, async ({ send, events, spoken }) => {
      await send({ kind: "set-credential", provider: "elevenlabs", key: "k-test" });
      await send({ kind: "set-audiobook-narrator", worldId: WORLD_ID, productionId: LEDGER, voice: { provider: calen.provider, model: calen.model, voiceId: calen.voiceId, label: calen.label } });
      await read(send);
      const price = events.find((e): e is Priced => e.type === "audiobook.priced");
      assert.ok(price, JSON.stringify(events.filter(e => e.type.startsWith("audiobook."))));
      assert.deepEqual(price.voices.map(v => [v.provider, v.label]), [["elevenlabs", "Calen Voss"]]);
      cloud.length = 0;
      await send({ kind: "voice-catalogue", worldId: WORLD_ID, refresh: true });
      await read(send, { confirmationToken: price.confirmationToken });
      assert.match(events.findLast(e => e.type === "audiobook.finished")?.reason ?? "", /Calen Voss.*unavailable/);
      assert.equal(events.filter(e => e.type === "audiobook.priced").length, 1);
      assert.deepEqual(spoken, []);
    });
  });
});


describe("audiobook background API", () => {
  for (const scope of ["chapter", "book"] as const) it(`${scope} generation survives world switches and API reads never select their owner`, async () => {
    let release!: () => void, ready!: () => void, first = true;
    const started = new Promise<void>(resolve => { ready = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    await withHarness({ synthesize: async (_request, options) => {
      if (first) { first = false; ready(); await barrier; assert.equal(options?.signal?.aborted, false); }
      return wav();
    } }, async ({ provider, store, send, events, worldDir }) => {
      const other = await provider.createWorld({ name: "Other Selected World" });
      await provider.loadWorld(other.worldId);
      const running = scope === "chapter" ? read(send) : send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      try {
        await started;
        assert.equal(provider.openStore()?.worldId, other.worldId);
        await send({ kind: "open-world", worldId: WORLD_ID });
        const retained = provider.openStore()!;
        assert.notEqual(retained, store, "the old selected store was closed before background acquisition");
        await send({ kind: "open-world", worldId: other.worldId });
        assert.equal(retained.isClosed(), false);
        release(); await running;
        const finish = events.filter(e => e.type === (scope === "chapter" ? "audiobook.finished" : "audiobook.book-finished")).at(-1);
        assert.equal(finish && "outcome" in finish && finish.outcome, "read");
        assert.ok(Object.keys((await readRecord(worldDir)).takes).length > 0);
        assert.equal(provider.openStore()?.worldId, other.worldId);
        assert.equal(retained.isClosed(), true);
      } finally { release(); await running; }
    });
  });

  it("Stop resolves a background chapter by its ID without reading the selected world's chapter", async () => {
    let ready!: () => void;
    const started = new Promise<void>(resolve => { ready = resolve; });
    await withHarness({ synthesize: async (_request, options) => {
      ready(); await new Promise<void>(resolve => options?.signal?.addEventListener("abort", () => resolve(), { once: true }));
      throw new Error("stopped synthesis");
    } }, async ({ provider, send, events }) => {
      const other = await provider.createWorld({ name: "Other Selected World" });
      const running = read(send);
      await started;
      await provider.loadWorld(other.worldId);
      await send({ kind: "stop-audiobook", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "neap" });
      await running;
      assert.ok(events.some(e => e.type === "audiobook.finished" && e.outcome === "stopped"));
      assert.equal(provider.openStore()?.worldId, other.worldId);
    });
  });
});

describe("the credits through the coordinator (design turn 252, SPEC-047 R-210 – R-215)", () => {
  const credited = (events: readonly DomainEvent[]) => events.filter((event): event is Extract<DomainEvent, { type: "audiobook.credits" }> => event.type === "audiobook.credits");

  it("answers open with the drafted credits, and a detail set redrafts them without a word about how the voice was made", async () => {
    await withHarness({}, async ({ worldDir, send, events }) => {
      await send({ kind: "open-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER });
      const opened = credited(events).at(-1)!.credits!;
      assert.equal(opened.opening.state, "not made");
      assert.match(opened.opening.words, /^The Ledger of Nights\./);
      await send({ kind: "set-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER, details: { author: "Michael Josiah", narrator: "Ife Balogun" } });
      const set = credited(events).at(-1)!.credits!;
      assert.equal(set.opening.words, "The Ledger of Nights. Written by Michael Josiah. Narrated by Ife Balogun.");
      assert.doesNotMatch(`${set.opening.words} ${set.closing.words}`, /\bAI\b/);
      const saved = JSON.parse(await readFile(join(worldDir, "productions", LEDGER, ".audiobook", "credits.json"), "utf8")) as { details: Record<string, string> };
      assert.deepEqual(saved.details, { author: "Michael Josiah", narrator: "Ife Balogun" });
    });
  });

  it("keeps words written over a draft, and words set back to the draft go back to drafting", async () => {
    await withHarness({}, async ({ send, events }) => {
      await send({ kind: "set-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER, details: { narrator: "Ife Balogun" }, words: { closing: "That was The Ledger of Nights, read by Ife Balogun. The End." } });
      assert.equal(credited(events).at(-1)!.credits!.closing.edited, true);
      await send({ kind: "set-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER, words: { closing: null } });
      const back = credited(events).at(-1)!.credits!;
      assert.equal(back.closing.edited, false);
      assert.match(back.closing.words, /The End\.$/);
    });
  });

  it("takes the credits as a chapter to read, under their reserved id", async () => {
    await withHarness({}, async ({ send, events }) => {
      await send({ kind: "set-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER, details: { narrator: "Ife Balogun" } });
      await read(send, { chapterFile: "audiobook-credits" });
      const priced = events.find((event): event is Extract<DomainEvent, { type: "audiobook.priced" }> => event.type === "audiobook.priced" && event.chapterId === "audiobook-credits");
      const finished = events.find((event): event is Extract<DomainEvent, { type: "audiobook.finished" }> => event.type === "audiobook.finished" && event.chapterId === "audiobook-credits");
      assert.ok(priced !== undefined || finished !== undefined, "the read was taken, not dropped as an unknown chapter");
      assert.ok(credited(events).length >= 2, "the credits are answered again once the read ends");
    });
  });
});

describe("the credits read with the book (design turn 252, SPEC-047 R-214)", () => {
  const TWO = [
    { id: "bm_george", label: "George", attributes: [] },
    { id: "af_heart", label: "Heart", attributes: [] },
  ];
  it("reads them after the chapters once the book has credits, and refuses no chapter for them", () =>
    withHarness({ localVoices: TWO }, async ({ worldDir, events, send }) => {
      await send({ kind: "set-audiobook-credits", worldId: WORLD_ID, productionId: LEDGER, details: { narrator: "Ife Balogun" } });
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const finished = events.filter((event): event is Extract<DomainEvent, { type: "audiobook.book-finished" }> => event.type === "audiobook.book-finished").at(-1);
      assert.equal(finished?.chaptersRefused, 0, finished?.reason);
      const credits = await readRecord(worldDir, "audiobook-credits");
      assert.deepEqual(Object.keys(credits.takes).sort(), ["closing", "opening"]);
    }));

  it("reads the rest of credits begun from the sheet, which leave no credits file (codex on PR 2274)", () =>
    withHarness({ localVoices: TWO }, async ({ worldDir, events, send }) => {
      await send({ kind: "read-audiobook-chapter", worldId: WORLD_ID, productionId: LEDGER, chapterFile: "audiobook-credits", blocks: ["opening"] });
      assert.deepEqual(Object.keys((await readRecord(worldDir, "audiobook-credits")).takes), ["opening"]);
      await assert.rejects(readFile(join(worldDir, "productions", LEDGER, ".audiobook", "credits.json"), "utf8"), "drafted credits read as they are write no credits file");
      await send({ kind: "read-audiobook-book", worldId: WORLD_ID, productionId: LEDGER });
      const finished = events.filter((event): event is Extract<DomainEvent, { type: "audiobook.book-finished" }> => event.type === "audiobook.book-finished").at(-1);
      assert.equal(finished?.chaptersRefused, 0, finished?.reason);
      assert.deepEqual(Object.keys((await readRecord(worldDir, "audiobook-credits")).takes).sort(), ["closing", "opening"]);
    }));
});
