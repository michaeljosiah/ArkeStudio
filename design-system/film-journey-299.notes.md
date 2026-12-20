# Turn 299 · A film on Overview

**Proposed for owner review · SPEC-069 · epic #3815**
This turn covers the filmmaker’s route through a production. The current design master
remains the approved record. Registration there waits for owner approval.

[Open the interactive review](film-journey-299.review.html) from a checkout in a browser.
The bar beneath Studio belongs to the review. Switch examples with its arrows or menu.
Walkthrough explains what to try in each example. Switch appearance with Dark or Light.
The surrounding title bar and rail are captured context from turn 298. The Overview controls
work locally. Opening a specialist tool shows its intended destination and effect.

## Decision to review

When a director returns to a film, Overview should answer three questions within one screen.
Where did I leave off? What needs my attention? What can I do without committing money?
This draw keeps the familiar rail. One column holds seven stages, one shows the selected
decision beside a scene reference, and the scenes below narrow the scope. The film's settled
spend stays available at the top. A compact screen puts the current decision first.

The example uses existing stills of Ade and Ife. Three short scenes, the readings, amounts,
progress and timings form an illustrative rehearsal. The stills give the scenes an identity.
They do not claim that any paid footage exists or that an image is an approved drawing.

## Walkthrough

| Example | Try this | What to look for |
| --- | --- | --- |
| [299a · First edit](film-journey-299.review.html#299a) | Select Suya at Midnight, then Before the date and Whole film. Open the spend control. | The decision follows the scope. A silent scene needs no voice. Prior costs stay visible. |
| [299b · Changed reading](film-journey-299.review.html#299b) | Compare readings, then see affected timing. Switch to Ofada for Two. | Ife takes 0.6 seconds longer. One reading, the timing and one Score need review. The pictures and the other scenes stay approved. |
| [299c · Score](film-journey-299.review.html#299c) | Select the Score, then the amount spent. | The estimate and settled charges stay separate. A review press sends nothing. |
| [299d · Returned footage](film-journey-299.review.html#299d) | Review the take and revisit the Animatic stage. | The candidate waits for acceptance. The approved edit is still reachable. |
| [299e · Interrupted submission](film-journey-299.review.html#299e) | Check the job and open spend. | The outcome and possible charge are unresolved. Reconciliation comes before another attempt. |
| [299f · Final review](film-journey-299.review.html#299f) | Open the Cut, then revisit the performance stage. | Review precedes export. The original recordings remain accessible. |
| [299g · New film](film-journey-299.review.html#299g) | Start with the screenplay, then inspect Generate. | A later stage explains its prerequisites. It cannot send an unapproved job. |
| [299h · Existing edit](film-journey-299.review.html#299h) | Preview adoption and keep the existing edit. | A previous edit is safe on open. The director sees unmatched audio and the restore option before deciding. |

## Proposed interaction rules

1. **One Overview.** Open the existing production Overview for the journey. Preserve the other
   production tools, chat and production metadata. An existing production opens in its original
   mode until the director opts in. The preview in 299h is the proposed entry point for adoption.
2. **Scope.** Whole film or the current episode is the initial scope. A scene tile and the scope
   selector do the same thing. Return from a tool to the same scope and stage. A long production
   needs a searchable scene picker and a scrollable scene list in story order.
3. **One recommendation.** Surface uncertain spend or a blocked returned job first, then the first
   affected decision, then the next outstanding review. Show the reason. Keep the selected row
   visually separate from progress so reading another stage cannot advance the film.
4. **Count decisions.** Show counts from authoritative records. A tick requires current evidence.
   Mark intentional silence explicitly. Use words and symbols in both themes. Never infer readiness
   from the mere presence of files.
5. **Follow changes.** A revised reading marks affected timing and requests. An unrelated picture
   stays approved. Show the affected scope and make the comparison reachable. Do not erase an
   earlier baseline or a paid candidate.
6. **Preserve context.** Show the relevant source picture and its role. A missing one gets an
   honest placeholder. Opening a stage goes to the actual line, shot, interval or job.
7. **No accidental spend.** A press on Overview opens a review. Consent to send, confirmation
   of the quote and acceptance of returned footage stay with their own decisions. The spend
   summary covers the entire film even while one scene is selected.
8. **Keep the edit available.** Opening the Cut early is allowed. A finished take goes into
   its approved slot after review. Return to the drawing baseline for comparison at any time.
9. **Small screens.** Stack the selected decision, stages and scenes. Keep scope, spend and
   stage navigation keyboard accessible. Restore focus after a comparison or status panel.
10. **Shared state.** Chat, agents and the screen read the same decisions and blockers.
    They must not offer a different spending route or skip a human approval.

## Boundaries and evidence

The timings in Direct, detailed animatic player, take review page, mix tools and chat cards are
separate design decisions. Turn 299 only defines how to reach them. Turn 303 is on hold for
the owner's decision on 299. No approval is implied by this draft.

Primary issues are #3817 and #3829. #3830 verifies the journey. The other stage issues use
the indicated examples for their entry and return behaviour only.

Regenerate and check from the repository root with Node 22.12 or later and Chrome available.

```sh
node design-system/film-journey-299.mjs
node design-system/film-journey-299.shoot.mjs
node design-system/film-journey-299.mjs --portable
node design-system/film-journey-299.shoot.mjs --portable
node design-system/check-master.mjs
```

The portable build in `.dev/film-journey-299.review.html` embeds the same local photos and fonts.
The driver checks 1360, 1090 and 390 pixel widths, all scope and stage combinations, panel
navigation and the changed-reading case. Review captures stay under `.dev/turn299/`.
