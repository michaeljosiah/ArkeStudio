import assert from "node:assert/strict";
import { test } from "node:test";
import { applyTimelineCommands, buildFfmpegArgs, buildRenderPlan, canonicalJson, compileTrustedTimelineSteps, describeEditorRequestDigest, describeTimelineCommand, finishTrustedTimelineSteps,
  ModelEditorRequestSchema, pictureMotionAt, pictureMotionWindow, pictureReframeFilters, pictureReframeWindow, pictureSourceWindow, previewEditorRequest, ProductionTimelineSchema,
  redoTimelineHistory, textLookForNewClip, TimelineCommandSchema, timelineUsesCompositor, undoTimelineHistory, TIMELINE_EDITOR_COMMAND_GUIDE,
  type ExportPlan, type PictureReframe, type ProductionTimeline, type RenderPictureLayer, type RenderPlanInput, type TimelineClipCommand } from "../src/index.js";
import { RENDER_PLAN_NO_TEXT_CASES } from "./fixtures/render-plan-no-text-cases.js";

/**
 * A picture clip reframed and mirrored (SPEC-038 R-67..R-71): the record, the two commands, the
 * window both executors take, and the filters the export asks FFmpeg for. The two real uses are
 * the film's first chapter's: a close enlarged 1.33 times from its top right corner, and a car shot
 * enlarged 1.5 times from its top left, a tenth of the way down, and mirrored.
 */

const STILL = "ar_01J8E0000000000000000000A1", FILM = "ar_01J8E0000000000000000000A3", SONG = "ar_01J8E0000000000000000000A4";
const CLOSE: PictureReframe = { zoom: 1.33, x: 1, y: 0 }, CAR: PictureReframe = { zoom: 1.5, x: 0, y: 0.1 };
const base = (): ProductionTimeline => {
  const record = ProductionTimelineSchema.parse({ schemaVersion: 1, revision: 0, frameRate: 24, tracks: [
    { id: "tr_picture", kind: "picture", name: "Picture", order: 0, muted: false, clips: [
      { id: "cl_close", startFrame: 0, durationFrames: 72, source: { kind: "artifact", artifactId: FILM, label: "Her close" } },
      { id: "cl_car", startFrame: 72, durationFrames: 72, source: { kind: "artifact", artifactId: FILM, label: "The car" } },
      { id: "cl_still", startFrame: 144, durationFrames: 48, source: { kind: "artifact", artifactId: STILL, label: "Still" } },
    ] },
    { id: "tr_music", kind: "audio", name: "Music", order: 1, muted: false, clips: [{ id: "cl_song", startFrame: 0, durationFrames: 192, source: { kind: "artifact", artifactId: SONG, label: "Song" } }] },
  ], history: { undo: [], redo: [] } });
  // A title beside them, as the Inspector places one.
  return applyTimelineCommands(record, [{ kind: "place", trackId: "tr_picture", clip: { id: "cl_title", startFrame: 192, durationFrames: 48, sourceInFrames: 0,
    source: { kind: "text", text: "Gold on Gold", label: "Gold on Gold", look: textLookForNewClip(record) } } }]);
};
const apply = (value: ProductionTimeline, ...commands: TimelineClipCommand[]) => applyTimelineCommands(value, commands, { effectAuthority: "human" });
const clip = (value: ProductionTimeline, id: string) => value.tracks.flatMap(track => track.clips).find(row => row.id === id)!;
const saved = (value: ProductionTimeline) => ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(value)));
const reframe = (clipId: string, value: PictureReframe | null): TimelineClipCommand => ({ kind: "set-clip-reframe", clipId: clipId as `cl_${string}`, reframe: value });
const mirror = (clipId: string, value: boolean): TimelineClipCommand => ({ kind: "set-clip-mirror", clipId: clipId as `cl_${string}`, mirror: value });
const lastEntry = (value: ProductionTimeline) => { const entry = value.history.undo.at(-1); assert.ok(entry?.kind === "change"); return entry; };

test("a reframe is a size over 1 and an anchor, each in hundredths, and a mirror is true or absent", () => {
  const raw = JSON.parse(JSON.stringify(base()));
  const withClip = (fields: Record<string, unknown>) => ({ ...raw, tracks: raw.tracks.map((track: { id: string; clips: Array<{ id: string }> }) => track.id !== "tr_picture" ? track
    : { ...track, clips: track.clips.map(row => row.id === "cl_close" ? { ...row, ...fields } : row) }) });
  for (const fields of [{ reframe: CLOSE }, { reframe: CAR }, { reframe: { zoom: 3, x: 0.5, y: 0.5 } }, { mirror: true }, { reframe: CAR, mirror: true }]) {
    assert.equal(ProductionTimelineSchema.safeParse(withClip(fields)).success, true, JSON.stringify(fields));
  }
  for (const fields of [{ reframe: { zoom: 1, x: 0, y: 0 } }, { reframe: { zoom: 3.01, x: 0, y: 0 } }, { reframe: { zoom: 1.333, x: 0, y: 0 } }, { reframe: { zoom: 1.5, x: 1.1, y: 0 } },
    { reframe: { zoom: 1.5, x: 0.125, y: 0 } }, { reframe: { zoom: 1.5, x: 0 } }, { reframe: { zoom: 1.5, x: 0, y: 0, angle: 3 } }, { mirror: false }, { reframe: null }]) {
    assert.equal(ProductionTimelineSchema.safeParse(withClip(fields)).success, false, JSON.stringify(fields));
  }
  // Sound has no frame to enlarge or turn over, and a title has none of its own.
  const song = { ...raw, tracks: raw.tracks.map((track: { id: string; clips: object[] }) => track.id === "tr_music" ? { ...track, clips: track.clips.map(row => ({ ...row, mirror: true })) } : track) };
  assert.match(ProductionTimelineSchema.safeParse(song).error!.issues.map(issue => issue.message).join(" "), /belong only to picture clips/);
  const title = { ...raw, tracks: raw.tracks.map((track: { id: string; clips: Array<{ id: string }> }) => ({ ...track, clips: track.clips.map(row => row.id === "cl_title" ? { ...row, reframe: CLOSE } : row) })) };
  assert.match(ProductionTimelineSchema.safeParse(title).error!.issues.map(issue => issue.message).join(" "), /Text has no reframe or mirror/);

  // A command may ask for any size from 1 and any anchor: they are written to hundredths.
  for (const value of [{ kind: "set-clip-reframe", clipId: "cl_close", reframe: { zoom: 1, x: 0.333, y: 0 } }, { kind: "set-clip-reframe", clipId: "cl_close", reframe: null },
    { kind: "set-clip-mirror", clipId: "cl_close", mirror: false }]) assert.equal(TimelineCommandSchema.safeParse(value).success, true, JSON.stringify(value));
  for (const value of [{ kind: "set-clip-reframe", clipId: "cl_close", reframe: { zoom: 0.9, x: 0, y: 0 } }, { kind: "set-clip-reframe", clipId: "cl_close" },
    { kind: "set-clip-mirror", clipId: "cl_close" }, { kind: "set-clip-mirror", clipId: "cl_close", mirror: "yes" }]) assert.equal(TimelineCommandSchema.safeParse(value).success, false, JSON.stringify(value));
});

test("the chapter's two reframes are set, changed and taken away, one revision and one Undo each, and nothing else moves", () => {
  const start = base();
  const close = apply(start, reframe("cl_close", CLOSE));
  assert.deepEqual(clip(close, "cl_close").reframe, CLOSE);
  assert.equal(close.revision, start.revision + 1);
  assert.deepEqual([lastEntry(close).label, lastEntry(close).clips.length], ["Reframe 1.33x from the top right", 1]);
  const car = apply(close, reframe("cl_car", CAR), mirror("cl_car", true));
  assert.deepEqual([clip(car, "cl_car").reframe, clip(car, "cl_car").mirror], [CAR, true]);
  assert.deepEqual([car.revision, lastEntry(car).label, lastEntry(car).clips.length], [close.revision + 1, "2 edits", 1]);
  // What a clip is and where it sits are untouched: only what it shows changes.
  const { reframe: _f, mirror: _m, ...rest } = clip(car, "cl_car");
  assert.deepEqual(rest, clip(start, "cl_car"));

  // Figures are written to hundredths, and a size that comes to 1 is the picture whole.
  const rounded = apply(car, reframe("cl_close", { zoom: 1.254, x: 0.996, y: 0.104 }));
  assert.equal(lastEntry(rounded).label, "Reframe 1.25x from 1, 0.1");
  assert.deepEqual(clip(rounded, "cl_close").reframe, { zoom: 1.25, x: 1, y: 0.1 });
  assert.throws(() => apply(car, reframe("cl_close", { zoom: 1.33, x: 1, y: 0.001 })), /changes nothing/, "the window it already has");
  const whole = apply(car, reframe("cl_close", { zoom: 1.004, x: 0.2, y: 0.2 }));
  assert.equal("reframe" in clip(whole, "cl_close"), false);
  assert.equal(lastEntry(whole).label, "Remove reframe");
  const unturned = apply(car, mirror("cl_car", false));
  assert.equal("mirror" in clip(unturned, "cl_car"), false);
  assert.throws(() => apply(unturned, mirror("cl_car", false)), /changes nothing/);
  assert.throws(() => apply(start, reframe("cl_close", null)), /changes nothing/);

  // Every record written reads back as itself, its history replayed against it.
  for (const value of [close, car, rounded, whole, unturned]) assert.equal(canonicalJson(saved(value)), canonicalJson(value));
  const back = undoTimelineHistory(saved(car));
  assert.equal("mirror" in clip(back, "cl_car"), false);
  assert.equal("reframe" in clip(back, "cl_car"), false);
  assert.deepEqual(clip(back, "cl_close").reframe, CLOSE);
  assert.deepEqual(clip(redoTimelineHistory(back), "cl_car"), clip(car, "cl_car"));
});

test("a title, a sound and a clip that is not there are refused by name", () => {
  const start = base();
  assert.throws(() => apply(start, reframe("cl_title", CLOSE)), /Text has no reframe or mirror/);
  assert.throws(() => apply(start, mirror("cl_title", true)), /Text has no reframe or mirror/);
  assert.throws(() => apply(start, reframe("cl_song", CLOSE)), /picture clip/);
  assert.throws(() => apply(start, mirror("cl_gone", true)), /picture clip/);
  // Placed whole on the wrong track, a reframe is refused as what it is.
  assert.throws(() => apply(start, { kind: "place", trackId: "tr_music", clip: { id: "cl_bed", startFrame: 0, durationFrames: 24, sourceInFrames: 0, reframe: CLOSE,
    source: { kind: "artifact", artifactId: SONG, label: "Bed" } } }), /Reframe and mirror belong to a picture on a Picture track/);
  const outcome = (value: ProductionTimeline, ...commands: TimelineClipCommand[]) =>
    finishTrustedTimelineSteps(value, compileTrustedTimelineSteps(value, [{ id: "frame", authority: "human", commands }])).kind;
  assert.equal(outcome(start, reframe("cl_close", CLOSE), reframe("cl_close", null)), "unchanged", "set and taken away in one batch");
  assert.equal(outcome(start, mirror("cl_close", true), mirror("cl_close", false)), "unchanged");
});

test("a split keeps the window and the mirror on both halves, and a duplicate and a trim carry them", () => {
  const framed = apply(base(), reframe("cl_car", CAR), mirror("cl_car", true));
  const cut = apply(framed, { kind: "split", clipId: "cl_car", atFrame: 100, newClipId: "cl_car2" });
  for (const id of ["cl_car", "cl_car2"]) assert.deepEqual([clip(cut, id).reframe, clip(cut, id).mirror], [CAR, true], id);
  const trimmed = apply(framed, { kind: "trim", clipId: "cl_car", edge: "end", deltaFrames: -12 });
  assert.deepEqual([clip(trimmed, "cl_car").reframe, clip(trimmed, "cl_car").mirror], [CAR, true]);
  const copied = apply(framed, { kind: "duplicate", clipId: "cl_car", newClipId: "cl_car3" });
  assert.deepEqual([clip(copied, "cl_car3").reframe, clip(copied, "cl_car3").mirror], [CAR, true]);
});

test("describes each command in a plain line", () => {
  assert.deepEqual([reframe("cl_close", CLOSE), reframe("cl_car", CAR), reframe("cl_car", { zoom: 2, x: 0.5, y: 0.5 }), reframe("cl_car", { zoom: 1.25, x: 0, y: 0.5 }),
    reframe("cl_car", { zoom: 1.6, x: 0.5, y: 1 }), reframe("cl_car", null), reframe("cl_car", { zoom: 1, x: 0, y: 0 }), mirror("cl_car", true), mirror("cl_car", false)].map(describeTimelineCommand),
  ["Reframe 1.33x from the top right", "Reframe 1.5x from 0, 0.1", "Reframe 2x from the centre", "Reframe 1.25x from the left", "Reframe 1.6x from the bottom",
    "Remove reframe", "Remove reframe", "Mirror the picture", "Remove mirror"]);
});

test("the window is the chapter's crop on whole pixels, and a move inside a mirrored picture is counted from the other side", () => {
  // `crop=iw/Z:ih/Z:(iw-iw/Z)*X:(ih-ih/Z)*Y`, each side rounded once: the top right keeps the last column.
  assert.deepEqual(pictureReframeWindow(CLOSE, 1280, 720), { x: 318, y: 0, width: 962, height: 541 });
  assert.deepEqual(pictureReframeWindow(CLOSE, 1920, 1080), { x: 476, y: 0, width: 1444, height: 812 });
  assert.deepEqual(pictureReframeWindow(CAR, 1280, 720), { x: 0, y: 24, width: 853, height: 480 });
  assert.deepEqual(pictureReframeWindow({ zoom: 2, x: 0.5, y: 0.5 }, 1000, 500), { x: 250, y: 125, width: 500, height: 250 });
  for (const [width, height] of [[1280, 720], [1920, 1080], [1081, 1921]] as const) {
    const right = pictureReframeWindow({ zoom: 1.37, x: 1, y: 1 }, width, height);
    assert.deepEqual([right.x + right.width, right.y + right.height], [width, height], `${width}x${height} keeps its far edges`);
  }
  // A still that drifts inside a reframe moves across the window, and across a mirrored one from its far side.
  const at = pictureMotionAt({ kind: "drift-left", amount: 0.25 }, 0);
  assert.deepEqual(pictureSourceWindow({}, at, 1000, 500), pictureMotionWindow(at, 1000, 500), "without a reframe the move is what it was");
  const corner = { zoom: 2, x: 1, y: 1 }, kept = pictureReframeWindow(corner, 1000, 500), moved = pictureMotionWindow(at, kept.width, kept.height);
  assert.deepEqual(kept, { x: 500, y: 250, width: 500, height: 250 });
  assert.deepEqual(pictureSourceWindow({ reframe: corner }, at, 1000, 500), { ...moved, x: 500 + moved.x, y: 250 + moved.y });
  // Drifting left starts at the window's left edge on screen, which in a mirrored picture is its right in the file.
  assert.deepEqual(pictureSourceWindow({ reframe: corner, mirror: true }, at, 1000, 500), { ...moved, x: 500 + kept.width - moved.x - moved.width, y: 250 + moved.y });
  assert.deepEqual(pictureSourceWindow({ reframe: CAR, mirror: true }, undefined, 1280, 720), pictureReframeWindow(CAR, 1280, 720), "a mirror alone moves no window");
});

const layer = (clipId: string, fields: Partial<RenderPictureLayer>): RenderPictureLayer => ({ clipId, trackId: "tr_picture", order: 0, kind: "media", label: clipId, path: `${clipId}.mp4`,
  still: false, startFrame: 0, endFrame: 48, sourceInSec: 0, sourceSize: { width: 1280, height: 720 }, fit: "contain", matte: "source-alpha", ...fields });
const graphOf = (pictures: RenderPictureLayer[]) => {
  const plan: ExportPlan = { preset: "review-cut", frameRate: 24, items: [], overlays: [], audio: [], totalSec: 2,
    effectRender: { rendererVersion: "software-rgba-v2", width: 1280, height: 720, frameRate: 24, startFrame: 0, endFrame: 48, effectLayers: [], issues: [], pictureLayers: pictures } };
  const args = buildFfmpegArgs(plan, "/world", "/film.mp4", "/font.ttf", []);
  const parts = args[args.indexOf("-filter_complex") + 1]!.split(";");
  // Each picture's own chain, by its input, in the order the layers were given; the ground is input 0.
  return pictures.map((_, index) => parts.find(part => part.startsWith(`[${index + 1}:v]`))!);
};
const CLOSE_CROP = "crop=w=round(iw/1.33):h=round(ih/1.33):x=round((iw-ow)*1):y=round((ih-oh)*0)";
const CAR_CROP = "crop=w=round(iw/1.5):h=round(ih/1.5):x=round((iw-ow)*0):y=round((ih-oh)*0.1)";

test("the export cuts the window from the picture's own frames and turns it, before anything scales it", () => {
  assert.equal(pictureReframeFilters({}), "");
  assert.equal(pictureReframeFilters({ reframe: CLOSE }), `${CLOSE_CROP},`);
  assert.equal(pictureReframeFilters({ reframe: CAR, mirror: true }), `${CAR_CROP},hflip,`, "crop, then the mirror");
  assert.equal(pictureReframeFilters({ mirror: true }), "hflip,");

  const [close, car, plain] = graphOf([layer("cl_close", { reframe: CLOSE }), layer("cl_car", { reframe: CAR, mirror: true, startFrame: 24 }), layer("cl_plain", { startFrame: 36 })]);
  assert.ok(close!.startsWith(`[1:v]format=gbrap,${CLOSE_CROP},scale=1280:720:flags=bilinear,setsar=1,settb=expr=1/1000000,setpts=PTS-STARTPTS-0.0001/TB,`), close);
  assert.ok(car!.startsWith(`[2:v]format=gbrap,${CAR_CROP},hflip,scale=1280:720:flags=bilinear,setsar=1,`), car);
  assert.ok(plain!.startsWith("[3:v]format=gbrap,scale=1280:720:flags=bilinear,setsar=1,"), "a clip with neither is asked for as it was");

  // Backwards, the frames are turned round first and cut after, as every other step of the picture is.
  const [reversed] = graphOf([layer("cl_back", { reframe: CLOSE, mirror: true, reverse: true })]);
  assert.ok(reversed!.includes(`,reverse,format=gbrap,${CLOSE_CROP},hflip,scale=1280:720:flags=bilinear,setsar=1,`), reversed);
  // A still that moves is cut and turned before it is read at twice the size for the move.
  const [moving] = graphOf([layer("cl_still", { still: true, path: "still.png", reframe: CAR, mirror: true, motion: { kind: "push-in", amount: 0.08 } })]);
  assert.ok(moving!.startsWith(`[1:v]format=gbrap,${CAR_CROP},hflip,scale=2560:1440:flags=bicubic,setsar=1,zoompan=`), moving);
});

const ready = (input: RenderPlanInput) => input.timeline?.status === "ready" ? input.timeline.timeline : null;

test("the plan's layer carries the window and the mirror, and either sends the film through the compositor", () => {
  const entry = RENDER_PLAN_NO_TEXT_CASES.find(row => row.name === "stacked cut with sound, master")!, timeline = ready(entry.args)!;
  assert.equal(timelineUsesCompositor(timeline), false, "a plain cut, before");
  const framed = apply(timeline, reframe("cl_insert", CLOSE), mirror("cl_plate", true));
  assert.equal(timelineUsesCompositor(framed), true);
  const result = buildRenderPlan({ ...entry.args, timeline: { status: "ready", timeline: framed } });
  assert.ok(result.ok);
  const layers = result.plan.effectRender!.pictureLayers;
  assert.deepEqual(layers.find(row => row.clipId === "cl_insert")!.reframe, CLOSE);
  assert.equal(layers.find(row => row.clipId === "cl_plate")!.mirror, true);
  assert.equal(layers.filter(row => row.reframe !== undefined || row.mirror !== undefined).length, 2, "only the clips that have them");
  assert.equal(timelineUsesCompositor(apply(timeline, mirror("cl_card", true))), true, "a mirror alone");
});

test("Arke may ask for both, the guide says how, and the card says what each clip will show", () => {
  assert.equal(ModelEditorRequestSchema.safeParse({ summary: "Frame out his wrist", commands: [reframe("cl_close", CLOSE), mirror("cl_car", true)] }).success, true);
  assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /set-clip-reframe \(clipId, reframe\)/);
  assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /set-clip-mirror \(clipId, mirror\)/);
  assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /\{zoom: 1\.33, x: 1, y: 0\} enlarges a third from the top right/);
  const preview = previewEditorRequest(base(), [reframe("cl_car", CAR), mirror("cl_car", true)]);
  assert.ok(preview.ok);
  assert.deepEqual(preview.digest.changed, ["The car"]);
  assert.match(preview.digest.effects[0]!.detail!, /-> tr_picture, frames 72-144, source 0-72, reframed 1\.5x from 0, 0\.1, mirrored$/);
  assert.deepEqual(describeEditorRequestDigest(preview.digest, 24), ["Changes 1: The car", "Range 3.0s – 6.0s", "Story order unchanged"]);
  assert.equal(previewEditorRequest(base(), [reframe("cl_title", CLOSE)]).ok, false, "refused before a card, as Accept would refuse it");
});
