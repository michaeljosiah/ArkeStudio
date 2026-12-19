import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { AGENT_BUNDLE_READY, AGENT_CONNECT_READY, type AgentAccessCommand, type AgentAccessStatus } from "@arke-studio/contracts";
import { SettingsYourAgentsScreen, AGENT_GUIDE_URL, lastUsed } from "../src/screens/settings-your-agents.js";
import { SETTINGS_SECTIONS } from "../src/screens/settings.js";

const dom = parseHTML('<html><head><meta name="arke-remote" content="true"></head><body></body></html>');
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement,
  Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
dom.HTMLInputElement.prototype.select = () => {};
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const CODE = "11111111-1111-4111-8111-111111111111", CODEX = "22222222-2222-4222-8222-222222222222";
const REQUEST = "33333333-3333-4333-8333-333333333333";
const empty: AgentAccessStatus = { running: true, command: "arke", reason: null, pairingDuration: 90, clients: [], pending: [], connected: [] };

let hostCopies = true;
/** Mounts the page over a stubbed desktop bridge whose replies the test can change. */
async function mount(initial: AgentAccessStatus, reply?: (command: AgentAccessCommand, current: AgentAccessStatus) => AgentAccessStatus) {
  const calls: AgentAccessCommand[] = [];
  let current = initial;
  window.arke = { agentAccess: async (command: AgentAccessCommand) => {
    calls.push(command);
    if (reply) current = reply(command, current);
    // The host copies the connect line itself; a test turns it off to reach the field's fallback.
    return command.kind === "copy" && hostCopies ? { status: current, copied: true } : { status: current };
  } } as typeof window.arke;
  const element = document.createElement("div"); document.body.append(element); const root = createRoot(element);
  await act(async () => { root.render(<SettingsYourAgentsScreen />); await flush(); });
  const buttons = () => [...element.querySelectorAll("button")];
  const press = async (label: string) => {
    const button = buttons().find(candidate => candidate.textContent === label);
    assert.ok(button, `a ${label} button`);
    await act(async () => { button.click(); await flush(); });
  };
  const states = () => Object.fromEntries([...element.querySelectorAll(".fy-fact")].map(row =>
    [row.querySelector(".fy-fact__what")!.textContent, row.querySelector(".fy-fact__state")?.textContent ?? null]));
  const unmount = async () => { await act(async () => root.unmount()); element.remove(); delete window.arke; };
  return { element, calls, buttons, press, states, unmount };
}

it("nothing connected: the explanation is open, each client has its line, and nothing is paired", async () => {
  const page = await mount(empty, (command, current) => command.kind === "duration" ? { ...current, pairingDuration: command.duration } : current);
  try {
    const { element } = page;
    assert.equal(element.querySelector("h1")?.textContent, "Your agents");
    assert.equal(element.querySelector(".your-agents__lead")?.textContent, "Use Arke from your own AI agent. MCP is the standard way AI apps use other apps.");
    assert.deepEqual([...element.querySelectorAll(".your-agents__point strong")].map(point => point.textContent), ["Read", "Make", "You decide"]);
    // True with Approve without asking on too (SPEC-067 R-25b): what it lets through, and what always asks.
    assert.equal([...element.querySelectorAll(".your-agents__point span")].at(-1)?.textContent,
      "Every change and every cost asks you first. Approve without asking lets an agent’s changes and free generation through. Anything that spends, removes, exports, installs, opens a file chooser or clones a voice always asks.");
    assert.equal(page.buttons().some(button => button.textContent === "What connecting does"), false, "nothing to fold until an agent is paired");
    assert.deepEqual(page.states(), { "Claude Code": "not connected", Codex: "not connected",
      OpenCode: "not connected", Guide: null, "Remember agents": "new approvals" });
    assert.deepEqual([...element.querySelectorAll<HTMLInputElement>("input.fy-fact__input")].map(input => [input.getAttribute("aria-label"), input.value, / readonly=/i.test(input.outerHTML)]), [
      ["Claude Code connect line", "arke connect claude-code", true], ["Codex connect line", "arke connect codex", true], ["OpenCode connect line", "arke connect opencode", true]]);
    assert.deepEqual(page.buttons().filter(button => button.textContent === "Copy").map(button => button.title),
      ["Copies arke connect claude-code", "Copies arke connect codex", "Copies arke connect opencode"]);
    assert.equal(AGENT_BUNDLE_READY, false);
    assert.equal(page.buttons().some(button => button.textContent === "Get the bundle"), false, "no Claude Desktop row until its bundle exists");
    const guide = element.querySelector<HTMLAnchorElement>("a.fy-fact__link")!;
    assert.equal(guide.textContent, "Agent guide ↗");
    assert.equal(guide.getAttribute("href"), AGENT_GUIDE_URL);
    assert.equal(guide.target, "_blank"); assert.equal(guide.rel, "noreferrer");
    assert.deepEqual([...element.querySelectorAll("h2")].map(heading => heading.textContent), ["Paired agents"]);
    assert.ok(element.textContent?.includes("No paired agents."));
    assert.equal(page.buttons().some(button => button.textContent === "Revoke all"), false);
    const select = element.querySelector("select")!;
    assert.equal(select.getAttribute("aria-label"), "Remember approved agents for");
    assert.deepEqual([...select.options].map(option => [option.value, option.textContent]),
      [["30", "30 days"], ["90", "90 days"], ["120", "120 days"], ["never", "Never"]]);
    await act(async () => {
      select.querySelector<HTMLOptionElement>('option[value="never"]')!.selected = true;
      select.dispatchEvent(new Event("change", { bubbles: true })); await flush();
    });
    assert.deepEqual(page.calls.at(-1), { kind: "duration", duration: "never" });
    assert.equal(select.value, "never");
  } finally { await page.unmount(); }
});

it("a request waiting: its client, user and code, Approve sends the approval and Reject the refusal", async () => {
  const waiting: AgentAccessStatus = { ...empty, pending: [
    { id: REQUEST, name: "Claude Code", kind: "claude-code", user: "maren", code: "K7QP-2MXR", expiresAt: Date.now() + 300_000 },
    { id: CODEX, name: "Codex", kind: "codex", user: "", code: "ABCD-EFGH", expiresAt: Date.now() + 300_000 }] };
  const page = await mount(waiting);
  try {
    const { element } = page;
    assert.equal(page.states()["Claude Code"], "waiting");
    assert.equal(page.states()["Codex"], "waiting");
    assert.equal(page.states()["OpenCode"], "not connected");
    assert.ok(element.querySelector(".your-agents__lead"), "still open: nothing is paired yet");
    const section = [...element.querySelectorAll("section")].find(candidate => candidate.querySelector("h2")?.textContent === "Waiting for approval")!;
    const rows = [...section.querySelectorAll(".remote-access__row")];
    assert.equal(rows[0]!.querySelector("span")?.textContent, "Claude Code · maren");
    assert.equal(rows[0]!.querySelector(".remote-access__code")?.textContent, "K7QP-2MXR");
    assert.equal(rows[1]!.querySelector("span")?.textContent, "Codex", "no user, no separator");
    const approve = page.buttons().find(button => button.textContent === "Approve Claude Code")!;
    assert.ok(approve.className.includes("ui-btn--primary"));
    assert.equal(approve.title, "Check the code matches your terminal");
    await page.press("Approve Claude Code");
    assert.deepEqual(page.calls.at(-1), { kind: "approve", id: REQUEST });
    await act(async () => { rows[1]!.querySelectorAll("button")[1]!.click(); await flush(); });
    assert.deepEqual(page.calls.at(-1), { kind: "reject", id: CODEX });
  } finally { await page.unmount(); }
});

it("connected: the explanation folds into the Guide row, paired agents list with Revoke and Revoke all", async () => {
  const now = Date.now();
  const until = new Date(2027, 1, 27, 12).getTime();
  const paired: AgentAccessStatus = { ...empty, clients: [
    { id: CODE, name: "Claude Code", kind: "claude-code", user: "maren", createdAt: now - 86_400_000, expiresAt: until, lastUsedAt: now - 2 * 60_000, approveWithoutAsking: false },
    { id: CODEX, name: "Codex", kind: "codex", user: "maren", createdAt: now - 3 * 86_400_000, expiresAt: null, lastUsedAt: now - 30 * 3_600_000, approveWithoutAsking: false }],
    connected: [CODE, CODEX] };
  const page = await mount(paired, (command, current) => command.kind === "revoke-all" ? { ...current, clients: [], connected: [] }
    : command.kind === "revoke" ? { ...current, clients: current.clients.filter(client => client.id !== command.id) } : current);
  try {
    const { element } = page;
    assert.equal(element.querySelector(".your-agents__intro"), null, "folded once an agent is paired");
    assert.deepEqual(page.states(), { "Claude Code": "connected", Codex: "connected",
      OpenCode: "not connected", Guide: null, "Remember agents": "new approvals" });
    const fold = page.buttons().find(button => button.textContent === "What connecting does")!;
    assert.equal(fold.getAttribute("aria-expanded"), "false");
    const guideRow = [...element.querySelectorAll(".fy-fact")].find(row => row.querySelector(".fy-fact__what")?.textContent === "Guide")!;
    assert.deepEqual([...guideRow.querySelectorAll(".fy-fact__link")].map(link => link.textContent), ["What connecting does", "Agent guide ↗"]);
    await page.press("What connecting does");
    assert.equal(fold.getAttribute("aria-expanded"), "true");
    assert.ok(element.querySelector(".your-agents__lead"), "unfolds in place");
    await page.press("What connecting does");
    assert.equal(element.querySelector(".your-agents__intro"), null);
    const section = [...element.querySelectorAll("section")].find(candidate => candidate.querySelector("h2")?.textContent === "Paired agents")!;
    const lines = [...section.querySelectorAll(".remote-access__row > span")].map(span => span.textContent);
    const day = new Date(until).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    assert.deepEqual(lines, [`Claude Code · last used 2 min ago · until ${day}`, "Codex · last used yesterday · never expires"]);
    const all = page.buttons().find(button => button.textContent === "Revoke all")!;
    assert.equal(all.title, "Closes every agent’s connection");
    await page.press("Revoke Claude Code");
    assert.deepEqual(page.calls.at(-1), { kind: "revoke", id: CODE });
    assert.equal(page.buttons().some(button => button.textContent === "Revoke Claude Code"), false);
    await page.press("Revoke all");
    assert.deepEqual(page.calls.at(-1), { kind: "revoke-all" });
    assert.ok(element.textContent?.includes("No paired agents."));
    assert.ok(element.querySelector(".your-agents__lead"), "open again with nothing paired");
    assert.ok(!element.textContent?.includes("Recent decisions"), "nothing records decisions yet");
  } finally { await page.unmount(); }
});

// SPEC-067 R-25b (the owner, 2026-12-16): a switch on each paired agent's row, off until the person
// turns it on, sent to the host by the agent's pairing id; what it never covers is said beside it.
it("each paired agent has its own switch to approve its cards without asking, on until the person turns it off", async () => {
  const now = Date.now();
  const paired: AgentAccessStatus = { ...empty, clients: [
    { id: CODE, name: "Claude Code", kind: "claude-code", user: "", createdAt: now, expiresAt: null, lastUsedAt: null, approveWithoutAsking: false },
    { id: CODEX, name: "Codex", kind: "codex", user: "", createdAt: now, expiresAt: null, lastUsedAt: null, approveWithoutAsking: true }] };
  const page = await mount(paired, (command, current) => command.kind === "approve-without-asking"
    ? { ...current, clients: current.clients.map(client => client.id === command.id ? { ...client, approveWithoutAsking: command.on } : client) } : current);
  try {
    const switches = () => [...page.element.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
    assert.deepEqual(switches().map(one => [one.getAttribute("aria-label"), one.getAttribute("aria-checked")]),
      [["Approve Claude Code’s cards without asking", "false"], ["Approve Codex’s cards without asking", "true"]]);
    await act(async () => { switches()[0]!.click(); await flush(); });
    assert.deepEqual(page.calls.at(-1), { kind: "approve-without-asking", id: CODE, on: true });
    assert.equal(switches()[0]!.getAttribute("aria-checked"), "true", "drawn as the host answered");
    await act(async () => { switches()[1]!.click(); await flush(); });
    assert.deepEqual(page.calls.at(-1), { kind: "approve-without-asking", id: CODEX, on: false });
    assert.equal(switches()[1]!.getAttribute("aria-checked"), "false");
    const section = [...page.element.querySelectorAll("section")].find(candidate => candidate.querySelector("h2")?.textContent === "Paired agents")!;
    assert.deepEqual([...section.querySelectorAll(".remote-access__row > span")].map(span => span.textContent),
      ["Claude Code · not used yet · never expires", "Codex · not used yet · never expires"], "the agent's own line is as it was");
    // Every card, by default (the owner, 2026-12-19): the note says so, and that spending is in it.
    assert.match(section.textContent ?? "", /every card that agent prepares, in every world, including anything that spends, removes or exports\. On for every agent until you turn it off\./);
  } finally { await page.unmount(); }
});

it("Copy asks the host for the line by its id, and says Copied only once something wrote", async () => {
  let fallback = false;
  (document as unknown as { execCommand: (name: string) => boolean }).execCommand = name => name === "copy" && fallback;
  hostCopies = true;
  const page = await mount(empty);
  try {
    const copyFor = (id: string) => page.buttons().find(button => button.title === `Copies arke connect ${id}`)!;
    await act(async () => { copyFor("codex").click(); await flush(); });
    assert.deepEqual(page.calls.filter(call => call.kind === "copy"), [{ kind: "copy", connect: "codex" }], "an id, never text the page chose");
    assert.equal(copyFor("codex").textContent, "Copied");
    assert.equal(copyFor("claude-code").textContent, "Copy");
    hostCopies = false;
    await act(async () => { copyFor("opencode").click(); await flush(); });
    assert.equal(copyFor("opencode").textContent, "Copy", "a refused copy is not reported as copied");
    assert.ok(page.element.querySelector('[role="alert"]'));
    fallback = true;
    await act(async () => { copyFor("opencode").click(); await flush(); });
    assert.equal(copyFor("opencode").textContent, "Copied", "the selected field's copy stands in for the host's");
    assert.equal(page.element.querySelector('[role="alert"]'), null);
  } finally { hostCopies = true; await page.unmount(); }
});

it("a phone sees On your PC and nothing to press; a window with no agent bridge says where to go", async () => {
  delete window.arke;
  const element = document.createElement("div"); document.body.append(element); const root = createRoot(element);
  try {
    await act(async () => { root.render(<SettingsYourAgentsScreen />); await flush(); });
    assert.ok(element.textContent?.includes("On your PC"));
    assert.ok(element.textContent?.includes("pairing and your agents"));
    assert.equal(element.querySelectorAll("button, input, select").length, 0);
  } finally { await act(async () => root.unmount()); element.remove(); }
  window.arke = {} as unknown as Window["arke"];
  const host = document.createElement("div"); document.body.append(host); const hostRoot = createRoot(host);
  try {
    await act(async () => { hostRoot.render(<SettingsYourAgentsScreen />); await flush(); });
    assert.equal(host.querySelector("p")?.textContent, "Pair and manage your agents in Studio on your PC.");
    assert.equal(host.querySelectorAll("button").length, 0);
  } finally { await act(async () => hostRoot.unmount()); host.remove(); delete window.arke; }
});

it("the rail lists Your agents after Remote access, now the arke command ships", () => {
  const ids = SETTINGS_SECTIONS.map(([id]) => id as string);
  assert.equal(AGENT_CONNECT_READY, true);
  assert.equal(ids[ids.indexOf("remote-access") + 1], "your-agents");
  assert.equal(ids[ids.indexOf("your-agents") + 1], "harness");
});

it("last used reads as the turn draws it", () => {
  const now = Date.UTC(2026, 10, 29, 12);
  assert.equal(lastUsed(null, now), "not used yet");
  assert.equal(lastUsed(now - 20_000, now), "last used just now");
  assert.equal(lastUsed(now - 2 * 60_000, now), "last used 2 min ago");
  assert.equal(lastUsed(now - 5 * 3_600_000, now), "last used 5 h ago");
  assert.equal(lastUsed(now - 30 * 3_600_000, now), "last used yesterday");
  assert.equal(lastUsed(now - 3 * 86_400_000, now), "last used 3 days ago");
});
