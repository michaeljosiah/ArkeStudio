import { zodToJsonSchema } from "zod-to-json-schema";
import { ExtensionManifestSchema } from "../src/extension-manifest.js";

export function editorSchema() {
  const schema = zodToJsonSchema(ExtensionManifestSchema, { $refStrategy: "none" });
  // JSON Schema cannot infer the cross-field refinement from TypeScript.
  const contributions = "properties" in schema && schema.properties["contributes"];
  if (contributions && "properties" in contributions) Object.assign(contributions, {
    anyOf: [
      ...Object.keys(contributions.properties).filter(key => key !== "skills").map(key => ({ required: [key] })),
      { required: ["skills"], properties: { skills: { type: "array", minItems: 1 } } },
    ],
  });
  return schema;
}
