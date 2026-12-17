import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { usePlanAudio } from "../../packages/client/src/lib/plan-audio.js";
import type { RenderPlan } from "../../packages/contracts/src/render-plan.js";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const urlFor = (path: string) => location.origin + "/media/" + path;
const plan = { audio: [], mix: { speechFirst: true, duckingDb: -10, releaseMs: 200, lookAheadMs: 100, limiterCeilingDb: -1 }, speech: [] } as unknown as RenderPlan;
for (let i = 0; i < 120; i++) {
  const startSec = i * 5, endSec = startSec + 2;
  plan.audio.push({ clipId: "cl_" + i, path: (i % 2 ? 880 : 440) + "-" + i + ".wav", startSec, endSec, sourceInSec: 0, gainDb: 0, role: "dialogue", fadeIn: { startSec, durationSec: 0.4 } });
  plan.speech.push({ startSec, endSec });
  if (i % 3 === 0) plan.audio.push({ clipId: "bed_" + i, path: "110-" + i + ".wav", startSec, endSec: startSec + 4, sourceInSec: 0, gainDb: -12, role: "ambience" });
}

async function profile(mode: string) {
  const elements: Array<WeakRef<HTMLAudioElement>> = [], previousDecoded = new WeakMap<HTMLAudioElement, number>();
  const NativeAudio = window.Audio;
  window.Audio = function(url: string) { const element = new NativeAudio(url); elements.push(new WeakRef(element)); return element; } as typeof Audio;
  let ctx!: AudioContext, nodes = 0, maxNodes = 0, maxElements = 0, maxReady = 0, maxDecoding = 0, peakHeap = 0;
  let observe: ((samples: Float32Array) => void) | undefined;
  const NativeContext = window.AudioContext;
  const track = <T extends AudioNode>(node: T): T => {
    maxNodes = Math.max(maxNodes, ++nodes); const disconnect = node.disconnect.bind(node);
    let live = true; node.disconnect = (() => { if (live) { live = false; nodes--; } disconnect(); }) as typeof node.disconnect;
    return node;
  };
  window.AudioContext = class extends NativeContext {
    override createGain() { return track(super.createGain()); }
    override createMediaElementSource(el: HTMLMediaElement) { return track(super.createMediaElementSource(el)); }
    override createDynamicsCompressor() {
      const limiter = track(super.createDynamicsCompressor());
      ctx = limiter.context as AudioContext;
      const tap = this.createScriptProcessor(512, 1, 1);
      limiter.connect(tap); tap.connect(this.destination); // The diagnostic branch writes silence; the original connection still feeds the actual mix.
      tap.onaudioprocess = event => observe?.(event.inputBuffer.getChannelData(0));
      return limiter;
    }
  };
  const sample = () => {
    let attached = 0, ready = 0, decoding = 0;
    for (const ref of elements) {
      const el = ref.deref();
      if (!el?.hasAttribute("src")) continue;
      attached++; if (el.readyState >= 2) ready++;
      const bytes = (el as HTMLAudioElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount;
      if (bytes > (previousDecoded.get(el) ?? 0)) decoding++;
      previousDecoded.set(el, bytes);
    }
    maxElements = Math.max(maxElements, attached); maxReady = Math.max(maxReady, ready); maxDecoding = Math.max(maxDecoding, decoding);
    peakHeap = Math.max(peakHeap, (performance as Performance & { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize);
    return attached;
  };
  const clock = { current: 0.25 }, epoch = { current: 0 };
  function Harness({ playing, plan }: { playing: boolean; plan: RenderPlan }) { usePlanAudio({ plan, playing, timeRef: clock, urlFor, discontinuityRef: epoch }); return null; }
  const root = createRoot(document.querySelector("main")!);
  function render(playing: boolean) {
    flushSync(() => root.render(<Harness playing={playing} plan={plan}/>));
  }
  const audible = (hz: number, act: () => void) => new Promise<number>((resolve, reject) => {
    const started = performance.now(), timeout = setTimeout(() => { observe = undefined; reject(new Error("Timed out hearing " + hz + " Hz")); }, 6000);
    observe = samples => {
      let x = 0, y = 0;
      for (let n = 0; n < samples.length; n++) { const phase = 2 * Math.PI * hz * n / ctx.sampleRate; x += samples[n]! * Math.cos(phase); y += samples[n]! * Math.sin(phase); }
      if (Math.hypot(x, y) / samples.length < 0.018) return;
      clearTimeout(timeout); observe = undefined; resolve(performance.now() - started);
    };
    act();
  });
  const timer = setInterval(sample, 25);
  try {
    render(false); await sleep(1200); sample();
    const starts: number[] = [], seeks: number[] = [];
    let overlap: number[] = [];
    for (const target of [21, 42, 63, 84, 105]) {
      starts.push(await audible((Math.floor(clock.current / 5) % 2 ? 880 : 440), () => render(true)));
      await sleep(100);
      if (starts.length === 1) overlap = await new Promise<number[]>(resolve => {
        const block: number[] = [];
        observe = samples => {
          block.push(...samples);
          if (block.length < 8192) return;
          observe = undefined;
          resolve([440, 110].map(hz => {
            let x = 0, y = 0;
            for (let n = 0; n < block.length; n++) { const phase = 2 * Math.PI * hz * n / ctx.sampleRate; x += block[n]! * Math.cos(phase); y += block[n]! * Math.sin(phase); }
            return 2 * Math.hypot(x, y) / block.length;
          }));
        };
      });
      seeks.push(await audible(target % 2 ? 880 : 440, () => { clock.current = target * 5 + 0.25; epoch.current++; render(true); }));
      await sleep(100); render(false); await sleep(160);
    }
    root.unmount(); await sleep(160);
    const attachedAfterUnmount = sample();
    if (attachedAfterUnmount || ctx.state !== "closed") throw new Error("Monitor graph not released");
    return { mode, items: plan.audio.length, peakElements: maxElements, peakGraphNodes: maxNodes, peakReadyElements: maxReady,
      peakDecodedStreamsPer25ms: maxDecoding, peakJsHeapBytes: peakHeap, startsMs: starts, seeksMs: seeks,
      medianFirstAudibleMs: median(starts), medianSeekAudibleMs: median(seeks), framesAt24: { first: Math.ceil(median(starts) * 24 / 1000), seek: Math.ceil(median(seeks) * 24 / 1000) },
      fadedDialogueAndDuckedAmbienceAmplitude: overlap, attachedAfterUnmount, contextAfterUnmount: ctx.state };
  } finally { clearInterval(timer); }
}
Object.assign(window, { profile });
