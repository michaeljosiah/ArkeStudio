import type { AceMusicRuntimeStatus } from "@arke-studio/contracts";
import { configureAceMusic } from "../lib/store.js";
import { Button } from "./ui.js";

export function aceMusicLabel(status: AceMusicRuntimeStatus) {
  switch (status.state) {
    case "idle": return status.configured ? "Starts on demand" : "Manual service";
    case "starting": return "Warming up";
    case "ready": return "Model loaded";
    case "external": return "External service";
    case "stopping": return "Releasing GPU";
    case "failed": return "Needs attention";
  }
}

export function AceMusicControls({ status }: { status: AceMusicRuntimeStatus }) {
  const busy = ["starting", "ready", "external", "stopping"].includes(status.state);
  const release = status.state === "failed" && status.port !== undefined;
  return <>
    <p>{status.configured
      ? "Studio loads the local INT8 model for a score and releases the GPU after the last take. A service you start separately stays open."
      : "Choose a trusted ACE Music v0.1.2 folder containing cli, runtime and models for automatic startup, or run ACE Music yourself."}</p>
    {status.detail && <p role="alert">{status.detail}</p>}
    <div className="fy-rt__actions">
      {release ? <Button size="sm" onClick={() => configureAceMusic("release")}>Retry GPU release</Button> : <>
        <Button size="sm" disabled={busy} onClick={() => configureAceMusic("choose")}>
          {status.configured ? "Change folder" : "Choose ACE Music folder"}
        </Button>
        {status.configured && <Button size="sm" variant="outline" disabled={busy}
          onClick={() => configureAceMusic("disconnect")}>Use manual service</Button>}
      </>}
    </div>
  </>;
}
