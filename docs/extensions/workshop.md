# Build and share your first pack

Use Node.js 22.12 or newer. You can build the three examples without a Studio checkout once you have the SDK tarball. The examples and SDK use the [AGPL-3.0-only licence](../../LICENSE).

## Which tool fits?

| I want to… | Start here | Example |
| --- | --- | --- |
| Give another writer a story rule | [Extension SDK](../../packages/extension-sdk/README.md) | Package the cost of a spell as a selectable skill |
| Build a separate Node app around world data | [Engine](../development/engine.md) | Supply a world session and policy to `createEngine`, then propose a character through the host |
| Ask an agent to work in the running Studio | [Paired agent CLI](../agents/README.md) | After pairing, run `arke status` and `arke tools` to discover the commands available to that agent |

Only the first path creates an installable pack. A pack cannot pair an agent or acquire engine access.

## Prepare a project

**Using a walkthrough kit?** Copy its entire `workshop` folder outside Studio. It already contains the SDK tarball and lockfile. Open a terminal in that copy and go to step 3. If you have already cached the dependencies, start at `npm ci --offline --ignore-scripts`.

1. Copy the three files in [workshop](workshop/) to a new folder outside the repository. Keep the SDK and your test project outside the folders that go into each pack.
2. Put `arke-studio-extension-sdk-0.1.0.tgz` beside `package.json`. If you are building from source, first run `npm ci` and `npm pack --workspace @arke-studio/extension-sdk` at the repository root. Copy the resulting tarball into the new folder.
3. In the new folder, install the SDK. The first install may need internet access to fetch dependencies and creates a lockfile. Save that file and the tarball. The second command verifies that the local npm cache is sufficient for this machine.

```sh
npm install --ignore-scripts ./arke-studio-extension-sdk-0.1.0.tgz
npm ci --offline --ignore-scripts
npm run examples
npm run validate
npm test
npm run pack
```

Expect three passing tests, `fantasy.arke-extension`, `river.arke-extension`, `summer.arke-extension` and `SHA256SUMS`. Install [the river starter](starters.md#copy-the-two-sheets) from the desktop while offline. You should see the two sheets in the preview. You decide whether to stage the proposal and whether to accept it.

## Make it yours

Open `writer.fantasy/extension.json`. The public ID combines a publisher and a package. Keep the full ID stable for updates. The local skill ID `magic` becomes `writer.fantasy/magic`. Pick your own publisher before sharing. Edit `skills/magic.md` and point the matching example test at your new ID. Use the [schema](extension.schema.json) in your editor and check the [field limits](reference.md).

Run `npm run examples` once per new project. For subsequent edits run validation and tests again. The CLI refuses to replace an archive. Use a new filename for the next build.

```sh
npx arke-extension validate writer.fantasy
npx arke-extension pack writer.fantasy --out revision.arke-extension
npx arke-extension inspect revision.arke-extension
```

Compare the printed digest to the file you distribute. Share the archive, its checksum, licence and source, the Studio build you tested and any change notes. Keep keys and project files out of the pack. The SDK allows only the declared inventory. Studio rejects unsupported permissions. API 1 examples all use `[]`.

## Share a tested pack

Send the single `.arke-extension` file and its checksum to a tester who has Studio.
Include a short example, expected result, separate provider fees and removal steps.
Ask them to use a disposable world and check the result after reopening it.
The [publisher guide](publishing.md#prepare-your-release) includes a sample submission
for the catalogue pilot. Never reuse a sample identity, digest or review decision.
Keep the previous safe archive. Changed bytes need a new version and another review.

## Update and diagnose

- Raise the package version whenever the bytes change. Raise the integer skill version when the guidance changes. Retain older releases for readers that lack the new contribution. Test both a fresh install and an update from the last version.
- Keep accepted world content native where possible. Review [transfer and recovery](portable-worlds.md) before changing a format. For a future incompatible API, ship separate compatible archives and document each migration.
- If validation names a path, correct that field first. If packaging reports an existing file, choose a fresh output. If Studio refuses a previously released version, inspect the digest and raise the version for changed contents.
- If `npm ci --offline` reports an uncached dependency, repeat the initial install with network access on that machine. A recipient installing a finished archive in Studio needs neither Node nor npm.
- Follow the [Settings guide](settings.md) for rollback, safe startup and a privacy-conscious support report.
