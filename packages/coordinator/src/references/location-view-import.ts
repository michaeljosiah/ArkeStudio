import { pickableArtifacts, type Take } from "@arke-studio/contracts";
import { artifactShortHash } from "../artifacts/short-hash.js";
import { imageFormatOf } from "../queue/verify.js";
import { readContainedMediaBytes } from "../world/reference-files.js";
import { WorldStateStaleError, type WorldStore } from "../world/store.js";
import { recordUploadedLocationViewTake } from "./takes.js";

export type LocationViewImport = { status: "landed"; take: Take } | { status: "refused"; reason: string };

/**
 * A picture already filed in the world, landed as a candidate view (issue 3372).
 *
 * Upload's take, from bytes the world already holds rather than a file the computer's own dialog
 * hands over. Nobody has to be at the computer, which is the point: a picture dropped into a
 * conversation from a phone is filed as an artifact, and until this it had no way into a
 * location's views.
 *
 * The artifact is named by id and read from where its record says, inside the world, and the
 * bytes must still be the ones it filed — the check every other reader of an artifact's file
 * makes. A file changed on disk since is refused rather than landed as a picture nobody chose,
 * and the format is read from those bytes, as an upload's is, never taken from the file's name.
 *
 * Lands unreviewed, where an upload lands. Naming is the acceptance and stays with
 * `accept-location-view`, so the duplicate-name question is asked where the name is typed.
 */
export async function importLocationViewFromArtifact(
  store: WorldStore,
  input: { sheetId: string; artifactId: string },
  stillCurrent: () => boolean,
): Promise<LocationViewImport> {
  const refused = (reason: string): LocationViewImport => ({ status: "refused", reason });
  // Asked again inside the write's gate: a place deleted while its picture was being read has no
  // Reference page left to name the candidate on.
  const placeGone = (): string | null => {
    if (!stillCurrent()) return "The world changed. Open this location and try again.";
    const sheet = store.getBundle().sheets.find((candidate) => candidate.id === input.sheetId);
    if (!sheet) return "That location is no longer available.";
    return sheet.type === "location" ? null : "That sheet is not a location.";
  };
  const gone = placeGone();
  if (gone) return refused(gone);
  // Only what a picker would offer: a retired or superseded artifact is not one to choose.
  const artifact = pickableArtifacts(store.getBundle().artifacts).find((candidate) => candidate.id === input.artifactId);
  if (!artifact) return refused("That picture is no longer in this world.");
  if (artifact.kind !== "image" && artifact.kind !== "board") return refused("That file is not a picture.");
  let data: Uint8Array;
  try {
    // Contained, unlinked and at most an upload's 50 MB, read once: the bytes checked below are
    // the bytes written, with no second read for the file to change in between.
    data = await readContainedMediaBytes(store.dir, `artifacts/${artifact.file}`, store.closingSignal);
  } catch {
    return refused("That picture could not be read from the world.");
  }
  if (artifactShortHash(data) !== artifact.hash) return refused("That picture has changed since it was filed.");
  const format = imageFormatOf(data);
  if (!format) return refused("That picture is not a PNG, JPEG or WebP image.");
  const media = `location-view-upload-${Date.now().toString(36)}${format.extension}`;
  try {
    const take = await recordUploadedLocationViewTake(store, input.sheetId, media, data, {
      precondition: placeGone,
      // Which artifact it was, while that is still known: the take is the record a view points at.
      source: { params: { artifactId: artifact.id, copiedFrom: `artifacts/${artifact.file}` } },
    });
    return { status: "landed", take };
  } catch (error) {
    return refused(error instanceof WorldStateStaleError
      ? error.detail
      : "The view was not added because its permanent copy could not be made. Try again.");
  }
}
