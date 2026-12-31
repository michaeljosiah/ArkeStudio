import { currentPassSegments } from "./board-segments.js";
import { canonicalJson } from "./canonical-json.js";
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

/** R-65. A cut inside an approved reading is not a safe place to split a
 * word. Only join adjoining segments of this pass, up to a gap in speech. */
export function returnSpeechWindow(takes: readonly Take[], take: Take, request: TakeRequest) {
  const part = take.segment;
  const cues = request.dialogueCues;
  if (!part || !cues?.length) return null;
  const current = currentPassSegments(takes, part.passTakeId);
  const segments = request.pieces.map(piece => {
    const candidates = current.get(piece.shotId);
    const candidate = candidates?.length === 1 ? candidates[0] : undefined;
    return candidate?.jobId === take.jobId && candidate?.provider === take.provider ? candidate : undefined;
  });
  const index = segments.findIndex(item => item?.id === take.id);
  if (index < 0) return null;
  const joins = (i: number) => {
    const left = segments[i]?.segment, right = segments[i + 1]?.segment;
    if (!left || !right || Math.abs(left.outSec - right.inSec) > 1e-6) return false;
    const cut = right.inSec * request.frameRate;
    return cues.some(cue => cue.wholeReading && cue.startFrame < cut - 1e-6 && cue.endFrame > cut + 1e-6);
  };
  let first = index, last = index;
  while (joins(first - 1)) first--;
  while (joins(last)) last++;
  return first === last ? null : { startSec: segments[first]!.segment!.inSec, endSec: segments[last]!.segment!.outSec };
}

/** Resolve only the checks of this pass's current, adjoining segments.
 * A recognizer's zero is the start of the measured interval, not the file. */
export function returnDialogue(production: ProductionBundle, source: Take, request: TakeRequest,
  slots: readonly { segmentId: string | undefined; shotId: string }[]): ReturnDialogue {
  const cues = request.dialogueCues ?? [];
  const heard: ReturnWord[] = [];
  const unknown = (unavailable: string): ReturnDialogue => ({ cues, heard, differences: [], unavailable });
  if (slots.length !== request.pieces.length || slots.some((slot, i) => slot.shotId !== request.pieces[i]!.shotId)) {
    return unknown("Resolve the shot segments before comparing dialogue.");
  }
  if (request.inputAudios.length && !cues.length) return unknown("This Take Score has no saved dialogue cues.");
  const fps = request.frameRate;
  let cursor = 0;
  let pictureEnd = 0;
  let shared: string | undefined;
  for (const slot of slots) {
    const take = slots.length === 1 ? source : production.takes.find(item => item.id === slot.segmentId);
    if (!take || take.provider !== "topview" || take.jobId !== source.jobId ||
      take.coversShots.length !== 1 || take.coversShots[0] !== slot.shotId ||
      (slots.length > 1 && (take.segment?.passTakeId !== source.id || Math.abs(take.segment.inSec - pictureEnd) > 1e-6))) {
      return unknown("Resolve the shot segments before comparing dialogue.");
    }
    const record = currentTakeChecks(production, take);
    const evidence = record?.returnSpeech;
    if (!record || record.takeId !== take.id || record.shotId !== slot.shotId || !evidence) {
      return unknown("Timed local speech checks are incomplete.");
    }
    const { startSec, endSec, words } = evidence;
    const part = take.segment;
    pictureEnd = part?.outSec ?? endSec;
    // Older checks cover one segment each. A shared read must agree for
    // every segment it covers, including after a recut or a partial recheck.
    const joined = part && (startSec < part.inSec - 1e-6 || endSec > part.outSec + 1e-6);
    const span = joined ? returnSpeechWindow(production.takes, take, request) : null;
    if ((joined && !span) || Math.abs(startSec - (span?.startSec ?? part?.inSec ?? 0)) > 1e-6 ||
      (part && Math.abs(endSec - (span?.endSec ?? part.outSec)) > .025)) {
      return unknown("The checked sound intervals do not cover the filed segments.");
    }
    const reading = span ? canonicalJson(evidence) : undefined;
    if (reading && reading === shared) continue;
    if (Math.abs(startSec - cursor) > 1e-6) return unknown("Recheck the shots that share a spoken line.");
    shared = reading;
    for (const word of words) {
      const frame = Math.floor((startSec + word.startSec) * fps + 1e-6);
      const endFrame = Math.ceil((startSec + word.endSec) * fps - 1e-6);
      heard.push({ text: word.text, probability: word.probability, frame, endFrame: Math.max(frame + 1, endFrame) });
    }
    cursor = endSec;
  }
  if (Math.abs(cursor - pictureEnd) > .025 || cursor + .025 < request.durationFrames / fps) {
    return unknown("Sound checks stop before the end of the planned edit.");
  }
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
