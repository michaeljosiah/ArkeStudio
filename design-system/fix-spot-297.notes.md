# Turn 297 · Fix a spot · notes

Drawn 18 December 2026 for the owner's approval. Nothing is built.

## Where it came from

After watching Episode 1 of Na Love or Juju: The Film, the owner asked for 24:32 to be made again
with no pepper on Ife's lip. The owner's rule is to edit before regenerating, so the speck was
painted out of the existing take instead, at no cost and with her performance, the cut and the
dub left as they were. The owner liked the result and asked for the feature in Arke, on the Bench.

## The proof, by hand

- Tool: `lip_speck.py` in the film's tools folder (outside this repository), run by the
  chapter's `build-cut15.sh`.
- Fill: OpenCV's Telea inpainting (cv2 4.13), a mask dilated 7 × 7, radius 5, feathered into the
  frame.
- Following: a colour test for the red speck, searched within a reach of the last place it was
  found, with gaps of up to nine frames drawn between finds.
- Result: 578 frames painted across a wide shot, a close-up and a two-shot of one scene; 13 of
  them drawn between finds.
- Cost of the by-hand version: seven stretches of the scene each needed their own limits (area,
  reach, how red, which of two candidates, shape). The head turned, the light changed and the
  speck sat on the lip's edge against a dark background in the profile. That tuning is the part
  a click-to-track segmenter replaces.
- The frames in this turn are that take's own before and after (frame 7300 of the chapter, and
  eight close-ups across the scene).

## What a build needs

- **Following:** a segmenter that takes one press and follows the region through a video, run on
  the computer. A colour test only worked here because the speck was red on skin.
- **Local fill:** Telea or a similar fill from surrounding pixels, steadied against the previous
  frame so a moving fill does not flicker. Right for small spots on smooth surfaces.
- **Model fill:** an inpainting route that takes a picture or a video and a mask. No route in the
  manifest declares the `edit` task mode yet; the turn offers Model only where one does, priced
  before the press.
- **Output:** the next take on the Bench, same length, same sound, the source take untouched.

## Not drawn

- Fix a spot from a paused frame of the Cut, opening that take on the Bench at that frame.
- A spot Arke cannot follow at all.
- Model, priced, on a take.
