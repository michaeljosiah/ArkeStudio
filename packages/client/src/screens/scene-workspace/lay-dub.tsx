import { useEffect, useId, useState } from "react";
import {
  estimateMicroUsd, formatMicroUsd, sceneDubSet,
  type ArtifactSidecar, type DubCheck, type DubSetPart, type ManifestModel, type ProductionTimeline,
} from "@arke-studio/contracts";
import { checkDub, layDubOnCut, subscribeDubChecked, subscribeDubLaid } from "../../lib/store.js";

/*
 * Lay on Cut (design turn 294, step 5; 294d): once a scene's dub is back, the Sound view's head
 * offers to split it into its voices, effects and room and lay them on the Cut. The press shows what
 * the split costs, as the dub's own press does; the coordinator prices it again, and the press sends
 * only when that price is the one shown, so nothing is spent past what the person saw.
 */

export const DUB_SPLIT_MODEL = "seed-audio-1.5-separation";

/** The scene's dub, if it has one, and whether its lanes are on the Cut already. */
export function sceneDubState(artifacts: readonly ArtifactSidecar[], timeline: ProductionTimeline, productionId: string, sceneId: string) {
  const set = sceneDubSet(artifacts, productionId, sceneId);
  if (set === null) return null;
  if ("refusal" in set) return { parts: [] as DubSetPart[], refusal: set.refusal, laid: false, split: new Set<string>(), stems: [] as string[], placed: [] as string[] };
  const dubs = new Set(set.parts.map(part => part.artifactId));
  const stems = artifacts.filter(artifact => artifact.retiredAt === undefined && artifact.generation?.source === "stem" &&
    artifact.generation.from.kind === "artifact" && dubs.has(artifact.generation.from.artifactId));
  const ids = new Set(stems.map(stem => stem.id));
  const laid = ids.size > 0 && timeline.tracks.some(track => track.clips.some(clip => clip.source.kind === "artifact" && ids.has(clip.source.artifactId)));
  // The parts split before: a second press lays them without splitting them again.
  const split = new Set(stems.flatMap(stem => stem.generation?.source === "stem" && stem.generation.from.kind === "artifact" ? [stem.generation.from.artifactId] : []));
  // The lanes themselves, by what they hold: a lane taken off the shelf, or one more come back, is a dub to check again (codex on PR 3775).
  // And where they play on the Cut: a sound moved onto its cue is checked where it now plays.
  const placed = timeline.tracks.flatMap(track => track.clips.flatMap(clip => clip.source.kind === "artifact" && ids.has(clip.source.artifactId)
    ? [`${clip.source.artifactId}@${clip.startFrame}+${clip.durationFrames}<${clip.sourceInFrames}`] : [])).sort();
  return { parts: set.parts, refusal: null, laid, split, stems: stems.map(stem => `${stem.id}:${stem.hash}`).sort(), placed };
}

export function LayOnCutPress({ worldId, productionId, sceneId, artifacts, parts, split, model, locked, refusal }: {
  worldId: string | undefined;
  productionId: string;
  sceneId: string;
  artifacts: readonly ArtifactSidecar[];
  parts: readonly DubSetPart[];
  split: ReadonlySet<string>;
  model: ManifestModel;
  locked: boolean;
  refusal: string | null;
}) {
  const noteId = useId();
  const seconds = (part: DubSetPart) => artifacts.find(artifact => artifact.id === part.artifactId)?.mediaInfo?.durationSec ?? part.toSec - part.fromSec;
  const price = parts.filter(part => !split.has(part.artifactId)).reduce((sum, part) => sum + estimateMicroUsd(model, { durationSec: Math.ceil(seconds(part)) }), 0);
  const [shown, setShown] = useState(price);
  useEffect(() => setShown(price), [price]);
  const [asked, setAsked] = useState<{ requestId: string; phase: "pricing" | "running" } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => subscribeDubLaid((event) => {
    if (asked === null || event.requestId !== asked.requestId) return;
    if (event.disposition === "quoted" && event.quote) {
      // Sent only at the price shown; another price is shown, and waits for another press.
      if (asked.phase === "pricing" && event.quote.estimatedMicroUsd === shown && worldId !== undefined) {
        const requestId = layDubOnCut(worldId, productionId, sceneId, { quoteToken: event.quote.token });
        if (requestId === null) { setAsked(null); setNote("The studio is disconnected"); }
        else setAsked({ requestId, phase: "running" });
      } else {
        setShown(event.quote.estimatedMicroUsd);
        setAsked(null);
      }
    } else if (event.disposition === "made") {
      setAsked(null);
      setNote([event.placed === false ? event.reason ?? "Kept on the shelf" : null, event.music ? "Music in the dub left off" : null].filter(Boolean).join(" · ") || null);
    } else if (event.disposition === "refused") {
      setAsked(null);
      setNote(event.reason ?? "Not laid");
    }
  }), [asked, shown, worldId, productionId, sceneId]);
  const busy = asked !== null;
  const why = refusal ?? note;
  return <>
    {why ? <span id={noteId} className="fy-sound__note" role="status">{why}</span> : null}
    <button type="button" className="ui-btn ui-btn--primary ui-btn--sm fy-sound__dub" data-action="lay-on-cut"
      disabled={locked || busy || refusal !== null || worldId === undefined} aria-busy={busy || undefined}
      aria-describedby={why ? noteId : undefined}
      onClick={() => {
        if (worldId === undefined || busy) return;
        setNote(null);
        const requestId = layDubOnCut(worldId, productionId, sceneId, { quoteOnly: true });
        if (requestId === null) setNote("The studio is disconnected");
        else setAsked({ requestId, phase: "pricing" });
      }}>
      Lay on Cut{shown > 0 ? ` · ${formatMicroUsd(shown)}` : ""}
    </button>
  </>;
}

/**
 * The checks after a dub (design turn 294, rule 9): asked for once the dub is split, and again a
 * moment after its cues or its lanes change. The coordinator measures on this machine and keeps what
 * it measured, so a second ask for the same dub and cues costs nothing. Null until it answers, and
 * where there is nothing split to check.
 */
export function useDubCheck(worldId: string | undefined, productionId: string, sceneId: string, of: string | null): DubCheck | null {
  const [check, setCheck] = useState<{ of: string; check: DubCheck } | null>(null);
  useEffect(() => {
    if (worldId === undefined || of === null) return;
    let asked: string | null = null;
    const off = subscribeDubChecked((event) => {
      if (event.requestId !== asked) return;
      setCheck(event.check === undefined ? null : { of, check: event.check });
    });
    const timer = setTimeout(() => { asked = checkDub(worldId, productionId, sceneId); }, 600);
    return () => { clearTimeout(timer); off(); };
  }, [worldId, productionId, sceneId, of]);
  return check !== null && check.of === of ? check.check : null;
}
