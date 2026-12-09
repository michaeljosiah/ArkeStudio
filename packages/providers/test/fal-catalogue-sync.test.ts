import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";
import { FAL_ENDPOINTS } from "../src/fal-catalogue.generated.js";

const run = promisify(execFile);
const route = "bytedance/seedance-2.5/text-to-video";
const discovery = Object.values(FAL_ENDPOINTS).filter((id) => id !== route)
  .map((id) => ({ id, title: id, pricingInfoOverride: "$0.08 per image" }));
const rate = "For 480p, your request will cost roughly **$0.2205** per second of generated video, " +
  "for 720p, you will be charged roughly **$0.4730** per second of generated video, " +
  "for 1080p, roughly **$1.164** per second of generated video.";

it("refreshes an active unlisted route from its own price and leaves the catalogue intact when it cannot verify it", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "arke-fal-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, "scripts", "sync-fal-catalogue.mjs");
  const output = join(root, "src", "fal-catalogue.generated.ts");
  await mkdir(join(root, "scripts"));
  await mkdir(join(root, "src"));
  await copyFile(new URL("../scripts/sync-fal-catalogue.mjs", import.meta.url), script);

  async function sync(status: string, docId = route, price = rate, returnedId = route) {
    const exact = { endpoint_id: returnedId, metadata: { status, display_name: "Seedance 2.5" }, retires_at: null, replacement: null };
    const markdown = ["- **Model ID**: `" + docId + "`", "## Pricing", price, "## Example", "$8 per second"].join("\n");
    const preload = `globalThis.fetch = async (url) => {
      if (url === "https://fal.ai/api/models?page=1&limit=100") return Response.json({ items: ${JSON.stringify(discovery)}, pages: 1 });
      if (url === ${JSON.stringify("https://api.fal.ai/v1/models?endpoint_id=" + encodeURIComponent(route))}) return Response.json({ models: [${JSON.stringify(exact)}] });
      if (url === ${JSON.stringify("https://fal.ai/models/" + route + "/llms.txt")}) return new Response(${JSON.stringify(markdown)});
      throw Error("Unexpected request " + url);
    };`;
    return run(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(preload), script]);
  }

  await sync("active");
  const generated = await readFile(output, "utf8");
  const rows = JSON.parse(generated.match(/FAL_MODELS: readonly ManifestModel\[\] = (\[[\s\S]*?\]) as const;/)![1]!);
  const model = rows.find((row: { id: string }) => row.id === "seedance-2.5");
  assert.equal(rows.length, Object.keys(FAL_ENDPOINTS).length);
  assert.equal(model.pricing.microUsdPerSecond, 473000);
  assert.deepEqual(model.pricing.byResolution, { "480p": 220500, "720p": 473000, "1080p": 1164000 });
  assert.ok(generated.includes('"seedance-2.5": "bytedance/seedance-2.5/text-to-video"'));

  await writeFile(output, "previously reviewed catalogue");
  await assert.rejects(sync("deprecated"), /missing or retiring/);
  await assert.rejects(sync("active", route, rate, route + "-other"), /missing or retiring/);
  await assert.rejects(sync("active", route + "-other"), /missing exact model ID/);
  await assert.rejects(sync("active", route, "Ask for a quote"), /cannot read.*published price/);
  assert.equal(await readFile(output, "utf8"), "previously reviewed catalogue");
});
