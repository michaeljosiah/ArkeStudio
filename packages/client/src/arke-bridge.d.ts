/** The typed preload bridge (SPEC-001 R-9). Mirrors apps/desktop/src/preload.ts. */
export interface ArkeBridge {
  remoteAccess?(input: import("@arke-studio/contracts").RemoteAccessCommand): Promise<import("@arke-studio/contracts").RemoteAccessReply>;
  /** Owner controls for the person's own agents (SPEC-067 R-8), over private IPC only (R-35). */
  agentAccess?(input: import("@arke-studio/contracts").AgentAccessCommand): Promise<import("@arke-studio/contracts").AgentAccessReply>;
  publications?: import("@arke-studio/contracts").PublicationBridge;
  stagePerformanceAudio?(input: { name: string; contentType: string; bytes: Uint8Array }): Promise<{ ok: true; spoolId: string } | { ok: false; reason: string }>;
  discardPerformanceAudio?(spoolId: string): Promise<void>;
  appVersion: string;
  platform: string;
  coordinatorHttpBase?(): string | null;
  theme?: { preference: ThemePreference; resolved: ResolvedTheme };
  startupState?(): StartupState;
  onStartupState?(listener: (state: StartupState) => void): () => void;
  retryStartup?(): void;
  openDataFolder?(): void;
  restartForSetup?(): Promise<{ reason?: string }>;
  chooseWorkspaceFolder?(): Promise<{ reason?: string }>;
  quit?(): void;
  connect(): void;
  send(json: string): void;
  subscribe(
    onFrame: (frameJson: string) => void,
    onStatus: (status: "connecting" | "open" | "closed" | "auth-refused") => void,
  ): void;
  onActivateActivity?(listener: () => void): () => void;
  /** A notification about one conversation was clicked (a paired agent's waiting card, SPEC-067 R-26). */
  onOpenConversation?(listener: (target: { worldId: string; conversationId: string }) => void): () => void;
  /** A paired agent asked for a Settings page to be shown (SPEC-067 R-36). */
  onOpenSettings?(listener: (page: string) => void): () => void;
  /** Present only in the approval window (SPEC-067 R-26; design turn 290): which cards wait, and the window's own presses. */
  agentApproval?: import("./screens/agent-approval.js").AgentApprovalBridge;
  setHostTheme?(preference: ThemePreference): void;
  onThemeChange?(
    listener: (theme: { preference: ThemePreference; resolved: ResolvedTheme }) => void,
  ): () => void;
  themeReady?(): void;
  /**
   * Hold the dark caption buttons while the launch screen's plate is up, whatever the
   * appearance preference. Optional: a browser session has no host chrome to repaint.
   */
  chromeOverPlate?(over: boolean): void;
  /**
   * Desktop only, and optional for that reason: a browser session has no host to resolve a
   * dropped file's path, so the composer simply does not offer the affordance there.
   */
  attachDropped?(target: AttachTarget, files: readonly File[]): { filed: number; unresolved: number[] };
  importDroppedMedia?(
    target: Omit<Extract<import("@arke-studio/contracts").ClientMessage, { kind: "upload-artifacts" }>, "sourcePaths" | "kind">,
    files: readonly File[],
  ): { submitted: boolean; unresolved: number[] };
  attachBytes?(
    target: AttachTarget,
    name: string,
    bytes: Uint8Array,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  startStageExport?(spec: {
    width: number;
    height: number;
    frameRate: number;
    frameCount: number;
  }): Promise<{ ok: true; jobId: string } | { ok: false; reason: string }>;
  writeStageExportFrame?(
    jobId: string,
    index: number,
    bytes: Uint8Array,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  finishStageExport?(
    target: Extract<AttachTarget, { kind: "stage-playblast" | "stage-animatic" | "conversation-action-stage-playblast-complete" }>,
    jobId: string,
    openingFrame: Uint8Array,
    referenceFrames: Array<import("@arke-studio/contracts").StageReferenceFrame & { bytes: Uint8Array }>,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  cancelStageExport?(jobId: string): Promise<void>;
  /**
   * Save a world image somewhere of the person's choosing (issue 478). Desktop only, and
   * optional for that reason: a browser session has no native save dialog, and the download
   * manager does this job instead.
   *
   * The renderer names the picture the same way it displayed it — world slug and world-relative
   * path — and the host resolves that pair through the very same confined lookup the media
   * server uses. No filesystem path crosses in either direction (SPEC-001 R-9).
   */
  /** Reveal a completed export through the host's confined world lookup (SPEC-051 R-59). */
  revealMedia?(worldSlug: string, path: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  locateStoryPublication?(editionId: string, file: string): Promise<{ ok: true } | { ok: false; cancelled?: boolean; reason?: string }>;
  saveStoryPublication?(editionId: string, file: string): Promise<{ ok: true } | { ok: false; cancelled?: boolean; reason?: string }>;
  saveMedia?(
    worldSlug: string,
    path: string,
    name: string,
  ): Promise<{ ok: true } | { ok: false; cancelled: true } | { ok: false; cancelled?: false; reason: string }>;
  /**
   * Put a picture on the system clipboard. Desktop only, and optional for that reason: the
   * browser build writes it itself through the async clipboard, which the host's permission
   * handler refuses in the app.
   *
   * PNG bytes the renderer already read back from a URL it was displaying, so nothing crosses
   * that was not already on screen and no filesystem path is involved (SPEC-001 R-9).
   */
  copyImage?(bytes: Uint8Array): Promise<{ ok: true } | { ok: false; reason: string }>;
}

export type ThemePreference = import("@arke-studio/contracts").ThemePreference;
export type ResolvedTheme = "light" | "dark";
export type StartupState =
  { status: "initializing" } | { status: "ready" } | { status: "failed"; detail: string };

/**
 * Where an attachment is going: a world to file into, a genesis conversation that does not have
 * one yet, or one World Chat conversation, which keeps it privately rather than filing it.
 *
 * Each member is also the frame it becomes — the host appends the resolved `sourcePath` and sends
 * the object as-is — so a new destination is a new member here and a matching `ClientMessage`.
 */
export type AttachTarget =
  /** `production` is SPEC-020 ownership; `null` is the world stated out loud. Mirrors preload.ts. */
  | { kind: "file-artifact"; worldId: string; production?: string | null }
  | { kind: "genesis-attach"; genesisId: string }
  | { kind: "world-chat-attach"; worldId: string; conversationId: string }
  /** A picture dropped on a main photo or character sheet (issue 3146). Mirrors preload.ts. */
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

declare global {
  interface Window {
    arke?: ArkeBridge;
  }
}

export {};
