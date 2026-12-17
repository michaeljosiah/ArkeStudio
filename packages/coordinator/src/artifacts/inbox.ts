import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { WORLD_INBOX_DIR, type ArtifactKind } from "@arke-studio/contracts";
import { containedWorldFilePath } from "../world/contained-file.js";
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
 * "This one folder" is held on the disk, not only in the name (Codex on PR 3671). A name with no
 * separator in it is not enough when `incoming` or `incoming/inbox` is itself a link or a junction
 * to somewhere else: the name then resolves outside the world, and filing would read, and then
 * remove, a file that was never the world's. So every look goes through the walk authoritative
 * world files use (`containedWorldFilePath`): each folder on the way is a real folder, nothing on
 * it is a link, and where it ends is still under the world's own real path.
 *
 * A file is taken only as itself: directly in the folder, a regular file, of a kind the shelf
 * holds, and under the size that asks for consent, since a card approved by a grant shows its
 * size to nobody.
 */

export interface InboxFile { name: string; bytes: number; kind: ArtifactKind }
export interface InboxRefusal { name: string; refused: string }

/** Files listed at once. An inbox is a handful of things in passing, and a reply has to end. */
const INBOX_LISTED = 200;
/** A file being filed, under a name no action can ask for (names with a leading dot are refused) and no listing shows. */
const CLAIMED = ".filing-";
const CLAIMED_NAME = /^\.filing-[0-9a-f]{12}-(.+)$/;
/**
 * The claims this run of the Studio holds now, by the name each was given. One on the disk that
 * is not here was left by a run that stopped mid-filing. By name and not by path: the twelve
 * random characters tell claims apart, and no difference in how a path is spelt can then make a
 * live claim look abandoned.
 */
const claims = new Set<string>();

export const inboxPath = (worldDir: string): string => join(worldDir, ...WORLD_INBOX_DIR.split("/"));

/** The file a name stands for, held to the world's own folder all the way down, or null when it is not such a file. */
async function contained(worldDir: string, name: string): Promise<string | null> {
  try { return await containedWorldFilePath(worldDir, `${WORLD_INBOX_DIR}/${name}`, false, "inbox"); }
  catch { return null; }
}

/** One named file as it stands in the inbox, or why it cannot be filed. */
export async function inboxFile(worldDir: string, name: string): Promise<InboxFile | InboxRefusal> {
  const refused = (why: string): InboxRefusal => ({ name, refused: why });
  const kind = kindForFile(name);
  if (kind === "other") return refused(`${name} is not a kind of file the shelf holds.`);
  // Missing, a folder, a link, or reached through a folder that is one: none of them is a file of this inbox's own.
  const file = await contained(worldDir, name);
  if (!file) return refused(`${name} is not a file in this world's inbox.`);
  const info = await lstat(toExtendedLength(file)).catch(() => null);
  if (!info?.isFile()) return refused(`${name} is not a file in this world's inbox.`);
  if (info.size === 0) return refused(`${name} is empty.`);
  if (info.size > LARGE_FILE_BYTES) return refused(`${name} is over 100 MB. Import it in Arke Studio, where its size is shown before it is copied.`);
  return { name, bytes: info.size, kind };
}

/**
 * A file's content, as a card remembers it between its making and its deciding (Codex on PR 3671).
 * The size a card prints is rounded and says nothing of what the bytes are: a file replaced by
 * another of the same length would pass for the one that was shown. Read as a stream, since a
 * recording may be a hundred megabytes.
 */
export async function inboxFingerprint(path: string): Promise<string | null> {
  return new Promise(resolve => {
    const hash = createHash("sha256");
    createReadStream(toExtendedLength(path)).on("data", chunk => hash.update(chunk)).on("end", () => resolve(hash.digest("hex"))).on("error", () => resolve(null));
  });
}

/** The fingerprint of a named inbox file as it stands, or null when it is not a file of the inbox's own. */
export async function inboxFileFingerprint(worldDir: string, name: string): Promise<string | null> {
  const file = await contained(worldDir, name);
  return file ? inboxFingerprint(file) : null;
}

/**
 * Put back what a run that stopped mid-filing left claimed (Codex on PR 3671). The claim is a
 * rename, so a Studio that exits between it and the filing leaves the only copy under a name no
 * listing shows and no action can ask for. Any claim on the disk that this run does not hold is
 * one of those: it goes back under its own name, or beside a newcomer that has taken it. One
 * that had in fact reached the shelf is filed again to no effect, since the shelf knows its bytes.
 */
async function recoverClaims(worldDir: string): Promise<void> {
  const names = await readdir(toExtendedLength(inboxPath(worldDir))).catch(() => []);
  for (const left of names) {
    const own = CLAIMED_NAME.exec(left)?.[1];
    if (!own) continue;
    if (claims.has(left)) continue;
    const claimed = await contained(worldDir, left);
    if (claimed) await putBack(claimed, join(dirname(claimed), own), own);
  }
}

/** Back under its own name, unless something newer has taken it: then under a name that says what it is. */
async function putBack(claimed: string, source: string, name: string): Promise<void> {
  const free = !(await lstat(toExtendedLength(source)).then(() => true, () => false));
  const back = free ? source : join(dirname(source), `not filed ${randomBytes(3).toString("hex")} ${name}`);
  await rename(toExtendedLength(claimed), toExtendedLength(back)).catch(() => {});
}

/** What the inbox holds that could be filed, by name. A missing folder, or one that is not the world's own, holds nothing. */
export async function listInbox(worldDir: string): Promise<InboxFile[]> {
  await recoverClaims(worldDir);
  const names = await readdir(toExtendedLength(inboxPath(worldDir)), { withFileTypes: true }).catch(() => []);
  const files: InboxFile[] = [];
  for (const entry of names.filter(one => !one.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name)).slice(0, INBOX_LISTED)) {
    const file = await inboxFile(worldDir, entry.name);
    if (!("refused" in file)) files.push(file);
  }
  return files;
}

/**
 * Take a file out of the inbox to file it, so that what is filed and what leaves are one and the
 * same bytes (Codex on PR 3671). Filing reads the file and may measure it for some seconds; a
 * producing program that writes the same name again in that time would otherwise have its newer
 * file removed, unfiled, by the tidying afterwards. Renamed first, within the folder and so in
 * one step, the file that was shown is the one that is filed, and a newcomer under the old name
 * is left alone to wait its turn.
 *
 * Null when the file is no longer one of the inbox's own. `release` puts back a file that could
 * not be filed after all; `done` removes one that was.
 */
export async function claimInboxFile(worldDir: string, name: string): Promise<{ path: string; done(): Promise<void>; release(): Promise<void> } | null> {
  // First, so that a file a stopped run left claimed can be asked for again by its own name.
  await recoverClaims(worldDir);
  const source = await contained(worldDir, name);
  if (!source) return null;
  const held = `${CLAIMED}${randomBytes(6).toString("hex")}-${name}`;
  const claimed = join(dirname(source), held);
  claims.add(held);
  try { await rename(toExtendedLength(source), toExtendedLength(claimed)); } catch { claims.delete(held); return null; }
  return {
    path: claimed,
    // On the shelf now, so it waits no longer. Best effort: one left behind is put back at the next look, and filed again to no effect.
    done: async () => { await rm(toExtendedLength(claimed), { force: true }).catch(() => {}); claims.delete(held); },
    release: async () => { await putBack(claimed, source, name); claims.delete(held); },
  };
}

/** A size as a card says it: enough to tell one file from another, and to notice one that changed. */
export function inboxSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
