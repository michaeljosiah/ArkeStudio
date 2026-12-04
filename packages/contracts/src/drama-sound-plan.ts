import type { EpisodeScriptBlock, ScriptCue } from "./audio-drama.js";

type Anchor = { after: string | null; before: string | null };
export interface DramaSoundPlacement extends Anchor {
  id: string; kind: ScriptCue["kind"] | "silence"; heard: string; route: "scene" | "mix";
  until?: string; seconds?: number; purpose?: string; artifact?: string;
  motif?: string; entryWords?: string; perspective?: string; exit?: string; listenFor?: string;
}
export interface DramaSceneSoundPlan {
  heading: string; place: string; takes: DramaSoundTake[]; cues: DramaSoundPlacement[]; mixCueIds: string[];
}
export interface DramaSoundTake {
  voices: string[]; blockIds: string[]; prompt: string;
  overlapsPreviousTake?: boolean;
}
interface PerformanceRow { id: string; role?: string; words: string; direction?: string; cut?: boolean; overlapsPrevious?: boolean }
function performanceLine(row: PerformanceRow) {
  if (!row.role) return "[" + row.words + "]";
  const directions = [row.direction, row.overlapsPrevious ? "Break in over the preceding voice" : "", row.cut ? "The next voice cuts you off" : ""].filter(Boolean);
  return row.role + (directions.length ? " [" + directions.join(". ") + "]" : "") + " “" + row.words + "”";
}
const takePrompt = (rows: PerformanceRow[], voices: string[]) => [
  "Radio drama. Match each voice reference. Perform quoted words once, in order. Brackets are silent directions. Only the indicated sound effects.",
  voices.map((v,i) => v + " = @Audio " + (i + 1)).join(", "),
  ...rows.map(performanceLine),
].join("\n");

function seedTakes(rows: PerformanceRow[], cues: DramaSoundPlacement[]): DramaSoundTake[] {
  const takes: DramaSoundTake[] = [];
  const groups: PerformanceRow[][] = [];
  let current: PerformanceRow[] = [], voices: string[] = [];
  const flush = () => {
    if (current.length) {
      groups.push(current);
      takes.push({ voices, blockIds: [...new Set(current.map(r => r.id))], prompt: takePrompt(current, voices),
        ...(current[0]?.overlapsPrevious && takes.length ? { overlapsPreviousTake: true } : {}) });
    }
    current = []; voices = [];
  };
  const add = (row: PerformanceRow) => {
    let next = row.role && !voices.includes(row.role) ? [...voices, row.role] : voices;
    if (current.length && (next.length > 6 || takePrompt([...current, row], next).length > 2048)) {
      flush(); next = row.role ? [row.role] : [];
    }
    if (takePrompt([row], next).length <= 2048) { current.push(row); voices = next; return; }
    // A single spoken block can exceed the provider limit. Preserve its words and identity across takes.
    const room = 2048 - takePrompt([{ ...row, words: "" }], next).length;
    const prefix = row.words.slice(0, room);
    const end = Math.max(prefix.lastIndexOf(" "), prefix.lastIndexOf("\n"));
    const cut = end > 0 ? end : room;
    add({ ...row, cut: false, words: row.words.slice(0, cut) }); flush();
    add({ ...row, overlapsPrevious: false, words: row.words.slice(cut).trimStart() });
  };
  for (const row of rows) add(row);
  flush();
  // A fresh ensemble take has no musical memory. If a cue straddles a split, use one mix
  // track for its entire duration. A kept recording always has an exact playback route.
  for (const cue of cues.filter(c => c.kind === "music" && c.route === "scene")) {
    const hits = takes.map((t, i) => ({ t, i })).filter(({ t }) => t.blockIds.some(id => id === cue.before || id === cue.until));
    const hit = hits.length === 1 ? hits[0] : undefined;
    if (hit && !cue.artifact && cue.before && cue.until && cue.before !== cue.until &&
        hit.t.blockIds.includes(cue.before) && hit.t.blockIds.includes(cue.until)) {
      const scored = groups[hit.i]!.flatMap(row => {
        if (row.id === cue.before && row.role) return [{ id: cue.id, words: "Instrumental underscore below speech" +
          (cue.entryWords ? " entering on '" + cue.entryWords + "'" : "") + ": " + cue.heard + " " + (cue.exit ?? "") }, row];
        if (row.id === cue.until && row.role) return [{ id: cue.id, words: "The preceding musical cue has ended before this line." }, row];
        return [row];
      });
      const prompt = takePrompt(scored, hit.t.voices);
      if (prompt.length <= 2048) {
        groups[hit.i] = scored; hit.t.prompt = prompt;
        continue;
      }
    }
    cue.route = "mix";
  }
  return takes;
}
const spoken = (b: EpisodeScriptBlock) => b.kind === "dialogue" || b.kind === "narration";

/** The prompt and the separate mix cues are compiled from the same ordered script. Legacy cues
 * still use the Studio's separate sound track. Anchors refer to spoken blocks in this scene only. */
export function dramaSoundPlan(blocks: readonly EpisodeScriptBlock[]): DramaSceneSoundPlan[] {
  const scenes: DramaSceneSoundPlan[] = [];
  let scene: DramaSceneSoundPlan | undefined;
  let performance: PerformanceRow[] = [];
  let after: string | null = null;
  let waiting: DramaSoundPlacement[] = [];
  const finish = () => {
    if (!scene) return;
    scene.takes = seedTakes(performance, scene.cues);
    scene.mixCueIds = scene.cues.filter(c => c.route === "mix").map(c => c.id);
  };
  for (const b of blocks) {
    if (b.kind === "heading" || !scene) {
      finish();
      performance = [];
      scene = { heading: b.id, place: b.kind === "heading" ? b.place : "", takes: [], cues: [], mixCueIds: [] };
      scenes.push(scene); after = null; waiting = [];
    }
    if (spoken(b)) {
      for (const cue of waiting) cue.before = b.id;
      waiting = []; after = b.id;
      const label = b.kind === "dialogue" ? b.speaker : "Narrator";
      performance.push({ id: b.id, role: label, direction: b.direction, words: b.words,
        ...(b.kind === "dialogue" ? { cut: b.cut, overlapsPrevious: b.overlapsPrevious } : {}) });
    } else if (b.kind === "sound" || b.kind === "ambience" || b.kind === "music" || b.kind === "silence") {
      const cue: DramaSoundPlacement = b.kind === "silence"
        ? { id: b.id, kind: b.kind, route: "mix", heard: b.note ?? "Silence", seconds: b.seconds, after, before: null }
        : { id: b.id, kind: b.kind, heard: b.heard, route: "mix", ...b.design,
          ...(b.until ? { until: b.until } : {}), ...(b.purpose ? { purpose: b.purpose } : {}),
          ...(b.soundArtifact ? { artifact: b.soundArtifact } : {}), after, before: null };
      if (cue.route === "scene" && cue.kind !== "music") performance.push({ id: b.id, words: "Sound once: " + cue.heard + " " + cue.perspective + " " + cue.exit });
      scene.cues.push(cue); waiting.push(cue);
    }
  }
  finish();
  return scenes;
}
