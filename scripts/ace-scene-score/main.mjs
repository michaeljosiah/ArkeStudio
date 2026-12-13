import { app, BrowserWindow, ipcMain, shell } from "electron";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildTrial } from "./build.mjs";
import { generate } from "./ace.mjs";

// A separate developer audition window with no Studio session, world handles or credentials.
app.setName("Arke Scene Score Trial");
app.whenReady().then(async () => {
  const file = await buildTrial();
  const check = process.argv.includes("--smoke") ? await import("./smoke.mjs") : undefined;
  const page = pathToFileURL(file).href;
  const trial = new BrowserWindow({
    width: 1270, height: 930, minWidth: 820, minHeight: 650, backgroundColor: "#101315",
    autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
      contextIsolation: true, sandbox: true, nodeIntegration: false, partition: "ace-trial",
      // The preview gain follows the playhead, even when the editor has focus.
      backgroundThrottling: false,
    },
  });
  const contents = trial.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (url === "https://acemusic.ai/") void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  const fromTrial = event => event.sender === contents && event.senderFrame === contents.mainFrame && event.senderFrame.url === page;
  let controller, active;
  ipcMain.handle("ace:generate", async (event, args) => {
    if (!fromTrial(event) || active) return { error: "The audition window is busy or unavailable." };
    controller = new AbortController();
    try {
      active = generate(args, controller.signal, check?.testResponse);
      return await active;
    } catch (error) { return { error: error.message }; }
    finally { active = undefined; controller = undefined; }
  });
  ipcMain.on("ace:cancel", event => { if (fromTrial(event)) controller?.abort(); });
  contents.on("did-start-loading", () => controller?.abort());
  trial.on("close", event => {
    if (!active) return;
    event.preventDefault();
    controller.abort();
    void active.catch(() => {}).then(() => trial.destroy());
  });
  app.on("window-all-closed", () => app.quit());
  await trial.loadFile(file);
  if (check) {
    try { await check.smoke(contents); app.exit(0); }
    catch (error) { console.error(error); app.exit(1); }
  } else trial.show();
}).catch(error => { console.error(error); app.exit(1); });
