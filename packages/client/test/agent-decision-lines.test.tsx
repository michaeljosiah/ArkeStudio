import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { AGENT_GRANT_MS, AGENT_STANDING_MS, type WorldChatLoaded } from "@arke-studio/contracts";
import { AgentDecisionLines, AgentGrantLines } from "../src/screens/world-chat.js";

const client = { id: "11111111-1111-4111-8111-111111111111", name: "Codex" };
const decision = (actionId: string, answeredInMs: number, decided: "approve" | "deny" = "approve") => ({
  client, actionId, requestId: "01JZZZZZZZZZZZZZZZZZZZZZZZ", decision: decided, surface: "client-form" as const, shownAt: "2026-11-30T12:00:00.000Z",
  answeredAt: "2026-11-30T12:00:01.000Z", answeredInMs, fast: answeredInMs < 300,
});
const GRANT = "01JZZZZZZZZZZZZZZZZZZZZZZG";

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

// SPEC-067 R-25: a card a grant approved says so. It was nobody's answer just now, so it has no
// speed, and its zero milliseconds are never a fast answer.
it("names a card approved by a grant as the grant's", () => {
  const actions = [{ actionId: "act_a", shown: { title: "Rename scene 4" } }] as unknown as WorldChatLoaded["actions"];
  const granted = { ...decision("act_a", 0), surface: "session-grant" as const, fast: false, grantId: GRANT };
  const html = renderToStaticMarkup(<AgentDecisionLines decisions={[granted]} actions={actions} />);
  assert.match(html, />Rename scene 4 · approved by grant · Codex</);
  assert.doesNotMatch(html, /0 ms|is-fast/);
});

it("shows each live grant as what it approves and until when, with End for the owner", async () => {
  const grantedAt = "2026-11-30T12:00:00.000Z";
  const grants = [
    { client, grantId: GRANT, actionKind: "world-chat-bible-edit", fromActionId: "act_a", grantedAt },
    { client, grantId: "01JZZZZZZZZZZZZZZZZZZZZZZH", actionKind: "world-chat-some-new-kind", fromActionId: "act_b", grantedAt },
  ] as unknown as NonNullable<WorldChatLoaded["agentGrants"]>;
  // Eight hours on, in this machine's own time, as the line is read.
  const at = new Date(Date.parse(grantedAt) + AGENT_GRANT_MS);
  const until = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const plain = renderToStaticMarkup(<AgentGrantLines grants={grants} />);
  assert.match(plain, new RegExp(`>Approving Bible edits · until ${until}<`));
  assert.match(plain, new RegExp(`>Approving some new kind · until ${until}<`), "a kind with no label yet still reads as words");
  // A standing approval's grant is named for what it covers, and a sheet's for what it is (issue 3668).
  const standing = renderToStaticMarkup(<AgentGrantLines grants={[{ ...grants[0]!, actionKind: "agent-standing:changes" }, { ...grants[0]!, grantId: "01JZZZZZZZZZZZZZZZZZZZZZZS", actionKind: "world-chat-sheet" }]} />);
  // Its own line runs to the end of its day, where "Approve all like this" runs eight hours.
  const day = new Date(Date.parse(grantedAt) + AGENT_STANDING_MS);
  assert.match(standing, new RegExp(`>Approving changes to this world · until ${String(day.getHours()).padStart(2, "0")}:${String(day.getMinutes()).padStart(2, "0")}<`));
  assert.match(standing, new RegExp(`>Approving sheets · until ${until}<`));
  assert.doesNotMatch(plain, /<button/, "no owner bridge (a browser, a phone): the line alone");

  const dom = parseHTML("<html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
  const element = dom.document.createElement("div"); dom.document.body.append(element);
  const root = createRoot(element), ended: string[] = [];
  await act(async () => { root.render(<AgentGrantLines grants={grants} onEnd={id => ended.push(id)} />); });
  const buttons = [...element.querySelectorAll("button")];
  assert.deepEqual(buttons.map(button => button.textContent), ["End", "End"], "labels only");
  await act(async () => { buttons[0]!.click(); });
  assert.deepEqual(ended, [GRANT]);
  await act(async () => root.unmount());
});
