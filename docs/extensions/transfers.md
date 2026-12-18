# How file transfers work

A format pack selects a Studio adapter. Studio chooses the files, reads the
source and writes the result. The pack receives no path, open file or permission
to write in a world.

## Try all three formats

Use the [SDK setup](../../packages/extension-sdk/README.md) in an empty project.
Run these commands alongside your project's `package.json`.

```sh
npx arke-extension init writer.files --template formats
npx arke-extension validate writer.files
npx arke-extension pack writer.files --out files.arke-extension
npx arke-extension inspect files.arke-extension
```

Install the archive in [Settings → Extensions](settings.md). Open a story in
a writable test world and go to **Chapters → File formats**. Choose a format
by title and pack ID. Each preview lasts five minutes. Cancel to discard it.

| Target | Source | Result | Limit |
| --- | --- | --- | --- |
| `outline-json-v1` | UTF-8 `.json` · `application/json` | New draft chapters | 256 KiB, 32 drafts |
| `html-reading-v1` | 1–32 saved chapters | `.html` · `text/html` | 1 MiB per input, 32 MiB output |
| `pcm16-gain-v1` | `.wav` · `audio/wav` | New `.wav` · `audio/wav` | 512 MiB |

1. Save the [outline example](#outline-and-reading-copy) as `sample.json` outside
   the pack. Select **Import a JSON outline → Preview**, choose the file and
   expand the draft. Select **Add drafts** and confirm the production.
2. Select **Save an HTML reading copy**, tick the new chapter, preview the
   order and choose **Save copy**. Open the new file in the world's `exports`
   folder. Check that “café” survived the trip.
3. Select **Make a quieter WAV → Preview** and pick a [supported clip](#audio-input).
   Play the first two seconds. Confirm **Save copy** and compare the new clip
   with the original. The duration should match and the peaks should be half
   as high. The source stays where it was.

Edit the [sample manifest](formats/extension.json) to try a different gain or
remove a format. Keep only the targets you need. Each entry needs a unique
local ID and a title. The target fixes the file type and limits. You cannot
add a new codec by changing the extension. Increase the version before
installing an update.

## Saving a copy

1. Studio reserves space and creates a private temporary file under
   `.cache/exports/`. Each export gets its own name.
2. The writer asks for at most 64 KiB at a time. It waits for the write to
   finish before requesting another block. This bounds the audio data in
   flight even for a 512 MiB WAV. Progress counts bytes written.
3. Studio flushes the file, verifies the checksum, checks the source, staged file and world ownership,
   then renames it into `exports/`. The production ID, a random ID and the
   adapter's extension make up the filename. The result includes its size
   and SHA-256 checksum.
4. Cancellation, a full disk or a failed check discards the temporary file.
   If the app stops abruptly, reopening the world for writing clears interrupted
   transfers. Recovery only removes regular files with Studio's transfer names.

## Outline and reading copy

An outline is UTF-8 JSON up to 256 KiB. Include 1–32 chapters with a title
of up to 120 characters and a body of up to 16,000. Both fields are required.
Use `\n` for line breaks. Extra fields are rejected.

```json
{"chapters":[{"title":"At the café","body":"Mara finds the missing letter."}]}
```

The preview shows the new drafts. Studio appends them in one import and
records the filename, pack identity and input checksum as the draft source.
If the input or production changes, preview it again.

A reading copy uses saved chapters in book order. Each chapter file can be
up to 1 MiB. Open the HTML offline. Compare the headings and prose with
your selection. Markdown and HTML appear as literal text, including links
and image tags. No scripts, fonts or pictures need to load.

## Audio input

Use uncompressed little-endian PCM with a standard 44-byte RIFF/WAVE header,
one or two channels, 16-bit samples and a sample rate from 8 to 192 kHz.
The file must contain complete frames and fit in 512 MiB including the header.
Extra metadata chunks and compressed audio are unsupported.

The gain adapter multiplies each sample by a factor between 0 and 2, rounds
to an integer and clips it to the 16-bit range. A factor of 0.5 halves the
amplitude. A factor of 1 should give the same SHA-256 checksum as the input.
Studio opens the original for reading only.

## Test recovery

From `packages/coordinator` with dependencies installed, run

```sh
node --import tsx --test test/extensions/transfer.test.ts test/extensions/format-documents.test.ts test/world/ownership.test.ts
```

The tests create disposable worlds. They stream a 32 MiB fixture, compare
checksums, interrupt a separate writer and reopen its world. They also cover
cancellation, a simulated disk failure, invalid destinations and a changed
staged file. No personal audio or production world is needed.
