# Turn 303 · Review the animatic

**Second draw · proposed 21 December 2026 · awaiting the owner** · Na Love or Juju · Episode 1 · Scene 05 · Suya at Midnight.

The first draw was approved by the owner on 21 December 2026. SPEC-069 revision 7 then named 303b
and the drawings in 303a superseded. This draw changes four things and nothing else:

- **Every drawing** is a featureless figure. No face, build or clothing to copy (R-15, R-24).
- **303b** has nothing to tick. Pacing, shot coverage, continuity, and dialogue and mix are checks
  Arke computes. A check shows only where it fails. No line under the button (R-20, R-66).
- **303d**’s missing picture is the Shot coverage check failing, named as the check, with its repair.
- **303g and 303h** are new (SPEC-069 revision 8, proposed). A shot with a blockout on file can play it in
  place of its drawing, and the director chooses which. The blockout’s people are plain blocks: the
  owner’s ruling of 21 December 2026, drawn on the Stage in [299r](film-journey-299.notes.md).

[Approved turn 299](film-journey-299.notes.md) establishes the scene as the working unit.
This design expands 299g. It does not authorize implementation, spending or a change of default.

Build with `node design-system/film-animatic-303.mjs` from the checkout root.
Open [the local review](film-animatic-303.review.html#303a) after building, or copy the
self-contained `.dev/film-animatic-303.html` to a browser. The selector at the bottom
switches examples and resets local decisions. Choose Theme for dark mode.
Run `node design-system/film-animatic-303.shoot.mjs` to exercise the build and
capture desktop, compact and phone examples under `.dev/turn303`.

## Review the scene

Four drawings hold for 4, 4, 3 and 5 seconds at 24 fps. At 8 seconds Ife brushes the
pepper away. Listen to how much space there is between “Let me.” and the rustle.
The time display reads minutes, seconds and frames. The right edge at 16s is the out point.

| Open | Try this | SPEC-069 and work |
| --- | --- | --- |
| [303a · Watch](film-animatic-303.review.html#303a) | Play with dialogue, air and paper. Add temporary music. Loop 04–08s or seek into a word. Play lines remains a separate rehearsal. | R-17–R-19 · #3822, #3819, #3828 |
| [303b · Review](film-animatic-303.review.html#303b) | Four checks passed and nothing to tick. Inspect what will be pinned. Cancel or approve just this scene. | R-20–R-21, R-47–R-48, R-66 · #3823, #3824, #3833 |
| [303c · A longer reading](film-animatic-303.review.html#303c) | Compare at 05s 12f. Ife’s 1.2s reading becomes 1.8s. The pause shrinks by 0.6s. Recheck take 1. The drawings stay approved. Reapprove to compare the previous version. | R-5–R-6, R-11–R-14, R-21 · #3817, #3819, #3820, #3823 |
| [303d · Missing picture](film-animatic-303.review.html#303d) | Shot 03 stays three seconds long with sound. Shot coverage fails and approval is blocked. Restore the drawing and the check passes. | R-18, R-20 · #3821–#3823 |
| [303e · Compare](film-animatic-303.review.html#303e) | Toggle Working Cut and Approved animatic on Ade’s close-up. The photograph stands in for aligned footage. The same dialogue plays against both. | R-21, R-31–R-33 · #3823, #3827 |
| [303f · Episode](film-animatic-303.review.html#303f) | The scene starts at 08:50 on the episode clock. Scene 06 can still need drawings if no dependency crosses the boundary. | R-46–R-51 · #3833, #3834 |
| [303g · A blockout plays](film-animatic-303.review.html#303g) | Shot 01 plays its blockout: plain blocks, and the camera pushing in. The Picture lane names it. Edit Stage opens the shot’s Stage. | R-54, R-69 · #3821, #3822 |
| [303h · Choose the picture](film-animatic-303.review.html#303h) | Shot 01 has a drawing and a blockout. Choose Drawing and the lane, the filmstrip and the picture follow. | R-69 · #3822 |

## Interaction rules

Rule 4 is amended in the second draw, and rule 8 is new. The rest stand as approved.


1. Play the scene on the same Cut as the episode. Keep Preview, Larger, Play lines, solo, rate, the filmstrip, selection and existing playback routes.
2. Keep measured dialogue, effects, music and picture aligned during seek, range playback and looping. Preserve manual edits and the existing Stage fallback.
3. Leave a missing picture’s time and sound in place, label the gap and block approval until resolved.
4. Arke checks pacing, shot coverage, continuity and mix before the scene is pinned, and shows a check only where it fails. Nothing is ticked. Approval never queues or pays for a job.
5. Compare the working Cut and pinned animatic at the same frame. Keep the prior approval playable after revision. Recheck only affected timing and dependencies.
6. Show episode context on the same timeline. Independent scenes may advance while adjacent work is unfinished. Validate crossing dependencies.
7. Preserve all existing functionality. Demonstration media, in-memory decisions and limited episode playback cannot narrow the implementation. Any reduction requires explicit owner approval.
8. A shot plays one picture: its take, else a blockout that is still current, else its drawing, as Preview does today. The Picture lane names a picture that is not a drawing. Where a shot has both a drawing and a blockout, the director chooses; that choice is new. It is part of the edit: an approval pins it, and changing it afterwards is a change to review.

## Preservation inventory · R-61–R-63

Paths below are relative to `packages/client/src` except where indicated.
These are the starting points for the implementation audit required by #3815, #3829 and #3830.

| Classification | Existing source and proposed destination | Evidence required before release |
| --- | --- | --- |
| Reuse | `screens/scene-workspace/preview.tsx` · ScenePreview, scenePreviewSpans, selection, viewport, Larger, restart, strip and retry | Before/after shot selection, larger view and handoffs, missing source recovery, current blockout playblast, stale fallback, accepted clips, trims and manual media choices |
| Reuse | `screens/scene-workspace/table-read.ts`, `lib/audio.ts` · Play lines, solo and rate | Selected readings and cache, missing prep and quoted cost, solo, rate, narration, stopping competing playback |
| Extend | `lib/playback-engine.ts` and contracts deriveCut · same transport, preview and production Cut | Seek offsets, ranges, looping, silence and tails, effects across cuts, full episode and film, mixed footage, save and reopen. Show assembly diff and single undo. Preserve hand edits |
| New | Scene-level readiness, confirmation, pinned comparison and dependency review | Real pinned media identities, previous versions, missing files, crossing dialogue, cue and job coverage, selective invalidation, recovery and no implicit submission |
| Illustrative | Clock adapter, cue lanes, local mix and example state in this review | No extra timeline or audio engine in production. Retain existing Cut and Sound editing and all 299 routes. Demonstrate parity with the implementation |

The build mounts Studio Preview with the 299 fixture, a local table-read plan and an observer
on its transport. The portable example uses local demo voices, synthesized sound guides and
a still in place of footage. It plays only these sixteen seconds. Episode cards provide context.
The fixture has fixed timings, in-memory approval and one prior comparison. It cannot qualify
real media, write a world, prepare voices, generate a take, prove export or authorize a price.

Existing behaviour takes precedence over every omission here. Record each affected command,
destination and regression result in the implementation PR. Any reduction needs explicit owner
approval in the issue and spec. Approval of a design alone grants no such exception.
