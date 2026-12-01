import { BrowserWindow } from "electron";
import { AGENT_APPROVAL_WIDTH } from "@arke-studio/contracts";
import type { ApprovalSurface } from "./agent-approval.js";

/**
 * The approval window's Electron half (SPEC-067 R-26; design turn 290, rule 2): frameless, 420 px
 * wide, above other windows, with no taskbar button, and shown without being activated, so the
 * keyboard stays where the person is typing until they click in it.
 *
 * It loads the client itself, with the Studio's own preload, and one argument that makes the page
 * mount the approval window and nothing else. That is what lets it draw the card with the card's
 * own component and read prices, models and sheet names from the same state the Studio's window
 * has. It is a second session on the coordinator, and it never opens a conversation: the open
 * conversation is one slot shared by every session, and opening the agent's thread from here
 * would turn the page in the Studio's window.
 */

export const AGENT_APPROVAL_ARGUMENT = "--arke-agent-approval";

export interface ApprovalWindowOptions {
  preload: string;
  /** The client: a dev server's address, or the built page's file. */
  page: { url: string } | { file: string };
  appVersion: string;
  backgroundColor: string;
  icon?: string;
  closed(): void;
  trace(event: string, detail?: Record<string, unknown>): void;
}

export function openApprovalWindow(options: ApprovalWindowOptions): { window: BrowserWindow; surface: ApprovalSurface } {
  const window = new BrowserWindow({
    width: AGENT_APPROVAL_WIDTH,
    height: 200,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: options.backgroundColor,
    ...(options.icon ? { icon: options.icon } : {}),
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: [`--arke-app-version=${options.appVersion}`, AGENT_APPROVAL_ARGUMENT],
    },
  });
  // The page is the client and stays the client: no navigation, and nothing opens from it.
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame) return;
    options.trace("agent-approval.did-fail-load", { errorCode, errorDescription });
    if (!window.isDestroyed()) window.close();
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    options.trace("agent-approval.render-process-gone", { reason: details.reason });
    if (!window.isDestroyed()) window.close();
  });
  window.on("closed", options.closed);
  void ("url" in options.page ? window.loadURL(options.page.url) : window.loadFile(options.page.file)).catch(() => { /* did-fail-load closes it. */ });

  const surface: ApprovalSurface = {
    place(bounds) {
      if (window.isDestroyed()) return;
      window.setBounds(bounds);
      if (!window.isVisible()) {
        window.showInactive();
        // Set again once showing: a window made hidden can come up under a full-screen one.
        window.setAlwaysOnTop(true);
      }
    },
    send(cards, maxHeight) {
      if (!window.isDestroyed()) window.webContents.send("arke:agent-approval-cards", { cards, maxHeight });
    },
    close() {
      if (!window.isDestroyed()) window.close();
    },
  };
  return { window, surface };
}
