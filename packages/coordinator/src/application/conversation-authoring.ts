import type { ConversationId, ReviewedSkill, TurnId, WorldChatSubject } from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import type { WorldChatRunner, TurnOutcome } from "../world-chat/run.js";
import { WorldChatService } from "../world-chat/service.js";
import { WorldChatStore, conversationDir } from "../world-chat/store.js";
import { readBenchSession } from "../bench/chat-reads.js";
import { worldChatContextExists, worldChatSubjectExists } from "../world-chat/context-validation.js";
import { titleFrom } from "../world-chat/title.js";
import { productionSetups } from "../productions/setup.js";
import type { ConversationInputs } from "./conversation-inputs.js";

export interface ConversationAuthoringDependencies {
  runner(id: ConversationId): Pick<WorldChatRunner, "send" | "retry" | "cancel">;
  name(id: ConversationId, text: string, fallback: string): Promise<boolean>;
  inputs?: ConversationInputs;
}

export interface ConversationSendInput {
  reviewedSkill?: ReviewedSkill;
  conversationId: ConversationId;
  text: string;
  attachmentIds?: readonly string[];
  subject?: WorldChatSubject;
  modelId?: string;
  /** This turn's effort for whichever model answers, in the harness's own name (design turn 195). */
  variant?: string;
  replyOnly?: boolean;
}

/** The host can publish the admitted turn before awaiting the model or optional naming pass. */
export interface StartedConversationTurn {
  completion: Promise<TurnOutcome>;
  naming: Promise<boolean> | null;
}

/**
 * A line refused before it became a turn, and what refused it (issue 3442).
 *
 * `refused` is a label the composer puts after "Not sent ·" beneath the box the line goes back to:
 * a few words, never a sentence. A bare null used to stand for every refusal, so the sender could
 * only say that the line had not gone, and the box it came from had already been cleared.
 */
export interface ConversationRefusal {
  refused: string;
}

export const refused = (label: string): ConversationRefusal => ({ refused: label });

/** Whether a send or retry started a turn, rather than being refused. */
export function startedTurn(result: StartedConversationTurn | ConversationRefusal): result is StartedConversationTurn {
  return "completion" in result;
}

/** Local authoring orchestration; the caller supplies an already selected, authorized world. */
export class ConversationAuthoringService {
  constructor(private readonly store: WorldStore, private readonly deps: ConversationAuthoringDependencies) {}

  /** `onAdmitted` is told once the runner has made the line durable as a turn, and only then. */
  async send(input: ConversationSendInput, onAdmitted?: (turnId: TurnId) => void): Promise<StartedConversationTurn | ConversationRefusal> {
    return this.deps.inputs ? this.deps.inputs.start(input.conversationId, () => this.sendNow(input, onAdmitted)) : this.sendNow(input, onAdmitted);
  }
  private async sendNow(input: ConversationSendInput, onAdmitted?: (turnId: TurnId) => void): Promise<StartedConversationTurn | ConversationRefusal> {
    const service = new WorldChatService(this.store.dir);
    const log = new WorldChatStore(conversationDir(this.store.dir, input.conversationId));
    if (!(await log.readMeta())) return refused("conversation gone");
    const conversation = await service.load(input.conversationId);
    if (!conversation) return refused("conversation gone");
    const entry = conversation.entryContext ?? { kind: "world" as const };
    const exists = entry.kind === "attachment"
      ? conversation.attachments.some(attachment => attachment.id === entry.attachmentId)
      : entry.kind === "bench" ? readBenchSession(this.store.dir, entry.sessionId) !== null : worldChatContextExists(this.store.getBundle(), entry);
    if (!exists) return refused("subject gone");
    const selected = input.subject;
    const subjectExists = selected === undefined || (entry.kind === "bench"
      ? selected.kind === "take" && readBenchSession(this.store.dir, entry.sessionId)?.takes.some(take => take.id === selected.takeId)
      : worldChatSubjectExists(this.store.getBundle(), entry, selected));
    if (!subjectExists) return refused("selection gone");

    // Give the row a usable title before starting the model. Naming is an optional promotion
    // after the author's turn has first claim on the harness, never a prerequisite for a reply.
    const before = await log.read();
    const first = !before.events.some(event => event.event.type === "turn.started");
    const title = first ? titleFrom(input.text) : null;
    if (title !== null) await service.rename(input.conversationId, title).catch(() => {});
    const completion = this.deps.runner(input.conversationId).send(log, input.conversationId,
      input.text, input.attachmentIds, input.subject, input.modelId, input.replyOnly === true, onAdmitted, input.variant, input.reviewedSkill);
    // Asked once the turn has ended, however it ended (issue 2801). Asked beside it, a local model
    // with one slot answered the namer first and the reply waited behind a title.
    const name = () => this.deps.name(input.conversationId, input.text, title!);
    const naming = title === null ? null : completion.then(name, name);
    return { completion, naming };
  }

  async retry(conversationId: ConversationId, turnId: TurnId): Promise<StartedConversationTurn | ConversationRefusal> {
    return this.deps.inputs ? this.deps.inputs.start(conversationId, () => this.retryNow(conversationId, turnId), true) : this.retryNow(conversationId, turnId);
  }
  private async retryNow(conversationId: ConversationId, turnId: TurnId): Promise<StartedConversationTurn | ConversationRefusal> {
    const log = new WorldChatStore(conversationDir(this.store.dir, conversationId));
    if (!(await log.readMeta())) return refused("conversation gone");
    return { completion: this.deps.runner(conversationId).retry(log, conversationId, turnId), naming: null };
  }

  async cancel(conversationId: ConversationId): Promise<void> {
    const loaded = await this.store.operationalWrite(() => new WorldChatService(this.store.dir).load(conversationId));
    if (this.deps.inputs && loaded?.entryContext?.kind !== "production-setup") { await this.deps.inputs.stop(conversationId); return; }
    if (this.deps.runner(conversationId).cancel(conversationId) && loaded?.entryContext?.kind === "production-setup") {
      await productionSetups(this.store).stop(conversationId);
    }
  }
}
