import assert from "node:assert/strict";
import { it } from "node:test";
import type { BackgroundNotificationPreference } from "@arke-studio/contracts";
import { AGENT_NOTICE_EVERY_MS, AgentAttention, type WaitingAgentCard } from "../src/agent-attention.js";

/**
 * "A card is waiting for you in Arke" (SPEC-067 R-26), with the window, the taskbar and Windows
 * stood in for. What brings the window back on a click is the notification helper's, and its test
 * (background-notifications.test.ts); here a click is whatever that helper then runs.
 */
const CLAUDE = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };
const CODEX = { id: "22222222-2222-4222-8222-222222222222", name: "Codex" };
const card = (title: string, client = CLAUDE, conversationId = "conv_claude"): WaitingAgentCard =>
  ({ worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", conversationId, client, title });

function harness(options: { focused?: boolean; preference?: BackgroundNotificationPreference } = {}) {
  const state = { focused: options.focused ?? false, preference: options.preference ?? "issues-only" as BackgroundNotificationPreference, at: 1_000_000 };
  const flashes: boolean[] = [], opened: Array<{ worldId: string; conversationId: string }> = [];
  const shown: Array<{ title: string; body: string; click: () => void }> = [];
  const attention = new AgentAttention({
    isFocused: () => state.focused,
    flash: on => flashes.push(on),
    preference: () => state.preference,
    notify: (copy, open) => shown.push({ ...copy, click: open }),
    openThread: thread => opened.push(thread),
    now: () => state.at,
  });
  return { attention, state, flashes, shown, opened };
}

it("does nothing while the window is in front: the thread list already shows the card", () => {
  const h = harness({ focused: true });
  h.attention.cardWaiting(card("Rename scene 4"));
  assert.deepEqual([h.flashes, h.shown], [[], []]);
  h.attention.focused();
  assert.deepEqual(h.flashes, [], "nothing was flashing, so nothing is stopped");
});

it("flashes the taskbar and names the client in one notification, with no story words in it", () => {
  const h = harness();
  h.attention.cardWaiting(card("Rename scene 4"));
  assert.deepEqual(h.flashes, [true]);
  assert.deepEqual(h.shown.map(({ title, body }) => ({ title, body })), [{ title: "Claude Code is waiting in Arke Studio", body: "A card needs your decision." }]);
});

it("with notifications off, the taskbar still flashes", () => {
  const h = harness({ preference: "off" });
  h.attention.cardWaiting(card("Rename scene 4"));
  assert.deepEqual([h.flashes, h.shown], [[true], []]);
  // The setting is read each time: turned back on, the next card is notified, with no burst owed from before.
  h.state.preference = "background-results-and-issues";
  h.attention.cardWaiting(card("Rename scene 5"));
  assert.equal(h.shown.length, 1);
});

it("collapses a burst into one notification a client, and flashes for every card", () => {
  const h = harness();
  for (const title of ["One", "Two", "Three"]) h.attention.cardWaiting(card(title));
  assert.deepEqual(h.flashes, [true, true, true]);
  assert.equal(h.shown.length, 1);
  h.attention.cardWaiting(card("Theirs", CODEX, "conv_codex"));
  assert.deepEqual(h.shown.map(one => one.title), ["Claude Code is waiting in Arke Studio", "Codex is waiting in Arke Studio"], "another client's card is its own news");
  h.state.at += AGENT_NOTICE_EVERY_MS - 1;
  h.attention.cardWaiting(card("Four"));
  assert.equal(h.shown.length, 2);
  h.state.at += 1;
  h.attention.cardWaiting(card("Five"));
  assert.deepEqual(h.shown.map(one => one.title), ["Claude Code is waiting in Arke Studio", "Codex is waiting in Arke Studio", "Claude Code is waiting in Arke Studio"]);
});

it("a click opens that agent's thread", () => {
  const h = harness();
  h.attention.cardWaiting(card("Rename scene 4"));
  h.attention.cardWaiting(card("Theirs", CODEX, "conv_codex"));
  h.shown[1]!.click();
  assert.deepEqual(h.opened, [{ worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", conversationId: "conv_codex" }]);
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
