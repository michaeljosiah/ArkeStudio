import assert from "node:assert/strict";
import { it } from "node:test";
import { z } from "zod";
import { ClientMessageSchema, type ClientMessage } from "../src/frames.js";
import { REMOTE_AGENT_ACTION_ACCESS, REMOTE_COMMAND_ACCESS, REMOTE_PREPARED_ACTION_ACCESS, isRemoteHostCommand, isRemoteHostConversationAction } from "../src/remote-command-access.js";
import { WorldChatPreparedActionSchema } from "../src/world-chat-actions.js";

function kinds(schema: z.ZodTypeAny): string[] {
  if (schema instanceof z.ZodDiscriminatedUnion || schema instanceof z.ZodUnion) return (schema.options as z.ZodTypeAny[]).flatMap(kinds);
  if (schema instanceof z.ZodObject) return [schema.shape.kind.value as string];
  throw new Error("Unknown command schema");
}
it("every command in the wire schema has an explicit remote ownership decision", () => {
  assert.deepEqual(Object.keys(REMOTE_COMMAND_ACCESS).sort(), [...new Set(kinds(ClientMessageSchema))].sort());
});
it("every prepared action has an explicit policy and native work cannot hide in a decision", () => {
  assert.deepEqual(Object.keys(REMOTE_PREPARED_ACTION_ACCESS).sort(), kinds(WorldChatPreparedActionSchema).sort());
  for (const kind of ["world-chat-artifact-import", "world-chat-reference-import", "world-chat-reference-image-import", "world-chat-voice-clone", "world-chat-production-take-import", "world-chat-production-stage-playblast", "upload-world-image"]) {
    assert.equal(isRemoteHostConversationAction(kind), true, kind);
  }
  for (const kind of ["rename-world", "world-chat-canon", "world-chat-production-stage-construct", "world-chat-world-export"]) assert.equal(isRemoteHostConversationAction(kind), false, kind);
  assert.equal(isRemoteHostConversationAction("future-unclassified-action"), true);
});
it("a paired agent's own cards that open nothing on the PC can be decided from a phone, and an install cannot (issue 3673)", () => {
  // Decided here, not by the default: a kind no table knows is still the host's.
  assert.deepEqual(REMOTE_AGENT_ACTION_ACCESS, { "agent-setup-install": "host", "agent-standing-approval": "studio", "agent-file-inbox": "studio", "agent-use-filed-picture": "studio" });
  for (const kind of ["agent-standing-approval", "agent-file-inbox", "agent-use-filed-picture"]) assert.equal(isRemoteHostConversationAction(kind), false, kind);
  assert.equal(isRemoteHostConversationAction("agent-setup-install"), true);
  assert.equal(isRemoteHostConversationAction("agent-some-later-kind"), true);
});
it("host installers, deletion, native folders and chooser payloads stay on the PC", () => {
  const cases: ClientMessage[] = [
    { kind: "install-sample-world" },
    { kind: "cancel-sample-world-download" },
    { kind: "discard-sample-world-download" },
    { kind: "refresh-sample-world-download" },
    { kind: "creator-publishing-list", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
    { kind: "creator-publishing-prepare", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", productionId: "story", exportId: "ap_01ARZ3NDEKTSV4RRFFQ69G5FAV" },
    { kind: "creator-publishing-control", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", id: "11111111-1111-4111-8111-111111111111", action: "resume" },
    { kind: "setup-remove", componentId: "kokoro-82m" }, { kind: "setup-install", componentId: "kokoro-82m" },
    { kind: "setup-repair", componentId: "kokoro-82m", revision: "a".repeat(64) }, { kind: "comfyui-update-runtime" },
    { kind: "repair-voice-models" }, { kind: "open-model-folder" }, { kind: "open-engine-log", engine: "voxa" },
    { kind: "download-update" }, { kind: "adapter-command", command: { action: "install", releaseIds: ["sample"] } },
    { kind: "adapter-command", command: { action: "remove", releaseId: "sample", deleteOwnedFile: true } },
    { kind: "stage-voice-clip", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "clip", source: { from: "chosen" } },
    { kind: "pick-staged-reference", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", key: "world-image" },
    // A location view's Upload opens the computer's dialog (issue 3372).
    { kind: "import-location-view-candidate", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", sheetId: "the-vigil" },
  ];
  for (const command of cases) assert.equal(isRemoteHostCommand(ClientMessageSchema.parse(command)), true, command.kind);
});
it("world content, browser recordings, existing references and Content & safety remain allowed", () => {
  const cases: ClientMessage[] = [
    { kind: "design-voice", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", draft: { model: "gemini-3.8-flash-tts", name: "Narrator", description: "Warm and steady", language: "en-GB" }, confirmedEstimateMicroUsd: 100 },
    { kind: "save-designed-voice", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", remoteId: "voice_saved" },
    { kind: "hear-designed-voice", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", model: "gemini-3.8-flash-tts", voiceId: "designed:dv_01ARZ3NDEKTSV4RRFFQ69G5FAV:1", text: "A line to hear.", confirmedSpeechMicroUsd: 100 },
    { kind: "set-model-enabled", modelId: "kokoro-82m", enabled: true },
    { kind: "refresh-diagnostics" }, { kind: "adapter-command", command: { action: "disable-content" } },
    { kind: "adapter-command", command: { action: "enable", acknowledgement: { adultAge: true, explicitChoice: true, rightsAndConsent: true } } },
    { kind: "adapter-command", command: { action: "remove", releaseId: "sample", deleteOwnedFile: false } },
    { kind: "stage-voice-clip", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "clip", source: { from: "recorded", audioBase64: "UklGRg==", contentType: "audio/wav" } },
    { kind: "pick-staged-reference", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", requestId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", key: "world-image", worldFile: "world.png" },
    // A picture the world already holds, by id, becomes a location view from a phone (issue 3372).
    { kind: "import-location-view-from-artifact", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", sheetId: "the-vigil", artifactId: "ar_01ARZ3NDEKTSV4RRFFQ69G5FAV" },
  ];
  for (const command of cases) assert.equal(isRemoteHostCommand(ClientMessageSchema.parse(command)), false, command.kind);
});
it("a view taken from the world names its picture by id and carries no host path (issue 3372)", () => {
  const command = { kind: "import-location-view-from-artifact", worldId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", sheetId: "the-vigil", artifactId: "ar_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
  assert.doesNotThrow(() => ClientMessageSchema.parse(command));
  for (const change of [{ sourcePath: "C:/private.png" }, { artifactId: "artifacts/house.png" }, { artifactId: undefined }]) {
    assert.throws(() => ClientMessageSchema.parse({ ...command, ...change }), JSON.stringify(change));
  }
});
