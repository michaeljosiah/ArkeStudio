import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { WORLD_INBOX_DIR, type ArtifactKind } from "@arke-studio/contracts";
import { toExtendedLength } from "../world/paths.js";
import { LARGE_FILE_BYTES, kindForFile } from "./filing.js";

/**
 * The world's inbox (issue 3670): `incoming/inbox` inside the world's own folder, where the person
 * or a program of theirs puts files for the Studio to file as artifacts.
 *
 * It answers one thing: every way a file came into a world went through the computer's own file
 * dialog, and a dialog can be answered only by somebody sitting at it. A paired agent on the same
 * PC, staging a cast's pictures for a person who had left their desk, had no way to hand over
 * thirty-eight files it could itself read.
 *
 * The inbox does not widen what a model can reach. An action names a file here by its own name
 * and nothing else (SPEC-041 R-108: never a path), so it can file what somebody put in this one
 * folder and no more of the computer than that. Whoever can put a file here could have copied it
 * anywhere; a client with no hands on the disk can put nothing here at all.
 *
 * A file is taken only as itself: directly in the folder, a regular file and never a link to
 * something elsewhere, of a kind the shelf holds, and under the size that asks for consent,
 * since a card approved by a grant shows its size to nobody. Filing copies it onto the shelf as
 * any import does and then takes it out of the inbox, so the folder holds only what still waits.
 */

export interface InboxFile { name: string; bytes: number; kind: ArtifactKind }
export interface InboxRefusal { name: string; refused: string }

/** Files listed at once. An inbox is a handful of things in passing, and a reply has to end. */
const INBOX_LISTED = 200;

export const inboxPath = (worldDir: string): string => join(worldDir, ...WORLD_INBOX_DIR.split("/"));

/** One named file as it stands in the inbox, or why it cannot be filed. */
export async function inboxFile(worldDir: string, name: string): Promise<InboxFile | InboxRefusal> {
  const refused = (why: string): InboxRefusal => ({ name, refused: why });
  const kind = kindForFile(name);
  if (kind === "other") return refused(`${name} is not a kind of file the shelf holds.`);
  const info = await lstat(toExtendedLength(join(inboxPath(worldDir), name))).catch(() => null);
  if (!info) return refused(`${name} is not in this world's inbox.`);
  // A folder, or a link: a link's bytes are somewhere else on the computer, which is not this folder.
  if (!info.isFile()) return refused(`${name} is not a file in this world's inbox.`);
  if (info.size === 0) return refused(`${name} is empty.`);
  if (info.size > LARGE_FILE_BYTES) return refused(`${name} is over 100 MB. Import it in Arke Studio, where its size is shown before it is copied.`);
  return { name, bytes: info.size, kind };
}

/** What the inbox holds that could be filed, by name. A missing folder holds nothing. */
export async function listInbox(worldDir: string): Promise<InboxFile[]> {
  const names = await readdir(toExtendedLength(inboxPath(worldDir)), { withFileTypes: true }).catch(() => []);
  const files: InboxFile[] = [];
  for (const entry of names.filter(one => one.isFile() && !one.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name)).slice(0, INBOX_LISTED)) {
    const file = await inboxFile(worldDir, entry.name);
    if (!("refused" in file)) files.push(file);
  }
  return files;
}

/** Filed, so it waits no longer. Best effort: a file that cannot be removed is filed all the same, and filing it again changes nothing. */
export async function takeFromInbox(worldDir: string, name: string): Promise<void> {
  await rm(toExtendedLength(join(inboxPath(worldDir), name)), { force: true }).catch(() => {});
}

/** A size as a card says it: enough to tell one file from another, and to notice one that changed. */
export function inboxSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
