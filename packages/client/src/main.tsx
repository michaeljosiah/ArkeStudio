import "./components/production-spend.css";
import "./components/remote-voice-upload-confirmation.css";
import "./components/manuscript-review.css";
import "./components/prompt-tools.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/500.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
// The launch screen wordmark only (--font-wordmark). Two weights, because the lockup is two
// lines: the mark at 200 and the tagline at 300. Nothing else in the app uses this face.
// The typefaces a graphic novel's placed words are set in (SPEC-064 R-38a).
import "@fontsource/comic-neue/700.css";
import "@fontsource/bangers/400.css";
import "@fontsource/jost/200.css";
import "@fontsource/jost/300.css";
import "./theme/tokens/colors.css";
import "./theme/tokens/typography.css";
import "./theme/tokens/spacing.css";
import "./theme/tokens/effects.css";
import "./theme/tokens/launch.css";
import "./theme/tokens/comic-ink.css";
import "./theme/globals.css";
import "./screens/production-setup.css";
import "./screens/publications.css";
import "./screens/music.css";
import "./screens/comic.css";
// Component styles are gathered here (not in component modules) so the node test runner can
// import the component graph without a CSS loader.
import "./components/ui.css";
import "./components/layout.css";
import "./components/toast.css";
import "./components/player.css";
import "./components/voice-picker.css";
import "./components/image-actions.css";
import "./components/editor/editor.css";
import "./domain/domain.css";
import "./screens/screens.css";
import "./screens/fidelity.css";
import "./screens/shot-review-desk.css";
import "./screens/launch.css";
import "./screens/onboarding.css";
import "./screens/home.css";
import "./screens/world.css";
import "./screens/character-pages.css";
import "./components/character-narration.css";
import "./screens/cast.css";
import "./screens/art-direction.css";
import "./screens/bible-canon.css";
import "./screens/chat-artifacts.css";
import "./screens/productions.css";
import "./screens/publish.css";
import "./screens/audio-drama.css";
import "./screens/settings-adapters.css";
import "./screens/scene-workspace/workspace.css";
import "./screens/scene-workspace/shot-page.css";
import "./screens/scene-workspace/responsive.css";
import "./screens/scene-workspace/plan.css";
import "./screens/scene-workspace/score.css";
import "./screens/scene-workspace/score-sheet.css";
import "./screens/generate-responsive.css";
import "./screens/editor-responsive.css";
import "./screens/editor-media-measurement.css";
import "./screens/editor-frame-scan.css";
import "./screens/editor-effect-fields.css";
import "./screens/editor-effect-inspector.css";
import "./screens/editor-effect-area.css";
import "./screens/editor-effect-curves.css";
import "./screens/editor-effect-audio.css";
import "./screens/editor-effect-library.css";
import "./screens/editor-effect-tracks.css";
import "./screens/editor-effect-shell.css";
import "./screens/editor-score.css";
import "./screens/editor-effect-arrangement.css";
import "./screens/editor-effect-review-bar.css";
import "./screens/editor-transitions.css";
import "./screens/cut-scenes.css";
import "./screens/scene-workspace/film-review.css";
import "./screens/editor-text-inspector.css";
import "./components/editor-effect-proposal-card.css";
import "./screens/develop-responsive.css";
import "./screens/branch-map.css";
import "./components/story-controls.css";
import "./screens/season-responsive.css";
import "./screens/chapter-responsive.css";
import "./screens/chapter-audio-studio.css";
// After chapter-responsive.css: the writing room lifts its caps (design turn 227).
import "./screens/chapter-room.css";
// After the screens' own sheets: design turn 192's re-dresses of rules they own.
import "./screens/quiet.css";
import "./components/production-card-body.css";
import "./components/production-studio.css";
import "./components/global-chat.css";
import "./components/studio-assistant.css";
import "./components/world-cleanup.css";
import "./components/conversation-reply.css";
// After fidelity.css: the panel re-dresses the provider-call inspector with a rule of equal
// specificity, and the later sheet wins.
import "./components/activity-panel.css";
import "./components/system-panel.css";
import "./components/audiobook-activity.css";
import "./components/account-menu.css";
import "./components/model-chip.css";
import "./screens/audiobook-show.css";
import "./components/audiobook-motion.css";
import "./components/audiobook-words.css";
import "./components/design-voice-dialog.css";
import "./components/free-plan.css";
import "./components/audiobook-look.css";
import "./components/chapter-review.css";
import "./components/audiobook-new-look.css";
import "./components/saved-look-collection.css";
import "./components/audiobook-suggest.css";
import "./components/audiobook-picture-card.css";
import "./components/audiobook-video.css";
import "./components/story-export.css";
import "./components/audiobook-illustrate.css";
import { App } from "./App.js";
import { initStore } from "./lib/store.js";
import { isRemoteSession } from "./lib/remote-session.js";
import { RemoteEntry } from "./components/remote-entry.js";
import "./screens/remote-access.css";
import "./screens/world-guide.css";
import "./screens/settings-responsive.css";
// Last: Arke's hinge half on a Fold7 (design turn 202) stands over the drawers' rules.
import "./components/arke-half.css";
import "./screens/agent-approval.css";
import { AgentApprovalWindow } from "./screens/agent-approval.js";
import { initializeTheme } from "./lib/theme.js";

/*
 * Whether the first paint is the launch screen's dark plate, decided here rather than in the
 * screen's own effect.
 *
 * `initializeTheme()` signals theme-ready synchronously, before React mounts, and the host shows
 * the window on that signal — so a mount effect lands *after* the window is already up. On a
 * light-theme machine that is a white titlebar with dark caption symbols flashing over the plate
 * before flipping. Sending it from here puts it ahead of the show, and reading the route rather
 * than assuming it keeps a reload onto any other screen honest. The launch screen keeps its own
 * effect for the navigation that follows.
 */
const onLaunchRoute = (): boolean => {
  const route = window.location.hash.replace(/^#/, "");
  return route === "" || route === "/" || route === "/starting";
};
window.arke?.chromeOverPlate?.(onLaunchRoute());

initializeTheme();
if (!isRemoteSession()) initStore();

// Under the desktop shell the native frame is hidden and overlay window controls sit
// in the top-right — in-app titlebars shift their own right-side content clear of them.
if ((window as { arke?: unknown }).arke !== undefined) {
  document.documentElement.classList.add("is-desktop");
}

// A file dropped anywhere but a drop target would otherwise be *opened* — the window navigates
// to it and the studio is replaced by a picture of a bell tower, with no way back. The composer
// stops its own drops with preventDefault; this stops every other one.
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (e) => {
    if (!e.defaultPrevented) e.preventDefault();
  });
}

// The approval window (SPEC-067 R-26; design turn 290) is this same page in a second Electron
// window, told so by its preload. It mounts the window and none of the app: no launch screen, no
// world to reopen, and no route of its own to send the hash to.
const approval = window.arke?.agentApproval;
if (approval) document.documentElement.classList.add("is-approval");

// Hash routing so the same bundle works from Vite, file:// and the packaged app.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {approval ? <AgentApprovalWindow bridge={approval} /> : <HashRouter>
      {isRemoteSession() ? <RemoteEntry><App /></RemoteEntry> : <App />}
    </HashRouter>}
  </StrictMode>,
);

import "./components/story-publish.css";
import "./components/creator-publishing.css";
