import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  headGate,
  lockedTiles,
  MAX_ACTIVE_LOCATION_VIEWS,
  locationViewSlotAt,
  normalizeViewName,
  orderedLocationViews,
  ReferenceKitSchema,
  CharacterLookSchema,
  type Job,
  type Compilation,
  type LocationView,
  type ReferenceAngle,
  type ReferenceKit,
  type ReviewDecision,
  type Sheet,
  type Take,
} from "@arke-studio/contracts";
import { atomicWriteFile } from "../world/atomic.js";
import { AUDIOBOOK_LOOKS_SCHEMA_VERSION } from "../world/commit.js";
import { sha256 } from "../world/text-files.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { WorldStateStaleError, type WorldStatePrecondition, type WorldStore } from "../world/store.js";
import { drawScaled, solidImage, type RgbaImage } from "./png.js";
import { decodePngAsync as decodePng, encodePngAsync as encodePng } from "./png-runner.js";
import type { LocationSheetPanel } from "./location-sheet.js";
import { composeLocationSheetAsync as composeLocationSheet } from "./png-runner.js";

/**
 * Kit operations (SPEC-010): every mutation goes through the world's one commit primitive, so
 * kits get the same base-hash staleness, journalling and history as every other file. The
 * classic grid compiles locally — no provider, no cost, no ledger entry, byte-deterministic
 * (R-10, D6).
 */

const kitPath = (sheetId: string): string => `references/${sheetId}/kit.json`;

export interface ReferenceMutationOptions {
  readonly source?: string;
  readonly requestId?: string;
  readonly precondition?: WorldStatePrecondition;
}

export async function readKit(
  store: WorldStore,
  sheetId: string,
): Promise<{ kit: ReferenceKit; raw: string } | null> {
  try {
    const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(kitPath(sheetId)))), "utf8");
    return { kit: ReferenceKitSchema.parse(JSON.parse(raw)), raw };
  } catch {
    return null;
  }
}

async function writeKit(
  store: WorldStore,
  sheetId: string,
  kit: ReferenceKit,
  baseRaw: string | null,
  review?: ReviewDecision,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  await commitReferenceRecord(store, [kitFile(sheetId, kit, baseRaw)], review, options);
}

/** The kit as one commit file, fenced on the bytes it was read from. */
function kitFile(sheetId: string, kit: ReferenceKit, baseRaw: string | null): import("../world/commit.js").CommitFileInput {
  return {
    path: kitPath(sheetId),
    action: baseRaw === null ? "create" : "replace",
    content: JSON.stringify(kit, null, 2) + "\n",
    baseHash: baseRaw === null ? null : sha256(baseRaw),
  };
}

/**
 * Land a reference record — a kit, or a prop's record (issue 535) — with the review that
 * accepts it in the same commit, or on its own when nothing is being decided.
 */
export async function commitReferenceRecord(
  store: WorldStore,
  files: import("../world/commit.js").CommitFileInput[],
  review?: ReviewDecision,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  if (!review) {
    await store.commit(
      {
        kind: "kit-edit",
        source: options.source ?? "form",
        files,
        ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
      },
      undefined,
      options.precondition,
    );
    return;
  }
  await store.gateOp(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    const path = "references/reviews.jsonl";
    let raw = "";
    let existed = false;
    try {
      raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
      existed = true;
    } catch {
      /* first review */
    }
    files.push({
      path,
      action: existed ? "replace" : "create",
      content: raw + JSON.stringify(review) + "\n",
      baseHash: existed ? sha256(raw) : null,
    });
    await store.commitUnserialised({
      kind: "reference-accept",
      source: options.source ?? "review:user",
      files,
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    });
  });
}

/** A fresh SPEC-017 kit. Legacy tile arrays remain readable but new kits generate no angle tiles. */
export function emptyKit(sheetId: string): ReferenceKit {
  return {
    sheetId,
    tiles: [],
    compilations: [],
    looks: [],
  };
}

async function loadOrEmpty(
  store: WorldStore,
  sheetId: string,
): Promise<{ kit: ReferenceKit; raw: string | null }> {
  const existing = await readKit(store, sheetId);
  return existing ?? { kit: emptyKit(sheetId), raw: null };
}

/** Lock a generated tile into the reference set (R-3, D3). */
export async function lockTile(
  store: WorldStore,
  sheetId: string,
  angle: ReferenceAngle,
  name?: string,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  const tile = kit.tiles.find(
    (t) => t.angle === angle && (name === undefined || t.name === name) && t.status === "generated",
  );
  if (!tile) throw new Error(`no generated ${angle} tile to lock`);
  tile.status = "locked";
  const next: ReferenceKit = {
    ...kit,
    // The first locked head-front becomes the anchor if none exists (D2).
    ...(kit.anchor === undefined && angle === "head-front" && tile.file !== undefined
      ? { anchor: tile.file }
      : {}),
  };
  await writeKit(store, sheetId, next, raw, undefined, options);
}

/**
 * A regenerated tile arrived (R-4, D11): the accepted newcomer supersedes the old row — which
 * stays, because takes made against it must remain explicable.
 */
export async function supersedeTile(
  store: WorldStore,
  sheetId: string,
  angle: ReferenceAngle,
  incoming: { file: string; takeId?: string; sheetVersion: number; lock?: boolean },
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  for (const tile of kit.tiles) {
    if (tile.angle === angle && (tile.status === "locked" || tile.status === "generated")) {
      tile.status = "superseded";
    }
  }
  kit.tiles.push({
    angle,
    status: incoming.lock ? "locked" : "generated",
    file: incoming.file,
    sheetVersion: incoming.sheetVersion,
    ...(incoming.takeId !== undefined
      ? { sourceTakeId: incoming.takeId as ReferenceKit["tiles"][number]["sourceTakeId"] }
      : {}),
  });
  const next: ReferenceKit = {
    ...kit,
    ...(kit.anchor !== undefined && angle === "head-front" && incoming.lock ? { anchor: incoming.file } : {}),
  };
  await writeKit(store, sheetId, next, raw);
}

/** The anchor chosen from establish candidates (R-5, D2): head-front, locked, the face. */
export async function chooseAnchor(
  store: WorldStore,
  sheetId: string,
  input: {
    file: string;
    jobId?: Job["id"];
    takeId?: Take["id"];
    sheetVersion: number;
    artDirectionVersion?: number;
    source?: "generated" | "upload" | "promotion";
    acceptedAt?: string;
    review?: ReviewDecision;
  },
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  for (const tile of kit.tiles) {
    if (tile.angle === "head-front" && (tile.status === "locked" || tile.status === "generated")) {
      tile.status = "superseded";
    }
  }
  if (kit.tiles.length > 0) {
    kit.tiles.push({
      angle: "head-front",
      status: "locked",
      file: input.file,
      sheetVersion: input.sheetVersion,
      ...(input.takeId !== undefined
        ? { sourceTakeId: input.takeId as ReferenceKit["tiles"][number]["sourceTakeId"] }
        : {}),
    });
  }
  // The most consequential accept in the product: everything downstream inherits this face.
  await writeKit(
    store,
    sheetId,
    {
      ...kit,
      anchor: input.file,
      mainPhoto: {
        file: input.file,
        source: input.source ?? "generated",
        ...(input.jobId ? { sourceJobId: input.jobId } : {}),
        ...(input.takeId ? { sourceTakeId: input.takeId } : {}),
        sheetVersion: input.sheetVersion,
        ...(input.artDirectionVersion ? { artDirectionVersion: input.artDirectionVersion } : {}),
        ...(input.acceptedAt ? { acceptedAt: input.acceptedAt } : {}),
      },
    },
    raw,
    input.review,
    options,
  );
}

export async function acceptCharacterSheet(
  store: WorldStore,
  sheet: Sheet,
  input: {
    file: string;
    takeId: Take["id"];
    sheetVersion: number;
    /**
     * The main photo the generation was conditioned on. Optional for uploads and selected Bench
     * images: recording an anchor they never saw would claim a lineage that does
     * not exist, and `compilationIsStale` reads the absence as "no anchor to fall out of date".
     */
    anchorFile?: string;
    artDirectionVersion: number;
    review?: ReviewDecision;
  },
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheet.id);
  const compilation: Compilation = {
    file: input.file,
    format: "character-sheet",
    sheetVersion: input.sheetVersion,
    tiles: [],
    compiledAt: store.now(),
    source: input.takeId,
    accepted: true,
    ...(input.anchorFile !== undefined ? { anchorFile: input.anchorFile } : {}),
    artDirectionVersion: input.artDirectionVersion,
  };
  const others = kit.compilations.filter((candidate) => candidate.file !== input.file);
  await writeKit(
    store,
    sheet.id,
    { ...kit, compilations: [...others, compilation], designatedCompilation: input.file },
    raw,
    input.review,
    options,
  );
}

/**
 * Accept one angle on a location, and rebuild the sheet it belongs to (#243, design turn 57).
 *
 * The order below is the whole of the "a failed assembly changes nothing" rule: the sheet's
 * pixels are composed and its PNG written *before* the kit is committed, so the designation can
 * never point at a file that does not exist. If composition throws, nothing has been written —
 * the candidate stays unreviewed, the previous sheet stays the one shots carry, and retrying
 * costs nothing because no provider was involved.
 */
export async function acceptLocationView(
  store: WorldStore,
  sheet: Sheet,
  input: {
    id: string;
    name: string;
    /** Relative to `references/<sheetId>/` — inside the take directory, never a loose file. */
    file: string;
    takeId: Take["id"];
    sheetVersion: number;
    artDirectionVersion: number;
    /** Replace the establishing view rather than appending an additional angle. */
    establishing?: boolean;
    /**
     * The caller confirmed the replacement of an active view by this name. Without it a
     * collision refuses, because silently superseding an angle somebody may still want is a
     * loss they would only notice much later.
     */
    replaceExistingName?: boolean;
    review?: ReviewDecision;
  },
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheet.id);
  const views = kit.locationViews ?? [];
  const active = views.filter((view) => view.status === "active");
  const collision = active.find((view) => normalizeViewName(view.name) === normalizeViewName(input.name));
  const isFirst = active.length === 0;
  const establishing = input.establishing === true || isFirst;

  if (collision !== undefined && input.replaceExistingName !== true) {
    throw new Error(`"${input.name}" is already an active view of ${sheet.name}; confirm the replacement`);
  }
  // The ceiling is checked against what this acceptance would leave behind: replacing a view
  // costs nothing, adding one does.
  const supersededByThis = new Set<string>();
  if (collision !== undefined) supersededByThis.add(collision.id);
  if (establishing && kit.establishingViewId !== undefined) supersededByThis.add(kit.establishingViewId);
  if (active.length - supersededByThis.size + 1 > MAX_ACTIVE_LOCATION_VIEWS) {
    throw new Error(`${sheet.name} already has ${MAX_ACTIVE_LOCATION_VIEWS} active views`);
  }

  const now = store.now();
  const accepted: LocationView = {
    id: input.id,
    name: input.name.trim().replace(/\s+/g, " "),
    file: input.file,
    sourceTakeId: input.takeId,
    sheetVersion: input.sheetVersion,
    artDirectionVersion: input.artDirectionVersion,
    acceptedAt: now,
    // A replacement takes over the panel the superseded view held, which is what design turn 57
    // means by leaving the panel order unchanged. Ordering on acceptedAt alone would sort the
    // replacement — always the newest thing here — to the bottom of the sheet, and a prompt that
    // already cited panel 2 would be describing a different side of the room.
    slotAt: collision !== undefined ? locationViewSlotAt(collision) : now,
    status: "active",
  };
  const nextViews: LocationView[] = [
    ...views.map((view) => (supersededByThis.has(view.id) ? { ...view, status: "superseded" as const } : view)),
    accepted,
  ];
  const nextKit: ReferenceKit = {
    ...kit,
    locationViews: nextViews,
    // Replacing the establishing view leaves the additional views' order untouched: they are
    // ordered by their own acceptance, and this one was not theirs.
    establishingViewId: establishing ? accepted.id : kit.establishingViewId,
    // A view a scene took as its plate rides as a look keyed by the view (SPEC-044 R-18): a
    // replacement takes over that look too, or the scene would keep dispatching a picture no
    // panel shows any more.
    ...(kit.looks === undefined ? {} : { looks: takenOverLooks(kit.looks, supersededByThis, collision?.id, accepted, now) }),
  };

  const sheetFile = await rebuildLocationSheet(store, sheet, nextKit);
  await writeKit(
    store,
    sheet.id,
    {
      ...nextKit,
      compilations: [
        ...nextKit.compilations.filter((candidate) => candidate.format !== "location-sheet"),
        sheetFile.compilation,
      ],
      designatedCompilation: sheetFile.compilation.file,
    },
    raw,
    input.review,
    options,
  );
}

/**
 * Compose the sheet from a kit's active views and write the PNG. Returns the compilation record
 * to commit alongside it. Writes no kit state itself — the caller commits, so a throw here
 * leaves the world exactly as it was.
 */
async function rebuildLocationSheet(
  store: WorldStore,
  sheet: Sheet,
  kit: ReferenceKit,
): Promise<{ compilation: Compilation }> {
  const ordered = orderedLocationViews(kit);
  if (ordered.length === 0) throw new Error("no active views to assemble");

  const panels: LocationSheetPanel[] = [];
  for (const view of ordered) {
    const bytes = await readFile(
      toExtendedLength(join(store.dir, fromPortable(`references/${sheet.id}/${view.file}`))),
    );
    panels.push({ id: view.id, name: view.name, image: await decodePng(bytes) });
  }
  const composed = await composeLocationSheet(panels);
  await atomicWriteFile(join(store.dir, "references", sheet.id, composed.file), Buffer.from(composed.png));
  return {
    compilation: {
      file: composed.file,
      format: "location-sheet",
      sheetVersion: sheet.version,
      tiles: ordered.map((view) => view.file),
      compiledAt: store.now(),
      source: "local",
      accepted: true,
    },
  };
}

export async function acceptCharacterLook(
  store: WorldStore,
  sheetId: string,
  input: {
    id: string;
    file: string;
    kind: NonNullable<ReferenceKit["looks"]>[number]["kind"];
    prompt: string;
    name?: string;
    jobId?: Job["id"];
    takeId: Take["id"];
    artDirectionVersion: number;
    review?: ReviewDecision;
    /**
     * A look made for a chapter's pictures (design turn 193, R-112): its framing, the main photo it
     * was made from (for `older face`, R-113) and its close view (R-118). Each is a field the
     * builds before turn 193 read as an unreadable kit, so the world is raised before the first.
     */
    framing?: "full-body" | "portrait";
    mainFile?: string;
    close?: { file: string; takeId: Take["id"] };
  },
  options: ReferenceMutationOptions = {},
): Promise<void> {
  if (input.framing !== undefined || input.mainFile !== undefined || input.close !== undefined) await store.ensureSchemaVersion(AUDIOBOOK_LOOKS_SCHEMA_VERSION, "character-look");
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  const others = (kit.looks ?? []).filter((look) => look.id !== input.id);
  await writeKit(
    store,
    sheetId,
    {
      ...kit,
      looks: [
        ...others,
        {
          id: input.id,
          file: input.file,
          kind: input.kind,
          prompt: input.prompt,
          ...(input.name?.trim() ? { name: CharacterLookSchema.shape.name.unwrap().parse(input.name.trim()) } : {}),
          ...(input.jobId ? { sourceJobId: input.jobId } : {}),
          sourceTakeId: input.takeId,
          artDirectionVersion: input.artDirectionVersion,
          acceptedAt: store.now(),
          ...(input.framing !== undefined ? { framing: input.framing } : {}),
          ...(input.mainFile !== undefined ? { mainFile: input.mainFile } : {}),
          ...(input.close !== undefined ? { closeFile: input.close.file, closeTakeId: input.close.takeId } : {}),
        },
      ],
    },
    raw,
    input.review,
    options,
  );
}

/**
 * A close view filed on a look already accepted (design turn 193, R-118): Make close view on a look
 * made without one. The look keeps its own image and id; only the second image is added, and it is
 * never replaced silently — a look that has one is refused, so a paid picture is not lost.
 */
export async function attachCloseView(
  store: WorldStore,
  sheetId: string,
  lookId: string,
  close: { file: string; takeId: Take["id"] },
  review?: ReviewDecision,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  await store.ensureSchemaVersion(AUDIOBOOK_LOOKS_SCHEMA_VERSION, "character-look");
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  const looks = kit.looks ?? [];
  const index = looks.findIndex((look) => look.id === lookId);
  if (index < 0) throw new Error(`no accepted look "${lookId}"`);
  await writeKit(
    store,
    sheetId,
    { ...kit, looks: looks.map((look, at) => (at === index ? { ...look, closeFile: close.file, closeTakeId: close.takeId } : look)) },
    raw,
    review,
    options,
  );
}

/** Only metadata changes: the read and base-hash fence preserve every generation and attachment field. */
export async function renameCharacterLook(store: WorldStore, sheetId: string, lookId: string, name: string, expectedName: string | null, options: ReferenceMutationOptions = {}): Promise<void> {
  const next = name.trim();
  if (next !== "") CharacterLookSchema.shape.name.parse(next);
  const loaded = await readKit(store, sheetId);
  const look = loaded?.kit.looks?.find((entry) => entry.id === lookId);
  if (loaded === null || look === undefined) throw new Error("This saved look is no longer available.");
  if ((look.name ?? null) !== expectedName) throw new Error("This look was renamed elsewhere. Review its current name and try again.");
  if ((look.name ?? "") === next) return;
  const { name: _oldName, ...rest } = look;
  const renamed = next === "" ? rest : { ...rest, name: next };
  await writeKit(store, sheetId, { ...loaded.kit, looks: loaded.kit.looks!.map((entry) => entry.id === lookId ? renamed : entry) }, loaded.raw, undefined, options);
}

/**
 * Names one accepted look as the character's body reference, or none with null (issue 3473). The
 * pointer is the kit's, so there is one per character and naming another look moves it. The look
 * itself is not touched: its picture, words, name and where it is used stay as they were. The
 * committer raises the world with the first kit that carries the field (`BODY_REFERENCE_SCHEMA_VERSION`).
 */
export async function setBodyReference(store: WorldStore, sheetId: string, lookId: string | null, options: ReferenceMutationOptions = {}): Promise<void> {
  const loaded = await readKit(store, sheetId);
  const look = lookId === null ? undefined : loaded?.kit.looks?.find((entry) => entry.id === lookId);
  // A place's plate is a look in the record and nobody's body.
  if (loaded === null || (lookId !== null && (look === undefined || look.kind === "view"))) throw new Error("This saved look is no longer available.");
  if ((loaded.kit.bodyReference ?? null) === lookId) return;
  const { bodyReference: _was, ...rest } = loaded.kit;
  await writeKit(store, sheetId, lookId === null ? rest : { ...rest, bodyReference: lookId }, loaded.raw, undefined, options);
}

export async function promoteCharacterLook(
  store: WorldStore,
  sheet: Sheet,
  lookId: string,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const loaded = await loadOrEmpty(store, sheet.id);
  const look = loaded.kit.looks?.find((candidate) => candidate.id === lookId);
  if (!look) throw new Error(`no accepted look "${lookId}"`);
  await chooseAnchor(store, sheet.id, {
    file: look.file,
    jobId: look.sourceJobId,
    takeId: look.sourceTakeId,
    sheetVersion: sheet.version,
    artDirectionVersion: look.artDirectionVersion,
    source: "promotion",
    acceptedAt: store.now(),
  }, options);
}

export async function attachCharacterLook(
  store: WorldStore,
  sheetId: string,
  lookId: string,
  scope: NonNullable<ReferenceKit["looks"]>[number]["attachedTo"] | null,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  // Checked, read and written inside one gate (codex round 3): a place change committing
  // between the check and the write would otherwise slip the claim onto the old kit after the
  // scene's own commit had found nothing to release.
  await store.gateOp(async () => {
    // A plate is the scene's current place's, or nothing (codex round 2): the attach message
    // carries no scene version, so a press still in flight when the place changes would land its
    // claim on the old location's kit — released by nobody, and reading as occupied from then on.
    // Any scene claim needs the scene to be there (codex round 4): deletion releases the looks a
    // scene holds inside its own gate, so an attachment lands before it and is released, or
    // after it and finds nothing to claim.
    if (scope?.kind === "scene") {
      const scene = store.getBundle().productions.find((p) => p.meta.id === scope.productionId)?.scenes.find((s) => s.id === scope.sceneId);
      const location = store.getBundle().sheets.some((sheet) => sheet.id === sheetId && sheet.type === "location");
      if (location && scene?.inherits?.location !== sheetId) throw new Error(`scene ${scope.sceneId} is not set at ${sheetId}`);
      if (scene === undefined) throw new Error(`scene ${scope.sceneId} is gone`);
    }
    const { kit, raw } = await loadOrEmpty(store, sheetId);
    const looks = [...(kit.looks ?? [])];
    let index = looks.findIndex((look) => look.id === lookId);
    if (index === -1) {
      // A location's views are not looks, but a view chosen as a scene's plate rides as one
      // (SPEC-044 R-18, §2.6): the first attachment makes the look, keyed by the view, so the
      // planner's one scoping rule covers places without a second record of the choice.
      const view = (kit.locationViews ?? []).find((candidate) => candidate.id === lookId && candidate.status === "active");
      if (view === undefined) throw new Error(`no accepted look "${lookId}"`);
      looks.push({ id: view.id, file: view.file, kind: "view", prompt: view.name, sourceTakeId: view.sourceTakeId, artDirectionVersion: view.artDirectionVersion, acceptedAt: view.acceptedAt });
      index = looks.length - 1;
    }
    const previous = looks[index]!.attachedTo;
    const next = { ...looks[index]! };
    if (scope) next.attachedTo = scope;
    else delete next.attachedTo;
    looks[index] = next;
    /*
     * One look per scope (design 67), enforced in both directions.
     *
     * Two looks claiming one production is a question the resolver has no answer to, and the
     * production's cast row offers exactly one choice per character — so attaching displaces the
     * incumbent rather than joining it, and detaching empties the scope the look was holding
     * rather than leaving a second claimant behind it (codex round 2). Worlds written before this
     * rule can hold such a pair, and clearing one of two left the row still showing a look after
     * the reader had asked for the identity package.
     */
    const emptied = scope ?? previous;
    if (emptied) {
      for (let other = 0; other < looks.length; other += 1) {
        if (other === index) continue;
        const held = looks[other]!.attachedTo;
        if (!held || held.productionId !== emptied.productionId || held.kind !== emptied.kind) continue;
        if (held.kind === "scene" && emptied.kind === "scene" && held.sceneId !== emptied.sceneId) continue;
        const cleared = { ...looks[other]! };
        delete cleared.attachedTo;
        looks[other] = cleared;
      }
    }
    await store.commitUnserialised({
      kind: "kit-edit",
      source: options.source ?? "form",
      files: [kitFile(sheetId, { ...kit, looks }, raw)],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    });
  }, options.precondition);
}

/**
 * The looks a replacement view takes over, as one record. Replacing a view by name while making
 * the new one establishing supersedes two views at once, and one look id cannot hold two scenes'
 * claims (one look per scope, design 67; codex round 1): the claim on the view named for
 * replacement survives — that scene chose that side of the room — the old establishing view's
 * claim is released, and its scene falls back to the sheet, which now opens on this picture.
 */
function takenOverLooks(
  looks: NonNullable<ReferenceKit["looks"]>,
  superseded: ReadonlySet<string>,
  namedId: string | undefined,
  accepted: LocationView,
  now: string,
): NonNullable<ReferenceKit["looks"]> {
  const taken = looks.filter((look) => superseded.has(look.id));
  if (taken.length === 0) return looks;
  const kept = taken.find((look) => look.id === namedId && look.attachedTo !== undefined)
    ?? taken.find((look) => look.attachedTo !== undefined)
    ?? taken[0]!;
  return looks.flatMap((look) => look === kept
    ? [{ ...look, id: accepted.id, file: accepted.file, prompt: accepted.name, sourceTakeId: accepted.sourceTakeId, artDirectionVersion: accepted.artDirectionVersion, acceptedAt: now }]
    : superseded.has(look.id) ? [] : [look]);
}

/**
 * The kit write that releases this scene's claims on a sheet's looks, as a file for the commit
 * that carries the scene's own write (SPEC-044 §2.6; codex round 1). A member removed, or a place
 * changed, with the look still attached is a claim nobody can see — the plate reads occupied,
 * the old place's plate comes back with it — and two commits would leave exactly that behind a
 * crash between them. Empty when the kit holds no such claim, so nothing is written for it.
 */
export async function sceneLookReleases(
  store: WorldStore,
  sheetId: string,
  scope: { productionId: string; sceneId: string },
): Promise<import("../world/commit.js").CommitFileInput[]> {
  const existing = await readKit(store, sheetId);
  const looks = existing?.kit.looks;
  const held = (look: NonNullable<ReferenceKit["looks"]>[number]) =>
    look.attachedTo?.kind === "scene" && look.attachedTo.productionId === scope.productionId && look.attachedTo.sceneId === scope.sceneId;
  if (existing === null || looks === undefined || !looks.some(held)) return [];
  const released = looks.map((look) => {
    if (!held(look)) return look;
    const free = { ...look };
    delete free.attachedTo;
    return free;
  });
  return [{ path: kitPath(sheetId), action: "replace", content: JSON.stringify({ ...existing.kit, looks: released }, null, 2) + "\n", baseHash: sha256(existing.raw) }];
}

export async function setStyleOverride(
  store: WorldStore,
  sheetId: string,
  style: string | null,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  const next = { ...kit };
  if (style === null) delete next.styleOverride;
  else next.styleOverride = style;
  await writeKit(store, sheetId, next, raw, undefined, options);
}

/** Designate the compilation that rides along (R-13, D8). */
export async function designate(
  store: WorldStore,
  sheetId: string,
  file: string,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  const { kit, raw } = await loadOrEmpty(store, sheetId);
  if (!kit.compilations.some((c) => c.file === file && c.accepted)) {
    throw new Error(`no accepted compilation "${file}" to designate`);
  }
  await writeKit(store, sheetId, { ...kit, designatedCompilation: file }, raw, undefined, options);
}

// ---------------------------------------------------------------------------
// The classic grid (R-10, D6, D7): local, free, deterministic, fixed template
// ---------------------------------------------------------------------------

/** Fixed template: 4 columns × 3 rows (head / body / poses), gaps stay gaps (D7). */
const CELL = 320;
const GAP = 12;
const COLS = 4;
const ROWS = 3;

const ROW_ANGLES: ReferenceAngle[][] = [
  ["head-front", "head-left-three-quarter", "head-right-three-quarter", "head-profile"],
  ["body-full", "body-back", "detail", "detail"],
  ["expression", "expression", "expression", "expression"],
];

export interface GridResult {
  compilation: Compilation;
  png: Uint8Array;
}

/**
 * Compile the classic grid from locked tiles alone (R-3): same tiles in, identical bytes out
 * (R-10). No provider is called and no ledger entry is written — this function cannot spend.
 */
export async function compileGrid(store: WorldStore, sheet: Sheet, clock: () => string): Promise<GridResult> {
  const loaded = await loadOrEmpty(store, sheet.id);
  const kit = loaded.kit;
  const locked = lockedTiles(kit);
  if (locked.length === 0) throw new Error("no locked tiles to compile — establish a look first");

  const width = COLS * CELL + (COLS + 1) * GAP;
  const height = ROWS * CELL + (ROWS + 1) * GAP;
  const canvas: RgbaImage = solidImage(width, height, [24, 24, 26, 255]);

  // Deterministic placement: fixed template rows; open-ended tiles fill their row's slots in
  // kit order; a slot with no tile stays a gap (D7).
  const used = new Set<string>();
  const placedFiles: string[] = [];
  for (let row = 0; row < ROWS; row++) {
    let col = 0;
    for (const angle of ROW_ANGLES[row]!) {
      if (col >= COLS) break;
      const tile = locked.find((t) => t.angle === angle && !used.has(t.file!));
      const x = GAP + col * (CELL + GAP);
      const y = GAP + row * (CELL + GAP);
      if (tile) {
        used.add(tile.file!);
        const bytes = await readFile(toExtendedLength(join(store.dir, "references", sheet.id, tile.file!)));
        const image = await decodePng(Uint8Array.from(bytes));
        drawScaled(canvas, image, x, y, CELL, CELL);
        placedFiles.push(tile.file!);
      }
      col += 1;
    }
  }

  const png = await encodePng(canvas);
  const file = `model-sheet-v${sheet.version}-grid.png`;
  const compilation: Compilation = {
    file,
    format: "classic-grid",
    sheetVersion: sheet.version,
    tiles: locked.map((t) => t.file!),
    compiledAt: clock(),
    source: "local",
    accepted: true, // born accepted: it is a composite, not a generation (R-10)
  };
  return { compilation, png };
}

/**
 * Land a grid: the PNG writes atomically inside the store's suppression envelope (our own
 * write must never read as an external edit), and kit.json records it in the same op.
 */
export async function landGrid(
  store: WorldStore,
  sheet: Sheet,
  result: GridResult,
  options: ReferenceMutationOptions = {},
): Promise<void> {
  await store.gateOp(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    const loaded = await loadOrEmpty(store, sheet.id);
    const kit = loaded.kit;
    const others = kit.compilations.filter((c) => c.file !== result.compilation.file);
    const previouslyPinnedToGrid =
      kit.designatedCompilation === undefined ||
      kit.compilations.some((c) => c.file === kit.designatedCompilation && c.format === "classic-grid");
    const next: ReferenceKit = {
      ...kit,
      compilations: [...others, result.compilation],
      // The newest grid becomes designated unless the user pinned a non-grid explicitly (R-13).
      ...(previouslyPinnedToGrid ? { designatedCompilation: result.compilation.file } : {}),
    };
    await atomicWriteFile(join(store.dir, "references", sheet.id, result.compilation.file), result.png);
    await store.commitUnserialised({
      kind: "kit-compile",
      source: options.source ?? "form",
      files: [
        {
          path: kitPath(sheet.id),
          action: loaded.raw === null ? "create" : "replace",
          content: JSON.stringify(next, null, 2) + "\n",
          baseHash: loaded.raw === null ? null : sha256(loaded.raw),
        },
      ],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    });
  });
}

// The attachment resolver moved to @arke-studio/contracts (SPEC-012 planning shares it with
// the renderer); `attachmentFor` re-exports from there via the barrel.

/** The head-before-body report (R-7, D5) plus batch-missing summary (R-18), for the surface. */
export function kitReport(kit: ReferenceKit | null): {
  gate: { ready: boolean; outstanding: ReferenceAngle[] };
  missing: ReferenceAngle[];
} {
  const effective = kit ?? emptyKit("placeholder");
  const gate = headGate(effective);
  const filled = new Set(
    effective.tiles.filter((t) => t.status === "locked" || t.status === "generated").map((t) => t.angle),
  );
  const missing = ([...new Set(effective.tiles.map((t) => t.angle))] as ReferenceAngle[]).filter(
    (a) => !filled.has(a),
  );
  return { gate, missing };
}
