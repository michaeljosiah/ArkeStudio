import { deriveProductionReadiness, type ProductionPlanCard, type ReadinessCheck } from "@arke-studio/contracts";
import { shallowEqual, useStoreSelector } from "../lib/store.js";
import { useMemo } from "react";

function Checklist({ checks }: { checks: readonly ReadinessCheck[] }) {
  return <ul className="fy-production-plan__checks">{checks.map(check => <li key={check.key}>
    <span aria-label={check.status === "ready" ? "Complete" : check.status === "not-required" ? "Not required" : check.status === "blocked" ? "Blocked" : "Incomplete"}>
      {check.status === "ready" ? "✓" : check.status === "not-required" ? "—" : "○"}
    </span>{" "}<span>{check.label}{check.status !== "not-required" && check.total > 1 ? ` · ${check.completed}/${check.total}` : ""}</span>
    <small>{check.detail}{check.status !== "not-required" && check.missingIds.length ? ` Missing: ${check.missingIds.slice(0,4).join(", ")}${check.missingIds.length > 4 ? ", …" : ""}.` : ""}</small>
  </li>)}</ul>;
}

/** SPEC-051 R-40: a live checklist and proposed steps, with no execution or approval control. */
export function ProductionPlanCardView({ card }: { card: ProductionPlanCard }) {
  const inputs = useStoreSelector(store => {
    const world = store.state?.world;
    const production = world?.meta.worldId === card.worldId ? world.productions.find(p => p.meta.id === card.productionId) : undefined;
    return {production, worldId:world?.meta.worldId, name:world?.meta.name, artifacts:world?.artifacts,
      sheets:world?.sheets, props:world?.props, referenceKits:world?.referenceKits};
  }, shallowEqual);
  const readiness = useMemo(() => {
    const {production, worldId, name, artifacts, sheets, props, referenceKits} = inputs;
    return production && worldId && artifacts && sheets && props && referenceKits
      ? deriveProductionReadiness({meta:{worldId, name}, artifacts, sheets, props, referenceKits}, production, card.exports) : null;
  }, [inputs, card.exports]);
  return <article className="fy-production-plan" aria-label="Production plan">
    <p className="fy-chatcard__eyebrow">Production plan · current state</p>
    <h3>{readiness?.title ?? card.productionId}</h3>
    {readiness ? <>
      <Checklist checks={readiness.checks} />
      {readiness.scenes.map(scene => <details key={scene.sceneId} open={readiness.scenes.length < 3}>
        <summary>{scene.title} · {scene.ready ? "Complete" : "Work remains"}</summary>
        <Checklist checks={scene.checks} />
      </details>)}
    </> : <p>This production is unavailable. Reopen its conversation to read readiness.</p>}
    {card.nextSteps.length > 0 && <div><h4>Proposed next steps</h4><ol>{card.nextSteps.map((step,index) => <li key={index}>{step}</li>)}</ol></div>}
    <p className="fy-production-plan__note">Ask for a step when you want Arke to prepare its cards.</p>
  </article>;
}
