# Working in this repo

An npm workspaces monorepo — `packages/*` and `apps/*` — on Windows, shipped as an Electron
desktop app. This file covers the things that have actually cost sessions time here. It is not a
tour of the architecture. Start with [AGENTS.md](AGENTS.md) and the
[developer code map](docs/development/code-map.md) for navigation, then the relevant spec.
This file is the shared operational reference for all coding agents; keep these rules here
rather than duplicating them in package guides.

## The specs are not in this repository

The code is public under AGPL. The specification set is not: the master spec, the capability
specs, the ADRs and one internal architecture note are a **private git repository of their own**,
`github.com/michaeljosiah/arke-studio-specs`, cloned beside this one:

```
C:\Users\mjosi\source\repos\arke-studio-specs        # or wherever ARKE_PRIVATE_DOCS points
  specification.md                                   # the master spec
  specifications/NNN.<slug>.md                       # SPEC-001…
  decisions/                                         # ADRs
  architecture/character-audio-foundation.md         # the one private architecture note
```

The line is *design record* versus *explanation of what is built*, not "internal" versus
"external". `docs/architecture/` is public and stays in this repository — those guides describe
the shipped product to a reader without a background in code, and the open source is less useful
without them. Its one exception is `character-audio-foundation.md`, integration and recovery
notes for a half-built subsystem, which lives with the specs.

**Nothing links the set into a checkout.** Read a spec from the sibling repository by path;
cite it in code, commits, issues and PRs by id — `SPEC-020 R-13` — never by a repository path,
which resolves for nobody. `node scripts/private-docs.mjs` prints where the set is, its HEAD and
whether it holds uncommitted edits; `--check` is the guard that nothing sits at the old linked
paths (`docs/specifications/`, `docs/decisions/`, `docs/specification.md`,
`docs/architecture/character-audio-foundation.md`) in a checkout that does not track them. Those
paths stay gitignored so a stray copy can never commit.

**An amendment is a commit in the private repository**, made in the same session as the code it
belongs to, with a message that names the PR. That is the whole discipline, and it buys what the
old arrangement lacked: `git log` answers who changed a spec, `git diff` shows a session's
amendments, a deleted file is `git checkout -- <file>` rather than a recovery, and a design-turn
collision is a merge rather than a mystery. Run `node scripts/private-docs.mjs` after a session
that amended a spec; an uncommitted edit there is exactly as fragile as the folder used to be.

Why there are no links any more, so nobody reintroduces them: from 2026-09-09 to 2026-09-13 the
set was a OneDrive folder junctioned and hard-linked into every checkout. Git reaches through a
junction, so a checkout moved onto a pre-2026-09-09 commit wrote its tracked specs over the
private set — twice — and the recovery from the first time regressed eleven specs to older
tracked copies; a `del 044.*` during a renumbering deleted SPEC-044, which no history held; and
every fresh worktree started with dead links. Everything was restored on 2026-09-13 from a
readiness-audit snapshot and session transcripts (the first commit of the private repository
says what came from where), and seven lines added to SPEC-044 between 2026-09-10 12:30 and
2026-09-11 04:26 are the one thing not recovered.

**This removes the specs from the tree, not from history.** Every version up to 2026-09-09 is
still reachable in a normal clone (`git show <commit>^:docs/specification.md`), and a fork taken
before that date holds a complete copy that no change here can reclaim. Rewriting 1,766 commits
would break every clone and all 47 published releases and still would not reach that fork, so
the history is deliberately left alone. What the arrangement buys is that everything from
2026-09-09 forward is private — which for documents still being written is where the value is.
Do not repeat the claim that the specs "were never public"; say they are no longer published.

Checkouts on branches from before 2026-09-09 still track the old spec files; they are stale
copies, not the set, and nothing reads them. Never check such a branch out in a checkout that
has any link into the private set — there are none now, and `--check` is how to be sure.

Do not resolve a `SPEC-nnn` citation by guessing when the specs are absent. Roughly two thousand
of those citations sit in `packages/`, they are the only record of why a great deal of this code
is shaped as it is, and a confident reconstruction of a spec you cannot read is worse than
saying you cannot read it.

## Never hand-roll branch or worktree deletion

Use `/cleanup`, or `node scripts/prune-merged.mjs` directly. Dry run is the default.

A session once tidied branches by improvising `git branch -D` and `git worktree remove` loops. The
branch half was right — every deletion verified merged, every SHA recorded. The worktree half took
a live worktree holding uncommitted work on an unmerged branch, and that work was gone. The script
gates both halves on the same question and gates worktrees twice, because "merged" says nothing
about the files sitting in the directory right now. If it declines to remove something, that is
the tool working; do not reach past it for raw git.

## Worktrees

Claude worktrees live at `.claude/worktrees/<name>` — **inside** the repo. Two consequences:

**They have no `node_modules`.** Cross-package imports resolve upward to the main checkout, whose
`@arke-studio/*` entries are junctions into *its* packages — so a worktree can typecheck and test a
different branch's source while reporting green. Before trusting any cross-package result, add
worktree-local junctions (PowerShell, not `mklink` through Git Bash, which silently creates
nothing):

```powershell
New-Item -ItemType Junction -Path "$wt\node_modules\@arke-studio\<pkg>" -Target "$wt\packages\<pkg>"
```

That junction is also why `git worktree remove` fails on a worktree that has one: git deletes the
target first, cannot read the dangling link, and stops with the tree deregistered but ~330 MB of
`node_modules` still on disk — a folder that now resolves to `main`. `prune-merged.mjs` finishes
those off; do not reach for `Remove-Item` yourself.

**Eviction is silent.** If another session removes your worktree mid-task, nothing errors: the
`.git` file vanishes, git walks up, finds the main checkout, and every later command operates on
`main`. A commit from that directory lands on main. Detect it with `git rev-parse --show-toplevel`
— if that is not your worktree path, you have been evicted. Worth running before any git write
after a long gap, or the moment a git result looks unfamiliar. Push early: the pushed branch is the
only thing eviction cannot touch.

## The stash stack is shared

Every worktree and the main checkout share one stash stack, and sessions run concurrently. Never
use bare `git stash` / `git stash pop` — you can pop another session's work. Prefer a temporary WIP
commit. If you must stash, tag it (`git stash push -u -m "<unique-tag>"`), capture your entry's SHA
from `git stash list`, and restore with `git stash apply <sha>`, never `pop`.

## Checks

```
npm run lint        # oxlint packages apps scripts, after the repo's own text checks
npm run typecheck   # two programs side by side: every Node workspace (tsconfig.node.json), and the client
npm run build       # client and desktop build
npm test            # node --test per workspace
```

`npm run typecheck -w <dir>` still checks one workspace alone. A new Node workspace, or a changed
`include`, goes into `tsconfig.node.json` too; `scripts/ci-test-plan.test.mjs` fails until it does.

`npm run typecheck`, the gate, runs **TypeScript 7** (the `typescript-7` alias, issue 2825): about
twice as fast, and native. Everything else stays on 5.9 — editors, `npm run typecheck -w <dir>`,
and the engine build, whose `dts-bundle-generator` needs the JavaScript API 7 does not have. So
`typescript` is 5.9 and must not be bumped to 7. One trap: both install a `tsc` command, and the root
`node_modules/.bin/tsc` is 7's, so a bare `npx tsc` at the root runs 7. The scripts never use it.

CI runs lint, typecheck and build once, on ubuntu-latest, in a job beside the tests, and the tests
on **both** windows-latest and ubuntu-latest: the coordinator in eight shards on Windows and four
on Linux, plus a separate other-workspaces job per platform, each with a 30-minute ceiling. A pull
request that changes only client files no coordinator test reads skips the coordinator's jobs
(`scripts/ci-scope.mjs`); a push to main runs everything. `CI passed` needs every job and stands for
them all. Typecheck used to ride on shard
1 of both platforms, 9.5 minutes each, and took Windows shard 1 to the ceiling on 2026-10-23. The
other workspaces outgrew their former place alongside shard 2: on 2026-10-17 that combination
exhausted the ceiling without a failed test. The four-way Windows shard 2 reached the ceiling
again while tests were passing on 2026-10-27; eight automatically discovered shards split that
work without extending the ceiling or silence guard. Three things run elsewhere, each named in
`scripts/ci-test-plan.mjs` or its workflow: the Production Chat film runs only in its own job
(the shards skip it by name), and the effect benchmarks (`effects.yml`) and the engine's package
check (`engine.yml`) run on main and on pull requests that touch what they cover. Windows jobs
turn off Defender's real-time scanning first. A step that prints nothing for ten
minutes is killed as hung — that, not the
ceiling, is what catches a leaked watcher, so a red check means something failed rather than that
the runner was busy. The two numbers are coupled: the guard only reports first while pre-Test work
plus the Test step plus ten minutes fits inside the ceiling, so move them together. Each run prints
the longest silence it actually saw, which is how you tell whether ten minutes still holds — and
measure over days, not hours, or you will sample a quiet afternoon and set the number too tight.

- **`tsx` does not typecheck.** A green `npm test` proves nothing about types. Run `typecheck`
  after your last test edit, not before.
- **Local green on Windows is not green.** The Linux job catches path and case assumptions — a
  `/`→`\` swap before `path.join`, a wrong-cased import — that Windows accepts silently.
- **Client tests need `cwd = packages/client`.** Run from the repo root they all fail at once,
  which reads as a catastrophic regression rather than a wrong directory.
- **There is no formatter.** The codebase is hand-formatted to a house style; prettier was removed
  (issue 2788) because it would have rewritten 2,496 files. Match the file you are editing.
  `oxlint` is the gate.
- A test file that hangs freezes the whole runner's log while later files keep running, so a
  frozen tail is not necessarily a dead run.

## Character audio foundation (issue #117)

Shared audio contracts live in `packages/contracts/src/audio.ts`; local preparation, QC, rights,
transcript comparison and clearance live in coordinator `src/audio/`. Reuse them for #255/#111;
do not introduce performance persistence as a prerequisite for a character sample. Desktop audio
and video QC share the bounded process runner. Consumer UI and automatic route transport are
separate work. Read the integration/recovery notes (`architecture/character-audio-foundation.md` in the private set)
before adding a consumer, particularly frozen candidates, current rights and conservative cleanup.

## Harness dependencies (issue #828)

Harness dependencies (issue #828): concrete adapter imports under coordinator/src belong only in
`harness/v2-launch.ts`, the shared desktop/dev composition module. The package intentionally
depends on both adapters; Coordinator itself consumes contracts. Credential-environment policy
lives in contracts (`harness-env.ts`). The dev entry stays here, so providers and voice are runtime
dependencies. See SPEC-005 §1.1; do not remove these dependencies based on the historical AR-2 audit.

## World ownership checks (issue #827)

World ownership (issue #827): preserve the disk identity checks in WorldStore/Committer and the
three-failure heartbeat cutoff. Ownership loss disables writes until reopen; do not retry under
the old claim or remove a successor's lock. These checks are not an atomic fence. See
ADR-002's desktop decision (issue 827, 2026-09-05) and SPEC-002 §2.9 for the retained
stale-reclaim policy and local-filesystem support limits.

## Journal flush boundaries (issue #826)

JobJournal, LedgerFile and ProviderCallStore use `appendFlushed` inside their existing WriteQueue:
write, file sync, close, then acknowledge. Preserve this order before external side effects.
Repair/compaction replacements must also sync their file. Never retry an uncertain append or
infer that a rejected write proves no charge occurred. ChangeLog is unflushed diagnostics.
See SPEC-009 §2.2.1 (supported crash model)
for the crash model, directory-persistence limits and measured cost before considering batching.

## The coordinator session is authenticated (issue #825)

Loopback is an address, not authorization. `Transport` requires a fresh 32-byte capability for
WebSocket hello and every media GET. Missing or wrong credentials close the socket before any
snapshot or command, or return HTTP 401. Refusals are logged without credentials. There is no
unauthenticated fallback, including when constructing a Coordinator without explicit transport
options: `start()` returns its generated token alongside the port for trusted host/test callers.

- **Desktop:** main mints the capability and sends it over private startup IPC. Preload adds it
  to hello and exposes only sanitized startup state. Main attaches media authorization headers
  only for the current window and coordinator endpoint. Never expose the token through the
  public bridge, renderer URLs, process arguments, snapshots or logs. Keep header removal on
  redirects to other endpoints.
- **Origins:** Electron's file page sends `file://` on WebSocket handshakes and `null` on media
  fetches. Both are explicitly allowed and both still require the token. Development windows
  use their configured HTTP origin. Do not restore wildcard CORS or mistake an Origin check
  for authentication.
- **Browser development:** start `dev:coordinator`, then `dev`, and open Vite's **Arke session**
  terminal link. The URL fragment supplies the capability; the browser removes it from the
  address bar and stores it for that tab/endpoint. Media uses a query credential in this mode
  because there is no isolated preload. Restart Vite for a fresh link after a coordinator
  restart. Custom ports/origins are documented in [CONTRIBUTING.md](CONTRIBUTING.md).
- **Remote browsers:** the coordinator stays on loopback. Another device reaches it only through
  a TLS proxy (Tailscale Serve): a `wss:` `VITE_ARKE_WS`, an `https:` `ARKE_DEV_ORIGIN` and the
  loopback `ARKE_DEV_LOCAL_WS` it forwards to. Do not add a non-loopback bind or accept a remote
  `ws:` or `http:` end: either puts the capability, or a page that reads it, on the wire. Only an
  accepted proxied session widens Vite's allowed hosts and the page policy, for that one origin
  and server, and narrows `/@fs` to the client, contracts and `node_modules`. The built page
  keeps its loopback-only policy. The proxied dev page also permits `blob:` in `worker-src` so
  Vite can reconnect after a dropped socket. In a worktree the `@fontsource` packages resolve to
  the main checkout; both modes serve those folders and nothing else outside it, or the client draws in
  Segoe UI.
- **Remembered remote devices (#1311):** desktop owns a separate loopback gateway over its
  existing coordinator. Owner controls stay on trusted desktop IPC. Paired browsers use
  individual Secure/HttpOnly cookies; only proof hashes persist, with expiry and revocation.
  The gateway supplies the process capability privately and rechecks device authorization.
  Only the served copy of the built client gets the remote CSP; the Electron file page is
  unchanged. Never publish a shared capability, add pairing controls to network commands,
  or start a competing coordinator. See SPEC-001 §2.5 and the remote-access guide.
- **The dev handoff is private:** `.dev/transport-<port>.json` must remain gitignored and denied
  by Vite's filesystem-serving rules, including `/@fs` and raw/import requests. Never put the
  token in public HTML, a bootstrap endpoint or a build-time `VITE_*` variable. A public token
  handoff would recreate the unauthenticated service this fix removes.

For transport changes, preserve snapshot/reconnect sequencing and authenticated media ranges.
The relevant regressions are coordinator `test/transport.test.ts`, desktop
`test/transport-auth.test.ts` and `test/preload-auth.test.ts`, and client
`test/dev-session.test.ts` and `test/dev-session-server.test.ts`. Run client tests from
`packages/client`. Check an actual sandboxed Electron **file page**, not only a data URL or a
mock: the differing origins were caught by that smoke check. Typecheck after test edits.

Implementation entry points: coordinator `src/transport.ts`; desktop `src/transport-auth.ts`,
`src/main.ts` and `src/preload.ts`; client `dev-session-plugin.ts` and `src/lib/dev-session.ts`.
The product-level explanation is in [the architecture guide](docs/architecture/the-program.html).

## Publishing a world to Arke Player

For illustrated narration, assess the image holds, not just the image count. Use recorded take
lengths when available; keep estimated sentence anchors labelled honestly. After narration and
again on the exported listening plan, review the opening, every picture-to-picture interval and
the final hold. Report the longest holds and their story purpose. A 30–60 second still is a useful
starting point; review holds over 75 seconds, without making that a mandatory cut or image quota.
Let the passage's action, emotional turns, suspense, humour and intended stillness set the pace.
Additional views must add a supported reaction, detail or change of focus, preserve reveal timing,
and avoid near duplicates. Portrait variants and unverified camera motion do not count as new
moments. A count or chapter-wide average alone does not establish sufficient visual coverage.

Arke Player's Available list and its `Update` come from one list of worlds, shipped in the app and
fetched from the public ArkeStudio release `arke-player-worlds` (SPEC-058 R-29 – R-36, Player P9
and P12). A new edition of a world is published in four steps across both repositories; the Player
half is in ArkePlayer's CLAUDE.md and `docs/world-package.md`. **Ask the owner before any public
upload.**

**AONIK cutover (SPEC-058 R-102):** the manual release steps below describe the legacy
authority until the owner activates AONIK production publishing. Once that cutover
is approved, only `.github/workflows/aonik-catalogue-mirror.yml` may update the
`arke-player-worlds/catalogue.json` release asset, under its shared single-writer
concurrency group. Do not run `gh release upload --clobber` alongside it. New
editions go through private AONIK verification and exact independent review.
The workflow is disabled by default; adding it does not change the current feed.
See [the handoff](docs/development/aonik-publishing.md#legacy-player-feed-handoff-spec-058-r-102).

1. **Export from a copy, never the live world.** Copy the world — the latest story release's import
   (`D:\ArkeStoryPublicImport-<date>-<r>\app\worlds\<slug>`), never the author's live world or a
   release's `source/` — to a folder on a drive with room, leaving out `exports/`. C: is often
   nearly full here; use D:. Then run the Studio's own Export → Arke Player on it:

   ```
   ARKE_STUDIO_VERSION=<x.y.z> npx tsx scripts/export-arke-player.mts <copy> <production-id> "<…\Programs\Arke Studio\resources\ffmpeg\ffmpeg.exe>"
   ```

   It reads the package back with the shared readers before naming it
   `exports/<slug>-player-<UTC date>.zip`. A world with a public Guide makes schema 3; one without,
   schema 2, which every Player reads. Use the installed app's ffmpeg: winget's on PATH has crashed
   on exports. A world with a public Guide also gets its guide alone (SPEC-059 R-10) — the same
   command with `--guide-alone` in place of the production id, making
   `exports/<slug>-guide-<UTC date>.zip` — so it can be explored before it is installed. Add
   `--cover <world-relative file>` for the production's own picture, as Publish's cover gives it
   in the app: the script cannot read Publish, and without it Listen shows the world's key art.
2. **Check it as the Player reads it**: arke_world's `readWorldPackage`, and `pin_world` (below),
   which refuses a package the Player would.
3. **Upload it under its new name** to the world's public story release
   (`gh release upload <tag> <zip> --repo michaeljosiah/ArkeStudio`). Never replace a published
   package: phones pinned to it would refuse new bytes. Never mark a release that is not an app
   release Latest: the Studio's updater reads Latest.
4. **Pin it and publish the list** from ArkePlayer: `dart run arke_world:pin_world <zip> <url>`,
   paste the pin into `apps/arke_player/assets/worlds/catalogue.json` (a guide alone's pin as the
   world's `guide`, beside its `package`), raise its `serial`, commit,
   and `gh release upload arke-player-worlds apps/arke_player/assets/worlds/catalogue.json --clobber
   --repo michaeljosiah/ArkeStudio`. Installed phones show `Update` within a day.

**New chapters as a part** (SPEC-058 R-43 – R-56, turn 236): the same four steps with `--part
<chapter ids, comma separated>` (and `--day`/`--next` for the author's schedule) in place of a whole
export. A part follows the newest edition in the copy's `exports/`, so copy the published edition's
ZIP and its `.zip.json` record — and any parts already after it — into the copy first. It makes
`exports/<slug>-part-<UTC date>.zip`; upload it under that name, pin it as a part with ArkePlayer's
`pin_world` (its docs say how), add the pin to the world's `parts`, raise the `serial`, and publish
the list. Installed phones fetch a part on their own over Wi-Fi; a new whole edition gathers the
parts and empties the entry's `parts`. A Guide with teasers exports guide version 2, which Players
from before ArkePlayer PR #11 refuse, with the package carrying it: publish one only once phones
have that Player.

**A story as a package of its own** (SPEC-058 R-79 – R-90, turn 245): an interactive movie or a
visual novel goes out by the same four steps with `--story <production id>` in place of the
production id (`npx tsx scripts/export-arke-player.mts <copy> --story <production id> <ffmpeg>`,
`--size` for a novel's pictures, `--cover`/`--tall` for its covers), or from the Branch Map's
Export → Arke Player. It makes `exports/<production-id>-story-<UTC date>-<export id>.zip`, schema 6 and alone,
read back with every route replayed, and is blocked as the sheet is — every choice walked in
preview, a clip or picture for each reachable scene. The script carries the voices already prepared
for the table read and makes none: the characters' always, the narration only with `--narrator
designed:<voice id>:<revision>`, the world's designed voice the app's narrator read it in (the
script cannot read Settings, and refuses anything but a designed voice of that world). Its reads
are cached by the Gemini model the narrator read it in: add `--narrator-model <model>` when that is
not the model the voice was made in. The script prints how many narration lines went voiced;
without `--narrator` they go as text. Upload it under that name
to the world's story release, pin it with ArkePlayer's `pin_world`, paste the pin on the production
as `story` — never `package`: a Player of revision 11 installs every production `package` and would
fetch a story it cannot read — raise the `serial`, and publish the list.

**A graphic novel as a package of its own** (SPEC-064 R-50, R-51; Player P20): the same four
steps, made from the Pages screen's Export → Arke Player (or `exportArkePlayer` on the production).
It makes `exports/<production-id>-comic-<UTC date>.zip`, schema 7 and alone: one `arke-comic`
document and each accepted page, read back before it is named, and refused while any page is not
accepted or its lettering not cleared. Upload it under that name, pin it with ArkePlayer's
`pin_world`, paste the pin on the production as `comic` — never `package` or `story`: an older
Player would fetch what it cannot read — raise the `serial`, and publish the list.

**A film, or an episode of a series, as a package of its own** (SPEC-058 R-104 – R-108; Player P30):
the same four steps, `npx tsx scripts/export-arke-player.mts <copy> --film <spec.json> <ffmpeg>`. The
spec is the film the Cut's Export already made and what it cannot say: its chapters' starts, where its
titles run, its series and number, the book chapter it reaches and who is in it
(`FilmPlayerSpecSchema` in coordinator `src/productions/film-player-export.ts`). Every file it names is
the copy's own, and a copy of the world's records alone is enough — leave the media out. It makes
`exports/<film id>-film-<UTC date>.zip`, schema 8 and alone, read back before it is named. Upload it
under that name, pin it with ArkePlayer's `pin_world --production`, and put the printed `film` and
`series` on a listed production of its own — never `package`, `story` or `comic` — with the series named
once on the world. The list's `docs/world-package.md` in ArkePlayer shows the shape. An episode that an
older Player must still play keeps its `story` beside its `film`. Raise the `serial`, and publish the
list.

**A picture comes with the list** (SPEC-058 R-63 – R-67): a world's key art, a story's wide cover
(16:9) or its upright cover (2:3), new or changed, needs no app release.
1. Upload it under a name of its own, `<world id>-<keyArt|picture|tall>-<yyyymmdd>.<ext>`, to the
   same `arke-player-worlds` release. Never replace one: a pinned phone would refuse new bytes.
2. `dart run arke_world:pin_picture <file> <url>` from ArkePlayer prints its pin. Put the pin under
   the entry's `pins` (`keyArt` on the world; `picture` and `tall` on the production), raise the
   `serial`, and publish the list.
3. Leave `picture`, `tall` and `keyArt` as bundle paths. Released Players read them as text, and
   an object there would make them ignore the whole list.

Phones fetch pinned pictures with the list, on any network. Players from before ArkePlayer PR #15
keep their bundled pictures.

## Pull requests

Branch, push, raise the PR, then comment `@codex review` on it. Automated code review is capped
at three rounds per PR, including previously completed rounds; a new push does not reset the
count. Stop sooner when a round returns no P1 findings. Address returned P1s, but do not request
a fourth round; report any unresolved P1s rather than treating the limit as approval to merge.
Tests and CI remain independent gates. `CI passed` is the one check that stands for every CI job,
but until the owner makes it a required check in the repository's settings, `--auto` merges
immediately — poll CI yourself before merging rather than trusting auto-merge to gate. Once it is
required, merge with `gh pr merge --auto --merge` (never `--delete-branch`), and update this paragraph.

`gh pr merge --delete-branch` switches your checkout to main, and commits made there afterwards
skip PR review entirely. Prefer merging without it and cleaning up separately.

## House style

Comments explain *why*, in prose, at the point where the reasoning is non-obvious — usually the
failure that motivated the code. Match the density and voice of the file you are editing rather
than a general standard. On-screen copy is the opposite: labels over sentences, and drastically
plainer than the prose in comments and specs.
