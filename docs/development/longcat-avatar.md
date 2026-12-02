# LongCat Avatar 1.6

In **Settings → AI models → On this machine → Video**, select LongCat Avatar to set up
the ComfyUI runtime and weights. In the
Video Bench choose **Local · LongCat Avatar 1.6**. Use the Reference lane to attach one portrait
and one WAV or MP3 recording. Under **Acting direction**, describe what the performer does.
For example, “She reads warmly, lifts her gaze from the book during a pause, then settles back
into the reading. The camera stays still.”

The prompt conditions the full take. The recording provides the words, pace, pauses and
soundtrack. Gaze and expression are approximate and a cue may land at a different word.
The graph continues across segments until the recording ends. Arke's standalone audio input
limit is 15 MB. The preset outputs 832 × 480 landscape video at 25 fps, rounding the final
video frame up to cover the last audio sample. The Bench records the source duration.

## Runtime and weights

Use a local NVIDIA engine running ComfyUI 0.44.0 or later. Arke ships the Python node and
exposes it to engines it launches. For an independently running loopback engine, copy
`ArkeLongCatAvatar` from the installed app's `resources/longcat-nodes/` (or the [source
directory](../../vendor/comfyui/longcat-nodes/ArkeLongCatAvatar/)) into the engine's
`custom_nodes/`, restart it, and map its sibling `models/` folder in Arke. Use one copy
of the LongCat extension in the engine. The recipe checks the node's runtime files and
all six weight hashes before dispatch. The weights download totals 20.03 GB. The W4A8
diffusion checkpoint, DMD and OPSD adapters, Whisper encoder, UMT5 encoder and Wan VAE
use the filenames and subdirectories in the [recipe](../../packages/providers/src/comfyui/longcat-avatar-recipe.ts).

The model comes from Meituan. The local preset uses the W4A8 conversion and the community
ComfyUI node at `31fbd2209aeaa4c81534a23266f635832336d211`. Arke timestamps the audio
input to the AAC encoder at sample zero so the MP4 can account for encoder priming.
[Upstream model](https://github.com/meituan-longcat/LongCat-Video) ·
[ComfyUI port](https://github.com/PedroMarinhoDev/ComfyUI-LongCat-Avatar/tree/31fbd2209aeaa4c81534a23266f635832336d211)

## RTX 3080 qualification

The November 2026 evaluation used an RTX 3080 with 10 GiB VRAM and 32 GB system RAM,
ComfyUI 0.44.0, seed 42, W4A8, eight distilled steps per segment, 832 × 480 and a
25 fps output. The tests used one portrait and one spoken recording each.

| Recording | Segments | Render time | Peak VRAM | Lowest free RAM |
| --- | ---: | ---: | ---: | ---: |
| 10.00 s dialogue | 3 | 20 min 5 s | 9,826 MiB | 53 MiB |
| 19.68 s book reading | 6 | 34 min 57 s | 9,837 MiB | 548 MiB |

After aligning the source soundtrack, the ten-second mouth-motion measurements led the audio
by roughly one to two frames. In the longer reading only two of five boundaries had enough
mouth activity for a useful correlation. Those runs establish multi-segment speech on the
3080. Longer readings and exact cue timing remain unmeasured.

On 2 December 2026 the Arke provider rendered and fetched a 4.80 s excerpt of the reading
in 12 min 12 s. The test used the bundled node, the recipe's verified six weights, the
0.44.0 engine in its default memory mode and a quiet RTX 3080. It started with 13,177 MiB
of RAM free and 2,821 MiB of VRAM occupied. Peak VRAM was 9,813 MiB and free RAM briefly
fell to 7 MiB. The H.264 stream has 120 frames at 25 fps. The stereo AAC stream starts at
zero and has the same 4.80 s duration. Cross-correlation against the original 44.1 kHz
recording peaked at zero samples (r = 0.9993). Frames before and after the segment boundary
showed the same speaker and booth. She glanced at the book and looked up as directed.
Soundtrack alignment measures the audio transport. Visual lip timing still varies by phrase.

Recipe v1 template digest `3ec36e2aa9334a4810944502b05a65ad732606498c7c2e3706d11de744859875`.
Dependency digest `f429d37d0f2230beefc2520d35e361f7c52013c15857bdf8e8761c9e2ddeb9fb`.

Recipe v2 counts frames from the original audio samples for both segment selection and
encoding. The 3.73 s regression recording contains 164,493 samples per channel at 44.1 kHz.
The Arke provider rendered it in 9 min 56 s using two segments. The MP4 has 94 video frames
(3.76 s), a 3.73 s stereo soundtrack and zero measured audio offset. The last 10 ms matched
the source (r = 0.9992). Peak VRAM was 9,900 MiB and minimum free RAM was 671 MiB.
An exact 3.72 s input fits in one 93-frame segment. The v2 dependency digest is
`808a3c8e269d0f4f55fb8d7cb30d5227cdbe9116263b719497effd655ef2293d`.
To check the adjacent sample on each side of four segment boundaries at four audio rates,
run `python packages/providers/scripts/check-longcat-timing.py <ComfyUI-directory>`
with the engine's interpreter. This check runs on the CPU.
