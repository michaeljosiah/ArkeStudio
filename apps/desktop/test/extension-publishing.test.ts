import assert from "node:assert/strict";
import { it } from "node:test";
import { ExtensionRegistry, ExtensionStore } from "@arke-studio/coordinator";
import { approvedRelease, publisherRoster, reviewExtension } from "../../../scripts/extension-review.mjs";
import { checkApprovals } from "../../../scripts/extension-catalogue.mjs";
import { makeTempRoot } from "../../../packages/coordinator/test/world/helpers.js";
import { WorldStore } from "../../../packages/coordinator/src/world/store.js";
import { ProposalManager } from "../../../packages/coordinator/src/gate/proposals.js";
import { sheetLibrary, stageSheet } from "../../../packages/coordinator/src/extensions/sheets.js";
import { deity, river } from "../../../packages/coordinator/test/extensions/mythology.js";
import { filterDirectory } from "../../../packages/client/src/lib/directory-filter.js";
import { manageExtensions } from "../src/extensions.js";
import { directoryFixture, sampleRelease } from "./directory-fixture.js";

const owner = { namespace: "example", publisher: "pilot", publisherId: 101, maintainers: [11] };
const filters = { query: "", kind: "", host: "", compatible: true };
type Sample = Awaited<ReturnType<typeof sampleRelease>>;

function form({ item }: Sample) {
  const { id, version, sha256, asset, sourceCommit, license, changes, access, testedStudio, apiVersion, host, permissions } = item;
  return { id, version, sha256, asset, sourceCommit, license, changes, access, testedStudio, apiVersion, host, permissions,
    free: true, example: "Create Luna with the Tides domain.", evidence: "Clean Windows profile, approved and reopened Luna." };
}

function approve(result: { fingerprint: string; required: string[] }) {
  return { reviewer: 22, outcome: "approved", reason: "Tested on a disposable profile.", fingerprint: result.fingerprint,
    checks: result.required };
}

it("requires a new review on resubmission, publisher transfer or replacement bytes", async () => {
  const sample = await sampleRelease("mythology");
  const request = form(sample);
  const pending = await reviewExtension([owner], 11, request, sample.bytes);
  const decision = approve(pending);
  const changes = await reviewExtension([owner], 11, request, sample.bytes,
    { ...decision, outcome: "changes", reason: "Add the tested rollback steps.", checks: [] });
  assert.equal(changes.status, "changes");
  assert(!changes.release);
  const resubmitted = { ...request, evidence: request.evidence + " Rolled back to the previous build." };
  await assert.rejects(reviewExtension([owner], 11, resubmitted, sample.bytes, decision), /fresh review/);
  const updated = await reviewExtension([owner], 11, resubmitted, sample.bytes);
  assert((await reviewExtension([owner], 11, resubmitted, sample.bytes, approve(updated))).release);
  await assert.rejects(reviewExtension([owner], 33, request, sample.bytes), /ownership/);
  const transferred = [{ ...owner, maintainers: [33] }];
  await assert.rejects(reviewExtension(transferred, 11, request, sample.bytes), /ownership/);
  await assert.rejects(reviewExtension(transferred, 33, request, sample.bytes, decision), /fresh review/);
  await assert.rejects(reviewExtension([owner], 11, request, sample.bytes, { ...decision, reviewer: 11 }), /independent/);
  await assert.rejects(reviewExtension([owner], 11, request, sample.bytes, { ...decision, checks: [] }), /manual checks/);
  await assert.rejects(reviewExtension([owner], 11, request, (await sampleRelease("example")).bytes, decision), /differs/);
  for (const field of [{ free: false }, { evidence: "" }, { license: "" }, { sourceCommit: "main" },
    { permissions: ["write"] }, { apiVersion: 2 }, { asset: request.asset.replace("/pilot/", "/other/") }]) {
    await assert.rejects(reviewExtension([owner], 11, { ...request, ...field }, sample.bytes));
  }
});

it("allows solo approval after a linked Codex review of the exact source", async () => {
  const sample = await sampleRelease("mythology");
  const request = form(sample);
  const solo = { ...owner, maintainers: [owner.publisherId] };
  const intake = (review?: unknown) => reviewExtension([solo], solo.publisherId, request, sample.bytes, review);
  const pending = await intake();
  assert.equal(pending.status, "awaiting-review");
  const review = { ...approve(pending), reviewer: "codex", reviewedCommit: request.sourceCommit,
    reviewUrl: "https://github.com/pilot/examples/pull/12#issuecomment-75" };
  assert.equal((await intake({ ...review, outcome: "changes" })).release, undefined);
  const approved = await intake(review);
  assert.deepEqual(approvedRelease(approved, [solo]), approved.release);
  for (const edit of [
    { reviewUrl: undefined }, { reviewUrl: "https://github.com/pilot/examples/pull/12" },
    { reviewUrl: "https://github.com/pilot/other/pull/12#issuecomment-75" },
    { reviewedCommit: "b".repeat(40) }, { fingerprint: "a".repeat(64) }, { checks: [] },
  ]) {
    const changed = { ...review, ...edit };
    await assert.rejects(intake(changed));
    assert.throws(() => approvedRelease({ ...approved, review: changed }, [solo]));
  }
});

it("rejects ambiguous, malformed and reserved ownership even before the first submission", () => {
  assert.deepEqual(publisherRoster.parse([]), []);
  assert.throws(() => publisherRoster.parse([owner, owner]), /Duplicate/);
  assert.throws(() => publisherRoster.parse([{ ...owner, maintainers: [11, 11] }]), /Repeated/);
  for (const namespace of ["arke", "arke-studio", "core", "bad--slug", "bad.", "bad-"]) {
    assert.throws(() => publisherRoster.parse([{ ...owner, namespace }]), /namespace/);
  }
});

it("requires independent specialist evidence at intake and again at signing", async () => {
  for (const [folder, check] of [["repetition", "execution"], ["image-service", "network-cost"]] as const) {
    const sample = await sampleRelease(folder);
    const roster = publisherRoster.parse([{ ...owner, namespace: sample.item.id.split(".")[0] }]);
    const pending = await reviewExtension(roster, 11, form(sample), sample.bytes);
    assert(pending.required.includes(check));
    const decision = { ...approve(pending), checks: pending.required.filter(step => step !== check) };
    await assert.rejects(reviewExtension(roster, 11, form(sample), sample.bytes, decision), /manual checks/);
    await assert.rejects(reviewExtension(roster, 11, form(sample), sample.bytes, approve(pending)), /specialist/);
    for (const reviewer of [11, 22, 101]) {
      const specialist = { reviewer, evidence: "Test report" };
      await assert.rejects(reviewExtension(roster, 11, form(sample), sample.bytes,
        { ...approve(pending), specialist }), /specialist/);
    }
    const accepted = await reviewExtension(roster, 11, form(sample), sample.bytes, {
      ...approve(pending), specialist: { reviewer: 33, evidence: "Reviewed isolation and access" },
    });
    assert.deepEqual(approvedRelease(accepted, roster), accepted.release);
    assert.throws(() => approvedRelease({ ...accepted, review: approve(pending) }, roster), /specialist/);
    const codex = { ...approve(pending), reviewer: "codex", reviewedCommit: sample.item.sourceCommit,
      reviewUrl: "https://github.com/pilot/examples/pull/23#pullrequestreview-123" };
    await assert.rejects(reviewExtension(roster, 11, form(sample), sample.bytes, codex), /test evidence/);
    const solo = await reviewExtension(roster, 11, form(sample), sample.bytes,
      { ...codex, riskEvidence: "Test profile results for " + check });
    assert.deepEqual(approvedRelease(solo, roster), accepted.release);
    assert.throws(() => approvedRelease({ ...solo, review: codex }, roster), /test evidence/);
  }
});

it("stages a report, withdrawal and corrected release while preserving a real accepted world sheet", async t => {
  const { root, worldDir } = await makeTempRoot();
  const { first, second, draft, remote, directory } = await directoryFixture(root);
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  await registry.refresh();
  const dialogs = { directory, ready: () => true, confirm: async () => true, pick: async () => undefined };
  const browse = async () => (await directory.browse(true)).index!;
  async function reviewed(sample: Sample) {
    const pending = await reviewExtension([owner], 11, form(sample), sample.bytes);
    return reviewExtension([owner], 11, form(sample), sample.bytes, approve(pending));
  }
  async function install(sample: Sample, sequence: number) {
    remote.asset = () => new Response(new Uint8Array(sample.bytes));
    const response = await manageExtensions(registry, { kind: "download-extension", sequence,
      id: sample.item.id, sha256: sample.item.sha256 }, dialogs);
    assert.equal(response.status, "changed");
  }
  const original = await sampleRelease("mythology");
  const accepted = await reviewed(original);
  const release = accepted.release!;
  const initial = { ...draft, releases: [release] };
  checkApprovals(initial, [accepted], [owner]);
  assert.throws(() => checkApprovals(initial, [accepted], []), /current publisher/);
  assert.throws(() => checkApprovals(initial, [accepted], [{ ...owner, maintainers: [33] }]), /fresh review/);
  assert.throws(() => checkApprovals(initial, [accepted], [{ ...owner, publisherId: 404 }]), /fresh review/);
  assert.throws(() => checkApprovals(initial, [{ ...accepted, release: { ...release, changes: "Changed later" } }], [owner]), /no longer matches/);
  assert.throws(() => checkApprovals(initial, [], [owner]), /Missing exact approval/);
  assert.throws(() => checkApprovals({ ...initial, releases: [{ ...release, sha256: "b".repeat(64) }] }, [accepted], [owner]));
  remote.body = first.sign(initial);
  const index = await browse();
  const found = filterDirectory(index.releases, [], { ...filters, query: "PILOT", kind: "sheets", host: "windows-x64" });
  assert.equal(found[0]?.id, "example.mythology");
  assert.equal(filterDirectory(index.releases, [], { ...filters, kind: "skills" }).length, 0);
  assert.equal(filterDirectory(index.releases, [], { ...filters, host: "other" }).length, 0);
  assert.equal(filterDirectory([{ ...release, apiVersion: 2 }], [], filters).length, 0);
  await install(original, 1);
  let store = await WorldStore.open(worldDir);
  t.after(() => store.close());
  const gate = new ProposalManager(store, registry);
  const library = await sheetLibrary(worldDir, registry);
  const proposal = await stageSheet(store, gate, { type: deity, entry: river, base: library.base,
    revision: library.types[0]!.revision }, { source: "form" });
  assert.equal((await gate.accept(proposal.id)).status, "accepted");
  await store.close();

  // Support reports an incorrect example. Withdraw it and remove the local reader.
  const withdrawn = { ...release, review: "withdrawn" as const };
  remote.body = first.sign({ ...initial, sequence: 2, releases: [withdrawn] });
  const recall = await browse();
  assert.equal(filterDirectory(recall.releases, [], filters).length, 0);
  assert.equal(filterDirectory(recall.releases, registry.snapshot().packages, { ...filters, query: "unrelated" }).length, 1);
  await assert.rejects(directory.stage({ kind: "download-extension", id: release.id, sha256: release.sha256, sequence: 1 }));
  const revision = (await registry.store.get(release.id))!.revision;
  await registry.store.change(release.id, revision, "remove");
  await registry.refresh();
  store = await WorldStore.open(worldDir);
  assert.match((await sheetLibrary(worldDir, registry)).records[0]!.text, /Tides/);
  await store.renameWorld("Still editable");

  const corrected = await sampleRelease("mythology", "1.0.1");
  corrected.item.changes = "Corrected the example instructions.";
  const approval = await reviewed(corrected);
  const correction = { ...initial, sequence: 3, releases: [withdrawn, approval.release!] };
  assert.throws(() => checkApprovals(correction, [accepted], [owner]));
  checkApprovals(correction, [approval], [owner]);
  remote.body = second.sign(correction);
  assert.equal((await browse()).sequence, 3);
  await install(corrected, 3);
  assert.match((await sheetLibrary(worldDir, registry)).records[0]!.text, /Tides/);
});
