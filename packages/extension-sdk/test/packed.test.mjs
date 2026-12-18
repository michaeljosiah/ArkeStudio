import { mockWriter } from "../../../docs/extensions/mock-writer.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);

it("installs outside the workspace, builds a repeatable pack and opens it in Studio", { timeout: 180000 }, async t => {
  const cwd = await mkdtemp(join(tmpdir(), "arke-author-"));
  t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 5 }));
  const npm = process.env.npm_execpath;
  assert.ok(npm, "Run with npm test");
  const node = (...args) => exec(process.execPath, args, { cwd, timeout: 90000 });
  const result = await exec(process.execPath, [npm, "pack", "--json", "--pack-destination", cwd]);
  const [packed] = JSON.parse(result.stdout);
  assert.ok(packed.files.every(file => /^(dist\/|README.md$|package.json$|LICENSE)/.test(file.path)));
  await cp("../../docs/extensions/workshop", cwd, { recursive: true });
  await node(npm, "install", "--no-audit", "--no-fund", "--ignore-scripts", "./" + packed.filename);
  await node(npm, "ci", "--offline", "--ignore-scripts");
  await node(npm, "run", "examples");
  await node(npm, "run", "validate");
  await node(npm, "test");
  await node(npm, "run", "pack");
  const bin = join(cwd, "node_modules/@arke-studio/extension-sdk/dist/cli.js");
  const run = (...args) => node(bin, ...args);
  await assert.rejects(run("init", "writer.fantasy"), /EEXIST/);
  const valid = JSON.parse((await run("validate", "writer.fantasy")).stdout);
  assert.deepEqual(valid.skills, ["writer.fantasy/magic"]);
  const starter = JSON.parse((await run("inspect", "river.arke-extension")).stdout);
  assert.deepEqual(starter.sheets, ["river-keeper", "forgotten-ford"]);
  const summer = JSON.parse((await run("inspect", "summer.arke-extension")).stdout);
  assert.deepEqual(summer.effects, ["writer.summer/fireflies"]);
  await run("init", "writer.ink", "--template", "model");
  await run("pack", "writer.ink", "--out", "ink.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "ink.arke-extension")).stdout).models, ["writer.ink/ink"]);
  await run("init", "writer.pencil", "--template", "recipe");
  await run("pack", "writer.pencil", "--out", "pencil.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "pencil.arke-extension")).stdout).recipes, ["writer.pencil/pencil-study"]);
  await run("init", "writer.sunrise", "--template", "provider");
  await run("pack", "writer.sunrise", "--out", "sunrise.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "sunrise.arke-extension")).stdout).providers,
    [{ id: "writer.sunrise/illustrator", origin: "http://127.0.0.1:49184" }]);
  await run("init", "writer.repeat", "--template", "report");
  await run("pack", "writer.repeat", "--out", "repeat.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "repeat.arke-extension")).stdout).reports,
    [{ id: "writer.repeat/repeat", target: "selection-wasm-v1" }]);
  await run("init", "writer.files", "--template", "formats");
  await run("pack", "writer.files", "--out", "files.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "files.arke-extension")).stdout).formats.map(f => f.target),
    ["html-reading-v1", "outline-json-v1", "pcm16-gain-v1"]);
  await run("init", "writer.rules", "--template", "tool");
  await run("pack", "writer.rules", "--out", "rules.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "rules.arke-extension")).stdout).tools,
    [{ id: "writer.rules/cost", name: "ext_writer_rules_cost", access: "read" }]);
  await run("init", "writer.proof", "--template", "writing");
  const peer = await mockWriter();
  t.after(() => peer.close());
  await new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [bin, "check-writer", "writer.proof"], { cwd, timeout: 20000 },
      (error, stdout) => error ? reject(error) : stdout.includes("Passed handshake") ? resolve() : reject(new Error("Missing completion")));
    child.stdin.end(peer.code + "\n");
  });
  await run("pack", "writer.proof", "--out", "proof.arke-extension");
  assert.equal(JSON.parse((await run("inspect", "proof.arke-extension")).stdout).writing, "writer.proof/reader");
  await run("init", "writer.audio", "--template", "workflow");
  await run("pack", "writer.audio", "--out", "audio.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "audio.arke-extension")).stdout).workflows,
    ["writer.audio/listening-copy"]);
  await run("init", "writer.myths", "--template", "sheets");
  await run("pack", "writer.myths", "--out", "myths.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "myths.arke-extension")).stdout).sheets,
    ["writer.myths/deity", "writer.myths/magic-system"]);
  await run("init", "writer.inspector", "--template", "panel");
  await run("pack", "writer.inspector", "--out", "inspector.arke-extension");
  assert.deepEqual(JSON.parse((await run("inspect", "inspector.arke-extension")).stdout).panels,
    [{ id: "writer.inspector/continuity", slot: "chapter.inspector" }]);
  const { ExtensionStore } = await import("../../coordinator/src/extensions/store.ts");
  const store = new ExtensionStore(join(cwd, "profile"));
  const sums = new Map((await readFile(join(cwd, "SHA256SUMS"), "utf8")).trim().split("\n")
    .map(line => line.split("  ").reverse()));
  assert.equal(sums.size, 3);
  const archives = {};
  for (const name of ["fantasy", "river", "summer", "ink", "pencil", "sunrise", "repeat", "files", "rules", "inspector", "myths", "audio", "proof"]) {
    const archive = name + ".arke-extension";
    const inspected = JSON.parse((await run("inspect", archive)).stdout);
    assert.equal(inspected.id, "writer." + name);
    assert.equal(inspected.apiVersion, 1);
    if (sums.has(archive)) assert.equal(inspected.sha256, sums.get(archive));
    const rebuilt = JSON.parse((await run("validate", inspected.id)).stdout);
    assert.equal(rebuilt.sha256, inspected.sha256, "independent rebuild of " + name);
    await store.install(join(cwd, archive), inspected.sha256, null);
    assert.equal((await store.get(inspected.id)).pack.digest, inspected.sha256);
    archives[archive] = inspected.sha256;
  }
  const manifest = join(cwd, "writer.ink/extension.json");
  const future = JSON.parse(await readFile(manifest, "utf8"));
  await writeFile(manifest, JSON.stringify({ ...future, apiVersion: 99 }));
  await assert.rejects(run("validate", "writer.ink"), /apiVersion/);
  for (const archive of ["first.arke-extension", "second.arke-extension"]) {
    await run("pack", "writer.fantasy", "--out", archive);
    assert.deepEqual(JSON.parse((await run("inspect", archive)).stdout), valid);
  }
  const first = join(cwd, "first.arke-extension");
  assert.deepEqual(await readFile(first), await readFile(join(cwd, "second.arke-extension")));
  await writeFile(join(cwd, "writer.fantasy/.env"), "example");
  await assert.rejects(run("validate", "writer.fantasy"), /only extension.json/);
  await rm(join(cwd, "writer.fantasy/.env"));
  await rm(join(cwd, "writer.fantasy/skills/magic.md"));
  await assert.rejects(run("validate", "writer.fantasy"), /Missing skills/);

  const [consumer] = [...(await readFile("README.md", "utf8")).matchAll(/```ts\r?\n([\s\S]+?)```/g)].map(match => match[1]);
  assert.ok(consumer, "SDK TypeScript example");
  await writeFile(join(cwd, "consumer.ts"), consumer);
  await node(resolve("../../node_modules/typescript/bin/tsc"), "--noEmit", "--strict", "--module", "NodeNext", "--target", "ES2022", "consumer.ts");
  const sdk = await node("--input-type=module", "-e", 'import * as sdk from "@arke-studio/extension-sdk"; console.log(JSON.stringify(Object.keys(sdk)))');
  assert.deepEqual(JSON.parse(sdk.stdout), ["EXTENSION_API_VERSION", "extensionSkillId", "readExtensionManifest"]);

  assert.equal((await store.get("writer.fantasy")).pack.digest, valid.sha256);
  await copyStarterWorld(cwd, store, archives["river.arke-extension"]);
  const report = { platform: process.platform, node: process.version, sdk: packed.version, api: 1,
    tarball: createHash("sha256").update(await readFile(join(cwd, packed.filename))).digest("hex"), archives };
  t.diagnostic("Extension consumer " + JSON.stringify(report));
  if (process.env.ARKE_EXTENSION_ARTIFACTS) {
    // Export only tested files. The temporary project also holds negative fixtures and local profiles.
    const directory = process.env.ARKE_EXTENSION_ARTIFACTS;
    await mkdir(directory);
    for (const name of [packed.filename, "package.json", "package-lock.json", "examples.test.mjs", "checksums.mjs"]) {
      await cp(join(cwd, name), join(directory, "workshop", name));
    }
    for (const name of Object.keys(archives)) await cp(join(cwd, name), join(directory, "samples", name));
    const lines = Object.entries(archives).map(([name, digest]) => digest + "  " + name);
    await writeFile(join(directory, "samples/SHA256SUMS"), lines.join("\n") + "\n");
    await writeFile(join(directory, "qualification.json"), JSON.stringify(report, null, 2) + "\n");
  }
  if (process.env.ARKE_EXTENSION_REPORT)
    await writeFile(process.env.ARKE_EXTENSION_REPORT, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
});

async function copyStarterWorld(cwd, store, digest) {
  const { createStudioHost, FsWorldProvider } = await import("@arke-studio/coordinator");
  const start = async folder => {
    const appRoot = join(cwd, folder);
    const provider = new FsWorldProvider(appRoot);
    const { coordinator, server } = createStudioHost({ appRoot, provider, adapter: null, appVersion: "consumer",
      changeLogPath: join(appRoot, "changes.jsonl"), storageHealth: null, systemResources: null,
      recoveryControl: null, recoveryHistory: null });
    await server.start(0);
    return { provider, coordinator, close: async () => { await server.stop(); await provider.close(); } };
  };
  const first = await start("profile");
  const { worldId, slug } = await first.provider.createWorld({ name: "River" });
  try {
    await first.coordinator.openWorld(worldId);
    const id = "writer.river";
    const { revision } = await store.get(id);
    const preview = await first.coordinator.starter({ kind: "preview-starter", id, revision, worldId });
    assert.equal(preview.status, "starter");
    const result = await first.coordinator.starter({ kind: "stage-starter", id, revision, worldId,
      sheets: preview.starter.sheets.map(sheet => sheet.id), base: preview.base });
    assert.equal(result.status, "staged");
    assert.equal(first.provider.openStore().getBundle().sheets.length, 0);
    assert.equal((await first.provider.gate().accept(result.proposalId)).status, "accepted");
    await store.change(id, revision, "disable");
    await store.change(id, (await store.get(id)).revision, "remove");
    await first.coordinator.extensions.refresh();
  } finally { await first.close(); }
  await cp(join(cwd, "profile/worlds", slug), join(cwd, "second/worlds", slug), { recursive: true });
  const second = await start("second");
  try {
    await second.coordinator.openWorld(worldId);
    assert.deepEqual(second.coordinator.extensions.snapshot().packages, []);
    const keeper = second.provider.openStore().getBundle().sheets.find(sheet => sheet.id === "river-keeper");
    assert.deepEqual(keeper.links, ["forgotten-ford"]);
    const registry = second.coordinator.extensions;
    await registry.store.install(join(cwd, "river.arke-extension"), digest, null);
    await registry.refresh();
    assert.equal(registry.snapshot().packages[0].id, "writer.river");
    assert.equal(second.provider.openStore().getBundle().sheets.length, 2);
  } finally { await second.close(); }
}
