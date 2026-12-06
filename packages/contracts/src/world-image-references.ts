import { z } from "zod";
import type { WorldBundle } from "./client-state.js";
import { pickableArtifacts, type ArtifactSidecar } from "./artifact.js";
import type { Take } from "./take.js";
import { mainPhotoFor, orderedLocationViews } from "./reference.js";

export const WorldImageReferenceSchema = z.object({
  file: z.string(),
  name: z.string(),
  group: z.enum(["Cast", "Places", "This world", "Takes and stills", "Uploads"]),
  role: z.enum(["identity", "environment", "style"]),
  sheetId: z.string().optional(),
  sheetVersion: z.number().int().optional(),
}).strict();
export type WorldImageReference = z.infer<typeof WorldImageReferenceSchema>;

/** Portable image addresses only; neither an OS path nor a traversal is a world image. */
export function isWorldImagePath(file: string): boolean {
  return !/[\\:]/.test(file) && ![...file].some((char) => char.charCodeAt(0) < 32) && file.split("/").every((part) => part !== "" && part !== "." && part !== "..")
    && /\.(png|jpe?g|webp)$/i.test(file);
}

/** A generated artifact and its immutable reference take share one picker identity. */
export function artifactReferenceFile(artifact: ArtifactSidecar, takes: readonly Take[]): string | undefined {
  const generation = artifact.generation;
  if (generation?.source === "character-reference") return generation.sourceFile;
  const take = generation?.source === "founding" ? takes.find(take => take.jobId === generation.jobId) : undefined;
  return take?.media && take.reference ? `references/${take.reference.sheetId}/takes/${take.id}/${take.media}` : undefined;
}

/** The same current-world catalogue supplies the picker and validates its selections. */
export function worldImageReferences(world: WorldBundle): WorldImageReference[] {
  const rows = new Map<string, WorldImageReference>();
  const add = (file: string | undefined | null, name: string, group: WorldImageReference["group"], role: WorldImageReference["role"] = "style", sheetId?: string) => {
    if (!file || !isWorldImagePath(file) || rows.has(file)) return;
    const sheet = world.sheets.find((s) => s.id === sheetId);
    rows.set(file, { file, name, group, role, ...(sheet ? { sheetId: sheet.id, sheetVersion: sheet.version } : {}) });
  };
  for (const kit of world.referenceKits) {
    const sheet = world.sheets.find((s) => s.id === kit.sheetId);
    const group = sheet?.type === "location" ? "Places" : "Cast";
    const role = sheet?.type === "location" ? "environment" : "identity";
    const image = (file: string | undefined, label: string) => {
      if (file) add(`references/${kit.sheetId}/${file}`, `${sheet?.name ?? kit.sheetId} · ${label}`, group, role, kit.sheetId);
    };
    image(kit.mainPhoto?.file, "Main photo");
    image(kit.anchor, "Main photo");
    image(kit.designatedCompilation, "Character sheet");
    for (const compilation of kit.compilations) image(compilation.file, "Character sheet");
    for (const tile of kit.tiles) image(tile.file, tile.angle);
    // A view first, so a view a scene took as its plate keeps its own name (SPEC-044 R-18).
    for (const view of kit.locationViews ?? []) image(view.file, view.name);
    for (const look of kit.looks ?? []) image(look.file, `Look · ${look.kind}`);
  }
  for (const [sheetId, files] of Object.entries(world.referenceCandidates)) {
    const sheet = world.sheets.find((s) => s.id === sheetId);
    for (const file of files) add(file, `${sheet?.name ?? sheetId} · Preview`, sheet?.type === "location" ? "Places" : "Cast", sheet?.type === "location" ? "environment" : "identity", sheetId);
  }
  for (const take of world.referenceTakes) {
    const sheet = world.sheets.find((s) => s.id === take.reference?.sheetId);
    if (take.media && sheet) add(`references/${sheet.id}/takes/${take.id}/${take.media}`, `${sheet.name} · Take`, sheet.type === "location" ? "Places" : "Cast", sheet.type === "location" ? "environment" : "identity", sheet.id);
  }
  add(world.keyArt, "Key art", "This world");
  add(world.artDirection.masterLook, "Master look", "This world");
  for (const file of world.keyArtCandidates) add(file, "Key art preview", "This world");
  for (const file of world.masterLookCandidates) add(file, "Look preview", "This world");
  for (const production of world.productions) {
    for (const take of production.takes) {
      if (take.media) add(`productions/${production.meta.id}/takes/${take.id}/${take.media}`, `${production.meta.title} · ${take.coversShots.join(", ") || take.id}`, "Takes and stills");
      add(take.startFrame, `${production.meta.title} · Boundary frame`, "Takes and stills");
    }
  }
  for (const artifact of pickableArtifacts(world.artifacts)) {
    if (artifact.kind !== "image" && artifact.kind !== "board") continue;
    const sourceFile = artifactReferenceFile(artifact, world.referenceTakes);
    const source = sourceFile ? rows.get(sourceFile) : undefined;
    add(`artifacts/${artifact.file}`, source?.name ?? artifact.file, source?.group ?? (artifact.generation || artifact.boundaryExtraction ? "Takes and stills" : "Uploads"), source?.role ?? "style", source?.sheetId);
  }
  return [...rows.values()];
}

/**
 * The pictures a new view of a place may name (issue 3456): everything the picker's catalogue
 * lists, and each prop state's accepted reference, which that catalogue has never carried. The
 * Add a view dialog offers these and the coordinator refuses a file that is not one of them, for
 * the dialog and for Arke's card alike.
 */
export function viewReferencePictures(world: WorldBundle): WorldImageReference[] {
  const rows = worldImageReferences(world);
  const listed = new Set(rows.map((row) => row.file));
  for (const prop of world.props) {
    for (const state of prop.states) {
      const file = state.reference === undefined ? undefined : `references/${prop.id}/${state.reference.file}`;
      if (file === undefined || !isWorldImagePath(file) || listed.has(file)) continue;
      listed.add(file);
      rows.push({ file, name: `${prop.name} · ${state.name}`, group: "This world", role: "style" });
    }
  }
  return rows;
}

/**
 * The picture that stands for a sheet where a prompt cites it (design turn 191, SPEC-047 R-99): a
 * character's accepted main photo, a place's establishing view (else its first view, else a main
 * photo it was given before views). Null where the sheet has none — a prompt then carries the
 * sheet's words alone, and the card says `no reference` rather than sending a path that is not
 * there. Always a path `worldImageReferences` lists for the same kit.
 */
export function sheetReferencePicture(world: Pick<WorldBundle, "referenceKits" | "sheets">, sheetId: string): string | null {
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  if (kit === undefined) return null;
  const sheet = world.sheets.find((candidate) => candidate.id === sheetId);
  const view = sheet?.type === "location" ? orderedLocationViews(kit)[0] : undefined;
  const file = view?.file ?? mainPhotoFor(kit)?.file;
  return file === undefined ? null : `references/${sheetId}/${file}`;
}

export function stagedWorldImage(world: WorldBundle, key: string): { file: string; role: WorldImageReference["role"] } | undefined {
  const file = world.stagedReferences[key];
  return file ? { file, role: worldImageReferences(world).find((r) => r.file === file)?.role ?? "style" } : undefined;
}
