import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { ExportPlan } from "@arke-studio/contracts";
import { SCAN_MOST_FRAMES, scanClock, scanPicture, scanTimes } from "../src/lib/frame-scan.js";
import { FrameScan } from "../src/screens/editor-frame-scan.js";

/*
 * The Cut's frame scan (issue 3356): chapter 1's continuity faults were found on tiles of a stretch
 * a step apart, each stamped with its time, made outside the Studio. The editor makes them from its
 * own plan: a clip's frame at its source time, a still, or a slate.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1280, innerHeight: 800 });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | null = null;
afterEach(async () => { await act(async () => root?.unmount()); root = null; dom.document.body.innerHTML = ""; });

/** A minute: a take from 1 s into it, a slate, another take; a title over the first, an insert over the slate. */
const plan = {
  preset: "review-cut", frameRate: 30, totalSec: 60,
  items: [{ type: "clip", path: "productions/p/takes/tk_A/take.mp4", inSec: 1, durationSec: 10, label: "Shot 1" },
    { type: "slate", label: "Shot 2 · 5.0s", durationSec: 5 },
    { type: "clip", path: "productions/p/takes/tk_B/take.mp4", durationSec: 45, label: "Shot 3" }],
  overlays: [{ path: "artifacts/title.png", startSec: 2, endSec: 4, still: true }, { path: "artifacts/insert.mp4", startSec: 12, endSec: 14, still: false, sourceInSec: 3 }],
  audio: [],
} as unknown as ExportPlan;

describe("a frame scan's frames", () => {
  it("are a step apart from the start while they are before the end, at most a hundred and twenty", () => {
    assert.deepEqual(scanTimes(3, 9, 1.5), { times: [3, 4.5, 6, 7.5], cut: false });
    assert.deepEqual(scanTimes(273, 274, .25), { times: [273, 273.25, 273.5, 273.75], cut: false });
    const long = scanTimes(0, 60, .25);
    assert.equal(long.times.length, SCAN_MOST_FRAMES); assert.equal(long.cut, true);
    assert.deepEqual(scanTimes(5, 5, 1), { times: [], cut: false });
  });

  it("are stamped to the hundredth", () => {
    assert.equal(scanClock(273.25), "4:33.25"); assert.equal(scanClock(4.3), "0:04.30"); assert.equal(scanClock(59.999), "1:00.00");
  });

  it("show the clip at its own time, a still laid over its clip, an insert over a slate, and a slate by its name", () => {
    assert.deepEqual(scanPicture(plan, 1.5), { base: { kind: "clip", path: "productions/p/takes/tk_A/take.mp4", sourceSec: 2.5 }, over: null });
    assert.deepEqual(scanPicture(plan, 3), { base: { kind: "clip", path: "productions/p/takes/tk_A/take.mp4", sourceSec: 4 }, over: "artifacts/title.png" });
    assert.deepEqual(scanPicture(plan, 12.5), { base: { kind: "clip", path: "artifacts/insert.mp4", sourceSec: 3.5 }, over: null });
    assert.deepEqual(scanPicture(plan, 11), { base: { kind: "none", label: "Shot 2 · 5.0s" }, over: null });
    assert.deepEqual(scanPicture(plan, 60), { base: { kind: "none", label: "" }, over: null });
  });
});

async function mount(onShow: (sec: number) => void) {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<FrameScan plan={plan} slug="saltlight" fromSec={3} filmSec={60} onShow={onShow} />));
  return container;
}
const press = async (button: Element) => act(async () => { button.dispatchEvent(new dom.Event("click", { bubbles: true })); });
/** A change as React hears it: linkedom raises no input event React listens for. */
async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    const key = Object.keys(input).find((candidate) => candidate.startsWith("__reactProps$"));
    const props = key === undefined ? undefined : (input as unknown as Record<string, { onChange?: (event: { target: HTMLInputElement; currentTarget: HTMLInputElement }) => void }>)[key];
    props?.onChange?.({ target: input, currentTarget: input });
  });
}
const times = (container: HTMLElement) => [...container.querySelectorAll(".fy-scan__time")].map((time) => time.textContent);

describe("the Cut's frame scan", () => {
  it("opens on fifteen seconds from the playhead, a frame every 1.5 s, each tile its time; a tile shows the playhead there", async () => {
    const shown: number[] = [];
    const container = await mount((sec) => shown.push(sec));
    assert.deepEqual(times(container), ["0:03.00", "0:04.50", "0:06.00", "0:07.50", "0:09.00", "0:10.50", "0:12.00", "0:13.50", "0:15.00", "0:16.50"]);
    assert.equal(container.querySelector('[aria-pressed="true"]')!.textContent, "1.5 s");
    assert.equal(container.querySelector(".fy-scan__slate")!.textContent, "Shot 2 · 5.0s", "the slate at 10.5 s says what it is");
    await press(container.querySelector('[aria-label="Show 0:07.50"]')!);
    assert.deepEqual(shown, [7.5]);
    assert.equal(container.querySelector("p, small"), null, "fields and tiles, no caption");
  });

  it("scans a join at a quarter second, and says when it shows only the first of the frames", async () => {
    const container = await mount(() => {});
    await press([...container.querySelectorAll(".fy-exsheet__chip")].find((chip) => chip.textContent === "0.25 s")!);
    assert.equal(times(container).length, 60); assert.equal(times(container)[1], "0:03.25");
    assert.equal(container.querySelector('[role="status"]'), null);
    await typeInto(container.querySelector('[aria-label="To, seconds"]') as unknown as HTMLInputElement, "60");
    assert.equal(times(container).length, SCAN_MOST_FRAMES);
    assert.equal(container.querySelector('[role="status"]')!.textContent, "First 120 frames");
  });
});
