# Qualify the extension guides

Run this checklist for the exact desktop build and SDK intended for distribution. Keep the SDK, example sources, licences, sample archives, checksums and notes together. Record the platform, version, commit, test date and result for each run. A local build or automated smoke run cannot establish whether the guide is clear to a first-time user.

## Automated checks

See the [13-pack preview results](preview-checks.md), [earlier six-pack results](qualification-0.5.184.md) and
[packaged Windows commands](../development/testing.md#packaged-extension-checks).

From the repository root in PowerShell, use a new report name for each build.

```powershell
$env:ARKE_EXTENSION_ARTIFACTS = Join-Path $env:TEMP "studio-samples-$([guid]::NewGuid())"
try { npm test -w @arke-studio/extension-sdk }
finally { Write-Output $env:ARKE_EXTENSION_ARTIFACTS; Remove-Item Env:ARKE_EXTENSION_ARTIFACTS }
node --import tsx scripts/measure-extensions.mjs
```

On Linux run the same npm and Node commands. The test prints the report in the log.
Set `ARKE_EXTENSION_ARTIFACTS` to a fresh absolute directory whose parent already exists.
Keep `workshop/` (including the SDK and lockfile), `samples/`, `samples/SHA256SUMS` and
`qualification.json` together. Share them only after the test passes. The consumer
builds all 13 templates, checks installed digests, tests refusal of API 99 and opens a
copied world in a fresh profile. To save only the report, set `ARKE_EXTENSION_REPORT`
to a new filename instead.

- [ ] Follow [Maintain the contract](README.md#maintain-the-contract). Review schema and reference changes. The SDK suite checks guide links, typechecks the published TypeScript snippet and runs the [workshop](workshop.md) in a temporary project outside Studio. It inspects each archive and installs it through the profile store.
- [ ] Run the workshop on a clean machine. Retain all three archives and `SHA256SUMS`. Compare against an independent build from the same inputs. Record the SDK tarball checksum separately. Inspect the package inventory for unexpected files.
- [ ] Follow [host checks](../development/extensions.md) on the release build. Test a declined install, an invalid pack, rollback, a disabled pack, removal, restart and recovery in safe mode. Repeat in a paired browser to check the desktop boundary.
- [ ] Copy a test world to a clean profile. Reopen accepted sheets and clips, compare edited fields and check the missing dependency report. Record any unsupported feature and recovery steps.

## Production command check, 18 December 2026

On Windows x64 the next unpacked Studio 0.5.184 build passed both
`--packaged --report` and `--packaged --report-save`. The second check chose
a drafted chapter through the story dashboard, reviewed the first result,
requested another check, saved “Quiet Quiet water” and received “Repeated
phrase: Quiet” once. The host supplied both confirmations and verified the
exact two inputs. The shipped executable ran the worker in both tests.
The `app.asar` digest was
`2a29781cd23fc05fd9426fe70ab5ccdeacc556e250f989a163c0f02519f6fe54`.
The updated workshop report archive from the Windows consumer was
`51c2ed6b730c4b02de743d4aff119ed800e7daf696240aab52923edb64f3a91c`.

## Two independent walkthroughs

1. Give a first-time user the packaged app, a clean profile, the river archive and the [creator guide](README.md). Ask them to inspect it, install it, apply the sheets, disable and remove the pack, then reopen their work.
2. Give a second person the SDK tarball, workshop folder and [author guide](workshop.md). Ask them to build the archives outside Studio, verify the checksums and install a sample offline.
3. Record where each person paused, the step they tried, the expected result, the actual result and any help needed. Remove names and private content. Correct the guide, repeat the affected steps and link the anonymised observations in the release issue.

## Isolated report check, 18 December 2026

On Windows x64, Studio 0.5.184 revision `c71a87682`, Electron 43.2.0 and
SDK 0.1.0, the [packaged report check](../development/testing.md#packaged-extension-checks)
passed. From a clean profile the file page installed Repeated phrases, selected
“Río Azul Río Azul” in a saved chapter, opened Reports with Alt+Shift+R and
showed “Repeated phrase: Río Azul”. The executable from the unpacked delivery
ran the shipped worker. Native answers were supplied by the test.

The [runtime checks](report-runtime.md#platform-limits-and-release-checks)
passed for the fixed 64 KiB page, input and output limits, refused imports,
two-second timeout, cancellation, malformed messages, crash recovery and a
subsequent good call. Host tests discarded revoked and stale results during
world, package and chapter changes. Three failures paused the report. These
failure cases ran separately from the file-page journey. Unsupported desktop
platforms, the later save trigger and interactive installation were excluded.

| Artifact | SHA-256 |
| --- | --- |
| app.asar | `3bbf83047d826d40ec4f131fd08986f31730af57bca7042ae0ad9dbd9b75e4de` |
| report-worker.cjs | `3d922ccb6c514690cb3dfa8023d977669669668a58f820e2b07d3fda2d916098` |
| SDK tarball | `c93234ff23e962d1f393a40f27c2b94371d89c488926b478d7a19a9e0de5bd7a` |

## Public catalogue launch record

The catalogue is in staging. Keep one record on [the launch epic](https://github.com/michaeljosiah/ArkeStudio/issues/3787).
Link the evidence for each row. Mark missing checks as pending. Keep private review
material, credentials and world content out of the record.

| Check | Evidence to record |
| --- | --- |
| Desktop | Windows x64 version, Studio tag, commit, installer SHA-256, clean and upgraded profiles, tested SDK and API |
| Trust | Reviewed public fingerprint and activation sequence, packaged match, successful backup recovery drill |
| Packs | Five verified IDs, versions, immutable source commits, direct asset links, digests, support links, review evidence and maintainer decisions |
| People | [Two walkthroughs](https://github.com/michaeljosiah/ArkeStudio/issues/3712) and [authorised external submission](https://github.com/michaeljosiah/ArkeStudio/issues/3726), consent, fixes and retests |
| Operations | [Incident rehearsal](publishing.md#rehearse-an-incident), renewal with a previous cache and [solo maintainer](publishing.md#run-the-catalogue-solo) recovery drill |
| Publication | Signed sequence, issue and expiry times, anonymous byte comparison, latest successful check, next renewal and owner |
| Discovery | Signed-out gallery URL, matching desktop IDs and digests, narrow and wide previews, offline fallback and advisory check |
| Decision | Release owner, UTC time, go or hold, outstanding blockers and next check |

Keep the working [download and kit links](../../README.md#extend-studio) until the
installer, updater, public list, gallery, support and report routes pass signed-out
checks. For GitHub forms, expect a sign-in prompt. Check the fields while signed
in without filing a test report. Confirm the form and handbook agree before opening intake.
If validation fails, hold announcements and follow [recovery](catalogue.md#trust-rotation-and-incident-recovery).

### Release copy for review

Use these drafts only after qualification. Replace the version and link the
verified installer, gallery and help in the release notes.

**New visitors** — With Studio [version] on Windows x64, open **Settings → Extensions**
and choose **Refresh catalogue**. Choose The Forgotten Ford, check its publisher
and access, then select **Download and review**. Preview both sheets and accept
the proposal to keep them. This starter is free. Other packs may use paid services.

**Existing users** — Upgrade to [version] for public discovery. Studio contacts
the catalogue when you request a refresh. Keep using **Install from file…** offline
or on v0.5.185. If a listing disappears, check the [publisher and report routes](publishing.md#find-help-or-report-a-problem)
before trying an older file. Disabling a pack keeps your accepted work.

## Who updates what

| Owner | Keep current |
| --- | --- |
| Contracts | API version, schemas, validation fixtures and migration notes |
| Extension SDK | Templates, executable workshop, generated field reference, CLI help and checksum checks |
| Coordinator | File limits, installation, resolution, proposal and portability examples |
| Client and desktop | Settings link, screens, offline walkthrough, safe startup and packaged checks |
| Providers and adapters | Capability examples, supported protocol versions and failure remedies as they ship |
| Release maintainer | Verified archives, matching SDK, checksums, licence and walkthrough results |

Before adding a row to the [support table](README.md#what-works-in-this-build), include the minimum version, public fixture, expected result, common failure and a test in the owning package. Keep planned features marked as planned.
