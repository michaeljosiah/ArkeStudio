# Turn 304 · Start with a world

**Proposed for review, 28 December 2026.** The proposed route starts on a local desktop
with a fresh profile. The frames use the shipped launch still, LaunchFrame, Studio controls,
type and colours. The screen picker and simulation notice are review controls only. The
Advanced and Add story details options render the existing client screens against a test bridge.
This is a drawing of the changed areas. All other controls and behaviours remain in scope.

Build with `node design-system/first-run-304.mjs`, then run
`node design-system/first-run-304.shoot.mjs` for the desktop and narrow review.
Open `.dev/first-run-304/first-run-304.html`. The prototype has no real workspace,
credentials, account, downloads or generation. Reloading resets the example. Existing-screen
handoffs beyond the first save are illustrated only. The optional tools figures describe
one example machine, and the paths and progress are fixtures.

## Decisions for review

| Frame | What to try | What implementation must preserve |
| --- | --- | --- |
| 304a · Welcome | Start creating. AI and Advanced are optional. | Continue intent, launch art, reduced motion, workspace and host checks, paired devices, returning users, resumable setup, running builds. |
| 304b · Empty Worlds | Enter a name of your own and press Enter or Create. Try Add story details with the name filled in. | Existing library, import validation, Open publication, sample availability and acquisition. Carry the name into the complete creator. No sample name in an actual blank input. |
| 304c · Saved | Choose a character, writing or production, or dismiss. | The existing overview and all navigation remain. Show the prompt once for the matching successful creation. Keep all existing production formats. Never assume a particular project, format or episode count. |
| 304d · Optional tools | Select writing alone, check the total, then add or remove voice. | Real per-destination free space, dependencies, retained bytes, peak space, existing assistants, ownership and explicit account selection. Keep detailed review and Settings. No downloads until accepted. |
| 304e · While you work | Type while the example advances from downloading through checking. Pause and resume. | Continue in the current editor with text intact. The coordinator owns progress. Expose retry and resume. Installed files, healthy service and usable model are distinct. Media requires a recipe. |
| 304f · Folder unavailable | Use the picker to open this frame. Recheck or select another folder. | Use the existing host chooser and real write test. Preserve existing libraries, credentials and prior transfers. Never choose an alternate folder automatically. |

## 304c · Artwork and layout

Use the existing production picker cards from turns 113 and 166. Keep the tilted prints,
caption hierarchy, focus treatment, full button targets and compact phone layout. The cast
card shows Maren from The Undersong. Writing and production reuse the harbour desk and
lighthouse camera from Studio's Write and Watch cards. Keep these generic illustrations
consistent across all worlds. They never become a world's cast, cover, sample text or media.
No project lookup, generation, sign-in or download is needed to display them.

## Implementation order and acceptance

1. Stabilise manual creation. PR #3960 covers SPEC-016 R-29. A delayed startup must not hide
   an active form. Restore conversations and keep deliberate Chat selection available.
2. Verify the selected local writer after navigation and restart. Gate on a durable record of
   acceptance, never a skipped review or merely saved draft. Protect a changed endpoint, model,
   explicit writer override and shutdown. Test delayed discovery, an already present model,
   late completion, failure and paused transfers without a real provider.
3. Make guided setup opt-in by feature. Retain compatible existing services, calculate the
   actual missing selection and show affected destinations. Selecting writing alone must issue
   no media or speech installation commands. A cancelled connection restores the original work.
4. Connect launch to the existing local route and add inline naming in empty Worlds. Preserve
   normal routing for existing profiles. Prevent duplicate submissions and recover lost
   acknowledgements without creating a second world. Show errors in place with typed text.
5. Introduce the first-save prompt and reusable setup through the current settings owners.
   Preserve full Chat, form, art direction, review, draft resumption, model choices and build
   approval. Every paid request remains separate. Never silently fall back to cloud services.
6. Qualify the Windows release under #2208. Update the versioned download handoff, test a
   clean offline profile through first save, authoring and reopen, and measure time to useful
   content. Repeat for low disk, keyboard access, screen reader, narrow windows, interrupted
   setup, sign-in cancellation and active projects. Distinguish packaged evidence from fixtures.

The design is additive to turns 242–244, 280 and 281. SPEC-016 R-1 and R-21–R-29 and
SPEC-031 govern the implementation. Approve the new route before changing launch defaults.
