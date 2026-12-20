# Arke Studio extension SDK

Create and check local packs with Node.js 22.12 or newer. Install the SDK tarball in an empty project. Replace the path with the file you downloaded.

```sh
npm init -y
npm install ./arke-studio-extension-sdk-0.1.0.tgz
npx arke-extension init writer.fantasy
npx arke-extension validate writer.fantasy
npx arke-extension pack writer.fantasy --out fantasy.arke-extension
npx arke-extension inspect fantasy.arke-extension
```

Edit `writer.fantasy/skills/magic.md` and `writer.fantasy/extension.json` before packaging. Keep project files outside the pack folder. The tool accepts only the manifest and its listed Markdown files. Choose a fresh output filename for each build.

The last three commands print the same SHA-256 for identical inputs. Once installed, the tool runs offline. In Studio, open Settings → Extensions → Install from file and choose your archive.

## Test a writing runtime

Run `npx arke-extension init writer.proof --template writing`, then `npx arke-extension check-writer writer.proof`. See the [protocol and mock runtime](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/writing.md).

## Guide a chapter workflow

Run `npx arke-extension init writer.audio --template workflow` and follow [Make a listening copy](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/workflows.md).

## Make custom sheets

Run `npx arke-extension init writer.myths --template sheets` and follow [the Mythology guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/sheets.md) to link a deity to a location.

## Make an inspector

Run `npx arke-extension init writer.inspector --template panel` and follow the [component gallery](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/panels.md) to pin a local report beside the manuscript.

## Make a continuity check

Run `npx arke-extension init writer.rules --template tool`. Edit the two phrases, then follow [tool access](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/agents/README.md#add-a-continuity-check) to choose who can run the check.

## Work with files

Run `npx arke-extension init writer.files --template formats`. Follow the [file guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/transfers.md) to import a JSON outline, export HTML or change the gain of a WAV copy.

## Create a world starter

To scaffold a world starter, use `npx arke-extension init writer.river --template starter`. Validate and pack that folder in the same way. It needs only `extension.json`.

## Create an effect preset

Run `npx arke-extension init writer.summer --template effect`. Change the colour or size in `extension.json`, validate and pack as above. Install on desktop, then choose **Summer fireflies** in the Effects library.

## Describe an image model

Run `npx arke-extension init writer.ink --template model`. Validate and pack as above. The sample vendor ID and price are fictional. Use it to inspect the model in Settings without sending a generation.

## Make a local recipe

Run `npx arke-extension init writer.sketchbook --template recipe`. Adjust the negative prompt at node 7, validate and pack. Generating with **Pencil study** requires a local ComfyUI engine ready for Draft Image.

## Connect a service

Run `npx arke-extension init writer.sunrise --template provider`. Follow the [Image Jobs guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/image-jobs.md) to run the demonstration service. Keep tokens outside your pack.

## Selection report

Run `npx arke-extension init writer.repeat --template report`. The [runtime guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/report-runtime.md) shows how to compile the example, test a saved passage and handle limits. The report only sees the text approved for this run.

## Read a manifest from TypeScript

```ts
import { readExtensionManifest, extensionSkillId } from "@arke-studio/extension-sdk";

export function skillNames(bytes: Uint8Array) {
  const pack = readExtensionManifest(bytes);
  return pack.contributes.skills.map(skill => extensionSkillId(pack, skill));
}
```

Use `@arke-studio/extension-sdk/extension.schema.json` for editor hints. The [format guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/README.md) lists the API 1 examples, limits, versioning and common errors.

## Share a pack

The SDK builds local files. A recipient can install the archive without Node or a
Studio checkout. Include its SHA-256, licence, a short example and any provider fees.
For the catalogue pilot, follow the [publisher guide](https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/publishing.md).
Each new version needs its own review. Keep support and correction instructions available
for people using older versions.
