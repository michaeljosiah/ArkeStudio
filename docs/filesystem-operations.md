# Filesystem operations

This is the implementation-backed reference for what Arke Studio creates, replaces, appends,
moves, and removes. The capability specifications describe intended behavior; this document
describes the current code.

Path shorthand:

- `R` is `%USERPROFILE%\ArkeStudio`, unless `ARKE_STUDIO_ROOT` overrides it.
- `W` is a world folder, normally `R\worlds\<world-slug>`.
- Paths stored inside JSON use `/`; Windows paths below use `\` for readability.
- Unless stated otherwise, a directory is created lazily by the first operation that needs it.

## Write behavior

| Kind | Current behavior |
|---|---|
| Atomic file write | Creates the parent directory, writes a sibling `.tmp-<id>`, flushes it, then renames it over the target. A failed rename removes the temporary file. |
| Journalled world commit | Uses `W\.commit\<commit-id>.json` and `W\.commit\staging\...`; writes history, lands live files, appends `changes.jsonl`, then removes that commit's journal and staging. Opening a world recovers interrupted commits. |
| Append-only record | `W\changes.jsonl`, `R\queue\jobs.jsonl`, `R\ledger.jsonl`, and `R\provider-calls\calls.jsonl` gain lines. A torn final line is tolerated and repaired on the next append. |
| Media plus metadata | Some media is copied or moved before its JSON record is written. These pairs are not one filesystem transaction, so interruption can leave an orphan media file. |

A new world does **not** start with empty `canon`, `characters`, `productions`, `artifacts`,
`references`, `.history`, or `exports` directories.

## Application operations

| Operation | Creates, changes, or removes |
|---|---|
| First launch | Creates `R\worlds\`, `R\queue\`, `R\logs\`, and `R\config.json` if absent. Opening the app index creates `R\.index\app.db`; SQLite may add `-wal` and `-shm` files. |
| Save settings | Creates or replaces `R\settings.json` by temporary-file rename. |
| Manage skill packs | The extension store atomically replaces `R\extensions\pack-<publisher.package>.json`. It keeps the active and previous ZIP, revision, enable switch and version digests together. Removal deletes the one profile file. ZIP members are read in memory. |
| Check world dependencies | Reads optional `W\extension-data.json` on demand. A feature needing live data includes this file and the schema 197 boundary in a journalled world commit. Copying native content or reading a skill creates no dependency. See [portable worlds](extensions/portable-worlds.md). |
| Private Studio conversation | On an authenticated owner request, creates/replaces `R\studio-assistant\conversations.json` with flushed atomic writes. History is bounded to 2 MiB, independent of worlds and operational support exports. Corrupt/full/unavailable history is retained and blocks further assistant work. A same-path in-process barrier makes replacement reads wait for an admitted old write after bounded shutdown; it is not a multi-host lock. Settled model sessions remove only their known config and empty `R\studio-assistant\turns\turn-*` directory; unknown contents remain. Native model-route/spend integration and the dialog are unfinished. |
| Save provider key | Creates or replaces encrypted `R\credentials.dat`, then restricts its ACL to the current user. Keys are never stored in a world. |
| Remember or revoke permission | Creates or replaces `R\grants.json`. Revocation marks a grant revoked rather than deleting its history. |
| Queue or update a job | Appends the complete job state to `R\queue\jobs.jsonl`. |
| Read a chapter | Appends flushed operation progress to `R\queue\audiobook-reads.jsonl` after read authorization, through provider work, local alignment and saved blocks. Jobs and the ledger remain the source of charge evidence. Startup repairs a torn tail and records unfinished reads as interrupted; it does not resume or send paid requests. The snapshot shows the newest 200 reads. |
| Finish a metered job | Appends one terminal charge record to `R\ledger.jsonl`, including applicable failures and cancellations. |
| Record a provider call | Appends one redacted request and response record to `R\provider-calls\calls.jsonl`, then restricts it to the current user — `icacls` on Windows, mode `600` elsewhere. Past 2,500 records or 50 MiB the file is compacted by temporary-file rename back to the newest 2,000, and restricted again. A filesystem without ACL support is tolerated. |
| Run the application | Appends logs under `R\logs\` and replaces `R\run\children.json` as supervised children start and stop. |
| Verify a ComfyUI checkpoint | Creates or replaces a digest receipt under `R\.index\comfyui-digests\`. An unchanged file is identified by its exact size, timestamps, device and inode, so later launches do not read the checkpoint again. These receipts are derived caches and may be deleted. |
| Stage an application update | Creates or replaces the update receipt `R\update\pending.json` by temporary-file rename, recording the target version and whether it lands on restart or on close. The next start reads the receipt and removes it before reporting the outcome; the paths that abandon an install remove it too. |
| Download local runtime | Streams to `R\models\<component>\<file>.partial`, validates it, then renames it to the real filename. Ollama's installer is staged at `R\models\.staging\OllamaSetup.exe` and removed after successful installation. |
| Paste a file | Writes `R\.spool\<id>\<name>`. Filing copies it into a world; the next application start removes the spool. |
| Import selected files | Qualified host paths reserve each new decoded payload on the actual `W\artifacts\` volume before copying. A browser upload separately reserves its whole bounded temporary spool, then plans all remaining unique world copies before the first copy. Children spend one batch budget and recheck fresh capacity; duplicate/retired media is reused. Audio Studio/Music reject unsupported files before world-copy planning. Shared planning includes competing setup/result owners. Original file handles and normal sidecar/journal work settle before reservation release; a failed accounting/metadata write keeps valid source/copied bytes. Changed mutation preconditions/destinations refuse delayed copies. This does not yet plan every other batch/metadata/export/scratch peak. |

## World lifecycle

### Create a world

The creation primitive creates only:

```text
R\worlds\<world-slug>\
|-- world.json                          id, slug, metadata, canonRevision 0, nextCanonId 1
|-- art-direction\art-direction.json    only when a look is chosen at creation
|-- bible.md                            only when a founding conversation supplies Bible prose
`-- changes.jsonl                       one world-created line, plus a Bible v1 line when supplied
```

The slug is filesystem-safe and collision-suffixed. Creation is not one transaction: the
directory and `world.json` can exist before the initial change line is appended.

A look chosen at creation is written directly as an accepted v1 record. It does not go through
a proposal or a world commit, so it has no `W\.history\art-direction\v1.json` behind it.

Bible prose supplied by a founding conversation creates `bible.md` at v1 and logs a second creation
line with source `genesis`. Opening the new world seeds `.history\bible\v1.md`. A world with no
supplied prose has no Bible file or Bible history snapshot.

The UI opens the world immediately after creating it, so a normal **Begin in this world** flow
also creates the lock and derived index files described below.

| Operation | Creates, changes, or removes |
|---|---|
| Open read-write | Checks world metadata, acquires `W\world.lock`, rechecks the schema and then recovers `W\.commit\`. Creates or replaces `W\.index\scan-state.json` and opens `W\.index\world.db`. Newer worlds are refused before recovery. The lock timestamp is refreshed while open. |
| Backfill artifact posters | Draws video posters under `W\.index\posters\` and atomically replaces `W\.index\poster-backfill.cursor` after each attempt, including failures. The deletable cursor lets later videos have the next open's full extraction budget. |
| Close | Stops accepting exports and waits for active export staging and cleanup. Saves scan state in `W\.index\scan-state.json`, closes SQLite and releases `W\world.lock`. |
| Delete index manually | Deleting `W\.index\` or anything under `R\.index\` removes caches only. The next open or checkpoint verification rebuilds them from durable files. |
| Reconcile external edit | Recommits, versions, snapshots, and logs changed versioned files. Logs unversioned changes. A file deleted outside the app remains deleted and gains a `deleted: true` change line. |
| Archive world | Closes the world and moves the whole directory from `R\worlds\<slug>` to `R\archive\<slug>`. A collision adds a timestamp. |

There is no implemented permanent world deletion or restore-from-archive operation.

### Begin from a new-world conversation

Chat first creates `R\.genesis\<genesis-id>\`. It may contain `opencode.json`, `draft.json`,
and copied attachments under `attachments\`.

Pressing **Begin in this world** has these effects:

| Step | Creates, changes, or removes |
|---|---|
| Create and open | Creates `world.json` and `changes.jsonl`, then adds `world.lock` and `.index\...` while open. A look chosen in the conversation also creates `art-direction\art-direction.json`; Bible prose creates `bible.md` at v1, appends its own change line, and open seeds `.history\bible\v1.md`. |
| Carry attachments | Copies each attachment to `W\artifacts\<safe-name>` and creates `W\artifacts\<safe-name>.json`. |
| Clean up | Removes `R\.genesis\<genesis-id>\` after carried attachments finish. |

The characters, locations and threads the conversation gathered are held in `draft.json` and
carried no further. Beginning a world does not stage them as proposals, write sheets under
`W\characters\` or `W\locations\`, or open canon threads. The draft schema admits up to eight
of each; they are read only to decide whether the draft has settled anything yet, and go with
the sandbox when it is removed.

## Proposals, canon, sheets, and art direction

| Operation | Creates, changes, or removes |
|---|---|
| Stage proposal | Creates `W\.proposals\<proposal-id>\proposal.json`, `ripple.json`, complete proposed target files, and `_base\...` copies for existing targets. An agent session also adds `opencode.json`. |
| Update, rebase, or resolve proposal | Atomically replaces proposed targets, proposal metadata, and the ripple preview. Live authored files do not change. |
| Accept proposal | Runs one journalled world commit, writes live targets and history, changes `world.json` where required, appends `changes.jsonl`, then removes that proposal directory. |
| Discard proposal | Recursively removes that proposal directory and appends a discard line. Reserved canon numbers remain consumed. |
| Reserve canon ID | Replaces `W\world.json` with a higher `nextCanonId` and appends an allocation line. It does not create `canon\` or an entry. |
| Create canon entry | Stages `canon\CANON-nnn.md`; acceptance creates the live file and `.history\canon\CANON-nnn\v<revision>.md`, replaces `world.json`, and appends the audit log. |
| Amend or settle canon | Replaces the same canon file, writes history snapshots, increments the world canon revision, and appends the log. |
| Create or duplicate sheet | Stages then creates one Markdown file under `characters\`, `locations\`, or `factions\`, plus its v1 history snapshot. |
| Edit, lock, rename, or assign voice | Replaces the same sheet file and writes its next history snapshot. Rename changes frontmatter only; the id and filename do not move. |
| Retire sheet or canon | Replaces the existing file with `retired: true`. It is not moved or deleted. |
| Save or adopt Bible | An editor save or World Chat edit creates or replaces `W\bible.md` without a proposal. A detected hand edit to an existing Bible while the world is open commits the text as the next version. These writes add `W\.history\bible\v<n>.md` and append `changes.jsonl`; a save against a moved base is refused. A Bible first created externally has no prior version to adopt: the next open loads it and seeds its current snapshot rather than inventing a change. |
| Restore version | Reads a file under `W\.history\` — including a Bible or scene version — and commits that content as a new live version. Later history remains. |
| Change art direction | Replaces `W\art-direction\art-direction.json`, or creates it when the world was not born with a look. Each accept writes `W\.history\art-direction\v<n>.json`. |

## Productions, chapters, scenes, and boards

| Operation | Creates, changes, or removes |
|---|---|
| Create production | Plain Story or Video creation creates `W\productions\<production>\production.json`. Microdrama creation also creates `season.json` and creates or updates its world-level Series record in the same commit. It does not copy sheets or pre-create scene, chapter, take, audio, or export directories. |
| Create chapter | Creates `...\chapters\<chapter>.md` and `W\.history\productions\...\chapters\<chapter>\v1.md`. |
| Save chapter | The first changed save of a non-empty v1 retains the original `v1.md` and writes v2 in the same commit. Blank or serialization-equivalent saves keep v1; later autosaves refresh the current-version snapshot. |
| Reorder chapter | Changes frontmatter in the same chapter file and refreshes its current-version history snapshot; no file moves. |
| Draft and accept scene | Stages then creates `...\scenes\<nn>-<slug>.json` and its history snapshot. Shots are objects inside this JSON, not separate files. |
| Edit prompt override | Replaces the scene JSON without advancing the scene version. |
| Compile board | Creates or replaces `...\boards\scene-<number>.png`, then replaces the scene JSON with its board record while preserving scene version. It does not create an artifact. |
| Export board as artifact | Creates a timestamped PNG under `W\artifacts\` and a matching `.png.json` sidecar. Each invocation keeps one new immutable artifact. |

## Jobs, takes, reviews, and exports

Nonempty buffered provider results first retain a private completed-response checkpoint under
`R\queue\inline-artifacts\<job-id>\result-<nonce>\`: hash-named binary files and a flushed manifest
written last. The nonce is flushed in the job's pre-submission row; receipts retain the exact
accepted provider identity and reported usage/cost. Historical attempt-count folding cannot
rebind it. Both inline and retrieved results use this path, without another generation request.
Verified pre-upgrade inline receipts retain their legacy identity through repeated held restarts;
they are not hidden behind an unmigrated nonce or automatically removed.

After verification, output is staged under `W\.staging\<job-id>\` and renamed into its requested
world-relative landing directory. The owning world rechecks ownership before publication. Valid
staging bytes and the private checkpoint survive failed filing. Completed staging prefixes are
verified and reused. Matching files already published by a partial filing are verified again and
adopted without another payload copy/reservation. When all files are already published, job
settlement needs no new file-space grant. Only confirmed successful filing/finalization retires its enumerated current
checkpoint files; unknown, corrupt, cancelled, previous and legacy copies are retained. There is
no recursive result-cache cleanup or physical creative-media deletion.
An ordinary different-sized file at a requested landing path is a nonmatch and follows normal
reserved staging/replacement; it does not make the new private result receipt corrupt.

On qualified storage ports, known remaining checkpoint/staging writes share the existing volume
reservation registry, including a 64 KiB per-file metadata estimate. Already verified bytes are
not reserved again. Staging and target roots must prove one volume for rename publication;
different volumes are held rather than silently copied. A full world volume cannot borrow space
from the app drive. Local persistence/filing retries default to thirty seconds and preserve job,
provider and charge identities. Cancellation stops future writes and waits for an admitted file
handle before its reservation settles. Host shutdown drains those handles through the queue.

This covers finite, buffered result writes, not all generation/scratch, streaming downloads,
pre-dispatch estimates or export/import owners. Checkpoint bounds are 64 artifacts, 1 GiB per
file, 4 GiB aggregate and 128 KiB metadata. Oversized/uncheckpointed responses remain held while
Arke is open; closing before a complete receipt can lose the in-memory copy. The durable job
identity remains; an inline-only result without a valid receipt requires reconciliation and
is never automatically regenerated. Providers do not universally retain retrievable results.

Implemented landing directories include:

- Shot: `W\productions\<production>\incoming\<shot-id>\...`
- Whole-scene pass: `W\productions\<production>\incoming\<scene-id>-pass-<index>\...`
- Reference candidate: `W\references\<sheet>\incoming\...` or `candidates\...`
- World image: `W\incoming\world-image\candidate.png`
- Cloud voice preview: `W\.cache\voice-previews\<hash>.mp3`
- Dialogue audio: `W\productions\<production>\audio\...`

| Operation | Creates, changes, or removes |
|---|---|
| Record production take | Moves landed media into `...\takes\tk_<id>\<media>`, removes its incoming directory, and creates `take.json`. A whole-scene pass also creates metadata-only take directories for shot ranges; media is not duplicated. |
| Accept take | Creates or replaces `...\reviews.jsonl` and `...\selections.json` in one world commit. It does not edit the take or scene. |
| Reject take | Creates or replaces `...\reviews.jsonl` only. The selection and take stay unchanged. |
| Save audio placement | Creates or replaces `...\cut.json`. It holds audio tracks and placement only; picture order comes from scenes and `selections.json`. |
| Render production | Encodes to `W\.cache\exports\ex_<id>.mp4`, then renames the complete file to `W\exports\<name>.mp4`. Cancel or failure removes the staged file. |
| Export manuscript or recording script | Admits the exact encoded DOCX/EPUB/PDF payload in `W\.cache\exports\` and metadata headroom at `W\exports\` through the shared export reservation owner, then writes and renames under the world's existing write gate. A recording script also admits its replacement manifest before writing. Written bytes reduce reservations; all original writes settle before release. A capacity hold preserves earlier exports and manifests; world close during admission prevents publication. Rename does not reserve a second payload copy. |
| Complete native video, manuscript or interactive export | Writes `W\exports\.completed\<export-id>.json` under world ownership by flushed temporary-file rename before reporting done. The immutable receipt retains native delivery kind, first progress timestamp, output path and captured source fingerprint. Recovery verifies output presence (and native interactive package validity); these operational delivery records do not rewrite authored records or raise the world schema floor. |
| Export whole world | Measures included files in yielding metadata slices, then reserves the whole known copy on the destination volume through the shared export owner. Copies to a new `R\exports\<world>-<timestamp>\` under the source world's read/lifetime gate. Includes `.history`; excludes `.index`, `.commit`, `.proposals`, `.conversations`, `.sessions`, `.staging`, `.cache`, `world.lock`, and temporary files. Linked/special source entries and destinations inside the source refuse. Cancellation, changed source extents, storage or accounting failure preserve the source and any partial export; an existing destination is never overwritten. The whole copy is not atomic. |

## Publication foundation

Publication services (SPEC-048, issue #1228) are exposed through the desktop export sheet and player.
`capturePublicationInputs` checks declared dependencies under the world's ownership/read gate and
copies media into a unique `arke-publication-*` child of a host-provided scratch directory. It
does not edit authored sources or create a completed edition. Cancellation/failure removes that
child; successful callers own its `dispose()` cleanup. Abrupt process exit can leave scratch files;
there is no automatic scratch sweep yet. `verifyPublicationDirectory` is read-only
and checks a portable directory independently of an open world. See the
[service boundaries](development/publications.md) for ownership, limits and remaining work.

`compileVideoPublication` now discovers and revalidates sources through capture's trusted
preparation callback, then renders from the copies after releasing the world gate. It writes
`movie.mp4`, selected `text-N.vtt` sidecars and `publication.json` into a separate unique
`arke-video-publication-*` scratch child. It syncs output files and verifies the package before
returning it, removes the captured inputs, and gives the caller a package `dispose()` function.
Cancel, world close or failure removes only these operation-owned temporary directories. This
does not promote a destination, record durable completion or reconcile retries; abrupt exit can
leave scratch output and it must not be presented as a completed export.

`publishVideoPublication` wraps that compiler in local delivery. Under a host-owned output root it
creates an operation UUID directory with immutable request, prepared and completed JSON receipts.
Unique attempts hold copied/flushed/verified package bytes on the same filesystem. Directory
promotion renames inside the chosen attempt; ZIP promotion uses a no-replace hard link. Receipt
installation also uses exclusive hard links after file sync. Retry validates the recorded output
and completes interrupted promotion without recompiling it. Existing conflicting/damaged output
is preserved and refused. Failures before preparation remove only the current attempt; after
preparation it is retained for retry. Crashes before preparation can leave orphan attempts.

`writePublicationZip` streams inventoried files into a new ZIP. `extractPublicationZip` allocates
an owned scratch child, pins the input archive, validates its bounded inventory, then extracts and
verifies the package there. Its `dispose()` removes both temporary forms, never the source ZIP.
Only the returned portable package path is a delivery artifact; adjacent operation receipts are
internal state. These services assume trusted local storage and do not promise arbitrary power-loss
recovery or an atomic fence against hostile external filesystem mutation.

Desktop writes a flushed, exclusively installed intent to
`<appRoot>/publications/operations/<operationId>.json` before rendering. The native-selected output
root holds the publisher's receipts and portable output. Cancellation or restart preserves the
intent for explicit reconciliation. The public bridge never returns these paths. Playback pins a
verified directory/ZIP under `<appRoot>/publications/playback/player-*`; close/replacement/shutdown
removes only that copy. Abrupt exit can leave scratch files. Resume time and caption choice are
browser preferences keyed by publication id and manifest digest; playback never edits the package.

## Artifacts and extraction

| Operation | Creates, changes, or removes |
|---|---|
| File artifact | Copies the source to `W\artifacts\<safe-name>` and creates `<safe-name>.json`. The source is untouched. If identical bytes already exist, no binary is copied and the existing sidecar may be replaced to merge links. |
| Supersede artifact | Creates a new binary and sidecar. The old binary, sidecar, and existing links remain. |
| Remove artifact from shelf | Replaces the existing sidecar through the world commit path to record `retiredAt`. Keeps the binary, identity, provenance and citations. Re-importing identical bytes clears retirement on the same sidecar without copying another binary (SPEC-015 R-19). |
| Import folder | Files each visible file separately and flattens the source hierarchy into `W\artifacts\`. The original relative directory is retained in sidecar provenance. Hidden and system files are skipped. |
| Extract facts | Creates scratch work under `R\.extract\extract-<id>\` and replaces the artifact sidecar as candidates are recorded, accepted, or rejected. Accepted facts additionally create canon or sheet proposals. |

## References, voice, and world image

| Operation | Creates, changes, or removes |
|---|---|
| Record reference take | Copies media to `W\references\<sheet>\takes\tk_<id>\` and creates `take.json`. |
| Accept reference or change kit | Creates or replaces `W\references\<sheet>\kit.json`. Review-bearing changes also create or replace `W\references\reviews.jsonl`. Superseded media remains. |
| Upload main-photo candidate | Copies to `W\references\<sheet>\candidates\upload-<id>.<ext>`. Choosing it copies it into an immutable reference take, changes `kit.json`, records a review, then deletes the candidate. |
| Compile classic grid | Legacy angle-tile command path, not offered by the current character-reference screen: creates or replaces `W\references\<sheet>\model-sheet-v<version>-grid.png`, then creates or replaces that sheet's `kit.json`. |
| Preview voice | Creates or reuses `W\.cache\voice-previews\<hash>.<ext>`. Current model-driven formats include Kokoro WAV, cloud MP3, and ComfyUI cloned-voice FLAC. |
| Preview Settings narrator | Public/paid previews create or reuse `R\voice-previews\audio\<hash>.<ext>` without opening a world. Cloud synthesis uses the ordinary job journal and ledger with scope `app:voice-previews`; its queue staging is under `R\voice-previews\.staging\`. New fixed-line, free Kokoro previews exclusively create `R\voice-previews\local-presets-v1\<hash>.wav` and flush bounded producer receipts in `receipts.json`. Existing legacy files are retained and never adopted. Local preview reads/writes hold leases; qualified storage ports reserve/recheck the bounded peak before inference/output. |
| Review local preview cleanup | On the qualified Windows port, Settings can preview at most eight receipt-backed fixed Kokoro auditions at least seven days old. Separate one-use approval flushes an exact intent to `R\voice-previews\cleanup-control.json`, then flushes the native worker identity before delivering removal input. Current identity, content, recipe and reader/writer leases are revalidated. Confirmed removal retires only its matching producer receipt. Known partial removals and measured free space are reported; attributable reclaimed bytes stay unknown. Cancellation stops between steps. Unknown outcomes persist across restart and hold affected regeneration and further cleanup. Startup and Check cleanup outcome may settle this intent only after proving the original worker/control chain ended and verifying the current root/file; this check never deletes audio, regenerates it or adopts a successor. Legacy/unprovable unknowns stay held. One-use approval grants no standing maintenance permission; paid/cloned preview adoption and creative-media deletion remain excluded. |
| Opt into automatic preview maintenance | Off by default. A separate host-owner review/enable binds the fixed local preset preview cache root, minimum seven-day age and at most eight files/2 GiB per run. The same cleanup control saves the standing policy, a five-minute attempt cooldown and latest closed run outcome. Automatic recovery mode and fresh low-space facts for that cache volume are required; another volume's pressure grants nothing. The existing reviewed cleanup executor performs the native effect with its receipt/lease/intent/input fences and measured early stop. Disabling fences further input immediately, before its setting write completes; known admitted removals remain reported and irreversible. Unknown audit/native outcomes remain held. Model, paid/cloned/legacy and creative data are outside this policy. |
| Open cleanup from a storage warning | Fresh receipt candidates on the affected measured cache volume can offer a Settings review. The opaque scope binds producer root and volume mapping; opening the link performs no cleanup. Candidate counts are bounded receipt metadata, not proof of file eligibility or recoverable space. Explicit review invokes native verification; separate approval rechecks current scope before the existing native owner can act. Changed roots/mappings, stale scope and pending unknown cleanup refuse the old target. Diagnostics reads only the closed observation, while removable history/notices carry its numeric count and generic wording, never a physical path or native identity. |
| Retain or clear repair outcomes | The app-local recovery-history file retains at most 1,000 incident and 1,000 action summaries within one 10 MiB/30-day budget. Unconfirmed outcomes remain bounded current evidence. Executable intents, target mappings, retry budgets and cleanup receipts stay in their separate minimum controls. The existing cleanup control keeps at most 32 whole-run receipts alongside file outcomes, within its 64 KiB cap; failure to save a run is unconfirmed. Read-only action pages/export use separately hashed references and named facts. Clearing settled summaries preserves unknown rows and saves a bounded presentation-only clear marker; it never removes minimum control, resets attempts, repeats cleanup or deletes creative data. Startup reconstructs only available owner receipts and labels historical gaps. |
| Dictate | Returns transcript text and does not persist the captured audio. |
| Generate world image | Lands `W\incoming\world-image\candidate.png`. Accept copies it to `W\world-art.png` and deletes the candidate; discard deletes only the candidate. |

## Filesystem operations not implemented

The current API does not implement:

- Permanent deletion of a world, production, scene, chapter, sheet, canon entry, take,
  artifact, or reference kit.
- Restoring an archived world through the application.
- Renaming or moving world, production, scene, chapter, or sheet files.
- Separate shot files; shots live inside scene JSON.
- Atomic all-at-once copying of a whole-world export.
- Seeding sheets or canon threads from a new-world conversation. Beginning a world creates the
  world and carries its attachments; the draft's characters, locations and threads are dropped.

## Known cleanup gap

Canon Q&A removes its temporary sandbox. Art-direction and extraction helper sandboxes under
`R\.art\` and `R\.extract\` are not currently swept automatically.

Verified against coordinator, provider and desktop code on 2026-08-27.

## Character audio foundation (issue 117)

The shared local audio foundation and the #255/#111 consumer boundaries are documented in the
integration notes `architecture/character-audio-foundation.md` in the private document set (a
sibling repository), not in this repository.

## Approved film animatics

In the Studio Cut, open a saved film or episode scene, enable **Animatic** and open
**Take Score timing**. Watch the scene before choosing **Approve animatic**. That action
records the saved screenplay revision, edit, media and mix. Review another version in
the same inspector and use **Match Cut frame** to compare at a scene-relative frame.

Under the production, `animatic-approvals.jsonl` holds the chronological decisions.
`animatics/<sha256>.<extension>` holds copies of the played media. Identical files with
the same extension share a copy within the production. These retained files use disk
space and belong with the world when it is moved or backed up. The coordinator commits
the new files and history together. Reapproval keeps earlier versions. An incomplete
history requires repair before another decision.

**Review a returned picture** appends a reasoned exception or a reopening
to `productions/<id>/return-reviews.jsonl` through the world journal. Each
decision identifies the approved scene, original take, file hash, timestamp,
finding and previous decision. Keep the history with the production. Studio
ignores a malformed history and requires repair before further decisions.
Reviewing a finding leaves the media, selections, edit and ledger unchanged.

**Restore previous picture** in Take diagnostics undoes a matching latest
Cut switch. It restores the previous selections, trims, continuity links and
any associated internal picture timing together through the normal timeline
journal commit. Redo stays available in the Cut. A later trim or unrelated
edit prevents the shortcut. The take, reviews and original charge stay on file.

**Build Take Score** reads the approved files and current local reference kits. It
calculates a [published Topview estimate](https://docs.topview.ai/reference/image-to-video-v2-text-to-video-omni-reference-api-usage)
for one HappyWan Omni Reference output without input video. Refresh after editing a
reference. No provider call, upload, wallet check, purchase or generation occurs.

## Chapter review sidecars

A chapter review creates owned atomic checkpoints at `productions/<production>/.reviews/chapters/<chapter>/<review-id>.json` and `latest.json`. These derived files include the reviewed prose, source hashes, model task receipts, findings and human decisions. They never alter manuscript or media files. Request identity prevents automatic replay of paid inference; recovery marks interrupted tasks and leaves retry to an explicit new review. See [chapter review](development/chapter-review.md) for limits and coverage.

### Explicit source measurement (#253)

Ordinary video/audio take arrival and the local `measure-production-media` action use the same
full media probe. Successful take measurements create/replace only the owning physical take's
`media-info.json`; virtual segments reuse their parent. Immutable `take.json`, media, selections,
costs and prompts are unchanged. Artifact measurements update their existing sidecar. Source
bytes are contained and checked before/after the bounded probe; the metadata and source identity
are revalidated under WorldStore ownership before commit. A failed or cancelled read writes no
measurement. Duration-only hosts cannot persist invented audio presence, and no provider is called.

Generated artifact filing and single-artifact measurement finish with a journalled sidecar
commit. Its completed refresh also serves the enclosing gate on success, avoiding a duplicate
full scan. Failed/no-commit operations still reconcile, and audiobook chapter records still
write and refresh after each saved block (#1794).
