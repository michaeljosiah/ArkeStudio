import { AGENT_SHEET_LIMITS } from "@arke-studio/contracts";
import { drawScaled, solidImage, type RgbaImage } from "../references/png.js";

/*
 * A contact sheet of a cut (epic #3070, #3072): one frame from the middle of each shot, five to a
 * row, numbered and timed under each tile. The music video's every review round began from a sheet
 * like this, made outside the Studio; with it Arke can see the whole film at once and cite a shot
 * by number. Clip names go in the receipt's table, not on the picture: the tile's own words are
 * digits, or a person's name in capitals under their photo, drawn from a small built-in font so
 * nothing depends on a typeface.
 */

/** A cut is a step this many grey levels at least, and this many times the steps around it. */
const CUT_FLOOR = 14, CUT_RATIO = 3, CUT_NEIGHBOURS = 15, MIN_SHOT_SEC = .5;

/** Where the picture cuts, as times after the first frame, from frame-to-frame steps at `fps`. */
export function findCuts(steps: readonly number[], fps: number): number[] {
  const cuts: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    const around: number[] = [];
    for (let j = Math.max(0, i - CUT_NEIGHBOURS); j <= Math.min(steps.length - 1, i + CUT_NEIGHBOURS); j++) if (j !== i) around.push(steps[j]!);
    around.sort((a, b) => a - b);
    const local = around.length ? around[around.length >> 1]! : 0, at = (i + 1) / fps;
    if (steps[i]! >= CUT_FLOOR && steps[i]! >= CUT_RATIO * local && (cuts.length === 0 || at - cuts[cuts.length - 1]! >= MIN_SHOT_SEC) && at >= MIN_SHOT_SEC) cuts.push(at);
  }
  return cuts;
}

/** 5x7 glyphs, rows top to bottom, for the only characters a tile's label needs. */
const GLYPHS: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"], "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"], "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"], "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"], "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"], "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"], ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  // Capitals for a person's name under their photo on a take's strip (issue 3498).
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"], "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"], B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"], D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"], F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"], H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"], J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"], L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"], N: ["10001", "10001", "11001", "10101", "10011", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"], P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"], R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"], T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"], V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"], X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "10001", "01010", "00100", "00100", "00100"], Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
};

/**
 * A person's name as the label under their photo (issue 3498): in capitals, accents taken off,
 * anything the font has no glyph for a space, and no longer than a tile is wide.
 */
export function nameLabel(name: string): string {
  const fits = Math.floor((AGENT_SHEET_LIMITS.tileWidth - 2) / 12);
  return name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9 '.-]/g, " ").replace(/\s+/g, " ").trim().slice(0, fits).trimEnd();
}

/**
 * "12  2:56.6": the shot's number and its start, minutes and tenths. A frame scan's tile gives its
 * own time in hundredths (#3356): at four frames a second, tenths would label two frames alike.
 */
export function tileLabel(number: number, startSec: number, places: 1 | 2 = 1): string {
  return `${number}  ${clockLabel(startSec, places)}`;
}

/** "2:56.6", or "2:56.63" in hundredths. */
export function clockLabel(sec: number, places: 1 | 2 = 1): string {
  const scale = 10 ** places, ticks = Math.round(sec * scale), minutes = Math.floor(ticks / (60 * scale)), seconds = (ticks % (60 * scale)) / scale;
  return `${minutes}:${seconds < 10 ? "0" : ""}${seconds.toFixed(places)}`;
}

function drawText(image: RgbaImage, x: number, y: number, text: string, scale: number) {
  for (const [k, char] of [...text].entries()) {
    const rows = GLYPHS[char] ?? GLYPHS[" "]!;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (rows[r]![c] !== "1") continue;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const px = x + (k * 6 + c) * scale + dx, py = y + r * scale + dy;
        if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
        image.pixels.set([235, 235, 235, 255], (py * image.width + px) * 4);
      }
    }
  }
}

const GUTTER = 8, LABEL = 22;

/** Two large frames leave the subtitle as it appears in the film. Only the cue number and film time are drawn below it. */
export function composeCaptionPage(tiles: ReadonlyArray<{ frame: RgbaImage; label: string }>): RgbaImage {
  const first = tiles[0]!.frame, sideBySide = first.height > first.width;
  const scale = Math.min(1, (sideBySide ? 748 : 1024) / first.width, (sideBySide ? 1024 : 736) / first.height);
  const w = Math.max(1, Math.round(first.width * scale)), h = Math.max(1, Math.round(first.height * scale));
  const columns = sideBySide ? tiles.length : 1, rows = sideBySide ? 1 : tiles.length;
  const page = solidImage(columns * (w + GUTTER) + GUTTER, rows * (h + LABEL + GUTTER) + GUTTER, [24, 24, 24, 255]);
  for (const [index, tile] of tiles.entries()) {
    const x = GUTTER + index % columns * (w + GUTTER), y = GUTTER + Math.floor(index / columns) * (h + LABEL + GUTTER);
    drawScaled(page, tile.frame, x, y, w, h);
    drawText(page, x, y + h + 4, tile.label, 2);
  }
  return page;
}

/**
 * A page of cuts (2026-11-26): for each cut, the last frame before it and the first after it,
 * side by side with the cut's number and time beneath, two cuts to a row. A sheet of middle
 * frames shows no cut, and looking at a cut cost two frames of a turn that can see about
 * twenty-four: reviewing a three-shot clip, Arke ran out before the seam that mattered and guessed
 * a cut 1.1 s off. One page here is one picture, and holds twelve cuts.
 */
export const SEAMS_PER_PAGE = 12;
const SEAM_COLUMNS = 2, SEAM_JOIN = 2, SEAM_GAP = 24;
export function composeSeamPage(seams: ReadonlyArray<{ before: Uint8Array; after: Uint8Array; label: string }>): RgbaImage {
  const { tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS, pair = w * 2 + SEAM_JOIN, rows = Math.ceil(seams.length / SEAM_COLUMNS);
  const width = GUTTER * 2 + SEAM_COLUMNS * pair + (SEAM_COLUMNS - 1) * SEAM_GAP, height = rows * (h + LABEL) + (rows + 1) * GUTTER;
  const image: RgbaImage = { width, height, pixels: new Uint8Array(width * height * 4) };
  for (let i = 0; i < image.pixels.length; i += 4) image.pixels.set([24, 24, 24, 255], i);
  for (const [i, seam] of seams.entries()) {
    const x0 = GUTTER + (i % SEAM_COLUMNS) * (pair + SEAM_GAP), y0 = GUTTER + Math.floor(i / SEAM_COLUMNS) * (h + LABEL + GUTTER);
    for (let y = 0; y < h; y++) {
      image.pixels.set(seam.before.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * width + x0) * 4);
      image.pixels.set(seam.after.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * width + x0 + w + SEAM_JOIN) * 4);
    }
    drawText(image, x0 + 2, y0 + h + 4, seam.label, 2);
  }
  return image;
}

/*
 * A band across the foot of a take's strip (issue 3500), a row of tiles high: two regions of the
 * frame, one side's crops in time order across the left half of the band and the other's across the
 * right, a letter before each half and each crop numbered beneath with the frame it was cut from. A
 * dozen takes in a parked car came back with the kerb and the houses sliding past the side windows,
 * and between two whole frames half a second apart, small in a wide shot, that is easy to miss. Laid
 * side by side, a world that holds repeats and one that slides does not.
 */
const BAND_SIDE_GAP = 24, BAND_LETTER = 16, BAND_CROP_GAP = 4;

/** The width of each crop's cell in a band of `crops` a side: even, and never wider than a tile. */
export function bandCellWidth(crops: number): number {
  const { columns, tileWidth: w } = AGENT_SHEET_LIMITS, half = (columns * w + (columns - 1) * GUTTER - BAND_SIDE_GAP) / 2;
  return Math.min(w, 2 * Math.floor((half - BAND_LETTER - (crops - 1) * BAND_CROP_GAP) / crops / 2));
}

/** The band a page ends on: each side's letter and crops, every crop `cellWidth` by a tile's height of RGBA. */
export interface SheetBand {
  cellWidth: number;
  sides: ReadonlyArray<{ letter: string; crops: ReadonlyArray<{ rgba: Uint8Array; label: string }> }>;
}

/** One page: tiles of RGBA at the sheet's tile size, laid five to a row with their labels beneath, and a band under them where one is given. */
export function composeSheetPage(tiles: ReadonlyArray<{ rgba: Uint8Array; label: string }>, band?: SheetBand): RgbaImage {
  const { columns, tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS, tileRows = Math.ceil(tiles.length / columns), rows = tileRows + (band ? 1 : 0);
  const width = columns * w + (columns + 1) * GUTTER, height = rows * (h + LABEL) + (rows + 1) * GUTTER;
  const image: RgbaImage = { width, height, pixels: new Uint8Array(width * height * 4) };
  for (let i = 0; i < image.pixels.length; i += 4) image.pixels.set([24, 24, 24, 255], i);
  for (const [i, tile] of tiles.entries()) {
    const x0 = GUTTER + (i % columns) * (w + GUTTER), y0 = GUTTER + Math.floor(i / columns) * (h + LABEL + GUTTER);
    for (let y = 0; y < h; y++) image.pixels.set(tile.rgba.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * width + x0) * 4);
    drawText(image, x0 + 2, y0 + h + 4, tile.label, 2);
  }
  if (!band) return image;
  const y0 = GUTTER + tileRows * (h + LABEL + GUTTER), half = (width - 2 * GUTTER - BAND_SIDE_GAP) / 2, cw = band.cellWidth;
  for (const [s, side] of band.sides.slice(0, 2).entries()) {
    const x0 = GUTTER + s * (half + BAND_SIDE_GAP);
    drawText(image, x0 + 3, y0 + (h - 14) / 2, side.letter, 2);
    for (const [i, crop] of side.crops.entries()) {
      const x = x0 + BAND_LETTER + i * (cw + BAND_CROP_GAP);
      // A crop that would run past its half is left off rather than drawn over the other side.
      if (x + cw > x0 + half) break;
      for (let y = 0; y < h; y++) image.pixels.set(crop.rgba.subarray(y * cw * 4, (y + 1) * cw * 4), ((y0 + y) * width + x) * 4);
      drawText(image, x + 2, y0 + h + 4, crop.label, 2);
    }
  }
  return image;
}
