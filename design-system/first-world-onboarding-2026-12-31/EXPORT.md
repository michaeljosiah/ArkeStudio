# Arke Studio: First World Onboarding, design reference

**Design reference only. This is not shipped behaviour, and nothing here is application code.** It is an interactive copy of the design approved on 31 December 2026, including the contextual AI row.

Everything is simulated. The page makes no network requests, installs nothing, calls no provider and stores nothing. Reloading resets it.

## Use it

Open `index.html` in a current Chrome or Edge. Open it in this repository checkout; it uses the existing local `design-system/support.js` runtime. No server or internet connection is needed.

- **Top bar:** jumps to each view. On narrow windows it becomes a menu.
- **States:** changes the example, such as a failed save, a read-only folder, low disk space, offline, or writing help ready.
- **Notes:** says what each view is based on, and its gaps.
- **Restart:** returns to the first-run Welcome screen.

## Views and issues

All of this is design reference. Issue scope should be checked against the issue itself.

| View | What it shows | Issue |
|---|---|---|
| a · Welcome | Start creating, with optional AI setup and existing-user routes | #3967 |
| b · Worlds | Naming and creating, duplicate and lost-reply handling, full New world form | #3968 |
| c · First Overview | The normal Overview with three dismissible next steps, then Cast, Locations and Productions by hand | #3969 (completed base); #4173 (approved revised alignment) |
| d · Optional tools | Setup sheet: Off, This computer, Your own provider or Both | #3964 |
| e · While you work | Setup progress beside the Bible: pause, resume, retry, offline, low disk | #3970 |
| AI in the editor | Contextual AI row in Bible, Cast and New production | #3970 (mechanism); #4173 (visual alignment) |
| f · Folder | Read-only folder and recovery | #3967 |
| Advanced Setup | Every capability in Settings › General | #3964 (proposal) |
| Returning world | Filled Worlds list and Overview for comparison | #3964 (reference) |

#4173 is the approved visual alignment follow-up; #3970 owns the contextual AI setup mechanism, and #4173 owns alignment of the existing World/Settings experience. This design is not app implementation. #3971 and #2208 require a current packaged Windows candidate and clean-machine evidence.

## Changed from the approved page

1. **Two private screenshots removed.** Both were in Returning world. Repository artwork stands in for them, with new captions: `world-undersong.jpg` for the Overview, and `char-maren.jpg` for Cast.
2. **Seven notes reworded**, because they addressed the owner or named those private screenshots.
3. **Two phone-width faults fixed** in `css/phone-fixes.css`. The Undersong was missing from the returning Worlds list, and Escape did not close Settings until focus moved into it. Remove that one stylesheet link to see the approved behaviour.
4. **Packaging.** React is now a local file, the markup is handed over by a small script, `lib/boot.js`, and file paths are shorter. In this repository, the page references the pre-existing design runtime at `../support.js` rather than adding a duplicate with uncertain separate licence; the boot script adds deep links `#305a` through `#305i` via the existing frame picker, without changing the underlying simulation. The original export archive SHA-256 is `b94f317c84da70f3dbd99503fb8e0a6653d65d64082fd596f7fc928656cf0605`.

Apart from item 1, sixteen views compared at each of three widths looked the same as the approved page.

## Checked

Chrome, with the network switched off and the page opened from the folder:

- 46 checks of the contextual AI row at each of 1440, 768 and 390 px: first visit, uninterrupted typing, dismissal, reopening, returning to the same draft and cursor, setup choices, cancelled sign-in, and ready states.
- 59 further checks of the main flows at 1440 px, and 56 each at 768 and 390 px.
- Keyboard focus stays inside open dialogs. Reduced motion was on during testing.

Not checked: Safari, Firefox, real phones, or a screen reader.

## Known limitations

- Many controls inside the World tabs and Settings only explain that they are not connected.
- The Bible is a plain text box. Studio's is a rich text editor.
- Film setup and the production workspace are not drawn.
- The AI row, Advanced Setup, the setup sheet and step completion are proposals.
- AI actions describe what would happen, then stop.
- With one character, the Overview places the card far to the left. This follows Studio's current layout.
- Free space, paths, speeds, accounts and progress are invented examples. Download sizes follow Studio's setup list on 30 December 2026 and will date.
- Provider names and prices are fixtures, not offers. Prices shown are not current.

## Sources and licences

Compared with the public `michaeljosiah/ArkeStudio` repository at commit `0ce8181417aee0e9ac3b1887294c9b5d45a2a958`.

| Part | Source | Licence |
|---|---|---|
| `index.html`, `css/studio.css` | Markup and trimmed styles captured from Studio's client, then edited | AGPL-3.0-only, see `licences/` |
| `css/tokens/` | Studio design tokens. `spacing.css` matches the repository; the other three are earlier versions | AGPL-3.0-only |
| `css/phone-fixes.css`, `lib/boot.js` | Written for this export | Intended as AGPL-3.0-only, like the repository |
| `../support.js` | Existing public `design-system/support.js` (byte-for-byte the exported runtime) | Not copied into this folder or separately relicensed. It carries no separate licence notice; confirm before any reuse outside this repository |
| `lib/react*.js` | React and React DOM 18.3.1, unmodified | MIT |
| Geist and Jost fonts | Same files as `design-system/_ds/fonts/` | SIL OFL 1.1 |
| Pictures | Files in the table below | As the repository. They have no separate licence notes |
| Provider logos | Files in the table below | Trademarks of their owners, shown only to identify them |

Example worlds, characters and settings come from the repository's own test fixtures and design examples. They are not anyone's saved work.

### Pictures and fonts

All 36 listed images, fonts and marks were independently checked by SHA-256 against the tracked public repository files. Provider marks are used only as identification in this design and remain their owners’ trademarks. No private screenshot is included.

| In this folder | In the repository |
|---|---|
| `assets/export-jpg/char-bray.jpg` | `design-system/assets/export-jpg/char-bray.jpg` |
| `assets/export-jpg/char-chorister.jpg` | `design-system/assets/export-jpg/char-chorister.jpg` |
| `assets/export-jpg/char-maren.jpg` | `design-system/assets/export-jpg/char-maren.jpg` |
| `assets/export-jpg/world-copper-saints.jpg` | `design-system/assets/export-jpg/world-copper-saints.jpg` |
| `assets/export-jpg/world-meridian-dust.jpg` | `design-system/assets/export-jpg/world-meridian-dust.jpg` |
| `assets/export-jpg/world-undersong.jpg` | `design-system/assets/export-jpg/world-undersong.jpg` |
| `assets/onboarding/fonts/geist-sans-latin-400-normal.woff2` | `design-system/_ds/fonts/geist-sans-latin-400-normal.woff2` |
| `assets/onboarding/fonts/geist-sans-latin-500-normal.woff2` | `design-system/_ds/fonts/geist-sans-latin-500-normal.woff2` |
| `assets/onboarding/fonts/geist-sans-latin-600-normal.woff2` | `design-system/_ds/fonts/geist-sans-latin-600-normal.woff2` |
| `assets/onboarding/fonts/geist-sans-latin-700-normal.woff2` | `design-system/_ds/fonts/geist-sans-latin-700-normal.woff2` |
| `assets/onboarding/fonts/jost-latin-200-normal.woff2` | `design-system/_ds/fonts/jost-latin-200-normal.woff2` |
| `assets/onboarding/fonts/jost-latin-300-normal.woff2` | `design-system/_ds/fonts/jost-latin-300-normal.woff2` |
| `assets/onboarding/harbour.webp` | `design-system/assets/launch-harbour.webp` |
| `assets/onboarding/new-world.webp` | `design-system/assets/new-world.webp` |
| `assets/onboarding/ui/comic-styles-clean-line.jpg` | `design-system/assets/comic-styles/clean-line.jpg` |
| `assets/onboarding/ui/doors-character.jpg` | `design-system/assets/export-jpg/char-maren.jpg` |
| `assets/onboarding/ui/doors-choose.webp` | `packages/client/public/doors/choose.webp` |
| `assets/onboarding/ui/doors-listen.webp` | `packages/client/public/doors/listen.webp` |
| `assets/onboarding/ui/doors-watch.webp` | `packages/client/public/doors/watch.webp` |
| `assets/onboarding/ui/doors-write.webp` | `packages/client/public/doors/write.webp` |
| `assets/onboarding/ui/marks-anthropic.ico` | `design-system/assets/logos/anthropic.ico` |
| `assets/onboarding/ui/marks-arke.ico` | `design-system/assets/logos/arke.ico` |
| `assets/onboarding/ui/marks-comfyui.ico` | `design-system/assets/logos/comfyui.ico` |
| `assets/onboarding/ui/marks-elevenlabs.ico` | `design-system/assets/logos/elevenlabs.ico` |
| `assets/onboarding/ui/marks-fal.ico` | `design-system/assets/logos/fal.ico` |
| `assets/onboarding/ui/marks-higgsfield.ico` | `design-system/assets/logos/higgsfield.ico` |
| `assets/onboarding/ui/marks-ollama.png` | `design-system/assets/logos/ollama.png` |
| `assets/onboarding/ui/video-kinds-album.webp` | `packages/client/public/video-kinds/album.webp` |
| `assets/onboarding/ui/video-kinds-audio-drama.webp` | `packages/client/public/video-kinds/audio-drama.webp` |
| `assets/onboarding/ui/video-kinds-book.webp` | `packages/client/public/video-kinds/book.webp` |
| `assets/onboarding/ui/video-kinds-film.webp` | `design-system/assets/kind-film.webp` |
| `assets/onboarding/ui/video-kinds-interactive.webp` | `design-system/assets/kind-interactive.webp` |
| `assets/onboarding/ui/video-kinds-other.webp` | `packages/client/public/video-kinds/other.webp` |
| `assets/onboarding/ui/video-kinds-single.webp` | `packages/client/public/video-kinds/single.webp` |
| `assets/onboarding/ui/video-kinds-soundtrack.webp` | `packages/client/public/video-kinds/soundtrack.webp` |
| `assets/onboarding/ui/video-kinds-visual-novel.webp` | `packages/client/public/video-kinds/visual-novel.webp` |
