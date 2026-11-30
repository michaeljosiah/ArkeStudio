import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorldChatLoaded } from "@arke-studio/contracts";
import { AgentDecisionLines } from "../src/screens/world-chat.js";

const client = { id: "11111111-1111-4111-8111-111111111111", name: "Codex" };
const decision = (actionId: string, answeredInMs: number, decided: "approve" | "deny" = "approve") => ({
  client, actionId, requestId: "01JZZZZZZZZZZZZZZZZZZZZZZZ", decision: decided, surface: "client-form" as const, shownAt: "2026-11-30T12:00:00.000Z",
  answeredAt: "2026-11-30T12:00:01.000Z", answeredInMs, fast: answeredInMs < 300,
});

// SPEC-067 R-20, R-28: who decided where and how fast, newest first; a fast answer is flagged.
it("names each card decided in the agent, and flags one answered too fast to have been read", () => {
  const actions = [{ actionId: "act_a", shown: { title: "Rename the world" } }, { actionId: "act_b", shown: { title: "Retire a sheet" } }] as unknown as WorldChatLoaded["actions"];
  const html = renderToStaticMarkup(<AgentDecisionLines decisions={[decision("act_a", 1_400), decision("act_b", 120, "deny")]} actions={actions} />);
  assert.ok(html.indexOf("Retire a sheet") < html.indexOf("Rename the world"), "newest first");
  assert.match(html, /Rename the world · approved in Codex · 1\.4 s/);
  assert.match(html, /Retire a sheet · denied in Codex · 120 ms/);
  assert.equal((html.match(/is-fast/g) ?? []).length, 1);
  assert.match(html, /title="Answered in under 300 ms"/);
});
