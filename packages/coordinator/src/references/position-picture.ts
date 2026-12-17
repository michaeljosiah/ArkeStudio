import { createHash } from "node:crypto";
import { join } from "node:path";
import { PlacePictureBindingSchema, PlacePlanRefused, PlacePlanSchema, parseAspect, placePictureStale, orderedLocationViews,
  type ClientMessage, type ManifestModel, type ReferenceKit, type Sheet, type Take } from "@arke-studio/contracts";
import { ownDirectory } from "../artifacts/contained.js";
import { readPictureSize } from "../productions/audiobook-video.js";
import { imageFormatOf } from "../queue/verify.js";
import { deterministicUlid } from "../queue/deterministic-ulid.js";
import { atomicWriteFile } from "../world/atomic.js";
import { readContainedImageReferences, readContainedMediaBytes } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { locationViewRequests } from "./generate.js";
import { commitReferenceRecord } from "./kit.js";
import { planFile, readPlacePlan } from "./place-plan.js";
import { referenceReviewDecision } from "./takes.js";

const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
type Draw = Extract<ClientMessage, { kind: "generate-location-view" }>;

/** Pin the rendered grey and every image in its quote. A waiting job reads exactly those bytes. */
export async function positionPictureRequests(store: WorldStore, sheet: Sheet, kit: ReferenceKit | null, model: ManifestModel,
  draw: Draw, input: NonNullable<Draw["positionPicture"]>) {
  const { jpegBase64, ...binding } = input;
  const grey = Buffer.from(jpegBase64, "base64");
  const size = await readPictureSize(grey, "display"), aspect = parseAspect(binding.aspect)!;
  const width = Math.round(aspect >= 1 ? 1280 : 1280 * aspect), height = Math.round(aspect >= 1 ? 1280 / aspect : 1280);
  if (grey.toString("base64") !== jpegBase64 || imageFormatOf(grey)?.contentType !== "image/jpeg" || size?.width !== width || size.height !== height) {
    throw new Error("The position's grey view must be a 1280-pixel JPEG in its selected aspect");
  }
  return store.ownedWrite(async () => {
    const found = await readPlacePlan(store, sheet.id);
    const position = found?.plan.positions.find(item => item.n === binding.n);
    if (!found || found.plan.sheetId !== sheet.id || !position || placePictureStale(found.plan, position, binding)) {
      throw new Error("The place's set or camera has changed. Draw its current grey view");
    }
    if (draw.establishing || draw.references?.length) throw new Error("A position uses the grey view, the establishing view and the world's look");
    const fileName = `position-grey-${digest(grey)}.jpg`, file = `references/${sheet.id}/${fileName}`;
    const bundle = store.getBundle();
    const anchorFile = kit && orderedLocationViews(kit)[0]?.file;
    const requests = locationViewRequests(bundle.meta, bundle.artDirection, sheet, kit, model, {
      name: position.name, count: draw.count, generationKey: draw.requestId,
      ...(anchorFile ? { anchorFile } : {}), ...(draw.tier ? { tier: draw.tier } : {}),
      positionPicture: { file, binding },
    });
    // A plan already exists in this directory. Keep its exact input available through dispatch
    // and restart, without replacing a mutable staged reference another generation relies on.
    const directory = await ownDirectory(store.dir, "references", sheet.id);
    if (!directory) throw new Error("The place's reference directory is unavailable");
    await atomicWriteFile(join(directory, fileName), grey);
    const references = requests[0]!.input.params.references as string[];
    const images = await readContainedImageReferences(store.dir, references);
    const pins = references.map((path, i) => ({ file: path, hash: digest(images[i]!.data) }));
    if (pins[0]?.hash !== digest(grey)) throw new Error("The grey view changed during preparation");
    for (const request of requests) {
      request.input.params.generationQuoteReferences = pins;
      request.input.idempotencyKey = deterministicUlid(`position-picture/${store.worldId}/${request.input.target.id}`);
    }
    return requests;
  });
}

/** Accept the original take onto its position in the same commit as the review. A camera
 * or set edit since the draw leaves the new picture visibly stale. Removed positions stay gone. */
export async function acceptPositionPicture(store: WorldStore, sheetId: string, take: Take): Promise<boolean> {
  if (!("positionPicture" in take.params)) return false;
  const binding = PlacePictureBindingSchema.parse(take.params.positionPicture);
  const media = take.media;
  if (take.kind !== "location-view" || take.reference?.sheetId !== sheetId || !media || /[\\/]/.test(media)) {
    throw new PlacePlanRefused("The candidate is not this place's position picture");
  }
  const found = await readPlacePlan(store, sheetId);
  if (found?.plan.sheetId !== sheetId || !found.plan.positions.some(item => item.n === binding.n)) {
    throw new PlacePlanRefused("This position no longer exists");
  }
  const file = `takes/${take.id}/${media}`;
  const bytes = await readContainedMediaBytes(store.dir, `references/${sheetId}/${file}`, store.closingSignal);
  if (!imageFormatOf(bytes) || (take.mediaHash && take.mediaHash !== `sha256:${digest(bytes)}`)) throw new PlacePlanRefused("The candidate picture has changed since it was filed");
  const size = await readPictureSize(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), "display");
  if (!size) throw new PlacePlanRefused("The candidate picture's dimensions could not be read.");
  // Use the same 2% allowance as the returned-picture shape check. Some routes round to a pixel grid.
  if (Math.abs(size.width / size.height / parseAspect(binding.aspect)! - 1) > 0.02) {
    throw new PlacePlanRefused(`The provider returned ${size.width} × ${size.height} for this ${binding.aspect} position picture.`);
  }
  const acceptedAt = store.now();
  const picture = { file, sourceTakeId: take.id, acceptedAt, aspect: binding.aspect, setVersion: binding.setVersion, camera: binding.camera };
  const positions = found.plan.positions.map(item => item.n !== binding.n ? item :
    { ...item, pictures: [...(item.pictures ?? []).filter(previous => previous.aspect !== binding.aspect), picture] });
  const next = PlacePlanSchema.parse({ ...found.plan, positions });
  await commitReferenceRecord(store, [planFile(next, found.raw)], referenceReviewDecision(acceptedAt, take, "accept"), {
    precondition: () => store.getBundle().referenceReviews.some(review => review.takeId === take.id) ? "This picture has already been reviewed." : null,
  });
  return true;
}
