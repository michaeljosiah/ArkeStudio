# Add a Deity or Magic System sheet

Use [Mythology](mythology/extension.json) to give a world its own kinds of sheets. It runs no code and needs no permissions.

1. Follow [the SDK setup](README.md). With the SDK installed, run the commands below.
2. Install the archive in **Settings → Extensions**. Open a world and go to **Characters → Custom sheets** on desktop.
3. Choose **New Deity**. Name it Luna, enter *Tides* for Domain and pick an existing location as its shrine.
4. Choose **Create proposal**, then **Review proposals**. Check the fields and accept. Until approval, the new sheet exists only in the proposal.
5. Open **Custom sheets** again. Find Luna by entering *tides* or the shrine’s ID. Choose **Edit Luna** to open the linked location or change the domain. Approve the edit, then use **History → Restore v1** to review the earlier version as a new proposal.

```sh
npx arke-extension init writer.myths --template sheets
npx arke-extension validate writer.myths
npx arke-extension pack writer.myths --out myths.arke-extension
```

## Design the form

The template also supplies Magic System, with separate Rules and Practice sections. Change the ordered sections and fields in `extension.json`. Each pack can declare one to four types in `contributes.sheets`.

| Property | Meaning |
| --- | --- |
| `id` | Stable lowercase ID, up to 64 characters. Use letters, digits and single internal hyphens. Start with a letter. Studio qualifies the type as `writer.myths/deity`. |
| `label` | One line of up to 64 characters. The type, each section and each field need a label. |
| `dataVersion` | Use `1`. This describes the stored data separately from the pack release. |
| `sections` | One to four sections with distinct labels. Each contains one to six fields. Give each field a unique ID across the type. |
| `kind` | `text` accepts up to 2,000 characters. `number` accepts finite values between −1 billion and 1 billion. `reference` stores a native world sheet ID. |
| `required` | Set to `true` to require a value. Leave out optional fields with no value. |
| `target` | Required only for references. Choose `character`, `location` or `faction`. |

References follow the target ID through name changes and retirement. Production guests are outside the library. Changing a native sheet does not rewrite a custom sheet. Check **Retired** to keep a sheet in search with a retired label. Clear the box to bring it back.

World Chat can propose a new sheet. Try “Look up the Deity type and propose Luna, goddess of tides, with the Drowned Chapel as her shrine.” An unfiltered `search_sheets` lookup returns up to five matching excerpts and three matching type descriptions. These are reading aids. Approve or deny the resulting card as usual. Use the desktop form for revisions.

## Share, recover and upgrade

The first approval requires a Studio reader supporting world schema 197. A [portable world](portable-worlds.md) includes names, readable text, reference IDs and history in `extension-data.json`. The library rebuilds from that file each time you open it. The 1 MiB limit includes history and covers up to 256 records across packs. Keep a backup before a large change.

Without the exact pack release and archive digest you can still search and read the fallback, work on other sheets and export the world. Reinstall the original archive to edit. A stale proposal needs to be discarded and created again against the current library.

Keep your original archive. API 1 refuses in-place conversion to a different data version or archive, even for a label change. To try a revised design, back up the world, publish the new type under a separate package ID and install both packs. Copy the visible values into a new sheet, check the links and approve it. Verify the new record before retiring the original. The new sheet has its own ID and history. Keep the original if it contains fields the new type cannot display.
