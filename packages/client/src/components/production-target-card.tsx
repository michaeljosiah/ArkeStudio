import {
  nollywoodTarget, SEASON_EPISODE_MAX, TARGET_AUDIENCE_LABEL, TARGET_PRESETS, TARGET_RELEASES, TARGET_RELEASE_LABEL, presetLine, presetTarget, targetEnds,
  type FilmReleaseTarget, type ProductionSetupDraft, type ProductionTarget, type TargetAudience, type TargetRelease,
} from "@arke-studio/contracts";

type Defaults = NonNullable<ProductionSetupDraft["defaults"]>;
type Update = (fields: { target?: ProductionTarget | null; filmTarget?: FilmReleaseTarget | null; defaults?: Defaults | null }) => void;

const PRESET_KEYS = Object.keys(TARGET_PRESETS) as Array<Exclude<TargetAudience, "custom">>;
function FreeCount({ value, max, disabled, set }: { value: number | "all"; max: number; disabled: boolean; set: (value: number | "all") => void }) {
  const label = value === "all" ? "All" : String(value);
  return <>
    <input id="target-free" key={label} list="target-free-values" disabled={disabled} defaultValue={label} placeholder="All or a number"
      onBlur={event => {
        const text = event.currentTarget.value.trim();
        const next = text.toLowerCase() === "all" ? "all" : /^\d+$/.test(text) ? Number(text) : NaN;
        if (next === "all" || next <= max) {
          if (next !== value) set(next);
        } else event.currentTarget.value = label;
      }} />
    <datalist id="target-free-values"><option value="All" /><option value="0" /></datalist>
  </>;
}

function DurationRange({ min, max, limit, unit, disabled, set }: {
  min: number; max: number; limit: number; unit: string; disabled: boolean; set: (min: number, max: number) => void;
}) {
  return <div className="fy-production-target__row">
    <label htmlFor="target-duration-min">{unit[0]!.toUpperCase() + unit.slice(1)}</label>
    <div className="fy-production-target__range">
      <input id="target-duration-min" aria-label={`Minimum ${unit}`} type="number" min={1} max={max} disabled={disabled} key={`min-${min}`} defaultValue={min}
        onBlur={event => {
          const n = event.currentTarget.valueAsNumber;
          if (!Number.isInteger(n) || n < 1 || n > max) event.currentTarget.value = String(min);
          else if (n !== min) set(n, max);
        }} />
      <span aria-hidden="true">–</span>
      <input aria-label={`Maximum ${unit}`} type="number" min={min} max={limit} disabled={disabled} key={`max-${max}`} defaultValue={max}
        onBlur={event => {
          const n = event.currentTarget.valueAsNumber;
          if (!Number.isInteger(n) || n < min || n > limit) event.currentTarget.value = String(max);
          else if (n !== max) set(min, n);
        }} />
    </div>
  </div>;
}

/**
 * The Target (design turn 205, SPEC-052 R-6..R-9): where a micro drama will be watched, first,
 * because it sets the rest; then each number it filled, the author's to change, with what it comes
 * to at the row's end. A preset sets the season defaults too, so the count and length are said once.
 */
export function ProductionTargetCard({ draft, update, disabled }: { draft: ProductionSetupDraft; update: Update; disabled: boolean }) {
  const target = draft.target;
  const defaults = draft.defaults ?? {};
  const ends = target ? targetEnds(target) : null;
  const choose = (audience: TargetAudience) => {
    if (audience === "custom") {
      if (target) update({ target: { ...target, audience } });
      return;
    }
    const preset = presetTarget(audience);
    update({ target: preset.target, defaults: { ...defaults, ...preset.defaults } });
  };
  const set = (patch: Partial<ProductionTarget>) => target && update({ target: { ...target, ...patch } });
  return (
    <section className="fy-production-target" aria-label="Target">
      <h3>Target</h3>
      <div className="fy-production-target__row">
        <label htmlFor="target-audience">Audience</label>
        <select id="target-audience" disabled={disabled} value={target?.audience ?? ""} onChange={event => choose(event.target.value as TargetAudience)}>
          {!target && <option value="" disabled>Choose where it will be watched</option>}
          {PRESET_KEYS.map(key => <option key={key} value={key}>{TARGET_AUDIENCE_LABEL[key]} · {presetLine(key)}</option>)}
          <option value="custom" disabled={!target}>Custom</option>
        </select>
      </div>
      {target && <>
        <div className="fy-production-target__row">
          <label htmlFor="target-episodes">Episodes</label>
          <input id="target-episodes" type="number" min={1} max={500} disabled={disabled} key={`episodes-${draft.revision}`} defaultValue={target.episodes}
            onBlur={event => {
              const value = Math.round(Number(event.target.value));
              // The whole adaptation's count; the first season holds at most fifty of them (R-10).
              if (value >= 1 && value <= 500 && value !== target.episodes) update({ target: { ...target, episodes: value }, defaults: { ...defaults, episodeCount: Math.min(value, SEASON_EPISODE_MAX) } });
            }} />
          <span className="fy-production-target__end">{ends?.seasons}</span>
        </div>
        <div className="fy-production-target__row">
          <label htmlFor="target-length">Length · s</label>
          <input id="target-length" type="number" min={5} max={3600} disabled={disabled} key={`length-${draft.revision}`} defaultValue={target.episodeSeconds}
            onBlur={event => {
              const value = Number(event.target.value);
              if (!(value > 0 && value <= 3600) || value === target.episodeSeconds) return;
              // The aim stays inside the range the defaults hold, which widens to take it.
              update({ target: { ...target, episodeSeconds: value }, defaults: {
                ...defaults, episodeSecondsMin: Math.min(defaults.episodeSecondsMin ?? value, value), episodeSecondsMax: Math.max(defaults.episodeSecondsMax ?? value, value),
              } });
            }} />
          <span className="fy-production-target__end">{ends?.minutes}</span>
        </div>
        <DurationRange min={defaults.episodeSecondsMin ?? target.episodeSeconds} max={defaults.episodeSecondsMax ?? target.episodeSeconds} limit={3600} unit="seconds" disabled={disabled}
          set={(min, max) => update({ defaults: { ...defaults, episodeSecondsMin: min, episodeSecondsMax: max },
            target: { ...target, episodeSeconds: Math.max(min, Math.min(max, target.episodeSeconds)) } })} />
        <div className="fy-production-target__row">
          <label htmlFor="target-free">Free</label>
          <FreeCount value={target.free} max={500} disabled={disabled} set={free => set({ free })} />
          <span className="fy-production-target__end">{ends?.free}</span>
        </div>
        <div className="fy-production-target__row">
          <label htmlFor="target-release">Release</label>
          <select id="target-release" disabled={disabled} value={target.release} onChange={event => set({ release: event.target.value as TargetRelease })}>
            {TARGET_RELEASES.map(release => <option key={release} value={release}>{TARGET_RELEASE_LABEL[release]}</option>)}
          </select>
          <span className="fy-production-target__end">{ends?.weeks}</span>
        </div>
        <div className="fy-production-target__row">
          <label htmlFor="target-language">Language</label>
          <input id="target-language" disabled={disabled} key={`language-${draft.revision}`} defaultValue={target.language.dialogue.join(", ")}
            onBlur={event => {
              const dialogue = event.target.value.split(",").map(part => part.trim()).filter(Boolean).slice(0, 6);
              if (dialogue.join(",") !== target.language.dialogue.join(",")) set({ language: { ...target.language, dialogue } });
            }} />
          <label className="fy-production-target__check">
            <input type="checkbox" disabled={disabled} checked={target.language.subtitles} onChange={event => set({ language: { ...target.language, subtitles: event.target.checked } })} />
            Subtitles
          </label>
        </div>
      </>}
    </section>
  );
}

/** One production can be released as a whole cut or in parts, without creating season episodes. */
export function FilmTargetCard({ draft, update, disabled }: { draft: ProductionSetupDraft; update: Update; disabled: boolean }) {
  const target = draft.filmTarget;
  const set = (patch: Partial<FilmReleaseTarget>) => target && update({ filmTarget: { ...target, ...patch } });
  return <section className="fy-production-target" aria-label="Target">
    <h3>Target</h3>
    <div className="fy-production-target__row">
      <label htmlFor="target-audience">Audience</label>
      <select id="target-audience" disabled={disabled} value={target ? target.parts === 1 ? "single" : "parts" : ""}
        onChange={event => update({ filmTarget: nollywoodTarget(event.target.value === "single" ? "single" : "parts") })}>
        {!target && <option value="" disabled>Choose a release</option>}
        <option value="single">YouTube · Nollywood · one 90–120 min cut</option>
        <option value="parts">YouTube · Nollywood · 3–8 parts of 15–40 min</option>
      </select>
    </div>
    {target && <>
      <div className="fy-production-target__row">
        <label htmlFor="target-parts">Parts</label>
        <input id="target-parts" type="number" min={1} max={500} disabled={disabled} key={target.parts} defaultValue={target.parts}
          onBlur={event => {
            const parts = event.currentTarget.valueAsNumber;
            if (!Number.isInteger(parts) || parts < 1 || parts > 500) event.currentTarget.value = String(target.parts);
            else if (parts !== target.parts) set({ parts, free: target.free === "all" ? "all" : Math.min(target.free, parts) });
          }} />
      </div>
      <DurationRange min={target.minutesMin} max={target.minutesMax} limit={1440} unit="minutes" disabled={disabled}
        set={(minutesMin, minutesMax) => set({ minutesMin, minutesMax })} />
      <div className="fy-production-target__row">
        <label htmlFor="target-free">Free</label>
        <FreeCount value={target.free} max={target.parts} disabled={disabled} set={free => set({ free })} />
      </div>
      <div className="fy-production-target__row">
        <label htmlFor="target-release">Release</label>
        <select id="target-release" disabled={disabled} value={target.release} onChange={event => set({ release: event.target.value as TargetRelease })}>
          {TARGET_RELEASES.map(release => <option key={release} value={release}>{TARGET_RELEASE_LABEL[release]}</option>)}
        </select>
      </div>
    </>}
  </section>;
}
