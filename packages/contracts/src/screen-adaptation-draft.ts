import { z } from "zod";
import { MessageIdSchema, Sha256Schema, SlugSchema } from "./ids.js";
import { sha256Hex } from "./sha256.js";

export const SCREEN_ADAPTATION_STEPS = ["target", "spine", "verdicts", "season", "episodes"] as const;
export const ScreenAdaptationStepSchema = z.enum(SCREEN_ADAPTATION_STEPS);
export type ScreenAdaptationStep = z.infer<typeof ScreenAdaptationStepSchema>;
const status = z.enum(["todo", "current", "accepted", "review"]);
const text = z.string().trim().min(1).max(2000);
const key = SlugSchema.max(80);
const chapters = z.array(key).min(1).max(500);
const cited = z.object({ text, chapter: key }).strict();
export const ScreenSourceReferenceSchema = z.object({ chapter: key, unit: key.optional() }).strict();
const unit = z.object({ id: key, chapter: key, name: text, anchor: text, whose: text.optional(), fromBeat: z.boolean().optional() }).strict();
const spine = z.object({ question: text, wants: text, needs: text, inTheWay: text, theme: text, promise: text,
  mustSurvive: z.array(cited).max(200), limits: z.array(text).max(100) }).strict();
/** An Invent verdict can cite the author’s own words in this setup (SPEC-052 R-19). */
export const SCREEN_INVENT_QUOTE_SCHEMA_VERSION = 190;
const authorQuote = z.object({ messageId: MessageIdSchema,
  quote: z.string().min(1).max(2000).refine(value => value.trim().length > 0, "Quote the author’s words."),
}).strict();
const verdict = z.object({ id: key, kind: z.enum(["unit", "character", "thread", "inner"]), name: text,
  verdict: z.enum(["keep", "cut", "merge", "show", "expand", "invent"]), reason: text, chapters: z.array(key).max(500), units: z.array(key).max(2000).optional(), authorQuote: authorQuote.optional() }).strict()
  .superRefine((row, ctx) => {
    if (row.authorQuote && row.verdict !== "invent") ctx.addIssue({code:"custom",path:["authorQuote"],message:"Only Invent can cite the author's words."});
    if (!row.chapters.length && !(row.verdict === "invent" && row.authorQuote)) ctx.addIssue({code:"custom",path:["chapters"],message:"Cite a source chapter or, for Invent, the author's words."});
    if (!row.chapters.length && row.units?.length) ctx.addIssue({code:"custom",path:["units"],message:"A source unit needs its chapter."});
  });
const episode = z.object({ key, title: z.string().trim().min(1).max(160), opens: text, closes: text, chapters, seconds: z.number().int().positive().max(86400) }).strict();
const season = z.object({ seasons: z.array(z.object({ number: z.number().int().positive(), episodes: z.array(episode).min(1).max(50) }).strict()).min(1).max(200),
  freeAfter: z.number().int().min(0).max(200).nullable(), escalations: z.array(z.number().int().positive().max(200)).max(200),
  checks: z.object({ agency: text, beloved: text, hooks: text, absences: text, promises: text, limits: text }).strict(),
}).strict().superRefine((plan, ctx) => {
  const all = plan.seasons.flatMap(s => s.episodes);
  if (all.length > 200 || new Set(all.map(e => e.key)).size !== all.length || plan.seasons.some((s, i) => s.number !== i + 1)) {
    ctx.addIssue({code:"custom",message:"Plan up to 200 uniquely keyed episodes in numbered seasons starting at one."});
  }
});
const episodes = z.object({ scenes: z.array(z.object({ key, source: z.array(ScreenSourceReferenceSchema).min(1).max(100) }).strict()).min(1).max(300) }).strict();
export const ScreenAdaptationProposalSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("target"), reason: text }).strict(),
  z.object({ step: z.literal("spine"), spine, units: z.array(unit).max(2000) }).strict(),
  z.object({ step: z.literal("verdicts"), verdicts: z.array(verdict).min(1).max(1000) }).strict(),
  z.object({ step: z.literal("season"), season }).strict(),
  z.object({ step: z.literal("episodes"), episodes }).strict(),
]);
export type ScreenAdaptationProposal = z.infer<typeof ScreenAdaptationProposalSchema>;
export const ScreenAdaptationDraftSchema = z.object({
  steps: z.object({ target: status, spine: status, verdicts: status, season: status, episodes: status }).strict(),
  offered: ScreenAdaptationStepSchema.optional(), sourceHash: Sha256Schema.optional(), readChapters: z.number().int().positive().optional(), targetReason: text.optional(),
  spine: spine.optional(), units: z.array(unit).max(2000).optional(), verdicts: z.array(verdict).max(1000).optional(),
  season: season.optional(), episodes: episodes.optional(),
}).strict().superRefine((record,ctx) => {
  if (new TextEncoder().encode(JSON.stringify(record)).length > 512 * 1024) ctx.addIssue({ code:"custom", message:"The adaptation exceeds its 512 KiB limit." });
});
export type ScreenAdaptationDraft = z.infer<typeof ScreenAdaptationDraftSchema>;

export function hasScreenInventQuote(plan: Pick<ScreenAdaptationDraft, "verdicts"> | undefined): boolean {
  return plan?.verdicts?.some(row => row.authorQuote !== undefined) ?? false;
}

export function screenAdaptationSourceHash(source: { meta: { id:string }; chapters: readonly { id:string; order:number; bodyHash?:string; hash?:string; retired?:boolean }[] }): string {
  const active = source.chapters.filter(ch => !ch.retired).sort((a,b) => a.order - b.order || a.id.localeCompare(b.id));
  return "sha256:" + sha256Hex(JSON.stringify([source.meta.id,active.map(ch => [ch.id,ch.order,ch.bodyHash ?? ch.hash ?? null])]));
}

/** Additional developed scenes can sit between movements, while every accepted movement stays in order. */
export function movementOrderMatches(scenes: readonly {key: string}[], plan: ScreenAdaptationDraft): boolean {
  const movements = plan.season?.seasons[0]?.episodes ?? [];
  const keys = new Set(movements.map(movement => movement.key));
  const retained = scenes.filter(scene => keys.has(scene.key));
  return retained.length === movements.length && retained.every((scene, i) => scene.key === movements[i]!.key);
}

export function screenAdaptation(kind: string, source: unknown): boolean {
  return !!source && (kind === "microdrama" || kind === "film");
}
export function newScreenAdaptation(): ScreenAdaptationDraft {
  return { steps: { target:"current", spine:"todo", verdicts:"todo", season:"todo", episodes:"todo" } };
}
export function currentAdaptationStep(plan: ScreenAdaptationDraft): ScreenAdaptationStep | undefined {
  return SCREEN_ADAPTATION_STEPS.find(step => plan.steps[step] !== "accepted");
}

/** Reopen keeps all written material, including later work that the author will review again. */
export function reopenAdaptation(plan: ScreenAdaptationDraft, step: ScreenAdaptationStep): ScreenAdaptationDraft {
  const next = { ...plan, steps:{...plan.steps}, offered:undefined };
  let follows = false;
  for (const id of SCREEN_ADAPTATION_STEPS) {
    if (id === step) { next.steps[id] = "current"; follows = true; }
    else if (follows) next.steps[id] = "review";
  }
  return next;
}

export function proposeAdaptation(plan: ScreenAdaptationDraft, proposal: ScreenAdaptationProposal): ScreenAdaptationDraft {
  if (proposal.step !== currentAdaptationStep(plan)) throw new Error("Only propose the current adaptation step. The author accepts each step before the next.");
  const next = { ...plan, offered:proposal.step };
  switch (proposal.step) {
    case "target": return {...next,targetReason:proposal.reason};
    case "spine": return {...next,spine:proposal.spine,units:proposal.units};
    case "verdicts": return {...next,verdicts:proposal.verdicts};
    case "season": return {...next,season:proposal.season};
    case "episodes": return {...next,episodes:proposal.episodes};
  }
}

export function hasAdaptationProposal(plan: ScreenAdaptationDraft, step: ScreenAdaptationStep): boolean {
  return !!(step === "target" ? plan.targetReason : plan[step]);
}

export function decideAdaptation(plan: ScreenAdaptationDraft, step: ScreenAdaptationStep, decision:"accept"|"change"|"reopen"): ScreenAdaptationDraft {
  if (decision === "reopen") {
    if (plan.steps[step] !== "accepted") throw new Error("Only an accepted adaptation step can be reopened.");
    return reopenAdaptation(plan,step);
  }
  if (step !== currentAdaptationStep(plan)) throw new Error("This adaptation step is not ready for a decision.");
  if (decision === "change") return { ...plan, offered: undefined, steps: { ...plan.steps, [step]: "current" } };
  if (plan.offered !== step && !(plan.steps[step] === "review" && hasAdaptationProposal(plan, step))) throw new Error("Ask Arke to propose this step before accepting it.");
  const next = {...plan, steps:{...plan.steps,[step]:"accepted" as const}, offered:undefined};
  const following = currentAdaptationStep(next);
  if (following && next.steps[following] === "todo") next.steps[following] = "current";
  return next;
}

