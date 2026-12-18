/**
 * The §2.9 screen inventory. Every id here renders exactly one <Screen data-screen={id}>,
 * and the navigation test walks every samplePath asserting it mounts (SPEC-001 R-7).
 * Sample params come from the fixture world.
 */

export const FIXTURE_WORLD_ID = "01J8F3K2QW9VZX4N7M0RTYB6HC";

const W = `/w/${FIXTURE_WORLD_ID}`;
const P = `${W}/p/saltlight`;

export interface ScreenEntry {
  id: string;
  samplePath: string;
}

export const SCREENS: ScreenEntry[] = [
  { id: "settings-adapters", samplePath: "/settings/adapters" },
  // Shell

  { id: "startup", samplePath: "/" },
  { id: "onboarding", samplePath: "/setup" },
  { id: "world-picker", samplePath: "/worlds" },
  { id: "publications", samplePath: "/publications" },
  { id: "new-world", samplePath: "/worlds/new" },
  { id: "building", samplePath: `/building/${FIXTURE_WORLD_ID}` },
  { id: "settings-providers", samplePath: "/settings/providers" },
  { id: "settings-models", samplePath: "/settings/models" },
  { id: "settings-notifications", samplePath: "/settings/notifications" },
  { id: "settings-appearance", samplePath: "/settings/appearance" },
  { id: "settings-downloads", samplePath: "/settings/downloads" },
  { id: "settings-harness", samplePath: "/settings/harness" },
  { id: "settings-general", samplePath: "/settings/general" },
  { id: "settings-remote-access", samplePath: "/settings/remote-access" },
  { id: "settings-your-agents", samplePath: "/settings/your-agents" },
  { id: "settings-extensions", samplePath: "/settings/extensions" },
  { id: "settings-sample-world", samplePath: "/settings/sample-world" },
  { id: "settings-diagnostics", samplePath: "/settings/diagnostics" },
  { id: "settings-about", samplePath: "/settings/about" },

  // World
  { id: "world-overview", samplePath: W },
  { id: "production-setup", samplePath: `${W}/productions/setup/cv_01J8F3K2QW9VZX4N7M0RTYB6HC` },
  { id: "production-narrative", samplePath: `${P}/narrative` },
  { id: "proposals", samplePath: `${W}/proposals` },
  { id: "world-art-direction", samplePath: `${W}/art-direction` },
  { id: "art-direction-proposal", samplePath: `${W}/art-direction/propose` },
  { id: "bible", samplePath: `${W}/bible` },
  { id: "cast", samplePath: `${W}/cast` },
  { id: "character-detail", samplePath: `${W}/cast/maren-kest` },
  { id: "character-edit", samplePath: `${W}/cast/maren-kest/edit` },
  { id: "reference-kit", samplePath: `${W}/cast/maren-kest/kit` },
  { id: "character-looks", samplePath: `${W}/cast/maren-kest/looks` },
  { id: "replace-main-photo", samplePath: `${W}/cast/maren-kest/main-photo` },
  { id: "model-sheet-generate", samplePath: `${W}/cast/maren-kest/model-sheet` },
  { id: "character-voice", samplePath: `${W}/cast/maren-kest/voice` },
  { id: "new-character", samplePath: `${W}/cast/new` },
  { id: "locations", samplePath: `${W}/locations` },
  { id: "location-detail", samplePath: `${W}/locations/the-vigil` },
  { id: "location-reference", samplePath: `${W}/locations/the-vigil/reference` },
  // A place's set from above and its camera positions (design turn 285).
  { id: "location-plan", samplePath: `${W}/locations/the-vigil/plan` },
  { id: "location-edit", samplePath: `${W}/locations/the-vigil/edit` },
  { id: "faction-edit", samplePath: `${W}/factions/the-ebb-council/edit` },
  { id: "new-faction", samplePath: `${W}/factions/new` },
  { id: "new-location", samplePath: `${W}/locations/new` },
  { id: "props", samplePath: `${W}/props` },
  { id: "factions", samplePath: `${W}/factions` },
  { id: "canon", samplePath: `${W}/canon` },
  { id: "canon-entry", samplePath: `${W}/canon/CANON-002` },
  { id: "canon-thread", samplePath: `${W}/canon/CANON-044/thread` },
  { id: "new-canon", samplePath: `${W}/canon/new` },
  { id: "world-chat", samplePath: `${W}/chat` },
  { id: "world-chat-conversation", samplePath: `${W}/chat/cv_01J8F3K2QW9VZX4N7M0RTYB6HC` },
  { id: "artifacts", samplePath: `${W}/artifacts` },
  { id: "productions", samplePath: `${W}/productions` },
  { id: "new-production", samplePath: `${W}/productions/new` },

  // Production
  { id: "production-dashboard", samplePath: P },
  // An audio drama's episode script (SPEC-057 R-11); on a production that is not one, it says so.
  { id: "episode-script", samplePath: `${P}/script/1` },
  { id: "drama-adaptation", samplePath: `${P}/adaptation` },
  { id: "production-cast", samplePath: `${P}/cast` },
  // The production's own shelf, inside the production (design 134).
  { id: "production-artifacts", samplePath: `${P}/artifacts` },
  // Talking and looking are two screens (turn 88): the thread, then what it settled.
  { id: "production-chat", samplePath: `${P}/story` },
  { id: "story-overview", samplePath: `${P}/overview` },
  // Arcs, themes, setups and payoffs — off the season and under one rail item (turn 99).
  { id: "story-structure", samplePath: `${P}/story-structure` },
  { id: "chapter-tree", samplePath: `${P}/story/chapters` },
  // The chapter, opened (turn 126); the fixture's story production is chapterless, so the sample
  // path renders the opening state and the chrome around it.
  { id: "chapter", samplePath: `${P}/story/chapters/neap` },
  // Audio Studio remains a chapter view (?view=audio-studio; legacy ?view=timing is accepted).
  // Its populated route and read-only opening are covered in chapter-timing.test.tsx.
  // The audiobook's door (turn 146): the fixture's story production has no chapters, so the
  // sample path renders the head, the seg and the empty state under them.
  { id: "audiobook", samplePath: `${P}/story/audiobook` },
  // A graphic novel's Pages (design turn 247, SPEC-064); any production mounts it.
  { id: "comic-pages", samplePath: `${P}/story/pages` },
  { id: "scenes", samplePath: `${P}/scenes` },
  { id: "scene-detail", samplePath: `${P}/scenes/sc_04` },
  { id: "shot", samplePath: `${P}/scenes/sc_04/shots/sh_12` },
  { id: "generate-workspace", samplePath: `${P}/generate` },
  { id: "voice-line-dialog", samplePath: `${P}/generate/voice-line` },
  { id: "cut", samplePath: `${P}/cut` },
  { id: "production-publish", samplePath: `${P}/publish` },
  { id: "stills-contact-sheet", samplePath: `${P}/generate?view=stills` },
];
