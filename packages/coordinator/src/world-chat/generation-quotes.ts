import { createHash } from "node:crypto";
import { access, readFile, readdir, rm } from "node:fs/promises";
import { extname, join } from "node:path";
import { z } from "zod";
import {
  ArkeGenerationBodySchema, ConversationGenerationWorkSchema, ConversationIdSchema, JobSchema, ModelWorldChatActionSchema, isReplayableFinalization, ulid,
  CODEX_IMAGE_PLAN_LABEL, usesCodexImagePlan,
  type ArkeGenerationBody, type ConversationActionCard, type ModelWorldChatAction, type WorldBundle,
  SceneIdSchema, SlugSchema, CHAT_SEQUENCING_SCHEMA_VERSION, CLIP_STORYBOARD_SCHEMA_VERSION,
  CharacterAudioPlanSchema, ReferenceMediaBindingsSchema, referenceAudioMediaPath, referenceRoleLabel,
} from "@arke-studio/contracts";
import type { EnqueueInput } from "../queue/dispatcher.js";
import { filedSound } from "../productions/audio-drama-sound.js";
import type { WorldStore } from "../world/store.js";
import type { ConversationActionExecutionOutcome } from "../arke-actions/lifecycle.js";
import { conversationActionDigest } from "../arke-actions/lifecycle.js";
import { atomicWriteFile } from "../world/atomic.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import { readContainedImageReferences, readContainedVideoReferences } from "../world/reference-files.js";
import { generationCardResults } from "./generation-card-results.js";
import { filedDub, SCENE_DUB_TARGET } from "../productions/scene-dub.js";
import { SCENE_DUB_SCHEMA_VERSION } from "../world/commit.js";

export interface GenerationQuoteScope { readonly conversationId: string; readonly sceneDependencies?: readonly { productionId: string; sceneId: string }[] }
export interface GenerationQuoteSource {
  compile(action: ModelWorldChatAction, actionId: string, createdAt: string, scope?: GenerationQuoteScope, prospectiveWorld?: WorldBundle): Promise<{
    body: ArkeGenerationBody;
    inputs: readonly EnqueueInput[];
    /** Source-owned authority, such as a founding item, participates in staleness checks. */
    authority?: unknown;
    materialization?: unknown;
  }>;
  /** Bench reserves new take identities; those names do not change the authorized request. */
  compareInputs?(inputs: readonly EnqueueInput[]): unknown;
  beforeDispatch?(action: ModelWorldChatAction, actionId: string, inputs: readonly EnqueueInput[], materialization: unknown, createdAt: string): Promise<void>;
  dispatch?(action: ModelWorldChatAction, actionId: string, inputs: readonly EnqueueInput[], materialization: unknown): Promise<ConversationActionExecutionOutcome>;
  /** Undefined delegates terminal receipts to the shared job fold. */
  reconcile?(card: ConversationActionCard, action: ModelWorldChatAction, inputs: readonly EnqueueInput[]): Promise<ConversationActionExecutionOutcome | null | undefined>;
}

const InputSchema = JobSchema.pick({
  worldId: true, productionId: true, target: true, capability: true, provider: true, model: true,
  params: true, estimatedMicroUsd: true, landing: true, recipe: true, engine: true,
}).extend({ voiceReference: z.boolean().optional(), voiceUploadConfirmedFor: z.string().optional() }).strict();
const QuoteInputSchema = InputSchema.extend({ idempotencyKey: JobSchema.shape.idempotencyKey });
const QuoteScopeSchema = z.object({ conversationId: ConversationIdSchema,
  sceneDependencies: z.array(z.object({ productionId: SlugSchema, sceneId: SceneIdSchema }).strict()).min(1).max(24).optional(),
}).strict();
/**
 * A card's quote as it is kept. Named, not inferred: inferred, its type wrote every action's shape
 * out in full, and a shot's whereabouts (issue 3453) took it past what the engine's declaration
 * build will write (TS7056), with typecheck and every test green.
 */
interface Quote {
  action: ModelWorldChatAction; actionDigest: string; createdAt: string; fingerprint: string;
  body: ArkeGenerationBody;
  inputs: Array<z.infer<typeof QuoteInputSchema>>;
  dispatchStarted: boolean; admissionComplete: boolean;
  admissionIndex?: number | undefined;
  scope?: z.infer<typeof QuoteScopeSchema> | undefined;
  materialization?: unknown;
}
const QuoteSchema: z.ZodType<Quote, z.ZodTypeDef, unknown> = z.object({
  action: ModelWorldChatActionSchema, actionDigest: z.string(), createdAt: z.string(), fingerprint: z.string(),
  body: ArkeGenerationBodySchema,
  inputs: z.array(QuoteInputSchema),
  dispatchStarted: z.boolean().default(false), admissionComplete: z.boolean().default(false),
  admissionIndex: z.number().int().min(0).optional(),
  scope: QuoteScopeSchema.optional(),
  materialization: z.unknown().optional(),
}).strict();
function sealedDigest(quote: Quote): string {
  const { quoteDigest: _quoteDigest, ...body } = quote.body;
  return conversationActionDigest({ action: quote.action, fingerprint: quote.fingerprint, inputs: quote.inputs,
    materialization: quote.materialization ?? null, ...(quote.scope ? { scope: quote.scope } : {}), body });
}

const admissions = new WeakMap<WorldStore, Map<string, Promise<void>>>();
async function serialiseAdmission<T>(store: WorldStore, key: string, work: () => Promise<T>): Promise<T> {
  let pending = admissions.get(store);
  if (!pending) { pending = new Map(); admissions.set(store, pending); }
  const previous = pending.get(key) ?? Promise.resolve();
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  pending.set(key, barrier);
  await previous.catch(() => {});
  try { return await work(); }
  finally { release(); if (pending.get(key) === barrier) pending.delete(key); }
}

/** The pending card, rather than a process-local cache, owns the price and the dispatch inputs
 * (SPEC-050 R-11, SPEC-041 R-76). Recompilation never replaces an existing authorization. */
export class GenerationQuotes {
  constructor(private readonly store: WorldStore, private readonly source: GenerationQuoteSource,
    private readonly ports: { enqueue(input: EnqueueInput): Promise<unknown>; jobs(): readonly z.infer<typeof JobSchema>[]; actualCost?(jobId: string): Promise<number | null> }) {}

  private path(id: string) { return join(this.store.dir, ".history", "world", "prepared", `${id}.generation.json`); }
  private async read(id: string): Promise<Quote | null> {
    const raw = await readFile(this.path(id), "utf8").catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    });
    return raw === null ? null : QuoteSchema.parse(JSON.parse(raw));
  }
  // Quotes sit under .history beside prepared payloads: ownership and order, no rescan (issue 2780).
  private write(id: string, quote: Quote) {
    return this.store.derivedWrite(() => atomicWriteFile(this.path(id), JSON.stringify(QuoteSchema.parse(quote)) + "\n"));
  }
  /** Read the exact approved quote, without recompiling, admitting or rewriting it. */
  async project(card: ConversationActionCard) {
    if (card.worldId !== this.store.worldId || card.shown.body.family !== "generation") return undefined;
    const quote = await this.read(card.actionId);
    if (!quote || quote.body.quoteDigest !== card.shown.body.quoteDigest || quote.body.quoteDigest !== sealedDigest(quote) ||
        quote.actionDigest !== conversationActionDigest(quote.action)) return undefined;
    const media: z.infer<typeof ConversationGenerationWorkSchema>["media"] = [];
    const addMedia = (kind: "image" | "video" | "audio", path: string, role: string) => {
      const parsed = ConversationGenerationWorkSchema.shape.media.element.safeParse({ kind, path, alt: `${role} · ${path.split("/").at(-1)}`, role });
      if (parsed.success && media.length < 100 && !media.some(value => value.path === path)) media.push(parsed.data);
    };
    for (const input of quote.inputs) {
      if (input.worldId !== card.worldId) return undefined;
      for (const [parameter, kind] of [["references", "image"], ["videoReferences", "video"]] as const) {
        const paths = input.params[parameter];
        if (!Array.isArray(paths)) continue;
        for (const path of paths) {
          if (typeof path !== "string" || media.some(value => value.path === path)) continue;
          const roles = Array.isArray(input.params.referenceRoles) ? input.params.referenceRoles as { file?: string; role?: string; gives?: string }[] : [];
          const reference = quote.body.references.find(value => value.id === path || value.id === `ref_${createHash("sha256").update(path).digest("hex").slice(0, 24)}`);
          // A picture a view borrowed says what it gives under it (issue 3456), as the request's words do.
          const role = referenceRoleLabel(roles.find(value => value.file === path)) ?? reference?.role ?? (kind === "image" ? "Image reference" : "Video reference");
          addMedia(kind, path, role);
        }
      }
      const bindings = ReferenceMediaBindingsSchema.safeParse(input.params.referenceMedia);
      if (bindings.success) for (const reference of bindings.data) addMedia(reference.kind, reference.file, reference.kind === "audio" ? "Audio reference" : "Video reference");
      const audio = CharacterAudioPlanSchema.safeParse(input.params.audioReferences);
      if (audio.success && !audio.data.disabled) for (const reference of audio.data.references) addMedia("audio", referenceAudioMediaPath(reference), `${reference.characterName} · ${reference.intent}`);
    }
    const jobKeys = quote.inputs.map(input => input.idempotencyKey);
    const results = generationCardResults(this.store, this.ports.jobs().filter(job => job.worldId === card.worldId && jobKeys.includes(job.idempotencyKey)));
    return ConversationGenerationWorkSchema.parse({ jobKeys, media, results });
  }
  async abandon(id: string) {
    const quote = await this.read(id);
    // A dispatched quote is recovery evidence, even after its preparation payload is gone.
    if (!quote?.dispatchStarted) await this.store.derivedWrite(() => rm(this.path(id), { force: true }));
  }
  private async compile(action: ModelWorldChatAction, id: string, at: string, scope?: GenerationQuoteScope, prospectiveWorld?: WorldBundle) {
    const resolved = await this.source.compile(action, id, at, scope, prospectiveWorld);
    // These screens own one pending candidate set. Keep it until selection/discard, and
    // serialize quote admissions so two cards cannot buy outputs at the same filenames.
    for (const kind of new Set(resolved.inputs.map(input => input.target.kind))) {
      if (kind !== "world-image" && kind !== "master-look") continue;
      const active = this.ports.jobs().some(job => job.worldId === this.store.worldId && job.target.kind === kind && !["succeeded", "failed", "cancelled"].includes(job.status));
      const names = await readdir(join(this.store.dir, "incoming", kind)).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      });
      if (active || names.some(name => [".png", ".jpg", ".jpeg", ".webp"].includes(extname(name).toLowerCase()))) {
        throw new Error(`The ${kind} surface already has work or pending candidates. Select, discard or reconcile them before preparing new generation.`);
      }
    }
    const inputs: EnqueueInput[] = [];
    for (const input of resolved.inputs) {
      if (input.worldId !== this.store.worldId) throw new Error("The generation quote belongs to another world.");
      const paths = input.params.references ?? [];
      if (!Array.isArray(paths) || !paths.every((path): path is string => typeof path === "string")) throw new Error("Invalid image references.");
      const files = await readContainedImageReferences(this.store.dir, paths);
      const videoPaths = input.params.videoReferences ?? [];
      if (!Array.isArray(videoPaths) || !videoPaths.every((path): path is string => typeof path === "string")) throw new Error("Invalid video references.");
      const videos = await readContainedVideoReferences(this.store.dir, videoPaths);
      inputs.push({ ...input, params: { ...input.params,
        generationQuoteReferences: paths.map((file, index) => ({ file, hash: createHash("sha256").update(files[index]!.data).digest("hex") })),
        ...(videoPaths.length ? { generationQuoteVideoReferences: videoPaths.map((file, index) => ({ file, hash: createHash("sha256").update(videos[index]!.data).digest("hex") })) } : {}),
      } });
    }
    const estimatedMicroUsd = inputs.reduce((sum, input) => sum + input.estimatedMicroUsd, 0);
    const includesCodex = inputs.some(usesCodexImagePlan);
    const cost = estimatedMicroUsd === 0
      ? includesCodex ? CODEX_IMAGE_PLAN_LABEL : "No provider charge"
      : `$${(estimatedMicroUsd / 1_000_000).toFixed(4)} estimated; actual cost may differ${includesCodex ? ` · ${CODEX_IMAGE_PLAN_LABEL}` : ""}`;
    const quoteExpiresAt = new Date(Date.parse(at) + 15 * 60_000).toISOString();
    const fingerprint = conversationActionDigest({ action, ...(scope ? { scope } : {}), inputs: this.source.compareInputs?.(inputs) ?? inputs, authority: resolved.authority ?? null, body: resolved.body, quoteExpiresAt });
    const body = ArkeGenerationBodySchema.parse({ ...resolved.body, quoteDigest: fingerprint, quoteExpiresAt,
      estimatedMicroUsd, currency: "USD", cost,
      estimateMayVary: estimatedMicroUsd !== 0,
    });
    return { fingerprint, inputs, body, materialization: resolved.materialization };
  }
  async prepare(action: ModelWorldChatAction, id: string, at: string, scope?: GenerationQuoteScope, prospectiveWorld?: WorldBundle): Promise<ArkeGenerationBody> {
    if (scope?.sceneDependencies?.length) await this.store.ensureSchemaVersion(CHAT_SEQUENCING_SCHEMA_VERSION, "world-chat-sequencing");
    // A build before the dub reads the quote's action with a schema that has no dub (codex on PR 3731).
    if (action.kind === "production-audio-generation" && action.request.operation === "dub") await this.store.ensureSchemaVersion(SCENE_DUB_SCHEMA_VERSION, "production-chat-dub");
    const compiled = await this.compile(action, id, at, scope, prospectiveWorld);
    // The quote and the card both keep the rows, and an older build reads neither with them.
    if (compiled.body.storyboard) await this.store.ensureSchemaVersion(CLIP_STORYBOARD_SCHEMA_VERSION, "clip-storyboard");
    const existing = await this.read(id);
    if (existing) {
      if (existing.actionDigest !== conversationActionDigest(action) || existing.fingerprint !== compiled.fingerprint || existing.body.quoteDigest !== sealedDigest(existing)) throw new Error("Generation inputs changed. Prepare a fresh card.");
      return existing.body;
    }
    const quote: Quote = { ...(scope ? { scope: QuoteScopeSchema.parse(scope) } : {}), action, actionDigest: conversationActionDigest(action), createdAt: at, fingerprint: compiled.fingerprint,
      body: compiled.body, inputs: compiled.inputs.map(input => ({ ...input, idempotencyKey: input.idempotencyKey ?? ulid() })), materialization: compiled.materialization, dispatchStarted: false, admissionComplete: false };
    quote.body.quoteDigest = sealedDigest(quote);
    await this.write(id, quote);
    return quote.body;
  }
  async validate(action: ModelWorldChatAction, id: string): Promise<Quote> {
    const quote = await this.read(id);
    if (!quote || quote.actionDigest !== conversationActionDigest(action) || quote.body.quoteDigest !== sealedDigest(quote)) throw new Error("The durable generation quote is unavailable. Prepare a fresh card.");
    if (Date.parse(quote.body.quoteExpiresAt!) <= Date.parse(this.store.now())) throw new Error("This generation quote expired. Prepare a fresh card.");
    if ((await this.compile(action, id, quote.createdAt, quote.scope)).fingerprint !== quote.fingerprint) throw new Error("Generation inputs changed. Prepare a fresh card.");
    return quote;
  }
  async dispatch(action: ModelWorldChatAction, id: string): Promise<ConversationActionExecutionOutcome> {
    const quote = await this.read(id);
    const surface = quote?.inputs.find(input => input.target.kind === "world-image" || input.target.kind === "master-look")?.target.kind;
    return serialiseAdmission(this.store, surface ? `surface:${surface}` : `action:${id}`, () => this.admit(action, id));
  }
  private async admit(action: ModelWorldChatAction, id: string): Promise<ConversationActionExecutionOutcome> {
    const existing = await this.read(id);
    if (existing?.dispatchStarted && existing.actionDigest === conversationActionDigest(action) && existing.body.quoteDigest === sealedDigest(existing)) return { status: "running", detail: "Rejoining the generation already authorized by this card." };
    const quote = await this.validate(action, id);
    await this.source.beforeDispatch?.(action, id, quote.inputs, quote.materialization, quote.createdAt);
    if (this.source.beforeDispatch) await this.validate(action, id);
    quote.dispatchStarted = true;
    await this.write(id, quote);
    if (this.source.dispatch) {
      try {
        const outcome = await this.source.dispatch(action, id, quote.inputs, quote.materialization);
        if (outcome.status === "queued" || outcome.status === "completed") {
          quote.admissionComplete = true;
          await this.write(id, quote);
        }
        return outcome;
      }
      catch { return { status: "running", detail: "Generation admission was interrupted. Existing work needs reconciliation in Activity." }; }
    }
    // The quote's keys survive any partial admission. An uncertain append is never retried by
    // this adapter: the existing queue reconciles its jobs, and missing work needs a new card.
    try { for (const [index, input] of quote.inputs.entries()) {
      quote.admissionIndex = index;
      await this.write(id, quote);
      await this.ports.enqueue(input);
    } }
    catch { return { status: "running", detail: "Generation admission was interrupted. Existing work needs reconciliation in Activity." }; }
    quote.admissionComplete = true;
    await this.write(id, quote);
    return { status: "queued" };
  }
  async reconcile(card: ConversationActionCard): Promise<ConversationActionExecutionOutcome | null> {
    const quote = await this.read(card.actionId);
    if (!quote?.dispatchStarted) return null;
    if (this.source.reconcile) {
      const outcome = await this.source.reconcile(card, quote.action, quote.inputs);
      if (outcome !== undefined) return outcome;
      // The owning run/plan proved terminal admission, including a crash before dispatch's
      // acknowledgement reached this quote. This never re-enqueues an uncertain purchase.
      if (!quote.admissionComplete) { quote.admissionComplete = true; await this.write(card.actionId, quote); }
    }
    const jobs = quote.inputs.map(input => this.ports.jobs().find(job => job.worldId === this.store.worldId && job.idempotencyKey === input.idempotencyKey));
    if (!quote.admissionComplete && (quote.admissionIndex === undefined || jobs.some((job, index) => !job && index <= quote.admissionIndex!))) {
      return { status: "running", detail: "Generation admission needs reconciliation in Activity; its uncertain purchase was not resubmitted." };
    }
    if (jobs.some(job => job && !["succeeded", "failed", "cancelled"].includes(job.status))) return { status: "running" };
    if (jobs.some(job => job?.finalization?.status === "pending")) return { status: "running", detail: "Generation results are being filed." };
    // A film's sound that has landed and is not filed yet is still being filed, never lost: its
    // source files it at the next check. Read moments after the source's own read, a loop that had
    // just ended was reported failed here, and the card that ended never filed it (issue 3425).
    // A scene's dub part is the same (codex on PR 3731): one that lands while another is being filed is filed next.
    for (const job of jobs) {
      const dub = job?.target.kind === SCENE_DUB_TARGET;
      if (job?.status !== "succeeded" || (job.target.kind !== "production-sound" && !dub) || job.landedFiles?.[0] === undefined
        || (dub ? filedDub(this.store.getBundle(), job.id) : filedSound(this.store.getBundle(), job.id))) continue;
      const landed = toExtendedLength(join(this.store.dir, fromPortable(job.landedFiles[0])));
      if (await access(landed).then(() => true, () => false)) return { status: "running", detail: dub ? "A dub is being filed." : "A made sound is being filed." };
    }
    if (jobs.some(job => job?.status === "succeeded" && job.finalization?.status === "failed" && isReplayableFinalization(job))) {
      // The provider result is already paid for. Activity can repair its local filing; a
      // terminal failed card would never hear that repair and would strand its dependents.
      return { status: "running", detail: "Generation result filing needs retry in Activity; no provider resubmission is required." };
    }
    const results = jobs.flatMap(job => {
      if (!job) return [];
      const take = this.store.getBundle().referenceTakes.find(take => take.jobId === job.id);
      const production = this.store.getBundle().productions.find(production => production.meta.id === job.productionId);
      const productionOwned = job.params.generationQuoteProduction === true || typeof job.params.frameRun === "string" || job.target.kind === "voice-line";
      const productionTake = productionOwned ? production?.takes.find(take => take.jobId === job.id && take.media) : undefined;
      const performance = job.target.kind === "performance-generation" ? production?.performances.find(value => value.id === job.target.id) : undefined;
      // A film's sound is filed on its production's shelf, not as a take (issue 3409): its result is
      // that artifact, whose id a cue or a room places. Its landed file is gone once it is filed.
      // A scene's dub is filed the same way (design turn 294, step 4), each part an artifact of its own.
      const madeSound = job.target.kind === "production-sound" || job.target.kind === SCENE_DUB_TARGET;
      const sound = job.target.kind === SCENE_DUB_TARGET ? filedDub(this.store.getBundle(), job.id) : madeSound ? filedSound(this.store.getBundle(), job.id) : undefined;
      const owner = take?.reference?.sheetId ?? take?.prop?.propId;
      const mediaPath = madeSound ? sound && `artifacts/${sound.file}`
        : performance ? `productions/${job.productionId}/performances/${performance.id}/${performance.file}`
        : job.target.kind === "table-read-cache" && typeof job.params.tableReadCacheFile === "string" ? job.params.tableReadCacheFile
        : productionOwned ? productionTake?.media ? `productions/${job.productionId}/takes/${productionTake.id}/${productionTake.media}` : undefined
        : take?.media && owner ? `references/${owner}/takes/${take.id}/${take.media}` : job.landedFiles?.[0];
      return [{ id: sound?.id ?? performance?.id ?? productionTake?.id ?? take?.id ?? job.id,
      medium: job.capability === "video" ? "video" as const : job.capability === "voice-tts" || job.capability === "music" || job.capability === "sound-effect" || job.capability === "scene-dub" ? "audio" as const : "image" as const,
      status: job.status === "succeeded" && job.finalization?.status !== "failed" && mediaPath ? "completed" as const : job.status === "cancelled" ? "cancelled" as const : "failed" as const,
      description: job.error ?? (job.finalization?.status === "failed" ? "Result filing needs retry in Activity."
        : job.status === "succeeded" && !mediaPath ? madeSound ? "The sound landed and was not filed." : "The provider returned no landed media."
        : sound?.generation?.source === "sound" || sound?.generation?.source === "dub" ? sound.generation.name
        : job.capability === "video" ? "New clip" : job.capability === "image" ? "New picture" : "New result"),
      ...(mediaPath ? { mediaPath } : {}),
    }]; });
    const completed = results.filter(result => result.status === "completed").length;
    const cancelled = results.filter(result => result.status === "cancelled").length;
    const costs = await Promise.all(jobs.map(job => job ? this.ports.actualCost?.(job.id).catch(() => null) ?? null : null));
    const actualMicroUsd = costs.every(cost => cost !== null) ? costs.reduce<number>((sum, cost) => sum + cost!, 0) : null;
    return { status: completed > 0 ? "completed" : cancelled > 0 && cancelled === results.length ? "cancelled" : "failed",
      receipt: { kind: "generation", id: card.actionId, summary: quote.admissionComplete
        ? completed > 0 ? quote.inputs.some(input => typeof input.params.frameRun === "string") ? "Frames filed." : "Ready to use." : "Nothing usable came back."
        : "Interrupted. Nothing more was sent.",
        generation: { authorized: quote.inputs.length, completed, failed: results.length - completed - cancelled, cancelled,
          unattempted: quote.inputs.length - results.length, actualMicroUsd, results } },
    };
  }
}
