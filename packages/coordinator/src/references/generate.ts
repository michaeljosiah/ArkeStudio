import type { WorldImageReference } from "@arke-studio/contracts";
type StagedImage = string | Pick<WorldImageReference, "file" | "role">;
import {
  characterImageEstimateIsUsable,
  characterImageOutput,
  aspectSupport,
  promptedShapeLine,
  positionPictureReferenceCount,
  imageConstraintSuffix,
  estimateCharacterImageMicroUsd,
  headGate,
  lockedTiles,
  bodyReferenceLook,
  lookCarries,
  lookReferenceCarries,
  modelForCapability,
  nativeResolution,
  neutralClothing,
  viewCarries,
  viewReferencePictures,
  type AppSettings,
  type Capability,
  type CharacterImageWorkflow,
  type LookCarry,
  type ManifestModel,
  type PlacePictureBinding,
  type ModelManifest,
  type ReferenceAngle,
  type ReferenceKit,
  type ResolvedArtDirection,
  type SizeTier,
  type Sheet,
  type ViewCarry,
  type ViewReference,
  type WorldBundle,
  type WorldMeta,
} from "@arke-studio/contracts";
import type { EnqueueInput } from "../queue/dispatcher.js";

/**
 * Tile-generation request assembly (SPEC-010 T-3, T-4, T-6): the establish flow, the
 * reference loop (anchor + locked tiles ride with every subsequent generation, R-6), and the
 * head-before-body gate (R-7). SPEC-012 owns shot prompts; this is the kit's own path.
 */

const ANGLE_PROMPT: Record<ReferenceAngle, string> = {
  "head-front": "head and shoulders, facing camera directly, neutral expression",
  "head-left-three-quarter": "head and shoulders, left three-quarter view, neutral expression",
  "head-right-three-quarter": "head and shoulders, right three-quarter view, neutral expression",
  "head-profile": "head and shoulders, full profile view, neutral expression",
  "body-full": "full body, standing, front view, arms relaxed",
  "body-back": "full body, standing, back view",
  detail: "costume and prop detail study",
  expression: "expression study",
};

/** The style line: the world's art direction unless the sheet overrides it (R-16, D12). */
export function styleLine(world: WorldMeta, kit: ReferenceKit | null): string {
  if (kit?.styleOverride) return kit.styleOverride;
  return [world.tone, world.genre]
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .join(", ");
}

function sheetDescription(sheet: Sheet): string {
  const essence = sheet.sections.find((s) => s.heading === "Essence" || s.heading === "Look")?.body ?? "";
  const appearance = sheet.sections.find((s) => s.heading === "Appearance")?.body ?? "";
  return [essence, appearance]
    .filter((s) => s.trim().length > 0)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface TileRequest {
  input: EnqueueInput;
  angle: ReferenceAngle;
  estimatedMicroUsd: number;
}

/**
 * The references a generation sends: what it must carry, then what the author staged (design 67).
 *
 * Order is the rule. Identity comes first and is never displaced — a main photo generated without
 * the face it exists to preserve is not the picture anybody asked for — so a staged reference
 * rides only in the room left after it. The dialog says which one was dropped; nothing is left to
 * be discovered in the result.
 */
function withStaged(
  carried: readonly string[],
  carriedRole: "identity" | "environment",
  staged: StagedImage | undefined,
  model: ManifestModel,
): { references: string[]; referenceRoles: Array<{ file: string; role: string }> } {
  const references = [...carried];
  const stagedFile = typeof staged === "string" ? staged : staged?.file;
  const stagedRole = typeof staged === "string" ? "style" : staged?.role ?? "style";
  const fits = staged !== undefined && carried.length < referenceBudgetFor(model);
  if (fits && stagedFile && !references.includes(stagedFile)) references.push(stagedFile);
  return {
    references,
    referenceRoles: references.map((file) => ({ file, role: fits && !carried.includes(file) && file === stagedFile ? stagedRole : carriedRole })),
  };
}

/** One tile dispatch: prompt from the sheet, references from the locked set (R-6, D1). */
export function tileRequest(
  world: WorldMeta,
  sheet: Sheet,
  kit: ReferenceKit | null,
  model: ManifestModel,
  angle: ReferenceAngle,
  /** Optional so existing callers compile; the coordinator passes it, so a real tile is bound. */
  direction?: ResolvedArtDirection,
): TileRequest {
  const references: string[] = [];
  if (kit) {
    // The anchor first, then other locked tiles, up to the model's budget (R-6, R-15).
    const locked = lockedTiles(kit);
    const anchor = kit.anchor !== undefined ? locked.find((t) => t.file === kit.anchor) : undefined;
    const rest = locked.filter((t) => t !== anchor);
    for (const tile of [anchor, ...rest]) {
      if (!tile?.file) continue;
      if (references.length >= model.accepts.referenceImages) break;
      references.push(`references/${sheet.id}/${tile.file}`);
    }
  }
  const estimated = pricedCharacterImage(model, "reference-tile", references.length);
  return {
    angle,
    estimatedMicroUsd: estimated,
    input: {
      worldId: world.worldId,
      target: { kind: "reference-tile", id: `${sheet.id}/${angle}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        prompt: `${styleLine(world, kit)}. ${sheet.name} — ${sheetDescription(sheet)}. ${ANGLE_PROMPT[angle]}, character reference sheet tile.${imageConstraintSuffix(direction)}`,
        references,
        output: characterImageOutput(model, "reference-tile"),
        // Frozen here like every other workflow's (issue 475, Codex round 1). A tile records no
        // take, so finalization used to read the canon revision and sheet version as they stood
        // when the picture came back — and a sheet edited while a remote job was out would make
        // the artifact claim revisions that had nothing to do with its bytes.
        provenance: generationProvenance(world, direction, sheet),
      },
      estimatedMicroUsd: estimated,
      // Named by angle. Without a name every job lands the provider's own "image-1.png" into
      // the same directory, so a turnaround of six angles arrives as one file that each job
      // overwrote in turn.
      landing: { dir: `references/${sheet.id}/incoming`, name: `${angle}.png` },
    },
  };
}

/** The establish flow (R-5): N candidates from text and style alone — no references exist yet. */
export function establishRequests(
  world: WorldMeta,
  sheet: Sheet,
  kit: ReferenceKit | null,
  model: ManifestModel,
  count: number,
  direction?: ResolvedArtDirection,
): TileRequest[] {
  const estimated = pricedCharacterImage(model, "reference-tile");
  const style = kit?.styleOverride ?? direction?.description ?? styleLine(world, kit);
  return Array.from({ length: count }, (_, i) => ({
    angle: "head-front" as const,
    estimatedMicroUsd: estimated,
    input: {
      worldId: world.worldId,
      target: { kind: "establish-candidate", id: `${sheet.id}/${i + 1}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        prompt: `${style}. ${sheet.name} — ${sheetDescription(sheet)}. ${ANGLE_PROMPT["head-front"]}, character reference, candidate ${i + 1} of ${count}, distinct interpretation.${imageConstraintSuffix(direction)}`,
        references: [],
        output: characterImageOutput(model, "reference-tile"),
        ...(direction ? { provenance: generationProvenance(world, direction, sheet) } : {}),
        ...(direction
          ? {
              artDirection: {
                version: direction.version,
                source: kit?.styleOverride ? "sheet" : "world",
                transport: "text",
              },
            }
          : {}),
      },
      estimatedMicroUsd: estimated,
      // Named by candidate. Four candidates asked for, four jobs dispatched, four charges on
      // the account — and one file, because they all landed as "image-1.png" on top of each
      // other. That is what "generate looks does not work" looked like.
      landing: { dir: `references/${sheet.id}/candidates`, name: `candidate-${i + 1}.png` },
    },
  }));
}

export interface CharacterGenerationRequest {
  input: EnqueueInput;
  estimatedMicroUsd: number;
}

function pricedCharacterImage(
  model: ManifestModel,
  workflow: CharacterImageWorkflow,
  referenceImages = 0,
  tier?: SizeTier,
  aspect?: string,
): number {
  const estimate = estimateCharacterImageMicroUsd(model, workflow, 1, referenceImages, tier, aspect);
  if (!characterImageEstimateIsUsable(model, estimate)) {
    throw new Error(`${model.displayName} could not be priced for the selected output size`);
  }
  return estimate;
}

/**
 * What the world looked like at dispatch (§2.4) — frozen here, never read again on arrival.
 *
 * `direction` is optional because the tile path may have none resolved; every other caller has
 * one and passes it. An absent art direction states nothing rather than guessing a version.
 */
function generationProvenance(
  world: WorldMeta,
  direction: ResolvedArtDirection | undefined,
  sheet: Sheet,
  anchorFile?: string,
) {
  return {
    canonRevision: world.canonRevision,
    sheets: { [sheet.id]: sheet.version },
    ...(direction ? { artDirectionVersion: direction.version } : {}),
    ...(anchorFile ? { anchorFile } : {}),
  };
}

export function mainPhotoRequests(
  world: WorldMeta,
  direction: ResolvedArtDirection,
  sheet: Sheet,
  kit: ReferenceKit | null,
  model: ManifestModel,
  input: {
    prompt: string;
    count: number;
    identityReferences: string[];
    generationKey: string;
    tier?: SizeTier;
    /** An image the author attached for this generation only (design 67). */
    staged?: StagedImage;
  },
): CharacterGenerationRequest[] {
  const budget = referenceBudgetFor(model);
  if (input.identityReferences.length > 0 && budget === 0) {
    throw new Error(`${model.displayName} cannot receive identity reference images`);
  }
  const style = kit?.styleOverride ?? direction.description;
  const { references: identityReferences, referenceRoles } = withStaged(
    input.identityReferences.slice(0, budget),
    "identity",
    input.staged,
    model,
  );
  const tier = tierFor(model, input.tier);
  const estimatedMicroUsd = pricedCharacterImage(model, "main-photo", identityReferences.length, tier);
  // N previews are N jobs, not one job asking for N images, and that is the choice rather than
  // an oversight (#138). Every fal route takes num_images up to 4, so one request would work —
  // but a failure would then take all four candidates with it, a retry would re-spend on the
  // three that arrived, and the queue would show one row for four charges. Per-image pricing is
  // identical either way, so the only thing the fan-out costs is request count.
  return Array.from({ length: input.count }, (_, index) => ({
    estimatedMicroUsd,
    input: {
      worldId: world.worldId,
      target: { kind: "main-photo-candidate", id: `${sheet.id}/${input.generationKey}/${index + 1}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        prompt: `${style}. ${sheet.name} — ${sheetDescription(sheet)}. ${input.prompt}. Head-and-shoulders identity portrait, face and physical identity clear, restrained neutral expression, no text or montage.${imageConstraintSuffix(direction)}`,
        references: identityReferences,
        referenceRoles,
        output: characterImageOutput(model, "main-photo", tier),
        artDirection: {
          version: direction.version,
          source: kit?.styleOverride ? "sheet" : "world",
          transport: "text",
        },
        provenance: generationProvenance(world, direction, sheet),
      },
      estimatedMicroUsd,
      landing: {
        dir: `references/${sheet.id}/candidates`,
        name: `main-photo-${input.generationKey}-${index + 1}.png`,
      },
    },
  }));
}

export function characterSheetRequest(
  world: WorldMeta,
  direction: ResolvedArtDirection,
  sheet: Sheet,
  kit: ReferenceKit,
  model: ManifestModel,
  generationKey: string,
  styleOverride?: string,
  requestedTier?: SizeTier,
  /** An image the author attached for this generation only (design 67). */
  staged?: StagedImage,
): CharacterGenerationRequest {
  if (referenceBudgetFor(model) === 0) {
    throw new Error(`${model.displayName} cannot receive the accepted main photo`);
  }
  const photo = kit.mainPhoto?.file ?? kit.anchor;
  if (!photo) throw new Error("character sheet generation needs an accepted main photo");
  const style = styleOverride ?? kit.styleOverride ?? direction.description;
  const { references: identityReferences, referenceRoles } = withStaged(
    [`references/${sheet.id}/${photo}`],
    "identity",
    staged,
    model,
  );
  const tier = tierFor(model, requestedTier);
  const estimatedMicroUsd = pricedCharacterImage(model, "character-sheet", identityReferences.length, tier);
  return {
    estimatedMicroUsd,
    input: {
      worldId: world.worldId,
      target: { kind: "character-sheet", id: `${sheet.id}/${generationKey}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        characterName: sheet.name,
        prompt: `${style}. ${sheet.name} — ${sheetDescription(sheet)}. One composite character sheet on a clean neutral field: front, three-quarter, profile and back turnaround; expression studies; costume and prop details; clear relative proportions. Preserve the supplied identity exactly.${imageConstraintSuffix(direction)}`,
        references: identityReferences,
        referenceRoles,
        output: characterImageOutput(model, "character-sheet", tier),
        artDirection: {
          version: direction.version,
          source: styleOverride ? "generation" : kit.styleOverride ? "sheet" : "world",
          transport: "text",
          identityTransport: identityReferences.length > 0 ? "image" : "text",
        },
        provenance: generationProvenance(world, direction, sheet, photo),
      },
      estimatedMicroUsd,
      landing: {
        dir: `references/${sheet.id}/incoming`,
        name: `character-sheet-${generationKey}.png`,
      },
    },
  };
}

export function characterLookRequests(
  world: WorldMeta,
  direction: ResolvedArtDirection,
  sheet: Sheet,
  kit: ReferenceKit,
  model: ManifestModel,
  input: {
    kind: "costume" | "pose-expression" | "condition-age";
    mode: "stay-close" | "push-it";
    prompt: string;
    count: number;
    tier?: SizeTier;
    generationKey: string;
    /** An image the author attached for this generation only (design 67). */
    staged?: StagedImage;
    /**
     * A look for a chapter's pictures (design turn 193, R-112): full length on a plain ground, or
     * the close (head and shoulders) view of `closeOf`, a look image already in the kit or a
     * candidate take — world-relative, so it rides as the second reference after the main photo.
     */
    framing?: "full-body" | "close";
    closeOf?: { file: string; takeId?: string; lookId?: string };
    /** The request that asked for these candidates: how a sheet finds its own among the kit's pending looks. */
    batch?: string;
    /** Pictures this look names to be drawn from after the face and the body, each with what it gives (issue 3464). World-relative. */
    references?: readonly ViewReference[];
  },
): CharacterGenerationRequest[] {
  if (referenceBudgetFor(model) === 0) {
    throw new Error(`${model.displayName} cannot receive the accepted main photo`);
  }
  const photo = kit.mainPhoto?.file ?? kit.anchor;
  if (!photo) throw new Error("looks need an accepted main photo");
  if (input.framing === "close" && input.closeOf === undefined) throw new Error("a close view is made from a look");
  if (input.framing === "close" && (input.references?.length ?? 0) > 0) throw new Error("a close view is made from its look alone");
  const style = kit.styleOverride ?? direction.description;
  // The body reference rides second, after the face and before anything staged (issue 3473): a
  // main photo is a head and shoulders, and from it alone the model invented Ife's figure. On a
  // model that takes one picture it stays behind, since the face is never displaced. A close view
  // carries the look it is the close of and nothing more: that picture already holds the figure
  // it is a closer view of, the body reference's own when it is the close of that look.
  const body = input.framing === "close" ? null : lookCarries(kit, referenceBudgetFor(model)).body;
  const bodyFile = body?.rides === true ? `references/${sheet.id}/${body.look.file}` : undefined;
  // The pictures the request names ride after those two, in the room the model has left, and
  // before anything staged (issue 3464). With none named this is the face and the body alone.
  const carries = input.framing === "close" ? [] : lookReferenceCarries(sheet.id, kit, input.references, referenceBudgetFor(model));
  const carried = [
    `references/${sheet.id}/${photo}`,
    ...(bodyFile !== undefined ? [bodyFile] : []),
    ...(input.framing === "close" && input.closeOf !== undefined ? [input.closeOf.file] : []),
    ...carries.filter((carry) => carry.part === "named" && carry.rides).map((carry) => carry.file),
  ];
  const staged = withStaged(carried, "identity", input.staged, model);
  const identityReferences = staged.references;
  // Recorded on the take as a staged picture's role is, so what a look was drawn from can be read
  // back, and what a named picture was there for: a picture borrowed for what it gives, as a
  // view's is (issue 3464). With none named every entry is the one it always was.
  const referenceRoles = staged.referenceRoles.map((entry) => {
    const carry = carries.find((candidate) => candidate.rides && candidate.file === entry.file);
    const said = carry?.gives === undefined ? {} : { gives: carry.gives };
    if (entry.file === bodyFile) return { ...entry, role: "body", ...said };
    return carry?.part === "named" ? { ...entry, role: "borrowed", ...said } : { ...entry, ...said };
  });
  const tier = tierFor(model, input.tier);
  const estimatedMicroUsd = pricedCharacterImage(model, "character-look", identityReferences.length, tier);
  // The two framings say what the picture is for (R-118, R-112): a figure whose clothes can be read
  // from head to toe, or the same person in the same clothes from the shoulders up. Without a
  // framing the prompt is the Cast page's exploration, unchanged.
  // A close view is ONE portrait (2026-10-04): with the main photo and the full body both riding,
  // GPT Image 2 drew Tunde's as the two side by side, a full figure and a crop. So the request says
  // what the picture is and everything it must not be.
  const framed =
    input.framing === "full-body"
      ? " Full body, head to toe, standing, plain neutral background, one figure alone, clothes and hair fully visible. One single picture: no panels, no collage, no second figure."
      : input.framing === "close"
        ? " ONE head-and-shoulders portrait of this one person, framed from the top of the head to just below the shoulders, in the same clothes, hair and light as the full-body reference picture. A single image with one figure: no panels, no split screen, no side-by-side, no collage, no grid, no inset, no full-body figure and no second person. Plain neutral background, face and identity clear, relaxed natural expression."
        : "";
  // A look request the app writes names the clothes neutrally (2026-10-04): the garment and its
  // colour, never skin, cut or body — a close view of Ife's look line was refused by the safety
  // check. The look's own words are kept as its `lookPrompt`; only the request is plain.
  const clothing = input.framing === undefined ? input.prompt : neutralClothing(input.prompt);
  // The sheet's own words ride in the same request, and can say the same things (codex on PR 1559).
  const described = input.framing === undefined ? sheetDescription(sheet) : neutralClothing(sheetDescription(sheet));
  // Which picture is which, and nothing about the body itself (issue 3473): words about a figure
  // overshoot the picture of it, and a request that described one was refused by the safety check
  // (`neutralClothing`). The body reference is a look, so it arrives dressed; the words say its
  // clothes are not the ones to draw.
  const pictures = lookPictureWords(carries, identityReferences.length) ?? (bodyFile === undefined
    ? ""
    : " Use the first reference picture for the face. Use the second reference picture for the body shape and proportions only: dress the figure in the clothes these words name, not the clothes in that picture.");
  return Array.from({ length: input.count }, (_, index) => ({
    estimatedMicroUsd,
    input: {
      worldId: world.worldId,
      target: { kind: "character-look", id: `${sheet.id}/${input.generationKey}/${index + 1}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        prompt: `${style}. ${sheet.name} — ${described}. ${clothing}.${framed}${pictures} ${input.mode === "stay-close" ? "Stay close to the accepted identity and proportions." : "Push the styling while preserving the accepted identity."} Optional ${input.kind.replace("-", " ")} exploration; do not redefine identity.${imageConstraintSuffix(direction)}`,
        references: identityReferences,
        referenceRoles,
        output: characterImageOutput(model, "character-look", tier),
        lookKind: input.kind,
        lookPrompt: input.prompt,
        ...(input.framing !== undefined
          ? {
              lookFraming: input.framing,
              lookMain: photo,
              ...(input.batch !== undefined ? { lookBatch: input.batch } : {}),
              ...(input.closeOf?.takeId !== undefined ? { lookOfTake: input.closeOf.takeId } : {}),
              ...(input.closeOf?.lookId !== undefined ? { lookOfLook: input.closeOf.lookId } : {}),
            }
          : {}),
        artDirection: {
          version: direction.version,
          source: kit.styleOverride ? "sheet" : "world",
          transport: "text",
          identityTransport: identityReferences.length > 0 ? "image" : "text",
        },
        provenance: generationProvenance(world, direction, sheet, photo),
      },
      estimatedMicroUsd,
      landing: {
        dir: `references/${sheet.id}/looks/incoming`,
        name: `look-${input.generationKey}-${index + 1}.png`,
      },
    },
  }));
}

/**
 * The missing tiles of a group, gated (R-7, D5): body work refuses until the head turnaround
 * is fully locked, naming what is outstanding.
 */
export function missingTileAngles(
  kit: ReferenceKit | null,
  group: "head" | "body",
): { ok: true; angles: ReferenceAngle[] } | { ok: false; reason: string } {
  const tiles = kit?.tiles ?? [];
  const groupAngles: ReferenceAngle[] =
    group === "head"
      ? ["head-front", "head-left-three-quarter", "head-right-three-quarter", "head-profile"]
      : ["body-full", "body-back"];
  if (group === "body") {
    const gate = headGate(kit ?? { sheetId: "x", tiles: [], compilations: [] });
    if (!gate.ready) {
      return {
        ok: false,
        reason: `body generation needs the full head turnaround locked first — outstanding: ${gate.outstanding.join(", ")}`,
      };
    }
  }
  if (group === "head" && (kit === null || kit.anchor === undefined)) {
    return {
      ok: false,
      reason: "establish a look first — the anchor is the reference everything else carries",
    };
  }
  const present = new Set(
    tiles
      .filter(
        (t) =>
          t.status === "locked" ||
          t.status === "generated" ||
          t.status === "pending" ||
          t.status === "rendering",
      )
      .map((t) => t.angle),
  );
  return { ok: true, angles: groupAngles.filter((a) => !present.has(a)) };
}

/**
 * The image model for one piece of kit work. A requested id overrides the routed default for
 * this generation and nothing else; it is refused rather than quietly ignored when it is not an
 * image model or has been switched off in AI models, because falling back silently would spend
 * money on a model the user did not choose.
 */
export function imageModelFor(
  settings: AppSettings | null,
  manifest: ModelManifest,
  requestedId?: string,
  /**
   * The scope's own choices — the world's for world work, a genesis card's before the world
   * exists (design turn 153). Its image entry outranks Settings and is held to the same rule as
   * a requested id: a choice that cannot run is refused, never replaced with the default.
   */
  scope?: Partial<Record<Capability, string>>,
): ManifestModel | null {
  requestedId ??= scope?.image;
  if (requestedId !== undefined) {
    const requested = manifest.models.find((m) => m.id === requestedId && m.capability === "image");
    if (!requested) return null;
    if (settings?.models.disabled.includes(requestedId)) return null;
    return requested;
  }
  // With no explicit choice the routed default answers — but only if it is still switched on.
  // Callers that never pass an id (world key art, establish looks, a missing tile) went straight
  // to routing, so a model switched off in AI models still took paid work. Refused rather than
  // replaced: picking a substitute would spend money on a model nobody chose, and the fault is
  // already shown in Who does what with the two repairs named.
  const routed = modelForCapability(manifest, settings?.routing, "image");
  if (routed && settings?.models.disabled.includes(routed.id)) return null;
  return routed;
}

/**
 * What a model will actually carry. An unverified model was enabled from a provider's catalogue
 * on the strength of a published price alone, so it runs at the floor: no reference images, and
 * no size tier, leaving the provider its own default. Understating this costs a dropped
 * reference; overstating it costs a dispatch that dies after the estimate was accepted.
 */
export function referenceBudgetFor(model: ManifestModel): number {
  return model.unverified === true ? 0 : model.accepts.referenceImages;
}

/** The chosen tier, unless this model cannot reach it — then the model's own first size. */
export function tierFor(model: ManifestModel, requested?: SizeTier): SizeTier | undefined {
  if (model.unverified === true) return undefined;
  return requested !== undefined && nativeResolution(model, requested) !== undefined ? requested : undefined;
}

// ---------------------------------------------------------------------------
// Location views (#243, design turn 57)
// ---------------------------------------------------------------------------

/** A location's own words, which is what a view is generated from. */
function locationDescription(sheet: Sheet): string {
  const look = sheet.sections.find((s) => s.heading === "Look")?.body ?? "";
  return look.replace(/\s+/g, " ").trim();
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/**
 * The words that tell a view's reference pictures apart (issue 3456), or null when the request
 * names none that rides: then the one sentence a view has always carried stands, to the byte.
 *
 * That sentence called the reference "this same place" and asked for its light and time of day,
 * which is wrong twice once a second place rides. A car parked beside a creek was wanted from the
 * car's two pictures for the car alone, taken as they were on a lit road, and from the creek's for
 * what is outside the glass and for the light; and the creek's picture is not the place at all.
 * So each picture is told by its position: whether it is this same place, and what it is there
 * for in the author's own words. Nothing about the scene is added here: the place's Look and the
 * angle say that.
 */
function viewPictureWords(carries: readonly ViewCarry[], sent: number): string | null {
  const riding = carries.filter((carry) => carry.rides);
  if (!riding.some((carry) => carry.gives !== undefined)) return null;
  const sentences = riding.map((carry, index) => {
    const picture = sent === 1 ? "The reference picture" : `The ${ORDINALS[index] ?? `${index + 1}th`} reference picture`;
    if (!carry.place) return `${picture} is not this place: use it only for ${carry.gives}.`;
    return `${picture} is this same place: ${carry.gives !== undefined ? `use it for ${carry.gives}` : "keep its architecture, materials, light and time of day"}.`;
  });
  return ` ${sentences.join(" ")}${riding.some((carry) => carry.place) ? " Show this place from the stated angle." : ""}`;
}

/**
 * The words that tell a look's pictures apart once the request says what one gives (issue 3464), or
 * null: then the words a look has always carried stand, to the byte. Each picture is told by its
 * position, as a view's are: the face, the figure, and what a named one is there for in the
 * author's own words, only that. A body reference the author names for what it gives is no longer
 * told to leave its clothes, since the author may have named it for them; the figure is still
 * dressed in the clothes the words name.
 */
function lookPictureWords(carries: readonly LookCarry[], sent: number): string | null {
  const riding = carries.filter((carry) => carry.rides);
  if (!riding.some((carry) => carry.gives !== undefined)) return null;
  return riding.map((carry, index) => {
    const picture = sent === 1 ? "the reference picture" : `the ${ORDINALS[index] ?? `${index + 1}th`} reference picture`;
    if (carry.part === "named") return ` Use ${picture} only for ${carry.gives}.`;
    if (carry.part === "face") return ` Use ${picture} for the face${carry.gives !== undefined ? `, and for ${carry.gives}` : ""}.`;
    return carry.gives !== undefined
      ? ` Use ${picture} for the body shape and proportions, and for ${carry.gives}: dress the figure in the clothes these words name.`
      : ` Use ${picture} for the body shape and proportions only: dress the figure in the clothes these words name, not the clothes in that picture.`;
  }).join("");
}

/**
 * Generate one or more candidate views of a place (#243).
 *
 * The establishing view is generated from the location's own Look and nothing else. Every later
 * angle carries the accepted establishing view as an environment reference, so it is the same
 * room seen from somewhere else rather than a second room that answers the same description —
 * which is the failure the whole feature exists to prevent.
 *
 * A model that cannot take a reference image is therefore refused for additional views by name,
 * rather than quietly producing an unanchored angle nobody asked for.
 *
 * A view may also name pictures to be drawn from (issue 3456), in `viewCarries`' order: the
 * establishing view first and never displaced, then the named ones in the room the model has
 * left, then the staged picture. One that does not fit stays behind and is not a refusal: the
 * dialog and the card say which before the press.
 */
export function locationViewRequests(
  world: WorldMeta,
  direction: ResolvedArtDirection,
  sheet: Sheet,
  kit: ReferenceKit | null,
  model: ManifestModel,
  input: {
    /** What this angle is called. Rides in the prompt, and becomes the view's name on accept. */
    name: string;
    /** Extra direction for this angle, if the user gave any. */
    prompt?: string;
    count: number;
    /** Relative path of the accepted establishing view; absent only for the first one. */
    anchorFile?: string;
    generationKey: string;
    tier?: SizeTier;
    /** An image the author attached for this generation only (design 67). */
    staged?: StagedImage;
    /** Pictures this view names to be drawn from, each with what it gives (issue 3456). World-relative. */
    references?: readonly ViewReference[];
    positionPicture?: { binding: PlacePictureBinding; file: string };
  },
): CharacterGenerationRequest[] {
  if (sheet.type !== "location") {
    throw new Error(`${sheet.name} is not a location`);
  }
  const budget = referenceBudgetFor(model);
  const position = input.positionPicture;
  if (position) {
    const required = positionPictureReferenceCount(input.anchorFile !== undefined, direction.masterLook !== undefined);
    if (budget < required) throw new Error(`This position needs ${required} reference image${required === 1 ? "" : "s"} including its grey view; ${model.displayName} carries ${budget}`);
    if (!aspectSupport(model, position.binding.aspect).ok) throw new Error(`${model.displayName} cannot draw a position picture at ${position.binding.aspect}`);
  }
  if (input.anchorFile !== undefined && budget === 0) {
    throw new Error(
      `${model.displayName} cannot receive reference images, so it cannot be anchored to the establishing view`,
    );
  }
  const style = kit?.styleOverride ?? direction.description;
  // World-relative, like every other reference this file builds. A view's `file` is stored
  // relative to the kit (`takes/<id>/view.png`) because that is where the kit reads it from, and
  // handing that path to the dispatcher unchanged asked it for a file that does not exist from
  // the world root — so every anchored angle failed with "an image reference is missing" while
  // the unanchored establishing view, which carries no reference at all, worked fine.
  const carries = viewCarries(sheet.id, input.anchorFile, input.references, budget);
  const riding = carries.filter((carry) => carry.rides);
  const staged = withStaged(riding.map((carry) => carry.file), "environment", input.staged, model);
  const references = position
    ? [position.file, ...(input.anchorFile ? [`references/${sheet.id}/${input.anchorFile}`] : []), ...(direction.masterLook ? [direction.masterLook] : [])]
    : staged.references;
  // Recorded on the take as a staged picture's role is, so what a view was drawn from, and what
  // each picture was there for, can be read back. The place's own view nobody named keeps the
  // entry it always had.
  const referenceRoles = staged.referenceRoles.map((entry) => {
    const carry = riding.find((candidate) => candidate.file === entry.file);
    if (carry?.gives === undefined) return entry;
    return { ...entry, ...(carry.place ? {} : { role: "borrowed" }), gives: carry.gives };
  });
  const tier = tierFor(model, input.tier);
  const estimatedMicroUsd = pricedCharacterImage(model, "location-view", references.length, tier, position?.binding.aspect);

  const anchored =
    viewPictureWords(carries, references.length) ??
    (input.anchorFile !== undefined
      ? " The reference image is this same place; keep its architecture, materials, light and time of day, and show it from the stated angle."
      : "");
  const angle = input.prompt !== undefined && input.prompt.trim().length > 0 ? ` ${input.prompt.trim()}.` : "";
  const positionPrompt = position ? [
    style, locationDescription(sheet), `${sheet.name}. Draw the empty room with no people, grid, labels or text. Image 1 fixes the camera, framing and arrangement of the set.`,
    input.anchorFile && references.length > 1 ? "Image 2 shows this same location; keep its architecture, materials and light." : "",
    direction.masterLook && references.includes(direction.masterLook) ? `Image ${references.indexOf(direction.masterLook) + 1} supplies the world's visual style.` : "",
    promptedShapeLine(model, position.binding.aspect), imageConstraintSuffix(direction),
  ].filter(Boolean).join(" ") : undefined;

  // One job per candidate, for the reason main photos fan out: a failure that took every
  // candidate with it would re-spend on the ones that had already arrived (#138).
  return Array.from({ length: input.count }, (_, index) => ({
    estimatedMicroUsd,
    input: {
      worldId: world.worldId,
      target: { kind: "location-view-candidate", id: `${sheet.id}/${input.generationKey}/${index + 1}` },
      capability: "image",
      provider: model.provider,
      model: model.id,
      params: {
        prompt: positionPrompt ?? `${style}. ${sheet.name} — ${locationDescription(sheet)}.${angle} ${input.name}: an establishing photograph of this place with no people in frame, architecture and spatial layout legible, no text or montage.${anchored}${imageConstraintSuffix(direction)}`,
        references,
        referenceRoles: position ? references.map(file => ({ file, role: file === direction.masterLook ? "style" : "environment" })) : referenceRoles,
        output: characterImageOutput(model, "location-view", tier, position?.binding.aspect),
        artDirection: {
          version: direction.version,
          source: kit?.styleOverride ? "sheet" : "world",
          transport: "text",
        },
        provenance: generationProvenance(world, direction, sheet, input.anchorFile),
        locationView: { name: input.name },
        ...(position ? { positionPicture: position.binding } : {}),
      },
      estimatedMicroUsd,
      landing: {
        dir: `references/${sheet.id}/candidates`,
        name: `location-view-${input.generationKey}-${index + 1}.png`,
      },
    },
  }));
}

/**
 * The first picture a view names that the world does not hold as one (issue 3456), or null. The
 * dialog's command and Arke's card both ask before they build, so a path that is not an accepted
 * picture is refused by name before anything is priced, and never reaches the dispatcher as a
 * file to read.
 */
export function unknownViewReference(world: WorldBundle, references: readonly ViewReference[] | undefined): string | null {
  if (references === undefined) return null;
  const pictures = new Set(viewReferencePictures(world).map((picture) => picture.file));
  return references.find((reference) => !pictures.has(reference.file))?.file ?? null;
}

/** A picture a request leaves behind, as a card says it: by name, with the model's room. */
function notSent(name: string, model: ManifestModel, budget: number): string {
  return `${name}: not sent · ${model.displayName} carries ${budget} image${budget === 1 ? "" : "s"}`;
}

/**
 * The named pictures a view's request leaves behind, as its card says them (issue 3456): by the
 * picture's own name, with the model's room. Read off `viewCarries`, as the request is.
 */
export function viewReferencesLeftBehind(
  world: WorldBundle,
  model: ManifestModel,
  sheetId: string,
  anchorFile: string | undefined,
  references: readonly ViewReference[] | undefined,
): string[] {
  const budget = referenceBudgetFor(model);
  const names = new Map(viewReferencePictures(world).map((picture) => [picture.file, picture.name]));
  return viewCarries(sheetId, anchorFile, references, budget)
    .filter((carry) => !carry.rides)
    .map((carry) => notSent(names.get(carry.file) ?? carry.file, model, budget));
}

/**
 * What a look's card says it is drawn from (issue 3464): each picture the request sends, in order,
 * by name and what it is there for; what "stay close" and "push it" are measured against; and the
 * pictures the model has no room for. Asked for one costume, Arke could not say whether a look
 * would be drawn from the main photo alone or from an existing look as well, nor what "stay close"
 * stays close to, without reading the whole kit, and the card did not say either. Read off the
 * built request's pictures and `lookReferenceCarries`, so the card cannot say other than is sent.
 */
export function lookDrawnFrom(
  world: WorldBundle,
  model: ManifestModel,
  sheetId: string,
  kit: ReferenceKit,
  mode: "stay-close" | "push-it",
  references: readonly ViewReference[] | undefined,
  sent: readonly string[],
): { options: Array<{ label: string; value: string }>; leftBehind: string[] } {
  const budget = referenceBudgetFor(model);
  const carries = lookReferenceCarries(sheetId, kit, references, budget);
  const names = new Map(viewReferencePictures(world).map((picture) => [picture.file, picture.name]));
  const body = bodyReferenceLook(kit);
  const name = (carry: LookCarry) => carry.part === "face" ? "Main photo"
    : carry.part === "body" ? `Body reference${body?.name !== undefined ? ` "${body.name}"` : ""}`
    : names.get(carry.file) ?? carry.file;
  const part = (carry: LookCarry) => carry.part === "named" ? carry.gives
    : `${carry.part === "face" ? "the face" : "the figure"}${carry.gives !== undefined ? `, ${carry.gives}` : ""}`;
  const drawn = sent.map((file) => {
    const carry = carries.find((candidate) => candidate.rides && candidate.file === file);
    return carry === undefined ? `Staged: ${names.get(file) ?? file}` : `${name(carry)} (${part(carry)})`;
  });
  const figure = carries.some((carry) => carry.part === "body" && carry.rides);
  return {
    options: [
      { label: "Drawn from", value: drawn.join("; ") },
      mode === "stay-close"
        ? { label: "Stay close", value: `to the face in the main photo${figure ? " and the figure in the body reference" : ""}` }
        : { label: "Push it", value: "the styling, keeping the face in the main photo" },
    ],
    leftBehind: carries.filter((carry) => !carry.rides).map((carry) => notSent(name(carry), model, budget)),
  };
}
