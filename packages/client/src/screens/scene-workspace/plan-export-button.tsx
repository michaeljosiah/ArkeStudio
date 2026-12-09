import { useEffect, useRef, useState } from "react";
import { ulid } from "@arke-studio/contracts";
import { Button } from "../../components/ui.js";
import { exportPlacePlan, subscribeCommandFailures, subscribeFiledBatch, useConnection } from "../../lib/store.js";
import type { PlanExportSubject } from "./plan-export.js";

export function PlanExportButton(subject: PlanExportSubject) {
  const connection = useConnection();
  const active = useRef<string | null>(null);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const worldId = subject.world.meta.worldId;
  useEffect(() => {
    active.current = null; setBusy(false); setNotice("");
    const filed = subscribeFiledBatch(event => {
      if (event.worldId !== worldId || event.requestId !== active.current) return;
      active.current = null; setBusy(false); setNotice("Plan filed in Artifacts.");
    });
    const failed = subscribeCommandFailures(event => {
      if (!active.current || event.requestId !== active.current) return;
      active.current = null; setBusy(false); setNotice(event.reason);
    });
    return () => { active.current = null; filed(); failed(); };
  }, [worldId, subject.sheetId, subject.from?.scene.id, subject.from?.production.meta.id, connection]);
  const write = async () => {
    if (active.current) return;
    const requestId = ulid(); active.current = requestId; setBusy(true); setNotice("");
    try {
      const { renderPlanExport } = await import("./plan-export.js");
      if (active.current !== requestId) return;
      const still = renderPlanExport(subject, new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }));
      const from = subject.from;
      if (!exportPlacePlan({ kind: "export-place-plan", worldId, requestId, sheetId: subject.sheetId, ...still,
        ...(from ? { scene: { productionId: from.production.meta.id, sceneId: from.scene.id, version: from.scene.version } } : {}) })) {
        throw new Error("Reconnect to the studio and export the plan again.");
      }
    } catch (error) {
      active.current = null; setBusy(false); setNotice(error instanceof Error ? error.message : "The plan could not be exported.");
    }
  };
  return <><Button variant="outline" size="sm" disabled={busy || connection !== "open"} onClick={() => void write()}>{busy ? "Exporting…" : "Export plan"}</Button>
    {notice && <span role="status">{notice}</span>}</>;
}
