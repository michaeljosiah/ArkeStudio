import assert from "node:assert/strict";
import { it } from "node:test";
import { passageOffset, reportItems } from "../src/screens/selection-reports.js";
import { setShortcut, shortcutEnabled } from "../src/lib/report-shortcut.js";

it("requires a unique saved selection in rich text or exact source offsets", () => {
  assert.equal(passageOffset("Río Río", "Río"), null);
  assert.equal(passageOffset("Río Río", "Río", 4), 4);
  assert.equal(passageOffset("Río Río", "Río", 3), null);
  assert.equal(passageOffset("First. Río Río", "Río Río"), 7);
  assert.equal(passageOffset("a", "b"), null);
  assert.equal(passageOffset("a", ""), null);
});

it("retains qualified identities on title collisions and hides disabled or unavailable reports", () => {
  const pack = { id: "example.one", name: "Test", version: "1.0.0", enabled: true,
    revision: "1", skills: [], reports: [{ id: "test", title: "Test" }] };
  const catalogue = { status: "ready" as const, revision: "1",
    packages: [pack, { ...pack, id: "example.two" }, { ...pack, enabled: false, id: "example.three" }] };
  assert.deepEqual(reportItems(catalogue).map(item => item.key), ["example.one/test", "example.two/test"]);
  assert.deepEqual(reportItems(catalogue, "production"), []);
  assert.deepEqual(reportItems({ ...catalogue, status: "safe-mode" }), []);
  assert.deepEqual(reportItems(), []);
});

it("saves only the keyboard preference and declines the shortcut without storage", t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
  } });
  assert.equal(shortcutEnabled(), true);
  setShortcut(false);
  assert.equal(shortcutEnabled(), false);
  assert.deepEqual([...values.values()], ["off"]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("blocked"); } });
  assert.equal(shortcutEnabled(), false);
  assert.equal(setShortcut(true), false);
});
