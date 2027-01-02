import { z } from "zod";
import { ArkeReadRequirementSchema, ConversationActionSemanticIdSchema } from "./arke-actions.js";
import { CanonIdSchema, SlugSchema } from "./ids.js";

export const WORLD_RESULT_USE_SCHEMA_VERSION = 122;
export const ArkeVersionTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("canon"), id: CanonIdSchema }).strict(),
  z.object({ kind: z.literal("sheet"), sheetType: z.enum(["character", "location", "faction"]), id: SlugSchema }).strict(),
  z.object({ kind: z.literal("art-direction") }).strict(),
  z.object({ kind: z.literal("bible") }).strict(),
]);
export type ArkeVersionTarget = z.infer<typeof ArkeVersionTargetSchema>;

/** Retained conversation draft receipts are unknown to older journal readers. */
export const CONVERSATION_CANDIDATE_READ_SCHEMA_VERSION = 100;

/** The complete target reads available only through a run-scoped World Chat lease. */
export const ArkeTargetReadToolSchema = z.enum([
  "list_versions",
  "get_world_metadata",
  "list_world_index",
  "list_canon",
  "list_sheets",
  "get_bible",
  "get_art_direction",
  "list_references",
  "list_artifacts",
  "list_voices",
  "list_productions",
  "list_series",
  "get_production_metadata",
  "get_story",
  "get_season",
  "list_episodes",
  "list_chapters",
  "get_chapter",
  "list_scenes",
  "get_scene",
  "get_scene_script",
  "get_scene_animatic",
  "prepare_take_score",
  "get_returned_take_review",
  "get_scene_sound",
  "get_script_against_chapter",
  "get_scene_shots",
  "get_scene_stage",
  "get_place_plan",
  "get_scene_boards",
  "list_takes",
  "list_frame_runs",
  "list_performances",
  "list_voice_samples",
  "list_generation_routes",
  "list_bench_sessions",
  "get_bench_session",
  "get_audio_cut",
  "list_editor_requests",
  "get_timeline",
  "review_cut_repeats",
  "get_spine",
  "get_routing",
  "list_plans",
  "list_jobs",
  "list_build_items",
  "list_exports",
  "get_readiness",
  "get_candidate",
]);
export type ArkeTargetReadTool = z.infer<typeof ArkeTargetReadToolSchema>;

/** Semantic identity of the authority observed by a target read; never a host path. */
export const ArkeReadTargetSchema = z
  .object({
    requirement: ArkeReadRequirementSchema,
    id: ConversationActionSemanticIdSchema,
  })
  .strict();
export type ArkeReadTarget = z.infer<typeof ArkeReadTargetSchema>;

/** Uniform result envelope for bounded target reads. */
export const ArkeTargetReadPageSchema = z
  .object({
    target: ArkeReadTargetSchema,
    observedRevisionOrDigest: z.string().min(1).max(200),
    items: z.array(z.unknown()),
    total: z.number().int().min(0),
    nextCursor: z.string().min(1).max(2_000).nullable(),
    complete: z.boolean(),
  })
  .strict();
export type ArkeTargetReadPage = z.infer<typeof ArkeTargetReadPageSchema>;
