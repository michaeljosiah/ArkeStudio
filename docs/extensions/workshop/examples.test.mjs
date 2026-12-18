import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { extensionSkillId, readExtensionManifest } from "@arke-studio/extension-sdk";

async function load(folder) {
  return readExtensionManifest(await readFile(folder + "/extension.json"));
}

test("the skill identifies its author and has readable guidance", async () => {
  const pack = await load("writer.fantasy");
  const [skill] = pack.contributes.skills;
  assert.equal(extensionSkillId(pack, skill), "writer.fantasy/magic");
  assert.ok((await readFile("writer.fantasy/" + skill.bodyPath, "utf8")).trim());
});

test("the keeper links to the ford", async () => {
  const [keeper, ford] = (await load("writer.river")).contributes.starter.sheets;
  assert.ok(keeper.links.includes(ford.id));
});

test("the fireflies use floating lights", async () => {
  const [look] = (await load("writer.summer")).contributes.effects;
  assert.deepEqual(look.base, { id: "lights", version: 1 });
});
