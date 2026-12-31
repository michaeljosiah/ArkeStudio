# First world onboarding · Approved 31 December 2026

This is the approved interactive design reference for the refinement to the first-run experience. It supplements, and does not replace, [turn 304](../first-run-304.notes.md). It records the intended user experience; it is not production application code, an installer, or evidence that the Windows package has passed release qualification.

## Review

Open [the interactive reference](index.html) directly from a repository checkout in Chrome or Edge. It uses local files and the existing repository design runtime; it does not require a network connection. See [the export and provenance record](EXPORT.md) for the scope, exact asset matches, separate notices, and known limitations. The master entry is [turn 305](../Arke%20Studio.dc.html#t305). Start with a fresh fictional world; all actions and readiness states are simulated. Do not enter real credentials, choose real files, or attempt to install a provider. The screen picker and simulation controls are for reviewing the design only. The layout follows the existing dark World screens, not a new isolated wizard.

## Approved refinement

- A healthy local first launch still requires only Start creating, a world name and Create. No compulsory model, provider, account, extra download or sign-in. Do not claim a successful save until confirmed; preserve previous worlds and recovery paths.
- Navigate into the normal World Overview with its nine existing tabs (Overview, Art direction, Cast, Bible, Canon, World Chat, Artifacts, Productions, Guide). Show three compact illustrated starting points below the title: add a character, start writing, start a production. Track completion, permit Explore on my own, and remove the guidance when dismissed or completed; do not replay for a returning world.
- In the Bible, an unobtrusive, visible inline invitation offers **AI writing help is available** with **Set up AI** and **Keep writing**. Manual typing and saving work without setup. Dismissing the invitation leaves a durable, discoverable **AI tools** entry; it must not reopen the prompt during normal editor navigation. Cancel or Not now preserves exactly the draft and restores editing focus/caret.
- Reuse the same contextual, optional invitation when relevant to character visuals and production formats (e.g. voice for audio drama, images for graphic novel). Do not advertise an irrelevant capability or imply generation occurs on a button press in the mockup. A configured, usable tool shows its actions and readiness rather than another setup invitation.
- The setup sheet offers only appropriate capabilities, with everything unselected initially. Distinguish local models from a connected provider or a hybrid route. Show actual missing dependencies, destination, sizes, licences, account/usage cost terms and review before acceptance. No silent provider fallback, paid calls, remote draft submission, or automatic model installation.
- Keep **Advanced Setup** available in General Settings for users who want to configure several tools in one pass. Preserve existing choices and drafts on cancellation, retain full application functionality in manual mode, and expose downloading, paused, checking, ready and actionable failures accurately.
- Respect keyboard access, responsive/narrow windows and reduced motion. Installer, clean Windows checks, screen-reader validation, real service readiness and genuine transfer/cost behaviour require engineering and qualification; a prototype cannot establish them.

## Related work

- [#3964 – first-run epic](https://github.com/michaeljosiah/ArkeStudio/issues/3964)
- [#3970 – optional setup re-entry](https://github.com/michaeljosiah/ArkeStudio/issues/3970)
- [#4173 – approved visual alignment](https://github.com/michaeljosiah/ArkeStudio/issues/4173)
- [#3971 – current packaged installer](https://github.com/michaeljosiah/ArkeStudio/issues/3971)
- [#2208 – clean Windows qualification](https://github.com/michaeljosiah/ArkeStudio/issues/2208)

Preserve the implementation and acceptance constraints in turn 304 and SPEC-016/SPEC-031. Do not treat the design export or this note as a new implementation or release.

## Independent repository verification

Run `node design-system/first-world-onboarding-2026-12-31/verify.mjs` from the repository root with Chrome available. It opens the actual HTML in a disposable headless profile with HTTP/HTTPS requests blocked, verifies the first-world flow, normal World navigation, contextual AI invitation, manual text and caret preservation on cancellation, ready-state actions, character/production contextual prompts, and all nine master frame deep links at 1440, 768 and 390 px. It checks that the visible images resolve, the document does not overflow horizontally, and no external resource requests are observed. No real world, provider or installation is touched.

Turn 305 is additive: the design master keeps all existing 296 historical turn bodies and rule floors (only the header's Latest link changes), plus nine live iframe frames and eight new binding paragraphs. The generated design-review index lists turn 305 as **drawn**, not built.
