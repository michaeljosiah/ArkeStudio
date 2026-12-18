import { useEffect, useState } from "react";
import type { ExtensionCatalogue, ExtensionReply, ReviewedSkill } from "@arke-studio/contracts";
import { EditorDialog } from "./editor-dialog.js";
import { Button, Select } from "./ui.js";

export default function SkillReview({ catalogue, preview, draft, onSend }: {
  catalogue: ExtensionCatalogue;
  preview: NonNullable<NonNullable<Window["arke"]>["extensions"]>;
  draft: string;
  onSend(skill: ReviewedSkill): void;
}) {
  const skills = catalogue.packages.flatMap(pack => "enabled" in pack && pack.enabled
    ? pack.skills.map(skill => ({ ...skill, packVersion: pack.version })) : []);
  const [id, select] = useState("");
  const [result, setResult] = useState<ExtensionReply>();
  const skill = skills.find(item => item.id === id);
  useEffect(() => {
    if (!id) return;
    let active = true;
    void preview({ kind: "preview-skill", id, revision: catalogue.revision }).then(
      value => { if (active) setResult(value); },
      () => { if (active) setResult({ status: "failed", reason: "Could not load the skill. Try again." }); });
    return () => { active = false; };
  }, [catalogue.revision, id, preview]);

  function choose(value: string) {
    setResult(undefined);
    select(value);
  }
  if (!skills.length) return null;
  return <>
    <Button size="sm" variant="ghost" onClick={() => choose(skills[0]!.id)}>Review with skill…</Button>
    <EditorDialog open={Boolean(skill)} title="Review with a skill" width={540} onClose={() => choose("")}>
      <div style={{ overflowWrap: "anywhere", overflowY: "auto", padding: 16 }}>
        <Select label="Installed skill" value={id} onChange={event => choose(event.target.value)}>
          {skills.map(item => <option key={item.id} value={item.id}>{item.title} · {item.id}</option>)}
        </Select>
        {result?.status === "failed" && <p role="alert">{result.reason}</p>}
        {!result && <p role="status">Loading guidance…</p>}
        {result?.status === "preview" && result.selection.id === id && <>
          <p>{id} · Pack {skill?.packVersion} · Skill v{result.version} · Unverified publisher</p>
          <p>{result.when}</p>
          <pre tabIndex={0} style={{ whiteSpace: "pre-wrap", maxHeight: "30vh", overflowY: "auto" }}>{result.body}</pre>
          <p>Your configured model can read this guidance for one reply, along with your message, attachments and usual chat context. It may run outside your PC. No changes will be proposed.</p>
          {draft ? <Button variant="primary" onClick={() => { choose(""); onSend(result.selection); }}>Share skill and send message</Button>
            : <p>Close this preview and write a message first.</p>}
        </>}
      </div>
    </EditorDialog>
  </>;
}
