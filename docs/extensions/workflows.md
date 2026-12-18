# Make a listening copy

[Listening copy](listening/extension.json) is a guided chapter workflow. The author starts each step. Opening a chapter or resuming a run never buys narration or exports a file.

Follow the [SDK setup](README.md) and make the example.

```sh
npx arke-extension init writer.audio --template workflow
npx arke-extension validate writer.audio
npx arke-extension pack writer.audio --out audio.arke-extension
```

1. Install the archive under **Settings → Extensions**. Set up a narrator and save a chapter in a story production.
2. Open the **Audiobook** view for your chapter on desktop and expand **Make a listening copy**. Choose **Check saved chapter**. Review the prose, title, version and word count, then choose **Approve chapter for review**.
3. Choose **Request narration**. It uses the book’s current voice settings. Free work can begin immediately. Answer any price and voice upload prompts in the normal chapter controls. Decline to leave paid work unsubmitted.
4. Check Activity, then choose **Resume**. If the chapter already has complete audio, Studio reuses it. Listen to the chapter. Resolve any missing or flagged takes through the normal audiobook controls.
5. Choose **Export this chapter**. Follow Chapter files in Activity. Choose **Resume** to see the finished folder under the world’s `exports/`. Check the MP3 and its validation report.

## Action reference

API 1 accepts one workflow per pack. Give it an `id`, a `label`, the input `saved-chapter` and the following steps in order. Step IDs are local to the workflow and must be distinct. Each step after the first lists its predecessor’s ID in `after`. The host defines all inputs, outputs and stopping points.

| Action | Input | Declared output | What can stop it |
| --- | --- | --- | --- |
| `chapter.review` | One saved chapter in the open world | `reviewed-revision` | Missing prose, pending save or a changed revision |
| `chapter.narrate` | The reviewed revision | `chapter-audio` | Missing voice, declined quote, upload consent, uncertain request or incomplete takes |
| `audio.export` | The complete chapter as heard | `chapter-files` | Changed audio, missing media tools, insufficient space or failed mastering checks |

```mermaid
flowchart TD
  A[Check saved chapter] --> B[Author reviews revision]
  B --> C[Request narration]
  C --> D[Native approvals and job queue]
  D --> E[Resume and check saved takes]
  E -->|Incomplete| C
  E -->|Uncertain| F[Resolve in Activity]
  F --> E
  E -->|Complete| G[Listen and approve export]
  G --> H[Chapter files and validation report]
  B -->|Text or pack changes| A
```

The chapter remains under Studio’s normal editing and approval rules. There is no package command for setting a price, supplying a confirmation token, choosing an arbitrary destination or retrying a paid job.

## Restart and recovery

- Reopen the same world, chapter and workflow on the same device, then check the saved chapter. A local checkpoint identifies the run, package digest, enabled revision, chapter hash and completed audio. Each export attempt has a stable ID. An interrupted attempt with no published files gets a fresh ID on resume so its staging directory can stay intact. Studio looks for its published manifest before offering a retry.
- If a request is running, let it finish. If submission is uncertain, inspect it in Activity and reconcile it with the provider. Resume after the queue knows the outcome. A retry uses the normal chapter reader, including its checks for already submitted parts.
- If a voice is unavailable, configure it in Studio. If export fails, review Activity, check the audio tools and available space, then resume. A failed or missing prerequisite never starts the next step.
- **Cancel workflow** stops further steps and requests cancellation of a running export. Stop an already submitted narration in Activity. Completed takes and recorded charges remain. Closing the panel alone does not cancel work.
- Editing the chapter, disabling and re-enabling a pack, or changing its archive requires a fresh review. The checkpoint stays on this device. Copies of the world carry the normal narration and exports.
