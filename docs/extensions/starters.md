# Start a world at the Forgotten Ford

The [example starter](starter/extension.json) supplies a character, the place they guard and an optional prose style for a story. Installing the file adds the starter to your library. The world changes only after you accept a proposal.

## Copy the two sheets

You need Studio on your PC and `river.arke-extension`. The walkthrough kit includes it in `samples`. If you only have source files, [build the pack](#build-the-pack) first.

1. Open a blank test world. In **Settings → Extensions**, choose **Install from file…** and select `river.arke-extension`. Check **The Forgotten Ford**, version 1.0.0, then choose **Install**. If the pack is already installed, check that it says **Enabled**.
2. Choose **Preview starter…** under **The Forgotten Ford**. Check the world named in **Copy into**. If the button is missing, open a world and return to Extensions.
3. Select **River Keeper** and **Forgotten Ford**. The keeper links to the location, so select both. Leave **Skip prose style** selected. A story is optional.
4. Choose **Create proposal**, then **Review proposals**. Check the two proposed sheets before accepting the proposal. Discarding it leaves the world unchanged.

![Preview of the two selected sheets and optional prose guidance](preview-starter.png)

Open **River Keeper** in **Characters**. Check the oath in **Essence** and the link to **Forgotten Ford**. To check that the sheets belong to the world, return to **Settings → Extensions**, choose **Disable** and then **Remove** for this pack, and confirm removal. Reopen the world. Both sheets and the link should still be there. Keep the original archive to reinstall later.

To copy the suggested prose style on a future install, choose a story with an empty style in step 3. Previewing and copying sheets or a style works offline and makes no model calls.

## Build the pack

With the [SDK installed](../../packages/extension-sdk/README.md), run these commands from a project folder where `writer.river` and `river.arke-extension` do not already exist.

```sh
npx arke-extension init writer.river --template starter
npx arke-extension validate writer.river
npx arke-extension pack writer.river --out river.arke-extension
npx arke-extension inspect river.arke-extension
```

The output lists `river-keeper` and `forgotten-ford`. [Copy the two sheets](#copy-the-two-sheets) to try the pack.

## Make your own starter

A starter-only folder needs one `extension.json` file. Use the [complete example](starter/extension.json) as a starting point. You can also add `starter` alongside `skills` under `contributes`.

- Include one to 16 sheets. Give each a distinct name and a lowercase ID of up to 48 characters. Use letters, digits and single hyphens. Start with a letter and avoid device names.
- Use each heading once. Each section accepts up to 8,000 characters. Keep the entire manifest within 64 KiB.
- List other sheet IDs in `links`. All targets must appear in the starter. The same IDs become native sheet IDs.
- The optional `proseStyle` holds point of view (`pov`), `tense` and `voice`. It can fill an empty story style. A style already in use stays untouched.

| Kind | Native headings |
| --- | --- |
| `character` | Essence, Appearance, Relationships, Voice · written |
| `location` | Look, Sound, Customs |
| `faction` | Essence, Wants, Fears |

## Apply an update safely

A name, ID or proposal already in use blocks a duplicate. Expand **Compare with current text** and copy the passages you want through the normal sheet editor. For a deliberately different character, change both its ID and name and update links before packaging a new version.

If the world or pack changed during preview, close the preview and check **Proposals** first. A proposal may already be waiting. Discard it if you want to start over. Otherwise finish reviewing it. Updating or removing a pack leaves your accepted writing alone.
