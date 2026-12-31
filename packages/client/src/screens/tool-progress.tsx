import { useState, type ReactNode } from "react";
import { onboardingComponents, onboardingWritingReadiness, transferProgress } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { useConnection, useSetup, useStoreSelector } from "../lib/store.js";
import { VoiceLines } from "./local-models.js";
import { isMoving, needsAttention, ProgressRow } from "./settings-downloads.js";
import type { ToolContext } from "./tool-context.js";
import { ToolSetupButton } from "./tool-setup-button.js";

/** Turn 304e. Only the coordinator can start or verify a tool. Expanding this view is a
 * local operation, so the editor, caret and unsent work stay mounted throughout. */
export function ToolProgress({ inEditor = false, context, readyActions, advanced = false }: { inEditor?: boolean; context?: ToolContext; readyActions?: ReactNode; advanced?: boolean }) {
  const app = useStoreSelector(store => store.state?.app);
  const connection = useConnection();
  const setup = useSetup();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const plan = app?.onboarding?.plan;
  if (!app || isRemoteSession() || plan?.step !== "done") return null;
  const selected = onboardingComponents(plan, setup?.components ?? [], app.voiceRuntime?.backend ?? "voxa");
  const active = selected.filter(c => isMoving(c) || needsAttention(c));
  const offline = connection !== "open";
  const writer = plan.writing === "none" ? null : onboardingWritingReadiness(app, plan);
  const observed = app.onboarding?.localModel;
  const changed = plan.writing === "local" && observed?.modelId === plan.modelId &&
    observed.endpoint !== app.ollama?.url;
  const mediaRunning = app.comfyui?.engine.state === "ready";
  const voiceRunning = app.voiceRuntime?.engineStatus.kokoro?.state === "ready" &&
    app.voiceRuntime?.engineStatus.whisper?.state === "ready";
  const paused = active.some(c => c.state === "paused");
  const writerPending = active.some(c => c.engine === "ollama");
  const headline = offline ? "Reconnecting" : active.some(needsAttention) ? "Needs attention"
    : paused ? "Paused"
    : active.some(c => c.state === "downloading") ? "Downloading"
    : active.length ? "Setting up"
    : writer && !writer.ready ? changed ? "Check writer" : writer.detail
    : plan.voice && !voiceRunning ? "Check speech tools"
    : plan.media ? mediaRunning ? "Review recipes" : "Check media engine" : "Ready";
  const quiet = (plan.writing === "none" && !plan.voice && !plan.media) ||
    (inEditor && !active.length && dismissed === headline);
  return (
    <div className="fy-tool-progress">
      <ToolSetupButton context={context} readyActions={readyActions} advanced={advanced} />
      {!quiet && <details>
        <summary>Optional tools · <span role="status">{headline}</span></summary>
        <div className="fy-set">
          {offline ? <p>Reconnect to see current progress. You can keep writing.</p> : <>
            {writer && !writerPending && writer.detail !== headline &&
              <p>Writing help · {changed ? "Your local service changed. Review the selected writer in Settings." : writer.detail}</p>}
            {plan.voice && !active.some(c => c.engine === "voxa") && <VoiceLines />}
            {plan.media && !active.some(c => c.id === "comfyui-runtime") && <p>Pictures and video · {mediaRunning
              ? "Engine running. Check the recipe and its models before generating."
              : "Check the media engine in Settings → Providers."}</p>}
            {active.map(component => <ProgressRow key={component.id} component={component} progress={transferProgress(component)} />)}
            {paused && <p>Resume when you’re ready. You can keep writing.</p>}
            {!active.length && inEditor && <button type="button" className="fy-set__link" onClick={() => setDismissed(headline)}>Dismiss</button>}
          </>}
        </div>
      </details>}
    </div>
  );
}
