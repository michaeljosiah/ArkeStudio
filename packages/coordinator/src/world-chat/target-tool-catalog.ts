import type { ArkeTargetReadTool } from "@arke-studio/contracts";

export interface TargetReadToolDefinition {
  readonly name: ArkeTargetReadTool;
  readonly description: string;
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
    readonly additionalProperties: false;
  };
}

const PAGE = {
  cursor: { type: "string", description: "Opaque next cursor from the preceding page" },
  limit: { type: "number", description: "Maximum rows (default 8, maximum 20)" },
} as const;
const PRODUCTION = { productionId: { type: "string", description: "Production id" } } as const;
const SCENE = {
  ...PRODUCTION,
  sceneId: { type: "string", description: "Scene id" },
} as const;

function tool(
  name: ArkeTargetReadTool,
  description: string,
  properties: Readonly<Record<string, unknown>>,
  required: readonly string[] = [],
): TargetReadToolDefinition {
  return {
    name,
    description: `${description} Results are revision-fenced and cursor-paged; follow nextCursor until complete is true before preparing a whole-target action.`,
    inputSchema: {
      type: "object",
      properties: { ...properties, ...PAGE },
      ...(required.length > 0 ? { required } : {}),
      additionalProperties: false,
    },
  };
}

/** Target-specific rather than path-shaped: callers can name an authority, never a file. */
export const TARGET_READ_TOOLS: readonly TargetReadToolDefinition[] = [
  tool("list_versions", "List saved version numbers and content hashes for a Bible, Canon entry, sheet or art direction before choosing a restore. Discovery only: do not cite this receipt in an action; read the current target separately and cite that complete read. The restore card shows and fences the selected historical content.", { target: { oneOf: [
    { type: "object", properties: { kind: { const: "bible" } }, required: ["kind"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "art-direction" } }, required: ["kind"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "canon" }, id: { type: "string" } }, required: ["kind", "id"], additionalProperties: false },
    { type: "object", properties: { kind: { const: "sheet" }, sheetType: { enum: ["character", "location", "faction"] }, id: { type: "string" } }, required: ["kind", "sheetType", "id"], additionalProperties: false },
  ] } }, ["target"]),
  tool("get_candidate", "Read an exact retained proposition and its groups from this conversation, including authored draft, metadata, evidence and status. Join the ordered text chunks as JSON. Read every page before revising; this is draft context, not a world-source check or permission to modify accepted propositions.", { candidateId: { type: "string", description: "Candidate id from the conversation registry" }, expectedRevision: { type: "integer", minimum: 1, description: "Revision from the registry" } }, ["candidateId", "expectedRevision"]),
  tool("get_world_metadata", "Read the open world's complete metadata.", {}),
  tool("list_world_index", "List every targetable world, Canon, sheet, production and Series identity.", {}),
  tool("list_canon", "Read complete Canon entries in stable id order. An entry too large for one page uses ordered record-chunk rows: join their text by recordKey and part, then parse JSON.", {}),
  tool("list_sheets", "Read complete character, location and faction sheets in stable id order. A sheet too large for one page uses ordered record-chunk rows: join their text by recordKey and part, then parse JSON.", {}),
  tool("get_bible", "Read the complete Bible in bounded text chunks.", {}),
  tool("get_art_direction", "Read the complete resolved art direction.", {}),
  tool("list_references", "Read complete reference kits, tiles, looks, compilations, props and named states. propId reads only that prop for prop-reference. sheetId reads only that character's or location's kit, its takes, reviews, previews and staged pictures, with a copyable view_image source (viewImage) on each picture: enough for an action on that kit alone, such as a look or a location view, without the whole library. Give detail brief with it: a kit of hundreds of takes then reads in a few pages. Large records use ordered record-chunk rows: join their text by recordKey and part, then parse JSON. Follow every cursor.", {
    propId: { type: "string", description: "Optional exact prop identity; omit for the full reference inventory." },
    sheetId: { type: "string", description: "Optional character or location sheet id: reads only that sheet's kit. Omit for the full reference inventory." },
    detail: { type: "string", enum: ["brief"], description: "brief gives each take only its id, kind, picture (viewImage) and when it was made, and whose it is beyond one kit, naming what it leaves out (its prompt, request and the rest), with up to 100 rows a page; it is fenced exactly as the whole read, so any kit card may cite it." },
  }),
  tool("list_artifacts", "Read complete artifact sidecars. For assemble, give productionId and the exact ordered sceneIds to read only linked sound sources. For prop-reference, give only artifactId. Omit all three for the full inventory. Join record-chunk text by recordKey and part, then parse JSON. Follow every cursor.", {
    ...PRODUCTION,
    sceneIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 40, description: "Ordered scenes in the assemble request." },
    artifactId: { type: "string", description: "Exact image for prop-reference." },
  }),
  tool("list_voices", "Read selectable voice catalogue targets, cloned voices and every sheet voice assignment. Choose the exact provider/model/voiceId from a catalogue row for Bench speech.", {}),
  tool("list_productions", "Read every production identity and metadata record.", {}),
  tool("list_series", "Read complete Series records.", {}),
  tool("get_production_metadata", "Read one production's complete metadata, and a music production's album: its tracks by id, their lyrics and its cover.", PRODUCTION, ["productionId"]),
  tool("get_story", "Read one production's story overview, prose style, and treatment in bounded chunks. The overview section excludes the treatment and supports chapter proposals; other story actions require the full read.", { ...PRODUCTION, section: { type: "string", enum: ["overview"], description: "Overview and prose style only. Omit for the full story." } }, ["productionId"]),
  tool("get_season", "Read one production's complete season, including every arc.", PRODUCTION, ["productionId"]),
  tool("list_episodes", "Read every episode and scene membership in explicit order.", PRODUCTION, ["productionId"]),
  tool("list_chapters", "Read every chapter summary in explicit order. Use section plan for chapter authoring and ordering: every authored field and prose hash, excluding derived audiobook, voice and continuity progress. Other actions require the full inventory.", { ...PRODUCTION, section: { type: "string", enum: ["plan"], description: "Authored chapter inventory only. Omit to include derived records." } }, ["productionId"]),
  tool(
    "get_chapter",
    "Read one chapter's complete prose in bounded chunks.",
    { ...PRODUCTION, chapterId: { type: "string", description: "Chapter id or file stem; with section audio-studio, an audio drama's episode as episode-NNN" }, section: { type: "string", enum: ["plan", "ending", "beats", "audio-studio", "audiobook"], description: "Optional audio-studio arrangement with exact sample clock, base, source pins and pending/decided proposals; plan only, the last three paragraphs (at most 6000 characters), the beats named when its audiobook was grouped by beats, or audiobook: where each block's current take goes quiet and breathy (a whisper or hush, measured from the audio: at least 3 s, 5 dB under the chapter's usual level, under half voiced) with the words read there, and every block whose direction mentions a whisper or hush. Words are placed by time unless estimated is false. Compare each stretch with the prose and the direction: one past a marker's words, or where nothing calls for a hush, is a whisper that ran on. Omit for the full chapter." } },
    ["productionId", "chapterId"],
  ),
  tool("list_scenes", "Read the complete scene identity and summary index; use get_scene for each full record.", PRODUCTION, ["productionId"]),
  tool("get_scene", "Read one complete scene record. Check all pages before adding shots. Explain what each new view adds or why existing coverage suffices. Preserve holds, off-screen speech, continuity locks and readings. For insert-shot, copy each covered block’s citation once into shot.covers. Reuse that citation for a reaction, even with repeated words. Ask about ambiguous links.", SCENE, ["productionId", "sceneId"]),
  tool("get_scene_script", "Read one scene's whole ordered script block list.", SCENE, ["productionId", "sceneId"]),
  tool("get_scene_animatic", "Read one film scene’s saved edit, animatic approval, first footage issue, final review, repairs and suggested Take Score groups. Before ordering, check take-reference rows for off-screen names, room pictures and cast looks, even before layout. These and continuity reminders are advisory. Check the opening against the previous shot in Take Score timing or mark an intentional jump. Temporary sound holds delivery of the affected frames. Cut frames start at zero and exclude endFrame. This read does not inspect files, price or authorize generation. It cannot replace get_scene or get_timeline.", SCENE, ["productionId", "sceneId"]),
  tool("prepare_take_score", "Build a local Take Score and estimate for an approved scene. Use lastApproval and the ordered clipIds from get_scene_animatic. No upload, live quote, authorization or order. The director reviews the exact group and price in Takes.", {
    ...SCENE, approvalId: { type: "string" }, clipIds: { type: "array", items: { type: "string" } },
    resolution: { type: "integer", enum: [480, 720, 1080] },
    sound: { type: "string", enum: ["mute-return-keep-master", "checked-return-or-master", "local-master"] },
    retakeFor: { type: "string", description: "Only for a requested retake of a reviewed return" },
  }, ["productionId", "sceneId", "approvalId", "clipIds", "resolution"]),
  tool("get_returned_take_review", "Inspect a returned Topview take from list_takes against its approved request. Report measured frames, picture and sound issues before the director chooses footage. Never selects or orders a take.", {
    ...SCENE, shotId: { type: "string" }, takeId: { type: "string" },
  }, ["productionId", "sceneId", "shotId", "takeId"]),
  tool("get_scene_sound", "Read one scene's Sound board, before spotting it (read the sound-spotting skill): its stretch of the cut shot by shot, each with where it falls in the scene (atSec, endSec) and the take it plays, from take.fromSec to take.toSec of that take's own clock; its spoken lines in order, each with its spot where one times it; and its cues (a set-score spot each). A cue is kept in its take's seconds: take_strip, sample_video and transcribe_audio on that take give them. onCut false means the scene has no stretch of the cut to spot.", SCENE, ["productionId", "sceneId"]),
  tool("get_script_against_chapter", "Hold one scene's script to the chapter it was adapted from, before re-adapting it (read the screen-dialogue skill). A scene does not record its chapter: name it in chapter, by the book's productionId and its chapterId (list_chapters). Returns counts of the chapter's quoted lines found word for word, changed (most of it there) and missing in the script's blocks, action and dialogue alike; then each changed or missing line in the chapter's order, with its paragraph (numbered from 1) cut short, the block a changed line is in, and for a missing line the blocks of the book lines found either side of where it goes (after, before; null at the script's start or end); then each sentence of narration that reports talk (asked whether, told her about, talked about, said that), which nobody says on screen unless the script speaks it. Found lines are counted, not listed. Matching is loose: case, punctuation, curly quotes and dashes are ignored, and a line of six words or more is changed when about 70% of its four-word runs are in the script. A script card still needs get_scene_script or get_scene.", {
    ...SCENE,
    chapter: { type: "object", description: "The chapter the scene was adapted from", properties: {
      productionId: { type: "string", description: "The production the chapter is in (the book's)" },
      chapterId: { type: "string", description: "Chapter id or file stem" },
    }, required: ["productionId", "chapterId"], additionalProperties: false },
  }, ["productionId", "sceneId", "chapter"]),
  tool("get_scene_shots", "Read every shot in one scene in canonical order.", SCENE, ["productionId", "sceneId"]),
  tool("get_scene_stage", "Read scene blocking and all shot staging in one scene.", SCENE, ["productionId", "sceneId"]),
  tool("get_place_plan", "Read a location's shared set and its numbered camera positions before adding, moving, renaming or removing a position. A camera stands at p and aims at l in world metres (+Y up), with focalMm in millimetres. Use n as the permanent position identifier. An optional sceneId supplies that scene's cast marks or the shared set that can seed the first position. Without a Plan, the sheet-only read lists scenes that can supply the first set.", { ...SCENE, sheetId: { type: "string", description: "Location sheet id in this production's scope" } }, ["productionId", "sheetId"]),
  tool("get_scene_boards", "Read one scene's boards: the authored controls (hand splits, merges, targetSec), packed (each board's shots, seconds and why it starts, for the production's video route and its cap), the compiled board and the storyboard.", SCENE, ["productionId", "sceneId"]),
  tool("list_takes", "Read every take, review, selection and available media measurement, and each clip's checks: what was measured when it landed (words, voices nobody wrote, cuts inside, camera, light), with where to end a take that runs on; each visual take includes copyable view_image imageSources for its poster and recorded start frame. Give sceneId for one scene's takes, their reviews and its shots' choices: enough for a take or a retake, a frame run, a scene dispatch, a Bench take filed, an import, a cleared frame, a take review or a trim on that scene, without the whole production. Give shotId for one shot's takes, their reviews and its chosen take (its selection row): enough for one shot's take, an import, a cleared frame, a trim, a rejection or a still's acceptance. A board compile or export, an interactive export and a cut edit still need the whole read.", {
    ...PRODUCTION,
    sceneId: { type: "string", description: "Only this scene's takes, their reviews and its shots' selections" },
    shotId: { type: "string", description: "Only this shot's takes, reviews and selection" },
    detail: { type: "string", enum: ["brief"], description: "brief leaves out each take's prompt and request (params), which a review, an accept or a trim never needs; it is fenced exactly as the whole read, so a card may cite it. Read without it before a retake." },
  }, ["productionId"]),
  tool("list_generation_routes", "Read enabled image, video, speech, music and sound-effect models, route capabilities, reference and prompt limits, locality and pricing; no account secrets.", {}),
  tool("list_bench_sessions", "List durable Bench sessions. Read a session before reusing its composer or takes.", {}),
  tool("get_bench_session", "Read one complete Bench composer, reference tokens and immutable takes.", { sessionId: { type: "string", description: "Bench session id" } }, ["sessionId"]),
  tool("list_frame_runs", "Read every durable frame run and step, including runId, stepIndex, retry lineage and folded job status. Provider inputs are excluded.", PRODUCTION, ["productionId"]),
  tool("list_performances", "Read performances, review history and selections for one production.", PRODUCTION, ["productionId"]),
  tool("list_voice_samples", "Read designated character samples with their hashes and rights, and saved designed voices with their original briefs and voice_pitch source identities.", {}),
  tool("get_audio_cut", "Read every legacy audio-cut placement; use get_timeline for editable timeline audio tracks.", PRODUCTION, ["productionId"]),
  tool("list_editor_requests", "Read pending editor requests and their retained decision history.", PRODUCTION, ["productionId"]),
  tool("review_cut_repeats", "Check every placed picture clip for repeat sources, replayed source ranges, split takes, cut-ins returning to a take, and visually similar middle frames. Read the saved revision from get_timeline. Follow each page then nextBlock until null, at the same revision and pictureFingerprint. A missing middle frame means visual coverage is incomplete. Distances are candidates, not a judgment of intent. No images are sent.", { ...PRODUCTION,
    revision: { type: "integer", minimum: 0 }, block: { type: "integer", minimum: 0, description: "Comparison block, starting at 0" },
    pictureFingerprint: { type: "string", description: "Required after block 0: the pictureFingerprint in its summary." } }, ["productionId", "revision"]),
  tool("get_timeline", "Read every timeline track, clip, cue, library item, mix value and available take. Clips cut from a story shot, or from one shot's take, carry their scene, the character sheets in the shot and the shot's place (its location sheet). A board's take placed whole carries its scene and each of its shots in order with its cast, its place and the timeline frames it plays (startFrame, endFrame), where the board's segments cut it: lay each place's room from those frames. A cut-checks row, when the cut has one, is what was read of the cut as it stands: each line under its own shot's picture, a room tone with no gap and no stretch used twice, no two shots in a row from one camera position, and every join between two made clips looked at and holding, by the verdicts filed for it (production-join-verdicts); each item to fix names its clips. Give section cut for the cut alone (state, tracks, clips, cues, effects, transitions, joins and checks), without the library, the story's shots, the takes and the shelf it can place from (read those with list_scenes, list_takes and list_artifacts); it is fenced as the whole read, so a card may cite it.", { ...PRODUCTION,
    section: { type: "string", enum: ["cut"], description: "cut: only what is on the timeline, fenced as the whole read" } }, ["productionId"]),
  tool("get_readiness", "Read the derived scene and production checklist before proposing next steps. Readiness comes from current records, never reply prose.", PRODUCTION, ["productionId"]),
  tool("get_spine", "Read the complete production spine: track, markers and anchors. Its spine-song row gives the song's length, its tempo where it keeps one, and its sections: marked ones are the section markers; until one is marked, the starts the Studio proposes from where the song's level changes. Proposed starts are boundaries without names and are not on the spine.", PRODUCTION, ["productionId"]),
  tool("get_routing", "Read the complete interactive routing graph.", PRODUCTION, ["productionId"]),
  tool("list_plans", "Read complete durable dispatch plans and their current folded state, including cancellation and human gates.", PRODUCTION, ["productionId"]),
  tool("list_jobs", "Read every safe job record for this world, optionally narrowed to a production. Frame jobs include frameRun.runId and zero-based frameRun.stepIndex for pause, resume, cancel and retry actions. A failed or cancelled job its provider accepted includes the prompt it sent.", { ...PRODUCTION }),
  tool("list_build_items", "Read the founding items in this world, including unfinished item keys and their current state.", {}),
  tool("list_exports", "Read every currently targetable export for this world, optionally narrowed to a production.", { ...PRODUCTION }),
];

export const TARGET_READ_TOOL_NAMES = TARGET_READ_TOOLS.map((entry) => entry.name);

const TARGET_READ_TOOL_SET: ReadonlySet<string> = new Set(TARGET_READ_TOOL_NAMES);

export function isTargetReadTool(value: string): value is ArkeTargetReadTool {
  return TARGET_READ_TOOL_SET.has(value);
}
