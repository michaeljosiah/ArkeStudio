import { deriveProductionReadiness, needsStartFrame, orderedShots, productionShape, type ProductionPlanCard, type ReadinessCheck, type StartFrameStep } from "@arke-studio/contracts";
import { sendBenchOpenSubject, subscribeBenchSubjectOpened, useConnection, shallowEqual, useStoreSelector } from "../lib/store.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

function PrepareFrame({ card, step }: { card: ProductionPlanCard; step: StartFrameStep }) {
  const navigate = useNavigate();
  const connection = useConnection();
  const pending = useRef<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => subscribeBenchSubjectOpened(answer => {
    if (!pending.current || answer.requestId !== pending.current || answer.worldId !== card.worldId) return;
    pending.current = null;
    setOpening(false);
    if (answer.sessionId) void navigate(`/w/${card.worldId}/artifacts/bench/${answer.sessionId}`);
    else setError(answer.reason ?? "The start frame could not be prepared. Try again.");
  }), [card.worldId, navigate]);
  useEffect(() => {
    if (connection === "open" || !pending.current) return;
    pending.current = null;
    setOpening(false);
    setError("Reconnect to prepare this step.");
  }, [connection]);
  return <>
    <button type="button" disabled={opening || connection !== "open"} onClick={() => {
      if (pending.current) return;
      pending.current = sendBenchOpenSubject({ worldId: card.worldId, productionId: card.productionId, sceneId: step.sceneId,
        subject: { kind: "shot", shotId: step.shotId }, mode: "image", requireMissingStartFrame: true });
      setOpening(pending.current !== null);
      setError(pending.current === null ? "Reconnect to prepare this step." : "");
    }}>{opening ? "Preparing…" : "Prepare this step"}</button>
    {error && <p role="alert">{error}</p>}
  </>;
}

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
  const production = inputs.production;
  const steps = [...card.nextSteps];
  // A frame cleared after this plan was written needs a new way in, including on older text-only cards.
  if (readiness && production && productionShape(production.meta).kind === "film") {
    for (const scene of readiness.scenes) {
      const missing = scene.checks.find(check => check.key === "start-frames")?.missingIds[0];
      if (!missing) continue;
      if (!steps.some(step => typeof step !== "string" && step.sceneId === scene.sceneId && step.shotId === missing)) {
        steps.push({ operation: "prepare-start-frame", sceneId: scene.sceneId, shotId: missing });
      }
      break;
    }
  }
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
    {steps.length > 0 && <div><h4>Proposed next steps</h4><ol>{steps.map((step,index) => {
      if (typeof step === "string") return <li key={index}>{step}</li>;
      const scene = production?.scenes.find(s => s.id === step.sceneId);
      const shot = scene && orderedShots(scene).find(s => s.id === step.shotId);
      return <li key={`${card.worldId}/${card.productionId}/${step.sceneId}/${step.shotId}/${index}`}>
        {scene && shot ? `Prepare a start frame for Scene ${scene.number} · Shot ${shot.number} · ${shot.title}` : "Prepare a start frame"}
        {inputs.artifacts && production && needsStartFrame({ artifacts: inputs.artifacts }, production, step)
          ? <> <PrepareFrame card={card} step={step} /><small>Review the shot references, prompt and estimate in the generator.</small></>
          : <small>{shot ? "This step is settled. The shot already has a start frame or no longer needs one." : "The original shot is unavailable."}</small>}
      </li>;
    })}</ol></div>}
    {card.nextSteps.some(step => typeof step === "string") && <p className="fy-production-plan__note">Ask Arke about a written step to prepare it.</p>}
  </article>;
}
