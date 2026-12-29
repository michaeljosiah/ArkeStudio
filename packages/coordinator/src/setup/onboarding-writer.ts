import {
  componentIsSettled, harnessModelReference, normalizeOllamaUrl, onboardingComponents, onboardingWritingModels,
  type AppSettings, type ClientState, type OnboardingPlan, type OnboardingStatus,
} from "@arke-studio/contracts";
import type { AppSettingsFile } from "../app-settings.js";

type App = ClientState["app"];
type Request = NonNullable<AppSettings["onboardingWriter"]>;
type Observation = NonNullable<OnboardingStatus["localModel"]>;

export function writerFilesPresent(app: App, plan: OnboardingPlan): boolean {
  const files = onboardingComponents({ ...plan, media: false, voice: false }, app.setup?.components ?? []);
  return files.length > 0 && files.every(file => componentIsSettled(file.state));
}

interface WriterHost {
  settings: AppSettingsFile;
  signal: AbortSignal;
  current(): App;
  endpoint(): string | null;
  acquire(signal: AbortSignal): Promise<() => void>;
  check(model: string, signal: AbortSignal): Promise<void>;
  validate(reference: string, signal: AbortSignal): Promise<string | undefined>;
  publish(observation: Observation, settings?: AppSettings): void;
  track(work: Promise<void>): void;
}

/** SPEC-016 R-30. Only an accepted request can run. The view never owns or polls the check. */
export class OnboardingWriter {
  private request: Request | undefined;
  private running = false;
  constructor(private readonly host: WriterHost) {}

  restore(request: Request | undefined): void {
    this.request = request;
    this.observe();
  }

  private target(request: Request) {
    const app = this.host.current();
    const plan = app.onboarding?.plan;
    const endpoint = app.ollama?.url;
    if (this.host.signal.aborted || this.request?.id !== request.id || !plan ||
      !["progress", "done"].includes(plan.step) || plan.writing !== "local" || plan.harness !== "opencode" ||
      plan.modelId !== request.modelId || app.ollama?.state !== "ready" || !endpoint ||
      (request.endpoint === null ? app.ollama.source !== "managed" : app.ollama.source !== "user-url" || endpoint !== request.endpoint) ||
      normalizeOllamaUrl(endpoint) !== endpoint || this.host.endpoint() !== endpoint ||
      app.health.harness.status !== "healthy" || !writerFilesPresent(app, plan)) return;
    const entry = app.manifest?.models.find(m => m.provider === "ollama" && m.capability === "llm" &&
      m.id === request.modelId && !m.unverified);
    if (!entry || app.models.disabled.includes(entry.id)) return;
    return { app, plan, endpoint, model: entry.providerModelId ?? entry.id };
  }

  /** Re-evaluate on file, service and harness discovery events, including after a restart. */
  observe(): void {
    const request = this.request;
    if (!request || request.checking || this.running) return;
    const target = this.target(request);
    if (!target) return;
    const model = onboardingWritingModels(target.app, target.plan).find(m => m.id === target.model);
    if (!model) return;
    this.running = true;
    this.host.track(this.run(request, target.endpoint, model.id, harnessModelReference(model)).finally(() => {
      this.running = false;
      if (this.request?.id !== request.id) this.observe();
    }));
  }

  private async run(request: Request, endpoint: string, model: string, reference: string): Promise<void> {
    const host = this.host;
    // Discovery may be refreshing. validate() joins its pending read before resolving the exact
    // reference. Pin the live endpoint for this attempt, even when the service is managed.
    const current = () => {
      const target = this.target(request);
      return target?.model === model && target.endpoint === endpoint;
    };
    const report = (ready: boolean, detail: string, settings?: AppSettings) => {
      if (current()) host.publish({ modelId: request.modelId, endpoint, ready, detail }, settings);
    };
    let claimed = false;
    try {
      const release = await host.acquire(host.signal);
      try {
        if (!current()) return;
        claimed = await host.settings.claimOnboardingWriter(request.id, current);
        if (!claimed) {
          if (current()) this.request = undefined;
          return;
        }
        if (!current()) return;
        report(false, "Checking the downloaded writing model…");
        await host.check(model, host.signal);
      } finally { release(); }
      if (!current()) return;
      const selected = await host.validate(reference, host.signal);
      if (!selected || selected !== reference) throw new Error("The selected writer is unavailable.");
      const settings = await host.settings.finishOnboardingWriter(request.id, selected, current);
      if (settings) report(true, "The writing model responded successfully.", settings);
    } catch {
      if (!current()) return;
      if (claimed) await host.settings.finishOnboardingWriter(request.id, undefined, current).catch(() => null);
      report(false, "Arke couldn’t verify this local writer. Review it in Settings. You can still write manually.");
    } finally {
      if (claimed && this.request?.id === request.id) this.request = undefined;
    }
  }
}
