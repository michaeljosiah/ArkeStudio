# Arke Studio for agents

This guide is for an AI agent (Claude Code, Claude Desktop, Codex, OpenCode) that a person has
connected to their Arke Studio, and for the person connecting it. It says what Arke is, how to
connect, what an agent can do, and the rules it works under.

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
- `inspect_media`, `analyze_audio_signal`, `measure_sync`, `song_map`, `clip_quality`: measurements
  of media already in the world, as numbers.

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

**Change a setting, as a card.** Eight of the Studio's own settings can be proposed. Pass
`prepare_action` a `settings-change` whose `change` is the setting and its new value:

```json
{ "actions": [{ "kind": "settings-change", "change": { "kind": "set-routing-default", "capability": "image", "modelId": "krea-2" } }] }
```

| `change.kind` | Fields | What it is in Settings |
|---|---|---|
| `set-routing-default` | `capability` (`image`, `video`, `voice-tts`, `music`), `modelId` | The default model for a capability |
| `set-model-enabled` | `modelId`, `enabled` | Whether a model is offered in the pickers |
| `set-local-sampling` | `recipeId`, `sampling`: `{ "preset": "fast" \| "balanced" \| "quality" }` or `null` | A local model's sampling |
| `set-research-web` | `enabled` | Search online |
| `set-image-inspection` | `enabled`, optional `provider` | Allow cloud image inspection |
| `set-background-notifications` | `preference` (`background-results-and-issues`, `issues-only`, `off`) | Background notifications |
| `set-speech-backend` | `backend` (`voxa`, `pipecat`) | The local speech engine |
| `set-harness-engine` | `engine` (`opencode`, `claude`, `codex`) | The harness for authoring, from the next start |

The card shows the setting by its name in Settings, its value now and the value it becomes. It
needs a world open, like any card. No card is made, and the answer says why, when the setting is
already that value or the Studio would refuse it (a model that is switched off, a harness that is
not installed). If the setting changes while the card waits, the card goes stale: ask again. The
language model is chosen in Settings › Harness and is not a routing default. "Approve all like
this" never covers a settings card, and the image inspection card is decided only in Arke Studio.

## The rules

- **Cards are the person's.** No tool approves, denies or changes a card. Do not ask the person to
  approve something by saying so in chat; the card is the question.
- **Only a submitted answer counts.** If the person dismisses or ignores the question, the card
  stays pending. They can still decide it in the Studio.
- **"Approve all like this" is the person's.** On a small authored change, the question offers it
  beside Approve and Deny. It approves that card and later cards of the same kind from the same
  agent in that world, until the agent disconnects, the world closes, eight hours pass, or the
  person ends it on the agent's thread in the Studio. A card approved this way comes back
  decided, saying `session-grant`; report it as approved by their grant. It never covers a card
  that costs money, removes something, exports, or is decided only in Arke Studio.
- **Some cards are decided only in Arke Studio:** anything that costs money, anything that opens a
  file chooser on the PC, voice cloning, and a change to image inspection. The result says so. A small Arke Studio window comes
  up on their screen with the card, with Approve and Deny. Tell the person to look for it.
- **Reads target the open world.** To work in another world, ask the person to open it.
- **Never from an agent:** provider keys, sign-ins, the Arke account, remote access, pairing and
  revoking, and the workspace folder. Point the person to the Settings page that holds them.
- **Spend is quoted.** A card that costs money shows its price before anyone decides.

## When something is off

| What you see | What it means |
|---|---|
| "Arke Studio is not running" | Open the Studio, or run `arke start`. |
| "This agent is not paired" | Run `arke connect <client>` again; pairings expire (90 days by default). |
| A session ends after a world switch | Sessions belong to the world that was open. Carry on; a new one starts. |
| "No card by that id on your thread" | An agent sees only the cards it prepared. |
