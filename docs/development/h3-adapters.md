# Local H3 adapter library

Issue #1248 adds the catalogue and control boundary from SPEC-021 and SPEC-033.
Settings → Content & safety owns the device's explicit adult-content acknowledgement.
Its three required choices default to off. Enabling access reveals the catalogue and makes its
releases installable; it installs no weights by itself. The setting is stored outside worlds.

## Current status

The inventory covers **19 safetensors artifacts (6,549,083,376 bytes)** in
`Hearmeman/minimax-h3-loras`. Fourteen came from the first intake at
`de4c3bc6122e68b88407c03dfecf521c803f098d`; five came from `4ef8eece967323967eae096e17c916299e3d1fcb`
(2026-12-14): HMNSFW V4 and V3 (Extreme Realism), HMCumshot V4 and V3, and HMPussy V2. The publisher
removed HMMisDogV2 in that revision; it stays pinned as `withdrawn`, so saved takes still resolve
but it cannot be installed or chosen. Each release carries a plain `label` ("Motion 4", "Detail B2"),
and the studio shows that, never the file name, outside the pack's file list (owner's direction,
2026-12-18). Settings shows the catalogue as one item, the Adult video pack, with its files behind
the info button.

**Untested pairings run, labelled "Untested"** (owner's direction, 2026-12-18). Only `incompatible`
refuses. An untested pairing keeps the base recipe's resource and version guards and invents no
floors; its strength range is the publisher's where the README gives one, else 0-2. Every
reference-video pairing is `incompatible`, for the failure below.

The fourteen first-intake files have **owner approval** for `comfyui-h3-video` at strength **0.2–1**. The approval was
first given at exactly 1; the owner widened it on 30 September 2026, because the publisher's own
guidance is a range (HMNSFW-AIO V2.5 at 0.5–0.9, V2 at 0.5 or below) and a pinned 1 made the
combination below unusable. Where the publisher states a starting strength, the pairing records it
as `recommendedStrength` and a new choice starts there; otherwise it starts at 1. Ten generated
neutral videos whose outputs the owner accepted; two were blocked by free GPU memory and two
were not run. Those outcomes remain distinct from complete GPU verification. On 30 September
2026 the owner also approved the three Motion + anatomy members for 768p (0.2–1, not yet run) so
768p could be tested; the other eleven 768p pairings and every reference-video pairing remain
unverified. See the [acceptance and evidence record](h3-adapter-validation.md).

H3 Video's reference route (design turn 179) uses the same 480p pairings and bundles, because it
is the same fl2va checkpoint with the same adapter slot. H3 Reference Video (ref2va) stays
blocked: its pairings are recorded as `incompatible`. On 2026-10-01 the Motion + anatomy bundle fused two bodies into one there. See
[Local H3 reference video](h3-reference-video.md).
Other Hearmeman repositories, H3's existing acceleration adapters and Gemma remain separate.

**There is no compliance assessment.** An earlier build gated every adapter on a verdict from a
host-supplied compliance agent. No host ever supplied one, so every row read "Awaiting compliance
assessment" and nothing could be installed or dispatched. The owner removed the gate on
2026-09-30. An adapter is usable once adult content is acknowledged, its exact bytes are
installed and its recipe pairing is verified or owner-approved. Withdrawn releases and the
user's own Disable and Remove still block.

## Sampling beside the adapters

Design turn 177 lets a person choose how H3 samples, separately from which adapters ride. The
480p and 768p FL2VA recipes declare three presets in their catalogue entry — **Fast** (the shipped
8 steps, turbo adapter at 1, shift 12), **Balanced** (10, 0.75, 9) and **Quality** (12, 0.5, 6,
the publisher-style setting the adapter tests ran against Fast) — and a bounded **Custom**. The
"speed adapter" is the turbo distillation LoRA in node 2, not one of the adapters above.

The choice is a device setting per recipe (AI models → the tile's `Sampling` line, or the chip
beside the adapter in Generate). Enqueue freezes the effective values into the job's params and
recipe identity beside the seed, so retries and recoveries repeat them and a take's "what was
sent" line names them. Fast sends the graph byte for byte as before, which is why the recipe
version did not move. The time beside each preset is measured from this machine's completed runs
and reads `—` until one finishes. Reference-video and the image recipes offer no sampling yet.

## Inventory and immutable identity

`node scripts/sync-hearmeman-adapters.mjs --check` compares the pinned publisher tree.
Use `--revision=<40-character-commit> --write` to stage a new revision for review. The script
follows pagination and records exact LFS SHA-256 digests and sizes. It downloads no weights,
grants no approval and changes no user settings. Review `hearmeman.generated.ts` before commit.

Release IDs include the full digest. Existing records/evidence survive refresh; missing files
remain as withdrawn releases. Explicit named publisher versions have stable family identities
and supersession links. Saved choices are never replaced. Decisions and removal tombstones are
keyed by digest, so renaming a file cannot evade them. The pinned README is the recorded license
source; its label is not a legal or compatibility approval.

## User decisions and persistence

The flushed, append-only `<appRoot>/adapters/decisions.jsonl` records full revisioned states:
acknowledgements, user decisions, removal tombstones and ownership receipts. Disable and Remove
write a `disabled` decision keyed by digest, revoke queued and active work, and block install and
dispatch; Remove also leaves a tombstone. Request fresh review clears both for that digest.
Renderer commands cannot submit verdicts, paths, URLs or nodes. A damaged journal fails closed
without being overwritten.

Journals written while the assessment existed still read, because a line that fails to parse
fails the whole journal closed. The decision schema therefore keeps `allowed`, `policyRevision`
and `expiresAt`. An old `allowed` row grants nothing and an expired one blocks nothing; an old
`disabled` or `removal-requested` row still blocks until the user requests a fresh review.

Remove can attempt to delete only owned, idle, unchanged files. Ownership
requires a successful verified setup transfer and matching filesystem identity, not discovery.
User files, active files and files outside the selected model folder are kept, with a reason.

## Setup and execution

Optional downloads use the existing setup service's disk checks, progress, resumable receipts
and SHA-256 verification. Files go to the selected local ComfyUI model folder at
`loras/arke/<sha256>.safetensors`. Existing files are reused without claiming ownership. A file
appearing at the destination during transfer is not overwritten. Generic Downloads controls
pass the same policy boundary; permission is rechecked before transfer and publication.

A selection extends a shipped H3 recipe only at its declared model slot. No selection returns
the original recipe unchanged. Combinations are refused unless they match a trusted experimental
bundle exactly. A verified
pairing requires evidence, bounded strength, engine versions and measured total/free RAM/VRAM.
An `owner-approved` pairing instead records the acceptance date, actual generation outcome,
evidence reference and bounded strength. It retains the base recipe's resource/version guards
without inventing measured adapter floors. This is a reviewed catalogue change, not a renderer
override. Generate labels it **Owner approved** and shows the selected pairing's coverage reason.
Effective recipes use the stricter floors. Admission checks permission, compatibility, locality,
memory and bytes; permission/bytes are checked again before submission and immediately before
`/prompt`. Changed frozen identities are refused rather than substituted.

Adapter identity uses the canonical `arke/<sha256>.safetensors` path. Before submission the
provider matches that exact path against the engine's advertised loader choices, allowing its
Windows or POSIX separator spelling. Missing or ambiguous choices are refused before upload;
the advertised spelling changes only the wire filename, not the frozen recipe identity.

Generate places the optional adapter selector immediately below the model selector. It appears
only for models with catalogue pairings, while preserving an unavailable saved choice so the
user can clear it deliberately. Choices are filtered to that model; unavailable entries show
their reason and cannot be selected. None keeps the base model alone.

Quotes, jobs, take records and re-runs preserve adapter IDs, hashes, order, strengths and effective
graph/dependency identity. Disabling access revokes queued/active adapter work through existing
cancellation and stops downloads. Bench previews are hidden; authenticated media serving checks
persisted provenance for Bench, production takes and generated artifacts. Accepted work/files
remain on disk. This is not a classifier for arbitrary imported media.

## Validation and promotion

Focused tests: contracts `test/adapters.test.ts`; providers `test/comfyui-adapters.test.ts`;
coordinator `test/local-ai/adapter-library.test.ts`, `adapter-media.test.ts`,
`test/setup/local-setup.test.ts`, `test/queue/dispatcher.test.ts`; client `test/adapters.test.tsx`
and `test/bench.test.tsx`. Run client tests from its package directory. After building, run
`node --import tsx apps/desktop/scripts/smoke-adapters.mjs` for acknowledgement/reload checks.

Promotion needs exact artifact/base/recipe/node/engine versions, a neutral input and seed,
decoded output, observed RAM/VRAM, strength bounds, reference transport where applicable, and
cancellation evidence for each pairing. Keep untested/incompatible pairings visible with a
reason. Windows packaged startup and Linux CI are separate from source-level unit tests.

### Bundles

Three presets sit under the H3 480p model, two under 768p. Each applies its pinned releases in catalogue order as a
chain of model-only loaders — one UI preset, not a merged weight file. Expand **View N adapters
and strengths** to see and tune the members; choose **None** to clear the whole bundle.

- **Motion + anatomy** — hmpussy_v6_epoch30 and HMBreastsV2 underneath, HMNSFW-AIO-V2.5 on top,
  starting at 0.5 / 0.4 / 0.8. This is the publisher's own recipe: "Pick one HMNSFW, one HMBreasts
  and one HMPussy stills file", anatomy (stills-trained) underneath and the video-trained action
  adapter on top. At 0.7 each the anatomy adapters distorted bodies; the owner locked in
  0.5 / 0.4 / 0.8 after a 480p take at those values (2026-09-30). Declared for 480p and, for
  testing, 768p.
- **All MiniMax adult adapters** — the fourteen first-intake files, starting at 1 each. Its frozen
  membership includes HMMisDogV2, now withdrawn, so the picker no longer offers it; a take saved
  with it still names it and can clear it. At nineteen releases, an all-current bundle would exceed
  the fourteen-adapter limit, so none replaces it.
- **Arke adult** (was Motion 4 + detail) — HMPussyV2, HMBreastsV2 and HMPenis underneath at 0.3 each, HMNSFW V4 on
  top at 0.8: the publisher's V4 recipe (README @ 4ef8eece), anatomy at 0.2–0.45 under V4 at
  0.6–1.0. The starting values are the middle of those ranges. **The default:** a video draft on
  H3 that has not chosen an adapter starts on it whenever adult content is on and every member is
  installed; None stays None. On 18 December 2026 the owner ran it against Motion + anatomy on the
  same explicit two-person take: Motion + anatomy drew the man's anatomy wrong and softened the
  picture, and this drew it right, sharper and with more movement. The owner accepted its members
  at 480p and made it the default. Declared for 480p and 768p; at 768p its V4 and HMPussyV2
  pairings are still untested and say so. It is Arke's one composite adult adapter, maintained by
  Arke: a better mix ships as a new bundle id under the same name and takes over the default, and
  the picker offers no other bundle. Motion + anatomy and All MiniMax adult adapters stay declared
  only so takes saved with them still resolve. Anyone building their own mix does it from the
  single adapters, which stay listed. At 1 each it washed H3 out
  to a flat grey-purple field on 30 September 2026 (frame colour spread ~3 on a 0–255 scale by
  mid-clip, against ~40–60 for real footage). It stays for experiments at lower strengths.

A bundle's members, their order and their hashes are frozen in the provider bundle catalogue;
missing members, a different order, additional adapters and other recipes are refused, and a
publisher refresh never silently changes membership. Its strengths are only the starting values:
each member can be tuned within its own pairing's range, which admission checks per member.

Every member must be installed and retain an eligible pairing, and adult mode must be on.
Disabling or removing any member blocks the whole combination; the host rechecks all members and
exact files before submission. No GPU jobs are started by selecting a bundle, and this change
does not resume the stopped GPU batch or the deferred speed comparison.

### Maintainer GPU checks

The following commands keep evidence and outputs outside git. The intake's optional `--download`
fetches only the pinned 14 artifacts into its report directory and verifies their sizes/hashes.
Without that flag it reads bounded tensor headers only; header inspection does not verify full
artifact bytes. Supply the actual engine and shared models directories for the machine.

```powershell
node --import tsx packages/providers/scripts/inspect-h3-adapters.ts D:/AI/ComfyUI/models .dev/h3-adapter-validation/headers --download
C:/path/to/ComfyUI/venv/Scripts/python.exe packages/providers/scripts/probe-h3-adapter-loader.py C:/path/to/ComfyUI .dev/h3-adapter-validation/headers
node --import tsx packages/providers/scripts/smoke-h3-adapters.ts C:/path/to/ComfyUI D:/AI/ComfyUI/models .dev/h3-adapter-validation/headers .dev/h3-adapter-validation/fl2va comfyui-h3-video 0
```

The loader probe checks all keys against both base headers and runs each distinct patch shape
on CUDA. It reports direct weight patching separately from the optional bypass implementation;
a bypass failure is not proof that the shipped weight-patching path fails. Neither proves a full
generation works. The smoke takes comma-separated zero-based inventory indices, or `all`, and a shipped
recipe ID. It requires an idle engine at localhost:8188 and preserves its base resource guards.
Each job has a 90-minute deadline and cancellation targets only that job. HTTP calls have a
30-second limit; interrupted polling reconciles the same prompt until the job deadline. Progress
reports are replaced atomically throughout the run, and an explicit rerun archives the prior
report. Reference-video uses a
synthetic colour reference; all prompts describe geometric objects. Inspect extracted frames and
audio before treating a generated report as success. Memory minima are sampled, not instrumented
instantaneous peaks, and a strength-one smoke establishes no broader usable strength range.

The smoke uses the real provider client with an explicitly injected maintainer candidate builder.
Production hosts retain `recipeWithAdapters`, which refuses incompatible pairings, runs untested
ones under the base recipe's guards, and permits explicitly recorded owner approvals only within
their declared scope. The candidate
builder shares the same catalogue-bound graph construction; the smoke's host guard verifies its
exact release/hash choice. It never edits the shipped catalogue, content acknowledgement or
decision journal. Candidate execution therefore creates evidence without first fabricating a
verified catalogue record.

Pinned base hashes are cached in the smoke's report directory against file identity, size and
mtime for repeated tests; remove `verified-files.json` to force rehashing. The smoke places a
verified test file under the engine's `models/loras/arke` (hard link where possible, exclusive copy
across volumes) and records whether it created it. Existing files are never overwritten. These
test files are not app-owned setup downloads and are retained for inspection/repeat runs.
