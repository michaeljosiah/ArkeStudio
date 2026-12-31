import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  formatMicroUsd,
  legacyVoiceModel,
  MAX_PERFORMANCE_RECORDING_BYTES,
  mutedDialogueGuides,
  PERFORMANCE_AUDIO_FILES,
  speechPlanLabel,
  normalizeSpeechText,
  ulid,
  type CadencePlan,
  type ManifestModel,
  type PerformanceGenerationQuote,
  type ProductionBundle,
  type SceneRecord,
  type Sheet,
  type WorldBundle,
  supportedDeliveries,
  supportsPerformanceGeneration,
  unrecordedFilmLines,
  voiceDisplayLabel,
  voiceSourceFor,
} from "@arke-studio/contracts";
import { Button } from "../../components/ui.js";
import { EditorDialog } from "../../components/editor-dialog.js";
import { dismissPlayback, playClip, playbackSnapshot } from "../../lib/audio.js";
import type { Excerpt } from "./guide-excerpt.js";
import { generatePerformance, send, subscribePerformanceResults, subscribeQueueResults, subscribeVoiceUploadConfirmations, useStoreSelector } from "../../lib/store.js";
import { RemoteVoiceUploadConfirmation } from "../../components/remote-voice-upload-confirmation.js";
import { SentAs } from "../../components/voice-direction.js";

/** One line the character speaks in the scene, as the dialog lists it (SPEC-044 R-16). */
export interface SpokenLine { id: string; shotId: string; blockId?: string; number: number; text: string }

const GuideExcerpt = lazy(() => import("./guide-excerpt.js"));

/** Never substitute another reader from the same provider for the assigned model. */
export function useLineReader(world: WorldBundle, sheet?: Sheet) {
  const voice = sheet?.voice;
  const assigned = voice && (voice.model ?? legacyVoiceModel(voice.provider, voice.voiceId, world.clonedVoices ?? []));
  return useStoreSelector(({ state }) => voice && state?.app.manifest?.models.find(model =>
    model.id === assigned && model.provider === voice.provider && supportsPerformanceGeneration(model) && !state.app.models.disabled.includes(model.id)));
}

function LineSheet({ title, onClose, review, children }: {
  title: string; onClose: () => void; review?: string; children: ReactNode;
}) {
  const sheet = <div className="fy-linedoor" {...(!review && { role: "dialog", "aria-label": title })}>
    <div className="fy-linedoor__head">
      <span id={review ? "cut-reading-title" : undefined}>{title}</span>
      <button type="button" className="fy-linedoor__close" aria-label="Close" autoFocus={!review} onClick={onClose}>×</button>
    </div>
    {review && <strong>{review}</strong>}
    {children}
  </div>;
  return review ? <EditorDialog open labelledBy="cut-reading-title" onClose={onClose}>{sheet}</EditorDialog> : sheet;
}

/** `sha256:<hex>` of the text as authored — the hash a read's target carries. */
export async function textHash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256:${Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const captureErrors: Record<string, string> = {
  NotAllowedError: "Microphone permission was denied.", NotFoundError: "No microphone is connected.",
  NotReadableError: "The microphone is busy or cannot be read.", OverconstrainedError: "This microphone cannot meet the capture settings.",
};

function LineChoice({ production, sceneId, lines, value, onChange, disabled }: {
  production: ProductionBundle; sceneId: string;
  lines: SpokenLine[]; value: string; onChange: (id: string) => void; disabled: boolean;
}) {
  if (lines.length < 2) return null;
  const missing = new Set(unrecordedFilmLines(production, sceneId, lines).map(line => line.id));
  const index = lines.findIndex(line => line.id === value);
  const next = lines.find((line, i) => i > index && missing.has(line.id)) ??
    lines.find((line, i) => i < index && missing.has(line.id));
  return <>
    <label className="fy-linedoor__line">
      <span>Line</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {lines.map((line) => <option key={line.id} value={line.id}>shot {line.number}{missing.has(line.id) && " · unrecorded"} · {line.text}</option>)}
      </select>
    </label>
    {next && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(next.id)}>Next unrecorded line</Button>}
  </>;
}

/**
 * Record a line (SPEC-044 R-14): the capture flow the performance panel carried, as a sheet over
 * the dialog. Explicit capture actions; silence never stops or submits a performance. What a
 * dispatch needs said about the audio — who performed it, one speaker, no music, whether it may
 * be sent to a cloud model — is asked here, once, and Keep selects (R-15).
 */
export function RecordLineSheet({ world, production, scene, sheet, lines, onClose, review }: {
  world: WorldBundle; production: ProductionBundle; scene: SceneRecord; sheet: Sheet; lines: SpokenLine[]; onClose: () => void;
  /** In the Cut, save an alternative for word checking and listening before selection (SPEC-069 R-65). */
  review?: string;
}) {
  const [lineId, setLineId] = useState(lines[0]?.id ?? "");
  const line = lines.find((candidate) => candidate.id === lineId);
  const [phase, setPhase] = useState<"idle" | "reading" | "permission" | "recording" | "stopping" | "captured" | "staging" | "kept" | "error">("idle");
  const [notice, setNotice] = useState("");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [basis, setBasis] = useState<"" | "self" | "authorized" | "licensed">("");
  const [oneSpeaker, setOneSpeaker] = useState(false);
  const [noMusic, setNoMusic] = useState(false);
  const [cloud, setCloud] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null), recorder = useRef<MediaRecorder | null>(null);
  const captureGeneration = useRef(0), preview = useRef<string | null>(null), pending = useRef<string | null>(null);
  const bridge = globalThis.window?.arke;
  const guides = review && bridge?.stagePerformanceAudio ? mutedDialogueGuides(production, world.artifacts, scene.id) : [];
  const [guideId, setGuideId] = useState("");
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null);
  const guide = guides.find(item => item.clipId === guideId);
  const stale = guideId && (!guide || (excerpt && (excerpt.revision !== guide.revision ||
    excerpt.hash !== guide.file.hash || excerpt.artifactId !== guide.file.id)));
  const stopTracks = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  const clearPreview = () => {
    if (preview.current) { if (playbackSnapshot().clip?.url === preview.current) dismissPlayback(); URL.revokeObjectURL(preview.current); preview.current = null; }
  };
  const discard = () => {
    captureGeneration.current++;
    if (recorder.current?.state === "recording") recorder.current.stop();
    stopTracks(); clearPreview(); setBlob(null); setGuideId(""); setExcerpt(null); setPhase("idle"); setNotice("");
    // Consent describes these bytes alone, even if the next read has the same words.
    setBasis(""); setOneSpeaker(false); setNoMusic(false); setCloud(false);
  };
  useEffect(() => () => { captureGeneration.current++; if (recorder.current?.state === "recording") recorder.current.stop(); stopTracks(); clearPreview(); }, []);
  useEffect(() => subscribePerformanceResults((result) => {
    if (result.requestId !== pending.current) return;
    pending.current = null;
    if (result.status === "kept" && result.reason === undefined) { onClose(); return; }
    setPhase(result.status === "kept" ? "kept" : "captured");
    setNotice(result.reason ?? "The recording could not be kept.");
  }), [onClose]);
  const start = async () => {
    const generation = ++captureGeneration.current;
    clearPreview(); setBlob(null); setNotice(""); setPhase("permission");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("Microphone recording is unavailable in this environment.");
      const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (generation !== captureGeneration.current) { media.getTracks().forEach((t) => t.stop()); return; }
      stream.current = media;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("This browser has no supported audio recorder format.");
      const recording = new MediaRecorder(media, { mimeType }); recorder.current = recording;
      const chunks: Blob[] = []; let failed = false, capturedBytes = 0;
      const fail = (reason: string) => { if (generation !== captureGeneration.current || failed) return; failed = true; setNotice(reason); setPhase("error"); if (recording.state === "recording") recording.stop(); };
      recording.ondataavailable = (event) => { capturedBytes += event.data.size; if (capturedBytes > MAX_PERFORMANCE_RECORDING_BYTES) { fail("Recording exceeds the 128 MiB capture limit."); return; } if (event.data.size) chunks.push(event.data); };
      recording.addEventListener("error", () => fail("The audio recorder failed. Capture a fresh performance."));
      media.getTracks().forEach((track) => { track.addEventListener("ended", () => { if (recording.state === "recording") fail("The microphone disconnected during recording."); }); });
      recording.onstop = () => {
        media.getTracks().forEach((t) => t.stop()); if (stream.current === media) stream.current = null;
        if (failed || generation !== captureGeneration.current) return;
        const captured = new Blob(chunks, { type: recording.mimeType });
        if (!captured.size) { setPhase("error"); setNotice("The recording contains no audio bytes."); return; }
        setBlob(captured); setPhase("captured"); setNotice("");
      };
      recording.start(500); setPhase("recording");
    } catch (error) {
      if (generation !== captureGeneration.current) return;
      stopTracks();
      setPhase("error"); const failure = error as Error;
      setNotice(captureErrors[failure.name] ?? failure.message);
    }
  };
  const busy = ["reading", "permission", "recording", "stopping", "staging"].includes(phase);
  const chooseFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file || !review || busy || !line || blob || guideId) return;
    const format = PERFORMANCE_AUDIO_FILES.find(item => file.name.toLowerCase().endsWith("." + item.extension));
    if (!format) return setNotice("Choose a WAV, MP3 or M4A recording.");
    if (!file.size) return setNotice("This recording is empty.");
    if (file.size > MAX_PERFORMANCE_RECORDING_BYTES) return setNotice("Choose a recording up to 128 MiB.");
    const generation = ++captureGeneration.current;
    setPhase("reading"); setNotice("Opening the recording…");
    try {
      // Freeze the preview now. Saving must use the same bytes even if the file changes.
      const bytes = await file.arrayBuffer();
      if (generation !== captureGeneration.current) return;
      setBlob(new Blob([bytes], { type: format.contentType }));
      setPhase("captured"); setNotice(file.name);
    } catch {
      if (generation !== captureGeneration.current) return;
      setPhase("error"); setNotice("Could not open this recording. Choose the file again.");
    }
  };
  const keep = async () => {
    if (!basis || !line || !bridge?.stagePerformanceAudio || busy) return;
    if (excerpt) {
      if (stale || !oneSpeaker || !noMusic) return;
      const requestId = ulid(); pending.current = requestId;
      setPhase("staging");
      if (!send({ kind: "keep-guide-reading", worldId: world.meta.worldId, productionId: production.meta.id,
        sceneId: scene.id, shotId: line.shotId, ...(line.blockId ? { blockId: line.blockId } : {}), expectedSceneVersion: scene.version,
        requestId, guide: excerpt, captureBasis: basis, select: false, attestations: ["single-speaker", "no-music"] })) {
        pending.current = null; setPhase("captured"); setNotice("The studio disconnected. Try saving again.");
      }
      return;
    }
    if (!blob) return;
    setPhase("staging");
    const generation = captureGeneration.current;
    try {
      const staged = await bridge.stagePerformanceAudio({ name: "performance", contentType: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) });
      if (generation !== captureGeneration.current) { if (staged.ok) await bridge.discardPerformanceAudio?.(staged.spoolId); return; }
      if (!staged.ok) { setPhase("captured"); setNotice(staged.reason); return; }
      const requestId = ulid(); pending.current = requestId;
      const attestations = [...(oneSpeaker ? ["single-speaker" as const] : []), ...(noMusic ? ["no-music" as const] : [])];
      if (!send({ kind: "keep-performance-recording", worldId: world.meta.worldId, productionId: production.meta.id,
        sceneId: scene.id, shotId: line.shotId, ...(line.blockId ? { blockId: line.blockId } : {}), expectedSceneVersion: scene.version,
        requestId, spoolId: staged.spoolId, captureBasis: basis, select: review === undefined,
        ...(attestations.length ? { attestations } : {}), ...(cloud ? { cloudBasis: basis } : {}) })) {
        await bridge.discardPerformanceAudio?.(staged.spoolId); pending.current = null; setPhase("captured"); setNotice("The studio disconnected. Your local preview remains available.");
      }
    } catch { if (generation === captureGeneration.current) { setPhase("captured"); setNotice("The desktop could not stage this recording. Your preview remains available for retry."); } }
  };
  return (
    <LineSheet title="Record a line" onClose={onClose} review={review}>
      <LineChoice production={production} sceneId={scene.id} lines={lines} value={lineId}
        disabled={busy || blob !== null || !!guideId} onChange={(id) => { discard(); setLineId(id); }} />
      {line ? <blockquote className="fy-linedoor__text">{line.text}</blockquote> : <p className="fy-linedoor__note">no line to read</p>}
      {guideId ? <>
        {stale || !guide ? <p role="alert">The guide changed. Discard this excerpt and check the current Cut.</p> : <>
          {guides.length > 1 && !excerpt ? <label className="fy-linedoor__line">Guide
            <select value={guideId} onChange={event => setGuideId(event.target.value)}>
              {guides.map(g => <option key={g.clipId} value={g.clipId}>{g.label}</option>)}
            </select>
          </label> : <strong>{guide.label}</strong>}
          <Suspense fallback={<span role="status">Opening the guide…</span>}>
            <GuideExcerpt key={[guideId, guide.revision, guide.file.id, guide.file.hash].join("/")} guide={guide} slug={world.meta.slug}
              excerpt={excerpt} choose={setExcerpt} />
          </Suspense>
        </>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={discard}>Discard</Button>
      </> : <div className="fy-linedoor__actions">
        <Button size="sm" disabled={busy || !line || blob !== null} onClick={() => { void start(); }}>Start</Button>
        <Button size="sm" disabled={phase !== "recording"} onClick={() => { setPhase("stopping"); recorder.current?.stop(); }}>Stop</Button>
        {review && bridge?.stagePerformanceAudio && !blob && <>
          <input ref={picker} type="file" hidden accept={PERFORMANCE_AUDIO_FILES.map(item => "." + item.extension).join(",")}
            disabled={busy || !line} onChange={event => chooseFile(event.currentTarget)} />
          <Button size="sm" variant="outline" disabled={busy || !line} onClick={() => picker.current?.click()}>Choose recording</Button>
          {!!guides.length && <Button size="sm" variant="outline" disabled={busy || !line}
            onClick={() => { discard(); setGuideId(guides[0]!.clipId); }}>From guide</Button>}
        </>}
        {blob && <Button size="sm" variant="ghost" onClick={() => { if (!preview.current) preview.current = URL.createObjectURL(blob); void playClip({ id: `capture/${line?.shotId ?? ""}`, url: preview.current, title: `${sheet.name} · take` }); }}>Play</Button>}
        {blob && <Button size="sm" variant="ghost" disabled={phase === "staging"} onClick={discard}>Discard</Button>}
      </div>}
      <p role="status" aria-live="polite" className="fy-linedoor__note">
        {phase === "recording" ? "recording · press Stop when finished" : phase === "permission" ? "asking for the microphone" : phase === "staging" ? "keeping" : notice}
      </p>
      {(blob || (excerpt && !stale)) && phase !== "kept" && (
        <div className="fy-linedoor__keep">
          <label>Who performed it
            <select value={basis} disabled={busy} onChange={(event) => setBasis(event.target.value as typeof basis)}>
              <option value="">choose</option>
              <option value="self">I did</option>
              <option value="authorized">the performer authorized this capture</option>
              <option value="licensed">it is licensed for this use</option>
            </select>
          </label>
          <label><input type="checkbox" checked={oneSpeaker} disabled={busy} onChange={(event) => setOneSpeaker(event.target.checked)} /> one speaker</label>
          <label><input type="checkbox" checked={noMusic} disabled={busy} onChange={(event) => setNoMusic(event.target.checked)} /> no music</label>
          {excerpt ? <p>Only this excerpt is copied. Saving it grants no permission to send audio.</p> :
            <label><input type="checkbox" checked={cloud} disabled={busy} onChange={(event) => setCloud(event.target.checked)} /> may be sent to cloud models</label>}
          {review && <p>Check the words and listen in Other readings before choosing this recording.</p>}
          <Button size="sm" variant="primary" disabled={busy || !basis || !bridge?.stagePerformanceAudio || (!!excerpt && (!oneSpeaker || !noMusic))} onClick={() => { void keep(); }}>{review ? "Save for review" : "Keep"}</Button>
          {!bridge?.stagePerformanceAudio && <p className="fy-linedoor__note">Keeping a line needs the desktop app.</p>}
        </div>
      )}
    </LineSheet>
  );
}

/**
 * Generate a line (SPEC-044 R-14): the quote-and-confirm flow the generation panel carried,
 * without its cadence editor — cadence belongs to the Voice page (R-16). The line arrives
 * unreviewed and takes its place on the Voice row as `new`.
 */
export function GenerateLineSheet({ world, production, scene, sheet, model, lines, onClose, review }: {
  world: WorldBundle; production: ProductionBundle; scene: SceneRecord; sheet: Sheet; model: ManifestModel; lines: SpokenLine[]; onClose: () => void;
  review?: string;
}) {
  const [lineId, setLineId] = useState(lines[0]?.id ?? "");
  const line = lines.find((candidate) => candidate.id === lineId);
  const [hash, setHash] = useState("");
  const [quote, setQuote] = useState<PerformanceGenerationQuote | null>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<{
    requestId: string; order?: { worldId: string; operationId: string }; changed?: boolean;
  } | null>(null);
  const busy = pending !== null;
  // A cloned voice through a hosted reader asks the vendor's question on the first Generate
  // (SPEC-046 R-16): answered here, the same press goes again with the token.
  const [uploadConfirmation, setUploadConfirmation] = useState<{ destinationLabel: string; confirmationToken: string; destinationNotice?: string } | null>(null);
  const normalized = normalizeSpeechText(line?.text ?? "");
  const source = sheet.voice && voiceSourceFor(world.clonedVoices ?? [], model.provider, model.id, sheet.voice.voiceId);
  const clip = source?.kind === "cloned" ? source.voice : undefined;
  // Match the authored target and reader, including the chosen recording. An unrelated scene save
  // must not discard a price. Two occurrences of the same words still need separate quotes.
  const inputs = JSON.stringify([world.meta.worldId, production.meta.id, scene.id, lineId, line?.shotId,
    line?.blockId, line?.text, sheet.id, sheet.voice, model, source?.kind,
    clip?.clip, clip?.artifactId, clip?.consent, clip?.language, clip?.transcript]);
  useLayoutEffect(() => {
    let active = true;
    setHash(""); setQuote(null); setUploadConfirmation(null); setNotice("");
    // Drop a late price. Keep an order already sent cancellable until its own reply arrives.
    setPending(previous => previous?.order ? { ...previous, changed: true } : null);
    if (normalized) void textHash(normalized).then((value) => { if (active) setHash(value); });
    return () => { active = false; };
  }, [inputs, normalized]);
  useLayoutEffect(() => {
    if (!pending) return;
    const finish = (id: string, previous = "The reading changed. Check the new quote before generating.") => {
      if (id !== pending.requestId) return false;
      setPending(null);
      if (pending.changed) setNotice(previous);
      return !pending.changed;
    };
    const offResult = subscribePerformanceResults(result => {
      if (!finish(result.requestId, result.status === "kept" ? "The previous reading was saved." : result.reason)) return;
      if (result.status === "kept") { onClose(); return; }
      if (result.quote) setQuote(result.quote);
      setNotice(result.reason ?? "");
    });
    const offQueue = subscribeQueueResults(result => {
      if (!finish(result.requestId, result.disposition === "accepted" ? "The previous reading was queued. Check Jobs." : result.failures[0]?.reason)) return;
      if (result.disposition === "accepted") { onClose(); return; }
      setQuote(null); setNotice(result.failures[0]?.reason ?? "Generation was not queued.");
    });
    const offUpload = subscribeVoiceUploadConfirmations(confirmation => {
      if (!finish(confirmation.requestId)) return;
      setUploadConfirmation({ destinationLabel: confirmation.destinationLabel, confirmationToken: confirmation.confirmationToken,
        ...(confirmation.destinationNotice !== undefined ? { destinationNotice: confirmation.destinationNotice } : {}) });
    });
    return () => { offResult(); offQueue(); offUpload(); };
  }, [pending, onClose]);
  const generate = (voiceUploadConfirmedFor?: string) => {
    if (!quote || busy) return;
    const order = { worldId: world.meta.worldId, operationId: quote.operationId };
    const requestId = generatePerformance({ ...order, confirmedMicroUsd: quote.estimatedMicroUsd,
      ...(voiceUploadConfirmedFor !== undefined ? { voiceUploadConfirmedFor } : {}) });
    if (requestId) setPending({ requestId, order });
    else setNotice("The studio is disconnected.");
  };
  const order = pending?.order;
  const cancel = order && <Button size="sm" variant="ghost" onClick={() => send({ kind: "cancel-performance-generation", ...order })}>Cancel</Button>;
  // Measured where the reader reads it; a reader that takes no delivery (Eleven Multilingual v2,
  // design turn 181) reads its own way, rather than refusing every line it is asked for.
  const plan: CadencePlan = { schemaVersion: 1, sourceTextHash: hash, ...(supportedDeliveries(model).includes("measured") ? { delivery: "measured" as const } : {}), speed: 1, cues: [] };
  return (
    <LineSheet title="Generate a line" onClose={onClose} review={review}>
      <LineChoice production={production} sceneId={scene.id} lines={lines} value={lineId} disabled={busy} onChange={setLineId} />
      {line ? <blockquote className="fy-linedoor__text">{line.text}</blockquote> : <p className="fy-linedoor__note">no line to read</p>}
      <p className="fy-linedoor__note">{sheet.voice === undefined ? "" : voiceDisplayLabel(sheet.voice, world)} · {model.displayName}{review && " · " + model.provider}</p>
      {quote === null ? (
        <div className="fy-linedoor__actions">
          <Button size="sm" disabled={busy || !line || !hash || !sheet.voice} onClick={() => {
            if (!line || !sheet.voice) return;
            const requestId = ulid();
            if (send({ kind: "prepare-performance-generation", requestId, worldId: world.meta.worldId, productionId: production.meta.id, sceneId: scene.id,
              shotId: line.shotId, ...(line.blockId ? { blockId: line.blockId } : {}), expectedSceneVersion: scene.version, expectedVoiceId: sheet.voice.voiceId, modelId: model.id, cadencePlan: plan })) {
              setPending({ requestId });
            } else setNotice("The studio is disconnected.");
          }}>Quote</Button>
          {cancel}
        </div>
      ) : (
        <div className="fy-linedoor__keep">
          <SentAs {...(quote.mapping.instructions !== undefined ? { style: quote.mapping.instructions } : {})} text={quote.mapping.providerText} held={[]} />
          {uploadConfirmation && (
            <RemoteVoiceUploadConfirmation
              destinationLabel={uploadConfirmation.destinationLabel}
              destinationNotice={uploadConfirmation.destinationNotice}
              returnFocus={() => generateButton.current}
              onCancel={() => setUploadConfirmation(null)}
              onConfirm={() => { const token = uploadConfirmation.confirmationToken; setUploadConfirmation(null); generate(token); }}
            />
          )}
          <div className="fy-linedoor__actions">
            <Button ref={generateButton} size="sm" variant="primary" disabled={busy || uploadConfirmation !== null} onClick={() => generate()}>Generate · {speechPlanLabel(model) ?? (quote.estimatedMicroUsd === 0 ? "local" : `${model.pricing.kind === "perToken" ? "~" : ""}${formatMicroUsd(quote.estimatedMicroUsd)}`)}</Button>
            {cancel}
          </div>
        </div>
      )}
      <p role="status" className="fy-linedoor__note">{pending?.changed ? "Waiting for the previous generation request." : notice}</p>
    </LineSheet>
  );
}
