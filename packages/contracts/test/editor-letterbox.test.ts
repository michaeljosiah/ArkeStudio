import assert from "node:assert/strict";
import { test } from "node:test";
import { applyTimelineCommands, buildFfmpegArgs, buildRenderPlan, canonicalJson, compileTrustedTimelineSteps, describeEditorRequestDigest, describeTimelineCommand, finishTrustedTimelineSteps,
  letterboxBarRows, letterboxFilters, ModelEditorRequestSchema, PRESETS, previewEditorRequest, productionExportFingerprint, ProductionTimelineSchema, redoTimelineHistory, TimelineCommandSchema,
  TimelineLetterboxSchema, timelinePictureLookFilters, timelineUsesCompositor, undoTimelineHistory, windowPlan, TIMELINE_EDITOR_COMMAND_GUIDE,
  type ProductionTimeline, type ReadinessWorld, type RenderPlan, type RenderPlanInput, type TimelineClipCommand, type TimelineLetterbox } from "../src/index.js";
import { NO_TEXT_EXPORT_PATHS, RENDER_PLAN_NO_TEXT_CASES, type RenderPlanNoTextCase } from "./fixtures/render-plan-no-text-cases.js";

/**
 * A letterbox over the whole film (SPEC-038 R-72..R-75): the record, the one command, the plan and
 * the bars the export draws. As with the look, the films are the ones `render-plan-no-text-cases.ts`
 * plans, which reach every way a picture is made: each is planned and encoded with bars and without,
 * and the difference has to be the bars and nothing else.
 */

/** The film's first chapter: 40 lines of 720, 60 of 1080. */
const CHAPTER: TimelineLetterbox = { height: 0.0556 }, WIDE: TimelineLetterbox = { height: 0.128 };
const caseNamed = (name: string): RenderPlanNoTextCase => { const found = RENDER_PLAN_NO_TEXT_CASES.find(row => row.name === name); assert.ok(found, name); return found; };
const ready = (entry: RenderPlanNoTextCase): ProductionTimeline | null => entry.args.timeline?.status === "ready" ? entry.args.timeline.timeline : null;
const plain = (): ProductionTimeline => ready(caseNamed("plain cut, review-cut"))!;
const bars = (value: TimelineLetterbox | null): TimelineClipCommand => ({ kind: "set-letterbox", letterbox: value });
const apply = (base: ProductionTimeline, ...commands: TimelineClipCommand[]) => applyTimelineCommands(base, commands, { effectAuthority: "human" });
const saved = (value: ProductionTimeline) => ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(value)));
const lastEntry = (value: ProductionTimeline) => { const entry = value.history.undo.at(-1); assert.ok(entry?.kind === "change"); return entry; };
const withBars = (entry: RenderPlanNoTextCase, value: TimelineLetterbox, extra: Partial<ProductionTimeline> = {}): RenderPlanInput =>
  ({ ...entry.args, timeline: { status: "ready", timeline: { ...ready(entry)!, letterbox: value, ...extra } } });
const planOf = (args: RenderPlanInput): RenderPlan => { const result = buildRenderPlan(args); if (!result.ok) throw new Error(result.reason); return result.plan; };

test("a letterbox is one bar height, a hundredth to a quarter of the frame, and a record holds it or no key at all", () => {
  for (const value of [CHAPTER, WIDE, { height: 0.01 }, { height: 0.25 }, { height: 40 / 720 }]) assert.equal(TimelineLetterboxSchema.safeParse(value).success, true, JSON.stringify(value));
  for (const wrong of [{}, { height: 0 }, { height: 0.009 }, { height: 0.26 }, { height: "0.05" }, { height: 0.05, colour: "black" }, null, 0.05]) {
    assert.equal(TimelineLetterboxSchema.safeParse(wrong).success, false, JSON.stringify(wrong));
  }
  assert.equal(TimelineCommandSchema.safeParse({ kind: "set-letterbox", letterbox: CHAPTER }).success, true);
  assert.equal(TimelineCommandSchema.safeParse({ kind: "set-letterbox", letterbox: null }).success, true, "null clears it");
  for (const wrong of [{ kind: "set-letterbox" }, { kind: "set-letterbox", letterbox: {} }, { kind: "set-letterbox", letterbox: CHAPTER, trackId: "tr_picture" }]) {
    assert.equal(TimelineCommandSchema.safeParse(wrong).success, false, JSON.stringify(wrong));
  }
  const raw = JSON.parse(JSON.stringify(plain()));
  assert.equal(ProductionTimelineSchema.safeParse({ ...raw, letterbox: CHAPTER }).success, true);
  for (const wrong of [{ letterbox: {} }, { letterbox: null }, { letterbox: { height: 0.5 } }]) {
    assert.equal(ProductionTimelineSchema.safeParse({ ...raw, ...wrong }).success, false, JSON.stringify(wrong));
  }
});

test("the command sets, changes and clears the bars, one action and one revision each, and touches no clip", () => {
  const base = plain();
  assert.equal("letterbox" in base, false);
  const boxed = apply(base, bars(CHAPTER));
  assert.deepEqual(boxed.letterbox, CHAPTER);
  assert.equal(boxed.revision, base.revision + 1);
  assert.deepEqual([boxed.tracks, boxed.mix], [base.tracks, base.mix]);
  assert.deepEqual([lastEntry(boxed).label, lastEntry(boxed).letterbox, lastEntry(boxed).clips, lastEntry(boxed).tracks], ["Set the letterbox to 5.56%", { before: null, after: CHAPTER }, [], []]);
  // A share asked for as a fraction is kept to a hundredth of a percent: 40 lines of 720 is the 5.56% a person types.
  const exact = apply(base, bars({ height: 40 / 720 }));
  assert.deepEqual(exact.letterbox, CHAPTER);
  const wider = apply(boxed, bars(WIDE));
  assert.deepEqual(lastEntry(wider).letterbox, { before: CHAPTER, after: WIDE });
  const cleared = apply(wider, bars(null));
  assert.equal("letterbox" in cleared, false, "cleared bars leave no key behind");
  assert.deepEqual([lastEntry(cleared).label, lastEntry(cleared).letterbox], ["Clear the letterbox", { before: WIDE, after: null }]);
  assert.deepEqual([bars(WIDE), bars(null)].map(describeTimelineCommand), ["Set the letterbox to 12.8%", "Clear the letterbox"]);
  for (const value of [boxed, exact, wider, cleared]) assert.equal(canonicalJson(saved(value)), canonicalJson(value));
  // Beside the look it is still one action, and the entry holds both.
  const finished = apply(base, bars(CHAPTER), { kind: "set-picture-look", look: { grain: "light" } });
  assert.deepEqual([finished.revision, lastEntry(finished).label, lastEntry(finished).letterbox, lastEntry(finished).pictureLook],
    [base.revision + 1, "2 edits", { before: null, after: CHAPTER }, { before: null, after: { grain: "light" } }]);
});

test("the bars the film already has, and clearing a film that has none, are no edit", () => {
  const base = plain(), boxed = apply(base, bars(CHAPTER));
  const outcome = (timeline: ProductionTimeline, ...commands: TimelineClipCommand[]) =>
    finishTrustedTimelineSteps(timeline, compileTrustedTimelineSteps(timeline, [{ id: "bars", authority: "human", commands }])).kind;
  assert.equal(outcome(base, bars(null)), "unchanged");
  assert.equal(outcome(boxed, bars(CHAPTER)), "unchanged");
  assert.equal(outcome(boxed, bars({ height: 0.05556 })), "unchanged", "a figure that rounds to the one it has");
  assert.equal(outcome(base, bars(CHAPTER), bars(null)), "unchanged", "set and cleared in one batch");
  assert.throws(() => apply(boxed, bars(CHAPTER)), /changes nothing/);
});

test("Undo and Redo restore the bars exactly, and a record whose bars are not where its history left them is refused", () => {
  const cleared = saved(apply(apply(apply(plain(), bars(CHAPTER)), bars(WIDE)), bars(null)));
  const back = [cleared];
  for (let step = 0; step < 3; step++) back.push(saved(undoTimelineHistory(back.at(-1)!)));
  assert.deepEqual(back.map(value => value.letterbox), [undefined, WIDE, CHAPTER, undefined]);
  assert.equal("letterbox" in back[3]!, false);
  const forward = [back[3]!];
  for (let step = 0; step < 3; step++) forward.push(saved(redoTimelineHistory(forward.at(-1)!)));
  assert.deepEqual(forward.map(value => value.letterbox), [undefined, CHAPTER, WIDE, undefined]);
  assert.equal(canonicalJson(forward[3]!.history), canonicalJson(cleared.history));
  const wide = back[1]!, { letterbox: _gone, ...stripped } = JSON.parse(JSON.stringify(wide));
  const refused = ProductionTimelineSchema.safeParse(stripped);
  assert.equal(refused.success, false);
  assert.match(refused.error!.issues.map(issue => issue.message).join(" "), /position for the letterbox/);
  assert.throws(() => undoTimelineHistory({ ...wide, letterbox: CHAPTER }), /not in its undo position for the letterbox/);
  assert.throws(() => redoTimelineHistory({ ...wide, letterbox: CHAPTER }), /not in its redo position for the letterbox/);
});

test("the plan carries the bars only when the film has them, and is otherwise the plan it was", () => {
  let recorded = 0;
  for (const entry of RENDER_PLAN_NO_TEXT_CASES) {
    const before = planOf(entry.args);
    assert.equal("letterbox" in before, false, entry.name);
    if (ready(entry) === null) continue;
    assert.deepEqual(planOf(withBars(entry, CHAPTER)), { ...before, letterbox: CHAPTER }, entry.name);
    recorded++;
  }
  assert.equal(recorded, RENDER_PLAN_NO_TEXT_CASES.length - 1);
  // Bars are laid over the picture, whichever renderer drew it: they are never the reason for the compositor.
  const cut = caseNamed("plain cut, review-cut");
  assert.equal(timelineUsesCompositor(apply(plain(), bars(CHAPTER))), false);
  assert.equal(planOf(withBars(cut, CHAPTER)).effectRender, undefined);
  const episode = planOf(withBars(caseNamed("everything, one episode, master"), WIDE));
  assert.deepEqual([episode.scope.kind, episode.letterbox], ["episode", WIDE]);
  assert.deepEqual(windowPlan(planOf(withBars(cut, CHAPTER)), 1, 2, { kind: "production" }).letterbox, CHAPTER);
});

test("each bar is an even number of rows, the same share of every frame: 40 of 720, 60 of 1080", () => {
  assert.deepEqual([720, 1080, 1920].map(height => letterboxBarRows(CHAPTER, height)), [40, 60, 106]);
  assert.deepEqual([720, 1080].map(height => letterboxBarRows(WIDE, height)), [92, 138]);
  for (let height = 100; height <= 2160; height += 37) for (const value of [0.01, 0.0556, 0.1, 0.25]) assert.equal(letterboxBarRows({ height: value }, height) % 2, 0, `${value} of ${height}`);
  assert.equal(letterboxBarRows({ height: 0.01 }, 90), 2, "never less than two rows");
  assert.equal(letterboxFilters(CHAPTER, 1920, 1080, "look", "letterbox"),
    "[look]drawbox=x=0:y=0:w=1920:h=60:color=black:t=fill,drawbox=x=0:y=1020:w=1920:h=60:color=black:t=fill[letterbox]");
});

test("the export draws the bars over the finished picture and its look, before the first subtitle, and asks for nothing else", () => {
  const { worldDir, outFile, slateFont } = NO_TEXT_EXPORT_PATHS;
  const argsOf = (entry: RenderPlanNoTextCase, plan: RenderPlan) => entry.effectAlpha === undefined
    ? buildFfmpegArgs(plan, worldDir, outFile, slateFont) : buildFfmpegArgs(plan, worldDir, outFile, slateFont, entry.effectAlpha);
  const reached = { burned: 0, composited: 0, cut: 0 };
  for (const entry of RENDER_PLAN_NO_TEXT_CASES) {
    const timeline = ready(entry);
    if (timeline === null) continue;
    const before = planOf(entry.args), plainArgs = argsOf(entry, before);
    const graphAt = plainArgs.indexOf("-filter_complex") + 1, mapAt = plainArgs.indexOf("-map") + 1, parts = plainArgs[graphAt]!.split(";");
    // The picture is whole where the first subtitle is drawn, or else where the sound begins.
    const subtitle = parts.findIndex(part => part.endsWith("[st0]")), sound = parts.findIndex(part => /^\[\d+:a\]/.test(part));
    const at = subtitle >= 0 ? subtitle : sound >= 0 ? sound : parts.length;
    const from = subtitle >= 0 ? /^\[([^\]]+)\]drawtext=/.exec(parts[subtitle]!)![1]! : plainArgs[mapAt]!.slice(1, -1);
    const size = PRESETS[entry.args.preset], bar = letterboxBarRows(CHAPTER, size.height);
    const drawn = (input: string) => `[${input}]drawbox=x=0:y=0:w=${size.width}:h=${bar}:color=black:t=fill,drawbox=x=0:y=${size.height - bar}:w=${size.width}:h=${bar}:color=black:t=fill[letterbox]`;
    const expected = (inserted: string[]) => {
      const args = [...plainArgs], rest = parts.slice(at);
      // The first subtitle is drawn on the bars, and the film is still mapped from the last of them.
      if (subtitle >= 0) rest[0] = rest[0]!.replace(`[${from}]drawtext=`, "[letterbox]drawtext=");
      else args[mapAt] = "[letterbox]";
      args[graphAt] = [...parts.slice(0, at), ...inserted, ...rest].join(";");
      return args;
    };
    assert.deepEqual(argsOf(entry, planOf(withBars(entry, CHAPTER))), expected([drawn(from)]), entry.name);
    // With a look, the bars come after it, so the grain never reaches them.
    const look = { grade: "film" as const, grain: "medium" as const };
    assert.deepEqual(argsOf(entry, planOf(withBars(entry, CHAPTER, { pictureLook: look }))),
      expected([...timelinePictureLookFilters(look, size.width, size.height, before.frameRate, from, "look"), drawn("look")]), `${entry.name}, with a look`);
    // Set and cleared again, the film is asked for exactly as it was before it had bars.
    assert.deepEqual(argsOf(entry, planOf({ ...entry.args, timeline: { status: "ready", timeline: apply(apply(timeline, bars(CHAPTER)), bars(null)) } })), plainArgs, entry.name);
    if (subtitle >= 0) reached.burned++;
    if (before.effectRender) reached.composited++; else reached.cut++;
  }
  assert.ok(reached.burned > 0 && reached.composited > 0 && reached.cut > 0, "burned-in subtitles, the compositor's picture and a plain cut are all among the films");
});

test("Arke may set the bars, the guide says how, and the card says it in figures", () => {
  assert.equal(ModelEditorRequestSchema.safeParse({ summary: "Letterbox the film", commands: [bars(CHAPTER)] }).success, true);
  assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /set-letterbox \(letterbox\)/);
  assert.match(TIMELINE_EDITOR_COMMAND_GUIDE, /0\.0556 is 40 lines of 720 and 60 of 1080/);
  const preview = previewEditorRequest(plain(), [bars(CHAPTER)]);
  assert.ok(preview.ok);
  assert.equal(preview.digest.letterbox, true);
  assert.deepEqual(preview.digest.effects, [{ label: "Set the letterbox", detail: "none -> 5.56% bars" }]);
  assert.deepEqual(describeEditorRequestDigest(preview.digest, 25), ["Changes the letterbox", "Story order unchanged"]);
  const cleared = previewEditorRequest(apply(plain(), bars(WIDE)), [bars(null)]);
  assert.ok(cleared.ok);
  assert.deepEqual(cleared.digest.effects, [{ label: "Clear the letterbox", detail: "12.8% bars -> none" }]);
});

test("an export made before the bars changed no longer stands for the film", () => {
  const world: ReadinessWorld = { meta: { worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC" }, sheets: [], props: [], artifacts: [], referenceKits: [] };
  const film = (timeline: ProductionTimeline) => productionExportFingerprint(world, { ...caseNamed("plain cut, review-cut").args.production, timeline: { status: "ready", timeline } });
  const base = plain(), boxed = apply(base, bars(CHAPTER));
  assert.notEqual(film(boxed), film(base));
  assert.notEqual(film(apply(boxed, bars(WIDE))), film(boxed));
  assert.equal(film(apply(boxed, bars(null))), film(base), "cleared, it is the film that was exported");
});
