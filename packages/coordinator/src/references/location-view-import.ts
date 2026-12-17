import type { Take } from "@arke-studio/contracts";
import { WorldStateStaleError, type WorldStore } from "../world/store.js";
import { filedPictureSource, readFiledPicture } from "./filed-picture.js";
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
  // The read every reference made from the shelf shares (filed-picture.ts): pickable, contained, and still the bytes it filed.
  const picture = await readFiledPicture(store, input.artifactId);
  if ("error" in picture) return refused(picture.error);
  const media = `location-view-upload-${Date.now().toString(36)}${picture.extension}`;
  try {
    const take = await recordUploadedLocationViewTake(store, input.sheetId, media, picture.data, {
      precondition: placeGone,
      source: filedPictureSource(picture.artifact),
    });
    return { status: "landed", take };
  } catch (error) {
    return refused(error instanceof WorldStateStaleError
      ? error.detail
      : "The view was not added because its permanent copy could not be made. Try again.");
  }
}
