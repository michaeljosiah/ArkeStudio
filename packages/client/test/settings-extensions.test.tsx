import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { readExtensionManifest } from "@arke-studio/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { ExtensionCatalogue, ExtensionReply } from "@arke-studio/contracts";
import { DependencyReport, ExtensionLibrary } from "../src/screens/settings-extensions.js";

it("gives a recovery path and renders fallback text without executing markup", () => {
  const html = renderToStaticMarkup(<DependencyReport records={[{
    id: "record", contribution: "example.fantasy/deity", packageVersion: "1.0.0",
    status: "missing", dataVersion: 1, fallback: { title: "River Keeper", text: "<img src=outside>" },
  }]} />);
  assert.match(html, /River Keeper · missing/);
  assert.match(html, /Install the matching pack/);
  assert.match(html, /&lt;img src=outside&gt;/);
});

const catalogue: ExtensionCatalogue = {
  revision: "library", status: "ready",
  packages: [
    { id: "example.fantasy", name: "Fantasy toolkit", enabled: false, version: "2.0.0", previousVersion: "1.0.0",
      revision: "current", skills: [{ id: "example.fantasy/magic", title: "Magic <rules>" }] },
    { id: "sample.broken", problem: "unreadable" },
  ],
};
const manage = async (): Promise<ExtensionReply> => ({ status: "cancelled" });

it("blocks duplicate requests while waiting and keeps IPC failures private", async () => {
  const { window } = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.querySelector("main")!);
  let disconnect!: (error: Error) => void;
  const pending = new Promise<ExtensionReply>((_resolve, reject) => { disconnect = reject; });
  let calls = 0;
  const longName = "Name".repeat(25);
  const entry = catalogue.packages[0]!;
  assert("name" in entry);
  try {
    await act(async () => root.render(<ExtensionLibrary catalogue={{ ...catalogue, packages: [{ ...entry, name: longName }] }}
      manage={async () => { calls++; return pending; }} />));
    assert.equal(document.querySelector("h2")?.textContent, longName);
    const install = document.querySelector("button")!;
    await act(async () => install.click());
    assert.match(document.querySelector('[role="status"]')!.textContent!, /Waiting/);
    assert(install.disabled);
    await act(async () => install.click());
    assert.equal(calls, 1);
    await act(async () => disconnect(new Error("private-profile-name")));
    assert.match(document.querySelector('[role="alert"]')!.textContent!, /unavailable/);
    assert(!document.body.textContent?.includes("private-profile-name"));
    assert(!install.disabled);
  } finally {
    await act(async () => root.unmount());
    for (const name of ["window", "document", "HTMLElement", "IS_REACT_ACT_ENVIRONMENT"]) Reflect.deleteProperty(globalThis, name);
  }
});

it("shows the same catalogue on a paired browser without desktop management", () => {
  const remote = renderToStaticMarkup(<ExtensionLibrary catalogue={catalogue} />);
  assert.match(remote, /Fantasy toolkit/);
  assert.match(remote, /docs\/extensions\/README.md/);
  assert.match(remote, /Magic &lt;rules&gt;/);
  assert.match(remote, /Disabled/);
  assert.match(remote, /Unreadable pack/);
  assert.doesNotMatch(remote, /<button/);
  const owner = renderToStaticMarkup(<ExtensionLibrary catalogue={catalogue} manage={manage} />);
  for (const label of ["Install from file", "Enable", "Roll back to 1.0.0", "Remove", "Open data folder"]) {
    assert.ok(owner.includes(label), label);
  }
});

it("identifies single-purpose packs without a world, even before enabling them", () => {
  for (const [folder, summary, contribution] of [
    ["mythology", "Custom sheets", "Deity"],
    ["listening", "Chapter workflows", "Make a listening copy"],
    ["writing", "Writing runtime", "Local proofreader"],
    ["image-service", "Image services", "Paper sunrise"],
  ] as const) {
    const { id, name, version, contributes } = readExtensionManifest(
      readFileSync(new URL("../../../docs/extensions/" + folder + "/extension.json", import.meta.url)));
    const { sheets, workflows, writing, skills, providers } = contributes;
    const services = providers?.map(item => ({
      name: item.displayName, origin: item.origin, model: item.id, ready: false, configured: false,
    }));
    const pack = { id, name, version, enabled: false, revision: "sample", skills, sheets, workflows, writing, services };
    const html = renderToStaticMarkup(<ExtensionLibrary catalogue={{ ...catalogue, packages: [pack] }} />);
    assert.ok(html.includes("<summary>" + summary + "</summary>"), folder);
    assert.ok(html.includes(contribution), folder);
    assert.doesNotMatch(html, /<button/);
  }
});

it("offers recovery and skips installation in safe mode", () => {
  const safe = renderToStaticMarkup(<ExtensionLibrary catalogue={{ ...catalogue, status: "safe-mode", packages: [] }} manage={manage} />);
  assert.match(safe, /Safe mode/);
  assert.match(safe, /Open data folder/);
  assert.doesNotMatch(safe, /Install from file/);
});
