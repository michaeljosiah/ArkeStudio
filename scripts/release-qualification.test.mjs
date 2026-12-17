import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { qualifyRelease } from "./release-qualification.mjs";

const sha = "c".repeat(40);
const otherSha = "a".repeat(40);
const repo = "owner/studio";
const tag = "v1.2.3";
const workflows = ["ci.yml", "engine.yml", "effects.yml"];
const successfulRun = { head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success", html_url: "https://github.com/owner/studio/actions/runs/9" };

test("tag pushes and manual releases use the same pre-build and pre-upload checks", () => {
  const release = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(release, /workflow_dispatch:/);
  assert.match(release, /tags: \["v\*"\]/);
  const verify = "node .release-gate/scripts/release-qualification.mjs";
  const first = release.indexOf(verify), last = release.lastIndexOf(verify);
  const build = release.indexOf("run: npm run build");
  assert.ok(first >= 0 && first < build && build < last);
  assert.ok(last < release.indexOf("gh release create") && last < release.indexOf("gh release upload"));
});

test("checks the named tag and the latest main-push run of each required workflow for precisely that commit", () => {
  const requested = [];
  const result = qualifyRelease(repo, sha, tag, path => {
    requested.push(path);
    return path.includes("/commits/") ? { sha } : { workflow_runs: [successfulRun] };
  });
  assert.deepEqual(requested, [`repos/${repo}/commits/refs%2Ftags%2Fv1.2.3`, ...workflows.map(workflow =>
    `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${sha}&branch=main&event=push&per_page=1`)]);
  assert.deepEqual(result, workflows.map(workflow => `${workflow}: ${successfulRun.html_url}`));
});

test("refuses a moved or absent tag and fails closed when GitHub is unavailable", () => {
  assert.throws(() => qualifyRelease(repo, sha, tag, () => ({ sha: otherSha })), /no longer points/);
  assert.throws(() => qualifyRelease(repo, sha, "", () => assert.fail("should not query")), /Expected a version tag/);
  assert.throws(() => qualifyRelease(repo, sha, tag, () => { throw new Error("404 tag"); }), /404 tag/);
  assert.throws(() => qualifyRelease(repo, sha, undefined, () => { throw new Error("rate limited"); }), /rate limited/);
});

for (const workflow of workflows) test(`refuses missing, unsuccessful, pending and wrong-source evidence for ${workflow}`, () => {
  const invalidRuns = [
    undefined,
    ...["failure", "cancelled", "timed_out", "skipped", "neutral"].map(conclusion => ({ ...successfulRun, conclusion })),
    { ...successfulRun, status: "in_progress", conclusion: null }, { ...successfulRun, status: "queued" },
    { ...successfulRun, head_sha: otherSha }, { ...successfulRun, head_branch: "topic" }, { ...successfulRun, event: "pull_request" },
  ];
  for (const bad of invalidRuns) {
    assert.throws(() => qualifyRelease(repo, sha, undefined, path => ({ workflow_runs: path.includes(`/${workflow}/`)
      ? (bad ? [bad, successfulRun] : []) : [successfulRun] })), new RegExp(workflow));
  }
});
