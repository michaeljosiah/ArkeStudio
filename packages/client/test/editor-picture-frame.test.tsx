import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { DEFAULT_MIX, DEFAULT_SUBTITLE_STYLE, defaultEffectClip, pictureReframeWindow, type RenderPlan, type TimelineClip, type TimelineCommand, type TimelineLetterbox } from "@arke-studio/contracts";
import { PictureReframeInspector } from "../src/screens/editor-picture-reframe.js";
import { LookPanel } from "../src/screens/editor-look.js";
import { CutPreview } from "../src/screens/editor-preview.js";
import { PreviewMediaPool } from "../src/lib/editor-preview-media.js";
import type { PlaybackSpan } from "../src/lib/cut-playback.js";
import type { Transport } from "../src/screens/editor-transport.js";

/**
 * A clip reframed and mirrored, and the film's letterbox, on the screen (SPEC-038 R-67..R-75): the
 * Inspector's Reframe section and the Look panel's Letterbox row send the commands, the Viewer
 * draws the bars as many rows tall as the export, and the browser takes the part of a picture the
 * export's crop takes, turned over as the export turns it.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
Object.assign(Object.getPrototypeOf(document.createElement("video")), { pause() {}, play: () => Promise.resolve(), load() {} });
Object.getPrototypeOf(document.createElement("canvas")).getContext = () => null;
const { createRoot } = await import("react-dom/client");
let root: Root | undefined;
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; document.body.replaceChildren(); });
const mount = async (element: React.ReactNode) => { const host = document.createElement("div"); document.body.append(host); root = createRoot(host); await act(async () => root!.render(element)); return host; };
const labels = () => [...document.querySelectorAll("label")].map(row => row.childNodes[0]?.textContent);
const type = async (label: string, value: string) => {
  const found = [...document.querySelectorAll("label")].find(row => row.childNodes[0]?.textContent === label)!;
  const input = document.getElementById(found.getAttribute("for")!) as HTMLInputElement;
  await act(async () => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { const event = new Event("keydown", { bubbles: true }); Object.assign(event, { key: "Enter" }); input.dispatchEvent(event); });
};
const button = (label: string) => { const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`); assert.ok(found, label); return found; };

const clip: TimelineClip = { id: "cl_car", startFrame: 0, durationFrames: 96, sourceInFrames: 0, source: { kind: "artifact", artifactId: "ar_example", label: "The car" } };

test("Reframe sets a size held from the centre, then where it is held from, and Mirror turns the picture over", async () => {
  const sent: Array<[TimelineCommand[], string | undefined]> = [];
  const view = (value: TimelineClip, disabled = false) => <PictureReframeInspector clip={value} disabled={disabled} onCommands={(commands, label) => sent.push([commands, label])} />;
  const host = await mount(view(clip));
  assert.equal(host.querySelector("h3")!.textContent, "Reframe");
  assert.deepEqual(labels(), ["Size"], "nothing to place until the picture is enlarged");
  assert.deepEqual([button("Mirror").textContent, button("Mirror").getAttribute("aria-pressed")], ["Off", "false"]);

  await type("Size", "1.5");
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-reframe", clipId: "cl_car", reframe: { zoom: 1.5, x: 0.5, y: 0.5 } }], "Reframe 1.5x from the centre"]);
  await type("Size", "1");
  assert.equal(sent.length, 0, "a clip shown whole is asked for nothing");

  // What the coordinator sends back: the window, now with its anchor in the Inspector.
  await act(async () => root!.render(view({ ...clip, reframe: { zoom: 1.5, x: 0.5, y: 0.5 } })));
  assert.deepEqual(labels(), ["Size", "Across", "Down"]);
  await type("Across", "0");
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-reframe", clipId: "cl_car", reframe: { zoom: 1.5, x: 0, y: 0.5 } }], "Reframe 1.5x from the left"]);
  await act(async () => root!.render(view({ ...clip, reframe: { zoom: 1.5, x: 0, y: 0.5 } })));
  await type("Down", "10");
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-reframe", clipId: "cl_car", reframe: { zoom: 1.5, x: 0, y: 0.1 } }], "Reframe 1.5x from 0, 0.1"], "the chapter's car");
  await type("Size", "1.333");
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-reframe", clipId: "cl_car", reframe: { zoom: 1.33, x: 0, y: 0.5 } }], "Reframe 1.33x from the left"], "kept to hundredths, as the record is");
  await type("Size", "1");
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-reframe", clipId: "cl_car", reframe: null }], "Remove reframe"]);
  await type("Across", "120");
  assert.equal(sent.length, 0, "an anchor is 0 to 100 percent of the way across");

  await act(async () => button("Mirror").click());
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-mirror", clipId: "cl_car", mirror: true }], "Mirror the picture"]);
  await act(async () => root!.render(view({ ...clip, mirror: true })));
  assert.deepEqual([button("Mirror").textContent, button("Mirror").getAttribute("aria-pressed")], ["On", "true"]);
  await act(async () => button("Mirror").click());
  assert.deepEqual(sent.pop(), [[{ kind: "set-clip-mirror", clipId: "cl_car", mirror: false }], "Remove mirror"]);

  await act(async () => root!.render(view({ ...clip, reframe: { zoom: 1.5, x: 0, y: 0.1 } }, true)));
  assert.ok([...host.querySelectorAll("input, button")].every(element => (element as HTMLInputElement).disabled));
});

test("Letterbox turns on at the film's first chapter's bars, sizes them, and turns off", async () => {
  const sent: Array<[TimelineCommand[], string | undefined]> = [];
  const view = (letterbox: TimelineLetterbox | undefined) => <LookPanel look={undefined} letterbox={letterbox} disabled={false} onCommands={(commands, label) => sent.push([commands, label])} />;
  await mount(view(undefined));
  assert.deepEqual(labels(), [], "no height until there are bars");
  await act(async () => button("Letterbox off").click());
  assert.equal(sent.length, 0, "the chip already pressed sends nothing");
  await act(async () => button("Letterbox on").click());
  assert.deepEqual(sent.pop(), [[{ kind: "set-letterbox", letterbox: { height: 0.0556 } }], "Set the letterbox to 5.56%"]);

  await act(async () => root!.render(view({ height: 0.0556 })));
  assert.equal(button("Letterbox on").getAttribute("aria-pressed"), "true");
  assert.deepEqual(labels(), ["Bar height"]);
  assert.equal((document.querySelector("input") as HTMLInputElement).value, "5.56");
  await type("Bar height", "12.8");
  assert.deepEqual(sent.pop(), [[{ kind: "set-letterbox", letterbox: { height: 0.128 } }], "Set the letterbox to 12.8%"]);
  await type("Bar height", "30");
  assert.equal(sent.length, 0, "a bar is at most a quarter of the frame");
  await act(async () => button("Letterbox on").click());
  assert.equal(sent.length, 0);
  await act(async () => button("Letterbox off").click());
  assert.deepEqual(sent.pop(), [[{ kind: "set-letterbox", letterbox: null }], "Clear the letterbox"]);
});

const CHAPTER: TimelineLetterbox = { height: 0.0556 };
const plan = (letterbox?: TimelineLetterbox, composited = false): RenderPlan => ({ preset: "review-cut", frameRate: 24, items: [], overlays: [], audio: [], totalSec: 4, revision: 3,
  range: { startSec: 0, endSec: 4 }, scope: { kind: "production" }, mix: DEFAULT_MIX, speech: [], pictureLook: { grain: "light" },
  subtitles: { trackId: "tr_subs", language: "en", mode: "none", sidecar: "srt", cues: [{ id: "cu_1", text: "Goodnight.", startSec: 0, endSec: 4 }], style: DEFAULT_SUBTITLE_STYLE },
  ...(letterbox ? { letterbox } : {}),
  ...(composited ? { effectRender: { rendererVersion: "software-rgba-v2" as const, width: 1080, height: 1920, frameRate: 24, startFrame: 0, endFrame: 96, pictureLayers: [], issues: [],
    effectLayers: [{ trackId: "tr_effect", trackOrder: 1, effect: defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", seed: 8, startFrame: 0, durationFrames: 96 }) }] } } : {}) });
const transport = (time: number): Transport => ({ playing: false, time, timeRef: { current: time }, setPlaying() {}, seek() {} });
const spans: PlaybackSpan[] = [{ startSec: 0, endSec: 4, path: "artifacts/video.mp4", mediaInSec: 0, label: "video" }];
const cue = { id: "cu_1", text: "Goodnight.", startSec: 0, endSec: 4 };
/** What is drawn in the viewer, in document order, from the picture up. */
const layers = (host: HTMLElement) => [...host.querySelectorAll(".fy-cutviewer video, .fy-cutviewer canvas, .fy-cutlook-grain, .fy-letterbox, .fy-cutviewer__cue")]
  .map(element => element.className.split(" ")[0]);
const bars = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>(".fy-letterbox__bar")].map(bar => [bar.className, bar.style.height]);

test("a plain cut's Viewer draws the bars over the picture and its grain and under the cue, 40 rows of the 720 it is planned at", async () => {
  const view = (letterbox?: TimelineLetterbox) => <CutPreview slug="test-world" spans={spans} totalSec={4} restartToken={0} transport={transport(1)} plan={plan(letterbox)} cueAt={() => cue} />;
  const host = await mount(view());
  assert.equal(host.querySelector(".fy-letterbox"), null, "a film with no bars is drawn as it was");
  await act(async () => root!.render(view(CHAPTER)));
  assert.deepEqual(layers(host), ["fy-cutviewer__video", "fy-cutviewer__video", "fy-cutlook-grain", "fy-letterbox", "fy-cutviewer__cue"]);
  assert.equal(host.querySelector(".fy-letterbox")!.parentElement!.className, "fy-cutviewer", "its box is sized against the Viewer, where the pictures are contained");
  assert.equal(host.querySelector(".fy-letterbox")!.getAttribute("aria-hidden"), "true");
  assert.deepEqual(bars(host), [["fy-letterbox__bar fy-letterbox__bar--top", "5.5556%"], ["fy-letterbox__bar fy-letterbox__bar--bottom", "5.5556%"]]);
});

test("the compositor's Viewer draws them inside its stage, the frame, at the rows of the frame it renders", async () => {
  const view = (letterbox?: TimelineLetterbox) => <CutPreview slug={undefined} spans={[]} totalSec={4} restartToken={0} transport={transport(1)} plan={plan(letterbox, true)} />;
  const host = await mount(view(CHAPTER));
  assert.deepEqual(layers(host), ["fy-effectpreview__picture", "fy-cutlook-grain", "fy-letterbox", "fy-cutviewer__cue"]);
  assert.equal(host.querySelector(".fy-letterbox")!.parentElement, host.querySelector(".fy-effectpreview__stage"));
  // 106 rows of a frame 1920 high: an even number, as the export draws them.
  assert.deepEqual(bars(host).map(([, height]) => height), ["5.5208%", "5.5208%"]);
  await act(async () => root!.render(view()));
  assert.equal(host.querySelector(".fy-letterbox"), null);
});

test("the browser takes the window the export's crop takes, and turns it over as the export does", () => {
  const drawn: number[][] = [], turned: number[][] = [];
  const image = { complete: true, naturalWidth: 1280, naturalHeight: 720, addEventListener() {}, removeEventListener() {}, removeAttribute() {} };
  const context = { clearRect() {}, setTransform: (...numbers: number[]) => { turned.push(numbers); }, drawImage: (_element: unknown, ...numbers: number[]) => { drawn.push(numbers); },
    getImageData: () => ({ data: new Uint8ClampedArray(4) }) };
  const doc = { createElement: (name: string) => name === "img" ? image : { width: 0, height: 0, getContext: () => context } } as unknown as Document;
  const pool = new PreviewMediaPool(doc, path => path, () => {});
  const source = { id: "cl_car", path: "car.png", still: true, sourceSec: 0 };
  pool.capture({ ...source, reframe: { zoom: 1.5, x: 0, y: 0.1 } }, 1280, 720, false, 0, 24);
  const car = pictureReframeWindow({ zoom: 1.5, x: 0, y: 0.1 }, 1280, 720);
  assert.deepEqual(car, { x: 0, y: 24, width: 853, height: 480 });
  assert.deepEqual(drawn.pop(), [0, 24, 853, 480, 0, 0, 1280, 720], "the window fills the place the whole picture had");
  assert.deepEqual(turned, [], "and is not turned");
  pool.capture({ ...source, reframe: { zoom: 1.5, x: 0, y: 0.1 }, mirror: true }, 1280, 720, false, 0, 24);
  assert.deepEqual(drawn.pop(), [0, 24, 853, 480, 0, 0, 1280, 720], "a mirror moves no window");
  assert.deepEqual(turned, [[-1, 0, 0, 1, 1280, 0], [1, 0, 0, 1, 0, 0]], "the canvas is turned over for the one drawing and back");
  pool.capture({ ...source, mirror: true }, 1280, 720, false, 0, 24);
  assert.deepEqual(drawn.pop(), [0, 0, 1280, 720], "mirrored alone, the whole picture");
  pool.destroy();
});
