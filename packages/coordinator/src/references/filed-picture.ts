import { pickableArtifacts, type ArtifactSidecar } from "@arke-studio/contracts";
import { artifactShortHash } from "../artifacts/short-hash.js";
import { imageFormatOf } from "../queue/verify.js";
import { readContainedMediaBytes } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";

export type FiledPictureArtifact = ArtifactSidecar;
export type FiledPicture = { artifact: FiledPictureArtifact; data: Uint8Array; extension: string } | { error: string };

/**
 * A picture the world already holds, read from the shelf as bytes a reference can be made from
 * (issue 3372 for a location's view; issue 3670 for a character's main photo and sheet).
 *
 * It stands where the computer's own file dialog stands for an upload, so that nobody has to be
 * at the computer: a picture a paired phone dropped into a conversation, or one an agent put in
 * the world's inbox, is filed as an artifact, and this is its way into a sheet's references.
 *
 * The artifact is named by id and read from where its record says, inside the world, and the
 * bytes must still be the ones it filed, the check every other reader of an artifact's file
 * makes. A file changed on disk since is refused rather than landed as a picture nobody chose,
 * and the format is read from those bytes, as an upload's is, never taken from the file's name.
 */
export async function readFiledPicture(store: WorldStore, artifactId: string): Promise<FiledPicture> {
  // Only what a picker would offer: a retired or superseded artifact is not one to choose.
  const artifact = pickableArtifacts(store.getBundle().artifacts).find((candidate) => candidate.id === artifactId);
  if (!artifact) return { error: "That picture is no longer in this world." };
  if (artifact.kind !== "image" && artifact.kind !== "board") return { error: "That file is not a picture." };
  let data: Uint8Array;
  try {
    // Contained, unlinked and at most an upload's 50 MB, read once: the bytes checked below are
    // the bytes written, with no second read for the file to change in between.
    data = await readContainedMediaBytes(store.dir, `artifacts/${artifact.file}`, store.closingSignal);
  } catch {
    return { error: "That picture could not be read from the world." };
  }
  if (artifactShortHash(data) !== artifact.hash) return { error: "That picture has changed since it was filed." };
  const format = imageFormatOf(data);
  if (!format) return { error: "That picture is not a PNG, JPEG or WebP image." };
  return { artifact, data, extension: format.extension };
}

/** Which artifact a take was made from, while that is still known: the take is the record a reference points at. */
export const filedPictureSource = (artifact: ArtifactSidecar) => ({ params: { artifactId: artifact.id, copiedFrom: `artifacts/${artifact.file}` } });
