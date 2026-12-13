# Scene score audition

This developer prototype reads one Arke scene and auditions instrumental music to picture.
It has no open world, dispatch queue, paid fallback or timeline write. The trial explores
SPEC-051 R-28a. Studio's separate generation and placement approvals remain in place.

## Open it

With the [development dependencies](../../CONTRIBUTING.md#getting-set-up) installed, run

```sh
npx --no-install electron scripts/ace-scene-score/main.mjs
```

The window starts with the Saltlight board, its scene clock and three original synthesised
examples. Play and switch takes to compare them from the same point. The examples exercise
playback only. You can also build an offline review page with
`node scripts/ace-scene-score/build.mjs`. Open `.dev/ace-scene-score/index.html` in a browser
for examples, video and WAV import, comparison and export. Local generation needs the Electron
window. The page makes no HTTP requests.

## Try a scene

1. **Open scene** reads a production's `scenes/*.json` file in memory. It accepts legacy and
   graph scenes. **Add video** attaches a rendered clip, or opens a video by itself from the
   sample screen. The clip's actual duration wins. Use clips up to two minutes.
2. Review **Brief**. The starting text uses the Score music direction, tone, beat changes and
   presence of speech. Explicit silence leaves it blank. For video alone, write the direction
   in the box. The trial does not infer mood or speech by analysing the video.
3. Use **Add WAV** for local 48 kHz stereo PCM, or **Generate locally** with ACE running.
   Generation defaults to one take. Choose up to three seeds per click, rendered one at a time.
   The target includes four extra seconds rounded up, with a ten-second minimum. The model
   can end early. A short take is marked and falls silent when it ends. The trial keeps up
   to six takes in memory.
4. If a recording is longer than the cut, use **Start within take** to audition a later
   phrase. Each take keeps its own start. Attaching a longer video moves the start back
   when needed to cover the new cut. Switch takes during playback and adjust level.
   Compare with music muted. Amber marks
   show estimated speech on the planned shot clock. The preview uses Studio's speech-first
   envelope when enabled. It disables these estimates when picture duration differs by
   125 ms or more. Equal durations cannot verify the same edit. Listen to the result.
5. **Save cue WAV** saves the selected 48 kHz stereo PCM16 take with a trim and fades,
   without preview level or ducking. **Save cue notes** records source and fitted durations,
   preview settings and, for ACE, the caption, seed, session, runtime details and elapsed
   time. Save before changing scene or closing. Import the WAV into the Cut and give it
   the Music role. Recheck level and placement against the final dialogue.

## Use the local model

Read the [ACE Music model terms](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE)
before obtaining the weights. This trial supplies neither runtime nor weights. Follow the
[ACE Music](https://acemusic.ai) [v0.1.2 installation instructions](https://github.com/ACE-Music/ACE-Music-V1-Flash/blob/v0.1.2/docs/INSTALL.md)
in a separate folder with room for the Python environment, caches and models.

```sh
acemusic hardware --json
acemusic download --dry-run --json
acemusic service start --staged
acemusic ps
```

Enter the indicated local port in the window. Only the ACE loopback range 23765–23784 is
accepted. The [service](https://github.com/ACE-Music/ACE-Music-V1-Flash/blob/v0.1.2/docs/API.md)
does not require a login. Keep it private and run it only on a trusted machine. Identity is
a compatibility check. The request includes the displayed caption, empty lyrics, duration,
seed and serial generation settings. ACE retains songs and prompts in its own library.
Stop the service you started with `acemusic service stop` to release GPU memory before
rendering more video. An uncertain submission should be checked in the library before retry.

## First local run

On Windows 11 with a 10 GB RTX 3080, ACE v0.1.2 with INT8 and `--staged`
took 463 seconds to warm up on first launch, including compilation. If the window reports
warmup, it has sent no brief. Wait for the service to report ready and try again.
The first Saltlight take (seed 42) took 125 seconds after warmup for 24 seconds of audio
fitted to a 19.5-second scene. About 67 seconds went to reloading the language model.
Staged mode swaps workers on each request. Budget for that delay even on a warm service.
These are observations from one machine. The original and fitted durations can differ.

In staged mode the service can report empty language model fields after unloading a worker.
The trial then reads the applied launch settings and model load status for the cue notes.
It keeps the audio even if those diagnostics are unavailable.

## Qualification

Compare three seeds per scene, keeping the brief fixed. Record actual duration, elapsed
time and observed GPU usage. Listen for unwanted singing, hiss, repetition, speech masking
and abrupt endings in the chosen picture edit. Check a recurring theme by ear across
scenes. A reused seed alone does not establish continuity.

| Scene | Target | Listening question |
|---|---:|---|
| Conversation | 30 s | Can every word still be heard? |
| Discovery | 45 s | Does tension build without giving the reveal away? |
| Action | 60 s | Does the pulse fit the cutting rhythm? |
| Landscape | 90 s | Does the texture stay interesting across a long hold? |
| Returning character | 60 s | Is the theme recognisable in a new arrangement? |
| Closing sequence | 120 s | Does the last phrase resolve before the cut? |

The [focused checks](testing.md#visual-and-smoke-checks) use simulated service responses.
Sound quality and inference speed require a separate run with real weights.
