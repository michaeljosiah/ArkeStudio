import { useMemo, useState, type CSSProperties } from "react";
import {
  characterLabels,
  parseMentions,
  sceneScore,
  sceneUnderLook,
  scorePromptFor,
  takeLines,
  topviewSentTake,
  type ProductionBundle,
  type SceneRecord,
  type Shot,
  type Take,
  type WorldBundle,
} from "@arke-studio/contracts";
import { Ban, ChevronDown, ChevronRight, Eye, Lock } from "./icons.js";
import { mediaUrl } from "../lib/media.js";
import { shotPicturePath } from "../screens/scene-workspace/boards.js";
import { SheetPicture } from "../screens/scene-workspace/cast-picker.js";
import { scoreColours } from "../screens/scene-workspace/score.js";
import { SentTakeScore } from "../screens/editor-take-request.js";

/*
 * What a take was sent (design turn 292d, epic 3511 slice 5), on Generate's bench under the shot's
 * press row: the set-up's picture, the faces sent, how many looks and glances, the lock that matters
 * most and how many nots, with the Score's version and beat as data and Open in Score. Show prompt
 * opens the exact prompt in mono: the take's own, as it went, or the Score's translation before any
 * take is made. A prompt written by hand shows Written by hand where the Score would be.
 */
type ScoreSentProps = {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  shot: Shot;
  take: Take | null;
  family: string;
  onOpenScore: (beatNumber: number | null) => void;
};

export function ScoreSent(props: ScoreSentProps) {
  const { production, scene, shot, take } = props;
  if (take?.provider !== "topview") return <CurrentScore {...props} />;
  const sent = topviewSentTake(production, take, shot.id);
  return sent?.decision.request.sceneId === scene.id
    ? <SentTakeScore decision={sent.decision} />
    : <p>Sent Take Score unavailable for this take.</p>;
}

function CurrentScore({ world, production, scene, shot, take, family, onOpenScore }: ScoreSentProps) {
  const [open, setOpen] = useState(false);
  const aspect = production.meta.aspect ?? "16:9";
  const byHand = shot.promptOverride !== undefined && shot.promptOverride.capability !== "image";
  const translated = useMemo(() => scorePromptFor({ sheets: world.sheets, look: production.meta.look, scene, shot, family, aspect }),
    [world.sheets, production.meta.look, scene, shot, family, aspect]);
  const score = useMemo(() => {
    const names = new Map([...characterLabels(world.sheets)].map(([id, { label }]) => [id, label]));
    return sceneScore({ scene, beats: [], defaults: sceneUnderLook(scene, production.meta.look).defaults, nameOf: (id) => names.get(id) });
  }, [scene, world.sheets, production.meta.look]);
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  // Only in a scene with a Score: elsewhere a prompt written by hand is simply the shot's prompt.
  if (scene.score === undefined || (!byHand && translated === null)) return null;
  const prompt = take?.prompt ?? (byHand ? shot.promptOverride!.text : translated);
  const beat = score.beats.find((candidate) => candidate.shotIds.includes(shot.id));
  const lines = takeLines(score, [shot]);
  const looks = lines.flatMap((line) => line.staves?.looks ?? []);
  const glances = looks.filter((look) => look.glance === true).length;
  const lock = scene.score?.locks?.[0];
  const nots = beat?.nots?.length ?? 0;
  const cited = [...new Set(parseMentions(shot.description))].flatMap((id) => world.sheets.filter((sheet) => sheet.id === id && sheet.type === "character"));
  const frame = shotPicturePath(production, world.artifacts, shot.id);
  const picture = frame === null || world.meta.slug === undefined ? null : mediaUrl(world.meta.slug, frame);
  const letter = score.setUpOf.get(shot.id);
  // What the facts are of: the Score as it stands. They are what the take was sent only where its
  // prompt carries today's translation; after the Score changes they are labelled as now, beside
  // the prompt as it went (codex on PR 3522). Before a take they are what one would be sent.
  const sentAsNow = take !== null && translated !== null && (take.prompt ?? "").includes(translated);
  const label = byHand ? "Sent" : take === null ? "To send" : sentAsNow ? "Sent" : "Score now";
  // The version a take was sent, where it recorded one (issue 3525); else the Score as it stands.
  const version = sentAsNow ? take.provenance.sceneVersion ?? scene.version : scene.version;
  return (
    <div className="fy-scoresent" data-testid="score-sent">
      <div className="fy-scoresent__head">
        <span className="fy-gen__label">{label}</span>
        <span className="fy-mono">{byHand ? "Written by hand" : [`Score v${version}`, beat?.id === undefined ? null : `beat ${beat.number}`].filter(Boolean).join(" · ")}</span>
        <button type="button" className="fy-linkbtn" onClick={() => onOpenScore(beat?.id === undefined ? null : beat.number)}>Open in Score</button>
      </div>
      {byHand ? null : (
        <div className="fy-scoresent__body">
          <span className="fy-scoresent__setup" data-empty={picture === null || undefined}>
            {picture === null ? null : <img src={picture} alt="" draggable={false} />}
            {letter === undefined ? null : <b>{letter}</b>}
          </span>
          <div className="fy-scoresent__facts">
            {cited.length === 0 ? null : (
              <span className="fy-scoresent__line">
                {cited.map((person) => (
                  <span key={person.id} className="fy-score__face fy-score__face--small" style={colours.get(person.id) === undefined ? undefined : ({ "--who": colours.get(person.id) } as CSSProperties)}>
                    <SheetPicture world={world} sheet={person} />
                  </span>
                ))}
                <span className="fy-mono">{cited.length} {cited.length === 1 ? "person" : "people"}</span>
              </span>
            )}
            {looks.length === 0 ? null : <span className="fy-scoresent__line"><Eye size={13} />{looks.length} look{looks.length === 1 ? "" : "s"}{glances === 0 ? "" : ` · ${glances} glance${glances === 1 ? "" : "s"}`}</span>}
            {lock === undefined ? null : <span className="fy-scoresent__line" title={lock.text}><Lock size={13} /><span>{lock.text}</span></span>}
            {nots === 0 ? null : <span className="fy-scoresent__line"><Ban size={13} />{nots} not{nots === 1 ? "" : "s"}</span>}
          </div>
        </div>
      )}
      {prompt === null || prompt === undefined ? null : (
        <>
          <button type="button" className="fy-scoresent__show" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{take?.prompt === undefined ? "Show prompt" : "Prompt sent"}
          </button>
          {open ? <pre className="fy-scoresent__prompt" data-testid="score-sent-prompt">{prompt}</pre> : null}
        </>
      )}
    </div>
  );
}
