# Code map

This map says where code lives and where a change starts. Read this overview, up to
[Notes by area](#notes-by-area); then use the change table, the workflow traces and the area notes
for the code you are changing. The [developer index](README.md) lists the topic guides, and the
[testing guide](testing.md) says how to validate a change.

Use this map to locate a change, then follow imports and exact message/event names. Paths in tables are relative to the repository root; workflow paths use the package prefixes stated in the text. This is an ownership map, not a full file inventory.

## Repository layout

Extension API 1 (SPEC-068) starts in contracts `src/extension-manifest.ts`. Its
[format guide](../extensions/README.md) includes the generated schema and fixtures.
The [curated catalogue](../extensions/catalogue.md) uses contracts `src/extension-directory.ts`,
coordinator `src/extensions/directory.ts` and client `src/screens/extension-browser.tsx`.
The [review workflow](../extensions/publishing.md) uses `scripts/extension-review.mts` for intake,
`scripts/extension-catalogue.mts` for offline signing and client `src/lib/directory-filter.ts` for discovery.
Desktop `scripts/catalogue-pins.mjs` checks public keys before bundling. The offline signer
compares reviewed publisher identities with the trusted `catalogue/owners.json`.
Intake and signing both check the [solo maintainer’s decision](../extensions/publishing.md#run-the-catalogue-solo)
against the recorded source commit, pack repository and submission fingerprint.
`scripts/check-extension-catalogue.mts` shares signature and download checks with the
coordinator. `.github/workflows/extension-catalogue.yml` checks data proposals and live health.
`scripts/extension-gallery.mts` renders the verified list with `scripts/gallery/` assets
for the [static gallery preview](../extensions/catalogue.md#preview-the-web-gallery).
Desktop `src/extensions.ts` shares native installation review between local files and verified downloads.
Desktop `src/report-runner.ts` supervises the [report worker](../extensions/report-runtime.md)
in `src/report-worker.cjs`. The desktop build copies the trusted entry to `dist/bin`.
Desktop `src/selection-reports.ts` owns one-run confirmation and cancellation.
Coordinator `src/extensions/report.ts` resolves saved text from the captured store.
Client `src/screens/selection-reports.tsx` owns the chapter report menu and
clears the result on a change of selection. `src/lib/report-shortcut.ts`
keeps just the device shortcut preference.
For a whole-chapter run, `src/screens/production-dashboard.tsx` opens
`src/screens/chapter-reports.tsx`. The optional one-shot callback lives in
`src/lib/chapter-saved.ts` and accepts only the matching editor acknowledgement.
Coordinator `src/extensions/transfer.ts` stages streamed output and removes
interrupted partials on writable open. `src/extensions/pcm.ts` reads and
transforms bounded WAV blocks. `format-documents.ts` prepares draft imports and HTML reading copies. `file-formats.tsx` sends desktop requests to `extensions/formats.ts` via the trusted picker and approval dialog. See [file transfers](../extensions/transfers.md).

The [inspector gallery](../extensions/panels.md) uses `contracts/src/extension-panels.ts` for control validation, `client/src/screens/chapter-inspectors.tsx` for native rendering and `client/src/lib/inspector.ts` for profile and world overrides.

`contracts/src/extension-tools.ts` defines the read-only continuity check.
`coordinator/src/extensions/tools.ts` holds grants for each open world. The desktop Settings control in `screens/tool-access.tsx` uses `extensions/tool-access.ts` to confirm each assistant. World Chat
and paired sessions capture them when a lease starts. `world-chat/retrieval.ts`
checks access again before returning advice. See [tool leases](extensions.md#tool-leases).
Client `src/screens/editor-effect-library.tsx` resolves [pack presets](../extensions/effects.md)
through the same contracts `defaultEffectClip` factory as built-in effects.
Contracts `test/extension-manifest.test.ts` checks the published sample and schema against the reader.
For [pack models](../extensions/models.md), providers `src/pack-models.ts` projects the
descriptor. Coordinator `src/extensions/registry.ts` supplies installed rows to the served
manifest. Queue `src/queue/dispatcher.ts` freezes the model before journal append.
Providers `src/clients/fal.ts` sends the fixed profile payload.
For [local recipe packs](../extensions/recipes.md), contracts `src/extension-recipe.ts`
defines the supported graph. Providers `src/comfyui/recipes.ts` compiles it and coordinator
`src/extensions/recipe-admission.ts` checks the frozen selection before submission.
The [Image Jobs protocol](../extensions/image-jobs.md) uses contracts `src/extension-provider.ts`
and the fixed host client in providers `src/clients/image-jobs.ts`. Coordinator
`src/extensions/image-services.ts` owns scoped access and job recovery. Desktop
`src/extensions.ts` confirms the destination before reading a token.
Coordinator `src/extensions/archive.ts` verifies a bounded ZIP and reads the skill bodies.
`src/extensions/store.ts` owns local preview, install, rollback and removal (SPEC-068 R-5).
See `test/extensions/store.test.ts` for interrupted writes and conflicting updates.
The shared host in `application/studio-host.ts` supplies `extensions/registry.ts` to
desktop, development and standalone servers. `extensions.changed` folds into
`app.extensions` in contracts `client-state-events.ts` for both live clients and
reconnects. Coordinator `test/extensions/registry.test.ts` exercises this over an
authenticated socket (SPEC-068 R-6).
Client `screens/settings-extensions.tsx` shows this projection. Only the desktop
preload exposes the management command. Desktop `src/extensions.ts` handles
selection and confirmation through the main process (SPEC-068 R-7). See desktop
`test/extensions.test.ts` and `scripts/smoke-extensions.mjs`.
Client `components/skill-review.tsx` previews a desktop skill and sends one
reply-only choice. Coordinator `world-chat/run.ts` checks the selection and receipt.
`world-chat/lease.ts` and `world-chat/retrieval.ts` scope reads to that run.
See [the walkthrough](../extensions/skills.md) and `test/world-chat/run.test.ts`.
Coordinator `world/extension-data.ts` owns the optional portable file and fallback
projection. The registry matches exact releases. `world/commit.ts` applies the
reader boundary in the same commit. See [portable worlds](../extensions/portable-worlds.md)
and `test/world/extension-data.test.ts`.
[Local chapter review](../extensions/writing.md) pairs through `coordinator/src/harness/v2-launch.ts`.
`harness/writing-wire.ts` owns framing, `extensions/writing.ts` owns the single-use grant and
`client/src/screens/writing-bridge.tsx` presents pairing and ephemeral feedback.
[Listening workflows](../extensions/workflows.md) use `contracts/src/extension-workflows.ts`,
`coordinator/src/extensions/listening.ts` and `client/src/screens/listening-workflow.tsx`.
Checkpoints live in the app profile. Narration and export reuse the existing chapter commands.
[Custom sheets](../extensions/sheets.md) use `contracts/src/extension-sheets.ts` and
`coordinator/src/extensions/sheets.ts`. The proposal manager turns one typed draft into an owned write on approval.
The desktop form lives in `client/src/screens/custom-sheets.tsx`. World Chat uses the same proposal path.
For [world starters](../extensions/starters.md), desktop Settings calls
`extensions/starter.ts` in the coordinator. It uses native sheet serialization
and the proposal manager. See `test/extensions/starter.test.ts` and run the
desktop extension smoke check with `--starter`.
The [extension SDK](../../packages/extension-sdk/README.md) bundles the same
manifest reader and archive verifier. Its `src/index.ts` defines the public API,
`src/cli.ts` owns the commands and `test/packed.test.mjs` exercises the installed
tarball outside the workspace (SPEC-068 R-8).

The repository is an npm workspaces monorepo, `packages/*` and `apps/*`, shipped as an Electron
desktop app. Worlds are portable folders; the app presents and operates on them. Where new code
belongs, and which logic stays out of `coordinator.ts` and the client store, is set out in
[AGENTS.md](../../AGENTS.md#placement).

| Path | Responsibility |
|---|---|
| `packages/contracts` | Shared schemas, domain vocabulary and pure calculations, including the wire commands (`src/frames.ts`) and events (`src/events.ts`) |
| `packages/coordinator` | Application orchestration, world persistence, acceptance, jobs and spend, and the shared local host |
| `packages/client` | React routes, screens and UI state, rendering the coordinator's state |
| `packages/providers` | Provider protocols, capabilities and the model catalogue |
| `packages/adapter-opencode`, `adapter-codex`, `adapter-claude` | Writing harness protocols behind shared contracts |
| `packages/confined-tools` | The shared, harness-neutral file tools and world queries, and the pinned-root confinement they run under |
| `packages/voice` | Shared local speech client; `runtime/` holds the private Pipecat speech service and isolated acoustic timing helper |
| `packages/engine` | The embeddable engine's public entry points; the implementation lives in coordinator `src/application/` |
| `apps/desktop` | Platform composition, preload, native media tools and packaging |
| `scripts/` | Browser smoke checks, CI planning, qualification and export scripts |
| `design-system/` | The design master, its review builds and isolated design fixtures |
| `fixtures/` | Test and development seed data, not the downloadable story or an installer resource |
| `docs/development/` | Implementation entry points, test selection and maintenance |

## Package relationships

The client and coordinator share contracts. Providers, voice and the three writing adapters also consume contracts. Desktop composes coordinator and platform integrations. Coordinator's supported dev entry composes providers/voice too, so those package dependencies are intentional. Shared harness assembly imports concrete adapters in `packages/coordinator/src/harness/v2-launch.ts`; Coordinator itself consumes contracts. Check package.json and actual imports when changing dependencies.

```text
Desktop main ──constructs──> Coordinator ──operates──> world folders / jobs / ledger
      │                          │
      │ preload                  │ authenticated snapshots and events
      └──────────────> React client ──commands──> Coordinator

Desktop and dev composition ──> provider / harness / voice integrations
Client, coordinator and integrations ──> shared contracts
```

## Startup and lifecycle

Desktop, browser development and the standalone Node server each construct the Coordinator and
supply its integrations; they differ in what they supply.

**Desktop:** [main.ts](../../apps/desktop/src/main.ts) assembles filesystem access, secrets, provider transports, harness/voice supervisors and media tools, then constructs Coordinator and starts its transport. [preload.ts](../../apps/desktop/src/preload.ts) bridges the renderer to trusted startup information. Client [main.tsx](../../packages/client/src/main.tsx), App and store supply the UI. For capability handling and media authorization, read [the shared transport rules](../../CLAUDE.md#the-coordinator-session-is-authenticated-issue-825).

**Browser dev:** the coordinator workspace dev script runs `dev-preflight.ts` then [dev.ts](../../packages/coordinator/src/dev.ts). Dev seeds an empty `.dev/root` from fixtures (overridable by `ARKE_STUDIO_ROOT`), constructs FsWorldProvider and integrations, and writes a private transport handoff. Vite's [dev-session-plugin.ts](../../packages/client/dev-session-plugin.ts) verifies the saved handoff against authenticated `HEAD /session` (`X-Arke-Session`) on the live endpoint before printing the session link consumed by client `lib/dev-session.ts`. Client `lib/store.ts` preserves authentication refusal as `auth-refused`; the app-wide shell alert shows session recovery guidance rather than an offline-server message. Dev credentials use a per-run cipher; dev voice wiring is not identical to packaged Voxa. See [setup](../../CONTRIBUTING.md#getting-set-up) for ports and restart behavior.

The standalone Node server starts the same shared local host through coordinator
`src/node-studio-host.ts` and `src/server-cli.ts`; another Node host uses the engine package
(`packages/engine/src/index.ts` and `src/local.ts`). See
[Hosts, transport and remote access](#hosts-transport-and-remote-access) and
[Embeddable engine foundation](#embeddable-engine-foundation).

**Shutdown:** desktop `shutdownConfirmed()` and `before-quit`, or dev SIGINT/SIGTERM, call `Coordinator.stop()`. It closes admission, stops transport, awaits active handlers, cancels/disposes services, drains tracked work and the queue, stops supervisors and closes owned resources. Read the method for ordering before adding work; do not infer that closing a window safely drains everything. Startup failure also has a separate cleanup path in main.ts.

## State and persistence ownership

| State | Owner and change path |
|---|---|
| World files and versioned authored records | `world/store.ts`, `world/commit.ts`, domain operations and the proposal gate; consult [filesystem operations](../filesystem-operations.md) for each write |
| Export staging and cleanup | `world/store.ts` owns the lifetime of exports that work outside the write gate. `productions/package-writer.ts` and `takes/export.ts` use that lifetime through final publication and cleanup. |
| Jobs, spend, provider call records | `queue/journal.ts`, `spend/ledger.ts`, `providers/call-store.ts`; operational records with explicit flush/recovery rules |
| Server projection | `read-model.ts` folds full shared state; Coordinator supplies live-session data. `transport.ts` projects contracts `job-summary.ts` onto the wire and negotiates unchanged history retention; client `lib/store.ts` restores those arrays. `socket-writer.ts` bounds ordered delivery for Transport and the remote gateway. |
| Wire state | `transport.ts` authenticates and sends sequenced snapshots/events defined by contracts |
| Client projection/request state | `client/src/lib/store.ts` validates frames, folds domain events and holds request/transient state; inspect both reducers for shared-state changes |
| Derived UI and local interaction | `lib/selectors.ts` and component state; local panel state need not become a persisted fact |
| Search caches | `index-db/` projects filesystem data into rebuildable SQLite indexes; it is not the authored source of truth |

For persistence work read WorldStore → Committer → `world/atomic.ts` and the WriteQueue defined in `change-log.ts`, then `world/lock.ts`, scan/watcher reconciliation and the applicable domain writer. Follow ADR-002 for the bounded desktop ownership decision and SPEC-009 for journal crash guarantees. Authored proposals, direct production edits and operational records do not all share the same acceptance workflow.

## Entry points by package

Paths are relative to each package's `src/` unless stated otherwise.

The Windows release publisher in `.github/workflows/release.yml` calls `scripts/release-qualification.mjs` to verify the tagged commit’s CI, Engine package and Effects receipts. Its offline tests are in `scripts/release-qualification.test.mjs`.

- **contracts:** `frames.ts` (commands) and `events.ts` (events) define the wire; `job-summary.ts`
  is the job shape the transport projects onto it. For pending Topview takes it gives
  `editor-animatic-review.tsx` the ordered clip and shot IDs and approved frame ranges.
  The sealed request stays in the journal. Each domain has its own schema module, such as
  `world-chat.ts`, `timeline.ts`, `audiobook.ts` and `story-publication.ts`.
- **coordinator:** `coordinator.ts` is the Coordinator, including `stop()` and the command switch for
  domains not yet moved; `commands/router.ts` routes the moved ones to their modules under
  `commands/`. `transport.ts` authenticates sockets and sends snapshots and events;
  `read-model.ts` folds shared state.
  `world/` owns the store, commits and the world provider; `gate/` proposals and review;
  `queue/dispatcher.ts` job transitions; `harness/v2-launch.ts` the writing harness assembly.
  `application/` holds the services the engine package exposes and `studio-host.ts`
  (`createStudioHost`), which desktop and dev use; `studio-server.ts` is the shared local host and
  `dev.ts` the browser development entry.
- **client:** `main.tsx` and `App.tsx`; `screens/registry.ts` maps routes to screens; `lib/store.ts`
  and `lib/store/` hold the connection, the send helpers and event folding; `lib/selectors.ts`
  derives UI state; `components/` and `domain/connected.tsx` hold shared views. The Vite
  browser-development session is `dev-session-plugin.ts`, beside `src/`.
- **desktop:** `main.ts` assembles the platform services, constructs the Coordinator and starts its
  transport; `preload.ts` is the renderer bridge; `startup.ts` owns first paint and keeps the
  window until a confirmed quit; `transport-auth.ts` the session capability; `remote-access.ts`
  the gateway for remembered devices. The desktop smoke checks are in the package's `scripts/`.
- **providers:** `registry.ts`, `types.ts`, `manifest-data.ts` and the per-provider `clients/`.
- **writing adapters:** `adapter-opencode/src/v2/` is the pinned OpenCode v2 adapter and
  `adapter-codex/src/` the Codex app-server; the file tools they share are in `confined-tools/src/`.
- **voice:** `index.ts` is the Voxa client and `wav.ts` its audio conversion; `runtime/service.py`,
  beside `src/`, is the Python batch service.
- **engine:** `index.ts` and `local.ts`.

## Where a change starts

For an unfamiliar feature, search its visible label in client source, follow the store helper's message kind into contracts and the coordinator switch, then follow the domain operation. Search the emitted event back into the client store. Use nearby tests to discover fixtures and failure cases.

A command travels this path, and most features are a variation on it:

1. A screen calls a send helper in the client store.
2. Contracts `src/frames.ts` defines the command, and `src/events.ts` the event that answers it.
3. Coordinator `src/commands/router.ts` checks the command's declared world scope and hands it to its
   domain module under `src/commands/`; for a domain not yet moved there, the switch in
   `src/coordinator.ts` does. The domain operation does the work.
4. `transport.ts` sends the resulting events and snapshots over the authenticated socket, and the
   client store folds them.

| Kind of change | Start with |
|---|---|
| A screen or route | The "Route or screen" row of the change table, then the matching screen test |
| A command or event | The "Command/event" row; the [Accept an authored proposal](#accept-an-authored-proposal) trace follows one command from the screen to the commit and back |
| World files, history or outside edits | [State and persistence ownership](#state-and-persistence-ownership), the "World open or outside edits" and "Acceptance" rows, and the [world ownership](../../CLAUDE.md#world-ownership-checks-issue-827) and [journal flush](../../CLAUDE.md#journal-flush-boundaries-issue-826) rules |
| Generation, jobs and spend | The [Generate media and receive a take](#generate-media-and-receive-a-take) trace and the "Job execution/recovery" and "Provider/model" rows |
| The Cut, a timeline or an effect | The [Edit a production timeline](#edit-a-production-timeline) trace, the "Cut screen and editor panels" and "Timeline/playback" rows, and [Production, Cut and effects](#production-cut-and-effects) |
| A chapter | The [Edit or draft a chapter](#edit-or-draft-a-chapter) trace and the "Chapter workspace (story)" row |
| World Chat or Production Chat | The "Writing/chat", "What Arke is told it can prepare" and "What conversation can actually reach" rows |
| A layout below desktop width | The matching "below desktop width" or "on touch" row, and [Phone, Fold and touch layouts](testing.md#phone-fold-and-touch-layouts) in the testing guide |
| A dialog, sheet or menu | The "A dialog, sheet or self-placed menu" row and [Dialogs and sheets](testing.md#dialogs-and-sheets) |
| Transport, authentication or remote access | The [transport rules](../../CLAUDE.md#the-coordinator-session-is-authenticated-issue-825), the "Remembered remote access (#1311)" row and [Hosts, transport and remote access](#hosts-transport-and-remote-access) |
| The writing harness or a model choice | Coordinator `harness/v2-launch.ts` under the [harness dependency rule](../../CLAUDE.md#harness-dependencies-issue-828), and the "OpenCode v2 release pin" and "Harness/model controls (#1122)" rows |
| A local runtime or ComfyUI recipe | [Managed local runtimes](managed-local-runtimes.md), the [ComfyUI recipe procedure](comfyui-recipes.md) and the "Add or replace a ComfyUI recipe" row |
| Desktop composition or packaging | The "Desktop/platform" row and the [maintenance map](maintenance.md) |
| The engine package or another Node host | [Engine services and host contracts](engine.md) and [Embeddable engine foundation](#embeddable-engine-foundation) |

When a change moves an entry point, an owner or a workflow, update its row in the change table and
its trace (see [AGENTS.md](../../AGENTS.md#validation-and-maintenance)). A note that does not fit a
row goes at the end of its area below.

## Notes by area

The rest of this map is reference: the change table and the workflow traces first, then dated notes
grouped by area. Within an area, general notes come first, oldest first, and the area's own sections
follow. Add a new note at the end of the section it belongs to, or at the end of its area's general
notes, never at the top of the file.

- [Change entry points](#change-entry-points): the change table, by feature.
- [Workflow traces](#workflow-traces): end-to-end paths through founding, worlds, generation, the
  timeline and chapters.
- [Hosts, transport and remote access](#hosts-transport-and-remote-access) and the
  [Embeddable engine foundation](#embeddable-engine-foundation).
- [Storage and recovery](#storage-and-recovery), with completed result storage and the system status
  overview; [Local engines and setup](#local-engines-and-setup); the
  [Studio operational session boundary](#studio-operational-session-boundary).
- [World Chat, proposals and conversations](#world-chat-proposals-and-conversations).
- [Production, Cut and effects](#production-cut-and-effects) and
  [Interactive stories](#interactive-stories).
- [Chapters, manuscripts and review](#chapters-manuscripts-and-review) and
  [Audiobook, narration and voice](#audiobook-narration-and-voice).
- [Publications and Arke Player](#publications-and-arke-player) and
  [Graphic novels](#graphic-novels).

## Change entry points

| Change | Implementation to follow | Relevant tests to start with |
|---|---|---|
| Story to audiobook journey (proposed, not built) | [Turn 209 review](../../design-system/story-journey-209.review.html) connects Story / Chapters, chapter actions, saved Looks, Picture / Animate, Listen and explicit chapter export scope; `design-system/story-journey-209.mjs` generates the master frames and clickable review from the scoped CSS and prototype script | [Design notes and regeneration](../../design-system/story-journey-209.notes.md); `node design-system/check-master.mjs --render`; `node design-system/build-review.mjs --check`; pending owner approval, alongside turns 206–208 |
| Production Chat film acceptance (#1427) | coordinator `test/world-chat/production-acceptance.test.ts` composes the real runner, leased query reads, native action authorities, queue/take filing, human editor controls and export with stub harness/provider responses; `acceptance-media.ts` supplies injected or native FFmpeg media. Queue `src/queue/dispatcher.ts` tracks Bench take finalization before readiness. CI `production-acceptance` retains the native film, SRT and frozen-card/spend report on Windows/Linux | coordinator `test/world-chat/production-acceptance.test.ts`, `test/queue/dispatcher.test.ts`; [acceptance commands and installed checklist](production-chat-acceptance.md); SPEC-051 R-1..R-3; installed real-provider evidence remains separate |
| Frozen production card previews and eligible turn approval (#1425) | contracts `production-card-preview.ts` owns typed review content, shot/clip changes and group eligibility; coordinator `world-chat/production-card-preview.ts` and `productions/editor-requests.ts` freeze the candidates the authorities execute (scene/production floor 62, timeline/export floor 63). Client `production-card-body.tsx` reuses native storyboard, frozen Stage and Cut tracks; `production-stage-card.tsx` plays exact filed playblast receipts; `conversation-frame-run-card.tsx` reuses the live run report with job-correlated native frame portraits; `production-export-card.tsx` reads exact export progress/receipts. Desktop `save-media.ts` confines Open before revealing an export. Group decisions remain separately fenced through `conversation-action-group.tsx` | client `test/production-card-body.test.tsx`, `production-timeline-export.test.tsx`; contracts `test/production-timeline-card.test.ts`; coordinator `test/world-chat/actions.test.ts`, `test/arke-actions/lifecycle.test.ts`, `test/world/schema-version.test.ts`; desktop `test/reveal-media.test.ts`; SPEC-051 R-18/R-49..R-60 |
| Conversation generation media and separate result use (#1425) | coordinator `world-chat/generation-quotes.ts` projects sealed reference addresses/job keys without compilation; `generation-card-results.ts` reads finalized Bench/performance/rehearsal outputs. `application/conversation-actions.ts` enriches projections; `conversation-take-review.ts` prepares a verified picture selection review. Client `generation-card-view.ts` folds jobs/ledger/immutable media; `generation-card-body.tsx` shows native players and Select; `generation-result-use.ts` builds a same-conversation human review request for audio/non-shot use. Contracts `referenceAudioMediaPath` shares frozen recording addresses with dispatch | client `test/production-card-media.test.tsx`; coordinator `test/world-chat/generation-quotes.test.ts`, `generation-card-results.test.ts`, `production-audio.test.ts`, `test/bench/conversation-quotes.test.ts`, selected `actions.test.ts` cases; contracts `test/production-card-media.test.ts`, `audio-reference.test.ts`; SPEC-050 R-49..R-52 and SPEC-051 R-54/R-56; broader refs/attachments remain #1412 |
| Production conversation design (drawn, not built) | [design turn 196](../../design-system/Arke%20Studio.dc.html#t196) draws all thirteen production card families, group approval states, live canvas previews and desktop/Fold/phone Studio layouts; `design-system/build-review.mjs` includes them as drawn in the generated review | `node design-system/check-master.mjs --render`; `npm run design:review -- --check`; SPEC-051 R-49..R-68; #1424 precedes card bodies #1425 and Studio #1426 |
| Production Chat Studio (#1426) | client `components/production-studio.tsx` owns canvas focus, pinning, dock width and phone views; `production-studio-context.tsx` moves the single mounted conversation, full-size permission/human cards and sidebar controls through stable portals. `production-studio-canvas.tsx` reads authoritative production state and uses native storyboard, take media, board, Stage and Cut components; `lib/production-studio.ts` resolves presentation targets without changing conversation authority. `conversation.tsx` supplies every production dock and Development; `screens/scene-workspace/shot-page.tsx` puts phone Stage's Conversation press in the page head (`SceneBackRow`'s `beside`), since `responsive-chrome.tsx` floats nothing over Stage | Staged episode tiles open `StagedDecision` in a local `PageSheet` (turn 280, #2791), preserving the existing proposal authority. Client `test/production-studio.test.tsx`, `development.test.tsx`, `development-conversation.test.tsx`, `human-decisions.test.tsx`, `scenes-layout.test.tsx`; `node scripts/smoke-production-studio.mjs`; SPEC-051 R-61..R-68, §2.5; [design turn 196](../../design-system/Arke%20Studio.dc.html#t196) |
| Native delivery completion | coordinator `productions/export-receipts.ts` writes immutable, flushed, world-owned `exports/.completed` records before native video/manuscript/interactive completion is published; `coordinator.ts` restores verified delivery records independently of the diagnostic log | coordinator `test/productions/export-receipts.test.ts`, `manuscript.test.ts`, `interactive.test.ts`; SPEC-002 §2.10, SPEC-051 R-40; issue #1422 |
| Production readiness | contracts `production-readiness.ts` derives format-specific checks and export source fingerprints; native video/manuscript/interactive export events retain those fingerprints, and `world/scan.ts` projects routing traversal evidence; coordinator `world-chat/target-reads.ts` serves fenced `get_readiness`, `production-readiness.ts` validates current reads and projects cards, and `run.ts`/`fold.ts` persist only proposed steps; client `components/production-plan-card.tsx` derives the live checklist with no approval control | contracts `test/production-readiness.test.ts`; coordinator `test/world-chat/production-readiness.test.ts`, `retrieval.test.ts`, `turn-result.test.ts`, `run.test.ts`, `test/productions/drawn-frame.test.ts`, `interactive.test.ts`, `manuscript.test.ts`; client `test/production-plan-card.test.tsx`; SPEC-051 R-38..R-40/R-60, schema 60; issue #1422 |
| Production human decisions | contracts `human-decision.ts` defines coordinator-only controls and retained Stage reviews; coordinator `world-chat/human-decisions.ts` binds the thread to current plan, proposal, editor, extraction and voice authorities; `productions/stage-review.ts` retains inspected drafts, archives settled drafts outside refreshes, reconciles interrupted host completion and uses the ordinary scene commit as the Keep receipt; `world/contained-file.ts` checks private-file containment; client `components/human-decision-card.tsx` reuses proposal/editor controls, `extraction-review.tsx`, `PlanGateControls`, inline `VoiceSampleFlow` with operation-specific settlement and the visible `SceneStage` renderer preserving unsaved edits; `scene-writer.ts` forwards the optional human review binding | coordinator `test/world-chat/human-decisions.test.ts`, `test/productions/stage-review.test.ts`, `test/arke-actions/human-decision-parity.test.ts`, `test/audio/character-sample.test.ts`; client `test/human-decisions.test.tsx`, `test/scene-stage.test.tsx`; SPEC-051 R-19..R-23, SPEC-002 schema 56; issue #1418 |
| Production action sequencing | contracts `turn-action-sequencing.ts` validates current-turn refs; `scene-command-candidate.ts` computes pure prospective scene results; coordinator `world-chat/action-sequencing.ts` groups independent scene edits and resolves new-shot refs across dependency previews; `actions.ts` binds lifecycle dependencies and frozen result cards; `productions/scene-commands.ts` applies the batch under one gate/version fence; `generation-quotes.ts` and `production-generation.ts` quote projected scenes and validate actual parent results before admission | contracts `test/turn-action-sequencing.test.ts`; coordinator `test/world-chat/actions.test.ts`, `turn-result.test.ts`, `generation-quotes.test.ts`, `production-generation.test.ts`, `test/productions/scene-commands.test.ts`; SPEC-051 R-14..R-17, SPEC-002 schema 55; issue #1417 |
| Conversation image inspection | contracts `world-chat-images.ts`, adapter image parts and pinned-session capabilities; coordinator `world-chat/images.ts` resolves leased image identities and journals cloud disclosures/byte receipts, `image-rendition.ts` bounds codecs through the desktop media runner; `production-take-images.ts` names produced take images, segment posters and frozen start frames, exposed by `target-reads.ts`; `take-review-inspection.ts` binds review explanations to that turn's served pixels; `world/reference-files.ts` supplies stable reads and verified file snapshots for large videos; contracts `take.ts` and coordinator take arrival/upload/Bench filing retain original `mediaHash`; `conversation-runs.ts` assembles attachment parts; `world-query.ts` returns MCP image blocks; OpenCode v2 `image-input.ts` maps PNG parts to inline native attachments and classifies verified scoped model locality, with `opencode-v2-adapter.ts` pinning session image support; client conversation notices and Harness privacy controls | coordinator `test/world-chat/images.test.ts`, `actions.test.ts`, `run.test.ts`, `retrieval.test.ts`, `world/reference-files.test.ts`, `takes/takes.test.ts`; adapter-opencode `test/v2-images.test.ts` and opt-in exact-binary `test/v2-image-protocol.test.ts`; other adapter `test/adapter.test.ts` image input cases; client `test/world-chat.test.tsx`; SPEC-005 image handoff amendment, SPEC-050 R-31..R-34, SPEC-051 R-43, SPEC-002 schemas 53/54; issues #1409/#1414 |
| Global contextual Chat (master turn 225, approved revision 6) | client App mounts components/global-chat.tsx; lib/global-chat.ts owns selected context, thread/draft/model state and window recovery. global-chat-context.tsx supplies presentation/state hooks; chrome.tsx is the entry. conversation.tsx, world-chat.tsx, production-setup.tsx and ProductionStudio reuse their native controllers/portals; Scene/Arke/Bench entry points share that owner. Production history in World Chat reuses HistoryRail and the full-page conversation; its presentation context retains the selected dock scope without drawing a page-wide dock (#2019). | client test/global-chat.test.ts plus existing conversation/model/composer suites; scripts/smoke-chat-artifacts-layout.mjs --production-history (pending/completed cards, responsive history, panel and recovery); design-system/global-chat-224.application-check.mjs (fine/coarse lifecycle), parity-check.mjs (master and 65 layout cases); SPEC-051, SPEC-018; [implementation](../issues/global-context-chat.md) |
| H3 adapters and content access | contracts `adapters.ts` (bundle identity and shared combination checks); providers `comfyui/hearmeman.generated.ts`, `comfyui/adapters.ts`, `comfyui/adapter-bundles.ts` (frozen experimental bundle); coordinator `local-ai/adapter-library.ts`, `adapter-media.ts`, setup/queue hooks; client `settings-adapters.tsx`, `adapter-picker.tsx` | [Adapter integration and validation](h3-adapters.md); SPEC-021, SPEC-033; issue #1248 |
| H3 adapter GPU evidence | providers scripts `inspect-h3-adapters.ts`, `probe-h3-adapter-loader.py`, `smoke-h3-adapters.ts`; trusted candidate composition in `comfyui/adapters.ts`; bounded owner approval in contracts `adapters.ts` | [Maintainer GPU checks](h3-adapters.md#maintainer-gpu-checks); [owner acceptance and actual coverage](h3-adapter-validation.md); approval and measured verification remain separate |
| Route or screen | client `src/App.tsx` → `screens/registry.ts` → `screens/`, `components/`, `domain/connected.tsx` | client `test/routes.test.tsx`, matching screen test |
| Character Reference, More looks and Voice below desktop width | client `screens/character-reference.tsx` (`CharacterHeader`, Reference, Looks), `screens/character-voice.tsx`, `screens/character-pages.css`; shared `components/generation-dialog.tsx`, `clone-voice-dialog.tsx`, `character-voice-sample.tsx` | client `test/character-pages-layout.test.tsx`, character-reference/looks, voice-line, clone-voice and generation-dialog tests; `scripts/smoke-character-layout.mjs`; [design turn 162](../../design-system/Arke%20Studio.dc.html#t162), issue 1340 |
| Bible and Canon below desktop width | client `screens/bible.tsx`, Canon screens in `screens/world-canon.tsx`, `screens/bible-canon.css`; `components/held-bar.tsx` reserves the measured footer height, `page-sheet.tsx` owns native modal focus, and `read-aloud-confirmation.tsx` keeps Bible quotes inline in that sheet | client `test/bible-canon-layout.test.tsx`, bible-editor, canon-entry-panel and read-aloud-narrator tests; `scripts/smoke-bible-canon-layout.mjs`; [design turn 163](../../design-system/Arke%20Studio.dc.html#t163), issue 1342 |
| Optional tools in the Bible, scene details and General Settings | Client `screens/tool-setup.tsx` shares `tool-review.tsx` with Guided setup. The host-only `save-onboarding` action `extend` adds reviewed choices to a completed plan. Contracts `onboarding.ts` and coordinator `setup/onboarding.ts` check the selection and destinations. `screens/tool-progress.tsx` reuses Downloads controls while the editor stays mounted. | client `test/tool-progress.test.tsx`, coordinator `test/setup/onboarding.test.ts` and `onboarding-wire.test.ts`, turns 304d–e, #3970 |
| World Chat and Artifacts responsive layout | client `screens/world-chat.tsx` owns the phone list, conversation, collapsible desktop notes and decision sheet; `components/global-chat.tsx` marks the world portal host so `screens/chat-artifacts.css` carries its available height to the transcript/composer (#1993); `screens/world.tsx` owns the responsive shelf and card menus; `components/artifact-viewer.tsx` navigates the filtered shelf by id and opens metadata in `PageSheet` below 860px | client `test/chat-artifacts-layout.test.tsx`, world-chat, artifact-viewers and production-artifacts tests; `scripts/smoke-chat-artifacts-layout.mjs`; [design turn 164](../../design-system/Arke%20Studio.dc.html#t164), SPEC-001 R-7 amendment, issues 1344/1993 |
| A dialog, sheet or self-placed menu | client `components/body-layer.tsx` draws any window-wide layer on the body; `components/editor-dialog.tsx` always uses it, `components/page-sheet.tsx` is a native `<dialog>` portalled there, and a layer that scrims or places itself from a rectangle wraps its markup in `BodyLayer`; `lib/overlays.ts` orders the open sheets, so a modal `PageSheet` (drawn in the top layer, above every z-index) gives way to an `EditorDialog` or Illustrate's sheet opened after it and hands it focus | client `test/dialog-root.ts` (where a DOM test finds a dialog), `test/sheet-stacking.test.tsx` (a block drawer under a later sheet), editor-target, exports, manuscript, settings-sheet and clone-voice-flow tests; `scripts/smoke-dialog-overlays.mjs`, `scripts/smoke-audiobook-overlays.mjs`; [Dialogs and sheets](testing.md#dialogs-and-sheets) |
| Productions, the door and production home below desktop width | client `screens/productions.css` owns turn 166 geometry; `screens/world-productions.tsx` owns the shelf/creation flow; `screens/production-shell.tsx` and `lib/production-navigation.ts` share static phone/rail destinations, preserving child trees, switcher and Fold drawer; `screens/production-dashboard.tsx` and `screens/development.tsx` own compact home settings and season/episode Arke sheets | client `test/productions-layout.test.tsx`; `scripts/smoke-productions-layout.mjs`; [design turn 166](../../design-system/Arke%20Studio.dc.html#t166), issue 1348 |
| Sheet reading prose | client `components/editor/read-only-markdown.tsx` uses the existing rich-mode shape checks and `round-trip.ts` Markdown parser for static read-only HTML, permitting reference links and disabling task inputs; `world.tsx` keeps character sections beneath identity and voice, beside the portrait as master turn 161 draws them; `cast.css` supplies one scroll area below navigation | client `test/read-only-markdown.test.tsx`, editor round-trip tests, `scripts/smoke-cast-layout.mjs` master-column comparison and `--reading` short/long prose matrix; SPEC-007, SPEC-001 R-7 amendments; issues 1977/1996/2020 |
| Chapter character identity linking | contracts `audiobook-look.ts` fingerprints the exact unresolved line and preserves its appearance/evidence; coordinator `productions/audiobook-look.ts` links the selected active sheet under the existing chapter-record lane, refusing stale chapter text, source changes and target-line collisions. The explicit `link-audiobook-character` command returns the existing `audiobook.record` result. Client `components/audiobook-look.tsx` keeps the choice beside the compact unresolved warning; existing pictures and global aliases stay unchanged. | contracts `test/audiobook-look-link.test.ts`; coordinator `test/productions/audiobook-look.test.ts`; client `test/audiobook-look.test.tsx`; SPEC-047 R-98/R-180, issue1944 continuation |
| Character identity aliases | contracts `world.ts` owns bounded alias input and exact normalized identity keys; coordinator `sheets/authoring.ts` writes optional character-only `aliases` through the existing reviewed rename/Undo path, `gate/proposals.ts` validates changed aliases, and `world/commit.ts` fences schema 103. `productions/audiobook-look.ts` includes authored aliases and preserves collisions before its candidate bound; saved briefs/takes are unchanged. Client `screens/world.tsx` adds Other names in the existing Rename form. | coordinator `test/sheets/sheets.test.ts`, `single-act-decisions.test.ts`, `productions/audiobook-look.test.ts`; client `test/sheet-short-name.test.tsx`; SPEC-007, issue 1944 (foundation only) |
| Partial sheet form saves | `stage-sheet-edit` in coordinator `coordinator.ts` selects `dirtyHeadings` for both destinations; `gate/proposals.ts` merges named sections into current content, preserving omitted fields and the existing accept/undo flow | coordinator `test/sheet-inline-decisions.test.ts`, `test/gate/proposals.test.ts`; [saving sheet sections](sheet-editing.md); SPEC-007 / SPEC-040, issue 1920 |
| Accepted cast references | contracts `reference.ts` (`referenceKitCounts`) counts the current main photo, designated sheet, looks, active location views and other locked tiles; client `world.tsx` uses it for cast and sheet reach without relying on the optional citation index | contracts `test/reference-counts.test.ts`, client `test/cast-layout.test.tsx`; SPEC-017, issue 1919 |
| Cast and character overview below desktop width | client `screens/cast.css` owns turn 161 geometry; `screens/world-sheets.tsx` owns kind navigation, cards and sheet actions; `screens/props.tsx` owns prop creation | client `test/cast-layout.test.tsx`; `scripts/smoke-cast-layout.mjs`; [design turn 161](../../design-system/Arke%20Studio.dc.html#t161), issue 1325 |
| Responsive world overview (design turn 160, #1321) | client `screens/world.tsx` (`WorldNavigation`, cast row, overview sections and condition banners), `screens/world.css` after `home.css`; desktop fan and production grid defaults stay in `fidelity.css` | client `test/world-overview.test.tsx`, `world-layout-frames.test.tsx`; `scripts/smoke-world-layout.mjs` compares phone/Fold master frames and exercises sticky navigation and rename in headless Chrome |
| Lifetime production spend (#250, turn 255) | contracts `production-spend.ts`; coordinator `spend/read.ts` reads ledger/full job/Bench history and `spend/rollups.ts` derives money, duration allocation and candidate counts; `Coordinator` owns coalesced snapshot refresh and shutdown; Bench enqueue freezes `productionWork`, stripped before provider submission. Client `components/production-spend.tsx` supplies summaries and the scoped PageSheet on production/season, scene and shot surfaces | coordinator `test/spend/rollups.test.ts`, `read.test.ts`, `test/takes/takes.test.ts`, `test/queue/dispatcher.test.ts`; client `test/production-spend.test.tsx`; `scripts/smoke-production-spend.mjs`; [authorities and commands](production-spend.md); SPEC-008 amendment for PR #2286 |
| Activity panel | client `components/activity-panel.tsx` (the panel: tabs, Inbox, What's new, Spend, provider calls in place), `lib/activity-panel.ts` (open/close/tab state shared by the bell, receipts, the retired route and the desktop's notification click), `lib/releases.ts` + `lib/release-notes.ts` (the bundled release cards from `docs/releases/<tag>/notes.md`, chosen at build time by `release-cards-plugin.ts`, which generates `lib/release-cards.ts` with the newest eight and their pictures), `components/chrome.tsx` (the bell and its two dots); contracts `activity.ts` (`computeNeedsYou` with the spend-alert entry, `arrivedSince`, `activityJobLabels.place`), `settings.ts` `ActivitySeenSchema`, the `mark-inbox-seen` / `mark-whats-new-seen` frames and the `activity.seen` event; coordinator `app-settings.ts` `setActivitySeen`; desktop `updates.ts` carries the waiting update's name and notes; `scripts/release-notes.mjs` gates the release workflow on the card | client `test/activity-panel.test.tsx`, `test/release-notes.test.ts`, `test/release-cards-plugin.test.ts`, `test/founding-build-ui.test.tsx`; coordinator `test/activity/activity.test.ts`; desktop `test/updates.test.ts`; SPEC-014 R-20–R-27, SPEC-016 R-18–R-19, [design turn 136](../../design-system/Arke%20Studio.dc.html#t136) |
| Arke account (design turn 151) | client `components/account-menu.tsx` (`AccountControl`, last in the chrome's right group after the gear in `components/chrome.tsx`; the `role="menu"` under it with the states — signed out, waiting for the browser, a refusal, signed in, `session expired`, `offline`; a picture that fails to load falls back to initials) → `lib/store.ts` (`signInAccount`, `createAccount`, `cancelAccountSignIn`, `signOutAccount`, `openAccountPage`) → contracts `account.ts` (`AccountStateSchema`, `SIGNED_OUT`; `app.account` in `client-state.ts`, the five `account-*` frames, the `account.changed` event) → coordinator `commands/account.ts` → `src/account.ts` (`AccountService`, the port; `NoArkeCloud`, the local default: signed out, either door answers `Arke cloud is not available yet`) → `account.changed`, folded by `read-model.ts` and client `store.ts`, never appended to the change log. A real cloud service arrives through `CoordinatorOptions.account` (the desktop composition), keeps sign-in a browser handoff and serves the picture from its own media route; the spec is SPEC-025 §2.12 | client `test/account-menu.test.tsx`, `test/chrome.test.tsx`; coordinator `test/account.test.ts`, `test/arke-actions.test.ts`; SPEC-025 R-21–R-27, [design turn 151](../../design-system/Arke%20Studio.dc.html#t151) |
| Updates | desktop `updates.ts` (`UpdateController`: the start-up and manual checks, download, install-and-restart after clean shutdown, install-on-close — taken before the download exists, it downloads first and arms when the download lands), `main.ts` wires it and the marker; contracts `update.ts` (`UpdateState`, `flow`); coordinator `check-updates` / `download-update` / `install-update-*` frames; client `components/update-announcement.tsx` (the dialog at launch: once per version per run, over the first screen with chrome and never over an open Activity panel; holds the Update-now intent and presses install-and-restart when the download lands while it is open), `App.tsx` `UpdateTransition` (the finishing-local-work surface), `components/activity-panel.tsx` `UpdateCard` (the same update in What's new), `screens/shell.tsx` `SettingsAboutScreen` (the About row) | desktop `test/updates.test.ts`; client `test/update-announcement.test.tsx`, `test/activity-panel.test.tsx`; SPEC-016 R-12–R-13, R-19–R-20, [design turn 152](../../design-system/Arke%20Studio.dc.html#t152) |
| Settings status and preferences | client `screens/settings.tsx` (General defaults/narrator, Appearance theme, Harness selection), `screens/settings-providers.tsx`, `screens/settings-downloads.tsx`; coordinator `providers/service.ts`, `credentials/store.ts` (encrypted-record fingerprint), `setup/local-setup.ts` (shared file identity; detection retains newer requested dependency closures while paused receipts are being rewritten) | client `test/settings-general.test.tsx`, `providers.test.tsx`, `downloads.test.tsx`, `voice-line.test.tsx`; coordinator `test/spec008/providers.test.ts`, `setup/local-setup.test.ts` |
| World entity navigation / Props | client `src/screens/world.tsx` (`WorldLayout`) and `world-sheets.tsx` (shared `SheetKindNav`) → `screens/props.tsx` (bounded form and prop list). Props sits under the Cast world tab alongside Characters, Locations and Factions (issue 999); its minimal name/states model follows [design turn 105f](../../design-system/Arke%20Studio.dc.html#105f). One mention cites one thing (issue 1116): contracts `src/planning.ts` (`propSlug`, `checkPropName`, `propSlugs`) is the rule every side asks — the screen before it sends, coordinator `src/references/props.ts` `createProp` as the commit's precondition, `src/world/scan.ts` for what is already on disk (a `conflict` world problem, drawn apart from unreadable files in `world.tsx`), and every sheet-id allocation (`src/sheets/authoring.ts` `takenSlugs`, `src/artifacts/extraction.ts`, `src/world-chat/world-authoring.ts`, `src/world-chat/materialise.ts` `planIdentities`) plus the accept gate (`src/gate/proposals.ts` `checkAuthoredBounds`) stepping past or refusing a prop's slug | client `test/routes.test.tsx`, `test/props-screen.test.tsx`; contracts `test/prop.test.ts`; coordinator `test/references/prop-state.test.ts` |
| Command/event | client `src/lib/store.ts`, a barrel over `lib/store/` (issue 2800): `core.ts` holds the connection, `send` and the frame handler, `events.ts` the result channels, and one module per domain its send helpers → contracts `src/frames.ts`, `events.ts` → coordinator `src/commands/router.ts`, which hands a kind to its domain module under `src/commands/` after checking its declared world scope once (issue 2796), or, for a domain not yet moved, the switch in `src/coordinator.ts` → owning domain | coordinator `test/transport.test.ts`, `test/commands/router.test.ts`, `test/world/command-scope.test.ts`, affected domain test; matching client test |
| Large snapshot rendering | client `lib/frame-parser.ts` validates the envelope and interactive state without cloning coordinator-validated artifact/job/ledger rows, then shares unchanged branches; `lib/store.ts` exposes `useStoreSelector` for stable subscriptions, used by the chapter, audiobook and Bench | client `test/frame-parser.test.ts`, `test/store-selector.test.tsx`; `scripts/benchmark-client-snapshots.mjs` compares the real chapter renderer in CDP |
| Large snapshot transfer | `contracts/snapshot-page.ts`; coordinator `snapshot-pages.ts` pages complete artifact/job/ledger collections at initial sync, then sends changed rows by index. `transport.ts` negotiates `pagedSnapshots`, protects page barriers during coalescing, and keeps legacy `retainHistory`; the remote gateway forwards negotiation. Client `lib/snapshot-pages.ts` stages complete collections until the final snapshot and discards partial work on reconnect | coordinator `test/snapshot-pages.test.ts`, `test/transport.test.ts`, `test/remote-access.test.ts`; client `test/snapshot-pages.test.ts`, `test/snapshot-history.test.ts` |
| Arke's own cards applied without asking (SPEC-041) | contracts `own-card-rule.ts` says which cards ask (they cost, might cost, take something away or need a person) and marks the rest by the request they are applied under; coordinator `application/own-cards.ts` applies them through the ordinary decision as an answer ends (`application/conversation-runs.ts` `bindActions`) and lets one that waited go from `refreshConversationOutcome`; `arke-actions/lifecycle.ts` holds `ownRule` to the same rule. The desktop turns it on (`appliesOwnCards`); a host that does not is asked for every card. A new kind asks until it is read | contracts `test/own-card-rule.test.ts`; coordinator `test/application/own-cards.test.ts`; client `test/conversation-card-sequence.test.tsx` |
| Paired conversation decisions | coordinator `remote-access/gateway.ts` adds the host-action restriction; `arke-actions/lifecycle.ts` resolves the durable card before approval or replay using contracts `remote-command-access.ts`; client `components/conversation.tsx` presents native work as `OnYourPC` | contracts `test/remote-command-access.test.ts`; coordinator `test/remote-access.test.ts`, `test/arke-actions/lifecycle.test.ts`; issue 1373 |
| Desktop remote link sharing | client `screens/settings-remote-access.tsx` renders the stable address as a local QR and invokes private `copy-link`; desktop `remote-access.ts` copies its own configured origin through the native clipboard supplied by `main.ts` | client and desktop `test/remote-access.test.ts`; desktop `scripts/smoke-remote-access.mjs` decodes rendered QR pixels and checks clipboard output; SPEC-016 |
| Remembered remote access (#1311) | desktop `remote-access.ts` owns the loopback gateway and reserves its port during stale-mapping recovery; `tailscale-serve.ts` selects an available HTTPS address, prefers the saved address on restart and preserves other mappings; `startup.ts` gates retry on cleanup and drains remote access before the core shutdown deadline; coordinator `remote-access/devices.ts` persists proof hashes, `browser-proof.ts` seals cookies with an origin-bound browser key, and `gateway.ts` authenticates/proxies WebSockets and media, uses the exhaustive contracts `remote-command-access.ts` policy to return typed host-command refusals without disconnecting, and exposes only the authenticated browser at `/remote/device`; desktop-only `arke:remote-access` IPC uses contracts `remote-access.ts`; client `components/remote-entry.tsx` and `screens/settings-remote-access.tsx` provide phone pairing and owner controls; `lib/remote-session.ts` and `public/notification-worker.js` retain the browser key in origin-scoped IndexedDB and attach it to remote HTTP and WebSocket requests. Turn 175 adds `settings-responsive.css`, shared `OnYourPC` states and device-local `components/device-notifications.tsx` | coordinator and desktop `test/remote-access.test.ts`; desktop `test/startup.test.ts`; client `test/remote-access.test.tsx`, `routes.test.tsx`; SPEC-001 §2.5, SPEC-016; [remote access](remote-access.md) |
| Your own agent (SPEC-067) | A person's agent client (Claude Code, Codex, OpenCode) paired with the running Studio. Contracts `agent-access.ts`; coordinator `agent-access/clients.ts` keeps paired clients as proof hashes, `listener.ts` is the loopback listener (bearer proof, no Origin, bounded) and `mcp-route.ts` its `/v1/mcp`, `/v1/decide` and `/v1/attention` routes; `application/agent-reads.ts` gives World Chat's reads on the agent's own thread, with its receipts apart from every runner's, and `agent-cards.ts` prepares cards through World Chat's own preparation (`prepareTurnActions`) and records where one was decided (`agent.decision`), takes one action that is an agent's alone, `setup-install`, which `agent-setup-card.ts` cards as the family `setup` (R-30, R-31: what the closure adds, sizes, free space, hardware and licences, all from the setup service's own `installPlan`; refused by name with no licence on record in `setup/catalogue.ts`; measured again at Approve; answerable in the client by the owner's word of 2026-12-01, where `bridge.ts` shows its rows whole, though never by a paired phone and never by a grant; the one read that gives a path is `get_inbox`, the open world's `incoming/inbox` folder, where a local agent puts files; two more actions that are an agent's alone, in `agent-file-cards.ts`, bring them in with no file dialog: `file-inbox` files them by name, held to that folder on the disk by `artifacts/inbox.ts`, and `use-filed-picture` makes a filed picture a sheet's reference through `references/filed-picture.ts`; neither is a World Chat action or in Arke's guide, and what each was asked is kept in the card owner's memory), a second, `standing-approval`, which `agent-standing-card.ts` cards as a command card decided only in Arke (R-25a: the agent passes scopes and no sentence, what was asked is kept in the card owner's memory so a card from before a restart goes stale, and approved it is a grant for each scope, `agent-standing:<scope>`, on the thread with its End from that moment, which takes its scope's cards of any kind, lasts a day and stays when the client's sessions go; what a grant takes is contracts' `agentGrantCovers`, which the lifecycle checks too), and holds "Approve all like this" grants in memory only (R-25: `agent.grant` on the thread; ended with the client's sessions, the world, eight hours or the owner's `end-grant`); the person's switch to approve an agent's cards without asking (R-25b, Settings › Your agents) is kept on its pairing record by `agent-access/clients.ts` (`approveWithoutAsking`, written only while on), changed only by desktop's owner command `approve-without-asking`, and asked by `agent-cards.ts` through the coordinator's `agentApprovesWithoutAsking` each time a card is prepared and each time its grant is used: its approvals are grants of the standing approval's two scopes, `agent-setting:<scope>`, with no day, given on the thread as the first card of a scope arrives, and turned off they end as `settingTurnedOff`; the fold names each decision's grant kind (`grantKind`) so `world-chat.tsx` can say the setting approved it; desktop `agent-access.ts` owns the listener and the owner's IPC, `agent-home.ts` names the folder the Studio and the command share, `agent-path.ts` puts the launcher on PATH, and `arke-cli/` is the `arke` command and its stdio bridge (`bridge.ts` asks in the client; only a submitted answer reaches `/v1/decide`); a card that has to be decided in the Studio is announced once by `agent-reads.ts` (`cardWaiting`: Arke-only at `prepare_action`, the rest from the bridge on `/v1/attention`) and keeps the list the approval window shows (`studioCards`: called over, still pending, oldest first); desktop `agent-attention.ts` flashes the taskbar and `agent-approval.ts` decides when the approval window is up, where it sits and what it is sent, with `agent-approval-window.ts` its Electron window (frameless, above other windows, shown without focus; R-26, design turn 290). That window is the client in a second window: `screens/agent-approval.tsx` mounts in place of the app when the preload carries `agentApproval`, draws the thread's own `ConversationPermissionCard` and decides through `conversation-action-decide`, and never opens the conversation, which is one slot shared by every session; its Open in Arke opens the thread over `arke:open-conversation`; client `screens/settings-your-agents.tsx` and the agent thread's badge, decision lines and live-grant lines in `world-chat.tsx` | coordinator `test/agent-access.test.ts`, `test/application/agent-reads.test.ts`, `agent-cards.test.ts`, `agent-setup-card.test.ts`, `test/setup/install-closure.test.ts`; desktop `test/agent-access.test.ts`, `agent-attention.test.ts`, `agent-approval.test.ts`, `agent-path.test.ts`, `test/arke-cli/*`; client `test/settings-your-agents.test.tsx`, `agent-decision-lines.test.tsx`, `agent-approval.test.tsx`, `setup-card.test.tsx`; SPEC-067; design turns 289 and 290; [agent guide](../agents/README.md) |
| World open or outside edits | coordinator `src/world-provider.ts` (interface), `world/provider.ts` (implementation; serializes selection and scoped store lifetimes), `world/store.ts`, `scan.ts`, `watcher.ts` | coordinator `test/world-provider.test.ts`, `test/world/watcher.test.ts`; client `test/world-open-failure.test.tsx` |
| Artifact retirement/restore | client `screens/world-artifacts.tsx` Retired filter → `retire-artifact` / `restore-artifact` → coordinator `artifacts/filing.ts`; guarded sidecar commit preserves media and metadata | coordinator `test/artifacts/artifacts.test.ts`; client `test/artifact-viewers.test.tsx` |
| Acceptance | coordinator `src/gate/proposals.ts`, `review.ts`, `merge.ts`; `world/commit.ts`; `coordinator.ts` `refreshConversationOutcome` publishes the committed bundle after card acceptance | coordinator `test/gate/proposals.test.ts`, `test/world/commit.test.ts`, `test/arke-actions/review-regressions.test.ts` |
| Job execution/recovery | coordinator `src/queue/dispatcher.ts`, `journal.ts`, `classify.ts`, `verify.ts` | coordinator `test/queue/dispatcher.test.ts`, `verify.test.ts`, `acknowledge.test.ts` |
| Borrow a reference image | client `components/staged-reference-picker.tsx` in `generation-dialog.tsx` → `browse-reference-images` / `pick-staged-reference`; coordinator `world/provider.ts` lists image paths without opening a store; `coordinator.ts` copies and freezes origin; `world/scan.ts`, `references/takes.ts` and `takes/arrival.ts` preserve it | coordinator `test/references/borrowed-image.test.ts`; client `test/staged-reference-picker.test.tsx`; issue 960 |
| A main photo or character sheet from a picture in hand | client `screens/character-reference.tsx` (Reference cards and the main photo dialog), `components/file-drop.tsx` (drop target), `components/staged-reference-picker.tsx` (`StudioPicturePicker`, kept apart from the reference slot), `lib/store/references.ts` (`dropMainPhoto`, `dropMainPhotoCandidate`, `dropCharacterSheet`); desktop `preload.ts` `attachDropped` adds the dropped file's path; coordinator `coordinator.ts` `handCarriedImage` feeds `import-main-photo`, `import-main-photo-candidate` and `import-character-sheet` from the picker, a `sourcePath` or a studio `image`, and `references/takes.ts` keeps a borrowed picture's origin on the take | coordinator `test/references/manual-upload.test.ts`; client `test/sheet-photo-from-a-picture.test.tsx`; issue 3146 |
| A location view from a picture already in the world | client `screens/location-reference.tsx` (**From the world** beside Upload; `filedPictureSources` keeps contracts `worldImageReferences` rows to filed artifacts), `lib/store/references.ts` (`importLocationViewFromArtifact`, in Upload's own slot); contracts `frames.ts` `import-location-view-from-artifact`, `remote-command-access.ts` (a studio command, so a paired phone may send it; Upload's picker stays host-only); coordinator `commands/location-views.ts` → `references/location-view-import.ts` reads the artifact's contained bytes, checks them against its recorded hash and lands them through `references/takes.ts` `recordUploadedLocationViewTake`, answering in `location-view.upload`; naming and accepting stay with `accept-location-view` | coordinator `test/references/location-view-from-artifact.test.ts`, `test/remote-access.test.ts`, `test/world/command-scope.test.ts`; contracts `test/remote-command-access.test.ts`; client `test/location-view-from-world.test.tsx`; issue 3372 |
| Borrow another world's files into a Cut | client `screens/editor-library.tsx` (`ArtifactPanel` Browse world) → `browse-world-artifacts` / `borrow-artifacts`; coordinator `artifacts/borrow.ts` lists a world's placeable shelf (named through contracts `artifact-names.ts`) and resolves each file by containment (`artifacts/contained.ts`); `coordinator.ts` copies through `productions/editor-import.ts` with `importedFrom: world:<slug>` | coordinator `test/artifacts/borrow.test.ts`; client `test/library.test.tsx`; issue 1033 |
| Artifact posters and filmstrips | contracts `artifact-picture.ts` names `.index/posters/<artifactId>.png` for both sides; coordinator `artifacts/poster.ts` draws it at import (`productions/editor-import.ts`, the upload paths in `coordinator.ts`) and backfills on world open within a wall-clock budget, resuming after each attempt through `.index/poster-backfill.cursor`, both ends confined by `artifacts/contained.ts`; client `lib/filmstrip.ts` decodes strips in the renderer and `screens/editor-timeline.tsx` draws poster and strip | coordinator `test/artifacts/poster.test.ts`; client `test/filmstrip.test.tsx`, `test/clip-gesture.test.ts`, `test/editor-drag.test.tsx`; contracts `test/artifact-picture.test.ts`; issue 1037 |
| Cut drag, drop and trim | client `lib/clip-gesture.ts` (snap, reorder preview, auto-scroll, dropped-file kinds), `screens/editor-gesture.ts` (the one pointer engine), `screens/editor-marks.tsx` (chip and drop targets); contracts `editor-media.ts` destinations and per-file lane refusals; coordinator `productions/editor-import.ts` | client `test/clip-gesture.test.ts`, `test/editor-drag.test.tsx`, `test/cut-drop.test.tsx`; contracts `test/editor-media.test.ts`; issues 1034–1036 |
| Cut on phones, Fold and touch | client `screens/editor-responsive.tsx` owns held-playhead pan/zoom, lane settings and persistent panel portals; `editor-responsive.css` binds turn 170 below 1100 and coarse-pointer targets at any width. `editor-gesture.ts` requires a pick and 8px before a touch move; 450ms menus include audio and subtitles. `store.ts` refuses remote editor imports before queuing a request. | client `test/cut-layout.test.tsx`, `scripts/smoke-cut-layout.mjs`; issue 1359, master turn 170 |
| Take rejection notes and responsive diagnostics | contracts `take.ts` bounds new review citations at `REVIEW_NOTE_MAX`; `frames.ts` checks the same bound before dispatch and coordinator `takes/review.ts` validates before appending. Historical journals and snapshots use `HistoricalReviewDecisionSchema` to preserve existing notes unchanged. Client `components/responsive-sheet.tsx` keeps the diagnostics panel mounted across 1100px and sheet dismissal. | `contracts/test/review-note.test.ts`, `coordinator/test/takes/takes.test.ts`, `client/test/generate-layout.test.tsx`; issue 1357 review, SPEC-013 R-10 |
| Provider/model | providers `src/registry.ts`, `types.ts`, `manifest-data.ts`, `clients/`; coordinator `src/providers/service.ts`, `call-store.ts` | providers `test/`; coordinator `test/queue/` and `test/spec008/` |
| Scripted scene audio | The fal catalogue in providers `scripts/sync-fal-catalogue.mjs` declares Seed Audio 1.5. `src/clients/fal.ts` sends the script and retrieves one mixed WAV. Settings lists the model under Scene audio. Episode scripts and per-line performances use the audio drama paths below. | providers `test/seed-audio.test.ts` |
| Writing for audio drama | Contracts `src/audio-drama.ts` supplies writing guidance for setup samples and production chat. Coordinator `src/world-chat/production-record.ts` gives the episode writer its first-listen review through `get_production`, including the source to check when adapting a story. Client `components/audio-drama-sound.tsx` prepares the editable ambience prompt. | coordinator `test/productions/audio-drama.test.ts`, `test/productions/audio-drama-arke-script.test.ts`, `test/world-chat/entry-context.test.ts`, client `test/audio-drama-sound.test.tsx` |
| World and production models (design turn 153, #1235) | contracts `src/provider.ts` (`ModelChoices`, `scopedModelId`), `world.ts` (`WorldMeta.models`, `Production.models`), `production-setup.ts` (draft `models`); coordinator `world/store.ts` (`setWorldModel`, serialized on `world.json`, raising schema 27 — `WORLD_MODELS_SCHEMA_VERSION` in `world/commit.ts` — with the first write that carries `models`), `references/generate.ts` (`imageModelFor` with a scope — a kept choice that cannot run is refused, never replaced), `world/founding-build.ts` (`resolveImageRoute` from the genesis card, then `world.json`), `productions/setup-plan.ts`, `set-world-model` in `coordinator.ts`; client `components/models-card.tsx` (`ModelsCard`, `modelFacts` shared with Settings › General), `components/dispatch-bar.tsx` (`useResolvedModel`: production inside one, world outside, never the world's inside a production), hosts in `screens/shell.tsx` (genesis rail), `production-setup.tsx`, `art-direction.tsx`, `production-dashboard.tsx`, `development.tsx` (series and microdrama overviews) | coordinator `test/world/model-scopes.test.ts`; contracts `test/model-scopes.test.ts`; client `test/model-scopes.test.tsx`, `test/where-work-runs.test.tsx` |
| Local Krea 2 images | providers `src/comfyui/krea2-recipe.ts`, `recipes.ts`, `clients/comfyui.ts`; offline node installer `scripts/install-comfyui-krea2.mjs` | providers `test/comfyui.test.ts`; [setup and GPU smoke check](krea2.md) |
| Local Qwen Image 2.1 | providers `src/comfyui/qwen21-recipe.ts`, `recipes.ts`, `clients/comfyui.ts`; runs on the ordinary engine | providers `test/qwen21.test.ts`; [setup and GPU smoke check](qwen21.md) |
| Add or replace a ComfyUI recipe | [Numbered authoring and verification procedure](comfyui-recipes.md) | Parameter bindings, publisher hashes, manifest projection, measured memory floors and real GPU evidence |
| Animate a portrait to a recorded reading | [LongCat Avatar](longcat-avatar.md), [recipe](../../packages/providers/src/comfyui/longcat-avatar-recipe.ts) | Video Bench acting direction, reviewed recording, node installation and GPU timings |
| Windows committed-memory diagnostics | desktop `src/windows-commit.ts` reads bounded host counters; coordinator `src/comfyui/engine.ts` carries the optional local snapshot; contracts `src/comfyui.ts` and `src/diagnostics.ts` derive advisory/unknown facts | desktop/contracts `test/windows-commit.test.ts`, coordinator `test/comfyui/comfyui.test.ts`, contracts/client diagnostics tests; no admission threshold or paging configuration |
| Ollama / ComfyUI contention | coordinator `src/local-ai/gpu.ts`, `harness/local-gpu.ts`, `queue/dispatcher.ts`; provider `unload` methods | coordinator `test/local-gpu.test.ts`; providers Ollama checks in `test/clients.test.ts` |
| Local model residency warnings | provider `residency` probes → coordinator `refreshLocalResidency` → `local-ai.residency` → client `local-models.tsx` / `settings-models.tsx`; contracts `local-ai.ts` | providers residency tests; client `test/local-models.test.tsx` |
| Seedance motion/audio references | providers catalogue curation and fal client; contracts reference-budget.ts, media-reference.ts and reference-prompt.ts; coordinator media/prepare-references.ts probes contained bytes via media/reference-media.ts before job creation and submission, sharing `productions/continuation.ts` with dispatch to resolve carried whole clips or segments; Bench service freezes reviewed bindings | providers test/seedance-reference.test.ts; coordinator test/media/reference-media.test.ts and test/bench/bench.test.ts; issues 1119 and 1096 |
| Provider-sized shot art (issue 1941) | coordinator `bench/service.ts` treats a provider-sized image shot's aspect as composition intent in its prompt; the provider still chooses dimensions. Client `screens/bench.tsx` permits the route, labels that intent and offers a reversible centre-crop preview; original media and video aspect checks remain | coordinator `test/bench/subject.test.ts`, `bench.test.ts`; client `test/bench-subject-session.test.tsx`; SPEC-036 R-23/R-25 |
| Bench header context (#1971) | client `screens/generate-responsive.css` constrains both header sides and the standalone session flex chain around the centered wordmark; `screens/bench.tsx` retains the complete session name for reading and hover. Native caption space and compact Chat behavior remain | client `test/bench.test.tsx`, `chrome.test.tsx`, `bench-chat.test.tsx`; SPEC-001 Bench header context amendment |
| Bench attached-source display (#505) | client `screens/bench.tsx` resolves both standalone and subject-session tiles, keyframes, mentions and carried rows through one picker/registry projection; saved world-file references retain their names and paths, while unresolved artifact/take sources stay missing. The projection does not alter frozen requests | client `test/bench.test.tsx`, `bench-mention.test.ts`, `bench-reference-route.test.tsx`; SPEC-021 R-29/R-30, SPEC-036 R-23/R-25 |
| Bench timing and Rebuild (issue 1940) | contracts `bench.ts` (`benchTimingChange`, `rebuildBenchPrefill`) compare authored timing and retain manual reference lanes in the existing prefill journal event; coordinator `bench/store.ts` derives the event under its write queue; `bench-rebuild-subject` uses the current session; client `screens/bench.tsx` shows frozen/current timing and the Rebuild consequence before dispatch | contracts `test/bench.test.ts`; coordinator `test/bench/bench.test.ts`, `subject-coordinator.test.ts`, `h3-reference-route.test.ts`; client `test/bench-subject-session.test.tsx`; SPEC-036 R-23/R-25 |
| Bench take tools and Delete (design turn 180) | client `components/bench-take-tools.tsx` (the tool row, the one confirm, `benchTakeTools`), `components/adapter-picker.tsx` (the adapter chip); contracts `bench.ts` (`take-deleted`, `deletedTakes`, `benchDeleteRefusal`); coordinator `bench/service.ts` (`benchTakeFiles`, `deleteBenchTake`, `sweepDeletedBenchMedia`) and the `bench-take-files` / `bench-delete` handlers | contracts `test/bench.test.ts`; coordinator `test/bench/bench.test.ts`; client `test/bench-subject-session.test.tsx`, `test/adapters.test.tsx`; SPEC-021 R-36..R-38 |
| Bench review selection (#1674) | contracts `bench.ts` keeps the chosen take through completion and journal replay; coordinator `refreshBench` updates only the open session and ignores superseded refreshes; client `screens/bench.tsx` names the kept take on Keep | contracts `test/bench.test.ts`; coordinator `test/bench/review-selection.test.ts`; client `test/bench-subject-session.test.tsx`, `test/bench-new-session.test.tsx`; SPEC-021 R-39 |
| Local SeedVR2 upscale (design turn 178) | providers `src/comfyui/seedvr2-recipe.ts`, `clients/comfyui.ts` (`videoInput`, `outputPrefix`); contracts `upscale.ts` (plan, crop words, floor clause, rates); coordinator `bench/service.ts` (`planBenchUpscale`), the `bench-upscale` handler, `queue/local-sampling.ts` (`UpscaleClock`), `setup/catalogue.ts` (runtime pin); client `components/bench-upscale.tsx`, `screens/settings-models.tsx` (Upscale kind) | providers `test/seedvr2-upscale.test.ts`; contracts `test/upscale.test.ts`; coordinator `test/bench/bench.test.ts`, `test/queue/local-sampling.test.ts`; client `test/bench-upscale.test.tsx`; SPEC-021 R-31..R-35, SPEC-042 R-23 |
| Local render time beside Generate (#2401) | providers `clients/comfyui.ts` (`engineSec` from the history's timestamps); coordinator `queue/dispatcher.ts` (`jobObservation` publishes it once, never journalled), `queue/local-sampling.ts` (`LocalRunClock`), `app-settings.ts` (`recordLocalRun`); contracts `local-sampling.ts` (`localRunEstimate`, `localRunCopy`); client `screens/bench.tsx`, `components/dispatch-bar.tsx`, `character-voice-sample.tsx`, `audiobook-motion.tsx` | contracts `test/local-sampling.test.ts`; providers `test/comfyui.test.ts`; coordinator `test/queue/local-sampling.test.ts`, `test/queue/dispatcher.test.ts`; client `test/local-sampling-screens.test.tsx`, `test/dispatch-bar.test.tsx`, `test/audiobook-motion.test.tsx`, `test/cost-label.test.ts`; SPEC-021 |
| Local H3 reference video | providers `src/comfyui/h3-reference-recipe.ts`, `reference-inputs.ts`, `clients/comfyui.ts`; contracts `reference-budget.ts`, `reference-prompt.ts`, `audio-reference.ts`; coordinator `media/prepare-references.ts`, `media/reference-media.ts`, `bench/service.ts` and queue preparation | providers `test/h3-reference.test.ts`; coordinator `test/media/reference-media.test.ts`, `test/bench/bench.test.ts`, `test/queue/dispatcher.test.ts`; [setup and GPU smoke check](h3-reference-video.md) |
| Local Pika H3 Flex | providers `src/comfyui/pika-h3-flex-recipe.ts` authors the four bounded FL2VA/Ref2VA presets, weight pins and manifest projections; existing shared setup, queue and Bench own execution | providers `test/pika-h3-flex.test.ts`; coordinator `test/bench/pika-h3-flex.test.ts`; desktop `scripts/smoke-pika-h3-flex.mjs`; [setup and measured envelope](pika-h3-flex.md); SPEC-021 |
| Writing/chat | client `src/components/conversation.tsx` (shared world/production transcript), `inline-markdown.tsx` (reply formatting); coordinator `src/harness/v2-launch.ts`, `harness/authoring.ts`, `world-chat/`; adapter packages | client `test/world-chat-fidelity.test.tsx`, `test/inline-markdown.test.tsx`; adapter `test/`; coordinator `test/world-chat/` |
| OpenCode v2 release pin | adapter-opencode `src/discovery.ts` accepts only 2.2.5 under `opencode2` or `opencode`; `src/v2/` owns authenticated `/api/info` and permission `decision` payloads; desktop `runtime-sources.json` and `scripts/prepare-opencode2.mjs` stage the same release | adapter `test/v2-adapter.test.ts`, opt-in `test/v2-input-protocol.test.ts`, `test/v2-engine-defaults-protocol.test.ts`, `test/v2-profile-upgrade-protocol.test.ts` and `test/live-credential-store.test.ts`; coordinator `test/v2-launch.test.ts`; [qualification commands](testing.md#writing-engines-and-model-control) |
| OpenCode owned launch environment | coordinator `harness/v2-launch.ts` gives discovery probes and the server one isolated home/config/data/state/cache environment. It removes inherited `OPENCODE_*`/`OTEL_*` controls and disables native auto-update/SDK telemetry; explicit executable paths still use Arke's profile. `credentialEnvPatch` supplies managed keys separately. This is configuration isolation, not native log/DB erasure or HTTP trace-header removal. | adapter `test/v2-adapter.test.ts` covers configured/PATH/bundled probe environments; coordinator `test/v2-launch.test.ts` covers parent-env preservation and optional actual native startup with poisoned synthetic personal DB/config/cache controls. |
| Additional conversation input (#1138, queue-only) | contracts `src/world-chat-input.ts`; coordinator `src/world-chat/input-journal.ts`, `input-fold.ts`, `input-recovery.ts`, `run.ts` (`sendQueued`) and `application/conversation-inputs.ts` serialize admission, Stop and FIFO advancement. Client `components/conversation-inputs.tsx` owns Send next/Remove/Continue and per-window receipt recovery; schema 121 protects effort and selective Continue routing. Native steering remains deferred. See [conversation inputs](conversation-inputs.md) | coordinator `test/application/conversation-inputs.test.ts`, `test/world-chat/input-journal.test.ts`, `run.test.ts`, `test/harness/model-routing.test.ts`; client `test/conversation-inputs.test.tsx`, `composer.test.tsx`; opt-in native probes adapter-codex `test/steering-protocol.test.ts`, adapter-opencode `test/v2-input-protocol.test.ts` |
| Durable chat reply publication (#2802) | coordinator `world-chat/run.ts` publishes the validated, saved turn through `onTurnSaved` before action binding; `fold.ts`/`project.ts` derive non-actionable Preparing placeholders from unbound durable intents, replaced by cards or refusal text. Client `components/conversation.tsx` shares their rendering across world and production threads. | coordinator `test/world-chat/run.test.ts`; client `test/conversation-preparing.test.tsx`; SPEC-050 R-3/R-5 amendment |
| What Arke is told it can prepare | `world-chat/model-action-input.ts` catches a whole-script replacement paired with commands on the same scene before cards are prepared. `action-sequencing.ts` groups independent scene commands on one card. Coordinator `src/world-chat/action-guide.ts` renders each turn's "Actions you can prepare" from contracts `ModelWorldChatActionSchema`, `WORLD_ACTION_DESCRIPTIONS` and the drift-tested examples in `src/world-chat.ts`, plus the registry's `worldChatActionDescriptor` for card family, reads and support; full fields/examples only for the thread’s prioritised kinds, with all other kinds retaining names, required reads and availability; collapsed to compact entries past a fifth of the turn budget, with the leased `describe_action` read for the rest (#2802). A new model action needs a description or contracts will not compile | coordinator `test/world-chat/action-guide.test.ts`, `test/world-chat/retrieval.test.ts`, `test/world-chat/run.test.ts`; SPEC-050 R-1..R-6, issue 1404 |
| What conversation can actually reach | coordinator `src/arke-actions/registry.ts` names each supported command's `reachedBy` model kinds or typed turn-result channels; commands with no path carry `no-model-action`. Its `conversationSchema` projects only the command variants those paths support, while the transport schema retains human controls. `src/world-chat/model-action-input.ts` rejects execution-blocked kinds before turn completion or preparation; `actions.ts` also refuses copying reviewed visual facts on chat duplication and rechecks old pending shared-resource cards. Contracts `world-chat-actions.ts` removes visual facts from chat insert/edit commands while retaining the structural schema for old prepared cards. `arke-actions/lifecycle.ts` stales cards with recognized obsolete permission labels, without executing them. Human scene controls retain the shared scene vocabulary | coordinator `test/arke-actions.test.ts`, `test/world-chat/turn-result.test.ts`, `test/world-chat/actions.test.ts`; contracts `test/world-chat-actions.test.ts`; SPEC-050 R-7..R-10, SPEC-051 R-46..R-48; issues 1405, 1421 |
| Production Chat contexts and state reads | contracts `world-chat.ts` defines shot, Stage, takes, Generate and Cut entry kinds; client docks carry their subject and per-turn selection. Coordinator `world-chat/action-guide.ts` orders relevant actions and names the editor-request timeline read. `context.ts` and `run.ts` render bounded current action receipts. `production-reads.ts` owns safe durable frame-run projections and performance, voice-sample, audio-cut and editor-history fences; `application/conversation-runs.ts` supplies world-owned reads. New entry kinds lazily raise schema 50 before conversation creation | coordinator `test/world-chat/production-contexts.test.ts`, `test/world-chat/run.test.ts`, `test/world/schema-version.test.ts`; client `test/scene-workspace-dock.test.tsx`; SPEC-051 R-37, R-41..45; issue 1414 |
| World Chat generation quotes | coordinator `world-chat/generation-quotes.ts` owns durable full-input quotes, expiry, reference hashes and admission recovery; `image-generation.ts` reuses kit/key-art/master-look compilers and adds pending prop-state images; `build-generation.ts` consumes the founding service's quoted retry, preserving its original installation decision. `coordinator.ts` composes Bench reservations with the same seam; cast audio is resolved read-only until approval. `target-reads.ts` serves `list_build_items` with complete fenced item keys. Voice audition remains execution-blocked | coordinator `test/world-chat/generation-quotes.test.ts`, `test/world-chat/actions.test.ts`, `test/world-chat/retrieval.test.ts`, `test/bench/conversation-quotes.test.ts`, `test/audio/performances.test.ts`, `test/world/founding-build.test.ts`; SPEC-050 R-11..R-16, R-19, R-20; issue 1406 |
| Bench from World Chat | coordinator `bench/chat-session.ts` compiles approval-only sessions and typed reference composers; `bench/chat-reads.ts` supplies complete, paged Bench and public route projections; `bench/chat-controls.ts` owns fenced Keep/Select/Discard and production-filing recovery; `bench/chat-voice.ts` pins recordings and discloses upload consent before admission. Route reads and quotes share runtime eligibility; `list_voices` includes public selectable catalogue targets. `coordinator.ts` shares human session/take locks and durable generation admission; `world-chat/service.ts` protects attachment bytes used by Bench. Client `screens/bench.tsx` opens a session conversation, including selected take context | coordinator `test/bench/chat.test.ts`, `test/bench/conversation-quotes.test.ts`, `test/bench/subject-coordinator.test.ts`, `test/world-chat/generation-quotes.test.ts`; contracts `test/world-chat-actions.test.ts`; client `test/bench-subject-session.test.tsx`; SPEC-050 R-21..R-28, SPEC-002 schema 51; issue 1408 |
| Production Chat shot generation and filing | coordinator `world-chat/production-generation.ts` reuses the production Bench compiler for quoted shot/board jobs; `generation-quotes.ts` pins image/video bytes and holds uncertain admission for Activity. Normal `takes/arrival.ts` files unselected candidates, with deterministic quoted take/segment recovery. `world-chat/production-take-filing.ts` freezes a completed Bench result and destination for explicit acceptance through `bench/filing.ts`, sharing the human Bench take lock. `actions.ts` exposes generation, filing and frame clearing; `coordinator.ts` composes the services | coordinator `test/world-chat/production-generation.test.ts`, `test/world-chat/production-take-filing.test.ts`, `test/world-chat/actions.test.ts`; contracts `test/schemas.test.ts`; SPEC-051 R-4..R-7, R-11..R-13; issue 1415 |
| A board's segments cut at its picture's cuts | coordinator `takes/board-cuts.ts`: `measureBoardCuts` reads a board's picture as the take checks read one and places each cut on the clip's own frames, `matchBoundaries` pairs the plan's boundaries with cuts one to one within 1.5 s, and `boardSegmentBounds` keeps the plan's second where a boundary has no single cut. `takes/arrival.ts` reads a landed board before the gate; `bench/filing.ts` reads a Bench board from the bytes it files. Contracts `board-segments.ts`: each segment's `params.segmentCut` (plan, edges, `replaces`), `currentPassSegments` and `segmentPlanEdges`. `takes/review.ts` `recutPass` files new segments beside the old, and `acceptPass` cuts a board first when given its cuts; `takes/checks.ts` says an edge kept on the plan. Studio `recut-board` from the take checks list; Arke through the take-review card on a board's clip | coordinator `test/takes/board-cuts.test.ts`, `test/media/board-cuts-native.test.ts`, `test/takes/checks.test.ts`, `test/bench/subject.test.ts`, `test/world-chat/actions.test.ts`; client `test/take-checks.test.tsx`; SPEC-013 R-4 amendment; issue 3410 |
| A clip's shots on its card, and a board asked for as one clip | contracts `planning.ts`: `clipStoryboard` derives a row a shot (seconds, camera, line, action) and `assembleBoardPrompt` with `capability: "video"` writes a board's clip brief in a pass's words; `arke-actions.ts` `ArkeGenerationShotSchema` is the row on the sealed card body. Coordinator `world-chat/production-generation.ts` compiles the rows with the quote, with a picture only where that shot's frame rides, and `bench/subject.ts` opens a board with the clip brief. Client `components/generation-card-body.tsx` `GenerationStoryboard` draws them on the card and on the production canvas | coordinator `test/productions/planning.test.ts`, `test/world-chat/production-generation.test.ts`, `test/bench/subject.test.ts`; client `test/production-card-media.test.tsx`; SPEC-041 R-75a; SPEC-012 §2.8 |
| Production Chat dialogue and sound | coordinator `world-chat/production-audio-generation.ts` seals native voice-line, performance, table-read and character sample requests; `production-performance.ts` fences native duration/placement/selection commands; `production-audio-cue.ts` resolves an approved dependency or immutable audio source and stages the ordinary human editor request. `bench/chat-session.ts` creates production music/ambience sessions on approval; contracts `bench.ts` records audio ownership independently of visual filing. Typed audio edits reuse timeline commands. `human-decisions.ts` projects generated performance review and client `components/performance-review.tsx` sends native fenced human commands. New persisted chat audio and production Bench audio require schema 57 | coordinator `test/world-chat/production-audio.test.ts`, `test/bench/chat.test.ts`, `test/audio/performance-generation.test.ts`, `test/audio/performances.test.ts`, `test/audio/table-read.test.ts`; contracts `test/world-chat-actions.test.ts`, `test/bench.test.ts`; client `test/human-decisions.test.tsx`; SPEC-051 R-24..R-31, D5; issue #1419 |
| Dialogue subtitle drafts | Coordinator `productions/transcription.ts` extracts audible dialogue and `productions/transcribed-cues.ts` groups the complete recognition into editable cues. Overlapping lines keep their clip and speaker. Measured and estimated timing appear in the subtitle inspector. World schema 177 protects cue provenance. | coordinator `test/productions/transcribed-cues.test.ts`, `test/world-chat/actions.test.ts`; SPEC-038 R-25..R-26 |
| Scene assembly reads (#3838) | Coordinator `world-chat/target-reads.ts` and contracts `timeline.ts` share `isSceneBed`. `world-chat/actions.ts` accepts the scoped sound inventory only for the same production and ordered scenes. A complete inventory remains valid. |
| Film workflow (#3833) | Scene workspace owns the opt-in film tabs. `scene-workspace/film-review.tsx` reuses the saved Cut player, performance, layout, approval and take components. `scene-dialogue-assembly.ts` places missing readings without rebuilding an existing Picture lane. `screens/scene-reference.ts` checks the scene link and carries the film’s image choice into the cast and room pickers. |
| Scene animatic in Production Chat (#3829) | Coordinator `world-chat/animatic-read.ts` builds `get_scene_animatic` from the same saved range, approval comparison, repairs and group suggestions as Take Score timing. Contracts `take-direction.ts` supplies `takeReferenceChecks` to Animatic and the read. The `take-reference` rows carry setup advice before and after layout. They affect the read revision and leave approval unchanged. After approval, `sceneFootageIssue` and `finalSceneForReview` check the working Cut. The first footage issue and final review status are part of the paged `:animatic` read fence. `prepare_take_score` reuses local `inspectTakeScore` and returns counts and an estimate. `get_returned_take_review` reads the matching Topview review. `world-chat/fold.ts` projects the last film read from the saved turn. `conversation.tsx` opens that scene, group or return. `editor-take-request.tsx` rechecks the group against the original digest before price review. Live pricing, approval, sending and selection stay with the director. |
| Production Chat whole cut | coordinator `world-chat/production-timeline.ts` compiles ordered scene assembly and picture overlay placement/move/split/rejoin/removal into ordinary editor requests, bounds measured video windows, and fences exact history and local Voxa transcription cards. Rejoin removes an empty split track. `productions/transcription.ts` is the shared native/chat audible-window subtitle draft service; `arke-actions/lifecycle.ts` calls the transcription adapter’s idempotent `settleFailed` only after failure is durable and retries cleanup on recovery. Client `components/timeline-card-history.tsx` exposes only a completed card’s exact top Undo/Redo entry; command cards show the proposed picture strip. Durable transcription/history cards and strip projections require schema 58 | coordinator `test/world-chat/actions.test.ts` (production whole cut), `test/arke-actions/lifecycle.test.ts`, `test/productions/editor-requests.test.ts`; contracts `test/timeline-commands.test.ts`; client `test/timeline-card-history.test.ts`; SPEC-051 R-32..R-37, SPEC-037 R-24..R-25, SPEC-041 R-44; issue #1420 |
| Production Chat frame runs and scene plans | coordinator `world-chat/production-batch.ts` quotes the existing `productions/frame-run.ts` and `productions/plans.ts` compilers, then persists the approved authority with pinned references before its driver enqueues. Pause/cancel carry durable conversation completion proof; resume/step retry/cell retry use fresh generation cards. Plan continuation and price reconfirmation remain human controls. `target-reads.ts` exposes safe run/step linkage and plan records with folded state; `plans.ts` provides the shared disk observation fence. `coordinator.ts` composes routing and cast audio and settles live cards; legacy `dispatch-scene` refuses in favour of planned dispatch | coordinator `test/world-chat/production-batch.test.ts`, `test/productions/frame-run.test.ts`, `test/productions/dispatch-plans.test.ts`, `test/arke-actions/review-regressions.test.ts`, `test/dispatch-refusal.test.ts`; SPEC-051 R-8..R-10; issue 1416 |
| Develop and Overview on touch | client `screens/develop-responsive.css`, `production-overview.tsx`, `components/conversation.tsx`, `composer.tsx` and `lib/keyboard-inset.ts` own turn 171's cards, sheets, Return behavior and held bars. `production-studio.css` constrains the resting notes track and portal slot; `conversation.tsx` owns the local notes disclosure (#1926), retaining the existing proposal and recovery controls. Paired browsers send bounded device bytes with `world-chat-upload` through the existing authenticated session; coordinator reuses the private conversation attachment writer. `ProseReadSource.act` addresses one Overview act through authoritative prose reading. | client `test/develop-layout.test.tsx`, `scripts/smoke-develop-layout.mjs`; contracts `test/browser-attachment.test.ts`; coordinator `test/world-chat/browser-upload.test.ts`, `test/remote-access.test.ts`, `test/voice/page-read.test.ts`; issue 1361 |
| Screen adaptation checkpoints | contracts `src/screen-adaptation-draft.ts` owns the five proposal and decision shapes. Coordinator `src/productions/setup-adaptation.ts` validates author decisions and maps the accepted season or film movements to the setup outline. Client `src/components/screen-adaptation-checkpoints.tsx` renders current proposals and accepted steps. | contracts `test/screen-adaptation.test.ts`, coordinator `test/productions/setup-run.test.ts`, client `test/production-setup.test.tsx` |
| Production setup | coordinator `src/productions/setup.ts`, `setup-brief.ts`, `setup-plan.ts`; contracts `src/production-setup.ts` owns updates from chat and controls, `production-creation.ts` owns shared microdrama delivery defaults; client `src/screens/production-setup.tsx` | contracts `test/production-setup.test.ts`; coordinator `test/productions/setup-run.test.ts`; client `test/production-setup.test.tsx` |
| Screen adaptation records (SPEC-052) | Coordinator `src/productions/screen-adaptation.ts` freezes approved film movements, episodes and scene citations. `ops.ts` keeps the exact cited chapter text with the production. Later scene citations use the existing `edit-scene` command. Arke reads the accepted plan with `get_production` and section `adaptation`. | Coordinator `test/productions/screen-adaptation.test.ts` |
| Screen source review | Client `src/components/screen-source-notice.tsx` flags changed or removed chapters on episodes and scenes. Coordinator `src/productions/screen-source-review.ts` checks both revisions and saves the author’s Keep decision. | Client `test/screen-source-review.test.tsx` and coordinator `test/productions/screen-source-review.test.ts` |
| Authoring skill documents | contracts `src/skills.ts` selects metadata; coordinator `src/harness/skills.ts` reads shipped `harness/skills/*.md` during `session-files.ts` preparation; desktop `scripts/build.mjs` copies them to `dist/skills` | coordinator `test/harness/skills.test.ts`; contracts `test/skills.test.ts`; adapter session tests |
| Craft skills (design turn 286) | contracts `src/craft-skills.ts` lists them and `CRAFT_SKILLS_LINE`, which every video thread carries beside `FILM_DIRECTION_CRAFT` (`world-chat/entry-context.ts`); World Chat reads a body with `read_skill` (`world-query.ts` `WORLD_CHAT_TOOLS`, `retrieval.ts`, `lease.ts`), loaded by `loadCraftSkill` from the same shipped `harness/skills/` | coordinator `test/harness/skills.test.ts`, `test/world-chat/retrieval.test.ts`, `test/world-chat/entry-context.test.ts`; contracts `test/craft-skills.test.ts`, `test/film-direction.test.ts` |
| A scene's script against its chapter (issue 3509) | coordinator `productions/script-against-chapter.ts` (`scriptAgainstChapter`: each line the chapter quotes found, changed or missing in the script's blocks, loosely by `spokenWords`, and the narration that reports talk); World Chat reads it with `get_script_against_chapter` (`world-chat/target-reads.ts`, `target-tool-catalog.ts`), fenced on the script and the chapter, which `currentWorldObservation` in `world-chat/actions.ts` re-observes; the `screen-dialogue` skill says how a re-adaptation uses it | coordinator `test/productions/script-against-chapter.test.ts`, `test/world-chat/script-against-chapter.test.ts`, `test/harness/skills.test.ts` |
| Harness/model controls (#1122) | contracts `src/harness-models.ts` resolves canonical references/legacy ids; coordinator `src/harness/model-catalog.ts`, `model-validation.ts`, `v2-launch.ts`; client `src/components/harness-models.tsx` resolves the inherited writer for New World, production setup and chat. `conversation.tsx` keeps a missing model’s replacement in the open conversation (#3868). Agents uses the same catalogue | contracts `test/harness-models.test.ts`; coordinator `test/harness/`; client `test/harness-model-controls.test.tsx` |
| Writing helper deadlines | coordinator `harness/session-files.ts` returns the prepared session/agent model and assigns its turn allowance; Canon Ask, artifact extraction, prose derivation and conversation summarisation keep the ten-minute Ollama allowance regardless of adapter, with their hosted defaults and clock overrides preserved | coordinator `test/harness/session-files.test.ts`, `test/world-chat/summarisation.test.ts`, `test/canon/ask.test.ts`, `test/productions/continuity.test.ts`, `test/artifacts/extractor.test.ts`; SPEC-005 native-discovery amendment |
| Local models in the bundled harness (#1699) | OpenCode v2 2.2.5 natively discovers Ollama completion models and capabilities; coordinator `coordinator.ts` periodically refreshes the authoritative harness catalogue for open pickers and waits for discovery/auth readiness before choosing a keyless local default. Contracts `provider.ts` shares the existing Ollama LLM health gate with coordinator `harness/model-catalog.ts` for automatic, explicit and saved choices, including unmanifested native models. No periodic Studio model-list profile writer or optional Arke engine remains. `harness/v2-launch.ts` retires recognizable generated inventory once before launch; contracts `settings.ts` replaces the retired engine preference while preserving executable paths. Downloads, direct Ollama jobs and GPU coordination stay in providers/coordinator | adapter `test/v2-input-protocol.test.ts` with the staged binary; coordinator `test/v2-launch.test.ts`, `test/harness/model-routing.test.ts`, `test/harness/model-catalog.test.ts`, `test/local-gpu.test.ts`; contracts `test/harness-models.test.ts` |
| OpenCode Copilot session readiness (#1696, #1709) | adapter `src/v2/model-readiness.ts` checks the new session location's selected/default Copilot route before `opencode-v2-adapter.ts` publishes its id; exact-pin native Anthropic/messages or resolved Copilot chat/responses endpoint, bounded catalogue polling, caller cancellation and unpublished-session retirement, without prompt replay or changes to credentials/model selection | adapter `test/v2-model-readiness.test.ts`, `test/v2-adapter.test.ts`, opt-in native `test/v2-copilot-protocol.test.ts` with delayed synthetic discovery and a local Claude response; coordinator `test/harness/session-files.test.ts`; SPEC-005 session-readiness amendment |
| Codex app-server | `packages/adapter-codex/src/`: discovery/version floor, private stdio RPC, normalized session events, bounded process recovery and per-model context limits; file tools, world queries and the pinned-root confinement they run under are in the shared `packages/confined-tools/src/` (`confined-files.ts` pins directory handles, with `windows-files.ts` executing Windows operations inside the process that holds the pins), and `tools.ts` here maps them to Codex's dynamic-tool shapes; coordinator `src/harness/owned-child.ts` records, leashes and reaps the stdio process/helpers, with a synchronous process-group/tree backstop for abrupt host exit | `packages/adapter-codex/test/`, including opt-in real-binary protocol check, run through the shared tools unchanged; `packages/confined-tools/test/` for the harness-neutral shapes; coordinator `test/harness/owned-child.test.ts`, including real abrupt-host-exit fixtures |
| Codex image provider | adapter-codex `src/codex-adapter.ts` (`imageStatus`, bounded `generateImage`: ephemeral thread, inline reference, `thread/unsubscribe`); providers `src/clients/codex.ts` (injected runner, absent without one), `src/manifest-data.ts` (`codex-image`, one reference, provider-selected dimensions); contracts `src/manifest.ts`, `src/take.ts`, `src/audiobook-illustrate.ts` (included-plan estimates, quotes and receipts), `src/activity.ts` (plan attempts apart from billed spend); coordinator `src/coordinator.ts` (background startup probe, validated external sign-in for founding), `src/harness/v2-launch.ts` (lazy runner in dev, Node and desktop hosts, awaited shutdown), `src/queue/dispatcher.ts` (included-plan ledger, uncertain allowance disclosure), `src/world-chat/generation-quotes.ts`, `src/application/story-media.ts` (page illustration admission); client `settings-providers.tsx`, shared dispatch controls and Activity | adapter-codex `test/adapter.test.ts`; providers `test/codex-client.test.ts`, `test/manifest.test.ts`; contracts `test/provider-plans.test.ts`; coordinator `test/harness/codex-image-runner.test.ts`, `test/spec008/codex-image-startup.test.ts`, `test/queue/dispatcher.test.ts`, `test/world-chat/generation-quotes.test.ts`; client provider, dispatch, queue-receipt, Bench, founding and audiobook picture tests |
| Conversational video setup | contracts `production-setup.ts`, `production-creation.ts`, `production-narrative.ts`; coordinator `productions/setup*.ts`, `productions/ops.ts`, `productions/narrative.ts`; client `screens/production-setup.tsx`, `production-narrative.tsx`, `components/production-setup-outline.tsx`, saved outline in `components/production-studio.tsx` and `conversation.tsx` | contracts `test/production-setup.test.ts`; coordinator `test/productions/setup*.test.ts`; client `test/production-setup.test.tsx`; desktop [`scripts/smoke-production-setup.mjs`](testing.md#conversational-video-production-setup) |
| Production scene/plan | client `src/screens/production-story.tsx` (`ScenesScreen`, `SceneDetailScreen`), `screens/scene-workspace/` (`workspace.tsx` owns the scene page — shared selection, `Score · Storyboard · Flow · Plan · Preview`, a film opening on its Score unless the person last chose the Storyboard, the desktop Grid-first List/Grid choice, both remembered in `lib/storyboard-layout.ts`; `score.tsx` draws the Score ([turns 291 and 292](../../design-system/Arke%20Studio.dc.html#t292), epic 3511) from contracts `arke-score.ts`'s `sceneScore`, a view over the script blocks, shots and boards and the scene's own `score` record (contracts `score-record.ts`: going in, people, beats, line staves keyed by block, set-ups, locks, sound; written only by the `set-score` scene command's bounded patch, `editScore` in `scene-operations.ts`; the first scene carrying one raises the world to schema 175, coordinator `scene-record.ts` `SCENE_SCORE_SCHEMA_VERSION`), never a copy of them; `score-direct.tsx` draws its Direct view (one beat on its clock: `ScoreLanes` for the cut, the lines, where each person looks and the sound on one ruler, a chosen line's staves written on a press, the locks and nots as chips) over contracts `score-clock.ts`'s `scoreClock`; `score-sound.tsx` draws its Sound view ([turn 294](../../design-system/Arke%20Studio.dc.html#t294), steps 1 to 5 of its build), offered once the scene has a stretch of the cut: contracts `score-sound.ts`'s `sceneSoundBoard` puts the scene's cut on its own clock, each shot with its set-up, and each speaker's lines in the shots that play them, outlined until cues time them; cues are the Score record's `spots` (`score-record.ts`, schema 195), each kept in its take's own seconds and placed through each clip's `clipTakeClock`, written by hand from the Sound view's panel through `set-score`, or by Arke's Spot scene card: its `set-score` carries spots without who placed them (`ChatSetScorePatchSchema`; an adaptation's `ChatScorePatchSchema` carries none), coordinator `world-chat/action-sequencing.ts`'s `arkeSceneCommand` stamps them Arke's and `spottingCard` titles the card and counts its lanes, the Sound view outlines a waiting card's cues, and Arke reads the board from `get_scene_sound` (`world-chat/scene-sound-read.ts` over contracts `soundBoardRead`) with craft skill `sound-spotting`; the scene's dub is Arke's `production-audio-generation` operation `dub` (Dub scene N, with the Sound view's Dub scene press asking for it): contracts `score-dub.ts` makes its prompt from the cues by code (`scoreDubPlan`, parts cut at a shot, at most three minutes each) and its picture's cut (`dubPictureTimeline`, the base track with its own sound), coordinator `productions/scene-dub.ts` draws each part when the card is priced and files each part as it lands (artifact `source: "dub"`, schema 196), sent through the `scene-dub` capability to FAL's `seed-audio-1.5-dub` row (providers `clients/fal.ts` `submitDub`); the dub back, the Sound view's Lay on Cut press (client `scene-workspace/lay-dub.tsx`, command `lay-dub-on-cut` answered as `dub.laid`) has coordinator `productions/lay-dub.ts` split each part through FAL's `seed-audio-1.5-separation` row (`sound-separation`, `submitSeparation`, each track named with its type and description by contracts `score-dub-cut.ts`'s `stemFileName`), sort the tracks into voices, effects and room (`dubStemLane`), file each lane (artifact `source: "stem"`, `kept`, schema 198) and lay them with `layDubCommands` as one edit, the takes' sound muted; once split, the Sound view asks for the checks (`useDubCheck`, command `check-dub` answered as `dub.checked`), which coordinator `productions/dub-check.ts` measures from the lanes on this machine (voiced stretches, pitch against each speaker's voice, words through Voxa's transcriber where there is one, onsets from `song-map.ts`'s `onsetCurve`) and contracts `score-dub-check.ts` judges (`judgeEffect`, `wordsMatch`, `voiceMatches`, `dubCheckCount`): a heard cue ticked, an effect off its frame by how much; an effect off its frame is moved onto it from its cue panel's Heard row (command `move-dub-effect` answered as `dub.moved`): `dub-check.ts`'s `moveDubEffect` splits the effects lane's clip round the sound and moves the piece with contracts `moveDubPieceCommands`, and the check reads effects where the Cut plays them (`lanePieces`, `placedOnsets`), a moved one tagged with the frames it was off; the check also returns each lane's level every 0.1 s, which the board draws under its cues (`Wave`, the board taller once drawn), and the head's Dub | Original and Watch (command `watch-scene-sound` answered as `scene.watch`) have coordinator `productions/scene-watch.ts` draw the scene's stretch of the Cut, as it plays or from contracts `originalSoundTimeline` (the dub's lanes off, its takes unmuted), to play above the board; a shot's picture on the Score is `boards.ts`'s `shotPicturePath`, its frame else its accepted take's own; `shot-direction.tsx` owns a shot's Direction tab (`Shot · Direction · Stage`, `?view=direction`): the story editor writing the shot in the Score's form (contracts `shot-direction.ts` writes the document and reads it back into one `set-score` patch, a beat read from the boards recorded with the scene's others by `arke-score.ts`'s `scoreBeatPatch`), its `/` blocks (the `Direction` slash group), Arke's pending Score in grey (`lib/score-proposal.ts`), and the rail with the shot's clock, locks, before-the-shot checks (`lib/shot-checks.ts`, shared with Generate), Make take, and the shot's newest take come back with Accept and Retake, a retake starting from a note put to Arke; contracts `score-prompt.ts` is the translator (`scorePromptFor`, `scoreShotPrompt`): a scored shot's clip prompt made from its Score by code, in the order that worked on Wan 3.0; coordinator `bench/subject.ts` sends it for a shot's clip where the Score directs it (a prompt written by hand still wins), and client `components/score-sent.tsx` shows what a take was sent on Generate's bench; contracts `score-checks.ts` (`scoreBeforeChecks`, via `before-shot.ts`'s `score` input and `score-prompt.ts`'s `shotScoreAsk`): staves, turn, looks and locks before a shot; coordinator `world-chat/take-strip.ts` gives a take's look the beat's intent and the locks; client `score.tsx`'s `ScoreStart` (Adapt a chapter), `components/score-card.tsx` (a Score card's summary); `replace-script` carries `score` (coordinator `world-chat/production-authoring.ts`, `scoreWithin`); craft skills `directing-performance` v5 and `continuity-across-cuts` v24 teach the Score; phone cards and a Fold starting in List; `flow.tsx` fits the existing graph once on fullscreen entry and restores working pan/zoom on exit; `rows.tsx` owns the row and the card, the script typed on them and the doors to the page; `shot-page.tsx` owns the shot page at `scenes/:sceneId/shots/:shotId` — the filmstrip, `Shot · Direction · Stage`, the frame beside `shot-fields.tsx`'s eight sections, the dock about the shot, and on a desktop the Stage as its own workspace whose head is the page's one line while the title block, filmstrip, footer and dock step away (turn 231a); `scene-writer.ts` is the one scene writer both pages share, `boards.ts`'s `shotFramePath` the one frame resolution, `mentions.tsx` the script's words for both editors (a mention read as its name, written as its token); `frame-actions.tsx` owns the image toolbar and touch action sheet (including move/insert); `responsive-chrome.tsx` owns the phone back row, assistant sheet/drawer, rename and Stage inspector sheet; `responsive.css` applies [turn 168](../../design-system/Arke%20Studio.dc.html#t168), while touch Flow reads as a list and Stage delegates orbit/pan/pinch to OrbitControls; `workspace.css` and `shot-page.css` apply [design turns 138 and 145](../../design-system/Arke%20Studio.dc.html#t145)); coordinator `src/productions/scene-commands.ts` (shared blocking validates inheriting shots atomically and names any invalidated shot; complete private blocking stays independent), `plans.ts`, `frame-run.ts`; contracts `src/scene.ts`, `planning.ts`, `pass-compiler.ts` | coordinator `test/productions/pass-compiler.test.ts`; contracts `test/arke-score.test.ts`, `test/score-record.test.ts`, `test/score-clock.test.ts`, `test/shot-direction.test.ts`, `test/score-prompt.test.ts`, `test/score-checks.test.ts`; coordinator `test/productions/scene-score.test.ts`, `test/productions/score-prompt.test.ts`; client `test/scene-score.test.tsx`, `test/scene-score-direct.test.tsx`, `test/score-sound.test.tsx` (contracts `test/score-sound.test.ts`; coordinator `test/world-chat/scene-sound-read.test.ts`; the dub: contracts `test/score-dub.test.ts`, coordinator `test/productions/scene-dub.test.ts`, providers `test/seed-audio-dub.test.ts`, client `test/scene-dub-card.test.tsx`; Lay on Cut and its checks: coordinator `test/productions/lay-dub.test.ts`, providers `test/seed-audio-split.test.ts`, contracts `test/score-dub-check.test.ts`), `test/shot-direction.test.tsx`, `test/score-sent.test.tsx`, `test/scene-score-arke.test.tsx` (suites written for the other tabs open on the Storyboard through `test/scene-opens-on-storyboard.ts`), `test/scene-workspace.test.tsx`, `shot-page.test.tsx`, `scene-workspace-rows.test.tsx`, `scene-workspace-toolbar.test.tsx`, `scene-frame-actions.test.tsx`, `frame-run.test.tsx`, `scenes-layout.test.tsx`; `scripts/smoke-scenes-layout.mjs` |
| Seasons, episode detail, setup and the map on touch | client `screens/season-responsive.css`, shared `components/arke-edge.tsx`, `development.tsx`, `production-setup.tsx` and `branch-map.tsx` own turn 172: persistent conversation drawers, episode menus and promises, setup outline sheet, phone choice forms and two-pointer canvas zoom. Contracts `ProseReadSource` addresses episode promises; coordinator `voice/service.ts` reads their current saved version. The shared interactive player holds touch chrome and enlarges its controls. | client `test/season-layout.test.tsx`, `scripts/smoke-season-layout.mjs`, existing development / setup / branch / player tests; coordinator `test/voice/service.test.ts`; issue 1364 |
| Interactive video / branch map | client `src/screens/branch-map.tsx` (the canvas: cards where `layoutRouting` puts them, curves dashed until walked, the tray of scenes on no route, zoom and fit, the findings count as a selection, the Inspector above the docked Arke for findings, a choice, a scene or a new choice, drag from a card's out-port to draw one, the removal that names what it breaks, day one's start picker, and the preview over the window), `components/interactive-player.tsx` (mounts the shared player), `lib/branch-map.ts` (`mapGeometry`, `edgePath`, `findingRows`, `findingCounts`, `removalConsequences`, `choiceIdFor`), `branch-map.css`, `lib/store.ts` `sendRoutingCommand`; contracts `src/routing.ts` (`RoutingSchema`, `routingFindings`, `layoutRouting`), `world-chat-actions.ts` `RoutingCommandSchema`, the `routing-command` frame; coordinator `src/productions/interactive.ts` (`applyRoutingCommandOnDisk` reads the file, applies one command and commits in a single store operation, serialised with every other writer, refusing scenes the production no longer has; `saveRouting`, evidence, findings, canon promotion, `exportInteractive`, whose `player.html` inlines the shared player) and the `routing-command` case in `coordinator.ts`; the player itself is contracts `src/interactive-player.js` (plain JavaScript, one module for the preview and the package) with its types in `interactive-player.d.ts` and the exporter's copy in `interactive-player-source.ts`, kept identical by `scripts/interactive-player-source.mjs` (lint runs `--check`); [design turns 156 and 157](../../design-system/Arke%20Studio.dc.html#t157) | client `test/branch-map.test.tsx`, `test/branch-map-canvas.test.tsx`, `test/branch-map-geometry.test.ts`; client `test/interactive-player.test.ts`; contracts `test/routing.test.ts`; coordinator `test/productions/interactive.test.ts`, `test/productions/routing-command.test.ts` |
| Visual novel (interactive, read as beats) | contracts `src/production-shape.ts` (`VISUAL_NOVEL_KIND`; `playsAsBeats`, branching, image dispatch), `src/beats.ts` (`sceneBeats` walks a scene as the table read does — one beat per covered block, narration for action blocks and speakerless voice-over, a picture-only beat where a shot covers nothing — plus `beatPlayback`, `beatPictureShotId` and `playerBeats`, which the preview and the export both build their beats with), `src/scene.ts` `Shot.beat` (advance, hold, motion, same picture; clearable through `edit-shot`), `src/rehearsal.ts` `deriveRehearsalLines(…, { narration })`; client `src/screens/world.tsx` (`INTERACTIVE_KIND_CHOICES` at the `CHOOSE` door), `scene-workspace/workspace.tsx` and `rows.tsx` (Beats, the lines on each row, Voice lines), `scene-workspace/beats.tsx` (`BeatLines`, `VoiceLinesControl`, `SceneBeatPreview`), `scene-workspace/shot-fields.tsx` (the Beat card), `scene-workspace/table-read.ts` (`useTableReadPlan`, shared with Preview's Play lines; `useProductionVoiceFiles` for a preview), `branch-map.tsx` (`scenePlayerBeats`, `beatPreviewOptions`); coordinator `src/audio/table-read.ts` (`planTableRead` plans narration in the narrator's voice) with `tableReadNarrator` in `coordinator.ts`, and `src/productions/interactive.ts` `exportBeats` (pictures once, prepared voices, beats in the manifest); the beat scene is the shared player's own, in contracts `src/interactive-player.js`; [design turn 174](../../design-system/Arke%20Studio.dc.html#t174) | contracts `test/beats.test.ts`, `test/production-shape.test.ts`; client `test/visual-novel-beats.test.tsx`, `test/branch-map-beats.test.tsx`, `test/interactive-player.test.ts`, `test/new-production-steps.test.tsx`; coordinator `test/audio/table-read.test.ts`, `test/productions/interactive.test.ts` |
| Audio drama (story, for the ear; S-1 of epic 1856) | contracts `src/audio-drama.ts` (`AUDIO_DRAMA_KIND`, the plan: episodes, minutes, narrator, `keptFromListener`, pilot; `AudioDramaRecordSchema` for `audio-drama.json`), `src/production-shape.ts` (`isAudioDrama`: story with no chapters, never `isEpisodic`), `src/production-setup.ts` (the setup kind, the draft's `audioDrama`, the `start` seed, pilot chapters checked against the story); coordinator `src/productions/ops.ts` (both creation paths write `audio-drama.json` at world schema 90; a kind edit cannot make or unmake one), `setup.ts` (seeded start; `assertSourceReadForPlan` refuses Arke's plan until every chapter is read whole, via `world-chat/source-reads.ts`), `setup-plan.ts`, `setup-brief.ts` (`audioDramaSection`: read first, one narrator question by example, one plan), `world-chat/fold.ts` + `project.ts` (`sourceReads` → "read <story> · N of M chapters" receipt), `world-chat/production-record.ts` (the plan in `get_production`); client `src/screens/world.tsx` (`STORY_KIND_CHOICES`, Adapt from, Plan with Arke), `production-setup.tsx` (seeded ask), `components/audio-drama-plan-card.tsx`, `production-dashboard.tsx` (`AudioDramaEpisodesScreen`, the book's ⋯ Adapt…), `production-shell.tsx` and `lib/production-navigation.ts` (Episodes · sourced Adaptation · Cast · Artifacts · Publish); SPEC-057; [design turn 230](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/production-shape.test.ts`, `test/production-setup.test.ts`; coordinator `test/productions/audio-drama.test.ts`; client `test/audio-drama-door.test.tsx` |
| Audio drama episode script (S-2) | contracts `src/audio-drama.ts` (`EpisodeScriptSchema`: heading/dialogue/narration/sound/ambience/music/silence/note blocks with ULID ids, source pins `{story, chapter, version, hash, paragraphs}`, `episodeScriptProblems` relation rules, `episodeScriptFile` `episode-NNN.json`), `src/frames.ts` `save-episode-script`, `src/events.ts` `episode-script.save-result`, `episodeScripts` on the production bundle; coordinator `src/productions/audio-drama.ts` (`saveEpisodeScript`, fenced on the base hash), `src/world/commit.ts` + `src/world/store.ts` (the versioned `episode-script` track and its `.history`), `src/world/scan.ts` (reads `scripts/`, refuses a misnamed file), `world-chat/production-record.ts` (scripts in `get_production`); client `src/screens/episode-script.tsx` (the score at `script/:episode`, Source column, export/print), `src/lib/episode-script.ts` (bed spans, split/join keeping ids, `scriptSaveProblem`, radio-script text), `src/lib/episode-script-drafts.ts` (unsent drafts parked across leaving), `screens/audio-drama.css`; [design turn 230d–f](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-script.test.ts`; coordinator `test/productions/audio-drama-script.test.ts`; client `test/episode-script.test.tsx`, `test/routes.test.tsx`, `test/production-scroll-column.test.tsx` |
| Audio drama Hear, takes and sounds (S-3, S-4) | contracts `src/audio-drama.ts` (`DramaTakeSchema`, `EpisodeTakesSchema`, `dramaLineHash`, `dramaTakeState`, `DramaRequestSchema`), `src/frames.ts` `hear-drama-lines` (fenced on `scriptHash`), `decide-drama-take` (bound to the waiting artifact), `generate-drama-sound`; coordinator `src/productions/audio-drama-hear.ts` (`hearDramaLines`: price → token → make; one making per line; `recoverLine` takes up a paid job never recorded; `saysLine`: a take is its line through punctuation, case, digits and a misheard name, issue 1883; `drama-takes/episode-NNN.json`), `src/productions/audio-drama-sound.ts` (`generateDramaSound`: ElevenLabs sound effects and Eleven Music; ambience as two loops; landed-unfiled recovery), providers `src/clients/elevenlabs.ts` (`sound()`, `music()`); client `src/components/audio-drama-hear.tsx` (HearBar with Ask Arke · Source · Cast, the one-press limit read from `spend.onePressMicroUsd` in app settings, HearDialog, TakeCell, SentList), `src/components/audio-drama-sound.tsx` (Add a sound in the reference picker, Generate, Record); [design turn 230g–i, 230w–y](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-takes.test.ts`; coordinator `test/productions/audio-drama-hear.test.ts`, `test/productions/audio-drama-sound.test.ts`; providers `test/elevenlabs-sound.test.ts`; client `test/audio-drama-sound.test.tsx` |
| Audio drama Cast, Review and Arke's script drafts (S-5) | contracts `src/audio-drama.ts` (`DramaRoleSchema` in `audio-drama.json` `cast`, `DRAMA_NARRATOR` `@narrator`, `narrationQuotes`, `reviewDramaScript` + `reviewCoverage`, `DraftScriptBlockSchema` + `settleDraftBlocks`, `unusableSound`), `src/world-chat-actions.ts` (`production-episode-script`, named `baseHash`); coordinator `src/productions/audio-drama.ts` (`setDramaRole`, `decideDramaNote`, `oneAtATime` per-file writes), `src/world-chat/production-authoring.ts` (`episodeScriptDraft` checks a draft whole, both when `prepareWorldChatActions` prepares the turn and when it is staged: fenced on the read hash, `baseHash` null for a new episode, one open draft per script, sounds and source pins checked; refusals are `ConversationActionPreparationError`s so their words reach the chat), `world-chat/fold.ts` (`notPrepared`: a reply's action that failed to prepare, shown with its refusals), `world-chat/production-record.ts` (`unwrittenEpisodes`), `src/gate/proposals.ts` (`JSON_TRACK_SCHEMAS` + sounds re-checked at acceptance), `src/gate/review.ts` (the script projected for review), `src/world/scan.ts` (`episodeScripts` on a staged proposal), `world-chat/entry-context.ts` (Arke's drama guidance); client `src/screens/drama-cast.tsx` (Cast page, Cast column), `src/components/audio-drama-review.tsx` (Review column, Fix → Chat), `src/lib/audio-drama-cast.ts`, `src/screens/episode-script.tsx` (`DraftBar`/`DraftScore`: Arke's draft as tracked edits, each change taken or left, Keep N of M/Discard), `src/lib/episode-script.ts` (`draftRows`, `keepDraftRows`, `changedFields`, `speakerLabel`); [design turn 230j, 230k](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-review.test.ts`; coordinator `test/productions/audio-drama-hear.test.ts`, `test/productions/audio-drama-arke-script.test.ts`; client `test/audio-drama-cast.test.tsx` |
| Audio drama Adaptation (S-6) | contracts `src/audio-drama.ts` (`DramaVerdictSchema` keep/show/merge/cut/expand/invent, `DRAMA_VERDICT_LABEL`, `DramaChapterDecisionSchema` in `audio-drama.json` `adaptation`, a pin's `keptReason`, `changedParagraphs` + `remapParagraphs` + `affectedBlocks` for a changed chapter, `dramaSourceSnapshotPath`), `src/frames.ts` `set-drama-verdict`, `read-drama-source`, `src/events.ts` `drama.source`; coordinator `src/productions/audio-drama.ts` (`setDramaVerdict`, `keepAdaptedText` → `productions/<id>/source-snapshots/<hash>.md` on save, staging and world open via `keepAllAdaptedText`, `readDramaSource`), `src/world-chat/production-authoring.ts` (hashless pins stamped when staged); client `src/screens/drama-adaptation.tsx` (the map at `adaptation`, chapter panel, Compare: adapted text against the chapter now, Keep remaps pins), `src/lib/adaptation.ts` (`adaptationMap`, `layoutMap`, `pairChangedParagraphs` + `wordChanges`: Compare's words that changed within a paragraph); [design turn 230m, 230n](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-adaptation.test.ts`; coordinator `test/productions/audio-drama-hear.test.ts` (verdicts, snapshots); client `test/drama-adaptation.test.tsx`, `test/routes.test.tsx` |
| Audio drama episode in Audio Studio (S-7) | contracts `src/audio-drama-studio.ts` (`DramaMixRecordSchema` for `drama-mix/episode-NNN.json`, `episodeAudioScript`: spoken blocks are passages by block id, `deriveEpisodeArrangement`: lines in sequence, a cut-in as a negative offset, sounds and beds at their cue, ambience looped to its `until` or scene end, `dramaTakePlays`: an edited line's take plays until retaken, a recast one is left out); coordinator `src/productions/audio-studio.ts` (`subjectOf`/`episodeSubject`: a chapter or `episode-NNN` behind one studio; a placed sound it cannot read is named in the snapshot's `unavailable`; `findAudioStudioProposal`: a chat card's family in a chapter's or an episode's record; `recordAudioHeard`/`readAudioHeard`: spans of the saved mix heard whole, on the base heard, kept in drama-mix `heard` outside the base), `src/productions/audio-studio-heard.ts` (`heardIntelligibility`: a heard line measured against what plays under it, a note under 6 dB with a duck fix), client `src/screens/audio-studio-review-strip.tsx` (230o's strip: scenes, heard solid and unheard hatched, pinned notes, the window in view, Hear the rest), coordinator `src/world-chat/target-reads.ts` (`studioEpisode`, `audioStudioSubjectFence`: `get_chapter` section `audio-studio` reads an episode by its stem for Arke's `production-audio-studio-propose`), `src/productions/audio-studio-import.ts` (imports to an episode), `src/world/commit.ts` `DRAMA_MIX_SCHEMA_VERSION` 96; client `src/screens/episode-script.tsx` (`EpisodeAudioStudio` at `?view=audio-studio`); [design turn 230o](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-studio.test.ts`; coordinator `test/productions/audio-drama-studio.test.ts`; client `test/episode-script.test.tsx` |
| Audio drama show page and editions (S-7b) | contracts `src/audio-drama-edition.ts` (`DramaEditionSchema`, `DramaDeliverySchema` podcast/archive, `episodeReadiness`: every line in a current take in the role's voice now, nothing waiting, required sounds placed; `dramaRoleVoice`, `listenerTranscript`: words and meaningful sound, never directions, hidden roles by label; `dramaCredits`, `episodeScriptText`), `src/frames.ts` `publish-drama-edition`, `list-drama-editions`, `src/events.ts` `drama.edition`, `drama.editions`; coordinator `src/publications/drama.ts` (`DramaEditionService`: refuses by reason, renders each episode final, delivers Podcast as MP3 through the host's ffmpeg and Archive as WAV, writes the transcript, credits and the script as text and PDF (`episodeScriptRuns` into `productions/script-pdf.ts`), and stems per played lane on request (`renderAudioStudioMix` `stem`: ducked as the mix ducks, at the mix's gain) into `<appRoot>/drama-editions/<id>/`, frozen in `edition.json`; served at `/drama-edition-media/`), `coordinator.ts` (`render-audiobook-mix` for `episode-NNN`; `list-drama-editions` answers `drama.editions` with `mixes`); coordinator `src/productions/audio-studio.ts` `savedEpisodeMixProblems` (each saved episode mix with what Publish would refuse it for, sources checked live); client `src/screens/drama-episodes.tsx` (`DramaEpisodesScreen`: hero with Start the pilot, cast portraits, episode rows with scene strips, Ends on and Script · Cast · Performed · Mixed (a saved mix's problems included), the unplanned row opening its first episode, editions, `PublishDialog`), `src/lib/media.ts` `dramaEditionMediaUrl`, `src/screens/episode-script.tsx` (episode Export); [design turn 230p, 230q](../../design-system/Arke%20Studio.dc.html#t230) | contracts `test/audio-drama-edition.test.ts`; coordinator `test/productions/audio-drama-studio.test.ts`; client `test/audio-drama-cast.test.tsx`, `test/audio-drama-door.test.tsx` |
| Audio drama on a phone and a Fold (S-8) | client `src/screens/episode-script.tsx` (below 600 px: the phone head with the scene in view, the scene chips, the held tool bar — Hear the selection or the scene, Ask Arke, Cast, Type — and Source, Cast and Review as `PageSheet`s), `src/components/audio-drama-hear.tsx` (`HearBar compact`, the decision as a sheet on a phone), `src/screens/drama-cast.tsx` (a role opens in place in the Cast column), `src/screens/drama-episodes.tsx` (the next episode and Chat under the thumb), `src/screens/production-shell.tsx` (the script is a deep phone page), `src/components/voice-picker.tsx` (holds an overlay place, so it stands in front of a sheet), `screens/audio-drama.css` (bed lanes collapse to an edge line below 900 px; one column beside the score on a Fold; 44 px targets); [design turn 230r–v](../../design-system/Arke%20Studio.dc.html#t230) | client `test/audio-drama-phone.test.tsx` |
| AI Stage construction and motion references | contracts `src/stage-camera.ts` (shared motion/coordinate evaluation, continuous camera timing, standoff and passing-key advisories), `src/stage-construction.ts`, `src/staging.ts`; coordinator `src/productions/stage-construction.ts` (bounded read-only model loop), `stage-playblast.ts` (measured, atomic video/opening/last/key/overview filing and freshness; issue 1043), `world-chat/actions.ts`, `bench/subject.ts`; client `screens/scene-workspace/stage.tsx` (the shot page's second view since turn 145; since turn 231 the draft bar — who made a waiting draft, chips counted from its diff, Arke's notes apart, Discard and Keep — Quick layout as a draft, lights in a draft and Start from; `stage-plate.tsx`'s plate picker, locations first; Flow staging nodes navigate to `…/shots/:shotId?view=stage`; conversation construction and playblast cards mount this renderer inside the thread), `stage-viewport.ts`, `components/conversation.tsx` | contracts `test/stage-scenes.test.ts`, `test/stage-camera-continuity.test.ts`, `test/staging.test.ts`; coordinator `test/productions/stage-construction.test.ts`, `stage-playblast.test.ts`; [Stage evaluation](stage-evaluation.md) |
| Stage speed diagnostics (issue 1044) | contracts `src/staging.ts` measures each local performance/object leg and emits gait-aware warnings; client `stage.tsx` edits gait and optional object speed ceilings and shows warnings; `stage-viewport.ts` passes the same warnings to inspection. Strict speed metadata is fenced at world schema 21. | contracts `test/stage-validation.test.ts`; coordinator `test/world/schema-version.test.ts` |
| Stage screen direction (issue 1045) | contracts `src/staging.ts` checks co-framed pairs at camera keys within moves and across matching blocking; client `flow.tsx` and `rows.tsx` show advisory markers; coordinator `stage-construction.ts` includes findings in model inspection observations. | contracts `test/stage-validation.test.ts`; client `test/scene-workspace-rows.test.tsx`; coordinator `test/productions/stage-construction.test.ts` |
| Stage animatic preview (issue 1050) | client `scene-workspace/preview.tsx` fills unaccepted shots with fresh playblasts and opening posters, labelled blockout. Shared `staging.ts` fingerprint input keeps browser verification identical to coordinator filing/Bench; unverified or stale clips stay absent. | client `test/scene-workspace.test.tsx` |
| Stage reference underlay (issue 1049) | client `stage-underlay.tsx` reuses the reference picker, production artifact import, take media resolution and playback sync; the plate is local Camera-view DOM chrome, outside WebGL capture. | client `test/stage-underlay.test.tsx` |
| Stage camera move generators (issue 1048) | contracts `src/staging.ts` generates ordinary keys for dolly, orbit, crane, subject-local tracking and vertigo moves; client `stage.tsx` applies them through the camera draft and Keep; construction prompts use the same named catalogue. | contracts `test/stage-camera-moves.test.ts`; client `test/scene-stage.test.tsx` |
| Stage set kit (issue 1819) | contracts `src/stage-kit.ts` (kinds, default sizes and labels; `expandStageSet`/`expandStageSets` turn one set entry into the primitives every renderer, measurement and inspection shares, a facade's windows bounded), `src/scene.ts` (`StageKit` on a strict set entry); client `screens/scene-workspace/stage-kit-form.tsx` (Add set's kit menu and each kit's form), `stage.tsx` (adds, edits and lists kit items through the ordinary blocking draft and Keep), `stage-viewport.ts` (draws expanded parts); coordinator `productions/stage-construction.ts` (the designer writes kit entries), `productions/scene-record.ts` and `world/commit.ts` (a kit item raises world schema 85) | contracts `test/stage-kit.test.ts`; client `test/scene-stage.test.tsx`, `test/scene-workspace.test.tsx`; coordinator `test/productions/stage-construction.test.ts`; design turn 229e |
| Stage timeline controls (issues 1040–1042) | client `screens/scene-workspace/stage.tsx`: pointer scrubbing, local keyboard shortcuts, optional looping, selectable/retimable performance and object lanes, camera ease fields and hold spans between duplicate-position keys. Frame stepping uses contracts `STAGE_FRAME_RATE`; `staging.ts`'s write validation admits late action starts. All key edits share the existing draft and Keep command; camera endpoints stay pinned to shot duration. | client `test/scene-stage.test.tsx`; contracts `test/stage-scenes.test.ts` |
| The Plan: a place's set, camera positions and sides (epic 3268) | contracts `src/place-plan.ts` (the plan's record `references/<sheetId>/plan.json`, `placePlanAfter` for one change at a time, `planSides`, `planCast`, the picture's geometry `planBounds`/`planFrame`/`planMark`, `placePositionCamera` solving a position's words by the Stage's resolver), `src/scene.ts` (`staging.position`), `src/staging.ts` (`stageKeySamples`, shared with the line check); coordinator `src/references/place-plan.ts` (`applyPlacePlanChange`, and `followPlacePlan`, which `productions/scene-commands.ts` calls inside a scene command's gate so the place takes a changed set and every staged scene set there follows in the same commit), `src/commands/place-plan.ts`, `world/scan.ts` (`placePlans` on the bundle), `world/commit.ts` and `productions/scene-record.ts` (world schema 147); client `screens/scene-workspace/plan.tsx` (`ScenePlan`, `PlanView`, the position form), `plan-picture.ts` (three.js stills through one shared renderer: `drawPlan`, `renderGreyView`), `plan.css`, `screens/location-plan.tsx`, `lib/store/references.ts` (`changePlacePlan`) | contracts `test/place-plan.test.ts`; coordinator `test/references/place-plan.test.ts`; client `test/scene-plan.test.tsx`, `test/location-plan.test.tsx`; design turn 285 |
| Using a place's Plan (#3268) | Stage reads the place in `scene-workspace/stage.tsx`; coordinator `productions/stage-construction.ts` preserves its set and camera for Start from. Client `scene-workspace/plan-position-pictures.tsx` and coordinator `references/position-picture.ts` carry a position's grey view through location-view generation and acceptance. Client `scene-workspace/plan-export.ts` renders the PNG and coordinator `references/plan-export.ts` files it with the scene or location. | client Stage, plate picker and Plan suites; coordinator `test/productions/stage-tools.test.ts`, `test/references/kits.test.ts` and `test/references/place-plan.test.ts`; SPEC-036 §1.13 |
| Camera positions in Production Chat | Coordinator `world-chat/place-plan-read.ts` serves the shared set and numbered positions through `get_place_plan`. The `production-place-plan` action prepares one native `place-plan` change for approval. The location owns the result; an optional scene supplies the set for its first position. | Coordinator `test/world-chat/actions.test.ts`, `test/world-chat/action-guide.test.ts`, `test/references/place-plan.test.ts`; SPEC-036, SPEC-051 |
| Story dashboard and daily progress | client `src/screens/production-dashboard.tsx` (`ProductionDashboardScreen`), `src/screens/production-story.tsx` (shared outline rows); coordinator `src/productions/ops.ts` (`saveChapter` commits `progress.json` with the prose); contracts `StoryProgressSchema`, `storyProgressDay` | client `test/story-dashboard.test.tsx`; coordinator `test/productions/chapters.test.ts` |
| Chapter workspace (story) | client `src/screens/chapter-workspace.tsx` (open on demand, autosave against the base it read, restore, the staged draft or passage in the prose's place, the selection as the dock's subject, with the selection bar and the Ask Arke menu of `screens/chapter-ask.tsx` (SPEC-056 R-22, R-23) asking from `lib/passage-actions.ts`, a waiting revision or draft decided on the page by `PageHeldBar` in `screens/chapter-room.tsx` (SPEC-056 R-24, R-27: Refuse all and Accept N of M, Discard and Keep, a draft's added words in grey) with a revision's versions found by `passageVersions` (R-25: each a staged proposal on the same paragraph and text; keeping one discards the rest), and Continue, Describe… and Dialogue for… from `/` or Ctrl+Enter (R-19, R-26: a passage ask anchored on the words before the caret, the words it adds drawn grey after them, Tab keeps and Esc discards; the editor's `extraCommands` and `onContinue`), a finished review's notes in the margin (SPEC-056 R-29, R-30: `lib/review-notes.ts` `placeReviewNotes` places each by offset, else by its quote, else says it is gone; `reviewMarksPlugin` in `components/editor/writing-aids.ts` marks the quotes; `screens/chapter-review-notes.tsx` the column with Fix, Intentional and Dismiss), a passage revision's edits kept or refused one at a time and accepted in part through `proposal-update-passage`; the chapter's conversation registered with the app's Chat rather than docked, SPEC-056 R-42), `screens/chapter-room.tsx` (the writing room: `WritingBar`, `GoalRing`, `DocHead`, `BriefFields` with the speakers' faces (R-10), `GoalField`; on a phone the one-line bar with the goal and the views in its ⋯, and `FormatBar` held above the keyboard, SPEC-056 R-46, R-47; contracts `prose.ts` `chapterGoal` resolves the goal, D-2), linked names and `@` (SPEC-056 R-15–R-18: `components/editor/linked-names.ts` matches the world's characters and places as decorations only, never in the round-trip set; `mentions.ts` and `mention-menu.tsx` insert a plain name; `screens/chapter-names.tsx` `NameCard`; tests `test/editor-linked-names.test.ts`), `screens/production-story.tsx` (`ChapterTreeScreen` with its `Outline · Continuity` views, `useNewChapter`, the style cards on `OverviewStoryScreen`), `src/lib/continuity.ts` (the continuity table's carry, the stamps, the remembered view), `src/components/page-read.tsx` (`useProsePageRead` with the sources a voiced read names and the voice each block is read in), the `ManuscriptExportSheet` and `ManuscriptImportSheet` on `ChapterTreeScreen` (a manuscript out and in, turn 131); contracts `src/manuscript.ts` (`manuscriptDocument`, `paragraphRuns`, `runsToMarkdown`, `manuscriptChapters`: the little Markdown a novelist types as runs, and chapters found by heading level), `src/prose.ts` (`chapterParagraphs`, `countWords`, `targetWords`, `changedSpan`, `passageOf`, `passageDiff`, `composePassage`, `occurrencesOf`, `voicedBlocks`, the `chapter-voiced` read source), `src/world.ts` (`ProseStyleSchema`, `ChapterContinuitySchema`, `ChapterContinuitySummarySchema`, `summariseContinuity`, `ChapterVoicesSchema`, `ChapterVoicesSummarySchema`, `summariseVoices`), the `create-chapter` / `open-chapter` / `read-chapter-version` (Compare, SPEC-056 R-13: `chapter.version-result`, coordinator `readChapterVersion` and `ProseAuthoringService.readVersion`, contracts `prose.ts` `versionDiff`, client `screens/chapter-compare.tsx` and `lib/store.ts` `readChapterVersion`) / `save-chapter` / `restore-chapter` / `edit-chapter-plan` / `derive-continuity` / `stop-continuity` / `cast-voices` / `stop-voices` / `export-manuscript` / `pick-manuscript` / `reread-manuscript` / `import-manuscript` / `cancel-manuscript` / `open-exports-folder` frames and the `chapter.*`, `continuity.*`, `voices.*` and `manuscript.*` events; coordinator `src/productions/ops.ts` (`createChapter`, `openChapter`, `saveChapter`, `restoreChapter`, `setChapterRetired`, `reorderChapters`, `editChapterPlan`, `overviewSteer`), `src/productions/continuity.ts` (`deriveContinuity` in passes, `verifyContinuity`, `mergePasses`, `readContinuity`; the record at `productions/<id>/.continuity/<file>.json`, derived and unversioned, never in `.index/`), `src/productions/voices.ts` (`castLines` in passes, `verifyVoices`, `mergeVoicePasses`, `readVoices`; the cast at `productions/<id>/.voices/<file>.json` in the same discipline; design turn 198: `castChangedParagraphs` for `cast-voices`'s `scope: "changed"`, `setVoicePin` on the record rebased onto the prose, `openedVoices` and `stampCastParagraphs` for a cast from before paragraph hashes, contracts `prose.ts` `paragraphHash`, `quoteSpans`, `keptOverlap`, `reconcileCast`, `rebaseCast`, `castStanding`, schema 67 `CAST_PARAGRAPHS_SCHEMA_VERSION`, `castRefusal`'s `N paragraphs to cast` and `read-audiobook-chapter`'s `castFirst`, client `CastPress`/`MenuPress` and the row's `kept` mark in `chapter-audiobook.tsx`; tests contracts `test/kept-speakers.test.ts`), `narrateVoicedPage` in `src/coordinator.ts` (a voiced read's blocks, each in the narrator's or its speaker's voice, priced once), `src/productions/manuscript.ts` (`writeDocx`, `writeEpub`, `readDocxDocument`, `exportManuscript` under `exports/` through staging and the ownership-checked write, `importManuscript` in one commit; the structured `.docx` read beside the flat one in `world-chat/document-text.ts`) and `src/productions/zip.ts` (a zip written by hand, the reader's twin), `src/world-chat/production-authoring.ts` (`production-chapter` with `passage`, applied at staging by `replacePassage`, and kept in part by `gate/proposals.ts` `updatePassage`; `production-prose-style` staged to `prose-style.json`, a JSON track of its own), and the matching cases in `src/coordinator.ts`; `world-chat/chapter-brief.ts` assembles leased plan/ending/draw/style reads for the chapter subject before `world-chat/run.ts` starts the model | coordinator `test/world-chat/chapter-brief.test.ts`, `test/productions/chapters.test.ts`, `test/productions/continuity.test.ts`, `test/productions/voices.test.ts`, `test/productions/manuscript.test.ts`, `test/voice/chapter-read.test.ts`, `test/voice/voiced-read.test.ts`, `test/world-chat/chapter-passage.test.ts`, `test/gate/chapter-review.test.ts`; client `test/chapter-workspace.test.tsx`, `test/chapter-tree.test.tsx`, `test/manuscript.test.tsx`, `test/continuity.test.ts`, `test/prose-style-overview.test.tsx`; contracts `test/prose.test.ts`, `test/manuscript.test.ts`; [design turns 126–131](../../design-system/Arke%20Studio.dc.html#t131), issues 874, 882, 896, 901, 912, 915; SPEC-012 §2.4.1–2.4.3 |
| Cut screen and editor panels | client `src/screens/cut.tsx` composes `editor-library.tsx`, `editor-preview.tsx`, `editor-inspector.tsx`, `editor-export.tsx`, `editor-transport.tsx` and `editor-tracks.tsx`, alongside the existing timeline/audio/subtitle modules; `editor-plan.ts` derives the one render plan the preview and the monitor mix share (`useRenderPlan`), and `lib/editor-timeline.ts` is the record the editor edits — the saved timeline, or a legacy `cut.json` folded in memory until the first write saves it (issue 1159; there are no legacy lanes). The Library closes to its shell below the shell's breakpoint (`lib/media-query.ts`). `cut-scenes.tsx` is the Cut by scene (design turn 293): the title's scene picker, the strip of scene bands, and a scene opened by `/cut?scene=<id>`, which is the film's own lanes widened and scrolled to the scene's stretch rather than a copy; its edits ripple through contracts `rippledEdit`. Production routes use `production-shell.tsx`, `production-story.tsx`, `production-cast.tsx` and `production-generate.tsx`; shared decorative components live in `components/wave.tsx` and `components/mentions.tsx`. | client `test/cut-drop.test.tsx`, `cut-scenes.test.tsx`, `cut-trim.test.tsx`, `cut-playhead.test.tsx`, `editor-target.test.tsx`, `library.test.tsx`, `library-closed.test.tsx`, `render-plan-hook.test.tsx`, `legacy-fold.test.tsx`, `exports.test.tsx`, `independent-editor.test.tsx`; [refactor record](../issues/101.production-tsx-refactor.md) |
| Timeline/playback | coordinator `src/productions/timeline.ts`; contracts `src/timeline.ts`, `editor-media.ts`, `render-plan.ts`; client `src/lib/plan-playback.ts`, `preview-picture-layers.ts` (ordinary Cut monitor), `playback-engine.ts` | coordinator `test/productions/timeline.test.ts`; client `test/timeline-editing.test.tsx`, `plan-playback.test.ts`; native `scripts/smoke-cut-picture-stack.mjs` |
| Publications (video delivery and desktop player) | contracts `src/publication.ts`, `publication-video.ts`, `publication-host.ts`: manifest, shared-plan projection and host boundary; coordinator `src/publications/`: capture, compilation, verification, recovery, ZIP and pinned playback; `captions.ts` shares compiler/player validation; desktop `src/publication-host.ts`, `publication-media.ts`: durable intent, native dialogs/media, authenticated inventory endpoint; client `screens/publication-export.tsx`, `publications.tsx`, `lib/publication-preferences.ts`: export sheet, world-independent `/publications`, external resume state; [publication boundaries](publications.md); opt-in `scripts/publication-interop/` [book/audio spike](publication-interop.md) | contracts `test/publication.test.ts`, `delivery-scopes.test.ts`; coordinator `test/publications/`; desktop `test/publication-host.test.ts`, `scripts/smoke-publications.mjs`; client `test/publications.test.tsx`, `routes.test.tsx`; SPEC-048, issue 1228 |
| Gemini preset activation and cloud preference | providers `src/manifest-data.ts`, `voice-catalogues.ts` share captured catalogue clients across desktop/dev/Node hosts; contracts `src/voice.ts` ranks new cloud choices; client `src/components/voice-picker.tsx`, `src/screens/audiobook-narrator.tsx` display recommendations | providers `test/gemini-activation.test.ts`, `test/google-voice-catalogue.test.ts`; client `test/gemini-voice-preference.test.tsx`; SPEC-049 R-1..R-2, R-34; issues #1327, #1337 |
| Gemini Table Read | coordinator `src/audio/table-read.ts` plans bounded speech jobs with model-specific cache formats; coordinator supplies current-reader checks and the queue revalidates admission | coordinator `test/audio/table-read.test.ts`; SPEC-049 R-1, R-5..R-7; issue #1327 |
| Gemini unary speech protocol | providers `src/clients/google.ts`, `capture.ts`; coordinator unary result handling in `src/queue/dispatcher.ts` | [Integration and qualification boundary](gemini-speech.md); providers `test/google-tts.test.ts`, `capture.test.ts`; SPEC-049; issue #1329 |
| Gemini designed voices | contracts `src/designed-voice.ts` owns identity and estimate basis; providers `src/clients/google-voices.ts`, `clients/google.ts` own protocol; coordinator `src/voice/designed-library.ts` commits the library, `src/queue/dispatcher.ts` journals creation and resolves bindings; client `src/components/design-voice-dialog.tsx` serves character and audiobook entrances | [Creation and pricing](gemini-speech.md#designing-and-saving-a-voice); coordinator `test/voice/designed.test.ts`, `test/queue/speech-pricing.test.ts`; providers `test/google-voices.test.ts`; client `test/design-voice.test.tsx`; SPEC-049 R-12..R-19; issues #1331, #1332 |
| Gemini directed request packing | providers `src/gemini-tts-models.ts` supplies preset rows; contracts `src/speech-input.ts` bounds words plus style and `src/grouped-reads.ts` applies the reader's byte limit after packing all turn styles; coordinator `src/productions/audiobook.ts` renders delivery spans and bounded parts, `audiobook-run.ts` reserves performed notes and bounds neighbour retakes, `src/voice/pieces.ts` packs plain reads | contracts `test/speech-input.test.ts`, `grouped-reads.test.ts`; providers `test/google-tts.test.ts`; coordinator `test/productions/gemini-speech-parts.test.ts`, `audiobook-grouped.test.ts`, `audiobook.test.ts`; SPEC-049 R-21, R-25; issues #1334, #1335 |
| One voice direction (design turn 181) | contracts `src/cadence.ts` (the plan with `note` and `sound` cues, `migratePlanNote`, `VoiceDirectionInputSchema`, each row's `tagSyntax`/`cueTags`/`sounds`, `mapCadence` rendering every reader, `sentAs` with `oneRequest`, `cadenceSupport`), `src/direction-tags.ts` (`recogniseDirection`, `shiftCues`, `orderCues`), `src/bench.ts` (`direction` and `speech` on a voice take, `benchVoiceDirection`); providers `src/voice-direction.ts` (each reader's own words: Breeze and Fish deliveries, the sounds) and the cadence rows in `src/manifest-data.ts` and `src/gemini-tts-models.ts`; coordinator `src/voice/direction.ts` (`checkDirection`, `renderParts`, `compileLine` for one-request surfaces), `src/bench/service.ts` and `voiceLineRequest` in `src/voice/service.ts` compile through it; client `src/components/voice-direction.tsx` (`MarkerMenu`, `DirectedText`, `SentAs`, shared with the audiobook), `src/components/bench-voice-direction.tsx` (the Bench's Voice brief) | contracts `test/voice-direction.test.ts`; providers `test/voice-direction.test.ts`; coordinator `test/voice/direction.test.ts`, `test/bench/bench.test.ts`; client `test/bench-voice-direction.test.tsx`; SPEC-049 R-21, R-22, R-28 |
| Speech quotes and usage | contracts `src/speech-pricing.ts` (shared settlement for ledger and receipts) and `speech-units.ts`; providers `src/gemini-tts-pricing.ts`; coordinator `src/queue/dispatcher.ts` freezes token quotes and persists reported usage; `src/voice/quote.ts` binds preview consent to prepared requests and dated rates; `src/productions/audiobook-hear.ts` prices every prepared part before token-priced preview synthesis; `src/bench/service.ts` enforces the displayed aggregate speech limit on dispatch | contracts `test/speech-pricing.test.ts`; coordinator `test/queue/speech-pricing.test.ts`, `test/voice/service.test.ts`, `test/productions/audiobook.test.ts`; client `test/chapter-audiobook.test.tsx`; SPEC-049 R-5..R-10; issue #1328 |
| A provider's Free plan | contracts `src/provider-plans.ts` (the plan stamped onto the manifest, `speechAsks`, the free-limit and billed copy, the month's credit), `settings.ts` `ProviderPlansSchema`, `speech-pricing.ts` (`plan` on a quote, `free-plan` settlement); coordinator `src/coordinator.ts` serves `opts.manifest` with the plans stamped on and handles `set-provider-plan` / emits `provider-plans.changed`, `src/queue/dispatcher.ts` settles `free-plan` / `free-credit`, turns a payment refusal on a free read terminal, and keeps a day's limit per model (`freeLimitFor` / `freeLimitSeen`) so later free reads fail `not sent` until its reset; `freePlanAllowanceNow` and the free-day check in `narrateSection` / `narrateVoicedPage` and `productions/audiobook-run.ts` / `audiobook-book.ts` (refused when the day is used up, asked when it is short); contracts `provider-plans.ts` `freePlanAllowance`, `freePlanShortfall`, `freePlanAskCopy`, `GOOGLE_FREE_DAILY_REQUESTS`; providers `src/clients/google.ts` `googleFreeDailyLimit` (a per-day limit by its words, whatever the code), `googleDailyLimitDetail`; client `screens/settings-providers.tsx` `ProviderPlanLine`, `components/free-plan-stop.tsx`, the free-day line in `read-aloud-confirmation.tsx`, `page-read.tsx`, `chapter-audiobook.tsx` and `audiobook.tsx` | contracts `test/provider-plans.test.ts`; providers `test/google-tts.test.ts`; coordinator `test/queue/free-plan.test.ts`, `test/voice/free-plan.test.ts`; client `test/free-plan.test.tsx`; SPEC-049 R-37..R-45, SPEC-008 R-17, SPEC-042 R-18; [design turn 182](../../design-system/Arke%20Studio.dc.html#t182) |
| Grouped reads (design turn 185) | contracts `src/grouped-reads.ts` (`packTurns` full / deltas / merged, `groupReads` under the caps and at natural breaks, `quoteGroupedSpeech`, `shareByCharacters`, `readsGrouped`, `localTranscriberAvailable`), `src/audiobook-grouped.ts` (a take's `grouped` and `loudness`, a flag's `split`), `cadence.groupable`; providers `src/clients/google.ts` `geminiSpeechTurns` (several styled turns in one request); coordinator `src/productions/audiobook-run.ts` (`readGroupsFor`, `readBreaks`, the grouped request in `runAudiobookChapter`, a block re-read with its neighbours, `keepSplitTake`), `src/productions/audiobook-split.ts` (`splitRequest`, `judgeSplit`, `heardAsWritten`, `splitLexicon`, `splitAudio`, `ranLong`: the last cut ends after its words, a long tail noted, names and words not in English misheard), `src/audio/heard-match.ts` (`alignWords`: near spellings and sounds, a word heard as two; whisper's notes), `src/voice/word-times.ts` (`timeWords`: whisper a stretch between pauses at a time), `src/audio/speech-wav.ts` (cut, trim, a runaway tail, BS.1770 loudness, gain), `src/voice/grouped-probe.ts` and `scripts/probe-grouped-read.mjs` (the A/B/C probe), `world/commit.ts` `AUDIOBOOK_GROUPED_SCHEMA_VERSION` | contracts `test/grouped-reads.test.ts`; providers `test/google-tts.test.ts`; coordinator `test/productions/audiobook-grouped.test.ts`, `test/audio/heard-match.test.ts`, `test/voice/grouped-probe.test.ts`, `test/voice/transcription-rate.test.ts`, `test/queue/speech-pricing.test.ts`; SPEC-047, SPEC-049; [design turn 185](../../design-system/Arke%20Studio.dc.html#t185) |
| Voice | coordinator `src/voice/service.ts`, `library.ts`; `packages/voice/src/index.ts`, `wav.ts` (any PCM WAV to the 16 kHz mono 16-bit `/stt` takes); desktop `src/voxa-runtime.ts` | voice `test/`; desktop `test/voxa-runtime.test.ts`; SPEC-011 |
| Pipecat batch speech service (#2873) | `packages/voice/runtime/service.py`, `engines.py`; authenticated loopback batch recognition/Kokoro with independent readiness, bounded decoding and native inference drain; optional host capability in the existing TypeScript client. Production selection/packaging and live sessions remain separate epic #2870 work | voice `test/authenticated-speech.test.ts`; runtime `test_service.py`, opt-in offline real-model `smoke.py`; [protocol/setup](../../packages/voice/runtime/README.md); SPEC-011 Pipecat batch amendment |
| Pipecat measured word timing (#2878) | `packages/voice/runtime/alignment/` keeps the original MIT whisper.cpp DTW algorithm in a self-contained helper; `alignment.py` bounds the process and verifies the exact GGML model; `apps/desktop/scripts/prepare-alignment.mjs` stages locked runtime/source/notices | runtime `test_alignment.py`, `test_service.py`, native `--self-test` and real-model `smoke.py --alignment`; existing contract/voice/audiobook validators remain authoritative; SPEC-011 measured timing amendment |
| Standalone Pipecat voice audition | `tools/voice-lab/pipecat/app.py`, `opencode_bridge.py`, `speech.py`, `reference_library.py`, `web/`; a local-only SmallWebRTC page, local Whisper/Kokoro, and disposable cloud OpenCode sessions with background MCP tasks and a worker-only search of fixed fictional reference notes; no Studio route or world access | `test_lab.py`, opt-in real-cloud `smoke.py` verifies conversation while a worker awaits its tool and a source-grounded result; [setup and limits](../../tools/voice-lab/pipecat/README.md); SPEC-011 R-5/R-17 and SPEC-018 evaluation note |
| Standalone Voxa comparison | `tools/voice-lab/voxa/Program.cs`, `prepare_source.py`, `start.ps1`; native Voxa WebSocket/VAD/whisper.cpp/agent loop/Kokoro and official browser client, sharing the Pipecat lab's OpenCode/tool orchestration through `pipecat/voxa_host.py` | Same `test_lab.py` and opt-in `smoke.py --url http://127.0.0.1:9076`; [setup and comparison limits](../../tools/voice-lab/voxa/README.md); SPEC-018 evaluation note |
| Hosted readers of a cloned voice | providers `src/clients/mistral.ts` (Voxtral: the clip as `ref_audio` per call), `src/clients/breezeblue.ts` and `src/clients/fishaudio.ts` (a voice slot / model on the account: `saveVoice`, `findVoice`, `hasVoice`, `deleteVoice` on `VoiceSlotClient`), the three rows in `src/manifest-data.ts`, `save-voice` / `lookup-voice` / `delete-voice` through `src/capture.ts` (the save's transcript redacted); contracts `src/voice.ts` (`HOSTED_VOICE_READERS`, `voiceSourceFor`'s hosted branch, `cloudReaderCandidates`, `ClonedVoiceSchema.remote`), providers `src/voice-direction.ts` (`BREEZE_DELIVERY` / `FISH_DELIVERY`), contracts `src/cadence.ts` (`tagSyntax`, `instruction`), `src/manifest.ts` (`billableCharacters`, `pricing.unit`); coordinator `src/voice/hosted.ts` (the destinations and their R-17 notices, `hostedUploadToken` per vendor and voice, `prepareHostedClip` in the dispatcher's clip read, the clone's `language` into the slot save — Breeze's save defers to the vendor's own analysis of the recording and the library records it as `remote[provider].language`), `recordVoiceReader` and `deleteVoice` in `src/voice/library.ts` (the entry and the clip in one gated mutation; the provenance artifact stays), `requireVoiceUploadConfirmation` and the `delete-voice` arm (refused while a sheet names the voice; every vendor copy removed best-effort and listed on `voice.deleted`) in `src/coordinator.ts`, `firstReadNotice` on `voice.candidates` in `src/voice/service.ts`, the hosted readers on the performance path in `src/audio/performance-generation.ts` (`audioFormat`, `language`, `instructions`, `voiceReference` on the job; the vendor confirmation at `generate-performance`); contracts `PERFORMANCE_GENERATION_PROVIDERS`, `readerName` / `readerPriceLabel` / `firstReadNotice` / `hostedReaderKeepsSlot` / `CLONE_LANGUAGES` in `src/voice.ts`, `mapCadence`'s language argument (R-23) in `src/cadence.ts`, `CapabilityProbe.authenticated` in `src/provider.ts` (a key that authenticates but cannot pay is valid, not rejected — issue 1167); desktop `src/main.ts` (`hostedVoiceSlots`, `hostedReaders`, the catalogues); client `src/screens/character-voice.tsx` (`Reads lines` names the reader and its price; one row per cloned voice with a chip per reader; `presets` on a vendor's own voices; Delete on Mine; `?choose=1&tab=mine`), `src/components/clone-voice-dialog.tsx` (the language select), `src/screens/scene-workspace/line-doors.tsx` (the vendor's question on Generate), `src/components/remote-voice-upload-confirmation.tsx` (`destinationNotice`) | providers `test/hosted-voice.test.ts` (token paging — issue 1168), `test/fish-audio.test.ts`; contracts `test/voice.test.ts`, `test/cadence.test.ts`; coordinator `test/voice/hosted.test.ts`, `test/voice/library.test.ts`, `test/voice/service.test.ts`, `test/audio/performance-generation.test.ts`, `test/spec008/providers.test.ts`; client `test/voice-line.test.tsx`, `test/clone-voice.test.tsx`, `test/providers.test.tsx`, `test/remote-voice-upload.test.tsx`; desktop `test/provider-transport.test.ts`; SPEC-046 |
| Read aloud | client `src/components/read-aloud.tsx` and `page-read.tsx`; `read-aloud-confirmation.tsx` shares the quoted reader/price dialog across sheet sections, prose, Listen buttons and the bible's sections (issue 1211) → contracts `src/prose.ts` and the `read-prose` / `read-prose-page` / `stop-prose-page` / `read-sheet-section` / `read-bible-section` frames → coordinator `src/coordinator.ts` (`narrateSection`, `resolveProse`) and `voice/service.ts` (`authoritativeProseSpeech`, `authoritativeSheetSpeech`, `authoritativeBibleSpeech`, `chapterProseSpeech`, `splitForSpeech`, `joinSpeech`). A screen names a source; the coordinator reads the authoritative record and narrates it with the app-level narrator, never a character’s voice. The `chapter` arm is the one read off disk rather than off the bundle (`openChapter`, once per page), because a chapter's body is not in the bundle; a page read of a chapter is one block per paragraph, and `stop-prose-page` ends it at the next block, local or cloud. A cloud block over its row's `maxPromptChars` is made in pieces (`voice/pieces.ts`: `piecesFor`, `PieceReads`, issue 1208) — priced once as their sum, a job a piece, a single block's pieces heard as they land and joined under the whole block's cache key, a page's block announced once its pieces are joined, the dialog saying how many pieces the read goes as. Who narrates is decided once for every read (`narratorVoice` in `src/coordinator.ts`, issue 1215): a cloned voice through a hosted reader may be the narrator (SPEC-046 §1.12), applied in its own world only (`narratorAppliesTo`, named on screens by `narratorLabelFor` in contracts `src/voice.ts`), asked about before the price through `requireVoiceUploadConfirmation` and read with its recording, the answer carried on every read frame as `voiceUploadConfirmedFor` — on the client through `useVoiceUploadAsk` in `components/remote-voice-upload-confirmation.tsx` for a single block and `usePageRead` for a page; a clone's speech-cache key carries its clip hash (`SpeechSpec.reference`), and the catalogue marks a clone whose recording is gone (`clipMissing` / `clipPresent`). A designed Gemini narrator keeps its record with the choice (`NarratorSettings.designed`, written by `set-narrator`) and every narration path, the catalogue and `readDesignedVoice` fall back to it where the open world lacks the voice (`narratorDesignedCopy`); a fallback that still happens is named (`narratorLabelFor`). Every chat's replies read the same way (design turn 183): `ReplyRead` in `read-aloud.tsx` under each of Arke's replies in the shared transcript, the `reply` arm resolved from the conversation's own log by `world-chat/reply-text.ts` (World Chat, production threads and docks, production setup; the whole log, not the window); one read at a time and the composer's stop through `lib/reply-reads.ts`; Read replies decided by `components/read-replies.ts` on contracts `narratorReadsUnasked` and kept per device | coordinator `test/voice/reply-read.test.ts`, `test/voice/service.test.ts`, `test/voice/page-read.test.ts`, `test/voice/chapter-read.test.ts`, `test/voice/chapter-speech.test.ts`, `test/voice/chunked-read.test.ts`, `test/voice/cloned-narrator.test.ts`, `test/voice/designed-narrator.test.ts`; client `test/chat-read-replies.test.tsx`, `test/voice-line.test.tsx`, `test/page-read.test.tsx`, `test/read-aloud-narrator.test.tsx`, `test/clone-voice.test.tsx`; contracts `test/schemas.test.ts`, `test/prose.test.ts`, `test/voice.test.ts` |
| Founding depiction rules | contracts `src/genesis.ts`, `src/world.ts`, `src/founding-build.ts`; coordinator `src/harness/blueprint.ts`, `src/harness/genesis.ts`, `src/world/founding-build.ts`: `neverDepicted` survives the conversation and sheet acceptance, omits image work and supplies review notes | coordinator `test/world/founding-build.test.ts`; SPEC-031, issue 905 |
| Audio/performance | coordinator `src/audio/`; contracts audio/performance modules; client performance components; desktop media tools | coordinator `test/audio/`; desktop `test/media-tools.test.ts`; audio integration notes (private document set) |
| Dialogue guidance/feedback | contracts `src/dialogue-assessment.ts`, `provider-guidance.ts`, `take-feedback.ts`; coordinator `src/productions/visual-facts.ts`, `takes/feedback.ts`; client `src/components/take-dialogue-feedback.tsx` (the scene page's guidance left with SPEC-044) | contracts `test/dialogue-assessment.test.ts`; coordinator `test/takes/dialogue-feedback.test.ts`; client `test/take-dialogue-feedback.test.tsx` |
| Desktop/platform | desktop `src/main.ts`, `startup.ts` (foreground/background first paint and retaining the window until confirmed quit), `preload.ts`, `transport-auth.ts`; client `src/arke-bridge.d.ts` | desktop `test/startup.test.ts`, `updates.test.ts`, `transport-auth.test.ts`, `preload-auth.test.ts`, `scripts/smoke-background-startup.mjs` |
| Shot prompts | contracts `src/planning.ts` selects the authored `promptOverride` for its image/video capability; existing `set-prompt-override` in coordinator `src/productions/scene-commands.ts` saves words and source versions; World Chat authors/revises them, `productions/ops.ts` requests them during standalone scene drafting, and the shot editor edits the same record | coordinator `test/productions/planning.test.ts`, `test/productions/scene-commands.test.ts`; client `test/scene-workspace.test.tsx` |
| Optional prompt history and inspection (#252) | contracts `src/prompt-tools.ts` bounds transient replies; app setting `promptTools` defaults off and is changed in Settings General. Coordinator `src/productions/prompt-tools.ts` reads existing whole-scene history and Bench evidence without repair, restores one prompt under the existing gate with source/live hash fences, and projects actual FrameRun/Bench compiler output. `Coordinator.inspectPromptRequest` selects the existing route without dispatch. Replies bypass the diagnostic journal. Client `components/prompt-tools.tsx` / `.css` owns the shared PageSheet, local comparison and restore review; shot fields and production Bench provide capability-specific entry points. Frozen inspection requires the original retained job, including an Activity tombstone read through the bounded 64 MiB read-only journal fallback, never a current recompile. | coordinator `test/productions/prompt-tools.test.ts`; client `test/prompt-tools.test.tsx`; `scripts/smoke-prompt-tools.mjs`; [design turn 257](../../design-system/Arke%20Studio.dc.html#t257); SPEC-012 prompt-history amendment, SPEC-029 R-38 |
| Art direction below desktop width | client `screens/art-direction.tsx` owns touch picture doors, Models sheet and the proposal footer; `screens/art-direction.css` owns turn 167 geometry; `components/generation-dialog.tsx` shares the preview-first sheet with character workflows | client `test/art-direction-layout.test.tsx`, `test/art-direction-step.test.tsx`; `scripts/smoke-art-direction-layout.mjs`; [design turn 167](../../design-system/Arke%20Studio.dc.html#t167), issue 1352 |
| World key art | contracts `src/art-direction.ts` (`keyArtIntent.prompt`); coordinator `src/harness/genesis.ts` authors the founding prompt, `references/key-art-references.ts` preserves it and assembles references, `references/prompt-review.ts` supplies world sources for alternatives; existing `plan-key-art` / `generate-world-image` review and dispatch | coordinator `test/references/key-art-composition.test.ts`, `test/world/founding-build.test.ts` |
| Generation reference slot | contracts `src/world-image-references.ts` supplies the image catalogue and roles; client `components/generation-dialog.tsx` embeds `reference-picker.tsx`; coordinator `pick-staged-reference` validates and writes a pointer, read by `world/scan.ts`; `FsWorldProvider.listReferenceImages` supplies local and borrowed catalogues, reuses `world/scan.ts` media hashing to verify aliases, and scans another world read-only; borrowing copies only the chosen image | coordinator `test/references/master-look.test.ts`; client `test/world-reference-slot.test.tsx`, `test/staged-reference-picker.test.tsx`; coordinator `test/references/borrowed-image.test.ts` |
| [Narrator catalogue browsing and previews](voice-browser.md) | client `components/voice-picker.tsx` and `voice-picker.css`; contracts `voice.ts` filtering and catalogue metadata; providers `clients/elevenlabs.ts` paginated catalogue (quality metadata does not exclude v4); coordinator `voice/service.ts` caches normal reads and invalidates on explicit refresh, `voice/catalogue-preview.ts` app-level sample cache and queued preview generation, wired through `coordinator.ts` | client `test/voice-browser.test.tsx`; contracts `test/voice-browser.test.ts`; providers `test/voice-catalogue.test.ts`; coordinator `test/voice/catalogue-preview.test.ts` |
| Derived search | coordinator `src/index-db/world-index.ts`, `app-index.ts`, `queries.ts`, `sqlite.ts` | coordinator `test/index-db/cache-contract.test.ts` |
| Artifact shelf import/removal | HTML/HTM imports retain original bytes; coordinator `world-chat/html-text.ts` supplies the inert reading text used by both `world-chat/document-text.ts` and `artifacts/extraction.ts`. Desktop pickers inherit `artifacts/filing.ts` extensions. Client `screens/world.tsx`, `components/artifact-viewer.tsx`, `lib/artifact-view.ts` (current-use names); contracts `artifact.ts` (`retiredAt`, shared pickers); coordinator `artifacts/filing.ts` (`retireArtifact`, dedup restoration). Retirement retains the complete bundle and media for existing citations | client `test/artifact-viewers.test.tsx`; coordinator `test/artifacts/artifacts.test.ts`, `upload-artifacts.test.ts`; SPEC-015 R-18/R-19 |
| Audiobook readiness refresh | client `src/screens/audiobook.tsx` (`chapterSources` and `useAudiobookDoorAsk` distinguish manuscript changes from take progress); `src/lib/store.ts` (`openAudiobook` shares observed sources and deduplicated requests across page/sidebar remounts) | client `test/audiobook-door.test.tsx` covers accepted prose during narration, take-only suppression, remounts and reconnects; SPEC-047 R-16/R-29 |
| Audiobook (story) | client `src/screens/audiobook.tsx` (the door at `story/audiobook`, a show page since design turn 199 — see the next rows — with `Read the book`, `reading… n of N` and `Stop`, `BookPriceSheet` confirming by token), the `Audiobook` rail entry with the chapters read in `screens/production-shell.tsx`, `src/screens/chapter-audiobook.tsx` (`useChapterAudiobook`: the chapter's blocks with a state each, the `Read the chapter` press with its count and price, the price confirmed by token, the player over the made takes, `Make again` for one block, the `Direct this chapter` press and the card's accept and discard; `AudiobookBlocks`, `AudiobookSide` with the block's direction — the delivery seg struck by the reader's row, the phrase, the speed, cues placed at the selection, the plan's report — `DirectionCard`), the `Manuscript · Audiobook` view row, the hidden editor and the dock's prompts in `screens/chapter-workspace.tsx`, the `audiobook` / `direction` / `audiobookRecords` / `audiobookDoor` / `audiobookBook` / `audiobookNotes` state — the runs kept across a refresh and reset on a rejoin — and the `readAudiobookChapter` / `readAudiobookBlocks` / `stopAudiobook` / `setAudiobookReading` / `setAudiobookBlock` / `directChapter` / `acceptDirection` / `dismissDirection` / `openAudiobook` / `readAudiobookBook` / `stopAudiobookBook` senders in `lib/store.ts`; contracts `src/audiobook.ts` (`audiobookBlocks` — the title first, a scene break a separator — `audiobookBlockState` with the direction's hash, `audiobookCounts`, `audiobookDirectionFor`, `audiobookDirectionHash`, `ChapterAudiobookSchema` with `direction`, `AudiobookDirectionSchema`, `AudiobookBookSchema`, the door's `AudiobookDoorSchema` with a row a chapter, a voice row a reader and the price, `audiobookRowLabel`, `audiobookDoorLine`, `formatRunningTime`), `src/cadence.ts` (`phrase` on the plan and the row, `mapCadence` rendering it, `cadenceSupport`), the `audiobook` member of `ArtifactGenerationSchema` (`artifact.ts`) with the direction's name and the provider-text digest, the `read-audiobook-chapter` / `stop-audiobook` / `set-audiobook-reading` / `set-audiobook-block` / `direct-chapter` / `discard-direction` / `accept-direction` / `open-audiobook` / `read-audiobook-book` / `stop-audiobook-book` frames and the `audiobook.*` / `direction.*` events; coordinator `src/productions/audiobook.ts` (the record at `productions/<id>/.audiobook/chapters/<chapter>.json`, read from the first build's `.audiobook/<chapter>.json` until a write moves it, and the book's reading at `.audiobook/book.json`, `planAudiobook`, `assignReaders`, `presentTakes`, `checkDirection`, `writeBlockDirection`), `src/productions/audiobook-direction.ts` (`directChapter`: the model asked per block in the cast's discipline, `verifyDirections` and `conformInput` holding every control to the block and its reader's row, `acceptDirections`), `src/productions/audiobook-run.ts` (`prepareChapter`, then `runAudiobookChapter`: every block not made, in order, the narrator standing in for a voice that cannot speak now, each block's direction mapped for its reader or refused in one clause, priced once by the row's billing unit unless the book priced it, a cached line adopted, parts joined for a block over the reader's cap, each take filed by `fileGeneratedArtifact` as the production's own and written into the record before the next; an offline connection failure uses `queue/classify.ts` to interrupt before later passages and preserve successful takes/parts for explicit retry), `src/productions/audiobook-book.ts` (`audiobookDoor`: every chapter prepared as its press would prepare it, the voices and the price over them; `runAudiobookBook`: the chapters with prose in order, priced once, each its own run under the book's signal; `conformDirections`: every standing direction re-checked against its reader when the reading or a voice changes), the handlers, the job waiter, the held proposal and the book's register in `src/coordinator.ts`, the one-synthesis-at-a-time lane in `src/voice/service.ts`, the scanner's stamp and the sidecar boundaries (`world/scan.ts`, `world/commit.ts` `AUDIOBOOK_TAKE_SCHEMA_VERSION`, `AUDIOBOOK_DIRECTION_SCHEMA_VERSION`) | coordinator `test/productions/audiobook.test.ts`; client `test/chapter-audiobook.test.tsx`, `test/audiobook-door.test.tsx`; contracts `test/audiobook.test.ts`, `test/cadence.test.ts`; [design turn 146](../../design-system/Arke%20Studio.dc.html#t146); SPEC-047 §3.1 slices 1–3 |
| Audiobook page as a show page (design turn 199) | client `src/screens/audiobook.tsx`: the hero (key art backdrop, title, one meta line from `chapterSeconds`/`formatBookLength`, presses by state — Listen or `Continue · Chapter N · m:ss` from `keptPlace` (the player's own `audiobookPlaceKey` record), Export, `Read the book` only while the door's price has chapters, with `readingWarning`'s one word — and `MoreMenu` with Reading, Narrator and Make a cover), `CastRow`/`CastCard` (the narrator first, a designed voice's sheet look via `narratorPicture`, then the door's `cast`), the chapter episodes (`chapterHeading`, `chapterStateWord`, the row's `picture`, the listened bar), `ReadingSheet` (the reading seg, the narrator row to `NarratorDialog`, a row a speaker, the book note and `SpeakerNoteInput` via `NoteRow`/`SpeakerNoteInput` and `BookRequests` from `chapter-audiobook.tsx`, Done) and `src/screens/audiobook-show.css`; the player in the page's flow: `useDockHost` in `src/components/player.tsx` portals the app's one `PlayerDock` into the page's `.fy-abshow__dock` as the 64-high `fy-dockbar` (`player.css`), floating everywhere else; the phone page is deep in `screens/production-shell.tsx`; contracts `AudiobookRowSchema.picture` and `AudiobookDoorSchema.cast`; coordinator `audiobookDoor` in `src/productions/audiobook-book.ts` fills both, `chapterFirstPicture` in `src/productions/audiobook-listening.ts` | client `test/audiobook-show.test.tsx`, `test/audiobook-show-layout.test.tsx` (headless Chrome: every press inside the hero at 1440×900, 1100×790 and a 720 column), `test/audiobook-door.test.tsx`, `test/audiobook-listen.test.tsx`; coordinator `test/productions/audiobook.test.ts`; [design turn 199](../../design-system/Arke%20Studio.dc.html#t199); SPEC-047 |
| Audiobook player (story) | After export, client `audiobook-export.tsx` offers Open player through `open-exports-folder`; coordinator `audiobookPlayerFile` in `productions/audiobook-export.ts` requires a listed audiobook package and a contained player path before the existing host opener. Contracts `test/audiobook-export-frames.test.ts` checks the exact HTML filename boundary. The player: contracts `src/audiobook-player.js` (framework-free, one module for the app and the package as turn 156's is: two `<audio>` elements so the next take is loaded before one ends, the gap marks and Text, available/complete chapter counts and recorded-audio remaining time, picture crossfade, default-on audio-clock Slow push with local preference and Reduced-motion latch (turn 211/R-75; exact hold/focus passed by app and package), Chapters, speed with the pitch kept, the sleep timer, the place kept by block and offset, Media Session, `update` for a newer plan) with `audiobook-player.d.ts` and `audiobook-player-source.ts` written by `scripts/interactive-player-source.mjs`; client `src/components/audiobook-player.tsx` (`ListenButton` on a chapter in `screens/chapter-workspace.tsx`; the door's Listen and Continue in `screens/audiobook.tsx` open `AudiobookPlayerView` directly, `AudiobookPlayerView` asking `openAudiobookListening` again as takes land). Pictures on blocks: client `src/components/audiobook-picture.tsx` (`BlockPicturePanel` under the block's panel in `screens/chapter-workspace.tsx` — World · Cast · Scenes by `worldImageReferences` group, Generate through a new Bench session — `useChapterPictures` over contracts `pictureSpans`, `PictureChip` in `AudiobookBlocks`' margin, `setAudiobookPicture` in `lib/store.ts`). The package: coordinator `src/productions/audiobook-export.ts` (`exportAudiobookPlayer` — the chapters read whole, joined through `opts.ffmpeg` or shipped as made, staged then moved into `exports/audiobook-<production>-<id>/` under the gate; `packageProblems`; `listWebPackages`), the `export-audiobook-player` / `list-web-packages` frames, `open-exports-folder`'s `dir`, the `audiobook.exported` / `web-packages.listed` events; client `src/components/audiobook-export.tsx` (the sheet the door's Export opens, `WebPackages` in `screens/publications.tsx`). The plan: contracts `src/audiobook-listening.ts` (the listening plan: `listeningChapter` — the made takes back to back on one clock, the unread blocks as gaps, `placePictures` following a picture's words, `pictureHolds` with the twenty-second flag, `blockSentences` for Text, `pictureSpans` for the chapter view, `bookPlace`), `src/audiobook-pictures.ts` (`pictures` on `ChapterAudiobookSchema`), the `open-audiobook-listening` / `set-audiobook-picture` frames and the `audiobook.listening` event; coordinator `src/productions/audiobook-listening.ts` (`audiobookListening` over `planAudiobook` per chapter, the cover from the world's key art, `setAudiobookPicture` through the record's lane), the handlers in `src/coordinator.ts`, the boundary `AUDIOBOOK_PICTURES_SCHEMA_VERSION` (47) in `world/commit.ts` raised by `writeAudiobook` | contracts `test/audiobook-listening.test.ts`; coordinator `test/productions/audiobook-listening.test.ts`; client `test/audiobook-player.test.ts`, `test/audiobook-listen.test.tsx`, `test/audiobook-picture.test.tsx`, `test/audiobook-export.test.tsx`; [design turn 186](../../design-system/Arke%20Studio.dc.html#t186); SPEC-047 R-66..R-73 |
| Audiobook video (story) | the plan: contracts `src/audiobook-video.ts` (`AudiobookVideoOptionsSchema`; `videoSegments` — the title card, the cover blurred before the first picture, each picture held until the next — `segmentFades`, `coverCrop` (a picture filling the frame around its focus, 16:9 and 9:16 alike) and `pushWindow`, `chapterCues` and `burnedCues` from the listening plan's sentences (cut into cues of two lines at the phrases, 1.2–6 s on screen), `bookParts` at twelve hours, `videoFileName`/`videoFolderName`, `videoEstimate` over measured `VideoRates`), `focus` on `AudiobookPictureSchema` and `ListeningPictureSchema`, the `export-audiobook-video` / `read-audiobook-video` / `set-audiobook-picture-focus` frames, `open-exports-folder`'s `file`, the `audiobook.video-exported` / `audiobook.video-state` events and `export.progress`'s `video` and `audiobook-video` kind; coordinator `src/productions/audiobook-video.ts` (`exportAudiobookVideo` — every chapter on its one mix via `audiobookListening`'s `mixAll`, one ffmpeg encode a chapter through `opts.ffmpeg` with the graph in a `-/filter_complex` file, cached at `.cache/audiobook-video/<production>/<chapter>/<digest>.mp4`, a book joined by the concat demuxer with an ffmetadata chapter list, a `job.json` note resumed by `pendingVideoJobs`; `audiobookVideoState`; `listVideoExports`; `readPictureSize` for the crop), `runAudiobookVideo` / `resumeAudiobookVideos` in `src/coordinator.ts`, `setAudiobookPictureFocus` in `src/productions/audiobook-listening.ts`, `AUDIOBOOK_PICTURE_FOCUS_SCHEMA_VERSION` (64); desktop `src/export-ffmpeg.ts` (`onSeconds`, and a graph file proves the font). The sheet: client `src/components/audiobook-export.tsx` (`AudiobookExportSheet` — the three kinds, the Video rows, the finished files, the phone's sheet from the foot) over `src/components/audiobook-video.tsx` and `audiobook-video.css` (the t197 port: `VideoOptionRows`, `useVideoState`/`videoQuote` for the price, `VideoPreview` with the focus drag, `VideoFiles`, and Activity's `VideoRunningRow`/`VideoDoneRow` placed by `activity-panel.tsx`; contracts `computeRunning` gives a video's row `video` and `videoPlaceLine`); `exportAudiobookVideo`/`readAudiobookVideo`/`setAudiobookPictureFocus` and `ExportState.video`/`made` in `lib/store.ts` | contracts `test/audiobook-video.test.ts`; client `test/audiobook-export.test.tsx`; coordinator `test/productions/audiobook-video.test.ts` (renders through the shipped ffmpeg when `apps/desktop/build-resources/ffmpeg` or `ARKE_FFMPEG` has one); desktop `test/export-ffmpeg.test.ts`; [design turn 197](../../design-system/Arke%20Studio.dc.html#t197); SPEC-047 |
| Audiobook timing (story) | contracts `src/audiobook-timing.ts` (timing held to the blocks: `BlockTimingSchema` — start, `under`, trim by take, nudge, `by` — `AudiobookReactionSchema`, `AudiobookBedSchema`, `AudiobookBlockSoundSchema` on `ChapterAudiobookSchema`; `placeAnchor` following words and telling a removed block; `timeChapter`, the chapter's clock with the timing applied, `skip` for the mix and `estimate` for the view; `chapterMix`, `mixKey`, `duckEnvelope`, `bedFade`), `src/audiobook-timing-proposal.ts` (Propose timing: `proposeTiming` by rules, `applyTimingProposal` never over the author's, `proposalCounts`; the `propose-audiobook-timing` / `accept-audiobook-timing` frames and the `audiobook.timing-proposal` event; coordinator `proposeChapterTiming` hearing each take's end, `acceptTimingProposal`; legacy coordinator/transport support retained; the unreachable client proposal flow was retired in #2789), the `set-audiobook-timing` / `render-audiobook-mix` frames and the `audiobook.mix` event; coordinator `src/productions/audiobook-timing.ts` (`timingBlocks` by the player's words rule, `chapterTiming`, `setBlockTiming` with the Performed lock, `rekeyTiming`), `src/productions/audiobook-mix.ts` (the one renderer: `mixSamples` on samples at 24 kHz — voices at their places, beds looped, faded and ducked, sounds, one loudness after the mix and a soft knee — and `renderChapterMix` into `.cache/audiobook-mix/`), `plannedReactions` (reactions read as blocks by `prepareChapter` in `audiobook-run.ts`, a sound sent as the reader's tag), `setReaction` / `setBed` / `setBlockSound` (the `set-audiobook-reaction` / `-bed` / `-sound` frames, a source only from the world's shelf), the handlers in `src/coordinator.ts`; heard as set in the player and the package: `audiobookListening` gives a chapter with timing its `mix` (rendered by the same renderer, blocks placed on its clock by `listeningChapter`'s `timed`), `playerChapters` plays it as the chapter's audio, and `exportAudiobookPlayer` ships it; client `src/screens/chapter-timing.tsx` (shared `BlockTimingPanel`, `useMixPlayer` and `betweenClocks`; Audio Studio owns the current timing workspace, and the orphaned Timing view was retired in #2789) and `src/components/audiobook-beds.tsx` (`BedPanel`, `ReactionsPanel`, `soundsByTab`); the boundary `AUDIOBOOK_TIMING_SCHEMA_VERSION` (48) in `world/commit.ts` raised by `writeAudiobook` | contracts `test/audiobook-timing.test.ts`; coordinator `test/productions/audiobook-timing.test.ts`; client `test/chapter-timing.test.tsx`; [design turn 187](../../design-system/Arke%20Studio.dc.html#t187); SPEC-047 R-80..R-89 |
| Audiobook motion and measured captions (turn 208) | contracts `audiobook-motion.ts`, `audiobook-word-timing.ts`, `audiobook-video.ts` (`captionWordParts`/`highlightedCaptionAss`); coordinator `productions/audiobook-motion.ts` quotes and preserves source/candidates, `audiobook-word-timing.ts` binds exact saved audio/text and maps trims, `audiobook-listening.ts` annotates shared playback, `audiobook-video.ts` renders muted clips and discrete word highlights; client `audiobook-motion.tsx`, `audiobook-word-timing.tsx` (separate preparation decision and exact-block retry) and `audiobook-timing-activity.tsx` (distinct timing progress); voice `VoxaClient.transcribeWords` requires explicit runtime readiness and maps bounded known local 422 refusal details to safe review reasons, retaining status-only fallback for unknown responses; world boundary73 | contracts/coordinator `test/**/audiobook-motion.test.ts`, coordinator `test/productions/audiobook-word-timing.test.ts`, client `test/audiobook-player.test.ts`, voice `test/word-timing.test.ts`; [design208](../../design-system/Arke%20Studio.dc.html#t208); SPEC-047 R-181..R-184 |
| Audiobook block seams (story) | contracts `src/audiobook.ts` (`AudiobookSeamSchema` — a join or split between two turns, named by their places and `audiobookSeamHash` of their words — in `ChapterAudiobookSchema.seams`; `audiobookBlocks` applying them through `audiobookBlockOptions(book, record)`: a join keeps the first block's key, a split's later part the next free `p<paragraph>.<n>`, the shaped block marked `shaped` with its `sources` and `starts`, a seam found by its words when its place moved and dropped when they changed, joins of two voices under Cast held, a join past `AUDIOBOOK_JOIN_MAX_SECONDS` held; the `seams` view with every gap (`AudiobookGap`: Join or Split, the anchor, `auto`, the limit) and `audiobookSeamLabel`; `audiobookBlockState` saying `not made` for a shaped block; `audiobookBlockPlan` and `audiobookRekeyed` directing a shaped block from its sources' entries), `src/audiobook-listening.ts` (`placePictures`: a join shows the first picture among its blocks, the rest `off`), the `set-audiobook-seam` / `reset-audiobook-seams` frames; coordinator `src/productions/audiobook-seams.ts` (`setAudiobookSeam`, `resetAudiobookSeams`, `SeamRefusal`) through `updateAudiobook`, then `followChapterTakes` in `audiobook-book.ts` finding old takes by key and words, moving unique exact selected aliases atomically so a later replacement and paragraph shift retain the author's current choice while old media stays on the shelf; `writeBlockDirection` keeping a join's and a shaped block's own entries, the run writing no carried direction for a shaped block, the cases in `src/coordinator.ts` (refused while the book is read), `AUDIOBOOK_SEAMS_SCHEMA_VERSION` (66) raised by `writeAudiobook`; client `screens/chapter-audiobook.tsx` (`useChapterAudiobook`'s `seams` — press, reset, the blocks made again — the hover Join and Split in `AudiobookBlocks` with the picture's confirm, `BlocksPress`, `useBlockSeamActs` for the phone's sheet and `BlockPanel`'s `acts` / `lines`, Reset in the phone's ⋯), `components/voice-direction.tsx` `DirectedText`'s `gap`, the `fy-ab__seam` styles in `chapter-responsive.css`, `setAudiobookSeam` / `resetAudiobookSeams` in `lib/store.ts` | contracts `test/audiobook-seams.test.ts`; coordinator `test/productions/audiobook-seams.test.ts`; client `test/chapter-audiobook.test.tsx` (block seams); [design turn 198](../../design-system/Arke%20Studio.dc.html#t198); SPEC-047 R-147..R-152 |
| Audiobook modal reviews | client `components/page-sheet.tsx` and `lib/overlays.ts` keep only the newest modal/layer active; `editor-dialog.tsx` suspends covered focus handlers; `screens/chapter-workspace.tsx` opens Direct and every Read quote above the block and dock, with no automatic block selection; `components/audiobook-illustrate.tsx` presents the proposal as a native modal and closes on Accept | client `test/sheet-stacking.test.tsx`, `test/chapter-audiobook.test.tsx`; `node scripts/smoke-audiobook-panels.mjs` checks native input containment and four viewport widths; SPEC-047 R-126, R-129 |
| Named saved looks and chapter Looks overview (turns 207/209/210) | contracts `src/reference.ts` (`CharacterLook.name`, `lookName`); coordinator `src/references/kit.ts` (`renameCharacterLook`, existing kit commit gate) and schema-72 sidecar fence in `src/world/commit.ts`; client `components/saved-look-collection.tsx` / `.css` share thumbnail browsing and rename between `audiobook-look.tsx` and `audiobook-new-look.tsx`; `audiobook-look.tsx` keeps compact choices and warnings above a folded Chapter details disclosure with existing blur writes, Add and Derive; `PageSheet.preserveReturnFocus` retains nested return paths; `components/chapter-look-sheet.tsx` measures real chapter chrome for phone Looks sheets with a short-window fallback, leaving other PageSheet geometry unchanged; `chapter-workspace.tsx` retains the selected passage independently of responsive inspector visibility and keeps the narrow chapter action band reachable | contracts `test/saved-look-name.test.ts`; coordinator `test/references/look-names.test.ts`; client `test/saved-look-collection.test.tsx`, `test/audiobook-looks-sheet.test.tsx`, `test/audiobook-new-look.test.tsx`, `test/chapter-look-sheet.test.tsx`, `test/chapter-audiobook.test.tsx`; [turn 207](../../design-system/Arke%20Studio.dc.html#t207), [209](../../design-system/Arke%20Studio.dc.html#t209), [210](../../design-system/Arke%20Studio.dc.html#t210); SPEC-017 R-29, SPEC-047 R-180 |
| A character's body reference, and Compare on More looks | contracts `src/reference.ts` (`ReferenceKit.bodyReference`, `bodyReferenceLook`, `lookCarries`: the one rule for what a new look is drawn from, read by the request and by the dialog); coordinator `src/references/kit.ts` (`setBodyReference`), `src/commands/character-looks.ts` (`set-character-body-reference`), `src/references/generate.ts` (`characterLookRequests` sends main photo, body reference, staged picture, in that order, with role `body` and the words that tell them apart; a close view and a one-picture model carry none) and the schema-171 sidecar fence in `src/world/commit.ts`; `world-chat/target-reads.ts` labels the look's picture for Arke. Client `screens/character-reference.tsx` (the Body reference box, the dialog's Drawn from row), `components/look-compare.tsx` (the Compare row, also on Arke's look card through `take-comparison-card.tsx`), `screens/character-pages.css` | coordinator `test/references/body-reference.test.ts`, `test/world-chat/retrieval.test.ts`; client `test/character-looks-request.test.tsx`, `test/production-card-media.test.tsx`; issues 3473, 3474 |
| The pictures a new view of a place is drawn from | contracts `src/reference.ts` (`ViewReferencesSchema`: up to four pictures, each with what it gives; `viewCarries`: the one rule for what a view carries, the place's own view first and never displaced, read by the request, the card and the dialog; `referenceRoleLabel`; `VIEW_REFERENCES_SCHEMA_VERSION` 172), `src/world-image-references.ts` (`viewReferencePictures`: the world's pictures and its props'), the `references` field on `frames.ts` `generate-location-view` and on the `location-view` operation in `world-chat-actions.ts`; coordinator `src/references/generate.ts` (`locationViewRequests` builds the request for the dialog's command and for Arke's card: byte-identical when nothing is named, else a sentence for each picture that rides and its role and words in `referenceRoles`; `unknownViewReference`, `viewReferencesLeftBehind`), `src/world-chat/image-generation.ts` (the card's references and exclusions), `generation-quotes.ts` (the role under each picture), `actions.ts` (`borrowedKitsOf`: a view naming another kit's picture reads that kit beside its own; the schema raised by a card that carries the names). Client `components/view-references.tsx` (the Drawn from rows and their picker), `screens/location-reference.tsx` (Add a view), `screens/fidelity.css` | coordinator `test/references/view-references.test.ts`, `test/world-chat/generation-quotes.test.ts`, `test/world-chat/actions.test.ts`; contracts `test/view-references.test.ts`; client `test/location-view-references.test.tsx`; issue 3456 |
| The pictures a new look is drawn from, on Arke's card | contracts `src/reference.ts` (`lookReferenceCarries`: the one rule, the main photo for the face and the body reference for the figure first and never displaced, then the pictures named, each with what it gives; `LOOK_REFERENCES_SCHEMA_VERSION` 174), the `references` field on the `character-looks` operation in `world-chat-actions.ts` (the view's `ViewReferencesSchema`); coordinator `src/references/generate.ts` (`characterLookRequests`: byte-identical when nothing is named, else a sentence for each picture that rides and role `borrowed` with its words; `lookDrawnFrom`: the card's Drawn from and Stay close / Push it rows and what is left behind), `src/world-chat/image-generation.ts`, `actions.ts` (`borrowedKitsOf` for a look too; the schema raised by a card that carries the names). The More looks dialog names none yet | coordinator `test/references/look-references.test.ts`, `test/world-chat/generation-quotes.test.ts`, `test/world-chat/actions.test.ts`; contracts `test/view-references.test.ts`; issue 3464 |
| Audiobook pictures proposed by Arke (story) | the chapter's look (design turn 191c): contracts `src/audiobook-look.ts` (`AudiobookLookSchema` on `ChapterAudiobookSchema.look`, `mergeLook` — the author's lines never replaced —, `editLook`, `lookLinesFor`, `pictureLookFor`/`pictureLookChanged` for a picture's kept `look`), `src/world-image-references.ts` `sheetReferencePicture`; coordinator `src/productions/audiobook-look.ts` (`chapterPeople` supplies bounded POV, authored look and relationship identity context; `resolveChapterPerson` resolves unambiguous short names, the prompt, `verifyLook`, `deriveChapterLook`, `writeDerivedLook`, `setChapterLook`), contracts `src/audiobook-location.ts` supplies exact saved-name candidates and read-only location coverage evidence (including unresolved place descriptions and the eight-place prompt bound); coordinator `src/productions/audiobook-location.ts` supplies `chapterPlaces` and retains unknown picture places without inventing a sheet; the `derive-audiobook-look` / `set-audiobook-look` cases in `coordinator.ts`, schema 49 raised by `writeAudiobook`; client `components/audiobook-look.tsx` (the chapter Looks sheet drawn on the body, opened from the block's Picture); Suggest picture (turn 191a): contracts `src/audiobook-illustrate.ts` (`PictureSuggestionSchema`, `PictureWho`, `pictureBench`, `priceLabel`), coordinator `src/productions/audiobook-picture-suggest.ts` (`suggestPicture`, `pictureWho` through `referenceBudget` at the model's limit, `pictureQuote`, `clipPrompt`), the `suggest-audiobook-picture` / `make-audiobook-picture` cases in `coordinator.ts` with `makeBenchPicture` (a Bench session of its own, planned by `planBenchDispatch`, kept by `fileBenchTake` — also what Bench Keep uses), client `components/audiobook-suggest.tsx` (the card in the block's Picture); Illustrate this chapter (turn 191b, 191d): contracts `src/audiobook-illustrate.ts` (`pictureStarts`, `pictureCap`, `thinPictures` — the pace and the twenty-second rule —, `IllustrationProposalSchema`, `illustrationTotal`, `IllustrationProgressSchema`), coordinator `src/productions/audiobook-illustrate.ts` (`proposeIllustrations`; shared `audiobook-picture-brief.ts` retains unresolved identities and carries/checks detail-owner references) and `runIllustration` in `coordinator.ts` (the `illustrate-chapter` / `accept-illustration` / `stop-illustration` / `discard-illustration` cases; held and replayed like Direct), client `components/audiobook-illustrate.tsx` (the dock's card, the dashed `ProposedChip`), `lib/store.ts` `illustration`; Only this picture (turn 193d): contracts `src/audiobook-look.ts` (`MAIN_PHOTO_LOOK`, `PictureOwnLooksSchema` on `ChapterAudiobookSchema.ownLooks`, `pictureOwnLooks`, `ownLookPicks`), `src/reference.ts` `kitLookLibrary`, `PictureWho.only` and `ridingPicks`, the `choose-audiobook-look` frame's `block`/`only`, `make-audiobook-picture`'s `looks`, `rewrite-audiobook-picture-prompt` and `audiobook.picture-prompt`; coordinator `chooseChapterLook` (held on the block), `pictureWho`'s `own`, `blockOwnLooks`, `src/productions/audiobook-picture-rewrite.ts` (Update prompt, and a proposal's row on a block holding a look), `AUDIOBOOK_OWN_LOOKS_SCHEMA_VERSION` (65); client `components/audiobook-picture-card.tsx` (`LookMenu`'s two boxes, `withOwnLooks`, the Look changed mark and Update prompt) | contracts `test/audiobook-look.test.ts`, `test/audiobook-look-only.test.ts`; coordinator `test/productions/audiobook-look.test.ts`, `audiobook-picture-only.test.ts`; client `test/audiobook-look.test.tsx`, `test/audiobook-picture.test.tsx`; coordinator `test/productions/audiobook-picture-suggest.test.ts`, `audiobook-illustrate.test.ts` (shared `picture-harness.ts`); contracts `test/audiobook-illustrate.test.ts`; [design turn 191](../../design-system/Arke%20Studio.dc.html#t191), [193](../../design-system/Arke%20Studio.dc.html#t193); SPEC-047 R-98..R-104, R-115, R-146 |
| Reusing a saved Bench picture | contracts `src/bench-reference.ts` holds the existing token vocabulary (re-exported by `bench.ts`). Client `audiobook-made-picture.ts` retains actual frozen references for standalone edits separately from authored cast/shot facts; `audiobook-picture-card.tsx` reports unrecorded facts honestly. Coordinator `productions/audiobook-picture-reuse.ts` verifies contained reference bytes and restores ordered tokens/model/params into an ordinary no-spend Bench draft; Make again uses existing dispatch/quote/selection guards. No new persisted picture metadata | coordinator `test/productions/audiobook-picture-reuse.test.ts`; client `test/audiobook-picture.test.tsx`; SPEC-047 R-99, R-103, R-126; issue #2143 |
| Production artifact shelf | client `screens/production-artifacts.tsx` (the world's shelf and this production's own in one grid, `only here` on the card, `Remove`/`Lift facts` on owned files alone), `lib/artifact-view.ts` (`artifactsForProduction`, `productionShelf` — the set the page shows and the rail row counts); contracts `frames.ts` `upload-artifacts.production`; coordinator `upload-artifacts` files at that scope, world by default, and raises `artifact.notice` for a large picked file so the consent retry exists; `artifacts/filing.ts` `reownOnDuplicate` keeps an import from re-homing bytes the world already holds (only the §2.5 re-file transfers) | client `test/production-artifacts.test.tsx`; coordinator `test/artifacts/upload-artifacts.test.ts`; SPEC-020 R-13, [design turn 134](../../design-system/Arke%20Studio.dc.html#t134) |

## Workflow traces

### Review readiness and repair a founding build

Contracts `genesis-readiness.ts` separates blockers, approval work, possible conflicts and
optional/open choices. Coordinator `harness/genesis-readiness.ts` joins approved content,
verified import evidence and media selections; private choices are fenced by review digest.
`world/founding-build.ts` binds Begin to the current approved blueprint, model/estimate and
media choices. Client `components/genesis-readiness.tsx` hosts review and existing build
retry/stop controls in founding and world chat. Checks: coordinator
`test/harness/genesis-readiness.test.ts`, `test/world/founding-build.test.ts`;
client `test/genesis-readiness.test.tsx`.

### Resume a founding conversation

Client `screens/new-world.tsx` and `lib/store.ts` send `genesis-list` / `genesis-load`.
Coordinator `harness/genesis-conversation.ts` uses the existing world-chat journal for
the transcript and `harness/blueprint.ts` for the current draft. `world/founding-build.ts`
transfers the same conversation into the created world with idempotent appends.
Contracts `genesis-review.ts` defines exact content cards and decisions; `frames.ts` and
`events.ts` carry `genesis-review`, `genesis-decide` and correlated review responses.
Client `components/genesis-review.tsx` and `lib/store.ts` track pending decisions;
coordinator `harness/genesis-review.ts` journals decisions and selects the approved blueprint
for `world/founding-build.ts`. Checks: coordinator `test/harness/genesis-review.test.ts`
and client `test/genesis-review.test.tsx`.
See [founding chat](founding-chat.md) for lifecycle and recovery checks.

The founding composer sends an optional `genesis-chat.modelId`; `harness/genesis.ts` opens a
new session with restored history when that choice changes. Client `chatPending` covers the
send-to-running interval. `genesis.chat-result` correlates acceptance or refusal to the submitting
device, preserving a refused message in its composer. The founding picker disables models known
to lack tools; coordinator admission rechecks explicit choices against the live catalogue and
the same availability rules before starting the session. Readiness remains available for
approved predecessors of revised cards.
`genesis.review-error` carries content, readiness and voice review
failures separately from turn status; background reads share the founding serialization lane.
Checks: client `test/genesis-resume.test.tsx`; coordinator `test/harness/genesis.test.ts`.

### Inspect a recorded speaker's lines

Client `screens/chapter-audiobook.tsx` requests `preview-audiobook-script` on opening the Lines
sheet, after reconnecting and after keeping recordings. Coordinator `productions/audiobook-lines.ts` reads the same
current cast and takes as script export; `audiobook.script` returns line, chapter, recording,
awaiting and uncast counts without writing an export or script manifest. Checks: client
`test/chapter-audiobook.test.tsx`; coordinator `test/productions/audiobook-lines.test.ts`.

### Recover local writing-model health

Providers `clients/ollama.ts` marks health misses as transient. Coordinator `providers/service.ts`
retains a successful provider validation for one miss within 90 seconds. OpenCode owns the
writing inventory. A second provider health miss or a witnessed empty runtime removes runtime
availability. HTTP turn timeouts remain turn errors. Checks: coordinator
`test/spec008/providers.test.ts`; providers `test/clients.test.ts`.

### Audition founding voices

Contracts `genesis-voices.ts` defines voice intents and immutable audition candidates.
Coordinator `harness/genesis-voices.ts` owns preview plans, private audio and decisions;
`voice/service.ts` supplies the catalogue and serialized local synthesis. Cloud auditions
use the existing queue and ledger. `coordinator.ts` finalizes queued auditions into private
candidates before their Activity rows become deletable. `world/founding-build.ts` installs approved voices through
`sheets/authoring.ts`. Client `components/genesis-voices.tsx` renders audio and separate
generation/assignment controls. Checks: coordinator `test/harness/genesis-voices.test.ts`,
`test/world/founding-build.test.ts`; client `test/genesis-voices.test.tsx`.

### Chapter audio and picture spend

`spend/rollups.ts` shares ledger accounting with video spend while tracking chapter narration
and illustration ownership. `spend/chapter-history.ts` reads retained audiobook media identities
with a file-stamped cache; no money comes from artifact/take costs. Coordinator illustration
enqueue freezes `chapterSpend` before dispatch. Client `production-spend.tsx` reuses the summary
and receipt sheet on `production-dashboard.tsx`, with explicit scope and no video counts.
Checks: coordinator `test/spend/rollups.test.ts`, `read.test.ts`, illustration enqueue tests;
client `test/production-spend.test.tsx`; `scripts/smoke-story-spend.mjs`. Turn 282, SPEC-008,
issue #2820. See [production spend](production-spend.md).

### PNG preparation without blocking the coordinator

Coordinator `references/png-runner.ts` serializes bounded worker tasks for reference kits,
board crops, chat renditions and image validation; `png-worker.ts` uses the unchanged codec
and location-sheet compositor. Callers await termination; existing abort signals cancel active
or queued work. Desktop ships the adjacent worker unpacked, and the engine bundles it beside
its entry points. The small synchronous codec API (including editor text drafts) remains.
Checks: `test/references/png-runner.test.ts` plus the existing reference, board and chat-image
tests. SPEC-010 R-10; issue #2818. This does not move the coordinator out of Electron main.

### Generate and approve founding images

Contracts `genesis-images.ts` defines intents, candidates, selections and review plans;
`frames.ts` and `events.ts` carry the chat commands. Coordinator `coordinator.ts` routes
`genesis-images`, `genesis-image-generate` and `genesis-image-decide` to
`harness/genesis-images.ts`, which freezes media and persists exact-hash decisions outside
the harness workspace. `harness/genesis-image-carry.ts` files artifacts and installs approved
main photos and location views through reference services. `world/founding-build.ts` replaces
the corresponding paid work with the selected image. Queue finalization in `coordinator.ts`
preserves generated candidates before Activity allows deletion; retrying this local filing
never contacts the provider again.

Client `components/genesis-images.tsx`, `screens/new-world.tsx` and `lib/store.ts` render generation
authorization separately from actual-image approval. Tests: coordinator
`test/harness/genesis-images.test.ts`, `test/dispatch-refusal.test.ts`,
`test/world/founding-build.test.ts`; client `test/genesis-images.test.tsx`.

### Adopt an existing cast portrait

Legacy cast portraits can be explicitly adopted on Character Reference (#1913). The existing
`choose-anchor` frame accepts `selection.source: "legacy-portrait"`; coordinator
`references/main-photo.ts` validates the fixed contained portrait and reuses upload take recording
and kit/review acceptance, preserving the original file. Its commit precondition prevents
replacing an identity accepted concurrently. Client `ImageDialog` reports image availability so
the control appears only for an existing portrait with no accepted main photo. Tests live in
`references/main-photo.test.ts`, `references/manual-upload.test.ts` and the character layout smoke.

### Import a finished character look

The character gallery, production cards, cast and shot editors share captions from
`lib/look-tile-label.ts`. Import this helper directly to keep the gallery and
generation dialog out of the startup bundle.

Finished character looks enter through client `components/character-look-import.tsx`, using the
shared PageSheet, bounded browser-media reader and correlated `character-look.imported` event.
`screens/character-pages.css` keeps its phone sheet and bounds the larger dialog; the shared
Button opens the native image picker. `scripts/smoke-character-layout.mjs --pages-only --route looks --import-look`
checks responsive composition, keyboard cancellation and the import receipt states.
Coordinator `references/look-import.ts` validates the image and current character; `references/takes.ts`
records the immutable unreviewed user take with name, type, source filename/hash and zero cost.
The existing More looks gallery and `accept-character-look` command own review and acceptance.
Tests: coordinator `test/references/look-import.test.ts`; contracts `test/character-look-import.test.ts`.

### Author props and state references in chat

Contracts `prop.ts`, `genesis-review.ts` and `world-chat-actions.ts` define founding
props and the typed `prop-authoring` / `prop-reference` actions. Coordinator
`harness/genesis-props.ts` derives stable founding identities; `references/props.ts`
owns names, states and acceptance. `world-chat/actions.ts` previews exact changes and
filed images, then uses those services after approval. Artifact links and state acceptance
commit together. `harness/genesis-image-carry.ts` installs approved founding references.
Checks: coordinator `test/world-chat/actions.test.ts`, `test/world/founding-build.test.ts`.

Prop library binding (#1921) uses the shared `PropStateSelection` contract and
`references/props.ts` acceptance for both chat and the prop screen's existing
`ReferencePickerDialog`. Artifact choices pin the selected hash and shown reference;
acceptance copies an immutable take and commits the reference and artifact link together.
`world-chat/target-reads.ts` bounds reference/artifact pages, splits large records without
dropping fields, and serves exact `propId` / `artifactId` reads. Only the matching
`prop-reference` action may use those scoped receipts. Checks: coordinator
`test/world-chat/retrieval.test.ts`, `test/references/prop-state.test.ts` and client
`test/props-screen.test.tsx`; design master turns 69 and 105f.

Kit-scoped reference reads (#3295, SPEC-041 R-117..R-121): `list_references` with a `sheetId`
reads one character's or location's kit, its takes, reviews, previews and staged pictures, with a
copyable `viewImage` on each picture, under target `sheet:<id>` and `referenceKitFence`.
`referenceKitOf` in `world-chat/actions.ts` names the one kit a `reference-*` action reads and
writes; only that kit's receipt may stand for the whole library's, and a main photo drawn from
another sheet's takes keeps the whole read. `action-guide.ts` says so on each of those entries.
With `detail: "brief"` (#3464) each take row keeps only its id, kind, media and dispatch time and
names the rest in `omitted` (`briefReferenceTakeRow`); read beyond one kit it also keeps its owner
and gains its own `viewImage`. Its page is filled by size up to 100 rows: a kit of four hundred
long takes reads in about eleven pages, fenced as the whole read.
Checks: coordinator `test/world-chat/actions.test.ts`, `test/world-chat/retrieval.test.ts`,
`test/world-chat/images.test.ts`.

Scene-scoped takes reads (#3380, SPEC-041 R-129..R-132): `list_takes` with a `sceneId` reads one
scene's share of the takes (`sceneTakeShare` in `world-chat/target-reads.ts`): the takes made for
its shots, their reviews and the shots' choices, followed through the take graph. Its target is
`<production>:<scene>`, beside a shot's `<production>:<shot>`, and `takesReadFence` recomputes
either for a cited receipt. `takesScopeOf` in `world-chat/actions.ts` names the cards a scene's
read stands for (take generation, import, filing, a cleared frame, a frame run, a scene dispatch,
and a take review or trim through the scene that holds its shot), and those a shot's read stands
for; every other take card keeps the production read.
Checks: coordinator `test/world-chat/actions.test.ts`, `test/world-chat/retrieval.test.ts`,
`test/world-chat/action-guide.test.ts`.

Chained take cards (#3417, SPEC-041 R-131): a take review or trim that waits, with `after`, on take
reviews and trims in its turn is checked against the takes those cards leave. `sequenceTurnActions`
in `world-chat/action-sequencing.ts` folds each one's change into a projected world (`afterTakeCard`,
by `applyTakeAcceptance` and `applyPassAcceptance` in `takes/review.ts`); `withChainedTakesFence` in
`world-chat/actions.ts` keeps the card's takes read under a `<read target>::chained` observation,
fenced by `chainedTakesFence` in `world-chat/target-reads.ts` with every review's time left out, and
`takesAfterDependencies` takes the card's preview against the choices the cards it waits on leave.
Checks: coordinator `test/world-chat/actions.test.ts`, `test/world-chat/action-guide.test.ts`.

### Review founding document imports

Contracts `genesis-imports.ts` defines evidence, candidate review and merge choices.
Coordinator `harness/genesis-imports.ts` reuses `artifacts/extraction.ts` for supported document
text and quote verification, freezes source copies, detects name matches and recovers prepared
draft writes. `harness/genesis-review.ts` preserves evidence through edits and requires ordinary
exact-content approval. `world/founding-build.ts` carries source artifacts and entity/canon links.
Client `components/genesis-imports.tsx`, `screens/new-world.tsx` and `lib/store.ts` present evidence,
interpretations and explicit merge/distinct/defer choices. Checks:
`test/harness/genesis-imports.test.ts` and client `test/genesis-imports.test.tsx`.

### Accept an authored proposal

Client `screens/proposals.tsx` and `domain/connected.tsx` use `lib/store.ts`'s `acceptProposal`. It sends `proposal-accept` from contracts `frames.ts`. Coordinator's matching handler checks active drafting and calls `ProposalManager.accept` in `gate/proposals.ts`. The gate checks whether the candidate can land; the world commit path owns file/version changes. The handler records conversation resolution for a landed result, emits `proposal.resolved` or `proposal.blocked` as appropriate and refreshes the world snapshot.

Follow the refusal cases too: stale bases, pending review, unresolved choices/conflicts and active drafting do not become acceptance. Read `test/gate/proposals.test.ts`, `test/gate/settle-survives.test.ts` and `test/world/commit.test.ts` in coordinator for decision and persistence coverage.

### Open a world and reconnect

Client `components/route-error-boundary.tsx` contains route render errors and resets on navigation.
World and production layouts wait for the routed world before mounting their outlets (issue 981).
Production navigation lives in `screens/production-shell.tsx` (`ProductionLayout`); `screens/fidelity.css`
distinguishes the current rail item from hover. The rail omits retired Audio/Exports destinations;
`App.tsx` retains their redirects into the Cut (SPEC-039 R-1, issue 995). Every rail row addresses
the production: `Artifacts` reaches `p/<id>/artifacts` on all three branches and counts
`productionShelf`, the set that page shows (SPEC-020 R-13, design 134).

`WorldStore.checkCurrentHistorySnapshots` reports current snapshot conflicts as world problems;
the art-direction page shows its own history warning. Writable open repairs only the known
founding-v1 master-look addition against the committed baseline. New founding previews use
`commitUnserialised` to complete the record and snapshot in one recoverable transaction (issue 979).
Bible hashes join the existing scan manifest for history validation, while outside-edit
reconciliation still excludes this ungated document. Its change-log receipt or scan baseline
validates the snapshot before `adoptBibleIfMoved` may use it as the previous version.
`scanWorld` carries each file's latest hashed change receipt into these checks, reusing its one
change-log read; pending live edits are checked against their committed hashes and version stamps.

The client sends `open-world`; Coordinator uses the world provider. `world/provider.ts` opens the filesystem-backed store, while `world/store.ts` owns recovery, ownership, scanning/indexing and watcher lifecycle. Follow the provider's failure events and client `components/world-open-refusal.tsx` for refusal presentation. Disk changes feed reconciliation and refreshed state rather than becoming invisible mutations of client state.

Snapshot refresh reads the selected store through `WorldProvider.refreshOpenWorld`, which also
updates its cached picker summary without loading or selecting a world. Rename, episode reorder,
Bible restore, scene deletion and trim commands refuse a mismatched world id before mutation
(issue #2772; SPEC-001 §2.5). Coordinator `test/world/command-scope.test.ts` covers those refusals,
valid updates and a rename completing after navigation through the authenticated transport.

On reconnect, `transport.ts` authenticates hello and sends a fresh snapshot regardless of the supplied last sequence. Sequence numbers are per connection; transient held events can be replayed after the snapshot. It is not a missing-event replay log. Read coordinator `test/transport.test.ts`, `test/world-provider.test.ts`, `test/world/watcher.test.ts` and client `test/world-open-failure.test.tsx`. Ownership loss requires the recovery policy in CLAUDE.md, not retries under the previous claim.

### Generate media and receive a take

Happy Wan has separate Higgsfield and MartLLM model IDs in providers `manifest-data.ts`.
Settings lists MartLLM as an in-app key. Its `clients/martllm.ts` checks the live offer before
enqueue and caps spend at the lower of the job estimate and the current manifest ceiling.
Both providers use `clients/wan-voices.ts` for reviewed character samples. The dispatcher
holds uncertain MartLLM submissions because its duplicate protection expires after 24 hours.
See providers `test/martllm.test.ts` and `test/clients.test.ts`, coordinator `test/queue/dispatcher.test.ts`
and client `test/providers.test.tsx`.

Illustrate and Tall pictures publish once after filing and placement (`Coordinator.publishPicture`,
issue #2281). `refreshBench` updates the changed session row in the world store and read model;
authored rescans reuse those rows, while opening/reloading the world still discovers all sessions.
Coverage is in coordinator `test/productions/audiobook-illustrate.test.ts`, the shared picture
harness and `test/world/scan-read-ahead.test.ts`.

For planned scene generation, start at client `screens/scene-workspace/workspace.tsx` and `lib/store.ts`'s `dispatchScenePlanned`, then follow `dispatch-scene-planned` in Coordinator. The store also exposes `dispatchScene` for the `dispatch-scene` path. Plan/reference validation precedes queue execution; do not equate a plan preview with a provider submission. `queue/dispatcher.ts` owns durable job transitions and invokes configured provider clients. Follow `spend/ledger.ts` and `providers/call-store.ts` for their separate accounting roles.

The dispatcher verifies returned artifacts through `queue/verify.ts`; Coordinator integrates take results via `takes/arrival.ts` (`recordTakesFromJob`). Generated arrival is distinct from accepting a take into authored work. For failures, inspect `queue/classify.ts`, journal recovery and reconciliation: loss of observation is an unknown outcome, not evidence that no charge occurred. Start tests at coordinator `test/queue/dispatcher.test.ts`, `test/queue/verify.test.ts` and client `test/dispatch-scene.test.tsx`.

### Edit a production timeline

Follow client timeline UI and store commands into contracts `timeline.ts`/`frames.ts`. Coordinator routes `timeline-command`, `timeline-move-picture` and `timeline-history` to `applyTimelineCommand` in `productions/timeline.ts`. That module validates and persists the operation; the handler refreshes world state. Playback reads the resulting data through shared render planning and client `lib/plan-playback.ts`/`playback-engine.ts`.

Crossfade designs (approved 2026-10-12; SPEC-054 accepted): turns 216–219 draw fixed-cut
still-image transitions (turn 216 revision 2: a picker at the cut and Library drag placement),
batch scopes and explicit short-clip exceptions, separate join and
duration protection, and Arke composite review. The [focused review](../../design-system/crossfade-216.review.html)
and [notes](../../design-system/crossfade-216.notes.md) describe the decisions and fixture limits.
`design-system/crossfade-216.mjs` generates the master drawings and review index entries;
`crossfade-216.view.mjs`, `.entry.mjs`, `.css` and `.prototype.mjs` own the isolated fixture.
Run `node design-system/crossfade-216.check.mjs` for browser checks or
`node design-system/crossfade-216.serve.mjs` for the read-only review URL. These remain isolated
design fixtures; the implementation entry points and live acceptance are listed below.

Crossfades at fixed still-image cuts (SPEC-054) use contracts `editor-transitions.ts` for exact
pairs, local frame bounds, batch plans and independent join/duration protection. `timeline.ts`
owns their ordinary commands and durable Undo/Redo; schema 76 includes retained transition
history. `editor-effect-render-plan.ts`, `editor-effect-raster.ts` and `cut.ts` share the
premultiplied track blend with browser preview and native export. Client `screens/editor-transitions.tsx`
contains the join picker, Library drag, Inspector and batch controls. `editor-transition-review-bar.tsx`,
`components/editor-transition-proposal-card.tsx` and `lib/editor-transition-review.ts` own explicit
Current/Suggested review. `lib/editor-review-ownership.ts` permits one active candidate across
effects and transitions. Coordinator `productions/editor-transition-requests.ts` owns retained
versions, sticky human decisions, review grants, source revalidation and atomic Apply;
`world-chat/transition-proposals.ts` exposes preparation to Arke while refusing generic Accept.

The Cut inspector and Lay out share contracts `sceneInsertionFrame` in `timeline.ts`.
Its episode order also drives `storyOrderDrift` and `storyTimelineFingerprint`.
The latter feeds chat timeline reads and the coordinator's final Lay out check
in `productions/timeline.ts`. Keep the older `cut.json` sound anchors on their
original picture order in `seedFirstPictureTimeline`.

In scene chat, coordinator `world-chat/target-reads.ts` uses contracts
`scriptCoverageDigests` to return a ready-to-copy `citation` beside each
`get_scene` script block. Duplicate IDs have no usable citation.
`world-chat/action-sequencing.ts` checks new `insert-shot` links against
the resulting script before offering a card. Approval still rechecks the
scene read and the complete proposed result. Run the #3851 cases in
`test/world-chat/actions.test.ts` with `--test-name-pattern="#3851"`.
The held two-shot case follows the scene read through its last page,
checks the linked shots against `sceneSetUps` and exercises a second
request with no proposed changes. Contracts `film-direction.ts` describes
the hold. Coordinator `world-chat/target-tool-catalog.ts` tells the assistant
to check current links first and explain when the existing coverage works.

For the last note or intent saved in Direct, `score-direct.tsx` offers
one inverse `set-score` patch. The saved scene must match the expected
Score, version, world, production and scene. A refusal clears eligibility.
The existing `scene-writer.ts` checks the version and proposal state on
the next write. Undoing a first intent also removes the beats that
`scoreBeatPatch` recorded from the boards in that edit.

In a film or episode, `scene-workspace/workspace.tsx` keeps the current
Score editor mounted while Sheet is open. The read-only `score-sheet.tsx`
uses that same Score, `sceneSoundBoard` for scene times and spots, and
the Library’s `reviewableTakesForShot` numbering. For a movie,
`takeMediaView` locates the backing file and `useFilmstripFrame`
decodes one picture in the filmstrip cache at the Viewer’s
seek time. Use the Sound board’s clip clock for forward playback.
For reverse, use `pictureSourceSec` on the same source window. Without
a Cut, use the selection trim and segment start.
Print styles apply only to the open report. Test picture changes in
`filmstrip.test.tsx` and navigation and drafts in `scene-score-direct.test.tsx`.

In Score → Read, client `scene-workspace/score.tsx` asks contracts
`arke-score.ts` for `scoreCoverage` on demand. It checks each shot’s citation
against the script block before resolving mentions for display. Confirming one
changed link sends a versioned `edit-shot` through `useSceneWriter`.
`actionLinkChoices` also offers unlinked shots for an action and can
replace repeated citations on one shot. It excludes dialogue and ambiguous IDs.
`hasShotOnlyLine` protects a shot's own dialogue or voiceover from a first
coverage link. Both pickers and `screenplayEntryShots` omit that shot.
`sceneCommandCandidate` checks `edit-shot` for the same conflict during
preview and save. The shot's **Edit line** command stays available.
`dialogueLinkChoices` uses the same citation edit for a missing dialogue
link or repeated links on one shot. It checks `screenplayEntryShots`,
preserves shot-only speech and limits an unlinked line with a selected
reading to its original shot. A current spoken line can also cite a later
angle. The first linked shot still owns the line in Read. The extra angle
keeps its other citations and shares the existing reading. Read loads
`coverage-repairs.tsx` on demand in Shot coverage. `LinkShot` sends one
`edit-shot` on confirmation. The new coverage changes the animatic
snapshot. It does not write to the timeline or performance selections.

In the same view, `LineSpeaker` uses the first unambiguous covering shot
to address one existing dialogue block with `set-beat-line`. The speaker
picker uses `pickableSheets` and excludes retired characters. It keeps
the original mention text and never refreshes a citation. The command
goes through `useSceneWriter` with the current scene version.

Read loads `LineCoverage` in `coverage-repairs.tsx` when Shot coverage
opens. `ScreenplayTools` in `dialogue-shots.tsx` uses the same block
labels as the conversation picker. `move-script-block` names one block
and its destination by ID. A null destination means the end of the scene.
`split-script-block` names the block and the exact words to keep on its
first line. Contracts `scene-command-candidate.ts` checks `canEditScreenplay`
and derives the second part from the saved text. Preview and save assign
the same new ID. `join-script-blocks` names both neighbours. Read and the
scene command share `screenplayJoin` in `scene-command-candidate.ts`. Keep the first ID
and refuse to remove a line that carries its own shot, Score work or
recording. Citations keep their original IDs and text digests for review
(SPEC-023 R-13, SPEC-069 R-52). The versioned scene writer commits the
edit. The proposal card and animatic comparison share
`screenplayChanges` in `animatic-approval.ts`. They compare surviving
block IDs so inserting a line does not count as reordering the others.

`scene-workspace/dialogue-shots.tsx` opens on demand under Shot coverage.
It selects a contiguous script range by block ID. `stageSceneDraft` in
`lib/global-chat.ts` preserves a saved draft and uses the scene subject
even with a shot selected. Only Send asks Arke. Proposal review still uses
the normal scene command path. Exercise the picker in `scene-score.test.tsx`
and conversation history in `global-chat.test.ts`.

Read opens `scene-workspace/score-words.tsx` from Build this scene or
Shot coverage. In contracts (`arke-score.ts`), `screenplayEntry` returns
no entry when a first script would hide spoken lines or IDs and links
are unsafe. An empty list of eligible shots still allows writing.
`screenplayEntryShots` also gates the link from `editor-animatic-review.tsx`.
Tests in `scene-score.test.tsx` and `cut-scenes.test.tsx` cover these paths.
`RichMarkdownEditor` reports each change immediately for this short field.
Longer documents keep the usual delay. The editor checks whether the text
can round-trip before opening, falling back to source when needed.
Drafts stay in memory by world, production, scene and block, with one
separate draft for the next line in the scene. Explicit save uses the
original scene version. With a shot, use `set-beat-line` and omit
`blockId` to create and link a new line. With no shot chosen,
`append-script-block` adds one line at the end. Preview, save and draft
recovery share `appendedBlockId` to distinguish repeated dialogue.
For a saved film or episode block with no shot, `edit-unlinked-block`
uses the block ID alone. Preview and save require unique block IDs, no
citations on that block and an available character for dialogue. Neither
operation makes a link, changes the line kind or replaces a reading.

Read, shot Direction and the Take Score use `takeShotCast` in contracts
`take-direction.ts` to identify the planned on-screen cast per angle.
Read labels only current links. Confirmed visual facts take precedence
over mentioned and staged characters. Speaking alone adds no visible cast.

In client `components/production-card-body.tsx`, scene commands compare
`scoreCoverage` on the two scenes in the review. Match shots by ID and
status in shot order. A changed link also shows relevant findings from
`stageLineCrossings` using the production aspect. The card stays read-only.
See `test/production-card-body.test.tsx` and contracts `stage-validation.test.ts`.

Read and `editor-animatic-review.tsx` share `openingFinding` in contracts
`scene-findings.ts`. It compares written headings within an episode or
in standalone scene order. Read checks the first shot in the flow and
Animatic supplies the opening slot on the Cut. `turnFindings` checks
explicit Score turns against `scoreCoverage`. Every citation on a dedicated
shot must be fresh and within that beat. Animatic restricts the check to
shots in the current range. `narrationFindings` uses accepted **Show**
verdicts for inner passages in the scene’s cited chapters and units.
It checks for an earlier action with a current shot link before the
first line naming the passage. Animatic uses the saved shot order.
Suggestions stay out of the approval snapshot and generation checks.

In the character dialog, `scene-workspace/line-doors.tsx` uses contracts
`rehearsal.ts` to find unrecorded lines for Record and Generate. Check the
scene and block across angles, falling back to shot identity for legacy lines.
The picker keeps the director’s line order. `GenerateLineSheet` clears
the price and transfer prompt when the occurrence, authored text, voice,
source recording or reader model changes. An unrelated scene revision or
a permission receipt leaves the price alone. The previous order keeps its
own cancellation ID until its reply arrives. Test delayed estimates,
permissions and queue receipts in `test/character-dialog.test.tsx`.
`character-dialog.tsx` keeps keyboard focus in the open sheet and returns
it to its launcher on close. The portrait and sheet share a height in the
compact layout in `fidelity.css`.
The open line sheet provides the native dialog to `BodyLayer` through
`NativeDialogHost`. The voice permission prompt must sit inside that
dialog and outside the animated panel. The browser makes the rest of the
page inert while a native modal is open.

The [offline dialogue rehearsal](testing.md#the-letter-with-local-voices) uses the
same four shots and three cues as contracts `test/supper-scene.ts`.
`scripts/film-supper/rehearse.mts` creates the practice world and decodes both
exports. Its sibling `readings.mts` uses the local performance, selection and
placement commands. With `--check-words` or `--masters`, `cut.mts` also checks the approval,
retained media and Take Score across replacement and Undo. `return.mts` runs
the opening shot through the coordinator queue, Take arrival and review
with a local double for pricing and footage. With `--review-return`, the
fresh practice profile keeps the simulated approval and returned wide shot.
The switch, Undo and trim checks always run in a temporary copy.

The Cut’s Animatic toggle uses `editor-plan.ts` and contracts `buildAnimaticWithSlots` in
`render-plan.ts` to hold selected drawings over unfilmed shots. For an empty
shot, `stagePicture` checks the Stage pin, source fingerprint and measured movie.
Only an unchanged shot window can play that movie. `animaticPictures` resolves
each clip’s drawing and eligible movie for playback, `editor-inspector.tsx`
and the coordinator’s timeline write gate. The human editor command
`choose-animatic-picture` stores the chosen movie ID on that clip’s shot
source or clears it for Drawing. A new movie needs a new choice.
If the drawing was cleared, a null `drawingId` can only replace a previous
explicit choice. A missing or stale movie still exposes the Stage link.
`editor-animatic-review.tsx` matches the retained approval to the current
Cut frame minus the scene start. `cut-scenes.test.tsx` checks both directions
of a drawing and blockout swap in a later episode, including the movie offset.
`editor-timeline.tsx`
uses the same base pictures by clip ID for drawing and blockout thumbnails. It keeps the saved
Cut’s sound and range boundaries. The ordinary render plan still owns export and coverage.
`delivery-scopes.test.ts` checks a reopened mixed animatic against the whole
film at every frame of a scene, episode and selected range (SPEC-069 R-19).
`frameEdge` in `render-plan.ts` keeps exact frame seeks aligned with the playback
spans from `pictureWindows` when a scene or episode starts late in the film.
It corrects sub-nanosecond arithmetic error and preserves subframe sound cues.
`scene-workspace/saved-scene-preview.tsx` plays the saved scene from
Preview and the scene’s Animatic tab. The shot strip in `editor-take-timing.tsx`
uses the saved Picture slots and subtracts the scene start before seeking.
The player scopes the animatic render plan to the Picture stretch and
uses the Cut viewer, transport and monitor mix. Shot buttons seek to
the placed clips. The original Preview strip stays on authored timing.
In Animatic, `cut-scenes.tsx` lists episode positions in season order, including
the frame offset from the episode start. `EpisodePanel` seeks the existing
Cut transport on the film clock without changing the open episode.
`editor-scene-layout.tsx` previews Lay out again from the proposed Undo
entry (SPEC-069 R-17). The optional `timeline-assemble` digest binds the
saved Cut, scene selections and proposed batch. Coordinator
`productions/timeline.ts` checks it again inside the write gate.
For a reviewed first layout, contracts `scene-dialogue-assembly.ts` uses
the full measured reads as minimum picture lengths in the same planner.
Within a shot, order selected reads by screenplay block. Each whole-frame
clip starts after the last sample of the previous one. Its lead-in is the
same frame offset from the picture start. `dialogue-timing.ts` ignores
rounding differences up to one nanosecond when checking boundaries.
For films and episodes, `dialogueSlots` treats a continuous split as
one placement for dialogue. Adjacent clips must share the scene,
`visualOriginId`, source, speed and direction, and meet at the same
source frame boundary. `singleDialogueSlot` rejects missing and repeated
placements. Picture, animatic approval and Take orders still use the
individual clips.
After the ripple, `freeSceneSoundTracks` in `timeline.ts` finds tracks
for the new sounds. Scene beds prefer Ambience, then unassigned Audio.
Place the reads together on a track set to Dialogue by default or a
legacy Dialogue track. Skip muted and temporary tracks,
nonzero levels, and clips or rides crossing a proposed reading. See
`contracts/test/cut-scenes.test.ts` for the later voice, music, effects
and one-step Undo checks.
`sceneDialogueGuides` in contracts `take-timing.ts` checks the saved
clip against the audible scene cue. The preview alone can hide a clip
crossing a boundary. `editor-animatic-review.tsx` offers an independent
import for review. A single Cut command batch adds a muted track and
replaces just that placement. A fresh clip ID lets Undo restore the old
track and clip together. No recording or reading selection changes.

`mutedDialogueGuides` in the same module finds muted dialogue imports
within the scene and bounds each one by its Cut trim and measured length.
In `scene-workspace/guide-excerpt.tsx`, marks start at zero on the trimmed
clip. The human-only `keep-guide-reading` command carries absolute source
seconds, clip ID, Cut revision, artifact ID and hash. The coordinator
checks them again when accepting the reading. `audio/performances.ts`
uses `prepareAudio` with the artifact range and stores the full source
hash and range with the reading. It leaves selection, placement and
permission to send audio separate.

The layout review labels temporary tracks in the proposed changes.
The coordinator reuses `audio/performances.ts` to check selection, current
line and voice, review and recording bytes before writing the batch.
`cut.tsx` offers the same review from the scene notice or compact
inspector. On phones, Details lists unplaced scenes with selected readings
without entering the scene trim mode.

For SPEC-069 R-49, `episodeAnimaticProgress` in contracts `final-scene.ts`
reads the episode list, saved Picture ranges and current animatic and final
reviews. Before reporting a missing reading, it uses `approvedTakeRange`
to check the take’s voice against the retained guide, as the Cut and
Production Chat do. `finalSceneForReview` still checks the working picture
and mix. The inspector derives the next openable scene from those rows
and uses the existing Cut scene route. No progress record is saved.
`editor-take-timing.tsx` previews shot groups in the scene inspector during Animatic playback.
It derives **Awaiting final review** on footage from the current
`finalSceneForReview` result, including while neighbouring shots are
provisional. The review belongs to the whole scene. Choosing or playing
a take cannot clear the label.
Its shot list follows the current Picture slots. A link to Takes targets the
accepted segment after checking which pass owns the media.
On a phone, Details uses the scene under the playhead on the whole film timeline.
`planPictureCut` in `take-timing.ts` previews one batch of timeline commands
for a shared boundary. It checks the resulting pictures, sound and other tracks.
For a recorded line on the incoming shot, the human-only `keep-dialogue-start`
command in `timeline.ts` derives the new lead-in from the two picture starts
and the original offset. Only that offset can differ on the dialogue track.
Neither a new source nor a new time comes from the client.
The inspector submits the batch through the Cut’s existing revision and undo path.
`suggestTakeGroups` in `take-timing.ts` proposes adjacent groups using dialogue,
set-ups and the same whole-second duration calculation as the Take Score.
`isStagePicture` identifies camera references for grouping, inspection and
the request panel. Suggestions allow one per group. The Cut groups the
approved references after an exact return and labels the footage playing now.
`canSuggestTake` tests each reference in that range. Existing footage without
a reference and final stills split adjacent groups. The Cut keeps footage
available to `takeTiming`. Production Chat's `animaticRows` reports its
working frames as `timing-only` without a provider duration.
`editor-drawing-rehearsal.tsx` previews the selected muted shots that
have their own drawings. Contracts’ `drawingRehearsal` checks each take,
its dependants and its drawing. Coordinator `productions/timeline.ts`
checks the whole group against one saved scene and the live selections.
It verifies every movie and drawing before committing the reviewed
`choose-animatic-picture` commands in one Cut history entry. Undo restores
every trim. Redo checks the files again. Take reviews and spending
decisions stay unchanged.
`singleShotClip` allows a picture fade at fixed timing. `returnSlotClip`
still refuses to slip or retime that fade.
`takeGuideIssue` counts complete readings by output hash for suggestions and
manual selections. Both use the manifest limits in `take-request.ts`.
Inspection still checks the files. The approval stores no new measurements.
For missing pictures, `captureAnimaticRange` returns the affected shot IDs and film
frame intervals together. The inspector seeks on the Cut clock and links to each
shot. When a chosen blockout has a usable replacement and no drawing, the
gap identifies the exact clip for the existing Picture inspector. These
findings come from the preview and are never saved in an approval.
On a partially placed scene, report unplaced shots by ID and empty
Picture intervals by frame in `layout`. Keep them separate from
`pictureGaps`, where a clip exists. Both Take Score timing and
`animaticRows` read these findings. The Cut opens `SceneLayoutReview`
with the current scene and waits for the existing Apply decision.
`temporaryAudio` in `take-timing.ts` uses the same mix and film clock
for an incomplete preview, a complete review and the delivery gate.
`animaticPictures` flags shared shot IDs while it resolves the drawing or
blockout. In older films a clip can name its scene while the picture selection
is still shared. Keep the gap and explain the conflict before another selection.
Contracts `take-timing.ts` reads the saved scene range and maps film frames and source offsets
onto a take. `editor-animatic-review.tsx` offers approval and comparison in the same inspector.
Its retained player uses the Cut’s existing pause control. Starting the
working Cut pauses the comparison. Both keep their own positions. The
approval case in `cut-scenes.test.tsx` exercises both handoffs.
For **Match Cut frame**, `cut.tsx` subtracts the current scene start from
the film playhead. A missing picture can prevent a new capture without
changing the position of the scene. Pass no match outside its range.
`animaticContinuity` in `take-timing.ts` compares the saved Picture neighbours
with the same `whereaboutsIn` and `whereaboutsMoved` as the shot checks.
The reminder uses Cut frames and links to the opening shot. Production
Chat’s `get_scene_animatic` reports both shot IDs, the two-frame interval
and the count of changes. The reminder is advisory. The read omits the
position notes and they stay out of the provider prompt.
Contracts `animatic-approval.ts` derives the reviewed material.
`animaticDecision` also reports `speechTrims` outside the signed snapshot.
It compares measured speech to the audible source interval before rounding.
The Cut and Production Chat use the same first or last included Cut frames.
This keeps a jump inside the scene even when a word falls beyond it.
`animaticScriptChanges` pairs saved screenplay blocks by ID and compares
the order of the surviving blocks. The inspector follows their current
citations to the Cut even when a new reading is missing. A duplicate
block ID makes the comparison unavailable.
`animaticPictureChanges` matches clip and shot IDs across the last approval
and saved scene. It compares source identity, recorded digest, trims and
scene-relative frames for display. `animaticSoundChanges` pairs audible
clips by ID in the scene-local render plans. It checks the filed source,
window, level, role, processing and mix. The inspector adds the current
scene offset only when seeking. Only the existing approval checks
determine whether the snapshot still applies. On refusal,
`animaticDecision` returns the affected film intervals for missing or repeated
readings, extra dialogue and unmeasured sources. For a missing selection,
`AnimaticIssue.missingLine` identifies the occurrence by `performanceLineKey`.
`editor-animatic-review.tsx` matches it to `filmReadingPlan` in contracts
`rehearsal.ts`. It shares `deriveRehearsalLines` and the recorded occurrences
with the character dialog's `unrecordedFilmLines`. Count each block once
across angles, even if a different block uses the same words. Keep recorded
lines in **Retake a line**. Target the angle with a selection among the
current links. Skip changed or ambiguous coverage and conflicting selections.
See the angle and coverage cases in `delivery-scopes.test.ts`.
While `captureAnimaticRange` reports missing pictures, `editor-take-timing.tsx`
keeps approval unavailable. The review can still open the screenplay and
show unrecorded lines from `filmReadingPlan`. Keep the controls keyed by
occurrence, speaker and words so a picture arriving during recording
preserves the open sheet. When Picture is complete, display the checks
and frame intervals from `animaticDecision`.

Before a line has a shot, it has no performance target. `filmReadingPlan`
keeps unlinked dialogue separate from recording choices. With pictures
present, `AnimaticIssue.unlinkedBlockId` points to the same occurrence.
The Cut links to `?view=score&block=<id>`. The scene consumes the address
once. Read opens coverage and focuses the saved line by its unique ID.
Neither words nor position identify a recording.

`scene-workspace/line-doors.tsx` shares capture, voice assignment, price
and transfer confirmation. From the Cut, save with `select: false` for
word checking and audition in Other readings. The character dialog keeps
its existing Keep and select command. See `cut-scenes.test.tsx` and
`character-dialog.test.tsx`.

For a local file in the Cut, `RecordLineSheet` takes a snapshot of the
chosen audio for preview. Only **Save for review** sends those bytes to
the desktop's existing `performance-spool.ts`. The spool and coordinator
use `performanceRecordingExtension` in contracts to name the source.
The original path and filename stay out of the project. The existing
`keepPerformanceRecording` command stores the original and prepares
the measured WAV. Discarding a preview resets its permissions. Test with
`performance-capture.test.ts`, `audio/performances.test.ts` and
`cut-scenes.test.tsx`.

Electron can finish an Opus recording without a WebM duration header.
For a whole `performance-recording` from `source.webm`, coordinator
`audio/storage.ts` lets `audio/media-tools.ts` measure decoded samples
with FFmpeg before preparing the WAV. The capture keeps its original
hash and unknown header duration. Placement uses the measured 48 kHz
WAV. The size limit and 25 ms duration check still apply. Test with
`audio/preparation.test.ts` and, with `ARKE_FFMPEG` and `ARKE_FFPROBE`
set, `audio/performances.test.ts`.

When a take occupies a reading’s clip, match the saved `takeSound`
binding to the audible source to
locate the repair. Only `approvedTakeRange` can verify that replacement
against the approved guide. For a missing visual target or an audio
reaction, match the issue to its effect layer by ID. Effect frames are
already on the Cut clock. Intersect them with the scene once. The Cut
and Production Chat share the preset name, interval and repair.
The inspector seeks to those
frames or opens the shot in Storyboard without writing a decision. Coordinator
`productions/animatic-approval.ts` checks it against the owned world and commits its
media and decision together. `world/scan.ts` restores history on reopen.
Contracts `final-scene.ts` checks footage on the working shot clips.
`editor-take-timing.tsx` uses the captured Cut range for this check, even
when the next request still uses the approved drawings. The first missing
frame is on the film clock. A missing probe uses `SourceMeasurement`.

For SPEC-069 R-36, the human `choose-animatic-picture` command can keep
one selected drawing as a final still. `resolvePictureTimeline` checks the
clip’s `finalStillId` against the current image. The Cut and export share
the placed image renderer. `captureAnimaticRange` records the choice in
the snapshot. `suggestTakeGroups` skips it and `takeTiming` refuses a
manual request that includes it. Production Chat lists the still separately.

For final scene review, `finalSceneForReview` projects the working Cut
at the master preset and checks the latest animatic and delivery findings.
For a placed take voice, `dialogueAtApprovedMix` in `return-voices.ts`
can reconstruct the original comparison with the approved Cut mixer
settings. It keeps today's tracks, clips and sources. The normal checks
must still recover the pinned edit and verify each audible voice.
Playback and the final review digest use the working mix. Take Score
timing and Production Chat show the changed mix separately from order
eligibility. Placement and request inspection still compare the actual
edit against the animatic.
`sceneMaterial` compares the scene on its own clock. `windowPlan` retains
speech outside the scene for playback. The comparison includes an outside
voice only if its look-ahead or release reaches music or ambience with
ducking enabled. Final review also accepts the exact older digest with
that context intact. The approval ID and
full source hashes bind the review to a specific edit. Client
`editor-final-scene.tsx` uses the Cut monitor and its audio graph.
Each picture span, shot and sound cue has its own playback check. When
one falls short, the monitor maps that interval to the Cut. Jumping
there discards the viewing and sends no decision. Only
the director can send `review-final-scene`. Coordinator
`productions/final-scene.ts` rebuilds the range under the world gate,
checks the physical sources and journals the decision in
`productions/<id>/final-scene-reviews.jsonl`. The world scan restores it.

For SPEC-069 R-34, `take-timing.ts` marks the selected separated effects
and room recordings in the scene’s audio plan. `editor-sound-approval.tsx`
plays one checked file at a time. The approval command carries each
confirmed artifact ID and full file hash. The coordinator checks both
against the range and the bytes it retains. Earlier decisions remain in
history. An older scene with these stems needs a fresh audition.
In animatic review, `animatic-approval.ts` maps the measured first and last
words through each cue’s source offset onto the Cut. It checks trims before
rounding to frames. Only complete measurements for every line can establish
a pause. These display values stay outside the approval snapshot.

For temporary sound (SPEC-069 R-19–20, R-36), the Cut inspector sends
`set-track`. Contracts `timeline.ts` keeps the optional audio track mark
in history. The first write with the field on a track, in Undo or Redo,
or in an editor request raises the world to at least schema 202 in the
same commit. See `carriesTemporaryTrack` in `productions/timeline-record.ts`.
Clearing the mark omits the field on the track. The sound itself stays in
the mix. `temporaryAudio` in `take-timing.ts` matches clips to the
scoped render plan after mute, solo and trimming. In `dialogue-timing.ts`,
`soundFrames` includes partial frames at either edge. The Cut uses the
same calculation for duplicate readings and the audible intersection of
two voices. Library placement and render planning share
`dialoguePictureIssue` for the first gap or uncovered tail and
`dialogueOverlapIssue` for a collision up to a take segment’s out-point.
`soundClipRefusal` uses the saved clip when a trim moves or a source
cannot be resolved. Animatic shows the first and last Cut
frames. Production Chat’s `get_scene_animatic` returns the clip ID and
the same interval with an exclusive end. Review copies warn. The export
sheet, Production Chat and the coordinator check other presets before encoding.
`draftSlateFrame` in the same module matches slates in the scoped plan to
current base Picture clips via `clipSceneIds` for scenes with an animatic
approval. Black under a placed still stays eligible. The export sheet and
Production Chat card identify the draft. The coordinator repeats the check
for the encoder, naming the file and recording the frame in `filmDelivery`.
`filmReviewEvidence` in `final-scene.ts` checks each approved scene used
by that delivery once. An unreviewed scene sets `draftReviewFrame` on
the receipt. A reviewed delivery records the matching `finalReviewIds`.
An episode containing an approved animatic also checks every listed scene
against base Picture. The receipt records the first absent scene by its
one-based episode position in `draftMissingScene`. Each placed scene
needs a current review before the episode can leave draft status.
The Cut and Production Chat use the same evidence before export.
`deriveProductionReadiness` keeps the receipt visible and the export check
open until a finished film replaces it.

For dialogue, contracts `performance-words.ts` checks the recording and line
hashes and uses the same spoken words and in-order matching as returned sound.
Coordinator `audio/performance-words.ts` runs missing checks through local speech
outside the write gate. It rechecks the file, line and selection under the gate
and journals comparisons and reviewed exceptions in `performance-words.jsonl`.
Cut recordings (`select: false` in `audio/performances.ts`) and explicit
WAV checks share `transcribeReading` in `audio/transcript-comparison.ts`.
If the spoken words match, use the longest internal gap from `soundSpans`
on 16-bit PCM. Only check the second part if the first matches the entire
scripted line. When both match, compare the two transcripts together against
the original file and text hashes. Recognition failure leaves the reading
unchecked. Existing checks, Character Keep and word timing stay separate.
For **Other readings**, `editor-animatic-review.tsx` sends `alternateFor` with
the selected ID or explicit null for a line with no selection. This allows a
comparison only. Omitting the field still requires the selected recording.
The comparison uses the measured duration of each whole file and
`performanceClipFrames` at the Cut rate. Match the selected recording by
`performanceLineKey`. The Library still owns the placement preview.
Alternate readings and separated tracks share the verified `Audition` player
in `editor-sound-approval.tsx`. The optional `checkedReading` on
`review-performance` binds the line selection to the audio and script hashes
and any reviewed exception. Coordinator `audio/performance-review.ts` checks
these in the existing transaction. Cast selection and Cut placement remain
separate decisions.
The animatic snapshot names any exception it used. For a matching WAV,
`check-performance-words` with `measureTiming` appends the validated first
and last word bounds and local engine identity to the same journal, keeping
the prior comparison. New checks also retain optional `wordStartsSec` for
one-to-one matches between measured and spoken words. Keep older bounds
readable without inferring the words in between. These measurements stay outside the snapshot,
Take Score and provider request.
`editor-take-request.tsx` requests a read-only inspection of the current approved group.
`TakeTimingPreview` keeps the last successful inspection and marked likenesses
per ordered clip group for the open scene. Rebuilding uses the new approval.
Changing groups or approvals remounts the price and permission controls.
No draft or price is written to the world.
Its `ScoreTiming` view maps a dialogue cue from its take piece to the corresponding
current slot by clip and shot ID. Seek on the film clock and open the existing shot
route. Keep the sealed request unchanged when an earlier scene moves.
`ScoreTiming` shows the intervening scene frames for repeated camera set-ups.
During review it reads `whereabouts` from the current world, production,
scene and shot ID for each piece. The Sent Take Score skips that lookup.
Keep these local notes outside `TakeRequest` and its digest.
`ScorePlan` displays the planned trim from the same request before pricing and in
the saved order. The measured return may have a different length.
`dialogueRequestIssue` in contracts `take-request.ts` supplies the reason to
keep the master in review. The compiler uses the same check through
`canRequestDialogue` before building an order with spoken dialogue.
Contracts `take-direction.ts` reads Arke Score, shot and kit choices.
It uses `namedMentions` for automatic shot descriptions with the same
cast labels as the references. Manual video prompts bypass this step.
`directTake` checks each selected shot against every slot of the approved
scene before pricing. A split Picture clip retains the same shot ID and
cannot be switched independently by `returnPictureEdits`. Leave rehearsal
and other shots available. `checkHappyWanReferences` also rejects saved
requests with repeated shot IDs before a provider call.
For shots apart in the Cut, `takeTiming` checks the shared set-up letter.
`directTake` checks the camera location while resolving references. In
`shotPlaces` the first location is the shot’s own. A second visible room
still needs a reference. Neighbouring shots can change rooms.
`directTake` maps script actions to selected clips in Cut order using `scoreCoverage`.
The first selected clip without a manual prompt gets the words. Other
automatically directed angles refer to the same action.
For automatic shots, `shot.visualFacts` supplies the confirmed composition,
depth and view of each person. These stay with the picture even when
another shot supplies the voice. A video override owns its shot’s direction.
The planner and `directTake` share `shotExclusion` in `planning.ts`. Each
selected shot’s `continuity.keepOut` follows its own automatic or handwritten
direction. Keep `whereabouts` local. The three nights in
`contracts/test/delivery-scopes.test.ts` cover regrouping. The Episode 2
fixture in `coordinator/test/productions/topview-dialogue.test.ts` checks
the outgoing prompt and refusal of an earlier authorization after an edit.
Dialogue timing still comes from the selected recordings on the Cut.
For each cue, `directTake` uses the same Playing, Body, Eyes and Listener
notes for the prompt and `TakeDialogueCue.direction`. The listed shots
exclude video overrides. `ScoreTiming` renders these notes from the request
in both the current and Sent Take Score. Older orders omit the field.
In the working Score, **Go to cue** uses the current picture slot.
**Edit direction in shot** follows the cue’s performance ID and checks
the scene, speaker and authored words with `resolvePerformanceLine`
before linking to the source shot’s existing Direction view. A shared
guide file cannot select a different line. Sent remains read-only.
Before assigning roles, `directTake` collects the distinct characters
visible or heard in the chosen clips. Only names that collide within this
set get their `@sheet-id` on picture bindings, camera direction, dialogue
cues and voice guides. Keep these labels out of the spoken text and manual
prompts. The crossing-line case in `contracts/test/delivery-scopes.test.ts`
checks a listener and an off-screen speaker with the same name.
For a crossing line, the guide binding keeps the performance’s original
`shotId` for rights checks. Optional `playsIn` lists the distinct shots
under the cue in take order. Contracts `takeReferencePieces` resolves each
role to its ordered picture intervals. The coordinator prints the shot
numbers and take times used in the direction. The live and sent scores
show the corresponding frames and keep the original IDs for inspection.
The provider body still contains only the prompt and normal request fields
with the ordered file handles.
For video, a saved video or legacy unscoped override supplies the shot
body verbatim. `overrideStaleAgainst` supplies the changed sheet versions.
`TakeRequest.promptOverrides` binds the review to the affected clips
without repeating the prompt. `ScoreTiming` shows these notices locally.
`happyWanBody` sends the reviewed text and excludes the notices.
For a room, `directTake` checks `shotViewChoice`. A replaced or missing
view stops that group with `shotViewRefusal`. Without a chosen angle it
uses `scopedLookFor` for the plate, then the first of `orderedLocationViews`,
then `mainPhotoFor`. Each room binding keeps the selected plate’s `lookId`
or the angle’s `viewId` through deduplication and review. The local
request digest includes that choice. The provider receives the same
image handles and prompt. Coordinator `productions/take-request.ts` resolves
the bytes and reports unreadable references by role and subject.
For cast, `takeCastPictures` resolves the body reference and the shot’s
costume. Without a shot choice, `scopedLookFor` selects the same attached
look as `attachmentFor`. Keep each `lookId` on its local binding when
deduplicating media. Earlier requests without these IDs still parse.
Contracts `take-request.ts` binds roles,
checks HappyWan limits and calculates a local credit estimate. Neither command dispatches.
For a route with `maxVideo: 1`, `cameraClipId` selects one approved Stage
picture explicitly. The current animatic validates the Stage pin. `directTake`
requires a silent movie. Inspection verifies both the live file and the
retained copy, then uses the copy. `TopviewTakes` repeats the route and file
checks when rebuilding the request for pricing, approval and upload.
The HappyWan preview allows one such input. `editor-take-request.tsx`
matches the selected clips to the saved approval, including for retakes
and remakes. `take-previews.tsx` verifies the silent movie alongside the
pictures and guides in `takeMediaInputs` order. `editor-topview.tsx`
includes the camera in the rights check and quotes the same clip.
`checkHappyWanReferences` repeats the aspect, file role, format, guide length
and ordering checks on a saved request before the provider reads the balance,
prices the task or uploads any file.
`castCompositionMatches` finds composition and cast roles on an identical image
in that manifest. For each guide speaker without a face binding, inspection
also checks the available main photo locally. An exact composition match
adds `guidePortraits` to the local review digest. It adds no reference
binding, path, prompt text or provider field. The approval panel flags
the affected images. The coordinator
checks the explicit choice against the rebuilt request before pricing and dispatch.
The choice stays in the decision and is absent from the provider body.
`compositionReview` in contracts `take-request.ts` also lists the other
composition images for human review. Client `editor-topview.tsx` and
coordinator `productions/topview.ts` use the same manifest order.
`compositionLikenesses` records locally marked image digests on the price
check and approval. Only matching images can carry a warning into a new
request. The director must authorize every request separately.
For a composition filed as a character picture, inspection checks the
selected artifact ID and digest. The binding keeps the sheet ID as
`characterReference` for the same warning, even after a kit change.
Location views and unrelated filings of the same file do not establish
that origin.
For [drafts and remakes](../film-takes.md), the same panel selects the lowest route
size or reopens the original group from a current return in Take diagnostics.
Contracts `remakeDifference` compares the fresh request with the saved one before
showing the quote controls. Only resolution and the local estimate may differ.
For a spoken pass, `canRequestDialogue` requires full, separate readings
in consecutive shots. Inspection and pricing pass the sound choice to
`directTake`. It checks the unrounded dialogue intervals too. A one-sample
overlap can disappear at picture rate. The local inspection reports it
to the Cut and the coordinator refuses a spoken request. This finding
stays outside the sealed request and the provider body.
The prompt and the sound choice share one request digest. Older
inspections default to guides only. The provider sees the revised prompt.
A spoken request alone never satisfies the delivery checks.
For live review, `editor-topview.tsx` sends the two Studio-only commands in contracts
`topview.ts`. The separate `takeRoutes` manifest entry keeps Topview out of automatic
model routing. Coordinator `productions/topview.ts` owns expiring quotes, permission checks
and single-use queue grants. Before fetching a price it checks the director's
rights declaration and uses `audio/reference-inputs.ts` to verify guides without
writing upload rights. A different permission basis requires a fresh quote.
At dispatch, the Topview client rechecks the grant before both price
requests, after receiving each upload URL and before submitting the task.
Inspection includes a guide’s measured boundary silence in the request
digest. The rights confirmation names the affected files. Only a matching
review can acknowledge `boundary-silence` at the audio gate. The provider
body contains neither the measurements nor that acknowledgement.
On disconnect, the open Take Score drops a pending price check. For a sent
approval, it can recover the job ID from `app.jobs` by world, production,
provider and quote ID (`idempotencyKey`). The queue owns submission and
recovery. The client never replays the approval.
For the acknowledged job, `editor-topview.tsx` shows its `storageWait`
through the same `JobStorageWaitNotice` as Activity. A general low-space
warning or a hold on another job cannot establish this take’s status.
`PendingTakes` in `editor-animatic-review.tsx` scopes the same job summaries
to the world, production and scene when an approval changes. It shows
current slot ranges from the shot IDs. It needs no provider payload.
`take-previews.tsx` verifies ordered Take Score images and voice guides
through `lib/review-media.ts`, shared with chapter review. Each player
uses a local blob URL for the verified bytes. Rebuilding the score releases
the previous previews. Pricing and approval wait for all inputs to load.
The coordinator still checks files independently at quote and dispatch.
After the submitting journal entry, `queue/dispatcher.ts`
passes verified bytes to providers `clients/topview.ts`. Contracts `take-request.ts`
builds case-sensitive Omni Reference markers before review and checks them again
before upload. `takeMediaInputs` orders pictures, the optional camera reference
and voice guides. The provider accepts one MP4 as `Video1` in `auto` mode.
It checks the shot binding and sets `hasReferenceVideo` on the price request.
The shipped route still advertises zero video inputs until the director can
inspect and approve the substitution. The client checks the wallet and then the estimate before upload and
again before the task POST. After receiving each upload URL and after the last price
check, it calls the coordinator's local `revalidate` again. A refusal here stops
the next transfer. Earlier uploads cannot be recalled. Contracts `topviewBudget` takes the higher
of the published API total and the live estimate for approval, wallet checks and the
ledger estimate (SPEC-069 R-29, R-67). Keep both amounts. A changed live estimate
invalidates approval even when the budget would stay the same. Settlement uses the
task's reported credit cost. The signed R2 result can name the same pinned bucket
in the hostname or the path. Only downloads allow the path form.
`capture.ts` retains only operation metadata.
For uncertain responses the queue keeps the numeric Topview code and a local explanation
when available and holds the job for reconciliation (SPEC-069 R-25–R-27). Raw provider
messages stay out of the journal. On restart, `queue/dispatcher.ts` resumes polling
a recorded task ID. An interrupted Topview submission without an ID stays on hold.
`test/productions/topview-restart.ts` replays both journal boundaries and checks
the ledger on a second opening. `takes/arrival.ts` files the returned candidate with its approved request.
For SPEC-069 R-29, `topviewSentTake` traces a segment to that filed pass.
`matchesSentTake` checks the request digest and agreement between the quote
and approval. Generate and Take diagnostics share `SentTakeScore` in
`editor-take-request.tsx`. It reads only the saved decision, with no current
media lookup or quote. The existing Score view still serves other providers.
`ReferenceUse` shows each shot’s saved view, look or prop IDs in both the
live and sent lists, including different uses of one file. `CompositionMatch`
renders the same likeness warning for an exact match in either view.
Only the sealed bindings and recorded guide matches supply it in Sent.
At enqueue, `productions/topview.ts` records the versions of the character
and location sheets behind the requested images. It checks every binding
on a shared image. The pass and its segments keep the same dispatch record
for cited feedback (SPEC-013 R-10). A voice guide alone supplies no
appearance reference.
For props, `directTake` binds the resolved prop, state and accepted reference
IDs to each shot before grouping identical files. These local details are
part of the request digest. `TopviewTakes` also keeps the distinct states
in the existing dispatch provenance. The sealed request maps each state
back to its shot. Older requests without these IDs remain readable.
Filing consumes one landed file. Only an empty job folder under the production's
`incoming/` is removed. Other outputs and shared directories stay in place.
For Topview, `takes/arrival.ts` retains the original cut scan on the source take,
including unmatched cuts and single-shot results. Before filing, coordinator
`productions/take-request.ts` rebuilds the sent group under `ownedRead`.
It uses the latest approved scene and the original sound, resolution, camera
and retake choices without pricing or dispatch. Only this historical comparison
can follow a newer approval. `takeRequestChanges` identifies unchanged take
inputs only when the entire request matches apart from the scene approval
ID and digest. That distinction still produces a nonempty difference so
late footage cannot place itself. Source-only `params.topviewScoreChanges` records the
differences at arrival. An empty array means the orders matched, null means
comparison failed and older takes omit the field. This historical check
cannot authorize placement. See the eight-episode test in
`test/productions/topview-dialogue.test.ts`. Contracts `topview-return.ts`
compares the approved scene and request with the current Cut, filed segments and
hash-matched measurements. Client `components/topview-return.tsx` in Take diagnostics
scrubs muted footage against the retained composition at the same source frame,
mapping non-adjacent shots back to scene frames (SPEC-069 R-31–R-33).
For an approved camera input, `topviewFrame` also supplies the shot-local
frame. The muted Stage player follows the return through `syncMediaElement`.
Review leaves the Cut alone. Unknown costs remain unknown on all shot segments.
The return monitor keeps the cursor for that source, shot and approval.
New speech measurements restart playback and clear viewing evidence
without losing the frame the director selected.
For route checks (SPEC-069 R-2), `OriginalTiming` compares the ordered
shots with the original scan only when `returnWindows` verifies the
complete set. `returnWordTimings` keeps transcript positions separate
from preview offsets. `returnSyncIntervals` supplies the original master
frame alongside a trimmed passage for visible speech review. Only the
playback interval identifies the saved decision.
For R-35, `returnSoundRange` follows adjoining scene slots up to the measured
end of the return. Contracts `return-sound.ts` uses `windowPlan` on the
pinned animatic. Client `components/return-approved-sound.tsx` runs
`usePlanAudio` on the muted video’s clock. The approved mix uses only
retained media, including for a manual slot preview. For a continuous
take, `returnDialogueAudition` can substitute the checked movie’s sound
in complete voice windows. Match the guide binding, digest, recording,
words and interval. For a shared delay on all measured starts and ends,
use `previewReturnSlot` to verify the same slip against every scanned
window. Offset the movie’s picture and dialogue by that amount. Keep
the approved scene clock, gain and other tracks. The player
resolves the movie only for this comparison and `watchSync` rejects it
as evidence for a review with the master.

For a first-word preview, `returnDialogueAudition` also accepts the shot
clip ID and proposed source frame. It checks `returnCueSlip` again and
requires both measured edges of each complete line to agree. Guide
positions are relative to the planned shot start. The movie voice uses
the actual source start and the bed uses the scene start. Placement
rechecks the same interval against the filed segment.

For slot previews (SPEC-069 R-31–R-32), contracts `return-mapping.ts` bounds
each source interval by measured cuts and file duration, counting only whole
frames. `components/return-slot-preview.tsx` compares suggested or manual
source in points with the original scene slot at normal speed. A short shot
keeps its previous picture. In `topview-return.ts`, diagnostics and
`returnPictureHold` count whole frames up to the earlier of the segment
end and the measured movie end. Only the reviewed conform in coordinator
`productions/return-conform.ts` can validate new slot lengths in the same
transaction as a switch. First-word comparisons and gaps between lines
are timing evidence only. `return-dialogue.ts` resolves the original performance
ID, guide digest and script hash for each full reading. When both readings have
measured boundaries, `returnLineGaps` can compare the two speech pauses.
Otherwise the monitor labels the guide gap separately, since a guide can
contain silence. `returnCadence` compares each line after subtracting the
first-word offset. It reports the difference in duration and the largest
change in word onset on the movie clock. Take diagnostics seeks to that
word or the last included speech frame. No preview writes a trim, moves
a pause or changes the mix.
`approvedTakeRange` also returns scene-local word edges from the matching
animatic decision when every reading is measured and complete. In Take
diagnostics, `returnScenePauses` compares the previous and next lines
outside a continuous order. It checks the performance IDs and master
edges against the scene and uses the in-point from `returnDialogueAudition`.
It skips overlapping readings and orders that omit a shot in the middle.
Single-shot slips and neighbouring cuts share `returnTiming`. Compare every
line with its measured first word when possible. With no measurements,
retain the guide comparison. A mix of reference types cannot suggest a slip.
Changing the offset invalidates the old first-word preview.
For a single shot, `filedReturnSlots` uses the measured file length in
place of segment bounds. `returnPictureChange` and `placedReturnConform`
use the same limits when a late first word sets the in-point under the
approved voice. `filmReturnWarning` follows the new source frames during
sync review. A checked voice with its own trim already includes that shift.
When a slot runs short, contracts `return-conform.ts` looks for an unbroken
run of adjoining shots with enough measured picture to keep both outside
scene edges fixed. It can also compare a shared first-word offset when a
single-shot slip cannot fit. Client `components/return-conform-preview.tsx`
shows each changed cut and the differences between guide and transcript
timing. The return monitor plays the proposed interval muted with the
approved picture at the same scene frame. This comparison cannot apply
a conform, change a selection or grant delivery approval.
In contracts `return-picture-edit.ts`, `returnPictureProposals` serves
the monitor and the writer. When no timing change is proposed, a complete
pass with matching cuts can replace consecutive pictures in one edit.
Require exact filed boundaries as well as full measured coverage. Exclude
any unused tail and keep nonconsecutive shots separate.
`returnPictureEdits` translates a measured proposal into
ordinary Cut commands. A shot with a fade requires the original source
interval and both approved Cut edges. Keep the fade on the same clip.
In `return-voices.ts`, a pause review may use that fixed picture.
Slipping the picture and voice together still requires a clip without a fade.
Shorten before moving and lengthen last to keep
neighbours clear. The planner needs matching filed segments and rejects
unavailable tail frames. It has no write authority.
After comparison, `components/return-conform-action.tsx` can request a
muted picture change for still-unselected footage. The local editor sends
the source, group and comparison digest. For one shot it sends the clip ID
as the group and includes `sourceInFrame`, even for frame zero.
`returnSlotConform` checks the preview on the same whole-frame clock.
The planner bounds it by the filed segment or the measured single-shot
file. A manual slip across approved dialogue stays in preview. For a
measured first word, `returnPictureChange` can keep the master under
the aligned shot even when the returned line ends early. The comparison
digest includes the cues. Before writing, the coordinator checks that
`returnSyncIntervals` can recover the voices on the new source frames.
Sync reviews belong to those exact frames. Coordinator
`productions/return-conform.ts` rebuilds the proposal and checks media
and the actual batch inside the timeline write gate. It preserves the
following shot’s starting frame. Ordinary take acceptance still offers
the preceding pass’s last frame (SPEC-013 R-12). The ordinary Cut history
owns the selection changes, mute and timing together.

For a moved reaction, `returnPictureEdits` uses `keep-dialogue-start` to
preserve the incoming recording’s exact start. An interior shot can
change both edges. Only the checked return projection and the host’s
verified batch supply `reviewedConform` to the timeline compiler. An
ordinary picture roll still keeps the far edge fixed. The outgoing
line still needs permission to cross the cut. `returnRestoration` checks the derived
lead-in against the original picture movement before offering restoration.
After reopen, `approvedTakeRange` rebuilds the continuous pass or the
single aligned shot from the cut scan. `beforePictureConform` verifies the selected segments, muted
picture clips and source intervals before reconstructing the original
timing in memory. The rebuilt mix and approved snapshot must still match.
The Take Score uses that comparison. Final review uses the working Cut.
`returnSyncIntervals` and `filmReturnWarning` split master review at the
same measured transitions. Delivery uses `placedReturnConform` to verify
the picture independently. An unrelated mix edit can reopen approval
without changing which passages need sync review.

For checked dialogue, `return-voices.ts` compares the selected footage
against its order and the saved mix with original voices.
Audition and placement share `matchesReturnVoiceWindow` in
`return-sound.ts`. Match the guide duration in seconds, round the
displayed cue as Take Score does and keep both spoken edges inside the
actual recording after any slip. Placement still needs a frame-aligned
start. The Cut plays the original sample range.
`returnPictureAndVoices` projects the picture placement in memory,
then runs that same comparison. The `picture-and-take` choice binds both
digests and the pause decision to one `apply-return-conform` request.
The host rechecks the resulting voice clips and compares the original
mix with only those voices restored before committing. Cut history
holds one entry. `returnRestoration` checks the master, held lead-in and
each replacement in that entry before replaying any later voice choices.

For consecutive shots, `returnTailFrames` checks each detected cut
against the ordered tail in whole frames. Each cut can shift either way.
Only a late final cut sets a positive camera trim. For checked dialogue,
`takes/arrival.ts` reserves complete frames up to the ordered tail in
the new final segment. The plan, cost shares and existing segments stay
intact. `comparePass` checks the saved end before using those frames.
`returnGroupSlip` defaults to the camera trim. Checked dialogue can
use a longer or shorter trim when every measured reading needs the
same offset, every word fits and each shot stays visible. `mapGroup`
follows the transitions between the chosen frames. Any moved cut
requires comparison and prevents automatic placement. `placedReturnConform`
checks the actual segments again. `returnGuideCheck` verifies the recorded
guides for both audition and placement. `return-voices.ts` compares both
word edges after the trim and requires confirmation for changed pauses.
For a muted placement the coordinator
rebuilds the sync intervals under each shot before committing. The monitor
adds the trim to approved cue positions. The transcript already uses
source frames. Review decisions apply only to the same source interval.

For a single measured shot within a longer order, the request names the
clip and source frame. `placedReturnConform` rechecks the segment, words
and trim for a slip. An on-time shot has no trim to recover. When just
one segment is selected, `compareVoices` uses its planned window and
checks the muted picture clip against that slot. A single-shot request
cannot switch another selected segment from the same pass.
If a later edit adds a muted picture from that pass, `takeDialogueIds`
identifies the existing `takeSound` readings for verification and for
the master comparison labels in Take diagnostics. Match those readings
to their complete cues in the approved slot.
Recheck the measured words and both edges of the retained dialogue.
The other shot still needs sync review with its master. For a single
selection, `returnRestoration` counts only voices in that shot.
Only whole readings inside that clip use the movie. Their
`takeSound.offsetSec` includes the difference between the filed source
start used on the Cut and the planned start. Restoring the master keeps
the picture. Sync and delivery use the same shifted span by clip ID.
Rejection uses the journalled selection to restore just that shot.

For a picture already placed, the same
Studio command sends the sound choice and digest. The host reconstructs
the placements and checks the saved timeline and source bytes inside
the existing write gate. Each performance source can keep an optional
`takeSound` with the movie ID, hash and in-point. `performanceSound`
resolves it for the mix and effects. The original performance still owns
timing and selection. A new score resolves the approved guides.
For a late single shot, only the complete slip in `returnDialogueAudition`
can move the picture in point. `takeSound.slip` records the affected clip
and frame count. The comparison removes that change only while the same
shot still uses that source frame. A later manual trim needs review.
When the clip retains a Stage choice, adjust its source window with
trim and move commands. The Animatic inspector alone can choose a new
blockout. For one shot, use its spare frames to align the first word.
For a complete group with measured speech, `returnDialogueAudition`
uses the same start frame as the proposed picture edit.
The first picture clip owns the trim. Later clips start at their
measured segment boundaries. `compareVoices` requires the audition
to match that picture placement. If a word still moves, compare
the pauses before asking the director to confirm. Automatic placement
still requires matching offsets.
Compare the remaining pauses on the approved Cut clock. Keep
the automatic dip in source frames. Subtract the slip for its audition
and for the word positions on the Cut. A pause after the slip still
requires a director’s decision. When the first word would move on
the Cut, pause review requires a verified shortage of spare frames.
Compare the two measured edges independently inside the existing
Dialogue clip. A changed duration blocks automatic placement.
For a single shot from a group, `returnScenePauses` subtracts the
planned in-point for the master and the measured in-point for the
returned words. Compare only the selected cues against the approved
scene. The other shots keep their readings. `ReturnPauseDecision`
requires confirmation for the exact comparison before the picture
and sound change together. The automatic dip follows both measured
edges, even when only one moved.
`pausePicture` checks every shot in the Dialogue window against the
scan, using the placed lengths after a measured cut. A fixed boundary
can prevent the whole line from slipping. A missing, edited or unmuted
shot blocks the choice. The review names the shot at the changed word.
When duration changes, `PauseRevision.lastWord` uses the last audible Cut
frame on each side of the comparison. Subtract one from each exclusive
end. Keep the first word for linked cues and the entrance comparison.
`pausesByLine` in `return-voices.ts` uses `returnScenePauses` for the
neighbours outside the pass and `returnLineGaps` for both measured edges
inside it. Show a shared pause once, before the reply if it moved or
after the preceding line if only that line moved. For a fully measured
scene, `sceneSpeech` in `topview-return.ts` supplies the approved length.
Use each scene edge where there is no neighbouring speaker. Count silent
shots outside the order. The monitor, confirmation, Cut and Production
Chat share these intervals. `changedPause`
checks the overlapping mix, effects and subtitles for each shifted line.
The command switches all voices together. Each shifted clip carries
its own pause digest and any speech dip.
`ReturnPauseDecision` shows the changes before it can send
the `dialogue-pause` group through the human-only conform command. The
ordinary dialogue action cannot approve it. `takeSound.pauseDigest`
binds the decision to the measured edges, pauses, take and approval.
For existing multi-line edits the scene holds follow from the pinned
scene and measured words. Keep the saved digest stable. The command
digest includes the full comparison so an older preview needs review.
`return-voices.ts` includes the sound cues attached to each shifted
screenplay block in that comparison. `score-readings.ts` uses the
selected recording’s measured first word. For a confirmed pause change
it uses `confirmedCueFrames`, which checks the actual scene mix through
the delivery voice checks. Direct, Sheet, Sound and `get_scene_sound`
share the Cut frame. A person can also set `ScoreSpot.followWord` to a
dialogue block on an effect or timed room dip. The first link raises the
world to schema 205. The spot retains its original take time for unlinking.
`sceneSoundBoard` supplies resolved times to the dub planner. A missing
word or an overrun holds the spot for review and prevents a new dub.
Existing Cut clips and unlinked spots keep their own timing.
The movie plays at normal speed on its original clock. The picture and
the Dialogue window do not move. A second changed take in the same
scene needs a wider comparison.
`speechDip` in `return-sound.ts` checks each overlapping ambience or music
clip from the approved Dialogue start minus look ahead to its end plus
release. That interval covers both mixes because the returned words must
fit the same clip. Bed edges outside it stay fixed. A gap inside it, a
fade, a gate, a ride or an overlapping spot still blocks the change.
`returnDialogueAudition` previews the measured speech regions. If a steady
background clip misses an edge of the dip, `shortBackgroundFrames` gives
`ReturnMonitor` the returned first word of each affected line. Seeking
to that source frame leaves the Cut and the review unchanged.
After confirmation `takeSound.dip` holds
the same source frame bounds. `audioFromTimeline` resolves those frames
into the shared preview and export speech regions. The editor keeps
the background clips and mix settings intact. Without a confirmed dip
the original dialogue window still controls ducking.
`verifiedVoices` checks only the substitutions heard in the plan.
It supplies clip bindings to `verifiedVoiceClips` and confirmed pause
changes to `approvedTakeRange`. The Cut and Chat show both first-word
frames in Cut time. The original approval keeps its measured readings.
They stand in for master sync review only at the expected sample offsets.
`animatic-read.ts` reports the same checks as Take Score timing. If
the movie voices fail the original reading check, only a verified
`approvedTakeRange` can supply the original guides for this comparison.
For a selected return, `components/return-restoration.tsx` shows the prior
selections and any timing changes before the director restores them.
Contracts `return-restoration.ts` finds the latest switch for the selected
shot and checks its continuity links, muting a return over a drawing
or the requested Stage blockout, and any internal picture cuts
that preserve the covered intervals (SPEC-069 R-33, SPEC-037 R-16–R-17).
Coordinator `productions/timeline.ts` rechecks the saved timeline hash,
revision and live selections under the world gate, then uses ordinary Undo.
Keep mix settings and independent later placements in their original
order on Undo. Check each later placement with the same inverse against
the saved Cut. Refuse shared sources, shots, continuity selections,
clips and readings (SPEC-069 R-48). Walk later dialogue switches
backward in memory. Each step must alternate between this pass and
its masters. Compare every track with `masterTracks` for that pass
alone, including any linked picture slip. Even two manual trims that
cancel each other prevent the shortcut. Check each restored master
under the write gate. Commit the picture and sound inverses in one
revision with the original entries on Redo, picture first. Ordinary
Undo still handles one decision at a time.
Take diagnostics restores the reviewed changes. Client `reject-take-choice.tsx`
also offers the same preview with a citation. For that explicit choice,
`restore-topview-return` checks the sheet against the selected take and
commits the rejection from `takes/review.ts` with the inverse. Redo leaves
the feedback on file. Ordinary `reject-take` still records feedback alone.
For working placement (SPEC-069 R-33), `editor-topview.tsx` scopes the
choice to one quote. Coordinator `productions/topview.ts` registers it
in `productions/working-return.ts` for the open world and binds it to the
authorized job at dispatch. A newer order for any of the shots supersedes
the whole group. The saved decision alone grants no edit.

After `takes/checks.ts` and `productions/take-looks.ts` finish their
respective writes, contracts `working-return.ts` checks every original
slot, its measurements, visual answers, strip and sound. The last check
can place a matching group through `productions/return-conform.ts`.
For checked dialogue, `topview-return.ts` distinguishes boundary offsets
from other findings while retaining both in the comparison. The working
edit reuses `returnPictureAndVoices` for the source start. All cuts and
measured lines must agree within the ordered tail. A single shot uses
its speech offset. Slot changes and pause decisions stay manual.
The timeline write gate rebuilds the Take Score, rechecks the order and
keeps edit protections. One history entry restores both picture and sound.
Working placement writes no human acceptance or final review.

For picture continuity (SPEC-069 R-68), coordinator `takes/return-picture.ts`
reads native frame times and files a grayscale strip beside the source clip.
`media/agent-media-tools.ts` reads the filter’s presentation timestamps and
time base so rounded seconds cannot shift a finding to the previous frame.
For new Topview returns, `takes/arrival.ts` passes the existing board cut
measurement to the strip scan during preparation or recovery. Keep the
frames on both sides of each measured cut, including cuts outside the
plan. At the first or last frame of a view, check two quiet steps inside
that view for a local change. Filing a pass again reuses its saved strip.
Inside the clip, two local jumps with a still interval
between them can mark a brief appearance or disappearance. If the same
settled picture returns within 200 ms, one finding holds the interval from
the first changed frame up to but excluding the first restored frame.
A flash or flare lasts until the measured fall in light.
When the earlier picture returns, that fall needs no second finding.
It compares settled frames on both sides of a local fade lasting up to
200 ms. The same pixels must pass through an intermediate shade. One
finding covers the change, including any quarter-second sample inside it.

For optional face and body counts, coordinator `media/local-people.ts`
passes only the selected grayscale frames to a local OpenCV worker.
It shares the offline process runner in `media/local-analysis.ts` with the
audio listener. The original strip survives a missing or failed worker.
Contracts `return-picture.ts` checks every count against the strip, uses
`topviewCutScan` to restart comparisons at confirmed Take Score boundaries
and turns a change into a review finding. Existing light checks keep
their intervals. Selection and delivery use the same watched exceptions.

For new Topview videos, `takes/arrival.ts` records a failed scan as
`topviewPicture: null` on the original take. An absent field preserves
the behaviour of older footage. Contracts `return-picture.ts` checks
the source hash and duration of a saved scan. Client
`components/return-picture-strip.tsx` seeks to quarter-second samples, endpoints
and possible flashes, flares or abrupt changes. For the endpoints and selected
sample, `topviewFrame` maps source time to the planned slot. Show only the
cast picture bindings in the sent request for that shot. A voice guide
cannot establish presence. `components/topview-return.tsx` plays any sample
muted, with up to one second on either side. A reviewer can record a reason
after continuous playback or reopen an exception. Coordinator
`productions/return-finding.ts` checks the source, scene approval, sample,
interval and previous decision before journalling the review. The player
checks playback locally. `returnPicture` sets `canFlag` for unmarked samples
and abrupt changes with no earlier decision. After watching, the reviewer
can report an impossible entrance, exit or wrong speaker. `returnSpeakerCue`
uses the returned word interval when available and otherwise the sent cue.
It names the expected speaker independently of the cast in the shot.
The reader combines this report
with the original strip and preserves the measured interval. The same selection, delivery,
exception and retake checks apply. Only the reviewer can judge the picture.
When that return already occupies the original slot, `approvedTakeRange`
can compare it for review or a retake of that source alone. If the Cut
also plays the take’s dialogue, `masterComparison` carries that source ID
through the voice checks. Only its picture can stay on hold during this
comparison. The words, bindings and other shots must still match. Ordinary requests,
placement and final review still require a clear strip.

Contracts `returnPictureHold` checks the original strip over the selected
segment. The Cut and Takes show the same reason as coordinator
`takes/review.ts` in `applyTakeAcceptance`. This covers individual choices,
board batches and chat edits. Timeline Redo rechecks the finding when
restoring a switch. Undo preserves the previous choice.
The same check compares the Take Score’s approval ID and digest with the
latest approval for its scene. `currentPassSegments` resolves a recut within
the original pass and shot. Older footage remains in the comparison history.

`filmReturnWarning` in contracts `film-delivery.ts` checks the measured
strip again against the source frames used for delivery. New findings
retain the first native timestamp after the change as the exclusive end. Older strips use
the probed rate or the request rate to estimate one source frame. The
check follows playback direction, speed and a held segment end. Check all
picture windows before verifying returned voices. When a visible pass has
only picture findings outside these windows, `verifiedVoiceClips` can
reconstruct its original mix for this range. It still checks word timing,
approval, bindings and pause decisions. Wrong-speaker reports hold the
voice. Placement still checks the full source. The export sheet,
coordinator and Production Chat share `filmDeliveryRefusal`.
`reopenFinding` in the return review lets the director withdraw an
exception for the current approval after placement changes the Cut.
Allowing an exception still requires a matching scene.

For muted returns (SPEC-069 R-35), contracts `return-sync.ts` splits the
approved Dialogue at each verified picture boundary. Coordinator
`productions/return-sync.ts` checks the source and retained master bytes,
the interval and the previous decision before saving to the production’s
`return-sync.jsonl`. Reopening a decision preserves its history. Sync reviews
leave placement, billing and delivery approval unchanged.
In Take diagnostics, `components/return-sync-review.tsx` checks the video
and the selected voice’s played ranges. `lib/plan-audio.ts` reports running
voices on the picture clock. It checks a successful playback start as
well as display updates so even a one-frame cue can be observed. Both
paths require a running, unmuted source near its planned position.
`components/return-approved-sound.tsx` stops the mix clock at the end of
the passage. This keeps the master’s playback history available if the
last video callback arrives after the recording ends. A seek, interrupted
voice or different decision invalidates the watch. Only a person can
judge the mouth movement. Optional first and last visible frames on the
decision use inclusive source positions. `returnSyncIntervals` projects
measured speech from scene time through the actual shot. The coordinator
checks the observed positions against the shot and any comparison against
the same reading before writing. These marks stay out of the interval
identity, delivery decision and retake prompt (SPEC-069 R-2, R-35).
For a saved repair, `components/topview-return.tsx` connects the passage to
its slot preview and retake control. A Cut link carries the scene and sync
review ID. On arrival `screens/cut.tsx` resolves the current interval with
`syncRepairFrame` and locates it relative to the current picture clip.
Reopened or superseded decisions cannot seek to an obsolete passage.
The reading link uses the same check. `syncRepairReading` in
`contracts/src/return-sync.ts` matches the master by performance,
hash and owning shot, which can differ from the picture on screen.
On arrival, `performanceClipTiming` and `soundFrames` include partially
audible frames at both edges of the recording.
`screens/editor-library.tsx` opens Audio and focuses **Review timing**
once the selected reading passes the wording check. `EditorSheetSlot`
in `screens/editor-responsive.tsx` keeps the focused control attached
when the playhead updates. Only the usual placement command can change
the lead-in.
When the current approval and the edit differ, `topview-return.ts` reports
the changed scene. Take diagnostics links a speaking passage back to the
scene on the Cut. The link leaves playback evidence and decisions alone.

A retake opens the existing Take Score panel. In `return-sync.ts`,
`retakeExclusions` combines unresolved picture findings, word differences,
short footage, cut count differences and intervals marked for repair.
`topviewReturnReview` counts detected cuts inside the requested edit when
the original scan and probe agree on duration. Both checks use the edit
length before whole-second padding. The prompt uses fixed directions
and job times so transcripts and reviewer notes stay local. Only the
source take ID travels with inspection and quote commands. The coordinator
rebuilds exclusions from unresolved findings for the approved group and binds
them to a new request digest, price check and explicit approval. In
`productions/take-request.ts`, each retake inspection streams the source file
through `hashContainedProductionMedia` to verify the strip still describes those bytes.
Within one open group, `editor-take-request.tsx` and `editor-topview.tsx`
compare successful inspections and prices with contracts `takeRequestChanges`
and `topviewQuoteChanges`. A retake starts each comparison with the filed
decision from `return-picture-strip.tsx` if `matchesSentTake` verifies it.
The first fresh inspection and live check become the next comparison points.
These comparisons stay in memory. Only the current digest and quote can
authorize a job.
For dialogue, `take-direction.ts` freezes each guide's words, speaker, take frames
and source interval in the local Take Score. Inspection checks the named input
against the recording hash. The timed prompt names that input and the portion
to use. When rounding would erase an excerpt, keep the frames it touches.
`takeCueTimes` shows sub-millisecond intervals to six decimal places in
the shot selection, prompt and guide review. A known empty sample range stops
inspection. `happyWanBody` omits the local cue records. The existing local
checker in `takes/checks.ts` keeps timed Topview words beside the source hash
in `take-checks.jsonl`. Topview and Cut recordings share `repeatedSpeech`
in `audio/transcript-comparison.ts`. Check one pause per interval. For
a transcript matching several complete cues, prefer the first pause
whose midpoint follows the last measured word. Otherwise use the longest
internal pause. The first part must reproduce the entire transcript.
The second must repeat it or, for that trailing sound, the whole final
cue. Keep both sets of measured words in that case, adding the second
part’s sample offset once. A failed measurement leaves the timing
unavailable. Text alone never supplies word times.
In contracts, `return-dialogue.ts` supplies `returnSpeechWindow`. Each
filed cut inside a complete guide joins adjoining shots of the same pass
for recognition. Each shot stores the full measured interval. Compare
identical results once on the source clock and hold conflicting or partial
rechecks. Older checks covering one shot at a time remain readable.
For Topview, the local reader’s lone `[BLANK_AUDIO]` marker means no
words only when `voicedStretches` also finds no likely voice. If alignment
fails on a shot without dialogue, `takes/checks.ts` can verify digital
silence using `AgentMediaTools.audio` on the original stream. Require
matching channels, rate and sample count through the picture boundary.
Only zero peak on every channel supplies the empty word list. A shared
line, a missing decode or a quiet downmix cannot supply this evidence.
The monitor can seek to a cue, a word or a difference and audition the return
through the Takes screen’s playback controls. It leaves partial guides,
missing evidence and overlapping speech unresolved (SPEC-069 R-31, R-65).
Scene approval comparisons in `animatic-approval.ts` subtract the film offset while
keeping the saved snapshot intact. Compare the screenplay and played material
independently of the scene version. A fresh approval still checks the captured
version and exact digest. Rebuilding a Take Score still compares the full
request, including the prompts for its selected shots.
`animaticLayers` in `take-timing.ts` limits
picture and effect dependencies to the scene, including pictures that cross a
boundary during a dissolve. Compare fades on scene time. Active procedural
effects keep their absolute film clock. The comparison monitor reuses the Cut's
`PreviewPictureLayers` and resolves media only from that approval's retained copies.
`lib/playback-engine.ts` tracks seeks per file. When a layer switches
movies, the first ready frame follows the current Cut time, even when
the decoder element and the transport's seek counter are unchanged.
For a selected Topview return, `approvedTakeRange` in `topview-return.ts`
checks the filed evidence and timing, then rebuilds the range with its
original drawings or explicitly requested Stage movies. Footage already in
the approval stays in the range for the full comparison.
Only an unchanged approval and audible mix can use
that range for planning. The Cut keeps the footage. The coordinator
verifies each replacement file before resolving the request.
Before a new selection, `returnPictureHold` uses the current scene
comparison from Take diagnostics. The Cut and Takes screens show the
same reason that `takes/review.ts` enforces for Use and Accept. Redo
checks the recorded decision and picture findings while preserving later
mix edits. For a Take Score return on its original clip, the desktop and
compact inspectors share `TakePicker` in `editor-timeline.tsx`. It submits
the take switch and any required picture mute in one Cut edit. Dialogue
replacement remains a separate reviewed choice.

The layer renderer reports image and video load errors in the affected viewer.
Changing files or decoding the source clears that layer’s warning without moving the
playhead. The shared transport and mix continue across the failed picture.

For generated readings, voice conversions and table reads, coordinator
`queue/dispatcher.ts` uses `REPLAYABLE_FINALIZATION_TARGETS` from contracts
`job.ts`. It records pending work when audio lands, confirms the ledger
entry, then calls `onJobTerminal` to file or verify the audio. Activity
can retry a failed save locally. The director still chooses the reading
and places it separately.

`editor-library.tsx` lists each covered dialogue block under its selected
shot, falling back to the first covering shot. `editor-selected-read.tsx`
reviews a whole selected read from the Cut Library. For a replacement it
checks the exact line, prior placement and new words and shows both frame
ranges. Preserve the earlier lead-in. Leave edited clips and overlaps alone.
First layout, Library review and placement share `performanceClipFrames`
in `dialogue-timing.ts`. It rounds up a partial frame and ignores only
floating-point noise at an exact boundary (#3820).
The Library sends `place-selected-performance` to coordinator `audio/performance-placement.ts`
with the saved Cut and selection hashes. The coordinator validates and places the media.
For a placement inside one film or series scene, `missingReadOutsideMix` in
contracts `render-plan.ts` applies the same rule as playback and export.
Only a missing read confined to a single shot outside the scene and its
ducking window can be left out of timing checks. Keep pre-laps, paired
overlaps, linked masters and reads spanning cuts in the check.
For a [read across a picture cut](../film-takes.md#let-the-listener-react-before-the-speaker-finishes),
contracts `dialogue-timing.ts` checks contiguous shot clips in the same film or series
scene. The saved `across-cuts` intent leaves the original recording on one clip.
The default remains `forbid`. Overlapping speech still requires mutual approval.
Saving this intent in a Cut, timeline or editor request raises the world to
schema 203, including when it survives only in history. Opening an existing
project makes no change.
For a take segment on Dialogue, `segmentSoundWindow` in `timeline.ts`
limits the collision check and the mix to the same audible source range.
`return-restoration.ts` reports whether restoring the picture will also
restore the clip’s sound setting.
For range and episode exports, `validatePlacedPerformanceBytes` checks
the clip IDs in the windowed audio plan, including partial frames. Whole
films, publications and delivered audio-reactive effects keep the full check.
Contracts `dialogue-timing.ts` distinguishes lines by the recorded target block.
It also checks a signed lead-in against adjacent Picture clips in one scene.
`score-readings.ts` uses the playback source and placement checks for a
unique, selected, audible reading. `score-clock.ts` projects those times
onto a continuous run of shots in Direct and shot Direction. Standalone
rehearsal uses the existing estimates. `score-sound.ts` puts the same
readings on the scene clock for Sound, Chat and dub planning. Existing
spots retain their own take times and a reading never creates a spot.
Cut Library’s `editor-selected-read.tsx` previews the start. For a single
placed reading in a film or series, **Review timing** starts from its
saved lead-in. It checks the editor frames and the audible interval
against other clips on the lane. Replacement keeps the original start.
For an existing mutual overlap, the Library checks both selected reads
and previews the same shift on both. The command's existing `partner`
field keeps the two placements in one history entry. A nearby line
or a one-sided link cannot authorize a paired move.
Locate remains read-only. See `client/test/library.test.tsx`. The existing
`place-selected-performance` command verifies the selection and collisions
in `audio/performance-placement.ts`. A pre-lap in a clip, history or pending
editor command raises the world to schema 204 on write. Shot plans keep
their original slot fields. Duration proposals and Chat keep nonnegative inputs.
In `productions/topview.ts`, guide rights follow each cue's performance ID even
when identical bytes share an input file.
Episode order and each episode's scene list precede unassigned scenes in story order.
Production Chat's `world-chat/production-timeline.ts` uses the same position for one series
scene. Explicit sequences append in the requested order. See contracts and client
`cut-scenes` tests and the coordinator's whole-cut chat tests in `world-chat/actions.test.ts`.

In the original Preview strip, `screens/scene-workspace/preview.tsx` uses
contracts `playbackWindow` for a shot’s trim and `lib/cut-playback.ts` for
its picture seek. The scene clock continues through a short segment’s hold.
The plain Cut and retained animatic read the same exclusive segment end
from `render-plan.ts` through `plan-playback.ts`. Each decoder in
`preview-picture-layers.ts` follows its own source offset. An overlay
edge alone leaves continuous footage playing.

For scene and episode playback, `screens/cut-scenes.tsx` derives the start,
last picture frame and exclusive end from the saved Cut. `lib/playback-engine.ts`
holds that frame on completion. A seek cancels automatic replay from the start.

Whole-delivery Loop is local preview state in `screens/editor-transport.tsx`, exposed by
`screens/editor-loop.tsx` in the desktop toolbar and compact clock. The shared transport's
discontinuity ref re-seeks retained video/audio and invalidates pending effect frames on seeks
and wraps; `lib/plan-audio.ts` remains the sole canonical soundtrack owner during
Current/Suggested comparison. See `test/editor-loop.test.tsx`, `editor-loop-media.test.ts`,
`plan-audio.test.tsx` and `cut-layout.test.tsx`; Loop does not author a command or export setting.

Library dialogue rows in `screens/editor-library.tsx` read existing performance selections and reviews as well as legacy voice takes. Current wording is checked against the authored target hash; immutable performance ID, hash and shot identify Locate uses. Saved reads lead to the scene workspace without implying another generation is required. Regression coverage: client `test/library.test.tsx` (SPEC-039 R-8/R-11, SPEC-044 R-16).
Editor imports route `upload-artifacts` with a destination and timeline revision into coordinator `productions/editor-import.ts`. World filing owns the copied media; contracts `editor-media.ts` builds Library and placement commands. The coordinator resolves semantic detachment under its write gate through contracts `timeline.ts`. Its `assembleTimelineScene` service plans scene assembly after reserving migrated legacy tracks. Audio track identity is separate from optional clip roles and future-only defaults (SPEC-043). Start with coordinator `test/productions/editor-import.test.ts`, client `test/independent-editor.test.tsx` and the desktop `smoke-editor-import.mjs` file-page check.

Browser development uses client `lib/browser-media-import.ts` for native File selection and bounded bytes on the existing authenticated `upload-artifacts` command. Contracts `browser-media-import.ts` caps a batch at 16 files / 48 MiB and validates leaf names; coordinator `artifacts/browser-media-import.ts` confines temporary files, admits one batch and removes its spool after the ordinary filing/measurement service returns. Desktop keeps its preload courier and native picker. Remembered remote sessions still refuse this host command; conversation actions cannot supply browser bytes.

Desktop drops land on a lane or a new lane at a frame (`MediaDestination` in contracts `editor-media.ts`); the import checks each file against its lane (`laneRefusal`) and reports the ones it cannot place by name. Another world's shelf is browsed read-only (`browse-world-artifacts`) and copied in through the same import with its origin recorded (coordinator `artifacts/borrow.ts`). Video artifacts get a poster under `.index/posters/` (coordinator `artifacts/poster.ts`, path from contracts `artifact-picture.ts`), and the client decodes a filmstrip per clip in the renderer (`lib/filmstrip.ts`). Start with coordinator `test/artifacts/borrow.test.ts`, `test/artifacts/poster.test.ts` and client `test/cut-drop.test.tsx`, `test/library.test.tsx`.

Client `screens/editor-clip-menu.tsx` shares the main/upper Picture context menu and new-track audio
extraction. Contracts `render-plan.ts` keeps video sound by default, resolves filed segments through
their measured parent media, and carries scoped missing-measurement notices into the export sheet
(issue #908). Regressions live in contracts `test/render-plan.test.ts` and client `test/exports.test.tsx`.

Contracts `cut.ts` owns export presets and aspect-based `defaultExportPreset`; client
`editor-export.tsx` retains explicit choices per production, while `publication-export.tsx`
shows the delivered dimensions and production clock (issue #1252). Coverage includes client
`test/publications.test.tsx` and coordinator `test/publications/video.test.ts` with real media tools.

Both picture paths in `buildFfmpegArgs` use `PICTURE_CLOCK` in contracts
`cut.ts` before sampling footage. Three ticks per microsecond represent
24, 25 and 30 fps and common fractional source rates exactly. Keep the
same 0.1 ms tolerance as the viewer (SPEC-037 R-40). Client `pictureSeekSec`
in `cut-playback.ts` rounds up to the browser’s microsecond clock before
clamping to the end of the span or source. The plain Cut, retained
animatic and compositor share this seek. The native regression
in `coordinator/test/media/export-frame-exact-native.test.ts` reads the
source frame numbers back from both exported movies.

For a saved Cut, contracts `filmReturnSources` in `film-delivery.ts`
collects the Take Score files used by the scoped picture and audio.
Coordinator `productions/return-delivery.ts` checks each original file
against its arrival hash before encoding, including when the export
starts in Production Chat. `takes/review.ts` and `productions/timeline.ts`
use the same check before selecting a measured movie or replaying a
switch. A batch checks each backing pass once under the world write gate.
A reviewed conform checks its own movie and retained approval together.

For a Topview Take Score that keeps the master (SPEC-069 R-34, R-36),
`filmDialogueOverlaps` in `film-delivery.ts` compares the scoped render
plan’s active pass audio with performances matching the sent guide or
local master hashes. For `local-master`, `directTake` keeps the excerpt and
digest on each cue. In coordinator `inspectTakeScore`, verify each retained
recording before excluding it from `takeInputs`. Keep checking speaker
portraits. Only the remaining manifest supplies upload bytes. The prompt
still includes the timed words. `checkHappyWanReferences` rejects a guide
or the same recording filed as another input on a local score.
`animatic-approval.ts` maps each overlap to a seekable interval on the Cut.
The coordinator rechecks it before saving the scene. For visible
returned footage, `filmReturnWarning` also checks the master recording
against the exact scene-local audio window in the matching approval.
Follow the first surviving approved Picture clip to retain the voice’s
position across earlier edits and non-ripple deletions. For composited
picture, intersect the actual layer with the delivery range and skip
zero opacity. For plain picture, use clips and inserts. The rounded frame
in the Take Score cannot recover a subframe recording start.
An older score without source offsets or a superseded approval cannot
prescribe the current recording. Review copies warn without blocking.
The return monitor and delivery share `returnSpeechFrames` in
`return-sync.ts`. A saved repair or reopened review holds the intersection
of that passage with the delivery. With the filed source hash and retained
master, an absent decision also holds those frames. Match the filed pass
and recording by ID and hash, the approval, clip and the full passage
before slicing it. A decision on another passage cannot clear this one.
For a resolved passage, compare the sampled movie frame with the frame
reviewed at that scene position. A slip, reverse or speed change can
break that pairing inside a one-frame export. Use the surviving scene
anchor and the export offset. A cutaway outside the passage keeps its
own timing. No review records change.

When a later animatic approval pins a muted movie, `approvedMovieSlots`
in `return-sync.ts` reads its source trims and scene positions. Both
`filmReturnWarning` and the monitor use those slots and the new approval’s
recordings. `topviewReturnReview` exposes `revisedSync` only for the current
edit. It uses `pictureSourceSec` for the approved layer. The raw movie
player can verify forward playback at 1×. Other speeds and reverse
playback hold delivery where the retimed shot overlaps dialogue.
The original Take Score stays historical. A sync decision gives
no authority to place the old return again or submit another order.

The export sheet, Production Chat action and
coordinator `export-cut` check other presets before encoding. The Cut's
mute and track controls stay in charge. See client `test/exports.test.tsx`
and coordinator `test/productions/topview-dialogue.test.ts`.

A copy that fits a size (SPEC-038 R-76..R-79, issue #3354) is the export sheet's Size row: Any, or
Fits in with a size in MB. Contracts `send-copy.ts` owns the rule (`sendCopyRate`: the rate from the
film's length, its floor and ceiling, and the refusal that names the size needed), the retry rate,
the copy's frame and each pass's output options; `cut.ts` `buildFfmpegArgs` and `spine-export.ts`
take a `SendCopyPass` to end their graph at 720p and encode to that rate. Coordinator
`takes/export.ts` `encodeSendCopy` runs the two passes, keeps the pass log beside the stage and
weighs the file before it is published; `runExport` and the effects export's `render` both use it,
and every finished film reports its `bytes`, which Made shows. The `export-cut` case refuses a film
too long to fit on every delivery path before anything renders. Arke's `production-cut-export`
carries `fitsInMb`, and a card with it raises the world to schema 158. Start with contracts
`test/send-copy.test.ts`, coordinator `test/takes/export-send-copy.test.ts` and client
`test/exports.test.tsx`.

`buildCanonicalAudioGraph` in contracts `src/cut.ts` places sounds on the 48 kHz sample clock.
Mix graph revision 4 compensates lookahead in both the mix limiter and the extra limiter on a
raised copy or master. Coordinator `media/node-effect-audio.ts` uses that same clock for effect
analysis. Older manifests remain readable and the decoder identity changes with the graph.
Revision 5 decodes up to 250 ms before a non-looping MP4, M4V, MOV or M4A
audio trim. Trim by timestamp before resetting the clock to avoid clipping
the start of an AAC cue or counting a late stream's missing lead twice.
Revision 6 groups ducked audio into 64-sample blocks before the clip
delay. Evaluate the gain on the film clock after the delay. Only speech
whose look ahead or release reaches that clip enters the expression.
Fades, gates and rides reuse those blocks. Keep a single regrouping per
chain to preserve the end of the mix.
Revision 7 keeps the silent tail when a Cut mixes several sounds and
they all end before the last picture. A silent 48 kHz stereo input lasts
the length of the Cut and sets the mixer's duration. Keep normalization
off so the extra input cannot lower the voices. A single clip still
uses its own padding. A Cut without sound still has no audio stream.

For a composited movie, `effectPictureGraph` in `cut.ts` limits the
picture with `trim=end_frame` before the HD colour conversion. An output
`-frames:v` can end the encode while the last AAC packet is still waiting.

For both plain and composited Cuts, `buildFfmpegArgs` counts samples
after the limiter with `asetpts=N/SR/TB` on masters and both copy passes.
Without this step a gap in the limiter’s timestamps can extend the audio
stream even when the sample count is right. The mix and loudness
measurement stay the same.

For a Cut with sound, `buildFfmpegArgs` also sets the MP4 movie clock
to 48,000 ticks per second on the master and the final copy pass.
The default millisecond clock can round the declared duration down
even when all samples are present. The first copy pass writes no
movie. Silent films and music-timed exports keep their own settings.

The copy's sound (issue #3430): its first pass ends the mix with `sendCopyMeter`, EBU R128 written
to `<passLog>-loudness.txt` because the runner hands back no output, and `encodeSendCopy` reads it
(`sendCopyMeasuredLufs`). A copy under `SEND_COPY.loudnessLufs` (−20) is raised in its second pass,
and its retry, by one `volume` on the sound it measured, after the mix's limiter, with a second
limiter at −2 dB behind it (`buildCanonicalAudioGraph`'s `copy`; a song's cut, which has no limiter,
brings one); one at −20 or louder is left as mixed, and the master
never changes. The export's result carries `loudness`, which Arke's receipt says
(`exportReceiptSummary`). The effects export writes each distinct pass graph once. The native check
is coordinator `test/media/send-copy-loudness-native.test.ts`.
For a raised copy, `sendCopyOutput` uses fast AAC search at the same 96 kbit/s target
on the second pass and any size retry. Two-loop search could push a short knock past
full scale after limiting (#3828). This applies to Cut and song-timed copies. The
measuring pass, copies left as mixed and masters retain their previous encoders.

A master's loudness target (SPEC-038 R-107..R-110) is the mix's `targetLufs` (−30 to −10, in
tenths), set and taken away (`null`) by `set-mix`; floor 193 is `carriesMasterLoudness`. Contracts
`master-loudness.ts` holds the meter both passes share (`loudnessMeter`, `measuredLufsFromLog`; the
copy's names wrap them), the gain (`masterLoudnessGainDb`) and the receipt's sentence
(`masterLoudnessLabel`), which says what was delivered. `cut.ts` `buildMasterLoudnessArgs` is the
loudness pass: the mix alone through its limiter, metered, thrown away. `buildFfmpegArgs`' `master`
carries the gain after the mix's limiter, on the sound the pass measured (a raise meets a second
limiter at −2 dB, as a raised copy does; ahead of the limiter, a lowered mix lost its limiting) and
meters what the encode delivers; a copy's first pass meters it instead. Coordinator
`takes/export.ts` runs the pass on the front tenth of the bar (`measureMasterLoudness`,
`masterLoudnessTarget`), and the effects export runs it after its alpha renders. The export's
result carries `master`. Start with contracts `test/master-loudness.test.ts`, coordinator
`test/productions/timeline-master-loudness.test.ts` and the real-FFmpeg
`test/media/master-loudness-native.test.ts`.

A stretch of the cut alone (issue #3427) is `export-cut`'s optional `range`, whole frames of the
saved timeline. Contracts `cut-range.ts` holds its schema, where a cut ends in frames and the
refusals (empty, turned round, past the cut's end); `render-plan.ts` plans it as the `range` scope,
which shares `windowedDelivery` with an episode: the whole cut's plan cut at the stretch's frames,
so sound, fades, rooms and subtitles cross its edges as they do at those frames of the film, and a
copy that fits a size is sized from its length. A file left out for being unreadable outside the
window keeps the cut as long as it was (the base track remembers its reach), and `windowPlan` drops
a residue under a microsecond, since a cut's seconds are its clips' lengths added up and land a
hair either side of a frame. The coordinator refuses a stretch with an episode or with no saved
timeline, names the file `<production>-frames-<start>-<end>-…`, claims each stretch as its own
delivery, and stamps its export with `cutRangeFingerprint` (the production's fingerprint and the
frames), so readiness and Arke's measures never take a stretch for the whole film; the receipt keeps
its strict shape. Arke's `production-cut-export` asks for one with scope `range`, its frames read
from `get_timeline`; preparation plans it as the export will, so an empty stretch or one past the
cut is refused on the card in the export's words, and a card holding one raises the world to schema
166 (`CUT_RANGE_SCHEMA_VERSION`). `cut.tsx` passes the open scene to `editor-export.tsx`.

During Undo or Redo the sheet follows the Cut’s existing pending command
before calculating scene, episode or film delivery from the saved edit.
Its saved Picture stretch supplies the same frames as Watch scene. The sheet
checks that window with the episode controls and sends just the two frame
bounds through `store/takes.ts`. No in or out markers are needed. Start
with contracts `test/delivery-scopes.test.ts` and `test/production-readiness.test.ts`, coordinator
`test/takes/export-range.test.ts` and `test/world-chat/actions.test.ts`.

For scene and episode review, `windowedDelivery` can leave out a missing
performance record when the saved reading fits its one shot and both
fall outside the requested mix, including speech look-ahead and release.
Keep pre-laps, crossing lines, paired overlaps and master links in scope.
If the whole film cannot play, `editor-take-timing.tsx` offers the existing
`SavedScenePreview` for a successful scene capture. On desktop, `cut.tsx`
checks the open scene with the saved range render plan before offering
**Export scene**. The sheet checks the selected preset and range again
on each saved revision. The film monitor and whole-film export continue
to report the missing source.

A cut's picture look (SPEC-038 R-45..R-50) is one optional timeline field, `pictureLook`: a film
grade, film grain, or both, over the whole picture. Contracts `editor-picture-look.ts` holds the
record, the `set-picture-look` command and the FFmpeg chain; `timeline.ts` owns the command and its
Undo/Redo, and schema 134 includes retained history. `render-plan.ts` carries the look on the plan
without choosing the compositor, and `cut.ts` lays it over the finished picture before burned-in
subtitles, whichever way the picture was made. The Viewer shows an approximation in CSS (client
`screens/editor-look.tsx`, `fy-cutlook-*` in `fidelity.css`), outside the shared renderer's frames;
the same file holds the Inspector's Look panel, shown with no clip selected. Arke's editor requests
do not carry the command. Start with contracts `test/editor-picture-look.test.ts`, coordinator
`test/productions/timeline-picture-look.test.ts` and `test/media/picture-look-native.test.ts`
(real FFmpeg, skipped without it), and client `test/editor-look.test.tsx`.

A picture clip's reframe and mirror, and the film's letterbox (SPEC-038 R-67..R-75), sit beside the
look. Contracts `editor-picture-reframe.ts` holds a clip's `reframe` (a fixed enlargement and where
it is held from) and `mirror`, their two commands, `pictureReframeWindow` (the window on whole
pixels), `pictureSourceWindow` (with a still's move inside it) and `pictureReframeFilters` (the same
crop, then `hflip`, for FFmpeg). `editor-letterbox.ts` holds the timeline's `letterbox`, its command,
`letterboxBarRows` and the `drawbox` pair. Either clip field sends a film through the compositor:
`cut.ts` cuts and turns each picture's own frames before it scales them, and client
`lib/editor-preview-media.ts` draws the same window. The letterbox sends nothing through it; `cut.ts`
draws it after the look and before burned-in subtitles, and both Viewers draw `LetterboxBars` from
`screens/editor-look.tsx`, whose Look panel holds its row. The Inspector's Reframe section is
`screens/editor-picture-reframe.tsx`. Arke's editor requests carry all three commands, which is why
`world-chat-actions.ts` names the request's type where prepared actions embed it (TS7056). Floor
157 is read from the raw record by coordinator `productions/timeline-record.ts`. Start with contracts
`test/editor-picture-reframe.test.ts` and `test/editor-letterbox.test.ts`, coordinator
`test/productions/timeline-picture-frame.test.ts` and `test/media/picture-frame-native.test.ts`
(real FFmpeg, skipped without it), and client `test/editor-picture-frame.test.tsx`.

A sound clip's level beyond its own gain (SPEC-038 R-52..R-66) is in four places. A track's
`levelDb` and `ducks: false` are fields of contracts `timeline.ts`, and a fade's even-power shape
is `power` in `editor-sound-fade.ts`; `render-plan.ts` sums the level into each item
(`trackedGainDb`) and `audioLevelAt` is the one function the Viewer's gain and the export's graph
(`cut.ts`) both read. A gate is measured stretches kept on the clip: contracts
`editor-sound-gate.ts` holds the record, `soundGateFromLevels` and `soundGateAt`. A clip set to a
loudness (`match-loudness`) and a room laid from pieces of several beds (`lay-room`, contracts
`editor-room.ts`: `roomPieces` lays it out from a seed, `layRoomSteps` turns it into ordinary
track and clip commands) are never applied as written. Coordinator
`productions/timeline-sound.ts` measures first, off a verified private copy and outside the
world's write gate: `measureTimelineSound` for a person's command, and
`measureEditorRequestSound` ahead of a turn's validation in `world-chat/run.ts`, so Arke's card
shows what Accept will apply. Compatibility floors 153 to 155 are read from the raw record in
`productions/timeline-record.ts`. The Inspector's rows are in client `screens/editor-audio.tsx`.
Its `dialogueLabels` function supplies the lane, Inspector and Take Score
timing with speaker and line labels for matching placed recordings. It
leaves custom names, stored clip labels and approval digests intact.
Two things under it: a delayed sound's chain counts its timestamps again from its samples
(`asetpts=N/SR/TB` in `cut.ts`), without which a clip cut from partway into a take's own file
played at the film's start; and `takes/export.ts` `graphInFile` hands a long filter graph to
FFmpeg in a file, since a scene's cut outruns Windows' process arguments. Start with contracts
`test/timeline-audio.test.ts`; coordinator `test/productions/timeline-sound-levels.test.ts`,
`timeline-sound-gate.test.ts`, `timeline-room.test.ts` and `test/takes/export-graph-file.test.ts`;
the real-FFmpeg `test/media/sound-levels-native.test.ts`, `sound-gate-native.test.ts`,
`sound-room-native.test.ts` and `sound-placement-native.test.ts` (skipped without it); and client
`test/timeline-audio.test.tsx`.

A track's rides, a clip's tame and every clip of a track at one loudness (SPEC-038 R-80..R-91)
build on that. Contracts `editor-sound-ride.ts` holds a track's `rides` (`{id, startFrame,
durationFrames, db, inFrames, outFrames}`), the `sound-ride` command, `soundRideDbAt` and
`soundRideAt` (decibels summed and held, the one level function) and `soundRideExpression` (the
same lines for FFmpeg, summed as a balanced tree). `editor-sound-tame.ts` holds a clip's
`soundTame` (dips under the sound's own median, from `soundTameFromLevels`), the `sound-tame`
command, and `soundTameWindows`, which turns dips into rides on the film's clock. `render-plan.ts`
`soundRideWindows` gives each sound item its track's rides and its clip's dips as one `rides` list,
read by `audioLevelAt` and spelled into `cut.ts`'s fade stage. `lay-room` takes `tame` (contracts
`editor-room.ts`), and `match-loudness` takes a `trackId`; measured, it carries each clip's gain,
which `matchLoudnessSteps` turns into gains, so a scene's lines stay one of a request's fifty
commands. Coordinator `productions/timeline-sound.ts` measures a tame at 48 kHz a quarter second
at a time, a tamed room's loudness through its dips (`AgentMediaTools.loudness`'s `gain`), and a
track's clips a file at a time, naming in the entry's notes what it left. Floor 159 is
`carriesSoundRides` in `productions/timeline-record.ts`. The Inspector's rows are client
`screens/editor-sound-rides.tsx` (Rides, Every clip, and the lane's `RideMarks`),
`editor-room-panel.tsx` (Room, with nothing selected) and `editor-audio.tsx` (Tame, and
`PictureOwnSound` for a picture clip's own sound); `editor-timeline.tsx` marks a muted clip on the
base lane. Start with contracts `test/timeline-rides.test.ts`, coordinator
`test/productions/timeline-sound-rides.test.ts` and the real-FFmpeg
`test/media/sound-rides-native.test.ts`, and client `test/timeline-rides.test.tsx`.

A place laid in several stretches (SPEC-038 R-92) reads the cut before its room is laid.
Contracts `editor-room-beds.ts` holds it: `roomBedsPlayed` (what the cut's Ambience clips already
play of each file, read as the room check reads a room), `roomBedNarrowed` (a bed's longest
unheard part), `settleRoomSeed` and `roomRepeats` (a seed that lays no piece twice, by the room
check's rule; `SOUND_REPEAT_SEC` is the check's own figure), and `roomShortfall` with
`describeRoomShortfall` (the bed a room that will repeat needs, counted from `roomCuts` in
`editor-room.ts`, the very cuts `roomPieces` lays from, and the bed it has unheard). Coordinator
`productions/timeline-sound.ts` narrows each bed and settles the seed as it measures a room, and
says a shortfall in the entry's notes; contracts `previewEditorRequest` says it on Arke's card
(`digest.rooms`), and client `editor-room-panel.tsx` shows the last room's lines under Lay room.
Start with contracts `test/timeline-audio.test.ts` (its R-92 block), coordinator
`test/productions/timeline-room.test.ts` and client `test/timeline-rides.test.tsx`.

A sound file that loops (SPEC-038 R-102..R-106) is one clip drawn as long as its scene. Contracts
`editor-clip-loop.ts` holds the clip's `loop`, the `set-clip-loop` command, `clipLoopProblem` (a
placed sound file on an audio track, neither gated nor tamed) and `loopSourceSec`. A loop has no
source bound: `sourceLengthFramesFor` and the timeline's own `sourceLength` answer nothing for it,
so a trim or a drag runs past its file. `render-plan.ts` gives its item `loopSec`, the file's
measured length, and brings its in-point back inside one pass (a split's right half, a window);
`cut.ts` reads the input with `-stream_loop -1`, bounded by `-t`, and counts the chain's clock from
its samples first, without which the second pass read as earlier than the first and a window ran
long. The browser loops the element and wraps its position (`plan-audio.ts`
`itemSourceSec`/`itemSourceDistance`); Arke's sound review reads a loop a pass at a time
(`world-chat/review-sound.ts`); `roomBedsPlayed` counts a loop that comes round as its whole file
heard, and the room check (`cut-checks.ts`) counts each pass as a use of its file, as it counts a
bed laid twice by hand. Floor 192 is `carriesClipLoop`. Start with contracts `test/editor-clip-loop.test.ts`,
coordinator `test/productions/timeline-clip-loop.test.ts` and the real-FFmpeg
`test/media/clip-loop-native.test.ts`, and client `test/plan-audio.test.tsx`.

A sound that follows its picture (SPEC-043 R-23..R-27) is a sound clip's `anchor`, `{clipId,
atFrame}`: a picture clip and the frame of its footage, counted as `sourceInFrames` is, that the
sound starts on. Contracts `editor-sound-anchor.ts` holds it, the `anchor-sound` command (set from
where the sound stands; `to: null` frees it) and `anchorFilmFrame`/`anchorFootageFrame`, which read
a reversed picture last first. `timeline.ts` `followPictures` runs once after every command a step
compiles, against the tracks before it: a sound goes where its frame went; a trim moves nothing; a
deleted picture takes its sounds; a split keeps each with the half its start plays in; a sound the
command named or made, or whose picture changed speed, direction or source, is anchored again where
it stands; a sound carried onto another clip refuses the edit by name. Undo holds the sounds with
their picture, through `touch`. A film with no anchor skips it. Not offered to Arke yet (its guide
has no room); floor 194 is `carriesSoundAnchor`. Start with contracts
`test/editor-sound-anchor.test.ts` and coordinator `test/productions/timeline-sound-anchor.test.ts`.

Inspect `TimelineCommandRefused` and existing migration/history handling when changing edits. A client drag preview is not a successful persisted edit. Start with coordinator `test/productions/timeline.test.ts`, `timeline-migration.test.ts` and client `test/timeline-editing-guards.test.tsx`, `plan-playback.test.ts`.

Render planning, migration and inspector validation receive the whole world's artifact catalog. Contracts `artifact-access.ts` (`resolveProductionArtifact`) distinguishes missing media from another production's scoped material; the same decision guards timeline/Library placement, editor-request preparation and legacy writes. Render planning's `legacyArtifactScopeRefusal` checks unmigrated audio and song masters before preview or export; `legacyCutArtifactReferences` normalizes both legacy audio encodings for the planner and bulk-save validation. New picker offers remain scoped to the current production, while existing unavailable Library memberships stay visible for removal (SPEC-020 R-13).

### Edit or draft a chapter

Illustration planning recovery (#1813) uses coordinator `productions/illustration-planning.ts`
to retain completed sections of a long chapter while an explicit retry resumes the failed section.
Inputs are fingerprinted; changed inputs or Discard invalidate retained work. Chapter looks remain
in their existing audiobook record. The chapter's existing illustration status offers Continue
planning and identifies the failed stage. Tests: `productions/illustration-planning.test.ts`,
`productions/audiobook-illustrate.test.ts`, and client `chapter-audiobook.test.tsx`.

Client `screens/chapter-workspace.tsx` opens prose through `open-chapter`, saves against the file
hash through `save-chapter`, edits the frontmatter through `edit-chapter-plan`, and restores an
available snapshot through `restore-chapter`. Coordinator `productions/ops.ts` owns those writes;
`world/commit.ts` owns the chapter history and commits `progress.json` with a successful save.

The chapter uses the production conversation, naming the chapter as its subject. `world-chat/run.ts`
asks `chapter-brief.ts` for leased reads of its plan, previous ending, draws and style, retaining
the normal receipts. Its drafting presses additionally carry `intent: "draft"` on that chapter
subject (schema 102, #1928), preserved by the input journal and retry. They read the complete current
manuscript and chapter inventory within the same budget. `world-chat/chapter-draft.ts` shares the
bounded manuscript contract with `application/local-writing.ts`: exactly one chapter-body edit,
with optional title and draft status, before any result side effects. Advice alone receives the
existing single corrective attempt and otherwise fails; ordinary chapter chat remains conversational.
Chapter authoring and ordering can read `list_chapters` with `section: "plan"` (#2065).
`target-reads.ts` serves and fences the same complete authored inventory, including prose hashes,
without derived audiobook/voice/continuity records. `actions.ts` permits this scope only for those
two actions; full chapter, passage and audio reads retain their existing guards.
`production-authoring.ts` stages a `production-chapter` action as a chapter
proposal; acceptance cuts a version. Its `outline` operation stages several planned chapters on
one card. Implies stays on the chapter until Propose sends its separate canon/sheet ask or Dismiss
removes an open item. See SPEC-012 R-53–R-61 and the chapter workspace, chapter brief, chapter
operations and story dashboard tests named above.

## Hosts, transport and remote access

The shared local host is coordinator `src/studio-server.ts`: it owns the authenticated
transport and delegates initialization/draining to the application. Desktop and dev use
`src/application/studio-host.ts` `createStudioHost`; standalone Node uses
`src/node-studio-host.ts` and `src/server-cli.ts`. Start and stop the returned server.
See [running the standalone server](standalone-server.md) and coordinator
`test/studio-server.test.ts` for the browser prose, authentication and lifecycle journey.

Every start opens on the launch surface (design turn 158): `/` is it at rest, with one working way in, and `/starting` is the same surface after Continue, which goes on by itself once the studio is ready or shows first-start setup while runtime parts download. The connection, snapshot and setup checks run behind it from boot. `StartupScreen` in client `screens/launch.tsx` owns readiness, setup progress, recovery and the remote-session states; its layout (split on a wide landscape window, a stacked band on phones and an unfolded Fold) is `screens/launch.css`. `LaunchArt` plays the bundled `public/launch-creation.mp4` silently on local sessions, using `launch-creation.webp` for reduced motion, Save-Data and remote access (SPEC-001 R-8).

Client `components/remote-entry.tsx` shares `LaunchFrame` for pairing, and
`components/pairing-prompt.tsx` asks the owner over the current desktop screen through private
IPC. Regressions: `test/launch-lifecycle.test.tsx`, `test/launch-remote.test.tsx` and
`test/remote-pairing.test.tsx`. The [launch visual and remote smoke checks](testing.md#launch-surface-and-remote-pairing)
cover actual Chromium layout and the sandboxed desktop/remote-browser journey.

The remote gateway also advertises client `public/manifest.webmanifest` for home-screen
installation. `index.html` links the favicon and Apple touch icon; `scripts/generate-web-icons.cjs`
exports the existing desktop mark. `lib/remote-session.ts` bounds worker preparation and
session probes, while the browser bridge in `lib/store.ts` bounds WebSocket handshakes so the
existing retry loop can recover. Regressions: client `test/remote-session.test.ts`,
`test/remote-pairing.test.tsx`, `test/dev-session.test.ts` and the real Serve smoke check.

Untrusted reading links and the desktop new-window handler share contracts `external-links.ts` (absolute HTTP(S) only). Desktop `external-links.ts` enforces that boundary before the OS shell.

Desktop `startup.ts` keeps one shutdown drain alive through slow owners and prompts after
15 seconds, including remote cleanup. `main.ts` owns the native Wait/Close anyway choice;
coordinator `onShutdownWait` names the pending service in the desktop log even after sockets
close. The existing queue disposal preserves unsubmitted storage-held jobs (issue 2353).

Desktop `renderer-recovery.ts`, installed by `main.ts`, offers a native reload prompt after
an unexpected renderer exit (#1815, design turn 284). It owns prompt/reload generations and
re-offers a dismissed prompt only after leaving and returning to that window. The coordinator
and accepted jobs remain running; this path sends no provider commands. Tests are desktop
`test/renderer-recovery.test.ts` and `scripts/smoke-renderer-recovery.mjs`.

Transport snapshot refreshes coalesce in 250 ms windows before projection/serialization.
The narrative save receipt requests an immediate kept snapshot so it follows its saved state.
Only hello/reconnect replays transient startup events; client world-keyed live runs and
permissions survive ordinary refresh/navigation, and newly discovered saved downloads emit
their own update. `transport.test.ts`, client `snapshot-transients.test.ts` and coordinator
`productions/illustration-transport.test.ts` cover this boundary (issue 2279).

## Embeddable engine foundation

The [engine guide](engine.md) maps the initial extracted services and remaining Coordinator responsibilities. Public entry points are `packages/engine/src/index.ts` and `src/local.ts`; implementation lives in coordinator `src/application/`. Desktop/dev construct through `createStudioCoordinator`. World ownership and acceptance still belong to the existing store and gate; the dispatcher accepts a supplied durable job journal.

`application/story-media.ts` prepares chapter-bound page images and stock-voice narration through the shared generation queue. `world-sessions.ts` validates their durable source binding before direct delivery. See the [story media API](story-media-engine.md) and `test/application/story-media.test.ts`; the packed consumer covers both operations without monorepo imports.

### Internal authoring services (epic #1182)

Coordinator's `world-chat-send`, `world-chat-retry-turn` and `world-chat-cancel` handlers call
`application/conversation-authoring.ts`. `application/conversation-runs.ts` assembles the
existing `world-chat/run.ts` state machine from explicit host dependencies; Coordinator retains
the runner cache, host lifecycle and UI notifications. Chapter create/open/save/plan/restore/
retirement handlers call `application/prose-authoring.ts`, which reuses `productions/ops.ts` and
loads derived continuity, voice and audiobook records for the workspace. Pending chapter saves
are still drained by Coordinator before shutdown.

Start with coordinator `test/application/conversation-authoring.test.ts`, then the existing
`test/world-chat/`, `test/productions/chapters.test.ts` and `test/gate/chapter-review.test.ts`.
These local services are not yet exports of the public engine package; see the [engine guide](engine.md#coordinator-extraction-toward-a-server-host-epic-1182)
for the remaining host and persistence boundaries.

Production creation admission and commit acknowledgement now live in
`application/production-creation.ts`; its host callback preserves snapshot-before-result ordering.
`application/conversation-actions.ts` composes default/supplied authority adapters and the same
lifecycle options for live decisions and recovery, including archive path relocation. Coordinator
supplies the platform callbacks through `conversationActionDependencies` and translates results
into events. See `test/application/production-actions.test.ts`,
`test/productions/create-ack.test.ts`, and `test/arke-actions/` for the regression boundary.

### Public direct prose authoring

`engine.prose` routes through coordinator `application/prose.ts`: trusted context, durable
operation identity, resource authorization, authoritative save receipts and exact delivery.
`application/prose-contracts.ts` defines its bounded inputs and host session surface;
`application/local-prose.ts` adapts canonical IDs to the existing production/chapter domain
operations. `application/operation-record.ts` validates durable action-specific replay data.
Studio's compatibility services continue sharing `productions/ops.ts` with this public path.

Regression checks: coordinator `test/application/prose.test.ts` and
`test/productions/chapters.test.ts`; engine `test/consumer.mjs` and `test/pack.test.mjs` exercise
the installed package outside the monorepo. See [direct prose authoring](engine.md#direct-prose-authoring-02)
for the API, version 0.2 adapter migration and remaining authoring/server boundaries.

`engine.writing` uses `application/writing.ts` for scoped admission, cancellation, replay and
authoritative completion, including comparison with the staged proposal's review content.
`WorldProvider.assertWritingScratch` owns library-wide scratch exclusion.
`application/local-writing.ts` composes the existing WorldChatRunner,
chapter briefing/read receipts, conversation action lifecycle and proposal gate for one chapter.
`writing-contracts.ts` defines the optional host model-runtime factory and strict receipts.
`engine.prose.manuscript` checks complete production access and assembles committed chapters
through `local-prose.ts`, returning Markdown with version/file-hash provenance.
Regression checks: `test/application/writing.test.ts` and the packed engine consumer cover the
draft/accept/revise/manuscript journey and its failure boundaries.

## Storage and recovery

Proactive storage services (epic #2194): contracts `storage-health.ts` defines opaque volume facts,
fresh peak-space admission, qualified forecasts and warning hysteresis. Coordinator
`storage/monitor.ts` owns bounded polling, wake/failure invalidation and probe coalescing;
`storage/reservations.ts` serializes durable multi-volume admission, changed peaks and owner-confirmed
settlement; `storage/reservation-file.ts` keeps its flushed app-local control state bounded.
`storage/windows-volume.ts` reads actual GUID/root identities and caller-available bytes. Its
PowerShell reader binds itself to the coordinator's shared Windows Job Object before receiving
any paths, using the binding code in `job-leash.ts`. `storage/linux-volume.ts` checks bounded mountinfo, native
device/inode identity and statfs for ext2/3/4, XFS and tmpfs, grouping bind aliases by device.
Other Linux filesystems remain explicitly unsupported; user/project quota limits are unknown.
Its single metadata chain remains retained after a bounded observation is abandoned, without
overlapping replacements or late publication. No native child or shell is started.
`storage/service.ts` composes collection and durable planning;
`application/studio-host.ts` enables it for app-root hosts. Coordinator startup/world switching,
writing cadence and desktop wake feed it; `storage.health` reaches authenticated snapshots and both
state folds without entering the world diagnostic journal. Contracts `storage-diagnostics.ts` derives
measured storage findings for Settings · Diagnostics; its Refresh requests the host collector.
Known failed admission checks also publish a bounded, anonymous `spaceChecks` projection through
the same snapshot. `storage/service.ts` retains 16 recent checks for 15 minutes without retaining
their paths or inventing pending work. `storage-diagnostics.ts` groups fresh shortfalls by volume;
client `components/studio-storage.tsx` renders their per-drive arithmetic separately from current
capacity. These facts never grant a retry or release a reservation (SPEC-062 R-13/R-21/R-23).
Current queue waits use the separate wire-only `JobSummary.storageWait`, published by the
existing dispatcher and cleared on settlement/cancellation. Contracts `storage-work.ts` counts
those observations and setup's typed disk blocks for Studio's Activity/Downloads handoffs.
No job journal or error-text parser is added; a historical check is not a pending operation.
Contracts `storage-inventory.ts` defines the seven scoped logical-size categories. Coordinator
`syncStorageObservation` registers the managed Ollama store's `blobs` and `manifests` subfolders
for inventory and actual-volume observation, including a configured location outside the app root.
External runtimes and unrelated files in the selected parent stay outside this inventory.
`storage/inventory.ts` walks only registered managed folders and the open world, yielding after
50 ms/1,000 entries, skipping links and retaining a single metadata chain until it settles.
A 15-second lack of progress abandons the reading; a large progressing scan can continue.
The service coalesces write/wake hints and cancels old-world results. Catalogue preview receipts
feed incremental counts through `recordPreviewInventory`, excluding that subtree from scanning.
Studio's collapsed inventory distinguishes partial/old/unknown estimates from drive capacity;
allocation/reclaimable space stays unknown. Custom model locations are not yet inventoried.
Optional model removal reuses `components/setup-remove-control.tsx` in Models and Downloads,
with an estimated-size/consequence review before the existing command. Studio links to that
model page only when the current setup has a removable installed model. `LocalSetupService`
tracks admitted removal/repair through shutdown and excludes duplicate file mutations;
`local-ai/gpu.ts` lends an idle lane to Ollama deletion without evicting a model. Ming retains
its existing file-change owner. Runtime acknowledgement does not measure released allocation.
Tests: contracts `test/storage-{health,diagnostics}.test.ts`, coordinator `test/storage/`, client
`test/storage-health.test.ts`; requirements SPEC-032 R-17/R-33, SPEC-062 R-1–R-14/R-24.
`storage/setup-files.ts` now connects setup's direct HTTP file owner to the shared registry on
qualified native ports. Actual per-file destinations include mapped model folders; retained prefixes
and existing files reduce remaining need before HTTP starts. Catalogue peak/headroom is retained
once, larger declared responses replan before body writes, and unknown-length responses stop at the
declared file bound with a valid resumable checkpoint where supported. Progress records consumed
bytes; verified publication/pause/failure settles only after handles/checkpoints close, before
component activation. Space/audit holds use existing Downloads/Diagnostics state and report the
measured available/committed/remaining/reserve figures. Capacity admission waits through the
collector's coalescing floor for a post-report reading; it stays bounded and cancellable.
Admission also withholds a performed probe sharing the freshness fence's clock tick and waits
for a later eligible reading, rather than misclassifying that valid observation as probe failure.
It retains only the fence identity; no same-tick capacity may qualify a write. Storage
authority also bounds stalled reads/saves during shutdown, retaining uncertain intents and refusing
late write permission. Unsupported host ports retain their existing unknown-capacity policy and
do not claim shared admission. Runtime-owned pulls, other write owners,
restart reconciliation, other native ports and broader cleanup remain outstanding.
Publication capture, directory copies, stored ZIP output and pinned-ZIP/extraction use the finite
copy implementation in `storage/import-files.ts` with a separate export owner/prefix.
`publications/capture.ts` and `archive.ts` declare measured payloads and bounded metadata;
story input copies pass the same port. Desktop `PublicationHost` obtains that port from the
coordinator, sharing setup/import/result reservations. ZIP output enforces a payload/header bound;
extraction admits the expanded declared extent after its pinned input closes. Sources and completed
editions are preserved on holds. Native render peaks and pre-dispatch output planning remain separate.
Whole-world exports use `takes/export-world.ts` through the same export reservation port. Both
the direct command and approved World Chat action hold the source's existing read/lifetime gate.
A yielding metadata walk measures included files and directories before payload copying, retaining
history and excluding the existing operational/cache set. Copies are bounded by the measured
source extent, report consumption and settle after file handles close. Cancellation, changed
sources or insufficient capacity keep the source and any partial export; exclusive destinations
prevent a retry from overwriting prior output. Linked/special sources and destinations inside the
source world refuse rather than producing a nonportable or recursively growing copy. Tests:
`test/takes/export-world-storage.test.ts`, existing takes export, world-schema and exclusion tests.
Manuscript DOCX/EPUB and recording-script PDF exports in `productions/manuscript.ts` and
`productions/audiobook-lines.ts` use that same port for their exact encoded payloads, destination
metadata and replacement script manifest. Admission, staging and publication drain through the
existing world write gate; closing a world during admission settles late leases without writing.
Rename reserves no second payload copy. Tests: `test/productions/document-export-storage.test.ts`
and the existing manuscript/recording-script suites.

Recovery control foundation (#2194, SPEC-061 R-7/R-11/R-25): contracts `recovery-policy.ts`
defines the closed restart context and rolling budget. Coordinator `recovery/control.ts` serializes
single-use durable intents, unknown-outcome reconciliation, Suggest only/user Stop, final owner-fence
checks and shutdown; `recovery/control-file.ts` keeps minimal authority in a separate bounded file.
Each target retains one exact latest outcome receipt atomically with owner settlement. Startup
projects interrupted intents as unknown; rejected receipt writes retain unknown authority.
The policy snapshot and opt-in `diagnostics.ts` export include only closed outcome/time facts,
excluding intent IDs, component digests and process generations. Client `recovery-controls.tsx`
shows these as past attempts, not current service health or completed creative work. Removable
incident history cannot erase them or refund rolling attempts; the 128-target/256 KiB control
cap remains unchanged. This is latest-outcome evidence, not complete action history or a repair grant.
Reviewed retry: contracts `recovery-actions.ts` defines a closed preview/approve/cancel protocol.
Coordinator `recovery/actions.ts` keeps at most 64 five-minute one-use reviews over registered
native owners. `ChildSupervisor.prepareRecoveryRetry` offers only a failed, confirmed-stopped
idle owner; `SupervisorRecovery` binds its epoch/configuration/policy evidence and rechecks after
GPU/runtime waiting, under serialized durable admission and at final spawn. Ollama, ComfyUI
primary/profiles, bundled harness and managed voice register their existing supervisors.
Personal owners, live unhealthy workers and unresolved cleanup cannot offer this retry.
`recoveryPolicy.retryAvailable` is advisory; control changes invalidate unapproved reviews.
Host-only `recovery-action` receipts stay transient and never enter world journals; shared
client `store.ts` retains 32 correlated results. `components/recovery-retry.tsx` separates
Review from Approve and never resubmits on reconnect/timeout. Cancellation revokes waiting
admission; an already started service still needs owner verification. Manual Stop/interruption,
repair/re-download/model/cache plans, Ming actions and complete action history remain pending.
`recovery/supervisor.ts` admits the existing owner's restart through the shared GPU lane. The host
factory enables control; Coordinator connects managed Ollama and ComfyUI before their first child starts.
ComfyUI's primary and isolated recipe processes each retain a stable recovery target;
`comfyui/profiled-engine.ts` propagates the factory and early shutdown fence to both owners.
Desktop/dev/Node select its endpoint early but defer managed startup until this composition.
Ollama setup holds `beginComponentInstall` / `reserveInstallation` through verified publication,
so activation cannot race changed files. It drains inference under the GPU lane before stopping;
unconfirmed exit retains that reservation in the owner until confirmed stop. Tests: contracts `test/recovery-policy.test.ts`, coordinator
`test/recovery/`, `test/ollama-engine.test.ts` and `test/setup/local-setup.test.ts`.
Managed Ollama/ComfyUI unexpected exits now use durable policy; failed health retains the live process for review.
GPU handover preserves a confirmed crashed child's waiting recovery. Host shutdown closes both
owners before setup drains, reports failed native cleanup and permits a later confirmation retry.
The assembled OpenCode v2 server now declares its recovery ownership and configuration digest.
Desktop/dev/Node pass that owner through `harnessRecovery`; `superviseAs` attaches the durable
policy before startup. Only the bundled source may restart automatically. `harness/runtime-change.ts`
reserves one cancellable writing fence, waiting for admitted cloud/local turns and blocking new
turns/configuration changes until verified replacement or confirmed cleanup. No turn is replayed.
The launcher validates the running pinned protocol and process identity over private authenticated
health. Generic supervisors quiesce before handler drain and confirm native exit during shutdown;
failed confirmation retains recovery settlement for a later retry.
The supervisor's generation-bound direct-child exit signal ends the real OpenCode adapter's
pending turns with an explicit unknown outcome before the writing recovery fence drains. Prompt
requests from that process generation are cancelled locally, never replayed. Confirmed stop owns
retained settlement for manual restart, credential relaunch and reconfiguration as well as shutdown.
Desktop supplies Voxa's dynamic bundled/personal ownership and launch digest before supervised
startup. `voice/src/index.ts` drains admitted TTS/STT (including queued synthesis, WAV preparation
and body reads) under one cancellable recovery reservation; native failure cancels requests without
replay. Personal voice selections retain their managed role's circuit without automatic replacement.
Other service owners, reviewed stop/restart actions and broader qualification
remain outstanding. No completed recovery-agent claim follows from this slice.

Operational incidents (#2194): contracts `recovery-incidents.ts` owns closed numeric facts,
incident phases, verified resolution and persisted notification-budget decisions. Coordinator
`recovery/history.ts` correlates the existing primary Diagnostics findings, uses one coalesced
writer, retains bounded in-memory state after persistence failure and emits notices only after
their budget marker is flushed. `recovery/history-file.ts` stores at most 1,000 incident and 1,000
action summaries within the shared 10 MiB file, outside world and financial journals; settled
summaries age out after 30 days. Restart authority
remains in its separate control file. Current ComfyUI readiness and two separated fresh high-space
readings can resolve their matching incident; missing measurements or changed mounts cannot.
The app-root factory enables history before a world opens. `recovery.history` reaches both state
folds and reconnect snapshots, with up to 100 summaries plus explicit counts/limits. Activity queries
actionable global health/storage incidents through existing rows; Review only opens Diagnostics,
whose existing styles render local history. Neither transient notices nor muted state grants a
repair. `recovery/commands.ts` routes host-only mode/preferences/acknowledge/snooze/clear commands
to their separate control/history owners with flushed correlated receipts. `recovery-settings.ts`
exposes a bounded policy projection without intent capabilities. Settings · Diagnostics uses
`components/recovery-controls.tsx` for mode, mute, explicit desktop opt-in and reviewed summary
clearing. Changing mode cannot reset a stop, circuit or pending outcome. `queue-toaster.tsx`
uses the existing notification drawing for admitted notices; desktop `background-notifications.ts`
uses generic copy only after the separate opt-in. Both deduplicate live notices in bounded sets;
opening an alert only navigates. The phone's existing notification opt-in does not subscribe to
these host recovery events.
Chronological repair outcomes use contracts `recovery-action-history.ts` for the closed schema,
retention, unconfirmed-row protection and presentation labels. Coordinator
`recovery/action-history.ts` hashes separate presentation IDs and projects owner restart receipts,
whole cleanup runs and read-only outcome checks. `CataloguePreviewService` records at most 32
whole-run receipts in the existing bounded cleanup control; these do not replace file intents.
History uses its existing writer, read-only paging and export boundary. Settings switches between
Incidents and Actions; action rows cannot execute repairs. Clearing settled history saves a
bounded watermark/tie marker, preserves unconfirmed outcomes and leaves minimum control intact.
Startup reconstructs only retained owner receipts and marks missing historical coverage; legacy
incident files remain readable. Tests: contracts `test/recovery-action-history.test.ts`, coordinator
`test/recovery/action-history.test.ts` plus owner/host/export suites, client
`test/recovery-action-history.test.tsx`.
`recovery-history-read` serves at most 100 retained summaries per revision-bound page; source,
filter or page-size changes return stale rather than mixing revisions. The client retains four
response pages and `components/recovery-history.tsx` supplies filtering, pagination and host-only
acknowledge/advisory snooze controls. Snapshot history stays capped at 100. The existing opt-in
`generate-diagnostics` bundle enumerates all retained summaries and safe policy holds through its
normal secret/path boundary, excluding intent capabilities, mappings and session tokens.
Shutdown starts bounded presentation draining before tracked message handlers. Managed supervisors
use the durable rolling budget; only supervisors without a recovery port use the legacy lifetime count.
Recovery mode command waits end unconfirmed as soon as shutdown closes admission. Control reads,
authority calls and owner settlement get a bounded two-second shutdown drain, retaining unknown
intents and spent attempts when persistence cannot confirm. Native cleanup remains the lifecycle
owner's responsibility; only confirmed exit permits its retained resource lease to release.
After all native owners confirm, control shutdown bounds its remaining writer wait. An already
issued replacement may finish, but cannot publish a late saved receipt or grant new authority;
queued mutations stay refused. Restart reads any remaining intent as unknown and holds startup.
Tests: contracts `test/recovery-incidents.test.ts`, coordinator `test/recovery/history*.test.ts`,
client `test/recovery-{history,controls}.test.tsx`, desktop `test/background-notifications.test.ts`.
Full lifecycle/action adapters, action-outcome export and approved Studio assistant visual acceptance
remain outstanding (SPEC-061 R-1–R-5/R-15–R-18/R-24–R-28; SPEC-014/032 amendments).

Known import payloads use `storage/import-files.ts`. Its closed Node-copy owner joins the same
durable per-volume registry as setup/results, reports written bytes and settles after original
file/metadata work. `artifacts/filing.ts` admits each new decoded copy after content deduplication,
then rechecks world ownership before its atomic write. Small authored sidecars/journals keep the
world's existing commit path; complete metadata peak planning is not claimed. Duplicate creative
bytes are reused, not deleted. `artifacts/browser-import-batch.ts` plans the bounded browser
batch's remaining unique world copies before the first copy; producer receipts and verified
retained media permit deduplication without a second payload reservation. Each child revalidates
fresh capacity while spending the parent's budget, and original children/admission flushes retain
ownership through cancellation. Audio Studio and Music exclude files their routes reject before
filing. A changed zero-copy plan cannot grant an unreserved replacement. After admission, filing
rechecks mutation preconditions and destination absence before copying.
`artifacts/browser-media-import.ts` separately admits the bounded
whole spool before payload writes and holds it through filing/cleanup, so shared/separate spool
and world volumes cannot be confused. Coordinator UI, editor/audio/music, folder import and scoped
World Chat controls pass only host-owned capabilities. Failed accounting retains valid media.
Startup reconciles only this port's known imports after host exit; a process-wide live-owner set
protects pending writes across service instances, and unrelated imports remain uncertain.
`storage/service.ts` can retain an explicitly stable destination while its world stays active,
keeping a mounted artifact-volume warning after an operation fails. Temporary/per-job roots keep
their lease lifetime. No directory scan, native worker, generic cleanup or new write authority is
added. `JobArtifactStorage.checkSubmission` uses the registry's read-only `assess` lane before
reference preparation and again before the submission outbox flush. It checks the app receipt,
world staging and selected landing volumes against existing commitments, reserve and 64 KiB of
bookkeeping headroom per distinct directory. Empty destination metadata is prepared inside the
existing world ownership envelope. A held job remains unsent with the same identity/attempt,
yields its provider lane and rechecks after 30 seconds; cancellation/stop prevents late dispatch.
The hold reason is an observation over the already durable queued row, requiring no journal
append on a full app disk; restart remeasures it.
Assessment never persists, consumes or grants an output reservation. This floor is not a bound
or fit claim for generated media or scratch: complete provider output/scratch plans, other
batch/import/export owners and remaining storage/platform acceptance are still open. Tests:
`test/queue/submission-storage.test.ts`, `test/queue/result-storage.test.ts` and
`test/storage/reservations.test.ts`; SPEC-062 R-7/R-10/R-11/R-14.
Separate FAL, ComfyUI and Higgsfield result retrievals use providers `clients/artifact-transfer.ts`,
`clients/artifact-body.ts` and contracts
`artifact-result-limits.ts`. Remote metadata is capped at 1 MiB and each response at 128K read
steps; decoded media shares receipt ceilings (64 files, 1 GiB/file, 4 GiB aggregate). Header
limits reject before body reads; actual chunks enforce unknown/encoded lengths, and identity
length mismatches refuse incomplete output. Queue cancellation reaches metadata/media through
ephemeral `ArtifactFetchOptions`, kept separate from recorded provider context by `capture.ts`.
HTTP error bodies never become media. A transfer-limit refusal leaves the accepted job and
reported cost durable, yields inference ownership and stops repeated downloads in that session;
restart may recheck the same remote result, never submit it again. The hold reason is observed
without another journal append. Original stalled readers retain their stream lock through
settlement; their late bytes cannot file. These are supported transfer ceilings, not output
estimates, disk reservations, resumable partial downloads or provider-retention guarantees.
Synchronous providers retain their generation timing and share receipt admission limits.
`capture.ts` forwards selected settings separately from recorded context to desktop
`provider-transport.ts`, whose overall retrieval deadline honours them; connection/header/
inactivity policy remains separate. Higgsfield's bounded original CLI query cannot start a late
download after cancellation. Complete pre-dispatch output/scratch planning remains unfinished. Tests:
contracts `test/artifact-result-limits.test.ts`, providers `test/artifact-transfer.test.ts` /
`test/shared-artifact-transfer.test.ts` / `test/capture.test.ts`, desktop
`test/provider-transport.test.ts`, coordinator `test/queue/result-storage.test.ts`; SPEC-062 R-9/R-10/R-11.
Media-reader protection: `transport.ts` accepts an optional host-only `ResolvedMediaFile.release`
lease from a resolver. It opens one descriptor for size/range and streaming, retains ownership
through pending resolution/open/close, and releases only after confirmed descriptor closure.
Playback disconnect and transport shutdown destroy admitted streams and their unfinished HTTP
responses. Failed descriptor cleanup retains the lease as unknown. Local fixed-preset previews
now supply these read leases through `storage/local-preview-cache.ts`. Tests:
`test/media-read-leases.test.ts`, `test/transport.test.ts`, `test/voice/catalogue-preview.test.ts`.
The local cache records producer identity/hash/size receipts only for new, fixed-line free Kokoro
previews in a separate app directory. Legacy/public/paid/ledgered previews are never adopted.
Its bounded receipt overview is explicitly incomplete for unscanned files and reports allocation
as unknown. Per-file read/write holds survive service replacement; failed native close or uncertain
storage settlement retains the exact owner capabilities. Qualified storage ports reserve at most
12 MiB audio plus 256 KiB new metadata before inference, then replan from fresh capacity and the
actual audio size before opening output. The closed `preview` reservation owner reduces confirmed
writes and settles only after file/receipt handles close. Unsupported ports make no fit claim.
Tests: `test/storage/local-preview-cache.test.ts`; broader inventory and
remaining write owners remain unfinished.
`storage/windows-cache-file.ts` supplies the host-only native identity/removal primitive.
Its fixed, bounded, kernel-leashed program takes data through stdin, binds native and producer
receipt identities, observes logical/allocation bytes separately, rejects links/reparse points
and conflicting I/O handles, and sets deletion disposition on the exact verified exclusive handle. It
never performs a second pathname-based unlink. Native failure/cancellation can be unknown after
mutation; metadata-only handles that leave deletion pending also produce unknown. No automatic
retry or reclaimed-capacity claim follows. Native tests:
`test/storage/windows-cache-file.test.ts`; other platform removal ports remain pending.
The same `recovery/actions.ts` review executor now offers host-only cleanup of at most eight
receipt-backed, fixed local Kokoro auditions aged at least seven days. Preview inspects every
selected target without deletion; separate one-use approval revalidates ownership, exclusive
leases and native proof. `storage/cache-cleanup-control.ts` flushes one exact private intent
before each native removal and retains unknown outcomes across restart. The catalogue service
owns the fixed-recipe allowlist and lifecycle; `recovery-cache-cleanup.tsx` presents review,
approval, cancellation and measured outcomes in Settings. `storage/service.ts` supplies a
post-fence capacity reading through the existing collector; observed improvement is never
attributed wholly to cleanup. Native input waits until its exact worker PID is flushed to the
intent. Startup and the host-only Check cleanup outcome control reconcile without deletion:
the original owner/control chain must be finished, or both recorded processes positively absent;
then current native root/file proof distinguishes intact, absent and changed targets. Unknown
handles retain their exact capabilities until confirmed close. Audit restoration refuses a
different intent. Legacy/unprovable unknown resolution remains unfinished. Tests: `test/storage/cache-cleanup*.test.ts`,
contracts `test/recovery-actions.test.ts`, client `test/recovery-cache-cleanup.test.tsx`.
Standing maintenance is off by default. The host-only setting binds one fixed cache root and
the existing seven-day/eight-file/2 GiB limits. `recovery-cache-maintenance.tsx` separates scope
review from enabling and keeps withdrawal available during active maintenance. The catalogue
owner retains that root's storage observation while producer receipts exist or maintenance is opted in; pressure on another volume
cannot trigger its cleanup. `recovery/actions.ts` uses the same active executor and current
Automatic recovery mode gate for background maintenance. Before preparation the private
control flushes a five-minute cooldown/attempt, retained across restart. Every file/input fence
rechecks the standing grant; withdrawal revokes it synchronously before a setting flush.
The same cleanup owner stops at measured headroom and records partial/unknown outcomes. A
control-file owner remains retained through pending writes and the whole automatic run, so a
replacement cannot overwrite it. Tests: `test/storage/cache-maintenance-host.test.ts`, extended
control/cleanup/action tests and client `test/recovery-cache-maintenance.test.tsx`. Broader cache
classes, cross-process qualification and the rest of the epic remain unfinished.
Storage warnings can link to this same fixed-preview review when fresh bounded receipt candidates
and the cache's measured volume/mapping match the warning. `diagnosticsSources` admits only
cleanup availability, pending state and seven closed observation fields; history retains only
the numeric reviewable count. The opaque `cleanupScope` Settings target binds producer root and
volume mapping, grants no deletion and is revalidated before preview, approval and file input.
`recovery-cache-cleanup.tsx` separates explicit review from approval and discards a late review
when its warning changes. Other volume remedies remain manual unless an existing owner supplies
a qualified action. Tests: contracts storage/diagnostics/recovery suites and the authenticated
native cleanup host, including changed-mapping refusal with original bytes retained.
Capacity invalidation/root changes revoke captured admission evidence across a reservation flush;
an already-saved intent remains uncertain until its owner settles it. Completed-only destinations
are excluded from direct-file admission, so a full old model volume does not block a different
volume that has room for the missing files.

Setup native ownership: `setup/process.ts` gates catalogue commands behind a private anchor;
`setup/process-job.ts` binds Windows trees to a reused non-breakaway job, queries active processes
and confirms termination. Ordinary POSIX helpers share the still-live anchor's private process
group. Commands remain shell-free, output bounded, and actual completion waits for helper exit.
`setup/node-deps.ts` injects the host child ledger. `setup/local-setup.ts` retains install/mutation
leases after unknown native cleanup, including legacy listing/removal/fallback paths, and refuses
later setup writes until owner cleanup confirms exit. Stop cannot discard their staging while
cleanup is unknown. Coordinator shutdown still stops other owners after setup failure and retains
minimum storage/recovery settlement until a later confirmed cleanup. Tests:
`test/setup/process.test.ts`, `host-process-cleanup.test.ts` and `local-setup.test.ts`.

`storage/setup-archive.ts` connects tree/tool archives to shared staging-volume admission.
The known download and declared expansion coexist in one reservation; a larger verified manifest
grows/rechecks it before native extraction. `setup/archive-manifest.ts` reads numeric-owner
GNU/BSD listings through the owned executor, bounding entries, bytes, lines and duration without
retaining member names. A complete archive stays under its durable UUID checkpoint until confirmed
extraction and successful marker verification, permitting explicit Resume without another HTTP
request. Same-volume rename/carry creates no second payload copy. Unknown native cleanup retains
the disk/install lease. Missing expansion facts hold honestly; runtime-owned pulls, legacy native
installers and other write owners remain outstanding. `StorageMonitor` also revokes admissions when
accepted native observations discover remounts, unavailable facts or less capacity during a save.
Captured roots are validated after collection and again after flush, so a fresh requested reading
can establish new authority while an observation change cannot restore an older grant.

Ming retained cleanup: `local-ai/gpu.ts` observes the exact failed batch lease and captures a
generation-bound confirmation; `setup/process.ts` latches original cleanup authority only after
native binding and the child-ledger flush. `local-ai/ming.ts` exposes that authority after the
batch settles. Coordinator publishes a closed `recoveryPolicy.mingCleanup` observation, and
contracts `ming-recovery.ts` derives the proactive finding without probing a process or guessing
inference health. `recovery/actions.ts` uses its existing single executor for separate review and
approval of original cleanup. `recovery-ming-cleanup.tsx` presents impact and never resubmits a
reading. Positive confirmation clears only the matching incident; missing state does not.
Chronological outcomes contain hashed presentation IDs, with no executable scope/PID/path.
Tests: `test/recovery/ming-{cleanup,host}.test.ts`, native runner/Ming tests and corresponding
contracts/client suites. Cross-restart correlation of the ephemeral hold remains unqualified;
the original child ledger keeps its existing startup cleanup authority.

Setup file repair uses the host-issued `SetupRepairReview` and shared client
`components/setup-repair-control.tsx`. `setup/repair-review.ts` binds the selected component
and destination, records bounded flushed intent, and retains interrupted repairs for explicit
review after restart. `LocalSetupService` revalidates under the existing runtime/file owner.
The visual acceptance handover for epic #2194 is [here](visual-handoff-2194.md).

Storage root churn (issue 2239): `storage/monitor.ts` retains in-flight readings for unchanged
destinations; `storage/windows-volume.ts` keeps their registration identities across sibling
acquisition/release and measures newly registered roots in the next batch. Removed/replaced
roots cannot publish an old result. Storage monitor/native-port and job-artifact tests cover
slow reads, concurrent submission destinations and sibling result accounting.
Reservation flushes bind their registration check to the roots they measured; unrelated root
churn cannot turn them uncertain. Capacity invalidation still revokes pending grants.

Operation storage holds (#2240): `contracts/src/job-summary.ts` carries bounded reason/role
evidence; coordinator `storage/reservations.ts` and `storage/job-artifacts.ts` supply it, and
`queue/dispatcher.ts` retains it in reconnect snapshots without journal authority. Client
`components/job-storage-wait.tsx` renders the same observation in Activity and Studio storage.
`productions/arke-player-export.ts` refuses known external edits before media preparation,
while its final consistency gate remains authoritative. Design turn 259 records the UI scope.

## Completed generation result storage

Contracts `job.ts` carries the optional pre-submission `resultReceiptId`. Queue
`artifact-files.ts` owns bounded, hash-verified private completed-response receipts, cancellation
and enumerated post-filing retirement. `dispatcher.ts` preserves accepted bytes across local
storage holds and restores the exact result/usage/cost before considering provider recovery.
Confirmed inline completion or terminal success plus complete retrieval releases the inference
reservation before storage-only retries. The next GPU owner still performs normal engine
handover; result buffers, file reservations and job/ledger settlement remain independently owned.
Verified legacy inline receipts retain their old identity across repeated held restarts.
Partial publication verifies/reuses matching destination files as well as staging prefixes;
already-published bytes need no second payload reservation or copy.
`storage/job-artifacts.ts` joins known remaining file writes to shared volume reservations and
reconciles only its known idle host-file leases, preserving live or unfamiliar owners. The
production coordinator injects that port and the existing world's ownership recheck. No shell,
native-worker release, provider replay or generic cleanup authority is added. Queue and storage
regressions cover disk faults, prefixes, separate volumes, cancellation, restart, rejected journal
appends and billing. See [filesystem operations](../filesystem-operations.md#jobs-takes-reviews-and-exports)
for paths, limits and the remaining generation/scratch/admission boundary.

## System status overview

Approved System design (master turn 241, originally reviewed as 240): contracts
`src/system-resources.ts` owns readings, freshness and conservative
per-volume grouping. Coordinator `src/system-resources.ts` owns bounded/coalesced observations;
`application/studio-host.ts` composes OS collection. Desktop `src/system-resources.ts` uses the
existing owned native-command executor for fixed GPU counters, retained by StartupRuntimeOwners.
Client `components/system-panel.tsx`/CSS and `lib/system-panel.ts` own the rounded overview;
`components/chrome.tsx` replaces only the proposal shortcut. Readings fold through the existing
authenticated event/snapshot path, without becoming journal or support-export data. The existing
Diagnostics route receives a finding reference for warning focus. See [system status](system-status.md)
for collection limits, ownership, unavailable data and validation.

Advanced recovery preferences live in contracts `recovery-policy.ts` and
`artifact-result-limits.ts`, persisted by coordinator `recovery/control.ts` through host-only,
human-only `recovery-set-advanced`. Client `components/recovery-advanced.tsx` renders the closed
Advanced section and retains optional cache maintenance there. Queue preflight reads the saved
preference; FAL, ComfyUI and Higgsfield capture shared limits and timeout once per retrieval,
including the desktop transport's overall deadline. `ArtifactResultFiles`
reads existing receipts against support ceilings, preserving accepted results after a lower
admission preference. A saved changed transfer policy retries only the queue's witnessed remote
result holds, sequentially through `retryHeldArtifactTransfers`, without dispatch or poll replay.
See [recovery preferences](recovery-settings.md); focused tests are named `recovery-advanced`,
`recovery/advanced`, `artifact-transfer-preferences`, `queue/artifact-preferences` and the existing
submission/result-storage suites.

Recovery user-journey qualification uses `scripts/qualify-recovery-ui.mjs`: the actual built
client, production coordinator composition, authenticated transport and isolated persistent
settings/history over controlled runtime/capacity faults. It is not an alternate product host
or runtime installer. Read [the acceptance record](recovery-acceptance.md) for its boundaries.
`recovery/refresh-health.test.ts` covers metadata-only Ollama refresh during creative GPU work;
`settings-providers.tsx` presents runtime state independently of model availability.
Studio's closed private interruption vocabulary and user guidance live in contracts
`studio-assistant.ts`; the conversation service preserves the reason through restart and
acknowledgement without retaining raw errors or replaying the turn. Diagnostics uses independently
wrapping evidence/manual guidance and collapsed consequence disclosures. Native supervisor forced
termination falls back to its captured child handle when a returned tree-kill command leaves it
alive; `stopAndConfirm` still requires child/descendant exit. Focused regressions live in
`studio-assistant/service.test.ts`, `supervisor.test.ts` and the corresponding client suites.
Native fixed-preview operations in `storage/windows-cache-file.ts` separate the thirty-second
lifetime-binding/durable-admission allowance from fourteen seconds of native execution, inside
a forty-four-second overall limit. Input is withheld until the original worker grant. The native
cache tests derive their scenario deadlines from that operation budget and include delayed-grant
and original-intent checks; no identity, approval or original-owner requirement is relaxed.

## Local engines and setup

For turns 304d–e (SPEC-016 R-30), coordinator `setup/onboarding-writer.ts` observes accepted
local writing requests across navigation and restart. `app-settings.ts` serializes acceptance,
the one-time claim and the final writer choice. Setup, Ollama and harness discovery notify
the observer. The GPU lease and coordinator shutdown signal bound the check. The client
explicitly accepts verification of an already installed local writer at review.
See `test/setup/onboarding-writer.test.ts` and `test/ollama-engine.test.ts` in the coordinator.

Managed local engines: coordinator `local-ai/ollama.ts` owns portable Ollama and explicit URL
overrides; `setup/catalogue.ts` / `setup/local-setup.ts` own pinned archives and architecture/
version receipts. `harness/v2-launch.ts` writes only the selected Ollama endpoint into the
owned OpenCode profile. `local-ai/gpu.ts` serializes writing, ComfyUI and Ming; `local-ai/ming.ts`
uses the existing gated `setup/process.ts` native executor for Python batches and ordinary
helper exit. Its cancellation retains native ownership; `LocalGpu.confirmMingCleanup` retains
the exact failed-cleanup lease and releases it only after later confirmation, without replay.
`ming-speech.ts` gives the original native owner a batch-specific input/scratch lease. Later
confirmed cleanup removes those temporary copies only after host reads/writes also settle;
a cancelled GPU waiter does not borrow another batch's process state. Failed settlement retains
the callback for retry, and native disposal drains the original run and log writes.
`storage/ming-batches.ts` joins input/expansion/audio and monitored private-cache growth to shared
per-volume admission. The pinned asset lock supplies expansion/entry bounds checked by the
worker before writes. `local-ai/ming-owner.ts` reconciles only an exited original host plus its
exact global Windows job; `setup/process-job.ts` exposes read-only inspection without creating
or terminating a missing job. Unknown original writes retain uncertain reservations, and no
restart scan/deletion of old scratch or creative files is authorized. Native cache growth and
abandoned metadata reads retain original ownership through cancellation. Tests: `ming-owner`,
`storage/ming-batches`, `ming-speech`, `ming-process` and `setup/process`.
Batch generation is exposed through Coordinator's host-only
`generateMingBatch`. Desktop/dev/`node-studio-host.ts` compose these services; desktop
`startup-runtime-owners.ts` retains them across initialization failure until transfer to
Coordinator. `harness/runtime-change.ts` fences endpoint changes against cloud/local turns.
Node hosts compose ComfyUI through `comfyui/node-engine.ts`; its scoped HTTP transport,
digest cache and weight catalogue live beside the engine and are also reused by desktop.
OpenCode has only the pinned v2 adapter; discovery refuses v1 and other unqualified releases.
Contracts `ollama.ts`, wire status
folds and client `screens/engine-panes.tsx` expose runtime ownership. Tests: coordinator
`ollama-engine`, `ming-process`, `local-gpu`, `supervisor`, `v2-launch` and `setup/comfyui-setup`;
client `engine-panes`; contracts `ollama`; providers `clients`. See
[managed runtime policy and delivery boundary](managed-local-runtimes.md).

Ming's optional 0.5B and experimental 7.9B readers are declared in contracts `ming.ts` and providers
`ming-models.ts` / `clients/ming.ts`. Coordinator `local-ai/ming-catalogue.ts` / `ming-assets.json`
declare the complete setup closure; `ming-speech.ts` verifies it, chunks narration and owns private
inputs; `ming-worker.py` plans the full verified archive set before extraction and executes the
locked offline source with private dependency overlays. Extracted streams must match their
declared size; the existing audio byte/duration budget is checked before the WAV writer.
`voice/service.ts` offers saved library voices with consent and a reference transcript; `voice/library.ts`
and `local-ai/ming-reference.ts` bind clip bytes and words to queued/cache identity. Dispatcher
rechecks that identity before submit. Client `clone-voice-dialog.tsx` collects the reference words;
`local-models.tsx` selects the dependency leaf for complete installation. Desktop packages the worker
outside asar; Node engine builds copy it beside the bundle. Tests: coordinator `ming-speech`,
`voice/ming`, `queue/dispatcher`; providers `ming`; client `clone-voice`, `local-models`; desktop
`packaged-runtimes`; root `scripts/test-ming-worker.py`. See [setup and delivery limits](managed-local-runtimes.md#ming-qualification-and-delivery-boundary).
The standalone audition remains `scripts/probe-ming-tts.py`, with input/environment checks in
`scripts/test-probe-ming-tts.py`; see [audition evidence](ming-tts-audition.md). Voxa is unchanged.

On a new local profile, `screens/launch.tsx` renders `screens/first-run-welcome.tsx`
(turns 304a and 304f, SPEC-016 R-30). A workspace-only `check-onboarding` previews the
folder without running optional discovery. Start creating uses the existing Lightweight
finish command and waits for the confirmed plan. Folder changes use the desktop chooser.
Remote sessions, interrupted builds and saved setup journeys retain their launch routes.

Contracts `setup.ts` and Coordinator project installation/health into `setup.localAi`, seeded
before detection and refreshed by both engine subscriptions. This full-stack status no longer
gates manual app entry (approved turns 242–244, SPEC-016 R-21–R-28). `contracts/src/onboarding.ts`
owns the saved journey and readiness decisions; client `screens/onboarding.tsx` implements the
three paths at `/setup`. Guided review offers independent writing, speech and media choices (turn 304d, SPEC-016 R-30).
Review and Settings use `remainingDownloadMb` from `contracts/src/setup.ts` for shared and partial files.
Only explicit installation queues downloads. Skip drops missing tools and retains existing services.
`components/environment-warnings.tsx` carries environment problems on setup and empty Home. The old `/first-run` redirects through `/starting` (approved turn 280, #2790). Coordinator `setup/onboarding.ts` checks workspace writability. Existing
settings, discovery, vendor sign-in and setup services persist and execute choices. Desktop
`workspace-location.ts` remembers a library selection without moving worlds or copying credentials;
main/preload restart after confirmed shutdown. `world/import-world.ts` checks a chosen closed world
before the existing copy/identity-publication path imports it. Setup's catalogue offers
missing runtimes and voice/dictation files until selected; `screens/launch.tsx` allows background
continuation after the core connects. Downloads reports selected transfers; queued runtime work
can be skipped while active native owners retain Pause/Stop. Tests: contracts `local-ai-setup`,
coordinator `setup/local-setup` and `setup/local-ai-readiness`, client `launch-lifecycle`/
`downloads`, plus `setup/onboarding`, `setup/onboarding-wire`, `world/import-world`,
desktop `workspace-location` and client `onboarding`.

The empty local library in `screens/shell.tsx` uses `screens/first-world.tsx` for turn 304b
(SPEC-016 R-30). An inline name uses the existing `create-world` form handoff and its reserved
world ID. Reconnect loads that draft and waits for matching confirmation. Add story details
passes the name into the full creator without sending it. See client `test/first-world.test.tsx`
and the coordinator's `test/setup/onboarding-wire.test.ts` for offline recovery.

Turn 305f contextual AI entry (#3970) belongs to `screens/tool-context.ts`,
`screens/tool-setup-button.tsx` and the lazy `screens/tool-setup.tsx` sheet. The Bible,
missing character portrait, and supported production kinds use the same session-level quiet
entry; the Bible stages reviewed writing requests in the existing World Chat composer, never
sends them. `tool-context.ts` joins product readiness and provider/model checks; a bare engine
is not a ready recipe. Setup retains the editor and restores its actual selection, offers relevant
local and provider choices, and routes Advanced Setup through the existing Settings overlay.
`SetupComponent.licence` is projected from the canonical coordinator catalogue and included in
optional-tool review freshness. Missing licence data is labelled explicitly rather than invented.
Tests: client `tool-progress`, coordinator `setup/onboarding`, `setup/onboarding-wire`,
`setup/local-setup`. Real clean Windows and external newcomer qualification remain #2208.

## Studio operational session boundary

Studio assistant session boundary (SPEC-061 R-21–R-23): contracts `roster.ts` declares
`studio-assistant` and `diagnostic-specialist` as operational roles; `confinement.ts` denies
filesystem/world/web/native delegation tools independently of editable briefs/research settings.
Coordinator `harness/session-files.ts` applies an operational configuration allowlist after
world/Settings enrichment, pins that same role at creation and strips world/author memory,
query URLs, skills and other-role overrides before adapter preparation/file writes.
`agent-session.ts` carries background inference priority through `harness/local-gpu.ts` into
`local-ai/gpu.ts`: normal creative/recovery waiters precede background explanations, without
preempting any admitted owner. Tests cover actual OpenCode v2/Claude/Codex gates, role pinning,
configuration isolation, normal FIFO/background ordering and cancellation. These are session
prerequisites; production route/spend integration, the reviewed repair registry and turn-239
dialog/visual acceptance remain unfinished.

The Studio core lives in coordinator `studio-assistant/`: `service.ts` owns one
private model eligibility check before admitting a turn; `models.ts` restricts its picker to
the host's currently owned destinations. Unsupported routes retain the unsent draft and expose
managed-local setup guidance. The client remembers only the explicit model reference on the device.
`service.ts` also owns one
on-demand conversation turn, flushed phase intents, a closed diagnostic delegation and editable
handoff data. `evidence.ts` selects bounded enumerated operational facts without world content,
free-text causes, provider IDs, paths or raw logs. `store.ts` keeps a separate bounded private
conversation file, preserving corrupt/full history and interrupted outcomes without replay.
`runner.ts` pins an explicit live model and operational role, requires a host-proved destination,
and retains unknown native work until actual owner settlement. Nonlocal calls need one-use
approval of each application-controlled payload and destination. `contracts/studio-assistant.ts`
defines the closed schemas and limits. Private transcripts/sharing payloads must never enter the
common app snapshot, broadcast events, world journal or support export. These modules are tested
together with the actual session/GPU wrappers. `host.ts` lazily composes the private conversation
owner on the first authenticated Studio command, using `R/studio-assistant/conversations.json`.
Production model-route/spend authorization, remaining UI controls, reviewed actions and matched
visual acceptance remain required before claiming the Studio assistant is delivered.

Private native sessions: `contracts/adapter.ts` defines a host-only private visibility request
and a one-use `SessionRef.privateEvents` capability bound to that session. The Studio runner
requires the adapter's explicit isolation guarantee and returned observer; it never falls back
to the shared stream. OpenCode v2 accepts only prepared operational roles, excludes their
events and session trace facts (including backend errors that echo content), and rejects any
unexpected private tool permission internally. Grants cannot override that rejection. The GPU
wrapper also excludes private session activity from its common stream. Ordinary authoring
events/traces keep their existing path. Other adapters have not yet qualified private sessions;
native route/spend, actual backing-inference cleanup qualification and complete payload bounds
remain gates.

OpenCode `src/v2/config.ts` gives operational sessions a closed native policy: wildcard tool
permission denial, no tool/integration catalogue, a literal selected-provider policy and disabled
title/summary/compaction/warming helpers. Ordinary authoring configuration keeps its existing
path. Adapter `test/v2-operational-config.test.ts` checks policy construction; opt-in
`test/v2-operational-protocol.test.ts` runs the pinned executable with a credential-free profile
and scripted local provider, proving native unknown/read denials, zero advertised tool schemas
and exactly one request per successful scripted operational turn. This is not a failure-retry,
destination/locality or spend guarantee.

`SessionRef.privateDestination` is a host-only scoped route capability preserved through
prepared-session composition. V2 `private-destination.ts` verifies the native session's pinned
model/variant/role/directory and its exact scoped catalogue row, then bounds/read-checks the
measured native Ollama route's model metadata with matching authentication. Unknown transports,
extra proxy/header options, redirects, missing/ambiguous scope and unproved metadata refuse.
Cloud forwarding stays nonlocal; URLs/credentials remain behind an opaque route digest. Reading
the capability pins its first proof. Native dispatch rechecks the route before its final fence,
including changes during metadata I/O; failed or cancelled proof cannot authorize a prompt.
Adapter `test/v2-private-destination.test.ts` and the exact-binary operational fixture qualify
this boundary. Qualified adapters advertise `privateDestinations` and must supply both the
session capability and native dispatch fence; GPU/runtime wrappers refuse a missing native
fence rather than fabricating it through their ordinary fallback. The Studio runner combines
the native proof with a trusted host attestation before approval. Either nonlocal verdict
requires cloud consent, and the disclosure digest binds both identities. Coordinator
`test/studio-assistant/native-route.test.ts` covers the production wrapper composition;
opt-in `pinned-native.test.ts` drives the actual launcher/runner through a zero-tool native
completion and scripted provider failures. Unguarded 2.0.26 retried two HTTP 503/429 responses:
one Arke dispatch/approval produced three identical provider requests before success. A terminal
HTTP 400 remains unknown to inference ownership and is never replayed by the application;
its failed native assistant row on the prompt protocol still has `time.completed`. The unsealed
comparison protocol's private completion reader
therefore requires the newest assistant's error-free `finish: "stop"`; missing/unknown finish,
truncation, tool requests and cached error rows cannot publish a reply. It cannot search behind
a newer unfinished assistant to reveal an older reply after reconnect. These checks preserve
ordinary authoring's existing completion path. The production host attestation port still
defaults to refusal. Full payload, spend, native retention/cleanup and production authorization
remain unfinished gates.

V2 `private-control.ts` supplies fixed, dependency-free application code through the existing
session-file writer, with a literal integration allow for only that session's control directory.
Its native retry hook refuses internal retries. Scoped plugin activation/source is checked before
private dispatch and on both sides of destination metadata I/O; missing/failed/wrong/extra controls
refuse. Initial empty location activation is polled only within the existing bounded verification.
The pinned fixture now verifies one model request for success, HTTP 503/429/400 and a dropped socket,
with unknown work still retaining GPU/runtime ownership. This qualifies that pinned native Ollama
path; it does not prove arbitrary SDKs, host-file tamper resistance or physical model cleanup.
`sessionFiles` receives its resolved directory from coordinator `harness/session-files.ts` while
filesystem writes remain host-owned. `harness/private-files.ts` retires only captured preparation
bytes after native retirement, protects successor generations/links/changed or unrelated files,
and keeps failed known-file cleanup reachable for reconciliation without inference replay.

Qualified Studio invocation also requires `HarnessAdapter.privatePayloads` and `privateTransient`. The runner captures
immutable request values, constructs the exact roster system instructions and a 4,096-token
answer cap, and supplies `CreateSessionInput.privateRequest` through the host file writer.
V2 binds that manifest's digest to native control activation and verifies its options at setup.
Its HTTP hook consumes/bounds the original native request before replacing it with the reviewed
system/user messages and closed generation fields. Ambient native environment/instructions,
tools and internal session headers cannot expand that provider body. A changed prompt, manifest,
model or unexpected second transmission refuses. The private cloud approval includes the full
system instructions and answer cap in its existing contents review. Nondefault native effort
payloads remain unqualified and refuse rather than silently changing their semantics.
Pinned fixtures compare the complete received body to approval and reject changed manifests
before approval/network; an injected HTTP-hook refusal proves zero provider calls while keeping
the native owner unknown. Native transport still adds tracing headers after this hook; the
qualified managed bridge below strips them and verifies the original local-only route.
This native control alone does not qualify arbitrary provider persistence or paid spend.

`SessionRef.privateRetire` retires only its exact ephemeral native session, never canonical
Studio/World history. V2 captures the original server/authentication before creation and refuses
unknown submitted work, changed generations and mismatched role/model/variant/directory.
Success requires both session and message reads to return native absence; failed/unknown
retirement stays reachable. Late fetch/dispatch callbacks and untracked SSE frames cannot
repopulate private caches, publish private replies or expose retired facts through traces.
Bounded tombstones prevent identity reuse: at most 8,192 private admissions per adapter,
including failed creation, before host reconciliation is required. Ordinary creation keeps its
existing path. The runner waits for bounded retirement on success; failure retains one private
owner/config and blocks new Studio inference while the confirmed GPU/runtime lease is free.
Host-only `reconcileRetirement` retries known-complete/unsent retirement without regenerating
an answer. Native protocol/service fixtures verify canonical history/creative bytes survive.
This qualifies logical native API retirement, not secure erasure of database/WAL/log bytes,
restart reconciliation or full financial-record retention; this logical retirement alone
cannot qualify a production provider route.

Native qualification now measures the retained copy: retired prompt-path markers remain in
SQLite WAL, while direct `/generate` leaves message history unchanged. The separately identified
`privateControlFiles(request, "generate")` control seals the reviewed body, denies retries and
reconstructs only a complete zero-tool response after bounded UTF-8/SSE/finish validation.
Its activation proof cannot borrow a primary control. Adapter `test/v2-transient-control.test.ts`
executes the emitted source; coordinator `test/studio-assistant/transient-native.test.ts` checks
eleven direct native scenarios and bounded entire-profile scans before/after owned native exit,
with retained prompt-path markers as the detector's positive control. Native `/generate` alone
returns truncated output as HTTP success. Sealed private dispatch now uses the guarded API,
rechecks control after its bounded result, and never consults cached messages or native SSE
text/completion/usage. Stop suppresses publication while an independent API observer may still
confirm the exact original owner. Its five-minute deadline (host override up to fifteen minutes),
HTTP/shape/text refusal, runtime exit or interruption acknowledgement cannot release unknown
inference. Adapter `v2-private-transient.test.ts` and coordinator `native-owner.test.ts` cover
those boundaries; pinned runner fixtures include acknowledged Stop, late completion and complete
bounded profile scans through owned exit. Ordinary writing and unsealed comparison ports keep
the prompt protocol. Production host route attestation still defaults to refusal.
Native's HTTP bridge buffers upstream bytes before the response hook, so its allocation remains
a separate qualification gap; the hook's admission limit does not bound that allocation.

`adapter-opencode/src/sse.ts` bounds each native frame at 64 MiB, above the current 20 MB
encoded image budget, and cancels its reader on refusal/abort without echoing frame data.
V2 checks private decoded UTF-8 response bytes before normalization (including split surrogate
pairs), coalesces pending deltas, caps private queues/control requests at 64, bounds metadata
and opaque IDs, and redacts native error/end text. Private prompt receipts, completion JSON
and permission reconciliation have finite body bounds. An absent/oversized/failed private
retrieval cannot promote partial stream text into a reply. Positive native execution success
settles unsealed comparison-protocol inference independently of reply retrieval; a size/error
refusal alone does not. Sealed transient requests exclude that native SSE authority entirely.
Unscoped native session errors and raw stream exception text never enter shared observations.
Private unsupported/malformed events also stay out of the common dead-letter buffer. After
an observed private error or Stop, cached assistant rows on reconnect cannot settle its unknown
inference; a late positive native execution event may still retire the exact original owner.
Adapter `test/sse.test.ts`/`test/v2-private-payload.test.ts` plus the coordinator native-route
composition cover these refusal/ownership boundaries. Real managed-payload, profile, application
and restart evidence is described below; arbitrary native profiles and paid spend remain
unqualified by these isolated cases.

Private inference ownership uses `SessionRef.privateTurnSettled`: native v2 completion or the
exact host-only `privateOwnerStopped` cleanup capability can settle one turn. A send error,
Stop acknowledgement, writing-child exit or adapter disposal cannot. Private sessions admit
only one prompt. The GPU and runtime-change wrappers keep the admitted lease/fence after an
unknown send and release it only after native proof plus send settlement; an error before
dispatch cancels that queued waiter. `session-files.ts` preserves opaque capability receivers
and promise identity through prepared-session composition. The runner retains its private
config until settlement, fences old-session interrupts against replacement generations and
does not publish a late reply. Its optional busy subscription updates the private service so
an interrupted request can be explicitly acknowledged without polling or replay. Closing
admission removes that observer. The cleanup capability is ephemeral native authority, not
a model, renderer, persisted-plan or wire command. Actual reviewed cleanup plans, route/spend
composition and physical runtime/platform qualification remain unfinished.

Guarded Studio sends use `HarnessAdapter.sendMessageWithFence`: the GPU and runtime-change
wrappers propagate a synchronous final owner/route check through admission waits. A cancelled
GPU waiter that never reaches that check is known not-dispatched and can retire; a submitted
unknown outcome remains held. OpenCode v2 increments `lifecycleRevision` on host-confirmed runtime
exit/disposal; Studio refuses adapters without a verified revision instead of equating missing
tokens. These host-only callbacks carry no renderer/model repair authority.

Private Studio transport: `contracts/studio-assistant.ts` defines closed correlated commands
and replies; `frames.ts` adds a requester-only frame on the existing per-connection sequence.
Coordinator `transport.ts` supplies an authenticated `TransportRequester` callback, captured for
one socket and revoked on refusal/close/error/stop. It sends after the initial snapshot and
never broadcasts private replies. Client `store.ts` dispatches these frames to explicit private
subscribers without folding them into app/world state. The remote gateway and world action
registry refuse the command. Coordinator routes it through `studio-assistant/host.ts`, separately
from common world commands, and stops its admission before draining ordinary handlers. The
controller bounds pending asynchronous work (eight total, two per socket) and observation waits;
uncertain operations retain admission until actual settlement. Cancel/sharing/unwatch controls
remain available. A 64-ID volatile duplicate window is not a durable execution ledger.
The private `dictate` action uses the existing `VoiceService.transcribe`/Voxa lifecycle seam,
with one in-flight request, a 6 MB input cap, 45-second observation bound and 8,000-character
result cap. It returns only to the captured requester, without shared `dictation.result` events
or history writes. Stop/disconnect/shutdown revoke delivery; uncertain transcription remains
single-flight until its promise settles. No model, cloud fallback or voice service is installed
by this action. The local service retains its existing inference/recovery fences.
Default model invocation refuses absent host-proved routes; native route/spend composition,
reviewed repairs and full turn-239 interaction/visual acceptance remain unfinished.
Private snapshots have a 2.5 MiB aggregate UTF-8 bound (the 2 MiB conversation plus one
disclosure/unsaved reply); individual field limits do not multiply into an oversized frame.
The reply callback's boolean acknowledges handoff to the bounded writer, not peer receipt or
successful execution.

Studio dialog: client `components/studio-assistant.tsx` mounts inside `GlobalChatProvider`
with its own `studio-assistant-context.tsx` owner. `lib/studio-assistant.ts` retains private
per-thread drafts/model choices, correlates results and restores only a watch on reconnect;
unconfirmed mutations are never replayed. The top-right titlebar Chat button opens Studio.
A separate page-scoped Arke control uses the current native Sparkle icon to reopen the registered
World/Builder/shot conversation, preserving its captured scope and draft. Its legacy
`data-global-chat-trigger` selector continues to mean the contextual entry; Studio has its own
selector. Native touch sizing prevents the contextual control shrinking beside a long title.
Existing World/Builder page entries keep their contextual controller and layout. The new dialog uses
the native PageSheet, composer, ModelChip, reply renderer and icons; its CSS affects only Studio,
including modal behavior below 1100px, 44px phone/coarse-pointer controls, an explicit composer
scope and keyboard inset. Entry requests composer focus once; a later busy/unlock cycle does not
steal focus from another control. History is private, cloud consent is scoped
to one disclosure, and `GlobalChatController.stageDraft` carries only the editable request to
a named World/Builder destination. Replacement consent matches the exact existing draft;
later typing requires fresh review. Staging creates/sends no coordinator conversation command.
`components/studio-storage.tsx` shows the latest host measurements beside the latest storage
diagnosis, using the same volume grouping and pressure findings as System/Diagnostics. Saved
diagnostic evidence stays historical; disconnected/stale readings are labelled, future readings
are withheld and missing capacity is unknown. No operation deficit or fit is inferred from free
space. The existing scoped cleanup control retains separate review/approval. Tests:
`test/studio-storage.test.tsx`, `studio-assistant-view.test.tsx`, `recovery-cache-cleanup.test.tsx`.

Studio effort selection uses the existing `ModelChip` and a conversation/model-bound draft choice
in `lib/studio-assistant.ts`. Contracts `privateSessionVariants` filters catalogue choices to the
private request grammar. The coordinator runner validates the current model before preparation;
service delegation keeps the choice only for the same model. The request manifest, managed writer
and provider payload bind that value. Studio labels Default and Off explicitly without changing
World/Builder labels. Runner/service, private-control, managed-writer and Studio UI tests cover
this path; the optional pinned native bridge test covers explicit default and unsupported refusal.
`components/studio-dictation.tsx` reuses `ComposerMicControl` with separately owned capture:
explicit start/stop, one-minute/6 MB limits, cancelled pending microphone permission and
discard-on-close/disconnect. `StudioConversationClient.dictationTarget` captures the original
thread/new-draft key; newer typing is preserved and no transcript is automatically submitted.
Studio reply playback now uses `studio-read-replies.ts` and the existing single app player. The
private host resolves saved Arke reply IDs, normalizes/splits bounded text, and returns one WAV
part only to its requester. `voice/service.ts` shares the existing synthesis lane with no world
cache or cloud fallback. Voice client private reads pin literal loopback, forbid redirects and
bound streamed bytes/fragments before assembly. Cancelled body cleanup retains its original
inference/lane owner until actual consumer settlement. Subsequent parts bind source digest and
chosen local narrator; changing scope/voice, closing, history navigation or disconnect stops the
read without replay. Restored/offscreen history is never read automatically. Tests:
`test/studio-assistant/speech{,-host}.test.ts`, `test/voice/private-speech.test.ts`, voice/client
private-speech and Studio read-reply suites. Actual model/physical cleanup qualification remains
separate; selected cloud or world-bound voices are unavailable for this private local path.
Studio text documents use contracts `StudioTextAttachmentsSchema` and `studioRequestFits`,
client `lib/studio-documents.ts` and the shared Composer's existing attach/drop/paste/removal
controls. A bounded selected UTF-8 slice becomes unsent per-thread workspace; close/reconnect
invalidates a pending read and no replacement starts until actual settlement. Explicit Send
captures document bytes into the private Studio user message and the main assistant's prompt.
Cloud review seals their full contents; the diagnostic specialist still receives only closed
operational evidence. No path/import/world filing or new native tool authority is granted.
Private history preserves sent documents across restart within the existing aggregate store cap.
Images/audio and extracted PDF/Office attachments remain unimplemented and explicitly refused.
The default native inference route still refuses absent host proof. Remaining media attachments,
effort selection, reviewed repair/cleanup cards and actual matched turn-239 rendering remain pending.
Optional native Studio transport uses `studio-assistant/provider-bridge.ts`: one exact reviewed
body, private authenticated loopback listener, bounded response collection before native
buffering and stripped native metadata. `runner.ts` binds the opaque identity into disclosure
and owns the route through native, HTTP and exact private-file retirement. Contracts
`PrivateSessionTransport` carries only its ephemeral URL/capability through existing native
configuration; it is absent from model input, ordinary sessions and wire commands.
`PrivateSessionWriter` separately carries host-only original native API closures, never config.

`studio-assistant/managed-provider-bridge.ts` composes the existing managed Ollama owner with
`local-ai/managed-ollama-transport.ts`. `ollama.ts` captures only its current managed selection,
excluding explicit existing installs, installation and shutdown. `supervisor.ts` supplies an
immutable original-child capability, revoked by unhealthy status/Stop/exit/replacement.
`local-ai/windows-connection-origin.ts` verifies the established reverse TCP tuple and image
path against that original live process before HTTP bytes. `local-ai/verified-loopback-http.ts`
owns the exact paused socket, proof, bounded request/response and actual close; it never pools,
redirects, reconnects or retries. Other platforms refuse native proof pending qualification.
`harness/managed-writer-transport.ts` adds a closed original-auth API policy for one private
directory/role/session/request and one generation. `harness/v2-launch.ts` supplies it only for
the current bundled Windows writer. Its asynchronous factory also checks executable content
against `harness/private-writer-pin.json` before granting the capability. The pin is embedded
with Arke, not read from a self-reported runtime manifest. `harness/executable-content.ts`
streams one bounded descriptor, checks file identity/metadata and canonical path around the
read, and refuses changed bytes, owner, cancellation or aliases. Original pending I/O drains
before the task returns. This is byte qualification, not an atomic loader-image/hostile-filesystem
fence. Packaging checks the same executable/archive/version pin before probing/staging it.
Failed native creation retains original files until HTTP drains.
`local-ai/runtime-content.ts` verifies the fixed Ollama executable/library tree from the
archive-derived `ollama-private-pin-x64.json` before a managed private provider opens sockets.
It bounds directory iteration and streamed file reads, refuses missing/extra/linked code and
rechecks all earlier files before qualifying. File evidence is cached only for the captured
process generation; subsequent requests check metadata/identity and the complete fixed tree.
`OllamaEngineService.qualifyManagedOrigin` couples this to existing selection/install/shutdown
fences. The bridge retains pending qualification through Stop and cannot publish a late route.
Only host fixtures can inject a synthetic content pin; normal settings/wire state cannot.
Managed startup allows sixty seconds for cold GPU discovery while retaining exact version health.
Managed Ollama launches with `OLLAMA_NO_CLOUD=1`, including its ordinary local routes. After
content qualification, the private bridge reads bounded `/api/status` over an original verified
socket and requires cloud disabled by the environment (`env` or `both`), before preparing
metadata or exposing a private URL. Enabled, config-only, missing and malformed evidence
refuses admission. The route identity includes this policy; explicit existing services keep
their own configuration and cannot acquire the managed capability.

The pinned native metadata deadline is one second. Managed startup verifies two unwritten
one-use sockets before exposing the URL; initial metadata can consume each once, with final
child/service/socket checks. They expire after thirty seconds within the eight-socket cap.
Responses are fresh; later metadata uses a new verified socket, never cached data or HTTP reuse.

Stop seals new writer/provider writes and retains the bound refusing listener while work is
uncertain. Already-sent bounded completion may drain. Native retirement precedes writer HTTP
drain, final listener release and exact file retirement. Known retirement survives later
cleanup retries. The existing host-only `SessionRef.privateOwnerStopped` confirmation of BOTH
original native owners retires only captured local session/cache state, even after exit/disposal,
without querying a dead/replacement endpoint. A pending creation retains this confirmation and
its files until its original host work settles. Writer exit or HTTP Stop alone is insufficient.
`supervisor.ts` now keeps a host-only cleanup witness for each captured process generation;
only successful native `stopAndConfirm()` qualifies it, independently of current readiness.
The original writer and managed provider expose their own captured witnesses. A private
transport may bind their conjunction into its runner entry; reconciliation snapshots that
method and retains unknown/incomplete proof. Production coordinator shutdown calls retirement
reconciliation after supervised writer and managed provider cleanup. A retirement failure joins
the existing cleanup error report after durable world closure, rather than skipping that closure.
This wires shutdown housekeeping independently of destination/model admission.

Actual bundled Windows fixtures qualify normal completion, upstream overflow, verified writer/
provider composition and Stop with a held synthetic provider. They retain address/GPU planning
ownership after writer exit, then verify release and exact file retirement after original
provider process cleanup. These are finite protocol/process tests, not live GPU/model evidence.
Real local-model and normal-host qualification is described below. These synthetic cases do
not qualify arbitrary models/profiles or replace remaining full application/fault/platform
acceptance and actual matched turn-239 visuals. The bridge adds no model process or agent loop.

`harness/v2-launch.ts` exports the shared `managedStudioAssistant` host composition for the
qualified bundled Windows writer and managed local-only Ollama owner. It uses the adapter's
own exported `privateWireBody` mapping, binds destination identity to both original processes
and the exact selected model, and combines their native cleanup witnesses. The runner captures
original lifecycle methods before awaiting optional route preparation, retaining failed or
cancelled qualification through actual cleanup without reading an unready configuration.
Actual pinned fixtures now exercise this shared factory for completion and held-provider Stop;
58 focused checks include original-method retention, personal-endpoint refusal and background
GPU scheduling. Desktop, development and Node startup now supply this factory by default.
It admits only the qualified bundled Windows writer plus managed local-only Ollama; absent,
configured/PATH, personal-service, nonlocal and unsupported profiles still refuse. Bare/custom
Coordinator construction retains its explicit host options and closed default. No additional
daemon, model download, paid fallback or new repair authority is introduced.
The transient response control recognizes the pinned Ollama string `reasoning` delta but
reconstructs only answer text and bounded usage; reasoning never reaches native SDK history.
`scripts/qualify-studio-local.mjs` provides explicit pinned-runtime/copied-model live and
restart qualification in a separately owned directory, with complete bounded profile/home/log
canary scans and a positive detector control. It is a maintainer operation, not a startup model
download, renderer tool or production activation switch.
Local operational bodies use the pinned Ollama API's `max_tokens` and `reasoning_effort: none`,
preserving the 4,096-token cap without letting hidden reasoning consume its bounded context.
Hosted private bodies retain `max_completion_tokens`; ordinary writing is unchanged.
`scripts/qualify-studio-host.mjs` then exercises normal authenticated Studio RPC, published model
admission, real main/specialist/final delegation, canonical private history, exclusion from the
other socket/shared state/logs and author notes, and host restart without inference replay.
It uses the existing native launcher controls and original shutdown owners, not a model-port
substitute. This is finite Windows application evidence, not universal model quality or the
remaining full platform/fault/storage/visual acceptance.

History replacement reads wait for an already admitted same-path write that outlived bounded
shutdown in this process. This prevents a late old rename from overwriting a successor's history;
it is not a cross-process/multiple-active-host lock. Private state is not replayed on reconnect
until the owner explicitly watches again, and no user/model operation is automatically resent.

## First save in the world overview

After a confirmed first save, `screens/world.tsx` mounts `screens/first-world-actions.tsx`
for the matching open world (turns 304c and 305c, SPEC-016 R-30). `useFirstWorldGuidance`
consumes the save receipt once and keeps guidance across child routes only for that WorldLayout
visit. The compact steps use packaged art in `public/doors` and reflect actual saved cast,
Bible text and productions. All completed or explicit dismissal hides the guide; returning
from the library does not replay it. Existing character creation, Bible and production
picker remain the destinations. See client `test/first-world-actions.test.tsx` and
`scripts/smoke-first-world-guidance.mjs`.

## World Chat, proposals and conversations

Shared conversation media evidence: contracts `src/agent-media.ts` owns source/interval,
coverage and signal measurements. Coordinator `src/world-chat/media-inspection.ts` resolves
immutable source identities (including explicit production/performance IDs, schema 104, and a finished film export by its receipt id, schema 128), verifies contained snapshots and persists receipts under leases;
`media-tool-catalog.ts` describes the media reads available to production chat. `src/media/agent-media-tools.ts` owns bounded
ffprobe/FFmpeg decoding through `MediaProcessRunner`. Desktop `src/media-tools.ts` and coordinator
`src/media/node-media-host.ts` wire the same tools. `fold.ts`/`project.ts` replay media receipts;
`take-review-inspection.ts` requires current, completed-turn evidence for review coverage.
See [media evidence boundaries](../issues/shared-agent-media-evidence.md).
The repeat-shot read (#3071), `src/world-chat/cut-repeats.ts`, checks a saved timeline revision and compares middle frames through the local media runner. The read's integration checks are in `test/world-chat/media-measure.test.ts` and its native frame test is in `test/media/agent-media-tools.test.ts`.

Measurements of a cut (epic #3070) sit on the same reads: contracts `src/agent-measure.ts` owns
their arguments and results, each with its own schema boundary (`measure_sync`, lip sync against a
reference, schema 140; `voice_pitch`, a saved audition or take’s measured register, schema 182; `song_map`, beats, sections and voice, schema 141; `clip_quality`, cadence
and detail, schema 142 (per-frame sharpness, 184); `cut_contact_sheet` and `sample_video`'s `region`, schema 143; `review_export`,
a finished film checked before it is shared, schema 144; `loudness_profile`, a quarter-second EBU R128 profile, schema 181; `music_join` and a song map's per-beat accents, schema 183);
`src/agent-media-source.ts` holds the source and interval types both files share. Coordinator
`src/media/measure-sync.ts`, `src/media/song-map.ts` (beat tracker, accents, voice map), `src/media/music-join.ts` (half-second pitch-class comparison), `src/media/clip-quality.ts`
and `src/media/contact-sheet.ts` (cut finder, tile font, page layout) are the arithmetic;
`src/world-chat/media-measure.ts` opens a second source (a sync reference, a vocal stem, a compared
clip), feeds a song to `findSongSections` and reads an export's cut from its timeline. A frame scan
(`cut_contact_sheet` with `stepSec`) and a review's `sound` (levels at every join and over time,
`src/world-chat/review-sound.ts`) share schema 160. A cut's joins (issue 3451) are contracts
`src/join-verdicts.ts` (what a join is, its key, a verdict's record) and the `joins` item of
`src/cut-checks.ts`; coordinator `src/productions/join-verdicts.ts` files verdicts beside the cut in
`productions/<id>/join-verdicts.jsonl`, which `world/scan.ts` reads outside its manifest, and the
card is `production-join-verdicts` in `world-chat/actions.ts`, held to a look by `world-chat/cut-look.ts`.
`cut_contact_sheet` with `seams` and `joins` gives the joins alone, `src/world-chat/people-sheet.ts`
is `people_sheet` (one character's shots of a scene beside their sheet picture, an image receipt), and
`src/media/film-words.ts` counts a review's long waits between lines (`filmTurnsFinding`). None of
them raises the world's schema. `src/media/dissolves.ts` finds a dissolve inside a
take for the take checks (`src/takes/checks.ts`). The Cut's own frame scan is client
`screens/editor-frame-scan.tsx` over `lib/frame-scan.ts`, decoded by `lib/filmstrip.ts`.
See [media measurement](media-measurement.md).

For export checks (#3073), `src/world-chat/caption-sheet.ts` matches the saved subtitle track to
the exported film and pages through its cue midpoint frames using the existing image receipt.
`src/world-chat/review-dialogue-sync.ts` compares each eligible picture soundtrack with dialogue
from the canonical audio graph. Its optional per-shot result in `review_export` requires schema 185.
When a caller supplies a clip ID and mouth region, the review checks the final export pixels
against the same isolated dialogue using `src/media/measure-sync.ts`. Its optional per-shot
`mouthSync` result requires schema 186.

A take's acting (issue 3452) is measured and looked at. Stillness is the `stillness` item of the take
checks (`src/takes/checks.ts`, `stillHolds`: parts of the picture with the room's move taken out, never
people); checks from before it owe it (contracts `takeChecksOwed`) and are completed alone
(`completeTakeChecks`, `check-take` with `owed`). The look is contracts `src/take-looks.ts` (the seven
answers, `takeLookKey` of a take's media, range, trim and the shot's words, the record, and
`carriedLikeness`, what the before-shot list says of the faces a carried take brings, and `takeLookBand`,
whether the band shows a vehicle's windows or the frame's edges); `src/world-chat/take-strip.ts` is
`take_strip` (each named person's main photo, then the take's frames through its shot, then the band:
two boxes of the frame about a second apart, `composeSheetPage`'s band in `media/contact-sheet.ts`;
an image receipt named by the key), coordinator `src/productions/take-looks.ts`
files looks in `productions/<id>/take-looks.jsonl`, read outside the manifest by `world/scan.ts`, and the
card is `production-take-looks` in `world-chat/actions.ts`, held to a strip by `world-chat/cut-look.ts`.
`list_takes` carries a take's look (`world-chat/target-reads.ts`), and client `components/take-checks.tsx`
shows it under the checks. Neither raises the world's schema. The view outside (issue 3502) is the
`outside` item (`outsideSlides`: parts that slide one way while the room's shift, push and turn are
taken out; `askedPlaceStill` reads whether the shot says the place is parked), owed and completed as
stillness is. `measurePicture` is every check the picture answers alone, shared by a take landing,
a record completed and root `scripts/check-clip.mts` (issue 3503), which runs them on any clip.
Contracts `src/agent-listening.ts` owns subjective listening evidence (schema 81). Coordinator
`media/agent-listening.ts` validates canonical audio and deadlines; `local-audio-listener.ts`
owns bounded offline native execution; `local-audio-listener.py` passes actual PCM to Qwen2-Audio.
Desktop/Node hosts opt in through local Python/model paths. See [setup and limits](audio-listening.md).

Contracts `src/agent-audio.ts` owns speech derivative, stretch, word-time and content-review evidence.
Coordinator `src/media/speech-stretches.ts` finds where a voice is likely in an interval, by level
against the interval's own quiet. `src/media/agent-speech.ts` reads each stretch (`readAgentSpeech`)
through bounded local Voxa recognition (`recognizeAgentSpeech`, which the take checks also use on a
whole take), falls back to the local text reader for a stretch whose words cannot be placed in time,
and reuses `audio/transcript-comparison.ts` for script wording diffs. `application/conversation-runs.ts`
injects the supervised `VoiceService.transcribeWords` and `VoiceService.transcribe` seams; recognized
speech raises schema 150 (80 before stretches). `world-chat/media-inspection.ts` counts a speech read
when it is answered, clamps `sample_video` to the images a run has left, and says what remains of
the run's budgets with every result and refusal.
The current harness interprets speech meaning from text; no audio-model listening is implied.

Sheet-list proposals open the shared `PageSheet` from `world.tsx`; the existing connected proposal owns gate and revision commands. `cast.css` constrains only this review surface so its decision controls remain visible while content scrolls.

Attended sentence requests carry a prose-only `sheetSeed` fingerprint on the existing proposal. Coordinator `gate/sheet-seed.ts` derives `review.requiresDraft` and guards acceptance/authoring repair; list cards and the connected panel retain the same brief for retry. Founding sketches and older proposals retain their existing contract.

Sheet proposal reading order (#1982): coordinator `gate/review.ts` marks sheet metadata in the
existing review projection; client `domain/domain.tsx` reads prose first and folds creation
metadata into Sheet details. Amendments and removals stay expanded. `domain/connected.tsx`
keeps status and cancellation visible while folding raw drafting activity. Regression coverage:
coordinator `test/gate/sheet-review.test.ts`, client `test/sheet-inline-decisions.test.tsx`.
World Chat reuses that presentation for candidate and typed sheet creations (#2047).
`world-chat/actions.ts` records the gate's prose indices in the immutable action binding, at
schema 99, so proposal cleanup cannot erase them. `world-chat/sheet-card.ts` recovers older
candidate cards by matching retained sections to frozen values without rewriting history.
Missing or ambiguous legacy evidence and amendments keep the expanded diff. `conversation.tsx` renders the shared fields;
coordinator `test/world-chat/actions.test.ts` and client `test/production-studio.test.tsx` cover
preserved values, decisions and replay.

Proposal cancellation (#1981): `harness/authoring.ts` retains the active-run guard through the
writer's terminal event and interrupt acknowledgement. OpenCode uses only the pinned v2 adapter
and its execution interruption protocol; the v1 adapter and fallback are removed. Requests are
bounded; partial proposal files remain intact. Tests: coordinator `test/harness/authoring.test.ts`,
adapter-opencode `test/v2-adapter.test.ts`.

Retained conversation drafts (#2048): `world-chat/target-reads.ts` serves `get_candidate`
through the existing leased pager, using `application/conversation-runs.ts` to reload the owning
conversation's current candidates and groups through its checkpoint, independently of the recent message window.
The result preserves the exact record as ordered JSON text chunks, with a revision/digest fence;
`retrieval.ts` shares its per-run text budget with attachment reads. It supplies draft context,
not Canon/sheet check evidence or approval authority. `run.ts` raises the schema-100 boundary
before retaining those receipts and validates retained intent against all local journal messages,
without expanding the prompt window. `turn-result.ts` requires a complete current-run receipt
matching the exact candidate/group digest before an update, split or duplicate create replaces
it; unchanged historical source citations survive without supplying fresh world checks.
Regressions are in coordinator `retrieval.test.ts`,
`turn-result.test.ts`, `run.test.ts` and `world/schema-version.test.ts`.

Long conversation prose (#1927): contracts `world-chat.ts` separates the 200,000-character
retention limit from the client display. Client `lib/chat-reply.ts` divides exact text at
chapter/paragraph boundaries; `components/conversation-reply.tsx` pages it within the shared
transcript. Copy and Listen continue addressing the entire saved message. No page transition
prepares or accepts an authored change; the existing action card owns that distinction.
Coordinator `world-chat/summarisation.ts` condenses oversized transcripts in fresh, model-budgeted
sessions, carrying the previous summary forward and checkpointing only after every batch succeeds.

Saved story proposal review (#1740):

`world-chat/actions.ts` retains unchanged overview, prose-style and chapter proposals when only
their story or chapter collection context changes. Chat approval remains refused; exact chapter
reads, other cited inputs, target files and the frozen preview stay fenced. The conversation
card opens the existing `ConnectedProposalPanel` in `PageSheet` for explicit native review,
without regeneration. `application/local-worlds.ts` applies the card's retained non-context
observations under the native acceptance gate too. Native acceptance reconciles the original card. Regressions are in
coordinator `world-chat/actions.test.ts` and client `production-studio.test.tsx`.

Proposed chapter counts (#1748): contracts chapter-word-counts.ts measures complete gate review prose. World Chat projection freezes numeric fields before clipping excerpts; conversation receipts and the client ChapterWordCounts share those measurements. Batch reports omit discarded/superseded actions, and accepted manuscript totals still come from saved chapters.

Conversation text limits (#1742): contracts `world-chat-input.ts` owns the shared bound and
`worldChatTextRefusal`; the idle frame reuses that bound. Production conversations and World Chat
validate complete outgoing text before clearing drafts or creating a conversation, using their
existing composer refusal chips. Client `sendWorldChat` also refuses before transport or holds.

Writing-tool diagnostics (#1749): `application/conversation-runs.ts` reports session/run identity, whether the leased server was configured, and tool names actually served by `harness/world-query.ts` to the app log (`world-chat.tools`). The OpenCode v2 adapter records bounded per-dispatch MCP connection snapshots in the existing harness trace (`world-tools.snapshot`). These contain no lease URL, arguments, prose or response/error bodies. A connected server is not proof of the provider's tool inventory; native protocol tests inspect that separately. Diagnostics never reconnect or replay a writing request. The adapter's `worldToolsSettled` holds a session's first prompt until `arke-world` has connected and a short pause has passed, because a prompt that arrives sooner reaches the model without the tools.

### Sent conversation attachments (#1412)

Coordinator `world-chat/project.ts` preserves each message's attachment IDs and supplies portable
image preview paths from its conversation's attachment records. Client `conversation.tsx` and
`conversation-attachments.tsx` show the saved membership with authenticated media and a named
fallback for missing previews. Coverage: coordinator `world-chat/attachments.test.ts` and client
`conversation-attachments.test.tsx`; SPEC-050 R-56.

### World image result use and restore discovery (#1410)

Client `generation-result-use.ts` requests existing key-art/master-look approval cards for a
Bench image. Coordinator `world-chat/bench-image-result.ts` checks the retained take and media
hash; `references/key-art.ts` shares the atomic key-art commit, and master-look adoption uses
the existing art-direction proposal authority. `world-chat/version-history.ts` supplies scoped
saved-version discovery to `list_versions`; its paged receipt cannot replace a current-target
read for restore. Tests: coordinator `bench/chat.test.ts`, `world-chat/version-history.test.ts`
and existing action/restore tests; client `production-card-media.test.tsx`. SPEC-050 R-36/R-37,
bounded to these two slots. Schema 122 is raised before a chat run's leased reads.

## Production, Cut and effects

Production generation is composed by `screens/production-generate.tsx`; take filtering and
playback live together in `production-takes.tsx`, the episode picker in
`production-episode-picker.tsx`, and the voice-line route in `production-voice-line.tsx`.
`screens/generate-responsive.css` applies design turn 169 to the takes, Advanced lens and frame
run. `components/reject-take-choice.tsx` sends the provenance sheet and note chosen by the user;
`scene-workspace/lightbox.tsx` owns keyboard/swipe review and its phone variants sheet. The run
dialog, quote and command ownership remain in `scene-workspace/frame-run.tsx`. Validate these
surfaces with `test/generate-layout.test.tsx` and `scripts/smoke-generate-layout.mjs`.
The single-shot pencil option uses the existing frame quote and start commands.
For an empty animatic slot, `take-timing.ts` marks the gap with `canDraw`.
`editor-take-timing.tsx` opens the same dialog in `scene-workspace/frame-run.tsx`
in pencil mode. Opening it leaves the Cut in place and sends no quote.
Missing selections, ambiguous IDs and pinned blockouts keep their repair paths.
On desktop the same gap offers a local picture. Only the Cut sends
`emptySlot` (scene ID and version) with `import-shot-frame`. In coordinator
`takes/drawn-frame.ts`, `emptyShotFrameCheck` checks the version and current
gap before the native picker opens and again inside the still acceptance
gate. A late copy remains a Variant. Storyboard and shot page share the
desktop check in `frame-actions.tsx` and can still replace a selected frame.

Contracts `frame-run.ts` builds the same prompt for preview and dispatch.
Coordinator `commands/frame-runs.ts` passes the reviewed layout to
`productions/frame-run.ts`. That request skips the usual scene prompt and
references. The stored step label and prompt record the treatment. Pricing,
the frozen job, retries and frame selection use the ordinary single-shot path.

`production-dashboard.tsx` owns the home route and dashboard. `production-shell.tsx` retains
layout, navigation and the providers for the single scene/chapter creation contexts declared
in `production-story.tsx`. Take media and verdict presentation live in `lib/take-presentation.ts`;
contracts `take.ts` resolves immutable take duration/dimension facts, with loaded media measurements
supplied by `BenchPlayer` and `Portrait` for the Advanced generation wall;
default episode selection lives in `lib/production-navigation.ts`; look-option helpers live
with `production-cast.tsx`. These boundaries implement the assessment in
[PR 1192](https://github.com/michaeljosiah/ArkeStudio/pull/1192); the Cut and library retain
their existing state ownership. Start with `test/takes-view.test.tsx`,
`test/voice-line-result.test.tsx`, `test/story-dashboard.test.tsx`, `test/development.test.tsx`
and `test/routes.test.tsx` when changing these boundaries (all client paths).

Editor effect designs (approved 2026-10-11; SPEC-053 accepted): turns 213–215 draw independent
visual targets and time ranges, optional audio-reaction presets with Advanced beat/bass/energy,
granular protection, authored curves, and AI composite cards in Arke with explicit timeline
review entry and preserved preview on revision arrival. The
[focused review](../../design-system/editor-effects-213.review.html) and
[notes](../../design-system/editor-effects-213.notes.md) are generated by
`design-system/editor-effects-213.mjs`; the isolated design check is
`node design-system/editor-effects-213.check.mjs`. These are drawings and a fixture prototype,
not application acceptance evidence. The owner separately accepted SPEC-053 revision 2 for
implementation. Its private delivery record distinguishes landed slices from remaining work.

Editor effects T-1 lives in contracts `src/editor-effects.ts` (strict procedural records and
curves), `editor-effect-commands.ts` (semantic edits), `editor-effect-protection.ts` (lineage,
boundary, property and passage enforcement), and `timeline.ts` (one authored record/history).
Coordinator `src/productions/timeline.ts` distinguishes authenticated direct editor writes from
suggestions; `effect-bindings.ts` validates new audio choices against placed sound capability;
`timeline-record.ts` detects effect use in both live records and retained history
for the world schema floor. Generic editor requests cannot edit effects or release protection.
The shared renderer lives in contracts `editor-effect-catalogue.ts`, `editor-effect-evaluator.ts`
and `editor-effect-raster.ts`: six finite procedural presets, deterministic random access and
straight RGBA composition. `editor-effect-render-plan.ts` and `render-plan.ts` retain the complete
picture stack, source mattes and absolute delivery clock. Client `editor-picture-preview.tsx`,
`editor-preview-media.ts`, `editor-preview-frame.ts` and `editor-effect-preview.worker.ts` own
browser decoding and bounded worker presentation. Coordinator `productions/editor-effect-export.ts`
freezes file identities, prepares alpha intermediates, and revalidates ownership before publication;
`media/node-effect-renderer.ts` supplies its cancellable native worker/FFmpeg host. Desktop, dev
and the standalone Node host inject the same media ports. `cut.ts` builds source-atop scoped
composition before upper pictures, composition effects and subtitle burn-in.

Audio reaction uses contracts `editor-effect-audio-source.ts` (independent placed sound and
freshness), `editor-effect-analysis.ts` (bounded versioned manifests), `editor-effect-audio-features.ts`
(streaming local DSP), and `editor-effect-reaction.ts` (published responses, cue corrections and
prepared random-access modulation). Coordinator `media/node-effect-audio.ts` observes the canonical
FFmpeg mix and reconstructs a selected contribution under that mix's limiter; it never plays sound.
`media/ffmpeg-graph-option.ts` and `ffmpeg-graph-probe.ts` keep analysis/export graphs in files
using the installed encoder's supported syntax, including FFmpeg 6 and 7–9.
`productions/editor-effect-analysis.ts` owns cancellable derived jobs, readiness and export fences;
`editor-effect-analysis-cache.ts` confines content-addressed manifests and their bounded disk cache.
Only the authenticated exact manifest namespace can serve these JSON files. Client
`lib/editor-effect-analysis.ts` bounds and validates manifest loading; `screens/editor-effect-analysis.ts`
keeps asynchronous readiness separate from the timeline and transport. Worker installations are
coalesced, with one prepared response per effect and no feature arrays in per-frame messages.
Manual authoring lives in client `screens/editor-effect-library.tsx` (independent Add dialog),
`editor-effect-tracks.tsx` (overlap lanes, gestures and ordering), and `editor-effect-panel.tsx`
(appearance, normalized area, two curves, optional audio and granular protection controls).
`editor-effect-fields.tsx` shares typed frame/value validation; `editor-effect-selected-analysis.ts`
loads one selected source independently of the active preview set. Contracts
`editor-effect-authoring.ts` supplies response-protection conflicts, cue corrections and uncovered
passages. Client `editor-effect-draft.ts` keeps gestures transient and reprojects procedural layers
without rebuilding the canonical monitor mix. The preview retains its worker/decoders and sends
only mapping metadata for response changes against already loaded analysis. `editor-effect-export.ts`
checks scoped delivery readiness against full-production sound identity. Inspector/Arke are the
permanent panel choices.

Effects proposal authority (T-5) is contracts `editor-effect-proposal.ts` plus its identity,
sticky, scope, compile and lifecycle modules. `timeline.ts` reduces trusted segments separately
and finalizes their net result as one ordinary history entry. Coordinator
`productions/editor-effect-requests.ts` extends the production's existing bounded request file;
`editor-effect-dependencies.ts` freezes media/profile/analysis inputs outside Apply and rechecks
them, including a fresh disk resolution scan before the committing marker. `world/commit.ts`
owns that rollback-capable hook. Proposal v2 writes and durable effect request scopes raise the
world floor to 75; reads never migrate. `world-chat/effect-proposals.ts` links native conversation
actions while refusing generic approval. `effect-proposal-scope.ts` resolves explicit editor scope
or a bounded ordinary-chat proposal, validates current bindings/delivery, and fences sibling result
channels. The shared effect model guide is included in production chat even without an active
review; applied arrangements are history and follow-ups propose against Current. Cut carries an
authored effect selection as a timeline subject. `effect-proposal-reads.ts` pages complete effect/decision records. The authenticated
`editor-effect-proposal` route delegates to `productions/editor-effect-review.ts`; model tools
cannot call it.

Composite effects review (T-6) uses client `editor-effect-arrangement.tsx` and its request helper
for independent target/range/audio scope. `editor-effect-proposal-card.tsx`, its connected wrapper
and presentation helpers draw native Arke cards, retained adjustments and named Release actions.
`editor-effect-review-state.ts` owns explicit version selection and exact response/snapshot joining;
`screens/editor-effect-review.ts` connects it to narrow store ports and explicit Cut navigation.
`editor-effect-review-authoring.ts`, `editor-effect-review-projection.ts` and
`editor-effect-review-position.ts` keep pending commands, effects-only preview and resumed UI
position separate from Current. `editor-effect-review-freshness.ts` checks observable source/plan
dependencies, while `editor-effect-analysis-context.ts` loads only the candidate's frozen reaction
manifests. Current/Suggested share canonical picture/audio and transport. The temporary review bar
returns to the exact composite card; ordinary Inspector controls send pending adjustments through
the authenticated editor route. Passive card arrival never chooses Suggested or another panel.

Air Particles (approved turns 220–223 revision 3; SPEC-055 accepted) extends the
existing Cut library, scrolling Inspector and Arke composite-card flow. The
[focused review](../../design-system/air-particles-220.review.html) and
[notes](../../design-system/air-particles-220.notes.md) describe physics, blending,
protection and explicit review. `design-system/air-particles-220.mjs` generates the
master/index entries; `.native.mjs`, `.native-panels.mjs`, `.native.css` and
`.native-prototype.mjs` own the isolated fixture. Run
`node design-system/air-particles-220.check.mjs` for browser/render checks and
`node design-system/air-particles-220.serve.mjs` for the read-only review URL.
Contracts `editor-air-particles.ts` owns the bounded seeded simulation and
`editor-particle-texture.ts` its stamps. `editor-effect-raster.ts`, `editor-effect-render-plan.ts`
and `cut.ts` share Normal/Screen/Add composition across preview and native export.
`editor-picture-appearance.ts` owns clip appearance/protection and
`editor-picture-proposal.ts` the typed, sticky proposal compiler. Coordinator
`productions/editor-picture-requests.ts` owns durable Review/Apply and
`world-chat/picture-proposals.ts` binds the Arke action; client
`editor-picture-appearance.tsx`, `editor-picture-proposal-card.tsx` and
`lib/editor-picture-review.ts` reuse the existing Inspector and chat. World schema 77
prevents older readers from dropping these fields, including retained history.

Bench images can be selected into a character kit through `bench-use-reference`: coordinator `bench/character-kit.ts` verifies the contained saved image/hash and reuses reference take recording plus main-photo/character-sheet acceptance. Client `components/bench-character-kit.tsx` owns the destination dialog and correlated result. Regression: coordinator `test/bench/character-kit.test.ts`, client `test/bench-character-kit.test.tsx` (issue #1657).

### Music-aware generation and media measurement (#253)

For [ACE Music in the Cut](ace-scene-score.md) (SPEC-051 R-28b–c, SPEC-033 R-68a), client
`screens/editor-score.tsx` opens production Bench batches from the Library. Client
`lib/score-audition.ts` remembers the selected take and each take's offset and level per
batch on this device, using an existing placement as the initial mix. Contracts
`cut-music.ts` derives the brief, range, audition and placement commands. Only the monitor
in `screens/cut.tsx` hears an unplaced take. Coordinator `bench/cut-music.ts` validates the
production and opens the session at schema 191. `bench/service.ts` reserves one job per
seed on the regular queue. Providers `clients/ace-music.ts` speaks to the loopback service.
Desktop `src/ace-music.ts` validates the selected installation and builds the supervised
Windows launch. Coordinator `local-ai/ace-music.ts` owns startup, readiness, GPU handover
and idle shutdown for Studio's child. A manually started service stays external. Client
`components/ace-music.tsx` shares the controls between Settings and the Cut. Keeping a
take and editing the timeline use the existing commands.

The [standalone prototype](ace-scene-score.md#standalone-prototype) is separate from dispatch. The Electron
entry point `scripts/ace-scene-score/main.mjs` owns a narrow bridge to a user-started ACE Music
service. `score.mjs` reads the scene through contracts `scene-flow.ts`, `arke-score.ts` and
`score-clock.ts`. Its cue export is a WAV for manual import. The trial has no world writer.

Contracts `production-audio-design.ts` recognises spine masters and saved timeline Music roles,
with legacy cut fallback only before materialisation. Scene planning's `audioDesignFor` and the
production Bench compiler use it without editing saved shot bodies. Current policy applies to
new dispatches; retained original job inspection stays frozen.

Coordinator `media/measurement.ts` resolves opaque take/artifact IDs through their production,
verifies contained source bytes around the existing full probe, then writes hash-bound adjacent
metadata through WorldStore. Pass segments resolve to their parent. Requests coalesce in a
bounded per-world queue. `takes/arrival.ts` measures after immutable take filing and preserves
paid media on failure; the coordinator tracks explicit `measure-production-media` work through
shutdown and publishes its scoped transient result only for the still-open world.

Tests: contracts `test/production-audio-design.test.ts`; coordinator
`test/media/measurement.test.ts`, `test/media/measurement-wire.test.ts`,
`test/productions/music-video-policy.test.ts`, existing take
and Bench subject suites. Client `screens/editor-media-measurement.tsx` resolves the selected physical source and exposes recovery only for absent metadata or failure. `lib/store.ts` correlates and releases transient measurement requests; authoritative metadata arrives through the normal world snapshot. The existing Cut inspector and phone sheet host approved turn 258, with no new route or setting. Client `test/media-measurement.test.tsx` and root `scripts/smoke-media-measurement.mjs` cover controls, source/world invalidation, local-only commands, both themes and native sheet behavior.

### A song's sections, proposed (#3099)

Contracts `song-sections.ts` finds where a song changes from the effects analysis of it
(`findSongSections` over `createEffectPcmAnalyzer`'s energy and bass): its tempo where it keeps a
pulse, and section starts on beats. It finds boundaries, never names, and misses a change that
moves neither level nor low end. Coordinator `productions/song-sections.ts` measures a
production's master track through the effects' own decode (`EffectAudioAnalysisHost`, the song
alone as a one-sound plan), one song at a time, and keeps the result in memory per file; nothing
is written. The Cut asks with `song-sections` and is answered by `song.sections`
(`commands/productions.ts`); Arke reads the same in `get_spine`'s `spine-song` row
(`world-chat/target-reads.ts`), which is given by the read and left out of the spine's fence.
Client `screens/song-sections-notice.tsx` offers the starts for a song with no sections marked
and sends them as one `spine-command` (`lib/song.ts` `sectionsCommand`), so a section is authored
only by the person's press.

Tests: contracts `test/song-sections.test.ts` (songs synthesised in the test); coordinator
`test/productions/song-sections.test.ts`, whose last case runs the installed FFmpeg where there
is one; client `test/song-sections.test.tsx`.

## Interactive stories

### Remembered interactive story state (SPEC-063, approved turn 240)

`packages/contracts/src/story-state-schema.ts` owns finite fact declarations and the closed predicate/effect vocabulary. `routing.ts` keeps legacy routing strict and opts story rules into `schemaVersion: 2` separately from the authored `version`. `story-state.js` is the dependency-free authority for evaluation, prefix replay, scene-entry projection, ending selection, canonical SHA-256 identity, fact references and bounded state exploration (100,000 states, 1,000,000 transitions, 1,000,000 retained witness entries and depth 2,048). Its declarations are in `story-state.d.ts`.

Client `components/story-controls.tsx` owns the connector helper and facts form, typed predicate/effect controls and acknowledged draft saves; `story-scene-controls.tsx` owns dialogue/shot guards, ending variants and explicit valid-route preview entry. `screens/branch-map.tsx` owns map destination picking and the selected connector. Scene `BeatLines` opens the same Show when control. `productions/interactive.ts` in coordinator persists semantic commands and replay-validated evidence through the world gate, and packages the shared player. Stateful export saves are namespaced by publication and retain separate restarted playthroughs; legacy saves keep their existing namespace and four-field shape. New full-rule replacement forms carry `baseVersion` to refuse stale replacements while retaining the draft. Loading current rules explicitly replaces that draft with the latest saved fields before advancing its base version. Compact map rows have a separate Settings control; destination-first repairs can choose a source, and keyboard map picking shares the pointer path. Production Chat reads all facts/presentation rows through `get_routing` and uses those same commands.

The generic commit boundary raises the world minimum reader to 113 when any routing write introduces schema version 2, including proposals and whole-file imports. The original production is never automatically migrated. `scripts/interactive-player-source.mjs` composes the evaluator and player into the exact exporter source; regenerate it after changing either JavaScript module. Conditional composite films are refused because they cannot remove an inactive line or person; beat packages carry block, shot and picture-source identities.

Focused coverage: contracts `test/story-state.test.ts`; client `test/branch-map-canvas.test.tsx`, `test/interactive-player.test.ts`, `test/season-layout.test.tsx`; coordinator `test/productions/story-state.test.ts`, `test/productions/interactive.test.ts` and `test/world/schema-version.test.ts`.

A story plays itself (SPEC-063 R-11a, turn 246). `story-state.js` `storyLoneChoice` is the one
definition of a lone way — exactly one open choice and no closed choice shown with its reason — and
`storyLinks` names the choices lone in every reachable state (`always`, drawn as links) or in some
(`sometimes`, which keep their pill). The shared player asks `storyLoneChoice` at a scene's end and
plays straight through a lone way as a step of the route, with its evidence; a beat moves on by
itself (its voice, its reading time or its hold, each a CSS animation), and a click shows 156a's film
bar rather than moving on. Client `lib/branch-map.ts` `routingLinks` and `previewUnwalked` serve the
map's link drawing and inspector and the preview strip's count of choices, not links; Arke Player's
Dart port implements the same definition (SPEC-058 R-87).

Turn 240's visual alignment adds the Story facts Inspector and individual fact dialog, compact
is/is-not condition rows, an unsaved draft path and atomic Review/Keep in the choice and dialogue
Inspectors. Optional `choice.unavailable` carries an authored disabled label/reason; omitted
means hidden. Stateful findings carry `witnessPrefix`, so the map can display named facts and
preview that exact state without parsing diagnostic text. Preview facts link values back to
their originating choice; Test another route opens the reachable-prefix picker through
`InteractivePlayerAuthor.onTestRoute`, rather than inventing audience state.

`scripts/smoke-story-layout.mjs` qualifies the complete App/global-chat layout, including the
Story facts Inspector and one/two/three/four/five-option beat previews in both themes at desktop,
window, tablet and phone sizes. It measures the desktop dialogue/vertical-choice columns, narrow
dialogue-first stack, visible alternatives, full labels, scroll access and selection of a
distinct second route. Four short clip-stage checks also verify overflow from the first choice
through the last; six long-dialogue cases verify readable, scrollable copy and usable choices.
Scene-editor Preview has sixteen additional full-App window-bound and choice-access cases.
The shared window-overlay rules in `branch-map.css` cover both entry points and release the
scene centre query container while its modal player is open. Its `--baseline` capture supports comparisons against
turn 240 without reading or writing an author's world; see the testing guide.

For issue #2238, `routing.ts` carries verified traversal evidence across unused-fact and ending edits only when the transition/presentation rules are unchanged. Coordinator `readTraversalFromDirectory` verifies the original routing identity against its versioned history before projecting the old walk onto the current defaults. The journal remains unchanged, and absent or invalid history keeps the proof stale. Legacy edge-only proof remains usable when an unused first fact opts the story into schema 2 without adding state-dependent rules. Regression coverage lives in contracts and coordinator `test/productions/story-state.test.ts` (contracts: `test/story-state.test.ts`).

### Manual visual-novel lines (#1384)

Client `screens/scene-workspace/beat-line-editor.tsx` edits a beat's narration or character line
through the existing version-fenced scene writer. `set-beat-line` is a bounded scene command;
contracts `scene-command-candidate.ts` preserves script block and shot identity, and coordinator
`productions/scene-commands.ts` supplies the text digest for new coverage. Existing coverage
digests remain unchanged when a line is edited, so stale coverage and voice reads stay derived.
The editor retains a refused draft and waits for the saved snapshot before reporting success.
See SPEC-023 R-13 and SPEC-029 R-36/R-61/R-62; coordinator `test/productions/scene-commands.test.ts`
and client `test/visual-novel-beats.test.tsx` cover persistence and the author controls.

## Chapters, manuscripts and review

Chapter autosave recovery stays in client `screens/chapter-workspace.tsx`: file-hash changes refresh the base, while `parkedDrafts` retains unacknowledged or refused prose across navigation. Conflicting saved prose requires an explicit choice; the coordinator's base-hash guard is unchanged (issue 954).

Chapter touch layouts (turn 173, #1369) live in client `screens/chapter-responsive.css` beside
`chapter-workspace.tsx`, `chapter-audiobook.tsx`, `audiobook.tsx` and `production-story.tsx`.
`ResponsiveSheet` retains Notes, block controls and Arke across the compact boundary; the block
panel measures the centre's width. `TouchPassageAsk` observes native selection and places its
composer at the phone's foot or below the paragraph. `audiobookSelection` captures both raw and
normalised offsets before a block sheet takes focus, for speaker assignment and cadence markers.

Chapter-list entry remembers each chapter's last Manuscript/Audiobook/Timing view for the app
session through client `lib/chapter-view.ts`, keyed by world, production and chapter. An explicit
`view` query takes precedence. This is client navigation state, never a world write or a read
request (approved turn 209, SPEC-047 R-179); the route regression is in `test/chapter-workspace.test.tsx`.

Manuscript review (#2198): contracts `manuscript-review.ts` owns report/coverage vocabulary;
coordinator `productions/manuscript-review.ts` pins sources, owns bounded reading/synthesis,
checkpoints, history and decisions, and `manuscript-review-pdf.ts` exports the retained report.
The pinned context includes saved prose style; its edits use the same report freshness checks (#1744).
The client `components/manuscript-review.tsx` lives on the Chapters screen, opens historical
passages at their chapter and hands discussion to existing Chat/proposals. See
[scope, limits and recovery](manuscript-review.md).

Hidden chapter saves (#1746) flush the rich editor's pending Markdown and the workspace's
pending autosave on `visibilitychange`. Updates already arriving hidden use the same immediate
save path, including its single in-flight request, returned base hash and conflict guard.

The first changed save of a non-empty v1 chapter (#1735) is selected by coordinator
`productions/ops.ts` (`saveChapter`) and uses the existing committer to retain v1 and write v2.
Later autosaves keep their version. The workspace adds the retained version to its save-result
state so existing Compare/Restore controls can use it immediately (SPEC-012 R-5, R-58).

## Chapter review

For crowded prose, `contracts/src/chapter-tells.ts` verifies quotations and counts windows.
`contracts/src/chapter-tell-stretch.ts` resolves those windows after edits. Coordinator
`productions/chapter-passage-check.ts` runs an explicit recheck, and client
`lib/chapter-passage-checks.ts` projects the result into the manuscript.
Coordinator `productions/chapter-tell-rewrite.ts` stages the checked revision through the
existing proposal gate. Client `screens/chapter-tell-rewrite.tsx` presents its counts and
attributes accepted versions in the chapter workspace.

See [chapter-review.md](chapter-review.md). Contracts and evidence validation live in `packages/contracts/src/chapter-review.ts`; retained workflow and sidecars in coordinator `productions/chapter-review.ts`; confined specialist sessions in `harness/review-task.ts`, with versioned guidance in `harness/skills/chapter-*-review.md`. Client `components/chapter-review.tsx` displays findings from the chapter workspace; `lib/chapter-review.ts` bounds and verifies image bytes before display and folds review-run updates without cross-run clock ordering. World Chat reaches the same service through the typed `chapter-review` action.

Chapter review evidence quality (#1785): `contracts/src/chapter-review.ts` validates complete
assessment coverage and disjoint duplicate groups. `productions/chapter-review.ts` captures
saved shot intent, orchestrates separate visual evidence checks and a bounded text-only
consolidation task, retaining raw candidates and reasons. Version 2 review skills distinguish
subject attribution from quote membership. `components/chapter-review.tsx` exposes rejected
interpretations and every consolidated source. See the chapter-review guide for limits.

Chapter review v3: contracts `effectiveReviewVerdict` enforces visibility limits and `validateReviewConflicts` bounds conservative reconciliation. The coordinator retains original verdicts and conflict members; the report exposes both reasons without restoring rejected claims (issue #1787).

AI tells (issue #1952; slice S-1 built): contracts `chapter-tells.ts` places the prose
specialist's tags and does every count (`readTells`). Coordinator `productions/chapter-review.ts`
runs the `prose` task with `harness/skills/chapter-prose-review.md`, and client
`components/chapter-tells.tsx` shows the report section. [Design turn 232](../../design-system/prose-review-232.notes.md)
adds a prose check that counts six patterns per 450-word stretch and marks only crowded passages.
Revision 2 adds Rewrite with Arke, checked for new tells before it is shown. The definition of each pattern is [ai-tells.md](../research/ai-tells.md); the turn's
notes give the line, its calibration and what is new versus reused here (#1744, #1782).

Review readiness (#1784) is projected by `productions/chapter-review-preflight.ts` through
`chapter-review-preflight`. The existing chapter dialog displays models and source coverage;
the service repeats preflight on Start and the coordinator pins those models into its runner.

Chapter-review recovery (#1788) uses `productions/chapter-review-response.ts` for bounded raw
response retention before parsing, and `chapter-review.ts` for input-matched reuse in a separate
report. `chapter-review-start.recoverFrom` and the existing dialog's Retry failed checks retain
request idempotency and require unchanged pinned source and reviewer configuration.

## Audiobook, narration and voice

Speech choices: contracts `src/voice.ts`, coordinator `src/voice/service.ts`, client
`src/screens/character-voice.tsx` and `src/screens/settings.tsx`. ComfyUI offers image/video
recipes only. Saved recording libraries are independent of reader availability.

Chapter narration Activity (turn 206): contracts `src/audiobook-activity.ts` owns the operation
shape, state labels and cost scope; coordinator `src/productions/audiobook-activity.ts` journals
progress independently of provider completion. `runAudiobookChapter` publishes accepted start,
request, local alignment, durable block progress and outcome; `Coordinator.readAudiobookChapter`
freezes owning labels and associates jobs. The `audiobook.activity` event folds into both snapshots.
Client `components/audiobook-activity.tsx` draws one Activity row per read and bounded receipts;
its single-block return carries a `block` query to `useChapterAudiobook`, which selects and
scrolls to that passage once per navigation without restarting work. Group request details use
the operation journal's durable saved count rather than inferring saved takes from job success.
`voice/word-times.ts` distinguishes a failed local transcription from a successful empty
transcript. On failure the chapter read interrupts before cutting or flagging the group, keeps
its received WAV and completed takes, and the existing read path finds the exact durable job
again after transcription recovers (#1932). `productions/audiobook-hear.ts` likewise records the
exact preview cache identity on its job and reuses received preview audio within the same world,
production and chapter; preview jobs remain excluded from chapter take recovery.
For #1670, `whisperNamePrompt` filters the chapter's split lexicon to names in the current
request and bounds it to 200 UTF-8 bytes. Grouped and checked solo reads pass it through
`VoiceService.transcribe` to Voxa's optional base64 `X-Voxa-Prompt` header. Each paused speech
stretch receives the same hint; dictation and acoustic caption timing remain unhinted.
The existing split matcher, rejection rules and paid-request identity are unchanged.
`chapter-audiobook.tsx` shows its alignment phase at the foot. Focused coverage is in contracts and
coordinator `test/.../audiobook-activity.test.ts`, coordinator `audiobook-grouped.test.ts`, and client
`activity-panel.test.tsx` / `queue-toaster-lifetime.test.tsx`. SPEC-014 turn 206; SPEC-047 R-178.

ElevenLabs audiobook direction and grouping: [implementation boundaries and checks](audiobook-direction.md).
Retail chapter export (SPEC-047 R-22–R-28): coordinator `productions/audiobook-chapters.ts` owns canonical mix capture, safe passage splitting, staging, source revalidation and folder promotion. `audio/retail.ts` owns bounded FFmpeg mastering, decoded measurements and full MP3 frame validation through `AudioMediaTools.retail`; client `components/audiobook-export.tsx` exposes Chapter files using `export-audiobook-chapters` and the existing `audiobook.exported`/`export.progress` lifecycle. See [retail chapter audio](audiobook-retail.md) for measurement limits and native tests.
Retained narration after paragraph insertions: coordinator `productions/audiobook-book.ts`
extends the existing reader/seam recovery with unique selected-take matching across moved keys.
Text, voice, direction, shelf presence and current source/record checks remain required;
recorded takes and ambiguous repeated passages are excluded. The original take metadata stays
intact. Coverage: `test/productions/audiobook-seams.test.ts`; SPEC-047 R-48, issue #2115.
Paid Google audiobook quotas: contracts `provider-plans.ts` projects model/key-scoped daily
refusals from retained jobs; coordinator supplies that projection to chapter and book preparation.
The runners retain provider limit/reset details and use existing confirmation/status surfaces.
See [quota handling and verification](audiobook-quotas.md), SPEC-049 R-43–R-45.
Shared character compilation lives in contracts `audiobook-performance.ts` (v4 tags) and
`audiobook-styled-performance.ts` (Gemini scoped metadata turns); chapter preview and
coordinator `productions/audiobook-run.ts` use it before the provider request is packed.
Chapter **Export…** (approved turn209, SPEC-047 R-179) opens `AudiobookExportSheet` with the
chapter identity. `AudiobookScope` travels through listening/player commands and video options
to coordinator `productions/audiobook-listening`, `audiobook-export` and `audiobook-video`.
Scope filters before planning, remains in recovery/manifest/receipts, and partitions delivery
folders and player position keys while identical chapter encodes stay reusable.

Approved Listen captions (turn 212, SPEC-047 R-70/R-138, issue #1711): contracts
`src/audiobook-player.js` measures the current phrase against two rendered lines and the safe
area above the transport, using supplied acoustic intervals or the existing character-weighted
estimate. Client `src/components/audiobook-player.tsx` and coordinator
`src/productions/audiobook-export.ts` retain validated word intervals in both player plans.
`scripts/interactive-player-source.mjs` keeps the offline player identical. Regressions are in
client `test/audiobook-player.test.ts`; public design drawings and approval are in
[turn 212's notes](../../design-system/listen-captions-212.notes.md).

Audiobook v4 request direction: contracts `audiobook-performance.ts` retains structured
`PerformancePassage` runs and `audiblePerformanceBrief` removes legacy identity scaffolding without rewriting stored briefs; `grouped-reads.ts` renders them once request membership is known.
Coordinator `productions/audiobook-run.ts` passes those runs to the same packer used for caps,
quotes, previews and dispatch. Contracts `cadence.ts` preserves v4 source line breaks through
Bench's typed-tag compilation. Coverage: contracts `audiobook-performance.test.ts` and
`grouped-reads.test.ts`, coordinator `voice/direction.test.ts` and
`productions/audiobook-grouped.test.ts`; see [audiobook direction](audiobook-direction.md).

Character narration ownership (#1765): client `components/character-narration.tsx` is the
shared editor for character defaults, explicit book overrides and effective provider cues.
`character-voice.tsx` shows book context and otherwise-hidden overrides; audiobook Reading
and chapter speaker rows use the same editor. Contracts `audiobook-performance.ts` owns
`characterPerformanceDirection`, shared with actual v4 request compilation. Tests:
client `character-narration-source`, `character-narration`, `audiobook-door` and
`chapter-audiobook`; contracts `audiobook-performance`, `audiobook-performed`, `grouped-reads`.

Character and audiobook direction previews share available-narrator resolution in `packages/client/src/lib/audiobook-narrator.ts`; chapter screens re-export it for existing callers.

Background audiobook reads: `world/provider.ts` owns reference-counted background stores
through `WorldProvider.withBackgroundWorldStore`. Acquisition/release serialize with selection,
but synthesis does not hold the navigation queue. Coordinator chapter/book reads, audiobook
reads/review and player export acquire the named world without selecting it. Returning to a
retained world reuses its store and does not run live-session recovery. Explicit Stop resolves
world/production/chapter IDs independently of selection. Shutdown and ownership loss abort work;
archiving an active owner is refused. Global audiobook activity and durable job recovery retain
their existing paths. Regressions: `test/world/provider.test.ts` and
`test/productions/audiobook.test.ts`. Requirement: user-requested background generation across
world switches (2026-10-14); navigation is no longer treated as closing the job's world under
SPEC-047 R-16. The available private spec folder is not a Git checkout, so no private amendment
commit was possible in this session.

Audio Studio (approved turn 226): client
`screens/chapter-audio-studio.tsx` composes the Cut layout, shared `EditorPanelTabs`,
`EditorSheetSlot` and `useCutLayout` around the chapter script. `audio-studio-workspace.tsx`
connects acknowledged state, source replacement review, import, audition and chapter export;
`audio-studio-timeline.tsx` shares the video pointer engine through `lib/audio-studio-gesture.ts`.
`audio-studio-library.tsx`, `audio-studio-inspector.tsx` and `audio-studio-repairs.tsx` own their panels.
`audio-studio-passage-panel.tsx` routes the existing Audiobook Timing tab to this authority.
`audio-studio-waveform.tsx` and `lib/audio-studio-waveform.ts` load bounded exact-source stereo peaks.
`production-shell.tsx` selects editor chrome for `view=audio-studio` and old `view=timing` links.
Remembered Timing views canonicalise to Audio Studio without changing world data.
`audiobook.tsx` adds the book menu entry. Contracts `audio-arrangement*.ts` own sample-domain
placement, migration and durable history. Coordinator `productions/audio-studio.ts` owns read,
source, proposal decisions and revision-checked edit commands through the audiobook record lane;
`world-chat/audio-studio-proposals.ts` stages reviewed command families through the native
conversation lifecycle, using the `get_chapter` audio-studio read section. `audio-studio-mix.ts`
streams stereo renders using `audio/stereo-wav.ts` and `stereo-loudness.ts`; `audio-studio-cache.ts`
reserves bounded disk space and protects playback files through audition/world lifetimes. `audio-studio-listening.ts`
maps the same plan to Listen, captions and web/video exports. `audio-studio-preview.ts` drains
cancelled auditions; `audio-studio-import.ts` files before revision-checked placement. Private
publication `story-review.ts` captures exact arrangements and sources, and `story.ts` renders
them through the same mixer. See [implementation scope](audio-studio.md), SPEC-047 R-185–R-194.

Manuscript reference preparation (#1944/#1948): contracts `audiobook-reference-coverage-schema.ts`
keeps the wire projection independent of world schema initialization; `audiobook-reference-coverage.ts`
resolves authored character identities and `audiobook-location.ts` projects location evidence.
Coordinator `productions/audiobook-reference-coverage.ts` reads current chapter/book preparation,
including unreadable/stale records and prompt bounds, through optional `read-audiobook-looks` coverage.
`audiobook-illustration-refresh.ts` refreshes held identities, references and quotes without provider
work or prompt edits; the coordinator issues a new proposal identity and refuses changed reference
inputs before dispatch. Client `reference-coverage.tsx` reuses folded Looks disclosures, and
`audiobook-illustrate.tsx` shows missing places, explicit Refresh, and revised acceptance. Tests:
contracts/coordinator `audiobook-reference-coverage.test.ts`, client `reference-coverage.test.tsx`
and `chapter-audiobook.test.tsx`. Existing pictures and world identity records are not rewritten.

Saved narration words checks (#2113): coordinator `productions/audiobook-words.ts` projects current
block/chapter/book coverage and compares serially through VoiceService's local plain transcription.
`audio/transcript-comparison.ts` owns the existing full source/text/engine cache, with inference
outside its short derived write. Desktop `voxa-runtime.ts` binds recognition to the healthy runtime
and managed model bytes. Client `components/audiobook-words.tsx` reuses Voice/Takes and EditorDialog;
contracts `audiobook-words.ts` carries progress and honest comparison counts. No generation flag,
take selection or acoustic word-timing record is changed. Tests: coordinator
`productions/audiobook-words.test.ts`, desktop `voxa-runtime.test.ts`, client `audiobook-words.test.tsx`.

Explicit same-file audiobook picture choices preserve the existing generation look/shot, focus and motion, and may record a separate current-look review (SPEC-047 R-98/R-103, #2125). `setAudiobookPicture` fences source/selection/look freshness; `pictureLookChanged` applies that review consistently in the existing picker and illustrated EPUB preflight. `writeAudiobook` raises reader boundary105 before the first review field.

Words/timing exclusion (#2241): the `audiobook-word-timing` coordinator handler reports an
explicit production-scoped busy reason in prepare/read/status; the existing client timing panel
shows that reason and rereads on reconnect. Turn 260; `audiobook-timing-busy.test.ts` covers both
request orders and task-owned cancellation.

Saved Words review (#2242): `contracts/src/audiobook-words.ts` owns the presentation-only
formatting classification used by counts and the existing client Words dialog (turn 261).
The shared transcript cache, raw diff, source selection and acoustic timing remain unchanged.

Tall pictures (#2164): the existing `set-audiobook-picture` command accepts `picture.tallFrom`
and routes through `setAudiobookPictureTall`, retaining its expected-Wide and catalogue checks.
Contracts `videoSegments` selects Tall for portrait output; both the client preview and coordinator
renderer pass the requested shape. A missing Tall falls back to Wide, while its focus and motion
stay with Wide. Native encoder coverage is in `productions/audiobook-video.test.ts`.

Generated artifact filing and single-artifact measurement opt into `gateOp`'s final-commit
refresh (#1794). Their final filesystem write is a journalled sidecar commit, which already
refreshes the bundle, history checks, search index and scan state. Successful completion can
reuse that refresh; failure, no-commit branches and other gate users still reconcile normally.
Per-block audiobook record writes and merge-from-current lanes remain unchanged. The synthetic
profile is `scripts/profile-audiobook-filing.ts` in the coordinator package.

Audiobook scene dividers (#1775): contracts `manuscript.ts` classifies thematic breaks outside
fenced content. Blocks, beat boundaries, request grouping and timing proposals share that rule;
`chapterParagraphs(body, true)` retains indentation for fence tracking without changing paragraph IDs.

Background audiobook preparation (#1777) routes `cast-voices` and `group-chapter-beats` through
`FsWorldProvider.withBackgroundWorldStore` in coordinator `coordinator.ts`. Their existing
progress events and stored results survive navigation; `stop-voices` resolves the active run
without the selected world's chapter list. Regression coverage:
`packages/coordinator/test/productions/audiobook-background-preparation.test.ts`.

Scene-scoped illustration treatment (#1773): contracts `audiobook-look.ts` filters recognised
scene state from derived shared mood while preserving author overrides. Coordinator
`audiobook-picture-suggest.ts` composes each proposal's `effectivePrompt`; illustration refresh
and `makeBenchPicture` require a refreshed acceptance when the composed brief changes.
Client `components/audiobook-illustrate.tsx` shows the complete brief in a collapsed disclosure.
Tests live in the existing audiobook look, picture brief, illustration and chapter-audiobook suites.

Audiobook edit anchors (#1668): contracts `audiobook.ts` relocates cast paragraph seams by
unique whole-paragraph hashes and derives `startHashes` for shaped blocks. `audiobook-beats.ts`
uses unique unchanged text to recover moved beat names. `audiobook-listening.ts` uses those
derived hashes for pictures inside joins. A picture whose words were edited keeps its key only
when the nearest matched picture on each side has not moved, so no paragraph came or went
between them; otherwise it stays saved and counted as lost, never assigned by a reused
positional key. Client and coordinator listening projections carry the derived block metadata;
no persisted schema changes.

Unassigned quotation review (#1760): contracts `prose.ts` derives advisory quotes from actual voiced blocks and reconciled narration pins, leaving changed paragraphs to Cast again. The chapter Voices panel opens client `components/quote-review.tsx` in the existing PageSheet and sends only `set-voice-pin`. Coordinator `productions/voices.ts` retains an explicit narration choice even when casting returned no line. This is neither a dialogue-completeness measure nor alias/performance-identity inference.

A picture request with an unavailable world or chapter (#1812) is rejected by the coordinator's
`make-audiobook-picture` handler through `command.failed`, before any dispatch. Client `store.ts`
folds the correlated picture/Tall rejection into the existing `audiobookAsks` failure state.

## Publications and Arke Player

Private story Publish (approved turn 224): contracts src/story-publication.ts owns settings,
review and edition messages; coordinator src/publications/story-review.ts owns fresh-source
readiness/approved prose changes and story.ts owns capture, EPUB/M4B/PDF build, retry and delivery.
Client components/story-publish.tsx is shared by Story, Audiobook and Publications. Desktop
arke:save-story-publication resolves an inventoried edition through the coordinator before a
native Save dialog. See [publications](publications.md) for file ownership and format boundaries.
Optional reading-size EPUB copies are captured by `publications/story-epub-images.ts`; the
versioned profile lives in contracts `story-publication.ts`, and `references/reading-image.ts`
shares the existing image fit with Arke Player. Original captures and older editions are preserved.

Story PDF (SPEC-058): coordinator `publications/story-pdf.ts` owns font preflight, page planning,
typesetting and independent extraction/geometry/navigation checks; `story-pdf-runner.ts` and
`story-pdf-worker.ts` isolate bounded work and terminate it on cancellation. Contracts
`story-publication.ts` owns versioned PDF settings and navigation metadata. Client
`components/story-pdf-preview.tsx` / `lib/story-pdf-preview.ts` show the actual candidate through
the authenticated media route; `lib/chapter-drafts.ts` waits for editor-owned saves before
review/creation. Desktop `story-publication-file.ts` owns the exact format/file allowlist.
Tests: contracts `story-publication.test.ts`, coordinator `publications/story-pdf.test.ts`,
`publications/story.test.ts`, `story-pdf-runner.test.ts`, client `story-pdf.test.tsx` and desktop
`story-publication-file.test.ts`; built renderer smoke `apps/desktop/scripts/smoke-story-pdf.mjs`.

On-demand story delivery: coordinator `world/undersong-release.ts` pins the public archive;
`world/story-download.ts` owns pinned single/multipart resumable archives, disk-space inspection, verification
and extraction, then `world/sample-world.ts` installs an independent copy. Contracts
`story-download.ts` owns required-space arithmetic. Desktop/dev composition supplies the descriptor.
Client `screens/settings.tsx` shows size, completion, disk space and download recovery in Settings.
`scripts/package-story-world.mts` assembles release media separately from the small test fixture;
`scripts/story-release-parts.mts` optionally slices the verified ZIP into pinned transport files.
See [story releases](story-releases.md).

Illustrated EPUB (#2033) uses `publications/story-illustrations.ts` to resolve existing block
pictures against manuscript paragraphs. Shared `placePictures` in contracts `audiobook-listening.ts`
finds unique surviving text before a reused key's joined-block fallback (#2118), preserving the
picture's metadata without reattachment. Coordinator `productions/audiobook-listening.ts`
preserves displaced picture objects when a new choice reuses their stored key (#2120), follows
unique-text destination chains, and refuses ambiguous collisions before writing; the grouping
regressions in `test/productions/audiobook-seams.test.ts` cover selection as well as placement.
`story-epub.ts` streams captured PNG/JPEG inputs
through the shared manuscript EPUB parts. The existing Publish sheet owns the explicit option;
its authenticated preview reads only inventoried edition media. Regressions live in
`test/publications/story-illustrations.test.ts`, `story-routes.test.ts`, contracts
`story-publication.test.ts` and client `audiobook-export.test.tsx`.

Ready EPUB editions (#2062) expose Preview EPUB from `StoryEditionFiles`, in both the
world-independent Publications library and Publish. The shared `StoryBookPreview` reads only
`preview-page` and captured media; its read-only `PageSheet` does not open a world or recreate
an edition. Tests: client `audiobook-export.test.tsx` and coordinator
`publications/story-illustrations.test.ts` (source world removed after capture).

Audio-only story publication fingerprints exclude chapter pictures, look/own-look choices and their shared update timestamp; all other narration fields and the existing resolved blocks/mix/arrangement, text, metadata, rights and media identities remain checked in `publications/story-review.ts` (#2122, SPEC-048 section2.11). Illustrated outputs retain picture dependencies; coherent capture and immutable ready-edition verification are unchanged.

Arke Player (SPEC-058, SPEC-059; turns 233–236): contracts `world-package.ts` reads world packages
(schema 4 is a part of new chapters), listening documents and guides (version 2 has teasers),
against Arke Player's own shared fixtures; `arke-player-release.ts` says what each release held and
what a part may hold next; `world-guide.ts` is the Guide record and the guide document. Coordinator
`productions/arke-player-export.ts` makes an edition or a part, `world-package.ts` writes and reads
the ZIP back, `world-guide.ts` keeps the Guide and its teasers and packs the guide, and
`arke-player-guide-export.ts` makes the guide alone. Client `components/arke-player-export.tsx` is
the Export sheet's Arke Player kind with Release; `screens/world-guide.tsx` and
`world-guide-teasers.tsx` are the Guide page. See [publications](publications.md).

Stories for Arke Player (SPEC-058 R-79 – R-81): contracts `world-package.ts` also reads schema 6, an
interactive story published alone, and its `arke-story` document (`readStory`). `story-document.ts`
compiles a production's routing and the clips or beats the export resolved into that document
(`compileStoryDocument`), and walks every route through it with SPEC-063's evaluator
(`storyRoutes`). These fixtures are the Studio's, not the Player's:
`packages/contracts/scripts/story-fixtures.ts` writes `test/fixtures/world-package/story/`, which
arke_world copies, and the contracts test fails until they are regenerated after a change to
`story-state.js`.

A film's package (schema 8, SPEC-058 R-104 – R-108) is `productions/film-player-export.ts` with contracts'
`readFilm`; `packages/contracts/scripts/film-fixtures.ts` writes `test/fixtures/world-package/film/`, which
Arke Player copies. It is made from a finished MP4 and a spec of what the Cut does not say, through
`scripts/export-arke-player.mts --film`; nothing in the app offers it yet.

Export → Arke Player for a story (SPEC-058 R-89; turn 245): coordinator
`productions/story-export.ts` reads an interactive movie or a visual novel through the web
package's own resolvers (`resolveMovieScenes`, `resolveBeatScenes` in `interactive.ts`), counts and
blocks it for the sheet (`readStoryExport`, answering `read-story-export`), and makes the schema 6
package (`exportStoryPlayer`, reached through `export-arke-player`), each clip measured by
`media/mp4-info.ts` and shipped as made or re-encoded. Contracts `story-export.ts` holds the sheet's
state, its blockers and the read-back line. Client `components/story-export.tsx` is the Export sheet
on the Branch Map: Web package and Arke Player. `scripts/export-arke-player.mts --story` makes the
same package from a copy of a world.

The shared beat resolver captures cache-job state and revalidates each prepared voice plan
under the export gate. A cache or job change refuses the whole export before files are written
(#1378); it never combines scenes from opposite sides of voice preparation finishing.

Creator publishing (#2391): contracts `creator-publishing.ts` defines confirmation and
receipt DTOs; coordinator `publishing/` owns optional OIDC sign-in, frozen Player ZIPs,
fixed-origin transport and durable resumable requests. Desktop `aonik-publishing.ts`
composes protected storage and browser handoff. Client `components/creator-publishing.tsx`
is shared by export results and Publications. Its host/human-only wire events never
enter world changelogs. See [configuration and qualification](aonik-publishing.md).

The disabled `.github/workflows/aonik-catalogue-mirror.yml` is the optional
single-writer handoff for installed Players' GitHub Release feed (SPEC-058 R-102).
It pins AONIK's release-mirror composite action; its repository job token is never
part of the desktop adapter. Production activation has separate owner gates.

## Audio drama sound design

Every conversational or paired-agent episode script proposal passes through `application/conversation-runs.ts` and `productions/drama-sound-design.ts` after scope, receipt and base-hash checks (SPEC-057 R-77a). The sound designer reads the whole pinned chapter, earlier cues, reveal limits and the current draft. `drama-listening-review.ts` verifies ordered scene coverage, ambience endpoints at position changes and specific findings. The writer repairs the score and performances together. Both reads receive the author's listening brief, with a machine-checked narrator word ceiling when the author has agreed one. A fresh review checks the resulting draft. Unresolved findings or an unavailable reviewer prevent staging. Direct author edits keep their existing save path.

Cue designs travel in the score at world schema 168. Contracts `drama-sound-plan.ts` compiles the ensemble prompt and separate mix placements from the score. In the Script menu, **Download sound plan** exports them by scene and spoken block. Arke's `get_chapter` Audio Studio read also returns each listening target and its resolved clip or surrounding lines when a timing is available. A listening target is script evidence until someone checks that stretch of audio. Tests live in coordinator `test/productions/drama-sound-design.test.ts`.

## Graphic novels

`packages/coordinator/src/productions/graphic-novel.ts` owns `checkComicTake` for whole-page
takes. It commits the lettering and picture reviews together after checking the generation's
script fingerprint. `graphic-novel-check.test.ts` covers cancellation, edits during a check
and the relationship between extra words and their visual clearances.

Graphic-novel setup and Pages share client `components/comic-model-choice.tsx`, which offers
eligible lettering models. Page quotes and generation resolve the production's image choice
before the app default, independently of the world's image choice (issue 2250).
The contracts helper `comicPilotChapter` resolves setup's optional `pilotFrom` source number
for the plan, review and first drafting ask. Older plans use their first row; explicit selection
raises the world reader boundary to 120 before its setup is written (issue 2252).

Graphic-novel preview planning (#2253): `coordinator/src/productions/setup-brief.ts` honours
the requested chapter scope without preloading every chapter's beats; `setup.ts` requires a
current full-read receipt for each planned source chapter. Existing plan/create UI and schemas
already support a subset; other adaptation kinds retain their whole-story requirement.

Comic lettering observations (#2219): `scripts/measure-comic-lettering.mts` reads the portable
comic documents without opening or changing a world. It reports current-script retained-take
rates and source digests, while keeping qualification explicitly unestablished. See
[measurement limits, invocation and the separate GPT Image trial](comic-lettering-measurement.md).
The [English trial record](../../packages/providers/measurements/codex-image-en.jsonl)
keeps the prompts and per-attempt outcomes alongside the provider catalogue.

## Choosing local speech (#2875)

Settings → Engines → Local speech selects the host backend with
`set-speech-backend`. Pipecat uses the Arke-managed Windows x64 runtime, converted
Faster Whisper dictation model and separate GGML measured-timing model. Voxa keeps
its personal executable and arguments for rollback. Host reconfiguration is serialized.
`commands/setup.ts` owns backend selection; dictation and read-aloud retain their
existing service paths. `engine-panes.test.tsx`, `dictation.test.tsx`,
`studio-dictation.test.tsx` and coordinator `voice/backend-settings.test.ts` cover
selection, model/control wording, preference retention and unsent editable text.

## Live creative conversation (#2876)

Client `components/voice-conversation.tsx` opens a separately consented live mode
in World Chat; `lib/voice-capture.worklet.js` emits bounded 16 kHz PCM frames.
The authenticated coordinator wire carries transient audio only to its captured
requester. `application/voice-conversation.ts` captures world/conversation/model
and local narrator; `voice/conversation.ts` owns the private speech WebSocket.
`world-chat/voice-turn.ts` uses ordinary exclusive run admission and flushed
history. Its confined voice-companion role cannot create proposals or accept,
dispatch or spend. Interrupted streamed words remain a cancelled written reply.
Python `runtime/live.py` owns local VAD, turn aggregation, STT, interruption and
Kokoro; it receives no cloud credential or world access. The cloud call remains
in the existing native harness adapter. Backend switch, world/conversation change,
focus loss, connection loss and End voice release capture/playback. Skip speech
and Interrupt reply are separate controls. Final text is acknowledged after its
history append; incremental audio is transient.


## Background voice lookups (#2877)

`voice/background.ts` owns bounded operation lifetimes and flushed intent/outcome
in the existing World Chat journal (schema boundary 127). `voice/background-tools.ts`
exposes admission/status/targeted cancellation to the foreground role.
`voice/background-worker.ts` uses a separate confined native voice-worker session
and captured-world read leases for canon/sheet retrieval; it has no native files,
web, mutations or recursive delegation. `application/voice-background.ts` retains
the provider's store until native work and its terminal write drain.

`application/voice-conversation.ts`, `voice/conversation.ts` and Python `live.py`
coordinate an idle offer/ready/durable-claim/commit handshake. A pending user turn
wins; one speech attempt is recorded before sending and is never replayed.
Written terminal outcomes remain available after leaving voice, with live-delivery
metadata preventing ordinary automatic Read replies from speaking them later.
`components/voice-background-activity.tsx` keeps targeted cancellation available
in the originating conversation after microphone capture ends. Recovery records
unconfirmed operations as unknown and never dispatches them again.


## Packaged Pipecat rollout (#2879)

Desktop `managed-speech.ts` chooses Pipecat for a new qualified x64 profile unless
an explicit external Voxa command or ARM emulation directs otherwise. `AppSettingsFile.initializeSpeechBackend`
creates that first settings file under the existing serialized mutation owner;
existing profiles are read without rewriting their backend or other preferences.
The legacy option remains during rollout. Provider `clients/sidecar-health.ts`
uses the injected private speech client with each provider's health deadline;
the general provider transport never receives the speech capability.
Python `decoder.warm_decoder` probes the separate FFmpeg before recognition
readiness. Failure preserves synthesis and names the unavailable decoder.
`speech-runtime-files.mjs` removes four unused ARM package-manager launchers from
the x64 assembly before manifesting; verification refuses them before packaging.
`prepare-speech.mjs` carries batch/live/desktop
smokes inside the private runtime; `verify-speech-runtime.mjs` requires them and
the exact bundled offline VAD/turn assets. `smoke-live-capture.mjs` exercises the
real component/worklet, native permission policy and capture teardown on a
sandboxed Electron file page with a synthetic device. Human microphone and echo
qualification is tracked separately in [the acceptance matrix](pipecat-qualification.md).
`smoke_desktop.py` launches the packaged app with a fresh owned profile and minimal
environment, exercises host synthesis/dictation and verifies exact child exits
through retained Windows handles. Recovery-ledger rows alone do not prove a leak.

Manual sheet creation (#2811, turn 281) carries explicit manual/AI intent from `NewSheetScreen` through `lib/store/canon.ts` and the create-sheet-from-sentence frame. Coordinator creation keeps manual sketches reviewable without starting a model, while AI seeds retain their draft gate. `AppSettingsFile.setOnboarding` sets only Story writer; ordinary roles use existing writer inheritance and explicit overrides remain. Checks: coordinator `harness/model-routing`, `setup/onboarding`, `sheet-inline-decisions`; client `sheet-inline-decisions`; `scripts/smoke-manual-sketches.mjs`.

Production navigation (#2806, turn 281) uses `productionPages(shape, options)` for both rail and phone destinations. Its rail option retains episodic Takes; its source option adds audio-drama Adaptation. `ProductionLayout` retains counts, active rules, child trees and generation lenses. Native checks: `scripts/smoke-production-navigation.mjs` and the existing production-layout smoke.

Voice-upload confirmation (#2821, turn 283) uses `components/editor-dialog.tsx` from
`components/remote-voice-upload-confirmation.tsx`; its scoped CSS keeps long notices
scrollable with reachable actions. The shared modal owns stacking, keyboard containment
and focus return. `screens/world-sheets.tsx` supplies a current return target because
Preparing temporarily replaces the section's read button. Consent and request ownership
remain in the existing hooks/store. Checks: `scripts/smoke-voice-upload-dialog.mjs`,
client `remote-voice-upload`, `read-aloud-narrator`, `page-read` and `voice-line` tests.

A scene's place in the song (issues 3100, 3101): `songWindow` is an optional field of the setup
scene (contracts `production-setup.ts`) and of the scene record (`scene.ts`), defined beside the
spine in `spine.ts` with the pure reads of it. Coordinator `productions/setup-brief.ts` asks Arke
for it, `setup-plan.ts` carries it onto the created scene, and world schema 145
(`productions/scene-record.ts`) fences both. The spine command `mark-sections-from-scenes`
carries no markers: `applySpineCommand` in `productions/spine.ts` reads the scenes for it. Client
`lib/song.ts` holds the scene's line (the scene header and its row in Scenes) and the Cut's
offer. Checks: contracts `song-window`; coordinator `productions/scene-song-window`; client
`scene-song-window` and `production-setup`.
