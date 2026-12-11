import { useState } from "react";
import {
  SCREEN_ADAPTATION_STEPS, currentAdaptationStep, hasAdaptationProposal, newScreenAdaptation,
  type ProductionSetupDraft, type ScreenAdaptationDraft, type ScreenAdaptationStep,
} from "@arke-studio/contracts";
import { Button } from "./ui.js";

const names = { target: "Target", spine: "Spine", verdicts: "Verdicts", season: "Season", episodes: "Episodes" } as const;

export const checkpointName = (step: ScreenAdaptationStep, film: boolean) =>
  film && step === "season" ? "Movements" : film && step === "episodes" ? "Scenes" : names[step];

function Verdicts({ verdicts }: { verdicts: NonNullable<ScreenAdaptationDraft["verdicts"]> }) {
  const [filter, setFilter] = useState("");
  const kinds = ["keep", "cut", "merge", "show", "expand", "invent"];
  return <><label>Verdict <select value={filter} onChange={e => setFilter(e.target.value)}>
    <option value="">All ({verdicts.length})</option>
    {kinds.map(kind => <option key={kind} value={kind}>{kind} ({verdicts.filter(v => v.verdict === kind).length})</option>)}
  </select></label><ul>{verdicts.filter(v => !filter || v.verdict === filter).map(v =>
    <li key={v.id}><b>{v.verdict} · {v.name}</b> — {v.reason} <small>{v.chapters.join(", ")}</small></li>)}</ul></>;
}

function Contents({ step, plan, film }: { step: ScreenAdaptationStep; plan: ScreenAdaptationDraft; film: boolean }) {
  switch (step) {
    case "target": return plan.targetReason ? <p>{plan.targetReason}</p> : null;
    case "spine": {
      const spine = plan.spine;
      if (!spine) return null;
      return <>{plan.readChapters && <p>Read all {plan.readChapters} source chapter{plan.readChapters === 1 ? "" : "s"}.</p>}<dl>{([["question", "Central question"], ["wants", "Want"], ["needs", "Need"], ["inTheWay", "Obstacle"], ["theme", "Theme"], ["promise", "Promise"]] as const).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{spine[key]}</dd></div>)}</dl>
        {spine.mustSurvive.length > 0 && <><h4>Must survive</h4><ul>{spine.mustSurvive.map((v, i) => <li key={i}>{v.text}{v.chapter && <small> · {v.chapter}</small>}</li>)}</ul></>}
        {spine.limits.length > 0 && <><h4>Locked limits</h4><ul>{spine.limits.map((v, i) => <li key={i}>{v}</li>)}</ul></>}
        {!!plan.units?.length && <details><summary>Source units ({plan.units.length})</summary><ul>{plan.units.map(u => <li key={u.id}>{u.name} · {u.chapter} — {u.anchor}</li>)}</ul></details>}</>;
    }
    case "verdicts": return plan.verdicts ? <Verdicts verdicts={plan.verdicts} /> : null;
    case "season": {
      const season = plan.season;
      if (!season) return null;
      return <>{season.seasons.map(s => <div key={s.number}><h4>{film ? "Movements" : "Season " + s.number}</h4>
        <ol>{s.episodes.map((e, i) => {
          const number = season.seasons.slice(0, s.number - 1).reduce((n, prior) => n + prior.episodes.length, i + 1);
          return <li key={e.key}><b>{e.title}</b> · {e.seconds}s<p>Opens · {e.opens}<br />Ends · {e.closes}</p><small>{e.chapters.join(", ")}</small>
            {!film && number === season.freeAfter && <p>Free to here</p>}{season.escalations.includes(number) && <p>Escalation</p>}</li>;
        })}</ol></div>)}
        <details><summary>Checks</summary><dl>{Object.entries(season.checks).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details></>;
    }
    case "episodes": return plan.episodes ? <ul>{plan.episodes.scenes.map(s => <li key={s.key}><b>{s.key}</b> · {s.source.map(r => [r.chapter, r.unit].filter(Boolean).join(" / ")).join(", ")}</li>)}</ul> : null;
  }
}

type Props = { draft: ProductionSetupDraft; disabled: boolean; decide: (step: ScreenAdaptationStep, decision: "accept" | "change" | "reopen") => void };

export function AdaptationSteps({ draft, disabled, decide }: Props) {
  const plan = draft.adaptation ?? newScreenAdaptation(), film = draft.kind === "film";
  return <section className="fy-production-target" aria-label="Adaptation steps"><h3>Adaptation</h3>
    <ol>{SCREEN_ADAPTATION_STEPS.map(step => <li key={step}>
      {checkpointName(step, film)} · {({ todo: "Upcoming", current: "Current", review: "Needs review", accepted: "Accepted" })[plan.steps[step]]}
      {plan.steps[step] === "accepted" && <details><summary>View {checkpointName(step, film)}</summary>
        <Contents plan={plan} step={step} film={film} /><Button size="sm" disabled={disabled}
          onClick={() => decide(step, "reopen")}>Reopen {checkpointName(step, film)}</Button></details>}
    </li>)}</ol></section>;
}

export function AdaptationProposal({ draft, disabled, decide, ask, unavailable }: Props & { ask: (stepName: string) => void; unavailable: boolean }) {
  const plan = draft.adaptation ?? newScreenAdaptation(), step = currentAdaptationStep(plan);
  if (!step) return null;
  const film = draft.kind === "film", name = checkpointName(step, film);
  if (plan.offered !== step && !(plan.steps[step] === "review" && hasAdaptationProposal(plan, step))) {
    return <Button size="sm" disabled={disabled || unavailable} onClick={() => ask(name)}>Ask Arke for {name}</Button>;
  }
  return <section className="fy-production-target" aria-label={name + " proposal"}>
    <h3>{name}{plan.steps[step] === "review" ? " · Needs review" : ""}</h3>
    <Contents step={step} plan={plan} film={film} />
    <div className="fy-production-setup__choices"><Button size="sm" disabled={disabled} onClick={() => decide(step, "change")}>Change</Button>
      <Button size="sm" variant="primary" disabled={disabled} onClick={() => decide(step, "accept")}>Accept {name}</Button></div>
  </section>;
}
