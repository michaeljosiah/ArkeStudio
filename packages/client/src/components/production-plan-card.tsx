import { deriveProductionReadiness, needsStartFrame, orderedShots, type ProductionPlanCard, type ReadinessCheck, type StartFrameStep } from "@arke-studio/contracts";
import { sendBenchOpenSubject, subscribeBenchSubjectOpened, useStore, useWorld } from "../lib/store.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

function PrepareFrame({ card, step }: { card: ProductionPlanCard; step: StartFrameStep }) {
  const navigate = useNavigate();
  const { connection } = useStore();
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
  const world = useWorld();
  const production = world?.meta.worldId === card.worldId ? world.productions.find(p => p.meta.id === card.productionId) : undefined;
  const readiness = useMemo(() => world && production ? deriveProductionReadiness(world, production, card.exports) : null,
    [world, production, card.exports, card.worldId]);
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
    {card.nextSteps.length > 0 && <div><h4>Proposed next steps</h4><ol>{card.nextSteps.map((step,index) => {
      if (typeof step === "string") return <li key={index}>{step}</li>;
      const scene = production?.scenes.find(s => s.id === step.sceneId);
      const shot = scene && orderedShots(scene).find(s => s.id === step.shotId);
      return <li key={`${card.worldId}/${card.productionId}/${step.sceneId}/${step.shotId}/${index}`}>
        {scene && shot ? `Prepare a start frame for Scene ${scene.number} · Shot ${shot.number} · ${shot.title}` : "Prepare a start frame"}
        {needsStartFrame(readiness, step)
          ? <> <PrepareFrame card={card} step={step} /><small>Review the shot references, prompt and estimate in the generator.</small></>
          : <small>{shot ? "This step is settled. The shot already has a start frame or no longer needs one." : "The original shot is unavailable."}</small>}
      </li>;
    })}</ol></div>}
    {card.nextSteps.some(step => typeof step === "string") && <p className="fy-production-plan__note">Ask Arke about a written step to prepare it.</p>}
  </article>;
}
