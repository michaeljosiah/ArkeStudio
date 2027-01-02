import { createDesktopCreatorPublishing } from "./aonik-publishing.js";
import { desktopAceMusic } from "./ace-music.js";
import { desktopDistribution } from "./distribution.js";
import { createWindowsCommitProbe } from "./windows-commit.js";
import { createDesktopGpuProbe } from "./system-resources.js";
import { StartupRuntimeOwners } from "./startup-runtime-owners.js";
import { workspaceRoot, prepareWorkspace, rememberWorkspace } from "./workspace-location.js";
import { pathToFileURL } from "node:url";
import { webWindowOpenHandler } from "./external-links.js";
import { storyPublicationFileFilter } from "./story-publication-file.js";
import { DesktopRemoteAccess, remoteGatewayPort } from "./remote-access.js";
import { DesktopAgentAccess } from "./agent-access.js";
import directoryKeys from "../../../catalogue/keys.json" with { type: "json" };
import { manageExtensions } from "./extensions.js";
import { SelectionReports } from "./selection-reports.js";
import { runReport } from "./report-runner.js";
import { AgentAttention } from "./agent-attention.js";
import { AgentApproval } from "./agent-approval.js";
import { openApprovalWindow } from "./agent-approval-window.js";
import { ensureArkeOnPath } from "./agent-path.js";
import { agentDiscoveryPath, agentHome } from "./agent-home.js";
import { createPerformanceSpool } from "./performance-spool.js";
import { fullscreenAllowed, microphoneAllowed } from "./microphone-permission.js";
import { LEAVE_PAGE_FULL_SCREEN } from "./focus-escape.js";
import { installRendererRecovery } from "./renderer-recovery.js";
import { audioMediaOptions, createMediaProcessRunner } from "./media-tools.js";
import { PublicationHost } from "./publication-host.js";
import { publicationMedia } from "./publication-media.js";
import { authenticatedMediaHeaders, desktopTransportOrigins } from "./transport-auth.js";
import { randomBytes, randomUUID } from "node:crypto";
import { createFfprobe, resolveFfprobe } from "./media-probe.js";
import { createComfyUiFetch } from "./comfyui-transport.js";
import { ComfyUiDigestCache } from "./comfyui-digest-cache.js";
import { comfyUiWeightCatalogue } from "./comfyui-setup.js";
import { CloudProviderTransport } from "./provider-transport.js";
import { appendFileSync, existsSync } from "node:fs";
import { copyFile, readdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, screen, shell, Tray } from "electron";
import electronUpdater from "electron-updater";
import {
  assembleHarness,
  managedStudioAssistant,
  describeClaudeAvailability,
  describeCodexAvailability,
  ChildLedger,
  ChildSupervisor,
  ComfyUiEngineService,
  OllamaEngineService,
  MingProcess,
  allocateLoopbackPort,
  Coordinator,
  UNDERSONG_RELEASE,
  createStudioHost,
  SystemResourceService,
  createNodeSystemResourceProbe,
  localAudioListenerOptions,
  createNodeEffectRasterHost,
  createNodeEffectAudioAnalysisHost,
  type StudioServer,
  AppSettingsFile,
  ExtensionDirectory,
  ExtensionRegistry,
  ExtensionStore,
  defaultAppRoot,
  FsWorldProvider,
  ProviderCallStore,
  readCustomNodeRef,
  SecretRegistry,
  nodeSetupDeps,
  harnessTrace,
  hashAudioFile,
  lazyCodexImageRunner,
  spoolBytes,
  sweepSpool,
  registerExitBackstop,
  VOXA_SETUP_COMPONENT_IDS,
  type Cipher,
  type DatabaseCtor,
} from "@arke-studio/coordinator";
import {
  COMFYUI_RECIPES,
  comfyUiRecipeIdentity,
  createProviderClients,
  cloudVoiceSources,
  discoverHiggsfield,
  lazyHiggsfieldRunner,
  recipeNodeClasses,
  higgsfieldSelectWorkspace,
  higgsfieldSignIn,
  higgsfieldWhoAmI,
  higgsfieldWorkspaces,
  probeRuntime,
  SHIPPED_MANIFEST,
  BREEZE_MODEL,
  FISH_MODEL,
  VOXTRAL_MODEL,
  type HiggsfieldVoiceEncoder,
  type VoiceSlotClient,
} from "@arke-studio/providers";
import {
  KOKORO_PRESETS,
  localCandidates,
  sidecarState,
  SidecarHealthSchema,
  VoxaClient,
  type SidecarHealth,
} from "@arke-studio/voice";
import { BackgroundNotificationController } from "./background-notifications.js";
import { drainDesktop, guardDesktopClose, isBackgroundLogin, launchDesktop, StartupController, StartupWindowPresentation, type StartupState } from "./startup.js";
import { boundaryFrameOptions, takePosterOptions, takeQcOptions } from "./take-qc.js";
import { createExportFfmpegRunner } from "./export-ffmpeg.js";
import { saveMediaHandler, revealMediaHandler } from "./save-media.js";
import { createStageExporter, type StageExporter } from "./stage-export.js";
import { resolveTheme, themePalette, type ResolvedTheme, type ThemePalette } from "./theme.js";
import { fileUpdateMarker, UpdateController } from "./updates.js";
import { ManagedSpeech, initialSpeechBackend } from "./managed-speech.js";
import {
  environmentVoxaArgs,
  safeVoxaExtraArgs,
  selectVoxa,
  validateVoxaExecutable,
  createVoxaTranscriptionIdentity,
  type VoxaSelection,
} from "./voxa-runtime.js";
import {
  agentForPurpose,
  effectiveHarnessEngine,
  ROSTER,
  skillFor,
  type ProviderId,
  type ThemePreference,
  type VoiceRuntimeFailure,
  type VoiceRuntimeStatus,
  type VoxaSettings,
} from "@arke-studio/contracts";

/**
 * The Electron-ABI SQLite binding (SPEC-003 R-7). Aliased so the Node-ABI copy used by tests
 * never collides. Loaded defensively: a missing or mismatched binary degrades the derived
 * index (a cache), never the app.
 */
function loadElectronSqlite(): DatabaseCtor | undefined {
  try {
    // The main bundle is CJS: import.meta.url is undefined there, __filename is real.
    const req = createRequire(__filename);
    return req("better-sqlite3-electron") as DatabaseCtor;
  } catch (err) {
    console.warn("[arke] better-sqlite3-electron unavailable — index disabled:", String(err));
    return undefined;
  }
}

declare const __APP_VERSION__: string;
declare const __BUILD_CHANNEL__: string;

/**
 * Electron main: embeds the coordinator (SPEC-001 D2 — it is the domain layer, not a server),
 * supervises the two foreign runtimes, and opens the sandboxed window. Quitting stops
 * everything; nothing survives the app (R-4, R-5).
 */

const isDev = !app.isPackaged;
const distribution = desktopDistribution(__BUILD_CHANNEL__, app.getPath("home"), app.getPath("appData"));
if (distribution.userData) {
  app.setName(distribution.name);
  app.setPath("userData", distribution.userData);
}

/** Repo root in dev (dist/ is two levels below apps/desktop). */
const repoRoot = resolve(__dirname, "../../..");
const clientIndex = isDev
  ? join(repoRoot, "packages/client/dist/index.html")
  : join(process.resourcesPath, "client/index.html");
const appIcon = join(__dirname, "../assets/arke-studio.ico");

/** The real on-disk app root (SPEC-002 §2.2): %USERPROFILE%\ArkeStudio, env-overridable. */
const workspacePreference = join(app.getPath("userData"), "workspace-location.json");
const appRoot = workspaceRoot(workspacePreference, distribution.development || distribution.store ? distribution.workspace : defaultAppRoot(), process.env.ARKE_STUDIO_ROOT);
const desktopLog = join(appRoot, "logs", "desktop.jsonl");

function traceDesktop(kind: string, detail: Record<string, unknown> = {}): void {
  try {
    appendFileSync(
      desktopLog,
      `${JSON.stringify({ at: new Date().toISOString(), kind, ...detail })}\n`,
      "utf8",
    );
  } catch {
    /* Diagnostics must never prevent startup. */
  }
}

/** The bundled ffmpeg (SPEC-013 R-19 via SPEC-016 R-8), or an explicit path, or nothing. */
function ffmpegPath(): string | null {
  if (process.env["ARKE_FFMPEG"]) return process.env["ARKE_FFMPEG"];
  const bundled = app.isPackaged ? join(process.resourcesPath, "ffmpeg", "ffmpeg.exe") : null;
  return bundled !== null && existsSync(bundled) ? bundled : null;
}

/**
 * Voice samples as Higgsfield takes them, MP3 (issue 3394), encoded with the bundled ffmpeg through
 * the bounded media runner. Absent without ffmpeg: the client then refuses a voiced board before
 * anything is made, rather than uploading a WAV that Higgsfield's signed URL never matches.
 */
function higgsfieldVoiceEncoder(): HiggsfieldVoiceEncoder | undefined {
  const ffmpeg = ffmpegPath();
  if (ffmpeg === null) return undefined;
  const runner = createMediaProcessRunner({ ffmpeg, ffprobe: ffprobeResolution().path ?? "" });
  return async (input, output, signal) => {
    const result = await runner.run("ffmpeg", ["-v", "error", "-y", "-i", input, "-codec:a", "libmp3lame", "-b:a", "192k", output],
      { signal: signal ?? new AbortController().signal, timeoutMs: 60_000, maxStdoutBytes: 64 * 1024, maxStderrBytes: 64 * 1024 });
    if (result.code !== 0) throw new Error(result.timedOut ? "ffmpeg timed out" : result.stderr.trim().split(/\r?\n/)[0] || `ffmpeg exited ${result.code}`);
  };
}

/** The unmodified OFL font shipped for ffmpeg slates, beside the desktop assets in dev. */
function slateFontPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "fonts", "Geist-Regular.ttf")
    : join(repoRoot, "apps", "desktop", "assets", "Geist-Regular.ttf");
}

/**
 * The bundled ffprobe (#253), or an explicit one, or nothing with a reason.
 *
 * It ships in the same `build-resources/ffmpeg` directory as ffmpeg — electron-builder copies
 * that whole directory, so staging the pair together is all the packaging this needs.
 */
function ffprobeResolution(): { path: string } | { path: null; reason: string } {
  return resolveFfprobe({ packagedDir: app.isPackaged ? join(process.resourcesPath, "ffmpeg") : null });
}

function windowsArchitecture(): "x64" | "arm64" | null {
  if (process.arch === "x64" || process.arch === "arm64") return process.arch;
  return null;
}

function bundledVoxaPath(): string | null {
  const path = app.isPackaged ? join(process.resourcesPath, "voxa", "voxa.exe") : null;
  return path !== null && existsSync(path) ? path : null;
}

/**
 * Where the Higgsfield CLI lands when Settings fetches it — the `higgsfield-cli` catalogue
 * entry's directory, under the app root. The release archive ships `hf.exe`, not
 * `higgsfield.exe`: the three documented command names are npm shims.
 *
 * Discovery still prefers an installation already on PATH, so a machine that ran
 * `npm i -g @higgsfield/cli` or `brew install` never ends up with a second, drifting copy.
 */
function fetchedHiggsfieldPath(appRoot: string): string | null {
  const path = join(appRoot, "higgsfield-cli", "hf.exe");
  return existsSync(path) ? path : null;
}

let coordinator: Coordinator | null = null;
let studioServer: StudioServer | null = null;
let remoteAccess: DesktopRemoteAccess | null = null;
let agentAccess: DesktopAgentAccess | null = null;
let remoteTray: Tray | null = null;
let window: BrowserWindow | null = null;
let shuttingDown = false;
let shutdownOwner = "local work";
function waitingForShutdown(owner: string): void {
  shutdownOwner = owner;
  traceDesktop("shutdown.waiting", { owner });
}
let allowQuit = false;
let closeForUpdate: Promise<void> | null = null;
let normalShutdown: Promise<void> | null = null;
let updateController: UpdateController | null = null;
let activityActivationReady = false;
let pendingActivityActivation = false;
let themePreference: ThemePreference = "system";
let resolvedTheme: ResolvedTheme = "light";
let rendererThemeReady = false;
let windowReady = false;
let windowShowFallback: ReturnType<typeof setTimeout> | null = null;
let backgroundLogin = false;
let windowPresentation: StartupWindowPresentation | null = null;
let startupController: StartupController | null = null;
let startupProvider: FsWorldProvider | null = null;
const startupRuntimeOwners = new StartupRuntimeOwners();
let providerTransport: CloudProviderTransport | null = null;
let startupState: StartupState = { status: "initializing" };
let transportSession: { port: number; token: string } | null = null;
let stageExporter: StageExporter | null = null;
let publicationHost: PublicationHost | null = null;
let performanceSpool: ReturnType<typeof createPerformanceSpool>;

async function closeProviderTransport(): Promise<void> {
  const transport = providerTransport;
  await transport?.close();
  providerTransport = null;
}

function showWindowWhenThemed(): void {
  if (!windowReady || !rendererThemeReady || !window || window.isDestroyed()) return;
  if (windowShowFallback) clearTimeout(windowShowFallback);
  windowShowFallback = null;
  traceDesktop(backgroundLogin ? "window.ready-in-background" : "window.shown", { reason: "themed" });
  windowPresentation?.present();
}

function revealWindow(): void { backgroundLogin = false; windowPresentation?.reveal(); }

/*
 * The launch screen is always the dark plate, whatever the appearance preference — so the
 * caption buttons have to be the dark ones over it. In light mode the host would otherwise
 * paint near-black symbols on a near-black sky and the window would lose its controls
 * (design master 76a, binding).
 */
let chromeOverPlate = false;

function chromePalette(): ThemePalette {
  return themePalette(chromeOverPlate ? "dark" : resolvedTheme);
}

function paintChrome(): void {
  if (!window || window.isDestroyed()) return;
  const palette = chromePalette();
  window.setBackgroundColor(palette.background);
  window.setTitleBarOverlay({ color: palette.overlay, symbolColor: palette.symbols, height: 44 });
}

function applyHostTheme(preference: ThemePreference, notifyRenderer = true): void {
  themePreference = preference;
  nativeTheme.themeSource = preference;
  resolvedTheme = resolveTheme(preference, nativeTheme.shouldUseDarkColors);
  if (window && !window.isDestroyed()) {
    paintChrome();
    if (notifyRenderer)
      window.webContents.send("arke:theme-changed", { preference, resolved: resolvedTheme });
  }
}

nativeTheme.on("updated", () => {
  if (themePreference === "system") applyHostTheme("system");
});

function activateActivity(): void {
  if (shuttingDown || !window || window.isDestroyed()) return;
  if (activityActivationReady) window.webContents.send("arke:activate-activity");
  else pendingActivityActivation = true;
}

const backgroundNotifications = new BackgroundNotificationController({
  packaged: app.isPackaged,
  platform: process.platform,
  supported: () => Notification.isSupported(),
  window: () =>
    window
      ? {
          isFocused: () => window?.isFocused() ?? false,
          isDestroyed: () => window?.isDestroyed() ?? true,
          isMinimized: () => window?.isMinimized() ?? false,
          isVisible: () => window?.isVisible() ?? false,
          restore: () => window?.restore(),
          show: () => revealWindow(),
          focus: () => window?.focus(),
          activateActivity: activateActivity,
        }
      : null,
  create: (input) => {
    const notification = new Notification(input);
    return {
      onClick: (listener) => notification.on("click", listener),
      show: () => notification.show(),
    };
  },
});

/*
 * A paired agent's card that waits in the Studio (SPEC-067 R-26; design turn 290): the taskbar
 * button flashes (agent-attention.ts) and the approval window comes up with the card
 * (agent-approval.ts). Its Open in Arke brings this window forward on the agent's thread, which
 * needed one message of its own beside "open Activity", `arke:open-conversation`. It is sent
 * without Activity's wait-until-ready step: a card exists only in a world the window itself
 * opened, so the page that listens is long since up when a press can happen.
 */
let approvalWindow: BrowserWindow | null = null;
const studioInFront = (): boolean => !!window && !window.isDestroyed() && window.isFocused();
const agentApproval = new AgentApproval({
  cards: async () => shuttingDown || !coordinator ? [] : coordinator.agentReads().studioCards(),
  studioFocused: studioInFront,
  open: (closed) => {
    const devServer = process.env.ARKE_DEV_SERVER_URL;
    const made = openApprovalWindow({
      preload: join(__dirname, "preload.cjs"), page: devServer ? { url: devServer } : { file: clientIndex },
      appVersion: __APP_VERSION__, backgroundColor: themePalette(resolvedTheme).background, icon: appIcon, trace: traceDesktop,
      closed: () => { if (approvalWindow === made.window) approvalWindow = null; closed(); },
    });
    approvalWindow = made.window;
    return made.surface;
  },
  workArea: () => screen.getPrimaryDisplay().workArea,
  openThread: (thread) => {
    if (shuttingDown || !window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    revealWindow();
    window.focus();
    window.webContents.send("arke:open-conversation", thread);
  },
});
const agentAttention = new AgentAttention({
  isFocused: studioInFront,
  flash: (on) => { if (window && !window.isDestroyed()) window.flashFrame(on); },
  callOver: () => agentApproval.cardWaiting(),
});
/** The Studio's own pages: its window, and the approval window, which is the same client. */
const ownPage = (sender: Electron.WebContents): boolean =>
  (!!window && sender === window.webContents) || (!!approvalWindow && !approvalWindow.isDestroyed() && sender === approvalWindow.webContents);

function startupPayload(state: StartupState) {
  // Only the isolated preload receives this payload; its public startupState omits the token.
  return state.status === "ready" && transportSession?.port === state.port
    ? { ...state, token: transportSession.token }
    : state;
}

function publishStartup(state: StartupState): void {
  if (state.status !== "ready") { transportSession = null; agentApproval.dispose(); }
  startupState = state;
  traceDesktop(
    `startup.${state.status}`,
    state.status === "ready"
      ? { port: state.port }
      : state.status === "failed"
        ? { detail: state.detail }
        : {},
  );
  if (window && !window.isDestroyed()) window.webContents.send("arke:startup-state", startupPayload(state));
  if (state.status === "failed") revealWindow();
}

function registerHostIpc(): void {
  const worker = join(app.isPackaged ? process.resourcesPath : __dirname, "bin", "report-worker.cjs");
  const reports = new SelectionReports(process.platform === "win32" && process.arch === "x64"
    ? (program, text, signal) => runReport(worker, program, text, signal) : null);
  const directory = new ExtensionDirectory(appRoot, directoryKeys);
  ipcMain.handle("arke:extensions", async (event, input: unknown) => {
    const parent = window;
    const registry = coordinator?.extensions;
    if (!parent || !registry || event.sender !== parent.webContents || event.senderFrame !== parent.webContents.mainFrame) {
      throw new Error("Manage extensions in the Studio desktop window.");
    }
    const ready = () => !shuttingDown && window === parent && !parent.isDestroyed() && coordinator?.extensions === registry;
    const confirm = async (action: string, message: string, detail: string) => {
      const result = await dialog.showMessageBox(parent, { type: "question", message, detail,
        buttons: ["Cancel", action], cancelId: 0, defaultId: 0 });
      return result.response === 1;
    };
    return manageExtensions(registry, input, {
      directory,
      toolAccess: command => coordinator!.toolAccess(command, {
        ready, confirm, clients: () => agentAccess?.status().clients ?? [],
      }),
      format: command => coordinator!.format(command, {
        ready, confirm,
        pick: async extension => {
          if (!ready()) return undefined;
          const name = extension === "json" ? "JSON outline" : "PCM WAV";
          const result = await dialog.showOpenDialog(parent, { title: "Choose a " + name, properties: ["openFile"],
            filters: [{ name, extensions: [extension] }] });
          return result.canceled || !ready() ? undefined : result.filePaths[0];
        },
      }),
      report: command => reports.handle(command, registry, { ready, confirm, capture: input => coordinator!.captureReport(input) }),
      readToken: () => clipboard.readText(),
      dependencies: id => coordinator!.extensionDependencies(id),
      writing: command => coordinator!.writingRuntime(command, { ready, confirm, readToken: () => clipboard.readText() }),
      listening: command => coordinator!.listeningWorkflow(command),
      sheets: command => coordinator!.customSheets(command),
      starter: command => coordinator!.starter(command),
      ready,
      pick: async () => {
        const result = await dialog.showOpenDialog(parent, { title: "Install extension", properties: ["openFile"],
          filters: [{ name: "Arke extension", extensions: ["arke-extension"] }] });
        return result.canceled ? undefined : result.filePaths[0];
      },
      confirm,
    });
  });
  ipcMain.handle("arke:remote-access", async (event, input: unknown) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || shuttingDown || !remoteAccess) {
      throw new Error("Remote access settings are available only in the ready desktop app.");
    }
    const result = await remoteAccess.command(input);
    updateRemoteTray();
    return result;
  });
  // Your agents (SPEC-067 R-8): the same gate as remote access. Pairing, approval and revocation
  // are the owner's, from this window's main frame, never from the listener an agent talks to.
  ipcMain.handle("arke:agent-access", async (event, input: unknown) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || shuttingDown || !agentAccess) {
      throw new Error("Your agents is available only in the ready desktop app.");
    }
    return agentAccess.command(input);
  });
  const media = () => {
    const ffmpeg = ffmpegPath(); const ffprobe = ffprobeResolution().path;
    if (!ffprobe) throw new Error("ffprobe is unavailable.");
    return publicationMedia(createMediaProcessRunner({ ffmpeg: ffmpeg ?? "", ffprobe }));
  };
  publicationHost = new PublicationHost({
    fileSpace: () => coordinator?.publicationFileSpace,
    root: join(appRoot, "publications"), origins: desktopTransportOrigins(process.env.ARKE_DEV_SERVER_URL),
    providers: () => ({ starting: startupProvider, live: coordinator?.worldProvider ?? null }),
    compiler: signal => media().compiler(signal), probe: (path, type, signal) => media().playback(path, type, signal),
    pick: async kind => {
      if (!window || shuttingDown) return null;
      const result = await dialog.showOpenDialog(window, { title: kind === "output" ? "Publish to folder" : "Open publication",
        properties: kind === "zip" ? ["openFile"] : ["openDirectory", "createDirectory"],
        ...(kind === "zip" ? { filters: [{ name: "Publication ZIP", extensions: ["zip"] }] } : {}) });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    reveal: path => shell.showItemInFolder(path),
  });
  for (const method of ["open", "close", "list", "start", "retry", "cancel", "reveal"] as const) {
    ipcMain.handle(`arke:publication-${method}`, async (event, input: unknown) => {
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || shuttingDown) return { ok: false, reason: "Publication action unavailable." };
      try { return await publicationHost![method](input as never); }
      catch { throw new Error("Publication action failed."); }
    });
  }
  performanceSpool = createPerformanceSpool(appRoot);
  ipcMain.handle("arke:performance-stage", async (event, input: unknown) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return { ok: false, reason: "Only the main studio can stage a recording." };
    if (!input || typeof input !== "object") return { ok: false, reason: "Invalid recording." };
    return performanceSpool.stage(input);
  });
  ipcMain.handle("arke:performance-discard", async (event, id: unknown) => {
    if (window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame && typeof id === "string") await performanceSpool.discard(id);
  });
  stageExporter = createStageExporter(appRoot, ffmpegPath());
  ipcMain.handle("arke:spool", async (event, input: { name?: unknown; bytes?: unknown }) => {
    if (!window || event.sender !== window.webContents) return { reason: "that window cannot attach" };
    const raw = input?.bytes;
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (!bytes) return { reason: "the clipboard gave us nothing we could write" };
    const name = typeof input?.name === "string" ? input.name : "pasted";
    return await spoolBytes(appRoot, name, bytes).catch((err: unknown) => ({ reason: String(err) }));
  });
  ipcMain.handle("arke:stage-export-start", async (event, input: unknown) => {
    if (!window || event.sender !== window.webContents || !stageExporter) return { ok: false, reason: "that window cannot export" };
    return await stageExporter.start(input);
  });
  ipcMain.handle("arke:stage-export-frame", async (event, input: { jobId?: unknown; index?: unknown; bytes?: unknown }) => {
    if (!window || event.sender !== window.webContents || !stageExporter) return { ok: false, reason: "that window cannot export" };
    const raw = input?.bytes;
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (typeof input?.jobId !== "string" || !Number.isInteger(input?.index) || !bytes) {
      return { ok: false, reason: "the Stage frame is invalid" };
    }
    return await stageExporter.write(input.jobId, input.index as number, bytes);
  });
  ipcMain.handle("arke:stage-export-finish", async (event, jobId: unknown) => {
    if (!window || event.sender !== window.webContents || !stageExporter || typeof jobId !== "string") {
      return { ok: false, reason: "that window cannot export" };
    }
    return await stageExporter.finish(jobId);
  });
  ipcMain.handle("arke:stage-export-cancel", async (event, jobId: unknown) => {
    if (!window || event.sender !== window.webContents || !stageExporter || typeof jobId !== "string") return;
    await stageExporter.cancel(jobId);
  });
  /*
   * Save a world image somewhere of the person's choosing (issue 478).
   *
   * The renderer asks by the identity it displayed the picture with — world slug and
   * world-relative path — and this resolves that pair through the very same confined lookup the
   * media server uses, which refuses traversal and anything that is not a media type. No path
   * comes in and none goes back out: what the renderer gets is whether the save happened.
   *
   * The destination is the platform's to ask for, and so is what to do about a name already in
   * use — the dialog confirms an overwrite rather than this deciding one silently.
   */
  ipcMain.handle("arke:save-story-publication", async (event, input: unknown) => {
    const parent = window;
    if (!parent || event.sender !== parent.webContents || event.senderFrame !== parent.webContents.mainFrame || shuttingDown || !coordinator ||
        !input || typeof input !== "object" || !("editionId" in input) || !("file" in input) ||
        typeof input.editionId !== "string" || typeof input.file !== "string") return { ok: false };
    const filter = storyPublicationFileFilter(input.file);
    if (!filter) return { ok: false };
    const hit = await coordinator.storyPublicationFile(input.editionId, input.file);
    if (!hit || parent !== window || shuttingDown) return { ok: false };
    const chosen = await dialog.showSaveDialog(parent, { title: "Save edition", defaultPath: join(app.getPath("downloads"), hit.downloadName),
      filters: [filter],
      properties: ["createDirectory", "showOverwriteConfirmation"] });
    if (chosen.canceled || !chosen.filePath) return { ok: false, cancelled: true };
    const current = await coordinator?.storyPublicationFile(input.editionId, input.file);
    if (!current || parent !== window || shuttingDown) return { ok: false };
    try { await copyFile(current.path, chosen.filePath); return { ok: true }; } catch { return { ok: false }; }
  });
  ipcMain.handle("arke:locate-story-publication", async (event, input: unknown) => {
    const parent = window, host = coordinator;
    if (!parent || event.sender !== parent.webContents || event.senderFrame !== parent.webContents.mainFrame || shuttingDown || !host ||
        !input || typeof input !== "object" || !("editionId" in input) || !("file" in input) ||
        typeof input.editionId !== "string" || !/^[a-f0-9-]{36}$/.test(input.editionId) ||
        typeof input.file !== "string") return { ok: false };
    const filter = storyPublicationFileFilter(input.file);
    if (!filter) return { ok: false };
    const chosen = await dialog.showOpenDialog(parent, { title: "Locate the same edition file", properties: ["openFile"],
      filters: [filter] });
    if (chosen.canceled || !chosen.filePaths[0]) return { ok: false, cancelled: true };
    if (parent !== window || host !== coordinator || shuttingDown) return { ok: false };
    try { await host.restoreStoryPublicationFile(input.editionId, input.file, chosen.filePaths[0]); return { ok: true }; }
    catch { return { ok: false }; }
  });
  const saveMediaFromHost = saveMediaHandler({
    allowedSender: () => window?.webContents ?? null,
    // The world provider's own confined lookup — the one the media server serves through, so a
    // path the renderer could not fetch is a path it cannot save either. Read when a save is
    // asked for rather than when this is registered, and from whoever is holding the provider
    // then: by the time there is a window to click in, that is the coordinator and never the
    // startup reference, which is why this used to refuse every single time (issue 503).
    providers: () => ({ starting: startupProvider, live: coordinator?.worldProvider ?? null }),
    ask: async ({ defaultName, extension }) => {
      const parent = window;
      if (!parent) return null;
      const chosen = await dialog.showSaveDialog(parent, {
        title: "Save image",
        defaultPath: join(app.getPath("downloads"), defaultName),
        filters: extension ? [{ name: extension.toUpperCase(), extensions: [extension] }] : [],
        properties: ["createDirectory", "showOverwriteConfirmation"],
      });
      return chosen.canceled || !chosen.filePath ? null : chosen.filePath;
    },
    copy: (from, to) => copyFile(from, to),
  });
  ipcMain.handle(
    "arke:save-media",
    async (event, input: { worldSlug?: unknown; path?: unknown; name?: unknown }) =>
      await saveMediaFromHost(event.sender, input),
  );
  const revealMediaFromHost = revealMediaHandler({
    allowedSender: () => window?.webContents ?? null,
    worldSlug: () => coordinator?.getState().world?.meta.slug ?? null,
    providers: () => ({ starting: startupProvider, live: coordinator?.worldProvider ?? null }),
    reveal: path => shell.showItemInFolder(path),
  });
  ipcMain.handle("arke:reveal-media", async (event, input) => revealMediaFromHost(event.sender, input));
  /*
   * Put a picture on the system clipboard.
   *
   * The renderer already read these bytes back from a URL it was displaying, so nothing is
   * reachable here that was not already on screen — this is a clipboard write and no more. It is
   * the host's job rather than the renderer's because Chromium's async clipboard consults the
   * permission layer, and this window's handler answers no to everything but the microphone.
   *
   * Always PNG by the time it arrives: `nativeImage` reads PNG and JPEG only, and the world
   * holds WebP besides, so the repaint happens on the renderer side where every format the
   * page could display can be decoded.
   */
  ipcMain.handle("arke:copy-image", async (event, input: { bytes?: unknown }) => {
    if (!window || event.sender !== window.webContents) return { ok: false, reason: "that window cannot copy" };
    const raw = input?.bytes;
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (!bytes || bytes.byteLength === 0) return { ok: false, reason: "there is no image here to copy" };
    const image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image.isEmpty()) return { ok: false, reason: "that image could not be read" };
    clipboard.writeImage(image);
    return { ok: true };
  });
  ipcMain.on("arke:activity-activation-ready", (event) => {
    if (!window || event.sender !== window.webContents) return;
    activityActivationReady = true;
    if (pendingActivityActivation) {
      pendingActivityActivation = false;
      window.webContents.send("arke:activate-activity");
    }
  });
  ipcMain.on("arke:startup-state-ready", (event) => {
    // The approval window is the client too, and joins the coordinator as this window does.
    if (!ownPage(event.sender)) return;
    event.sender.send("arke:startup-state", startupPayload(startupState));
  });
  // The approval window's own channel (agent-approval.ts): answered from that window only.
  ipcMain.on("arke:agent-approval", (event, input: { kind?: unknown; height?: unknown; cardId?: unknown } | undefined) => {
    if (!approvalWindow || approvalWindow.isDestroyed() || event.sender !== approvalWindow.webContents || shuttingDown) return;
    if (input?.kind === "ready") agentApproval.ready();
    else if (input?.kind === "resize" && typeof input.height === "number") agentApproval.resized(input.height);
    else if (input?.kind === "later") agentApproval.later();
    else if (input?.kind === "open" && typeof input.cardId === "string") agentApproval.openInArke(input.cardId);
  });
  ipcMain.on("arke:set-host-theme", (event, preference: unknown) => {
    if (!window || event.sender !== window.webContents) return;
    if (preference === "system" || preference === "light" || preference === "dark") {
      applyHostTheme(preference);
    }
  });
  ipcMain.on("arke:get-theme", (event) => {
    event.returnValue = ownPage(event.sender)
      ? { preference: themePreference, resolved: resolvedTheme }
      : null;
  });
  ipcMain.on("arke:chrome-over-plate", (event, over: unknown) => {
    if (!window || event.sender !== window.webContents) return;
    chromeOverPlate = over === true;
    paintChrome();
  });
  ipcMain.on("arke:theme-ready", (event) => {
    if (!window || event.sender !== window.webContents) return;
    rendererThemeReady = true;
    traceDesktop("window.theme-ready");
    showWindowWhenThemed();
  });
  ipcMain.on("arke:retry-startup", (event) => {
    if (!window || event.sender !== window.webContents || shuttingDown) return;
    void startupController?.run();
  });
  ipcMain.on("arke:open-data-folder", (event) => {
    if (!window || event.sender !== window.webContents) return;
    void shell.openPath(appRoot);
  });
  ipcMain.handle("arke:restart-for-setup", async (event) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return { reason: "Open setup in the main Arke window." };
    return restartForSetup();
  });
  ipcMain.handle("arke:choose-workspace-folder", async (event) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || shuttingDown) return { reason: "Arke is not ready to change folders." };
    if (process.env.ARKE_STUDIO_ROOT) return { reason: "This installation’s folder is set by ARKE_STUDIO_ROOT. Change that launch setting to use another folder." };
    const result = await dialog.showOpenDialog(window, { title: "Choose your Arke folder", properties: ["openDirectory", "createDirectory"], defaultPath: appRoot });
    const path = result.filePaths[0];
    if (result.canceled || !path || resolve(path) === resolve(appRoot)) return {};
    const confirmed = await dialog.showMessageBox(window, { type: "question", title: "Use another Arke folder?",
      message: "Arke will restart using this folder.", detail: `${path}\n\nYour current worlds stay where they are. No files are moved. Account connections and downloads belong to each folder.`, buttons: ["Use this folder", "Cancel"], defaultId: 0, cancelId: 1 });
    if (confirmed.response !== 0) return {};
    try {
      const current = await new AppSettingsFile(join(appRoot, "settings.json")).load();
      await prepareWorkspace(path, current.onboarding ?? { version: 1, persona: null, step: "choose", writing: "none", harness: "opencode", account: null, modelId: null, media: false, voice: false });
      return await restartForSetup(() => rememberWorkspace(workspacePreference, path));
    } catch (error) { return { reason: `Could not use that folder: ${error instanceof Error ? error.message : String(error)}` }; }
  });
  ipcMain.on("arke:quit", (event) => {
    if (!window || event.sender !== window.webContents) return;
    app.quit();
  });
}

async function createWindow(): Promise<void> {
  applyHostTheme(themePreference, false);
  const palette = themePalette(resolvedTheme);
  window = new BrowserWindow({
    /*
     * Measured off a running window rather than picked: 1200 × 790 is the size the app is
     * actually worked at. Unlike the 1440 × 900 it replaces, it also fits inside the work area
     * of a 1920 × 1080 laptop at 125 % scaling, about 1536 × 816, so the window opens at its own
     * default there instead of at whatever the screen cut it down to.
     */
    width: 1200,
    height: 790,
    minWidth: 1024,
    minHeight: 640,
    icon: appIcon,
    show: false,
    backgroundColor: palette.background,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: palette.overlay, symbolColor: palette.symbols, height: 44 },
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      /*
       * Chromium's PDF viewer is a plugin, and Electron defaults `plugins` to false. Without it
       * the artifact viewer's `<object>` gets the `application/pdf` bytes and has nothing to draw
       * them with — the document loads and renders as an empty frame (issue 530). This turns on
       * that one built-in viewer, not NPAPI or anything fetched: `webSecurity`, `sandbox` and
       * `contextIsolation` above are what hold the boundary, and they are unchanged.
       */
      plugins: true,
      additionalArguments: [
        `--arke-app-version=${__APP_VERSION__}`,
      ],
    },
  });
  windowPresentation = new StartupWindowPresentation(backgroundLogin, () => {
    if (window && !window.isDestroyed()) window.show();
  });
  const rendererUrl = process.env.ARKE_DEV_SERVER_URL ?? pathToFileURL(clientIndex).href;
  const permitted = (ask: Parameters<typeof microphoneAllowed>[0]) => microphoneAllowed(ask) || fullscreenAllowed(ask);
  /*
   * The page's full screen (Focus) swallows Escape before the page sees it, and Electron does not
   * leave it either, so Focus would hold the screen with no key out. Escape there leaves the
   * document's full screen; the page hears that change and leaves Focus (SPEC-056 R-12). Not while
   * a menu, list or dialog is showing: that Escape is the overlay's, as the page's own rule says,
   * and taking it here would close the `@` or `/` menu and Focus with one key (codex on PR 1835).
   */
  let pageFullScreen = false;
  // The taskbar button flashes for an agent's waiting card until the person comes back (agent-attention.ts).
  window.on("focus", () => { agentAttention.focused(); agentApproval.studioFocused(); });
  window.on("enter-html-full-screen", () => { pageFullScreen = true; });
  window.on("leave-html-full-screen", () => { pageFullScreen = false; });
  window.webContents.on("before-input-event", (_event, input) => {
    if (!pageFullScreen || input.type !== "keyDown" || input.key !== "Escape") return;
    void window?.webContents.executeJavaScript(LEAVE_PAGE_FULL_SCREEN).catch(() => {});
  });
  // A `download` link's save dialog would otherwise be titled with the page's blob: address (issue 2544).
  window.webContents.session.removeAllListeners("will-download");
  window.webContents.session.on("will-download", (_event, item) => item.setSaveDialogOptions({ title: "Save file", defaultPath: join(app.getPath("downloads"), item.getFilename()) }));
  window.webContents.session.setPermissionCheckHandler((contents, permission, _origin, details) => permitted({
    permission, sameWebContents: contents === window?.webContents, isMainFrame: details.isMainFrame,
    requestingUrl: details.requestingUrl ?? "", rendererUrl, mediaTypes: details.mediaType ? [details.mediaType] : [],
  }));
  window.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => callback(permitted({
    permission, sameWebContents: contents === window?.webContents, isMainFrame: details.isMainFrame,
    requestingUrl: details.requestingUrl, rendererUrl, mediaTypes: "mediaTypes" in details ? details.mediaTypes ?? [] : [],
  })));
  window.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ["<all_urls>"] },
    (details, callback) => callback({ requestHeaders: authenticatedMediaHeaders({ ...details,
      // A card in the approval window shows the same pictures its thread does (agent-approval-window.ts).
      requestHeaders: authenticatedMediaHeaders({ ...details, requestHeaders: authenticatedMediaHeaders(details, transportSession, window?.webContents.id) },
        transportSession, approvalWindow && !approvalWindow.isDestroyed() ? approvalWindow.webContents.id : undefined),
    }, publicationHost?.session ?? null, window?.webContents.id) }),
  );
  traceDesktop("window.created", { themePreference, resolvedTheme });
  windowShowFallback = setTimeout(() => {
    if (!window || window.isDestroyed()) return;
    traceDesktop(backgroundLogin ? "window.ready-in-background" : "window.shown", {
      reason: "readiness-timeout",
      windowReady,
      rendererThemeReady,
      loading: window.webContents.isLoading(),
      visible: window.isVisible(),
    });
    windowPresentation?.present();
  }, 5_000);
  window.once("ready-to-show", () => {
    windowReady = true;
    traceDesktop("window.ready-to-show");
    showWindowWhenThemed();
  });
  window.webContents.on("did-finish-load", () => traceDesktop("window.did-finish-load"));
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame) traceDesktop("window.did-fail-load", { errorCode, errorDescription, validatedURL });
  });
  window.webContents.on("preload-error", (_event, preloadPath, error) => {
    traceDesktop("window.preload-error", { preloadPath, error: String(error) });
  });
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      activityActivationReady = false;
      rendererThemeReady = false;
      void stageExporter?.cancelAll();
      void publicationHost?.resetPlayback().catch(() => traceDesktop("publication.playback-cleanup-failed"));
      if (window?.isVisible()) window.hide();
    }
  });
  window.webContents.on("will-navigate", (event, url) => {
    const allowed = process.env.ARKE_DEV_SERVER_URL ?? `file://${clientIndex.replace(/\\/g, "/")}`;
    if (!url.startsWith(allowed)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(webWindowOpenHandler((url) => shell.openExternal(url)));
  window.webContents.on("render-process-gone", (_event, details) => {
    activityActivationReady = false;
    void stageExporter?.cancelAll();
    void publicationHost?.resetPlayback().catch(() => traceDesktop("publication.playback-cleanup-failed"));
    traceDesktop("window.render-process-gone", { reason: details.reason, exitCode: details.exitCode });
  });
  const recoveryWindow = window;
  installRendererRecovery(recoveryWindow, {
    canRecover: () => window === recoveryWindow && !shuttingDown && !allowQuit && !normalShutdown && !closeForUpdate,
    prompt: async options => {
      revealWindow();
      return (await dialog.showMessageBox(recoveryWindow, options)).response;
    },
    report: () => traceDesktop("window.recovery-failed"),
  });
  window.on("close", (event) => {
    if (!allowQuit && !shuttingDown && remoteAccess?.status().running && !updateController?.shouldKeepWindowVisible()) {
      event.preventDefault(); window?.hide(); return;
    }
    if (allowQuit || !updateController?.shouldKeepWindowVisible()) {
      guardDesktopClose(event, allowQuit, () => app.quit());
      return;
    }
    event.preventDefault();
    if (!updateController.isInstallOnCloseArmed() || closeForUpdate) return;
    closeForUpdate = updateController.prepareInstallOnClose().then((ready) => {
      closeForUpdate = null;
      if (ready) app.quit();
    });
  });
  window.on("closed", () => {
    void stageExporter?.cancelAll();
    void publicationHost?.resetPlayback().catch(() => traceDesktop("publication.playback-cleanup-failed"));
    if (windowShowFallback) clearTimeout(windowShowFallback);
    windowShowFallback = null;
    window = null;
    activityActivationReady = false;
    pendingActivityActivation = false;
    rendererThemeReady = false;
    windowReady = false;
  });

  const devServer = process.env.ARKE_DEV_SERVER_URL;
  if (devServer) await window.loadURL(devServer);
  else await window.loadFile(clientIndex);
  await windowPresentation.ready;
}

async function initialize(): Promise<{ port: number }> {
  const sqlite = loadElectronSqlite();
  const provider = new FsWorldProvider(appRoot, sqlite ? { sqlite } : {});
  startupProvider = provider;
  await provider.ensureAppRoot();

  // A force-killed previous run leaves its children behind (no exit hook fires under
  // Stop-Process); the ledger sweep reaps them before this run spawns its own (R-5). One of
  // those orphans once held a file lock that broke packaging — this is not hypothetical.
  const childLedger = new ChildLedger(join(appRoot, "run", "children.json"));
  const aceMusic = process.platform === "win32" && process.arch === "x64" ? desktopAceMusic(appRoot, childLedger, async () => {
    const parent = window;
    if (!parent || parent.isDestroyed()) return null;
    const result = await dialog.showOpenDialog(parent, {
      title: "Choose a trusted ACE Music folder containing cli, runtime and models", properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  }) : undefined;
  const mingProcess = new MingProcess(childLedger);
  const transferMing = startupRuntimeOwners.own(mingProcess);
  const systemGpuProbe = createDesktopGpuProbe({ ledger: childLedger });
  // Keep this observation reader owned through normal quit, startup failure and cleanup retry.
  startupRuntimeOwners.own(systemGpuProbe);
  const swept = await childLedger.reapStale();
  if (swept.reaped.length > 0) {
    const named = swept.reaped.map((r) => `${r.id} (pid ${r.pid})`).join(", ");
    console.log(`[arke] reaped ${swept.reaped.length} orphaned child process(es): ${named}`);
  }

  // Harness assembly (SPEC-005 R-1).
  // Only the pinned OpenCode v2 runtime is supported.
  const hostSettings = new AppSettingsFile(join(appRoot, "settings.json"));
  const savedHostSettings = await hostSettings.initializeSpeechBackend(initialSpeechBackend(windowsArchitecture(), process.env["ARKE_VOXA_CMD"], app.runningUnderARM64Translation));
  const storedHarness = savedHostSettings.harness;
  const ollamaEngine = new OllamaEngineService({ appRoot, port: await allocateLoopbackPort(), deps: { ledger: childLedger } });
  const transferOllama = startupRuntimeOwners.own(ollamaEngine);
  await ollamaEngine.applySettings(savedHostSettings.ollama, { deferManagedStart: true });
  const chosenHarness = effectiveHarnessEngine(storedHarness?.engine ?? "opencode", process.env["ARKE_HARNESS"]);

  const wiring = await assembleHarness({
    appRoot,
    ollamaEndpoint: () => ollamaEngine.endpoint(),
    engine: chosenHarness,
    deps: { ledger: childLedger },
    v2: {
      ...(process.env["ARKE_OPENCODE2_CMD"] ? { configuredPath: process.env["ARKE_OPENCODE2_CMD"] } : {}),
      ...(app.isPackaged ? { bundledPath: join(process.resourcesPath, "opencode2", "opencode2.exe") } : {}),
    },
    // Bring-your-own, opt-in: OpenCode ships in the installer and stays the default. Selecting
    // Claude Code is what pays for its confinement probe, which spends a live turn.
    claude: {
      // Settings is the way in. ARKE_HARNESS stays as a developer override so a branch can be
      // tried without writing to somebody's real settings file, and it wins where both are set.
      enabled: chosenHarness === "claude",
      // The chosen path is used at launch too, or Settings verifies one binary and the
      // lane runs another — the confinement probe would then have proved nothing.
      ...(process.env["ARKE_CLAUDE_CMD"]
        ? { configuredPath: process.env["ARKE_CLAUDE_CMD"] }
        : storedHarness?.claudePath
          ? { configuredPath: storedHarness.claudePath }
          : {}),
    },
    codex: {
      enabled: chosenHarness === "codex",
      ...(process.env["ARKE_CODEX_CMD"] ?? storedHarness?.codexPath
        ? { configuredPath: process.env["ARKE_CODEX_CMD"] ?? storedHarness!.codexPath! } : {}),
    },
    onTrace: harnessTrace(appRoot),
  });
  const opencodeSupervisor = wiring.supervisor;
  const adapter = wiring.adapter;
  for (const line of wiring.logLines) console.log(`[arke] ${line}`);

  // Credentials encrypt against the OS user's key (SPEC-008 R-5); safeStorage is the cipher,
  // the coordinator's store is the store.
  const cipher: Cipher = {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (plain) => safeStorage.encryptString(plain),
    decryptString: (buf) => safeStorage.decryptString(buf),
  };

  // One client set serves validation (SPEC-008) and dispatch (SPEC-009).
  const providerSecrets = new SecretRegistry();
  const creatorCloud = await createDesktopCreatorPublishing({ appRoot,
    cipher: { ...cipher, isAvailable: () => cipher.isAvailable() && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text") },
    openExternal: async url => { await shell.openExternal(url); }, secrets: providerSecrets,
    ...(distribution.development
      ? { configurationFile: isDev ? join(repoRoot, "apps/desktop/config/aonik-dev.json") : join(process.resourcesPath, "aonik-publishing.json") }
      : process.env["ARKE_AONIK_CONFIG"] ? { configurationFile: process.env["ARKE_AONIK_CONFIG"] } : {}),
  });
  const transferCreatorCloud = startupRuntimeOwners.own({ dispose: async () => { await creatorCloud.creatorPublishing?.stop(); await creatorCloud.account?.stop?.(); } });
  const providerCalls = new ProviderCallStore(join(appRoot, "provider-calls", "calls.jsonl"), providerSecrets);
  providerTransport = new CloudProviderTransport();
  // Higgsfield authenticates through its own CLI, so "is it configured" is a discovery
  // question rather than a credential one. Absent is a legitimate answer: the client then
  // fails every call with the remedy, and Settings can offer to fetch it.
  // Recomputed per call, not captured: Settings can fetch the CLI mid-session, and a path
  // resolved at launch would have said "absent" for the rest of the run.
  const findHiggsfield = () => {
    const fetched = fetchedHiggsfieldPath(appRoot);
    return discoverHiggsfield(fetched ? { bundledPath: fetched } : {});
  };
  // The sidecar is started further down, and its port is assigned at launch — so the Kokoro
  // client resolves its address per call rather than capturing one that a restart invalidates.
  // Healthy, not merely running: a sidecar still starting reads as absent, which refuses with a
  // remedy instead of failing halfway through a dispatch.
  let voxaSupervisorRef: ChildSupervisor | null = null;
  let voxaSettings = savedHostSettings.voxa;
  const speech = new ManagedSpeech({ root: app.isPackaged ? join(process.resourcesPath, "speech") : join(repoRoot, "apps/desktop/build-resources/speech", process.arch),
    decoder: app.isPackaged ? join(process.resourcesPath, "ffmpeg/ffmpeg.exe") : join(repoRoot, "apps/desktop/build-resources/ffmpeg/ffmpeg.exe"),
    modelRoot: join(appRoot, "models"), architecture: windowsArchitecture(), settings: () => voxaSettings,
    espeak: app.isPackaged ? join(process.resourcesPath, "espeak-ng/espeak-ng.exe") : join(repoRoot, "apps/desktop/build-resources/espeak-ng", process.arch, "espeak-ng.exe") });
  const voxaClient = new VoxaClient(
    (url, init) => fetch(url, init),
    () => `http://127.0.0.1:${voxaSupervisorRef?.port ?? 0}`,
    { capability: speech.capability },
  );
  let voxaRequestsEnabled = true;
  const voxaBaseUrl = (): string | null => {
    const port = voxaSupervisorRef?.port ?? null;
    if (port === null || voxaSupervisorRef?.status !== "healthy") return null;
    return `http://127.0.0.1:${port}`;
  };
  // The ComfyUI engine (SPEC-021): the coordinator's service, constructed here because the
  // provider clients need its baseUrl and pre-flight before the coordinator exists — the same
  // ordering Voxa's supervisor ref solves. Everything it knows about a recipe is facts —
  // digests, node classes, file lists — never a graph.
  const comfyUiFetch = createComfyUiFetch((url, init) => fetch(url, init));
  const comfyUiDigests = new ComfyUiDigestCache(appRoot);

  const comfyUiEngine = new ComfyUiEngineService({
    bundledNodesDir: app.isPackaged ? join(process.resourcesPath, "longcat-nodes") : join(repoRoot, "vendor/comfyui/longcat-nodes"),
    windowsCommit: createWindowsCommitProbe(),
    appRoot,
    recipes: COMFYUI_RECIPES.map((recipe) => ({
      id: recipe.id,
      displayName: recipe.displayName,
      capability: recipe.capability,
      version: recipe.recipeVersion,
      minEngineVersion: recipe.engine.minVersion,
      localOnly: recipe.durationFromAudio === true,
      exercisedThroughVersion: recipe.engine.exercisedThroughVersion,
      minVramMb: recipe.hardware.minVramMb,
      ...(recipe.hardware.accelerator ? { accelerator: recipe.hardware.accelerator } : {}),
      ...(recipe.hardware.minMemMb !== undefined ? { minMemMb: recipe.hardware.minMemMb } : {}),
      recommendedVramMb: recipe.hardware.recommendedVramMb,
      checkpoints: recipe.requires.checkpoints,
      customNodes: recipe.requires.customNodes,
      ...(recipe.requires.unavailableReason !== undefined
        ? { unavailableReason: recipe.requires.unavailableReason }
        : {}),
      nodeClasses: recipeNodeClasses(recipe),
      identity: comfyUiRecipeIdentity(recipe),
    })),
    fetch: comfyUiFetch,
    fileExists: async (path) => {
      try {
        await stat(path);
        return true;
      } catch {
        return false;
      }
    },
    listDirectories: async (path) => {
      try {
        const entries = await readdir(path, { withFileTypes: true });
        return entries.filter((e) => e.isDirectory()).map((e) => e.name);
      } catch {
        return [];
      }
    },
    hashFile: (path, signal, force) => comfyUiDigests.hashFile(path, signal, force),
    writeTextFile: (path, text) => writeFile(path, text, "utf8"),
    readNodeRef: readCustomNodeRef,
    createSupervisor: (spec) => {
      // What the engine says is kept beside the app's own journals (SPEC-033 R-70; issue 585),
      // one file per engine so the reader never demultiplexes what the supervisor already did.
      return new ChildSupervisor({ ...spec, logFile: join(appRoot, "logs", "engines", `${spec.id}.log`) }, { ledger: childLedger });
    },
    registerSupervisorExitBackstop: (supervisor) => registerExitBackstop(supervisor),
    createProcessEpoch: () => randomUUID(),
  });
  // Per-recipe weight entries for setup (SPEC-021 §2.4): derived from the provider layer's
  // recipe facts so the digests live in exactly one place, landing in the engine's own models
  // folder through the coordinator's external-dir resolver.
  const comfyUiWeightEntries = comfyUiWeightCatalogue(COMFYUI_RECIPES);
  const providerClients = createProviderClients({
    aceMusicFailed: port => aceMusic?.failed(port) ?? false,
    ming: {
      status: model => coordinator?.mingSpeechStatus(model) ?? Promise.resolve({ready: false, reason: "Arke is starting."}),
      synthesize: (input, signal) => coordinator?.synthesizeMing(input, signal) ?? Promise.reject(new Error("Arke is not running.")),
    },
    ollama: () => ollamaEngine.baseUrl(),
    ollamaCleanup: () => ollamaEngine.endpoint(),
    fetch: (url, init) => fetch(url, init),
    transport: providerTransport,
    higgsfield: lazyHiggsfieldRunner(findHiggsfield),
    higgsfieldVoiceToMp3: higgsfieldVoiceEncoder(),
    // The user's own Codex login, found and started only when Settings or a dispatch asks.
    codexImage: lazyCodexImageRunner({
      deps: { ledger: childLedger }, onTrace: harnessTrace(appRoot),
      // Read at each start, so a path chosen in Settings applies to the next check, not the next launch.
      discovery: async () => {
        const path = process.env["ARKE_CODEX_CMD"] ?? (await hostSettings.load().catch(() => null))?.harness.codexPath;
        return path ? { configuredPath: path } : {};
      },
    }),
    voxa: voxaBaseUrl,
    voxaHealth: (timeoutMs) => voxaClient.health({ timeoutMs }),
    voxaSynthesize: (input, options) => voxaClient.synthesize(input, options),
    voxaTranscribe: (input, options) => voxaClient.transcribe(input.audio, input.contentType, options),
    comfyui: {
      fetch: comfyUiFetch,
      baseUrl: (model) => comfyUiEngine.baseUrl(model),
      allBaseUrls: () => comfyUiEngine.baseUrls(),
      isEndpointGone: url => comfyUiEngine.isManagedEndpointGone(url),
      preflight: (recipeId) => comfyUiEngine.preflight(recipeId),
      adapterGuard: async (recipeId, selections) => {
        if (!coordinator) throw new Error("The adapter library is not ready.");
        await coordinator.guardAdapters(recipeId, selections);
      },
      locality: () => comfyUiEngine.engineStatus().locality,
      // The engine says what it is doing only on its socket (SPEC-021 D16). Node's own
      // WebSocket, adapted to the two handlers the client needs — nothing here should hold a
      // dependency on a socket library for one optional figure.
      openSocket: (url) => {
        const socket = new WebSocket(url);
        const adapter = {
          onMessage: null as ((data: string) => void) | null,
          onClose: null as (() => void) | null,
          close: () => socket.close(),
        };
        socket.addEventListener("message", (event) => {
          if (typeof event.data === "string") adapter.onMessage?.(event.data);
        });
        socket.addEventListener("close", () => adapter.onClose?.());
        socket.addEventListener("error", () => adapter.onClose?.());
        return adapter;
      },
    },
    capture: providerCalls,
  });

  // Voxa discovery is environment -> configured -> bundled -> absent. Configured paths stay
  // in the main process; renderer state receives only source, basename, and safe categories.
  const expectedArchitecture = windowsArchitecture();
  const discoverVoxa = (settings: VoxaSettings) =>
    settings.backend === "pipecat" ? speech.select() : selectVoxa({
      settings,
      environmentPath: process.env["ARKE_VOXA_CMD"],
      bundledPath: bundledVoxaPath(),
      expectedArchitecture,
    });
  let voxaSelection = discoverVoxa(voxaSettings);
  let voxaHealth: SidecarHealth | null = null;
  let endpointCompatible = false;
  let lastRuntimeFailure: VoiceRuntimeFailure | null = voxaSelection.failure;
  const voxaReadinessWaiters = new Set<(ready: boolean) => void>();

  const kokoroReady = (): boolean =>
    voxaSupervisor.status === "healthy" && voxaHealth?.engineStatus.kokoro.ready === true;

  const settleVoxaReadiness = (): void => {
    if (kokoroReady()) {
      for (const waiter of voxaReadinessWaiters) waiter(true);
      coordinator?.releaseJobRecovery("kokoro");
      return;
    }
    if (voxaSupervisor.status === "failed" || voxaSupervisor.status === "unconfigured") {
      for (const waiter of voxaReadinessWaiters) waiter(false);
    }
  };

  const waitForKokoroReady = (timeoutMs = 120_000): Promise<boolean> => {
    if (kokoroReady()) return Promise.resolve(true);
    if (voxaSelection.command === null || voxaSupervisor.status === "failed") return Promise.resolve(false);
    return new Promise((resolveReady) => {
      let timer: NodeJS.Timeout;
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        voxaReadinessWaiters.delete(finish);
        resolveReady(ready);
      };
      timer = setTimeout(() => finish(false), timeoutMs);
      timer.unref?.();
      voxaReadinessWaiters.add(finish);
    });
  };

  const voxaPaths = () => speech.legacyPaths();
  const voxaLaunch = (selection: VoxaSelection, settings: VoxaSettings) => {
    if (settings.backend === "pipecat") return speech.launch(selection);
    const paths = voxaPaths();
    const advanced = safeVoxaExtraArgs(
      selection.source === "environment"
        ? environmentVoxaArgs(process.env["ARKE_VOXA_ARGS_JSON"])
        : settings.extraArgs,
    );
    return {
      command: selection.command,
      args: [
        "--host", "127.0.0.1",
        "--port", "{port}",
        "--kokoro-model", paths.kokoroModel,
        "--kokoro-config", paths.kokoroConfig,
        "--kokoro-voices", paths.kokoroVoices,
        "--whisper-model", paths.whisperModel,
        "--espeak", paths.espeak,
        "--espeak-data", paths.espeakData,
        ...advanced,
      ],
      env: { SystemRoot: process.env["SystemRoot"] ?? "C:\\Windows" },
      inheritEnv: false,
    };
  };
  const voxaSupervisor: ChildSupervisor = new ChildSupervisor(
    {
      id: "voxa",
      ...voxaLaunch(voxaSelection, voxaSettings),
      logFile: join(appRoot, "logs", "engines", "voxa.log"),
      healthPath: "/health",
      healthHeaders: speech.healthHeaders,
      // Cold Python/native imports can exceed a minute under disk pressure. Keep
      // readiness fenced through startup, matching waitForKokoroReady's bound.
      readyTimeoutMs: 120_000,
      validateHealth: async (response) => {
        const parsed = await response.json().catch(() => null);
        const health = parsed ? SidecarHealthSchema.safeParse(parsed) : null;
        if (!health?.success) {
          lastRuntimeFailure = "incompatible-health";
          return { ok: false, reason: "voxa health contract is incompatible" };
        }
        if (expectedArchitecture === null || health.data.architecture !== expectedArchitecture) {
          lastRuntimeFailure = "architecture-mismatch";
          return { ok: false, reason: "voxa architecture does not match this Arke build" };
        }
        if (!health.data.engines.includes("kokoro") || !health.data.engines.includes("whisper")) {
          lastRuntimeFailure = "incompatible-health";
          return { ok: false, reason: "voxa health contract omits a required engine" };
        }
        voxaHealth = health.data;
        endpointCompatible = true;
        lastRuntimeFailure = null;
        settleVoxaReadiness();
        return { ok: true };
      },
    },
    { ledger: childLedger },
  );
  voxaSupervisorRef = voxaSupervisor;
  registerExitBackstop(...(opencodeSupervisor ? [opencodeSupervisor] : []), voxaSupervisor);
  const transcriptionIdentity = createVoxaTranscriptionIdentity({
    id: () => speech.backend === "pipecat" ? "pipecat-faster-whisper" : "voxa-whisper",
    additionalPaths: () => speech.backend === "pipecat" ? [...["config.json", "tokenizer.json", "vocabulary.txt"].map(name => join(appRoot, "models/faster-whisper-base-en", name)), ...speech.recognitionFiles()] : [],
    path: () => speech.backend === "pipecat" ? join(appRoot, "models/faster-whisper-base-en/model.bin") : voxaPaths().whisperModel,
    health: signal => voxaSelection.command === null || !voxaRequestsEnabled ? Promise.resolve(null) : voxaClient.health({ signal }),
    hash: async (path, signal) => (await hashAudioFile(path, signal)).hash,
  });
  const voxaSidecar = {
    /*
     * The catalogue asks this before offering a voice (2026-08-24), so it has to be here and not
     * only on `sidecarHealth` below — that one exists to drive the Settings row and folds the
     * answer into a runtime status. This is the plain question: can the speech engine speak.
     *
     * Null when no runtime was found at all, which the catalogue reads as "unknown, leave the
     * configured presets alone" rather than "failed, offer nothing".
     */
    health: (options?: { signal?: AbortSignal }) =>
      voxaSelection.command === null || !voxaRequestsEnabled ? Promise.resolve(null) : voxaClient.health(options),
    listVoices: () => voxaClient.listVoices(),
    // The caller's signal travels with the request (codex on PR 1183): a stopped audiobook run
    // or a cancelled performance ends the Voxa request, and the client's own waiter, rather
    // than leaving the engine to finish a paragraph nobody is waiting for.
    synthesize: (input: { voiceId: string; text: string; params?: Record<string, number> }, options?: { signal?: AbortSignal }) =>
      voxaClient.synthesize(input, options ?? {}),
    transcribe: (audio: Uint8Array, contentType: string, options?: { signal?: AbortSignal }) => voxaClient.transcribe(audio, contentType, options),
    transcriptionIdentity,
    transcribeWords: (audio: Uint8Array, options?: { signal?: AbortSignal }) => voxaClient.transcribeWords(audio, options),
  };

  const setupEngine = (id: string, healthReady: boolean) => {
    const component = coordinator?.getState().app.setup?.components.find((item) => item.id === id);
    if (component?.state === "downloading" || component?.state === "installing" || component?.state === "paused") {
      return {
        state: "downloading" as const,
        detail: component.state === "paused" ? "Model download is paused." : "Model download is in progress.",
      };
    }
    if (component?.state === "failed") {
      const verification = /checksum|verification|not the file/i.test(component.detail ?? "");
      return {
        state: verification ? "verification-failed" as const : "unavailable" as const,
        detail: verification ? "Model verification failed." : "Model setup failed.",
      };
    }
    if (component && component.state !== "ready" && component.state !== "present") {
      return { state: "missing" as const, detail: "Model files are missing." };
    }
    return healthReady
      ? { state: "ready" as const }
      : { state: "unavailable" as const, detail: "The runtime could not load this model." };
  };

  const runtimeStatus = (): VoiceRuntimeStatus => {
    const paths = voxaPaths();
    const kokoro = setupEngine(VOXA_SETUP_COMPONENT_IDS.kokoro, voxaHealth?.engineStatus.kokoro.ready ?? false);
    const whisper = setupEngine(speech.backend === "pipecat" ? "stt-faster-whisper-base-en" : VOXA_SETUP_COMPONENT_IDS.whisper, voxaHealth?.engineStatus.whisper.ready ?? false);
    if (kokoro.state === "unavailable" && voxaHealth?.engineStatus.kokoro.reason) {
      kokoro.detail = voxaHealth.engineStatus.kokoro.reason;
    }
    if (whisper.state === "unavailable" && voxaHealth?.engineStatus.whisper.reason) {
      whisper.detail = voxaHealth.engineStatus.whisper.reason;
    }
    const phonemizerReady = existsSync(paths.espeak) && existsSync(paths.espeakData);
    let failure = lastRuntimeFailure;
    if (failure === null && kokoro.state === "verification-failed") failure = "model-verification-failed";
    if (failure === null && whisper.state === "verification-failed") failure = "model-verification-failed";
    if (failure === null && voxaHealth?.unavailableReason !== undefined) failure = "model-verification-failed";
    if (failure === null && kokoro.state === "missing") failure = "kokoro-model-missing";
    if (failure === null && whisper.state === "missing") failure = "whisper-model-missing";
    if (failure === null && !phonemizerReady) failure = "phonemizer-unavailable";
    if (failure === null && voxaSupervisor.status === "failed") failure = "launch-failed";
    const detail =
      failure === "runtime-missing" ? "Runtime missing" :
      failure === "launch-failed" ? "Runtime would not start" :
      failure === "architecture-mismatch" ? "Runtime architecture does not match" :
      failure === "incompatible-health" ? "Runtime is running but /health is incompatible" :
      failure === "kokoro-model-missing" ? "Kokoro model missing" :
      failure === "whisper-model-missing" ? "Whisper model missing" :
      failure === "model-verification-failed" ? "Model verification failed" :
      failure === "phonemizer-unavailable" ? "Phonemizer unavailable" :
      voxaSupervisor.status === "healthy" && kokoro.state === "ready" && whisper.state === "ready" ? "Ready" :
      voxaSupervisor.status === "healthy" && (kokoro.state === "ready" || whisper.state === "ready") ? "Partially ready" :
      "Runtime is starting";
    return {
      source: voxaSelection.source,
      backend: speech.backend,
      configured: voxaSelection.configured,
      bundledAvailable: voxaSelection.bundledAvailable,
      executableName: voxaSelection.executableName,
      version: voxaHealth?.version ?? null,
      protocolVersion: voxaHealth?.protocolVersion ?? null,
      architecture: voxaHealth?.architecture ?? null,
      expectedArchitecture,
      processState: voxaSupervisor.status,
      endpointCompatible,
      failureCategory: failure,
      detail,
      configurationWarning: voxaSelection.warning,
      engines: voxaHealth?.engines ?? [],
      engineStatus: {
        kokoro,
        whisper,
        phonemizer: phonemizerReady
          ? { state: "ready" }
          : { state: "unavailable", detail: "The managed espeak-ng runtime is missing." },
      },
    };
  };

  const publishRuntimeStatus = async (): Promise<void> => {
    const health =
      voxaSelection.command === null || !voxaRequestsEnabled
        ? null
        : await voxaClient.health().catch(() => null);
    if (health) {
      voxaHealth = health;
      endpointCompatible = health.architecture === expectedArchitecture;
    } else {
      voxaHealth = null;
      endpointCompatible = false;
    }
    settleVoxaReadiness();
    const runtime = runtimeStatus();
    const status = sidecarState(health);
    coordinator?.emit({
      at: new Date().toISOString(),
      type: "voice.sidecar",
      state: status.state,
      detail: runtime.detail,
      runtime,
    });
  };

  let speechConfiguration = Promise.resolve();
  const applyVoxaSettings = (settings: VoxaSettings): Promise<void> => {
    const change = speechConfiguration.then(async () => {
    voxaRequestsEnabled = false;
    voxaClient.cancelPending();
    voxaSettings = settings;
    voxaSelection = discoverVoxa(settings);
    voxaHealth = null;
    endpointCompatible = false;
    lastRuntimeFailure = voxaSelection.failure;
    await voxaSupervisor.reconfigure(voxaLaunch(voxaSelection, settings));
    voxaRequestsEnabled = voxaSupervisor.status === "healthy";
    await publishRuntimeStatus();
    });
    speechConfiguration = change.catch(() => {});
    return change;
  };
  voxaSupervisor.on("status", (status: { status: string }) => {
    if (status.status === "healthy") voxaRequestsEnabled = true;
    else {
      voxaRequestsEnabled = false;
      voxaClient.cancelPending();
    }
    settleVoxaReadiness();
    if (coordinator) void publishRuntimeStatus();
  });

  updateController = new UpdateController({
    updater: electronUpdater.autoUpdater,
    packaged: app.isPackaged && distribution.allowUpdates,
    ...(distribution.store ? { externallyManagedDetail: "Updates for this edition are managed by Microsoft Store." } : {}),
    currentVersion: () => app.getVersion(),
    marker: fileUpdateMarker(join(appRoot, "update", "pending.json")),
    publish: (update) => {
      coordinator?.emit({ at: new Date().toISOString(), type: "update.status", update });
    },
    shutdown: () => shutdownConfirmed(),
    beforeInstallerHandoff: () => {
      allowQuit = true;
      shuttingDown = true;
      return () => {
        allowQuit = false;
        shuttingDown = false;
      };
    },
    onShutdownFailure: () => {
      allowQuit = false;
      shuttingDown = false;
    },
  });

  const transportToken = randomBytes(32).toString("hex");
  const studioHost = createStudioHost({
    ...creatorCloud,
    extensions: new ExtensionRegistry(new ExtensionStore(appRoot), process.argv.includes("--arke-safe-mode")),
    onShutdownWait: waitingForShutdown,
    transportAuth: { token: transportToken, allowedOrigins: desktopTransportOrigins(process.env.ARKE_DEV_SERVER_URL) },
    provider,
    adapter,
    changeLogPath: join(appRoot, "logs", "coordinator.jsonl"),
    appVersion: __APP_VERSION__,
    jobsSeedPath: join(appRoot, "queue", "jobs.jsonl"),
    ledgerSeedPath: join(appRoot, "ledger.jsonl"),
    appRoot,
    systemResources: new SystemResourceService(createNodeSystemResourceProbe({ gpu: systemGpuProbe, mingRunning: () => mingProcess.running })),
    // The full story is an explicit, integrity-pinned download (SPEC-016 R-6, R-8).
    // Test fixtures are never installer resources.
    sampleWorldDownload: UNDERSONG_RELEASE,
    authoring: { agentForPurpose, roster: ROSTER, skillFor },
    ...(wiring.harnessInfo ? { harnessInfo: wiring.harnessInfo } : {}),
    harnessLaunchEngine: chosenHarness,
    harnessRecovery: wiring.recovery,
    ...(wiring.unavailableReason ? { harnessUnavailableReason: wiring.unavailableReason } : {}),
    ...(process.env["ARKE_HARNESS"] === chosenHarness ? { harnessEngineOverride: chosenHarness } : {}),
    // Stored LLM keys reach the harness as spawn environment (SPEC-005 D5) — under v2's
    // redirected profile this is the only credential path there is (issue 327 §2).
    relaunchHarness: wiring.relaunchHarness,
    // The local models the bundled harness cannot see on its own (issue 1247).
    cipher,
    secretRegistry: providerSecrets,
    providerCalls,
    validators: providerClients,
    // Higgsfield's credential is the CLI's, not ours: presence and sign-in are probes, and the
    // login is a browser flow we start and wait on rather than a value anyone types (#137).
    toolProbes: {
      higgsfield: {
        discover: findHiggsfield,
        whoAmI: (command) => higgsfieldWhoAmI(command),
        signIn: (command, signal) => higgsfieldSignIn(command, signal),
        listWorkspaces: (command) => higgsfieldWorkspaces(command),
        selectWorkspace: (command, workspaceId) => higgsfieldSelectWorkspace(command, workspaceId),
      },
    },
    manifest: SHIPPED_MANIFEST,
    probeRuntime: () => probeRuntime(appRoot),
    /**
     * Point Arke at a Claude Code the PATH does not carry.
     *
     * A GUI app inherits the environment that launched it, and a perfectly good install under
     * something like `~/.local/bin` can be invisible to it — a screen saying "not here" about a
     * file the user can see on disk. Verified nowhere but discovery: the chosen path goes
     * through the same version floor and the same confinement probe as one found on PATH, so
     * choosing a file grants nothing that finding one would not have.
     */
    chooseClaudeExecutable: async () => {
      const parent = window;
      if (!parent) return null;
      const result = await dialog.showOpenDialog(parent, {
        title: "Choose the Claude Code executable",
        buttonLabel: "Use this Claude Code",
        properties: ["openFile"],
        filters: [
          { name: "Claude Code", extensions: ["exe", "cmd", "bat"] },
          { name: "All files", extensions: ["*"] },
        ],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    chooseWorldFolder: async () => {
      if (!window) return null;
      const result = await dialog.showOpenDialog(window, {
        title: "Import an Arke world folder", buttonLabel: "Copy world into Arke", properties: ["openDirectory"],
      });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    // Only the harnesses that can be absent — OpenCode is in the installer beside this process.
    chooseCodexExecutable: async () => {
      const parent = window;
      if (!parent) return null;
      const result = await dialog.showOpenDialog(parent, {
        title: process.platform === "win32" ? "Choose the Codex executable (.exe)" : "Choose the Codex executable",
        buttonLabel: "Use this Codex",
        properties: ["openFile"],
        filters: process.platform === "win32"
          ? [{ name: "Codex executable", extensions: ["exe"] }]
          : [{ name: "All files", extensions: ["*"] }],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    detectHarnesses: async (configuredPath, codexPath) => [
      await describeClaudeAvailability(
        // The user's choice first; the developer override still wins where it is set.
        process.env["ARKE_CLAUDE_CMD"]
          ? { configuredPath: process.env["ARKE_CLAUDE_CMD"] }
          : configuredPath
            ? { configuredPath }
            : {},
      ),
      await describeCodexAvailability(
        process.env["ARKE_CODEX_CMD"] ?? codexPath
          ? { configuredPath: process.env["ARKE_CODEX_CMD"] ?? codexPath! } : {},
      ),
    ],
    dispatchClients: providerClients,
    aceMusic,
    // Exports encode locally (SPEC-013 R-19): the bundled ffmpeg in a packaged build
    // (SPEC-016 R-8, invoked as a subprocess, never linked — D6), else ARKE_FFMPEG; its
    // absence is stated, never silent.
    ...(ffmpegPath() !== null
      ? {
          ffmpeg: createExportFfmpegRunner(ffmpegPath()!, slateFontPath()),
          effectAudioAnalysisHost: createNodeEffectAudioAnalysisHost({ ffmpeg: ffmpegPath()! }),
          ...(ffprobeResolution().path ? { effectRasterHost: createNodeEffectRasterHost({ ffmpeg: ffmpegPath()!,
            workerPath: join(__dirname, "effect-raster-worker.cjs"),
            mediaProcess: createMediaProcessRunner({ ffmpeg: ffmpegPath()!, ffprobe: ffprobeResolution().path! }) }) } : {}),
          // The same binary, a different job (#248): arrival-time motion QC reads frame hashes
          // and writes no media. The bounded runner lives in take-qc.ts so it can be tested
          // without a real ffmpeg on the machine running the tests.
          ...takeQcOptions(ffmpegPath()),
          ...takePosterOptions(ffmpegPath()),
          ...boundaryFrameOptions(ffmpegPath()),
        }
      : {}),
    ...audioMediaOptions(ffmpegPath(), ffprobeResolution().path),
    ...localAudioListenerOptions(app.isPackaged ? join(process.resourcesPath, "audio-listener", "local-audio-listener.py") : join(__dirname, "local-audio-listener.py")),
    performanceSpool,
    // Measuring media (#253): the spine cannot make a clock out of a track whose length is
    // unknown, and the cut cannot check a take against the window it was cut for. Wired
    // separately from ffmpeg because a machine may resolve one and not the other, and a missing
    // probe should cost measurement rather than export.
    ...((): { mediaProbe?: ReturnType<typeof createFfprobe> } => {
      const resolved = ffprobeResolution();
      if (resolved.path === null) {
        traceDesktop("media-probe.unavailable", { reason: resolved.reason });
        return {};
      }
      return { mediaProbe: createFfprobe(resolved.path) };
    })(),
    updates: {
      check: () => updateController!.check(),
      download: () => updateController!.download(),
      installAndRestart: () => updateController!.installAndRestart(),
      installOnClose: () => updateController!.installOnClose(),
      acknowledge: () => updateController!.acknowledge(),
    },
    // Attaching files. The dialog is the host's business and so is the path it hands back — the
    // renderer never sees either, it only sees artifacts appear (SPEC-001 R-9).
    pickFiles: async ({ accept, purpose }) => {
      const parent = window;
      if (!parent) return [];
      const result = await dialog.showOpenDialog(parent, {
        title: purpose === "music" ? "Import music" : "Attach to this world",
        buttonLabel: purpose === "music" ? "Import" : "Attach",
        properties: ["openFile", "multiSelections"],
        filters: [
          { name: purpose === "music" ? "Music files" : "Anything the studio can hold", extensions: [...accept] },
          { name: "All files", extensions: ["*"] },
        ],
      });
      return result.canceled ? [] : result.filePaths;
    },
    confirmLargeMediaImport: async ({ name, sizeBytes }) => {
      const parent = window;
      if (!parent) return false;
      const result = await dialog.showMessageBox(parent, {
        type: "question", title: "Import media", message: `Copy ${name} into this world?`,
        detail: `This file uses ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB of disk space.`,
        buttons: ["Import", "Cancel"], defaultId: 0, cancelId: 1,
      });
      return result.response === 0;
    },
    pickFolder: async () => {
      const parent = window;
      if (!parent) return null;
      const result = await dialog.showOpenDialog(parent, {
        title: "Import an artifact folder",
        buttonLabel: "Import",
        properties: ["openDirectory"],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    // Fetching the local runtimes at setup: the shared Node seams (streamed HTTP, subprocesses).
    // The ComfyUI runtime entry asks whether an external source was deliberately selected
    // (SPEC-021 D10). A detected install remains an offer and does not suppress managed Download.
    setup: {
      ...nodeSetupDeps({ ledger: childLedger }),
      externallyPresent: async (entryId) =>
        entryId === "comfyui-runtime" ? comfyUiEngine.externallySelected() : entryId === "ollama-runtime" ? ollamaEngine.externallySelected() : false,
      ollama: ollamaEngine,
    },
    // Breeze and Fish keep a cloned voice on the account — a slot, a model; the library asks for
    // it here (SPEC-046 R-13). A reader whose client carries no slot calls keeps none.
    hostedVoiceSlots: {
      save: (provider, key, input, signal) => {
        const client = providerClients[provider as ProviderId] as Partial<VoiceSlotClient> | undefined;
        if (client?.saveVoice === undefined) return Promise.reject(new Error(`${provider} keeps no voice slots`));
        return client.saveVoice(key, input, signal);
      },
      remove: (provider, key, voiceId, signal) => {
        const client = providerClients[provider as ProviderId] as Partial<VoiceSlotClient> | undefined;
        if (client?.deleteVoice === undefined) return Promise.resolve();
        return client.deleteVoice(key, voiceId, signal);
      },
      find: (provider, key, name, signal) => {
        const client = providerClients[provider as ProviderId] as Partial<VoiceSlotClient> | undefined;
        if (client?.findVoice === undefined) return Promise.resolve(null);
        return client.findVoice(key, name, signal);
      },
      has: (provider, key, voiceId, signal) => {
        const client = providerClients[provider as ProviderId] as Partial<VoiceSlotClient> | undefined;
        if (client?.hasVoice === undefined) return Promise.resolve(false);
        return client.hasVoice(key, voiceId, signal);
      },
    },
    ollama: { service: ollamaEngine, reconfigureHarness: wiring.reconfigureOllama },
    studioAssistant: managedStudioAssistant(wiring, ollamaEngine),
    ming: mingProcess,
    ...(app.isPackaged ? { mingWorkerPath: join(process.resourcesPath, "ming", "ming-worker.py") } : {}),
    comfyui: {
      service: comfyUiEngine,
      choosePath: async () => {
        const parent = window;
        if (!parent) return null;
        const result = await dialog.showOpenDialog(parent, {
          title: "Choose your ComfyUI install folder",
          buttonLabel: "Use this install",
          properties: ["openDirectory"],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
      chooseModelsDir: async () => {
        const parent = window;
        if (!parent) return null;
        const result = await dialog.showOpenDialog(parent, {
          title: "Choose the models folder this engine reads",
          buttonLabel: "Map this folder",
          properties: ["openDirectory"],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
    },
    setupExtraEntries: comfyUiWeightEntries,
    openPath: (p) => void shell.openPath(p),
    // SPEC-030 R-6: the vendor's sign-in page, in the person's own browser. https only — the
    // URL comes from the harness, and anything else has no business leaving the app.
    openExternal: (url) => {
      if (url.startsWith("https://")) void shell.openExternal(url);
    },
    nativeIndex: sqlite
      ? { ok: true }
      : {
          ok: false,
          reason: "the native index binding did not load — search and counts degrade; authoring still works",
        },
    voice: {
      liveEndpoint: async signal => {
        if (speech.backend !== "pipecat" || !voxaRequestsEnabled) return null;
        const base = voxaBaseUrl();
        if (!base) return null;
        const health = await voxaClient.health({ signal });
        if (speech.backend !== "pipecat" || !voxaRequestsEnabled || base !== voxaBaseUrl()
          || !health?.engineStatus.kokoro.ready || !health.engineStatus.whisper.ready) return null;
        return { url: base.replace("http:", "ws:") + "/live", headers: speech.healthHeaders() };
      },
      recovery: {
        ownership: () => voxaSelection.source === "bundled" ? "managed" : "external",
        componentDigest: () => speech.digest(voxaLaunch(voxaSelection, voxaSettings)),
        reserve: signal => voxaClient.reserveRuntime(signal),
      },
      sidecar: voxaSidecar,
      waitUntilReady: waitForKokoroReady,
      sidecarHealth: async () => {
        const health =
          voxaSelection.command === null || !voxaRequestsEnabled
            ? null
            : await voxaClient.health().catch(() => null);
        voxaHealth = health;
        endpointCompatible = health?.architecture === expectedArchitecture;
        const runtime = runtimeStatus();
        return { ...sidecarState(health), detail: runtime.detail, runtime };
      },
      chooseExecutable: async () => {
        const parent = window;
        if (!parent) return null;
        const result = await dialog.showOpenDialog(parent, {
          title: "Choose Voxa executable",
          buttonLabel: "Use Voxa",
          properties: ["openFile"],
          filters: [
            { name: "Voxa executable", extensions: ["exe"] },
            { name: "All files", extensions: ["*"] },
          ],
        });
        if (result.canceled || !result.filePaths[0]) return null;
        const path = result.filePaths[0];
        const validation = validateVoxaExecutable(path, expectedArchitecture);
        if (!validation.ok) {
          await dialog.showMessageBox(parent, {
            type: "error",
            title: "Voxa cannot be used",
            message: validation.detail,
          });
          return null;
        }
        return path;
      },
      applySettings: applyVoxaSettings,
      restart: async () => {
        voxaRequestsEnabled = false;
        voxaClient.cancelPending();
        voxaHealth = null;
        endpointCompatible = false;
        lastRuntimeFailure = voxaSelection.failure;
        await voxaSupervisor.restart();
        await publishRuntimeStatus();
      },
      dispose: () => {
        for (const waiter of voxaReadinessWaiters) waiter(false);
        voxaClient.dispose();
      },
      localPresets: localCandidates(KOKORO_PRESETS),
      cloudSources: cloudVoiceSources(providerClients),
      // And the library's own voices read through them (R-10), when keyed.
      hostedReaders: [
        { provider: "mistral", model: VOXTRAL_MODEL },
        { provider: "breezeblue", model: BREEZE_MODEL },
        { provider: "fishaudio", model: FISH_MODEL },
      ],
    },
    observeEvent: (event) => {
      backgroundNotifications.observe(event);
      if (event.type === "appearance.changed") applyHostTheme(event.preference);
    },
    agentCardWaiting: (card) => { if (!shuttingDown) agentAttention.cardWaiting(card); },
    // The person's "Approve without asking" (SPEC-067 R-25b), kept with the pairing in Your agents and asked each time.
    agentApprovesWithoutAsking: (clientId) => agentAccess?.approvesWithoutAsking(clientId) ?? false,
    // Arke asks before what costs or takes something away, and applies the rest (SPEC-041 R-17a; the owner, 2026-12-27).
    appliesOwnCards: true,
  });
  coordinator = studioHost.coordinator;
  studioServer = studioHost.server;
  transferMing(); transferOllama(); transferCreatorCloud();
  startupProvider = null;

  // Both children are allowed to be absent: the app opens, browses and navigates regardless,
  // and the affected features carry a stated reason (R-6).
  if (opencodeSupervisor) coordinator.superviseAs("harness", opencodeSupervisor);
  coordinator.superviseAs("voice", voxaSupervisor);

  const { port } = await studioServer.start(0);
  transportSession = { port, token: transportToken };
  // A Studio started again from the command line comes back at the world it had open (issue
  // 3674): ARKE_REOPEN_WORLD names that world by its id. Without it a restart leaves the world
  // shut until somebody sits down at the picker, so a queue that only a restart can clear stays
  // stopped for as long as the person is away. It opens a world this Studio already knows, the
  // way the picker does: it creates nothing, and whoever can set the Studio's environment can
  // already read and write that world's folder.
  const reopen = process.env["ARKE_REOPEN_WORLD"];
  if (reopen) {
    void coordinator.openWorld(reopen).then(() => traceDesktop("world.reopened"),
      (error: unknown) => traceDesktop("world.reopen-failed", { error: error instanceof Error ? error.message : String(error) }));
  }
  remoteAccess = new DesktopRemoteAccess({ root: appRoot, clientDirectory: dirname(clientIndex), session: transportSession,
    gatewayPort: remoteGatewayPort, writeClipboard: text => clipboard.writeText(text), trace: traceDesktop,
    startupSupported: app.isPackaged && (process.platform === "win32" || process.platform === "darwin"),
    setStartOnLogin: enabled => app.setLoginItemSettings({ openAtLogin: enabled,
      ...(process.platform === "win32" ? { args: ["--remote-background"] } : {}) }),
  });
  // Not awaited (issue 2814): with remote access on, starting it waits on the Tailscale CLI, up
  // to 15 s, and the Studio is ready without it. It never rejects, recording any failure as the
  // reason Settings shows, and owner commands and stop() already queue behind it.
  const access = remoteAccess;
  void access.initialize().then(() => {
    updateRemoteTray();
    if (backgroundLogin && !access.status().running) revealWindow();
  }).catch(() => traceDesktop("remote-access.startup-settle-failed"));
  // Not awaited either: an agent listener that cannot start is a reason on Your agents, and the
  // Studio is ready without it (SPEC-067 R-45). The discovery file sits in this channel's agent
  // home, so `arke` and `arke-dev` each find their own Studio (R-44). Not under userData: the
  // command runs as plain Node, where Electron's userData cannot be asked for (agent-home.ts).
  agentAccess = new DesktopAgentAccess({ root: appRoot, discoveryPath: agentDiscoveryPath(agentHome(__BUILD_CHANNEL__, app.getPath("appData"))),
    studioVersion: __APP_VERSION__, trace: traceDesktop, writeClipboard: text => clipboard.writeText(text),
    command: distribution.development ? "arke-dev" : "arke",
    ...(distribution.store ? { disabledReason: "External command-line agents are not available in the Store edition yet." } : {}),
    reads: () => coordinator?.agentReads() ?? null });
  void agentAccess.initialize().catch(() => traceDesktop("agent-access.startup-settle-failed"));
  // The arke command on PATH (R-44): once, by the installed app, and never in the way of startup.
  void ensureArkeOnPath({ platform: process.platform, packaged: app.isPackaged && distribution.allowPathRegistration, binDir: join(process.resourcesPath, "bin"),
    envPath: process.env.PATH ?? process.env.Path, systemRoot: process.env.SystemRoot, trace: traceDesktop });
  void updateController.initialize();
  backgroundNotifications.arm(coordinator.getState());
  applyHostTheme(coordinator.getState().app.appearance.theme, false);

  // Pasting. A screenshot off the clipboard has no file behind it, so the bytes come here, land
  // in the spool and go into the world by the ordinary filing path. The window sends bytes and
  // gets back a path it never sees — the preload holds it just long enough to name it in a
  // file-artifact frame (SPEC-001 R-9). Last run's couriers are swept first; nothing in there
  // outlives the process that wrote it.
  await sweepSpool(appRoot);
  return { port };
}

async function shutdownConfirmed(): Promise<void> {
  if (shuttingDown) throw new Error("shutdown is already in progress");
  shuttingDown = true;
  backgroundNotifications.stop();
  agentApproval.dispose();
  try {
    await drainDesktop(async () => {
      waitingForShutdown("remote access");
      await remoteAccess?.stop();
      waitingForShutdown("your agents");
      await agentAccess?.stop();
    }, async () => {
      try {
        waitingForShutdown("publication playback");
        await publicationHost?.stop();
        waitingForShutdown("Studio coordinator");
        await (studioServer?.stop() ?? startupProvider?.close() ?? Promise.resolve());
      } finally {
        try { waitingForShutdown("startup runtimes"); await startupRuntimeOwners.close(); }
        finally { waitingForShutdown("provider connections"); await closeProviderTransport(); }
      }
    }, async stillStopping => {
      traceDesktop("shutdown.slow", { owner: shutdownOwner });
      const options = {
        type: "warning" as const, title: "Arke is still closing", message: `Waiting for ${shutdownOwner}.`,
        detail: "You can keep waiting or close anyway. Saved queued jobs remain available next start. Unfinished work will recover as after a forced quit; recent changes may be lost. No update will be installed if you close anyway.",
        buttons: ["Wait", "Close anyway"], defaultId: 0, cancelId: 0, noLink: true,
      };
      const result = window && !window.isDestroyed()
        ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
      if (result.response === 1 && stillStopping()) {
        traceDesktop("shutdown.forced", { owner: shutdownOwner });
        app.exit(0);
      }
    });
    traceDesktop("shutdown.complete");
  } finally {
    shuttingDown = false;
  }
}

async function restartForSetup(beforeRestart?: () => Promise<void>): Promise<{ reason?: string }> {
  if (shuttingDown || normalShutdown || closeForUpdate || updateController?.isInstallOnCloseArmed()) return { reason: "Finish the current shutdown or update before restarting setup." };
  updateController?.beginShutdown("restart");
  try {
    normalShutdown = shutdownConfirmed();
    await normalShutdown;
    await beforeRestart?.();
    allowQuit = true;
    app.relaunch(); app.quit();
    return {};
  } catch (error) {
    normalShutdown = null; updateController?.failShutdown();
    return { reason: `Arke could not restart safely. Try again after local work stops. ${error instanceof Error ? error.message : String(error)}` };
  }
}

function updateRemoteTray(): void {
  if (!remoteAccess?.status().enabled) { remoteTray?.destroy(); remoteTray = null; return; }
  if (!remoteTray) {
    remoteTray = new Tray(appIcon);
    remoteTray.setToolTip("Arke Studio — remote access");
    remoteTray.on("double-click", () => { revealWindow(); window?.focus(); });
  }
  remoteTray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Arke Studio", click: () => { revealWindow(); window?.focus(); } },
    { label: remoteAccess.status().running ? "Remote access is running" : "Remote access needs attention", enabled: false },
    { label: "Quit Arke Studio", click: () => app.quit() },
  ]));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("activate", () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    revealWindow();
    window.focus();
  });
  app.on("second-instance", () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      revealWindow();
      window.focus();
    }
  });

  app.whenReady().then(async () => {
    powerMonitor.on("resume", () => { void coordinator?.wakeStorage().catch(() => {}); });
    backgroundLogin = isBackgroundLogin(process.platform, process.argv,
      process.platform === "darwin" ? app.getLoginItemSettings() : undefined);
    if (process.platform === "win32" && distribution.appUserModelId) app.setAppUserModelId(distribution.appUserModelId);
    registerHostIpc();
    startupController = new StartupController({
      initialize,
      cleanup: async () => {
        await remoteAccess?.stop();
        remoteAccess = null;
        await agentAccess?.stop();
        agentAccess = null;
        updateRemoteTray();
        const started = studioServer;
        const provider = startupProvider;
        try {
          if (started) await started.stop();
          else await provider?.close();
        } finally {
          try { await startupRuntimeOwners.close(); }
          finally { await closeProviderTransport(); }
        }
        coordinator = null;
        studioServer = null;
        startupProvider = null;
        transportSession = null;
      },
      publish: publishStartup,
      report: (error) => {
        console.error("[arke] startup failed:", error);
        traceDesktop("startup.error", { error: String(error) });
      },
    });
    // The window's first screens follow the author's theme. Waiting for the coordinator left a
    // dark-mode author on a white page for as long as a world took to open.
    themePreference = await new AppSettingsFile(join(appRoot, "settings.json")).load().then((settings) => settings.appearance.theme, () => themePreference);
    try {
      await launchDesktop(createWindow, startupController);
    } catch (error) {
      console.error("[arke] launch window failed:", error);
      traceDesktop("window.startup-error", { error: String(error) });
      app.quit();
    }
  });

  app.on("window-all-closed", () => {
    app.quit();
  });

  app.on("before-quit", (event) => {
    if (allowQuit) return;
    event.preventDefault();
    if (updateController?.isInstallOnCloseArmed()) {
      if (!closeForUpdate) {
        closeForUpdate = updateController.prepareInstallOnClose().then((ready) => {
          closeForUpdate = null;
          if (ready) app.quit();
        });
      }
      return;
    }
    if (normalShutdown) return;
    updateController?.beginShutdown();
    normalShutdown = shutdownConfirmed()
      .then(() => {
        allowQuit = true;
        app.quit();
      })
      .catch(async () => {
        normalShutdown = null;
        updateController?.failShutdown();
        if (window && !window.isDestroyed()) {
          await dialog.showMessageBox(window, {
            type: "warning",
            title: "Arke could not close safely",
            message: "Local work is still shutting down.",
            detail: "Wait a moment and close Arke Studio again. No update was installed.",
          });
        }
      });
  });
}
