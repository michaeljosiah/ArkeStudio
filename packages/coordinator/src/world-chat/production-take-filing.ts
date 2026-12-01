import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  BenchRequestSnapshotSchema, BenchSubjectSchema, BenchTakeSchema, WorldChatProductionTakeFileActionSchema, foldBenchSession, newId, orderedShots,
  type BenchSession, type WorldChatProductionTakeFileAction,
} from "@arke-studio/contracts";
import { conversationActionDigest } from "../arke-actions/lifecycle.js";
import { chainBenchSubjectBoundary, existingBenchSubjectFiling, fileBenchSubjectTake, type SubjectFilingOutcome } from "../bench/filing.js";
import { BenchStore, sessionMediaDir } from "../bench/store.js";
import { boardSubjectIsCurrent } from "../bench/subject.js";
import { atomicWriteFile } from "../world/atomic.js";
import { readContainedImageReferences, readContainedVideoReferences } from "../world/reference-files.js";
import type { WorldStore, WorldStatePrecondition } from "../world/store.js";
import type { BoardCutsMeasure } from "../takes/board-cuts.js";
import type { BoundaryFrameMaker } from "../takes/boundary.js";

type Action = WorldChatProductionTakeFileAction["action"];
const PlanSchema = z.object({ action: WorldChatProductionTakeFileActionSchema.shape.action, actionDigest: z.string(), sourceDigest: z.string(), sceneVersion: z.number(), selectionDigest: z.string(),
  mediaHash: z.string(), subject: BenchSubjectSchema, request: BenchRequestSnapshotSchema, take: BenchTakeSchema, digest: z.string() }).strict();
type Plan = z.infer<typeof PlanSchema>;
function digest(plan: Plan) { const { digest: _digest, ...fields } = plan; return conversationActionDigest(fields); }

/** A loose Bench result keeps its original media, prompt and settings while an approved card
 * fixes its production destination and new immutable identities (SPEC-051 R-7). */
export class ProductionTakeFiling {
  constructor(private readonly world: WorldStore, private readonly ports: {
    bench(sessionId: Action["sessionId"]): Promise<{ session: BenchSession; store: BenchStore } | null>;
    toPng?: BoundaryFrameMaker;
    /** Where a board's picture cuts, so its segments are filed there (issue 3410). */
    boardCuts?: BoardCutsMeasure;
    serialise?<T>(key: string, work: () => Promise<T>): Promise<T>;
    refresh?(sessionId: Action["sessionId"]): Promise<void>;
  }) {}
  private path(id: string) { return join(this.world.dir, ".history/world/prepared", `${id}.take-filing.json`); }
  private async read(id: string) {
    const raw = await readFile(this.path(id), "utf8").catch(error => { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; });
    const plan = raw === null ? null : PlanSchema.parse(JSON.parse(raw));
    if (plan && plan.digest !== digest(plan)) throw new Error("The prepared filing changed; prepare a fresh card.");
    return plan;
  }
  private async source(action: Action) {
    const bench = await this.ports.bench(action.sessionId);
    const take = bench?.session.takes.find(take => take.id === action.takeId);
    if (!bench || !take?.media || take.status !== "succeeded" || take.disposition === "discarded" || !["image", "video"].includes(take.request.mode)) throw new Error("Choose a completed image or video Bench take.");
    const mediaPath = `${sessionMediaDir(action.sessionId, take.id)}/${take.media.file}`;
    const files = take.request.mode === "image" ? await readContainedImageReferences(this.world.dir, [mediaPath]) : await readContainedVideoReferences(this.world.dir, [mediaPath]);
    return { bench, take, mediaPath, mediaHash: createHash("sha256").update(files[0]!.data).digest("hex"),
      sourceDigest: conversationActionDigest({ request: take.request, media: take.media, jobId: take.jobId ?? null,
        filedTakeIds: take.filedTakeIds ?? [] }) };
  }
  private destination(action: Action) {
    const production = this.world.getBundle().productions.find(p => p.meta.id === action.productionId);
    const scene = production?.scenes.find(s => s.id === action.sceneId);
    const shot = scene && orderedShots(scene).find(s => s.id === action.shotId);
    if (!production || !scene || !shot) throw new Error("That destination shot is no longer available.");
    return { production, scene, shot, selectionDigest: conversationActionDigest(production.selections[shot.id] ?? null) };
  }
  async prepare(action: Action, id: string) {
    const source = await this.source(action);
    const destination = this.destination(action);
    let plan = await this.read(id);
    if (source.take.filedTakeIds?.length) throw new Error("That Bench take is already filed. Review its production takes instead.");
    if (!plan) {
      const { production, scene, shot } = destination;
      const own = source.take.request.filing, ownSubject = source.bench.session.subject;
      let subject: Plan["subject"], request: Plan["request"];
      if (own && ownSubject && ownSubject.kind !== "production") {
        // A take dispatched with its own filing plan, a board rendered from its scene, is filed by
        // that plan across all its shots, as the Bench's own Accept files it (issue 3399). Planned
        // again onto the one shot the card names, a 19-second board landed on its first shot, and
        // the session then recorded filed ids its own plan contradicted: every snapshot carrying
        // that session failed its schema, and the Studio froze behind the error.
        const members = own.kind === "board" ? own.members.map(member => member.shotId) : [own.shotId];
        if (own.productionId !== action.productionId || own.sceneId !== scene.id || !members.includes(shot.id)) {
          throw new Error("That Bench take was made for other shots. File it on the shots it was made for.");
        }
        // Said on the card, not only when it is approved: a board whose shots moved since it was
        // made would otherwise be refused at filing in words the card never showed.
        if (ownSubject.kind === "board" && !boardSubjectIsCurrent(this.world.getBundle(), ownSubject)) {
          throw new Error("That board changed after this take was made. Make a current take for it.");
        }
        subject = ownSubject;
        request = source.take.request;
      } else {
        const productionTakeId = newId("tk");
        subject = { kind: "shot", productionId: action.productionId, productionTitle: production.meta.title,
          sceneId: scene.id, sceneNumber: scene.number, sceneTitle: scene.title, shotId: shot.id, shotNumber: shot.number, shotTitle: shot.title,
          durationSec: shot.durationSec ?? 4, aspect: source.take.request.params.kind === "image" || source.take.request.params.kind === "video" ? source.take.request.params.aspect ?? "16:9" : "16:9",
          promptSheetVersions: source.take.request.productionProvenance?.sheets ?? {} };
        const duration = source.take.media!.info?.durationSec ?? (source.take.request.params.kind === "video" ? source.take.request.params.durationSec : undefined);
        if (source.take.request.mode === "video" && (!duration || duration <= 0)) throw new Error("This video needs a measured or requested duration before filing.");
        request = BenchRequestSnapshotSchema.parse({ ...source.take.request,
          // A subjectless Bench did not record production provenance. Unknown remains unknown;
          // the current Canon revision cannot stand in for what the provider saw at generation.
          productionProvenance: source.take.request.productionProvenance ?? { canonRevision: 0, sheets: {} },
          filing: source.take.request.mode === "image" ? { kind: "shot", productionId: action.productionId, sceneId: scene.id,
            shotId: shot.id, productionTakeId, frameArtifactId: newId("ar") }
            : { kind: "board", productionId: action.productionId, sceneId: scene.id, productionTakeId,
              members: [{ shotId: shot.id, number: shot.number, startSec: 0, endSec: duration, takeId: newId("tk") }] } });
      }
      plan = { action, actionDigest: conversationActionDigest(action), sourceDigest: source.sourceDigest, mediaHash: source.mediaHash,
        sceneVersion: scene.version, selectionDigest: destination.selectionDigest, subject, request, take: source.take, digest: "" };
      plan.digest = digest(plan);
      await this.world.ownedWrite(() => atomicWriteFile(this.path(id), JSON.stringify(PlanSchema.parse(plan)) + "\n"));
    }
    this.validate(action, plan, source, destination);
    return { family: "take-review" as const, mediaKind: source.take.request.mode === "image" ? "image" as const : "video" as const,
      mediaId: source.take.id, mediaPath: source.mediaPath,
      destination: `${destination.scene.title} · ${destination.shot.title}`,
      currentSelection: source.take.request.mode === "image" ? destination.production.selections[action.shotId]?.startFrameArtifactId ?? destination.production.selections[action.shotId]?.startFrameTakeId ?? null
        : destination.production.selections[action.shotId]?.acceptedTakeId ?? null,
      reason: plan.request.filing?.kind === "board" && plan.request.filing.members.length > 1
        ? `Files this Bench result across its ${plan.request.filing.members.length} shots and accepts it. The original prompt, settings and media are retained.`
        : "Files this Bench result and accepts it for the shot. The original prompt, settings and media are retained.",
      scene: `${destination.scene.number} · ${destination.scene.title}`, shot: `${destination.shot.number} · ${destination.shot.title}` };
  }
  private validate(action: Action, plan: Plan, source: Awaited<ReturnType<ProductionTakeFiling["source"]>>, destination: ReturnType<ProductionTakeFiling["destination"]>) {
    if (plan.actionDigest !== conversationActionDigest(action) || plan.sourceDigest !== source.sourceDigest || plan.mediaHash !== source.mediaHash ||
      plan.sceneVersion !== destination.scene.version || plan.selectionDigest !== destination.selectionDigest) throw new Error("The Bench take or destination changed. Prepare a fresh review card.");
  }
  file(action: Action, id: string, precondition: WorldStatePrecondition) {
    const work = () => this.fileUnserialised(action, id, precondition);
    return this.ports.serialise ? this.ports.serialise(`${action.sessionId}/${action.takeId}`, work) : work();
  }
  private async fileUnserialised(action: Action, id: string, precondition: WorldStatePrecondition) {
    const plan = await this.read(id);
    if (!plan || plan.actionDigest !== conversationActionDigest(action)) throw new Error("The prepared filing is unavailable.");
    const recovered = this.existing(action, plan);
    if (recovered) {
      const filed = await this.recoverBoundary(plan, recovered);
      const benchRecorded = await this.recordFiling(action, id, recovered);
      await this.ports.refresh?.(action.sessionId);
      return { ...filed, benchRecorded };
    }
    const source = await this.source(action);
    const session = { ...source.bench.session, subject: plan.subject };
    const take = { ...source.take, request: plan.request };
    let filed = existingBenchSubjectFiling(this.world, session, take);
    if (!filed) {
      this.validate(action, plan, source, this.destination(action));
      // A take filed by its own plan keeps every check the Bench's own Accept makes: its board's
      // timing, contiguity and boundaries must still be the scene's. Only a plan this card made
      // itself names an explicit destination.
      const ownPlan = conversationActionDigest(plan.request) === conversationActionDigest(source.take.request);
      filed = await fileBenchSubjectTake(this.world, session, take, { toPng: this.ports.toPng, explicitDestination: !ownPlan,
        expectedMediaHash: plan.mediaHash, ...(this.ports.boardCuts ? { boardCuts: this.ports.boardCuts } : {}),
        precondition: () => { const moved = precondition(); if (moved) return moved; this.validate(action, plan, source, this.destination(action)); return null; } });
    }
    const benchRecorded = await this.recordFiling(action, id, filed, source.bench);
    await this.ports.refresh?.(action.sessionId);
    return { ...filed, benchRecorded };
  }
  private async recordFiling(action: Action, id: string, filed: SubjectFilingOutcome,
    bench?: Awaited<ReturnType<ProductionTakeFiling["ports"]["bench"]>>) {
    const source = bench ?? await this.ports.bench(action.sessionId);
    if (!source?.session.takes.some(take => take.id === action.takeId)) return true;
    const take = source.session.takes.find(take => take.id === action.takeId)!;
    if (conversationActionDigest(take.filedTakeIds ?? []) === conversationActionDigest(filed.productionTakeIds)) return true;
    // Production metadata is the committed authority, but Bench must learn that its source
    // was accepted before this card settles. A failed append stays recoverable, never completed.
    try {
      await this.world.ownedWrite(() => source.store.append({ type: "take-subject-filed", takeId: action.takeId,
        productionTakeIds: filed.productionTakeIds as never, ...(filed.artifactId ? { artifactId: filed.artifactId as never } : {}) },
      { at: this.world.now(), requestId: id }));
      return true;
    } catch { return false; }
  }
  async reconcile(id: string) {
    const plan = await this.read(id);
    if (!plan || plan.actionDigest !== conversationActionDigest(plan.action)) return null;
    const work = async () => {
      const filed = this.existing(plan.action, plan);
      if (!filed || !await this.recordFiling(plan.action, id, filed)) return null;
      const recovered = await this.recoverBoundary(plan, filed);
      await this.ports.refresh?.(plan.action.sessionId);
      return recovered;
    };
    return this.ports.serialise ? this.ports.serialise(`${plan.action.sessionId}/${plan.action.takeId}`, work) : work();
  }
  private async recoverBoundary(plan: Plan, filed: SubjectFilingOutcome): Promise<SubjectFilingOutcome> {
    // Loose sessions have no subject for generic Bench recovery. Retry the post-commit
    // continuity work from the frozen plan, respecting current selections and own frames.
    const boundaryFrame = await chainBenchSubjectBoundary(this.world, { ...plan.take, request: plan.request }, this.ports.toPng);
    return boundaryFrame === undefined ? filed : { ...filed, boundaryFrame };
  }
  private existing(action: Action, plan: Plan) {
    const session = foldBenchSession({ schemaVersion: 1, id: action.sessionId, createdAt: plan.take.createdAt, subject: plan.subject }, []);
    return existingBenchSubjectFiling(this.world, session, { ...plan.take, request: plan.request });
  }
  /**
   * The plan is operational state under `.history/`, which no scan reads, so its removal is
   * gated as the quote services beside it are and is followed by no rescan (issue 3441). Every
   * denied shared-resource card abandons it again on every open: through `ownedWrite`, the
   * owner's world paid a full rescan for each of its 32 denied cards to remove files long gone.
   */
  abandon(id: string) { return this.world.derivedWrite(() => rm(this.path(id), { force: true })); }
}
