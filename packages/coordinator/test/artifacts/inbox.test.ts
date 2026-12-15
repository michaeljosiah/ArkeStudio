import assert from "node:assert/strict";
import { mkdir, readdir, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { LARGE_FILE_BYTES } from "../../src/artifacts/filing.js";
import { inboxFile, inboxPath, inboxSize, listInbox, takeFromInbox } from "../../src/artifacts/inbox.js";
import { tempDir } from "../tmp.js";

// The world's inbox (issue 3670): what a file there must be before an action may file it.

async function world() {
  const dir = await tempDir("arke-inbox-");
  await mkdir(inboxPath(dir), { recursive: true });
  return { dir, put: (name: string, bytes: string | Uint8Array = "x") => writeFile(join(inboxPath(dir), name), bytes) };
}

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
  const refused = async (name: string) => { const file = await inboxFile(w.dir, name); return "refused" in file ? file.refused : "taken"; };
  assert.match(await refused("missing.png"), /is not in this world's inbox/);
  await mkdir(join(inboxPath(w.dir), "folder.png"));
  assert.match(await refused("folder.png"), /is not a file in this world's inbox/);
  await w.put("empty.png", "");
  assert.match(await refused("empty.png"), /is empty/);
  await w.put("tool.exe", "MZ");
  assert.match(await refused("tool.exe"), /is not a kind of file the shelf holds/);
  await w.put("film.mp4");
  await truncate(join(inboxPath(w.dir), "film.mp4"), LARGE_FILE_BYTES + 1);
  assert.match(await refused("film.mp4"), /is over 100 MB\. Import it in Arke Studio/);
  // A link's bytes are somewhere else on the computer, which is not this folder. Making one needs a
  // right not every Windows account has; where it cannot be made there is nothing here to refuse.
  const elsewhere = join(await tempDir("arke-elsewhere-"), "private.png");
  await writeFile(elsewhere, "not the world's");
  const linked = await symlink(elsewhere, join(inboxPath(w.dir), "linked.png")).then(() => true, () => false);
  if (linked) assert.match(await refused("linked.png"), /is not a file in this world's inbox/);
  assert.deepEqual((await listInbox(w.dir)).map(file => file.name), [], "and none of them is listed as waiting");
});

it("takes a filed file out, and says a size plainly enough to tell a changed file", async () => {
  const w = await world();
  await w.put("front.png");
  await w.put("back.png");
  await takeFromInbox(w.dir, "front.png");
  await takeFromInbox(w.dir, "never-there.png");
  assert.deepEqual(await readdir(inboxPath(w.dir)), ["back.png"]);
  assert.deepEqual([inboxSize(512), inboxSize(2_048), inboxSize(1_288_490)], ["512 B", "2.0 KB", "1.23 MB"]);
});
