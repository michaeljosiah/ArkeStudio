import assert from "node:assert/strict";
import { it } from "node:test";
import { AgentAttention, type WaitingAgentCard } from "../src/agent-attention.js";

/**
 * "A card is waiting for you in Arke" (SPEC-067 R-26), with the window and the taskbar stood in
 * for. What the approval window then does is its own test (agent-approval.test.ts).
 */
const CLAUDE = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };
const card = (title: string): WaitingAgentCard =>
  ({ worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", conversationId: "conv_claude", client: CLAUDE, title });

function harness(options: { focused?: boolean } = {}) {
  const state = { focused: options.focused ?? false };
  const flashes: boolean[] = [];
  let called = 0;
  const attention = new AgentAttention({ isFocused: () => state.focused, flash: on => flashes.push(on), callOver: () => { called += 1; } });
  return { attention, state, flashes, called: () => called };
}

it("does nothing while the window is in front: the thread list already shows the card", () => {
  const h = harness({ focused: true });
  h.attention.cardWaiting(card("Rename scene 4"));
  assert.deepEqual([h.flashes, h.called()], [[], 0]);
  h.attention.focused();
  assert.deepEqual(h.flashes, [], "nothing was flashing, so nothing is stopped");
});

it("flashes the taskbar and calls the person over for every card", () => {
  const h = harness();
  for (const title of ["One", "Two", "Three"]) h.attention.cardWaiting(card(title));
  assert.deepEqual([h.flashes, h.called()], [[true, true, true], 3]);
});

it("stops flashing when the window comes to the front, and starts again for the next card", () => {
  const h = harness();
  h.attention.cardWaiting(card("Rename scene 4"));
  h.state.focused = true;
  h.attention.focused();
  h.attention.focused();
  assert.deepEqual(h.flashes, [true, false], "told to stop once");
  h.state.focused = false;
  h.attention.cardWaiting(card("Rename scene 5"));
  assert.deepEqual(h.flashes, [true, false, true]);
});
