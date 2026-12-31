import { GlobalChatProvider } from "./components/global-chat.js";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { isSettingsPath, rememberSettingsReturn, settingsReturnPath } from "./lib/settings-return.js";
import { SessionRefusal, ShellChrome, WorldPickerScreen } from "./screens/shell.js";
import { StartupScreen } from "./screens/launch.js";

import { QueueToaster } from "./components/queue-toaster.js";
import { ActivityPanel } from "./components/activity-panel.js";
import { useSystemPanel } from "./lib/system-panel.js";
import { openActivityPanel, openActivityPanelOnArrival } from "./lib/activity-panel.js";
import { ImageContextMenu } from "./components/image-context-menu.js";
import { UpdateAnnouncement } from "./components/update-announcement.js";
import { PairingPrompt } from "./components/pairing-prompt.js";
import { PlayerDock } from "./components/player.js";
import { useThemePreference } from "./lib/theme.js";
import { dismissPlayback } from "./lib/audio.js";
import { replyToPermission, usePermissions, useUpdateStatus } from "./lib/store.js";
import { Button, Callout } from "./components/ui.js";
import { RouteErrorBoundary } from "./components/route-error-boundary.js";
import { Loading } from "./components/loading.js";
import { preloadable, preloadScreens } from "./lib/preloadable.js";
// The System status sheet is requested explicitly; keep its diagnostics and storage UI
// out of launch, then preserve a mounted sheet once first used.
const SystemPanel = lazy(() => import("./components/system-panel.js").then(module => ({ default: module.SystemPanel })));
function DeferredSystemPanel() {
  const open = useSystemPanel();
  const [used, setUsed] = useState(false);
  useEffect(() => { if (open) setUsed(true); }, [open]);
  return open || used ? <Suspense fallback={null}><SystemPanel /></Suspense> : null;
}

// Every screen but the first is its own chunk, loaded when its route is reached or after
// start-up (issue 2797); the start-up script carries the shell and the launch screen.
const NewWorldScreen = preloadable(() => import("./screens/new-world.js").then((m) => m.NewWorldScreen));
const ProductionSetupScreen = preloadable(() => import("./screens/production-setup.js").then((m) => m.ProductionSetupScreen));
const PublicationsScreen = preloadable(() => import("./screens/publications.js").then((m) => m.PublicationsScreen));
const ProductionNarrativeScreen = preloadable(() => import("./screens/production-narrative.js").then((m) => m.ProductionNarrativeScreen));
const ProductionArtifactsScreen = preloadable(() => import("./screens/production-artifacts.js").then((m) => m.ProductionArtifactsScreen));
const loadSettings = () => import("./screens/settings.js");
const SettingsLayout = preloadable(() => loadSettings().then((m) => m.SettingsLayout));
const SettingsIndex = preloadable(() => loadSettings().then((m) => m.SettingsIndex));
const SettingsAboutScreen = preloadable(() => loadSettings().then((m) => m.SettingsAboutScreen));
const SettingsAppearanceScreen = preloadable(() => loadSettings().then((m) => m.SettingsAppearanceScreen));
const SettingsHarnessScreen = preloadable(() => loadSettings().then((m) => m.SettingsHarnessScreen));
const SettingsNotificationsScreen = preloadable(() => loadSettings().then((m) => m.SettingsNotificationsScreen));
const SettingsSampleWorldScreen = preloadable(() => loadSettings().then((m) => m.SettingsSampleWorldScreen));
const SettingsSignInScreen = preloadable(() => loadSettings().then((m) => m.SettingsSignInScreen));
const SettingsGeneralScreen = preloadable(() => loadSettings().then((m) => m.SettingsGeneralScreen));
const SettingsDownloadsScreen = preloadable(() => import("./screens/settings-downloads.js").then((m) => m.SettingsDownloadsScreen));
const SettingsRemoteAccessScreen = preloadable(() => import("./screens/settings-remote-access.js").then((m) => m.SettingsRemoteAccessScreen));
const SettingsYourAgentsScreen = preloadable(() => import("./screens/settings-your-agents.js").then((m) => m.SettingsYourAgentsScreen));
const SettingsExtensionsScreen = preloadable(() => import("./screens/settings-extensions.js").then((m) => m.SettingsExtensionsScreen));
const SettingsDiagnosticsScreen = preloadable(() => import("./screens/settings-diagnostics.js").then((m) => m.SettingsDiagnosticsScreen));
const SettingsModelsScreen = preloadable(() => import("./screens/settings-models.js").then((m) => m.SettingsModelsScreen));
const SettingsProvidersScreen = preloadable(() => import("./screens/settings-providers.js").then((m) => m.SettingsProvidersScreen));
const BuildingScreen = preloadable(() => import("./screens/building.js").then((m) => m.BuildingScreen));
const ArtDirectionProposalScreen = preloadable(() => import("./screens/art-direction.js").then((m) => m.ArtDirectionProposalScreen));
const ArtDirectionScreen = preloadable(() => import("./screens/art-direction.js").then((m) => m.ArtDirectionScreen));
const BenchScreen = preloadable(() => import("./screens/bench.js").then((m) => m.BenchScreen));
const BibleScreen = preloadable(() => import("./screens/bible.js").then((m) => m.BibleScreen));
const ProposalsScreen = preloadable(() => import("./screens/proposals.js").then((m) => m.ProposalsScreen));
const WorldChatScreen = preloadable(() => import("./screens/world-chat.js").then((m) => m.WorldChatScreen));
const CharacterLooksScreen = preloadable(() => import("./screens/character-reference.js").then((m) => m.CharacterLooksScreen));
const CharacterReferenceScreen = preloadable(() => import("./screens/character-reference.js").then((m) => m.CharacterReferenceScreen));
const GenerateCharacterSheetScreen = preloadable(() => import("./screens/character-reference.js").then((m) => m.GenerateCharacterSheetScreen));
const ReplaceMainPhotoScreen = preloadable(() => import("./screens/character-reference.js").then((m) => m.ReplaceMainPhotoScreen));
const CharacterVoiceScreen = preloadable(() => import("./screens/character-voice.js").then((m) => m.CharacterVoiceScreen));
const LocationReferenceScreen = preloadable(() => import("./screens/location-reference.js").then((m) => m.LocationReferenceScreen));
const LocationPlanScreen = preloadable(() => import("./screens/location-plan.js").then((m) => m.LocationPlanScreen));
const PropDetailScreen = preloadable(() => import("./screens/props.js").then((m) => m.PropDetailScreen));
const PropsScreen = preloadable(() => import("./screens/props.js").then((m) => m.PropsScreen));
const GuideScreen = preloadable(() => import("./screens/world-guide.js").then((m) => m.GuideScreen));
const ArtifactsScreen = preloadable(() => import("./screens/world-artifacts.js").then((m) => m.ArtifactsScreen));
const CanonEntryScreen = preloadable(() => import("./screens/world-canon.js").then((m) => m.CanonEntryScreen));
const CanonScreen = preloadable(() => import("./screens/world-canon.js").then((m) => m.CanonScreen));
const CanonThreadScreen = preloadable(() => import("./screens/world-canon.js").then((m) => m.CanonThreadScreen));
const CastScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.CastScreen));
const CharacterDetailScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.CharacterDetailScreen));
const CharacterEditScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.CharacterEditScreen));
const FactionEditScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.FactionEditScreen));
const FactionsScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.FactionsScreen));
const LocationDetailScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.LocationDetailScreen));
const LocationEditScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.LocationEditScreen));
const LocationsScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.LocationsScreen));
const NewCanonScreen = preloadable(() => import("./screens/world-canon.js").then((m) => m.NewCanonScreen));
const NewCharacterScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.NewCharacterScreen));
const NewLocationScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.NewLocationScreen));
const NewFactionScreen = preloadable(() => import("./screens/world-sheets.js").then((m) => m.NewFactionScreen));
const NewProductionScreen = preloadable(() => import("./screens/world-productions.js").then((m) => m.NewProductionScreen));
const ProductionsScreen = preloadable(() => import("./screens/world-productions.js").then((m) => m.ProductionsScreen));
const WorldLayout = preloadable(() => import("./screens/world.js").then((m) => m.WorldLayout));
const WorldOverviewScreen = preloadable(() => import("./screens/world.js").then((m) => m.WorldOverviewScreen));
const EpisodeChatScreen = preloadable(() => import("./screens/development.js").then((m) => m.EpisodeChatScreen));
const EpisodeDetailScreen = preloadable(() => import("./screens/development.js").then((m) => m.EpisodeDetailScreen));
const ChapterTreeScreen = preloadable(() => import("./screens/production-story.js").then((m) => m.ChapterTreeScreen));
const SceneDetailScreen = preloadable(() => import("./screens/production-story.js").then((m) => m.SceneDetailScreen));
const ScenesScreen = preloadable(() => import("./screens/production-story.js").then((m) => m.ScenesScreen));
const StoryScreen = preloadable(() => import("./screens/production-story.js").then((m) => m.StoryScreen));
const AudiobookScreen = preloadable(() => import("./screens/audiobook.js").then((m) => m.AudiobookScreen));
const ComicPagesScreen = preloadable(() => import("./screens/comic-pages.js").then((m) => m.ComicPagesScreen));
const CutScreen = preloadable(() => import("./screens/cut.js").then((m) => m.CutScreen));
const GenerateScreen = preloadable(() => import("./screens/production-generate.js").then((m) => m.GenerateScreen));
const VoiceLineDialogScreen = preloadable(() => import("./screens/production-voice-line.js").then((m) => m.VoiceLineDialogScreen));
const ProductionCastScreen = preloadable(() => import("./screens/production-cast.js").then((m) => m.ProductionCastScreen));
const ProductionPublishScreen = preloadable(() => import("./screens/production-publish.js").then((m) => m.ProductionPublishScreen));
const ProductionHomeScreen = preloadable(() => import("./screens/production-dashboard.js").then((m) => m.ProductionHomeScreen));
const ProductionLayout = preloadable(() => import("./screens/production-shell.js").then((m) => m.ProductionLayout));
const ProductionChatScreen = preloadable(() => import("./screens/production-shell.js").then((m) => m.ProductionChatScreen));
const ChapterScreen = preloadable(() => import("./screens/chapter-workspace.js").then((m) => m.ChapterScreen));
const EpisodeScriptScreen = preloadable(() => import("./screens/episode-script.js").then((m) => m.EpisodeScriptScreen));
const DramaAdaptationScreen = preloadable(() => import("./screens/drama-adaptation.js").then((m) => m.DramaAdaptationScreen));
const ShotPage = preloadable(() => import("./screens/scene-workspace/shot-page.js").then((m) => m.ShotPage));
const StoryStructureScreen = preloadable(() => import("./screens/development.js").then((m) => m.StoryStructureScreen));
const BranchMapScreen = preloadable(() => import("./screens/branch-map.js").then((m) => m.BranchMapScreen));
const SettingsAdaptersScreen = preloadable(() => import("./screens/settings-adapters.js").then((m) => m.SettingsAdaptersScreen));
const OnboardingScreen = preloadable(() => import("./screens/onboarding.js").then((m) => m.OnboardingScreen));
// `renderToString` cannot wait for a lazy screen, and the tests render App with it. Outside a Vite
// build, where `import.meta.env` is absent, every screen loads before App is ready, so they draw
// what the browser draws once a screen has arrived.
if (import.meta.env === undefined) await preloadScreens();


export function PermissionBackstops() {
  const permissions = Object.entries(usePermissions());
  if (permissions.length === 0) return null;
  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        position: "fixed",
        top: "var(--space-4)",
        right: "var(--space-4)",
        zIndex: 80,
        maxWidth: 520,
        maxHeight: "calc(100vh - var(--space-8))",
        overflowY: "auto",
      }}
    >
      {permissions.map(([id, permission]) => (
        <Callout key={id} tone="warning" title="The drafting agent is asking permission">
          {permission.description}. This is the backstop, not the gate. Nothing lands in a world without your accept.
          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", marginTop: "var(--space-2)" }}>
            <Button variant="primary" onClick={() => replyToPermission(id, "once")}>Allow once</Button>
            {permission.rememberable ? (
              <Button onClick={() => replyToPermission(id, "always")}>Always allow</Button>
            ) : null}
            <Button variant="ghost" onClick={() => replyToPermission(id, "reject")}>Reject</Button>
          </div>
        </Callout>
      ))}
    </div>
  );
}

/**
 * `/activity` no longer renders a page (design turn 136, SPEC-014 R-20). Old links, the desktop's
 * notification click of earlier builds and any bookmark still land: on Home, with the panel open
 * on the Inbox. The panel opens once the redirect has landed, so it opens over the screen it will
 * stay on rather than over the redirect it would otherwise close on.
 */
export function ActivityRoute() {
  const navigate = useNavigate();
  useEffect(() => {
    openActivityPanelOnArrival("inbox");
    navigate("/worlds", { replace: true });
  }, [navigate]);
  return null;
}

export function UpdateTransition() {
  const update = useUpdateStatus();
  if (update?.status !== "shutting-down" && update?.status !== "installing") return null;
  return (
    <div className="fy-update-transition" role="dialog" aria-modal="true" aria-labelledby="update-title">
      <div className="fy-update-transition__panel">
        <div className="fy-update-transition__pulse" aria-hidden="true" />
        <h1 id="update-title">Finishing local work...</h1>
        <p>{update.flow === null ? (update.detail ?? "Arke Studio will close.")
          : `Arke Studio will install the update and ${update.flow === "restart" ? "reopen" : "remain closed"}.`}</p>
      </div>
    </div>
  );
}

export function retiredDispatchPath(sceneId: string | null): string {
  return sceneId === null ? "../generate" : `../scenes/${encodeURIComponent(sceneId)}`;
}

function RetiredDispatchRoute() {
  const [searchParams] = useSearchParams();
  return <Navigate to={retiredDispatchPath(searchParams.get("scene"))} replace />;
}

export function retiredSceneChatPath(worldId: string, productionId: string, sceneId: string, shotId: string | null = null): string {
  return `/w/${encodeURIComponent(worldId)}/p/${encodeURIComponent(productionId)}/scenes/${encodeURIComponent(sceneId)}${
    shotId === null ? "" : `?shot=${encodeURIComponent(shotId)}`
  }`;
}

function RetiredSceneChatRoute() {
  const { worldId, prodId, sceneId } = useParams();
  const [searchParams] = useSearchParams();
  if (worldId === undefined || prodId === undefined || sceneId === undefined) return <Navigate to="../scenes" replace />;
  return <Navigate to={retiredSceneChatPath(worldId, prodId, sceneId, searchParams.get("shot"))} replace />;
}

/**
 * Settings, as a sheet over the screen it was opened from (design turn 150; SPEC-042 R-5 amended).
 *
 * The routes are the page's, unchanged — every link, remedy and bookmark written against
 * `/settings/<tab>` still lands — but they render in their own tree, against the real address,
 * while the screen tree below renders the route the gear remembered (SPEC-042 R-6). That is the
 * one thing the old panel never did: the screen you left stays mounted behind the scrim, and
 * Escape, the scrim and the close put you back on it without a remount.
 */
function SettingsRoutes() {
  return (
    <Routes>
      <Route path="/settings" element={<SettingsLayout />}>
        <Route index element={<SettingsIndex />} />
        <Route path="providers" element={<SettingsProvidersScreen />} />
        {/* Every model, cloud and local, under the kind it makes (SPEC-042 R-1). Providers
            keeps the credential; this is where the switch is. */}
        <Route path="models" element={<SettingsModelsScreen />} />
        <Route path="adapters" element={<SettingsAdaptersScreen />} />
        <Route path="sign-in" element={<SettingsSignInScreen />} />
        <Route path="appearance" element={<SettingsAppearanceScreen />} />
        <Route path="notifications" element={<SettingsNotificationsScreen />} />
        <Route path="downloads" element={<SettingsDownloadsScreen />} />
        {/* Local runtime became two screens, and then those two became one pane of Providers
            (SPEC-034 R-5). Every address on the way answers, so a link, a bookmark or a
            remedy written against any of them lands where its content went. */}
        <Route path="local-runtime" element={<Navigate to="/settings/providers" replace />} />
        <Route path="local-ai" element={<Navigate to="/settings/providers" replace />} />
        <Route path="engines" element={<Navigate to="/settings/providers" replace />} />
        <Route path="harness" element={<SettingsHarnessScreen />} />
        {/* Settings › Agents folded into Who does what (design 54b); the old address keeps working. */}
        <Route path="general" element={<SettingsGeneralScreen />} />
        <Route path="remote-access" element={<SettingsRemoteAccessScreen />} />
        {/* Always answers, rail or not: until the arke command ships the page is reached by
            address only (AGENT_CONNECT_READY, SPEC-067 §3.1). */}
        <Route path="your-agents" element={<SettingsYourAgentsScreen />} />
        <Route path="extensions" element={<SettingsExtensionsScreen />} />
        {/* Cloud AI became General when a default stopped having to be a cloud model
            (SPEC-034 R-14). The old address answers. */}
        <Route path="cloud-ai" element={<Navigate to="/settings/general" replace />} />
        {/* Two addresses that no longer name a screen, and they do not land in the same
            place: `agents` named the per-agent overrides, and those are on Harness now, so
            sending it to Cloud AI would land it on the one screen defined by not having
            them. Each goes where its content went. */}
        <Route path="agents" element={<Navigate to="/settings/harness" replace />} />
        <Route path="who-does-what" element={<Navigate to="/settings/general" replace />} />
        <Route path="sample-world" element={<SettingsSampleWorldScreen />} />
        <Route path="diagnostics" element={<SettingsDiagnosticsScreen />} />
        <Route path="about" element={<SettingsAboutScreen />} />
      </Route>
      {/* An address under /settings that names no pane — lands on the first pane rather than
          falling out to the launch screen with the sheet open over nothing. */}
      <Route path="/settings/*" element={<Navigate to="/settings/providers" replace />} />
    </Routes>
  );
}

export function App() { return <GlobalChatProvider><AppRoutes /></GlobalChatProvider>; }

function AppRoutes() {
  const location = useLocation();
  useThemePreference();
  // The next screen is already here when it is asked for: every screen's chunk loads once the
  // first screen has drawn, while the person reads it, so navigation stays instant (issue 2797).
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 200));
    idle(() => { void preloadScreens().catch(() => {}); });
  }, []);
  // A background notification's click opens the panel over whatever is showing (SPEC-014 R-20).
  useEffect(() => window.arke?.onActivateActivity?.(() => openActivityPanel("inbox")), []);
  // And one about a paired agent's waiting card opens that agent's thread (SPEC-067 R-26).
  const navigate = useNavigate();
  useEffect(() => window.arke?.onOpenConversation?.(({ worldId, conversationId }) => {
    navigate(`/w/${encodeURIComponent(worldId)}/chat/${encodeURIComponent(conversationId)}`);
  }), [navigate]);
  // The dock survives navigation (design 25c). It clears on an explicit dismiss or on leaving
  // this world for another — a clip from the world you just closed has nothing to say here.
  const inSettings = isSettingsPath(location.pathname);
  // Every way into Settings — the gear, a remedy's button, a chip that opens the narrator's
  // setting — has the sheet open over the screen the person was on, and returns there: the last
  // address outside Settings is remembered here, on every change of address, rather than by each
  // caller remembering to (SPEC-042 R-6; Codex on PR 1214 found three that did not).
  useEffect(() => {
    if (!inSettings) rememberSettingsReturn(location.pathname + location.search);
  }, [inSettings, location.pathname, location.search]);
  const openWorld = /^\/w\/([^/]+)/.exec(location.pathname)?.[1] ?? null;
  const lastWorld = useRef<string | null>(null);
  useEffect(() => {
    if (openWorld === null) return;
    if (lastWorld.current !== null && lastWorld.current !== openWorld) dismissPlayback();
    lastWorld.current = openWorld;
  }, [openWorld]);
  return (
    <>
      {/* The window has no native title bar to grab, so the top 44px is the app's own chrome
          on every screen — not only the ones that happen to draw a titlebar. Invisible, takes
          no clicks, contributes nothing but geometry. */}
      <div className="fy-dragstrip" aria-hidden="true" />
      <SessionRefusal />
      <QueueToaster />
      <ActivityPanel />
      <DeferredSystemPanel />
      {/* Right-click any picture, anywhere, and copy it. One listener rather than a control on
          each of the twenty-odd frames that draw one. */}
      <ImageContextMenu />
      <PermissionBackstops />
      <PlayerDock />
      {/* An update the start-up check found, said once, over the first screen with chrome
          (design turn 152). The transition below takes over from it when the install begins. */}
      <UpdateAnnouncement />
      <PairingPrompt />
      <UpdateTransition />
      {/* While the address is a Settings route, the screen tree renders the route the gear
          remembered — the world picker where nothing was — and the sheet renders over it. Each
          tree fails on its own: a screen that throws is replaced by the failure screen behind
          the sheet, not the sheet with it, so Settings stays reachable from a broken screen. */}
      <RouteErrorBoundary>
      <Suspense fallback={<Loading />}>
      <Routes location={inSettings ? settingsReturnPath() : location}>
        <Route path="/" element={<StartupScreen />} />
        <Route path="/starting" element={<StartupScreen />} />
        <Route path="/setup" element={<OnboardingScreen />} />
        {/* The founding build's watch surface (SPEC-031 §1.8): full-bleed, no world chrome —
            the run needs its world open, and this screen is what keeps it that way. */}
        <Route path="/building/:worldId" element={<BuildingScreen />} />

        <Route element={<ShellChrome />}>
          <Route path="/first-run" element={<Navigate to="/starting" replace />} />
          <Route path="/worlds" element={<WorldPickerScreen />} />
          <Route path="/publications" element={<PublicationsScreen />} />
          <Route path="/worlds/new" element={<NewWorldScreen />} />
          {/* The page is retired (design turn 136); its route lands on Home with the panel open. */}
          <Route path="/activity" element={<ActivityRoute />} />
        </Route>

        <Route path="/w/:worldId" element={<WorldLayout />}>
          <Route index element={<WorldOverviewScreen />} />
          <Route path="art-direction" element={<ArtDirectionScreen />} />
          <Route path="art-direction/propose" element={<ArtDirectionProposalScreen />} />
          <Route path="bible" element={<BibleScreen />} />
          <Route path="cast" element={<CastScreen />} />
          <Route path="cast/new" element={<NewCharacterScreen />} />
          <Route path="cast/:sheetId" element={<CharacterDetailScreen />} />
          <Route path="cast/:sheetId/edit" element={<CharacterEditScreen />} />
          <Route path="cast/:sheetId/kit" element={<CharacterReferenceScreen />} />
          <Route path="cast/:sheetId/looks" element={<CharacterLooksScreen />} />
          <Route path="cast/:sheetId/main-photo" element={<ReplaceMainPhotoScreen />} />
          <Route path="cast/:sheetId/model-sheet" element={<GenerateCharacterSheetScreen />} />
          <Route path="cast/:sheetId/voice" element={<CharacterVoiceScreen />} />
          <Route path="proposals" element={<ProposalsScreen />} />
          <Route path="locations" element={<LocationsScreen />} />
          <Route path="locations/new" element={<NewLocationScreen />} />
          <Route path="locations/:sheetId" element={<LocationDetailScreen />} />
          <Route path="locations/:sheetId/edit" element={<LocationEditScreen />} />
          <Route path="locations/:sheetId/reference" element={<LocationReferenceScreen />} />
          <Route path="locations/:sheetId/plan" element={<LocationPlanScreen />} />
          <Route path="props" element={<PropsScreen />} />
          <Route path="props/:propId" element={<PropDetailScreen />} />
          <Route path="factions" element={<FactionsScreen />} />
          <Route path="factions/new" element={<NewFactionScreen />} />
          <Route path="factions/:sheetId" element={<LocationDetailScreen />} />
          <Route path="factions/:sheetId/edit" element={<FactionEditScreen />} />
          <Route path="canon" element={<CanonScreen />} />
          <Route path="canon/new" element={<NewCanonScreen />} />
          <Route path="canon/:entryId" element={<CanonEntryScreen />} />
          <Route path="canon/:entryId/thread" element={<CanonThreadScreen />} />
          <Route path="chat" element={<WorldChatScreen />} />
          <Route path="chat/:conversationId" element={<WorldChatScreen />} />
          <Route path="artifacts" element={<ArtifactsScreen />} />
          <Route path="artifacts/bench" element={<BenchScreen />} />
          <Route path="artifacts/bench/:sessionId" element={<BenchScreen />} />
          <Route path="productions" element={<ProductionsScreen />} />
          <Route path="productions/new" element={<NewProductionScreen />} />
          <Route path="productions/setup/:setupId" element={<ProductionSetupScreen />} />
          <Route path="guide" element={<GuideScreen />} />
        </Route>

        <Route path="/w/:worldId/p/:prodId" element={<ProductionLayout />}>
          <Route index element={<ProductionHomeScreen />} />
          <Route path="cast" element={<ProductionCastScreen />} />
          {/* The production's own shelf (design 134, SPEC-020 R-13). The rail row used to address
              the world's `/artifacts`, which is the one surface that excludes what a production
              owns; this is inside the production, so pressing it keeps the rail and the crumb. */}
          <Route path="artifacts" element={<ProductionArtifactsScreen />} />
          {/* Talking and looking are two screens (turn 88): `story` is the conversation that sets
              the foundations up, and the details it produced are read next door — `season` for an
              episodic production, `overview` for one without a season. */}
          <Route path="story" element={<ProductionChatScreen />} />
          <Route path="season" element={<StoryScreen />} />
          <Route path="overview" element={<StoryScreen />} />
          <Route path="narrative" element={<ProductionNarrativeScreen />} />
          {/* The same pair one level down (turn 91): the episode's chat lives under `story`
              beside the production's own, and the page it lands on sits at production level. */}
          <Route path="story/episodes/:episodeId" element={<EpisodeChatScreen />} />
          <Route path="episodes/:episodeId" element={<EpisodeDetailScreen />} />
          {/* Scene Chat moved into the scene workspace; old bookmarks retain their subject. */}
          <Route path="story/scenes/:sceneId" element={<RetiredSceneChatRoute />} />
          <Route path="story/chapters" element={<ChapterTreeScreen />} />
          {/* The chapter, opened (turn 126): the scene workspace's sibling, under Chapters. */}
          <Route path="story/chapters/:chapterId" element={<ChapterScreen />} />
          {/* An audio drama's episode, as its script (design turn 230d, SPEC-057 R-11). */}
          <Route path="script/:episode" element={<EpisodeScriptScreen />} />
          <Route path="adaptation" element={<DramaAdaptationScreen />} />
          {/* The audiobook's door (turn 146, SPEC-047 R-29): a row a chapter, its state, one priced batch. */}
          <Route path="story/audiobook" element={<AudiobookScreen />} />
          <Route path="story/pages" element={<ComicPagesScreen />} />
          {/* Arcs, themes, setups and payoffs — off the season, under one rail item
              (turn 99): a season is its episodes. */}
          <Route path="story-structure" element={<StoryStructureScreen />} />
          <Route path="scenes" element={<ScenesScreen />} />
          {/* The brief form retired (SPEC-036 R-37): `New scene` makes the scene and opens it, and
              a bookmark to the form lands on the list rather than on a route that writes on load. */}
          <Route path="scenes/new" element={<Navigate to="../scenes" replace />} />
          <Route path="scenes/:sceneId" element={<SceneDetailScreen />} />
          {/* The shot as a page (turn 145): the route 97's Advanced sheet used, now the shot's home. */}
          <Route path="scenes/:sceneId/shots/:shotId" element={<ShotPage />} />
          {/* Interactive video's structural authority (epic 401) — linear seasons never route here. */}
          <Route path="branch-map" element={<BranchMapScreen />} />
          <Route path="generate" element={<GenerateScreen />} />
          <Route path="generate/dispatch" element={<RetiredDispatchRoute />} />
          <Route path="generate/voice-line" element={<VoiceLineDialogScreen />} />
          <Route path="cut" element={<CutScreen />} />
          {/* One page to publish from, the same for every kind (design turn 276). */}
          <Route path="publish" element={<ProductionPublishScreen />} />
          {/* The editor owns sound and delivery now (SPEC-039 R-1, T-5): the old addresses land in it. */}
          <Route path="audio" element={<Navigate to="../cut?library=audio" replace />} />
          <Route path="exports" element={<Navigate to="../cut?export=1" replace />} />
          {/* Stills is a lens on Generate now (design 55a); the old address keeps working. */}
          <Route path="stills" element={<Navigate to="../generate?view=stills" replace />} />
        </Route>

        <Route path="*" element={<Navigate to="/worlds" replace />} />
      </Routes>
      </Suspense>
      </RouteErrorBoundary>
      {inSettings && (
        <RouteErrorBoundary>
          <Suspense fallback={<Loading />}><SettingsRoutes /></Suspense>
        </RouteErrorBoundary>
      )}
    </>
  );
}
