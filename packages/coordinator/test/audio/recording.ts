import { writeFile } from "node:fs/promises";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { wav } from "./helpers.js";

/** Two seconds of local test signal through the usual capture spool and media tools. */
export async function testRecording(absolutePath: string, sample: (n: number) => number) {
  const bytes = wav(Array.from({ length: 96000 }, (_, n) => sample(n)));
  await writeFile(absolutePath, bytes);
  const spool = { async claim() { return { absolutePath, contentType: "audio/webm", sizeBytes: bytes.length }; }, async discard() {} };
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "2", format_name: "wav" }, streams: [{
      codec_type: "audio", codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  return { bytes, spool, tools };
}
