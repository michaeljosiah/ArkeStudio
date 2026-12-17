import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { clipMusicSource, formatMicroUsd, type ArtifactSidecar, type ProductionBundle, type ProductionTimeline, type TimelineClip } from "@arke-studio/contracts";
import { removeClipMusic, subscribeClipMusic, useStoreSelector } from "../lib/store.js";
import { ClipMenuLabel } from "./editor-clip-menu.js";

/**
 * Remove music on a clip (issue 3564): the first press prices it, the second sends it. The menu
 * closes on the second press, so what is under way lives here, beside the Cut, until it ends:
 * placed is said by the Cut itself, and anything else by the line the Cut shows.
 */
const MODEL = "seed_audio_1_5_separation";

interface Run { requestId: string; productionId: string; clipId: string; label: string; phase: "running" | "failed" | "kept"; reason?: string }
let runs: readonly Run[] = [];
const listeners = new Set<() => void>();
const publish = (next: readonly Run[]) => { runs = next; for (const listener of listeners) listener(); };
let watching = false;

/** One listener for every press, whichever menu sent it and whether or not it is still open. */
function watchRuns(): void {
  if (watching) return;
  watching = true;
  subscribeClipMusic((event) => {
    const run = runs.find(candidate => candidate.requestId === event.requestId);
    if (!run || event.disposition === "running") return;
    if (event.disposition === "made" && event.placed !== false) publish(runs.filter(candidate => candidate !== run));
    // A press whose quote went stale comes back priced again: nothing was sent.
    else publish(runs.map(candidate => candidate !== run ? candidate
      : event.disposition === "made" ? { ...candidate, phase: "kept", reason: event.reason ?? "The dialogue is on the production's shelf" }
        : { ...candidate, phase: "failed", reason: event.disposition === "quoted" ? "The price changed. Press Remove music again" : event.reason ?? "Not made" }));
  });
}
// The third is for a screen drawn to a string (the chrome and inventory checks), which has no store to follow.
const useRuns = () => useSyncExternalStore((changed) => { listeners.add(changed); return () => { listeners.delete(changed); }; }, () => runs, () => runs);

export function RemoveMusicMenuItem({ production, timeline, artifacts = [], clip, label, disabled, onClose }: {
  production?: ProductionBundle; timeline: ProductionTimeline; artifacts?: readonly ArtifactSidecar[]; clip: TimelineClip; label: string;
  disabled: boolean; onClose: () => void;
}) {
  const worldId = useStoreSelector((store) => store.state?.world?.meta.worldId);
  const row = useStoreSelector((store) => store.state?.app.manifest?.models.find(model => model.provider === "higgsfield" && model.id === MODEL));
  const reasonId = useId();
  const all = useRuns();
  const [asked, setAsked] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ token: string; estimatedMicroUsd: number } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => subscribeClipMusic((event) => {
    if (event.requestId !== asked) return;
    if (event.disposition === "quoted" && event.quote) setQuote(event.quote);
    else if (event.disposition === "refused") { setAsked(null); setRefusal(event.reason ?? "Not priced"); }
  }), [asked]);
  const running = all.some(run => run.phase === "running" && run.clipId === clip.id && run.productionId === production?.meta.id);
  let reason: string | null = !production || !worldId ? "Video source unavailable" : !row ? "Remove music is not available" : running ? "Removing music…" : null;
  if (reason === null) {
    try { clipMusicSource(production!, timeline, artifacts, clip.id, row!.limits.maxReferenceAudioFileSec ?? 0); }
    catch (error) { reason = error instanceof Error ? error.message : String(error); }
  }
  reason ??= refusal;
  const shown = quote ? `Remove music · ${formatMicroUsd(quote.estimatedMicroUsd)}` : asked ? "Remove music · …" : "Remove music";
  return <>
    <button type="button" role="menuitem" className="fy-clipmenu__item" data-action="remove-music" disabled={disabled}
      aria-disabled={reason !== null || disabled} aria-describedby={reason ? reasonId : undefined}
      onClick={() => {
        if (disabled || reason !== null || !production || !worldId) return;
        if (quote === null) {
          if (asked !== null) return;
          const requestId = removeClipMusic(worldId, production.meta.id, clip.id, { quoteOnly: true });
          if (requestId === null) setRefusal("The studio is disconnected"); else setAsked(requestId);
          return;
        }
        const requestId = removeClipMusic(worldId, production.meta.id, clip.id, { quoteToken: quote.token });
        if (requestId === null) { setRefusal("The studio is disconnected"); return; }
        watchRuns();
        publish([...runs, { requestId, productionId: production.meta.id, clipId: clip.id, label, phase: "running" }]);
        onClose();
      }}><ClipMenuLabel action="remove-music">{shown}</ClipMenuLabel></button>
    {reason && <span id={reasonId} className="fy-clipmenu__note">{reason}</span>}
  </>;
}

/** What Remove music is doing in this production, in a line above the lanes; an ended one is dismissed by hand. */
export function RemoveMusicStatus({ productionId }: { productionId: string }) {
  useEffect(() => watchRuns(), []);
  const shown = useRuns().filter(run => run.productionId === productionId);
  if (shown.length === 0) return null;
  return <div className={`fy-timeline__refusal${shown.every(run => run.phase === "running") ? " fy-timeline__refusal--working" : ""}`} role="status">
    {shown.map(run => <span key={run.requestId}>
      {run.phase === "running" ? `Removing music · ${run.label}…` : run.phase === "kept" ? `${run.label} · ${run.reason}` : `Music not removed · ${run.label} · ${run.reason}`}
      {run.phase !== "running" && <> <button type="button" className="fy-linkbtn" onClick={() => publish(runs.filter(candidate => candidate !== run))}>Dismiss</button></>}
    </span>)}
  </div>;
}
