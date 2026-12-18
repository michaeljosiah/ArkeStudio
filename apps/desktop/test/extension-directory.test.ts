import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { ExtensionDirectorySchema, type DirectoryRelease } from "@arke-studio/contracts";
import { ExtensionDirectory, ExtensionRegistry, ExtensionStore } from "@arke-studio/coordinator";
import { manageExtensions } from "../src/extensions.js";
import { directoryFixture, sampleRelease } from "./directory-fixture.js";

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "arke-directory-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = await directoryFixture(root);
  const registry = new ExtensionRegistry(new ExtensionStore(root), false);
  await registry.refresh();
  const source = join(root, "offline.arke-extension");
  await writeFile(source, fixture.skill.bytes);
  const reviews: string[] = [];
  const dialogs = { directory: fixture.directory, ready: () => true, pick: async () => source,
    confirm: async (_action: string, _message: string, detail: string) => { reviews.push(detail); return true; } };
  const run = (command: unknown) => manageExtensions(registry, command, dialogs);
  return { ...fixture, registry, root, dialogs, reviews, run };
}

function select(item: DirectoryRelease, sequence = 1) {
  return { kind: "download-extension" as const, id: item.id, sha256: item.sha256, sequence };
}

it("installs the same sample from disk and GitHub, and browses two examples offline after restart", async t => {
  const { directory, requests, run, registry, reviews, skill, panel, root, first } = await setup(t);
  assert.equal((await directory.browse(false)).state, "empty");
  assert.equal((await new ExtensionDirectory(root, []).browse(true)).state, "unconfigured");
  assert.deepEqual(requests, []);
  assert.equal((await run({ kind: "directory", refresh: true })).status, "directory");
  assert.deepEqual(requests, ["https://raw.githubusercontent.com/michaeljosiah/ArkeStudio/main/catalogue/index.json"]);
  const offline = new ExtensionDirectory(root, [first.pin], async () => { throw new Error("Offline"); });
  assert.equal((await offline.browse(false)).index?.releases.length, 2);
  await assert.rejects(offline.browse(true), /Offline/);
  const installed = () => registry.snapshot().packages.map(item => ({ ...item, revision: null }));
  assert.equal((await run({ kind: "install" })).status, "changed");
  const local = installed();
  const record = await registry.store.get(skill.item.id);
  await registry.store.change(skill.item.id, record!.revision, "remove");
  await registry.refresh();
  assert.equal((await run(select(skill.item))).status, "changed");
  assert.deepEqual(installed(), local);
  assert.deepEqual(reviews[0]!.split("\n").slice(1), reviews[1]!.split("\n").slice(1));
  assert.match(reviews[1]!, /Reviewed release from @pilot/);
  assert.equal((await run(select(panel.item))).status, "changed");
  assert.equal(installed().length, 2);
  assert.equal((await run({ ...select(panel.item), url: "https://example.org" })).status, "failed");
  assert.deepEqual(requests.slice(1), [skill.item.asset, panel.item.asset]);
});

it("retains the signed cache through tampering, expiry, publisher changes, replay and signing key rotation", async t => {
  const { directory, draft, remote, first, second, skill, panel, root, requests } = await setup(t);
  await directory.browse(true);
  const next = { ...draft, sequence: 2 };
  for (const body of [
    first.sign(next).replace("Fantasy", "Other"),
    first.sign({ ...next, expires: new Date(Date.now() - 1000).toISOString() }),
    first.sign({ ...next, releases: [{ ...skill.item, publisherId: 9 }, panel.item] }),
    second.sign(next),
    JSON.stringify({ payload: "x".repeat(524288) }),
  ]) {
    remote.body = body;
    await assert.rejects(directory.browse(true));
    assert.equal((await directory.browse(false)).index?.sequence, 1);
  }
  remote.body = first.sign(next);
  await directory.browse(true);
  remote.body = first.sign(draft);
  await assert.rejects(directory.browse(true), /newer/);
  const rotated = { ...draft, sequence: 3 };
  remote.body = first.sign(rotated);
  await assert.rejects(directory.browse(true), /signature/);
  remote.body = second.sign(rotated);
  await directory.browse(true);
  const recovered = new ExtensionDirectory(root, [second.pin]);
  assert.equal((await recovered.browse(false)).index?.sequence, 3);
  assert(!requests.some(url => url.includes("example.fantasy")));
  await writeFile(join(root, "extensions", "directory.json"),
    second.sign({ ...rotated, expires: new Date(Date.now() - 1000).toISOString() }));
  assert.equal((await recovered.browse(false)).state, "stale");
  await assert.rejects(recovered.stage(select(skill.item, 3)), /Refresh/);
});

it("keeps a working version through failed downloads, rejection and withdrawal during confirmation", async t => {
  const { registry, directory, draft, dialogs, remote, run, skill, first, second, panel } = await setup(t);
  await directory.browse(true);
  await run(select(skill.item));
  const original = registry.snapshot();
  const next = await sampleRelease("example", "1.1.0");
  const releases: DirectoryRelease[] = [{ ...skill.item, review: "superseded" }, next.item, panel.item];
  remote.body = first.sign({ ...draft, sequence: 2, releases });
  await directory.browse(true);
  const command = select(next.item, 2);
  for (const fail of [
    () => new Response(new Uint8Array(next.bytes.length)),
    () => new Response(new Uint8Array(next.bytes.length + 1)),
    () => new Response("partial"),
    () => new Response(null, { status: 404 }),
    () => Response.redirect("https://example.org/pack", 302),
    () => new Response(new ReadableStream({ start(controller) { controller.error(new Error("Interrupted")); } })),
  ]) {
    remote.asset = fail;
    assert.equal((await run(command)).status, "failed");
    assert.deepEqual(registry.snapshot(), original);
  }
  remote.asset = url => url === next.item.asset ? Response.redirect("https://release-assets.githubusercontent.com/build", 302)
    : new Response(new Uint8Array(next.bytes));
  dialogs.confirm = async () => false;
  assert.equal((await run(command)).status, "cancelled");
  dialogs.confirm = async () => {
    next.item.review = "withdrawn";
    remote.body = second.sign({ ...draft, sequence: 3, releases });
    await directory.browse(true);
    return true;
  };
  assert.equal((await run(command)).status, "failed");
  assert.equal((await directory.browse(false)).index?.sequence, 3);
  await assert.rejects(directory.stage(select(next.item, 3)));
  assert.deepEqual(registry.snapshot(), original);
  assert.equal((await registry.store.get(next.item.id))!.pack.digest, skill.item.sha256);
  next.item.review = "approved";
  remote.body = second.sign({ ...draft, sequence: 4, releases });
  await assert.rejects(directory.browse(true), /withdrawals/);
});

it("requires a matching publisher, contribution types, compatible API and explicit empty access", async t => {
  const { directory, draft, remote, first, second, skill, run, reviews } = await setup(t);
  for (const change of [{ publisher: "other" }, { asset: "https://example.org" }, { permissions: ["read"] }]) {
    assert(!ExtensionDirectorySchema.safeParse({ ...draft, releases: [{ ...skill.item, ...change }] }).success);
  }
  for (const [i, change] of [{ apiVersion: 2 }, { host: "other" }, { categories: ["reports"] }].entries()) {
    const item = { ...skill.item, ...change } as DirectoryRelease;
    remote.body = (i === 2 ? second : first).sign({ ...draft, sequence: i + 1, releases: [item] });
    await directory.browse(true);
    assert.equal((await run(select(item, i + 1))).status, "failed");
  }
  assert.deepEqual(reviews, []);
});
