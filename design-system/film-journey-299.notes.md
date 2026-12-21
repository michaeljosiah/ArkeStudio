# Turn 299 · Direct a scene in Na Love or Juju

**Fifth draw · approved by the owner 21 December 2026 · SPEC-069 revisions 7 and 8 · #3815**

The fourth draw was approved by the owner on 21 December 2026 (PR #3831). Revision 7 of the spec
then followed the Episode 2 pilot, and named frames 299c and 299i superseded. This draw redraws
them and the frames around them, and adds the blockout frames. The owner approved it on
21 December 2026 (PR #3842).

## What the fifth draw changes

| Frame | Change | SPEC-069 |
| --- | --- | --- |
| Every drawing | Acting shots are featureless figures. No face, build or clothing to copy | R-15, R-24 |
| 299c, 299t | One tab bar. Direction has one switch: Read, Direct, Sound, Sheet. The Studio screen inside it shows no title or tabs of its own | R-46, R-56, R-57 |
| 299u | Removed. The JSON editor leaves the first version | R-58 |
| 299h | Each take shows where its shots land in the scene | R-22, R-28 |
| 299i | Sound, price and the provider’s balance on the Take Score. One action: Approve and generate | R-30, R-34, R-67 |
| 299j | A returned take that passes its checks is in the cut, not yet watched. People checked every quarter second. No accept step | R-33, R-65, R-68 |
| 299w, new | A take spoke a line off its cue. The moved pause is shown before it applies | R-32 |
| 299x, new | Script findings at their blocks, each with a repair. None blocks the scene | R-64 |
| 299y, new | Three arrivals at one gate: one set-up, one take, three places in the cut | R-22 |
| 299r | The Stage draws each person as a plain block with one mark for the way they face. No limbs, no stride. The frame opens on shot 01’s Stage | R-54, R-71 |
| 299z, new | A shot’s blockout rides with its take as the camera. It stands in for that shot’s drawing | R-70 |
| Shot 01 | Its camera pushes in slowly, so the example has a move to block. It was locked | — |

The owner asked for the blockout frames on 21 December 2026, after a test on Happy Wan and on local H3: a
blockout sent as a reference clip fixed the shot size, the camera’s path and where people stood, and the
model also copied the jointed figure’s walk, stiffly. The ruling: a blockout’s people are plain blocks, and a
blockout is there for the camera. The Stage as shipped still draws a jointed figure with a stride, and capsules
in Greybox. `film-journey-299.client.mjs` draws the proposal in the review builds only, by rewriting those two
figures at build time. Shot 01’s blockout clip in 303g, 303h and 299z was recorded from that Stage, through its
own camera, a frame at a time.

Build the [interactive review](film-journey-299.review.html) with `node design-system/film-journey-299.mjs` before opening it from this checkout.
The generated client bundle lives in .dev. The portable version includes it in one file.
The bottom bar belongs to the review. Its menu and arrows load independent examples, resetting
the illustrative choices. Use the controls inside Studio to keep decisions while moving around.
Walkthrough gives a task on each example. Light and dark appearances are available.

## Review the scene tools

The review opens at 299p. Use Expand on a Studio panel for its full workspace. Use the scene tabs to move through the same example. The bottom
selector resets it. In **Direction**, switch between **Read**, **Direct**, **Sound** and **Sheet** for the same
shot. In Direct, select Ife’s line. Click Playing, edit the words, leave the field and open Sheet. Check the simplified report and
choose Direct shot 02 to get back.

## The decision

One production holds eight episodes and a shared Cut. The director can finish one scene while
another in the same episode still needs drawings. Overview answers what is happening across
episodes. Most creative work happens in a scene. A shot holds a composition. A take groups
neighbouring shots for one generation decision. Finishing happens on the episode range.

This draw replaces the first proposal's seven-stage Overview. The production, episode, scene and
take pages are four views of one piece of work. Direction develops alongside the drawings
and readings. The Take Score compiles the selected shots after the relevant edit is approved.

## Walk through the example

1. Start on **299a**. Inspect Production setup for the shared adaptation, cast and look. Choose
   Episode 1. The first four scenes are finished. The last scene still needs drawings.
2. In **299b**, open **05 · Suya at Midnight**. In Direction select Ife’s line, then Ade’s reply. Check what Ife intends and how long we stay with Ade. Each shot opens the
   take that uses it. The screenplay, readings and pictures refer to the same four shots.
3. Choose **Performances → Listen & compare → Generate on Ife’s line → Try generation → Keep this read (hesitant)**. Check the effect of 0.6 seconds
   on the pause and the first take. Visit Storyboard to verify that the four pictures remain
   approved. Return to Performances, compare and restore the original.
4. In **Animatic**, inspect the review entry point. Use **Try approved example** to move to
   the two planned jobs. Each shows where its shots land. Open take 2. Inspect the ordered
   references, the sound, the price and the balance. Try a short balance.
5. Choose **Try returned example**. The take is already in the cut, not yet watched. Select shot 04
   to compare Ade's reaction with the drawing. Try a finding to see a take held out. Reject the
   take, open All takes and check the drawings are back. A rejection leaves settled spend alone.
6. Open **299w**. Take 1 spoke “Let me.” six frames early. Compare the approved pause with the
   new one, then confirm or keep the approved timing.
7. Open **299x** for two script findings, and leave one standing. Open **299y** for a take of
   three shots that are not neighbours.
8. Jump to **299k** to inspect a lost response. **299n** shows safe adoption. **299o** shows
   Episode 1 after all its scenes have passed final review. Watch and export use the same range.

## Screen references

| Frame | Purpose |
| --- | --- |
| [299a](film-journey-299.review.html#299a) | Production, all eight episode decisions, resume work and shared context |
| [299b](film-journey-299.review.html#299b) | Episode 1, progress by scene, screenplay, rough cut and continuity |
| [299c](film-journey-299.review.html#299c) | Scene workspace with four selectable shots and direction |
| [299d](film-journey-299.review.html#299d) | Screenplay coverage opens the corresponding shot |
| [299e](film-journey-299.review.html#299e) | Performances and delivery choices for this scene |
| [299f](film-journey-299.review.html#299f) | Individual storyboard drawings |
| [299g](film-journey-299.review.html#299g) | Scene review handoff and optional episode context only |
| [299h](film-journey-299.review.html#299h) | Planned takes, where each lands in the scene, footage in the cut |
| [299i](film-journey-299.review.html#299i) | Take Score, ordered inputs, prompt, sound, price and balance |
| [299j](film-journey-299.review.html#299j) | Returned take in the cut, its checks, watch, retake and reject |
| [299k](film-journey-299.review.html#299k) | An interrupted submission and its unresolved charge |
| [299l](film-journey-299.review.html#299l) | A reading changes while the drawings stay approved |
| [299m](film-journey-299.review.html#299m) | Episodic film brief, eight-part plan, cast, places and sound |
| [299n](film-journey-299.review.html#299n) | Preserve an existing hand edit and review adoption |
| [299o](film-journey-299.review.html#299o) | Final episode review and delivery entry point |
| [299p](film-journey-299.review.html#299p) | Edit screenplay action and dialogue, use the novel editor, compare and restore |
| [299q](film-journey-299.review.html#299q) | Play lines or solo a speaker, simulate Generate and compare two readings |
| [299r](film-journey-299.review.html#299r) | Optional blockout in Plan and Stage: people as plain blocks, camera, draft layout and movement preview |
| [299s](film-journey-299.review.html#299s) | Storyboard grid, list, Flow and shot tools with a direct path to Blocking |
| [299t](film-journey-299.review.html#299t) | Direction on one switch: Read, Direct, Sound and Sheet (simplified printable report) |
| [299v](film-journey-299.review.html#299v) | Scene tools, shot selection and return paths |
| [299w](film-journey-299.review.html#299w) | A take off its cue: the moved pause shown before it applies |
| [299x](film-journey-299.review.html#299x) | Script findings at their blocks, each with a repair |
| [299y](film-journey-299.review.html#299y) | A repeated set-up: one take, three places in the cut |
| [299z](film-journey-299.review.html#299z) | A take that sends a shot’s blockout as its camera |

## Preservation contract · SPEC-069 R-61–R-63

**Existing Studio capability takes precedence over a simplified or missing prototype control.**
No omission, example data, disabled operation or narrow layout authorizes removing, replacing
or reducing a capability. An intentional reduction requires explicit owner approval for that
specific change. Record it on the issue and amend the spec. Review of a drawing alone is
insufficient. These rules apply to every implementation issue, including delegated work.

Before coding, inventory the current routes, components, commands, persistence and checks for
the affected area. Record one row per capability with its classification, current source, new
route, preserved behaviour and regression test. Recheck the implementation at the current base.
For each implementation PR, supply before/after evidence and test results on a new and existing
film. Identify desktop-only operations and test them on desktop. Missing evidence or a lost
capability blocks the default.

- **Reuse** keeps the existing component and behaviour.
- **Extend** adds behaviour while retaining the existing contract.
- **Relocate** adds or changes an entry point while preserving commands and deep links.
- **New** introduces a capability without a parallel owner for existing data.
- **Illustrative** shows fixture data or an offline handoff. It sets no limit on functionality.

### Starting inventory for the implementer

Paths below are relative to `packages/client/src/screens/scene-workspace/` unless qualified.
Tests are under `packages/client/test/`. This inventory points to the current implementation.
Expand it to command level in the relevant issue before changing behaviour.

| Frame | Classification and source | Destination and preservation check | Regression starting point |
| --- | --- | --- | --- |
| 299p | Reuse `../../components/editor/rich-markdown-editor.tsx` from `../chapter-workspace.tsx`. Extend with film blocks | Screenplay. Check slash commands, selection, source, undo, recovery, stable speakers and coverage | `chapter-workspace.test.tsx`, `editor-rich-mode.test.ts`, add film round trip |
| 299q | Relocate `character-dialog.tsx`, reuse `line-doors.tsx` and `table-read.ts`. Extend with comparison | Performances. Test play, stop, generate, record, import, keep, prior reads, permissions, estimates and cancellation. Preserve every action on narrow screens | `character-dialog.test.tsx`, add phone sheet and audio tests |
| 299r | Relocate `shot-page.tsx` and reuse `stage.tsx`, `stage-viewport.ts`, `stage-inspector.tsx`, `stage-underlay.tsx` and `plan.tsx` | Blocking or Shot → Stage. Verify real 3D selection, camera keys, poses, manual and assisted layouts, keep/discard, reopen, plates, playblast, render and export | `scene-stage.test.tsx`, `scene-plan.test.tsx`, `stage-underlay.test.tsx`, `scripts/smoke-scenes-layout.mjs` |
| 299s | Reuse `workspace.tsx`, `rows.tsx`, `flow.tsx`, `frame-actions.tsx` and `shot-fields.tsx` | Storyboard. Retain grid/list, Flow where supported, versions, grouping, review, import and direct Shot / Stage | `scene-workspace-rows.test.tsx`, `scene-workspace-flow.test.tsx` |
| 299t | Reuse `score.tsx`, `score-direct.tsx`, `score-sound.tsx` and `shot-direction.tsx`. Relocate under Direction → Normal | Read, Direct and Sound plus shot editing. Verify the same score, selections and Cut before and after | `scene-score.test.tsx`, `scene-score-direct.test.tsx`, `shot-direction.test.tsx` |
| 299t | New Sheet presentation. JSON editing is deferred (R-58). Reuse `packages/contracts/src/score-record.ts` | Direction. Check the read-only report against the same Arke Score. When JSON is built: validation, stale base, diff, apply, undo and protected requests | Add cross-view tests alongside `scene-score-arke.test.tsx` |
| 299v | Extend navigation to `workspace.tsx`, `shot-page.tsx` and `preview.tsx` | Scene tools. Retain Shot, Stage, Preview, Play lines, Cut, keyboard routes and conversation context | `scene-workspace-toolbar.test.tsx`, `scene-workspace-preview.test.tsx`, add reopen and old-link tests |
| All | Illustrative local store, cast, readings, spend, assistant replies and output handoffs | No replacement for coordinator acceptance, media, export, provider or desktop behaviour | Exercise the owning services separately before enabling the default |

## Capabilities to keep before switching defaults

- **#3818 · 299p** Keep rich writing, source and revision tools, stable script blocks, shot coverage and assistant review.
- **#3819 · 299q** Keep line generation, recording, import, voice controls, audition, table read, compare and keep. Maintain the previous read and its timing.
- **#3821 · 299r–s** Keep quick and assisted blockouts with explicit keep/discard, full Plan and Stage, camera, poses, plates, playblast, animatic, render and export. Preserve individual picture tools and Flow.
- **#3833 · 299t** Keep the existing directing and sound tools. One scene has one Arke Score. Read, Direct and Sound preserve the current workspace. Sheet presents a short report with framing, timings, words, action, playing, sound and review flags. JSON editing is deferred (R-58): when built, it edits authored fields with validation and a reviewed diff. Keep resolved data, request and submission history protected.
- **#3829, #3830 · 299v** Preserve shortcuts and direct entry to Shot, Direction, Stage, Preview, Play lines, Cut and chat. Test old films and selective invalidation before rollout.

## Interaction rules

Rules 5, 6 and 8 are amended in the fifth draw, and rule 11 is new. The rest stand as approved.


1. Create one episodic film, approve the whole adaptation and establish common references once.
   Leave room for specific scenes to override wardrobe, place, sound or camera choices.
2. Resume the relevant episode and scene from production. Open other episodes independently.
   Keep the settled production spend separate from estimates and possible charges.
3. Derive an episode's progress from its scenes. Its rough cut can mix footage, drawings and
   clearly identified gaps. An episode preview never grants a scene approval.
4. Keep all directing tasks within the selected scene. Preserve the current shot across tabs.
   Give each shot a direct route to its take and back to Direction.
5. A scene asks for two decisions: its animatic, then each priced Take Score. Scope the approval
   to the scene or reviewed range, including crossing dialogue. An optional whole-episode review
   can cover many scenes. A later unfinished scene alone cannot block an approved earlier scene.
6. Direction uses Arke Score through the existing script, staves and timings, on one switch
   under the scene's one tab bar. Keep the Take Score derived. Show exact inputs, price and the
   provider's balance again after a relevant change.
7. Review a new recording where it matters. Preserve unchanged pictures, readings, scenes
   and paid results. Flag cross-scene effects only where shared references or timing change.
8. Track authorization, provider outcome and selection separately. A returned take that passes
   its checks takes its slots as working picture, not yet watched. One with a finding is held out.
   A lost response needs reconciliation. Rejecting a take cannot undo a charge.
9. Use the existing Cut, following turns 293 and 295. One timeline links production, episode
   and scene. Final delivery follows review of the episode range and its mix.
10. Give manual controls and Production Chat the same scope, current decisions and checks.
    Preserve existing productions until explicit adoption. No automatic spend or migration.
11. A blockout fixes the camera: its path, its framing, its timing, and where each person is. It draws
    a person as a plain block with one mark for the way they face. No limbs, no joints, no stride: a
    video model copies whatever a blockout shows. Acting comes from the Score and the people’s own pictures.

## Boundaries and checks

The prototype uses the captured Studio title bar from 298. The worked route is Episode 1,
scene 5. Other episodes and scenes are context summaries. Timings, short dialogue, sequence,
settings, charges and decisions are illustrative. The four-drawing sheet is AI-generated:
featureless figures drawn over the fourth draw's compositions, displayed as separate panels.
The three gate drawings in 299y are the Episode 2 pilot's, redrawn the same way.
None is ever sent as provider input. Returned images are existing stills. Four Windows speech samples stand in for the cast. Play scene is a sequential table read.
The fixture mounts the current React editor, character dialog and line sheets, ShotPage with
SceneStage and the WebGL viewport, and SceneWorkspace with the current board and score views.
The existing client still labels the inner tab Score. Direction is the proposed outer name.
The compact character dialog stacks the portrait above the same controls and repositions the
line sheet. The proposed film editor arranges one existing rich editor per block. Navigation,
the table-read comparison, the Sheet, the lands strip, the checks on a returned take, the conform and
the script findings belong to the proposal. The Studio screen inside Direction and Storyboard is shown
without its own title and tabs, which the scene page carries.

The test bridge updates the current example only. The fixture can retain shot staging and
score changes in memory. External operations, speech generation, recording, real imports,
assistant construction, persistence, history, render, spend and delivery require the application.
Some controls remain visible without a connected service. A compact workspace can put layouts
inside Scene tools. Check Flow at desktop width. Printing uses the browser. No provider connection, actual adoption, world mutation or film export. The owner approved 299a–v on 21 December 2026 at commit `5f380c8b5`. This approves the workflow design and preservation contract. The fifth draw awaits approval. Turn 303 covers the animatic player separately. No change to production behaviour or reduction of a capability was approved.

Run from the root with Chrome available.

```sh
node design-system/film-journey-299.mjs
node design-system/film-journey-299.shoot.mjs
node design-system/film-journey-299.mjs --portable
node design-system/film-journey-299.shoot.mjs --portable
node design-system/check-master.mjs
```

The portable file in `.dev/film-journey-299.review.html` embeds the fonts, audio and art.
The driver checks transitions and layout at 1360, 1090 and 390 pixels. Captures stay in
`.dev/turn299-v5/`.
