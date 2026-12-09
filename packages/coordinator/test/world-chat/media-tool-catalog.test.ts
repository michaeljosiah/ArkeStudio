import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_MEDIA_TOOL_CATALOG } from "../../src/world-chat/media-tool-catalog.js";

/**
 * What the measurement tools tell Arke about their own limits (design turn 286). Tested on 0.5.127:
 * asked whether ten shots were ready, Arke judged the cuts from the contact sheet's middle frames,
 * and called three slow, dark shots stills because the export review gave them no motion figures.
 */
const describe = (name: string) => AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === name)!.description;

it("the contact sheet says a middle frame shows no cut, and how to see the cuts", () => {
  assert.match(describe("cut_contact_sheet"), /A middle frame shows no cut: to see the cuts, ask again with seams true/);
  assert.match(describe("cut_contact_sheet"), /One page is one image of the budget however many cuts it holds/);
  const inputs = AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === "cut_contact_sheet")!.inputSchema.properties as Record<string, unknown>;
  assert.deepEqual(inputs["seams"], { type: "boolean", default: false });
});

/*
 * On 2026-11-26 a scene was cut outside the Studio and its clips sat on the shelf. Both tools read
 * any film, but said to name an export, so Arke looked at eight frames of a three-shot clip
 * instead and placed a cut 1.1 s from where it was.
 */
it("the sheet and the review say they read any film, not only an export", () => {
  for (const name of ["cut_contact_sheet", "review_export"]) assert.match(describe(name), /Name any film: a finished export by its id \(from list_exports\), a take, or a video on the shelf/, name);
});

it("the export review says a shot with no motion figures is not proof of a still", () => {
  assert.match(describe("review_export"), /not proof of a still: look before saying a shot does not move/);
});

it("the export review directs the agent to cue frames and the isolated dialogue comparison", () => {
  assert.match(describe("review_export"), /caption_sheet/);
  assert.match(describe("review_export"), /dialogueSync/);
});

it("the export review tells the agent how to locate and check one visible mouth", () => {
  const tool = AGENT_MEDIA_TOOL_CATALOG.find(row => row.name === "review_export")!;
  assert.match(tool.description, /sample_video.*speaker’s mouth.*clipId from get_timeline/);
  assert.match(tool.description, /mouthSync compares motion in that box with changes in the isolated dialogue/);
  assert.match(tool.description, /Head and camera movement also count/);
  const mouth = tool.inputSchema.properties.mouth;
  assert.deepEqual(mouth.required, ["clipId", "region"]);
  assert.deepEqual(mouth.properties.region.required, ["x", "y", "width", "height"]);
  assert.equal(mouth.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ["source"]);
});

/*
 * Chapter 1's continuity faults were found on tiles of a stretch at one frame every 1.5 s, or two
 * to four a second round a join, made by a script outside the Studio (issue 3356).
 */
it("the contact sheet offers a scan at a fixed step, stamped with times, within the run's images", () => {
  const sheet = describe("cut_contact_sheet");
  assert.match(sheet, /To scan a stretch, ask for stepSec \(0\.1 to 60\) instead: a frame every stepSec seconds from the window's start/);
  assert.match(sheet, /labelled with its shot and its time to the hundredth/);
  assert.match(sheet, /a run's pictures hold about five such pages, and a scan that needs more than are left is refused before anything is read/);
  const inputs = AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === "cut_contact_sheet")!.inputSchema.properties as Record<string, unknown>;
  assert.deepEqual(inputs["stepSec"], { type: "number", minimum: .1, maximum: 60 });
});

/* A room that dropped under a line and a song that faded out early were found by a join check and a level profile (issue 3357). */
it("the export review gives the levels either side of every join, apart where the cut is known, and over time when asked", () => {
  const review = describe("review_export");
  assert.match(review, /for every join, the level \(RMS dBFS\) over the 0\.4 s before it and the 0\.4 s after/);
  assert.match(review, /each kind of sound as it was laid \(dialogue, the picture clips' own sound, ambience, music\)/);
  assert.match(review, /A film with no cut record is measured as its one mix: its dialogue, room and music cannot be told apart in it/);
  const inputs = AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === "review_export")!.inputSchema.properties as Record<string, unknown>;
  assert.deepEqual(inputs["levels"], { type: "object", properties: { stepSec: { type: "number", minimum: .05, maximum: 60 } }, required: ["stepSec"], additionalProperties: false });
});

it("the export review says an outside cut is held to its script's dialogue and the speech its action quotes (issue 3355)", () => {
  assert.match(describe("review_export"), /its script's dialogue and the speech quoted inside its action \(a quoted sign, text or title is not a line\); a script whose action quotes none is held to its shots' lines where they hold more/);
});

/*
 * What the speech tools say of how they read and what a read costs. On film sound they refused
 * almost every window, each refusal took one of the turn's four speech calls, and nothing told
 * Arke how many it had: it reviewed a scene deaf.
 */
it("the speech tools name the three ways a stretch is read, and that a refused or voiceless read uses no speech read", () => {
  const transcribe = describe("transcribe_audio"), review = describe("review_audio_content");
  for (const read of ["timed", "text-only", "silent"]) { assert.match(transcribe, new RegExp(`\\b${read}\\b`)); assert.match(review, new RegExp(`\\b${read}\\b`)); }
  assert.match(transcribe, /Sound outside the stretches is not read/); assert.match(transcribe, /No stretches means no voice was found/);
  assert.match(transcribe, /Four speech reads a run: a refused read, or one that finds no voice, uses none/);
  assert.match(review, /A refused read, or one that finds no voice, uses no speech read/);
  assert.match(transcribe, /Every media result and refusal says what remains of the run's speech, media, listening and image budgets/);
});

/*
 * A chapter of seventeen clips made apart was shown with people or props jumping at nine of its
 * sixteen joins and one person's hair three colours (issue 3451). A page of every cut did not say
 * which were joins, no read set one person's shots side by side, and clips made apart had left
 * air between lines that no finding counted.
 */
it("the contact sheet gives the joins alone, each with the key its verdict is filed by", () => {
  const sheet = describe("cut_contact_sheet");
  assert.match(sheet, /For the joins alone, ask an export of the cut as it stands \(the whole cut, or one stretch of it\) with seams and joins true/);
  assert.match(sheet, /not the cuts inside a take nor a cut to black/);
  assert.match(sheet, /file what each pair shows with production-join-verdicts, by its key/);
  const inputs = AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === "cut_contact_sheet")!.inputSchema.properties as Record<string, unknown>;
  assert.deepEqual(inputs["joins"], { type: "boolean", default: false });
});

it("the people sheet sets one person's shots side by side after their sheet picture, and says it detects nothing", () => {
  const sheet = describe("people_sheet");
  assert.match(sheet, /a frame from the middle of every shot that cites the character, from its accepted take or else its newest clip, in the scene's order/);
  assert.match(sheet, /after the character's own sheet picture, all at one size on one page image/);
  assert.match(sheet, /names the shots that have no clip to show, which are not on the page/);
  assert.match(sheet, /Nothing is detected, measured or cropped/);
  assert.deepEqual(AGENT_MEDIA_TOOL_CATALOG.find((tool) => tool.name === "people_sheet")!.inputSchema.required, ["productionId", "sceneId", "sheetId"]);
});

/* A chain of takes carried the first take's face, close to the woman's and not hers, and no look had her photo beside it (issue 3498). */
it("the take strip opens on each named person's photo, and asks whether each face is theirs", () => {
  const strip = describe("take_strip");
  assert.match(strip, /on one page image that opens on the main photo of each person the shot names, labelled with their name/);
  assert.match(strip, /thirty tiles at most with the photos/);
  assert.match(strip, /is each face its person's, against their photo/);
});

/* A parked car drove off past its side windows in half the takes carried from the one before, and nothing asked (issue 3500). */
it("the take strip ends on a band of a vehicle's windows or the frame's edges, and asks whether the world stays put", () => {
  const strip = describe("take_strip");
  assert.match(strip, /thirty tiles at most with the photos and the band/);
  assert.match(strip, /ends on a band: the same two boxes of the frame about a second apart, L then R, each crop numbered with its frame, a vehicle's side windows where the shot's place is one, else the frame's edges/);
  assert.match(strip, /does the world outside a window or behind the action stay put \(a parked car's street sliding past is not\)/);
  assert.match(strip, /the band's boxes are fixed/);
});

it("the export review counts the replies that wait, and says which lines it measures between", () => {
  assert.match(describe("review_export"), /A finding named Turns counts the replies that start more than 1\.2 s after the line before them ended \(the next line, by another named speaker, in the same scene\) and gives the longest wait and its time/);
});

it("video sampling says it samples what the image budget has left, and refuses without a media call when it has none", () => {
  assert.match(describe("sample_video"), /with fewer images left than asked for it samples as many as are left across the interval and says so, and with none left it refuses without using a media call/);
});
