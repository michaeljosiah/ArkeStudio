import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExtensionCatalogue, ExtensionReply } from "@arke-studio/contracts";
import { ExtensionLibrary } from "../src/screens/settings-extensions.js";

const catalogue: ExtensionCatalogue = {
  revision: "library", status: "ready",
  packages: [
    { id: "example.fantasy", name: "Fantasy toolkit", enabled: false, version: "2.0.0", previousVersion: "1.0.0",
      revision: "current", skills: [{ id: "example.fantasy/magic", title: "Magic <rules>" }] },
    { id: "sample.broken", problem: "unreadable" },
  ],
};
const manage = async (): Promise<ExtensionReply> => ({ status: "cancelled" });

it("shows the same catalogue on a paired browser without desktop management", () => {
  const remote = renderToStaticMarkup(<ExtensionLibrary catalogue={catalogue} />);
  assert.match(remote, /Fantasy toolkit/);
  assert.match(remote, /Magic &lt;rules&gt;/);
  assert.match(remote, /Disabled/);
  assert.match(remote, /Unreadable pack/);
  assert.doesNotMatch(remote, /<button/);
  const owner = renderToStaticMarkup(<ExtensionLibrary catalogue={catalogue} manage={manage} />);
  for (const label of ["Install from file", "Enable", "Roll back to 1.0.0", "Remove", "Open data folder"]) {
    assert.ok(owner.includes(label), label);
  }
});

it("offers recovery and skips installation in safe mode", () => {
  const safe = renderToStaticMarkup(<ExtensionLibrary catalogue={{ ...catalogue, status: "safe-mode", packages: [] }} manage={manage} />);
  assert.match(safe, /Safe mode/);
  assert.match(safe, /Open data folder/);
  assert.doesNotMatch(safe, /Install from file/);
});
