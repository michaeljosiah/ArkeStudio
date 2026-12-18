import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioHost, FsWorldProvider } from "@arke-studio/coordinator";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.ts";
import { manageExtensions } from "../src/extensions.ts";
import { devCipher } from "../../../packages/coordinator/src/credentials/dev-cipher.ts";
import { mockImageService } from "../../../docs/extensions/mock-image-service.mjs";

// Real built Settings, preload and authenticated host. Substitute only file selection
// and the user's dialog answers. Everything is confined to a disposable profile.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "arke-extension-smoke-"));
const provider = new FsWorldProvider(dir);
const model = process.argv.includes("--model");
const service = process.argv.includes("--service") ? mockImageService() : null;
const { server, coordinator } = createStudioHost({ provider, adapter: null, appRoot: dir, appVersion: "smoke",
  ...(model || service ? { manifest: { manifestVersion: 1, generated: "2026-12-01", models: [] } } : {}),
  ...(service ? { cipher: devCipher(), dispatchClients: {} } : {}),
  transportAuth: { token: randomBytes(32).toString("hex"), allowedOrigins: ["file://", "null"] },
  changeLogPath: join(dir, "changes.jsonl"), storageHealth: null, systemResources: null,
  recoveryControl: null, recoveryHistory: null });
try {
  const source = join(dir, "fantasy.arke-extension");
  const entries = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(join(root, "docs/extensions/example", name)) })));
  await writeFile(source, await writeZip(entries));
  const manifest = JSON.parse(entries[0].data.toString());
  async function update(name, permissions) {
    const path = join(dir, name + ".arke-extension");
    const data = Buffer.from(JSON.stringify({ ...manifest, version: "2.0.0", permissions }));
    await writeFile(path, await writeZip([{ name: "extension.json", data }, entries[1]]));
    return path;
  }
  const selections = [undefined, source, await update("excess", ["chapter:read"]), await update("upgrade", []), source];
  const session = await server.start();
  const starter = process.argv.includes("--starter");
  if (service) {
    service.server.listen(0, "127.0.0.1");
    await once(service.server, "listening");
    const pack = JSON.parse(await readFile(join(root, "docs/extensions/image-service/extension.json"), "utf8"));
    pack.contributes.providers[0].origin = "http://127.0.0.1:" + service.server.address().port;
    await writeFile(source, await writeZip([{ name: "extension.json", data: Buffer.from(JSON.stringify(pack)) }]));
    selections.unshift(source);
  }
  if (model) {
    const data = await readFile(join(root, "docs/extensions/ink/extension.json"));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    selections.unshift(source);
  }
  if (starter) {
    const { worldId } = await provider.createWorld({ name: "Tales of the River" });
    await coordinator.openWorld(worldId);
    const data = await readFile(join(root, "docs/extensions/starter/extension.json"));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    selections.unshift(source);
  }
  const main = join(dir, "main.cjs");
  await writeFile(main, "(" + electronMain.toString() + ")().catch(e => { console.error(e); require('electron').app.exit(1); });");
  const child = spawn(createRequire(import.meta.url)("electron"), [main], {
    stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true,
  });
  const actions = [];
  child.on("message", async command => {
    actions.push(command.kind);
    const reply = await manageExtensions(coordinator.extensions, command, {
      ready: () => true, pick: async () => selections.shift(), confirm: async () => true,
      readToken: () => service?.token,
      starter: input => coordinator.starter(input),
    });
    if (child.connected) child.send(reply);
  });
  const resources = process.argv.includes("--packaged") ? join(root, "apps/desktop/release/win-unpacked/resources") : undefined;
  child.send({ root, dir, resources, starter, model, service: !!service, screenshots: process.argv.includes("--screenshots"), ...session });
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  if (service) {
    assert.deepEqual(actions, ["install", "image-service", "image-service", "image-service", "image-service"]);
    assert(coordinator.getState().app.manifest.models[0].imageService.ready);
    assert(!JSON.stringify(coordinator.getState()).includes(service.token));
    assert.equal(service.count().posts, 0);
    console.log("Connected, checked, forgot and reconnected a local mock provider without a submission.");
  } else if (model) {
    assert.deepEqual(actions, ["install"]);
    assert.equal(coordinator.getState().app.manifest.models[0].providerModelId, "example/ink-v1");
    console.log("The synthetic fal model appears in Settings without credentials or a live call.");
  } else if (starter) {
    assert.deepEqual(actions, ["install", "preview-starter", "stage-starter"]);
    assert.equal(provider.openStore().getBundle().sheets.length, 0);
    assert.equal((await provider.gate().listOpen()).length, 1);
    console.log("The starter created one proposal and no live sheets before approval.");
  } else {
    assert.deepEqual(actions, ["install", "install", "install", "install", "rollback", "disable", "enable", "remove", "install", "remove"]);
    assert.deepEqual(coordinator.extensions.snapshot().packages, []);
    console.log("Cancelled, installed, refused extra access, updated, rolled back, disabled, re-enabled, removed and reinstalled.");
  }
} finally {
  service?.server.close();
  await server.stop();
  await provider.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
}

async function electronMain() {
  const { app, BrowserWindow, ipcMain } = require("electron");
  const { join } = require("node:path");
  const { once } = require("node:events");
  const [config] = await once(process, "message");
  app.setPath("userData", join(config.dir, "profile"));
  if (!config.screenshots) app.disableHardwareAcceleration();
  setTimeout(() => app.exit(1), 60000);
  await app.whenReady();
  ipcMain.handle("arke:remote-access", () => ({ status: { enabled: false, devices: [] } }));
  ipcMain.on("arke:get-theme", event => { event.returnValue = { preference: "system", resolved: "light" }; });
  ipcMain.on("arke:startup-state-ready", event => event.sender.send("arke:startup-state",
    { status: "ready", port: config.port, token: config.token }));
  ipcMain.handle("arke:extensions", async (_event, command) => {
    const reply = once(process, "message");
    process.send(command);
    return (await reply)[0];
  });
  const window = new BrowserWindow({ show: false, width: 1024, height: 768,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      preload: config.resources ? join(config.resources, "app.asar/dist/preload.cjs") : join(config.root, "apps/desktop/dist/preload.cjs") } });
  const client = config.resources ? join(config.resources, "client") : join(config.root, "packages/client/dist");
  await window.loadFile(join(client, "index.html"), { hash: "/settings/extensions" });
  const js = code => window.webContents.executeJavaScript(code);
  const pane = "document.querySelector('[data-screen=settings-extensions]')";
  async function wait(test) {
    for (let i = 0; i < 150; i++) {
      if (await js(test)) return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    throw new Error("Timed out waiting for " + test + " " + await js("document.body.innerText.slice(0, 1000)"));
  }
  async function capture(name) {
    if (!config.screenshots) return;
    await js("document.fonts.ready.then(() => true)");
    await new Promise(resolve => setTimeout(resolve, 350));
    const debuggerSession = window.webContents.debugger;
    debuggerSession.attach();
    const screenshot = await debuggerSession.sendCommand("Page.captureScreenshot", { format: "png" });
    debuggerSession.detach();
    const bytes = Buffer.from(screenshot.data, "base64");
    if (!bytes.length) throw new Error("Empty capture for " + name);
    await require("node:fs/promises").writeFile(join(config.root, "docs/extensions/" + name + ".png"), bytes);
  }
  const install = "Install from file…";
  if (config.starter || config.model || config.service) {
    async function click(label) {
      const button = "Array.from(document.querySelectorAll('button')).find(b => b.textContent === " +
        JSON.stringify(label) + " && !b.disabled)";
      await wait("Boolean(" + button + ")");
      await js(button + ".click()");
    }
    await click(install);
    if (config.service) {
      await click("Connect service");
      await wait(pane + "?.innerText.includes('Connected')");
      await click("Check access");
      await click("Forget token");
      await click("Connect service");
      await wait(pane + "?.innerText.includes('Connected')");
      await js("document.querySelector('a[href$=\"/settings/models\"]').click()");
      await wait("document.querySelector('[data-screen=settings-models]')?.innerText.includes('Paper sunrise')");
      app.exit(0);
      return;
    }
    if (config.model) {
      await wait(pane + "?.innerText.includes('Ink study demo')");
      await js("document.querySelector('a[href$=\"/settings/models\"]').click()");
      await wait("document.querySelector('[data-screen=settings-models]')?.innerText.includes('Ink study')");
      await capture("ink-model");
      app.exit(0);
      return;
    }
    await click("Preview starter…");
    const checks = "Array.from(document.querySelectorAll('[role=dialog] input[type=checkbox]'))";
    await wait(checks + ".length === 2");
    await js(checks + ".forEach(input => input.click())");
    await capture("preview-starter");
    await click("Create proposal");
    await wait(pane + "?.innerText.includes('Review proposals')");
    await js(pane + ".querySelector('a[href*=proposals]').click()");
    await wait("document.body.innerText.includes('Starter from example.river')");
    app.exit(0);
    return;
  }
  for (const [step, label] of [install, install, install, install, "Roll back to 1.0.0", "Disable", "Enable", "Remove", install, "Remove"].entries()) {
    console.log("Settings", step + 1, label);
    if (step === 7) window.setContentSize(390, 760);
    const button = "Array.from(" + pane + "?.querySelectorAll('button') ?? []).find(b => b.textContent === " +
      JSON.stringify(label) + " && !b.disabled)";
    await wait("Boolean(" + button + ")");
    if (step === 7) await wait("innerWidth <= 400");
    await wait(pane + ".scrollWidth <= " + pane + ".clientWidth + 1");
    if (step === 2) {
      await wait("Boolean(" + pane + ".querySelector('details'))");
      await js(pane + ".querySelector('details').open = true");
      await capture("installed-pack");
    }
    if (step === 3) {
      await wait(pane + ".innerText.includes('must request no permissions')");
      await wait(pane + ".innerText.includes('1.0.0')");
      await capture("permission-refused");
    }
    if (step === 5) await wait(pane + ".innerText.includes('1.0.0') && !" + pane + ".innerText.includes('Roll back to 1.0.0')");
    if (step === 6) await capture("disabled-pack");
    if (step === 8) await wait(pane + ".innerText.includes('No packs installed.')");
    await js(button + ".focus()");
    await wait("document.activeElement === " + button);
    await js("document.activeElement.click()");
    if (step === 0) await wait("document.activeElement === " + button);
  }
  await wait(pane + "?.innerText.includes('No packs installed.')");
  app.exit(0);
}
