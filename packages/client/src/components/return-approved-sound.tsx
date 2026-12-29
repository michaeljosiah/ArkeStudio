import { useCallback, useMemo, useRef, type RefObject } from "react";
import { retainedMediaPath, type ApprovedSound } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { usePlanAudio } from "../lib/plan-audio.js";

/** The source video is the only clock. The mix starts at the approved
 * slot, even when the director previews a different source in-point. */
export function ReturnApprovedSound({ sound, video, slug, running, onMediaError, onVoicePlaying, prepareVoice, onPrepared }: {
  sound: ApprovedSound; video: RefObject<HTMLVideoElement | null>; slug: string; running: boolean;
  onMediaError: () => void;
  onVoicePlaying?: Parameters<typeof usePlanAudio>[0]["onVoicePlaying"];
  prepareVoice?: Parameters<typeof usePlanAudio>[0]["prepareVoice"];
  onPrepared?: () => void;
}) {
  const { mix, record, sourceIn, returnPath } = sound;
  const timeRef = useMemo(() => ({
    get current() { return Math.max(0, (video.current?.currentTime ?? 0) - sourceIn / mix.frameRate); },
  }), [video, sourceIn, mix.frameRate]);
  const discontinuityRef = useRef(0);
  const urlFor = useCallback((path: string) => {
    if (returnPath && path === returnPath) return mediaUrl(slug, path);
    const retained = retainedMediaPath(record, path);
    return retained ? mediaUrl(slug, retained) : null;
  }, [record, slug, returnPath]);
  usePlanAudio({ plan: mix, playing: running, timeRef, discontinuityRef, urlFor, onMediaError, onVoicePlaying,
    prepareVoice, onPrepared });
  return null;
}
