# Add a fal image model

Use this profile for a text prompt that returns one image at the provider's default size. Studio uses its existing fal client. The pack cannot supply a URL, key, request script, trust level or custom request fields.

## Inspect the example without spending

The [Ink study example](ink/extension.json) uses a **fictional** vendor model and price. Install the [SDK](../../packages/extension-sdk/README.md), then run these commands in your project.

```sh
npx arke-extension init writer.ink --template model
npx arke-extension validate writer.ink
npx arke-extension pack writer.ink --out ink.arke-extension
npx arke-extension inspect ink.arke-extension
```

Install the file in [Extensions](settings.md). Open **Settings → AI models → Images**. Look for **Ink study** and the publisher. Stop here with the sample. A real generation would use your configured fal account.

![Ink study with its unverified price and provider setup action](ink-model.png)

The screenshots use the source ID `example.illustration`. The commands above use `writer.ink`. The picker below uses simulated provider availability and shows the quote for four images.

![Image picker with Ink study selected, no references and an unverified four-image estimate](ink-picker.png)

## Describe a compatible model

| Field | What Studio accepts |
| --- | --- |
| `id`, `displayName` | A unique local slug and a one-line name |
| `provider`, `capability`, `profile` | `fal`, `image`, `fal-image-v1` |
| `vendorModel` | Exactly `owner/model` using lowercase letters, numbers and internal hyphens |
| `limits.maxPromptChars` | 1 to 32,000. A longer prompt is refused before submission |
| `limits.referenceImages` | 0. No references, video inputs or extra routes |
| `pricing.kind` | `perImage` |
| `pricing.microUsdPerImage` | Positive whole micro-USD, up to 1,000,000,000. One dollar is 1,000,000 micro-USD |
| `pricing.source`, `pricing.asOf` | Name the source and use a calendar date in YYYY-MM-DD form |

Confirm the provider accepts `prompt` and `num_images: 1` with no other required parameters. Check its current rate before enabling paid work. Anyone can write a price into a pack. **Unverified** means Studio has no independent confirmation of the description or rate. The amount shown is an estimate. Four requests at 25,000 micro-USD each total 100,000 micro-USD ($0.10). When the provider supplies no receipt the ledger marks the amount as derived.

## What changes after an update?

The selected identity includes the pack ID, local model ID and archive digest. The vendor receives the vendor route and prompt. Changing the pack creates a different selection. Enable or reinstall the exact original archive to restore a saved selection, or explicitly choose a replacement. A missing model cannot silently reroute the saved choice.

Each queued job retains its route, profile, limits, prompt and price basis. Removing or updating the pack leaves this history intact and does not cancel work already queued. Use the job controls to cancel. If the model appears unavailable, check the pack in Extensions, its switch in AI models and your key, image access and balance in Providers.
