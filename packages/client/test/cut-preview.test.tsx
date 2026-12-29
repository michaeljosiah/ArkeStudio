import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { pictureAtSec, type ExportPlan } from "@arke-studio/contracts";
import { planSpans } from "../src/lib/plan-playback.js";
import { spanAt } from "../src/lib/cut-playback.js";
import { CutPreview } from "../src/screens/editor-preview.js";
import type { PlaybackSpan } from "../src/lib/cut-playback.js";
import { PreviewPictureLayers } from "../src/lib/preview-picture-layers.js";
import type { Transport } from "../src/screens/editor-transport.js";

it("seeks the planned frame on a retained movie inside its trim (#3828)", () => {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const layers = new PreviewPictureLayers(document.body, () => "blob:movie");
  const span = { path: "return.mp4", mediaInSec: 100, startSec: 5, endSec: 15, label: "Return" };
  const paint = (at: number, seek: number) => layers.paint(span, undefined, "", at, false, 0, seek, () => {});
  paint(5, 1);
  const video = document.querySelector("video")!;
  Object.assign(video, { readyState: 2, paused: true, currentTime: 0, pause() {}, load() {} });
  paint(5 + 205 / 24, 2);
  assert.equal(video.currentTime, 108.541767);
  paint(15, 3);
  assert.equal(video.currentTime, 109.9999, "the next shot cannot leak through at the end");
  layers.destroy();
});

const sharedPass: ExportPlan = {
  preset: "review-cut", frameRate: 24, totalSec: 5, audio: [],
  items: [
    { type: "clip", path: "pass.mp4", inSec: 1, outSec: 3, durationSec: 4, label: "First" },
    { type: "clip", path: "pass.mp4", inSec: 3 + 1 / 24, outSec: 4, durationSec: 1, label: "Second" },
  ],
  overlays: [{ path: "insert.png", still: true, startSec: 1, endSec: 3 }],
};

it("keeps the base picture inside its segment under and after an insert (#3822)", () => {
  assert.equal(pictureAtSec(sharedPass, 2.5)?.under?.sourceSec, 2.9999);
  assert.equal(pictureAtSec(sharedPass, 3.5)?.sourceSec, 2.9999);
});

for (const retained of [false, true]) it(`holds and resumes a shared pass in the ${retained ? "approved animatic" : "Cut"} (#3822)`, () => {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const layers = new PreviewPictureLayers(document.body, retained ? path => "blob:" + path : undefined);
  const spans = planSpans(sharedPass);
  const paint = (at: number, playing = true) => layers.paint(spanAt(spans, at), retained ? undefined : "film", "", at, playing, at * 1000, 0, () => {});
  paint(0, false);
  const video = document.querySelector("video")!;
  let paused = true;
  Object.assign(video, { readyState: 4, currentTime: 0, play() { paused = false; return Promise.resolve(); },
    pause() { paused = true; }, load() {} });
  Object.defineProperty(video, "paused", { get: () => paused });
  paint(0);
  assert.equal(video.currentTime, 1.0001);
  video.currentTime = 1.97;
  paint(1);
  assert.equal(video.currentTime, 1.97, "a continuous base keeps running as the overlay enters");
  video.currentTime = 3.01;
  paint(2);
  assert.ok(paused, "the base holds under the insert");
  assert.equal(video.currentTime, 2.9999);
  paint(3.5);
  assert.equal(video.currentTime, 2.9999, "still held after the insert leaves");
  paint(4);
  assert.equal(document.querySelector("video"), video);
  assert.equal(paused, false);
  assert.equal(video.currentTime, 3.041767);
  layers.destroy();
});

it("seeks one skipped frame between identically labelled shots without reloading the file (#3822)", () => {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const layers = new PreviewPictureLayers(document.body, () => "blob:movie");
  const item = { type: "clip" as const, path: "pass.mp4", label: "Door", durationSec: 1 };
  const spans = planSpans({ ...sharedPass, totalSec: 3, overlays: [], items: [
    { ...item, inSec: 0, outSec: 1 }, { ...item, inSec: 1, outSec: 2 },
    { ...item, inSec: 2 + 1 / 24, outSec: 4 },
  ] });
  assert.equal(spans.length, 3, "each segment retains its own end");
  const paint = (at: number, playing = true) => layers.paint(spanAt(spans, at), undefined, "", at, playing, at * 1000, 0, () => {});
  paint(0, false);
  const video = document.querySelector("video")!;
  Object.assign(video, { readyState: 4, currentTime: 0, paused: false, play: () => Promise.resolve(), pause() {}, load() {} });
  paint(0);
  video.currentTime = .99;
  paint(1);
  assert.equal(video.currentTime, .99, "the contiguous join runs without a seek");
  video.currentTime = 2;
  paint(2);
  assert.equal(document.querySelector("video"), video);
  assert.equal(video.currentTime, 2.041767);
  layers.destroy();
});

it("mounts stills only with a source and switches them on the frame clock, before a transport render", async () => {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), {
    pause() {}, play: () => Promise.resolve(), load() {},
  });
  Object.assign(globalThis, {
    window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  const timeRef = { current: 0 };
  const transport: Transport = {
    playing: true, time: 0, timeRef,
    setPlaying: () => {}, seek: () => {},
  };
  const spans: PlaybackSpan[] = [
    { startSec: 0, endSec: 1, path: "artifacts/video.mp4", mediaInSec: 0, label: "video" },
    { startSec: 1, endSec: 2, path: "artifacts/still.png", mediaInSec: 0, label: "still", still: true },
    { startSec: 2, endSec: 3, path: null, mediaInSec: 0, label: "gap" },
    { startSec: 3, endSec: 4, path: "artifacts/overlay.png", mediaInSec: 0, label: "overlay", still: true, layers: [
      { layer: 0, path: "artifacts/video.mp4", sourceSec: 0, still: false, label: "video" },
      { layer: 1, path: "artifacts/overlay.png", sourceSec: 0, still: true, label: "overlay" },
    ] },
    { startSec: 4, endSec: 5, path: "artifacts/next.mp4", mediaInSec: 0, label: "next" },
  ];
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(host);
  const root = createRoot(host);
  const tick = async (time: number) => {
    timeRef.current = time;
    const callbacks = [...frames.values()];
    frames.clear();
    await act(async () => { for (const callback of callbacks) callback(time * 1000); });
  };
  try {
    await act(async () => root.render(<CutPreview slug="test-world" spans={spans} totalSec={5} restartToken={0} transport={transport} />));
    assert.equal(host.querySelector(".fy-playbtn"), null, "playback leaves the picture unobscured");
    assert.equal(host.querySelector("img"), null, "video-only playback has no empty image");
    const problem = () => host.querySelector('[role="status"]')?.textContent;
    const first = host.querySelector("video")!;
    first.dispatchEvent(new dom.window.Event("error"));
    await tick(.5);
    assert.match(problem()!, /Picture unavailable · video/);
    assert.ok(first.hidden);
    await tick(1.01);
    first.dispatchEvent(new dom.window.Event("error"));
    assert.equal(problem(), undefined, "a late event cannot cover the next picture");
    const still = host.querySelector("img")!;
    assert.ok(still.getAttribute("src")?.endsWith("artifacts/still.png"));
    still.dispatchEvent(new dom.window.Event("error"));
    assert.match(problem()!, /Picture unavailable · still/);
    still.dispatchEvent(new dom.window.Event("load"));
    assert.equal(problem(), undefined);
    await tick(1.1);
    assert.equal(host.querySelector("img"), still, "the same still retains its decoded element");
    await tick(2.01);
    assert.equal(host.querySelector("img"), null, "a gap removes the still");
    await tick(3.01);
    assert.ok(host.querySelector("img")?.getAttribute("src")?.endsWith("artifacts/overlay.png"));
    assert.ok(host.querySelector("video")?.src.endsWith("artifacts/video.mp4"), "an overlay leaves the base video visible");
    const base = host.querySelector("video")!;
    base.dispatchEvent(new dom.window.Event("error"));
    assert.match(problem()!, /Picture unavailable · video/, "an overlay cannot hide the failed source");
    assert.ok(!host.querySelector("img")!.hidden);
    await tick(4.01);
    assert.equal(base, host.querySelector("video"));
    assert.ok(!base.hidden && base.src.endsWith("next.mp4"));
    assert.equal(problem(), undefined, "the same decoder can play the next file");
    await tick(0.2);
    assert.equal(host.querySelector("img"), null, "returning to video removes the overlay");
    assert.equal(transport.time, 0, "none of the transitions needed the throttled render clock");
    await act(async () => root.render(<CutPreview slug="test-world" spans={spans} totalSec={5} restartToken={0} transport={{ ...transport, playing: false }} />));
    assert.equal(host.querySelector(".fy-playbtn")?.getAttribute("aria-label"), "Play", "paused preview offers Play again");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
