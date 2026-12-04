import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  DramaCueDesignSchema, EpisodeScriptSchema, ScriptCueSchema, ScriptSilenceSchema, dramaSoundPlan, ulid,
  unusableSound, type EpisodeScript, type EpisodeScriptBlock, type ModelWorldChatAction,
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
  design: DramaCueDesignSchema.omit({entryWords: true}), stopBefore: position.optional(), reuseRecording: z.string().min(1).max(200).optional(),
  entryWords: z.string().trim().min(1).max(160).optional(), exitWords: z.string().trim().min(1).max(160).optional(),
}).strict();
const silence = ScriptSilenceSchema.pick({ kind: true, seconds: true, note: true });
const edit = z.object({ at: position, operation: z.enum(["after", "before", "replace", "remove"]), cue: z.union([effect, silence]).optional() }).strict();
const scoreLabel = "Production score brief · ";
const briefOf = (s: EpisodeScript) => s.blocks.find((b): b is Extract<EpisodeScriptBlock, { kind: "note" }> =>
  b.kind === "note" && b.text.startsWith(scoreLabel));
const response = z.object({ edits: z.array(edit).max(160), scoreBrief: z.string().trim().min(1).max(1400).optional() }).strict();
type EpisodeAction = Extract<ModelWorldChatAction, { kind: "production-episode-script" }>;
const isCue = (b: EpisodeScriptBlock) => b.kind === "sound" || b.kind === "ambience" || b.kind === "music" || b.kind === "silence";

export function applySoundEdits(script: EpisodeScript, result: unknown, kept: ReadonlySet<string>,
  score?: { brief?: string; recordings: ReadonlyMap<string, string>; ownerNote?: Extract<EpisodeScriptBlock, { kind: "note" }> }): EpisodeScript {
  const { edits, scoreBrief } = response.parse(result);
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
      const { stopBefore, reuseRecording, entryWords, exitWords, ...sound } = cue;
      if (reuseRecording && (sound.kind !== "music" || sound.design.route !== "mix" || !sound.design.motif ||
          score?.recordings.get(reuseRecording) !== sound.design.motif)) throw new Error("Reuse a listed recording of the same musical motif on the mix track.");
      if (sound.kind === "music" && (!sound.design.motif || !sound.purpose || !stopBefore)) throw new Error("Give a music cue its motif, dramatic purpose and stopBefore row.");
      if (/^(?:end|ends|stop|stops|cut|fade|n\/?a)[.!]?$/i.test(sound.design.exit)) throw new Error("Row " + at + ": describe the event that ends this sound so it can be placed against the action.");
      const end = stopBefore === undefined ? undefined : script.blocks[stopBefore - 1];
      if (stopBefore !== undefined && (!end || stopBefore <= at || (sound.kind !== "ambience" && sound.kind !== "music"))) throw new Error("A bed must end at a later block.");
      if (sound.kind === "music") {
        const span = script.blocks.slice(at - 1, stopBefore! - 1);
        const entrance = operation === "replace" && anchor.kind === "music" ? span.find(b => "words" in b) : anchor;
        if (operation === "after" || !entryWords || !exitWords || !entrance || !("words" in entrance) ||
            !entrance.words.includes(entryWords) || !end || !("words" in end) || !end.words.includes(exitWords) ||
            span.some(b => b.kind === "heading")) throw new Error("Place music before its spoken entrance. Copy entryWords and exitWords exactly from the entrance and stopBefore rows in the same scene.");
      }
      const paragraphs = "paragraphs" in anchor ? anchor.paragraphs : undefined;
      block = { ...sound, id, design: { ...sound.design, ...(sound.kind === "music" && entryWords ? {entryWords} : {}) },
        ...(reuseRecording ? { soundArtifact: reuseRecording } : {}), ...(end ? { until: end.id } : {}), ...(paragraphs ? { paragraphs } : {}) };
    }
    const group = operation === "after" ? after : before;
    group.set(at, [...(group.get(at) ?? []), block]);
  }
  const blocks = script.blocks.flatMap((b, index) => [...(before.get(index + 1) ?? []), ...(swapped.has(index + 1) ? [] : [b]), ...(after.get(index + 1) ?? [])]);
  if (score && !blocks.some(b => b.kind === "note" && b.text.startsWith(scoreLabel))) {
    if (score.ownerNote) blocks.push(score.ownerNote);
    else if (!score.brief && scoreBrief) blocks.push({ kind: "note", id: ulid(), text: scoreLabel + scoreBrief });
    else if (!score.brief && edits.some(e => e.cue?.kind === "music")) throw new Error("Return the production scoreBrief before introducing its first music cue.");
  }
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
  const episodes = (prod.episodeScripts ?? []).map(s => s.script).sort((a,b) => a.episode - b.episode);
  const owner = episodes.find(s => briefOf(s));
  const ownerNote = owner?.episode === script.episode ? briefOf(owner) : undefined;
  const brief = owner && owner.episode !== script.episode ? briefOf(owner)?.text : (briefOf(script) ?? ownerNote)?.text;
  const recordings = new Map<string, string>();
  // A production can keep its reference in the library before any episode uses it as a bed.
  for (const match of (brief ?? "").matchAll(/\[([a-z][a-z0-9-]*)\]\(artifact:([A-Za-z0-9_-]+)\)/g)) {
    const asset = bundle.artifacts.find(a => a.id === match[2] && a.kind === "audio" && a.retiredAt === undefined &&
      (a.production === undefined || a.production === productionId));
    if (asset) recordings.set(asset.id, match[1]!);
  }
  for (const episode of episodes) for (const b of episode.blocks) {
    if (b.kind === "music" && b.soundArtifact && b.design?.motif && !unusableSound([b], bundle.artifacts, productionId)) recordings.set(b.soundArtifact, b.design.motif);
  }
  const sourceStory = bundle.productions.find(p => p.meta.id === prod.audioDrama?.source?.productionId);
  const continuity = episodes.filter(s => s.episode < script.episode).map(old => ({
    episode: old.episode, scenes: dramaSoundPlan(old.blocks).map(s => ({ place: s.place, cues: s.cues.map(c => ({ heard: c.heard, motif: c.motif, perspective: c.perspective })) })),
    notes: old.blocks.flatMap(b => b.kind === "note" ? [b.text] : []),
  }));
  const skill = await loadCraftSkill("drama-sound-design");
  if (!skill) throw new Error("The sound design skill is unavailable.");
  const prompt = [skill.body,
    'Return one JSON object {"edits":[{"at":1,"operation":"after","cue":{"kind":"sound","heard":"...","purpose":"...","design":{"route":"mix","perspective":"...","exit":"...","listenFor":"..."}}}]}.',
    'at is the 1-based row in this exact draft. Operations: before, after, replace, remove. Replace or remove only an existing unkept sound, ambience, music or silence. Omit cue on remove. Use a number stopBefore on a bed if it stops before scene end. For a gap use {"kind":"silence","seconds":1.2,"note":"..."}. For a recurring source use design.motif as a short lowercase hyphenated identifier. Return each placement once. Preserve kept cues and existing author decisions. If nothing needs changing return {"edits":[]}.',
    "PRODUCTION SCORE: " + JSON.stringify({ title: prod.meta.title, overview: sourceStory?.story ?? prod.story, brief, recordings: Object.fromEntries(recordings) }),
    brief ? "Follow the kept production score brief." : "Also return scoreBrief (up to 1400 characters): the production palette, recognisable motif, what it means, variations for warmth or tension, and where silence matters. This becomes one editable production note when the script is kept.",
    "For music use before on its entrance row, with entryWords and exitWords copied exactly from the spoken entrance and stopBefore rows in the same scene. Give a purpose, design.motif, and a listening check. Choose route scene for a variation within one take, or mix for exact reuse and timed cutoffs. To repeat a kept recording, set reuseRecording to its listed artifact ID and use the matching motif.",
    "SOURCE CHAPTERS (complete): " + JSON.stringify([...sources.entries()]),
    "EARLIER SOUND AND REVEAL LIMITS: " + JSON.stringify({ continuity, keptFromListener: prod.audioDrama.plan.keptFromListener }),
    "EPISODE DRAFT: [\n" + script.blocks.map((b,i) => JSON.stringify({ row: i + 1, kept: kept.has(b.id), ...b })).join(",\n") + "\n]",
  ].join("\n\n");
  return { prompt, kept, score: { brief, recordings, ownerNote } };
}

/** Called on a new spoken draft before the usual proposal. A specialist can change only sound rows. */
export async function designDramaDraft(store: WorldStore, action: EpisodeAction, ask: ImageJsonRunner | null, signal: AbortSignal): Promise<EpisodeAction> {
  const { scoreReview, ...proposal } = action;
  const existing = store.getBundle().productions.find(p => p.meta.id === action.productionId)?.episodeScripts?.find(e => e.script.episode === action.episode);
  const previous = new Map(existing?.script.blocks.map(b => [b.id, b]));
  const changed = action.blocks.some(b => {
    if (b.kind !== "dialogue" && b.kind !== "narration") return false;
    const old = b.id ? previous.get(b.id) : undefined;
    return !old || old.kind !== b.kind || !("words" in old) || old.words !== b.words;
  });
  if (!changed && !scoreReview) return proposal;
  const draft = episodeScriptDraft(store, action);
  try {
    if (!ask) throw new Error("The writing harness is unavailable.");
    const { prompt, kept, score } = await soundDesignBrief(store, action.productionId, draft);
    signal.throwIfAborted();
    const run = async (brief: string) => {
      const answer = await ask({agent: "drama-sound-designer", prompt: brief, images: []}, signal, async () => {});
      signal.throwIfAborted();
      return answer;
    };
    const answer = await run(prompt);
    try {
      return { ...proposal, blocks: applySoundEdits(draft, answer, kept, score).blocks };
    } catch (invalid) {
      const reason = invalid instanceof Error ? invalid.message.slice(0, 500) : "Invalid cue edits.";
      const retry = await run(prompt + "\n\nYour placements failed validation. " + reason + " Return the complete corrected edit list. Previous answer: " + JSON.stringify(answer).slice(0, 16000));
      return { ...proposal, blocks: applySoundEdits(draft, retry, kept, score).blocks };
    }
  } catch (error) {
    signal.throwIfAborted();
    // Keep the writer's draft reviewable even if an independent, potentially paid read failed.
    return { ...proposal, blocks: [...action.blocks, { kind: "note", text: "Sound design pending. " + (error instanceof Error ? error.message.slice(0, 240) : "The sound designer could not complete this pass.") }] };
  }
}
