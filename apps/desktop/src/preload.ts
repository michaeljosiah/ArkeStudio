import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { PublicationBridge, ThemePreference } from "@arke-studio/contracts";

/**
 * The typed preload bridge (SPEC-001 R-9): one object on `window.arke` exposing connect,
 * send and subscribe. Nothing else crosses the boundary — no Node, no Electron, no paths,
 * and never a credential (R-10).
 */

function argValue(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

// The session arrives over private startup IPC, never process arguments or the public bridge.
const appVersion = argValue("arke-app-version") ?? "0.0.0";
type ResolvedTheme = "light" | "dark";
// Read the host's current theme before first paint on every load. Window arguments are fixed
// at creation and would restore an old choice when the renderer reloads (issue 990).
const startupTheme = ipcRenderer.sendSync("arke:get-theme") as {
  preference: ThemePreference;
  resolved: ResolvedTheme;
};
let wsUrl: string | null = null;
let httpBase: string | null = null;
let sessionToken: string | null = null;
type StartupState = { status: "initializing" } | { status: "ready" } | { status: "failed"; detail: string };
let startupState: StartupState = { status: "initializing" };
const startupListeners = new Set<(state: StartupState) => void>();

/**
 * Where an attachment is going. The renderer names the destination, the host names the path —
 * neither knows the other's half, and the two only meet in the frame that leaves here.
 *
 * Each member is also the frame it becomes, so a new destination is a new member and a matching
 * `ClientMessage`. World Chat's copy stays inside the conversation rather than being filed.
 */
type AttachTarget =
  /**
   * `production` is SPEC-020 ownership, carried straight through: both attach paths spread the
   * target into the frame, so dropping and pasting file exactly where the surface says they do.
   * `null` is the world stated out loud, which is what re-homes a scoped artifact on dedup.
   */
  | { kind: "file-artifact"; worldId: string; production?: string | null }
  | { kind: "genesis-attach"; genesisId: string }
  | { kind: "world-chat-attach"; worldId: string; conversationId: string }
  /**
   * A picture dropped on a main photo or character sheet, or in the main photo dialog (issue
   * 3146): the Upload button's import, with the path the drop already chose in place of the picker.
   */
  | { kind: "import-main-photo" | "import-main-photo-candidate" | "import-character-sheet"; worldId: string; sheetId: string }
  /** A playblast the Stage rendered, filed onto its shot against the scene version it saw. */
  | {
      kind: "stage-playblast";
      worldId: string;
      productionId: string;
      sceneFile: string;
      sceneId: string;
      baseVersion: number;
      shotId: string;
      stagingVersion: number;
      durationSec: number;
      aspect: string;
      lens?: string;
    }
  /** A board's cut animatic the Stage rendered (issue 1824), filed against each member's staging. */
  | {
      kind: "stage-animatic";
      worldId: string;
      productionId: string;
      sceneFile: string;
      sceneId: string;
      baseVersion: number;
      members: string[];
      stagings: Array<{ shotId: string; version: number; durationSec: number; lens: string }>;
      durationSec: number;
      aspect: string;
      look?: "greybox" | "lit" | "plate";
    }
  | {
      kind: "conversation-action-stage-playblast-complete";
      worldId: string;
      conversationId: string;
      actionId: string;
      status: "completed";
      productionId: string;
      sceneFile: string;
      sceneId: string;
      baseVersion: number;
      shotId: string;
      stagingVersion: number;
      durationSec: number;
      aspect: string;
      lens?: string;
    };

type FrameListener = (frameJson: string) => void;
type StatusListener = (status: "connecting" | "open" | "closed") => void;

let socket: WebSocket | null = null;
const frameListeners = new Set<FrameListener>();
const statusListeners = new Set<StatusListener>();

ipcRenderer.on("arke:startup-state", (_event, state: StartupState & { port?: number; token?: string }) => {
  if (state.status === "ready" && typeof state.port === "number" && typeof state.token === "string") {
    sessionToken = state.token;
    wsUrl = `ws://127.0.0.1:${state.port}`;
    httpBase = `http://127.0.0.1:${state.port}`;
    startupState = { status: "ready" };
    bridge.connect();
  } else if (state.status === "failed") {
    startupState = { status: "failed", detail: state.detail };
  } else {
    startupState = { status: "initializing" };
  }
  for (const listener of startupListeners) listener(startupState);
});
ipcRenderer.send("arke:startup-state-ready");

function notifyStatus(status: "connecting" | "open" | "closed"): void {
  for (const l of statusListeners) l(status);
}

function normaliseBytes(raw: unknown): Uint8Array | null {
  return ArrayBuffer.isView(raw)
    ? new Uint8Array(
        (raw as ArrayBufferView).buffer,
        (raw as ArrayBufferView).byteOffset,
        (raw as ArrayBufferView).byteLength,
      )
    : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : Array.isArray(raw)
        ? Uint8Array.from(raw as number[])
        : null;
}

async function spoolBytes(name: string, bytes: Uint8Array): Promise<{ path: string } | { reason: string }> {
  const result = (await ipcRenderer
    .invoke("arke:spool", { name, bytes })
    .catch((err: unknown) => ({ reason: String(err) }))) as { path?: string; reason?: string };
  return result?.path ? { path: result.path } : { reason: result?.reason ?? "the app could not hold on to it" };
}

const bridge = {
  publications: {
    open: input => ipcRenderer.invoke("arke:publication-open", input),
    close: id => ipcRenderer.invoke("arke:publication-close", id),
    list: () => ipcRenderer.invoke("arke:publication-list"),
    start: input => ipcRenderer.invoke("arke:publication-start", input),
    retry: id => ipcRenderer.invoke("arke:publication-retry", id),
    cancel: id => ipcRenderer.invoke("arke:publication-cancel", id),
    reveal: id => ipcRenderer.invoke("arke:publication-reveal", id),
  } satisfies PublicationBridge,
  stagePerformanceAudio(input: { name: string; contentType: string; bytes: Uint8Array }): Promise<{ ok: true; spoolId: string } | { ok: false; reason: string }> {
    return ipcRenderer.invoke("arke:performance-stage", input);
  },
  discardPerformanceAudio(spoolId: string): Promise<void> { return ipcRenderer.invoke("arke:performance-discard", spoolId); },
  appVersion,
  platform: process.platform as string,
  coordinatorHttpBase: () => httpBase,
  theme: startupTheme,

  startupState: () => startupState,
  onStartupState(listener: (state: StartupState) => void): () => void {
    startupListeners.add(listener);
    listener(startupState);
    return () => startupListeners.delete(listener);
  },
  retryStartup(): void {
    ipcRenderer.send("arke:retry-startup");
  },
  openDataFolder(): void {
    ipcRenderer.send("arke:open-data-folder");
  },
  restartForSetup(): Promise<{ reason?: string }> { return ipcRenderer.invoke("arke:restart-for-setup"); },
  chooseWorkspaceFolder(): Promise<{ reason?: string }> { return ipcRenderer.invoke("arke:choose-workspace-folder"); },
  quit(): void {
    ipcRenderer.send("arke:quit");
  },
  remoteAccess(input: import("@arke-studio/contracts").RemoteAccessCommand): Promise<import("@arke-studio/contracts").RemoteAccessReply> {
    return ipcRenderer.invoke("arke:remote-access", input);
  },
  /** Your agents (SPEC-067 R-8): owner commands only; a status never carries a proof or a hash. */
  agentAccess(input: import("@arke-studio/contracts").AgentAccessCommand): Promise<import("@arke-studio/contracts").AgentAccessReply> {
    return ipcRenderer.invoke("arke:agent-access", input);
  },

  /** (Re)establish the socket to the embedded coordinator. Loopback only. */
  connect(): void {
    if (!wsUrl) {
      notifyStatus("closed");
      return;
    }
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    notifyStatus("connecting");
    socket = new WebSocket(wsUrl);
    socket.addEventListener("open", () => notifyStatus("open"));
    socket.addEventListener("close", () => {
      socket = null;
      notifyStatus("closed");
    });
    socket.addEventListener("error", () => {
      /* close follows */
    });
    socket.addEventListener("message", (e) => {
      const data = typeof e.data === "string" ? e.data : "";
      for (const l of frameListeners) l(data);
    });
  },

  send(json: string): void {
    if (socket && socket.readyState === WebSocket.OPEN) {
      const message = JSON.parse(json) as { kind?: string };
      socket.send(message.kind === "hello" ? JSON.stringify({ ...message, token: sessionToken }) : json);
    }
  },

  subscribe(onFrame: FrameListener, onStatus: StatusListener): void {
    frameListeners.add(onFrame);
    statusListeners.add(onStatus);
    // Startup IPC may connect before the renderer bundle subscribes (especially on reload).
    if (socket?.readyState === WebSocket.OPEN) onStatus("open");
    else if (socket?.readyState === WebSocket.CONNECTING) onStatus("connecting");
  },

  onActivateActivity(listener: () => void): () => void {
    const activate = () => listener();
    ipcRenderer.on("arke:activate-activity", activate);
    ipcRenderer.send("arke:activity-activation-ready");
    return () => ipcRenderer.removeListener("arke:activate-activity", activate);
  },

  /**
   * A notification about one conversation was clicked: a paired agent's card waits on its thread
   * (SPEC-067 R-26). Two ids and nothing else cross, and the page decides what showing it means.
   */
  onOpenConversation(listener: (target: { worldId: string; conversationId: string }) => void): () => void {
    const open = (_event: Electron.IpcRendererEvent, target: { worldId?: unknown; conversationId?: unknown } | undefined) => {
      if (typeof target?.worldId === "string" && typeof target.conversationId === "string") listener({ worldId: target.worldId, conversationId: target.conversationId });
    };
    ipcRenderer.on("arke:open-conversation", open);
    return () => ipcRenderer.removeListener("arke:open-conversation", open);
  },

  /** A paired agent asked for a Settings page to be shown (SPEC-067 R-36). One page name crosses, and the page decides what showing it means. */
  onOpenSettings(listener: (page: string) => void): () => void {
    const open = (_event: Electron.IpcRendererEvent, page: unknown) => { if (typeof page === "string") listener(page); };
    ipcRenderer.on("arke:open-settings", open);
    return () => ipcRenderer.removeListener("arke:open-settings", open);
  },

  setHostTheme(preference: ThemePreference): void {
    ipcRenderer.send("arke:set-host-theme", preference);
  },

  /**
   * The launch screen is the dark plate in every theme, so it asks the host for the dark
   * caption buttons while it is up. Light symbols on a light overlay would vanish into the sky.
   */
  chromeOverPlate(over: boolean): void {
    ipcRenderer.send("arke:chrome-over-plate", over);
  },

  onThemeChange(
    listener: (theme: { preference: ThemePreference; resolved: ResolvedTheme }) => void,
  ): () => void {
    const changed = (
      _event: Electron.IpcRendererEvent,
      theme: { preference: ThemePreference; resolved: ResolvedTheme },
    ) => listener(theme);
    ipcRenderer.on("arke:theme-changed", changed);
    return () => ipcRenderer.removeListener("arke:theme-changed", changed);
  },

  themeReady(): void {
    ipcRenderer.send("arke:theme-ready");
  },

  /**
   * Files dropped on, or pasted into, the composer.
   *
   * The window legitimately holds the File objects — the drop event handed them over — but not
   * where they live. Resolving that happens here and the path goes straight out on the socket
   * as a file-artifact frame, so the renderer still never sees one (SPEC-001 R-9). Anything
   * with no file behind it (a clipboard screenshot, a drag out of a web page) comes back by
   * index, for the caller to offer again as bytes.
   */
  attachDropped(target: AttachTarget, files: readonly unknown[]): { filed: number; unresolved: number[] } {
    const unresolved: number[] = [];
    let filed = 0;
    files.forEach((file, index) => {
      let sourcePath = "";
      try {
        sourcePath = webUtils.getPathForFile(file as File);
      } catch {
        sourcePath = "";
      }
      if (!sourcePath) {
        unresolved.push(index);
        return;
      }
      bridge.send(JSON.stringify({ ...target, sourcePath }));
      filed += 1;
    });
    return { filed, unresolved };
  },

  importDroppedMedia(
    target: Omit<Extract<import("@arke-studio/contracts").ClientMessage, { kind: "upload-artifacts" }>, "sourcePaths" | "kind">,
    files: readonly unknown[],
  ): { submitted: boolean; unresolved: number[] } {
    const sourcePaths: Array<string | null> = [], unresolved: number[] = [];
    files.forEach((file, index) => {
      try {
        const path = webUtils.getPathForFile(file as File);
        sourcePaths.push(path || null);
        if (!path) unresolved.push(index);
      } catch { sourcePaths.push(null); unresolved.push(index); }
    });
    if (!sourcePaths.length || sourcePaths.length > 16 || socket?.readyState !== WebSocket.OPEN) return { submitted: false, unresolved };
    bridge.send(JSON.stringify({ ...target, kind: "upload-artifacts", sourcePaths }));
    return { submitted: true, unresolved };
  },

  /** Bytes with no file behind them: the host spools them, then they file like anything else. */
  async attachBytes(
    target: AttachTarget,
    name: string,
    bytes: Uint8Array,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    // Crossing the context bridge can hand this over as a view, a buffer or a plain array
    // depending on the shape it went in as. Normalise rather than trust — a wrong guess here
    // writes a zero-byte file and the attachment fails silently, which is the worst outcome.
    const view = normaliseBytes(bytes);
    if (!view) return { ok: false, reason: "the app could not read what was pasted" };
    // send() drops a frame on a closed socket without a word; a playblast that took the shot's
    // length to record must not be reported filed when nothing carried it.
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return { ok: false, reason: "not connected to the app — try again in a moment" };
    }
    const result = await spoolBytes(name, view);
    if (!("path" in result)) return { ok: false, reason: result.reason };
    bridge.send(JSON.stringify({ ...target, sourcePath: result.path }));
    return { ok: true };
  },

  async startStageExport(spec: { width: number; height: number; frameRate: number; frameCount: number }) {
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return { ok: false, reason: "not connected to the app — try again in a moment" };
    }
    return await ipcRenderer.invoke("arke:stage-export-start", spec) as
      | { ok: true; jobId: string }
      | { ok: false; reason: string };
  },

  async writeStageExportFrame(jobId: string, index: number, bytes: Uint8Array) {
    const view = normaliseBytes(bytes);
    if (!view) return { ok: false, reason: "the app could not read the Stage frame" };
    return await ipcRenderer.invoke("arke:stage-export-frame", { jobId, index, bytes: view }) as
      | { ok: true }
      | { ok: false; reason: string };
  },

  async finishStageExport(
    target: Extract<AttachTarget, { kind: "stage-playblast" | "stage-animatic" | "conversation-action-stage-playblast-complete" }>,
    jobId: string,
    openingFrame: Uint8Array,
    referenceFrames: Array<import("@arke-studio/contracts").StageReferenceFrame & { bytes: Uint8Array }>,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const frame = normaliseBytes(openingFrame);
    if (!frame) return { ok: false, reason: "the app could not read the Stage opening frame" };
    const videoResult = await ipcRenderer.invoke("arke:stage-export-finish", jobId) as
      | { ok: true; path: string }
      | { ok: false; reason: string };
    if (!videoResult.ok) return videoResult;
    const frameResult = await spoolBytes("opening-frame.png", frame);
    if (!("path" in frameResult)) return { ok: false, reason: frameResult.reason };
    const frames = [];
    for (const [index, reference] of referenceFrames.entries()) {
      const bytes = normaliseBytes(reference.bytes);
      if (!bytes) return { ok: false, reason: "the app could not read a Stage reference frame" };
      const result = await spoolBytes(`stage-reference-${index}.png`, bytes);
      if (!("path" in result)) return { ok: false, reason: result.reason };
      frames.push({ kind: reference.kind, at: reference.at, sourcePath: result.path });
    }
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return { ok: false, reason: "not connected to the app — try again in a moment" };
    }
    try {
      socket.send(JSON.stringify({
        ...target,
        referenceFrames: frames,
        sourcePath: videoResult.path,
        openingFrameSourcePath: frameResult.path,
      }));
    } catch {
      return { ok: false, reason: "the Stage export could not be handed to the app" };
    }
    return { ok: true };
  },

  async cancelStageExport(jobId: string): Promise<void> {
    await ipcRenderer.invoke("arke:stage-export-cancel", jobId);
  },

  /**
   * Save a world image somewhere of the person's choosing (issue 478).
   *
   * Only the identity the renderer already had crosses — world slug and world-relative path —
   * and the host resolves that pair itself against the same confined lookup the media server
   * uses. No filesystem path travels in either direction (SPEC-001 R-9); the answer is whether
   * it saved, whether the dialog was closed, or why not.
   */
  async revealMedia(worldSlug: string, path: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const result = await ipcRenderer.invoke("arke:reveal-media", { worldSlug, path }).catch(() => null);
    return result?.ok === true ? { ok: true } : { ok: false, reason: "That export is unavailable." };
  },
  async locateStoryPublication(editionId: string, file: string) {
    const result = await ipcRenderer.invoke("arke:locate-story-publication", { editionId, file }).catch(() => null);
    return result?.ok === true ? { ok: true as const } : result?.cancelled ? { ok: false as const, cancelled: true } : { ok: false as const, reason: "The file does not match this edition or could not be restored." };
  },
  async saveStoryPublication(editionId: string, file: string) {
    const result = await ipcRenderer.invoke("arke:save-story-publication", { editionId, file }).catch(() => null);
    return result?.ok === true ? { ok: true as const } : result?.cancelled ? { ok: false as const, cancelled: true } : { ok: false as const, reason: "The edition file could not be saved." };
  },
  async saveMedia(
    worldSlug: string,
    path: string,
    name: string,
  ): Promise<
    { ok: true } | { ok: false; cancelled: true } | { ok: false; cancelled?: false; reason: string }
  > {
    const result = (await ipcRenderer
      .invoke("arke:save-media", { worldSlug, path, name })
      .catch(() => ({ ok: false, reason: "the app could not save that image" }))) as
      | { ok: true }
      | { ok: false; cancelled?: boolean; reason?: string };
    if (result?.ok === true) return { ok: true };
    if (result?.cancelled === true) return { ok: false, cancelled: true };
    return { ok: false, reason: result?.reason ?? "the app could not save that image" };
  },

  /**
   * Put a picture on the system clipboard.
   *
   * The host does this rather than the renderer because Chromium's async clipboard asks the
   * permission layer first, and this app answers no to every permission but the microphone.
   * What crosses is PNG bytes the renderer read back from a URL it was already displaying — no
   * filesystem path in either direction (SPEC-001 R-9).
   */
  async copyImage(bytes: Uint8Array): Promise<{ ok: true } | { ok: false; reason: string }> {
    const result = (await ipcRenderer
      .invoke("arke:copy-image", { bytes })
      .catch(() => ({ ok: false, reason: "the app could not copy that image" }))) as
      | { ok: true }
      | { ok: false; reason?: string };
    if (result?.ok === true) return { ok: true };
    return { ok: false, reason: result?.reason ?? "the app could not copy that image" };
  },
};

export type ArkeBridge = typeof bridge;

/**
 * The approval window's own channel (SPEC-067 R-26; design turn 290). Only the window made with
 * this argument is given it, and main answers it only from that window: which cards wait comes in,
 * and the page's height, Decide later and Open in Arke go out. A decision does not cross here. It
 * is the coordinator command a card on its thread sends.
 */
const agentApproval = process.argv.includes("--arke-agent-approval") ? {
  onCards(listener: (cards: import("@arke-studio/contracts").AgentApprovalCard[], maxHeight: number) => void): () => void {
    const cards = (_event: Electron.IpcRendererEvent, sent: { cards?: unknown; maxHeight?: unknown } | undefined) => {
      if (Array.isArray(sent?.cards) && typeof sent.maxHeight === "number") listener(sent.cards as import("@arke-studio/contracts").AgentApprovalCard[], sent.maxHeight);
    };
    ipcRenderer.on("arke:agent-approval-cards", cards);
    ipcRenderer.send("arke:agent-approval", { kind: "ready" });
    return () => ipcRenderer.removeListener("arke:agent-approval-cards", cards);
  },
  resize(height: number): void { ipcRenderer.send("arke:agent-approval", { kind: "resize", height }); },
  later(): void { ipcRenderer.send("arke:agent-approval", { kind: "later" }); },
  openInArke(cardId: string): void { ipcRenderer.send("arke:agent-approval", { kind: "open", cardId }); },
} : null;

contextBridge.exposeInMainWorld("arke", agentApproval ? { ...bridge, agentApproval } : bridge);