import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { currentTakeLook, takeLookKey, type TakeLookInput } from "@arke-studio/contracts";
import { fileTakeLooks, TAKE_LOOK_CHANGED, takesLooked } from "../../src/productions/take-looks.js";
import { setTrim } from "../../src/takes/review.js";
import { takesFence } from "../../src/world-chat/target-reads.js";
import { WorldStateStaleError, WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/*
 * What was seen of a take's acting (issue 3452). A man stood motionless for seven seconds while the
 * woman opposite spoke and a hurt line was played smiling, after every take had passed its checks:
 * nothing set the take beside what its shot asked, and nothing kept it when someone did. A look is
 * filed beside the take, rides with it, and stops counting once the take is trimmed again or its
 * shot's performance note changes.
 */

const sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const RAIL = "tk_01M8VEWS0000000000000000R1", LAMPS = "tk_01M8VEWS0000000000000000M1";
const SCENE = "productions/saltlight/scenes/04-the-verse-rises.json";
const saltlight = (store: WorldStore) => store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
const takeOf = (store: WorldStore, id: string) => saltlight(store).takes.find(take => take.id === id)!;

/** Shot 12's take, chosen, and shot 13's, each a clip of its own with its media's hash. */
async function twoTakes() {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
  const rail = Buffer.from("RAIL looked at"), lamps = Buffer.from("LAMPS looked at");
  const selectionsRaw = await readFile(join(dir, "productions/saltlight/selections.json")), selections = JSON.parse(selectionsRaw.toString("utf8"));
  const file = (id: string, shotId: string, bytes: Buffer) => [
    { path: `productions/saltlight/takes/${id}/take.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ ...base, id, coversShots: [shotId], mediaHash: sha(bytes) }) },
    { path: `productions/saltlight/takes/${id}/clip.mp4`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: bytes.toString("base64") }];
  await store.commit({ kind: "media-fixture", source: "test", files: [...file(RAIL, "sh_12", rail), ...file(LAMPS, "sh_13", lamps),
    { path: "productions/saltlight/selections.json", action: "replace", baseHash: sha(selectionsRaw), content: JSON.stringify({ ...selections, sh_12: { ...selections.sh_12, acceptedTakeId: RAIL } }) }] });
  return { dir, store, file: join(dir, "productions/saltlight/take-looks.jsonl") };
}

const look = (key: string, performance: TakeLookInput["performance"] = { answer: "does-not-play", note: "smiles through the hurt line" }): TakeLookInput =>
  ({ key, performance, presence: { answer: "not-throughout", note: "she fades in at 1.6 s" }, places: { answer: "as-placed" }, likeness: { answer: "matches" },
    set: { answer: "holds" }, light: { answer: "holds" }, camera: { answer: "as-written" } });

test("a filed look stands beside its take, and stops counting once the take is trimmed again or its performance note changes", async () => {
  const { store } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!, fenced = takesFence(saltlight(store));
  assert.match(key, /^tl_[0-9a-f]{16}$/);
  assert.deepEqual(await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_first" }), { filed: 1 });
  // A look is a judgement of the take, not a change to the takes a card acts on: an accept put up beside it stays current.
  assert.equal(takesFence(saltlight(store)), fenced);
  const filed = currentTakeLook(saltlight(store), takeOf(store, RAIL))!;
  assert.deepEqual([filed.performance, filed.presence.answer, filed.takeId, filed.shotId, filed.trimInSec, filed.by],
    [{ answer: "does-not-play", note: "smiles through the hurt line" }, "not-throughout", RAIL, "sh_12", 0, "test"]);
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, LAMPS)), null, "a take nobody looked at has none");
  // A card run again, as recovery may after a crash hid its first answer, files nothing more.
  assert.deepEqual(await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_first" }), { filed: 0 });

  // Trimmed, its shot plays from two seconds in: the person missing before then is no longer missing, so the look is of another take.
  await setTrim(store, saltlight(store), { shotId: "sh_12", trimInSec: 2 });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL)), null);
  assert.equal(takesLooked(saltlight(store), [look(key)]), null);
  await assert.rejects(fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_late" }),
    (error: unknown) => error instanceof WorldStateStaleError && error.message === TAKE_LOOK_CHANGED);
  // Put back as it was, it is the take that was looked at, with its look.
  await setTrim(store, saltlight(store), { shotId: "sh_12", trimInSec: 0 });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL))?.performance.answer, "does-not-play");

  // A new performance note asks for something else: what the take played against the old one is not an answer to it.
  const raw = await readFile(join(store.dir, SCENE)), scene = JSON.parse(raw.toString("utf8"));
  scene.shots = scene.shots.map((shot: { id: string }) => (shot.id === "sh_12" ? { ...shot, performance: "She wants him gone and will not say so; on 'listen' her grip on the rail loosens." } : shot));
  await store.commit({ kind: "media-fixture", source: "test", files: [{ path: SCENE, action: "replace", baseHash: sha(raw), content: JSON.stringify(scene, null, 2) }] });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL)), null);
  const again = takeLookKey(saltlight(store), takeOf(store, RAIL))!;
  assert.notEqual(again, key);
  await fileTakeLooks(store, "saltlight", [look(again, { answer: "plays" })], { by: "test", requestId: "rq_again" });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL))?.performance.answer, "plays");
});

/*
 * The strip gives the shot's camera words and who it names to judge the camera and presence by. Keyed
 * on the note alone, "As written" stood after the camera words were changed, and a card put up before
 * the edit still filed it (review of PR 3495).
 */
test("a look stops counting once the camera words or who the shot names change, and a card put up before is stale", async () => {
  const { store } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!;
  await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_camera" });
  const edit = async (change: Record<string, unknown>) => {
    const raw = await readFile(join(store.dir, SCENE)), scene = JSON.parse(raw.toString("utf8"));
    scene.shots = scene.shots.map((shot: { id: string }) => (shot.id === "sh_12" ? { ...shot, ...change } : shot));
    await store.commit({ kind: "media-fixture", source: "test", files: [{ path: SCENE, action: "replace", baseHash: sha(raw), content: JSON.stringify(scene, null, 2) }] });
  };
  await edit({ camera: "Locked off, through the windscreen; no push-in." });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL)), null, "the camera is held to other words now");
  assert.equal(takesLooked(saltlight(store), [look(key)]), null);
  await assert.rejects(fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_stale" }),
    (error: unknown) => error instanceof WorldStateStaleError && error.message === TAKE_LOOK_CHANGED);
  const camera = takeLookKey(saltlight(store), takeOf(store, RAIL))!;
  await fileTakeLooks(store, "saltlight", [look(camera)], { by: "test", requestId: "rq_camera_again" });
  await edit({ description: "@maren-kest and @bray-half-hitch at the rail of @the-vigil." });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL)), null, "someone else is named now");
});

/*
 * Places (issue 3496): a driver carried in behind the wheel sat in front of the dashboard facing backwards,
 * and the look had nothing to say it with. A look now answers where each person is, against the shot's
 * whereabouts, and a look filed before reads as not having answered.
 */
test("a look files a person out of place, stops counting when the whereabouts change, and an older look reads unanswered", async () => {
  const { store, file } = await twoTakes();
  // A line as a build before places filed it, for the shot as it stood then: read, with no places answer.
  const before = takeLookKey(saltlight(store), takeOf(store, RAIL))!, { places: _, likeness: __, set: ___, ...older } = look(before);
  await writeFile(file, `${JSON.stringify({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", takeId: RAIL, shotId: "sh_12",
    sourceHash: takeOf(store, RAIL).mediaHash, trimInSec: 0, ...older, by: "test", requestId: "rq_older" })}\n`);
  await store.close();
  const reopened = await WorldStore.open(store.dir); closeOnCleanup(() => reopened.close());
  const old = currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL))!;
  assert.equal(old.places, undefined);
  assert.equal(old.presence.answer, "not-throughout");
  assert.deepEqual(reopened.getBundle().problems.filter(problem => problem.path.endsWith("take-looks.jsonl")), []);

  const raw = await readFile(join(reopened.dir, SCENE)), scene = JSON.parse(raw.toString("utf8"));
  scene.shots = scene.shots.map((shot: { id: string }) => (shot.id === "sh_12" ? { ...shot, whereabouts: { opens: "@maren-kest at the rail, the lamp in her hand" } } : shot));
  await reopened.commit({ kind: "media-fixture", source: "test", files: [{ path: SCENE, action: "replace", baseHash: sha(raw), content: JSON.stringify(scene, null, 2) }] });
  assert.equal(currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL)), null, "held to where the shot now puts her");
  await assert.rejects(fileTakeLooks(reopened, "saltlight", [look(before)], { by: "test", requestId: "rq_stale_places" }),
    (error: unknown) => error instanceof WorldStateStaleError && error.message === TAKE_LOOK_CHANGED);
  const placed = takeLookKey(saltlight(reopened), takeOf(reopened, RAIL))!;
  await fileTakeLooks(reopened, "saltlight", [{ ...look(placed), places: { answer: "not-as-placed", note: "Maren is at the wheelhouse door, not the rail" } }], { by: "test", requestId: "rq_places" });
  assert.deepEqual(currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL))?.places, { answer: "not-as-placed", note: "Maren is at the wheelhouse door, not the rail" });
});

/*
 * Likeness (issue 3498): a chain of takes, each opening on the last frame of the one before, carried
 * the first take's face, close to the woman's and not hers, into every take after it. A look now says
 * whether each face is its person's, and a look filed before reads as not having answered.
 */
test("a look files a face that is not its person's with whose and what differs, and an older look reads unanswered for it", async () => {
  const { store, file } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!, { likeness: _, set: __, ...older } = look(key);
  // A line as PR 3497's build filed it: places answered, likeness and the set not yet asked.
  await writeFile(file, `${JSON.stringify({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", takeId: RAIL, shotId: "sh_12",
    sourceHash: takeOf(store, RAIL).mediaHash, trimInSec: 0, ...older, by: "test", requestId: "rq_places_only" })}\n`);
  await store.close();
  const reopened = await WorldStore.open(store.dir); closeOnCleanup(() => reopened.close());
  const old = currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL))!;
  assert.deepEqual([old.likeness, old.places?.answer], [undefined, "as-placed"], "it stands, with likeness unanswered");
  assert.deepEqual(reopened.getBundle().problems.filter(problem => problem.path.endsWith("take-looks.jsonl")), []);

  // Looked at again with the person's photo beside the frames: the newest line for the key stands.
  const unlike = { answer: "does-not-match" as const, note: "Maren's jaw is wider and her eyes set closer than her photo" };
  await assert.rejects(fileTakeLooks(reopened, "saltlight", [{ ...look(key), likeness: { answer: "does-not-match" } } as TakeLookInput], { by: "test", requestId: "rq_no_note" }),
    /whose face is not their main photo's/);
  assert.deepEqual(await fileTakeLooks(reopened, "saltlight", [{ ...look(key), likeness: unlike }], { by: "test", requestId: "rq_likeness" }), { filed: 1 });
  assert.deepEqual(currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL), reopened.getBundle())?.likeness, unlike);
  // Filed with the photo each face was held against: the strip's, as the kit names it.
  assert.deepEqual(currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL))?.likenessPhotos, { "maren-kest": "head-front.png" });
});

/*
 * The set (issue 3500): a dozen takes in a car parked by a creek, and about half of those carried from
 * the take before came back with the street sliding past the side windows while the two inside talked
 * as if parked. A look now says whether the world outside a window or behind the action stays put, and
 * a look filed before reads as not having answered.
 */
test("a look files a world that moves with what moved and when, and an older look reads unanswered for it", async () => {
  const { store, file } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!, { set: _, ...older } = look(key);
  // A line as PR 3499's build filed it: likeness answered against her photo, the set not yet asked.
  await writeFile(file, `${JSON.stringify({ schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", takeId: RAIL, shotId: "sh_12",
    sourceHash: takeOf(store, RAIL).mediaHash, trimInSec: 0, ...older, likenessPhotos: { "maren-kest": "head-front.png" }, by: "test", requestId: "rq_likeness_only" })}\n`);
  await store.close();
  const reopened = await WorldStore.open(store.dir); closeOnCleanup(() => reopened.close());
  const old = currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL), reopened.getBundle())!;
  assert.deepEqual([old.set, old.likeness?.answer], [undefined, "matches"], "it stands, with the set unanswered");
  assert.deepEqual(reopened.getBundle().problems.filter(problem => problem.path.endsWith("take-looks.jsonl")), []);

  // Looked at again with the band under the frames: the street slides past, and the newest line for the key stands.
  const moved = { answer: "moves" as const, note: "kerb, lamp posts and houses slide past the side windows from 1.5 s" };
  await assert.rejects(fileTakeLooks(reopened, "saltlight", [{ ...look(key), set: { answer: "moves" } } as TakeLookInput], { by: "test", requestId: "rq_no_note" }),
    /what moved outside or behind the action, and when/);
  assert.deepEqual(await fileTakeLooks(reopened, "saltlight", [{ ...look(key), set: moved }], { by: "test", requestId: "rq_set" }), { filed: 1 });
  assert.deepEqual(currentTakeLook(saltlight(reopened), takeOf(reopened, RAIL), reopened.getBundle())?.set, moved);
  const lines = (await readFile(file, "utf8")).trim().split("\n");
  assert.deepEqual([lines.length, JSON.parse(lines[1]!).set], [2, moved], "a line beside the older one, never over it");
});

/*
 * A likeness answer is of the faces against the photos the strip showed (review of PR 3499). Maren's
 * main photo replaced, nobody has held the take against the new one: the answer stops counting and
 * the rest of the look stands.
 */
test("a likeness answer stops counting once a main photo it was judged against is replaced, and the rest of the look stands", async () => {
  const { store } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!;
  await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_photo" });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL), store.getBundle())?.likeness?.answer, "matches");
  const kitPath = join(store.dir, "references/maren-kest/kit.json"), raw = await readFile(kitPath), kit = JSON.parse(raw.toString("utf8"));
  await store.commit({ kind: "media-fixture", source: "test", files: [{ path: "references/maren-kest/kit.json", action: "replace", baseHash: sha(raw),
    content: JSON.stringify({ ...kit, mainPhoto: { ...kit.mainPhoto, file: "takes/tk_01M8PH0T0000000000000000P1/main-photo-1.png", source: "upload" } }) }] });
  const now = currentTakeLook(saltlight(store), takeOf(store, RAIL), store.getBundle())!;
  assert.equal(now.likeness, undefined, "held against a photo that is no longer hers");
  assert.deepEqual([now.performance, now.places, now.key], [look(key).performance, { answer: "as-placed" }, key], "the rest stands, under the same key");
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL))?.likeness?.answer, "matches", "the record itself is unchanged");
  // Looked at again against the new photo, it counts.
  await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_photo_again" });
  assert.equal(currentTakeLook(saltlight(store), takeOf(store, RAIL), store.getBundle())?.likeness?.answer, "matches");
});

test("a card run again files only the looks whose own lines are missing", async () => {
  const { store, file } = await twoTakes();
  const keys = [RAIL, LAMPS].map(id => takeLookKey(saltlight(store), takeOf(store, id))!);
  const card = keys.map(key => look(key));
  assert.deepEqual(await fileTakeLooks(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 2 });
  const whole = (await readFile(file, "utf8")).split("\n").filter(Boolean);
  // The append as a crash could leave it: its first line, whole, and nothing after.
  await writeFile(file, `${whole[0]}\n`);
  assert.deepEqual(await fileTakeLooks(store, "saltlight", card, { by: "test", requestId: "rq_card" }), { filed: 1 }, "the one that was lost");
  const mended = (await readFile(file, "utf8")).split("\n").filter(Boolean);
  assert.deepEqual([mended.length, mended[0]], [2, whole[0]]);
  assert.ok(currentTakeLook(saltlight(store), takeOf(store, LAMPS)));
});

test("the record is a file of its own that the scan's manifest never holds, so a build from before it opens the world", async () => {
  const { dir, store, file } = await twoTakes();
  const key = takeLookKey(saltlight(store), takeOf(store, RAIL))!;
  await fileTakeLooks(store, "saltlight", [look(key)], { by: "test", requestId: "rq_manifest" });
  assert.doesNotMatch(await readFile(join(dir, ".index/scan-state.json"), "utf8"), /take-looks/);
  await store.close();
  const again = await WorldStore.open(dir); closeOnCleanup(() => again.close());
  assert.deepEqual(again.getBundle().externalEdits, []);
  assert.equal(currentTakeLook(saltlight(again), takeOf(again, RAIL))?.presence.note, "she fades in at 1.6 s", "read again when the world opens");
  // A torn last line is said as a problem and never glued to the next record.
  await appendFile(file, "{\"schemaVersion\":1");
  await assert.rejects(fileTakeLooks(again, "saltlight", [look(key)], { by: "test", requestId: "rq_torn" }), /need repair/);
  assert.ok(again.getBundle().problems.some(problem => problem.path === "productions/saltlight/take-looks.jsonl"), "the scan names the file");
  assert.ok(currentTakeLook(saltlight(again), takeOf(again, RAIL)), "valid records remain");
});
