import { z } from "zod";
import {
  ScriptDialogueSchema, ScriptNarrationSchema, ScriptNoteSchema, EpisodeScriptSchema, ulid,
  type EpisodeScript, type EpisodeScriptBlock,
} from "@arke-studio/contracts";

const row = z.number().int().positive();
const detail = z.string().trim().min(1).max(800);
const assessment = z.object({
  scenes: z.array(z.object({
    at: row, perspective: detail, movement: detail, voices: detail,
    thresholds: z.array(z.object({ at: row, continues: z.array(row) }).strict()),
    fixes: z.array(z.object({ at: row, reason: detail }).strict()),
  }).strict()),
}).strict();

/** Each heading owns its following rows. A script with no opening heading still has a first scene. */
function scenesOf(script: EpisodeScript) {
  const starts = script.blocks.flatMap((b,i) => i === 0 || b.kind === "heading" ? [i + 1] : []);
  return starts.map((start,i) => ({ start, end: starts[i + 1] ?? script.blocks.length + 1 }));
}

export function checkListeningReview(script: EpisodeScript, result: unknown): string[] {
  const { scenes } = assessment.parse(result);
  const bounds = scenesOf(script);
  if (scenes.length !== bounds.length) throw new Error("Review every scene in script order, once each.");
  const positions = new Map(script.blocks.map((b,i) => [b.id,i+1]));
  const beds = bounds.flatMap(({start,end}) => script.blocks.slice(start - 1,end - 1).flatMap((block,offset) =>
    block.kind === "ambience" ? [{at:start + offset, end:block.until ? positions.get(block.until)! : end, sceneEnd:end}] : []));
  const fixes: string[] = [];
  for (const bed of beds) {
    if (bed.end > bed.sceneEnd) fixes.push("Row " + bed.at + ": end the ambience inside this scene or at the next heading; re-establish its perspective on the other side if needed.");
  }
  const firstCut = new Set<number>();
  for (const [i,scene] of scenes.entries()) {
    const { start, end } = bounds[i]!;
    if (scene.at !== start) throw new Error("Expected scene at row " + start + ".");
    const inScene = (n: number) => n >= start && n < end;
    const seen = new Set<number>();
    for (const boundary of [...scene.thresholds].sort((a,b) => a.at - b.at)) {
      if (!inScene(boundary.at) || seen.has(boundary.at)) throw new Error("A threshold must name a distinct row in its scene.");
      seen.add(boundary.at);
      const crossing = beds.filter(b => b.at < boundary.at && b.end > boundary.at);
      // A reviewer may name the bed heard immediately up to the threshold. Its exclusive
      // endpoint already stops playback there, so it cannot exempt any actual crossing.
      const available = beds.filter(b => b.at <= boundary.at && b.end >= boundary.at).map(b => b.at);
      if (boundary.continues.some(n => !available.includes(n))) {
        throw new Error("Threshold " + boundary.at + ": only an active ambience row can continue. Available rows: " + available.join(", ") + ".");
      }
      for (const bed of crossing) {
        if (firstCut.has(bed.at) || boundary.continues.includes(bed.at)) continue;
        firstCut.add(bed.at);
        fixes.push("Row " + bed.at + ": stop the bed before the perspective changes at row " + boundary.at + ".");
      }
    }
    for (const fix of scene.fixes) {
      if (!inScene(fix.at)) throw new Error("A reported problem must name a row in its scene.");
      fixes.push("Row " + fix.at + ": " + fix.reason);
    }
  }
  return fixes;
}

export function listeningPrompt(script: EpisodeScript) {
  return [
    "Read this exact draft as a first-time listener. Report each scene in order, starting at rows " + scenesOf(script).map(s => s.start).join(", ") + ".",
    'Return only {"scenes":[{"at":1,"perspective":"Where the ear is and what belongs near or far","movement":"Which actions have audible space and where movement stops","voices":"Which character carries the beat, or why narration or silence earns it","thresholds":[{"at":4,"continues":[]}],"fixes":[{"at":3,"reason":"Specific change needed"}]}]}.',
    "List thresholds in chronological order at the first row where the listener’s acoustic space changes. A speaker taking a step in the same room is movement, usually not a change of acoustic space. In continues list only existing ambience row NUMBERS intentionally still heard from the new position at the same perspective and level. Opening a window or door does not move the listener outside. A different level or distance needs a new cue. A quiet exchange should remain intelligible on a single speaker.",
    "Flag only a material listener problem at its most useful row. A nicer alternative reading, optional Foley or a different taste in pacing is not a defect. Check that unspoken directions name events or spoken words rather than temporary row numbers. Check conflicting notes as well as the cues. Ask the writer to dramatise explanatory narration where a person present has something natural to do or say. Keep interior thoughts, invisible facts or geography when a listener needs them. Protect stillness, purposeful scores and human moments. Empty fixes and thresholds are valid where justified. Do not manufacture a sound or new dialogue to fill a quota.",
  ].join("\n");
}

const spoken = z.discriminatedUnion("kind", [
  ScriptDialogueSchema.pick({ kind:true, speaker:true, words:true, direction:true }),
  ScriptNarrationSchema.pick({ kind:true, words:true, direction:true }),
]);
const rewrites = z.object({
  speech: z.array(z.object({ at:row, beats:z.array(spoken).max(8) }).strict()),
  notes: z.array(z.object({ at:row, text:ScriptNoteSchema.shape.text.nullable() }).strict()),
}).strict();

/** Cue and writing edits address the same read; a changed line keeps its anchor and evidence. */
export function applyPerformanceEdits(original: EpisodeScript, spotted: EpisodeScript, result: unknown): EpisodeScript {
  const changes = rewrites.parse(result);
  const replace = new Map<string,EpisodeScriptBlock[]>();
  const scenes = scenesOf(original);
  for (const change of changes.speech) {
    const old = original.blocks[change.at-1];
    if (!old || !("words" in old) || replace.has(old.id)) throw new Error("Rewrite each spoken row at most once.");
    if (!change.beats.length && old.kind !== "narration") throw new Error("Only redundant narration can be removed without a replacement performance.");
    const scene = scenes.find(s => change.at >= s.start && change.at < s.end)!;
    const actors = new Set(original.blocks.slice(scene.start-1,scene.end-1).flatMap(b => b.kind === "dialogue" ? [b.speaker] : []));
    const blocks = change.beats.map((beat,i) => {
      if (beat.kind === "dialogue" && !actors.has(beat.speaker)) throw new Error("Use a speaker already present in that scene.");
      if (old.kind === "dialogue" && (old.overlapsPrevious || old.cut) && (beat.kind !== "dialogue" || beat.speaker !== old.speaker || change.beats.length !== 1)) throw new Error("Preserve the scripted interruption.");
      const stable = old.kind === "dialogue" && beat.kind === "dialogue" && beat.speaker === old.speaker
        ? {channel:old.channel, ...(i === 0 ? {cut:old.cut, overlapsPrevious:old.overlapsPrevious} : {})} : {};
      return {...stable, ...beat, id:i === 0 ? old.id : ulid(), paragraphs:old.paragraphs};
    });
    replace.set(old.id,blocks);
  }
  for (const change of changes.notes) {
    const old = original.blocks[change.at-1];
    if (old?.kind !== "note" || replace.has(old.id)) throw new Error("Only an existing production note may be revised once.");
    replace.set(old.id,change.text === null ? [] : [{...old,text:change.text}]);
  }
  return EpisodeScriptSchema.parse({...spotted,blocks:spotted.blocks.flatMap(b => replace.get(b.id) ?? [b])});
}

export const listeningRepair = [
  "You are the episode writer working with the sound designer. Repair the specific findings on this complete draft. All row numbers are temporary addresses in this draft. Use them ONLY in JSON at and stopBefore fields. In any direction, purpose, note or listening check name the actual event or quote the words. “As the beam settles” survives an edit; “after 102” does not. Keep the plot, cast, source pins, reveal order, production score identity and other choices intact. Return one JSON object with edits, speech and notes arrays; use [] where nothing needs changing.",
  'For speech use {"at":12,"beats":[{"kind":"dialogue","speaker":"exact role slug already in scene","words":"...","direction":"playable intention"}]}. A beat can instead be {"kind":"narration","words":"..."}. Replace an existing spoken row. Use an empty beats array to remove narration already carried by a performance or sound. If a bed ended on that narration, retime it to the surviving action. Let the actors want, ask, listen, misunderstand or respond. Give Foley a gap. Avoid characters announcing things both can already hear.',
  'For an outdated production note use {"at":14,"text":"corrected direction"} or null text to remove it. Reconcile any neighbouring notes with the new cue.',
  'For edits use {"at":9,"operation":"replace","cue":{"kind":"ambience","heard":"...","purpose":"...","stopBefore":15,"design":{"route":"mix","perspective":"...","exit":"physical event","listenFor":"..."}}}. at names the existing cue for replace or remove, or any valid anchor for before or after. Omit cue on remove. Use kind sound for a single action, with route scene or mix and NO stopBefore. Gaps use {"kind":"silence","seconds":1.2,"note":"..."}. Beds (ambience or music) use route mix. Omit stopBefore to mean end of this scene. For a precise earlier cutoff give a later row in the same scene. When retiming a placed recording, copy its existing kind and heard text verbatim. Write concise natural language in each design field, under 160 characters.',
  "Keep the audience at the listener's actual position, especially after doors open. Exits quiet the room. Choose one telling action in a gap and let it finish. Give a remote bed an audible distance; foreground effects get their moment between voices. No level target can substitute for that story decision.",
].join("\n");
