import assert from "node:assert/strict";
import { it } from "node:test";
import type { DirectoryIndex } from "@arke-studio/contracts";
import { directoryFixture, sampleRelease } from "./directory-fixture.js";
import { checkCatalogue, renewalState } from "../../../scripts/check-extension-catalogue.mjs";

const day = 86400000;

it("marks renewal at seven days, escalation at two and expiry at the deadline", () => {
  const now = Date.UTC(2026, 1, 1);
  const inDays = (days: number) => renewalState(new Date(now + days * day).toISOString(), now);
  assert.deepEqual([8, 7, 2, 0, -1].map(inDays), ["current", "renew", "escalate", "expired", "expired"]);
  assert.equal(renewalState("invalid", now), "expired");
});

async function fixture() {
  // Only the stateless verifier is used. No profile or cache is opened.
  const { first, second, draft, skill } = await directoryFixture("unused");
  const owner = { namespace: "example", publisher: "pilot", publisherId: 101, maintainers: [11] };
  const current: DirectoryIndex = { ...draft, releases: [skill.item] };
  const responses = new Map<string, () => Response>([
    ["https://api.github.com/repos/pilot/examples", () => Response.json({ owner: { id: 101 }, has_issues: true })],
    ["https://api.github.com/repos/pilot/examples/releases/tags/v1.0.0",
      () => Response.json({ immutable: true, draft: false, tag_name: "v1.0.0" })],
    ["https://api.github.com/repos/pilot/examples/commits/refs/tags/v1.0.0", () => Response.json({ sha: skill.item.sourceCommit })],
    [skill.item.asset, () => new Response(new Uint8Array(skill.bytes))],
  ]);
  const requests: string[] = [];
  const request: typeof fetch = async (url, options) => {
    requests.push(String(url));
    assert.equal(options?.credentials, "omit");
    assert.equal(options?.redirect, "manual");
    assert(!options.headers && !options.body);
    return responses.get(String(url))?.() ?? new Response(null, { status: 404 });
  };
  const check = (index = current, previous?: DirectoryIndex, registry = [owner]) =>
    checkCatalogue(Buffer.from(first.sign(index)), [first.pin], registry, previous, request);
  return { first, second, skill, owner, current, check, request, requests, responses };
}

it("verifies the first index, identical repeats and renewals without re-fetching withdrawn assets", async () => {
  const { check, current, requests, skill } = await fixture();
  const initial = await check();
  await check(current, initial.index);
  const next = { ...current, sequence: 2, expires: new Date(Date.now() + 30 * day - 120000).toISOString() };
  assert.equal((await check(next, current)).state, "current");
  assert.equal(requests.filter(url => url === skill.item.asset).length, 3);
  requests.length = 0;
  const withdrawn = { ...next, sequence: 3, releases: [{ ...skill.item, review: "withdrawn" as const }] };
  await check(withdrawn, next);
  await assert.rejects(check({ ...next, sequence: 4 }, withdrawn), /withdrawals/);
  await assert.rejects(check(current, next), /newer/);
  assert.deepEqual(requests, []);
});

it("shares metadata across packs and keeps the read token off downloads", async () => {
  const { first, current, responses, owner } = await fixture();
  const second = await sampleRelease("fireflies");
  responses.set(second.item.asset, () => new Response(new Uint8Array(second.bytes)));
  let calls = 0;
  const request: typeof fetch = async (url, options) => {
    const api = String(url).startsWith("https://api.github.com/");
    assert.equal(options?.redirect, "manual");
    assert.equal(new Headers(options.headers).get("authorization"), api ? "Bearer fixture" : null);
    calls++;
    return responses.get(String(url))!();
  };
  const bytes = Buffer.from(first.sign({ ...current, releases: [...current.releases, second.item] }));
  await checkCatalogue(bytes, [first.pin], [owner], undefined, request, Date.now(), "fixture");
  assert.equal(calls, 5);
});

it("rejects stale, untrusted or incompatible listings before downloading", async () => {
  const { first, second, current, check, requests, owner, skill, request } = await fixture();
  await assert.rejects(checkCatalogue(Buffer.from(second.sign(current)), [first.pin], [owner], undefined, request), /signature/);
  await assert.rejects(check({ ...current, expires: new Date(Date.now() - 1).toISOString() }), /clock/);
  await assert.rejects(check({ ...current, issued: new Date(Date.now() + 60000).toISOString() }), /clock/);
  assert.throws(() => first.sign({ ...current, expires: new Date(Date.now() + 31 * day).toISOString() }), /30 days/);
  assert.throws(() => first.sign({ ...current, releases: [skill.item, skill.item] }), /unique versions/);
  await assert.rejects(check(current, undefined, []), /example.fantasy.*publisher/);
  await assert.rejects(check({ ...current, releases: [{ ...skill.item, apiVersion: 2 }] }), /platform/);
  assert.deepEqual(requests, []);
});

it("checks the real repository identity, immutable release, source commit, asset and manifest", async () => {
  const { check, current, responses, skill } = await fixture();
  const [repo, release, source, asset] = [...responses.keys()];
  for (const url of [repo!, release!, source!]) {
    const original = responses.get(url)!;
    responses.set(url, () => Response.json({}));
    await assert.rejects(check(), /example.fantasy/);
    responses.set(url, original);
  }
  await assert.rejects(check({ ...current, releases: [{ ...skill.item, name: "Wrong pack" }] }), /manifest/);
  for (const response of [
    () => new Response(null, { status: 404 }),
    () => Response.redirect("https://example.org/unexpected", 302),
    () => new Response(new Uint8Array(skill.bytes.length)),
    () => new Response(new Uint8Array(skill.bytes.length + 1)),
    () => new Response("partial"),
    () => { throw new Error("Timed out"); },
  ]) {
    responses.set(asset!, response);
    await assert.rejects(check(), /example.fantasy@1.0.0/);
  }
});
