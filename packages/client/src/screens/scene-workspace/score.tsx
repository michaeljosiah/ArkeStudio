import { lazy, Suspense, useMemo, useState, type CSSProperties } from "react";
import {
  STAGE_CAST_COLOURS,
  actionLinkChoices,
  characterLabels,
  dialogueLinkChoices,
  openingFinding,
  narrationFindings,
  pickableSheets,
  turnFindings,
  planCast,
  sceneScore,
  sceneUnderLook,
  screenplayEntryShots,
  scoreCoverage,
  takeShotCast,
  type ArtifactSidecar,
  type ProductionBundle,
  type SceneRecord,
  type SceneScore,
  type ScoreLine,
  type ScriptBlock,
  type Sheet,
  type WorldBundle,
} from "@arke-studio/contracts";
import { mediaUrl } from "../../lib/media.js";
import { ChevronDown, Pulse, Sparkle } from "../../components/icons.js";
import { Button, Select } from "../../components/ui.js";
import { usePopover } from "../../components/menu.js";
import { shotPicturePath, type WorkspaceBoardPack } from "./boards.js";
import { sceneCast } from "./cast-picker.js";
import type { SceneWriter } from "./scene-writer.js";

// Keep the chapter editor off the startup path until the director opens coverage.
const ScoreWords = lazy(() => import("./score-words.js").then(module => ({ default: module.ScoreWords })));
const DialogueShots = lazy(() => import("./dialogue-shots.js").then(module => ({ default: module.DialogueShots })));

/*
 * The Score tab (design turns 291 and 292, issue 3511): the scene as a director reads it on a set.
 * Read is a screenplay with pictures: each beat on a rule with the strip of its cut, and each line
 * beside the picture of the set-up it plays on. Shot coverage makes individual repairs through
 * the same scene writer as the storyboard.
 */

/** A colour from the cast palette as CSS: the Plan's numbers, never a literal in the source. */
const colourOf = (colour: number): string => `#${colour.toString(16).padStart(6, "0")}`;

/**
 * Each person's colour, as the Plan gives it (turn 285): by their place in the scene's blocking,
 * then, for anyone the blocking does not hold, by the order the header shows the cast in. One
 * person reads in one colour on the Plan, the Stage and the Score.
 */
export function scoreColours(scene: SceneRecord, sheets: readonly Sheet[]): Map<string, string> {
  const order: string[] = planCast(scene).map((figure) => figure.sheetId);
  for (const sheetId of sceneCast(scene, sheets)) if (!order.includes(sheetId)) order.push(sheetId);
  return new Map(order.map((sheetId, index) => [sheetId, colourOf(STAGE_CAST_COLOURS[index % STAGE_CAST_COLOURS.length]!)]));
}

/** The scene's Score, with the beats its boards plan it in. */
export function useSceneScore(input: { scene: SceneRecord; production: ProductionBundle; sheets: readonly Sheet[]; boardPack: WorkspaceBoardPack }): SceneScore {
  const { scene, production, sheets, boardPack } = input;
  return useMemo(() => {
    const names = new Map(sheets.map((sheet) => [sheet.id, sheet.name]));
    for (const [id, { label }] of characterLabels(sheets)) names.set(id, label);
    return sceneScore({
      scene,
      beats: boardPack.ok ? boardPack.boards.map((board) => board.memberShotIds) : [],
      defaults: sceneUnderLook(scene, production.meta.look).defaults,
      nameOf: (sheetId) => names.get(sheetId),
    });
  }, [scene, production.meta.look, sheets, boardPack]);
}

/** The line the Score's tab row carries where the storyboard's controls stand: `v14 · 11 beats · 4 set-ups`. */
export function scoreDataLine(scene: SceneRecord, score: SceneScore): string {
  if (score.beats.length === 0) return "No Score yet";
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return `v${scene.version} · ${count(score.beats.length, "beat")} · ${count(score.setUps.length, "set-up")}`;
}

/** The scene heading: where and when, as the screenplay sets it. */
export function sceneHeading(world: WorldBundle, scene: SceneRecord): string | null {
  const place = scene.inherits?.location === undefined ? undefined : world.sheets.find((sheet) => sheet.id === scene.inherits?.location)?.name;
  const parts = [place, scene.inherits?.timeOfDay].filter((part): part is string => part !== undefined && part.trim() !== "");
  return parts.length === 0 ? null : parts.join(" · ");
}

function LinkShot({ production, scene, blockId, kind, write }: {
  production: ProductionBundle;
  scene: SceneRecord;
  blockId: string;
  kind: ScoreLine["kind"];
  write: SceneWriter["write"] | undefined;
}) {
  const [shotId, setShotId] = useState("");
  const noun = kind === "action" ? "action" : "line";
  const choices = useMemo(() => kind === "action" ? actionLinkChoices(scene, blockId)
    : dialogueLinkChoices(production, scene, blockId), [kind, production, scene, blockId]);
  const choice = choices.find(item => item.shot.id === shotId);
  if (!choices.length) return null;
  return (
    <div>
      <Select label={`Choose a shot for this ${noun}`} value={choice?.shot.id ?? ""} disabled={!write}
        onChange={event => setShotId(event.currentTarget.value)}>
        <option value="">Link a shot…</option>
        {choices.map(({ shot, duplicates }) => (
          <option key={shot.id} value={shot.id}>Shot {shot.number} · {shot.title}{duplicates ? ` · ${duplicates} links` : ""}</option>
        ))}
      </Select>
      {choice ? (
        <Button size="sm" variant="outline" disabled={!write}
          onClick={() => write?.({ kind: "edit-shot", shotId: choice.shot.id, change: choice.confirm() })}>
          {choice.duplicates ? `Keep one link to this ${noun}` : "Link shot"}
        </Button>
      ) : null}
    </div>
  );
}

/** One speaker per script block, however many shots cover it. Never save the display text with mentions expanded. */
function LineSpeaker({ block, shotId, characters, write }: {
  block: ScriptBlock;
  shotId: string;
  characters: ReadonlyMap<string, string>;
  write: SceneWriter["write"] | undefined;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const current = block.speaker && characters.has(block.speaker);
  if (!characters.size) return <p>Add a character to choose a speaker.</p>;
  if (current && characters.size === 1) return null;
  if (choice === null) return (
    <div><Button size="sm" variant="ghost" disabled={!write} onClick={() => setChoice("")}>
      {current ? "Change speaker" : "Choose speaker"}
    </Button></div>
  );
  // set-beat-line trims the text and limits its length. A speaker repair must never change a word.
  const exact = block.text.trim() === block.text && block.text.length <= 16_000;
  const speaker = choice !== block.speaker && characters.has(choice) ? choice : "";
  return (
    <div>
      {exact ? <>
        <Select label="Choose a speaker for this line" value={speaker} disabled={!write}
          onChange={event => setChoice(event.currentTarget.value)}>
          <option value="">Choose a speaker…</option>
          {[...characters].map(([id, name]) => (
            <option key={id} value={id} disabled={id === block.speaker}>{name} · @{id}</option>
          ))}
        </Select>
        <Button size="sm" variant="outline" disabled={!write || !speaker}
          onClick={() => speaker && write?.({ kind: "set-beat-line", shotId, blockId: block.id, text: block.text, speaker })}>
          Save speaker
        </Button>
      </> : <p>Check the line length and surrounding spaces in the script before changing the speaker.</p>}
      <Button size="sm" variant="ghost" disabled={!write} onClick={() => setChoice(null)}>Cancel</Button>
    </div>
  );
}

export function SceneScoreRead({
  world,
  production,
  scene,
  score,
  artifacts,
  newShotIds,
  onOpenShot,
  onOpenBeat,
  write,
  refusalVersion = 0,
  proposed = false,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  score: SceneScore;
  artifacts: readonly ArtifactSidecar[];
  /** Shots a staged proposal adds: not yet in the scene, so they have no page to open. */
  newShotIds: ReadonlySet<string>;
  onOpenShot: (shotId: string) => void;
  /** Opens a beat on its clock, in Direct. */
  onOpenBeat?: (index: number) => void;
  write?: SceneWriter["write"] | undefined;
  refusalVersion?: number;
  /** Arke's Score, waiting on its card: drawn on a dashed, hatched ground (turn 292f). */
  proposed?: boolean;
}) {
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  const labels = useMemo(() => characterLabels(world.sheets), [world.sheets]);
  const heading = sceneHeading(world, scene);
  const [showCoverage, setShowCoverage] = useState(false);
  const [planning, setPlanning] = useState(false);
  const saved = !proposed && !newShotIds.size;
  const entryShots = useMemo(() => saved ? screenplayEntryShots(production, scene) : [], [saved, production, scene]);
  const canReview = saved && (!!scene.script?.blocks.length || !!entryShots.length);
  const newLine = `${world.meta.worldId}/${production.meta.id}/${scene.id}/new`;
  const coverage = useMemo(() => canReview && showCoverage ? scoreCoverage(scene) : undefined, [canReview, showCoverage, scene]);
  const blocks = useMemo(() => new Map(coverage ? scene.script?.blocks.map(block => [block.id, block]) : []), [coverage, scene]);
  const characters = useMemo(() => new Map(coverage ? pickableSheets(world.sheets, production.meta.id)
    .filter(sheet => sheet.type === "character" && !sheet.retired).map(sheet => [sheet.id, sheet.name]) : []), [coverage, world.sheets, production.meta.id]);
  const opening = canReview && showCoverage ? openingFinding(production, scene) : null;
  const narration = useMemo(() => coverage ? narrationFindings(production, scene, { coverage }) : [], [coverage, production, scene]);
  const turns = useMemo(() => new Map(coverage
    ? turnFindings(production, scene, { score, coverage }).map(note => [note.beat, note.message])
    : []), [coverage, production, scene, score]);
  const picture = (shotId: string): string | null => {
    const path = shotPicturePath(production, artifacts, shotId);
    return path === null || world.meta.slug === undefined ? null : mediaUrl(world.meta.slug, path);
  };
  const still = (shotId: string | undefined, size: "line" | "strip") => {
    if (shotId === undefined) return <span className={`fy-score__still fy-score__still--${size}`} data-empty="true" aria-hidden="true" />;
    const letter = score.setUpOf.get(shotId);
    // A shot a proposal adds is drawn as the storyboard draws it, staged: nothing to open until it is kept.
    if (newShotIds.has(shotId)) {
      return <span className={`fy-score__still fy-score__still--${size}`} data-empty="true" data-staged="true" title="Proposed">{size === "line" && letter !== undefined ? <b>{letter}</b> : null}</span>;
    }
    const src = picture(shotId);
    return (
      <button
        type="button"
        className={`fy-score__still fy-score__still--${size}`}
        data-empty={src === null || undefined}
        title={letter === undefined ? "Open shot" : `Set-up ${letter} · open shot`}
        aria-label={letter === undefined ? "Open shot" : `Set-up ${letter}, open shot`}
        onClick={() => onOpenShot(shotId)}
      >
        {src === null ? null : <img src={src} alt="" draggable={false} loading="lazy" />}
        {size === "line" && letter !== undefined ? <b>{letter}</b> : null}
      </button>
    );
  };
  const line = (entry: ScoreLine) => {
    const links = entry.blockId ? coverage?.get(entry.blockId) : undefined;
    const block = entry.blockId && links?.length && links.every(link => link.status !== "ambiguous") ? blocks.get(entry.blockId) : undefined;
    const address = `${world.meta.worldId}/${production.meta.id}/${scene.id}/${entry.blockId}`;
    const speaker = entry.speaker === undefined ? undefined : labels.get(entry.speaker)?.label ?? world.sheets.find((sheet) => sheet.id === entry.speaker)?.name ?? entry.speaker;
    const colour = entry.speaker === undefined ? undefined : colours.get(entry.speaker);
    return (
      <li key={entry.key} className="fy-score__line" data-kind={entry.kind} data-added={entry.added || undefined} data-unmade={entry.shotId === undefined || undefined}
        data-score-block={entry.blockId} tabIndex={planning && coverage ? -1 : undefined}>
        {still(entry.shotId, "line")}
        {entry.kind === "dialogue" ? (
          <div className="fy-score__say" style={colour === undefined ? undefined : ({ "--who": colour } as CSSProperties)}>
            <p className="fy-score__who">{speaker ?? "Line"}{entry.added ? <span className="fy-score__added" title="Added to the book's words">+</span> : null}</p>
            <p className="fy-score__words">{entry.text}</p>
          </div>
        ) : (
          <p className="fy-score__act">{entry.text}</p>
        )}
        {links ? (
          <div className="fy-score__coverage">
            {narration.filter(note => note.blockId === entry.blockId).map(note =>
              <p key={note.message}>Suggestion · {note.message}</p>)}
            {links.length === 0 ? "No linked shot" : links.map(({ shot, status, confirm }) => (
              <div key={shot.id}>
                <Button size="sm" variant="ghost" onClick={() => onOpenShot(shot.id)}>Shot {shot.number}</Button>
                {entry.kind === "dialogue" && status === "fresh" && <span>
                  {!entry.speaker || !labels.has(entry.speaker) ? "Check speaker"
                    : takeShotCast(shot, world.sheets).visible.has(entry.speaker) ? "Speaker on screen" : "Speaker off screen"}
                </span>}
                {status === "ambiguous" ? <span>Ambiguous link</span> : null}
                {confirm ? <>
                  <span>Text changed</span>
                  <Button size="sm" variant="outline" disabled={!write}
                    aria-label={`Confirm shot ${shot.number} still covers this line`}
                    onClick={() => write?.({ kind: "edit-shot", shotId: shot.id, change: confirm() })}>Still covers this line</Button>
                </> : null}
              </div>
            ))}
            {block?.kind === "dialogue" && links[0] ? (
              <LineSpeaker key={`${scene.id}:${scene.version}`} block={block} shotId={links[0].shot.id} characters={characters} write={write} />
            ) : null}
            {block && links[0] && (block.kind === "action" ? !block.speaker : block.speaker && characters.has(block.speaker)) ? (
              <Suspense fallback={null}>
                <ScoreWords key={address} address={address} block={block} shotId={links[0].shot.id} version={scene.version}
                  write={write} refusalVersion={refusalVersion} />
              </Suspense>
            ) : null}
            {entry.blockId && (entry.kind === "action" || !block) ? (
              <LinkShot key={`${scene.id}:${scene.version}`} production={production} scene={scene}
                blockId={entry.blockId} kind={entry.kind} write={write} />
            ) : null}
          </div>
        ) : null}
      </li>
    );
  };
  return (
    <section className="fy-score" aria-label="Score" data-testid="scene-score" data-view="read" data-proposed={proposed || undefined}>
      {heading === null ? null : <p className="fy-score__slug">{heading}</p>}
      {canReview ? (
        <Button size="sm" variant="ghost" aria-pressed={showCoverage} onClick={() => setShowCoverage(!showCoverage)}>Shot coverage</Button>
      ) : null}
      {coverage && entryShots.length > 0 && <Suspense fallback={null}>
        <ScoreWords key={newLine} address={newLine}
          add={{ shots: entryShots, characters, blocks }} version={scene.version} write={write} refusalVersion={refusalVersion} />
      </Suspense>}
      {!!coverage?.size && <Button size="sm" variant="ghost" aria-expanded={planning} onClick={() => setPlanning(!planning)}>Suggest dialogue shots</Button>}
      {!!coverage?.size && planning && <Suspense fallback={<p>Opening the screenplay…</p>}>
        <DialogueShots key={scene.id} scene={scene} world={world} productionId={production.meta.id}
          characters={characters} coverage={coverage} />
      </Suspense>}
      {opening && <p className="fy-score__act">
        Suggestion · {opening.message}{" "}
        <Button size="sm" variant="ghost" onClick={() => onOpenShot(opening.about)}>Open first shot</Button>
      </p>}
      {score.beats.map((beat, index) => (
        <section key={beat.number} className="fy-score__beat" aria-label={`Beat ${beat.number}`}>
          <header className="fy-score__beathead">
            {onOpenBeat === undefined ? <span className="fy-score__num">{beat.number}</span> : (
              <button type="button" className="fy-score__num fy-score__open" title="Direct" aria-label={`Direct beat ${beat.number}`} onClick={() => onOpenBeat(index)}>{beat.number}</button>
            )}
            <strong className="fy-score__beatname">{beat.name}</strong>
            {beat.turn === undefined ? null : <span className="fy-score__turn" title={beat.turn}>{beat.turn}</span>}
            {beat.feel === undefined ? null : <span className="fy-score__feel" title={beat.feel}><Pulse size={13} />{beat.feel}</span>}
            {beat.shotIds.length === 0 ? null : <span className="fy-score__strip">{beat.shotIds.map((shotId) => <span key={shotId}>{still(shotId, "strip")}</span>)}</span>}
          </header>
          {turns.has(beat.number) && <p className="fy-score__act">Suggestion · {turns.get(beat.number)}</p>}
          <ol className="fy-score__lines">{beat.lines.map(line)}</ol>
        </section>
      ))}
    </section>
  );
}

/** A book the scene can be adapted from: a production of the world that has chapters. */
export interface ScoreBook { productionId: string; title: string; chapters: ReadonlyArray<{ id: string; order: number; title: string }> }

/**
 * A new scene's Score (design turn 292e): Build this scene, as the storyboard's empty page says it,
 * with Adapt a chapter first. Its menu opens the world's books and their chapters, numbered; a
 * chapter chosen asks Arke, in the scene's dock, to adapt it, and Arke answers with one card.
 */
export function ScoreStart({ books, locked, onAdapt, onTalkToArke, onAddFirstShot }: {
  books: readonly ScoreBook[];
  locked: boolean;
  onAdapt: (book: ScoreBook, chapter: ScoreBook["chapters"][number]) => void;
  onTalkToArke: () => void;
  onAddFirstShot: () => void;
}) {
  const { open, setOpen, press, panel } = usePopover();
  return (
    <div className="fy-sw__empty" data-testid="workspace-empty" tabIndex={-1}>
      <div>
        <h2>Build this scene</h2>
        <div className="fy-score__start">
          {books.length === 0 ? null : (
            <span className="fy-score__adapt">
              <Button ref={press} variant="primary" size="sm" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((was) => !was)}>
                <Sparkle size={14} />Adapt a chapter<ChevronDown size={14} />
              </Button>
              {open ? (
                <div ref={panel} className="fy-score__menu" role="listbox" aria-label="Chapters">
                  {books.map((book) => (
                    <div key={book.productionId}>
                      <div className="fy-score__menuhead">{book.title}</div>
                      {[...book.chapters].sort((a, b) => a.order - b.order).map((chapter) => (
                        <button key={chapter.id} type="button" role="option" aria-selected={false} className="fy-score__menurow" onClick={() => { setOpen(false); onAdapt(book, chapter); }}>
                          <span className="fy-score__num">{chapter.order}</span>{chapter.title}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}
            </span>
          )}
          <Button variant={books.length === 0 ? "primary" : "outline"} size="sm" onClick={onTalkToArke}>Talk to Arke</Button>
          <Button variant="outline" size="sm" disabled={locked} onClick={onAddFirstShot}>Add first shot</Button>
        </div>
      </div>
    </div>
  );
}
