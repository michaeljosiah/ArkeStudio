import { useState, type ReactNode } from "react";
import { SetupRepairControl } from "../components/setup-repair-control.js";
import { useNavigate, useSearchParams } from "react-router";
import {
  ENGINE_LABEL,
  ACE_MUSIC_MODEL,
  ENGINE_PROVIDERS,
  PROVIDERS as PROVIDER_TABLE,
  comfyUiWeightsComponentId,
  engineFloorClause,
  upscaleRateCopy,
  balanceFaulted,
  credentialFaulted,
  deriveCapabilityAvailability,
  engineOfProvider,
  modelPriceCopy,
  packModelRefusal,
  isImageProviderId,
  modelEligible,
  modelCapabilityCopy,
  residencyNote,
  type EngineId,
  type ManifestModel,
  type ProviderId,
  type SetupComponent,
} from "@arke-studio/contracts";
import { Button, cx } from "../components/ui.js";
import { AceMusicControls, aceMusicLabel } from "../components/ace-music.js";
import { Cloud, Monitor, RefreshCw } from "../components/icons.js";
import { OnYourPC } from "../components/on-your-pc.js";
import { SamplingLine, hasSampling } from "../components/local-sampling.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { SetupTransferControl } from "../components/setup-transfer-control.js";
import { SetupRemoveControl } from "../components/setup-remove-control.js";
import {
  setModelEnabled,
  setupInstall,
  setupRetry,
  testLocalVoice,
  useSetup,
  useStore,
  verifyComfyUiRecipe,
} from "../lib/store.js";
import { eligibilityInputs } from "../components/dispatch-bar.js";
import { recipeFacts } from "./engine-panes.js";
import { LocalModelRow, entryStatusLine, localEntries, type Entry } from "./local-models.js";
import { cannotPay, KEYED_PROVIDERS, ProviderKeyLine, ProviderToolLine } from "./settings-providers.js";
import {
  CAPABILITY_ROWS, HalfHeading, RuntimeStatus, kindId, kindOf, sizeMb, type CapabilityRow,
  type RuntimeTone,
} from "./settings-parts.js";
import { ProviderMark } from "../components/provider-mark.js";

/**
 * Settings · AI models (SPEC-042 R-1, R-8, R-12..R-16). What can I make, with what, and is it on.
 *
 * The second column is the kinds — `Cloud` above, `On this machine` below, every kind present
 * at once with its count — so Speech-to-Text exists for somebody who has not scrolled an engine
 * pane to find it. The pane is one kind's models, grouped by who supplies them: a provider for
 * a cloud model, the engine that hosts it for a local one (SPEC-034 R-7, kept). Images and
 * Video are tiles with a picture on top and air around them; every other kind is rows, because
 * a card over a language model is a box with the row's words in it.
 *
 * **The switch is here, and so is the credential's remedy** (R-4). A supplier that cannot be
 * reached says so once, at its heading, and the heading's control renders Providers' own key or
 * sign-in row in place — never a route to Providers. SPEC-033 R-7 asks for exactly this, and
 * turn 112 merged the two surfaces because the previous split met it with a navigation button.
 * If `Add a key` ever becomes one, the split has regressed and the fix is to restore the control.
 *
 * Nothing here derives a fact another surface owns. A local model's facts are `localEntries`
 * and `recipeFacts`, the same projections its row read on Providers; a cloud model's
 * switchability is `deriveCapabilityAvailability`, the same question the pickers ask.
 */

type Half = "cloud" | "local";

const HALF_LABEL: Record<Half, string> = { cloud: "Cloud", local: "On this machine" };

/** Which half a model is drawn in (R-8): the provider table's own flag, which SPEC-033 R-2 splits on. */
function halfOf(model: ManifestModel): Half {
  return !isImageProviderId(model.provider) && PROVIDER_TABLE[model.provider].local ? "local" : "cloud";
}

/** A kind that earns a picture (R-13): the two whose output is something you look at. */
function isVisual(row: CapabilityRow): boolean {
  return row.capabilities.includes("image") || row.capabilities.includes("video");
}

interface Kind {
  row: CapabilityRow;
  models: ManifestModel[];
}

/**
 * Upscale, its own kind under On this machine (design 178c). An upscaler's capability is video —
 * that is what it makes — but it is not a video model anyone generates with, so it is drawn under
 * a kind of its own right after Video rather than as a fourth Video tile. Local to this screen:
 * the capability rows stay one per capability, which is what every other surface reads.
 */
const UPSCALE_ROW: CapabilityRow = { label: "Upscale", capabilities: ["video"] };

/** The kind a model is drawn under here: Upscale for an upscaler, its capability's row otherwise. */
function rowOf(model: ManifestModel): CapabilityRow {
  return model.upscale !== undefined ? UPSCALE_ROW : kindOf(model);
}

/** A kind's address in the URL: its capability, or `upscale` for the one kind that shares one. */
function kindKey(row: CapabilityRow): string {
  return row === UPSCALE_ROW ? "upscale" : kindId(row);
}

/** The kinds a half draws, in R-8's order, and only where a model exists in that half. */
function kindsFor(models: readonly ManifestModel[], half: Half): Kind[] {
  const rows = CAPABILITY_ROWS.flatMap((row) => (row.capabilities.includes("video") ? [row, UPSCALE_ROW] : [row]));
  return rows.map((row) => ({
    row,
    models: models.filter((m) => halfOf(m) === half && rowOf(m) === row),
  })).filter((k) => k.models.length > 0);
}

/** The picture's band: the sample's poster where the manifest carries one, a plain plate where not (R-17). */
function TilePicture({ model, ghost, bar }: { model: ManifestModel; ghost: boolean; bar?: number }) {
  return (
    <div className={cx("fy-mtile__pic", ghost && "fy-mtile__pic--ghost")}>
      {model.sample !== undefined && <img src={`./samples/${model.sample.poster}`} alt="" />}
      {bar !== undefined && (
        <span className="fy-mtile__bar">
          <span style={{ width: `${bar}%` }} />
        </span>
      )}
    </div>
  );
}

/** A model this studio offers, or does not. The switch is the whole tile's control (R-13). */
function ModelSwitch({ model, enabled, usable }: { model: ManifestModel; enabled: boolean; usable: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={model.displayName}
      disabled={!usable}
      className={cx("fy-prov__switch", enabled && "is-on")}
      onClick={() => setModelEnabled(model.id, !enabled)}
    >
      <span />
    </button>
  );
}

/** A supplier's section: its mark, its name, and on the right its count or its remedy (R-12). */
function Section({
  id,
  name,
  right,
  disclosure,
  children,
}: {
  id: string;
  name: string;
  right: ReactNode;
  /** The credential's own control, rendered under the heading where the remedy was pressed (R-4). */
  disclosure?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="fy-by" data-testid="models-section">
      <div className="fy-by__head">
        <ProviderMark id={id} label={name} />
        <span className="fy-by__name">{name}</span>
        <span style={{ flex: 1 }} />
        {right}
      </div>
      {disclosure !== undefined && <div className="fy-by__credential">{disclosure}</div>}
      {children}
    </section>
  );
}

/**
 * One cloud provider's models of one kind. Switchable only once the credential reaches them: a
 * model this studio cannot reach is not a choice, and letting it be switched on would put it in
 * pickers that must then refuse it.
 */
function CloudSection({ provider, models, visual }: { provider: ProviderId; models: ManifestModel[]; visual: boolean }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const info = PROVIDER_TABLE[provider];
  const status = (state?.app.providers ?? []).find((p) => p.id === provider);
  const disabled = new Set(state?.app.models.disabled ?? []);
  const external = info.credential === "external";
  // A store's fault — a key not saved, or not cleared — leaves the credential the provider
  // holds as it was, so it troubles nothing here (codex on PR 1195).
  const troubled = !balanceFaulted(status) && (credentialFaulted(status) || status?.validation === "invalid");
  const unpaid = cannotPay(status) || balanceFaulted(status);
  // What this credential actually unlocks, capability by capability — the same question the
  // generation pickers ask. A key can authenticate and still not do images.
  const unlocked = new Set(
    deriveCapabilityAvailability(state?.app.providers ?? [])
      .filter((a) => a.via.includes(provider))
      .map((a) => a.capability),
  );
  const reaches = (m: ManifestModel): boolean => unlocked.has(m.capability);
  const reachable = models.some(reaches);
  const on = models.filter((m) => reaches(m) && !disabled.has(m.id)).length;
  // The remedy, once, at the heading (R-4): what is missing and the control that supplies it.
  const remedy = !status?.configured
    ? external
      ? "Sign in"
      : "Add a key"
    : troubled
      ? external
        ? "Sign in again"
        : "Replace key"
      : !reachable
        ? unpaid
          ? "Can't pay"
          : external
            ? "Not unlocked by this account"
            : "Not unlocked by this key"
        : null;
  const right =
    remedy === null ? (
      <span className="fy-by__state">{`${on} of ${models.length} on`}</span>
    ) : isRemoteSession() ? (
      <OnYourPC>{external ? "sign-in" : `the key · ${status?.configured ? "set" : "not set"}`}</OnYourPC>
    ) : (
      <button type="button" className="fy-by__fix" aria-expanded={open} onClick={() => setOpen(!open)}>
        {remedy}
      </button>
    );
  return (
    <Section
      id={provider}
      name={info.displayName}
      right={right}
      disclosure={open ? external ? <ProviderToolLine id={provider} /> : <ProviderKeyLine id={provider} /> : undefined}
    >
      {visual ? (
        <div className="fy-tiles">
          {models.map((model) => {
            const enabled = reaches(model) && !disabled.has(model.id);
            return (
              <div key={model.id} className={cx("fy-mtile", !enabled && "fy-mtile--out")} data-testid="model-tile">
                {!model.packModel && <TilePicture model={model} ghost={!enabled} />}
                <div className="fy-mtile__body">
                  <div className="fy-mtile__row">
                    <span className="fy-mtile__name">{model.displayName}</span>
                    {model.unverified === true && <em className="fy-prov__unverified">UNVERIFIED</em>}
                    <ModelSwitch model={model} enabled={enabled} usable={reaches(model)} />
                  </div>
                  <div className="fy-mtile__meta">
                    <span>{modelPriceCopy(model)}</span>
                  </div>
                  {model.packModel && <div style={{ overflowWrap: "anywhere" }}>
                    <div>{model.packModel.model.vendorModel} · v{model.packModel.version}</div>
                    <div>{model.packModel.model.pricing.source} · {model.packModel.model.pricing.asOf}</div>
                    <div>{packModelRefusal(model, eligibilityInputs(state))}</div>
                  </div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="fy-rows">
          {models.map((model) => {
            const enabled = reaches(model) && !disabled.has(model.id);
            return (
              <div key={model.id} className={cx("fy-set__row", !enabled && "fy-set__row--out")} data-testid="model-row">
                <ModelSwitch model={model} enabled={enabled} usable={reaches(model)} />
                <span className="fy-rows__name">{model.displayName}</span>
                {model.unverified === true && <em className="fy-prov__unverified">UNVERIFIED</em>}
                <span style={{ flex: 1 }} />
                <span className="fy-rows__at">{modelPriceCopy(model)}</span>
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

/** What a local tile prints, whichever projection it came from (R-16). */
interface LocalFacts {
  model: ManifestModel;
  at: string | undefined;
  word: string;
  tone: RuntimeTone | undefined;
  /** Drawn across the foot of the picture while the weights move (R-16). */
  bar: number | undefined;
  reason: { text: string; warn: boolean } | undefined;
  /** SPEC-028 R-35's refusal of a model that is otherwise installed, or the switch-off. */
  note: string | undefined;
  recommended: boolean;
  dim: boolean;
  ready: boolean;
  controls: ReactNode;
  recipe: boolean;
}

/** The facts for a manifest row the engine has not answered for — the row's own, verbatim. */
function entryFacts(entry: Entry, onOpenDownloads: () => void): LocalFacts {
  const elsewhere = entry.locality === "remote";
  const moving = entry.component !== undefined && (entry.component.state === "downloading" || entry.component.state === "paused");
  const controls = elsewhere ? null : isRemoteSession() ? <OnYourPC>model installation and removal</OnYourPC> : (
    <>
      {entry.component !== undefined && <SetupTransferControl component={entry.component} />}
      {entry.state === "available" && entry.closure !== undefined && (
        <Button onClick={() => setupInstall(entry.component!.id)}>Install · {sizeMb(entry.closure.downloadMb)}</Button>
      )}
      {entry.state === "needs-attention" && entry.component !== undefined && (
        entry.component.repairRequired === true ? <SetupRepairControl component={entry.component} /> :
        <button type="button" className="fy-set__link" onClick={() => setupInstall(entry.component!.id)}>Retry</button>
      )}
      {entry.state === "installed" && entry.component?.removable === true && (
        <SetupRemoveControl component={entry.component} />
      )}
      {moving && (
        <button type="button" className="fy-set__link" onClick={onOpenDownloads}>
          Downloads
        </button>
      )}
    </>
  );
  return {
    model: entry.model,
    at: entry.sizeMbytes !== undefined ? sizeMb(entry.sizeMbytes) : undefined,
    word: entryStatusLine(entry),
    tone: !elsewhere && (entry.state === "unsupported" || entry.state === "needs-attention") ? "warn" : undefined,
    bar: moving && entry.component !== undefined ? Math.round((entry.component.bytesDone / Math.max(entry.component.bytesTotal, 1)) * 100) : undefined,
    reason:
      entry.reason && (entry.state === "unsupported" || entry.state === "needs-attention")
        ? { text: entry.reason, warn: !elsewhere && entry.state === "unsupported" }
        : undefined,
    note: [entry.ineligible, entry.residency].filter(Boolean).join(" ") || undefined,
    recommended: entry.recommended,
    dim: !elsewhere && entry.declined,
    ready: entry.state === "installed",
    controls,
    recipe: false,
  };
}

/** A ComfyUI recipe's facts, from the readiness the engine reported and the weights beside it. */
function recipeTileFacts(
  model: ManifestModel,
  recipe: NonNullable<ReturnType<typeof useStore>["state"]>["app"]["comfyui"] extends infer C
    ? C extends { recipes: readonly (infer R)[] }
      ? R
      : never
    : never,
  weights: SetupComponent | undefined,
  gated: { fit?: "runs-well" | "runs-slowly" | "insufficient" | "unsupported" | "unknown"; reason?: string } | undefined,
  recommended: boolean,
  disabled: boolean,
  eligible: boolean,
  residency?: string,
): LocalFacts {
  const facts = recipeFacts(recipe, weights, gated);
  const controls = isRemoteSession() ? <OnYourPC>model installation and repair</OnYourPC> : (
    <>
      {weights?.state === "available" && (
        <Button onClick={() => setupRetry(weights.id)}>Download · {sizeMb(weights.sizeMb)}</Button>
      )}
      {weights !== undefined && <SetupTransferControl component={weights} />}
      {(weights?.state === "failed" || weights?.state === "blocked" || weights?.state === "skipped") &&
        weights.repairRequired !== true && (
          <button type="button" className="fy-set__link" onClick={() => setupRetry(weights.id)}>
            Retry
          </button>
        )}
      {/* For the file that is on disk, intact, and not the bytes the recipe pins — the one case
          Retry cannot answer, because presence is completion to it. */}
      {(facts.settled || weights?.repairRequired === true) && weights !== undefined && (
        <SetupRepairControl component={weights} />
      )}
      <button type="button" className="fy-set__link" onClick={() => verifyComfyUiRecipe(recipe.recipeId)}>
        Re-verify
      </button>
    </>
  );
  // An engine below the upscaler's floor is said in the clause Upscale is refused with (178d).
  const floor = model.upscale !== undefined && recipe.state === "disabled" && recipe.reasonKind === "engine"
    ? engineFloorClause(model.upscale.minEngineVersion)
    : null;
  return {
    model,
    at: weights !== undefined ? sizeMb(weights.sizeMb) : undefined,
    word: floor ?? facts.word,
    tone: facts.tone,
    bar: facts.moving || facts.paused ? facts.pct : undefined,
    reason: floor !== null ? undefined : facts.reason,
    note: [disabled ? "turned off in AI models" : recipe.state === "unknown" && eligible ? "Generation is allowed." : undefined, residency].filter(Boolean).join(" ") || undefined,
    recommended,
    dim: facts.dim,
    ready: recipe.state === "ready",
    controls,
    recipe: true,
  };
}

/** A local model as a tile: name, size, state, the controls its row had, and its one clause (R-13, R-16). */
function LocalTile({ facts }: { facts: LocalFacts }) {
  // Generate's "Edit in Settings" lands here with the model and `sampling` named (design 177c).
  const [params] = useSearchParams();
  const { state } = useStore();
  const askedSampling = params.get("model") === facts.model.id && params.get("sampling") === "1";
  return (
    <div
      className={cx("fy-mtile", facts.dim && "fy-mtile--out")}
      data-testid={facts.recipe ? "comfyui-recipe" : "model-tile"}
    >
      <TilePicture model={facts.model} ghost={facts.dim} bar={facts.bar} />
      <div className="fy-mtile__body">
        <div className="fy-mtile__row">
          <span className="fy-mtile__name">{facts.model.displayName}</span>
          {facts.recommended && <span className="fy-prov__unverified">recommended</span>}
        </div>
        <div className="fy-mtile__meta">
          {facts.at !== undefined && <span>{facts.at}</span>}
          <span style={{ flex: 1 }} />
          <RuntimeStatus tone={facts.tone}>{facts.word}</RuntimeStatus>
        </div>
        {/* The terms matter before a large download (issue 1226), even when readiness cannot
            get past an unreachable engine. Keep the measured reason below. */}
        {facts.model.id === "comfyui-qwen21-image" && (
          <div className="fy-set__why">
            <span>Noncommercial research · <a className="fy-set__link" href="https://huggingface.co/Qwen/Qwen-Image-2.1/blob/790c92633540aa0cb11d9abf19eb46d861714758/LICENSE" target="_blank" rel="noopener noreferrer">Licence</a></span>
          </div>
        )}
        {facts.recipe && hasSampling(facts.model) && <SamplingLine model={facts.model} openOnMount={askedSampling} />}
        {/* What an upscaler does and its rate on this machine, measured, or a dash (178c). */}
        {facts.model.upscale !== undefined && (
          <div className="fy-mtile__meta" data-testid="upscale-rate">
            <span>{`Video to ${facts.model.upscale.size}`}</span>
            <span style={{ flex: 1 }} />
            <span>{upscaleRateCopy(state?.app.localSampling?.rates?.[facts.model.id])}</span>
          </div>
        )}
        <div className="fy-mtile__does">{facts.controls}</div>
        {((facts.model.accepts.referenceVideos ?? 0) > 0 || (facts.model.accepts.referenceAudio ?? 0) > 0) && (
          <div className="fy-mtile__meta">{modelCapabilityCopy(facts.model)}</div>
        )}
        {facts.reason !== undefined && (
          <div className="fy-set__why">
            <span className={cx("fy-set__dot", facts.reason.warn && "fy-set__dot--warn")} />
            <span>{facts.reason.text}</span>
          </div>
        )}
        {facts.note !== undefined && (
          <div className="fy-set__why">
            <span className="fy-set__dot fy-set__dot--warn" />
            <span>{facts.note}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** A recipe with no picture — the cloned voice — as a row, from the same facts a tile reads. */
function RecipeRow({ facts }: { facts: LocalFacts }) {
  return (
    <div className={cx("fy-set__row", "fy-set__row--stack", facts.dim && "fy-set__row--off")} data-testid="comfyui-recipe">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div className="fy-set__name fy-set__name--wide">
          <div className="fy-set__title">{facts.model.displayName}</div>
        </div>
        {facts.recommended && <span className="fy-prov__unverified">recommended</span>}
        <RuntimeStatus tone={facts.tone}>{[facts.word, facts.at].filter(Boolean).join(" · ")}</RuntimeStatus>
        {facts.controls}
      </div>
      {facts.bar !== undefined && (
        <div className="fy-set__bar">
          <div className="fy-set__barfill" style={{ width: `${facts.bar}%` }} />
        </div>
      )}
      {facts.reason !== undefined && (
        <div className="fy-set__why">
          <span className={cx("fy-set__dot", facts.reason.warn && "fy-set__dot--warn")} />
          <span>{facts.reason.text}</span>
        </div>
      )}
      {facts.note !== undefined && (
        <div className="fy-set__why">
          <span className="fy-set__dot fy-set__dot--warn" />
          <span>{facts.note}</span>
        </div>
      )}
    </div>
  );
}

/**
 * One engine's models of one kind (R-12): headed by the engine, so Voxa is one section carrying
 * Kokoro and whisper.cpp, and read from the same two projections the rows read on Providers —
 * `recipeFacts` for a recipe the engine has answered for, `localEntries` for everything else.
 */
// Ming runs its own speech worker; sharing setup dependencies does not make it a ComfyUI model.
type ModelSupplier = EngineId | "ming";
const modelSupplier = (provider: ManifestModel["provider"]): ModelSupplier | undefined =>
  isImageProviderId(provider) ? undefined : provider === "ming" ? "ming" : engineOfProvider(provider);

function LocalSection({ engine, models, visual }: { engine: ModelSupplier; models: ManifestModel[]; visual: boolean }) {
  const { state } = useStore();
  const setup = useSetup();
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const components = setup?.components ?? [];
  const comfyui = state?.app.comfyui ?? null;
  const disabled = new Set(state?.app.models.disabled ?? []);
  const recipes = new Map((comfyui?.recipes ?? []).map((r) => [r.recipeId, r]));
  const answered = new Set(recipes.keys());
  const gatedById = new Map((state?.app.runtime?.models ?? []).map((m) => [m.modelId, m]));
  const remote = engine === "comfyui" && comfyui?.engine.locality === "remote";
  const onOpenDownloads = () => navigate("/settings/downloads");

  const entriesByProvider = new Map(
    (engine === "ming" ? ["ming" as const] : ENGINE_PROVIDERS[engine]).map((provider) => [provider, localEntries(state, components, provider, answered)]),
  );
  const ids = new Set(models.map((m) => m.id));
  const items = models.map((model) => {
    const recipe = recipes.get(model.id);
    if (recipe !== undefined) {
      const weights = components.find((c) => c.id === comfyUiWeightsComponentId(model.id));
      const gated = gatedById.get(model.id);
      return {
        model,
        entry: undefined,
        facts: recipeTileFacts(
          model,
          recipe,
          weights,
          gated,
          state?.app.runtime?.recommended[model.capability] === model.id,
          disabled.has(model.id),
          modelEligible(model, eligibilityInputs(state)),
          residencyNote(state?.app.residency?.find((reading) => reading.provider === model.provider && reading.model === model.id)),
        ),
      };
    }
    const entry = isImageProviderId(model.provider) ? undefined : entriesByProvider.get(model.provider)?.find((e) => e.model.id === model.id);
    return { model, entry, facts: entry !== undefined ? entryFacts(entry, onOpenDownloads) : undefined };
  });
  const ready = items.filter((i) => i.facts?.ready === true).length;
  const unchecked = items.filter((i) => recipes.get(i.model.id)?.state === "unknown").length;
  const right = (
    <span className="fy-by__state">{remote ? "elsewhere" : unchecked > 0 ? `${ready} ready · ${unchecked} unchecked` : `${ready} of ${ids.size} ready`}</span>
  );
  return (
    <Section id={engine} name={engine === "ming" ? PROVIDER_TABLE.ming.displayName : ENGINE_LABEL[engine]} right={right}>
      {visual ? (
        <div className="fy-tiles">{items.map((i) => i.facts && <LocalTile key={i.model.id} facts={i.facts} />)}</div>
      ) : (
        <div className="fy-rows">
          {items.map((i) =>
            i.entry !== undefined ? (
              <LocalModelRow
                key={i.model.id}
                entry={i.entry}
                open={open === i.model.id}
                onToggle={() => setOpen(open === i.model.id ? null : i.model.id)}
                onOpenDownloads={onOpenDownloads}
                // A speaking sample is a voice's picture (R-14), and the local voice test is the
                // one sample this build can make: it reads with the model Voxa reads with.
                {...(i.model.provider === "kokoro" && i.entry.state === "installed" ? { play: () => testLocalVoice() } : {})}
              />
            ) : i.facts !== undefined ? (
              <RecipeRow key={i.model.id} facts={i.facts} />
            ) : null,
          )}
        </div>
      )}
    </Section>
  );
}

/**
 * Every model there is to draw: the manifest's, plus any recipe the engine has answered for
 * that the manifest snapshot does not carry. A recipe the engine reports is a ComfyUI model
 * whether or not this build's manifest lists it (SPEC-034 R-7: the recipe list takes what the
 * engine has answered for), and dropping it would withhold the one row with the Download for
 * the files it says are missing.
 */
function allModels(state: ReturnType<typeof useStore>["state"]): ManifestModel[] {
  const manifest = state?.app.manifest?.models ?? [];
  const known = new Set(manifest.map((m) => m.id));
  const recipes = (state?.app.comfyui?.recipes ?? [])
    .filter((r) => !known.has(r.recipeId))
    .map(
      (r): ManifestModel => ({
        id: r.recipeId,
        provider: "comfyui",
        capability: r.capability,
        displayName: r.displayName,
        accepts: { referenceImages: 0, startFrame: false, endFrame: false },
        limits: {},
        pricing: { kind: "unmetered" },
      }),
    );
  // A dedicated Cut tool. Listing the installed runtime here must never opt general
  // music requests into a provider outside the routing manifest.
  const score = state?.app.aceMusic && !isRemoteSession() && !known.has(ACE_MUSIC_MODEL.id) ? [ACE_MUSIC_MODEL] : [];
  return [...manifest, ...recipes, ...score];
}

export function SettingsModelsScreen() {
  const { state } = useStore();
  const [params, setParams] = useSearchParams();
  const models = allModels(state);
  const cloud = kindsFor(models, "cloud");
  const local = kindsFor(models, "local");

  // The open kind lives in the URL (R-11), and a remedy that names a model resolves its half and
  // kind from the model itself (R-21).
  const asked = params.get("model");
  const target = asked === null ? undefined : models.find((m) => m.id === asked);
  const half: Half = target !== undefined ? halfOf(target) : params.get("half") === "local" ? "local" : "cloud";
  const kind: string | null = target !== undefined ? kindKey(rowOf(target)) : params.get("kind");
  const kinds = half === "local" ? local : cloud;
  const current =
    kinds.find((k) => kindKey(k.row) === kind) ?? kinds[0] ?? (half === "cloud" ? local[0] : cloud[0]) ?? null;
  const currentHalf: Half = current === null ? half : kinds.includes(current) ? half : half === "cloud" ? "local" : "cloud";
  const select = (h: Half, k: Kind) => setParams({ half: h, kind: kindKey(k.row) }, { replace: true });

  const column = (h: Half, list: Kind[]) =>
    list.map((k) => {
      const here = current === k && currentHalf === h;
      return (
        <button
          type="button"
          key={`${h}-${kindKey(k.row)}`}
          role="tab"
          aria-selected={here}
          className={cx("fy-kind", here && "is-current")}
          onClick={() => select(h, k)}
        >
          <span className="fy-kind__name">{k.row.label}</span>
          <span className="fy-kind__n">{k.models.length}</span>
        </button>
      );
    });

  // Sections, in the supplier's own order: keyed services as Providers lists them, engines as
  // Providers lists them (R-12).
  const sections: ReactNode =
    current === null ? null : currentHalf === "cloud" ? (
      <>{KEYED_PROVIDERS.filter((id) => current.models.some((m) => m.provider === id)).map((id) => (
        <CloudSection
          key={id}
          provider={id}
          models={current.models.filter((m) => m.provider === id)}
          visual={isVisual(current.row)}
        />
      ))}
      {current.models.map(model => model.imageService && (
        <Section key={model.id} id={model.provider} name={model.displayName}
          right={<ModelSwitch model={model} enabled={!state?.app.models.disabled.includes(model.id)} usable={model.imageService.ready} />}>
          <div style={{ overflowWrap: "anywhere" }}>
            {model.imageService.provider.origin} · {modelPriceCopy(model)} · Unverified
            <div>{model.imageService.provider.pricing.source} · {model.imageService.provider.pricing.asOf}</div>
            {model.imageService.ready ? "Connected" : "Connect in Extensions"}
          </div>
        </Section>
      ))}</>
    ) : (
      (["comfyui", "ming", "ollama", "voxa"] as const)
        .filter((engine) => current.models.some((m) => modelSupplier(m.provider) === engine))
        .map((engine) => (
          <LocalSection
            key={engine}
            engine={engine}
            models={current.models.filter((m) => modelSupplier(m.provider) === engine)}
            visual={isVisual(current.row)}
          />
        ))
    );

  const total = current?.models.length ?? 0;
  return (
    <div data-screen="settings-models" className="fy-cols">
      <div className="fy-cols__list" role="tablist" aria-label="Kinds of model">
        {cloud.length > 0 && (
          <>
            <HalfHeading icon={<Cloud size={14} />}>{HALF_LABEL.cloud}</HalfHeading>
            {column("cloud", cloud)}
          </>
        )}
        {local.length > 0 && (
          <>
            <HalfHeading icon={<Monitor size={14} />}>{HALF_LABEL.local}</HalfHeading>
            {column("local", local)}
          </>
        )}
      </div>
      <div className="fy-cols__pane">
        {current === null ? (
          <div className="fy-pane">
            <div className="fy-pane__head">
              <span className="fy-pane__name">Nothing in the manifest</span>
            </div>
          </div>
        ) : (
          <div className="fy-pane">
            <div className="fy-pane__head">
              <span className="fy-pane__name">{current.row.label}</span>
              <span className="fy-pane__where">{HALF_LABEL[currentHalf]}</span>
              <span style={{ flex: 1 }} />
              <span className="fy-pane__count">{`${total} model${total === 1 ? "" : "s"}`}</span>
            </div>
            {currentHalf === "local" && state?.app.aceMusic && !isRemoteSession() && current.models.some(m => m.provider === "acemusic") && (
              <Section id="acemusic" name={ACE_MUSIC_MODEL.displayName}
                right={<span className="fy-by__state" role="status">{aceMusicLabel(state.app.aceMusic)}</span>}>
                <div className="fy-by__credential" data-testid="model-row">
                  <strong>Video · Cut → Library → Score</strong>
                  <AceMusicControls status={state.app.aceMusic} />
                </div>
              </Section>
            )}
            {sections}
          </div>
        )}
      </div>
    </div>
  );
}

/** Kept for the kinds column's own icon set; the refresh glyph is the engine pane's. */
export { RefreshCw };
