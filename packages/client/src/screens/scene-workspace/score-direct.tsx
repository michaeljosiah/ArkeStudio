import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  applyScorePatch,
  canonicalJson,
  characterLabels,
  cutFrames,
  orderedShots,
  parseMentions,
  personIn,
  scoreBeatPatch,
  scoreClock,
  type ArtifactSidecar,
  type Clock,
  type ProductionBundle,
  type SceneRecord,
  type SceneScore,
  type ScoreBeatChange,
  type ScoreLine,
  type ScoreLock,
  type ScoreLockKind,
  type ScorePatch,
  type ScoreStaves,
  type ScoreTempo,
  type ScoreViewBeat,
  type Sheet,
  type WorldBundle,
} from "@arke-studio/contracts";
import { Armchair, Ban, Car, ChevronLeft, ChevronRight, Eye, Film, Hand, Lamp, Lock, Pulse, Quote, Shirt, Sparkle, Speaker, Waves } from "../../components/icons.js";
import { Button } from "../../components/ui.js";
import { mediaUrl } from "../../lib/media.js";
import { shotPicturePath } from "./boards.js";
import { SheetPicture, sceneCast } from "./cast-picker.js";
import { scoreColours } from "./score.js";

/*
 * The Score's Direct view (design turn 292b): one beat on its clock, every lane on one ruler. Faces,
 * wants and hides sit above the lanes; the cut is a filmstrip of each set-up's picture over its
 * seconds; the lines are blocks in each speaker's colour; a row a person for where they look, a
 * glance marked above it; and the sound, the bed and each sound at its moment. A chosen line opens
 * its staves in a card under the lanes, the one place its direction is read as words, and the
 * beat's locks and nots sit as chips below that. Detail on demand: nothing else here is a sentence.
 */

const TEMPO_BARS: Record<ScoreTempo, number> = { quick: 4, easy: 3, slowing: 2, slow: 1, held: 0 };
const TEMPO_WORDS: Record<ScoreTempo, string> = { quick: "Quick", easy: "Easy", slowing: "Slowing", slow: "Slow", held: "Held" };
const LOCK_MARKS: Record<ScoreLockKind, (props: { size?: number }) => ReactNode> = {
  still: Car, sides: Waves, light: Lamp, props: Hand, costume: Shirt, seats: Armchair, other: Lock,
};

const pct = (sec: number, length: number) => `${((sec / Math.max(length, 0.1)) * 100).toFixed(2)}%`;
const at = (start: number, end: number, length: number): CSSProperties => ({ left: pct(start, length), width: pct(end - start, length) });

/** The ruler's marks: every 2 seconds up to 16, every 5 past it. */
function marks(length: number): number[] {
  const step = length <= 16 ? 2 : length <= 40 ? 5 : 10;
  const out: number[] = [];
  for (let t = 0; t <= length + 0.001; t += step) out.push(t);
  return out;
}

/** The lanes of a clock: shared by the beat's Direct view and a shot's own clock. */
export function ScoreLanes({
  clock, lines, people, colours, picture, chosen, onChoose, proposed = false, compact = false, names, world,
}: {
  clock: Clock;
  lines: readonly ScoreLine[];
  people: readonly Sheet[];
  colours: ReadonlyMap<string, string>;
  picture?: (shotId: string) => string | null;
  chosen?: string | null;
  onChoose?: (key: string) => void;
  proposed?: boolean;
  compact?: boolean;
  names: ReadonlyMap<string, string>;
  /** Each person's row is marked by their face, as the Plan's colour rings it, where the world is given. */
  world?: WorldBundle;
}) {
  const length = clock.lengthSec;
  const lineOf = new Map(lines.map((line) => [line.key, line]));
  // A cue note, a dip and an effect can deliberately share one word.
  const marksAt = new Map<number, string[]>();
  for (const cue of clock.cues) {
    const label = cue.cutFrame === undefined ? cue.text : cue.text + " · Cut frame " + cue.cutFrame;
    marksAt.set(cue.at, [...(marksAt.get(cue.at) ?? []), label]);
  }
  return (
    <div className="fy-score__lanes" data-proposed={proposed || undefined} data-compact={compact || undefined}>
      <div className="fy-score__lane fy-score__lane--ruler"><span className="fy-score__lanelabel" /><div className="fy-score__track">
        {marks(length).map((t) => <span key={t} className="fy-score__tick" style={{ left: pct(t, length) }}>{t}s</span>)}
      </div></div>
      {compact || picture === undefined ? null : (
        <div className="fy-score__lane fy-score__lane--cut"><span className="fy-score__lanelabel"><Film size={13} />Cut</span><div className="fy-score__track">
          {clock.cut.map((span) => {
            const src = picture(span.shotId);
            return <span key={span.shotId} className="fy-score__clip" style={at(span.start, span.end, length)}>{src === null ? null : <img src={src} alt="" draggable={false} />}{span.letter === undefined ? null : <b>{span.letter}</b>}</span>;
          })}
        </div></div>
      )}
      <div className="fy-score__lane fy-score__lane--lines"><span className="fy-score__lanelabel">Lines</span><div className="fy-score__track">
        {clock.lines.map((span) => {
          const line = lineOf.get(span.key)!;
          const colour = line.speaker === undefined ? undefined : colours.get(line.speaker);
          const style = { ...at(span.start, span.end, length), ...(colour === undefined ? {} : { "--who": colour }) } as CSSProperties;
          return (
            <button
              key={span.key}
              type="button"
              className="fy-score__block"
              data-kind={line.kind}
              data-chosen={chosen === span.key || undefined}
              data-unmade={line.shotId === undefined || undefined}
              style={style}
              title={line.text + " · " + (span.cutFrames ? cutFrames(span.cutFrames) : "Rehearsal")}
              aria-pressed={chosen === span.key}
              onClick={() => onChoose?.(span.key)}
            >
              {compact ? "" : line.text}
            </button>
          );
        })}
      </div></div>
      {people.map((person) => {
        const own = clock.looks.filter((look) => look.who === person.id);
        if (own.length === 0) return null;
        const colour = colours.get(person.id);
        return (
          <div key={person.id} className="fy-score__lane fy-score__lane--eyes" style={colour === undefined ? undefined : ({ "--who": colour } as CSSProperties)}>
            <span className="fy-score__lanelabel" title={`Where ${names.get(person.id) ?? person.name} looks`}>
              {world === undefined ? null : <span className="fy-score__face fy-score__face--small"><SheetPicture world={world} sheet={person} /></span>}
              <Eye size={13} />{world === undefined ? names.get(person.id) ?? person.name : null}
            </span>
            <div className="fy-score__track">
              {own.map((look, index) => look.glance ? (
                <span key={index} className="fy-score__glance" style={{ left: pct((look.start + look.end) / 2, length) }}>↑ {look.at}</span>
              ) : (
                <span key={index} className="fy-score__gaze" style={at(look.start, look.end, length)}>{look.end - look.start >= 1 ? look.at : ""}</span>
              ))}
            </div>
          </div>
        );
      })}
      {compact ? null : (
        <div className="fy-score__lane fy-score__lane--sound"><span className="fy-score__lanelabel"><Speaker size={13} />Sound</span><div className="fy-score__track">
          <span className="fy-score__bed" style={at(0, length, length)} />
          {[...marksAt].map(([time, labels]) => <span key={time} className="fy-score__cue" style={{ left: pct(time, length) }} title={labels.join(" · ")}>
            {labels[0]}{labels.length > 1 && " +" + (labels.length - 1)}
          </span>)}
        </div></div>
      )}
    </div>
  );
}

/** The scene's locks as chips, each by its mark (turn 292b); `limit` keeps the first few, for a rail. */
export function ScoreLocks({ locks, limit }: { locks: readonly ScoreLock[]; limit?: number }) {
  const shown = limit === undefined ? locks : locks.slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((lock, at) => { const Mark = LOCK_MARKS[lock.kind]; return <span key={`lock-${at}`} className="fy-score__lock" title={lock.text}><Mark size={13} />{lock.text}</span>; })}
    </>
  );
}

/** A stave shown as words, written on a press: saved on blur, Escape keeps what was there. */
export function StaveText({ value, placeholder, disabled, onSave }: { value: string | undefined; placeholder: string; disabled: boolean; onSave: (next: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <button type="button" className="fy-score__stavetext" data-empty={value === undefined || undefined} disabled={disabled} onClick={() => setEditing(true)}>
        {value ?? placeholder}
      </button>
    );
  }
  return (
    <textarea
      className="fy-score__staveedit"
      defaultValue={value ?? ""}
      autoFocus
      rows={1}
      aria-label={placeholder}
      onBlur={(event) => {
        setEditing(false);
        const next = event.currentTarget.value.trim();
        if (next !== (value ?? "")) onSave(next === "" ? null : next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.currentTarget.value = value ?? ""; event.currentTarget.blur(); }
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
      }}
    />
  );
}

const STAVES: ReadonlyArray<readonly [keyof Pick<ScoreStaves, "playing" | "body" | "eyes" | "listener">, string]> = [
  ["playing", "Playing"], ["body", "Body"], ["eyes", "Eyes"], ["listener", "Listener"],
];

export function SceneScoreDirect({
  world, production, scene, score, artifacts, newShotIds, beatIndex, onBeat, locked, refusalVersion, onScore, proposed = false, onScoreBeat,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  score: SceneScore;
  artifacts: readonly ArtifactSidecar[];
  newShotIds: ReadonlySet<string>;
  beatIndex: number;
  onBeat: (index: number) => void;
  refusalVersion: number;
  locked: boolean;
  /** Writes a patch to the scene's Score; false where the page cannot write now. */
  onScore: (patch: ScorePatch) => boolean;
  /** Arke's Score, waiting on its card: drawn dashed and hatched, Proposed · Arke in the head (turn 292c). */
  proposed?: boolean;
  /** Asks Arke to score the beat from its intent (turn 292c): the agent leads. */
  onScoreBeat?: (beat: ScoreViewBeat) => void;
}) {
  const index = Math.max(0, Math.min(beatIndex, score.beats.length - 1));
  const beat = score.beats[index];
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  const names = useMemo(() => new Map([...characterLabels(world.sheets)].map(([id, { label }]) => [id, label])), [world.sheets]);
  const shotsById = useMemo(() => new Map(orderedShots(scene).map((shot) => [shot.id, shot])), [scene]);
  const clock = useMemo(() => beat === undefined ? null : scoreClock({
    ...(!proposed && { saved: { production, sceneId: scene.id, artifacts: world.artifacts } }),
    shots: beat.shotIds.flatMap((shotId) => shotsById.get(shotId) ?? []),
    lines: beat.lines,
    setUpOf: score.setUpOf,
    ...(scene.score?.sound === undefined ? {} : { sound: scene.score.sound }),
  }), [beat, shotsById, score.setUpOf, scene.score?.sound, production, scene.id, proposed, world.artifacts]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [intentOpen, setIntentOpen] = useState(false);
  const [undo, setUndo] = useState<{ owner: string; version: number; expected: string; reverse: ScorePatch }>();
  const owner = canonicalJson([world.meta.worldId, production.meta.id, scene.id, production.sceneFiles[scene.id] ?? null, refusalVersion]);
  // Sheet keeps Direct mounted. Offer one inverse patch only when the saved revision agrees.
  const save = (patch: ScorePatch, reverse: ScorePatch) => {
    if (!onScore(patch)) return;
    try {
      const next = applyScorePatch(scene.score, patch, (scene.script?.blocks ?? []).map(block => block.id));
      setUndo({ owner, version: scene.version + 1, expected: canonicalJson(next ?? null), reverse });
    } catch {
      // The scene writer reports invalid edits. Never offer to undo a refused change.
      setUndo(undefined);
    }
  };
  if (beat === undefined || clock === null) return null;
  const chosenLine = beat.lines.find((line) => line.key === chosen) ?? beat.lines.find((line) => line.kind === "dialogue") ?? beat.lines[0];
  // Who is in the beat: whoever speaks in it or is cited by its shots, in the header's order.
  const inBeat = new Set<string>();
  for (const line of beat.lines) if (line.speaker !== undefined) inBeat.add(line.speaker);
  for (const shotId of beat.shotIds) for (const slug of parseMentions(shotsById.get(shotId)?.description ?? "")) inBeat.add(slug);
  for (const look of clock.looks) inBeat.add(look.who);
  // The header's order first, then anyone the beat names whom the cast does not hold yet: a script
  // with no shots has no cast, and its speakers still want, hide and look (codex on PR 3518).
  const cast = sceneCast(scene, world.sheets);
  const people = [...cast.filter((id) => inBeat.has(id)), ...[...inBeat].filter((id) => !cast.includes(id))]
    .flatMap((id) => world.sheets.filter((sheet) => sheet.id === id && sheet.type === "character"));
  const picture = (shotId: string): string | null => {
    if (newShotIds.has(shotId) || world.meta.slug === undefined) return null;
    const path = shotPicturePath(production, artifacts, shotId);
    return path === null ? null : mediaUrl(world.meta.slug, path);
  };
  // A beat read from the boards is recorded the first time something is written on it, from its first
  // line, the scene's other beats with it (`scoreBeatPatch`); one with no line of the script cannot be.
  const writable = beat.id !== undefined || beat.lines.some((line) => line.blockId !== undefined);
  const writeBeat = (change: ScoreBeatChange) => {
    const patch = scoreBeatPatch(scene, score, index, change);
    if (!patch?.beats) return;
    const beats = beat.id ? { [beat.id]: { intent: beat.intent ?? null } }
      : Object.fromEntries(Object.keys(patch.beats).map(id => [id, null]));
    save(patch, { beats });
  };
  const tempo = beat.tempo;
  const nots = beat.nots ?? [];
  const locks = scene.score?.locks ?? [];
  const tell = beat.tell;
  const lineLetter = chosenLine?.shotId === undefined ? undefined : score.setUpOf.get(chosenLine.shotId);
  const chosenSpan = chosenLine === undefined ? undefined : clock.lines.find((span) => span.key === chosenLine.key);
  const speaker = chosenLine?.speaker === undefined ? undefined : world.sheets.find((sheet) => sheet.id === chosenLine.speaker);
  return (
    <section className="fy-score fy-score--direct" aria-label="Score" data-testid="scene-score" data-view="direct" data-proposed={proposed || undefined}>
      <header className="fy-score__dhead">
        {undo && !proposed && !locked && undo.owner === owner && scene.version === undo.version &&
          canonicalJson(scene.score ?? null) === undo.expected && (
          <div><Button size="sm" onClick={() => { if (onScore(undo.reverse)) setUndo(undefined); }}>Undo direction edit</Button></div>
        )}
        <div className="fy-score__headline">
          <button type="button" className="fy-score__step" aria-label="Beat before" disabled={index === 0} onClick={() => { setChosen(null); onBeat(index - 1); }}><ChevronLeft size={14} /></button>
          <span className="fy-score__num">{beat.number}</span>
          <button type="button" className="fy-score__step" aria-label="Beat after" disabled={index >= score.beats.length - 1} onClick={() => { setChosen(null); onBeat(index + 1); }}><ChevronRight size={14} /></button>
          <strong className="fy-score__dname">{beat.name}</strong>
          {beat.turn === undefined ? null : <span className="fy-score__turn" title={beat.turn}>{beat.turn}</span>}
          {beat.feel === undefined ? null : <span className="fy-score__feel" title={beat.feel}><Pulse size={13} />{beat.feel}</span>}
          {tempo === undefined ? null : (
            <span className="fy-score__tempo" title="Tempo">{[0, 1, 2, 3].map((bar) => <i key={bar} data-on={bar < TEMPO_BARS[tempo] || undefined} />)}{TEMPO_WORDS[tempo]}</span>
          )}
          <span className="fy-score__len">{Math.round(clock.lengthSec * 10) / 10} s</span>
          {proposed ? <span className="fy-score__proposed"><Sparkle size={12} />Proposed · Arke</span> : null}
        </div>
        {people.length === 0 && tell === undefined ? null : (
          <div className="fy-score__people">
            {people.map((person) => {
              const own = personIn(scene, beat, person.id);
              const colour = colours.get(person.id);
              return (
                <div key={person.id} className="fy-score__person" style={colour === undefined ? undefined : ({ "--who": colour } as CSSProperties)}>
                  <span className="fy-score__face"><SheetPicture world={world} sheet={person} /></span>
                  <div>
                    <b>{names.get(person.id) ?? person.name}</b>
                    {own?.want === undefined ? null : <span className="fy-score__want">wants <em>{own.want}</em></span>}
                    {own?.hide === undefined ? null : <span className="fy-score__want">hides <em>{own.hide}</em></span>}
                  </div>
                </div>
              );
            })}
            {tell === undefined ? null : <div className="fy-score__person fy-score__tell"><Sparkle size={16} /><div><b>Tell</b><span className="fy-score__want"><em>{tell}</em></span></div></div>}
          </div>
        )}
      </header>
      <div className="fy-score__intent" data-open={intentOpen || undefined}>
        <Quote size={16} />
        {intentOpen ? (
          <textarea
            className="fy-score__intentedit"
            defaultValue={beat.intent ?? ""}
            autoFocus
            rows={2}
            aria-label="Intent"
            onBlur={(event) => {
              setIntentOpen(false);
              const next = event.currentTarget.value.trim();
              if (next !== (beat.intent ?? "")) writeBeat({ intent: next === "" ? null : next });
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.currentTarget.value = beat.intent ?? ""; event.currentTarget.blur(); }
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
            }}
          />
        ) : (
          <button type="button" className="fy-score__intenttext" data-empty={beat.intent === undefined || undefined} disabled={locked || !writable} onClick={() => setIntentOpen(true)}>
            {beat.intent ?? "What should this moment feel like?"}
          </button>
        )}
        {onScoreBeat === undefined || beat.intent === undefined || intentOpen || proposed ? null : (
          <button type="button" className="fy-score__scoreit" title="Score it with Arke" aria-label="Score it with Arke" onClick={() => onScoreBeat(beat)}><Sparkle size={14} /></button>
        )}
      </div>
      <ScoreLanes
        world={world}
        proposed={proposed}
        clock={clock}
        lines={beat.lines}
        people={people}
        colours={colours}
        names={names}
        picture={picture}
        chosen={chosenLine?.key ?? null}
        onChoose={setChosen}
      />
      {chosenLine === undefined ? null : (
        <div className="fy-score__detail" style={speaker === undefined || colours.get(speaker.id) === undefined ? undefined : ({ "--who": colours.get(speaker.id) } as CSSProperties)}>
          <div className="fy-score__detailhead">
            {speaker === undefined ? null : <span className="fy-score__face fy-score__face--big"><SheetPicture world={world} sheet={speaker} /></span>}
            <div>
              <span className="fy-score__detailwho">{[speaker === undefined ? "Action" : names.get(speaker.id) ?? speaker.name, lineLetter,
                chosenSpan?.cutFrames ? cutFrames(chosenSpan.cutFrames) :
                  chosenSpan && `Rehearsal · ${chosenSpan.start} s`].filter(Boolean).join(" · ")}</span>
              <span className={chosenLine.kind === "dialogue" ? "fy-score__detailwords" : "fy-score__detailact"}>{chosenLine.text}</span>
            </div>
          </div>
          <dl className="fy-score__staves">
            {STAVES.filter(([key]) => chosenLine.kind === "dialogue" || key !== "playing").map(([key, label]) => (
              <div key={key} className="fy-score__stave">
                <dt>{label}</dt>
                <dd>
                  <StaveText
                    value={chosenLine.staves?.[key]}
                    placeholder="—"
                    disabled={locked || chosenLine.blockId === undefined}
                    onSave={(next) => {
                      const id = chosenLine.blockId;
                      if (id) save({ lines: { [id]: { [key]: next } } }, { lines: { [id]: { [key]: chosenLine.staves?.[key] ?? null } } });
                    }}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {locks.length === 0 && nots.length === 0 ? null : (
        <div className="fy-score__foot">
          <ScoreLocks locks={locks} />
          {locks.length > 0 && nots.length > 0 ? <span className="fy-score__footgap" /> : null}
          {nots.map((not, at) => <span key={`not-${at}`} className="fy-score__not"><Ban size={12} />{not}</span>)}
        </div>
      )}
    </section>
  );
}
