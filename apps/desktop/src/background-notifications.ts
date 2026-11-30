import type { BackgroundNotificationPreference, ClientState, DomainEvent, Job } from "@arke-studio/contracts";

export interface NotificationHandle {
  onClick(listener: () => void): void;
  show(): void;
}

export interface NotificationWindow {
  isFocused(): boolean;
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  activateActivity(): void;
}

export interface BackgroundNotificationDeps {
  supported(): boolean;
  packaged: boolean;
  platform: string;
  window(): NotificationWindow | null;
  create(input: { title: string; body: string; silent: boolean }): NotificationHandle;
}

function targetLabel(job: Job): string {
  switch (job.target.kind) {
    case "character-sheet": {
      const characterName = job.params["characterName"];
      return typeof characterName === "string" ? `Character sheet for ${characterName}` : "Character sheet";
    }
    case "character-look":
      return "Character look";
    case "main-photo-candidate":
      return "Character portrait";
    case "shot":
      return "Shot";
    case "scene-pass":
      return "Scene";
    case "voice-line":
      return "Voice line";
    default:
      return "Generation";
  }
}

export class BackgroundNotificationController {
  private armed = false;
  private stopped = false;
  private preference: BackgroundNotificationPreference = "issues-only";
  private readonly jobs = new Map<string, Job>();
  private readonly consumed = new Set<string>();
  private readonly paused = new Set<string>();
  private recoveryOptIn = false;
  private recoveryMuted = false;
  private readonly recoveryConsumed = new Set<string>();

  constructor(private readonly deps: BackgroundNotificationDeps) {}

  arm(state: ClientState): void {
    this.preference = state.app.backgroundNotifications;
    this.recoveryOptIn = state.app.recoveryHistory?.audit === "available" && state.app.recoveryHistory.preferences.desktopOptIn;
    this.recoveryMuted = state.app.recoveryHistory?.preferences.transientMuted ?? false;
    for (const job of state.app.jobs) this.jobs.set(job.id, job);
    for (const queue of state.app.queues) if (queue.paused) this.paused.add(queue.provider);
    this.armed = true;
  }

  stop(): void {
    this.stopped = true;
  }

  observe(event: DomainEvent): void {
    if (event.type === "background-notifications.changed") {
      this.preference = event.preference;
      return;
    }
    if (!this.armed || this.stopped) return;
    if (event.type === "recovery.history") {
      this.recoveryOptIn = event.history.audit === "available" && event.history.preferences.desktopOptIn;
      this.recoveryMuted = event.history.preferences.transientMuted;
      return;
    }
    if (event.type === "recovery.notice") {
      const key = `${event.notice.incidentId}:${event.notice.at}:${event.notice.reason}`;
      if (this.recoveryConsumed.has(key)) return;
      this.recoveryConsumed.add(key);
      if (this.recoveryConsumed.size > 256) this.recoveryConsumed.delete(this.recoveryConsumed.values().next().value!);
      if (!this.recoveryOptIn || this.recoveryMuted) return;
      // Only generic operational copy reaches the lock screen. Clicking opens Activity;
      // neither a notification nor its deduplication token authorizes a repair.
      this.notify("issues", key, event.notice.reason === "recovered"
        ? { title: "Arke Studio capability restored", body: "A local capability is available again. Open Activity to check held work." }
        : { title: "Arke Studio needs attention", body: "A local service or storage condition needs attention. Open Activity for details." }, false);
      return;
    }
    if (event.type === "job.ready") {
      this.jobs.set(event.job.id, event.job);
      this.notify("results", `job:${event.job.id}:ready`, {
        title: "Generation ready",
        body: `${targetLabel(event.job)} is ready in Arke Studio.`,
      });
      return;
    }
    if (event.type === "queue.status") {
      if (!event.queue.paused) {
        this.paused.delete(event.queue.provider);
        this.consumed.delete(`queue:${event.queue.provider}:paused`);
        return;
      }
      if (event.queue.pauseKind === "offline") return;
      if (this.paused.has(event.queue.provider)) return;
      this.paused.add(event.queue.provider);
      this.notify("issues", `queue:${event.queue.provider}:paused`, {
        title: "Provider needs attention",
        body: "A provider is paused. Open Activity to continue.",
      });
      return;
    }
    if (event.type !== "job.updated") return;
    const previous = this.jobs.get(event.job.id);
    this.jobs.set(event.job.id, event.job);
    if (event.job.status !== "needs-reconciliation") {
      this.consumed.delete(`job:${event.job.id}:needs-reconciliation`);
    }
    if (event.job.finalization?.status !== "failed") {
      this.consumed.delete(`job:${event.job.id}:finalization-failed`);
    }
    if (event.job.status === "needs-reconciliation" && previous?.status !== "needs-reconciliation") {
      this.notify("issues", `job:${event.job.id}:needs-reconciliation`, {
        title: "Generation needs your answer",
        body: "A submission outcome is unknown. Open Activity to decide safely.",
      });
    } else if (event.job.status === "failed" && previous?.status !== "failed") {
      this.notify("issues", `job:${event.job.id}:failed`, {
        title: "Generation failed",
        body: "A generation needs attention. Open Activity for details.",
      });
    } else if (event.job.finalization?.status === "failed" && previous?.finalization?.status !== "failed") {
      this.notify("issues", `job:${event.job.id}:finalization-failed`, {
        title: "Result needs attention",
        body: "A generated result could not be prepared. Open Activity to continue.",
      });
    }
  }

  /** The person's setting as it stands, for a notice whose rules live elsewhere (agent-attention.ts). */
  preferenceNow(): BackgroundNotificationPreference {
    return this.preference;
  }

  /**
   * A notice that is no job's or queue's: a paired agent's card waiting in the Studio (SPEC-067
   * R-26). Its caller decided it is due, and how often. What stays here is what every notice
   * shares: a packaged Windows build, a window that is not in front, a Studio that is not shutting
   * down, and a click that brings the window back before it opens anything. The click then opens
   * what the caller names, not Activity.
   */
  present(copy: { title: string; body: string }, open: () => void): void {
    if (this.stopped || this.preference === "off") return;
    this.show(copy, () => open());
  }

  private notify(kind: "results" | "issues", key: string, copy: { title: string; body: string }, remember = true): void {
    if (remember) {
      if (this.consumed.has(key)) return;
      this.consumed.add(key);
    }
    if (
      this.preference === "off" ||
      (kind === "results" && this.preference !== "background-results-and-issues")
    )
      return;
    this.show(copy, window => window.activateActivity());
  }

  private show(copy: { title: string; body: string }, open: (window: NotificationWindow) => void): void {
    if (!this.deps.packaged || this.deps.platform !== "win32" || !this.deps.supported()) return;
    const window = this.deps.window();
    if (!window || window.isDestroyed() || window.isFocused()) return;
    const notification = this.deps.create({ ...copy, silent: true });
    notification.onClick(() => {
      if (this.stopped || window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      if (!window.isVisible()) window.show();
      window.focus();
      open(window);
    });
    notification.show();
  }
}
