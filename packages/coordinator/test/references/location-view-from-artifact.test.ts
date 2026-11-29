import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ArtifactSidecar, ClientMessage, DomainEvent, ReferenceKit } from "@arke-studio/contracts";
import { fileArtifact, retireArtifact } from "../../src/artifacts/filing.js";
import { Coordinator } from "../../src/coordinator.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { tempDir } from "../tmp.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * A location view from a picture already filed in the world (issue 3372).
 *
 * The owner, away from the computer, had the house's pictures in the world — dropped into a
 * conversation and filed — and three places that needed them as establishing views. Upload opens a
 * dialog on the computer, so there was no way in. These tests build the coordinator with no host
 * picker at all, which is what a paired phone's request meets.
 */

const CLOCK = "2026-11-29T12:00:00.000Z";
const NO_SUCH_ARTIFACT = "ar_01J8G0000000000000000000ZZ";

async function harness() {
  const { root, worldDir } = await makeTempRoot();
  const provider = new FsWorldProvider(root, { clock: () => CLOCK });
  await provider.loadWorld(WORLD_ID);
  const events: DomainEvent[] = [];
  const coordinator = new Coordinator({
    provider,
    adapter: null,
    changeLogPath: join(root, "logs", "changes.jsonl"),
    appVersion: "test",
    observeEvent: (event) => events.push(event),
  });
  const store = provider.openStore()!;
  /** A file filed into the world's shelf the way a conversation's drop files it. */
  const file = async (name: string, bytes: Uint8Array | string): Promise<ArtifactSidecar> => {
    const source = join(await tempDir("arke-filed-"), name);
    await writeFile(source, bytes);
    const outcome = await fileArtifact(store, { sourcePath: source });
    assert.equal(outcome.outcome, "filed");
    return (outcome as Extract<typeof outcome, { outcome: "filed" }>).artifact;
  };
  const send = (msg: ClientMessage) => coordinator.dispatch(msg);
  const reports = () => events.filter((event): event is Extract<DomainEvent, { type: "location-view.upload" }> => event.type === "location-view.upload");
  const viewTakes = (sheetId = "the-vigil") =>
    store.getBundle().referenceTakes.filter((candidate) => candidate.kind === "location-view" && candidate.reference?.sheetId === sheetId);
  const kit = async () =>
    JSON.parse(await readFile(join(worldDir, "references", "the-vigil", "kit.json"), "utf8")) as ReferenceKit;
  return { provider, worldDir, store, file, send, reports, viewTakes, kit };
}

const house = (shade: number) => encodePng(solidImage(640, 360, [shade, 40, 90, 255]));

describe("a location view from a picture already in the world (issue 3372)", () => {
  it("lands the filed picture as an undecided view take, exactly as an upload lands, with no picker", async () => {
    const h = await harness();
    try {
      const front = await h.file("house-front.png", house(20));
      await h.send({ kind: "import-location-view-from-artifact", worldId: WORLD_ID, sheetId: "the-vigil", artifactId: front.id });

      assert.deepEqual(h.reports().map((report) => [report.sheetId, report.status, report.reason]), [["the-vigil", "landed", undefined]],
        "Upload's own report, once");
      const [landed, ...more] = h.viewTakes();
      assert.ok(landed, "a location-view take for the place");
      assert.deepEqual(more, []);
      // The upload's take: a person brought it, nothing was spent, and it waits on a name.
      assert.equal(landed.provider, "user");
      assert.equal(landed.model, "upload");
      assert.equal(landed.cost.actualMicroUsd, 0);
      assert.match(landed.media ?? "", /^location-view-upload-[0-9a-z]+\.png$/);
      assert.equal(h.store.getBundle().referenceReviews.some((review) => review.takeId === landed.id), false, "undecided");
      // Where it came from, while that is still known.
      assert.equal(landed.params["artifactId"], front.id);
      assert.equal(landed.params["copiedFrom"], `artifacts/${front.file}`);
      // A copy: the take holds the artifact's bytes, and the artifact is left where it was.
      const copied = await readFile(join(h.worldDir, "references", "the-vigil", "takes", landed.id, landed.media!));
      const filed = await readFile(join(h.worldDir, "artifacts", front.file));
      assert.deepEqual(new Uint8Array(copied), new Uint8Array(filed));
      assert.ok(h.store.getBundle().artifacts.some((artifact) => artifact.id === front.id && artifact.retiredAt === undefined));
    } finally {
      await h.provider.close();
    }
  });

  it("is named and accepted by the existing accept, as the establishing view or as another angle", async () => {
    const h = await harness();
    try {
      const front = await h.file("house-front.png", house(20));
      const kitchen = await h.file("house-kitchen.png", house(140));
      await h.send({ kind: "import-location-view-from-artifact", worldId: WORLD_ID, sheetId: "the-vigil", artifactId: front.id });
      const first = h.viewTakes()[0]!;
      await h.send({ kind: "accept-location-view", worldId: WORLD_ID, sheetId: "the-vigil",
        selection: { source: "take", takeId: first.id }, name: "Front of the house", establishing: true });
      let accepted = await h.kit();
      const establishing = accepted.locationViews?.find((view) => view.name === "Front of the house");
      assert.ok(establishing, "accepted under the name given");
      assert.equal(establishing.file, `takes/${first.id}/${first.media}`);
      assert.equal(accepted.establishingViewId, establishing.id, "and it is panel 1");
      assert.equal(accepted.designatedCompilation?.startsWith("location-sheet-"), true, "the sheet is rebuilt");

      await h.send({ kind: "import-location-view-from-artifact", worldId: WORLD_ID, sheetId: "the-vigil", artifactId: kitchen.id });
      const second = h.viewTakes().find((candidate) => candidate.params["artifactId"] === kitchen.id)!;
      await h.send({ kind: "accept-location-view", worldId: WORLD_ID, sheetId: "the-vigil",
        selection: { source: "take", takeId: second.id }, name: "Kitchen" });
      accepted = await h.kit();
      assert.deepEqual(accepted.locationViews?.filter((view) => view.status === "active").map((view) => view.name).sort(), ["Front of the house", "Kitchen"]);
      assert.equal(accepted.establishingViewId, establishing.id, "an angle beside it leaves panel 1 alone");
    } finally {
      await h.provider.close();
    }
  });

  it("refuses, in words, what is not a picture, is not there or is not a place — and changes nothing", async () => {
    const h = await harness();
    try {
      const front = await h.file("house-front.png", house(20));
      const notes = await h.file("house-notes.txt", "The house has a red door.");
      // An image by its name and nothing of the kind by its bytes.
      const broken = await h.file("house-broken.png", "not a picture at all");
      const retired = await h.file("house-old.png", house(200));
      await retireArtifact(h.store, retired.id);
      const treatment = h.store.getBundle().artifacts.find((artifact) => artifact.kind === "document")!;
      const before = await readFile(join(h.worldDir, "locations", "the-vigil.md"), "utf8");

      const refusals: Array<[string, string, string]> = [
        ["the-vigil", notes.id, "That file is not a picture."],
        ["the-vigil", treatment.id, "That file is not a picture."],
        ["the-vigil", broken.id, "That picture is not a PNG, JPEG or WebP image."],
        ["the-vigil", NO_SUCH_ARTIFACT, "That picture is no longer in this world."],
        ["the-vigil", retired.id, "That picture is no longer in this world."],
        ["maren-kest", front.id, "That sheet is not a location."],
        ["no-such-place", front.id, "That location is no longer available."],
      ];
      for (const [sheetId, artifactId] of refusals) {
        await h.send({ kind: "import-location-view-from-artifact", worldId: WORLD_ID, sheetId, artifactId });
      }
      assert.deepEqual(h.reports().map((report) => [report.sheetId, report.status, report.reason]),
        refusals.map(([sheetId, , reason]) => [sheetId, "failed", reason]));
      for (const sheetId of ["the-vigil", "maren-kest", "no-such-place"]) assert.deepEqual(h.viewTakes(sheetId), [], `${sheetId} gained no take`);
      assert.equal(await readFile(join(h.worldDir, "references", "the-vigil", "kit.json"), "utf8").catch(() => null), null, "no kit was written");
      assert.equal(await readFile(join(h.worldDir, "locations", "the-vigil.md"), "utf8"), before);
    } finally {
      await h.provider.close();
    }
  });

  it("refuses a picture whose file no longer holds the bytes it was filed with", async () => {
    const h = await harness();
    try {
      const front = await h.file("house-front.png", house(20));
      // Changed on disk behind the catalogue's back: still a picture, no longer the one filed.
      await h.store.gateOp(() => writeFile(join(h.worldDir, "artifacts", front.file), house(250)));
      await h.send({ kind: "import-location-view-from-artifact", worldId: WORLD_ID, sheetId: "the-vigil", artifactId: front.id });
      assert.deepEqual(h.reports().map((report) => [report.status, report.reason]), [["failed", "That picture has changed since it was filed."]]);
      assert.deepEqual(h.viewTakes(), []);
    } finally {
      await h.provider.close();
    }
  });
});
