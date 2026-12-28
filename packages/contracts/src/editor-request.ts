import { z } from "zod";
import { TransitionProposalFamilySchema } from "./editor-transition-proposal.js";
import { PictureProposalFamilySchema } from "./editor-picture-proposal.js";
import { ConversationActionIdSchema, ConversationIdSchema, SceneIdSchema, ShotIdSchema, SlugSchema, TakeIdSchema } from "./ids.js";
import { EDITOR_REQUEST_BOUNDS, EditorRequestIdSchema } from "./editor-request-vocabulary.js";
import { PICTURE_MOTION_KINDS } from "./editor-picture-motion.js";
import { CLIP_SPEED_MAX, CLIP_SPEED_MIN } from "./editor-clip-speed.js";
import { PICTURE_REFRAME_MAX, pictureReframeAnchor } from "./editor-picture-reframe.js";
import { LETTERBOX_MAX, LETTERBOX_MIN, letterboxPercent, type TimelineLetterbox } from "./editor-letterbox.js";
import type { TimelinePictureLook } from "./editor-picture-look.js";
import type { SoundRide } from "./editor-sound-ride.js";
import { EFFECT_PROPOSAL_BOUNDS, EffectProposalFamilySchema, EffectArrangementScopeSchema, EffectVersionRefSchema } from "./editor-effect-proposal.js";
import { describeEditorTextChange, editorTextChanges, TEXT_REQUEST_GUIDE, type EditorTextChange } from "./editor-text-card.js";
import { isLayRoomCommand } from "./editor-room.js";
import { describeRoomShortfall, roomShortfall } from "./editor-room-beds.js";
export { EDITOR_REQUEST_BOUNDS, EditorRequestIdSchema, type EditorRequestId } from "./editor-request-vocabulary.js";
import {
  PICTURE_TRACK_ID,
  TimelineClipIdSchema,
  TimelineCommandSchema,
  TimelineOperationRefused,
  TimelineSourceFingerprintSchema,
  TimelineTrackIdSchema,
  applyTimelineCommands,
  compileTrustedTimelineSteps,
  finishTrustedTimelineSteps,
  orderedTrackClips,
  type ProductionTimeline,
  type SourceLengthFrames,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineCommand,
  type TimelineSelectionChange,
  type TimelineState,
  type TimelineTrackProps,
} from "./timeline.js";

/**
 * Arke's editor requests (SPEC-039 §1.7, issue 684).
 *
 * A request is the one way the model reaches the timeline: exact typed commands against an exact
 * base, staged as a durable pending record, landed or discarded only by a person's visible
 * Accept or Reject. Conversational prose never creates, applies or rejects one — the model's
 * result carries the request in a typed field, the coordinator validates it against the live
 * base before it is written, and a card renders it in the person's terms.
 *
 * Operational records, not SPEC-004 proposals (R-35): they live beside the timeline they are
 * about, in one strict JSON file per production, and never appear in global Approvals.
 */

export const EditorRequestStatusSchema = z.enum(["pending", "accepted", "rejected", "stale"]);
export type EditorRequestStatus = z.infer<typeof EditorRequestStatusSchema>;

/**
 * Arke's scene edits (SPEC-036 R-38).
 *
 * The model describes the edit in a typed field and the coordinator prepares a permission card
 * against the exact scene version the model saw. Approval lands it through the same version-fenced
 * `edit-scene` write the header uses. Only in a scene thread, only that scene.
 */
export const SCENE_EDIT_BOUNDS = {
  /** Edits one turn may carry; a rename is one, and nothing else is offered yet. */
  perTurn: 1,
  title: 200,
} as const;

export const ModelSceneEditSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("rename"),
      /** The name as it should read in the header. Whitespace is not a name. */
      title: z.string().trim().min(1).max(SCENE_EDIT_BOUNDS.title),
    })
    .strict(),
]);
export type ModelSceneEdit = z.infer<typeof ModelSceneEditSchema>;

// This is deliberately an allowlist. A new direct editor command must not silently become a
// generic model tool or an Accept action, especially protection release (SPEC-053 R-26, R-36).
const GENERIC_EDITOR_COMMANDS = [
  "set-performance-source", "move-adjacent", "move-to-order", "move-to-frame", "trim", "split",
  "duplicate", "delete", "ripple-delete", "switch-take", "place", "set-clip-gain", "set-clip-audio",
  "set-clip-role", "set-track", "add-track", "remove-track", "add-to-library", "remove-from-library",
  "set-mix", "add-subtitle-track", "add-cue", "edit-cue", "delete-cue", "import-cues", "set-subtitle-style",
  // How a still moves and how a picture fades at an open edge sit beside gain: they change one
  // clip's own playback, hold no protection, and Undo takes them back.
  "picture-motion", "picture-fade",
  // A sound clip's fades are the same kind of change (SPEC-038 R-44): one clip's own playback.
  "sound-fade",
  // So are its gate and its level set to a loudness (SPEC-038 R-60). Both are measured from the
  // clip's sound when the request is prepared, so the card shows what will be applied.
  "sound-gate", "match-loudness",
  // A room laid from pieces is clips placed on tracks and nothing else (SPEC-038 R-64): its beds
  // are measured when the request is made, and the card lists every piece it lays.
  "lay-room",
  // A track's rides are its level over time (SPEC-038 R-84), set as its level is; a clip's tame is
  // measured as its gate is, when the request is made, and the card says how many dips it keeps.
  "sound-ride", "sound-tame",
  // A video's speed and direction are the same kind of change (SPEC-037 R-38): one clip's own
  // playback, no protection, and Undo takes them back.
  "set-clip-speed", "set-clip-reverse",
  // A sound file's loop is that sound's own playback too (SPEC-038 R-106), and Undo takes it back.
  "set-clip-loop",
  // So are a picture's reframe and mirror (SPEC-038 R-71): one clip's own picture, nothing
  // protected, Undo takes them back. The letterbox and look apply to the whole film.
  "set-clip-reframe", "set-clip-mirror", "set-letterbox", "set-picture-look",
  // A title's words and look sit beside them (SPEC-065 R-35): one text clip's own picture, no
  // protection of their own, and Undo takes them back. Staging asks the painter as Accept does.
  "text-set",
  // A ripple moves the film after a frame on every track (design turn 293d): an assembly that
  // puts a scene between two others sends one to make its room. It moves effects too, so a card
  // whose ripple would reach one is refused below, as any generic change to an effect track is.
  "ripple",
] as const;
type GenericEditorCommandKind = (typeof GENERIC_EDITOR_COMMANDS)[number];
const genericEditorCommandKinds = new Set<string>(GENERIC_EDITOR_COMMANDS);
type PreviewableCommandOption = Extract<(typeof TimelineCommandSchema.options)[number], { shape: { kind: z.ZodLiteral<GenericEditorCommandKind> } }>;
const EditorRequestCommandSchema = z.discriminatedUnion("kind", TimelineCommandSchema.options.filter(
  (option): option is PreviewableCommandOption => genericEditorCommandKinds.has(option.shape.kind.value),
) as [PreviewableCommandOption, ...PreviewableCommandOption[]]);

/** SPEC-051 R-33: both prompt paths name the actual vocabulary, including explicit exclusions. */
export const TIMELINE_EDITOR_COMMAND_GUIDE = EditorRequestCommandSchema.options.map(option => {
  const kind = option.shape.kind.value;
  return `${kind} (${Object.keys(option.shape).filter(field => field !== "kind").join(", ")})`;
}).join(" | ") + ` | picture-motion's motion is {kind: ${PICTURE_MOTION_KINDS.join(" | ")}, amount: 0.01 to 0.5, where 0.08 ends a push 8% closer} or null to remove; only a still image moves | picture-fade's inFrames and outFrames fade from and to black at an edge with no crossfade; 0 removes | sound-fade's inFrames and outFrames fade a clip on an audio track up from silence and back down, in frames from its own edges; 0 removes; power true draws both fades as even-power curves, the shape for two sounds that cross under one another, and false draws them straight again; a video's own sound has neither fade nor gate until its audio is detached | set-track's temporary true keeps an audio track in rehearsal and review copies and holds delivery where it plays. Use false to clear that mark only when the director requests it | set-track's levelDb is added to the gain of every clip on an audio track, -60 to 12, so a room laid from many pieces comes down with one number; its ducks false holds that track's level under speech, where Music and Ambience are otherwise lowered, which is for a room's tone and the music a place plays, and true lowers it again | sound-gate's on true keeps a take's or a file's sound where it stands over its own floor, its voice and its clear hits, and plays the rest 15 dB down, so one laid room can run under takes that each made a room of their own; leave gate out, it is measured from the clip's sound when the request is made; on false removes it | match-loudness's lufs, -50 to -5, sets a clip's gain so the stretch it plays measures that loudness in the film's mix, its track's level counted: about -20 for a spoken line, 8 to 10 under that for music a place plays, lower for a room's tone; it is measured when the request is made, the card shows the gain, and a sound too quiet to measure or a gain past -60 to +12 is refused with the figure; give clipId for one clip, or trackId instead to bring every clip on that track to the one figure in one command, where a clip too short or too quiet to measure and a reviewed performance are left as they are; leave gains out, each clip's is measured when the request is made and the card lists them | lay-room lays one room under a scene from pieces of several beds, so nothing in it comes round again: sources name the beds, sound artifacts of this world, each with a label and, where only part of a file is the room, inSec and outSec; trackIds is two tracks for one layer or four for a second layer 4 dB under the first, new ids make Ambience tracks that hold under speech and existing audio tracks are used as they are, so later rooms go on the same tracks; pieces are 4.5 to 8.5 s, never one twice while another is unused, and each crosses into the next over 1.2 s at even power; lufs, -50 to -5, is the room as a whole, about -33 under dialogue; clipId names the pieces clipId-1, clipId-2 and on; leave measuredLufs and seed out, the beds are measured when the request is made, and each source's tame with them; the room's tame true pulls each bed's own loud events down to 4 dB over the bed's median as it measures them; give it a tenth more seconds of bed than the room is long for each layer, and set sound-fade on its first or last piece for a hard edge; a place that comes back is one lay-room a stretch from the same beds, each cut from what the rooms before left | sound-ride's ride is {startFrame, durationFrames, db, inFrames, outFrames}: the whole track plays db louder, -60 to 12 to a tenth, below 0 a dip, from startFrame for durationFrames, rising over its first inFrames and falling back over its last outFrames, each at least a frame and the two inside its length, in a straight line of decibels; rideId (rd_ and a name) is the ride's own, the same id again replaces it, and ride null takes it away; rides on one track add, so a dip can sit inside a rise; it is for music a place plays coming up under a shot that shows the place, about 6 to 10 dB over half a second each way, and for a dip of 3 to 5 dB under a line its words would cover; it moves every clip on the track, and speech-first ducking still applies | sound-tame's on true pulls a take's or a file's own loud events down to 4 dB over its median, a quarter second either side as well, so a room keeps its texture and loses a clunk or a clatter that belongs to nothing in the picture; leave tame out, it is measured from the clip's sound when the request is made; on false removes it | set-clip-speed's speed is ${CLIP_SPEED_MIN} to ${CLIP_SPEED_MAX} in hundredths, where 0.5 is half speed and 1 is the clip's own; the clip keeps the same stretch of source and its start, so it gets longer or shorter, and stops at the next clip; only a video on a Picture track | set-clip-reverse's reverse true plays the same frames last first, so the clip ends on the frame it began on | set-clip-loop's loop true repeats a sound file while its clip runs | a clip at another speed or backwards plays no sound of its own; its sourceInFrames and durationFrames count frames at its speed | set-clip-reframe's reframe is {zoom: 1 to ${PICTURE_REFRAME_MAX} in hundredths, how many times closer the picture is held, x: 0 to 1, y: 0 to 1}, the window kept x and y of the way across the picture as it was shot: x 0 keeps the left edge and 1 the right, y 0 the top and 1 the bottom, 0.5 centres; {zoom: 1.33, x: 1, y: 0} enlarges a third from the top right; null or zoom 1 shows the whole picture again; it frames out a fault at an edge or tightens a shot to match its neighbours, on any picture clip but text | set-clip-mirror's mirror true turns the picture over left to right, after its reframe, to keep screen direction or an eyeline; never on a shot with writing in it; false turns it back | set-picture-look replaces the whole film look: grade "film", grain "light" or "medium", or both; look:null clears it | set-letterbox's letterbox is {height: ${LETTERBOX_MIN} to ${LETTERBOX_MAX}}, each black bar's share of the frame's height, drawn at the top and bottom of every picture of the whole film, over any reframe and under the subtitles: 0.0556 is 40 lines of 720 and 60 of 1080; null takes the bars away | ${TEXT_REQUEST_GUIDE} | ripple moves all from atFrame on, every track, by deltaFrames; negative cuts the frames before atFrame out | detach-audio is excluded from editorRequests; the direct editor resolves live selected media before detaching | procedural effects and protection require their dedicated reviewed-version flow; generic editorRequests cannot change effect tracks`;
/** The shared result shape stays compact; the turn's action guide supplies command fields. */
export const TIMELINE_EDITOR_COMMAND_NAMES = EditorRequestCommandSchema.options.map(option => option.shape.kind.value).join(" | ");

/** What the model returns: a summary in the person's terms and the exact commands (R-27, R-34). */
export const ModelEditorRequestSchema = z
  .object({
    summary: z.string().min(1).max(EDITOR_REQUEST_BOUNDS.summary),
    commands: z.array(EditorRequestCommandSchema).min(1).max(EDITOR_REQUEST_BOUNDS.commands),
  })
  .strict();
export type ModelEditorRequest = z.infer<typeof ModelEditorRequestSchema>;
/** What a request's parse accepts before its defaults: the input half of a schema typed by name. */
export type ModelEditorRequestInput = z.input<typeof ModelEditorRequestSchema>;

/** Checked again at acceptance: a persisted generic card cannot inherit later effect authority. */
export function genericEditorRequestRefusal(base: ProductionTimeline, commands: readonly TimelineCommand[]): string | null {
  for (const command of commands) {
    if (command.kind === "choose-animatic-picture" ||
      (command.kind === "place" && command.clip.source.kind === "shot" && command.clip.source.animaticBlockoutId)) {
      return "Choose the drawing or blockout in the Cut’s Animatic inspector.";
    }
    if (!genericEditorCommandKinds.has(command.kind)) return "Effects require Review in timeline and Apply reviewed version; generic Accept cannot apply effects or release protection.";
    if (command.kind === "place" && (command.clip.visual || command.clip.visualOriginId)) return "Picture appearance requires Review in timeline and Apply reviewed version. Place the clip first, then propose its appearance.";
    if (command.kind === "add-track" && command.trackKind === "effect") return "Effect tracks require the effects arrangement review flow.";
    // A ripple reaches an effect it moves, and one whose beat corrections it moves with the sound after the frame.
    const reach = command.kind === "ripple" ? Math.min(command.atFrame, command.atFrame + command.deltaFrames) : 0;
    if (command.kind === "ripple" && base.tracks.some(track => (track.effects ?? []).some(effect => (command.deltaFrames > 0
      ? effect.startFrame >= command.atFrame : effect.startFrame + effect.durationFrames > reach)
      || effect.cueOverrides.some(cue => cue.frame + cue.durationFrames > reach)))) {
      return "Effect tracks require the effects arrangement review flow.";
    }
    if ("trackId" in command && base.tracks.some(track => track.id === command.trackId && track.kind === "effect")) {
      return "Effect tracks require the effects arrangement review flow.";
    }
  }
  return null;
}

/** The durable record (R-28). Model output cannot touch it after creation; only a decision moves its status. */
export const EditorRequestSchema = z
  .object({
    id: EditorRequestIdSchema,
    productionId: SlugSchema,
    conversationId: ConversationIdSchema,
    /** Conversation permission action that prepared this record; absent on older records. */
    actionId: ConversationActionIdSchema.optional(),
    /** The revision the commands were prepared against; null when they would materialise the first assembly. */
    baseRevision: z.number().int().min(0).nullable(),
    sourceFingerprint: TimelineSourceFingerprintSchema,
    commands: z.array(EditorRequestCommandSchema).min(1).max(EDITOR_REQUEST_BOUNDS.commands),
    summary: z.string().min(1).max(EDITOR_REQUEST_BOUNDS.summary),
    createdAt: z.string().min(1),
    status: EditorRequestStatusSchema,
    decidedAt: z.string().min(1).optional(),
    /** The revision Accept produced (R-30); that revision's history entry carries this id. */
    resultRevision: z.number().int().min(1).optional(),
    /** Why the request went stale, in the coordinator's words (R-32). */
    reason: z.string().max(300).optional(),
    /** When the accepted revision was undone (R-36); cleared again by Redo. The status stays accepted. */
    undoneAt: z.string().min(1).optional(),
  })
  .strict();
export type EditorRequest = z.infer<typeof EditorRequestSchema>;

/** `productions/<id>/editor-requests.json`. */
const EditorRequestFileV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    requests: z.array(EditorRequestSchema).max(EDITOR_REQUEST_BOUNDS.kept),
  })
  .strict();
export const EditorRequestFileSchema = z.union([EditorRequestFileV1Schema, z.object({ schemaVersion: z.literal(2),
  requests: z.array(EditorRequestSchema).max(EDITOR_REQUEST_BOUNDS.kept), effectFamilies: z.array(EffectProposalFamilySchema).max(EDITOR_REQUEST_BOUNDS.kept),
  transitionFamilies: z.array(TransitionProposalFamilySchema).max(200).optional(),
  pictureFamilies: z.array(PictureProposalFamilySchema).max(200).optional(),
}).strict().superRefine((file, ctx) => {
  if (file.requests.length + file.effectFamilies.reduce((sum, family) => sum + family.versions.length, 0) + [...(file.transitionFamilies ?? []), ...(file.pictureFamilies ?? [])].reduce((sum, family) => sum + family.versions.length, 0) > EFFECT_PROPOSAL_BOUNDS.kept)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "legacy requests and effect versions exceed the combined 200-record limit" });
  const ids = [...file.requests.map(request => request.id), ...file.effectFamilies.map(family => family.id), ...[...(file.transitionFamilies ?? []), ...(file.pictureFamilies ?? [])].map(family => family.id)];
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "request and effect family IDs must be unique" });
})]);
export type EditorRequestFile = z.infer<typeof EditorRequestFileSchema>;

/** What the person has selected while they talk to Arke (R-26): the subject of "this". */
export const CHAPTER_DRAFT_INTENT_SCHEMA_VERSION = 102;
export const WorldChatSubjectSchema = z.discriminatedUnion("kind", [
  /** Explicit human request scope, separate from prose and model payloads (SPEC-053 R-28). */
  z.object({ kind: z.literal("effect-arrangement"), scope: EffectArrangementScopeSchema,
    reviewed: EffectVersionRefSchema.optional(), selectedEffectId: TimelineClipIdSchema.optional() }).strict(),
  z.object({ kind: z.literal("chapter"), chapterId: SlugSchema, intent: z.literal("draft").optional() }).strict(),
  z.object({ kind: z.literal("timeline-clip"), clipId: TimelineClipIdSchema }).strict(),
  z.object({ kind: z.literal("timeline-track"), trackId: TimelineTrackIdSchema }).strict(),
  z.object({ kind: z.literal("scene"), sceneId: SceneIdSchema }).strict(),
  z.object({ kind: z.literal("shot"), sceneId: SceneIdSchema, shotId: ShotIdSchema }).strict(),
  z.object({ kind: z.literal("board"), sceneId: SceneIdSchema, memberShotIds: z.array(ShotIdSchema).min(1) }).strict(),
  z
    .object({
      kind: z.literal("edge"),
      sceneId: SceneIdSchema,
      fromShotId: ShotIdSchema.nullable(),
      toShotId: ShotIdSchema.nullable(),
    })
    .strict(),
  z.object({ kind: z.literal("take"), takeId: TakeIdSchema }).strict(),
  /**
   * A passage selected in a chapter (turn 128): the chapter, the paragraph counted from one by
   * blank lines, and the words. The structured twin of the dock's subject prefix, carried so a
   * revision the model returns can be held against what was actually selected rather than
   * against its own retelling of it.
   */
  z
    .object({
      kind: z.literal("passage"),
      chapterId: SlugSchema,
      paragraph: z.number().int().min(1).optional(),
      text: z.string().min(1).max(1_200),
      /**
       * The page's own rewrite (SPEC-056 R-24): the answer is a revision of these words, drawn in
       * the page. Without it a model may answer a Tighten with wording in the reply and stage
       * nothing, and a page that sent the ask quietly then has nothing to show (issue 1827).
       */
      intent: z.literal("revise").optional(),
    })
    .strict(),
]);
export type WorldChatSubject = z.infer<typeof WorldChatSubjectSchema>;

// ---------------------------------------------------------------------------
// Ghosts and cards (R-33, R-34)
// ---------------------------------------------------------------------------

/** What a request does, counted from the history entry it would write. */
export interface EditorRequestDigest {
  moved: string[];
  added: string[];
  removed: string[];
  changed: string[];
  /** Take switches, which land through the review path rather than as clip changes. */
  takes: string[];
  tracks: string[];
  cues: number;
  mix: boolean;
  /** Whether it sets, changes or clears the film's letterbox (SPEC-038 R-74). */
  letterbox: boolean;
  /** The frames the request touches, over every clip before and after. */
  range: { startFrame: number; endFrame: number } | null;
  storyOrderChanges: boolean;
  /** Exact net effects shown on the permission card; no command-specific preview list is maintained. */
  effects: Array<{ label: string; detail?: string }>;
  /** Each text clip the request adds, removes or changes, in the person's terms (SPEC-065 R-36). */
  text: EditorTextChange[];
  /** Each room it lays that will repeat, with the bed it needs and the bed it has unheard (SPEC-038 R-92). */
  rooms: string[];
}

export type EditorRequestPreview =
  | { ok: true; timeline: ProductionTimeline; digest: EditorRequestDigest }
  | { ok: false; reason: string };

function clipLabel(clip: TimelineClip): string {
  const source = clip.source;
  return source.kind === "shot" ? source.shotId : source.kind === "take" ? source.takeId : source.label;
}

/**
 * What a card says of a track whose level or hold under speech changes (SPEC-038 R-56). A track's
 * level moves every clip on it, so "changes tr_room" alone would have a person accept forty
 * pieces 6 dB down without being told.
 */
function trackSoundChange(before: TimelineTrackProps, after: TimelineTrackProps, frameRate: number): string {
  // A ride moves every clip on the track over its stretch, so each one set or taken away is said in figures (SPEC-038 R-84).
  const rides = (props: TimelineTrackProps) => new Map((props.rides ?? []).map((ride) => [ride.id, ride]));
  const was = rides(before), now = rides(after), at = (frames: number) => `${(frames / frameRate).toFixed(2)}s`;
  const ride = (value: SoundRide) => `${value.db > 0 ? "+" : ""}${value.db} dB ${at(value.startFrame)}-${at(value.startFrame + value.durationFrames)}, in ${at(value.inFrames)}, out ${at(value.outFrames)}`;
  const said = [
    (before.levelDb ?? 0) === (after.levelDb ?? 0) ? "" : `level ${before.levelDb ?? 0} dB -> ${after.levelDb ?? 0} dB`,
    (before.ducks === false) === (after.ducks === false) ? "" : after.ducks === false ? "holds under speech" : "lowered under speech again",
    before.temporary === after.temporary ? "" : after.temporary ? "temporary for rehearsal" : "no longer temporary",
    ...[...now.values()].filter((value) => { const old = was.get(value.id); return old === undefined || ride(old) !== ride(value); })
      .map((value) => `${was.has(value.id) ? "ride now" : "rides"} ${ride(value)}`),
    ...[...was.values()].filter((value) => !now.has(value.id)).map((value) => `no longer rides ${ride(value)}`),
  ].filter(Boolean);
  return said.length ? ` (${said.join(", ")})` : "";
}

function pictureShotOrder(timeline: ProductionTimeline): string {
  const picture = timeline.tracks.find((track) => track.id === PICTURE_TRACK_ID);
  if (picture === undefined) return "";
  return orderedTrackClips(picture)
    .flatMap((clip) => (clip.source.kind === "shot" ? [clip.source.shotId] : []))
    .join(",");
}

/**
 * Each room a request lays that will repeat, in figures (SPEC-038 R-92). The coordinator cut it
 * first from what the cut did not already play of its beds and picked a seed that lays no piece
 * twice where there was one, and what still comes round is said here rather than found by ear: a
 * place laid from a bed or two of 53 s under four minutes of scene. Read against the cut as the
 * room was measured against it, with the request's earlier commands in it, so a second stretch of
 * a place is held to what the first one plays. A request that cannot be read so says nothing more.
 */
function roomsThatRepeat(base: ProductionTimeline, commands: readonly TimelineClipCommand[], sourceLength: SourceLengthFrames | undefined): string[] {
  const said: string[] = [];
  commands.forEach((command, index) => {
    if (!isLayRoomCommand(command)) return;
    try {
      // Applied as the measuring applied them: a command that changes nothing on its own is the timeline as it was.
      const before = index === 0 ? base : finishTrustedTimelineSteps(base, compileTrustedTimelineSteps(base,
        [{ id: "room", authority: "suggestion", commands: commands.slice(0, index) }], sourceLength === undefined ? {} : { sourceLength })).timeline;
      const shortfall = roomShortfall(before, command, sourceLength);
      if (shortfall !== null) said.push(describeRoomShortfall(shortfall, command.startFrame, base.frameRate));
    } catch {
      // The whole request applied, so its prefix does; and if it ever did not, the card still lists every piece.
    }
  });
  return said;
}

/**
 * Apply a request's commands to a base in memory (R-33): the ghost the timeline may draw, and
 * the digest its card states. Pure, and the coordinator runs the same function before it writes
 * the record, so a request that cannot apply is refused with this reason rather than staged.
 *
 * Take switches are not clip commands and are counted rather than applied here; the review path
 * lands them on Accept exactly as it does for a person's own switch (SPEC-037 R-16).
 */
export function previewEditorRequest(
  base: ProductionTimeline,
  commands: readonly TimelineCommand[],
  options: {
    sourceLength?: Parameters<typeof applyTimelineCommands>[2] extends infer O ? (O extends { sourceLength?: infer S } ? S : never) : never;
    selections?: readonly TimelineSelectionChange[];
  } = {},
): EditorRequestPreview {
  const refusal = genericEditorRequestRefusal(base, commands);
  if (refusal !== null) return { ok: false, reason: refusal };
  const switches = commands.filter((command): command is Extract<TimelineCommand, { kind: "switch-take" }> => command.kind === "switch-take");
  const clipCommands = commands.filter((command): command is TimelineClipCommand => command.kind !== "switch-take");
  let next: ProductionTimeline;
  try {
    next =
      clipCommands.length === 0 && (options.selections?.length ?? 0) === 0
        ? base
        : applyTimelineCommands(base, clipCommands, {
            label: "request",
            ...(options.sourceLength !== undefined ? { sourceLength: options.sourceLength } : {}),
            ...(options.selections !== undefined ? { selections: options.selections } : {}),
          });
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof TimelineOperationRefused ? error.reason : error instanceof Error ? error.message : String(error),
    };
  }
  const digest: EditorRequestDigest = {
    moved: [],
    added: [],
    removed: [],
    changed: [],
    takes: switches.map((command) => `${command.takeId} for ${command.shotId}`),
    tracks: [],
    cues: 0,
    mix: false,
    letterbox: false,
    range: null,
    storyOrderChanges: pictureShotOrder(base) !== pictureShotOrder(next),
    effects: [],
    // Read from the two timelines rather than the history entry, so the conversation card, which
    // holds only the before and after, states the same lines in the same order.
    text: next === base ? [] : editorTextChanges(base, next),
    rooms: roomsThatRepeat(base, clipCommands, options.sourceLength),
  };
  const entry = next === base ? undefined : next.history.undo.at(-1);
  if (entry !== undefined && entry.kind === "change") {
    let start = Number.POSITIVE_INFINITY;
    let end = Number.NEGATIVE_INFINITY;
    for (const change of entry.clips) {
      const { before, after } = change;
      if (before === null && after !== null) digest.added.push(clipLabel(after));
      else if (before !== null && after === null) digest.removed.push(clipLabel(before));
      else if (before !== null && after !== null) {
        if (before.startFrame !== after.startFrame) digest.moved.push(clipLabel(after));
        else digest.changed.push(clipLabel(after));
      }
      const clip = after ?? before!;
      const state = (value: TimelineClip | null) => value === null
        ? "not present"
        : `${change.trackId}, frames ${value.startFrame}-${value.startFrame + value.durationFrames}, source ${value.sourceInFrames}-${value.sourceInFrames + value.durationFrames}${value.gainDb === undefined ? "" : `, ${value.gainDb} dB`}${value.audio === undefined ? "" : `, audio ${value.audio}`}${value.motion === undefined ? "" : `, ${value.motion.kind} ${value.motion.amount}`}${value.fade === undefined ? "" : `, fade in ${value.fade.inFrames ?? 0} out ${value.fade.outFrames ?? 0}`}${value.soundFade === undefined ? "" : `, sound fade in ${value.soundFade.inFrames ?? 0} out ${value.soundFade.outFrames ?? 0}${value.soundFade.power ? " even-power" : ""}`}${value.soundGate === undefined ? "" : `, gate keeps ${value.soundGate.open.length} stretch${value.soundGate.open.length === 1 ? "" : "es"}`}${value.soundTame === undefined ? "" : `, tamed in ${value.soundTame.dips.length} place${value.soundTame.dips.length === 1 ? "" : "s"}`}${value.speed === undefined ? "" : `, speed ${value.speed}x`}${value.reverse ? ", backwards" : ""}${value.loop ? ", loops" : ""}${value.reframe === undefined ? "" : `, reframed ${value.reframe.zoom}x from ${pictureReframeAnchor(value.reframe)}`}${value.mirror ? ", mirrored" : ""}`;
      digest.effects.push({
        label: `${before === null ? "Add" : after === null ? "Remove" : "Change"} ${clipLabel(clip)} (${clip.id})`,
        detail: `${state(before)} -> ${state(after)}`,
      });
      for (const clip of [before, after]) {
        if (clip === null) continue;
        start = Math.min(start, clip.startFrame);
        end = Math.max(end, clip.startFrame + clip.durationFrames);
      }
    }
    if (Number.isFinite(start) && Number.isFinite(end)) digest.range = { startFrame: start, endFrame: end };
    digest.tracks = entry.tracks.map((change) =>
      change.after === null ? `removes ${change.trackId}` : change.before === null ? `adds ${change.trackId}` : `changes ${change.trackId}${trackSoundChange(change.before, change.after, base.frameRate)}`,
    );
    for (const change of entry.tracks) {
      digest.effects.push({
        label: `${change.before === null ? "Add" : change.after === null ? "Remove" : "Change"} track ${change.trackId}`,
        detail: `${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`,
      });
    }
    digest.cues = entry.cues.length;
    for (const change of entry.cues) {
      const cue = change.after ?? change.before!;
      digest.effects.push({
        label: `${change.before === null ? "Add" : change.after === null ? "Remove" : "Change"} subtitle ${cue.id}`,
        detail: `${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`,
      });
    }
    digest.mix = entry.mix !== undefined;
    if (entry.mix !== undefined) {
      digest.effects.push({ label: "Change the production mix", detail: `${JSON.stringify(entry.mix.before)} -> ${JSON.stringify(entry.mix.after)}` });
    }
    // Every frame of the film changes with it, so the card says it in figures, as it says a track's level.
    digest.letterbox = entry.letterbox !== undefined;
    if (entry.pictureLook) {
      const describeLook = (look: TimelinePictureLook | null) => [look?.grade && "film grade", look?.grain && `${look.grain} grain`].filter(Boolean).join(", ") || "none";
      digest.effects.push({ label: "Picture look", detail: `${describeLook(entry.pictureLook.before)} -> ${describeLook(entry.pictureLook.after)}` });
    }
    if (entry.letterbox !== undefined) {
      const bars = (value: TimelineLetterbox | null) => value === null ? "none" : `${letterboxPercent(value)}% bars`;
      digest.effects.push({ label: entry.letterbox.after === null ? "Clear the letterbox" : "Set the letterbox", detail: `${bars(entry.letterbox.before)} -> ${bars(entry.letterbox.after)}` });
    }
    if (entry.library !== undefined) {
      const key = (item: (typeof entry.library.before)[number]) => item.kind === "shot" ? `shot ${item.shotId}` : `artifact ${item.artifactId}`;
      const before = new Set(entry.library.before.map(key));
      const after = new Set(entry.library.after.map(key));
      for (const item of after) if (!before.has(item)) digest.effects.push({ label: `Add ${item} to the Library` });
      for (const item of before) if (!after.has(item)) digest.effects.push({ label: `Remove ${item} from the Library` });
    }
    for (const change of entry.selections) {
      digest.effects.push({
        label: `Switch take for ${change.shotId}`,
        detail: `${change.before?.acceptedTakeId ?? "no selected take"} -> ${change.after?.acceptedTakeId ?? "no selected take"}`,
      });
    }
  }
  if (digest.storyOrderChanges) digest.effects.push({ label: "Change Picture story order", detail: `${pictureShotOrder(base)} -> ${pictureShotOrder(next)}` });
  return { ok: true, timeline: next, digest };
}

const seconds = (frames: number, frameRate: number): string => `${(frames / frameRate).toFixed(1)}s`;

/**
 * The card's lines (R-34): what moves, what goes, what comes, the range, whether story order
 * changes, every text clip it adds, removes or changes, words in full (SPEC-065 R-36), and each
 * room that will repeat, with what it needs of its beds (SPEC-038 R-92).
 */
export function describeEditorRequestDigest(digest: EditorRequestDigest, frameRate: number): string[] {
  const lines: string[] = [];
  const list = (verb: string, items: readonly string[]) => {
    if (items.length === 0) return;
    lines.push(`${verb} ${items.length}: ${items.slice(0, 6).join(", ")}${items.length > 6 ? ", …" : ""}`);
  };
  list("Moves", digest.moved);
  list("Removes", digest.removed);
  list("Adds", digest.added);
  list("Changes", digest.changed);
  list("Switches takes", digest.takes);
  list("Tracks", digest.tracks);
  if (digest.cues > 0) lines.push(`Subtitles ${digest.cues}`);
  if (digest.mix) lines.push("Changes the mix");
  if (digest.letterbox) lines.push("Changes the letterbox");
  lines.push(...digest.text.map(describeEditorTextChange));
  lines.push(...digest.rooms);
  if (digest.range !== null) lines.push(`Range ${seconds(digest.range.startFrame, frameRate)} – ${seconds(digest.range.endFrame, frameRate)}`);
  lines.push(digest.storyOrderChanges ? "Story order changes" : "Story order unchanged");
  return lines;
}

/**
 * Why a pending request can no longer be accepted (R-32), or null while it can. The revision is
 * the fence against a saved record; against a first assembly it is the source fingerprint, so a
 * story that moved under an unmaterialised request stales it exactly as an edit would.
 */
export function editorRequestStaleness(
  request: Pick<EditorRequest, "status" | "baseRevision" | "sourceFingerprint">,
  timeline: TimelineState | undefined,
  currentFingerprint: string | null,
): string | null {
  if (request.status !== "pending") return null;
  if (timeline?.status === "invalid") return "the timeline is invalid";
  if (timeline?.status === "ready") {
    return request.baseRevision === timeline.timeline.revision ? null : `the timeline moved to revision ${timeline.timeline.revision}`;
  }
  if (request.baseRevision !== null) return "the timeline this request was made against is gone";
  if (currentFingerprint === null) return "the first assembly cannot be derived right now";
  return request.sourceFingerprint === currentFingerprint ? null : "the story changed since this request was made";
}

/**
 * Whether Accept's revision has since been undone (R-36): the status stays; the record says what
 * happened after. Durable on the record rather than read off the redo stack, which the next
 * edit clears while the request's action stays absent (round eight).
 */
export function editorRequestUndone(request: Pick<EditorRequest, "status" | "undoneAt">, _timeline?: TimelineState | undefined): boolean {
  return request.status === "accepted" && request.undoneAt !== undefined;
}
