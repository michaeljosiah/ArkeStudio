import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import "../scripts/reference.mjs";

const docs = new URL("../../../docs/extensions/", import.meta.url);

test("extension guides link to existing files", async () => {
  const guides = (await readdir(docs)).filter(name => name.endsWith(".md"));
  for (const name of [...guides, "../development/extensions.md", "../../packages/extension-sdk/README.md"]) {
    const file = new URL(name, docs);
    const text = await readFile(file, "utf8");
    for (const [, href] of text.matchAll(/\]\(([^)# ]+)/g)) {
      if (href.startsWith("https://")) continue;
      const target = new URL(href, file);
      assert.equal(target.protocol, "file:");
      await access(target);
    }
  }
});
