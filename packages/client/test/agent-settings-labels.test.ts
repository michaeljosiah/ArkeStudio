import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_ROUTED_CAPABILITY_LABELS } from "@arke-studio/contracts";
import { CAPABILITY_LABEL } from "../src/screens/settings-parts.js";

/*
 * A paired agent's settings card (SPEC-067 R-33) names a routing default as its Settings row does:
 * "Model for Images". The coordinator words the card, and the names are the screen's, so a row
 * renamed here cannot leave the card calling the setting something the person never sees.
 */
it("names a routing default on an agent's card as Settings › General names its row", () => {
  for (const [capability, label] of Object.entries(AGENT_ROUTED_CAPABILITY_LABELS)) {
    assert.equal(label, CAPABILITY_LABEL[capability as keyof typeof CAPABILITY_LABEL], capability);
  }
});
