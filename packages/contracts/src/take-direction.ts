import { namedMentions, sceneScore, scoreCoverage } from "./arke-score.js";
import type { ProductionBundle, WorldBundle } from "./client-state.js";
import { namedWithoutCitation, overrideStaleAgainst, parseMentions, propSlug, resolvePropStates, scopedLookFor, shotExclusion, shotLookId, shotLookIn, shotPlaces, shotViewChoice, shotViewRefusal } from "./planning.js";
import { bodyReferenceLook, mainPhotoFor, normalizeViewName, orderedLocationViews } from "./reference.js";
import { orderedShots } from "./scene-flow.js";
import { effectiveFraming, type Shot } from "./scene.js";
import type { ShotVisualFacts } from "./shot-visual-facts.js";
import { sceneUnderLook } from "./production-look.js";
import { isWorldImagePath } from "./world-image-references.js";
import { isStagePicture, takeTiming, type AnimaticRange } from "./take-timing.js";
import { canRequestDialogue, checkHappyWanAspect, happyWanEstimate, happyWanReference, takeCueTimes, takeGuideName, type TakeBinding, type TakeDialogueCue, type TakeRequest } from "./take-request.js";

const rank = ["composition", "room", "face", "body", "wardrobe", "prop", "camera", "guide"];

/** Resolve the same pictures for a cast binding and a local likeness check. */
export function takeCastPictures(world: WorldBundle, productionId: string, sceneId: string, shot: Shot, id: string) {
  const kit = world.referenceKits.find(item => item.sheetId === id) ?? null;
  const sheet = world.sheets.find(item => item.id === id && !item.retired);
  const own = shotLookId(shot, id);
  const look = own ? shotLookIn(kit, own) : sheet && scopedLookFor(kit, { productionId, sceneId });
  const costume = look?.kind === "costume" ? look : undefined;
  const body = bodyReferenceLook(kit);
  return { sheet, face: kit && mainPhotoFor(kit)?.file, body: body?.file, wardrobe: costume?.file,
    lookIds: { body: body?.id, wardrobe: costume?.id } };
}

export function takeRoomPicture(world: WorldBundle, productionId: string, scene: ProductionBundle["scenes"][number], shot: Shot, id: string) {
  const choice = shotViewChoice(scene, shot, world.sheets, world.referenceKits);
  const view = choice?.location.id === id ? choice : undefined;
  const kit = world.referenceKits.find(item => item.sheetId === id);
  const place = world.sheets.find(item => item.id === id && item.type === "location" && !item.retired);
  // Keep the choice that supplied the photo. Two views or plates can share its bytes.
  const chosen = view?.view;
  const plate = chosen ? undefined : scopedLookFor(kit ?? null, { productionId, sceneId: scene.id });
  const angle = chosen ?? (kit && !plate ? orderedLocationViews(kit)[0] : undefined);
  const file = plate?.file ?? angle?.file ?? (kit && mainPhotoFor(kit)?.file);
  return { view, place, file, chosen, plate, angle };
}

const presentation = {
  "face-front": "face toward camera",
  "face-three-quarter": "three-quarter view of the face",
  "face-profile": "face in profile",
  "turned-away": "turned away from camera",
  "back-of-head": "back of head only",
  "body-only": "body only, keep the face out of frame",
  unknown: "",
};

function composition(facts: ShotVisualFacts, castLabel: (id: string) => string) {
  const framing = facts.composition === "other" ? "" : `Keep the ${facts.composition} composition.`;
  const cast = facts.onScreenCharacters.map(person => {
    const view = presentation[person.presentation];
    return `${castLabel(person.characterId)} in the ${person.depth}${view ? ", " + view : ""}.`;
  });
  return [framing, ...cast].filter(Boolean).join(" ");
}

/** The planned cast in this angle, independent of who speaks (SPEC-069 R-7).
 * Confirmed composition takes precedence over mentions and Stage placement. */
export function takeShotCast(shot: Shot, sheets: WorldBundle["sheets"]) {
  const visible = new Set<string>();
  const unresolved: string[] = [];
  for (const id of parseMentions(shot.description)) {
    const sheet = sheets.find(item => item.id === id);
    if (!sheet) unresolved.push(id);
    if (!shot.visualFacts && sheet?.type === "character") visible.add(id);
  }
  if (shot.visualFacts) {
    for (const person of shot.visualFacts.onScreenCharacters) visible.add(person.characterId);
  } else {
    for (const figure of shot.staging?.cast ?? []) visible.add(figure.sheetId);
  }
  return { visible, unresolved };
}

type TakeReferenceCheck = { shotId: string; number: number; repair: string } & (
  | { target: "shot" }
  | { target: "room" | "portrait" | "look"; sheetId: string; name: string }
);

/** Planning advice shared by Animatic and Arke. No file access or change to the approval. */
export function takeReferenceChecks(world: WorldBundle, productionId: string, scene: ProductionBundle["scenes"][number]) {
  const issues = new Map<string, TakeReferenceCheck>();
  // Link a shared repair to the first shot that needs it.
  const add = (key: string, check: TakeReferenceCheck) => {
    if (!issues.has(key)) issues.set(key, check);
  };
  for (const shot of orderedShots(scene)) {
    const where = { shotId: shot.id, number: shot.number };
    const { visible } = takeShotCast(shot, world.sheets);
    const names = shot.visualFacts ? [] : namedWithoutCitation(shot.description, world.sheets, visible)
      .filter(item => item.sheet.type === "character");
    if (names.length) add(shot.id, { ...where, target: "shot",
      repair: `${names.map(item => item.name).join(", ")} ${names.length === 1 ? "is" : "are"} named but off screen. Use @ in the shot description to include anyone visible. Leave a voice off screen only if intended.` });
    for (const id of shotPlaces(scene, shot, world.sheets)) {
      const { file, place, view } = takeRoomPicture(world, productionId, scene, shot, id);
      if (view?.stale) add("view:" + shot.id, { ...where, target: "shot", repair: "Choose a current room view." });
      else if (!file || !isWorldImagePath(file)) add("room:" + id, { ...where, target: "room", sheetId: id,
        name: place?.name ?? "Location", repair: "Choose a room picture." });
    }
    for (const id of new Set([...visible, ...names.map(item => item.sheet.id)])) {
      const { face, body, wardrobe, sheet } = takeCastPictures(world, productionId, scene.id, shot, id);
      const portrait = face && isWorldImagePath(face);
      const needsBody = !body || !isWorldImagePath(body);
      const needsCostume = !wardrobe || !isWorldImagePath(wardrobe);
      const needs = [!portrait && "main photo", needsBody && "body reference", needsCostume && "costume"].filter(Boolean);
      if (needs.length) add("cast:" + id + ":" + needs.join(), { ...where, target: portrait ? "look" : "portrait",
        sheetId: id, name: sheet?.name ?? "Cast member", repair: `If visible, add ${needs.join(", ")}.` +
          (needsBody || needsCostume ? " One full-length Costume look can be both the body reference and the film costume." : "") });
    }
  }
  return [...issues.values()];
}

/** Build from the existing direction and camera choices. Never estimate speech from word counts. */
export function directTake(world: WorldBundle, production: ProductionBundle, range: AnimaticRange,
  clipIds: readonly string[], resolution: TakeRequest["resolution"], sound: TakeRequest["sound"] = "mute-return-keep-master", cameraClipId?: string) {
  const scene = production.scenes.find(item => item.id === range.sceneId);
  if (!scene) throw new Error("Reopen this scene.");
  const timing = takeTiming(range, clipIds);
  if (!timing.ok) throw new Error(timing.reason);
  // Selection follows the shot, including any other clip cut from it.
  // returnPictureEdits cannot switch just one of those destinations.
  const destinations = new Map(timing.pieces.map(piece => [piece.shotId, piece.clipId]));
  const repeated = range.slots.find(slot => destinations.has(slot.shotId) && destinations.get(slot.shotId) !== slot.clipId);
  if (repeated) {
    throw new Error(`Shot ${repeated.number} appears more than once on Picture. Give each appearance its own shot or keep one clip, then review the animatic again.`);
  }
  checkHappyWanAspect(range.aspect);
  const fps = range.plan.frameRate;
  if (cameraClipId && !clipIds.includes(cameraClipId)) throw new Error("Choose a camera clip in this take.");
  const price = happyWanEstimate(timing.durationFrames, fps, resolution, !!cameraClipId);
  const shots = orderedShots(scene);
  const nameOf = (id: string) => world.sheets.find(sheet => sheet.id === id)?.name;
  const score = sceneScore({ scene, beats: shots.map(shot => [shot.id]), defaults: sceneUnderLook(scene, production.meta.look).defaults, nameOf });
  const lines = score.beats.flatMap(beat => beat.lines);
  const problems = new Set<string>();
  const authored = new Set(shots.filter(shot => shot.promptOverride && shot.promptOverride.capability !== "image").map(shot => shot.id));
  // Read displays one copy of each line beside its first shot. A job can
  // start on a later angle, or show the action across several selected shots.
  const coverage = scoreCoverage(scene);
  const actions = new Map<string, string[]>();
  let actionNumber = 0;
  for (const line of lines) {
    if (line.kind !== "action" || !line.blockId) continue;
    const byShot = new Map(coverage.get(line.blockId)?.map(link => [link.shot.id, link]));
    const views = timing.pieces.filter(piece => {
      const link = byShot.get(piece.shotId);
      if (!link) return false;
      const { shot, status } = link;
      if (status === "ambiguous") problems.add(`Repair the ambiguous action link on shot ${shot.number} before building the take.`);
      if (status === "changed") problems.add(`Check the changed action on shot ${shot.number} in Score → Read → Shot coverage.`);
      // A manual prompt cannot introduce the compiler's numbered action.
      return !authored.has(shot.id);
    });
    if (views.length > 1) actionNumber++;
    for (const [index, piece] of views.entries()) {
      const words = views.length === 1 ? line.text : index === 0 ? `Action ${actionNumber}. ${line.text}`
        : `Continue action ${actionNumber} from shot ${views[0]!.number}.`;
      const list = actions.get(piece.clipId) ?? [];
      list.push(words);
      actions.set(piece.clipId, list);
    }
  }
  const bindings: TakeBinding[] = [];
  const durations = new Map<string, number>();
  const visible = new Map<string, Set<string>>();
  const directions: string[] = [];
  const promptOverrides: NonNullable<TakeRequest["promptOverrides"]> = [];
  const sec = (frames: number) => (frames / fps).toFixed(3);
  const selected = timing.pieces.map(piece => {
    const shot = shots.find(item => item.id === piece.shotId)!;
    const props = resolvePropStates(shot, world.props);
    const { visible: people, unresolved } = takeShotCast(shot, world.sheets);
    for (const id of unresolved) {
      if (!props.some(item => propSlug(item.propName) === id)) problems.add("Resolve @" + id + " in the scene.");
    }
    visible.set(piece.clipId, people);
    return { piece, shot, props, people, places: shotPlaces(scene, shot, world.sheets) };
  });
  // A camera label can recur in another room. shotPlaces puts the
  // camera's own location first, then the other places it can see.
  const apart = timing.pieces.some((piece, i, pieces) => i > 0 && piece.startFrame !== pieces[i - 1]!.endFrame);
  if (apart && new Set(selected.map(item => item.places[0])).size > 1) {
    throw new Error("These shots use the same camera label in different locations. Choose one location or build separate takes.");
  }
  const speech = timing.audio.filter(cue => cue.role === "dialogue");
  const readings = speech.map(item => {
    const read = production.performances.find(record => record.id === item.sourceId);
    if (!read) throw new Error("Choose a current measured dialogue guide.");
    return { item, read };
  });
  // Resolve names across this take only. A voice can share a name with a face in the
  // reaction shot. Keep the script's words intact and qualify only the cast labels.
  const cast = new Set(selected.flatMap(({ people }) => [...people]));
  for (const { read } of readings) cast.add(read.target.speakerSheetId);
  const counts = new Map<string, number>();
  for (const id of cast) {
    const key = normalizeViewName(nameOf(id) ?? id);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const castLabel = (id: string) => {
    const name = nameOf(id) ?? id;
    return counts.get(normalizeViewName(name)) === 1 ? name : `${name} (@${id})`;
  };
  const pieces = selected.map(({ piece, shot, props, people, places }) => {
    const { shotId, clipId, startFrame, endFrame, takeStart, takeEnd, sceneStart } = piece;
    const add = (role: TakeBinding["role"], subject: string, path?: string | null, choice?: Pick<TakeBinding, "lookId" | "viewId" | "propState">) => {
      if (!path || !isWorldImagePath(path)) problems.add(`Shot ${shot.number} needs a supported ${role} image for ${subject}.`);
      else bindings.push({ role, subject, shotId, path, ...choice });
    };
    if (clipId === cameraClipId) {
      // The approved range already requires current Stage timing, framing and lens.
      const movie = world.artifacts.find(item => item.id === piece.sourceId);
      if (piece.still || !movie || shot.staging?.playblast?.artifactId !== movie.id ||
        piece.path !== "artifacts/" + movie.file || movie.mediaInfo?.hasAudio !== false) {
        throw new Error(`Review the current silent Stage blockout for shot ${shot.number} in the animatic first.`);
      }
      durations.set(piece.path, movie.mediaInfo.durationSec);
      bindings.push({ role: "camera", subject: "shot " + shot.number, shotId, path: piece.path });
    } else if (isStagePicture(piece)) {
      problems.add(`Shot ${shot.number} uses a Stage blockout. Choose its camera reference or approve a drawing for this image route.`);
    } else add("composition", "shot " + shot.number, piece.still ? piece.path : null);
    for (const id of places) {
      const { view, place, file, chosen, plate, angle } = takeRoomPicture(world, production.meta.id, scene, shot, id);
      if (view?.stale) {
        problems.add(shotViewRefusal({ shotId, number: shot.number, place: view.location.name, view: view.name, problem: view.stale }));
        continue;
      }
      add("room", (place?.name ?? id) + (chosen ? " · " + chosen.name : ""),
        place && file ? `references/${id}/${file}` : null,
        plate ? { lookId: plate.id } : angle ? { viewId: angle.id } : undefined);
    }
    for (const id of people) {
      const pictures = takeCastPictures(world, production.meta.id, scene.id, shot, id);
      const subject = castLabel(id);
      if (!pictures.sheet) problems.add("Check the cast sheet for " + id + ".");
      for (const role of ["face", "body", "wardrobe"] as const) {
        const file = pictures[role];
        add(role, subject, file && `references/${id}/${file}`, role === "face" ? undefined : { lookId: pictures.lookIds[role] });
      }
    }
    for (const prop of props) {
      const { propId, stateId, referenceId, resolutionSource, overrideSource } = prop;
      if (stateId && shot.propStates?.some(item => item.propId === propId && item.stateId !== stateId)) {
        problems.add(`Shot ${shot.number} needs one state for ${prop.propName}. Choose it before building this take.`);
      }
      add("prop", prop.propName + " · " + (prop.stateName ?? "choose a state"), prop.referenceFile,
        { propState: { propId, stateId, referenceId, resolutionSource, overrideSource } });
    }
    if (shot.propStates?.some(state => !props.some(prop => prop.propId === state.propId))) problems.add("Resolve the missing prop in shot " + shot.number + ".");
    const placement = { shotId, clipId, startFrame, endFrame, takeStart, takeEnd, sceneStart };
    const boundary = `[${sec(takeStart)}–${sec(takeEnd)}s] Shot ${shot.number}, camera ${piece.setUp}.`;
    // SPEC-012 R-14–16. As in the shot planner, exclusions follow the
    // creative body, even when the director wrote it. Scope each to its shot.
    const exclusion = shotExclusion(shot);
    if (shot.promptOverride && authored.has(shotId)) {
      promptOverrides.push({ clipId, staleSheets: overrideStaleAgainst(shot, world.sheets) });
      directions.push(boundary, shot.promptOverride.text);
      if (exclusion) directions.push(exclusion);
      return placement;
    }
    const setup = scene.score?.setUps?.find(entry => entry.letter === piece.setUp);
    const beat = score.beats.find(entry => entry.shotIds.includes(shotId));
    const framing = effectiveFraming(sceneUnderLook(scene, production.meta.look), shot);
    const camera = [shot.camera ?? setup?.camera, framing.size, framing.angle, shot.framing?.lens ?? setup?.lens ?? framing.lens,
      shot.framing?.focus ?? setup?.focus ?? framing.focus, shot.framing?.movement ?? setup?.movement ?? framing.movement,
      framing.pace, framing.lighting, framing.grade].filter(Boolean).join(", ");
    const description = namedMentions(shot.description, id => cast.has(id) ? castLabel(id)
      : nameOf(id) ?? props.find(prop => propSlug(prop.propName) === id)?.propName);
    directions.push(`${boundary} ${camera} ${description}`,
      ...[shot.visualFacts && composition(shot.visualFacts, castLabel),
        beat?.goingIn, beat?.turn, beat?.intent, beat?.feel, beat?.sound, shot.intent, shot.performance,
        ...(shot.beats ?? []).map(action => action.span + " " + action.text),
        ...(beat?.nots ?? []).map(exclusion => "Avoid " + exclusion),
        ...(actions.get(clipId) ?? []), exclusion].filter((line): line is string => !!line));
    return placement;
  });
  const dialogueCues: TakeDialogueCue[] = [];
  const local = sound === "local-master";
  // Name each distinct recording in binding order, before sorting by cue
  // time. Inspection verifies these names against the retained file bytes.
  const guideNames = new Map<string, string>();
  for (const { item, read } of readings) {
    const { blockId, shotId, speakerSheetId } = read.target;
    const who = castLabel(speakerSheetId);
    const line = lines.find(entry => entry.kind === "dialogue" && (blockId ? entry.blockId === blockId : entry.shotId === shotId));
    if (!line) throw new Error("Resolve the spoken words for " + who + ".");
    const duration = read.provenance.outputTechnical.durationSec;
    if (!duration || (!local && !/\.(mp3|wav)$/i.test(item.path))) throw new Error("Review the audio guide format and duration.");
    durations.set(item.path, duration);
    const { outputHash, outputTechnical } = read.provenance;
    const name = guideNames.get(outputHash) ?? takeGuideName(guideNames.size);
    guideNames.set(outputHash, name);
    const sourceOutSec = item.sourceInSec + (item.endSec - item.startSec);
    const rate = outputTechnical.sampleRateHz;
    const excerpt = { sourceInSec: item.sourceInSec, sourceOutSec, startSample: item.sourceSample,
      endSample: rate ? Math.round(sourceOutSec * rate) : null };
    if (excerpt.startSample !== null && excerpt.endSample !== null && excerpt.startSample >= excerpt.endSample) {
      throw new Error("The guide excerpt for " + who + " is shorter than one sample. Include the neighbouring shot or review the cut.");
    }
    // A reaction shot can use only the end of someone else's sentence.
    // When rounding erases it, keep the pictures touched by the audio.
    const start = item.startSec * fps, end = item.endSec * fps;
    const collapsed = Math.round(start) === Math.round(end);
    const speaking = pieces.filter(piece => piece.takeStart / fps < item.endSec && piece.takeEnd / fps > item.startSec);
    const wholeReading = item.sourceInSec < 1e-6 && Math.abs(item.endSec - item.startSec - duration) < 1e-6;
    // A file offset alone cannot say which syllables a visible mouth should form.
    if (local && !wholeReading && speaking.some(piece => visible.get(piece.clipId)?.has(speakerSheetId))) {
      throw new Error(`Only part of ${who}’s line plays while the speaker is visible. To keep recordings local, include the full reading or use an off-screen reaction.`);
    }
    const automatic = speaking.filter(piece => !authored.has(piece.shotId));
    const { playing, body, eyes, listener } = line.staves ?? {};
    const notes = { ...(playing && { playing }), ...(body && { body }), ...(eyes && { eyes }), ...(listener && { listener }) };
    const performance = Object.values(notes);
    dialogueCues.push({ performanceId: read.id, speaker: who, text: line.text,
      ...(local ? { localMaster: { digest: outputHash, ...excerpt } } : { guide: { name, ...excerpt } }),
      ...(automatic.length && performance.length && { direction: {
        shots: automatic.map(piece => shots.find(shot => shot.id === piece.shotId)!.number),
        ...notes,
      } }),
      startFrame: collapsed ? Math.floor(start + 1e-9) : Math.round(start),
      endFrame: collapsed ? Math.ceil(end - 1e-9) : Math.round(end),
      wholeReading });
    const playsIn = [...new Set(speaking.map(piece => piece.shotId))];
    bindings.push({ role: "guide", subject: who, shotId, path: item.path,
      ...(playsIn.some(id => id !== shotId) ? { playsIn } : {}) });
    const [from, to] = takeCueTimes(item.startSec, item.endSec);
    const [guideIn, guideOut] = takeCueTimes(excerpt.sourceInSec, excerpt.sourceOutSec);
    const context = wholeReading ? "" : `Off-screen excerpt ${guideIn}–${guideOut}s of the reading. Full line for context only · `;
    directions.push(local ? `[${from}–${to}s] ${who} · ${context}“${line.text}”`
      : `[${from}–${to}s] ${who}, use ${happyWanReference({ name })} from ${guideIn}s to ${guideOut}s${excerpt.startSample === null ? "" : " (start sample " + excerpt.startSample + ")"} for “${line.text}”.`,
      ...(automatic.length === speaking.length ? performance : []));
    for (const piece of speaking) {
      const number = shots.find(shot => shot.id === piece.shotId)!.number;
      if (automatic.length !== speaking.length && automatic.includes(piece) && performance.length) {
        directions.push(`In shot ${number} only · ${performance.join(" ")}`);
      }
      directions.push(`In shot ${number}, ${who} ${visible.get(piece.clipId)?.has(speakerSheetId) ? "is in frame" : "speaks off screen. Do not add a face"}.`);
    }
  }
  if (problems.size) throw new Error([...problems].join(" "));
  dialogueCues.sort((a, b) => a.startFrame - b.startFrame);
  // Compare the actual mix because frame rounding can hide a short overlap.
  // Keep guide order in the manifest and prompt independent of this check.
  const dialogueOverlap = speech.sort((a, b) => a.startSec - b.startSec)
    .some((line, i, ordered) => i > 0 && line.startSec < ordered[i - 1]!.endSec - 1e-6);
  if (sound === "checked-return-or-master" && dialogueOverlap) {
    throw new Error("The voices overlap. Keep the master sound or choose a take with separate lines.");
  }
  if (sound === "checked-return-or-master" && !canRequestDialogue({ pieces, dialogueCues })) {
    throw new Error("Choose consecutive shots with complete, separate readings or keep the master sound.");
  }
  bindings.sort((a, b) => rank.indexOf(a.role) - rank.indexOf(b.role));
  const direction = [
    "Use composition frames only for blocking and framing. Do not copy drawn figures or lettering. Use cast references for likeness, build and clothing.",
    cameraClipId && "Use the camera reference only for the camera path, framing, timing and placement. Its blocks must not appear in the film. Follow the shot direction for acting and movement.",
    local ? "Preserve the shot changes below. Time visible mouth movements to the written lines. Do not add speech, music, captions or logos."
      : sound === "checked-return-or-master"
      ? "Preserve the shot changes below. Use the recorded voices at their cues. Speak each timed line exactly once, in order, with the same pauses. No other speech, music, effects, captions or logos."
      : "Preserve the shot changes below. Keep voices as guides only. Do not add speech, music, captions or logos.",
    promptOverrides.length === pieces.length ? undefined : scene.score?.goingIn,
    ...(scene.score?.locks ?? []).map(lock => lock.text), ...directions,
    ...(price.tailFrames ? [`Hold the last frame after ${sec(timing.durationFrames)}s for trimming.`] : []),
  ].filter(Boolean).join("\n");
  return { bindings, durations, direction, dialogueOverlap, sound, pieces, ...price, durationFrames: timing.durationFrames,
    ...(promptOverrides.length ? { promptOverrides } : {}),
    ...(dialogueCues.length ? { dialogueCues } : {}) };
}
