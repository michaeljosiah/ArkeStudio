import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router";
import { bibleSize, freePlanStop, narratorLabelFor, speechPlanLabel, splitBible } from "@arke-studio/contracts";
import { RichMarkdownEditor } from "../components/editor/rich-markdown-editor.js";
import { updateRichModeGate, type RichModeGate } from "../components/editor/rich-mode.js";
import { Button, Callout, IconButton } from "../components/ui.js";
import { HeldBar } from "../components/held-bar.js";
import { PageSheet } from "../components/page-sheet.js";
import { useGlobalChat } from "../components/global-chat-context.js";
import { chatSurfaceForPage } from "../lib/global-chat.js";
import { PASSAGE_ACTIONS } from "../lib/passage-actions.js";
import { ToolProgress } from "./tool-progress.js";
import { useMediaQuery } from "../lib/media-query.js";
import { Speaker } from "../components/icons.js";
import { Loading } from "../components/loading.js";
import { readBibleSection, restoreBible, saveBible, useStore, useVoiceAudio, useVoiceParts } from "../lib/store.js";
import { useOpenWorldGuard } from "../lib/selectors.js";
import { mediaUrl } from "../lib/media.js";
import { clearQueue, enqueueClip, playClip } from "../lib/audio.js";
import { ClipPlayButton } from "../components/player.js";
import { ReadAloudConfirmation } from "../components/read-aloud-confirmation.js";
import { FreePlanStop } from "../components/free-plan-stop.js";
import { RemoteVoiceUploadConfirmation, useVoiceUploadAsk } from "../components/remote-voice-upload-confirmation.js";

/**
 * The world Bible (master §4.5) — one page, one document, no approval step.
 *
 * Everything on this screen follows from that last part. Nothing here proposes; the text saves in
 * place. What replaces the accept step is on screen instead: the version, the meter, and a list of
 * every earlier version with a way back to it. An author who can see what a save cost and undo it
 * in one click does not need to be asked first.
 */

/** Long enough that a pause reads as a pause, short enough that nobody watches the word "Saving". */
const AUTOSAVE_MS = 1200;

/**
 * Where the meter stops being informational and starts being advice.
 *
 * Not a cap — nothing truncates, ever, and the point of the whole design is that the Studio reads
 * the bible whole. This is the size at which carrying it on every turn is worth mentioning, which
 * is a different thing from the size at which it is wrong. Roughly 4,000 words.
 */
const NOTABLE_CHARACTERS = 24_000;

/** What an empty bible says. The source editor appends an example; the rich one cannot show one. */
const PLACEHOLDER =
  "Write anything here — what this world is about, how it should feel, what you have not decided yet.";

export function BibleScreen() {
  const { worldId } = useParams();
  const world = useOpenWorldGuard(worldId);
  const { state } = useStore();
  const bible = world?.bible;
  // 48px gutters + 28px gap + 240px rail + a 480px document (turn 163).
  const compact = useMediaQuery("(max-width: 843px)");
  const [contentsOpen, setContentsOpen] = useState(false);
  const editorHost = useRef<HTMLDivElement>(null);
  const location = useLocation(), chat = useGlobalChat();
  const [writingNotice, setWritingNotice] = useState("");
  const stageWriting = (line: string) => {
    const surface = chatSurfaceForPage(state, location.pathname);
    if (!surface || !chat) { setWritingNotice("Open World Chat to ask about this Bible."); return; }
    const field = editorHost.current?.querySelector("textarea, [contenteditable=true]");
    const selection = document.getSelection?.();
    const selected = field instanceof HTMLTextAreaElement ? field.selectionStart !== field.selectionEnd ? field.value.slice(field.selectionStart, field.selectionEnd) : "" :
      selection?.anchorNode && selection.focusNode && field?.contains(selection.anchorNode) && field.contains(selection.focusNode) ? selection.toString() : "";
    const prompt = selected.trim() ? `${line} in this selected Bible passage. Suggest a revision for my review; do not edit automatically.\n\n${selected}` :
      `${line} in my saved World Bible. Suggest changes for my review; do not edit automatically.`;
    const result = chat.stageDraft(surface, prompt);
    setWritingNotice(result === "ready" ? "Review the request in World Chat before sending." : result === "replace-required" ? "Your existing World Chat draft is retained. Finish it before staging another request." : "World Chat is busy. Try again when it is ready.");
  };
  useEffect(() => { if (!compact) setContentsOpen(false); }, [compact]);

  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /*
   * The version the editor is writing against.
   *
   * Held in a ref rather than read from the bundle at save time because the two disagree exactly
   * when it matters: the Studio can edit the bible mid-conversation, and a save that quietly
   * carried the newer version would overwrite that edit instead of being refused by it.
   */
  const base = useRef<number | null>(null);

  const live = bible?.text ?? "";
  const text = draft ?? live;

  // Adopt the document from underneath the editor whenever it moves and nothing is being typed.
  // That covers all three writers — this screen, the Studio, and a text editor outside the app —
  // without any of them needing to know about the others.
  useEffect(() => {
    if (draft === null) base.current = bible?.version ?? 1;
  }, [bible?.version, draft]);

  /*
   * The draft lives until the store speaks again, and not one render longer.
   *
   * It used to be cleared the moment the save was dispatched, which left a window showing `live` —
   * still the pre-save text until the coordinator's snapshot arrives — as the authoritative
   * document. A text area only flickered; the rich editor reads that as the file having moved
   * underneath it and reloads, taking the caret with it. Dropping the draft on the *next* snapshot
   * covers both writers: our own echo (identical text, nothing happens) and somebody else's edit
   * (different text, adopted). It cannot stick, because any snapshot at all releases it.
   */
  const draftedFrom = useRef<string | null>(null);
  useEffect(() => {
    if (draft !== null && live !== draftedFrom.current) setDraft(null);
  }, [live, draft]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /*
   * Which editor owns this bible.
   *
   * Deciding costs a full markdown parse, so `updateRichModeGate` reuses the last verdict for a
   * document the rich editor itself wrote, and re-reads anything else — including text typed in the
   * source editor, which is a text area somebody can put HTML into. `richWrite` is what carries
   * that distinction: it holds the last text only while the rich editor was the one that produced
   * it, and is cleared the moment the source editor writes.
   *
   * It judges `text` and not `live`, which is the whole difference between catching that and not.
   * The two are the same until somebody types, and then `text` is the draft — the document the rich
   * editor would actually be handed. Judging `live` meant HTML typed in the source editor and still
   * inside the 1200ms before it saved was invisible here, so the toggle could hand the rich editor
   * exactly the document this gate exists to keep away from it.
   *
   * Skipped entirely while the source editor is up: there is no question to answer, the text area
   * is showing either way, and asking would put a parse on every keystroke. The verdict is taken
   * again on the way back, against whatever was typed in the meantime.
   */
  const [preferSource, setPreferSource] = useState(false);
  const richWrite = useRef<string | null>(null);
  const gate = useRef<RichModeGate | null>(null);
  if (!preferSource) gate.current = updateRichModeGate(gate.current, text, richWrite.current);
  const richRefusal = gate.current?.verdict ?? null;
  const richMode = richRefusal === null && !preferSource;

  const onChange = (value: string) => {
    if (draft === null) draftedFrom.current = live;
    richWrite.current = richMode ? value : null;
    setDraft(value);
    setSaving(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!worldId) return;
      saveBible(worldId, value, base.current ?? undefined);
      setSaving(false);
    }, AUTOSAVE_MS);
  };

  const size = useMemo(() => bibleSize(text), [text]);
  const outline = useMemo(() => splitBible(text), [text]);

  /*
   * Read-aloud, on the contents rather than in the prose (2026-08-24).
   *
   * The sheet screen puts its speaker on hover over the paragraph itself, which works there
   * because a sheet's readable prose is two short blocks. A bible is one long editable document
   * and the body of this screen is a text editor — hanging a play button inside it would fight
   * the caret. The contents list already names every section, so it is the one place that can
   * offer "hear this" without getting in the way of writing.
   *
   * Asked for by an author who wanted the story read back to her. The whole arc lives in here.
   */
  const voiceAudio = useVoiceAudio();
  const [read, setRead] = useState<{ requestId: string; heading: string } | null>(null);
  const readResult = read ? voiceAudio[read.requestId] : undefined;
  /*
   * The quote whose Confirm has been pressed (issue 1211, as the sheet does it): the newest
   * event for a request stays `confirmation-required` until the first piece lands, so without
   * this the dialog would come back after its own Confirm — and a second press on a charged
   * read is a second charge. A revised quote is a new key, and asks again.
   */
  const [submittedRead, setSubmittedRead] = useState<string | null>(null);
  // A cloned narrator's recording is asked about before the price (issue 1215); the answer rides
  // on every later frame of the section's read.
  const liveRead = useRef<string | null>(null);
  liveRead.current = read?.requestId ?? null;
  const upload = useVoiceUploadAsk(() => liveRead.current);
  // Named as this world will hear it (SPEC-046 R-37): a clone is its own world's, and a choice
  // that cannot narrate here is named as the shipped local voice it falls to; once the section
  // lands, the voice that read it.
  // The reader names its plan where a price would show (design turn 182): `· free plan`.
  const readerPlan = speechPlanLabel(state?.app.manifest?.models.find((model) => model.provider === (readResult?.provider ?? state.app.narrator?.provider) && model.id === (readResult?.model ?? state.app.narrator?.model)));
  const narratorLabel = `${narratorLabelFor(state?.app.narrator ?? null, worldId, readResult?.status === "ready" ? readResult : undefined)}${readerPlan !== null ? ` · ${readerPlan}` : ""}`;
  /*
   * Plays the moment it lands, rather than making somebody press twice for the same thing.
   *
   * A long section arrives in pieces, because local synthesis runs at about the speed of speech
   * and holding the first word until the last one exists is a ten-minute silence. Each piece is
   * queued as it appears and the first starts immediately; the player walks the rest. A short
   * section still arrives whole and takes the single-clip path, unchanged. Cloud pieces (issue
   * 1208) land in whatever order the reader finishes them, so the effect follows how many exist
   * rather than how far the array reaches: a later piece landing first fills the array to its
   * final length, and the earlier one filling the gap behind it would otherwise change nothing
   * the effect watches (codex on PR 1210).
   */
  const parts = useVoiceParts()[read?.requestId ?? ""] ?? [];
  const landed = parts.filter((file) => file !== undefined).length;
  const queued = useRef(0);
  useEffect(() => {
    if (!read || !world) return;
    for (let i = queued.current; i < parts.length; i += 1) {
      const file = parts[i];
      if (file === undefined) return; // a gap means the piece is still being made; wait for it
      void enqueueClip({
        id: read.requestId,
        url: mediaUrl(world.meta.slug, file),
        title: read.heading,
        sub: `read aloud · ${narratorLabel}`,
        part: i,
      });
      queued.current = i + 1;
    }
  }, [read?.requestId, read?.heading, landed, world?.meta.slug, narratorLabel]);

  useEffect(() => {
    if (parts.length > 0) return; // a streamed read is already sounding
    if (read && readResult?.status === "ready" && readResult.file && world) {
      void playClip({
        id: readResult.requestId,
        url: mediaUrl(world.meta.slug, readResult.file),
        title: read.heading,
        sub: `read aloud · ${narratorLabel}`,
      });
    }
  }, [read?.heading, readResult?.requestId, readResult?.status, readResult?.file, parts.length, world?.meta.slug, narratorLabel]);
  const history = useMemo(() => {
    const current = bible?.version ?? 1;
    return Array.from({ length: Math.max(0, current - 1) }, (_, i) => current - 1 - i).slice(0, 12);
  }, [bible?.version]);

  if (!state || !world) return null;

  const jumpToSection = (index: number) => {
    setContentsOpen(false);
    // The modal returns focus first; then the document owns the requested destination.
    requestAnimationFrame(() => {
      const host = editorHost.current;
      const heading = host?.querySelectorAll<HTMLElement>(".fy-rme__doc h2")[index];
      if (heading) {
        host?.querySelector<HTMLElement>(".fy-rme__doc")?.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(heading);
        range.collapse(true);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        heading.scrollIntoView({ block: "start" });
      } else {
        const source = host?.querySelector<HTMLTextAreaElement>("textarea");
        const matches = [...text.matchAll(/^## .+$/gm)];
        const offset = matches[index]?.index ?? 0;
        if (source) {
          source.focus();
          source.setSelectionRange(offset, offset);
          source.scrollTop = text.slice(0, offset).split("\n").length * parseFloat(getComputedStyle(source).lineHeight);
          source.scrollIntoView({ block: "start" });
        }
      }
    });
  };
  const contents = (
    <div className="fy-biblegrid__side">
      <section className="fy-bible__panel">
        <h2 className="fy-bible__paneltitle">{compact ? "Contents" : "In here"}</h2>
        {outline.sections.length === 0 ? (
          <p className="fy-bible__empty">
            Headings you write with <code>## </code> show up here.
          </p>
        ) : (
          <ol className="fy-bible__toc">
            {outline.sections.map((section, index) => {
              const mine = read?.heading === section.heading ? readResult : undefined;
              const quote = `${read?.requestId}:${mine?.confirmationToken ?? ""}`;
              // Busy from the press until something lands: nothing yet, or a price answered
              // and not yet made good.
              const preparing = read?.heading === section.heading && (!mine || (mine.status === "confirmation-required" && submittedRead === quote));
              return (
                <li key={index}>
                  <span className="fy-bible__tocrow">
                    <button type="button" className="fy-bible__tocname" onClick={() => jumpToSection(index)}>{section.heading}</button>
                    {mine?.status === "ready" && mine.file && world ? (
                      <ClipPlayButton
                        clip={{
                          id: mine.requestId,
                          url: mediaUrl(world.meta.slug, mine.file),
                          title: section.heading,
                          sub: `read aloud · ${narratorLabel}`,
                        }}
                      />
                    ) : (
                      /* One per heading, six times down the page (issue 1010, U1). The
                         speaker is the word; only the wait still needs one, because a
                         glyph cannot say it is busy. */
                      <IconButton
                        label={preparing ? `Preparing ${section.heading}` : `Read ${section.heading} aloud`}
                        disabled={section.body.trim() === "" || preparing}
                        onClick={() => {
                          if (!worldId) return;
                          queued.current = 0;
                          clearQueue();
                          upload.drop();
                          setRead({ requestId: readBibleSection(worldId, section.heading), heading: section.heading });
                        }}
                      >
                        {preparing ? <Loading inline size={13} /> : <Speaker />}
                      </IconButton>
                    )}
                  </span>
                  {/* The one confirmation every read shares (issue 1211): the reader the
                      quote names, the price, the pieces — this column had the third copy
                      of a sentence that named ElevenLabs whatever read. */}
                  {/* The vendor's question first, for a cloned narrator (issue 1215). */}
                  {read?.heading === section.heading && upload.asked !== null && (
                    <RemoteVoiceUploadConfirmation
                      destinationLabel={upload.asked.destination}
                      destinationNotice={upload.asked.notice}
                      onCancel={() => { upload.drop(); setRead(null); }}
                      onConfirm={() => {
                        const token = upload.answer();
                        if (worldId && read && token !== null) readBibleSection(worldId, section.heading, read.requestId, undefined, token);
                      }}
                    />
                  )}
                  {upload.asked === null && mine?.status === "confirmation-required" && quote !== submittedRead && (
                    <ReadAloudConfirmation
                      inline={compact}
                      title={section.heading}
                      result={mine}
                      onCancel={() => { upload.drop(); setRead(null); }}
                      onConfirm={(token) => {
                        if (!worldId || !read) return;
                        setSubmittedRead(quote);
                        readBibleSection(worldId, section.heading, read.requestId, token, upload.allowed());
                      }}
                    />
                  )}
                  {mine?.status === "failed" && (freePlanStop(mine.error) !== null ? (
                    <FreePlanStop error={mine.error} onDefaultNarrator={() => {
                      if (!worldId) return;
                      queued.current = 0;
                      clearQueue();
                      upload.drop();
                      // This read once in the shipped narrator: a free plan's limit (design turn 182).
                      setRead({ requestId: readBibleSection(worldId, section.heading, undefined, undefined, undefined, true), heading: section.heading });
                    }} />
                  ) : (
                    <span className="fy-bible__tocnote">{mine.error ?? "Read aloud failed."}</span>
                  ))}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="fy-bible__panel">
        <h2 className="fy-bible__paneltitle">Earlier versions</h2>
        {history.length === 0 ? (
          <p className="fy-bible__empty">Nothing here yet.</p>
        ) : (
          <>
            <ul className="fy-bible__versions">
              {history.map((version) => (
                <li key={version}>
                  <span className="fy-mono">v{version}</span>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      if (worldId) restoreBible(worldId, version);
                    }}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

    </div>
  );
  return (
    <div data-screen="bible">
      <div className="fy-hero fy-document-head">
        <div className="fy-document-head__text">
          <div className="fy-hero__eyebrow">
            {world.meta.name} · {bible?.present ? `v${bible.version}` : "not started"} ·{" "}
            {size.words.toLocaleString()} word{size.words === 1 ? "" : "s"}
          </div>
          <h1 className="fy-hero__title fy-document-title">Bible</h1>
        </div>
        {compact && <Button className="fy-bible-contents" onClick={() => setContentsOpen(true)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>Contents</Button>}
      </div>

      <ToolProgress inEditor context="writing" readyActions={chat && <>
        {PASSAGE_ACTIONS.filter(action => ["tighten", "expand", "simplify", "vivid", "critique"].includes(action.id)).map(action =>
          <button key={action.id} type="button" className="fy-set__link" onMouseDown={event => event.preventDefault()} onClick={() => stageWriting(action.line)}>{action.label}</button>)}
        {writingNotice && <small role="status">{writingNotice}</small>}
      </>} />
      <div className="fy-biblegrid">
        <div className="fy-biblegrid__main" ref={editorHost}>
          {richMode ? (
            <RichMarkdownEditor
              // Remounting on the world is what re-reads the document from the store; without it a
              // second bible would open into the first one's editor, holding the first one's text.
              key={worldId}
              value={text}
              onChange={onChange}
              placeholder={PLACEHOLDER}
              ariaLabel="The world bible"
            />
          ) : (
            <textarea
              className="fy-bible__editor"
              value={text}
              onChange={(e) => onChange(e.target.value)}
              spellCheck
              placeholder={`${PLACEHOLDER}\n\n## The tides\n\nThe tide is the world's clock and its accountant.`}
              aria-label="The world bible"
            />
          )}
          <HeldBar className="fy-bible__foot" query="(max-width: 843px)">
            <div className="fy-bible__meter">
              <span className="fy-mono">
                {saving ? "Saving…" : bible?.present ? `Saved · v${bible.version}` : "Not saved yet"}
              </span>
              <span className="fy-mono">
                {size.words.toLocaleString()} words
              </span>
            </div>
            {compact ? <details className="fy-bar-menu"><summary aria-label="Bible options">⋯</summary><div>
              {richRefusal ? <span>{richRefusal.message}</span> : <Button variant="ghost" onClick={() => setPreferSource((source) => !source)}>{preferSource ? "Rich text" : "Markdown source"}</Button>}
            </div></details> : richRefusal ? (
              <span className="fy-mono">{richRefusal.message}</span>
            ) : (
              <Button variant="ghost" onClick={() => setPreferSource((source) => !source)}>
                {preferSource ? "Rich text" : "Markdown source"}
              </Button>
            )}
          </HeldBar>
          {size.characters > NOTABLE_CHARACTERS && (
            <Callout tone="warning" title="This is a long bible now">
              All of it goes to the Studio on every turn — nothing is cut — so it costs about{" "}
              {size.approxTokens.toLocaleString()} tokens each time you say something. That is fine
              if it is all worth carrying. If it is not, the parts you have stopped thinking about
              are the ones to move into Canon or take out.
            </Callout>
          )}
        </div>

        {!compact && contents}
        <PageSheet open={compact && contentsOpen} title="In this bible" onClose={() => setContentsOpen(false)} footer={<span>Tap a heading to jump to it</span>}>
          {contents}
        </PageSheet>
      </div>
    </div>
  );
}
