# Story releases

The full Undersong is a separate, explicitly requested download. The small world in
`fixtures/worlds/the-undersong` remains a test/dev fixture and is excluded from the installer.
Neither onboarding nor application startup downloads story media automatically.

## Standalone reading editions

The [reviewed illustrated EPUB](https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-10-19-r3/the-undersong-perrins-awakening-reviewed-reading-2026-10-22.epub)
contains all 23 revised chapters and 290 picture placements, including the 24 corrections
accepted after the complete illustration review. It uses reading-size images up to 2048 pixels
and is 88,354,113 bytes. SHA-256:
`919fed2be79e5615027d586eb6f2d2cf62bc3f90e661ec7043baa71181307036`.

The [single-narrator M4B](https://github.com/michaeljosiah/ArkeStudio/releases/download/undersong-2026-10-19-r3/the-undersong-perrins-awakening-23-chapters-2026-10-21.m4b)
contains the same 23 chapters, with 23 chapter markers and a duration of 5h 33m 30s. It is
262,400,863 bytes, SHA-256
`a6e5cdee76ce9d93b558390aedacc3c67885bf999fff69c3e10bfe556e917608`.
The illustration corrections do not change its narration.

These are immutable standalone files created through Arke Publish. They do not update an
installed world or the earlier editable-world archive. The older original-quality EPUB
predates the latest 24 illustration corrections. Full-book listening qualification and
physical-device import remain pending. Video work is paused unfinished at the owner's request.
The [standalone-edition release](https://github.com/michaeljosiah/ArkeStudio/releases/tag/undersong-2026-10-19-r3)
keeps their download links and the scope of each historical edition.

## Refreshed editable world

The [2026-10-22-r1 world release](https://github.com/michaeljosiah/ArkeStudio/releases/tag/undersong-2026-10-22-r1)
contains the revised 23-chapter novel, 290 selected illustrations and 290 single-narrator
Gemini performances, 21 location sheets with 26 accepted views, cast and prop references,
retained generated media and scoped authored history. It includes the reviewed reading EPUB,
23-marker M4B and a current portable player with 23 joined-AAC chapters and 290 picture placements.
Historical exports and unselected trials are retained without making them current selections.

The logical ZIP is 5,157,822,882 bytes, SHA-256
`4c7d77e402825dc4fda536379d455977b43d9113b3835021584767c7f09d1d3a`,
expanding to 5,483,399,755 bytes across 3,336 files. Five ordered transport parts carry it:
four 1 GiB parts and an 862,855,586-byte final part. The pinned descriptor is consumed
by Arke's on-demand installer; individual parts are not standalone ZIPs. Older application
builds keep their earlier release pin until updated, and an existing installed world is preserved.

Full listening qualification remains pending. The 117-second pilot is paused unfinished:
four of 15 picture shots are accepted, covering 27 seconds. It needs the remaining picture
coverage, dialogue/editorial qualification and reconciliation with revised chapter-one prose.
The frozen archive says unfinished; its release notes additionally record the owner's pause.

## Lean editable world (current source pin)

The [2026-12-25-lean-r2 world release](https://github.com/michaeljosiah/ArkeStudio/releases/tag/undersong-2026-12-25-lean-r2)
retains all 23 chapters, selected illustrations and narration, six bound prop references,
two productions and the current complete delivery exports of the October world. It excludes
24 superseded audiobook exports and 236 unused artifacts and unkept narration takes,
without lowering the quality of selected media. The original October release, its Player
packages and standalone reading editions remain unchanged.

The logical ZIP is 3,610,025,911 bytes (about 30% smaller), SHA-256
`b1d3bf0956f761e06f7cabca160d03b2422551878e531950fe5ee56b7c9e38f0`,
expanding to 3,908,844,560 bytes across 2,524 files. Four ordered transport parts carry it:
three 1 GiB parts and a 388,800,439-byte final part. The source descriptor pins these
assets; previously distributed application builds retain the earlier pin. Full audiobook
listening qualification remains pending and the film is paused unfinished.

## On-demand world installation

Desktop and development composition use `UNDERSONG_RELEASE` from coordinator
`src/world/undersong-release.ts`. Settings shows its version, download size and completion
status before installation. The coordinator fetches only the pinned HTTPS GitHub release,
checks exact compressed size and SHA-256, validates archive paths, types, expanded size and
entry CRCs, then uses the existing world installer to assign a fresh identity. Existing worlds
are not updated or overwritten. Settings shows required and available disk space before the
action, with a refresh control after space has been freed. Required space accounts for the
remaining archive, extraction, an independent installed copy and a 64 MiB margin.

Cancel download stops only this transfer or extraction. Cancellation, shutdown and network
interruption retain a nonempty archive prefix under its pinned SHA-256 in the app's downloads
folder; extraction scratch is removed. Resume survives restarting Arke and requests exactly
the remaining range. If the host ignores Range, the current transport file is replaced from
its beginning; already verified preceding parts remain intact.
Every attempt hashes the entire completed archive before extracting it; invalid ranges,
sizes, digests or archive contents discard the cache. A different release never uses its
predecessor's bytes. Remove downloaded data deletes only the selected release's cache, not
installed worlds or other files. Invalid or empty retained files can also be removed there.

A pinned descriptor may supply either the existing single `url` or ordered `parts`, each with
an HTTPS `url`, exact `bytes` and `sha256`. Parts are contiguous slices of one logical ZIP,
not separate ZIPs; each is at most 1 GiB, with at most 1,000 parts. Their sizes must sum to the
unchanged whole-archive `bytes`. The downloader appends them sequentially into the same cache,
verifies each complete part (including retained parts), then checks the whole ZIP's SHA-256
before extraction. Resumed ranges are relative to the interrupted part. Progress and required
disk space use total archive bytes; no second concatenation copy or per-part installation is
needed. Parts have the same release-host and redirect restrictions as a single download.

Install, cancel, resume, remove and refresh remain host-only commands. Once independent
installation starts, Cancel is withdrawn and the copy drains before shutdown. Successful
installation removes the archive and extraction scratch; cleanup failure is reported separately.
If the copy fails, extraction scratch is removed but the verified archive remains for another
attempt. Retry still rehashes it before extraction and installation, without another transfer.

## Prepare and publish

1. Finish native world edits, stop authoring work, and select the intended productions,
   artifacts and completed exports in a versioned JSON configuration. Exclude unrelated worlds,
   operational sessions and credentials. Set `completion` to an explicit, nonempty release
   status and describe missing deliverables in `status`. The packager requires the completion
   label before creating output and copies it into `story-package.json`; it does not infer
   editorial readiness from the presence of media files.
2. Run `node --import tsx scripts/package-story-world.mts SOURCE NEW_OUTPUT CONFIG`.
   The new output must be outside the source world. It preserves selected authored history,
   follows artifact references, binds configured prop artwork through native domain operations,
   scans the isolated copy, and emits a ZIP, file inventory and release digest. It never edits
   the live world. Use a volume with room for the source copy, archive and installation checks.
   For an archive exceeding the release host's per-asset limit, set `partBytes: 1073741824`.
   This additionally emits ordered `.part-001`, `.part-002`, … transport files and their sizes
   and hashes in `release.json`, leaving the ZIP unchanged. Allow space for both the ZIP and
   its transport parts during packaging. Existing part files are never overwritten; a failed
   packaging run is not a publishable release.
3. Inspect the inventory and text files for private paths, credentials or unrelated content.
   Verify all images, exported players and referenced media. Test the resulting archive through
   `downloadStory` and `installSampleWorld` in an isolated app root; reopen and scan the copy.
4. Publish the archive, or every ordered transport part, under a unique **non-`v*`** GitHub
   release tag, with `--latest=false`.
   This prevents triggering the application release workflow or replacing the app-update feed.
   Include completion status and SHA-256 in release notes; never replace a published archive.
5. Update the pinned descriptor with the exact URL (or ordered part URLs, sizes and hashes),
   whole-archive hash and compressed/expanded byte counts. Map the emitted part filenames to
   the immutable release URLs without changing their order. Verify unauthenticated download,
   interruption/resume and installation through the production downloader.
6. Run focused download/install tests, then the normal code gates and Windows/Linux CI.
   Merge the implementation and ship an application release before claiming installed clients
   have the new flow. The ZIP can also be extracted and opened as a normal world in Arke;
   transport parts must first be concatenated in descriptor order and checked against the
   whole-archive size and SHA-256.

The 2026-10-19 delivery contains a novel and its illustrations, six completed audiobook
chapter exports, and an unfinished pilot plan with stills. It does **not** contain a complete
audiobook or finished video episode. These labels belong in the app, archive and release notes.
