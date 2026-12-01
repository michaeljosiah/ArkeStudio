import {
  applyClientStateEvent,
  IDLE_UPDATE_STATE,
  SIGNED_OUT,
  PAID_PLANS,
  vendorAuthUnavailable,
  type AppHealth,
  type ClientState,
  type DomainEvent,
  type HealthComponent,
  type WorldBundle,
  type WorldSummary,
} from "@arke-studio/contracts";

/**
 * Folds world state and events into the shape the client renders (SPEC-001 §2.6). Pure state
 * container: validation happens at the boundaries (transport out, provider in), never here.
 */
export class ReadModel {
  private state: ClientState;

  constructor(appVersion: string) {
    const unavailable = { status: "unavailable" as const, reason: "not started" };
    this.state = {
      app: {
        version: appVersion,
        health: {
          coordinator: { status: "starting" },
          harness: unavailable,
          voice: unavailable,
        },
        jobs: [],
        builds: [],
        worldGenesis: {},
        ledger: [],
        ledgerUnavailable: false,
        providers: [],
        providerTools: [],
        vendorAuth: vendorAuthUnavailable("the harness has not started"),
        manifest: null,
        routing: { defaults: {}, faults: [] },
        models: { disabled: [] },
        presets: [],
        spend: null,
        backgroundNotifications: "issues-only",
        activitySeen: { inboxSeenAt: null, whatsNewSeenVersion: null },
        account: SIGNED_OUT,
        research: { web: false },
        narrator: null,
        providerPlans: PAID_PLANS,
        appearance: { theme: "system" },
        runtime: null,
        harness: null,
        comfyui: null,
        voiceRuntime: null,
        drift: [],
        agents: [],
        harnessModels: [],
        harnessModelStatus: { status: "idle" },
        harnessInfo: null,
        queues: [],
        setup: null,
        update: IDLE_UPDATE_STATE,
        env: null,
        sampleWorld: { available: false, installing: false, note: null },
      },
      worlds: [],
      world: null,
      worldOpenFailure: null,
      worldOpening: null,
      worldChat: null,
      bench: null,
      // Always empty here, and filled on the way out by the coordinator, which is the only thing
      // holding the running sessions (issue 239).
      authoringRuns: [],
      frameRuns: [],
    };
  }

  /** Seed the app-config slice at start-up (SPEC-008): manifest, providers, routing, spend. */
  seedAppConfig(
    config: Partial<
      Pick<
        ClientState["app"],
        | "manifest"
        | "onboarding"
        | "providers"
        | "providerTools"
        | "routing"
        | "models"
        | "presets"
        | "spend"
        | "promptTools"
        | "backgroundNotifications"
        | "activitySeen"
        | "account"
        | "research"
        | "imageInspection"
        | "appearance"
        | "narrator"
        | "providerPlans"
        | "localSampling"
        | "runtime"
        | "drift"
        | "harnessInfo"
      >
    >,
  ): void {
    this.state = { ...this.state, app: { ...this.state.app, ...config } };
  }

  /** Local-runtime setup progress, kept so a client that connects mid-download sees it. */
  setSetup(setup: NonNullable<ClientState["app"]["setup"]>): void {
    this.state = { ...this.state, app: { ...this.state.app, setup } };
  }

  /** The one-shot environment verification, kept so late-joining clients still see it. */
  setEnv(env: NonNullable<ClientState["app"]["env"]>): void {
    this.state = { ...this.state, app: { ...this.state.app, env } };
  }

  /** Whether this build has a sample world, and how the last install of it went. */
  setSampleWorld(patch: Partial<ClientState["app"]["sampleWorld"]>): void {
    const sampleWorld = { ...this.state.app.sampleWorld, ...patch };
    this.state = { ...this.state, app: { ...this.state.app, sampleWorld } };
  }

  /** The roster as it will run, and what the harness says it can run. */
  setAgents(agents: ClientState["app"]["agents"]): void {
    this.state = { ...this.state, app: { ...this.state.app, agents } };
  }

  setHarnessModels(
    harnessModels: ClientState["app"]["harnessModels"],
    harnessModelStatus: ClientState["app"]["harnessModelStatus"] = { status: "ready" },
  ): void {
    this.state = { ...this.state, app: { ...this.state.app, harnessModels, harnessModelStatus } };
  }

  getState(): ClientState {
    return this.state;
  }

  setWorlds(worlds: WorldSummary[]): void {
    this.state = { ...this.state, worlds };
  }

  setWorld(world: WorldBundle | null): void {
    // Closing or switching worlds drops the open conversation with it: a transcript belongs to
    // the world it was about, and leaving one behind would show it under the next world opened.
    // The open bench session goes the same way, for the same reason (issue 305).
    /*
     * A refusal is settled by *its own* world opening, and by nothing else (issue 571, Codex
     * round 2).
     *
     * Clearing on any world at all looked right and was not: an unknown id refused while another
     * world stays open leaves that world being refreshed constantly — a media backfill, an
     * adopted Bible edit — and each refresh came through here and wiped the refusal for a world
     * that still had not opened. The route for it then fell back to the loader for good, because
     * `useOpenWorldGuard` sees an unchanged route, connection and open-world id, so its effect
     * never runs again and nothing re-asks.
     */
    const settled = world !== null && this.state.worldOpenFailure?.worldId === world.meta.worldId;
    const sameWorld = world !== null && this.state.world?.meta.worldId === world.meta.worldId;
    this.state = {
      ...this.state,
      world,
      worldOpenFailure: settled ? null : this.state.worldOpenFailure,
      worldChat: world === null ? null : this.state.worldChat,
      bench: world === null ? null : this.state.bench,
      frameRuns: sameWorld ? this.state.frameRuns : [],
      stageConstructionRequests: sameWorld ? this.state.stageConstructionRequests : [],
      stagePlayblastRequests: sameWorld ? this.state.stagePlayblastRequests : [],
      stageReviews: sameWorld ? this.state.stageReviews : [],
    };
  }

  setFrameRuns(frameRuns: ClientState["frameRuns"]): void {
    this.state = { ...this.state, frameRuns };
  }

  /**
   * A world was asked for and did not open (issue 571). Recorded beside `world` rather than
   * left to the event alone, because the client's request carries no correlation and its
   * loader has nothing else to end on.
   */
  setWorldOpenFailure(failure: ClientState["worldOpenFailure"]): void {
    this.state = { ...this.state, worldOpenFailure: failure };
  }

  /**
   * End the wait for a world's open that ended without saying so (issue 3386): one that stopped
   * part-way because the coordinator was stopping or its store was closed under it. Its events
   * end it otherwise. Says whether there was a wait to end, so the caller knows to tell windows.
   */
  endWorldOpening(worldId: string): boolean {
    if (this.state.worldOpening?.worldId !== worldId) return false;
    this.state = { ...this.state, worldOpening: null };
    return true;
  }

  /**
   * Conversation rows, without re-reading the world.
   *
   * `.conversations` is excluded from the watcher on purpose — a transcript is not world state and
   * must not trigger a rescan — which means nothing else notices when a conversation is created,
   * renamed, closed or reopened. This is how those changes reach the screen.
   */
  setConversations(conversations: NonNullable<ClientState["world"]>["conversations"]): void {
    if (!this.state.world) return;
    this.state = { ...this.state, world: { ...this.state.world, conversations } };
  }

  setWorldChat(worldChat: ClientState["worldChat"]): void {
    this.state = { ...this.state, worldChat };
  }

  setStageConstructionRequests(requests: NonNullable<ClientState["stageConstructionRequests"]>): void {
    this.state = { ...this.state, stageConstructionRequests: requests.filter(request => request.worldId === this.state.world?.meta.worldId) };
  }
  setStagePlayblastRequests(requests: NonNullable<ClientState["stagePlayblastRequests"]>): void {
    this.state = { ...this.state, stagePlayblastRequests: requests.filter((request) => request.worldId === this.state.world?.meta.worldId) };
  }
  setStageReviews(reviews: NonNullable<ClientState["stageReviews"]>): void {
    this.state = { ...this.state, stageReviews: reviews.filter(review => review.worldId === this.state.world?.meta.worldId) };
  }

  setBench(bench: ClientState["bench"]): void {
    this.state = { ...this.state, bench };
  }

  /** Session rows without a rescan — `.sessions` is watcher-ignored, like `.conversations`. */
  setBenchSessions(benchSessions: NonNullable<ClientState["world"]>["benchSessions"]): void {
    if (!this.state.world) return;
    this.state = { ...this.state, world: { ...this.state.world, benchSessions } };
  }

  setHealth(component: HealthComponent, health: AppHealth[HealthComponent]): void {
    this.state = {
      ...this.state,
      app: { ...this.state.app, health: { ...this.state.app.health, [component]: health } },
    };
  }

  seedJobs(jobs: ClientState["app"]["jobs"]): void {
    this.state = { ...this.state, app: { ...this.state.app, jobs } };
  }

  /** Founding builds known at startup (SPEC-031 R-33); later changes fold from build.state. */
  setBuilds(builds: ClientState["app"]["builds"]): void {
    this.state = { ...this.state, app: { ...this.state.app, builds } };
  }

  /** Which genesis founded each world (issue 531) — kept apart from `builds`, which is activity and is pruned. */
  setWorldGenesis(worldGenesis: ClientState["app"]["worldGenesis"]): void {
    this.state = { ...this.state, app: { ...this.state.app, worldGenesis } };
  }

  /**
   * Seed the ledger read at start-up — and whether that read failed, which is a published fact
   * (SPEC-032 R-21): folded into an empty array, an unreadable ledger reads as a clean one.
   */
  seedLedger(ledger: ClientState["app"]["ledger"], unavailable: boolean): void {
    this.state = { ...this.state, app: { ...this.state.app, ledger, ledgerUnavailable: unavailable } };
  }

  /** Fold one domain event. Unknown-to-this-fold events are deliberate no-ops. */
  apply(event: DomainEvent): void {
    // The events the client folds too are applied by the one shared fold (issue 2799); the arms
    // below are the read model's own: the world list, export reads and genesis bookkeeping.
    const shared = applyClientStateEvent(this.state, event);
    if (shared !== null) {
      this.state = shared;
      return;
    }
    switch (event.type) {
      case "voice.audio":
      case "voice.assignment-result":
        return;
      case "queue.reconciled":
      case "queue.enqueue-result":
        // A report, not state: the Activity screen shows it transiently; jobs carry the truth.
        return;
      case "production.frame-run-quote":
      case "production.frame-run-start-result":
        return;
      case "conversation-action.decision-result":
      case "proposal.staged":
      case "proposal.resolved":
      case "proposal.blocked":
      case "main-photo.acceptance":
      case "reference.look-renamed":
      case "authoring.progress":
      case "authoring.status":
      case "permission.pending":
      case "permission.settled":
      case "canon.answer":
      case "canon.search":
      case "canon.refs":
      case "sheet.refs":
      case "voice.candidates":
      case "voice.preview":
      case "dictation.result":
      case "export.progress":
      case "import.report":
      case "artifact.notice":
      case "env.check":
      case "diagnostics.ready":
      case "bench.reference-used":
        // Signals only in SPEC-001: the bundle arrives via a fresh snapshot, and proposals
        // are static fixtures until the gate lands in SPEC-004.
        return;
    }
  }
}
