import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { referenceInputProblem, supportsCharacterSpeakingVideo, validateReferences } from "@arke-studio/contracts";
import { ComfyUiClient } from "../src/clients/comfyui.js";
import { LONGCAT_AVATAR as recipe, LONGCAT_AVATAR_MODEL as model } from "../src/comfyui/longcat-avatar-recipe.js";
import { comfyUiRecipeIdentity, type RecipeGraph } from "../src/comfyui/recipes.js";
import type { SubmitRequest } from "../src/types.js";

const bytes = Uint8Array.from([1, 2, 3]);
const hash = createHash("sha256").update(bytes).digest("hex");
const direction = "She looks down during the pause, then smiles.";
function request(): SubmitRequest {
  return { model: recipe.id, capability: "video", recipe: comfyUiRecipeIdentity(recipe),
    params: { prompt: direction, references: ["portrait.png"], referenceHashes: [hash.slice(0, 16)],
      referenceMedia: [{ kind: "audio", file: "chapter.mp3", hash, durationSec: 19.68 }], duration: 19.68 },
    imageReferences: [{ name: "portrait.png", contentType: "image/png", data: bytes }],
    mediaAudioReferences: [{ name: "chapter.mp3", contentType: "audio/mpeg", data: bytes, durationSec: 19.68 }] };
}

test("the reviewed recording drives every segment and supplies the output soundtrack", async () => {
  assert.equal(referenceInputProblem(model, request().params), null);
  assert.equal(supportsCharacterSpeakingVideo(model), false);
  assert.deepEqual(validateReferences([{ kind: "audio", durationSec: 120 }, { kind: "image", durationSec: 0 }], model), { ok: true });
  const graphs: RecipeGraph[] = [];
  const client = new ComfyUiClient(async (url, init) => {
    if (url.endsWith("/upload/image")) return Response.json({ name: ((init!.body as FormData).get("image") as File).name });
    assert.ok(url.endsWith("/prompt"));
    graphs.push(JSON.parse(String(init!.body)).prompt);
    return Response.json({ prompt_id: "avatar" });
  }, () => "http://127.0.0.1:8188", async () => ({ ok: true }));
  await client.submit("", request());
  const graph = graphs[0]!;
  assert.equal(graph["4"]!.inputs.text, direction);
  assert.equal(graph["10"]!.inputs.max_segments, 0);
  assert.deepEqual(graph["10"]!.inputs.start_image, ["6", 0]);
  assert.deepEqual(graph["10"]!.inputs.positive, ["4", 0]);
  assert.deepEqual(graph["10"]!.inputs.audio, graph["9"]!.inputs.audio);
  assert.match(String(graph["7"]!.inputs.audio), /\.mp3$/);
  assert.match(String(graph["6"]!.inputs.image), /\.png$/);
});

test("missing or changed media and incompatible overrides are refused before either upload", async () => {
  let calls = 0;
  const mutations: Array<(input: SubmitRequest) => void> = [
    input => { input.imageReferences = []; }, input => { input.mediaAudioReferences = []; },
    input => { input.params.referenceHashes = ["a".repeat(64)]; },
    input => { input.mediaAudioReferences![0]!.data = Uint8Array.of(9); },
    input => { input.params.duration = 5; }, input => { input.params.aspect = "9:16"; },
    input => { input.params.resolution = "720p"; }, input => { input.params.sound = false; },
  ];
  for (const locality of ["remote", "local"] as const) {
    const client = new ComfyUiClient(async () => { calls++; throw Error("Unexpected upload"); }, () => "http://127.0.0.1:8188", async () => ({ ok: true }), undefined, () => locality);
    for (const mutate of locality === "remote" ? [() => {}] : mutations) {
      const input = request(); mutate(input);
      await assert.rejects(client.submit("", input), /comfyui|LongCat/);
    }
  }
  assert.equal(calls, 0);
});
