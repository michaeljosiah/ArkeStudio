// SPEC-068 R-39, R-44. The operator verifies identities and records the decision.
// Offline checks cannot authenticate a review. Nothing from the submitted project runs.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  contributionKinds, type DirectoryRelease, DirectoryReleaseSchema, ExtensionIdSchema, ExtensionVersionSchema, supportsRelease,
} from "@arke-studio/contracts";
import { inspectExtension, readPackFile } from "../packages/coordinator/src/extensions/archive.js";

const account = z.number().int().positive().safe();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const ownerSchema = z.object({
  namespace: z.string().refine(value => ExtensionIdSchema.safeParse(value + ".a").success, "Invalid or reserved namespace."),
  publisher: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/),
  publisherId: account,
  maintainers: z.array(account).min(1).refine(ids => new Set(ids).size === ids.length, "Repeated maintainer."),
}).strict();
export const publisherRoster = z.array(ownerSchema).refine(rows =>
  new Set(rows.map(row => row.namespace)).size === rows.length, "Duplicate publisher namespace.");
const submission = z.object({
  id: ExtensionIdSchema, version: ExtensionVersionSchema, sha256: digest,
  asset: text, sourceCommit: z.string().regex(/^[0-9a-f]{40}$/), license: text,
  changes: text, access: text, example: text, testedStudio: ExtensionVersionSchema, evidence: text,
  host: z.literal("windows-x64"), apiVersion: z.literal(1), permissions: z.array(z.string()).max(0),
  free: z.literal(true),
}).strict();
const decisionFields = {
  outcome: z.enum(["changes", "rejected", "approved"]),
  fingerprint: digest, checks: z.array(text), reason: text,
};
const decision = z.union([
  z.object({
    ...decisionFields, reviewer: account,
    specialist: z.object({ reviewer: account, evidence: text }).strict().optional(),
  }).strict(),
  z.object({
    ...decisionFields, reviewer: z.literal("codex"), reviewUrl: text,
    reviewedCommit: submission.shape.sourceCommit, riskEvidence: text.optional(),
  }).strict(),
]);

function requiredChecks(categories: string[]) {
  const required = ["ownership", "source", "license", "example", "compatibility", "access", "support"];
  if (categories.some(kind => ["reports", "writing"].includes(kind))) required.push("execution");
  if (categories.some(kind => ["models", "providers", "workflows", "writing"].includes(kind))) required.push("network-cost");
  return required;
}

function checkDecision(owner: z.infer<typeof ownerSchema>, release: DirectoryRelease, review: z.infer<typeof decision>, required: string[]) {
  const approved = review.outcome === "approved";
  if (approved && required.some(check => !review.checks.includes(check))) throw new Error("Complete all required manual checks.");
  const flagged = required.includes("execution") || required.includes("network-cost");
  if (review.reviewer === "codex") {
    const repo = "https://github.com/" + release.publisher + "/" + release.repository + "/";
    if (review.reviewedCommit !== release.sourceCommit || !review.reviewUrl.startsWith(repo) ||
        !/^pull\/[1-9]\d*#(?:issuecomment-|pullrequestreview-|discussion_r)[1-9]\d*$/.test(review.reviewUrl.slice(repo.length))) {
      throw new Error("Link the Codex review in the pack repository for this exact source commit.");
    }
    if (approved && flagged && !review.riskEvidence) throw new Error("Record test evidence for the flagged checks.");
    return;
  }
  const involved = (id: number) => owner.maintainers.includes(id) || owner.publisherId === id;
  if (involved(review.reviewer)) throw new Error("Require an independent reviewer.");
  if (approved && flagged) {
    const second = review.specialist?.reviewer;
    if (!second || involved(second) || second === review.reviewer) throw new Error("Require independent specialist evidence.");
  }
}

function fingerprintOf(author: number, owner: unknown, request: unknown, release: unknown, required: string[]) {
  return createHash("sha256").update(JSON.stringify({ author, owner, request, release, required })).digest("hex");
}

// Detect accidental edits between the independent review and the signing ceremony.
export function approvedRelease(input: unknown, roster: z.infer<typeof publisherRoster>) {
  const result = z.object({
    status: z.literal("approved"), review: decision, fingerprint: digest, author: account,
    owner: ownerSchema, request: submission, release: DirectoryReleaseSchema, required: z.array(text),
  }).parse(input);
  const { author, owner, request, release, required, review } = result;
  const current = roster.find(row => row.namespace === release.id.split(".")[0]);
  if (!isDeepStrictEqual(current, owner) || owner.publisher !== release.publisher || owner.publisherId !== release.publisherId) {
    throw new Error("Check current publisher ownership and request a fresh review.");
  }
  if (review.outcome !== "approved" || review.fingerprint !== result.fingerprint ||
      review.fingerprint !== fingerprintOf(author, owner, request, release, required) ||
      !isDeepStrictEqual(required, requiredChecks(release.categories)) ||
      !owner.maintainers.includes(author) || request.sha256 !== release.sha256) {
    throw new Error("Approval no longer matches the review.");
  }
  checkDecision(owner, release, review, required);
  return release;
}

export async function reviewExtension(registry: unknown, author: number, input: unknown, bytes: Uint8Array, record?: unknown) {
  const request = submission.parse(input);
  const owner = publisherRoster.parse(registry).find(row => row.namespace === request.id.split(".")[0]);
  if (!owner || !owner.maintainers.includes(author)) {
    throw new Error("Check namespace ownership and the authenticated submitter.");
  }
  const { manifest, digest } = await inspectExtension(bytes);
  if (digest !== request.sha256 || manifest.id !== request.id || manifest.version !== request.version ||
      manifest.apiVersion !== request.apiVersion) throw new Error("Archive differs from the submission.");
  const categories = contributionKinds(manifest);
  const required = requiredChecks(categories);
  const release = DirectoryReleaseSchema.parse({
    id: manifest.id, version: manifest.version, name: manifest.name, apiVersion: manifest.apiVersion,
    host: request.host, permissions: manifest.permissions, categories, publisher: owner.publisher,
    publisherId: owner.publisherId, repository: request.asset.split("/")[4], asset: request.asset,
    sourceCommit: request.sourceCommit, testedStudio: request.testedStudio, bytes: bytes.length, sha256: digest,
    review: "approved", license: request.license, changes: request.changes, access: request.access,
  });
  if (!supportsRelease(release)) throw new Error("Require a compatible build.");
  const fingerprint = fingerprintOf(author, owner, request, release, required);
  const result = { release: undefined, owner, fingerprint, required, sha256: digest, categories, request, author, publisher: owner.publisher };
  if (!record) return { ...result, status: "awaiting-review" };
  const review = decision.parse(record);
  if (review.fingerprint !== fingerprint) throw new Error("Submission or ownership changed. Request a fresh review.");
  checkDecision(owner, release, review, required);
  if (review.outcome !== "approved") return { ...result, status: review.outcome, review };
  return { ...result, status: review.outcome, review, release };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , roster, author, form, pack, review] = process.argv;
  if (!roster || !author || !form || !pack) {
    throw new Error("Usage: node --import tsx scripts/extension-review.mts owners.json submitterId form.json pack.arke-extension [decision.json]");
  }
  const read = async (path: string) => JSON.parse((await readPackFile(path, 65536)).toString("utf8"));
  const result = await reviewExtension(await read(roster), Number(author), await read(form),
    await readPackFile(pack), review ? await read(review) : undefined);
  console.log(JSON.stringify(result, null, 2));
}
