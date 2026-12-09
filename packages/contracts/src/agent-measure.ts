import { z } from "zod";
import { FullSha256Schema } from "./audio.js";
import { SceneIdSchema, SlugSchema, TakeIdSchema } from "./ids.js";
import { ImageObservationSchema } from "./world-chat-images.js";
import { AgentMediaRangeSchema, AgentMediaSourceSchema, AgentMediaStreamIndexSchema, agentMediaTime } from "./agent-media-source.js";
import { TimelineClipIdSchema } from "./timeline.js";

/*
 * Local measurements Arke can take of a cut (epic #3070). Each is signal measurement on the same
 * bounded decoder as `analyze_audio_signal`: no provider, no cost, and no claim beyond what it
 * measures. Each kind of measurement is its own world boundary, so a build that cannot read one
 * refuses the world by name rather than dropping the receipt.
 */

export const AGENT_LOUDNESS_PROFILE_SCHEMA_VERSION = 181;
export const LOUDNESS_STEP_SEC = .25;
/** An exclusive end on the grid can round a fraction above it when the source interval is subtracted. */
export const loudnessRowCount = (duration: number) => Math.max(1, Math.ceil(duration / LOUDNESS_STEP_SEC - 1e-9));
export const AgentLoudnessProfileSchema = z.object({
  streamIndex: AgentMediaStreamIndexSchema,
  rows: z.array(z.object({ atSec: agentMediaTime, momentaryLufs: z.number().finite().nullable(),
    shortTermLufs: z.number().finite().nullable() }).strict()).min(1).max(240),
}).strict();
export type AgentLoudnessProfile = z.infer<typeof AgentLoudnessProfileSchema>;

const fraction = z.number().finite().min(0).max(1);
export const AGENT_VOICE_PITCH_SCHEMA_VERSION = 182;
export const AgentVoiceSampleSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("voice-sample"), sheetId: SlugSchema, hash: FullSha256Schema }).strict(),
  z.object({ kind: z.literal("designed-voice"), voiceId: z.string().regex(/^dv_[0-9A-HJKMNP-TV-Z]{26}$/), revision: z.number().int().positive() }).strict(),
]);
export type AgentVoiceSampleSource = z.infer<typeof AgentVoiceSampleSourceSchema>;
const [performanceSource, takeSource, benchSource] = AgentMediaSourceSchema.options;
const pitchSource = z.union([AgentVoiceSampleSourceSchema, performanceSource, takeSource, benchSource]);
const hz = z.number().finite().positive();
const register = z.object({ minHz: hz, maxHz: hz }).strict().refine(r => r.minHz <= r.maxHz, "A register's low end must not exceed its high end");
export const VoicePitchArgsSchema = z.object({ source: pitchSource, range: AgentMediaRangeSchema, streamIndex: AgentMediaStreamIndexSchema.optional(),
  expectedRegister: register.optional() }).strict();
export type VoicePitchArgs = z.infer<typeof VoicePitchArgsSchema>;
export const AgentVoicePitchSchema = z.object({ streamIndex: AgentMediaStreamIndexSchema, medianHz: hz.nullable(), minHz: hz.nullable(), maxHz: hz.nullable(),
  voicedFrames: z.number().int().nonnegative(), frames: z.number().int().nonnegative(), voicedFraction: fraction,
  expectedRegister: register.optional(), comparison: z.enum(["below", "within", "above", "unmeasured"]).optional() }).strict();
export type AgentVoicePitch = z.infer<typeof AgentVoicePitchSchema>;
const correlation = z.number().finite().min(-1).max(1);

/** A box inside the picture, as fractions of its width and height (a mouth, a face). */
export const AgentMediaRegionSchema = z.object({ x: fraction, y: fraction, width: fraction, height: fraction }).strict()
  .superRefine((region, context) => {
    if (region.width < .02 || region.height < .02 || region.x + region.width > 1.000001 || region.y + region.height > 1.000001) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A region is at least 2% of the picture each way and lies inside it" });
    }
  });
export type AgentMediaRegion = z.infer<typeof AgentMediaRegionSchema>;

/**
 * Lip sync against a reference (#3205). Measured on the "Why You Do Me Like That" music video: the
 * video models give back the audio they were sent as the clip's own soundtrack, so that soundtrack
 * against the slice that was sent finds both drift (Seedance 2.0 sat 100–450 ms off) and a take
 * that sang words of its own (low correlation). Where a take's own sound is not the reference, the
 * motion inside a box round the mouth is measured against how the reference's loudness changes.
 */
export const AGENT_SYNC_SCHEMA_VERSION = 140;
export const AGENT_SYNC_LIMITS = Object.freeze({
  /** Wider than any drift seen (450 ms), narrow enough that a repeated phrase is not mistaken for the line. */
  defaultMaxLagSec: .6, maxLagSec: 2,
  /** 10 ms envelope steps for sound; 25 frames a second for a mouth. */
  hopSec: .01, mouthFps: 25, mouthEdge: 96,
  /** Correlation over less than this much overlap is noise. */
  minOverlapSec: .6,
  /** Below this a take is reported as not following its reference (every take that sang its own words scored under it). */
  follows: .5,
  /** A step quieter than this (dBFS) counts as silence when deciding whether either side holds a signal at all. */
  activeDbfs: -45,
});
export const MeasureSyncArgsSchema = z.object({
  source: AgentMediaSourceSchema, range: AgentMediaRangeSchema,
  /** The take's audio stream (soundtrack) or video stream (mouth); required when ambiguous. */
  streamIndex: AgentMediaStreamIndexSchema.optional(),
  /** The sound the take should follow: its interval starts here and runs as long as the take's range. */
  reference: z.object({ source: AgentMediaSourceSchema, startSec: agentMediaTime, streamIndex: AgentMediaStreamIndexSchema.optional() }).strict(),
  method: z.enum(["soundtrack", "mouth"]).default("soundtrack"),
  /** Mouth method only: the box round the mouth. */
  region: AgentMediaRegionSchema.optional(),
  maxLagSec: z.number().finite().min(.04).max(AGENT_SYNC_LIMITS.maxLagSec).default(AGENT_SYNC_LIMITS.defaultMaxLagSec),
}).strict().superRefine((args, context) => {
  if ((args.method === "mouth") !== (args.region !== undefined)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "The mouth method needs a region round the mouth; the soundtrack method takes none" });
  }
});
export type MeasureSyncArgs = z.infer<typeof MeasureSyncArgsSchema>;

export const AgentSyncMeasurementSchema = z.object({
  method: z.enum(["soundtrack", "mouth"]),
  /** The take's measured stream: audio for the soundtrack method, video for the mouth. */
  streamIndex: AgentMediaStreamIndexSchema,
  region: AgentMediaRegionSchema.optional(),
  reference: z.object({ source: AgentMediaSourceSchema, sourceHash: FullSha256Schema, streamIndex: AgentMediaStreamIndexSchema,
    startSec: agentMediaTime, endSec: agentMediaTime }).strict(),
  stepSec: z.number().finite().positive().max(.1),
  maxLagSec: z.number().finite().positive().max(AGENT_SYNC_LIMITS.maxLagSec),
  /** Positive: the take is late, its events come this long after the reference's. */
  lagSec: z.number().finite().nullable(),
  correlation: correlation.nullable(),
  zeroLagCorrelation: correlation.nullable(),
  threshold: z.literal(AGENT_SYNC_LIMITS.follows),
  follows: z.boolean(),
  /** Where the take follows: start it this much later in its source (negative: earlier) to land on the reference. */
  sourceShiftSec: z.number().finite().nullable(),
  /** Share of steps above the silence floor; null for a mouth, where motion has no such floor. */
  takeActiveFraction: fraction.nullable(),
  referenceActiveFraction: fraction,
}).strict().superRefine((sync, context) => {
  const issue = (message: string) => context.addIssue({ code: z.ZodIssueCode.custom, message });
  if (sync.reference.endSec <= sync.reference.startSec) issue("A sync reference needs a positive interval");
  if ((sync.method === "mouth") !== (sync.region !== undefined) || (sync.method === "mouth") !== (sync.takeActiveFraction === null)) issue("Only a mouth measurement names a region, and only it has no silence floor");
  if (sync.lagSec !== null && Math.abs(sync.lagSec) > sync.maxLagSec + .000001) issue("A lag lies inside the searched window");
  if ((sync.lagSec === null) !== (sync.correlation === null)) issue("A lag and its correlation are found together");
  if (sync.follows && (sync.correlation === null || sync.correlation < sync.threshold || sync.sourceShiftSec !== sync.lagSec) ||
    !sync.follows && sync.sourceShiftSec !== null) issue("Only a take that follows its reference gets a source shift, and it is the lag");
});
export type AgentSyncMeasurement = z.infer<typeof AgentSyncMeasurementSchema>;

/**
 * A song's beats, sections and voice (#3075, #3099). Measured on the music video: the beats were
 * worked out by hand and the sections timed in another program, because nothing here could hear
 * the song. Beats are tracked, not a grid, sections are the Studio's own finder (`findSongSections`)
 * and the voice comes from a vocal stem when one is named.
 */
export const AGENT_SONG_SCHEMA_VERSION = 141;
/*
 * The limits hold everything a 15-minute window can produce, so a map is never cut short: beats are
 * at least half a 200 bpm period apart (0.15 s), and a phrase is at least 0.3 s with 0.6 s between.
 */
export const AGENT_SONG_LIMITS = Object.freeze({ maxSeconds: 900, maxBeats: 6001, maxSections: 24, maxVoiceIntervals: 1000 });
const songTime = agentMediaTime;
export const AgentSongWindowSchema = z.object({ startSec: songTime, endSec: songTime }).strict().superRefine((window, context) => {
  if (window.endSec <= window.startSec || window.endSec - window.startSec > AGENT_SONG_LIMITS.maxSeconds) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A song map covers a positive window of at most 15 minutes" });
  }
});
export const SongMapArgsSchema = z.object({
  source: AgentMediaSourceSchema,
  /** Defaults to the whole source when it is at most 15 minutes. */
  window: AgentSongWindowSchema.optional(),
  streamIndex: AgentMediaStreamIndexSchema.optional(),
  /** A stem holding the voice alone, aligned with the source, to map where it sings. */
  vocal: z.object({ source: AgentMediaSourceSchema, streamIndex: AgentMediaStreamIndexSchema.optional() }).strict().optional(),
}).strict();
export type SongMapArgs = z.infer<typeof SongMapArgsSchema>;
const songSpan = z.object({ startSec: songTime, endSec: songTime }).strict();
export const AgentSongMapSchema = z.object({
  streamIndex: AgentMediaStreamIndexSchema,
  /** The window measured, in seconds from the source's start; every time below is on the same clock. */
  startSec: songTime, endSec: songTime,
  tempoBpm: z.number().finite().positive().nullable(),
  beats: z.array(songTime).max(AGENT_SONG_LIMITS.maxBeats),
  /** One relative onset strength per beat, strongest = 1. Older saved maps contain the times alone. */
  accentStrengths: z.array(fraction).max(AGENT_SONG_LIMITS.maxBeats).optional(),
  sections: z.array(songSpan.extend({ loudnessDbfs: z.number().finite().nullable(), vocalFraction: fraction.nullable() }).strict())
    .min(1).max(AGENT_SONG_LIMITS.maxSections),
  vocal: z.object({ source: AgentMediaSourceSchema, sourceHash: FullSha256Schema, streamIndex: AgentMediaStreamIndexSchema,
    thresholdDbfs: z.number().finite(), intervals: z.array(songSpan).max(AGENT_SONG_LIMITS.maxVoiceIntervals) }).strict().nullable(),
}).strict().superRefine((song, context) => {
  const issue = (message: string) => context.addIssue({ code: z.ZodIssueCode.custom, message });
  const inside = (at: number) => at >= song.startSec - .000001 && at <= song.endSec + .000001;
  if (song.endSec <= song.startSec || song.endSec - song.startSec > AGENT_SONG_LIMITS.maxSeconds + .000001) issue("A song map covers a positive window of at most 15 minutes");
  if (song.beats.some((beat, i) => !inside(beat) || i > 0 && beat <= song.beats[i - 1]!)) issue("Beats are ascending and inside the window");
  if (song.accentStrengths && song.accentStrengths.length !== song.beats.length) issue("Each tracked beat has one accent strength");
  if ((song.tempoBpm === null) !== (song.beats.length === 0)) issue("A tempo is reported with the beats that keep it");
  // Sections tile the window: the first starts it, each starts where the last ended, the last ends it.
  if (Math.abs(song.sections[0]!.startSec - song.startSec) > .001 || Math.abs(song.sections[song.sections.length - 1]!.endSec - song.endSec) > .001 ||
    song.sections.some((section, i) => section.endSec <= section.startSec || i > 0 && Math.abs(section.startSec - song.sections[i - 1]!.endSec) > .001)) issue("Sections tile the measured window");
  if (song.sections.some(section => (section.vocalFraction === null) !== (song.vocal === null))) issue("Only a map with a vocal stem says how much of each section is sung");
  if (song.vocal?.intervals.some((span, i, all) => span.endSec <= span.startSec || !inside(span.startSec) || !inside(span.endSec) || i > 0 && span.startSec < all[i - 1]!.endSec)) issue("Voice intervals are ordered, apart and inside the window");
});
export type AgentSongMap = z.infer<typeof AgentSongMapSchema>;

export const AGENT_MUSIC_JOIN_SCHEMA_VERSION = 183;
export const MUSIC_JOIN_WINDOW_SEC = .5;
const joinTimes = { fromSec: agentMediaTime.min(MUSIC_JOIN_WINDOW_SEC), toSec: agentMediaTime };
export const MusicJoinArgsSchema = z.object({ source: AgentMediaSourceSchema, streamIndex: AgentMediaStreamIndexSchema.optional(), ...joinTimes }).strict()
  .refine(value => value.toSec > value.fromSec, "A music edit continues from a later point in the same source");
export type MusicJoinArgs = z.infer<typeof MusicJoinArgsSchema>;
const joinComparison = z.object({ chromaSimilarity: fraction.nullable(), afterLufs: z.number().finite().nullable(), loudnessStepLu: z.number().finite().nullable() }).strict();
export const AgentMusicJoinSchema = z.object({ streamIndex: AgentMediaStreamIndexSchema, ...joinTimes,
  beforeLufs: z.number().finite().nullable(), candidate: joinComparison, continuation: joinComparison }).strict()
  .refine(value => value.toSec > value.fromSec && [value.candidate, value.continuation].every(after =>
    value.beforeLufs === null || after.afterLufs === null ? after.loudnessStepLu === null
      : after.loudnessStepLu !== null && Math.abs(after.loudnessStepLu - (after.afterLufs - value.beforeLufs)) < .001),
  "Music join measurements must retain their ordered edit points and signed level changes");
export type AgentMusicJoin = z.infer<typeof AgentMusicJoinSchema>;

/**
 * The quality of a generated clip (#3076). Measured on the music video: viewers called shots
 * "choppy" because 30 fps takes were played in a 24 fps cut that dropped a frame in five, and an
 * upscale was judged by its fine detail and whether that detail shimmered. Cadence reads every
 * decoded frame of the interval, small; detail reads a box at full resolution over at most two
 * seconds from the interval's middle.
 */
export const AGENT_QUALITY_SCHEMA_VERSION = 142;
export const AGENT_FRAME_SHARPNESS_SCHEMA_VERSION = 184;
export const AGENT_QUALITY_LIMITS = Object.freeze({
  cadenceEdge: 128, detailSeconds: 2, detailEdge: 960, maxDetailSamples: 120,
  /** A step under this share of the median step is a repeated (or blended) frame. */
  repeatShare: .15,
  /** Under this median step (grey levels of 255) the picture is still and cadence cannot be read. */
  stillStep: .3,
});
export const ClipQualityArgsSchema = z.object({
  source: AgentMediaSourceSchema, range: AgentMediaRangeSchema, streamIndex: AgentMediaStreamIndexSchema.optional(),
  /** Where detail is measured (a face, a texture); the whole picture when absent. */
  region: AgentMediaRegionSchema.optional(),
  /** A second clip (another take, or an upscale of this one) measured the same way, at the same size. */
  compare: z.object({ source: AgentMediaSourceSchema, range: AgentMediaRangeSchema.optional(), streamIndex: AgentMediaStreamIndexSchema.optional() }).strict().optional(),
}).strict().superRefine((args, context) => {
  if (args.compare?.range && Math.abs((args.compare.range.endSec - args.compare.range.startSec) - (args.range.endSec - args.range.startSec)) > .001) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A compared range runs as long as the clip's" });
  }
});
export type ClipQualityArgs = z.infer<typeof ClipQualityArgsSchema>;
const level = z.number().finite().min(0).max(255);
export const AgentClipCadenceSchema = z.object({
  frameRate: z.number().finite().positive().nullable(), framesDecoded: z.number().int().min(0),
  /** The median change between frames that move (repeats left out), grey levels of 255. */
  medianStep: level,
  /** Standard deviation of the frame-to-frame steps over their mean: even motion is low. */
  unevenness: z.number().finite().min(0).nullable(),
  still: z.boolean(),
  repeatedFrames: z.number().int().min(0).nullable(),
  /** The mean spacing of repeats when it is regular, within a frame (5: 24 fps motion in a 30 fps file). */
  repeatPeriod: z.number().int().min(2).nullable(),
  /** The frame rate the motion really moves at: the container's less its repeats. */
  motionFps: z.number().finite().positive().nullable(),
}).strict().superRefine((cadence, context) => {
  if (cadence.still && (cadence.repeatedFrames !== null || cadence.repeatPeriod !== null || cadence.motionFps !== null)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A still picture has no cadence to read" });
  }
});
export const AgentClipDetailSchema = z.object({
  width: z.number().int().positive(), height: z.number().int().positive(), frames: z.number().int().min(2),
  /** Mean absolute Laplacian, grey levels: fine detail. */
  sharpness: z.number().finite().min(0), sharpnessLow: z.number().finite().min(0), sharpnessHigh: z.number().finite().min(0),
  /** Decoded frames from the detail window, in presentation order on the source view's clock. */
  sharpnessByFrame: z.array(z.object({
    frameIndex: z.number().int().nonnegative(), viewTimeSec: z.number().finite().nonnegative(), sharpness: z.number().finite().nonnegative(),
  }).strict()).max(AGENT_QUALITY_LIMITS.maxDetailSamples).optional(),
  /** How much that detail changes from frame to frame, over the detail itself. */
  shimmer: z.number().finite().min(0),
  /** Frame-to-frame change of the blurred picture: movement, not detail. */
  motion: z.number().finite().min(0),
}).strict().superRefine((detail, context) => {
  const samples = detail.sharpnessByFrame;
  if (samples && (samples.length !== Math.min(detail.frames, AGENT_QUALITY_LIMITS.maxDetailSamples) ||
    samples[0]?.frameIndex !== 0 || samples.at(-1)?.frameIndex !== detail.frames - 1 ||
    samples.some((sample, i) => i > 0 && (sample.frameIndex <= samples[i - 1]!.frameIndex || sample.viewTimeSec <= samples[i - 1]!.viewTimeSec)))) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Sharpness samples must span distinct decoded frames in presentation order" });
  }
});
const quality = z.object({ streamIndex: AgentMediaStreamIndexSchema, cadence: AgentClipCadenceSchema, detail: AgentClipDetailSchema }).strict();
export const AgentClipQualitySchema = quality.extend({
  region: AgentMediaRegionSchema.optional(),
  compare: quality.extend({ source: AgentMediaSourceSchema, sourceHash: FullSha256Schema, range: AgentMediaRangeSchema,
    /** Percent changes of the compared clip against this one, measured at one size; null where this one's is nought and no percentage exists. */
    sharpnessChangePct: z.number().finite().nullable(), shimmerChangePct: z.number().finite().nullable() }).strict().nullable(),
}).strict().superRefine((value, context) => {
  if (value.compare && (value.compare.detail.width !== value.detail.width || value.compare.detail.height !== value.detail.height)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Two clips' detail is compared at one size" });
  }
});
export type AgentClipQuality = z.infer<typeof AgentClipQualitySchema>;

export function clipQualitySchemaVersion(quality: AgentClipQuality) {
  return quality.detail.sharpnessByFrame || quality.compare?.detail.sharpnessByFrame
    ? AGENT_FRAME_SHARPNESS_SCHEMA_VERSION : AGENT_QUALITY_SCHEMA_VERSION;
}

/**
 * A contact sheet of a cut (#3072): one labelled frame per shot, so Arke can see a whole film at
 * once and point at "shot 21". `sample_video` gives at most eight frames in 60 s; the music video's
 * every review round began from a sheet like this, made outside the Studio. Shots are the export's
 * own timeline clips when the production still holds the cut that export was made from, and
 * otherwise found in the picture.
 */
export const AGENT_SHEET_SCHEMA_VERSION = 143;
/**
 * A page of cuts (2026-11-26): the same sheet asked for its cuts, each as the last frame before
 * it and the first after, side by side. A sheet of middle frames shows no cut, and looking at one
 * cost two of the about twenty-four frames a turn can see: reviewing a clip of three shots, Arke
 * ran out before the seam that mattered and placed a cut 1.1 s from where it was. Twelve cuts a
 * page, a page one picture.
 */
export const AGENT_SEAM_SCHEMA_VERSION = 151;
export const AGENT_SHEET_LIMITS = Object.freeze({ maxSeconds: 900, maxShots: 240, perPage: 30, columns: 5, maxPages: 8, tileWidth: 288, tileHeight: 162, seamsPerPage: 12 });
/**
 * A frame scan (#3356, SPEC-041 R-122): a stretch of a film at a fixed step, every frame stamped with its time.
 * The checks that found chapter 1's faults (a man still seated behind the lead after he had
 * left, a raised wrist with the watch on it, both napkins taken) were tiles of a whole stretch at
 * one frame every 1.5 s, or two to four a second around a join, made outside the Studio. A sheet
 * of middle frames shows one frame a shot, and `sample_video` eight a call. A scan's pages are the
 * sheet's: thirty tiles a page, eight pages at most, each page one image of the run's budget.
 * Frames are taken from a tenth of a second apart: closer than that, the page of cuts shows a
 * join frame by frame.
 */
export const AGENT_SCAN_LIMITS = Object.freeze({ minStepSec: .1, maxStepSec: 60, maxFrames: AGENT_SHEET_LIMITS.perPage * AGENT_SHEET_LIMITS.maxPages });
export const CutContactSheetArgsSchema = z.object({
  source: AgentMediaSourceSchema,
  /** Defaults to the whole source when it is at most 15 minutes. */
  window: AgentSongWindowSchema.optional(),
  streamIndex: AgentMediaStreamIndexSchema.optional(),
  /** The cuts instead of the shots: the frame either side of each. */
  seams: z.boolean().optional(),
  /**
   * Of the cuts, only the joins (issue 3451): where one made clip ends and another begins. A
   * page of every cut of a chapter of seventeen boards holds some fifty pairs, and the sixteen
   * that had to be judged were not told apart from the cuts each board made inside itself.
   */
  joins: z.boolean().optional(),
  /** A frame every this many seconds over the window instead of one a shot: a frame scan. */
  stepSec: z.number().finite().min(AGENT_SCAN_LIMITS.minStepSec).max(AGENT_SCAN_LIMITS.maxStepSec).optional(),
}).strict().superRefine((args, context) => {
  if (args.seams === true && args.stepSec !== undefined) context.addIssue({ code: z.ZodIssueCode.custom, message: "A sheet shows its cuts or a scan at a step, not both" });
  if (args.joins === true && args.seams !== true) context.addIssue({ code: z.ZodIssueCode.custom, message: "The joins are asked of a page of cuts: seams true" });
});
export type CutContactSheetArgs = z.infer<typeof CutContactSheetArgsSchema>;

/**
 * One person across a scene (issue 3451): a frame from the middle of every shot that cites them,
 * beside their sheet's picture. A film's third chapter was shown with one man's hair black, then
 * greying, then grey, and his vest dark for one shot: each take held his face against his sheet,
 * and nothing held him against himself two shots on. It was found by cropping him out of every
 * shot with a script outside the Studio. No face is found or cropped here; the tiles are whole
 * frames at one size, and Arke looks.
 *
 * A sheet is one page, as a contact sheet's page is: the sheet's picture, then twenty-nine shots.
 * A scene with more asks for its next page.
 */
export const AGENT_PEOPLE_SHEET_LIMITS = Object.freeze({ shotsPerPage: AGENT_SHEET_LIMITS.perPage - 1, maxPage: 20 });
export const PeopleSheetArgsSchema = z.object({
  productionId: SlugSchema, sceneId: SceneIdSchema,
  /** The character's sheet. */
  sheetId: SlugSchema,
  page: z.number().int().min(1).max(AGENT_PEOPLE_SHEET_LIMITS.maxPage).optional(),
}).strict();
export type PeopleSheetArgs = z.infer<typeof PeopleSheetArgsSchema>;

/**
 * One take through its shot (issue 3452): its frames from where the shot plays it to its last, at
 * one size on one page, so the acting can be judged against what the shot asked. A man stood
 * motionless for seven seconds of a take and a hurt line was played smiling, and every take had
 * passed checks that measured words, cuts, the camera, the light and sync. Frames every half
 * second at least, thirty at most, first and last always among them: a person who fades in a second
 * and a half into a take, or a light that comes up at seven, is between two tiles, not lost.
 *
 * The page opens on the main photo of each person the shot names, one row of them at most (issue
 * 3498), so a face is judged beside the face it should be; they take the frames' tiles, and the
 * page stays the one page it was.
 *
 * It ends on a band a row of tiles high (issue 3500): the same two regions of the frame, about one
 * picture a second, `bandCrops` at most each side, so scenery sliding past a parked car's windows
 * shows at a glance. The band takes a row of the frames' tiles too: a ten-second take naming four
 * people or fewer loses no frame, and a longer one has its frames a little further apart.
 */
export const AGENT_TAKE_STRIP_LIMITS = Object.freeze({ frames: AGENT_SHEET_LIMITS.perPage, stepSec: .5, photos: AGENT_SHEET_LIMITS.columns,
  band: AGENT_SHEET_LIMITS.columns, bandCrops: 8, bandStepSec: 1 });
export const TakeStripArgsSchema = z.object({ productionId: SlugSchema, takeId: TakeIdSchema }).strict();
export type TakeStripArgs = z.infer<typeof TakeStripArgsSchema>;
export const AgentSheetShotSchema = z.object({
  number: z.number().int().min(1), startSec: agentMediaTime, endSec: agentMediaTime, frameSec: agentMediaTime,
  /** The clip's name in the cut; null for a shot found in the picture. */
  label: z.string().min(1).max(160).nullable(), clipId: z.string().min(1).max(200).nullable(),
}).strict();
export const AgentContactSheetSchema = z.object({
  streamIndex: AgentMediaStreamIndexSchema, startSec: agentMediaTime, endSec: agentMediaTime,
  /** "timeline": the production's picture clips, its cut unchanged since this export; "picture": cuts found in the frames. */
  shotsFrom: z.enum(["timeline", "picture"]),
  productionId: SlugSchema.nullable(),
  shots: z.array(AgentSheetShotSchema).min(1).max(AGENT_SHEET_LIMITS.maxShots),
  pages: z.array(z.object({ image: ImageObservationSchema, firstShot: z.number().int().min(1), lastShot: z.number().int().min(1) }).strict())
    .min(1).max(AGENT_SHEET_LIMITS.maxPages),
  /** A page of cuts: for each shot after the first, the cut into it and the two frames shown, the last before it and the first after. */
  seams: z.array(z.object({ shot: z.number().int().min(2), atSec: agentMediaTime, beforeSec: agentMediaTime, afterSec: agentMediaTime }).strict())
    .min(1).max(AGENT_SHEET_LIMITS.maxShots).optional(),
}).strict().superRefine((sheet, context) => {
  const issue = (message: string) => context.addIssue({ code: z.ZodIssueCode.custom, message });
  if (sheet.endSec <= sheet.startSec) issue("A sheet covers a positive window");
  if ((sheet.shotsFrom === "timeline") !== (sheet.productionId !== null)) issue("Only shots from a timeline name its production");
  if (sheet.shots.some((shot, i) => shot.number !== i + 1 || shot.endSec <= shot.startSec || shot.frameSec < shot.startSec || shot.frameSec >= shot.endSec ||
    shot.startSec < sheet.startSec - .001 || shot.endSec > sheet.endSec + .001 || (sheet.shotsFrom === "picture") !== (shot.label === null))) issue("Shots are numbered in order, each with its frame inside it and the window");
  const seams = sheet.seams;
  if (seams !== undefined && (seams.length !== sheet.shots.length - 1 || seams.some((seam, i) => seam.shot !== i + 2 || Math.abs(seam.atSec - sheet.shots[i + 1]!.startSec) > .001 ||
    seam.beforeSec >= seam.atSec || seam.afterSec < seam.atSec || seam.beforeSec < sheet.shots[i]!.startSec - .001 || seam.afterSec >= sheet.shots[i + 1]!.endSec))) issue("A page of cuts holds one cut for each shot after the first, with a frame from either side of it");
  // The pages lay the shots out in order, each shot on exactly one page; a page of cuts lays out each shot the cuts lead into.
  const first = seams === undefined ? 1 : 2, most = seams === undefined ? AGENT_SHEET_LIMITS.perPage : AGENT_SHEET_LIMITS.seamsPerPage;
  if (sheet.pages[0]!.firstShot !== first || sheet.pages[sheet.pages.length - 1]!.lastShot !== sheet.shots.length ||
    sheet.pages.some((page, i) => page.lastShot < page.firstShot || page.lastShot - page.firstShot >= most || i > 0 && page.firstShot !== sheet.pages[i - 1]!.lastShot + 1)) issue("Pages lay out every shot once, in order");
});
export type AgentContactSheet = z.infer<typeof AgentContactSheetSchema>;

/**
 * Frame scans (#3356) and a review's levels (#3357), SPEC-041 R-128: one boundary for the two, since they arrive
 * together and the boundary list takes each number once. A scan is its own receipt beside the
 * sheet's; a review that carries its joins or levels is the review's receipt with them.
 */
export const AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION = 160;
export const AgentFrameScanSchema = z.object({
  streamIndex: AgentMediaStreamIndexSchema, startSec: agentMediaTime, endSec: agentMediaTime,
  stepSec: z.number().finite().min(AGENT_SCAN_LIMITS.minStepSec).max(AGENT_SCAN_LIMITS.maxStepSec),
  /** Where the shots come from, as a sheet's do: the production's picture clips, or cuts found in the frames. */
  shotsFrom: z.enum(["timeline", "picture"]),
  productionId: SlugSchema.nullable(),
  shots: z.array(z.object({ number: z.number().int().min(1), startSec: agentMediaTime, endSec: agentMediaTime,
    label: z.string().min(1).max(160).nullable(), clipId: z.string().min(1).max(200).nullable() }).strict()).min(1).max(AGENT_SHEET_LIMITS.maxShots),
  /** Each tile: its number on the pages, the time of the frame on screen then, and the shot it is in (none in a hole between clips). */
  frames: z.array(z.object({ number: z.number().int().min(1), atSec: agentMediaTime, shot: z.number().int().min(1).nullable() }).strict()).min(1).max(AGENT_SCAN_LIMITS.maxFrames),
  pages: z.array(z.object({ image: ImageObservationSchema, firstFrame: z.number().int().min(1), lastFrame: z.number().int().min(1) }).strict())
    .min(1).max(AGENT_SHEET_LIMITS.maxPages),
}).strict().superRefine((scan, context) => {
  const issue = (message: string) => context.addIssue({ code: z.ZodIssueCode.custom, message });
  if (scan.endSec <= scan.startSec) issue("A scan covers a positive window");
  if ((scan.shotsFrom === "timeline") !== (scan.productionId !== null)) issue("Only shots from a timeline name its production");
  if (scan.shots.some((shot, i) => shot.number !== i + 1 || shot.endSec <= shot.startSec || shot.startSec < scan.startSec - .001 || shot.endSec > scan.endSec + .001 ||
    (scan.shotsFrom === "picture") !== (shot.label === null))) issue("Shots are numbered in order, each inside the window");
  if (scan.frames.some((frame, i) => {
    const shot = frame.shot === null ? null : scan.shots[frame.shot - 1];
    return frame.number !== i + 1 || Math.abs(frame.atSec - (scan.startSec + i * scan.stepSec)) > .001 || frame.atSec >= scan.endSec ||
      shot === undefined || shot !== null && (frame.atSec < shot.startSec - .001 || frame.atSec >= shot.endSec + .001);
  })) issue("Frames are a step apart from the window's start, each inside the shot it names");
  if (scan.pages[0]!.firstFrame !== 1 || scan.pages[scan.pages.length - 1]!.lastFrame !== scan.frames.length ||
    scan.pages.some((page, i) => page.lastFrame < page.firstFrame || page.lastFrame - page.firstFrame >= AGENT_SHEET_LIMITS.perPage ||
      i > 0 && page.firstFrame !== scan.pages[i - 1]!.lastFrame + 1)) issue("Pages lay out every frame once, in order");
});
export type AgentFrameScan = z.infer<typeof AgentFrameScanSchema>;

/**
 * A finished film checked before it is shared (#3073). Every round of the music video was checked
 * by hand: the length against the cut, the sound's format and loudness, the shots that stutter
 * (30 fps takes played at 24 dropped a frame in five) and the singing shots off their song. This
 * puts those measurements in one read, with plain findings for what needs attention.
 */
export const AGENT_REVIEW_SCHEMA_VERSION = 144;
export const AGENT_REVIEW_DIALOGUE_SCHEMA_VERSION = 185;
export const AGENT_REVIEW_MOUTH_SCHEMA_VERSION = 186;
export const AGENT_REVIEW_LIMITS = Object.freeze({ maxSeconds: 900, maxShots: 240, maxFindings: 60,
  /** EBU R128 / ITU-R BS.1770: a true peak over -1 dBTP can clip once the film is encoded for delivery. */
  truePeakCeilingDbtp: -1,
  /** How much sound either side of a join is measured (SPEC-041 R-124): chapter 1's join check read 0.4 s each side. */
  joinSideSec: .4,
  /** A level over time is a row a step (R-125); 400 is 100 s at a quarter second, about what one reading can take in. */
  maxLevelSteps: 400, minLevelStepSec: .05, maxLevelStepSec: 60 });
/**
 * The kinds of sound a film's own cut is measured as apart (#3357, SPEC-041 R-124), by the role each clip plays
 * in the mix: its Voice and Dialogue tracks, its picture clips' own sound (a take's voice), its
 * Ambience (the room), its Music, and sound on a track with no role.
 */
export const AGENT_REVIEW_SOUND_KINDS = ["dialogue", "picture", "ambience", "music", "unspecified"] as const;
export type AgentReviewSoundKind = typeof AGENT_REVIEW_SOUND_KINDS[number];
/**
 * The film heard (2026-11-26): its words set beside the lines it was cut to say. Gold on Gold's
 * scene was shown with three lines playing over other shots while their own shots' mouths moved
 * in silence, words a take invented, and a name said wrong; every take had passed alone, and the
 * review measured the film's loudness and never listened to it. A film whose cut the production
 * still holds is held to its own shots' lines; one with no cut behind it (a cut made outside, on
 * the shelf) is held to the script of the scene the call names.
 */
export const AGENT_REVIEW_SPEECH_SCHEMA_VERSION = 152;
export const AGENT_REVIEW_SPEECH_LIMITS = Object.freeze({ maxLines: 400, maxSeconds: 300 });
const reviewClipId = z.string().max(200).pipe(TimelineClipIdSchema);
export const ReviewExportArgsSchema = z.object({
  source: AgentMediaSourceSchema,
  window: AgentSongWindowSchema.optional(),
  streamIndex: AgentMediaStreamIndexSchema.optional(), audioStreamIndex: AgentMediaStreamIndexSchema.optional(),
  /** The scene whose script the film's words are held to, for a film with no cut of the production behind it. */
  script: z.object({ productionId: SlugSchema, sceneId: SceneIdSchema }).strict().optional(),
  /** The level over time across the window, a row every `stepSec`. */
  levels: z.object({ stepSec: z.number().finite().min(AGENT_REVIEW_LIMITS.minLevelStepSec).max(AGENT_REVIEW_LIMITS.maxLevelStepSec) }).strict().optional(),
  /** One verified picture clip and the speaker's mouth in the exported frame. */
  mouth: z.object({ clipId: reviewClipId, region: AgentMediaRegionSchema }).strict().optional(),
}).strict();
export type ReviewExportArgs = z.infer<typeof ReviewExportArgsSchema>;
const dbOrNull = z.number().finite().nullable();
/**
 * Levels, RMS dBFS over both channels, of the film's whole mix and of each kind of sound its own
 * cut holds in the window: a kind it does not hold there is left out, and null is silence.
 */
const soundLevels = z.object({ mix: dbOrNull, dialogue: dbOrNull.optional(), picture: dbOrNull.optional(), ambience: dbOrNull.optional(),
  music: dbOrNull.optional(), unspecified: dbOrNull.optional() }).strict();
export type AgentReviewSoundLevels = z.infer<typeof soundLevels>;
const dialogueSync = z.discriminatedUnion("status", [
  z.object({ status: z.literal("measured"), source: AgentMediaSourceSchema, sourceHash: FullSha256Schema,
    range: AgentMediaRangeSchema, lagSec: z.number().finite(), correlation, follows: z.boolean() }).strict(),
  z.object({ status: z.literal("unavailable"), reason: z.string().trim().min(1).max(300) }).strict(),
]);
export type AgentDialogueSync = z.infer<typeof dialogueSync>;
const mouthSync = z.discriminatedUnion("status", [
  z.object({ status: z.literal("measured"), region: AgentMediaRegionSchema, range: AgentMediaRangeSchema,
    lagSec: z.number().finite().min(-AGENT_SYNC_LIMITS.defaultMaxLagSec).max(AGENT_SYNC_LIMITS.defaultMaxLagSec),
    correlation, follows: z.boolean(), stepSec: z.number().finite().positive().max(.1) }).strict(),
  z.object({ status: z.literal("unavailable"), region: AgentMediaRegionSchema, reason: z.string().trim().min(1).max(300) }).strict(),
]).refine(value => value.status !== "measured" || value.follows === (value.correlation >= AGENT_SYNC_LIMITS.follows),
  "A mouth tracking result must use the measured correlation threshold");
export type AgentMouthSync = z.infer<typeof mouthSync>;
export const AgentExportReviewSchema = z.object({
  startSec: agentMediaTime, endSec: agentMediaTime,
  shotsFrom: z.enum(["timeline", "picture"]), productionId: SlugSchema.nullable(),
  length: z.object({ durationSec: agentMediaTime, expectedSec: agentMediaTime.nullable(), differenceSec: z.number().finite().nullable() }).strict(),
  format: z.object({ videoStreamIndex: AgentMediaStreamIndexSchema, width: z.number().int().positive(), height: z.number().int().positive(),
    frameRate: z.number().finite().positive().nullable(), videoCodec: z.string().max(80),
    audioStreamIndex: AgentMediaStreamIndexSchema.nullable(), sampleRate: z.number().int().positive().nullable(), channels: z.number().int().positive().nullable(),
    audioCodec: z.string().max(80).nullable() }).strict(),
  /** EBU R128 over the window; null when the film has no sound. */
  loudness: z.object({ integratedLufs: dbOrNull, rangeLu: dbOrNull, truePeakDbtp: dbOrNull, shortTermMaxLufs: dbOrNull }).strict().nullable(),
  shots: z.array(z.object({ number: z.number().int().min(1), startSec: agentMediaTime, endSec: agentMediaTime,
    label: z.string().min(1).max(160).nullable(), clipId: z.string().min(1).max(200).nullable(),
    repeatedFrames: z.number().int().min(0).nullable(), repeatPeriod: z.number().int().min(2).nullable(), motionFps: z.number().finite().positive().nullable(),
    /** Steps about twice the usual, and their regular spacing: frames dropped (a 30 fps take in a 24 fps film jumps every fourth step). */
    jumpedSteps: z.number().int().min(0).nullable(), jumpPeriod: z.number().int().min(2).nullable(),
    /** A clip whose own sound is muted in the cut, set against the film's mix; null where there was nothing to measure. */
    sync: z.object({ source: AgentMediaSourceSchema, sourceHash: FullSha256Schema, lagSec: z.number().finite().nullable(), correlation: correlation.nullable(), follows: z.boolean() }).strict().nullable(),
    /** The clip’s own audio against the dialogue stem, over this range on the film clock. Absent on legacy reviews. */
    dialogueSync: dialogueSync.optional(),
    /** Motion inside the speaker's marked box in the exported picture against the isolated dialogue. */
    mouthSync: mouthSync.optional(),
  }).strict()).min(1).max(AGENT_REVIEW_LIMITS.maxShots),
  findings: z.array(z.string().min(1).max(300)).max(AGENT_REVIEW_LIMITS.maxFindings),
  /**
   * The film's words against its lines, when it has lines to be held to and the host can hear:
   * each line as it was heard and when, and how many runs of words were no line's or out of
   * place (the findings say which). `linesFrom` is the cut's own shots or the script the call named.
   */
  speech: z.object({
    linesFrom: z.enum(["cut", "script"]),
    lines: z.array(z.object({ number: z.number().int().min(1), shot: z.number().int().min(1).nullable(),
      said: z.enum(["as-written", "by-sound", "partly", "not-heard"]), startSec: agentMediaTime.nullable() }).strict()).min(1).max(AGENT_REVIEW_SPEECH_LIMITS.maxLines),
    unwritten: z.number().int().min(0), misplaced: z.number().int().min(0),
    /** How much of the window was read for words: all of it, or its first five minutes. */
    readSec: agentMediaTime,
  }).strict().optional(),
  /**
   * The film's sound either side of every join and, when asked for, over time (#3357, SPEC-041
   * R-124 to R-126). `cut`: the export's own cut is known, so its kinds of sound are measured apart
   * as they were laid. `mix`: a film with no cut record holds one mixed sound, and only the mix is
   * measured. `unread` names kinds whose clips could not all be read; they have no figures.
   */
  sound: z.object({
    from: z.enum(["cut", "mix"]),
    unread: z.array(z.enum(AGENT_REVIEW_SOUND_KINDS)).max(AGENT_REVIEW_SOUND_KINDS.length),
    /** For each join, the shot it leads into, its time, and the level over the 0.4 s before it and the 0.4 s after. */
    joins: z.array(z.object({ shot: z.number().int().min(2), atSec: agentMediaTime, before: soundLevels, after: soundLevels }).strict()).max(AGENT_REVIEW_LIMITS.maxShots),
    /** A row each step from the window's start, over the step that follows it. */
    levels: z.object({ stepSec: z.number().finite().min(AGENT_REVIEW_LIMITS.minLevelStepSec).max(AGENT_REVIEW_LIMITS.maxLevelStepSec),
      rows: z.array(soundLevels.extend({ atSec: agentMediaTime }).strict()).min(1).max(AGENT_REVIEW_LIMITS.maxLevelSteps) }).strict().optional(),
  }).strict().optional(),
}).strict().superRefine((review, context) => {
  if (review.endSec <= review.startSec || review.shots.some((shot, i) => shot.number !== i + 1 || shot.endSec <= shot.startSec)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A review covers a positive window with its shots numbered in order" });
  }
  const sound = review.sound;
  if (sound && (sound.from === "mix" && (sound.unread.length > 0 ||
    [...sound.joins.flatMap(join => [join.before, join.after]), ...sound.levels?.rows ?? []].some(row => Object.keys(row).some(key => key !== "mix" && key !== "atSec"))) ||
    sound.joins.some(join => join.atSec <= review.startSec || join.atSec >= review.endSec || join.shot > review.shots.length) ||
    sound.levels?.rows.some((row, i) => Math.abs(row.atSec - (review.startSec + i * sound.levels!.stepSec)) > .001 || row.atSec >= review.endSec))) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Sound is measured apart only from a known cut, at joins inside the window and a step apart from its start" });
  }
  if ((review.shotsFrom === "timeline") !== (review.productionId !== null) || review.shotsFrom === "picture" && review.shots.some(shot => shot.sync !== null || shot.dialogueSync !== undefined)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Only a film whose cut is known names its production or measures its clips' sync" });
  }
  const mouths = review.shots.filter(shot => shot.mouthSync !== undefined);
  if (mouths.length > 1 || mouths.some(shot => review.shotsFrom !== "timeline" || !reviewClipId.safeParse(shot.clipId).success)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A mouth check belongs to one named clip of the known cut" });
  }
  if (review.shots.some(shot => [shot.dialogueSync, shot.mouthSync].some(sync => sync?.status === "measured" && (
    sync.range.startSec < Math.max(review.startSec, shot.startSec) - .001 ||
    sync.range.endSec > Math.min(review.endSec, shot.endSec) + .001)))) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "A dialogue comparison must be inside its reviewed shot" });
  }
});
export type AgentExportReview = z.infer<typeof AgentExportReviewSchema>;
