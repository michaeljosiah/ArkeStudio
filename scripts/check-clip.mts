import { existsSync } from "node:fs";
import path from "node:path";
import { TAKE_CHECK_NAMES, type TakeCheck, type TakeCheckId } from "@arke-studio/contracts";
import { createAgentMediaTools } from "../packages/coordinator/src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../packages/coordinator/src/media/node-media-process.js";
import { askedPlaceStill, checkedWindow, clipEdgeLevel, judgeLight, measurePicture } from "../packages/coordinator/src/takes/checks.js";

// The Studio's after-take checks on any clip (issue 3503). A film's second chapter was made on
// another site's tools, because the Studio's paid video routes had no credit, and the checks run
// only on a take the Studio made: none ran on any of the chapter's takes, they were reviewed by eye
// and with one-off scripts, and a car that moves in a parked scene got through. This runs the
// bench's own measures (`measurePicture` and `judgeLight` in coordinator src/takes/checks.ts, at
// its frame rate, size and thresholds) on a file, and prints each item as the take's panel lists it.
//   npx tsx scripts/check-clip.mts CLIP [--camera "MOVEMENT WORDS"] [--still] [--nobody] [--line "THE WORDS"]
//     [--from S] [--to S] [--before CLIP] [--after CLIP] [--ffmpeg FFMPEG] [--json]
// --camera is the shot's movement words, as the bench reads them for the camera ("handheld",
// "locked off") and for whether the place stands still ("from the parked car"). --still says the
// place stands still whatever the words: the outside is then a fix where it slides, as it is for a
// shot whose words say parked. --nobody is a shot that names nobody, whose stillness is skipped.
// --from and --to read a range of the clip, as a board's segment is read; times are from --from.
// --before and --after are the clips either side in the cut: the light is held against the last
// frame of the one and the first of the other, as shots 1 and 3 beside this clip's 2. Without
// either the light is not measured: it is a step between shots, and a clip alone has none.
// The words, a voice nobody wrote and lip sync are not measured. The bench hears a take with the
// Studio's local recogniser, a Voxa process the app starts and holds a private key to, which a
// script cannot reach; --line is shown so the item says what it would have been held against.
// FFMPEG is the installed app's own (…\Programs\Arke Studio\resources\ffmpeg\ffmpeg.exe, with
// ffprobe beside it), found by itself when the app is installed: winget's build on PATH has crashed.
// The last line, with --json, is every measured item as the take's record would hold it.
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const valueOf = (name: string, what: string) => {
  const at = args.indexOf(name), value = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && (value === undefined || value.startsWith("--"))) throw Error(`${name} needs ${what}`);
  return value;
};
const VALUED = new Set(["--camera", "--line", "--from", "--to", "--before", "--after", "--ffmpeg"]);
const clip = args.find((arg, i) => !arg.startsWith("--") && !VALUED.has(args[i - 1] ?? ""));
if (!clip) throw Error("Usage: npx tsx scripts/check-clip.mts CLIP [--camera \"MOVEMENT WORDS\"] [--still] [--nobody] [--line \"THE WORDS\"] [--from S] [--to S] [--before CLIP] [--after CLIP] [--ffmpeg FFMPEG] [--json]");
const seconds = (name: string) => {
  const value = valueOf(name, "seconds");
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw Error(`${name} takes seconds, 0 or more`);
  return parsed;
};
const camera = valueOf("--camera", "the shot's movement words"), line = valueOf("--line", "the shot's words");
const from = seconds("--from") ?? 0, to = seconds("--to") ?? null;
if (to !== null && to <= from) throw Error("--to is after --from");

/** The installed app's FFmpeg, or the one named, with its ffprobe beside it; PATH's only when neither is there. */
function mediaTools() {
  const named = valueOf("--ffmpeg", "the path to ffmpeg.exe");
  const installed = process.env["LOCALAPPDATA"] ? path.join(process.env["LOCALAPPDATA"], "Programs", "Arke Studio", "resources", "ffmpeg", "ffmpeg.exe") : null;
  const ffmpeg = named ? path.resolve(named) : installed && existsSync(installed) ? installed : null;
  if (ffmpeg === null) console.error("The Arke Studio app's FFmpeg was not found; using ffmpeg and ffprobe from PATH, which has crashed on exports. Name one with --ffmpeg.");
  const ffprobe = ffmpeg === null ? "ffprobe" : path.join(path.dirname(ffmpeg), path.basename(ffmpeg).replace(/ffmpeg/i, "ffprobe"));
  return createAgentMediaTools(createNodeMediaProcessRunner({ ffmpeg: ffmpeg ?? "ffmpeg", ffprobe }));
}

const tools = mediaTools(), signal = new AbortController().signal, file = path.resolve(clip);
const inventory = await tools.probe(file, signal);
const video = inventory.streams.find((stream) => stream.kind === "video");
if (!video || inventory.durationSec === null || inventory.durationSec <= 0) throw Error(`${clip} has no picture to measure`);
const { start, stop } = checkedWindow({ startSec: from, endSec: to }, inventory.durationSec);
if (stop - start <= .2) throw Error("The range of the clip is too short to measure");

const placeStill = flag("--still") || askedPlaceStill([camera]);
const picture = await measurePicture(tools, file, video, start, stop, { movement: camera, named: !flag("--nobody"), placeStill }, signal);
const items: TakeCheck[] = [...picture.items];
const notMeasured: Array<{ id: TakeCheckId; why: string }> = [];
if (flag("--nobody")) notMeasured.push({ id: "stillness", why: "skipped: the shot names nobody" });

// The light, against the clips either side, read as the bench reads a neighbour's edge.
const before = valueOf("--before", "the clip before"), after = valueOf("--after", "the clip after");
const edge = async (other: string | undefined, which: "first" | "last") => (other === undefined ? null : clipEdgeLevel(tools, path.resolve(other), { startSec: 0, endSec: null }, which, signal));
const [last, first] = await Promise.all([edge(before, "last"), edge(after, "first")]);
const light = picture.level === null ? null : judgeLight(picture.level, last === null ? null : { number: 1, last }, first === null ? null : { number: 3, first });
if (light) items.push(light);
else notMeasured.push({ id: "light", why: before || after ? "not measured: the clip either side has no picture" : "not measured: no clip either side (--before, --after)" });

const heard = "not measured: the recogniser is the app's own";
notMeasured.push({ id: "words", why: line === undefined ? `${heard} (no --line given)` : `${heard} · line “${line.length > 40 ? `${line.slice(0, 39)}…` : line}”` },
  { id: "unwritten-voice", why: heard }, { id: "lip-sync", why: "not measured: no read sent to follow" });

const ORDER = Object.keys(TAKE_CHECK_NAMES) as TakeCheckId[];
items.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
const width = Math.max(...Object.values(TAKE_CHECK_NAMES).map((name) => name.length));
const range = from > 0 || to !== null ? ` · ${start.toFixed(1)} to ${stop.toFixed(1)} s, times from ${start.toFixed(1)} s` : "";
console.log(`${clip}${range}${placeStill ? " · place stands still" : ""}`);
console.log(`Checks · ${items.filter((item) => item.result === "pass").length} of ${items.length}`);
for (const item of items) console.log(`  ${item.result === "pass" ? "ok " : "fix"}  ${TAKE_CHECK_NAMES[item.id].padEnd(width)}  ${item.says}${item.endAtSec !== undefined ? ` (could end at ${item.endAtSec.toFixed(1)} s)` : ""}`);
for (const { id, why } of notMeasured.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))) console.log(`  --   ${TAKE_CHECK_NAMES[id].padEnd(width)}  ${why}`);
if (flag("--json")) console.log(JSON.stringify(items));
