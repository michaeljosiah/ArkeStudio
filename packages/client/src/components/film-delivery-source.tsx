import { useMemo } from "react";
import { productionExportFingerprint, sameFilmDeliveryOptions, type FilmDeliveryOptions, type ProductionBundle, type WorldBundle } from "@arke-studio/contracts";
import { latestFilmReceipt } from "../lib/film-delivery.js";
import { useExports } from "../lib/store.js";

export function FilmDeliverySource({ world, production, options }: { world: WorldBundle; production: ProductionBundle; options?: FilmDeliveryOptions }) {
  const exports = useExports();
  const receipt = useMemo(() => latestFilmReceipt(exports, world.meta.worldId, production.meta.id), [exports, world.meta.worldId, production.meta.id]);
  const recorded = receipt?.sourceFingerprint;
  const current = useMemo(() => {
    if (!recorded) return undefined;
    try { return productionExportFingerprint(world, production); }
    catch { return undefined; } // An invalid scene flow has no comparable render inputs.
  }, [recorded, world, production]);
  if (!receipt) return null;
  const review = receipt.filmDelivery;
  const settings = !options ? null : !review ? "Delivery settings unrecorded" :
    sameFilmDeliveryOptions(review.options, options) ? "Delivery settings match" : "Delivery settings have changed";
  return <p className="fy-mono" data-testid="film-delivery-source">Last film export
    {review?.draftSlateFrame !== undefined && ` · Draft with a slate at Cut frame ${review.draftSlateFrame}`}
    {review?.draftReviewFrame !== undefined && ` · Draft awaiting final review at Cut frame ${review.draftReviewFrame}`}
    {review?.finalReviewIds && ` · ${review.finalReviewIds.length} scene${review.finalReviewIds.length === 1 ? "" : "s"} reviewed`}
    {review?.timelineRevision != null && ` · Cut revision ${review.timelineRevision}`}
    {" · "}{recorded === undefined ? "Source revision unavailable" :
      <>{current === undefined ? "Source comparison unavailable" : recorded === current ? "Matches the current production" : "Production has changed"} · source <code>{recorded.split(":").at(-1)?.slice(0, 12)}</code></>}
    {settings && ` · ${settings}`}</p>;
}
