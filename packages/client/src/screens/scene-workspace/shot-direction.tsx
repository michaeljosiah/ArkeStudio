import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SHOT_SEC,
  characterLabels,
  directionHeading,
  directionMarkdown,
  directionPatch,
  estimateMicroUsd,
  formatMicroUsd,
  goingInFor,
  takeShotCast,
  providerCreditsLabel,
  readDirection,
  scoreBeatPatch,
  scoreClock,
  type BeforeShotCheck,
  type ManifestModel,
  type ProductionBundle,
  type SceneRecord,
  type SceneScore,
  type SceneScoreRecord,
  type ScoreStaves,
  type ScoreLine,
  type ScorePatch,
  type Shot,
  type WorldBundle,
} from "@arke-studio/contracts";
import { RichMarkdownEditor } from "../../components/editor/rich-markdown-editor.js";
import type { SlashCommand } from "../../components/editor/slash-commands.js";
import { BeforeShotChecks } from "../../components/before-shot-checks.js";
import { Button } from "../../components/ui.js";
import { ChevronDown, ChevronRight, Sparkle, X } from "../../components/icons.js";
import { mediaUrl } from "../../lib/media.js";
import { shotPicturePath } from "./boards.js";
import { sceneCast } from "./cast-picker.js";
import { ScoreLanes, ScoreLocks, StaveText } from "./score-direct.js";
import { PageHeldBar } from "../chapter-room.js";
import { scoreColours } from "./score.js";

/*
 * A shot's Direction (design turn 292g, epic 3511 slice 4): the story editor writing the shot in the
 * Score's form, beside the shot on its clock, its locks, its checks, its prompt and Make take.
 * Nothing is made until Make take is pressed, so this page is the review before a take.
 *
 * The document is the Score's, read and written as one record: each line the shot plays with its
 * staves under it, typed back into the scene's Score when the editor is left. A stave written here
 * is the beat's on the scene's Direct view.
 */

/** The Direction's `/` blocks: each stave, inserted as its bullet, and Arke's three. */
function directionCommands(ask: (what: "direct" | "subtler" | "book") => void): SlashCommand[] {
  const stave = (label: string): SlashCommand => ({
    id: `stave-${label.toLowerCase()}`,
    label,
    aliases: [],
    group: "Direction",
    run: (editor) => {
      const bold = { type: "text", marks: [{ type: "bold" }], text: label };
      const space = { type: "text", text: " " };
      if (editor.isActive("bulletList")) {
        editor.chain().focus().insertContent([bold, space]).run();
        return;
      }
      editor.chain().focus().insertContent({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [bold, space] }] }] }).run();
    },
  });
  return [
    ...["Playing", "Body", "Eyes", "Listener", "Pause", "Lock", "Not"].map(stave),
    { id: "arke-direct", label: "Direct this line", aliases: ["arke", "stave"], group: "Arke", run: () => ask("direct") },
    { id: "arke-subtler", label: "Make it subtler", aliases: ["arke", "subtle"], group: "Arke", run: () => ask("subtler") },
    { id: "arke-book", label: "From the book", aliases: ["arke", "chapter", "novel"], group: "Arke", run: () => ask("book") },
  ];
}

const STAVE_ROWS = [["playing", "Playing"], ["body", "Body"], ["eyes", "Eyes"], ["listener", "Listener"]] as const;

/** How many of a shot's staves a proposed Score changes. */
export function changedStaves(lines: readonly ScoreLine[], proposed: SceneScoreRecord | undefined): number {
  let changed = 0;
  for (const line of lines) {
    if (line.blockId === undefined) continue;
    const was: ScoreStaves = line.staves ?? {};
    const now: ScoreStaves = proposed?.lines?.[line.blockId] ?? {};
    for (const [field] of STAVE_ROWS) if ((was[field] ?? "") !== (now[field] ?? "")) changed++;
  }
  return changed;
}

/**
 * Arke's staves, waiting on its card, in the story editor's grey (turn 292g, 292h): each changed
 * stave struck where it was, the proposed one under it, until the card is kept or let go.
 */
function ProposedDirection({ lines, proposed, heading, changed, onKeep, onDiscard }: {
  lines: readonly ScoreLine[];
  proposed: SceneScoreRecord | undefined;
  heading: (line: ScoreLine) => string;
  changed: number;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="fy-direction__proposal" data-testid="direction-proposal">
      {lines.map((line) => {
        const was: ScoreStaves = line.staves ?? {};
        const now: ScoreStaves = line.blockId === undefined ? was : proposed?.lines?.[line.blockId] ?? {};
        return (
          <div key={line.key} className="fy-direction__pline">
            <h3>{heading(line)}</h3>
            {line.kind === "dialogue" ? <p className="fy-direction__pwords">{line.text}</p> : <p className="fy-direction__pact">{line.text}</p>}
            <ul>
              {STAVE_ROWS.filter(([field]) => line.kind === "dialogue" || field !== "playing").flatMap(([field, label]) => {
                const before = was[field], after = now[field];
                if (before === undefined && after === undefined) return [];
                if (before === after) return [<li key={field}><strong>{label}</strong>{before}</li>];
                return [
                  ...(before === undefined ? [] : [<li key={`${field}-old`} data-stave="old"><strong>{label}</strong><s>{before}</s></li>]),
                  ...(after === undefined ? [] : [<li key={`${field}-new`} data-stave="ghost"><strong>{label}</strong>{after}</li>]),
                ];
              })}
            </ul>
          </div>
        );
      })}
      <PageHeldBar
        name="Arke"
        detail={`${changed} stave${changed === 1 ? "" : "s"} changed`}
        refuse={{ label: "Discard", onPress: onDiscard }}
        keep={{ label: "Keep", onPress: onKeep }}
      />
    </div>
  );
}

/**
 * Whether this page can host the story editor: ProseMirror reads the selection through the
 * document's window. Where it cannot (a page without one), the Direction is its markdown in a plain
 * box, read back the same way.
 */
function richEditorHost(): boolean {
  return typeof document !== "undefined" && document.defaultView !== null && typeof document.defaultView.getSelection === "function";
}

function DirectionSource({ value, label, readOnly, onChange }: { value: string; label: string; readOnly: boolean; onChange: (next: string) => void }) {
  const [text, setText] = useState(value);
  return <textarea className="fy-direction__source" aria-label={label} value={text} readOnly={readOnly} rows={Math.max(6, value.split("\n").length + 1)}
    onChange={(event) => { setText(event.currentTarget.value); onChange(event.currentTarget.value); }} />;
}

/** What a take of the shot costs on its route, in the provider's own credits where it bills in them. */
export function takePrice(model: ManifestModel | null | undefined, durationSec: number): string | null {
  if (model === null || model === undefined) return null;
  const micro = estimateMicroUsd(model, { durationSec });
  if (micro <= 0) return null;
  return providerCreditsLabel(model.provider, micro) ?? formatMicroUsd(micro);
}

export function ShotDirection({
  world, production, scene, shot, score, model, checks, locked, onScore, onAskArke, onFix, onMakeTake, makeTakePending, onOpenBeat, prompt, proposal, take,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  /** The scene as it would stand, a staged proposal over it included. */
  scene: SceneRecord;
  shot: Shot;
  score: SceneScore;
  model: ManifestModel | null | undefined;
  checks: readonly BeforeShotCheck[];
  locked: boolean;
  onScore: (patch: ScorePatch) => boolean;
  /** Puts words in Arke's composer for the person to send. */
  onAskArke: (text: string) => void;
  onFix: (item: BeforeShotCheck) => void;
  onMakeTake: () => void;
  makeTakePending: boolean;
  onOpenBeat: (index: number) => void;
  /** The prompt the take would be sent, where one can be shown. */
  prompt: string | null;
  /** Arke's Score for the scene, waiting on its card, and the two ways to decide it. */
  proposal?: { score: SceneScoreRecord | undefined; onKeep: () => void; onDiscard: () => void } | null;
  /**
   * The shot's latest take, come back to the page (turn 292h): its number and length, its checks,
   * whether it is the accepted one, and the ways to play it and accept it.
   */
  take?: { number: number; picture: string | null; durationSec?: number | undefined; accepted: boolean; checks: ReactNode; onOpen: () => void; onAccept: () => void } | null;
}) {
  const names = useMemo(() => new Map([...characterLabels(world.sheets)].map(([id, { label }]) => [id, label])), [world.sheets]);
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  const beatIndex = score.beats.findIndex((beat) => beat.shotIds.includes(shot.id));
  const beat = beatIndex < 0 ? undefined : score.beats[beatIndex];
  // The lines this shot plays: every block it covers, in the script's order; where the scene has no
  // script, its own words. A line covered from several set-ups is in each of their shots.
  const lines = useMemo((): ScoreLine[] => {
    const covered = new Set((shot.covers ?? []).map((cover) => cover.blockId));
    const all = score.beats.flatMap((one) => one.lines);
    return all.filter((line) => line.blockId !== undefined ? covered.has(line.blockId) : line.shotId === shot.id).map((line) => ({ ...line, shotId: shot.id }));
  }, [score, shot.id, shot.covers]);
  const clock = useMemo(() => scoreClock({ shots: [shot], lines, setUpOf: score.setUpOf,
    ...(!proposal && { saved: { production, sceneId: scene.id } }),
    ...(scene.score?.sound === undefined ? {} : { sound: scene.score.sound }) }),
  [shot, lines, score.setUpOf, scene.score?.sound, production, scene.id, proposal]);
  const { visible } = useMemo(() => takeShotCast(shot, world.sheets), [shot, world.sheets]);
  const markdown = useMemo(() => directionMarkdown({
    lines,
    spans: clock.lines,
    nameOf: (id) => names.get(id) ?? id,
    onScreen: (id) => visible.has(id),
  }), [lines, clock.lines, names, visible]);

  // What is typed is read back when the editor is left, as one write: a scene versions on each. A write
  // the page refuses because another of its writes is still landing (Going in, saved on the same blur)
  // is held and made once the page can write again, rather than lost (codex on PR 3520).
  const typed = useRef<string | null>(null);
  const held = useRef<string | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const flush = () => {
    const text = typed.current ?? held.current;
    typed.current = null;
    held.current = null;
    if (text === null || text === markdown || locked) return;
    // Each line is read back by its words, so lines moved by hand are refused, not swapped.
    const read = readDirection(text, lines.map((line) => line.text));
    setUnreadable(read === null);
    if (read === null) return;
    const patch = directionPatch({
      read, lines, locks: scene.score?.locks ?? [],
      // A beat read from the boards is recorded with the scene's others, as Direct records it.
      beat: beat === undefined ? undefined : { nots: beat.nots ?? [], write: (change) => scoreBeatPatch(scene, score, beatIndex, change) },
    });
    if (patch !== null && !onScore(patch)) held.current = text;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);
  // Once the page can write again a held write is made, unless the person is typing again: their
  // next leaving of the editor writes it with the rest.
  useEffect(() => { if (!locked && held.current !== null && typed.current === null) flushRef.current(); }, [locked]);
  // A scene with no script has no line to hold a stave: its lines are read from its shots' words, and
  // what was typed under them could not be kept, so the document is read, not written (codex on PR 3520).
  const scripted = lines.every((line) => line.blockId !== undefined);
  const readOnly = locked || !scripted;

  const setUpLetter = score.setUpOf.get(shot.id);
  const setUp = score.setUps.find((candidate) => candidate.letter === setUpLetter);
  const framePath = shotPicturePath(production, world.artifacts, shot.id);
  const picture = framePath === null || world.meta.slug === undefined ? null : mediaUrl(world.meta.slug, framePath);
  const durationSec = shot.durationSec ?? DEFAULT_SHOT_SEC;
  const setUpWords = [shot.framing?.lens, shot.framing?.focus, shot.framing?.movement, `${durationSec} s`].filter((word): word is string => word !== undefined && word.trim() !== "");
  const goingIn = goingInFor(scene, beat);
  // Whoever looks in the shot, in the header's order, then anyone the cast does not hold yet.
  const lookers = new Set(clock.looks.map((look) => look.who));
  const cast = sceneCast(scene, world.sheets);
  const people = [...cast.filter((id) => lookers.has(id)), ...[...lookers].filter((id) => !cast.includes(id))]
    .flatMap((id) => world.sheets.filter((sheet) => sheet.id === id && sheet.type === "character"));
  const price = takePrice(model, durationSec);
  const [promptOpen, setPromptOpen] = useState(false);
  // A retake starts from a note (turn 292h): said once at the top of the Direction, it asks Arke to
  // change only the staves it is about, and stands there while Arke's staves wait in grey.
  const [note, setNote] = useState<string | null>(null);
  // Once Arke's card for it is decided, the note has done its work and the line asks for the next.
  const hadProposal = useRef(false);
  useEffect(() => {
    const has = proposal !== null && proposal !== undefined;
    if (hadProposal.current && !has) setNote(null);
    hadProposal.current = has;
  }, [proposal]);
  const ask = (what: "direct" | "subtler" | "book") => {
    const named = `shot ${shot.number}, "${shot.title}"`;
    onAskArke(what === "direct"
      ? `Direct ${named}: write each of its lines' playing, body, eyes and listener in the Score, from the beat's intent. Propose it; don't make anything.`
      : what === "subtler"
        ? `Make ${named} subtler: change only the staves that play it too big, and keep the rest. Propose it; don't make anything.`
        : `Direct ${named} from the book: read the chapter it is adapted from and write its lines' staves from what the book shows. Propose it; don't make anything.`);
  };
  const commands = useMemo(() => directionCommands(ask),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shot.id, shot.number, shot.title]);

  return (
    <div className="fy-direction" data-testid="shot-direction">
      <div className="fy-direction__doc" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) flush(); }}>
        <div className="fy-direction__setup">
          <span className="fy-direction__thumb" data-empty={picture === null || undefined}>
            {picture === null ? null : <img src={picture} alt="" draggable={false} />}
            {setUpLetter === undefined ? null : <b>{setUpLetter}</b>}
          </span>
          <div>
            <b>{setUp?.name ?? (shot.camera?.trim() || shot.title)}</b>
            <span className="fy-direction__setupwords">{setUpWords.join(" · ")}</span>
          </div>
          {beat === undefined ? null : (
            <button type="button" className="fy-direction__beat" title="Open the beat in the Score" onClick={() => onOpenBeat(beatIndex)}>
              <span className="fy-score__num">{beat.number}</span>{beat.name}
            </button>
          )}
        </div>
        <div className="fy-direction__going">
          <span className="fy-direction__label">Going in</span>
          <StaveText
            value={goingIn}
            placeholder="—"
            disabled={locked}
            onSave={(next) => {
              // A beat's own going in where the beat records one, else the scene's.
              if (beat?.id !== undefined && beat.goingIn !== undefined) onScore({ beats: { [beat.id]: { goingIn: next } } });
              else onScore({ goingIn: next });
            }}
          />
        </div>
        {take === null || take === undefined ? null : note === null ? (
          <form className="fy-direction__retake" onSubmit={(event) => {
            event.preventDefault();
            const said = (new FormData(event.currentTarget).get("note") as string | null)?.trim() ?? "";
            if (said === "") return;
            setNote(said);
            onAskArke(`Retake shot ${shot.number}, "${shot.title}": ${said}. Change only the staves this note is about and keep every other stave as it is, on one Score card. Don't make anything.`);
          }}>
            <Sparkle size={14} />
            <input name="note" aria-label="Retake note" placeholder="Retake…" disabled={locked} autoComplete="off" />
          </form>
        ) : (
          <div className="fy-direction__note" data-testid="retake-note">
            <Sparkle size={14} />
            <span className="fy-direction__notetext">Retake: {note}</span>
            {proposal === null || proposal === undefined ? null : <span className="fy-mono">{`${changedStaves(lines, proposal.score)} stave${changedStaves(lines, proposal.score) === 1 ? "" : "s"} changed`}</span>}
            {/* An ask never sent, or one Arke answered with no card, is let go of here (codex on PR 3524). */}
            <button type="button" className="fy-direction__noteclear" title="Clear note" aria-label="Clear note" onClick={() => setNote(null)}><X size={13} /></button>
          </div>
        )}
        {lines.length === 0 ? (
          <p className="fy-direction__none">No lines in this shot.</p>
        ) : proposal !== null && proposal !== undefined && changedStaves(lines, proposal.score) > 0 ? (
          <ProposedDirection
            lines={lines}
            proposed={proposal.score}
            heading={(line) => directionHeading(line, clock.lines.find((span) => span.key === line.key), (id) => names.get(id) ?? id, (id) => visible.has(id))}
            changed={changedStaves(lines, proposal.score)}
            onKeep={proposal.onKeep}
            onDiscard={proposal.onDiscard}
          />
        ) : (
          <div className="fy-direction__editor" data-unreadable={unreadable || undefined} data-unscripted={!scripted || undefined}>
            {scripted ? null : <span className="fy-direction__unscripted">No script yet</span>}
            {richEditorHost() ? (
              <RichMarkdownEditor
                value={markdown}
                ariaLabel={`Direction for shot ${shot.number}`}
                readOnly={readOnly}
                onChange={(next) => { typed.current = next; }}
                extraCommands={commands}
                onlyExtraCommands
              />
            ) : (
              <DirectionSource key={markdown} value={markdown} label={`Direction for shot ${shot.number}`} readOnly={readOnly} onChange={(next) => { typed.current = next; }} />
            )}
          </div>
        )}
      </div>
      <aside className="fy-direction__rail">
        {take === null || take === undefined ? null : (
          <section className="fy-direction__box fy-direction__take" aria-label="Take" data-testid="direction-take">
            <button type="button" className="fy-direction__takepic" data-empty={take.picture === null || undefined} onClick={take.onOpen} aria-label={`Play take ${take.number}`}>
              {take.picture === null ? null : <img src={take.picture} alt="" draggable={false} />}
              <span className="fy-direction__play" aria-hidden="true" />
              <b>{`Take ${take.number}${take.durationSec === undefined ? "" : ` · ${take.durationSec} s`}`}</b>
            </button>
            {take.checks}
            <div className="fy-direction__takeacts">
              <Button variant="outline" size="sm" disabled={take.accepted || locked} onClick={take.onAccept}>{take.accepted ? "Accepted" : "Accept take"}</Button>
              <Button variant="primary" size="sm" disabled={locked || makeTakePending || model === null || model === undefined} onClick={onMakeTake}>
                {price === null ? "Retake" : `Retake · ${price}`}
              </Button>
            </div>
          </section>
        )}
        <section className="fy-direction__box" aria-label="This shot">
          <div className="fy-direction__boxhead">This shot<span>{durationSec} s</span></div>
          <ScoreLanes clock={clock} lines={lines} people={people} colours={colours} names={names} world={world} compact />
          <ScoreLocks locks={scene.score?.locks ?? []} limit={3} />
        </section>
        <section className="fy-direction__box fy-direction__make" aria-label="Make take">
          {checks.length === 0 ? null : <BeforeShotChecks items={checks} onFix={onFix} onAnyway={onMakeTake} />}
          {prompt === null ? null : (
            <>
              <button type="button" className="fy-direction__showprompt" aria-expanded={promptOpen} onClick={() => setPromptOpen((open) => !open)}>
                {promptOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}Show prompt
              </button>
              {promptOpen ? <pre className="fy-direction__prompt" data-testid="direction-prompt">{prompt}</pre> : null}
            </>
          )}
          <div className="fy-direction__makerow">
            {model === null || model === undefined ? null : <span className="fy-modelchip">{model.displayName}<span className="fy-mono">{durationSec} s</span></span>}
            <Button variant="primary" disabled={locked || makeTakePending || model === null || model === undefined} onClick={onMakeTake}>
              {price === null ? "Make take" : `Make take · ${price}`}
            </Button>
          </div>
        </section>
      </aside>
    </div>
  );
}

