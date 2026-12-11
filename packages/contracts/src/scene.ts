import { ShotVisualFactsSchema } from "./shot-visual-facts.js";
import { ScreenSourceCitationSchema } from "./screen-adaptation.js";
import { z } from "zod";
import { ArtifactIdSchema, IsoDateTimeSchema, prefixedIdSchema, SceneIdSchema, Sha256Schema, ShotIdSchema, SlugSchema, TakeIdSchema, WorldFilePathSchema } from "./ids.js";
import { FullSha256Schema } from "./audio.js";
import { PropIdSchema, PropStateIdSchema } from "./prop.js";
import { SongWindowSchema } from "./spine.js";
import { SceneScoreRecordSchema } from "./score-record.js";

/**
 * A scene-script block (SPEC-023 R-13): the smallest stable thing a shot can cite. Block ids
 * survive edits and reorders; a shot cites the digest of the text it covered, so staleness is a
 * pure derivation and no stored flag can lie.
 */
export const ScriptBlockSchema = z
  .object({
    id: z.string().regex(/^blk_[a-z0-9-]+$/, "expected blk_<slug>"),
    kind: z.enum(["action", "dialogue"]),
    /** Dialogue names its speaker by sheet slug; action has none. */
    speaker: SlugSchema.optional(),
    text: z.string().min(1),
  })
  .strict();
export type ScriptBlock = z.infer<typeof ScriptBlockSchema>;

/**
 * Scenes and shots (master spec §2.3.4, §9).
 *
 * A scene file is authored structure only. Which take a shot currently uses is operational
 * state and lives in `selections.json`, never in the scene file (§2.3.7) — the §2.3.4 example
 * predates that correction. Putting selection inside the scene would make accepting a take
 * mutate a gated entity.
 */

export const ShotAudioSchema = z
  .object({
    /** "vo" | "dialogue" | "sfx" | "silence" — display vocabulary owned by SPEC-012; "music" is sung (issue 3186). */
    kind: z
      .string()
      .min(1)
      .describe("dialogue, vo, sfx, silence, or music when the speaker (else the first character cited) sings the production's song: in a production with a song, that shot's slice of it is sent for lip sync."),
    speaker: SlugSchema.optional(),
    line: z.string().optional(),
    /** Turn 97 (14d, Sound): the bed under the line and the hits beside it. Free text, optional. */
    ambience: z.string().optional(),
    effects: z.string().optional(),
    /**
     * Issue 3186: `false` keeps a shot whose sound is the song (`kind` "music") from singing to
     * it. A sax player's hands or a dancer's feet are music too, and a mouth synced to the vocal
     * over them is the one thing that shot must not do. Absent means it sings.
     */
    lipSync: z
      .boolean()
      .optional()
      .describe("false: this shot's sound is the song but nobody in it sings, so no slice of the song is sent for lip sync. Leave it out for a singer's shot."),
  })
  .strict();
export type ShotAudio = z.infer<typeof ShotAudioSchema>;

/** The sound kinds that mean the shot's singer sings the song (issue 3186). Display words, any case. */
const SUNG_KINDS = new Set(["music", "song", "sung", "singing", "sings", "lip-sync", "lipsync"]);

/**
 * Whether a shot sings to the production's song (issue 3186): its sound is the song and it has
 * not opted out. Who sings is the shot's speaker, else the first character it cites; that is the
 * caller's to resolve, because only it holds the sheets.
 */
export function shotSingsToSong(shot: Pick<Shot, "audio">): boolean {
  const audio = shot.audio;
  return audio !== undefined && SUNG_KINDS.has(audio.kind.trim().toLowerCase()) && audio.lipSync !== false;
}

/**
 * The structured camera (turn 97, 14d). One shape serves two places: a scene's `defaults`,
 * which every shot inherits, and a shot's `framing`, where a present field IS the override —
 * absence inherits, so no stored flag can disagree with the value (the covers-digest rule
 * applied to camera). Values are display vocabulary (SPEC-012 owns the words); the shape only
 * says they are strings, so a new size or movement never needs a schema change. Every field
 * optional and the object itself optional: a scene written before turn 97 parses unchanged —
 * this schema is the read path, and a `.min()` here deletes scenes from worlds on disk.
 */
export const ShotFramingSchema = z
  .object({
    size: z.string().optional(),
    angle: z.string().optional(),
    lens: z.string().optional(),
    focus: z.string().optional(),
    movement: z.string().optional(),
    pace: z.string().optional(),
    lighting: z.string().optional(),
    timeOfDay: z.string().optional(),
    /** grade & texture — one free-text line, not a taxonomy. */
    grade: z.string().optional(),
  })
  .strict();
export type ShotFraming = z.infer<typeof ShotFramingSchema>;

/**
 * The Stage: where the camera is and how it moves, blocked out on a greybox previs in metres
 * and seconds (the scene workspace's Stage tab). Authored ON the shot because the camera move
 * is a shot decision — one owner, versioned with the scene, restorable with it — and every
 * number here is one the prompt can state.
 *
 * World metres, +Y up; a figure faces +Z until it walks. An anchored key's `p` and `l` are
 * OFFSETS from that subject rather than world positions, so lengthening a walk moves every
 * key with it and none has to be re-authored. Aim is its own channel: `track` follows a
 * subject live at height `l[1]`, which is how a camera swinging round a walking figure keeps
 * them centred without a key per step.
 *
 * Nothing here is required beyond identity: this is the read path, and a `.min()` on the key
 * list would delete a hand-edited scene from a world on disk.
 */
/**
 * A camera key in words (issue 1820, design turn 229a): who the frame is on, how big, from what
 * angle and which side, through which lens. stage-framing.ts resolves them to p/l; the words are
 * kept so a retime or a new lens resolves them again, and a hand edit that moves the key drops them.
 */
export const STAGE_FRAME_SIZES = ["extreme wide", "wide", "medium", "medium close-up", "close-up", "extreme close-up"] as const;
export const StageFrameWordsSchema = z
  .object({
    subject: SlugSchema,
    size: z.enum(STAGE_FRAME_SIZES),
    angle: z.enum(["eye", "low", "high", "top"]),
    side: z.enum(["front", "behind", "left", "right", "over"]),
    /** Over whose shoulder, for side "over". */
    over: SlugSchema.optional(),
    /** The lens the framing is solved through; absent is the shot's. */
    focalMm: z.number().finite().positive().max(1000).optional(),
    /** The aspect it was solved at, so a retime solves it the same way. */
    aspect: z.string().min(1).max(20).optional(),
  })
  .strict();
export type StageFrameWords = z.infer<typeof StageFrameWordsSchema>;

export const StagingKeySchema = z
  .object({
    /** Seconds from the shot's start. */
    t: z.number().min(0),
    /** Camera position — world metres, or an offset from `anchor`. */
    p: z.tuple([z.number(), z.number(), z.number()]),
    /** Where the lens points — world metres, or an offset from `anchor`. */
    l: z.tuple([z.number(), z.number(), z.number()]),
    anchorSpace: z.enum(["world", "local"]).optional(),
    roll: z.number().finite().min(-180).max(180).optional(),
    focalMm: z.number().finite().positive().max(1000).optional(),
    /** The cast sheet the position rides with. */
    anchor: SlugSchema.optional(),
    /** The cast sheet the aim follows live. */
    track: SlugSchema.optional(),
    /** Ease into a camera rest; ignored at passing keys. */
    easeIn: z.number().min(0).max(1).optional().describe("Decelerating into a camera rest; ignored at passing keys."),
    /** Ease away from a camera rest; ignored at passing keys. */
    easeOut: z.number().min(0).max(1).optional().describe("Accelerating away from a camera rest; ignored at passing keys."),
    frame: StageFrameWordsSchema.optional(),
  })
  .strict();
export type StagingKey = z.infer<typeof StagingKeySchema>;

export const StagingFigureSchema = z
  .object({
    sheetId: SlugSchema,
    x: z.number(),
    z: z.number(),
    parent: SlugSchema.optional(),
    facing: z.number().finite().optional(),
    y: z.number().finite().optional(),
    height: z.number().finite().positive().max(20).optional(),
    /** Static greybox posture; absent is standing. */
    pose: z.enum(["sit", "lie"]).optional(),
    /** Where the figure ends the shot; absent holds still. */
    to: z.tuple([z.number(), z.number()]).optional(),
  })
  .strict()
  .superRefine((figure, context) => {
    if (figure.pose !== undefined && figure.to !== undefined) {
      context.addIssue({ code: "custom", message: "a seated or lying figure cannot also walk" });
    }
  });
export type StagingFigure = z.infer<typeof StagingFigureSchema>;

/**
 * A set kit item (issue 1819, design turn 229e): one entry that expands into primitives
 * (stage-kit.ts). Its x/z/y/w/h/d/rotation place and size the whole item; these fields say what
 * it is and, for a room, which sides are open and where its doors and windows are.
 */
export const STAGE_KIT_KINDS = ["room", "doorway", "window", "stairs", "counter", "booth", "table", "armchair", "sofa", "bed", "planter", "tree", "lamp", "car", "street", "facade"] as const;
type StageSide = "front" | "back" | "left" | "right";
// The kit, the set, its light and the atmosphere are spelled out and annotated (TS7056): inferred,
// they ride into every frame, event and card that carries a scene, and the engine's declaration
// bundle refused the arke-actions registry as too long to serialize once the look grew them.
export interface StageKit {
  kind: (typeof STAGE_KIT_KINDS)[number];
  open?: StageSide[] | undefined;
  ceiling?: boolean | undefined;
  openings?: Array<{ wall: StageSide; kind: "door" | "window" | "glass"; at: number; w: number; h: number; sill?: number | undefined }> | undefined;
  seats?: number | undefined;
  steps?: number | undefined;
}
export const StageKitSchema: z.ZodType<StageKit, z.ZodTypeDef, unknown> = z
  .object({
    kind: z.enum(STAGE_KIT_KINDS),
    /** A room's sides with no wall, so the camera can stand outside it. */
    open: z.array(z.enum(["front", "back", "left", "right"])).max(4).optional(),
    ceiling: z.boolean().optional(),
    /** Doors and windows cut into a room's walls; `at` is metres along the wall from its centre. */
    openings: z
      .array(
        z.object({
          wall: z.enum(["front", "back", "left", "right"]),
          kind: z.enum(["door", "window", "glass"]),
          at: z.number().finite(),
          w: z.number().finite().positive().max(50),
          h: z.number().finite().positive().max(50),
          sill: z.number().finite().nonnegative().max(50).optional(),
        }).strict(),
      )
      .max(12)
      .optional(),
    /** Chairs around a table. */
    seats: z.number().int().min(0).max(12).optional(),
    steps: z.number().int().min(2).max(40).optional(),
  })
  .strict();

/**
 * What a set or a kit part is made of, for the Lit look (issue 1825, design turn 229a/229e). The
 * renderer owns how each one looks; the world records only the word.
 */
export const STAGE_MATERIALS = ["plaster", "concrete", "stone", "marble", "wood", "metal", "glass", "fabric", "leather", "foliage", "pot", "lamp", "screen", "neon", "road", "paint", "grass", "water"] as const;
export const StageMaterialSchema = z.enum(STAGE_MATERIALS);
export type StageMaterial = z.infer<typeof StageMaterialSchema>;
const HexColourSchema = z.string().regex(/^#[0-9a-f]{6}$/i, "a colour is #rrggbb");

/** A practical light on the set (issue 1825, design turn 229e): a lamp, a neon, a window, the sun. */
export interface StageLight {
  name: string;
  kind: "point" | "spot" | "area" | "sun";
  colour: string;
  kelvin?: number | undefined;
  strength: number;
  reach?: number | undefined;
  shadow?: boolean | undefined;
  x: number;
  y: number;
  z: number;
  aim?: string | [number, number, number] | undefined;
}
export const StageLightSchema: z.ZodType<StageLight, z.ZodTypeDef, unknown> = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["point", "spot", "area", "sun"]),
    colour: HexColourSchema,
    /** Colour temperature the colour was chosen from, kept so the form can say it. */
    kelvin: z.number().int().min(1000).max(20000).optional(),
    strength: z.number().finite().min(0).max(500),
    /** How far the light carries, metres; absent is unlimited. */
    reach: z.number().finite().positive().max(500).optional(),
    shadow: z.boolean().optional(),
    x: z.number().finite(),
    y: z.number().finite(),
    z: z.number().finite(),
    /** Where a spot, area light or the sun points; a set's name or a point. */
    aim: z.union([z.string().min(1).max(80), z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])]).optional(),
  })
  .strict();

/** The scene's time, sky, haze and shading for the Lit look (issue 1825). */
export interface SceneAtmosphere {
  time?: "day" | "dusk" | "night" | "interior" | undefined;
  sky?: "clear" | "overcast" | "night-city" | "studio" | undefined;
  haze?: number | undefined;
  shading?: "soft" | "off" | undefined;
}
export const SceneAtmosphereSchema: z.ZodType<SceneAtmosphere, z.ZodTypeDef, unknown> = z
  .object({
    time: z.enum(["day", "dusk", "night", "interior"]).optional(),
    sky: z.enum(["clear", "overcast", "night-city", "studio"]).optional(),
    haze: z.number().finite().min(0).max(0.2).optional(),
    shading: z.enum(["soft", "off"]).optional(),
  })
  .strict();

/** Set massing: a translucent box, named so the label reads on the floor. */
export interface StagingSet {
  name: string;
  shape?: "box" | "sphere" | "cylinder" | "mesh" | undefined;
  group?: string | undefined;
  vertices?: Array<[number, number, number]> | undefined;
  triangles?: number[] | undefined;
  y?: number | undefined;
  rotation?: [number, number, number] | undefined;
  solid?: boolean | undefined;
  kit?: StageKit | undefined;
  material?: StageMaterial | undefined;
  surfaces?: Record<string, StageMaterial> | undefined;
  colour?: string | undefined;
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
}
export const StagingSetSchema: z.ZodType<StagingSet, z.ZodTypeDef, unknown> = z
  .object({
    name: z.string().min(1),
    shape: z.enum(["box", "sphere", "cylinder", "mesh"]).optional(),
    group: SlugSchema.optional(),
    vertices: z.array(z.tuple([z.number().finite(),z.number().finite(),z.number().finite()])).min(3).max(2048).optional(),
    triangles: z.array(z.number().int().nonnegative()).min(3).max(12288).optional(),
    y: z.number().finite().optional(),
    rotation: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
    solid: z.boolean().optional(),
    kit: StageKitSchema.optional(),
    /** A plain set's material, or a kit item's default for parts its surfaces do not name (issue 1825). */
    material: StageMaterialSchema.optional(),
    /** A kit item's materials by part surface ("floor", "glass") or wall ("right wall"). */
    surfaces: z.record(z.string().min(1).max(40), StageMaterialSchema).refine((value) => Object.keys(value).length <= 16, "at most 16 surfaces").optional(),
    colour: HexColourSchema.optional(),
    x: z.number(),
    z: z.number(),
    w: z.number(),
    h: z.number(),
    d: z.number(),
  })
  .strict();

/**
 * The location plate (issue 1818, design turn 229c): a picture of the empty place the set is
 * built from. The build reads it as the authority on layout, matches one shot's opening camera
 * to it, and it can ride to the generator as the first image so the blockout and the location
 * reference agree about where the door is. A world file (a location sheet's picture) or an
 * artifact, pinned by hash so a replaced picture reads as a different plate.
 */
export const ScenePlateSchema = z
  .object({
    source: z.discriminatedUnion("source", [
      z.object({ source: z.literal("artifact"), artifactId: ArtifactIdSchema, hash: Sha256Schema }).strict(),
      z.object({ source: z.literal("world-file"), path: WorldFilePathSchema, hash: Sha256Schema }).strict(),
    ]),
    /** What the place is called on the Stage and in the prompt ("Lobby"). */
    label: z.string().trim().min(1).max(80),
    /** The shot whose opening camera the plate was taken from. */
    shotId: ShotIdSchema.optional(),
    /** Where the plate's camera stood, as the build estimated it; the plate form edits lens and horizon. */
    camera: z
      .object({
        p: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
        l: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
        focalMm: z.number().finite().positive().max(1000),
      })
      .strict()
      .optional(),
    /** Absent rides: the plate goes to the generator as Image 1. */
    rides: z.boolean().optional(),
  })
  .strict();
export type ScenePlate = z.infer<typeof ScenePlateSchema>;

/** Cast marks and set massing shared by every camera that covers this scene action. */
export const SceneBlockingSchema = z
  .object({
    version: z.number().int().min(1),
    cast: z.array(StagingFigureSchema),
    sets: z.array(StagingSetSchema),
    plate: ScenePlateSchema.optional(),
    lights: z.array(StageLightSchema).max(24).optional(),
    atmosphere: SceneAtmosphereSchema.optional(),
  })
  .strict();
export type SceneBlocking = z.infer<typeof SceneBlockingSchema>;

export const StageRigSchema = z.enum(["sticks", "dolly", "steadicam", "handheld", "crane", "drone", "car-mount"]);
export type StageRig = z.infer<typeof StageRigSchema>;

export const StageGaitSchema = z.enum(["walk", "jog", "run"]);
export type StageGait = z.infer<typeof StageGaitSchema>;

/**
 * What a figure is doing at a mark (issue 1821, design turn 229d). Stand, sit and lie are the
 * postures the Stage always had; the rest are the actions scripts ask for. The jointed figure
 * draws each by name; Greybox's capsules fall back to the nearest of the three.
 */
export const STAGE_POSES = ["stand", "sit", "lie", "lean-on", "reach", "point", "wipe", "crouch", "stumble", "fall", "arms-crossed", "phone", "carry", "hands-on-hips"] as const;
export const StagePoseSchema = z.enum(STAGE_POSES);
export type StagePose = z.infer<typeof StagePoseSchema>;

/** A hand put on someone or something at a mark: the figure's arm reaches it by IK. */
export const StageContactSchema = z
  .object({
    side: z.enum(["left", "right", "both"]),
    /** A cast sheet or a set's name. */
    on: z.string().min(1).max(80),
    /** Which part of a figure; a set is touched on its top. */
    part: z.enum(["left shoulder", "right shoulder", "head", "hand", "waist"]).optional(),
  })
  .strict();
export type StageContact = z.infer<typeof StageContactSchema>;

export const StagePerformanceKeySchema = z.object({
  t: z.number().finite().nonnegative(), x: z.number().finite(), z: z.number().finite(),
  gait: StageGaitSchema.optional(),
  easeIn: z.number().min(0).max(.5).optional(),
  easeOut: z.number().min(0).max(.5).optional(),
  hold: z.number().finite().nonnegative().optional(),
  y: z.number().finite().optional(), facing: z.number().finite().optional(),
  pose: StagePoseSchema.optional(),
  hand: StageContactSchema.optional(),
  /** Who or what the figure looks at: a cast sheet or a set's name. */
  look: z.string().min(1).max(80).optional(),
}).strict();
export type StagePerformanceKey = z.infer<typeof StagePerformanceKeySchema>;
export const StagePerformanceSchema = z.object({
  sheetId: SlugSchema, keys: z.array(StagePerformanceKeySchema).min(1).max(120),
}).strict();
export type StagePerformance = z.infer<typeof StagePerformanceSchema>;
export const StageObjectMotionSchema = z.object({
  group: SlugSchema,
  maxSpeed: z.number().finite().positive().optional(),
  keys: z.array(z.object({ t: z.number().finite().nonnegative(), p: z.tuple([z.number().finite(),z.number().finite(),z.number().finite()]), rotation: z.tuple([z.number().finite(),z.number().finite(),z.number().finite()]).optional(), easeIn: z.number().min(0).max(1).optional(), easeOut: z.number().min(0).max(1).optional() }).strict()).min(1).max(120),
}).strict();
export type StageObjectMotion = z.infer<typeof StageObjectMotionSchema>;
export const StageAuthorshipSchema = z.object({
  sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  instruction: z.string().max(4000).optional(),
  model: z.string().min(1), sourceVersion: z.number().int().positive(),
  assumptions: z.array(z.string().max(1000)).max(20),
  assessment: z.string().max(4000), inspectedFrames: z.number().int().nonnegative().max(24),
}).strict();

const ShotRigShape = {
  objectMotions: z.array(StageObjectMotionSchema).max(30).optional(),
  performances: z.array(StagePerformanceSchema).max(30).optional(),
  authorship: StageAuthorshipSchema.optional(),
  rig: StageRigSchema.optional(),
  seed: z.number().int().min(0).optional(),
  rigIntensity: z.number().min(0).max(2).optional(),
  /**
   * The place's camera position this shot's camera started from (design turn 285, issue 2302), by
   * its number on the place's plan. The camera is still the shot's keys: a shot that moves them
   * has nudged it, and the position stays where the place keeps it.
   */
  position: z.number().int().min(1).optional(),
};

const ShotBlockingOverrideShape = {
  /** Present together only when this shot deliberately overrides the scene blocking. */
  cast: z.array(StagingFigureSchema).optional(),
  sets: z.array(StagingSetSchema).optional(),
};

/** The editable half of shot staging; versions and output pins are coordinator-owned. */
export const ShotStageEditSchema = z
  .object({ ...ShotBlockingOverrideShape, ...ShotRigShape, keys: z.array(StagingKeySchema) })
  .strict()
  .superRefine((value, context) => {
    if ((value.cast === undefined) !== (value.sets === undefined)) {
      context.addIssue({ code: "custom", message: "cast and sets must both be present for a shot blocking override" });
    }
  });
export type ShotStageEdit = z.infer<typeof ShotStageEditSchema>;

/** Additional views filed with a playblast (issue 1043); opening remains its structural frame. */
export const StageReferenceFrameSchema = z.object({
  kind: z.enum(["last", "key", "overview"]),
  at: z.number().finite().nonnegative(),
}).strict();
export type StageReferenceFrame = z.infer<typeof StageReferenceFrameSchema>;

export const ShotStagingSchema = z
  .object({
    /** Counted up on every Keep, so a filed playblast can say which staging it was rendered from. */
    version: z.number().int().min(1),
    ...ShotBlockingOverrideShape,
    ...ShotRigShape,
    keys: z.array(StagingKeySchema),
    /**
      * The playblast and reference images filed from this staging, and what they were rendered from:
      * the staging version and the shot length, lens and aspect. A pin that disagrees with any of
      * them is stale — the files still exist, they just no longer show this shot.
     */
    playblast: z
      .object({
        evaluatorVersion: z.number().int().positive().optional(),
        sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        artifactId: ArtifactIdSchema,
        openingFrameArtifactId: ArtifactIdSchema.optional(),
        referenceFrames: z.array(StageReferenceFrameSchema.extend({ artifactId: ArtifactIdSchema })).optional(),
        version: z.number().int().min(1),
        durationSec: z.number().positive().optional(),
        aspect: z.string().min(1).optional(),
        lens: z.string().optional(),
        rig: StageRigSchema.optional(),
        seed: z.number().int().min(0).optional(),
        rigIntensity: z.number().min(0).max(2).optional(),
        /** The look the playblast was exported in (issue 1825); absent is Greybox, as every older one was. */
        look: z.enum(["greybox", "lit", "plate"]).optional(),
        /** Absent on legacy shot-owned pins; inherited pins name the shared block they depict. */
        blocking: z.discriminatedUnion("owner", [
          z.object({ owner: z.literal("scene"), version: z.number().int().min(1).nullable() }).strict(),
          z.object({
            owner: z.literal("shot"),
            /**
             * A Lit or Plate playblast of a shot's own marks still shows the scene's lights,
             * atmosphere and plate: the scene blocking version it was drawn under (issue 1825).
             */
            sceneVersion: z.number().int().min(1).nullable().optional(),
          }).strict(),
        ]).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.cast === undefined) !== (value.sets === undefined)) {
      context.addIssue({ code: "custom", message: "cast and sets must both be present for a shot blocking override" });
    }
  });
export type ShotStaging = z.infer<typeof ShotStagingSchema>;

/**
 * The title a shot is born with. A title cannot be blank on disk, so this literal is how "no
 * title yet" is stored — which means prompt assembly has to know it, or the words `Untitled
 * shot.` reach the image model as content on every shot nobody has named (issue 910).
 */
export const UNTITLED_SHOT = "Untitled shot";

export const ShotSchema = z
  .object({
    visualFacts: ShotVisualFactsSchema.optional(),
    id: ShotIdSchema,
    number: z.number().int().min(1),
    title: z.string().min(1),
    /** `@slug` tokens are live sheet references, resolved at prompt assembly (§2.3.4). */
    description: z.string(),
    /**
     * Working notes on the shot (design turn 143). The person's, first: prompt assembly reads
     * the shot's named fields and never this one, so a note is not spliced into an image or
     * video prompt. A model that is handed the whole shot — World Chat's scene reads, Stage
     * construction — sees the note with the rest of it, which is the point of a note Arke can
     * act on; it is not a private field.
     */
    notes: z.string().optional(),
    camera: z.string().optional(),
    audio: ShotAudioSchema.optional(),
    durationSec: z.number().positive().optional(),
    /** Turn 97 (14d): how it should feel. The prompt asks the model to infer only unset camera choices. */
    intent: z.string().optional(),
    /**
     * How the people in the shot play it (issue 3449). Midnight Kitchen, a feature's third chapter,
     * went to the model as seventy-five shots with nowhere to say it: they said where hands stayed
     * ("hands at his sides", twenty-one times) and that "neither moves" (twenty-four), never what
     * anyone wanted or felt, and the takes stood still and smiled through a hurt line. Sent in a
     * clip's prompt and never a still's, which cannot play a change; a prompt edited by hand owns
     * its own words, as it does the intent's. Unbounded here because this is the read path.
     */
    performance: z
      .string()
      .optional()
      .describe("How the people in this shot play it: what each wants in this beat, what they feel and how it changes, and what the body does on which words. Behaviour, not mood words."),
    /** Turn 97 (14d): timing beats — `span` is a label ("0–3s"), not a machine timeline. */
    beats: z
      .array(z.object({ span: z.string().min(1), text: z.string().min(1) }).strict())
      .optional(),
    /** Turn 97 (14d): the structured camera. A present field overrides the scene's `defaults`. */
    framing: ShotFramingSchema.optional(),
    /** The blocked-out camera move and cast positions (the Stage), where the shot has been staged. */
    staging: ShotStagingSchema.optional(),
    /**
     * The prop states this shot cites (design turn 105, `stateOwner: shot-or-dispatch`; issue
     * 536). The shot's own control is the one durable value: what it stores is what the next
     * dispatch reads, and the first shot whose entry changes IS the transition. A cited prop with
     * no entry resolves as unresolved — never the previous shot's state, never a guess.
     */
    propStates: z.array(z.object({ propId: PropIdSchema, stateId: PropStateIdSchema }).strict()).optional(),
    /**
     * What each cited character wears in this shot (issue 3178): a costume look of their kit, by
     * id. A music video's section intercuts story moments that each have their own clothes, and a
     * look attached to the scene or production put Ade in one suit through all of them. The
     * narrowest choice wins — this, then the scene's look, then the production's, then the main
     * photo (SPEC-044 R-8, SPEC-017 R-20) — and a look that has left the kit falls back to the
     * next and is named before money moves, never silently.
     */
    looks: z
      .array(z.object({ sheetId: SlugSchema, lookId: z.string().min(1).max(200) }).strict())
      .refine((looks) => new Set(looks.map((look) => look.sheetId)).size === looks.length, "one look per character")
      .optional()
      .describe("Per cited character, the costume look they wear in this shot: sheetId and a lookId from get_production's cast looks. Leave a character out to use the scene's or the production's look, else the main photo."),
    /**
     * Which view of a place this shot is seen from (issue 3367): one active view of a place the
     * shot is set in or cites, by the place's sheet and the view's id. A kitchen seen from its
     * doorway and the reverse from the hob are one place with two views, and every board sent the
     * place's establishing view, or the one view the scene chose as its plate, for both: the
     * reverse drew the wall behind the camera. Absent, a shot sends what it always sent. A view
     * the place's kit has since replaced, or no longer holds, leaves the choice stale; the cards
     * say so and dispatch refuses, rather than sending another picture in its place.
     */
    view: z
      .object({ location: SlugSchema, viewId: z.string().min(1).max(200) })
      .strict()
      .optional()
      .describe("Which view of a place this shot is seen from: location is the place's sheet id (the shot's own place, or one it cites) and viewId one of that place's view ids from get_production's places. Leave it out to send the scene's plate or the place's establishing view."),
    /**
     * Turn 97 (14d): continuity said plainly. `openOnPrevious` is issue 154's boundary frame as
     * an authored decision, and since issue 851 it is the decision: accepting a take still cuts
     * the still and files it onto the next shot, but the dispatch opens on it only where the
     * shot asked. Default off (SPEC-019 R-50's reasoning — most cuts are cuts), because a frame
     * displaces the cast sheets on every reference-capable route, and an unopposed run of
     * accepts otherwise walks a recurring face off its own reference a shot at a time. A frame
     * the shot was given rather than chained onto it is unaffected (SPEC-036 R-20).
     *
     * Where the shot's clip is made from references (`clipsFrom`), it opens on the shot before a
     * second way (issue 3450): that shot's last frame rides as one more picture, sent first,
     * beside the cast's and the place's, and nothing steps aside. A film's chapter made from the
     * same pictures clip after clip, with nothing passed across a join, jumped people and props
     * at nine joins of sixteen. The frame carries who is where and what each holds; the pictures
     * still carry the faces, so no face walks off its reference.
     *
     * `keepOut` is the negative half of the same promise.
     */
    continuity: z
      .object({
        openOnPrevious: z.boolean().optional(),
        keepOut: z.string().optional(),
        /**
         * This shot extends the predecessor's footage rather than opening on a still cut out of
         * it (SPEC-019 R-50, T-31). The stronger form of `openOnPrevious` and deliberately its
         * neighbour: a frame keeps the composition and loses the motion, the momentum and the
         * audio running underneath, which is the whole reason continuation exists.
         *
         * Opt-in per shot, never a default (R-50). Most cuts are cuts — consecutive shots are
         * usually discontinuous, and extending across one fights the edit rather than serving
         * it. Declaring it is not the same as getting it: where the predecessor has no accepted
         * take, or its take was itself continued, the plan names the refusal (R-51, R-52).
         */
        continuesPrevious: z.boolean().optional(),
        /**
         * What this shot's clip is made from, where it differs from the production's
         * `clipsFrom` (issue 3185). Absent follows the production. `references` sends no start
         * frame and chains no pass behind the previous one's; `frames` keeps today's behaviour
         * for a shot in a production that makes its clips from references. A `references` shot
         * that sets `openOnPrevious` sends the shot before's last frame as a picture (issue 3450).
         */
        clipsFrom: z
          .enum(["frames", "references"])
          .optional()
          .describe("What this shot's clip is made from when it differs from the production's: references (no start frame, the cast and place pictures ride) or frames. Leave it out to follow the production."),
      })
      .strict()
      .optional(),
    /**
     * Where everyone and everything in the shot is as it opens and as it ends (issue 3453): a line
     * a person or prop, opening on its @mention, then where it is and what it holds. A film's
     * chapter planned one clip to leave a woman leaning on a man's arm at the hob and the next to
     * open on her across the room, setting her clutch down at the far end of the island. The jump
     * was in the plan's words before any clip was made, and nothing set where one shot leaves
     * everyone beside where the next finds them. The checks before the shot do, at every cut
     * (`beforeShotChecks`); `jump` says the shot opens later or elsewhere on purpose. Never sent in
     * a prompt: the description is what is drawn, and this is what it is checked against.
     *
     * Its own field and not `continuity`'s: a scene command replaces a field whole, and the notes
     * written on every shot would have carried away a shot's clip choice and its last frame.
     * Unbounded here because this is the read path.
     */
    whereabouts: z
      .object({ opens: z.string().optional(), ends: z.string().optional(), jump: z.boolean().optional() })
      .strict()
      .optional()
      .describe("Where each person and prop is as the shot opens and as it ends: opens and ends, a line each, opening on the @mention (\"@maren-kest at the rail, the lamp in her hand\"). An opening is the shot before's ending, word for word, unless the cut jumps; then jump: true."),
    /**
     * Script coverage (SPEC-023 R-13): the block ids this shot covers, each with the sha256 of
     * the block text at citation time. A digest mismatch derives "covers text that changed"; a
     * missing block derives "covers nothing" — derived, never stored as status.
     */
    covers: z
      .array(z.object({ blockId: z.string().min(1), textDigest: Sha256Schema }).strict())
      .optional(),
    /**
     * How the shot plays as a visual novel's beat (turn 174): how it moves on, how its picture
     * moves, and whether it keeps the picture before it instead of showing its own. Read only
     * where the production plays as beats; a film ignores it. Every field is optional, so a
     * beat nobody has touched plays on the defaults (`BEAT_DEFAULTS`).
     */
    beat: z
      .object({
        /**
         * `voice`: after the line — its voice, or its reading time; `hold`: after `holdSec`.
         * `tap` is still read — never tightened away — and plays as `voice` (turn 246).
         */
        advance: z.enum(["voice", "tap", "hold"]).optional(),
        holdSec: z.number().positive().max(60).optional(),
        /** A slow push into the picture, a drift across it, or a still picture. */
        motion: z.enum(["push", "drift", "none"]).optional(),
        /** Show the picture of the beat before; this shot's own picture, if any, is not shown. */
        samePicture: z.boolean().optional(),
      })
      .strict()
      .optional(),
    /**
     * An edited prompt, stored as an override, never a replacement (SPEC-012 R-15, D6): the
     * assembled form stays derivable, Reset stays possible, and the recorded sheet versions
     * are what make override staleness computable (R-16, D7).
     */
    promptOverride: z
      .object({
        text: z.string().min(1),
        /** A video prompt must not become the prompt for its storyboard still. */
        capability: z.enum(["image", "video"]).optional(),
        /** Cited sheet versions at the moment of the edit. */
        sheetVersions: z.record(SlugSchema, z.number().int().min(1)),
      })
      .strict()
      .optional(),
  })
  .strict();
export type Shot = z.infer<typeof ShotSchema>;

export const SceneBoardSchema = z
  .object({
    version: z.number().int().min(1),
    compiledAt: IsoDateTimeSchema,
    image: z.string().min(1),
  })
  .strict();
export type SceneBoard = z.infer<typeof SceneBoardSchema>;

/**
 * A storyboard drawn to be a *reference* (SPEC-019 R-22..R-25, R-27).
 *
 * Distinct from `board`, which compiles selected frames for review. This one is generated to be
 * read by a video model — line art, no text, capped panels — and it is production output, so it
 * lives beside the board rather than inside the authored record proper.
 */
export const SceneStoryboardSchema = z
  .object({
    /** Filename within the production's storyboard directory; doubles as its identity. */
    file: z.string().min(1),
    /**
     * The scene version the panels were drawn from (R-27). A board outlives the description it
     * was drawn from, and an edited shot beside an unredrawn panel is the contradiction R-24
     * exists to prevent — so the version travels with the board and staleness is computable.
     */
    sceneVersion: z.number().int().min(1),
    /** The shots this board actually covers, in order — the excess over the cap is not drawn. */
    panels: z.array(ShotIdSchema),
    /**
     * The delivery aspect the panels were drawn at (issue 389). Absent means drawn before
     * aspect reached storyboards — which was always landscape, so staleness against a vertical
     * production is computable for those boards too.
     */
    aspect: z.string().min(1).optional(),
    drawnAt: IsoDateTimeSchema,
    /** The job that drew it, so its cost is findable in the ledger (R-25). */
    sourceJobId: z.string().min(1),
    /**
     * Accepted before it may steer a generation (R-25). Lands false: the accept gate is what
     * decides which images drive generation, and a board nobody looked at silently steering a
     * scene is that gate inverted.
     */
    accepted: z.boolean(),
    acceptedAt: IsoDateTimeSchema.optional(),
  })
  .strict();
export type SceneStoryboard = z.infer<typeof SceneStoryboardSchema>;

/**
 * Every scene field except its structural authority — the shared half of SPEC-029 R-1's
 * two-arm read union. `SceneSchema` below closes it with legacy `shots[]`; `GraphSceneSchema`
 * (scene-flow.ts) closes it with `flow`. One shape object, two schemas: the arms cannot drift,
 * because apart from the structural field there is nothing to drift — every other field keeps
 * its identity, owner, optionality, and meaning in both.
 */
/**
 * What a character in the scene brings as a voice (SPEC-044 R-7): the kit's designated sample,
 * or one read made for this scene, by its immutable id and full hash. Absent means the sample.
 */
export const SceneVoiceChoiceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sample") }).strict(),
  // `prefixedIdSchema("pf")` rather than PerformanceIdSchema: performance.ts reaches this file
  // through scene-flow.ts, so importing it back here is a cycle that resolves as a TDZ crash.
  z.object({ kind: z.literal("performance"), performanceId: prefixedIdSchema("pf"), hash: FullSha256Schema }).strict(),
]);
export type SceneVoiceChoice = z.infer<typeof SceneVoiceChoiceSchema>;

/**
 * A member of the scene's cast (SPEC-044 R-6..R-8). `added` marks someone put in the scene by
 * hand rather than cited by a shot; a member held only for its choices has no `added`. The look
 * is not here: it is the kit look attached to this scene (SPEC-017 R-20), which the planner
 * already prefers, so a second record of it would only drift.
 */
export const SceneCastMemberSchema = z
  .object({ added: IsoDateTimeSchema.optional(), voice: SceneVoiceChoiceSchema.optional() })
  .strict();
export type SceneCastMember = z.infer<typeof SceneCastMemberSchema>;

export const SceneBaseShape = {
    id: SceneIdSchema,
    /**
     * The scene's stable birth number — identity, not position (issue #387). It names the scene
     * ("Scene 4"), keys its board image, and joins cut entries to lanes; it is never rewritten,
     * so nothing that embeds it ever moves. Display and cut sequence come from `order`.
     */
    number: z.number().int().min(1),
    /**
     * Explicit display order (issue #387; SPEC-012 D3's rule applied to scenes): mutable,
     * rewritten by reorder alone. Read through `sceneOrderValue` — absent falls back to the
     * birth number, so legacy scenes sort exactly as they always did.
     */
    order: z.number().int().min(1).optional(),
    slug: SlugSchema,
    title: z.string().min(1),
    /** Turn 97 (14c): the line under the title — edited on the page, read by prompt assembly. */
    synopsis: z.string().optional(),
    /** Scene lifecycle vocabulary is owned by SPEC-012; the shape validates, the value displays. */
    status: z.string().min(1),
    /** Scenes are cited (shots inherit, boards compile from them) so they are versioned (§2.4.1). */
    version: z.number().int().min(1),
    inherits: z
      .object({
        location: SlugSchema.optional(),
        timeOfDay: z.string().optional(),
        tone: z.string().optional(),
      })
      .strict()
      .optional(),
    /**
     * The stretch of the production's song this scene was planned for (issue 3100; SPEC-012
     * R-VSETUP-19), carried from setup. A plan, read by the scene's header and by the sections
     * marked from the scenes; the spine's anchors remain where its shots actually play.
     *
     * Optional, and absent means no place was planned — this schema is a read path, and every
     * scene ever written parses unchanged.
     */
    songWindow: SongWindowSchema.optional(),
    source: z.array(ScreenSourceCitationSchema).max(100).optional(),
    /**
     * The scene's cast by character sheet id (SPEC-044 R-6..R-8): who is in it beyond the names
     * its shots cite, and what each brings. Absent, the cast is the citations alone, every
     * member on its defaults, and nothing is written for that.
     */
    cast: z.record(SlugSchema, SceneCastMemberSchema).optional(),
    /** Turn 97 (14d): camera defaults every shot inherits — a shot's `framing` field wins. */
    defaults: ShotFramingSchema.optional(),
    /** The action and set shared by the scene's cameras; a shot may carry a complete override. */
    blocking: SceneBlockingSchema.optional(),
    /**
     * The authored board overrides (SPEC-035 R-4).
     *
     * Boards themselves are derived and never stored — packed live from the model's cap and
     * the continuity of the shots. What a person authors is only this: a **split** forcing a
     * board to begin at a shot, a **merge** suppressing the automatic break that would begin
     * one, and the consolidated prompt they have edited for a board.
     *
     * Keyed by shot id, never by ordinal, so reordering shots cannot silently move a seam.
     * An id naming no current shot is dropped where it is read rather than refused: shots are
     * deleted without ceremony, and a stale override is a no-op, not a broken scene.
     *
     * `splits` and `merges` are disjoint — a boundary cannot be both forced and suppressed —
     * and the writer keeps them so. A legacy record carrying an id in both reads as a split
     * with the merge dropped, because a dormant merge that wakes when a split is later cleared
     * would be a seam nobody chose.
     *
     * `prompts` key by the board's frozen member set, the only identity stable across a
     * repack: letters renumber and membership moves, so an entry whose members no longer match
     * a packed board is dropped at read and the prompt visibly returns to `auto` rather than
     * silently attaching to different shots.
     *
     * Optional, and absent means empty — this schema is a read path, and every scene ever
     * written parses unchanged.
     */
    boards: z
      .object({
        splits: z.array(ShotIdSchema),
        merges: z.array(ShotIdSchema),
        /**
         * How long each board's clip should run, in seconds, where that is shorter than the video
         * route allows (SPEC-035). The packer fills a board to this instead of the route's cap; a
         * shot longer than it stands alone rather than being refused, and a target at or over the
         * cap changes nothing. Absent fills to the cap, as every scene before it did.
         */
        targetSec: z.number().positive().max(600).optional(),
        prompts: z
          .array(z.object({ members: z.array(ShotIdSchema).min(1), text: z.string().min(1) }).strict())
          .optional(),
        /**
         * A board's cut animatic (issue 1824, design turn 229g): its shots' cameras cut together over
         * the scene's shared action, filed and pinned like a playblast, keyed by the exact member
         * set as a board prompt is. Stale when any member's staging, length, lens or the aspect moved.
         */
        animatics: z
          .array(
            z
              .object({
                members: z.array(ShotIdSchema).min(2),
                artifactId: ArtifactIdSchema,
                openingFrameArtifactId: ArtifactIdSchema.optional(),
                sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
                /** Each member's staging as it was recorded, so staleness reads without a hash. */
                stagings: z.array(z.object({ shotId: ShotIdSchema, version: z.number().int().min(1), durationSec: z.number().positive(), lens: z.string() }).strict()).min(2),
                /**
                 * The scene blocking the board was drawn over: every blocking edit (marks, sets, the
                 * plate, lights and atmosphere) moves its version without touching a shot's staging.
                 */
                blockingVersion: z.number().int().min(1).nullable(),
                evaluatorVersion: z.number().int().positive(),
                durationSec: z.number().positive(),
                aspect: z.string().min(1),
                look: z.enum(["greybox", "lit", "plate"]).optional(),
              })
              .strict(),
          )
          .optional(),
      })
      .strict()
      .optional(),
    board: SceneBoardSchema.optional(),
    /** The reference storyboard drawn for this scene, when one has been (R-22). */
    storyboard: SceneStoryboardSchema.optional(),
    /**
     * The authoring skill this scene was drafted under (SPEC-019 R-19, R-21).
     *
     * Provenance, in the same spirit as a prompt override's recorded sheet versions: it explains
     * how the shots came to be written and is what R-21 compares against at dispatch, because
     * SPEC-008 R-21 lets any dispatch override the routed model — so a scene written for one
     * family can be sent to another without anything else noticing.
     *
     * Optional, and absent is an ordinary record rather than a missing one: a scene drafted by
     * hand, or under general guidance because the family ships no skill, simply has none.
     */
    draftedWith: z
      .object({
        skillId: z.string().min(1),
        version: z.number().int().min(1),
        family: z.string().min(1),
        /*
         * The models the skill was written for, when it named any (2026-08-23).
         *
         * The family alone answered the question while a family had one document. Now that a
         * skill can narrow — Seedance 2.5's guidance is about thirty-second sequences, 2.0's is
         * not — a scene drafted under the narrow one and sent to 2.0 matches on family and
         * mismatches on everything that matters. Optional and additive: this schema is a read
         * path, and every scene written before today parses unchanged.
         */
        models: z.array(z.string().min(1)).optional(),
      })
      .strict()
      .optional(),
    /**
     * The scene script (SPEC-023 R-13): ordered blocks with stable ids that shots cite by
     * digest. Optional — a script-less scene is an ordinary scene, and the board still works.
     */
    script: z
      .object({
        blocks: z.array(ScriptBlockSchema),
      })
      .strict()
      .optional(),
    /**
     * The scene's Score (design turns 291 and 292, epic 3511; `score-record.ts`): the moment
     * before, what each person wants and hides, the beats, each line's staves keyed by its block,
     * the set-ups, the locks and the sound. On the scene because a shot's Direction is the same
     * record: a stave written on a shot is the beat's. Optional, and absent means nothing has been
     * directed yet; this schema is a read path, and every scene written before it parses unchanged.
     */
    score: SceneScoreRecordSchema.optional(),
} as const;

/**
 * The legacy arm of SPEC-029 R-1's read union: `shots[]` owns both payload and order. Still
 * the only shape any writer produces and the shape every consumer reads — rollout step 3
 * (SPEC-029 §3.3) swaps the read path to `SceneRecordSchema` (scene-flow.ts) and moves ordered
 * consumers onto `linearizeSceneFlow`; until then this name keeps its historical meaning.
 */
export const SceneSchema = z.object({ ...SceneBaseShape, shots: z.array(ShotSchema) }).strict();
export type Scene = z.infer<typeof SceneSchema>;

/**
 * The one place a scene's effective order is read (issue #387): explicit `order` wins, the
 * stable birth `number` is the legacy fallback, and ties break by id so the sort is total and
 * deterministic everywhere it runs.
 */
export function sceneOrderValue(scene: Pick<Scene, "number" | "order">): number {
  return scene.order ?? scene.number;
}

/** Scenes in display/cut order — never by filename, never by mutating the input. */
export function sortScenes<T extends Pick<Scene, "number" | "order" | "id">>(scenes: readonly T[]): T[] {
  return [...scenes].sort(
    (a, b) => sceneOrderValue(a) - sceneOrderValue(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * The camera a shot actually shoots with (turn 97, 14d): its own `framing` over the scene's
 * `defaults`, field by field. A field present on the shot is an override by definition —
 * presence is the flag, so the answer can never disagree with the data.
 */
export function effectiveFraming(
  scene: Pick<Scene, "defaults">,
  shot: Pick<Shot, "framing">,
): ShotFraming {
  return { ...scene.defaults, ...shot.framing };
}

/**
 * Script coverage, derived (SPEC-023 R-13; turn 97's `Re-read` chip reads this).
 *
 * `digests` maps block id → `sha256:<hex>` of the block's current text. Stored digests may be
 * truncated (Sha256Schema allows 8–64 hex chars), so comparison is prefix-based on the shorter
 * of the two. Derived every time, stored nowhere — no flag can lie.
 */
export type ShotCoverage = "unlinked" | "fresh" | "changed" | "uncovered";

export function shotCoverage(
  shot: Pick<Shot, "covers">,
  digests: ReadonlyMap<string, string>,
): ShotCoverage {
  if (!shot.covers || shot.covers.length === 0) return "unlinked";
  let changed = false;
  for (const cover of shot.covers) {
    const current = digests.get(cover.blockId);
    // The cited block no longer exists: the shot covers nothing (R-13's second derivation).
    if (current === undefined) return "uncovered";
    const a = cover.textDigest.replace(/^sha256:/, "");
    const b = current.replace(/^sha256:/, "");
    const n = Math.min(a.length, b.length);
    if (n === 0 || a.slice(0, n) !== b.slice(0, n)) changed = true;
  }
  return changed ? "changed" : "fresh";
}

// ---------------------------------------------------------------------------
// Shot selection — productions/<p>/selections.json (§2.3.7). Operational, mutable.
// ---------------------------------------------------------------------------

export const ShotSelectionSchema = z
  .object({
    acceptedTakeId: TakeIdSchema.nullable().optional(),
    startFrameTakeId: TakeIdSchema.nullable().optional(),
    /**
     * The durable boundary still this shot opens on (issue 154): an image artifact cut from the
     * previous shot's accepted footage, with its own bytes, hash and extraction provenance.
     * `startFrameTakeId` above names footage and can only steer; this names a picture the
     * dispatch can actually send. Optional and nullable so every selections.json written before
     * boundary frames existed parses unchanged.
     */
    startFrameArtifactId: ArtifactIdSchema.nullable().optional(),
    /**
     * Where this shot starts inside its selected media (#253). Operational selection state, not
     * an edit to the take: the take is immutable and this says which part of it is being used.
     * Changing the selected take resets it to 0 — a trim measured against different footage is
     * a number that means nothing, and silently keeping it would cut into the wrong frame.
     */
    trimInSec: z.number().min(0).default(0),
  })
  .strict();
export type ShotSelection = z.infer<typeof ShotSelectionSchema>;

export const SelectionsSchema = z.record(ShotIdSchema, ShotSelectionSchema);
export type Selections = z.infer<typeof SelectionsSchema>;

/**
 * Does this shot open on a picture it was given, rather than one chained onto it (SPEC-036 R-20)?
 *
 * The frame slot answers one question — what this shot opens on — and two things write it. A
 * frame run, or a still accepted by hand, files *this shot's own* picture there. The continuity
 * chain files the *previous* shot's boundary still there when its take is accepted, so a cut
 * can open where the last one ended.
 *
 * The author's own frame outranks the automatic seed, and that is what this predicate is for.
 * Without it, drawing every shot and then accepting takes one by one would silently replace
 * each following shot's drawn frame — the app quietly overruling a picture somebody chose,
 * exactly where the point of drawing first was to choose it. A shot that genuinely wants the
 * predecessor's footage says so with `continuity.continuesPrevious` (SPEC-019 R-50); it does
 * not arrive there through an accept it never asked for.
 *
 * Told apart by provenance already on the sidecar, never by a new flag: a boundary still
 * carries `boundaryExtraction` naming the take it was cut from, and a drawn frame does not.
 * Nothing stored can disagree with where the picture came from.
 */
/**
 * What a shot IS, in one word (SPEC-036 R-7, §2.5).
 *
 * Five states, derived and never stored: `needs attention` (nothing written to generate from),
 * `rendered` (a clip exists), `story` (written, unframed — a legitimate state and not an error),
 * `storyboard` (framed, but the script has moved on), `production-ready`. The precedence is
 * exhaustive and the order matters, so every surface that shows a chip — rows, completion, the
 * episode rollup — answers from this one function rather than inventing its own reading.
 *
 * `hasFrame` is deliberately the DISPATCHABLE question and not "is there a picture somewhere":
 * only a pinned image artifact resolves, because that is what the frame route can send. A
 * `startFrameTakeId` is continuity steering, not this shot's own frame, and offering
 * `production-ready` over something the dispatch cannot carry is the lie this exists to stop.
 *
 * A run failure never appears here: a failed attempt does not change what a shot HAS, so it
 * lives on the run strip and the report card instead.
 */
export type ShotCardState = "needs attention" | "story" | "storyboard" | "production-ready" | "rendered";

export function shotCardState(input: {
  blankScript: boolean;
  clipAccepted: boolean;
  hasFrame: boolean;
  coverage: ShotCoverage;
}): ShotCardState {
  if (input.blankScript) return "needs attention";
  if (input.clipAccepted) return "rendered";
  if (!input.hasFrame) return "story";
  if (input.coverage !== "fresh") return "storyboard";
  return "production-ready";
}

export function hasOwnFrame(
  selection: ShotSelection | undefined,
  artifacts: readonly { id: string; kind: string; boundaryExtraction?: unknown; supersedes?: string }[],
): boolean {
  const artifactId = selection?.startFrameArtifactId ?? null;
  if (artifactId === null) return false;
  const artifact = artifacts.find((candidate) => candidate.id === artifactId);
  return (
    artifact !== undefined &&
    artifact.kind === "image" &&
    artifact.boundaryExtraction === undefined &&
    !artifacts.some((candidate) => candidate.supersedes === artifactId)
  );
}

/** One authored fallback for planning, pricing, picture slots and display. */
export const DEFAULT_SHOT_SEC = 4;
export function resolvedAuthoredDuration(shot: { durationSec?: number }): number {
  return shot.durationSec ?? DEFAULT_SHOT_SEC;
}
