import { ulid, validateAcousticWords, type AcousticWords, type SubtitleCue } from "@arke-studio/contracts";

export interface HeardDialogue {
  clipId: string;
  speaker?: string;
  text: string;
  measured?: AcousticWords;
  startFrame: number;
  endFrame: number;
}
type Line = { clipId: string; speaker?: string; text: string; start: number; end: number; measured: boolean };

// The cue schema counts UTF-16 units. Keep whole graphemes when a single unspaced
// token exceeds the limit (including CJK and emoji sequences).
function boundedWords(text: string): string[] {
  return text.trim().split(/\s+/u).flatMap(word => {
    if (word.length <= 500) return [word];
    const parts: string[] = [];
    let part = "";
    for (const {segment} of new Intl.Segmenter().segment(word)) {
      if (segment.length > 500) throw new Error("A single grapheme exceeds the 500-character subtitle limit.");
      if (part.length + segment.length > 500) { parts.push(part); part = ""; }
      part += segment;
    }
    return [...parts, part];
  });
}

/** SPEC-038 R-25/R-26. One track has one cue at a time. Group simultaneous
 * lines in short display windows while keeping the speaker and clip of each. */
export function transcribedCues(dialogue: HeardDialogue[], rate: number, at: string): SubtitleCue[] {
  const windows = new Map<number, Line[]>();
  const windowSize = 4 * rate;
  for (const item of dialogue) {
    const words = boundedWords(item.text);
    if (!words[0]) continue;
    const matched = item.measured && validateAcousticWords(item.text, item.measured);
    const timed = matched?.ok && matched.words.length === words.length ? matched.words : undefined;
    const width = item.endFrame - item.startFrame;
    const totalChars = words.reduce((sum, word) => sum + word.length, 0);
    let chars = 0;
    let previous: Line | undefined;
    for (const [index, word] of words.entries()) {
      const measured = timed?.[index];
      const offset = measured ? Math.floor(measured.startSec * rate) : Math.floor(width * chars / totalChars);
      chars += word.length;
      const stop = measured ? Math.ceil(measured.endSec * rate) : Math.ceil(width * chars / totalChars);
      const start = item.startFrame + Math.min(width - 1, offset);
      const window = Math.floor(start / windowSize);
      const end = Math.min(item.endFrame, (window + 1) * windowSize, Math.max(start + 1, item.startFrame + stop));
      if (previous && Math.floor(previous.start / windowSize) === window && previous.text.length + word.length < 84 && start - previous.end < rate) {
        previous.text += " " + word;
        previous.end = end;
      } else {
        previous = {clipId:item.clipId, speaker:item.speaker, text:word, start, end, measured:!!measured};
        if (!windows.has(window)) windows.set(window, []);
        windows.get(window)!.push(previous);
      }
    }
  }
  const cues: SubtitleCue[] = [];
  for (const [, lines] of [...windows].sort(([a], [b]) => a - b)) {
    lines.sort((a, b) => a.start - b.start);
    for (let i = 0; i < lines.length;) {
      const first = lines[i]!;
      let end = first.end;
      const pages: Line[][] = [[]];
      let size = 0;
      // A subtitle track cannot overlap. Combine just the lines that coincide.
      do {
        const line = lines[i++]!;
        if (size && size + line.text.length + 1 > 500) { pages.push([]); size = 0; }
        pages.at(-1)!.push(line);
        size += line.text.length + 1;
        end = Math.max(end, line.end);
      } while (i < lines.length && lines[i]!.start < end);
      if (pages.length > end - first.start) throw new Error("The recognized text exceeds the number of subtitle frames available. Extend the dialogue window.");
      for (const [pageIndex, page] of pages.entries()) {
        const single = page.length === 1 ? page[0] : undefined;
        const startFrame = first.start + Math.floor((end - first.start) * pageIndex / pages.length);
        const endFrame = first.start + Math.floor((end - first.start) * (pageIndex + 1) / pages.length);
        cues.push({
          id:`cu_${ulid()}`, startFrame, endFrame, text:page.map(line => line.text).join("\n"),
          ...(single ? {speaker:single.speaker, citation:{kind:"clip", clipId:single.clipId}} : {}),
          provenance:{kind:"speech-to-text", model:"voxa", at,
            timing:pages.length === 1 && page.every(line => line.measured) ? "measured" : "estimated",
            ...(single ? {clipId:single.clipId} : {lines:page.map(({clipId,speaker,text}) => ({clipId,speaker,text}))})},
        });
      }
    }
  }
  return cues;
}
