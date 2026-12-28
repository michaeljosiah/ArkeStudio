import { useCallback, useMemo, useRef, type RefObject } from "react";
import { retainedMediaPath, windowPlan, type AnimaticApproval, type RenderPlan, type returnSoundRange } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { usePlanAudio } from "../lib/plan-audio.js";

export function approvedReturnSound(record: AnimaticApproval | undefined, fps: number, range: ReturnType<typeof returnSoundRange>) {
  if (!record || !range) return null;
  try {
    const { plan } = JSON.parse(record.snapshot) as { plan: RenderPlan };
    const { sourceIn, sourceEnd, sceneStart } = range;
    const sceneEnd = sceneStart + sourceEnd - sourceIn;
    if (plan.frameRate !== fps || sceneEnd > Math.round(plan.totalSec * fps)) return null;
    const mix = windowPlan(plan, sceneStart / fps, sceneEnd / fps, { kind: "range", startFrame: sceneStart, endFrame: sceneEnd });
    if (!mix.audio.length || mix.audio.some(item => !retainedMediaPath(record, item.path))) return null;
    return { record, mix, sourceIn, sourceEnd };
  } catch { return null; }
}

export type ApprovedSound = NonNullable<ReturnType<typeof approvedReturnSound>>;

/** The source video is the only clock. The mix starts at the approved
 * slot, even when the director previews a different source in-point. */
export function ReturnApprovedSound({ sound, video, slug, running, onMediaError, onVoicePlaying, prepareVoice, onPrepared }: {
  sound: ApprovedSound; video: RefObject<HTMLVideoElement | null>; slug: string; running: boolean;
  onMediaError: () => void;
  onVoicePlaying?: Parameters<typeof usePlanAudio>[0]["onVoicePlaying"];
  prepareVoice?: Parameters<typeof usePlanAudio>[0]["prepareVoice"];
  onPrepared?: () => void;
}) {
  const { mix, record, sourceIn } = sound;
  const timeRef = useMemo(() => ({
    get current() { return Math.max(0, (video.current?.currentTime ?? 0) - sourceIn / mix.frameRate); },
  }), [video, sourceIn, mix.frameRate]);
  const discontinuityRef = useRef(0);
  const urlFor = useCallback((path: string) => {
    const retained = retainedMediaPath(record, path);
    return retained ? mediaUrl(slug, retained) : null;
  }, [record, slug]);
  usePlanAudio({ plan: mix, playing: running, timeRef, discontinuityRef, urlFor, onMediaError, onVoicePlaying,
    prepareVoice, onPrepared });
  return null;
}
