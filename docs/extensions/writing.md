# Connect a local chapter reviewer

Try the [Proofreader pack](writing/extension.json) with the [mock runtime](mock-writer.mjs). It counts long paragraphs without an AI service or an account. The pack describes a role. The separate program performs it.

## Try the example

Follow the [SDK setup](README.md), then create the pack.

```sh
npx arke-extension init writer.proof --template writing
npx arke-extension pack writer.proof --out proof.arke-extension
```

1. Save the linked `mock-writer.mjs` outside the pack. Run `node mock-writer.mjs` with Node 22.12 or newer. Copy the one-use code it prints. Keep the code private.
2. Install the archive under **Settings → Extensions** on desktop. Choose **Pair from clipboard**. Review the program and model. The pairing expires after five minutes.
3. Open a saved chapter in the desktop manuscript view. Choose **Review with Local proofreader**. Check the chapter name and runtime before sending.
4. Watch the paragraph count and long-paragraph count arrive. The text is advice. Apply any edits yourself. **Stop review** closes the session. Start the program and pair again for each review.

Use only a program you trust. You run it with your own operating system permissions. It can retain or forward what you share. Studio cannot enforce another program’s storage, network or billing practices. API 1 accepts only a runtime declaring no billing. It provides no Studio provider credentials, shell, inherited environment, project path, queue, edit command or spending authority.

## Test an independent adapter

Use the same manifest with your model ID. Start your runtime in one terminal and run the command below in a second. Paste the code at the prompt. The CLI sends a two-paragraph synthetic fixture, checks the actual protocol and requires completion within ten seconds. It does not print your code or the returned prose. Use a fresh code for the desktop.

```sh
npx arke-extension check-writer writer.proof
```

| Host or role | Support |
| --- | --- |
| Desktop chapter review | One approved read of the saved chapter, streamed feedback, usage and cancellation |
| Desktop World Chat, editing, generation and background work | No access from this role |
| Paired browsers | No pairing, review or clipboard bridge |
| Node CLI | Local protocol check on Windows, macOS and Linux. Windows is the qualified desktop build. |

## Protocol 1

Listen on `127.0.0.1` with a free TCP port between 1024 and 65535. Display `arke-writing-v1:PORT:TOKEN` with a fresh 32-byte random token encoded as 64 lowercase hex characters. Accept it once. Close the listener after pairing. The endpoint comes from this code, never from a pack. Check the protocol, version, role, selected model and token before doing work.

Use newline-delimited UTF-8 JSON. In this transcript `S` is Studio and `R` is the runtime. Replace `TOKEN` and `UUID` with real values. Use the same request UUID on all review frames. Do not add fields.

```text
S {"type":"hello","protocol":"arke-writing","version":1,"role":"chapter-review","model":"rule-based","token":"TOKEN"}
R {"type":"ready","protocol":"arke-writing","version":1,"roles":["chapter-review"],"model":"rule-based","features":["stream","cancel","scoped-tools"],"billing":"none"}
S {"type":"review","request":"UUID"}
R {"type":"tool","request":"UUID","name":"read_chapter"}
S {"type":"result","request":"UUID","name":"read_chapter","text":"The river was still."}
R {"type":"delta","request":"UUID","text":"One paragraph."}
R {"type":"done","request":"UUID","input":0,"output":0}
```

The handshake has five seconds. All three features in that order and the exact model are required. Studio refuses an incomplete handshake. The review has 60 seconds. The only tool has no arguments. A second read or any other tool ends the session. Studio checks the open world, saved chapter revision and enabled pack before disclosure. Input is limited to 32 KiB of saved prose.

Send at most 256 lines and 64 KiB in total, with at most 8 KiB per line. Each delta carries up to 2,048 characters. The accumulated review is limited to 16 KiB. Finish with non-empty text and integer input and output token counts between zero and one million. The counts are self-reported.

On `{"type":"cancel","request":"UUID"}` or socket closure, stop work and discard pending messages. Studio closes its end after a short grace period even if the runtime ignores cancellation. Malformed input, timeout, a changed world, edits and pack revocation invalidate the review. No result is appended to a thread. If the connection drops, verify the runtime version and model, restart the program and pair again in Settings.
