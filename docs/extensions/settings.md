# Manage a local pack

Open **Settings → Extensions** on the PC running Studio. A connected browser can display the list. Installations, updates and removal happen on the desktop.

The public catalogue is in testing. Use **Install from file…** with the
[walkthrough kit](README.md) on v0.5.185. On a participating test build,
[refresh the catalogue](catalogue.md#in-studio) to see a signed list. Compare the
publisher, source, access, cost and version before choosing **Download and review**.
Cancel at the confirmation to keep your existing installation unchanged.
You can browse a cached list offline. If it has expired, use a trusted local file
or reconnect and refresh. Check for [advisories](publishing.md#find-help-or-report-a-problem)
before reinstalling an older version.

## Install and inspect

Choose **Install from file…** and pick a `.arke-extension` file. Review its name, publisher ID, version and contents. Anyone can put a publisher name in a file, so use a source you trust. Cancel if anything looks unfamiliar.

Installation works offline. If the publisher supplies a checksum separately, compare it with the file before installing. In PowerShell run `Get-FileHash .\fantasy.arke-extension -Algorithm SHA256`. A match confirms the bytes. It cannot verify the publisher.

Choose **Install**. Find the pack by name and check that it says **Enabled**. What you see next depends on the file.

- **River starter** (`river.arke-extension`) appears as **The Forgotten Ford**. Open a world, return to Extensions and choose **Preview starter…**. Follow [Copy the two sheets](starters.md#copy-the-two-sheets). You can do this offline without developer tools.
- **Fantasy toolkit** (`fantasy.arke-extension`) shows **1 skill**. Expand it to see **Magic consistency**. Follow [Review a spell](skills.md) to try it.
- For another pack, expand its summary and find the matching task in the [example gallery](README.md#what-works-in-this-build).

![The enabled Fantasy toolkit and its expanded skill list](installed-pack.png)

### What “no additional permissions” means

Installation alone cannot run a report. A [selection report](report-runtime.md) contains
WebAssembly code. Check the publisher, chapter and passage before choosing **Run once**.
Declining leaves your work untouched. The result is text you can read or dismiss.

A skill pack supplies text. It cannot run a program or obtain a password. You can inspect the full text before sharing it with a model. The model may run outside your PC. Read the instructions carefully and avoid sharing secrets.

For an offline first try, [preview a starter](starters.md) and review the proposed sheets, or [add fireflies](effects.md) and play the cut. Neither action calls a model. If you move the world, [check its dependencies](portable-worlds.md) before installing anything else.

## Update an existing pack

Choose **Install from file…** again. Check both version numbers before confirming. Studio checks that the selected file still matches the one you reviewed. An update to a disabled pack stays disabled.

Studio refuses a file requesting permissions. Ask the publisher for a compatible version. The previous copy remains available.

![Studio refuses a permission request and leaves version 1.0.0 enabled](permission-refused.png)

## Disable, roll back or remove

- **Disable** stops new reads and keeps the file. **Enable** restores it. Text already shared with a model cannot be recalled.
- **Roll back** exchanges the current copy with the other retained version. Check the destination version before confirming. In the example below the writer already restored 1.0.0, so the other copy is 2.0.0.
- **Remove** deletes both installed copies from this profile. Existing writing and replies stay in the world. Keep the original archive if you may want to reinstall it. Check [world dependencies](portable-worlds.md) before removal.

![The disabled pack, with controls to enable, restore the other version or remove](disabled-pack.png)

## Recover a damaged installation

1. Close Studio. Start the executable with `--arke-safe-mode`. This skips installed packs.
2. In **Settings → Extensions**, select **Open data folder**. Close Studio again.
3. Back up the `extensions` folder. Move the affected `pack-<publisher.package>.json` file outside that folder.
4. Start Studio normally, without the flag. Reinstall a trusted copy from the publisher.

For support, include the Studio version, the pack ID and version, what you tried, the error shown in Settings and whether safe mode helped. Omit private writing, full paths, credentials and profile files. Crop screenshots to the relevant message.
