import { z } from "zod";
import { ArtifactIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { RemotePairingDurationSchema } from "./remote-access.js";
import { AgentGrantScopeSchema, AgentStandingScopeSchema, ConversationActionSemanticIdSchema, type ConversationActionCard } from "./arke-actions.js";

/**
 * A person's own agent client, paired with the Studio (SPEC-067 R-1 – R-8, R-45, R-60).
 *
 * The agent listener is desktop main's, on loopback, beside the remote-device gateway. It keeps
 * that gateway's storage rules (a random proof, only its hash on disk, written private) and none
 * of its browser machinery: a paired client sends its proof as a bearer token, never a cookie,
 * and a request that carries an Origin header is refused outright, because the only thing on this
 * machine that sends one to a loopback port is a web page.
 *
 * Pairing runs the other way round from a phone's. A phone types the code the Studio shows; an
 * agent's `arke pair` asks the Studio for a request, prints the code it was given, and the person
 * approves the request in Settings › Your agents that shows the same code. The code is something
 * to compare, not a secret to type, so it is never sent back to the listener.
 */

/** The clients Your agents names, in its order (design turn 289). `other` is a hand-configured bridge. */
export const AgentClientKindSchema = z.enum(["claude-code", "claude-desktop", "codex", "opencode", "other"]);
export type AgentClientKind = z.infer<typeof AgentClientKindSchema>;

/** Each row of Your agents: its label, and the id `arke connect` takes, or null for the bundle. */
export type AgentConnectId = "claude-code" | "codex" | "opencode";
export const AGENT_CLIENT_ROWS: ReadonlyArray<{ kind: Exclude<AgentClientKind, "other">; label: string; connect: AgentConnectId | null }> = [
  { kind: "claude-code", label: "Claude Code", connect: "claude-code" },
  { kind: "claude-desktop", label: "Claude Desktop", connect: null },
  { kind: "codex", label: "Codex", connect: "codex" },
  { kind: "opencode", label: "OpenCode", connect: "opencode" },
];
export const AGENT_CLIENT_LABEL: Record<AgentClientKind, string> = {
  "claude-code": "Claude Code", "claude-desktop": "Claude Desktop", codex: "Codex", opencode: "OpenCode", other: "Agent",
};

/**
 * Whether the rail lists Your agents. It waited for the `arke` command its connect lines name
 * (SPEC-067 R-41 – R-45), so nobody was shown a line to paste that their machine could not run.
 * The command now ships beside the app, and the installed Studio puts it on PATH.
 */
export const AGENT_CONNECT_READY = true;
/** Claude Desktop's bundle (R-53) is not built yet: its row says so rather than offering a dead button. */
export const AGENT_BUNDLE_READY = false;

/** R-3: at most 20 paired clients. R-2: a request lives five minutes; at most five wait at once. */
export const AGENT_CLIENT_LIMIT = 20;
export const AGENT_PAIRING_TTL_MS = 5 * 60_000;
export const AGENT_PENDING_LIMIT = 5;

/** What `arke pair` sends. `user` is the machine's user name, shown beside the request (R-2). */
export const AgentPairRequestSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: AgentClientKindSchema,
  user: z.string().trim().max(60).default(""),
}).strict();
export type AgentPairRequest = z.infer<typeof AgentPairRequestSchema>;

/** The listener's answer: the proof the client keeps (R-4), and the code it prints. */
export const AgentPairReplySchema = z.object({
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  code: z.string().regex(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/),
  expiresAt: z.number(),
}).strict();
export type AgentPairReply = z.infer<typeof AgentPairReplySchema>;

export const AgentPairStateSchema = z.object({ state: z.enum(["pending", "approved", "expired"]) }).strict();
export type AgentPairState = z.infer<typeof AgentPairStateSchema>;

/** `GET /v1/hello` for a paired client: who it is to the Studio, and which Studio it reached. */
export const AgentHelloSchema = z.object({
  studioVersion: z.string(),
  client: z.object({ id: z.string().uuid(), name: z.string(), kind: AgentClientKindSchema, expiresAt: z.number().nullable() }).strict(),
}).strict();
export type AgentHello = z.infer<typeof AgentHelloSchema>;

/** R-45: where a running Studio's listener is. No credential: the proof is the client's. */
export const AgentListenerDiscoverySchema = z.object({
  version: z.literal(1), port: z.number().int().min(1).max(65535), pid: z.number().int().positive(), studioVersion: z.string(),
}).strict();
export type AgentListenerDiscovery = z.infer<typeof AgentListenerDiscoverySchema>;

/** Owner controls cross private desktop IPC only, never the listener (R-35: pairing is never an agent's). */
export const AgentAccessCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status") }),
  z.object({ kind: z.literal("approve"), id: z.string().uuid() }),
  z.object({ kind: z.literal("reject"), id: z.string().uuid() }),
  z.object({ kind: z.literal("revoke"), id: z.string().uuid() }),
  z.object({ kind: z.literal("revoke-all") }),
  z.object({ kind: z.literal("duration"), duration: RemotePairingDurationSchema }),
  // The host writes `arke connect <id>` itself, as Remote access copies its own address: the
  // window's permission handler refuses the async clipboard, and the line copied is never text
  // the renderer supplied.
  z.object({ kind: z.literal("copy"), connect: z.enum(["claude-code", "codex", "opencode"]) }),
  // The owner ends an "Approve all like this" (R-25) from the agent's thread. Here and not a
  // coordinator command, so neither a paired agent nor a paired phone can reach it.
  z.object({ kind: z.literal("end-grant"), grantId: UlidSchema }),
  // "Approve <agent>'s cards without asking" (R-25b), on or off for one paired agent. Here, beside
  // pairing and revoking, for the same reason: an agent that could reach it would be approving its
  // own later cards (R-35), and the listener it talks to has no route to this channel.
  z.object({ kind: z.literal("approve-without-asking"), id: z.string().uuid(), on: z.boolean() }),
]);
export type AgentAccessCommand = z.infer<typeof AgentAccessCommandSchema>;

export interface AgentClientInfo {
  id: string; name: string; kind: AgentClientKind; user: string;
  createdAt: number; expiresAt: number | null; lastUsedAt: number | null;
  /** The person's switch in Settings › Your agents (R-25b): this agent's cards are approved as they are prepared. */
  approveWithoutAsking: boolean;
}
export interface AgentPendingInfo { id: string; name: string; kind: AgentClientKind; user: string; code: string; expiresAt: number }
export interface AgentAccessStatus {
  running: boolean;
  /** This distribution does not expose agent CLI integration. */
  disabled?: boolean;
  /** The command this build installs: `arke`, or `arke-dev` for the development channel, which pairs with its own Studio. */
  command: string;
  reason: string | null;
  pairingDuration: z.infer<typeof RemotePairingDurationSchema>;
  clients: AgentClientInfo[];
  pending: AgentPendingInfo[];
  /** Which clients hold an open connection now: connected rather than only paired (turn 289). */
  connected: string[];
}
export interface AgentAccessReply { status: AgentAccessStatus; copied?: boolean }

/**
 * A card waiting in the Studio's approval window (SPEC-067 R-26; design turn 290): the card as the
 * coordinator projects it for its own thread, whose client prepared it, and the thread's position,
 * which a decision names. It crosses desktop IPC to that one window and nowhere else.
 */
export interface AgentApprovalCard {
  client: { id: string; name: string };
  conversationSeq: number;
  card: ConversationActionCard;
}
/** The approval window's width, in the page and in the host that sizes the window (turn 290, rule 2). */
export const AGENT_APPROVAL_WIDTH = 420;

/**
 * Installing a managed component from a paired agent (SPEC-067 R-30). `setup-install` is what the
 * agent passes to `prepare_action`, beside World Chat's own actions and never among them: Arke's
 * assistant has no such action. `agent-setup-install` is the same request bound to the world
 * whose agent thread carries the card, which is the payload the card's lifecycle keeps.
 */
export const AgentSetupActionSchema = z.object({ kind: z.literal("setup-install"), componentId: z.string().min(1).max(200) }).strict();
export type AgentSetupAction = z.infer<typeof AgentSetupActionSchema>;
export const AgentSetupInstallActionSchema = z.object({ kind: z.literal("agent-setup-install"), worldId: UlidSchema, componentId: z.string().min(1).max(200) }).strict();
export type AgentSetupInstallAction = z.infer<typeof AgentSetupInstallActionSchema>;

/**
 * A standing approval (SPEC-067 R-25a; issue 3668): a paired agent asks, on one card that is
 * decided only in Arke Studio, for its later cards to be approved without a question. It is what
 * lets an agent fill a world or film a scene while the person is away from the PC, which was the
 * owner's aim (2026-12-14): "populate the world end to end with minimal human involvement".
 *
 * `standing-approval` is what the agent passes to `prepare_action`, beside World Chat's actions
 * and never among them, as an install is. It names scopes and nothing else: the card's words are
 * the coordinator's, and an agent has no sentence on it (R-18). `agent-standing-approval` is the
 * same request bound to the world and the client whose thread carries the card.
 *
 * It is no new kind of approval. Approved, it is a grant for each scope, on the thread's record
 * as every grant is, and the cards it lets through are those grants'. So everything a grant
 * never covers it never covers either: spend, removal, export, a host chooser, voice cloning, an
 * install, a setting of the Studio's. What it adds is that its grants take a scope and not one
 * kind of card, and last: a day, and through the end of the agent's sessions, which for an agent
 * driven from a terminal comes every ten quiet minutes. Each ends when the world or the Studio
 * closes, the client is revoked, its day is up, or the owner presses End on its line.
 */
export const AgentStandingActionSchema = z.object({ kind: z.literal("standing-approval"), scopes: z.array(AgentStandingScopeSchema).min(1).max(2) }).strict()
  .refine(action => new Set(action.scopes).size === action.scopes.length, "each scope once");
export type AgentStandingAction = z.infer<typeof AgentStandingActionSchema>;
export const AgentStandingApprovalActionSchema = z.object({
  kind: z.literal("agent-standing-approval"), worldId: UlidSchema,
  client: z.object({ id: z.string().uuid(), name: z.string().min(1).max(60) }).strict(),
  scopes: z.array(AgentStandingScopeSchema).min(1).max(2),
}).strict();
export type AgentStandingApprovalAction = z.infer<typeof AgentStandingApprovalActionSchema>;
export const AGENT_STANDING_MS = 24 * 60 * 60_000;
/**
 * The name a standing approval's grant goes by on the thread, where an ordinary grant has the
 * kind of card it covers. One grant a scope, not one a kind: a thread keeps sixteen open grants
 * (`MAX_AGENT_GRANTS`), an agent filling a world and filming it prepares more kinds than that,
 * and what the person reads, from the moment they approve, is two lines that say what is being
 * approved rather than twenty that arrive as the work does.
 */
export const agentStandingGrantKind = (scope: z.infer<typeof AgentGrantScopeSchema>): string => `agent-standing:${scope}`;

/**
 * "Approve <agent>'s cards without asking" (SPEC-067 R-25b). The owner, 2026-12-16: "this approval
 * process is causing friction. We need to be able to turn it off in settings." A standing approval
 * ended with the world, the Studio or its day, so after every restart the agent asked again and
 * the person had to find its card and approve it before any work moved.
 *
 * So it is also a switch in Settings › Your agents, one for each paired agent, off until the
 * person turns it on, and kept with the pairing: it lasts across restarts, worlds and days until
 * they turn it off or revoke the agent. Set there and nowhere else (R-35). It takes what a standing
 * approval takes, both scopes, by the same rule (`agentGrantCovers`), and so never a card that
 * spends, removes, exports, installs, opens a chooser or clones a voice.
 *
 * Its approvals are grants too, named here, one a scope on the agent's thread in each open world,
 * given as the first card of its scope arrives there and naming that card as where it came from:
 * every card it lets through is on the record as that grant's, and the line says it is the setting.
 */
export const agentSettingGrantKind = (scope: z.infer<typeof AgentGrantScopeSchema>): string => `agent-setting:${scope}`;
export const isAgentSettingGrantKind = (kind: string): boolean => kind.startsWith("agent-setting:");

/**
 * The world's inbox, and a filed picture used as a reference (issue 3670): how a paired agent on
 * the same PC brings a file into a world, and makes a picture a sheet's, with nobody at the
 * computer's own file dialog. Every other way in opens that dialog, which only somebody sitting
 * at it can answer.
 *
 * Both are an agent's alone, as an install and a standing approval are: `prepare_action` takes
 * them beside World Chat's actions and never among them. Arke's own assistant has no hands on
 * the disk to put a file in an inbox with, and its guide has no room to spare for two more
 * kinds; whether it should have either is its own design question.
 *
 * `file-inbox` names files in the folder `incoming/inbox` inside the open world by their own
 * names and never by a path (SPEC-041 R-108), so it reaches that one folder and nothing else on
 * the computer: whoever can put a file there could have copied it anywhere, and a client with no
 * file tools can put nothing there at all. `use-filed-picture` is `reference-import`'s own
 * change with a picture the shelf already holds named in place of the picker. Neither opens
 * anything on the PC, so a client may answer either and a grant covers both.
 */
export const WORLD_INBOX_DIR = "incoming/inbox";
export const INBOX_FILES_MAX = 40;
const InboxFileNameSchema = z.string().min(1).max(200)
  // No separator, no drive, nothing a folder's name could be read out of, no trailing dot or space
  // (Windows drops them, so two names would be one file), and no control character, asked without a
  // regex because the linter refuses them in one.
  .refine(name => name === name.trim() && !name.startsWith(".") && !name.endsWith(".") && !/[\\/:*?"<>|]/.test(name) && ![...name].some(char => char.charCodeAt(0) < 32),
    "a file's own name in the inbox, with no folder in it");
const InboxFiles = {
  files: z.array(InboxFileNameSchema).min(1).max(INBOX_FILES_MAX),
  /** What the files are about: sheets and Canon entries, by id. */
  links: z.array(ConversationActionSemanticIdSchema).max(40).default([]),
  /** File them as this production's and not the world's. */
  productionId: SlugSchema.optional(),
};
export const AgentFileInboxActionSchema = z.object({ kind: z.literal("file-inbox"), ...InboxFiles }).strict();
export type AgentFileInboxAction = z.infer<typeof AgentFileInboxActionSchema>;
export const AgentFileInboxPayloadSchema = z.object({ kind: z.literal("agent-file-inbox"), worldId: UlidSchema, ...InboxFiles }).strict();
export type AgentFileInboxPayload = z.infer<typeof AgentFileInboxPayloadSchema>;

/** What `reference-import` does with a picked picture, by the same names (world-chat-actions.ts `ReferenceImportSchema`). */
export const FiledPictureUseSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("location-view-candidate"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("main-photo-candidate"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("main-photo"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("character-sheet"), sheetId: SlugSchema }).strict(),
]);
export type FiledPictureUse = z.infer<typeof FiledPictureUseSchema>;
export const AgentUseFiledPictureActionSchema = z.object({ kind: z.literal("use-filed-picture"), artifactId: ArtifactIdSchema, change: FiledPictureUseSchema }).strict();
export type AgentUseFiledPictureAction = z.infer<typeof AgentUseFiledPictureActionSchema>;
export const AgentUseFiledPicturePayloadSchema = z.object({ kind: z.literal("agent-use-filed-picture"), worldId: UlidSchema, artifactId: ArtifactIdSchema, change: FiledPictureUseSchema }).strict();
export type AgentUseFiledPicturePayload = z.infer<typeof AgentUseFiledPicturePayloadSchema>;
