import { z } from "zod";
import { TakeIdSchema, type BenchTake, type ProductionTimeline } from "@arke-studio/contracts";

// Seconds keep the same phrase if the Cut changes frame rate. The fit still limits
// the offset to what the recording can play at the current range and frame rate.
const AuditionSchema = z.object({
  picked: TakeIdSchema.nullable(),
  settings: z.record(TakeIdSchema, z.object({
    // Round down before multiplying back at 30 fps to stay within safe whole frames.
    offsetSec: z.number().finite().min(0).max(Math.floor(Number.MAX_SAFE_INTEGER / 30)),
    level: z.number().int().min(-36).max(0),
  })),
});
type Audition = z.infer<typeof AuditionSchema>;

export function auditionKey(worldId: string, productionId: string, sessionId: string): string {
  return `arke.cut.audition.v1:${worldId}:${productionId}:${sessionId}`;
}

function readAudition(key: string): Audition {
  try {
    const saved = globalThis.localStorage?.getItem(key);
    if (saved) return AuditionSchema.parse(JSON.parse(saved));
  } catch { /* Storage can be blocked or contain an unreadable preference. */ }
  return { picked: null, settings: {} };
}

export function initialAudition(key: string, takes: readonly BenchTake[], timeline: ProductionTimeline, startFrame: number): Audition {
  const audition = readAudition(key);
  // Cuts made before Studio remembered auditions still have the mix on the clip.
  // Match the actual recording at this cue, since a seed can be reused anywhere.
  for (const take of takes) {
    if (!take.keptArtifactId || take.disposition === "discarded" || audition.settings[take.id]) continue;
    for (const track of timeline.tracks) {
      if (track.kind !== "music") continue;
      const clip = track.clips.find(c => c.startFrame === startFrame && c.source.kind === "artifact" &&
        c.source.artifactId === take.keptArtifactId);
      if (!clip) continue;
      audition.picked ??= take.id;
      audition.settings[take.id] = {
        offsetSec: clip.sourceInFrames / timeline.frameRate,
        level: Math.max(-36, Math.min(0, Math.round(clip.gainDb ?? 0))),
      };
      break;
    }
  }
  return audition;
}

export function rememberAudition(key: string, audition: Audition): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(audition));
  } catch { /* The open panel still keeps the adjustments in memory. */ }
}
