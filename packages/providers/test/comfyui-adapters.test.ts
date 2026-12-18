import assert from "node:assert/strict";
import { test } from "node:test";
import { AdapterReleaseSchema } from "@arke-studio/contracts";
import { HEARMEMAN_ADAPTERS } from "../src/comfyui/hearmeman.generated.js";
import { H3_ADAPTER_BUNDLES } from "../src/comfyui/adapter-bundles.js";
import { recipeWithAdapters, adapterValidationCandidate } from "../src/comfyui/adapters.js";
import { ComfyUiClient } from "../src/clients/comfyui.js";
import { comfyUiRecipeById, comfyUiRecipeIdentity } from "../src/comfyui/recipes.js";

// The first intake (de4c3bc6, 2026-09-24) was fourteen files; 4ef8eece (2026-12-14) added five and
// dropped HMMisDogV2, which stays pinned as withdrawn so saved takes still resolve.
const FIRST_INTAKE = HEARMEMAN_ADAPTERS.filter(row => row.source.revision === "de4c3bc6122e68b88407c03dfecf521c803f098d");

test("pinned inventory accounts for all 19 artifacts without claiming GPU verification", () => {
  assert.equal(HEARMEMAN_ADAPTERS.length, 19);
  assert.equal(FIRST_INTAKE.length, 14);
  assert.equal(HEARMEMAN_ADAPTERS.reduce((sum, row) => sum + row.source.bytes, 0), 6549083376);
  assert.deepEqual(HEARMEMAN_ADAPTERS.filter(row => row.availability === "withdrawn").map(row => row.displayName), ["HMMisDogV2"]);
  for (const row of HEARMEMAN_ADAPTERS) {
    assert.ok(row.id.endsWith(row.source.sha256));
    assert.match(row.source.revision, /^(de4c3bc6|4ef8eece)/);
    assert.ok(row.label, `${row.displayName} has a plain label`);
    assert.ok(row.compatibility.every(pair => pair.state !== "verified"));
    // Untested pairings run now, so the reference checkpoint's known failure is recorded as such.
    assert.equal(row.compatibility.find(pair => pair.recipeId === "comfyui-h3-reference-video")!.state, "incompatible");
    for (const id of row.supersedes) assert.ok(HEARMEMAN_ADAPTERS.some(prior => prior.id === id && prior.adapterId === row.adapterId));
  }
  assert.equal(new Set(HEARMEMAN_ADAPTERS.map(row => row.label)).size, 19);
  // The second intake arrived untested; the owner has since accepted only the Motion 4 + detail
  // members at 480p (2026-12-18).
  for (const row of HEARMEMAN_ADAPTERS.filter(row => row.source.revision.startsWith("4ef8eece"))) {
    const approved = row.compatibility.filter(pair => pair.state === "owner-approved").map(pair => pair.recipeId);
    assert.deepEqual(approved, ["HMNSFW_V4", "HMPussyV2"].includes(row.displayName) ? ["comfyui-h3-video"] : [], `${row.displayName} approvals`);
  }
});

const allFourteen = () => H3_ADAPTER_BUNDLES.find(bundle => bundle.id === "minimax-h3-all-adult-v1")!;

test("the experimental bundle chains all fourteen pinned adapters and freezes every dependency", () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!, before = structuredClone(base);
  const bundle = allFourteen(), selected = bundle.selections;
  assert.equal(selected.length, 14);
  assert.deepEqual(selected.map(row => row.releaseId).sort(), FIRST_INTAKE.map(row => row.id).sort());
  const composed = recipeWithAdapters(base, selected);
  assert.deepEqual(base, before);
  selected.forEach((row, i) => {
    const node = composed.graph[`arke_adapter_${i}`]!;
    assert.equal(node.inputs.strength_model, 1);
    assert.equal(node.inputs.lora_name, `arke/${row.sha256}.safetensors`);
    assert.deepEqual(node.inputs.model, i ? [`arke_adapter_${i - 1}`, 0] : base.graph["3"]!.inputs.model);
    assert.ok(composed.requires.checkpoints.some(file => file.sha256 === row.sha256));
  });
  assert.deepEqual(composed.graph["3"]!.inputs.model, ["arke_adapter_13", 0]);
  assert.deepEqual(comfyUiRecipeIdentity(composed).adapters, selected);
  assert.deepEqual(composed.hardware, base.hardware);
  assert.equal(bundle.status, "experimental");
  assert.throws(() => recipeWithAdapters(base, selected.slice(1)), /bundle/);
  assert.throws(() => recipeWithAdapters(base, [...selected].reverse()), /bundle/);
  // The bundle is declared for 480p only; on 768p it is refused as an undeclared combination.
  assert.throws(() => recipeWithAdapters(comfyUiRecipeById("comfyui-h3-video-768")!, selected), /bundle/);
  // Tuning a member inside its pairing's range keeps the bundle; leaving the range does not.
  const tuned = selected.map((row, i) => i === 6 ? { ...row, strength: 0.4 } : row);
  assert.equal(recipeWithAdapters(base, tuned).graph["arke_adapter_6"]!.inputs.strength_model, 0.4);
  assert.throws(() => recipeWithAdapters(base, selected.map((row, i) => i === 6 ? { ...row, strength: 0.1 } : row)), /strength/);
  const altered = structuredClone(HEARMEMAN_ADAPTERS);
  const member = altered.find(row => row.id === selected[13]!.releaseId)!;
  member.compatibility[0] = { recipeId: base.id, state: "incompatible", reason: "Fixture incompatible" };
  assert.throws(() => recipeWithAdapters(base, selected, altered), /Fixture incompatible/);
});

test("bundle submission resolves every engine filename and retains all frozen choices", async () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!, selected = allFourteen().selections;
  const composed = recipeWithAdapters(base, selected), identity = comfyUiRecipeIdentity(composed);
  let submitted: Record<string, { inputs: Record<string, unknown> }> | undefined, guarded = 0;
  const names = selected.map((row, i) => `arke${i % 2 ? "\\" : "/"}${row.sha256}.safetensors`);
  const client = new ComfyUiClient(async (url, init) => {
    if (url.endsWith("/system_stats")) return Response.json({ system: { comfyui_version: "0.33.1" } });
    if (url.endsWith("/object_info/LoraLoaderModelOnly")) return Response.json({ LoraLoaderModelOnly: { input: { required: { lora_name: [names] } } } });
    if (url.endsWith("/prompt")) { submitted = JSON.parse(String(init?.body)).prompt; return Response.json({ prompt_id: "fixture-bundle" }); }
    throw new Error(`Unexpected request: ${url}`);
  }, () => "http://127.0.0.1:8188", async () => ({ ok: true }), undefined, undefined, undefined, undefined, async () => { guarded++; });
  try {
    await client.submit("", { model: base.id, capability: "video", recipe: identity,
      params: { prompt: "A red cube moves.", seed: 1, durationSec: 5, aspect: "16:9", adapters: selected } });
    assert.ok(guarded > 0);
    names.forEach((name, i) => assert.equal(submitted![`arke_adapter_${i}`]!.inputs.lora_name, name));
    assert.deepEqual(identity.adapters, selected);
    assert.deepEqual(submitted!["3"]!.inputs.model, ["arke_adapter_13", 0]);
  } finally { client.dispose(); }
});

test("selection changes only the declared model slot, freezes exact provenance and raises measured floors", () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!;
  const before = structuredClone(base);
  const release = AdapterReleaseSchema.parse({ ...HEARMEMAN_ADAPTERS[0], compatibility: [{ recipeId: base.id, state: "verified", reason: "Fixture only",
    evidence: "Synthetic graph test, not GPU evidence", minStrength: 0.25, maxStrength: 1,
    minEngineVersion: "0.37.0", exercisedThroughVersion: "0.37.0",
    hardware: { minVramMb: 12000, minFreeVramMb: 6000, minMemMb: 32000, minFreeMemMb: 20000 } }] });
  const selection = [{ releaseId: release.id, sha256: release.source.sha256, strength: 0.5 }];
  assert.equal(recipeWithAdapters(base, []), base);
  const composed = recipeWithAdapters(base, selection, [release]);
  assert.deepEqual(base, before);
  assert.deepEqual(composed.graph["3"]!.inputs.model, ["arke_adapter_0", 0]);
  assert.deepEqual(composed.graph.arke_adapter_0!.inputs.model, base.graph["3"]!.inputs.model);
  assert.equal(composed.graph.arke_adapter_0!.inputs.lora_name, `arke/${release.source.sha256}.safetensors`);
  assert.ok(composed.hardware.minVramMb >= 12000);
  assert.deepEqual(comfyUiRecipeIdentity(composed).adapters, selection);
  assert.notEqual(comfyUiRecipeIdentity(composed).templateDigest, comfyUiRecipeIdentity(base).templateDigest);
  assert.notEqual(comfyUiRecipeIdentity(composed).dependencyDigest, comfyUiRecipeIdentity(base).dependencyDigest);
  assert.throws(() => recipeWithAdapters(base, [{ ...selection[0], strength: 1.5 }], [release]), /strength/);
  // An untested pairing runs under the base recipe's own guards, inventing no floors (2026-12-18).
  const untested = recipeWithAdapters(base, selection, [{ ...release, compatibility: [{ recipeId: base.id, state: "unverified", reason: "GPU validation pending" }] }]);
  assert.deepEqual(untested.hardware, base.hardware);
  assert.deepEqual(untested.engine, base.engine);
  assert.throws(() => recipeWithAdapters(base, selection, [{ ...release, compatibility: [{ recipeId: base.id, state: "incompatible", reason: "Fixture incompatible" }] }]), /incompatible/);
  assert.throws(() => recipeWithAdapters(base, [{ ...selection[0], sha256: "f".repeat(64) }], [release]), /changed/);
});

test("the maintainer candidate does not grant production verification or bypass the host guard", async () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!;
  const release = { ...HEARMEMAN_ADAPTERS[0]!, compatibility: [{ recipeId: base.id, state: "incompatible" as const, reason: "Fixture incompatible" }] };
  const selections = [{ releaseId: release.id, sha256: release.source.sha256, strength: 1 }];
  const before = structuredClone(release);
  const candidate = adapterValidationCandidate(base, selections, [release]);
  assert.deepEqual(release, before);
  assert.deepEqual(candidate.adapters, selections);
  assert.throws(() => recipeWithAdapters(base, selections, [release]), /incompatible/);
  const client = new ComfyUiClient(async () => { throw new Error("Must refuse before HTTP"); }, () => "http://127.0.0.1:8188",
    async () => ({ ok: true }), undefined, undefined, undefined, undefined, undefined,
    adapterValidationCandidate);
  try {
    await assert.rejects(client.submit("", { model: base.id, capability: "video", recipe: comfyUiRecipeIdentity(candidate),
      params: { adapters: selections } }), /authorization is unavailable/);
  } finally { client.dispose(); }
});

test("all fourteen owner approvals preserve actual coverage and the base recipe guards", () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!;
  const outcomes: Record<string, number> = {};
  for (const release of FIRST_INTAKE) {
    const pair = release.compatibility.find(row => row.recipeId === base.id)!;
    assert.equal(pair.state, "owner-approved");
    const coverage = pair.ownerApproval!.generation;
    outcomes[coverage] = (outcomes[coverage] ?? 0) + 1;
    const selected = [{ releaseId: release.id, sha256: release.source.sha256, strength: 1 }];
    const composed = recipeWithAdapters(base, selected);
    assert.deepEqual(composed.hardware, base.hardware);
    assert.deepEqual(composed.engine, base.engine);
    // The owner widened every 480p pairing to 0.2–1 (2026-09-30); outside it is still refused.
    assert.equal(recipeWithAdapters(base, [{ ...selected[0]!, strength: 0.5 }]).graph["arke_adapter_0"]!.inputs.strength_model, 0.5);
    assert.throws(() => recipeWithAdapters(base, [{ ...selected[0]!, strength: 0.1 }]), /strength/);
    assert.throws(() => recipeWithAdapters(base, [{ ...selected[0]!, strength: 1.2 }]), /strength/);
    if (pair.recommendedStrength !== undefined) assert.ok(pair.recommendedStrength >= pair.minStrength! && pair.recommendedStrength <= pair.maxStrength!);
    // 768p is owner-approved only for the Motion + anatomy members (2026-09-30); the rest wait.
    const at768 = comfyUiRecipeById("comfyui-h3-video-768")!;
    if (MOTION_ANATOMY.includes(release.displayName)) {
      const pair768 = release.compatibility.find(row => row.recipeId === at768.id)!;
      assert.equal(pair768.state, "owner-approved");
      assert.equal(pair768.ownerApproval!.generation, "not-run");
      assert.deepEqual(recipeWithAdapters(at768, selected).hardware, at768.hardware);
    } else {
      // Untested at 768p: it runs on the base recipe's guards (2026-12-18).
      assert.equal(release.compatibility.find(row => row.recipeId === at768.id)!.state, "unverified");
      assert.deepEqual(recipeWithAdapters(at768, selected).hardware, at768.hardware);
    }
    assert.throws(() => recipeWithAdapters(comfyUiRecipeById("comfyui-h3-reference-video")!, selected), /FL2VA/);
  }
  assert.deepEqual(outcomes, { completed: 10, "memory-blocked": 2, "not-run": 2 });
});

const MOTION_ANATOMY = ["hmpussy_v6_epoch30", "HMBreastsV2", "HMNSFW-AIO-V2.5"];

test("the motion + anatomy bundle chains the publisher's three, anatomy underneath, at the owner's 0.5 / 0.4 / 0.8, on 480p and 768p", () => {
  for (const [id, recipeId] of [["minimax-h3-motion-anatomy-v1", "comfyui-h3-video"], ["minimax-h3-motion-anatomy-768-v1", "comfyui-h3-video-768"]] as const) {
    const base = comfyUiRecipeById(recipeId)!;
    const bundle = H3_ADAPTER_BUNDLES.find(row => row.id === id)!;
    assert.equal(bundle.recipeId, recipeId);
    const names = bundle.selections.map(row => HEARMEMAN_ADAPTERS.find(release => release.id === row.releaseId)!.displayName);
    assert.deepEqual(names, MOTION_ANATOMY);
    const composed = recipeWithAdapters(base, bundle.selections);
    bundle.selections.forEach((row, i) => assert.equal(composed.graph[`arke_adapter_${i}`]!.inputs.strength_model, row.strength));
    assert.deepEqual(bundle.selections.map(row => row.strength), [0.5, 0.4, 0.8]);
    assert.deepEqual(composed.graph[base.adapterSlot![0]]!.inputs.model, ["arke_adapter_2", 0]);
    assert.throws(() => recipeWithAdapters(base, [...bundle.selections].reverse()), /bundle/);
    assert.throws(() => recipeWithAdapters(base, bundle.selections.slice(0, 2)), /bundle/);
  }
  // Each recipe declares its own bundle; the same three selections match the 768p one, so a saved
  // 480p choice carries over when the model changes.
  const at480 = H3_ADAPTER_BUNDLES.find(row => row.id === "minimax-h3-motion-anatomy-v1")!;
  assert.equal(H3_ADAPTER_BUNDLES.filter(row => row.recipeId === "comfyui-h3-video-768").length, 2);
  assert.ok(recipeWithAdapters(comfyUiRecipeById("comfyui-h3-video-768")!, at480.selections));
});

test("adapter transport follows the engine's filename spelling and rejects missing or unrelated paths", async () => {
  const base = comfyUiRecipeById("comfyui-h3-video")!, release = HEARMEMAN_ADAPTERS[0]!;
  const selected = [{ releaseId: release.id, sha256: release.source.sha256, strength: 1 }];
  const candidate = adapterValidationCandidate(base, selected);
  for (const name of [`arke/${release.source.sha256}.safetensors`, `arke\\${release.source.sha256}.safetensors`, `other/${release.source.sha256}.safetensors`]) {
    let sent: unknown;
    const client = new ComfyUiClient(async (url, init) => {
      if (url.endsWith("/system_stats")) return Response.json({ system: { comfyui_version: "0.33.1" } });
      if (url.endsWith("/object_info/LoraLoaderModelOnly")) return Response.json({ LoraLoaderModelOnly: { input: { required: { lora_name: [[name]] } } } });
      if (url.endsWith("/prompt")) { sent = JSON.parse(String(init?.body)).prompt.arke_adapter_0.inputs.lora_name; return Response.json({ prompt_id: "fixture-prompt" }); }
      throw new Error(`Unexpected request: ${url}`);
    }, () => "http://127.0.0.1:8188", async () => ({ ok: true }), undefined, undefined, undefined, undefined, async () => {}, adapterValidationCandidate);
    try {
      const dispatch = client.submit("", { model: base.id, capability: "video", recipe: comfyUiRecipeIdentity(candidate),
        params: { prompt: "A red cube moves.", seed: 1, durationSec: 5, aspect: "16:9", adapters: selected } });
      if (name.startsWith("other/")) { await assert.rejects(dispatch, /not advertised/); assert.equal(sent, undefined); }
      else { await dispatch; assert.equal(sent, name); }
      assert.equal(candidate.graph.arke_adapter_0!.inputs.lora_name, `arke/${release.source.sha256}.safetensors`);
    } finally { client.dispose(); }
  }
});

test("the Motion 4 bundle follows the publisher's V4 recipe, detail underneath, and is the default on 480p and 768p", () => {
  for (const [id, recipeId] of [["minimax-h3-motion4-anatomy-v1", "comfyui-h3-video"], ["minimax-h3-motion4-anatomy-768-v1", "comfyui-h3-video-768"]] as const) {
    const base = comfyUiRecipeById(recipeId)!, bundle = H3_ADAPTER_BUNDLES.find(row => row.id === id)!;
    const members = bundle.selections.map(row => HEARMEMAN_ADAPTERS.find(release => release.id === row.releaseId && release.source.sha256 === row.sha256)!);
    assert.deepEqual(members.map(release => release.displayName), ["HMPussyV2", "HMBreastsV2", "HMPenis_v2_e35", "HMNSFW_V4"]);
    assert.ok(members.every(release => release.availability === "current"));
    assert.deepEqual(bundle.selections.map(row => row.strength), [0.3, 0.3, 0.3, 0.8]);
    const composed = recipeWithAdapters(base, bundle.selections);
    assert.deepEqual(composed.graph[base.adapterSlot![0]]!.inputs.model, ["arke_adapter_3", 0]);
    assert.deepEqual(composed.hardware, base.hardware);
    // The owner made it the default after take 13 (2026-12-18), one default per recipe, and
    // accepted all four members at 480p; at 768p they are still untested.
    assert.equal(bundle.default, true);
    assert.equal(H3_ADAPTER_BUNDLES.filter(row => row.recipeId === recipeId && row.default).length, 1);
    const states = members.map(release => release.compatibility.find(pair => pair.recipeId === recipeId)!.state);
    if (recipeId === "comfyui-h3-video") assert.ok(states.every(state => state === "owner-approved"));
    else assert.ok(states.includes("unverified"));
  }
});
