import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_SETTINGS_PAGES } from "@arke-studio/contracts";
import { SETTINGS_SECTIONS } from "../src/screens/settings.js";

/*
 * `open_settings` (SPEC-067 R-36) brings the Studio forward on a Settings page a paired agent
 * names. The names an agent may pass are the rail's own addresses, so a page renamed or retired
 * in the rail cannot leave the tool offering an address that lands somewhere else.
 */
it("offers an agent only pages the Settings rail has, under the rail's own addresses", () => {
  const rail = SETTINGS_SECTIONS.map(([id]) => id as string);
  for (const page of AGENT_SETTINGS_PAGES) assert.ok(rail.includes(page), `${page} is a page in the rail`);
  // The one page left out on purpose: it installs a sample world, which is nothing an agent hands over.
  assert.deepEqual(rail.filter(id => !(AGENT_SETTINGS_PAGES as readonly string[]).includes(id)), ["sample-world"]);
});
