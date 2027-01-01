import { readFile } from "node:fs/promises";
import {
  canonicalJson, compositionReview, orderedShots, performanceLineKey, TopviewApprovalSchema, TopviewCheckSchema, topviewBudget, topviewLedgerCost, topviewRefusal, ulid,
  takeMediaInputs, type ClientMessage, type DomainEvent, type Job, type PerformanceAudioRequest,
  type PropStateProvenance, type TakeRequest, type TopviewDecision, type TopviewPricing, type TopviewQuote, type TopviewSubmission,
} from "@arke-studio/contracts";
import type { EnqueueInput } from "../queue/dispatcher.js";
import type { WorldStore } from "../world/store.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { sha256 } from "../world/text-files.js";
import { resolvePerformanceAudioReferences } from "../audio/reference-inputs.js";
import { effectiveAudioRights, readAudioRights } from "../audio/rights.js";
import { inspectTakeScore } from "./take-request.js";
import { workingOrder } from "./working-return.js";

type Check = Extract<ClientMessage, { kind: "quote-topview" }>;
type Approval = Extract<ClientMessage, { kind: "approve-topview-take" }>;
type Outcome = Extract<DomainEvent, { type: "topview.result" }>["result"];
interface Host {
  store(): WorldStore | null | undefined;
  key(): Promise<string | null>;
  pricing(): TopviewPricing | undefined;
  supportsCamera?(): boolean;
  enqueue(input: EnqueueInput): Promise<Job>;
}
interface Held {
  check: Check;
  quote: TopviewQuote;
  request: TakeRequest;
}
const expired = "Request a fresh Topview price from the approved scene.";

/** Only the director's Studio command can mint a grant. A replayed queue row, a
 * generic generation command or a recovered unsent job has no such capability. */
export class TopviewTakes {
  private readonly quotes = new Map<string, Held>();
  private readonly grants = new Map<string, { held: Held; decision: TopviewDecision; input: EnqueueInput;
    working: ReturnType<typeof workingOrder> }>();
  constructor(private readonly host: Host, private readonly now = Date.now) {}

  private async current(check: Check) {
    const store = this.host.store();
    if (!store || store.worldId !== check.worldId) throw new Error("Reopen the approved world.");
    const result = await inspectTakeScore(store, { ...check, kind: "inspect-take-score" }, this.host.supportsCamera?.());
    if (!result.ok) throw new Error(result.reason);
    if (result.digest !== check.digest) throw new Error("The request or references changed. Rebuild the Take Score.");
    const review = compositionReview(result.request, check.compositionLikenesses);
    if (review.needsOverride !== !!check.allowCastAsComposition ||
        canonicalJson(review.flagged) !== canonicalJson(check.compositionLikenesses ?? [])) {
      throw new Error("Review the likenesses in the composition frames before checking the price.");
    }
    if (result.request.inputAudios.some(input => input.boundarySilence) !== !!check.acceptsGuideSilence) {
      throw new Error("Review the silence in the listed voice guides before checking the price.");
    }
    return { store, request: result.request };
  }

  private async terms(request: TakeRequest) {
    const key = await this.host.key(), pricing = this.host.pricing();
    if (!key || !pricing) throw new Error("Connect Topview in Settings and verify the API balance first.");
    try { return await pricing(key, request, AbortSignal.timeout(30000)); }
    catch { throw new Error("Live Topview price unavailable. Check the account and task settings."); }
  }

  private async quote(check: Check): Promise<Outcome> {
    const { store, request } = await this.current(check);
    const id = ulid();
    await this.rights(store, request, check.guideBasis, id, "review");
    const terms = await this.terms(request);
    const now = this.now();
    for (const [id, held] of this.quotes) {
      if (Date.parse(held.quote.expiresAt) <= now || (held.check.worldId === check.worldId && held.check.digest === check.digest)) this.quotes.delete(id);
    }
    const quote = { ...terms, id, digest: check.digest, expiresAt: new Date(now + 120000).toISOString() };
    this.quotes.set(quote.id, { quote, request, check });
    return { kind: "quote", quote };
  }

  private async rights(store: WorldStore, request: TakeRequest, guideBasis: Check["guideBasis"], quoteId: string,
    stage: "review" | "record" | "verify", approvedAt?: string) {
    if (!request.inputAudios.length) return;
    if (!guideBasis) throw new Error("Confirm cloud rights for the single-speaker guides.");
    const production = store.getBundle().productions.find(item => item.meta.id === request.productionId)!;
    const items: PerformanceAudioRequest[] = [];
    // One uploaded file can stand for several spoken occurrences. Consume
    // one cue per binding, checking every distinct selected performance.
    const cues = (request.dialogueCues ?? []).map(cue => production.performances.find(item => item.id === cue.performanceId));
    for (const input of request.inputAudios) {
      for (const binding of input.bindings) {
        const index = cues.findIndex(item => item?.target.shotId === binding.shotId &&
          item.provenance.outputHash === input.digest && item.target.sceneId === request.sceneId);
        const read = index < 0 ? null : cues.splice(index, 1)[0];
        if (!read || production.performanceReview.selections[performanceLineKey(read.target)]?.performanceId !== read.id) {
          throw new Error("The selected master changed.");
        }
        if (items.some(item => item.performanceId === read.id)) continue;
        const review = production.performanceReview.reviews.findLast(item => item.performanceId === read.id);
        if (review?.decision !== "accept") throw new Error("Select a reviewed master before sending a guide.");
        items.push({ performanceId: read.id, hash: input.digest, acceptedReviewAt: review.ts, intent: "voice-reference",
          warningCodes: input.boundarySilence ? ["boundary-silence"] : [],
          singleSpeaker: true, noMusic: true, cloudBasis: guideBasis, source: "explicit" });
      }
    }
    if (cues.length) throw new Error("Check every spoken line against its approved guide.");
    const cleared = await resolvePerformanceAudioReferences(store, request.productionId, request.sceneId, items, quoteId, false,
      { acknowledge: stage === "record", at: approvedAt });
    if (stage !== "review") {
      const rights = await readAudioRights(store);
      for (const item of cleared) {
        const active = effectiveAudioRights(rights, item.performance.provenance.outputHash, "cloud-reference-upload");
        if (!active.some(row => row.id === item.acknowledgementId && row.basis === guideBasis)) {
          throw new Error("Voice permission is missing or withdrawn. Review the Take Score.");
        }
      }
    }
  }

  private async approve(approval: Approval): Promise<Outcome> {
    const held = this.quotes.get(approval.quoteId);
    if (!held || held.check.worldId !== approval.worldId || held.check.productionId !== approval.productionId ||
        held.quote.digest !== approval.digest || held.quote.payableMicros !== approval.payableMicros) throw new Error(expired);
    this.quotes.delete(held.quote.id); // consume before any await, including a simultaneous second press
    const { quote, request, check } = held;
    if (approval.guideBasis !== check.guideBasis) throw new Error("Voice permissions changed. Review a new quote.");
    if (approval.acceptsGuideSilence !== check.acceptsGuideSilence) throw new Error("Guide silence review changed. Review a new quote.");
    if (approval.allowCastAsComposition !== check.allowCastAsComposition ||
        canonicalJson(approval.compositionLikenesses ?? []) !== canonicalJson(check.compositionLikenesses ?? [])) {
      throw new Error("Composition choice changed. Review a new quote.");
    }
    const budget = topviewBudget(request, quote);
    if (approval.budgetMicros !== budget) throw new Error(expired);
    const problem = topviewRefusal(request, quote, quote, this.now());
    if (problem) throw new Error(problem);
    // Overlapping orders supersede one another in the director's order,
    // even when the first balance refresh finishes last.
    const working = workingOrder(this.host.store(), request, approval);
    const { store } = await this.current(check);
    const decision = { quote, request, approval, approvedAt: new Date(this.now()).toISOString() };
    await this.rights(store, request, approval.guideBasis, quote.id, "review", decision.approvedAt);
    const changed = topviewRefusal(request, await this.terms(request), quote, this.now());
    if (changed) throw new Error(changed);
    const world = store.getBundle();
    const production = world.productions.find(item => item.meta.id === request.productionId)!;
    const scene = production.scenes.find(item => item.id === request.sceneId)!;
    const shots = orderedShots(scene);
    const coversShots = request.pieces.map(piece => piece.shotId);
    // Feedback cites the sheet version at dispatch. One image can be
    // both a drawing and a cast reference, so inspect every binding.
    const referenced = new Set<string>();
    const states = new Map<string, PropStateProvenance>();
    for (const image of request.inputImages) for (const { role, path, propState } of image.bindings) {
      if (role === "prop" && propState) states.set(propState.propId + ":" + propState.stateId, propState);
      if (role !== "room" && role !== "face" && role !== "body" && role !== "wardrobe") continue;
      const sheetId = /^references\/([^/]+)\//.exec(path)?.[1];
      if (sheetId) referenced.add(sheetId);
    }
    const sheets = Object.fromEntries(world.sheets.filter(sheet => referenced.has(sheet.id)).map(sheet => [sheet.id, sheet.version]));
    const input: EnqueueInput = {
      provider: "topview", capability: "video", model: "topview-happywan", worldId: check.worldId,
      productionId: check.productionId, idempotencyKey: quote.id,
      target: coversShots.length === 1 ? { kind: "shot", id: coversShots[0]!, coversShots }
        : { kind: "scene-pass", id: scene.id, coversShots },
      landing: { dir: `productions/${check.productionId}/incoming/${quote.id}`, name: "take.mp4" },
      estimatedMicroUsd: topviewLedgerCost(budget, approval.microUsdPerCredit),
      params: { topviewDecision: decision, prompt: request.prompt, durationSec: request.duration, resolution: request.resolution,
        generationQuoteProduction: true,
        provenance: { canonRevision: world.meta.canonRevision, sceneId: scene.id, sceneVersion: scene.version, sheets,
          ...(states.size && { propStates: [...states.values()] }) },
        shotPlan: request.pieces.map(piece => ({ shotId: piece.shotId, number: shots.find(shot => shot.id === piece.shotId)!.number,
          startSec: piece.takeStart / request.frameRate, endSec: piece.takeEnd / request.frameRate })) },
    };
    this.grants.set(quote.id, { held, decision, input, working });
    try {
      const job = await this.host.enqueue(input);
      return { kind: "queued", jobId: job.id };
    } catch {
      working?.();
      this.grants.delete(quote.id);
      throw new Error("Could not confirm the queue entry. Check Activity before approving another take.");
    }
  }

  forget(id: string) {
    this.grants.delete(id);
  }

  admits(input: EnqueueInput): boolean {
    return !!input.idempotencyKey && this.grants.get(input.idempotencyKey)?.input === input;
  }

  async prepare(job: Job): Promise<TopviewSubmission> {
    const grant = this.grants.get(job.idempotencyKey);
    this.grants.delete(job.idempotencyKey);
    if (!grant || job.provider !== "topview" || job.model !== grant.input.model || job.worldId !== grant.input.worldId ||
        job.productionId !== grant.input.productionId || canonicalJson(job.params.topviewDecision) !== canonicalJson(grant.decision)) {
      throw new Error(expired);
    }
    const { held, decision } = grant;
    const validate = async (acknowledge: boolean) => {
      if (this.now() >= Date.parse(held.quote.expiresAt)) throw new Error(expired);
      const { store } = await this.current(held.check);
      const key = await this.host.key();
      if (!key || sha256(key.split(":")[0]!) !== decision.quote.account) throw new Error("Topview connection changed. Review a new quote.");
      await this.rights(store, decision.request, decision.approval.guideBasis, decision.quote.id,
        acknowledge ? "record" : "verify", decision.approvedAt);
      return store;
    };
    const store = await validate(true);
    const bytes = new Map<string, Uint8Array>();
    for (const input of takeMediaInputs(decision.request)) {
      const path = await containedWorldFilePath(store.dir, input.bindings[0]!.path);
      const data = await readFile(path);
      if (sha256(data) !== input.digest) throw new Error("A reference changed before upload.");
      bytes.set(input.digest, data);
    }
    grant.working?.({ store, decision, jobId: job.id });
    return { decision, bytes, revalidate: async () => { await validate(false); } };
  }

  async run(message: Check | Approval): Promise<Outcome> {
    try {
      return await (message.kind === "quote-topview" ? this.quote(TopviewCheckSchema.parse(message)) : this.approve(TopviewApprovalSchema.parse(message)));
    } catch (error) {
      const reason = error instanceof Error && error.name === "Error" && !("code" in error)
        ? error.message : "Cannot verify the approved media and upload rights. Review the Take Score.";
      return { kind: "refused", reason };
    }
  }
}
