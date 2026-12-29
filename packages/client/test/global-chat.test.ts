import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chatKey, chatSurfaceForPage, conversationProps, createdSetupCarriesOn, GlobalChatController, type ChatSurface } from "../src/lib/global-chat.js";
import { developLayoutFixture, CHAT_ID } from "./develop-layout-fixture.js";
import { parseHTML } from "linkedom";

const state = developLayoutFixture(), world = state.world!, root = `/w/${world.meta.worldId}`;
const production = chatSurfaceForPage(state, `${root}/p/saltlight/story`)!;
const cut = chatSurfaceForPage(state, `${root}/p/saltlight/cut`)!;
const worldChat = chatSurfaceForPage(state, root)!;

describe("Studio stages a request without sending or replacing an unreviewed contextual draft", () => {
  it("reuses an earlier scene thread and protects its draft even when last opened from history (#3851)", () => {
    const entry = { kind: "scene" as const, productionId: "saltlight", sceneId: "sc_04" };
    const page = { ...production, entry, key: chatKey(production.worldId, entry), conversationId: CHAT_ID,
      props: { ...conversationProps(production.worldId, entry), subject: { kind: "scene" as const, sceneId: entry.sceneId } } };
    const history = { ...page, key: chatKey(production.worldId, entry, CHAT_ID) };
    const memory = new Map<string, string>();
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); } };
    const earlier = new GlobalChatController(storage);
    earlier.open(history);
    earlier.setValue(history.key, "draft", "Keep the silence.");
    earlier.close();
    const owner = new GlobalChatController(storage);
    assert.equal(owner.stageSceneDraft(page, "Plan this exchange.", CHAT_ID), "replace-required");
    assert.equal(owner.value(history.key, "draft", ""), "Keep the silence.");
    assert.equal(owner.stageDraft(page, "Plan this exchange.", "Keep the silence."), "busy");
    owner.setValue(history.key, "draft", "");
    assert.equal(owner.stageSceneDraft(page, "Plan this exchange.", CHAT_ID), "ready");
    assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    assert.equal(owner.value(page.key, "draft", ""), "Plan this exchange.");
    assert.equal(owner.stageSceneDraft({ ...page, props: conversationProps(page.worldId, entry) }, "Wrong subject"), "busy");
    owner.startNew(page);
    owner.setValue(page.key, "languageModel", "chosen");
    assert.equal(owner.stageSceneDraft(page, "Keep this new conversation.", CHAT_ID), "ready");
    assert.equal(owner.getSnapshot().selected?.newThread, true);
    assert.equal(owner.value(page.key, "languageModel", ""), "chosen");
    assert.equal(owner.value(history.key, "draft", ""), "Plan this exchange.");
  });

  it("opens a new destination composer with only the editable request", () => {
    const owner = new GlobalChatController();
    assert.equal(owner.stageDraft(worldChat, "Reviewed request"), "ready");
    assert.equal(owner.getSnapshot().selected?.worldId, world.meta.worldId);
    assert.equal(owner.getSnapshot().selected?.newThread, true);
    assert.equal(owner.getSnapshot().selected?.conversationId, undefined);
    assert.equal(owner.value(worldChat.key, "draft", ""), "Reviewed request");
    assert.equal(owner.getSnapshot().open, true);
  });
  it("requires replacement consent for the exact existing thread draft and protects later typing", () => {
    const owner = new GlobalChatController(); owner.select(production); owner.reportConversation(production.key, CHAT_ID);
    owner.setValue(production.key, "draft", "Existing draft");
    assert.equal(owner.stageDraft(production, "New request"), "replace-required"); assert.equal(owner.getSnapshot().open, false);
    owner.setValue(production.key, "draft", "Later typing");
    assert.equal(owner.stageDraft(production, "New request", "Existing draft"), "replace-required");
    assert.equal(owner.value(production.key, "draft", ""), "Later typing");
    assert.equal(owner.stageDraft(production, "New request", "Later typing"), "ready");
    assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    assert.equal(owner.value(production.key, "draft", ""), "New request");
  });
  it("does not stage while capture, thread creation or a deferred switch owns the destination", () => {
    const owner = new GlobalChatController(); owner.select(production); owner.phase("listening");
    assert.equal(owner.stageDraft(worldChat, "Request"), "busy"); assert.equal(owner.value(worldChat.key, "draft", ""), "");
    owner.phase("idle"); owner.holdOpening(production.key, true);
    assert.equal(owner.stageDraft(worldChat, "Request"), "busy"); assert.equal(owner.value(worldChat.key, "draft", ""), "");
  });
});

describe("global Chat keeps presentation separate from conversation authority (224)", () => {
  it("returns to the list without restoring a remembered thread or deleting its draft", () => {
    const owner = new GlobalChatController(); owner.select(worldChat);
    owner.reportConversation(worldChat.key, CHAT_ID); owner.setValue(worldChat.key, "draft", "Keep the world draft");
    owner.select(production); owner.phase("transcribing");
    owner.select({ ...worldChat, showList: true });
    assert.equal(owner.getSnapshot().selected?.key, production.key);
    owner.phase("idle");
    assert.equal(owner.getSnapshot().selected?.conversationId, undefined);
    assert.equal(owner.getSnapshot().selected?.newThread, undefined);
    assert.equal(owner.getSnapshot().open, false);
    owner.select({ ...worldChat, conversationId: CHAT_ID });
    assert.equal(owner.value(worldChat.key, "draft", ""), "Keep the world draft");
  });
  it("resolves World, Builder, scene, shot, Stage, takes, Generate, Cut, Bench and setup contexts", () => {
    const scene = world.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    assert.equal(worldChat.entry.kind, "world"); assert.equal(production.entry.kind, "production");
    assert.equal(chatSurfaceForPage(state, `${root}/p/saltlight/scenes/${scene.id}`)?.entry.kind, "scene");
    const shot = "shots" in scene ? scene.shots[0]! : null;
    assert.ok(shot);
    for (const view of ["shot", "stage", "takes"]) assert.equal(chatSurfaceForPage(state, `${root}/p/saltlight/scenes/${scene.id}?shot=${shot.id}&view=${view}`)?.entry.kind, view);
    assert.equal(chatSurfaceForPage(state, `${root}/p/saltlight/generate`)?.entry.kind, "generate");
    const generated = chatSurfaceForPage(state, `${root}/p/saltlight/generate?shot=${shot.id}`)!;
    assert.deepEqual(generated.entry, { kind: "generate", productionId: "saltlight", sceneId: scene.id, shotId: shot.id });
    const take = world.productions[0]!.takes.find(candidate => candidate.coversShots.includes(shot.id))!;
    const desk = chatSurfaceForPage(state, `${root}/p/saltlight/generate?view=review&scene=${scene.id}&shot=${shot.id}&take=${take.id}`)!;
    assert.deepEqual(desk.entry, { kind: "takes", productionId: "saltlight", sceneId: scene.id, shotId: shot.id });
    assert.deepEqual(desk.props?.subject, { kind: "take", takeId: take.id });
    assert.equal(cut.entry.kind, "cut");
    assert.equal(chatSurfaceForPage(state, `${root}/artifacts/bench/session-one`)?.entry.kind, "bench");
    assert.equal(chatSurfaceForPage(state, `${root}/productions/setup/${CHAT_ID}`)?.kind, "setup");
    assert.equal(chatSurfaceForPage(state, "/worlds"), null);
    assert.equal(chatSurfaceForPage(state, "/w/another-world"), null);
    assert.equal(chatSurfaceForPage(state, "/w/%bad"), null);
    const historical = chatSurfaceForPage(state, `${root}/chat/${CHAT_ID}`)!;
    assert.equal(historical.title, "Builder Chat"); assert.equal(historical.entry.kind, "production");
  });
  it("keeps a draft a page set before its conversation was found (issue 1883)", () => {
    // Setup's conversation goes on as the new production's: it already holds values of its own.
    const owner = new GlobalChatController(); owner.open(cut); owner.reportConversation(cut.key, CHAT_ID);
    owner.setValue(cut.key, "languageModel", "a-model"); owner.setValue(cut.key, "draft", "");
    owner.setValue(production.key, "draft", "Plan episodes 2–6 of this audio drama.");
    owner.select(production); owner.reportConversation(production.key, CHAT_ID);
    assert.equal(owner.value(production.key, "draft", ""), "Plan episodes 2–6 of this audio drama.");
    assert.equal(owner.value(production.key, "languageModel", ""), "a-model");
  });

  it("navigation retains the subject and draft until an explicit switch", () => {
    const owner = new GlobalChatController(); owner.setCurrent(production); owner.open();
    owner.setValue(production.key, "draft", "Keep the bells quiet."); owner.reportConversation(production.key, CHAT_ID);
    owner.setCurrent(cut);
    assert.equal(owner.getSnapshot().selected?.entry.kind, "production");
    assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    owner.select(cut); owner.setValue(cut.key, "draft", "A slower ending.");
    owner.select(production);
    assert.equal(owner.value(production.key, "draft", ""), "Keep the bells quiet.");
    assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    assert.equal(owner.value(cut.key, "draft", ""), "A slower ending.");
  });
  it("two presentations of the same durable thread share its draft", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.reportConversation(production.key, CHAT_ID);
    owner.setValue(production.key, "draft", "A retained draft");
    const history = { ...production, key: chatKey(production.worldId, production.entry, CHAT_ID), conversationId: CHAT_ID };
    owner.open(history);
    assert.equal(owner.value(history.key, "draft", ""), "A retained draft");
  });
  it("history rehosts a retained production conversation at its current route", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.reportConversation(production.key, CHAT_ID);
    owner.setValue(production.key, "draft", "Keep the production draft"); owner.close();
    const history = chatSurfaceForPage(state, `${root}/chat/${CHAT_ID}/`)!;
    const { document } = parseHTML("<html><body><div id='host'></div></body></html>");
    const host = document.getElementById("host")! as unknown as HTMLElement;
    owner.history(history, false); owner.register(history, host);
    assert.equal(owner.getSnapshot().selected?.path, history.path);
    assert.equal(owner.getSnapshot().selected?.entry.kind, "production");
    assert.equal(owner.getSnapshot().open, false);
    assert.equal(owner.host(), host);
    assert.equal(owner.value(history.key, "draft", ""), "Keep the production draft");
  });
  it("contextual sheet conversations keep World Chat and its model rules after history and refresh", () => {
    const contextual = { ...state, world: { ...world, conversations: [{ ...world.conversations[0]!, id: CHAT_ID, entryContext: { kind: "sheet" as const, sheetKind: "character" as const, sheetId: "maren-kest" } }] } };
    const surface = chatSurfaceForPage(contextual, `${root}/chat/${CHAT_ID}`)!;
    assert.equal(surface.kind, "world"); assert.equal(surface.title, "World Chat"); assert.equal(surface.props, undefined);
    let saved = ""; const owner = new GlobalChatController({ getItem: () => saved, setItem: (_key, text) => { saved = text; } }); owner.history(surface);
    const restored = new GlobalChatController({ getItem: () => saved, setItem() {} });
    assert.equal(restored.getSnapshot().selected?.kind, "world"); assert.equal(restored.getSnapshot().selected?.scopeMissing, false);
  });
  it("closed workspace registration preserves a restored selected conversation", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.reportConversation(production.key, CHAT_ID); owner.close();
    owner.setCurrent(cut); owner.register(cut, {} as HTMLElement);
    assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID); assert.equal(owner.getSnapshot().selected?.key, production.key);
    owner.open(); assert.equal(owner.getSnapshot().selected?.key, cut.key, "opening from a page explicitly chooses its context");
  });
  it("deletion forgets all aliases and returns to a clean World conversation", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.reportConversation(production.key, CHAT_ID); owner.setValue(production.key, "draft", "Deleted words");
    const history = { ...production, key: chatKey(production.worldId, production.entry, CHAT_ID), conversationId: CHAT_ID };
    owner.open(history); owner.reconcileConversations(production.worldId, new Set([CHAT_ID])); owner.reconcileConversations(production.worldId, new Set());
    assert.equal(owner.getSnapshot().selected?.entry.kind, "world"); assert.equal(owner.getSnapshot().selected?.conversationId, undefined);
    assert.equal(owner.value(history.key, "draft", ""), ""); assert.equal(owner.value(production.key, "draft", ""), "");
  });
  it("the initial snapshot drops a deleted restored thread but permits a loaded workspace awaiting its summary", () => {
    let saved = ""; const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } };
    const original = new GlobalChatController(storage); original.open(production); original.reportConversation(production.key, CHAT_ID);
    const restored = new GlobalChatController(storage), arriving = new GlobalChatController(storage);
    restored.reconcileConversations(production.worldId, new Set());
    assert.equal(restored.getSnapshot().selected?.entry.kind, "world"); assert.equal(restored.getSnapshot().selected?.conversationId, undefined);
    arriving.reconcileConversations(production.worldId, new Set(), CHAT_ID);
    assert.equal(arriving.getSnapshot().selected?.conversationId, CHAT_ID);
  });
  it("a deleted direct route cannot recreate a missing conversation", () => {
    const missing = { ...state, world: { ...world, conversations: [] } };
    const surface = chatSurfaceForPage(missing, `${root}/chat/${CHAT_ID}`)!;
    assert.equal(surface.conversationId, undefined); assert.equal(surface.path, `${root}/chat`);
    const owner = new GlobalChatController(); owner.open({ ...production, path: `${root}/chat/${CHAT_ID}` });
    owner.reportConversation(production.key, CHAT_ID); owner.reconcileConversations(production.worldId, new Set());
    assert.equal(owner.getSnapshot().selected?.path, `${root}/chat`);
    owner.setCurrent(surface); owner.open(); assert.equal(owner.getSnapshot().selected?.conversationId, undefined);
  });
  it("an explicit new conversation leaves the old thread's draft recoverable", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.reportConversation(production.key, CHAT_ID);
    owner.setValue(production.key, "draft", "Keep this in the old conversation"); owner.startNew(production);
    assert.equal(owner.getSnapshot().selected?.conversationId, undefined); assert.equal(owner.getSnapshot().selected?.newThread, true);
    assert.equal(owner.value(production.key, "draft", ""), "");
    owner.open({ ...production, key: chatKey(production.worldId, production.entry, CHAT_ID), conversationId: CHAT_ID });
    assert.equal(owner.value(owner.getSnapshot().selected!.key, "draft", ""), "Keep this in the old conversation");
    owner.startNew(owner.getSnapshot().selected!);
    assert.equal(owner.getSnapshot().selected?.key, production.key, "a new thread opened from history has a restorable unbound key");
  });
  it("close and reopen keep the thread; opening from another page explicitly follows that page", () => {
    const owner = new GlobalChatController(); owner.setCurrent(worldChat); owner.open(); owner.reportConversation(worldChat.key, CHAT_ID);
    owner.close(); owner.open(); assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    owner.close(); owner.setCurrent(cut); owner.open(); assert.equal(owner.getSnapshot().selected?.entry.kind, "cut");
  });
  it("a chapter's Chat is the production's own thread, named for the chapter it is open beside (SPEC-056 R-42)", () => {
    const withChapter = structuredClone(state);
    const prod = withChapter.world!.productions.find(p => p.meta.id === "saltlight")!;
    prod.chapters = [{ id: "neap", file: "01-neap", order: 1, title: "Neap", status: "drafted", version: 1 }];
    for (const route of ["neap", "01-neap"]) {
      const surface = chatSurfaceForPage(withChapter, `${root}/p/saltlight/story/chapters/${route}`)!;
      assert.deepEqual(surface.entry, { kind: "production", productionId: "saltlight" });
      assert.equal(surface.key, production.key, "the same thread as the production's");
      assert.match(surface.label, / \/ Neap$/, "the Chat names the chapter");
    }
  });
  it("a workspace registration supplies the exact selection without rebinding an open chat", () => {
    const owner = new GlobalChatController(); owner.setCurrent(cut); owner.open(production);
    const selection: ChatSurface = { ...cut, props: { ...cut.props!, subject: { kind: "timeline-clip", clipId: "cl_one" as never } } };
    const stop = owner.register(selection, {} as HTMLElement);
    assert.equal(owner.forPage()?.props?.subject?.kind, "timeline-clip");
    assert.equal(owner.getSnapshot().selected?.key, production.key);
    owner.open(); assert.equal(owner.getSnapshot().selected?.props?.subject?.kind, "timeline-clip"); stop();
    assert.equal(owner.getSnapshot().selected?.props?.subject?.kind, "timeline-clip", "leaving the page freezes its selected context");
  });
  it("same-key page candidates cannot replace the retained subject through registration or refresh", () => {
    const owner = new GlobalChatController(); owner.setCurrent(production); owner.open(production);
    owner.setValue(production.key, "draft", "Keep these words");
    const chapter: ChatSurface = { ...production, path: production.path + "/chapter", props: { ...production.props!, subject: { kind: "timeline-clip", clipId: "cl_one" as never } } };
    owner.setCurrent(chapter); const host = {} as HTMLElement; owner.register(chapter, host); owner.refresh(chapter, host);
    assert.equal(owner.getSnapshot().selected?.props?.subject, production.props?.subject);
    assert.equal(owner.getSnapshot().selected?.path, production.path);
    assert.equal(owner.value(production.key, "draft", ""), "Keep these words");
    assert.equal(owner.forPage()?.props?.subject?.kind, "timeline-clip");
    owner.open(); assert.equal(owner.getSnapshot().selected?.props?.subject?.kind, "timeline-clip");
  });
  it("the same mounted page moving its own route carries its prompts along (SPEC-056 R-42)", () => {
    const owner = new GlobalChatController(); const host = {} as HTMLElement;
    owner.setCurrent(production); owner.register(production, host); owner.open(production);
    const audiobook: ChatSurface = { ...production, path: production.path + "?view=audiobook", props: { ...production.props!, placeholder: "Direct this chapter" } };
    owner.setCurrent(audiobook); owner.refresh(audiobook, host);
    assert.equal(owner.getSnapshot().selected?.path, audiobook.path, "the view it moved to");
    assert.equal(owner.getSnapshot().selected?.props?.placeholder, "Direct this chapter", "and that view's prompts");
    const other: ChatSurface = { ...audiobook, path: production.path + "/elsewhere", props: { ...audiobook.props!, placeholder: "Not mine" } };
    owner.refresh(other, {} as HTMLElement);
    assert.equal(owner.getSnapshot().selected?.path, audiobook.path, "another page's host does not move it");
  });
  it("retains a validated structured subject and its send prefix after reload", () => {
    let saved = ""; const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } };
    const prefix = "About clip one: " + "selected words ".repeat(50);
    const surface: ChatSurface = { ...cut, props: { ...cut.props!, subject: { kind: "timeline-clip", clipId: "cl_one" as never }, dock: { title: "Clip", subject: "Clip one", subjectPrefix: prefix, about: "clip one" } } };
    const first = new GlobalChatController(storage); first.open(surface); first.setValue(surface.key, "draft", "These exact words");
    const restored = new GlobalChatController(storage);
    assert.deepEqual(restored.getSnapshot().selected?.props?.subject, surface.props?.subject);
    assert.equal(restored.getSnapshot().selected?.props?.dock?.subjectPrefix, prefix);
    assert.equal(restored.value(surface.key, "draft", ""), "These exact words");
    restored.register(cut, {} as HTMLElement); restored.refresh(cut, {} as HTMLElement);
    assert.deepEqual(restored.getSnapshot().selected?.props?.subject, surface.props?.subject, "a generic page cannot overwrite the restored scope");
  });
  it("pending conversation creation holds a switch until the original opening act is delivered", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.holdOpening(production.key, true);
    owner.setValue(production.key, "opening", { text: "The submitted first line" }); owner.select(cut);
    assert.equal(owner.getSnapshot().selected?.key, production.key); assert.equal(owner.getSnapshot().switching, true);
    owner.phase("idle"); assert.equal(owner.getSnapshot().selected?.key, production.key);
    owner.holdOpening(production.key, false); assert.equal(owner.getSnapshot().selected?.key, cut.key);
    owner.select(production); assert.deepEqual(owner.value(production.key, "opening", null), { text: "The submitted first line" });
  });
  it("history restores each thread's structured scope and prefix in memory and after reload", () => {
    let saved = ""; const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } };
    const scoped: ChatSurface = { ...cut, props: { ...cut.props!, subject: { kind: "timeline-clip", clipId: "cl_one" as never }, dock: { title: "Clip", subject: "Clip", subjectPrefix: "About this clip:" } } };
    const owner = new GlobalChatController(storage); owner.open(scoped); owner.reportConversation(cut.key, CHAT_ID); owner.setValue(cut.key, "draft", "Clip-specific words");
    owner.open(worldChat);
    const history = { ...cut, key: chatKey(cut.worldId, cut.entry, CHAT_ID), conversationId: CHAT_ID };
    owner.history(history); assert.deepEqual(owner.getSnapshot().selected?.props?.subject, scoped.props?.subject);
    assert.equal(owner.getSnapshot().selected?.props?.dock?.subjectPrefix, "About this clip:"); assert.equal(owner.value(history.key, "draft", ""), "Clip-specific words");
    owner.open(worldChat); const restored = new GlobalChatController(storage); restored.history(history);
    assert.deepEqual(restored.getSnapshot().selected?.props?.subject, scoped.props?.subject); assert.equal(restored.value(history.key, "draft", ""), "Clip-specific words");
  });
  it("setup replies remain correlated while a switch is pending and can clear the origin draft across worlds", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.setValue(production.key, "draft", "Sent setup words");
    owner.trackSetupRequest(production.key, "request", "send", "Sent setup words"); owner.select(cut);
    assert.equal(owner.getSnapshot().selected?.key, production.key);
    owner.deliverSetupResult({ requestId: "request" }); assert.equal(owner.value(production.key, "draft", ""), ""); assert.equal(owner.getSnapshot().selected?.key, cut.key);
    owner.open(production); owner.setValue(production.key, "draft", "Another setup line"); owner.trackSetupRequest(production.key, "other", "send", "Another setup line");
    owner.select({ ...worldChat, worldId: "another-world", key: "another-world:world" }); owner.deliverSetupResult({ requestId: "other" });
    assert.equal(owner.value(production.key, "draft", ""), "");
  });
  it("creation binds its origin while another world owns the workspace, and failure frees held switches", () => {
    const owner = new GlobalChatController(); owner.startNew(production);
    owner.setValue(production.key, "draft", "The first line"); owner.setValue(production.key, "opening", { text: "The first line", was: null });
    owner.holdOpening(production.key, true); owner.trackCreateRequest(production.key, "create-origin");
    const other = { ...worldChat, worldId: "another-world", key: "another-world:world" }; owner.select(other);
    owner.deliverCreateResult({ worldId: "another-world", requestId: "create-origin", conversationId: CHAT_ID });
    owner.deliverCreateResult({ worldId: production.worldId, requestId: "create-origin", conversationId: CHAT_ID });
    assert.equal(owner.getSnapshot().selected?.key, other.key);
    owner.open(production); assert.equal(owner.getSnapshot().selected?.conversationId, CHAT_ID);
    assert.deepEqual(owner.value(production.key, "opening", null), { text: "The first line", was: null });
    owner.setValue(production.key, "opening", null); owner.holdOpening(production.key, false);
    const history = { ...production, key: chatKey(production.worldId, production.entry, CHAT_ID), conversationId: CHAT_ID };
    owner.history(history); owner.holdOpening(production.key, true); owner.holdOpening(history.key, false); owner.select(cut);
    assert.equal(owner.getSnapshot().selected?.key, cut.key);
    owner.open(production); owner.select(cut); assert.equal(owner.getSnapshot().selected?.key, cut.key, "the original alias has no stranded hold");
    owner.startNew(production); owner.setValue(production.key, "draft", "Retry these words");
    owner.setValue(production.key, "opening", { text: "Retry these words", was: null }); owner.holdOpening(production.key, true);
    owner.trackCreateRequest(production.key, "lost-create"); owner.select(cut); owner.loseCreates();
    assert.equal(owner.getSnapshot().selected?.key, cut.key); assert.equal(owner.value(production.key, "draft", ""), "Retry these words");
    assert.equal(owner.value(production.key, "opening", "held"), null);
    owner.deliverCreateResult({ worldId: production.worldId, requestId: "lost-create", conversationId: CHAT_ID });
    owner.open(production); assert.equal(owner.getSnapshot().selected?.conversationId, undefined);
  });
  it("a lost transcription releases queued switching and cannot deliver a stale result after reconnect", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.setValue(production.key, "draft", "Typed words");
    owner.queueDictation(production.key, "lost", text => owner.setValue(production.key, "draft", text)); owner.select(cut); owner.loseDictations();
    assert.equal(owner.getSnapshot().selected?.key, cut.key); assert.equal(owner.getSnapshot().phase, "idle");
    owner.deliverDictation("lost", { text: "Late result" }); assert.equal(owner.value(production.key, "draft", ""), "Typed words");
    assert.match(owner.value(production.key, "dictationTrouble", ""), /connection ended/);
  });
  it("an unmounted setup cannot strand a switch after disconnect, and its late answer stays correlated", () => {
    const setup = chatSurfaceForPage(state, `${root}/productions/setup/${CHAT_ID}`)!, owner = new GlobalChatController();
    owner.open(setup); owner.setValue(setup.key, "draft", "Uncertain setup line");
    owner.trackSetupRequest(setup.key, "uncertain", "send", "Uncertain setup line");
    owner.select({ ...worldChat, worldId: "another-world", key: "another-world:world" }); owner.loseSetupRequests();
    assert.equal(owner.value(setup.key, "setupPendingRequest", "held"), null);
    assert.equal(owner.value(setup.key, "draft", ""), "Uncertain setup line");
    owner.open(setup); owner.select(worldChat); assert.equal(owner.getSnapshot().selected?.key, worldChat.key);
    owner.deliverSetupResult({ requestId: "uncertain" }); assert.equal(owner.value(setup.key, "draft", ""), "");
  });
  it("an uncertain create keeps its retry identity across refresh without replaying the act", () => {
    let saved = ""; const storage = { getItem: () => saved, setItem: (_key: string, text: string) => { saved = text; } };
    const owner = new GlobalChatController(storage); owner.startNew(production); owner.setValue(production.key, "draft", "Retry the first line");
    owner.trackCreateRequest(production.key, "same-create-request"); owner.loseCreates();
    const restored = new GlobalChatController(storage);
    assert.equal(restored.value(production.key, "createRequestId", null), "same-create-request");
    assert.equal(restored.value(production.key, "draft", ""), "Retry the first line"); assert.equal(restored.opening(), false);
  });
  it("an old saved draft with unknown scope waits for explicit page adoption", () => {
    const saved = JSON.stringify({ version: 1, open: true, selected: { ...cut, props: undefined }, drafts: { [cut.key]: "Words from before the upgrade" } });
    const owner = new GlobalChatController({ getItem: () => saved, setItem() {} });
    assert.equal(owner.getSnapshot().selected?.scopeMissing, true); assert.equal(owner.value(cut.key, "draft", ""), "Words from before the upgrade");
    owner.setCurrent(cut); owner.register(cut, {} as HTMLElement); owner.refresh(cut, {} as HTMLElement);
    assert.equal(owner.getSnapshot().selected?.scopeMissing, true);
    owner.open(); assert.equal(owner.getSnapshot().selected?.scopeMissing, undefined); assert.equal(owner.value(cut.key, "draft", ""), "Words from before the upgrade");
  });
  it("a same-key page with another subject has no home for the retained composer", () => {
    const owner = new GlobalChatController(); owner.open(production);
    const chapter: ChatSurface = { ...production, path: production.path + "/chapter", props: { ...production.props!, subject: { kind: "timeline-clip", clipId: "cl_one" as never } } };
    owner.register(chapter, {} as HTMLElement); assert.equal(owner.host(), null);
    owner.open(chapter); assert.ok(owner.host());
  });
  it("a hidden or disconnected registered host cannot release a viewport composer", () => {
    const { document } = parseHTML('<html><body><div hidden><div id="host"></div></div></body></html>');
    const host = document.getElementById("host") as unknown as HTMLElement, owner = new GlobalChatController();
    owner.open(production); owner.register(production, host); assert.equal(owner.host(), null);
    host.parentElement!.removeAttribute("hidden"); assert.equal(owner.host(), host);
    host.remove(); assert.equal(owner.host(), null);
  });
  for (const wrapper of ['<dialog>', '<div style="display:none">', '<div style="visibility:hidden">']) it(`an invisible ${wrapper} wrapper is not a composer home`, () => {
    const tag = wrapper.startsWith('<dialog') ? 'dialog' : 'div';
    const { document } = parseHTML(`<html><body>${wrapper}<div id="host"></div></${tag}></body></html>`);
    const host = document.getElementById("host") as unknown as HTMLElement, owner = new GlobalChatController();
    owner.open(production); owner.register(production, host); assert.equal(owner.host(), null);
    if (tag === 'dialog') host.parentElement!.setAttribute('open', ''); else host.parentElement!.removeAttribute('style');
    assert.equal(owner.host(), host);
  });
  for (const kind of ["files", "note"] as const) it(`a failed deferred ${kind} act answers its attachment callback and retains named feedback`, () => {
    const owner = new GlobalChatController(); owner.startNew(worldChat); let answer: readonly { name: string; reason: string }[] = [];
    owner.setValue(worldChat.key, "opening", { act: kind === "files" ? { kind, files: [{ name: "dropped.txt" }] } : { kind, text: "pasted words" }, wasOpen: null, onAttached: (refused: typeof answer) => { answer = refused; } });
    owner.holdOpening(worldChat.key, true); owner.trackCreateRequest(worldChat.key, "attachment-create");
    owner.deliverCreateResult({ requestId: "attachment-create", worldId: worldChat.worldId, detail: "Disconnected; attach again." });
    assert.equal(answer[0]?.name, kind === "files" ? "dropped.txt" : "pasted-note.txt");
    assert.equal(answer[0]?.reason, "Disconnected; attach again.");
    assert.deepEqual(owner.value(worldChat.key, "worldAttachmentTrouble", []), answer); assert.equal(owner.opening(), false);
  });
  it("finishes dictation into the original draft before switching and never sends", () => {
    const owner = new GlobalChatController(); owner.open(production); owner.setValue(production.key, "draft", "Typed words");
    owner.phase("listening"); owner.select(cut);
    assert.equal(owner.getSnapshot().selected?.key, production.key);
    assert.equal(owner.getSnapshot().switching, true); assert.equal(owner.getSnapshot().stopCapture, 1);
    owner.queueDictation(production.key, "dict-one", text => owner.setValue(production.key, "draft", owner.value(production.key, "draft", "") + " " + text));
    owner.deliverDictation("dict-one", { text: "dictated words" });
    assert.equal(owner.value(production.key, "draft", ""), "Typed words dictated words");
    assert.equal(owner.value(cut.key, "draft", ""), ""); assert.equal(owner.getSnapshot().selected?.key, cut.key);
    owner.deliverDictation("dict-one", { text: "duplicate" }); assert.equal(owner.value(production.key, "draft", ""), "Typed words dictated words");
  });
  it("a world switch cannot deliver transcription into the new world's draft", () => {
    const owner = new GlobalChatController(); owner.open(production);
    owner.queueDictation(production.key, "dict-old", text => owner.setValue(production.key, "draft", text));
    const other = { ...production, worldId: "different-world", key: chatKey("different-world", production.entry) };
    owner.setCurrent(other); owner.deliverDictation("dict-old", { text: "old-world words" }); owner.open();
    assert.equal(owner.value(other.key, "draft", ""), ""); assert.equal(owner.value(production.key, "draft", ""), "old-world words");
  });
  it("restores the selected thread and draft after refresh, with storage failure remaining usable", () => {
    let value = ""; const storage = { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
    const owner = new GlobalChatController(storage); owner.open(production); owner.reportConversation(production.key, CHAT_ID); owner.setValue(production.key, "draft", "Reload me");
    owner.setValue(production.key, "languageModel", "openai/gpt-5.4"); owner.setValue(production.key, "variants", { "openai/gpt-5.4": "high" });
    owner.setValue(production.key, "pendingRemember", "openai/gpt-5.4");
    const restored = new GlobalChatController(storage);
    assert.equal(restored.getSnapshot().open, true); assert.equal(restored.getSnapshot().selected?.conversationId, CHAT_ID);
    assert.equal(restored.value(production.key, "draft", ""), "Reload me");
    assert.equal(restored.value(production.key, "languageModel", ""), "openai/gpt-5.4");
    assert.equal(restored.value(production.key, "pendingRemember", ""), "openai/gpt-5.4");
    assert.deepEqual(restored.value(production.key, "variants", {}), { "openai/gpt-5.4": "high" });
    const broken = new GlobalChatController({ getItem: () => "invalid", setItem: () => { throw Error("quota"); } });
    broken.open(production); broken.setValue(production.key, "draft", "Still editable"); assert.equal(broken.value(production.key, "draft", ""), "Still editable");
  });
  it("restores a line still out as out, to be asked after, never as a draft to send again (codex on PR 3443)", () => {
    let value = ""; const storage = { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
    const owner = new GlobalChatController(storage); owner.open(production); owner.reportConversation(production.key, CHAT_ID);
    owner.setValue(production.key, "draft", "Tighten the opening");
    owner.setValue(production.key, "lineInFlight", { requestId: "req-out", draft: "Tighten the opening", conversationId: CHAT_ID, rejoins: 3 });
    owner.setValue(production.key, "notSent", "a reply is running");
    const restored = new GlobalChatController(storage);
    assert.equal(restored.value(production.key, "draft", ""), "Tighten the opening");
    assert.deepEqual(restored.value(production.key, "lineInFlight", null),
      { requestId: "req-out", draft: "Tighten the opening", conversationId: CHAT_ID, rejoins: -1 },
      "its rejoin count is forgotten, so the reloaded window asks where it stands");
    assert.equal(restored.value(production.key, "notSent", null), "a reply is running");
    // A line whose record cannot be trusted is not restored as out: it would hold the box for good.
    const saved = JSON.parse(value);
    for (const fields of Object.values(saved.choices) as Record<string, unknown>[]) fields.line = { requestId: "req-out", draft: 7, conversationId: "not-a-thread" };
    value = JSON.stringify(saved);
    assert.equal(new GlobalChatController(storage).value(production.key, "lineInFlight", null), null);
  });
});

describe("a created setup carries on as its production's Builder Chat (issue 1888)", () => {
  const setup = chatSurfaceForPage(state, `${root}/productions/setup/${CHAT_ID}`)!;
  const row = (setupStatus: string, productionId = "saltlight") => [{ id: CHAT_ID, setupStatus, entryContext: { kind: "production" as const, productionId } }];
  it("moves the selection to the production page, keeping the conversation", () => {
    const carried = createdSetupCarriesOn(setup, production, row("created"));
    assert.equal(carried?.key, production.key);
    assert.equal(carried?.conversationId, CHAT_ID);
  });
  it("stays put while setup is still a draft, on another production, or with another selection", () => {
    assert.equal(createdSetupCarriesOn(setup, production, row("draft")), null);
    assert.equal(createdSetupCarriesOn(setup, production, row("created", "elsewhere")), null);
    assert.equal(createdSetupCarriesOn(worldChat, production, row("created")), null);
  });
});
