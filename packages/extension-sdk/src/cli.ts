#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { pairWriter, pairingCode } from "../../coordinator/src/harness/writing-wire.js";
import type { WritingProgress, WritingRuntime } from "../../contracts/src/extension-writing.js";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ExtensionIdSchema, EXTENSION_MANIFEST_BYTES, extensionSkillId, readExtensionManifest } from "../../contracts/src/extension-manifest.js";
import { wireToolName } from "../../contracts/src/extension-tools.js";
import { inspectExtension, readPackFile } from "../../coordinator/src/extensions/archive.js";
import { writeZip } from "../../coordinator/src/productions/zip.js";

const usage = [
  "arke-extension init publisher.package [--template skill|starter|effect|model|recipe|provider|report|formats|tool|panel|sheets|workflow|writing]",
  "arke-extension check-writer <folder>",
  "arke-extension validate <folder>",
  "arke-extension pack <folder> --out <file.arke-extension>",
  "arke-extension inspect <file.arke-extension>",
].join("\n");

async function init(id: string, template = "skill") {
  if (!ExtensionIdSchema.safeParse(id).success) throw new Error("Use a lowercase publisher.package ID.");
  const samples: Record<string, string> = { skill: "example", starter: "starter", effect: "fireflies", model: "ink",
    recipe: "sketchbook", provider: "image-service", report: "repetition", formats: "formats", tool: "continuity", panel: "inspector", sheets: "mythology", workflow: "listening", writing: "writing" };
  const sample = fileURLToPath(new URL("./" + samples[template] + "/", import.meta.url));
  const manifest = readExtensionManifest(await readFile(join(sample, "extension.json")));
  manifest.id = id;
  await mkdir(id);
  if (manifest.contributes.skills.length) await mkdir(join(id, "skills"));
  for (const skill of manifest.contributes.skills) {
    await writeFile(join(id, skill.bodyPath), await readFile(join(sample, skill.bodyPath)), { flag: "wx" });
  }
  await writeFile(join(id, "extension.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  console.log("Created " + id + ". Edit extension.json" + (manifest.contributes.skills.length ? " and skills/magic.md." : "."));
}

// Only visit the two defined levels. Never walk an arbitrary directory or
// follow a skill folder symlink into a different project.
async function pack(folder: string) {
  const entries = await readdir(folder, { withFileTypes: true });
  const hasSkills = entries.some(file => file.name === "skills" && file.isDirectory());
  if (entries.length !== (hasSkills ? 2 : 1) || !entries.some(file => file.name === "extension.json" && file.isFile())) {
    throw new Error("The pack folder should contain only extension.json and the skills directory.");
  }
  const data = await readPackFile(join(folder, "extension.json"), EXTENSION_MANIFEST_BYTES);
  const manifest = readExtensionManifest(data);
  const files = [{ name: "extension.json", data }];
  const names = new Set(hasSkills ? await readdir(join(folder, "skills")) : []);
  for (const skill of manifest.contributes.skills) {
    if (!names.delete(skill.bodyPath.slice("skills/".length))) throw new Error("Missing " + skill.bodyPath);
    files.push({ name: skill.bodyPath, data: await readPackFile(join(folder, skill.bodyPath), EXTENSION_MANIFEST_BYTES) });
  }
  if (names.size) throw new Error("Remove unlisted files from the skills directory.");
  return writeZip(files);
}

async function checkWriter(runtime?: WritingRuntime) {
  if (!runtime) throw new Error("Choose a writing runtime pack.");
  const lines = createInterface({ input: process.stdin });
  console.error("Paste the one-use local pairing code, then press Enter.");
  const code = pairingCode((await lines[Symbol.asyncIterator]().next()).value ?? "");
  lines.close();
  if (!code) throw new Error("Invalid pairing code.");
  const wire = await pairWriter(runtime, code);
  const request = randomUUID();
  const timer = setTimeout(() => wire.close(request), 10_000);
  const progress: WritingProgress = { status: "writing-bridge", phase: "reviewing" };
  try {
    await wire.review(request, async () => "The river was still.\n\nThen a bell rang.", () => true, progress);
    console.log("Passed handshake, chapter read, review text and usage.");
  } catch { throw new Error("Check frame order, size and completion within ten seconds."); }
  finally { clearTimeout(timer); wire.close(); }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: { type: "string" }, template: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) return console.log(usage);
  const [command, source] = positionals;
  if (positionals.length !== 2 || !source || (command !== "pack" && values.out !== undefined)) throw new Error(usage);
  if (values.template !== undefined && (command !== "init" || !["skill", "starter", "effect", "model", "recipe", "provider", "report", "formats", "tool", "panel", "sheets", "workflow", "writing"].includes(values.template))) throw new Error(usage);
  if (command === "init") return init(source, values.template);
  if (command === "check-writer") return checkWriter((await inspectExtension(await pack(source))).manifest.contributes.writing);
  if (command !== "validate" && command !== "inspect" && command !== "pack") throw new Error(usage);
  const bytes = command === "inspect" ? await readPackFile(source) : await pack(source);
  const { manifest, digest } = await inspectExtension(bytes);
  if (command === "pack") {
    if (!values.out?.endsWith(".arke-extension")) throw new Error(usage);
    await writeFile(values.out, bytes, { flag: "wx" });
  }
  console.log(JSON.stringify({ id: manifest.id, version: manifest.version, apiVersion: manifest.apiVersion,
    skills: manifest.contributes.skills.map(skill => extensionSkillId(manifest, skill)),
    ...(manifest.contributes.writing ? { writing: manifest.id + "/" + manifest.contributes.writing.id } : {}),
    ...(manifest.contributes.workflows ? { workflows: manifest.contributes.workflows.map(item => manifest.id + "/" + item.id) } : {}),
    ...(manifest.contributes.sheets ? { sheets: manifest.contributes.sheets.map(item => manifest.id + "/" + item.id) } : {}),
    ...(manifest.contributes.panels ? { panels: manifest.contributes.panels.map(p => ({
      id: manifest.id + "/" + p.id, slot: p.slot,
    })) } : {}),
    ...(manifest.contributes.tools ? { tools: manifest.contributes.tools.map(tool => ({
      id: manifest.id + "/" + tool.id, name: wireToolName(manifest.id, tool.id), access: tool.access,
    })) } : {}),
    ...(manifest.contributes.formats ? { formats: manifest.contributes.formats.map(format => ({
      id: manifest.id + "/" + format.id, target: format.target,
    })) } : {}),
    ...(manifest.contributes.reports ? { reports: manifest.contributes.reports.map(report => ({
      id: manifest.id + "/" + report.id, target: report.target,
    })) } : {}),
    ...(manifest.contributes.starter ? { sheets: manifest.contributes.starter.sheets.map(sheet => sheet.id) } : {}),
    ...(manifest.contributes.effects ? { effects: manifest.contributes.effects.map(effect => manifest.id + "/" + effect.id) } : {}),
    ...(manifest.contributes.models ? { models: manifest.contributes.models.map(model => manifest.id + "/" + model.id) } : {}),
    ...(manifest.contributes.recipes ? { recipes: manifest.contributes.recipes.map(recipe => manifest.id + "/" + recipe.id) } : {}),
    ...(manifest.contributes.providers ? { providers: manifest.contributes.providers.map(p => ({ id: manifest.id + "/" + p.id, origin: p.origin })) } : {}),
    sha256: digest }, null, 2));
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Could not process the extension.");
  process.exitCode = 1;
});
