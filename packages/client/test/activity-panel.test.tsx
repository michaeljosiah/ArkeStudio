import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { parseHTML } from "linkedom";
import {
  activityJobLabels,
  computeNeedsYou,
  computeRunning,
  orderedShots,
  type ClientMessage,
  type ClientState,
  type AudiobookActivity,
  type FoundingBuildState,
  type Job,
  type LedgerEntry,
} from "@arke-studio/contracts";
import { ActivityRoute } from "../src/App.js";
import { AppChrome } from "../src/components/chrome.js";
import { ActivityPanel } from "../src/components/activity-panel.js";
import {
  __resetActivityPanelForTest,
  activityReason,
  currentAudiobookActivity,
  inboxAttention,
  leaveProviderCalls,
  openActivityPanel,
  showActivityTab,
  type ActivityTab,
} from "../src/lib/activity-panel.js";
import { __setReleasesForTest } from "../src/lib/releases.js";
import type { ReleaseCard } from "../src/lib/release-notes.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";

/**
 * Activity as a panel (design turn 136; SPEC-014 R-20–R-27). The page's own tests moved here
 * with the page's rows: the compact actions and the two-press delete (issue 1010), the recovery
 * route under a failed job (issue 226), names that never borrow another world's entities
 * (issue 1005), spend under the panel's scope (issue 305 §8) and a failed ledger read said
 * plainly (SPEC-032 R-13). What is new is the panel itself: the tabs and where it opens, the
 * bell's two dots, the spend alert as a queue entry, the two remembered facts, and the release
 * cards the build carries.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Element: dom.Element,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const TODAY = `${new Date().toISOString().slice(0, 10)}T09:14:00Z`;

function job(overrides: Partial<Job>): Job {
  return {
    id: "jb_01J8E0000000000000000000L1",
    idempotencyKey: "01J8E1000000000000000000M1",
    worldId: FIXTURE_WORLD_ID,
    target: { kind: "character-look", id: "maren-kest/msm7pzlb/1" },
    capability: "image",
    provider: "openai",
    model: "gpt-image-2",
    params: {},
    estimatedMicroUsd: 150000,
    status: "failed",
    providerJobId: null,
    attempt: 1,
    error: "openai: image generation failed (HTTP 400)",
    createdAt: TODAY,
    updatedAt: TODAY,
    ...overrides,
  };
}

const card = (version: string, title: string, date: string, paragraphs = ["One paragraph."]): ReleaseCard => ({
  version,
  tag: `v${version}`,
  title,
  date,
  paragraphs,
  picture: null,
});

/** A world with nothing to decide: no proposals, no takes waiting, no jobs, no alert, no counts. */
function quiet(): ClientState {
  const base = structuredClone(FIXTURE_STATE);
  const world = base.world!;
  return {
    ...base,
    app: {
      ...base.app,
      jobs: [],
      queues: base.app.queues.map((queue) => ({ ...queue, paused: false, held: 0 })),
      spend: base.app.spend ? { ...base.app.spend, alerted: false } : null,
      builds: [],
    },
    worlds: base.worlds.map((summary) => ({ ...summary, attention: undefined })),
    world: {
      ...world,
      proposals: [],
      referenceTakes: [],
      externalEdits: [],
      artifacts: (world.artifacts ?? []).map((artifact) => ({ ...artifact, extraction: undefined })),
      productions: world.productions.map((production) => ({ ...production, takes: [] })),
    },
  };
}

function withState(state: ClientState): void {
  __setStateForTest(state);
  __resetActivityPanelForTest();
}

function render(state: ClientState, tab: ActivityTab, connection?: "open" | "closed"): string {
  withState(state);
  if (connection) __setStateForTest(state, { connection });
  openActivityPanel(tab);
  // Server rendering splits a sentence at every interpolation with a comment marker, and
  // escapes the apostrophe. Neither is on screen.
  return renderToString(
    <MemoryRouter>
      <ActivityPanel />
    </MemoryRouter>,
  )
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'");
}

function activityControl(html: string): string {
  const label = html.indexOf('aria-label="Activity');
  assert.ok(label > 0, "the bell is drawn");
  return html.slice(html.lastIndexOf("<button", label), html.indexOf("</button>", label));
}

it("shows each quota-blocked narration in Needs you and clears the pause when its lane resumes", () => {
  const state = quiet();
  state.app.queues = [{ provider: "elevenlabs", paused: true, held: 2, reason: "elevenlabs: character limit reached (HTTP 401 quota_exceeded)" }];
  state.app.audiobookActivity = ["crossing", "arrival"].map((chapterId, i): AudiobookActivity => ({
    id: `read-${i}`, worldId: FIXTURE_WORLD_ID, productionId: "bell-watch", chapterId, chapterFile: chapterId,
    chapterTitle: chapterId, productionTitle: "Bell Watch", worldName: "The Undersong", scope: "chapter", phase: "reading", startedAt: TODAY, updatedAt: TODAY,
    toMake: 20, made: 6, flagged: 0, requests: 4, request: 2, estimatedMicroUsd: 400000, models: ["ElevenLabs"], local: false,
    jobs: [{ id: `request-${i}`, index: 2, reused: false }],
  }));
  state.app.jobs = state.app.audiobookActivity.map((run, i) => job({ id: `request-${i}`, productionId: run.productionId, provider: "elevenlabs", status: "queued", error: null }));
  const paused = render(state, "inbox", "open");
  assert.equal((paused.match(/Narration paused/g) ?? []).length, 2);
  assert.equal((paused.match(/Waiting for ElevenLabs/g) ?? []).length, 2);
  assert.equal((paused.match(/6 of 20 blocks saved/g) ?? []).length, 2);
  assert.match(paused, /API key's character cap and the account allowance/);
  assert.match(paused, /Resume ElevenLabs/);
  assert.doesNotMatch(paused, /Running ·|Reading narration/);
  assert.equal(inboxAttention(state, computeNeedsYou(state), state.app.audiobookActivity).attentionReads.length, 2);
  state.app.queues[0]!.paused = false;
  const resumed = render(state, "inbox", "open");
  assert.doesNotMatch(resumed, /Narration paused|Waiting for ElevenLabs/);
  assert.match(resumed, /Running · 2/);
  assert.equal((resumed.match(/6 of 20 blocks saved/g) ?? []).length, 2);
});

it("marks normal and audiobook storage notices historical when disconnected", () => {
  const state = quiet();
  const request = { ...job({ status: "queued", error: null, attempt: 0 }), storageWait: { phase: "submission" as const, reason: "unavailable" as const, checking: true, observedAt: TODAY } };
  state.app.jobs = [request];
  assert.match(render(state, "inbox", "open"), /Checking destination/);
  const disconnected = render(state, "inbox", "closed");
  assert.match(disconnected, /Last reported storage hold/); assert.doesNotMatch(disconnected, /Checking destination|It will check again/);
  state.app.audiobookActivity = [{ id: "01J8F3K2QW9VZX4N7M0RTYB6HD", worldId: FIXTURE_WORLD_ID, productionId: "bell-watch", chapterId: "crossing", chapterFile: "01-crossing",
    chapterTitle: "The crossing", productionTitle: "Bell Watch", worldName: "The Undersong", scope: "chapter", phase: "reading", startedAt: TODAY, updatedAt: TODAY,
    toMake: 1, made: 0, flagged: 0, requests: 1, request: 1, estimatedMicroUsd: 0, models: [], local: true, jobs: [{ id: request.id, index: 1, reused: false }] }];
  const grouped = render(state, "inbox", "closed");
  assert.match(grouped, /Last reported storage hold/); assert.doesNotMatch(grouped, /Checking destination|It will check again/);
});

it("keeps an aligning chapter in Running after its provider request succeeded, and retains its owned chapter route", () => {
  const state = quiet();
  const request = job({ id: "jb_01J8E0000000000000000R1", status: "succeeded", productionId: "bell-watch", params: { purpose: "audiobook" } });
  const read: AudiobookActivity = {
    id: "01J8F3K2QW9VZX4N7M0RTYB6HD", worldId: FIXTURE_WORLD_ID, productionId: "bell-watch", chapterId: "crossing", chapterFile: "01-crossing",
    chapterTitle: "The crossing", productionTitle: "Bell Watch", worldName: "The Undersong", scope: "chapter", phase: "aligning", startedAt: TODAY, updatedAt: TODAY,
    toMake: 20, made: 6, flagged: 0, requests: 4, request: 2, estimatedMicroUsd: 400000, models: ["Gemini"], local: false, jobs: [{ id: request.id, index: 2, reused: false }],
  };
  state.app.jobs = [request]; state.app.audiobookActivity = [read];
  const html = render(state, "inbox");
  assert.match(html, /Running · 1/);
  assert.match(html, /The crossing · Aligning narration/);
  assert.match(html, /Aligning locally · request 2 of 4/);
  assert.match(html, /6 of 20 blocks saved/);
  assert.match(html, /~\$0.40 for this read/);
  assert.doesNotMatch(html, /voice preview/);
  assert.equal((html.match(/data-testid="audiobook-activity-row"/g) ?? []).length, 1);
  state.app.audiobookActivity = [{ ...read, phase: "interrupted", reason: "Studio restarted before this read finished." }];
  const history = render(state, "inbox");
  assert.match(history, /aria-label="Inbox · 1"/);
  assert.match(history, /Needs you · 1/);
  assert.match(history, /Narration interrupted/);
  assert.match(history, /14 left unread/);
  assert.doesNotMatch(history, /nothing finished in the last/);
  const recovered = { ...read, id: "01J8F3K2QW9VZX4N7M0RTYB6HE", phase: "ready" as const, made: 20, request: 4, startedAt: TODAY.replace("09:", "10:"), updatedAt: TODAY.replace("09:", "10:"), jobs: [] };
  state.app.audiobookActivity.push(recovered);
  assert.doesNotMatch(render(state, "inbox"), /Needs you · 1/, "a later full read answers the chapter remedy");
  state.app.jobs = [{ ...request, status: "needs-reconciliation", providerJobId: "accepted-maybe" }];
  const unknown = render(state, "inbox");
  assert.match(unknown, /Needs you · 1/);
  assert.match(unknown, /aria-label="Inbox · 1"/, "a read replaces its request in both counts");
  assert.match(unknown, /Resolve request/);
  assert.match(unknown, /Request 2 needs a decision/);
  assert.equal((unknown.match(/data-testid="audiobook-activity-row"/g) ?? []).length, 2, "the completed new read cannot settle the older provider outcome");
  state.app.jobs = [];
  state.app.audiobookActivity = [{ ...read, phase: "finished", requests: 1, flagged: 1, reason: "Google free limit reached · resets 2020-10-24T07:00:00.000Z" }];
  const finished = render(state, "inbox");
  assert.match(finished, /1 block needs review/);
  assert.doesNotMatch(finished, /1 request finished/, "the row says what to do; Spend has the rest");
  assert.match(finished, /reset time passed/);
  assert.doesNotMatch(finished, /2020-10-24T/);
  const older = { ...read, id: "older", phase: "finished" as const, requests: 1, flagged: 2, startedAt: "2020-01-01T00:00:00.000Z" };
  const reread = { ...read, id: "newer", phase: "finished" as const, requests: 1, flagged: 1, startedAt: "2020-01-02T00:00:00.000Z", scope: "block" as const };
  assert.deepEqual(inboxAttention(state, [], [older, reread]).attentionReads.map(run => run.id), ["newer"], "one row a chapter");
});

it("reconciles kept audiobook flags from the current chapter on reopen without rewriting the receipt (#1705)", () => {
  const state = quiet(), production = state.world!.productions[0]!;
  const run: AudiobookActivity = {
    id: "01J8F3K2QW9VZX4N7M0RTYB6HD", worldId: FIXTURE_WORLD_ID, productionId: production.meta.id, chapterId: "crossing", chapterFile: "01-crossing",
    chapterTitle: "The crossing", productionTitle: production.meta.title, worldName: state.world!.meta.name, scope: "chapter", phase: "finished", startedAt: TODAY, updatedAt: TODAY,
    toMake: 19, made: 17, flagged: 2, requests: 1, request: 1, estimatedMicroUsd: 0, models: [], local: true, jobs: [],
  };
  const chapter = { id: "crossing", file: "01-crossing", order: 1, title: "The crossing", status: "draft", version: 1, bodyHash: "prose", audiobook: { chapterVersion: 1, hash: "prose", updatedAt: TODAY, takes: 19, flagged: 2 } };
  production.chapters = [chapter]; state.app.audiobookActivity = [run];
  assert.match(render(state, "inbox"), /Needs you · 1/);
  chapter.audiobook = { ...chapter.audiobook, flagged: 0, updatedAt: new Date(Date.parse(TODAY) + 1000).toISOString() };
  for (const reopened of [state, structuredClone(state)]) {
    const html = render(reopened, "inbox");
    assert.doesNotMatch(html, /Needs you ·|blocks need review|Review blocks|17 of 19/);
    assert.match(html, /19 of 19 blocks saved/); assert.match(html, /Open chapter/);
    assert.equal(inboxAttention(reopened, [], reopened.app.audiobookActivity!).count, 0, "the bell and Inbox use the same reconciled count");
  }
  assert.equal(run.phase, "finished"); assert.equal(run.flagged, 2); assert.equal(run.made, 17);
  const request = job({ status: "needs-reconciliation", productionId: production.meta.id, params: { purpose: "audiobook", audiobookRunId: run.id, audiobookRequest: 1 } });
  state.app.jobs = [request]; run.local = false; run.jobs = [{ id: request.id, index: 1, reused: false }];
  const unknown = render(state, "inbox");
  assert.match(unknown, /Needs you · 1/); assert.match(unknown, /Resolve request/); assert.match(unknown, /charge unknown/);
  assert.doesNotMatch(unknown, /Review blocks/);
});

it("retains audiobook review work when current resolution cannot be established (#1705)", () => {
  const state = quiet(), production = state.world!.productions[0]!;
  const run: AudiobookActivity = {
    id: "01J8F3K2QW9VZX4N7M0RTYB6HD", worldId: FIXTURE_WORLD_ID, productionId: production.meta.id, chapterId: "crossing", chapterFile: "01-crossing",
    chapterTitle: "The crossing", productionTitle: production.meta.title, worldName: state.world!.meta.name, scope: "chapter", phase: "finished", startedAt: TODAY, updatedAt: TODAY,
    toMake: 19, made: 17, flagged: 2, requests: 1, request: 1, estimatedMicroUsd: 0, models: [], local: true, jobs: [],
  };
  const record = { chapterVersion: 1, hash: "prose", updatedAt: TODAY, takes: 19, flagged: 0 };
  const chapter = { id: "crossing", file: "01-crossing", order: 1, title: "The crossing", status: "draft", version: 1, bodyHash: "prose", audiobook: record };
  production.chapters = [chapter];
  for (const audiobook of [undefined, { unreadable: true } as const, { ...record, flagged: 1 }, { ...record, takes: 18 }, { ...record, hash: "old" }, { ...record, chapterVersion: 2 }, { ...record, updatedAt: new Date(Date.parse(TODAY) - 1000).toISOString() }]) {
    production.chapters = [{ ...chapter, audiobook }];
    assert.equal(currentAudiobookActivity(state, run), run);
  }
  production.chapters = [chapter];
  for (const unresolved of [{ ...run, phase: "interrupted" as const }, { ...run, made: 16 }, { ...run, worldId: "another-world" }]) assert.equal(currentAudiobookActivity(state, unresolved), unresolved);
  const later = { ...run, id: "later", phase: "ready" as const, startedAt: new Date(Date.parse(TODAY) + 1000).toISOString() };
  production.chapters = [];
  assert.equal(inboxAttention(state, [], [run, later]).count, 0, "a later complete chapter read still answers the old chapter remedy");
});

it("formats recorded reset times without changing unrelated refusal evidence (#2238)", () => {
  const reason = "Google free limit reached · 10 a day · resets 2026-10-24T07:00:00.000Z";
  const future = activityReason(reason, Date.parse("2026-10-23T00:00:00Z"));
  assert.match(future, /10 a day · resets /);
  assert.doesNotMatch(future, /T07:00:00/);
  assert.equal(activityReason(reason, Date.parse("2026-10-29T00:00:00Z")), "Google free limit reached · 10 a day · reset time passed");
  assert.equal(activityReason("Provider refused: capacity unavailable"), "Provider refused: capacity unavailable");
});

async function mounted(node: React.ReactNode, run: (container: HTMLElement) => Promise<void>): Promise<void> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(node));
    await run(container);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    __setBridgeForTest(null);
    __setStateForTest(FIXTURE_STATE);
    __setReleasesForTest(null);
    __resetActivityPanelForTest();
  }
}

function capture(): ClientMessage[] {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({
    appVersion: "test",
    platform: "test",
    connect() {},
    subscribe() {},
    send(json: string) {
      sent.push(JSON.parse(json));
    },
  });
  return sent;
}

describe("the panel and its tabs (design turn 136, R-20, R-21)", () => {
  it("orders the plain tabs and preserves counts in their accessible names (turn206)", () => {
    const html = render(FIXTURE_STATE, "inbox");
    const elements = [...parseHTML(html).document.querySelectorAll('[role="tab"]')];
    const tabs = elements.map((tab) => tab.textContent!.trim());
    assert.equal(tabs.length, 3);
    assert.equal(tabs[0], "What’s new");
    assert.equal(tabs[1], "Inbox");
    assert.match(elements[1]!.getAttribute("aria-label")!, /^Inbox · \d+$/, "the accessible Inbox name carries the needs-you count");
    assert.equal(tabs[2], "Spend", "Spend carries no count");
    __setStateForTest(FIXTURE_STATE);
  });

  it("opens on Inbox while something needs you, and on What's new otherwise", async () => {
    assert.ok(computeNeedsYou(FIXTURE_STATE).length > 0, "the fixture has something waiting");
    withState(FIXTURE_STATE);
    await mounted(
      <MemoryRouter>
        <AppChrome />
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        const bell = container.querySelector<HTMLButtonElement>('button[data-activity-bell]')!;
        await act(async () => bell.click());
        assert.equal(container.querySelector(".fy-ap")?.getAttribute("data-tab"), "inbox");
        await act(async () => bell.click());
        assert.equal(container.querySelector(".fy-ap"), null, "the bell pressed again closes it");
      },
    );
    const nothing = quiet();
    assert.equal(computeNeedsYou(nothing).length, 0, "and this one has nothing waiting");
    withState(nothing);
    await mounted(
      <MemoryRouter>
        <AppChrome />
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        await act(async () => container.querySelector<HTMLButtonElement>('button[data-activity-bell]')!.click());
        assert.equal(container.querySelector(".fy-ap")?.getAttribute("data-tab"), "new");
      },
    );
  });

  it("the retired route lands on Home with the panel open on the Inbox", async () => {
    withState(FIXTURE_STATE);
    await mounted(
      <MemoryRouter initialEntries={["/activity"]}>
        <Routes>
          <Route path="/activity" element={<ActivityRoute />} />
          <Route path="/worlds" element={<div data-testid="home" />} />
        </Routes>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        assert.ok(container.querySelector('[data-testid="home"]'), "Home is behind it");
        assert.equal(container.querySelector(".fy-ap")?.getAttribute("data-tab"), "inbox");
      },
    );
  });

  it("closes on Escape", async () => {
    withState(FIXTURE_STATE);
    openActivityPanel("inbox");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        assert.ok(container.querySelector(".fy-ap"));
        const escape = new dom.window.Event("keydown", { bubbles: true });
        Object.defineProperty(escape, "key", { value: "Escape" });
        await act(async () => window.dispatchEvent(escape));
        assert.equal(container.querySelector(".fy-ap"), null);
      },
    );
  });
});

describe("the bell's two dots (R-24)", () => {
  const chrome = () =>
    renderToString(
      <MemoryRouter>
        <AppChrome />
      </MemoryRouter>,
    );

  it("wears the warning dot while something needs you", () => {
    withState(FIXTURE_STATE);
    const control = activityControl(chrome());
    assert.ok(control.includes("fy-iconbtn__dot"), "lit");
    assert.equal(control.includes("fy-iconbtn__dot--new"), false, "warning, not news");
    assert.ok(control.includes("Activity — something needs you"));
  });

  it("wears the foreground dot for work that came back since the Inbox was last opened", () => {
    const state = quiet();
    state.app.jobs = [job({ status: "succeeded", error: null, updatedAt: TODAY })];
    state.app.activitySeen = { inboxSeenAt: null, whatsNewSeenVersion: null };
    withState(state);
    assert.ok(activityControl(chrome()).includes("fy-iconbtn__dot--new"), "never looked: any history is news");
    state.app.activitySeen = { inboxSeenAt: new Date(Date.parse(TODAY) + 60_000).toISOString(), whatsNewSeenVersion: null };
    withState(state);
    const seen = activityControl(chrome());
    assert.equal(seen.includes("fy-iconbtn__dot"), false, "looked after it came back: quiet");
    assert.ok(seen.includes('title="Activity"'));
  });

  it("wears the foreground dot for an update the updater has found (codex P2, PR 1087)", () => {
    const state = quiet();
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.49" };
    state.app.update = { status: "available", targetVersion: "0.5.50", progressPercent: null, flow: null, detail: null, releaseName: null, releaseNotes: null };
    withState(state);
    assert.ok(activityControl(chrome()).includes("fy-iconbtn__dot--new"), "a release you do not have yet is unread");
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.50" };
    withState(state);
    assert.equal(activityControl(chrome()).includes("fy-iconbtn__dot"), false, "read is read, installed or not");
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.49" };
    state.app.update = { ...state.app.update, status: "none", targetVersion: null };
    withState(state);
    assert.equal(activityControl(chrome()).includes("fy-iconbtn__dot"), false);
    __setStateForTest(FIXTURE_STATE);
  });

  it("wears the foreground dot for a release not yet read, and clears once it is", () => {
    __setReleasesForTest([card("0.5.47", "A world remembers why it was made", "2026-08-23")]);
    const state = quiet();
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.41" };
    withState(state);
    const unread = activityControl(chrome());
    assert.ok(unread.includes("fy-iconbtn__dot--new"));
    assert.ok(unread.includes("Activity — something new"));
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.47" };
    withState(state);
    assert.equal(activityControl(chrome()).includes("fy-iconbtn__dot"), false);
    __setReleasesForTest(null);
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("the two remembered facts (R-25)", () => {
  it("opening the Inbox stamps the instant; reading What's new stamps the newest bundled version", async () => {
    __setReleasesForTest([card("0.5.47", "Newest", "2026-08-23"), card("0.5.41", "Older", "2026-08-22")]);
    withState(quiet());
    const sent = capture();
    openActivityPanel("inbox");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async () => {
        assert.ok(sent.some((m) => m.kind === "mark-inbox-seen"), "the Inbox was looked at");
        assert.equal(sent.some((m) => m.kind === "mark-whats-new-seen"), false, "What's new was not");
        await act(async () => showActivityTab("new"));
        assert.ok(sent.some((m) => m.kind === "mark-whats-new-seen" && m.version === "0.5.47"));
      },
    );
  });

  it("reading What's new with an update waiting stamps the update's version, so its count clears", async () => {
    __setReleasesForTest([card("0.5.47", "Newest", "2026-08-23")]);
    const state = quiet();
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.47" };
    state.app.update = { status: "available", targetVersion: "0.5.50", progressPercent: null, flow: null, detail: null, releaseName: null, releaseNotes: null };
    withState(state);
    const sent = capture();
    openActivityPanel("new");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        assert.ok(sent.some((m) => m.kind === "mark-whats-new-seen" && m.version === "0.5.50"), "the update is the newest thing read");
        assert.equal(container.querySelector('[role="tab"]')?.getAttribute("aria-label"), "What’s new · 1", "counted until the mark comes back");
      },
    );
  });

  it("does not stamp a version already read", async () => {
    __setReleasesForTest([card("0.5.47", "Newest", "2026-08-23")]);
    const state = quiet();
    state.app.activitySeen = { inboxSeenAt: TODAY, whatsNewSeenVersion: "0.5.47" };
    withState(state);
    const sent = capture();
    openActivityPanel("new");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async () => {
        assert.equal(sent.some((m) => m.kind === "mark-whats-new-seen"), false);
      },
    );
  });
});

describe("a world's file problems (design turn 268)", () => {
  const problems = [
    { path: "canon/broken.md", message: "front matter: unexpected token" },
    { kind: "conflict" as const, path: "references/prop_x/prop.json", message: "answers to @tea-cup" },
    { kind: "history" as const, path: ".history/bible/v4.md", label: "Bible · version 4", message: "differs from current" },
  ];
  const withProblems = (list: NonNullable<ClientState["world"]>["problems"], told?: string[]) => {
    const state = quiet();
    state.world!.problems = list;
    state.app.activitySeen = {
      inboxSeenAt: new Date(Date.parse(TODAY) + 60_000).toISOString(),
      whatsNewSeenVersion: null,
      ...(told ? { fileProblems: { [state.world!.meta.worldId]: told } } : {}),
    };
    return state;
  };

  it("lists every problem in the Inbox, settled or not, past versions by their record's name", () => {
    const state = withProblems(problems, ["canon/broken.md", "references/prop_x/prop.json"]);
    const html = render(state, "inbox");
    assert.ok(html.includes("Could not be read") && html.includes("canon/broken.md"));
    assert.ok(html.includes("Same name") && html.includes("references/prop_x/prop.json"));
    assert.ok(html.includes("History") && html.includes("Bible · version 4") && html.includes("differs from current"));
    assert.equal(html.includes(".history/bible/v4.md"), false, "the record's name, not the snapshot's path");
  });

  it("opening the Inbox settles what is new, every announced path and no past version", async () => {
    withState(withProblems(problems));
    const sent = capture();
    openActivityPanel("inbox");
    await mounted(<MemoryRouter><ActivityPanel /></MemoryRouter>, async () => {
      const settled = sent.find((m) => m.kind === "settle-file-problems");
      assert.deepEqual(settled && "paths" in settled ? settled.paths : null, ["canon/broken.md", "references/prop_x/prop.json"]);
    });
  });

  it("settles nothing when there is nothing new", async () => {
    withState(withProblems(problems, ["canon/broken.md", "references/prop_x/prop.json"]));
    const sent = capture();
    openActivityPanel("inbox");
    await mounted(<MemoryRouter><ActivityPanel /></MemoryRouter>, async () => {
      assert.equal(sent.some((m) => m.kind === "settle-file-problems"), false);
    });
  });

  it("lights the bell's foreground dot only for an announced path not yet told", () => {
    const chrome = () => activityControl(renderToString(<MemoryRouter><AppChrome /></MemoryRouter>));
    withState(withProblems(problems));
    assert.ok(chrome().includes("fy-iconbtn__dot--new"), "new");
    withState(withProblems(problems, ["canon/broken.md", "references/prop_x/prop.json"]));
    assert.equal(chrome().includes("fy-iconbtn__dot"), false, "told");
    withState(withProblems([problems[2]!]));
    assert.equal(chrome().includes("fy-iconbtn__dot"), false, "a past version alone never lights it");
  });
});

describe("What's new (R-26)", () => {
  it("lists the bundled cards newest first, with the waiting update on top and its own controls", () => {
    __setReleasesForTest([
      card("0.5.41", "The conversation is the workspace", "2026-08-22"),
      card("0.5.47", "A world remembers why it was made", "2026-08-23", ["First.", "Second.", "Third."]),
    ]);
    const state = quiet();
    state.app.update = {
      status: "available",
      targetVersion: "0.5.50",
      progressPercent: null,
      flow: null,
      detail: null,
      releaseName: "v0.5.50 — the cut hears itself",
      releaseNotes: "The Cut plays its own audio back.\n\nAnd more.",
    };
    const html = render(state, "new");
    const at = (needle: string) => {
      const index = html.indexOf(needle);
      assert.ok(index >= 0, needle);
      return index;
    };
    assert.ok(at("Available") < at("the cut hears itself"), "the update leads");
    assert.equal(html.includes("v0.5.50 · v0.5.50"), false, "the release name does not repeat the version");
    assert.ok(html.includes("The Cut plays its own audio back."));
    assert.ok(html.includes(">Download<"), "the update's own control is on its card");
    assert.ok(at("the cut hears itself") < at("A world remembers why it was made"), "then the newest card");
    assert.ok(at("A world remembers why it was made") < at("The conversation is the workspace"), "then the one before");
    assert.ok(html.includes("Read all · 2 more"), "a long card shows its first paragraph and counts the rest");
    assert.ok(html.includes("/releases/tag/v0.5.47"), "GitHub is the release page");
    __setReleasesForTest(null);
    __setStateForTest(FIXTURE_STATE);
  });

  it("carries no scope line — releases have no world", () => {
    __setReleasesForTest([card("0.5.47", "Newest", "2026-08-23")]);
    const html = render(FIXTURE_STATE, "new");
    assert.equal(html.includes("all worlds"), false);
    __setReleasesForTest(null);
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("the spend alert is a queue entry (R-23)", () => {
  it("is an Inbox row whose one action opens Spend, and leaves when the status clears", async () => {
    const state = quiet();
    state.app.spend = {
      settings: { thresholdMicroUsd: 50_000_000, periodDays: 7 },
      rollingMicroUsd: 62_100_000,
      alerted: true,
      ledgerUnavailable: false,
    };
    const [entry] = computeNeedsYou(state);
    assert.equal(entry?.kind, "spend-over-threshold");
    assert.equal(entry?.urgency, 2, "beside blocked work, not above it");
    assert.deepEqual(entry?.actions, ["spend"]);
    const html = render(state, "inbox");
    assert.ok(html.includes("Over the spend alert"));
    assert.equal(html.includes("nothing is blocked"), false, "figures only; no reassurance on the row (turn 137)");
    withState(state);
    openActivityPanel("inbox");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        const spend = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Spend");
        assert.ok(spend);
        await act(async () => spend.click());
        assert.equal(container.querySelector(".fy-ap")?.getAttribute("data-tab"), "spend");
      },
    );
    state.app.spend = { ...state.app.spend, alerted: false, rollingMicroUsd: 1_000_000 };
    assert.equal(computeNeedsYou(state).length, 0, "derived: it leaves with the status, never by dismissal");
    __setStateForTest(FIXTURE_STATE);
  });

  it("an off threshold never alerts", () => {
    const state = quiet();
    state.app.spend = { settings: { thresholdMicroUsd: 0, periodDays: 7 }, rollingMicroUsd: 99, alerted: true, ledgerUnavailable: false };
    assert.equal(computeNeedsYou(state).length, 0);
  });
});

describe("the Inbox's order and its history (R-22)", () => {
  it("groups finished work by day and keeps the settled line when nothing runs or waits", (t) => {
    // Calendar days, not a 26-hour offset: that offset reaches two days back just after midnight.
    const today = new Date(2026, 8, 11, 0, 3);
    const yesterday = new Date(2026, 8, 10, 0, 3);
    t.mock.timers.enable({ apis: ["Date"], now: today });
    const state = quiet();
    state.app.jobs = [
      job({ id: "jb_01J8E0000000000000000000L2", status: "succeeded", error: null, updatedAt: today.toISOString(), createdAt: today.toISOString() }),
      job({ id: "jb_01J8E0000000000000000000L3", status: "succeeded", error: null, updatedAt: yesterday.toISOString(), createdAt: yesterday.toISOString() }),
    ];
    const html = render(state, "inbox");
    assert.ok(html.includes("Nothing running, nothing waiting on you"));
    assert.ok(html.indexOf("today") < html.indexOf("yesterday"), "newest day first");
    assert.ok(html.includes("Earlier · today"));
    __setStateForTest(FIXTURE_STATE);
  });

  it("keeps a result still being prepared, or one that could not be, out of Earlier (codex P2, PR 1087)", () => {
    const state = quiet();
    const preparing = job({ id: "jb_01J8E0000000000000000000L4", status: "succeeded", error: null, finalization: { status: "pending", error: null, updatedAt: TODAY } });
    state.app.jobs = [preparing];
    const running = render(state, "inbox");
    assert.ok(running.includes("preparing result"), "it is Running");
    assert.equal(running.includes("look ready"), false, "and not ready");
    const failed = job({ ...preparing, finalization: { status: "failed", error: "the file could not be filed", updatedAt: TODAY } });
    state.app.jobs = [failed];
    const attention = render(state, "inbox");
    assert.ok(attention.includes("result not saved"), "it is Needs you");
    assert.equal(attention.includes("look ready"), false);
    const done = job({ ...preparing, finalization: { status: "complete", error: null, updatedAt: TODAY } });
    state.app.jobs = [done];
    assert.ok(render(state, "inbox").includes("look ready"), "complete is history");
    __setStateForTest(FIXTURE_STATE);
  });

  it("puts Needs you before Running", () => {
    const state = structuredClone(FIXTURE_STATE);
    state.app.jobs = [job({ status: "running", error: null })];
    const html = render(state, "inbox");
    assert.ok(html.indexOf("Needs you") < html.indexOf("Running"), "opened to act, not to watch");
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("the compact job actions and the two-press delete (issue 1010)", () => {
  it("keeps inspection and the two-step deletion behind the compact job actions", async () => {
    const done = job({ status: "succeeded", error: null, target: { kind: "character-look", id: "maren-kest/look/1" } });
    const running = job({ ...done, id: "jb_01J8E0000000000000000000L2", status: "running" });
    withState({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, jobs: [running, done] } });
    const sent = capture();
    openActivityPanel("inbox");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        const button = (label: string) => {
          const found = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
            (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
          );
          assert.ok(found, label);
          return found;
        };
        const inspections = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="Provider calls"]')];
        assert.equal(inspections().length, 2, "running and completed jobs offer the same action");
        await act(async () => inspections()[0]!.click());
        assert.ok(sent.some((m) => m.kind === "list-provider-calls" && m.jobId === running.id));
        assert.ok(container.querySelector(".fy-ap__back"), "the calls take the body's place, with the way back in the header");
        await act(async () => leaveProviderCalls());
        const inspect = inspections()[1]!;
        assert.equal(inspect.getAttribute("data-tip"), "Provider calls");
        assert.ok(inspect.closest(".fy-ap__row"));
        await act(async () => inspect.click());
        assert.ok(sent.some((m) => m.kind === "list-provider-calls" && m.jobId === done.id));
        await act(async () => leaveProviderCalls());
        await act(async () => button("Delete").click());
        assert.ok(!sent.some((m) => m.kind === "delete-job"), "the icon only opens confirmation");
        assert.match(container.textContent!, /ledger entry and anything it produced stay/);
        await act(async () => button("Keep").click());
        assert.ok(!sent.some((m) => m.kind === "delete-job"), "cancelling sends nothing");
        await act(async () => button("Delete").click());
        await act(async () => button("Delete").click());
        assert.equal(sent.filter((m) => m.kind === "delete-job" && m.jobId === done.id).length, 1);
      },
    );
  });
});

describe("a failed job's recovery route on the row (issue 226)", () => {
  const rows = (jobs: Job[]) => render({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, jobs } }, "inbox");

  it("names work and models consistently without borrowing another world's entities (issue 1005)", () => {
    const state = structuredClone(FIXTURE_STATE);
    const production = state.world!.productions[0]!;
    const model = state.app.manifest!.models[0]!;
    const sessionId = "sess_01J8F3K2QW9VZX4N7M0RTYB6HZ";
    state.world!.benchSessions.push({ id: sessionId, title: "A storm over the harbour", mode: "image", updatedAt: TODAY, takeCount: 1, runningCount: 1, failedCount: 0, waitingCount: 0 });
    const bench = job({ target: { kind: "bench-take", id: `${sessionId}/tk_opaque` }, provider: model.provider, model: model.id, status: "running", error: null });
    state.app.jobs = [bench];
    assert.match(computeRunning(state)[0]!.title, /A storm over the harbour/);
    // A job's row is the one whose diagnostic names it; the needs-you rows above carry none.
    const rowOf = (html: string, id: string) =>
      [...parseHTML(html).document.querySelectorAll(".fy-ap__row")].find((row) =>
        row.querySelector(".fy-ap__rowtitle")?.getAttribute("title")?.includes(id),
      )!;
    const runningTitle = rowOf(render(state, "inbox"), bench.id).querySelector(".fy-ap__rowtitle")!;
    assert.ok(runningTitle.getAttribute("title")!.includes(bench.target.id!));
    assert.ok(runningTitle.getAttribute("title")!.includes(`${model.provider}/${model.id}`));
    const master = job({ target: { kind: "master-look", id: FIXTURE_WORLD_ID }, provider: model.provider, model: model.id });
    state.app.jobs = [master];
    const text = rowOf(render(state, "inbox"), master.id).textContent!;
    assert.match(text, /Master look/);
    assert.ok(text.includes("The Undersong"), "the place rides on the row (R-19)");
    assert.ok(text.includes(model.displayName));
    assert.ok(!text.includes(FIXTURE_WORLD_ID));
    const shot = job({ productionId: production.meta.id, target: { kind: "shot", id: orderedShots(production.scenes[0]!)[0]!.id } });
    assert.ok(activityJobLabels(state, shot).place.includes(production.meta.title));
    assert.ok(activityJobLabels(state, shot).place.includes(state.world!.meta.name));
    const other = { ...shot, worldId: "01J8F3K2QW9VZX4N7M0RTYB6HD" };
    assert.ok(!activityJobLabels(state, other).place.includes(production.meta.title));
    __setStateForTest(FIXTURE_STATE);
  });

  it("sends a failed character look to the looks screen, not to a production it does not have", () => {
    const html = rows([job({})]);
    assert.ok(html.includes("run it again from the looks screen"), "the row names where this one came from");
    assert.equal(html.includes("production's dispatch dialog"), false);
  });

  it("still sends production work to its production's dispatch dialog", () => {
    const html = rows([job({ productionId: "saltlight", target: { kind: "shot", id: "sh_12", coversShots: ["sh_12"] } })]);
    assert.ok(html.includes("run it again from its production's dispatch dialog"));
  });

  it("offers the destination as a control, so the row is not a dead end", () => {
    for (const [failed, label] of [
      [job({}), "Looks"],
      [job({ target: { kind: "main-photo-candidate", id: "maren-kest/g/2" } }), "Main photo"],
      [job({ target: { kind: "character-sheet", id: "maren-kest/g" } }), "Character sheet"],
    ] as const) {
      assert.ok(rows([failed]).includes(`>${label}</button>`), `${label} is a button on the row`);
    }
  });

  it("says nothing about where rather than naming somewhere wrong", () => {
    const html = rows([job({ target: { kind: "extraction", id: "af_1" } })]);
    assert.ok(html.includes("run it again from wherever you started it"));
    assert.equal(html.includes("dispatch dialog"), false);
  });

  it("leaves succeeded work alone — a retry line belongs to a failure", () => {
    assert.equal(rows([job({ status: "succeeded", error: null })]).includes("run it again"), false);
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("a failed job its provider accepted is asked about again (issue 3397)", () => {
  // Board 4 on 2026-11-30: accepted and charged by Higgsfield, failed on a status word the client did
  // not know, and made by Higgsfield with nothing in the Studio watching it.
  const board = job({
    provider: "higgsfield",
    model: "wan3_0",
    capability: "video",
    productionId: "saltlight",
    target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12"] },
    providerJobId: "90b708f8",
    providerResultKind: "remote",
    error: 'higgsfield: unexpected status "waiting"',
  });

  it("offers Check again before the way to run it again, and sends only the ask", async () => {
    withState({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, jobs: [board] } });
    const sent = capture();
    openActivityPanel("inbox");
    await mounted(
      <MemoryRouter>
        <ActivityPanel />
      </MemoryRouter>,
      async (container) => {
        const check = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Check again");
        assert.ok(check, "the failed board's row offers Check again");
        const text = container.textContent!;
        assert.ok(text.indexOf("Check again") < text.indexOf("run it again"), "the free read comes before the paid run again");
        await act(async () => check.click());
        assert.deepEqual(sent.filter((m) => m.kind === "recover-failed-job"), [{ kind: "recover-failed-job", jobId: board.id }]);
        assert.ok(!sent.some((m) => m.kind === "resolve-held-job"), "nothing is sent again");
      },
    );
  });

  it("is not offered where nothing was accepted, or where the provider cannot answer for a job by its id", () => {
    const failures: Job[] = [
      { ...board, providerJobId: null },
      { ...board, provider: "openai", model: "gpt-image-2" },
      { ...board, providerResultKind: "inline" },
    ];
    for (const failed of failures) {
      const html = render({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, jobs: [failed] } }, "inbox");
      assert.ok(html.includes("run it again"), "the failed row is drawn");
      assert.equal(html.includes("Check again"), false);
    }
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("spend obeys the panel's scope (issue 305 §8)", () => {
  const RECENT = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const OTHER_WORLD_ID = "01J8E9000000000000000000W2";
  const GENESIS_ID = "gen-undersong";
  const OTHER_GENESIS_ID = "gen-elsewhere";
  const BUILD: FoundingBuildState = {
    buildId: "fb_01J8E0000000000000000000B1",
    worldId: FIXTURE_WORLD_ID,
    genesisId: GENESIS_ID,
    worldName: "The Undersong",
    status: "completed",
    stages: (["understanding", "shaping", "creating", "forging", "finalizing"] as const).map((id) => ({ id, label: id, state: "complete" as const })),
    progress: { terminal: 1, authorized: 1 },
    working: [],
    items: [],
    shortfall: null,
    noticeDismissed: true,
    capMicroUsd: 5_000_000,
    estimatedSpendMicroUsd: 1_000_000,
  };
  const entry = (overrides: Partial<LedgerEntry>): LedgerEntry => ({
    ts: RECENT,
    worldId: FIXTURE_WORLD_ID,
    jobId: "jb_01J8E0000000000000000000K1",
    provider: "fal",
    model: "seedance-2.0",
    outcome: "succeeded",
    estimatedMicroUsd: 250_000,
    actualMicroUsd: 250_000,
    actualSource: "provider-reported",
    ...overrides,
  });
  const spend = (ledger: LedgerEntry[], extra: Partial<ClientState["app"]> = { builds: [BUILD] }) =>
    render({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, ledger, ...extra } }, "spend");

  it("counts the active world's entries and leaves another world's money out of the total", () => {
    const html = spend([
      entry({ actualMicroUsd: 250_000 }),
      entry({ jobId: "jb_01J8E0000000000000000000K2", worldId: OTHER_WORLD_ID, provider: "openai", model: "gpt-image-2", actualMicroUsd: 4_000_000 }),
    ]);
    assert.ok(html.includes("$0.25"), "the total is this world's $0.25");
    assert.equal(html.includes("$4.25"), false);
    assert.equal(html.includes("openai"), false, "the other world's provider is not a bar on this world's spend");
  });

  it("counts a bench take, which is world-owned without belonging to a production", () => {
    assert.ok(spend([entry({ productionId: undefined, actualMicroUsd: 250_000 })]).includes("$0.25"));
  });

  it("shows nothing spent when this world's work is all in another world's ledger", () => {
    assert.ok(spend([entry({ worldId: OTHER_WORLD_ID, actualMicroUsd: 4_000_000 })]).includes("$0.00"));
  });

  it("counts the founding preview this world was made from, which the ledger holds under its genesis", () => {
    const html = spend([entry({ actualMicroUsd: 250_000 }), entry({ jobId: "jb_01J8E0000000000000000000K3", worldId: GENESIS_ID, actualMicroUsd: 1_000_000 })]);
    assert.ok(html.includes("$1.25"));
  });

  it("does not claim another world's founding preview", () => {
    assert.ok(spend([entry({ jobId: "jb_01J8E0000000000000000000K4", worldId: OTHER_GENESIS_ID, actualMicroUsd: 1_000_000 })]).includes("$0.00"));
  });

  it("keeps the founding preview through the world→genesis mapping once the build is forgotten (issue 531)", () => {
    const paid = entry({ jobId: "jb_01J8E0000000000000000000K3", worldId: GENESIS_ID, actualMicroUsd: 1_000_000 });
    assert.match(spend([paid], { builds: [], worldGenesis: { [FIXTURE_WORLD_ID]: GENESIS_ID } }), /\$1\.00/);
    const elsewhere = entry({ jobId: "jb_01J8E0000000000000000000K4", worldId: OTHER_GENESIS_ID, actualMicroUsd: 1_000_000 });
    assert.doesNotMatch(
      spend([elsewhere], { builds: [], worldGenesis: { [FIXTURE_WORLD_ID]: GENESIS_ID, [OTHER_WORLD_ID]: OTHER_GENESIS_ID } }),
      /\$1\.00/,
    );
    __setStateForTest(FIXTURE_STATE);
  });
});

describe("spend states a failed ledger read (SPEC-032 R-13)", () => {
  const RECENT = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const entry = (): LedgerEntry => ({
    ts: RECENT,
    worldId: FIXTURE_WORLD_ID,
    jobId: "jb_01J8E0000000000000000000K1",
    provider: "fal",
    model: "seedance-2.0",
    outcome: "succeeded",
    estimatedMicroUsd: 250_000,
    actualMicroUsd: 250_000,
    actualSource: "provider-reported",
  });
  const unavailableSpend = (ledgerUnavailable: boolean) => ({
    settings: { thresholdMicroUsd: 50_000_000, periodDays: 7 },
    rollingMicroUsd: 0,
    alerted: false,
    ledgerUnavailable,
  });
  const spend = (over: Partial<ClientState["app"]>) => render({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, ...over } }, "spend");

  it("an unreadable ledger caveats the total and the alert row", () => {
    const html = spend({ ledger: [], ledgerUnavailable: true, spend: unavailableSpend(true) });
    assert.ok(html.includes("ledger could not be read"));
    assert.equal(html.includes("provider-reported"), false);
    assert.ok(html.includes("not evaluated"));
  });

  it("a merely empty ledger renders exactly as before — absence is not failure", () => {
    const html = spend({ ledger: [], ledgerUnavailable: false, spend: unavailableSpend(false) });
    assert.ok(html.includes("$0.00"));
    assert.equal(html.includes("ledger could not be read"), false);
    assert.equal(html.includes("not evaluated"), false);
    assert.ok(html.includes("Alert at"));
    assert.ok(html.includes("Hear asks above $0.50"), "Hear's one-press limit is said where it can be seen (issue 1888)");
  });

  it("entries appended after a failed seed keep their figure, under the caveat", () => {
    const html = spend({ ledger: [entry()], ledgerUnavailable: true, spend: unavailableSpend(true) });
    assert.ok(html.includes("$0.25"));
    assert.ok(html.includes("ledger could not be read"));
  });

  it("an off threshold stays off", () => {
    const html = spend({ ledger: [], ledgerUnavailable: true, spend: { ...unavailableSpend(true), settings: { thresholdMicroUsd: 0, periodDays: 7 } } });
    assert.ok(html.includes("· off"));
    assert.equal(html.includes("not evaluated"), false);
  });

  it("states a fired alert even when a later read failed", () => {
    const html = spend({ ledger: [], ledgerUnavailable: true, spend: { ...unavailableSpend(true), rollingMicroUsd: 60_000_000, alerted: true } });
    assert.ok(html.includes("Over the threshold"));
    assert.equal(html.includes("not evaluated"), false);
    __setStateForTest(FIXTURE_STATE);
  });
});
