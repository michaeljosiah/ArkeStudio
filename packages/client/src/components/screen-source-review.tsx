import { useEffect, useMemo, useState } from "react";
import { sha256Hex, ulid, versionDiff } from "@arke-studio/contracts";
import { openChapter, readChapterVersion, readDramaSource, send, subscribeChapterOpenResults, subscribeCommandFailures } from "../lib/store.js";
import { CompareRow } from "../screens/chapter-compare.js";
import { PageSheet } from "./page-sheet.js";
import type { screenSourceChanges, ScreenSourceTarget } from "./screen-source-notice.js";

type Change = ReturnType<typeof screenSourceChanges>[number];
type Review = { worldId: string; productionId: string; storyId: string; target: ScreenSourceTarget; expectedVersion: number; moved: boolean };

export default function SourceReview({ changes, onClose, ...review }: Review & { changes: Change[]; onClose: () => void }) {
  const [selected, setSelected] = useState(changes[0]!.key);
  const change = changes.find(c => c.key === selected) ?? changes[0]!;
  return <PageSheet open onClose={onClose} title="Adaptation source">
    {changes.length > 1 && <label>Chapter <select value={change.key} onChange={event => setSelected(event.target.value)}>
      {changes.map(c => <option key={c.key} value={c.key}>{c.title} · {c.status}</option>)}
    </select></label>}
    <h3>{change.title}</h3>
    {!change.chapter?.bodyHash ? <p>{change.status}</p>
      : <ChapterComparison key={`${change.key}:${change.chapter.bodyHash}`} {...review} change={change} currentHash={change.chapter.bodyHash} />}
  </PageSheet>;
}

function ChapterComparison({ worldId, productionId, storyId, target, expectedVersion, moved, change, currentHash }: Review & { change: Change; currentHash: string }) {
  const { pin, chapter } = change;
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [request, setRequest] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const fail = (message: string) => { if (live) setError(message); };
    const prior = readDramaSource(worldId, productionId, pin.hash).catch((err: Error) => {
      if (!pin.version || !chapter) throw err;
      return readChapterVersion(worldId, storyId, chapter.file, pin.version);
    });
    void prior.then(body => {
      if (`sha256:${sha256Hex(body)}` !== pin.hash) throw new Error("The earlier text does not match the citation.");
      if (live) setBefore(body);
    }).catch((err: Error) => fail(err.message));
    const id = openChapter(worldId, storyId, pin.chapter);
    if (!id) fail("The studio is disconnected.");
    const stop = subscribeChapterOpenResults(result => {
      if (result.requestId !== id) return;
      if (result.disposition === "opened" && result.body !== undefined && `sha256:${sha256Hex(result.body)}` === currentHash) {
        setAfter(result.body);
      } else fail("The source has changed or could not be opened. Open the comparison again.");
    });
    return () => { live = false; stop(); };
  }, [worldId, productionId, storyId, pin.chapter, pin.hash, pin.version, chapter?.file, currentHash]);
  useEffect(() => subscribeCommandFailures(event => {
    if (request && event.requestId === request) { setError(event.reason); setRequest(null); }
  }), [request]);
  const changes = useMemo(() => before === null || after === null ? null : versionDiff(before, after).filter(row => row.kind !== "same"), [before, after]);
  const keep = () => {
    const requestId = ulid();
    if (send({ kind: "keep-screen-source", requestId, worldId, productionId, storyId, target, expectedVersion,
      chapterId: pin.chapter, previousHash: pin.hash, reviewedHash: currentHash })) setRequest(requestId);
    else setError("The studio is disconnected.");
  };
  return <>
    {changes === null && !error && <p role="status">Reading the cited and current text…</p>}
    {changes !== null && (changes.length ? <div className="fy-compare__grid">
      <strong>Cited text</strong><strong>Current text</strong>
      {changes.map((paragraph, i) => <CompareRow key={i} paragraph={paragraph} />)}
    </div> : <p>The source formatting changed.</p>)}
    {error && <p role="alert">{error}</p>}
    {moved ? <p role="alert">The adaptation changed. Open the comparison again.</p>
      : <button className="ui-btn" type="button" disabled={changes === null || request !== null} onClick={keep}>
        {request ? "Keeping…" : "Keep adaptation"}
      </button>}
  </>;
}
