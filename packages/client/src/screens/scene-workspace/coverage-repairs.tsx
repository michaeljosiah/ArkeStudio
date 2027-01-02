import { useMemo, useState } from "react";
import { actionLinkChoices, dialogueLinkChoices, takeShotCast, type ProductionBundle, type SceneRecord, type ScoreCoverageLink, type ScoreLine, type ScriptBlock, type WorldBundle } from "@arke-studio/contracts";
import { Button, Select } from "../../components/ui.js";
import type { SceneWriter } from "./scene-writer.js";
import { editLine, ScoreWords } from "./score-words.js";

export function LineCoverage({ world, scene, production, entry, links, block, address, characters, knownSpeaker,
  write, refusalVersion, onOpenShot }: {
  world: WorldBundle;
  scene: SceneRecord;
  production: ProductionBundle;
  entry: ScoreLine;
  links: readonly ScoreCoverageLink[];
  block: ScriptBlock | undefined;
  address: string;
  characters: ReadonlyMap<string, string>;
  knownSpeaker: boolean;
  write: SceneWriter["write"] | undefined;
  refusalVersion: number;
  onOpenShot: (id: string) => void;
}) {
  return <>
    {links.length === 0 ? "No linked shot" : links.map(({ shot, status, confirm }) => (
      <div key={shot.id}>
        <Button size="sm" variant="ghost" onClick={() => onOpenShot(shot.id)}>Shot {shot.number}</Button>
        {entry.kind === "dialogue" && status === "fresh" && <span>
          {!entry.speaker || !knownSpeaker ? "Check speaker"
            : takeShotCast(shot, world.sheets).visible.has(entry.speaker) ? "Speaker on screen" : "Speaker off screen"}
        </span>}
        {entry.kind === "dialogue" && status === "fresh" && entry.speaker && knownSpeaker && !shot.visualFacts &&
          !takeShotCast(shot, world.sheets).visible.has(entry.speaker) && <p>
            Plain names don’t put the speaker in frame. Leave off screen for a reaction shot or{" "}
            <Button size="sm" variant="outline" disabled={!write}
              onClick={() => write?.({ kind: "edit-shot", shotId: shot.id,
                change: { description: [shot.description.trimEnd(), "@" + entry.speaker].filter(Boolean).join(" ") } })}>
              Show {characters.get(entry.speaker)} in shot {shot.number}
            </Button>
          </p>}
        {status === "ambiguous" ? <span>Ambiguous link</span> : null}
        {confirm ? <>
          <span>Text changed</span>
          <Button size="sm" variant="outline" disabled={!write}
            aria-label={`Confirm shot ${shot.number} still covers this line`}
            onClick={() => write?.({ kind: "edit-shot", shotId: shot.id, change: confirm() })}>Still covers this line</Button>
        </> : null}
      </div>
    ))}
    {block?.kind === "dialogue" ? (
      <LineSpeaker key={`speaker:${scene.id}:${scene.version}`} block={block} shotId={links[0]?.shot.id} characters={characters} write={write} />
    ) : null}
    {block && (block.kind === "action" ? !block.speaker : block.speaker && characters.has(block.speaker)) ? (
      <ScoreWords key={address} address={address} block={block} shotId={links[0]?.shot.id} version={scene.version}
        write={write} refusalVersion={refusalVersion} />
    ) : null}
    {entry.blockId ? (
      <LinkShot key={`shot:${scene.id}:${scene.version}`} production={production} scene={scene}
        blockId={entry.blockId} kind={entry.kind} another={links.length > 0 && block?.kind === "dialogue"} write={write} />
    ) : null}
  </>;
}

function LinkShot({ production, scene, blockId, kind, another, write }: {
  production: ProductionBundle;
  scene: SceneRecord;
  blockId: string;
  kind: ScoreLine["kind"];
  another: boolean;
  write: SceneWriter["write"] | undefined;
}) {
  const [shotId, setShotId] = useState<string | null>(null);
  const noun = kind === "action" ? "action" : "line";
  const choices = useMemo(() => kind === "action" ? actionLinkChoices(scene, blockId)
    : dialogueLinkChoices(production, scene, blockId), [kind, production, scene, blockId]);
  const choice = choices.find(item => item.shot.id === shotId);
  if (!choices.length) return null;
  if (another && shotId === null) return (
    <div><Button size="sm" variant="ghost" disabled={!write} onClick={() => setShotId("")}>Link another shot</Button></div>
  );
  return (
    <div>
      <Select label={another ? "Choose another shot for this line" : `Choose a shot for this ${noun}`} value={choice?.shot.id ?? ""} disabled={!write}
        onChange={event => setShotId(event.currentTarget.value)}>
        <option value="">{another ? "Choose a later shot…" : "Link a shot…"}</option>
        {choices.map(({ shot, duplicates }) => (
          <option key={shot.id} value={shot.id}>Shot {shot.number} · {shot.title}{duplicates ? ` · ${duplicates} links` : ""}</option>
        ))}
      </Select>
      {another && <span>All views share one reading. Timing stays the same.</span>}
      {choice ? (
        <Button size="sm" variant="outline" disabled={!write}
          onClick={() => write?.({ kind: "edit-shot", shotId: choice.shot.id, change: choice.confirm() })}>
          {choice.duplicates ? `Keep one link to this ${noun}` : "Link shot"}
        </Button>
      ) : null}
      {another && <Button size="sm" variant="ghost" disabled={!write} onClick={() => setShotId(null)}>Cancel</Button>}
    </div>
  );
}

/** One speaker per script block, however many shots cover it. Never save the display text with mentions expanded. */
function LineSpeaker({ block, shotId, characters, write }: {
  block: ScriptBlock;
  shotId: string | undefined;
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
  // A speaker repair must never trim or truncate the original words.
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
          onClick={() => speaker && write?.(editLine(block.id, shotId, block.text, speaker))}>
          Save speaker
        </Button>
      </> : <p>Check the line length and surrounding spaces in the script before changing the speaker.</p>}
      <Button size="sm" variant="ghost" disabled={!write} onClick={() => setChoice(null)}>Cancel</Button>
    </div>
  );
}
