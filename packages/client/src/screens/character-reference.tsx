import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  bodyReferenceLook,
  compilationIsStale,
  designatedCompilation,
  lookCarries,
  mainPhotoFor,
  MAX_IMAGE_PREVIEWS,
  stagedReferenceKey,
  type CharacterLook,
  type ManifestModel,
  type ProductionBundle,
  type ReferenceKit,
  type ReviewDecision,
  type SizeTier,
  type Sheet,
  type Take,
} from "@arke-studio/contracts";
import { resolveModel, worldModel } from "../components/dispatch-bar.js";
import { authoredPrompt, GenerationDialog } from "../components/generation-dialog.js";
import { Portrait, sheetPortraitPath } from "../components/portrait.js";
import { Button, Callout, Checkbox, IconButton, cx } from "../components/ui.js";
import { ImageMark, Upload } from "../components/icons.js";
import { Loading } from "../components/loading.js";
import { ImageDialog } from "../components/image-dialog.js";
import { ImageDownload } from "../components/image-actions.js";
import { CharacterLookImport } from "../components/character-look-import.js";
import { LookCompare } from "../components/look-compare.js";
import { DropTarget, useFileDrop } from "../components/file-drop.js";
import { StudioPictureSheet, StudioPicturePicker } from "../components/staged-reference-picker.js";
import { useOpenWorldGuard, useSheet } from "../lib/selectors.js";
import { sceneCast } from "./scene-workspace/cast-picker.js";
import { isRemoteSession } from "../lib/remote-session.js";
import {
  acceptCharacterLook,
  acceptCharacterSheet,
  attachCharacterLook,
  chooseAnchor,
  clearCharacterSheetAcceptance,
  clearMainPhotoAcceptance,
  dropCharacterSheet,
  dropMainPhoto,
  dropMainPhotoCandidate,
  generateCharacterLooks,
  generateCharacterSheet,
  generateMainPhoto,
  hostCanAttach,
  importCharacterSheet,
  importMainPhoto,
  importMainPhotoCandidate,
  clearStagedReference,
  pickStagedReference,
  promoteCharacterLook,
  rejectReferenceTake,
  renameSavedLook,
  setCharacterBodyReference,
  subscribeLookRename,
  subscribeQueueResults,
  useCharacterSheetAcceptance,
  useMainPhotoAcceptance,
  useStore,
} from "../lib/store.js";

function CharacterSheetPreview({
  worldSlug,
  path,
  characterName,
}: {
  worldSlug: string;
  path: string;
  characterName: string;
}) {
  return (
    <ImageDialog
      worldSlug={worldSlug}
      path={path}
      label={`${characterName} character sheet`}
      title={characterName}
      subtitle="character sheet"
      triggerLabel={`View larger character sheet for ${characterName}`}
      closeLabel="Close character sheet"
      triggerClassName="fy-character-sheet-preview"
      triggerRadius={0}
      dialogClassName="fy-character-sheet-dialog"
      download
      downloadName={`${characterName} character sheet`}
    />
  );
}

export function CharacterHeader({ active }: { active: "reference" | "looks" | "voice" }) {
  const { worldId, sheetId } = useParams();
  const navigate = useNavigate();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const kit = world?.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  const photo = kit ? mainPhotoFor(kit) : null;
  return (
    <header className="fy-character-head">
      <span className="fy-character-head__avatar">
        <Portrait
          worldSlug={world?.meta.slug}
          path={
            photo && sheetId
              ? `references/${sheetId}/${photo.file}`
              : sheetId
                ? sheetPortraitPath(sheetId)
                : ""
          }
          label=""
          radius={99}
        />
      </span>
      <div className="fy-character-head__name">
        <h1>{sheet?.name ?? "Character"}</h1>
        <p>{sheet?.role ?? "Character"}</p>
      </div>
      <span className="fy-character-head__push" />
      <nav className="fy-seg fy-character-tabs" aria-label="Character pages">
        <button
          type="button"
          className="fy-seg__item"
          onClick={() => navigate(`/w/${worldId}/cast/${sheetId}`)}
        >
          Overview
        </button>
        <button
          type="button"
          className={cx("fy-seg__item", active === "reference" && "fy-seg__item--active")}
          aria-current={active === "reference" ? "page" : undefined}
          onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/kit`)}
        >
          Reference
        </button>
        <button
          type="button"
          className={cx("fy-seg__item", active === "looks" && "fy-seg__item--active")}
          aria-current={active === "looks" ? "page" : undefined}
          onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/looks`)}
        >
          More looks
        </button>
        <button
          type="button"
          className={cx("fy-seg__item", active === "voice" && "fy-seg__item--active")}
          aria-current={active === "voice" ? "page" : undefined}
          onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/voice`)}
        >
          Voice
        </button>
      </nav>
    </header>
  );
}

export function mainPhotoPromptFor(sheet: Sheet | null | undefined): string {
  if (!sheet) return "";
  const appearance = sheet.sections.find((section) => section.heading.toLowerCase() === "appearance")?.body.trim();
  const role = sheet.role?.trim();
  return [
    `A clear, grounded head-and-shoulders identity portrait of ${sheet.name}.`,
    role ? `Role: ${role}.` : null,
    appearance ? `Preserve these visible traits: ${appearance}` : "Use the character sheet's established physical identity.",
    "Restrained neutral expression, no text or montage.",
  ]
    .filter((part): part is string => part !== null)
    .join(" ");
}

/**
 * The image model this screen is actually on — the bar's answer, not a second opinion. These
 * hosts gate references and prompts on it, and resolving it differently from the bar meant the
 * screen could compute "no references" against one model while submitting another.
 */
function shownImageModel(state: ReturnType<typeof useStore>["state"], chosenId?: string): ManifestModel | null {
  return resolveModel(state, "image", chosenId, worldModel(state, "image")).model;
}

/**
 * What the chosen model carries on an identity-dependent surface. Read from the choice rather
 * than the routed default, because the whole point of choosing is that the answer changes — and
 * a model that carries nothing must be refused here, not discovered at dispatch.
 */
function carriesIdentity(model: ManifestModel | null): boolean {
  return referenceBudget(model) > 0;
}

/**
 * How many images this model will actually carry — the coordinator's `referenceBudgetFor`, read
 * on this side so the dialog can say what the request would drop.
 *
 * Identity is never displaced (`withStaged`): what a surface must carry goes first, and a staged
 * reference rides only in the room left after it. On a one-slot model that room is nobody's, and
 * the screen owes that clause before the press rather than after the spend.
 */
function referenceBudget(model: ManifestModel | null): number {
  return model === null || model.unverified === true ? 0 : model.accepts.referenceImages;
}

/** The refusal for a staged reference the request will leave behind, or undefined when it rides. */
function droppedReference(model: ManifestModel | null, carried: number): string | undefined {
  if (model === null) return undefined;
  return carried < referenceBudget(model)
    ? undefined
    : `${model.displayName} carries ${referenceBudget(model)} image${referenceBudget(model) === 1 ? "" : "s"} — this one is not sent`;
}

/**
 * Whether this build can open a file dialog at all. The picker belongs to the host, so in the
 * browser there is nothing to open — and the button says which build has it rather than going
 * quietly dead.
 */
function canPickFiles(): boolean {
  return typeof window !== "undefined" && window.arke !== undefined;
}

const UPLOAD_UNAVAILABLE = "Upload is available in the desktop app";

/**
 * A picture already in the studio, used as the photo (issue 3146). Copying it is the
 * coordinator's, so a browser on this computer can ask; a paired device cannot, because the
 * same command also carries a dropped file's host path, and those stay on the computer.
 */
const PICTURE_UNAVAILABLE = "Available on the computer running Arke Studio";

/**
 * A reference card that takes a dropped file the way its Upload takes a picked one (issue 3146).
 * The card is the target, not only its picture: a drop that missed the image by a few pixels and
 * landed on the card's name would otherwise open nothing and say nothing.
 */
function DropCard({ onFiles, children }: { onFiles: ((files: File[]) => void) | null; children: ReactNode }) {
  const drop = useFileDrop(onFiles);
  return (
    <section className="fy-reference-card" {...drop.handlers}>
      {children}
      {drop.over && <DropTarget />}
    </section>
  );
}

export function CharacterReferenceScreen() {
  const { worldId, sheetId } = useParams();
  const navigate = useNavigate();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const { state } = useStore();
  const photoUpload = useMainPhotoAcceptance()[sheetId ?? ""];
  const sheetUpload = useCharacterSheetAcceptance()[sheetId ?? ""];
  const [portraitSubject, setPortraitSubject] = useState<string | null>(null);
  const [choosingSheet, setChoosingSheet] = useState(false);
  // A success says itself — the card changes. What it must not do is linger: the replace screen
  // reads this same slot and leaves the moment it sees "accepted", so a success left here would
  // make the next press of Replace bounce straight back.
  useEffect(() => {
    if (sheetId && photoUpload?.status === "accepted") clearMainPhotoAcceptance(sheetId);
  }, [photoUpload?.status, sheetId]);
  useEffect(() => {
    if (sheetId && sheetUpload?.status === "accepted") clearCharacterSheetAcceptance(sheetId);
  }, [sheetUpload?.status, sheetId]);
  if (!world || !sheet || !sheetId) return null;
  const canUpload = canPickFiles();
  // A null status is the press itself: sent, not yet answered. The host's dialog is up, or its
  // bytes are still being read.
  const photoUploading = photoUpload?.status === null;
  const sheetUploading = sheetUpload?.status === null;
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId) ?? null;
  const photo = kit ? mainPhotoFor(kit) : null;
  const subject = `${world.meta.worldId}/${sheetId}/${photo?.file ?? "head-front.png"}`;
  const existingPortrait = !photo && !sheet.neverDepicted && portraitSubject === subject;
  const compilation = kit ? designatedCompilation(kit) : null;
  const stale = kit && compilation ? compilationIsStale(kit, compilation, sheet.version) : false;
  const pendingSheetTakes = world.referenceTakes
    .filter(
      (take) =>
        take.kind === "sheet" &&
        take.reference?.sheetId === sheetId &&
        !world.referenceReviews.some((review) => review.takeId === take.id),
    )
    .sort((a, b) => (b.completedAt ?? b.dispatchedAt).localeCompare(a.completedAt ?? a.dispatchedAt));
  // Same scoping rules as the main-photo watch below: this world only (sheet slugs recur
  // across worlds), and a job held for reconciliation is not generating.
  const latestSheetJob = [...(state?.app.jobs ?? [])]
    .filter(
      (job) =>
        job.worldId === world.meta.worldId &&
        job.target.kind === "character-sheet" &&
        job.target.id?.startsWith(`${sheetId}/`),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const sheetFinalization = latestSheetJob?.finalization?.status !== "complete" ? latestSheetJob?.finalization : undefined;
  const runningSheet = latestSheetJob
    ? !["succeeded", "failed", "cancelled", "needs-reconciliation"].includes(latestSheetJob.status) ||
      latestSheetJob.finalization?.status === "pending"
    : false;
  const reviewTake = pendingSheetTakes[0] ?? null;
  // Whichever arrived last is what the card is about. A take waiting on review is usually the
  // newest thing here — but not when a sheet has just been uploaded past an older take that was
  // stranded undecided, and showing that one would say the upload did nothing (PR review). The
  // stranded take stays in the review list below either way; it is not being hidden, only
  // out-ranked.
  const showTake =
    reviewTake !== null &&
    (compilation === null || (reviewTake.completedAt ?? reviewTake.dispatchedAt) > compilation.compiledAt);
  const sheetPath = showTake
    ? `references/${sheetId}/takes/${reviewTake.id}/${reviewTake.media}`
    : compilation
      ? `references/${sheetId}/${compilation.file}`
      : null;
  // A drop is the Upload beside it by other means, so it is offered where that is: from a host
  // that can say where a dropped file lives, and on the sheet not while a generated one is coming.
  // A drop during an upload already in flight is ignored by the store, as a second press is.
  const canDrop = hostCanAttach();
  const remote = isRemoteSession();
  return (
    <div data-screen="reference-kit">
      <CharacterHeader active="reference" />
      <main className="fy-reference-grid">
        <DropCard onFiles={canDrop ? (files) => void dropMainPhoto(world.meta.worldId, sheetId, files) : null}>
          <div className="fy-reference-card__image fy-reference-card__image--photo fy-imghost">
            {/*
             * "Outstanding" is owed work. A never-depicted character is not waiting for a photo —
             * the author ruled one out and the build skipped it deliberately (issue 905, issue 945).
             * Say the rule, not a shortfall.
             */}
            <ImageDialog
              worldSlug={world.meta.slug}
              path={photo ? `references/${sheetId}/${photo.file}` : sheetPortraitPath(sheetId)}
              onAvailabilityChange={(available) => setPortraitSubject(available ? subject : null)}
              label={photo ? `${sheet.name} main photo` : existingPortrait ? `${sheet.name} existing portrait` : sheet.neverDepicted === true ? "Never depicted" : "No main photo yet"}
              title={sheet.name}
              subtitle={existingPortrait ? "existing portrait · not yet accepted" : "main photo"}
              triggerLabel={`View larger main photo of ${sheet.name}`}
              closeLabel="Close main photo"
              triggerClassName="fy-reference-card__zoom"
              triggerRadius={0}
              download
              downloadName={`${sheet.name} main photo`}
            />
            <span className="fy-reference-card__status" data-accepted={photo ? true : undefined}>
              {photo ? "ACCEPTED" : sheet.neverDepicted ? "NEVER DEPICTED" : existingPortrait ? "EXISTING PORTRAIT · NOT ACCEPTED" : "NOT MADE YET"}
            </span>
          </div>
          <div className="fy-reference-card__foot">
            <div>
              <h2>Main photo</h2>
              <p>the face and physical identity to preserve</p>
            </div>
            {/* Every card carried the same pair of words (issue 1010, U1). Upload is the quiet
                half — a file from this computer, nothing generated — so it becomes the glyph and
                the card keeps one named button. */}
            <IconButton
              label={photoUploading ? "Uploading…" : canUpload ? "Upload" : UPLOAD_UNAVAILABLE}
              disabled={!canUpload || photoUploading}
              onClick={() => importMainPhoto(world.meta.worldId, sheetId)}
            >
              {photoUploading ? <Loading inline size={13} /> : <Upload />}
            </IconButton>
            <Button onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/main-photo`)}>
              {photo ? "Replace" : "Create"}
            </Button>
          </div>
          {existingPortrait && (
            <div className="fy-reference-candidates">
              <span>Keep this portrait as the face to preserve.</span>
              <Button disabled={photoUploading} onClick={() => chooseAnchor(world.meta.worldId, sheetId, { source: "legacy-portrait" })}>
                {photoUploading ? "Accepting…" : "Use this portrait"}
              </Button>
            </div>
          )}
          {photoUpload?.status === "failed" && (
            <p className="fy-reference-fallback">{photoUpload.reason ?? "The main photo was not changed."}</p>
          )}
        </DropCard>
        <DropCard onFiles={canDrop && !runningSheet ? (files) => void dropCharacterSheet(world.meta.worldId, sheetId, files) : null}>
          <div className="fy-reference-card__image fy-reference-card__image--sheet fy-imghost">
            {runningSheet ? (
              <div className="fy-reference-card__generating">
                <Loading label={`Generating character sheet for ${sheet.name}`} size={48} />
                <p>You can leave this page. We’ll notify you when it is ready.</p>
              </div>
            ) : sheetPath ? (
              <CharacterSheetPreview worldSlug={world.meta.slug} path={sheetPath} characterName={sheet.name} />
            ) : (
              <Portrait worldSlug={world.meta.slug} path="" label={sheet.neverDepicted ? "Never depicted" : "No character sheet yet"} radius={0} />
            )}
            <span className={cx("fy-reference-card__status", stale && !showTake && "fy-reference-card__status--warn")} data-accepted={!runningSheet && !showTake && !stale && compilation ? true : undefined}>
              {runningSheet
                ? "GENERATING"
                : showTake
                  ? "READY FOR REVIEW"
                : stale
                  ? "MAIN PHOTO CHANGED · REGENERATE"
                  : compilation
                    ? "ACCEPTED · CURRENT"
                    : sheet.neverDepicted
                      ? "NEVER DEPICTED"
                    : photo
                      ? "READY TO GENERATE"
                      : "WAITING ON MAIN PHOTO"}
            </span>
          </div>
          <div className="fy-reference-card__foot fy-reference-card__foot--sheet">
            <div>
              <h2>Character sheet</h2>
              <p>multiple views · one composite image</p>
            </div>
            {/* Not gated on the main photo, unlike Generate: a sheet drawn elsewhere owes this
                world's identity anchor nothing, and waiting on one would be a rule with no
                purpose behind it. Gated on a generation in flight, though — that one designates
                itself when it lands, and would quietly replace a sheet uploaded while it ran. */}
            <IconButton
              label={
                sheetUploading
                  ? "Uploading…"
                  : !canUpload
                    ? UPLOAD_UNAVAILABLE
                    : runningSheet
                      ? "A generated sheet is on its way"
                      : "Upload"
              }
              disabled={!canUpload || runningSheet || sheetUploading}
              onClick={() => importCharacterSheet(world.meta.worldId, sheetId)}
            >
              {sheetUploading ? <Loading inline size={13} /> : <Upload />}
            </IconButton>
            {/* A finished sheet already in the studio, used as the sheet itself (issue 3146) —
                held by the same rules as Upload, because it lands the same way. */}
            <IconButton
              label={remote ? PICTURE_UNAVAILABLE : runningSheet ? "A generated sheet is on its way" : "Choose a picture"}
              disabled={remote || runningSheet || sheetUploading}
              onClick={() => setChoosingSheet(true)}
            >
              <ImageMark />
            </IconButton>
            <Button disabled={!photo || runningSheet} onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/model-sheet`)}>
              {runningSheet ? "Generating" : compilation ? "Regenerate" : "Generate"}
            </Button>
          </div>
          {sheetUpload?.status === "failed" && (
            <p className="fy-reference-fallback">{sheetUpload.reason ?? "The character sheet was not changed."}</p>
          )}
          {pendingSheetTakes.length > 0 && (
            <div className="fy-reference-candidates">
              <span>{pendingSheetTakes.length} new composite{pendingSheetTakes.length === 1 ? " is" : "s are"} ready for review.</span>
              {pendingSheetTakes.map((take) => (
                <div key={take.id} className="fy-reference-candidate">
                  <span className="fy-mono">{take.id} · {new Date(take.completedAt ?? take.dispatchedAt).toLocaleString()}</span>
                  <Button variant="primary" onClick={() => acceptCharacterSheet(world.meta.worldId, sheetId, take.id)}>
                    Accept this sheet
                  </Button>
                  <Button variant="ghost" onClick={() => rejectReferenceTake(world.meta.worldId, take.id, "identity")}>Reject</Button>
                </div>
              ))}
            </div>
          )}
          {sheetFinalization && (
            <p className="fy-reference-fallback">
              {sheetFinalization.status === "pending"
                ? "Generation completed. Preparing the review take."
                : sheetFinalization.error}
            </p>
          )}
          <div className="fy-reference-card__dispatch">
            <span>1 reference: Character sheet</span>
            <span>multiple: Main photo + Character sheet</span>
            <Button variant="ghost" onClick={() => navigate(`/w/${worldId}/cast/${sheetId}/looks`)}>
              More looks
            </Button>
          </div>
        </DropCard>
      </main>
      {choosingSheet && (
        <StudioPictureSheet
          worldId={world.meta.worldId}
          title="Use a picture as the character sheet"
          confirmLabel="Use as character sheet"
          onChoose={(picture) => importCharacterSheet(world.meta.worldId, sheetId, picture)}
          {...(canUpload ? { onUpload: () => { setChoosingSheet(false); importCharacterSheet(world.meta.worldId, sheetId); } } : {})}
          onClose={() => setChoosingSheet(false)}
        />
      )}
    </div>
  );
}

export function GenerateCharacterSheetScreen() {
  const { worldId, sheetId } = useParams();
  const navigate = useNavigate();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const { state } = useStore();
  /*
   * The look's own words, in the box, rather than an Override toggle over a hidden default.
   *
   * The screen used to show the world look as a thumbnail and a caption, with an "Override"
   * button that revealed an empty textarea — so the words actually being sent were never on
   * screen, and overriding meant writing a replacement for something you could not read. This is
   * the same gesture key art and the master look already use (design 64): the box opens as what
   * would be sent, and an edit *is* the override.
   */
  const [style, setStyle] = useState<string | null>(null);
  const [choice, setChoice] = useState<{ modelId?: string; tier?: SizeTier }>({});
  const [requested, setRequested] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const earlierTakeIds = useRef(new Set<string>());
  const pendingRequestId = useRef<string | null>(null);
  // Which job this dialog is waiting on. Without it the screen watches for "a sheet take it has
  // not seen", and a sheet uploaded by hand while the generation runs answers that description —
  // so the upload would be presented as the paid result and the generation called finished while
  // it was still going (PR review).
  const acceptedJobId = useRef<string | null>(null);
  useEffect(
    () =>
      subscribeQueueResults((result) => {
        if (result.requestId !== pendingRequestId.current) return;
        if (result.acceptedJobIds.length > 0) {
          acceptedJobId.current = result.acceptedJobIds[0] ?? null;
          return;
        }
        setDispatchError(
          result.failures.map((failure) => failure.reason).join(" ") || "The character sheet could not be queued.",
        );
      }),
    [],
  );
  if (!world || !sheet || !sheetId) return null;
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  const photo = kit ? mainPhotoFor(kit) : null;
  const chosenModel = shownImageModel(state, choice.modelId);
  const referencesAsText = !carriesIdentity(chosenModel);
  // ALL of this sheet's composite takes, reviewed or not. The auto-accept at finalization
  // (the human's-own-action rule) reviews the take the moment it lands, so a screen that only
  // watched the unreviewed set would show "Generating…" forever over a sheet already in.
  const sheetTakes = world.referenceTakes
    .filter((take) => take.kind === "sheet" && take.reference?.sheetId === sheetId)
    .sort((a, b) => (b.completedAt ?? b.dispatchedAt).localeCompare(a.completedAt ?? a.dispatchedAt));
  // Generated only: an uploaded take carries no jobId, so it can never be mistaken for this
  // request's result. Once the queue has named the job, that is the only take this dialog will
  // accept — before then, "new and from some job" is the closest true statement available.
  const generatedTake = requested
    ? sheetTakes.find((take) =>
        acceptedJobId.current !== null
          ? take.jobId === acceptedJobId.current
          : take.jobId !== undefined && !earlierTakeIds.current.has(take.id),
      ) ?? null
    : null;
  const generatedAccepted =
    generatedTake !== null &&
    world.referenceReviews.some((review) => review.takeId === generatedTake.id && review.decision === "accept");
  const generatedPath = generatedTake
    ? `references/${sheetId}/takes/${generatedTake.id}/${generatedTake.media}`
    : null;
  const back = () => navigate(`/w/${worldId}/cast/${sheetId}/kit`);
  const inherited = world.artDirection.description;
  const words = style ?? inherited;
  /*
   * What travels with a character sheet: the accepted main photo, and the look it inherits.
   *
   * Both are facts about this surface rather than choices — the sheet is conditioned on the main
   * photo by definition — so they are shown rather than toggled. What can change is whether the
   * chosen model will actually carry the photo, and that is stated here because it is the one
   * silent downgrade that matters: identity by image, or identity by adjective.
   */
  const travelling = (
    <>
      <div className="fy-gendialog__label">What arrives</div>
      <div className="fy-sheetspec">
        <div className="fy-sheet-layout-sample">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div>
          <strong>Character sheet</strong>
          <p>turnaround + expressions + details in one image</p>
        </div>
      </div>
      <div className="fy-gendialog__label">Identity source</div>
      <div className="fy-gendialog__refs">
        <div className={carriesIdentity(chosenModel) ? undefined : "is-dropped"}>
          <Portrait
            worldSlug={world.meta.slug}
            path={photo ? `references/${sheetId}/${photo.file}` : ""}
            label="Accepted main photo required"
            radius={10}
          />
          <span>{carriesIdentity(chosenModel) ? "MAIN PHOTO" : "MAIN PHOTO · DROPPED"}</span>
        </div>
      </div>
      {!photo && (
        <p className="fy-gendialog__hint">
          {sheet.name} has no accepted main photo yet. A character sheet is generated from one, so
          that comes first.
        </p>
      )}
      {referencesAsText && photo && (
        <Callout tone="warning" title={`${chosenModel?.displayName ?? "This model"} accepts no reference images`}>
          The main photo cannot be sent; identity relies on the character traits carried in the
          prompt.
        </Callout>
      )}
    </>
  );

  const preview = generatedPath
    ? [{ key: generatedTake!.id, path: generatedPath, label: `${sheet.name}'s character sheet` }]
    : [];

  return (
    <div data-screen="model-sheet-generate">
      <GenerationDialog
        characterDialog
        open
        onClose={back}
        title="Generate character sheet"
        lede={`${sheet.name} · one composite identity reference · World look · v${world.artDirection.version}`}
        promptLabel="Art direction"
        prompt={words}
        onPrompt={setStyle}
        onResetPrompt={() => setStyle(null)}
        resetTitle="Back to the world look"
        worldSlug={world.meta.slug}
        reference={world.stagedReferences[stagedReferenceKey("character-sheet", sheetId)] ?? null}
        referenceTarget={{ worldId: world.meta.worldId, key: stagedReferenceKey("character-sheet", sheetId), origin: world.stagedReferenceOrigins[world.stagedReferences[stagedReferenceKey("character-sheet", sheetId)] ?? ""]?.worldName }}
        referenceHint="Optional. A layout, a pose sheet, a style plate."
        {...(droppedReference(chosenModel, 1) !== undefined ? { referenceDropped: droppedReference(chosenModel, 1)! } : {})}
        onAttachReference={() => pickStagedReference(world.meta.worldId, stagedReferenceKey("character-sheet", sheetId))}
        worldReferences={{ world, model: chosenModel, onChoose: (file) => pickStagedReference(world.meta.worldId, stagedReferenceKey("character-sheet", sheetId), file) }}
        onClearReference={() => clearStagedReference(world.meta.worldId, stagedReferenceKey("character-sheet", sheetId))}
        extra={travelling}
        workflow="character-sheet"
        referenceImages={1}
        landscape
        choice={choice}
        onChoice={setChoice}
        submitLabel="Generate"
        submitDisabled={!photo || !carriesIdentity(chosenModel) || (requested && !generatedTake && !dispatchError)}
        {...(dispatchError !== null ? { why: dispatchError } : {})}
        onSubmit={() => {
          // Seeded from ALL takes, reviewed included — a previously accepted composite must not
          // read as this request's result.
          earlierTakeIds.current = new Set(sheetTakes.map((take) => take.id));
          acceptedJobId.current = null;
          const override = authoredPrompt(words, inherited);
          const requestId = generateCharacterSheet(
            world.meta.worldId,
            sheetId,
            override?.trim() ? override.trim() : undefined,
            sheet.name,
            {
              ...(chosenModel ? { modelId: chosenModel.id } : {}),
              ...(choice.tier !== undefined ? { tier: choice.tier } : {}),
            },
          );
          if (requestId) {
            pendingRequestId.current = requestId;
            setDispatchError(null);
            setRequested(true);
          } else {
            setDispatchError("The studio is disconnected. Reconnect and try again.");
          }
        }}
        previews={preview}
        generating={requested && generatedTake === null && dispatchError === null}
        // R-23: the character-creation path says when a generation completes the set.
        waitingHint={`Completes ${sheet.name}'s reference set · lands here and in Activity`}
        // One composite, so there is nothing to choose between: the take that came back is the
        // selection. Making somebody click a single tile before they may answer it would be a
        // step that exists only because the column can hold four.
        selected={preview[0]?.key ?? null}
        commit={
          generatedTake === null
            ? undefined
            : generatedAccepted
              ? {
                  // The human's-own-action rule reviewed it as it landed, so there is nothing to
                  // approve — only somewhere to go.
                  label: "Back to the reference set",
                  onCommit: back,
                  note: `It is already part of ${sheet.name}'s reference set. Regenerate from here any time.`,
                }
              : {
                  label: "Accept this sheet",
                  onCommit: () => {
                    acceptCharacterSheet(world.meta.worldId, sheetId, generatedTake.id);
                    back();
                  },
                  note: `Accepting makes this ${sheet.name}'s designated character sheet.`,
                  secondary: {
                    label: "Reject",
                    onAction: () => {
                      rejectReferenceTake(world.meta.worldId, generatedTake.id, "identity");
                      back();
                    },
                  },
                }
        }
      />
    </div>
  );
}

export function ReplaceMainPhotoScreen() {
  const { worldId, sheetId } = useParams();
  const navigate = useNavigate();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const { state } = useStore();
  const acceptance = useMainPhotoAcceptance()[sheetId ?? ""];
  const [prompt, setPrompt] = useState(() => mainPhotoPromptFor(sheet));
  const [count, setCount] = useState(4);
  const [choice, setChoice] = useState<{ modelId?: string; tier?: SizeTier }>({});
  // Whether the accepted main photo rides along as an identity reference. Its own control, and
  // not the upload button's business: one press used to do both, and the refs strip then showed
  // the *current* photo captioned as though it were the file just chosen.
  const [carryIdentity, setCarryIdentity] = useState(false);
  const [worldRef, setWorldRef] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // Choosing a picture already in the studio as the photo (issue 3146), in the dialog's own frame.
  const [choosingPicture, setChoosingPicture] = useState(false);
  // The click itself flips the panel: between the press and the
  // first job event there is a round trip, and a panel that waits for it says "Ready when
  // you are" to somebody who just spent money. Cleared when the queue answers either way;
  // the timeout is the backstop for an enqueue that was refused without a job.
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 20_000);
    return () => clearTimeout(timer);
  }, [asking]);

  useEffect(() => {
    setPrompt(mainPhotoPromptFor(sheet));
  }, [sheet?.id]);

  useEffect(() => {
    if (acceptance?.status === "accepted" && sheetId) {
      clearMainPhotoAcceptance(sheetId);
      navigate(`/w/${worldId}/cast/${sheetId}/kit`);
    }
  }, [acceptance?.status, navigate, sheetId, worldId]);

  /*
   * Previews in flight, the same way the kit page watches sheet jobs. Without this the panel said
   * "Ready when you are" while the money was already being spent — indistinguishable from having
   * pressed nothing.
   *
   * Scoped to THIS world — sheet slugs recur across worlds — and a job held for reconciliation is
   * not generating: nothing runs until the user answers in Activity.
   *
   * Computed above the guard, and so is the effect that reads it. Both used to sit below it, which
   * meant this component ran 29 hooks on a render with no world open and 30 on the next one —
   * React's "rendered more hooks than during the previous render", and a blank screen for anyone
   * who arrived at this address before the world had finished opening. A reload on the route was
   * enough to do it.
   */
  const generatingPreviews = (state?.app.jobs ?? []).filter(
    (job) =>
      job.worldId === world?.meta.worldId &&
      job.target.kind === "main-photo-candidate" &&
      job.target.id?.startsWith(`${sheetId}/`) &&
      (!["succeeded", "failed", "cancelled", "needs-reconciliation"].includes(job.status) ||
        job.finalization?.status === "pending"),
  ).length;
  useEffect(() => {
    if (asking && generatingPreviews > 0) setAsking(false);
  }, [asking, generatingPreviews]);

  if (!world || !sheet || !sheetId) return null;
  const current = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  const photo = current ? mainPhotoFor(current) : null;
  const generatedCandidates = world.referenceTakes
    .filter(
      (take) =>
        take.kind === "main-photo" &&
        take.reference?.sheetId === sheetId &&
        !world.referenceReviews.some((review) => review.takeId === take.id),
    )
    .sort((a, b) => (a.completedAt ?? a.dispatchedAt).localeCompare(b.completedAt ?? b.dispatchedAt))
    .map((take) => ({
      key: `take:${take.id}`,
      path: `references/${sheetId}/takes/${take.id}/${take.media}`,
      selection: { source: "take" as const, takeId: take.id },
    }));
  const uploadedCandidates = (world.referenceCandidates[sheetId] ?? []).map((path) => ({
    key: `candidate:${path}`,
    path,
    selection: { source: "candidate" as const, file: path.slice(path.lastIndexOf("/") + 1) },
  }));
  const candidates = [...uploadedCandidates, ...generatedCandidates];
  const selectedCandidate = candidates.find((candidate) => candidate.key === selected) ?? null;
  const generating = asking || generatingPreviews > 0;
  // The chosen model decides what can travel, so it decides what this screen shows travelling.
  // A silent downgrade from image identity to text description is the failure the bar exists to
  // prevent, and it has to be visible where the references are, not only in the bar's own line.
  const model = shownImageModel(state, choice.modelId);
  const carriesReferences = model !== null && model.unverified !== true && model.accepts.referenceImages > 0;
  const canImport = canPickFiles();
  const remote = isRemoteSession();
  const refs = carryIdentity && photo && carriesReferences ? [`references/${sheetId}/${photo.file}`] : [];
  const back = () => navigate(`/w/${worldId}/cast/${sheetId}/kit`);
  /*
   * A picture already in the studio, as the photo (issue 3146). The same browsing as "Add a
   * reference image" below, and deliberately not the same slot: a reference only steers a
   * generated portrait, which for a face that must not change is close but not the face. This
   * one lands among the previews, exactly where Upload's file does, and "Use as main photo"
   * accepts it the way it accepts an upload.
   */
  const picturePanel = choosingPicture ? (
    <StudioPicturePicker
      worldId={world.meta.worldId}
      title="Use a picture as the main photo"
      confirmLabel="Add to previews"
      onChoose={(picture) => importMainPhotoCandidate(world.meta.worldId, sheetId, picture)}
      {...(canImport ? { onUpload: () => { setChoosingPicture(false); importMainPhotoCandidate(world.meta.worldId, sheetId); } } : {})}
      onClose={() => setChoosingPicture(false)}
    />
  ) : undefined;
  /*
   * What travels, as this surface's own controls (design 65).
   *
   * These are the one thing the shared dialog does not own: a main photo can carry the accepted
   * face and the world's look, and whether either actually rides depends on the model chosen in
   * the bar below. They go in the dialog's `extra` slot rather than becoming a fourth arrangement
   * of the three decisions — the words, the model, the size and the count stay exactly where they
   * are on every other surface.
   */
  const travelling = (
    <>
      <div className="fy-gendialog__refbuttons fy-gendialog__refbuttons--pairs">
        {/* Two different things, so two pairs: the first decides what travels with the
            generation, the second brings in a finished picture that needs no generation.

            Labels, not sentences, and the pairs as rows: three across broke 2 + 1 and read as two
            groups with a loose one underneath (issue 1007); two by two the groups are the meaning.
            What each one does is on its title. "World look" was "From world", which read as
            choosing a picture from the world and did not (issue 3146): it shows the look the
            portrait is styled by, the app's own name for it, as the lede says. */}
        <Button
          disabled={!photo}
          title={
            photo
              ? "Carry the accepted main photo into the generation, so the new one keeps the face"
              : "There is no accepted main photo to carry yet"
          }
          onClick={() => setCarryIdentity(!carryIdentity)}
        >
          Current photo
        </Button>
        <Button
          title="The world look this portrait is styled by"
          onClick={() => setWorldRef(!worldRef)}
        >
          World look
        </Button>
        <Button
          disabled={!canImport}
          title={
            canImport
              ? "Choose an image from this computer; it joins the previews to pick from"
              : UPLOAD_UNAVAILABLE
          }
          onClick={() => importMainPhotoCandidate(world.meta.worldId, sheetId)}
        >
          Upload
        </Button>
        <Button
          disabled={remote}
          title={remote ? PICTURE_UNAVAILABLE : "A picture from this world or another, used as the photo; it joins the previews to pick from"}
          onClick={() => setChoosingPicture(true)}
        >
          Choose a picture
        </Button>
      </div>
      <div className="fy-gendialog__refs">
        {carryIdentity && photo && (
          <div className={carriesReferences ? undefined : "is-dropped"}>
            <Portrait
              worldSlug={world.meta.slug}
              path={`references/${sheetId}/${photo.file}`}
              label="Identity reference"
              radius={10}
            />
            <span>{carriesReferences ? "IDENTITY" : "IDENTITY · DROPPED"}</span>
          </div>
        )}
        {worldRef && (
          <div>
            <Portrait
              worldSlug={world.meta.slug}
              path={world.artDirection.masterLook ?? world.keyArt ?? ""}
              label="Style reference"
              radius={10}
            />
            <span>STYLE · TEXT FALLBACK</span>
          </div>
        )}
      </div>
      {carryIdentity && !carriesReferences && model && (
        // The refusal is its one clause; what the generation sees instead is not explained (turn 137).
        <Callout tone="warning" title={`${model.displayName} accepts no reference images`} />
      )}
    </>
  );

  return (
    <div data-screen="replace-main-photo">
      <GenerationDialog
        characterDialog
        open
        onClose={back}
        // Named for what it is: there is nothing to replace until there is a main photo (issue 3146).
        title={photo ? "Replace main photo" : "Main photo"}
        lede={`${sheet.name} · World look · v${world.artDirection.version}`}
        {...(picturePanel !== undefined ? { panel: picturePanel, onPanelClose: () => setChoosingPicture(false) } : {})}
        // A file dropped anywhere on the dialog is its Upload by other means (issue 3146).
        {...(hostCanAttach() ? { onDropFiles: (files: File[]) => void dropMainPhotoCandidate(world.meta.worldId, sheetId, files) } : {})}
        promptLabel="Describe the portrait"
        prompt={prompt}
        onPrompt={setPrompt}
        onResetPrompt={() => setPrompt(mainPhotoPromptFor(sheet))}
        resetTitle="Reset from character sheet"
        worldSlug={world.meta.slug}
        reference={world.stagedReferences[stagedReferenceKey("main-photo", sheetId)] ?? null}
        referenceTarget={{ worldId: world.meta.worldId, key: stagedReferenceKey("main-photo", sheetId), origin: world.stagedReferenceOrigins[world.stagedReferences[stagedReferenceKey("main-photo", sheetId)] ?? ""]?.worldName }}
        referenceHint="Optional. A lighting study, a costume plate, a photograph."
        {...(droppedReference(model, refs.length) !== undefined
          ? { referenceDropped: droppedReference(model, refs.length)! }
          : {})}
        onAttachReference={() => pickStagedReference(world.meta.worldId, stagedReferenceKey("main-photo", sheetId))}
        worldReferences={{ world, model, onChoose: (file) => pickStagedReference(world.meta.worldId, stagedReferenceKey("main-photo", sheetId), file) }}
        onClearReference={() => clearStagedReference(world.meta.worldId, stagedReferenceKey("main-photo", sheetId))}
        extra={travelling}
        workflow="main-photo"
        referenceImages={refs.length}
        count={count}
        onCount={setCount}
        choice={choice}
        onChoice={setChoice}
        submitLabel="Generate previews"
        submitDisabled={generating}
        onSubmit={() => {
          setAsking(true);
          generateMainPhoto(world.meta.worldId, sheetId, prompt.trim(), count, refs, {
            ...(model ? { modelId: model.id } : {}),
            ...(choice.tier !== undefined ? { tier: choice.tier } : {}),
          });
        }}
        previews={candidates.slice(-MAX_IMAGE_PREVIEWS).map((candidate, index) => ({
          key: candidate.key,
          path: candidate.path,
          label: `Candidate ${index + 1}`,
        }))}
        generating={generating}
        selected={selected}
        onSelect={setSelected}
        commit={{
          label: acceptance?.status === null ? "Using as main photo…" : "Use as main photo",
          disabled: acceptance?.status === null,
          onCommit: () => {
            if (selectedCandidate) chooseAnchor(world.meta.worldId, sheetId, selectedCandidate.selection);
          },
          // A refusal is the one line the card owes; the consequence rides on the control (turn 137),
          // and only where there is one: with no main photo yet, nothing is replaced.
          ...(photo ? { hint: "Replacing the main photo makes the current character sheet stale." } : {}),
          ...(acceptance?.status === "failed" ? { note: acceptance.reason } : {}),
        }}
      />
    </div>
  );
}

/** One gallery tile: a promoted look, or an unreviewed exploration take awaiting its decision. */
export type LookGalleryEntry = {
  key: string;
  path: string;
  label: string;
  /** When it arrived (takes) or was accepted (looks); the gallery's ordering key. */
  at: string;
  look?: CharacterLook;
  take?: Take;
};

/** How many tiles the gallery leads with; the rest stay one press away, never unreachable. */
export const RECENT_LOOKS = 5;

const LOOK_KIND_LABELS: Record<string, string> = {
  costume: "Costume",
  "pose-expression": "Pose / expression",
  "condition-age": "Condition / age",
};

/**
 * The tile caption is the user's own words, not the composed dispatch prompt — the composed
 * one leads with the world style, so every caption would open identically. Kept short enough
 * for the pill; the full text stays available as the tile's title.
 */
export function lookTileLabel(prompt: string | undefined, kind: string | undefined): string {
  const text = prompt?.trim();
  if (!text) return LOOK_KIND_LABELS[kind ?? ""] ?? "Exploration";
  return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
}

/**
 * A look's name, set where the look is chosen (issue 3178). A look explored here had no name and
 * read as its prompt cut short — in the Wardrobe, in a shot's look picker, and to Arke choosing a
 * shot's clothes by name. The same command the audiobook's saved looks rename with, fenced on the
 * name as read; Enter or leaving the field saves, Escape puts the name back, empty clears it.
 */
function LookNameField({ worldId, sheetId, look }: { worldId: string; sheetId: string; look: CharacterLook }) {
  const [draft, setDraft] = useState(look.name ?? "");
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => subscribeLookRename((answer) => {
    if (answer.requestId !== saving) return;
    setSaving(null);
    if (answer.error === undefined) return;
    setFailed(true);
    setDraft(look.name ?? "");
  }), [saving, look.name]);
  const save = () => {
    const next = draft.trim();
    if (saving !== null || next === (look.name ?? "")) return;
    setFailed(false);
    setSaving(renameSavedLook(worldId, sheetId, look.id, next, look.name ?? null));
  };
  return (
    <label className="fy-looks-attach fy-looks-name">
      <span>Name</span>
      <input
        className="ui-input fy-looks-name__input"
        value={draft}
        maxLength={60}
        placeholder={lookTileLabel(look.prompt, look.kind)}
        disabled={saving !== null}
        aria-invalid={failed || undefined}
        onChange={(event) => { setDraft(event.target.value); setFailed(false); }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); save(); }
          if (event.key === "Escape") setDraft(look.name ?? "");
        }}
      />
      {failed ? <small role="alert">Not saved</small> : null}
    </label>
  );
}

/**
 * Where an accepted look is in use, in the fewest words that identify it.
 *
 * An attachment is the whole point of a look — it is what makes the look ride as the subject
 * reference in that production instead of the main photo — and it used to be legible only by
 * selecting the tile and reading the control that sets it. A state nobody can see reads as a
 * state nobody set.
 */
export function lookAttachmentLabel(
  look: CharacterLook | undefined,
  productions: readonly {
    meta: { id: string; title: string };
    scenes: readonly { id: string; number: number }[];
  }[],
): string | null {
  const scope = look?.attachedTo;
  if (!scope) return null;
  const production = productions.find((candidate) => candidate.meta.id === scope.productionId);
  if (!production) return null;
  if (scope.kind === "production") return production.meta.title;
  const scene = production.scenes.find((candidate) => candidate.id === scope.sceneId);
  // A deleted scene leaves the attachment behind it, and `attachmentFor` wants the exact scene
  // id — so the look rides nowhere. Falling back to the production's name said the opposite, in
  // the same words a production-wide attachment uses (codex round 3). A scope whose target is
  // gone reads as no scope, exactly as a deleted production already did.
  return scene ? `${production.meta.title} · Sc ${scene.number}` : null;
}

/**
 * Every scene this character is in, as `production:scene` keys, by the rule the scene's own cast
 * row draws from (SPEC-044 R-6): cited or speaking in a shot, or added by hand. A scene whose flow
 * cannot be ordered still has its hand-added members, which is all `sceneCast` could not read.
 */
export function scenesWithCharacter(
  productions: readonly ProductionBundle[],
  sheets: readonly Sheet[],
  sheetId: string,
): Set<string> {
  const keys = new Set<string>();
  for (const production of productions) {
    for (const scene of production.scenes) {
      let members: string[];
      try {
        members = sceneCast(scene, sheets);
      } catch {
        members = Object.keys(scene.cast ?? {});
      }
      if (members.includes(sheetId)) keys.add(`${production.meta.id}:${scene.id}`);
    }
  }
  return keys;
}

export interface LookUseOptions {
  /** One whole-production choice each, named by title. */
  productions: Array<{ id: string; title: string }>;
  /** Per production, in the same order, the scenes worth offering; a production with none is absent. */
  scenes: Array<{ productionId: string; title: string; scenes: Array<{ id: string; number: number; title: string }> }>;
}

/**
 * The Use in select's choices, in the order somebody looks for them (issue 3170).
 *
 * It listed every production with every one of its scenes, in world order, so one long
 * production's 136 scenes stood between the author and the production they were working on, and
 * each production's own choice read `Entire production`, told apart only by its group label. The
 * control is still design 67's labelled select; only what it lists, and in what order, changes:
 *
 * - The production the page was opened from leads (the scene dialog's door names it, SPEC-044
 *   R-12), then the productions this character is in, then the rest, each in world order.
 * - Every whole-production choice sits in one group above all the scenes, under its own title,
 *   so no production's scenes can sit between the author and another production.
 * - A production lists only the scenes this character is in. A scene's look is a choice for a
 *   character in that scene — its dialog is where the choice is made (SPEC-017 R-20 as amended) —
 *   and a look attached to a scene she is not in rides nowhere. The scene this look already holds
 *   stays listed whatever the cast says, or the select would show a choice it cannot name.
 */
export function lookUseOptions(
  productions: readonly ProductionBundle[],
  castIn: ReadonlySet<string>,
  from: string | null,
  attached: CharacterLook["attachedTo"],
): LookUseOptions {
  const appears = (production: ProductionBundle) =>
    production.scenes.some((scene) => castIn.has(`${production.meta.id}:${scene.id}`));
  const rank = (production: ProductionBundle) => (production.meta.id === from ? 0 : appears(production) ? 1 : 2);
  // `sort` is stable, so world order holds within each rank.
  const ordered = [...productions].sort((a, b) => rank(a) - rank(b));
  return {
    productions: ordered.map((production) => ({ id: production.meta.id, title: production.meta.title })),
    scenes: ordered.flatMap((production) => {
      const scenes = production.scenes
        .filter((scene) =>
          castIn.has(`${production.meta.id}:${scene.id}`) ||
          (attached?.kind === "scene" && attached.productionId === production.meta.id && attached.sceneId === scene.id))
        .map((scene) => ({ id: scene.id, number: scene.number, title: scene.title }));
      return scenes.length > 0 ? [{ productionId: production.meta.id, title: production.meta.title, scenes }] : [];
    }),
  };
}

/**
 * Everything explorable for this character, newest first: promoted looks and every
 * unreviewed look take. Unreviewed takes each cost money and stay promotable, so the read
 * model never drops one — any windowing is the gallery's presentation, not existence.
 * Newest-first also puts fresh arrivals at the front of the grid, in sight, rather than
 * beyond a cut-off.
 */
export function lookGallery(
  kit: ReferenceKit | null | undefined,
  takes: Take[],
  reviews: ReviewDecision[],
  sheetId: string,
): LookGalleryEntry[] {
  const promoted: LookGalleryEntry[] = (kit?.looks ?? []).map((look) => ({
    key: `look:${look.id}`,
    path: `references/${sheetId}/${look.file}`,
    label: (look.name ?? lookTileLabel(look.prompt, look.kind)),
    at: look.acceptedAt,
    look,
  }));
  const pending: LookGalleryEntry[] = takes
    .filter(
      (take) =>
        take.kind === "look" &&
        take.reference?.sheetId === sheetId &&
        !reviews.some((review) => review.takeId === take.id),
    )
    .map((take) => ({
      key: `take:${take.id}`,
      path: `references/${sheetId}/takes/${take.id}/${take.media}`,
      label: lookTileLabel(
        typeof take.params["lookPrompt"] === "string" ? take.params["lookPrompt"] : take.prompt,
        typeof take.params["lookKind"] === "string" ? take.params["lookKind"] : undefined,
      ),
      at: take.completedAt ?? take.dispatchedAt,
      take,
    }));
  return [...promoted, ...pending].sort((a, b) => b.at.localeCompare(a.at));
}

export function CharacterLooksScreen() {
  const { worldId, sheetId } = useParams();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const { state } = useStore();
  const [kind, setKind] = useState<"costume" | "pose-expression" | "condition-age">("costume");
  const [mode, setMode] = useState<"stay-close" | "push-it">("stay-close");
  const [prompt, setPrompt] = useState("");
  const [choice, setChoice] = useState<{ modelId?: string; tier?: SizeTier }>({});
  // Four was hard-coded at the call site while the frame already carried a count — the estimate
  // said four and there was no way to ask for fewer.
  const [count, setCount] = useState(4);
  const [selected, setSelected] = useState<string | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const [exploring, setExploring] = useState(false);
  const [importing, setImporting] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const exploreRef = useRef<HTMLButtonElement>(null);
  // The scene dialog's `Add a look` door lands here with the scene named (SPEC-044 R-12): one
  // press attaches the chosen look to it, so nobody hunts through the select for the scene
  // they just came from.
  const [searchParams] = useSearchParams();
  const preset = (() => {
    const [scope, productionId, sceneId] = (searchParams.get("attach") ?? "").split(":");
    const scene = scope === "scene" ? world?.productions.find((production) => production.meta.id === productionId)?.scenes.find((candidate) => candidate.id === sceneId) : undefined;
    return scene !== undefined && productionId !== undefined && sceneId !== undefined ? { productionId, sceneId, number: scene.number } : null;
  })();
  // Read once per world change, not per render: it walks every shot of every scene, and this page
  // re-renders on every queue tick while a look is selected.
  const castIn = useMemo(
    () => (world && sheetId ? scenesWithCharacter(world.productions, world.sheets, sheetId) : new Set<string>()),
    [world?.productions, world?.sheets, sheetId],
  );
  if (!world || !sheet || !sheetId) return null;
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  const photo = kit ? mainPhotoFor(kit) : null;
  const chosenModel = shownImageModel(state, choice.modelId);
  // What a new look is drawn from besides its words (issue 3473), read by the rule the coordinator
  // sends it with: the main photo, then the body reference on a model with room for a second
  // picture. The dialog shows both before the press, and counts both in what it prices.
  const budget = referenceBudget(chosenModel);
  const carries = lookCarries(kit, budget);
  const carried = 1 + (carries.body?.rides === true ? 1 : 0);
  const stagedLook = world.stagedReferences[stagedReferenceKey("look", sheetId)] ?? null;
  const bodyLook = bodyReferenceLook(kit);
  const images = lookGallery(kit, world.referenceTakes, world.referenceReviews, sheetId);
  // The window is presentation only: the newest lead, and the rest — money already spent,
  // still promotable — expand in place rather than falling off the end of a slice.
  const visible = showOlder ? images : images.slice(0, RECENT_LOOKS);
  const older = images.length - RECENT_LOOKS;
  const pendingCount = images.reduce((n, image) => n + (image.take !== undefined ? 1 : 0), 0);
  const selectedImage = images.find((image) => image.key === selected);
  const selectedLook = selectedImage?.look;
  const selectedTake = selectedImage?.take;
  const useIn = selectedLook ? lookUseOptions(world.productions, castIn, preset?.productionId ?? null, selectedLook.attachedTo) : null;
  return (
    <div data-screen="character-looks">
      <CharacterHeader active="looks" />
      <main className="fy-looks-grid">
        {/*
          The ask is a dialog now (design 66); the gallery is the page.

          The composer used to hold a permanent column beside the results, which made a page whose
          subject is everything this character has spend half its width on the form for adding one
          more. The dialog carries no preview column of its own — `previews` undefined is "this
          offer is answered elsewhere", and elsewhere is the gallery right here, where a look is
          accepted, promoted to main photo, or attached to a production.
        */}
        <section className="fy-looks-composer">
          <div>
            <h2>Explore more looks</h2>
          </div>
          <Button ref={exploreRef} variant="primary" onClick={() => setExploring(true)}>
            Explore more looks
          </Button>
          <Button disabled={sheet.neverDepicted === true} title={sheet.neverDepicted ? "This character is never depicted" : undefined} onClick={() => setImporting(true)}>Import a look</Button>
          <p className="fy-looks-composer__mobile-note">Starts from the main photo. Looks never carry to a production by default.</p>
          {/* Only the refusal. What the anchor does for a look is the rule's to say. */}
          {!photo && <p className="fy-looks-composer__note">{sheet.name} has no accepted main photo yet</p>}
        </section>
        {importing && <CharacterLookImport key={`${world.meta.worldId}/${sheetId}`} worldId={world.meta.worldId} sheetId={sheetId} characterName={sheet.name}
          onClose={() => setImporting(false)} onImported={takeId => { setSelected(`take:${takeId}`); setImporting(false); }} />}
        <GenerationDialog
          characterDialog
          open={exploring}
          onClose={() => setExploring(false)}
          returnFocus={exploreRef}
          title="Explore more looks"
          lede={sheet.name}
          promptLabel="Describe the look"
          prompt={prompt}
          onPrompt={setPrompt}
          promptPlaceholder={
            kind === "costume"
              ? "A formal occasion, work clothes, festival dress…"
              : kind === "pose-expression"
                ? "Mid-laugh, guard up, lost in thought…"
                : "Years later, soaked through, after the fight…"
          }
          worldSlug={world.meta.slug}
          reference={stagedLook}
          referenceTarget={{ worldId: world.meta.worldId, key: stagedReferenceKey("look", sheetId), origin: world.stagedReferenceOrigins[stagedLook ?? ""]?.worldName }}
          referenceHint="Optional. A garment, a pose, a photograph."
          {...(droppedReference(chosenModel, carried) !== undefined ? { referenceDropped: droppedReference(chosenModel, carried)! } : {})}
          onAttachReference={() => pickStagedReference(world.meta.worldId, stagedReferenceKey("look", sheetId))}
          worldReferences={{ world, model: chosenModel, onChoose: (file) => pickStagedReference(world.meta.worldId, stagedReferenceKey("look", sheetId), file) }}
          onClearReference={() => clearStagedReference(world.meta.worldId, stagedReferenceKey("look", sheetId))}
          extra={
            <>
              <div className="fy-gendialog__label">Type</div>
              <div className="fy-look-options">
                {[
                  ["costume", "Costume"],
                  ["pose-expression", "Pose / expression"],
                  ["condition-age", "Condition / age"],
                ].map(([id, label]) => (
                  <button
                    type="button"
                    className={kind === id ? "is-active" : ""}
                    key={id}
                    onClick={() => setKind(id as typeof kind)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="fy-gendialog__label">Direction</div>
              <div className="fy-look-modes">
                <button
                  type="button"
                  className={mode === "stay-close" ? "is-active" : ""}
                  onClick={() => setMode("stay-close")}
                >
                  Stay close
                </button>
                <button
                  type="button"
                  className={mode === "push-it" ? "is-active" : ""}
                  onClick={() => setMode("push-it")}
                >
                  Push it
                </button>
              </div>
              {/*
                What rides, before the press (issue 3473). A look was drawn from the main photo
                and nothing on the dialog said so, nor that the figure under the face was the
                model's to invent. On a model with room for one picture the face keeps it, and
                the one clause owed is that the body reference stays behind.
              */}
              {photo && (
                <>
                  <div className="fy-gendialog__label">Drawn from</div>
                  <div className="fy-lookrides">
                    <figure>
                      <Portrait worldSlug={world.meta.slug} path={`references/${sheetId}/${photo.file}`} label="Main photo" radius={6} />
                      <figcaption>Main photo</figcaption>
                    </figure>
                    {carries.body !== null && (
                      <figure data-left-behind={carries.body.rides ? undefined : true}>
                        <Portrait worldSlug={world.meta.slug} path={`references/${sheetId}/${carries.body.look.file}`} label="Body reference" radius={6} />
                        <figcaption>Body reference</figcaption>
                      </figure>
                    )}
                  </div>
                  {carries.body !== null && !carries.body.rides && chosenModel !== null && budget > 0 && (
                    <p className="fy-gendialog__dropped" role="status">{chosenModel.displayName} carries 1 image. The body reference is not sent.</p>
                  )}
                </>
              )}
            </>
          }
          workflow="character-look"
          referenceImages={carried + (stagedLook !== null && carried < budget ? 1 : 0)}
          count={count}
          onCount={setCount}
          choice={choice}
          onChoice={setChoice}
          submitLabel="Explore"
          submitDisabled={!photo || !carriesIdentity(chosenModel)}
          {...(!photo
            ? { why: `${sheet.name} has no accepted main photo yet — a look is explored from one.` }
            : !carriesIdentity(chosenModel)
              ? {
                  why: `${chosenModel?.displayName ?? "This model"} accepts no reference images, so the main photo cannot anchor the exploration.`,
                }
              : {})}
          onSubmit={() => {
            generateCharacterLooks(world.meta.worldId, sheetId, kind, mode, prompt.trim(), count, {
              ...(chosenModel ? { modelId: chosenModel.id } : {}),
              ...(choice.tier !== undefined ? { tier: choice.tier } : {}),
            });
            setExploring(false);
          }}
        />
        <section className="fy-looks-results">
          <div className="fy-looks-results__heading">
            <span>Recent explorations · {images.length}</span>
          </div>
          {images.length === 0 ? (
            <div className="fy-mainphoto-dialog__empty">
              <strong>Explore to promote a result</strong>
              </div>
          ) : (
            <>
              <div className="fy-looks-results__grid" ref={resultsRef}>
                {visible.map((image) => {
                  const attachment = lookAttachmentLabel(image.look, world.productions);
                  // The body reference is read on its tile as an attachment is, in the one pill.
                  const marks = [image.look !== undefined && image.look.id === bodyLook?.id ? "Body reference" : null, attachment].filter((mark): mark is string => mark !== null);
                  return (
                    /* The cell, not the choice: selecting a look and saving a copy of one are two
                       controls, and neither may sit inside the other (issue 478). The selected
                       modifier moves out here with the frame, because it is the cell that spans. */
                    <div
                      key={image.key}
                      className={cx("fy-imghost", selected === image.key && "is-selected")}
                    >
                      <button
                        type="button"
                        className={selected === image.key ? "is-selected" : ""}
                        title={image.take?.prompt ?? image.look?.prompt}
                        onClick={() => setSelected(image.key)}
                      >
                        <Portrait worldSlug={world.meta.slug} path={image.path} label={image.label} radius={12} />
                        {marks.length > 0 && <span className="fy-looks-results__inuse">{marks.join(" · ")}</span>}
                        <span>{image.label}</span>
                      </button>
                      <ImageDownload worldSlug={world.meta.slug} path={image.path} name={image.label} />
                    </div>
                  );
                })}
              </div>
              {older > 0 && (
                <button
                  type="button"
                  className="fy-looks-results__older"
                  onClick={() => setShowOlder(!showOlder)}
                >
                  {showOlder ? `Show the newest ${RECENT_LOOKS}` : `Show ${older} older look${older === 1 ? "" : "s"}`}
                </button>
              )}
            </>
          )}
          <footer className={cx("fy-looks-footer", selectedImage && "fy-looks-footer--chosen")}>
            <div className="fy-looks-footer__notice">
            {pendingCount > 0 ? (
              /* A control, not an announcement: pressing it selects the freshest arrival —
                 enlarging it and surfacing its Accept — instead of leaving the reader to
                 hunt for what "ready" refers to. */
              <button
                type="button"
                className="fy-looks-results__fresh"
                onClick={() => {
                  const fresh = images.find((image) => image.take !== undefined);
                  if (fresh) setSelected(fresh.key);
                  resultsRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
                }}
              >
                {pendingCount} new variation{pendingCount === 1 ? "" : "s"} ready
              </button>
            ) : (
              <span>Looks never carry by default</span>
            )}
            </div>
            <div className="fy-looks-footer__actions">
            {/* With the controls that decide, so the yes is given with the reference in view (issue 3474). */}
            {selectedImage && (
              <LookCompare worldSlug={world.meta.slug} kit={kit} picture={{ path: selectedImage.path, label: selectedTake ? "Candidate" : "Look" }} />
            )}
            {selectedTake && (
              <Button className="fy-looks-accept" onClick={() => acceptCharacterLook(world.meta.worldId, sheetId, selectedTake.id)}>
                Accept look
              </Button>
            )}
            {selectedLook && (
              <>
                {/*
                  Attachment leads, promotion follows (design 67).

                  These two verbs mean opposite things — attaching scopes a look to one production
                  and leaves the identity anchor alone, promoting rewrites the anchor for every
                  production at once — and the screen used to give the rewrite the only styled
                  button while the scoping sat in a bare select reading "Not attached". A page whose
                  own copy says looks are "outside the identity package" was teaching the reader
                  that a look is a candidate portrait. So the scope is the labelled control here,
                  and the anchor rewrite is the quiet one.
                */}
                <LookNameField key={`${selectedLook.id}:${selectedLook.name ?? ""}`} worldId={world.meta.worldId} sheetId={sheetId} look={selectedLook} />
                <label className="fy-looks-attach">
                  <span>Use in</span>
                  <select
                    className="fy-looks-attach__select"
                    value={
                      selectedLook.attachedTo?.kind === "production"
                        ? `production:${selectedLook.attachedTo.productionId}`
                        : selectedLook.attachedTo?.kind === "scene"
                          ? `scene:${selectedLook.attachedTo.productionId}:${selectedLook.attachedTo.sceneId}`
                          : ""
                    }
                    onChange={(event) => {
                      const [scope, productionId, sceneId] = event.target.value.split(":");
                      attachCharacterLook(
                        world.meta.worldId,
                        sheetId,
                        selectedLook.id,
                        scope === "production" && productionId
                          ? { kind: "production", productionId }
                          : scope === "scene" && productionId && sceneId
                            ? { kind: "scene", productionId, sceneId }
                            : null,
                      );
                    }}
                  >
                    <option value="">Not used</option>
                    {useIn !== null && useIn.productions.length > 0 && (
                      <optgroup label="Entire production">
                        {useIn.productions.map((production) => (
                          <option key={production.id} value={`production:${production.id}`}>{production.title}</option>
                        ))}
                      </optgroup>
                    )}
                    {useIn?.scenes.map((group) => (
                      <optgroup key={group.productionId} label={group.title}>
                        {group.scenes.map((scene) => (
                          <option key={scene.id} value={`scene:${group.productionId}:${scene.id}`}>
                            Scene {scene.number} · {scene.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {preset !== null && (selectedLook.attachedTo?.kind !== "scene" || selectedLook.attachedTo.productionId !== preset.productionId || selectedLook.attachedTo.sceneId !== preset.sceneId) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => attachCharacterLook(world.meta.worldId, sheetId, selectedLook.id, { kind: "scene", productionId: preset.productionId, sceneId: preset.sceneId })}
                  >
                    Use in scene {preset.number}
                  </Button>
                ) : null}
                {/*
                  One look stands for the figure (issue 3473): ticked here it rides second on every
                  new look, and ticking another look moves it, since the kit names one. A box
                  rather than a button because it is a state of this look, read as well as set.
                */}
                {selectedLook.kind !== "view" && (
                  <Checkbox
                    className="fy-looks-body"
                    label="Body reference"
                    checked={bodyLook?.id === selectedLook.id}
                    onChange={(event) => setCharacterBodyReference(world.meta.worldId, sheetId, event.target.checked ? selectedLook.id : null)}
                  />
                )}
                <Button
                  variant="ghost"
                  onClick={() => promoteCharacterLook(world.meta.worldId, sheetId, selectedLook.id)}
                >
                  Use as main photo
                </Button>
              </>
            )}
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
