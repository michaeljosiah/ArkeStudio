# Turn 299 · Direct a scene in Na Love or Juju

**Second draw · proposed for owner review · SPEC-069 revision 2 · #3815 · draft PR #3831**

[Interactive review](film-journey-299.review.html) opens locally from this checkout.
The bottom bar belongs to the review. Its menu and arrows load independent examples, resetting
the illustrative choices. Use the controls inside Studio to keep decisions while moving around.
Walkthrough gives a task on each example. Light and dark appearances are available.

## The decision

One production holds eight episodes and a shared Cut. The director can finish one scene while
another in the same episode still needs drawings. Overview answers what is happening across
episodes. Most creative work happens in a scene. A shot holds a composition. A take groups
neighbouring shots for one generation decision. Finishing happens on the episode range.

This draw replaces the first proposal's seven-stage Overview. The production, episode, scene and
take pages are four views of one piece of work. The Scene Score develops alongside the drawings
and readings. The Take Score compiles the selected shots after the relevant edit is approved.

## Walk through the example

1. Start on **299a**. Inspect Production setup for the shared adaptation, cast and look. Choose
   Episode 1. The first four scenes are finished. The last scene still needs drawings.
2. In **299b**, open **05 · Suya at Midnight**. In the Scene Score select the second drawing,
   then the fourth. Check what Ife intends and how long we stay with Ade. Each shot opens the
   take that uses it. The screenplay, readings and pictures refer to the same four shots.
3. Choose **Performances → Compare reads → Try the longer read**. Check the effect of 0.6 seconds
   on the pause and the first take. Visit Storyboard to verify that the four pictures remain
   approved. Return to Performances, compare and restore the original.
4. In **Animatic**, inspect the review entry point. Use **Try approved example** to move to
   the two planned jobs. Open take 2. Inspect the ordered references, timing and prompt.
5. Choose **Try returned example**. Select shot 04 to compare Ade's reaction with the drawing.
   Try accepting the take, open All takes and check which pictures changed. Reopen the accepted
   take to undo. A selection change leaves settled spend alone.
6. Jump to **299k** to inspect a lost response. **299n** shows safe adoption. **299o** shows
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
| [299h](film-journey-299.review.html#299h) | Draft and approved take groupings, selected footage |
| [299i](film-journey-299.review.html#299i) | Take Score, ordered inputs, prompt and estimate |
| [299j](film-journey-299.review.html#299j) | Returned still beside the drawing, selection and undo |
| [299k](film-journey-299.review.html#299k) | An interrupted submission and its unresolved charge |
| [299l](film-journey-299.review.html#299l) | A reading changes while the drawings stay approved |
| [299m](film-journey-299.review.html#299m) | Episodic film brief, eight-part plan, cast, places and sound |
| [299n](film-journey-299.review.html#299n) | Preserve an existing hand edit and review adoption |
| [299o](film-journey-299.review.html#299o) | Final episode review and delivery entry point |

## Interaction rules proposed for approval

1. Create one episodic film, approve the whole adaptation and establish common references once.
   Leave room for specific scenes to override wardrobe, place, sound or camera choices.
2. Resume the relevant episode and scene from production. Open other episodes independently.
   Keep the settled production spend separate from estimates and possible charges.
3. Derive an episode's progress from its scenes. Its rough cut can mix footage, drawings and
   clearly identified gaps. An episode preview never grants a scene approval.
4. Keep all directing tasks within the selected scene. Preserve the current shot across tabs.
   Give each shot a direct route to its take and back to its Scene Score.
5. Scope the approval to the scene or reviewed range, including crossing dialogue. An optional
   whole-episode review can cover many scenes. A later unfinished scene alone cannot block
   generation of an approved earlier scene.
6. The Scene Score owns direction through the existing script, staves and timings. Keep the
   Take Score derived. Show exact inputs and price again after a relevant change.
7. Review a new recording where it matters. Preserve unchanged pictures, readings, scenes
   and paid results. Flag cross-scene effects only where shared references or timing change.
8. Track authorization, provider outcome and selection separately. Returning footage never
   selects it. A lost response needs reconciliation. Undoing a choice cannot undo a charge.
9. Use the existing Cut, following turns 293 and 295. One timeline links production, episode
   and scene. Final delivery follows review of the episode range and its mix.
10. Give manual controls and Production Chat the same scope, current decisions and checks.
    Preserve existing productions until explicit adoption. No automatic spend or migration.

## Boundaries and checks

The prototype uses the captured Studio title bar from 298. The worked route is Episode 1,
scene 5. Other episodes and scenes are context summaries. Timings, short dialogue, sequence,
settings, charges and decisions are illustrative. The four-drawing sheet is AI-generated
from the existing turn 292 references and displayed as separate panels for this prototype.
It is never sent as provider input. Returned images are existing stills. There is no playback,
provider connection, actual adoption, world mutation or export. Turn 303 awaits owner approval
of 299. Registration in the approved master also waits for that decision.

Run from the root with Chrome available.

```sh
node design-system/film-journey-299.mjs
node design-system/film-journey-299.shoot.mjs
node design-system/film-journey-299.mjs --portable
node design-system/film-journey-299.shoot.mjs --portable
node design-system/check-master.mjs
```

The portable file in `.dev/film-journey-299.review.html` embeds the fonts and art.
The driver checks transitions and layout at 1360, 1090 and 390 pixels. Captures stay in
`.dev/turn299-v2/`.
