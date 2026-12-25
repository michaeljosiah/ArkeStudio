import type { StoryDownload } from "./story-download.js";

/** Release assets are immutable; updating the sample means reviewing a new digest. */
export const UNDERSONG_RELEASE: StoryDownload = {
  parts: [
    { url: "https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-12-25-lean-r2/undersong-2026-12-25-lean-r2.zip.part-001", bytes: 1073741824, sha256: "c81267d4a25204e871a75100149fcac8a2279182f64b5f87561ec6c164a5e5f7" },
    { url: "https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-12-25-lean-r2/undersong-2026-12-25-lean-r2.zip.part-002", bytes: 1073741824, sha256: "540138c1bef922df14151d86cb5e2f44dad9f8d23ea746c7c5346d8c6742360c" },
    { url: "https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-12-25-lean-r2/undersong-2026-12-25-lean-r2.zip.part-003", bytes: 1073741824, sha256: "e69e15bda2ae789cc2457d45811dab4fb4f83fe9463e45613b8a0d26f2412b34" },
    { url: "https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-12-25-lean-r2/undersong-2026-12-25-lean-r2.zip.part-004", bytes: 388800439, sha256: "070cd7319b857db8db0111bd94cda933a04a1def299eaa5fca045ddfa2bae1f7" },
  ],
  sha256: "b1d3bf0956f761e06f7cabca160d03b2422551878e531950fe5ee56b7c9e38f0",
  bytes: 3610025911,
  unpackedBytes: 3908844560,
  version: "2026-12-25-lean-r2",
  // Read by the person installing it, so it says what they get and what is unfinished, in plain words.
  summary: "23 chapters · 290 pictures · a narrated audiobook. Comes with its player, EPUB and M4B, and the whole world to edit. The audiobook's listening check and its film are unfinished.",
};
