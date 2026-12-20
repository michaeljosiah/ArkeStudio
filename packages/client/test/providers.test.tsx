import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import type { ClientState, ManifestModel } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { SettingsGeneralScreen } from "../src/screens/settings.js";
import { __setStateForTest } from "../src/lib/store.js";
import { dialogRoot } from "./dialog-root.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * Settings · Providers holds the credential, AI models holds the models (SPEC-042). The rule
 * these guard is the one that costs money when it slips: a model switched off must leave the
 * pickers, and a default pointing at it must be flagged rather than re-routed — and the one that
 * cost the previous split its life: a credential's remedy is rendered on the model's own
 * surface, never as a route back to Providers (R-4).
 */


const NANO: ManifestModel = {
  id: "nano-banana-2",
  provider: "fal",
  capability: "image",
  displayName: "Nano Banana 2",
  accepts: { referenceImages: 3, referenceRoles: false, startFrame: false, endFrame: false },
  limits: { tiers: { "1K": "1K", "2K": "2K" } },
  pricing: { kind: "perImage", microUsdPerImage: 80_000 },
};

const GPT: ManifestModel = {
  id: "gpt-image-2",
  provider: "openai",
  capability: "image",
  displayName: "GPT Image 2",
  accepts: { referenceImages: 16, referenceRoles: false, startFrame: false, endFrame: false },
  limits: { tiers: { "1K": "1024x1024" } },
  pricing: { kind: "perImage", microUsdPerImage: 40_000 },
};

const FISH: ManifestModel = {
  id: "fish-s2.1-pro",
  provider: "fishaudio",
  capability: "voice-tts",
  displayName: "Fish Audio S2.1 Pro",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 5000, audioFormat: "mp3" },
  pricing: { kind: "perCharacter", microUsdPerCharacter: 15 },
};

const stateWith = (patch: { disabled?: string[]; faults?: ClientState["app"]["routing"]["faults"] }) => ({
  ...FIXTURE_STATE,
  app: {
    ...FIXTURE_STATE.app,
    manifest: {
      ...FIXTURE_STATE.app.manifest!,
      models: [...FIXTURE_STATE.app.manifest!.models, NANO, GPT],
    },
    models: { disabled: patch.disabled ?? [] },
    recipes: [],
    routing: {
      defaults: FIXTURE_STATE.app.routing.defaults,
      faults: patch.faults ?? [],
    },
  },
});

const at = (path: string) =>
  renderToString(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

const providers = (path = "/settings/providers") => at(path);

it("shows a healthy Ollama runtime as ready even when no language model is installed", () => {
  const state = stateWith({});
  state.app.ollama = { source: "user-url", state: "ready", url: "http://127.0.0.1:11434", version: "test", detail: null };
  state.app.providers = [{ id: "ollama", configured: true, validation: "invalid", probes: [{ capability: "llm", available: false, reason: "Ollama is running but has no models pulled" }], fault: null }];
  __setStateForTest(state);
  const html = providers("/settings/providers?provider=ollama");
  const column = html.slice(0, html.indexOf('data-testid="provider-pane"'));
  assert.match(column, /Ollama<\/span><span class="fy-src__note fy-src__note--ok">ready/);
  assert.doesNotMatch(column, /Ollama<\/span><span class="fy-src__note">not answering/);
});
const models = (path = "/settings/models?half=cloud&kind=image") => at(path);

const cloudAi = () =>
  renderToString(
    <MemoryRouter>
      <SettingsGeneralScreen />
    </MemoryRouter>,
  );

/** SSR splits a text node at every interpolation, so a rendered string is checked without them. */
const plain = (html: string): string => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ");

/** One supplier's section on AI models, from its heading to the next. */
function sectionFor(html: string, name: string): string {
  const marker = 'data-testid="models-section"';
  let start = html.indexOf(marker);
  while (start !== -1) {
    const next = html.indexOf(marker, start + 1);
    const section = html.slice(start, next === -1 ? undefined : next);
    if (section.includes(`>${name}<`)) return section;
    start = next;
  }
  throw new Error(`no section for ${name}`);
}

describe("Providers holds the credential (SPEC-042 R-3, R-9, R-18)", () => {
  it("distinguishes a set key from a tested connection without rendering the credential (#1373)", () => {
    const state = stateWith({});
    state.app.providers = [{ id: "fal", configured: true, credentialFingerprint: "1C7D9A20", validation: "untested", probes: [], fault: null }];
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=fal");
    const pane = plain(html.slice(html.indexOf('data-testid="provider-pane"')));
    assert.match(pane, /untested/);
    assert.match(pane, /Not yet/);
    assert.match(pane, /Key\s+set/);
    assert.doesNotMatch(pane, /1C7D9A20|••••/);
    assert.doesNotMatch(pane, /connected/);
  });
  it("a key that authenticates but cannot pay is connected and says so, never rejected (issue 1167)", () => {
    // Fish Audio's API credit is its own balance: the key was accepted, the account cannot pay,
    // and "key rejected" with a Replace key would send the person to fix a key that is fine.
    const state = stateWith({});
    const reason = "the key authenticates but the balance is $0.00 — top up on fish.audio";
    state.app.providers = [{ id: "fishaudio", configured: true, credentialFingerprint: "1C7D9A20", validation: "valid", fault: null, lastValidated: "2026-09-14T03:05:21.000Z", probes: [
      { capability: "voice-tts", available: false, authenticated: true, reason },
      { capability: "voice-clone", available: false, authenticated: true, reason },
    ] }];
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=fishaudio");
    const pane = plain(html.slice(html.indexOf('data-testid="provider-pane"')));
    assert.match(pane, /can&#x27;t pay/);
    assert.doesNotMatch(pane, /key rejected/i);
    assert.match(pane, /top up on fish\.audio/, "the probe's own reason, on the Last tested line");
    assert.match(html.slice(0, html.indexOf('data-testid="provider-pane"')), /Fish Audio<\/span><span class="fy-src__note">can&#x27;t pay/);
    // The models page's group note carries the same word (issue 1191), never "Not unlocked by this key".
    state.app.manifest = { ...state.app.manifest!, models: [...state.app.manifest!.models, FISH] };
    __setStateForTest(state);
    const page = models("/settings/models?half=cloud&kind=voice-tts");
    const at = page.indexOf('class="fy-by__name">Fish Audio<');
    assert.ok(at >= 0, "the Fish Audio group is on the voice page");
    const group = page.slice(at, at + 1200);
    assert.match(group, /Can&#x27;t pay/);
    assert.doesNotMatch(group, /Not unlocked by this key/);
  });

  it("Codex has no row until the manifest routes a model to it", () => {
    __setStateForTest(stateWith({}));
    assert.doesNotMatch(plain(providers("/settings/providers")), /Codex/);
  });

  it("Codex is an external sign-in: the probe's words and the command, never a key box or an installer", () => {
    const state = stateWith({});
    state.app.manifest = { ...state.app.manifest!, models: [...state.app.manifest!.models, { ...GPT, id: "codex-image", provider: "codex", displayName: "Codex image" }] };
    const reason = "Codex is signed in with an API key — image generation needs a ChatGPT sign-in";
    state.app.providers = [{ id: "codex", configured: false, validation: "invalid", probes: [{ capability: "image", available: false, reason }], fault: null }];
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=codex");
    const pane = plain(html.slice(html.indexOf('data-testid="provider-pane"')));
    assert.match(pane, /sign-in needed/);
    assert.match(pane, /needs a ChatGPT sign-in/);
    assert.match(pane, /codex login/);
    assert.match(pane, /against your plan, not an API key/);
    assert.doesNotMatch(pane, /Install|Replace key|Save key/);
    assert.match(plain(html.slice(0, html.indexOf('data-testid="provider-pane"'))), /Codex/);
  });

  it("carries no model, and says one line about them", () => {
    __setStateForTest(stateWith({}));
    const html = providers("/settings/providers?provider=fal");
    assert.match(html, /data-screen="settings-providers"/);
    assert.doesNotMatch(html, /role="switch"/, "the switch is on AI models");
    assert.doesNotMatch(html, /Nano Banana 2/, "and so is the model");
    // The fixture's fal rows are one video model plus the image model added above.
    assert.match(plain(html), /2 FAL models, 2 of them on\.\s+AI models/);
  });

  it("opens on a connected provider, because a pane with no key answers nothing", () => {
    // fal has the fixture's only key but is also first in the column, so it proves nothing on
    // its own. Push it to keyless and give OpenAI the key: the pane must follow the key.
    const base = stateWith({});
    __setStateForTest({
      ...base,
      app: {
        ...base.app,
        providers: [
          { id: "fal", configured: false, validation: "untested", probes: [], fault: null },
          { id: "openai", configured: true, validation: "valid", probes: [], fault: null },
        ],
      },
    });
    const pane = providers().slice(providers().indexOf('data-testid="provider-pane"'));
    assert.match(plain(pane), /OpenAI\s+Language, Images\s+connected/);
  });

  it("notes only what needs attention beside a name in the column", () => {
    __setStateForTest(stateWith({}));
    const html = providers();
    const column = html.slice(0, html.indexOf('data-testid="provider-pane"'));
    // fal is connected and says nothing beside its name; OpenAI has no key and says so.
    assert.doesNotMatch(column, /FAL<\/span><span class="fy-src__note"/);
    assert.match(column, /OpenAI<\/span><span class="fy-src__note fy-src__note--idle">no key/);
    assert.match(column, /Higgsfield<\/span><span class="fy-src__note fy-src__note--idle">not signed in/);
  });

  it("offers MartLLM separately and explains what is shared before a key is added", () => {
    __setStateForTest(stateWith({}));
    const html = providers("/settings/providers?provider=martllm");
    assert.match(html, /MartLLM API key/);
    assert.match(html, /third-party sellers.*90 days/);
  });

  it("acts on a fact with a button that says its verb, never an icon alone", () => {
    __setStateForTest(stateWith({}));
    const html = providers("/settings/providers?provider=fal");
    for (const verb of ["Replace", "Remove", "Test again"]) {
      assert.match(html, new RegExp(`class="fy-act[^"]*"[^>]*><svg[^>]*>[\\s\\S]*?</svg><span>${verb}</span>`), verb);
    }
  });

  it("keeps the engine's machinery, and states its models as a count", () => {
    __setStateForTest(stateWith({}));
    const html = plain(providers("/settings/providers?provider=voxa"));
    assert.match(html, /THIS MACHINE/);
    assert.match(html, /Downloads/);
    assert.doesNotMatch(html, /role="switch"/);
  });

  it("an engine's row always says its state, a running one included (issue 1191)", () => {
    const state = stateWith({});
    const engine = { state: "ready" as const };
    state.app.voiceRuntime = {
      source: "bundled",
      configured: true,
      bundledAvailable: true,
      executableName: "voxa.exe",
      version: "1.0.0",
      protocolVersion: 1,
      architecture: "x64",
      expectedArchitecture: "x64",
      processState: "healthy",
      endpointCompatible: true,
      failureCategory: null,
      detail: "running",
      configurationWarning: null,
      engines: ["kokoro", "whisper"],
      engineStatus: { kokoro: engine, phonemizer: engine, whisper: engine },
    } as ClientState["app"]["voiceRuntime"];
    state.app.comfyui = null;
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=voxa");
    const column = html.slice(0, html.indexOf('data-testid="provider-pane"'));
    assert.match(column, /Local speech<\/span><span class="fy-src__note fy-src__note--ok">running/);
    assert.match(column, /ComfyUI<\/span><span class="fy-src__note">not started/, "an engine nothing has launched says so, on the standalone host too");
    assert.match(column, /Ollama<\/span><span class="fy-src__note(?: fy-src__note--ok| fy-src__note--idle)?">(untested|not answering|answering)/);
  });

  it("an account out of credit says so, never that the key was rejected (issue 2418)", () => {
    const state = stateWith({});
    state.app.providers = [{ id: "openai", configured: true, credentialFingerprint: "1C7D9A20", validation: "invalid", probes: [], fault: "openai: image generation failed (HTTP 429): You have no credits remaining. Add credits to continue" }];
    __setStateForTest(state);
    const pane = plain(providers("/settings/providers?provider=openai"));
    assert.match(pane, /out of credit/i);
    assert.doesNotMatch(pane, /key rejected|the credential was/i);
  });

  it("a key the store could not hold is not saved, never rejected (issue 1191)", () => {
    const state = stateWith({});
    state.app.providers = [{ id: "fal", configured: false, validation: "untested", probes: [], fault: "the key was not saved — credential encryption is unavailable on this machine", faultKind: "not-saved" }];
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=fal");
    assert.match(html.slice(0, html.indexOf('data-testid="provider-pane"')), /FAL<\/span><span class="fy-src__note">not saved/);
    const pane = plain(html.slice(html.indexOf('data-testid="provider-pane"')));
    assert.match(pane, /not saved/);
    assert.doesNotMatch(pane, /key rejected/i);
    assert.match(pane, /credential encryption is unavailable on this machine/, "the store's own reason");
  });

  it("a key the store could not clear is still the one held: not cleared, and its models stay on (codex on PR 1195)", () => {
    const state = stateWith({});
    state.app.providers = [{ id: "fal", configured: true, credentialFingerprint: "1C7D9A20", validation: "valid", lastValidated: "2026-09-15T05:05:21.000Z", probes: [{ capability: "image", available: true }, { capability: "video", available: true }], fault: "the key was not cleared — the file is read-only", faultKind: "not-cleared" }];
    __setStateForTest(state);
    const html = providers("/settings/providers?provider=fal");
    assert.match(html.slice(0, html.indexOf('data-testid="provider-pane"')), /FAL<\/span><span class="fy-src__note">not cleared/);
    assert.doesNotMatch(plain(html.slice(html.indexOf('data-testid="provider-pane"'))), /not saved|key rejected/i);
    // On AI models the group is untroubled: the key the provider holds is the one it always had.
    const page = models("/settings/models?half=cloud&kind=image");
    const at = page.indexOf('class="fy-by__name">FAL<');
    assert.ok(at >= 0);
    assert.match(page.slice(at, at + 400), /1 of 1 on/, "the image kind: on, untroubled");
    assert.doesNotMatch(page.slice(at, at + 400), /Replace key/);
  });
});

describe("AI models holds the switch (SPEC-042 R-4, R-8, R-12, R-13)", () => {
  it("draws every kind at once, in its half, with its count", () => {
    __setStateForTest(stateWith({}));
    const html = models("/settings/models");
    assert.match(html, /data-screen="settings-models"/);
    const column = plain(html.slice(0, html.indexOf('class="fy-cols__pane"')));
    assert.match(column, /Cloud\s+Images\s+2\s+Video\s+1/);
  });

  it("groups one kind's models by who supplies them, in the column's order", () => {
    __setStateForTest(stateWith({}));
    const html = models();
    assert.match(sectionFor(html, "FAL"), /Nano Banana 2/);
    assert.match(sectionFor(html, "OpenAI"), /GPT Image 2/);
    assert.ok(html.indexOf(">FAL<") < html.indexOf(">OpenAI<"), "fal before OpenAI, as Providers lists them");
    assert.doesNotMatch(sectionFor(html, "FAL"), /GPT Image 2/, "and not under the wrong supplier");
  });

  it("counts how many of how many at the supplier's heading, so a key's offer is a number", () => {
    __setStateForTest(stateWith({}));
    assert.match(plain(sectionFor(models(), "FAL")), /1 of 1 on/);
    __setStateForTest(stateWith({ disabled: ["nano-banana-2"] }));
    assert.match(plain(sectionFor(models(), "FAL")), /0 of 1 on/);
  });

  it("draws an image model as a tile with a switch, and a switched-off one as a ghost", () => {
    __setStateForTest(stateWith({}));
    const on = sectionFor(models(), "FAL");
    assert.match(on, /data-testid="model-tile"/);
    assert.match(on, /role="switch"[^>]*aria-checked="true"/);
    assert.doesNotMatch(on, /fy-mtile--out/);
    __setStateForTest(stateWith({ disabled: ["nano-banana-2"] }));
    const off = sectionFor(models(), "FAL");
    assert.match(off, /fy-mtile--out/, "off keeps the picture at reduced weight");
    assert.match(off, /role="switch"[^>]*aria-checked="false"/);
    assert.match(off, /Nano Banana 2/, "and is never hidden");
  });

  it("carries the credential's remedy at the heading of a supplier with no key, and leaves its switches inert", () => {
    __setStateForTest(stateWith({}));
    const openai = sectionFor(models(), "OpenAI");
    assert.match(openai, /class="fy-by__fix"[^>]*>Add a key</, "the remedy, once, at the heading");
    assert.doesNotMatch(openai, /\d of \d on/, "no on-count without a key");
    const button = openai.slice(openai.indexOf("<button"), openai.indexOf("</button>"));
    assert.match(openai.slice(openai.indexOf('role="switch"') - 200, openai.indexOf('role="switch"') + 200), /disabled/);
    assert.ok(button.length > 0);
  });

  it("names the sign-in, not a key, for a supplier whose credential is external (issue 137)", () => {
    const base = stateWith({});
    __setStateForTest({
      ...base,
      app: {
        ...base.app,
        manifest: {
          ...base.app.manifest,
          models: [
            ...base.app.manifest.models,
            { ...GPT, id: "soul", provider: "higgsfield", displayName: "Higgsfield Soul" },
          ],
        },
      },
    });
    assert.match(sectionFor(models(), "Higgsfield"), /class="fy-by__fix"[^>]*>Sign in</);
  });

  it("renders the remedy in place, never as a route to Providers (R-4)", async () => {
    // The previous split died of exactly this: Cloud AI shipped an `Open Providers` button
    // because the switch it filtered by lived on another tab. So the remedy is pressed, for real:
    // the key line opens under the heading and the page is still AI models.
    const dom = parseHTML("<!doctype html><html><body></body></html>");
    Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
    // A DOM for this case alone; the rest of the file renders to strings.
    const globals = { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0) };
    const before = Object.fromEntries(Object.keys(globals).map((key) => [key, (globalThis as Record<string, unknown>)[key]]));
    Object.assign(globalThis, globals);
    __setStateForTest(stateWith({}));
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    const view = dialogRoot(host);
    dom.document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(
        <MemoryRouter initialEntries={["/settings/models?half=cloud&kind=image"]}>
          <App />
        </MemoryRouter>,
      ));
      const section = [...view.querySelectorAll<HTMLElement>('[data-testid="models-section"]')].find((node) => node.textContent?.includes("OpenAI"))!;
      const remedy = section.querySelector<HTMLButtonElement>(".fy-by__fix")!;
      assert.equal(remedy.textContent, "Add a key");
      assert.equal(remedy.getAttribute("aria-expanded"), "false");
      await act(async () => remedy.click());
      assert.equal(remedy.getAttribute("aria-expanded"), "true", "the remedy is a disclosure");
      assert.ok(section.querySelector('input[type="password"], input[aria-label*="key" i]'), "and what it discloses is the key line, here");
      assert.ok(view.querySelector('[data-screen="settings-models"]'), "the page is still AI models — nothing went to Providers");
    } finally {
      await act(async () => root.unmount());
      __setStateForTest(FIXTURE_STATE);
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
        else (globalThis as Record<string, unknown>)[key] = value;
      }
    }
  });

  it("does not offer models the key cannot reach, capability by capability", () => {
    // A key can authenticate and still not do images. The pickers already exclude those rows;
    // the section must not count them on or let them be switched.
    const base = stateWith({});
    __setStateForTest({
      ...base,
      app: {
        ...base.app,
        providers: [
          {
            id: "fal",
            configured: true,
            validation: "valid",
            probes: [
              { capability: "image", available: false, reason: "not entitled" },
              { capability: "video", available: true },
            ],
            fault: null,
          },
        ],
      },
    });
    const image = sectionFor(models("/settings/models?half=cloud&kind=image"), "FAL");
    assert.match(image, /Not unlocked by this key/);
    assert.doesNotMatch(image, /\d of \d on/);
    const video = sectionFor(models("/settings/models?half=cloud&kind=video"), "FAL");
    assert.match(plain(video), /1 of 1 on/, "the capability the key does unlock still counts");
  });

  it("prices each model in the unit it is billed in", () => {
    __setStateForTest(stateWith({}));
    assert.match(models(), /\$0\.08/, "per image");
    assert.match(models("/settings/models?half=cloud&kind=video"), /\$0\.02 \/ second/, "per second, because a bare figure would mislead");
  });

  it("lands a remedy that names a model on that model's kind (R-21)", () => {
    __setStateForTest(stateWith({}));
    const html = models("/settings/models?model=seedance-2.0");
    assert.match(plain(html.slice(html.indexOf('class="fy-cols__pane"'))), /Video\s+Cloud/);
    assert.match(html, /Seedance 2\.0/);
  });
});

describe("General, when a routed model is switched off", () => {
  const STRANDED = {
    ...FIXTURE_STATE.app.routing,
    faults: [
      {
        capability: "video" as const,
        modelId: "seedance-2.0",
        reason: "Seedance 2.0 is routed here but switched off in AI models — pick another model, or turn it back on",
      },
    ],
  };

  it("flags the strand on its own row, and nowhere above the list (design turn 149)", () => {
    __setStateForTest(stateWith({ disabled: ["seedance-2.0"], faults: STRANDED.faults }));
    const html = cloudAi();
    // One fault, one place: the state cell beside the control, in the warning colour with its
    // dot. The callout that said the same thing above the rows is gone.
    assert.match(html, /fy-fact__state--warn"><span class="fy-set__dot fy-set__dot--warn"[^>]*><\/span>turned off</);
    assert.ok(!html.includes("has nowhere to go"));
  });

  it("says turned off, not needs a key — the two strands have different repairs", () => {
    __setStateForTest(stateWith({ disabled: ["seedance-2.0"], faults: STRANDED.faults }));
    const html = cloudAi();
    assert.match(html, /class="fy-fact__state fy-fact__state--warn">.*?turned off</);
    assert.ok(!html.includes("no key"), "fal has a key; the model is simply off");
  });

  it("never re-routes: the switched-off model is still what the row shows", () => {
    __setStateForTest(stateWith({ disabled: ["seedance-2.0"], faults: STRANDED.faults }));
    const html = cloudAi();
    assert.ok(html.includes("Seedance 2.0"), "shown, flagged, and left exactly where it was");
  });
});
