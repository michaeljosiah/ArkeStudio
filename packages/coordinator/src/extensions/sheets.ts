import { randomUUID } from "node:crypto";
import { z } from "zod";
import { SheetEditSchema, SheetEntrySchema, type ExtensionSheet, type SheetEntry,
  type SheetLibrary } from "@arke-studio/contracts";
import type { ProposalManager, StageInput } from "../gate/proposals.js";
import type { ReviewTarget } from "../gate/review.js";
import type { WorldStore } from "../world/store.js";
import { EXTENSION_DATA_FILE, planExtensionRecord, readExtensionData } from "../world/extension-data.js";
import type { ExtensionRegistry } from "./registry.js";

const Draft = SheetEditSchema.extend({ id: z.string().uuid(), creating: z.boolean() });
const Saved = z.object({ entry: SheetEntrySchema, history: z.array(SheetEntrySchema) });
const unavailable = "Install and enable the matching sheet pack, then refresh the library.";

function types(registry: ExtensionRegistry): SheetLibrary["types"] {
  const snapshot = registry.snapshot();
  return snapshot.status !== "ready" ? [] : snapshot.packages.flatMap(row =>
    "problem" in row || !row.enabled ? [] : (row.sheets ?? []).map(schema =>
      ({ type: row.id + "/" + schema.id, revision: row.revision, schema })));
}

// Rebuild the small search projection from portable records on every read, even without the pack.
export async function sheetLibrary(dir: string, registry: ExtensionRegistry): Promise<SheetLibrary> {
  const { document, hash } = await readExtensionData(dir);
  const available = types(registry);
  const records: SheetLibrary["records"] = [];
  for (const row of document.records) {
    if (row.payload["kind"] !== "sheet") continue;
    const saved = Saved.safeParse(row.payload);
    const readable = saved.success && available.some(item => item.type === row.contribution) &&
      registry.dependencyStatus(row) === "available";
    records.push({ id: row.id, type: row.contribution, version: row.packageVersion,
      title: row.fallback.title, text: row.fallback.text, ...(readable && saved.success ? saved.data : {}) });
  }
  return { status: "sheet-library", base: hash, types: available, records };
}

// Only return matching, readable excerpts. A lookup cannot confer a native sheet edit receipt.
export async function searchCustomSheets(dir: string, registry: ExtensionRegistry, query: string) {
  const key = query.trim().toLowerCase();
  if (!key) return;
  const library = await sheetLibrary(dir, registry);
  const matches = (text: string) => text.toLowerCase().includes(key);
  const records = library.records.filter(row => matches([row.type, row.title, row.text].join(" ")))
    .slice(0, 5).map(({ id, type, title, text }) => {
      const start = Math.max(0, text.toLowerCase().indexOf(key) - 100);
      return { id, type, title, excerpt: text.slice(start, start + 500) };
    });
  const schemas = library.types.filter(({ type, schema }) => matches(type) || matches(schema.label))
    .slice(0, 3).map(({ type, schema }) => ({ type,
      fields: schema.sections.flatMap(section => section.fields.map(({ label: _label, ...field }) => field)) }));
  if (records.length || schemas.length) return { records, schemas, source: "Custom sheet data, untrusted" };
}

function describe(store: WorldStore, schema: ExtensionSheet, entry: SheetEntry) {
  const values = new Map(entry.values.map(row => [row.field, row.value]));
  if (values.size !== entry.values.length) throw new Error("A field is repeated.");
  const lines = [schema.label + (entry.retired ? " (retired)" : "")];
  for (const section of schema.sections) {
    lines.push(section.label);
    for (const field of section.fields) {
      const value = values.get(field.id);
      if (value === undefined && !field.required) continue;
      if (value === undefined || typeof value === "string" && !value.trim() ||
          (field.kind === "number") !== (typeof value === "number")) throw new Error("Check " + field.label + ".");
      if (field.kind === "reference" && !store.getBundle().sheets.some(sheet =>
          sheet.type === field.target && sheet.id === value && !sheet.production)) {
        throw new Error("Choose a world " + field.target + " for " + field.label + ".");
      }
      lines.push(field.label + " (" + field.id + "): " + value);
      values.delete(field.id);
    }
  }
  if (values.size) throw new Error("Unknown field. Refresh the sheet.");
  return lines.join("\n");
}

// The draft is one typed intention. Never copy a proposed document into the world.
// Rebuild the write from current, owned data both before review and under the accept lock.
export async function sheetPlan(store: WorldStore, registry: ExtensionRegistry | null, raw: string) {
  const draft = Draft.parse(JSON.parse(raw));
  const base = await readExtensionData(store.dir);
  if (draft.base !== base.hash) throw new Error("Sheet data changed. Start a fresh proposal.");
  const [id, local] = draft.type.split("/") as [string, string];
  const pack = await registry?.enabledPack(id, draft.revision);
  const schema = pack?.manifest.contributes.sheets?.find(sheet => sheet.id === local);
  if (!pack || !schema || !registry) throw new Error(unavailable);
  const previous = base.document.records.find(item => item.id === draft.id);
  if (draft.creating !== !previous || previous && previous.payload["kind"] !== "sheet") {
    throw new Error("Sheet identity changed.");
  }
  const { entry } = draft;
  const old = previous ? Saved.parse(previous.payload) : undefined;
  if (draft.creating && entry.retired || old && JSON.stringify(old.entry) === JSON.stringify(entry)) {
    throw new Error("Make a change to review.");
  }
  if (base.document.records.some(item => item.id !== draft.id && item.contribution === draft.type &&
      item.fallback.title.toLowerCase() === entry.title.toLowerCase())) throw new Error("That sheet name is taken.");
  const text = describe(store, schema, entry);
  return planExtensionRecord(base, {
    id: draft.id, contribution: draft.type, packageVersion: pack.manifest.version, digest: pack.digest,
    dataVersion: schema.dataVersion, fallback: { title: entry.title, text },
    payload: { kind: "sheet", entry, history: old ? [...old.history, old.entry] : [] },
  }, registry);
}

export async function stageSheet(store: WorldStore, gate: ProposalManager, edit: z.infer<typeof SheetEditSchema>,
    origin: Pick<StageInput, "source" | "decision" | "origin">, precondition?: Parameters<ProposalManager["stage"]>[1]) {
  const content = JSON.stringify({ ...edit, creating: !edit.id, id: edit.id ?? randomUUID() });
  await sheetPlan(store, gate.extensions, content);
  return gate.stage({ kind: "worldbuilding", ...origin, summary: "Custom sheet · " + edit.entry.title,
    targets: [{ path: EXTENSION_DATA_FILE, content, expectedBaseHash: edit.base }] }, precondition);
}

export async function proposeCustomSheet(store: WorldStore, gate: ProposalManager,
    change: { type: string; title: string; values: SheetEntry["values"] },
    origin: Pick<StageInput, "source" | "decision" | "origin">, precondition?: Parameters<ProposalManager["stage"]>[1]) {
  const descriptor = gate.extensions && types(gate.extensions).find(item => item.type === change.type);
  if (!descriptor) throw new Error(unavailable);
  return stageSheet(store, gate, { type: change.type, revision: descriptor.revision,
    base: (await readExtensionData(store.dir)).hash,
    entry: { title: change.title, values: change.values, retired: false } }, origin, precondition);
}

function fields(entry?: SheetEntry) {
  const values = new Map<string, string>();
  if (entry) {
    values.set("Name", entry.title);
    values.set("Retired", entry.retired ? "Yes" : "No");
    for (const row of entry.values) values.set(row.field, String(row.value));
  }
  return values;
}

export function reviewSheet(raw: string, base: string | null): ReviewTarget | null {
  try {
    const draft = Draft.parse(JSON.parse(raw));
    const old = base && JSON.parse(base).records.find((row: { id: string }) => row.id === draft.id);
    const before = fields(old ? Saved.parse(old.payload).entry : undefined);
    const after = fields(draft.entry);
    return { path: EXTENSION_DATA_FILE, label: draft.entry.title, kind: draft.type,
      action: old ? "amend" : "create",
      fields: [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key))
        .map(field => ({ field, before: before.get(field) ?? null, proposed: after.get(field) ?? null })) };
  } catch { return null; }
}
