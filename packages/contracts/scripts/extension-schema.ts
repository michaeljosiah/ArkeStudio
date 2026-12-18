import { writeFileSync } from "node:fs";
import { editorSchema } from "./extension-editor-schema.js";

const schema = editorSchema();
writeFileSync(new URL("../../../docs/extensions/extension.schema.json", import.meta.url), JSON.stringify(schema, null, 2) + "\n");
