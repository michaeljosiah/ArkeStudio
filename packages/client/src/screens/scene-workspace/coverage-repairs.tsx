import { useMemo, useState } from "react";
import { actionLinkChoices, dialogueLinkChoices, type ProductionBundle, type SceneRecord, type ScoreLine, type ScriptBlock } from "@arke-studio/contracts";
import { Button, Select } from "../../components/ui.js";
import type { SceneWriter } from "./scene-writer.js";

export function LinkShot({ production, scene, blockId, kind, write }: {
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
export function LineSpeaker({ block, shotId, characters, write }: {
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
