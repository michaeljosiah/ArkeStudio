import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ulid, type CharacterVoiceSample } from "@arke-studio/contracts";
import { acceptCharacterSample, prepareCharacterSample } from "../../src/audio/character-sample.js";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { audioHash } from "../../src/audio/qc.js";
import type { WorldStore } from "../../src/world/store.js";
import { wav } from "./helpers.js";

/**
 * A character's designated sample as the Voice page leaves one: a filed second of tone, prepared,
 * reviewed and accepted through the real path, with the cloud-upload right or kept for local use.
 * The media tools are faked to report the recording as it is, so the QC and hashes are real.
 */
export async function acceptVoiceSample(store: WorldStore, sheetId: string, cloud: boolean): Promise<{ sample: CharacterVoiceSample; artifactId: string }> {
  const artifactId = newId("ar");
  const bytes = wav(Array.from({ length: 48_000 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
  const file = `${sheetId}-voice.wav`;
  await store.ownedWrite(async () => {
    await mkdir(join(store.dir, "artifacts"), { recursive: true });
    await writeFile(join(store.dir, "artifacts", file), bytes);
    await writeFile(join(store.dir, "artifacts", `${file}.json`), JSON.stringify({ id: artifactId, kind: "audio", file, hash: audioHash(bytes),
      origin: { by: "user" }, links: [], created: "2026-11-29T12:00:00.000Z", mediaInfo: { durationSec: 1, hasAudio: true } }));
  });
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{
      codec_type: "audio", codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  const review = await prepareCharacterSample(store, tools, { kind: "prepare-character-voice-sample", worldId: store.worldId,
    sheetId, requestId: ulid(), source: { kind: "artifact", artifactId } });
  await acceptCharacterSample(store, { kind: "accept-character-voice-sample", worldId: store.worldId, sheetId, requestId: ulid(),
    operationId: review.operationId, warningCodes: Object.values(review.provenance.qualityReport.checks).filter((c) => c.outcome === "warning").map((c) => c.code),
    singleSpeaker: true, noMusic: true, rightsBasis: cloud ? "self" : null });
  const sample = store.getBundle().referenceKits.find((kit) => kit.sheetId === sheetId)?.designatedVoiceSample;
  assert.ok(sample !== undefined && "schemaVersion" in sample && (sample.acknowledgementId !== undefined) === cloud);
  return { sample, artifactId };
}
