import assert from "node:assert/strict";
import { it } from "node:test";
import type { AgentApprovalCard } from "@arke-studio/contracts";
import { AgentApproval, APPROVAL_READ_EVERY_MS, APPROVAL_READY_WITHIN_MS, approvalBounds, approvalMaxHeight, type Rect } from "../src/agent-approval.js";

/**
 * The approval window (SPEC-067 R-26; design turn 290), with Electron, the coordinator and the
 * clock stood in for: when there is a window, where it sits, what it is sent and when it goes.
 * The page in it is the client's (agent-approval.test.tsx there).
 */
const WORK: Rect = { x: 0, y: 0, width: 1920, height: 1032 };
const card = (id: string, client = "Claude Code", conversationId = "conv_claude"): AgentApprovalCard =>
  ({ client: { id: `id-${client}`, name: client }, conversationSeq: 12, card: { actionId: id, worldId: "world_1", conversationId } as never });

function harness(options: { focused?: boolean } = {}) {
  const state = { focused: options.focused ?? false, waiting: [] as AgentApprovalCard[], failing: false, reads: 0 };
  const windows: Array<{ placed: Rect[]; sent: Array<{ ids: string[]; maxHeight: number }>; closed: boolean; gone: () => void }> = [];
  const timers: Array<{ ms: number; run: () => void; stopped: boolean; repeats: boolean }> = [];
  const opened: Array<{ worldId: string; conversationId: string }> = [];
  const timer = (repeats: boolean) => (ms: number, run: () => void) => { const one = { ms, run, stopped: false, repeats }; timers.push(one); return () => { one.stopped = true; }; };
  const approval = new AgentApproval({
    cards: async () => { state.reads += 1; if (state.failing) throw new Error("unreadable"); return state.waiting; },
    studioFocused: () => state.focused,
    open: (closed) => {
      const window = { placed: [] as Rect[], sent: [] as Array<{ ids: string[]; maxHeight: number }>, closed: false, gone: closed };
      windows.push(window);
      return { place: bounds => window.placed.push(bounds), send: (cards, maxHeight) => window.sent.push({ ids: cards.map(one => one.card.actionId), maxHeight }),
        // Electron's `closed` follows a close, whoever asked for it.
        close: () => { window.closed = true; closed(); } };
    },
    workArea: () => WORK,
    openThread: thread => opened.push(thread),
    every: timer(true), after: timer(false),
  });
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  /** A second passes: the list is read again. */
  const tick = async () => { for (const one of timers) if (one.repeats && !one.stopped && one.ms === APPROVAL_READ_EVERY_MS) one.run(); await settle(); };
  return { approval, state, windows, timers, opened, settle, tick };
}

it("sits 16 in from the right and bottom of the work area, and is never taller than it less 32", () => {
  assert.deepEqual(approvalBounds(WORK, 211.4), { width: 420, height: 212, x: 1920 - 420 - 16, y: 1032 - 212 - 16 });
  assert.equal(approvalMaxHeight(WORK), 1000);
  assert.deepEqual(approvalBounds(WORK, 4_000), { width: 420, height: 1000, x: 1484, y: 16 }, "a card taller than the screen scrolls inside it");
  // A taskbar on the left or top moves the work area's origin; the window stays inside it.
  assert.deepEqual(approvalBounds({ x: 48, y: 40, width: 1872, height: 1040 }, 300), { width: 420, height: 300, x: 48 + 1872 - 436, y: 40 + 1040 - 316 });
});

it("opens for a waiting card, sends it once the page listens, and shows at the height the page reports", async () => {
  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting();
  await h.settle();
  assert.equal(h.windows.length, 1);
  assert.deepEqual([h.windows[0]!.sent, h.windows[0]!.placed], [[], []], "nothing is sent to a page that is not up, and nothing shows before its card is drawn");
  h.approval.resized(180);
  assert.deepEqual(h.windows[0]!.placed, [], "a height from a page that never said it was ready places nothing");
  h.approval.ready();
  assert.deepEqual(h.windows[0]!.sent, [{ ids: ["act_one"], maxHeight: 1000 }]);
  h.approval.resized(180);
  assert.deepEqual(h.windows[0]!.placed, [{ width: 420, height: 180, x: 1484, y: 836 }]);
  for (const bad of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) h.approval.resized(bad);
  assert.equal(h.windows[0]!.placed.length, 1, "a height that is no height is ignored");
});

it("opens no window while the Studio is in front, and closes one when the Studio comes forward", async () => {
  const front = harness({ focused: true });
  front.state.waiting = [card("act_one")];
  front.approval.cardWaiting();
  await front.settle();
  assert.deepEqual([front.windows.length, front.state.reads], [0, 0], "the thread already shows the card");

  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting(); await h.settle();
  h.approval.studioFocused();
  assert.equal(h.windows[0]!.closed, true);
  await h.tick();
  assert.equal(h.state.reads, 1, "and nothing goes on reading for a window that is gone");
});

it("is one window for every client: a later card joins it, and the list is read again each second", async () => {
  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting(); await h.settle();
  h.approval.ready();
  h.state.waiting = [card("act_one"), card("act_two", "Codex", "conv_codex")];
  h.approval.cardWaiting(); await h.settle();
  assert.equal(h.windows.length, 1);
  assert.deepEqual(h.windows[0]!.sent.at(-1)!.ids, ["act_one", "act_two"]);
  // Decided on its thread or in the client: nothing says so, and the next read drops it (R-17).
  h.state.waiting = [card("act_two", "Codex", "conv_codex")];
  await h.tick();
  assert.deepEqual(h.windows[0]!.sent.at(-1)!.ids, ["act_two"]);
  assert.equal(h.windows[0]!.closed, false);
  h.state.waiting = [];
  await h.tick();
  assert.equal(h.windows[0]!.closed, true, "the last card decided closes the window");
});

// Codex on PR 3433: the last card is decided and a new one is announced while that read is out.
it("runs the read queued behind an empty one before taking the list for empty", async () => {
  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  // The poll reads an empty list; before it answers, a new card is announced.
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const answers: AgentApprovalCard[][] = [[], [card("act_two")]];
  const slow = new AgentApproval({
    cards: async () => { const answer = answers.shift() ?? [card("act_two")]; if (answer.length === 0) await held; return answer; },
    studioFocused: () => false,
    open: (closed) => { const window = { placed: [] as Rect[], sent: [] as Array<{ ids: string[]; maxHeight: number }>, closed: false, gone: closed }; h.windows.push(window);
      return { place: bounds => window.placed.push(bounds), send: (cards, maxHeight) => window.sent.push({ ids: cards.map(one => one.card.actionId), maxHeight }), close: () => { window.closed = true; closed(); } }; },
    workArea: () => WORK, openThread: () => {}, every: () => () => {}, after: () => () => {},
  });
  slow.cardWaiting(); await h.settle(); slow.ready();
  slow.cardWaiting();
  release(); await h.settle();
  const window = h.windows.at(-1)!;
  assert.deepEqual([window.closed, window.sent.at(-1)?.ids], [false, ["act_two"]], "the new card is shown, not lost with a closed window");
});

it("leaves the window as it is when the list cannot be read, and reads again", async () => {
  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  h.state.failing = true;
  await h.tick();
  assert.deepEqual([h.windows[0]!.closed, h.windows[0]!.sent.length], [false, 1]);
  h.state.failing = false; h.state.waiting = [];
  await h.tick();
  assert.equal(h.windows[0]!.closed, true);
});

it("Decide later closes the window and decides nothing; a new card opens it again with the ones still waiting", async () => {
  const h = harness();
  h.state.waiting = [card("act_one"), card("act_two")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  h.approval.later();
  assert.equal(h.windows[0]!.closed, true);
  await h.tick();
  assert.equal(h.windows.length, 1, "it does not come back for those cards by itself");
  h.state.waiting = [card("act_one"), card("act_two"), card("act_three")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  assert.equal(h.windows.length, 2);
  assert.deepEqual(h.windows[1]!.sent, [{ ids: ["act_one", "act_two", "act_three"], maxHeight: 1000 }]);
});

it("Open in Arke brings the Studio forward on that card's thread, and the window goes", async () => {
  const h = harness();
  h.state.waiting = [card("act_one"), card("act_two", "Codex", "conv_codex")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  h.approval.openInArke("act_unknown");
  assert.deepEqual([h.opened, h.windows[0]!.closed], [[], false], "a card the window was never sent opens nothing");
  h.approval.openInArke("act_two");
  assert.deepEqual(h.opened, [{ worldId: "world_1", conversationId: "conv_codex" }]);
  assert.equal(h.windows[0]!.closed, true);
});

it("a window closed by anything else is forgotten, and one whose page never comes up is not left hidden", async () => {
  const h = harness();
  h.state.waiting = [card("act_one")];
  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  h.windows[0]!.gone();
  h.approval.resized(200); h.approval.ready(); h.approval.later();
  assert.deepEqual([h.windows[0]!.placed, h.windows[0]!.closed], [[], false], "nothing more is asked of it");
  assert.ok(h.timers.every(one => one.stopped));

  h.approval.cardWaiting(); await h.settle();
  const waitForPage = h.timers.find(one => !one.stopped && one.ms === APPROVAL_READY_WITHIN_MS)!;
  waitForPage.run();
  assert.equal(h.windows[1]!.closed, true, "the page did not load");

  h.approval.cardWaiting(); await h.settle(); h.approval.ready();
  h.timers.find(one => !one.stopped && one.ms === APPROVAL_READY_WITHIN_MS)!.run();
  assert.equal(h.windows[2]!.closed, false, "a page that came up is left alone");
  h.approval.dispose();
  assert.equal(h.windows[2]!.closed, true, "and the Studio shutting down leaves no window behind");
});
