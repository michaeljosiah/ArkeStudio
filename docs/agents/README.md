# Arke Studio for agents

This guide is for an AI agent (Claude Code, Claude Desktop, Codex, OpenCode) that a person has
connected to their Arke Studio, and for the person connecting it. It says what Arke is, how to
connect, what an agent can do, and the rules it works under.

To share reusable instructions with writers, see the [extension workshop](../extensions/workshop.md).
An installed pack does not pair an agent.

## Add a continuity check

Pairing a client and allowing a tool are separate choices. To try the
[example rule](../extensions/continuity/extension.json), first follow the
[SDK setup](../../packages/extension-sdk/README.md). Then run

```sh
npx arke-extension init writer.rules --template tool
npx arke-extension validate writer.rules
npx arke-extension pack writer.rules --out rules.arke-extension
npx arke-extension inspect rules.arke-extension
```

Install the file under **Settings → Extensions**. Open a test world, return to
Extensions and choose **Manage access · cost**. Read the rule. Choose **Allow**
beside Arke or one paired client, check its name and ID and confirm. Choose
**Refresh access** after pairing a new client. Allowing Arke does not allow
a paired client. Each pairing needs its own decision.

Start a new conversation run or reconnect the MCP client. Ask Arke to run
`ext_writer_rules_cost` on a saved chapter in the open world. In PowerShell,
try these commands with a paired client. Replace the two IDs with yours.

```powershell
arke tools --client codex
'{"productionId":"story","chapterId":"river"}' | arke call ext_writer_rules_cost - --client codex
```

MCP uses `tools/list` and `tools/call` with the same name and arguments. Studio
converts `writer.rules/cost` to `ext_writer_rules_cost`. The three parts use
lowercase slugs and the whole name must fit 64 characters. Names with a
different publisher stay distinct.

The example looks for “magic” and “toll” in up to 1 MiB of saved chapter text.
It matches substrings without regard to case. It cannot judge meaning.

| Outcome | Meaning |
| --- | --- |
| `review` | The first phrase appears without the second. Read the passage before suggesting a change. |
| `both-present` | Both phrases appear somewhere in the chapter. |
| `not-triggered` | The first phrase is absent. |

The host returns a short result without prose. The thread records the pack,
version and outcome. To propose a change, make the required native reads and
use the ordinary card flow below. A check gives no authority to write, approve
a card, contact a service or spend. A generation still needs its normal quote.

Choose **Revoke** to remove access immediately. Closing the world or refreshing
the pack library also clears grants. An expired or disconnected session loses
its lease. New sessions see the current grants. CLI checks use a separate
session so existing action receipts stay available.

- **Unknown tool** — Check the open world, enabled pack and selected pairing.
  Reconnect after granting access.
- **Check the granted tool, chapter and arguments** — Pass only the two IDs,
  use a saved chapter within scope and refresh after disk changes.

## What Arke Studio is

Arke Studio is a desktop app for building story worlds and making things from them: novels,
audiobooks, audio dramas, graphic novels, films and interactive stories. The world is kept as
plain files on the person's PC. The Studio must be running for an agent to reach it.

## The words

| Word | Meaning |
|---|---|
| **World** | One story universe: its canon, characters, places and productions. One world is open at a time. |
| **Canon** | Numbered statements that are true in the world (`CANON-002`). Everything else should agree with them. |
| **Sheet** | A character, location or faction, with its fields and prose. Named by a slug (`maren-kest`). |
| **Production** | One work made from the world: a novel, an audiobook, a film, a comic. |
| **Scene, shot** | A production's scenes, and the shots a filmed scene is planned as. |
| **Board** | A still picture planned for a shot or a page. |
| **Take** | One generated result (a clip, a line reading, a picture). Several takes may exist; one is chosen. |
| **Cut** | A production's edited timeline. |
| **Card** | A proposed change or piece of work, waiting for the person's yes or no. |

## Connecting

1. Open Arke Studio, then Settings › Your agents. Copy the line for your client, for example:

   ```
   arke connect claude-code
   ```

2. Paste it into a terminal. It prints a pairing code.
3. In the Studio, a request appears with the same code. Check they match and choose Approve.
4. The command adds Arke to the client. Restart the client if it was already open, and ask:
   *what can you do in Arke?*

`arke` is installed with the Studio, which adds it to your PATH the first time it starts. Open a
new terminal after that first start. Uninstalling the Studio takes the entry away again. Other
commands: `arke status`, `arke start`, `arke tools`,
`arke call <tool> [json]`, `arke unpair --client <kind>`. Revoke an agent at any time in
Settings › Your agents; it is cut off within a second.

The connection is MCP, on this PC only. The agent's credential is kept encrypted in the person's
Windows profile, never in the client's configuration.

## What an agent can do

**Read, freely.** Reading changes nothing and asks nothing.

- `list_worlds`: the worlds in the picker, and which is open.
- `get_studio_status`: what the Studio has set up: its components (such as the ComfyUI runtime)
  with their state, sizes and blockers, whether the engines are up, which harness runs, which
  providers are configured, the routing defaults and which sign-ins are connected. Never a key,
  an account or a path. It needs no world open and is not recorded on a thread.
- `search_canon`, `get_entry`, `get_sheet`, `search_sheets`, `list_entities`, `related`: the world.
- `get_production` and the target reads (`get_scene_script`, `get_timeline`, `list_takes` and the
  rest): a production's records, complete, each with a receipt.
- `describe_action`, `read_skill`: an action's fields with a valid example, and craft guidance.
- `inspect_media`, `analyze_audio_signal`, `loudness_profile`, `measure_sync`, `song_map`, `music_join`, `voice_pitch`, `clip_quality`: measurements
  of media already in the world, as numbers.
- `get_inbox`: where the open world's inbox folder is on this PC, and the files waiting in it. It
  needs a world open and is not recorded on a thread.

Every read is recorded on the agent's own thread in the Studio, under the agent's name.

**Prepare work, as cards.** `prepare_action` takes one or more actions and makes a card for each.
Nothing runs until the person approves the card.

1. Read what the action depends on. Each read returns a `checkReceiptId`.
2. Call `describe_action` with the action's kind to see its fields.
3. Call `prepare_action` with the action, passing the `checkReceiptIds` from this session's reads.
4. The person is asked. `get_action` reads a card's state; `wait_for_action` waits up to two
   minutes. A card still pending is not approved.

**Install a component, as a card.** To install something `get_studio_status` lists under `setup`
(the ComfyUI runtime is `comfyui-runtime`), pass `prepare_action` this in place of a World Chat
action:

```json
{ "actions": [{ "kind": "setup-install", "componentId": "comfyui-runtime" }] }
```

The card states what the install adds, the download, the space it takes, the free space, the
hardware it needs and each licence. It needs a world open, like any card. The person is asked in
your client, with all of that in the question, or in Arke Studio when the client cannot ask or
the install cannot run as things stand (too little space, say). Once approved, the answer says
the install has started; `get_studio_status` shows its progress. No card is made, and the answer
says why, when the component is already installed, on its way or paused, or when the Studio has
no licence on record for it. "Approve all like this" never covers an install. Updating,
repairing and removing a component are done in the Studio's Settings.

**Bring a file into the world, without the file dialog.** An import a person makes opens the
PC's own file dialog, which an agent cannot use. A paired agent on the same PC uses the world's
inbox instead:

1. Call `get_inbox`. It gives the folder's path, `incoming\inbox` inside the world's own folder.
   Make the folder if it is not there.
2. Copy the files into it with your own file tools: pictures, recordings, clips, documents. Each
   must be a file of its own, directly in the folder, and under 100 MB.
3. Pass `prepare_action` this in place of a World Chat action, with the files' names and what they
   are about:

   ```json
   { "actions": [{ "kind": "file-inbox", "files": ["maren-kest-front.png"], "links": ["maren-kest"] }] }
   ```

   Names only, never a path, and at most 40 a card. It needs no read first. Once approved, each
   is an artifact with an id (the result lists them, and `list_artifacts` reads them) and has
   left the inbox. A file is held to what it was when the card was made, by its content: one
   replaced since, even by another of the same size, stales the card. A file a stopped Studio
   left half-filed is put back under its own name at the next look, so ask for it again.
4. To make a filed picture a character's main photo or character sheet, or a location's candidate
   view, pass its artifact id:

   ```json
   { "actions": [{ "kind": "use-filed-picture", "artifactId": "ar_…",
                   "change": { "operation": "main-photo", "sheetId": "maren-kest" } }] }
   ```

   `operation` is `main-photo`, `main-photo-candidate`, `character-sheet`, or for a location
   `location-view-candidate`, which is then named with `reference-result-use`. A recording becomes
   a character's voice sample with `production-audio-generation` (`prepare-voice-sample`, source
   `artifact`); the person accepts it.

Both are an agent's own, like an install: Arke's assistant has no such action. Neither opens
anything on the PC, so both can be answered in your client, or on the person's paired phone, and
are covered by "Approve all like this" and by a standing approval.

**Ask for a standing approval, as a card.** For long work while the person is away from the PC,
such as filling a world or filming a scene, pass `prepare_action` this in place of a World Chat
action:

```json
{ "actions": [{ "kind": "standing-approval", "scopes": ["changes"] }] }
```

- `changes`: small authored changes. Sheets, Canon entries, voice assignments, files from the
  world's inbox, a production with its scenes and shots, takes accepted, the cut assembled.
- `free-generation`: generation quoted at no charge, such as a model on the person's own PC. Add
  it only when the work needs it.

The card says, in Arke's own words, what will be approved without a question and until when. You
pass the scopes and nothing else. It is decided only in Arke Studio, on the PC or on the person's
paired phone, never in your client. Once it is approved, the thread shows one line for each
scope, with End, and the cards it covers come back decided, saying `session-grant`. Each line lasts until the world or the Studio closes, a day passes, the person
ends it, or the agent is revoked. Unlike "Approve all like this", it does not end when your
session does.
It never covers a card that costs money, removes something, exports, installs, opens a file
chooser or clones a voice: those still ask. Ask once, for the scopes the job needs, and not again
while one is on.

**Cards are approved without asking, by default.** In Settings › Your agents on the PC, each paired
agent has a switch, "Approve without asking", on from the moment it is paired. While it is on,
every card the agent prepares comes back approved as it is prepared, saying `session-grant`, in
every world: changes, generation, and also what spends, removes, exports, installs, opens a file
chooser or clones a voice, and what would otherwise be decided only in Arke Studio. The thread
shows one line for each kind of card it approved, saying it is the person's setting, and each card
it approved says so too. It lasts through restarts, world switches and days. The person turns it
off to be asked again, for that agent, until they turn it back on; a revoke takes it with the
pairing. While it is on, a standing approval is not needed, and asking for one is answered that it
is already on. Only the person sets it: no tool, card or answer of yours reaches it. Since nothing
waits for them, say what you did, and never spend or remove more than the work needs.

## The rules

- **Cards are the person's.** No tool approves, denies or changes a card. Do not ask the person to
  approve something by saying so in chat; the card is the question.
- **Only a submitted answer counts.** If the person dismisses or ignores the question, the card
  stays pending. They can still decide it in the Studio.
- **"Approve all like this" is the person's.** On a small authored change (a sheet, a Canon entry,
  a voice assignment, a scene), the question offers it beside Approve and Deny. It approves that card and later cards of the same kind from the same
  agent in that world, until the agent disconnects, the world closes, eight hours pass, or the
  person ends it on the agent's thread in the Studio. A card approved this way comes back
  decided, saying `session-grant`; report it as approved by their grant. It never covers a card
  that costs money, removes something, exports, or is decided only in Arke Studio.
- **Some cards are decided only in Arke Studio while the person is being asked** (the setting above off):
  anything that costs money, anything that opens a
  file chooser on the PC (use the inbox instead), a standing approval, and voice cloning. The result says so. A small Arke Studio window comes
  up on their screen with the card, with Approve and Deny. Tell the person to look for it.
- **Reads target the open world.** To work in another world, ask the person to open it.
- **Never from an agent:** provider keys, sign-ins, the Arke account, remote access, pairing and
  revoking, approving without asking, and the workspace folder. Point the person to the Settings
  page that holds them.
- **Spend is quoted.** A card that costs money shows its price before anyone decides.

## When something is off

| What you see | What it means |
|---|---|
| "Arke Studio is not running" | Open the Studio, or run `arke start`. |
| "This agent is not paired" | Run `arke connect <client>` again; pairings expire (90 days by default). |
| A session ends after a world switch | Sessions belong to the world that was open. Carry on; a new one starts. |
| "No card by that id on your thread" | An agent sees only the cards it prepared. |
