import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { orderedShots, type WorldBundle } from "@arke-studio/contracts";
import { scanWorld } from "../../src/world/scan.js";
import { beforeShotNotes } from "../../src/world-chat/before-shot.js";
import { FIXTURE_WORLD } from "../world/helpers.js";

/** The before-the-shot checks a generation card carries (design turn 287), a line a shot with something to fix. */
describe("a generation card's before-the-shot notes", () => {
  async function world(edit: (shot: Record<string, unknown>) => Record<string, unknown>) {
    const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
    const production = scanned.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => orderedShots(candidate).length > 1)!;
    const shots = orderedShots(scene);
    const patched: WorldBundle = { ...scanned, productions: scanned.productions.map((candidate) => candidate.meta.id !== "saltlight" ? candidate : {
      ...candidate, meta: { ...candidate.meta, look: { camera: { kind: "handheld" } } },
      scenes: candidate.scenes.map((s) => s.id !== scene.id ? s : { ...s, defaults: undefined,
        shots: (s as { shots?: Array<Record<string, unknown>> }).shots?.map((shot) => shot["id"] === shots[1]!.id ? edit(shot) : shot) } as typeof s) }) };
    return { bundle: patched, sceneId: scene.id, first: shots[0]!.id, second: shots[1]!.id, secondNumber: shots[1]!.number };
  }

  it("names the shot by its number, as the scene shows it, and what it has to fix", async () => {
    const { bundle, sceneId, second, secondNumber } = await world((shot) => ({ ...shot, camera: "the camera is locked off" }));
    const [note] = beforeShotNotes(bundle, "saltlight", sceneId, [second], "video");
    assert.ok(note, "a shot with something to fix has a note");
    assert.notEqual(secondNumber, 2, "the fixture's numbers are not places in the list, so this tells them apart");
    assert.match(note!, new RegExp(`^Shot ${secondNumber} before it is made: `));
    assert.match(note!, /camera says locked off/);
    assert.match(note!, /light none named/);
  });

  it("asks a still only for its people and its light", async () => {
    const { bundle, sceneId, second } = await world((shot) => ({ ...shot, camera: "the camera is locked off" }));
    const [note] = beforeShotNotes(bundle, "saltlight", sceneId, [second], "image");
    assert.doesNotMatch(note ?? "", /camera|first frame|beat/);
    assert.match(note ?? "", /light none named/);
  });

  it("says when a shot that opens on the one before, as a reference, is seen from that shot's own set-up (issue 3450)", async () => {
    // The card carries what the bench's list would hold the press for: the second shot is read against the first.
    const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
    const scene = scanned.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => orderedShots(candidate).length > 1)!;
    const firstCamera = (orderedShots(scene)[0] as { camera?: string }).camera;
    const same = await world((shot) => ({ ...shot, camera: firstCamera, continuity: { openOnPrevious: true, clipsFrom: "references" } }));
    const [note] = beforeShotNotes(same.bundle, "saltlight", same.sceneId, [same.second], "video");
    assert.match(note ?? "", /new angle same angle as the shot before/);
    assert.doesNotMatch(beforeShotNotes(same.bundle, "saltlight", same.sceneId, [same.second], "image")[0] ?? "", /new angle/, "a still opens on nothing");
    const other = await world((shot) => ({ ...shot, camera: "From behind her, over her shoulder", continuity: { openOnPrevious: true, clipsFrom: "references" } }));
    assert.doesNotMatch(beforeShotNotes(other.bundle, "saltlight", other.sceneId, [other.second], "video")[0] ?? "", /new angle/);
    // A clip that opens on a true first frame is that frame, from that set-up: nothing to ask.
    const framed = await world((shot) => ({ ...shot, camera: firstCamera, continuity: { openOnPrevious: true } }));
    assert.doesNotMatch(beforeShotNotes(framed.bundle, "saltlight", framed.sceneId, [framed.second], "video")[0] ?? "", /new angle/);
  });

  it("says when a shot opens on a take whose faces nobody has checked (issue 3498)", async () => {
    // The first shot given a chosen take nobody has looked at: a clip that opens on its last frame carries faces nobody held to anyone's photo.
    const chosen = (made: Awaited<ReturnType<typeof world>>): WorldBundle => ({ ...made.bundle, productions: made.bundle.productions.map((candidate) => candidate.meta.id !== "saltlight" ? candidate
      : { ...candidate, selections: { ...candidate.selections, [made.first]: { acceptedTakeId: candidate.takes.find((take) => take.kind === "clip")!.id, trimInSec: 0 } } }) });
    const carried = await world((shot) => ({ ...shot, camera: "From behind her, over her shoulder", continuity: { openOnPrevious: true, clipsFrom: "references" } }));
    const [note] = beforeShotNotes(chosen(carried), "saltlight", carried.sceneId, [carried.second], "video");
    assert.match(note ?? "", /faces carries a take whose faces are not checked/);
    assert.doesNotMatch(beforeShotNotes(chosen(carried), "saltlight", carried.sceneId, [carried.second], "image")[0] ?? "", /faces/, "a still opens on nothing");
    // With no take chosen on the shot before there is nothing to carry yet, and a shot that does not open on it carries nothing.
    assert.doesNotMatch(beforeShotNotes(carried.bundle, "saltlight", carried.sceneId, [carried.second], "video")[0] ?? "", /faces/);
    const alone = await world((shot) => ({ ...shot, camera: "From behind her, over her shoulder" }));
    assert.doesNotMatch(beforeShotNotes(chosen(alone), "saltlight", alone.sceneId, [alone.second], "video")[0] ?? "", /faces/, "a shot that carries nothing");
  });

  it("says a clip's shot has no performance note, or tells someone to be still, and says neither of a still (issue 3449)", async () => {
    // A person in it, nothing of how they play it, and words that pin them where they stand.
    const pinned = (shot: Record<string, unknown>) => ({ ...shot, description: "@maren-kest at the rail. Her hands stay at her sides; she does not move." });
    const { bundle, sceneId, second } = await world(pinned);
    const [clip] = beforeShotNotes(bundle, "saltlight", sceneId, [second], "video");
    assert.match(clip!, /performance none/);
    assert.match(clip!, /stillness hands stay at her sides/);
    const [still] = beforeShotNotes(bundle, "saltlight", sceneId, [second], "image");
    assert.doesNotMatch(still ?? "", /performance|stillness/, "a still plays nothing");
    // Written as the craft asks, the card says nothing of either.
    const played = await world((shot) => ({ ...shot, description: "@maren-kest at the rail, turning her ring.", performance: "Maren wants to be wrong: her grip eases on the word." }));
    const [note] = beforeShotNotes(played.bundle, "saltlight", played.sceneId, [played.second], "video");
    assert.doesNotMatch(note ?? "", /performance|stillness/);
  });

  it("says nothing of a shot with nothing to fix, or one it cannot find", async () => {
    const { bundle, sceneId } = await world((shot) => shot);
    assert.deepEqual(beforeShotNotes(bundle, "saltlight", sceneId, ["sh_404"], "video"), []);
    assert.deepEqual(beforeShotNotes(bundle, "nowhere", sceneId, ["sh_12"], "video"), []);
  });
});
