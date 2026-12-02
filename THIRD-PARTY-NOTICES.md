# Third-party notices

Arke Studio is licensed AGPL-3.0-only. The packaged application bundles the following third-party
components. Each entry records the licence verification SPEC-016 R-9 requires **before**
bundling; `scripts/verify-licenses.mjs` gates packaging on this file staying complete.

| Component | Licence | Obligations, as shipped |
|---|---|---|
| OpenCode (harness binary) | MIT | Attribution: licence text shipped here. Redistribution in a signed installer permitted. Invoked as a separate supervised process. |
| OpenCode 2 (harness binary) | MIT | Attribution: licence text ships beside the binary as `resources/opencode2/LICENSE.opencode2.txt`, pinned to the upstream commit it was fetched from. Redistribution in a signed installer permitted (anomalyco/opencode). Invoked as a separate supervised process, never linked; exact build pinned in `apps/desktop/runtime-sources.json`. |
| Voxa (voice sidecar) | MIT | First-party sibling project; self-contained separate process. Voxa, .NET, ONNX Runtime, Whisper.net, NAudio, and all managed dependency licence/notice material ship inside `resources/voxa/THIRD-PARTY-NOTICES`. |
| Pipecat managed speech runtime | BSD-2-Clause; dependency licences recorded per package | Separate private CPython process in `resources/speech`. Pinned Pipecat 1.15.0 and every Python dependency retain full original licence texts, with an indexed inventory in `THIRD-PARTY-NOTICES/PYTHON-PACKAGES.json`. CPython's own licences remain in its distribution. Kokoro vocabulary attribution travels beside the service. Silero VAD (MIT) and Smart Turn (BSD-2-Clause) are the small bundled turn detectors; their notices are retained separately. User speech/recognition models download separately. |
| Faster Whisper / CTranslate2 CPU recognizer | MIT | Faster Whisper 1.2.1+arke.1 changes only file decoding to accept NumPy audio without PyAV; adaptation source and notice retained. CTranslate2 4.8.5 uses a source-built CPU-only Ruy library, without Intel MKL/OpenMP or NVIDIA DLLs. Exact native sources, build arguments and transitive notices accompany the runtime. |
| libsndfile / libsoxr | LGPL-2.1-or-later | Replaceable native files used only in the private Python speech process. libsndfile 1.2.2 is rebuilt without external compressed codecs. Complete pinned source archives, licence texts, build instructions and replacement/debugging rights accompany the runtime. No Arke restriction prevents modification or the reverse engineering needed to debug these components. Browser recordings use the separate FFmpeg executable; PyAV and FFmpeg libraries are absent from Python. |
| Local acoustic alignment helper | MIT; dependency notices retained | Adapted Voxa DTW source, Whisper.net 1.9.1, .NET and verified Microsoft VC runtime are retained with full source/notices under `resources/speech/alignment`. No Voxa assembly is loaded. |
| Microsoft Visual C++ runtime | Microsoft redistributable licence | Matching-architecture runtime DLLs bundled with Voxa so native ONNX/Whisper libraries do not depend on machine-global installation. |
| espeak-ng (phonemizer) | GPL-3.0 | **Never linked** — invoked strictly as a separate executable (R-10), the same arrangement Voxa makes. Exact GPL text and the complete pinned 1.52.0 source archive ship beside the executable. |
| pcaudiolib (ARM64 espeak dependency) | GPL-3.0 | **Never linked to Arke** — loaded only by the separate ARM64 espeak-ng process. Exact GPL text and source package ship beside it. |
| LLVM libc++ (ARM64 espeak dependency) | Apache-2.0 WITH LLVM-exception | Loaded only by the separate ARM64 espeak-ng process. Licence text retained beside the runtime. |
| ffmpeg | GPL-3.0-or-later (GPL build, includes libx264) | **Never linked to Arke** — invoked as a separate subprocess, the same arrangement espeak-ng makes. The GPL build is chosen deliberately: libx264 is GPL-only, and the export presets are expressed as x264 `-crf` values that an LGPL build accepts and silently ignores, encoding every preset identically. Version **3**, not 2: the build carries `--enable-version3` alongside `--enable-gpl`, which FFmpeg's own `LICENSE.md` requires for the LGPLv3 (`gmp`, `libaribb24`) and Apache-2.0 (`libvmaf`) libraries it links, and the archive ships `COPYING.GPLv3` to match. Exact GPL text and FFmpeg's own source archive (commit `9b6c8969e0`) ship beside the binaries. The build also compiles **libx264** into avcodec, whose corresponding source the FFmpeg archive does not contain; Arke conveys the installer from a network server, so that source is covered by **GPLv3 §6(d) directions** rather than a §6(b) offer (6(a) and 6(b) are for object code in a physical product). `WRITTEN-OFFER.ffmpeg.txt` ships alongside and points at the tagged BtbN build tree, where every component's upstream repository and exact revision is pinned, and adds a standing three-year offer against that tree going away. Requests: https://github.com/michaeljosiah/ArkeStudio/issues |
| better-sqlite3 (native index binding) | MIT | Attribution here. Compiled per target architecture. |
| SQLite | Public domain | None. |
| qrcode.react / QR Code Generator | ISC / MIT | Renderer QR generation; both licence texts retained below. |
| Electron | MIT | Attribution here; Chromium/Node notices ship inside Electron's own LICENSES file, included in the installer. |
| Geist / Geist Mono fonts | OFL-1.1 | Font files unmodified; OFL text retained at `licenses/LICENSE.Geist.txt`. The desktop redistributes Geist Regular v1.7.2 as `resources/fonts/Geist-Regular.ttf` so ffmpeg slates never depend on host font discovery. The same binary ships a second time as `dist/fonts/Geist-Regular.ttf`, with Geist Bold from the same release (`vercel/geist-font` commit `ef2597cfc42f4797676df105517ccc0a1cfa6569`) and the OFL text beside them in `dist/fonts/Geist-OFL.txt`, for the text painter. Not sold separately. |
| PDFKit 0.20.2 / fontkit 2.0.4 | MIT | Unmodified JavaScript book typesetting and embedded font subsets. Their attribution, MIT text and transitive dependency notices are retained in `licenses/story-pdf/`, copied beside the installed worker in `dist/story-pdf-licenses/`. |
| PDF.js 5.4.624 | Apache-2.0 | Unmodified parser and controlled preview renderer. Full Apache licence retained in `licenses/story-pdf/pdfjs-dist-LICENSE.txt` and shipped with the PDF worker; no upstream NOTICE is present in this npm distribution. |
| DejaVu Serif / Sans 2.37 | Bitstream Vera licence; DejaVu changes public domain | Eight unmodified TTF faces are bundled for offline books and embedded as subsets. Exact upstream licence and copyright notices ship beside the font files in `dist/fonts/LICENSE`. Fonts are not sold separately. |
| Jost 3.7 | OFL-1.1 | Four unmodified TTF faces (Book, Book Italic, Bold, Bold Italic) for the text painter, pinned to `indestructible-type/Jost` commit `35f141c970538f1ed0f235789c19156b3ce2a762`. Drawn into exported pictures, never embedded as a font; the OFL text ships in `dist/fonts/Jost-OFL.txt`. Not sold separately. |
| Comic Neue 2.003 | OFL-1.1 | Four unmodified TTF faces for the text painter, pinned to `google/fonts` commit `c30b221beb0c1da59d563feb91ec8656a1fa972a`. The OFL text ships in `dist/fonts/ComicNeue-OFL.txt`. Not sold separately. |
| Bangers 2.100 | OFL-1.1 | One unmodified TTF face for the text painter, pinned to `google/fonts` commit `c30b221beb0c1da59d563feb91ec8656a1fa972a`. The OFL text ships in `dist/fonts/Bangers-OFL.txt`. Not sold separately. |
| EB Garamond 1.002 (upright), 1.001 (italic) | OFL-1.1 | Four unmodified TTF faces for the text painter, pinned to `octaviopardo/EBGaramond12` commit `106a4a6d377987459ae5e68673a4570f13b957fb`. The OFL text ships in `dist/fonts/EBGaramond-OFL.txt`. Not sold separately. |
| Cinzel 2.000 | OFL-1.1 | Two unmodified TTF faces (Regular, Bold) for the text painter, pinned to `NDISCOVER/Cinzel` commit `dd598495b0fb2ad84270d5cc75d642d2f1e8eabf`. The OFL text, which reserves the name "Cinzel Decorative" (not shipped), is in `dist/fonts/Cinzel-OFL.txt`. Not sold separately. |
| Noto Emoji Regular 3.002 | OFL-1.1 | Unmodified monochrome fallback font, pinned to Google Fonts commit `47d54ca1ebb14fd864695f1d39dc734f39017c33`. The font is embedded as a subset; the original licence and attribution ship in `dist/fonts/NotoEmoji-OFL.txt`. Not sold separately. |
| brotli.js decoder | MIT / Apache-2.0 | Devon Govett's JavaScript port and Google's decoder code, used by fontkit. Upstream declarations, Google copyright notice and Apache text are retained in `licenses/story-pdf/`. No encoder or remote font service is used. |
| Kokoro TTS models | Apache-2.0 | **Not installer contents** (R-8) — downloaded on first use; notice recorded here for the downloaded artefact. |
| whisper.cpp models | MIT | **Not installer contents** — downloaded on first use. |
| Ming 3 vocoder adapter | MIT | Adapted from inclusionAI/Ming-3.0-tts revision `028c1eace193e7acdb256453da89b6e9207e052b`. Full copyright and licence text retained in `licenses/ming-audition-MIT.txt`, shipped beside the Python worker as `resources/ming/ming-MIT.txt` and in the Node engine package. Ming source, model weights and dependency wheels download separately on explicit installation; wheel licence notices remain in their original archives and private extracted overlays. |

LongCat Avatar uses the Python runtime from ComfyUI-LongCat-Avatar commit
`31fbd2209aeaa4c81534a23266f635832336d211`. The node runs in the separate ComfyUI process.
Its GPL-3.0 and Meituan MIT licences, upstream NOTICE and Arke's audio timestamp change
ship beside the source in `resources/longcat-nodes/ArkeLongCatAvatar/`. The separately
downloaded model uses LongCat and Whisper weights (MIT), a UMT5 encoder and Wan VAE
(Apache-2.0). [Node source](https://github.com/PedroMarinhoDev/ComfyUI-LongCat-Avatar/tree/31fbd2209aeaa4c81534a23266f635832336d211)

The offline Krea 2 node installer carries unmodified source from
[ComfyUI-ConditioningKrea2Rebalance](https://github.com/nova452/ComfyUI-ConditioningKrea2Rebalance)
by nova452, commit `a0cd00681448ab63232463c83f12e0364456da59`, under Apache-2.0.
The three Python modules, full licence and file hashes are retained in
`vendor/comfyui/ComfyUI-ConditioningKrea2Rebalance/`. No upstream NOTICE file is present at
that revision. These files are installed explicitly into the user's ComfyUI; model weights
are downloaded separately from Comfy-Org under the Krea 2 Community License.

Another component is **source we carry rather than a package we depend on**. Two renderer files are
derived from **LTX-Desktop** (https://github.com/Lightricks/LTX-Desktop, commit `7ec86f3`),
Copyright (c) Lightricks Ltd., **Apache-2.0**:

| Our file | Derived from | What was taken |
|---|---|---|
| `packages/client/src/lib/timeline-drag.ts` | `frontend/views/editor/video-editor-utils.ts`, `frontend/views/editor/useTimelineDrag.ts` | Timecode format/parse and the cut-point tolerance; the trim gesture — pointer capture, pixels-to-seconds, the snap threshold, and commit-once-on-release. |
| `packages/client/src/lib/playback-engine.ts` | `frontend/views/editor/usePlaybackEngine.ts`, `frontend/views/editor/usePlaybackAudioSync.ts` | The rAF transport, its 250ms state throttle and the layout-effect flush on stop; the media-element rules — activation seek tolerance, drift correction, throttled `play()` retry, the `readyState` gate and the intended-source guard. |

Apache-2.0 §4(a) is satisfied by `licenses/LICENSE.LTX-Desktop.txt`; §4(b) by the change list each
file carries in its own header, which records every departure from upstream. Upstream ships no
`NOTICE` file, so §4(d) does not arise. No LTX model weights, no LTX inference code and no part of
the LTX Desktop application are bundled; this is a source-level port of editor mechanics only.

Renderer/runtime npm dependencies (React, zod, ws, yaml, Tiptap/ProseMirror, and transitive) are
MIT/ISC/BSD; their licence texts are included in the application bundle by the build.

One renderer dependency is **Apache-2.0** rather than MIT and so carries its own obligations:
`@sanity/diff-match-patch`, the fuzzy patcher behind the bible editor's source-preserving save. It
is a pure-JavaScript library bundled into the renderer, not a separate process. Apache-2.0 §4
requires the licence text and any NOTICE to travel with it, both of which the build includes from
the package; the code is unmodified, so §4(b)'s change notices do not arise.

A component appearing in the installer without a row in this table fails
`npm run verify:licenses`, which runs before every `package` (D5: a licence question found here
is a task; found at packaging it is a shipping delay).

## Publication ZIP dependencies

The publication services bundle yazl 3.3.1 and yauzl 3.4.0 (Josh Wolfe), with buffer-crc32 1.0.0 (Brian J. Brennan) and pend 1.2.0 (Andrew Kelley). All are MIT licensed. Their unmodified licence texts are retained below and travel in this notices file with the packaged application.

### yazl and yauzl

The MIT License (MIT)

Copyright (c) 2014 Josh Wolfe

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### buffer-crc32

The MIT License

Copyright (c) 2013-2024 Brian J. Brennan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### pend

The MIT License (Expat)

Copyright (c) 2014 Andrew Kelley

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation files
(the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software,
and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## qrcode.react 4.2.0 (ISC)

ISC License

Copyright (c) 2015, Paul O’Shannessy

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.

This product bundles QR Code Generator, which is available under a
"MIT" license. For details, see src/third-party/qrcodegen.

### Bundled QR Code Generator (MIT)

QR Code generator library (TypeScript)

Copyright (c) Project Nayuki.
https://www.nayuki.io/page/qr-code-generator-library

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
