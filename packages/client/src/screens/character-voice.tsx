import { chapterNarrator } from "../lib/audiobook-narrator.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  PERFORMANCE_NOTE_MAX,
  isWrittenVoiceHeading,
  tagCharacterLimit,
  performanceNoteLimit,
  HOSTED_READER_LABELS,
  designatedVoiceSample,
  formatMicroUsd,
  speechPlanLabel,
  isClonedVoice,
  isHostedVoiceReader,
  legacyVoiceModel,
  mainPhotoFor,
  orderedShots,
  characterPerformanceDirection,
  readerName,
  readerPriceLabel,
  supportsVoiceUse,
  tagWordCount,
  voiceTargetKey,
  type ClonedVoice,
  type ManifestModel,
  type RankedVoice,
  type ReferenceKit,
  type Sheet,
  type VoiceCandidate,
  type WorldBundle,
  voiceDisplayLabel,
  productionShape,
} from "@arke-studio/contracts";
import { CharacterHeader } from "./character-reference.js";
import { CharacterNarration } from "../components/character-narration.js";
import { BodyLayer } from "../components/body-layer.js";
import { CloneVoiceDialog } from "../components/clone-voice-dialog.js";
import { DesignVoiceDialog } from "../components/design-voice-dialog.js";
import { VoiceSampleFlow } from "../components/character-voice-sample.js";
import { DegradedBanner } from "../components/layout.js";
import { PerformanceBiblePanel } from "../components/performance-bible-panel.js";
import { Portrait, sheetPortraitPath } from "../components/portrait.js";
import { ClipPlayButton } from "../components/player.js";
import { HelpTip } from "../components/help-tip.js";
import { Button, Callout, cx } from "../components/ui.js";
import { Loading } from "../components/loading.js";
import { Cloud, Mic, Monitor, Upload, VideoMark, Waveform, X } from "../components/icons.js";
import { mediaUrl } from "../lib/media.js";
import { useOpenWorldGuard, useSheet } from "../lib/selectors.js";
import {
  assignVoice,
  deleteVoice,
  providerIdOf,
  requestVoiceCandidates,
  requestVoicePreview,
  setSheetNarration,
  subscribeVoiceAssignmentResults,
  subscribeVoiceDeleteResults,
  subscribeVoiceUploadConfirmations,
  useStore,
  useVoiceAudio,
  useVoiceCandidates,
  useVoicePreviews,
  useVoiceSidecar,
  type VoiceCandidatesState,
} from "../lib/store.js";
import { RemoteVoiceUploadConfirmation } from "../components/remote-voice-upload-confirmation.js";

/**
 * The character's voice (design 132; issue 1011).
 *
 * A character carries two voice authorities and they are not interchangeable. `sheet.voice` is
 * the text-to-speech assignment that voiced reads, table reads, performances and voice takes
 * speak with. The designated voice sample is a clip of the character actually speaking, which a
 * speech-capable video route carries when she speaks on screen. Both are load-bearing and
 * neither can be derived from the other.
 *
 * They used to be drawn as two panels stacked in one dialog, which is what made the
 * text-to-speech half read as a stray settings control and the page read as two competing
 * screens. Here they are one voice with two uses: the hero names it, and a row each says what is
 * set and where it came from. The authorities underneath are untouched — their rights, quality
 * checks and attestations all still belong to the flow that sets them.
 *
 * Since SPEC-046 (issue 1149) a cloned voice has several hosted readers — Voxtral, Breeze,
 * Fish — and the row names the one in use with its price; the catalogue draws
 * the voice once with a chip per reader rather than once per reader.
 */

/** Which use an entrance sets. The same two words the rows use, so a tile can be read against them. */
type Use = "reads" | "on screen";

/**
 * Which sheet is open, carried in the address rather than in state (the same shape the cut's
 * export sheet uses). A flow interrupted by a reload comes back where it was, and each one is
 * reachable as a link — from a dispatch that refused for want of a voice, say.
 */
const OVERLAYS = ["choose", "record", "sample", "design"] as const;
type Overlay = (typeof OVERLAYS)[number];

/** The catalogue's shelves. `?choose=1&tab=mine` opens on the world's own voices. */
const TABS = ["all", "cloud", "local", "mine"] as const;
type Tab = (typeof TABS)[number];

/** The written voice the picker ranks against — prose the author wrote, not provider metadata. */
function writtenVoice(sheet: Sheet): string | null {
  const section = sheet.sections.find((candidate) => isWrittenVoiceHeading(candidate.heading));
  const body = section?.body.trim();
  if (!body) return null;
  return body;
}

/** The row that prices a target, when the manifest has one for it. */
function rowFor(models: readonly ManifestModel[] | undefined, target: { provider: string; model?: string | null }): ManifestModel | null {
  if (target.model === undefined || target.model === null) return null;
  return models?.find((m) => m.provider === target.provider && m.id === target.model && m.capability === "voice-tts") ?? null;
}

/**
 * A reader as the rows and chips name it (SPEC-046 R-30): `Kokoro · free`, `Voxtral · $0.016
 * per 1k`. The row is what knows the price; the catalogue is what knows whether the reader runs
 * on this machine, which is free whatever the row says.
 */
function readerLabel(target: { provider: string; model?: string | null; local?: boolean }, row: ManifestModel | null): string {
  return [readerName(target, row), readerPriceLabel(row) ?? (target.local === true ? "free" : null)].filter(Boolean).join(" · ");
}

/**
 * What the reads row says about the assigned voice: the voice's name, then the reader and its
 * price. The line is precise once candidates arrive and falls back to what the assignment and
 * the manifest already say before then rather than guessing.
 */
function readsSource(
  sheet: Sheet,
  world: WorldBundle,
  candidates: VoiceCandidatesState | undefined,
  models: readonly ManifestModel[] | undefined,
): {
  label: string;
  detail: string;
  local: boolean | null;
  /** True when the assignment is a library voice, through whichever reader. */
  clone: boolean;
} | null {
  const voice = sheet.voice;
  if (!voice) return null;
  if (!supportsVoiceUse(voice, "line")) {
    return { label: voiceDisplayLabel(voice, world), detail: "reader unavailable", local: null,
      clone: (world.clonedVoices ?? []).some(entry => entry.id === voice.voiceId) };
  }
  const model = voice.model ?? legacyVoiceModel(voice.provider, voice.voiceId, world.clonedVoices ?? []);
  const match = model
    ? candidates?.ranked.find(({ candidate }) => voiceTargetKey(candidate) === voiceTargetKey({ ...voice, model }))
        ?.candidate
    : undefined;
  const label = voiceDisplayLabel({ label: voice.label ?? match?.label, voiceId: voice.voiceId }, world);
  const row = rowFor(models, { provider: voice.provider, model });
  return {
    label,
    detail: readerLabel({ provider: voice.provider, model, ...(match ? { local: match.local } : {}) }, row),
    local: match ? match.local : null,
    clone: match
      ? isClonedVoice(match)
      : (world.clonedVoices ?? []).some((entry) => entry.id === voice.voiceId) &&
        isHostedVoiceReader(voice.provider, model ?? undefined),
  };
}

/** What the on-screen row says about the designated clip: its length and what was attested of it. */
function screenSource(kit: ReferenceKit | undefined): string | null {
  const sample = kit?.designatedVoiceSample;
  if (!sample) return null;
  if (!("schemaVersion" in sample)) return "legacy clip · review before cloud reuse";
  const seconds = sample.provenance.outputTechnical.durationSec;
  const attested = sample.attestations.map((attestation) => attestation.kind);
  return [
    "this clip",
    seconds === undefined || seconds === null ? null : `${seconds.toFixed(1)} s`,
    attested.includes("single-speaker") ? "one speaker" : null,
    attested.includes("no-music") ? "no music" : null,
    sample.acknowledgementId ? null : "local only",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The single line a catalogue row carries on its right. Ordered by what stops you: a target that
 * cannot run, then a preview that failed, then one still being made, then what a first read
 * through this reader would add (R-14), and only then what the voice already is to this world.
 */
function rowNote(input: {
  candidate: VoiceCandidate;
  error: string | null | undefined;
  step: { stage: string; done: number; total: number } | null | undefined;
  notice: string | undefined;
  current: boolean;
  shared: string[] | undefined;
}): string {
  if (input.candidate.unavailableReason !== undefined) return `unavailable · ${input.candidate.unavailableReason}`;
  if (input.error) return input.error;
  if (input.step) return `${input.step.stage} · step ${input.step.done} of ${input.step.total}`;
  if (input.notice) return input.notice;
  if (input.current) return "current";
  return input.shared ? `used by ${input.shared.join(", ")}` : "";
}

/**
 * One line of the catalogue: a preset, or a cloned voice with every reader that speaks it. The
 * readers of one voice share its id and differ in provider and row (SPEC-046 R-10); drawn as
 * three rows they read as three voices, which is the thing R-30 says not to do.
 */
interface CatalogueRow {
  key: string;
  label: string;
  attributes: string[];
  /** The library voice this row is, when it is one. */
  clone: string | null;
  designed?: string;
  readers: VoiceCandidate[];
}

/** The library voice a candidate reads. */
function cloneOf(candidate: VoiceCandidate): string | null {
  return candidate.readsClone ?? null;
}

function catalogueRows(ranked: readonly RankedVoice[], where: Tab, recordings: readonly ClonedVoice[]): CatalogueRow[] {
  const rows: CatalogueRow[] = [];
  const byClone = new Map<string, CatalogueRow>();
  for (const { candidate } of ranked) {
    if (!supportsVoiceUse(candidate, "line")) continue;
    const shown =
      where === "all"
        ? true
        : where === "mine"
          ? isClonedVoice(candidate) || candidate.readsDesigned !== undefined
          : where === "local"
            ? candidate.local
            : !candidate.local;
    if (!shown) continue;
    const clone = cloneOf(candidate);
    const group = clone !== null ? `clone:${clone}` : candidate.readsDesigned !== undefined ? `designed:${candidate.readsDesigned}` : null;
    if (group === null) {
      rows.push({ key: voiceTargetKey(candidate), label: candidate.label, attributes: candidate.attributes, clone: null, readers: [candidate] });
      continue;
    }
    const existing = byClone.get(group);
    if (existing) {
      existing.readers.push(candidate);
      continue;
    }
    const row: CatalogueRow = { key: group, label: candidate.label, attributes: candidate.attributes, clone, readers: [candidate],
      ...(candidate.readsDesigned ? { designed: candidate.readsDesigned } : {}) };
    byClone.set(group, row);
    rows.push(row);
  }
  // The world owns recordings even when no reader is connected. Keep their library controls
  // available without inventing a selectable provider or adding them to either reader shelf.
  if (where === "all" || where === "mine") {
    for (const voice of recordings) {
      const key = `clone:${voice.id}`;
      if (!byClone.has(key)) {
        rows.push({ key, label: voice.name, attributes: voice.attributes ?? [], clone: voice.id, readers: [] });
      }
    }
  }
  return rows;
}

/** What a use is, asked for (design turn 200, rule 8): the line and the example the popover shows. */
interface UseHelp {
  line: string;
  example: string;
  extra?: string;
}

const READS_HELP: UseHelp = { line: "Speaks their lines when text is read aloud.", example: "Harbour glass · IndexTTS" };
const SCREEN_HELP: UseHelp = { line: "Their voice in video.", example: "a 7 s clip of them speaking" };

function UseRow({
  name,
  glyph,
  source,
  empty,
  meta,
  play,
  help,
  onSet,
}: {
  name: string;
  glyph: React.ReactNode;
  source: string | null;
  /** What reads the character while this use is unset — a state, never an apology. */
  empty: string;
  meta: string | null;
  play?: React.ReactNode;
  help?: UseHelp;
  onSet: () => void;
}) {
  const set = source !== null;
  return (
    <div className={cx("fy-voiceuse", !set && "fy-voiceuse--empty")}>
      {play ?? <span className="fy-voiceuse__noplay" />}
      <span className="fy-voiceuse__name">
        {name}
        {help !== undefined && <HelpTip name={name} {...help} />}
      </span>
      <span className="fy-voiceuse__source">
        {glyph}
        {source ?? empty}
      </span>
      {meta !== null && <span className="fy-mono fy-voiceuse__meta">{meta}</span>}
      {/* Nothing to change until something is set, and the press says which it is doing. */}
      <Button variant="outline" onClick={onSet}>
        {set ? "Change" : "Set"}
      </Button>
    </div>
  );
}

/** The voice a character's narration is heard on (R-168), with what that row of the manifest takes. */
interface NarrationReader {
  provider: string;
  model: string;
  voiceId: string;
  label: string;
  row: ManifestModel | undefined;
}

/** A narrator's limit as data (R-168): words on a row with a tag word cap, else characters, or none. */
export function narrationLimit(row: ManifestModel | undefined): string {
  const cap = row?.cadence;
  if (cap?.phrase === undefined || cap.phrase === "unsupported") return "no note";
  return cap.tagWords !== undefined ? `${cap.tagWords} word${cap.tagWords === 1 ? "" : "s"}` : `${performanceNoteLimit(row ?? {})} characters`;
}

/** Why the narrator holds this note, as one clause (R-168), or null when it plays it. */
function narrationHeld(note: string, row: ManifestModel | undefined): string | null {
  if (row === undefined || characterPerformanceDirection(note, row)?.mode !== "unsupported") return null;
  const name = row.displayName;
  const cap = row.cadence;
  if (cap?.phrase === undefined || cap.phrase === "unsupported") return `${name} takes no note`;
  return cap.tagWords !== undefined ? `${name} takes ${cap.tagWords} word${cap.tagWords === 1 ? "" : "s"}` : `${name} takes ${tagCharacterLimit(row ?? {})}`;
}

/**
 * Narration (design turn 200, SPEC-047 R-165..R-168): how a narrator plays this character when one
 * voice reads the book. The third use row: the note, the narrator it is heard on and that
 * narrator's limit as data, Hear, and Change, which turns the note into a field written when it
 * is left. Past the narrator's limit it is kept and held there, said in one clause. Hear plays
 * what the field holds while it is being written, so a note is tried before it is kept; its press
 * keeps the focus in the field, or pressing it would write the note on the way.
 */
function NarrationRow({ note, reader, help, hear, onWrite, disabled }: {
  note: string | undefined;
  reader: NarrationReader;
  help: UseHelp;
  hear: (note: string) => React.ReactNode;
  onWrite: (note: string | null) => void;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const shown = draft ?? note ?? "";
  const held = shown.trim() === "" ? null : narrationHeld(shown.trim(), reader.row);
  const words = tagWordCount(shown);
  const meta = editing
    ? `${words} word${words === 1 ? "" : "s"}`
    : `${reader.label} · ${reader.row?.displayName ?? reader.model} · ${narrationLimit(reader.row)}`;
  const commit = () => {
    if (draft === null || disabled) return;
    const next = draft.trim();
    setDraft(null);
    if (next === (note ?? "")) return;
    onWrite(next === "" ? null : next);
  };
  return (
    <div className={cx("fy-voiceuse", note === undefined && !editing && "fy-voiceuse--empty")} data-testid="voice-narration">
      {editing && shown.trim() !== "" ? (
        <span className="fy-voiceuse__hear" onMouseDown={(event) => event.preventDefault()}>{hear(shown.trim())}</span>
      ) : !editing && note !== undefined ? hear(note) : <span className="fy-voiceuse__noplay" />}
      <span className="fy-voiceuse__name">
        Narration
        <HelpTip name="Narration" {...help} />
      </span>
      {editing ? (
        <input
          className="fy-voiceuse__field"
          value={shown}
          disabled={disabled}
          maxLength={PERFORMANCE_NOTE_MAX}
          aria-label="Narration"
          placeholder="low, clipped"
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur();
            if (event.key === "Escape") setDraft(null);
          }}
          data-testid="voice-narration-field"
        />
      ) : (
        <span className="fy-voiceuse__source">{note ?? "not set"}</span>
      )}
      {held !== null && <span className="fy-mono fy-voiceuse__meta fy-voiceuse__meta--warn" data-testid="voice-narration-held">{held}</span>}
      <span className={cx("fy-mono fy-voiceuse__meta", editing && held !== null && "fy-voiceuse__meta--warn")}>{meta}</span>
      {!editing && (
        <Button variant="outline" disabled={disabled} onClick={() => setDraft(note ?? "")} data-testid="voice-narration-change">
          {note !== undefined ? "Change" : "Set"}
        </Button>
      )}
    </div>
  );
}

function EntranceTile({
  icon,
  title,
  what,
  where,
  sets,
  onOpen,
}: {
  icon: React.ReactNode;
  title: string;
  what: string;
  where: string;
  sets: readonly Use[];
  onOpen: () => void;
}) {
  return (
    <button type="button" className="fy-voicetile" onClick={onOpen}>
      <span className="fy-voicetile__icon">{icon}</span>
      <span className="fy-voicetile__title">{title}</span>
      <span className="fy-mono fy-voicetile__what">{what}</span>
      <span className="fy-mono fy-voicetile__where">{where}</span>
      <span className="fy-voicetile__sets">
        {(["reads", "on screen"] as const).map((use) => (
          <span key={use} className={cx("fy-usebadge", sets.includes(use) && "fy-usebadge--on")}>
            {use}
          </span>
        ))}
      </span>
    </button>
  );
}

export function CharacterVoiceScreen() {
  const { worldId, sheetId } = useParams();
  const world = useOpenWorldGuard(worldId);
  const sheet = useSheet(worldId, sheetId);
  const candidates = useVoiceCandidates()[sheetId ?? ""];
  const sidecar = useVoiceSidecar();
  const studio = useStore();
  const models = studio.state?.app.manifest?.models;
  const appNarrator = studio.state?.app.narrator ?? null;
  const narrationDisabled = studio.connection !== "open" || Object.values(studio.audiobookBook).some(run => run.state === "reading") || Object.entries(studio.audiobook).some(([key, run]) => key.startsWith(`${worldId}/`) && run.state === "reading");
  const voiceAudio = useVoiceAudio();
  const [hearId, setHearId] = useState<{ id: string; note: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const overlay = OVERLAYS.find((name) => params.get(name) === "1") ?? null;
  const asked = params.get("tab");
  const initialTab = TABS.find((tab) => tab === asked) ?? "all";
  // The book the tab was opened from (design turn 200, R-168): its narrator is the one the
  // narration is heard on. Kept across the overlays, which otherwise replace the whole address.
  const bookId = params.get("book");
  const keep: Record<string, string> = bookId !== null ? { book: bookId } : {};
  const open = (name: Overlay, tab?: Tab) => setParams({ ...keep, [name]: "1", ...(tab !== undefined ? { tab } : {}) }, { replace: true });
  const close = () => setParams(keep, { replace: true });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const clearingRequest = useRef<string | null>(null);
  // Matching is what the page is for rather than a step inside it, so the catalogue is asked for
  // on arrival: the hero can only name the engine and the cost once the catalogue has answered.
  useEffect(() => {
    if (worldId && sheetId) requestVoiceCandidates(worldId, sheetId);
  }, [worldId, sheetId]);
  useEffect(
    () =>
      subscribeVoiceAssignmentResults((result) => {
        if (result.requestId !== clearingRequest.current) return;
        clearingRequest.current = null;
        setClearing(false);
        setRefusal(result.status === "refused" ? (result.reason ?? "The voice could not be changed.") : null);
      }),
    [],
  );
  if (!world || !sheet || !sheetId) return null;
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
  const photo = kit ? mainPhotoFor(kit) : null;
  const portrait = photo ? `references/${sheetId}/${photo.file}` : sheetPortraitPath(sheetId);
  const written = writtenVoice(sheet);
  const reads = readsSource(sheet, world, candidates, models);
  const screen = screenSource(kit);
  // Both sample shapes store a basename beneath `references/<sheetId>/`, and only the resolver
  // knows it. Reading `sample.file` straight asks the world root for a file that is not there.
  const sampleFile = designatedVoiceSample(kit ?? null)?.file ?? null;
  const sheetPath = `characters/${sheet.id}.md`;
  // What a change is about to reach: the dialogue authored for this character, not the
  // recordings that happen to exist. A scene with lines and no performance yet still speaks with
  // the assignment, and a frozen performance keeps the one it was made with.
  const speaking = world.productions.filter((production) =>
    production.scenes.some(
      (scene) =>
        scene.script?.blocks.some((block) => block.kind === "dialogue" && block.speaker === sheetId) ||
        orderedShots(scene).some((shot) => shot.audio?.speaker === sheetId),
    ),
  ).length;
  // Zero productions is not worth a clause: what a change reaches is only interesting once a
  // change would reach something.
  // Which engines the catalogue actually reaches, named on the tile: "58 voices" says nothing
  // about whether any of them can run here without a key. Every one of them, or how many
  // (issues 1169, 1191): three names of five read as the list of what is on offer, and it was
  // not. The count is the picker's own — voices, a cloned voice's readers folded into one.
  const providers = [...new Set((candidates?.ranked ?? []).filter(({ candidate }) => supportsVoiceUse(candidate, "line")).map(({ candidate }) => candidate.provider))];
  const engines = providers.length > 3 ? [`${providers.length} providers`] : providers;
  const voiceCount = catalogueRows(candidates?.ranked ?? [], "all", world.clonedVoices ?? []).length;
  // Delivery examples live beside the performance they were taken from (design 132). The one
  // case that surface cannot reach is a slot whose production or scene has since gone: nothing
  // resolves this character as a speaker any more, so the panel appears here to be cleared.
  const orphanedExamples =
    (world.performanceBibles ?? []).some((bible) => bible.sheetId === sheetId && bible.events.length > 0) &&
    !world.productions.some((production) =>
      production.performances.some(
        (performance) =>
          performance.target.speakerSheetId === sheetId &&
          production.performanceReview.reviews.filter((review) => review.performanceId === performance.id).at(-1)
            ?.decision === "accept",
      ),
    );
  // Who the narration is heard on (R-168): the book's own narrator when the tab was opened from a
  // book, else the app's, or the shipped voice where that does not apply to this world.
  const book = bookId === null ? undefined : world.productions.find((production) => production.meta.id === bookId);
  const target = chapterNarrator({ bookNarrator: book?.audiobook?.narrator, stored: appNarrator, worldId: world.meta.worldId, catalogue: studio.voiceCatalogueHeld });
  const targetModel = target.model ?? legacyVoiceModel(target.provider, target.voiceId, world.clonedVoices ?? []) ?? "";
  const reader: NarrationReader = {
    provider: target.provider,
    model: targetModel,
    voiceId: target.voiceId,
    label: target.label ?? target.voiceId,
    row: models?.find((model) => model.provider === target.provider && model.id === targetModel && model.capability === "voice-tts"),
  };
  // Each narrator the world's books are read by, and its limit, for the help (rule 8).
  const narratorRows = [...new Map([reader.row, ...world.productions.map((production) => {
    const own = production.audiobook?.narrator;
    return own === undefined ? undefined : models?.find((model) => model.provider === own.provider && model.id === own.model);
  })].flatMap((row) => (row === undefined ? [] : [[row.id, row] as const]))).values()];
  const narrationHelp: UseHelp = {
    line: "How the narrator plays them when one voice reads the book.",
    example: "low, clipped",
    ...(narratorRows.length > 0 ? { extra: narratorRows.map((row) => `${row.displayName} · ${narrationLimit(row) === `${tagCharacterLimit(row ?? {})}` ? `${tagCharacterLimit(row ?? {})} characters` : narrationLimit(row)}`).join("   ") } : {}),
  };
  const narration = sheet.narration?.trim() === "" ? undefined : sheet.narration?.trim();
  const defaultDirection = reader.row ? characterPerformanceDirection(narration, reader.row) : null;
  const heard = hearId === null ? undefined : voiceAudio[hearId.id];
  const hearPrice = candidates?.previewMicroUsdByVoice[voiceTargetKey(reader)];
  // Hear the character's own line under a note (R-168): the one written, or the one being tried.
  // A take heard under another note is not this one's, so it is asked for afresh.
  const hear = (note: string) => (
    <ClipPlayButton
      small
      busy={hearId !== null && hearId.note === note && heard === undefined}
      label={`Hear character narration · ${reader.label}${hearPrice !== undefined && hearPrice > 0 ? ` · ~${formatMicroUsd(hearPrice)}` : ""}`}
      clip={hearId !== null && hearId.note === note && heard?.status === "ready" && heard.file ? { id: heard.requestId, url: mediaUrl(world.meta.slug, heard.file), title: `${sheet.name} · narration`, sub: `${note} · ${reader.label}` } : null}
      onStart={() => {
        const provider = providerIdOf(reader.provider);
        if (provider === null || provider === undefined) return;
        const sentNote = reader.row ? characterPerformanceDirection(note, reader.row)?.audible : note;
        setHearId({ id: requestVoicePreview(world.meta.worldId, sheet.id, provider, reader.model, reader.voiceId, undefined, sentNote), note });
      }}
    />
  );
  const usage =
    speaking === 0
      ? reads
        ? "used by nothing yet"
        : "the narrator reads their lines"
      : `${speaking} production${speaking === 1 ? "" : "s"}${reads ? " · replanned on change" : " · read by the narrator"}`;
  return (
    <div data-screen="character-voice">
      <CharacterHeader active="voice" />
      <main className="fy-voicepage">
        <DegradedBanner component="voice" />
        {sidecar && sidecar.state !== "ready" && (
          <Callout tone="warning" title={`Local voice — ${sidecar.state}`}>
            {sidecar.detail}
          </Callout>
        )}
        {refusal !== null && <p className="fy-refusal">{refusal}</p>}
        <section className="fy-voicehero" aria-label="This character's voice">
          <div className="fy-voicehero__art">
            <Portrait worldSlug={world.meta.slug} path={portrait} label="" radius={0} />
            <span className="fy-voicehero__pill">{reads ? reads.detail : "written voice only"}</span>
          </div>
          <div className="fy-voicehero__body">
            <div className="fy-voicehero__top">
              <div className="fy-voicehero__naming">
                <h1 className={cx("fy-voicehero__name", !reads && "fy-voicehero__name--empty")}>
                  {reads ? reads.label : "No voice yet"}
                </h1>
                {written !== null && <p className="fy-voicehero__written">{written}</p>}
                <Link className="fy-mono" to={`/w/${worldId}/cast/${sheetId}/edit`}>{written === null ? "Add written voice" : "Edit written voice"}</Link>
              </div>
              {sheet.voice && (
                <Button
                  className="fy-voicehero__clear"
                  aria-label="Clear voice"
                  variant="ghost"
                  disabled={clearing}
                  onClick={() => {
                    if (!worldId) return;
                    setClearing(true);
                    setRefusal(null);
                    clearingRequest.current = assignVoice(worldId, sheetPath, null);
                    if (clearingRequest.current === null) {
                      setClearing(false);
                      setRefusal("The studio is disconnected — the voice was not changed.");
                    }
                  }}
                >
                  {clearing ? <Loading inline label="Clearing…" /> : <><span className="fy-voicehero__clear-label">Clear voice</span><span className="fy-voicehero__clear-icon"><X size={18} /></span></>}
                </Button>
              )}
            </div>
            <div className="fy-voicehero__uses">
              <UseRow
                name="Reads lines"
                glyph={
                  reads?.local === null || reads === null ? null : reads.local ? <Monitor size={12} /> : <Cloud size={12} />
                }
                source={reads ? `${reads.label} · ${reads.detail}` : null}
                empty="not set · the narrator reads their lines"
                meta={reads ? usage : null}
                // A library voice's Change opens on its own shelf, where its readers are the
                // choice (R-30); anything else opens on the whole catalogue.
                help={READS_HELP}
                onSet={() => open("choose", reads?.clone ? "mine" : undefined)}
              />
              <UseRow
                name="On screen"
                glyph={<VideoMark size={12} />}
                source={screen}
                empty="not set"
                meta={null}
                play={
                  sampleFile !== null ? (
                    <ClipPlayButton
                      small
                      clip={{
                        id: `${world.meta.worldId}/${sampleFile}`,
                        url: mediaUrl(world.meta.slug, sampleFile),
                        title: `${sheet.name} · voice sample`,
                        sub: "on screen",
                      }}
                    />
                  ) : undefined
                }
                help={SCREEN_HELP}
                onSet={() => open("sample")}
              />
              <NarrationRow
                disabled={narrationDisabled}
                note={narration}
                reader={reader}
                help={narrationHelp}
                hear={hear}
                onWrite={(next) => {
                  if (!setSheetNarration(world.meta.worldId, sheetPath, next)) setRefusal("The studio is disconnected — the narration was not changed.");
                }}
              />
              <div className="fy-voice-narration-books">
                <label>Book context <select aria-label="Narration book" value={bookId ?? ""} onChange={event => setParams(event.target.value ? { book: event.target.value } : {}, { replace: true })}>
                  <option value="">Character default</option>
                  {world.productions.filter(p => productionShape(p.meta).hasChapters).map(p => <option key={p.meta.id} value={p.meta.id}>{p.meta.title}</option>)}
                </select></label>
                {bookId === null && <div className="fy-character-narration__effective" data-testid="narration-default-effective">
                  <span>Default character direction</span>
                  <code>{!reader.row ? "Reader unavailable — cannot preview" : !defaultDirection ? "No character cue — narrator's baseline" : defaultDirection.mode === "tag" ? defaultDirection.tag : defaultDirection.mode === "unsupported" ? `Not sent — ${defaultDirection.reason}` : defaultDirection.audible}</code>
                </div>}
                {world.productions.filter(p => p.meta.id === bookId || p.audiobook?.notes?.[sheet.id] !== undefined).map(p => (
                  <CharacterNarration key={p.meta.id} worldId={world.meta.worldId} productionId={p.meta.id} speakerKey={sheet.id} name={sheet.name} showCharacter={false} />
                ))}
              </div>
            </div>
            {candidates && (
              <p className="fy-mono fy-voicehero__line">
                {candidates.previewLine.source === "own-line"
                  ? "own line"
                  : candidates.previewLine.source === "drafted"
                    ? "drafted line"
                    : "stock line"}
                <span>{`“${candidates.previewLine.text}”`}</span>
              </p>
            )}
          </div>
        </section>
        <div className="fy-voiceways__head">
          <h2>Get a voice</h2>
          <span className="fy-mono">{usage}</span>
        </div>
        <div className="fy-voiceways">
          {models?.some(model => model.provider === "google" && model.capability === "voice-tts") && <EntranceTile
            icon={<Waveform size={18} />} title="Design a voice" what="from the written voice" where="Gemini · priced before creation"
            sets={["reads"]} onOpen={() => open("design")} />}
          <EntranceTile
            icon={<Waveform size={18} />}
            title="Choose a voice"
            what={candidates ? `${voiceCount} voice${voiceCount === 1 ? "" : "s"}` : "reading the catalogue…"}
            where={engines.length > 0 ? engines.join(" · ") : "cloud and on this machine"}
            sets={["reads"]}
            onOpen={() => open("choose")}
          />
          <EntranceTile
            icon={<Mic size={18} />}
            title="Clone a voice"
            what="record · 3 seconds or more"
            where="wav · mp3"
            sets={["reads"]}
            onOpen={() => open("record")}
          />
          <EntranceTile
            icon={<Upload size={18} />}
            title="Upload a recording"
            what="a file on this machine"
            where="wav · mp3"
            sets={["reads"]}
            onOpen={() => open("record")}
          />
          <EntranceTile
            icon={<VideoMark size={18} />}
            title="Generate a speaking sample"
            what="from the accepted photo"
            where="priced before it runs"
            sets={["on screen"]}
            onOpen={() => open("sample")}
          />
        </div>
      </main>
      {overlay === "design" && <DesignVoiceDialog worldId={world.meta.worldId} name={`${sheet.name}'s voice`}
        description={writtenVoice(sheet) ?? ""} line={candidates?.previewLine.text ?? ""}
        onClose={close} onUse={voice => {
          clearingRequest.current = assignVoice(world.meta.worldId, sheetPath, { provider: "google", model: voice.model, voiceId: voice.voiceId });
          if (clearingRequest.current === null) setRefusal("The studio is disconnected — the voice was saved but not assigned.");
          requestVoiceCandidates(world.meta.worldId, sheet.id);
          close();
        }} />}
      {overlay === "choose" && (
        <ChooseVoiceDialog
          world={world}
          sheet={sheet}
          candidates={candidates}
          models={models}
          initialTab={initialTab}
          onClose={() => close()}
        />
      )}
      {overlay === "record" && (
        <CloneVoiceDialog
          open
          worldId={world.meta.worldId}
          sheetId={sheetId}
          onClose={() => close()}
          onCloned={() => {
            // Saving a recording does not choose a paid reader on the author's behalf.
            requestVoiceCandidates(world.meta.worldId, sheetId);
            open("choose", "mine");
          }}
        />
      )}
      {overlay === "sample" && (
        <VoiceSampleFlow world={world} sheet={sheet} onClose={() => close()} />
      )}
      {orphanedExamples && (
        <div className="fy-voicepage__orphans">
          <PerformanceBiblePanel world={world} sheet={sheet} />
        </div>
      )}
    </div>
  );
}

export function LineVoiceDialog({ world, sheet, onClose }: {
  world: WorldBundle; sheet: Sheet; onClose: () => void;
}) {
  const candidates = useVoiceCandidates()[sheet.id];
  const models = useStore().state?.app.manifest?.models;
  useEffect(() => requestVoiceCandidates(world.meta.worldId, sheet.id), [world.meta.worldId, sheet.id]);
  return <ChooseVoiceDialog world={world} sheet={sheet} candidates={candidates} models={models} initialTab="all" onClose={onClose} />;
}

/**
 * The catalogue (design 132c), ranked against the written voice.
 *
 * A row is chosen and then assigned, rather than assigned where it sits: the previous list put
 * a Preview and an Assign on all fifty rows, and the two presses at the same weight made the
 * cheap one and the one that versions the sheet look alike. Here the circle previews — with its
 * price stated on the row beside it — and one press at the foot assigns what is chosen.
 *
 * A cloned voice is one row with a chip per reader (SPEC-046 R-30): the chip picks the reader,
 * the circle previews through it, and the note beside says what a first read there would add.
 * A hosted vendor's own voices read `presets` — nothing here says "clone" as an action, because
 * neither vendor is where a voice is made (R-31).
 */
function ChooseVoiceDialog({
  world,
  sheet,
  candidates,
  models,
  initialTab,
  onClose,
}: {
  world: WorldBundle;
  sheet: Sheet;
  candidates: VoiceCandidatesState | undefined;
  models: readonly ManifestModel[] | undefined;
  initialTab: Tab;
  onClose: () => void;
}) {
  const previews = useVoicePreviews();
  const voiceAudio = useVoiceAudio();
  const jobs = useStore().state?.app.jobs ?? [];
  const [where, setWhere] = useState<Tab>(initialTab);
  const [pick, setPick] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [requests, setRequests] = useState<Record<string, string>>({});
  const requestKeys = useRef(new Map<string, string>());
  const assigningRequest = useRef<string | null>(null);
  // Deleting a library voice (SPEC-046 R-15): a second press on the same row is the confirmation,
  // and the answer — the copies each vendor gave up or kept — is one line under the list.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const deletingRequest = useRef<string | null>(null);
  const [uploadConfirmation, setUploadConfirmation] = useState<{
    destinationLabel: string;
    confirmationToken: string;
    destinationNotice?: string;
    key: string;
  } | null>(null);
  const assignedModel = sheet.voice
    ? (sheet.voice.model ?? legacyVoiceModel(sheet.voice.provider, sheet.voice.voiceId, world.clonedVoices ?? []))
    : null;
  const assignedKey =
    sheet.voice && assignedModel
      ? voiceTargetKey({ provider: sheet.voice.provider, model: assignedModel, voiceId: sheet.voice.voiceId })
      : null;
  useEffect(
    () =>
      subscribeVoiceAssignmentResults((result) => {
        if (result.requestId !== assigningRequest.current) return;
        assigningRequest.current = null;
        setAssigning(false);
        if (result.status === "refused") setRefusal(result.reason ?? "The voice could not be assigned.");
        else onClose();
      }),
    [onClose],
  );
  useEffect(
    () =>
      subscribeVoiceUploadConfirmations((confirmation) => {
        const key = requestKeys.current.get(confirmation.requestId);
        if (!key) return;
        setUploadConfirmation({
          destinationLabel: confirmation.destinationLabel,
          confirmationToken: confirmation.confirmationToken,
          ...(confirmation.destinationNotice !== undefined ? { destinationNotice: confirmation.destinationNotice } : {}),
          key,
        });
      }),
    [],
  );
  useEffect(
    () =>
      subscribeVoiceDeleteResults((result) => {
        if (result.requestId !== deletingRequest.current) return;
        deletingRequest.current = null;
        setDeleting(null);
        setConfirmDelete(null);
        if (result.status === "refused") {
          setRefusal(result.reason ?? "The voice could not be deleted.");
          return;
        }
        // The list is the library's: asked again, the row is gone. A copy a vendor kept is said
        // once, here, with the vendor's reason — the delete itself has already happened.
        requestVoiceCandidates(world.meta.worldId, sheet.id);
        const kept = result.copies.filter((copy) => !copy.removed);
        setDeleted(
          kept.length === 0
            ? "deleted"
            : `deleted here · ${kept.map((copy) => `${HOSTED_READER_LABELS[copy.provider] ?? copy.provider} kept its copy${copy.reason ? ` — ${copy.reason}` : ""}`).join(" · ")}`,
        );
      }),
    [world.meta.worldId, sheet.id],
  );
  // Whom this world already gives a voice to. Data on the row, not a warning: assigning it here
  // changes nothing about them, and two characters may legitimately share one voice.
  const usedBy = useMemo(() => {
    const byKey = new Map<string, string[]>();
    for (const other of world.sheets) {
      if (!other.voice || other.id === sheet.id || other.retired) continue;
      const model =
        other.voice.model ?? legacyVoiceModel(other.voice.provider, other.voice.voiceId, world.clonedVoices ?? []);
      if (!model) continue;
      const key = voiceTargetKey({ provider: other.voice.provider, model, voiceId: other.voice.voiceId });
      byKey.set(key, [...(byKey.get(key) ?? []), other.name]);
    }
    return byKey;
  }, [world.sheets, world.clonedVoices, sheet.id]);
  const ranked = candidates?.ranked ?? [];
  const rows = catalogueRows(ranked, where, world.clonedVoices ?? []);
  // The counts are rows, not candidates: a cloned voice with three readers is one voice.
  const counts = Object.fromEntries(TABS.map((tab) => [tab, catalogueRows(ranked, tab, world.clonedVoices ?? []).length])) as Record<Tab, number>;
  const chosen = rows.flatMap((row) => row.readers).find((candidate) => voiceTargetKey(candidate) === pick);
  const startPreview = (candidate: VoiceCandidate, confirmedFor?: string) => {
    const provider = providerIdOf(candidate.provider);
    if (!provider) return;
    const key = voiceTargetKey(candidate);
    const requestId = requestVoicePreview(
      world.meta.worldId,
      sheet.id,
      provider,
      candidate.model,
      candidate.voiceId,
      confirmedFor,
    );
    for (const [older, mapped] of requestKeys.current) if (mapped === key) requestKeys.current.delete(older);
    requestKeys.current.set(requestId, key);
    setRequests((current) => ({ ...current, [key]: requestId }));
  };
  const startDelete = (voiceId: string) => {
    if (confirmDelete !== voiceId) {
      setConfirmDelete(voiceId);
      return;
    }
    setRefusal(null);
    setDeleted(null);
    setDeleting(voiceId);
    deletingRequest.current = deleteVoice(world.meta.worldId, voiceId);
    if (deletingRequest.current === null) {
      setDeleting(null);
      setRefusal("The studio is disconnected — the voice was not deleted.");
    }
  };
  return (
    <BodyLayer>
      <div className="fy-voicescrim" onClick={onClose} />
      <div className="fy-voicesheet" role="dialog" aria-label="Choose a voice" data-testid="voice-catalogue">
        <header className="fy-voicesheet__head">
          <span className="fy-voicesheet__avatar">
            <Portrait worldSlug={world.meta.slug} path={sheetPortraitPath(sheet.id)} label="" radius={99} />
          </span>
          <div>
            <strong>{`Choose ${sheet.name.split(" ")[0]}'s voice`}</strong>
            <span className="fy-mono">ranked against their written voice</span>
          </div>
          <button className="fy-character-sheet-close" type="button" aria-label="Close voice catalogue" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="fy-character-sheet-body">
        <div className="fy-voicesheet__filters">
          <div className="fy-seg">
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className={cx("fy-seg__item", where === tab && "fy-seg__item--active")}
                data-testid={`voice-tab-${tab}`}
                onClick={() => setWhere(tab)}
              >
                {`${
                  tab === "all" ? "All" : tab === "cloud" ? "Cloud" : tab === "local" ? "On this machine" : "Mine"
                } ${counts[tab]}`}
              </button>
            ))}
          </div>
          <span className="fy-mono">
            {candidates
              ? `previews read ${
                  candidates.previewLine.source === "own-line"
                    ? "their own line"
                    : candidates.previewLine.source === "drafted"
                      ? "a drafted line"
                      : "a stock line"
                }`
              : "reading the catalogue…"}
          </span>
        </div>
        {refusal !== null && <p className="fy-refusal">{refusal}</p>}
        {deleted !== null && (
          <p className="fy-voicesheet__none" data-testid="voice-deleted">
            {deleted}
          </p>
        )}
        {uploadConfirmation && (
          <RemoteVoiceUploadConfirmation
            destinationLabel={uploadConfirmation.destinationLabel}
            destinationNotice={uploadConfirmation.destinationNotice}
            onCancel={() => {
              setRequests((current) => {
                const next = { ...current };
                delete next[uploadConfirmation.key];
                return next;
              });
              for (const [requestId, key] of requestKeys.current) {
                if (key === uploadConfirmation.key) requestKeys.current.delete(requestId);
              }
              setUploadConfirmation(null);
            }}
            onConfirm={() => {
              const candidate = rows
                .flatMap((row) => row.readers)
                .find((reader) => voiceTargetKey(reader) === uploadConfirmation.key);
              if (candidate) startPreview(candidate, uploadConfirmation.confirmationToken);
              setUploadConfirmation(null);
            }}
          />
        )}
        {candidates === undefined && <p className="fy-voicesheet__none">Reading the catalogue…</p>}
        {candidates !== undefined && rows.length === 0 && (
          <p className="fy-voicesheet__none">No voices here — add a key in Providers, or install a local runtime.</p>
        )}
        {/* The catalogue scrolls in its own pane rather than growing the sheet: fifty cloud
            voices would otherwise push the press that spends money below the fold. */}
        <div className="fy-voicelist">
          {rows.map((row) => {
            // The reader the row is acting through: the picked one, else the assigned one, else
            // the first. A preset has exactly one.
            const picked =
              row.readers.find((reader) => voiceTargetKey(reader) === pick) ??
              row.readers.find((reader) => voiceTargetKey(reader) === assignedKey) ??
              row.readers[0];
            const key = picked ? voiceTargetKey(picked) : row.key;
            const requestId = requests[key];
            const result = requestId ? voiceAudio[requestId] : undefined;
            const error = result?.error ?? previews[key]?.error;
            const price = candidates?.previewMicroUsdByVoice[key] ?? candidates?.cloudPreviewMicroUsd;
            const notice = candidates?.notices[key];
            const shared = usedBy.get(key);
            const step = requestId
              ? jobs.find((job) => job.params["requestId"] === requestId)?.step
              : undefined;
            const pickedRow = picked ? rowFor(models, picked) : undefined;
            const isPicked = row.readers.some((reader) => voiceTargetKey(reader) === pick);
            const isCurrent = row.readers.some((reader) => voiceTargetKey(reader) === assignedKey);
            const library = row.clone !== null || row.designed !== undefined;
            return (
              <div
                key={row.key}
                className={cx("fy-voicerow", library && "fy-voicerow--readers", isPicked && "fy-voicerow--picked", isCurrent && "fy-voicerow--selected")}
              >
                {picked ? <ClipPlayButton
                  small
                  busy={picked.unavailableReason === undefined && Boolean(requestId && !result)}
                  label={picked.local ? "Preview · free" : "Preview"}
                  clip={
                    result?.status === "ready" && result.file
                      ? {
                          id: result.requestId,
                          url: mediaUrl(world.meta.slug, result.file),
                          title: row.label,
                          sub: `preview · ${readerName(picked, pickedRow)}`,
                        }
                      : null
                  }
                  onStart={picked.unavailableReason === undefined ? () => startPreview(picked) : undefined}
                /> : <span className="fy-voiceuse__noplay" />}
                <button
                  type="button"
                  className="fy-voicerow__pick"
                  disabled={row.readers.every((reader) => reader.unavailableReason !== undefined)}
                  onClick={() => setPick(key)}
                >
                  <span className="fy-voicerow__name">{row.label}</span>
                  <span className="fy-voicerow__sub">
                    {row.attributes.length > 0 ? row.attributes.join(", ") : row.clone !== null ? "cloned here" : ""}
                  </span>
                </button>
                {!library && picked && (
                  <span className="fy-voicerow__where">
                    {picked.local ? <Monitor size={12} /> : <Cloud size={12} />}
                    {/* One expression, so the reader and its price stay one text node: split in
                        two, React puts a comment between them and the pair cannot be read. */}
                    <span className="fy-mono">
                      {`${readerName(picked, pickedRow)}${isHostedVoiceReader(picked.provider, picked.model) ? " · presets" : ""}${
                        picked.local
                          ? " · free"
                          : price !== null && price !== undefined
                            ? ` · ${speechPlanLabel(pickedRow) ?? `${pickedRow?.pricing.kind === "perToken" ? "~" : ""}${formatMicroUsd(price)} preview`}`
                            : ""
                      }`}
                    </span>
                  </span>
                )}
                <span className="fy-mono fy-voicerow__note">
                  {picked ? rowNote({ candidate: picked, error, step, notice, current: isCurrent, shared }) : "no reader connected"}
                </span>
                {row.clone !== null && where === "mine" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="voice-delete"
                    disabled={deleting !== null}
                    onClick={() => startDelete(row.clone!)}
                  >
                    {deleting === row.clone ? <Loading inline label="Deleting…" /> : confirmDelete === row.clone ? "Delete for good" : "Delete"}
                  </Button>
                )}
                {/* The readers last in the row and on a line of their own beneath the name: beside
                    the name they left it a word a line, and the tab order stays the visual one. */}
                {library && row.readers.length > 0 && (
                  <span className="fy-readerchips" role="group" aria-label="Reader">
                    {row.readers.map((reader) => {
                      const readerKey = voiceTargetKey(reader);
                      return (
                        <button
                          key={readerKey}
                          type="button"
                          className="fy-readerchip"
                          aria-pressed={readerKey === key}
                          disabled={reader.unavailableReason !== undefined}
                          title={reader.unavailableReason}
                          data-testid={`voice-reader-${reader.provider}`}
                          onClick={() => setPick(readerKey)}
                        >
                          {reader.local ? <Monitor size={10} /> : <Cloud size={10} />}
                          {readerLabel(reader, rowFor(models, reader))}
                        </button>
                      );
                    })}
                  </span>
                )}
                {row.readers.length === 0 && (
                  <span className="fy-readerchips fy-mono">Connect a cloned-voice reader in Providers to use this recording for speech.</span>
                )}
              </div>
            );
          })}
        </div>
        </div>
        <footer className="fy-voicesheet__foot">
          <span className="fy-mono fy-character-sheet-selection">{chosen?.label ?? "Choose a voice"}</span>
          <span className="fy-voicesheet__push" />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            data-testid="voice-assign"
            disabled={chosen === undefined || chosen.unavailableReason !== undefined || assigning || pick === assignedKey}
            onClick={() => {
              if (!chosen) return;
              const provider = providerIdOf(chosen.provider);
              if (!provider) return;
              setAssigning(true);
              setRefusal(null);
              assigningRequest.current = assignVoice(world.meta.worldId, `characters/${sheet.id}.md`, {
                provider,
                model: chosen.model,
                voiceId: chosen.voiceId,
                label: chosen.label,
              });
              if (assigningRequest.current === null) {
                setAssigning(false);
                setRefusal("The studio is disconnected — the voice was not changed.");
              }
            }}
          >
            {assigning ? <Loading inline label="Assigning…" /> : `Assign to ${sheet.name.split(" ")[0]}`}
          </Button>
        </footer>
      </div>
    </BodyLayer>
  );
}
