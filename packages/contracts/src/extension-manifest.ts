import { z } from "zod";

// SPEC-068 R-1..R-4. API 1 starts with Markdown. Every accepted contribution must
// have a host implementation before it can appear in an installed catalogue.
export const EXTENSION_API_VERSION = 1;
export const EXTENSION_MANIFEST_BYTES = 64 * 1024;
const slug = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
const packageId = new RegExp(`^(?!(?:arke|arke-studio|core)\\.)` + slug + "\\." + slug + "$");
const skillId = new RegExp("^" + slug + "$");
const bodyPath = new RegExp("^skills/(?!(?:aux|con|nul|prn|com[1-9]|lpt[1-9])\\.)" + slug + "\\.md$");

// SemVer numeric identifiers forbid leading zeroes except in build metadata.
const number = "(?:0|[1-9][0-9]*)";
const pre = "(?:" + number + "|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)";
const semver = new RegExp(
  "^" + number + "\\." + number + "\\." + number +
  "(?:-" + pre + "(?:\\." + pre + ")*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$",
);

function label(max: number) {
  return z.string().max(max).regex(/^\S(?:[^\r\n]*\S)?$/, "Use one line without surrounding whitespace.");
}

const ExtensionSkillSchema = z.object({
  id: z.string().max(64).regex(skillId, "Use a lowercase skill slug such as magic-rules."),
  title: label(100),
  when: label(240),
  version: z.number().int().min(1).max(2147483647),
  bodyPath: z.string().max(100).regex(bodyPath, "Use skills/<slug>.md with a portable filename."),
}).strict();

export const ExtensionIdSchema = z.string().max(100).regex(packageId, "Use publisher.package outside the arke, arke-studio and core namespaces.");

export const ExtensionManifestSchema = z.object({
  id: ExtensionIdSchema,
  name: label(100),
  version: z.string().max(80).regex(semver, "Use a semantic version such as 1.0.0."),
  apiVersion: z.literal(EXTENSION_API_VERSION),
  permissions: z.array(z.string()).max(0),
  contributes: z.object({
    skills: z.array(ExtensionSkillSchema).min(1).max(32),
  }).strict(),
}).strict().superRefine(({ contributes }, ctx) => {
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

export type ExtensionManifest = z.infer<typeof ExtensionManifestSchema>;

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
    if (issue.path[0] === "permissions") throw new UnsupportedExtensionAccess(path + ": Skill packs require an empty permissions array.");
    throw new Error(path + ": " + issue.message);
  }
  return parsed.data;
}
