import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CandidateEvidenceSchema,
  ModelWorldChatActionSchema,
  ModelCandidateDraftSchema,
  ModelCandidateOperationSchema,
  ModelGroupOperationSchema,
  SHEET_SHAPES,
  type SheetKind,
  WorldChangeClassificationSchema,
  WorldChatTurnResultSchema,
  WORLD_CHAT_SHAPE_EXAMPLES,
  worldChatResultShapeGuide,
  ProductionPlanRequestSchema,
  AGENT_THREAD_SCHEMA_VERSION,
  AGENT_DECISION_SCHEMA_VERSION,
  AGENT_GRANT_SCHEMA_VERSION,
  MAX_AGENT_GRANTS,
  AgentAccessCommandSchema,
  AgentThreadOriginSchema,
  agentSettingGrantKind,
  agentStandingGrantKind,
  isAgentSettingGrantKind,
  WorldChatLoadedSchema,
  WorldChatStoredEventSchema,
  WorldChatSummarySchema,
  WorldChatWorkspaceSchema,
} from "../src/index.js";

/**
 * The shape the model is shown is the shape the coordinator accepts (#70 §8.3).
 *
 * The first live World Chat turn failed deterministically because these two could drift: the
 * brief described an envelope, the strict schema demanded fields the brief never named, and no
 * answer could ever validate. The guide is rendered from the example objects below, so holding
 * every example to its schema holds the prompt to the validator. If a test here fails, the model
 * is being taught a shape the app will reject — fix the example and the guide together.
 */

describe("the shape guide's examples satisfy the schemas they teach", () => {
  it("distinguishes executable action kinds from candidate classifications (#1924)", () => {
    const guide = worldChatResultShapeGuide();
    assert.match(guide, /actions\[\]\.kind/);
    assert.match(guide, /never a candidate classification/);
    assert.match(guide, /production-chapter/);
  });
  it("every evidence example parses", () => {
    for (const [kind, example] of Object.entries(WORLD_CHAT_SHAPE_EXAMPLES.evidence)) {
      const parsed = CandidateEvidenceSchema.safeParse(example);
      assert.ok(parsed.success, `${kind} evidence example: ${parsed.success ? "" : parsed.error.message}`);
    }
  });

  it("the message evidence example obeys the offset rule it teaches", () => {
    const example = WORLD_CHAT_SHAPE_EXAMPLES.evidence.message;
    assert.equal(
      example.end - example.start,
      example.quote.length,
      "the example models quote === text.slice(start, end); an example that breaks its own rule teaches the break",
    );
  });

  it("every classification has a draft example, and each parses", () => {
    assert.deepEqual(
      Object.keys(WORLD_CHAT_SHAPE_EXAMPLES.drafts).sort(),
      [...WorldChangeClassificationSchema.options].sort(),
      "a classification without an example is one the model is told exists and never shown",
    );
    for (const [classification, draft] of Object.entries(WORLD_CHAT_SHAPE_EXAMPLES.drafts)) {
      const parsed = ModelCandidateDraftSchema.safeParse(draft);
      assert.ok(parsed.success, `${classification} draft example: ${parsed.success ? "" : parsed.error.message}`);
    }
  });

  /*
   * Parsing is not enough for a section heading, and that gap cost a real edit.
   *
   * `SectionSchema` takes any string up to 120 characters, so "History" on a character sheet
   * parsed, rendered into the guide, and taught the model a heading no sheet has. `sheetBody`
   * writes the shape's headings and only those, so the section was dropped — after the
   * proposition had been materialised, staged, accepted, versioned and change-logged, leaving a
   * sheet that said exactly what it said before (`king-s-daughter` / `adaeze-working-name`,
   * 2026-08-23). The schema could not catch it; only the shape table can.
   */
  it("every section heading an example teaches is one the sheet shape actually has", () => {
    const kindOf = (draft: Record<string, unknown>): SheetKind | undefined => {
      const payload = (draft["draft"] ?? {}) as Record<string, unknown>;
      if (draft["classification"] === "sheet.create") return payload["type"] as SheetKind;
      return (draft["target"] as { sheetKind?: SheetKind } | undefined)?.sheetKind;
    };
    for (const [classification, example] of Object.entries(WORLD_CHAT_SHAPE_EXAMPLES.drafts)) {
      if (classification !== "sheet.create" && classification !== "sheet.edit") continue;
      const draft = example as unknown as Record<string, unknown>;
      const kind = kindOf(draft);
      assert.ok(kind, `${classification} example names no sheet kind`);
      const headings = SHEET_SHAPES[kind].sections.map((s) => s.heading);
      const sections = ((draft["draft"] as Record<string, unknown>)["sections"] ?? []) as Array<{ heading: string }>;
      for (const section of sections) {
        assert.ok(
          headings.includes(section.heading),
          `${classification} teaches "${section.heading}", which a ${kind} does not have — it would be written nowhere. Use one of: ${headings.join(", ")}`,
        );
      }
    }
  });

  it("the guide names the headings each kind of sheet has", () => {
    const guide = worldChatResultShapeGuide();
    for (const shape of Object.values(SHEET_SHAPES)) {
      for (const section of shape.sections) {
        assert.ok(
          guide.includes(`"${section.heading}"`),
          `the guide never names ${shape.type}'s "${section.heading}", so a model has to guess it`,
        );
      }
    }
  });

  it("every operation example parses", () => {
    for (const [op, example] of Object.entries(WORLD_CHAT_SHAPE_EXAMPLES.operations)) {
      const parsed = ModelCandidateOperationSchema.safeParse(example);
      assert.ok(parsed.success, `${op} operation example: ${parsed.success ? "" : parsed.error.message}`);
    }
    const group = ModelGroupOperationSchema.safeParse(WORLD_CHAT_SHAPE_EXAMPLES.groupOperation);
    assert.ok(group.success, `group operation example: ${group.success ? "" : group.error.message}`);
  });

  it("accepts a temporary same-turn link on a Canon amendment", () => {
    const example = structuredClone(WORLD_CHAT_SHAPE_EXAMPLES.drafts["canon.amend"]) as unknown as {
      draft: { links: unknown[] };
    };
    example.draft.links = [{ kind: "pending-entity", ref: { temporaryId: "t1" } }];
    assert.doesNotThrow(() => ModelCandidateDraftSchema.parse(example));
  });

  it("the complete result example parses", () => {
    const parsed = WorldChatTurnResultSchema.safeParse(WORLD_CHAT_SHAPE_EXAMPLES.turnResult);
    assert.ok(parsed.success, parsed.success ? "" : parsed.error.message);
  });

  it("the non-authorizing production plan example parses", () => {
    assert.ok(ProductionPlanRequestSchema.safeParse(WORLD_CHAT_SHAPE_EXAMPLES.productionPlan).success);
  });

  it("every world action example parses", () => {
    for (const [kind, example] of Object.entries(WORLD_CHAT_SHAPE_EXAMPLES.worldActions)) {
      const parsed = ModelWorldChatActionSchema.safeParse(example);
      assert.ok(parsed.success, `${kind} action example: ${parsed.success ? "" : parsed.error.message}`);
    }
  });
});

describe("the rendered guide", () => {
  const guide = worldChatResultShapeGuide();

  it("shows every classification's payload", () => {
    for (const classification of WorldChangeClassificationSchema.options) {
      assert.ok(guide.includes(`"classification":"${classification}"`), `guide shows ${classification}`);
    }
  });

  it("shows the complete result and the evidence kinds as real JSON", () => {
    assert.ok(guide.includes(JSON.stringify(WORLD_CHAT_SHAPE_EXAMPLES.evidence.message)));
    assert.ok(guide.includes(JSON.stringify(WORLD_CHAT_SHAPE_EXAMPLES.evidence.world)));
    assert.ok(guide.includes(JSON.stringify(WORLD_CHAT_SHAPE_EXAMPLES.evidence.attachment)));
    assert.ok(guide.includes(JSON.stringify(WORLD_CHAT_SHAPE_EXAMPLES.turnResult, null, 1)));
  });

  it("states the rules the validator actually enforces", () => {
    assert.match(guide, /no markdown fences/, "fenced JSON fails JSON.parse before anything else runs");
    assert.match(guide, /\[msg_\.\.\.\]/, "message ids are cited from the conversation, never invented");
    assert.match(guide, /end exclusive/, "offsets are the exact slice the verifier takes");
  });

  it("says Bible, scene and timeline changes are cards", () => {
    assert.match(guide, /Each edit is a card and creates an undoable version/);
    assert.match(guide, /scene edit proposes a rename on a card, and the title changes only when that card is applied/);
    assert.match(guide, /editor request prepares exact timeline commands for a permission card/);
    assert.doesNotMatch(guide, /lands at once|land immediately|no accept step/);
  });

  /**
   * What to say instead (issue 3137). "Never say it has happened" was all this said, and a reply
   * ended "I've dropped the intro and verse 1 shots" with no action in the turn. The whole rule
   * rides in each turn's action guide; this is the same said where the actions list is described,
   * so the two agree.
   */
  it("says what a card changes or that it is not prepared, never that it is done", () => {
    assert.match(guide, /Every action is a card\. One that costs or takes something away waits for Approve; any other may be applied as your answer ends/);
    assert.match(guide, /Nothing you write in reply makes it happen/);
    assert.match(guide, /never say it has happened: say what it changes, or that it is not prepared and why/);
  });

  /**
   * Each of these is a rule the model cannot discover by trying: the turn either fails whole, or
   * — worse, before the intent rule moved into the validator — succeeds and is dropped at wrap-up.
   */
  it("states that intent evidence is required and cannot be substituted", () => {
    assert.match(guide, /"purpose": "intent"/, "the required purpose is named");
    assert.match(guide, /no other kind substitutes/, "and that supporting evidence does not stand in");
  });

  /**
   * The one classification a model will reach past without being told to.
   *
   * "Make the world painterly" reads like a fact about the world, and canon.create accepts it
   * happily — which is how a real conversation produced a Canon entry titled "Visual art
   * direction" that was accepted, applied, and read by nothing that generates an image. The world
   * looked exactly as it had. Choosing between the two is not something the schema can enforce,
   * so the guide has to say it outright.
   */
  it("sends a change of look to the world look, not to Canon", () => {
    assert.match(guide, /"classification":"art-direction\.change"/);
    assert.match(guide, /never canon\.create/, "the wrong-but-plausible choice is named");
    assert.match(guide, /changes nothing anyone can see/, "and why it is wrong is said, not implied");
  });

  it("says the Studio's own replies are never evidence", () => {
    assert.match(guide, /never cite your own replies/);
  });

  it("says where an attachment's id and hash come from", () => {
    assert.match(guide, /What they handed you/, "the section that prints them");
    assert.match(guide, /Copy both exactly/);
  });

  /**
   * A payload enum the guide shows only one value of is a field the model has to guess at — the
   * same deterministic schema failure the guide exists to remove, one field further in.
   */
  it("spells out every payload enum, not only the one the example happens to use", () => {
    for (const value of ["add", "remove", "unchanged"]) {
      assert.ok(guide.includes(value), `linkAction option ${value} is named`);
    }
    for (const value of ["world-key-art", "character-main-photo", "character-look"]) {
      assert.ok(guide.includes(value), `image purpose option ${value} is named`);
    }
    for (const value of ["image", "video", "concept-image", "concept-video", "shot-video"]) {
      assert.ok(guide.includes(value), `media option ${value} is named`);
    }
  });

  it("keeps old image opportunities readable", () => {
    const legacy = structuredClone(WORLD_CHAT_SHAPE_EXAMPLES.drafts["media.image-opportunity"]) as Record<string, unknown>;
    const draft = legacy["draft"] as Record<string, unknown>;
    delete draft["medium"];
    const parsed = ModelCandidateDraftSchema.parse(legacy);
    assert.equal(parsed.classification, "media.image-opportunity");
    if (parsed.classification === "media.image-opportunity") assert.equal(parsed.draft.medium, "image");
  });

  /**
   * An example is one instance, not the limit of the shape. Without the catalogue, a model asked
   * to rename a sheet or clear its role reads a sheet.edit example carrying only `sections` and
   * has to guess a field name — the whole-turn rejection this guide exists to prevent.
   */
  it("lists every field a draft accepts, not only the ones its example uses", () => {
    for (const field of ["name", "role", "billing", "region", "canonRules", "links", "sections"]) {
      assert.ok(guide.includes(field), `sheet.edit field ${field} is named`);
    }
    assert.match(guide, /or null to clear it/, "and says which may be nulled rather than omitted");
    assert.match(guide, /optional/);
  });

  it("renders the split operation whole, since one wrong field rejects the turn", () => {
    assert.ok(guide.includes(JSON.stringify(WORLD_CHAT_SHAPE_EXAMPLES.operations.split)));
  });

  it("says which units an offset is counted in", () => {
    assert.match(guide, /UTF-16 code units/, "String.slice indexes code units, not code points");
  });

  it("says where a world citation's version, hash and receipt id come from", () => {
    assert.match(guide, /checkReceiptId/, "the citation block beside every tool result");
    assert.match(guide, /citable/);
    assert.match(guide, /Never invent one/, "an invented receipt is refused as foreign");
  });
});

/**
 * A nested field says its type, not just its name (driven 2026-08-22).
 *
 * `continuity ({openOnPrevious, keepOut}, optional)` told the story author what the key is called
 * and nothing about what goes in it. Writing a season, it filled the boolean with a sentence
 * describing what the shot opens on — and the whole turn was refused after all the work was done,
 * with no way for the model to have known better from the guide it was given.
 */
describe("nested shapes in the guide", () => {
  const guide = worldChatResultShapeGuide();

  it("gives every key in a nested object a type", () => {
    assert.match(
      guide,
      /continuity \(\{openOnPrevious: boolean\?, continuesPrevious: boolean\?, keepOut: string\?\}/,
    );
    assert.match(guide, /beats \(array of \{span: string, text: string\}/);
  });

  it("leaves no nested object rendered as bare names", () => {
    // The failure this protects against is a shape that reads as a list of words. Any brace group
    // holding two or more comma-separated bare identifiers is that shape coming back.
    const bare = [...guide.matchAll(/\{([a-zA-Z]+(?:, [a-zA-Z]+)+)\}/g)].map((m) => m[0]);
    assert.deepEqual(bare, [], `these say names without types: ${bare.join(" | ")}`);
  });

  it("stays a guide rather than becoming a schema dump", () => {
    assert.ok(guide.length < 26_000, `the shape guide is ${guide.length} characters`);
  });
});

/**
 * A paired agent's own thread (SPEC-067 R-7). Its origin and its reads are durable, so their
 * shapes are held as tightly as anything else in the log: a receipt that could drop the client's
 * pairing id would be a read nobody could attribute.
 */
describe("a paired agent's thread", () => {
  const agent = { clientId: "6f1f7c39-0b7e-4b6a-9a59-6a1c0c7e3a51", name: "Claude Code", kind: "claude-code" };
  const runId = "run_01J8F3K2QW9VZX4N7M0RTYB6HC";
  const receipt = { id: "check_01J8F3K2QW9VZX4N7M0RTYB6HC", runId, tool: "get-entry", status: "complete", consulted: [], at: "2026-11-29T09:00:00.000Z" };

  it("is made by a conversation.created that names the client, on an ordinary world context", () => {
    assert.ok(WorldChatStoredEventSchema.safeParse({ type: "conversation.created", title: "Claude Code", entryContext: { kind: "world" }, agent }).success);
    assert.equal(WorldChatStoredEventSchema.safeParse({ type: "conversation.created", title: "Claude Code", entryContext: { kind: "world" },
      agent: { ...agent, clientId: "not-a-pairing-id" } }).success, false);
    assert.equal(AgentThreadOriginSchema.safeParse({ ...agent, extra: true }).success, false);
  });

  it("keeps each read with the client's pairing id and name, and nothing looser", () => {
    const event = { type: "agent.receipt", client: { id: agent.clientId, name: agent.name }, runId, receipt };
    assert.ok(WorldChatStoredEventSchema.safeParse(event).success);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...event, client: { name: agent.name } }).success, false);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...event, client: { ...event.client, kind: "codex" } }).success, false);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...event, runId: "session-1" }).success, false);
  });

  it("carries the origin onto the row and the workspace, and is a schema boundary of its own", () => {
    const row = { id: "cv_01J8F3K2QW9VZX4N7M0RTYB6HC", title: "Claude Code", status: "open", updatedAt: receipt.at, entryContext: { kind: "world" },
      agent, pointCount: 0, openProposalCount: 0, notCarried: [] };
    assert.deepEqual(WorldChatSummarySchema.parse(row).agent, agent);
    const shape = WorldChatLoadedSchema.shape;
    assert.ok(shape.agent.safeParse(agent).success);
    assert.ok(shape.agentReceipts.safeParse([{ client: { id: agent.clientId, name: agent.name }, runId, receipt }]).success);
    assert.ok(AGENT_THREAD_SCHEMA_VERSION > 0);
  });

  // SPEC-067 R-25: a grant and each card it approves are on the record, and a boundary of their own.
  it("records a grant, its ending and the cards it approved, and nothing looser", () => {
    const client = { id: agent.clientId, name: agent.name };
    const grantId = "01J8F3K2QW9VZX4N7M0RTYB6HC", at = receipt.at;
    const grant = { type: "agent.grant", client, grantId, actionKind: "world-chat-bible-edit", fromActionId: "act_01J8F3K2QW9VZX4N7M0RTYB6HC", grantedAt: at };
    assert.ok(WorldChatStoredEventSchema.safeParse(grant).success);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...grant, grantId: "the-grant" }).success, false);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...grant, until: at }).success, false, "eight hours is the Studio's rule, not a field a record could stretch");
    const ended = { type: "agent.grant-ended", grantId, endedAt: at, reason: "ended-in-arke" };
    assert.ok(WorldChatStoredEventSchema.safeParse(ended).success);
    for (const reason of ["client-disconnected", "world-closed", "expired", "revoked"]) assert.ok(WorldChatStoredEventSchema.safeParse({ ...ended, reason }).success, reason);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...ended, reason: "restarted" }).success, false);
    const decision = { type: "agent.decision", client, actionId: grant.fromActionId, requestId: grantId, decision: "approve", surface: "session-grant",
      shownAt: at, answeredAt: at, answeredInMs: 0, fast: false, grantId };
    assert.ok(WorldChatStoredEventSchema.safeParse(decision).success);
    assert.equal(WorldChatStoredEventSchema.safeParse({ ...decision, surface: "a-grant" }).success, false);
    const { type: _type, ...view } = grant;
    assert.ok(WorldChatLoadedSchema.shape.agentGrants.safeParse([view]).success);
    assert.ok(WorldChatWorkspaceSchema.shape.agentGrants.safeParse([view]).success);
    assert.equal(WorldChatLoadedSchema.shape.agentGrants.safeParse(Array.from({ length: MAX_AGENT_GRANTS + 1 }, () => view)).success, false);
    assert.ok(AGENT_GRANT_SCHEMA_VERSION > AGENT_DECISION_SCHEMA_VERSION);
    assert.ok(AgentAccessCommandSchema.safeParse({ kind: "end-grant", grantId }).success);
    assert.equal(AgentAccessCommandSchema.safeParse({ kind: "end-grant", grantId: "all" }).success, false);
  });

  // SPEC-067 R-25b: the person's "Approve without asking" approves under grants of its own name,
  // recorded as any grant is; a card's view says which grant approved it, and the record takes no
  // new field, so no world is raised. The switch itself is the owner's command, for one agent.
  it("records the setting's grants as grants, and lets a view, never the record, say which grant approved a card", () => {
    const client = { id: agent.clientId, name: agent.name };
    const grantId = "01J8F3K2QW9VZX4N7M0RTYB6HC", at = receipt.at;
    assert.equal(agentSettingGrantKind("changes"), "agent-setting:changes");
    assert.equal(isAgentSettingGrantKind(agentSettingGrantKind("free-generation")), true);
    assert.equal(isAgentSettingGrantKind(agentStandingGrantKind("changes")), false, "a standing approval's grant is not the setting's");
    const grant = { type: "agent.grant", client, grantId, actionKind: agentSettingGrantKind("changes"), fromActionId: "act_01J8F3K2QW9VZX4N7M0RTYB6HC", grantedAt: at };
    assert.ok(WorldChatStoredEventSchema.safeParse(grant).success);
    const decision = { client, actionId: grant.fromActionId, requestId: grantId, decision: "approve", surface: "session-grant",
      shownAt: at, answeredAt: at, answeredInMs: 0, fast: false, grantId };
    const viewed = { ...decision, grantKind: grant.actionKind };
    assert.ok(WorldChatLoadedSchema.shape.agentDecisions.safeParse([viewed]).success);
    assert.ok(WorldChatWorkspaceSchema.shape.agentDecisions.safeParse([viewed]).success);
    assert.ok(WorldChatWorkspaceSchema.shape.agentDecisions.safeParse([decision]).success, "and a decision with no grant behind it reads as before");
    assert.ok(WorldChatStoredEventSchema.safeParse({ type: "agent.decision", ...decision }).success);
    assert.equal(WorldChatStoredEventSchema.safeParse({ type: "agent.decision", ...viewed }).success, false, "the record is unchanged: a build from before this reads it");
    assert.ok(AgentAccessCommandSchema.safeParse({ kind: "approve-without-asking", id: agent.clientId, on: true }).success);
    assert.ok(AgentAccessCommandSchema.safeParse({ kind: "approve-without-asking", id: agent.clientId, on: false }).success);
    assert.equal(AgentAccessCommandSchema.safeParse({ kind: "approve-without-asking", id: agent.clientId }).success, false, "on or off, said");
    assert.equal(AgentAccessCommandSchema.safeParse({ kind: "approve-without-asking", id: "every-agent", on: true }).success, false, "one paired agent, by its id");
  });
});
