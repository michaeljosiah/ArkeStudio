import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { animaticDecision, animaticDigest, captureAnimaticRange, latestAnimatic, retainedMediaPath,
  seedStoryPictureTimeline, ulid, type ClientMessage } from "@arke-studio/contracts";
import { approveAnimatic } from "../../src/productions/animatic-approval.js";
import { inspectTakeScore } from "../../src/productions/take-request.js";
import { happyWanBody } from "@arke-studio/contracts";
import { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { makeTempWorld } from "../world/helpers.js";

it("persists silent scene approval with media, fences edits and keeps the previous version on reopen (#3823)", async t => {
  const dir = await makeTempWorld();
  const root = join(dir, "productions", "saltlight");
  const sceneFile = join(root, "scenes", "04-the-verse-rises.json");
  const scene = JSON.parse(await readFile(sceneFile, "utf8"));
  scene.shots = [{ id: "sh_12", number: 12, title: "The gate", description: "Empty gate", durationSec: 4 }];
  delete scene.inherits;
  await writeFile(sceneFile, JSON.stringify(scene));
  const file = join(dir, "artifacts", "scene.png");
  const id = "ar_01J8G0000000000000000000ZX";
  const drawing = Buffer.from("approved scene picture");
  await writeFile(file, drawing);
  await writeFile(file + ".json", JSON.stringify({ id, kind: "image", file: "scene.png", hash: sha256(drawing),
    origin: { by: "user" }, links: [], created: "2026-08-01T00:00:00Z" }));
  await writeFile(join(root, "selections.json"), JSON.stringify({ sh_12: { trimInSec: 0, startFrameArtifactId: id } }));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const timeline = seedStoryPictureTimeline(production());
  const save = async () => {
    const base = production().timeline;
    await store.gateOp(() => store.commitUnserialised({ kind: "edit-timeline", source: "user", files: [{
      path: "productions/saltlight/timeline.json", content: JSON.stringify(timeline) + "\n",
      action: base?.status === "ready" ? "replace" : "create", baseHash: base?.status === "ready" ? base.hash! : null,
    }] }));
  };
  await save();
  const request = async () => {
    const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
    if (!cut.ok) throw new Error(cut.reason);
    const decision = animaticDecision(production(), cut.range);
    if (!decision.ok) throw new Error(decision.reason);
    return { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
      sceneId: "sc_04", expectedDigest: await animaticDigest(decision.snapshot),
      previousId: latestAnimatic(production(), "sc_04")?.requestId ?? null } satisfies ClientMessage;
  };
  const first = await request();
  await assert.rejects(approveAnimatic(store, { ...first, expectedDigest: sha256("changed") }), /changed/);
  await approveAnimatic(store, first);
  await approveAnimatic(store, first);
  assert.equal(production().animaticApprovals?.length, 1);
  await store.close();
  store = await WorldStore.open(dir);
  const saved = latestAnimatic(production(), "sc_04")!;
  assert.equal(saved.digest, first.expectedDigest);
  const copy = retainedMediaPath(saved, "artifacts/scene.png")!;
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
  if (!cut.ok) throw new Error(cut.reason);
  const inspection = { kind: "inspect-take-score", worldId: store.worldId, productionId: "saltlight",
    sceneId: "sc_04", approvalId: saved.requestId, requestId: ulid(), resolution: 720,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const plan = await inspectTakeScore(store, inspection);
  if (!plan.ok) throw new Error(plan.reason);
  assert.equal(plan.request.estimate.totalHundredths, 200);
  assert.equal(plan.request.estimate.balance, null);
  assert.equal(plan.request.inputImages[0]?.digest, sha256(drawing));
  assert.equal(plan.request.inputImages[0]?.bindings[0]?.path, copy);
  assert.match(plan.request.prompt, /<IMAGE1> composition for shot 12/);
  const body = happyWanBody(plan.request, digest => digest === sha256(drawing) ? "upload-id" : "");
  assert.deepEqual(body.inputImages, [{ name: "Image1", fileId: "upload-id" }]);
  assert.equal(body.prompt, plan.request.prompt);
  assert.ok(!JSON.stringify(body).includes(copy));
  assert.throws(() => happyWanBody(plan.request, () => ""), /Missing file/);
  const hd = await inspectTakeScore(store, { ...inspection, resolution: 1080 });
  assert.ok(hd.ok && hd.request.estimate.totalHundredths === 400 && hd.digest !== plan.digest);
  await writeFile(join(dir, copy), "changed copy");
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  await writeFile(join(dir, copy), drawing);
  timeline.revision++;
  timeline.mix.speechFirst = !timeline.mix.speechFirst;
  await save();
  const second = await request();
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  await writeFile(file, "different bytes");
  assert.deepEqual(await readFile(join(dir, copy)), drawing);
  await assert.rejects(approveAnimatic(store, second), /changed on disk/);
  await writeFile(file, drawing);
  await approveAnimatic(store, second);
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  assert.deepEqual(production().animaticApprovals?.map(entry => entry.digest), [first.expectedDigest, second.expectedDigest]);
  await assert.rejects(approveAnimatic(store, { ...second, requestId: ulid() }), /Another approval/);
});
