import { readFileSync, writeFileSync } from "node:fs";

const docs = new URL("../../../docs/extensions/", import.meta.url);
const file = new URL("reference.md", docs);
const schema = JSON.parse(readFileSync(new URL("extension.schema.json", docs), "utf8"));

function constraints(field) {
  if (field.const !== undefined) return String(field.const);
  if (field.enum) return field.enum.join(", ");
  if (field.maxItems === 0) return "Empty array (`[]`)";
  if (field.type === "array") return (field.minItems ?? 0) + " to " + (field.maxItems ?? "any") + " items";
  if (field.maxLength) return "Up to " + field.maxLength + " characters";
  if (field.maximum !== undefined) return field.minimum + " to " + field.maximum;
  return field.type;
}

const rows = [];
function describe(object, prefix = "") {
  for (const [name, field] of Object.entries(object.properties ?? {})) {
    const path = prefix + name;
    rows.push("| `" + path + "` | " + (object.required?.includes(name) ? "Yes" : "No") + " | " + constraints(field) + " |");
    if (field.items) describe(field.items, path + "[].");
    else if (field.properties) describe(field, path + ".");
  }
}
describe(schema);
const reference = [
  "# Extension API " + schema.properties.apiVersion.const + " field reference", "",
  "Generated from the [editor schema](extension.schema.json). Required fields apply when their parent is present.",
  "Include at least one contribution and one control per effect. The [format guide](README.md) covers names and file checks.", "",
  "| Field | Required | Type or limit |", "| --- | --- | --- |", ...rows, "",
].join("\n");
if (process.argv.includes("--write")) writeFileSync(file, reference);
else if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== reference) {
  throw new Error("Run node packages/extension-sdk/scripts/reference.mjs --write");
}
