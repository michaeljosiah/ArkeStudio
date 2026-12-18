# Add fireflies to a cut

Install the [SDK](../../packages/extension-sdk/README.md) in an empty project. Create a pack from the [Summer nights example](fireflies/extension.json).

```sh
npx arke-extension init writer.summer --template effect
npx arke-extension validate writer.summer
npx arke-extension pack writer.summer --out summer.arke-extension
```

1. [Install the file](settings.md) on the desktop. Look for **Summer fireflies** in the install dialog.
2. Open a production timeline. In the Effects library choose **Summer fireflies** from **writer.summer**. The thumbnail shows a sample frame. Each insertion gets its own seed, so the particles will land in different places.
3. Choose **Add effect**, check the target and time range, then confirm. Play the cut. You should see soft yellow lights. Use Inspector to change the opacity or add audio reaction. Undo works as usual.
4. Disable or remove the pack and reopen the cut. The clip keeps its lights renderer, version, seed and settings. Your edits, preview and export still work. The library stops offering new copies.

## Change the look

Edit `contributes.effects` in `writer.summer/extension.json`. Each entry needs a unique lowercase slug (up to 64 characters, also distinct from skill IDs), a one-line label of up to 100 characters, a base and controls.

Set `base.version` to `1`. Choose a `base.id` of `dust`, `embers`, `snow`, `lights`, `rain`, `smoke` or `air-particles`. Supply at least one control. Omitted controls inherit the base defaults.

| Control | Meaning | Allowed values |
| --- | --- | --- |
| amount | Particle density | 0 to 1 |
| size | Relative particle size | 0 to 1 |
| opacity | Transparency through to full opacity | 0 to 1 |
| colour | RGB tint | Six hexadecimal digits with a leading # |

For 65% opacity use `0.65`. A size of `1.2` exceeds the maximum. Remove unsupported fields such as `reaction`, `seed` or a particle count. Studio controls the work budget and starts with sound reaction off.

Raise the pack version, validate and pack again. Install the new file and select the revised preset for new clips. If the pack changed while the Add dialog was open, reselect it to check the new appearance.
