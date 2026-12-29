import { z } from "zod";
import { FilmDeliveryReviewSchema } from "./film-delivery.js";
import { SlugSchema, SceneIdSchema, ShotIdSchema, CheckReceiptIdSchema } from "./ids.js";
import type { WorldBundle, ProductionBundle } from "./client-state.js";
import { orderedShots } from "./scene-flow.js";
import { sortScenes } from "./scene.js";
import { placedShotWindows } from "./board-segments.js";
import { productionShape } from "./production-shape.js";
import { attachmentFor, parseMentions, propSlug } from "./planning.js";
import { performanceLineKey } from "./performance.js";
import { audioSourceOf } from "./cut.js";
import { isCutRangeFingerprint } from "./cut-range.js";
import { cueStaleness, textDigest } from "./subtitles.js";
import { basePictureTrack, AUDIO_TRACK_KINDS } from "./timeline.js";
import { audibleTracks } from "./render-plan.js";
import { activeShotFrame } from "./shot-frame.js";
import { beatPictureShotId, sceneBeats } from "./beats.js";
import { routingFindings, publicationBlockers } from "./routing.js";
import { comicBook } from "./graphic-novel.js";
import { deriveRehearsalLines } from "./rehearsal.js";
import { performanceClipTiming, dialogueSlots, dialogueTimingProblems } from "./dialogue-timing.js";

export const PRODUCTION_READINESS_SCHEMA_VERSION = 60;
export const PRODUCTION_PLAN_STEP_SCHEMA_VERSION = 178;
export const ReadinessCheckSchema = z.object({
  key: z.enum(["script", "shots", "cast", "place", "kits", "start-frames", "selected-takes", "dialogue-voiced", "in-cut", "cut", "subtitles", "export", "chapters", "manuscript", "routing", "beat-text", "pages", "lettering"]),
  label: z.string(), status: z.enum(["ready", "missing", "not-required", "blocked"]),
  completed: z.number().int().nonnegative(), total: z.number().int().nonnegative(), missingIds: z.array(z.string()), detail: z.string(),
}).strict();
export type ReadinessCheck = z.infer<typeof ReadinessCheckSchema>;
export const ReadinessExportSchema = z.object({
  id: z.string(), worldId: z.string(), productionId: z.string().optional(), episodeId: z.string().optional(),
  status: z.enum(["running", "done", "cancelled", "failed"]), createdAt: z.string().optional(), output: z.string().nullable().optional(),
  sourceFingerprint: z.string().max(200).optional(),
  filmDelivery: FilmDeliveryReviewSchema.optional(),
  deliveryKind: z.enum(["video", "manuscript", "interactive", "audiobook-video"]).optional(),
}).strict();
export type ReadinessExport = z.infer<typeof ReadinessExportSchema>;
export const ProductionReadinessSchema = z.object({
  productionId: SlugSchema, title: z.string(), ready: z.boolean(),
  scenes: z.array(z.object({ sceneId: SceneIdSchema, title: z.string(), ready: z.boolean(), checks: z.array(ReadinessCheckSchema) }).strict()),
  checks: z.array(ReadinessCheckSchema), lastExport: ReadinessExportSchema.nullable(),
}).strict();
export type ProductionReadiness = z.infer<typeof ProductionReadinessSchema>;
const StartFrameStepSchema = z.object({
  operation: z.literal("prepare-start-frame"), sceneId: SceneIdSchema, shotId: ShotIdSchema,
}).strict();
export type StartFrameStep = z.infer<typeof StartFrameStepSchema>;
export function needsStartFrame(world: Pick<WorldBundle, "artifacts">, production: ProductionBundle, step: StartFrameStep): boolean {
  const shape = productionShape(production.meta);
  if (shape.medium !== "video" || shape.playsAsBeats) return false;
  const scene = production.scenes.find(candidate => candidate.id === step.sceneId);
  return !!scene && orderedShots(scene).some(shot => shot.id === step.shotId) &&
    activeShotFrame(production, world.artifacts, step.shotId) === null;
}
/** Only the proposed steps are authored. The checklist is always projected from current records. */
export const ProductionPlanRequestSchema = z.object({
  productionId: SlugSchema, checkReceiptIds: z.array(CheckReceiptIdSchema).min(1).max(100),
  nextSteps: z.array(z.union([z.string().min(1).max(500), StartFrameStepSchema])).max(12),
}).strict();
export type ProductionPlanRequest = z.infer<typeof ProductionPlanRequestSchema>;
export const ProductionPlanCardSchema = z.object({
  kind: z.literal("production-plan"), worldId: z.string(), productionId: SlugSchema, nextSteps: ProductionPlanRequestSchema.shape.nextSteps,
  readiness: ProductionReadinessSchema.nullable(), exports: z.array(ReadinessExportSchema),
}).strict();
export type ProductionPlanCard = z.infer<typeof ProductionPlanCardSchema>;

function check(key: ReadinessCheck["key"], label: string, ids: readonly string[], present: (id: string) => boolean,
  detail: string, empty: ReadinessCheck["status"] = "not-required"): ReadinessCheck {
  const missingIds = ids.filter(id => !present(id));
  return { key, label, status: ids.length === 0 ? empty : missingIds.length ? "missing" : "ready",
    completed: ids.length - missingIds.length, total: ids.length, missingIds: missingIds.slice(0,40),
    detail: missingIds.length > 40 ? `${detail} Showing the first 40 of ${missingIds.length} missing ids; read the scene for the rest.` : detail };
}
const ready = (checks: readonly ReadinessCheck[]) => checks.every(c => c.status === "ready" || c.status === "not-required");

/** SPEC-051 R-38: pure, shared and never persisted as a readiness authority. */
export type ReadinessWorld = Pick<WorldBundle, "artifacts" | "sheets" | "props" | "referenceKits"> & { meta: Pick<WorldBundle["meta"], "worldId"> & Partial<Pick<WorldBundle["meta"], "name">> };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  return value;
}

/** The render-relevant record snapshot, captured before an export begins. Old unstamped exports
 * remain visible history but cannot prove that the current production has been delivered. */
export function productionExportFingerprint(world: ReadinessWorld, production: ProductionBundle): string {
  const timeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const {id,title,format,medium,kind,aspect,frameRate} = production.meta;
  const shape = productionShape(production.meta);
  // V1 did not record crossfades. Even a cut with none today could have had one when
  // its old export was made. Such receipts remain history, but require another export
  // to establish current delivery (SPEC-051 R-40, issue 3543).
  const content = {meta:{id,title,format,medium,kind,aspect,frameRate},
    ...(shape.hasChapters || shape.isBranching ? {worldName:world.meta.name} : {}),
    chapters:production.chapters.filter(c=>!c.retired),scenes:production.scenes,
    selections:production.selections,performanceSelections:production.performanceReview.selections,spine:production.spine,cut:production.cut,routing:production.routing,
    // The look changes every frame of the export; named only when set, so a film without one keeps the fingerprint its exports carry.
    // The letterbox the same (SPEC-038 R-73). A clip's reframe and mirror ride on its track's clips.
    timeline:timeline ? {frameRate:timeline.frameRate,tracks:timeline.tracks,mix:timeline.mix,migratedCut:timeline.migratedCut,
      transitions: (timeline.transitions ?? []).map(({protectJoin: _join, protectDuration: _duration, ...rendered}) => rendered),
      ...(timeline.pictureLook ? {pictureLook:timeline.pictureLook} : {}), ...(timeline.letterbox ? {letterbox:timeline.letterbox} : {})} : production.timeline};
  // A durable media id is a prefix plus a 26-character ULID, including when
  // embedded in a path. Scan the render content once for all candidates.
  const idsIn = (value: unknown) => new Set(JSON.stringify(value).match(/(?:tk|pf|ar)_[0-9A-HJKMNP-TV-Z]{26}/g) ?? []);
  const refs = idsIn(content), takeIds = new Set(production.takes.filter(t=>refs.has(t.id)).map(t=>t.id));
  for (const take of production.takes) if (takeIds.has(take.id) && take.segment) takeIds.add(take.segment.passTakeId);
  const takes = production.takes.filter(t=>takeIds.has(t.id));
  const performances = production.performances.filter(p=>refs.has(p.id));
  const linkedFromTakes = idsIn(takes);
  const speakers = new Set(production.scenes.flatMap(scene=>[...Object.keys(scene.cast ?? {}),...(scene.script?.blocks.flatMap(b=>b.speaker ? [b.speaker] : []) ?? []),
    ...orderedShots(scene).flatMap(s=>[...parseMentions(s.description),...(s.audio?.speaker ? [s.audio.speaker] : [])])]));
  const snapshot = {...content,takes,performances,performanceReviews:production.performanceReview.reviews.filter(r=>performances.some(p=>p.id === r.performanceId)),
    takeMediaInfo:Object.fromEntries(Object.entries(production.takeMediaInfo).filter(([id])=>takeIds.has(id))),
    artifacts:world.artifacts.filter(a=>refs.has(a.id) || linkedFromTakes.has(a.id)).sort((a,b)=>a.id.localeCompare(b.id)),
    sheets:world.sheets.filter(s=>speakers.has(s.id)).sort((a,b)=>a.id.localeCompare(b.id))};
  return `production-export-v${timeline ? 2 : 1}:${textDigest(JSON.stringify(canonical(snapshot)))}`;
}

export function deriveProductionReadiness(world: ReadinessWorld, production: ProductionBundle, exports: readonly ReadinessExport[] = []): ProductionReadiness {
  const shape = productionShape(production.meta);
  const timeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const base = timeline ? basePictureTrack(timeline) : null;
  const picture = base && !base.muted ? base.clips : [];
  const shotsInCut = new Set<string>();
  if (timeline && picture.length) {
    const windows = placedShotWindows(production.takes);
    for (const clip of picture) for (const shot of windows(clip, timeline.frameRate)) {
      if (shot.startFrame !== undefined) shotsInCut.add(shot.shotId);
    }
  }
  const tracks = timeline ? audibleTracks(timeline).filter(t=>AUDIO_TRACK_KINDS.has(t.kind)) : [];
  const audio = tracks.flatMap(t=>t.clips);
  const slots = dialogueSlots(production);
  const placements = timeline ? audio.filter(clip=>clip.source.kind === "performance").map(clip=>({clip,result:performanceClipTiming(clip,production.performances,slots,timeline.frameRate)})) : [];
  const timingsValid = dialogueTimingProblems(placements.flatMap(p=>p.result.ok ? [p.result.timing] : []),slots,
    Math.max(0,...slots.map(s=>s.endSec)), timeline ? { tracks, frameRate: timeline.frameRate, takes: production.takes } : undefined).length === 0;
  const media = {takes:new Map(production.takes.map(take => [take.id, take])), artifacts:new Map(world.artifacts.map(artifact => [artifact.id, artifact])),
    superseded:new Set(world.artifacts.flatMap(artifact => artifact.supersedes ? [artifact.supersedes] : []))};
  const frame = (id: string) => activeShotFrame(production, world.artifacts, id, media);
  const takeFor = (shotId: string) => {
    const id = production.selections[shotId]?.acceptedTakeId;
    const take = id ? media.takes.get(id) : undefined;
    if (!take || take.boardSheetParent || !take.coversShots.includes(shotId)) return undefined;
    return (take.segment ? media.takes.get(take.segment.passTakeId)?.media : take.media) ? take : undefined;
  };
  const propIds = new Set(world.props.map(p => propSlug(p.name)));
  const sheets = new Map(world.sheets.map(sheet => [sheet.id, sheet]));
  const kits = new Map(world.referenceKits.map(kit => [kit.sheetId, kit]));
  const scenes = sortScenes(shape.hasScenes ? production.scenes : []).map(scene => {
    const shots = orderedShots(scene), shotIds = shots.map(s => s.id);
    const pictureId = (id: string) => shape.playsAsBeats ? beatPictureShotId(shots,id) : id;
    const mentions = [...new Set(shots.flatMap(s => parseMentions(s.description)))];
    const castIds = [...new Set([...Object.keys(scene.cast ?? {}), ...(scene.script?.blocks.flatMap(b => b.speaker ? [b.speaker] : []) ?? []),
      ...shots.flatMap(s => s.audio?.speaker ? [s.audio.speaker] : []),
      ...mentions.filter(id => !propIds.has(id) && id !== scene.inherits?.location && (!sheets.has(id) || sheets.get(id)?.type === "character"))])];
    const places = [...new Set([...(scene.inherits?.location ? [scene.inherits.location] : []), ...mentions.filter(id => sheets.get(id)?.type === "location")])];
    const currentSheet = (id: string, type: "character" | "location") => { const sheet = sheets.get(id); return sheet?.type === type && !sheet.retired ? sheet : undefined; };
    const spoken = deriveRehearsalLines(scene,world.sheets).map(line=>({shotId:line.shotId,blockId:line.blockId,speaker:line.speakerSheetId}));
    for (const block of scene.script?.blocks ?? []) if (block.kind === "dialogue" && block.text.trim() && !spoken.some(line => line.blockId === block.id)) {
      spoken.push({shotId:"uncovered",blockId:block.id,speaker:block.speaker});
    }
    const voiced = (id: string) => {
      const line = spoken.find(l => `${l.shotId}/${l.blockId ?? "legacy"}` === id)!;
      const selection = production.performanceReview.selections[performanceLineKey({ sceneId: scene.id, shotId: line.shotId, blockId: line.blockId })];
      const performance = production.performances.find(p => p.id === selection?.performanceId);
      if (performance && line.speaker && performance.target.sceneVersion === scene.version && performance.target.speakerSheetId === line.speaker &&
        performance.target.sceneId === scene.id && performance.target.shotId === line.shotId && performance.target.blockId === line.blockId &&
        performance.target.productionId === production.meta.id &&
        production.performanceReview.reviews.filter(r => r.performanceId === performance.id).at(-1)?.decision === "accept" &&
        timingsValid && placements.some(({clip,result})=>result.ok && clip.source.kind === "performance" && clip.source.performanceId === performance.id && clip.source.shotId === line.shotId &&
          clip.source.sourceHash === performance.provenance.outputHash)) return true;
      // Legacy voice-line writes the accepted voice take into a dialogue placement. It cannot
      // prove a particular covered script block, so it satisfies only the legacy shot line.
      return line.blockId === undefined && production.cut.audio.filter(t => t.kind === "dialogue").flatMap(t => t.entries).some(entry => {
        const source = audioSourceOf(entry), take = source?.kind === "take" ? media.takes.get(source.takeId) : undefined;
        return entry.shotId === line.shotId && take?.kind === "voice" && !!take.media && take.coversShots.includes(line.shotId) &&
          take.provenance.sceneId === scene.id && take.provenance.sceneVersion === scene.version && entry.sheetId === line.speaker &&
          (!timeline || audio.some(clip=>clip.source.kind === "take" && clip.source.takeId === take.id));
      });
    };
    const checks = [
      check("script", "Script", [scene.id], () => !!scene.script?.blocks.some(b => b.text.trim()), "An authored scene script is present."),
      check("shots", "Shots", [scene.id], () => shots.length > 0, "The scene has shots."),
      check("cast", "Cast resolved", castIds, id => !!currentSheet(id, "character"), "Every named character resolves to a current sheet."),
      check("place", "Place resolved", places, id => !!currentSheet(id, "location"), "Every named place resolves to a current location sheet."),
      check("kits", "Cast references", castIds, id => { const sheet = currentSheet(id, "character"); return !!sheet && attachmentFor(kits.get(id) ?? null, sheet, "primary", { productionId: production.meta.id, sceneId: scene.id }).file !== null; }, "Each character has an accepted usable reference."),
      check("start-frames", "Start frames", shotIds, id => frame(pictureId(id)) !== null, "Accepted own shot frames or explicit boundary images; steering footage alone is insufficient.", "missing"),
      check("selected-takes", "Selected takes", shotIds, id => { const selectedId = pictureId(id), t = takeFor(selectedId); return shape.dispatchCapability === "image"
        ? frame(selectedId)?.kind === "own" || !!t && ["frame", "still"].includes(t.kind) : t?.kind === "clip"; }, "Each shot selects available media of the required kind.", "missing"),
      check("dialogue-voiced", "Dialogue voiced", spoken.map(l => `${l.shotId}/${l.blockId ?? "legacy"}`), voiced, "Each spoken line has a current accepted performance or legacy voice placement."),
      check("in-cut", "In the cut", shotIds, id => shotsInCut.has(id), "Every scene shot has a visible picture-track placement in the saved cut.", "missing"),
    ];
    if (shape.dispatchCapability === "image") {
      for (const item of checks.filter(c=>c.key === "in-cut" || c.key === "dialogue-voiced")) { item.status="not-required"; item.detail=item.key === "in-cut"
        ? "This format delivers selected pictures directly, without a video cut." : "This format delivers images or beat text; prepared voices are optional."; }
    }
    if (shape.playsAsBeats) {
      const beats = sceneBeats(scene);
      const lines = scene.script?.blocks.length ? scene.script.blocks.map(b=>b.id) : beats.filter(b=>b.kind !== "picture").map(b=>b.lineId!);
      checks.push(check("beat-text","Beat text",lines,id=>!!beats.find(b=>b.blockId === id || b.lineId === id)?.text.trim(),"Authored beat lines are delivered as text when no prepared voice is present."));
    }
    if (shape.isBranching && production.routing?.excluded.some(e=>e.sceneId === scene.id)) for (const item of checks) { item.status="not-required"; item.detail="This scene is explicitly excluded from the playable package."; }
    return { sceneId: scene.id, title: scene.title, checks, ready: ready(checks) };
  });
  const deliveryKind = shape.hasChapters ? "manuscript" : shape.isBranching ? "interactive" : "video";
  // The whole production's deliveries: an episode's, or a stretch's of the cut (issue 3427), is a part of it.
  const exportsHere = exports.filter(e => e.worldId === world.meta.worldId && e.productionId === production.meta.id && e.episodeId === undefined
    && !isCutRangeFingerprint(e.sourceFingerprint) && e.deliveryKind === deliveryKind)
    .map(({ id, worldId, productionId, episodeId, status, createdAt, output, sourceFingerprint, deliveryKind, filmDelivery }) => ({
      id, worldId, productionId, episodeId, status, createdAt, output, sourceFingerprint, deliveryKind,
      ...(filmDelivery?.draftSlateFrame !== undefined || filmDelivery?.draftReviewFrame !== undefined || filmDelivery?.finalReviewIds ? { filmDelivery } : {}),
    }))
    .sort((a,b) => (a.createdAt ?? a.id).localeCompare(b.createdAt ?? b.id) || a.id.localeCompare(b.id));
  const lastExport = exportsHere.at(-1) ?? null;
  const draft = lastExport?.filmDelivery?.draftSlateFrame;
  const unreviewed = lastExport?.filmDelivery?.draftReviewFrame;
  const currentFingerprint = lastExport?.status === "done" && lastExport.sourceFingerprint ? productionExportFingerprint(world,production) : null;
  const checks = [
    check("cut", "Cut assembled", [production.meta.id], () => !!timeline && picture.length > 0 && scenes.some(s => s.checks.find(c => c.key === "in-cut")?.status === "ready") && scenes.every(s => ["ready","not-required"].includes(s.checks.find(c => c.key === "in-cut")?.status ?? "missing")), "A saved picture cut includes every required scene shot."),
    check("subtitles", "Subtitles", [production.meta.id], () => !!timeline?.tracks.some(t => t.kind === "subtitle" && !t.muted && t.cues?.length && t.cues.every(c => !cueStaleness(c, production).stale)), "An unmuted subtitle track contains current editable cues."),
    check("export", "Last export", [production.meta.id], () => draft === undefined && unreviewed === undefined && lastExport?.status === "done" && !!lastExport.output && lastExport.sourceFingerprint === currentFingerprint,
      draft !== undefined ? `Draft with a slate at Cut frame ${draft}. Replace the missing picture and export again.` :
      unreviewed !== undefined ? `Draft awaiting final review at Cut frame ${unreviewed}. Watch the scene and export again.` :
      lastExport ? `Last production export: ${lastExport.status}.${lastExport.status === "done" && lastExport.sourceFingerprint !== currentFingerprint ? " Export again: its source snapshot is older or unavailable." : ""}` : "No production export is recorded."),
  ];
  if (!shape.hasScenes || shape.dispatchCapability === "image") for (const c of checks.filter(c => c.key !== "export")) { c.status = "not-required"; c.detail = "This format delivers directly without a video cut or subtitle track."; }
  if (shape.kind === "stills") { const c = checks.find(c=>c.key === "export")!; c.status="not-required"; c.detail="Stills deliver accepted images through the contact sheet; no whole-production export is required."; }
  if (shape.hasPages) {
    // A graphic novel's book is made on the Pages screen's Export and records no manuscript delivery,
    // so a manuscript export is not what makes it ready: its pages and their lettering are (codex on PR 2225).
    const exported = checks.find((item) => item.key === "export")!;
    exported.status = "not-required";
    exported.detail = "A graphic novel exports from its Pages.";
    // A graphic novel (SPEC-064 R-41): its pages are the book; prose in its chapters is optional.
    // The new keys only appear in a graphic novel's world, which comic.json raised to schema 114 at
    // creation, so a card carrying them needs no boundary of its own.
    const book = comicBook(production);
    const ids = book.map((entry) => entry.id);
    checks.unshift(
      check("pages", "Pages", ids, (id) => { const entry = book.find((candidate) => candidate.id === id)!; return entry.take !== undefined && !entry.outOfDate; },
        "Every page has an accepted take made from its current script.", "missing"),
      check("lettering", "Lettering", ids, (id) => book.find((candidate) => candidate.id === id)!.cleared,
        "Every accepted page's lettering passed its check or was accepted anyway.", "missing"),
    );
  } else if (shape.hasChapters) {
    const chapters = production.chapters.filter(c=>!c.retired), ids = chapters.map(c=>c.id);
    checks.unshift(check("chapters","Chapters",[production.meta.id],()=>chapters.length > 0,"At least one current chapter is present."),
      check("manuscript","Manuscript",ids,id=>(chapters.find(c=>c.id === id)?.words ?? 0) > 0,"Every current chapter has saved prose.","missing"));
  }
  if (shape.isBranching) checks.unshift(check("routing","Routing",[production.meta.id],()=>!!production.routing && publicationBlockers(routingFindings(production.routing,production.scenes,production.routingTraversals ?? [])).length === 0,"The branch map has valid start, endings, destinations and current preview traversal evidence."));
  if (shape.hasScenes && shape.dispatchCapability === "video" && production.timeline?.status === "invalid") for (const c of checks.filter(c => c.key !== "export")) { c.status = "blocked"; c.detail = "Repair the invalid saved timeline before assessing the cut."; }
  return { productionId: production.meta.id, title: production.meta.title, scenes, checks, lastExport, ready: ready(checks) && scenes.every(s => s.ready) };
}
