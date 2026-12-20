# Extend Arke Studio

**Using a pack?** Start with [Install and inspect](settings.md), then choose a task below. You can [move your world](portable-worlds.md) without copying your whole profile.

**Trying your first pack?** [Download the walkthrough kit](https://github.com/michaeljosiah/ArkeStudio/releases/download/v0.5.185/ArkeStudio-Extensions-0.5.185.zip) and unzip it. Follow [Copy the two sheets](starters.md#copy-the-two-sheets) with `samples/river.arke-extension`. You can do this offline.

**Making a pack?** Follow the [workshop](workshop.md) from an empty project. The [field reference](reference.md) lists the limits for API 1. Maintainers can use the [release checklist](qualification.md).

## What works in this build

Local installation is available now. The [public catalogue](catalogue.md) and
[submission process](publishing.md) are being tested. Free packs can use a paid
provider when you run a task. Check the pack’s instructions before sending work.

Use [Studio v0.5.185](https://github.com/michaeljosiah/ArkeStudio/releases/tag/v0.5.185)
on Windows x64 with SDK 0.1.0 and API 1. The kit includes the 13 example packs,
the SDK, a workshop and checksums. The [earlier preview checks](preview-checks.md)
used a development build. The public v0.5.184 installer predates extension packs.

| Task and example | API | Expected result | If it doesn't appear |
| --- | --- | --- | --- |
| [Review a spell](skills.md) · [source](example/) | 1 | Magic consistency appears under Review with skill | Open an idle World Chat on the desktop and type a message |
| [Create linked sheets](starters.md) · [source](starter/) | 1 | A proposal links River Keeper to Forgotten Ford | Open a world and check pending proposals for duplicate names |
| [Add fireflies](effects.md) · [source](fireflies/) | 1 | An editable lights clip appears on the timeline | Check the pack is enabled and open a production timeline |
| [Describe an image model](models.md) · [source](ink/) | 1 | Ink study appears under AI models with an unverified price | Enable the pack and check the provider status. The example is synthetic |
| [Make a local recipe](recipes.md) · [source](sketchbook/) | 1 | Pencil study appears in the image picker | Check Draft Image and the local engine in Settings |
| [Connect an image service](image-jobs.md) · [source](image-service/) | 1 | Paper sunrise draws a 256 × 256 image | Start the mock and check access in Extensions |
| [Connect a chapter reviewer](writing.md) · [source](writing/) | 1 | Review with Local proofreader appears in the manuscript | Pair the mock reviewer and save the chapter |
| [Make a listening copy](workflows.md) · [source](listening/) | 1 | Make a listening copy appears under Audiobook | Set up a narrator and open a saved story chapter |
| [Create custom sheets](sheets.md) · [source](mythology/) | 1 | New Deity appears in Characters → Custom sheets | Open a world on desktop and enable Mythology |
| [Pin a chapter inspector](panels.md) · [source](inspector/) | 1 | Local report beside a manuscript or in a sheet | Choose placement and sensitivity in Settings |
| [Add a continuity check](../agents/README.md#add-a-continuity-check) · [source](continuity/) | 1 | Manage access appears in an open world | Allow each assistant and start a new session |
| [Import outlines, export HTML and adjust WAV gain](transfers.md) · [source](formats/) | 1 | File formats appears in Chapters | Enable the pack and open a writable story on desktop |
| [Report repeated phrases](report-runtime.md) · [source](repetition/) | 1 | Reports appears on saved text in Windows x64 | Select an unambiguous range or use Markdown source |

For a Windows desktop with selection reports, try [Check repeated phrases](report-runtime.md)
using the [example](repetition/). The [earlier six-pack report](qualification-0.5.184.md) predates this addition.
The [catalogue pilot](catalogue.md) explains signed releases, offline browsing and withdrawal. The [creator handbook](publishing.md) covers submission, review and support. Public distribution is pending.
Earlier readers can reject an unfamiliar contribution even within API 1.

An extension pack describes what it adds to Studio. Start with the [Fantasy toolkit](example/extension.json) and its [skill](example/skills/magic.md). Together they describe a way to check the cost of magic in a story.

Follow [the extension roadmap](https://github.com/michaeljosiah/ArkeStudio/issues/3702) for upcoming additions.

## Install a pack

The [illustrated Settings guide](settings.md) covers installation, access, rollback and safe startup. Developers can follow [registration and host support](../development/extensions.md).

On your PC, open **Settings → Extensions → Install from file**. Select a `.arke-extension` file. Check the name, publisher ID, version and contents, then choose **Install**. A local package's publisher name is self-declared. Installation grants no access. A [selection report](report-runtime.md) contains WebAssembly code and requires your approval each time.

To update, select the new file the same way. **Disable** keeps the pack installed. **Roll back** exchanges the installed version with the previous one. **Remove** deletes both copies. Connected browsers can see the list. Manage the files on the desktop.

If Studio has trouble starting, close it and start its executable with `--arke-safe-mode`. Open **Settings → Extensions → Open data folder**. Close Studio, move the affected `pack-<id>.json` file out of the `extensions` folder, then start normally.

## Make a skill pack

The [extension SDK quickstart](../../packages/extension-sdk/README.md) walks through creating, checking and packing a folder from an SDK tarball. To work directly from the example, follow these steps.

1. Copy the [example folder](example). Give the pack your own publisher and package name in `extension.json`.
2. Write the guidance in a UTF-8 Markdown file inside `skills/`. Give each skill its own file.
3. Set `bodyPath` to that file and write a short `when` phrase explaining when the skill helps. For instance, “checking a timeline for impossible journeys”.
4. Associate [the JSON Schema](extension.schema.json) with `extension.json` in your editor settings. The schema checks the fields. Studio's reader also checks file size, duplicate keys and repeated IDs and paths.

The package format is a ZIP with the suffix `.arke-extension`. Put `extension.json` at the root and include exactly the listed files. Use ordinary files with forward slashes in their names. Omit directory entries and links. The archive limit is 3 MiB. Each file can use up to 64 KiB.

## Fields

All top-level fields are required. Choose one or more entries under `contributes`. A slug starts with a lowercase English letter. It can contain lowercase letters, digits and single hyphens between words.

| Field | Value |
| --- | --- |
| `id` | Two slugs separated by a dot, up to 100 characters. Studio reserves `arke`, `arke-studio` and `core` as publishers. |
| `name` | Display name, up to 100 characters. |
| `version` | Package version in SemVer, up to 80 characters, for example `1.0.0`. |
| `apiVersion` | The format major. Use the number `1`. |
| `permissions` | Use `[]`. A skill supplies guidance and grants no access. |
| `contributes.skills` | Up to 32 skills. Include at least one contribution in the pack. |
| `contributes.effects` | Optional array of one to eight [native effect presets](effects.md). |
| `contributes.models` | Optional array of one to eight [fal image descriptions](models.md). |
| `contributes.recipes` | Optional array of one to four [SDXL variations](recipes.md). |
| `contributes.providers` | Optional array of one to four [image services](image-jobs.md). Each connection needs desktop approval. |
| `contributes.writing` | One [local writing runtime](writing.md) for chapter review. |
| `contributes.workflows` | One [guided listening workflow](workflows.md). |
| `contributes.sheets` | Up to four [custom sheet types](sheets.md). |
| `contributes.panels` | Up to four [inspectors](panels.md) with host controls. |
| `contributes.tools` | One to four [continuity checks](../agents/README.md#add-a-continuity-check), off until granted. |
| `contributes.formats` | One to eight [file formats](transfers.md) when supplied. Preview before saving. |
| `contributes.reports` | One to four [local reports](report-runtime.md) when supplied. Approve one saved passage per run. |
| `contributes.starter` | Optional [set of native sheets and prose guidance](starters.md). |

Each skill has five fields. Keep labels on one line and trim surrounding whitespace.

| Field | Value |
| --- | --- |
| `id` | Unique slug within this pack, up to 64 characters. |
| `title` | Display title, up to 100 characters. |
| `when` | When to read the guidance, up to 240 characters. |
| `version` | Whole number from 1 to 2147483647. Increase it when the guidance changes. |
| `bodyPath` | Unique `skills/<slug>.md` path up to 100 characters. Avoid Windows device names such as `con` or `aux`. |

## Updates and compatibility

Keep the qualified name stable across updates. The example skill is `example.fantasy/magic`. Increase the package version whenever you distribute changed bytes. The archive's SHA-256 identifies the exact file.

A compatible reader keeps accepting earlier examples for its API major. Older readers reject unfamiliar fields, contribution kinds or permissions. Use the last compatible package when downgrading. Breaking changes require a new API major, a migration guide and at least one release of advance notice.

## Fix validation errors

- **Invalid JSON or duplicate key** — save as UTF-8, remove comments and define each field once per object.
- **Unsupported API or unknown field** — check the field names and use a package supported by the installed reader.
- **Repeated skill or path** — give the indicated skill its own ID and Markdown file. Array positions start at zero.

## Local package storage

The host previews a selected file and checks its digest again on installation. If the file or installed version changed while you were reading, review the selection again.

Each installed pack has one file in the profile's `extensions` folder. It holds the current package, one rollback copy and the digests of earlier releases. Updating a disabled pack keeps it disabled. Rollback exchanges the two copies. Removal deletes the installation and its history.

Back up that folder with Studio closed. After an interrupted update, the last complete record is authoritative. An unfinished temporary file is ignored. If a pack is damaged, recover it from a known good backup or reinstall the original archive.

## How Studio finds skills

See [moving a world between computers](portable-worlds.md) for dependency checks and recovery on a different PC.

Desktop, development and standalone hosts read the catalogue for their own profile. Built-in skills keep short IDs such as `continuity-across-cuts`. Installed skills use the full `publisher.package/skill` name. A broken package appears as unreadable and other packages remain available.

The coordinator sends display details to connected clients. It checks the catalogue revision and the installed version again when resolving a skill. After an update or removal, use the latest catalogue to choose a skill again.

## Maintain the contract

Edit `packages/contracts/src/extension-manifest.ts`. From the repository root, regenerate the schema and run the compatibility checks.

```sh
node --import tsx packages/contracts/scripts/extension-schema.ts
node packages/extension-sdk/scripts/reference.mjs --write
node --import tsx --test packages/contracts/test/extension-manifest.test.ts
npm test --workspace @arke-studio/extension-sdk
```

Keep previous valid fixtures and add a migration note for changes to published behavior.
