import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { approvedReturnSound, audioLevelAt, DEFAULT_MIX, returnSoundRange, ulid, type AnimaticApproval, type RenderPlan } from "@arke-studio/contracts";
import { ReturnApprovedSound } from "../src/components/return-approved-sound.js";
import { watchSync, type Passage } from "../src/components/return-sync-review.js";

/**
 * The monitor mix plays the plan without restarting it.
 *
 * `CutScreen` rebuilds its render plan on every render and the transport reports four times a
 * second, so the hook is handed a structurally identical plan with a fresh identity four times
 * a second while the film runs. Nothing about the sound has changed; the elements must not
 * hear about it.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");

/** Every `<audio>` the hook makes, and what was done to it. */
interface FakeAudio {
  error?: { code: number };
  src: string;
  preload: string;
  crossOrigin: string | null;
  /** Set by the hook on a looped sound file's element. */
  loop: boolean;
  paused: boolean;
  currentTime: number;
  plays: number;
  pauses: number;
  /** Set by a case that wants `play()` refused, as an autoplay interruption refuses it. */
  refuse: boolean;
  play(): Promise<void>;
  pause(): void;
  removeAttribute(name: string): void;
}
const made: FakeAudio[] = [];

class FakeAudioElement extends EventTarget implements FakeAudio {
  src: string;
  preload = "";
  crossOrigin: string | null = null;
  loop = false;
  paused = true;
  currentTime = 0;
  plays = 0;
  pauses = 0;
  constructor(url: string) {
    super();
    this.src = url;
    made.push(this);
  }
  /** Set by a case that wants `play()` to be refused, as an autoplay interruption refuses it. */
  refuse = false;
  play(): Promise<void> {
    this.plays += 1;
    if (this.refuse) return Promise.reject(new Error("NotAllowedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.pauses += 1;
    this.paused = true;
  }
  removeAttribute(name: string): void { if (name === "src") this.src = ""; }
}

/** An AudioParam that records the level it was last asked for, however it was asked. */
const param = () => ({
  value: 0,
  setTargetAtTime(v: number) {
    this.value = v;
  },
  setValueAtTime(v: number) {
    this.value = v;
  },
  cancelScheduledValues() {},
});
const node = () => ({ connect() {}, disconnect() {} });
/** The level each voice was last asked for, in the order the voices were made. */
const gains: Array<ReturnType<typeof param>> = [];
/** Every context the hook has built; the last is the one the case under test is using. */
const contexts: FakeAudioContext[] = [];
const context = (): FakeAudioContext => contexts[contexts.length - 1]!;

class FakeAudioContext {
  currentTime = 0;
  /** A page that has not been gestured at yet leaves the context here, and `resume()` is refused. */
  state: "running" | "suspended" = "running";
  /** Set by a case that wants `resume()` refused, as a blocked autoplay refuses it. */
  refuseResume = false;
  resumes = 0;
  constructor() {
    contexts.push(this);
  }
  destination = node();
  createDynamicsCompressor() {
    return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
  }
  createMediaElementSource() {
    return node();
  }
  createGain() {
    const gain = param();
    gains.push(gain);
    return { ...node(), gain };
  }
  resume(): Promise<void> {
    this.resumes += 1;
    if (this.refuseResume) return Promise.reject(new Error("NotAllowedError"));
    this.state = "running";
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

Object.assign(dom.window, { AudioContext: FakeAudioContext, Audio: FakeAudioElement });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Audio: FakeAudioElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});

/** rAF under the test's control: the hook's loop runs when a case says to. */
Object.assign(globalThis, {
  requestAnimationFrame: (cb: (ms: number) => void) => {
    frames.push(cb);
    return frames.length;
  },
  cancelAnimationFrame: () => {},
});
/**
 * One tick at a wall-clock millisecond, not the loop: each callback re-arms itself.
 *
 * The timestamp is the point. The loop paces its retries on the frame clock precisely because
 * `AudioContext.currentTime` stands still while the context is suspended, so a test that advanced
 * the context clock instead would prove the opposite of what it looks like it proves.
 */
let frames: Array<(ms: number) => void> = [];
const runFrame = (ms: number) => {
  const pending = frames;
  frames = [];
  for (const cb of pending.slice(-1)) cb(ms);
};

const { usePlanAudio } = await import("../src/lib/plan-audio.js");

/** One music bed, four seconds in, exactly what dragging a file onto a lane produces. */
function bedPlan(): RenderPlan {
  return {
    preset: "review-cut",
    frameRate: 24,
    items: [{ type: "black", durationSec: 12 }],
    overlays: [],
    audio: [{ clipId: "cl_bed", path: "artifacts/undersong.wav", startSec: 0, endSec: 12, gainDb: 0, role: "music", sourceInSec: 0 }],
    totalSec: 12,
    revision: 1,
    range: { startSec: 0, endSec: 12 },
    scope: { kind: "production" },
    mix: { ...DEFAULT_MIX, speechFirst: false },
    speech: [],
    subtitles: null,
  };
}

/** The transport's own ref: one object for the life of the screen, as `useCutTransport` makes it. */
const timeRef = { current: 0 };
const urlFor = (path: string) => `http://x/${path}`;

function Harness({ plan, playing, at, discontinuityRef }: { plan: RenderPlan; playing: boolean; at: number; discontinuityRef?: { current: number } }) {
  timeRef.current = at;
  usePlanAudio({ plan, playing, timeRef, urlFor, discontinuityRef });
  return null;
}

describe("the monitor mix survives a re-render", () => {
  beforeEach(() => {
    made.length = 0;
    gains.length = 0;
    frames = [];
    timeRef.current = 0;
    contexts.length = 0;
  });

  it("stops the saved scene and its other voice when one file fails (#3822)", async () => {
    const { SavedScenePlayer } = await import("../src/screens/scene-workspace/saved-scene-preview.js");
    const { FIXTURE_STATE } = await import("./fixture-state.js");
    const { seedStoryPictureTimeline } = await import("@arke-studio/contracts");
    const production = FIXTURE_STATE.world!.productions[0]!;
    const plan = bedPlan();
    plan.audio.push({ ...plan.audio[0]!, clipId: "cl_voice", path: "artifacts/line.wav", role: "dialogue" });
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    const root = createRoot(host);
    const play = () => host.querySelector<HTMLButtonElement>(".fy-saved-scene button")!;
    try {
      await act(async () => root.render(<SavedScenePlayer production={production} timeline={seedStoryPictureTimeline(production)}
        artifacts={[]} range={{ sceneId: production.scenes[0]!.id, clipIds: [], startFrame: 0, endFrame: 288 }}
        worldId={FIXTURE_STATE.world!.meta.worldId} slug="test" close={() => {}} plan={plan} />));
      await act(async () => play().click());
      await act(async () => runFrame(10));
      assert.equal(made.length, 2);
      assert.ok(made.every(item => !item.paused));
      made[0]!.error = { code: 4 };
      await act(async () => runFrame(20));
      assert.match(host.textContent!, /Sound unavailable/);
      assert.equal(play().textContent, "Play");
      assert.ok(play().disabled);
      assert.ok(made.every(item => item.paused));
    } finally { await act(async () => root.unmount()); }
  });

  it("observes a one-frame cue between display updates only when playback actually starts (#3828)", async () => {
    const plan = bedPlan();
    const cue = plan.audio[0]!;
    cue.startSec = .25;
    cue.endSec = .25 + 1 / 24;
    const samples: number[] = [];
    const discontinuityRef = { current: 0 };
    function Monitor() {
      usePlanAudio({ plan, playing: true, timeRef, discontinuityRef, urlFor,
        onVoicePlaying: (item, at) => { assert.equal(item, cue); samples.push(at); } });
      return null;
    }
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    try {
      await act(async () => root.render(<Monitor />));
      const audio = made[0]!;
      const tick = (frame: number) => { timeRef.current = frame / 30; runFrame(frame * 1000 / 30); };
      Object.assign(audio, { readyState: 4, seeking: false, muted: false });
      tick(7);
      await act(async () => tick(8));
      tick(9);
      assert.deepEqual(samples, [8 / 30], "next tick is beyond the end of the cue");
      for (const reason of ["refused", "late", "seek", "muted", "buffering", "drift", "paused"]) {
        discontinuityRef.current++;
        tick(7);
        Object.assign(audio, { refuse: reason === "refused", muted: reason === "muted", readyState: reason === "buffering" ? 1 : 4 });
        await act(async () => {
          tick(8);
          if (reason === "seek") discontinuityRef.current++;
          if (reason === "late") timeRef.current = cue.endSec;
          if (reason === "drift") audio.currentTime = 1;
          if (reason === "paused") audio.pause();
        });
        assert.deepEqual(samples, [8 / 30], reason);
      }
    } finally { await act(async () => root.unmount()); }
  });

  it("plays only the retained mix on the muted return clock and resumes a trimmed line after buffering (#3828)", async () => {
    const plan = bedPlan();
    plan.audio[0]!.role = "dialogue";
    plan.audio[0]!.sourceInSec = .25;
    const file = "a".repeat(64) + ".wav", hash = "sha256:" + "a".repeat(64);
    const record: AnimaticApproval = { requestId: ulid(), productionId: "film", sceneId: "sc_one", sceneVersion: 1,
      revision: 1, format: 1, approvedAt: new Date().toISOString(), digest: hash, snapshot: JSON.stringify({ plan }),
      media: [{ file, hash, path: plan.audio[0]!.path }] };
    const slots = [{ takeStart: 0, takeEnd: 48, sceneStart: 0 }, { takeStart: 48, takeEnd: 96, sceneStart: 120 },
      { takeStart: 96, takeEnd: 144, sceneStart: 168 }];
    assert.equal(returnSoundRange(slots, 0, 150)?.sourceEnd, 48);
    assert.equal(returnSoundRange(slots, 144, 150), null);
    const range = returnSoundRange(slots, 60, 150);
    assert.deepEqual(range, { sourceIn: 48, sourceEnd: 144, sceneStart: 120 });
    assert.equal(returnSoundRange(slots, 60, 139)?.sourceEnd, 139);
    assert.equal(approvedReturnSound({ ...record, media: [] }, 24, range), null);
    assert.equal(approvedReturnSound(record, 25, range), null);
    const sound = approvedReturnSound(record, 24, range);
    assert.ok(sound);
    assert.equal(sound.mix.audio[0]!.endSec, 4);
    const video = { current: { currentTime: 60 / 24 } as HTMLVideoElement };
    let errors = 0;
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    const render = (running: boolean) => act(async () => root.render(
      <ReturnApprovedSound sound={sound} video={video} slug="test" running={running} onMediaError={() => errors++} />));
    try {
      await render(true);
      await act(async () => runFrame(20));
      assert.equal(made.length, 1);
      assert.ok(made[0]!.src.includes("/productions/film/animatics/" + file));
      assert.equal(made[0]!.currentTime, 5.75);
      await render(false);
      assert.ok(made[0]!.paused);
      video.current.currentTime = 61 / 24;
      await render(true);
      await act(async () => runFrame(100));
      assert.ok(Math.abs(made[0]!.currentTime - (5.75 + 1 / 24)) < 1e-7);
      made[0]!.error = { code: 4 };
      await act(async () => runFrame(120));
      assert.equal(errors, 1);
    } finally { await act(async () => root.unmount()); }
    assert.ok(made[0]!.paused);
  });

  it("plays the retained bed with one movie voice and stops it at the dialogue out-point (#3828)", async () => {
    const mix = bedPlan(), path = "productions/film/takes/tk_one/return.mp4";
    const file = "a".repeat(64) + ".wav", hash = "sha256:" + "a".repeat(64);
    const record: AnimaticApproval = { requestId: ulid(), productionId: "film", sceneId: "sc_one", sceneVersion: 1,
      revision: 1, format: 1, approvedAt: new Date().toISOString(), digest: hash, snapshot: JSON.stringify({ plan: mix }),
      media: [{ file, hash, path: mix.audio[0]!.path }] };
    mix.audio.push({ ...mix.audio[0]!, clipId: "cl_voice", role: "dialogue", path, sourceInSec: .5, startSec: .5, endSec: 2 });
    const sound = { record, mix, sourceIn: 0, sourceEnd: 288, returnPath: path };
    const video = { current: { currentTime: .75 } as HTMLVideoElement };
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    try {
      await act(async () => root.render(<ReturnApprovedSound sound={sound} video={video} slug="test" running
        onMediaError={() => assert.fail("missing media")} />));
      await act(async () => runFrame(0));
      assert.equal(made.length, 2);
      const bed = made.find(a => a.src.includes("/productions/film/animatics/" + file))!;
      const voice = made.find(a => a.src.includes(path))!;
      assert.ok(!bed.paused && !voice.paused);
      assert.equal(voice.currentTime, .75);
      video.current.currentTime = 2;
      await act(async () => runFrame(1250));
      assert.equal(gains[made.indexOf(voice)]!.value, 0);
      context().currentTime += .1; // Let the existing click-free release finish.
      video.current.currentTime = 2.1;
      await act(async () => runFrame(1350));
      assert.ok(!bed.paused && voice.paused);
    } finally { await act(async () => root.unmount()); }
  });

  it("holds the picture until the retained master can play at the exact in-point (#3828)", async () => {
    const plan = bedPlan(), master = plan.audio[0]!;
    master.role = "dialogue";
    master.sourceInSec = 3;
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    let starts = 0, errors = 0;
    function Watch() {
      usePlanAudio({ plan, timeRef, urlFor, playing: false, prepareVoice: master,
        onPrepared: () => starts++, onMediaError: () => errors++ });
      return null;
    }
    try {
      await act(async () => root.render(<Watch />));
      const track = Object.assign(made[0]! as FakeAudioElement, { readyState: 1, seeking: false });
      track.dispatchEvent(new Event("loadedmetadata"));
      assert.equal(track.currentTime, 3);
      assert.equal(starts, 0);
      track.readyState = 4;
      track.seeking = true;
      track.dispatchEvent(new Event("canplay"));
      assert.equal(starts, 0);
      track.seeking = false;
      track.dispatchEvent(new Event("seeked"));
      track.dispatchEvent(new Event("canplay"));
      assert.equal(starts, 1);
      assert.equal(track.plays, 0, "the picture still owns the playback clock");
      await act(async () => root.render(null));
      await act(async () => root.render(<Watch />));
      const missing = made.at(-1)! as FakeAudioElement;
      missing.dispatchEvent(new Event("error"));
      assert.equal(errors, 1);
      assert.equal(starts, 1);
    } finally { await act(async () => root.unmount()); }
  });

  it("requires the selected master to play throughout the muted video interval (#3828)", async () => {
    const plan = bedPlan();
    const voice = { ...plan.audio[0]!, role: "dialogue" as const, clipId: "cl_voice", path: "line.wav" };
    plan.audio.push(voice);
    const hash = "sha256:" + "a".repeat(64), master = "a".repeat(64) + ".wav";
    const record: AnimaticApproval = { requestId: ulid(), productionId: "film", sceneId: "sc_one", sceneVersion: 1,
      revision: 1, format: 1, approvedAt: new Date().toISOString(), digest: hash,
      snapshot: JSON.stringify({ plan, cues: { cl_voice: { sourceId: "reading" } } }),
      media: plan.audio.map(item => ({ file: master, hash, path: item.path })) };
    const passage: Passage = { interval: { approvalId: record.requestId, approvalDigest: hash, sourceId: "tk_" + ulid(),
      takeId: "tk_" + ulid(), clipId: "cl_slot", sourceHash: hash, masterHash: hash, performanceId: "reading",
      sourceIn: 12, sourceEnd: 36, sceneStart: 72 }, masterPath: master, label: "Reading", shotId: "sh_one", latest: undefined,
      picture: { start: 0, end: 48 }, master: { first: undefined, last: undefined } };
    const sound = approvedReturnSound(record, 24, passage.interval)!;
    assert.equal(watchSync(passage, { ...sound, returnPath: "return.mp4" }), null,
      "an audition cannot count as watching the return against the master");
    const video = { current: Object.assign(dom.document.createElement("video"), {
      muted: true, currentTime: .5, played: { length: 1, start: () => .5, end: () => 1.5 },
    }) as unknown as HTMLVideoElement };
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    let watch = watchSync(passage, sound)!;
    try {
      await act(async () => root.render(<ReturnApprovedSound sound={sound} video={video} slug="test" running
        onMediaError={() => assert.fail()} onVoicePlaying={(...args) => watch.sample(...args)} />));
      await act(async () => runFrame(0));
      const tick = (i: number, drift = 0) => {
        video.current.currentTime = .5 + i / 24;
        made[0]!.currentTime = 3 + i / 24;
        made[1]!.currentTime = 3 + i / 24 + drift;
        runFrame(1000 * i / 24);
      };
      let start = 3;
      for (const audio of made) Object.assign(audio, { readyState: 4, played: { length: 1, start: () => start, end: () => 4 } });
      for (let i = 1; i < 24; i++) tick(i, i > 6 && i < 15 ? .25 : 0);
      assert.equal(watch.complete(video.current), null, "only the music stayed in step");
      watch = watchSync(passage, sound)!;
      for (let i = 1; i < 24; i++) tick(i);
      assert.ok(watch.complete(video.current));
      // The file ended. The mixer can tick again before the video frame
      // callback checks the master's played ranges. Unloading clears them.
      made[1]!.pause();
      tick(26);
      assert.ok(made[1]!.src, "keep the master until the final picture is checked");
      assert.ok(watch.complete(video.current));
      video.current.muted = false;
      assert.equal(watch.complete(video.current), null);
      video.current.muted = true;
      start = 3.25;
      assert.equal(watch.complete(video.current), null, "the beginning was skipped");
    } finally { await act(async () => root.unmount()); }
    assert.ok(made.every(audio => audio.src === "" && audio.paused));
  });

  it("warms approaching voices on the frame clock and seeks straight to a faded dialogue/ducked ambience overlap", async () => {
    const plan = bedPlan(), bed = plan.audio[0]!;
    plan.mix.speechFirst = true;
    plan.speech = [{ startSec: 300, endSec: 302 }];
    plan.audio = [bed, { ...bed, clipId: "cl_later", path: "later.wav", role: "dialogue", startSec: 300, endSec: 302, sourceInSec: 2, fadeIn: { startSec: 300, durationSec: 1 } },
      { ...bed, clipId: "cl_air", path: "air.wav", role: "ambience", startSec: 300, endSec: 305 }];
    const root = createRoot(dom.document.createElement("div") as unknown as HTMLElement);
    await act(async () => root.render(<Harness plan={plan} playing at={0} />));
    try {
      assert.equal(made.length, 1);
      timeRef.current = 298.1;
      await act(async () => runFrame(20));
      assert.deepEqual(made.map(audio => audio.src), ["", urlFor("later.wav"), urlFor("air.wav")]);
      assert.ok(made[1]!.paused && made[2]!.paused);
      timeRef.current = 300.5;
      await act(async () => runFrame(40));
      assert.ok(!made[1]!.paused && !made[2]!.paused);
      assert.equal(made[1]!.currentTime, 2.5);
      assert.equal(gains[1]!.value, audioLevelAt(plan, plan.audio[1]!, 300.5));
      assert.equal(gains[2]!.value, audioLevelAt(plan, plan.audio[2]!, 300.5));
      timeRef.current = 0.5;
      await act(async () => runFrame(60));
      assert.deepEqual(made.slice(1).map(audio => audio.src), ["", "", urlFor(bed.path)]);
      assert.equal(made.at(-1)!.currentTime, 0.5);
    } finally { await act(async () => root.unmount()); }
    assert.ok(made.every(audio => audio.src === "" && audio.paused));
  });

  /**
   * The monitor plays a fade (SPEC-038 R-37, R-38, R-42): the level it asks its gain node for is
   * the plan's own function of the moment, the same two straight lines the export's graph draws,
   * on top of the clip's gain.
   */
  it("plays a fading clip at the plan's level: its gain times how far through the fade it is", async () => {
    const container = dom.document.createElement("div"), root = createRoot(container as unknown as HTMLElement);
    const plan = bedPlan(), gain = Math.pow(10, -6 / 20);
    plan.audio[0] = { ...plan.audio[0]!, gainDb: -6, fadeIn: { startSec: 0, durationSec: 2 }, fadeOut: { startSec: 9, durationSec: 3 } };
    const levelAt = async (at: number, ms: number) => {
      await act(async () => root.render(<Harness plan={plan} playing at={at} />));
      await act(async () => runFrame(ms));
      return gains[0]!.value;
    };
    const near = (actual: number, expected: number, message: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} is not ${expected}`);
    try {
      near(await levelAt(0.5, 0), gain * 0.25, "a quarter of the way up the fade in");
      near(await levelAt(1, 16), gain * 0.5, "halfway up");
      near(await levelAt(5, 32), gain, "its own gain between the fades");
      near(await levelAt(10.5, 48), gain * 0.5, "halfway down the fade out");
      near(await levelAt(11.97, 64), gain * 0.01, "almost silent at its last frames");
      assert.equal(gains.length, 1, "one voice throughout");
    } finally { await act(async () => root.unmount()); }
  });

  it("re-seeks a short loop exactly without creating a second soundtrack", async () => {
    const container = dom.document.createElement("div"), root = createRoot(container as unknown as HTMLElement);
    const plan = bedPlan(), discontinuityRef = { current: 0 };
    plan.totalSec = .2; plan.range.endSec = .2;
    plan.audio[0]!.endSec = .2;
    plan.audio.push({ clipId: "cl_tail", path: "artifacts/tail.wav", startSec: .1, endSec: .2, gainDb: 0, role: "music", sourceInSec: 0 });
    try {
      await act(async () => root.render(<Harness plan={plan} playing at={.18} discontinuityRef={discontinuityRef} />));
      await act(async () => runFrame(180));
      const bed = made[0]!, tail = made[1]!, plays = bed.plays;
      assert.equal(bed.currentTime, .18); assert.equal(tail.paused, false);
      discontinuityRef.current++;
      await act(async () => root.render(<Harness plan={plan} playing at={.02} discontinuityRef={discontinuityRef} />));
      await act(async () => runFrame(220));
      assert.equal(bed.currentTime, .02, "a 160ms wrap bypasses the 500ms drift tolerance");
      assert.equal(made.length, 2); assert.equal(contexts.length, 1); assert.equal(bed.plays, plays, "the same canonical voice continues");
      assert.equal(tail.paused, true, "a voice outside the new loop frame cannot linger through its release ramp");
      bed.currentTime = .2; bed.paused = true; discontinuityRef.current++;
      await act(async () => root.render(<Harness plan={plan} playing at={.01} discontinuityRef={discontinuityRef} />));
      await act(async () => runFrame(240));
      assert.equal(bed.currentTime, .01); assert.equal(bed.paused, false);
      assert.equal(bed.plays, plays + 1, "a short source that naturally ended resumes immediately");
      assert.equal(contexts.length, 1); assert.equal(made.length, 2);
    } finally { await act(async () => root.unmount()); }
  });

  it("plays a looped file round again, and never seeks across the turn at its end", async () => {
    const container = dom.document.createElement("div"), root = createRoot(container as unknown as HTMLElement);
    // A four-second room drawn for twelve, from a second in (SPEC-038 R-105).
    const plan = bedPlan();
    plan.audio[0] = { ...plan.audio[0]!, role: "ambience", sourceInSec: 1, loopSec: 4 };
    try {
      await act(async () => root.render(<Harness plan={plan} playing at={9.5} />));
      await act(async () => runFrame(100));
      const bed = made[0]!;
      assert.equal(bed.loop, true, "the element comes round on its own at its file's end");
      assert.equal(bed.currentTime, 2.5, "9.5 s into the window is 10.5 s of a four-second file: 2.5 s into its third pass");
      // The element turned at its file's end a moment before the transport did: a tenth apart, not a pass.
      bed.currentTime = 0.05;
      await act(async () => root.render(<Harness plan={plan} playing at={10.95} />));
      await act(async () => runFrame(200));
      assert.equal(bed.currentTime, 0.05, "the shorter way round is inside the drift tolerance");
      await act(async () => root.render(<Harness plan={{ ...plan, audio: [(({ loopSec: _loop, ...once }) => once)(plan.audio[0]!)] }} playing at={2} />));
      await act(async () => runFrame(300));
      assert.equal(bed.loop, false, "the same element plays once when the loop is taken off");
    } finally { await act(async () => root.unmount()); }
  });

  it("re-seeks a retained element to the window it was moved to", async () => {
    const container = dom.document.createElement("div");
    let root: Root;
    await act(async () => {
      root = createRoot(container as unknown as HTMLElement);
      root.render(<Harness plan={bedPlan()} playing at={4} />);
    });
    await act(async () => {
      runFrame(0);
    });
    const bed = made[0]!;
    assert.equal(bed.currentTime, 4, "four seconds into the film is four seconds into the file");

    /*
     * A third of a second later on the lane, which is smaller than the loop's half-second drift
     * tolerance — the size of edit that would silently leave the monitor playing the wrong part
     * of the file if keeping the element also meant keeping its old mapping.
     */
    const moved = bedPlan();
    moved.audio[0]!.startSec = 0.3;
    moved.audio[0]!.endSec = 12.3;
    await act(async () => {
      root!.render(<Harness plan={moved} playing at={4} />);
    });
    await act(async () => {
      runFrame(0);
    });

    assert.equal(made.length, 1, "the element was kept");
    assert.equal(bed.currentTime, 3.7, `the element still reads ${bed.currentTime}s for a window that now starts at 0.3s`);
  });

  it("asks again after a refused play rather than leaving the clip silent", async () => {
    const container = dom.document.createElement("div");
    let root: Root;
    await act(async () => {
      root = createRoot(container as unknown as HTMLElement);
      root.render(<Harness plan={bedPlan()} playing at={1} />);
    });
    const bed = () => made[0]!;
    // The first request is refused, as a transient autoplay interruption refuses it.
    await act(async () => {
      made[0]!.refuse = true;
      runFrame(0);
    });
    assert.equal(bed().plays, 1);
    assert.equal(bed().paused, true, "the element never started");

    // The interruption passes. Nothing about the plan changed, so nothing else will retry.
    bed().refuse = false;
    await act(async () => {
      runFrame(600);
    });
    assert.equal(bed().plays, 2, "the loop asked again");
    assert.equal(bed().paused, false, "and the clip is playing");
  });

  /**
   * A refused context is asked again as well.
   *
   * Every element can be playing perfectly while the graph they feed produces nothing, so
   * retrying `play()` alone recovers nothing — the elements are not what is stopped. The clock
   * this is paced by matters as much: `AudioContext.currentTime` stands still while the context
   * is suspended, so a retry measured against it would never come due in the one case it is for.
   */
  it("asks a suspended context to resume again, on a clock that runs while it is suspended", async () => {
    const container = dom.document.createElement("div");
    let root: Root;
    await act(async () => {
      root = createRoot(container as unknown as HTMLElement);
      root.render(<Harness plan={bedPlan()} playing at={1} />);
    });
    // The page has not been gestured at: the first resume is refused and the context stays put.
    context().refuseResume = true;
    context().state = "suspended";
    await act(async () => {
      runFrame(0);
    });
    const refusedAt = context().resumes;

    // The context's own clock has not moved, because a suspended context's clock does not.
    assert.equal(context().currentTime, 0);
    await act(async () => {
      runFrame(600);
    });
    assert.ok(context().resumes > refusedAt, "the loop asked the context again");

    // The gesture lands; the next retry takes.
    context().refuseResume = false;
    await act(async () => {
      runFrame(1200);
    });
    assert.equal(context().state, "running", "the context recovered without the transport being toggled");
  });

  it("keeps the same element when the clip it plays is moved along the lane", async () => {
    const container = dom.document.createElement("div");
    let root: Root;
    await act(async () => {
      root = createRoot(container as unknown as HTMLElement);
      root.render(<Harness plan={bedPlan()} playing at={1} />);
    });
    await act(async () => {
      runFrame(0);
    });
    assert.equal(made.length, 1);

    // The bed nudged half a second later: the same file, in a new place.
    const moved = bedPlan();
    moved.audio[0]!.startSec = 0.5;
    moved.audio[0]!.endSec = 12.5;
    await act(async () => {
      root!.render(<Harness plan={moved} playing at={1} />);
    });
    await act(async () => {
      runFrame(0);
    });

    assert.equal(made.length, 1, `the move fetched the file again (${made.length} elements for one clip)`);
    assert.equal(made[0]!.pauses, 0, "and it did not stop to do it");
  });

  it("does not stop the sound when the plan is rebuilt with the same content", async () => {
    const container = dom.document.createElement("div");
    let root: Root;
    await act(async () => {
      root = createRoot(container as unknown as HTMLElement);
      root.render(<Harness plan={bedPlan()} playing at={1} />);
    });
    await act(async () => {
      runFrame(0);
    });
    const bed = made[0];
    assert.ok(bed, "one voice for the one placed file");
    assert.equal(bed.plays, 1, "it started once");

    // What the screen does four times a second while the film runs: same plan, new object.
    for (const at of [1.25, 1.5, 1.75, 2]) {
      await act(async () => {
        root!.render(<Harness plan={bedPlan()} playing at={at} />);
      });
      await act(async () => {
        runFrame(0);
      });
    }

    assert.equal(bed.pauses, 0, `the bed was paused ${bed.pauses} times while playing straight through`);
    assert.equal(bed.plays, 1, `the bed was restarted ${bed.plays} times for one continuous play`);
  });
});
