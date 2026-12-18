# Qualify the extension guides

Run this checklist for the exact desktop build and SDK intended for distribution. Keep the SDK, example sources, licences, sample archives, checksums and notes together. Record the platform, version, commit, test date and result for each run. A local build or automated smoke run cannot establish whether the guide is clear to a first-time user.

## Automated checks

See the [0.5.184 candidate results](qualification-0.5.184.md) and
[packaged Windows commands](../development/testing.md#packaged-extension-checks).

From the repository root in PowerShell, use a new report name for each build.

```powershell
$env:ARKE_EXTENSION_REPORT = Join-Path $env:TEMP "studio-consumer-$([guid]::NewGuid()).json"
try { npm test -w @arke-studio/extension-sdk }
finally { Write-Output $env:ARKE_EXTENSION_REPORT; Remove-Item Env:ARKE_EXTENSION_REPORT }
node --import tsx scripts/measure-extensions.mjs
```

On Linux run the same npm and Node commands. The test prints the report in the log.
The three workshop packs cover skills, starters and effects. The consumer also builds
the model, recipe, provider and report templates, checks their installed digests, tests refusal
of API 99 and opens a copied world in a fresh profile.

- [ ] Follow [Maintain the contract](README.md#maintain-the-contract). Review schema and reference changes. The SDK suite checks guide links, typechecks the published TypeScript snippet and runs the [workshop](workshop.md) in a temporary project outside Studio. It inspects each archive and installs it through the profile store.
- [ ] Run the workshop on a clean machine. Retain all three archives and `SHA256SUMS`. Compare against an independent build from the same inputs. Record the SDK tarball checksum separately. Inspect the package inventory for unexpected files.
- [ ] Follow [host checks](../development/extensions.md) on the release build. Test a declined install, an invalid pack, rollback, a disabled pack, removal, restart and recovery in safe mode. Repeat in a paired browser to check the desktop boundary.
- [ ] Copy a test world to a clean profile. Reopen accepted sheets and clips, compare edited fields and check the missing dependency report. Record any unsupported feature and recovery steps.

## Two independent walkthroughs

1. Give a first-time user the packaged app, a clean profile, the river archive and the [creator guide](README.md). Ask them to inspect it, install it, apply the sheets, disable and remove the pack, then reopen their work.
2. Give a second person the SDK tarball, workshop folder and [author guide](workshop.md). Ask them to build the archives outside Studio, verify the checksums and install a sample offline.
3. Record where each person paused, the step they tried, the expected result, the actual result and any help needed. Remove names and private content. Correct the guide, repeat the affected steps and link the anonymised observations in the release issue.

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
