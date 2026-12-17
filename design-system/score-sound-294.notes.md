# Turn 294 · The Score's Sound view: notes

The owner, 12 December 2026, once the first episode of Na Love or Juju: The Film was cut and the talk
turned to post-production:

> Lets go with dubbing to get the full experience including sfx. Lets update the Arke score or create
> something else for post processing dubbing and sfx, where we detail what sound we expect in the video
> and at what point. It makes sense as part of post processing so that we can instruct based on a
> generated video (I.e. specify accurate timestamps).

Then, before anything was drawn: "Dont generate anything. I want to discuss the approach and have an
agreed way forward." The approach below was put to the owner in words, and the owner answered "Approach
agreed." The owner then asked for this turn ("Yes start the design turn") while the proof on the film
waits for a provider balance.

## The approach that was agreed

1. **Part of the Score, not a new document.** The Score is the plan before the shoot. Once a take exists, the
   same Score gets a Sound view on that take's real clock. One record per scene. The lines come from the Score,
   so the book's words carry through.
2. **Four kinds of lane on the picture's clock:** lines, effects, room and music.
3. **Arke drafts, the person corrects.** Arke watches the take frame by frame, listens to its own sound and
   times its words, then places every cue.
4. **Times are anchored to the take.** A trim does not move them.
5. **One dub per scene,** shown with its prompt and price before anything is sent.
6. **The result is split onto separate tracks,** with the takes' own sound kept muted underneath for
   comparison. Then the Cut's existing mix takes over.
7. **Checks after a dub:** the words, each voice by pitch, and each effect within a few frames of its cue.
   Nudge first; re-dub only a stretch.

The owner's choices within it:
- **Music** stays out of the dub and is made separately.
- **The order** is: prove it by hand on Episode 1's toast moment, then this design, then build.

## What Seed Audio does (fal's own schemas, read 12 December 2026)

| Endpoint | Does | Limits |
| --- | --- | --- |
| `bytedance/seed-audio-1.5/video-dubbing` | Re-performs the given lines in time with a video. Documented for speech. | Video 4–360 s, 12–60 fps, up to 200 MB. Up to six voice samples, each 2–30 s, 180 s in all. `speed`, `pitch`, `volume` |
| `…/text-to-audio` | Speech, music and effects from words, optionally guided by voice samples or one picture. Never sees a video, so it does not time anything to the shots | Prompt up to 2,048 characters; $0.0025 a second |
| `…/stem-separation` | Splits a recording into labelled stems: voices, effects, music | Audio 2–360 s; $0.05 a minute |
| `…/video-translation` | Dubs into 30 languages, with subtitle files | Not part of this turn |

The dubbing test of 7 December 2026 (the creek's names exchange, 28 s, about $0.28):
- It returned all 15 lines, each speaker right by pitch.
- Line starts landed within 0.2 s of the mouths.

Nobody has yet asked it for effects. Rule 11 is the fallback if it ignores them.

## The proof waiting on the film

The montage's toast moment in Episode 1 is 10 s with no lines. Its cues are spotted by hand from the frames
in `D:\ArkeMV\film-juju\review\notes-2\t-spot\` (the "Sound - Toast" sheet, `prompt.txt` and the job):

| Time | Cue |
| --- | --- |
| 1.10 s | A dry crunch |
| 1.3–2.7 s | Slow chewing |
| 7.15 s | The toast set down |
| 7.5–8.2 s | The plate pushed away |
| 8.6–9.2 s | The chair scraped back |
| 9.6 s and 9.9 s | Footsteps |
| Throughout | A big room's hum |

That sheet is this turn's Sound view written by hand. Its prompt is the compiled form drawn in 294c.

It did not run: on 12 December 2026 fal answered "Exhausted balance". Higgsfield, which the Studio's own Seed
Audio row uses, had no credits either. When it runs, what it shows decides rule 11:
- whether the dub plays the effects;
- how close to their cues they land;
- whether the split keeps them apart from the room.

## The sample

Turn 292's creek is used, so the Score context is the one already drawn and built: beat 9 and the line
before it, nine shots on four set-ups, 24.5 s.

The cues are placed where the fixture's shots put the actions:
- the bottle lifted in shot 2;
- the seat as she leans, in shot 3;
- the crack on his hand in shot 7.

The room falls away under the thumb (shot 4), as the Score's Sound stave asked ("what drops away on a beat").

The cost on the card is the dub at the 7 December rate plus the split: $0.30.

## What is not drawn

- **A cue added by hand.** It is the same panel as 294b, empty, from a press on a lane.
- **A scene longer than six minutes,** which is dubbed in parts cut at a shot.
- **The Cut with the dub laid on it.** It is the Cut's own Dialogue, Effects and Ambience tracks, with the
  takes' sound muted. Drawing that needs the Cut by scene (turn 293), whose slices are still open.
- **The toast's own board.** The Score of a scene with no lines simply has no person lanes.
