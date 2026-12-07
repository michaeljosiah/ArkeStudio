import { stageSourceFingerprint } from "../productions/stage-playblast.js";
import { stageBoardFingerprint } from "../productions/stage-animatic.js";
import {
  DEFAULT_SHOT_SEC,
  admitReference,
  attachmentFor,
  assembleBoardPrompt,
  bindReferences,
  boardPromptFor,
  benchSubjectTitle,
  benchTokenFor,
  clipFromReferences,
  cutToASong,
  designatedVoiceSample,
  effectiveFraming,
  resolvedShotStaging,
  hasOwnFrame,
  isPreviousFrameTile,
  mappedReferenceKinds,
  modelForCapability,
  opensOnPreviousAsReference,
  orderedShots,
  ownFacesRide,
  packBoards,
  packShotsFor,
  PREVIOUS_FRAME_ROLE,
  previousFrameFor,
  previousFrameWords,
  viewPicturesOf,
  productionAspect,
  productionStyleFor,
  promptFor,
  scorePromptFor,
  groupLookId,
  resolveCast,
  scenePlaceApplies,
  shotSpeakers,
  shotViewChoice,
  shotViewRefusal,
  staleShotViews,
  viewBeatClause,
  stagingMoveWord,
  stagePlayblastIsStale,
  stagingPromptClause,
  stageBoardAnimatic,
  stageBoardAnimaticIsStale,
  stageBoardStagings,
  stagingBoardClause,
  STAGE_PLATE_DETAIL,
  scenePlateName,
  stagePlateTileLabel,
  stageBriefForRouting,
  stageRoutingCitations,
  supportsMode,
  type AppSettings,
  type BenchComposer,
  type BenchReferenceToken,
  type BenchSession,
  type BenchSubject,
  type ManifestModel,
  type ModelManifest,
  type OpenedOn,
  type PlacePicture,
  type PreviousFramePlan,
  type PreviousFrameState,
  type ProductionBundle,
  type ReferenceKind,
  type SceneRecord,
  type Shot,
  type ShotStaging,
  type ShotViewProblem,
  type WorldBundle,
  sceneUnderLook,
} from "@arke-studio/contracts";

export interface PreparedBenchSubject {
  subject: import("@arke-studio/contracts").VisualBenchSubject;
  title: string;
  composer: BenchComposer;
  references: BenchReferenceToken[];
}

export interface SubjectSourceReader {
  read(path: string): Promise<{ hash: string } | { refused: string }>;
  durationSec(path: string): Promise<number | null>;
}

export type PrepareBenchSubjectResult =
  | { ok: true; prefill: PreparedBenchSubject }
  | { ok: false; reason: string };

/** The production route seeds the Bench picker; a disabled or stranded choice is not substituted. */
export function subjectModelFor(
  production: ProductionBundle,
  capability: "image" | "video",
  settings: AppSettings | null,
  manifest: ModelManifest | null,
): ManifestModel | null {
  if (manifest === null) return null;
  const chosen = production.meta.models?.[capability];
  const model = chosen
    ? manifest.models.find((candidate) => candidate.id === chosen && candidate.capability === capability) ?? null
    : modelForCapability(manifest, settings?.routing, capability);
  return model !== null && !settings?.models.disabled.includes(model.id) ? model : null;
}

/** Board identity follows the production's known route cap even when that route is stranded. */
function subjectPackingModelFor(
  production: ProductionBundle,
  settings: AppSettings | null,
  manifest: ModelManifest | null,
): ManifestModel | null {
  const chosen = production.meta.models?.video;
  return chosen === undefined
    ? subjectModelFor(production, "video", settings, manifest)
    : manifest?.models.find((candidate) => candidate.id === chosen && candidate.capability === "video") ?? null;
}

function episodeFor(production: ProductionBundle, sceneId: string): import("@arke-studio/contracts").VisualBenchSubject["episode"] {
  const episode = production.episodes.find((candidate) => candidate.scenes.includes(sceneId as never));
  return episode
    ? { id: episode.id, order: episode.order, title: episode.title }
    : undefined;
}

function subjectContext(production: ProductionBundle, scene: SceneRecord) {
  const episode = episodeFor(production, scene.id);
  return {
    productionId: production.meta.id,
    productionTitle: production.meta.title,
    ...(episode !== undefined ? { episode } : {}),
    sceneId: scene.id,
    sceneNumber: scene.number,
    sceneTitle: scene.title,
  };
}

function sheetOrder(shots: readonly Shot[], world: WorldBundle) {
  const found = new Map<string, ReturnType<typeof resolveCast>["cast"][number]>();
  for (const shot of shots) {
    for (const entry of resolveCast(shot.description, world.sheets).cast) {
      if (!found.has(entry.sheet.id)) found.set(entry.sheet.id, entry);
    }
  }
  return [...found.values()];
}

function assembledPromptSheetVersions(
  shots: readonly Shot[],
  scene: SceneRecord,
  world: WorldBundle,
): Record<string, number> {
  const versions: Record<string, number> = {};
  for (const { sheet } of sheetOrder(shots, world)) versions[sheet.id] = sheet.version;
  // The scene's place enters only a prompt one of these shots takes it for (issue 3152).
  const location = !scenePlaceApplies(scene, shots, world.sheets)
    ? undefined
    : world.sheets.find((sheet) => sheet.id === scene.inherits?.location);
  if (location !== undefined) versions[location.id] = location.version;
  return versions;
}

async function sourceToken(
  path: string,
  kind: ReferenceKind,
  token: string,
  reader: SubjectSourceReader,
  extra: Omit<BenchReferenceToken, "token" | "kind" | "source">,
): Promise<BenchReferenceToken | null> {
  const read = await reader.read(path);
  if ("refused" in read) return null;
  return {
    token,
    kind,
    source: { source: "world-file", path, hash: read.hash as never },
    ...extra,
  };
}

/** One picture of a place a subject sends where its shots name views, by the token it rides as (issue 3367). */
interface SubjectView {
  /** Absent when the file could not be read, so no token carries it. */
  token?: string;
  sheetId: string;
  place: string;
  viewId?: string;
  view: string | null;
  /** Whether a shot named it: a named view that does not ride refuses the subject. */
  named: boolean;
  shotIds: string[];
}

/**
 * The sheets a subject's shots send, in order: everyone and everywhere they cite, then any place
 * a shot names a view of without citing it (issue 3367) — the scene's own, which a shot citing
 * no place is set in. A subject sends no uncited place otherwise, and that is unchanged.
 */
function subjectSheets(shots: readonly Shot[], world: WorldBundle, scene: SceneRecord) {
  const ordered = sheetOrder(shots, world).map((entry) => entry.sheet);
  for (const shot of shots) {
    const choice = shotViewChoice(scene, shot, world.sheets, world.referenceKits);
    if (choice?.view !== undefined && !ordered.some((sheet) => sheet.id === choice.location.id)) ordered.push(choice.location);
  }
  return ordered;
}

async function sheetTokens(
  shots: readonly Shot[],
  world: WorldBundle,
  production: ProductionBundle,
  scene: SceneRecord,
  reader: SubjectSourceReader,
  mode: "image" | "video",
  startAt = 1,
): Promise<{ references: BenchReferenceToken[]; views: SubjectView[] }> {
  const references: BenchReferenceToken[] = [];
  let image = startAt;
  const scope = { productionId: production.meta.id, sceneId: scene.id };
  // A place whose shots name views sends each of them (issue 3367), labelled; any other sheet
  // sends the one picture it always sent.
  const viewed = new Map<string, PlacePicture[]>();
  // The composer's mode, as dispatch planning passes the model's: a place handed to a clip is
  // its view, never its labelled sheet (issue 3194).
  const decisions = subjectSheets(shots, world, scene).flatMap((sheet) => {
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheet.id) ?? null;
    if (sheet.type === "location") {
      const pictures = viewPicturesOf({ sheet, kit, scene, shots, sheets: world.sheets, kits: world.referenceKits, scope, capability: mode });
      if (pictures.some((picture) => picture.named)) {
        viewed.set(sheet.id, pictures);
        return pictures.map((picture) => picture.decision);
      }
    }
    // The look the shot names comes first (issue 3178); a board wears its first shot's choice.
    const lookId = groupLookId(shots, sheet.id);
    return [attachmentFor(kit, sheet, "primary", { ...scope, ...(lookId !== undefined ? { lookId } : {}) }, mode)];
  });
  const tokenOf = new Map<string, string>();
  for (const bound of bindReferences(decisions, world.sheets)) {
    // Only a sheet's pictures are bound here; the last frame of the shot before is a tile of its own.
    if (bound.mode === "previous-frame") continue;
    const sheet = world.sheets.find((candidate) => candidate.id === bound.sheetId)!;
    const view = decisions.find((decision) => decision.sheetId === bound.sheetId && decision.file === bound.file)?.view;
    const entry = await sourceToken(
      bound.file,
      "image",
      benchTokenFor("image", image),
      reader,
      {
        label: view === undefined ? `${sheet.name} · v${sheet.version}` : `${sheet.name} · ${view.name}`,
        detail: `@${sheet.id} · ${bound.rolePhrase}`,
        sheetId: sheet.id,
        sheetVersion: sheet.version,
        ride: "when-supported",
        productionBinding: {
          subject: bound.subject,
          rolePhrase: bound.rolePhrase,
          mode: bound.mode,
        },
        subjectRole: "reference",
      },
    );
    if (entry !== null) {
      references.push(entry);
      tokenOf.set(bound.file, entry.token);
      image += 1;
    }
  }
  const views = [...viewed].flatMap(([sheetId, pictures]) => pictures.map((picture): SubjectView => {
    const token = picture.decision.file === null ? undefined : tokenOf.get(picture.decision.file);
    return {
      ...(token !== undefined ? { token } : {}),
      sheetId,
      place: world.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId,
      ...(picture.decision.view !== undefined ? { viewId: picture.decision.view.id } : {}),
      view: picture.decision.view?.name ?? null,
      named: picture.named,
      shotIds: picture.shotIds,
    };
  }));
  return { references, views };
}

/**
 * Why a subject cannot send the views its shots name, or null (issue 3367): a view replaced or
 * gone from its place's kit, or one the route leaves behind. Refused here, before a Bench opens
 * or a card is priced, rather than sent with another side of the room. A route that takes the
 * members' frames instead sends no picture of any place, and leaves nothing to refuse.
 */
function subjectViewRefusal(
  shots: readonly Shot[],
  scene: SceneRecord,
  world: WorldBundle,
  views: readonly SubjectView[],
  references: readonly BenchReferenceToken[],
  routing: Pick<BenchComposer, "activeTokens" | "keyframeTokens">,
  model: ManifestModel | null,
): string | null {
  const said = (problems: ShotViewProblem[]) => problems.length === 0 ? null : capitalised(problems.map(shotViewRefusal).join(" · "));
  const stale = said(staleShotViews(scene, shots, world.sheets, world.referenceKits));
  if (stale !== null || model === null || routing.keyframeTokens.length > 0) return stale;
  const riding = new Set(routing.activeTokens);
  // What the subject asks to send as pictures: every place and person, its frames aside.
  const needed = references.filter((reference) => reference.kind === "image" && reference.subjectRole !== "board-frame").length;
  return said(views.flatMap((view) => !view.named || (view.token !== undefined && riding.has(view.token)) ? [] : view.shotIds.flatMap((shotId): ShotViewProblem[] => {
    const shot = shots.find((candidate) => candidate.id === shotId);
    // Only the shots that named it: a shot sent with this picture as its place's own did not ask.
    if (shot === undefined || shot.view?.location !== view.sheetId || shot.view.viewId !== view.viewId) return [];
    const at = { shotId, number: shot.number, place: view.place, view: view.view };
    return [view.token === undefined
      ? { ...at, problem: "unreadable" }
      : { ...at, problem: "no-room", model: model.displayName, limit: model.accepts.referenceImages, needed }];
  })));
}

/**
 * The views a subject's shots name that a request leaves out of the pictures it sends (issue
 * 3367; codex on PR 3371). The prefill refuses what its own route cannot carry, but a session
 * outlives its prefill: one opened on a roomy model, or on none, is rerouted when the model
 * changes, and the view the new route drops went unsent while the gate stayed quiet, since a
 * single shot's brief cites no picture for the mention check to miss. So the dispatch gate asks
 * again, of the exact files going. A view the route had room for was taken off by hand, and is
 * said so; a request sent as frames carries no picture of any place, so the gate skips it.
 */
export function subjectViewsLeftOut(
  world: WorldBundle,
  subject: Exclude<BenchSubject, { kind: "production" }>,
  sent: readonly string[],
  model: Pick<ManifestModel, "displayName" | "accepts">,
): ShotViewProblem[] {
  const scene = world.productions.find((candidate) => candidate.meta.id === subject.productionId)?.scenes.find((candidate) => candidate.id === subject.sceneId);
  if (scene === undefined) return [];
  const shots = orderedShots(scene);
  const members = subject.kind === "shot"
    ? shots.filter((shot) => shot.id === subject.shotId)
    : subject.members.flatMap((member) => shots.filter((shot) => shot.id === member.shotId));
  const missing = members.flatMap((shot) => {
    const choice = shotViewChoice(scene, shot, world.sheets, world.referenceKits);
    if (choice?.view === undefined) return [];
    const file = `references/${choice.location.id}/${choice.view.file}`;
    return sent.includes(file) ? [] : [{ shot, choice, file }];
  });
  // Every picture going, and each view that should be going with them.
  const needed = new Set([...sent, ...missing.map((entry) => entry.file)]).size;
  const limit = model.accepts.referenceImages;
  return missing.map(({ shot, choice }): ShotViewProblem => {
    const at = { shotId: shot.id, number: shot.number, place: choice.location.name, view: choice.name };
    return needed > limit ? { ...at, problem: "no-room", model: model.displayName, limit, needed } : { ...at, problem: "detached" };
  });
}

/** A refusal reads as a sentence where a person meets it, as the dispatch gate's own do. */
function capitalised(text: string): string {
  return text.length === 0 ? text : `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}

/**
 * Each speaker's designated sample as a tile (SPEC-036 R-23), which is the voice the scene's cast
 * plan sends for that character (issue 3381). Who speaks is the plan's own reading, so no tile
 * names a voice the plan would not carry and none is missing for one it does. The tile is shown,
 * never sent: `subjectReferenceRouting` keeps it out of both lanes.
 */
async function voiceTokens(
  shots: readonly Shot[],
  scene: SceneRecord,
  world: WorldBundle,
  reader: SubjectSourceReader,
): Promise<BenchReferenceToken[]> {
  const references: BenchReferenceToken[] = [];
  for (const speaker of shotSpeakers(scene, shots).speakers) {
    const sheet = world.sheets.find((candidate) => candidate.id === speaker);
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === speaker) ?? null;
    const sample = designatedVoiceSample(kit);
    if (sheet === undefined || sample === null) continue;
    const durationSec = await reader.durationSec(sample.file);
    const entry = await sourceToken(
      sample.file,
      "audio",
      benchTokenFor("audio", references.length + 1),
      reader,
      {
        label: `voice sample · @${speaker}`,
        detail: durationSec === null ? sheet.name : `${sheet.name} · ${durationSec.toFixed(1)}s`,
        sheetId: sheet.id,
        sheetVersion: sheet.version,
        ...(durationSec !== null ? { durationSec } : {}),
        ride: "when-supported",
        subjectRole: "audio",
      },
    );
    if (entry !== null) references.push(entry);
  }
  return references;
}

/**
 * The last frame of the shot before a subject's first shot, where that shot opens on it as a
 * reference (issue 3450): the still, or why there is none. Undefined where the shot does not ask,
 * or is its scene's first. One reading for the prefill, the dispatch gate and the take's record.
 */
function subjectPreviousFrame(production: ProductionBundle, scene: SceneRecord, world: WorldBundle, opening: Shot | undefined): PreviousFrameState | undefined {
  if (opening === undefined || !opensOnPreviousAsReference(production.meta, opening)) return undefined;
  return previousFrameFor({ shots: orderedShots(scene), shotId: opening.id, selections: production.selections, artifacts: world.artifacts, productionId: production.meta.id });
}

/**
 * Whether everyone a subject's shots name has a picture of their own going with the last frame of
 * the shot before (issue 3498), so its words leave their faces to those pictures. With no model
 * chosen nothing rides yet, and a person's tile counts where it is placed, as a view is cited.
 */
function subjectFacesRide(shots: readonly Shot[], world: WorldBundle, placed: readonly BenchReferenceToken[], riding: ReadonlySet<string>, model: ManifestModel | null): boolean {
  const going = placed.flatMap((entry) => (entry.kind === "image" && entry.sheetId !== undefined && (model === null || riding.has(entry.token)) ? [entry.sheetId] : []));
  return ownFacesRide(shots, world.sheets, new Set(going));
}

/**
 * The brief as what goes can bear it (issue 3498). The prefill leaves faces to everyone's own
 * pictures only where all of them were going, but a session outlives its prefill: a person's tile
 * taken off, or a new route that leaves it behind, would send words telling the model to take a
 * face from a picture it never gets. Then the frame's words go as they were, and that face stays
 * the frame's. Only the words sent change; the session keeps the brief as written.
 */
export function subjectFacesBrief(world: WorldBundle, subject: Exclude<BenchSubject, { kind: "production" }>, riding: readonly BenchReferenceToken[], brief: string): string {
  const frame = riding.find(isPreviousFrameTile);
  if (frame === undefined) return brief;
  const own = previousFrameWords(1, `@${frame.token}`, true).opening;
  if (!brief.includes(own)) return brief;
  const scene = world.productions.find((candidate) => candidate.meta.id === subject.productionId)?.scenes.find((candidate) => candidate.id === subject.sceneId);
  const ids = subject.kind === "shot" ? [subject.shotId] : subject.members.map((member) => member.shotId);
  const shots = scene === undefined ? [] : orderedShots(scene).filter((shot) => ids.includes(shot.id));
  const going = new Set(riding.flatMap((entry) => (entry.kind === "image" && entry.sheetId !== undefined ? [entry.sheetId] : [])));
  return ownFacesRide(shots, world.sheets, going) ? brief : brief.split(own).join(previousFrameWords(1, `@${frame.token}`).opening);
}

/** That still as a Bench tile: the first picture, named for the shot it closes. */
function previousFrameToken(frame: PreviousFramePlan): BenchReferenceToken {
  return {
    token: benchTokenFor("image", 1),
    kind: "image",
    source: { source: "artifact", artifactId: frame.artifactId as never, hash: frame.hash as never },
    label: `Shot ${frame.fromShotNumber} · last frame`,
    detail: PREVIOUS_FRAME_ROLE,
    ride: "when-supported",
    subjectRole: "reference",
  };
}

/**
 * The prefill's own refusal where the route it opens on would leave that frame behind (issue
 * 3450): a model that takes no pictures. Said before a Bench opens or a card is priced, never
 * answered with a clip made from the words alone. With no model chosen nothing rides yet, and
 * dispatch asks again.
 */
function previousFrameLeftBehind(
  opening: Shot,
  state: PreviousFrameState | undefined,
  tile: BenchReferenceToken | null,
  routing: Pick<BenchComposer, "activeTokens">,
  model: ManifestModel | null,
): string | null {
  if (state === undefined || !("frame" in state) || tile === null || model === null || routing.activeTokens.includes(tile.token)) return null;
  return capitalised(`shot ${opening.number} opens on shot ${state.frame.fromShotNumber}'s last frame, and ${model.displayName} cannot carry it · choose a model that takes pictures`);
}

/**
 * Why a subject's request cannot go as it stands, where its first shot opens on the last frame of
 * the shot before (issue 3450), or null. The prefill puts the still on the request, but a session
 * outlives its prefill: the shot before can accept another take, the shot can start asking after
 * the session opened, and a person can take the picture off. Each would send a clip that opens
 * on nothing, or on footage that is no longer the scene, so dispatch asks again of what is
 * going. A request sent as frames is not asked: the frame lane takes no other picture.
 */
export function subjectPreviousFrameProblem(
  world: WorldBundle,
  subject: Exclude<BenchSubject, { kind: "production" }>,
  riding: readonly BenchReferenceToken[],
  rerun: boolean,
): string | null {
  const production = world.productions.find((candidate) => candidate.meta.id === subject.productionId);
  const scene = production?.scenes.find((candidate) => candidate.id === subject.sceneId);
  if (production === undefined || scene === undefined) return null;
  const openingId = subject.kind === "shot" ? subject.shotId : subject.members[0]?.shotId;
  const state = subjectPreviousFrame(production, scene, world, orderedShots(scene).find((shot) => shot.id === openingId));
  if (state === undefined) return null;
  if ("unavailable" in state) return capitalised(state.unavailable);
  const tiles = riding.filter(isPreviousFrameTile);
  // The still going is judged by what it was cut from, not by being the one the shelf prefers
  // now: accepting the same take again cuts a second still of the same end, and a session that
  // holds the first is as current as it was. Only another take, or another cut point in the
  // same footage, makes it the wrong picture.
  const end = world.artifacts.find((candidate) => candidate.id === state.frame.artifactId)?.boundaryExtraction;
  const sameEnd = (tile: BenchReferenceToken): boolean => {
    if (tile.source.source !== "artifact") return false;
    const artifactId = tile.source.artifactId;
    if (artifactId === state.frame.artifactId) return true;
    const cut = world.artifacts.find((candidate) => candidate.id === artifactId && candidate.kind === "image")?.boundaryExtraction;
    return cut !== undefined && end !== undefined && cut.sourceTakeId === end.sourceTakeId && cut.mediaTakeId === end.mediaTakeId && cut.atSec === end.atSec;
  };
  if (tiles.some(sameEnd)) return null;
  const opens = `shot ${orderedShots(scene).find((shot) => shot.id === openingId)!.number} opens on shot ${state.frame.fromShotNumber}'s last frame`;
  // A still of another take: that shot has chosen again since, and this request shows the old end.
  if (tiles.length > 0) {
    return capitalised(rerun
      ? `${opens}, and shot ${state.frame.fromShotNumber} has accepted another take since this one · generate a current take instead`
      : `${opens}, and shot ${state.frame.fromShotNumber} has accepted another take since · rebuild the session`);
  }
  return capitalised(rerun
    ? `${opens}, and this take was made without it · generate a current take instead`
    : `${opens}, which is not attached · rebuild the session`);
}

/**
 * The take and the still a request opened on (issue 3450), for the take's record: read off the
 * tile that carried the frame and the still's own account of what it was cut from. Undefined
 * where no such tile rode.
 */
export function openedOnOf(world: Pick<WorldBundle, "artifacts" | "productions">, productionId: string | undefined, riding: readonly BenchReferenceToken[]): OpenedOn | undefined {
  const tile = riding.find(isPreviousFrameTile);
  if (tile === undefined || tile.source.source !== "artifact") return undefined;
  const artifactId = tile.source.artifactId;
  const artifact = world.artifacts.find((candidate) => candidate.id === artifactId);
  const cut = artifact?.boundaryExtraction;
  if (artifact === undefined || cut === undefined) return undefined;
  const take = world.productions.find((candidate) => candidate.meta.id === productionId)?.takes.find((candidate) => candidate.id === cut.sourceTakeId);
  const shotId = take?.coversShots[0];
  return { takeId: cut.sourceTakeId, ...(shotId !== undefined ? { shotId } : {}), artifact: { id: artifact.id, hash: artifact.hash }, atSec: cut.atSec };
}

/** The scene's location plate as a Bench tile, the first picture unless one rides ahead of it; null when there is none, it is set not to ride, or its file is gone. */
function plateToken(scene: SceneRecord, world: WorldBundle, at = 1): BenchReferenceToken | null {
  const plate = scene.blocking?.plate;
  if (plate === undefined || plate.rides === false) return null;
  if (plate.source.source === "artifact") {
    const artifactId = plate.source.artifactId;
    if (!world.artifacts.some((candidate) => candidate.id === artifactId && candidate.kind === "image")) return null;
  }
  return {
    token: benchTokenFor("image", at),
    kind: "image",
    source: plate.source.source === "artifact"
      ? { source: "artifact", artifactId: plate.source.artifactId, hash: plate.source.hash }
      : { source: "world-file", path: plate.source.path, hash: plate.source.hash },
    label: stagePlateTileLabel(plate),
    detail: STAGE_PLATE_DETAIL,
    ride: "when-supported",
    subjectRole: "reference",
  };
}

/**
 * The filed playblast as a reference tile: the artifact the Stage exported, named for what it
 * is. Only current output may ride; compatible routes carry the video alongside the beats.
 */
function playblastToken(
  staging: ShotStaging,
  scene: SceneRecord,
  world: WorldBundle,
  shown: { durationSec: number; aspect: string; lens: string | undefined },
): BenchReferenceToken | null {
  const pinned = staging.playblast;
  if (pinned === undefined) return null;
  const artifact = world.artifacts.find((candidate) => candidate.id === pinned.artifactId);
  if (artifact === undefined || artifact.kind !== "video") return null;
  const resolved = resolvedShotStaging(scene, staging);
  // The recording baked in a staging, a length, an aspect and a lens; any of them moving on
  // makes it a file of a shot that no longer exists this way, and the tile says so.
  const moved = stagePlayblastIsStale(scene, staging, shown);
  if (moved) return null;
  return {
    token: benchTokenFor("video", 1),
    kind: "video",
    source: { source: "artifact", artifactId: artifact.id, hash: artifact.hash },
    label: `Staging · Playblast v${pinned.version}`,
    detail: `${staging.keys.length} keys · ${stagingMoveWord(staging.keys, resolved.cast, staging.rig)}`,
    ...(artifact.mediaInfo !== undefined ? { durationSec: artifact.mediaInfo.durationSec } : {}),
    ride: "when-supported",
    subjectRole: "reference",
  };
}

/** A board's cut animatic (issue 1824) rides as its Video 1 while every member still shows as recorded. */
function animaticToken(scene: SceneRecord, world: WorldBundle, members: readonly string[], aspect: string, letter: string): BenchReferenceToken | null {
  const pin = stageBoardAnimatic(scene, members);
  if (pin === null || stageBoardAnimaticIsStale(scene, pin, aspect) || pin.sourceFingerprint !== stageBoardFingerprint(scene, members, aspect)) return null;
  const artifact = world.artifacts.find((candidate) => candidate.id === pin.artifactId);
  if (artifact === undefined || artifact.kind !== "video") return null;
  return {
    token: benchTokenFor("video", 1),
    kind: "video",
    source: { source: "artifact", artifactId: artifact.id, hash: artifact.hash },
    label: `Board ${letter} · animatic`,
    detail: `${members.length} cuts · ${pin.durationSec.toFixed(1)} s`,
    ...(artifact.mediaInfo !== undefined ? { durationSec: artifact.mediaInfo.durationSec } : {}),
    ride: "when-supported",
    subjectRole: "reference",
  };
}

function admittedTokens(references: readonly BenchReferenceToken[], model: ManifestModel | null): string[] {
  if (model === null) return [];
  const mapped = new Set(mappedReferenceKinds(model.provider));
  const carried: Array<{ kind: ReferenceKind; durationSec: number | null }> = [];
  const admitted: string[] = [];
  for (const reference of references) {
    if (!mapped.has(reference.kind)) continue;
    const item = { kind: reference.kind, durationSec: reference.kind === "image" ? 0 : (reference.durationSec ?? null) };
    const verdict = admitReference(item, carried, model);
    if (!verdict.ok) continue;
    carried.push(item);
    admitted.push(reference.token);
  }
  return admitted;
}

/** Re-evaluate which current subject references ride when its chosen route changes. */
export function subjectReferenceRouting(
  references: readonly BenchReferenceToken[],
  subject: BenchSubject,
  model: ManifestModel | null,
): Pick<BenchComposer, "activeTokens" | "keyframeTokens"> {
  if (subject.kind === "production") return { activeTokens: [], keyframeTokens: [] };
  if (model === null) return { activeTokens: [], keyframeTokens: [] };
  // A speaker's voice tile rides in neither lane (issue 3381, SPEC-036 R-44): its sample goes
  // inside the cast plan dispatch builds, where the route, the budget and the rights are checked.
  // As a loose file beside the plan it was refused by Wan 3.0, which takes no other audio, and on
  // Seedance and H3 it went twice, once without the cloud-upload right the plan asks for.
  const routable = references.filter((reference) => reference.subjectRole !== "audio");
  const frames = routable.filter((reference) => reference.subjectRole === "board-frame");
  const ordinary = routable.filter((reference) => reference.subjectRole !== "board-frame");
  // Stage motion is the primary structural reference on routes that can receive it.
  const motion = ordinary.filter(reference=>reference.kind === "video");
  const motionTokens = admittedTokens([...motion,...(subject.kind === "shot" ? routable : [...ordinary,...frames]).filter(reference=>reference.kind!=="video")],model);
  // An admitted blockout video leads: a shot's playblast, or a board's cut animatic (issue 1824),
  // which carries the cuts and the camera that a sequence of stills cannot.
  if((subject.kind === "shot" || subject.kind === "board") && motion.some(reference=>motionTokens.includes(reference.token))) return {activeTokens:motionTokens,keyframeTokens:[]};
  if (
    subject.kind === "shot" &&
    model.capability === "video" &&
    frames.length > 0
  ) {
    if (frames.length === 2 && supportsMode(model, "first-and-last-frame")) {
      return { activeTokens: [], keyframeTokens: frames.map(frame => frame.token) };
    }
    if (supportsMode(model, "first-frame")) return { activeTokens: [], keyframeTokens: [frames[0]!.token] };
  }
  // A complete frame sequence is structural guidance, not a bag of optional references. Keep it
  // intact in the keyframe lane even when this model cannot carry it, so dispatch refuses by name
  // instead of silently truncating it or spending on a less faithful ordinary-reference route.
  if (subject.kind === "board" && frames.length === subject.members.length) {
    return { activeTokens: [], keyframeTokens: frames.map((reference) => reference.token) };
  }
  return {
    activeTokens: admittedTokens(subject.kind === "shot" ? routable : [...ordinary, ...frames], model),
    keyframeTokens: [],
  };
}

/** Re-route production-owned references while preserving every user-owned lane exactly. */
export function subjectSessionReferenceRouting(
  session: BenchSession,
  model: ManifestModel | null,
): Pick<BenchComposer, "activeTokens" | "keyframeTokens"> | undefined {
  if (session.subject === undefined) return undefined;
  const subjectTokens = new Set(session.subjectTokens);
  const references = session.subjectTokens.flatMap((token) => {
    const reference = session.tokenRegistry.find((candidate) => candidate.token === token);
    return reference === undefined ? [] : [reference];
  });
  const routed = subjectReferenceRouting(references, session.subject, model);
  const mergeLane = (current: readonly string[], subjectLane: readonly string[]): string[] => {
    const routedTokens = new Set(subjectLane);
    const merged = current.filter((token) => !subjectTokens.has(token) || routedTokens.has(token));
    for (const token of subjectLane) {
      if (!merged.includes(token)) merged.push(token);
    }
    return merged;
  };
  return {
    activeTokens: mergeLane(session.composer.activeTokens, routed.activeTokens),
    keyframeTokens: mergeLane(session.composer.keyframeTokens, routed.keyframeTokens),
  };
}

/**
 * A rerouted subject session's brief (issue 1817). The prefill wrote its References and follow
 * lines for the route it opened on; when a model switch reroutes the subject's references, those
 * lines are rewritten for exactly what rides now, so the brief never cites a reference the route
 * dropped and a video that starts riding is followed as the take records.
 */
export function subjectRoutedBrief(
  session: BenchSession,
  riding: readonly string[],
  composer: Pick<BenchComposer, "brief" | "params">,
  nameOf: (sheetId: string) => string,
): string {
  if (session.subject === undefined || session.subject.kind === "production") return composer.brief;
  const references = session.subjectTokens.flatMap((token) => session.tokenRegistry.find((candidate) => candidate.token === token) ?? []);
  const follow = composer.params.kind === "video" ? composer.params.follow ?? "camera-action" : "camera-action";
  return stageBriefForRouting(composer.brief, { ...stageRoutingCitations(references, riding, nameOf), follow });
}

function boardFor(
  production: ProductionBundle,
  scene: SceneRecord,
  world: WorldBundle,
  packing: { maxDurationSec?: number; maxMembers?: number } | null,
  memberShotIds: readonly string[],
) {
  const shots = orderedShots(scene);
  const packed = packBoards(
    packShotsFor({
      scene,
      shots,
      selections: production.selections,
      takes: production.takes,
      castOf: (shot) =>
        resolveCast(shot.description, world.sheets).cast
          .filter((entry) => entry.sheet.type === "character")
          .map((entry) => entry.sheet.id),
      defaultDurationSec: DEFAULT_SHOT_SEC,
    }),
    packing?.maxDurationSec ?? 10,
    new Set(scene.boards?.splits ?? []),
    new Set(scene.boards?.merges ?? []),
    (shotId) => subjectShotHasFrame(production, world, shotId),
    packing?.maxMembers,
    scene.boards?.targetSec,
  );
  if (!packed.ok) return null;
  return packed.boards.find((candidate) => candidate.memberShotIds.join("\n") === memberShotIds.join("\n")) ?? null;
}

function subjectShotHasFrame(production: ProductionBundle, world: WorldBundle, shotId: string): boolean {
  if (hasOwnFrame(production.selections[shotId], world.artifacts)) return true;
  const accepted = production.selections[shotId]?.acceptedTakeId;
  const take = accepted === undefined
    ? undefined
    : production.takes.find((candidate) => candidate.id === accepted);
  return take?.kind === "frame" || take?.kind === "still";
}

/** The bands still derive this exact board under the constraints that opened the session. */
export function boardSubjectIsCurrent(world: WorldBundle, subject: Extract<BenchSubject, { kind: "board" }>): boolean {
  const production = world.productions.find((candidate) => candidate.meta.id === subject.productionId);
  const scene = production?.scenes.find((candidate) => candidate.id === subject.sceneId);
  return production !== undefined && scene !== undefined &&
    boardFor(production, scene, world, subject.packing, subject.members.map((member) => member.shotId)) !== null;
}

/** Resolve an identity-only handoff against the current world and prepare one atomic Bench prefill. */
export async function prepareBenchSubject(
  world: WorldBundle,
  input: {
    productionId: string;
    sceneId: string;
    subject: { kind: "shot"; shotId: string } | { kind: "board"; memberShotIds: string[] };
    /**
     * A shot opens in image mode unless the Stage asks for the clip (SPEC-036 R-23). A board is a
     * clip whatever this says; `image` marks one read only to make its members' stills.
     */
    mode?: "image" | "video";
    /** How closely a staged clip follows its playblast; a rebuild keeps the session's choice. */
    follow?: "camera-action" | "camera";
    settings: AppSettings | null;
    manifest: ModelManifest | null;
    sources: SubjectSourceReader;
  },
): Promise<PrepareBenchSubjectResult> {
  const production = world.productions.find((candidate) => candidate.meta.id === input.productionId);
  if (production === undefined) return { ok: false, reason: "That production is no longer in this world." };
  const scene = production.scenes.find((candidate) => candidate.id === input.sceneId);
  if (scene === undefined) return { ok: false, reason: "That scene is no longer in this production." };
  const shots = orderedShots(scene);
  const aspect = productionAspect(production.meta);
  const style = productionStyleFor(production.meta, world.artDirection.description);

  if (input.subject.kind === "shot") {
    const shotId = input.subject.shotId;
    const shot = shots.find((candidate) => candidate.id === shotId);
    if (shot === undefined) return { ok: false, reason: "That shot is no longer in this scene." };
    const mode = input.mode ?? "image";
    const model = subjectModelFor(production, mode, input.settings, input.manifest);
    // A clip made from references that opens on the shot before sends that shot's last frame as
    // its first picture (issue 3450), ahead of the plate and everyone's pictures. A still asks
    // nothing of the shot before.
    const opensOn = mode === "video" ? subjectPreviousFrame(production, scene, world, shot) : undefined;
    if (opensOn !== undefined && "unavailable" in opensOn) return { ok: false, reason: capitalised(opensOn.unavailable) };
    const lastFrame = opensOn === undefined ? null : previousFrameToken(opensOn.frame);
    let next = lastFrame === null ? 1 : 2;
    // A staged clip's location plate rides first of the place's pictures (issue 1818, design turn
    // 229h): the picture the set was built from, so the generator sees the place the blockout
    // moves through.
    const plate = mode === "video" && shot.staging !== undefined ? plateToken(scene, world, next) : null;
    if (plate !== null) next += 1;
    const placed = await sheetTokens([shot], world, production, scene, input.sources, mode, next);
    const references = [...(lastFrame === null ? [] : [lastFrame]), ...(plate === null ? [] : [plate]), ...placed.references];
    const staging = mode === "video" ? shot.staging : undefined;
    const shown = {
      durationSec: shot.durationSec ?? DEFAULT_SHOT_SEC,
      aspect,
      lens: effectiveFraming(scene, shot).lens,
    };
    const fingerprintCurrent = !staging?.playblast?.sourceFingerprint || staging.playblast.sourceFingerprint === stageSourceFingerprint(scene,shot,aspect);
    // The clip is where the move matters. The playblast rides as Video where the route carries
    // video, and the blockout reaches every route as the brief's words. No Stage still rides as an
    // image (turn 231, rule 10): the opening frame and the playblast's reference frames are grey
    // mannequins, and as image references they stood beside, or in place of, the real place and
    // people. The images are the plate and the cast's pictures, numbered as 229h draws them.
    const playblast = staging === undefined || !fingerprintCurrent
      ? null
      : playblastToken(staging, scene, world, shown);
    const selection = production.selections[shot.id];
    const frameArtifactId = selection?.startFrameArtifactId;
    const frameArtifact = frameArtifactId === undefined || frameArtifactId === null
      ? undefined
      : world.artifacts.find((candidate) => candidate.id === frameArtifactId);
    // A current blockout stands for the shot's composition, so the storyboard frame stays out of
    // that handoff, as it did while the opening frame stood for it. So does a shot that opens on
    // the last frame of the shot before (issue 3450): on a first-frame route its own frame would
    // take the request, and every picture with it, the frame it asked to open on among them.
    if (playblast === null && lastFrame === null && hasOwnFrame(selection, world.artifacts) && frameArtifact?.kind === "image") {
      references.push({
        token: benchTokenFor("image", references.length + 1),
        kind: "image",
        source: { source: "artifact", artifactId: frameArtifact.id, hash: frameArtifact.hash },
        label: `Shot ${shot.number} · storyboard frame`,
        detail: "the storyboard frame for this shot",
        ride: "when-supported",
        subjectRole: "board-frame",
      });
    }
    if (playblast !== null) references.push(playblast);
    const nameOf = (sheetId: string) => world.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId;
    // The production's look lies beneath the scene's camera here as in the plan (design turn 287).
    const plannedPrompt = promptFor(world.meta, world.sheets, sceneUnderLook(scene, production.meta.look), shot, style, undefined, mode);
    // A clip whose scene has a Score is sent the Score, translated by code (design turn 291 rule 12,
    // epic 3511): its going in, its locks, where everyone is, its camera, each line on its clock with
    // how it is played, and the dialogue as one list. A prompt written by hand still owns its words.
    const scored = mode === "video"
      ? scorePromptFor({ sheets: world.sheets, look: production.meta.look, scene, shot, family: model?.family ?? "", aspect })
      : null;
    const prompt = scored ?? plannedPrompt.text;
    const routedSubject: BenchSubject = { kind: "shot", ...subjectContext(production, scene), promptSheetVersions: {}, shotId: shot.id, shotNumber: shot.number, shotTitle: shot.title, durationSec: shown.durationSec, aspect };
    const riding = new Set(subjectReferenceRouting(references, routedSubject, model).activeTokens);
    // The blockout reaches the model as words it can use (issue 1817): an opening line citing
    // each picture and the video by the number they ride under, the camera and the action as
    // timed lines, and — only when the video actually rides — how closely to follow it. A line
    // citing a reference the route does not carry would be refused at dispatch, so nothing that
    // is not riding is cited.
    const follow = input.follow ?? "camera-action";
    const videoRides = playblast !== null && riding.has(playblast.token);
    const cited = references
      .filter((entry) => riding.has(entry.token) && (entry.sheetId !== undefined || entry.kind === "video" || entry.detail === STAGE_PLATE_DETAIL))
      .map((entry) => `@${entry.token} ${entry.kind === "video" ? "the blockout" : entry.detail === STAGE_PLATE_DETAIL ? scenePlateName(scene.blocking!.plate!) : nameOf(entry.sheetId!)}`);
    // The shot says at its head that it carries on from that frame (issue 3450). With no model
    // chosen nothing rides yet and the frame is cited all the same, as a view is: dispatch
    // refuses by name if the route then leaves it behind.
    const said = lastFrame === null ? prompt
      : `${previousFrameWords(1, `@${lastFrame.token}`, subjectFacesRide([shot], world, placed.references, riding, model)).opening}\n\n${prompt}`;
    const brief = staging === undefined
      ? said
      : [
          said,
          cited.length === 0 ? null : `References: ${cited.join(" · ")}.`,
          stagingPromptClause(resolvedShotStaging(scene, staging), nameOf, shown.durationSec, {
            aspect,
            ...(shown.lens === undefined ? {} : { lens: shown.lens }),
            ...(videoRides ? { video: playblast!.token, follow } : {}),
          }),
        ].filter((part): part is string => part !== null).join("\n\n");
    const promptSheetVersions = !plannedPrompt.overridden
      ? assembledPromptSheetVersions([shot], scene, world)
      : { ...shot.promptOverride!.sheetVersions };
    const subject: BenchSubject = {
      kind: "shot",
      ...subjectContext(production, scene),
      promptSheetVersions,
      shotId: shot.id,
      shotNumber: shot.number,
      shotTitle: shot.title,
      durationSec: shot.durationSec ?? DEFAULT_SHOT_SEC,
      aspect,
    };
    const routing = subjectReferenceRouting(references, subject, model);
    const viewRefusal = subjectViewRefusal([shot], scene, world, placed.views, references, routing, model);
    if (viewRefusal !== null) return { ok: false, reason: viewRefusal };
    const frameRefusal = previousFrameLeftBehind(shot, opensOn, lastFrame, routing, model);
    if (frameRefusal !== null) return { ok: false, reason: frameRefusal };
    return {
      ok: true,
      prefill: {
        subject,
        title: benchSubjectTitle(subject),
        references,
        composer: {
          mode,
          provider: model?.provider ?? "",
          model: model?.id ?? "",
          params:
            mode === "video"
              ? { kind: "video", aspect, durationSec: shot.durationSec ?? DEFAULT_SHOT_SEC, sound: true, ...(playblast !== null ? { follow } : {}) }
              : { kind: "image", aspect, count: 1 },
          brief,
          ...routing,
        },
      },
    };
  }

  const model = subjectModelFor(production, "video", input.settings, input.manifest);
  const packingModel = subjectPackingModelFor(production, input.settings, input.manifest);
  const packing = {
    maxDurationSec: packingModel?.limits.maxDurationSec ?? 10,
    ...(packingModel?.limits.storyboardPanels !== undefined
      ? { maxMembers: packingModel.limits.storyboardPanels }
      : {}),
  };
  const board = boardFor(
    production,
    scene,
    world,
    packing,
    input.subject.memberShotIds,
  );
  if (board === null) return { ok: false, reason: "That board no longer matches the current scene." };
  const members = board.memberShotIds.map((id) => shots.find((candidate) => candidate.id === id)!);
  // A board opens where its first shot opens. Where that shot's clip is made from references and
  // it opens on the shot before, that shot's last frame is the board's first picture (issue
  // 3450), ahead of the plate and everyone's pictures: the shot before is the last of the board
  // before, and the frame is the end of its own segment of that board's accepted take. A board
  // read for its members' stills (`mode: "image"`) is not asked: a still opens on nothing.
  const opensOn = input.mode === "image" ? undefined : subjectPreviousFrame(production, scene, world, members[0]);
  if (opensOn !== undefined && "unavailable" in opensOn) return { ok: false, reason: capitalised(opensOn.unavailable) };
  const lastFrame = opensOn === undefined ? null : previousFrameToken(opensOn.frame);
  let first = lastFrame === null ? 1 : 2;
  // A board with a current animatic rides it as one reference video, with the plate first of the
  // place's pictures, as a staged shot does with its playblast (issue 1824, design turn 229h).
  const animatic = animaticToken(scene, world, board.memberShotIds, aspect, board.letter);
  const plate = animatic === null ? null : plateToken(scene, world, first);
  if (plate !== null) first += 1;
  const placed = await sheetTokens(members, world, production, scene, input.sources, "video", first);
  const sheets = [...(lastFrame === null ? [] : [lastFrame]), ...(plate === null ? [] : [plate]), ...placed.references];
  const frames: BenchReferenceToken[] = [];
  let nextImage = sheets.length + 1;
  // A board that opens on the last frame of the shot before sends no frames of its members (issue
  // 3450), as a shot that opens on it sends none of its own: a full set of them takes the keyframe
  // lane, and the request with it, the cast's pictures and that frame among them.
  for (const shot of lastFrame === null ? members : []) {
    const selection = production.selections[shot.id];
    const artifactId = selection?.startFrameArtifactId;
    const artifact = artifactId ? world.artifacts.find((candidate) => candidate.id === artifactId) : undefined;
    // A still chained onto a shot whose clip is made from references is not a frame of that shot:
    // it is the end of the shot before, which that clip opens on only where it asks. As a keyframe
    // it rode unasked and unexplained, the one picture the words said nothing of.
    if (artifact?.boundaryExtraction !== undefined && clipFromReferences(production.meta, shot)) continue;
    if (artifact?.kind === "image") {
      frames.push({
        token: benchTokenFor("image", nextImage++),
        kind: "image",
        source: { source: "artifact", artifactId: artifact.id, hash: artifact.hash },
        label: `Shot ${shot.number} · accepted frame`,
        detail: "visual keyframe",
        ride: "when-supported",
        subjectRole: "board-frame",
      });
      continue;
    }
    const accepted = selection?.acceptedTakeId;
    const legacy = accepted === undefined
      ? undefined
      : production.takes.find(
          (candidate) =>
            candidate.id === accepted &&
            (candidate.kind === "frame" || candidate.kind === "still") &&
            candidate.media !== undefined,
        );
    if (legacy?.media === undefined) continue;
    const path = `productions/${production.meta.id}/takes/${legacy.id}/${legacy.media}`;
    const read = await input.sources.read(path);
    if ("refused" in read) continue;
    frames.push({
      token: benchTokenFor("image", nextImage++),
      kind: "image",
      source: { source: "world-file", path, hash: read.hash },
      label: `Shot ${shot.number} · accepted frame`,
      detail: "visual keyframe",
      ride: "when-supported",
      subjectRole: "board-frame",
    });
  }
  const voices = await voiceTokens(members, scene, world, input.sources);
  const ordinary = [...sheets, ...voices];
  const authoredPrompt = boardPromptFor(scene, board.memberShotIds);
  const subject: BenchSubject = {
    kind: "board",
    ...subjectContext(production, scene),
    promptSheetVersions: authoredPrompt === null ? assembledPromptSheetVersions(members, scene, world) : {},
    letter: board.letter,
    durationSec: board.durationSec,
    aspect,
    packing,
    members: members.map((shot) => ({
      shotId: shot.id,
      number: shot.number,
      title: shot.title,
      durationSec: shot.durationSec ?? DEFAULT_SHOT_SEC,
    })),
  };
  const references = [...ordinary, ...frames, ...(animatic === null ? [] : [animatic])];
  const routing = subjectReferenceRouting(references, subject, model);
  const viewRefusal = subjectViewRefusal(members, scene, world, placed.views, references, routing, model);
  if (viewRefusal !== null) return { ok: false, reason: viewRefusal };
  const frameRefusal = previousFrameLeftBehind(members[0]!, opensOn, lastFrame, routing, model);
  if (frameRefusal !== null) return { ok: false, reason: frameRefusal };
  const riding = new Set(routing.activeTokens);
  // The board's first shot says at its head that it carries on from that frame (issue 3450),
  // cited by its tile as a view is, and leaves faces to everyone's own pictures where all of them go (issue 3498).
  const opening = lastFrame === null ? "" : previousFrameWords(1, `@${lastFrame.token}`, subjectFacesRide(members, world, placed.references, riding, model)).opening;
  // Each beat cites the picture of its place it is sent with, where the board sends a view a
  // shot named (issue 3367). With no model chosen nothing rides yet, and the beat cites the view
  // it asks for, which dispatch refuses by name if the route then leaves it behind.
  const where = (shot: Shot) => placed.views
    .filter((view) => view.shotIds.includes(shot.id))
    .map((view) => viewBeatClause(view.place, view.view, view.token !== undefined && (model === null || riding.has(view.token)) ? `@${view.token}` : null))
    .join("");
  // A board opens here to be made as one clip, so its brief is the clip's: shots with their seconds,
  // moves, beats and lines. The still's words stay with the sheet of frames (frame-run).
  // A board prompt written by hand owns every word of its own, so the opening stands ahead of it.
  const written = authoredPrompt !== null
    ? [opening, authoredPrompt].filter((part) => part.length > 0).join("\n\n")
    : assembleBoardPrompt({
      world: world.meta,
      sheets: world.sheets,
      scene: sceneUnderLook(scene, production.meta.look),
      shots: members,
      aspect,
      capability: "video",
      // Wan cuts close to the seconds it is told, in the wording the film's boards used (issue 3350).
      ...(model?.family === "wan" ? { cuts: "hard-cut-times" as const } : {}),
      // Shots that share a set-up play as one take (issue 3455), except in a film cut to a song, where a jump is the style.
      ...(cutToASong(production) ? { cutEveryShot: true } : {}),
      ...(style !== undefined ? { artDirection: style } : {}),
      ...(placed.views.length > 0 ? { where } : {}),
      ...(opening.length > 0 ? { opening: (shot: Shot) => (shot.id === members[0]!.id ? opening : "") } : {}),
    });
  // A staged board reads out as one timed cut list on the board's clock (issue 1824), with the
  // same opening citation and follow line a staged shot has, and nothing cited that is not riding.
  const follow = input.follow ?? "camera-action";
  const videoRides = animatic !== null && riding.has(animatic.token);
  const nameOf = (sheetId: string) => world.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId;
  const staged = stageBoardStagings(scene, board.memberShotIds) !== null;
  const cited = references
    .filter((entry) => riding.has(entry.token) && (entry.sheetId !== undefined || entry.kind === "video" || entry.detail === STAGE_PLATE_DETAIL))
    .map((entry) => `@${entry.token} ${entry.kind === "video" ? "the blockout" : entry.detail === STAGE_PLATE_DETAIL ? scenePlateName(scene.blocking!.plate!) : nameOf(entry.sheetId!)}`);
  const brief = !staged
    ? written
    : [
        written,
        cited.length === 0 ? null : `References: ${cited.join(" · ")}.`,
        stagingBoardClause(scene, board.memberShotIds, nameOf, aspect, videoRides ? { video: animatic!.token, follow } : {}),
      ].filter((part): part is string => part !== null && part.length > 0).join("\n\n");
  return {
    ok: true,
    prefill: {
      subject,
      title: benchSubjectTitle(subject),
      references,
      composer: {
        mode: "video",
        provider: model?.provider ?? "",
        model: model?.id ?? "",
          params: {
            kind: "video",
            aspect,
            durationSec: board.durationSec,
            sound: true,
            ...(animatic !== null ? { follow } : {}),
          },
        brief,
        ...routing,
      },
    },
  };
}
