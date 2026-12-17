import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  SCREEN_ADAPTATION_RECORD_SCHEMA_VERSION, SCREEN_INVENT_QUOTE_SCHEMA_VERSION, hasScreenInventQuote,
  FILM_RELEASE_TARGET_SCHEMA_VERSION, ProductionSetupDraftSchema, ProductionSetupStateSchema, ProductionSetupOriginSchema, PRODUCTION_SETUP_SCHEMA_VERSION,
  AUDIO_DRAMA_KIND, DEFAULT_AUDIO_DRAMA_PLAN, GRAPHIC_NOVEL_KIND, NEW_COMIC_PLAN, adaptableStories, applyProductionSetupUpdate, ulid,
  type ConversationId, type ProductionSetupCommand, type ProductionSetupDraft, type ProductionSetupState, type ProductionSetupUpdate,
  type WorldBundle, type WorldChatCheckReceipt, type WorldChatLoaded,
} from "@arke-studio/contracts";
import { chaptersReadWhole } from "../world-chat/source-reads.js";
import { adaptationDecision, assertInventQuotes, SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION } from "./setup-adaptation.js";
import { newScreenAdaptation, screenAdaptation, screenAdaptationSourceHash, type ScreenAdaptationStep } from "@arke-studio/contracts";
import { chapterFence } from "../world-chat/target-reads.js";
import { WriteQueue } from "../change-log.js";
import { createProductionFromPlan } from "./ops.js";
import { SCENE_SONG_WINDOW_SCHEMA_VERSION } from "./scene-record.js";
import { planProductionSetup, setupSourceDigest } from "./setup-plan.js";
import { screenSourceBeats } from "./screen-adaptation.js";
import { WorldChatStore, conversationDir } from "../world-chat/store.js";
import { foldConversation } from "../world-chat/fold.js";
import { WorldChatService } from "../world-chat/service.js";
import { ADAPT_FROM_SCHEMA_VERSION, AUDIO_DRAMA_SCHEMA_VERSION, COMIC_ADAPTATION_SCHEMA_VERSION, COMIC_ORIGINAL_SCHEMA_VERSION, COMIC_PANELS_SCHEMA_VERSION, COMIC_USUAL_SCHEMA_VERSION, COMIC_PILOT_SCHEMA_VERSION, CommitStaleError, NARRATOR_SAMPLES_SCHEMA_VERSION, PRODUCTION_TARGET_SCHEMA_VERSION, WORLD_MODELS_SCHEMA_VERSION } from "../world/commit.js";

/**
 * An audio drama's plan rests on the whole story (SPEC-057 R-5, codex on PR 1866): a plan
 * proposed for a story it adapts is refused until this conversation has read every active chapter
 * of it whole, and the refusal names what is left, so Arke reads on rather than plans blind.
 */
export function assertSourceReadForPlan(
  bundle: WorldBundle, update: ProductionSetupUpdate, draft: ProductionSetupDraft, receipts: readonly WorldChatCheckReceipt[],
): void {
  // A graphic novel can preview just the requested chapters; each planned source still needs a current full read.
  const plansAudio = !!update.fields?.audioDrama && draft.kind === AUDIO_DRAMA_KIND;
  const plansPages = !!update.fields?.graphicNovel && update.fields.graphicNovel.chapters.length > 0 && draft.kind === GRAPHIC_NOVEL_KIND;
  // Said here so the turn can repair it: in a real run Arke put the lines in its reply and left the plan blocked (0.5.103).
  if (plansPages && !draft.source && update.fields!.graphicNovel!.chapters.some(chapter => chapter.about === undefined)) {
    throw new Error("Each chapter of an original book says what happens in it: give every chapter in fields.graphicNovel.chapters an about line, and send the whole plan again.");
  }
  const spine = update.adaptation?.step === "spine" && screenAdaptation(draft.kind,draft.source);
  if ((!plansAudio && !plansPages && !spine) || !draft.source) return;
  const story = bundle.productions.find(production => production.meta.id === draft.source!.productionId);
  if (!story) { if (spine) throw new Error("The source story is no longer here."); return; }
  const selected = plansPages ? new Set(update.fields!.graphicNovel!.chapters.map(chapter => chapter.from)) : null;
  const chapters = story.chapters.filter(chapter => chapter.retired !== true && (!selected || selected.has(chapter.order))).sort((a, b) => a.order - b.order);
  const read = chaptersReadWhole(receipts, story.meta.id, chapterId => chapterFence(story, chapterId));
  const unread = chapters.filter(chapter => !read.has(chapter.id));
  if (unread.length === 0) {
    // The snapshot certified by the receipts stays with this proposal until the author replaces the Spine.
    if (spine && draft.adaptation) {
      draft.adaptation.sourceHash = screenAdaptationSourceHash(story);
      draft.adaptation.readChapters = chapters.length;
    }
    return;
  }
  throw new Error(`${plansPages ? "Read every selected chapter of" : "Read all of"} “${story.meta.title}” before proposing the plan: ${chapters.length - unread.length} of ${chapters.length} chapters read whole. Still to read with get_chapter (no section): ${unread.slice(0, 40).map(chapter => chapter.id).join(", ")}${unread.length > 40 ? ", …" : ""}.`);
}

/** What a door may say about the production before setup opens (SPEC-057 R-3). */
export type ProductionSetupSeed = NonNullable<Extract<ProductionSetupCommand["action"], { operation: "start" }>["seed"]>;
import { WorldStateStaleError, type WorldStore } from "../world/store.js";
import { toExtendedLength } from "../world/paths.js";

/**
 * Adapt from names a story in this world (SPEC-052 R-1): refused before it is written, whether the
 * rail or Arke named it, so a draft never holds a source the rail would not have offered.
 */
export function assertAdaptableSource(world: WorldStore, update: ProductionSetupUpdate): void {
  const source = update.fields?.source;
  if (!source) return;
  if (!adaptableStories(world.getBundle().productions).some(story => story.id === source.productionId)) {
    throw new Error("Adapt from names a story with chapters in this world. Choose one from the list.");
  }
}

/**
 * The world is raised past the builds that cannot read a setup's source (design turn 205) before
 * the first draft naming one is written, as models are (design turn 153).
 */
export async function fenceAdaptableSource(world: WorldStore, update: ProductionSetupUpdate): Promise<void> {
  if (update.fields?.filmTarget) await world.ensureSchemaVersion(FILM_RELEASE_TARGET_SCHEMA_VERSION, "production-setup");
  if (update.fields?.source) await world.ensureSchemaVersion(ADAPT_FROM_SCHEMA_VERSION, "production-setup");
  // A Target is carried by the draft once it is a micro drama: chosen, or seeded by the change of
  // format (SPEC-052 R-6). Raised for either, since the seeding happens inside the update.
  if (update.fields?.target || update.fields?.kind === "microdrama") await world.ensureSchemaVersion(PRODUCTION_TARGET_SCHEMA_VERSION, "production-setup");
  // The audio-drama kind and its plan are strict draft fields older builds cannot read (SPEC-057).
  if (update.fields?.kind === AUDIO_DRAMA_KIND || update.fields?.audioDrama) await world.ensureSchemaVersion(AUDIO_DRAMA_SCHEMA_VERSION, "production-setup");
  if (update.fields?.narratorSamples) await world.ensureSchemaVersion(NARRATOR_SAMPLES_SCHEMA_VERSION, "production-setup");
  // A graphic novel's kind, plan and question are strict draft fields a build of 114 cannot read (turn 249).
  if (update.fields?.kind === GRAPHIC_NOVEL_KIND || update.fields?.graphicNovel || update.fields?.comicAsk) await world.ensureSchemaVersion(COMIC_ADAPTATION_SCHEMA_VERSION, "production-setup");
  if (update.fields?.comicAsk === "usual") await world.ensureSchemaVersion(COMIC_USUAL_SCHEMA_VERSION, "production-setup");
  if (update.fields?.graphicNovel?.pilotFrom !== undefined) await world.ensureSchemaVersion(COMIC_PILOT_SCHEMA_VERSION, "production-setup");
  // The mode's question and answer are strict setup fields a build of 122 cannot read (turn 269).
  // A new graphic novel's plan says Panel by panel from its first revision (turn 272), so its kind raises for it too.
  if (update.fields?.kind === GRAPHIC_NOVEL_KIND || update.fields?.comicAsk === "mode" || update.fields?.graphicNovel?.mode !== undefined) await world.ensureSchemaVersion(COMIC_PANELS_SCHEMA_VERSION, "production-setup");
  if (update.fields?.graphicNovel?.noPicture !== undefined || update.fields?.graphicNovel?.chapters.some(chapter => chapter.about !== undefined)) await world.ensureSchemaVersion(COMIC_ORIGINAL_SCHEMA_VERSION, "production-setup");
  // A scene's place in the song is a strict draft field a build of 134 cannot read (issue 3100).
  if (update.scenes?.some(scene => scene.songWindow != null)) await world.ensureSchemaVersion(SCENE_SONG_WINDOW_SCHEMA_VERSION, "production-setup");
}

function initialState(worldId: string, setupId: ConversationId, seed?: ProductionSetupSeed): ProductionSetupState {
  const kind = seed?.kind ?? "film";
  return { status: "draft", review: null, draft: ProductionSetupDraftSchema.parse({
    schemaVersion: 1, setupId, worldId, revision: 1, title: seed?.title ?? "", kind, aspect: "16:9", frameRate: 24,
    narrative: {}, arcs: [], references: [], openQuestions: [], episodes: [], scenes: [],
    ...(seed?.source ? { source: seed.source } : {}),
    ...(screenAdaptation(kind,seed?.source) ? {adaptation:newScreenAdaptation()} : {}),
    // An audio drama opens on the default plan until Arke has read the story (SPEC-057 D-2).
    ...(kind === AUDIO_DRAMA_KIND ? { audioDrama: DEFAULT_AUDIO_DRAMA_PLAN } : {}),
    // A graphic novel opens on the default plan, in the style its door chose (turns 248a, 249b).
    ...(kind === GRAPHIC_NOVEL_KIND ? { graphicNovel: { ...NEW_COMIC_PLAN, ...(seed?.comicStyle ? { style: seed.comicStyle } : {}) } } : {}),
  }) };
}

/** One lifecycle authority per open WorldStore, never an application-global draft sandbox. */
export class ProductionSetupService {
  private readonly queues = new Map<string, WriteQueue>();
  constructor(private readonly world: WorldStore) {}

  private serial<T>(id: ConversationId, work: () => Promise<T>): Promise<T> {
    let queue = this.queues.get(id);
    if (!queue) { queue = new WriteQueue(); this.queues.set(id, queue); }
    let result!: T;
    return queue.enqueue(async () => { result = await work(); }).then(() => result);
  }
  private log(id: ConversationId) { return new WorldChatStore(conversationDir(this.world.dir, id)); }
  private async read(id: ConversationId, allMessages = false): Promise<WorldChatLoaded> {
    const log = this.log(id);
    const meta = await log.readMeta();
    if (!meta) throw new Error("This production setup no longer exists.");
    const { events, problems } = await log.read();
    if (problems.some(problem => problem.kind === "interior-corruption" || problem.kind === "foreign-write")) {
      throw new Error("This setup has an unreadable conversation record. Reopen it before making changes.");
    }
    if (events.length === 0) {
      // A saved setup route can also resume a crash immediately after the empty header landed.
      await log.append({ type: "conversation.created", title: "New production",
        entryContext: { kind: "production-setup", setupId: id } }, { at: this.world.now(), expectedSeq: 0 });
      return this.read(id);
    }
    const view = foldConversation(id, meta.createdAt, events, allMessages ? {messageLimit: events.length} : {}).view;
    // Both appends are durable individually. If startup stopped after the context, complete
    // only that recognizable empty setup; never replace a malformed or unrelated conversation.
    if (!view.productionSetup && events.length === 1 && events[0]!.event.type === "conversation.created" &&
        view.entryContext?.kind === "production-setup" && view.entryContext.setupId === id) {
      await this.append(id, view, initialState(this.world.worldId, id));
      return this.read(id);
    }
    if (!view.productionSetup || view.productionSetup.draft.worldId !== this.world.worldId ||
        view.productionSetup.draft.setupId !== id) throw new Error("This setup belongs to another world.");
    return view;
  }
  private async append(id: ConversationId, view: WorldChatLoaded, state: ProductionSetupState): Promise<ProductionSetupState> {
    state = ProductionSetupStateSchema.parse(state);
    await this.log(id).append({ type: "production-setup.updated", state }, { at: this.world.now(), expectedSeq: view.seq });
    return state;
  }
  private editable(view: WorldChatLoaded, expectedRevision?: number, idle = false) {
    const state = view.productionSetup!;
    if (!["draft", "reviewed"].includes(state.status)) throw new Error("Resolve this production's creation before changing or discarding its setup.");
    if (expectedRevision !== undefined && state.draft.revision !== expectedRevision) throw new Error("Production so far changed. Review the current outline.");
    if (idle && view.activeRun) throw new Error("Wait for Arke to finish, or stop the turn before reviewing.");
    return state;
  }

  async start(id: ConversationId, seed?: ProductionSetupSeed): Promise<ProductionSetupState> {
    return this.serial(id, async () => {
      await this.world.ensureSchemaVersion(PRODUCTION_SETUP_SCHEMA_VERSION, "production-setup");
      // A seed only describes a setup about to begin. A retried start of one that began returns
      // it, whatever has since become of the story the seed named: the seed is ignored there, so
      // it must not be judged there either.
      const begun = await this.log(id).readMeta()
        && (await this.log(id).read()).events.some(envelope => envelope.event.type === "production-setup.updated");
      if (begun) return (await this.read(id)).productionSetup!;
      // A seed is checked and fenced exactly as the same fields arriving in an update would be.
      if (seed?.source || seed?.kind) {
        const asUpdate: ProductionSetupUpdate = { expectedRevision: 1, fields: {
          ...(seed.kind ? { kind: seed.kind } : {}), ...(seed.source ? { source: seed.source } : {}),
        } };
        assertAdaptableSource(this.world, asUpdate);
        if (screenAdaptation(seed.kind ?? "film", seed.source)) await this.world.ensureSchemaVersion(SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION, "production-setup");
        await fenceAdaptableSource(this.world, asUpdate);
      }
      return this.world.ownedWrite(async () => {
        const log = this.log(id);
        const meta = await log.readMeta();
        if (meta) {
          const events = (await log.read()).events;
          if (events.some(envelope => envelope.event.type === "production-setup.updated")) return (await this.read(id)).productionSetup!;
          if (events.some(envelope => envelope.event.type !== "conversation.created" ||
              envelope.event.entryContext.kind !== "production-setup" || envelope.event.entryContext.setupId !== id)) {
            throw new Error("That conversation is not a production setup.");
          }
        } else await log.create(id, this.world.now());
        const current = await log.read();
        if (!current.events.length) await log.append({
          type: "conversation.created", title: "New production", entryContext: { kind: "production-setup", setupId: id },
        }, { at: this.world.now() });
        const state = initialState(this.world.worldId, id, seed);
        await log.append({ type: "production-setup.updated", state }, { at: this.world.now() });
        return state;
      });
    });
  }

  stop(id: ConversationId): Promise<ProductionSetupState> {
    // Admit the terminal write synchronously after Stop, ahead of a following world close.
    // Waiting on the per-setup queue first would let close fence out the user's decision.
    return this.world.ownedWrite(async () => {
      const view = await this.read(id);
      if (view.activeRun) await this.log(id).append({ type: "run.finished", run: {
        ...view.activeRun, status: "cancelled", endedAt: this.world.now(), safeDetail: "stopped by the user",
      } }, { at: this.world.now() });
      return view.productionSetup!;
    });
  }

  async adaptationStep(id: ConversationId, revision:number, step:ScreenAdaptationStep, decision:"accept"|"change"|"reopen"): Promise<ProductionSetupState> {
    return this.serial(id, () => this.world.gateOp(async () => {
      const acceptingVerdicts = step === "verdicts" && decision === "accept";
      const view = await this.read(id, acceptingVerdicts);
      const state = this.editable(view, revision, true);
      if (acceptingVerdicts && hasScreenInventQuote(state.draft.adaptation)) assertInventQuotes(state.draft.adaptation!.verdicts!, view.messages);
      const draft = adaptationDecision(state.draft, this.world.getBundle(), step, decision);
      await this.world.ensureSchemaVersionInGate(hasScreenInventQuote(draft.adaptation) ? SCREEN_INVENT_QUOTE_SCHEMA_VERSION : SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION, "production-setup");
      return this.append(id, view, {draft, status: "draft", review: null});
    }, () => null));
  }

  async update(id: ConversationId, update: ProductionSetupUpdate): Promise<ProductionSetupState> {
    return this.serial(id, async () => {
      // A draft carrying models is past their boundary (design turn 153): the strict draft of
      // an older build would refuse the whole setup. Raised before the write, as `start` does.
      if (update.fields?.models && Object.keys(update.fields.models).length > 0) {
        await this.world.ensureSchemaVersion(WORLD_MODELS_SCHEMA_VERSION, "production-setup");
      }
      if (update.adaptation) throw new Error("A setup turn proposes adaptation steps. Use the step decision to accept or reopen one.");
      assertAdaptableSource(this.world, update);
      if (update.fields?.kind || update.fields?.source) {
        const previous = await this.world.ownedWrite(async () => (await this.read(id)).productionSetup!.draft);
        if (screenAdaptation(update.fields.kind ?? previous.kind, update.fields.source === undefined ? previous.source : update.fields.source)) {
          await this.world.ensureSchemaVersion(SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION, "production-setup");
        }
      }
      await fenceAdaptableSource(this.world, update);
      return this.world.ownedWrite(async () => {
      const view = await this.read(id);
      const state = this.editable(view, update.expectedRevision);
      const draft = applyProductionSetupUpdate(state.draft, update);
      return this.append(id, view, { draft, status: "draft", review: null });
      });
    });
  }

  async review(id: ConversationId, expectedRevision: number): Promise<ProductionSetupState> {
    return this.serial(id, () => this.world.gateOp(async () => {
      const view = await this.read(id);
      const state = this.editable(view, expectedRevision, true);
      const bundle = this.world.getBundle();
      const plan = planProductionSetup(bundle, state.draft, this.world.now(), await screenSourceBeats(this.world, state.draft));
      if (plan.initialContent?.adaptation) await this.world.ensureSchemaVersionInGate(hasScreenInventQuote(plan.initialContent.adaptation.plan) ? SCREEN_INVENT_QUOTE_SCHEMA_VERSION : SCREEN_ADAPTATION_RECORD_SCHEMA_VERSION, "production-setup");
      return this.append(id, view, {
        draft: state.draft, status: "reviewed",
        review: { id: ulid(), plan, sourceDigest: setupSourceDigest(bundle, state.draft.source?.productionId, !!plan.initialContent?.adaptation) },
      });
    }, () => null));
  }

  private async linked(id: ConversationId, state: ProductionSetupState): Promise<string | null> {
    const productionId = state.review?.plan.production.id ?? state.productionId;
    if (!productionId) return null;
    let raw: string;
    try { raw = await readFile(toExtendedLength(join(this.world.dir, "productions", productionId, "setup-origin.json")), "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
    const link = ProductionSetupOriginSchema.parse(JSON.parse(raw));
    if (link.worldId !== this.world.worldId || link.setupId !== id ||
        link.revision !== state.draft.revision || link.productionId !== productionId ||
        link.requestId !== state.review?.id) throw new Error("The production's creation record does not match this review.");
    if (!this.world.getBundle().productions.some(production => production.meta.id === productionId)) {
      throw new Error("Creation is awaiting world recovery. Close and reopen this world.");
    }
    return productionId;
  }

  private async attach(id: ConversationId, state: ProductionSetupState, productionId: string): Promise<ProductionSetupState> {
    return this.world.ownedWrite(async () => {
      let view = await this.read(id);
      if (view.entryContext?.kind !== "production" || view.entryContext.productionId !== productionId) {
        await this.log(id).append({
          type: "conversation.metadata-updated", title: state.draft.title, entryContext: { kind: "production", productionId },
        }, { at: this.world.now(), expectedSeq: view.seq });
        view = await this.read(id);
      }
      if (view.productionSetup!.status === "created") return view.productionSetup!;
      return this.append(id, view, { ...state, status: "created", productionId });
    });
  }

  async create(id: ConversationId, expectedRevision: number, reviewId: string): Promise<ProductionSetupState> {
    return this.serial(id, async () => {
      let fresh = false;
      let state = await this.world.ownedWrite(async () => {
        const view = await this.read(id);
        const current = view.productionSetup!;
        if (current.draft.revision !== expectedRevision || current.review?.id !== reviewId) throw new Error("This review has changed. Review the current outline.");
        if (current.status === "creating" || current.status === "created") return current;
        this.editable(view, expectedRevision, true);
        if (current.status !== "reviewed" || !current.review) throw new Error("Review this outline before creating the production.");
        fresh = true;
        return this.append(id, view, { ...current, status: "creating" });
      });
      const existing = await this.linked(id, state);
      if (existing) return this.attach(id, state, existing);
      // A prior creating record can represent a committing journal, even without a visible link.
      // Never retry it until reopening has resolved that journal's rollback/roll-forward decision.
      if (!fresh || this.uncertain.has(id)) throw new Error("Creation is awaiting recovery. Close and reopen this world.");
      this.uncertain.add(id);
      try {
        const review = state.review!;
        // A season carrying a Target is past the builds that read season.json without it.
        if (review.plan.initialSeason?.target) await this.world.ensureSchemaVersion(PRODUCTION_TARGET_SCHEMA_VERSION, "production-setup");
        await createProductionFromPlan(this.world, review.plan, {
          source: "production-setup", requestId: review.id,
          precondition: () => setupSourceDigest(this.world.getBundle(), state.draft.source?.productionId, !!review.plan.initialContent?.adaptation) === review.sourceDigest
            ? null : "The world changed after review. Review the outline again.",
        });
      } catch (error) {
        if (error instanceof CommitStaleError || error instanceof WorldStateStaleError) {
          this.uncertain.delete(id);
          state = await this.world.ownedWrite(async () => {
            const view = await this.read(id);
            return this.append(id, view, { draft: state.draft, status: "draft", review: null });
          });
        }
        throw error;
      }
      return this.attach(id, state, state.review!.plan.production.id);
    });
  }
  private readonly uncertain = new Set<string>();

  /** Called only after WorldStore.open has resolved every pending authored commit journal. */
  async recover(id: ConversationId): Promise<ProductionSetupState> {
    return this.serial(id, async () => {
      const state = await this.world.ownedWrite(async () => (await this.read(id)).productionSetup!);
      const productionId = await this.linked(id, state);
      if (productionId) return this.attach(id, state, productionId);
      if (state.status !== "creating") return state;
      this.uncertain.delete(id);
      return this.world.ownedWrite(async () => {
        const view = await this.read(id);
        return this.append(id, view, { draft: state.draft, status: "draft", review: null,
          problem: "Creation did not land. Review the retained outline to try again." });
      });
    });
  }

  async resume(id: ConversationId): Promise<ProductionSetupState> {
    return this.serial(id, async () => {
      const state = await this.world.ownedWrite(async () => (await this.read(id)).productionSetup!);
      const productionId = await this.linked(id, state);
      if (productionId) return this.attach(id, state, productionId);
      return state;
    });
  }

  async discard(id: ConversationId): Promise<ProductionSetupState> {
    return this.serial(id, () => this.world.ownedWrite(async () => {
      const view = await this.read(id);
      const state = this.editable(view, undefined, true);
      if (await this.linked(id, state)) throw new Error("This setup has already created a production.");
      await new WorldChatService(this.world.dir).delete(id, ulid());
      return { draft: state.draft, status: "discarded", review: null };
    }));
  }
}

const services = new WeakMap<WorldStore, ProductionSetupService>();
export function productionSetups(world: WorldStore): ProductionSetupService {
  let service = services.get(world);
  if (!service) { service = new ProductionSetupService(world); services.set(world, service); }
  return service;
}

export async function recoverProductionSetups(world: WorldStore): Promise<void> {
  const service = productionSetups(world);
  // The rows it finds become the store's own rather than being discovered again (issue 2780).
  const found = await world.operationalWrite(() => world.discoverConversations(), discovered => discovered.summaries);
  const errors: unknown[] = [];
  for (const summary of found.summaries) {
    if (summary.entryContext?.kind !== "production-setup" && summary.setupStatus !== "creating") continue;
    try { await service.recover(summary.id); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, "Some production setups could not be recovered; other setups remain available.");
}
