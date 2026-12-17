import { z } from "zod";
import { ConversationIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { EpisodeSchema, ProductionSchema, SeasonSchema, SeriesSchema } from "./world.js";
import { SceneRecordSchema, validateSceneFlow } from "./scene-flow.js";
import { ProductionNarrativeSchema } from "./production-narrative.js";
import { AudioDramaRecordSchema } from "./audio-drama.js";
import { ComicCreationSchema } from "./graphic-novel.js";
import { ScreenAdaptationRecordSchema, ScreenAdaptationSourceSchema } from "./screen-adaptation.js";

/** Delivery defaults shared by direct creation and conversational setup. Story endings remain authored. */
export const MICRODRAMA_DEFAULTS = {
  episodeSecondsMin: 45,
  episodeSecondsMax: 75,
  hookWindowSec: 3,
  exportPreset: "social-1080x1920",
};

/** Journalled operational association; discussion remains in the private conversation log. */
export const ProductionSetupOriginSchema = z.object({
  worldId: UlidSchema, setupId: ConversationIdSchema, revision: z.number().int().min(1),
  productionId: SlugSchema, requestId: UlidSchema,
  source: ScreenAdaptationSourceSchema.optional(),
}).strict();

/** Every id and record is frozen before review; paths are derived only by the coordinator. */
export const ProductionCreationPlanSchema = z.object({
  production: ProductionSchema,
  initialSeason: SeasonSchema.nullable(),
  series: z.discriminatedUnion("operation", [
    z.object({ operation: z.literal("none") }).strict(),
    z.object({ operation: z.literal("create"), record: SeriesSchema }).strict(),
    z.object({ operation: z.literal("join"), record: SeriesSchema }).strict(),
  ]),
  initialContent: z.object({
    worldId: UlidSchema,
    setupId: ConversationIdSchema,
    revision: z.number().int().min(1),
    narrative: ProductionNarrativeSchema.nullable(),
    episodes: z.array(z.object({ stem: SlugSchema, record: EpisodeSchema }).strict()).max(50),
    scenes: z.array(z.object({ stem: SlugSchema, record: SceneRecordSchema }).strict()).max(300),
    /** An audio drama's plan and source, written as `audio-drama.json` (SPEC-057 R-7). */
    audioDrama: AudioDramaRecordSchema.optional(),
    adaptation: ScreenAdaptationRecordSchema.optional(),
    /**
     * A graphic novel made from a plan (SPEC-064 R-4, turn 249b): how it reads, its shape and style,
     * the story it adapts, and its chapters, each a new chapter file named by `stem`. Only what the
     * creation decides; `comic.json` is written from it with the defaults for the rest.
     */
    graphicNovel: ComicCreationSchema.optional(),
  }).strict().optional(),
  /**
   * A music production's start (SPEC-060 R-3, R-4): an empty album, written as `music.json`, and a
   * soundtrack's `for` fixed here. Only what a creation decides, never the album's whole record:
   * carried into every schema that holds a plan — production setup's, inside WorldChatLoadedSchema —
   * the record made it too long for the engine's declaration bundle (TS7056) and stopped the build.
   */
  music: z.object({ for: SlugSchema.optional() }).strict().optional(),
}).strict();
export type ProductionCreationPlan = z.infer<typeof ProductionCreationPlanSchema>;

/** Even internal prepared plans are checked at the common creation boundary. */
export function validateInitialContent(plan: ProductionCreationPlan): void {
  const content = plan.initialContent;
  if (!content) return;
  if (!plan.initialSeason && (content.episodes.length || plan.series.operation !== "none")) {
    throw new Error("A film cannot contain season episodes.");
  }
  if (plan.initialSeason && content.narrative) throw new Error("A season cannot contain a film narrative.");
  if (content.audioDrama && (plan.initialSeason || content.narrative || content.episodes.length || content.scenes.length)) {
    throw new Error("An audio drama holds only its plan at creation.");
  }
  if (content.graphicNovel) {
    if (plan.initialSeason || content.narrative || content.episodes.length || content.scenes.length || content.audioDrama) {
      throw new Error("A graphic novel holds only its plan and chapters at creation.");
    }
    if (new Set(content.graphicNovel.chapters.map((chapter) => chapter.stem)).size !== content.graphicNovel.chapters.length) {
      throw new Error("The creation plan repeats a chapter filename.");
    }
  }
  for (const entries of [content.episodes, content.scenes]) {
    if (new Set(entries.map(entry => entry.stem)).size !== entries.length ||
        new Set(entries.map(entry => entry.record.id)).size !== entries.length) throw new Error("The creation plan repeats an id or filename.");
  }
  const scenes = new Set(content.scenes.map(scene => scene.record.id));
  const episodes = new Set(content.episodes.map(episode => episode.record.id));
  const membership = new Set<string>();
  for (const episode of content.episodes) for (const id of episode.record.scenes) {
    if (!scenes.has(id) || membership.has(id)) throw new Error("The creation plan has invalid episode membership.");
    membership.add(id);
  }
  if (plan.initialSeason && membership.size !== scenes.size) throw new Error("Every season scene needs an episode.");
  for (const arc of plan.initialSeason?.arcs ?? []) for (const part of ["setup", "turn", "payoff"] as const) {
    if (arc[part] && !episodes.has(arc[part])) throw new Error("A season arc names an episode outside the plan.");
  }
  for (const { record } of content.scenes) {
    if (!("flow" in record) || validateSceneFlow(record.flow).length) throw new Error("Setup scenes must use a valid current graph.");
  }
}
