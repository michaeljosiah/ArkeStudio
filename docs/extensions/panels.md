# Build a chapter inspector

The [Continuity example](inspector/extension.json) points out repeated phrases.
It reads the saved manuscript already open on the device. It makes no model
calls and never sends prose to the pack.

## Try it

After [installing the SDK](../../packages/extension-sdk/README.md), run

```sh
npx arke-extension init writer.inspector --template panel
npx arke-extension validate writer.inspector
npx arke-extension pack writer.inspector --out inspector.arke-extension
npx arke-extension inspect inspector.arke-extension
```

1. [Install the file](settings.md). Find **Continuity** in **Settings → Extensions**.
   Choose **Pin beside the chapter** and **Normal**.
2. In a test story, save a chapter with “The blue river flows. The blue river flows.”
   Open **Manuscript**. On smaller screens choose **Inspectors**.
3. Choose **Check for repeats**. Words 5–7 repeat words 1–3.
   Change sensitivity to **Low** and check again. No five-word phrase repeats.
4. Add a paragraph. While the chapter is saving, the previous result goes
   away. Run the check again after the save. Disable the pack and confirm the
   panel disappears. The chapter stays intact.

## Placement map

| Place | What appears |
| --- | --- |
| `chapter.inspector` | Saved manuscript, outside Focus and version comparison |
| Wide screen, 1,400 pixels or more | Pinned panels share a side column. Other panels open in a sheet |
| Narrow screen | The Inspectors button opens a sheet for all visible panels |
| Settings → Extensions | Placement and sensitivity for each installed, enabled panel |

A paired browser uses the same controls. Profile choices on a phone are
independent of desktop settings. **Hide** removes an inspector from the
manuscript on this device.

### On a paired device

![The chapter and its pinned Continuity inspector in the dark theme](inspector-dark.png)

[See the light theme](inspector-light.png) · [See the 390-pixel sheet](inspector-narrow.png)

## Component gallery

Each entry in `contributes.panels` has a unique local `id`, `version: 1`,
`slot: "chapter.inspector"`, a short title and a flat list of controls.
Add up to four panels to a pack. Each control kind can appear once per panel.

| Control | Example | What it does |
| --- | --- | --- |
| Text | `{"kind":"text","value":"Find repeated phrases."}` | Short instruction |
| List | `{"kind":"list","items":["Read both passages."]}` | Up to four reminders |
| Field | `{"kind":"field","name":"sensitivity","label":"Sensitivity"}` | Change the threshold for the current view |
| Button, required | `{"kind":"button","command":"check-repetition","label":"Check for repeats"}` | Run or cancel this panel's local check |
| Diagnostics, required | `{"kind":"diagnostics"}` | Announce progress, results, cancellation or failure |

Use plain text, with at most 60 characters in a title or 160 in each
control label or item. No markup, clickable links, nested controls, scripts
or styles. A button can only invoke the built-in repetition check for this
instance. It cannot refer to another pack's action.

High checks pairs of words, Normal checks three and Low checks five.
Studio ignores case and punctuation and reports up to ten non-overlapping
matches by word position. This is a reading aid. It cannot decide whether
the repetition was intentional. Chapters above 128,000 characters produce
a local warning.

## Preferences and upgrades

Choose **This profile** to set defaults, or **This world on this device**
to override them. **Reset inspector** clears the selected scope. Resetting a
world restores the profile value. Resetting a profile restores on-demand
placement and Normal sensitivity. No world files change.

Settings belong to the qualified ID, for example `writer.inspector/continuity`.
Keep that ID stable across package updates. Studio reads the older preference
`{"version":1,"pinned":true}` as
`{"version":2,"placement":"pinned","sensitivity":"normal"}`.
The next save writes only those three keys. Invalid values fall back to the
profile or defaults. The format has no password, token or free-text storage.

## Accessibility checklist

- Give the button a specific verb and the field a visible label.
- Use Tab to reach the controls. Enter opens the sheet. Escape closes it
  and returns focus to **Inspectors**.
- Check light and dark themes and a narrow viewport. Keep essential
  instructions in text. Diagnostics announce changes without moving focus.
- Test cancellation, a changed chapter and disabling the pack during a check.
