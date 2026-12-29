import { PromptTools } from "../../components/prompt-tools.js";
import { createPortal } from "react-dom";
import { useCompact } from "../../lib/media-query.js";
import { useEffect, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import {
  DEFAULT_SHOT_SEC,
  assemblePrompt,
  beatPlayback,
  chapterLooksOf,
  deriveRehearsalLines,
  lookHoldingScope,
  orderedLocationViews,
  sceneBeats,
  overrideStaleAgainst,
  promptFor,
  sceneUnderLook,
  productionShape,
  propSlug,
  resolveCast,
  resolvePropStates,
  shotCoverage,
  shotLookId,
  shotPlaces,
  shotSingsToSong,
  shotSpeakers,
  shotViewChoice,
  shotViewLabel,
  withoutMention,
  type ClientMessage,
  type ProductionBundle,
  type SceneRecord,
  type Shot,
  type ShotFraming,
  type WorldBundle,
} from "@arke-studio/contracts";
import { BenchBrief } from "../../components/bench-brief.js";
import { Checkbox, Select } from "../../components/ui.js";
import { Archive, FileText, ImageMark, LinkMark, Minus, More, Plus, Speaker, StickyNote, Timer, Users, VideoMark, X } from "../../components/icons.js";
import { characterPortraitPath, locationPortraitPath, Portrait } from "../../components/portrait.js";
import { lookTileLabel } from "../../lib/look-tile-label.js";
import { lookPickerLabels } from "../production-cast.js";
import { mentionNames, scriptWords } from "./mentions.js";
import { BeatLineEditor } from "./beat-line-editor.js";
import { lineVoices, useTableReadPlan } from "./table-read.js";

type Command = Extract<ClientMessage, { kind: "scene-command" }>["command"];
type EditShot = Extract<Command, { kind: "edit-shot" }>;

/** The camera vocabulary (turn 97, 14d). Display words, owned by SPEC-012 — the schema stays strings. */
export const CAMERA_FIELDS: Array<{ key: Exclude<keyof ShotFraming, "grade">; label: string; options: string[] }> = [
  { key: "size", label: "size", options: ["Extreme wide", "Wide", "Full", "Medium", "Medium close-up", "Close-up", "Extreme close-up", "Over the shoulder", "Two shot"] },
  { key: "angle", label: "angle", options: ["Eye level", "Low angle", "High angle", "Overhead", "Dutch tilt", "Ground level"] },
  { key: "lens", label: "lens", options: ["18mm", "24mm", "35mm", "50mm", "85mm", "135mm"] },
  { key: "focus", label: "focus", options: ["Deep focus", "Shallow", "Very shallow", "Rack focus"] },
  { key: "movement", label: "movement", options: ["Static", "Slow push-in", "Pull back", "Pan left", "Pan right", "Tilt up", "Tilt down", "Tracking, lateral", "Dolly, follow", "Crane up", "Orbit", "Handheld"] },
  { key: "pace", label: "pace", options: ["Very slow", "Slow", "Steady", "Brisk"] },
  { key: "lighting", label: "lighting", options: ["Blue hour", "Practical lantern", "Moonlight", "Overcast", "Firelight", "Backlit silhouette", "Hard noon", "Soft window"] },
  { key: "timeOfDay", label: "time", options: ["Dawn", "Day", "Dusk", "Night"] },
];

/**
 * The shot's fields as one column of cards (design turn 145, 145b/145c): Script, Frame prompt,
 * Notes, Camera, Timing, Continuity, Sound, Props — in that order and no other. Every editor
 * saves where it stands, through the one scene writer; a refused write leaves the person's
 * words in the box to blur again rather than putting the old value back over them.
 *
 * Performance (issue 3449) came after the turn and sits above Notes, drawn as Notes is: a shot
 * had nowhere to say how it is acted, and a check that asks for the note needs a place to write it.
 * Where everyone is as the shot opens and ends (issue 3453) is two rows and a switch of Continuity,
 * not a card: it is what a cut keeps.
 */
export function ShotFields({
  primarySlot = null,
  world,
  production,
  scene,
  shot,
  previous,
  digests,
  locked,
  refusalVersion,
  onCommand,
  onOpenCharacter,
}: {
  primarySlot?: HTMLElement | null;
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  shot: Shot;
  /** The shot before this one in the scene, for the two continuity switches. */
  previous: Shot | null;
  digests: ReadonlyMap<string, string>;
  locked: boolean;
  refusalVersion: number;
  onCommand: (command: Command) => boolean;
  onOpenCharacter: (sheetId: string, trigger: HTMLElement) => void;
}) {
  const sheets = world.sheets;
  const slug = world.meta.slug;
  const edit = (change: EditShot["change"], clear?: NonNullable<EditShot["clear"]>) =>
    onCommand({ kind: "edit-shot", shotId: shot.id, change, ...(clear === undefined ? {} : { clear }) });
  const mentionOptions = sheets.map((sheet) => ({
    token: sheet.id,
    kind: "image" as const,
    name: sheet.name,
    meta: `${sheet.type} · v${sheet.version}`,
    imagePath: sheet.type === "location" ? locationPortraitPath(world, sheet.id) : characterPortraitPath(world, sheet.id),
  }));

  // ---- Script -------------------------------------------------------------------------------
  const [scriptDraft, setScriptDraft] = useState(shot.description);
  const [scriptFocused, setScriptFocused] = useState(false);
  const names = useMemo(() => mentionNames(sheets, world.props), [sheets, world.props]);
  useEffect(() => { setScriptDraft(shot.description); }, [shot.description]);
  const commitScript = (next: string) => {
    if (locked || next === shot.description) return;
    if (!edit({ description: next })) setScriptDraft(shot.description);
  };

  // ---- Frame prompt -------------------------------------------------------------------------
  const style = production.meta.styleOverride?.trim() || world.artDirection.description;
  const capability = "image" as const;
  // The production's look lies beneath the scene's camera, as it does where the plan assembles it.
  const looked = sceneUnderLook(scene, production.meta.look);
  const assembledPrompt = assemblePrompt(world.meta, sheets, looked, shot, style, undefined, capability);
  const currentPrompt = promptFor(world.meta, sheets, looked, shot, style, undefined, capability);
  // A still-image editor must not replace the video override it cannot display.
  const videoOverride = shot.promptOverride !== undefined && (shot.promptOverride.capability === "video" ||
    (shot.promptOverride.capability === undefined && productionShape(production.meta).dispatchCapability === "video"));
  const durableOverride = videoOverride ? null : shot.promptOverride?.text ?? null;
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [promptWhole, setPromptWhole] = useState(false);
  const promptDirty = useRef(false);
  /** A prompt write the blur admitted and the durable override has not yet matched. */
  const promptWrite = useRef<{ expected: string | null; refusalVersion: number } | null>(null);
  const pendingRebuildVersion = useRef<number | null>(null);
  const promptValue = promptDraft ?? currentPrompt.text;
  useEffect(() => {
    // The write landed: the durable prompt is the draft, so the draft can go.
    if (promptWrite.current !== null && durableOverride === promptWrite.current.expected) {
      promptWrite.current = null;
      if (!promptDirty.current) setPromptDraft(null);
    }
    if (durableOverride === null) pendingRebuildVersion.current = null;
  }, [durableOverride]);
  useEffect(() => {
    // A refusal answers the write in flight: the draft is the person's again, to send once more.
    if (promptWrite.current !== null && promptWrite.current.refusalVersion !== refusalVersion) {
      promptWrite.current = null;
      promptDirty.current = true;
    }
    if (pendingRebuildVersion.current !== null && pendingRebuildVersion.current !== refusalVersion) {
      pendingRebuildVersion.current = null;
      promptDirty.current = false;
      setPromptDraft(null);
    }
  }, [refusalVersion]);
  const commitPrompt = (value: string) => {
    if (videoOverride || locked) return;
    const next = value.trim();
    promptDirty.current = false;
    if (next === currentPrompt.text.trim()) {
      setPromptDraft(null);
      return;
    }
    const replacement = next === "" || next === assembledPrompt.trim() ? null : next;
    if (!onCommand({ kind: "set-prompt-override", shotId: shot.id, text: replacement, capability })) {
      promptDirty.current = true;
      setPromptDraft(value);
      return;
    }
    promptWrite.current = { expected: replacement, refusalVersion };
    setPromptDraft(value);
  };
  // Rebuild drops whatever was typed and reads the prompt off the current script again. Only a
  // durable override needs a command; a local draft is just let go.
  const canRebuild = durableOverride !== null || promptDraft !== null;
  const rebuildPrompt = () => {
    if (videoOverride || locked) return;
    promptDirty.current = false;
    if (durableOverride === null) {
      setPromptDraft(null);
      return;
    }
    if (onCommand({ kind: "set-prompt-override", shotId: shot.id, text: null, capability })) {
      pendingRebuildVersion.current = refusalVersion;
      promptWrite.current = { expected: null, refusalVersion };
      setPromptDraft(assembledPrompt);
    } else {
      setPromptDraft(null);
    }
  };
  const coverage = shotCoverage(shot, digests);
  const stale = overrideStaleAgainst(shot, [...sheets]);
  const refs = resolveCast(shot.description, [...sheets]).cast;
  // What a cited character brings to this shot (SPEC-044 R-22): voice where they speak in it,
  // by the same resolution the planner and the dialog use; look where the shot cites them.
  const speakers = shotSpeakers(scene, [shot]).speakers;
  /*
   * What a cited character wears in this shot (issue 3178): one of their costume looks, or what
   * the shot would wear without a choice — the scene's look, the production's, the main photo —
   * named by what it is. A character with no costume looks has nothing to choose, so no picker.
   */
  const lookPicker = (sheetId: string, name: string): ReactNode => {
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId) ?? null;
    const costumes = chapterLooksOf(kit);
    const chosen = shotLookId(shot, sheetId);
    if (costumes.length === 0 && chosen === undefined) return null;
    const labels = lookPickerLabels(costumes);
    const inherited = lookHoldingScope(kit, { kind: "scene", productionId: production.meta.id, sceneId: scene.id })
      ?? lookHoldingScope(kit, { kind: "production", productionId: production.meta.id });
    const fallback = inherited === undefined
      ? "Main photo"
      : `${inherited.name ?? lookTileLabel(inherited.prompt, inherited.kind)} · ${inherited.attachedTo?.kind === "scene" ? "scene" : "production"}`;
    const missing = chosen !== undefined && !costumes.some((look) => look.id === chosen);
    return (
      <Select
        label={`${name}'s look`}
        className="fy-shot__select"
        wrapClassName="fy-shot__look"
        value={chosen ?? ""}
        disabled={locked}
        onChange={(event) => {
          const lookId = event.target.value;
          const others = (shot.looks ?? []).filter((entry) => entry.sheetId !== sheetId);
          const next = lookId === "" ? others : [...others, { sheetId, lookId }];
          if (next.length > 0) edit({ looks: next });
          else edit({}, ["looks"]);
        }}
      >
        <option value="">{fallback}</option>
        {missing ? <option value={chosen} disabled>Look missing</option> : null}
        {costumes.map((look) => <option key={look.id} value={look.id}>{labels.get(look.id)}</option>)}
      </Select>
    );
  };
  /*
   * Which side of a place this shot is seen from (issue 3367): one of the place's views, or what
   * the shot is sent with without a choice — the scene's plate, else the establishing view. A
   * place with one view has nothing to choose, so no picker. A shot names one view, so choosing
   * one here replaces a choice made for another place the shot cites.
   */
  const viewPicker = (sheetId: string, name: string): ReactNode => {
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId) ?? null;
    const views = kit === null ? [] : orderedLocationViews(kit);
    const chosen = shot.view?.location === sheetId ? shot.view.viewId : undefined;
    if (views.length < 2 && chosen === undefined) return null;
    const plate = lookHoldingScope(kit, { kind: "scene", productionId: production.meta.id, sceneId: scene.id });
    const plated = plate === undefined ? undefined : views.find((view) => view.id === plate.id);
    const establishing = views.find((view) => view.id === kit?.establishingViewId) ?? views[0];
    const fallback = plated !== undefined ? `${plated.name} · scene` : establishing !== undefined ? `${establishing.name} · establishing` : "Establishing view";
    const choice = shotViewChoice(scene, shot, sheets, world.referenceKits);
    const replaced = chosen !== undefined && !views.some((view) => view.id === chosen);
    return (
      <Select
        label={`${name}'s view`}
        className="fy-shot__select"
        wrapClassName="fy-shot__view"
        value={chosen ?? ""}
        disabled={locked}
        onChange={(event) => {
          const viewId = event.target.value;
          if (viewId === "") edit({}, ["view"]);
          else edit({ view: { location: sheetId, viewId } });
        }}
      >
        <option value="">{fallback}</option>
        {replaced ? <option value={chosen} disabled>{choice === undefined ? "View missing" : shotViewLabel(choice)}</option> : null}
        {views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
      </Select>
    );
  };
  // The scene's place, for a shot set there that does not cite it: it has no chip of its own to
  // sit beside, and its views are as much the shot's to choose as a cited place's.
  const inherited = scene.inherits?.location;
  const ownPlace = inherited !== undefined && !refs.some((entry) => entry.sheet.id === inherited) && shotPlaces(scene, shot, sheets).includes(inherited)
    ? sheets.find((sheet) => sheet.id === inherited && sheet.type === "location")
    : undefined;
  const ownPlacePicker = ownPlace === undefined ? null : viewPicker(ownPlace.id, ownPlace.name);

  // ---- Camera --------------------------------------------------------------------------------
  const framingSet = (key: keyof ShotFraming, value: string | undefined) => {
    const framing = { ...shot.framing };
    if (value === undefined) delete framing[key];
    else framing[key] = value;
    if (Object.keys(framing).length > 0) edit({ framing });
    else edit({}, ["framing"]);
  };

  // ---- Timing --------------------------------------------------------------------------------
  const durationSec = shot.durationSec ?? DEFAULT_SHOT_SEC;
  const beats = shot.beats ?? [];
  const setBeats = (next: Shot["beats"]) => (next !== undefined && next.length > 0 ? edit({ beats: next }) : edit({}, ["beats"]));

  // ---- Continuity ----------------------------------------------------------------------------
  /*
   * One place that knows when `continuity` collapses to nothing. Written inline, each control
   * has to remember the other two, and the one that forgets deletes an authored field when its
   * own is cleared — which is exactly what happened to `audio` once (review 2026-08-22).
   */
  const continuitySet = (change: Partial<NonNullable<Shot["continuity"]>>) => {
    const merged: Record<string, unknown> = { ...shot.continuity, ...change };
    for (const [key, value] of Object.entries(merged)) if (value === undefined || value === false) delete merged[key];
    if (Object.keys(merged).length > 0) edit({ continuity: merged as NonNullable<Shot["continuity"]> });
    else edit({}, ["continuity"]);
  };
  /*
   * Where everyone is as the shot opens and ends, and whether the cut into it jumps (issue 3453),
   * drawn in Continuity and kept as a field of its own: collapsed to nothing the same way.
   */
  const whereaboutsSet = (change: Partial<NonNullable<Shot["whereabouts"]>>) => {
    const merged: Record<string, unknown> = { ...shot.whereabouts, ...change };
    for (const [key, value] of Object.entries(merged)) if (value === undefined || value === false || value === "") delete merged[key];
    return Object.keys(merged).length > 0 ? edit({ whereabouts: merged as NonNullable<Shot["whereabouts"]> }) : edit({}, ["whereabouts"]);
  };

  // ---- Beat (turn 174) -----------------------------------------------------------------------
  /*
   * A visual novel reads this shot as a beat: its lines are the covered script blocks, voiced by
   * the table read, and `beat` says how it moves on and how its picture moves. Like continuity,
   * one place knows when the object collapses to nothing, so clearing the last field clears it.
   */
  const playsAsBeats = productionShape(production.meta).playsAsBeats;
  const beatLinesToPlan = useMemo(
    () => (playsAsBeats ? deriveRehearsalLines(scene, world.sheets, { narration: true }) : []),
    [playsAsBeats, scene, world.sheets],
  );
  const tableRead = useTableReadPlan({ worldId: world.meta.worldId, production, scene, lines: beatLinesToPlan });
  const shotBeats = useMemo(() => (playsAsBeats ? sceneBeats(scene).filter((beat) => beat.shot.id === shot.id) : []), [playsAsBeats, scene, shot.id]);
  const playback = beatPlayback(shot);
  const beatSet = (change: Partial<NonNullable<Shot["beat"]>>) => {
    const merged: Record<string, unknown> = { ...shot.beat, ...change };
    for (const [key, value] of Object.entries(merged)) if (value === undefined || value === false) delete merged[key];
    if (Object.keys(merged).length > 0) edit({ beat: merged as NonNullable<Shot["beat"]> });
    else edit({}, ["beat"]);
  };

  // ---- Sound ---------------------------------------------------------------------------------
  const audioSet = (key: "line" | "ambience" | "effects", value: string) => {
    const next = value.trim();
    if (next === (shot.audio?.[key] ?? "")) return;
    const audio: Record<string, unknown> = { kind: shot.audio?.kind ?? "sfx", ...shot.audio };
    if (next === "") delete audio[key];
    else audio[key] = next;
    // The kind survives a cleared field: it is the one required field, and emptying the last box
    // once deleted an authored `silence` outright. Only a shot that never had audio collapses.
    const has = audio.line || audio.ambience || audio.effects || audio.speaker;
    if (has || shot.audio?.kind !== undefined) edit({ audio: audio as NonNullable<Shot["audio"]> });
    else edit({}, ["audio"]);
  };

  // ---- Props ---------------------------------------------------------------------------------
  const cited = resolvePropStates(shot, world.props);
  const uncited = world.props.filter((prop) => !cited.some((entry) => entry.propId === prop.id));
  const [citing, setCiting] = useState(false);

  const compact = useCompact();
  const [cameraExpanded, setCameraExpanded] = useState(false);
  const cameraOrder = ["size", "angle", "movement", "lens"];
  const cameraFields = compact && !cameraExpanded ? cameraOrder.map(key => CAMERA_FIELDS.find(field => field.key === key)!) : CAMERA_FIELDS;
  const disabled = locked;
  const primaryFields = <>
      <Section icon={<FileText size={15} />} name="Script">
        <div
          className="fy-shot__script fy-swrow__scripteditor"
          title="Write what happens · type @ to name anything in the world"
          onFocus={() => setScriptFocused(true)}
          onBlur={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setScriptFocused(false);
            commitScript(event.currentTarget.querySelector("textarea")?.value ?? scriptDraft);
          }}
        >
          <BenchBrief
            value={scriptDraft}
            onChange={setScriptDraft}
            options={mentionOptions}
            worldSlug={slug}
            underlay={scriptWords(scriptDraft, names, scriptFocused ? "edit" : "read")}
            label={`Script for shot ${shot.number}`}
            placeholder="What happens in this shot…"
            disabled={disabled}
          />
        </div>
      </Section>

      <Section
        icon={<ImageMark size={15} />}
        name="Frame prompt"
        // The whole card is the prompt's blur boundary, so moving to Rebuild or View full prompt
        // commits nothing: Rebuild drops the draft, and a write on the way to it would land first.
        onBlur={(event) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
          if (!promptDirty.current) return;
          commitPrompt(event.currentTarget.querySelector("textarea")?.value ?? promptValue);
        }}
        head={
          <>
            {durableOverride === null ? null : <span className="fy-shot__tag">Authored</span>}
            {coverage === "changed" ? <span className="fy-shot__tag" data-tone="warning">script changed</span> : null}
            <span className="fy-shot__spacer" />
            <button type="button" className="fy-shot__link" aria-pressed={promptWhole} onClick={() => setPromptWhole((whole) => !whole)}>
              {promptWhole ? "Show less" : "View full prompt"}
            </button>
            <button type="button" className="fy-shot__link" title="Rebuild from the script, references and camera" disabled={disabled || videoOverride || !canRebuild} onClick={rebuildPrompt}>
              Rebuild
            </button>
          </>
        }
      >
        <div className="fy-shot__prompt" data-whole={promptWhole ? "true" : undefined}>
          <BenchBrief
            value={promptValue}
            onChange={(value) => { promptDirty.current = true; setPromptDraft(value); }}
            options={mentionOptions}
            worldSlug={slug}
            underlay={promptValue}
            label={`Frame prompt for shot ${shot.number}`}
            disabled={disabled || videoOverride}
          />
        </div>
        <PromptTools worldId={world.meta.worldId} target={{ productionId: production.meta.id, sceneId: scene.id, shotId: shot.id, capability: "image" }} disabled={disabled || promptDirty.current || promptWrite.current !== null} />
        {videoOverride ? <p className="fy-shot__stale">Video prompt retained. Frame editing is unavailable for this shot.</p> : null}
        {videoOverride || stale.length === 0 ? null : (
          <p className="fy-shot__stale" role="status">
            The world moved under this prompt: {stale.map((entry) => `${entry.sheetId} v${entry.from} → v${entry.to}`).join(" · ")}
          </p>
        )}
        {refs.length === 0 && ownPlacePicker === null ? null : (
          <div className="fy-shot__refs">
            {refs.map((entry) => {
              const title = `${entry.sheet.type} · v${entry.sheet.version}`;
              const inner = (
                <>
                  <span className="fy-shot__refthumb">
                    <Portrait
                      worldSlug={slug}
                      path={entry.sheet.type === "location" ? locationPortraitPath(world, entry.sheet.id) : characterPortraitPath(world, entry.sheet.id)}
                      label=""
                      radius={99}
                    />
                  </span>
                  {entry.sheet.name}
                  {entry.sheet.type === "character" ? (
                    <span className="fy-shot__refwords">{speakers.includes(entry.sheet.id) ? "voice · look" : "look"}</span>
                  ) : null}
                </>
              );
              if (entry.sheet.type !== "character") {
                const place = <span key={entry.sheet.id} className="fy-shot__ref" title={title}>{inner}</span>;
                const viewSelect = entry.sheet.type === "location" ? viewPicker(entry.sheet.id, entry.sheet.name) : null;
                return viewSelect === null ? place : <span key={entry.sheet.id} className="fy-shot__refpick">{place}{viewSelect}</span>;
              }
              const chip = (
                <button key={entry.sheet.id} type="button" className="fy-shot__ref fy-shot__ref--door" title={title} aria-haspopup="dialog" onClick={(event) => onOpenCharacter(entry.sheet.id, event.currentTarget)}>
                  {inner}
                </button>
              );
              const picker = lookPicker(entry.sheet.id, entry.sheet.name);
              return picker === null ? chip : <span key={entry.sheet.id} className="fy-shot__refpick">{chip}{picker}</span>;
            })}
            {ownPlace === undefined || ownPlacePicker === null ? null : (
              <span className="fy-shot__refpick">
                <span className="fy-shot__ref" title={`location · v${ownPlace.version} · the scene's place`}>
                  <span className="fy-shot__refthumb">
                    <Portrait worldSlug={slug} path={locationPortraitPath(world, ownPlace.id)} label="" radius={99} />
                  </span>
                  {ownPlace.name}
                </span>
                {ownPlacePicker}
              </span>
            )}
          </div>
        )}
      </Section>

  </>;
  return (
    <div className="fy-shot__fields" data-testid="shot-fields">
      {playsAsBeats ? (
        <Section icon={<Speaker size={15} />} name="Beat">
          <BeatLineEditor key={`${scene.id}/${shot.id}`} world={world} production={production} scene={scene} shotId={shot.id} beats={shotBeats}
            voices={lineVoices(tableRead.plan)} locked={locked} refusalVersion={refusalVersion} onCommand={onCommand} />
          <div className="fy-shot__row">
            <span className="fy-shot__rowlabel">advance</span>
            <span className="fy-shot__choices" role="group" aria-label="Advance">
              {/* A story plays itself (turn 246, 246h): a beat moves on after its line or holds. A
                  beat saved On tap reads as After the line, and is rewritten only when pressed. */}
              {([["voice", "After the line"], ["hold", "Hold"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={playback.advance === value} disabled={disabled}
                  onClick={() => beatSet({ advance: value })}>{value === "hold" && playback.advance !== "hold" ? `Hold ${playback.holdSec}s` : label}</button>
              ))}
            </span>
            {playback.advance === "hold" ? (
              <input
                key={playback.holdSec}
                className="fy-shot__input fy-shot__input--short"
                aria-label="Hold for seconds"
                type="number"
                min={1}
                max={60}
                step={0.5}
                defaultValue={playback.holdSec}
                disabled={disabled}
                onBlur={(event) => {
                  const next = Number(event.currentTarget.value);
                  if (!Number.isFinite(next) || next <= 0 || next > 60 || next === playback.holdSec) return;
                  beatSet({ holdSec: next });
                }}
              />
            ) : null}
          </div>
          <div className="fy-shot__row">
            <span className="fy-shot__rowlabel">movement</span>
            <span className="fy-shot__choices" role="group" aria-label="Movement">
              {([["push", "Slow push"], ["drift", "Drift"], ["none", "None"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={playback.motion === value} disabled={disabled}
                  onClick={() => beatSet({ motion: value })}>{label}</button>
              ))}
            </span>
          </div>
          <Checkbox
            className="fy-shot__check"
            label={previous === null ? "Same picture as the beat before" : `Same picture as shot ${previous.number}`}
            // The first shot has nothing before it to keep, but a flag left from before a move
            // must still be clearable, or it silently comes back when the shot moves again.
            disabled={disabled || (previous === null && shot.beat?.samePicture !== true)}
            checked={shot.beat?.samePicture ?? false}
            onChange={(event) => beatSet({ samePicture: event.target.checked || undefined })}
          />
        </Section>
      ) : null}
      {primarySlot ? createPortal(primaryFields, primarySlot) : primaryFields}

      {/* How the people in the shot play it (issue 3449), beside the script it plays: the note a
          clip's prompt carries and the checks before the shot ask for. Arke writes most of them. */}
      <LineField
        icon={<Users size={15} />}
        name="Performance"
        label={`Performance for shot ${shot.number}`}
        placeholder="How it is played…"
        value={shot.performance ?? ""}
        locked={disabled}
        refusalVersion={refusalVersion}
        onCommit={(next) => (next === "" ? edit({}, ["performance"]) : edit({ performance: next }))}
      />

      <LineField
        icon={<StickyNote size={15} />}
        name="Notes"
        label={`Notes for shot ${shot.number}`}
        placeholder="Add notes about this shot…"
        value={shot.notes ?? ""}
        locked={disabled}
        refusalVersion={refusalVersion}
        onCommit={(next) => (next === "" ? edit({}, ["notes"]) : edit({ notes: next }))}
      />

      {/* Turn 97's nine as 145b draws them. 14d's intent line is not carried: the record keeps the
          field and the prompt still reads it, but a control the turn does not draw is not a control. */}
      <Section icon={<VideoMark size={15} />} name="Camera" head={compact ? <><span className="fy-shot__spacer" /><button type="button" className="fy-shot__camera-more" aria-label={cameraExpanded ? "Fewer camera settings" : "More camera settings"} aria-expanded={cameraExpanded} onClick={() => setCameraExpanded(!cameraExpanded)}><More size={16} /></button></> : undefined}>
        <div className="fy-shot__camera">
          {cameraFields.map((field) => {
            const own = shot.framing?.[field.key];
            const inherited = scene.defaults?.[field.key];
            return (
              <label key={field.key} className="fy-shot__field" data-own={own === undefined ? undefined : "true"}>
                <span>{field.label}{own === undefined ? null : <i className="fy-shot__dot" title="overrides the scene" aria-label="overrides the scene" />}</span>
                <Select
                  label={`Shot ${field.label}`}
                  className="fy-shot__select"
                  wrapClassName="fy-shot__selectwrap"
                  value={own ?? ""}
                  disabled={disabled}
                  onChange={(event) => framingSet(field.key, event.target.value === "" ? undefined : event.target.value)}
                >
                  <option value="">{inherited !== undefined ? `${inherited} · from scene` : "from scene"}</option>
                  {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                </Select>
              </label>
            );
          })}
          <label hidden={compact && !cameraExpanded} className="fy-shot__field" data-own={shot.framing?.grade === undefined ? undefined : "true"}>
            <span>grade{shot.framing?.grade === undefined ? null : <i className="fy-shot__dot" title="overrides the scene" aria-label="overrides the scene" />}</span>
            <input
              key={shot.framing?.grade ?? ""}
              aria-label="Shot grade"
              defaultValue={shot.framing?.grade ?? ""}
              placeholder={scene.defaults?.grade === undefined ? "from scene" : `${scene.defaults.grade} · from scene`}
              disabled={disabled}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim();
                if (next === (shot.framing?.grade ?? "")) return;
                framingSet("grade", next === "" ? undefined : next);
              }}
            />
          </label>
        </div>
      </Section>

      <Section
        icon={<Timer size={15} />}
        name="Timing"
        head={
          <>
            <span className="fy-shot__spacer" />
            <button type="button" className="fy-shot__link fy-shot__add" disabled={disabled} onClick={() => setBeats([...beats, { span: `${Math.round(durationSec)}s`, text: "What happens" }])}>
              <Plus size={12} />Add beat
            </button>
          </>
        }
      >
        <div className="fy-shot__row">
          <span className="fy-shot__rowlabel">duration</span>
          <span className="fy-shot__stepper">
            <button type="button" aria-label="Shorter" disabled={disabled || durationSec <= 0.5} onClick={() => edit({ durationSec: Math.max(0.5, Math.round((durationSec - 0.5) * 2) / 2) })}><Minus size={11} /></button>
            <span>{formatSeconds(durationSec)}</span>
            <button type="button" aria-label="Longer" disabled={disabled || durationSec >= 15} onClick={() => edit({ durationSec: Math.min(15, Math.round((durationSec + 0.5) * 2) / 2) })}><Plus size={11} /></button>
          </span>
        </div>
        {/* Keyed by list shape as well as index: the inputs are uncontrolled, so after a splice
            React's index reuse would leave a deleted beat's text on screen. */}
        {beats.map((beat, index) => (
          <div key={`${beats.length}:${index}:${beat.span}:${beat.text}`} className="fy-shot__row fy-shot__beat">
            <input
              className="fy-shot__beatspan"
              aria-label={`Beat ${index + 1} span`}
              defaultValue={beat.span}
              disabled={disabled}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim();
                if (next === "" || next === beat.span) return;
                const copy = [...beats];
                copy[index] = { ...beat, span: next };
                setBeats(copy);
              }}
            />
            <input
              className="fy-shot__beattext"
              aria-label={`Beat ${index + 1}`}
              defaultValue={beat.text}
              disabled={disabled}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim();
                if (next === beat.text) return;
                const copy = [...beats];
                if (next === "") copy.splice(index, 1);
                else copy[index] = { ...beat, text: next };
                setBeats(copy);
              }}
            />
            <button type="button" className="fy-shot__remove" aria-label={`Remove beat ${index + 1}`} disabled={disabled} onClick={() => setBeats(beats.filter((_, at) => at !== index))}><Minus size={11} /></button>
          </div>
        ))}
      </Section>

      <Section icon={<LinkMark size={15} />} name="Continuity">
        <Checkbox
          className="fy-shot__check"
          label={previous === null ? "Opens on the previous shot’s last frame" : `Opens on shot ${previous.number}’s last frame`}
          disabled={disabled || previous === null}
          checked={shot.continuity?.openOnPrevious ?? false}
          onChange={(event) => continuitySet({ openOnPrevious: event.target.checked || undefined })}
        />
        {/* SPEC-019 R-50: the stronger neighbour of the box above — a frame keeps the
            composition and loses the motion and the audio under it. */}
        <Checkbox
          className="fy-shot__check"
          label={previous === null ? "Continues the previous shot" : `Continues shot ${previous.number}`}
          disabled={disabled || previous === null}
          checked={shot.continuity?.continuesPrevious ?? false}
          onChange={(event) => continuitySet({ continuesPrevious: event.target.checked || undefined })}
        />
        {/* Issue 3453: the cut into this shot jumps on purpose, so where everyone is is not held to
            where the shot before left them. */}
        <Checkbox
          className="fy-shot__check"
          label={previous === null ? "Jumps in time or place" : `Jumps from shot ${previous.number} in time or place`}
          disabled={disabled || previous === null}
          checked={shot.whereabouts?.jump ?? false}
          onChange={(event) => whereaboutsSet({ jump: event.target.checked || undefined })}
        />
        {/* Issue 3185: this shot's clip from a frame or from the cast and place pictures, where it
            differs from the production. The first option follows the production and says how. */}
        <div className="fy-shot__row">
          <span className="fy-shot__rowlabel">clip</span>
          <Select
            label="Clip from"
            className="fy-shot__select"
            value={shot.continuity?.clipsFrom ?? ""}
            disabled={disabled}
            onChange={(event) => continuitySet({ clipsFrom: event.target.value === "frames" || event.target.value === "references" ? event.target.value : undefined })}
          >
            <option value="">{production.meta.clipsFrom === "references" ? "Production · from references" : "Production · from frames"}</option>
            <option value="frames">From frames</option>
            <option value="references">From references</option>
          </Select>
        </div>
        <div className="fy-shot__row">
          <span className="fy-shot__rowlabel">keep out</span>
          <input
            key={shot.continuity?.keepOut ?? ""}
            className="fy-shot__input"
            aria-label="Keep out of frame"
            defaultValue={shot.continuity?.keepOut ?? ""}
            placeholder="Modern boats, text, lens flare"
            disabled={disabled}
            onBlur={(event) => {
              const next = event.currentTarget.value.trim();
              if (next === (shot.continuity?.keepOut ?? "")) return;
              continuitySet({ keepOut: next === "" ? undefined : next });
            }}
          />
        </div>
        {/* Issue 3453: where each person and prop is as the shot opens and as it ends, a line each
            from its @mention. The checks before the shot hold the opening to the shot before's end. */}
        {(["opens", "ends"] as const).map((side) => (
          <div className="fy-shot__row fy-shot__row--lines" key={side}>
            <span className="fy-shot__rowlabel">{side}</span>
            <LineBox
              className="fy-shot__input fy-shot__input--lines"
              label={`Where everyone is as shot ${shot.number} ${side}`}
              placeholder="@name where, holding what"
              value={shot.whereabouts?.[side] ?? ""}
              locked={disabled}
              refusalVersion={refusalVersion}
              onCommit={(next) => whereaboutsSet(side === "opens" ? { opens: next || undefined } : { ends: next || undefined })}
            />
          </div>
        ))}
      </Section>

      <Section icon={<Speaker size={15} />} name="Sound">
        {/* Issue 3186: in a production cut to a song, a singer's shot sends its slice of the song
            for lip sync. On marks the shot's sound as the song; off keeps the sound and opts out. */}
        {production.spine === null ? null : (
          <Checkbox
            className="fy-shot__check"
            label="Sings to the song"
            disabled={disabled}
            checked={shotSingsToSong(shot)}
            onChange={(event) => {
              const audio: NonNullable<Shot["audio"]> = { ...(shot.audio ?? { kind: "music" }) };
              delete audio.lipSync;
              edit({ audio: event.target.checked
                ? { ...audio, kind: shotSingsToSong({ audio }) ? audio.kind : "music" }
                : { ...audio, lipSync: false } });
            }}
          />
        )}
        {([["line", "dialogue", "None · the shot is silent"], ["ambience", "ambience", "The bed under the line"], ["effects", "effects", "The hits beside it"]] as const).map(([key, label, placeholder]) => (
          <div key={key} className="fy-shot__row">
            <span className="fy-shot__rowlabel">{label}</span>
            <input
              key={shot.audio?.[key] ?? ""}
              className="fy-shot__input"
              aria-label={`Sound · ${label}`}
              defaultValue={shot.audio?.[key] ?? ""}
              placeholder={placeholder}
              disabled={disabled}
              onBlur={(event) => audioSet(key, event.currentTarget.value)}
            />
          </div>
        ))}
      </Section>

      <Section
        icon={<Archive size={15} />}
        name="Props"
        head={
          <>
            <span className="fy-shot__spacer" />
            {citing ? (
              <Select
                label="Cite a prop"
                className="fy-shot__select"
                wrapClassName="fy-shot__cite"
                autoFocus
                defaultValue=""
                disabled={disabled}
                onChange={(event) => {
                  const prop = world.props.find((candidate) => candidate.id === event.target.value);
                  // Citing is a mention: the script is the reference list, for props as for sheets.
                  if (prop !== undefined) edit({ description: `${shot.description.replace(/\s*$/, "")} @${propSlug(prop.name)}`.trim() });
                  setCiting(false);
                }}
                onBlur={() => setCiting(false)}
              >
                <option value="" disabled>Pick a prop…</option>
                {uncited.map((prop) => <option key={prop.id} value={prop.id}>{prop.name}</option>)}
              </Select>
            ) : (
              <button type="button" className="fy-shot__link fy-shot__add" disabled={disabled || uncited.length === 0} onClick={() => setCiting(true)}>
                <Plus size={12} />Cite a prop
              </button>
            )}
          </>
        }
      >
        {cited.map((entry) => {
          const prop = world.props.find((candidate) => candidate.id === entry.propId)!;
          return (
            <div key={entry.propId} className="fy-shot__row">
              <span className="fy-shot__prop"><Archive size={13} />{entry.propName}</span>
              <Select
                label={`${entry.propName} state for this shot`}
                className="fy-shot__select"
                wrapClassName="fy-shot__propstate"
                value={entry.stateId ?? ""}
                disabled={disabled}
                onChange={(event) => {
                  const stateId = event.target.value;
                  const others = (shot.propStates ?? []).filter((candidate) => candidate.propId !== entry.propId);
                  const next = stateId === "" ? others : [...others, { propId: entry.propId, stateId }];
                  edit({ propStates: next });
                }}
              >
                <option value="">unresolved</option>
                {prop.states.map((state) => <option key={state.id} value={state.id}>{state.name}{state.reference ? "" : " · no reference"}</option>)}
              </Select>
              <button
                type="button"
                className="fy-shot__remove"
                aria-label={`Remove ${entry.propName}`}
                disabled={disabled}
                onClick={() => {
                  const cleaned = withoutMention(shot.description, propSlug(prop.name));
                  const others = (shot.propStates ?? []).filter((candidate) => candidate.propId !== entry.propId);
                  edit({ description: cleaned, propStates: others });
                }}
              ><X size={11} /></button>
            </div>
          );
        })}
      </Section>
    </div>
  );
}

function Section({ icon, name, head, children, onBlur }: { icon: ReactNode; name: string; head?: ReactNode; children: ReactNode; onBlur?: (event: FocusEvent<HTMLElement>) => void }) {
  return (
    <section className="fy-shot__section" data-field={name} aria-label={name} onBlur={onBlur}>
      <div className="fy-shot__sectionhead">
        <span className="fy-shot__sectionicon">{icon}</span>
        <span className="fy-shot__sectionname">{name}</span>
        {head}
      </div>
      <div className="fy-shot__sectionbody">{children}</div>
    </section>
  );
}

interface LineBoxProps {
  label: string;
  placeholder: string;
  /** The durable words; empty when the shot has none. */
  value: string;
  locked: boolean;
  refusalVersion: number;
  /** Write the trimmed words, or clear the field when they are empty; false when the write was not sent. */
  onCommit: (next: string) => boolean;
}

/**
 * A card that is one line until written in (turn 143 by way of 145): the line is the card. Notes,
 * and the shot's performance (issue 3449).
 */
function LineField({ icon, name, ...box }: LineBoxProps & { icon: ReactNode; name: string }) {
  return (
    <section className="fy-shot__section fy-shot__section--notes" data-field={name}>
      <span className="fy-shot__sectionicon">{icon}</span>
      <span className="fy-shot__sectionname">{name}</span>
      <LineBox className="fy-shot__notes" {...box} />
    </section>
  );
}

/**
 * Words that are one line until written in, then as tall as they are: a line card's, and the rows
 * that say where everyone is as the shot opens and ends (issue 3453). Saved on blur, cleared when
 * emptied, and a refused write leaves the person's words in the box to blur again.
 */
function LineBox({ className, label, placeholder, value, locked, refusalVersion, onCommit }: LineBoxProps & { className: string }) {
  const [draft, setDraft] = useState(value);
  /** The words last written and not yet durable, so a second blur does not write them twice. */
  const sent = useRef<string | null>(null);
  // One line until written in, then as tall as the words: measured on mount and on every change,
  // not only while typing, or saved words of three lines open clipped to one.
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = box.current;
    if (area === null || typeof area.scrollHeight !== "number") return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [draft]);
  useEffect(() => {
    sent.current = null;
    setDraft(value);
  }, [value]);
  useEffect(() => { sent.current = null; }, [refusalVersion]);
  const commit = (said: string) => {
    const next = said.trim();
    if (locked || next === value || next === sent.current) return;
    if (onCommit(next)) sent.current = next;
  };
  return (
    <textarea
      ref={box}
      className={className}
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      disabled={locked}
      rows={1}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => commit(event.currentTarget.value)}
    />
  );
}

function formatSeconds(seconds: number): string {
  return Number.isInteger(seconds) ? `${seconds}s` : `${seconds.toFixed(1)}s`;
}
