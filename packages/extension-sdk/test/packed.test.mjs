import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

  const { ExtensionStore } = await import("../../coordinator/src/extensions/store.ts");
  const store = new ExtensionStore(join(cwd, "profile"));
  const sums = (await readFile(join(cwd, "SHA256SUMS"), "utf8")).trim().split("\n");
  assert.equal(sums.length, 3);
  for (const row of sums) {
    const [digest, name] = row.split("  ");
    const inspected = JSON.parse((await run("inspect", name)).stdout);
    assert.equal(inspected.sha256, digest);
    await store.install(join(cwd, name), digest, null);
    assert.equal((await store.get(inspected.id)).pack.digest, digest);
  }
  assert.equal((await store.get("writer.fantasy")).pack.digest, valid.sha256);
});
