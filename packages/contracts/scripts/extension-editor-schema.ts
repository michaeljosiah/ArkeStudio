import { zodToJsonSchema } from "zod-to-json-schema";
import { ExtensionManifestSchema } from "../src/extension-manifest.js";

export function editorSchema() {
  const schema = zodToJsonSchema(ExtensionManifestSchema, { $refStrategy: "none" });
  // JSON Schema cannot infer the cross-field refinement from TypeScript.
  if ("properties" in schema) Object.assign(schema.properties["contributes"]!, {
    anyOf: [
      { required: ["starter"] }, { required: ["effects"] }, { required: ["models"] }, { required: ["recipes"] },
      { required: ["providers"] }, { required: ["reports"] },
      { required: ["skills"], properties: { skills: { type: "array", minItems: 1 } } },
    ],
  });
  return schema;
}
