import type { ExtensionCommand, ExtensionReply, ReportCommand } from "@arke-studio/contracts";
import type { ExtensionRegistry } from "@arke-studio/coordinator";
import type { ReportResult } from "./report-runner.js";

type Execute = (program: string, text: string, signal: AbortSignal) => Promise<ReportResult>;
interface Host {
  ready(): boolean;
  confirm(action: string, title: string, detail: string): Promise<boolean>;
  capture(input: ReportCommand): (() => Promise<string | null>) | null;
}

const cancelled = { status: "cancelled" } as const;
const stale = { status: "failed", reason: "The pack, world or passage changed. Select saved text again." } as const;

// One native approval authorises one call. A renderer request ID can only
// cancel that call. It cannot stand in for the approval or the child session.
export class SelectionReports {
  private active?: { request: string; controller: AbortController };
  private readonly failures = new Map<string, number>();

  constructor(private readonly execute: Execute | null) {}

  async handle(command: Extract<ExtensionCommand, { kind: "run-report" | "cancel-report" }>,
    registry: ExtensionRegistry, host: Host): Promise<ExtensionReply> {
    if (command.kind === "cancel-report") {
      if (this.active?.request === command.request) this.active.controller.abort();
      return cancelled;
    }
    if (!this.execute) return { status: "failed", reason: "Reports require the Windows x64 desktop app." };
    if (this.active) return { status: "failed", reason: "Finish or cancel the active report first." };
    const { id, revision, report, request } = command;
    const controller = new AbortController();
    this.active = { request, controller };
    const stop = registry.subscribe(() => controller.abort());
    const valid = () => !controller.signal.aborted && host.ready();
    try {
      const read = host.capture(command);
      const source = await registry.readReport(id, revision, report);
      if (!source || !read || !valid()) return stale;
      if (command.slot === "production" && !source.chapter) return stale;
      const key = id + "/" + report + "@" + source.digest;
      if ((this.failures.get(key) ?? 0) >= 3)
        return { status: "failed", reason: "Repeated failures. This report is paused until Studio restarts or the pack changes." };
      const text = await read();
      if (!text || !valid()) return stale;
      const detail = [
        id + "/" + report + " · " + source.version + " · " + source.digest.slice(0, 12),
        command.slot === "production" ? "Allow this local WebAssembly report to read the entire saved chapter once?"
          : "Allow this local WebAssembly report to read the selected text once?",
        command.productionId + " / " + command.chapterId + " · " + Buffer.byteLength(text) + " bytes",
        "It can repeat the selection in its reply. It cannot change your work or use the network.",
        text.slice(0, 240) + (text.length > 240 ? "…" : ""),
      ].join("\n\n");
      if (!await host.confirm("Run once", "Run " + source.title + "?", detail)) return cancelled;
      const current = async () => {
        if (!valid() || await read() !== text) return false;
        const latest = await registry.readReport(id, revision, report);
        return valid() && latest?.digest === source.digest;
      };
      if (!await current()) return stale;
      const result = await this.execute(source.program, text, controller.signal);
      if (!valid()) return cancelled;
      if (!await current()) return stale;
      if (!result.ok) {
        if (result.reason === "cancelled") return cancelled;
        const count = (this.failures.get(key) ?? 0) + 1;
        this.failures.set(key, count);
        return { status: "failed", reason: id + "/" + report + " · " + source.digest.slice(0, 12) +
          " · Report failed (" + result.reason + ")." + (count >= 3 ? " Paused for this session." : "") };
      }
      this.failures.delete(key);
      return { status: "report", text: result.report };
    } catch {
      return stale;
    } finally {
      stop();
      this.active = undefined;
    }
  }
}
