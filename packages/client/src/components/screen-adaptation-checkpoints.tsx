import { useState } from "react";
import {
  SCREEN_ADAPTATION_STEPS, currentAdaptationStep, hasAdaptationProposal, newScreenAdaptation,
  type ProductionSetupDraft, type ScreenAdaptationDraft, type ScreenAdaptationStep,
} from "@arke-studio/contracts";
import { Button } from "./ui.js";

const names = { target: "Target", spine: "Spine", verdicts: "Verdicts", season: "Season", episodes: "Episodes" } as const;

export const checkpointName = (step: ScreenAdaptationStep, film: boolean) =>
  film && step === "season" ? "Movements" : film && step === "episodes" ? "Scenes" : names[step];

type ChapterLabel = (id: string) => string;
function Verdicts({ verdicts, chapterLabel }: { verdicts: NonNullable<ScreenAdaptationDraft["verdicts"]>; chapterLabel: ChapterLabel }) {
  const [filter, setFilter] = useState("");
  const kinds = ["keep", "cut", "merge", "show", "expand", "invent"];
  return <><label>Verdict <select value={filter} onChange={e => setFilter(e.target.value)}>
    <option value="">All ({verdicts.length})</option>
    {kinds.map(kind => <option key={kind} value={kind}>{kind} ({verdicts.filter(v => v.verdict === kind).length})</option>)}
  </select></label><ul>{verdicts.filter(v => !filter || v.verdict === filter).map(v =>
    <li key={v.id}><b>{v.verdict} · {v.name}</b> — {v.reason} {v.chapters.length > 0 && <small>{v.chapters.map(chapterLabel).join(", ")}</small>}
      {v.authorQuote && <p><small>Author’s words</small> <q>{v.authorQuote.quote}</q></p>}</li>)}</ul></>;
}

function Contents({ step, plan, draft, chapterLabel }: { step: ScreenAdaptationStep; plan: ScreenAdaptationDraft; draft: ProductionSetupDraft; chapterLabel: ChapterLabel }) {
  const film = draft.kind === "film";
  switch (step) {
    case "target": return <>{draft.kind === "film" && draft.filmTarget && <p>{draft.filmTarget.parts === 1 ? "One cut" : draft.filmTarget.parts + " parts"} · {draft.filmTarget.minutesMin}–{draft.filmTarget.minutesMax} min</p>}
      {draft.kind === "microdrama" && draft.target && <p>{draft.target.episodes} episodes · {draft.target.episodeSeconds}s · {draft.target.language.dialogue.join(", ")}</p>}<p>{plan.targetReason}</p></>;
    case "spine": {
      const spine = plan.spine;
      if (!spine) return null;
      return <>{plan.readChapters && <p>Read all {plan.readChapters} source chapter{plan.readChapters === 1 ? "" : "s"}.</p>}<dl>{([["question", "Central question"], ["wants", "Want"], ["needs", "Need"], ["inTheWay", "Obstacle"], ["theme", "Theme"], ["promise", "Promise"]] as const).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{spine[key]}</dd></div>)}</dl>
        {spine.mustSurvive.length > 0 && <><h4>Must survive</h4><ul>{spine.mustSurvive.map((v, i) => <li key={i}>{v.text}{v.chapter && <small> · {chapterLabel(v.chapter)}</small>}</li>)}</ul></>}
        {spine.limits.length > 0 && <><h4>Locked limits</h4><ul>{spine.limits.map((v, i) => <li key={i}>{v}</li>)}</ul></>}
        {!!plan.units?.length && <details><summary>Source units ({plan.units.length})</summary><ul>{plan.units.map(u => <li key={u.id}>{u.name} · {chapterLabel(u.chapter)} — {u.anchor}</li>)}</ul></details>}</>;
    }
    case "verdicts": return plan.verdicts ? <Verdicts verdicts={plan.verdicts} chapterLabel={chapterLabel} /> : null;
    case "season": {
      const season = plan.season;
      if (!season) return null;
      return <>{season.seasons.map(s => <div key={s.number}><h4>{film ? "Movements" : "Season " + s.number}</h4>
        <ol>{s.episodes.map((e, i) => {
          const number = season.seasons.slice(0, s.number - 1).reduce((n, prior) => n + prior.episodes.length, i + 1);
          return <li key={e.key}><b>{e.title}</b> · {e.seconds}s<p>Opens · {e.opens}<br />Ends · {e.closes}</p><small>{e.chapters.map(chapterLabel).join(", ")}</small>
            {!film && number === season.freeAfter && <p>Free to here</p>}{season.escalations.includes(number) && <p>Escalation</p>}</li>;
        })}</ol></div>)}
        <details><summary>Checks</summary><dl>{Object.entries(season.checks).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></details></>;
    }
    case "episodes": return plan.episodes ? <ul>{plan.episodes.scenes.map(s => <li key={s.key}><b>{s.key}</b> · {s.source.map(r => [chapterLabel(r.chapter), r.unit].filter(Boolean).join(" / ")).join(", ")}</li>)}</ul> : null;
  }
}

type Props = { draft: ProductionSetupDraft; disabled: boolean; chapterLabel: ChapterLabel; decide: (step: ScreenAdaptationStep, decision: "accept" | "change" | "reopen") => void };

export function AdaptationSteps({ draft, disabled, decide, chapterLabel }: Props) {
  const plan = draft.adaptation ?? newScreenAdaptation(), film = draft.kind === "film";
  const [shown, setShown] = useState<ScreenAdaptationStep>();
  return <section className="fy-production-target" aria-label="Adaptation steps"><h3>Adaptation</h3>
    <ol>{SCREEN_ADAPTATION_STEPS.map(step => <li key={step}>
      {checkpointName(step, film)} · {({ todo: "Upcoming", current: "Current", review: "Needs review", accepted: "Accepted" })[plan.steps[step]]}
      {plan.steps[step] === "accepted" && <><button type="button" aria-expanded={shown === step}
        onClick={() => setShown(shown === step ? undefined : step)}>View {checkpointName(step, film)}</button>
        {shown === step && <><Contents plan={plan} step={step} draft={draft} chapterLabel={chapterLabel} /><Button size="sm" disabled={disabled}
          onClick={() => decide(step, "reopen")}>Reopen {checkpointName(step, film)}</Button></>}</>}
    </li>)}</ol></section>;
}

export function AdaptationProposal({ draft, disabled, decide, ask, unavailable, chapterLabel }: Props & { ask: (stepName: string) => void; unavailable: boolean }) {
  const plan = draft.adaptation ?? newScreenAdaptation(), step = currentAdaptationStep(plan);
  if (!step) return null;
  const film = draft.kind === "film", name = checkpointName(step, film);
  if (plan.offered !== step && !(plan.steps[step] === "review" && hasAdaptationProposal(plan, step))) {
    return <Button size="sm" disabled={disabled || unavailable} onClick={() => ask(name)}>Ask Arke for {name}</Button>;
  }
  return <section className="fy-production-target" aria-label={name + " proposal"}>
    <h3>{name}{plan.steps[step] === "review" ? " · Needs review" : ""}</h3>
    <Contents step={step} plan={plan} draft={draft} chapterLabel={chapterLabel} />
    <div className="fy-production-setup__choices"><Button size="sm" disabled={disabled} onClick={() => decide(step, "change")}>Change</Button>
      <Button size="sm" variant="primary" disabled={disabled} onClick={() => decide(step, "accept")}>Accept {name}</Button></div>
  </section>;
}
