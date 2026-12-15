import assert from "node:assert/strict";
import { mkdir, readdir, readFile, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { LARGE_FILE_BYTES } from "../../src/artifacts/filing.js";
import { claimInboxFile, inboxFile, inboxFileFingerprint, inboxPath, inboxSize, listInbox } from "../../src/artifacts/inbox.js";
import { tempDir } from "../tmp.js";

// The world's inbox (issue 3670): what a file there must be before an action may file it.

async function world() {
  const dir = await tempDir("arke-inbox-");
  await mkdir(inboxPath(dir), { recursive: true });
  return { dir, put: (name: string, bytes: string | Uint8Array = "x") => writeFile(join(inboxPath(dir), name), bytes) };
}
const refusal = async (dir: string, name: string) => { const file = await inboxFile(dir, name); return "refused" in file ? file.refused : "taken"; };

it("is one folder inside the world, and a file in it is taken by its kind and size", async () => {
  const w = await world();
  assert.equal(inboxPath(w.dir), join(w.dir, "incoming", "inbox"));
  await w.put("front.png", "12345");
  await w.put("Line One.MP3", "123");
  assert.deepEqual(await inboxFile(w.dir, "front.png"), { name: "front.png", bytes: 5, kind: "image" });
  assert.deepEqual(await inboxFile(w.dir, "Line One.MP3"), { name: "Line One.MP3", bytes: 3, kind: "audio" }, "by its extension, whatever its case");
  assert.deepEqual((await listInbox(w.dir)).map(file => file.name), ["front.png", "Line One.MP3"]);
  assert.deepEqual(await listInbox(await tempDir("arke-no-inbox-")), [], "a world with no inbox folder holds nothing");
});

it("refuses what is not a file of its own in the folder", async () => {
  const w = await world();
  assert.match(await refusal(w.dir, "missing.png"), /is not a file in this world's inbox/);
  await mkdir(join(inboxPath(w.dir), "folder.png"));
  assert.match(await refusal(w.dir, "folder.png"), /is not a file in this world's inbox/);
  await w.put("empty.png", "");
  assert.match(await refusal(w.dir, "empty.png"), /is empty/);
  await w.put("tool.exe", "MZ");
  assert.match(await refusal(w.dir, "tool.exe"), /is not a kind of file the shelf holds/);
  await w.put("film.mp4");
  await truncate(join(inboxPath(w.dir), "film.mp4"), LARGE_FILE_BYTES + 1);
  assert.match(await refusal(w.dir, "film.mp4"), /is over 100 MB\. Import it in Arke Studio/);
  // A link's bytes are somewhere else on the computer, which is not this folder. Making a file link
  // needs a right not every Windows account has; where it cannot be made there is nothing here to refuse.
  const elsewhere = join(await tempDir("arke-elsewhere-"), "private.png");
  await writeFile(elsewhere, "not the world's");
  const linked = await symlink(elsewhere, join(inboxPath(w.dir), "linked.png")).then(() => true, () => false);
  if (linked) assert.match(await refusal(w.dir, "linked.png"), /is not a file in this world's inbox/);
  // And a name that is more than a name never reaches the disk as written, whatever passed it on.
  for (const name of ["../world.json", "..\\world.json", "sub/front.png", "C:front.png"]) assert.notEqual(await refusal(w.dir, name), "taken", name);
  assert.deepEqual((await listInbox(w.dir)).map(file => file.name), [], "and none of them is listed as waiting");
});

it("is the world's own folder on the disk, not only by name: a linked inbox reaches nothing (Codex on PR 3671)", async () => {
  // A junction needs no special right on Windows, and is how a folder is linked there; elsewhere it is a link.
  for (const link of ["incoming", "incoming/inbox"] as const) {
    const dir = await tempDir("arke-inbox-linked-");
    const outside = await tempDir("arke-outside-");
    await writeFile(join(outside, "private.png"), "somebody else's picture");
    await mkdir(join(outside, "inbox"));
    await writeFile(join(outside, "inbox", "private.png"), "somebody else's picture");
    if (link === "incoming") await symlink(outside, join(dir, "incoming"), "junction");
    else { await mkdir(join(dir, "incoming")); await symlink(join(outside, "inbox"), join(dir, "incoming", "inbox"), "junction"); }
    assert.match(await refusal(dir, "private.png"), /is not a file in this world's inbox/, link);
    assert.deepEqual(await listInbox(dir), [], `${link}: nothing is listed through the link`);
    assert.equal(await claimInboxFile(dir, "private.png"), null, `${link}: and nothing is taken through it`);
    assert.equal(await readFile(join(outside, "inbox", "private.png"), "utf8"), "somebody else's picture", "the file outside the world is where it was");
  }
});

it("takes the file that was shown out to be filed, and leaves a newcomer under its name alone (Codex on PR 3671)", async () => {
  const w = await world();
  await w.put("front.png", "the bytes on the card");
  const claimed = (await claimInboxFile(w.dir, "front.png"))!;
  assert.ok(claimed, "claimed in one step, within the folder");
  assert.equal(await readFile(claimed.path, "utf8"), "the bytes on the card");
  // A program writes the same name again while the first is being filed.
  await w.put("front.png", "a newer picture, not yet filed");
  assert.deepEqual((await listInbox(w.dir)).map(file => file.name), ["front.png"], "the one being filed is not listed; the newcomer waits");
  await claimed.done();
  assert.deepEqual(await readdir(inboxPath(w.dir)), ["front.png"]);
  assert.equal(await readFile(join(inboxPath(w.dir), "front.png"), "utf8"), "a newer picture, not yet filed", "filed bytes left; the newer file was never touched");

  // One that could not be filed after all goes back under its own name, or beside a newcomer that has taken it.
  await w.put("notes.txt", "first");
  const back = (await claimInboxFile(w.dir, "notes.txt"))!;
  await back.release();
  assert.equal(await readFile(join(inboxPath(w.dir), "notes.txt"), "utf8"), "first");
  const again = (await claimInboxFile(w.dir, "notes.txt"))!;
  await w.put("notes.txt", "second");
  await again.release();
  const names = await readdir(inboxPath(w.dir));
  assert.equal(await readFile(join(inboxPath(w.dir), "notes.txt"), "utf8"), "second");
  assert.ok(names.some(name => /^not filed [0-9a-f]{6} notes\.txt$/.test(name)), `kept beside it, by a name that says what it is: ${names.join(", ")}`);
  assert.equal(await claimInboxFile(w.dir, "gone.png"), null);
});

it("puts back a file a stopped Studio left claimed, and never over a newer one (Codex on PR 3671)", async () => {
  const w = await world();
  // What a run that exited between the rename and the filing leaves: the only copy, under a name nothing lists or can ask for.
  await w.put(".filing-0123456789ab-front.png", "the only copy");
  await w.put(".filing-ba9876543210-notes.txt", "an older draft");
  await w.put("notes.txt", "a newer draft, put there since");
  await w.put(".filing-not-a-claim.txt", "somebody's own dot file");
  assert.deepEqual((await listInbox(w.dir)).map(file => file.name).filter(name => !name.startsWith("not filed")), ["front.png", "notes.txt"], "the next look finds it again, by its own name");
  assert.equal(await readFile(join(inboxPath(w.dir), "front.png"), "utf8"), "the only copy");
  assert.equal(await readFile(join(inboxPath(w.dir), "notes.txt"), "utf8"), "a newer draft, put there since", "the newcomer is not overwritten");
  const names = await readdir(inboxPath(w.dir));
  const kept = names.find(name => /^not filed [0-9a-f]{6} notes\.txt$/.test(name));
  assert.ok(kept, `the older one is kept beside it: ${names.join(", ")}`);
  assert.equal(await readFile(join(inboxPath(w.dir), kept), "utf8"), "an older draft");
  assert.ok(names.includes(".filing-not-a-claim.txt"), "a name that is not a claim is nobody's to move");

  // A claim this run holds is not an abandoned one: a look in the middle of filing leaves it where it is.
  const held = (await claimInboxFile(w.dir, "front.png"))!;
  await listInbox(w.dir);
  assert.equal(await readFile(held.path, "utf8"), "the only copy", "still held while it is being filed");
  await held.done();

  // And asking for one by name puts it back first, so the retry after a restart files it.
  await w.put(".filing-00aa11bb22cc-late.png", "left behind");
  const retry = (await claimInboxFile(w.dir, "late.png"))!;
  assert.equal(await readFile(retry.path, "utf8"), "left behind");
  await retry.done();
});

it("knows a file by its content, which its size does not say (Codex on PR 3671)", async () => {
  const w = await world();
  await w.put("front.png", "one picture.");
  const first = await inboxFileFingerprint(w.dir, "front.png");
  await w.put("front.png", "another one.");
  const second = await inboxFileFingerprint(w.dir, "front.png");
  assert.match(first ?? "", /^[0-9a-f]{64}$/);
  assert.notEqual(first, second, "the same length, and not the same file");
  assert.equal(await inboxFileFingerprint(w.dir, "missing.png"), null);
});

it("says a size plainly enough to tell a changed file", () => {
  assert.deepEqual([inboxSize(512), inboxSize(2_048), inboxSize(1_288_490)], ["512 B", "2.0 KB", "1.23 MB"]);
});
