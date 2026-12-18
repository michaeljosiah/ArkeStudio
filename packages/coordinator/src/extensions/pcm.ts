import { lstat, open } from "node:fs/promises";
import { CHUNK_BYTES, MAX_TRANSFER } from "./transfer.js";

// One deliberately small codec profile. A canonical 44-byte header excludes
// extra metadata, embedded images, compressed audio and arbitrary tail bytes.
export function checkPcm(header: Buffer, size: number) {
  if (header.length !== 44 || size <= 44 || size > MAX_TRANSFER ||
      header.toString("latin1", 0, 4) !== "RIFF" || header.readUInt32LE(4) !== size - 8 ||
      header.toString("latin1", 8, 16) !== "WAVEfmt " || header.readUInt32LE(16) !== 16 ||
      header.readUInt16LE(20) !== 1 || header.readUInt16LE(34) !== 16 ||
      header.toString("latin1", 36, 40) !== "data" || header.readUInt32LE(40) !== size - 44)
    throw new Error("Choose a standard 16-bit PCM WAV with a 44-byte header.");
  const channels = header.readUInt16LE(22);
  const rate = header.readUInt32LE(24);
  const frame = channels * 2;
  if (![1, 2].includes(channels) || rate < 8000 || rate > 192000 ||
      header.readUInt32LE(28) !== rate * frame || header.readUInt16LE(32) !== frame || (size - 44) % frame)
    throw new Error("Invalid WAV rate or frame alignment.");
  return { channels, rate, frames: (size - 44) / frame };
}

/** The desktop chooses the source. The processor gets only bounded PCM blocks. */
export async function inspectPcm(path: string) {
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.size > BigInt(MAX_TRANSFER)) throw new Error("Choose a regular WAV up to 512 MiB.");
  const size = Number(info.size);
  const current = async () => {
    const next = await lstat(path, { bigint: true });
    return next.dev === info.dev && next.ino === info.ino && next.size === info.size &&
      next.ctimeNs === info.ctimeNs && next.mtimeNs === info.mtimeNs;
  };
  const file = await open(path, "r");
  const header = Buffer.alloc(44);
  try {
    const { bytesRead } = await file.read(header);
    if (bytesRead !== header.length || !await current()) throw new Error("The WAV changed or is incomplete.");
  } finally { await file.close(); }
  const facts = checkPcm(header, size);

  async function* transform(gain: number, signal: AbortSignal) {
    if (!Number.isFinite(gain) || gain < 0 || gain > 2) throw new Error("Choose a gain between 0 and 2.");
    signal.throwIfAborted();
    if (!await current()) throw new Error("The selected WAV changed.");
    const input = await open(path, "r");
    try {
      yield header;
      for (let pos = 44; pos < size; pos += CHUNK_BYTES) {
        signal.throwIfAborted();
        const block = Buffer.alloc(Math.min(CHUNK_BYTES, size - pos));
        let filled = 0;
        while (filled < block.length) {
          const { bytesRead } = await input.read(block, filled, block.length - filled, pos + filled);
          if (!bytesRead) throw new Error("The selected WAV was truncated.");
          filled += bytesRead;
        }
        for (let i = 0; i < block.length; i += 2) {
          const sample = Math.round(block.readInt16LE(i) * gain);
          block.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), i);
        }
        yield block;
      }
      if (!await current()) throw new Error("The selected WAV changed.");
    } finally { await input.close(); }
  }

  return { facts, size, current, transform };
}
