import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { prepareOutline, readingCopy } from "../../src/extensions/format-documents.js";
import { writeTransfer } from "../../src/extensions/transfer.js";
import { MarkdownFile, sha256 } from "../../src/world/text-files.js";
import { WorldStateStaleError, WorldStore } from "../../src/world/store.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const productionId = "the-ledger-of-nights";
const draft = { title: "Été & 海 <script>", body: "🌊 </pre><img src=x> & mañana" };
const now = () => "2026-12-18T00:00:00Z";
const source = "writer.files/outline@1.0.0";

async function setup() {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const path = join(await tempDir("drafts-"), "outline.json");
  await writeFile(path, JSON.stringify({ chapters: [draft] }));
  const story = () => store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const file = (name: string) => join(store.dir, "productions", productionId, "chapters", name + ".md");
  const signal = store.closingSignal;
  const preview = () => prepareOutline(store, productionId, path, source, signal);
  return { store, path, story, file, signal, preview };
}

it("previews Unicode drafts and exports only selected Markdown as inert text", async () => {
  const { store, path, story, file, signal, preview } = await setup();
  const originals = story().chapters.map(c => ({ file: c.file, hash: c.hash }));
  const plan = await preview();
  assert.equal(story().chapters.length, originals.length);
  assert.equal(plan.chapters[0]!.body, draft.body);
  const { created } = await plan.commit(now, () => true);
  const chapter = story().chapters.find(c => c.id === created[0])!;
  const markdown = MarkdownFile.parse(await readFile(file(chapter.file), "utf8"));
  assert.equal(markdown.data["source"], "outline.json · " + source + " · " + sha256(await readFile(path)));
  assert.equal(markdown.data["status"], "draft");
  assert.equal(markdown.body.trim(), draft.body);
  const selection = { id: chapter.id, hash: chapter.hash! };
  const copy = readingCopy(store, productionId, [selection], signal);
  const result = await writeTransfer(store, { signal, format: "html", limit: 10000, productionId,
    current: copy.current }, copy.render());
  const text = await readFile(join(store.dir, result.output), "utf8");
  assert.match(text, /Été &amp; 海 &lt;script&gt;/);
  assert.match(text, /🌊 &lt;\/pre&gt;&lt;img src=x&gt; &amp; mañana/);
  assert.doesNotMatch(text, /<script|<img/);
  assert.equal(text.match(/<h1>/g)?.length, 1);
  for (const old of [...originals, chapter]) assert.equal(sha256(await readFile(file(old.file))), old.hash);
  assert.throws(() => readingCopy(store, productionId, [selection, selection], signal));
  await writeFile(file(chapter.file), markdown.raw + "changed");
  await assert.rejects(copy.current(), /changed/);
});

it("refuses invalid input and changes to the reviewed outline or world before import", async () => {
  const { path, story, file, preview } = await setup();
  const count = story().chapters.length;
  const plan = await preview();
  await assert.rejects(plan.commit(now, () => false), WorldStateStaleError);
  const existing = file(story().chapters[0]!.file);
  await writeFile(existing, await readFile(existing, "utf8") + "\nNewer text\n");
  await assert.rejects(plan.commit(now, () => true), WorldStateStaleError);
  await writeFile(path, JSON.stringify({ chapters: [{ ...draft, path: "../world.json" }] }));
  await assert.rejects(plan.commit(now, () => true), /changed/);
  await assert.rejects(preview());
  await writeFile(path, " ".repeat(256 * 1024 + 1));
  await assert.rejects(preview(), /smaller/);
  assert.equal(story().chapters.length, count);
});
