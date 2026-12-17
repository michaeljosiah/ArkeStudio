import { createServer } from "node:net";
import type { AceMusicRuntimeStatus } from "@arke-studio/contracts";
import type { ChildSupervisor } from "../supervisor.js";
import type { LocalGpu } from "./gpu.js";

type Worker = Pick<ChildSupervisor, "status" | "start" | "quiesce" | "stopAndConfirm"> & {
  on(event: "status", listener: () => void): void;
  off(event: "status", listener: () => void): void;
};
interface AceMusicDeps {
  load(): Promise<string | null>;
  select(): Promise<string | null>;
  save(root: string | null): Promise<void>;
  verify(root: string): Promise<void>;
  create(root: string, port: number): { worker: Worker; unregister(): void };
  portFree?: (port: number) => Promise<boolean>;
  idleMs?: number;
}

// Never adopt a listener by URL. Only the child we launched can be stopped.
// The client separately checks ACE's identity and readiness before sending a brief.
function portFree(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => error.code === "EADDRINUSE" ? resolve(false) : reject(error));
    probe.listen({ host: "127.0.0.1", port, exclusive: true }, () => probe.close(() => resolve(true)));
  });
}

export class AceMusicService {
  private root: string | null = null;
  private current: AceMusicRuntimeStatus = { state: "idle", configured: false };
  private readonly listeners = new Set<() => void>();
  private readonly closing = new AbortController();
  private child: { worker: Worker; unregister(): void; port: number } | null = null;
  private stopping: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private configuring = false;
  private active = false;

  constructor(private readonly deps: AceMusicDeps) {}

  status(): AceMusicRuntimeStatus { return this.current; }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }

  private publish(state: AceMusicRuntimeStatus["state"], detail?: string, port = this.child?.port) {
    this.current = { state, configured: this.root !== null, ...(port ? { port } : {}), ...(detail ? { detail } : {}) };
    for (const listener of this.listeners) {
      try { listener(); } catch { /* Rendering a status cannot interrupt process cleanup. */ }
    }
  }

  async initialize() {
    try {
      const root = await this.deps.load();
      if (root) await this.deps.verify(root);
      this.root = root;
      this.publish("idle");
    } catch {
      this.publish("failed", "Check the ACE Music installation folder, runtime and INT8 weights.");
    }
  }

  async configure(action: "choose" | "disconnect" | "release") {
    if (this.closing.signal.aborted || this.configuring) return;
    if (this.active) throw new Error("Finish or cancel the current score before changing ACE Music.");
    this.configuring = true;
    try {
      await this.stop();
      if (action === "release") return;
      const root = action === "choose" ? await this.deps.select() : null;
      if (action === "choose" && !root) return;
      if (root) await this.deps.verify(root);
      this.closing.signal.throwIfAborted();
      await this.deps.save(root);
      this.root = root;
      this.publish("idle");
    } catch {
      if (!this.child) this.publish("failed", "Choose a complete ACE Music v0.1.2 installation with the staged INT8 model.");
    } finally { this.configuring = false; }
  }

  /** Called under the shared GPU reservation, while the job is still cancellable as queued. */
  async acquire(gpu: LocalGpu, port: unknown, signal: AbortSignal, waiting: (reason: string | null) => void) {
    if (typeof port !== "number" || !Number.isInteger(port) || port < 23765 || port > 23784) throw new Error("Invalid ACE Music port.");
    const lifetime = AbortSignal.any([signal, this.closing.signal]);
    const release = await gpu.acquire("ACE Music", lifetime, waiting);
    try {
      if (this.configuring) throw new Error("Finish choosing the ACE Music installation before generating.");
      this.active = true;
      clearTimeout(this.timer);
      if (this.stopping) await this.stopping;
      lifetime.throwIfAborted();
      if (this.child && (this.child.port !== port || this.child.worker.status !== "healthy" || this.current.state !== "ready")) await this.stop();
      if (!this.child) await this.prepare(port, lifetime, waiting);
      lifetime.throwIfAborted();
      waiting(null);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.active = false;
        // Keep a warm worker across adjacent takes. Another GPU owner bypasses
        // the grace period and waits for confirmed native exit in stop().
        if (this.child && !this.closing.signal.aborted) {
          this.timer = setTimeout(() => { void this.stop().catch(() => {}); }, this.deps.idleMs ?? 3000);
          this.timer.unref?.();
        } else if (this.current.state === "external") this.publish("idle");
        release();
      };
    } catch (error) {
      this.active = false;
      try { await this.stop(); } finally { release(); }
      if (!lifetime.aborted) this.publish("failed", error instanceof Error ? error.message : "Could not start ACE Music.");
      throw error;
    }
  }

  private async prepare(port: number, signal: AbortSignal, waiting: (reason: string | null) => void) {
    if (!this.root || !(await (this.deps.portFree ?? portFree)(port))) {
      this.publish("external", undefined, port);
      return;
    }
    signal.throwIfAborted();
    try { await this.deps.verify(this.root); }
    catch { throw new Error("Check the ACE Music installation and weights in Studio settings."); }
    signal.throwIfAborted();
    const child = { ...this.deps.create(this.root, port), port };
    this.child = child;
    const abort = () => child.worker.quiesce();
    signal.addEventListener("abort", abort, { once: true });
    this.publish("starting");
    waiting("Loading ACE Music on the graphics card. This can take several minutes.");
    try {
      await child.worker.start();
      signal.throwIfAborted();
      if (child.worker.status !== "healthy") throw new Error("ACE Music failed to start. Check the engine log and available GPU memory.");
      child.worker.on("status", this.observeExit);
      this.publish("ready");
    } finally { signal.removeEventListener("abort", abort); }
  }

  private readonly observeExit = () => {
    if (this.child && this.child.worker.status === "failed") this.publish("failed", "The ACE Music worker exited. Check its engine log.");
  };

  failed(port: number): boolean {
    return this.child?.port === port && this.current.state === "failed";
  }

  /** Concurrent idle, GPU handover and shutdown paths must join the same native stop. */
  stop(): Promise<void> {
    clearTimeout(this.timer);
    if (this.stopping) return this.stopping;
    const child = this.child;
    if (!child) return Promise.resolve();
    child.worker.off("status", this.observeExit);
    this.publish("stopping");
    this.stopping = child.worker.stopAndConfirm().then(() => {
      child.unregister();
      this.child = null;
      this.publish("idle");
    }, () => {
      const reason = "ACE Music has not confirmed GPU release. Retry release before starting another local model.";
      this.publish("failed", reason);
      throw new Error(reason);
    }).finally(() => { this.stopping = null; });
    return this.stopping;
  }

  beginShutdown() { this.closing.abort(); clearTimeout(this.timer); }
  async dispose() { this.beginShutdown(); await this.stop(); }
}
