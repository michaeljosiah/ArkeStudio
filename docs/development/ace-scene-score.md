# ACE Music in the Cut

## Score a video

Use the desktop app with [automatic startup](#automatic-startup) or a
[manually started service](#use-the-local-model). The first generation
request creates a production Bench session and raises the world's minimum schema to **191**.
Use a copy of a world if you still need to open it with an earlier Studio build.

1. Open a video production and enter the **Cut**. Put picture on the timeline for playback.
   In **Library → Score**, select a scene or choose a custom range of up to 120 seconds.
   The default range follows the scene's placed shots. For unplaced shots check the planned
   length and the playhead position. A saved batch reopens with its previous timing.
2. Review the instrumental brief and edit it as needed. A direction for silence leaves it
   empty. Choose one to three takes and the first seed. Expand **ACE Music V1 Flash** to
   change the local port. Studio sends the brief and generation settings to ACE on loopback.
   ACE keeps both in its own library. No paid provider is involved.
3. Choose **Generate in background** and keep editing. Leave Studio open.
   Jobs appear in Activity. Studio allows up to 15 minutes for the model to warm up.
   The takes run one at a time, advancing the seed. Cancel an active job from the take list.
   If submission cannot be confirmed, check the ACE library before trying again.
4. Return to **Score → Takes**. Switch batches or recordings and use **Full recording** to
   listen solo. Adjust the starting point within a take and the music level. Choose
   **Audition with Cut** to hear the fitted phrase with the picture and existing mix.
   The monitor includes fades and follows the Cut's speech ducking setting. A short take
   ends early. Auditioning leaves the timeline, export and undo history unchanged.
   When you reopen a batch on this device, Score remembers the last selected take and
   each take's starting point and level. If you haven't adjusted a take here, Score uses
   the Music clip for that recording at the same start frame when available.
5. **Add to timeline** files the selected source in the production and places the phrase on
   a free Music track. Studio avoids overlapping clips and volume rides to preserve the
   auditioned level. One Undo removes that edit.
   The kept source remains available. If the Cut changed during filing, check timing and
   add again. To generate alternatives, choose **Generate** or **Reuse this brief**.

Generation targets the selected length plus four seconds of trim room, with a minimum of
ten seconds. Actual duration varies. Recordings are 48 kHz stereo WAV. Use **Full recording**
when the range lies outside the picture. Existing takes and placed clips play from the
world without loading ACE.

## Automatic startup

On Windows x64, open **Settings → AI models → On this machine → Music**. Choose a trusted
local ACE Music V1 Flash v0.1.2 installation. Studio uses an existing staged INT8 setup.
Check the [model terms and installation instructions](#use-the-local-model) before obtaining
the files. The chosen folder contains executable code and must be writable by the owner.
Studio checks the CLI digest and expects the following files.

- `cli/acemusic.exe` and `runtime/<v0.1.2 runtime hash>/venv/Scripts/python.exe`
- `models/lm-int8/model.safetensors` and `models/lm-int8/tokenizer.json`
- `models/dit/weights.safetensors` and `models/decoder/weights.safetensors`

The desktop stores the selection in `ace-music.json` under the Studio application root.
For a preconfigured launcher, set `ARKE_ACE_MUSIC_HOME` to that folder. An explicit selection
or **Use manual service** takes precedence. The location stays on this computer.

**Starts on demand** means Studio has checked the installation. Generating a take reserves
the shared GPU and launches ACE on loopback. Studio waits for readiness before sending the
brief. It keeps the worker available for three seconds between takes, then stops it and
checks that it exited. A different local engine needing the GPU skips this delay. Studio
also stops its worker on exit. A service already running on the chosen port belongs to its
operator and stays running. ACE keeps a separate library in `songs` under the installation.

For startup or release problems open **Settings → Providers → Engines you run → ACE Music**.
Check **Open engine log** and use **Retry GPU release** if Studio could not confirm exit.
Treat engine logs as private. If a recovered session pauses, correct the setup and resume
its queue to check the existing session.

On a 10 GB RTX 3080, one managed run took 264 seconds to warm up and produced a 12-second
stereo recording. The worker exited and the port closed after the job. Allow several minutes
for subsequent cold starts even when the weights are already installed.

## Standalone prototype

This developer prototype reads one Arke scene and auditions instrumental music to picture.
It has no open world, dispatch queue, paid fallback or timeline write. The trial explores
SPEC-051 R-28a. Studio's separate generation and placement approvals remain in place.

### Open it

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

### Try a scene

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

For manual operation enter the indicated local port in Studio or the prototype. Only the ACE loopback range 23765–23784 is
accepted. The [service](https://github.com/ACE-Music/ACE-Music-V1-Flash/blob/v0.1.2/docs/API.md)
does not require a login. Keep it private and run it only on a trusted machine. Identity is
a compatibility check. The request includes the displayed caption, empty lyrics, duration,
seed and serial generation settings. ACE retains songs and prompts in its own library.
Stop the service you started with `acemusic service stop` to release GPU memory before
rendering more video. An uncertain submission should be checked in the library before retry.

## First standalone run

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
