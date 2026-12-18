import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioHost, FsWorldProvider } from "@arke-studio/coordinator";
import { stereoWavHeader } from "../../../packages/coordinator/src/audio/stereo-wav.ts";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.ts";
import { checkToolClients } from "./smoke-tool-clients.mjs";
import { SelectionReports } from "../src/selection-reports.ts";
import { runReport } from "../src/report-runner.ts";
import { createChapter, createProduction, saveChapter } from "../../../packages/coordinator/src/productions/ops.ts";
import { WorldStore } from "../../../packages/coordinator/src/world/store.ts";
import { directoryFixture } from "../test/directory-fixture.ts";
import { manageExtensions } from "../src/extensions.ts";
import { devCipher } from "../../../packages/coordinator/src/credentials/dev-cipher.ts";
import { mockWriter } from "../../../docs/extensions/mock-writer.mjs";
import { mockImageService } from "../../../docs/extensions/mock-image-service.mjs";
import { createNodeComfyUiEngine } from "../../../packages/coordinator/src/comfyui/node-engine.ts";
import { JobJournal } from "../../../packages/coordinator/src/queue/journal.ts";
import { ComfyUiClient } from "@arke-studio/providers";
import { estimateMicroUsd, isPackRecipe } from "@arke-studio/contracts";

// Built Settings, preload and authenticated host with a disposable profile. Supply
// file choices, dialog answers and the mock token. Only --recipe uses a live engine.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const live = process.argv.includes("--recipe");
if (live) {
  assert.equal(process.env.ARKE_RECIPE_SMOKE, "1", "Explicitly enable the local SDXL test.");
  assert.match(process.env.ARKE_RECIPE_URL ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
  assert(process.env.ARKE_RECIPE_MODELS);
}
const dir = await mkdtemp(join(tmpdir(), "arke-extension-smoke-"));
const provider = new FsWorldProvider(dir);
const model = process.argv.includes("--model");
const writer = process.argv.includes("--writer") ? await mockWriter() : null;
const service = process.argv.includes("--service") ? mockImageService() : null;
const engine = live ? createNodeComfyUiEngine(dir) : null;
const local = engine && new ComfyUiClient(engine.client.fetch, engine.client.baseUrl, engine.client.preflight);
const { server, coordinator } = createStudioHost({ provider, adapter: null, appRoot: dir, appVersion: "smoke",
  ...(model || service || live ? { manifest: { manifestVersion: 1, generated: "2026-12-01", models: [] } } : {}),
  ...(local ? { comfyui: { service: engine.service }, dispatchClients: { comfyui: local } } : {}),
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
  const pilot = process.argv.includes("--catalogue") ? await directoryFixture(dir) : null;
  const selections = [undefined, source, await update("excess", ["chapter:read"]), await update("upgrade", []), source];
  const session = await server.start();
  const starter = process.argv.includes("--starter");
  const afterSave = process.argv.includes("--report-save");
  const report = afterSave || process.argv.includes("--report");
  const panel = process.argv.includes("--panel");
  const workflow = process.argv.includes("--workflow");
  const sheets = process.argv.includes("--sheets");
  const tools = process.argv.includes("--tools");
  const formats = process.argv.includes("--formats");
  let chapterRoute;
  if (formats) {
    await writeFile(join(dir, "sample.json"), JSON.stringify({ chapters: [{ title: "海", body: "Café <img>" }] }));
    await writeFile(join(dir, "sample.wav"), Buffer.concat([Buffer.from(stereoWavHeader(48000)), Buffer.alloc(192000)]));
  }
  if (report || formats || tools || panel || workflow || writer) {
    const { worldId, slug } = await provider.createWorld({ name: "Selection reports" });
    const store = await WorldStore.open(join(dir, "worlds", slug));
    try {
      await createProduction(store, { title: "Story", format: "story" });
      const file = await createChapter(store, "story", { title: "River", order: 1 });
      await saveChapter(store, "story", file, "Beyond the river Río Azul Río Azul appears twice.");
    } finally { await store.close(); }
    await coordinator.openWorld(worldId);
    chapterRoute = "/w/" + worldId + "/p/story/story/chapters/river?view=manuscript";
    const data = await readFile(join(root, writer ? "docs/extensions/writing/extension.json" : workflow ? "docs/extensions/listening/extension.json" : panel ? "docs/extensions/inspector/extension.json" : tools ? "docs/extensions/continuity/extension.json" : formats ? "docs/extensions/formats/extension.json" : "docs/extensions/repetition/extension.json"));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    selections.unshift(source);
  }
  if (live) {
    await engine.service.applySettings({ enginePath: null, engineUrl: process.env.ARKE_RECIPE_URL, modelsDir: process.env.ARKE_RECIPE_MODELS });
    const { worldId } = await provider.createWorld({ name: "Local recipe verification" });
    await coordinator.openWorld(worldId);
    const data = await readFile(join(root, "docs/extensions/sketchbook/extension.json"));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    selections.unshift(source);
  }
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
  if (starter || sheets) {
    const { worldId } = await provider.createWorld({ name: "Tales of the River" });
    await coordinator.openWorld(worldId);
    const data = await readFile(join(root, sheets ? "docs/extensions/mythology/extension.json" : "docs/extensions/starter/extension.json"));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    selections.unshift(source);
  }
  if (sheets) chapterRoute = "/w/" + provider.openStore().worldId + "/cast";
  const main = join(dir, "main.cjs");
  await writeFile(main, "(" + electronMain.toString() + ")().catch(e => { console.error(e); require('electron').app.exit(1); });");
  const child = spawn(createRequire(import.meta.url)("electron"), [main], {
    stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true,
  });
  const actions = [];
  const inputs = [];
  const reports = new SelectionReports((program, text, signal) => {
    inputs.push(text.trim());
    const worker = join(resources ?? join(root, "apps/desktop/dist"), "bin/report-worker.cjs");
    return runReport(worker, program, text, signal,
      resources ? join(resources, "../Arke Studio.exe") : createRequire(import.meta.url)("electron"));
  });
  child.on("message", async ({ sequence, command }) => {
    actions.push(command.kind);
    const reply = await manageExtensions(coordinator.extensions, command, {
      directory: pilot?.directory,
      ready: () => true, pick: async () => selections.shift(), confirm: async () => true,
      readToken: () => service?.token,
      toolAccess: input => coordinator.toolAccess(input, { ready: () => true, confirm: async () => true, clients: () => [] }),
      format: input => coordinator.format(input, {
        ready: () => true, pick: async ext => join(dir, "sample." + ext), confirm: async () => true,
      }),
      report: input => reports.handle(input, coordinator.extensions, {
        ready: () => true, confirm: async () => true, capture: c => coordinator.captureReport(c),
      }),
      writing: input => coordinator.writingRuntime(input, {
        ready: () => true, confirm: async () => true, readToken: () => writer.code,
      }),
      listening: input => coordinator.listeningWorkflow(input),
      sheets: input => coordinator.customSheets(input),
      starter: input => coordinator.starter(input),
    });
    if (child.connected) child.send({ sequence, reply });
  });
  const resources = process.argv.includes("--packaged") ? join(root, "apps/desktop/release/win-unpacked/resources") : undefined;
  child.send({ root, dir, resources, pilot: !!pilot, starter, model, live, chapterRoute, formats, tools, panel, sheets, workflow, writer: !!writer, afterSave, service: !!service, screenshots: process.argv.includes("--screenshots"), ...session });
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  if (live) {
    assert.deepEqual(actions, ["install"]);
    const selected = coordinator.getState().app.manifest.models.find(m => isPackRecipe(m.id));
    assert(selected);
    const world = provider.openStore();
    const job = await coordinator.enqueueJob({ worldId: world.worldId, provider: selected.provider, model: selected.id,
      target: { kind: "local-smoke" }, capability: "image", estimatedMicroUsd: estimateMicroUsd(selected, { images: 1 }),
      params: { prompt: "Pencil sketch of a lighthouse with waves and rocks", output: { aspect: "1:1" } },
      landing: { dir: "media/recipe" } });
    const deadline = Date.now() + 480000;
    const status = () => coordinator.getState().app.jobs.find(row => row.id === job.id)?.status;
    while (Date.now() < deadline && ["queued", "submitting", "running"].includes(status())) await sleep(200);
    assert.equal(status(), "succeeded");
    const [result] = await new JobJournal(join(dir, "queue/jobs.jsonl")).readFolded();
    assert.equal(result.landedFiles.length, 1);
    const bytes = await readFile(join(world.dir, result.landedFiles[0]));
    assert.equal(bytes.readUInt32BE(16), 1024);
    assert.equal(bytes.readUInt32BE(20), 1024);
    console.log(JSON.stringify({ engine: job.recipe.engineVersion, seed: result.params.seed,
      template: job.recipe.templateDigest, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }));
  } else if (pilot) {
    assert.deepEqual(actions, ["directory", "directory", "download-extension"]);
    assert.equal(pilot.requests.length, 2);
    assert.equal((await coordinator.extensions.store.get("example.fantasy")).pack.digest, pilot.skill.item.sha256);
    console.log("Verified the signed staging catalogue, opened two listings and installed a reviewed skill.");
  } else if (service) {
    assert.deepEqual(actions, ["install", "image-service", "image-service", "image-service", "image-service"]);
    assert(coordinator.getState().app.manifest.models[0].imageService.ready);
    assert(!JSON.stringify(coordinator.getState()).includes(service.token));
    assert.equal(service.count().posts, 0);
    console.log("Connected, checked, forgot and reconnected a local mock provider without a submission.");
  } else if (model) {
    assert.deepEqual(actions, ["install"]);
    assert.equal(coordinator.getState().app.manifest.models[0].providerModelId, "example/ink-v1");
    console.log("The synthetic fal model appears in Settings without credentials or a live call.");
  } else if (writer) {
    assert.equal(actions[0], "install");
    assert.ok(actions.filter(kind => kind === "writing-bridge").length >= 4);
    console.log("Paired the local runtime and verified two review fragments and completion.");
  } else if (workflow) {
    assert.deepEqual(actions, ["install", "listening-copy", "listening-copy", "listening-copy"]);
    console.log("Reviewed the saved chapter and cancelled before requesting audio.");
  } else if (sheets) {
    assert.deepEqual(actions, ["install", "sheet-library", "stage-sheet"]);
    assert.equal((await provider.gate().listOpen()).length, 1);
    console.log("Custom sheet reached review through the native form.");
  } else if (panel) {
    assert.deepEqual(actions, ["install"]);
    console.log("Verified inspector pinning, theme changes, a narrow sheet and focus return.");
  } else if (tools) {
    assert.deepEqual(actions, ["install", "tool-access", "tool-access", "tool-access"]);
    await checkToolClients(dir, coordinator);
  } else if (formats) {
    assert.deepEqual(actions.filter(k => k !== "format-progress"), ["install", "preview-format", "accept-format",
      "preview-format", "accept-format", "preview-format", "accept-format"]);
    console.log("Imported a draft, exported saved text and previewed a quieter WAV before saving.");
  } else if (afterSave) {
    assert.deepEqual(actions, ["install", "run-report", "run-report"]);
    assert.deepEqual(inputs, ["Beyond the river Río Azul Río Azul appears twice.", "Quiet Quiet water"]);
    console.log("Ran on a chapter, approved a new revision after saving and refreshed once.");
  } else if (report) {
    assert.deepEqual(inputs, ["Río Azul Río Azul"]);
    assert.deepEqual(actions, ["install", "run-report"]);
    console.log("Ran the selection report with a keyboard shortcut and read its result.");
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
  writer?.close();
  service?.server.close();
  await server.stop();
  await engine?.service.dispose();
  local?.dispose();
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
  let sequence = 0;
  const replies = new Map();
  process.on("message", message => {
    replies.get(message.sequence)?.(message.reply);
    replies.delete(message.sequence);
  });
  ipcMain.handle("arke:extensions", (_event, command) => new Promise(resolve => {
    replies.set(++sequence, resolve);
    process.send({ sequence, command });
  }));
  const window = new BrowserWindow({ show: false, width: config.panel ? 1600 : 1024, height: config.panel ? 960 : 768,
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
  if (config.pilot || config.starter || config.model || config.service || config.live || config.chapterRoute) {
    async function click(label) {
      const button = "Array.from(document.querySelectorAll('button')).find(b => b.textContent === " +
        JSON.stringify(label) + " && !b.disabled)";
      await wait("Boolean(" + button + ")");
      await js(button + ".click()");
    }
    if (config.pilot) {
      await click("Browse cached catalogue");
      await click("Refresh catalogue");
      await wait(pane + "?.innerText.includes('Continuity inspector')");
      await js("(() => { const filter = " + pane + ".querySelector('select'); filter.value = 'skills';" +
        "filter.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await wait("!" + pane + "?.innerText.includes('Continuity inspector')");
      await wait(pane + "?.innerText.includes('Publisher support')");
      await click("Download and review Fantasy toolkit");
      await wait(pane + "?.innerText.includes('Installed version 1.0.0')");
      app.exit(0);
      return;
    }
    await click(install);
    if (config.writer) {
      await click("Pair from clipboard");
      await wait(pane + "?.innerText.includes('Paired for one review')");
      await js("location.hash=" + JSON.stringify(config.chapterRoute));
      await click("Review with Local proofreader");
      await wait("document.body.innerText.includes('Paragraphs reviewed')");
      await wait("document.body.innerText.includes('Over 120 words')");
      await wait("document.body.innerText.includes('Review complete')");
      app.exit(0);
      return;
    }
    if (config.workflow) {
      await wait(pane + "?.innerText.includes('Listening copy')");
      config.chapterRoute = config.chapterRoute.replace("view=manuscript", "view=audiobook");
      await js("location.hash=" + JSON.stringify(config.chapterRoute));
      const summary = "Array.from(document.querySelectorAll('summary')).find(s => s.textContent.includes('Make a listening copy'))";
      await wait("Boolean(" + summary + ")");
      await js(summary + ".click()");
      await click("Check saved chapter");
      await click("Approve chapter for review");
      await click("Cancel workflow");
      await wait("document.body.innerText.includes('Stopped this workflow')");
      app.exit(0);
      return;
    }
    if (config.sheets) {
      await wait(pane + "?.innerText.includes('Mythology')");
      await js("location.hash=" + JSON.stringify(config.chapterRoute));
      await click("Custom sheets");
      await click("New Deity · example.mythology/deity");
      await js(`(() => {
        const set = (element, value) => {
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
          element.dispatchEvent(new Event("input", { bubbles: true }));
        };
        set(document.querySelector('[role=dialog] input[required]'), "Luna");
        set(document.querySelector('[role=dialog] textarea'), "Tides");
      })()`);
      await click("Create proposal");
      await wait("document.body.innerText.includes('Review proposals')");
      await js("document.querySelector('[role=dialog] a[href*=proposals]').click()");
      await wait("document.body.innerText.includes('Luna')");
      app.exit(0);
      return;
    }
    if (config.panel) {
      console.log("Checking inspector preferences");
      await wait(pane + "?.innerText.includes('Reset inspector')");
      await js(`(() => {
        const set = value => {
          const field = document.querySelector('option[value="' + value + '"]').parentElement;
          field.value = value;
          field.dispatchEvent(new Event("change", { bubbles: true }));
        };
        set("pinned");
      })()`);
      await wait(pane + "?.innerText.includes('Saved on this device.')");
      await js(`(() => {
        const high = document.querySelector('option[value=high]').parentElement;
        high.value = "high";
        high.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      console.log("Opening pinned inspector");
      await js("location.hash = " + JSON.stringify(config.chapterRoute));
      const selector = "[data-testid=chapter-inspectors]";
      await wait("document.querySelector('" + selector + "')?.innerText.includes('Check for repeats')");
      await click("Check for repeats");
      await wait("document.body.innerText.includes('repeat words')");
      for (const theme of ["light", "dark"]) {
        await js("document.documentElement.dataset.theme='" + theme +
          "';document.documentElement.classList.toggle('dark'," + (theme === "dark") + ")");
        await wait("document.querySelector('" + selector + "').scrollWidth <= 282");
        await new Promise(resolve => setTimeout(resolve, 150));
        console.log("Checked pinned inspector in " + theme);
      }
      window.setContentSize(390, 800);
      await wait("document.body.innerText.includes('Inspectors')");
      await js("document.querySelector('" + selector + " button').focus()");
      async function press(key, code) {
        const input = window.webContents.debugger;
        input.attach();
        try {
          await input.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key, code: key,
            windowsVirtualKeyCode: code, ...(key === "Enter" ? { text: "\r" } : {}) });
          await input.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
        } finally { input.detach(); }
      }
      await press("Enter", 13);
      await wait("document.querySelector('[role=dialog],dialog[open]')?.innerText.includes('Check for repeats')");
      await click("Check for repeats");
      await wait("document.body.innerText.includes('repeat words')");
      await press("Escape", 27);
      await wait("document.activeElement?.textContent === 'Inspectors'");
      app.exit(0);
      return;
    }
    if (config.tools) {
      await click("Manage access · cost");
      await wait("document.body.innerText.includes('ext_writer_rules_cost')");
      await click("Allow");
      await wait("document.body.innerText.includes('Allowed for new sessions')");
      await click("Revoke");
      await wait("document.body.innerText.includes('Access removed')");
      app.exit(0);
      return;
    }
    if (config.formats) {
      await wait(pane + "?.innerText.includes('Reading room')");
      await js("location.hash = " + JSON.stringify(config.chapterRoute.split("/river?")[0]));
      await click("File formats");
      async function selectFormat(id) {
        const field = "document.querySelector('option[value=\"writer.files/" + id + "\"]')?.parentElement";
        await wait("Boolean(" + field + ")");
        await js("(() => {const field=" + field + ";field.value='writer.files/" + id +
          "';field.dispatchEvent(new Event('change',{bubbles:true}))})()");
      }
      await selectFormat("outline");
      await click("Preview");
      await wait("document.body.innerText.includes('海')");
      await click("Add drafts");
      await wait("document.body.innerText.includes('Added 1')");
      await selectFormat("reading-copy");
      await wait("document.querySelectorAll('fieldset input[type=checkbox]').length >= 2");
      await js("document.querySelector('fieldset input[type=checkbox]').click()");
      await click("Preview");
      await click("Save copy");
      await wait("document.body.innerText.includes('.html')");
      await selectFormat("quiet");
      await click("Preview");
      await click("Play up to 2 seconds");
      await click("Save copy");
      await wait("document.body.innerText.includes('Saved exports/') && document.body.innerText.includes('.wav')");
      app.exit(0);
      return;
    }
    if (config.chapterRoute) {
      await wait(pane + "?.innerText.includes('Repeated phrases')");
      if (config.afterSave) {
        await js("location.hash = " + JSON.stringify(config.chapterRoute.split("/story/chapters/")[0]));
        const more = "document.querySelector('.fy-story-more__btn')";
        await wait("Boolean(" + more + ")");
        await js(more + ".click()");
        const select = "document.querySelector('.fy-story-more select')";
        await wait("Boolean(" + select + ")");
        await js("const chooser=" + select + "; chooser.value='river'; chooser.dispatchEvent(new Event('change',{bubbles:true}))");
        await click("Chapter reports");
        const report = "Array.from(document.querySelectorAll('[role=menuitem]')).find(b => b.textContent.includes('Check repeated phrases'))";
        await wait("Boolean(" + report + ")");
        await js(report + ".click()");
        await click("Ask again after next save");
        await js(`(() => {
          const editor = document.querySelector('.ProseMirror');
          editor.focus();
          getSelection().selectAllChildren(editor);
          document.execCommand('insertText', false, 'Quiet Quiet water');
        })()`);
        await wait("document.querySelector('[data-testid=selection-report-result]')?.innerText.includes('Repeated phrase: Quiet')");
        app.exit(0);
        return;
      }
      await js("location.hash = " + JSON.stringify(config.chapterRoute));
      await wait("document.querySelector('.ProseMirror')?.innerText.includes('Río Azul')");
      await js(`(() => {
        const editor = document.querySelector('.ProseMirror');
        editor.focus();
        const text = editor.querySelector('p').firstChild;
        const start = text.data.indexOf('Río Azul');
        getSelection().setBaseAndExtent(text, start, text, start + 'Río Azul Río Azul'.length);
        document.dispatchEvent(new Event('selectionchange'));
      })()`);
      await wait("Boolean(document.querySelector('[data-testid=selection-reports]'))");
      await js("document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR',altKey:true,shiftKey:true,bubbles:true}))");
      const item = "Array.from(document.querySelectorAll('[role=menuitem]')).find(b => b.textContent.includes('Check repeated phrases'))";
      await wait("Boolean(" + item + ")");
      await js(item + ".click()");
      await wait("document.querySelector('[data-testid=selection-report-result]')?.innerText.includes('Repeated phrase: Río Azul')");
      app.exit(0);
      return;
    }
    if (config.live) {
      await wait(pane + "?.innerText.includes('Sketchbook')");
      await js("document.querySelector('a[href$=\"/settings/models\"]').click()");
      await wait("document.querySelector('[data-screen=settings-models]')?.innerText.includes('Pencil study')");
      app.exit(0);
      return;
    }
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
