# Running and validating changes

Run `npm test -w @arke-studio/extension-sdk` for the external TypeScript consumer,
offline authoring commands and repeatable package check. See [SDK releases](maintenance.md#extension-sdk).

When changing an exported contracts signature, run
`npm run build -w @arke-studio/extension-sdk` to check declaration output.
An inferred default parameter can expose a private type from another module
even when `npm run typecheck` passes. The package test above includes this build.

For changes to the [extension guides](../extensions/README.md), run `npm test -w @arke-studio/extension-sdk`.
This checks the field reference, local links and the external workshop. Keep the
[release checklist](../extensions/qualification.md) with the matching samples.
The SDK test also rebuilds all seven templates, installs them into a clean profile,
refuses a future API and copies an accepted starter world to a second profile.
It prints an `Extension consumer` JSON record with platform, runtime and hashes.
To keep it, set `ARKE_EXTENSION_REPORT` to a new absolute JSON filename before testing.
The test will not replace an existing report.

Run `node --import tsx scripts/measure-extensions.mjs` for a local timing comparison.
The script creates disposable profiles with no registry, an empty registry and 100
packs. It measures host construction through server readiness and a separate refresh.
It discards the first run and reports the median of seven. This excludes Electron,
renderer startup and archive installation. Record the machine and workload when
comparing results. Never use a live profile for these checks.

For service packs, follow [Image Jobs conformance](../extensions/image-jobs.md#run-conformance-checks).
Use the loopback demo, test-only token and a disposable provider ledger. Ordinary tests
use simulated engines. The [live SDXL check](comfyui-recipes.md#installable-recipes)
requires explicit opt-in and local weights.
For model packs, run `node --import tsx --test packages/coordinator/test/extensions/models.test.ts`.
After a build, `node --import tsx apps/desktop/scripts/smoke-extensions.mjs --model`
checks discovery in Settings with a synthetic model and no provider key.

For Extensions, run `npm run build` then `node --import tsx apps/desktop/scripts/smoke-extensions.mjs`
from the repository root. This opens the built Settings page in a hidden sandboxed
Electron window with the built preload and an authenticated coordinator. It supplies
the file choice and dialog answers for the sample skill. It checks cancellation,
installation, a refused permission increase, update, rollback, disable, re-enable,
removal and reinstall in a temporary profile. Add `--screenshots` to regenerate
the Settings illustrations from this fixture.

After `npm run package --workspace @arke-studio/desktop` on Windows, run the same
check with `--packaged` to load the unpacked delivery's client and ASAR preload.
This tests those packaged assets against the smoke host. Separately exercise the
installed app's real picker, confirmation and restart in release qualification.

### Packaged extension checks

For extension file transfers, follow [the stream tests](../extensions/transfers.md#test-recovery).


Run each command from the repository root against the same Windows package.
Each run creates a fresh profile. The starter must stop at review, the model must
appear without a key, and the mock service must reconnect with zero submissions.

```powershell
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --starter
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --model
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --service
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --report
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --report-save
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --formats
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --tools
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --panel
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --sheets
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --workflow
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --writer
node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --catalogue
```

To keep the SDK and the 13 tested archives for independent walkthroughs, use the [qualification export](../extensions/qualification.md#automated-checks).

The [catalogue check](../extensions/catalogue.md) uses temporary keys and simulated GitHub responses.
Run `node apps/desktop/scripts/catalogue-pins.mjs` to print the bundled public fingerprints or the disabled state.
Run `node --import tsx --test apps/desktop/test/check-catalogue.test.ts` for simulated publication, withdrawal and renewal.
Run `node --import tsx --test apps/desktop/test/extension-gallery.test.ts` for gallery escaping, unavailable releases and old bookmarks.
Use the [operator commands](../extensions/catalogue.md#check-a-proposed-list) to verify a signed candidate or the live file.
Run `node --import tsx --test apps/desktop/test/catalogue-pins.test.mjs apps/desktop/test/extension-directory.test.ts apps/desktop/test/extension-publishing.test.ts` for key validation, rotation, intake and signing.
Run `node --import tsx --test apps/desktop/test/extension-publishing.test.ts` for [solo review](../extensions/publishing.md#run-the-catalogue-solo), human decisions and the [support exercise](../extensions/publishing.md#launch-checks).
Run `node --import tsx --test apps/desktop/test/extension-directory.test.ts` for rotation, rollback protection and interrupted downloads.

The writer check uses the [mock reviewer](../extensions/mock-writer.mjs) with simulated pairing and approval.
In `packages/coordinator`, run `node --import tsx --test test/extensions/writing.test.ts test/v2-launch.test.ts`
for cancellation, malformed messages, world switches, grants and the existing launch protocol.

The workflow check reviews the saved chapter and cancels before generation. In `packages/coordinator`, run
`node --import tsx --test --test-name-pattern="listening workflow" test/extensions/listening-restart.test.ts test/productions/audiobook-listening.test.ts test/productions/audiobook.test.ts`.
The restart fixture uses a second Node process and a synthetic running job. Local speech, media and price fixtures cover the native actions without contacting a provider.

The sheet check installs Mythology and opens a deity proposal. In `packages/coordinator`, run
`node --import tsx --test test/extensions/sheets.test.ts test/world-chat/actions.test.ts test/world-chat/retrieval.test.ts test/sheets/*.test.ts`
for approval, stale edits, fallback and native regressions.

The panel check installs an inspector, pins it, runs a local check and tests keyboard focus after a resize. Repeat the [accessibility checklist](../extensions/panels.md#accessibility-checklist) in a paired browser. In `packages/client`, run `node --import tsx --test test/inspector.test.ts` for migration and validation.

The tools check exercises desktop access controls and pairs two temporary clients.
It runs CLI and MCP reads over loopback, checks denial of a metadata card and revokes access.

The formats check installs the sample, previews and appends drafts, then saves HTML and WAV copies. File picks and native approvals are simulated.

The report check uses the packaged executable and worker. It installs a local
report, selects a passage in the real manuscript, opens the menu by shortcut
and verifies the report contains the repeated phrase. For worker and access
tests, follow [the runtime guide](../extensions/report-runtime.md).
The second check starts from a story's production menu and verifies a new
confirmation after a successful edit. Use the matching Studio build for each check.

For one real local generation, prepare the [isolated SDXL engine](comfyui-recipes.md#installable-recipes)
and set `ARKE_RECIPE_MODELS` and `ARKE_RECIPE_URL` as described there. Use a
dedicated models folder with just the pinned checkpoint. Keep this step out of CI.

```powershell
$env:ARKE_RECIPE_SMOKE = '1'
try { node --import tsx apps/desktop/scripts/smoke-extensions.mjs --packaged --recipe }
finally { Remove-Item Env:ARKE_RECIPE_SMOKE }
```

Expect Pencil study in the built Settings page, then one local 1024 × 1024 image
through the same coordinator. Save the printed seed, template and image digest.
Stop the disposable engine. Check its queue and history before retrying a timeout.
For a failed install, save the pack hash and compare the unpacked manifest with
`arke-extension inspect`. If only the packaged page fails, check that the preload
and client came from the same build. Reproduce with a fresh profile before
changing any settings. Keep logs free of paths, tokens, prompts and world content.

This guide is the reading to do before a first change: the commands that make up the gate, how to
choose the focused checks for a change, what CI runs, where Windows and Linux differ, how to bound
memory and concurrency, and how fixtures are set up and cleaned up. The operational rules it relies
on are kept once, in the Checks section of [CLAUDE.md](../../CLAUDE.md#checks), which this guide
links to rather than restates.

Everything after [Notes by area](#notes-by-area) is reference: dated notes on particular features,
grouped by area and kept oldest first. Read the area for the code you are changing, not the whole
file.

Use Node 22.12 or later; CI uses Node 22. Run `npm ci` from the repository root. See [CONTRIBUTING.md](../../CONTRIBUTING.md#getting-set-up) for browser development and its authenticated session link; `npm start` builds and starts desktop, including its native rebuild.

## Select the checks

The Windows release workflow checks the candidate's latest main-push runs of CI, Engine package and Effects before building and again before publishing. Each must have finished successfully at the exact tagged commit. To check a candidate before tagging, set `GITHUB_REPOSITORY` to `michaeljosiah/ArkeStudio` and run `node scripts/release-qualification.mjs <full-commit-sha>` with an authenticated GitHub CLI. Add the existing version tag as a second argument to verify its target too. The command only reads GitHub. Offline gate regression tests run with `node --test scripts/release-qualification.test.mjs`.

For film approval, Take Score inspection and Topview (SPEC-069 R-20–R-30, R-65, R-67), run
these offline checks from the repository root, then the client tests from its workspace.

```sh
node --import tsx --test packages/contracts/test/delivery-scopes.test.ts
node --import tsx --test packages/providers/test/topview.test.ts packages/providers/test/manifest.test.ts
node --import tsx --test packages/coordinator/test/productions/animatic-approval.test.ts packages/coordinator/test/arke-actions/human-decision-parity.test.ts
node --import tsx --test packages/coordinator/test/productions/topview-dialogue.test.ts
cd packages/client
node --import tsx --test test/cut-scenes.test.tsx test/render-plan-hook.test.tsx
node --import tsx --test test/topview-return.test.tsx test/chapter-review-evidence.test.ts test/chapter-review.test.tsx
```

In `cut-scenes.test.tsx`, reconnect after sending a Take Score approval.
Give the queued job a simulated storage hold. Check the deficit and
Diagnostics link, then distinguish a submission advisory from a finished
result waiting to save. A different job’s hold must stay off the score.
Clear the hold and verify the same job ID and one approval.

In the same Cut inspector, build the question and reply separately.
Move just the question three frames and approve the scene again. Return
to the reply and rebuild. Check that its resolution, local sound choice
and likeness warnings survive. The quote, permission and placement
choice must reset. Check the changed prompt and timing on the question.
In `topview-dialogue.test.ts`, file both old orders and reopen. The
arrival comparison distinguishes the unchanged reply from the changed
question. Neither order may place footage or reuse a price or permit.

In `delivery-scopes.test.ts`, carry a line across a cut and write a
manual prompt for the reaction. Only the automatic shot should keep
the line’s acting notes. Run `topview-return.test.tsx` for both the
current cue and the Sent Take Score. In `topview-dialogue.test.ts`,
check that the Episode 2 request omits the overridden direction.
In the client test, share a recording between two reads and change one
line. **Go to cue** must seek the reaction. Only the still-matching read
links back to its source shot’s Direction view. Neither action should
ask for a price. Check the shot route in `shot-direction.test.tsx`.

In the desktop app, build a local Take Score with a drawing and a voice.
Verify that the drawing loads and the guide plays. In a disposable test
copy, return different bytes at the same preview path. Refresh and check
that the named reference fails and the live price check stays disabled.
Restore the bytes and refresh again. No provider connection is needed.

In the Topview provider double, withdraw permission before the first
dispatch price check and again in a separate run after the last file
uploads. Check that the next balance and estimate calls never happen.
Neither run should submit a task. Also withdraw during the final estimate
to check that the last permission check still prevents submission.

In `delivery-scopes.test.ts`, share one prop image between shots and
check both state IDs. Conflicting states on one shot must block that
order and leave a separate shot usable. In `topview-dialogue.test.ts`,
change only the accepted reference ID after pricing. Expect refusal
before the next price check, no upload permission and no replay after
restoring the original. Reopen the filed pass and check the saved states.

The copied world exercises closing, reopening, replaying the same decision, changing
media bytes, reapproving a changed mix and inspecting another resolution. Use synthetic
file handles to check the request body. Keep live provider calls out of these checks.

For #3826, run coordinator `arke-actions/human-decision-parity.test.ts`
and `productions/animatic-approval.test.ts`. Check that Production Chat
cannot request a live price or submit an approval. Refresh a quote from
a second screen, retry the earlier quote, double-click the current approval
and replay it with another request ID. Expect one job and one ledger row.
After settlement, a replay must make no new pricing call.

`animatic-approval.test.ts` also reopens copies of the Take Score journal
immediately before and after the remote task ID is recorded. Without the ID,
expect a hold that survives restart and refuses resubmission. Discarding it
records an unknown charge. With the ID, expect one poll and one fetch of the
original task in the fixture. A second restart must leave one ledger entry
and no new submission. This simulates process termination at saved rows.

For the original **Preview** strip run client `scene-workspace-preview`.
Choose two segments of one movie and trim a frame from each start. The
first segment should hold at its out-point until the second slot starts.
Check the second trim, the final hold and Restart.
In client `cut-preview` and `plan-playback`, cover the end of a short
segment with a still. Inspect the picture under the insert, then after
it leaves. The base must stay held in the working and approved players.
Check a one-frame jump within the same movie and a continuous join.

For **Preview → Watch saved Cut**, run client `cut-scenes`, `scene-workspace`,
`cut-preview` and `plan-audio`. Start the scene after another scene and move
a reaction six frames earlier. Check both clocks, seek within a word,
pause, resume, jump between speakers and loop. Close and check the
original strip and Play lines controls. Reopen the saved film and repeat.
Check a landscape insert in a portrait project against the Cut. Fail one
of two sounds during play. The picture and both sounds should stop until
you close and reopen the player. Run the bundle budget check after a
client build to keep this viewer on demand.

Run `node --import tsx --test --test-name-pattern="reopens one mixed animatic" packages/contracts/test/delivery-scopes.test.ts`.
This reopens the saved timeline for a later scene with two voices,
room tone, temporary music and a hit in a one-frame picture gap. It
checks source frames, sample offsets and gain against the full film.
The room starts before the scene. Music continues over twelve frames
of black in the film. Both the scene and episode end at the last shot.

In the player, use local clips and a spoken recording. Seek rapidly
from footage to a drawing, a gap and back into a word. Pause and resume.
Check **Loop scene** in saved Preview and **Loop whole video** in the Cut.
During playback the monitor fades a sound out before pausing its media
element. Check its gain and the next cue, as well as the paused flag.

For approval comparisons run contracts `delivery-scopes` and client `cut-scenes`.
Give two speakers the same words. Rewrite one line and insert an action.
Check that the untouched line stays out of the comparison. Reorder the
speakers and test a duplicate block ID. Change an approved action to
dialogue without a reading and seek to the linked shot at Cut frame 516.
The saved approval must survive and the seek must send no command.

For a change of order run contracts `scene-operations`, coordinator
`productions/scene-commands` and client `scene-score` and
`production-card-body`. Open **Score → Read → Shot coverage → Reorder
screenplay**. Move the reply before the question by keyboard. Check
Cancel, a stale scene and a repeated move. Reopen after saving. Compare
the order against the approval and check the shot links, recordings,
Cut and selections. The old Take Score must be unavailable while the
order differs. Move the reply back and compare the audio inputs and cues.

In the same suites, give the question two angles. Choose **Split line**,
preview a break between two words, then cancel. Save once and reopen.
Check that both shots still cite the first part and show **Text changed**.
The second part needs a shot and keeps the speaker. Compare the approved
script for one change of words and one addition. Check the reply still
uses its recording, the Cut is unchanged and the old Take Score is held.
Repeat with an action, a stale scene and two speakers using identical words.

Choose **Join lines** and select the first part. Cancel, then reopen the
preview and save. Reopen the world. Restoring the exact cited words makes
the original shot links current again. Check that different words still
need review and that the reply retains its recording. A different speaker,
a non-adjacent ID or a second line with its own shot, sound or direction
must leave the scene unchanged. Compare the Production Chat preview with
the saved script and check that repeating a stale command writes nothing.

Move a boundary by six frames and check both intervals and the film seek.
Check a changed image at the same path, a trim, a split and an older
snapshot. An earlier scene moving the whole range should show no picture
change here.

In the same suites, add a latch at scene frame 66 after 420 earlier film
frames and toggle Speech first. Sound changes should seek to frame 486
and list only the changed setting. Check a replaced WAV at the same path,
a one-sample tail, a fade and an unidentifiable cue. The comparison must
leave the approval intact and send no command.

Client `cut-scenes` changes an approved scene with a running job and an
uncertain cancellation. Verify that only this scene’s jobs appear, each
shot uses its current film frames and a settled cancellation clears the
warning. Order only the second use of a shot and move the scene. Compare
the original frames with that clip’s new range, then remove it. Neither
the first use nor an ambiguous legacy order should supply a match.
The contracts `job-summary` test covers omitted provider payloads.

Run client `topview-return.test.tsx` and `score-sent.test.tsx`. Change
the current direction and remove the scene approval from the fixture.
The original and segment should show the same Sent Take Score in Generate
and Take diagnostics. Check exact line breaks, the approved frames, quote,
budget and ordered references. Change a word in the saved request, then
remove the record. Neither case should display a reconstructed prompt.

With two non-adjacent shots, check the intervening scene frames in both
views. For 133 frames at 24 fps the planned trim is frames 133–143.
Also check one spare frame and a whole-second edit with none. Move the
earlier scene and check that the seek moves while the saved trim stays put.

For temporary sound run contracts `timeline-audio.test.ts`, client
`cut-scenes.test.tsx` and `exports.test.tsx`, and the native coordinator
`topview-dialogue.test.ts`. Check the saved mark, Undo, Redo, mute, solo
and a range touching either edge. The animatic must play the same mix.
Check both appearances of the latch in the Cut. Add the scene start to
scene frames 66–77 and 90–101 to get the inclusive Cut ranges shown
in the inspector. In `animatic-approval.test.ts`,
check the one-frame room cue in `get_scene_animatic`. Its exclusive end
is one frame after its start. Muted and earlier cues leave the read unchanged.
Check a one-frame delivery and a Production Chat export. Both should
name the first affected frame and leave the encoder idle. A review copy
and an unaffected episode remain available.

For an acting drawing, run client `test/frame-run.test.tsx` and coordinator
`test/productions/frame-run.test.ts`. In one shot choose **Draw a pencil
composition**, describe a group and review the prompt and price. Change the
layout and verify the previous quote cannot start work. Verify the stored
step carries the reviewed prompt, one shot and zero references. Check that
a scene-wide request and a board both refuse the single-shot option.

In the Stage and drawing case in `animatic-approval.test.ts`, compare
the last frame before the cut and the first after it. Check the advisory
row in `get_scene_animatic`, the next page of suggested takes and the
unchanged approval. Mark a jump. The reminder should disappear and
the previous page cursor should expire.

In the same native fixture, leave the approved drawings on Picture.
Try a master from the Cut and Production Chat. Both should identify the
slate before encoding. Check the draft filename and persisted receipt.
Place footage and export again. The slate warning should give way to a
draft awaiting final review. Watch the scene and confirm final review.
In `animatic-approval.test.ts`, export the last frame alone. The new
receipt should name the review ID and the file should lose its draft mark.
The earlier receipt stays a draft. Change a source and check that the
next export needs review again.
Contracts `production-readiness.test.ts` checks that a draft at frame zero
cannot satisfy the export check even when the source fingerprint matches.
Run contracts `delivery-scopes.test.ts` for a one-frame range, a moved
slate, an unaffected episode and a placed still. Client `exports.test.tsx`
also checks that an existing film without an animatic approval can still
export gaps at all resolutions.

In client `cut-scenes.test.tsx`, open a saved scene with an earlier
recording missing outside its mix. Watch the scene, open **Export scene**
and check that only its saved frame range is sent. Whole-film export
stays disabled. Move the missing reading onto the first frame of the
scene while the sheet is open. The scene export must disappear and
the sheet must name the missing recording.

In coordinator `topview-dialogue.test.ts`, place the reply in Episode 2,
scene 5 while a reading in Episode 8 is missing. Reopen and check the new
start frame. Undo should restore every track, including the missing
placement. Move that missing clip one frame inside the scene and retry.
Expect a refusal and no new edit. Contracts `delivery-scopes.test.ts`
also checks the speech release, overlap partner and linked master.

In the same suites, add an unplaced scene to a reviewed episode. Check
the draft button at all four resolutions and the scene position in the
receipt. Place an unreviewed scene before the reviewed one and check for
a draft at frame zero. Moving the unfinished scene to a different episode
should restore the original review IDs. Check that an excerpt of the
reviewed scene still delivers independently.

Run coordinator `world-chat/action-guide.test.ts` when editing command
descriptions. The combined world and production guide must still fit
the large context window and switch to compact mode on a small one.

In `providers/test/topview.test.ts`, withdraw permission while the first or
second upload URL is in flight, then during the last price check. Expect zero,
one and two files respectively and no task submission in any case. Also check
expiry and changed bytes while waiting for the first URL.

The same offline suite exercises a camera reference. The [Omni Reference
rates](https://docs.topview.ai/reference/image-to-video-v2-text-to-video-omni-reference-api-usage)
put a four-second HappyWan take at 720p at four credits with a clip.
Check that the [estimate](https://docs.topview.ai/reference/estimate-task-credits)
receives only settings with `hasReferenceVideo` enabled. A two-credit
estimate must still block a four-credit balance. Refuse a second clip, a
duplicate composition picture, changed bytes, lost permission or edit mode.
The provider double checks the exact order and task body without uploading.

In `animatic-approval.test.ts`, run the chosen Stage picture case. Check
the reopened scene with and without an explicit camera choice. Disable the
route before pricing, replace the original with same-size bytes between
quote and approval, then change the retained copy before upload. Each
change must stop the next step. Approve twice and check the real queue
with an offline provider. Expect one job, the reviewed request with one
camera clip and no duplicate drawing, and one ledger entry. Quote three
credits and settle at 2.4. The take must keep the settled cost after
reopening the Cut and restoring the Stage picture.
`delivery-scopes.test.ts` covers a stale movie falling back to its drawing
and a movie carrying sound, which can play muted but cannot be sent.

Run client `topview-return.test.tsx` with provider `manifest.test.ts`.
An image-only route or two blockouts must offer a way to revise the
group. With one blockout, choose the camera clip before building. The
movie must play from verified bytes before pricing. Clear the choice,
then check a retake and **Make final**. Each starts unchecked. Compare
the clip ID on inspection and quote, then the reference order, duration
and picture frames in the saved decision. These checks use doubles.

In the return monitor, compare a numbered Stage movie with a numbered
return at 24 and 30 fps on a 24 fps Cut. Step forward and back through
the second shot. Read the decoded numbers on both sides. The Stage movie
starts at zero while the return keeps its offset. Include frames 1, 25
and 50, where a seek to the exact boundary can show the previous picture.

For retakes, `animatic-approval.test.ts` replaces the source with a same-size
file after the quote. Inspection, approval and a new price check must stop
before any additional provider call. Take the file offline, check that no
exception was recorded, then restore it and reopen the finding.

In coordinator `productions/topview-dialogue.test.ts`, run the cases
matching `fully checked live return` with FFmpeg and FFprobe. They use
a temporary Episode 2 project, a provider double, synthetic video and
controlled evidence for the visual and audio checks. Verify that filing
the visual review first or last places both shots just once, preserves
the chosen sound and leaves final review open. Undo and check again.
Repeat after opting out, ordering a replacement, reopening the world or
filing an uncertain look. Each keeps the original Cut. Client
`cut-scenes.test.tsx` checks that refreshing the quote clears the choice.

Run the `ordered tail` cases in the same coordinator file. A 138-frame
order with six spare frames returns its reaction at frame 78. With
matching dialogue offsets, check source frames 6 and 78 at scene
frames 0 and 72. Undo once. Change one word's confidence, the reply
offset, its ending or the last segment's length and verify that the
edit is withheld. For a reply ordered alone, compare six spare frames
inside the order with six extra frames supplied outside it. Only the
first can enter the working Cut automatically.

In `takes/return-picture.test.ts`, a figure beside a closed door appears or
vanishes for one or more frames. Check the timestamp of the first restored
frame, including a change that spans a strip sample. Compare an ordinary
moving figure, a different background and a flare. With native FFmpeg,
`media/agent-media-tools.test.ts` checks a faint figure at 24 fps. Expect
one finding for frames 8–10 between samples and another for frame 35 alone
even when the decoder prints its time as 1.458333 seconds.

The native cut test puts a figure on frame 32 immediately before the
camera changes at 33. Check that the measured cut lands at 33 and the
strip holds only frame 32. In `takes/return-picture.test.ts`, vary the
presentation times and put the change on either side. The local counter
must see both frames. A clean angle change at a confirmed cut can show
different people. In `productions/animatic-approval.test.ts`, file the
same pass twice and check that both sides survive without another scan.

To exercise the optional people check, set `ARKE_PEOPLE_PYTHON` on the
host to the absolute path of a trusted local Python executable with NumPy
and OpenCV (tested with 4.13.0 and its bundled classifiers). Studio
downloads nothing. Restart the host to use it for new Topview returns.
Unset the variable to disable the check. Existing strips stay unchanged.

From `packages/coordinator`, with FFmpeg and FFprobe available, run
`node --import tsx --test --test-name-pattern="local OpenCV" test/media/agent-media-tools.test.ts`.
Check that the test runs. It only registers with the variable set.
The portrait and model sheet from The Undersong also appear for one
frame at 15 beside a camera change. Check that the face or body count
is positive on that frame, between the usual samples at 12 and 18.
In the longer appearance they enter at frame 12
and disappear at frame 36. Expect separate face and body counts, with
neither on the black endpoints. The ordinary strip tests use doubles
for failure and cancellation. Client `topview-return.test.tsx` checks
the matching cut, a moved cut, the review hold and a reversed insert.

In `productions/animatic-approval.test.ts`, report an exit at frame 11,
allow a watched exception and place the take. Reopen the finding. Each
one-frame master using source frame 11, 12 or 13 must stop before encoding.
Frame 14 must still export. Check the retake names the exit and retains
the separate flash exclusion.

Watch an unmarked sample and flag an impossible entrance or exit. Repeat
on **Abrupt picture change** with **Watch change**. A flash, flare or
previously reviewed change should keep its original finding. Check the
label, selection hold and retake exclusion for the two reports. Each report
must leave the measured strip, earlier decisions, selections and job count
alone. Reject a duplicate report and a partial viewing interval. Allow a
watched exception with a reason and check the history after reopening.
Repeat on an exact replacement already on the Cut. The unresolved report
must stop final review and ordinary orders. Check the same source can still
be reviewed or requested again with the reported exclusion. A changed mix
must stop that retake. After an exception the same edit should be playable.

For a reaction shot, check the expected speaker against the sent line.
The listener can be on screen while the speaker is off screen. In
`topview-return.test.tsx`, watch the interval before reporting the
listener mouthing the line. Check a pause and overlapping lines in
`return-mapping.test.ts`. In `topview-dialogue.test.ts`, keep both
transcripts correct, flag the wrong speaker and try Redo. Allow a watched
exception, redo the joint picture and dialogue placement, then reopen
the finding. Check that delivery stops, the Cut stays intact and the
same take can still be reviewed or prepared for a retake.

The wrong-speaker report must hold a one-frame excerpt at frame 23 that
uses the same returned voice. Resolve that report and flag an entrance at
frame 24. Export frame 23 again. It should encode with a final review
still due. Frame 24 must stop before encoding and name the Cut frame and
source frame. The full scene still needs the finding resolved.

In client `test/topview-return.test.tsx`, build the retake with a different
picture, prompt and resolution. Check the first inspection against Sent.
Use the provider double to compare the first live price and balance with
the original quote, then refresh and compare with the first live check.
The saved quote cannot enable generation. Change the saved prompt without
updating its digest and reopen. The panel must withhold the comparison.

In `animatic-approval`, let the duration probe and cut scan succeed but
fail frame decoding. Reopen the paid candidate. Its cost and media must
remain available while Use and Accept leave the previous selection alone.
In `topview-return`, check that an affected insert blocks a master and
warns on a review copy. Check an unrelated range and an older take too.

For a picture finding, run client `topview-return` and coordinator
`animatic-approval`, `return-conform` and `timeline-selection`. Check the
flagged segment before and after moving its boundary across the finding.
Watch and allow the change, place the take and reopen the finding while
the shot is on Picture. A one-frame master containing the flash should
stop before encoding. The adjacent frame should still export. Check the
Cut and source frame numbers on a reversed insert and the warning on a
review copy. Undo the placement and verify that Redo leaves the previous
picture in place. A different return with identical bytes needs its own
review.

In `return-conform`, try Accept and Use on the shot that ends six frames
early. Check that the picture, reviews and timeline stay unchanged.
Apply the reviewed pair with a changed internal cut, change ducking
and speech priority, then reopen. Restore the two shots together.
Check the original timing and both mix entries after reopen and Redo.
In `topview-return`, a later trim must disable this shortcut.

With native media tools enabled, run coordinator `media/agent-media-tools`
and `takes/return-picture`. The 25 fps source flashes at 0.36 seconds.
The 24 fps half-second export holds it on frames 9 through 11 when the
segment ends at 0.40 seconds. An out-point of 0.36 excludes the flash.
The same source has a flare from 0.68 up to 0.80 seconds. Expect one
finding covering all three bright frames. In the door fixture, check the
isolated first and last frames as well as the fade in over frames 5–7
and out over frames 17–19 at 25 fps. Expect four findings. Keep the sample
at 0.24 seconds. Run client `topview-return.test.tsx` to check a trim at
0.28 seconds still needs review and one at 0.32 seconds is clear for
a fade, flash or flare across the same interval.

In the same return tests, approve another scene and verify that the
original selection remains available. Approve a new version of this scene
and try the older take from both the Cut and Takes. Check that neither
action changes the selection, reviews, charges or timeline. With a manual
recut, only the unique current segment is eligible.

In the native two-shot `topview-dialogue` case, change the gain on one
reading before reapproval. Diagnostics should still show the footage.
Accept and Use should leave selections, reviews and the Cut unchanged.
Undo the gain change and use the first segment. Flag the first frame
of the second segment. Only that segment should be held. A finding
inside the selected segment should still block a new choice. In
`return-conform`, Redo of a previous choice must preserve later mix edits.

In the same two-shot test, replace one byte in the movie after the
picture scan. Try accepting a segment, accepting the pass, switching both
shots and redoing their placement. Restore and reload between attempts.
Each refusal must preserve the reviews, selections and Cut history.
After restoring the movie, Redo must still place both shots.

In `topview-return`, choose **Use muted** on the clip in the Take Score.
Verify one command batch for the picture switch and mute. Repeat on a
muted clip and expect only the switch. Another clip keeps its own sound
setting. Run `timeline-editing` for the ordinary **Use** action.

For dialogue retakes, the native `topview-dialogue` case checks the difference
between one unfinished check and two completed checks that found no words.
Only the latter should offer a retake for missing lines. Next, repeat the
question instead of the answer. Inspect a fresh request and verify the original audio
inputs. Correct the transcript and require the old retake to fail. Reopen a
saved repair beside an off-screen decision. Only the repair should add a
timed direction. The client `topview-return` test also checks uncertain words,
no flash and no transcript in the inspection message.

The two-shot `topview-dialogue` test also shares one image between a
drawing and a face. Check the version of the pictured character on the
job, pass and both segments after reopening. The other speaker has no
picture reference. Cited feedback should leave every take and selection
unchanged.

Step one frame into the second segment before its words arrive. The old
player must stop. Check the new player shows source frame 51 and seeks to
51/24 seconds when ready. Opening the first segment starts at frame 0.

For a shared action, `delivery-scopes.test.ts` takes both angles, the reverse
alone and the angles in a changed order. Check the first selected shot gets
the full action and further views continue it. A stale or duplicate link on
a selected action needs repair. The two-voice `topview-dialogue.test.ts` case
checks the approved prompt through the provider double.

`topview-dialogue.test.ts` also gives a composition frame and another shot's face
reference identical bytes. Verify that a missing override prevents pricing,
withdrawing it prevents queueing and the provider body omits the local choice.

For a different pose of the same person, run client `cut-scenes.test.tsx`
and `topview-return.test.tsx`. Mark a likeness, keep the picture and confirm
rights. Change the mark after checking the price. The price and consent must
clear. Check the sent record, a remake with the same picture and a retake
with different bytes under the same label. In the eight-episode coordinator
case, try a duplicate mark, an audio digest and an approval with a missing
mark. Only matching choices can reach the queue.

`topview-dialogue.test.ts` places two measured tones against screenplay blocks,
approves the scene and reopens it. Doubles supply the transcripts and provider.
Check that changed bytes stop the price lookup, a quote creates no voice grants,
two presses submit once and withdrawal of either required permission can stop
the job before submission. This does not qualify real speech or sync.

In `productions/dialogue-return.ts`, start the reaction at frame 54,
halfway through “light” at frames 51–57. After reopening, expect one
word starting at 51 and no change to the Cut. Check that both shots
recognize the shared line from the sent Take Score without marking it
as an unwritten voice. Change one check and
verify that Studio holds the pair for review. `return-mapping.test.ts`
also covers a quarter-second insert between two shots, older separate
checks and gaps. In `takes/checks.test.ts`, check a latch click, a
possible voice and the spoken words “blank audio” separately.

When the local reader refuses digital silence, check the full original
stream. The container can report one sample short even when all samples
decode. Remove one sample frame, supply the wrong stream, truncate the
audio or put a quiet signal on one channel. Each must withhold timing.
Repeat with opposite signals that sum to zero in mono. In
`topview-return.test.tsx`, compare a moved reaction and changed pause
together. The confirmation should point to the proposed cuts above.

In the eight-episode case, place scenes out of order. Leave the last shot
before Episode 2, scene 5 without a drawing. Approve scene 5, try approving
scene 4 and reopen. Only scene 5 should have an approval. Try using it
for scene 4 and for a group spanning both scenes. Neither attempt should
reach pricing or queue a job. Quote scene 5. Insert seven frames before
the episode and reopen. The Cut should move both voices and pictures together.
The complete request and digest must match. Only explicit approval may queue
the job. Replacing a recording must still stop pricing.

For range delivery, `topview-dialogue.test.ts` changes the second recording
at the same path. Check that Episode 4 still exports. The reply starts one
sample before scene frame 84. An exclusive end of 83 omits it and 84 must
refuse. Episode 2 and the whole film must refuse before encoding. Restore
the original bytes and check that the complete scene can export again.

In the native two-shot test, change one byte of the returned movie after
reopen. Check one frame of detached audio and the last frame of muted
picture. Both must stop before FFmpeg. Check the same refusal in Production
Chat, export the unaffected next shot and retry after restoring the file.
Client `exports.test.tsx` also covers upper inserts and zero opacity.

In that fixture the second shot has a two-line video prompt. Check the
line break, off-screen words and guide in the sealed request. The mock
provider body must keep that prompt and omit the local sheet notices.
After restoring the recording, edit the video prompt and check that
the queue refuses the old decision before sending media. Reopen the
project. The full group should keep its animatic approval ID but get
a new request digest. Inspecting just the unchanged opening shot
should return the original request and digest for that shot. Exercise
legacy prompts, reset, a newer cited sheet, image-only prompts and a
line crossing into an authored reaction in `delivery-scopes.test.ts`.

Only the second guide ends with 1.25 seconds of silence. Check the duration
beside the guide in `cut-scenes.test.tsx`. Without review the price lookup
must stop locally. With review, verify the unchanged WAV at dispatch and
check that the provider body omits the warning and the director’s decision.

With `ARKE_FFMPEG` and `ARKE_FFPROBE` set or both tools on PATH, the same test
also files a six-second MP4 from the provider double. Check that the native
subtest ran. It reopens the world, checks the saved Take Score and cost, finds
the cut at three seconds and measures each tone in the audio sent to the local
recognizer. The recognizer double repeats the question in place of the reply
and then supplies the correct words. Neither result may edit the Cut.

With the same returned picture muted, try the right words six frames
early. There should be no dialogue switch. Match both measured readings
and switch once. Decode all 144 frames of the 1080p master. Compare each
voice’s timing and level with the Cut mix and check the quiet pause.
Check the guides on a fresh inspection, a one-frame delivery, Undo,
Redo and reloading. Remove the checks or change the movie bytes. Delivery must
stop and restoring the original voices must remain possible. The client
`topview-return.test.tsx` checks that restoration sends no replacement
clips and never retries on reconnect.

The same test models a single-shot return on a copy. Move its words
one second late. The preview and Cut should start at source frame 24.
Check the voice and picture together, one Undo and restoration. A cut
in the spare tail or a different final word offset must stop the move.
Trim the picture manually and verify restoration leaves the trim alone.

In `return-mapping.test.ts`, a reply comes 24 frames early with no head
handle. The opening pause drops from 91 to 67 frames and the next pause
grows from 54 to 78. Check the labels in `topview-return.test.tsx` and
verify that trying the mix changes no selection. In `topview-dialogue`,
order just the first shot. Starting at frame zero would cut off the last
six frames of speech. Starting at frame 12 leaves a 24-frame pause before
the unrequested reply. Starting at frame 24 restores all 36 frames.

Repeat the late and early cases in `topview-dialogue` with a saved Stage
choice on the picture clip. Verify the same choice through the slip,
Undo and master restoration. No command may place a new pinned shot.

Then try a single early line with no earlier footage. In
`topview-return.test.tsx`, cancel, review a different measurement and
confirm only the displayed change. In `topview-dialogue`, the line comes
six frames early. The following pause grows from 36 to 42. With a
three-second return and no spare tail, the same line six frames late
shortens that pause to 30. Check that the picture stays at frame zero
and Undo restores the original tracks. A seventh frame would clip
the final word and must keep the master. A normal
voice switch or stale confirmation must fail. Check the exact subtitle
boundary, a clipped word, Undo, altered timing at delivery and restoring
the master after a new measurement.

Repeat with only one spoken line and a silent reaction. In
`return-mapping.test.ts`, a one-second early entrance at 24 fps takes
24 frames from the opening pause and adds 24 to the closing pause.
In `topview-dialogue`, a three-second order covers half of a six-second
scene. Check the opening pause changes from 18 to 12 frames and the
closing pause from 90 to 96. Confirm, reload the saved timeline and
compare both intervals in Production Chat. Undo restores the master.

With two speakers, move the question six frames later and the reply six
frames earlier. Expect three comparisons in review and Production Chat.
The opening hold grows from 18 to 24 frames, the shared pause drops from
36 to 24 and the closing hold grows from 30 to 36. Count the shared pause
only once. Ordering just the reply keeps the preceding speaker in scope.
Check that a preview missing the closing hold cannot confirm the change.
An earlier saved edit must retain its voice choice and pass delivery checks.

In the same coordinator test, add room tone throughout the shot and enable
**Speech first**. Compare the audition and working plan. Returned words
at frames 24–59 should lower the bed at the existing look ahead, then
release it before the next line. Check music too. An isolated spot, held
level, joined voice region or disabled ducking must keep its own timing.
Check a short cue immediately before and after the line, both inside
and outside the look ahead and release. Only the latter pair can stay
clear of the change. Test the preview boundaries at both ends too.
The native check feeds a test tone through the export mixer. It compares
the level before, during and after the line within 0.1 dB.
Restore the master and check the original speech regions and clips.

Run coordinator `test/media/sound-fade-native.test.ts` with FFmpeg.
The long-block regression uses a 4,096-sample source at 48 kHz. With a
reply at 3 s and 80 ms look ahead, compare the background at 2.90 s
and 2.94 s and through the 400 ms release. Repeat on a faded clip
starting one picture frame later. Check the full four seconds survive
the limiter. Contracts `test/timeline-audio.test.ts` checks the same
graph with and without a fade.
For a confirmed pause change, reopen the timeline and compare the
first word in Take Score timing and Chat. Jump to its new Cut frame.
Check that Undo removes the change and that a stale word measurement
cannot stand in for confirmation after Redo.

In the same two-shot fixture, compare the bell and latch cues on the
question and reply with `get_scene_sound`. The recordings begin at
frames 12 and 84. Their first words are at 18 and 90. Confirm the
changed pauses, reopen and check that Direct and Chat now put the
cues at 24 and 84. Undo must restore 18 and 90. Renaming a cue must
invalidate the open comparison. Removing half of a shared pause must
withhold the confirmed cue positions. In the client, check the cue
in Direct, Sound and Sheet with `scene-score-direct.test.tsx` and
the confirmation and Cancel paths with `topview-return.test.tsx`.
Add a storyboard angle to the same beat without placing it on the Cut.
The reading should still span frames 48–107 with the latch at 54.
In `score-sound.test.ts`, only the new line should use rehearsal timing.
Repeat after confirming the shifted words in the coordinator fixture.
Direct and Chat must keep frames 24 and 84 in both linear scenes and
Flow. Approval must still ask for the missing picture. Break the shared
pause and check that neither cue can claim confirmed timing.

Check the linked room dip and box effect in that fixture. They should
follow the same two first words through reopen and Undo. The dip must
stay half a second long. In `scene-score-direct.test.tsx`, rewrite the
line, open the held effect and choose **Keep take time**. Check that the
write clears only the link and retains the original take time.
`score-sound.test.ts` checks the local dub prompt, a muted reading and
a dip too long for the scene. `productions/scene-score.test.ts` checks
that the first link raises the world schema and unlinking keeps it there.

For the delivery check, mute both the returned picture and the selected
Dialogue track. A one-frame master at frame 12 and a Production Chat
request must stop before encoding. The silent lead-in can still export.
Restore the track and start inside the line. The counting encoder should
run again. Client `exports.test.tsx` also covers a split, a one-sample
gap, a shifted source, replaced bytes and an unaffected episode. At 24 fps
keep a 0.51-second lead even though its cue shows frame 12. A muted return
on an upper Picture track alone must still report missing dialogue.
At 50% opacity the affected range starts at frame 27. At zero opacity
the same insert is invisible. Delete the opening shot without ripple and
check that the next line still starts at frame 84.

Restore Dialogue before making a sync decision. A master starting inside
the first line should stop at frame 13. Production Chat should stop at
frame 12 for the full Cut. Neither should call the encoder. Check the
same warning on a playable review copy and keep the other episode clear.
In `exports.test.tsx`, cover frames 12–59 with the hands still and mark
the passage deliberately off-screen. Keep Dialogue audible and the master
can export. Mute it and expect a missing recording at frame 12.

Reopen the two-voice fixture after marking the first passage for repair
and the second deliberately off-screen. With both muted segments on
Picture, export just frame 13. The encoder count must stay at zero.
Deliver the silent lead and one frame of the second line separately.
Expect two encoder calls. Client tests also reopen an exception, change
the decision and check the other episode and review copy.
In the same pass, source frames 12–59 require repair. A one-frame
cutaway from source frame 84 must remain clear. Try source frames
10–12 forward and 61–59 in reverse at half opacity. Only the last
frame of each excerpt should hold delivery.

The same subtest records and reopens a timed sync exception on the muted
pass. Check that replacing either the approved WAV or the returned video
blocks a decision. After reopening, each shot has its own decision and a
damaged history cannot uncover an older exception. The test supplies the
review choices. It cannot establish whether a person’s mouth matches a voice.

In client `topview-return.test.tsx`, change the scene under a speaking
passage. Check that Take diagnostics points to the same scene on the Cut
and keeps the watch unavailable. Remove the scene or supersede the
approval and verify that the recovery link disappears.

In that native test, place the returned segment on a separate audio track.
The scene check must identify Cut frames 12 through 59 and the coordinator
must refuse approval. Keep the saved version. Check the same overlap from
Production Chat and Export film. A range ending at frame 12 exclusive can
still export. Undo the extra clip and check the scene again.

Repeat with two identical lines on one shot. In `library.test.tsx`, locate
the first and place the second after it. In `dialogue-timing.test.ts`, check
adjacent blocks and an overlap with the next shot. In `topview-dialogue.test.ts`,
move one line without disturbing the other. Reopen the approved scene and
check for two timed cues and one guide. Changing either original file must
stop pricing before any permission is recorded.

Check a pre-lap in `library.test.tsx` and `topview-dialogue.test.ts`.
With two three-second drawings at 24 fps, enter `-0.25` on the reply.
Check Cut frame 66, Undo, reopen, Redo and approve. The second shot alone
must begin at sample 12,000 of the 48 kHz recording. Check an unapproved
one-sample overlap leaves the edit unchanged. In `delivery-scopes.test.ts`,
check both a gap and an episode boundary refuse the early start.

In the same suite, split the speaking picture at frames 24 and 48.
Keep all three pieces on Picture and compare the two readings in Read,
the sound board, the animatic and the Take timing. With
`ARKE_TEST_FFMPEG`, decode the split and unsplit exports at both
reaction cuts (72 and 66). Listen for one quiet breath at frames 70–73
and the same reply. A gap, copy, repeated source frame or change of
speed or direction must still give two placements.

For a mutually approved overlap, use **Review timing** on either line.
In `library.test.tsx`, move both lines six frames later. Check cancellation,
double submission, a missing reciprocal link, changed wording, a mix edit
and a collision on the second lane. In `topview-dialogue.test.ts`, move
both six frames earlier. At 48 kHz the starts shift by 12,000 samples
each. Check the one-sample overlap after reopening, Undo and Redo.
The picture cuts must stay in place.

For a priced retake, run coordinator `test/queue/dispatcher.test.ts` and
`test/productions/topview-dialogue.test.ts`. Simulate a failed save for
generation, conversion and a table read. Check that Activity can retry
filing, with one provider request and one ledger entry. A missing or
unreadable cost record must block retry until recovery. In the Episode 2
fixture, reject the wrong price and repeat the confirmed request. Reopen
and check the alternate and its cost. Check the words, choose it, then
replace the clip. Only a fresh approval may use the new reading at frames
12–65. The reply stays at 84–131. Both services are doubles.

For a replacement next to a fixed sound, run the whole-reading case in
`library.test.tsx` and the exact-end case in `dialogue-timing.test.ts`.
At 24 fps, a 48 kHz reading of 100,000 samples starting at frame 6 fits
before a bell at 56. A 100,001-sample reading still needs frame 56.
Only the exact fit can replace the original without moving the bell.

Check the reaction in `delivery-scopes.test.ts`. At 48 kHz, a guide starting
2.5 seconds into the recording starts at sample 120,000. The Take Score shows
the last included sample. Its prompt must name the same audio input as the
cue, including when two lines share one input. Earlier sealed scores keep
their original prompt. If a remake reports a change, review a new score.
Inspect the reaction alone. The request keeps the master and names
the partial line. Add the preceding shot and check that a full reading
enables the spoken option. Missing guides, overlapping lines and gaps
between selected shots should each explain which change would help.

In `character-dialog.test.tsx`, move between identical lines with
**Next unrecorded line**. Check that a recording on a second angle counts
once, that moving sends no request and that the old price and pending
upload prompt stay off the new line. The music video picker stays unchanged.
Use a simulated voice upload request in **Generate a line**. Check that
the permission prompt is inside the native character dialog and that
**Not now** has focus. Tab through both choices and press Escape. Focus
should return to **Generate** with the price unchanged and no new request.

In `delivery-scopes.test.ts`, check the profile and reverse separately.
Keep the same wardrobe and room references when a person turns away.
In `delivery-scopes.test.ts`, try two costumes using the same file.
Switch the second shot, leave the first alone, then inherit the same
choice from the scene. In `topview-dialogue.test.ts`, change only the
body reference after pricing. Expect one shared image, two roles and
refusal of the old approval before any spend or permission changes.
Repeat with a room plate and a shot view sharing one photo. Change
the plate ID after pricing. Check both bindings and the stale decision
in `topview-dialogue.test.ts`, the unused plate in `delivery-scopes.test.ts`
and the original and segment’s **Sent Take Score** in `topview-return.test.tsx`.
In the eight-episode case in `topview-dialogue.test.ts`, check that the
profile appears once in the reviewed prompt and in the provider body.
Match the five pictures and two recordings to the prepared bytes in
order. Check both room choices, the shared coat and the two lamp states.
In Take Score and Sent Take Score, open **Prop IDs** by keyboard for each
shot. Compare the look IDs and check that the likeness warning in Sent
still describes the original picture after changing the current cast.

In `topview-dialogue.test.ts`, review two overlapping performances, reopen
and build just the reaction. The first guide should keep its source shot
for permission checks. The prompt should name only the reaction and start
the excerpt at sample 72,000. Check **Recorded for** and **Plays over**
and the picture frames in `cut-scenes.test.tsx`. In the two-shot request,
Image2 supplies the second composition and the first face. Check both
time intervals and the sealed prompt after moving the earlier edit.
In `topview-return.test.tsx`, the original frame ranges must survive
removal of the live approval. Provider `topview.test.ts` refuses a playback
shot outside the take before reading the balance or uploading a file.

In the reaction alone, the composition has the same bytes as the first
speaker’s main photo. Expect a warning and zero price calls until the
director confirms that use. The provider body should still have one
picture and no extra face role. Replace the main photo at the same path.
The warning should clear and the old digest should fail before pricing
even though the provider body stays identical.

After replacing both active kit pictures, reopen the same reaction
with a composition filed as a character look, main photo candidate,
character sheet or older character tile. Keep the cast warning in each
case. Switch to a location view and verify that the stale permission
cannot trigger a price check.

For room references run the contracts tests `delivery-scopes`, `shot-views`
and `view-references`. Check both sides of the room, a replaced angle,
a change of location and the scene plate. The establishing view should
work before compilation. A labelled sheet alone cannot supply a room
picture for a video request. In `topview-dialogue.test.ts`, remove the
face image after inspection. Pricing must stop and identify the shot,
role and person without exposing a local path. Restoring the same bytes
must recover the same request. In `animatic-approval.test.ts`, check that
losing the retained drawing still blocks planning with the original on disk.

For continuity at a picture cut, run contracts `delivery-scopes` and
`before-shot` and client `cut-scenes`. Reverse two shots and compare the
named person and prop notes. Skip an intentional jump and a continuous
source. Trim one source frame and check the warning returns. From an
episode, verify the seek uses the film frame and opens the right shot.

#### Seek within an episode

Put a higher-numbered teaser before the credits in an episode. Use **Lay out**
and check that the whole Cut shows no order warning. Reorder the episode
while a placement is pending. Both **Lay out** and a single-scene chat
proposal must stop before the old ripple. Preview again and check the new
neighbours. Run the contracts `cut-scenes`, coordinator `editor-import` and
`production whole cut from chat` cases in `world-chat/actions.test.ts`.

On desktop, open an episode that starts partway through the Cut. With
**Animatic** on and no clip selected, open **Find a scene in this episode**.
Choose a later scene with the keyboard. Check the first picture and sound
against the same scene opened alone. **Play** should continue past the next
scene boundary. Confirm that an unplaced scene has no jump and that turning
off **Animatic** restores the ordinary inspector. The `cut-scenes` fixture
checks episode numbering, frame offsets, drawing selection and no edits.
In the same inspector, check **Next** and **Open scene** on a reordered
episode with missing and unplaced entries. Neither may assemble or approve
a scene. In `delivery-scopes`, check the progress row with a drawing,
missing footage, a watched final scene, an earlier ripple and a changed fade.

For Lay out again in Animatic, check the before and after frames for a
hand-placed recording and a changed shot. Cancel must send nothing. Keep
the dialog open across a shot edit and verify Apply disappears. Run client
`cut-scenes` and coordinator `editor-import` for these cases, stale replay,
one revision, exact Undo and the ordinary Cut action outside Animatic.
Also try a project with placements in `cut.json` and no `timeline.json`.
Apply the reviewed layout once. Undo must restore the original picture
and keep the migrated audio tracks.

For first layout with reads, run contracts and client `cut-scenes` and
coordinator `audio/performances`. Check a one-sample overrun, a longer
directed hold, existing dialogue, changed words, a damaged recording,
restoration, reopening, duplicate application and Undo. An accepted movie
on the spoken shot must be muted and the selected reading must play once.
Mark the only Dialogue track temporary before laying out the scene.
Verify the read lands on a separate track and one Undo restores both
the original tracks and the temporary mark.

Check the scene notice at desktop width and the inspector at 860 px.
At 390 px, open **Details** on an empty Cut with Animatic on. Check the
scene name in the review, cancel and reopen. Apply once and check that the
phone still edits the whole film. Without Animatic the action stays hidden.

For a shared shot, select the reply first and reverse the coverage list.
Check screenplay order, the frame after a partial final sample, the
later scene’s new start and Cancel. Contracts `dialogue-timing` compares
an exact fit with a one-sample collision. Coordinator `topview-dialogue`
reopens the layout, approves the scene and inspects two separate cues
that share one guide. This test makes no provider call.

For Stage playback, run `delivery-scopes` and `staging` in contracts,
`stage-playblast` in coordinator and `cut-scenes` in client. File a playblast
for an unfilmed shot without a drawing. Check the **Blockout** label in
**Animatic** from the scene and episode. Seek into the shot and listen for
the existing mix. Turn the switch off and check the export gap. Move a
camera key and confirm that the old movie disappears. Restore it and check
that selecting a drawing takes precedence. Select the clip and use **Animatic
picture → Blockout**. Check that only this clip changes. **Edit Stage** should
open its shot. Reopen the Cut, undo the choice and redo it. Check the saved
approval before and after the change. Coordinator `animatic-approval` covers
stale choices, a missing movie, retained pictures and history after reopening.
Clear the drawing and replace the chosen movie. In **Take Score timing**, use
**Select Picture clip** beside the gap. Check the first missing frame and
the inspector’s **Edit Stage** link. The gap should remain until you choose
**Use new blockout**. Reopen the Cut and undo back to the gap.
A blockout can replace its shot’s composition image only as an explicitly
selected camera clip. Check the [two request modes](film-route-qualification.md#what-the-evidence-supports)
separately.

#### Reject speech in a separated effect

Run client `cut-scenes.test.tsx` and coordinator `animatic-approval.test.ts`.
Listen to a separated effect twice on the Cut. One audition should cover
both uses. Reject a voice in the effect, mute its track and check the room
recording alone. Skip ahead, mute during playback and replace the file
after listening. None of these passes may authorize the changed sound.
Check an effect that overlaps just one frame, an earlier effect ending
on the cut and a separate dialogue stem. Reopen and compare the retained
bytes for both accepted sounds.

#### Keep a drawing available for the next take

From `packages/coordinator`, run
`node --import tsx --test test/productions/animatic-approval.test.ts`.
After a silent return replaces a drawing, reopen the Cut and compare the
entire inspected request with the first one. The playback path should now
point to the take. The composition input should still point to the retained
drawing. Check an extra cut, a changed file, a trim, a mix edit and Undo.

In the client’s `topview-return.test.tsx`, approve three existing clips
and one drawing. Repeat with a silent Stage movie. Replace the reference
with its measured return. The same Take Score should remain available.
Change a neighbouring clip’s hash or
trim the new footage by one frame. Each change must stop the comparison.
For joined shots, step from return frame 49 to 50. The second shot starts
at scene frame 120 and Stage frame zero. Check the next frame, the tail
and a changed reference hash.

#### Check who is visible during a line

Start with a question and a reply on separate shots. In **Score → Read →
Shot coverage**, choose **Link another shot** under the question. Pick
the reply shot and cancel, then repeat and confirm. Reopen and check
that the reply keeps its own words. The previous animatic approval
should no longer permit ordering. Review the new coverage and check the
exact Take Score. The coordinator case in `topview-dialogue.test.ts`
cuts at frame 72. Its question spans frames 36–83 and its reply spans
78–125. Check both audio files, two cues and the unchanged timeline.

Link a line to two shots. Place the speaker in Stage in the first.
In the reverse angle, mention the speaker in the description and confirm
a composition showing only the listener. **Score → Read → Shot coverage**
should show the line once and identify the speaker as on screen, then
off screen. Check the reverse angle in **Direction**. Change the words
and check that both links need review before the labels return. Run
`scene-score.test.tsx` and `shot-direction.test.tsx` in the client.

Remove the speaker from a line containing a character mention. Leave
one shot current and one stale. In **Shot coverage**, choose a speaker
and cancel, then save. Check for one versioned command, the original
mention and both previous citation digests. A refusal keeps the choice.
Ambiguous links and a line with surrounding spaces must prevent a write.
Run the manual beat line cases in `scene-commands.test.ts` as well.

Start a film or episode scene with no shots. Choose **Write screenplay**
in Read. Add an action and two identical replies. Reopen the scene.
Check line order, distinct IDs, no shot links and the unchanged Cut.
With saved shots, choose **Link a shot later**. A different addition of
the same words must leave your draft visible. Repeat with a storyboard
whose only spoken line is in a shot. Verify that starting a screenplay
cannot hide it.

Give two speakers identical words. Remove the second line’s link. In
a film or episode, choose its speaker before assigning a picture. Edit
the words, close and reopen coverage, save and reload. Verify the same
block ID, no new link and unchanged shots. Repeat with an action and
with the second part of a split. A stale save, repeated ID or newly
linked block must refuse the edit without writing.

Try linking the shot first. Repeat with two citations on one shot.
In **Shot coverage**, select the shot and verify no write until
confirmation. Check that only the second
line gets a current link, choose its missing speaker and reopen the scene.
Check that a selected reading stays on its shot and that a shot with
its own voiceover stays available to play. Run `score-sound.test.ts` in
contracts, `scene-score.test.tsx` in the client and
`productions/scene-commands.test.ts` in the coordinator.

In the Saltlight fixture, give the scene a new screenplay action. Keep
the voiceover on shot 12 and dialogue on shot 14. Check that only 13
and 15 are offered for the action and for a new line. Try to link the
action to 12 or 14 through a scene command. Preview and save should
refuse it without a write. Link 13, reopen and check that both original
readings still resolve. The test uses shot IDs `sh_12` through `sh_15`.

#### Rewrite a linked line

In a disposable scene, link the same dialogue to two shots. In **Read**
open **Shot coverage → Edit dialogue**. Open the slash menu, dismiss it
and check keyboard undo and redo. Type a sentence, pause, replace it
and press **Save words** immediately. Check that the last sentence lands
once, even if the editor still has focus. Both shots need review. Repeat
with an action containing an @handle. The previous recordings should
still be available.

In `scene-score.test.tsx`, check closing and reopening coverage, refusal,
a changed scene version and discard. In the desktop app, leave the scene
with unsaved words. Reopen it in the same window. Check another world
with the same scene ID and verify that it has no draft. Check that raw
HTML opens as source. Run `editor-commit.test.ts`, `editor-rich-mode.test.ts`
and `editor-slash-commands.test.ts` with the scene tests.

#### Review a turn in the Score

Give two beats a shared shot and record a turn on the second. Open
**Shot coverage**, then **Animatic → Take Score timing**. Check that
**Direct beat** opens the second beat and that the shot button seeks on
the film clock. Link a second shot to the turn alone and leave it off the
Cut. Only the animatic should still suggest a shot. Place it and check
again. Neither suggestion should prevent approval. Run
`test/scene-findings.test.ts` in contracts and `test/scene-score.test.tsx`
and `test/cut-scenes.test.tsx` in the client.

In an adapted scene, mark an inner passage **Show** and use its name
in a line. Check the suggestion in Read with **Shot coverage** on and
in Animatic. Link an earlier action naming the passage to an earlier
shot. Move that shot after the line on the Cut alone. Only Animatic
should prompt again. A different unit or unapproved verdict should
give no suggestion. Check that seeking sends no command.

#### Find a held frame after animatic approval

In contracts `test/delivery-scopes.test.ts`, check that a one-frame shortfall
in the second episode points to the same Cut frame whether the source runs
out or the filed segment stops early. Play the piece at double speed and
then in reverse. The hold should move to the start. In client
`test/cut-scenes.test.tsx`, seek to the first held frame and verify that
neither seeking nor displaying **Measure media** sends a command.

#### Confirm the finished scene

In client `test/cut-scenes.test.tsx`, let the clock finish with a stalled
decoder. Confirmation must stay disabled. Jump to shot 12 at Cut frame
420. Then play every picture with no audio context and check the
one-frame latch at 564. Neither jump saves a review. Play all the working shots,
then confirm once. Only that last step should send a decision. In
contracts `test/delivery-scopes.test.ts`, ripple the preceding episode,
then change a visible fade, the mix or the measured source. Only the
unchanged scene keeps its review.

Place a line entirely outside each edge of the scene. Test with silence,
with room tone that holds its level and with room tone that ducks under
speech. Only the last mix should need fresh review. Move one frame of
the line inside the scene and check it as dialogue in every mix.

Run `node --import tsx --test test/productions/animatic-approval.test.ts`
from `packages/coordinator`. Check an exact return against the saved
drawing, replace the file before confirmation, restore it and retry twice.
Reopen the world and check for one final review, the original approval and
the same timeline revision. A trim should make the review unavailable.

#### Find dialogue that prevents approval

Open **Animatic → Take Score timing** for a scene after the opening scene.
Check the provisional drawing and blockout labels. **Edit Stage** should
open that shot. Replace one picture with a segment of a longer take and
check **Watch in Takes** selects that segment without changing the Cut.
With a combined recording on Dialogue and no linked spoken lines, check the
reported interval. **Go to scene frame** seeks to that point in the film.
For a line without a chosen reading, **Open shot** should select the shot in
Storyboard. No action should move a clip, create an approval or start a job.

Put the guide and an earlier scene’s dialogue on the same track. In
**Take Score timing**, check **Set aside as guide** at desktop and phone
widths. Cancel, then check that another edit dismisses a pending
confirmation. Choose **Move to muted track**. Play both scenes. The
earlier clip should still play and the guide should be silent. Reopen
and Undo once to recover the original placement. Repeat with the guide
crossing a scene boundary. The shortcut should be absent.

Run `node --import tsx --test test/cut-scenes.test.tsx` from `packages/client`.
The contracts delivery scope fixture also checks both occurrences of a repeated
reading and an unmeasured source that extends one sample into the next frame.
In **Suggested takes**, try short excerpts from two distinct readings lasting
24 and 22 seconds. Expect separate takes and a warning if you select both.
Repeat with 24 and 21 seconds, then with two excerpts of the same 24-second
recording. Both combinations fit. Check that a single 46-second guide leaves
its shot available with a warning. These checks require no upload.

In the same fixtures, measure a matched WAV and seek to its spoken frames.
Trim only the room before and after speech, then trim one spoken sample
from each end in turn. Only the latter trims should flag partial speech.
In `cut-scenes`, keep **Measure dialogue pauses** closed. A cue starting
at frame 432 and lasting 35 frames should link a missing ending to 466.
**Review cue** still starts at 432. Restore the source range and check
that the warning clears. In `topview-dialogue`, trim both ends of the
first line and compare Production Chat’s `speech-trim` row with the two
Cut frames. A single remaining frame should have just one jump.
Check overlapping voices in `topview-dialogue`. No pause should appear
between them and measurement alone must leave the approval digest intact.

For a placed reading, test a missing transcript, silence, a dropped word, a
repeated line, a spoken direction and an incorrect name. In `cut-scenes`, a
blank reason cannot authorize an exception. In `topview-dialogue`, change
the audio during local transcription and check that the result is refused.
Restore the file, record an exception for the name and reopen the world.
Verify that the Take Score uses the screenplay words. The transcript and
review note stay out of the request. The fixture uses a transcriber double.

Give a speaker two identical lines with an action between them. Link
only the first. At 1,360 and 390 pixels, open **Take Score timing**
before the last picture arrives and again afterwards. Check that only
the linked line can be recorded. Choose **Open dialogue 2 in Read**.
Check focus on the second occurrence and verify that opening coverage
writes nothing. Link a shot, return to the Cut and check the new
recording choice. Run `delivery-scopes`, `cut-scenes` and `scene-score`.

#### Keep one line from a guide

In `cut-scenes`, open the second occurrence of the same words at 1360
and 390 pixels. Use **Record a line → From guide**. Pause at 3.5 seconds
and set the end to 5.5. With half a second trimmed from the start, expect
source seconds 4–6 for the second block. Changing the Cut before saving
must invalidate the choice. Closing the dialog should stop the preview.

Run `topview-dialogue` with the native media tools. The Episode 2 fixture
uses two tones in one FLAC and a transcriber double. Check all 96,000
decoded samples, the source hash and the range. Reopen and retry the
same request. Expect one new reading, no new permissions and no change
to the Cut, selection or cast. Try changing the range on the retry and
unmuting the guide during transcription. Both saves should fail.

For **Keep voice recordings local**, run the case named `keeps both
recordings local` in that suite. Check that the provider double gets
only picture bytes and the prompt still gives the timed words. Reusing
the guided quote must fail. Check both sync intervals, reopen and try
removing a master or doubling it with the return. In client
`cut-scenes.test.tsx`, changing the option clears the price and voice
permissions while picture review still applies.

#### Find a missing picture

In a copied film, leave two shots without pictures in a scene after the opening
scene. Keep sound under a three-second gap. In the Cut, enable **Animatic** and
open **Take Score timing**. Both shots should show their frame ranges in the
film. **Go to shot** seeks to the start of the gap. On desktop and phone,
choose **Draw shot** beside the second gap. Check its number and type the
blocking. Expect no quote until **Review prompt and price**. With a provider
double, check for one pencil quote for that shot and cancel. Both gaps,
the playhead and the mix should remain. **Open shot** still opens the shot
editor. Supply a drawing and return to the scene. Only the remaining gap
should be listed. Verify the sound still plays at the same time and approval
stays unavailable until the gaps are resolved.

In a partially placed scene, add a shot to the storyboard and leave
one empty frame between existing clips. Also remove one drawing.
In **Take Score timing**, check for all three findings. Only the two
timed gaps have seek controls. Check the shot ID and frame interval
separately in Production Chat. Mark an audible track temporary and
check its clip times in both views. Choose **Review scene layout**, check
the proposed changes and cancel. The saved Cut should be identical.
Repeat from **Details** at 390 px. See `cut-scenes.test.tsx` and
`delivery-scopes.test.ts` for the one-frame case. Let a reading cross
that empty frame. Preview and export should stop. The frame and
layout review must remain reachable without offering approval or
generation.

From `packages/coordinator`, run
`node --import tsx --test --test-name-pattern="three-second picture repair|reports every missing scene" test/productions/topview-dialogue.test.ts ../contracts/test/delivery-scopes.test.ts`.
In Episode 2, scene 5, check both readings during the gap. Replacing the
drawing changes one picture and requires a new approval. Reopen and check
the retained drawing and both guides. The legacy case shares a shot ID
with a scene outside the Cut. Only that shot should report a conflict.

#### Move the picture cut under a line

Open **Animatic → Take Score timing → Move a picture cut** in the practice
scene. Move the start of shot 2 from scene frame 72 to 66. Listen across
the edit. The first line should still end at 108, the next shot should
start at 120 and the scene should end at 228. Undo once to restore both
shots. Try an earlier start on a movie with no spare frames and verify
that **Move cut** stays disabled. See `cut-scenes.test.tsx` for a scene
with a film offset and `delivery-scopes.test.ts` for both edit directions.

Repeat with a selected recording on the incoming picture. The Cut warns
before creating a pre-lap. In `topview-dialogue.test.ts`, move frame 72
to 90, then 66. Compare the entire audio plan at each edit, reopen, Undo
and Redo, including a start one sample beyond a frame. With a silent first
shot and a 0.1-second lead-in, move the cut to frame 25. Ignore rounding
noise at 3.1 seconds but reject a one-sample change. The same batch
through the suggestion path must leave the edit untouched.

#### Choose shots for a take

In the offline supper scene, play **Animatic** to the end. At 390 px,
clear any clip selection and open **Details**. Check that the final
scene is available and the clock stays at the end.
Open **Take Score timing**. Use the arrow keys in **Suggested takes**
to choose shots 3 and 4. Check 108 frames,
a five-second request and a 12-frame trim. Select a different shot manually
and return to a suggestion. No edit or quote should be sent. Run the client
tests above with `test/cut-layout.test.tsx` for the phone sheet.

Put existing footage between a drawing and a Stage shot. The Cut and
Production Chat should suggest the two shots separately. Include the
footage by hand to check the full timing and sound without a provider
duration or **Build Take Score**. On an edit made entirely of footage,
check **Watch in Takes** and final review. Then place a verified return
over an approved drawing and check that a retake still uses that drawing.

On the saved edit, give one ordinary muted shot its own drawing.
Keep a nonzero take trim and a separate dialogue track. At desktop
and phone widths, select the shot in **Take Score timing**, review
the drawing and cancel with the keyboard. Check that nothing changed.
Confirm **Rehearse with drawing** and check the suggestion, the same
Cut frames, fades and sound. Reopen, Undo and check the original trim.
Redo should recover the drawing. Try changing the trim, replacing the
drawing bytes or removing the movie before confirming. Each should
leave the selection untouched. Keep a take used by the next shot’s
opening frame selected until that link is resolved.

Repeat with two neighbouring muted shots and separate drawings.
In `cut-scenes.test.tsx`, review both frame ranges, cancel, then change
the selection during review. Confirming the new review should send one
command batch. In `animatic-approval.test.ts`, change the second movie
before confirmation and again before Redo. Both failures must preserve
both takes. Restore the file, apply, reopen and check that one Undo
restores both original trims. For the longer desktop rehearsal, use
a disposable scene with 29 muted shots across 2,651 frames and two
measured readings. Check that all 29 thumbnails load at both 1,440
and 390 pixels. Cancel by keyboard, then confirm, Undo, Redo and Undo.
Reopen and compare the original selections, trims, tracks and readings.

In the offline client tests, `topview-return.test.tsx` checks replaced bytes
at the same path, reordered pictures, a changed voice guide and quote expiry.
`cut-scenes.test.tsx` refreshes the price below the published rate. Check that
the raw estimate and balance changes appear, the account identifier stays
private and the priced action requires fresh consent even at the same budget.

In the same Cut fixture, disconnect the bridge during a price check and
again after approval. Ignore the late price. Verify one approval, no retry
and an uncertain outcome until a matching queue entry arrives. A job for
another production or quote cannot confirm it.

#### Compare a muted return with the approved mix

In `packages/client` run
`node --import tsx --test test/plan-audio.test.tsx test/topview-return.test.tsx`.

At 24 fps, start a one-frame effect a quarter second in. At 30 display
updates per second, only update 8 falls inside the cue. Check that a
successful start counts before update 9. Refuse playback, pause, mute,
seek, delay readiness and move the source out of sync. None of those
attempts should count.

Open a current measured pass with approved Dialogue in Take diagnostics.
Use the keyboard to jump to a passage and **Watch with master**. Pause,
seek or mute the master and confirm no decision is offered. Finish a clean
watch and record an exception with a reason. Reopen it and confirm a new
watch is needed. Repeat on a narrow screen and with the retained WAV
unavailable. Delay the WAV response. The picture should wait at the start
of the passage. **Cancel watch** must keep it paused when the WAV arrives.

Mark the second shot **Needs repair**. Jump to its own slot preview and
retake control. Check that neither starts a job or applies an edit. Open
the passage for a cutaway and verify the selected clip and playhead at
the same scene frame after moving an earlier scene.

For a voice continuing over a reaction shot, follow **Review reading
timing on the Cut**. In both the desktop Library and the narrow drawer,
check focus on **Review timing** for the original speaker. At 24 fps,
add 0.125 seconds to the lead-in and check the three-frame change.
Cancel and check the edit, sync hold and charge are unchanged. Reopen
the sync review and retry both old links. Neither should select a clip
or reading. Replace the master or place it twice and check the timing
link disappears. See `topview-return.test.tsx` and `library.test.tsx`.
In `return-mapping.test.ts`, a lead-in of 0.15 seconds at 24 fps starts
partway through frame 3 even though the editor shows the clip at frame 4.
The shortcut and the first timing message must both use frame 3.
At 390 px in Electron, let the Cut update, then press Enter without
refocusing. The lead-in must open for the same line. See
`library-closed.test.tsx` for the phone drawer regression.

Keep a muted two-shot return on Picture and move the first reading three
frames later. Approve the revised animatic and reopen it. In **Take
diagnostics**, check that **Watch with master** plays the new placement.
The original decisions stay in history. Each unreviewed passage must
hold delivery at its first audible frame. Repeat with six frames trimmed
from the start of the movie. The source frames advance by six and the
Cut frames stay put. Slow the first shot to half speed or reverse it
and approve again. Check the actual source range, the delivery hold
and the second shot’s independent sync decision. See both local master
cases in the coordinator’s `topview-dialogue.test.ts`.

Start inside a retained line, pause for buffering, then resume one frame later.
Try a manual in-point with a silent file. At a gap in the scene, check the last
included source frame. On a return with sound, pause and listen to the file
alone. Check that no edit or review command was sent.

Open Take diagnostics on a single returned shot that still offers a
higher-resolution request. Start playback at frame 12. Selecting the
playing take must leave one return player at that position. Check that
the approved voice advances with the picture and pausing stops both.
The `topview-return` regression repeats the parent render on Play.

For **Try return dialogue in mix**, check `topview-return` and `plan-audio`.
A crossing line plays once and room tone keeps its offset. A skipped shot,
incomplete or repeated words, an uncertain transcript, a duplicate guide
on another track or a changed guide must withhold the comparison.
Move the scanned cut and the spoken interval four frames later. The
preview starts at source frame 4 with scene frame 24. Pausing returns
to scene frame 28. Remove one required handle frame, change the cut or
move just the end of a line and check that the slip is no longer offered.

In `topview-return`, try a reply 24 frames early after a skipped reaction.
**Compare first word with master** and **Try slot dialogue in mix** should
start source frame 26 at scene frame 120. The first word at source frame
44 lands on scene frame 138. At 48 kHz the movie voice begins reading at
sample 76,000 and the bed at 240,000. Playback stops after frame 108.
Remove one head frame, overlap the previous line or change the guide
and verify that the slot audition is unavailable. Check that the preview
sends no commands.

In the native `topview-dialogue` fixture, decode both dialogue windows
with FFmpeg and check the two distinct tones and the quiet interval
between them.

#### Apply a proposed picture cut

With FFmpeg and FFprobe available, run
`node --import tsx --test test/productions/return-conform.test.ts test/productions/timeline-selection.test.ts`
in `packages/coordinator`. Run both offline cases. One return cuts on
the approved frame and the other cuts six frames early. For the match,
choose **Play shots together**, pause and double-click **Use all shots
muted**. Expect a single request. Check that a request for the first
shot alone cannot reuse the group digest. In contracts
`return-mapping.test.ts`, check a missing frame, a gap between shots,
an extra cut and an unfiled tail. Keep picture fades on a matching
pair. Refuse even a one-frame slip or a moved cut on the faded shot.
In `animatic-approval.test.ts`, check both fades on the selected
Stage clip after placement, reopen and restoration.
The following shot uses a Stage movie without a drawing. Both the full
pass and the single segment must leave that shot’s selection absent.
Run `test/takes/takes.test.ts` for ordinary acceptance with a chained frame.

Keep both picture fades while the room level follows a confirmed pause.
In `dialogue-return.ts`, the original line spans 0.5–2.5 seconds. With
80 ms look ahead and 400 ms release, a steady room clip covering
0.42–2.9 seconds can follow the new words. Cut one frame or one sample
from either edge and check that the offer disappears. Decode the bed
from frames 10–74 at 24 fps. Check silence outside it, full level at
0.65 seconds, the dip at 1.25 and recovery at 3. Undo and restore the
master separately. Both should keep the original room clip.

In `topview-return.test.tsx`, end the room recording during the second
line’s release. The first dip follows the question. The reply keeps the
original dip. Choose **First word** to see source frame 88 without
sending an edit or a review. Restore the full clip and check that the
warning and the jump disappear.

Check the two filed segments, original room track, unchanged scene length
and one Undo after reopening. Changing either the returned MP4 or the retained
room track must leave the Cut alone. In the client test above, compare first,
pause and double-click **Use proposed cuts muted**. Expect one editor request.
Undo, then **Preview slot** on the reaction. Move the source three frames
earlier and choose **Use slot muted**. Check the first drawing, both cut
positions and room track after reopen. A changed in point with the old
digest must fail. A manual slip across even one frame of dialogue stays in preview.

In `return-mapping.test.ts`, move both edges of the middle picture and
check a lead-in one sample beyond a frame boundary. Refuse an ordinary
roll, a suggestion and a previously moved reading. In the native three-shot
`topview-dialogue.test.ts` case, compare cuts at 72 and 144 with the
measured 66 and 150. Try the checked voices, restore, then use the masters.
Reopen, Undo and Redo. Compare all 216 exported frames and both decoded
channels against the test patterns and original mix.

In the late exchange in `topview-dialogue.test.ts`, order 138 frames
with six spare. Check the cut at 78 and both readings six frames late.
Play source frames 6–143 with the original cut at scene frame 72.
Repeat with the reply two frames shorter. The last word now ends
on frame 111 instead of 113. Check that ordinary placement fails,
then confirm the closing pause changing from 24 to 26 frames.
Reopen, Undo, Redo and switch between both voice choices. An older
segment ending at frame 138 cannot supply the final six frames.
Repeat with the reply only three frames late in the movie. Keep
the six-frame trim and the picture cut at scene frame 72. Check the
reply at 87 instead of 90, the shared pause at 33 instead of 36 and
the closing pause at 27 instead of 24. Require a director decision.
In `topview-return.test.tsx`, check the room stays on the scene clock
while its dip follows the trimmed reply. With no verified picture
trim, different voice offsets cannot supply one.

For the three-shot case, order 210 frames with six spare and both
readings six frames late. With cuts at 75 and 144, the first cut
moves from 72 to 69. Repeat with cuts at 69 and 144. The first cut
now moves from 72 to 63. Both readings must stay on cue and the last
cut at 138. Reject automatic placement and a final segment ending
at 210. Shorten the reply by two frames and check the longer closing
pause needs confirmation. Place the original group, reopen, Undo and Redo. Decode all
210 frames against movie frames 6–215 and check both audio channels.

Repeat the 69 and 144 case with both readings three frames late.
Expect cuts at 66 and 141. Decode frames 3–212. With both voices
on time, expect cuts at 69 and 144 and frames 0–209. The 210-frame
scene and its neighbours must keep their outside edges in both cases.
Recheck a saved six-frame trim with new word timings and verify the
picture still uses the saved edit.

Keep the approved cuts at 72 and 138. File a 216-frame movie against
the 210-frame order with six spare frames. On-time speech must leave both
cuts alone. With both voices three frames late, expect cuts at 69 and
135 and source frames 3–212. With camera cuts at 69 and 141 and speech
six frames late, expect cuts at 63 and 135 and frames 6–215. Check every
decoded picture and both channels. Require review for each moved cut.
An old final segment ending at frame 210 must never supply the spare
frames, even if the original movie runs longer.

With both voices three frames late, try an early first cut at 69 with
the last cut at 138. Then try cuts at 72 and 135. In both cases the
filed segment must reach 216. Check source frames 3–212, with scene
cuts at 66 and 135 in the first case and 69 and 132 in the second.
In the monitor, seek to each proposed cut and the first spoken word.
Reopening must keep the same source frames.

For automatic placement, order two shots with six spare frames and
enable **Put this take on the working Cut if all checks pass**. When
the picture cut and both lines are on time, wait for the visual checks,
then verify one edit starting at frame 0. Undo and repeat the checks.
The drawings must stay in place.

`return-mapping.test.ts` checks both directions of the interior move,
short coverage, a missing tail frame, fractional cuts and extra cuts.
In the monitor, compare the approved drawing, proposed shot and saved
picture at the same frame for an early, on-time and late first cut.
Only the guide jump follows the trim.

In `topview-return.test.tsx`, check **Timing before trims** while
previewing a correction. An uncertain transcript must leave the cut
comparison intact. An extra cut must leave the word comparison intact.
For the one-second early reply, mark source frame 44. The adjusted
master matches at 44 and **Before trim** still shows 68, 24 frames early.

Repeat with **Keep voice recordings local** or an uncertain returned
word. **Play shots together** must start on source frame 6. Pause and
choose **Use all shots muted**. The two original masters still start at
scene frames 12 and 84. Reject a review for the old source frames.
Check that delivery waits for both new passages, 18–65 and 90–137,
and that missing or doubled dialogue still blocks it after reopen.

In the single-reply test in `topview-dialogue.test.ts`, file a 72-frame
movie for a 66-frame shot. The first word is six frames late and the
reading is two frames shorter. The master stays on its original cue.
Check the muted picture uses frames 6–71. The review must cover source
frames 18–65. Refuse the old review, a manual trim, an uncertain word
and a shift of seven frames. Undo, Redo and reopen with one charge.

In the native `topview-dialogue.test.ts` reaction test, the movie cuts
at frame 48 instead of 72. Its reply starts 24 frames early. The
first shot keeps its drawing and master. Check that **Compare first word
with master** and **Try slot dialogue in mix** play frames 48–119.
**Use this shot and checked dialogue** must send one request for those
frames. Changing the in-point or shot invalidates the request.

After reopen, the reply reads the movie at 2.5 seconds and plays at
3.5 seconds. Restore the master and check for a new sync review at
Cut frame 84, covering source frames 60–107. Reject the combined edit,
redo it and reopen. Check the single citation, unchanged cost, 72 decoded
picture frames and the audio against the mix across both pauses.

For an on-time question and an early reply, try just the question at
source frame zero. Changing its measured start after preview must block
placement. With the original measurement, reopen and check that only the
question uses the returned picture and dialogue. Keep the reply on its
original picture and master. Then use **Preview slot** and **Use slot
muted** for the reply. Keep both audio sources unchanged. In **Review
sync with the master**, only the reply should need review. The question
should offer an optional comparison. Shorten the last word of the
returned reply by one frame. Delivery should still ask
for sync review at frame 84. Shortening the retained question instead
must invalidate its voice. Restore the reply, check the question still
uses the movie and restore it separately.

In `topview-return.test.tsx` also audition an on-time second shot.
Check that a master-only order does not offer that audition.

In `return-conform.test.ts`, reject one segment with a citation and
restore both shots across two mix edits. Verify the old selections, cut
and one new review after reopen. Redo must preserve that feedback.
A stale timeline, unrelated sheet or repeat must change nothing. In client
`topview-return.test.tsx`, cancel the preview, disconnect and reconnect,
then confirm. Check for one host command covering both changes. A refusal
must leave the note available. Also try **Reject and keep picture**.
Use Enter at compact and desktop widths with unavailable portraits and
check that every cited sheet and frame range remains readable.

For the earlier independent return in `topview-dialogue.test.ts`, place
the question and reply from separate orders with their checked voices.
Reopen and reject the question. Check the original drawing and master,
the unchanged reply, both charges and one rejection after Redo. Repeat
with a mismatched clip, a changed trim and a missing order. Each must
stop the shortcut. In `topview-return.test.tsx`, check that a shared
picture prevents restoration even when neither selection needs a trim.
For separate orders, check that the review lists only the shots to
restore and explains which takes stay on the Cut.

In `topview-dialogue.test.ts`, review two independent checked returns,
then change ducking and the limiter. The prior confirmation must fail.
Compare the episode step, Production Chat and draft receipt. Check that
the new viewing survives reopen without making another order available.
Repeat with a changed trim, take voice offset, reading level or approval.
Each must still stop final review.

In the desktop Cut, open **Animatic → Take Score timing**. On a narrow
screen open **Details** first. Compare **Sound changes since approval**,
cancel a viewing, then play the whole scene. Confirm the new mix and
reopen. Check the original approval, footage, readings and charges.

In `topview-dialogue.test.ts`, place a complete return with its checked
dialogue in one revision. Compare its slots and audio with the verified
two-step edit. Reopen, undo and redo. Try the measured reaction with a
shorter pause. Missing word checks, a stale digest or an unconfirmed
pause must leave the pictures and masters alone. In Take diagnostics,
listen with **Try return dialogue in mix**, cancel a pause review and
check that neither the timeline nor the selections changed.

Keep both first words on time. In the same reaction test, the reply’s
last spoken frame moves from 113 to 111. Confirm the 32-frame closing
pause and compare Take Score timing with Production Chat after reopen.
One Undo must restore both drawings and master readings. When the
question ends on frame 55 instead of 53, **Go to Cut frame** should
seek to 55 on the reaction that started at 54. Hold an ending outside
the recording.

In the same test, let the reply arrive 24 frames early in a longer
segment. Preview just the reply from source frame 48. Shorten its last
word by two frames and leave the question on its original drawing and
recording. Reject the old comparison. The first word should land at
90, the last at 111. Check the pauses before and after the reply
(36 and 32 frames), then confirm. One Undo should restore both the
reply’s picture and its master. In `topview-return.test.tsx`, cancel
and reopen the single-shot comparison before confirming.

Move the question six frames later and the reply six frames earlier.
Shorten the reply by another two frames. Check the opening, shared
and closing pauses once each (24, 24 and 38 frames). The reply moves
from frames 90–113 to 84–105. Seek to both ends, check that the cue
follows frame 84 and listen across the dip. Remeasure with the same
first word and a different ending. The old confirmation must fail.

For a single shot with 24 spare frames, move the question one second
later at 24 fps and lengthen its final word by one frame. Try the
return from source frame 24. The opening pause should still be 18
frames and the gap before the reply should fall from 36 to 35. Check
Cancel, the explicit picture and dialogue decision, Undo and a changed
measurement before delivery. Repeat with a pinned Stage picture.

In the measured reaction case in `topview-dialogue.test.ts`, switch
to the returned voices, back to the masters and again to the return.
After each change, check that the restoration preview lists only the
voices it would change. Reject once and reopen. Expect one new revision
and one citation. Redo the picture, then the three dialogue choices.
The mix and charge stay put. In `topview-return.test.tsx`, shorten
the picture and lengthen it again by the same frame. Both edits must
stay protected even though the final frames match.

In coordinator `animatic-approval.test.ts`, choose Stage, clear the drawing
and file a measured return. Change the blockout bytes before applying.
Expect no switch. Restore the file, place the return muted, reopen and
restore the previous picture. Verify the exact clip, cleared drawing,
original approval, recorded cost and single queued job.

#### Optional Topview check outside CI

1. In Settings → Providers → Topview, enter the account owner's UID and API key
   together as `UID:API_KEY`. Use Test with their permission. It reads the API balance.
2. Use a copied world and cleared media. Approve a short animatic and inspect one
   Take Score. Confirm media and likeness rights, including a basis for all
   complete voice guides. Check live price and balance. This transmits task settings only.
   Compare against the API wallet. Verify expiry disables approval. Stop here for
   a no-spend check. Never include credentials or signed addresses in evidence.
3. **Paid, separate explicit approval required.** Only the director may authorize
   the displayed media, destination and spend. Enter the plan's USD cost per credit
   for ledger conversion. Topview provides an estimate without a price reservation.
   If a hard ceiling is required, stop. Never use live footage to test an uncertain retry.
4. After that approval, compare a single task ID, reported credits, downloaded candidate
   and unchanged Cut. Check the job's approval and reference order. Verify the actor's
   voice against the master before claiming voice matching. Check the provider account
   directly if the outcome is unknown. There is no documented remote cancellation.
   Do not submit another take to recover a missing response.

Provider references include the [price estimate](https://docs.topview.ai/reference/estimate-task-credits),
[wallet](https://docs.topview.ai/reference/query_user_credit),
[uploads](https://docs.topview.ai/reference/upload-api-usage) and
[Omni Reference](https://docs.topview.ai/reference/image-to-video-v2-text-to-video-omni-reference-api-usage).

### Screenplay coverage

From `packages/client`, run
`node --import tsx --test ../contracts/test/arke-score.test.ts ../contracts/test/scene-operations.test.ts test/scene-score.test.tsx test/scene-score-direct.test.tsx`.
Check that both shots open from one line, that only the selected link gets
the current digest and that staged shots cannot confirm coverage.
For an action with zero or two citations on one shot, selecting the shot
sends nothing. Confirm once and check for one link to the original text,
with unrelated citations in their previous order.

### Planning a conversation

Follow [Plan a conversation](../film-takes.md#plan-a-conversation).
To check the same passage without sending a message, run the #3851
cases with the scripted responder. From `packages/coordinator`, run
`node --import tsx --test --test-name-pattern="#3851" test/world-chat/actions.test.ts test/world-chat/retrieval.test.ts`.
The opening shot plays two seconds of off-screen speech, then holds
for two seconds. Check the selected recording, bytes, pause and the
existing takes through the proposal, approval, retry, reopen, undo,
refusal and stale-script cases. The two speakers then say the same words.
Only the first occurrence gets the listener’s reaction.

From `packages/client`, run
`node --import tsx --test --test-name-pattern="#3851" test/scene-score.test.tsx test/global-chat.test.ts test/production-card-body.test.tsx ../contracts/test/film-direction.test.ts`.
At phone and desktop widths use Enter to draft the request and return
with **Show passage**. Leave an unsent message in the scene thread
and repeat. Check the message survives and the selected line has focus.

### Compare a reading with the Cut

In contracts, run `test/score-clock.test.ts` and `test/score-sound.test.ts`.
Check a reading that extends one sample into the next frame. Shift the
scene origin and compare its Cut frames with its scene seconds. Keep
an authored line cue. Mute, duplicate or deselect the reading and check
that the estimate returns. In the client, run `scene-score-direct.test.tsx`,
`shot-direction.test.tsx` and `score-sound.test.tsx`. Compare the width
of a line crossing a reaction and its printed frames in Sheet, then
rewrite the words.

From the repository root, run `npm run build --workspace @arke-studio/client`
and `node scripts/check-bundle-budget.mjs`. Check that `score-direct` and
`shot-direction` have their own scripts outside the initial preload list
in `packages/client/dist/index.html`. Open both views from Read and Shot.

Coordinator `test/productions/topview-dialogue.test.ts` checks the reply
at frame 66 after Undo, Redo and reopen. Compare Direct, Sound, the chat
readout and the saved audio plan with the reviewed Take Score. A request
starting at frame 72 must start that guide at sample 12,000.

### Undoing a direction note

Run `node --import tsx --test test/scene-score-direct.test.tsx` from
`packages/client`. Change a Playing note in Direct and press Enter.
Check it in Sheet and in print. Return to Direct at 390 pixels, choose
**Undo direction edit** by keyboard and check the prior words in both
views after the next save. Reopen and compare the previous Score, Cut,
selections and approvals. Repeat for a cleared note and the first beat
intent on an unscored scene. A refused edit, a different saved note
or a later revision must never offer Undo for the old change.

### Printing scene direction

From `packages/client`, run
`node --import tsx --test test/filmstrip.test.tsx test/scene-score.test.tsx test/scene-score-direct.test.tsx test/score-sound.test.tsx`.
In a film scene, start a note under **Score → Direct**. With the cursor still in
the field, click **Sheet**. Check the saved note, scene version, selected
shot and silence. Open **Print report** at desktop and phone widths.
Preview the pages without the app controls, chat, provider fields or
unfinished note. Return to Direct and check the draft and selection.
Finish the edit and confirm the new wording appears on Sheet. Undo and
check both views. Change the chosen recording and check its length.

Place three shots from a single movie at 24 fps with cuts at source
frames 72 and 142. Trim two frames off the start. Match the pictures
in Sheet and the saved PDF to frames 2, 72 and 142 of the movie.
Check that the Cut still changes shots at 70 and 140. Undo the trim
and check the first picture again. Remove a poster from an untrimmed
practice clip and check that its opening frame still appears. With the
shared movie missing, check for **Picture unavailable** on its segments.
Printing must leave selections and timing intact.

Repeat with a 30 fps movie on a 24 fps Cut. A trim of two Cut frames
still lands inside movie frame 2. For a reversed clip, compare Sheet
with the first picture played by the Viewer, including any speed change.
Run `node --import tsx --test test/frame-scan.test.tsx` for the Cut scan.

### Dialogue across a picture cut

For **Export scene**, run the client’s `cut-scenes` and `exports` tests and
the coordinator’s `takes/export-range`. Open the second placed scene in the
Cut. Check frames 420–1607 in the layout fixture and an exclusive end of 1608
on the request. Compare the first and last frames and crossing sound with
**Watch scene**. Check a temporary track inside and outside the range,
an approved slate, the size limit and the separate whole-film action.
Open **Export film** immediately after **Undo** and again after **Redo**.
While the edit is pending, expect a waiting message without the old
slate warning or export buttons. Check that the scene bounds and revision
on the next export request match the new Cut. Waiting must send no request.

To compare exact scene and episode seeks, run
`node --import tsx --test --test-name-pattern="exact scene and episode" packages/contracts/test/delivery-scopes.test.ts`
from the repository root. The fixture starts well into a 24 fps series. It checks
the first and last frame of each shot in the preview and the playback spans,
including a drawing between clips. A sound cue ends on the same frame in
both scopes. Moving its end one sample later must keep that sample audible.

To check a mixed delivery (SPEC-069 R-34–R-36), set `ARKE_TEST_FFMPEG` to
an FFmpeg executable with H.264 and AAC support. From the root run
`node --import tsx --test --test-name-pattern="trimmed one-frame insert" packages/contracts/test/delivery-scopes.test.ts`.
Without the variable only the plan checks run.

The four-second fixture uses grey cards with white trim handles. Frame 72
is a single-frame insert with an effect. Different tones mark the two voices
on the Dialogue tracks and on the takes. They overlap on frames 48–59.
Removing the effect blocks both mixes. Restore it and check both channels
of all 96 frames. Both valid exports must retain room tone and music to
the end. Two deliberately bad mixes must fail at specific frames. The
first voice leaks into the effect at frame 72. Playing both sets of voices
together fails at frame 12. These tones test routing and timing.

Check the listening and review decisions with the following offline cases.
Put FFmpeg and FFprobe on PATH, or set `ARKE_FFMPEG` and `ARKE_FFPROBE`.
From `packages/client`, run

```sh
node --import tsx --test --test-name-pattern="checks one separated recording|compares one line over a shot change" test/cut-scenes.test.tsx test/topview-return.test.tsx
```

From `packages/coordinator`, run

```sh
node --import tsx --test --test-concurrency=1 --test-name-pattern="checks both voice guides|requires the exact separated effects" test/productions/animatic-approval.test.ts test/productions/topview-dialogue.test.ts
```

In the native two-shot test, the question crosses a cut. The local
recognizer double hears the reply once in six seconds and again in
the final 1.5 seconds when checked separately. Expect extra words at
frames 114, 120, 126 and 132. Neither dialogue audition nor placement
with that sound should be available. Recheck the clean exchange and
expect the pause comparison to return. `test/audio/transcript-comparison.test.ts`
also covers a shorter fragment, unrelated words and a scripted repeat.

The **Production Chat film** jobs run returns with two and three shots
on Windows and Linux with FFmpeg and FFprobe installed. From
`packages/coordinator`, run the two groups separately. Node applies the
four-minute timeout to the whole file, including every FFmpeg decode.

```sh
node --import tsx --test --test-timeout=240000 --test-name-pattern="checks both voice guides" test/productions/topview-dialogue.test.ts
node --import tsx --test --test-timeout=240000 --test-name-pattern="keeps both readings on cue" test/productions/topview-dialogue.test.ts
```

Check that both native subtests ran. When shortening the two-shot
movie to its first three seconds, keep frame 71 from the measured
strip exactly once. A duplicate makes the strip invalid before the
six-frame pause change can be reviewed.

Rejecting speech in a separated effect blocks approval. The two-shot
return uses a transcript double.
A repeated line rules out the returned voice. With the master active,
a timed exception with a reason clears its interval. Reopening it must
hold that interval again before encoding. This checks local review and
delivery decisions. Live provider sync still needs separate evidence.

To check a second return with the same picture cut, run this from
`packages/coordinator` with FFmpeg and FFprobe available.

```sh
node --import tsx --test --test-name-pattern="decodes fresh dialogue" test/productions/return-conform.test.ts
```

Check that the test ran without a skip. It decodes both movies. The two
tones must move from 0 and 3 seconds to 0.5 and 3.5 seconds. Give each
encode a fresh path, including when rehearsing in a copy of a saved
world. FFmpeg on Windows can refuse an existing file and still exit
successfully. A reused movie invalidates the returned voice measurement.

Run the supper scene from the repository root with Node 22.12 or later and FFmpeg
with H.264 and AAC support. In PowerShell, use

```powershell
$env:ARKE_TEST_FFMPEG = 'ffmpeg'
node --import tsx --test --test-name-pattern="holds the first voice" packages/contracts/test/delivery-scopes.test.ts
```

On macOS or Linux, prefix the Node command with `ARKE_TEST_FFMPEG=ffmpeg`.
Without that variable the two tests check only the plans. With it they also make
and decode six 9.5-second review MP4s in temporary folders. All media is generated
locally. Four grey cards stand in for the wide, reaction, letter box and reply.
Two tones stand in for Mira and Niko, with a higher tone for the box click.
The fixture retains the original audio IDs `ade`, `click` and `ife`.

The test compares imported sound with selected performances, checks the
animatic approval and the source offset for a reaction-only Take Score,
then exports with those performances. For the placement command and its
Library review, run `node --import tsx --test packages/coordinator/test/audio/performances.test.ts`
from the root and `node --import tsx --test test/library.test.tsx` from
`packages/client`. The coordinator test reopens a temporary world and
undoes the placement before exercising separately approved overlapping voices.

Both versions run at 24 fps with 48 kHz sound. Moving the reaction from frame 72
to 66 must leave the question on frames 12–107, the click on 144 and the reply
on 162–221. Compare Direct, Sound and the Production Chat frame ranges
with the two recordings in the export plan. Check the sample offsets in
the reaction request. The test checks the decoded picture and sound
inside every frame, including the pauses. The first tone gets quieter
on frames 70–73 to stand in for a breath. This stays audible in the
same place through both cuts. The reaction carries an unwanted 2,880 Hz tone. The test
checks it would play with the picture, then mutes the clip's own sound for
export. The dialogue stays in place and the pause stays quiet.

At both reaction cuts, try a 3.1-second reply in place of the 2.5-second one.
It uses 600 ms of the pause and ends at the same sample. Check that the
drawings and reaction request stay identical while the revised timing needs
fresh scene approval. The reply starts 1,200 samples into frame 147. Check
both sides of that point in the decoded audio. The reply shot alone needs
samples 16,800 through 148,799 of the longer recording.

Each version also runs with two segments from a single movie whose
actual cut is six frames earlier or later. The movie's own continuous tone must
stay muted. Check that Undo restores the exact original tracks. These checks
exercise the Cut commands and export graph offline. They cannot establish lip
sync or performance quality.

### The Letter with local voices

Follow [Make your first dialogue scene](../make-your-first-dialogue-scene.md) on Windows
after `npm ci`. Run `node --import tsx scripts/film-supper/rehearse.mts` from the root.
Keep optional platform dependencies enabled for Canvas. The exercise reads
`speech/python/python.exe`, `espeak-ng/espeak-ng.exe` and `ffmpeg/{ffmpeg,ffprobe}.exe`
under the installed Studio resources folder in the user's local Programs directory.
It uses the existing `~/ArkeStudio/models/kokoro-82m` model. Override those two
directories with `ARKE_SUPPER_RESOURCES` and `ARKE_SUPPER_MODEL`. Individual media
tools can be set with `ARKE_TEST_FFMPEG` and `ARKE_TEST_FFPROBE`. Set the matching
`ARKE_FFMPEG` and `ARKE_FFPROBE` for the development coordinator.

Each run creates a new ignored `.dev/supper-*` profile. The script draws original
silhouettes, synthesizes the two scripted lines locally, pads short recordings with
silence and generates the latch click. It refuses to cut a long word short. No
existing world, provider or credentials are needed. Do not commit the output.

In a temporary copy the coordinator switches the wide shot to footage, reopens,
undoes, reopens and compares the drawings, selections and sound. It saves all four
switches and the two trims as Cut edits. Both exports must match the source pictures
at all 228 frames and the source PCM at the expected offsets in both channels.
The check rejects a copy with the question repeated over the reply. This tests
known local waveforms, including the pause. Both voices are selected performances
placed with the editor command. Without recognition, both word checks stay open.

For a local transcript of each exported line, run
`node --import tsx scripts/film-supper/rehearse.mts --check-words`. This also
requires Studio’s `speech/alignment/Arke.LocalAlignment.exe` and the provisioned
`whisper-base-en/ggml-base.en.bin` beside the Kokoro model directory. Set
`ARKE_SUPPER_WHISPER` to the model file for a custom installation.
With this flag the script checks the original performances locally. A temporary
copy approves the scene and inspects a single Take Score with both guides, the
box in shots 1 and 3 and 12 tail frames. Check the cast by shot.
Mira speaks in frame in the wide shot
and continues off screen over Niko. The insert uses no cast reference.
Each diner’s seated silhouette doubles as a body and costume reference.
After selecting the verified return, reopen and check all seven retained
files and the original request digest. Undo and reopen, then check both
again. Planning still uses the approved drawings. No live price or upload
is involved. The practice profile itself keeps the readings and no approval.

The copy also requests just the opening 72 frames through `TopviewTakes` and
`JobQueue` with an offline double. The guide crosses the end of that shot.
Replace the open box with the closed one under the same filename, then
change the simulated price on a second attempt. Both decisions must fail
before submission. A double press on a fresh decision yields one simulated
charge. The double returns the local wide shot. After filing and reopening,
check the picture scan, missing audio stream and unchanged selections.
Both exports must use the filed take ID after the switch and Undo exercise.
The test wallet, permissions and queue belong only to the disposable copy.

The check decodes each MP4 to 16 kHz mono and compares frames 12–107 and
162–221 separately with the script using `compareReturnWords`. One transcription
of the whole film missed the reply in both edits during rehearsal. Review
differences against the audio. The separate waveform check covers silence,
level and the click. Neither check establishes visible speech sync.

For the [approval exercise](../make-your-first-dialogue-scene.md#compare-with-an-approved-drawing),
run `node --import tsx scripts/film-supper/rehearse.mts --masters` with the same
local transcription tools. The script selects the two Kokoro performances,
checks their words and places each once on Dialogue. Only the click stays an
audio artifact. The wide shot covers the entire first reading. The reaction
starts at 114 or 108, with the same sound cues as the 72 and 66 cuts.
The same offline queue now receives the 114-frame opening and the whole
question. In the disposable copy, use the returned silent wide shot,
reopen and compare frame 24 against the retained drawing. Undo, reopen and
check the approval, selected readings and original mix again. Both movies
also pass through the export and transcript checks above. The profile for
manual testing has no approval unless you request a simulated return.

For the [returned-take walkthrough](../make-your-first-dialogue-scene.md#review-a-simulated-return),
run `node --import tsx scripts/film-supper/rehearse.mts --review-return`.
This implies `--check-words`. Add `--masters` for the 114-frame opening.
The newly generated **Supper · Offline return** profile keeps the practice
approval and one completed simulated job. The script closes the world before
copying it for the switch, Undo and two export checks. Open the printed
profile on the original drawings. Verify both readings are selected, the
opening return is available for review and accepting it keeps approval.
Never treat this local footage or the simulated price as live evidence.

### Source frames at a fractional rate

Run `node --import tsx --test packages/coordinator/test/media/export-frame-exact-native.test.ts`
with FFmpeg on PATH or `ARKE_FFMPEG` set to its executable. Check that
the tests ran without skips. The fractional case samples 30000/1001 fps
footage on a 24 fps Cut. Source frame 3253 starts exactly 0.1 ms after
Cut frame 2605 and must appear there. The plain export checks the same
boundary after seeking into the file. Both paths decode the numbers in
the pictures, so a correct duration alone cannot pass.

### Cut picture stacking

For ordinary Cut picture stacking (SPEC-038, issue 3541), run
`node --import tsx scripts/smoke-cut-picture-stack.mjs` from the root with Chrome and FFmpeg
installed. It samples the actual monitor and decoded MP4 through a transparent still, a
letterboxed video insert and the lower picture layers. `ARKE_CHROME` and `ARKE_FFMPEG`
can select the local executables.

Work from narrow to wide. Run the focused test files for the code you touched from their owning
workspace, then the affected workspaces' suites, then typecheck once the last source or test edit
is made, then the complete gate. CI runs the same gate again, on both platforms.

From the repository root, the complete code gate is:

```powershell
npm run lint
npm run typecheck
npm run build
npm test
```

What each of the four commands covers, and the rules that follow from them, are listed in
[CLAUDE.md](../../CLAUDE.md#checks): typecheck after the last test edit, run client tests from
`packages/client`, match the file you edit because there is no formatter.

Lint checks source text, holds the client to its source policies (`scripts/check-client-policy.mjs`: the token files match the design-system baseline byte for byte, no colour is hard-coded outside them, a light-ramp surface says what it becomes in dark, and no credential material is handled client-side), rejects duplicate `specId` declarations in the private document set when it is present (`scripts/check-spec-ids.mjs`), and runs oxlint over packages, apps and scripts (issue 2813). The `specId` check passes silently where the specifications are absent, which is the normal case in CI and in a clone without the private document set — it verifies identity only on machines that actually hold the specs to break. Run `node scripts/check-spec-ids.mjs` to check specification identity alone, including new files before staging them. There is no formatter: the code is hand-formatted to a house style. `tsx` executes tests without typechecking, so typecheck after the last source or test edit.

For one workspace, run these from the repository root:

```powershell
npm test --workspace @arke-studio/client
npm run typecheck --workspace @arke-studio/client
```

For individual files, set the working directory to the owning workspace. For example, from `packages/client`:

```powershell
node --import tsx --test test/routes.test.tsx test/dev-session.test.ts
```

From `packages/coordinator`:

```powershell
node --import tsx --test test/gate/proposals.test.ts test/world/commit.test.ts
```

Client tests use workspace-relative paths and must run with `packages/client` as cwd. Workspace npm scripts set that cwd for you. Check worktree-local package resolution before trusting cross-package results; see [worktree rules](../../CLAUDE.md#worktrees).

### Choosing focused tests

The [code map](code-map.md) is the index. Each row of its change table names the implementation to
follow and the tests to start with, and most workflow traces end with their checks. The notes after
this guide add what a table row cannot hold: opt-in native checks, browser smoke scripts, and the
limits of what a suite establishes.

- Run whole test files rather than single cases, and run the files a note lists together. Several
  notes give the exact command, including the working directory.
- When a note says to keep, retain or include an existing suite, that suite guards something
  decided elsewhere, such as stored-card compatibility or a decision made on another surface. Run
  it too.
- When a note names a smoke script or a native check, that check is part of the evidence for the
  change. A passing DOM or unit suite does not stand in for it; the notes say so case by case.
- A change that crosses one of the boundaries below needs the evidence in the next section as well.
- A documentation-only change needs its links, paths, command names and claims checked, not an
  application test run.

## Boundary-specific checks

Beyond its focused tests, a change at one of these boundaries needs the additional evidence in the
table.

| Change | Additional evidence |
|---|---|
| Contracts/wire state | Typecheck consumers; affected client/server state and transport tests |
| World writes/ownership | Commit, watcher/reconciliation and affected gate/domain tests; preserve recovery and ownership-loss behavior |
| Jobs/spend | Dispatcher, ledger and affected provider tests; unknown-outcome/recovery cases |
| Transport/preload | Coordinator transport, desktop transport-auth/preload-auth, client dev-session/dev-session-server tests; an actual sandboxed Electron file-page smoke check per CLAUDE.md |
| Build/runtime delivery | Desktop package tests and `npm run smoke:main --workspace @arke-studio/desktop`; relevant runtime/packaging checks |
| Documentation only | Verify local links, paths, command names and claims; application tests are unnecessary unless executable behavior also changes |

Host Node loads `better-sqlite3`; desktop uses the Electron native build through its alias/rebuild setup. A successful Node test does not establish packaged native loading. See [maintenance](maintenance.md) before changing either arrangement.

For transport and authentication, [CLAUDE.md](../../CLAUDE.md#the-coordinator-session-is-authenticated-issue-825)
names the regression suites and the sandboxed Electron file-page check. World ownership and journal
flushing have their own sections there.

## What a passing check establishes

Tests named in these guides are navigation evidence, not a claim that they passed in your session
(see the [developer index](README.md)). A green run establishes what its fixture exercises and no
more. The notes below say where that line falls for each feature; keep the same distinctions when
you report a result or add a note.

- **Fixtures and scripted models.** Ordinary suites use fixtures, stub providers and scripted model
  responses. They make no paid request and consume no account allowance, so they do not establish
  live model quality, comprehension, listening quality or account quota.
- **Injected faults.** Storage, recovery and transfer suites inject capacity, accounting and native
  failures with small synthetic bytes. No fixture fills a real disk or deliberately exhausts an
  account.
- **Native and opt-in checks.** Real-binary probes and real encodes run only when their tool is
  supplied; see [Native tools and opt-in checks](#native-tools-and-opt-in-checks). A skip is not a
  pass.
- **Rendered checks.** A smoke script's measurements catch overflow, overlap and unreachable
  controls. Its screenshots still need inspecting against the approved design master: geometry
  alone, or a source or CSS assertion, is not visual acceptance.
- **Installed app, devices and real providers.** The installed app, physical phones and Folds, and
  real providers are separate acceptance steps, recorded and reported apart from the automated
  evidence.

## Writing a test

A test holds onto behaviour: it renders a component or a route and reads the DOM, or it calls the module and reads the result. It does not read a source file as text and assert on it with a regex — such a test can fail only when someone edits the file, never when the program does the wrong thing, and it fails on every rename (the coarse-pointer selector list in the old `tokens.test.ts` cost a CI round for naming classes that had left with their markup). Rules about the text of the source belong in the lint step beside the other source checks; layout that only a browser can measure belongs to a headless-browser check, not to a unit suite. In render tests, hold onto roles, `aria-label`s, `data-` attributes and counts before copy, and derive fixture facts from the fixture rather than spelling them out.

Several notes below record timing failures and how they were fixed. The pattern is to replace a
guessed delay with an explicit handshake or a single reading:

- The Codex shared-connection cancellation fixture holds its second image pending until the first
  thread is unsubscribed, rather than waiting on a 20 ms timer.
- The story PDF runner's drain fixtures wait on an explicit worker and phase-callback handshake, so
  a worker error cannot overtake the write the test is holding open.
- Recovery review fixtures read the clock once for both preparation and expiry, because a second
  reading can leave a nominal five-minute plan already invalid on CI.

Timeouts in a test are correctness bounds, not latency targets. The standalone host journey allows
30 seconds for each filesystem-backed reply on shared runners and 120 seconds for the whole
journey, and a missing reply names its phase. Size limits are tested from headers or from the pure
aggregate calculation rather than by allocating gigabyte buffers. A DOM test that opens a dialog
finds it on the document's body; see [Dialogs and sheets](#dialogs-and-sheets).

## Fixtures and cleanup

Client `test/fixture-state.ts` provides fixture state; navigation samples are in `src/screens/registry.ts`. Read an adjacent screen test for DOM/store setup. Coordinator tests commonly copy world fixtures into temporary directories and inject providers or clocks. Reuse `test/queue/fake-provider.ts` for suitable queue scenarios and adjacent domain helpers rather than calling paid providers in ordinary regression tests.

Close stores, sockets, watchers, timers and supervisors in test cleanup before deleting temporary files. A leaked watcher can leave the runner alive after assertions finish. Fixture data under [fixtures](../../fixtures) supplies tests and development seeding only; it is not the downloadable story or an installer resource. Edit it intentionally and keep its size budget. Story-download tests use small in-memory ZIPs and never fetch the full release; see [story releases](story-releases.md) for release validation.

Three further rules recur in the notes:

- Coordinator suites that write a world or a control file need native filesystem access, because
  atomic replacement relies on temporary-file rename. A restricted sandbox that refuses the rename,
  or refuses process or loopback access, produces a failure that is neither a disk-full fault nor an
  application regression. Run those suites outside such a sandbox.
- Automated checks stay away from authors' worlds. Layout checks use fixture chapters or the public
  design example; native acceptance runs through public commands on a disposable copy of a world.
  Keep private manuscripts, world media and acceptance captures out of committed fixtures and out
  of the public repository.
- Smoke scripts and opt-in native checks build their own disposable profile and temporary
  directories, and print where they left their evidence for inspection. Design checks write theirs
  under the ignored `.dev/` folder; some smoke scripts write to `output/`.

## CI and the two platforms

[CLAUDE.md](../../CLAUDE.md#checks) describes the CI jobs, the 30-minute ceiling and the ten-minute
silence guard that are coupled to it, which pull requests skip the coordinator's jobs, and what runs
outside the shards. In summary:

[ci.yml](../../.github/workflows/ci.yml) runs on Windows and Linux: eight coordinator shards on Windows, four on Linux, and a separate other-workspaces job per platform. A pull request that changes only client files no coordinator test reads skips the coordinator's jobs ([ci-scope.mjs](../../scripts/ci-scope.mjs)), and `CI passed` needs every job. A separate Ubuntu job runs lint, typecheck (two programs side by side: every Node workspace through `tsconfig.node.json`, and the client), build and CI planner tests. [ci-test.mjs](../../scripts/ci-test.mjs) partitions coordinator tests using Node's discovered file list and discovers every other workspace with a test script. To inspect a shard locally, run `node scripts/ci-test.mjs 1/8` from the root; this is only that coordinator shard, not the complete CI gate. Run `node scripts/ci-test.mjs workspaces` for the other workspaces, or omit the selector for the complete unsharded test run. `node --test scripts/ci-test-plan.test.mjs` checks workflow coverage and runs Node's actual discovered-file sharding over a disposable fixture to catch omission or duplication. The expanded split follows Windows shard 2 exhausting thirty minutes with passing output in run 40577520866; the thirty-minute ceiling and ten-minute silence guard remain unchanged.

The runner uses a silence guard as well as a workflow timeout. Diagnose leaked resources before treating a silent run as merely slow. Local Windows success cannot establish Linux path/case correctness. Packaging/release workflows perform additional delivery work beyond CI's build.

Dated notes on CI preflights and Linux diagnostics are in the [CI](#ci) area below.

### Windows and Linux

Local green on Windows is not green: CLAUDE.md lists the path and case assumptions that only the
Linux job catches. The notes add these platform facts.

- Some native fixtures run on one platform and skip on the other: the Windows volume, job and
  cache-file fixtures, and the Linux mountinfo volume fixture. Process ownership is checked on both
  (`owned-child-linux` and `owned-child-windows`), and ordinary POSIX process-group behaviour needs
  Linux CI. A skip, or a synthetic pass, on one platform does not qualify the other.
- CI uses Node 22, the supported runtime. A module-loading result from a newer local Node still
  needs confirming on Node 22.
- On Windows, world-store tests need native temporary-file rename access, and command lines have a
  length limit: the effect analysis fixture passes an FFmpeg graph larger than that limit through a
  file with a spaced path. Platform checks should exercise both FFmpeg 6's legacy graph option and
  the option file of FFmpeg 7 to 9.
- To check HD colour through a fade, install FFmpeg and FFprobe and run
  `node --import tsx --test --test-name-pattern="preserves HD colour" packages/coordinator/test/media/editor-effect-native.test.ts`.
  The plain and faded cuts of the generated orange clip must both report TV range,
  BT.709 matrix and primaries, and sRGB transfer. The check compares the final
  unfaded luma and chroma samples too. A tag alone cannot correct a matrix mismatch.
- To exercise the Windows process argument limit, run `node --import tsx scripts/smoke-windows-cut-inputs.mjs` with FFmpeg on PATH on a hard-link-capable volume. The disposable 400-clip cut uses long Unicode names, cancels once, then compares every delivered picture frame and the decoded audio with a four-clip reference.
- Add `--crossfade` to time 400 clips against four equivalent clips with a 12-frame authored crossfade. It checks all 892 decoded frames, PCM audio and the blue/red midpoint. An optional MP4 path after `--crossfade` also compares the result with a previously exported baseline.
- Electron keeps a 1024px minimum window and reserves 138px for the Windows caption buttons, so
  phone widths are checked in a browser rather than in a shrunken Electron window.
- Desktop smoke scripts need a display; on Linux, an appropriate display environment.
- These notes do not qualify macOS. The storage reader has no macOS port yet, and the
  background-startup smoke exercises macOS login inputs on the current machine only.

## Memory, concurrency and native access

For resource-limited local runs, put `--test-concurrency=4` **before the file globs** in each
workspace's Node test command. Client tests still require `packages/client` as their cwd.

Native suites state their own bound where it matters, and it should be kept. The install-journey
command runs with `--test-concurrency=1`; the media-measurement commands use
`--test-concurrency=2`; the Ming cleanup and managed provider-origin suites run with bounded file
concurrency, such as two files; the private writer's native cases run one file at a time. The
same suites need native process, socket and filesystem access.

Beyond concurrency, the notes treat memory as something to measure:

- The one Node memory flag they use is `--expose-gc`, for
  `scripts/benchmark-editor-effect-analysis.ts`; `scripts/benchmark-editor-effects.ts` records
  process memory beside its timings.
- `scripts/benchmark-client-snapshots.mjs` compares collected heap before and after a run as well as
  peak heap, since Chrome's collection schedule can look like retained growth.
- The Effects browser fixture logs Linux cgroup memory counters, which tell host RAM apart from a
  container limit when a Linux run stops early.
- No fixture measures physical model or GPU memory; scripted local providers stand in for models.

## Native tools and opt-in checks

Native cases run against real tools when you supply them, and otherwise skip and say so. Ordinary
CI runs the protocol fixtures and skips the OpenCode and Codex real-binary probes; the Production
Chat film and the editor-effect jobs produce native media evidence in CI.

| Variable | Used for |
|---|---|
| `ARKE_CHROME` | Chrome for the root smoke scripts, when it is not at the platform's default path. Design-system checks read `CHROME`; the audiobook header layout test reads `CHROME_PATH`. |
| `ARKE_FFMPEG`, `ARKE_FFPROBE` | A qualified encoder for native media cases: retail chapter audio, agent media, editor effects and the story codec smoke. Several also fall back to `PATH`. |
| `ARKE_TEST_FFMPEG`, `ARKE_TEST_FFPROBE` | Real encode and decode in the editor import test and the publications smoke. |
| `ARKE_EFFECT_NATIVE_REQUIRED=1`, `ARKE_AGENT_MEDIA_NATIVE_REQUIRED=1` | Make a missing FFmpeg fail instead of skip. |
| `ARKE_EFFECT_EVIDENCE_DIR` | Keep the native effect parity report. |
| `ARKE_TEST_OPENCODE2` | The staged or installed OpenCode v2 executable (2.2.5) for the native adapter and Studio probes. |
| `ARKE_CODEX_SMOKE_COMMAND`, `ARKE_CODEX_SMOKE_CATALOG` | The opt-in Codex real-binary protocol test. |
| `ARKE_STORY_CODEC_SMOKE=1` | The real AAC M4B story test. |

Real local-model qualification (`scripts/qualify-studio-local.mjs` and
`scripts/qualify-studio-host.mjs`) is a maintainer operation outside CI; it is described in
[Studio operational session boundary](#studio-operational-session-boundary).

## Visual and smoke checks

For [ACE Music in the Cut](ace-scene-score.md), run these from the named packages with
`node --import tsx --test`. The tests use simulated service replies and disposable worlds.

| Package | Test file |
|---|---|
| contracts | `test/cut-music.test.ts`, `test/local-ai.test.ts`, `test/remote-command-access.test.ts` |
| providers | `test/ace-music.test.ts` |
| coordinator | `test/bench/cut-music.test.ts`, `test/local-ai/ace-music.test.ts`, `test/local-gpu.test.ts`, `test/queue/dispatcher.test.ts` |
| client | `test/cut-song-on-timeline.test.tsx`, `test/local-models.test.tsx` |
| desktop | `test/ace-music.test.ts` |

For a live check use a disposable video production and the [managed setup](ace-scene-score.md#automatic-startup).
Start with the port free. Verify opening the Cut leaves the GPU idle. Queue two takes, leave
the Cut, and return after completion. Check one worker starts, exits after the three-second
grace period and releases its GPU memory. Repeat with a manually started service and verify
it remains running. Play both takes solo and with the picture. Verify that export stays
unchanged, add the second take, undo once, and reopen the production with ACE stopped.
Set different offsets and levels for the two takes. Restart Studio and reopen that batch.
Check the selected take, switch between both mixes, and confirm playback stays stopped
and the timeline revision stays unchanged until an explicit edit.

For the [standalone prototype](ace-scene-score.md#standalone-prototype), run
`node --import tsx --test scripts/ace-scene-score/score.test.mjs` and
`npx --no-install electron scripts/ace-scene-score/main.mjs --smoke`. The hidden window
uses a simulated provider and checks a real WAV download. Set `ARKE_TRIAL_VIDEO` to an optional
local MP4 smaller than 10 MB to exercise picture playback. These checks need no model.

- **Browser smoke scripts** are the `scripts/smoke-*.mjs` files at the repository root. Most bundle
  the real screens with the complete client stylesheet, serve disposable fixtures and drive
  headless Chrome, with no coordinator or provider. They print a temporary directory of
  screenshots and `measurements.json`, often beside frames taken from the design master.
- **Common flags.** `--viewport <name>` narrows a run. `--baseline <revision>` renders the earlier
  sources against the same fixture for comparison. `--out <dir>` (or `--output` in some scripts)
  keeps the evidence. `--hover` with `--viewport desktop` uses Chrome's real fine-pointer and hover
  media queries.
- **Desktop smoke scripts** live in `apps/desktop/scripts/` and run after `npm run build`, against
  the built client and preload in a sandboxed Electron file page. They need a desktop display, use
  a disposable profile and are separate from headless CI. After a desktop bridge or host change,
  also run `npm run smoke:main --workspace @arke-studio/desktop`.
- **Phones and touch.** Phone widths are checked in a browser, not in an Electron window below its
  minimum. Chrome's touch and coarse-pointer emulation is not a physical device; a real phone or
  Fold is a further acceptance step.
- **Design comparison.** Compare captures with the design master turn the note names. Fixture
  counts and copy stay real app data, so they differ from the master's illustrative content.
  Checks of the master's drawings themselves are in [Design master checks](#design-master-checks).

## Notes by area

The rest of this file is reference. Within an area, general notes come first, oldest first, and the
area's own sections follow. Add a new note at the end of the section it belongs to, or at the end
of its area's general notes, never at the top of the file.

- [CI](#ci): preflights and platform diagnostics.
- [World store, hosts and desktop](#world-store-hosts-and-desktop): the standalone host, the engine
  package, world schema admission and desktop appearance.
- [Storage](#storage) and [Recovery](#recovery): the storage and recovery services, cache cleanup,
  completed result storage and system status.
- [Setup, local models and engines](#setup-local-models-and-engines): installation journeys,
  managed runtimes, Ming, local image generation and the audio listener.
- [Writing engines and model control](#writing-engines-and-model-control) and
  [Studio operational session boundary](#studio-operational-session-boundary).
- [Remembered remote access](#remembered-remote-access), slow remote delivery and
  [Launch surface and remote pairing](#launch-surface-and-remote-pairing).
- [Dialogs and sheets](#dialogs-and-sheets), [Design master checks](#design-master-checks) and
  [Phone, Fold and touch layouts](#phone-fold-and-touch-layouts).
- [World Chat and conversations](#world-chat-and-conversations), [Production Chat](#production-chat)
  and [AI Stage](#ai-stage-and-camera-reference-changes).
- [Cut, editor and effects](#cut-editor-and-effects).
- [Chapters and manuscripts](#chapters-and-manuscripts), [Audiobook and narration](#audiobook-and-narration)
  and [Voice and speech](#voice-and-speech).
- [Publications and releases](#publications-and-releases) and
  [Interactive stories](#interactive-stories).
- Production spend, shot prompt tools and media measurement:
  [#250](#lifetime-production-spend-250), [#252](#optional-shot-prompt-tools-252) and
  [#253](#music-aware-generation-and-measurement-recovery-253).

## CI

The Windows CI other-workspaces job first checks the Codex file helper's private pipe and independent junction-mutation fixture with the Unicode/binary transfer and reparse regressions. This bounded preflight reports a native startup failure before the dependent adapter sessions each spend their own startup timeout; the full file-access suite still runs in the normal test gate.

Windows shard 3 likewise runs `test/harness/owned-child.test.ts` first to verify native process inspection and abrupt-exit cleanup before the full coordinator shard. These preflights retain the ordinary test assertions and remain part of the later full suites.

Coordinator import-order regressions (#2057) use
`node --import tsx --test packages/coordinator/test/productions/audiobook-grouped.test.ts`
from the repository root, without pre-importing Coordinator. Also run coordinator
`test/world-chat/attachments.test.ts` and `test/artifacts/artifacts.test.ts`; the former
loads artifact filing first in a fresh process and checks that chat retains the same
extension inventory. Check supported Node 22 as well as newer local runtimes; a passing
Windows run does not establish Linux success.

The Effects browser fixture logs its actual browser version, a bounded stderr tail on failure
and Linux cgroup memory counters every five seconds and before each decoder stage. Two Linux
runs stopped after the same decoder stage despite ample host `freemem`; the cgroup samples
distinguish host RAM from a possible container limit. These diagnostics retain all pixel,
source-frame and timeout assertions. A green Windows reproduction does not qualify Linux.

## World store, hosts and desktop

For the embeddable Node package, run `npm test --workspace @arke-studio/engine`. This builds and installs the packed artifact outside the checkout, runs the initial authoring journey and validates declarations. It requires registry access but no paid provider. Coordinator `test/application/engine.test.ts` covers the shared services; see the [engine guide](engine.md).

Standalone host changes also run coordinator `test/studio-server.test.ts`, existing
`test/transport.test.ts` and Studio host lifecycle tests. The Node journey uses a copied
world, disables paid AI, exercises authenticated manuscript download and reopens saved prose.
Its response waits allow 30 seconds for filesystem-backed operations on shared runners, with
a 120-second bound on the complete journey. A socket close fails immediately; a missing reply
names the phase and recent frame types/sequences without logging payloads. These are correctness
bounds, not an application latency target.
Run client `test/manuscript.test.tsx`, `test/image-download.test.tsx`,
`test/dev-session.test.ts` and `test/dev-session-server.test.ts` for the browser path.
Desktop composition changes still require the desktop checks below.

Baseline regression checks (#2079) use client `test/art-direction-step.test.tsx` and
`test/one-register.test.tsx`, contracts `test/world-chat-shape.test.ts`, and coordinator
`test/productions/audiobook-video.test.ts` / `test/world/store.test.ts`. Keep empty and accepted
location fixtures distinct; assert visible cast status without forbidding extra attributes.
Video-cache coverage needs two fully read manuscript chapters and an incomplete one, verifies
actual encode calls, then renders again without another encode. An outline-only fixture is not
a narrated chapter. Future-schema refusal must use the current supported version plus one and
preserve every world file, including pending rollback and roll-forward journals. Run coordinator
`test/world/ownership.test.ts` and `test/world/crash.test.ts` when changing that admission check;
supported recovery still runs under ownership before the scan. Keep the shape guide below its existing bound with all schema-owned
examples, typed fields, receipt rules and approval requirements intact. Run the full affected
files and package typechecks, and inspect Windows and Linux CI results.

## Desktop appearance

For appearance bootstrap or reload changes, run `node apps/desktop/scripts/smoke-theme.mjs`.
It bundles only the preload and theme entry point, then checks first-paint system/explicit
choices across reloads of a sandboxed Electron file page. It uses a disposable profile and
process-local theme overrides; a desktop display is required.

## Storage

Proactive storage service checks (#2194) use contracts `test/storage-health.test.ts` and coordinator
`test/storage/*.test.ts`. Run coordinator checks with native Windows process/filesystem access:
the volume fixture exercises a real directory/junction pair through the kernel-leashed reader,
and reservation persistence uses flushed atomic replacement. Capacity, quota, ENOSPC, forecast,
concurrency and shutdown faults are injected; no test fills a real volume or removes creative media.
The Windows native fixture is skipped on other operating systems. `test/storage/linux-volume.test.ts`
checks device sharing across bind aliases, escaped mount points, identity/remount changes,
unsupported/read-only filesystems, unsafe capacities, bounded metadata, coalescing and slow-read
abandonment without overlap. Its real directory/symlink fixture runs only on Linux and explicitly
reports unsupported filesystems; synthetic tests on Windows do not establish Linux qualification.
The Linux port qualifies ext2/3/4, XFS and tmpfs, with user/project quota limits disclosed as unknown.
Native filesystem syscalls may outlive the four-second observation deadline; one retained chain
blocks replacement until actual settlement and cannot publish late. Shutdown abandons observation
without creating a child process. macOS and other Linux filesystem ports remain outstanding.
`test/storage/application.test.ts` additionally starts the actual host/coordinator,
opens a disposable world, wakes collection and checks the authenticated reconnect snapshot and
journal exclusion. Client `test/storage-health.test.ts` checks the matching fold; contracts
`test/storage-diagnostics.test.ts` covers pure findings, stale/unknown facts and typed failures.
These checks establish observation and Diagnostics composition; write-path protection, recovery
and visual parity with approved turn 239 require separate end-to-end acceptance.
`monitor.test.ts` separately reproduces a performed probe completing at exactly its admission
fence timestamp. It must remain pending until a later eligible reading, without publishing
same-tick fit or treating it as failed native I/O. The matching frozen-clock case retains the
eight-wake bound; existing failed/stale probe, one-second floor and cancellation checks still apply.
`test/storage/setup-files.test.ts` now runs two real streamed file installers against one shared
volume, verifies the second makes no request while held, and sends authenticated production-host
Install/Retry commands against a competing owner's intent. It checks known-length growth before
body reads, transport cancellation, bounded unknown-length responses, valid-prefix retention and
explicit ranged Resume with only the remaining byte reserved. Unavailable qualified native capacity
cannot start a transfer. `monitor.test.ts` covers post-report admission through the one-second
coalescing floor, early timer wakes within one clock tick, bounded frozen/reversed-clock refusal
and cancellation on stop. `reservations.test.ts` bounds stalled read/save shutdown
and refuses late grants while retaining uncertain intent on reopen. Runtime-owned pull phases, other
landing/scratch/export/import owners and restart reconciliation still need their own acceptance.
`test/queue/submission-storage.test.ts` covers the unsent operational-headroom check: a full
world cannot borrow capacity from a roomy app volume; unsent identity/attempt survive restart;
another destination in the same provider lane can progress; reference preparation is followed
by a fresh check; cancellation and Stop refuse late provider I/O. Hold observations require no
additional journal append on the full app disk. `reservations.test.ts` checks
read-only assessment against shared commitments without audit writes, grants or consumption.
`queue/result-storage.test.ts` separately exhausts synthetic capacity after provider acceptance
and verifies exact-result filing/restart without regeneration. Run these with native filesystem
access because sandbox-denied atomic renames cannot establish persistence behavior. No fixture
fills a real disk or calls a paid provider. Headroom checks do not qualify complete provider
output/scratch estimates or pre-dispatch peak reservations; those remain separate requirements.
Shared bounded retrieval uses providers `test/artifact-transfer.test.ts`,
`shared-artifact-transfer.test.ts`, `clients.test.ts`, `comfyui.test.ts` and `capture.test.ts`,
desktop `test/provider-transport.test.ts`, plus contracts `test/artifact-result-limits.test.ts`. They cover declared and
chunked/encoded length bounds, malformed/short bodies, excessive empty fragments, metadata/file
counts, HTTP-error rejection, cancellation and lossless successful reads. Large-limit tests use
headers or the pure aggregate calculation rather than allocating GiB buffers. Capture checks
keep host signals out of recorded context. Coordinator `queue/result-storage.test.ts` retains
the accepted identity/reported cost across a transfer-limit hold/restart, makes no repeated
download in that session and no second submission, and refuses late filing after cancel/Stop.
An oversized result remains a provider review case; no fixture promises indefinite remote
retention or a local resumable prefix. The shared matrix covers FAL/ComfyUI/Higgsfield file
limits, selected deadlines, cancellation and refusal of late CLI-result downloads. Desktop
checks prove selected long/short operation deadlines reach transport without changing
generation or connection/inactivity policy. Synchronous clients have no separate download;
their receipt admission uses the shared limits. Complete output/scratch reservation needs
separate implementation and acceptance.
The production-host file fixture additionally stalls progress-accounting persistence while a real
partial-file handle is admitted, quits with that save still blocked, verifies bounded shutdown and
the exact retained checkpoint, and refuses late grants after the old write finishes. Completed
existing files in a partly missing component must remain exact and consume no second reservation.
The mounted-destination fixture keeps a published file on a full volume while downloading a missing
file to a different volume. Reservation/replan fixtures invalidate another owner's capacity during
a blocked flush, refresh it, then verify the old grant stays revoked and its intent remains uncertain.

`test/storage/setup-archive.test.ts` runs the actual owned tar reader/extractor with tiny pinned
archives through tree and single-tool setup. It checks shared expansion reservations against a
competing file owner, changed expansion before native writes, unknown metadata, held native cleanup,
and one complete UUID checkpoint reused only by explicit Resume without HTTP. Activation occurs
after process and reservation settlement. `test/setup/archive-manifest.test.ts` covers supported
numeric GNU/BSD prefixes, unknown/device records, arithmetic/line bounds and native metadata without
extraction. Metadata mode retains no member output and has separate total-byte/entry/time bounds.
Already-cached checksum-pinned Windows ComfyUI/Ollama archives have also been read without extracting
them or downloading another runtime: expansion estimates were 4,910,957,043 and 2,231,700,495 bytes.
Both pinned CLI architectures were checksum-verified and inspected, establishing its 26 MiB peak
declaration. These estimates do not guarantee available space throughout extraction. Linux CI and
first-run native application acceptance remain distinct; other write owners and reconciliation remain.
Observation regressions also change mapping/capacity or fail a native read during a pending flush,
without calling explicit invalidation, and verify the grant is revoked with uncertain intent retained.

Media ownership uses `test/media-read-leases.test.ts` with the real authenticated HTTP transport.
It checks full/ranged reads, failed opens, late resolver results, backpressured disconnect/shutdown
and injected pending/failed descriptor closure. `test/transport.test.ts` and
`test/voice/catalogue-preview.test.ts` preserve existing authentication/range/paid-preview behavior.
These tests establish read-lease settlement, not disposable cache ownership or deletion.

`test/storage/local-preview-cache.test.ts` exercises the fixed local catalogue producer's bounded
receipts, restart replay, reader/writer exclusion across service instances, retained unknown native
close/storage ownership, changed identities/bytes, hard links, root junctions/symlinks, unrecorded
files, corrupt/oversized metadata, audio/directory bounds and cancelled late output. Shared storage
fixtures refuse inference when the bounded peak cannot fit, prevent competing producers from
spending the same volume twice, and require fresh capacity after inference before output opens.
`test/voice/catalogue-preview.test.ts` proves fixed audition text, legacy-file retention and opaque
local-token playback through the actual coordinator's authenticated range route. These do not
qualify generic cache deletion, reclaimed allocation, cross-process exclusion or native cleanup plans.

`test/storage/windows-cache-file.test.ts` runs the host-only Windows file primitive on generated
temporary files. It checks producer/native identity binding, content hash and allocation facts,
exact-handle removal, protected sibling bytes, changed content/identity/allocation, open readers,
hard links, pending deletion held by a metadata-only native handle, replaced roots, root/leaf
reparse points, path punctuation as stdin data, oversized
files, bounded batches, cancelled reader drain and strict input refusal. The native cases skip
outside Windows; input refusal still runs. These fixtures do not grant cleanup permission, qualify
other filesystems/platforms, establish actual reclaimed capacity or replace action-level approval,
intent persistence, lease/lifecycle, crash-reconciliation and UI acceptance.

Reviewed fixed-preview cleanup adds `test/storage/cache-cleanup-control.test.ts`,
`cache-cleanup.test.ts` and `cache-cleanup-host.test.ts`. Run these with native filesystem,
Windows helper and loopback access. Generated fixtures cover flushed intent before mutation,
unknown restart/save holds, bounded shutdown, the seven-day/eight-file scope, changed proofs,
active readers, partial cancellation, fresh post-action capacity and early headroom stop.
The host test uses the actual authenticated coordinator and native removal port: preview leaves
bytes intact, approval removes only the eligible audition, duplicate approval refuses and no
inference is replayed. Contracts `test/recovery-actions.test.ts` checks closed/enumerated plans;
client `test/recovery-cache-cleanup.test.tsx` covers separate approval, cancellation, disconnect
without replay and remote refusal. Run client tests from `packages/client`. These establish
reviewed cleanup for this fixed Windows class, not complete inventory, arbitrary cache deletion
or creative-media removal. Standing maintenance has additional checks below.
Reconciliation additionally checks retained/absent/changed targets, protected successors,
live/reused/missing original process identities, probe refusal, rejected audit writes and an
unfinished original control chain. The actual Windows helper receives no input until its PID
is flushed. `cache-cleanup-crash-fixture.ts` exits at that exact gate in a disposable child;
the host test verifies owner/helper exit and new-coordinator settlement without deletion or
synthesis replay. Native reconciliation preserves deletion-pending uncertainty until the last
metadata handle closes. The authenticated cleanup fixture bounds its read-only readiness wait
on loaded Windows runners; approval/removal is never automatically retried. Client checks
correlated manual reconciliation, held wording and paired-browser refusal. Legacy unknowns
without the admission witness remain held and do not qualify an arbitrary override.

Standing cache maintenance uses `test/storage/cache-maintenance-host.test.ts` with actual
authenticated commands/native removal and injected capacity, never a full system volume. Low
space alone grants nothing; explicit opt-in in Suggest only still performs no removal. A
healthy cache volume is protected when another registered volume is low. Automatic mode plus
fresh pressure on the opted-in cache volume admits the existing cleanup owner, measures its
headroom and reports only confirmed counts with unknown causal reclaimed space. Control tests
check root/attempt binding, persisted cooldown and disable across restart, blocked input-flush
withdrawal and retained file-control ownership through abandoned writes. Cleanup tests withdraw
between files and retain the later audition. Broker tests preserve the single executor and
allow withdrawal even with an invalid clock. Client `test/recovery-cache-maintenance.test.tsx`
requires review before opt-in, lets withdrawal overtake enable, refuses duplicate clicks and
never resubmits after reconnect. This qualifies only the fixed preset class; broader classes,
inventory and process/driver/platform acceptance remain separate.

The fixed-preview incident remedy additionally uses contracts storage/diagnostics/recovery tests
for exact volume/mapping, capacity/inventory freshness, restored headroom, pending control,
closed source projection and generic approval-required notices. The authenticated cleanup host
injects capacity while using the real native file owner: a wrong scope is refused, a mapping
change after review preserves the audition, a same-path root replacement preserves both original
and successor bytes, and a new scoped review still requires separate one-use approval.
This is measured capacity injection, not a real disk-full experiment or proof
of reclaimable allocation. Client cleanup tests open without sending work, withdraw an unadmitted
review when its warning changes, ignore its late response and preserve an approval already sent.

Known import admission uses `test/storage/import-files.test.ts`, `storage/service.test.ts`,
`artifacts/browser-media-import.test.ts` and `artifacts/artifacts.test.ts`, with editor import
and `productions/audio-studio.test.ts` regressions. Run with native filesystem/process access
and bounded concurrency. Synthetic capacity protects the real small source/result files; tests
never fill a volume. The production browser path checks healthy destinations, full spool/full
mounted artifact volumes, a shared-volume shortfall, source/path privacy and stable warning
scope after refusal. Other cases cover competing result reservations, dedup/retirement retention,
unknown capacity, failed post-write accounting and cancellation without late payload. A disposable
Node host exits with flushed import intents; reconciliation settles only this finite port and
leaves valid files/unrelated intents intact. Another service instance cannot release a live owner.
`storage/import-batch.test.ts` and `artifacts/browser-import-batch.test.ts` additionally cover
whole known browser world-copy admission before the first copy, exact-fit shared budgeting,
duplicate/retired reuse, mixed Audio Studio filtering and changed zero-copy plans. Batch close
retains unfinished child writes and admission flushes; cancellation cannot grant a late child.
Delayed filing tests preserve a destination created during admission and refuse changed mutation
preconditions. These checks qualify per-file copies, bounded browser spool and known browser
world-copy batches, not complete metadata peaks or other batch/import owners,
provider pre-dispatch/scratch, remaining import/export owners or all native platforms. Run the
coordinator typecheck after the final test edit; optional FFmpeg cases report explicit skips.

Known storage shortfalls (SPEC-062 R-13/R-21) use coordinator `test/storage/reservations.test.ts`,
`storage/service.test.ts`, `storage/application.test.ts` and `recovery/history.test.ts`; contracts
`test/storage-diagnostics.test.ts` and `recovery-incidents.test.ts`; and client
`test/studio-storage.test.tsx`, `studio-assistant-view.test.tsx` and `storage-health.test.ts`.
These cover per-drive arithmetic, anonymous authenticated projection, bounded check retention,
freshness, grouped warnings and current-status separation. The check is historical evidence:
it does not prove that an operation is still waiting or authorize a retry. Client tests run from
their package; coordinator tests need native temporary-file access. Browser component evidence
uses synthetic capacity and must not be described as an installed/native or matched-master test.

Current storage waits additionally use contracts `test/storage-work.test.ts` and
`job-summary.test.ts`, coordinator `test/queue/submission-storage.test.ts` and
`queue/result-storage.test.ts`, and the Studio storage view test above. Check that cancellation,
successful filing and host restart remove/reacquire observations without persisting them as
dispatch authority. Unknown capacity must say verification, not a measured shortage.
Coordinator `test/setup/process.test.ts` checks that the standard Windows `ProgramFiles`
variable reaches owned workers while unrelated credentials do not. The real NVIDIA probe
requires separate hardware qualification; a parser fixture cannot establish working counters.

Scoped logical inventory (SPEC-062 R-2/R-4/R-23) uses coordinator
`test/storage/inventory.test.ts`, `storage/service.test.ts`, the existing authenticated preview
cleanup/maintenance host cases, and client `test/studio-storage.test.tsx`. Check scope, nested
receipt exclusions, protected media, hard links, yields/cancellation, discarded old-world results,
and stalled versus progressing metadata calls. Inventory never establishes allocated/reclaimable
bytes or cleanup authority. Real runtime scans are read-only metadata checks, not media reads.

Model-removal review (SPEC-062 R-19/T-11) uses client `test/setup-remove-control.test.tsx`,
`downloads.test.tsx`, `local-models.test.tsx` and the Studio storage test; coordinator
`test/setup/local-setup.test.ts`, `setup/install-closure.test.ts`, `setup/comfyui-setup.test.ts`
and `local-gpu.test.ts`. Check Cancel/Escape, changed-installation refusal, one confirmation,
busy inference, queued inference during deletion, duplicate commands and shutdown drain.
Runtime deletion does not establish reclaimed bytes; the capacity collector refreshes afterward.

## Completed result storage

Run coordinator `test/queue/artifact-files.test.ts`, `result-storage.test.ts`,
`dispatcher.test.ts`, `speech-pricing.test.ts` and `test/storage/job-artifacts.test.ts`, plus
the shared storage regression directory. These require ordinary native filesystem access for
atomic temporary-file rename; a restricted sandbox's denied rename is not a disk-full fault.
The tests inject capacity/accounting failures with small synthetic bytes, never fill a disk,
contact a provider, run inference or delete source media. They cover exact result recovery after
provider expiry, rejected accepted-facts appends, ownership loss before publication, complete
prefix reuse, repeated legacy receipt recovery, partial publication and all-published adoption
without another payload grant, cancellation, accounting reconciliation and unchanged charge identities. Run all
affected types after final test edits. Full CI remains necessary for Windows/Linux differences.
The result-storage tests also hold checkpoint/world writes after completed inline/remote output,
then admit another engine through the real shared GPU scheduler. Retrieval must finish first;
handover must settle before the next inference, and later job settlement cannot release that
other owner's reservation. No submit, poll, fetch or charge is repeated during local storage retries.

Regeneration also covers a larger ordinary destination being replaced by a smaller valid result
after normal capacity admission. Different-sized staging/destination files are cache misses;
private receipt blobs retain strict bounds/digest validation. The Linux production-factory test
requires its actual `linux-mountinfo` source and measured/quota-limited or explicitly unsupported
facts, rather than the historical unsupported-only expectation.

## Recovery

Recovery control tests (#2194) use contracts `test/recovery-policy.test.ts` and coordinator
`test/recovery/control.test.ts`. They inject crash/unknown writes, competing attempts, rolling
budgets, clock reversal, deliberate Stop/Suggest only, target changes during flush and shutdown.
Native filesystem access is needed for atomic control-file replacement. These establish the
durable gate. `test/recovery/commands.test.ts` checks flushed policy/presentation receipts,
held retry controls and failed persistence. `history-application.test.ts` sends the commands
over the authenticated host socket and verifies disk state and journal exclusion;
`remote-access.test.ts` refuses them through the real paired-device gateway. Contracts
`test/recovery-settings.test.ts` closes their argument schemas. Client `test/recovery-controls.test.tsx`
checks receipt correlation and the summary-clear confirmation, while `recovery-history.test.tsx`
checks notice mute/replay and read-only Activity navigation. Desktop `background-notifications.test.ts`
checks the separate opt-in, generic copy, focus, shutdown and Activity-only click.
`recovery/history.test.ts` traverses all 1,000 retained incidents with non-dividing page sizes,
checks stale filter/source/page-size cursors and labels failed persistence in memory. Client
`recovery-history-browser.test.tsx` checks pagination, stale reads, correlated snooze and remote
read-only controls. `recovery/export.test.ts` exports all retained summaries and poisons future
fields to verify enumeration plus the existing secret/path boundary. The authenticated host
fixture stalls a preference save while an actual owned child is running, then verifies bounded
shutdown confirms native exit without acknowledging an unconfirmed save. The supervisor fixture
ages attempts across a long live session, then exhausts the actual rolling window.

Chronological action history adds contracts `test/recovery-action-history.test.ts`, coordinator
`test/recovery/action-history.test.ts` and client `test/recovery-action-history.test.tsx`. Check
repeated outcomes for one service, same-action settlement, owner-receipt precedence, future/stale
observations, the shared 10 MiB maximum with 1,000 incidents/actions, retained unconfirmed rows,
revision/view/filter-bound pagination and clear/restart suppression without losing a new
same-millisecond action. Whole cleanup-run receipts remain bounded within the existing 64 KiB
control; failed saves retain unavailable audit and cannot grant replay. Existing actual restart
and authenticated native-cleanup fixtures verify action rows in the production composition.
Export enumerates all 1,000 action rows while excluding poisoned paths/intent/plan fields.
The Actions view issues read-only queries, keeps failures distinct from unconfirmed outcomes,
rejects stale pages and grants no repair permission. Review fixtures capture one timestamp for
preparation and expiry; a second clock read can make a nominal five-minute plan invalid on CI.
The host fixture repeats a blocked mode save: the authenticated command must end unconfirmed,
native exit must complete while the file write stays blocked, and no late saved receipt may appear.
Control faults cover a stalled read/authority write, bounded owner settlement behind that write,
no subsequent queued mutation, and unknown intent/attempt retention across reopen. A recovery-port
check releases a retained lease only after its owner confirms native cleanup, even if the control
writer remains unavailable; it does not turn that cleanup into fresh startup permission.
`test/recovery/supervisor.test.ts` additionally uses real native children to check
GPU waiting, verified replacement, queued startup exits, cancellation, policy/ownership refusal
and retained unhealthy processes. `test/recovery/application.test.ts` starts the actual host and
managed Ollama owner with a protocol fixture, verifying its flushed outcome and persisted policy.
It also updates an installed runtime through the real command with a tiny pinned archive, proving
setup owns the inference reservation and activation. `test/recovery/comfyui.test.ts` exercises
production-host recovery, isolated profile budgets, queued handover, personal-path refusal,
early shutdown fencing and failed native cleanup/reporting/retry. A blocked authorization flush
checks that clean shutdown settles its unstarted intent while preserving the spent attempt.
`test/setup/local-setup.test.ts` checks the file-change lease through writes/rechecks, failure and
release before activation. `test/ollama-engine.test.ts` checks retained installation reservations
after unconfirmed cleanup and release only after owner-confirmed stop. These establish the Ollama/ComfyUI paths, not other recovery owners, reviewed
interruption actions or successful inference. `test/job-leash.test.ts`
also verifies shared storage-reader job reuse and kernel cleanup on forced parent death on Windows.
Latest repair receipts are checked in contracts `test/recovery-policy.test.ts` and coordinator
`test/recovery/control.test.ts`: exact settled identity, restart/unknown reconciliation,
uncertain writes, retained attempts, legacy files and maximum receipts within the existing
256 KiB cap. The native supervisor case verifies its replacement produces the receipt for
the original failed generation. `test/recovery/export.test.ts` rejects injected/free-form
receipt fields and excludes execution identity; client `test/recovery-controls.test.tsx`
checks unconfirmed outcome wording without treating a past receipt as present health.
Reviewed retries add contracts `test/recovery-actions.test.ts`, coordinator
`test/recovery/actions.test.ts` and client `test/recovery-retry.test.tsx`. They cover separate
preview/approval, one-use IDs, bounded expiry, policy/target invalidation, cancellation and no
replay. Coordinator `test/recovery/supervisor.test.ts` uses the actual native supervisor in
Suggest only, checks GPU waiting and retained unknown cleanup, and `test/recovery/control.test.ts`
checks authority revalidation after queued writes. The production-host application fixture
retries a stopped managed Ollama over an authenticated socket, verifies readiness and rejects
duplicate approval; gateway fixtures include `recovery-action` in every host-only refusal.
Run the existing ComfyUI/harness/Voxa recovery suites alongside these because the executor is
shared. These are service-restoration checks, not model-quality, full storage admission or
turn-239 visual acceptance evidence.

Incident checks (#2194) use contracts `test/recovery-incidents.test.ts`, coordinator
`test/recovery/history.test.ts` / `history-application.test.ts`, and client
`test/recovery-history.test.tsx`. Faults cover notification admission before delivery, a newer
observation/mute during a write, restart identity and budget, lost scope/stale measurements,
two-reading capacity recovery with remounts, current engine identity, history caps, disk-full,
malformed/oversized files and shutdown drain. Stalled diagnostic reads/writes bound shutdown waiting and
report unavailable audit state; an already-issued atomic replacement may finish, with no further
batch or notification admitted. The native application fixture demonstrates a disk
warning before opening a world, one persistent incident and an authenticated reconnect snapshot;
history/notices never enter the world journal. Client checks prove muted warnings stay visible
and Review only navigates without a mutation command. These checks do not establish OS/toast
delivery, all lifecycle adapters, host policy commands, or final Studio visual parity.

Managed writing recovery (#2194) uses coordinator `test/recovery/harness.test.ts`,
`test/harness-runtime-change.test.ts` and `test/v2-launch.test.ts`. The native fixture assembles
the actual launcher with a protocol stand-in, starts the production host, crashes its child,
waits behind an admitted turn and reads flushed recovery control. It verifies no turn replay,
Suggest only, personal-path refusal with a retained circuit, cancellation before shutdown drain,
retained failed health/native-stop retry and runtime protocol refusal despite discovery metadata.
These tests need native filesystem/process access and make no paid request. The optional pinned
runtime check in `v2-launch.test.ts` is separate; a fixture is not a live-model qualification.
`test/harness/model-routing.test.ts`, `test/supervisor.test.ts` and
`test/application/studio-lifecycle.test.ts` cover the existing routing and lifecycle contracts.

Recovery `test/recovery/supervisor.test.ts` additionally injects early timer wakes and frozen/
reversed clocks. Recovery waits out the existing flushed intent's minimum deadline, with at most
eight wake checks, without creating another attempt or weakening `begin()` validation. The native
ComfyUI profile test exercises the same handover/restart path that exposed an early-wake CI failure.

The native writing fixture also accepts a prompt through the real adapter and exits without
emitting a terminal stream event. Confirm the local unknown-outcome event releases its turn wait
before automatic replacement, including Suggest only without replacement, with exactly one
persisted prompt marker. Credential rotation during replacement startup must confirm the old
child's exit and settle retained recovery before starting again; it cannot strand the writing fence.
`test/recovery/voxa.test.ts` uses the production host, actual Voxa client and a native protocol
stand-in to verify cancellation without replay, policy/personal ownership, compatible running
health and failed reconfiguration retaining its native handle/reservation until confirmed cleanup.
Voice package `test/recovery.test.ts` additionally drains queued synthesis, transcription and body
reads, checks reservation cancellation/disposal, and prevents WAV preprocessing from crossing a
cancelled request generation. These fixtures qualify lifecycle/protocol behavior, not live model
quality or real Voxa model loading. Run package typechecks after the final test edit.

Setup native ownership checks use `test/setup/process.test.ts` and
`test/setup/host-process-cleanup.test.ts`, with native process/loopback/filesystem access. They run
literal disposable commands, hold the ownership gate, observe a helper surviving its command's exit,
bound output, cancel and confirm exit, retain an unconfirmed process, then confirm it without replay.
Windows additionally force-kills a disposable host and verifies kernel cleanup of its command/helper.
The production host test refuses setup cleanup, verifies other native owners still stop, and keeps
minimum storage/control settlement open until the cleanup retry. `local-setup.test.ts` checks held
leases/staging, silent/interactive installer refusal, Stop/dispose, read-only listing and removal.
Ordinary POSIX process-group behavior still requires Linux CI; deliberate daemon escape and complete
runtime-owned pull space planning are outside these checks. Run affected typechecks after the last test edit.

Ming cleanup recovery uses coordinator `test/recovery/ming-cleanup.test.ts` and
`test/recovery/ming-host.test.ts`, contracts `test/ming-recovery.test.ts` and the extended
diagnostics/incident/action-history suites, plus client `test/recovery-ming-cleanup.test.tsx`
and Diagnostics navigation checks. The production host fixture uses the real Ming batch owner
with a tiny Node worker, flushed child ledger, native kernel ownership and authenticated socket.
It injects failed termination, checks a competing GPU waiter remains held, previews without
acting, then approves original cleanup and verifies process exit before release. Narration runs
once and unrelated creative bytes remain intact. Runner tests withhold the ledger flush and
refuse a later record to verify cleanup authority cannot be fabricated or reused by a new worker.
Use native process/filesystem/loopback permissions and bounded concurrency (for example two
files); no model download or actual GPU is required. These are lifecycle checks, not Python/model
quality, GPU allocation or cross-restart incident-correlation qualification. Run typecheck after
the final test edit. The full epic and actual matched turn-239 visual acceptance remain separate.

Advanced recovery settings add contracts `test/recovery-advanced.test.ts`, providers
`test/artifact-transfer-preferences.test.ts`, coordinator `test/recovery/advanced.test.ts` and
`test/queue/artifact-preferences.test.ts`, and client `test/recovery-advanced.test.tsx`.
Run the existing recovery controls, remote host-command, submission/result-storage and receipt
suites alongside them. They cover default and raised limits, actual aggregate bytes, failed
settings writes, retained stop/retry holds, same-identity retrieval after a policy change,
unchanged result filing checks, requester correlation and receipts after lowering a preference.
The Windows connected-process reader now allows thirty seconds including parent-leash startup;
the original native identity, cancellation and cleanup checks remain required. Run client tests
from the client package and typecheck consumers after the final test edit.

Recovery end-to-end/user experience checks: follow [the user-journey acceptance record](recovery-acceptance.md)
and `scripts/qualify-recovery-ui.mjs`. Use actual UI actions against its authenticated coordinator,
then inspect the saved control and restart with a fresh session. Do not substitute an injected
client snapshot or an in-memory command recorder. Coordinator `test/recovery/refresh-health.test.ts`
checks that external-service health observation does not wait for or evict creative inference;
client `providers.test.tsx` and `recovery-advanced.test.tsx` retain empty-catalogue readiness,
clear/retype and unsaved-default regressions. The record distinguishes native model results,
synthetic faults, browser/device limits and still-open acceptance.

## System status (master turn 241; System 240 review)

Run contracts/coordinator/desktop `system-resources.test.ts`, coordinator
`system-resources-application.test.ts`, and client `system-panel.test.tsx`, `chrome.test.tsx`
and `settings-diagnostics-refresh.test.tsx`. Run client tests with `packages/client` as cwd.
The transport fixture needs ordinary native filesystem/loopback access for atomic temporary
world writes and authenticated WebSockets. The resource unit tests inject missing, reversed,
future/stale and uncooperative measurements, plus retained cleanup failure. They run no models
and fill no disk. Existing owned-process lifecycle tests qualify the reused GPU reader's job,
parent-lifetime and native cleanup boundary. Typecheck affected consumers after final test edits.

The deterministic actual-component review is built by
`node design-system/system-status-240.native-build.mjs` and served by
`node design-system/system-status-240.serve.mjs`. Compare native SystemPanel/AppChrome/PageSheet
against approved System master turn 241 at desktop/tablet/phone/reduced height in light/dark.
Its `system-status-240.*` URLs remain stable after the Branch Map 240 identifier collision. Verify fixed
header/footer, independent body scroll, native modal Tab/Escape/focus return, unavailable/stale
readings, no refresh-time future-clock flicker and the existing Diagnostics handoff. This fixture
is separate from live-host collection and packaged Electron/physical-device keyboard acceptance;
see [system status](system-status.md).

## Setup, local models and engines

Managed local runtime checks are listed in [Managed local runtimes](managed-local-runtimes.md#validation).
Use native Windows process/loopback access for the supervisor, Ming cancellation and file-handle
fixtures; sandbox IPC refusals do not establish an application regression. Model qualification
is offline and separate from these lightweight native lifecycle tests.
The [Ming integration checks](managed-local-runtimes.md#validation) cover complete model installation,
voice reference words, queue identity, chunking, controlled refusal and packaged worker resources.
The standard-library worker checks run with `python -I -B scripts/test-ming-worker.py`, including
whole-batch dependency planning, declared stream sizes and audio refused before writing. These
run on both CI platforms without a model or GPU; Node tests exercise the host seams without
model downloads. Native tests must also check confirmed process
exit and GPU-lane release; a returned WAV alone does not prove a complete reading.
`test/ming-process.test.ts` uses the real gated native executor with a lightweight Node fixture:
the same Python command preparation, stripped environment, private working directory and log,
ordinary helper surviving parent exit, failed cleanup retention and later GPU confirmation.
It also checks failed batch settlement refuses replacement until an owner retry succeeds.
`test/ming-speech.test.ts` checks exact batch retention, cancellation before native admission,
host access after native exit, and a real worker whose failed termination leaves its private
inputs intact until later confirmed cleanup. Original voice files and model files are not targets.
`test/local-gpu.test.ts` also proves a newly authorized reading confirms retained cleanup before
submission, never replays the old reading, and stays held after another failed confirmation.
These fixtures require no model download and do not establish narration/inference quality.

Ming storage admission adds `test/storage/ming-batches.test.ts` and `test/ming-owner.test.ts`.
Run with native filesystem/process access. Tests cover shared/separate destination volumes,
fresh admission after the GPU wait, known input consumption, uncertain native writes, cache
growth cancellation of a real bounded worker, an abandoned metadata read retaining its lease,
and original-host/job reconciliation after force-closing a disposable Windows host. Inspection
must not create a missing job, accept a session-local alias or clear a live/unknown owner.
`test/ming-speech.test.ts` checks low-space rejection before input copying and an actual worker
whose failed cleanup retains its disk reservation until confirmed exit. Python worker tests
also reject an expanded byte/entry count beyond the admitted lock before any extraction.
Windows job reconciliation tests skip elsewhere; the managed Ming reader remains Windows x64.
These tests do not qualify every native generation owner or guarantee a polling estimate cannot
be overrun. Actual-model checks must separately verify reservations, cache growth and cleanup.

Installation journeys (SPEC-016 R-21–R-28, approved turns 242–244): coordinator
`test/setup/onboarding.test.ts`, `test/setup/onboarding-wire.test.ts`,
`test/world/import-world.test.ts`, `test/world/sample-world.test.ts`, and
`test/ollama-engine.test.ts`; desktop `test/workspace-location.test.ts`; client
`test/onboarding.test.tsx`, `test/launch-lifecycle.test.tsx`, and `test/launch-remote.test.tsx`.
Run client tests from `packages/client`. The wire test exercises the authenticated coordinator
and filesystem across restart, including manual entry without any AI service. The response
test uses a protocol fixture; it makes no paid request or download. Browser acceptance compares
the actual `/setup` and empty Worlds screens with approved turns 242–244, including narrow
widths and unavailable choices. Desktop folder selection/relaunch and provider sign-in remain
distinct native acceptance checks.

Install journeys 242–244 begin with optional acquisition and manual startup. From
`packages/coordinator`, run `node --import tsx --test --test-concurrency=1
test/setup/local-setup.test.ts test/setup/local-ai-readiness.test.ts
test/setup/catalogue-invariants.test.ts test/setup/comfyui-setup.test.ts` with native temporary-file
access. These fixtures verify no unselected startup downloads, selected-file reuse after restart,
queued Skip, active installer ownership and unchanged service health. From `packages/client`, run
`node --import tsx --test test/launch-lifecycle.test.tsx test/launch-remote.test.tsx
test/downloads.test.tsx test/engine-panes.test.tsx` for manual entry, background transfers and the
retained disconnected-core barrier. Pair these acquisition checks with the onboarding tests above;
provider account/model qualification and native installed acceptance are distinct checks.

## Local image generation

Local Krea 2 image generation has an opt-in GPU check and offline custom-node installer tests;
see the [Krea 2 integration guide](krea2.md). A returned PNG must be inspected visually: provider
success alone does not establish usable image quality.

Local Qwen Image 2.1 runs on the ordinary engine and has an opt-in provider GPU check; see
[Qwen setup and validation](qwen21.md).

## Optional local audio listener

See [audio listening](audio-listening.md) for host setup, focused tests and the live-quality
boundary. CI shard 1 on Windows/Linux runs the stdlib Python worker protocol test without weights
or GPU. The ordinary coordinator suite includes listening schemas, canonical waveform handoff,
native Stop/output bounds, lease/source revocation, MCP and schema-81 replay. Actual music,
perceived-emotion and voice-delivery accuracy requires an installed-model smoke and human review.

## Writing engines and model control

Run the adapter package suites plus coordinator `test/harness/`, `test/v2-launch.test.ts`,
and client `test/harness-model-controls.test.tsx`, `test/agents.test.tsx`,
`test/settings-general.test.tsx`, `test/production-setup.test.tsx`. Catalog tests cover
canonical/legacy references, discovery failure and retry, precedence and Stage image capability.
Adapter tests exercise captured settings, confined tool access, cancellation and final-turn events.
OpenCode discovery tests require v2 2.2.5 and prove a v1-only installation cannot launch.
Coordinator `test/studio-server.test.ts` also proves the real Node composition can satisfy the
mandatory readiness gate with explicitly selected healthy ComfyUI and Ollama services.

For an OpenCode v2 pin change, stage the exact runtime and qualify the actual binary:

```powershell
npm run prepare:opencode2 --workspace @arke-studio/desktop
$env:ARKE_TEST_OPENCODE2 = (Resolve-Path apps/desktop/build-resources/opencode2/opencode2.exe).Path
node --import tsx --test packages/adapter-opencode/test/v2-input-protocol.test.ts packages/adapter-opencode/test/v2-image-protocol.test.ts packages/adapter-opencode/test/v2-copilot-protocol.test.ts packages/adapter-opencode/test/v2-operational-protocol.test.ts packages/adapter-opencode/test/v2-engine-defaults-protocol.test.ts packages/coordinator/test/v2-launch.test.ts packages/coordinator/test/studio-assistant/pinned-native.test.ts packages/coordinator/test/studio-assistant/provider-bridge-native.test.ts packages/coordinator/test/studio-assistant/transient-native.test.ts
# The outgoing release's executable, extracted from its own package, makes the profile to upgrade.
$env:ARKE_TEST_OPENCODE2_PREVIOUS = 'C:\path\to\previous\opencode.exe'
node --import tsx --test packages/adapter-opencode/test/v2-profile-upgrade-protocol.test.ts
Remove-Item Env:ARKE_TEST_OPENCODE2_PREVIOUS
$env:ARKE_OPENCODE2_CMD = $env:ARKE_TEST_OPENCODE2
$env:ARKE_LIVE_HARNESS = '1'
node --import tsx --test packages/adapter-opencode/test/live-credential-store.test.ts
Remove-Item Env:ARKE_LIVE_HARNESS, Env:ARKE_OPENCODE2_CMD, Env:ARKE_TEST_OPENCODE2
npm run verify:licenses --workspace @arke-studio/desktop
npm run smoke:main --workspace @arke-studio/desktop
```

The tests use disposable profiles, a scripted localhost provider and synthetic credentials.
They verify authenticated launch, the exact server version, native Ollama discovery with an endpoint-only configuration, pinned
agent/model configuration, Copilot discovery held pending with no early inference and a native
Claude Messages response after the route settles, a file-tool loop, outside-directory denial, final text/usage, approval
confirmation, and durable key add/restart/removal. They make no paid requests and do not qualify
live cloud-provider inference or OAuth sign-in. Ordinary CI skips the native probes; its protocol
fixtures still run. The [inbox evidence](conversation-inputs.md#opencode-v2-inbox) does not qualify
native steering.

`v2-engine-defaults-protocol.test.ts` covers what the engine does unasked. It pins the exact tools
a read-only and a writing agent receive, in a git repository, because the engine counts the whole
repository as inside a session: `execute`, `session_move` and `worktree_create` must reach nothing,
`edit` must stop at the session directory and `worktree_remove` must stop at the same rule. It also
checks that a reply the engine continued past an output limit or a dropped stream is reported whole,
that a sealed session refuses that continuation with one provider request, and that the default-on
image tool stays away from roster agents, with a control agent proving the tool is really offered.
`v2-operational-protocol.test.ts` adds a decoy plugin, skill and MCP server to the profile, since
each has its own managed-policy action that allows by default.

`v2-profile-upgrade-protocol.test.ts` covers what a pin change does to a person's existing sign-ins.
The outgoing release makes the profile: a stored key, a conversation and a hand-written OAuth row.
The pinned release must then list both connections, read the conversation, continue it and leave
the credential bytes unchanged. It finishes by reopening the upgraded profile with the outgoing
release and printing what happens, which is evidence rather than a requirement: 2.0.26 launched on
a profile 2.2.5 had migrated, listed both connections and read the conversation. It uses synthetic
credentials, so it does not prove a vendor still honours a real sign-in.

OpenCode image changes also run `packages/adapter-opencode/test/v2-images.test.ts` and the
coordinator's `test/world-chat/images.test.ts`. Verify that cloud aliases exposed through a
loopback Ollama server remain cloud destinations: only bounded read-only model metadata
with local architecture and no upstream route can qualify local inspection. Redirects,
unknown/oversized metadata and cancellation must never send media or authorize locality.
The exact-binary image probe above uses an
isolated scripted vision provider and MCP server to verify decoded pixels from both inline
PNG attachments and direct `view_image` results. Native MCP registration is asynchronous;
the probe allows bounded ordinary reads while the direct tool catalogue settles, without
enabling Code Mode or widening the agent's permissions. It asserts the measured local
Ollama endpoint and does not establish image comprehension, video motion or audio quality.

Discovery/launcher regressions also reject older and newer v2 versions with no fallback,
retain the installed version and required pin in the unavailable reason, and create no child.

For the bundled OpenCode Copilot startup race (#1696), run adapter-opencode's package suite
and coordinator `test/harness/session-files.test.ts`. Adapter `test/v2-model-readiness.test.ts`
scripts the scoped catalogue protocol: global-ready/location-pending,
separate Beats/Continuity/Cast locations, default/fallback choices, 503 warm-up, unsupported or
missing routes, cancellation, deadlines and incorrect scope. It verifies no prompt is sent
before readiness and failed creation retires the unpublished session. These fixtures make no
vendor calls; they do not prove account connectivity or repair a permanently failed runtime sync.

Host lifecycle checks include coordinator `test/harness/owned-child-linux.test.ts` and
`test/harness/owned-child-windows.test.ts`. They use real native processes on their respective
platforms: the Linux cases sweep a long-named executable and its helpers after an uncatchable owner exit;
the Windows case creates a helper between snapshots, after a failed leash, and checks cleanup
after its parent exits. Both platforms are needed to verify these ownership boundaries.

The Codex real-binary protocol test is opt-in:

```powershell
$env:ARKE_CODEX_SMOKE_COMMAND = "C:\path\to\codex.exe"
$env:ARKE_CODEX_SMOKE_CATALOG = "C:\path\to\model-catalog.json"
npm test --workspace @arke-studio/adapter-codex
```

The catalog file contains the app-server's model metadata (`{ "models": [...] }`), without
credentials. The test creates an isolated profile and a scripted localhost Responses provider;
no paid generation request is sent. It verifies actual model-visible tools and direct image
delivery for the catalog's model profiles. Ordinary CI uses the deterministic protocol fixtures.
For host changes also run `npm run smoke:main --workspace @arke-studio/desktop`.
After building, `node --import tsx apps/desktop/scripts/smoke-harness-models.mjs` checks
the real sandboxed file-page controls, saved agent/production models, reload and pending engine
selection against a real coordinator with scripted discovery. It makes no generation call and
retains screenshots in its printed disposable directory for visual inspection.
Set `ARKE_SMOKE_CATALOG_DELAY_MS=1500` to also exercise model selection and saving while
catalog refreshes temporarily disable those controls.

Codex image changes run adapter-codex `test/adapter.test.ts`, providers
`test/codex-client.test.ts` and `test/manifest.test.ts`, contracts `test/provider-plans.test.ts`,
coordinator `test/harness/codex-image-runner.test.ts`, `test/spec008/codex-image-startup.test.ts`,
`test/queue/dispatcher.test.ts`, `test/application/story-media.test.ts`, `test/world-chat/generation-quotes.test.ts` and the audiobook
picture/illustration suites. Client coverage includes `test/dispatch-bar.test.tsx`,
`test/providers.test.tsx`, `test/queue-toaster.test.ts`, Bench, founding-build and audiobook
picture tests. The ordinary suites use fixtures and consume no account allowance.
The shared-connection cancellation fixture keeps its second image pending until the first thread
is unsubscribed. This establishes a live peer at cancellation without relying on a 20 ms timer;
it preserves both the second-image result and connection-readiness assertions under Windows load.
Startup coverage holds the Codex probe pending while the transport opens, then verifies that
the real founding-service wiring accepts validated external sign-in without a stored API key.
For a live check, use an installed Codex with ChatGPT sign-in and a synthetic one-image reference;
verify the returned image visually and stop the adapter in `finally`. Record only the version,
image-item field names/types, byte count and MIME type, never account details or image payloads
in test logs. The Windows 0.160.0 check for PR 1554 verified base64 PNG output and reference
preservation. Quota refusal is fixture/protocol coverage, not a deliberately exhausted account.

Missing writing tools (#1749): adapter `test/v2-world-tools.test.ts` checks bounded MCP evidence,
failure isolation and shutdown; `test/v2-private-sessions.test.ts` covers private trace exclusion.
Coordinator `test/world-chat/retrieval.test.ts` and `test/application/conversation-authoring.test.ts`
check the actual served catalogue and run correlation. With `ARKE_TEST_OPENCODE2` pointing to
the qualified native executable, adapter `test/v2-image-protocol.test.ts` also inspects the direct
MCP tool in a local fake provider's requests across three turns of the same session. It uses an
isolated profile and makes no paid requests. This does not establish Copilot compaction behavior
or explain a model's historical missing-tool claim.

## Studio operational session boundary

Run contracts `test/confinement.test.ts` and coordinator `test/harness/operational-confinement.test.ts`,
`test/harness/session-files.test.ts` and `test/local-gpu.test.ts`. Native filesystem access is needed
for role-root identity, preparation writes and the existing host/queue cleanup cases. Operational
tool refusals are exercised through the actual OpenCode v2, Claude and Codex gates, including
research enabled and rewritten briefs. Configuration tests inspect what reaches adapter preparation
and pin the same operational role at creation, excluding world/author notes, query URLs, skills
and other-role overrides. GPU tests verify background sessions wait behind normal creative work,
preserve FIFO within each priority and cancel without releasing the admitted owner's lane.
These tests make no model call and do not qualify the production Studio integration, repair
registry, cloud/spend authorization or matched turn-239 visual gate.

Run coordinator `test/studio-assistant/*.test.ts` for the conversation core and private owner. Its native
file-backed/protocol fixtures verify bounded private history, interrupted phase reconciliation,
closed evidence and delegation, one-use nonlocal payload approval, route/generation fences,
late shutdown suppression, retained unknown model ownership and explicit draft-only handoff.
The composition case joins the actual conversation store, service, session runner and shared
GPU wrapper behind admitted creative work. It uses a synthetic protocol adapter, not a live
model. Native filesystem access is required for flushed atomic replacement. These tests establish
the core boundaries; they do not prove production model-route/spend or UI integration, provider spend
approval, live explanation quality, reviewed repair execution or visual parity.
Review regressions run through model validation, shared GPU and runtime-change wrappers in
production order: changing the route/locality or process generation during the GPU wait must
prevent the native send, and cancelling a queued turn must permit a new independent request
without releasing admitted creative work. Missing lifecycle revisions are refused. OpenCode
`test/v2-adapter.test.ts` verifies the concrete revision changes on confirmed exit/disposal;
`test/harness-runtime-change.test.ts` checks guarded sends cannot bypass runtime replacement/
recovery admission and that a rejecting final fence makes no native call.

Private-channel checks use coordinator `test/studio-assistant/transport.test.ts`, the existing
`test/transport.test.ts`/`test/remote-access.test.ts`, contracts `test/studio-assistant.test.ts`
and client `test/studio-assistant-transport.test.ts` (run client tests from that package).
They check two authenticated sockets, per-connection sequencing, initial reconciliation,
closed/refused reply capabilities, host-only paired-browser refusal, strict command bounds
and exclusion from common client state. Reconnect sends no private history automatically.
Client `test/studio-assistant.test.ts` covers retained drafts/model choices, repeated send
presses, correlated create/send, late receipts and observation-only reconnect. The component
suite `test/studio-assistant-view.test.tsx` mounts the production provider and titlebar to check
lazy private watch/unwatch, focus return, prompt-only draft changes and disclosure-specific
cloud consent. `test/global-chat.test.ts` checks named draft staging, exact replacement review
and capture/creation holds. Run from `packages/client`, then run the client typecheck after the
last test edit. These DOM/protocol checks do not establish native model operation or rendered
turn-239 parity. Do not replace required visual evidence with source/CSS assertions.
Private dictation adds contracts bounds to `test/studio-assistant.test.ts`, real two-socket
coordinator/sidecar composition and single-flight/disconnect checks to coordinator
`test/studio-assistant/host.test.ts`, and captured-draft/late-transcript checks to the client
`test/studio-assistant.test.ts`. Client `test/studio-dictation.test.tsx` exercises the actual
capture component with a synthetic MediaRecorder, including permission after close, stopped
tracks, oversized recordings and its measured one-minute timer. It makes no microphone/model
request. The ordinary Chrome `test/composer-row-layout.test.tsx` checks the shared microphone
presentation at narrow widths; it neither reads the approved master nor establishes parity.
Adapter `test/v2-private-sessions.test.ts` uses a native loopback protocol server to check
prepared-role admission, one-use exact-session observation, exclusion from shared events/trace,
private backend error echoes and native rejection of unexpected permissions (including attempted
grants). The Studio runner suite refuses missing isolation/observer capabilities; its actual GPU
wrapper composition excludes both private native responses and synthesized waiting activity.
Run alongside the existing v2, Studio, GPU, model-routing and runtime-change suites with native
loopback/filesystem access. These fixtures make no live-model or paid request and do not prove
complete route/spend or unknown-inference cleanup qualification. Client Bench/chapter/Generate/
scene regression suites check contextual access independently from Studio. The real-browser
`audiobook-show-layout.test.tsx` checks titlebar separation and 44px touch targets with long titles.
Private ownership regressions use coordinator `test/local-gpu.test.ts` (at the test root),
`test/harness-runtime-change.test.ts` and `test/studio-assistant/*.test.ts`, plus the adapter's
v2 suites. `studio-assistant/native-owner.test.ts` drives actual v2 HTTP/SSE and the production
model-validation/GPU/runtime wrapper order: an echoed send error and Stop acknowledgement
must keep ownership; a late native completion retires the original turn, then the next engine
still waits for normal unload. Other cases cover exact trusted cleanup, prototype capability
receivers, stale-generation interrupts, missing proof, single-prompt private sessions and
private late-settlement notification without transcript replay. Combine with model-routing,
recovery/harness and v2-launch tests for the native gate. These use scripted local providers,
not physical model-memory measurements; the optional pinned-native launch case is separate.
Set `ARKE_TEST_OPENCODE2` to the staged or installed **2.2.5** executable and run adapter
`test/v2-operational-protocol.test.ts` alongside `test/v2-operational-config.test.ts` for the
actual native operational policy. It launches a fresh credential-free temporary profile and a
scripted loopback provider, counts every model request (including automatic helpers), checks
zero tool schemas and probes direct native read/unknown-tool denials without the adapter's
permission backstop. It makes no paid or real inference request. Run the existing
`test/v2-input-protocol.test.ts` with the same executable to retain ordinary writing/tool-loop
qualification. The pinned 2.2.5 installed executable passes both; production Studio destination,
full payload/persistence and spend qualification remain separate gates.
Adapter `test/v2-private-destination.test.ts` uses native HTTP/SSE plus a scripted model-metadata
server. It checks session/variant/role/location and scoped catalogue agreement, opaque frozen
proofs, matching metadata authentication, cloud forwarding, final dispatch fencing, changes
during metadata I/O, unknown transports/options, redirects, bounded responses, cancellation and
generation loss. A failed proof must send no prompt and must not cross the admitted dispatch
fence. The exact-binary operational test also verifies the pinned native session/default variant,
actual Ollama settings shape and route proof before a single zero-tool request per role.
Prepared-session tests preserve prototype capability receivers. These checks qualify the native
capability. Coordinator `test/studio-assistant/native-route.test.ts` combines actual native
HTTP/SSE, model metadata, the runner and production wrappers: native proof precedes approval,
both identities enter its digest, either nonlocal verdict requires consent, and a route change
while queued refuses before dispatch without retaining unsent GPU/runtime admission. Missing
native proof/fence cannot fall back to the host claim. Opt-in `pinned-native.test.ts` runs the
same runner through the shared actual 2.2.5 launcher, a credential-free profile and scripted
provider, checking one approved zero-tool completion, settlement and private trace exclusion.
An earlier unguarded 2.0.26 probe measured three provider requests after two HTTP 503/429 failures
despite one application approval/dispatch. The fixed Arke control now refuses native retries:
success, HTTP 503/429/400 and an uncertain dropped socket each produce exactly one request.
The scoped transient plugin must be active at its expected source before dispatch and after its
API result. Sealed private requests use `/generate`, leaving no native user/assistant rows even
on failure. The runner retains unknown GPU/runtime ownership through Stop without application
replay. Success also verifies the exact control/config files and empty turn directory
are retired. Other SDK transports, production spend/payload and physical cleanup remain gates.
Set `ARKE_TEST_OPENCODE2` for that test; it makes no real inference or paid request. Production
host attestation still defaults to refusal. These checks do not prove complete cloud payload,
spend, native transcript retention or physical backing-inference cleanup requirements.
The separate opt-in `test/v2-launch.test.ts` native case poisons inherited OpenCode authentication,
DB/config and XDG cache/state controls using a second disposable synthetic profile. It requires
healthy launch, the DB under Arke's profile, unchanged synthetic personal bytes and no cache/state
or DB sidecars in that second profile. A server-only fix is insufficient: the real `--version`
discovery probe also initializes native paths. Adapter discovery tests cover environment delivery
through configured, PATH and bundled candidates. Pure launcher tests cover mixed-case native/
telemetry controls, pin-owned update/SDK-telemetry flags and preserving the parent environment.
These checks do not establish all native log/telemetry behavior or private transport trace isolation.
Adapter `test/v2-private-retirement.test.ts` verifies completed/unsent exact-session retirement,
refusal of unknown inference/Stop acknowledgements, original server/authentication binding,
changed owner fields/generation, both native absence checks, idempotent retry, finite private
admission and late-event/cache/trace exclusion. The pinned operational fixture verifies actual
2.2.5 session and message endpoints return 404 after the capability succeeds. The pinned runner
fixture also runs bounded native retirement before settling private admission. Coordinator
`native-route.test.ts` retains the durable Studio request/reply and unrelated creative bytes
through failed native deletion, blocks further inference without holding GPU memory, then
reconciles only that retired copy without another prompt. Prepared-session tests preserve the
retirement capability's native receiver. These are logical API-retention checks, not secure
database/WAL/log erasure, cross-restart cleanup or financial/payload qualification.

Adapter `test/sse.test.ts` checks per-frame UTF-8 limits across arbitrary chunk/delimiter
boundaries, many valid frames in one chunk, malformed input, sanitized size errors and abort
without waiting for an uncooperative cancellation callback. `test/v2-private-payload.test.ts`
checks the 192 KiB decoded private response limit, split surrogate pairs, delta coalescing,
64-event/control bounds, metadata limits, native error/end redaction, unscoped-error exclusion
and refusal of missing/oversized final retrieval without accepting partial text on the unsealed
comparison protocol. The native-route composition holds unknown GPU/runtime ownership after
an invalid transient result, ignores native SSE/cache completion and requires matched trusted
physical cleanup before release. These make no model/paid
request and do not establish complete native payload disclosure, spend or subprocess persistence.
The same suite checks cached rows after an observed private error cannot become completion
proof during reconnect, and private unknown event names cannot reach common dead-letter
diagnostics. Neither a refused response nor a Stop acknowledgement releases unknown inference.
Missed-failure reconnect cases require the newest assistant's error-free `finish: "stop"` before
publishing private text, even when a failed row has a completed timestamp and plausible JSON.
Truncation, native tool requests, inconsistent error metadata and missing finish refuse; a newer
unfinished assistant cannot reveal an older complete row. Ordinary authoring keeps its prior path.

`test/v2-private-control.test.ts` checks the fixed control code, literal integration policy,
ordinary-file compatibility and refusal of glob-bearing paths. Native-destination cases reject
missing/failed/duplicate/extra/wrong-source/oversized or unscoped plugin metadata, control loss
during metadata I/O, and direct private sends without active control. Coordinator
`test/harness/private-files.test.ts` verifies exact captured-byte retirement, changed/creative
file preservation, successor generations, unsent failure, traversal refusal, directory links and
uncertain unlink/reconciliation. No generic scratch/history deletion is exercised or authorized.

The pinned Studio runner now compares the complete provider JSON to its reviewed system/prompt,
4,096-token cap and closed stream/storage fields, and checks native directory/session identifiers
are absent. A changed config manifest fails its digest before approval or provider traffic.
An injected HTTP-hook refusal produces zero requests and no native user/assistant transcript
while the unknown owner remains retained. `runner.test.ts` additionally reproduces caller mutation
across authorization and verifies immutable capture; native destination support without the
explicit payload or transient capability refuses before creation. Control tests cover prompt-as-data/code
separation and manifest bounds. Contracts and client approval tests verify bounded system/cap
disclosure inside the existing private review. Full client tests still use the client cwd.
These checks qualify the pinned body enforcement, not arbitrary SDKs or native metadata:
the native transport adds `b3`/`traceparent` after the HTTP hook. Managed-origin, remaining
network metadata, spend, raw persistence and physical/durable cleanup stay separate gates.

Run adapter `test/v2-transient-control.test.ts` for the separately identified transient control.
It executes the exact emitted code and checks canonical response/header reconstruction, closed
finish/tool/refusal/model policy, UTF-8/body/text/frame/read bounds, unknown missing usage,
options mutation, one transmission/response, generic failures and nonblocking cancellation.
With `ARKE_TEST_OPENCODE2` set, coordinator `test/studio-assistant/transient-native.test.ts` runs
eleven direct `/generate` scenarios through the shared pinned launcher and a scripted provider.
Unguarded truncation returns HTTP success; guarded truncation/tools/missing termination/wrong
model/oversize/400/429/503/socket loss refuse without retry. Messages stay unchanged. Scans of
the complete bounded synthetic profile before and after native exit find no transient system,
prompt, reply or provider-error markers; retired prompt-path markers in WAL prove the detector
is live. This is finite Windows profile evidence, not secure erasure or arbitrary-platform proof.
Sealed private adapter dispatch now uses that guarded API. `v2-private-transient.test.ts` checks
strict result/HTTP/text/deadline bounds, post-result control loss, one dispatch, SSE/cache exclusion
through reconnect, Stop-before-send, retained unknown faults and late qualified completion after
Stop. An ordinary-session sentinel proves injected native SSE was consumed. `native-owner.test.ts`
checks actual wrapper-order GPU/runtime handover: fake SSE cannot release a stopped owner; its
late guarded API result permits normal handover without publishing a late reply. Pinned runner
fixtures measure that behavior after a real interruption acknowledgement and scan the bounded
native profile for system/prompt/reply/error copies through native exit. Ordinary writing and
unsealed comparison ports retain their existing prompt path. Production host attestation remains
closed; native HTTP bridge allocation precedes the response hook, so passing its admission
bounds does not prove bounded upstream native memory, full financial policy or all platforms.

After building, `node --import tsx apps/desktop/scripts/smoke-transport-flow.mjs` checks a real
hidden sandboxed Electron file page and built preload, including a correlated private reply,
history negotiation/reset, hidden capability and authenticated media range. No model, paid
request or approved design-master rendering is involved.
`host.test.ts` additionally runs the production coordinator with a synthetic host model: private
history survives world opening/restart, wrong/duplicate cloud approvals cannot dispatch, and
non-requesting sockets/common state receive no transcript. Held history I/O returns unconfirmed,
keeps its pending admission, permits cancellation and cannot start late work after stop.
`store.test.ts` holds an actual atomic write through bounded shutdown, then verifies replacement
history waits for its settlement before reading/saving. The same-path barrier is not a multi-host
lock. These tests do not qualify real model-route/spend/trace privacy integration or the dialog.

Private Studio reply playback uses contracts `test/studio-speech.test.ts`, voice
`test/private-speech.test.ts`, coordinator `test/studio-assistant/speech.test.ts` and
`speech-host.test.ts`, `test/voice/private-speech.test.ts`, and client `studio-read-replies`
and extended Studio conversation tests. The production host fixture uses its actual private
RPC and Voxa client with a tiny synthetic HTTP voice server, without opening a world. It checks
authoritative reply-only resolution, 450-character parts, exact source/voice binding, no model
replay, unchanged chat history, no audio cache file, no common voice event and no data to the
second authenticated socket. It requires native filesystem/loopback access; it does not run
Kokoro, prove voice quality, physical cleanup or private sidecar profile erasure.
Streaming client faults cover declared/actual size, fragment bounds, redirect refusal, literal
loopback pinning and cancelled body cleanup retaining the original synthesis/runtime ownership.
Host tests cover requester-bound cancellation, a retained unconfirmed producer after timeout,
archive revocation and late-audio suppression. Client tests exercise the shared app player,
sequential pull, one latest unsent reply waiting behind the current read, history/visibility/reconnect baselines, different playback taking over, local
narrator changes before the first part, and refusal of cloud/world-bound voices. Read replies
and explicit Listen are currently qualified for the app's selected local Kokoro narrator;
they do not silently substitute another reader. Other private speech engines/nonlocal consent,
remaining dialog controls, native inference qualification and matched turn-239 visual acceptance
remain separate work. Run typecheck after the final test edits.

Studio text documents use contracts `test/studio-assistant.test.ts`, client
`test/studio-documents.test.ts` and the extended Studio conversation/view suites. They cover
UTF-8/binary refusal, bounded slices/aggregate encoded bytes, original draft ownership,
close/reconnect/timeout suppressing late insertion and later file reads, explicit immutable Send,
private preview/removal, and unconfirmed requests without replay. Run client tests from
`packages/client`. Coordinator `test/studio-assistant/service.test.ts` and `host.test.ts` cover
complete per-phase cloud disclosure, specialist exclusion, authenticated two-socket isolation,
shared-state/journal exclusion and private history across actual host/world reopen/restart.
The host uses a synthetic model port, so these tests do not qualify native model activation or
multimodal/Office extraction. No arbitrary file is opened by the coordinator. Run full typecheck
after final test edits; production build and sandboxed file-page transport smoke remain required.

Candidate private provider transport uses coordinator `test/studio-assistant/provider-bridge.test.ts`
and runner/native-route/host regressions, plus adapter `test/v2-private-control.test.ts` and
private destination/payload/transient/retirement tests. The loopback fixtures require native
filesystem/socket access and cover one exact approved body, private authentication, metadata
stripping, declared/actual/fragment bounds, failed body cancellation, startup/shutdown and original
cleanup capability retention. A bridge factory cannot replace absent host-origin proof.
With `ARKE_TEST_OPENCODE2` explicitly set to the pinned 2.2.5 executable, run coordinator
`test/studio-assistant/provider-bridge-native.test.ts` and `pinned-native.test.ts` with bounded
concurrency. They use disposable native profiles and a synthetic Ollama HTTP endpoint, not an
installed model or personal profile. The new cases exercise actual runner/configuration transport,
one native request, success versus upstream overflow, preserved unknown GPU ownership and bounded
full-profile marker/capability scans before/after owned native exit. The original transient suite
remains a separate regression. Missing binary skips these optional native cases; synthetic tests
or Windows-only native results do not qualify other platforms, managed socket/process identity,
live-model memory, full tracing/spend/result persistence or default production activation.

Managed provider origin uses coordinator `test/local-ai/connection-origin.test.ts`,
`managed-ollama-transport.test.ts` and `managed-provider-bridge.test.ts`, plus `ollama-engine.test.ts`
and supervisor lifecycle/recovery regressions. Run with native process/socket/filesystem access
and bounded file concurrency (two). The real Windows reader checks the established socket before
any HTTP bytes and refuses a healthy impostor on the managed port. HTTP tests confirm the same
client port reaches the provider, bounded response reconstruction, closed destinations/headers,
no retry, Stop/timeout/late-proof retention and actual request/response/socket drain. The managed
service fixture copies one disposable Node executable to its temporary runtime path and exercises
the real supervisor, version gate, private bridge approval, installation/replacement and explicit
personal override. It downloads no model, uses no personal profile and allocates no GPU. On
non-Windows hosts, composition/protocol tests explicitly inject proof; the default native port
still refuses and Windows native cases skip. These tests are not actual OpenCode-plus-managed-
provider, binary integrity, live Ollama, physical GPU or cross-restart qualification. The real
managed qualification below and actual turn-239 matched visual acceptance remain separate. Run coordinator
typecheck after the final test edit.

Private writer qualification uses coordinator `test/harness/managed-writer-transport.test.ts`,
`test/studio-assistant/runner.test.ts`, `test/harness/session-files.test.ts` and adapter
`test/v2-private-writer.test.ts`, alongside existing private route/payload/transient/retirement
checks. They cover directory/session/auth/prompt confinement, no ordinary-session adoption,
captured method receivers, stale owner refusal, native 204/404 handling without raw errors,
Stop before transmission versus retained completion, and original files after failed creation.
Provider transport tests additionally check two prepared unwritten sockets, exact one-use port
identity, fresh later metadata, idle closure and retained cancelled preparation. The native
one-second discovery deadline is checked against the actual pinned binary's embedded source;
preparation moves process proof outside that window without caching metadata or retrying.
With `ARKE_TEST_OPENCODE2` set, `test/studio-assistant/provider-bridge-native.test.ts` includes
real bundled-writer and bundled-writer plus managed-provider cases. They isolate the native
profile and use one disposable Node image for the provider, checking one exact request after
approval, stripped native headers and full bounded marker/capability scans before/after exit.
Run these native cases with file concurrency one. Qualified writer creation is bounded at
sixty seconds; scoped metadata and retirement at thirty seconds. Its independent generation
observation defaults to five minutes (at most fifteen), separate from requester Stop; provider
HTTP retains its three-minute ceiling. Ordinary/unqualified ports keep their prior bounds.
These fixtures do not qualify live model/GPU output or release, binary provenance or
cross-restart cleanup. Real-model/normal-host qualification below is separate, and actual
master parity remains open. Run affected workspace typechecks after the final test edit.

Private bridge Stop/retirement checks additionally exercise a real bound HTTP address: seal
refuses new work while a competing listener cannot bind that port, retains an already-sent
completion, and prevents a partially received body or proof-waiting provider request from
dispatching after Stop. Runner tests retain the original captured refusal/cleanup methods,
private files and address through unknown inference, failed native retirement and failed
creation/HTTP cleanup. A successful native retirement is not repeated through an already
closed writer when bridge cleanup needs another attempt. These protocol/lifetime checks and
normal pinned-binary completion are finite evidence. The additional pinned Stop scenario holds
a managed synthetic provider response, cancels the requester, refuses a replacement listener,
and confirms that actual writer exit alone releases neither the address nor the GPU reservation.
After original provider process cleanup, the existing host-only confirmation retires captured
local native state without querying a dead or replacement writer; the test verifies port/lane
release, exact private-file retirement, one upstream request and private profile scans.
Adapter retirement regressions separately cover exited versus disposed owners and a healthy
replacement receiving no request. Runner tests retain pending creation/files until the late
original owner receives the captured cleanup confirmation. This finite Windows synthetic
qualification does not establish live-model GPU cleanup, cross-restart or other-platform acceptance.
`test/supervisor-origin-cleanup.test.ts` verifies native confirmed Stop versus ordinary Stop,
failed cleanup/retry, forged origin refusal and replacement-generation isolation. Runner checks
bind immutable original writer/provider cleanup proof, retaining unknown or incomplete outcomes.
The pinned Stop scenario now uses those actual captured witnesses rather than a manual combined
confirmation. `test/studio-assistant/owner-shutdown.test.ts` opens an authenticated production
host and active world with two native stand-ins, verifies retirement reconciliation after both
native stops, and checks durable world closure before reporting a retirement error. Run these
with native process/socket access, then coordinator typecheck after the last test edit. Synthetic
stand-ins do not establish binary provenance, live model/GPU or remaining activation gates.
`test/harness/executable-content.test.ts` and `private-writer-pin.test.ts` add bounded byte,
size, metadata/identity, owner, cancellation and path-alias checks, including a healthy bundled
protocol stand-in refused by the private writer factory. Desktop `runtime-sources.test.mjs`
checks the private executable pin against the bundled version/archive; `runtime-support.test.mjs`
retains the packaging regression checks. With `ARKE_TEST_OPENCODE2`, the six real bundled bridge
scenarios now await executable byte qualification before creating a private writer. No build
manifest, generic protocol reply or test stand-in can replace the committed expected digest.
This qualifies the pinned writer content within Arke's existing owned local desktop trust model.
Managed provider dependencies and remaining activation/native acceptance are separate requirements;
no protection against compromise of the local user/OS is claimed.
The `production managed effort selection` case first refuses a choice absent from the native
catalogue, then verifies one explicitly defaulted request and session retirement. Nondefault
efforts use synthetic catalogue/provider coverage in runner, service, private-control and
managed-writer tests; this native fixture does not qualify their model behavior. Client Studio
and model-chip tests cover offered choices, accurate Default/Off labels and draft ownership.
`test/local-ai/runtime-content.test.ts` covers fixed runtime/library pins, changed and unexpected
code, missing files, bounded metadata exceptions, path escapes/aliases, owner/cancellation and
single verification ownership. `managed-provider-bridge.test.ts` refuses a healthy unqualified
stand-in before metadata HTTP and retains an unfinished content check across Stop. Native
synthetic providers explicitly pin their own Node image; they do not claim Ollama provenance.
An actual isolated pinned 0.40.11 tree also qualified all 75 files (2.23 GB), withheld inference
before approval and confirmed native cleanup. Cold GPU discovery exceeded the old thirty-second
startup budget; the managed service now allows sixty seconds without changing protocol validation.
Canonical-path fixtures avoid DOS-short-path aliases in positive checksum cases while preserving
explicit alias refusal. The authenticated cleanup fixture observes terminal preview outcomes for
up to twenty seconds (storage admission itself can observe for sixteen), reporting a failed
outcome directly. Job/CI silence and timeout guards are unchanged.
The managed-provider bridge tests also refuse enabled, config-only and malformed cloud status
before metadata or inference. Managed launch tests assert `OLLAMA_NO_CLOUD=1`. Native acceptance
with the pinned 0.40.11 runtime confirms environment-backed cloud disablement, cloud-shaped
request refusal and zero mock upstream requests. A separate cloud-enabled control refuses
private admission while exactly one synthetic inference reaches a loopback mock, confirming
the request exercises the proxy path. Both cases confirm native cleanup; no real cloud endpoint
or model inference is used. Repeat this native check when changing the Ollama release or its
cloud policy; protocol stand-ins alone do not establish the release's proxy behavior.
The actual pinned managed writer/provider scenarios now use the shared `managedStudioAssistant`
factory instead of duplicating its composition in the fixture. They cover exact payload,
withheld approval, metadata exclusion, normal retirement, retained listener/GPU ownership after
writer exit, and release after both captured native owners confirm cleanup. Runner tests retain
original cleanup methods before asynchronous route preparation and never read configuration
after cancelled qualification. The factory refuses a healthy personal endpoint. These checks
exercise the same factory now supplied by normal hosts. They do not replace real-model,
application/persistence/restart/platform and matched visual acceptance.

Real local-model qualification is an explicit maintainer operation, outside CI:

```powershell
node --import tsx scripts/qualify-studio-local.mjs --root "<new-test-directory>" --ollama-archive "<pinned-x64-zip>" --model-store "<existing-Ollama-model-store>" --model "<installed-model-name>" --opencode "<pinned-bundled-executable>"
```

Use Windows x64 and a separately owned test directory. The command verifies runtime archive,
all fixed runtime files and writer bytes before execution; copies and hashes at most sixteen
declared model blobs (under 12 GiB total); and requires model size plus 4 GiB runtime allowance
and 5 GiB headroom. It downloads nothing and never points an inference service at the personal
model store. Existing directories need its exact qualification marker; copied files must match
their original manifest. Reusing a qualified directory may omit the archive argument. Retained
test files are left for review, with no automatic model or directory deletion.

The shared factory runs one main-assistant turn, then a specialist turn after both native owners
restart against the same profile. It checks no startup inference replay, one explicit dispatch
per turn, bounded complete profile/home/log marker scans, a positive scanner control and native
cleanup, then rehashes the original model blobs. Output reports phases/counts without prompts,
answers or credentials. Only a complete successful run qualifies this procedure; a healthy
endpoint, model load or failed partial run does not. This is finite owned-desktop evidence,
not a general OS sandbox or secure-erasure claim. The private parser discards Ollama's bounded
string `reasoning` deltas while reconstructing answer text and usage; malformed/unknown fields,
tools, truncation, bad finish/usage and existing byte/frame limits still refuse.

After preparing that owned directory, verify the normal application path:

```powershell
node --import tsx scripts/qualify-studio-host.mjs --root "<owned-test-directory>" --model "<copied-installed-model-name>" --opencode "<pinned-bundled-executable>"
```

This command verifies runtime/writer content before startup and keeps the same exclusive
qualification lock. It uses normal Coordinator services, provider readiness/model validation,
published picker inventory, authenticated requester-only RPC, native launcher controls and
the shared factory. A real request delegates main → storage specialist → main, with exactly
three provider completions. The specialist receives no user-message or author-note canary.
Canonical private history persists across normal host restart; shared state, the other socket
and operational logs exclude the user marker, and restart issues no inference. Existing setup
and model-admission guards remain in force. The command does not complete local-AI setup,
install ComfyUI, execute a repair, prove diagnostic accuracy or replace broader fault/platform/
visual acceptance. Tests leave their private fixture history for review rather than replaying
or deleting it. Ollama operational requests use its supported `max_tokens` cap and non-thinking
default; truncated or unsupported responses still fail without an automatic resend.

## Remembered remote access

`node scripts/smoke-founding-controls.mjs` renders the founding front door and its working
composer, host Remote access settings and the Lines sheet at 1200×791 and 1600×1000 in
headless Chrome. It checks empty-section suppression, composer admission, the shared settings
row geometry and the speaker summary, and retains screenshots in its printed temporary
directory. It uses disposable state and makes no model, world or hosting changes.

Client `test/remote-session.test.ts`, `test/remote-pairing.test.tsx` and `test/dev-session.test.ts`
cover stalled worker registration/activation, storage refusal, session-request deadlines,
network restoration and handshake retries without accepting late socket events. These tests
also cover cancellation without `AbortSignal.any`, worker policy refusal and preserving
the one-use pairing POST beyond the session-probe deadline. The real Serve
smoke below also loads the built install manifest, favicon and 192/512/180px home-screen icons
before pairing, and checks that the desktop file page does not advertise web installation.
On a physical phone, install from the browser menu, verify the home-screen icon and standalone
launch, then resume with the PC/Tailscale temporarily unavailable. Browser profiles can differ
between a tab and an installed app, requiring a separate approval. This manual check is still
needed; an Electron smoke does not establish iOS or Android installation.

Run coordinator and desktop `test/remote-access.test.ts`, client `test/remote-access.test.tsx`
and the transport/preload regressions above. The focused suites cover code expiry/replay,
approval persistence, origin/host confinement, revocation, and preserving other Serve mappings.
Duration coverage includes all four choices, legacy 90-day defaults, settings persistence while
off and across restart, approval-time selection without rewriting existing devices, fixed cookie
deadlines, renewable Never cookies, revocation, and failed writes without preference changes.
Link-sharing tests cover native clipboard success/failure, host-owned address selection,
and hiding the local QR/Copy link controls while hosting is stopped. The live smoke decodes
the rendered QR pixels with an independent decoder and checks the actual native clipboard.
They also check host-file command rejection over live sockets, approved-cookie promotion after
restart, stale forwarding with damaged or missing settings and a damaged registry, port retention
when cleanup fails, preservation of damaged records, and first launch without Tailscale.
Publication tests verify that ownership is committed before Serve runs, both initially and
after Disable, and that a failed ownership write prevents publication.
Desktop `test/startup.test.ts` covers cleanup retries without a second host and slow remote
unpublication before the core shutdown deadline. It also checks that ordinary window Close
is deferred through failed/delayed cleanup and only the confirmed quit destroys the window;
run `test/updates.test.ts` alongside it to retain install-on-close behavior.
After building, an opt-in real HTTPS check is:

```powershell
node --import tsx apps/desktop/scripts/smoke-remote-access.mjs --tailscale
```

This requires a desktop display, connected Tailscale with HTTPS certificates enabled, and an
unused HTTPS port 8444. It temporarily maps only that port and removes its own mapping on exit.
It uses copied fixtures and a disposable profile, with no generation. It exercises the built
sandboxed Electron file page, duration selection, phone-sized browser pairing and Never approval, persistent HttpOnly cookies,
authenticated WSS and media, browser reopen, coordinator/gateway/registry restart with a fresh
process capability, and revocation. Inspect the
screenshots in its printed temporary directory. This host-local check does not replace actual
phone/second-computer testing or an installed-app sign-in/reboot check; record those separately.

After building, `node apps/desktop/scripts/smoke-background-startup.mjs` uses the sandboxed
file page and built preload to verify hidden first paint, readiness fallback, host startup,
and visible failure recovery. It exercises Windows and macOS login inputs on the current
machine; it does not claim an actual macOS or OS sign-in test.

### Desktop renderer crash recovery

Run desktop `test/renderer-recovery.test.ts` with the startup, preload-auth and transport-auth
tests. After building, run `node --import tsx apps/desktop/scripts/smoke-renderer-recovery.mjs`.
It deliberately crashes a sandboxed Electron file-page renderer, reloads through the production
recovery helper and built preload, and reconnects to the same authenticated coordinator. An
already-accepted fake-provider job completes with exactly one submission and no cancellation;
the same fixture world remains open. All settings, jobs and artifacts are disposable.

The smoke supplies the native button responses and focus transitions deterministically; it
does not automate the OS message box or prove installed-app appearance. Turn 284 records the
approved copy/actions; native styling belongs to the operating system. This is crash recovery
coverage, not a reproduction or long-session qualification of the original OOM in #1815.

### Snapshot size and slow remote delivery

Run contracts `test/job-summary.test.ts`, coordinator `test/socket-writer.test.ts`,
`test/transport.test.ts` and `test/remote-access.test.ts`, plus client
`test/snapshot-history.test.ts` from the client directory. These cover payload projection without
journal mutation, recovery metadata, byte/frame queue bounds, stalled sends, event ordering,
negotiated history retention and fresh history on reconnect. Keep the transport-auth,
preload-auth and both dev-session regressions listed in CLAUDE.md. After building, run
`node --import tsx apps/desktop/scripts/smoke-transport-flow.mjs` for the real sandboxed file-page
hello, compact/repeated snapshots and authenticated media range. This disposable local check
uses no generation and does not establish performance on a physical phone or through Tailscale.

For large-world renderer changes, `node scripts/benchmark-client-snapshots.mjs --output output/client-snapshots.json`
uses hidden Chrome and CDP `Performance.getMetrics` with the real chapter screen, production CSS,
100 paragraphs and 50 snapshots of 15 MB. Timing includes fixture serialization and forced layout.
Pass `--baseline <git-ref>` to measure the same workload against an earlier client. `ARKE_CHROME`
overrides the browser executable. Compare collected heap before/after as well as peak heap and
p95 frame time; do not mistake Chrome's collection schedule for retained growth.

For transfer size and reconnects, coordinator `test/snapshot-pages.test.ts` budgets the snapshot
below 3 MB with 5,000 artifacts, jobs and ledger rows each, checks pages below 1.1 MiB and
checks that an unchanged refresh sends no collection rows. Run it with `test/transport.test.ts`
and `test/remote-access.test.ts`; these include slow-window barriers, a 66,000-row initial
transfer exceeding 256 pages, and phone negotiation. `test/socket-writer.test.ts` checks
callback-paced page delivery, ordering, disposal and the aggregate transfer/waiting budgets.
Client `test/snapshot-pages.test.ts` and `test/snapshot-history.test.ts` cover atomic visibility,
complete provenance/history, duplicate ledger receipts, collection shrinkage and reconnect resets.

## Launch surface and remote pairing

`node scripts/smoke-launch-layout.mjs` renders the real launch components in sandboxed
Chromium at turn 158's desktop, minimum-window, phone and Fold7 sizes. It keeps screenshots
and layout measurements in the reported temporary directory, alongside frames extracted from
the design master. Mobile safe-area inputs are simulated in the fixture CSS; device status
bars, the home indicator and the canvas-only Loop mark are excluded from the comparison.
Every master variant is explicitly mapped to an implementation frame, with geometry checked
within one CSS pixel for fractional `dvh` rounding. The typing frame subtracts the master's
drawn keyboard from the app viewport. Check the images as well as these geometry, overflow
and touch-target assertions.

After building, `node --import tsx apps/desktop/scripts/smoke-remote-access.mjs --tailscale`
checks the served client over actual Tailscale TLS with disposable world data and profiles.
It uses an unused HTTPS port 8444, restores its own mapping, and exercises approval over a
world screen through the real sandboxed Electron file page/preload, persistent cookies,
browser reopen, host restart and revocation. It requires an available Tailscale connection.
Physical phone/Fold7 keyboard and bookmark testing is still a separate acceptance step.

## Dialogs and sheets

Every sheet and dialog is drawn on the document's body, never where it is opened. `EditorDialog`
and the hand-rolled scrim-and-sheet dialogs (the voice catalogue and clone, the voice sample flow,
the voice picker, the Bench's lyrics and brief windows, the archive sheet, the shot delete
confirmation) go through `BodyLayer`; `PageSheet` is a native `<dialog>` portalled to the body.
A `position: fixed` layer is fixed to the window only while no ancestor has a transform, and the
page heads and columns enter with `fy-fade-up`, whose transform Chrome keeps as the containing
block after it settles, so a dialog mounted in place is a clipped box over whatever it was opened
from. There is no opt-out. A menu that places itself from a button's rectangle (the production
switcher, the chat list's row menu) is drawn on the body for the same reason.

Two consequences when you write one. CSS cannot reach a dialog through a screen ancestor
(`.fy-screen .fy-dialog`, `[data-screen="x"] .fy-sheet`) or through a custom property the screen
defines, because the dialog is no longer inside it: class the dialog's own panel
(`panelClassName`) or define the property on `:root`. And a DOM test finds the dialog on the
body, not in the container it mounted into: use `dialogRoot(container)` from
`packages/client/test/dialog-root.ts`, and remove the host container (not the body) in teardown.
SSR tests are unaffected, since `BodyLayer` renders in place on the server.

Run `node scripts/smoke-dialog-overlays.mjs` from the root with Chrome installed (or
`ARKE_CHROME`) after changing any of them. It opens Export manuscript from Publish and Import
manuscript from Chapters, the Cut's export and keyboard sheets, the voice catalogue and the clone
dialog at 390, 820, 1440 and 2560 wide,
each from a page in which every ancestor of the opener has a transform (the worst the page can
be), and checks each layer is on the body, has no containing ancestor, is inside the window and is
centred (a phone's sheets are full width from the bottom). `--out <dir>` keeps the screenshots and
`measurements.json`; `--viewport phone|tablet|laptop|ultrawide` runs one width; `--baseline <rev>`
renders the dialog sources as they were at that revision and asserts nothing, which is how to see
the check fail on the old mounting.

## Design master checks

Voice-upload confirmation (#2821, turn 283): `node scripts/smoke-voice-upload-dialog.mjs`
uses the real cast-page read flow and a nested PageSheet with synthetic consent replies.
It checks initial focus, both Tab directions, Escape/backdrop/cancel, consent-token and
request identity on confirmation, parent-sheet focus return and long-content geometry
at phone, desktop and short-window sizes in both themes. It makes no provider calls.
The related client tests are `remote-voice-upload`, `read-aloud-narrator`, `page-read`
and `voice-line`. The existing shared-dialog smoke above remains required.

For the approved editor effects designs 213–215, regenerate with
`node design-system/editor-effects-213.mjs`, record new turns with
`node design-system/check-master.mjs --record`, then rebuild the companion with
`node design-system/build-review.mjs`. Run `node design-system/editor-effects-213.check.mjs`
for headless Chrome drawings and isolated review interactions; `CHROME` overrides its binary.
Screenshots and the report go to ignored `.dev/editor-effects-design/`. Inspect desktop,
Fold, phone, target/time placement, granular protection, audio-source selection, Advanced,
changed-source and changed-base states, composite cards before/after explicit review entry,
and revisions arriving without replacing the preview, then run the standard master
render and companion checks below. Synthetic audio/AI fixtures establish design behaviour
only, not real analysis, model execution, export parity or installed-app acceptance. See
[the design notes](../../design-system/editor-effects-213.notes.md).

For design-only production conversation work, turn 196 in the design master is the reference
for the thirteen card families and Studio layouts (#1424). Generate its companion with
`npm run design:review`, check it with `npm run design:review -- --check`, and run
`node design-system/check-master.mjs --render` with Chrome installed (`CHROME` overrides the
binary path). Inspect the desktop, 984px Fold and 390px phone frames, including Show/Back,
pinned canvas, Stage conversation access, group approval stopping and all forty shot rows.
This verifies the drawing and loaded Geist fonts; it is not installed-app acceptance for
#1427. Card implementation (#1425) and Studio implementation (#1426) need their renderer
and command behavior checks when built.

## Phone, Fold and touch layouts

Visual checks for screens below desktop width, one section per design turn, oldest first.

## World overview on phone and Fold7

`node scripts/smoke-world-layout.mjs` bundles the real world layout and overview with the
complete client stylesheet stack, then opens disposable fixtures in headless Chrome. Set
`ARKE_CHROME` if Chrome is not at the platform's default installation path. It checks 360,
375 and 390px phones, a 600px window, Fold7 and desktop, including sticky tabs, active Canon
and Cast visibility, long file-warning paths, pending portraits and keyboard renaming.

The reported temporary directory contains implementation screenshots, the four turn 160
master frames and geometry measurements. Main composition bounds must agree within one CSS
pixel. Status bars and home indicators are excluded; the phone's bottom safe area is simulated
as 20px. Cast drift is frozen in both captures, and actual hover/pointer media queries are
asserted. Counts and progress remain derived from the fixture, so copy differs from the
master's illustrative data. Inspect the pictures alongside the measurements.

`node scripts/smoke-world-layout.mjs --baseline <pre-change-commit>` also renders the old
world component and fidelity stylesheet against the same desktop fixture for comparison.

## Character pages and phone sheets

Run `node scripts/smoke-character-layout.mjs` from the repository root for design turn 162.
It bundles the real screens and the complete client cascade against disposable fixtures, opens
headless Chrome, and saves screenshots and measurements beside the temporary path it prints.
Set `ARKE_CHROME` if Chrome is installed somewhere other than the platform default. The server
binds only to loopback and serves the disposable bundle and committed design assets.

The check covers 360, 375 and 390px phones, a 600px window, Fold7 and 1360×850 desktop,
including dialogs opened after scrolling, the sample review, long names and pending candidates.
It also checks an unaccepted legacy portrait at every width: the adoption control remains
reachable, sends the existing acceptance command and disables while that acceptance is pending.
Inspect the paired `ch162*` master frames and application screenshots; the phone status bar
and Fold7 status bar are excluded from both app crops. The fixture simulates a 20px bottom safe
area. `--baseline <revision>` captures the desktop before the change; `--viewport phone375`
and `--pages-only` help iterate on a bounded visual failure.
Combine `--pages-only --route kit` to check Reference and portrait adoption without the other
character surfaces; `--route` also accepts `looks` or `voice`.
Add `--import-look` to `--pages-only --route looks` to check the file/name/type form, correlated
failure and success receipts, and that import leaves acceptance to the existing gallery. This
also adds 768px tablet, 1920px desktop and a 480px-high window: the import uses the bounded
generation-dialog frame above phone width, keeps its footer visible, contains keyboard focus,
and restores the opener on Escape without sending an import. Busy/error and phone/desktop dark
captures supplement the normal views; compare them with turn 162, rather than relying on
containment assertions alone.

The master's sheet starts 84px below the page area's top, after the 52px bar and 57px pill strip
(193px in the app viewport). Character generation routes retain that phone backdrop while
remaining full-frame dialogs on desktop. Shared page geometry is compared within one CSS pixel.

Fixture copy, provider availability and the master’s illustrative content are separate from
layout: a pending look offers acceptance, an accepted look offers attachment/promotion, and
generation previews show actual returned candidates. No screenshot check dispatches a provider
call or assigns a real voice.

## Bible and Canon on phones and Fold7

Run `node scripts/smoke-bible-canon-layout.mjs` from the repository root, with Chrome installed
(or `ARKE_CHROME` pointing to its executable). The local fixture harness captures the five React
screens and turn 163 at 390px and 984px, plus 360px, 375×812, 600px, 844px, 984×1092 and
1360×850 checks. It exercises contents, Restore, heading navigation, amendment, settlement,
new entries, answers/refusals and long text, and measures the grids, rails, touch media queries
and overflow. It simulates a 20px bottom safe area. No coordinator or paid provider is used.

The script prints its temporary artifact directory. `--viewport phone` selects the 390px pass;
`--baseline <revision>` captures desktop using that revision's original screens. Compare
`measurements.json` and the paired PNGs with `master-measurements.json`. Master crops omit the
47px phone / 32px Fold OS status bar; the full-height checks use the requested browser viewport.
Fixture counts, version dates and available transcripts remain live data, not design placeholders.

The DOM suite `test/bible-canon-layout.test.tsx` covers the settlement controls in the sheet,
draft retention through resize, Bible Restore and inline price confirmation, and CSS-owned canon
geometry. Run it from `packages/client`; typecheck after changes.

## World Chat and Artifacts on phones and Fold7

Run `node scripts/smoke-chat-artifacts-layout.mjs` with Chrome installed (or `ARKE_CHROME`
pointing to it). The full React app and client cascade run against a local fixture, without a
coordinator or provider. The script captures all eight turn 164 frames and exercises the phone
list/New flow, row and conversation sheets, understood/Accept all, the Fold history drawer,
filtered viewer navigation, swipe, Details/Escape, long text, overflow and a simulated bottom
safe area. Widths include 360, 375, 390, 600, 860, 984, 1024, 1200 and 1360; the requested Fold viewport is
also checked at 984×1092. OS status bars are omitted from the matching master crops.

The printed temporary directory contains PNGs, `measurements.json` and
`master-measurements.json`. `--viewport phone` selects the 390px pass; `--baseline <revision>`
captures desktop with the original screens for comparison. Fixture counts, record names and
available commands stay truthful to app data. Turn 164 remains the phone/artifact geometry
reference; World Chat's desktop split now carries the available height through its shared
portal host and lets the author collapse notes (#1993). The smoke checks navigation/composer
bounds, notes toggling and inner overflow. For native acceptance, prepare a disposable pending
review and verify the unsent draft and action survive collapse/reload at 1024/1200/1536px.

`--production-history` exercises the distinct production-context history route (#2019), using
the same app and cascade at those nine widths. It checks a pending action, a completed receipt,
the shared global panel, retained draft and selected conversation after remount, and phone
Back/list navigation with a remembered world conversation. It verifies a visible phone Canvas
entry, pending-consequence history order and Fold drawer dismissal after choosing a row.
Retained production-page conversations must rehost at their history URL, including a trailing
slash; phone Back must also uncover the list when invoked inside the global Chat panel.
Desktop and phone also receive dark-theme captures. Inspect the complete
screenshots against turns 164/196/225; a passing overflow check alone is not design acceptance.
The native check opens a saved production conversation and verifies its exact card and draft
across reload without sending a message or deciding a card.

Run `test/chat-artifacts-layout.test.tsx` from the client package alongside `world-chat`,
`artifact-viewers`, `artifacts` and `production-artifacts`. It covers command revision binding,
empty/nonempty desktop notes, phone New, menu confirmation, reply read/copy controls and filtered navigation that retains the selected artifact across
live insertions. Typecheck after test edits.

World Chat phone notes (#2050, SPEC-001 R-7) use client
`test/world-chat-phone-notes.test.tsx` alongside `world-chat.test.tsx` and
`world-chat-fidelity.test.tsx`. The hydrated regression covers empty and populated notes,
final-point ripple dismissal and wrap-up refusal without writing or deciding an action.
Review the full App at 320/390, 820 and 1440 in light/dark against master turns 164 and 225:
long cards, 20px prose, direct heading scrolling, offscreen keyboard focus, held-composer
clearance and a draft retained on return. Phone evidence must use a browser, not a native
Electron viewport below its minimum. These rendered checks are separate from the DOM test.

## Productions on phones and Fold7

Run `node scripts/smoke-productions-layout.mjs` with Chrome installed (or `ARKE_CHROME`
pointing to it). It renders the actual app with schema-checked film, story and episodic fixtures,
without a coordinator or provider. It checks Productions, the door, the reachable CHOOSE step two,
the production switcher, settings, season/episode Arke sheets, long text and touch navigation drawers at
360, 375, 390, 600, 984 and 1360px. The Fold also runs at the requested 984×1092. Phone captures
simulate a 20px bottom safe area; master crops omit the OS status bars.

The printed temporary directory contains screenshots and measured geometry for all seven turn
166 master frames. `--viewport phone` runs just 390px; `--baseline <revision>` renders desktop
with that revision's screens. Compare the PNGs and JSON geometry. WATCH still opens its setup
conversation: the drawn legacy WATCH form is not a reachable step-two fixture. Counts, content,
media and available model choices remain app data rather than static design copy.

The client `test/productions-layout.test.tsx` covers every format's page destinations, switching,
coarse-pointer folding, resize across the phone breakpoint, season/episode Arke sheets, desktop menu focus, the held footer and WATCH routing.
Run alongside the existing new-production, dashboard, development and production-navigation tests.
Typecheck after test changes.

## Cast on phones and Fold7

Run `node scripts/smoke-cast-layout.mjs` with Chrome installed (`ARKE_CHROME` overrides
its location). The real app and complete CSS cascade use an isolated fixture and local media,
without a coordinator or paid generation. Captures cover Cast, Locations, Factions, Props,
character overview, long names and prop creation at 360, 375, 390, 600, 984 and 1360px.
The printed directory includes PNGs, measurements and all eight turn 161 master frames.
`--viewport phone` narrows a run; `--baseline <revision> --viewport desktop` checks the
unchanged desktop with the same fixture. Compare geometry and images; counts and sheet
content remain live data. Character rename, duplicate, promote and retire remain available.

`--reading` checks short and long character prose at 320/390/600/984/1024/1200/1536px,
including enlarged text and 125% CSS zoom. It verifies full-width details below identity,
unchanged section text, no horizontal overflow and reached headings below navigation (#1996).
The narrower CSS viewports also exercise zoom reflow. Native acceptance compares the entire
sheet text before/after and verifies section Read aloud/Copy controls at 1024/1200/1536px.

Run client `test/cast-layout.test.tsx` alongside props, pending-sheets, character-pages
and world-card-heights tests, and typecheck after changing tests.

Character sheet layout (SPEC-001 R-7, master turn 161) uses
`node scripts/smoke-cast-layout.mjs` and the same command with `--reading`.
The first compares the prose column with the approved Fold frame; the second checks short and
long sheets from 320 through 1536 px, including enlarged text and scrolling below navigation.
Inspect the full-page phone, tablet and desktop captures alongside the applicable master.
Containment and reachable controls alone do not establish visual fidelity.

## Art direction on phones and Fold7

Run `node scripts/smoke-art-direction-layout.mjs` with Chrome installed (or set
`ARKE_CHROME`). It uses the real app and schema-checked local fixtures for accepted and
empty pictures, long descriptions, staged changes and generation previews. Captures cover
360, 375, 390, 600, 984 and 1360px, including the Models sheet and the held acceptance action.
The printed directory includes all seven turn 167 master frames and measured geometry.
`--viewport phone` narrows a run; `--hover --viewport desktop` checks invisible picture
doors using Chrome's real pointer/hover media queries. Add `--baseline <revision>` to
render the earlier desktop with the same fixture. Touch controls are checked at every width.

Client `test/art-direction-layout.test.tsx` covers touch doors, full titles, model access
and the authored/staged footer commands. Run alongside art-direction-step, generation-dialog,
dispatch-bar and chrome tests. Typecheck after test changes.

## Scenes, shots and Stage on touch (turn 168)

The small, phone and desktop runs also open the character dialog and Record
a line. Check the portrait placement, a long word, keyboard navigation to the
next unrecorded line and focus after Escape. The fixture never starts the
microphone. Baseline comparisons skip this new interaction.

From the repository root, run `node scripts/smoke-scenes-layout.mjs`. It bundles the actual app and all client styles with `scenes-layout-fixture.ts`, serves local fixture media, and uses headless Chrome at 360, 375, 390, 600, 984 and 1360 CSS pixels. The check renders all eight turn-168 master frames beside the live Scenes, scene, shot, field, action sheet, Arke and Stage views. It checks horizontal overflow, native sheets, omitted phone Flow, and all four Stage gestures through real touch input. The printed temporary directory retains PNGs, layout measurements and the gesture camera poses. Set `ARKE_CHROME` if Chrome is elsewhere.

`--viewport phone`, `--viewport fold`, and `--viewport desktop --hover` narrow the run. `--baseline <git-ref> --viewport desktop --hover` renders the previous implementation with the same fixture for desktop comparison. The renderer test `scenes-layout.test.tsx` covers reorder/insert without drag, delete confirmation, synopsis, Rename, additional Camera settings, and resizing out of Flow. Keep the existing scene-workspace, shot-page, Stage and frame-run suites in the regression set; the browser check does not substitute for their write/acceptance tests.

## Generate and the frame run on touch (turn 169)

Run `node scripts/smoke-generate-layout.mjs` from the repository root. It renders the actual
takes, Advanced lens, contact sheet, generation dialog, run bar and Review at 360, 375, 390,
984 and 1360 pixels, alongside all eight master frames. Advanced lens also runs at 600, 820
and the 1024px native minimum: the preview must fill its column, the take strip must follow
it, and decision buttons must fit without overlap. At 600px the preview, strip and brief
stack in the phone's order with in-flow tablet controls. It exercises explicit rejection
citations, model availability, touch targets, native sheets, arrow navigation and a real touch
swipe. The printed temporary directory keeps the PNGs and geometry. The fixture uses FFmpeg
to make a local landscape clip; no provider is contacted. Set `ARKE_CHROME` if needed.

Use `--viewport phone`, `--viewport narrow`, `--viewport tablet`, `--viewport fold`,
`--viewport native-min`, or `--viewport desktop --hover` to narrow the run,
and `--baseline <git-ref> --viewport desktop --hover` to compare the previous implementation.
The `generate-layout.test.tsx` renderer suite covers payloads, offline rejection, variants
acceptance and run commands; retain takes-view, frame-run and scene-workspace-preview tests.

### Cut on phones and Fold (turn 170)

Run `node scripts/smoke-cut-layout.mjs` from the repository root. It mounts the actual Cut with
saved timeline state at 360, 375, 390, 812 landscape, 984 and 1360 pixels, renders all eight
turn-170 master frames, and saves screenshots and geometry in the printed temporary directory.
The phone checks exercise native Trim, Library, Add shots, Export and Arke sheets, plus real
Chrome touch pan and pinch. FFmpeg creates local clips and audio; no provider is contacted.
Use `--viewport phone`, `--viewport turned`, `--viewport fold` or `--viewport desktop --hover`;
`--baseline <git-ref> --viewport desktop --hover` captures the previous mouse layout with the
same media. Inspect the PNGs alongside the master; geometry alone is not a visual sign-off.

`test/cut-layout.test.tsx` covers touch thresholds, audio menus, canceled long presses, remote
import refusal, frame stepping, compact timecode entry, draft retention on resize, base-lane
protection and explicit Library placement. Retain the existing editor drag/drop, trim, playhead,
Library, export and undo suites when changing these paths.

### Develop, Overview and the composer on touch (turn 171)

Run `node scripts/smoke-develop-layout.mjs` to render the actual Develop conversation, understood
and staged sheets, story Overview, acts, style and film Narrative at 360, 375, 390, 599, 600, 768,
852, 899, 900, 984, 1200, 1360 and 2040
pixels. It captures all eight master frames for visual comparison, checks overflow and held
controls, and exercises coarse-pointer Return, model sheets, read sources and narrative saves.
Develop also checks empty notes, timeout retry, elapsed time and Stop, plus collapsing and
reopening notes without losing staged proposals. It closes Studio through its normal control
to exercise the resting conversation. `--viewport desktop-small --hover` reproduces #1926.
Below 900px it also checks that the conversation fills the available width and that notes and
staged/conflicted proposals remain reachable in their sheet (#2008). `--viewport tablet-start`,
`tablet`, `tablet-end` and `fold-start` cover the tablet layout and its grid boundary.
Use `--viewport phone`, `--viewport fold` or `--viewport desktop --hover` to narrow the run;
`--baseline <git-ref> --viewport desktop --hover` supplies the previous mouse layout.

The renderer suite `test/develop-layout.test.tsx` covers revision-safe points, staged acceptance
reasons, draft and pending retention across resizing, device file selection, per-act speech,
narrative conflicts and keyboard viewport insets. Device uploads are limited to 16 MiB, accept
bytes rather than host paths, and reuse the conversation attachment writer. Run contracts
`test/browser-attachment.test.ts` and coordinator `test/world-chat/browser-upload.test.ts`,
`test/remote-access.test.ts` and `test/voice/page-read.test.ts` for that boundary and the speech
source. Preserve the existing conversation, composer, production and page-read regression suites.

### Seasons, episodes, branch map and setup on touch (turn 172)

Run `node scripts/smoke-season-layout.mjs` for the real React screens with the full CSS cascade,
the fixture in `packages/client/test/season-layout-fixture.ts`, and all eight master frames.
Chrome checks 390, 360 and 375px phones, 984px Fold and 1360px desktop; episode menu reorder,
episode promise reading and scene creation, Arke and understood sheets, choice creation without
dragging, pinch zoom with a 44px screen-space port, and setup without automatic keyboard focus.
Screenshots and measured geometry are saved to the reported temporary directory.
Use `--viewport desktop --hover` for the fine-pointer desktop, and `--baseline <revision>`
to compare the pre-change screen sources. Selection/gesture renderer coverage is in
`test/season-layout.test.tsx`; run it with the existing development, branch-map, setup and
interactive-player suites. Coordinator `test/voice/service.test.ts` covers authoritative
episode promise reads. No hardware touch device is assumed by these checks.

### Chapters and audiobook on touch (turn 173)

Run `node scripts/smoke-chapter-responsive.mjs` for real React captures at 360, 375, 390,
984 and 1360px, including all eight turn-173 frames and 165l/m. The run checks overflow,
chapter actions, native passage selections, Notes and block sheets, and narrator selection.
Use `--viewport desktop --hover` for the unchanged mouse layout or add `--baseline <revision>`
to render its prior implementation. Inspect the emitted screenshots alongside the master.
`test/chapter-layout.test.tsx` covers source selectionchange, card actions, draft retention
and attended passage decisions; retain the chapter-workspace, chapter-audiobook,
audiobook-door, production-story, manuscript and player suites. Chrome emulates coarse
pointers; a real touch-device check is additional when hardware is available.

### Settings, Activity, account and remote ownership (turn 175)

Run `node scripts/smoke-settings-responsive.mjs` for actual React captures at 360, 375, 390,
984 and 1360px, alongside all eight turn-175 master frames. It checks sections and detail
navigation, stacked defaults, overflow, 44px touch targets, two Fold model cards across,
device-only pairing facts, populated Downloads/local-model rows, and Activity surviving an outside scroll before closing on a tap.
Use `--viewport acceptance`, `--viewport fold`, or `--viewport desktop --hover` for a focused
run; `--baseline <revision>` renders the earlier desktop sources. Visually inspect the emitted
PNGs against the master. Add `--remote` to a desktop run to check paired-browser ownership at
wide widths. These are emulated Chrome viewports, not physical-device testing.

Run `node --import tsx scripts/smoke-remote-host-boundary.mts` for a real Chrome session paired
over local HTTPS against the gateway. It verifies every named host command returns a typed
refusal without disconnecting, an allowed command still works, and the trusted transport
still passes the same commands. Conversation decisions receive a gateway-imposed restriction;
coordinator `test/arke-actions/lifecycle.test.ts` checks the durable action before approval or replay,
while keeping remote denial and ordinary authored approvals available. Chrome and OpenSSL must be installed (`ARKE_CHROME` and
`ARKE_OPENSSL` override their paths); the temporary certificate and pairing state stay local.
Keep contracts `test/remote-command-access.test.ts` (exhaustive command/prepared-action ownership and mixed
payloads), coordinator `test/remote-access.test.ts`, client `test/settings-responsive.test.tsx`,
the existing Settings/Activity/account/chrome suites, and desktop transport/preload auth tests
in the gate. The browser notification preference is device-local and tested separately from
the PC's background-notification command.

## World Chat and conversations

Additional conversation input (#1138) has journal, recovery and compatibility coverage in
coordinator `test/world-chat/input-journal.test.ts`, and queued-turn execution in `run.test.ts`,
beside the existing store, recovery, summarisation and wrap-up suites. Queue activation also uses
`test/application/conversation-inputs.test.ts` for FIFO, Stop/flush failure, route changes and restart,
and the durable queued-input case in `test/harness/model-routing.test.ts` for real command receipts.
Client `test/conversation-inputs.test.tsx` covers pending identity and draft recovery; keep the
existing composer and conversation suites. Check actual World Chat and production Chat at phone
and desktop widths: editable drafts during progress, retained words, Remove, Stop and explicit
Continue. These checks do not qualify native mid-reply steering. The opt-in Codex and
OpenCode native protocol probes, their environment variables and the builds they were measured
against are in [conversation inputs](conversation-inputs.md#native-protocol-evidence). They make no
paid model call and do not qualify an adapter for native steering.

For conversation command reachability and input policy, run contracts
`test/world-chat-actions.test.ts`, coordinator `test/arke-actions.test.ts`,
`test/world-chat/action-guide.test.ts`, `test/world-chat/turn-result.test.ts` and
`test/world-chat/actions.test.ts`. They check that every advertised path has a guide and an
approval adapter, commands without paths name `no-model-action`, execution-blocked kinds never
become new cards, and `conversationSchema` excludes unsupported variants such as live-source
audio detachment and editor placement during plain filing while preserving human transport.
They also check that old pending visual-facts cards remain readable and deniable but cannot write,
chat duplicates cannot copy reviewed facts, and obsolete Bench permission labels stale the
card without execution. Keep `test/world-chat/shape-drift.test.ts` and `test/arke-actions/review-regressions.test.ts`
in the regression set for stored-card compatibility and decisions made on another surface.

Conversation image inspection (#1409) is covered by coordinator `test/world-chat/images.test.ts`
(leased scope, cloud privacy, durable disclosures and byte receipts, key art/candidates/kits,
prop states, artifacts, Bench takes, GIF/MKV codec delivery, cancellation, encoded payload
budgets and bounded metadata-free PNGs), `fold.test.ts`, `run.test.ts` and
`retrieval.test.ts`, and the three vision adapters' `test/adapter.test.ts` input cases. Client
`test/world-chat.test.tsx` verifies the notice before the reply. These are scripted tests and
do not claim live model comprehension. Desktop supplies the bounded ffmpeg rendition maker;
headless hosts may supply the same port, otherwise the fallback reads bounded non-interlaced
8-bit PNGs and explicitly refuses codecs it cannot decode. A text-only or unknown model must
refuse inspection without guessing image contents or raising the world schema.
Desktop `test/take-qc.test.ts` verifies that the shared media runner kills an active subprocess
when its owning turn aborts. Receipt projections deduplicate source identities and retain the
newest 256 entries; the append-only journal retains the complete byte audit.

Global Chat (master turn 225, approved as turn 224 revision 6; restored/amended model turn 195)
uses client test/global-chat.test.ts for scope/draft/transcription/recovery and the existing conversation suites.
Build global-chat-224.native-build.mjs, then run global-chat-224.application-check.mjs with
fine pointer and --touch for the actual App lifecycle, overlays, scoped send and simulated keyboard.
The bridge and media are deterministic fakes; installed microphone/codec/Voxa and physical keyboard
acceptance remain host checks.

Shared composer/model layout
uses `test/composer-row-layout.test.tsx`, `test/composer.test.tsx`, `test/model-picker.test.tsx`
and `test/harness-model-controls.test.tsx` from the client directory. Full-App checks for
World Chat (#2051) include 320/390/820/1440 light/dark, empty/multiline drafts,
long fixed model labels, notes present/absent, attachment/read controls and keyboard clearance.
Its browser regression uses 296/366/747px composer boxes inside an 820px viewport to exercise
the shared rows and the <=1099px World Chat cascade; this is separate from full-App captures.
The whole-page design
verification commands are in `design-system/global-chat-224.notes.md`: build the native and
master readers, then run `global-chat-224.parity-check.mjs` with mouse and `--touch`.
They compare matching native/master specimens and measure empty/multiline drafts, clipping,
overlap, at least 8px above/below toolbar controls, icon centring, centre hit targets and picker bounds. A negative control reproduces the original
desktop screenshot regression. Reports are local `.dev/` evidence, not agent/coordinator
acceptance. The author approved implementation on 2026-10-13.

Shared media evidence: from `packages/coordinator`, run
`node --import tsx --test test/media/agent-media-tools.test.ts test/media/agent-speech.test.ts test/media/speech-stretches.test.ts test/world-chat/media-inspection.test.ts`.
The first file uses real FFmpeg stereo and VFR fixtures; set `ARKE_AGENT_MEDIA_NATIVE_REQUIRED=1`
to fail when FFmpeg is unavailable, and optionally set `ARKE_FFMPEG`/`ARKE_FFPROBE` to host binaries.
Contract coverage and original-channel arithmetic live in `packages/contracts/test/agent-media.test.ts`.
`test/agent-audio.test.ts` covers script bounds and what a transcript's stretches may claim. Speech
tests exercise canonical multi-track extraction, exact bytes through the Voxa protocol, stretches
found over synthetic room tone, timed/text-only/silent stretches, word/source/view times, script
wording diffs, bad recognition, abort/late results, leases, budgets (a refused or voiceless read
spends no speech call) and schema-150 replay. The recognizer is a
deterministic fixture: these tests do not establish live model accuracy or perceptual listening,
and the stretch levels are untried on real film sound.
Existing image, leased MCP, replay and take-review suites remain required regressions.

Retained World Chat drafts (#2048): run coordinator `test/world-chat/retrieval.test.ts`,
`turn-result.test.ts`, `shape-drift.test.ts`, `run.test.ts`, `context.test.ts`, `action-guide.test.ts` and
`test/world/schema-version.test.ts`. The retrieval regression reopens location, character and
faction drafts beyond the visible message window, rejoins every page and compares exact sections,
metadata, evidence and group membership. It also checks revision/group changes between pages,
foreign cursors, unavailable hosts, world switches and the shared text budget. Turn validation
requires an exact final current-run draft receipt for updates, splits and duplicate creates;
it preserves unchanged historical source citations while still checking new citations and
refreshing world checks. Native validation
must additionally create and later revise those propositions through the configured writer;
scripted journal tests alone do not establish that workflow.

Prop library binding (#1921, SPEC-041 R-9/R-87..R-91) uses coordinator
`test/world-chat/retrieval.test.ts`, `actions.test.ts`, `action-guide.test.ts`,
`shape-drift.test.ts` and `test/references/prop-state.test.ts`; contracts
`test/prop.test.ts`; client `test/props-screen.test.tsx` and the shared reference-picker
consumer tests. Check exact record reassembly, complete scoped receipts, changed targets,
image bytes and reference changes, retired/superseded images and immutable take history.
Native acceptance additionally requires a real writer-prepared prop-image card, approval,
an explicit library replacement and reopening the world to verify all prior take bytes.
Compare full-App phone, tablet and desktop captures in light/dark with master turns 69
and 105f, including long filenames, reachable confirmation and native upload. A phone
capture uses browser composition, not Electron below its minimum window width.

Long conversation drafts (#1927) use coordinator `test/world-chat/turn-result.test.ts` and
`run.test.ts` and `summarisation.test.ts`, plus client `test/chat-reply.test.ts` and `chat-read-replies.test.tsx`.
Check exact retained/reopened text beyond 8,000 characters, strict whole-result validation,
chapter and paragraph display boundaries, and full-message Copy/Listen while paging.
Summary batches must fit the selected session's budget, retain every manuscript character,
and checkpoint only after all batches succeed; test cancellation and a later-batch failure.
Compare full-App phone/tablet/desktop light/dark captures with master turns 164 and 225;
check focus at each new part, sticky navigation/composer clearance and enlarged text.
Native acceptance additionally needs a real long writer reply and a reopened conversation;
scripted persistence and fixture rendering alone do not prove that workflow.

Oversized conversation messages (#1742): client `test/harness-model-controls.test.tsx` covers
idle and first-message drafts, passage prefixes, selection-menu drafts, automatic openings,
World Chat and the shared send guard. Check 16,000 characters still fit the transport schema,
while oversized drafts remain editable without a create, send or optimistic wait.

## Production Chat

Generation quote changes also run coordinator `test/world-chat/generation-quotes.test.ts`,
`test/bench/conversation-quotes.test.ts`, `test/world-chat/retrieval.test.ts`,
`test/audio/performances.test.ts`, `test/references/takes.test.ts`,
`test/references/background-finalization.test.ts` and
`test/world/founding-build.test.ts`. These cover preparation without jobs, default routing,
price/expiry/reference changes, pending result filing, frozen Bench reservations and cast audio,
founding retry authority and interrupted admission without automatic resubmission. Run
`node --import tsx --test` with those repository-relative test paths; no paid provider is used.
The quote regressions cover concurrent world-image/master-look
admission, distinct establish-look media, long shared Bench briefs, uncertain queue and
reservation admission without resubmission, empty provider results, and JPEG/WebP prop landing
with staging cleanup. Background finalization checks use a real prop state and verify that
chat-generated character sheets remain pending for separate selection.

Production Chat generation also runs coordinator `test/world-chat/production-generation.test.ts`,
`test/world-chat/production-take-filing.test.ts`, `test/world-chat/actions.test.ts`,
`test/bench/subject.test.ts`, `test/bench/subject-coordinator.test.ts` and
`test/takes/boundary.test.ts`; contracts `test/schemas.test.ts` checks Activity recovery.
These cover exact admission after approval, no admission on denial, selected-frame/video byte
changes, missing kits, retakes, image boards and video pass segments, candidate-only arrival,
recovery after media moves or a segment record is missing, and explicit Bench filing/acceptance.
Filing preserves the Bench source and refuses changed media, settings or destination selection.
Clearing a frame retains immutable takes and the accepted video selection.
Keep `test/arke-actions/review-regressions.test.ts` in this set: finalized quoted jobs settle
their open conversation cards after filing/ledger settlement, including failure and cancellation.
Filing recovery repairs the idempotent Bench journal link before completing the card, and a
first-frame route neither clears cast audio nor records an upload acknowledgement for it.

Frame-run and planned-dispatch chat changes also run `test/world-chat/production-batch.test.ts`,
`test/productions/frame-run.test.ts`, `test/productions/frame-run-coordinator.test.ts`,
`test/productions/dispatch-plans.test.ts` and `test/dispatch-refusal.test.ts` in the coordinator.
They check Generate/chat quote parity, read-only preparation, stale shots, durable run/plan
authorization, freshly quoted resume and retries, immutable board parents, late boundary byte
pins, human continuation gates, live card settlement and cancellation recovery without a
second purchase. The retired unplanned scene-dispatch command must refuse explicitly.
The same suite checks real jobs/plan receipts through model-action preparation: frame run/step
identities are discoverable without exposing job internals, plan cancellation observes current
folded state, automatic plan policies disclose their authorization, and long prompt display
does not alter frozen job prompts. A proven pre-authority refusal settles stale; an unreadable
authority continues to require reconciliation.

Production Chat context and state-read changes run coordinator
`test/world-chat/production-contexts.test.ts`, `test/world-chat/context-validation.test.ts`,
`test/world-chat/entry-context.test.ts`, `test/world-chat/action-guide.test.ts`,
`test/world-chat/context.test.ts`, `test/world-chat/run.test.ts`,
`test/world-chat/retrieval.test.ts` and `test/world/schema-version.test.ts`.
Client `test/scene-workspace-dock.test.tsx` checks context changes between shots and Stage.
The regressions cover bounded current action outcomes in later prompts, complete paged
production reads, changed-record cursors, durable frame-run reads without provider inputs,
explicit editor-request read requirements and the lazy schema-50 context boundary.
Run client tests from `packages/client`, and typecheck after the last test edit.

To check camera positions from production chat, run `node --import tsx --test test/world-chat/place-plan-read.test.ts test/world-chat/actions.test.ts test/world-chat/action-guide.test.ts test/world-chat/run.test.ts test/references/place-plan.test.ts` from `packages/coordinator`. Cover a read by location, the first position seeded by a scene, and the shared Plan after approval. A stale read, an unrelated scene or a denied removal must leave the place untouched.

Bench chat changes also run coordinator `test/bench/chat.test.ts`,
`test/bench/conversation-quotes.test.ts`, `test/bench/subject-coordinator.test.ts`,
`test/world-chat/generation-quotes.test.ts` and `test/world-chat/service.test.ts`; contracts
`test/world-chat-actions.test.ts`; client `test/bench-subject-session.test.tsx`. They exercise
approval-only session creation, Deny without side effects, crash rejoining without another
purchase, complete reference composers, immutable reruns, paged route privacy and stale
cursors, Keep/Select/Discard through the action lifecycle, source hashes and attachment
retention, runtime eligibility, public voice catalogue pagination, cloned-voice consent and byte changes, automatic audio disclosure, accepted-production discard recovery and refused-action schema preservation. The client regression sends a message from world Bench without a production id.

Production take inspection (#1414, SPEC-051 R-43) uses `list_takes`'s copyable `imageSources`
and the `production-take` arm of `view_image`. A frame take supplies its produced image; a
video take supplies one poster, seeking to the recorded in-point for a pass segment. Its
optional start-frame source names the take's frozen seeding frame, never the shot's current
selection. Coordinator `images.test.ts` checks discovery, pixels, segment positions and
refusals; `actions.test.ts` checks that the card's reason counts only current bytes served to
its own completed turn. A receipt from another turn/run or a changed image leaves the reason
metadata-only. These remain scripted model tests; the codec smoke uses real ffmpeg bytes.
Original media checksums are recorded on new generated, uploaded and Bench-filed production
takes at schema 54. Legacy takes without a frozen hash remain metadata-only; current probe
sidecars are not a substitute for original identity. A start frame must match the artifact ID,
path and hash frozen in `params.frameArtifact`. Production video inspection streams a verified
private file snapshot (4 GiB scratch ceiling, eight-second verification budget) into the bounded
decoder, rather than using the 50 MiB image-input allocation ceiling. The image suite includes
a 52 MiB source and verifies snapshot cleanup; take arrival tests verify original hashes and
the schema-53 reader refusal.

Production sequencing (#1417, SPEC-051 R-14..R-17) is covered by contracts
`test/turn-action-sequencing.test.ts` and coordinator `test/world-chat/actions.test.ts`,
`turn-result.test.ts`, `generation-quotes.test.ts`, `production-generation.test.ts` and
`test/productions/scene-commands.test.ts`. The cases cover fixed new-shot identities, blocked
and denied parents, interrupted binding recovery before/after parent approval, schema-54
reader refusal, prospective generation without dispatch, stale parent results, single-version
atomic batches and combined selection cleanup. These tests use scripted actions and fake
admission ports; the installed-app journey remains a separate acceptance check.

Production human controls also run coordinator `test/world-chat/human-decisions.test.ts`,
`test/productions/stage-review.test.ts`, `test/arke-actions/human-decision-parity.test.ts`,
`test/audio/character-sample.test.ts` and `test/audio/preparation.test.ts`, plus client
`test/human-decisions.test.tsx`, `test/scene-stage.test.tsx` and `test/voice-sample-take.test.tsx`.
These exercise ordinary screen commands settling the thread, read-only voice review discovery,
inline rights attestations, operation-specific cross-surface voice settlement, metadata-only
voice discovery with full Resume/Accept revalidation, retained Stage draft reopening without
overwriting unsaved edits, stale/duplicate Keep, discard, settled-draft archival, path containment
and interrupted host completion from pending or archived drafts without another construction. The parity
fixture requires every pipeline human command's in-thread surface and keeps those commands
out of model preparation. This scripted evidence does not replace installed-renderer acceptance.

Production Chat audio changes run coordinator `test/world-chat/production-audio.test.ts`,
`test/bench/chat.test.ts`, `test/bench/conversation-quotes.test.ts`,
`test/audio/performance-generation.test.ts`, `test/audio/performances.test.ts`,
`test/audio/table-read.test.ts`, `test/audio/character-sample.test.ts` and
`test/world-chat/action-guide.test.ts`; contracts `test/world-chat-actions.test.ts`,
`test/bench.test.ts` and `test/world-chat-shape.test.ts`; client
`test/human-decisions.test.tsx` and `test/bench-subject-session.test.tsx`.
These check quoted assigned voices, stale voice refusal, approval-only local preparation,
recovery without another provider purchase or tool run, unselected generated dialogue,
native human review and timing fences, production music ownership, denied cue dependencies,
separate editor acceptance, typed audio edits and named SFX refusal. Typecheck after test edits.
An installed-app audition and real provider qualification remain separate acceptance work.

For a Production Chat assembly (#3838), ask for the sound files linked to the
scenes in the order the card will place them. For example, use this input to
`list_artifacts` for the fourth scene in Saltlight.

```json
{ "productionId": "saltlight", "sceneIds": ["sc_04"] }
```

Follow every cursor with those same arguments. Cite the final receipt alongside
the timeline, scenes and takes reads. An empty result is valid for a silent scene.
Changing the order or the production requires another read. Other timeline actions
still need the complete inventory. Run the focused checks from the root with
`node --import tsx --test --test-name-pattern=3838 packages/coordinator/test/world-chat/actions.test.ts packages/coordinator/test/world-chat/retrieval.test.ts`.
They cover a 7,520-record library, scoped receipts and invalidation after a change.

Production whole-cut chat (#1420, SPEC-051 T-7) is covered by coordinator
`test/world-chat/actions.test.ts` (the `production whole cut` suite), contracts
`test/timeline-commands.test.ts`, and client `test/timeline-card-history.test.ts`.
They exercise approval-only ordered assembly, exact history and stale cards, typed overlay
split/rejoin with independently edited audio retained, local transcription quotes with no
pre-approval STT calls, changed bytes, cited subtitle drafts, and direct human Undo/Redo
matching. The suite also refuses overlay windows beyond measured video, undoes/redoes rejoin
with its empty split track removed, and cleans failed transcription files only after a durable
failure, including restart cleanup without another speech call. The contracts test replays placement into a remembered tail hole through both
history stacks. Run client tests from `packages/client`. Installed-app and real Voxa
acceptance remains #1427.

Production readiness (#1422, SPEC-051 T-9) is covered by contracts
`test/production-readiness.test.ts` and `test/world-chat-shape.test.ts`; coordinator
`test/world-chat/production-readiness.test.ts`, `retrieval.test.ts`, `turn-result.test.ts` and
`run.test.ts`, plus native `test/productions/drawn-frame.test.ts`, `interactive.test.ts` and
`manuscript.test.ts`; and client `test/production-plan-card.test.tsx`. These check accepted
image slots, beat pictures/text/routing and scanned traversal evidence, saved book prose,
audible voice placements, base picture placement and unmuted subtitles. Full production
exports carry the captured source fingerprint; changed sources and unstamped old exports
cannot prove current delivery, including after restart. Coverage also includes complete fenced reads,
stale checklist refusal, suggestion-only persistence at schema 60, restart reconstruction,
and live checklist rendering without Approve. `test/productions/export-receipts.test.ts` checks
immutable world-owned completion receipts, malformed/partial delivery refusal and read purity;
it also checks legacy and saved-timeline native video completion after receipt persistence;
the manuscript coordinator test recovers delivery after the app diagnostic log is removed and
refuses to report done when receipt persistence fails. `dialogue-timing.test.ts`, `render-plan.test.ts`
and `rehearsal.test.ts` cover the shared current placement validation and covered-line walk.
Readiness regressions also exercise Stills without Cut, routing for every branching format,
bounded current-choice traversal summaries and status-only plan snapshots while percentage
events continue normally. Stills require no unsupported full-production export, branching formats
require an interactive package, display/dispatch metadata does not stale delivery, and first export
timestamps keep paging fences stable. The client card skips derivation across percentage-only
store updates. Run client tests from `packages/client`.

Frozen production previews and turn approval (#1425) use client `test/production-card-body.test.tsx` and `test/production-plan-card.test.tsx`, plus coordinator `test/world-chat/actions.test.ts`, `test/arke-actions/lifecycle.test.ts` and `test/world/schema-version.test.ts`. They check all forty shots as the review's compact shot list (issue 3145: number, title, length, cast and description, a picture only where a shot has one, no workspace row), screenplay changes and removed blocks, eligibility, dependency completion, stopping at refusal, duplicate gestures and the schema-61 reader refusal. Run `node scripts/smoke-production-card-body.mjs` with Chrome installed (`ARKE_CHROME` overrides its path) to check the full client cascade at 360, 390, 984 and 1200 px, including a shot list that grows with the card rather than scrolling inside it, with no row taller than 160 px. These are renderer and authority checks; the installed journey remains #1427.

Generation media and Select (#1425) also use client `test/production-card-media.test.tsx`, coordinator `test/world-chat/generation-quotes.test.ts` and the “Select prepares”/board cases in `test/world-chat/actions.test.ts`, plus contracts `test/production-card-media.test.ts`. They check sealed quote projection with zero dispatch, cross-purchase refusal, duplicate preparation, Deny/Approve/stale review fences, live filed results and retained receipts. The Chrome script above now checks native board grids, reference/result cards and take comparison at all four widths. This is layout coverage with fixture media addresses, not installed provider playback. Select sends `conversation-take-review-prepare`; only the resulting card’s separate decision changes a shot selection.

Timeline and export bodies (#1425) use client `test/production-timeline-export.test.tsx`, contracts `test/production-timeline-card.test.ts`, the whole-cut/editor-recovery/local-export cases in coordinator `test/world-chat/actions.test.ts`, and desktop `test/reveal-media.test.ts`. They check frozen native tracks, removed ghosts, affected ranges, exact approved tracks, schema-62 reader refusal after first use, export identity isolation, retained completion playback, and confined desktop reveal including world/window changes during lookup. The Chrome script includes timeline/export modes at all four widths; its fixture addresses establish layout, not installed playback. Run desktop `npm run smoke:main --workspace @arke-studio/desktop` after bridge wiring changes.

Live audio and non-shot result use (#1425) also use coordinator `test/world-chat/generation-card-results.test.ts`, `production-audio.test.ts` and `test/bench/conversation-quotes.test.ts`. They verify filed outputs during other in-flight work, exact recorded job correlation, unchanged sealed admission evidence, pending/discarded/foreign output refusal and safe media addresses. Client media tests cover voice results without picture Select, frozen audio reference players, retained results and Use as… requests naming the owning result/action/session. Use as… sends an ordinary human request in the same conversation; filing, performance review and cue placement still use existing separately decided authorities. Chrome adds an audio mode with expanded use controls at all four widths.

For SPEC-051 R-55/R-57 (#1425), client `production-card-body.test.tsx` and
`frame-run.test.tsx` cover frozen native Stage targets, exact playblast completion,
live run correlation and per-job frame thumbnails. The focused `approved Stage action`
coordinator case verifies host replay and recovery preserve the immutable video receipt;
`retained construction` cases preserve human Keep without another renderer handoff.
The production-card Chrome smoke also checks Stage and run bodies at all four widths.

Production Chat end-to-end acceptance (#1427, SPEC-051 R-1..R-3) uses coordinator
`test/world-chat/production-acceptance.test.ts`. The same thirteen-step scenario runs with
stub providers and either an injected encoder or real FFmpeg/FFprobe; CI retains the native
film, subtitles and per-card approval/spend report on Windows and Linux. See the
[acceptance guide](production-chat-acceptance.md) for commands, coverage boundaries and the
remaining installed Windows real-provider journey. Queue `test/queue/dispatcher.test.ts`
also checks retryable Bench score filing without a second purchase.

Production Chat Studio (#1426) uses client `test/production-studio.test.tsx` with the existing conversation, human-decision, card, timeline and frame-run cases. It checks non-authorizing Show, forty pending shots, live settlement, pinning, single mounted full-size cards, unsent drafts, proposal settlement, that a closed Studio draws no canvas, and that it renders to a string beside the global linkedom document the screen tests install. Phone Stage access (R-68) is the head's Conversation press in `test/scenes-layout.test.tsx`. Run `node scripts/smoke-production-studio.mjs` with Chrome installed (`ARKE_CHROME` overrides its path) for the full cascade at 360, 390, 984 and 1200 px: phone view switching, Fold/desktop columns, native shots/board/Stage/Cut, Understanding/Proposal, widening and preservation of the original composer/card DOM instances. These checks use fixture media; installed provider playback and the complete conversation journey remain #1427.

The Studio smoke uses the real contenteditable composer for #1923: mouse and keyboard input
before expansion, after card review, after closing and after reopening Studio must retain the
draft, focus and Send availability. No authoring message is submitted.

## Conversational video production setup

After `npm run build`, run `node --import tsx apps/desktop/scripts/smoke-production-setup.mjs`
from the repository root with a desktop display. The test uses a real coordinator, the built
client and sandboxed preload, a disposable fixture world and a scripted writing harness.
It follows [the film setup route](../film-takes.md#start-a-film-from-an-idea) without a paid
model or media call.

- At 1,440 pixels the author can reach Send while the outline scrolls independently.
- At 390 pixels Space opens **Production so far**. Escape returns focus to its button.
- At 780 pixels both panels fit side by side. The same title and question survive resizing.
  Space opens the review before the test chooses **Create production**.

Check the screenshots at the printed temporary path. The test opens the saved outline in
**What it understood**, checks the narrative and reloads **Score → Read** to verify the
first screenplay action. It also checks the saved synopsis, a single writing turn and no media jobs.

The focused domain suites are contracts `test/production-setup.test.ts`, coordinator
`test/productions/setup.test.ts`, `setup-plan.test.ts`, `setup-run.test.ts`, and client
`test/production-setup.test.tsx`. The lifecycle suite injects actual commit journal failures;
its recovery assertions must pass without dismissing external-edit warnings.

## AI Stage and camera-reference changes

Follow [Stage evaluation](stage-evaluation.md) for fixture constraints, the actual WebGL/MP4 gate
and separate live-model cinematic evaluation. Focused regression set from the repository root:

```powershell
node --import tsx --test packages/contracts/test/staging.test.ts packages/contracts/test/stage-camera-semantics.test.ts packages/contracts/test/stage-scenes.test.ts packages/coordinator/test/productions/stage-construction.test.ts packages/coordinator/test/productions/stage-playblast.test.ts
```

Use the client scene-workspace tests for Keep/Discard and scope controls, and coordinator scene
commands/bench tests for versioning, restore and reference admission. No paid generation is part
of the normal gate.

Coordinator `test/harness/stage-model-journey.test.ts` carries a live Stage model override through image-read receipts, canonical provenance, Keep, reopen and cancellation. It uses scripted model responses and PNG fixtures with the real coordinator and world persistence; renderer output and generation quality are separate checks.

## Cut, editor and effects

For editor effects T-1 (SPEC-053 accepted), run contracts `test/editor-effects.test.ts`,
`test/editor-effect-protection.test.ts`, `test/editor-request.test.ts`, `test/timeline.test.ts`
and `test/render-plan.test.ts`, together with coordinator `test/productions/timeline-effects.test.ts`,
`test/productions/editor-requests.test.ts`, `test/productions/timeline.test.ts` and the timeline
migration/world schema tests. These verify authored state, retained phase/fades, granular
protection, direct-human versus generic acceptance authority, schema-floor persistence and
legacy compatibility. They do not establish renderer or real-UI acceptance; that evidence is
recorded with the subsequent implementation slices. Run the root lint/typecheck/build gates
after the final test edit and run client tests from `packages/client`.

For ordinary exported picture overlays, `node --import tsx scripts/smoke-cut-overlay-boundaries.mjs`
compares each decoded MP4 frame with the Cut plan around adjacent, overlapping and subframe
placements. It also decodes a captioned film and checks when each cue appears and disappears,
including a one-frame cue at the end. It runs in the Production Chat film job and accepts
`ARKE_FFMPEG` or FFmpeg on PATH.

Editor effects T-2 adds contracts `test/editor-effect-renderer.test.ts`, client
`test/editor-effect-preview.test.ts` and coordinator `test/media/editor-effect-native.test.ts`.
The native tests use real FFmpeg/FFprobe (`ARKE_FFMPEG`/`ARKE_FFPROBE` or PATH); set
`ARKE_EFFECT_EVIDENCE_DIR` to retain measured parity evidence. The frame-boundary case covers
stills, video, scoped alpha and composition alpha at exact
half-open intervals after gaps, at 24/25/30 fps and inside nonzero export windows. Run
`node --import tsx scripts/smoke-editor-effects-preview.mjs` for real Chrome decoding, source
alpha, contained targets, multiple picture layers, all six presets and seek/worker checks.
The Effects workflow installs Chrome for Testing 156.0.8078.47 through a commit-pinned setup
action and passes its exact binary through `ARKE_CHROME`; `ARKE_EFFECT_CHROME_VERSION`
asserts the version actually exercised. Runner-provided Chrome varied between green and
terminated jobs on the same Ubuntu image. This pins the previously passing decoder rather
than relaxing assertions, deadlines or Linux coverage. Local runs can still choose their own
`ARKE_CHROME`; a different browser is a separate qualification result.
Ubuntu CI grants user-namespace access only to that exact installed fixture binary using a
root-owned AppArmor profile, following Chromium's documented per-binary approach. The downloaded
testing browser does not inherit Ubuntu's packaged-Chrome profile. The workflow preserves
Chrome's sandbox and the system-wide namespace restriction; it changes no end-user installation.
Measure a paused Cut monitor after an edit with `node scripts/benchmark-cut-spans.mjs`. It runs 1,000- and 4,000-slate cuts in Chromium, records span construction, monitor commit and two animation frames, and separately counts base-item reads. Each median excludes two warm-up edits and uses eleven trials.

`node --import tsx scripts/benchmark-editor-effects.ts --output <report.json>` records the
runtime, hardware, capability profile, frame digests, near/far seek times, worst overlap raster
times and process memory. The native production acceptance CI job repeats these measurements
on Windows and Linux and retains the reports. These fixtures establish renderer behaviour;
the two real scratch-world manual/Arke music-video passes remain distinct acceptance evidence.
Run `node --import tsx scripts/benchmark-sparse-effect.mjs full` and repeat with `active` in a fresh process. Both render the same seeded dust at frames 7,200–7,247 on a 64×64, 24 fps composition. The first requests the full 14,400-frame intermediate and the second requests 48 frames. The command records native alpha generation and verification time, the FFV1 intermediate's final size (its peak on disk), and peak resident memory for the Node process including its raster worker. Native compositor tests also compare full and sparse pictures for Normal, Screen and Add over transparent source edges.
Host changes also require desktop `smoke:main` and a real sandboxed Electron file-page smoke.
Run `node --import tsx apps/desktop/scripts/smoke-editor-effects.mjs` after the build to check
the emitted worker under the built page's CSP and Electron sandbox; `ARKE_EFFECT_SMOKE_REPORT`
optionally retains its report. This complements `node apps/desktop/scripts/smoke-editor-import.mjs`
for the private transport/native file bridge.

To check the Cut's sound against the export clock (#3828), put FFmpeg and FFprobe on PATH
or set `ARKE_FFMPEG` and `ARKE_FFPROBE`. Run this from `packages/coordinator` and check for
zero skips.

```sh
node --import tsx --test test/media/export-sound-format-native.test.ts test/media/editor-effect-audio-native.test.ts
```

The fixture places impulses at the first and last samples of a cue, starting at frame 0 or
frame 1 at 24 fps. Both channels must preserve both samples through one limiter and through
the second limiter on a raised master. The analysis test compares PCM with that same mix.
For a trimmed AAC movie, compare the first 4,800 samples on each channel with
a continuous decode. Include trims before and after a delayed audio stream
begins, plus a reply 3.5 seconds into the movie.

In `export-sound-format-native.test.ts`, check a 165-frame Cut with two
late cues. Both channels must carry the first and last samples of each
cue and silence from frame 96 through frame 164. Check the mixer output
before final padding as well as the limited mix. In the full Episode 2
practice case, repeat the HD export on the same inputs. Expect 7,083
pictures at 24 fps and 14,166,000 audio samples per channel at 48 kHz
before decoder padding. The shorter track was intermittent in HD.

In `export-sound-format-native.test.ts`, decode both the 91-frame
composited movie and the 392-frame plain Cut. The latter uses 256-sample
FLAC blocks to reproduce a long episode’s timestamp gap in 16 seconds.
Also encode a 142-frame copy in two passes. Check the picture count
and probe the audio stream’s `time_base` and `duration_ts` with FFprobe.
At 24 fps the 91, 392 and 142 frames must give 182,000, 784,000 and
284,000 ticks respectively at 1/48,000 second per tick. Comparing
rounded milliseconds misses a 32-sample difference. Check for the
tone in the last 480 samples, ignoring decoder padding beyond the Cut.
The send-copy and crossfade tests check the picture frame limit.

Run `node --import tsx --test test/media/send-copy-loudness-native.test.ts` from
`packages/coordinator` with the same tools. Check the decoded **Fits in** copy. A
knock at sample 0 and one shifted by 256 samples must each stay at or below
−0.5 dBTP. Check that a quiet passage reaches about −20 LUFS and a louder one
keeps its original level. A reading from the limiter alone misses AAC overshoot.

Editor effects T-3 adds contracts `test/editor-effect-analysis.test.ts`, coordinator
`test/productions/editor-effect-analysis.test.ts`, `editor-effect-analysis-cache.test.ts`,
`test/editor-effect-analysis-transport.test.ts` and `test/media/editor-effect-audio-native.test.ts`,
plus client `test/editor-effect-analysis.test.ts` and `test/editor-effect-readiness.test.tsx`.
The native tests use real FFmpeg PCM: ordered mixed sample rates/layouts, shared limiting,
ducking, source windows, muted silence, cancellation and file/executable replacement. The
`test/media/ffmpeg-graph-probe.test.ts` checks host capability refusals; the native audio fixture
also runs a graph larger than Windows' argument limit from a file with a spaced path. Exercise
both FFmpeg 6's legacy graph option and FFmpeg 7–9's option-file syntax in platform checks. Set
`ARKE_EFFECT_NATIVE_REQUIRED=1` to require FFmpeg, and `ARKE_EFFECT_EVIDENCE_DIR` to retain the
native report. `node --expose-gc --import tsx scripts/benchmark-editor-effect-analysis.ts
--output <report.json>` measures streaming DSP, bounded cue/curve preparation, reactive seeking
and the eight-layer Smoke profile; its `--expect-fixtures-sha256` option gates cross-platform
feature/pixel identity. CI retains this report alongside native and browser evidence.
Analysis must leave timeline bytes, revision, Undo and production object identity unchanged.
Ready metadata and fetched manifests are separate; test stale arrivals and same-fingerprint file
replacement as well as authored edits. Changes to the manifest route also require the actual
sandboxed Electron file-page transport smoke and `smoke:main`.

Editor effects T-4 adds client `test/editor-effect-library-tracks.test.tsx`,
`editor-effect-inspector.test.tsx`, `editor-effect-target-area.test.tsx`,
`editor-effect-controls.test.tsx`, `editor-effect-integration.test.ts` and
`editor-effect-draft-analysis.test.tsx`, with the readiness and shared gesture suites. Contracts
`test/editor-effect-authoring.test.ts` and `editor-effects.test.ts` cover protected response
selection, explicit beat overrides, uncovered passages and signed retained curve phase.
Exercise gesture cancellation, stale saved revisions, overlap selection, normalized area/curve
typing and dragging, exact boundary versus fixed passage protection, and explicit Release.
Use the real authenticated editor at desktop, Fold and 390/320px phone sizes in both themes;
keep screenshots of keyboard focus, scrollable Inspector sections, target/source choices and
export readiness. Real manual authoring evidence is separate from component fixtures.

Browser media import uses contracts/client `test/browser-media-import.test.ts` and coordinator
`test/artifacts/browser-media-import.test.ts`, `upload-artifacts.test.ts`, `test/productions/editor-import.test.ts`,
`test/transport.test.ts` and `test/remote-access.test.ts`. These cover selection/cancel, byte/name
bounds, confined spool cleanup, read-only refusal, the editor fence, unchanged desktop paths and
remote/model refusal. Run the client dev-session tests from `packages/client`, plus desktop
`test/transport-auth.test.ts`, `test/preload-auth.test.ts`, `npm run smoke:main --workspace @arke-studio/desktop`
and `node apps/desktop/scripts/smoke-editor-import.mjs` after building. The latter opens a real
sandboxed Electron file page and verifies the native File courier and private session capability.

Editor effects T-5 adds contracts `test/editor-effect-proposal.test.ts`,
`editor-effect-review.test.ts` and `timeline-trusted-steps.test.ts`; coordinator
`test/productions/editor-effect-requests.test.ts`, `test/world-chat/effect-proposal-authority.test.ts`,
`effect-proposal-scope.test.ts`, `effect-proposal-reads.test.ts` and the candidate cases in
`test/productions/editor-effect-analysis.test.ts`. Run the existing timeline/request, world
commit/recovery/schema, conversation lifecycle/action/retrieval and transport suites too.
Check mixed human/model protection, old-parent sticky revisions, exact scoped Release, limits,
read-only resume, stale media/profile/resolution, crash recovery, and receipt retries after Undo.
For ordinary effects chat, include `world-chat/action-guide.test.ts` and the after-Apply cases in
`effect-proposal-authority.test.ts`: no form is required to prepare a bounded proposal, editor
scope cannot be overridden, invalid bindings are refused, and no review/release/apply authority
is inherited. Client `editor-effect-preparation-panel.test.tsx` checks authored effect selection
on ordinary messages as well as passive arrangement preparation.
Native analysis tests require FFmpeg/FFprobe; use `ARKE_EFFECT_NATIVE_REQUIRED=1` to make missing
native support fail. The precommit validator must not prepare analysis, and tests must exercise
an external metadata change while the write gate suppresses watcher adoption.

Editor effects T-6 adds client `editor-effect-arrangement-request.test.ts`,
`editor-effect-arrangement.test.tsx`, `editor-effect-proposal-card.test.tsx`, and the
`editor-effect-review-*` tests for exact controller/transport joining, navigation, position,
readonly legacy trims, source freshness, pending projection and shared playback. Include
`editor-effect-frozen-analysis.test.tsx`, `editor-effect-integration.test.ts`,
`human-decisions.test.tsx` and `production-studio.test.tsx`; coordinator
`test/world-chat/human-decisions.test.ts` checks unsaved revision-zero proposal projection.
Run the real authenticated editor and configured Arke harness for the two acceptance exports.
Capture Current before preparation/arrival, the exact reviewed version after a human Review,
pending adjustment/Undo, sticky revision arrival, explicit Release/review, stale Update and
one-revision Apply. Check desktop, Fold and 390/320px sheets in both themes, one soundtrack and
unchanged playhead across comparison. Component fixtures are not evidence of a real model run
or a delivered video. Verify full-song exports and actual preview captures with FFprobe/FFmpeg.

For a long-cut audio change, run `node scripts/benchmark-cut-audio.mjs eager` and repeat with `window`.
Both use the same ten-minute fixture with 120 dialogue tones and 40 overlapping ambience placements,
speech ducking and a fade. The eager run loads the monitor from Git revision `79216dcc9476`, so its
source must be present locally. The window run exercises the current production hook.

Three paired headless Chromium runs on Windows yielded these measurements. Each run used a fresh
browser, five play/stop cycles and five distant seeks. The audio tap measures when the expected
tone reaches the rendered mix. Physical speaker latency is outside the measurement.

| Measured quantity | Eager | Two-second look-ahead |
|---|---:|---:|
| Peak attached media elements / Web Audio nodes | 160 / 321 | 2 / 5 |
| Peak streams with newly decoded bytes per nominal 25 ms sample, median of runs | 125 | 2 |
| Median peak JS heap | 3,632,459 bytes | 3,107,191 bytes |
| Median sampled peak Chrome process-tree working set | 981,274,624 bytes | 796,446,720 bytes |
| Median first audible dialogue / distant seek | 25.1 / 29.4 ms | 20.0 / 27.5 ms |
| Slowest observed first dialogue / seek | 30.0 / 39.3 ms | 28.0 / 38.0 ms |

The working-set total sums Chrome processes sampled with psutil at 25 ms and includes shared pages.
The decoded-byte counter measures activity within a sample. Both tones were present in each
run's sampled overlap, and both implementations released all source URLs and closed
the audio context on unmount. The client tests also verify source inpoints and the individual
gain values for overlaps, fades and ducking on a seek. New media at a distant destination now
loads on demand, so cache and storage speed can affect seek latency.

Run client `test/playback-engine.test.ts` for the transition between
movies on the same layer. Let the second file become ready 100 ms into
its shot. Check the first seek uses the current source offset and the
next frame runs without a second seek. Repeat with a paused Cut.

For a picture that fails after planning, run client `test/cut-preview.test.tsx`
and `test/cut-scenes.test.tsx`. On a temporary copy, make one movie unavailable
while a title covers it. Check for the shot warning and uninterrupted sound.
Play into the next shot, then compare an approval with a missing retained
picture. The comparison should report that failure even when the current
file is readable.

For a scene or episode ending before another shot, run client `test/editor-loop.test.tsx`.
End with a one-frame insert. Let playback finish, replay, pause across a delayed
frame and seek by hand to the next shot. Check that only the manual seek or
whole-video loop shows the following shot. The duration label should agree with
the inspector even for a half-second remainder.

Whole-delivery Loop changes need client `test/editor-loop.test.tsx`, `editor-loop-media.test.ts`,
`playback-engine.test.ts`, `plan-audio.test.tsx`, `cut-layout.test.tsx`,
`editor-effect-review-transport.test.tsx` and `editor-effect-preview.test.ts`. Run them from
`packages/client`. The cases cover overshoot, short wraps below media drift tolerances, immediate
resume of ended sources, stale worker results, absolute effect frames and local-only controls.
Also exercise the actual Loop button at desktop and 320px width with real short video/audio and
the long-song effect arrangement, retaining paused frames after wrap and switching
Current/Suggested without starting another soundtrack. Unit fixtures do not establish real-time
decoding or visual/audio continuity.

For fixed-cut crossfades (SPEC-054), run client `test/editor-transitions.test.tsx`, contracts `test/editor-transitions.test.ts` and
coordinator `test/productions/editor-transition-requests.test.ts`. These cover exact ordered
pairs, short adjacent joins, independent protection, retained manual adjustments, fresh Review
after release/update, one-step Apply/Undo, source invalidation and schema 76. Coordinator regression
coverage also requires the derived-write gate to remain available while preparing audio-reactive
dependencies, then refuses changed Current or pending decisions on re-entry. The real FFmpeg
crossfade case in `test/media/editor-effect-native.test.ts` compares every frame of an odd-length
blend with source alpha, scoped effects and an upper picture track against the preview compositor.
Use `ARKE_EFFECT_NATIVE_REQUIRED=1` and `ARKE_EFFECT_EVIDENCE_DIR` to require and retain it.
Application acceptance additionally uses an isolated scratch world through the normal join,
batch, protection, Arke composite and export controls. Compare matching states with approved
designs 216–219 at desktop, Fold and phone sizes; the design fixture alone is not acceptance.
Client `test/cut-layout.test.tsx` also checks the inline phone transition Inspector, its retained
state across Fold resizing, and returning to the timeline without authoring a command.

For Air Particles and layer blending (SPEC-055), run contracts
`test/editor-air-particles.test.ts`, `test/editor-effect-proposal.test.ts` and
`test/editor-effect-renderer.test.ts`; client `test/editor-air-particles.test.tsx` and
`test/editor-picture-review.test.tsx`; coordinator
`test/productions/editor-picture-requests.test.ts`. These exercise deterministic late seeks,
physics/texture controls, Pattern protection and sticky edits, clip lineage across splits,
fixed passage protection, explicit Review/Release, exact Apply and one-step Undo.
Require the native `test/media/editor-effect-native.test.ts` suite with
`ARKE_EFFECT_NATIVE_REQUIRED=1`; its Screen/Add case compares source alpha, clip opacity,
scoped/composition effects and crossfades against the shared compositor (at most four
8-bit channel levels of native rounding). After building, run
`node --import tsx apps/desktop/scripts/smoke-editor-effects.mjs` for all seven presets
through the sandboxed Electron file-page worker. Compare live Inspector, phone sheet and
Arke cards with approved turns 220–223; label locally staged cards as fixtures when no
model call was made. Keep world media and acceptance captures outside the public repository.

## Independent editor media

After building desktop, run `node apps/desktop/scripts/smoke-editor-import.mjs` from the repository root. It opens a hidden sandboxed Electron file page with the built preload, supplies real file-backed selections, and verifies ordered path resolution and private authentication. It uses a temporary profile and requires a desktop display (it is separate from headless CI).

For an actual encode/decode of the zero-scene import, detach and edit journey, set `ARKE_TEST_FFMPEG` to the installed ffmpeg executable and run coordinator `test/productions/editor-import.test.ts` from `packages/coordinator`. Without that variable, only the native encode case skips; persistence, stale revision, cancellation and role regressions still run. The native case creates its own short test footage and removes the original source files before exporting.

## Chapters and manuscripts

Chapter review: run the contract evidence tests, coordinator production and harness review tests, and client review tests described in [chapter-review.md](chapter-review.md). Include action registry and picture-brief tests when changing orchestration or camera guidance. Fixture tests do not establish live-model judgment quality.

Explicit chapter drafting (#1928) uses coordinator `test/world-chat/chapter-draft.test.ts`,
`chapter-brief.test.ts`, `run.test.ts`, `input-journal.test.ts` and `test/application/writing.test.ts`,
plus client `test/chapter-workspace.test.tsx`. Verify that the drafting presses require one complete
manuscript action, ordinary questions remain conversational, and advice gets only the existing
single corrective attempt. A drafting press must flush pending prose, wait for the latest save
acknowledgement, and cancel its queued request after a refusal or disconnection. Queued promotion,
reopen and explicit retry must retain the drafting
intent; full current-manuscript reads share the leased context budget. Native acceptance uses a
disposable Undersong copy: draft through the public command or chapter press, inspect the pending
proposal, accept and reopen, preserving unrelated plan fields and completed media. Compare the
unchanged chapter and global Chat composition at phone/tablet/desktop with master turn 227 revision
4 (227u/v/y) and turn 225. These checks do not establish the literary quality of generated prose.

Chapter authoring freshness (#2065) uses coordinator `test/world-chat/retrieval.test.ts`,
`actions.test.ts` and `chapter-brief.test.ts`. Read the complete `list_chapters` plan scope,
then advance another chapter's narration and approve a status-only edit. The manuscript must
remain exact. Prose, metadata, membership and order changes still refuse; full inventory and
full target reads still fence derived records. Partial, foreign and inappropriate scoped
receipts must not authorize actions. Native acceptance repeats authoring plus narration on
a disposable world through public commands; simulated summary changes alone are not that proof.

Original chapter checkpoint (#1735): coordinator `test/productions/chapters.test.ts` covers
blank first writes, serialization-equivalent saves, v1 retention through repeated autosaves,
stale-base refusal, clearing and Restore. Run alongside `test/world/commit.test.ts` for the
existing transaction/history guarantees. Client `test/chapter-workspace.test.tsx` checks that
the first saved checkpoint is immediately available through existing Compare/Restore controls.

## Chapter workspace layout

For chapter layout changes, run `node scripts/smoke-chapter-layout.mjs` from the root with a
desktop display. It renders fixture chapters in sandboxed Chromium at laptop and desktop sizes,
checks the manuscript and stacked cards, the Markdown selection gutter, and model resets on
series and microdrama overviews. It never opens a user's world. Set `ARKE_LAYOUT_SCREENSHOT`
to a PNG path to capture the 1200×791 source view for visual inspection.

For hidden chapter autosave (#1746), run client `test/chapter-workspace.test.tsx` and
`node --import tsx scripts/smoke-chapter-autosave.mts` from the repository root with a desktop
display. The native check mounts the real rich/Markdown editors in a sandboxed Electron file
page, hides/minimises its own window and verifies eight saves through the fenced chapter writer
in a disposable fixture world. Hidden transitions must send before the normal debounce; some
Windows display sessions report a minimised renderer as visible, in which case the check verifies
normal persistence and reports that visibility honestly. It does not exercise force-quit recovery
or establish the original report's elapsed delay. No author world or provider is used.

## Audiobook and narration

Audiobook proposal and spend reviews (#1675) use client `test/chapter-audiobook.test.tsx`
and `test/sheet-stacking.test.tsx`. Run `node scripts/smoke-audiobook-panels.mjs` with Chrome
installed (`ARKE_CHROME` overrides its path) for the native modal journey at 1800, 1200, 800
and 390 px: open dock and block, receive an illustration, receive a read quote above it,
Escape back to the proposal, then accept once. It checks one active dialog, keyboard focus,
contained price controls and absence of background purchases, and writes screenshots and
measurements into the printed temporary directory. The fixture uses invented prose and a
capturing bridge; no installed app, world or paid provider is involved.

Chapter narration Activity (turn 206, #1684) has focused contracts identity/cost tests,
coordinator `test/productions/audiobook-activity.test.ts` for restart, corruption and stop
ordering, and `audiobook-grouped.test.ts` for provider success followed by local alignment
and durable block writes. The grouped suite also covers local transcription failure, preserved
received WAVs across reopen, retry without synthesis and previously completed groups. It checks
paid grouped Hear retries against the original cache identity and world/production/chapter scope,
without creating chapter takes;
`test/voice/transcription-rate.test.ts` distinguishes an HTTP 503 from a successful empty
transcript (#1932). Client `activity-panel.test.tsx` and
`queue-toaster-lifetime.test.tsx` cover one row and bounded receipts. Run
`node scripts/smoke-audiobook-activity.mjs` with Chrome (`ARKE_CHROME` overrides its path)
for synthetic screenshots and overflow/action measurements at 1400, 390 and 320 px.
`node scripts/smoke-audiobook-parity.mjs --output <review-directory>` renders the eight approved
turn206 frames directly from the master alongside real components at matching viewports. Its
`paired.html` preserves full frames and separately crops the affected receipt/footer/panel;
the master chapter background is schematic, while the actual side uses the retained chapter
screen. The harness uses its own headless Chrome profile and public synthetic content.

Chapter export inclusion (turn 209, #1688) has scoped listening/player and video regressions in
coordinator `test/productions/audiobook-listening.test.ts` and `audiobook-video.test.ts`. They
cover incomplete/missing chapter refusal, manifests, delivery identity, unchanged encode reuse
and interrupted-job recovery; client `audiobook-export.test.tsx` covers scope/format changes and
stale readiness, and `chapter-audiobook.test.tsx` covers the missing-block quote and return.
Run `node scripts/smoke-chapter-scope-parity.mjs --out <review-directory>` for fourteen literal
master/full-App pairs: chapter action menus, normal Read, ready Direction, Activity, both export
formats/scopes, blocked recovery, render progress and desktop/phone return. The bridge validates
its synthetic events and asserts no export fallback, no implicit read confirmation, no cancellation
on close, selected-block/focus return and reserved native footers. Use `--frame 209o --width 320`
or `--frame 209o --text-scale 2` in a separate output directory for supplementary narrow/text-zoom
captures. Retained detailed destinations and known schematic differences are labelled explicitly
in `paired.html`; screenshots alone do not establish universal visual parity. Chrome runs headless
with a dedicated profile; this test never attaches to the installed app or a private world.

Canonical picture clothing (#2069) uses coordinator `test/productions/audiobook-picture-brief.test.ts`
and the existing `audiobook-picture-suggest.test.ts` / `audiobook-picture-only.test.ts` paths. Check
that a named other person wearing an outfit or handling their explicitly own clothing does not
suppress the depicted person's main-photo appearance. Keep warnings for unresolved garment
possessors (including a named actor removing her/his/their outer layer), ambiguous names, compound
clauses, the depicted person's own changes/removals, missing references and selected kit looks.
This advisory check neither rewrites historical checks nor establishes semantic wardrobe ownership.

Audiobook connection interruption (#2067): coordinator `test/productions/audiobook-grouped.test.ts`
covers thrown and durable offline failures in solo/grouped reads, no later provider requests or
review flags, exact saved-take/part preservation and explicitly confirmed recovery. Run it with
`test/queue/classify.test.ts` and `test/productions/audiobook-activity.test.ts`; queue retry policy
and witnessed terminal errors remain separate. Compare the existing turn-206 Activity interruption
wording at phone, tablet and desktop widths. Synthetic component screenshots do not establish
native provider recovery; report any controlled live interruption separately.

Retail chapter MP3 delivery (SPEC-047 R-22/R-23): coordinator `test/audio/retail.test.ts` and
`test/productions/audiobook-listening.test.ts`; client `test/audiobook-export.test.tsx`.
Set `ARKE_FFMPEG` (optionally `ARKE_FFPROBE`) to a qualified installed/bundled encoder for actual
mono/stereo encoding and the complete chapter export; native cases otherwise report skipped.
World-store tests require native temporary-file rename access on Windows. See
[retail chapter audio](audiobook-retail.md) for measurement boundaries and the focused command.

Unavailable picture targets (#1812): coordinator `test/productions/audiobook-picture-rejection.test.ts`
checks correlated pre-dispatch failures for the picture and its linked Tall without queueing work.
Client `test/audiobook-picture.test.tsx` checks that the existing card leaves Generating and shows
the reason, ignores unrelated request ids, and never retries automatically.

Whisper name hints (#1670): voice `test/name-hints.test.ts`, coordinator
`test/voice/name-hints.test.ts`, `test/voice/transcription-rate.test.ts` and
`test/productions/audiobook-grouped.test.ts` cover bounded name selection, per-request Unicode
transport, cancellation, grouping and existing split refusals. Voxa's sidecar HTTP tests and
Whisper local-model tests cover the receiving endpoint and native initial prompt. Synthetic
local-audio A/B evidence does not qualify the original chapter 6–15 recordings or justify
relaxing matching thresholds. Native checks use cached models and make no provider requests.

PCM narration fixtures must contain the duration their header describes: filing now measures
16-bit PCM directly (issue #2781), before any injected media probe. Player-export and audiobook
tests use real three-second buffers; restoration tests seed an obsolete persisted duration
and verify that the restored synthesis-cache bytes are measured afresh. Tests for legacy unmeasured takes explicitly remove the sidecar measurement after
filing. Keep those tests exercising missing persisted metadata rather than relying on a null
probe to make valid PCM unmeasured (SPEC-047 R-14/R-15, PR #2838).

## Audiobook layers

For changes to the audiobook player, the Export audiobook sheet or a window-wide layer opened from
a page head, run `node scripts/smoke-audiobook-overlays.mjs` from the root with Chrome installed
(or `ARKE_CHROME`). It renders the fixture book's door and a chapter at 320, 390, 820, 1100, 1440, 1920 and 2560
wide, plus 200% text at 1440 and desktop chrome at the native 1024px minimum. The show page checks
turn 199's hero and portrait composition for a single narrator, several cast members and long
titles, including Reading access. Chapters follow the cast in the scrolling page; fitting them
above the fold is not a reason to shrink the approved artwork. Titlebar controls
must not overlap or enter the native window-button area. Use `--viewport desktop-min`, `phone`
or `small-phone` for a focused check. Phone cases use browser chrome: shrinking an Electron
CDP viewport to 390px retains its 138px native-button reservation and does not establish a phone
browser defect. Verify the host mode as well as viewport size when assessing screenshots.
Listen covers the window; Export is a native modal on the body,
within the viewport, with no transformed ancestor or horizontal overflow. The chapter export
starts at This chapter, blocks an incomplete reading, keeps its options under the missing-block
read quote, refreshes readiness when saved takes arrive, and returns focus to its stable opener.
Phone export actions are at least 44px. Listen leads the head, and the chapter's Voices rail names
a designed voice and never overlaps it. `--out <dir>` keeps the screenshots; `--baseline <rev>`
renders the changed screens as they were at that revision and asserts nothing.

Audiobook header layout (#2041, SPEC-001 R-7) is measured by client
`test/audiobook-show-layout.test.tsx` using the full stylesheet cascade and a long production
title. Set `CHROME_PATH` if Chrome is not in a standard location. It checks touch browser widths
640/820 and desktop caption clearance at 1024/1440 (requested window sizes; assertions use
the measured viewport, which excludes platform decorations). Separately review the hydrated App at
320/390, tablet and desktop in light/dark, including keyboard activation and enlarged text.
A phone browser has no `.is-desktop` class: shrinking Electron's renderer below its native
1024px minimum retains 138px for Windows captions and is not a phone-browser test. Compare
master turns 159 and 225 for shared chrome, alongside 199 for the audiobook composition.

## Voice and speech

For Gemini preset activation, run providers `test/gemini-activation.test.ts` and
`test/google-tts.test.ts`, coordinator `test/audio/performance-generation.test.ts` and
`test/voice/service.test.ts`, `test/audio/table-read.test.ts`, `test/voice/page-read.test.ts` and
`test/voice/voiced-read.test.ts`; run client `test/gemini-voice-preference.test.tsx`,
`test/character-dialog.test.tsx` and `test/voice-line.test.tsx` from its package.
These use fixtures: catalogue discovery is read-only, saved selections survive recommendation
changes, and setup never generates audio. See [Gemini speech](gemini-speech.md) for the paid
qualification boundary; fixture tests do not establish listening quality or account quota.
`node --import tsx scripts/smoke-gemini-voices.mjs` renders both pickers in a sandboxed
Electron file page at 1200 × 790 and 1024 × 640, blocks network requests, checks retained
selection/no generation and saves screenshots for visual inspection.

General speech selectors are covered by client `test/settings-general.test.tsx`. The retired
local speech route must stay absent from recipes, manifest preferences, setup downloads and
voice candidates; regressions live in provider `test/comfyui.test.ts`, desktop
`test/comfyui-setup.test.ts`, and coordinator `test/voice/service.test.ts`. Old queued model
identities must refuse before contacting an engine.

## Standalone voice framework audition

The [Pipecat voice lab](../../tools/voice-lab/pipecat/README.md) is outside the Studio
runtime and npm workspace gates. Its `start.ps1` installs locked Python and page
dependencies and starts a loopback test page. Run its `test_lab.py` with the lab's
Python environment and `npm run build --prefix web` from the lab folder. The opt-in
`smoke.py --background --microphone <wav> --output <evidence-folder>` uses synthetic
WebRTC audio and real cloud inference through an existing OpenCode account. It
verifies non-silent output, conversation while a background reference search is
awaited, the returned source/code, and local recognition with `--microphone`; it
does not establish human conversation quality, browser microphone permission,
speaker echo, or production readiness. Do not run it in ordinary offline CI.

The matching [Voxa audition](../../tools/voice-lab/voxa/README.md) has its own
`start.ps1 -Background` on port 9076. It snapshots the sibling Voxa source and
builds .NET 10 offline from the existing NuGet cache, with isolated outputs.
The shared smoke script selects native WebSocket PCM when passed
`--url http://127.0.0.1:9076`; all other prompts, tools and cloud model selection
are shared. Run one conversation at a time. The setup guide lists recognition,
transport and turn-detection differences; this is not a controlled latency or
memory benchmark. Native interruption signals are automated evidence; actual
browser playback flushing and human turn-taking remain manual checks.

Pipecat acoustic alignment (#2878): run `python -m pytest -q test_service.py
test_alignment.py` in `packages/voice/runtime`. Build the self-contained Windows
x64 helper with `node apps/desktop/scripts/prepare-alignment.mjs --arch x64` and
run its `Arke.LocalAlignment.exe --self-test`. Add `--alignment <helper>` and
`--alignment-model <ggml-base.en.bin>` to the existing real-model `smoke.py`
command. This checks generated audio, measured intervals and original
engine/model identity without retaining a recording. Retain contracts/voice
word-timing and coordinator audiobook timing regressions. Windows ARM64 is
unqualified for the new runtime; preparation refuses that target and legacy
Voxa remains available. Compiler success is not native ARM recognition evidence.

The production batch protocol for epic #2870 is in
[`packages/voice/runtime`](../../packages/voice/runtime/README.md). Run its
`python -m pytest -q test_service.py` from that directory with the locked
runtime environment, plus `npm test --workspace @arke-studio/voice` and
`npm run typecheck --workspace @arke-studio/voice` from the root. Its opt-in
`smoke.py --kokoro <root> --whisper <converted-model-dir> --espeak <exe>` performs
an authenticated local HTTP synthesis/recognition round trip with existing
assets. It uses no cloud, physical microphone/speakers or saved audio; it does
not qualify packaged installation, live conversation or measured word timing.

## Publications and releases

For publications, run coordinator `test/publications/`, desktop `test/publication-host.test.ts`
with `preload-auth.test.ts` and `transport-auth.test.ts`, and client `test/publications.test.tsx`
with `routes.test.tsx` from the client package. After building, the real desktop file-page check is:

```powershell
$env:ARKE_TEST_FFMPEG = 'C:/path/to/ffmpeg.exe'
$env:ARKE_TEST_FFPROBE = 'C:/path/to/ffprobe.exe'
node apps/desktop/scripts/smoke-publications.mjs
```

It opens the built client/preload without a coordinator or world, pins directory and ZIP packages,
removes their source files, blocks external network requests and checks video, two caption tracks,
captions off, seeking and keyboard play/pause. It leaves `.dev/publication-player.png` for visual
inspection and removes its temporary profile/package. The same variables enable the coordinator's
real encode/ZIP/decode test. The smoke requires a desktop display (or an appropriate Linux display
environment); ordinary CI unit tests do not replace it.

Book/audio standards experiments use the separate [publication interoperability checks](publication-interop.md#reproduce).
They install their own locked development dependencies and exercise Readium, package closure and EPUBCheck.

Story download recovery (#1950, SPEC-016 R-6): contracts `test/story-download.test.ts` covers
space arithmetic; coordinator `test/world/story-download.test.ts` covers pinned ranges,
whole-archive verification, cancellation, restart, changed releases, low space and cleanup.
Multipart cases also cover part-relative ranges, boundary and partial resume, ignored Range,
per-part corruption/size limits, untrusted descriptors and aggregate progress/space.
`test/world/story-release-parts.test.ts` verifies the packager's ordered slices reconstruct
the unchanged ZIP and refuses unsafe sizing or existing output files.
`test/application/story-install.test.ts` checks the public commands and admission/lifecycle
boundary; `test/remote-access.test.ts` rejects host-only commands at the gateway. Client
`test/story-download.test.tsx` and `test/settings-responsive.test.tsx` cover visible recovery
states and the shared Settings layout. Run each from its package using `node --import tsx --test`.
For native acceptance, use an isolated app root and the real pinned release: cancel, quit,
restart, resume, reopen the installed world and remove another retained download. Keep these
large downloads out of automated fixtures. Review full-App captures at 320/390, 820 and 1440
in light/dark against master turns 150a and 175a/c, including 44px coarse-pointer controls.

Creator publishing #2391: see [host configuration, focused suites and live qualification
limits](aonik-publishing.md). `node scripts/smoke-creator-publishing.mjs` exercises the
real sandboxed Electron file page at desktop/Fold/phone widths. Protocol and synthetic
package tests do not establish live Auth0 sign-in or an AONIK dev deployment.
Coordinator `test/remote-access.test.ts` sends valid publishing list, prepare,
submit and control payloads through the real paired-device gateway and verifies
that none reach the upstream host session; trusted desktop commands remain allowed.
Coordinator `test/publishing/polling.test.ts` holds a real receipt read across upload
completion: SPEC-058 R-98 receipt tracking must not label that live transfer interrupted.
The restart tests still expose an abandoned uploading journal as resumable.

### Private story Publish (turn 224)

Contracts test/story-publication.test.ts, coordinator test/publications/story.test.ts, and
client test/manuscript.test.tsx cover optional style rules, explicit approval, stale proposals,
version restoration, dependent narration, frozen files, cancellation and retry. Run client
tests from packages/client. Transport and desktop authentication regressions remain required.

Run node scripts/smoke-story-publish.mjs to build the real component and sandboxed preload,
open an Electron file page, and check desktop/Fold/phone layouts, approval/preview/create controls,
the native save IPC bridge and authenticated media. Its save dialog and coordinator responses
are fixtures, so it does not prove a real OS file-picker interaction. Set
ARKE_STORY_LAYOUT_OUTPUT to retain screenshots.

From packages/coordinator, set ARKE_STORY_CODEC_SMOKE=1 and run
node --import tsx --test --test-name-pattern="real AAC M4B" test/publications/story.test.ts
with FFmpeg/ffprobe on PATH (or ARKE_FFMPEG/ARKE_FFPROBE). This opt-in test builds two actual
chapter mixes, verifies AAC, chapter order, author metadata, cover art and packaged EPUB text.
ARKE_STORY_SMOKE_OUTPUT retains the EPUB, M4B and probe report. Test tones replace provider
speech; no generation is charged. External EPUB validation and physical phone import/playback
are separate acceptance checks and must be reported separately.

Story PDF publishing (SPEC-058) uses contracts `test/story-publication.test.ts`, coordinator
`test/publications/story-pdf.test.ts`, `test/publications/story.test.ts`, `test/publications/story-routes.test.ts` and
`test/story-pdf-runner.test.ts`, client `test/story-pdf.test.tsx`, `test/manuscript.test.tsx`
and `test/chapter-workspace.test.tsx`, plus desktop `test/story-publication-file.test.ts`.
Run these with `node --import tsx --test` from their respective workspace directories.
After `npm run build`, run `node apps/desktop/scripts/smoke-story-pdf.mjs`: it copies the built
worker/fonts outside the checkout and creates a real Unicode PDF without resolving development
dependencies from the repository. Run desktop `npm run smoke:main --workspace @arke-studio/desktop`
and `npm run verify:licenses --workspace @arke-studio/desktop` for packaging/asset changes.
The focused cases cover exact preview/create bytes, old formats, damage/Locate, cancellation,
timeout, captured-input retry and font/navigation/text fidelity. Actual browser worker/text-layer
rendering and every-page visual inspection of a long book are separate acceptance evidence;
passing extraction or mocked UI tests does not establish them. Keep private manuscripts and
their generated pages out of committed fixtures.

PR #1886 review regressions also exercise running-header fallback glyphs, nonbreaking-space
ToUnicode mappings, exact chapter destination coordinates, three-line paragraphs with scene
breaks, and draining phase writes on cancellation/timeout/worker failure. Coordinator
`test/remote-access.test.ts` checks the actual gateway's `.mjs` GET/HEAD MIME and nosniff headers,
so the preview fixture's own static server cannot conceal an unsupported module-worker response.

From `packages/client`, run `node --import tsx test/story-pdf-preview-smoke.mts` for the real
Chrome preview, then repeat with `--electron` for a sandboxed Electron file page. These use
synthetic Unicode content, the production content-security policy and the bundled PDF worker
at 1100, 390 and 320 px. They check authenticated loading, selectable text, keyboard navigation,
zoom and rapid page changes. The harness prints its evidence directory; Electron captures the
rendered page canvas, while Chrome captures the full preview controls. Neither attaches to the
installed app or opens a private world.

Illustrated EPUB (#2033) adds coordinator `test/publications/story-illustrations.test.ts` and
`story-routes.test.ts`, contracts `test/story-publication.test.ts`, and client
`test/audiobook-export.test.tsx`. Run the client checks with `packages/client` as cwd. Verify the
built Electron app too: image inspection must not depend on PDFKit standard-font lookup in the
main bundle. For a real illustrated story, use Publish with Include attached illustrations,
review all selected chapters, inspect captured pages, Create, restart, and verify the same edition.
Compare PNG/JPEG inventory and manuscript text/order to the captured input; inspect phone,
tablet and desktop layouts against approved turn 224. This does not establish physical reader
or Send to Kindle compatibility.

For ready-edition EPUB preview (#2062), verify the Publications route with no world open,
chapter navigation and captured pictures, Done/close focus return, and no preparation or
provider command. Client `audiobook-export.test.tsx` exercises those interactions; coordinator
`publications/story-illustrations.test.ts` reopens the service after moving the entire source
world away and compares the ready edition and EPUB bytes. Compare the reader sheet against
master 224d/224h at phone, tablet and desktop widths.

`test/story-pdf-runner.test.ts` uses an explicit worker/phase-callback handshake in the terminal
drain fixtures. A worker error cannot race ahead of the write the test intends to hold open;
the assertion still requires draining an admitted write and skipping later queued phases.

## Interactive stories

Remembered story state (SPEC-063, turn 240) uses contracts `test/story-state.test.ts`, coordinator `test/productions/story-state.test.ts`, `test/productions/interactive.test.ts`, `test/productions/routing-command.test.ts`, and client `test/interactive-player.test.ts`, `test/branch-map-canvas.test.tsx`, `test/season-layout.test.tsx` and `test/visual-novel-beats.test.tsx`. Check distinct states after reconvergence, unavailable choices, inactive text/voice/pictures, ending selection, rewind, corrupted/changed saves, state-specific coverage, stale replacement refusal, native save/reopen and the older-reader fence. Compile the actual exported HTML script, not only the player module. After changing either shared JavaScript module run `node scripts/interactive-player-source.mjs` and commit the generated copy. Native UI checks cover click/keyboard +, map-pick draft retention, Escape/cancel, focus return, backdrop behavior and rounded phone dialogs with fixed footer actions. The private First Contact parity fixture lives with SPEC-063 and must exercise all 104 routes in both native and inlined players without rewriting the original world. It is not a public manuscript fixture.

Compare the native controls alongside turn 240 at 1360×850 and 390×844, using the same authored
example and theme. Check fit-content dialog height, 640px connector/460px fact widths, 16px
corners, 12px phone margins, scrolling body/fixed footer and 44px phone targets. Include the
facts Inspector, choice Review/Keep, selected-line Show when, draft/map-pick round trip and
witness preview. Verify disabled choices show literal reasons, cannot advance on click or
shortcut, and do not change the shortcut numbers of legal choices.

Run `node scripts/smoke-story-layout.mjs` for the complete App/global-chat composition in a
headless Chrome browser (`ARKE_CHROME` may name the browser executable). It captures light/dark
facts and one/two/three/four/five-option beat previews at desktop, window, tablet and phone
sizes (48 App cases), plus six long-dialogue decisions and four overflowing five-option clip
decisions at 400px height (74 cases total). Long dialogue must remain scrollable while at
least two complete choices retain usable targets. Sixteen additional full-App scene-editor
Preview cases verify window bounds despite the centre query container and assistant dock,
complete two/five-option choices, dialogue separation and distinct route selection.
Three or more displayed alternatives form one vertical list. On desktop the
plain dialogue sits to its left; below 800px the dialogue sits above it. Two choices retain
their side-by-side cards where the viewport permits. Assertions measure usable fact-list
height, ordered choice geometry, dialogue separation, multiple visible alternatives, complete
labels, scroll access to both the first and last choice and selection of a distinct second
route. DOM-only Inspector
tests cannot detect a full-height global-chat placeholder squeezing out its sibling list, or
the shared player's late stylesheet overriding the preview's position. `--output <folder>`
retains captures and measurements; `--baseline <git-ref>` records the prior layout without
treating its known geometry failures as a pass. Fixtures use the public design example and do
not read or write an author's world.

## Lifetime production spend (#250)

See [production spend validation](production-spend.md#validation) for the ledger/job/Bench
regressions and actual App/PageSheet browser smoke. The fixture reconciles production, scene
and shot totals, separate money/count completeness, deleted Activity/Bench history, frozen
allocation, filed-copy deduplication, cost sources, and read-only refresh without provider work.

## Optional shot prompt tools (#252)

From `packages/coordinator`, run `node --import tsx --test test/productions/prompt-tools.test.ts`
for Settings persistence, retained scene history, one-prompt restore fences, source-pin retention,
compiler parity, read-only torn-tail refusal and coordinator diagnostic privacy. From
`packages/client`, run `node --import tsx --test test/prompt-tools.test.tsx` for default-off
visibility, scoped requests, restore review and stale-preview invalidation. Existing
`scene-workspace.test.tsx` covers Frame/video override protection.

From the root, `node --import tsx scripts/smoke-prompt-tools.mjs` runs the actual App, Settings
and PageSheet in owned headless Chrome, with synthetic replies and no provider or author world.
It checks the default-off switch and its command, desktop/phone/short windows in both themes,
fixed sheet chrome, wrapping, restore refusal, Tab containment and Escape/focus return. Images
and measurements go to `output/prompt-tools-native/`; they are not world persistence evidence.
`node design-system/shot-prompts-257.capture.mjs` checks the approved drawings independently.

## Music-aware generation and measurement recovery (#253)

From contracts run `node --import tsx --test test/production-audio-design.test.ts`. From
coordinator run `node --import tsx --test --test-concurrency=2 test/media/measurement.test.ts
test/media/measurement-wire.test.ts test/productions/music-video-policy.test.ts
test/takes/takes.test.ts test/bench/subject.test.ts`.
The fixtures use copied worlds and fake probes, not live providers. They cover score intent,
actual Bench prompt composition, immutable take/media retention, adjacent full-hash metadata,
parent segment sources, retry/coalescing, unavailable tools, source changes and cancellation.
Design turn 258 is checked separately by `node design-system/media-measurement-258.capture.mjs`.
Its drawings are synthetic and do not establish native UI behavior or probe availability.

From client run `node --import tsx --test --test-concurrency=2 test/media-measurement.test.tsx test/cut-trim.test.tsx test/cut-layout.test.tsx test/prompt-tools.test.tsx` for conditional controls, scoped local requests, retries, source replacement and discarded late replies. From the root, `node --import tsx scripts/smoke-media-measurement.mjs` checks the actual Cut/App and existing phone sheet at desktop, phone and short windows in both themes. It measures horizontal fit, reachable controls, pending/failed/success states, phone targets, Tab containment and Escape/focus return; measured media adds no standing control. Its replies are synthetic and do not prove native probe availability. Captures go to `output/media-measurement-native/`.

Managed speech (#2874) uses desktop `managed-speech.test.ts`, voice
`voxa.test.ts`, coordinator setup/onboarding and speech identity tests, plus
`runtime-support.test.mjs` and `packaged-runtimes.test.mjs`. The host defaults to
legacy Voxa until rollout; backend-specific recognition fingerprints include real
runtime/model bytes. Runtime preparation, native source builds and full package
notices are separate from npm tests. Set `ARKE_TEST_FFMPEG` for the Python protocol
suite; use the runtime README's `--decoder` smoke argument. The fresh portable
Windows x64 Python passed actual Kokoro, Faster Whisper and measured DTW intervals.
That generated-audio evidence does not qualify hardware echo/microphone behavior.

Explicit speech selection (#2875) uses client `engine-panes.test.tsx`,
`dictation.test.tsx`, `studio-dictation.test.tsx` and coordinator
`voice/backend-settings.test.ts`. Run client tests from their package directory.
These establish editable drafts, host-only setup authority and personal runtime
preference retention. They do not qualify physical microphone permission or echo.

Live conversation (#2876) uses contracts `voice-conversation.test.ts`, coordinator
`voice/conversation.test.ts` and `world-chat/voice-turn.test.ts`, client World Chat
and read-reply suites, and Python `test_live.py`. Production Vite must emit the
worklet as a separate file (`?no-inline`); data URL worklets violate the file-page
policy. Run `smoke_live.py` with explicit Kokoro, converted Whisper, espeak and
`--decoder` paths using the prepared private Python to qualify actual local VAD,
recognition and synthesis without PyAV.

`scripts/qualify-live-voice.mjs` is opt-in and makes two real Copilot Haiku calls.
Pass new `--root`, prepared `--speech`, existing `--kokoro`, `--whisper`, `--espeak`,
`--ffmpeg`, `--opencode`, and native v2 data `--auth-root` directories. It opens
the source credential DB read-only, copies only the one active/default Copilot
connection into a fresh stopped test profile, and removes that private credential
after native shutdown. It copies no personal native sessions/messages. Evidence
contains timings/counts only; generated audio remains in memory. It exercises the
production adapter, scope and history services. It does not establish physical
microphone permission, echo or hardware speaker latency; the native Electron
file-page/packaged matrix is a separate #2879 gate.


Background voice lookups (#2877): run contracts `voice-background.test.ts`, coordinator
`voice/background.test.ts` and `voice/conversation.test.ts`, the client background
activity test, and Python `test_live.py`. These cover immutable transitions,
concurrent admission, targeted cancellation versus worker exit, restart unknown,
ownership loss, cancellation during journal flush, deletion protection, single delivery claims and pending-user-turn precedence.
Set `ARKE_TEST_OPENCODE2` to the pinned native executable and run adapter OpenCode
`v2-engine-defaults-protocol.test.ts` to check both voice roles have no ambient
native filesystem or recursive-agent tools.

Add `--background` to `scripts/qualify-live-voice.mjs` with the same explicit paths
above for the real cloud background test. It holds an actual captured-world MCP
source read while a second synthetic spoken exchange completes and is interrupted,
then releases the read and verifies a grounded written outcome and one idle speech
attempt. It uses the real production worker and retrieval; only the read's delay
is injected. Audio remains in memory. This test makes additional real model calls
and does not qualify physical microphone capture, echo or human turn-taking.


Packaged rollout (#2879) has an explicit [acceptance matrix](pipecat-qualification.md).
After building the client, run `node apps/desktop/scripts/smoke-live-capture.mjs`
with the installed Electron dependency. It uses a synthetic Chromium microphone
on a sandboxed file page, the actual voice component and production worklet, and
the real host permission policy. It checks denial/regrant, PCM framing, End voice,
device loss, blur, disconnect and late-permission cleanup. It does not establish
physical input, changed hardware, audible latency or echo. The packaged private
Python includes `app/smoke.py`, `app/smoke_live.py` and `app/smoke_desktop.py`; these require only installed
resources and separately downloaded user models, not system Python or a checkout.
The desktop driver uses a new owned profile, minimal environment and explicit
model copies. Run its `ready`, `upgrade`, `missing-whisper` and `corrupt-whisper`
modes against the frozen package; it checks authenticated provider readiness,
host synthesis/dictation, byte-preserved upgrade settings and exact native child
exits. Its loopback debugging port is enabled only for this explicit test. Keep
build output frozen while packaging: the afterPack guard compares PDF assets
against that output as well as checking the managed speech manifest.
Use a task-owned D-drive TEMP/TMP for full local tests when C-drive space is limited.

## First local world and Windows handoff (#3964, #3971)

Use the [latest stable release](https://github.com/michaeljosiah/ArkeStudio/releases/latest)
for the public download check. Match the version, x64 installer name, size and publication
status against GitHub release metadata. The installer location and the library root are
separate choices. Check signing on the actual binary before making a signing claim.

Record the Windows candidate and observations in #2208. Use a clean isolated profile with
no credentials, model cache or existing worlds. Keep optional services offline.

1. Record installer bytes, installation path, available space on every destination and
   peak installation space. Record the Arke folder separately. Check blocked-folder
   recovery with a disposable directory and confirm switching folders leaves the original intact.
2. Time from opening Welcome to a confirmed first save, then to a saved authored sentence.
   Count the two actions plus the name separately. Repeat with keyboard, a narrow window,
   reduced motion and a screen reader. Verify the three cards and dismiss the prompt.
3. Quit, restart offline, reopen the same world and verify the sentence. Confirm one world
   exists after a connection interruption. Check import, publications, sample availability
   and the full creator, including an existing draft. Check an upgrade with a test library.
4. Verify that manual creation opens no sign-in, transfer or generation. Exercise optional
   tool consent and cancellation separately using test doubles. Do not use a paid probe.

Record unmeasured results explicitly. Client fixtures, a production bundle and a source
checkout do not establish installer behaviour on a clean Windows machine.

## Manual sketches and setup defaults (#2811)

Run coordinator `test/harness/model-routing.test.ts`, `test/setup/onboarding.test.ts`, `test/setup/onboarding-wire.test.ts`, `test/sheet-inline-decisions.test.ts`, `test/sheets/sheets.test.ts` and `test/door-settles.test.ts`; client `test/sheet-inline-decisions.test.tsx`, `test/agents.test.tsx`, `test/onboarding.test.tsx` and `test/cast-layout.test.tsx`. `node scripts/smoke-manual-sketches.mjs` checks the actual forms and model settings at phone, Fold and desktop widths in both themes, including command intent and reachable creation controls. Fixtures make no provider calls or author-world writes. Captures are in `output/manual-sketches-native/`; compare them to turn 281.

## Shared production navigation (#2806)

Run client `test/productions-layout.test.tsx`, `test/production-navigation.test.ts`, `test/audio-drama-door.test.tsx`, `test/production-publish.test.tsx`, `test/music-album.test.tsx`, `test/comic-door.test.tsx`, `test/season-layout.test.tsx` and `test/development.test.tsx`, which holds the episodic rail's order and current item. `node scripts/smoke-production-navigation.mjs` checks the actual rail/phone links, selected destinations, source-dependent Adaptation and Fold drawer navigation in both themes; compare its `output/production-navigation-native/` captures to turn 281. Retain `node scripts/smoke-productions-layout.mjs` for the surrounding layout and switcher. These synthetic fixtures make no provider calls or author-world writes.

## A place's Plan (#3268)

From `packages/client`, run the Plan and Stage suites with `node --import tsx --test test/scene-plan.test.tsx test/location-plan.test.tsx test/scene-stage.test.tsx test/stage-plate-picker.test.tsx`. The coordinator suites exercise the preserved place during construction, the draw and acceptance path, and filing an exported PNG. From `packages/coordinator`, run `node --import tsx --test test/productions/stage-tools.test.ts test/references/place-plan.test.ts test/references/kits.test.ts`.

For a visual check, export the same set from both its location sheet and a scene with marked cast. Open both filed PNGs. Check the 3200 px long side, scale, numbered camera names, place, date and set version. Only the scene should carry its production and scene names, cast, walks and sides.
