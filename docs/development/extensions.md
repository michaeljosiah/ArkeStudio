# How Studio discovers a pack

[Create a pack](../../packages/extension-sdk/README.md) and install it on the desktop. Creating another pack for a supported contribution requires no changes to Studio. Adding a new type of contribution requires a reader in Studio.

## Trace the example

1. The author declares `magic` in [extension.json](../extensions/example/extension.json). The manifest reader checks the local name. The archive reader verifies the declared Markdown file.
2. After local confirmation, the profile store records the exact bytes and revision. No code runs on installation.
3. `createStudioHost` gives the coordinator one registry. A refresh reads installed IDs in sorted order, reports unreadable packages individually and publishes a new catalogue. Reconnecting clients receive the current catalogue.
4. The writer selects `example.fantasy/magic`. The registry checks the current revision, enabled state and on-disk record before returning the body to the desktop preview.
5. An explicit send gives the selected skill to one reply-only run. Its leased `read_skill` verifies the digest. Selecting a skill never changes the model, available actions or spending approval.

```mermaid
flowchart LR
    A[Local file] --> B[Inspect]
    B -->|Cancel or invalid| C[Keep current version]
    B -->|Confirm exact file| D[Installed]
    D -->|Disable| E[Unavailable for new reads]
    E -->|Enable| D
    D -->|Update| F[Keep previous version]
    F -->|Roll back| D
    D -->|Remove| G[Remove profile copy]
    E -->|Remove| G
```

## Host support

| Host | View catalogue | Install or change profile | Preview and choose a skill |
| --- | --- | --- | --- |
| Desktop | Yes | Native picker and local controls | Yes |
| Development and standalone servers with a profile | Yes | No desktop bridge | No desktop picker |
| Paired browser | Current host's catalogue | No | No |
| Safe mode on desktop | Installed packs skipped | Recover via the data folder | No |

A host without an extension registry reports no library. Built-in craft skills keep working. The registry never substitutes a package for a bundled ID. An interrupted refresh cannot overwrite a newer one. A read already delivered to a model cannot be recalled. Each subsequent read must resolve again.

## Add a contribution type

Start with the [contracts and code map](code-map.md#repository-layout). Define its data, limits, identifier rules and compatibility tests. Add an inventory check before accepting its files. Give the owning service one resolver for the selected contribution. Decide whether the result is copied or needs a [live dependency](../extensions/portable-worlds.md). Route any writes through the existing world owner and approvals. Extend the public schema, SDK fixture and examples at the same time.

Exercise the feature with two publishers using the same local name, a disabled pack, a replacement after preview and a missing profile. Run the [desktop smoke check](testing.md) for new bridge behavior.

## Tool leases

A check starts with a grant for Arke or for one pairing in an open world.
Each new run or MCP session sees only the grants it started with. Removing
a grant takes effect in an existing session. Restoring it requires a new
session. The CLI uses a fresh session for an advisory check. Native actions keep their existing session and receipts.

For a continuity check, Studio verifies the production scope and reads a
saved chapter up to 1 MiB. It checks its hash against the current bundle.
The result has a 512-byte ceiling. The thread receipt records the source,
version and outcome. It carries no target or consulted entities. An action
still needs its own native reads and checks.

From `packages/coordinator` run

```sh
node --import tsx --test test/extensions/tools.test.ts test/application/agent-reads.test.ts test/world-chat/lease.test.ts
```
