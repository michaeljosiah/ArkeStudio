import { useState } from "react";
import { PublicationExport } from "./publication-export.js";
import { FilmDeliverySource } from "../components/film-delivery-source.js";
import { firstAssemblyScene } from "../lib/film-delivery.js";
import {
  deriveSpineCut,
  resolvePictureTimeline,
  type RenderScope,
  PRESETS,
  defaultExportPreset,
  filmDeliveryOptions,
  filmReturnWarning,
  filmDraftReason, filmReviewEvidence,
  filmDeliveryRefusal,
  temporarySoundWarning,
  productionShape,
  type ProductionBundle,
  type RenderPlan,
  buildRenderPlan,
  legacyArtifactScopeRefusal,
  FitsInMbSchema,
  SEND_COPY,
  sendCopyFrame,
  sendCopyRate,
  type WorldBundle,
} from "@arke-studio/contracts";
import { CutDialog as EditorDialog, cutTime, useCutLayout } from "./editor-responsive.js";
import { runtimeSeconds } from "../lib/format.js";
import { subtitleTracksOf } from "./editor-subtitles.js";
import {
  exportCut,
  useStore,
} from "../lib/store.js";
import { effectExportRefusal } from "../lib/editor-effect-export.js";
import { storyShotCount } from "./production-story.js";
import type { CutScene } from "./cut-scenes.js";

/**
 * `Add to the library` (SPEC-039 R-8, amended 2026-09-02): the target's picker — scenes on the
 * left, that scene's shots in the middle, filed artifacts on the right, each a checkbox — and one
 * `add-to-library` command on confirm. What is already in the Library shows checked and stays.
 */
/**
 * The export sheet (SPEC-039 R-24, T-5): the target's 430px sheet over the editor — option rows
 * as chips, the gap warning, one primary — with the old Exports screen's judgement behind it:
 * the render plan decides what can be delivered, the same plan the preview draws. Sound options
 * are the timeline's mix, so choosing one is a timeline command, not a private export setting.
 */
function exportAudioStatus(production: ProductionBundle, plan: RenderPlan): string | null {
  if (plan.preset === "review-cut") {
    const warning = temporarySoundWarning(production, plan);
    if (warning) return warning;
  }
  if (plan.unmeasuredAudio?.length) return plan.audio.length === 0
    ? "No sound — video audio not measured"
    : "Some video sound is unavailable — measurement missing";
  return plan.audio.length ? null : "No sound — no audible audio in this cut";
}

export function ExportSheet({
  open,
  pendingHistory,
  openScene,
  playable = false,
  onClose,
  onPrepareAssembly,
  worldId,
  prodId,
  world,
  production,
  timelineState,
  onMix,
  commandsDisabled,
}: {
  open: boolean;
  pendingHistory?: "undo" | "redo" | undefined;
  openScene?: CutScene | null;
  /** Open with the playable edition unfolded, as Publish's Create edition asks. */
  playable?: boolean;
  onClose: () => void;
  onPrepareAssembly?: () => void;
  worldId: string | undefined;
  prodId: string | undefined;
  world: WorldBundle | null;
  production: ProductionBundle | null;
  timelineState: NonNullable<ProductionBundle["timeline"]>;
  onMix: (speechFirst: boolean) => void;
  commandsDisabled: boolean;
}) {
  const { state } = useStore();
  const effectStates = state?.effectAnalyses?.find(row => row.worldId === worldId && row.productionId === prodId)?.byEffectId ?? {};
  const { compact } = useCutLayout();
  const [selection, setSelection] = useState<{ worldId: string | undefined; prodId: string | undefined; preset: keyof typeof PRESETS } | null>(null);
  const preset = selection && selection.worldId === worldId && selection.prodId === prodId
    ? selection.preset : defaultExportPreset(production?.meta ?? {});
  const setPreset = (value: keyof typeof PRESETS) => setSelection({ worldId, prodId, preset: value });
  const [subtitleTrack, setSubtitleTrack] = useState<string>("");
  const [subtitleMode, setSubtitleMode] = useState<"none" | "burn-in" | "sidecar" | "burn-in+sidecar">("none");
  const [sidecarFormat, setSidecarFormat] = useState<"srt" | "vtt">("srt");
  // A copy that fits a size (issue 3354): off until chosen, its size kept as typed.
  const [fitsIn, setFitsIn] = useState<{ on: boolean; text: string }>({ on: false, text: String(SEND_COPY.defaultMb) });
  if (!open) return null;
  // Undo and Redo can change the footage, sound and bounds together.
  // Wait for the same revision as the Cut before describing any delivery.
  if (pendingHistory) return (
    <EditorDialog open title="Export film" onClose={onClose} labelledBy="export-sheet-title">
      <div className="fy-exsheet" data-testid="export-sheet" role="status">
        Waiting for {pendingHistory === "undo" ? "Undo" : "Redo"} to finish…
      </div>
    </EditorDialog>
  );
  const ready = timelineState.status === "ready";
  let cut: ReturnType<typeof resolvePictureTimeline> | null = null;
  let blockedBy: string | null = null;
  const nothingOnTimeline = "Nothing on the timeline yet.";
  const legacyScopeRefusal = production ? legacyArtifactScopeRefusal(production, world?.artifacts ?? [], timelineState) : null;
  if (production === null) blockedBy = "No production here.";
  else if (timelineState.status === "invalid") blockedBy = `Timeline unavailable · ${timelineState.message}`;
  else if (legacyScopeRefusal !== null) blockedBy = legacyScopeRefusal;
  else if (!ready) blockedBy = production.spine !== null ? "Open the song on the timeline first." : nothingOnTimeline;
  else {
    try {
      cut = resolvePictureTimeline(production, timelineState, world?.artifacts ?? []);
    } catch (error) {
      blockedBy = error instanceof Error ? error.message : String(error);
    }
  }
  const plan =
    production !== null && ready && blockedBy === null
      ? buildRenderPlan({ production, artifacts: world?.artifacts ?? [], timeline: timelineState, scope: { kind: "production" }, preset })
      : null;
  if (plan !== null && !plan.ok && blockedBy === null) blockedBy = plan.reason;
  const draft = production && plan?.ok ? filmDraftReason(filmReviewEvidence(production, world?.artifacts ?? [], plan.plan)) : null;
  const deliveryRefusal = (delivery: RenderPlan) => {
    if (!production || !ready) return null;
    const hold = filmDeliveryRefusal(production, delivery, world?.artifacts);
    if (hold || !plan?.ok) return hold;
    return effectExportRefusal({ production, timeline: timelineState.timeline,
      artifacts: world?.artifacts ?? [], canonical: plan.plan, delivery, states: effectStates });
  };
  const productionRefusal = plan?.ok ? deliveryRefusal(plan.plan) : null;
  /*
   * Nothing to render, said before the encode (issue 453): an empty plan is `concat=n=0`, which is
   * not a filter graph, and the coordinator would only fail it after reporting it running. The
   * Exports screen used to block here; with the screen gone (SPEC-039 T-5) the sheet does. A saved
   * record with nothing on it is, to the person, the same state as no record at all.
   */
  const nothingPlaced = plan?.ok === true && plan.plan.items.length === 0;
  if (nothingPlaced && blockedBy === null) blockedBy = plan?.ok && plan.plan.unmeasuredAudio?.length
    ? "Video audio has not been measured. Import the source video to measure it before exporting."
    : nothingOnTimeline;
  /*
   * A copy that fits a size (SPEC-038 R-76, R-77): worked out from each delivery's own length by the
   * rule the coordinator encodes with, so a film too long to fit is refused here, with the size it
   * needs, and an episode short enough still goes.
   */
  const fitsInMb = fitsIn.on ? Number(fitsIn.text) : undefined;
  const sizeTyped = fitsInMb === undefined || FitsInMbSchema.safeParse(fitsInMb).success;
  const copyOf = (delivery: RenderPlan) => fitsInMb === undefined || !sizeTyped ? null : sendCopyRate(delivery.totalSec, fitsInMb, delivery.audio.length > 0);
  const productionCopy = plan?.ok && blockedBy === null ? copyOf(plan.plan) : null;
  const sizeRefusal = !sizeTyped ? `Fits in takes ${SEND_COPY.minMb} to ${SEND_COPY.maxMb} MB` : productionCopy?.ok === false ? productionCopy.reason : null;
  const copyFrame = sendCopyFrame(PRESETS[preset].width, PRESETS[preset].height);
  const runtimeSec = plan?.ok === true ? plan.plan.totalSec : null;
  const gaps = cut?.gaps ?? 0;
  const covered = cut === null ? 0 : cut.covered;
  const shotCount = storyShotCount(production);
  const subtitleTracks = ready ? subtitleTracksOf(timelineState.timeline) : [];
  const chosenSubtitleTrack = subtitleTracks.find((track) => track.id === subtitleTrack) ?? subtitleTracks[0] ?? null;
  const subtitleChoice =
    chosenSubtitleTrack !== null && subtitleMode !== "none" ? { trackId: chosenSubtitleTrack.id, mode: subtitleMode, sidecar: sidecarFormat } : undefined;
  const speechFirst = ready ? timelineState.timeline.mix.speechFirst : true;
  const audioStatus = production && plan?.ok && blockedBy === null ? exportAudioStatus(production, plan.plan) : null;
  const reviewWarning = production && plan?.ok && preset === "review-cut" ? filmReturnWarning(production, plan.plan, world?.artifacts) : null;
  const noAudio = plan?.ok === true && plan.plan.audio.length === 0;
  const revision = ready ? timelineState.timeline.revision : null;
  const episodic = production !== null && productionShape(production.meta).isEpisodic;
  // SPEC-038 R-93–95. Watch scene already knows the exact interval. Use the
  // same window as an episode for sound, subtitles, size and delivery checks.
  const windowAction = (scope: Exclude<RenderScope, { kind: "production" }>) => {
    if (!production || !ready) return null;
    const result = buildRenderPlan({ production, artifacts: world?.artifacts ?? [], timeline: timelineState,
      scope, preset, ...(subtitleChoice ? { subtitles: subtitleChoice } : {}) });
    if (!result.ok) return <span className="fy-mono fy-exsheet__refused">{result.reason}</span>;
    const delivery = result.plan;
    const copy = copyOf(delivery);
    const refused = deliveryRefusal(delivery) ?? (copy?.ok === false ? copy.reason : null);
    const audio = exportAudioStatus(production, delivery);
    const warning = preset === "review-cut" ? filmReturnWarning(production, delivery, world?.artifacts) : null;
    const evidence = filmReviewEvidence(production, world?.artifacts ?? [], delivery);
    const episode = scope.kind === "episode";
    const target = episode ? scope.episodeId : { startFrame: scope.startFrame, endFrame: scope.endFrame };
    return <>
      {warning && <span className="fy-exsheet__refused" role="status">{warning}</span>}
      {audio && <span className="fy-exsheet__refused" role="status">
        {audio}
        {!!delivery.unmeasuredAudio?.length &&
          <span className="fy-clipmenu__note">{delivery.unmeasuredAudio.map(item => item.label).join(", ")}</span>}
      </span>}
      {refused !== null ? <span className="fy-mono fy-exsheet__refused">{refused}</span> : (
        <button type="button" className="fy-exsheet__chip" disabled={commandsDisabled || !sizeTyped || !worldId || !prodId}
          onClick={() => worldId && prodId && sizeTyped && exportCut(worldId, prodId, preset, revision, target, subtitleChoice, fitsInMb)}>
          {evidence.draftSlateFrame !== undefined ? `Export draft · slate at frame ${evidence.draftSlateFrame}`
            : evidence.draftMissingScene !== undefined ? `Export draft · scene ${evidence.draftMissingScene} missing from Picture`
            : evidence.draftReviewFrame !== undefined ? `Export draft · review scene at frame ${evidence.draftReviewFrame}`
            : episode ? "Export episode" : "Export scene"}
        </button>
      )}
    </>;
  };
  const chip = (on: boolean, label: string, pick: () => void, disabled = false) => (
    <button key={label} type="button" className="fy-exsheet__chip" aria-pressed={on} disabled={disabled} onClick={pick}>
      {label}
    </button>
  );
  const presetChips: Array<[keyof typeof PRESETS, string]> = [
    ["review-cut", `${PRESETS["review-cut"].width} × ${PRESETS["review-cut"].height} · review`],
    ["master", `${PRESETS.master.width} × ${PRESETS.master.height} · master`],
    ["vertical-master", `${PRESETS["vertical-master"].width} × ${PRESETS["vertical-master"].height} · vertical master`],
    ["social-excerpt", `${PRESETS["social-excerpt"].width} × ${PRESETS["social-excerpt"].height} · vertical`],
  ];
  const meta =
    cut === null || nothingPlaced
      ? ""
      : compact ? `${cutTime(Math.round((runtimeSec ?? cut.totalSec) * 24), 24).split(".")[0]} · ${shotCount} shots · ${gaps} gaps`
        : `${runtimeSeconds(runtimeSec ?? cut.totalSec)}${shotCount ? ` · ${covered} of ${shotCount} shot${shotCount === 1 ? "" : "s"}` : ""}${gaps > 0 ? ` · ${gaps} gap${gaps === 1 ? "" : "s"}` : ""}`;
  return (
    <EditorDialog open={open} title="Export film" subtitle={meta} onClose={onClose} width={430} labelledBy="export-sheet-title">
      <div className="fy-exsheet" data-testid="export-sheet">
        {(blockedBy !== null || productionRefusal !== null) && <div className="fy-exsheet__blocker">
          <div className="fy-exsheet__warn" role="status">{openScene?.stretch && "Whole film · "}{blockedBy ?? productionRefusal}</div>
          {blockedBy === nothingOnTimeline && (production && onPrepareAssembly && firstAssemblyScene(production)
            ? <button type="button" className="fy-exsheet__chip" onClick={onPrepareAssembly}>Prepare assembly</button>
            : <button type="button" className="fy-exsheet__chip" onClick={onClose}>Open Cut</button>)}
        </div>}
        {world && production && <FilmDeliverySource world={world} production={production} options={filmDeliveryOptions(preset, subtitleChoice, fitsInMb)} />}
        <div className="fy-exsheet__row">
          <span className="fy-exsheet__name">Format</span>
          <span className="fy-exsheet__opts">{chip(true, "H.264 · mp4", () => {})}</span>
        </div>
        <div className="fy-exsheet__row">
          <span className="fy-exsheet__name">Resolution</span>
          <span className="fy-exsheet__opts" role="group" aria-label="Resolution">
            {presetChips.map(([key, label]) => chip(preset === key, label, () => setPreset(key)))}
          </span>
        </div>
        <div className="fy-exsheet__row">
          <span className="fy-exsheet__name">Size</span>
          <span className="fy-exsheet__opts" role="group" aria-label="Size">
            {chip(!fitsIn.on, "Any", () => setFitsIn({ ...fitsIn, on: false }))}
            {chip(fitsIn.on, "Fits in", () => setFitsIn({ ...fitsIn, on: true }))}
            <input
              className="fy-exsheet__size"
              type="number"
              inputMode="numeric"
              min={SEND_COPY.minMb}
              max={SEND_COPY.maxMb}
              step={1}
              aria-label="Fits in, MB"
              value={fitsIn.text}
              disabled={!fitsIn.on}
              onChange={(event) => setFitsIn({ on: true, text: event.target.value })}
            />
            <span className="fy-mono fy-exsheet__data">MB</span>
            {productionCopy?.ok && (
              <span className="fy-mono fy-exsheet__data">{copyFrame.width} × {copyFrame.height} · {productionCopy.copy.videoKbps} kbit/s</span>
            )}
          </span>
        </div>
        <div className="fy-exsheet__row">
          <span className="fy-exsheet__name">Subtitles</span>
          <span className="fy-exsheet__opts" role="group" aria-label="Subtitle output">
            {subtitleTracks.length === 0 ? (
              <span className="fy-mono fy-exsheet__none">no subtitle track</span>
            ) : (
              (
                [
                  ["burn-in", "Burned in"],
                  ["sidecar", "Sidecar"],
                  ["burn-in+sidecar", "Both"],
                  ["none", "None"],
                ] as const
              ).map(([value, label]) => chip(subtitleMode === value, label, () => setSubtitleMode(value)))
            )}
          </span>
        </div>
        {subtitleTracks.length > 1 && (
          <div className="fy-exsheet__row">
            <span className="fy-exsheet__name">Track</span>
            <select className="fy-exsheet__select" aria-label="Subtitle track" value={chosenSubtitleTrack?.id ?? ""} onChange={(event) => setSubtitleTrack(event.target.value)}>
              {subtitleTracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name} · {track.language}
                </option>
              ))}
            </select>
          </div>
        )}
        {(subtitleMode === "sidecar" || subtitleMode === "burn-in+sidecar") && (
          <div className="fy-exsheet__row">
            <span className="fy-exsheet__name">Sidecar</span>
            <span className="fy-exsheet__opts" role="group" aria-label="Sidecar format">
              {chip(sidecarFormat === "srt", ".srt", () => setSidecarFormat("srt"))}
              {chip(sidecarFormat === "vtt", ".vtt", () => setSidecarFormat("vtt"))}
            </span>
          </div>
        )}
        <div className="fy-exsheet__row">
          <span className="fy-exsheet__name">Audio</span>
          <span className="fy-exsheet__opts" role="group" aria-label="Audio">
            {chip(speechFirst, "Stereo · ducked", () => onMix(true), !ready || commandsDisabled || noAudio)}
            {chip(!speechFirst, "Stereo · flat", () => onMix(false), !ready || commandsDisabled || noAudio)}
            {audioStatus && <span className="fy-exsheet__warn" role="status">{audioStatus}</span>}
            {plan?.ok && !!plan.plan.unmeasuredAudio?.length && <span className="fy-clipmenu__note">
              {plan.plan.unmeasuredAudio.map(item => item.label).join(", ")}
            </span>}
          </span>
        </div>
        {reviewWarning && <div className="fy-exsheet__warn" role="status">{reviewWarning}</div>}
        {sizeRefusal !== null && (
          <div className="fy-exsheet__warn" role="status">
            {sizeRefusal}
          </div>
        )}
        {draft !== null ? (
          <div className="fy-exsheet__warn" role="status">
            Draft only · {draft}
          </div>
        ) : blockedBy === null && gaps > 0 && (
          <div className="fy-exsheet__warn" role="status">
            {gaps} shot{gaps === 1 ? " has" : "s have"} no accepted take. Exporting now writes a black slate where {gaps === 1 ? "it sits" : "they sit"}.
          </div>
        )}
        {ready && openScene?.stretch && (
          <div className="fy-exsheet__episodes" role="group" aria-label="Export open scene">
            <span className="fy-mono">Scene {openScene.number} · {openScene.title}</span>
            <span className="fy-exsheet__data">Cut frames {openScene.stretch.startFrame}–{openScene.stretch.endFrame - 1}</span>
            {windowAction({ kind: "range", startFrame: openScene.stretch.startFrame, endFrame: openScene.stretch.endFrame })}
          </div>
        )}
        {episodic && production !== null && ready && (
          <div className="fy-exsheet__episodes">
            <span className="fy-exsheet__name">Episodes</span>
            {production.episodes.map((episode) => {
              // A duplicate order should never be minted (issue 947), but a person reading this
              // list still needs to tell two same-numbered rows apart at a glance.
              const duplicateOrder = production.episodes.filter((e) => e.order === episode.order).length > 1;
              return (
                <div key={episode.id} className="fy-exsheet__episode">
                  <span className="fy-mono">
                    {duplicateOrder && <span className="fy-dot fy-dot--warn" title="Duplicate number" />}
                    {String(episode.order).padStart(2, "0")}
                  </span>
                  <span className="fy-exsheet__eptitle">{episode.release?.title ?? episode.title}</span>
                  {windowAction({ kind: "episode", episodeId: episode.id })}
                </div>
              );
            })}
          </div>
        )}
        {production && worldId && <PublicationExport worldId={worldId} production={production} world={world} preset={preset} disabled={commandsDisabled} expanded={playable} />}
        {/* What it made is listed on Publish's Made, and a running render in Activity (design turn 276 rule 7). */}
      </div>
      <div className="fy-exsheet__foot">
        <span className="fy-mono"><span className="fy-cut-export-desktop">renders locally · no provider call</span><span className="fy-cut-export-compact">{meta}</span></span>
        <span className="fy-h1row__push" />
        <button type="button" className="fy-libpick__cancel" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="fy-libpick__confirm"
          data-primary="true"
          disabled={blockedBy !== null || productionRefusal !== null || sizeRefusal !== null || !worldId || !prodId || commandsDisabled}
          onClick={() => {
            if (blockedBy !== null || productionRefusal !== null || sizeRefusal !== null || !worldId || !prodId || commandsDisabled) return;
            exportCut(worldId, prodId, preset, revision, undefined, subtitleChoice, fitsInMb);
            onClose();
          }}
        >
          {draft !== null ? "Export draft" : gaps > 0 ? "Export with gaps" : "Export film"}
        </button>
      </div>
    </EditorDialog>
  );
}

// ---- The song clock's export view -------------------------------------------

/**
 * Everything the Exports pane needed to say, decided in one place (issue 283, design 60c). The
 * pane is gone — delivery is the editor's export sheet (SPEC-039 T-5) — but the Cut still reads
 * this view to know which clock a production is on and whether its master is measured.
 *
 * Three review rounds found the same class of defect: a state the screen had not enumerated,
 * falling through a ternary to a number or a sentence belonging to a different state -- the
 * scene-order runtime printed beside "there is no timeline", every missing second called
 * "labelled black" when only slates carry labels, a shot anchored nowhere omitted from the film
 * and from the warning. Each was fixed where it appeared, and the next round found another.
 *
 * So the states are named once, exhaustively, and the runtime, the block and the wording are all
 * derived from the same value. A state that is not in this union cannot be rendered, and a
 * sentence cannot outlive the condition it was written for.
 */
type ExportView =
  | { kind: "scene-order" }
  | { kind: "unavailable"; reason: string }
  | { kind: "no-track" }
  | { kind: "unmeasured" }
  | { kind: "silent"; durationSec: number }
  | { kind: "spine"; cut: ReturnType<typeof deriveSpineCut> };

export function exportViewFor(
  world:
    | { artifacts: readonly { id: string; production?: string | null; mediaInfo?: { durationSec: number; hasAudio: boolean } }[] }
    | null
    | undefined,
  production: ProductionBundle | null | undefined,
): ExportView {
  const spine = production?.spine;
  if (!production || !spine || !world) return { kind: "scene-order" };
  const reason = legacyArtifactScopeRefusal(production, world.artifacts);
  if (reason !== null) return { kind: "unavailable", reason };
  const track = world.artifacts.find((a) => a.id === spine.trackArtifactId);
  // A spine naming an artifact this world does not have is not the same as one nobody measured:
  // the coordinator has no path to probe, so no export can succeed and none should be offered.
  if (track === undefined) return { kind: "no-track" };
  if (track.mediaInfo === undefined) return { kind: "unmeasured" };
  // Measured is not usable. A track with no audio stream refuses every preset in the coordinator.
  if (!track.mediaInfo.hasAudio) return { kind: "silent", durationSec: track.mediaInfo.durationSec };
  return { kind: "spine", cut: deriveSpineCut(production, spine, track.mediaInfo.durationSec) };
}
