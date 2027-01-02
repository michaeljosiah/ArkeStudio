import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { chatKey, chatSubjectKey, chatTitle, chatSurfaceForPage, conversationProps, createdSetupCarriesOn, createGlobalChatController, type GlobalChatController, type ChatSurface } from "../lib/global-chat.js";
import { isSettingsPath, settingsReturnPath } from "../lib/settings-return.js";
import { useConnection, useDictation, useStore, useStoreSelector, useWorld } from "../lib/store.js";
import { FOLD_QUERY, useMediaQuery, usePhone } from "../lib/media-query.js";
import { useKeyboardInset } from "../lib/keyboard-inset.js";
import { ProductionConversationBody, type ProductionConversationProps } from "./conversation.js";
import { byPendingConsequence, HistoryRail, RowMenuPanel, WorldChatView } from "../screens/world-chat.js";
import { Loading } from "./loading.js";
import { useClientRender } from "./production-studio-context.js";
import { ConversationPresentationContext, GlobalChatContext, useGlobalChat } from "./global-chat-context.js";
import { PageSheet } from "./page-sheet.js";
import { ChevronDown, More, X } from "./icons.js";
import { Badge } from "./ui.js";
import { ProductionStudioCanvas } from "./production-studio-canvas.js";
import { RouteErrorBoundary } from "./route-error-boundary.js";
import { setWorldChatInitiative, subscribeProductionSetupResults, subscribeWorldChatCreateResults } from "../lib/store.js";
import { StudioAssistantProvider } from "./studio-assistant.js";

// Share the setup route's chunk without loading it for every chat.
const ProductionSetupView = lazy(() => import("../screens/production-setup.js").then(m => ({ default: m.ProductionSetupView })));

function afterPaint(action: () => void): () => void {
  if (typeof requestAnimationFrame === "function" && typeof cancelAnimationFrame === "function") {
    const id = requestAnimationFrame(action); return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(action, 0); return () => clearTimeout(id);
}

/** A page supplies exact context/selection, but never owns a second conversation. */
export function GlobalConversationEntry({ props, world }: { props: ProductionConversationProps; world: { worldId: string; name: string } }) {
  const owner = useGlobalChat()!, host = useRef<HTMLDivElement>(null), location = useLocation();
  const { state } = useStore();
  const entry = props.entry ?? { kind: "production" as const, productionId: props.productionId ?? "" };
  const key = chatKey(world.worldId, entry);
  const surface: ChatSurface = { key, worldId: world.worldId, worldName: world.name, entry,
    title: chatTitle(entry),
    label: chatSurfaceForPage(state, location.pathname + location.search)?.label ?? world.name, kind: "production", props,
    path: location.pathname + location.search };
  const latest = useRef(surface); latest.current = surface;
  useLayoutEffect(() => host.current ? owner.register(latest.current, host.current) : undefined, [owner, key]);
  useLayoutEffect(() => {
    if (!props.dock) owner.select(latest.current);
  }, [owner, key, location.pathname, props.dock]);
  useLayoutEffect(() => { if (host.current) owner.refresh(latest.current, host.current); });
  // An ask opens Chat unless it is a quiet one, whose answer comes back on the page (SPEC-056 R-24).
  // A quiet ask still needs this page's conversation to be the one mounted to send it, so it is
  // selected without opening (codex on PR 1804); refused, it opens Chat, where it can be tried again.
  useLayoutEffect(() => {
    const ask = props.dock?.ask;
    if (props.openWith || ask && !ask.sent && ask.quiet !== true) owner.open(latest.current);
    else if (ask && !ask.sent && ask.quiet === true) owner.select(latest.current);
  }, [owner, props.openWith, props.dock?.ask?.press]);
  useLayoutEffect(() => {
    if (props.dock?.ask?.quiet === true && props.dock.ask.declined === true) owner.open(latest.current);
  }, [owner, props.dock?.ask?.declined, props.dock?.ask?.press]);
  return <div className="fy-global-chat-slot">{props.dock && <ChatExpand owner={owner} surface={surface} />}<ChatPageCanvas owner={owner} surface={surface} props={props} /><div ref={host} /></div>;
}

function ChatExpand({ owner, surface }: { owner: GlobalChatController; surface: ChatSurface }) {
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot);
  return snapshot.selected?.key === surface.key ? null : <button type="button" className="fy-global-chat-expand" onClick={() => owner.open(surface)}>Open {surface.title}</button>;
}

function ChatPageCanvas({ owner, surface, props }: { owner: GlobalChatController; surface: ChatSurface; props: ProductionConversationProps }) {
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot), { state } = useStore(), navigate = useNavigate();
  if (snapshot.selected?.key === surface.key || props.dock || !state?.world) return null;
  const production = state.world.productions.find(p => p.meta.id === props.productionId);
  return <div className="fy-global-chat-page-canvas"><ProductionStudioCanvas world={state.world} production={production} focus={{ view: "production" }} actions={[]}
    onFocus={focus => { if (production && focus.sceneId) navigate(`/w/${surface.worldId}/p/${production.meta.id}/scenes/${focus.sceneId}`); }} /></div>;
}

export function GlobalWorldChatEntry({ worldId, conversationId }: { worldId: string; conversationId?: string }) {
  const owner = useGlobalChat()!, { state } = useStore(), location = useLocation(), navigate = useNavigate(), host = useRef<HTMLDivElement>(null);
  const phone = usePhone(), fold = useMediaQuery(FOLD_QUERY);
  const [historyOpen, setHistoryOpen] = useState(!fold);
  useEffect(() => { if (fold) setHistoryOpen(false); }, [fold, conversationId]);
  const [menu, setMenu] = useState<ComponentProps<typeof RowMenuPanel>["menu"] | null>(null);
  const surface = chatSurfaceForPage(state, location.pathname + location.search);
  useEffect(() => {
    if (conversationId && location.pathname === `/w/${worldId}/chat/${conversationId}` && state?.world?.meta.worldId === worldId && surface && !surface.conversationId)
      void navigate(`/w/${worldId}/chat`, { replace: true });
  }, [conversationId, location.pathname, state?.world?.meta.worldId, surface?.conversationId, worldId, navigate]);
  const latest = useRef(surface); latest.current = surface;
  useLayoutEffect(() => host.current && latest.current ? owner.register(latest.current, host.current) : undefined, [owner, worldId, conversationId, surface?.key]);
  // Coming to a chat page is the author going to it (issue 1888, 2460). Registering only selects when
  // nothing is selected, and the last conversation is remembered across sessions, so Plan with Arke
  // and the World Chat tab landed on a page whose body stayed parked until "Open …" was pressed.
  useLayoutEffect(() => {
    const page = latest.current;
    if (page && owner.getSnapshot().selected?.key !== page.key) owner.select(page);
  }, [owner, conversationId, surface?.key]);
  // The side panel would take a world conversation off its own page and leave the page blank (issue 2488).
  // Only once it is this page's conversation: a selection held for dictation still needs that panel.
  // This one fact and no more: a production's conversation builds fresh props every render, and
  // refresh below publishes them, so listening to every change here never stopped re-rendering.
  const heldInPanel = () => { const held = owner.getSnapshot(); return held.open && held.selected?.key === latest.current?.key; };
  const held = useSyncExternalStore(owner.subscribe, heldInPanel, heldInPanel);
  useLayoutEffect(() => {
    if (latest.current?.kind === "world" && held) owner.close();
  }, [owner, held, surface?.key]);
  useLayoutEffect(() => { if (host.current && latest.current) owner.refresh(latest.current, host.current); });
  const rows = [...(state?.world?.conversations ?? [])].sort(byPendingConsequence), menuRow = rows.find(row => row.id === menu?.id);
  return <div className="fy-global-chat-slot fy-global-chat-slot--world">
    {surface?.kind === "production" ? <div className="fy-chat__wrap fy-chat__wrap--embedded" data-screen="production-chat">
      <div className="fy-gate">
        {fold && historyOpen && <button className="fy-chatnav__drawer-scrim" aria-label="Close history" onClick={() => setHistoryOpen(false)} />}
        {!phone && <HistoryRail worldId={worldId} live={rows.filter(row => row.status !== "archived")} archived={rows.filter(row => row.status === "archived")}
          currentId={conversationId} open={historyOpen} onToggle={() => setHistoryOpen(value => !value)}
          onNew={() => { const page = chatSurfaceForPage(state, `/w/${worldId}/chat`); if (page) owner.startNew(page); void navigate(`/w/${worldId}/chat`); }}
          menu={menu} onOpenMenu={setMenu} onCloseMenu={() => setMenu(null)} />}
        <div ref={host} className="fy-gate__main" />
      </div>
      {menuRow && menu && <RowMenuPanel worldId={worldId} row={menuRow} menu={menu} onOpenMenu={setMenu} onCloseMenu={() => setMenu(null)} />}
    </div> : <>{surface && <ChatExpand owner={owner} surface={surface} />}<div ref={host} /></>}
  </div>;
}

export function GlobalChatProvider({ children }: { children: ReactNode }) {
  const client = useClientRender();
  const [owner] = useState(createGlobalChatController);
  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot);
  // The fields it reads, not the whole store: this wraps every route, and re-rendered the parked
  // conversation on every event (issue 2783).
  const world = useWorld(), connection = useConnection(), location = useLocation(), navigate = useNavigate(), dictation = useDictation();
  const worldChatId = useStoreSelector((store) => store.state?.worldChat?.conversationId);
  const initiative = useStoreSelector((store) => store.state?.worldChat?.initiative);
  const phone = usePhone(), keyboard = useKeyboardInset();
  const [width, setWidth] = useState(400), [panelHost, setPanelHost] = useState<HTMLDivElement | null>(null), [history, setHistory] = useState(false);
  const [rowMenu, setRowMenu] = useState<ComponentProps<typeof RowMenuPanel>["menu"] | null>(null);
  const parked = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; width: number } | null>(null);
  const [bodyHost] = useState(() => { const host = client ? document.createElement("div") : null; if (host) host.className = "fy-global-chat-owner-body"; return host; });
  const path = isSettingsPath(location.pathname) ? settingsReturnPath() : location.pathname + location.search;
  owner.setCurrent(chatSurfaceForPage({ world }, path)); const current = owner.forPage();
  const selected = snapshot.selected;
  const chapterChat = selected?.props?.subject?.kind === "chapter" || selected?.props?.subject?.kind === "passage";
  useLayoutEffect(() => { if (world) owner.reconcileConversations(world.meta.worldId, new Set(world.conversations.map(row => row.id)), worldChatId); }, [owner, world?.meta.worldId, world?.conversations, worldChatId]);
  const sameWorld = !!selected && selected.worldId === world?.meta.worldId && current?.worldId === selected.worldId;
  const home = sameWorld ? owner.host() : null;
  const inPanel = snapshot.open && sameWorld;
  const resize = (next: number) => setWidth(Math.min(560, Math.max(360, window.innerWidth - 630), Math.max(360, next)));
  useLayoutEffect(() => {
    if (!client) return;
    document.body.dataset.globalChatEnabled = "true";
    return () => { delete document.body.dataset.globalChatEnabled; };
  }, [client]);
  useEffect(() => { for (const [id, result] of Object.entries(dictation)) owner.deliverDictation(id, result); }, [owner, dictation]);
  useEffect(() => { if (connection !== "open") { owner.loseDictations(); owner.loseCreates(); owner.loseSetupRequests(); } }, [owner, connection]);
  useEffect(() => subscribeProductionSetupResults(result => owner.deliverSetupResult(result)), [owner]);
  useEffect(() => subscribeWorldChatCreateResults(result => owner.deliverCreateResult(result)), [owner]);
  useLayoutEffect(() => {
    if (!bodyHost) return;
    const into = selected?.kind === "world" && inPanel ? panelHost : home ?? parked.current;
    if (into && bodyHost.parentNode !== into) into.append(bodyHost);
    return () => { bodyHost.remove(); };
  }, [bodyHost, selected?.kind, inPanel, home, panelHost]);
  useEffect(() => {
    const dialog = panelHost?.closest("dialog");
    if (!dialog || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      if (!dialog.open && owner.getSnapshot().open) owner.stopDictation();
    });
    observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, [owner, panelHost]);
  useLayoutEffect(() => {
    if (!client) return;
    document.body.dataset.globalChatOpen = String(snapshot.open);
    document.documentElement.style.setProperty("--global-chat-width", `${width}px`);
    document.documentElement.style.setProperty("--chat-keyboard", `${keyboard}px`);
    return () => { delete document.body.dataset.globalChatOpen; document.documentElement.style.removeProperty("--global-chat-width"); document.documentElement.style.removeProperty("--chat-keyboard"); };
  }, [client, snapshot.open, width, keyboard]);
  useEffect(() => {
    if (!inPanel || !panelHost) return;
    return afterPaint(() => panelHost.querySelector<HTMLElement>('[contenteditable="true"],textarea')?.focus({ preventScroll: true }));
  }, [inPanel, panelHost, selected?.key]);
  useEffect(() => {
    if (!phone || !snapshot.open) return;
    const workspace = [...document.querySelectorAll<HTMLElement>("#root [data-screen]")];
    const original = workspace.map(element => [element, element.inert] as const);
    workspace.forEach(element => { element.inert = true; });
    const trap = (event: KeyboardEvent) => {
      const dialog = panelHost?.closest("dialog");
      if (event.key !== "Tab" || event.defaultPrevented || !dialog?.open || document.activeElement?.closest(".fy-msheet")) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[contenteditable="true"],[tabindex]:not([tabindex="-1"])')].filter(element => element.getBoundingClientRect().width > 0);
      const first = controls[0], last = controls.at(-1);
      if (!first || !last) return;
      if (!dialog.contains(document.activeElement) || event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => { original.forEach(([element, inert]) => { element.inert = inert; }); document.removeEventListener("keydown", trap); };
  }, [phone, snapshot.open, panelHost, path]);
  const close = () => { owner.close(); setHistory(false); setRowMenu(null); afterPaint(() => { if (typeof document !== "undefined") document.querySelector<HTMLElement>('[data-global-chat-trigger]')?.focus(); }); };
  useEffect(() => {
    if (!inPanel || !panelHost) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && rowMenu) { event.preventDefault(); setRowMenu(null); return; }
      const dialog = panelHost.closest("dialog");
      // Native modal sheets cover this view; anchored pickers consume Escape first.
      if (event.key !== "Escape" || event.defaultPrevented || !dialog?.open || !(event.target instanceof Node) || !dialog.contains(event.target)) return;
      event.preventDefault();
      if (history) setHistory(false); else close();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [owner, inPanel, panelHost, history, rowMenu]);
  const adopt = () => { const page = owner.forPage(); if (page) owner.open(page); setHistory(false); };
  const choose = (conversationId: string) => {
    const row = world?.conversations.find(c => c.id === conversationId); if (!world || !row) return;
    const entry = row.entryContext ?? { kind: "world" as const };
    const surface: ChatSurface = { key: chatKey(world.meta.worldId, entry, row.id), worldId: world.meta.worldId, worldName: world.meta.name,
      kind: entry.kind === "world" ? "world" : entry.kind === "production-setup" ? "setup" : "production", title: chatTitle(entry),
      label: `${world.meta.name} / ${row.title}`, entry, conversationId: row.id, path,
      ...(entry.kind !== "world" ? { props: conversationProps(world.meta.worldId, entry) } : {}) };
    owner.history(surface); setHistory(false); setRowMenu(null);
  };
  const page = owner.forPage() ?? current;
  // A setup that made its production carries on as that production's Builder Chat (issue 1888):
  // the selection kept the setup's scope, so every page of the new production said "This
  // conversation stays about … New production" over the conversation that had just created it.
  const carriedOn = createdSetupCarriesOn(selected, page, world?.conversations ?? []);
  useEffect(() => { if (carriedOn) owner.select(carriedOn); }, [owner, carriedOn?.key, carriedOn?.conversationId]);
  const mismatch = !!selected && !!page && (chatSubjectKey(selected) !== chatSubjectKey(page) ||
    !!page.conversationId && page.conversationId !== selected.conversationId);
  // History owns a page, not a 360px dock. Keep the selected scope/prefix intact and change only
  // its presentation; panel open/close still keeps one conversation and its draft (issue 2019).
  const historyRow = selected?.kind === "production" && current?.conversationId === selected.conversationId &&
    /^\/w\/[^/]+\/chat\/[^/]+\/?$/.test(location.pathname) ? world?.conversations.find(row => row.id === selected.conversationId) : undefined;
  const historyProductionId = selected && "productionId" in selected.entry ? selected.entry.productionId : undefined;
  const historyPage = historyRow && selected ? { title: historyRow.title, subject: selected.props?.dock?.subject ||
    world?.productions.find(production => production.meta.id === historyProductionId)?.meta.title || selected.title } : undefined;
  // Memoised so the conversation under it re-renders when its presentation changes, not with the provider.
  const historyTitle = historyPage?.title, historySubject = historyPage?.subject;
  const presentation = useMemo(() => selected ? { owner, key: selected.key, stopCapture: snapshot.stopCapture, inPanel,
    panelHost: inPanel ? panelHost : null, hasHome: !!home, historyPage: historyTitle !== undefined && historySubject !== undefined ? { title: historyTitle, subject: historySubject } : undefined,
    scopeMissing: selected.scopeMissing, conversationId: selected.conversationId, newThread: selected.newThread } : null,
  [owner, selected, snapshot.stopCapture, inPanel, panelHost, home, historyTitle, historySubject]);
  const menuConversation = rowMenu ? world?.conversations.find(row => row.id === rowMenu.id) : undefined;
  return <GlobalChatContext.Provider value={owner}>
    <StudioAssistantProvider>
    {children}
    <div hidden ref={parked} />
    <PageSheet open={snapshot.open} onClose={close} title={selected?.title ?? "Chat"} headless modeless={!phone || !chapterChat} keepMounted className={`fy-global-chat${chapterChat ? " fy-global-chat--chapter" : ""}`}
      preserveReturnFocus>
      <div className="fy-global-chat-panel" style={{ "--chat-width": `${width}px` } as CSSProperties}>
        <header><div><h2>{selected?.title ?? "Chat"}</h2><p>{selected?.label ?? "Open a world to begin"}</p></div>
          {sameWorld && <button type="button" aria-label="Conversations" aria-expanded={history} onClick={() => setHistory(value => !value)}>{chapterChat ? <ChevronDown size={16} /> : <More size={16} />}</button>}
          <button type="button" aria-label="Close Chat" onClick={close}><X size={16} /></button>
        </header>
        {history && <nav className="fy-global-chat-history" aria-label="Conversations">
          {selected && selected.kind !== "setup" && <button type="button" onClick={() => { owner.startNew(selected); setHistory(false); }}>New conversation</button>}
          {world?.conversations.map(row => <div key={row.id} className="fy-global-chat-history-row"><button type="button" onClick={() => choose(row.id)}>{row.title}{row.status === "archived" ? " · archived" : ""}{row.agent && <> <Badge tone="outline">Your agent</Badge></>}</button>
            <button type="button" aria-label={`Options for ${row.title}`} onClick={event => { const box = event.currentTarget.getBoundingClientRect(); setRowMenu({ id: row.id, x: box.left, y: box.bottom, confirming: false }); }}><More size={16} /></button></div>)}
          <button type="button" onClick={() => { if (world) { owner.open({ key: chatKey(world.meta.worldId, { kind: "world" }), kind: "world", worldId: world.meta.worldId, worldName: world.meta.name, title: "World Chat", label: world.meta.name, entry: { kind: "world" }, path }); setHistory(false); } }}>World Chat</button>
          {selected?.kind === "world" && selected.conversationId && worldChatId === selected.conversationId && initiative !== undefined && <label>Initiative<select value={initiative} onChange={event => setWorldChatInitiative(selected.worldId, selected.conversationId!, event.target.value as "assist" | "collaborate" | "develop")}>
            <option value="assist">Assist</option><option value="collaborate">Collaborate</option><option value="develop">Develop</option></select></label>}
        </nav>}
        {/* A thread of this world on a page with no thread of its own is not another world's: on
            0.5.139 a Generate thread, opened by a shot's Fix, said "belongs to another world" over
            the scene it came from and offered the world list. It says what it is about and goes there. */}
        {!sameWorld && selected && selected.worldId === world?.meta.worldId && !current && <div className="fy-global-chat-boundary" role="status">
          <p>{`This conversation is about ${selected.label}.`}</p>
          <button type="button" onClick={() => navigate(selected.path)}>Go there</button></div>}
        {!sameWorld && !(selected && selected.worldId === world?.meta.worldId && !current) && <div className="fy-global-chat-boundary" role="status"><p>{selected ? "This conversation belongs to another world. Its draft is retained there." : "Open a world to begin chatting with Arke."}</p>
          <button type="button" onClick={() => current ? adopt() : navigate("/worlds")}>{current ? "Open this world’s chat" : "Open world"}</button></div>}
        {sameWorld && mismatch && <div className="fy-global-chat-boundary"><p>You’re viewing {current?.label}. This conversation stays about {selected?.label}.</p><button type="button" onClick={adopt}>Use this page</button></div>}
        {sameWorld && selected.scopeMissing && <div className="fy-global-chat-boundary" role="status"><p>This saved draft’s subject could not be restored. Choose this page before sending; your words are retained.</p><button type="button" onClick={adopt}>Use this page</button></div>}
        {snapshot.switching && <p className="fy-global-chat-boundary" role="status">{owner.opening() ? "Waiting for the opening message before switching conversations…" : "Finishing dictation before switching conversations…"}</p>}
        {sameWorld && selected && owner.value<string | null>(selected.key, "creationTrouble", null) && <p className="fy-global-chat-boundary" role="status">{owner.value(selected.key, "creationTrouble", "")}</p>}
        <div ref={setPanelHost} className="fy-global-chat-conversation" />
        <div role="separator" aria-label="Chat width" aria-orientation="vertical" aria-valuemin={360} aria-valuemax={560} aria-valuenow={width} tabIndex={0} className="fy-global-chat-resize"
          onKeyDown={event => { if (["ArrowLeft", "ArrowRight"].includes(event.key)) { event.preventDefault(); resize(width + (event.key === "ArrowLeft" ? 20 : -20)); } }}
          onPointerDown={event => { drag.current = { x: event.clientX, width }; event.currentTarget.setPointerCapture?.(event.pointerId); }}
          onPointerMove={event => { if (drag.current) resize(drag.current.width + drag.current.x - event.clientX); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      </div>
    </PageSheet>
    {rowMenu && menuConversation && world && <RowMenuPanel layer={71} worldId={world.meta.worldId} row={menuConversation} menu={rowMenu} onOpenMenu={setRowMenu} onCloseMenu={() => setRowMenu(null)} />}
    {client && bodyHost && selected && sameWorld && presentation && createPortal(<ConversationPresentationContext.Provider value={presentation}>
      <RouteErrorBoundary key={selected.key}>
      {selected.kind === "world" ? <WorldChatView key={selected.key} embedded={{ worldId: selected.worldId, conversationId: selected.conversationId,
        onConversationChange: id => owner.reportConversation(selected.key, id) }} /> : selected.kind === "setup" && selected.entry.kind === "production-setup"
        ? <Suspense fallback={<Loading inline label="Production setup" />}>
          <ProductionSetupView key={selected.key} embedded={{ worldId: selected.worldId, setupId: selected.entry.setupId }} />
        </Suspense>
        : <ProductionConversationBody key={selected.key} {...(selected.props ?? conversationProps(selected.worldId, selected.entry))} />}
      </RouteErrorBoundary>
    </ConversationPresentationContext.Provider>, bodyHost)}
    </StudioAssistantProvider>
  </GlobalChatContext.Provider>;
}
