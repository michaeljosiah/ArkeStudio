import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { OPENCODE_AVAILABILITY, ProviderIdSchema, modelProviderInfo, type ClientState, type ManifestModel, type RecipeReadiness } from "@arke-studio/contracts";
import { parseHTML } from "linkedom";
import { App } from "../src/App.js";
import { __setStateForTest } from "../src/lib/store.js";
import { CAPABILITY_ROWS } from "../src/screens/settings-parts.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * Settings · General (SPEC-034 §1.6). Which model runs each capability by default.
 *
 * It was Cloud AI, and its defining rule was that no local model appeared here in any state.
 * That rule is what changes: SPEC-034 R-15 lists both halves, because the defect R-61 answered
 * was never *a local model appeared* — it was *a model that could not run was selectable*, and
 * eligibility refuses that directly, in the picker and again in the write.
 *
 * The rows are still a subset of the shared capability table: `voice-stt` and `voice-clone` have
 * no routing default, and `llm` left with R-17 because it wrote a setting nothing read. What
 * every surface shares is the vocabulary, not the row list.
 */

const LOCAL_LLM: ManifestModel = {
  id: "gemma4-12b",
  provider: "ollama",
  capability: "llm",
  displayName: "Gemma 4 12B",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxContextTokens: 256000 },
  pricing: { kind: "unmetered" },
};

const CLOUD_LLM: ManifestModel = {
  id: "gpt-5",
  provider: "openai",
  capability: "llm",
  displayName: "GPT-5",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: {},
  pricing: { kind: "perToken", microUsdPerMillionInput: 1, microUsdPerMillionOutput: 1 },
};

const LOCAL_VIDEO: ManifestModel = {
  id: "comfyui-draft-video",
  provider: "comfyui",
  capability: "video",
  displayName: "Draft video",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxDurationSec: 5 },
  pricing: { kind: "unmetered" },
};

const CLOUD_VIDEO = FIXTURE_STATE.app.manifest!.models[0]!;

function stateWith(over: Partial<ClientState["app"]> = {}): ClientState {
  return {
    ...FIXTURE_STATE,
    app: {
      ...FIXTURE_STATE.app,
      manifest: { ...FIXTURE_STATE.app.manifest!, models: [CLOUD_VIDEO, CLOUD_LLM, LOCAL_LLM] },
      ...over,
    },
  };
}

function render(path: string, state: ClientState = stateWith()): string {
  __setStateForTest(state);
  return renderToString(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const plain = (html: string): string => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ");

/**
 * A local video recipe the engine has answered for, so `modelEligible` admits it. Without a
 * ready recipe a ComfyUI model is refused, which is R-15a working rather than R-15 failing.
 */
function localVideoReady(
  defaults: Record<string, string> = {},
  locality: "local" | "remote" = "local",
): ClientState {
  return stateWith({
    manifest: { ...FIXTURE_STATE.app.manifest!, models: [CLOUD_VIDEO, LOCAL_VIDEO] },
    comfyui: {
      engine: {
        source: "managed",
        state: "ready",
        locality,
        location: "127.0.0.1:8188",
        version: "0.3.45",
        instanceId: "managed-1",
        detail: null,
        detected: [],
      },
      recipes: [
        {
          recipeId: LOCAL_VIDEO.id,
          recipeVersion: 1,
          displayName: LOCAL_VIDEO.displayName,
          capability: "video",
          state: "ready",
        },
      ],
      checkedAt: "2026-08-27T12:00:00.000Z",
    },
    routing: { defaults: defaults as ClientState["app"]["routing"]["defaults"], faults: [] },
  });
}

describe("General: both halves in one list (SPEC-034 R-14, R-15, R-16a)", () => {
  it("opens Harness on the engine in use and honors an explicit selection (#1004)", () => {
    const state = stateWith({ harness: {
      engine: "claude", claudePath: null, codexPath: null, launchOverride: null,
      harnesses: [OPENCODE_AVAILABILITY, { ...OPENCODE_AVAILABILITY, id: "claude", label: "Claude Code", bundled: false }],
    } });
    const selected = (path: string) => parseHTML(render(path, state)).document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    assert.match(selected("/settings/harness")!, /Claude Code/);
    assert.match(selected("/settings/harness?harness=opencode")!, /OpenCode/);
  });
  it("mounts under its own name", () => {
    const app = render("/settings/general");
    assert.match(app, /data-screen="settings-general"/);
    assert.match(plain(app), /General/);
    assert.doesNotMatch(plain(app), /Who does what|Cloud AI/);
  });

  it("lists a local model beside a cloud one, which R-61 forbade", () => {
    // The filter went because the defect was never *a local model appeared* — it was *a model
    // that could not run was selectable*, and eligibility refuses that directly now (R-15a).
    const text = plain(render("/settings/general", localVideoReady()));
    assert.match(text, /ComfyUI · Draft video/);
    assert.match(text, new RegExp(`· ${CLOUD_VIDEO.displayName}`));
  });

  it("offers an ineligible model, unselectable, rather than hiding it (R-15a)", () => {
    // SPEC-033 R-64's shape for a cloud model with no key, applied to both halves: an option
    // nobody can choose is still an option somebody should know exists.
    // The recipe list is empty, so the engine has not answered for Draft video and eligibility
    // refuses it — which is R-15a working rather than R-15 failing.
    const html = render(
      "/settings/general",
      stateWith({ manifest: { ...FIXTURE_STATE.app.manifest!, models: [CLOUD_VIDEO, LOCAL_VIDEO] } }),
    );
    assert.match(html, /Draft video/);
    const option = html.slice(html.indexOf('value="comfyui-draft-video"'));
    assert.match(option.slice(0, 200), /disabled/);
  });

  it("says where a default actually runs, from the resolved engine (R-16a)", () => {
    // The provider is the control's first word and the state beside it says the rest (design
    // turn 149): `ComfyUI · Draft video` in the select, `this machine` in the state cell, and
    // never the provider twice.
    const here = render("/settings/general", localVideoReady({ video: LOCAL_VIDEO.id }));
    assert.match(here.replace(/<!-- -->/g, ""), /<option value="comfyui-draft-video" selected="">ComfyUI · Draft video</);
    assert.match(here, /class="fy-fact__state">this machine</);
    // `PROVIDERS.comfyui.local` is `true` either way, so a clause reading the provider flag would
    // tell someone their video drafts here while it renders on a box down the hall.
    const elsewhere = render("/settings/general", localVideoReady({ video: LOCAL_VIDEO.id }, "remote"));
    assert.match(elsewhere, /class="fy-fact__state">another machine</);
    assert.doesNotMatch(elsewhere, /class="fy-fact__state">this machine</);
  });

  it("draws every row in Providers' grammar, with no caption under a control (turn 149)", () => {
    const html = render("/settings/general", localVideoReady({ video: LOCAL_VIDEO.id }));
    const { document } = parseHTML(html);
    const screen = document.querySelector('[data-screen="settings-general"]')!;
    // The page title, then rows: a label, its value, its state. No eyebrow says DEFAULTS.
    assert.equal(screen.querySelector("h1")?.textContent, "General");
    assert.doesNotMatch(html, /fy-set__eyebrow|NARRATOR|DEFAULTS/);
    const rows = [...screen.querySelectorAll(".fy-fact")];
    assert.deepEqual(
      rows.map((row) => row.querySelector(".fy-fact__what")?.textContent),
      ["Studio setup", "Production tools", "Images", "Video", "Text-to-Speech", "Music", "Language", "Narrator"],
    );
    const tools = rows.find(row => row.querySelector(".fy-fact__what")?.textContent === "Production tools")!;
    assert.match(tools.textContent!, /Prompt history and inspection/);
    assert.match(tools.textContent!, /Off by default/);
    assert.equal(tools.querySelector("input")?.hasAttribute("checked"), false);
    // The select carries the source's mark in front of the value, and the state follows it in
    // the same cell rather than under it.
    const video = rows.find(row => row.querySelector(".fy-fact__what")?.textContent === "Video")!;
    assert.ok(video.querySelector(".ui-select--marked .fy-mark"), "the default's mark");
    assert.equal(video.querySelector(".fy-fact__is > .ui-select + .fy-fact__state")?.textContent, "this machine");
    // The capability copy — refs, frames, seconds — is the tile's on AI models, not this row's.
    assert.doesNotMatch(html, /refs ×|frames ·/);
  });

  it("draws no Language picker, only the route to the harness that writes (R-17)", () => {
    const text = plain(render("/settings/general"));
    assert.match(text, /Language\s+Set in Harness/);
    assert.doesNotMatch(text, /Anthropic · |OpenAI · /);
  });

  it("speaks Local AI's words for the capabilities it routes, in the same order (R-62, R-89, row 43)", () => {
    const text = plain(render("/settings/general"));
    // Neither screen's rows are the other's. `voice-stt` and `voice-clone` have no cloud routing
    // default and are not drawn here; `music` has no local engine and is not drawn there. What
    // both read off the one table is the *words* (R-89), in the table's order — so a rename
    // cannot move only one of them.
    const routed = CAPABILITY_ROWS.filter((row) =>
      row.capabilities.some((c) => c === "image" || c === "video" || c === "voice-tts" || c === "music" || c === "llm"),
    );
    assert.deepEqual(
      routed.map((row) => row.label),
      ["Images", "Video", "Text-to-Speech", "Music", "Language"],
    );
    let at = 0;
    for (const row of routed) {
      const found = text.indexOf(row.label, at);
      assert.notEqual(found, -1, `${row.label} is missing from General`);
      at = found;
    }
    // The retired vocabulary: ours rather than a creator's.
    for (const gone of ["Clips", "Frames & stills", "Score & songs", "Direct LLM work"]) {
      assert.doesNotMatch(text, new RegExp(gone.replace(/&/g, "&amp;")), gone);
    }
  });

  it("names a model's provider and that provider's connection state (R-63)", () => {
    const text = plain(
      render(
        "/settings/general",
        stateWith({
          routing: { defaults: { video: CLOUD_VIDEO.id }, faults: [] },
          providers: [
            {
              id: "fal",
              configured: true,
              validation: "valid",
              probes: [{ capability: "video" as const, available: true }],
              fault: null,
            },
            { id: "openai", configured: true, validation: "valid", probes: [], fault: null },
          ],
        }),
      ),
    );
    // The provider is the control's first word; the connection state is the cell beside it.
    assert.match(text, new RegExp(`${modelProviderInfo(CLOUD_VIDEO).displayName} · ${CLOUD_VIDEO.displayName}`));
    assert.match(text, /connected/);
    // The remedy is Providers, and it is reached from the rail rather than from a button at the
    // foot: SPEC-034 R-4 removes that button because there is no longer anywhere else to route
    // to, and frame 112d draws none.
    assert.doesNotMatch(text, /Open Providers/);
    assert.doesNotMatch(text, /sk-/);
  });

  it("does not carry the per-agent overrides; Harness does (R-65, matrix row 46)", () => {
    assert.doesNotMatch(plain(render("/settings/general")), /which model runs each writing agent/);
    assert.match(plain(render("/settings/harness")), /which model runs each writing agent/);
  });

  it("does not mark an untested default green, and retains the warning for a refused default (#991)", () => {
    const state = stateWith({
      routing: { defaults: { video: CLOUD_VIDEO.id }, faults: [] },
      providers: [{ id: ProviderIdSchema.parse(CLOUD_VIDEO.provider), configured: true, validation: "untested", probes: [], fault: null }],
    });
    const untested = render("/settings/general", state);
    assert.doesNotMatch(untested, /not tested/);
    assert.doesNotMatch(untested, /fy-set__dot--ok|fy-set__dot--warn/);
    // Refused: the warning colour and its dot, in the state cell, and no callout above the list
    // saying the same thing (turn 149) — one fault, one place.
    state.app.providers[0]!.configured = false;
    const refused = render("/settings/general", state);
    assert.match(refused, /fy-fact__state--warn"><span class="fy-set__dot fy-set__dot--warn"[^>]*><\/span>no key</);
    assert.doesNotMatch(refused, /has nowhere to go|fy-callout/);
  });

  it("states a default whose model left the manifest on its own row (SPEC-008 §2.7)", () => {
    const html = render(
      "/settings/general",
      stateWith({ routing: { defaults: { video: "gone-2.0" }, faults: [{ capability: "video", modelId: "gone-2.0", reason: "gone" }] } }),
    );
    // The control shows what is stored rather than the first option it happens to hold.
    assert.match(html, /<option value="gone-2.0" disabled="" selected="">gone-2.0</);
    assert.match(html, /fy-fact__state--warn"><span class="fy-set__dot fy-set__dot--warn"[^>]*><\/span>not in the manifest</);
  });
});

describe("General speech choices keep availability out of labels", () => {
  const clone: ManifestModel = { ...LOCAL_VIDEO, id: "test-local-speech", displayName: "Test local speech", capability: "voice-tts" };
  const cloud: ManifestModel = { ...clone, id: "eleven_multilingual_v2", provider: "elevenlabs", displayName: "Multilingual v2" };
  const diagnostic = "unsupported_in_build: missing immutable source archive, locked Python dependencies, and complete hashed model artifacts.";
  function speechState(readiness: Partial<RecipeReadiness> = {}, selected?: string): ClientState {
    const state = localVideoReady();
    state.app.manifest!.models = [clone, cloud];
    state.app.providers.push({ id: "elevenlabs", configured: true, validation: "valid", probes: [{ capability: "voice-tts", available: true }], fault: null });
    state.app.comfyui!.recipes = [{ recipeId: clone.id, recipeVersion: 1, displayName: clone.displayName,
      capability: "voice-tts", state: "disabled", reasonKind: "catalogue", reason: diagnostic, ...readiness }];
    state.app.routing.defaults = selected ? { "voice-tts": selected } : {};
    return state;
  }
  const selectOf = (state: ClientState) => parseHTML(render("/settings/general", state)).document.querySelector('select[aria-label="Model for Text-to-Speech"]')!;

  it("excludes unsupported builds, missing artifacts, unhealthy engines and unknown recipes", () => {
    for (const reasonKind of ["catalogue", "files", "digest", "verification", "engine", "node"] as const) {
      const select = selectOf(speechState({ reasonKind }));
      assert.ok(select, "speech selector exists");
      assert.equal(select.querySelector(`option[value="${clone.id}"]`), null, reasonKind);
      assert.equal(select.querySelector(`option[value="${cloud.id}"]`)?.textContent, "ElevenLabs · Multilingual v2");
      assert.doesNotMatch(select.textContent!, /unsupported_in_build|immutable|dependencies|artifacts/);
    }
    assert.equal(selectOf(speechState({ state: "unknown" })).querySelector(`option[value="${clone.id}"]`), null);
    const missing = speechState();
    missing.app.comfyui!.recipes = [];
    assert.equal(selectOf(missing).querySelector(`option[value="${clone.id}"]`), null);
  });

  it("offers a connected speech provider with its unchanged display label, excluding retired providers even when stale status says ready", () => {
    const select = selectOf(speechState({ state: "ready", reason: undefined, reasonKind: undefined }));
    assert.equal(select.querySelector(`option[value="${clone.id}"]`), null);
    const option = select.querySelector(`option[value="${cloud.id}"]`)!;
    assert.equal(option.textContent, "ElevenLabs · Multilingual v2");
    assert.equal(option.hasAttribute("disabled"), false);
  });

  it("retains an unavailable saved choice only as a hidden disabled selection and separate status", () => {
    for (const saved of [clone.id, "removed-speech-model"]) {
      const state = speechState({}, saved);
      const html = render("/settings/general", state);
      const option = selectOf(state).querySelector(`option[value="${saved}"]`)!;
      assert.equal(option.hasAttribute("hidden"), true);
      assert.equal(option.hasAttribute("disabled"), true);
      assert.equal(option.hasAttribute("selected"), true);
      assert.match(html, /fy-fact__state--warn/);
      assert.doesNotMatch(html, /unsupported_in_build|immutable source archive/);
      assert.equal(state.app.routing.defaults["voice-tts"], saved);
    }
  });

  it("hides a disconnected or switched-off speech provider and handles an empty list", () => {
    const state = speechState();
    state.app.providers = [];
    const select = selectOf(state);
    assert.equal(select.hasAttribute("disabled"), true);
    assert.equal(select.textContent, "No models");
    const switchedOff = speechState({ state: "ready" });
    switchedOff.app.models.disabled = [clone.id, cloud.id];
    assert.equal(selectOf(switchedOff).textContent, "No models");
  });

  it("keeps the detailed build diagnostic on the provider model tile", () => {
    const html = render("/settings/models?half=local&kind=voice-tts", speechState());
    const document = parseHTML(html).document;
    const tile = document.querySelector('[data-testid="comfyui-recipe"]');
    assert.ok(tile?.textContent?.includes(diagnostic));
    for (const option of document.querySelectorAll("option")) assert.ok(!option.textContent?.includes(diagnostic));
  });

  it("never appends a diagnostic to other General model option labels", () => {
    const state = localVideoReady();
    state.app.comfyui!.recipes[0] = { ...state.app.comfyui!.recipes[0]!, state: "disabled", reason: diagnostic };
    const document = parseHTML(render("/settings/general", state)).document;
    assert.equal(document.querySelector(`option[value="${LOCAL_VIDEO.id}"]`)?.textContent, "ComfyUI · Draft video");
  });
});
