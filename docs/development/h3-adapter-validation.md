# H3 adapter acceptance — 25 September 2026

The catalogue owner reviewed the ten completed neutral geometry videos, accepted their outputs,
and explicitly approved all fourteen pinned adapters while waiving further GPU runs. This is
recorded as **owner-approved**, not as fourteen passed GPU tests. The approval applies only to
`comfyui-h3-video` (864×480, 24 fps) at adapter strength **1**. Other recipe pairings remain
unverified. On 30 September 2026 the owner widened the approval to strengths 0.2–1 and approved
two bundles for experiment (see the [library guide](h3-adapters.md#bundles)); only strength 1 was
exercised here, and the all-fourteen bundle at 1 each produced a washed-out, unusable video.

The [machine-readable evidence](h3-adapter-validation.json) records exact release/weight hashes,
generated-output hashes, timings and available memory samples. Tests used seed 9123 and requested
five seconds of a red cube and blue sphere moving on a tabletop. No further generations or
no-adapter speed comparison were run after the owner's stop instruction.

| Outcome | Adapters |
|---|---|
| Generated; outputs accepted by owner | HMBreastsV2; HMBreasts_085e0750_e40; HMCumshot_V1.0; HMCumshot_V2; HMInnie_v1_e50; HMMisDogV2; HMNSFW_AIO_V2; HMPenis_v2_e35; Vagina_minimax-h3_epoch20; hmmasturbation_v2 |
| Blocked before generation by free-VRAM admission | HMNSFW-AIO-V2.5; HMSquirtV0.1 |
| Not run | hmpussy_v6_epoch30; vagassist_e40 |

The engine was ComfyUI 0.33.1 at commit `72865f4f27eaf5396f8f36370e0a2be3a9a090ee`,
with custom nodes disabled, PyTorch 2.12.1+cu130, an RTX 3080 10 GB and 32 GB system RAM.
All fourteen weight downloads matched the pinned sizes and SHA-256 hashes. Direct CUDA component
patch probes passed against both base headers. Separate optional bypass probes produced non-finite
outputs for the two LoKR artifacts (HMCumshot_V2 and hmpussy_v6_epoch30); that is not the default
weight-patching path, and HMCumshot_V2 subsequently completed a full generation.

The first video was recovered after its runner stopped recording; its continuous memory samples
are unavailable. The final video was collected after stopping the batch launcher, so its memory
samples are incomplete. Other memory minima are periodically sampled, not instantaneous peaks.
This record does not establish cancellation coverage, a usable strength range, higher-resolution
performance, reference-video compatibility or superiority over base H3. Owner acceptance waives
further testing for the stated catalogue scope; it does not fabricate those measurements.

On 2026-12-18 the owner also accepted the two second-intake members of the Motion 4 + detail
bundle, HMNSFW_V4 (0.6–1, 0.8 recommended) and HMPussyV2 (0.2–0.45, 0.3 recommended), for
`comfyui-h3-video`. The evidence is one 10-second 864×480 take of the whole bundle at
0.3 / 0.3 / 0.3 / 0.8 with three reference pictures, generated on the same RTX 3080 and judged by
the owner against Motion + anatomy on the same prompt. It is the bundle that was accepted, not each
file alone, and 768p was not run.

Owner-approved pairings retain the base recipe's hardware and engine guards. Adult-mode
acknowledgement, exact-byte checks, installation state, the user's Disable and Remove, and
revocation remain independent. The compliance assessment that once also gated them was removed
at the owner's direction on 2026-09-30; with adult content on, an owner-approved pairing is
installable and dispatchable.

The local review gallery is `.dev/h3-adapter-validation/review/index.html`; its media and raw
reports are local artifacts, not repository contents. The checked-in hashes identify the outputs
the owner accepted without publishing the videos or local machine paths.
