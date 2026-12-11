import { AdaptationProposal, AdaptationSteps, checkpointName } from "../components/screen-adaptation-checkpoints.js";
import { chapterCalled, comicPilotChapter, screenAdaptation, type ScreenAdaptationStep } from "@arke-studio/contracts";
import { ComicModelChoice } from "../components/comic-model-choice.js";
import { GlobalWorldChatEntry } from "../components/global-chat.js";
import { useClientRender } from "../components/production-studio-context.js";
import { ConversationPanelContent, useConversationPresentation, useConversationState, useGlobalChat } from "../components/global-chat-context.js";
import { HeldBar } from "../components/held-bar.js";
import { ResponsiveSheet } from "../components/responsive-sheet.js";
import { SceneBackRow } from "./scene-workspace/responsive-chrome.js";
import { ChevronUp } from "../components/icons.js";
import { usePhone } from "../lib/media-query.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  ADAPTATION_KINDS, AUDIO_DRAMA_KIND, ConversationIdSchema, GRAPHIC_NOVEL_KIND, adaptableStories, productionSetupProblems, ulid,
  type NarratorSamples as NarratorSamplesValue, type ProductionSetupCommand, type ProductionSetupDraft, type ProductionSetupState,
} from "@arke-studio/contracts";
import { useOpenWorldGuard } from "../lib/selectors.js";
import { attachHostFiles, listHarnessModels, openWorldChat, send, sendWorldChat, subscribeProductionSetupResults, useStore,
  useWorldChatProgress, useWorldChatRefusals, worldChatAttachFiles, worldChatAttachTarget } from "../lib/store.js";
import { ConversationTranscript, attachmentChipLabel, useReadsFromEnd } from "../components/conversation.js";
import { omitAttachment, useOmittedAttachments } from "../lib/omitted-attachments.js";
import { Composer } from "../components/composer.js";
import { useReadReplies } from "../components/read-replies.js";
import { ProductionSetupOutline } from "../components/production-setup-outline.js";
import { FilmTargetCard, ProductionTargetCard } from "../components/production-target-card.js";
import { Button } from "../components/ui.js";
import { HarnessModelStatus, harnessModelsNeedAWord, languageChoiceReason } from "../components/harness-models.js";
import { ModelChip } from "../components/model-chip.js";
import { ModelsCard, PRODUCTION_MODEL_CAPABILITIES, withModelChoice } from "../components/models-card.js";
import { AudioDramaPlanCard, NARRATOR_LABEL, pilotAsk, pilotChapters } from "../components/audio-drama-plan-card.js";
import { ComicAskCards, ComicPlanCard, GraphicNovelReview, comicPilotAsk } from "../components/comic-plan-card.js";

type SetupSeed = NonNullable<Extract<ProductionSetupCommand["action"], { operation: "start" }>["seed"]>;

/**
 * Each format as Format's select names it, in its order; anything that repeats the format says it
 * the same way (issue 3091). A film is just Film: nothing about the kind is short, and a feature
 * had to be made under "Film · short" (issue 3216). The coordinator's setup brief names them alike.
 */
const FORMAT_LABEL: Record<ProductionSetupDraft["kind"], string> = {
  microdrama: "Micro drama", film: "Film", "music-video": "Music video",
  [AUDIO_DRAMA_KIND]: "Story · audio drama", [GRAPHIC_NOVEL_KIND]: "Story · graphic novel", other: "Other",
};

/** How the Format reads back, in the words the door used (design turn 230c). */
function formatLine(draft: ProductionSetupDraft): string {
  return draft.kind === AUDIO_DRAMA_KIND
    ? `story · audio drama · ${draft.audioDrama?.episodes ?? 0} episodes`
    : draft.kind === GRAPHIC_NOVEL_KIND
      ? `story · graphic novel · ${draft.graphicNovel?.chapters.length ?? 0} chapters`
      : `${FORMAT_LABEL[draft.kind].toLowerCase()} · ${draft.aspect} · ${draft.scenes.length} scenes`;
}

/** Same transcript and composer as production chat; the rail is the authoritative setup draft. */
export function ProductionSetupScreen() {
  const { worldId, setupId } = useParams(), global = useGlobalChat(), client = useClientRender();
  if (worldId && setupId && ConversationIdSchema.safeParse(setupId).success && global && client) return <GlobalWorldChatEntry worldId={worldId} conversationId={setupId} />;
  return <ProductionSetupView />;
}

export function ProductionSetupView({ embedded }: { embedded?: { worldId: string; setupId: string } }) {
  const phone = usePhone();
  const setLog = useReadsFromEnd();
  const [outlineOpen,setOutlineOpen] = useState(false);
  const route = useParams(), worldId = embedded?.worldId ?? route.worldId, routeId = embedded?.setupId ?? route.setupId;
  const presentation = useConversationPresentation();
  const world = useOpenWorldGuard(worldId);
  const idResult = ConversationIdSchema.safeParse(routeId);
  const setupId = idResult.success ? idResult.data : null;
  const { state, connection } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  // What the door already answered — an audio drama and the story it adapts (SPEC-057 R-3). Read
  // only by a start: a setup that exists is never rewritten by the page that reopens it.
  const seed = (location.state as { seed?: SetupSeed } | null)?.seed;
  const onSetupPage = !embedded || location.pathname === `/w/${worldId}/productions/setup/${setupId}` || location.pathname === `/w/${worldId}/chat/${setupId}`;
  const workspace = state?.worldChat?.conversationId === setupId ? state.worldChat : null;
  const setup = workspace?.productionSetup;
  const readReplies = useReadReplies(workspace);
  const [message, setMessage] = useConversationState("draft", "");
  const [failure, setFailure] = useConversationState<string | null>("setupFailure", null);
  const [pendingRequest, setPendingRequest] = useConversationState<{ requestId: string; operation: string } | null>("setupPendingRequest", null);
  const pending = pendingRequest?.operation ?? null;
  const [tab, setTab] = useState<"conversation" | "outline">("conversation");
  const [modelId, setModelId] = useConversationState("languageModel", "");
  /*
   * Attach, as every chat composer has it (issue 3089): a music video starts from its song, and
   * setup is where the video is planned. The setup is a conversation like any other, so its files
   * are filed and read the way Builder Chat's are, and each line carries them.
   */
  // Taken off for good on this device, not for a session (issue 3419).
  const omittedAttachments = useOmittedAttachments(worldId, setupId);
  const attachRefusals = useWorldChatRefusals(setupId ?? undefined);
  const turnAttachments = (workspace?.attachments ?? []).slice(-20).filter(attachment => !omittedAttachments.has(attachment.id));
  const pendingRef = useRef(pendingRequest); pendingRef.current = pendingRequest;
  useLayoutEffect(() => { presentation?.owner.holdOpening(presentation.key, pendingRequest !== null); }, [presentation?.owner, presentation?.key, pendingRequest]);
  const opened = useRef<string | null>(null);
  useEffect(() => { if (setupId) presentation?.owner.reportConversation(presentation.key, setupId); }, [presentation?.owner, presentation?.key, setupId]);
  useEffect(() => { if (presentation?.inPanel) setTab("outline"); }, [presentation?.inPanel]);
  const inheritedModel = state?.app.agents.find(agent => agent.name === "world-builder")?.model;
  const unavailable = languageChoiceReason(state, modelId || inheritedModel);
  const progress = useWorldChatProgress(setupId ?? undefined, workspace?.runStartedAt ?? null);
  const running = workspace?.runStatus === "running" || pending === "send" || pending === "retry";
  const locked = setup?.status === "creating" || setup?.status === "created";
  // Change the plan opens the plan card to edit (230c); Start the pilot reviews, then creates.
  const [planEdit, setPlanEdit] = useState(0);
  const startingPilot = useRef(false);
  /*
   * The pilot drafts on creation (R-9, 230c to 230d): Start the pilot, or Create, for an audio
   * drama with a pilot asks Arke for it once, in the same conversation, which carries on as the
   * production's. Only a press on this page asks; reopening a created setup never asks again.
   */
  const draftPilot = useRef<string | null>(null);
  const modelRef = useRef(modelId); modelRef.current = modelId;
  const askForPilot = (created: ProductionSetupState) => {
    const pilot = created.draft.kind === AUDIO_DRAMA_KIND ? created.draft.audioDrama?.pilot : undefined;
    const comicPlan = created.draft.kind === GRAPHIC_NOVEL_KIND ? created.draft.graphicNovel : undefined;
    const comicPilot = comicPilotChapter(comicPlan);
    const ask = pilot ? pilotAsk(pilot) : comicPilot ? comicPilotAsk(comicPilot.title, comicPlan!.chapters.indexOf(comicPilot) + 1) : null;
    if (!worldId || !setupId || draftPilot.current !== setupId || ask === null) return;
    // Held until the ask is sent (codex on PR 1945): a setup still open here asks again on
    // reconnect; one left for the pilot's page has its empty page's Draft the pilot with Arke.
    if (sendWorldChat(worldId, setupId, ask, [], undefined, modelRef.current || undefined) !== null) draftPilot.current = null;
  };
  useEffect(() => {
    if (!startingPilot.current || !setup?.review || pending) return;
    startingPilot.current = false;
    command({ operation: "create", expectedRevision: setup.draft.revision, reviewId: setup.review.id });
  }, [setup?.review?.id, pending]);
  // A review refused lets the press go (it is pressed again). Only a refusal: the request can settle
  // before the review reaches this page, and on that order the press was dropped and needed a second (0.5.104).
  useEffect(() => { if (failure) startingPilot.current = false; }, [failure]);
  /*
   * The revision this page last saw reviewed (issue 3217). Any change to the draft, the author's or
   * Arke's, drops the review, and Create went back to Review with nothing saying why: retitling a
   * reviewed film read as Create vanishing. A later revision with no review is a changed one. Kept
   * with its setup's id, because a route to another setup reuses this page's state.
   */
  const [reviewed, setReviewed] = useConversationState<{ setupId: string; revision: number } | null>("reviewedRevision", null);
  useEffect(() => { if (setup?.review && setupId) setReviewed({ setupId, revision: setup.draft.revision }); }, [setup?.review?.id, setup?.draft.revision, setupId]);
  const changedSinceReview = setup?.status === "draft" && !setup.review && reviewed?.setupId === setupId && setup.draft.revision > reviewed.revision;

  useEffect(() => {
    if (state?.app.health.harness.status === "healthy") listHarnessModels();
  }, [state?.app.health.harness.status, state?.app.harnessInfo?.generation]);

  function command(action: ProductionSetupCommand["action"]) {
    if (!worldId || !setupId) return;
    const requestId = ulid();
    pendingRef.current = { requestId, operation: action.operation };
    setPendingRequest(pendingRef.current);
    presentation?.owner.trackSetupRequest(presentation.key, requestId, action.operation, action.operation === "send" ? action.text : undefined);
    setFailure(null);
    if (!send({ kind: "production-setup", worldId, setupId, requestId, action })) {
      presentation?.owner.deliverSetupResult({ requestId, detail: "The studio is disconnected. Reconnect to continue this setup." });
      setPendingRequest(null);
      pendingRef.current = null;
      setFailure("The studio is disconnected. Reconnect to continue this setup.");
    }
  }
  useEffect(() => subscribeProductionSetupResults(result => {
    if (result.worldId !== worldId || result.setupId !== setupId) return;
    if (presentation) presentation.owner.deliverSetupResult(result);
    else if (result.requestId === pendingRef.current?.requestId) {
      if (!result.detail && pendingRef.current.operation === "send") setMessage("");
      pendingRef.current = null;
      setPendingRequest(null);
    }
    setFailure(result.detail ?? null);
    if (onSetupPage && result.state?.status === "discarded") navigate(`/w/${worldId}/productions`);
    if (result.state?.status === "created" && result.state.productionId) askForPilot(result.state);
    if (onSetupPage && result.state?.status === "created" && result.state.productionId) navigate(createdPath(worldId!, result.state), { replace: true });
  }), [worldId, setupId, navigate, onSetupPage, presentation?.owner]);
  useEffect(() => {
    if (!world || !worldId || !setupId || connection !== "open") return;
    const key = `${worldId}/${setupId}`;
    if (opened.current === key) return;
    opened.current = key;
    const exists = world.conversations.some(conversation => conversation.id === setupId);
    command(exists ? { operation: "resume" } : { operation: "start", ...(seed ? { seed } : {}) });
  }, [world, worldId, setupId, connection]);
  useEffect(() => {
    if (connection !== "open") {
      opened.current = null;
      pendingRef.current = null;
      setPendingRequest(null); presentation?.owner.holdOpening(presentation.key, false);
    }
  }, [connection]);
  useEffect(() => {
    if (onSetupPage && setup?.status === "created" && setup.productionId) navigate(createdPath(worldId!, setup), { replace: true });
  }, [setup?.status, setup?.productionId, worldId, navigate, onSetupPage]);
  useEffect(() => { if (connection === "open" && setup?.status === "created") askForPilot(setup); }, [connection, setup?.status]);
  useEffect(() => () => { if (worldId) openWorldChat(worldId, null); }, [worldId, setupId]);
  /*
   * Plan with Arke is the request (SPEC-057 R-3): a setup the door seeded with a story opens with
   * that story asked for, rather than an empty conversation waiting to be told what it already
   * knows. Once per page, and only into a draft no turn has touched.
   *
   * Read from the saved draft, not the door's router state (codex on PR 1866): a start recorded
   * just before the app closed reopens from In development with no state, and is still owed its
   * ask. Only a seed makes a first revision an audio drama with a source, so the draft says it.
   */
  const seededAsk = useRef<string | null>(null);
  const untouched = setup?.status === "draft" && setup.draft.revision === 1 && (setup.draft.kind === AUDIO_DRAMA_KIND || setup.draft.kind === GRAPHIC_NOVEL_KIND) ? setup.draft.source : undefined;
  const seededStory = untouched ? adaptableStories(world?.productions ?? []).find(story => story.id === untouched.productionId) : undefined;
  useEffect(() => {
    if (!seededStory || !setupId || seededAsk.current === setupId || pending || running || unavailable) return;
    if (!setup || setup.status !== "draft" || setup.draft.revision !== 1 || (workspace?.messages.length ?? 0) > 0) return;
    seededAsk.current = setupId;
    command({ operation: "send", text: `${setup.draft.kind === GRAPHIC_NOVEL_KIND ? "A graphic novel" : "An audio drama"} of ${seededStory.title}.`, ...(modelId ? { modelId } : {}) });
  }, [seededStory?.id, setupId, setup?.status, setup?.draft.revision, workspace?.messages.length, pending, running, unavailable]);
  if (!setupId) return <p role="alert">This production setup address is invalid.</p>;
  const draft = setup?.draft;
  const sourceStory = draft?.source && world?.productions.find(p => p.meta.id === draft.source!.productionId);
  const checkpointProps = draft && screenAdaptation(draft.kind, draft.source) ? {
    chapterLabel: (id: string) => {
      const chapter = sourceStory?.chapters.find(c => c.id === id);
      return sourceStory && chapter ? chapterCalled(sourceStory.chapters, chapter) : id;
    },
    draft, disabled: !!pending || running || !!locked,
    decide: (step: ScreenAdaptationStep, decision: "accept" | "change" | "reopen") => {
      command({ operation: "adaptation-step", expectedRevision: draft.revision, step, decision });
      if (decision === "change" || decision === "reopen") {
        setTab("conversation"); setOutlineOpen(false);
        setMessage(value => value || "Change " + checkpointName(step, draft.kind === "film") + ": ");
        requestAnimationFrame(() => document.querySelector<HTMLElement>('#setup-conversation [contenteditable="true"]')?.focus());
      }
    },
  } : null;
  const audioDrama = draft?.kind === AUDIO_DRAMA_KIND;
  const graphicNovel = draft?.kind === GRAPHIC_NOVEL_KIND;
  // A Story kind made in setup has no frame, rate or screen outline (SPEC-057 R-82, SPEC-064 R-1).
  const storyKind = audioDrama || graphicNovel;
  const problems = draft ? productionSetupProblems(draft, world?.sheets ?? [], world?.productions ?? []) : [];
  // Arke's plan is in, its last word said, and nothing is being made: the choices stand under it.
  const planProposed = (audioDrama ? !!draft?.audioDrama?.pilot : graphicNovel && (draft?.graphicNovel?.chapters.length ?? 0) > 0 && !draft?.comicAsk)
    && !running && !locked && workspace?.messages.at(-1)?.role === "studio";
  const startPilot = () => {
    if (!draft || !setup) return;
    if (setup.review) { draftPilot.current = setupId ?? null; command({ operation: "create", expectedRevision: draft.revision, reviewId: setup.review.id }); return; }
    draftPilot.current = setupId ?? null;
    startingPilot.current = true;
    command({ operation: "review", expectedRevision: draft.revision });
  };
  const stories = adaptableStories(world?.productions ?? []);
  const update = (fields: NonNullable<Extract<ProductionSetupCommand["action"], { operation: "update" }>["update"]["fields"]>) => {
    if (draft) command({ operation: "update", update: { expectedRevision: draft.revision, fields } });
  };
  return (
    <div className="fy-production-setup" data-screen="production-setup">
      {phone && <SceneBackRow context={`${world?.meta.name ?? "World"} · New production`} title={`${draft?.title || "New production"} · setup`} onBack={() => navigate(`/w/${worldId}/productions`)}><Button onClick={() => navigate(`/w/${worldId}/productions`)}>Save for later</Button></SceneBackRow>}
      <header className="fy-production-setup__head">
        <div><div className="fy-eyebrow-sm">{world?.meta.name} · New production</div><h1>What are we making?</h1></div>
        <Button variant="ghost" onClick={() => navigate(`/w/${worldId}/productions`)}>Save for later</Button>
      </header>
      <div className="fy-production-setup__tabs" role="tablist" aria-label="Production setup panels" onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? "conversation" : event.key === "End" ? "outline" : tab === "conversation" ? "outline" : "conversation";
        setTab(next);
        document.getElementById(`setup-${next}-tab`)?.focus();
      }}>
        <button role="tab" id="setup-conversation-tab" tabIndex={tab === "conversation" ? 0 : -1} aria-selected={tab === "conversation"} aria-controls="setup-conversation"
          onClick={() => setTab("conversation")}>Conversation</button>
        <button role="tab" id="setup-outline-tab" tabIndex={tab === "outline" ? 0 : -1} aria-selected={tab === "outline"} aria-controls="setup-outline"
          onClick={() => setTab("outline")}>Production so far</button>
      </div>
      {failure && <p className="fy-production-setup__notice" role="alert">{failure}</p>}
      <div className="fy-production-setup__panels" data-active={tab}>
        <section id="setup-conversation" className="fy-production-setup__conversation" aria-label="Conversation with Arke"><ConversationPanelContent>
          {/* Read from its end as a thread is (issue 1883): the new reply was below the fold. */}
          <div className="fy-production-setup__log" ref={setLog}>
            <ConversationTranscript workspace={workspace} autoRead={readReplies.autoRead} running={running} progress={progress}
              failure={workspace?.lastFailure ?? null} canRetry={!locked && !running}
              onStop={() => command({ operation: "cancel" })}
              onRetry={turnId => command({ operation: "retry", turnId })}
              // An original book has nothing to read, so the page asks (turn 272): no turn is spent to say it.
              empty={graphicNovel && !draft?.source ? <div className="fy-production-setup__welcome"><h2>What happens in it?</h2><p>A line is enough.</p></div> : <div className="fy-production-setup__welcome"><h2>Start with a possibility.</h2>
                <p>A scene you can see. A character with something to lose. A season you have already mapped out.</p>
                <p>We’ll shape it here, with {world?.meta.name ?? "your world"} around us.</p></div>} />
            {checkpointProps && <AdaptationProposal {...checkpointProps} unavailable={!!unavailable} ask={name => command({ operation: "send",
              text: "Propose " + name + " for this adaptation.", ...(modelId ? { modelId } : {}) })} />}
            {/* The narrator question, answered by example (230c, R-6): the same moment both ways, side by side. */}
            {audioDrama && draft?.narratorSamples && !draft.audioDrama?.narrator && !locked && (
              <NarratorSamples samples={draft.narratorSamples} disabled={!!pending || running || !!unavailable}
                onChoose={text => command({ operation: "send", text, ...(modelId ? { modelId } : {}) })} />
            )}
            {/* A graphic novel's three questions, answered by example (249b): cards for the one Arke is asking. */}
            {graphicNovel && draft?.comicAsk && !locked && !running && (
              <ComicAskCards ask={draft.comicAsk} disabled={!!pending || running || !!unavailable} pilotTitle={draft.graphicNovel?.chapters[0]?.title} mode={draft.graphicNovel?.mode}
                onChoose={text => command({ operation: "send", text, ...(modelId ? { modelId } : {}) })} />
            )}
            {/* Under Arke's plan, the two ways on (230c, issue 1883): start the pilot, or change the plan first. */}
            {planProposed && (
              <div className="fy-production-setup__choices" role="group" aria-label="The plan">
                <Button size="sm" variant="primary" disabled={!!pending || problems.length > 0} onClick={startPilot}>
                  {graphicNovel && !draft?.graphicNovel?.pilot ? "Create" : "Start the pilot"}
                </Button>
                {/* A graphic novel's plan is changed by saying so (249b): the composer, ready for it. */}
                <Button size="sm" onClick={() => {
                  if (graphicNovel) { setMessage(value => value || "Change the plan: "); return; }
                  setTab("outline"); setOutlineOpen(true); setPlanEdit(n => n + 1);
                }}>Change the plan</Button>
              </div>
            )}
          </div>
          <HeldBar className="fy-production-setup__composer">
            {phone && <button type="button" className="fy-thread-peek" aria-haspopup="dialog" onClick={() => setOutlineOpen(true)}><span><b>Production so far · {draft ? [draft.title,draft.kind,draft.aspect,draft.logline,...draft.scenes.map(scene=>scene.title)].filter(Boolean).length : 0} settled</b><span>{draft ? formatLine(draft) : "Opening your draft…"}</span></span><ChevronUp size={18}/></button>}
            {harnessModelsNeedAWord(state) && <HarnessModelStatus state={state} />}
            <Composer value={pending === "send" ? "" : message} onChange={setMessage} placeholder="Tell Arke what you have in mind…"
              // A setup is not yet a production, so there is nowhere to remember a model: the chip
              // picks for this conversation, and letting go of it is the configured writing model.
              modelControl={<ModelChip state={state} value={modelId || inheritedModel} set={modelId !== ""}
                onPick={id => setModelId(id ?? "")} unsetLabel="Use the default" disabled={running} />}
              onSubmit={() => command({ operation: "send", text: message, ...(modelId ? { modelId } : {}),
                ...(turnAttachments.length > 0 ? { attachmentIds: turnAttachments.map(attachment => attachment.id) } : {}) })}
              attachments={turnAttachments.map(attachment => ({ id: attachment.id, file: attachmentChipLabel(attachment), kind: attachment.kind, promoted: attachment.promoted }))}
              onRemoveAttachment={id => { if (worldId) omitAttachment(worldId, setupId, id, (workspace?.attachments ?? []).map(attachment => attachment.id)); }}
              refusals={attachRefusals}
              {...(worldId && !locked ? {
                onAttach: () => { if (!running) worldChatAttachFiles(worldId, setupId); },
                onAttachFiles: (files: readonly File[]) => running
                  ? Promise.resolve(files.map(file => ({ name: file.name, reason: "Wait for the current turn to finish." })))
                  : attachHostFiles(worldChatAttachTarget(worldId, setupId), files),
              } : {})}
              agentLabel="Arke" busy={running} autoFocus={!phone}
              disabledReason={locked ? "Creation is being resolved." : !draft ? "Opening production setup…" : unavailable}
              onDictate={text => setMessage(value => value ? `${value} ${text}` : text)} readReplies={readReplies.composer} />
            {/* An audio drama's setup is the conversation and its plan (issue 1883, 230b): no caption under it. */}
            {!storyKind && <p className="fy-mono">Uses your configured writing model. No media generation starts here.</p>}
          </HeldBar>
        </ConversationPanelContent></section>
        <ResponsiveSheet sheet={phone} open={outlineOpen} onClose={() => setOutlineOpen(false)} title="Production so far" className="fy-setup-outline-sheet">
        <aside id="setup-outline" className="fy-production-setup__outline" aria-label="Production so far">
          <h2>Production so far</h2>
          {!draft || !setup ? <p>Opening your draft…</p> : <>
            <fieldset disabled={!!pending || running || locked} className="fy-production-setup__fields">
              <label>Working title<input key={`title-${draft.revision}`} defaultValue={draft.title} maxLength={160}
                placeholder="A working title is enough" onBlur={event => { if (event.target.value !== draft.title) update({ title: event.target.value }); }} /></label>
              <label>Format<select value={draft.kind} onChange={event => {
                const kind = event.target.value as ProductionSetupDraft["kind"];
                if (draft.adaptation && kind !== draft.kind && !window.confirm("Change format and reset its adaptation checkpoints?")) return;
                // An audio drama has no frame; leaving one drops its plan, which no screen reads.
                update(kind === AUDIO_DRAMA_KIND || kind === GRAPHIC_NOVEL_KIND ? { kind, ...(audioDrama && kind !== AUDIO_DRAMA_KIND ? { audioDrama: null } : {}) }
                  : { kind, aspect: kind === "microdrama" ? "9:16" : "16:9", ...(audioDrama ? { audioDrama: null } : {}) });
              }}>
                {Object.entries(FORMAT_LABEL).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
              </select></label>
              {/* A story for the ear is delivered in no frame and at no rate (SPEC-057 R-82). */}
              {!storyKind && <div className="fy-production-setup__delivery">
                <label>Aspect<input key={`aspect-${draft.revision}`} defaultValue={draft.aspect} maxLength={40}
                  onBlur={event => { if (event.target.value !== draft.aspect) update({ aspect: event.target.value }); }} /></label>
                <label>Frame rate<select value={draft.frameRate} onChange={event => update({ frameRate: Number(event.target.value) as 24 | 25 | 30 })}>
                  {[24, 25, 30].map(rate => <option key={rate} value={rate}>{rate} fps</option>)}
                </select></label>
              </div>}
              {/* Adapt from (design turn 205, SPEC-052 R-1): a story of this world the production is
                  made from. Offered for a micro drama or a film while the world has a story with
                  chapters, and kept in view while a source is set, so it can always be cleared. */}
              {((ADAPTATION_KINDS.includes(draft.kind) && stories.length > 0) || draft.source) && <label>Adapt from<select value={draft.source?.productionId ?? ""}
                onChange={event => {
                  if (draft.adaptation && draft.source && !window.confirm("Change the source story? Its adaptation plan and outline will be cleared. The delivery target is kept.")) return;
                  update({ source: event.target.value ? { productionId: event.target.value } : null });
                }}>
                <option value="">Nothing — start from an idea</option>
                {stories.map(story => <option key={story.id} value={story.id}>{story.title} · {story.kind} · {story.chapters} chapter{story.chapters === 1 ? "" : "s"} · {story.words.toLocaleString("en-GB")} words</option>)}
                {draft.source && !stories.some(story => story.id === draft.source!.productionId) && <option value={draft.source.productionId}>{draft.source.productionId} · no longer here</option>}
              </select></label>}
            </fieldset>
            {/* Where it will be watched, and the numbers that follow (design turn 205, SPEC-052 R-6). */}
            {draft.kind === "microdrama" && <ProductionTargetCard draft={draft} update={update} disabled={!!pending || running || locked} />}
            {draft.kind === "film" && draft.source && <FilmTargetCard draft={draft} update={update} disabled={!!pending || running || locked} />}
            {checkpointProps && <AdaptationSteps {...checkpointProps} />}
            {audioDrama && draft.audioDrama && <AudioDramaPlanCard plan={draft.audioDrama} disabled={!!pending || running || locked} editRequest={planEdit}
              onChange={plan => update({ audioDrama: plan })} />}
            {graphicNovel && draft.graphicNovel && (() => {
              const story = world?.productions.find(production => production.meta.id === draft.source?.productionId);
              return <ComicPlanCard plan={draft.graphicNovel} sourceTitle={story?.meta.title}
                sourceWords={from => story?.chapters.find(chapter => chapter.order === from && chapter.retired !== true)?.words} />;
            })()}
            {/* The production's own models (design turn 153), written with the production. Each
                row follows Settings until chosen here — Settings, not the world: the world's
                choice was for making the world. */}
            {/* Not for an audio drama (issue 1883): its rows are a picture's and a film's, and a
                drama's voices are chosen by role in Cast. */}
            {graphicNovel && <ComicModelChoice state={state} choices={draft.models} disabled={!!pending || running || locked}
              onChange={modelId => update({ models: withModelChoice(draft.models, "image", modelId) ?? {} })} />}
            {!audioDrama && !graphicNovel && <ModelsCard
              state={state}
              capabilities={PRODUCTION_MODEL_CAPABILITIES}
              choices={draft.models}
              scopeWord="this production"
              disabled={!!pending || running || locked}
              onChange={(capability, modelId) => update({ models: withModelChoice(draft.models, capability, modelId) ?? {} })}
            />}
            {draft.logline && <p>{draft.logline}</p>}
            <ProductionSetupOutline draft={draft} sheetName={id => world?.sheets.find(sheet => sheet.id === id)?.name ?? id} />
            {problems.length > 0 && <div className="fy-production-setup__problems" role="status"><h3>Still to resolve</h3><ul>{problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul>
              {/* An audio drama keeps its plan and nothing of a screen's outline (SPEC-057 R-7). */}
              {storyKind && (draft.scenes.length > 0 || draft.episodes.length > 0 || draft.arcs.length > 0 || draft.series) && <Button disabled={!!pending || locked || running}
                onClick={() => command({ operation: "update", update: { expectedRevision: draft.revision,
                  removeEpisodes: draft.episodes.map(episode => episode.key), removeScenes: draft.scenes.map(scene => scene.key),
                  fields: { arcs: [], series: null, defaults: null } } })}>
                Keep the plan only
              </Button>}
              {draft.kind !== "microdrama" && !storyKind && (draft.episodes.length > 0 || draft.arcs.length > 0 || draft.series) && <Button disabled={!!pending || locked || running}
                onClick={() => command({ operation: "update", update: { expectedRevision: draft.revision,
                  removeEpisodes: draft.episodes.map(episode => episode.key), fields: { arcs: [], series: null, defaults: null } } })}>
                Keep scenes without episodes
              </Button>}
            </div>}
            {setup.review ? (audioDrama ? <AudioDramaReview setup={setup} sourceTitle={stories.find(story => story.id === draft.source?.productionId)?.title} />
              : graphicNovel ? <GraphicNovelReview setup={setup} sourceTitle={stories.find(story => story.id === draft.source?.productionId)?.title} />
              : <SetupReview setup={setup} />)
              // What it said is no longer what Create would write, so only its state stays; Review production stands where Create was.
              : changedSinceReview && <section className="fy-production-setup__review" aria-label="Review production"><h3>Changed since review</h3></section>}
            {setup.problem && <p role="status">{setup.problem}</p>}
            {locked ? <p role="status">Resolving creation… This draft is saved. Reopen the world if recovery is needed.</p> :
              <div className="fy-production-setup__actions">
                <Button disabled={!!pending || running || (!setup.review && problems.length > 0)} onClick={() => {
                  setTab("outline");
                  if (setup.review) { draftPilot.current = setupId ?? null; command({ operation: "create", expectedRevision: draft.revision, reviewId: setup.review.id }); }
                  else command({ operation: "review", expectedRevision: draft.revision });
                }}>{setup.review ? "Create production" : "Review production"}</Button>
                <Button variant="ghost" disabled={!!pending || running} onClick={() => command({ operation: "discard" })}>Discard setup</Button>
              </div>}
          </>}
        </aside>
        </ResponsiveSheet>
      </div>
    </div>
  );
}


/**
 * The two samples Arke wrote for the narrator question (230c, issue 1882), as cards to choose
 * between. A card is the answer: pressing it says so in the conversation, in the author's words.
 */
function NarratorSamples({ samples, disabled, onChoose }: { samples: NarratorSamplesValue; disabled: boolean; onChoose: (text: string) => void }) {
  const cards = [
    { key: "narrated", title: "A narrator where needed", lines: samples.narrated, answer: "A narrator, only where the ear needs one." },
    { key: "in-the-room", title: "In the room", lines: samples.inTheRoom, answer: "In the room: no narrator." },
  ] as const;
  return (
    <div className="fy-setup-samples" role="group" aria-label="Does a narrator guide the listener?">
      {cards.map(card => (
        <button key={card.key} type="button" className="fy-setup-sample" disabled={disabled} onClick={() => onChoose(card.answer)}>
          <span className="fy-setup-sample__head">{card.title}</span>
          {card.lines.map((line, i) => (
            <span key={i} className={line.cue ? "fy-setup-sample__line fy-setup-sample__line--cue" : "fy-setup-sample__line"}>
              <small>{line.speaker}</small><span>{line.words}</span>
            </span>
          ))}
        </button>
      ))}
    </div>
  );
}

/**
 * Where a created production opens: its home, or for an audio drama with a pilot the pilot's
 * script (issue 1883, R-9), which is what Start the pilot said it would do.
 */
function createdPath(worldId: string, state: ProductionSetupState): string {
  const home = `/w/${worldId}/p/${state.productionId}`;
  if (state.draft.kind === GRAPHIC_NOVEL_KIND) {
    const plan = state.draft.graphicNovel;
    const pilot = comicPilotChapter(plan);
    const chapter = pilot ? state.review?.plan.initialContent?.graphicNovel?.chapters[plan!.chapters.indexOf(pilot)]?.stem : undefined;
    return `${home}/story/pages${chapter ? `?chapter=${encodeURIComponent(chapter)}` : ""}`;
  }
  return state.draft.kind === AUDIO_DRAMA_KIND && state.draft.audioDrama?.pilot ? `${home}/script/1` : home;
}

/** What Create will write for an audio drama: its plan, and nothing of a book's or a screen's. */
function AudioDramaReview({ setup, sourceTitle }: { setup: ProductionSetupState; sourceTitle: string | undefined }) {
  const plan = setup.review!.plan;
  const drama = plan.initialContent?.audioDrama?.plan;
  return <section className="fy-production-setup__review" aria-label="Review production">
    <h3>Ready to create · {plan.production.title}</h3>
    <p>Story · audio drama{sourceTitle ? ` · adapts ${sourceTitle}` : ""}</p>
    {drama && <p>{drama.episodes} episodes · about {drama.minutes} minutes each · {drama.narrator ? NARRATOR_LABEL[drama.narrator].toLowerCase() : "narrator not decided"}</p>}
    {drama?.pilot && <p>Pilot: {[drama.pilot.title, pilotChapters(drama.pilot.chapters)].filter(Boolean).join(" · ")}</p>}
    {drama && drama.keptFromListener.length > 0 && <p>{drama.keptFromListener.length} kept from the listener</p>}
    <p>No voices, sounds or music will be generated.</p>
  </section>;
}

/** A count as the review says it, or nothing: "0 episodes" on a film described what it is not (issue 3091). */
const counted = (count: number, noun: string) => count === 0 ? null : `${count} ${noun}${count === 1 ? "" : "s"}`;

function SetupReview({ setup }: { setup: ProductionSetupState }) {
  const plan = setup.review!.plan;
  const content = plan.initialContent!;
  const blocks = content.scenes.reduce((n, scene) => n + (scene.record.script?.blocks.length ?? 0), 0);
  const counts = [counted(content.episodes.length, "episode"), counted(content.scenes.length, "scene"), counted(blocks, "script block")].filter(Boolean);
  const questions = setup.draft.openQuestions.length;
  const defaults = plan.initialSeason?.defaults;
  return <section className="fy-production-setup__review" aria-label="Review production">
    <h3>Ready to create · {plan.production.title}</h3>
    <p>{FORMAT_LABEL[setup.draft.kind]} · {plan.production.aspect} · {plan.production.frameRate} fps</p>
    {counts.length > 0 && <p>{counts.join(" · ")}</p>}
    {defaults && <p>Episodes: {defaults.episodeSecondsMin ?? "—"}–{defaults.episodeSecondsMax ?? "—"} seconds
      {defaults.hookWindowSec !== undefined && <> · hook within {defaults.hookWindowSec}s</>}
      {defaults.exportPreset && <> · {defaults.exportPreset}</>}</p>}
    {plan.series.operation !== "none" && <p>{plan.series.operation === "join" ? "Join" : "Create"} Series: {plan.series.record.title}
      {plan.series.record.engine && <> · {plan.series.record.engine}</>}</p>}
    <p>Includes the outline and developed text shown above.{questions > 0 && ` ${questions} open question${questions === 1 ? " stays" : "s stay"} in the conversation.`}</p>
    <p>No images, video, voice or renders will be generated.</p>
  </section>;
}
