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

// Real built Settings, preload and authenticated host. Substitute only file selection
// and the user's dialog answers. Everything is confined to a disposable profile.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "arke-extension-smoke-"));
const provider = new FsWorldProvider(dir);
const { server, coordinator } = createStudioHost({ provider, adapter: null, appRoot: dir, appVersion: "smoke",
  transportAuth: { token: randomBytes(32).toString("hex"), allowedOrigins: ["file://", "null"] },
  changeLogPath: join(dir, "changes.jsonl"), storageHealth: null, systemResources: null,
  recoveryControl: null, recoveryHistory: null });
try {
  const source = join(dir, "fantasy.arke-extension");
  const entries = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(join(root, "docs/extensions/example", name)) })));
  await writeFile(source, await writeZip(entries));
  const session = await server.start();
  const main = join(dir, "main.cjs");
  await writeFile(main, "(" + electronMain.toString() + ")().catch(e => { console.error(e); require('electron').app.exit(1); });");
  const child = spawn(createRequire(import.meta.url)("electron"), [main], {
    stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true,
  });
  const actions = [];
  child.on("message", async command => {
    actions.push(command.kind);
    const reply = await manageExtensions(coordinator.extensions, command, {
      ready: () => true, pick: async () => source, confirm: async () => true,
    });
    if (child.connected) child.send(reply);
  });
  child.send({ root, dir, ...session });
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  assert.deepEqual(actions, ["install", "disable", "enable", "remove"]);
  assert.deepEqual(coordinator.extensions.snapshot().packages, []);
  console.log("Skill pack installed, disabled, enabled and removed in sandboxed Settings.");
} finally {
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
  app.disableHardwareAcceleration();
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
      preload: join(config.root, "apps/desktop/dist/preload.cjs") } });
  await window.loadFile(join(config.root, "packages/client/dist/index.html"), { hash: "/settings/extensions" });
  const js = code => window.webContents.executeJavaScript(code);
  const pane = "document.querySelector('[data-screen=settings-extensions]')";
  async function wait(test) {
    for (let i = 0; i < 150; i++) {
      if (await js(test)) return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    throw new Error("Timed out waiting for " + test + " " + await js("document.body.innerText.slice(0, 1000)"));
  }
  for (const label of ["Install from file…", "Disable", "Enable", "Remove"]) {
    if (label === "Enable") window.setContentSize(390, 760);
    const button = "Array.from(" + pane + "?.querySelectorAll('button') ?? []).find(b => b.textContent === " +
      JSON.stringify(label) + " && !b.disabled)";
    await wait("Boolean(" + button + ")");
    if (label === "Enable") await wait("innerWidth <= 400");
    await wait(pane + ".scrollWidth <= " + pane + ".clientWidth + 1");
    await js(button + ".focus()");
    await wait("document.activeElement === " + button);
    await js("document.activeElement.click()");
  }
  await wait(pane + "?.innerText.includes('No skill packs installed.')");
  app.exit(0);
}
