import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  AgentAccessCommandSchema, AgentListenerDiscoverySchema, RemotePairingDurationSchema, type AgentAccessReply, type AgentAccessStatus,
  type AgentListenerDiscovery,
} from "@arke-studio/contracts";
import { AgentClients, AgentListener, agentAttentionRoute, agentDecideRoute, agentMcpRoute, writeRemotePrivate, type AgentThreadReads } from "@arke-studio/coordinator";
import { pidAlive } from "./agent-home.js";

const Config = z.object({ pairingDuration: RemotePairingDurationSchema.default(90) });
type Settings = z.infer<typeof Config>;

/** How often a running Studio looks at the discovery file to see that it can still be found (issue 3665). */
export const DISCOVERY_CHECK_MS = 15_000;
/** For how many of those looks a Studio that has just started takes the file back from a live one. */
const DISCOVERY_SETTLE_CHECKS = 3;

/**
 * Your agents, on the desktop side (SPEC-067 R-1 – R-8, R-45). Desktop main owns the agent listener
 * beside the remote-device gateway, as it owns that gateway: the coordinator is the one already
 * running, never a second writer over the app root (R-1). Owner commands arrive only over private
 * IPC from the window, never from the listener (R-35: pairing is never an agent's). So does the
 * person's switch to approve an agent's cards without asking (R-25b), which is kept on that
 * agent's pairing record and read by the coordinator through `approvesWithoutAsking`.
 *
 * Unlike remote access there is no switch: the listener is loopback only, holds no credential an
 * agent did not earn by an approval here, and an agent that cannot find it is told to start the
 * Studio. A listener that fails to start is a reason on the page, never a failed launch.
 *
 * The discovery file is one file for every Studio of a channel, whatever its `--user-data-dir`,
 * because its place comes from the channel and the user's application data folder alone
 * (agent-home.ts). So two Studios can be up over it at once: a packaged test instance beside the
 * person's own. Each writes it at start, and the one started last holds it. What each must not do
 * is take the other's away (issue 3665): the test instance closed, removed the file without
 * reading it, and `arke` told an agent in the middle of a job that the person's Studio, still up
 * with their world open, was not running. So a Studio removes only a file that still names it,
 * and one that is running puts its own entry back when the file is gone or names a process that
 * no longer exists, which is also what a crash leaves behind.
 *
 * Nothing serialises two Studios' writes, so putting an entry back can land a moment after another
 * Studio has started and published its own (Codex on PR 3667): the older one would then hold the
 * file, and the newer one, finding a live process named, would leave it. So for its first few
 * looks a Studio takes the file back from a live one too. Only something written after it started
 * can have displaced it then, and of two that both do this the one started later does it last.
 */
export class DesktopAgentAccess {
  private config: Settings = { pairingDuration: 90 };
  private clients: AgentClients;
  private listener: AgentListener | null = null;
  private reason: string | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private closing = false;
  private loaded = false;
  private readonly settingsPath: string;
  /** What this Studio wrote to the discovery file, and the timer that sees it is still findable. */
  private discovery: AgentListenerDiscovery | null = null;
  private keeper: NodeJS.Timeout | null = null;
  /** Until when this Studio, just started, still takes the file back from a live one (see the note at the top). */
  private settlingUntil = 0;

  constructor(private readonly options: {
    root: string; discoveryPath: string; studioVersion: string; pid?: number; writeClipboard?: (text: string) => void;
    /** How often the discovery file is looked at, for how long after starting a live Studio's entry is replaced, and whether a pid it names is alive: tests pass their own. */
    discoveryCheckMs?: number; discoverySettleMs?: number; alive?: (pid: number) => boolean;
    trace?: (kind: string, detail?: Record<string, unknown>) => void;
    /** The command this channel installs (`arke-dev` for the development build); the page shows and copies its lines with it. */
    command?: string;
    disabledReason?: string;
    /** World Chat's reads for paired clients (SPEC-067), from whichever coordinator is running now. */
    reads?: () => AgentThreadReads | null;
  }) {
    this.settingsPath = join(options.root, "agents", "settings.json");
    this.clients = new AgentClients(join(options.root, "agents", "clients.json"));
  }

  initialize(): Promise<void> {
    const work = this.tail.then(async () => {
      if (this.closing) return;
      if (this.options.disabledReason) { this.reason = this.options.disabledReason; return; }
      try {
        try { this.config = Config.parse(JSON.parse(await readFile(this.settingsPath, "utf8"))); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
        await this.clients.load();
        this.loaded = true;
      } catch {
        this.reason = "Your agents' records could not be read. Restore them from a backup before pairing again.";
        return;
      }
      try {
        const reads = this.options.reads;
        const listener = new AgentListener(this.clients, { studioVersion: this.options.studioVersion,
          ...(reads ? { routes: { "/v1/mcp": agentMcpRoute(reads), "/v1/decide": agentDecideRoute(reads), "/v1/attention": agentAttentionRoute(reads) } } : {}) });
        const port = await listener.start();
        this.listener = listener;
        // R-45: where the Studio is, and nothing that would let a reader in. A stale file from a
        // crash is replaced here; `arke` also checks the pid before trusting one.
        const discovery: AgentListenerDiscovery = { version: 1, port, pid: this.options.pid ?? process.pid, studioVersion: this.options.studioVersion };
        await writeRemotePrivate(this.options.discoveryPath, discovery);
        this.discovery = discovery;
        const every = this.options.discoveryCheckMs ?? DISCOVERY_CHECK_MS;
        this.settlingUntil = Date.now() + (this.options.discoverySettleMs ?? every * DISCOVERY_SETTLE_CHECKS);
        this.keeper = setInterval(() => { void this.keepDiscovery(); }, every);
        this.keeper.unref();
        this.options.trace?.("agents.listening", { port, clients: this.clients.list().map(row => row.name) });
      } catch (error) {
        this.reason = `${error instanceof Error ? error.message : "The agent listener could not start."} Restart Arke Studio to try again.`;
        await this.listener?.stop().catch(() => {});
        this.listener = null;
      }
    });
    this.tail = work.catch(() => {});
    return work;
  }

  /**
   * Whether the person has a paired agent's cards approved without asking (SPEC-067 R-25b): what
   * the coordinator asks as each card is prepared. Off while the records cannot be read, and once
   * the Studio is closing.
   */
  approvesWithoutAsking(clientId: string): boolean {
    return this.loaded && !this.closing && this.clients.approvesWithoutAsking(clientId);
  }

  status(): AgentAccessStatus {
    return {
      running: this.listener !== null, ...(this.options.disabledReason ? { disabled: true } : {}), command: this.options.command ?? "arke", reason: this.reason, pairingDuration: this.config.pairingDuration,
      clients: this.loaded ? this.clients.list() : [], pending: this.loaded ? this.clients.pending() : [],
      connected: this.listener?.connected() ?? [],
    };
  }

  command(input: unknown): Promise<AgentAccessReply> {
    const work = this.tail.then(async () => {
      if (this.closing) throw new Error("Studio is shutting down.");
      const command = AgentAccessCommandSchema.parse(input);
      if (this.options.disabledReason && command.kind !== "status") throw new Error(this.options.disabledReason);
      if (!this.loaded && command.kind !== "status") throw new Error("Your agents' records could not be read. Restore them before changing access.");
      if (command.kind !== "status" && command.kind !== "copy" && this.listener) this.reason = null;
      let copied = false;
      try {
        switch (command.kind) {
          case "status": break;
          case "copy":
            if (!this.options.writeClipboard) throw new Error("Clipboard is unavailable. Select the line and copy it.");
            this.options.writeClipboard(`${this.options.command ?? "arke"} connect ${command.connect}`); copied = true; break;
          case "duration":
            await writeRemotePrivate(this.settingsPath, { ...this.config, pairingDuration: command.duration });
            this.config = { ...this.config, pairingDuration: command.duration };
            break;
          case "approve": {
            const pending = this.clients.pending().find(row => row.id === command.id);
            await this.clients.approve(command.id, this.config.pairingDuration);
            this.options.trace?.("agents.paired", { client: pending?.name, kind: pending?.kind, days: this.config.pairingDuration });
            break;
          }
          case "reject": this.clients.reject(command.id); break;
          case "revoke": {
            const name = this.clients.list().find(row => row.id === command.id)?.name;
            await this.clients.revoke(command.id);
            this.listener?.recheck();
            // Its grants first, so their thread records a revoke and not a client that wandered off.
            await this.options.reads?.()?.endGrants(command.id, "revoked");
            this.options.reads?.()?.releaseClient(command.id);
            this.options.trace?.("agents.revoked", { client: name });
            break;
          }
          case "revoke-all":
            await this.clients.revokeAll();
            this.listener?.recheck();
            await this.options.reads?.()?.endGrants(undefined, "revoked");
            this.options.reads?.()?.releaseAll();
            this.options.trace?.("agents.revoked-all", {});
            break;
          case "end-grant":
            // "Approve all like this" (R-25), ended from its line on the agent's thread.
            if (await this.options.reads?.()?.endGrant(command.grantId)) this.options.trace?.("agents.grant-ended", {});
            break;
          case "approve-without-asking": {
            // The person's switch (R-25b), kept on the pairing record. The coordinator asks for it
            // as each card is prepared (`approvesWithoutAsking`); turned off, the lines it opened on
            // the agent's threads also close now and say so, rather than at its next card.
            const name = this.clients.list().find(row => row.id === command.id)?.name;
            await this.clients.setApproveWithoutAsking(command.id, command.on);
            if (!command.on) await this.options.reads?.()?.settingTurnedOff(command.id);
            this.options.trace?.("agents.approve-without-asking", { client: name, on: command.on });
            break;
          }
        }
      } catch (error) {
        this.reason = error instanceof Error ? error.message : "Your agents could not complete that action.";
        this.options.trace?.("agents.failed", { command: command.kind, reason: this.reason });
      }
      return { status: this.status(), ...(copied ? { copied } : {}) };
    });
    this.tail = work.catch(() => {});
    return work;
  }

  /** The discovery file as it stands, or null when it is missing or names nothing readable. */
  private async readDiscovery(): Promise<AgentListenerDiscovery | null> {
    try {
      const parsed = AgentListenerDiscoverySchema.safeParse(JSON.parse(await readFile(this.options.discoveryPath, "utf8")));
      return parsed.success ? parsed.data : null;
    } catch { return null; }
  }

  /**
   * Put this Studio's entry back when nothing live holds the file (see the note at the top). A file
   * that names another Studio whose process is alive is that Studio's, and is left: it started
   * later. The exception is a Studio that has only just started itself, which takes it back.
   * Queued behind the owner's commands like everything else here, and never after stop.
   */
  private keepDiscovery(): Promise<void> {
    const work = this.tail.then(async () => {
      const own = this.discovery;
      if (this.closing || !own || !this.listener) return;
      const there = await this.readDiscovery();
      if (there && sameStudio(there, own)) return;
      if (there && (this.options.alive ?? pidAlive)(there.pid) && Date.now() >= this.settlingUntil) return;
      await writeRemotePrivate(this.options.discoveryPath, own);
      this.options.trace?.("agents.discovery-restored", { port: own.port, replaced: there?.pid ?? null });
    });
    this.tail = work.catch(() => {});
    return work;
  }

  async stop(): Promise<void> {
    this.closing = true;
    if (this.keeper) { clearInterval(this.keeper); this.keeper = null; }
    await this.tail;
    // The file goes first: an `arke` started during shutdown should find no Studio, not a port
    // that is about to close under it. Only this Studio's own file, though: one that another
    // Studio has since written is that one's way to be found.
    const there = await this.readDiscovery();
    if (!there || (this.discovery && sameStudio(there, this.discovery))) await rm(this.options.discoveryPath, { force: true }).catch(() => {});
    await this.listener?.stop();
    this.listener = null;
    // Nothing can reach a session once the listener is gone; its leases go now rather than lapse.
    this.options.reads?.()?.releaseAll();
    await this.clients.stop();
  }
}

/** One Studio, by the two things a discovery file says of it that another cannot share while it runs. */
const sameStudio = (a: AgentListenerDiscovery, b: AgentListenerDiscovery): boolean => a.pid === b.pid && a.port === b.port;
