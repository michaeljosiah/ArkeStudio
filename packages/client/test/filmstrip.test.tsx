import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { sceneScore, seedStoryPictureTimeline } from "@arke-studio/contracts";
import { resetFilmstrips, useFilmstrip } from "../src/lib/filmstrip.js";
import { DirectionSheet } from "../src/screens/scene-workspace/score-sheet.js";
import { FIXTURE_STATE } from "./fixture-state.js";

function setup(fail: (src: string) => boolean = () => false) {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, {
    window: dom.window, document: dom.document, HTMLVideoElement: dom.HTMLVideoElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let decoded = 0;
  const seeks: number[] = [];
  let paused = false;
  const loading: Array<() => void> = [];
  const createElement = document.createElement.bind(document);
  document.createElement = ((name: string) => {
    const element = createElement(name);
    if (name === "canvas") Object.assign(element, {
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => `data:image/jpeg;base64,${++decoded}`,
    });
    if (name === "video") {
      Object.assign(element, { readyState: 2, videoWidth: 160, videoHeight: 90, load() {} });
      Object.defineProperty(element, "src", { set(src: string) {
        const loaded = () => element.dispatchEvent(new dom.Event(fail(src) ? "error" : "loadeddata"));
        if (paused) loading.push(loaded);
        else queueMicrotask(loaded);
      } });
      Object.defineProperty(element, "currentTime", {
        get: () => 0,
        set(time: number) { seeks.push(time); queueMicrotask(() => element.dispatchEvent(new dom.Event("seeked"))); },
      });
    }
    return element;
  }) as typeof document.createElement;
  function Strip({ id }: { id: number }) {
    const frames = useFilmstrip({ src: `video-${id}`, inSec: 0, durationSec: 1, widthPx: 50 });
    return <span data-id={id} data-decoded={frames[0] !== null && frames[0] !== undefined} />;
  }
  const container = createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = async (ids: number[]) => act(async () => { root.render(<>{ids.map(id => <Strip key={id} id={id} />)}</>); });
  return {
    container, root, render, seeks, decoded: () => decoded,
    pause: () => { paused = true; },
    resume: async () => act(async () => { paused = false; for (const loaded of loading.splice(0)) loaded(); }),
    close: async () => {
      await act(async () => root.unmount());
      resetFilmstrips();
      container.remove();
      document.createElement = createElement;
    },
  };
}

it("prints the frame each shot uses from a shared movie, including trims and a changed edit (#3833)", async () => {
  const world = structuredClone(FIXTURE_STATE.world!);
  const production = world.productions.find(item => item.meta.id === "saltlight")!;
  const scene = production.scenes[0]!;
  const pass = production.takes[0]!;
  pass.coversShots = ["sh_12", "sh_13"];
  production.meta.frameRate = 24;
  production.takeMediaInfo[pass.id] = { sourceHash: "sha256:" + "a".repeat(64), probedAt: "2026-09-01T01:02:03Z",
    mediaInfo: { durationSec: 12, frameRate: 30, hasAudio: true } };
  for (const [i, shot] of pass.coversShots.entries()) {
    const id = "tk_01J8F0000000000000000000C" + i;
    production.takes.push({ ...pass, id, coversShots: [shot], media: undefined,
      segment: { passTakeId: pass.id, inSec: i * 5, outSec: i ? 12 : 5 } });
    production.selections[shot] = { acceptedTakeId: id, trimInSec: i ? 0 : 2 / 24 };
  }
  production.timeline = { status: "ready", timeline: seedStoryPictureTimeline(production) };
  const score = sceneScore({ scene, defaults: undefined, beats: [], nameOf: id => id });
  const { root, container, seeks, close } = setup();
  const sheet = () => act(async () => root.render(<DirectionSheet world={world} production={structuredClone(production)}
    scene={scene} score={score} proposed={false} />));
  const pictures = () => [...container.querySelectorAll("section img")].map(image => image.getAttribute("src"));
  try {
    await sheet();
    const frames = () => seeks.map(sec => Math.floor(sec * 30));
    assert.deepEqual(frames(), [2, 150], "two Cut frames at 24 fps fall inside source frame 2 at 30 fps");
    const first = pictures();
    assert.equal(first.length, 2);
    assert.notEqual(first[0], first[1]);
    production.selections.sh_12!.trimInSec = 0;
    await sheet();
    assert.deepEqual(frames(), [2, 150, 0]);
    assert.notEqual(pictures()[0], first[0]);
    assert.equal(pictures()[1], first[1]);
    // Even an untrimmed, separate movie can be missing its poster.
    production.takes.push({ ...pass, id: "tk_01J8F0000000000000000000D1", coversShots: ["sh_12"] });
    const segment = production.selections.sh_12!.acceptedTakeId;
    production.selections.sh_12!.acceptedTakeId = production.takes.at(-1)!.id;
    await sheet();
    assert.match(pictures()[0]!, /^data:image\/jpeg/);
    assert.equal(frames().at(-1), 0);
    production.selections.sh_12!.acceptedTakeId = segment;
    const clip = production.timeline.timeline.tracks[0]!.clips[0]!;
    clip.durationFrames = 24;
    clip.sourceInFrames = 1;
    clip.reverse = true;
    clip.speed = 2;
    await sheet();
    assert.equal(pictures().length, 2);
    assert.equal(frames().at(-1), 60, "the first picture plays the last of 24 frames at double speed, with a one-frame trim");
    production.takes = production.takes.filter(take => take !== pass);
    await sheet();
    assert.deepEqual(pictures(), []);
    assert.match(container.textContent!, /Picture unavailable/);
  } finally { await close(); }
});

it("bounds thousands of active strips and admits waiting frames when strips leave (#1060)", async () => {
  const { container, render, decoded, close } = setup();
  const strips = (start: number) => Array.from({ length: 2002 - start }, (_, index) => index + start);
  try {
    await render(strips(0));
    assert.equal(decoded(), 2000, "requests beyond the shared cache budget stay on posters");
    assert.equal(container.querySelectorAll('[data-decoded="true"]').length, 2000);
    assert.equal(container.querySelector('[data-id="2000"]')?.getAttribute("data-decoded"), "false");
    await render(strips(2));
    assert.equal(decoded(), 2002, "waiting strips decode without changing their own props");
    assert.equal(container.querySelectorAll('[data-decoded="true"]').length, 2000);
  } finally {
    await close();
  }
});

it("releases permanently failed requests while their strips remain mounted", async () => {
  const { container, render, decoded, close } = setup(src => src === "video-0" || src === "video-1");
  try {
    await render(Array.from({ length: 2002 }, (_, index) => index));
    assert.equal(decoded(), 2000);
    assert.equal(container.querySelectorAll('[data-decoded="true"]').length, 2000);
    assert.equal(container.querySelector('[data-id="0"]')?.getAttribute("data-decoded"), "false");
    assert.equal(container.querySelector('[data-id="2001"]')?.getAttribute("data-decoded"), "true");
  } finally {
    await close();
  }
});

it("hides an inactive cached frame until its new strip is admitted", async () => {
  const { container, render, decoded, pause, resume, close } = setup();
  try {
    await render([0]);
    assert.equal(decoded(), 1);
    await render([]);
    pause();
    const ids = Array.from({ length: 2000 }, (_, index) => index + 1);
    await render(ids);
    await render([...ids, 0]);
    assert.equal(container.querySelector('[data-id="0"]')?.getAttribute("data-decoded"), "false", "cached bytes are not exposed without a claim");
    await render([...ids.slice(1), 0]);
    assert.equal(container.querySelector('[data-id="0"]')?.getAttribute("data-decoded"), "true", "admission wakes the cached strip without another decode");
    assert.equal(decoded(), 1);
    await resume();
  } finally {
    await close();
  }
});
