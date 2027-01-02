import { z } from "zod";
import { IsoDateTimeSchema, SceneIdSchema, prefixedIdSchema } from "./ids.js";
import { FullSha256Schema } from "./audio.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import { canEditScreenplay, scoreCoverage } from "./arke-score.js";
import { resolvePerformanceLine, performanceLineKey } from "./performance.js";
import type { Sheet } from "./world.js";
import { sceneBeats } from "./beats.js";
import { productionShape } from "./production-shape.js";
import type { ProductionBundle } from "./client-state.js";

export const RehearsalIdSchema = prefixedIdSchema("rh");
export const RehearsalSessionSchema = z.object({ id: RehearsalIdSchema, sceneId: SceneIdSchema,
  sceneVersionAtStart: z.number().int().positive(), notes: z.record(z.string().min(1).max(300), z.object({
    authoredTextHash: FullSha256Schema, body: z.string().trim().min(1).max(4000),
  }).strict()).default({}), createdAt: IsoDateTimeSchema, updatedAt: IsoDateTimeSchema }).strict();
export type RehearsalSession = z.infer<typeof RehearsalSessionSchema>;
export interface RehearsalLine { id: string; shotId: string; blockId?: string; speakerSheetId?: string; text: string; reason?: string;
  /** Read by the narrator rather than a character (turn 174); only when asked for with `narration`. */
  narration?: true }

function recordedFilmShots(production: ProductionBundle, sceneId: string) {
  const shape = productionShape(production.meta);
  if (production.spine || (shape.kind !== "film" && !shape.isEpisodic)) return;
  const recorded = new Map<string, string>();
  for (const { target } of production.performances) {
    if (target.sceneId === sceneId) recorded.set(target.blockId ?? target.shotId, target.shotId);
  }
  for (const { target, performanceId } of Object.values(production.performanceReview.selections)) {
    if (performanceId && target.sceneId === sceneId) recorded.set(target.blockId ?? target.shotId, target.shotId);
  }
  return recorded;
}

/** SPEC-069 R-9. A pending, older or unselected reading deserves inspection before another is ordered. */
export function unrecordedFilmLines(production: ProductionBundle, sceneId: string, lines: readonly RehearsalLine[]) {
  const recorded = recordedFilmShots(production, sceneId);
  if (!recorded) return [];
  return lines.filter(line => !line.reason && line.text.trim() && !recorded.has(line.blockId ?? line.shotId));
}

/** SPEC-069 R-9–R-11. Retake one occurrence, on the selected angle if there is one.
 * Never treat an earlier performance as permission to record or order its replacement. */
export function filmReadingPlan(production: ProductionBundle, scene: SceneRecord, sheets: readonly Pick<Sheet, "id" | "type" | "retired">[]) {
  const missing = new Map<string, RehearsalLine>(), retakes: RehearsalLine[] = [];
  const unlinked = new Map<string, { number: number; text: string }>();
  const recorded = recordedFilmShots(production, scene.id);
  if (!recorded) return { missing, retakes, unlinked };
  const coverage = scoreCoverage(scene);
  // No performance target exists until a shot covers the line. Identify the occurrence even when its words repeat.
  if (scene.script && canEditScreenplay(production, scene)) {
    let number = 0;
    for (const block of scene.script.blocks) {
      if (block.kind !== "dialogue") continue;
      number++;
      if (!coverage.get(block.id)?.length) unlinked.set(block.id, { number, text: block.text });
    }
  }
  for (const line of deriveRehearsalLines(scene, sheets)) {
    if (line.reason || !line.text.trim() || (!line.blockId && scene.script?.blocks.length)) continue;
    const links = line.blockId ? coverage.get(line.blockId) : undefined;
    if (links?.some(link => link.status !== "fresh")) continue;
    const prior = recorded.get(line.blockId ?? line.shotId);
    if (!prior) {
      missing.set(line.id, line);
      continue;
    }
    const key = (id: string) => performanceLineKey({ sceneId: scene.id, shotId: id, blockId: line.blockId });
    // A previous selection can outlive its coverage. Only current angles can own this retake.
    const selected = links?.filter(({ shot }) => production.performanceReview.selections[key(shot.id)]?.performanceId) ?? [];
    if (selected.length > 1) continue;
    const shotId = selected[0]?.shot.id ?? links?.find(link => link.shot.id === prior)?.shot.id ?? line.shotId;
    if (shotId === line.shotId) retakes.push(line);
    else if (resolvePerformanceLine(scene, shotId, line.blockId).ok) retakes.push({ ...line, id: key(shotId), shotId });
  }
  return { missing, retakes, unlinked };
}

/**
 * Authored shot order, then covered script order. A block covered by multiple shots is read once.
 *
 * `narration` adds what the narrator reads — action blocks, and an authored voice-over with no
 * speaker — in the same order, which is what a visual novel voices (turn 174). Without it the
 * lines are the characters' alone, as a film's table read has always been.
 */
export function deriveRehearsalLines(scene: SceneRecord, sheets: readonly Pick<Sheet, "id" | "type" | "retired">[],
  options: { narration?: boolean } = {}): RehearsalLine[] {
  const lines: RehearsalLine[] = [], seen = new Set<string>();
  for (const shot of orderedShots(scene)) {
    const blocks = shot.covers?.length ? scene.script?.blocks.filter(b => b.kind === "dialogue" && shot.covers?.some(c => c.blockId === b.id)) ?? [] : [];
    const missingCoverage = shot.covers?.some(c => !scene.script?.blocks.some(b => b.id === c.blockId));
    if (!shot.covers?.length && !["vo", "dialogue"].includes(shot.audio?.kind ?? "")) continue;
    if (shot.covers?.length && !blocks.length && !missingCoverage) continue;
    for (const blockId of blocks.length ? blocks.map(b => b.id) : [undefined]) {
      if (blockId && seen.has(blockId)) continue;
      if (blockId) seen.add(blockId);
      const result = resolvePerformanceLine(scene, shot.id, blockId);
      const id = performanceLineKey({ sceneId: scene.id, shotId: shot.id, ...(blockId ? { blockId } : {}) });
      if (!result.ok) { lines.push({ id, shotId: shot.id, ...(blockId ? { blockId } : {}), text: "", reason: result.reason }); continue; }
      const speaker = sheets.find(s => s.id === result.speakerSheetId && s.type === "character" && !s.retired);
      lines.push({ id, shotId: shot.id, ...(blockId ? { blockId } : {}), speakerSheetId: result.speakerSheetId, text: result.text,
        ...(!speaker ? { reason: "This line has no available character speaker." } : {}) });
    }
  }
  if (!options.narration) return lines;
  // The beats walk the same order; a line they read as narration is the narrator's even where
  // the character walk refused it for having no speaker.
  const byId = new Map(lines.map(line => [line.id, line]));
  const ordered: RehearsalLine[] = [];
  for (const beat of sceneBeats(scene)) {
    if (beat.lineId === undefined) continue;
    const existing = byId.get(beat.lineId);
    byId.delete(beat.lineId);
    if (beat.kind === "narration") {
      ordered.push({ id: beat.lineId, shotId: beat.shot.id, ...(beat.blockId ? { blockId: beat.blockId } : {}), text: beat.text, narration: true });
    } else if (existing?.reason !== undefined && beat.speaker && beat.blockId) {
      // The character walk refuses every line of a shot one of whose covers is gone; a beat reads
      // each surviving line on its own, so a named line it shows is planned as that line.
      const speaker = sheets.find(s => s.id === beat.speaker && s.type === "character" && !s.retired);
      ordered.push({ id: beat.lineId, shotId: beat.shot.id, blockId: beat.blockId, speakerSheetId: beat.speaker, text: beat.text,
        ...(!speaker ? { reason: "This line has no available character speaker." } : {}) });
    } else if (existing) ordered.push(existing);
  }
  // What no beat reads is left out: a shot's stale cover beside an action block, or a legacy line
  // with no text, is a refusal for a line the player never shows (codex round 6). The visual
  // novel voices exactly its beats.
  return ordered;
}

export const TableReadPlanSchema = z.object({ productionId: z.string().min(1), sceneId: SceneIdSchema, sceneVersion: z.number().int().positive(),
  confirmationToken: FullSha256Schema, totalEstimatedMicroUsd: z.number().int().nonnegative(),
  items: z.array(z.object({ lineId: z.string().min(1), shotId: z.string().min(1), blockId: z.string().optional(), speakerSheetId: z.string().optional(),
    route: z.enum(["existing", "cached", "local", "cloud", "generating", "unavailable"]), file: z.string().optional(),
    textHash: FullSha256Schema.optional(), performanceId: z.string().optional(), sourceHash: FullSha256Schema.optional(), provider: z.string().optional(), model: z.string().optional(),
    voiceId: z.string().optional(), estimatedMicroUsd: z.number().int().nonnegative(), reason: z.string().optional(),
    /** Read by the narrator (turn 174). */
    narration: z.boolean().optional() }).strict()),
}).strict();
export type TableReadPlan = z.infer<typeof TableReadPlanSchema>;
