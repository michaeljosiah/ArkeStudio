import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  countWords, DramaCueDesignSchema, EpisodeScriptSchema, ScriptCueSchema, ScriptSilenceSchema, dramaSoundPlan, ulid,
  type EpisodeScript, type EpisodeScriptBlock, type ModelWorldChatAction,
} from "@arke-studio/contracts";
import { applyPerformanceEdits, checkListeningReview, listeningPrompt } from "./drama-listening-review.js";
import { listeningRepair } from "./drama-listening-review.js";
import { ConversationActionPreparationError } from "../arke-actions/lifecycle.js";
import { loadCraftSkill } from "../harness/skills.js";
import type { ImageJsonRunner } from "../harness/review-task.js";
import { episodeScriptDraft } from "../world-chat/production-authoring.js";
import { MarkdownFile, sha256 } from "../world/text-files.js";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { readDramaSource } from "./audio-drama.js";

const position = z.number().int().positive();
const effect = ScriptCueSchema.pick({ kind: true, heard: true, purpose: true }).extend({
  design: DramaCueDesignSchema, stopBefore: position.optional(),
}).strict();
const silence = ScriptSilenceSchema.pick({ kind: true, seconds: true, note: true });
const edit = z.object({ at: position, operation: z.enum(["after", "before", "replace", "remove"]), cue: z.union([effect, silence]).optional() }).strict();
const response = z.object({ edits: z.array(edit).max(160) }).strict();
type EpisodeAction = Extract<ModelWorldChatAction, { kind: "production-episode-script" }>;
const isCue = (b: EpisodeScriptBlock) => b.kind === "sound" || b.kind === "ambience" || b.kind === "music" || b.kind === "silence";

export function applySoundEdits(script: EpisodeScript, result: unknown, kept: ReadonlySet<string>): EpisodeScript {
  const { edits } = response.parse(result);
  const before = new Map<number, EpisodeScriptBlock[]>(), after = new Map<number, EpisodeScriptBlock[]>(), swapped = new Set<number>();
  for (const { at, operation, cue } of edits) {
    const anchor = script.blocks[at - 1];
    if (!anchor || (operation === "before" && anchor.kind === "heading")) throw new Error("Row " + at + ": a cue needs an anchor inside its scene. Place an opening cue after its heading.");
    const replacing = operation === "replace" || operation === "remove";
    if (replacing) {
      if (!isCue(anchor) || swapped.has(at)) throw new Error("Only an editable sound cue can be replaced once.");
      if (kept.has(anchor.id)) {
        const sameRecording = operation === "replace" && "soundArtifact" in anchor && anchor.soundArtifact &&
          cue && "heard" in cue && anchor.kind === cue.kind && anchor.heard === cue.heard;
        if (!sameRecording) throw new Error("Only an editable sound cue can change its recorded event. Keep the recorded cue's kind and exact heard text when retiming it.");
      }
      swapped.add(at);
    }
    if (operation === "remove") { if (cue) throw new Error("A removed cue has no replacement."); continue; }
    if (!cue) throw new Error("A placement needs its cue.");
    const id = operation === "replace" ? anchor.id : ulid();
    let block: EpisodeScriptBlock;
    if (cue.kind === "silence") block = { ...cue, id };
    else {
      const { stopBefore, ...sound } = cue;
      if (/^(?:end|ends|stop|stops|cut|fade|n\/?a)[.!]?$/i.test(sound.design.exit)) throw new Error("Row " + at + ": describe the event that ends this sound so it can be placed against the action.");
      const end = stopBefore === undefined ? undefined : script.blocks[stopBefore - 1];
      if (stopBefore !== undefined && (!end || stopBefore <= at || (sound.kind !== "ambience" && sound.kind !== "music"))) throw new Error("A bed must end at a later block.");
      const paragraphs = "paragraphs" in anchor ? anchor.paragraphs : undefined;
      block = { ...(operation === "replace" && "required" in anchor ? {required:anchor.required} : {}),
        ...(operation === "replace" && "soundArtifact" in anchor ? {soundArtifact:anchor.soundArtifact} : {}), ...sound, id, ...(end ? { until: end.id } : {}), ...(paragraphs ? { paragraphs } : {}) };
    }
    const group = operation === "after" ? after : before;
    group.set(at, [...(group.get(at) ?? []), block]);
  }
  const blocks = script.blocks.flatMap((b, index) => [...(before.get(index + 1) ?? []), ...(swapped.has(index + 1) ? [] : [b]), ...(after.get(index + 1) ?? [])]);
  return EpisodeScriptSchema.parse({ ...script, blocks });
}

export async function soundDesignBrief(store: WorldStore, productionId: string, script: EpisodeScript) {
  const bundle = store.getBundle();
  const prod = bundle.productions.find(p => p.meta.id === productionId);
  if (!prod?.audioDrama) throw new Error("An audio drama production is required.");
  const sources = new Map<string, string>();
  for (const block of script.blocks) {
    if (block.kind !== "heading" || !block.source) continue;
    const { story, chapter, hash, version } = block.source;
    const key = JSON.stringify([story, chapter, version, hash]);
    if (sources.has(key)) continue;
    const source = bundle.productions.find(p => p.meta.id === story)?.chapters.find(c => c.id === chapter);
    if (!source) {
      if (!hash) throw new Error("The adapted chapter is unavailable.");
      sources.set(key, await readDramaSource(store, productionId, hash));
      continue;
    }
    const file = source.file.endsWith(".md") ? source.file : source.file + ".md";
    const raw = await readFile(toExtendedLength(join(store.dir, "productions", story, "chapters", file)), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" && hash) return null;
      throw error;
    });
    if (raw !== null && hash && sha256(raw) === hash) sources.set(key, MarkdownFile.parse(raw).body);
    else if (hash) sources.set(key, await readDramaSource(store, productionId, hash));
    else if (raw !== null && (source.version ?? 1) === version && source.hash === sha256(raw)) sources.set(key, MarkdownFile.parse(raw).body);
    else throw new Error("The pinned chapter revision is unavailable.");
  }
  if (prod.audioDrama.source && !sources.size) throw new Error("Add the source chapter to the scene heading to run sound design.");
  const continuity = (prod.episodeScripts ?? []).filter(s => s.script.episode < script.episode).map(({ script: old }) => ({
    episode: old.episode, scenes: dramaSoundPlan(old.blocks).map(s => ({ place: s.place, cues: s.cues.map(c => ({ heard: c.heard, motif: c.motif, perspective: c.perspective })) })),
    notes: old.blocks.flatMap(b => b.kind === "note" ? [b.text] : []),
  }));
  const skill = await loadCraftSkill("drama-sound-design");
  if (!skill) throw new Error("The sound design skill is unavailable.");
  const positions = new Map(script.blocks.map((b,i) => [b.id,i+1]));
  const context = [skill.body,
    "SOURCE CHAPTERS (complete): " + JSON.stringify([...sources.entries()]),
    "EARLIER SOUND AND REVEAL LIMITS: " + JSON.stringify({ continuity, keptFromListener: prod.audioDrama.plan.keptFromListener }),
    "EPISODE DRAFT: [\n" + script.blocks.map((b,i) => {
      const {id: _id, ...fields} = b;
      const until = "until" in b && b.until ? positions.get(b.until) : undefined;
      return JSON.stringify({...fields, row:i+1, ...(until !== undefined ? {until} : {})});
    }).join(",\n") + "\n]",
  ].join("\n\n");
  return { prompt: context };
}

/** Every agent-authored proposal is checked, including a review of the unchanged kept script. */
export async function designDramaDraft(store: WorldStore, action: EpisodeAction, ask: ImageJsonRunner | null, signal: AbortSignal, model?: string): Promise<EpisodeAction> {
  const { listeningBrief, maxNarrationWords, ...proposal } = action;
  let draft = episodeScriptDraft(store, action);
  const check = async <T>(agent: string, prompt: string, validate: (answer: unknown) => T): Promise<T> => {
    let correction = "";
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      if (!ask) throw new Error("The writing harness is unavailable.");
      const answer = await ask({agent, model, timeoutMs: 12 * 60_000, prompt:prompt + correction, images:[]}, signal, async () => {});
      signal.throwIfAborted();
      try { return validate(answer); }
      catch (error) {
        if (attempt > 0) throw error;
        correction = "\nThe completed answer failed validation. " + (error instanceof Error ? error.message : String(error)).slice(0,1000) + " Return a corrected complete answer using the original row numbers. Previous answer: " + JSON.stringify(answer).slice(0,32000);
      }
    }
  };
  try {
    for (let pass = 0; ; pass++) {
      const {prompt: context} = await soundDesignBrief(store, action.productionId, draft);
      const count = (kind: "dialogue" | "narration") => draft.blocks.reduce((total,b) => total + (b.kind === kind ? countWords(b.words) : 0),0);
      const narration = count("narration");
      const direction = [
        "AUTHOR'S LISTENING BRIEF: " + JSON.stringify(listeningBrief ?? ""),
        "Spoken words in this draft: narrator " + narration + ", cast " + count("dialogue") + "." +
          (maxNarrationWords === undefined ? "" : " Agreed maximum narrator words: " + maxNarrationWords + "."),
      ].join("\n");
      const reviewPass = pass === 0 ? "First read." : "Verification of a repaired edition. Read the whole current score. Hold only for remaining concrete audible, factual, staging or brief violations. Let settled creative choices stand.";
      const issues = await check("drama-sound-designer", [listeningPrompt(draft), reviewPass, direction, context].join("\n\n"), answer => checkListeningReview(draft,answer));
      if (maxNarrationWords !== undefined && narration > maxNarrationWords) {
        issues.unshift("The narrator has " + narration + " spoken words. The agreed maximum is " + maxNarrationWords + ". Rework narration throughout the chapter. Leave only what the listener needs and let the cast or a timed action carry the rest.");
      }
      if (!issues.length) return {...proposal, blocks:draft.blocks};
      if (pass >= 3) throw new Error("Unresolved after three repairs: " + issues.slice(0,4).join(" "));
      const protectedRecordings = new Set(draft.blocks.flatMap(b => "soundArtifact" in b && b.soundArtifact ? [b.id] : []));
      draft = await check("story-writer", [listeningRepair, direction, "FINDINGS: " + JSON.stringify(issues), context].join("\n\n"), answer => {
        const { edits, speech, notes } = z.object({edits:response.shape.edits, speech:z.array(z.unknown()), notes:z.array(z.unknown())}).strict().parse(answer);
        const spotted = applySoundEdits(draft,{edits},protectedRecordings);
        const revised = applyPerformanceEdits(draft,spotted,{speech,notes});
        if (JSON.stringify(revised.blocks) === JSON.stringify(draft.blocks)) throw new Error("Address the findings with a change to the draft.");
        return revised;
      });
    }
  } catch (error) {
    signal.throwIfAborted();
    throw new ConversationActionPreparationError("Episode listening review incomplete. " + (error instanceof Error ? error.message : String(error)));
  }
}
