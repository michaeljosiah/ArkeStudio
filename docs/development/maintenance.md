# Generated files, assets and delivery

## Extension SDK

The release input is `packages/extension-sdk`. Run `npm test -w @arke-studio/extension-sdk`
from the root. This packages the SDK, installs it outside the repository, checks the
public TypeScript declaration, compares two builds and installs the result in a clean
Studio profile. The temporary install needs access to npm for the declared dependencies.
The CLI itself works offline.

For each candidate, run the [extension checks](testing.md) on Windows and Linux.
Compare the archive digests from the outside project against the previous report.
For a deliberate template change, inspect the generated manifest, rerun the consumer
on both platforms and retain the new hashes alongside the release revision.
For unexplained differences, compare the archive entries, line endings, Node and
compression versions. Rebuild twice from clean inputs before replacing any baseline.
Record the SDK tarball digest separately from archive hashes. Include the
[qualification checklist](../extensions/qualification.md) with the candidate.

Use the [Windows smoke steps](testing.md#packaged-extension-checks) and the
[candidate report](../extensions/qualification-0.5.184.md) as a template.
For each row record the date, OS, build commit, SDK and API, input hashes, command,
expected and observed outcome, skipped checks and a link to the run or issue.
For a failure, include the smallest synthetic fixture, reproduction steps and
the last good build. Rebuild the samples from the matching SDK test before
updating the [support table](../extensions/README.md#what-works-in-this-build).
Keep previous reports intact. Add separate rows for each new execution target,
UI surface and distribution channel as they ship.

Run `npm pack -w @arke-studio/extension-sdk` to produce the distributable tarball.
Prepack builds the two entry points and copies the editor schema and Fantasy toolkit
from `docs/extensions`. Check the archive inventory and publish its SHA-256 alongside
the tested Studio and SDK versions when releasing it. Update the SDK version and
compatibility notes for a new release. Keep breaking changes for a new API major.

Runtime staging retries transient rename locks for up to 30 seconds, starting at 250 ms and
doubling to a 2-second cap. Exhaustion reports the attempt and elapsed time while retaining
the filesystem error code. OpenCode's version probe runs on the verified extracted copy before
it is copied into the stage, so the directory being swapped has not executed a binary (#1227).
Run `node --test apps/desktop/test/runtime-support.test.mjs` for the retry and staging checks.

OpenCode v2 is standardised on stable **2.2.5**. Only that release passes discovery and
authenticated `/api/info` readiness; older v2 builds have no compatibility path. Update
`OPENCODE2_PINNED_VERSION` in adapter discovery together with the version, archive hash and
licence source in `apps/desktop/runtime-sources.json`, and rerun the real-binary checks in
[testing](testing.md#writing-engines-and-model-control) before moving the pin. A new release can
add engine tools that confined agents get unasked, because the engine allows any action no rule
names: `v2-engine-defaults-protocol.test.ts` pins the exact list, so read what it reports rather
than adding the new name to the expected list. Stable v2 uses
`@opencode/cli-windows-x64` and extracts `package/bin/opencode.exe`; staging renames it to
`opencode2.exe` to preserve Studio's installed paths. PATH discovery checks both command names
and accepts only the pinned v2 release. OpenCode v1 has no adapter, fallback or launch override.
Private Studio writer qualification also embeds the verified executable size/hash in coordinator
`harness/private-writer-pin.json`, tied to that source archive and architecture. After verifying
the new archive against `runtime-sources.json`, stream/hash its exact executable member and
update this pin with the version change. `prepare-opencode2.mjs` refuses incoherent pins or
mismatched extracted bytes before its version probe/stage. A staged runtime's own manifest does
not supply this expected digest. Repeat content-reader and actual bundled private-writer checks;
the content check alone does not qualify the full managed stack or activate Studio model calls.
Managed Ollama's private provider additionally pins every runtime file in coordinator
`local-ai/ollama-private-pin-x64.json`. With the catalogue's exact archive available locally,
`node --import tsx scripts/update-ollama-private-pin.mjs <archive.zip>` verifies its archive
digest and streams its fixed members to compare the committed pin. Add `--write` only when
intentionally updating that pin. It neither downloads, extracts nor executes runtime code.
Repeat actual managed readiness/content/cleanup and private bridge checks after changing it.
`scripts/qualify-studio-local.mjs` repeats live local-model, private-profile and restart checks
using these pins and independently copied existing weights in an owned test directory. It
downloads nothing, refuses unowned existing directories and leaves test data for review. See
the exact invocation and evidence limits in [testing](testing.md#writing-engines-and-model-control).
`scripts/qualify-studio-host.mjs` reuses that owned directory to verify the full authenticated
conversation/delegation/history/restart path through normal Coordinator services and launcher
controls. Both commands require explicit input paths and perform no downloads or repairs.
OpenCode remains the bundled default while the
Arke replacement in [issue #1698](https://github.com/michaeljosiah/ArkeStudio/issues/1698) is deferred.

Commands below run from the repository root unless stated otherwise. Read the script before running a generator: regeneration can fetch remote data or change many files and is not part of ordinary documentation validation.

| Output or asset | Owner / source | Maintenance route |
|---|---|---|
| `packages/providers/src/fal-catalogue.generated.ts` | `packages/providers/scripts/sync-fal-catalogue.mjs`; public FAL catalogue plus script-curated capabilities | `node packages/providers/scripts/sync-fal-catalogue.mjs`; review prices, route IDs and curated constraints, then run provider checks. Do not hand-edit generated output. The weekly **FAL catalogue** workflow (`.github/workflows/fal-catalogue.yml`) runs the sync and fails, with the diff, when its output differs from what ships; it never commits. |
| Shipped model manifest | `packages/providers/src/manifest-data.ts` and generated catalogue | Change the appropriate source; follow registry/provider consumers and tests. |
| Ming source, wheels and checkpoints | Coordinator `local-ai/ming-assets.json`; `scripts/update-ming-assets.mjs` | Edit explicit revisions/package versions, run `node scripts/update-ming-assets.mjs`, review every URL/hash/size and repeat managed-runtime qualification. No Torch/CUDA wheels belong in this overlay. Inference extracts original archives privately; setup never changes ComfyUI packages. |
| Krea 2 custom node | `vendor/comfyui/ComfyUI-ConditioningKrea2Rebalance/manifest.json` pins the upstream commit and every redistributed file | Keep source, licence and hashes together; update the recipe pin when upgrading. Install with `scripts/install-comfyui-krea2.mjs`; see [Krea 2](krea2.md). |
| LongCat Avatar custom node | `vendor/comfyui/longcat-nodes/ArkeLongCatAvatar/` contains the Python source, licences and provenance | Preserve the audio timestamp change, recompute the recipe's content digest, and repeat the [recorded-dialogue test](longcat-avatar.md) when upgrading. |
| Story download | coordinator `src/world/story-download.ts`, `src/world/undersong-release.ts`, `scripts/package-story-world.mts` | Explicit release download with pinned size/hash and isolated installation. Full media is a GitHub release asset, never an installer resource. See [story releases](story-releases.md). |
| Test world | `fixtures/worlds/the-undersong`, coordinator `src/world/sample-world.ts` | Lightweight test/dev fixture only. Do not replace it with the full downloadable story. |
| Client/desktop build output | Client Vite config; `apps/desktop/scripts/build.mjs` | `npm run build`; edit source, not dist output. Desktop build also builds the client. |
| PNG worker | Coordinator `references/png-worker.ts`; desktop and engine build scripts | Keep the adjacent `png-worker.mjs` in both bundles and outside desktop asar. The afterPack check verifies its bytes. Run coordinator `test/references/png-runner.test.ts` and desktop `test/packaged-runtimes.test.mjs`. |
| Story PDF renderer and fonts | Coordinator `src/publications/story-pdf*.ts`, `src/publications/fonts/`, `licenses/story-pdf/`; desktop build script | Pin PDFKit/fontkit/PDF.js and font hashes together. A changed engine/font/layout requires a new PDF compiler identity. Build copies the worker/fonts and retains license notices; verify with `node apps/desktop/scripts/smoke-story-pdf.mjs` and the license gate. Never substitute system fonts. |
| Startup film and poster | Client `public/launch-creation.mp4` and `launch-creation.webp`; owner-approved 2026-10-03 creation film, take `195901` | Replace the film in place with silent H.264 MP4 using faststart, and regenerate the WebP poster from its opening frame. The initial 854×480 source is retained pending upscale. Run client build and the launch layout smoke check. |
| Browser and home-screen icons | `apps/desktop/assets/arke-studio.ico` is the existing desktop mark; `scripts/generate-web-icons.cjs` exports client `public/favicon.ico` and `public/icons/*.png` | `npx --no-install electron scripts/generate-web-icons.cjs` (requires a desktop display). Inspect the generated icons and the remote install smoke check when changing the mark. |
| Native SQLite | Desktop `scripts/rebuild-native.mjs` and package aliases | `npm run rebuild:native --workspace @arke-studio/desktop`; preserve host-Node versus Electron ABI separation. |
| Bundled local runtimes | Desktop `scripts/prepare-runtimes.mjs`, runtime source/support helpers and build resources | `npm run prepare:runtimes:x64 --workspace @arke-studio/desktop` or `prepare:runtimes:arm64`; check matching runtime tests and licence verification. |
| Managed Pipecat speech | Desktop `scripts/prepare-speech.mjs`, `speech-runtime-sources.json`; voice `runtime/` | `npm run prepare:speech --workspace @arke-studio/desktop -- --work D:/ArkeSpeechBuild/managed`. Requires .NET 10, CMake and MSVC build tools, builds CPU-only native libraries and stages private Python plus complete notices/source. Read the runtime README before changing native/wheel pins; never stage the development PyAV environment. Windows x64 only. |
| OpenCode runtime | Desktop `scripts/prepare-opencode2.mjs` | `npm run prepare:opencode2 --workspace @arke-studio/desktop` defaults to x64; inspect script arguments for other targets. |
| Release cards | `docs/releases/<tag>/notes.md` with its picture, `scripts/release-notes.mjs`, `release.yml` | Every tag needs a card; the workflow refuses one without it and publishes the release's title and body from it. The application bundles the newest eight for What's new. See [the contributing guide](../../CONTRIBUTING.md#cutting-a-release). |
| Windows packaging | Desktop package scripts, `.github/workflows/package.yml`, `release.yml` | `npm run package --workspace @arke-studio/desktop` prepares runtimes, verifies licences, builds and packages with publish disabled. This is larger than a build check. |
| Microsoft Store packaging preview | Desktop `scripts/package-store.mjs`, `electron-builder.store.yml`, `.github/workflows/package-store.yml` | [Store packaging and qualification](store-packaging.md): deliberately separate x64 AppX, no public upload, release or signing. |
| Licence inventory | `THIRD-PARTY-NOTICES.md`, `licenses/`, desktop `scripts/verify-licenses.mjs` | `npm run verify:licenses --workspace @arke-studio/desktop`; packaging additionally requires prepared-runtime checks. |
| Design references | `design-system/`, client theme/components | Prototype HTML is a design input, not a shipped client bundle. Keep implemented UI and intended design distinctions explicit. |
| Private publishing review | `design-system/build-publish-review.mjs` → `publish-private-review.html` | Approved turn 224, extracted from the design master. Run `node design-system/build-publish-review.mjs` after editing the turn; `--check` verifies the focused review is current and runs in `npm run lint`. |

`.dev/` contains local development state and private session handoffs. It must remain gitignored and unavailable through Vite serving. Do not use it as documentation evidence that exposes tokens or world content. For temporary cleanup use the existing `clean:temp` script; for branch/worktree cleanup follow [CLAUDE.md](../../CLAUDE.md#never-hand-roll-branch-or-worktree-deletion).
