# Make a local pencil sketch recipe

[Sketchbook](sketchbook/extension.json) adds **Pencil study** to the image picker. It uses SDXL Base with 18 sampling steps, guidance 6 and a negative prompt that discourages bright colours and text. You can build and install the example without a GPU.

## Build and try it

1. [Install the SDK](../../packages/extension-sdk/README.md) in a new folder. Run the following from there.

   ```sh
   npx arke-extension init writer.sketchbook --template recipe
   npx arke-extension validate writer.sketchbook
   npx arke-extension pack writer.sketchbook --out sketchbook.arke-extension
   npx arke-extension inspect sketchbook.arke-extension
   ```

2. In desktop **Settings → Extensions**, install the archive. Confirm the pack lists **Pencil study**.
3. For generation, configure a trusted local ComfyUI engine and check that **Draft Image** is ready. Allow 6 GB VRAM minimum, 8 GB recommended. Studio needs the same SDXL checkpoint and model folder for both recipes. Installing the pack downloads nothing.
4. In an image request choose **Pencil study · writer.sketchbook**. Try “Graphite drawing of a small stone bridge, reeds and a willow”. Review the local $0 estimate and generate one square image. It uses your GPU. Keep or discard the resulting candidate as usual.

## Change the look

Use the sample as your template. For a graph you have tested in ComfyUI, export in API format and compare its node IDs and connections with the sample. Transfer the settings below into `contributes.recipes[0]`. Leave the remaining nodes, pins and links as supplied. Save a new package version and increment `revision` when changing a recipe.

| Setting | Range | Try |
| --- | --- | --- |
| `graph.3.inputs.steps` | 1–25 whole steps | 12 for a quicker draft |
| `graph.3.inputs.cfg` | 1–10 | 5 for softer guidance |
| `graph.7.inputs.text` | Up to 500 characters | `photograph, heavy outlines` |
| `params.prompt.maxChars` | 1–2000 | 1200 for the example |

The `sdxl-core-v1` profile takes a prompt at node 6. Studio supplies the seed and canvas size. Only node 9 returns an image. Keep one image per batch. Custom nodes, adapters, references, scripts, file paths and extra graph inputs are unsupported. The full API graph fits inside the manifest, so each variation travels with its own pins and bindings.

## Fix a blocked request

- **Unknown field or broken link** — compare with the [complete sample](sketchbook/extension.json). Remove UI layout and metadata. An editable workflow export has a different shape.
- **Missing or changed model** — select the engine's models folder, check `checkpoints/sd_xl_base_1.0.safetensors` against the size and SHA-256 in the manifest and re-verify. Restore a known good copy if it differs.
- **Engine changed** — reconnect to the local engine and preview again. The minimum is 0.3.45. The profile records compatibility checks through 0.38.1. A remote URL or missing version blocks submission.
- **Recipe unavailable** — enable the original pack, roll back, or choose the revised recipe and review the new request. A submitted job can finish after uninstall. Existing images remain ordinary world files.

See the [maintainer guide and test record](../development/comfyui-recipes.md) for reproduction steps.
