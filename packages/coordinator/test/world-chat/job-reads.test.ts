import assert from "node:assert/strict";
import { it } from "node:test";
import { newId, type Job } from "@arke-studio/contracts";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatTargetReads } from "../../src/world-chat/target-reads.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const AT = "2026-11-30T21:04:00.000Z";
const PROMPT = "Ade sets the napkin down and does not look up. @Image1 is Ade.";

function job(id: string, overrides: Partial<Job> = {}): Job {
  return {
    id: `jb_01J8E00000000000000000000${id}`,
    idempotencyKey: `01J8E10000000000000000000${id}`,
    worldId: WORLD_ID,
    productionId: "saltlight",
    target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12"] },
    capability: "video",
    provider: "higgsfield",
    model: "wan3_0",
    params: { prompt: PROMPT, durationSec: 6, generationQuoteReferences: [{ file: "references/ade/main.png", hash: "a".repeat(64) }] },
    estimatedMicroUsd: 825_000,
    status: "failed",
    providerJobId: "90b708f8",
    providerResultKind: "remote",
    attempt: 1,
    error: 'higgsfield: unexpected status "waiting"',
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

it("carries what an accepted job sent on a row whose result was never filed, and on no other (issue 3397)", async () => {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT });
  closeOnCleanup(() => store.close());
  const jobs = [
    job("1"),
    job("2", { status: "cancelled", error: "Cancelled in Arke. The provider may still complete or charge for this request." }),
    // A filed take carries its own prompt, and a job nothing accepted made nothing to bring in.
    job("3", { status: "succeeded", error: null }),
    job("4", { providerJobId: null, providerResultKind: undefined }),
    // A spoken line's words as written, which is what its take records (takes/arrival.ts).
    job("5", { capability: "voice-tts", provider: "fal", target: { kind: "voice-line", id: "sh_12" }, params: { text: "Come home [softly].", authoredText: "Come home." } }),
  ];
  const lease = new QueryLeaseRegistry(() => WORLD_ID).mint({ worldId: WORLD_ID, conversationId: newId("cv"), runId: newId("run") });
  const read = await new WorldChatTargetReads({ getJobs: () => jobs }).call(lease, store.getBundle(), "list_jobs", { productionId: "saltlight" });
  const rows = read.result.items as Array<{ id: string; prompt?: string }>;
  const promptOf = (id: string) => rows.find((row) => row.id === `jb_01J8E00000000000000000000${id}`)?.prompt;
  assert.equal(rows.length, 5);
  assert.equal(promptOf("1"), PROMPT, "the failed board's own prompt, not one copied from a log");
  assert.equal(promptOf("2"), PROMPT);
  assert.equal(promptOf("3"), undefined);
  assert.equal(promptOf("4"), undefined);
  assert.equal(promptOf("5"), "Come home.");
  assert.doesNotMatch(JSON.stringify(rows), /generationQuoteReferences|idempotencyKey|unexpected status/, "the rest of the request stays out, as before");
});
