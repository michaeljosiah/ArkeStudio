import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  DramaCueDesignSchema, EpisodeScriptSchema, ScriptCueSchema, ScriptSilenceSchema, dramaSoundPlan, ulid,
  type EpisodeScript, type EpisodeScriptBlock, type ModelWorldChatAction,
} from "@arke-studio/contracts";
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
    if (replacing && (!isCue(anchor) || kept.has(anchor.id) || swapped.has(at))) throw new Error("Only an unkept sound cue can be replaced once.");
    if (replacing) swapped.add(at);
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
      block = { ...sound, id, ...(end ? { until: end.id } : {}), ...(paragraphs ? { paragraphs } : {}) };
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
  const kept = new Set(prod.episodeScripts?.find(s => s.script.episode === script.episode)?.script.blocks.map(b => b.id));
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
  const prompt = [skill.body,
    'Return one JSON object {"edits":[{"at":1,"operation":"after","cue":{"kind":"sound","heard":"...","purpose":"...","design":{"route":"mix","perspective":"...","exit":"...","listenFor":"..."}}}]}.',
    'at is the 1-based row in this exact draft. Operations: before, after, replace, remove. Replace or remove only an existing unkept sound, ambience, music or silence. Omit cue on remove. Use a number stopBefore on a bed if it stops before scene end. For a gap use {"kind":"silence","seconds":1.2,"note":"..."}. For a recurring source use design.motif as a short lowercase hyphenated identifier. Return each placement once. Preserve kept cues and existing author decisions. If nothing needs changing return {"edits":[]}.',
    "SOURCE CHAPTERS (complete): " + JSON.stringify([...sources.entries()]),
    "EARLIER SOUND AND REVEAL LIMITS: " + JSON.stringify({ continuity, keptFromListener: prod.audioDrama.plan.keptFromListener }),
    "EPISODE DRAFT: [\n" + script.blocks.map((b,i) => JSON.stringify({ row: i + 1, kept: kept.has(b.id), ...b })).join(",\n") + "\n]",
  ].join("\n\n");
  return { prompt, kept };
}

/** Called on a new spoken draft before the usual proposal. A specialist can change only sound rows. */
export async function designDramaDraft(store: WorldStore, action: EpisodeAction, ask: ImageJsonRunner | null, signal: AbortSignal): Promise<EpisodeAction> {
  const existing = store.getBundle().productions.find(p => p.meta.id === action.productionId)?.episodeScripts?.find(e => e.script.episode === action.episode);
  const previous = new Map(existing?.script.blocks.map(b => [b.id, b]));
  const changed = action.blocks.some(b => {
    if (b.kind !== "dialogue" && b.kind !== "narration") return false;
    const old = b.id ? previous.get(b.id) : undefined;
    return !old || old.kind !== b.kind || !("words" in old) || old.words !== b.words;
  });
  if (!changed) return action;
  const draft = episodeScriptDraft(store, action);
  try {
    if (!ask) throw new Error("The writing harness is unavailable.");
    const { prompt, kept } = await soundDesignBrief(store, action.productionId, draft);
    signal.throwIfAborted();
    const run = async (brief: string) => {
      const answer = await ask({agent: "drama-sound-designer", prompt: brief, images: []}, signal, async () => {});
      signal.throwIfAborted();
      return answer;
    };
    const answer = await run(prompt);
    try {
      return { ...action, blocks: applySoundEdits(draft, answer, kept).blocks };
    } catch (invalid) {
      const reason = invalid instanceof Error ? invalid.message.slice(0, 500) : "Invalid cue edits.";
      const retry = await run(prompt + "\n\nYour placements failed validation. " + reason + " Return the complete corrected edit list. Previous answer: " + JSON.stringify(answer).slice(0, 16000));
      return { ...action, blocks: applySoundEdits(draft, retry, kept).blocks };
    }
  } catch (error) {
    signal.throwIfAborted();
    // Keep the writer's draft reviewable even if an independent, potentially paid read failed.
    return { ...action, blocks: [...action.blocks, { kind: "note", text: "Sound design pending. " + (error instanceof Error ? error.message.slice(0, 240) : "The sound designer could not complete this pass.") }] };
  }
}
