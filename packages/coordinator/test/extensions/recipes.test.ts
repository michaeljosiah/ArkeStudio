import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ExtensionManifestSchema, estimateMicroUsd, isPackRecipe, readExtensionManifest } from "@arke-studio/contracts";
import { ComfyUiClient, comfyUiRecipeById, comfyUiRecipeIdentity, compilePackRecipe, recipeNodeClasses } from "@arke-studio/providers";
import { createStudioHost } from "../../src/application/studio-host.js";
import { ComfyUiEngineService } from "../../src/comfyui/engine.js";
import { sanitizeComfyUiMedia } from "../../src/comfyui/sanitize.js";
import { recipeRefusal } from "../../src/extensions/recipe-admission.js";
import { writeZip } from "../../src/productions/zip.js";
import { JobJournal } from "../../src/queue/journal.js";
import { localTakeFreeze } from "../../src/queue/local-sampling.js";
import { withLocalSeed } from "../../src/queue/local-seed.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { tempDir } from "../tmp.js";

const data = await readFile(new URL("../../../../docs/extensions/sketchbook/extension.json", import.meta.url));
const manifest = readExtensionManifest(data);
const source = { packageId: manifest.id, recipe: manifest.contributes.recipes![0]! };
const draft = comfyUiRecipeById("comfyui-draft-image")!;
const installed = compilePackRecipe(source);
const identity = comfyUiRecipeIdentity(installed);
const prompt = "Graphite pencil drawing of a small stone bridge, reeds and a willow, monochrome on white paper";

it("matches Draft Image at its original settings and binds identity to all authored inputs", () => {
  const baseline = compilePackRecipe({ ...source, recipe: { ...source.recipe, graph: draft.graph as typeof source.recipe.graph,
    params: { prompt: { ...source.recipe.params.prompt, maxChars: 2000 } } } });
  assert.deepEqual(baseline.graph, draft.graph);
  assert.deepEqual(baseline.params, draft.params);
  assert.equal(identity.dependencyDigest, comfyUiRecipeIdentity(draft).dependencyDigest);
  assert.notEqual(identity.templateDigest, comfyUiRecipeIdentity(baseline).templateDigest);
  for (const revise of [(r: typeof source.recipe) => r.revision++, (r: typeof source.recipe) => r.params.prompt.maxChars--,
    (r: typeof source.recipe) => r.graph["3"].inputs.steps--]) {
    const other = structuredClone(source);
    revise(other.recipe);
    const updated = compilePackRecipe(other);
    assert.notEqual(updated.id, installed.id);
    assert.notEqual(comfyUiRecipeIdentity(updated).templateDigest, identity.templateDigest);
  }
});

it("draws a fresh seed per take and preserves the chosen value for a retry", () => {
  const first = localTakeFreeze(installed.id, undefined, () => undefined, () => 12);
  assert.deepEqual(first, { seed: 12 });
  const rerun = localTakeFreeze(installed.id, {}, () => undefined, () => 98);
  assert.deepEqual(rerun, { seed: 98 });
  const job = { worldId: "w", model: installed.id, provider: "comfyui", capability: "image" as const,
    params: { prompt, ...rerun }, target: { kind: "bench-take" }, estimatedMicroUsd: 0 };
  assert.equal(withLocalSeed(job, () => assert.fail("retry must preserve the seed")), job);
});

it("refuses a changed checkpoint, binding, link, output, path, class, network input or work budget", () => {
  for (const mutate of [
    (r: any) => r.params.prompt.bind[0][0] = "7", (r: any) => r.graph["3"].inputs.model = ["4", 2],
    (r: any) => delete r.graph["9"], (r: any) => r.outputNode = "7",
    (r: any) => r.graph["4"].inputs.ckpt_name = "../other", (r: any) => r.checkpoint.sha256 = "0".repeat(64),
    (r: any) => r.graph["6"].class_type = "CustomCode", (r: any) => r.graph["7"].inputs.url = "https://outside.invalid",
    (r: any) => r.graph["3"].inputs.steps = 200, (r: any) => r.graph["5"].inputs.batch_size = 2,
  ]) {
    const altered = structuredClone(manifest);
    mutate(altered.contributes.recipes![0]);
    assert.equal(ExtensionManifestSchema.safeParse(altered).success, false);
  }
});

it("rejects stale quotes, engine changes and an oversized prompt before contacting the engine", async () => {
  const recipe = { ...identity, engineVersion: "0.38.0" };
  const engine = { source: "user-url" as const, instanceId: "original", locality: "local" as const };
  const input = { capability: "image" as const, provider: "comfyui", worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", model: installed.id,
    recipe, engine, params: { prompt }, estimatedMicroUsd: 0, target: { kind: "bench-take" } };
  assert.equal(recipeRefusal(input, source, { recipe, engine }, false), null);
  assert.match(recipeRefusal({ ...input, estimatedMicroUsd: 1 }, source, { recipe, engine }, false)!, /quote/);
  assert.match(recipeRefusal(input, source, { recipe, engine: { ...engine, instanceId: "other" } }, false)!, /changed/);
  assert.match(recipeRefusal({ ...input, params: { prompt: "x".repeat(1201) } }, source, { recipe, engine }, false)!, /1200/);
  let posts = 0;
  const client = new ComfyUiClient(async url => {
    if (url.endsWith("/prompt")) posts++;
    return Response.json({ system: { comfyui_version: "0.38.1" } });
  }, () => "http://127.0.0.1:8188", async () => ({ ok: true }));
  try {
    await assert.rejects(client.submit("", { ...input, packRecipe: source }), /version|changed|0.38.1/);
    assert.equal(posts, 0);
  } finally { client.dispose(); }
  let endpoint = "http://127.0.0.1:8188";
  let version: string | undefined;
  const changing = new ComfyUiClient(async url => {
    if (url.endsWith("/prompt")) posts++;
    return Response.json({ system: { comfyui_version: version } });
  }, () => endpoint, async () => {
    endpoint = "http://127.0.0.1:8888";
    return { ok: true };
  });
  try {
    await assert.rejects(changing.submit("", { ...input, packRecipe: source }), /verify its version/);
    version = "0.38.0";
    await assert.rejects(changing.submit("", { ...input, packRecipe: source }), /engine changed/);
    assert.equal(posts, 0);
  } finally { changing.dispose(); }
});

const live = process.env.ARKE_RECIPE_SMOKE === "1";
it(live ? "lands one SDXL image on the selected loopback engine" : "lands only node 9 after removing the running recipe", { timeout: live ? 600000 : 60000 }, async () => {
  const root = await tempDir("arke-pack-recipe-");
  const url = live ? process.env.ARKE_RECIPE_URL! : "http://127.0.0.1:51999";
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const models = live ? process.env.ARKE_RECIPE_MODELS! : join(root, "models");
  assert.ok(models);
  let mode = "valid", posts = 0;
  let sentSeed: number | undefined;
  let removeOnPoll: (() => Promise<void>) | undefined;
  let expected: Uint8Array | undefined;
  const fake = encodePng(solidImage(64, 64, [20, 30, 40, 255]));
  const transport = async (path: string, init?: RequestInit) => {
    if (!path.startsWith(url + "/")) throw new Error("Unexpected engine target");
    if (path.includes("/history/") && removeOnPoll) {
      await removeOnPoll();
      removeOnPoll = undefined;
    }
    if (path.endsWith("/prompt")) {
      posts++;
      const graph = JSON.parse(String(init?.body)).prompt;
      assert.equal(graph["6"].inputs.text, prompt);
      assert.equal(JSON.stringify(graph).split(prompt).length, 2);
      assert.equal(graph["3"].inputs.steps, 18);
      sentSeed = graph["3"].inputs.seed;
    }
    if (live) {
      const response = await fetch(path, init);
      if (path.includes("/view?")) {
        const clean = sanitizeComfyUiMedia("result.png", new Uint8Array(await response.clone().arrayBuffer()));
        assert(clean.ok);
        expected = clean.data;
      }
      return response;
    }
    if (path.endsWith("/system_stats")) return Response.json({ system: { comfyui_version: "0.38.0" } });
    if (path.endsWith("/object_info")) return Response.json(Object.fromEntries(recipeNodeClasses(draft).map(name => [name, {}])));
    if (path.endsWith("/prompt")) return Response.json({ prompt_id: "abc" });
    if (path.endsWith("/queue")) return Response.json({ queue_pending: [], queue_running: [] });
    if (path.endsWith("/history/abc")) return Response.json({ abc: { status: { completed: true, status_str: "success" }, outputs: {
      "8": { images: [{ filename: "decoy.png", type: "output", subfolder: "" }] },
      "9": { images: [{ filename: "pencil.png", type: "output", subfolder: "" }] },
    } } });
    if (path.includes("/view?")) {
      assert.equal(new URL(path).searchParams.get("filename"), "pencil.png");
      expected = fake;
      return new Response(Buffer.from(fake), { headers: { "Content-Type": "image/png" } });
    }
    return Response.json({});
  };
  const service = new ComfyUiEngineService({
    appRoot: root, homeDir: root, recipes: [{ id: draft.id, displayName: draft.displayName, capability: "image",
      version: 1, nodeClasses: recipeNodeClasses(draft), minVramMb: 6000, recommendedVramMb: 8000,
      checkpoints: draft.requires.checkpoints, customNodes: [], identity: comfyUiRecipeIdentity(draft) }],
    fetch: transport, fileExists: async path => live ? access(path).then(() => true, () => false) : mode !== "missing",
    hashFile: async path => {
      if (!live) return mode === "bad" ? "0".repeat(64) : source.recipe.checkpoint.sha256;
      const hash = createHash("sha256");
      for await (const bytes of createReadStream(path)) hash.update(bytes);
      return hash.digest("hex");
    },
    listDirectories: async () => [], writeTextFile: async () => {}, readNodeRef: async () => null,
    createSupervisor: () => { throw new Error("No spawned engine"); },
    registerSupervisorExitBackstop: () => () => {}, createProcessEpoch: () => "test",
  });
  const client = new ComfyUiClient(transport, () => service.baseUrl(), id => service.preflight(id));
  const provider = new FsWorldProvider(root);
  const { coordinator, server } = createStudioHost({ appRoot: root, provider, adapter: null, appVersion: "recipe-test",
    manifest: { manifestVersion: 1, generated: "2026-12-01", models: [] }, changeLogPath: join(root, "changes.jsonl"),
    storageHealth: null, systemResources: null, recoveryControl: null, recoveryHistory: null,
    comfyui: { service }, dispatchClients: { comfyui: client } });
  try {
    await server.start(0);
    const { worldId } = await provider.createWorld({ name: "Sketchbook" });
    await coordinator.openWorld(worldId);
    await service.applySettings({ enginePath: null, engineUrl: url, modelsDir: models });
    const registry = coordinator.extensions!;
    const file = join(root, "sketchbook.arke-extension");
    await writeFile(file, await writeZip([{ name: "extension.json", data }]));
    const plan = await registry.store.preview(file);
    await registry.store.install(file, plan.pack.digest, null);
    await registry.refresh();
    const row = registry.snapshot().packages[0]!;
    assert("revision" in row);
    const model = coordinator.getState().app.manifest!.models.find(m => isPackRecipe(m.id))!;
    assert.equal(model.id, installed.id);
    assert(!JSON.stringify(coordinator.getState()).includes("KSampler"));
    if (!live) {
      for (mode of ["missing", "bad"]) {
        const check = await service.preflight(model.id, true);
        assert(!check.ok);
        assert.match(check.reason, /sd_xl_base/);
      }
      mode = "valid";
    }
    assert.deepEqual(await service.preflight(model.id), { ok: true });
    removeOnPoll = async () => {
      await registry.store.change(row.id, row.revision, "remove");
      await registry.refresh();
    };
    const job = await coordinator.enqueueJob({ worldId, model: model.id, provider: model.provider, capability: "image",
      target: { kind: "recipe-test" }, params: { prompt, ...(live ? { seed: 42 } : {}), output: { aspect: "1:1" } },
      estimatedMicroUsd: estimateMicroUsd(model, { images: 1 }), landing: { dir: "media/recipe" } });
    const journal = new JobJournal(join(root, "queue/jobs.jsonl"));
    let status = job.status;
    const deadline = Date.now() + (live ? 480000 : 35000);
    while (Date.now() < deadline && ["queued", "submitting", "running"].includes(status)) {
      await sleep(100);
      status = coordinator.getState().app.jobs.find(item => item.id === job.id)?.status ?? status;
    }
    assert.equal(status, "succeeded");
    const latest = (await journal.readFolded()).find(item => item.id === job.id)!;
    assert.equal(latest.status, "succeeded", latest.error ?? latest.status);
    assert.equal(posts, 1);
    assert(Number.isInteger(sentSeed));
    assert.equal(latest.params.seed, sentSeed);
    if (live) assert.equal(sentSeed, 42);
    assert.equal(removeOnPoll, undefined);
    assert.equal(latest.landedFiles?.length, 1);
    const landed = await readFile(join(provider.openStore()!.dir, latest.landedFiles![0]!));
    assert(expected);
    assert.equal(Buffer.compare(landed, expected), 0);
    if (live) console.log(JSON.stringify({ engine: job.recipe?.engineVersion, digest: job.recipe?.templateDigest,
      archive: plan.pack.digest, candidateSha256: createHash("sha256").update(landed).digest("hex"),
      bytes: landed.length, width: landed.readUInt32BE(16), height: landed.readUInt32BE(20) }));
  } finally {
    await server.stop();
    await provider.close();
    await service.dispose();
    client.dispose();
  }
});
