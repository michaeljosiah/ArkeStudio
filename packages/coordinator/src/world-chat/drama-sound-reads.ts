import { audioSeconds, dramaSoundPlan, episodeAudioScript, resolveAudioArrangement, type AudioStudioSnapshot, type EpisodeScript } from "@arke-studio/contracts";

/** A scene's prompt and mix list, followed by listening targets against the actual resolved
 * arrangement. Clip presence identifies a passage to audition; it is never proof it was heard. */
export function dramaSoundRows(script: EpisodeScript, hash: string, studio: AudioStudioSnapshot) {
  const arrangement = resolveAudioArrangement(studio.state, episodeAudioScript(hash, script.blocks), new Set(studio.unavailable?.map(s => s.file)));
  const clips = new Map(arrangement.clips.filter(c => !c.muted).map(c => [c.clip.id, c]));
  const passages = new Map(arrangement.passages.filter(p => p.samples > 0).map(p => [p.key, p]));
  const rows: Array<{ key: string; value: unknown }> = [];
  for (const scene of dramaSoundPlan(script.blocks)) {
    scene.takes.forEach((take, i) => rows.push({ key: "sound-plan:" + scene.heading + ":" + i, value: { place: scene.place, ...take } }));
    for (const cue of scene.cues) {
      const placed = clips.get((cue.kind === "sound" ? "sound:" : "bed:") + cue.id);
      const previous = cue.after ? passages.get(cue.after) : undefined, next = cue.before ? passages.get(cue.before) : undefined;
      const musicStop = cue.kind === "music" && cue.until ? passages.get(cue.until) : undefined;
      const start = placed?.at ?? (musicStop ? next?.at : previous ? previous.at + previous.samples : undefined);
      const end = placed ? placed.at + placed.samples : musicStop?.at ?? next?.at;
      const interval = start !== undefined && end !== undefined && end > start
        ? { fromSec: audioSeconds(start), toSec: audioSeconds(end) } : null;
      rows.push({ key: "sound-cue:" + cue.id, value: { ...cue, scene: scene.heading, interval, basis: placed ? "placed clip" : "neighbouring performances",
        ...(musicStop ? { checkExit: { fromSec: audioSeconds(musicStop.at), toSec: audioSeconds(musicStop.at + musicStop.samples) } } : {}) } });
    }
  }
  return rows;
}
