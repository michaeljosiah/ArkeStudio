# The selection report runtime

A report is a small WebAssembly function. It reads a copy of a selected passage
and returns plain text. Windows x64 desktop requires your approval for each run.
Installation, opening the world and changing the selection grant no access.

## Check a passage

1. Install the example below. On Windows, open a story chapter in Manuscript.
   Write “Beyond the river Río Azul Río Azul appears twice.” Wait for it to save.
2. Select “Río Azul Río Azul”. Choose **Reports** or press **Alt+Shift+R**.
   **Selection length** runs in Studio. To use the pack, choose **Check repeated
   phrases**. Check the publisher and pack ID next to the name if titles match.
3. Read the chapter, size and excerpt. Choose **Run once** to get “Repeated
   phrase: Río Azul”. Use **Cancel report** to revoke an active run.
4. Change the selection to clear the result. Disable or remove the pack in
   Settings → Extensions. Your chapter stays as written.

The shortcut opens the menu. No pack can claim it. Turn it off in Settings →
Extensions. If the selected Markdown occurs more than once, switch to
**Markdown source** and select the exact occurrence. Pending changes, conflicts,
touch mode and remote browsers do not offer this desktop command.

## Make a report

In a [project with the SDK](../../packages/extension-sdk/README.md), run these commands.

```sh
npx arke-extension init writer.repeat --template report
npx arke-extension validate writer.repeat
npx arke-extension pack writer.repeat --out repeat.arke-extension
npx arke-extension inspect repeat.arke-extension
```

The [example](repetition/extension.json) includes a compiled copy of
[check.wat](repetition/check.wat). It finds the first immediate repetition of
up to 64 bytes, including phrases like “red cat red cat”. It is case-sensitive
and expects a space between copies. Try “Río Azul Río Azul” and “Río Azul”.

To change the example, save `check.wat` outside the pack folder. Compile with
WABT 1.0.39 and replace the program in your own manifest. Rebuild the archive
under a new filename. Increase the pack version before installing an update.

```sh
npx --yes --package=wabt@1.0.39 wat2wasm check.wat -o check.wasm
node --input-type=module -e "import fs from 'node:fs'; const file = 'writer.repeat/extension.json'; const pack = JSON.parse(fs.readFileSync(file)); pack.contributes.reports[0].program = fs.readFileSync('check.wasm').toString('base64'); fs.writeFileSync(file, JSON.stringify(pack, null, 2))"
```

Keep source files outside the archive. Studio checks the declared target and
size when installing. Only the isolated worker validates and runs the bytecode.

## Check a saved chapter

A report can opt into a second placement. Set `chapter` on the report next
to `target`. The default leaves the command in the selection bar.

| Value | Where it appears |
| --- | --- |
| Omitted | Selection only |
| `manual` | Selection and production menus |
| `ask-after-save` | Both menus, plus one optional refresh |

From a story dashboard choose **More → Chapter reports**, select a drafted
chapter, then choose **Chapter reports → Check repeated phrases**. Review the
whole-chapter confirmation. For a longer chapter, select a shorter passage
in the manuscript. The same 32 KiB input limit applies in both places.

After a successful run choose **Ask again after next save**. Write a change and
wait for it to save. Studio asks you to approve the new text once. Choose
**Cancel refresh** to stop waiting. A failed save, leaving the room or a change
to installed packs cancels the request. Neither a URL nor a save grants access.

### How save notifications work

The host handles the notification for the report. The guest only receives the
newly approved text. The writing window accepts the acknowledgement for its
own pending save. It skips refused and unchanged revisions. The event contains
only these fields.

```json
{
  "type": "chapter.saved",
  "eventId": "01J8F3K2QW9VZX4N7M0RTYB6HC",
  "origin": "editor",
  "chapterId": "river",
  "revision": "sha256:…"
}
```

The event ID is the save request ID. A single pending notification keeps the
last changed revision after 400 ms of quiet. Duplicate IDs are ignored. Studio
disarms before requesting another run, so a second callback cannot recursively
refresh the report. There is no replay on restart. A report should compute
the same answer for the same passage and avoid relying on earlier invocations.
There is no edit or payment instruction in the response format.

## Interface 1

Compile a core WebAssembly module with one function type, `(i32) -> i32`.
Export `memory` with a minimum and maximum of one 64 KiB page. Export `run`.
The host copies 1–32,768 UTF-8 bytes to offset 0 and calls `run(byteLength)`.
Write 1–8,192 UTF-8 bytes starting at offset 32,768 and return their byte count.
Use a line feed for a new line. Empty reports, invalid UTF-8, control characters
other than tabs and line feeds, and directional overrides or isolates are refused.

This minimal example echoes a short selection. It returns zero on overflow,
which tells Studio to refuse the report.

```wat
(module
  (memory (export "memory") 1 1)
  (func (export "run") (param $size i32) (result i32)
    (if (i32.gt_u (local.get $size) (i32.const 8192))
      (then (return (i32.const 0))))
    (memory.copy (i32.const 32768) (i32.const 0) (local.get $size))
    (local.get $size)))
```

Keep the compiled module within 16 KiB. Only type, function, memory, export,
code, data and custom sections are accepted. Use standard minimal encodings
for the type and memory sections. Compile without a language runtime or WASI.

## What the module can reach

| Resource | Access |
| --- | --- |
| Approved text | One copy, valid for this run only. The module can repeat any of it in its report. |
| World, files, credentials, clipboard, environment, device, clock | No imports or handles |
| Network, processes, native code, JavaScript, Studio transport | No imports or handles |
| Edits, tools, approvals, jobs, spend | None. Treat reports as untrusted text. |

Assume an author may ship broken or hostile code. The trusted entry validates the
binary profile in a disposable process. V8 checks the module and instantiates it
with no imports. The module has no call back into Studio. See the
[WebAssembly security model](https://webassembly.org/docs/security/).
There is no [Node WASI](https://nodejs.org/api/wasi.html) binding.
A guest can lie, hang or repeat sensitive text. Do not automatically act on a
report or forward it to a provider.

The coordinator opens the exact chapter revision and resolves the selected
offsets against the saved text. The desktop confirms the pack ID, version,
digest prefix, chapter and a passage preview. A changed world, chapter, pack
or cancelled grant invalidates the result. After three consecutive execution
failures Studio pauses that report for the current session. Check its version
and the limits below before restarting or installing a corrected release.

The desktop host supplies the executable and trusted worker path. A single
version 1 request contains a random session ID, program and text. The child echoes
that session ID with its report. Only the text enters guest memory. A reply from
another call cannot be reused. Input and output pipes are limited to 224 and
50 KiB respectively, including JSON escapes. A new child and page are used on
every call. No state is shared between runs.

The guest thread has a two-second watchdog in the child, including compilation.
Its V8 heap settings are 32 MiB old generation, 4 MiB young generation and
2 MiB stack. These settings exclude native engine overhead and process memory.
The parent allows eight seconds including startup and stops the process on
cancellation or overflow. The child deadline also works if the parent dies.
A timeout, trap, invalid message or crash discards the report. There is no
automatic retry. Error messages omit guest text and paths.

## Platform limits and release checks

| Target | Isolation and qualification |
| --- | --- |
| Windows x64 desktop | Electron in Node mode runs the worker. The module boundary limits access. [AppContainer](https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation) could further restrict a compromised process but would require a native launcher and separate policy. Studio does not apply it here. |
| Linux test hosts | Exercise the same module restrictions under Node. [Landlock](https://man7.org/linux/man-pages/man7/landlock.7.html) can add filesystem and network rules depending on the kernel. These tests do not qualify a Linux desktop. |
| Browser, remote session or unsupported host | No executable target. Data packs remain available subject to normal host rules. |

This design trusts the installed worker and patched V8. It does not defend against
a compromised installation, engine vulnerabilities or timing side channels.
Keep the desktop runtime current. Never fall back to loading a module in the
renderer, main process or coordinator.

Run the following from the repository root.

```sh
node --import tsx --test apps/desktop/test/report-runner.test.ts apps/desktop/test/selection-reports.test.ts apps/desktop/test/packaged-runtimes.test.mjs
```

1. Check a UTF-8 report, denied imports, memory and output bounds, malformed and
   mismatched replies, cancellation, timeout, abrupt exit and a subsequent success.
2. Build for Windows. The packaging check compares the installed worker with
   the built source. Check both normal completion and timeout in Electron.
3. On the packaged file page, confirm the exact selection, revoke it, switch
   worlds, change the selection and replace the package during a run. No stale
   report should appear. Check safe startup and record unsupported hosts as skipped.
4. Add observed platform, revision, runtime version, result and any skipped checks
   to the [qualification report](qualification.md).
