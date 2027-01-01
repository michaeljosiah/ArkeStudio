# Microsoft Store candidate (issue [#4207](https://github.com/michaeljosiah/ArkeStudio/issues/4207))

**Status: engineering preview, not certified, submitted, signed or install-qualified.**
Arke's existing x64 NSIS installer and GitHub update feed remain the normal direct-download route.
Microsoft's free Store signing applies to packages accepted through the Store, not the existing EXE.
The locked electron-builder 26.15.3 has an AppX target, not an MSIX target. Its AppX
implementation explicitly supports unsigned Store-only packages with a supplied publisher.
Use this route before considering a tooling upgrade.

## Produce a candidate, without publishing

First reserve the listing in Partner Center and collect the exact Package/Identity/Name,
Package/Identity/Publisher and PublisherDisplayName. The account owner must complete any
identity checks, account creation/agreements, and publisher-name decisions. Microsoft describes
free registration for individual and company accounts; the account type must accurately reflect
the publisher's business status under [Microsoft's account requirements](https://learn.microsoft.com/en-us/windows/apps/publish/prepare-developer-account).
Do not reuse a placeholder in a submission. In PowerShell, with an authorised, clean
Windows x64 checkout and the same Node 22, .NET 10, native and runtime prerequisites as NSIS:

```powershell
# Use the actual values from Partner Center; these expressions deliberately fail until set.
$env:ARKE_STORE_IDENTITY_NAME = Read-Host "Package identity name"
$env:ARKE_STORE_PUBLISHER = Read-Host "Publisher"
$env:ARKE_STORE_PUBLISHER_DISPLAY_NAME = Read-Host "Publisher display name"
npm ci
npm run package:store --workspace @arke-studio/desktop
npm run smoke:voxa:x64 --workspace @arke-studio/desktop
Get-FileHash -Algorithm SHA256 apps/desktop/release-store/*.appx
```

This runs the same prepare, licence, build, native SQLite and afterPack runtime checks as NSIS.
The candidate lives in `apps/desktop/release-store/`; its Store channel is embedded at build time,
never selected by an installed app's environment variable. The command refuses missing publisher
values and existing CSC signing credentials. It cannot publish through the NSIS workflow.
The optional manual GitHub packaging workflow uses the three matching repository variables
and records the hash, but does not upload the package to this public repository's Actions artifacts
or create a release. Use the private Windows build output for qualification. No certificate
trust exceptions, Developer Mode or signature-check bypass are a supported installation route.

## Qualification gates

- Inspect unpacked AppxManifest.xml: actual reserved identity/publisher, x64 architecture, 4-part
  version with final component zero, full-trust desktop executable, correct logo sizes and
  resource language. Confirm identity matches the intended listing, run Windows App Certification
  Kit (WACK) on a legitimately signed install and review all reports. Microsoft signs the package
  on acceptance; arranging an authorized private, properly signed candidate for testing is a
  separate pre-submission gate. An unsigned file alone does not prove installation.
- Store builds use Microsoft-managed updates. NSIS remains unchanged. Store does not set the
  un-packaged AUMID or mutate PATH. CLI agent pairing is temporarily not available (the app says
  so); add and qualify a proper app execution alias with channel-specific discovery before
  enabling it. Review background start/login/task integration and all PowerShell/CMD use
  against intended Store support and S mode; make no S mode claim.
- Store defaults to a separate user-owned workspace (`%USERPROFILE%\ArkeStudioStore`) and
  distinct app/agent data. Validate AppData virtualisation, DPAPI credentials, durable journal
  writes, SQLite, exports, permissions, workspace selection, long paths, updates and uninstall.
  Test a supported export/import or migration of worlds with backups; never silently migrate
  existing NSIS credentials or point both active apps at the same mutable workspace.
  Use disposable fixtures only: explicitly create a world and export outside package-managed
  AppData on a user-selected path, hash their contents, update the Store package and then
  uninstall only the Store edition. Confirm both external artifacts survive and open correctly.
  Verify the original NSIS test world's hashes, workspace selection, updater and install remain
  unchanged. Store uninstall may remove virtualised AppData/preferences: do not claim those
  survive based on external-world retention. Never perform destructive testing on a live user
  workspace.
- Validate native tools launch from the read-only package, generated files and runtime/model
  downloads write only to approved user locations, no unsolicited runtime install/download,
  all licence/cost disclosures, offline creation and recovery. Audit Store policy
  [10.2.2–10.2.4](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) for
  optional executable/model provisioning, extensions and third-party services; obtaining user
  consent alone does not establish policy compliance. Ensure the proprietary Claude runtime
  exclusion and exact bundled licences remain checked.
- Test Windows 10/11 supported versions on a clean second representative x64 PC without dev tools:
  clean install, first world, offline/reopen, writing/image/speech setup, export, interrupted
  transfer/retry, update, side-by-side NSIS and uninstall/retention. Record #2208 and #3971 evidence
  separately; do not equate source tests, WACK or packaging with successful clean-machine use.
- Prepare the Store listing, screenshots of the actual build, privacy and support URL,
  accurate accessibility/age rating and minimum hardware/OS/storage requirements based on tests.
  Obtain the owner's approval before submission, and wait for certification and a genuine
  signed package before enabling Store downloads or claiming Store availability.

See [Store signing options](https://learn.microsoft.com/en-gb/windows/apps/package-and-deploy/code-signing-options),
[MSIX desktop compatibility](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-prepare),
and [electron-builder AppX](https://www.electron.build/docs/appx/).
The separate private specification repository was unavailable for this first milestone, so this
document and issue #4207 describe the new behavior without guessing at private spec wording.
