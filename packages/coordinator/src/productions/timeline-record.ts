/**
 * A strict older reader must refuse these bytes even if a later field is malformed. Inspect
 * presence rather than parsing the current schema; deleted effects can survive only in Undo
 * or Redo and still need the same compatibility boundary (SPEC-053 R-21).
 */
export function carriesEditorEffects(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (value === null || typeof value !== "object") return false;
    const record = value as Record<string, unknown>;
    if (record.kind === "effect" || "effects" in record || "effectClips" in record || "effectProtection" in record) return true;
    return Object.values(record).some(carries);
  };
  try { return carries(JSON.parse(raw)); }
  catch { return false; }
}

/** SPEC-054 R-14: removing the last transition does not remove the history compatibility floor. */
export function carriesEditorTransitions(raw: string): boolean {
  const carries = (value: unknown): boolean => Array.isArray(value) ? value.some(carries) : value !== null && typeof value === "object" &&
    (Object.hasOwn(value, "transitions") || Object.values(value).some(carries));
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/** Motion and edge fades are strict clip fields; Undo and requests keep them after the clip lets go. */
export function carriesPictureMotion(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    // An effect's own `motion` has a direction and no kind, and its fades are plural: neither is one of these.
    return row.kind === "picture-motion" || row.kind === "picture-fade" || Object.hasOwn(row, "fade") ||
      !!row.motion && typeof row.motion === "object" && "kind" in row.motion || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-037 R-42: a clip's speed or direction, on the clip, in Undo or Redo, or in a request's
 * commands. Both are strict clip fields an older Cut refuses to read, and one that read past them
 * would play the clip forwards at its own speed from the wrong frame. An effect's motion has a
 * `speed` too, under `motion`, so the key is counted only where a clip or a command holds it.
 */
export function carriesClipSpeed(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (row.kind === "set-clip-speed" || row.kind === "set-clip-reverse") return true;
    if ((Object.hasOwn(row, "speed") || Object.hasOwn(row, "reverse")) && Object.hasOwn(row, "durationFrames") && Object.hasOwn(row, "source")) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-43: a sound clip's fades, on a clip, in Undo or Redo, or in a request's commands.
 * Its own field name is what lets this be read from the raw record: a picture's `fade` raises the
 * floor above, and a build at that floor refuses the same field on a sound clip.
 */
export function carriesSoundFade(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "sound-fade" || Object.hasOwn(row, "soundFade") || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-55: a track's level, a track that holds under speech, and an even-power fade. On the
 * record, in Undo or Redo (a track's before and after carry its level and its hold), or in a
 * request's commands. All are strict fields an older Cut refuses to read, and one that read past
 * them would play a room 6 dB up and breathing under every line. `levelDb` and `ducks` are no other
 * key of a timeline or a request; a fade's `power` is counted only on a sound fade or its command.
 */
export function carriesSoundLevels(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (Object.hasOwn(row, "levelDb") || Object.hasOwn(row, "ducks")) return true;
    if (row.kind === "sound-fade" && Object.hasOwn(row, "power")) return true;
    if (!!row.soundFade && typeof row.soundFade === "object" && Object.hasOwn(row.soundFade, "power")) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-60: a sound clip's gate, on a clip, in Undo or Redo, or in a request's commands. A
 * strict clip field an older Cut refuses to read, and one that read past it would play every
 * gated take's own room at full level over the room laid beneath them. A `match-loudness` in a
 * request counts too, though it is measured into a plain gain before it is stored: an older
 * build's request reader refuses the kind.
 */
export function carriesSoundGate(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "sound-gate" || row.kind === "match-loudness" || Object.hasOwn(row, "soundGate") || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-64: a room asked for in a request. What a laid room leaves on a timeline is clips and
 * tracks an older build reads; the command itself is a kind that build's request reader refuses,
 * and a request holds it whole, with its beds as they were measured, until a person decides.
 */
export function carriesLaidRoom(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "lay-room" || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-91: a track's rides, a clip's tame, a room laid tamed, and every clip of a track set
 * to one loudness. On the record, in Undo or Redo (a track's before and after carry its rides, a
 * clip's its tame), or in a request's commands. Each is a strict field or a field of a command an
 * older Cut refuses to read, and one that read past them would play the song flat through the
 * montage and every clunk in the kitchen. No other key of a timeline or a request is `rides`,
 * `soundTame` or `tame`, and typed words are values, never keys. A loudness set on one clip
 * stays at R-60's floor: only one that names a track is new.
 */
export function carriesSoundRides(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (row.kind === "sound-ride" || row.kind === "sound-tame" || row.kind === "match-loudness" && Object.hasOwn(row, "trackId")) return true;
    if (Object.hasOwn(row, "rides") || Object.hasOwn(row, "soundTame") || Object.hasOwn(row, "tame")) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-106: a sound file's loop, on a clip, in Undo or Redo, or in a request's commands. It is
 * a strict clip field an older Cut refuses to read, and one that read past it would play a room's
 * tone once and leave the rest of the scene with none. An effect's settings are the one other place
 * a `loop` could sit, so the key is counted only where a clip holds it, as a clip's speed is.
 */
export function carriesClipLoop(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (row.kind === "set-clip-loop") return true;
    if (Object.hasOwn(row, "loop") && Object.hasOwn(row, "durationFrames") && Object.hasOwn(row, "source")) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/** An older editor cannot read a negative lead-in, even in history or a pending command. */
export function carriesPreLap(raw: string): boolean {
  if (!raw.includes("leadInSec")) return false;
  const carries = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (row.kind === "performance" && typeof row.leadInSec === "number" && row.leadInSec < 0) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/** SPEC-069 R-20, R-61. A cleared mark can survive in track history or a pending request. */
export function carriesTemporaryTrack(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if ("temporary" in row && (row.kind === "set-track" || ("order" in row && "muted" in row))) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-043 R-27: a sound's anchor to its picture, on a clip, in Undo or Redo, or in a command. It is
 * a strict clip field an older Cut refuses to read, and one that read past it would leave every
 * spotted sound behind at the next re-cut. A picture reframed has no `anchor`, and an effect's
 * settings are the one other place the word could sit, so the key is counted only where a clip holds it.
 */
export function carriesSoundAnchor(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    if (row.kind === "anchor-sound") return true;
    if (Object.hasOwn(row, "anchor") && Object.hasOwn(row, "durationFrames") && Object.hasOwn(row, "source")) return true;
    return Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-110: a master's loudness target, on the mix, in Undo or Redo (the mix's before and
 * after), or in a request's set-mix, a target taken away included. It is a strict field of the mix
 * an older Cut refuses to read, and one that read past it would export the film at whatever its mix
 * came to. No other key of a timeline or a request is `targetLufs`.
 */
export function carriesMasterLoudness(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    return Object.hasOwn(value, "targetLufs") || Object.values(value).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/** New provenance can appear in a cue, a command, or the history of either. */
export function carriesTranscriptionTiming(raw: string): boolean {
  if (!raw.includes('"speech-to-text"')) return false;
  const carries = (value: unknown): boolean => {
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "speech-to-text" && ("timing" in row || "lines" in row) || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-45..R-50: a picture look, on the record or in Undo or Redo, where it is the entry's
 * before and after. Both are strict fields an older Cut refuses to read. Its own field name is
 * what lets this be read from the raw record: a title's source has a `look` of its own, which
 * raises nothing here, and typed words are values, never keys. A request cannot carry the command
 * today; its kind is counted so the floor is already right on the day one can.
 */
export function carriesPictureLook(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "set-picture-look" || Object.hasOwn(row, "pictureLook") || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-038 R-75: a clip's reframe or mirror, or the film's letterbox, on the record, in Undo or
 * Redo, or in a request's commands. All three are strict fields an older Cut refuses to read, and
 * one that read past them would export the whole picture, unturned, with no bars. No other record
 * of a timeline or a request has a key of these names, and typed words are values, never keys.
 */
export function carriesPictureFraming(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "set-clip-reframe" || row.kind === "set-clip-mirror" || row.kind === "set-letterbox" ||
      Object.hasOwn(row, "reframe") || Object.hasOwn(row, "mirror") || Object.hasOwn(row, "letterbox") || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/** Inspect presence even in history/proposals so older readers never strip newly authored data. */
export function carriesEditorAppearance(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.id === "air-particles" || row.property === "seed" || row.boundary === "soft-bounce" || row.boundary === "open-flow" ||
      ["visual", "visualOriginId", "blendMode", "texture", "softness", "depth", "airflow", "particleDeflections", "pictureFamilies"].some(key => Object.hasOwn(row, key)) ||
      !!row.before && !!row.after && typeof row.before === "object" && typeof row.after === "object" && "seed" in row.before && "seed" in row.after && row.before.seed !== row.after.seed ||
      row.kind === "effect-patch" && !!row.patch && typeof row.patch === "object" && Object.hasOwn(row.patch, "seed") || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}

/**
 * SPEC-065 R-27: a text source on a clip, in Undo or Redo, or in a request's commands. Read from
 * the raw record, never through the schema: an older Cut's strict reader refuses these bytes, and
 * a text source this build cannot parse (a hand edit, a later build's shape) is one all the same.
 * No stored record carries a `kind` of `text` for any other reason, and typed words sit under
 * `text` and `label`, so nothing a person types can raise the world.
 */
export function carriesEditorText(raw: string): boolean {
  const carries = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(carries);
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return row.kind === "text" || row.kind === "text-set" || Object.values(row).some(carries);
  };
  try { return carries(JSON.parse(raw)); } catch { return false; }
}
