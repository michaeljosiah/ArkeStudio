import { writeFileSync } from "node:fs";
import { zodToJsonSchema } from "zod-to-json-schema";
import { ExtensionManifestSchema } from "../src/extension-manifest.js";

const schema = zodToJsonSchema(ExtensionManifestSchema, { $refStrategy: "none" });
writeFileSync(new URL("../../../docs/extensions/extension.schema.json", import.meta.url), JSON.stringify(schema, null, 2) + "\n");
