import { productionModel, resolveModel, worldModel } from "../components/dispatch-bar.js";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  MAX_ACTIVE_LOCATION_VIEWS,
  designatedCompilation,
  normalizeViewName,
  pickableArtifacts,
  stagedReferenceKey,
  orderedLocationViews,
  panelMapPhrase,
  worldImageReferences,
  type Job,
  type LocationView,
  type ReferenceKit,
  type ReviewDecision,
  type SizeTier,
  type Take,
  type WorldBundle,
} from "@arke-studio/contracts";
import { GenerationDialog } from "../components/generation-dialog.js";
import { ImageDialog } from "../components/image-dialog.js";
import { PageSheet } from "../components/page-sheet.js";
import { ReferencePickerBody, type PickerSource } from "../components/reference-picker.js";
import { NO_VIEW_REFERENCES, ViewReferencePicker, ViewReferenceRows, viewReferenceAsk, type ViewReferenceDraft } from "../components/view-references.js";
import { Button, Callout, cx } from "../components/ui.js";
import { ImageMark, Upload } from "../components/icons.js";
import { Loading } from "../components/loading.js";
import { useOpenWorldGuard, useSheet } from "../lib/selectors.js";
import { shortDate } from "../lib/format.js";
import {
  acceptLocationView,
  attachCharacterLook,
  clearLocationViewUpload,
  generateLocationView,
  clearStagedReference,
  importLocationViewCandidate,
  importLocationViewFromArtifact,
  pickStagedReference,
  rejectReferenceTake,
  useLocationViewUpload,
  useStore,
} from "../lib/store.js";

const UPLOAD_UNAVAILABLE = "Upload is available in the desktop app";

/** One picture waiting on a name, whether or not a take was ever recorded for it. */
export type PendingLocationView = {
  /** Unique across both sources; the key the naming state is held under. */
  key: string;
  /** World-relative path to the bytes on screen. */
  path: string;
  /** What Accept sends. A candidate is accepted by filename and recovers its take first. */
  selection: { source: "take"; takeId: string } | { source: "candidate"; file: string };
  /** Present only when a take exists: a rejection is a decision recorded against one. */
  takeId: string | null;
  /** What the generation asked this angle to be called; the name field opens on it. */
  proposedName: string;
  model: string;
  referenceNote: string;
  /** Newest first, and the download name's last resort. */
  at: string;
  sourceId: string;
};

/** A historical anchor is proved by the saved request, never by today's accepted kit. */
function locationReferenceNote(params: Record<string, unknown>, references: unknown, sheetId: string): string {
  const carried = Array.isArray(references) ? references.filter((file): file is string => typeof file === "string" && file.length > 0) : [];
  const provenance = params["provenance"];
  const anchor = provenance !== null && typeof provenance === "object" && "anchorFile" in provenance ? provenance.anchorFile : undefined;
  if (typeof anchor === "string" && anchor.length > 0 && carried.includes(`references/${sheetId}/${anchor}`)) {
    return "anchored to the establishing view";
  }
  return carried.length > 0 ? "other references attached" : "no references recorded";
}

/**
 * Everything this location has waiting on a name.
 *
 * Two sources, deliberately one list. A generated view lands in `candidates/` and becomes a take
 * when its job finalizes, so a finalization that never ran — v0.5.0 recorded no take for a
 * location view and reported complete (issue 274) — leaves a picture somebody paid for that the
 * screen could not see and no retry would ever reach. Reading the loose candidates back puts it
 * where every other candidate is, and accepting one records the take its job always owed.
 *
 * Only candidates a succeeded job actually landed: a file with no generation behind it has no
 * provenance to record, and offering it would be offering an Accept that could only refuse. A
 * finalization still pending is skipped too — it is about to become a take of its own.
 */
export function pendingLocationViews(
  world: {
    referenceTakes: readonly Take[];
    referenceReviews: readonly ReviewDecision[];
    referenceCandidates: Readonly<Record<string, readonly string[]>>;
  },
  jobs: readonly Job[],
  worldId: string,
  sheetId: string,
): PendingLocationView[] {
  const rows: PendingLocationView[] = [];
  for (const take of world.referenceTakes) {
    if (take.kind !== "location-view" || take.reference?.sheetId !== sheetId || take.params["positionPicture"] !== undefined) continue;
    if (world.referenceReviews.some((review) => review.takeId === take.id)) continue;
    const proposed = take.params["locationView"] as { name?: string } | undefined;
    rows.push({
      key: `take:${take.id}`,
      path: `references/${sheetId}/takes/${take.id}/${take.media ?? ""}`,
      selection: { source: "take", takeId: take.id },
      takeId: take.id,
      proposedName: proposed?.name ?? "",
      model: take.model,
      referenceNote: locationReferenceNote(take.params, take.references, sheetId),
      at: take.completedAt ?? take.dispatchedAt,
      sourceId: take.id,
    });
  }
  const recorded = new Set(world.referenceTakes.map((take) => take.jobId));
  for (const path of world.referenceCandidates[sheetId] ?? []) {
    const job = jobs.find(
      (candidate) =>
        candidate.worldId === worldId &&
        candidate.status === "succeeded" &&
        candidate.target.kind === "location-view-candidate" &&
        candidate.params["positionPicture"] === undefined &&
        candidate.finalization?.status !== "pending" &&
        !recorded.has(candidate.id) &&
        candidate.landedFiles?.includes(path) === true,
    );
    if (!job) continue;
    const proposed = job.params["locationView"] as { name?: string } | undefined;
    const file = path.slice(path.lastIndexOf("/") + 1);
    rows.push({
      key: `candidate:${path}`,
      path,
      selection: { source: "candidate", file },
      takeId: null,
      proposedName: proposed?.name ?? "",
      model: job.model,
      referenceNote: locationReferenceNote(job.params, job.params["references"], sheetId),
      at: job.updatedAt,
      sourceId: file.replace(/\.[^.]+$/, ""),
    });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** The picker belongs to the host, so in the browser there is nothing to open. */
function canPickFiles(): boolean {
  return typeof window !== "undefined" && window.arke !== undefined;
}

/**
 * The pictures a view can be taken from the world by (issue 3372): the rows the generation
 * dialog's own picker draws from the open world, under the same names and groups, kept to those
 * filed as artifacts. A view from the world is named by its artifact id and checked against the
 * bytes that were filed, so a kit file or a take, which has no such record, is not offered.
 */
export function filedPictureSources(world: WorldBundle): PickerSource[] {
  const filed = new Map(pickableArtifacts(world.artifacts).map((artifact) => [`artifacts/${artifact.file}`, artifact.id]));
  return worldImageReferences(world).flatMap((source): PickerSource[] => {
    const artifactId = filed.get(source.file);
    return artifactId === undefined ? [] : [{
      key: `artifact:${artifactId}`, kind: "image", name: source.name, imagePath: source.file,
      meta: source.group, group: source.group, durationSec: 0, pick: { source: "artifact", artifactId },
    }];
  });
}

/**
 * The head a location's Reference and Plan tabs share: the place's name, one line under it that
 * the tab writes, and the tabs with the one being read drawn as where you are.
 */
export function LocationHeader({ worldId, sheetId, name, line, active }: {
  worldId: string;
  sheetId: string;
  name: string;
  line: string;
  active: "reference" | "plan";
}) {
  const navigate = useNavigate();
  const tab = (id: "reference" | "plan", label: string) => active === id
    ? <span className="fy-seg__item fy-seg__item--active">{label}</span>
    : <button type="button" className="fy-seg__item" onClick={() => navigate(`/w/${worldId}/locations/${sheetId}/${id}`)}>{label}</button>;
  return (
    <header className="fy-character-head">
      <div>
        <h1>{name}</h1>
        <p>{line}</p>
      </div>
      <span className="fy-character-head__push" />
      <nav className="fy-seg fy-location-tabs">
        <button type="button" className="fy-seg__item" onClick={() => navigate(`/w/${worldId}/locations/${sheetId}`)}>
          Overview
        </button>
        {tab("reference", "Reference")}
        {tab("plan", "Plan")}
      </nav>
    </header>
  );
}

/**
 * The location Reference tab (issue 243, design turn 57): accepted views on the left, the sheet they
 * compose on the right.
 *
 * The two panes are one fact shown twice on purpose. The left is what you can act on — accept,
 * replace, add — and the right is what a shot will actually carry. Keeping them apart is what
 * makes "the sheet is assembled, never generated" visible: the right pane never has a button.
 */
export function LocationReferenceScreen() {
  const { worldId, sheetId } = useParams();
  const { state } = useStore();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const upload = useLocationViewUpload()[sheetId ?? ""];
  const [naming, setNaming] = useState<{
    key: string;
    name: string;
    confirmReplace: boolean;
    /** Promote this candidate to panel 1. Only ever a choice once there is a panel 1 to displace. */
    asEstablishing: boolean;
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [choosingPicture, setChoosingPicture] = useState(false);
  const [replacingEstablishing, setReplacingEstablishing] = useState(false);
  const [angle, setAngle] = useState("");
  const [typedAngleName, setAngleName] = useState<string | null>(null);
  const [count, setCount] = useState(2);
  // What the new view is drawn from besides the place's own view (issue 3456), and whether its
  // picker has the dialog's frame.
  const [drawn, setDrawn] = useState<ViewReferenceDraft>(NO_VIEW_REFERENCES);
  const [choosingReference, setChoosingReference] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  // The scene dialog's `Add a plate` door lands here with the scene named (SPEC-044 R-18): each
  // view then offers one press that makes it that scene's plate, the same attachment the dialog's
  // own cards make.
  const [searchParams] = useSearchParams();
  const preset = (() => {
    const [scope, productionId, sceneId] = (searchParams.get("attach") ?? "").split(":");
    const scene = scope === "scene" ? world?.productions.find((production) => production.meta.id === productionId)?.scenes.find((candidate) => candidate.id === sceneId) : undefined;
    return scene !== undefined && productionId !== undefined && sceneId !== undefined ? { productionId, sceneId, number: scene.number } : null;
  })();
  const [choice, setChoice] = useState<{ modelId?: string; tier?: SizeTier }>(() => {
    const modelId = productionModel(state, preset?.productionId, "image");
    return modelId ? { modelId } : {};
  });
  // A landed upload says itself — the candidate appears below. What it must not do is linger,
  // or the next press of Upload would find the slot already occupied and go quietly dead.
  useEffect(() => {
    if (sheetId && upload?.status === "landed") clearLocationViewUpload(sheetId);
  }, [upload?.status, sheetId]);
  if (!world || !sheet || !sheetId || !worldId) return null;

  const kit: ReferenceKit | null = world.referenceKits.find((k) => k.sheetId === sheetId) ?? null;
  const views: LocationView[] = kit ? orderedLocationViews(kit) : [];
  const superseded = (kit?.locationViews ?? []).filter((view) => view.status === "superseded");
  const compilation = kit ? designatedCompilation(kit) : null;
  const sheetFile = compilation?.format === "location-sheet" ? compilation.file : null;
  const full = views.length >= MAX_ACTIVE_LOCATION_VIEWS;
  // One slot for both ways in, since both answer in the same report: either in flight holds both
  // buttons, and only the one pressed says so.
  const uploading = upload?.status === null;
  const takingFromWorld = uploading && upload?.from === "world";
  const canUpload = canPickFiles();
  const pictures = choosingPicture ? filedPictureSources(world) : [];

  const pending = pendingLocationViews(world, state?.app.jobs ?? [], worldId, sheetId);

  // The name the user is typing against the names already taken. Folded the same way the
  // contract folds them, so the screen cannot say "free" about a name the write will refuse.
  const collides = (name: string) =>
    views.some((view) => normalizeViewName(view.name) === normalizeViewName(name));
  const establishing = views.length === 0;
  // Until the person types, the first view of a place is already called what its dialog is titled.
  // As a placeholder `Establishing view` read as a name given while Generate stayed disabled for
  // the lack of one (issue 3165); as a value it is the name sent, and emptying it still asks.
  // Every later angle opens empty for a name of its own.
  const angleName = typedAngleName ?? (establishing ? "Establishing view" : "");
  // What the request will carry, by the rule the coordinator builds it with (`viewCarries`): the
  // establishing view first, unless this view is to be the establishing one.
  const viewModel = resolveModel(state, "image", choice.modelId, worldModel(state, "image")).model;
  const anchorFile = establishing || replacingEstablishing ? undefined : views[0]?.file;
  const stagedView = world.stagedReferences[stagedReferenceKey("location-view", sheetId)] ?? null;
  const ask = viewReferenceAsk(drawn, sheetId, anchorFile, viewModel, stagedView);

  return (
    <div data-screen="location-reference">
      <LocationHeader worldId={worldId} sheetId={sheetId} name={sheet.name} line={`${sheet.status} · location reference set`} active="reference" />
      <main className={cx("fy-locref", !sheetFile && "fy-locref--uncompiled")}>
        <section className="fy-locref__views">
          {views.length > 0 && <div className="fy-locref__sechead">
            <h2>Accepted views</h2>
            <span className="fy-mono">
              {views.length} of {MAX_ACTIVE_LOCATION_VIEWS}
            </span>
          </div>}

          {views.length > 0 && <div className="fy-locref__gallery">
            {views.map((view, index) => (
              <article key={view.id} className={cx("fy-locref__view", index === 0 && "fy-locref__view--establishing")}>
                <div className="fy-locref__viewimage fy-imghost">
                  <ImageDialog
                    worldSlug={world.meta.slug}
                    path={`references/${sheetId}/${view.file}`}
                    label={`${sheet.name}: ${view.name}`}
                    title={sheet.name}
                    subtitle={view.name}
                    triggerLabel={`View larger: ${view.name}`}
                    closeLabel="Close view"
                    triggerClassName="fy-locref__zoom"
                    triggerRadius={6}
                    download
                    downloadName={`${sheet.name} ${view.name}`}
                  />
                </div>
                <div className="fy-locref__viewfoot">
                  <div className="fy-locref__viewhead">
                    <span className="fy-locref__panel fy-mono">PANEL {String(index + 1).padStart(2, "0")}</span>
                    <h3 title={view.name}>{view.name}</h3>
                    {/* The establishing view is what the sheet opens on and the dialog's Kit card; a scene pins another angle, never that one (codex round 4). */}
                    {preset !== null && index !== 0 && !(kit?.looks ?? []).some((look) => look.id === view.id && look.attachedTo?.kind === "scene" && look.attachedTo.productionId === preset.productionId && look.attachedTo.sceneId === preset.sceneId) ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => attachCharacterLook(worldId, sheetId, view.id, { kind: "scene", productionId: preset.productionId, sceneId: preset.sceneId })}
                      >
                        Use in scene {preset.number}
                      </Button>
                    ) : null}
                    {index === 0 && (
                      // Panel 1 is the anchor every other angle was generated against, so replacing it
                      // is the one generation that is deliberately *not* anchored to anything.
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setAngleName(view.name);
                          setReplacingEstablishing(true);
                          setAdding(true);
                        }}
                      >
                        Replace
                      </Button>
                    )}
                  </div>
                  <p className="fy-mono">
                    accepted {shortDate(view.acceptedAt)} · sheet v{view.sheetVersion} · look v
                    {view.artDirectionVersion}
                  </p>
                </div>
              </article>
            ))}
          </div>}

          {superseded.length > 0 && (
            <p className="fy-locref__superseded">
              {superseded.length} superseded view{superseded.length === 1 ? "" : "s"} kept — every take is still on
              disk.
            </p>
          )}

          {pending.length > 0 && (
            <section className="fy-locref__pending">
              <h3>A view is waiting on you</h3>
              {pending.map((candidate) => {
                const active = naming?.key === candidate.key ? naming : null;
                const rejectable = candidate.takeId;
                const name = active?.name ?? candidate.proposedName;
                const clash = name.trim() !== "" && collides(name);
                return (
                  <div key={candidate.key} className="fy-locref__candidate">
                    <span className="fy-locref__status fy-mono">UNREVIEWED</span>
                    {/* Unnamed until it is accepted, so a candidate saves under the take that
                        made it — deterministic, and it says which one it was. */}
                    <div className="fy-locref__candidateimage fy-imghost">
                      <ImageDialog
                        worldSlug={world.meta.slug}
                        path={candidate.path}
                        label={name || "Candidate view"}
                        title={sheet.name}
                        subtitle={name || "Candidate view"}
                        triggerLabel={`View larger candidate: ${name || "unnamed view"}`}
                        closeLabel="Close candidate view"
                        triggerClassName="fy-locref__zoom"
                        triggerRadius={6}
                        download
                        downloadName={name.trim() || `${sheet.name} candidate view ${candidate.sourceId}`}
                      />
                    </div>
                    <span className="fy-locref__note">Select the image to view larger</span>
                    <p className="fy-mono">
                      {candidate.model} · {candidate.referenceNote}
                    </p>
                    <label className="fy-locref__namefield">
                      <span>Name this view</span>
                      <input
                        type="text"
                        value={name}
                        maxLength={80}
                        placeholder={establishing ? "Establishing view" : "Reverse angle"}
                        onChange={(event) =>
                          setNaming({
                            key: candidate.key,
                            name: event.target.value,
                            confirmReplace: false,
                            asEstablishing: active?.asEstablishing ?? false,
                          })
                        }
                      />
                    </label>
                    {clash && !active?.confirmReplace && (
                      <Callout tone="warning" title={`Replace “${name.trim()}”?`}>
                        <p>This location already has an active view by that name.</p>
                        <Button
                          variant="secondary"
                          hint="The old view becomes superseded and keeps its place in history."
                          onClick={() =>
                            setNaming({
                              key: candidate.key,
                              name,
                              confirmReplace: true,
                              asEstablishing: active?.asEstablishing ?? false,
                            })
                          }
                        >
                          Replace it
                        </Button>
                      </Callout>
                    )}
                    {!establishing && (
                      // Offered rather than inferred. A replacement for panel 1 is usually named
                      // the same thing as the view it replaces, and a screen that read the name
                      // to decide would silently promote an angle that merely shared a word.
                      <label className="fy-locref__establishing">
                        <input
                          type="checkbox"
                          checked={active?.asEstablishing ?? false}
                          onChange={(event) =>
                            setNaming({
                              key: candidate.key,
                              name,
                              confirmReplace: active?.confirmReplace ?? false,
                              asEstablishing: event.target.checked,
                            })
                          }
                        />
                        <span>Make this the establishing view — it moves to panel 1</span>
                      </label>
                    )}
                    <div className="fy-locref__candidateactions">
                      <Button
                        variant="primary"
                        disabled={name.trim() === "" || (clash && !active?.confirmReplace) || (full && !clash)}
                        title={
                          full && !clash
                            ? `${MAX_ACTIVE_LOCATION_VIEWS} active views is the ceiling — replace one by name instead`
                            : undefined
                        }
                        onClick={() => {
                          acceptLocationView(worldId, sheetId, candidate.selection, {
                            name: name.trim(),
                            ...(establishing || active?.asEstablishing ? { establishing: true } : {}),
                            ...(clash ? { replaceExistingName: true } : {}),
                          });
                          setNaming(null);
                        }}
                      >
                        Accept
                      </Button>
                      {/* A rejection is a decision recorded against a take, so it is offered on
                          the candidates that have one. A loose candidate is answered by accepting
                          it — that is what records the take in the first place. */}
                      {rejectable !== null && (
                        <Button variant="ghost" onClick={() => rejectReferenceTake(worldId, rejectable, "environment")}>
                          Reject
                        </Button>
                      )}
                    </div>
                    <p className="fy-locref__note">
                      {rejectable !== null
                        ? "Accepting rebuilds the location sheet. Rejecting records the decision and changes nothing else — the take is kept either way."
                        : "Accepting rebuilds the location sheet."}
                    </p>
                  </div>
                );
              })}
            </section>
          )}

          {full && (
            <Callout tone="warning" title={`${MAX_ACTIVE_LOCATION_VIEWS} active views`}>
              <p>
                One place, {MAX_ACTIVE_LOCATION_VIEWS} angles — past that a sheet stops being read as one room. Replace
                a view by name rather than adding a seventh.
              </p>
            </Callout>
          )}

          {/* The form is the standard dialog now (design 66) — the page keeps the candidates and
              the naming that accepts them, so the offer is still answered in one place. */}
          <div className="fy-locref__add">
            <Button ref={addRef} disabled={full} onClick={() => setAdding(true)}>
              {establishing ? "Generate" : "Add a view"}
            </Button>
            <Button
              variant="outline"
              title={!canUpload ? UPLOAD_UNAVAILABLE : undefined}
              disabled={!canUpload || uploading || full}
              onClick={() => importLocationViewCandidate(worldId, sheetId)}
            >
              {uploading && !takingFromWorld ? <Loading inline size={13} /> : <Upload />}
              {uploading && !takingFromWorld ? "Uploading…" : "Upload"}
            </Button>
            {/* A picture the world already holds (issue 3372). Nothing opens on the computer, so
                unlike Upload this works from a paired phone. */}
            <Button variant="outline" disabled={uploading || full} onClick={() => setChoosingPicture(true)}>
              {takingFromWorld ? <Loading inline size={13} /> : <ImageMark />}
              {takingFromWorld ? "Adding…" : "From the world"}
            </Button>
            {!establishing && <span className="fy-locref__note">anchored to the establishing view</span>}
          </div>
          {choosingPicture && (
            <PageSheet open headless title="Choose a picture" onClose={() => setChoosingPicture(false)} className="fy-picture-sheet">
              <ReferencePickerBody
                mode="slot"
                only="image"
                budget="none"
                model={null}
                worldSlug={world.meta.slug}
                title="Choose a picture"
                confirm={{ label: "Add as a view" }}
                carried={[]}
                session={[]}
                world={pictures}
                {...(pictures.length === 0 ? { note: "No pictures in this world" } : {})}
                onChoose={(pick) => {
                  if (pick.source === "artifact") importLocationViewFromArtifact(worldId, sheetId, pick.artifactId);
                  setChoosingPicture(false);
                }}
                onClose={() => setChoosingPicture(false)}
              />
            </PageSheet>
          )}
          <GenerationDialog
            open={adding}
            onClose={() => {
              setAdding(false);
              setReplacingEstablishing(false);
              setChoosingReference(false);
            }}
            returnFocus={addRef}
            title={establishing || replacingEstablishing ? "Generate the establishing view" : "Add a view"}
            lede={
              establishing || replacingEstablishing
                ? `${sheet.name} · establishing view`
                : `${sheet.name} · anchored to the establishing view`
            }
            promptLabel="Where is the camera?"
            prompt={angle}
            onPrompt={setAngle}
            promptPlaceholder="from the seaward stair looking back"
            // Optional, and genuinely so: the brief is composed from the sheet, its look and this
            // angle's name. This box only adds a camera position to it.
            promptOptional
            promptHint="Optional. The place, its look and the angle's name are sent whether or not you write here."
            worldSlug={world.meta.slug}
            reference={stagedView}
            referenceTarget={{ worldId: world.meta.worldId, key: stagedReferenceKey("location-view", sheetId), origin: world.stagedReferenceOrigins[stagedView ?? ""]?.worldName }}
            referenceHint="Optional. A photograph or a plate of the place to work from. The establishing view goes first, so this rides only where the model has room for a second image."
            {...(ask.stagedDropped !== undefined ? { referenceDropped: ask.stagedDropped } : {})}
            onAttachReference={() => pickStagedReference(worldId, stagedReferenceKey("location-view", sheetId))}
            worldReferences={{ world, model: viewModel, onChoose: (file) => pickStagedReference(worldId, stagedReferenceKey("location-view", sheetId), file) }}
            onClearReference={() => clearStagedReference(worldId, stagedReferenceKey("location-view", sheetId))}
            extra={
              <>
                <label className="fy-locref__namefield">
                  <span>What is this angle called?</span>
                  <input
                    type="text"
                    value={angleName}
                    maxLength={80}
                    {...(establishing ? {} : { placeholder: "Reverse angle" })}
                    onChange={(event) => setAngleName(event.target.value)}
                  />
                </label>
                {/*
                  What rides, before the press (issue 3456). The dialog said only "anchored to the
                  establishing view", and a view that needed a second place's picture, with the
                  words for what each one was there for, could not be asked for at all.
                */}
                <ViewReferenceRows world={world} sheetId={sheetId} anchorFile={anchorFile} model={viewModel} staged={stagedView}
                  draft={drawn} onDraft={setDrawn} onAdd={() => setChoosingReference(true)} />
              </>
            }
            {...(choosingReference
              ? {
                  panel: <ViewReferencePicker world={world} sheetId={sheetId} anchorFile={anchorFile} draft={drawn}
                    onChoose={(file) => { setDrawn({ ...drawn, named: [...drawn.named, { file, gives: "" }] }); setChoosingReference(false); }}
                    onClose={() => setChoosingReference(false)} />,
                  onPanelClose: () => setChoosingReference(false),
                }
              : {})}
            workflow="location-view"
            referenceImages={ask.carried}
            count={count}
            onCount={setCount}
            choice={choice}
            onChoice={setChoice}
            submitLabel="Generate"
            submitDisabled={angleName.trim() === "" || ask.incomplete}
            {...(angleName.trim() === ""
              ? { why: "An angle needs a name — it is what the view is called once you accept it." }
              : ask.incomplete
                ? { why: "Each picture needs what it gives." }
                : {})}
            onSubmit={() => {
              generateLocationView(
                worldId,
                sheetId,
                {
                  name: angleName.trim(),
                  ...(angle.trim() ? { prompt: angle.trim() } : {}),
                  count,
                  ...(establishing || replacingEstablishing ? { establishing: true } : {}),
                  ...(ask.references !== undefined ? { references: ask.references } : {}),
                },
                { ...(choice.modelId ? { modelId: choice.modelId } : {}), ...(choice.tier ? { tier: choice.tier } : {}) },
              );
              setAdding(false);
              setReplacingEstablishing(false);
              setAngle("");
              setAngleName(null);
              setDrawn(NO_VIEW_REFERENCES);
            }}
          />

          {upload?.status === "failed" && (
            <p className="fy-locref__note fy-locref__note--warn">{upload.reason ?? "The view was not added."}</p>
          )}
        </section>

        {sheetFile && <section className="fy-locref__sheet">
          <div className="fy-locref__sechead">
            <h2>Location sheet</h2>
            <span className="fy-mono">assembled here, not generated</span>
          </div>
          <div className="fy-locref__compilation fy-imghost">
            <ImageDialog
              worldSlug={world.meta.slug}
              path={`references/${sheetId}/${sheetFile}`}
              label={`${sheet.name} location sheet`}
              title={sheet.name}
              subtitle="location sheet"
              triggerLabel={`View larger location sheet for ${sheet.name}`}
              closeLabel="Close location sheet"
              triggerClassName="fy-locref__sheetimage"
              triggerRadius={6}
              download
              downloadName={`${sheet.name} location sheet`}
            />
          </div>
          <p className="fy-mono">{sheetFile}</p>
          {/* The same function dispatch composes the preamble from, so what this promises and
              what a request states cannot drift into disagreeing. Only a frame of a place with
              several views takes the sheet: a clip takes the establishing view, and so does
              every shot of a place with one, whose panel label would locate nothing (issue 3194). */}
          <div className="fy-locref__carries">
            <span className="fy-mono">WHAT A SHOT CARRIES</span>
            {views.length > 1 ? (
              <>
                <p>Frame · {panelMapPhrase(views.map((view) => view.name))}</p>
                <p>Clip · {views[0]!.name}</p>
              </>
            ) : views[0] && <p>{views[0].name}</p>}
          </div>
        </section>}
      </main>
    </div>
  );
}
