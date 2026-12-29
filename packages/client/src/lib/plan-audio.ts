import { useEffect, useRef, type MutableRefObject } from "react";
import { audioLevelAt, loopSourceSec, type RenderAudioItem, type RenderPlan } from "@arke-studio/contracts";

/**
 * The browser executor's sound (SPEC-038 R-13..R-19, R-37..R-42, D1; issue 681).
 *
 * Each active or imminent audio item has an element and gain node feeding one shared limiter.
 * Every animation frame asks the plan what each sound plays at — its own gain after any ducking,
 * times how far through a fade it is — so the monitor mix is the same arithmetic the FFmpeg
 * builder spells into its volume expressions. Nothing here decides a mix; the plan already did.
 *
 * Absent in tests and in any window without Web Audio: the hook does nothing rather than throw.
 */

interface Voice {
  element: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  item: RenderAudioItem;
  started: boolean;
  /** The gain last asked for, so a frame that changes nothing schedules nothing. */
  gainAt: number;
  /** When this voice left its window, for the release below; null while it is inside one. */
  releasedAt: number | null;
  /** When `play()` was last asked for, in frame-clock milliseconds; see {@link PLAY_RETRY_MS}. */
  playedAt: number;
}

/** How far into an item's source the transport is, for a moment inside its window: round its file again, for a loop (SPEC-038 R-105). */
export function itemSourceSec(item: Pick<RenderAudioItem, "startSec" | "sourceInSec" | "loopSec">, sec: number): number {
  const into = item.sourceInSec + Math.max(0, sec - item.startSec);
  return item.loopSec === undefined ? into : loopSourceSec(into, item.loopSec);
}

/**
 * How far an element is from where it should be. Round a loop the distance is the shorter way:
 * an element a twentieth of a second from its file's end, asked for a twentieth past the top, is
 * a tenth away and not a whole pass, and seeking it there would be a gap at every turn.
 */
export function itemSourceDistance(item: Pick<RenderAudioItem, "loopSec">, current: number, target: number): number {
  const apart = Math.abs(current - target);
  return item.loopSec === undefined ? apart : Math.min(apart, Math.abs(item.loopSec - apart));
}

const ACTIVATION_TOLERANCE_SEC = 0.12;
const DRIFT_SEC = 0.5;

/*
 * The monitor's anti-click ramp.
 *
 * Assigning `gain.value` steps the signal: a clip entering its window went from silence to full
 * level between one sample and the next, which is a click at every edge, and the ducking envelope
 * moving in sixty steps a second zippers on top of it. Eight milliseconds is under the threshold
 * of an audible level change and over the one that makes the discontinuity audible, so the
 * monitor smooths what the plan decides without deciding anything itself — the FFmpeg expression
 * is untouched and the two still agree on every level they state.
 */
const RAMP_SEC = 0.008;
/** Five time constants: near enough to silence that pausing the element there is inaudible. */
const RELEASE_SEC = RAMP_SEC * 5;
const LOOK_AHEAD_SEC = 2;

function releaseVoice(voice: Voice) {
  voice.element.pause();
  voice.source.disconnect();
  voice.gain.disconnect();
  voice.element.removeAttribute("src");
  voice.element.load?.();
}

/**
 * A rejected `play()` — or a context autoplay left suspended — is asked again on this interval.
 *
 * Wall milliseconds, from the frame clock, and deliberately not `AudioContext.currentTime`: that
 * clock does not advance while the context is suspended, which is precisely the state a blocked
 * autoplay leaves it in. A retry paced by it would never come due in the one case it exists for.
 * `playback-engine.ts` uses the same 500ms on the video path.
 */
const PLAY_RETRY_MS = 500;

/** Film seconds to source seconds for an item: the mapping a retained voice is playing under. */
function sourceOffset(item: Pick<RenderAudioItem, "startSec" | "sourceInSec">): number {
  return item.sourceInSec - item.startSec;
}

export function usePlanAudio(opts: {
  plan: RenderPlan | null;
  playing: boolean;
  timeRef: MutableRefObject<number>;
  discontinuityRef?: MutableRefObject<number>;
  urlFor: (path: string) => string | null;
  onMediaError?: () => void;
  /** Hold the picture until this exact voice can play at its in-point. */
  prepareVoice?: RenderAudioItem | undefined;
  onPrepared?: (() => void) | undefined;
  /** A reviewer can check the actual voice against the picture clock. */
  onVoicePlaying?: ((item: RenderAudioItem, at: number, element: HTMLAudioElement) => void) | undefined;
}): void {
  const { plan, playing, timeRef, urlFor, discontinuityRef } = opts;
  const mediaError = useRef(opts.onMediaError);
  mediaError.current = opts.onMediaError;
  const voicePlaying = useRef(opts.onVoicePlaying);
  voicePlaying.current = opts.onVoicePlaying;
  const context = useRef<AudioContext | null>(null);
  const limiter = useRef<DynamicsCompressorNode | null>(null);
  const voices = useRef<Map<string, Voice>>(new Map());
  const reconcileRef = useRef<((at: number) => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.AudioContext !== "function") return;
    const graph = voices.current;
    const ctx = new window.AudioContext();
    context.current = ctx;
    // A brick-wall stand-in for FFmpeg's alimiter: hard knee, high ratio, fast attack.
    const guard = ctx.createDynamicsCompressor();
    guard.threshold.value = plan?.mix.limiterCeilingDb ?? -1;
    guard.knee.value = 0;
    guard.ratio.value = 20;
    guard.attack.value = 0.001;
    guard.release.value = 0.05;
    guard.connect(ctx.destination);
    limiter.current = guard;
    return () => {
      for (const voice of graph.values()) releaseVoice(voice);
      graph.clear();
      limiter.current = null;
      context.current = null;
      void ctx.close().catch(() => {});
    };
  }, []);

  // Preload upcoming sounds and retain the fade-out tail. Only a window boundary or edit rebuilds the working set.
  useEffect(() => {
    const ctx = context.current;
    const guard = limiter.current;
    const graph = voices.current;
    if (ctx === null || guard === null) return;
    guard.threshold.value = plan?.mix.limiterCeilingDb ?? -1;
    /*
     * Keyed by what the element is, not by where the clip sits.
     *
     * `startSec` used to be part of this, so nudging a bed half a second along the lane made a
     * key nothing matched: the voice was torn down and a fresh `<audio>` refetched the same file
     * from the coordinator, which is a hole in the monitor for as long as the load takes. Where
     * a clip is, is the window the tick already reads off `item` every frame — updated in place
     * below — and the only change the element itself cannot absorb is a change of file.
     */
    let from = Infinity, to = -Infinity;
    const reconcile = (at: number) => {
      if (at >= from && at < to) return;
      from = -Infinity; to = Infinity;
      const wanted = new Map<string, RenderAudioItem>();
      for (const [index, item] of (plan?.audio ?? []).entries()) {
        const enter = item.startSec - LOOK_AHEAD_SEC, leave = item.endSec + RELEASE_SEC;
        if (at < enter) to = Math.min(to, enter);
        else if (at >= leave) from = Math.max(from, leave);
        else {
          from = Math.max(from, enter); to = Math.min(to, leave);
          wanted.set(`${item.clipId ?? index}:${item.path}`, item);
        }
      }
      for (const [key, voice] of graph) {
        if (wanted.has(key)) continue;
        // A late animation frame can cross the entire release tail. Let the mixer finish
        // its anti-click ramp before freeing a voice that has just ended.
        if (!voice.element.paused && at >= voice.item.endSec && at < voice.item.endSec + LOOK_AHEAD_SEC) {
          to = -Infinity;
          continue;
        }
        releaseVoice(voice);
        graph.delete(key);
      }
      for (const [key, item] of wanted) {
        const existing = graph.get(key);
        if (existing !== undefined) {
          /*
           * A retained voice whose window moved is re-seeked, not left to drift.
           *
           * Keeping the element across a move is what stops the file being refetched, but the
           * element is still playing the old mapping from film seconds to source seconds, and the
           * loop only corrects past half a second. An edit smaller than that — which is most of
           * them — would leave the monitor quietly playing the wrong part of the file until
           * playback stopped. Asking for the activation seek again costs one seek and no reload.
           */
          if (sourceOffset(existing.item) !== sourceOffset(item)) existing.started = false;
          existing.element.loop = item.loopSec !== undefined;
          existing.item = item;
          continue;
        }
        const url = urlFor(item.path);
        if (url === null) continue;
        const element = new Audio(url);
        element.preload = "auto";
        element.crossOrigin = "anonymous";
        // A loop's element comes round on its own at its file's end, as the export's input does.
        element.loop = item.loopSec !== undefined;
        const source = ctx.createMediaElementSource(element);
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(guard);
        graph.set(key, { element, source, gain, item, started: false, gainAt: 0, releasedAt: null, playedAt: 0 });
      }
    };
    reconcileRef.current = reconcile;
    reconcile(timeRef.current);
    return () => { reconcileRef.current = null; };
  }, [plan, urlFor, timeRef]);

  const { prepareVoice, onPrepared } = opts;
  useEffect(() => {
    if (!prepareVoice || !onPrepared) return;
    const voice = [...voices.current.values()].find(entry => entry.item === prepareVoice);
    if (!voice) { mediaError.current?.(); return; }
    const { element } = voice;
    let done = false;
    const fail = () => {
      if (done) return;
      done = true;
      mediaError.current?.();
    };
    const check = () => {
      if (done || element.seeking || !element.readyState) return;
      if (Math.abs(element.currentTime - prepareVoice.sourceInSec) > .001) {
        element.currentTime = prepareVoice.sourceInSec;
        return;
      }
      if (element.readyState < 3) return;
      done = true;
      onPrepared();
    };
    const timer = setTimeout(fail, 15000);
    element.addEventListener("error", fail);
    element.addEventListener("loadedmetadata", check);
    element.addEventListener("canplay", check);
    element.addEventListener("seeked", check);
    if (element.error) fail();
    else check();
    return () => {
      done = true;
      clearTimeout(timer);
      element.removeEventListener("error", fail);
      element.removeEventListener("loadedmetadata", check);
      element.removeEventListener("canplay", check);
      element.removeEventListener("seeked", check);
    };
  }, [prepareVoice, onPrepared]);

  // A scrub while paused warms the destination before Play; the cached range makes ordinary renders cheap.
  useEffect(() => { reconcileRef.current?.(timeRef.current); });

  /*
   * The loop reads the plan through a ref, and restarts only when the transport does.
   *
   * The Cut screen rebuilds its render plan on every render and the transport reports four times
   * a second, so the hook was handed a structurally identical plan under a fresh identity four
   * times a second for the whole length of a film. This effect depended on that identity, and its
   * cleanup pauses every element — so one dragged-in bed was four pause/play cycles per second of
   * playback. That is what "choppy" was: not decoding, not the network, the monitor stopping and
   * starting itself. Nothing about the sound changed across those rebuilds, so nothing here needs
   * to hear about them; the tick reads whatever plan is current when it runs.
   */
  const planRef = useRef(plan);
  planRef.current = plan;

  // The frame loop: each voice plays inside its window at the plan's gain and is silent outside it.
  useEffect(() => {
    const ctx = context.current;
    const graph = voices.current;
    if (ctx === null) return;
    if (!playing) {
      // A person pressing stop expects it now, so this one does not ride the release below.
      for (const voice of graph.values()) {
        if (!voice.element.paused) voice.element.pause();
        voice.started = false;
        voice.releasedAt = null;
        silence(voice, ctx.currentTime);
      }
      return;
    }
    void ctx.resume().catch(() => {});
    let frame = 0;
    let resumedAt = 0;
    let observedDiscontinuity: number | undefined;
    let live = true;
    const sample = (voice: Voice, at: number, fps: number, drift: number) => {
      const { element, item } = voice;
      // Allow one picture frame and a display tick between the two clocks.
      if (voicePlaying.current && ctx.state === "running" && !element.paused && !element.muted &&
        !element.error && !element.seeking && element.readyState >= 2 && drift <= 1 / fps + 1 / 60 && voice.gainAt > 0) {
        voicePlaying.current(item, at, element);
      }
    };
    const start = (voice: Voice, nowMs: number) => {
      const { item, element } = voice;
      const epoch = discontinuityRef?.current;
      voice.playedAt = nowMs;
      // A one-frame cue can end before the next display tick. The promise
      // resolves when playback starts. Never credit an old seek or attempt.
      void element.play().then(() => {
        const plan = planRef.current, at = timeRef.current;
        if (!live || !plan || !voicePlaying.current || !voice.started || voice.item !== item ||
          voice.playedAt !== nowMs || discontinuityRef?.current !== epoch || at < item.startSec || at >= item.endSec) return;
        sample(voice, at, plan.frameRate, itemSourceDistance(item, element.currentTime, itemSourceSec(item, at)));
      }, () => {});
    };
    const tick = (nowMs: number) => {
      const plan = planRef.current;
      const at = timeRef.current;
      reconcileRef.current?.(at);
      const discontinuity = discontinuityRef?.current;
      const forceSeek = discontinuity !== undefined && discontinuity !== observedDiscontinuity;
      observedDiscontinuity = discontinuity;
      /*
       * A context autoplay left suspended is asked again too.
       *
       * `resume()` above is one request, and it is refused when the page has not been gestured at
       * yet. Every element can then be playing perfectly while the graph they feed produces
       * nothing, and retrying `play()` alone would never recover it — the elements are not the
       * thing that is stopped.
       */
      if (ctx.state === "suspended" && nowMs - resumedAt > PLAY_RETRY_MS) {
        resumedAt = nowMs;
        void ctx.resume().catch(() => {});
      }
      for (const voice of graph.values()) {
        const { item, element } = voice;
        if (element.error && mediaError.current) {
          mediaError.current();
          return;
        }
        const inside = plan !== null && at >= item.startSec && at < item.endSec;
        if (!inside) {
          if (forceSeek) {
            element.pause(); voice.started = false; voice.releasedAt = null; silence(voice, ctx.currentTime);
            continue;
          }
          /*
           * Fade, then pause. Stopping an element mid-waveform is a click of its own, so the
           * gain leaves first and the element stops once the ramp has taken it to silence.
           */
          if (voice.releasedAt === null) voice.releasedAt = ctx.currentTime;
          rampGain(voice, 0, ctx.currentTime);
          if (!element.paused && ctx.currentTime - voice.releasedAt >= RELEASE_SEC) {
            element.pause();
            voice.started = false;
          }
          continue;
        }
        voice.releasedAt = null;
        rampGain(voice, audioLevelAt(plan, item, at), ctx.currentTime);
        const target = itemSourceSec(item, at);
        if (!voice.started) {
          if (forceSeek || itemSourceDistance(item, element.currentTime, target) > ACTIVATION_TOLERANCE_SEC) element.currentTime = target;
          voice.started = true;
          start(voice, nowMs);
          continue;
        }
        const drift = itemSourceDistance(item, element.currentTime, target);
        if (forceSeek || drift > DRIFT_SEC) element.currentTime = target;
        else sample(voice, at, plan.frameRate, drift);
        /*
         * A rejected `play()` is asked again.
         *
         * `started` says the voice has been told to play, not that it is playing: the promise can
         * reject on a transient media or autoplay interruption, and the element stays paused. The
         * churn this loop used to suffer retried it by accident every quarter second; now that the
         * loop survives a render, a single rejection would leave that clip silent for the rest of
         * the session. The video path has always retried on an interval, and this is that.
         */
        if (element.paused && (forceSeek || nowMs - voice.playedAt > PLAY_RETRY_MS)) {
          start(voice, nowMs);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      const now = context.current?.currentTime ?? 0;
      for (const voice of graph.values()) {
        if (!voice.element.paused) voice.element.pause();
        voice.started = false;
        voice.releasedAt = null;
        silence(voice, now);
      }
    };
  }, [playing, timeRef, discontinuityRef]);
}

/**
 * Ask a voice for a level, over {@link RAMP_SEC} rather than between two samples.
 *
 * A frame that changes nothing schedules nothing: the envelope moves every frame while ducking
 * and not at all the rest of the time, and sixty redundant automation events a second is a cost
 * with no sound to show for it.
 */
function rampGain(voice: Voice, target: number, nowSec: number): void {
  if (Math.abs(voice.gainAt - target) < 1e-4) return;
  voice.gainAt = target;
  // `setTargetAtTime` and not `value`: once a param is automated an assignment to `value` is
  // ignored, so the two cannot be mixed and the ramp is the only way the level is ever set.
  voice.gain.gain.setTargetAtTime(target, nowSec, RAMP_SEC);
}

/** Down to nothing at once, for a stop that has already happened. */
function silence(voice: Voice, nowSec: number): void {
  voice.gainAt = 0;
  voice.gain.gain.cancelScheduledValues(nowSec);
  voice.gain.gain.setValueAtTime(0, nowSec);
}
