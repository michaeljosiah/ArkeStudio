import { z } from "zod";
import { ffmpegFilterPath } from "./ffmpeg-filter.js";

/*
 * A copy of a film that fits a size (issue 3354; SPEC-038 R-76 – R-79).
 *
 * Every cut sent to the owner's phone had to be under 30 MB, and no preset can promise a size: each
 * encodes to a quality (CRF), so a film comes out as big as its pictures make it. Each cut was
 * therefore encoded a second time by hand: 720p, two passes of H.264 at a rate worked out from the
 * film's length, its sound at 96 kbit/s. A 7:30 film came out at 28.8 MB, its picture at 430
 * kbit/s. This is that encode, made by the export from the same plan and the same graph: the
 * picture brought down to 720p where the graph ends, and the rate worked out here, before anything
 * renders, so a film too long to fit is refused rather than made too big.
 */

/**
 * A megabyte as the Studio's own lists count one, and as Windows shows a file's size. The 30 MB a
 * file sent to the owner's phone may be is counted the same way.
 */
export const BYTES_PER_MB = 1_048_576;

export const SEND_COPY = {
  /** What the sheet offers first: the most a file sent to the owner's phone may be. */
  defaultMb: 30,
  minMb: 1,
  maxMb: 2_000,
  /** The copy's short side: 1280 × 720 across, 720 × 1280 upright. A smaller film keeps its frame. */
  shortSide: 720,
  /** The sound's rate, as the hand-made copies had it. */
  audioKbps: 96,
  /**
   * The least the picture is given. A moving test pattern at 720p had already lost its fine detail
   * at 160 kbit/s; much under that, anything that moves is blocks. A film that would need less is
   * refused with the size it would need, rather than made into a copy not worth sending.
   */
  floorKbps: 150,
  /**
   * The most it is given: what YouTube asks of a 720p upload. A short film's size would otherwise
   * buy a rate a phone shows no difference for, in a file many times the size it needed to be.
   */
  ceilingKbps: 5_000,
  /**
   * The share of the size the streams are aimed at. On FFmpeg 8.1.2, a minute and a half of film came
   * out at 93% to 95% of its size and eight seconds at 98%, where one key frame is a large part of the
   * whole. Three seconds of pure noise came out nine times over, so the copy is weighed once it is
   * made all the same (`sendCopyRetryKbps`).
   */
  aim: 0.95,
  /** What the MP4's own tables cost: about 680 bytes a second at 24 frames, measured on FFmpeg 8.1.2. */
  containerKbps: 6,
  /**
   * The least a copy's sound plays at (issue 3430): EBU R128 integrated loudness, in LUFS. A film's
   * lines are each matched to about −20 LUFS, and the quiet rooms between them bring the whole down:
   * chapter 2 of the owner's film measured −23.9, and on a phone it played about 5 dB under what the
   * owner had heard before. A copy quieter than this is raised to it; one at it or louder is left as
   * mixed, and the master is never touched.
   */
  loudnessLufs: -20,
  /**
   * Where a raised copy's limiter holds its peaks, in dB: a decibel under the mix's own ceiling. The
   * limiter holds samples, and AAC at 96 kbit/s lifts a held peak about a decibel between them: the
   * owner's chapter 2, raised from −23.9 to −20 under the mix's −1, measured −0.1 dBTP as delivered.
   * Only a raised copy pushes enough peaks into the limiter for that to matter.
   */
  raisedCeilingDb: -2,
} as const;

/** How many megabytes a copy is made to fit, as the export command and Arke's card carry it. */
export const FitsInMbSchema = z.number().int().min(SEND_COPY.minMb).max(SEND_COPY.maxMb);

/**
 * A world is raised to this boundary before it holds an Arke card that asks for a copy that fits a
 * size. The card's action is strict, so a build from before the field would not read the card: it
 * would refuse the conversation the card is in. 157 is the framing fields' (PR 3364), which merge
 * first; if that order changes, renumber at merge so the later of the two takes the higher number.
 */
export const SEND_COPY_SCHEMA_VERSION = 158;

/** A copy's encode, worked out before it starts. */
export interface SendCopyRate {
  /** The size asked for, and the same in bytes: what the file is checked against once it is made. */
  megabytes: number;
  limitBytes: number;
  videoKbps: number;
  /** Null for a film with no sound, whose picture then has the whole of the size. */
  audioKbps: number | null;
  /** The film's length, which the rate is worked out from and the encode's progress counts against. */
  durationSec: number;
}

export type SendCopyPlan = { ok: true; copy: SendCopyRate } | { ok: false; reason: string };

/**
 * The rate a film this long is given to fit a size (R-77): the size in bits over the film's
 * seconds, aimed short of the size, less the container's tables and the sound, held at the ceiling.
 * Refused, with the least whole size that would do, when it leaves the picture under its floor.
 */
export function sendCopyRate(durationSec: number, megabytes: number, hasAudio: boolean): SendCopyPlan {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return { ok: false, reason: "Nothing to fit" };
  const audio = hasAudio ? SEND_COPY.audioKbps : 0;
  const video = (mb: number) => Math.floor(mb * BYTES_PER_MB * 8 * SEND_COPY.aim / durationSec / 1000 - SEND_COPY.containerKbps - audio);
  if (video(megabytes) >= SEND_COPY.floorKbps) {
    return { ok: true, copy: { megabytes, limitBytes: megabytes * BYTES_PER_MB, videoKbps: Math.min(SEND_COPY.ceilingKbps, video(megabytes)), audioKbps: hasAudio ? audio : null, durationSec } };
  }
  // Worked out, then checked against the rule itself: the division need not land on a whole number
  // exactly, and a size one too many or too few would be a refusal that names the wrong figure.
  let needed = Math.max(1, Math.ceil((SEND_COPY.floorKbps + SEND_COPY.containerKbps + audio) * 1000 * durationSec / (8 * SEND_COPY.aim * BYTES_PER_MB)));
  while (video(needed) < SEND_COPY.floorKbps) needed += 1;
  while (needed > 1 && video(needed - 1) >= SEND_COPY.floorKbps) needed -= 1;
  return { ok: false, reason: `Too long for ${megabytes} MB · needs ${needed} MB` };
}

/**
 * The picture's rate for one more second pass, when a copy came out over its size. An encoder that
 * misses its rate misses in proportion: eight seconds of film spent 4% more than it was asked, and
 * three seconds of pure noise nine times more, where the first pass's quick reading of the picture
 * misled the second and the clip ended before it could make up for it. So the rate is cut by the
 * share the picture overspent, and aimed short again. The first pass's log serves a second pass at
 * another rate, so this is one encode, not two. Null when that would take the picture under its floor.
 */
export function sendCopyRetryKbps(copy: SendCopyRate, madeBytes: number): number | null {
  const madeVideoKbps = madeBytes * 8 / copy.durationSec / 1000 - (copy.audioKbps ?? 0) - SEND_COPY.containerKbps;
  if (madeVideoKbps <= 0) return null;
  const lower = Math.floor(copy.videoKbps * Math.min(1, copy.videoKbps / madeVideoKbps) * SEND_COPY.aim);
  return lower >= SEND_COPY.floorKbps && lower < copy.videoKbps ? lower : null;
}

/** The copy's frame (R-78): the film's, brought down to a 720-pixel short side, both sides even as 4:2:0 needs. */
export function sendCopyFrame(width: number, height: number): { width: number; height: number } {
  const short = Math.min(width, height);
  if (short <= SEND_COPY.shortSide) return { width, height };
  const side = (length: number) => 2 * Math.round(length * SEND_COPY.shortSide / short / 2);
  return { width: side(width), height: side(height) };
}

/** One of a copy's two passes, as the export builders take it. */
export interface SendCopyPass {
  pass: 1 | 2;
  videoKbps: number;
  /** Where the first pass leaves what it measured for the second: a path prefix in the export's own staging. */
  passLog: string;
  /** The second pass's raise of the sound, in dB, ahead of the mix's limiter (issue 3430). Absent leaves it as mixed. */
  gainDb?: number;
}

/*
 * A copy's loudness (issue 3430; SPEC-038 R-79). The first pass already runs the whole graph and
 * throws its sound away, so it measures that sound on the way: the mix as the master has it, after
 * its limiter, metered by EBU R128. A copy measured under `SEND_COPY.loudnessLufs` is raised to it in
 * the second pass by one gain ahead of the mix's limiter, which then holds only the peaks the gain
 * lifts past the mix's ceiling. Nothing compresses the mix, and nothing ever turns a copy down.
 *
 * The runner hands back no output, so the meter writes to a file beside the pass log: its integrated
 * loudness so far, each 100 ms, the last of which is the whole film's.
 */

/** Where a copy's first pass writes the loudness it measured, beside its pass log, and gone with it. */
export const SEND_COPY_LOUDNESS_FILE = "-loudness.txt";

/** The step that ends a copy's first pass's sound: the mix metered, its loudness written to the pass log's file. */
export function sendCopyMeter(passLog: string): string {
  return `ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi.r128.I:file=${ffmpegFilterPath(passLog + SEND_COPY_LOUDNESS_FILE)}`;
}

/**
 * The integrated loudness a first pass wrote, to a tenth of a LU: the last value in its file. Null
 * when it wrote none, or nothing above the meter's −70 LUFS floor, where there was no sound to meter.
 */
export function sendCopyMeasuredLufs(log: string): number | null {
  const last = [...log.matchAll(/lavfi\.r128\.I=(-?\d+(?:\.\d+)?)/g)].at(-1)?.[1];
  const lufs = last === undefined ? NaN : Number(last);
  return Number.isFinite(lufs) && lufs > -70 ? Math.round(lufs * 10) / 10 : null;
}

/** The raise that brings a copy measured at `lufs` up to `SEND_COPY.loudnessLufs`, in tenths of a dB: none for one already there, or unmeasured. */
export function sendCopyGainDb(lufs: number | null): number {
  return lufs === null || lufs >= SEND_COPY.loudnessLufs ? 0 : Math.round((SEND_COPY.loudnessLufs - lufs) * 10) / 10;
}

/** What a copy's first pass measured of its sound and its second applied. */
export interface SendCopyLoudness {
  measuredLufs: number;
  /** Zero for a copy left as mixed. */
  gainDb: number;
}

/** A copy's loudness in a sentence, as Arke's receipt says it. */
export function sendCopyLoudnessLabel(loudness: SendCopyLoudness): string {
  const lufs = (value: number) => (value < 0 ? `−${Math.abs(value)}` : String(value));
  return loudness.gainDb > 0
    ? `Its sound was brought from ${lufs(loudness.measuredLufs)} to ${lufs(SEND_COPY.loudnessLufs)} LUFS.`
    : `Its sound measured ${lufs(loudness.measuredLufs)} LUFS and was left as mixed.`;
}

/**
 * The step that ends a copy's graph: the film's frame brought down to the copy's. Null when the film
 * is no bigger, and the copy keeps it. It comes last rather than in place of the preset's frame, so
 * the copy is the film's own picture made smaller (its slates, subtitles and composited effects drawn
 * as the preset draws them), not a second layout of it.
 */
export function sendCopyScale(width: number, height: number, from: string, to: string): string | null {
  const frame = sendCopyFrame(width, height);
  if (frame.width === width && frame.height === height) return null;
  // Square pixels after it: two sides rounded to even numbers can change the shape by a hair, which
  // `scale` would record as a sample aspect for a player to stretch the picture by.
  return `[${from}]scale=${frame.width}:${frame.height},setsar=1[${to}]`;
}

/**
 * Everything after a copy's maps (R-79). The first pass writes no file: it reads the whole film so the
 * second can spend the size where the picture needs it. It still has to take the mix, since a graph
 * output that nothing reads stops FFmpeg before it starts, and `-an` does not reach a filter's output;
 * raw samples are the cheapest way to throw it away. The second pass writes the copy, its index at the
 * front so a phone can play it while it is still arriving.
 */
/**
 * How a master is encoded: H.264, 4:2:0, at the preset's quality, with its index at the front.
 * Left to FFmpeg, a film made of still pictures came out 4:4:4, which phones, QuickTime and
 * browsers' players will not play, and its index sat at the end of the file, so nothing could start
 * playing it until the whole had arrived; a send copy (R-79) already set all three (the editor
 * review, 2026-12-17). `pixelFormat: false` where the compositor's own output already asks for 4:2:0.
 */
export function masterOutput(crf: number, pixelFormat = true): string[] {
  return ["-c:v", "libx264", ...(pixelFormat ? ["-pix_fmt", "yuv420p"] : []), "-crf", String(crf), "-movflags", "+faststart"];
}

export function sendCopyOutput(copy: SendCopyPass, hasAudio: boolean, outFile: string, pixelFormat: boolean): string[] {
  return [
    ...(hasAudio ? (copy.pass === 1 ? ["-c:a", "pcm_s16le"] : ["-c:a", "aac", "-b:a", `${SEND_COPY.audioKbps}k`]) : []),
    "-c:v", "libx264", "-b:v", `${copy.videoKbps}k`, "-pass", String(copy.pass), "-passlogfile", copy.passLog,
    // 4:2:0, which every phone plays. Left to choose, FFmpeg makes H.264 4:4:4 of a picture that
    // reaches it as RGB; the effects export already asks for this, so it is not asked twice there.
    ...(pixelFormat ? ["-pix_fmt", "yuv420p"] : []),
    ...(copy.pass === 1 ? ["-f", "null", "-"] : ["-movflags", "+faststart", outFile]),
  ];
}

/** A size as a copy reports it: megabytes, to one place. */
export function megabytesLabel(bytes: number): string {
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}
