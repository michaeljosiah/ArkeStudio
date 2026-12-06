import assert from "node:assert/strict";
import { test } from "node:test";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cutChecks, storyTimelineFingerprint, type JoinVerdictInput, type TimelineClipCommand } from "@arke-studio/contracts";
import { fileJoinVerdicts, JOIN_CHANGED, joinsNamed, savedCutJoins } from "../../src/productions/join-verdicts.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { WorldStateStaleError, WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/*
 * The verdicts on a cut's joins (issue 3451). A chapter of seventeen clips made apart went to its
 * owner with people or props jumping at nine of its sixteen joins: nothing made anyone look at a
 * join, and nothing kept what was seen. A verdict is filed beside the cut, counts for the cut's
 * Joins check, and stops counting when either side of its join is edited.
 */

const SH_12 = "tk_01J8F0000000000000000000B2", SH_13 = "tk_01J8D0000000000000000000D4";
const saltlight = (store: WorldStore) => store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
const joinsCheck = (store: WorldStore) => {
  const production = saltlight(store), timeline = production.timeline!;
  assert.equal(timeline.status, "ready");
  return cutChecks({ production, timeline: (timeline as { timeline: Parameters<typeof cutChecks>[0]["timeline"] }).timeline, artifacts: store.getBundle().artifacts }).find(item => item.id === "joins");
};
const edit = async (store: WorldStore, commands: TimelineClipCommand[]) => {
  const production = saltlight(store), revision = production.timeline?.status === "ready" ? production.timeline.timeline.revision : null;
  await applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: revision, sourceFingerprint: storyTimelineFingerprint(production), commands });
};

const take = (id: `cl_${string}`, takeId: string, startFrame: number, durationFrames: number, sourceInFrames: number, label: string, trackId: `tr_${string}` = "tr_picture"): TimelineClipCommand => ({ kind: "place", trackId,
  clip: { id, startFrame, durationFrames, sourceInFrames, source: { kind: "take", takeId: takeId as never, label } } });

/** Shot 12's take, a second clip of the same take, then shot 13's: two cuts, and one join between two made clips. */
async function cutOfTwoTakes() {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  await edit(store, [take("cl_rail", SH_12, 0, 48, 0, "Maren at the rail"), take("cl_rail_on", SH_12, 48, 24, 48, "Maren at the rail"), take("cl_lamps", SH_13, 72, 72, 0, "The lamps answer")]);
  return { dir, store };
}

/** The two takes turn about: three joins, each between two made clips. */
async function cutOfThreeJoins() {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  await edit(store, [take("cl_rail", SH_12, 0, 24, 0, "Maren at the rail"), take("cl_lamps", SH_13, 24, 24, 0, "The lamps answer"),
    take("cl_rail_back", SH_12, 48, 24, 24, "Maren at the rail"), take("cl_lamps_back", SH_13, 72, 24, 24, "The lamps answer")]);
  return { dir, store, file: join(dir, "productions/saltlight/join-verdicts.jsonl") };
}

test("a filed verdict counts for the cut's Joins check, the newest for a join standing; a cut inside one take is no join", async () => {
  const { dir, store } = await cutOfTwoTakes();
  const joins = savedCutJoins(saltlight(store));
  assert.deepEqual(joins.map(found => [found.cutFrame, found.before.clipId, found.after.clipId]), [[72, "cl_rail_on", "cl_lamps"]], "the cut at frame 48 is inside one take");
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_lamps"] });
  const key = joins[0]!.key;

  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", [{ key, verdict: "does-not-hold", note: "her coat is open, then buttoned" }], { by: "test", requestId: "rq_first" }), { filed: 1 });
  const filed = saltlight(store).joinVerdicts?.[key];
  assert.deepEqual([filed?.verdict, filed?.note, filed?.before.takeId, filed?.after.takeId, filed?.by], ["does-not-hold", "her coat is open, then buttoned", SH_12, SH_13, "test"]);
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 does not hold", clipIds: ["cl_lamps"] });
  // A card run again, as recovery may after a crash hid its first answer, files nothing more.
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", [{ key, verdict: "does-not-hold", note: "her coat is open, then buttoned" }], { by: "test", requestId: "rq_first" }), { filed: 0 });
  // Looked at again once the take was changed for one that matches: the newest verdict stands.
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", [{ key, verdict: "holds" }], { by: "test", requestId: "rq_second" }), { filed: 1 });
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "pass", says: "1 holds" });
  assert.equal((await readFile(join(dir, "productions/saltlight/join-verdicts.jsonl"), "utf8")).trim().split("\n").length, 2, "the record keeps both");
});

test("an edit to either side of a join puts it back: its verdict no longer counts, and a verdict for it is refused as stale", async () => {
  const { store } = await cutOfTwoTakes();
  const [before] = savedCutJoins(saltlight(store)), verdict: JoinVerdictInput[] = [{ key: before!.key, verdict: "holds" }];
  await fileJoinVerdicts(store, "saltlight", verdict, { by: "test", requestId: "rq_held" });
  assert.equal(joinsCheck(store)?.result, "pass");
  // The incoming clip's head is trimmed half a second: black lies between the two, which is no join, and a cut with none has no Joins check.
  await edit(store, [{ kind: "trim", clipId: "cl_lamps", edge: "start", deltaFrames: 12 }]);
  assert.deepEqual([savedCutJoins(saltlight(store)), joinsCheck(store)], [[], undefined]);
  // Closed up, another first frame meets the same last one.
  await edit(store, [{ kind: "move-to-frame", clipId: "cl_lamps", startFrame: 72 }]);
  const [after] = savedCutJoins(saltlight(store));
  assert.notEqual(after!.key, before!.key);
  assert.deepEqual([after!.before.frameSec, after!.after.frameSec > before!.after.frameSec], [before!.before.frameSec, true], "the outgoing side is the frame it was");
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_lamps"] });
  assert.equal(joinsNamed(saltlight(store), verdict), null);
  await assert.rejects(fileJoinVerdicts(store, "saltlight", verdict, { by: "test", requestId: "rq_late" }),
    (error: unknown) => error instanceof WorldStateStaleError && error.message === JOIN_CHANGED);
  assert.equal(Object.keys(saltlight(store).joinVerdicts ?? {}).length, 1, "nothing was filed for a join the cut no longer has");
  // Trimming the far end of either clip, or moving both, leaves the two frames that meet as they were.
  await fileJoinVerdicts(store, "saltlight", [{ key: after!.key, verdict: "deliberate" }], { by: "test", requestId: "rq_again" });
  await edit(store, [{ kind: "trim", clipId: "cl_lamps", edge: "end", deltaFrames: -12 }]);
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "pass", says: "1 deliberate" });
});

/*
 * A page of joins is taken from the export, which is the cut composited. A verdict keyed by the
 * two takes' frames alone went on counting after a clip over the join was taken away, and after
 * either clip was turned over: Joins passed for two pictures nobody had looked at (review of PR 3479).
 */
test("a clip laid over a join, or either clip turned over, puts the join back; as it was judged again, its verdict counts", async () => {
  const { store } = await cutOfTwoTakes();
  const [plain] = savedCutJoins(saltlight(store)), verdict: JoinVerdictInput[] = [{ key: plain!.key, verdict: "holds" }];
  await fileJoinVerdicts(store, "saltlight", verdict, { by: "test", requestId: "rq_plain" });
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "pass", says: "1 holds" });
  // An insert on an upper track from half a second before the join to half a second after: the export shows it at both frames.
  await edit(store, [{ kind: "add-track", trackId: "tr_over", trackKind: "picture", name: "Over" }, take("cl_over", SH_13, 60, 24, 0, "The lamps answer", "tr_over")]);
  const [covered] = savedCutJoins(saltlight(store));
  assert.notEqual(covered!.key, plain!.key);
  assert.deepEqual([covered!.before.frameSec, covered!.after.frameSec, covered!.before.picture?.over?.length, covered!.after.picture?.over?.length],
    [plain!.before.frameSec, plain!.after.frameSec, 1, 1], "the two takes' frames are the ones they were");
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_lamps"] });
  await assert.rejects(fileJoinVerdicts(store, "saltlight", verdict, { by: "test", requestId: "rq_stale" }),
    (error: unknown) => error instanceof WorldStateStaleError && error.message === JOIN_CHANGED);
  // Judged as the export now shows it, then the insert's far end trimmed: the same two pictures.
  await fileJoinVerdicts(store, "saltlight", [{ key: covered!.key, verdict: "deliberate" }], { by: "test", requestId: "rq_covered" });
  await edit(store, [{ kind: "trim", clipId: "cl_over", edge: "end", deltaFrames: -6 }]);
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "pass", says: "1 deliberate" });
  // Taken away, the cut plays the pair first judged, and that verdict is of it again.
  await edit(store, [{ kind: "delete", clipId: "cl_over" }]);
  assert.deepEqual([savedCutJoins(saltlight(store))[0]!.key, joinsCheck(store)?.says], [plain!.key, "1 holds"]);
  await edit(store, [{ kind: "set-clip-mirror", clipId: "cl_lamps", mirror: true }]);
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_lamps"] });
  await edit(store, [{ kind: "set-clip-mirror", clipId: "cl_lamps", mirror: false }]);
  assert.equal(joinsCheck(store)?.says, "1 holds");
});

/*
 * A card's lines are one append. Cut short, it can end on a whole line: the first verdicts kept,
 * the rest lost, and nothing torn for the repair check to see. The card run again was taken as
 * filed for having one line there, and answered that every join was filed (review of PR 3479).
 */
test("a card run again files only the verdicts whose own lines are missing, and none when all are there", async () => {
  const { store, file } = await cutOfThreeJoins();
  const [first, second, third] = savedCutJoins(saltlight(store));
  const card: JoinVerdictInput[] = [{ key: first!.key, verdict: "holds" }, { key: second!.key, verdict: "does-not-hold", note: "the lamp is lit, then dark" }, { key: third!.key, verdict: "deliberate" }];
  const lines = async () => (await readFile(file, "utf8")).split("\n").filter(Boolean);
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 3 });
  // Whole, it is filed once however often it is run.
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 0 });
  const whole = await lines();
  assert.deepEqual(whole.map(line => (JSON.parse(line) as { key: string }).key), [first!.key, second!.key, third!.key]);

  // The append as a crash could leave it: its first line, whole, and nothing after.
  await writeFile(file, `${whole[0]}\n`);
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 2 }, "the two that were lost");
  const mended = await lines();
  assert.equal(mended[0], whole[0], "the line that was there is left as it was");
  assert.deepEqual(mended.map(line => (JSON.parse(line) as { key: string; verdict: string }).verdict), ["holds", "does-not-hold", "deliberate"]);
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "fix", says: "1 does not hold", clipIds: ["cl_rail_back"] });
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 0 });
  assert.equal((await lines()).length, 3);

  // A card that looks twice at one join has two lines for it: one kept is one of them, not both.
  const twice: JoinVerdictInput[] = [{ key: second!.key, verdict: "deliberate" }, { key: second!.key, verdict: "holds" }];
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", twice, { by: "test", requestId: "rq_twice" }), { filed: 2 });
  await writeFile(file, `${(await lines()).slice(0, 4).join("\n")}\n`);
  assert.deepEqual(await fileJoinVerdicts(store, "saltlight", twice, { by: "test", requestId: "rq_twice" }), { filed: 1 });
  assert.equal(saltlight(store).joinVerdicts?.[second!.key]?.verdict, "holds", "the later of the two stands");
  assert.deepEqual(joinsCheck(store), { id: "joins", result: "pass", says: "2 hold · 1 deliberate" });
});

test("the record is a file of its own that the scan's manifest never holds, so a build from before it opens the world", async () => {
  const { dir, store } = await cutOfTwoTakes();
  const [found] = savedCutJoins(saltlight(store));
  await fileJoinVerdicts(store, "saltlight", [{ key: found!.key, verdict: "holds" }], { by: "test", requestId: "rq_manifest" });
  /*
   * A path in the scan state that a later scan does not find reads as a file deleted by hand, and
   * that holds every write until it is adopted. An older build's scan does not look for this file.
   */
  assert.doesNotMatch(await readFile(join(dir, ".index/scan-state.json"), "utf8"), /join-verdicts/);
  await store.close();
  const again = await WorldStore.open(dir); closeOnCleanup(() => again.close());
  assert.deepEqual(again.getBundle().externalEdits, []);
  assert.equal(saltlight(again).joinVerdicts?.[found!.key]?.verdict, "holds", "read again when the world opens");
  // A torn last line is said as a problem and never glued to the next record.
  await appendFile(join(dir, "productions/saltlight/join-verdicts.jsonl"), "{\"schemaVersion\":1");
  await assert.rejects(fileJoinVerdicts(again, "saltlight", [{ key: found!.key, verdict: "deliberate" }], { by: "test", requestId: "rq_torn" }), /need repair/);
  assert.ok(again.getBundle().problems.some(problem => problem.path === "productions/saltlight/join-verdicts.jsonl"), "the scan names the file");
  assert.equal(saltlight(again).joinVerdicts?.[found!.key]?.verdict, "holds", "valid records remain");
});
