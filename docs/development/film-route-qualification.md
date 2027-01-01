# Checking dialogue in a generated take

Use this record for [#3816](https://github.com/michaeljosiah/ArkeStudio/issues/3816)
and SPEC-069 R-1–R-3. Keep a separate result for each provider, model revision
and request mode. The question is whether the actor visibly speaks the
supplied recording at the approved times.

## What the evidence supports

| Route and mode | Speech verdict | Evidence and limits |
|---|---|---|
| Topview HappyWan, December 2026 pilot with voice guides, revision and exact mode unknown | Voice guidance only, provisional | The [pilot report](https://github.com/michaeljosiah/ArkeStudio/issues/3816) describes similar voices landing up to a second off cue. Photographic boards influenced appearance. Camera guides sometimes transferred stiff movement. |
| Topview HappyWan, Omni Reference `auto`, still only, 720p, revision unconfirmed | Supplied speech untested | [One visual run](https://github.com/michaeljosiah/ArkeStudio/issues/3816) returned 145 pictures for 144 requested frames. The silent review copy kept 144. No guide was supplied. |
| Topview HappyWan, Studio Take Score with drawings and voice guides, revision unconfirmed | Supplied speech untested | Offline doubles verify the request and authorization. Use guides for direction only. |
| Topview HappyWan, Studio Take Score with a Stage camera clip in `auto` mode, revision unconfirmed | Supplied speech untested | Offline doubles check the camera choice, price request and file roles. Camera following, copied movement and visible speech still need comparison. |
| Local H3, camera reference, revision unconfirmed | Supplied speech untested | Camera observations only. No comparison against approved visible lines. |

No row qualifies visible speech. An upload, similar timbre, correct transcript
or good composition alone cannot establish alignment. Recheck after changing
the model revision, audio mode, reference handling or timing behavior.

## Reproduce the offline checks

Run from the repository root with the locked dependencies installed.

```sh
node --import tsx --test packages/providers/test/topview.test.ts packages/providers/test/manifest.test.ts
node --import tsx --test packages/contracts/test/delivery-scopes.test.ts
node --import tsx --test packages/coordinator/test/productions/topview-dialogue.test.ts packages/coordinator/test/productions/animatic-approval.test.ts
```

The [Take Score compiler](../../packages/contracts/src/take-request.ts) and
[route catalogue](../../packages/providers/src/manifest-data.ts) describe the
Studio preview. It requests one 480p, 720p or 1080p output lasting 2–45 whole
seconds. It accepts up to 50 images and 10 guides of 2–45 seconds each, at
most 45 seconds of guide audio in total.

Check the [camera choice](../film-takes.md#before-checking-a-live-price)
separately. It starts off, including on a retake. A route that supports
camera references can use one approved silent Stage MP4 in `auto` mode.
Choose a clip lasting 2–45 seconds and no larger than 200 MiB. Check
that **Video1** replaces only its shot’s composition image. Keep the cast
references and voice guides in their own roles.

The [Topview client](../../packages/providers/src/clients/topview.ts)
sets `hasReferenceVideo` to `true` on the [estimate](https://docs.topview.ai/reference/estimate-task-credits)
when the request includes the clip and `false` otherwise. Check both in
the [provider double](../../packages/providers/test/topview.test.ts).
The estimate sends settings only. Check the separate price and permissions
before any upload. A still-only run cannot qualify this mode.

Test all six explicit [film ratios](../film-takes.md#before-checking-a-live-price).
Verify that a saved 5:4 request, a video in a voice slot, a mismatched role
and a file bound as both picture and sound make zero mock HTTP calls,
including balance and estimate. These checks concern request shape and
file extensions. Record the actual provider result separately.

The doubles cover ordered uploads, stale inputs, changed prices, expired
approval, insufficient funds, duplicate submission and recovery. A lost
response can leave a charge uncertain. Reconcile the original task before
considering another submission. With a known task ID, resume polling or
retrieve that result. The [visual example](https://github.com/michaeljosiah/ArkeStudio/issues/3816)
reported 3.00 credits against a 2.40 estimate. Treat these as historical
figures. Save the quote and actual charge separately for every run.

## Compare a return with the approved edit

Use cleared material. The [offline reference exercise](testing.md#dialogue-across-a-picture-cut) uses a
24 fps clock and 48 kHz audio. Frame numbers start at zero. End frames below
are exclusive.

| Event | Approved frames | Compare in the return |
|---|---|---|
| Question | 12–108 | Match the speaker, opening and closing mouth and heard words. |
| Reaction | 72–120 or 66–120 | The question continues under the listener. Check that the listener does not speak it. |
| Hands insert | 120–156 | Check the prop state and the latch at 144. |
| Reply close-up | 156–228 | Leave six frames before the reply at 162. End speech by 222. |

The two cuts use the same audio. A recording can contain lead-in silence.
Measure actual speech inside the recording before comparing mouth movement.
At the reaction cut the first reading has advanced 120,000 or 108,000 samples.
The question ends at source sample 192,000 in both cuts.

1. Keep the approved animatic, exact Take Score, input identities and original
   return together locally. Record the date, reviewer, provider, revision,
   mode, settings, rates and any missing facts. Obtain specific approval for
   the material, destination and cost before any live transfer or charge.
2. Watch the muted picture with the original readings at speed. Step through
   cuts, first and last visible speech and pauses. Log the approved frame,
   observed frame and difference for each event. Positive means late. Record
   occluded or off-screen speech separately. In **Take diagnostics**, use
   **Review sync with the master → Visible speech** for each speaker.
   Mark only the first and last movements you see. Both endpoints include
   the displayed frame. A missing comparison means the edge was outside
   this passage or the original speech timing was unavailable. Watch with
   the master again and save the review. If the picture was trimmed,
   record **Before trim** separately from the comparison at playback.
   Marks alone cannot qualify sync.
3. Listen to the return alone. Record dropped, repeated or added words,
   spoken directions and speaker changes. Compare the time of each spoken
   cue with the original. **Timing before trims** compares the requested
   cut and measured master words with the original file. Both spoken
   frames shown are inclusive. Add one to the last frame to compare it
   with an exclusive end. Leave unmatched cuts and unavailable offsets
   unknown. Check identity, costume, placement, pose, framing
   and drift. Compare featureless drawings with other approved references.
   Record any copied appearance, drawing style or rigid movement.
4. Record costs, retries, repairs, remaining defects and omissions. Keep
   footage, identifiers, signed URLs and private notes in the authorized
   workspace. Share only evidence cleared for the intended audience.

Leave missing tests **untested**. Mark a failed use **unsuitable** and note
whether an insert or cutaway still works. Choose **voice guidance** for a
useful influence on the performance with unproven timing. Reserve **verified
supplied-speech playback** for repeatable visible alignment documented by a
reviewer. Keep a mistimed return as a candidate while comparing a picture
trim, cutaway, explicit repair or separately approved retake. Preserve the
approved recording and the earlier edit.

For an insert without a visible speaker, compare the hands, prop and cut
against the approved frames. Record any usable span as insert-only. Keep
the original sound on its own clock. None of the runs above establishes
a repeatable insert result.
