import { WritingRuntimeSchema } from "./extension-writing.js";
import { ExtensionWorkflowSchema } from "./extension-workflows.js";
import { ExtensionSheetSchema } from "./extension-sheets.js";
import { ExtensionPanelSchema } from "./extension-panels.js";
import { ExtensionToolSchema, wireToolName } from "./extension-tools.js";
import { z } from "zod";
import { SHEET_SHAPES } from "./sheet-shapes.js";
import { PackModelSchema } from "./extension-model.js";
import { PackRecipeSchema } from "./extension-recipe.js";
import { ImageProviderSchema } from "./extension-provider.js";
import { contributionId, ExtensionIdSchema, label, slug } from "./extension-names.js";
export { ExtensionIdSchema } from "./extension-names.js";
import { EffectAppearanceSchema, EffectPresetSchema } from "./editor-effects.js";

// SPEC-068 R-1..R-4. API 1 starts with Markdown. Every accepted contribution must
// have a host implementation before it can appear in an installed catalogue.
export const EXTENSION_API_VERSION = 1;
export const EXTENSION_MANIFEST_BYTES = 64 * 1024;
const bodyPath = new RegExp("^skills/(?!(?:aux|con|nul|prn|com[1-9]|lpt[1-9])\\.)" + slug + "\\.md$");

// SemVer numeric identifiers forbid leading zeroes except in build metadata.
const number = "(?:0|[1-9][0-9]*)";
const pre = "(?:" + number + "|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)";
const semver = new RegExp(
  "^" + number + "\\." + number + "\\." + number +
  "(?:-" + pre + "(?:\\." + pre + ")*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$",
);

export const ExtensionVersionSchema = z.string().max(80).regex(semver, "Use a semantic version such as 1.0.0.");

const format = { id: contributionId, title: label(80).regex(/^[^\p{Cc}\p{Cf}]+$/u) };
export const ExtensionFormatSchema = z.discriminatedUnion("target", [
  z.object({ ...format, target: z.literal("html-reading-v1") }).strict(),
  z.object({ ...format, target: z.literal("outline-json-v1") }).strict(),
  z.object({ ...format, target: z.literal("pcm16-gain-v1"), gain: z.number().min(0).max(2) }).strict(),
]);
export type ExtensionFormat = z.infer<typeof ExtensionFormatSchema>;

function skillSchema() {
  return z.object({
    id: contributionId,
    title: label(100),
    when: label(240),
    version: z.number().int().min(1).max(2147483647),
    bodyPath: z.string().max(100).regex(bodyPath, "Use skills/<slug>.md with a portable filename."),
  }).strict();
}

export const ExtensionEffectSchema = z.object({
  id: contributionId,
  label: label(100),
  base: EffectPresetSchema,
  controls: EffectAppearanceSchema.pick({ amount: true, size: true, opacity: true, colour: true })
    .partial().strict().refine(value => Object.keys(value).length > 0, "Choose at least one appearance control."),
}).strict();
export type ExtensionEffect = z.infer<typeof ExtensionEffectSchema>;

// Only pack readers need the full validator. The client consumes the smaller catalogue.
function manifestSchema() {
  const id = contributionId.max(48).refine(value => !/^(aux|con|nul|prn|com[0-9]|lpt[0-9])$/.test(value));
  const sheet = z.object({
    id, kind: z.enum(["character", "location", "faction"]), name: label(100),
    sections: z.array(z.object({
      heading: label(80),
      body: z.string().min(1).max(8000).refine(value => !!value.trim() && !value.includes("\0") && !/(?:^|[\r\n])##\s/.test(value.trim())),
    }).strict()).min(1).max(8),
    links: z.array(id).max(16).default([]),
  }).strict();
  const starter = z.object({
    sheets: z.array(sheet).min(1).max(16),
    proseStyle: z.object({ pov: label(100), tense: label(100), voice: label(1000) }).strict().optional(),
  }).strict().superRefine(({ sheets }, ctx) => {
    const ids = new Set(sheets.map(item => item.id));
    if (ids.size !== sheets.length || new Set(sheets.map(item => item.name.toLowerCase())).size !== sheets.length) {
      ctx.addIssue({ code: "custom", message: "Choose unique sheet names and IDs." });
    }
    sheets.forEach((item, index) => {
      const headings = new Set(SHEET_SHAPES[item.kind].sections.map(section => section.heading));
      for (const section of item.sections) {
        if (!headings.delete(section.heading)) ctx.addIssue({ code: "custom", path: ["sheets", index, "sections"],
          message: "Use each native heading once for this sheet kind." });
      }
      if (new Set(item.links).size !== item.links.length || item.links.some(link => !ids.has(link) || link === item.id)) {
        ctx.addIssue({ code: "custom", path: ["sheets", index, "links"], message: "Link once to another sheet in this starter." });
      }
    });
  });
  return z.object({
    id: ExtensionIdSchema,
    name: label(100),
    version: ExtensionVersionSchema,
    apiVersion: z.literal(EXTENSION_API_VERSION),
    permissions: z.array(z.string()).max(0),
    contributes: z.object({
      starter: starter.optional(),
      skills: z.array(skillSchema()).max(32).default([]),
      effects: z.array(ExtensionEffectSchema).min(1).max(8).optional(),
      models: z.array(PackModelSchema).min(1).max(8).optional(),
      recipes: z.array(PackRecipeSchema).min(1).max(4).optional(),
      providers: z.array(ImageProviderSchema).min(1).max(4).optional(),
      writing: WritingRuntimeSchema.optional(),
      workflows: z.array(ExtensionWorkflowSchema).min(1).max(1).optional(),
      sheets: z.array(ExtensionSheetSchema).min(1).max(4).optional(),
      panels: z.array(ExtensionPanelSchema).min(1).max(4).optional(),
      tools: z.array(ExtensionToolSchema).min(1).max(4).optional(),
      formats: z.array(ExtensionFormatSchema).min(1).max(8).optional(),
      reports: z.array(z.object({
        id: contributionId, title: label(80).regex(/^[^\p{Cc}\p{Cf}]+$/u), target: z.literal("selection-wasm-v1"),
        chapter: z.enum(["manual", "ask-after-save"]).optional(),
        // WebAssembly magic and version, then the 16 KiB ceiling including base64 padding.
        program: z.string().min(12).max(21848).base64().refine(code =>
          /^AGFzbQEAAA[A-D]/.test(code) && (code.length < 21848 || code.endsWith("==")),
        "Expected a base64 WebAssembly 1 module."),
      }).strict()).min(1).max(4).optional(),
    }).strict().refine(c => Object.values(c).some(value => Array.isArray(value) ? value.length : !!value), "Include at least one contribution."),
  }).strict().superRefine(({ id: pack, contributes }, ctx) => {
    contributes.tools?.forEach((tool, index) => {
      try { wireToolName(pack, tool.id); }
      catch { ctx.addIssue({ code: "custom", path: ["contributes", "tools", index, "id"],
        message: "Choose a pack and tool ID that fit a 64-character wire name." }); }
    });
    const ids = new Set(contributes.skills.map(skill => skill.id));
    if (contributes.writing) {
      if (ids.has(contributes.writing.id)) ctx.addIssue({ code: "custom", path: ["contributes", "writing", "id"],
        message: "Choose a unique contribution ID." });
      ids.add(contributes.writing.id);
    }
    for (const kind of ["effects", "models", "recipes", "providers", "reports", "formats", "tools", "panels", "sheets", "workflows"] as const) {
      contributes[kind]?.forEach(({ id }, index) => {
        if (ids.has(id)) ctx.addIssue({ code: "custom", path: ["contributes", kind, index, "id"],
          message: "Choose a unique contribution ID." });
        ids.add(id);
      });
    }
    for (const field of ["id", "bodyPath"] as const) {
      const seen = new Set<string>();
      contributes.skills.forEach((skill, index) => {
        if (seen.has(skill[field])) {
          ctx.addIssue({ code: "custom", path: ["contributes", "skills", index, field],
            message: "Choose a unique skill " + field + "." });
        }
        seen.add(skill[field]);
      });
    }
  });
}

export const ExtensionManifestSchema = /* @__PURE__ */ manifestSchema();
export type ExtensionManifest = z.infer<typeof ExtensionManifestSchema>;
export type ExtensionStarter = NonNullable<ExtensionManifest["contributes"]["starter"]>;

export function extensionSkillId(pack: ExtensionManifest, skill: ExtensionManifest["contributes"]["skills"][number]): string {
  return pack.id + "/" + skill.id;
}

// JSON.parse has already checked the grammar. Only object delimiters and whole
// string tokens matter here. Decode keys so "id" and "\u0069d" collide too.
function checkDuplicateKeys(text: string): void {
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*:?/g)) {
    const token = match[0];
    if (token === "{") objects.push(new Set());
    else if (token === "}") objects.pop();
    else if (token.endsWith(":")) {
      const key: string = JSON.parse(token.slice(0, -1));
      const keys = objects.at(-1)!;
      if (keys.has(key)) throw new Error("extension.json at offset " + match.index + ": remove the duplicate key.");
      keys.add(key);
    }
  }
}

export class UnsupportedExtensionAccess extends Error {}
export class InvalidExtensionEffect extends Error {}

export function readExtensionManifest(bytes: Uint8Array): ExtensionManifest {
  if (bytes.length > EXTENSION_MANIFEST_BYTES) throw new Error("Keep extension.json within 64 KiB.");
  let text: string;
  let value: unknown;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
  } catch {
    throw new Error("Save extension.json as valid UTF-8 JSON.");
  }
  checkDuplicateKeys(text);
  const parsed = ExtensionManifestSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const path = ["extension.json", ...issue.path].join(".");
    if (issue.path[1] === "effects") {
      throw new InvalidExtensionEffect(path + ": Use a built-in preset at version 1 and only amount, size, opacity (0 to 1) or colour (#RRGGBB). " + issue.message);
    }
    if (issue.path[0] === "permissions") throw new UnsupportedExtensionAccess(path + ": Skill packs require an empty permissions array.");
    throw new Error(path + ": " + issue.message);
  }
  return parsed.data;
}
