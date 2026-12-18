import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { ExtensionCatalogueSchema, ExtensionPanelSchema, readExtensionManifest } from "@arke-studio/contracts";
import { defaults, inspectors, preferenceKey, preferences, readPrefs, repetitions, savePreferences } from "../src/lib/inspector.js";

function profile() {
  const data = new Map<string, string>();
  return { getItem: (id: string) => data.get(id) ?? null, setItem: (id: string, value: string) => data.set(id, value),
    removeItem: (id: string) => data.delete(id) };
}

it("migrates placement and resets per world and profile without serializing extra data", () => {
  const a = profile();
  const b = profile();
  const id = "writer.inspector/continuity";
  a.setItem(preferenceKey(id), JSON.stringify({ version: 1, pinned: true, token: "private" }));
  assert.deepEqual(preferences(a, id), { ...defaults, placement: "pinned" });
  assert.deepEqual(preferences(b, id), defaults);
  assert.equal(readPrefs('{"version":3}'), null);
  const override = { ...defaults, sensitivity: "low" as const, unrelatedWorld: "private" };
  savePreferences(a, id, "one", override);
  assert(!a.getItem(preferenceKey(id, "one"))!.includes("private"));
  assert.equal(preferences(a, id, "one").sensitivity, "low");
  assert.equal(preferences(a, id, "two").placement, "pinned");
  savePreferences(a, id, "one", null);
  assert.equal(preferences(a, id, "one").placement, "pinned");
  savePreferences(b, id, undefined, override);
  savePreferences(a, id, undefined, null);
  assert.deepEqual(preferences(a, id), defaults);
  assert.equal(preferences(b, id).sensitivity, "low");
});

it("accepts the sample and refuses links, markup, nesting, duplicate IDs and foreign actions", async () => {
  const pack = readExtensionManifest(await readFile(new URL("../../../docs/extensions/inspector/extension.json", import.meta.url)));
  const panel = pack.contributes.panels![0]!;
  const controls = panel.controls.filter(c => c.kind !== "button");
  for (const extra of [{ href: "https://example.org" }, { label: "<img>" }, { command: "other.pack/change" },
    { controls: panel.controls }, { label: "x".repeat(161) }]) {
    assert(!ExtensionPanelSchema.safeParse({ ...panel, controls: [...controls,
      { kind: "button", label: "Try", command: "check-repetition", ...extra }] }).success);
  }
  assert.throws(() => readExtensionManifest(Buffer.from(JSON.stringify({ ...pack, contributes: { panels: [panel, panel] } }))));
  const catalogue = ExtensionCatalogueSchema.parse({ revision: randomUUID(), status: "ready", packages: [{
    id: pack.id, name: pack.name, revision: randomUUID(), enabled: true, version: pack.version, skills: [], panels: [panel],
  }] });
  assert.equal(inspectors(catalogue)[0]!.id, "writer.inspector/continuity");
  assert.deepEqual(inspectors({ ...catalogue, status: "safe-mode" }), []);
  assert.deepEqual(inspectors({ ...catalogue, packages: catalogue.packages.map(p => ({ ...p, enabled: false })) }), []);
});

it("keeps output bounded and local to each command even if another check fails", () => {
  assert.throws(() => repetitions("a".repeat(128001), "normal"));
  assert.deepEqual(repetitions("Río Azul río azul", "high"), ["Words 3–4 repeat words 1–2."]);
  assert.deepEqual(repetitions("Río Azul río azul", "normal"), []);
  assert.equal(repetitions("a b c ".repeat(1000), "normal").length, 10);
});
