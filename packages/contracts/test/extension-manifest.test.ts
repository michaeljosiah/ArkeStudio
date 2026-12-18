import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { Ajv } from "ajv";
import { z } from "zod";
import { editorSchema } from "../scripts/extension-editor-schema.js";
import { ExtensionManifestSchema, extensionSkillId, readExtensionManifest } from "../src/extension-manifest.js";

const docs = new URL("../../../docs/extensions/", import.meta.url);
const example = readFileSync(new URL("example/extension.json", docs));
const manifest = readExtensionManifest(example);
const skill = manifest.contributes.skills[0]!;

it("accepts only bounded native appearance presets with distinct IDs", () => {
  const sample = readExtensionManifest(readFileSync(new URL("fireflies/extension.json", docs)));
  const look = sample.contributes.effects![0]!;
  const parse = (effects: unknown[]) => readExtensionManifest(Buffer.from(JSON.stringify({
    ...sample, contributes: { skills: [skill], effects },
  })));
  assert.deepEqual(parse([look]).contributes.effects, [look]);
  assert.throws(() => parse([{ ...look, id: skill.id }]), /effects.0.id/);
  assert.throws(() => parse([look, look]), /effects.1.id/);
  assert.throws(() => parse(Array(9).fill(look)), /effects/);
  for (const base of [{ id: "code", version: 1 }, { id: "lights", version: 2 }])
    assert.throws(() => parse([{ ...look, base }]), /effects.0.base/);
  for (const controls of [{}, { amount: 1.1 }, { opacity: -1 }, { size: 1.2 }, { colour: "red" },
    { reaction: { enabled: true } }, { maxParticles: 1e8 }, { seed: 0 }])
    assert.throws(() => parse([{ ...look, controls }]), /effects.0.controls/);
});

it("accepts standalone native starters and refuses broken links, collisions and hidden headings", () => {
  const input = JSON.parse(readFileSync(new URL("starter/extension.json", docs), "utf8"));
  assert.deepEqual(ExtensionManifestSchema.parse(input).contributes.skills, []);
  for (const change of [{ links: ["absent"] }, { id: "forgotten-ford" }, { id: "com0" },
    { name: "Forgotten Ford" }, { sections: [{ heading: "Look", body: "X" }] },
    { sections: [{ heading: "Essence", body: "Text\n## Another" }] },
    { sections: [{ heading: "Essence", body: "  ## Appearance\nHidden" }] }]) {
    const invalid = structuredClone(input);
    Object.assign(invalid.contributes.starter.sheets[0], change);
    assert(!ExtensionManifestSchema.safeParse(invalid).success);
  }
});

it("keeps the published API 1 example readable and its identity independent of version", () => {
  assert.equal(extensionSkillId(manifest, skill), "example.fantasy/magic");
  assert.equal(extensionSkillId({ ...manifest, version: "2.0.0" }, skill), "example.fantasy/magic");
  assert.ok(readFileSync(new URL("example/" + skill.bodyPath, docs), "utf8").trim());
});

it("keeps the editor schema current and checks the same structural fixtures in Studio", () => {
  const schema = JSON.parse(readFileSync(new URL("extension.schema.json", docs), "utf8"));
  assert.deepEqual(schema, editorSchema());
  const validate = new Ajv().addFormat("date", value => z.string().date().safeParse(value).success).compile(schema);
  function check(change: object, expected: boolean) {
    const input = { ...manifest, ...change };
    assert.equal(validate(input), expected, JSON.stringify(change));
    assert.equal(ExtensionManifestSchema.safeParse(input).success, expected, JSON.stringify(change));
  }
  check({}, true);
  for (const sample of ["ink", "inspector", "continuity", "formats", "mythology", "listening", "writing"]) {
    check(JSON.parse(readFileSync(new URL(sample + "/extension.json", docs), "utf8")), true);
  }
  check({ version: "1.2.3-beta.2+build.01" }, true);
  for (const version of ["01.2.3", "1.2", "v1.2.3", "1.2.3-01"]) check({ version }, false);
  for (const id of ["core.pack", "arke.pack", "arke-studio.pack", "Example.pack", "a..b"]) check({ id }, false);
  check({ apiVersion: 99 }, false);
  check({ permissions: ["world:write"] }, false);
  check({ contributes: { plugins: [] } }, false);
  check({ contributes: { skills: [] } }, false);
  check({ entrypoint: "run.js" }, false);
  for (const bodyPath of ["../escape.md", "skills/../x.md", "skills\\x.md", "skills/aux.md", "skills/X.md"]) {
    check({ contributes: { skills: [{ ...skill, bodyPath }] } }, false);
  }
});

it("rejects ambiguous inventory and names the conflicting field", () => {
  for (const second of [{ ...skill, id: "other" }, { ...skill, bodyPath: "skills/other.md" }]) {
    const bytes = Buffer.from(JSON.stringify({ ...manifest, contributes: { skills: [skill, second] } }));
    assert.throws(() => readExtensionManifest(bytes), /skills\.1\.(bodyPath|id): Choose a unique/);
  }
});

it("refuses duplicate keys before their earlier values can be hidden", () => {
  const text = example.toString();
  const duplicate = text.replace('"title"', '"ti\\u0074le":"hidden", "title"');
  assert.throws(() => readExtensionManifest(Buffer.from(duplicate)), /duplicate key/);
  const escaped = { ...manifest, name: 'An example with { "id": and }' };
  assert.deepEqual(readExtensionManifest(Buffer.from(JSON.stringify(escaped))), escaped);
  assert.throws(() => readExtensionManifest(Buffer.from([0xff])), /UTF-8/);
  assert.throws(() => readExtensionManifest(Buffer.alloc(65537)), /64 KiB/);
  assert.throws(() => readExtensionManifest(Buffer.from(text.replace('"apiVersion": 1', '"apiVersion": 99'))), /apiVersion/);
});
