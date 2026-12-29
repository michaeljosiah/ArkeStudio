import { useState } from "react";
import type { SceneRecord, ScoreCoverageLink, WorldBundle } from "@arke-studio/contracts";
import { useGlobalChat } from "../../components/global-chat-context.js";
import { Button, Select } from "../../components/ui.js";
import { conversationProps } from "../../lib/global-chat.js";

/** The selection belongs to Read. Only an editable request goes into the scene conversation. */
export function DialogueShots({ scene, world, productionId, characters, coverage }: {
  scene: SceneRecord;
  world: WorldBundle;
  productionId: string;
  characters: ReadonlyMap<string, string>;
  coverage: ReadonlyMap<string, ScoreCoverageLink[]>;
}) {
  const chat = useGlobalChat();
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [notice, setNotice] = useState("");
  const blocks = scene.script?.blocks ?? [];
  const start = blocks.findIndex(block => block.id === from);
  const end = blocks.findIndex(block => block.id === through);
  const selected = start >= 0 && end >= start ? blocks.slice(start, end + 1) : [];
  const ids = new Set(selected.map(block => block.id));
  const lines = selected.filter(block => block.kind === "dialogue");
  const speakers = new Set(lines.map(block => block.speaker));
  const problem = start < 0 || end < 0 ? "Choose the first and last blocks of the exchange."
    : end < start ? "Choose an ending after the first block."
    : blocks.filter(block => ids.has(block.id)).length !== ids.size ? "A block ID repeats. Repair the script before choosing this exchange."
    : lines.some(block => !block.speaker || !characters.has(block.speaker)) ? "Choose a current character for each spoken line."
    : speakers.size !== 2 ? "Choose an exchange between two speakers. Include a line from each."
    : "";
  const linked = selected.filter(block => coverage.get(block.id)?.some(link => link.status === "fresh"));
  const draft = () => {
    const { worldId } = world.meta;
    const page = chat?.forPage();
    if (!chat || !page || page.worldId !== worldId || page.entry.kind !== "scene" ||
      page.entry.productionId !== productionId || page.entry.sceneId !== scene.id) {
      setNotice("Open this scene’s chat, then try again.");
      return;
    }
    // A shot may be selected in the workspace. Leave it selected, but keep its prefix out of this request.
    const props = page.props?.subject?.kind === "scene" ? page.props : { ...conversationProps(worldId, page.entry),
      subject: { kind: "scene" as const, sceneId: scene.id } };
    const request = [
      `Suggest dialogue shots only for scene ${scene.number} (${scene.id}), version ${scene.version}, blocks ${start + 1}–${end + 1} (${from} through ${through}, inclusive).`,
      "Read the scene first. If the passage changed, ask me to select it again. Compare with current coverage. Explain only useful additions or tell me why the existing shots are enough.",
      "Respect the Look, named camera setups, screen direction, continuity locks, off-screen speech and deliberate holds. Consider a wide, matched over-the-shoulders and a listener reaction on the same line. A held two-shot can be enough. Use an insert only if a prop matters.",
      "Keep existing shots, script and readings. Reuse the setup on a return. Link each angle to its exact script block. Propose additions on one scene card for review. No generation or transfers.",
    ].join(" ");
    const latest = world.conversations.filter(({ entryContext: entry }) => entry?.kind === "scene" &&
      entry.productionId === productionId && entry.sceneId === scene.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const outcome = chat.stageSceneDraft({ ...page, props }, request, latest?.id);
    setNotice(outcome === "ready" ? "Review and edit the draft in scene chat before sending."
      : outcome === "replace-required" ? "Scene chat already has a draft. Finish or clear it, then try again."
      : "Chat is busy. Finish the current action, then try again.");
  };
  const picker = (label: string, value: string, choose: (id: string) => void) => (
    <label>{label}
      <Select label={label} value={value} onChange={event => { choose(event.currentTarget.value); setNotice(""); }}>
        <option value="">Choose a block…</option>
        {blocks.map((block, index) => <option key={index} value={block.id}>
          {index + 1} · {block.kind === "action" ? "Action" : characters.get(block.speaker ?? "") ?? "Missing speaker"} · {block.text.slice(0, 72)}
        </option>)}
      </Select>
    </label>
  );
  return <section className="fy-score__exchange" aria-label="Plan a conversation">
    {picker("First block", from, setFrom)}
    {picker("Last block", through, setThrough)}
    <p role="status">{problem || notice || `${linked.length} of ${selected.length} blocks have current shot coverage. You can edit the request before sending.`}</p>
    <div>
      <Button size="sm" variant="outline" disabled={!!problem} onClick={draft}>Draft in scene chat</Button>
      {!problem && <Button size="sm" variant="ghost" onClick={event => {
        event.currentTarget.closest(".fy-score")?.querySelector<HTMLElement>(`[data-score-block="${from}"]`)?.focus();
      }}>Show passage</Button>}
    </div>
  </section>;
}
