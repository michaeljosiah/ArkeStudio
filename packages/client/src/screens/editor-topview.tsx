import { useEffect, useRef, useState, type RefObject } from "react";
import { compositionReview, creditText, happyWanPublishedMicros, topviewBudget, topviewLedgerCost, topviewQuoteChanges, topviewRefusal, ulid, type DomainEvent, type TakeRequest, type TopviewQuote } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { JobStorageWaitNotice } from "../components/job-storage-wait.js";
import { openActivityPanel } from "../lib/activity-panel.js";
import { send, useConnection, useStoreSelector } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";

type Result = Extract<DomainEvent, { type: "topview.result" }>["result"];
type Basis = "self" | "authorized" | "licensed";

export function CompositionMatch({ name, compositions, cast }: ReturnType<typeof compositionReview>["matches"][number]) {
  return <p>{name} · {compositions.map(item => item.subject).join(", ")} · Same image as{" "}
    {[...new Set(cast.map(item => item.subject + " · " + item.role))].join(", ")}.</p>;
}

export function TopviewApproval({ score, worldId, digest, disabled, lastQuote, sentQuote, marked, setMarked, busy, setBusy, resetRemake }: {
  score: TakeRequest; worldId: string; digest: string; disabled: boolean;
  lastQuote: RefObject<TopviewQuote | null>;
  sentQuote?: TopviewQuote | undefined;
  marked: string[]; setMarked: (digests: string[]) => void;
  busy: boolean; setBusy: (value: boolean) => void;
  resetRemake: (() => void) | undefined;
}) {
  const [result, show] = useState<Result>();
  const [comparison, compare] = useState<{ sent: boolean; changes: string[] }>();
  const [now, tick] = useState(Date.now);
  const [rate, setRate] = useState("");
  const [basis, setBasis] = useState<Basis | "">("");
  const [rights, setRights] = useState(false);
  const [allowCast, setAllowCast] = useState(false);
  const [consent, setConsent] = useState(false);
  const [workingQuote, setWorkingQuote] = useState<string>();
  const pending = useRef<string | null>(null);
  const connected = useConnection() === "open";
  const [submitted, setSubmitted] = useState<string>();
  const quote = result?.kind === "quote" ? result.quote : null;
  const { productionId, sceneId, approvalId, resolution } = score;
  const storageWait = useStoreSelector(store => result?.kind === "queued" ? store.state?.app.jobs.find(job =>
    job.id === result.jobId && job.worldId === worldId && job.productionId === productionId && job.provider === "topview")?.storageWait : undefined);
  // One quote is consumed by one approval. A queue snapshot can arrive
  // without the socket response, or before it. Never send it again.
  const landed = useStoreSelector(store => submitted && store.state?.app.jobs.find(job =>
    job.worldId === worldId && job.productionId === productionId && job.provider === "topview" &&
    job.idempotencyKey === submitted)?.id);
  useEffect(() => {
    if (!landed) return;
    pending.current = null;
    setSubmitted(undefined);
    setBusy(false);
    show({ kind: "queued", jobId: landed });
  }, [landed, setBusy]);
  useEffect(() => {
    if (connected) return;
    setConsent(false);
    setBusy(false);
    if (submitted) {
      show(undefined); // Discard the spent quote but still accept its acknowledgement.
      return;
    }
    if (result?.kind === "queued") return;
    if (resetRemake) { resetRemake(); return; }
    if (!pending.current && !quote) return;
    pending.current = null;
    show({ kind: "refused", reason: "The price check was interrupted. Reconnect and check the live price again." });
  }, [connected, quote, submitted, setBusy, resetRemake, result?.kind]);
  const audio = score.inputAudios.length;
  const camera = score.inputVideos?.[0]?.bindings[0];
  const cameraClipId = camera && score.pieces.find(piece => piece.shotId === camera.shotId)?.clipId;
  const pauses = score.inputAudios.filter(item => item.boundarySilence).map(item => item.name);
  const { matches, choices, flagged, needsOverride } = compositionReview(score, marked);
  const published = happyWanPublishedMicros(score);
  const budgetMicros = quote ? topviewBudget(score, quote) : 0;
  const blocked = quote && topviewRefusal(score, quote, quote, now);
  const rateMicros = /^(?:\d+|\d*\.\d{1,6})$/.test(rate) && Number(rate) <= 1000 ? Math.round(Number(rate) * 1e6) : 0;
  useEffect(() => onEvent("topview.result", event => {
    if (event.worldId !== worldId || event.productionId !== productionId || event.requestId !== pending.current) return;
    pending.current = null;
    setSubmitted(undefined);
    setBusy(false);
    setConsent(false);
    const receivedAt = Date.now();
    tick(receivedAt);
    if (event.result.kind === "quote") {
      const next = event.result.quote;
      if (next.digest !== digest) {
        show({ kind: "refused", reason: "This price is for a different Take Score. Check the live price again." });
        return;
      }
      // A retake can compare the old terms. Only the new result can authorize this job.
      const before = lastQuote.current ?? sentQuote;
      compare(before && { sent: !lastQuote.current, changes: topviewQuoteChanges(before, next, receivedAt) });
      lastQuote.current = next;
    }
    show(event.result);
  }), [worldId, productionId, digest, lastQuote, sentQuote, setBusy]);
  useEffect(() => {
    if (!quote || blocked) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [quote, blocked]);

  const locked = busy || disabled || !connected || !!submitted;
  const canQuote = !locked && rights && (!audio || !!basis) && (!needsOverride || allowCast);
  const ready = !!quote && canQuote && !blocked && consent && rateMicros > 0;
  const reviewRights = (checked: boolean) => {
    show(undefined);
    setConsent(false);
    setRights(checked);
  };
  const act = (approve: boolean) => {
    if (pending.current || !canQuote || (approve && (!ready || !quote || topviewRefusal(score, quote, quote)))) return;
    const requestId = ulid();
    pending.current = requestId;
    if (approve && quote) setSubmitted(quote.id);
    setBusy(true);
    setConsent(false);
    const base = { requestId, worldId, productionId, digest, reviewedRightsAndLikenesses: true as const,
      ...(needsOverride && allowCast ? { allowCastAsComposition: true as const } : {}),
      ...(flagged.length > 0 ? { compositionLikenesses: flagged } : {}),
      ...(pauses.length && rights ? { acceptsGuideSilence: true as const } : {}),
      ...(audio && basis ? { guideBasis: basis } : {}) };
    if (send(approve && quote ? {
      ...base, kind: "approve-topview-take", quoteId: quote.id, payableMicros: quote.payableMicros, budgetMicros,
      ...(workingQuote === quote.id && { useCheckedReturn: true as const }),
      microUsdPerCredit: rateMicros, allowUploadAndSpend: true, acceptsUnreservedPrice: true,
    } : {
      ...base, kind: "quote-topview", sceneId, approvalId, resolution, sound: score.sound, clipIds: score.pieces.map(piece => piece.clipId),
      ...(cameraClipId ? { cameraClipId } : {}),
      ...(score.retakeFor ? { retakeFor: score.retakeFor } : {}),
    })) return;
    pending.current = null;
    setSubmitted(undefined);
    setBusy(false);
    show({ kind: "refused", reason: "Reconnect to Studio and check Activity before trying again." });
  };

  if (submitted && !busy) return <div role="alert">
    <p>Could not confirm whether this take was queued. Check Activity and Topview before approving another job.
      Studio will not send this approval again.</p>
    <Button size="sm" variant="outline" onClick={() => openActivityPanel("inbox")}>Check Activity</Button>
  </div>;
  if (result?.kind === "queued") return <>
    <p role="status">Queued once · {result.jobId}. Follow this take in Activity. If the charge is uncertain, check Topview before approving another take.</p>
    {storageWait && <JobStorageWaitNotice wait={storageWait} connected={connected} />}
  </>;
  return <section aria-label="Topview approval">
    <p>Topview · HappyWan · Preview integration. Checking sends model settings and queries your API balance. No files, prompt or credits are used for this check.</p>
    {!!audio && <label>Permission for all voice guides
      <select value={basis} disabled={locked} onChange={event => { setBasis(event.target.value as Basis | ""); reviewRights(false); }}>
        <option value="">Choose the basis for cloud use</option>
        <option value="self">My voice</option><option value="authorized">Speaker permission</option><option value="licensed">Licensed</option>
      </select>
    </label>}
    {choices.length > 0 && <>
      <strong>Check the composition pictures</strong>
      <p>Mark any picture that shows a likeness. Check crops and different poses yourself.</p>
      {choices.map(image => <label key={image.name}>
        <input type="checkbox" name="compositionLikeness" disabled={locked} checked={flagged.includes(image.digest)}
          onChange={event => {
            setMarked(event.target.checked ? [...marked, image.digest] : marked.filter(hash => hash !== image.digest));
            setAllowCast(false);
            reviewRights(false);
          }} />
        {image.name} · {image.bindings.filter(b => b.role === "composition").map(b => b.subject).join(", ")} shows a likeness
      </label>)}
    </>}
    {needsOverride && <>
      <strong>Likeness in a composition picture</strong>
      {matches.map(match => <CompositionMatch key={match.name} {...match} />)}
      <p>The model may copy a face, build or costume. Replace the picture in the shot with featureless figures, or keep this choice for this request.</p>
      <label><input type="checkbox" name="castComposition" disabled={locked} checked={allowCast} onChange={event => {
        setAllowCast(event.target.checked);
        reviewRights(false);
      }} />Keep these likenesses in the composition pictures for this request</label>
    </>}
    <label><input type="checkbox" name="referenceRights" disabled={locked || (!!audio && !basis) || (needsOverride && !allowCast)} checked={rights}
      onChange={event => reviewRights(event.target.checked)} />
      I have permission to send the prompt, {score.inputImages.length} images{camera && ", the silent Stage movie for " + camera.subject}, all likenesses{audio ? " and " + audio + " complete single-speaker recordings without music" : ""} to Topview.
      {score.sound === "checked-return-or-master" && <> This includes generating spoken dialogue from these voices.</>}
      {pauses.length > 0 && <> I want to keep the silence in {pauses.join(", ")}.</>}
    </label>
    <Button size="sm" disabled={!canQuote} onClick={() => act(false)}>{quote ? "Refresh price and balance" : "Check live price and balance"}</Button>
    {busy && <p role="status">Waiting for confirmation…</p>}
    {result?.kind === "refused" && <p role="alert">{result.reason}</p>}
    {quote && <>
      {comparison && comparison.changes.length > 0 && <div role="status">
        <strong>{comparison.sent ? "Since the sent quote" : "Since the previous live check"}</strong>
        <ul>{comparison.changes.map(change => <li key={change}>{change}</li>)}</ul>
      </div>}
      <p><strong>Budget · {creditText(budgetMicros)} credits</strong> · API balance {quote.balanceMicros === null ? "unavailable" : creditText(quote.balanceMicros) + " credits"}</p>
      <p>Topview estimate · {creditText(quote.payableMicros)} credits · Published API rate · {creditText(published)} credits for {score.duration} s</p>
      {quote.payableMicros !== published && <p role="alert">The prices differ. Arke uses the higher amount for approval, balance checks and the ledger estimate. Topview may charge more.</p>}
      {blocked ? <p role="alert">{blocked}</p> : <>
        <p>Arke quote expires in {Math.ceil((Date.parse(quote.expiresAt) - now) / 1000)} s. Arke checks again before sending. Topview does not reserve the price and may charge a different amount. Remote cancellation is unavailable.</p>
        <label>Your USD cost per credit for the spend ledger
          <input type="text" inputMode="decimal" placeholder="USD per credit" disabled={locked} value={rate}
            onChange={event => { setRate(event.target.value); setConsent(false); }} />
        </label>
        {rateMicros > 0 ? <p>Ledger estimate · ${(topviewLedgerCost(budgetMicros, rateMicros) / 1e6).toFixed(6)}</p>
          : <p>Enter your plan’s positive unit cost in USD, up to six decimal places.</p>}
        <label><input type="checkbox" name="useCheckedReturn" disabled={locked} checked={workingQuote === quote.id}
          onChange={event => { setWorkingQuote(event.target.checked ? quote.id : undefined); setConsent(false); }} />
          Put this take on the working Cut if all checks pass
        </label>
        {workingQuote === quote.id && <p>Keep this world open. After local checks and a matching visual review of each shot,
          Studio can replace the approved drawings or blockout in one edit. Changed timing waits for you. Watch the scene before final delivery.</p>}
        <label><input type="checkbox" aria-label="Accept a variable final charge" disabled={locked} checked={consent} onChange={event => setConsent(event.target.checked)} />
          I accept that the final charge can change.
        </label>
        <Button size="sm" disabled={!ready} onClick={() => act(true)}>Approve and generate · {creditText(budgetMicros)} credits</Button>
      </>}
    </>}
  </section>;
}
