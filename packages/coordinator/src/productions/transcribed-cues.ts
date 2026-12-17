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
function boundedWords(text: string): {text:string; separator:string}[] {
  const graphemes = new Intl.Segmenter();
  return text.trim().split(/\s+/u).flatMap((word, index) => {
    const separator = index ? " " : "";
    // These scripts commonly have no spaces between words. Distribute their
    // graphemes on the estimated clock, then rejoin them with their original spacing.
    if (word.length <= 84 && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(word)) return [{text:word, separator}];
    return Array.from(graphemes.segment(word), ({segment}, i) => {
      if (segment.length > 500) throw new Error("A single grapheme exceeds the 500-character subtitle limit.");
      return {text:segment, separator:i ? "" : separator};
    });
  });
}

function pageEdges(pages: Line[][], end: number): number[] {
  const edges = [pages[0]![0]!.start];
  for (let first = 0; first < pages.length;) {
    const sourceStart = pages[first]![0]!.start;
    let next = first + 1;
    while (next < pages.length && pages[next]![0]!.start === sourceStart) next++;
    // Pages with distinct start times follow their lines. Pages from simultaneous
    // speech share the interval before the next start, with one frame for each.
    const start = edges.at(-1)!;
    const count = next - first;
    const sourceEnd = pages[next]?.[0]?.start ?? end;
    const stop = Math.min(end - (pages.length - next), Math.max(start + count, sourceEnd));
    for (let offset = 1; offset <= count; offset++) edges.push(start + Math.floor((stop - start) * offset / count));
    first = next;
  }
  return edges;
}

/** SPEC-038 R-25/R-26. One track has one cue at a time. Group simultaneous
 * lines in short display windows while keeping the speaker and clip of each. */
export function transcribedCues(dialogue: HeardDialogue[], rate: number, at: string): SubtitleCue[] {
  const lines: Line[] = [];
  const windowSize = 4 * rate;
  for (const item of dialogue) {
    const matched = item.measured && validateAcousticWords(item.text, item.measured);
    const timed = matched?.ok && matched.words.every(word => word.text.length <= 500) ? matched.words : undefined;
    const words = timed ? timed.map((word, index) => ({ text: word.text, separator: index ? " " : "" })) : boundedWords(item.text);
    if (!words[0]?.text) continue;
    const width = item.endFrame - item.startFrame;
    const totalChars = words.reduce((sum, word) => sum + word.text.length, 0);
    let chars = 0;
    let previous: Line | undefined;
    for (const [index, word] of words.entries()) {
      const measured = timed?.[index];
      const offset = measured ? Math.floor(measured.startSec * rate) : Math.floor(width * chars / totalChars);
      chars += word.text.length;
      const stop = measured ? Math.ceil(measured.endSec * rate) : Math.ceil(width * chars / totalChars);
      const start = item.startFrame + Math.min(width - 1, offset);
      const window = Math.floor(start / windowSize);
      // The display grid groups lines. Only estimated speech can be cut short at its edge.
      const limit = measured ? item.endFrame : Math.min(item.endFrame, (window + 1) * windowSize);
      const end = Math.min(limit, Math.max(start + 1, item.startFrame + stop));
      if (previous && Math.floor(previous.start / windowSize) === window && previous.text.length + word.text.length + word.separator.length <= 84 && start - previous.end < rate) {
        previous.text += word.separator + word.text;
        previous.end = end;
      } else {
        previous = {clipId:item.clipId, speaker:item.speaker, text:word.text, start, end, measured:!!measured};
        lines.push(previous);
      }
    }
  }
  const cues: SubtitleCue[] = [];
  lines.sort((a, b) => a.start - b.start);
  for (let i = 0; i < lines.length;) {
    const first = lines[i]!;
    let end = first.end;
    const pages: Line[][] = [[]];
    let size = 0;
    let pageStart = first.start;
    // A subtitle track cannot overlap. Combine just the lines that coincide.
    do {
      const line = lines[i++]!;
      // Offset speakers can remain audible across many display windows. Keep their
      // shared cue readable even when there is no silence separating the next lines.
      if (size && (size + line.text.length + 1 > 500 || line.start - pageStart >= windowSize)) {
        pages.push([]);
        size = 0;
        pageStart = line.start;
      }
      pages.at(-1)!.push(line);
      size += line.text.length + 1;
      end = Math.max(end, line.end);
    } while (i < lines.length && lines[i]!.start < end);
    if (pages.length > end - first.start) throw new Error("The recognized text exceeds the number of subtitle frames available. Extend the dialogue window.");
    const edges = pageEdges(pages, end);
    for (const [pageIndex, page] of pages.entries()) {
      const single = page.length === 1 ? page[0] : undefined;
      cues.push({
        id:`cu_${ulid()}`, startFrame:edges[pageIndex]!, endFrame:edges[pageIndex + 1]!, text:page.map(line => line.text).join("\n"),
        ...(single ? {speaker:single.speaker, citation:{kind:"clip", clipId:single.clipId}} : {}),
        provenance:{kind:"speech-to-text", model:"voxa", at,
          timing:pages.length === 1 && page.every(line => line.measured) ? "measured" : "estimated",
          ...(single ? {clipId:single.clipId} : {lines:page.map(({clipId,speaker,text}) => ({clipId,speaker,text}))})},
      });
    }
  }
  return cues;
}
