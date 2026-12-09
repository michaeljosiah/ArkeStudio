import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  PlacePictureBindingSchema, aspectSupport, characterImageEstimateIsUsable, estimateCharacterImageMicroUsd,
  imagePriceCopy, orderedLocationViews, placePictureStale, placePositionPicture, positionPictureReferenceCount,
  type PlacePlan, type PlacePosition, type WorldBundle,
} from "@arke-studio/contracts";
import { productionModel, resolveModel, strandReason } from "../../components/dispatch-bar.js";
import { ImageDialog } from "../../components/image-dialog.js";
import { Button } from "../../components/ui.js";
import { acceptLocationView, generateLocationView, rejectReferenceTake, shallowEqual, subscribeQueueResults, useStoreSelector } from "../../lib/store.js";
import { renderGreyView } from "./plan-picture.js";
import { Eyebrow } from "./stage-inspector.js";

/** The same position and aspect on the desk and the phone. A queued drawing remains a
 * candidate until the author accepts it, including if the camera moves while it is drawn. */
export function PositionPictures({ world, productionId, plan, position, aspect }: {
  world: WorldBundle; productionId: string; plan: PlacePlan; position: PlacePosition; aspect: string;
}) {
  const { model, blocked } = useStoreSelector(({ state }) => {
    const { model, stranded } = resolveModel(state, "image", undefined, productionModel(state, productionId, "image"));
    return { model, blocked: stranded ? strandReason(state, stranded) : null };
  }, shallowEqual);
  const [grey, setGrey] = useState<{ key: string; src: string | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [request, setRequest] = useState<string | null>(null);
  const awaiting = useRef<string | null>(null);
  const key = JSON.stringify([plan.sheetId, plan.version, position.n, position.p, position.l, position.focalMm, aspect]);
  useEffect(() => {
    let src: string | null = null;
    try { src = renderGreyView(plan.sets, position, aspect, 1280); } catch { /* Context loss still leaves the saved picture and review available. */ }
    setGrey({ key, src: src?.startsWith("data:image/jpeg;base64,") ? src : null });
    // Only the saved set, camera and aspect affect the grey view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => subscribeQueueResults(result => {
    if (awaiting.current === null || result.requestId !== awaiting.current) return;
    awaiting.current = null;
    setRequest(null);
    setNote(result.failures[0]?.reason ?? null);
  }), []);
  const drawn = placePositionPicture(position, aspect);
  const greySrc = grey?.key === key ? grey.src : null;
  const matches = (params: Record<string, unknown>) => {
    const binding = PlacePictureBindingSchema.safeParse(params["positionPicture"]);
    return binding.success && binding.data.n === position.n && binding.data.aspect === aspect;
  };
  const reviewed = new Set(world.referenceReviews.map(review => review.takeId));
  const candidates = world.referenceTakes.filter(take => take.kind === "location-view" && take.reference?.sheetId === plan.sheetId
    && take.media && take.id !== drawn?.sourceTakeId && !reviewed.has(take.id) && matches(take.params));
  const job = useStoreSelector(({ state }) => state?.app.jobs.find(job => job.worldId === world.meta.worldId && job.target.kind === "location-view-candidate" && job.target.id === plan.sheetId
    && !["succeeded", "failed", "cancelled"].includes(job.status) && matches(job.params))?.status);
  const kit = world.referenceKits.find(kit => kit.sheetId === plan.sheetId);
  const required = positionPictureReferenceCount(Boolean(kit && orderedLocationViews(kit)[0]?.file), world.artDirection.masterLook !== undefined);
  const estimate = model ? estimateCharacterImageMicroUsd(model, "location-view", 1, required, undefined, aspect) : 0;
  const unavailable = blocked ?? (!model ? "Choose an image model in Settings"
    : model.unverified || model.accepts.referenceImages < required ? `${model.displayName} needs room for ${required} reference ${required === 1 ? "image" : "images"}`
    : !aspectSupport(model, aspect).ok ? `${model.displayName} does not draw at ${aspect}`
    : !characterImageEstimateIsUsable(model, estimate) ? "The studio could not price this picture"
    : !greySrc ? "The grey view needs WebGL" : undefined);
  const label = drawn ? "Redraw picture" : "Draw picture";
  const draw = () => {
    if (awaiting.current || job || !greySrc || !model || unavailable) return;
    const requestId = generateLocationView(world.meta.worldId, plan.sheetId, {
      name: position.name, count: 1,
      positionPicture: { n: position.n, aspect, setVersion: plan.version,
        camera: { p: position.p, l: position.l, focalMm: position.focalMm }, jpegBase64: greySrc.slice("data:image/jpeg;base64,".length) },
    }, { modelId: model.id });
    awaiting.current = requestId;
    setRequest(requestId);
    setNote(requestId ? null : "The studio is disconnected. Reconnect and try again.");
  };
  const image = (file: string, caption: string) => (
    <div className="fy-swstage__pip pl-plan__view">
      <ImageDialog worldSlug={world.meta.slug} path={`references/${plan.sheetId}/${file}`} label={`${position.name} · ${caption}`}
        title={position.name} subtitle={caption} triggerLabel={`View larger: ${position.name} · ${caption}`} closeLabel="Close view" triggerClassName="fy-locref__zoom" />
      <span>{caption}</span>
    </div>
  );
  return (
    <div className="fy-swstage__block" style={{ "--pl-aspect": aspect.replace(":", " / ") } as CSSProperties}>
      <Eyebrow title="View" meta={aspect} />
      <div className="pl-plan__views">
        <div className="fy-swstage__pip pl-plan__view">{greySrc && <img src={greySrc} alt="" />}<span>grey view</span></div>
        {drawn && image(drawn.file, placePictureStale(plan, position, drawn) ? "picture · stale" : "picture")}
      </div>
      <div className="fy-swstage__ways">
        <Button size="sm" variant="outline" disabled={Boolean(unavailable || request || job)} title={unavailable} onClick={draw}>
          {label}{model && <small className="fy-mono"> · {model.displayName}{!unavailable && ` · ${imagePriceCopy(model, estimate)}`}</small>}
        </Button>
      </div>
      {unavailable && <p className="fy-mono">{unavailable}</p>}
      {(request || job || note) && <p role="status" className="fy-mono">{note ?? (job === "needs-reconciliation" ? "Check the drawing in Jobs" : "Drawing…")}</p>}
      {candidates.map(take => (
        <div key={take.id} className="pl-plan__candidate">
          {image(`takes/${take.id}/${take.media}`, "picture to review")}
          <div className="fy-swstage__ways">
            <Button size="sm" variant="primary" onClick={() => acceptLocationView(world.meta.worldId, plan.sheetId,
              { source: "take", takeId: take.id }, { name: position.name })}>Accept</Button>
            <Button size="sm" variant="ghost" onClick={() => rejectReferenceTake(world.meta.worldId, take.id, "environment")}>Reject</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
