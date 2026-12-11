import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// These protected release checks all run on every push to main. PR runs can skip parts of CI.
const workflows = ["ci.yml", "engine.yml", "effects.yml"];

const github = path => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));

/** Check a candidate before tagging, or bind it to its existing release tag as the publisher does. */
export function qualifyRelease(repo, sha, tag, read = github) {
  if (!repo || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("Expected GITHUB_REPOSITORY and a full commit SHA.");
  if (tag !== undefined) {
    if (!/^v[0-9][0-9A-Za-z.+-]*$/.test(tag)) throw new Error("Expected a version tag.");
    const ref = encodeURIComponent(`refs/tags/${tag}`);
    if (read(`repos/${repo}/commits/${ref}`).sha !== sha) {
      throw new Error(`Tag ${tag} no longer points to the checked-out release ${sha}.`);
    }
  }
  return workflows.map(workflow => {
    // Filtering before taking the latest run excludes unrelated successes and observes current reruns.
    const path = `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${sha}&branch=main&event=push&per_page=1`;
    const [run] = read(path).workflow_runs;
    if (!run || run.head_sha !== sha || run.head_branch !== "main" || run.event !== "push"
        || run.status !== "completed" || run.conclusion !== "success") {
      const state = run ? `${run.status}/${run.conclusion ?? "undecided"} ${run.html_url}` : "no matching run";
      throw new Error(`A release needs a successful ${workflow} main push for ${sha}: ${state}.`);
    }
    return `${workflow}: ${run.html_url}`;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const receipt of qualifyRelease(process.env.GITHUB_REPOSITORY, process.argv[2], process.argv[3])) console.log(receipt);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
