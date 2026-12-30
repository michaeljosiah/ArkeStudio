import type { ProductionBundle } from "./client-state.js";
import { performanceWords } from "./performance-words.js";
import { matchedHeard, spokenWords } from "./spoken-words.js";
import { currentTakeChecks } from "./take-checks.js";
import type { TakeDialogueCue, TakeRequest } from "./take-request.js";
import type { Take } from "./take.js";

export interface ReturnWord {
  text: string;
  frame: number;
  endFrame: number;
  probability: number;
}

export interface ReturnDialogue {
  cues: Array<TakeDialogueCue & { firstWordFrame?: number; lastWordEnd?: number;
    master?: { firstWordFrame: number; lastWordEnd: number; wordStarts?: number[] } }>;
  heard: ReturnWord[];
  differences: Array<{ frame: number; text: string; kind: "missing" | "extra" }>;
  unavailable?: string;
}

/** R-31, R-65. Match once over the edit, since a line can run over a cut.
 * A guide start can include silence. First word offsets are evidence only,
 * never a slip instruction or verification of the speaker. */
export function compareReturnWords(cues: readonly TakeDialogueCue[], heard: ReturnWord[]): ReturnDialogue {
  const result: ReturnDialogue = { cues: cues.map(cue => ({ ...cue })), heard, differences: [] };
  if (cues.some(cue => !cue.wholeReading)) return { ...result, unavailable: "A guide contains only part of a line." };
  if (cues.some((cue, i) => cue.endFrame <= cue.startFrame || (i && cue.startFrame < cues[i - 1]!.endFrame))) {
    return { ...result, unavailable: "The dialogue intervals overlap or have no whole frames." };
  }
  const expected = cues.flatMap((cue, i) => spokenWords(cue.text).map((text, j) => ({ text, i, first: j === 0 })));
  const observed = heard.flatMap(word => spokenWords(word.text).map(text => ({ text, word })));
  // Keep the alignment matrix bounded even for imported records.
  if (expected.length > 1024 || observed.length > 1024 || cues.some(cue => !spokenWords(cue.text).length)) {
    return { ...result, unavailable: "The transcript cannot be aligned to this script." };
  }
  const matches = matchedHeard(expected.map(item => item.text), observed.map(item => item.text));
  const used = new Set(matches.map(item => item.heard));
  const found = new Set(matches.map(item => item.line));
  expected.forEach(({ text, i }, index) => {
    if (!found.has(index)) result.differences.push({ kind: "missing", text, frame: cues[i]!.startFrame });
  });
  observed.forEach(({ text, word }, index) => {
    if (!used.has(index)) result.differences.push({ kind: "extra", text, frame: word.frame });
  });
  // A partial or repeated phrase can align to more than one occurrence.
  if (!result.differences.length) {
    for (const match of matches) {
      const token = expected[match.line]!;
      const cue = result.cues[token.i]!;
      const { frame, endFrame } = observed[match.heard]!.word;
      if (token.first) cue.firstWordFrame = frame;
      cue.lastWordEnd = Math.max(cue.lastWordEnd ?? 0, endFrame);
    }
  }
  return result;
}

/** R-31. Compare pace after aligning the first words. A uniform slip
 * needs one timing correction, not a warning on every word. */
export function returnCadence(dialogue: ReturnDialogue) {
  const changes = new Map<number, { durationDelta: number; word?: { text: string; frame: number; delta: number } }>();
  const { cues, heard } = dialogue;
  if (dialogue.unavailable || dialogue.differences.length || heard.some(word => word.probability < .5)) return changes;
  // Don't assign a shared timestamp to several words of a compound.
  const separate = heard.every(word => spokenWords(word.text).length === 1);
  let cursor = 0;
  for (const [index, cue] of cues.entries()) {
    const count = spokenWords(cue.text).length;
    const start = cursor;
    cursor += count;
    const { firstWordFrame, lastWordEnd, master } = cue;
    if (!cue.wholeReading || !master || firstWordFrame === undefined || lastWordEnd === undefined) continue;
    const shift = firstWordFrame - master.firstWordFrame;
    const durationDelta = lastWordEnd - master.lastWordEnd - shift;
    let word;
    if (separate && cursor <= heard.length && master.wordStarts?.length === count) {
      for (const [i, at] of master.wordStarts.entries()) {
        const item = heard[start + i]!;
        const delta = item.frame - at - shift;
        if (Math.abs(delta) > Math.abs(word?.delta ?? 0)) word = { text: item.text, frame: item.frame, delta };
      }
    }
    if (durationDelta || word) changes.set(index, { durationDelta, word });
  }
  return changes;
}

/** Resolve only the checks of this pass's current, adjoining segments.
 * A recognizer's zero is the start of the measured interval, not the file. */
export function returnDialogue(production: ProductionBundle, source: Take, request: TakeRequest,
  slots: readonly { segmentId: string | undefined; shotId: string }[]): ReturnDialogue {
  const cues = request.dialogueCues ?? [];
  const heard: ReturnWord[] = [];
  const unknown = (unavailable: string): ReturnDialogue => ({ cues, heard, differences: [], unavailable });
  if (request.inputAudios.length && !cues.length) return unknown("This Take Score has no saved dialogue cues.");
  const fps = request.frameRate;
  let cursor = 0;
  for (const slot of slots) {
    const take = slots.length === 1 ? source : production.takes.find(item => item.id === slot.segmentId);
    if (!take || take.provider !== "topview" || take.jobId !== source.jobId ||
      take.coversShots.length !== 1 || take.coversShots[0] !== slot.shotId) {
      return unknown("Resolve the shot segments before comparing dialogue.");
    }
    const record = currentTakeChecks(production, take);
    const evidence = record?.returnSpeech;
    if (!record || record.takeId !== take.id || record.shotId !== slot.shotId || !evidence) {
      return unknown("Timed local speech checks are incomplete.");
    }
    const { startSec, endSec, words } = evidence;
    if (Math.abs(startSec - cursor) > 1e-6 || Math.abs(startSec - (take.segment?.inSec ?? 0)) > 1e-6 ||
      (take.segment && Math.abs(endSec - take.segment.outSec) > .025)) {
      return unknown("The checked sound intervals do not cover the filed segments.");
    }
    for (const word of words) {
      const frame = Math.floor((startSec + word.startSec) * fps + 1e-6);
      const endFrame = Math.ceil((startSec + word.endSec) * fps - 1e-6);
      heard.push({ text: word.text, probability: word.probability, frame, endFrame: Math.max(frame + 1, endFrame) });
    }
    cursor = endSec;
  }
  if (cursor + .025 < request.durationFrames / fps) return unknown("Sound checks stop before the end of the planned edit.");
  const result = compareReturnWords(cues, heard);
  if (result.unavailable || result.differences.length || !production.performanceWordChecks?.length) return result;
  // The exact guide in this sealed Score may no longer be the current selection.
  // Never borrow timings from a replacement reading or a similar line.
  for (const cue of result.cues) {
    if (!cue.guide || cue.guide.sourceInSec !== 0) continue;
    const input = request.inputAudios.find(item => item.name === cue.guide!.name);
    const read = production.performances.find(item => item.id === cue.performanceId);
    if (!read || !input?.durationSec || input.digest !== read.provenance.outputHash ||
      Math.abs(input.durationSec - cue.guide.sourceOutSec) > 1e-6) continue;
    const words = performanceWords(read, cue.text, production.performanceWordChecks);
    if (words.status !== "match" || !words.speech || words.speech.endSec > input.durationSec) continue;
    const firstWordFrame = cue.startFrame + Math.floor(words.speech.startSec * fps + 1e-6);
    const lastWordEnd = cue.startFrame + Math.ceil(words.speech.endSec * fps - 1e-6);
    if (firstWordFrame < lastWordEnd && lastWordEnd <= cue.endFrame) {
      cue.master = { firstWordFrame, lastWordEnd };
      if (words.speech.wordStartsSec) {
        cue.master.wordStarts = words.speech.wordStartsSec.map(at => cue.startFrame + Math.floor(at * fps + 1e-6));
      }
    }
  }
  return result;
}
