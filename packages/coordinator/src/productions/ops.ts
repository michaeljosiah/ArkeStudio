import { createHash } from "node:crypto";
import { artifactShortHash } from "../artifacts/short-hash.js";
import { readFile, stat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { containedWorldFilePath } from "../world/contained-file.js";
import {
  compilePasses,
  dramaSourceSnapshotPath,
  type ScreenSourceCitation,
  normalizeAspect,
  legacyFormatFor,
  newGraphScene,
  planScene,
  pickableSheets,
  productionShape,
  FILM_DIRECTION_CRAFT, FILM_RELEASE_TARGET_SCHEMA_VERSION,
  lookBrief,
  type ProductionLook,
  sceneDeleteBlockers,
  resolveMedium,
  ulid,
  type ArtifactSidecar,
  type ManifestModel,
  type ProductionBundle,
  type ProductionCreationPlan,
  type FrameRate,
  type ProductionFormat,
  type ProductionMedium,
  type ProposalSkill,
  EpisodeSchema,
  ProductionSchema,
  ProductionCreationPlanSchema,
  validateInitialContent,
  SceneRecordSchema,
  SeasonSchema,
  SeriesSchema,
  StoryOverviewSchema,
  StoryProgressSchema,
  storyProgressDay,
  type Episode,
  type Scene,
  type ScenePlan,
  type Season,
  type Series,
  type ProseStyle,
  type StoryOverview,
  type SceneRecord,
  type WorldBundle,
  type Capability,
  orderedShots,
  countWords,
  chapterManuscriptWords,
  ChapterFrontmatterSchema,
  type ChapterImplies,
  AudioDramaRecordSchema,
  DEFAULT_AUDIO_DRAMA_PLAN,
  EMPTY_MUSIC_RECORD,
  MUSIC_RECORD_FILE,
  MusicRecordSchema,
  musicKindOf,
  ComicSettingsSchema,
  DEFAULT_COMIC_SETTINGS,
} from "@arke-studio/contracts";
import { drawScaled, solidImage, type RgbaImage } from "../references/png.js";
import { decodePngAsync as decodePng, encodePngAsync as encodePng } from "../references/png-runner.js";
import { posterNameFor } from "../takes/poster.js";
import { atomicWriteFile } from "../world/atomic.js";
import { readChanges } from "../world/change-writer.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { sceneLookReleases } from "../references/kit.js";
import { slugify, uniqueSlug } from "../world/slug.js";
import { JsonFile, MarkdownFile, sha256 } from "../world/text-files.js";
import { AUDIO_DRAMA_SCHEMA_VERSION, CommitStaleError, MUSIC_SCHEMA_VERSION, type CommitFileInput, type CommitResult } from "../world/commit.js";
import { readSceneRecord } from "./scene-record.js";
import { WorldStateStaleError, type WorldStatePrecondition, type WorldStore } from "../world/store.js";
import type { EnqueueInput } from "../queue/dispatcher.js";

/**
 * Production operations (SPEC-012): a production is a lens, not a container (D1) — nothing
 * here copies a world entity; scenes and chapters cite by id and read through at dispatch.
 */

// ---------------------------------------------------------------------------
// Creation (R-1, R-2)
// ---------------------------------------------------------------------------

export interface CreateProductionInput {
  title: string;
  /** Legacy discriminator; consulted only when `medium` is absent (SPEC-023 R-1). */
  format?: ProductionFormat;
  medium?: ProductionMedium;
  /** The named format beneath the medium (SPEC-023 R-2), e.g. "microdrama". */
  productionKind?: string;
  /** The Series the first episodic season creates or joins (SPEC-023 R-9). */
  seriesTitle?: string;
  /** Delivery-profile values — concrete fields, never a discriminator (SPEC-023 R-3). */
  aspect?: string;
  frameRate?: FrameRate;
  defaults?: Season["defaults"];
  logline?: string;
  /** The production a Soundtrack is for (SPEC-060 R-3); music only. */
  soundtrackFor?: string;
  /** A graphic novel from the door's Start empty (turn 272): Panel by panel, with one chapter. */
  startEmpty?: boolean;
  /** Stamped on the commit's change lines so a redelivered request finds its commit (#384). */
  requestId?: string;
}

/** Fix every byte-affecting creation choice before a conversation card can be approved. */
export function planProductionCreation(
  bundle: WorldBundle,
  input: CreateProductionInput,
  at: string,
): ProductionCreationPlan {
  const productionId = uniqueSlug(input.title, "production", bundle.productions.map((production) => production.meta.id));
  const canonicalAspect = input.aspect !== undefined ? normalizeAspect(input.aspect) : undefined;
  if (input.aspect !== undefined && canonicalAspect === null) {
    throw new Error(`"${input.aspect}" is not an aspect — two numbers around a colon, like 9:16`);
  }
  const medium = resolveMedium({
    format: input.format ?? legacyFormatFor(input.medium ?? "video"),
    ...(input.medium !== undefined ? { medium: input.medium } : {}),
  });
  const format = legacyFormatFor(medium);
  const defaultShape = productionShape({ format });
  // Music is one of its three kinds and nothing else, and a soundtrack names the production it is
  // for (SPEC-060 R-1, R-3), as the dialog's own create says: World Chat's plan is held to both.
  const productionKind = medium === "music"
    ? musicKindOf({ kind: input.productionKind })
    : input.productionKind ?? (input.medium === "interactive-video" ? "interactive" : undefined);
  const soundtrackFor = medium === "music" && productionKind === "soundtrack" ? input.soundtrackFor : undefined;
  if (medium === "music" && productionKind === "soundtrack" && (soundtrackFor === undefined || !bundle.productions.some((production) => production.meta.id === soundtrackFor))) {
    throw new Error("A soundtrack is for one of this world's productions; choose which");
  }
  const carriesNewModel = medium !== defaultShape.medium ||
    (productionKind !== undefined && productionKind !== defaultShape.kind);
  const production = ProductionSchema.parse({
    id: productionId,
    format,
    ...(carriesNewModel ? { medium } : {}),
    ...(carriesNewModel && productionKind !== undefined ? { kind: productionKind } : {}),
    title: input.title,
    ...(input.logline !== undefined ? { logline: input.logline } : {}),
    status: "in-progress",
    ...(canonicalAspect ? { aspect: canonicalAspect } : {}),
    ...(input.frameRate !== undefined ? { frameRate: input.frameRate } : {}),
    created: at,
    updated: at,
  });
  const shape = productionShape(production);
  if (!shape.isEpisodic) {
    return {
      production,
      initialSeason: null,
      series: { operation: "none" },
      ...(shape.isMusic ? { music: soundtrackFor !== undefined ? { for: soundtrackFor } : {} } : {}),
    };
  }
  const initialSeason = SeasonSchema.parse({ version: 1, ...(input.defaults ? { defaults: input.defaults } : {}) });
  const seriesTitle = input.seriesTitle ?? input.title;
  const existing = bundle.series.find((series) => series.title === seriesTitle || series.id === slugify(seriesTitle));
  if (existing) {
    return {
      production,
      initialSeason,
      series: {
        operation: "join",
        record: SeriesSchema.parse({
          ...existing,
          seasons: [...existing.seasons.filter((id) => id !== productionId), productionId],
          updated: at,
        }),
      },
    };
  }
  const seriesId = uniqueSlug(seriesTitle, "series", bundle.series.map((series) => series.id));
  return {
    production,
    initialSeason,
    series: {
      operation: "create",
      record: SeriesSchema.parse({
        id: seriesId,
        version: 1,
        title: seriesTitle,
        seasons: [productionId],
        created: at,
        updated: at,
      }),
    },
  };
}

/** Capture the exact saved chapter text in the same commit as its new chapter pins. */
export async function screenSourceSnapshots(store: WorldStore, productionId: string, storyId: string, pins: readonly ScreenSourceCitation[]): Promise<CommitFileInput[]> {
  const files = new Map<string, CommitFileInput>();
  const chapters = new Map<string, string>();
  for (const pin of pins) {
    if (chapters.has(pin.chapter) && chapters.get(pin.chapter) !== pin.hash) throw new Error("Conflicting chapter hashes in the adaptation.");
    chapters.set(pin.chapter, pin.hash);
  }
  for (const [id, hash] of chapters) {
    const chapter = await openChapter(store, storyId, id, { canonicalId: true }).catch((error: Error) => {
      // No commit has started. Let setup return to Review, including for an edit made outside the app.
      throw new WorldStateStaleError(`Could not verify the source chapter: ${error.message}`);
    });
    if (chapter.bodyHash !== hash) throw new WorldStateStaleError("The source chapter changed. Review the adaptation again.");
    const path = dramaSourceSnapshotPath(productionId, hash);
    if (files.has(path)) continue;
    const saved = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (saved === null) files.set(path, { path, action: "create", content: chapter.body, baseHash: null });
    else if (sha256(saved) !== hash) throw new Error("The kept source text does not match its citation.");
  }
  return [...files.values()];
}

/** Apply a prepared creation once, without the direct form path's stale retry/replanning loop. */
export async function createProductionFromPlan(
  store: WorldStore,
  plan: ProductionCreationPlan,
  options: { source: string; requestId: string; precondition: WorldStatePrecondition },
): Promise<CommitResult> {
  plan = ProductionCreationPlanSchema.parse(plan);
  validateInitialContent(plan);
  if (plan.initialContent && plan.initialContent.worldId !== store.worldId) {
    throw new Error("This production setup belongs to another world.");
  }
  if (store.getBundle().productions.some((production) => production.meta.id === plan.production.id)) {
    throw new CommitStaleError([{
      path: `productions/${plan.production.id}/production.json`,
      expected: null,
      found: "present",
    }]);
  }
  const shape = productionShape(plan.production);
  if (plan.production.filmTarget && (shape.medium !== "video" || shape.kind !== "film")) {
    throw new Error("A film release target belongs to a film.");
  }
  if (shape.isEpisodic !== (plan.initialSeason !== null) || shape.isEpisodic !== (plan.series.operation !== "none")) {
    throw new Error("The prepared production plan has inconsistent episodic records.");
  }
  const files: CommitFileInput[] = [
    {
      path: `productions/${plan.production.id}/production.json`,
      action: "create",
      content: `${JSON.stringify(plan.production, null, 2)}\n`,
      baseHash: null,
    },
  ];
  const content = plan.initialContent;
  if (content) {
    const add = (path: string, record: unknown) => files.push({
      path, action: "create", content: `${JSON.stringify(record, null, 2)}\n`, baseHash: null,
    });
    const root = `productions/${plan.production.id}`;
    if (content.narrative) add(`${root}/narrative.json`, content.narrative);
    if (content.adaptation) {
      add(`${root}/adaptation.json`, content.adaptation);
      const pins = [...content.episodes, ...content.scenes].flatMap(({ record }) => record.source ?? []);
      files.push(...await screenSourceSnapshots(store, plan.production.id, content.adaptation.source.productionId, pins));
    }
    if (content.audioDrama) add(`${root}/audio-drama.json`, content.audioDrama);
    for (const episode of content.episodes) add(`${root}/episodes/${episode.stem}.json`, episode.record);
    for (const scene of content.scenes) add(`${root}/scenes/${scene.stem}.json`, scene.record);
    // The link lands with the files. A crash before transcript attachment can then reconcile
    // the original result without rerunning a model turn or picking another production slug.
    add(`${root}/setup-origin.json`, {
      worldId: content.worldId, setupId: content.setupId, revision: content.revision,
      productionId: plan.production.id, requestId: options.requestId,
      ...(content.adaptation ? { source: content.adaptation.source } : {}),
    });
  }
  // An audio drama prepared without setup's content — World Chat's production-create — starts
  // from the default plan, as the door's Create does (SPEC-057 D-2), so it never opens planless.
  if (shape.isAudioDrama && !content?.audioDrama) {
    files.push({
      path: `productions/${plan.production.id}/audio-drama.json`,
      action: "create",
      content: `${JSON.stringify(AudioDramaRecordSchema.parse({ version: 1, plan: DEFAULT_AUDIO_DRAMA_PLAN }), null, 2)}\n`,
      baseHash: null,
    });
  }
  // A graphic novel starts with how it reads (SPEC-064 R-12); the committer raises the world for it.
  // Made from setup's plan (turn 249b) it reads, looks and adapts as planned, with a chapter for each
  // planned one, empty until its pages are drafted. An original book's chapter holds what happens in it
  // as its prose (turn 272), which is what planning, drafting and the cold read already read.
  if (shape.hasPages) {
    const comic = content?.graphicNovel;
    const settings = comic ? ComicSettingsSchema.parse({
      ...DEFAULT_COMIC_SETTINGS, reading: comic.reading, aspect: comic.aspect,
      ...(comic.style ? { style: comic.style } : {}), ...(comic.adapts ? { adapts: comic.adapts } : {}), ...(comic.mode ? { mode: comic.mode } : {}),
    }) : DEFAULT_COMIC_SETTINGS;
    files.push({ path: `productions/${plan.production.id}/comic.json`, action: "create", content: `${JSON.stringify(settings, null, 2)}\n`, baseHash: null });
    const day = store.now().slice(0, 10);
    comic?.chapters.forEach((chapter, index) => files.push({
      path: `productions/${plan.production.id}/chapters/${chapter.stem}.md`,
      action: "create",
      content: MarkdownFile.create({ id: chapter.stem, title: chapter.title, order: index + 1, status: "planned", version: 1, created: day, updated: day }, chapter.about ?? "").serialize(),
      baseHash: null,
    }));
  }
  // Music starts with its record (SPEC-060 R-4), a soundtrack's `for` fixed in the plan. A plan
  // prepared before plans carried one starts as the empty album its first change writes.
  if (plan.music !== undefined) {
    if (!shape.isMusic) throw new Error("The prepared production plan has a music record for a production that is not music.");
    files.push({
      path: `productions/${plan.production.id}/${MUSIC_RECORD_FILE}`,
      action: "create",
      content: `${JSON.stringify(MusicRecordSchema.parse({ ...EMPTY_MUSIC_RECORD, ...plan.music }), null, 2)}\n`,
      baseHash: null,
    });
  }
  if (plan.initialSeason) {
    files.push({
      path: `productions/${plan.production.id}/season.json`,
      action: "create",
      content: `${JSON.stringify(plan.initialSeason, null, 2)}\n`,
      baseHash: null,
    });
  }
  if (plan.series.operation === "create") {
    const record = plan.series.record;
    if (store.getBundle().series.some((series) => series.id === record.id)) {
      throw new CommitStaleError([{
        path: `series/${record.id}.json`,
        expected: null,
        found: "present",
      }]);
    }
    files.push({
      path: `series/${record.id}.json`,
      action: "create",
      content: `${JSON.stringify(record, null, 2)}\n`,
      baseHash: null,
    });
  } else if (plan.series.operation === "join") {
    const record = plan.series.record;
    const current = store.getBundle().series.find((series) => series.id === record.id);
    if (!current || current.version !== record.version) {
      throw new CommitStaleError([{
        path: `series/${record.id}.json`,
        expected: `v${record.version}`,
        found: current ? `v${current.version}` : null,
      }]);
    }
    const path = `series/${record.id}.json`;
    const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
    files.push({
      path,
      action: "replace",
      content: `${JSON.stringify(record, null, 2)}\n`,
      baseHash: sha256(raw),
    });
  }
  return store.commit(
    {
      kind: "production-create",
      source: options.source,
      files,
      requestId: options.requestId,
      ...(plan.production.filmTarget ? { raiseSchemaVersion: FILM_RELEASE_TARGET_SCHEMA_VERSION }
        : content?.audioDrama || shape.isAudioDrama ? { raiseSchemaVersion: AUDIO_DRAMA_SCHEMA_VERSION }
        : content ? { raiseSchemaVersion: 19 } : plan.production.frameRate !== undefined
        ? { raiseSchemaVersion: 5 }
        : shape.isEpisodic || plan.production.medium !== undefined || plan.production.kind !== undefined
          ? { raiseSchemaVersion: 2 }
          : {}),
    },
    undefined,
    options.precondition,
  );
}

export async function createProduction(store: WorldStore, input: CreateProductionInput,
  options: { source?: string; precondition?: WorldStatePrecondition } = {}): Promise<string> {
  // Concurrent creates race between reading the bundle and committing: two requests can pick
  // the same slug, and the loser's `create` refuses as stale. The commit itself is the arbiter
  // (never merged, R-27) — the loser recomputes against the fresh bundle and takes the next
  // slug, so distinct requests always get distinct productions (#384).
  for (let attempt = 0; ; attempt++) {
    try {
      return await createProductionOnce(store, input, options);
    } catch (err) {
      if (err instanceof CommitStaleError && attempt < 3) continue;
      throw err;
    }
  }
}

async function createProductionOnce(store: WorldStore, input: CreateProductionInput,
  options: { source?: string; precondition?: WorldStatePrecondition }): Promise<string> {
  const bundle = store.getBundle();
  const taken = bundle.productions.map((p) => p.meta.id);
  const slug = uniqueSlug(input.title, "production", taken);
  // Normalized at the single write boundary (issue 389): " 9 : 16 " and "9:16" must be one
  // shape, and a string no route can parse is refused here rather than stored to fail later.
  const aspect = input.aspect !== undefined ? normalizeAspect(input.aspect) : undefined;
  if (input.aspect !== undefined && aspect === null) {
    throw new Error(`"${input.aspect}" is not an aspect — two numbers around a colon, like 9:16`);
  }
  // Always through the resolve (review 2026-08-22): a caller still sending the retired
  // `interactive-video` medium otherwise wrote it verbatim into a brand-new world.
  const medium: ProductionMedium = resolveMedium({
    format: input.format ?? "video",
    ...(input.medium !== undefined ? { medium: input.medium } : {}),
  });
  const legacyFormat: ProductionFormat = input.medium === undefined ? (input.format ?? "video") : legacyFormatFor(medium);
  // Write the new-model fields only where they say something the legacy field cannot
  // (SPEC-023 R-1): a plain creation keeps the world openable by builds that predate them.
  const plainShape = productionShape({ format: legacyFormat });
  /*
   * The retired medium was the interactivity (turn 100): resolving it to plain video and
   * writing nothing else silently made the production a film — the branching a caller asked
   * for dropped on the floor. What that input means now is the video medium carrying the
   * interactive kind, so that is what lands on disk.
   */
  // Music is one of its three kinds and nothing else (SPEC-060 R-1): an unknown word reads as an album.
  const kind = medium === "music"
    ? musicKindOf({ kind: input.productionKind })
    : input.productionKind ?? (input.medium === "interactive-video" ? "interactive" : undefined);
  const soundtrackFor = medium === "music" && kind === "soundtrack" ? input.soundtrackFor : undefined;
  if (medium === "music" && kind === "soundtrack" && (soundtrackFor === undefined || !taken.includes(soundtrackFor))) {
    throw new Error("A soundtrack is for one of this world's productions; choose which");
  }
  const carriesNewModel =
    medium !== plainShape.medium || (kind !== undefined && kind !== plainShape.kind);
  const shape = productionShape({ format: legacyFormat, ...(carriesNewModel ? { medium, kind } : {}) });
  const meta = {
    id: slug,
    format: legacyFormat,
    ...(carriesNewModel ? { medium } : {}),
    ...(carriesNewModel && kind !== undefined ? { kind } : {}),
    title: input.title,
    ...(input.logline !== undefined ? { logline: input.logline } : {}),
    status: "in-progress",
    ...(aspect !== undefined && aspect !== null ? { aspect } : {}),
    ...(input.frameRate !== undefined ? { frameRate: input.frameRate } : {}),
    created: store.now(),
    updated: store.now(),
  };
  const files: CommitFileInput[] = [
    {
      path: `productions/${slug}/production.json`,
      action: "create",
      content: JSON.stringify(meta, null, 2) + "\n",
      baseHash: null,
    },
  ];
  // An audio drama starts from the default plan (SPEC-057 D-2); setup writes the one it agreed.
  if (shape.isAudioDrama) {
    files.push({
      path: `productions/${slug}/audio-drama.json`,
      action: "create",
      content: JSON.stringify(AudioDramaRecordSchema.parse({ version: 1, plan: DEFAULT_AUDIO_DRAMA_PLAN }), null, 2) + "\n",
      baseHash: null,
    });
  }
  // A graphic novel reads left to right on 2:3 pages until the author says otherwise (SPEC-064 D-3, D-4).
  // Started empty (turn 272) it is Panel by panel with one chapter, so there is somewhere to put a page:
  // with none, round 95 landed on a Dashboard that had nothing to offer.
  if (shape.hasPages) {
    files.push({ path: `productions/${slug}/comic.json`, action: "create", content: JSON.stringify({ ...DEFAULT_COMIC_SETTINGS, ...(input.startEmpty ? { mode: "overlay" } : {}) }, null, 2) + "\n", baseHash: null });
    if (input.startEmpty) {
      const day = store.now().slice(0, 10);
      files.push({
        path: `productions/${slug}/chapters/untitled.md`,
        action: "create",
        content: MarkdownFile.create({ id: "untitled", title: "Untitled", order: 1, status: "planned", version: 1, created: day, updated: day }, "").serialize(),
        baseHash: null,
      });
    }
  }
  // Music starts with no tracks and the album's loudness (SPEC-060 R-4); a soundtrack names its production.
  if (shape.isMusic) {
    files.push({
      path: `productions/${slug}/${MUSIC_RECORD_FILE}`,
      action: "create",
      content: JSON.stringify(MusicRecordSchema.parse({ ...EMPTY_MUSIC_RECORD, ...(soundtrackFor !== undefined ? { for: soundtrackFor } : {}) }), null, 2) + "\n",
      baseHash: null,
    });
  }
  // An episodic creation makes its season — and, the first time, its Series — in the same
  // commit (turn 47: "Create Series and open day one" names both things it makes).
  if (shape.isEpisodic) {
    const season: Season = { version: 1, ...(input.defaults ? { defaults: input.defaults } : {}) };
    files.push({
      path: `productions/${slug}/season.json`,
      action: "create" as const,
      content: JSON.stringify(season, null, 2) + "\n",
      baseHash: null,
    });
    const seriesTitle = input.seriesTitle ?? input.title;
    const existing = bundle.series.find((s) => s.title === seriesTitle || s.id === slugify(seriesTitle));
    if (existing) {
      const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(`series/${existing.id}.json`))), "utf8");
      const doc = JsonFile.parse(raw);
      doc.set({ seasons: [...existing.seasons, slug] });
      files.push({
        path: `series/${existing.id}.json`,
        action: "replace" as const,
        content: doc.serialize(),
        baseHash: sha256(raw),
      });
    } else {
      const seriesId = uniqueSlug(seriesTitle, "series", bundle.series.map((s) => s.id));
      const series: Series = {
        id: seriesId,
        version: 1,
        title: seriesTitle,
        seasons: [slug],
        created: store.now(),
        updated: store.now(),
      };
      files.push({
        path: `series/${seriesId}.json`,
        action: "create" as const,
        content: JSON.stringify(series, null, 2) + "\n",
        baseHash: null,
      });
    }
  }
  await store.commit({
    kind: "production-create",
    source: options.source ?? "form",
    files,
    // Any new-model write crosses the schema boundary (SPEC-023 R-23) so older builds refuse
    // this world by name instead of silently dropping the production from the bundle.
    ...(shape.isMusic
      ? { raiseSchemaVersion: MUSIC_SCHEMA_VERSION }
      : shape.isAudioDrama
      ? { raiseSchemaVersion: AUDIO_DRAMA_SCHEMA_VERSION }
      : input.frameRate !== undefined
      ? { raiseSchemaVersion: 5 }
      : carriesNewModel || shape.isEpisodic
        ? { raiseSchemaVersion: 2 }
        : {}),
    ...(input.requestId ? { requestId: input.requestId } : {}),
  }, undefined, options.precondition);
  return slug;
}

/**
 * The production a request id already created, or null (#384). Reads the whole change log
 * rather than the bundle's windowed tail, so redelivery stays idempotent however much has
 * happened since the first commit landed.
 */
export async function productionCreatedBy(worldDir: string, requestId: string): Promise<string | null> {
  const lines = await readChanges(join(worldDir, "changes.jsonl"));
  for (const line of lines) {
    const c = line as { requestId?: string; entity?: string };
    if (c.requestId !== requestId || typeof c.entity !== "string") continue;
    const m = /^productions\/([a-z0-9-]+)\/production$/.exec(c.entity);
    if (m) return m[1]!;
  }
  return null;
}

// ---------------------------------------------------------------------------
// The story overview (issue #385): authored through the gate, steering drafting
// ---------------------------------------------------------------------------

/**
 * The accepted overview's contribution to a drafting instruction, or "" when none exists. Scene
 * drafting steers from it; a chapter's draft reads the same accepted facts whole through
 * get_story (chapter-brief.ts). The UI says the overview steers drafting, and this is where that
 * claim is made true.
 */
export function overviewSteer(story: StoryOverview | null | undefined, style?: ProseStyle | null): string {
  const lines = story
    ? [
        ...(story.logline !== undefined ? [`- logline: ${story.logline}`] : []),
        ...(story.spine !== undefined ? [`- spine: ${story.spine}`] : []),
        // The Overview shows these two beside the logline, and a chapter's draft reads them in
        // get_story; a scene drafted from this line alone was missing what the story builds to.
        ...(story.question !== undefined ? [`- dramatic question: ${story.question}`] : []),
        ...(story.ending !== undefined ? [`- ending: ${story.ending}`] : []),
        ...(story.acts ?? []).map(
          (act, i) => `- act ${i + 1} · ${act.title}${act.summary !== undefined ? `: ${act.summary}` : ""}`,
        ),
        ...(story.targetLength !== undefined ? [`- target length: ${story.targetLength}`] : []),
      ]
    : [];
  const overview = story && lines.length > 0
    ? `\n\nThe accepted story overview (v${story.version}) steers this draft — keep it consistent:\n${lines.join("\n")}`
    : "";
  return overview + proseStyleSteer(style);
}

/**
 * The style the book is written in, as a drafting instruction (turn 128), or "" when none is
 * settled. Every draft and every revision reads it; nothing applies it to prose by itself.
 */
export function proseStyleSteer(style: ProseStyle | null | undefined): string {
  if (!style) return "";
  const lines = [
    ...(style.pov !== undefined ? [`- point of view: ${style.pov}`] : []),
    ...(style.tense !== undefined ? [`- tense: ${style.tense}`] : []),
    ...(style.voice !== undefined ? [`- voice: ${style.voice}`] : []),
    ...(style.samples ?? []).map((sample) => `- sounds like: "${sample}"`),
  ];
  if (lines.length === 0) return "";
  return `\n\nThe prose style (v${style.version}) is how this book is written — hold to it in every sentence:\n${lines.join("\n")}`;
}

/**
 * Stage the structured overview as a story-overview proposal (issue #385). Nothing is written
 * live: the gate validates the shape before a proposal directory exists, review projects every
 * field, and acceptance versions story.json with its history snapshot like any other accept.
 */
export async function proposeStoryOverview(
  store: WorldStore,
  gate: {
    stage(input: {
      kind: "story-overview";
      summary: string;
      source: string;
      targets: Array<{ path: string; content: string }>;
    }): Promise<{ id: string }>;
  },
  input: {
    productionId: string;
    source: string;
    overview: Omit<StoryOverview, "version">;
  },
): Promise<{ proposalId: string; path: string }> {
  const path = `productions/${input.productionId}/story.json`;
  const live = store.getBundle().productions.find((p) => p.meta.id === input.productionId)?.story ?? null;
  // The committer stamps the accepted version; the staged one carries the live version so the
  // review reads honestly ("against vN") and the plan verifies cleanly.
  const content =
    JSON.stringify(StoryOverviewSchema.parse({ ...input.overview, version: live?.version ?? 1 }), null, 2) + "\n";
  const proposal = await gate.stage({
    kind: "story-overview",
    summary: `Story overview · ${input.productionId}`,
    source: input.source,
    targets: [{ path, content }],
  });
  return { proposalId: proposal.id, path };
}

/** Merge only submitted overview fields over an already-present draft. */
export function storyOverviewFormContent(content: string, overview: Omit<StoryOverview, "version">): string {
  const current = StoryOverviewSchema.parse(JSON.parse(content));
  return JSON.stringify(StoryOverviewSchema.parse({ ...current, ...overview }), null, 2) + "\n";
}

/**
 * Stage the season record as a season-edit proposal (SPEC-023 R-10, issue #397). The draft is
 * merged onto what is live; the gate validates, reviews field by field, and versions on accept.
 */
export async function proposeSeason(
  store: WorldStore,
  gate: {
    stage(input: {
      kind: "season-edit";
      summary: string;
      source: string;
      targets: Array<{ path: string; content: string }>;
    }): Promise<{ id: string }>;
  },
  input: { productionId: string; source: string; season: Omit<Season, "version"> },
): Promise<{ proposalId: string; path: string }> {
  const path = `productions/${input.productionId}/season.json`;
  const live = store.getBundle().productions.find((p) => p.meta.id === input.productionId)?.season ?? null;
  const content =
    JSON.stringify(SeasonSchema.parse({ ...live, ...input.season, version: live?.version ?? 1 }), null, 2) + "\n";
  const proposal = await gate.stage({
    kind: "season-edit",
    summary: `Season · ${input.productionId}`,
    source: input.source,
    targets: [{ path, content }],
  });
  return { proposalId: proposal.id, path };
}

/** Merge only submitted season fields over an already-present draft. */
export function seasonFormContent(content: string, season: Omit<Season, "version">): string {
  const current = SeasonSchema.parse(JSON.parse(content));
  return JSON.stringify(SeasonSchema.parse({ ...current, ...season }), null, 2) + "\n";
}

/**
 * Stage one episode as an episode-edit proposal (SPEC-023 R-12, issue #397): a create mints a
 * stem-stable identity from the title; an amend merges onto the live record at its stored stem.
 */
export async function proposeEpisode(
  store: WorldStore,
  gate: {
    stage(input: {
      kind: "episode-edit";
      summary: string;
      source: string;
      targets: Array<{ path: string; content: string }>;
    }): Promise<{ id: string }>;
  },
  input: {
    productionId: string;
    source: string;
    episodeId?: string;
    episode: Partial<Omit<Episode, "id" | "version">> & { title?: string };
  },
): Promise<{ proposalId: string; path: string }> {
  const production = store.getBundle().productions.find((p) => p.meta.id === input.productionId);
  if (!production) throw new Error(`production ${input.productionId} is not in this world`);
  if (input.episodeId !== undefined) {
    const live = production.episodes.find((e) => e.id === input.episodeId);
    const stem = production.episodeFiles[input.episodeId];
    if (!live || stem === undefined) throw new Error(`episode ${input.episodeId} is not in ${input.productionId}`);
    const path = `productions/${input.productionId}/episodes/${stem}.json`;
    const content = JSON.stringify(EpisodeSchema.parse({ ...live, ...input.episode }), null, 2) + "\n";
    const proposal = await gate.stage({
      kind: "episode-edit",
      summary: `Episode · ${live.title}`,
      source: input.source,
      targets: [{ path, content }],
    });
    return { proposalId: proposal.id, path };
  }
  const { title, path, content } = newEpisodeRecord(production, input.productionId, input.episode);
  const proposal = await gate.stage({
    kind: "episode-edit",
    summary: `New episode · ${title}`,
    source: input.source,
    targets: [{ path, content }],
  });
  return { proposalId: proposal.id, path };
}

/**
 * Mint a new episode's identity and its v1 record. Shared by the live create below and the
 * staged one above so a press and a proposal cannot disagree about how an episode is named,
 * numbered or filed.
 */
function newEpisodeRecord(
  production: { episodes: Episode[]; episodeFiles: Record<string, string> },
  productionId: string,
  episode: Partial<Omit<Episode, "id" | "version">> & { title?: string },
): { id: string; title: string; path: string; content: string } {
  const title = episode.title;
  if (title === undefined) throw new Error("a new episode needs a title");
  const slug = slugify(title).slice(0, 60) || "episode";
  const takenIds = new Set(production.episodes.map((e) => e.id));
  const takenStems = new Set(Object.values(production.episodeFiles));
  let id = `ep_${slug}`;
  let stem = slug;
  for (let n = 2; takenIds.has(id) || takenStems.has(stem); n++) {
    id = `ep_${slug}-${n}`;
    stem = `${slug}-${n}`;
  }
  // Same reasoning as the id above (issue 947): a caller's order can be stale by the time this
  // runs inside the serialised region, so the record actually written never doubles one already
  // on disk, whatever number was asked for.
  const takenOrders = new Set(production.episodes.map((e) => e.order));
  let order = episode.order ?? production.episodes.length + 1;
  while (takenOrders.has(order)) order += 1;
  const content =
    JSON.stringify(
      EpisodeSchema.parse({
        id,
        version: 1,
        order,
        title,
        ...(episode.promise !== undefined ? { promise: episode.promise } : {}),
        scenes: episode.scenes ?? [],
        ...(episode.linked !== undefined ? { linked: episode.linked } : {}),
        ...(episode.release !== undefined ? { release: episode.release } : {}),
      }),
      null,
      2,
    ) + "\n";
  return { id, title, path: `productions/${productionId}/episodes/${stem}.json`, content };
}

/**
 * Make an episode live (issue #728) — the same rule `createScene` follows under SPEC-036 R-37,
 * and the worked example SPEC-040 names: pressing a button labelled `New episode` *is* the
 * consent, so staging a proposal only collects it again on a screen the person has to find.
 * Before this, an unaccepted episode proposal left the rail's press disabled indefinitely.
 *
 * Minted and committed inside one serialised region, as `createScene` is: two presses reading
 * the same snapshot would otherwise both choose `ep_episode-01`, and the second would collide.
 */
export async function createEpisode(
  store: WorldStore,
  input: { productionId: string; title?: string; order?: number },
): Promise<{ episodeId: string; path: string }> {
  return store.gateOp(async () => {
    const production = store.getBundle().productions.find((p) => p.meta.id === input.productionId);
    if (!production) throw new Error(`production ${input.productionId} is not in this world`);
    const { id, path, content } = newEpisodeRecord(production, input.productionId, {
      title: input.title?.trim() || `Episode ${String(production.episodes.length + 1).padStart(2, "0")}`,
      ...(input.order !== undefined ? { order: input.order } : {}),
    });
    await store.commitUnserialised({
      kind: "episode-create",
      source: "editor",
      files: [{ path, action: "create", content, baseHash: null }],
    });
    return { episodeId: id, path };
    // Nothing is written after the commit, whose own refresh stands: no second scan (issue 2781).
  }, undefined, { finalWrite: "commit" });
}

/** Merge only submitted episode fields over an already-present draft. */
export function episodeFormContent(
  content: string,
  episode: Partial<Omit<Episode, "id" | "version">> & { title?: string },
): string {
  const current = EpisodeSchema.parse(JSON.parse(content));
  return JSON.stringify(EpisodeSchema.parse({ ...current, ...episode }), null, 2) + "\n";
}

/** Reorder episodes: order fields only — no rename, no version cut (SPEC-023 R-12). */
export async function reorderEpisodes(
  store: WorldStore,
  productionId: string,
  orderedIds: string[],
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const production = store.getBundle().productions.find((p) => p.meta.id === productionId);
  if (!production) return;
  const files: CommitFileInput[] = [];
  for (const [index, episodeId] of orderedIds.entries()) {
    const stem = production.episodeFiles[episodeId];
    if (stem === undefined) continue;
    const path = `productions/${productionId}/episodes/${stem}.json`;
    const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
    const doc = JsonFile.parse(live);
    if ((doc.value["order"] as number | undefined) === index + 1) continue;
    doc.set({ order: index + 1 });
    files.push({ path, action: "replace", content: doc.serialize(), baseHash: sha256(live), preserveVersion: true });
  }
  if (files.length === 0) {
    if (options.precondition) {
      await store.commit({
        kind: "episode-reorder",
        source: options.source ?? "form",
        files: [],
        ...(options.requestId ? { requestId: options.requestId } : {}),
      }, undefined, options.precondition);
    }
    return;
  }
  await store.commit({
    kind: "episode-reorder",
    source: options.source ?? "form",
    files,
    ...(options.requestId ? { requestId: options.requestId } : {}),
  }, undefined, options.precondition);
}

// ---------------------------------------------------------------------------
// Chapters (R-4, R-5, D3): order in frontmatter, direct saves cut no version
// ---------------------------------------------------------------------------

export async function createChapter(
  store: WorldStore,
  productionId: string,
  input: { title: string; order: number },
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<string> {
  // `New chapter` makes every chapter `Untitled` (turn 126), so the second press would have
  // collided with the first on the file the create refuses to overwrite. Unique against the
  // stems already on disk, the same way the chat action's create is.
  // Both the stem and the frontmatter id are reserved: a legacy chapter can carry an id that
  // differs from its stem (`01-neap.md` is `neap`), and a new file whose stem equalled an old
  // id would answer to two chapters at once — the route opens by id (codex, PR 879).
  const existing = store.getBundle().productions.find((p) => p.meta.id === productionId)?.chapters ?? [];
  // And the stems a staged draft has already claimed: a proposal that would create
  // `chapters/untitled.md` is not in the bundle's chapters yet, and a live create under it
  // would leave the accept refused as stale (the reservation the chat action itself makes).
  const claimed = new RegExp(`^productions/${productionId}/chapters/([^/]+)\\.md$`);
  const staged = store.getBundle().proposals.flatMap((entry) =>
    entry.proposal.targets.flatMap((target) => {
      const match = claimed.exec(target.path);
      return match ? [match[1]!] : [];
    }),
  );
  const taken = [...existing.flatMap((c) => [c.file, c.id]), ...staged];
  const slug = uniqueSlug(slugify(input.title) || `chapter-${input.order}`, "chapter", taken);
  // The rank the press asks for is the dense count plus one, and the bundle's orders are dense
  // too; the files are not. A legacy production ranked 10, 20 would take a new chapter at 3 and
  // sort it first, so the rank written is at least one past the highest persisted (codex, PR 879).
  const ranks = await chapterRanks(store, productionId, existing.map((c) => c.file));
  const order = Math.max(input.order, Math.max(0, ...ranks.values()) + 1);
  // A new chapter takes the point of view of the chapter before it (SPEC-056 D-3), when that is a
  // character the world still holds: most books stay with one viewpoint for a run of chapters.
  // "Before it" by the ranks on disk, not the summaries' dense orders: the new rank is past every
  // ranked chapter, so a legacy chapter with no rank (sorted last in the summaries) is not before
  // it (codex, PR 1799). With nothing ranked, the last chapter shown is.
  const sheets = store.getBundle().sheets;
  const live = existing.filter((c) => !c.retired);
  // Ties on a rank go by file name, as the scanner orders them, so the last of a tie is the one before.
  const ranked = live.filter((c) => (ranks.get(c.file) ?? 0) > 0).sort((a, b) => ranks.get(b.file)! - ranks.get(a.file)! || b.file.localeCompare(a.file));
  const previous = ranked[0] ?? [...live].sort((a, b) => b.order - a.order)[0];
  const pov = previous?.pov !== undefined && sheets.some((sheet) => sheet.id === previous.pov && sheet.type === "character" && !sheet.retired) ? previous.pov : undefined;
  const doc = MarkdownFile.create(
    {
      id: slug,
      title: input.title,
      order,
      ...(pov !== undefined ? { pov } : {}),
      status: "planned",
      version: 1,
      created: store.now().slice(0, 10),
      updated: store.now().slice(0, 10),
    },
    "",
  );
  await store.commit({
    kind: "chapter-create",
    // A chapter born with `order` and no legacy `number` is a version-2 shape (SPEC-023 R-23):
    // an older build's scanner silently drops it rather than refusing the world by name.
    raiseSchemaVersion: 2,
    source: options.source ?? "form",
    ...(options.requestId ? { requestId: options.requestId } : {}),
    files: [
      { path: `productions/${productionId}/chapters/${slug}.md`, action: "create", content: doc.serialize(), baseHash: null },
    ],
  }, undefined, options.precondition);
  return slug;
}

/** The highest rank any chapter file carries, `order` or the legacy `number`; 0 when none do. */
export async function highestChapterRank(store: WorldStore, productionId: string, files: readonly string[]): Promise<number> {
  return Math.max(0, ...(await chapterRanks(store, productionId, files)).values());
}

/** Each chapter file's persisted rank (`order`, else the legacy `number`); 0 where it has none. */
export async function chapterRanks(store: WorldStore, productionId: string, files: readonly string[]): Promise<Map<string, number>> {
  const ranks = new Map<string, number>();
  for (const file of files) {
    const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(`productions/${productionId}/chapters/${file}.md`))), "utf8").catch(() => null);
    if (raw === null) continue;
    const data = MarkdownFile.parse(raw).data;
    const rank = typeof data["order"] === "number" ? data["order"] : typeof data["number"] === "number" ? data["number"] : 0;
    ranks.set(file, Number.isFinite(rank) && rank > 0 ? rank : 0);
  }
  return ranks;
}

/** Direct authoring: no proposal; keep a non-empty v1 before its first prose edit (R-5). */
export async function saveChapter(
  store: WorldStore,
  productionId: string,
  chapterFile: string,
  body: string,
  options: { baseHash?: string; source?: string; requestId?: string; precondition?: WorldStatePrecondition; newVersion?: true } = {},
): Promise<{ version: number; hash: string }> {
  return store.gateOp(async () => {
    const path = `productions/${productionId}/chapters/${chapterFile}.md`;
    const file = toExtendedLength(join(store.dir, fromPortable(path)));
    const live = await readFile(file, "utf8");
    const doc = MarkdownFile.parse(live);
    // Match MarkdownFile's newline/trailing-whitespace normalization: an unchanged editor
    // round trip must not consume the one checkpoint that protects the original prose.
    const keepOriginal = (doc.data["version"] ?? 1) === 1 && doc.body.trim() !== "" &&
      body.replace(/\r\n/g, "\n").trimEnd() !== doc.body.trimEnd();
    // The manuscript editor has no status picker. New prose starts a planned or outlined
    // chapter as a draft; unchanged or cleared notes keep their preparation status.
    const status = typeof doc.data["status"] === "string" ? doc.data["status"] : undefined;
    const startsDraft = (status === "planned" || status === "outlined") && body.trim() !== "" && body.trim() !== doc.body.trim();
    const added = Math.max(0, chapterManuscriptWords(body, startsDraft ? "drafted" : status) - chapterManuscriptWords(doc.body, status));
    const progressFiles: CommitFileInput[] = [];
    if (added > 0) {
      const progressPath = `productions/${productionId}/progress.json`;
      const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(progressPath))), "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      const progress = raw === null ? { days: {} as Record<string, number> } : StoryProgressSchema.parse(JSON.parse(raw));
      const day = storyProgressDay(new Date(store.now()));
      progress.days[day] = (progress.days[day] ?? 0) + added;
      progressFiles.push({ path: progressPath, action: raw === null ? "create" : "replace", content: `${JSON.stringify(progress, null, 2)}\n`, baseHash: raw === null ? null : sha256(raw) });
    }
    doc.setBody(body);
    // The summary's word count follows the prose it summarises: every surface that reads
    // `words` (the chapter tree, the story dashboard) would otherwise report the count the
    // chapter had when it was last stamped by hand, indefinitely.
    doc.setData({ words: countWords(body) });
    if (startsDraft) doc.setData({ status: "drafted" });
    // An imported chapter is the author's from its first save (turn 131): the mark comes off.
    doc.dropData("source");
    // The base is the file the editor read when the caller says so (turn 126), not the file as
    // it is now: hashing the live bytes here would make every save pass, including one written
    // over an accepted draft the editor never saw. The committer refuses a moved base.
    const result = await store.commitUnserialised({
      kind: "chapter-save",
      source: options.source ?? "editor",
      ...(options.requestId ? { requestId: options.requestId } : {}),
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: options.baseHash ?? sha256(live), preserveVersion: options.newVersion !== true && !keepOriginal }, ...progressFiles],
    });
    // The base the next save must name is the bytes this commit wrote — the committer stamps
    // `updated` and `version` on the way through, so it is not what was handed over, and it is
    // not the file as read back either: an outside edit landing between the commit and the read
    // would hand the editor that edit's hash and let its next save overwrite it (codex, PR 879).
    const committed = result.hashes?.[path];
    const version = result.versions[path];
    if (committed !== undefined && version !== undefined) return { version: Math.max(1, version), hash: committed };
    const saved = await readFile(file, "utf8");
    const stamped = MarkdownFile.parse(saved);
    const parsed = typeof stamped.data["version"] === "number" ? (stamped.data["version"] as number) : 1;
    return { version: Math.max(1, version ?? parsed), hash: committed ?? sha256(saved) };
  }, options.precondition);
}

/**
 * The chapter a screen asked to open (turn 126): body and version off disk, and the hash of
 * exactly those bytes so the editor's first save can name the base it read. Addressed by the
 * frontmatter id the route carries, resolved to the file stem through the bundle so a chapter
 * whose id and stem differ (the fixture's `01-neap.md` is `neap`) opens all the same.
 */
export async function openChapter(
  store: WorldStore,
  productionId: string,
  chapterId: string,
  options: { canonicalId?: boolean } = {},
): Promise<{ file: string; title: string; order: number; body: string; version: number; hash: string; bodyHash: string; versions: number[] }> {
  const production = store.getBundle().productions.find((p) => p.meta.id === productionId);
  if (!production) throw new Error("That production is no longer in this world.");
  const summary = production.chapters.find((c) => c.id === chapterId || (!options.canonicalId && c.file === chapterId));
  if (!summary) throw new Error("That chapter is no longer in this production.");
  const path = `productions/${productionId}/chapters/${summary.file}.md`;
  const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8").catch(() => null);
  if (live === null) throw new Error("That chapter is no longer in this production.");
  const hash = sha256(live);
  // Canonical public reads must not mix a scanned title/order with newly edited file bytes.
  if (options.canonicalId && summary.hash !== hash) throw new Error("The chapter changed. Refresh the world before reading it again.");
  const doc = MarkdownFile.parse(live);
  if (options.canonicalId && doc.data["id"] !== chapterId) throw new Error("The chapter identity changed.");
  const version = Math.max(1, typeof doc.data["version"] === "number" ? (doc.data["version"] as number) : summary.version);
  // A chapter born by a press serialises with a bare newline for a body; the editor should open
  // on nothing rather than on one blank line it did not type.
  const body = doc.body.trim() === "" ? "" : doc.body;
  // The versions that can actually be put back: one snapshot per version on the chapter track
  // (commit.ts), read off disk rather than counted down from the number, because an imported
  // chapter is v4 with nothing under it and a Restore that always fails is worse than none.
  const historyDir = toExtendedLength(join(store.dir, fromPortable(`.history/productions/${productionId}/chapters/${summary.file}`)));
  const entries = await readdir(historyDir).catch(() => [] as string[]);
  const versions = entries
    .map((name) => /^v(\d+)\.md$/.exec(name))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]))
    .filter((candidate) => candidate >= 1 && candidate < version)
    .sort((a, b) => a - b);
  // The hash of the prose alone beside the file's (turn 129): what a continuity record is keyed
  // to, normalised exactly as the scanner normalises it for the summary's `bodyHash`.
  return { file: summary.file, title: summary.title, order: summary.order, body, version, hash, bodyHash: sha256(body), versions };
}

/**
 * The plan on the chapter (turn 127): title, synopsis, point of view, story-time and the facts
 * the draft implied, saved in place like the prose — no proposal, no version cut (SPEC-012
 * R-5), one write for every field. `null` clears a field; the key is dropped rather than left
 * as a null the read schema would refuse.
 */
/** The picture formats the world's media route serves (FsWorldProvider.MEDIA_TYPES). */
const CHAPTER_PICTURE_TYPE = /\.(png|jpe?g|webp|gif)$/i;

export async function editChapterPlan(
  store: WorldStore,
  productionId: string,
  chapterFile: string,
  changes: {
    title?: string;
    synopsis?: string | null;
    pov?: string | null;
    when?: string | null;
    implies?: ChapterImplies | null;
    goal?: number | null;
    picture?: string | null;
  },
): Promise<void> {
  const path = `productions/${productionId}/chapters/${chapterFile}.md`;
  // A chosen chapter picture (SPEC-056 R-49) is a world-owned image that exists now, in a format
  // the world's media route serves. It resolves through the same symlink-aware check as every
  // other world file: a link out of an imported world would be saved and then refused by the
  // media route, leaving a hero that can never load (codex on PR 1795).
  if (typeof changes.picture === "string" && changes.picture.trim() !== "") {
    const picture = changes.picture.trim();
    if (!CHAPTER_PICTURE_TYPE.test(picture)) throw new Error(`${picture} is not a picture in this world`);
    await containedWorldFilePath(store.dir, picture, false, "chapter-picture").catch((error: unknown) => {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      throw new Error(missing ? `${picture} is not in this world` : `${picture} is not a picture in this world`);
    });
    changes = { ...changes, picture };
  }
  const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = MarkdownFile.parse(live);
  const next: Record<string, unknown> = { ...doc.data };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === null || (typeof value === "string" && value.trim() === "")) delete next[key];
    else next[key] = value;
  }
  if (Array.isArray(next["implies"])) next["implies"] = withImpliedIds(next["implies"] as ChapterImplies);
  // A point of view must be a character the world holds; anything else is a typo written into
  // frontmatter with the confidence of a fact.
  if (typeof next["pov"] === "string" && !store.getBundle().sheets.some((sheet) => sheet.id === next["pov"] && sheet.type === "character")) {
    throw new Error(`sheet ${String(next["pov"])} is not a character in this world`);
  }
  doc.data = next;
  doc.setData({});
  ChapterFrontmatterSchema.parse(doc.data);
  await store.commit({
    kind: "chapter-plan",
    source: "editor",
    files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(live), preserveVersion: true }],
  });
}

/**
 * Every implied fact carries an id and a state (codex on turn 127). Minted here, at the write,
 * for any item that arrives without one — Arke's action and the screen both send bare facts —
 * and kept for any that has one, so a state written by Propose survives the next edit.
 */
export function withImpliedIds(implies: ChapterImplies): ChapterImplies {
  const seen = new Set<string>();
  return implies.map((fact, index) => {
    let id = fact.id ?? `if_${createHash("sha256").update(`${fact.kind}\n${fact.what}\n${index}`).digest("hex").slice(0, 10)}`;
    while (seen.has(id)) id = `${id}-${index}`;
    seen.add(id);
    return { ...fact, id, state: fact.state ?? "open" };
  });
}

/**
 * One kept version's prose, for Compare (SPEC-056 R-13): the snapshot on the chapter's history
 * track (commit.ts writes `v<n>.md` per version), its front matter dropped. Read only. The file
 * must be one of the production's chapters, so the name can never reach outside its track.
 */
export async function readChapterVersion(store: WorldStore, productionId: string, chapterFile: string, version: number): Promise<string> {
  const production = store.getBundle().productions.find((p) => p.meta.id === productionId);
  if (!production) throw new Error("That production is no longer in this world.");
  const summary = production.chapters.find((c) => c.file === chapterFile);
  if (!summary) throw new Error("That chapter is no longer in this production.");
  const snapshot = toExtendedLength(join(store.dir, fromPortable(`.history/productions/${productionId}/chapters/${summary.file}/v${version}.md`)));
  const raw = await readFile(snapshot, "utf8").catch(() => null);
  if (raw === null) throw new Error(`Version ${version} is not kept for this chapter.`);
  const body = MarkdownFile.parse(raw).body;
  return body.trim() === "" ? "" : body;
}

/** Undo for a chapter (turn 126): v<n> returns as a new version through the store's own restore. */
export async function restoreChapter(
  store: WorldStore,
  productionId: string,
  chapterFile: string,
  version: number,
): Promise<number> {
  const path = `productions/${productionId}/chapters/${chapterFile}.md`;
  const result = await store.restoreVersion(path, version, "editor");
  return result.versions[path] ?? version;
}

/** Retirement keeps the chapter and its history at their original paths (issue 888). */
export async function setChapterRetired(store: WorldStore, productionId: string, chapterFile: string, retired: boolean): Promise<void> {
  await store.gateOp(async () => {
    const production = store.getBundle().productions.find((p) => p.meta.id === productionId);
    if (!production?.chapters.some((c) => c.file === chapterFile)) throw new Error("That chapter is no longer in this production.");
    const path = `productions/${productionId}/chapters/${chapterFile}.md`;
    const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
    const doc = MarkdownFile.parse(live);
    if ((doc.data["retired"] === true) === retired) return;
    if (retired) doc.setData({ retired: true });
    else doc.dropData("retired");
    await store.commitUnserialised({
      kind: retired ? "chapter-retire" : "chapter-restore-retired", source: "editor", raiseSchemaVersion: 15,
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(live), preserveVersion: true }],
    });
  });
}

/** Reorder: frontmatter only — no file renamed, no history path moved (R-4, D3). */
export async function reorderChapters(
  store: WorldStore,
  productionId: string,
  orderedFiles: string[],
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  return store.gateOp(async () => {
    const chapters = store.getBundle().productions.find((p) => p.meta.id === productionId)?.chapters;
    if (!chapters || orderedFiles.length !== chapters.length || new Set(orderedFiles).size !== chapters.length ||
        orderedFiles.some((file) => !chapters.some((c) => c.file === file))) {
      throw new Error("The chapter list changed. Try moving the chapter again.");
    }
    const files = [];
    for (const [index, file] of orderedFiles.entries()) {
      const path = `productions/${productionId}/chapters/${file}.md`;
      const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
      const doc = MarkdownFile.parse(live);
      if ((doc.data["order"] as number) === index + 1) continue;
      doc.setData({ order: index + 1 });
      files.push({ path, action: "replace" as const, content: doc.serialize(), baseHash: sha256(live), preserveVersion: true });
    }
    if (files.length === 0) {
      if (options.precondition) {
        await store.commitUnserialised({
          kind: "chapter-reorder",
          source: options.source ?? "form",
          files: [],
          ...(options.requestId ? { requestId: options.requestId } : {}),
        });
      }
      return;
    }
    // Reordering writes explicit `order` fields — a version-2 shape (SPEC-023 R-23).
    await store.commitUnserialised({
      kind: "chapter-reorder",
      source: options.source ?? "form",
      files,
      raiseSchemaVersion: 2,
      ...(options.requestId ? { requestId: options.requestId } : {}),
    });
  }, options.precondition);
}

/**
 * Reorder scenes: order fields only — no file renamed, no version cut, no history path moved
 * (issue #387, the SPEC-012 D3 rule applied to scenes). Ids the production does not know are
 * skipped rather than failing the rest; the spine is untouched because it never reads scene
 * order (anchors order the spine).
 *
 * It is also the one authored write that leaves a legacy scene legacy (SPEC-029). `order` is
 * where a scene sits among its siblings, which R-19 keeps outside the scene graph entirely —
 * nothing about the scene's internal structure is touched here. Migrating anyway would take the
 * trade above apart: one drag rewrites `order` on every scene after the moved one, so the first
 * drag in a world would cut a version and a history snapshot for most of a production at once,
 * which is the eager migration D6 exists to avoid. The scene migrates on the first write that
 * is actually about its shots, and until then a schema-3 world simply holds it as it is (R-14).
 */
export async function reorderScenes(
  store: WorldStore,
  productionId: string,
  orderedIds: string[],
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const production = store.getBundle().productions.find((p) => p.meta.id === productionId);
  if (!production) return;
  const files: CommitFileInput[] = [];
  for (const [index, sceneId] of orderedIds.entries()) {
    const stem = production.sceneFiles[sceneId];
    if (stem === undefined) continue;
    const path = `productions/${productionId}/scenes/${stem}.json`;
    const live = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
    const doc = JsonFile.parse(live);
    if ((doc.value["order"] as number | undefined) === index + 1) continue;
    doc.set({ order: index + 1 });
    files.push({ path, action: "replace", content: doc.serialize(), baseHash: sha256(live), preserveVersion: true });
  }
  if (files.length === 0) {
    if (options.precondition) {
      await store.commit({
        kind: "scene-reorder",
        source: options.source ?? "form",
        files: [],
        ...(options.requestId ? { requestId: options.requestId } : {}),
      }, undefined, options.precondition);
    }
    return;
  }
  // Reordering writes explicit `order` fields — a version-2 shape (SPEC-023 R-23).
  await store.commit({
    kind: "scene-reorder",
    source: options.source ?? "form",
    files,
    raiseSchemaVersion: 2,
    ...(options.requestId ? { requestId: options.requestId } : {}),
  }, undefined, options.precondition);
}

// ---------------------------------------------------------------------------
// Scene drafting (R-7, D4): a complete graph proposal the agent fills; accepting
// creates shots and dispatches nothing
// ---------------------------------------------------------------------------

/**
 * A new scene's identity, minted against everything that already claims one (issue #387).
 *
 * Identity is stable at creation and independent of position: the id comes from the slug, the
 * file stem IS the slug — no ordering prefix, ever — and both are deduplicated against what
 * exists rather than derived from a count. `number` stays as the scene's stable birth name;
 * explicit `order` places it. One function for the drafted skeleton and the empty scene, so the
 * two cannot mint differently.
 */
async function sceneIdentityFor(
  store: WorldStore,
  productionId: string,
  name: string,
): Promise<{ id: string; file: string; number: number; slug: string; path: string }> {
  const bundle = store.getBundle();
  const production = bundle.productions.find((p) => p.meta.id === productionId);
  const takenIds = new Set(production?.scenes.map((s) => s.id) ?? []);
  const onDisk = new Set(Object.values(production?.sceneFiles ?? {}));
  const takenStems = new Set(onDisk);
  // A staged-but-unaccepted draft occupies its stem too: two identical briefs in a row must
  // not race to one file, with the second accept silently colliding into the first.
  const stagedStems = new Set<string>();
  for (const staged of bundle.proposals) {
    for (const target of staged.proposal.targets) {
      const m = new RegExp(`^productions/${productionId}/scenes/(.+)\\.json$`).exec(target.path);
      if (m && !onDisk.has(m[1]!)) stagedStems.add(m[1]!);
    }
  }
  for (const stem of stagedStems) takenStems.add(stem);
  /*
   * A staged draft has claimed its number as well as its stem (round 3, 2026-08-22). Counting
   * only what is on disk gave every draft staged before the first accept the same number and
   * the same order — three scenes all calling themselves Scene 1, in an order nothing decided.
   * Driven out by drafting two scenes back to back, which is how anybody would build an episode.
   *
   * Claimed by the number the draft actually carries, not by counting drafts (codex, PR 708):
   * the live maximum can drop — delete the highest scene with two drafts waiting — and a count
   * added to it lands exactly on the first draft's number. The scan parses candidates only for
   * scene-edit proposals, so a draft's number is read from its staged file here; one that
   * cannot be read still counts as one claim above everything that can.
   */
  const highest = production?.scenes.reduce((a, s) => Math.max(a, s.number), 0) ?? 0;
  let claimed = highest;
  let unreadable = 0;
  for (const staged of bundle.proposals) {
    for (const target of staged.proposal.targets) {
      const m = new RegExp(`^productions/${productionId}/scenes/(.+)\\.json$`).exec(target.path);
      if (!m || onDisk.has(m[1]!)) continue;
      const stagedNumber = staged.scenes?.[target.path]?.number ?? (await stagedSceneNumber(store, staged.proposal.id, target.path));
      if (stagedNumber === undefined) unreadable += 1;
      else claimed = Math.max(claimed, stagedNumber);
    }
  }
  const number = claimed + unreadable + 1;
  const slug = slugify(name).slice(0, 40) || `scene-${number}`;
  let id = `sc_${slug}`;
  let file = slug;
  for (let n = 2; takenIds.has(id) || takenStems.has(file); n++) {
    id = `sc_${slug}-${n}`;
    file = `${slug}-${n}`;
  }
  return { id, file, number, slug, path: `productions/${productionId}/scenes/${file}.json` };
}

/** The birth number a staged scene file carries, or undefined when the file cannot say. */
async function stagedSceneNumber(store: WorldStore, proposalId: string, path: string): Promise<number | undefined> {
  try {
    const raw = await readFile(toExtendedLength(join(store.dir, ".proposals", proposalId, fromPortable(path))), "utf8");
    const number = (JSON.parse(raw) as { number?: unknown }).number;
    return typeof number === "number" && Number.isInteger(number) && number >= 1 ? number : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Make a scene with nothing in it, live (SPEC-036 R-37).
 *
 * The drafted skeleton below goes through the gate because an agent fills it; this one has no
 * author but the person who pressed the button, and a proposal they would accept a second later
 * is a step with no decision in it. It is written directly, `Untitled` unless named, and the
 * workspace is where it gets built — with Arke or by hand.
 *
 * Joining an episode is bookkeeping about the scene, so it lands in the same commit as the
 * scene — the mirror of what `deleteScene` removes. An episode this production does not have is
 * a refusal, not a scene that quietly belongs nowhere.
 */
export async function createScene(
  store: WorldStore,
  input: { productionId: string; episodeId?: string; title?: string },
): Promise<{ sceneId: string; path: string }> {
  const title = input.title?.trim() || "Untitled";
  /*
   * Mint, read and commit inside ONE serialised region (codex, PR 708). Two presses at once —
   * two windows, a double click — read the same snapshot outside it, both choose `sc_untitled`,
   * and the second reports a collision for a scene the person expected to exist. The gate is
   * what makes the second press see the first, the same way `applySceneCommand` mints shot ids.
   */
  return store.gateOp(async () => {
    const bundle = store.getBundle();
    const production = bundle.productions.find((p) => p.meta.id === input.productionId);
    if (!production) throw new Error(`production ${input.productionId} is not in this world`);
    const episode = input.episodeId === undefined ? undefined : production.episodes.find((e) => e.id === input.episodeId);
    const episodeStem = episode === undefined ? undefined : production.episodeFiles[episode.id];
    if (input.episodeId !== undefined && (episode === undefined || episodeStem === undefined)) {
      throw new Error(`episode ${input.episodeId} is not in ${input.productionId}`);
    }
    const { id, number, slug, path } = await sceneIdentityFor(store, input.productionId, title);
    // Validated as the gate validates a draft: nothing lands that the scanner would then drop.
    const record = SceneRecordSchema.parse(
      newGraphScene({ id, number, order: number, slug, title, status: "draft", version: 1 }),
    );
    const files: CommitFileInput[] = [
      { path, action: "create", content: `${JSON.stringify(record, null, 2)}\n`, baseHash: null },
    ];
    if (episode !== undefined && episodeStem !== undefined) {
      const episodePath = `productions/${input.productionId}/episodes/${episodeStem}.json`;
      const live = await readFile(toExtendedLength(join(store.dir, fromPortable(episodePath))), "utf8");
      const doc = JsonFile.parse(live);
      // Appended to the file as it is, not to the snapshot's copy of it: the hash check proves
      // the bytes, and a membership added since the snapshot would otherwise pass that check
      // and be written away.
      const current = doc.value["scenes"];
      const scenes = Array.isArray(current) ? (current as unknown[]).filter((s): s is string => typeof s === "string") : episode.scenes;
      doc.set({ scenes: [...scenes.filter((s) => s !== id), id] });
      files.push({ path: episodePath, action: "replace", content: doc.serialize(), baseHash: sha256(live) });
    }
    await store.commitUnserialised({ kind: "scene-create", source: "editor", files });
    return { sceneId: id, path };
  }, undefined, { finalWrite: "commit" });
}

export interface SceneDraft {
  proposalId: string;
  path: string;
  /** The retrieval-scope statement the drafting agent is given. */
  scope: string;
  instruction: string;
  /**
   * The authoring skill this draft is being shaped under, or null when the target family has
   * none (SPEC-019 R-20). Null is an ordinary outcome and the scope line says so, because a
   * fallback nobody is told about is indistinguishable from a fallback that misfired.
   */
  skill: ProposalSkill | null;
}

export async function draftSceneSkeleton(
  store: WorldStore,
  gate: {
    stage(input: {
      kind: "scene-draft";
      summary: string;
      source: string;
      targets: Array<{ path: string; content: string }>;
      skill?: ProposalSkill;
    }): Promise<{ id: string }>;
  },
  input: {
    productionId: string;
    brief: string;
    /**
     * The skill resolved for the production's target model family, from the shipped registry.
     * Passed in rather than looked up here: the registry lives in the adapter package and the
     * dependency runs one way (SPEC-005 D5).
     */
    skill?: { id: string; version: number; family: string; models?: string[] } | null;
  },
): Promise<SceneDraft> {
  const bundle = store.getBundle();
  const production = bundle.productions.find((p) => p.meta.id === input.productionId);
  const { id, number, slug, path } = await sceneIdentityFor(
    store,
    input.productionId,
    input.brief.split(/[.!?\n]/)[0] ?? "scene",
  );
  const skill = input.skill ?? null;
  const skeleton = newGraphScene({
    id,
    number,
    order: number,
    slug,
    title: input.brief.split(/[.!?\n]/)[0]?.trim() ?? `Scene ${number}`,
    status: "draft",
    version: 1,
    // Written into the skeleton rather than stamped at accept, so it travels the ordinary
    // proposal path and lands with the scene (R-21). The proposal record (R-19) explains the
    // draft; this is what dispatch compares against months later, when the proposal is gone.
    ...(skill !== null
      ? {
          draftedWith: {
            skillId: skill.id,
            version: skill.version,
            family: skill.family,
            // Carried so dispatch can tell a narrowed document from a family-wide one months
            // later, when the proposal that explains the draft is long gone.
            ...(skill.models !== undefined ? { models: skill.models } : {}),
          },
        }
      : {}),
  });
  const proposal = await gate.stage({
    kind: "scene-draft",
    summary: `Scene ${number}: ${skeleton.title}`,
    source: "chat:studio",
    targets: [{ path, content: JSON.stringify(skeleton, null, 2) + "\n" }],
    // Recorded on the proposal the skill shaped (R-19), the same discipline as provenance at
    // dispatch — two scenes drafted under different guidance differ for a recoverable reason.
    ...(skill !== null ? { skill } : {}),
  });
  // What this production can actually draw on (SPEC-020 R-7): the world's cast plus its own
  // guests. Counting another production's one-offs would tell the drafting agent a larger cast
  // is available than it may cite without a cross-production warning.
  const characters = pickableSheets(bundle.sheets, input.productionId).filter(
    (s) => s.type === "character" && s.retired !== true,
  ).length;
  // Whichever way it went, the scope line says it (R-20). A fallback nobody is told about looks
  // exactly like a fallback that misfired, and the difference matters when the shots read oddly.
  const guidance =
    skill !== null
      ? ` · drafting guidance: ${skill.id}@v${skill.version} (${skill.family})`
      : " · drafting guidance: general — no skill ships for this model family";
  const scope = `drafts with: ${bundle.meta.name} · canon v${bundle.meta.canonRevision}${
    bundle.meta.tone ? ` · tone: ${bundle.meta.tone}` : ""
  } · ${characters} character${characters === 1 ? "" : "s"} available${guidance}`;
  /*
   * The first free shot id in the whole production (round 3, 2026-08-22). Ids are unique per
   * production, never per scene — takes and selections key by bare shot id — and an agent that
   * numbers from one cannot see the other scenes. Told here so the ordinary path is right; the
   * gate refuses a collision either way, and the repair turn quotes the same rule.
   */
  const shotBase =
    (production?.scenes ?? []).flatMap((s) => orderedShots(s)).reduce((a, shot) => {
      const n = Number(shot.id.replace(/^sh_0*/, ""));
      return Number.isFinite(n) ? Math.max(a, n) : a;
    }, 0) + 1;
  const capability = production && productionShape(production.meta).dispatchCapability === "image" ? "image" : "video";
  /*
   * How each shot is played (issue 3449), asked of the agent that writes the shots. A drafted
   * scene with nothing said of it holds the press on every shot with a person in it, and the
   * prompt this agent authors owns its own words, so the note has to be in that prompt as well.
   * A film's only: a still plays nothing.
   *
   * And where everyone is as each shot opens and ends (issue 3453), which the checks before the
   * shot hold one cut's two sides to: a drafted scene is the plan they are written into first.
   */
  const performance = capability === "video"
    ? " Where a person is in the shot, write its `performance`: what each person wants in this beat, what they feel and how it changes, and what the body does on which words; behaviour, not mood words, and never a person told to stay still. Write its `whereabouts` too: {\"opens\": ..., \"ends\": ...}, where each person and prop is as the shot opens and as it ends, a line each opening on the @mention, then where it is and what it holds; a shot opens in the words the shot before ends in, unless the cut jumps in time or place, and then set `jump`: true."
    : "";
  const instruction = `${scope}${overviewSteer(production?.story)}\n\nDraft scene ${number} in ${path} from this brief: "${input.brief}". Populate \`flow\` as one complete Entry -> shot nodes -> Exit path. Keep the staged entry and exit nodes and their ids stable. Each shot node needs \`kind: "shot"\`, an id derived from its shot id (for example \`sh_40\` uses \`sfn_sh-40\`), and a \`shot\` with id, number, title, description with @mentions for every character and the location, camera, audio, durationSec. Replace the direct Entry -> Exit edge with sequence edges through every shot; each edge needs \`kind: "sequence"\`, \`out\` and \`in\` ports, and an id derived from its adjacent endpoints (for example \`sfe_entry-sh-40\`). Keep \`schemaVersion\`, \`entryNodeId\`, \`exitNodeId\`, and \`storyboardGroups\` intact. Shot ids are unique across the WHOLE production, not per scene: number this scene's shots sh_${shotBase}, sh_${shotBase + 1}, and so on upward, while each shot's own \`number\` field starts at 1 for this scene. Write camera as a complete value: name a fixture the location or the brief already supports and what the camera faces, then the shot size and movement — "at the kettle beside the fridge, facing the hallway; medium close-up, slow push-in". Never invent a fixture, and never write a relative correction such as "closer". Write audio as an object, never a sentence: {"kind": "vo" | "dialogue" | "sfx" | "silence"} with optional "speaker" (a sheet slug) and "line"; a texture like a hum is {"kind": "sfx", "line": "light click and focus hum"}.${performance} Propose an inherits block (location, timeOfDay, tone) where location is a lowercase-kebab slug such as "rehearsal-hall", never prose. The file must stay a valid scene record — the gate refuses anything else at accept. Check canon for anything the brief touches and keep every line consistent with it. Do not touch any other file.`;
  const look = production?.meta.styleOverride?.trim() || bundle.artDirection.description;
  const promptInstruction = `Author each shot's promptOverride as {"text":"one complete prompt", "capability":"${capability}", "sheetVersions":{"sheet-slug":1}}. Read its characters and location through get_sheet first; record their actual versions, never the example version. Read the scene/script and respect explicit framing, duration and silence. Write for ${production?.meta.models?.[capability] ?? skill?.family ?? capability}, within that route's grammar. ${capability === "video" ? "Describe motion, how each person in it plays the shot, camera movement, what changes across the shot and what is heard." : "Describe one visible instant, with no timing, sound or camera-movement instructions."} Translate the effective art direction into this setup; do not paste it or include backstory, other shots or absent characters. Keep @mentions in description to attach references. The application preserves the prompt and adds mechanical bindings and constraints. Effective art direction (source data for your judgment): ${JSON.stringify(look)}`;
  // The drafting agent writes the shots, so it is the one that has to direct them (issues 3273,
  // 3278): the same craft a film's chat threads carry, or a drafted scene comes back as a handful
  // of shots each holding several speakers' lines, which no amount of later chat can recut.
  // And the production's look (design turn 287): a drafted scene of a handheld film was written
  // "locked off" when nothing said how the film is shot.
  const lookLine = production ? lookBrief(production.meta.look) : null;
  const direction = production && productionShape(production.meta).medium === "video" ? `\n\n${FILM_DIRECTION_CRAFT}${lookLine ? `\n\n${lookLine}` : ""}` : "";
  return { proposalId: proposal.id, path, scope, instruction: `${instruction}${direction}\n\n${promptInstruction}`, skill };
}

// ---------------------------------------------------------------------------
// Scene file operations
// ---------------------------------------------------------------------------

/**
 * A scene file stem, or a refusal (review 2026-08-22). The frame schema already constrains the
 * wire, but these functions are also called in-process, and a path decision this consequential
 * is checked where the path is built rather than trusted to every caller. `.` and `..` are
 * excluded by the pattern; separators of either slant never appear.
 */
function sceneStemOrThrow(sceneFile: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(sceneFile) || sceneFile === "." || sceneFile === "..") {
    throw new Error(`"${sceneFile}" is not a scene file name`);
  }
  return sceneFile;
}

/**
 * One scene file, read through the R-1 union (SPEC-029).
 *
 * The projection supplies shared metadata while the shape-preserving caller writes the original
 * bytes, so reading a legacy scene here never migrates it.
 */
async function readScene(
  store: WorldStore,
  productionId: string,
  sceneFile: string,
): Promise<{ scene: Scene; raw: string; path: string }> {
  const path = `productions/${productionId}/scenes/${sceneStemOrThrow(sceneFile)}.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  return { scene: readSceneRecord(raw).scene, raw, path };
}

/**
 * A deletion that would take something with it, refused in the words of what stands in the way.
 *
 * The same discipline as the interactive export gate: the reasons are the answer, not a code —
 * a person told "cannot delete" learns nothing, and a person told "shot 3 has an accepted take"
 * knows exactly what to do next.
 */
export class SceneDeleteRefused extends Error {
  constructor(readonly reasons: string[]) {
    super(reasons.join(" · "));
    this.name = "SceneDeleteRefused";
  }
}

/**
 * Delete a scene, and everything that was only bookkeeping about it (one commit).
 *
 * The file goes, the scene leaves every episode that listed it — a membership naming a scene
 * that does not exist is the exact defect round 3 found on the other side of this — and the
 * selections its shots carried go with it. History keeps the file, so the deletion is a version
 * away from being undone like any other write.
 */
export async function deleteScene(
  store: WorldStore,
  input: {
    productionId: string;
    sceneFile: string;
    source?: string;
    requestId?: string;
    precondition?: WorldStatePrecondition;
  },
): Promise<void> {
  const stem = sceneStemOrThrow(input.sceneFile);
  // Read, refuse, discover and commit inside one gate (codex round 4): a plate attached to an
  // unclaimed kit between the look scan and the commit would otherwise stay owned by a scene
  // that no longer exists. The attachment's own gate lets it in before this one, where the scan
  // finds it, or after, where the scene is gone and the claim is refused.
  await store.gateOp(async () => {
    const production = store.getBundle().productions.find((p) => p.meta.id === input.productionId);
    if (!production) throw new Error(`production ${input.productionId} is not in this world`);
    const path = `productions/${input.productionId}/scenes/${stem}.json`;
    const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
    const { record, scene } = readSceneRecord(raw);

    const blockers = sceneDeleteBlockers(production, scene);
    if (blockers.length > 0) throw new SceneDeleteRefused(blockers);

    const files: CommitFileInput[] = [{ path, action: "delete", baseHash: sha256(raw) }];

    for (const episode of production.episodes) {
      if (!episode.scenes.includes(scene.id)) continue;
      const episodeStem = production.episodeFiles[episode.id];
      if (episodeStem === undefined) continue;
      const episodePath = `productions/${input.productionId}/episodes/${episodeStem}.json`;
      const live = await readFile(toExtendedLength(join(store.dir, fromPortable(episodePath))), "utf8");
      const doc = JsonFile.parse(live);
      doc.set({ scenes: episode.scenes.filter((id) => id !== scene.id) });
      files.push({ path: episodePath, action: "replace", content: doc.serialize(), baseHash: sha256(live) });
    }

    const shotIds = new Set(orderedShots(record).map((shot) => shot.id));
    const remaining = Object.fromEntries(
      Object.entries(production.selections).filter(([shotId]) => !shotIds.has(shotId)),
    );
    if (Object.keys(remaining).length !== Object.keys(production.selections).length) {
      const selectionsPath = `productions/${input.productionId}/selections.json`;
      const live = await readFile(toExtendedLength(join(store.dir, fromPortable(selectionsPath))), "utf8");
      files.push({
        path: selectionsPath,
        action: "replace",
        content: JSON.stringify(remaining, null, 2) + "\n",
        baseHash: sha256(live),
      });
    }

    // Every look this scene held — a member's, or the place's plate — is released in the same
    // commit (codex round 3): once the scene is gone nothing on screen can detach it, and a plate
    // reading occupied for a scene that no longer exists is a claim nobody can clear.
    for (const kit of store.getBundle().referenceKits) {
      if (kit.looks?.some((look) => look.attachedTo?.kind === "scene" && look.attachedTo.productionId === input.productionId && look.attachedTo.sceneId === scene.id)) {
        files.push(...(await sceneLookReleases(store, kit.sheetId, { productionId: input.productionId, sceneId: scene.id })));
      }
    }
    await store.commitUnserialised({
      kind: "scene-delete",
      source: input.source ?? "editor",
      files,
      ...(input.requestId ? { requestId: input.requestId } : {}),
    });
  }, input.precondition);
}

/** Undo (turn 97): v<n> back as a new version; everything between it and now stays in history. */
export async function restoreScene(
  store: WorldStore,
  input: {
    productionId: string;
    sceneFile: string;
    version: number;
    source?: string;
    requestId?: string;
    precondition?: WorldStatePrecondition;
  },
): Promise<void> {
  await store.restoreVersion(
    `productions/${input.productionId}/scenes/${sceneStemOrThrow(input.sceneFile)}.json`,
    input.version,
    input.source ?? "editor",
    input.requestId,
    input.precondition,
  );
}

// ---------------------------------------------------------------------------
// Boards (R-11..R-13, D8): local, deterministic; export files exactly one artifact
// ---------------------------------------------------------------------------

const BOARD_COLS = 4;
const BOARD_CELL = 320;
const BOARD_GAP = 12;

/** Compile the board image from selected/pinned frames — local, free, repeatable (R-11). */
export async function compileBoard(
  store: WorldStore,
  production: ProductionBundle,
  scene: SceneRecord,
  artifacts: readonly ArtifactSidecar[] = [],
): Promise<Uint8Array> {
  const shots = orderedShots(scene);
  const rows = Math.max(1, Math.ceil(shots.length / BOARD_COLS));
  const width = BOARD_COLS * BOARD_CELL + (BOARD_COLS + 1) * BOARD_GAP;
  const height = rows * BOARD_CELL + (rows + 1) * BOARD_GAP;
  const canvas: RgbaImage = solidImage(width, height, [24, 24, 26, 255]);
  for (const [i, shot] of shots.entries()) {
    const selection = production.selections[shot.id];
    const col = i % BOARD_COLS;
    const row = Math.floor(i / BOARD_COLS);
    const x = BOARD_GAP + col * (BOARD_CELL + BOARD_GAP);
    const y = BOARD_GAP + row * (BOARD_CELL + BOARD_GAP);
    // The durable boundary still first (issue 154): it IS a picture, cut for exactly this.
    const boundary = artifacts.find((candidate) => candidate.id === (selection?.startFrameArtifactId ?? null));
    // A take's cell never decodes its media blind: video media is decoded through the poster
    // convention (`frame.png` beside the clip) — handing an .mp4's bytes to the PNG decoder was
    // how every continuity-chained shot silently became a gap (issue 154).
    const takeId = selection?.startFrameTakeId ?? selection?.acceptedTakeId ?? null;
    const take = takeId !== null ? production.takes.find((t) => t.id === takeId) : undefined;
    const cell =
      boundary !== undefined
        ? join(store.dir, "artifacts", boundary.file)
        : take?.media !== undefined && takeId !== null
          ? join(store.dir, "productions", production.meta.id, "takes", takeId, posterNameFor(take.media))
          : null;
    if (cell === null) continue; // an empty slot stays a gap — same discipline as the grid
    try {
      const bytes = await readFile(toExtendedLength(cell));
      drawScaled(canvas, await decodePng(Uint8Array.from(bytes)), x, y, BOARD_CELL, BOARD_CELL);
    } catch {
      /* an unreadable frame stays a gap rather than failing the board */
    }
  }
  return await encodePng(canvas);
}

/**
 * Record the compiled board on the scene (R-12): lives in scene storage, not artifacts (D8).
 *
 * Shape-preserving, deliberately: a compiled board is production output, not authored change —
 * it rides `preserveVersion` for that reason — and SPEC-029 R-10 names board compilation among
 * the things that must not migrate a scene or raise the world. `JsonFile.set` therefore writes
 * `board` onto whichever shape the file already has and leaves the rest of it alone.
 */
export async function landBoard(
  store: WorldStore,
  productionId: string,
  sceneFile: string,
  png: Uint8Array,
  clock: () => string,
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition; sceneId?: string; baseVersion?: number } = {},
): Promise<void> {
  await store.gateOp(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    const { scene, raw, path } = await readScene(store, productionId, sceneFile);
    if (options.sceneId !== undefined && scene.id !== options.sceneId) throw new Error("the scene at that path was replaced");
    if (options.baseVersion !== undefined && scene.version !== options.baseVersion) {
      throw new WorldStateStaleError(`the scene moved to v${scene.version} before its board was compiled`);
    }
    const image = `boards/scene-${scene.number}.png`;
    await atomicWriteFile(join(store.dir, "productions", productionId, fromPortable(image)), png);
    const doc = JsonFile.parse(raw);
    doc.set({ board: { version: scene.version, compiledAt: clock(), image } });
    await store.commitUnserialised({
      kind: "board-compile",
      source: options.source ?? "form",
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw), preserveVersion: true }],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    });
  });
}

/** Export files exactly one artifact per invocation (R-13): a kept snapshot, immutable. */
export async function exportBoard(
  store: WorldStore,
  productionId: string,
  scene: SceneRecord,
  png: Uint8Array,
  clock: () => string,
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<string> {
  const stamp = clock().replace(/[-:TZ.]/g, "").slice(0, 14);
  const actionId = options.requestId && /^act_[0-9A-HJKMNP-TV-Z]{26}$/.test(options.requestId)
    ? options.requestId
    : stamp;
  const file = `board-${productionId}-scene-${scene.number}-v${scene.version}-${actionId}.png`;
  const sidecar: ArtifactSidecar = {
    id: `ar_${ulid()}`,
    kind: "board",
    file,
    hash: artifactShortHash(png),
    origin: { by: "system", producedBy: `board-export:${productionId}/scene-${scene.number}@v${scene.version}` },
    links: [productionId, scene.id],
    created: clock(),
  };
  await store.gateOp(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    await atomicWriteFile(join(store.dir, "artifacts", file), png);
    await store.commitUnserialised({
      kind: "board-export",
      source: options.source ?? "form",
      files: [
        {
          path: `artifacts/${file}.json`,
          action: "create",
          content: JSON.stringify(sidecar, null, 2) + "\n",
          baseHash: null,
        },
      ],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    });
  });
  return file;
}

/**
 * Raw byte sizes for every reference a plan could carry (SPEC-019 R-43, T-24).
 *
 * Planning is pure and cannot stat a file, so the sizes are measured here and handed in. A file
 * that cannot be read counts as zero rather than failing the whole dialog: an unreadable
 * reference is a different problem, and it surfaces where references are resolved.
 */
export async function referenceByteSizes(store: WorldStore, files: readonly string[]): Promise<Record<string, number>> {
  const sizes: Record<string, number> = {};
  for (const file of new Set(files)) {
    try {
      sizes[file] = (await stat(toExtendedLength(join(store.dir, fromPortable(file))))).size;
    } catch {
      sizes[file] = 0;
    }
  }
  return sizes;
}

export { productionAspect, DEFAULT_PRODUCTION_ASPECT } from "@arke-studio/contracts";

export interface ProductionMetadataChanges {
  title?: string;
  medium?: ProductionMedium;
  productionKind?: string | null;
  seriesId?: string | null;
  status?: string;
  aspect?: string;
  frameRate?: FrameRate;
  clipsFrom?: "frames" | "references";
  /** Design turn 287: the production's look, whole; null clears it. */
  look?: ProductionLook | null;
}

/** A look with nothing in it is no look: an empty object would raise the world for nothing. */
function storedLook(look: ProductionLook | null): ProductionLook | undefined {
  return look === null || Object.keys(look).length === 0 ? undefined : look;
}

export function validateProductionMetadataChanges(
  production: ProductionBundle,
  changes: ProductionMetadataChanges,
) {
  const currentShape = productionShape(production.meta);
  const requestedMedium = changes.medium === undefined
    ? currentShape.medium
    : resolveMedium({ format: legacyFormatFor(changes.medium), medium: changes.medium });
  const defaultKind = changes.medium === "interactive-video"
    ? "interactive"
    : productionShape({ format: legacyFormatFor(requestedMedium), medium: requestedMedium }).kind;
  const requestedKind = changes.productionKind !== undefined
    ? changes.productionKind ?? defaultKind
    : changes.medium !== undefined
      ? defaultKind
      : currentShape.kind;
  const nextShape = productionShape({
    format: legacyFormatFor(requestedMedium),
    medium: requestedMedium,
    kind: requestedKind,
  });
  if (currentShape.isEpisodic !== nextShape.isEpisodic) {
    throw new Error("Changing whether a production is episodic requires a new production so its Season and Series identities stay coherent.");
  }
  // An audio drama's plan is its own record, written with it at schema 90 (SPEC-057 R-82). A
  // production.json edit can neither make that record nor take it away, so it is a new production.
  if (currentShape.isAudioDrama !== nextShape.isAudioDrama) {
    throw new Error("Changing whether a production is an audio drama requires a new production so its plan is made with it.");
  }
  if (currentShape.hasChapters !== nextShape.hasChapters && production.chapters.length > 0) {
    throw new Error("The production medium cannot change while it has chapters.");
  }
  if (currentShape.hasScenes !== nextShape.hasScenes && production.scenes.length > 0) {
    throw new Error("The production medium cannot change while it has scenes.");
  }
  if (
    changes.frameRate !== undefined &&
    changes.frameRate !== (production.meta.frameRate ?? 24) &&
    production.timeline !== undefined &&
    production.timeline.status !== "absent"
  ) {
    throw new Error("The frame rate is fixed after the production timeline is materialised.");
  }
  const canonicalAspect = changes.aspect === undefined ? undefined : normalizeAspect(changes.aspect);
  if (changes.aspect !== undefined && canonicalAspect === null) {
    throw new Error(`"${changes.aspect}" is not an aspect — two numbers around a colon, like 9:16`);
  }
  return { requestedMedium, requestedKind, nextShape, canonicalAspect };
}

/** Apply carded production metadata through production.json and the versioned Series records it names. */
export async function updateProductionMetadata(
  store: WorldStore,
  productionId: string,
  changes: ProductionMetadataChanges,
  options: { source: string; requestId: string; precondition: WorldStatePrecondition },
): Promise<CommitResult> {
  const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
  if (!production) throw new Error(`production ${productionId} is not in this world`);
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  const { requestedMedium, requestedKind, nextShape, canonicalAspect } =
    validateProductionMetadataChanges(production, changes);
  const plainShape = productionShape({ format: legacyFormatFor(requestedMedium) });
  const carriesNewModel = requestedMedium !== plainShape.medium || requestedKind !== plainShape.kind;
  doc.set({
    ...(changes.title !== undefined ? { title: changes.title } : {}),
    ...(changes.status !== undefined ? { status: changes.status } : {}),
    ...(changes.medium !== undefined || changes.productionKind !== undefined
      ? {
          format: legacyFormatFor(requestedMedium),
          medium: carriesNewModel ? requestedMedium : undefined,
          kind: carriesNewModel ? requestedKind : undefined,
        }
      : {}),
    ...(canonicalAspect ? { aspect: canonicalAspect } : {}),
    ...(changes.frameRate !== undefined ? { frameRate: changes.frameRate } : {}),
    ...(changes.clipsFrom !== undefined ? { clipsFrom: changes.clipsFrom } : {}),
    ...(changes.look !== undefined ? { look: storedLook(changes.look) } : {}),
    updated: store.now(),
  });
  ProductionSchema.parse(doc.value);

  const files: CommitFileInput[] = [
    { path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) },
  ];
  if (changes.seriesId !== undefined) {
    if (!nextShape.isEpisodic && changes.seriesId !== null) {
      throw new Error("Only an episodic production can belong to a Series.");
    }
    const target = changes.seriesId === null
      ? undefined
      : store.getBundle().series.find((series) => series.id === changes.seriesId);
    if (changes.seriesId !== null && !target) throw new Error(`series ${changes.seriesId} is not in this world`);
    for (const series of store.getBundle().series) {
      const belongs = series.seasons.includes(productionId);
      const shouldBelong = series.id === changes.seriesId;
      if (belongs === shouldBelong) continue;
      const seriesPath = `series/${series.id}.json`;
      const seriesRaw = await readFile(toExtendedLength(join(store.dir, fromPortable(seriesPath))), "utf8");
      const seriesDoc = JsonFile.parse(seriesRaw);
      seriesDoc.set({
        seasons: shouldBelong
          ? [...series.seasons.filter((id) => id !== productionId), productionId]
          : series.seasons.filter((id) => id !== productionId),
        updated: store.now(),
      });
      SeriesSchema.parse(seriesDoc.value);
      files.push({
        path: seriesPath,
        action: "replace",
        content: seriesDoc.serialize(),
        baseHash: sha256(seriesRaw),
      });
    }
  }
  return store.commit(
    {
      kind: "production-edit",
      source: options.source,
      files,
      requestId: options.requestId,
      ...(changes.frameRate !== undefined ? { raiseSchemaVersion: 5 } : {}),
    },
    undefined,
    options.precondition,
  );
}

/**
 * Change the aspect a production delivers in (issue 389) — the one editable delivery-profile
 * field, through the same commit machinery everything else uses. Production meta is unversioned
 * (§2.4.1): the change history is the commit's change line, and `updated` moves so the record
 * says when. Validation is the same normalize-or-refuse the create path applies; there is no
 * silent fallback, because a stored shape no route can parse fails at the worst possible time.
 */
export async function setProductionAspect(
  store: WorldStore,
  productionId: string,
  aspect: string,
): Promise<string> {
  const canonical = normalizeAspect(aspect);
  if (canonical === null) {
    throw new Error(`"${aspect}" is not an aspect — two numbers around a colon, like 9:16`);
  }
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  doc.set({ aspect: canonical, updated: store.now() });
  await store.commit({
    kind: "production-edit",
    source: "form",
    files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) }],
  });
  return canonical;
}

/**
 * What the production's clips are made from (issue 3185), through the same commit as the aspect.
 * `frames` is written rather than removed, so a person who chose it has a record that they did.
 */
export async function setProductionClipsFrom(
  store: WorldStore,
  productionId: string,
  clipsFrom: "frames" | "references",
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  doc.set({ clipsFrom, updated: store.now() });
  ProductionSchema.parse(doc.value);
  await store.commit(
    {
      kind: "production-edit",
      source: options.source ?? "form",
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) }],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    },
    undefined,
    options.precondition,
  );
}

/**
 * The production's look (design turn 288a), written whole from Production settings, through the
 * same commit as the clip source. `null` or an empty look clears it, so the world is only raised
 * (schema 148) by a look that says something.
 */
export async function setProductionLook(
  store: WorldStore,
  productionId: string,
  look: ProductionLook | null,
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  doc.set({ look: storedLook(look), updated: store.now() });
  ProductionSchema.parse(doc.value);
  await store.commit(
    {
      kind: "production-edit",
      source: options.source ?? "form",
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) }],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    },
    undefined,
    options.precondition,
  );
}

/** Set or clear the production's scoped rendering style through its existing metadata record. */
export async function setProductionStyle(
  store: WorldStore,
  productionId: string,
  style: string | null,
  options: { source?: string; requestId?: string; precondition?: WorldStatePrecondition } = {},
): Promise<void> {
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  doc.set({ styleOverride: style?.trim() || undefined, updated: store.now() });
  await store.commit(
    {
      kind: "production-edit",
      source: options.source ?? "form",
      files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) }],
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    },
    undefined,
    options.precondition,
  );
}

/**
 * Which model this production reaches for, for one capability (SPEC-033 R-74..R-76).
 *
 * The same commit machinery every other production field uses: no new authority, no second
 * gate, no bypass. This is the one write in SPEC-033 that reaches a world, and it takes the
 * ordinary path deliberately — the alternative was app settings keyed by production id, and
 * production ids are world-scoped, so two copies of a world would collide and a world moved to
 * another machine would lose the choice.
 *
 * `null` clears the choice rather than storing an absence: a production with no choice opens
 * the picker on whatever it would have opened on anyway, which is not the same as one pinned to
 * that model.
 */
export async function setProductionModel(
  store: WorldStore,
  productionId: string,
  capability: Capability,
  modelId: string | null,
  options: {
    source?: string; requestId?: string; precondition?: WorldStatePrecondition;
    /** The effort kept with a language model (design turn 195), by the model's reference. */
    variant?: { model: string; name: string };
  } = {},
): Promise<void> {
  const path = `productions/${productionId}/production.json`;
  const raw = await readFile(toExtendedLength(join(store.dir, fromPortable(path))), "utf8");
  const doc = JsonFile.parse(raw);
  // `doc.value` is the parsed object, and `JsonFile` preserves keys it does not know about.
  // Re-validating the whole strict schema to read one field would make this the only production
  // write that refuses because some unrelated part of the file failed to parse.
  const current = (doc.value["models"] ?? {}) as Record<string, string>;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(current)) if (key !== capability) next[key] = value;
  if (modelId !== null) next[capability] = modelId;
  // Clearing the last entry removes the key rather than leaving `{}` behind — `JSON.stringify`
  // omits an `undefined` value, and an empty object on disk reads as a choice that was made and
  // then emptied, which is a different thing from never having made one.
  // The efforts kept for language models follow the same rule as the choice they belong to: a
  // cleared choice lets go of them, and a kept effort replaces only its own model's.
  const keptVariants = doc.value["llmVariants"] as Record<string, string> | undefined;
  const variants = capability !== "llm" ? keptVariants
    : modelId === null ? undefined
    : options.variant !== undefined ? { ...keptVariants, [options.variant.model]: options.variant.name }
    : keptVariants;
  doc.set({
    models: Object.keys(next).length > 0 ? next : undefined,
    ...(capability === "llm" ? { llmVariants: variants } : {}),
    updated: store.now(),
  });
  await store.commit({
    kind: "production-edit",
    source: options.source ?? "form",
    files: [{ path, action: "replace", content: doc.serialize(), baseHash: sha256(raw) }],
    ...(options.requestId ? { requestId: options.requestId } : {}),
    // No schema raise, and deliberately. `aspect` (issue 389) is the precedent this follows
    // exactly: an optional production field written only when somebody asks for it, on a
    // production they were looking at. Raising the boundary would make every world this build
    // touches unreadable by the previous release, which is a far larger promise than one
    // optional key is worth — and it is the reason the eager migration went, because *that*
    // would have written the field into every production of every world on open.
  }, undefined, options.precondition);
}

// ---------------------------------------------------------------------------
// Dispatch composition (T-18): the plan becomes SPEC-009 requests, verbatim
// ---------------------------------------------------------------------------

/**
 * The plan's compiled passes, as queue requests (issue 398). Composition is a field mapping and
 * nothing else: the compiler owns the route, the prompt, the wire parameters, the estimate and
 * the refusals, so the object the dialog reviewed, the durable plan (#391) will persist, and the
 * job the queue runs are one object rather than three derivations that can drift.
 */
export function composeDispatches(
  worldId: string,
  productionId: string,
  scene: SceneRecord,
  plan: ScenePlan,
  model: ManifestModel,
  world: WorldBundle,
  manifest?: import("@arke-studio/contracts").ModelManifest,
  acknowledgedRecommendationIds?: string[],
  assessedAt?: string,
): EnqueueInput[] {
  const look = world.productions.find((production) => production.meta.id === productionId)?.meta.look;
  return compilePasses({ productionId, scene, plan, model, world, manifest, acknowledgedRecommendationIds, assessedAt, look }).map((pass) => ({
    worldId,
    productionId,
    target: pass.target,
    capability: pass.model.capability,
    provider: pass.model.provider,
    model: pass.model.id,
    params: pass.params,
    estimatedMicroUsd: pass.estimatedMicroUsd,
    landing: pass.landing,
  }));
}

export { planScene };
