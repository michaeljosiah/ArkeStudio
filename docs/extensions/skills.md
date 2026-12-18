# Review a spell in World Chat

Suppose every spell in your novel costs the caster a memory. You want a second reader to spot a scene that breaks that rule.

## Make the pack

Install the [SDK](../../packages/extension-sdk/README.md) in a project outside Studio. Copy the [example folder](example/) into the project as `fantasy`. You only need [extension.json](example/extension.json) and [skills/magic.md](example/skills/magic.md). The example uses the ID `example.fantasy/magic`. Choose your own publisher and package ID before distributing a copy.

The `when` phrase helps a writer decide when to pick this skill. A phrase like “checking a chapter against the cost of magic” describes one job. Studio never runs it automatically. Keep the instructions short and ask the model to show its evidence.

```md
# Magic consistency

Identify each spell in the selected chapter and the price the caster pays.
Quote the passage and the relevant world rule. List any contradictions.
When a rule is missing, ask the writer how the spell works.
```

From the project directory, run

```sh
npx arke-extension validate fantasy
npx arke-extension pack fantasy --out fantasy.arke-extension
npx arke-extension inspect fantasy.arke-extension
```

In Studio on your PC, choose **Settings → Extensions → Install from file**. Review the details and install your file.

## Ask for a review

1. Open an existing, idle World Chat. Type “Every spell costs a memory. In this scene Mara casts a light and remembers everything. What is missing?” Leave the message in the box.
2. Choose **Review with skill…**. Select **Magic consistency**. Check the source, version and entire text. Close the preview if you see instructions you do not trust.
3. Choose **Share skill and send message**. Look for a finding about the missing price. Check any quotes against the chapter before changing your story.

Your configured model may be hosted elsewhere. It receives the usual chat context, message and attachments. It can request this skill's Markdown with `read_skill`. Never include secrets. Treat suggestions as advice. The review cannot stage edits, choose a provider, approve work or grant new tools.

Studio accepts a review only after the skill was read. The completed turn records its full ID, skill version and the archive's SHA-256 fingerprint. A read proves the model received guidance. It does not prove a claim about your story. Community guidance cannot replace Studio's required checks.

## Change or withdraw guidance

For a new draft of the skill, raise its numeric version to `2` and the package version to `1.0.1`. Pack to a fresh filename and install the update. [Roll back or disable](README.md) in Settings.

Changing the library invalidates a pending preview. Disable stops further reads. A model that already received the text can finish its reply. Your messages, replies and receipts remain in the world. Ordinary sends, queued messages and retries do not automatically share a skill again.

**Missing review?** If the pack changed, reopen the preview and send a fresh message. If the model cannot call `read_skill`, check that your chat harness supports Studio's world tools. If the button is absent, check that a pack is enabled on this PC, open an existing conversation and wait for its current turn to finish.
