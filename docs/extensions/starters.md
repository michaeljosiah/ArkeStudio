# Start a world at the Forgotten Ford

The [example starter](starter/extension.json) supplies a character, the place they guard and an optional prose style for a story. Installing the file adds the starter to your library. The world changes only after you accept a proposal.

## Try the example

With the [SDK installed](../../packages/extension-sdk/README.md), open an empty working folder in your project and run

```sh
npx arke-extension init writer.river --template starter
npx arke-extension validate writer.river
npx arke-extension pack writer.river --out river.arke-extension
npx arke-extension inspect river.arke-extension
```

The output lists `river-keeper` and `forgotten-ford`. [Install the archive](settings.md) and open an existing world or create a blank one.

1. Open **Settings → Extensions → Preview starter**. Check the world name at the top.
2. Select **River Keeper** and **Forgotten Ford**. You can take the location alone. The keeper links to it, so the keeper needs both.
3. If you have a story without a style, select it to copy the writing guidance. Otherwise leave **Skip prose style** selected.
4. Choose **Create proposal → Review proposals**. Look for the entry named after your pack. Check the proposed files and accept or discard the whole set.

![Preview of the two selected sheets and optional prose guidance](preview-starter.png)

Edit the keeper’s oath in **Essence**. Disable the pack and reopen the world. The text and the link remain editable. The operation does not start generation or use a model.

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
