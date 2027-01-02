import { clearBoardOverride, clearBoardPrompt, deleteShot, duplicateShot, editScene, editScore, editShot, insertShot, moveShot, moveBoardBoundary, nextShotIdIn, setBoardTarget, SceneOperationRefused, setBoardOverride, setBoardPrompt, type SceneDefaultsPatch, type ShotAnchor } from "./scene-operations.js";
import { orderedShots, type GraphScene, type SceneRecord } from "./scene-flow.js";
import { parseMentions, shotLookIn, shotPlaceId, shotPlaces } from "./planning.js";
import { stageProblems, resolvedShotStaging, stagingRetimed } from "./staging.js";
import { stageReframed } from "./stage-framing.js";
import { effectiveFraming, ScriptBlockSchema } from "./scene.js";
import type { SceneBlocking, SceneCastMember, Shot, ShotStageEdit } from "./scene.js";
import type { ProductionBundle, WorldBundle } from "./client-state.js";
import { stampScreenSources } from "./screen-adaptation.js";
import type { ScorePatch } from "./score-record.js";
import { resolveProductionArtifact } from "./artifact-access.js";
import { canEditScreenplay, hasShotOnlyLine, isAddedBlock, screenplayEntry } from "./arke-score.js";
import { sha256Hex } from "./sha256.js";
import { pickableSheets } from "./world.js";

export type SemanticSceneCommand =
  | { kind: "append-script-block"; text: string; speaker?: string }
  | { kind: "edit-unlinked-block"; blockId: string; text: string; speaker?: string }
  | { kind: "join-script-blocks"; blockId: string; nextBlockId: string }
  | { kind: "split-script-block"; blockId: string; firstLine: string }
  | { kind: "move-script-block"; blockId: string; before: string | null }
  | { kind: "set-beat-line"; shotId: string; blockId?: string; text: string; speaker?: string; textDigest: string }
  | {
      kind: "edit-scene";
      source?: Array<{ chapter: string; unit?: string }>;
      title?: string;
      synopsis?: string | null;
      inherits?: { location?: string | null; timeOfDay?: string | null; tone?: string | null };
      cast?: Record<string, SceneCastMember | null>;
      defaults?: SceneDefaultsPatch;
    }
  | { kind: "edit-stage"; shotId: string; blocking?: (Omit<SceneBlocking, "version" | "plate" | "lights" | "atmosphere"> & { plate?: SceneBlocking["plate"] | null; lights?: SceneBlocking["lights"] | null; atmosphere?: SceneBlocking["atmosphere"] | null }) | null; staging?: ShotStageEdit | null }
  | { kind: "insert-shot"; at: ShotAnchor; shot: Omit<Shot, "id" | "number"> }
  | { kind: "move-shot"; shotId: string; to: ShotAnchor }
  | { kind: "duplicate-shot"; shotId: string }
  | { kind: "edit-shot"; shotId: string; change: Partial<Omit<Shot, "id" | "number" | "staging">> }
  | { kind: "set-prompt-override"; shotId: string; text: string | null; capability?: "image" | "video" }
  | { kind: "delete-shot"; shotId: string }
  | { kind: "set-board-override"; shotId: string; override: "split" | "merge" }
  | { kind: "clear-board-override"; shotId: string; override: "split" | "merge" }
  | { kind: "set-board-target"; targetSec: number | null }
  | { kind: "move-board-boundary"; fromShotId: string; toShotId: string }
  | { kind: "set-board-prompt"; members: string[]; text: string }
  | { kind: "clear-board-prompt"; members: string[] }
  | { kind: "set-score"; score: ScorePatch };


/**
 * A look a shot names must be one its character can wear (issue 3178): a costume look in the kit
 * of a character the shot cites. Checked where a command sets looks, preview and authority alike:
 * the person's picker offers nothing else, and a look id guessed wrong would otherwise fall back
 * to the scene's look in silence at every dispatch.
 */
function refuseUnwearableLooks(bundle: WorldBundle, description: string, looks: Shot["looks"], where: string): void {
  if (looks === undefined) return;
  const cited = new Set(parseMentions(description));
  for (const entry of looks) {
    const sheet = bundle.sheets.find((candidate) => candidate.id === entry.sheetId && candidate.type === "character");
    if (sheet === undefined) throw new SceneOperationRefused([`${entry.sheetId} is not a character in this world`]);
    if (!cited.has(sheet.id)) throw new SceneOperationRefused([`${sheet.name} is not in ${where}`]);
    const kit = bundle.referenceKits.find((candidate) => candidate.sheetId === sheet.id) ?? null;
    if (shotLookIn(kit, entry.lookId) === undefined) throw new SceneOperationRefused([`that look is not one of ${sheet.name}'s costumes`]);
  }
}

/**
 * A view a shot names must be one of its place's (issue 3367): an active view in the kit of a
 * place the shot is set in or cites. Checked where a command sets a view, preview and authority
 * alike: the shot page's picker offers nothing else, and a view id guessed wrong would otherwise
 * read as stale on every card and refuse every dispatch of the shot.
 */
function refuseUnseenView(bundle: WorldBundle, record: SceneRecord, description: string, view: Shot["view"], where: string): void {
  if (view === undefined) return;
  const location = bundle.sheets.find((candidate) => candidate.id === view.location && candidate.type === "location");
  if (location === undefined) throw new SceneOperationRefused([`${view.location} is not a place in this world`]);
  if (!shotPlaces(record, { description }, bundle.sheets).includes(location.id)) throw new SceneOperationRefused([`${where} is not set at ${location.name}`]);
  const held = bundle.referenceKits.find((candidate) => candidate.sheetId === location.id)?.locationViews?.find((candidate) => candidate.id === view.viewId);
  if (held?.status !== "active") throw new SceneOperationRefused([`that view is not one of ${location.name}'s`]);
}

/**
 * Names a new shot from every shot id the production holds. By default the next number after the
 * highest; a reviewed plan names its own (issue 3149).
 */
export type NewShotId = (taken: readonly string[]) => string;

/** SPEC-069 R-52. Joining keeps the first ID. A second line with its own
 * work cannot disappear or silently give that work to different words. */
export function screenplayJoin(production: ProductionBundle, scene: SceneRecord, blockId: string) {
  const blocks = scene.script?.blocks ?? [];
  const index = blocks.findIndex(block => block.id === blockId);
  const first = blocks[index], next = blocks[index + 1];
  if (!first || !next || !canEditScreenplay(production, scene)) {
    return { problem: "Choose a line with another line after it." };
  }
  if (first.kind !== next.kind || first.speaker !== next.speaker ||
    (first.kind === "dialogue" ? !first.speaker : !!first.speaker)) {
    return { problem: "Choose two actions or two lines from the same speaker." };
  }
  if (isAddedBlock(first.id) !== isAddedBlock(next.id)) {
    return { problem: "Keep an added line separate from the source." };
  }
  const id = next.id, score = scene.score;
  if (orderedShots(scene).some(shot => shot.covers?.some(link => link.blockId === id))) {
    return { problem: "The second line has its own shot links. Keep the lines separate to preserve them." };
  }
  if (score?.lines?.[id] || score?.beats?.some(beat => beat.from === id) || score?.setUps?.some(view => view.lines?.includes(id)) ||
    score?.sound?.cues?.some(cue => cue.blockId === id) || score?.spots?.some(spot => spot.blockId === id || spot.followWord === id)) {
    return { problem: "The second line has its own direction, beat or sound cue. Keep the lines separate." };
  }
  if (production.performances.some(read => read.target.sceneId === scene.id && read.target.blockId === id)) {
    return { problem: "The second line has a recording. Keep the lines separate to preserve it." };
  }
  const text = `${first.text.trimEnd()} ${next.text.trimStart()}`;
  if (!first.text.trim() || !next.text.trim() || text.length > 16_000) {
    return { problem: "Choose two non-empty lines that fit in 16,000 characters." };
  }
  return { text, nextBlockId: id };
}

/** Preview, save and draft acknowledgement must distinguish even two identical consecutive lines. */
export function appendedBlockId(sceneId: string, version: number, index: number, text: string, speaker?: string) {
  const key = sha256Hex(JSON.stringify([sceneId, version, index, text, speaker])).slice(0, 20);
  return `blk_line-${key}`;
}

function activeSpeaker(bundle: WorldBundle, productionId: string, speaker: string) {
  return pickableSheets(bundle.sheets, productionId).some(sheet => sheet.id === speaker && sheet.type === "character" && !sheet.retired);
}

/** The same graph candidate for a preview and the locked scene authority (SPEC-051 R-15/R-16).
 * Caller supplies the complete production snapshot, including preceding dry-run commands. */
export function sceneCommandCandidate(bundle: WorldBundle, productionId: string, record: SceneRecord, command: SemanticSceneCommand, newShotId: NewShotId = nextShotIdIn): GraphScene {
  switch (command.kind) {
    case "append-script-block": {
      const production = bundle.productions.find(p => p.meta.id === productionId);
      if (!production || !screenplayEntry(production, record)) {
        throw new SceneOperationRefused(["Choose a film or episode scene with distinct lines and check its shot dialogue and links."]);
      }
      const { text, speaker } = command;
      if (speaker && !activeSpeaker(bundle, productionId, speaker)) {
        throw new SceneOperationRefused(["Choose an available speaker for dialogue."]);
      }
      const blocks = record.script?.blocks ?? [];
      const id = appendedBlockId(record.id, record.version, blocks.length, text, speaker);
      if (blocks.some(block => block.id === id) || record.score?.lines?.[id] ||
        production.performances.some(read => read.target.sceneId === record.id && read.target.blockId === id)) {
        throw new SceneOperationRefused(["This would reuse a previous line. Check its direction and readings."]);
      }
      const block = ScriptBlockSchema.parse({ id, text, ...(speaker ? { kind: "dialogue", speaker } : { kind: "action" }) });
      return editScene({ ...record, script: { blocks: [...blocks, block] } }, {});
    }
    case "edit-unlinked-block":
    case "join-script-blocks":
    case "split-script-block":
    case "move-script-block": {
      const production = bundle.productions.find(p => p.meta.id === productionId);
      if (!production || !record.script || !canEditScreenplay(production, record)) {
        throw new SceneOperationRefused(["Choose a film or episode scene with distinct screenplay blocks."]);
      }
      // SPEC-023 R-13. Citations, readings and beat starts stay on their original IDs.
      const blocks = [...record.script.blocks];
      const from = blocks.findIndex(block => block.id === command.blockId);
      if (from < 0) throw new SceneOperationRefused(["This line is no longer in the scene."]);
      const line = blocks[from]!;
      if (command.kind === "edit-unlinked-block") {
        if (orderedShots(record).some(shot => shot.covers?.some(link => link.blockId === line.id))) {
          throw new SceneOperationRefused(["This line has a shot now. Review its coverage before editing."]);
        }
        const { speaker, text } = command;
        if (line.kind === "dialogue" ? !speaker || !activeSpeaker(bundle, productionId, speaker) : speaker || line.speaker) {
          throw new SceneOperationRefused(["Choose an available speaker for dialogue and leave actions without a speaker."]);
        }
        blocks[from] = { ...line, text, ...(speaker ? { speaker } : {}) };
        return editScene({ ...record, script: { blocks } }, {});
      }
      if (command.kind === "join-script-blocks") {
        const joined = screenplayJoin(production, record, line.id);
        if (joined.problem !== undefined) throw new SceneOperationRefused([joined.problem]);
        if (joined.nextBlockId !== command.nextBlockId) {
          throw new SceneOperationRefused(["The next line changed. Review the two lines again."]);
        }
        blocks.splice(from, 2, { ...line, text: joined.text });
        return editScene({ ...record, script: { blocks } }, {});
      }
      if (command.kind === "split-script-block") {
        const { firstLine } = command;
        const rest = line.text.slice(firstLine.length);
        if (!line.text.startsWith(firstLine) || !/\S$/u.test(firstLine) || !/^\s+\S/u.test(rest)) {
          throw new SceneOperationRefused(["Split between two words in the saved line."]);
        }
        // The preview and save must mint the same ID. Never silently revive a missing citation.
        const key = sha256Hex(JSON.stringify([record.id, record.version, line.id, line.text, firstLine])).slice(0, 20);
        const id = `blk_${isAddedBlock(line.id) ? "added-" : ""}split-${key}`;
        if (record.script.blocks.some(block => block.id === id) || record.score?.lines?.[id] ||
          orderedShots(record).some(shot => shot.covers?.some(link => link.blockId === id))) {
          throw new SceneOperationRefused(["This split would reuse an existing line. Check the screenplay and its shot links."]);
        }
        blocks.splice(from, 1, { ...line, text: firstLine }, { ...line, id, text: rest.trimStart() });
        return editScene({ ...record, script: { blocks } }, {});
      }
      blocks.splice(from, 1);
      const to = command.before === null ? blocks.length : blocks.findIndex(block => block.id === command.before);
      if (to < 0 || to === from) throw new SceneOperationRefused(["Choose a different position in this screenplay."]);
      blocks.splice(to, 0, line);
      return editScene({ ...record, script: { blocks } }, {});
    }
    case "set-beat-line": {
      const shots = orderedShots(record), shot = shots.find(one => one.id === command.shotId);
      if (!shot) throw new SceneOperationRefused(["This beat is no longer in the scene."]);
      const blocks = [...(record.script?.blocks ?? [])];
      const current = blocks.find(block => block.id === command.blockId);
      if (command.blockId && (!current || !shot.covers?.some(cover => cover.blockId === command.blockId))) {
        throw new SceneOperationRefused(["This line no longer belongs to the beat."]);
      }
      if (command.speaker && !bundle.sheets.some(sheet => sheet.id === command.speaker && sheet.type === "character" && (!sheet.retired || current?.speaker === sheet.id))) {
        throw new SceneOperationRefused(["Choose a character in this world."]);
      }
      let id = command.blockId;
      if (!id) {
        let n = 1;
        while (blocks.some(block => block.id === `blk_line-${n}`)) n++;
        id = `blk_line-${n}`;
      }
      const block = ScriptBlockSchema.parse({ id, kind: command.speaker ? "dialogue" : "action",
        text: command.text, ...(command.speaker ? { speaker: command.speaker } : {}) });
      if (current) blocks[blocks.indexOf(current)] = block;
      else {
        // Place new lines with their picture, ahead of the next picture's script blocks.
        const following = new Set(shots.slice(shots.indexOf(shot) + 1).flatMap(one => one.covers?.map(cover => cover.blockId) ?? []));
        const at = blocks.findIndex(one => following.has(one.id) && !shot.covers?.some(cover => cover.blockId === one.id));
        blocks.splice(at < 0 ? blocks.length : at, 0, block);
      }
      // Existing citations keep their digest: editing text must still stale the old coverage.
      return editShot({ ...record, script: { ...record.script, blocks } }, { shotId: shot.id,
        change: current ? {} : { covers: [...(shot.covers ?? []), { blockId: id, textDigest: command.textDigest }] } });
    }
    case "edit-scene": {
      let next = editScene(record, {
        ...(command.title !== undefined ? { title: command.title } : {}),
        // Null on the wire is the clear; the operation reads present-with-undefined as the clear.
        ...(command.synopsis !== undefined ? { synopsis: command.synopsis ?? undefined } : {}),
        ...(command.inherits !== undefined ? { inherits: command.inherits } : {}),
        ...(command.cast !== undefined ? { cast: command.cast } : {}),
        ...(command.defaults !== undefined ? { defaults: command.defaults } : {}),
      });
      if (command.source !== undefined) {
        const adaptation = bundle.productions.find(p => p.meta.id === productionId)?.adaptation;
        if (!adaptation) throw new SceneOperationRefused(["Link this production to its source story before citing chapters."]);
        const story = bundle.productions.find(p => p.meta.id === adaptation.source.productionId);
        const chapters = new Map(story?.chapters.filter(ch => !ch.retired).map(ch => [ch.id, ch]));
        const units = new Map(adaptation.plan.units?.map(u => [u.id, u.chapter]));
        next = { ...next, source: stampScreenSources(command.source, chapters, units, record.source) };
      }
      // A camera written in words follows the lens (issue 1820). edit-shot solves it again when the
      // shot's own lens moves; a shot that takes its lens from the scene moves with the scene's
      // (issue 3247), or its keys would go on framing what the old lens saw.
      if (next.defaults?.lens !== record.defaults?.lens) {
        for (const shot of orderedShots(next)) {
          const staging = shot.staging;
          if (staging === undefined || shot.framing?.lens !== undefined || !staging.keys.some((key) => key.frame !== undefined)) continue;
          const reframed = stageReframed(resolvedShotStaging(next, staging), shot.durationSec ?? 4, "16:9", effectiveFraming(next, shot).lens);
          if (JSON.stringify(reframed.keys) === JSON.stringify(staging.keys)) continue;
          next = editShot(next, { shotId: shot.id, change: { staging: { ...staging, keys: reframed.keys, version: staging.version + 1 } } });
        }
      }
      return next;
    }
    case "edit-stage": {
      if (command.blocking === undefined && command.staging === undefined) {
        throw new SceneOperationRefused(["this Stage edit names neither blocking nor a camera"]);
      }
      const current = orderedShots(record).find((shot) => shot.id === command.shotId);
      if (current === undefined) {
        throw new SceneOperationRefused([`shot ${command.shotId} is not in this scene`]);
      }
      // A plate is a picture this production may use (SPEC-020 R-13): another production's scoped
      // image is not its to build from or send, whatever a picker offered (issue 1818).
      const plateSource = command.blocking?.plate?.source;
      if (plateSource?.source === "artifact") {
        const owned = resolveProductionArtifact(bundle.artifacts, plateSource.artifactId, productionId);
        if (!owned.ok && owned.code === "other-production") throw new SceneOperationRefused([`the plate is ${owned.reason}`]);
      }
      let next = editScene(record, {});
      if (command.blocking !== undefined) {
        next = editScene(next, {
          blocking: command.blocking === null
            ? undefined
            : (() => {
                // The plate is the scene's too, but most blocking edits move marks and boxes and never
                // mention it; leaving it out keeps it, and only an explicit null takes it off (issue 1818).
                // Lights and the atmosphere (issue 1825) are the scene's in the same way.
                const { plate, lights, atmosphere, ...marks } = command.blocking;
                const keep = <T,>(next: T | null | undefined, current: T | undefined) => (next === undefined ? current : next ?? undefined);
                const kept = { plate: keep(plate, record.blocking?.plate), lights: keep(lights, record.blocking?.lights), atmosphere: keep(atmosphere, record.blocking?.atmosphere) };
                return {
                  ...marks,
                  ...(kept.plate === undefined ? {} : { plate: kept.plate }),
                  ...(kept.lights === undefined ? {} : { lights: kept.lights }),
                  ...(kept.atmosphere === undefined ? {} : { atmosphere: kept.atmosphere }),
                  version: (record.blocking?.version ?? 0) + 1,
                };
              })(),
        });
      }
      if (command.staging) {
        const problems = stageProblems(resolvedShotStaging(next, { ...command.staging, version: 1 }), current.durationSec ?? 4);
        if (problems.length) throw new SceneOperationRefused(problems);
      }
      next = command.staging === undefined
        ? next
        : editShot(next, {
          shotId: command.shotId,
          change: {
            staging: command.staging === null
              ? undefined
              : {
                ...command.staging,
                version: (current.staging?.version ?? 0) + 1,
                ...(current.staging?.playblast === undefined ? {} : { playblast: current.staging.playblast }),
              },
          },
        });
      if (command.blocking !== undefined) {
        for (const shot of orderedShots(next)) {
          if (!shot.staging || (shot.staging.cast !== undefined && shot.staging.sets !== undefined)) continue;
          const problems = stageProblems(resolvedShotStaging(next, shot.staging), shot.durationSec ?? 4);
          if (problems.length) throw new SceneOperationRefused(problems.map(problem => `Shot ${shot.number}: ${problem}`));
        }
      }
      return next;
    }
    case "insert-shot": {
      const production = bundle.productions.find(p => p.meta.id === productionId);
      if (!production) throw new SceneOperationRefused([`production ${productionId} is not in this world`]);
      // Ids clear the WHOLE production, never just this scene: takes and selections key by bare
      // shot id, so a per-scene number would collide with another scene's shot 3.
      const taken = production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => shot.id));
      refuseUnwearableLooks(bundle, command.shot.description, command.shot.looks, "this shot");
      refuseUnseenView(bundle, record, command.shot.description, command.shot.view, "this shot");
      return insertShot(record, {
        shot: { ...command.shot, id: newShotId(taken) } as Omit<Shot, "number">,
        at: command.at,
      });
    }
    case "move-shot":
      return moveShot(record, { shotId: command.shotId, to: command.to });
    case "duplicate-shot": {
      const production = bundle.productions.find(p => p.meta.id === productionId);
      if (!production) throw new SceneOperationRefused([`production ${productionId} is not in this world`]);
      const taken = production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => shot.id));
      return duplicateShot(record, { shotId: command.shotId, newShotId: newShotId(taken) });
    }
    case "edit-shot": {
      if ("staging" in command.change) {
        throw new SceneOperationRefused(["Stage state must be changed through edit-stage"]);
      }
      // A retimed shot carries its staging with it: the end key is the end pose and sits at the
      // shot's length, so a duration edit that left the keys alone would leave a staging (and
      // its beats) describing seconds the shot no longer has. The version moves with it, which
      // is what marks a playblast recorded at the old length stale.
      const current = orderedShots(record).find((candidate) => candidate.id === command.shotId);
      if (current && command.change.covers?.length && hasShotOnlyLine(current) &&
        hasShotOnlyLine({ ...current, ...command.change, covers: [] })) {
        throw new SceneOperationRefused(["This shot has its own spoken line. Choose another shot or edit the line first."]);
      }
      if (current !== undefined) refuseUnwearableLooks(bundle, command.change.description ?? current.description, command.change.looks, `shot ${current.number}`);
      if (current !== undefined) refuseUnseenView(bundle, record, command.change.description ?? current.description, command.change.view, `shot ${current.number}`);
      const retimed = command.change.durationSec !== undefined && current?.staging !== undefined
        ? stagingRetimed(current.staging, command.change.durationSec, current.durationSec ?? 4)
        : undefined;
      // A camera written in words (issue 1820) is solved again when the shot's length or lens moves,
      // so it still frames what the words say rather than what the old numbers did.
      let staging = retimed ?? current?.staging;
      if (current !== undefined && staging !== undefined && staging.keys.some((key) => key.frame !== undefined) && (retimed !== undefined || command.change.framing !== undefined)) {
        const lens = effectiveFraming(record, { ...current, ...command.change } as Shot).lens;
        const reframed = stageReframed(resolvedShotStaging(record, staging), command.change.durationSec ?? current.durationSec ?? 4, "16:9", lens);
        if (JSON.stringify(reframed.keys) !== JSON.stringify(staging.keys)) staging = { ...staging, keys: reframed.keys };
      }
      const change = staging === undefined || staging === current?.staging
        ? command.change
        : { ...command.change, staging: { ...staging, version: (current?.staging?.version ?? 0) + 1 } };
      return editShot(record, { shotId: command.shotId, change });
    }
    case "set-prompt-override": {
      const shot = orderedShots(record).find((candidate) => candidate.id === command.shotId);
      if (shot === undefined) throw new SceneOperationRefused([`shot ${command.shotId} is not in this scene`]);
      if (command.text === null) {
        return editShot(record, { shotId: command.shotId, change: { promptOverride: undefined } });
      }
      const sheetVersions: Record<string, number> = {};
      // The place the prompt was written in: the shot's own when it cites one (issue 3152).
      const place = shotPlaceId(record, shot, bundle.sheets);
      for (const slug of new Set([...parseMentions(shot.description), ...(place ? [place] : [])])) {
        const sheet = bundle.sheets.find((candidate) => candidate.id === slug);
        if (sheet !== undefined) sheetVersions[slug] = sheet.version;
      }
      return editShot(record, {
        shotId: command.shotId,
        change: { promptOverride: { text: command.text, sheetVersions, ...(command.capability ? { capability: command.capability } : {}) } },
      });
    }
    case "delete-shot": {
      // The live-dependency blockers were derived before the gate opened; what is left is the
      // graph's own refusal and the selection that must ride this commit.
      const next = deleteShot(record, { shotId: command.shotId });
      return next;
    }
    case "set-board-override":
      return setBoardOverride(record, { shotId: command.shotId, override: command.override });
    case "clear-board-override":
      return clearBoardOverride(record, { shotId: command.shotId, override: command.override });
    case "set-board-target":
      return setBoardTarget(record, { targetSec: command.targetSec });
    case "move-board-boundary":
      return moveBoardBoundary(record, command);
    case "set-board-prompt":
      return setBoardPrompt(record, command);
    case "clear-board-prompt":
      return clearBoardPrompt(record, command);
    case "set-score":
      return editScore(record, command.score);
  }
}

/** One prospective version with production-wide identities reserved by preceding commands. */
export function sceneCommandBatchCandidate(bundle: WorldBundle, productionId: string, record: SceneRecord, commands: readonly SemanticSceneCommand[], newShotId: NewShotId = nextShotIdIn): GraphScene {
  if (commands.length === 0 || commands.length > 24) throw new SceneOperationRefused(["A scene batch needs between one and 24 commands."]);
  let next = record;
  for (const command of commands) {
    const working = { ...bundle, productions: bundle.productions.map(p => p.meta.id !== productionId ? p :
      { ...p, scenes: p.scenes.map(s => s.id === record.id ? next : s) }) };
    next = sceneCommandCandidate(working, productionId, next, command, newShotId);
  }
  // JSON is the durable representation: explicit undefined patches must not make a recovered
  // plan differ from the same resulting record calculated at approval.
  return JSON.parse(JSON.stringify({ ...next, version: record.version + 1 })) as GraphScene;
}
