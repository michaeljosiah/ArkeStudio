import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import type { BenchSession, BenchTake, ClientMessage, ClientState } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { benchTakeTools } from "../src/components/bench-take-tools.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * Fix a spot (design turn 297): a brush among a finished picture's tools; while it is on, a press
 * on the picture marks a spot and the bar under it sends the marks; the fix lands as the next take,
 * says where it came from, compares with its source, and is never run again from a brief.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }) });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
});
// The picture's box as the wall draws it: 800 × 450 from the page's corner.
Object.assign(dom.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 450, width: 800, height: 450, x: 0, y: 0 }) });

const SESSION_ID = "sess_01J8F3K2QW9VZX4N7M0RTYB6FX";
const SOURCE_ID = "tk_01J8F3K2QW9VZX4N7M0RTYB6F1";
const FIX_ID = "tk_01J8F3K2QW9VZX4N7M0RTYB6F2";

function picture(id: string, n: number, extra: Partial<BenchTake> = {}): BenchTake {
  return {
    id,
    n,
    requestId: `r${n}`,
    status: "succeeded",
    request: { mode: "image", brief: "Ife across the table.", references: [], keyframes: [], provider: "fal", model: "test-image", params: { kind: "image", aspect: "16:9", count: 1 } },
    media: { file: "take.png", hash: "sha256:00000000000000aa", info: { width: 1280, height: 720 } },
    disposition: "open",
    createdAt: "2026-12-18T10:00:00.000Z",
    completedAt: "2026-12-18T10:01:00.000Z",
    ...extra,
  } as BenchTake;
}

function clip(id: string, n: number, extra: Partial<BenchTake> = {}): BenchTake {
  return picture(id, n, {
    request: { mode: "video", brief: "Ife across the table.", references: [], keyframes: [], provider: "fal", model: "test-video", params: { kind: "video", aspect: "16:9" } },
    media: { file: "take.mp4", hash: "sha256:00000000000000bb", info: { durationSec: 15, hasAudio: true, width: 1920, height: 1080, frameRate: 24 } },
    ...extra,
  } as Partial<BenchTake>);
}

const fixTake = picture(FIX_ID, 2, {
  request: {
    mode: "image", brief: "Ife across the table.", references: [], keyframes: [], provider: "fal", model: "test-image", params: { kind: "image", aspect: "16:9", count: 1 },
    fix: { sourceTakeId: SOURCE_ID as never, sourceN: 1, sourceHash: "sha256:00000000000000aa" as never, fill: "local", marks: [{ x: 0.5, y: 0.6, r: 0.01 }], spots: 1 },
  },
});

function session(takes: BenchTake[], selected = takes.at(-1)!.id, mode: "image" | "video" = "image"): BenchSession {
  return {
    schemaVersion: 1,
    id: SESSION_ID,
    title: "Fix a spot",
    composer: { mode, provider: "fal", model: "test-image", params: { kind: "image", aspect: "16:9", count: 1 }, brief: "Ife across the table.", activeTokens: [], keyframeTokens: [] },
    tokenRegistry: [],
    subjectTokens: [],
    nextToken: {},
    nextTake: takes.length + 1,
    selectedTakeId: selected,
    takes,
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:01:00.000Z",
  } as unknown as BenchSession;
}

interface Bench { container: HTMLElement; root: Root; sent: ClientMessage[] }
const open: Bench[] = [];

async function openBench(bench: BenchSession): Promise<Bench> {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {},
    send: (json: string) => { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  __setStateForTest(structuredClone({ ...FIXTURE_STATE, bench: { worldId: FIXTURE_WORLD_ID, session: bench } }) as ClientState);
  const container = dom.document.createElement("div");
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/artifacts/bench/${SESSION_ID}`]}><App /></MemoryRouter>);
  });
  const opened = { container, root, sent };
  open.push(opened);
  return opened;
}

afterEach(async () => {
  for (const bench of open.splice(0)) {
    await act(async () => bench.root.unmount());
    bench.container.remove();
  }
  dom.document.body.replaceChildren();
  __setStateForTest(FIXTURE_STATE);
  __setBridgeForTest(null);
});

const tools = (bench: Bench) =>
  [...bench.container.querySelectorAll(".fy-bench__briefrow .fy-bench__rowicon")].map((node) => {
    const label = node.getAttribute("aria-label") ?? "";
    return label.startsWith("Download") ? "Download" : label;
  });
const press = async (bench: Bench, selector: string) => act(async () => (bench.container.querySelector(selector) as HTMLElement).click());

const pressAt = async (bench: Bench, selector: string, x: number, y: number) => act(async () => {
  const box = bench.container.querySelector(selector)!;
  const down = new dom.window.Event("pointerdown", { bubbles: true });
  Object.assign(down, { clientX: x, clientY: y, pointerId: 1, button: 0 });
  box.dispatchEvent(down);
});

describe("Fix a spot on a take (design turn 297c)", () => {
  const SPRITE = "data:image/jpeg;base64,AAAA";
  const followed = (requestId: string) => ({
    at: "2026-12-19T10:02:00.000Z", type: "bench.spot-followed" as const, worldId: FIXTURE_WORLD_ID, sessionId: SESSION_ID, requestId, takeId: SOURCE_ID,
    frames: 360,
    runs: [{ from: 0, to: 140, state: "followed" as const }, { from: 141, to: 183, state: "off" as const }, { from: 184, to: 336, state: "followed" as const },
      { from: 337, to: 339, state: "check" as const }, { from: 340, to: 359, state: "followed" as const }],
    crops: [10, 60, 120, 200, 250, 300, 330, 338].map((frame) => ({ frame, state: frame === 338 ? "check" as const : "followed" as const })),
    sprite: SPRITE,
  });

  it("is among a finished take's tools, and its bar has no brushes and holds Fix until the spot is followed", async () => {
    const bench = await openBench(session([clip(SOURCE_ID, 1)], SOURCE_ID, "video"));
    assert.ok(tools(bench).includes("Fix a spot"));
    await press(bench, '[data-testid="bench-fix-spot"]');
    assert.ok(bench.container.querySelector('[data-testid="bench-fix-take"]'), "the take is shown to be pressed");
    const bar = bench.container.querySelector('[data-testid="bench-fix-bar"]')!;
    assert.equal(bar.querySelectorAll('[aria-label="Brush"] button').length, 0, "a take's spot is pressed once, not painted");
    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, true);
  });

  it("follows the spot where the paused frame is pressed, shows where, and fixes it with each press's frame", async () => {
    const bench = await openBench(session([clip(SOURCE_ID, 1)], SOURCE_ID, "video"));
    await press(bench, '[data-testid="bench-fix-spot"]');
    const video = bench.container.querySelector('[data-testid="bench-fix-take"] video') as HTMLVideoElement & { currentTime: number };
    Object.defineProperty(video, "currentTime", { value: 9.02, writable: true, configurable: true });
    await pressAt(bench, '[data-testid="bench-fix-take"]', 400, 270);
    const follow = bench.sent.findLast((message) => message.kind === "bench-follow-spot") as Extract<ClientMessage, { kind: "bench-follow-spot" }>;
    assert.ok(follow, "the press is followed at once");
    assert.deepEqual(follow.marks, [{ x: 0.5, y: 0.6, r: 12 / 800, frame: 216 }]);
    assert.ok(bench.container.textContent!.includes("Following…"));
    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, true, "Fix waits for the follow");

    await act(async () => __applyEventForTest({ ...followed("another") }));
    assert.ok(bench.container.textContent!.includes("Following…"), "another follow's answer is not this one's");
    await act(async () => __applyEventForTest(followed(follow.requestId)));
    const panel = bench.container.querySelector('[data-testid="bench-spot-follow"]')!;
    assert.ok(panel.textContent!.includes("314 of 317 frames"));
    assert.ok(panel.textContent!.includes("3 to check"));
    assert.equal(panel.querySelectorAll(".fy-bench__cover > span").length, 5);
    const crops = [...panel.querySelectorAll(".fy-bench__crop")] as HTMLElement[];
    assert.equal(crops.length, 8);
    assert.equal(crops.filter((crop) => crop.classList.contains("fy-bench__crop--check")).length, 1);
    assert.equal(crops.at(-1)!.textContent, "?");
    assert.match(crops[0]!.getAttribute("style") ?? "", /100%/, "After is shown first");
    const before = [...panel.querySelectorAll('[aria-label="Show"] button')].find((button) => button.textContent === "Before") as HTMLElement;
    await act(async () => before.click());
    assert.match((panel.querySelector(".fy-bench__crop") as HTMLElement).getAttribute("style") ?? "", /0% 0%/, "Before shows the top row");

    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, false);
    await press(bench, '[data-testid="bench-fix"]');
    const fix = bench.sent.findLast((message) => message.kind === "bench-fix-spot") as Extract<ClientMessage, { kind: "bench-fix-spot" }>;
    assert.deepEqual(fix.marks, follow.marks, "the fix carries the presses, each on its frame");
    assert.equal(bench.container.querySelector('[data-testid="bench-fix"]')?.textContent, "Fixing…");
  });

  it("says why a press found nothing to follow, and keeps Fix held", async () => {
    const bench = await openBench(session([clip(SOURCE_ID, 1)], SOURCE_ID, "video"));
    await press(bench, '[data-testid="bench-fix-spot"]');
    await pressAt(bench, '[data-testid="bench-fix-take"]', 100, 100);
    const follow = bench.sent.findLast((message) => message.kind === "bench-follow-spot") as Extract<ClientMessage, { kind: "bench-follow-spot" }>;
    await act(async () => __applyEventForTest({ at: "2026-12-19T10:02:00.000Z", type: "bench.spot-followed", worldId: FIXTURE_WORLD_ID, sessionId: SESSION_ID, requestId: follow.requestId, takeId: SOURCE_ID,
      reason: "Nothing stands apart where it was pressed" }));
    assert.equal(bench.container.querySelector('[data-testid="bench-fix-refusal"]')?.textContent, "Nothing stands apart where it was pressed");
    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, true);
  });
});

describe("Fix a spot on the Bench (design turn 297)", () => {
  it("sits after Download on a finished picture, and nowhere else", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1)]));
    assert.deepEqual(tools(bench), ["Run it again", "Download", "Fix a spot", "What was sent", "Not this", "Delete"]);
    const set = await openBench(session([picture(SOURCE_ID, 1, { disposition: "discarded" })]));
    assert.ok(!tools(set).includes("Fix a spot"), "not on a take set aside");
    assert.deepEqual(benchTakeTools(picture(SOURCE_ID, 1), { fix: true }), ["rerun", "download", "fix", "sent", "not-this", "delete"]);
  });

  it("puts the bar under the picture: Local, Model off, three brushes, Cancel, and Fix held until a spot is marked", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1)]));
    await press(bench, '[data-testid="bench-fix-spot"]');
    assert.equal(bench.container.querySelector('[data-testid="bench-fix-spot"]')?.getAttribute("aria-pressed"), "true");
    const bar = bench.container.querySelector('[data-testid="bench-fix-bar"]')!;
    assert.ok(bar, "the bar is in place of the wall's actions");
    assert.ok(!bench.container.textContent!.includes("Accept"), "the wall's own actions wait while the brush is on");
    const fill = [...bar.querySelectorAll('[aria-label="Fill"] button')] as HTMLButtonElement[];
    assert.deepEqual(fill.map((button) => [button.textContent, button.getAttribute("aria-pressed"), button.disabled]), [["Local", "true", false], ["Model", "false", true]]);
    assert.equal(bar.querySelectorAll('[aria-label="Brush"] button').length, 3);
    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, true);
    assert.equal(bench.container.querySelector('[data-testid="bench-fix"]')?.textContent, "Fix · free");
  });

  it("marks where the picture is pressed and sends those marks, as shares of the picture", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1)]));
    await press(bench, '[data-testid="bench-fix-spot"]');
    const box = bench.container.querySelector('[data-testid="bench-fix-picture"]')!;
    await act(async () => {
      const down = new dom.window.Event("pointerdown", { bubbles: true });
      Object.assign(down, { clientX: 400, clientY: 270, pointerId: 1, button: 0 });
      box.dispatchEvent(down);
      box.dispatchEvent(Object.assign(new dom.window.Event("pointerup", { bubbles: true }), { pointerId: 1 }));
    });
    assert.equal(bench.container.querySelectorAll(".fy-bench__fixmark").length, 1);
    await press(bench, '[data-testid="bench-fix"]');
    const sent = bench.sent.findLast((message) => message.kind === "bench-fix-spot") as Extract<ClientMessage, { kind: "bench-fix-spot" }>;
    assert.ok(sent, "one fix was sent");
    assert.equal(sent.takeId, SOURCE_ID);
    assert.deepEqual(sent.marks, [{ x: 0.5, y: 0.6, r: 12 / 800 }]);
    assert.equal(bench.container.querySelector('[data-testid="bench-fix"]')?.textContent, "Fixing…");
  });

  it("lets go of a press the coordinator could not carry out, and says why (codex on PR 3786)", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1)]));
    await press(bench, '[data-testid="bench-fix-spot"]');
    const box = bench.container.querySelector('[data-testid="bench-fix-picture"]')!;
    await act(async () => {
      const down = new dom.window.Event("pointerdown", { bubbles: true });
      Object.assign(down, { clientX: 400, clientY: 270, pointerId: 1, button: 0 });
      box.dispatchEvent(down);
      box.dispatchEvent(Object.assign(new dom.window.Event("pointerup", { bubbles: true }), { pointerId: 1 }));
    });
    await press(bench, '[data-testid="bench-fix"]');
    const sent = bench.sent.findLast((message) => message.kind === "bench-fix-spot") as Extract<ClientMessage, { kind: "bench-fix-spot" }>;
    const reason = "This world has changes made outside Arke Studio waiting to be reviewed — resolve them before saving again.";
    const at = "2026-12-18T10:02:00.000Z";
    await act(async () => __applyEventForTest({ at, type: "command.failed", command: "bench-fix-spot", requestId: "another", reason }));
    assert.equal(bench.container.querySelector('[data-testid="bench-fix"]')?.textContent, "Fixing…", "another press's failure is not this one's");
    await act(async () => __applyEventForTest({ at, type: "command.failed", command: "bench-fix-spot", requestId: sent.requestId, reason }));
    assert.equal(bench.container.querySelector('[data-testid="bench-fix"]')?.textContent, "Fix · free");
    assert.equal((bench.container.querySelector('[data-testid="bench-fix"]') as HTMLButtonElement).disabled, false, "the marks are kept for another try");
    assert.equal(bench.container.querySelector('[data-testid="bench-fix-refusal"]')?.textContent, reason);
  });

  it("Cancel puts the brush away and leaves the take as it was", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1)]));
    await press(bench, '[data-testid="bench-fix-spot"]');
    const cancel = [...bench.container.querySelectorAll('[data-testid="bench-fix-bar"] button')].find((button) => button.textContent === "Cancel") as HTMLElement;
    await act(async () => cancel.click());
    assert.equal(bench.container.querySelector('[data-testid="bench-fix-bar"]'), null);
    assert.ok(!bench.sent.some((message) => message.kind === "bench-fix-spot"));
  });

  it("a fix says where it came from, compares with its source, carries the brush on the strip, and is not run again", async () => {
    const bench = await openBench(session([picture(SOURCE_ID, 1), fixTake]));
    assert.equal(bench.container.querySelector(".fy-bench__briefline")?.textContent, "Local fill · 1 spot · from Take 1");
    assert.ok(!tools(bench).includes("Run it again"), "a fix is fixed again from its take, never run from a brief");
    assert.ok(!tools(bench).includes("What was sent"));
    assert.ok(bench.container.querySelector('[data-testid="bench-compare"]'), "Compare is offered against the source");
    assert.equal(bench.container.querySelectorAll(".fy-bench__takefix").length, 1, "only the fix carries the brush on the strip");
  });
});
