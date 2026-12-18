# Move a world between computers

Close Studio before copying a world folder. Copy the whole folder to a local drive on the second PC. Open it there with a compatible Studio build. Keep the original as a backup until you have checked the copy. Avoid editing two synced copies at once.

A copied character, a finished image and a saved chat reply belong to the world. Their creators' packs are optional. Studio does not install anything when you open a world. The desktop profile keeps its own packages, settings and permissions.

## Check an open world

On the second PC, go to **Settings → Extensions → Check world dependencies**. Expand an entry to see its readable text and the version it needs. A world using only ordinary content and skill reviews has an empty list.

| Result | What to do |
| --- | --- |
| Available | The enabled package matches the record. The feature still checks your approval before making changes. |
| Missing | Obtain the original archive from a trusted source and install it on this PC. |
| Disabled | Review the installed package and enable it. In safe mode, restart normally first. |
| Mismatched | Restore the exact release. A different file with the same version can have a different fingerprint. |
| Unsupported | Keep the original file. Use a version of Studio that knows this feature and its data format. |

Run the check again after making changes. You can edit unrelated chapters and export the world even while a package is missing. If Studio cannot read the dependency file, restore it from a known good backup with Studio closed. Never delete it to dismiss an error.

## Reader compatibility

| World or operation | Result |
| --- | --- |
| Existing world without live data | Opening and copying keep its original schema. |
| First write of live data | The owning feature commits the data and raises the world's minimum reader to schema 197 together. |
| Older Studio with a world above its supported schema | It refuses to open the world. Use an updated build or a separate pre-upgrade backup. Never lower the number in `world.json`. |
| Current reader with newer contribution data | Read the fallback and leave the record untouched. Older packages cannot rewrite it. |
| Reinstall the exact package | Studio can resolve the contribution again if it understands the data. Permissions stay local. |

## Disk contract for developers

Only features that need a pack to interpret structured content should use `extension-data.json`. It is optional, at most 1 MiB of UTF-8 JSON. Format 1 holds up to 256 records with unique UUIDs. Each has a qualified contribution ID, package version, lowercase SHA-256 archive digest, numeric data version, plain-text fallback and an object payload. Keep executable code, secrets, local paths and grants out of the file.

The feature owner validates its payload and checks the current package before planning a change. Use `readExtensionData` to capture the base, then `planExtensionRecord` to include a file in the approved world commit. Pass the complete plan to the ordinary owner of that change. Never write the file from a plugin. The commit checks the original hash and world lock. A restart rolls back an uncommitted plan or finishes a committed one.

Editing a matching record preserves unfamiliar fields. A different version needs an explicit migration by its owning feature. No automatic migration or downgrade runs on open. The [world tests](../../packages/coordinator/test/world/extension-data.test.ts) exercise the disk contract with an internal fixture. A skill review never creates this file.
