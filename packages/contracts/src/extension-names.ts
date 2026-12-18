import { z } from "zod";

export const slug = "[a-z][a-z0-9]*(?:-[a-z0-9]+)*";
const packageId = new RegExp("^(?!(?:arke|arke-studio|core)\\.)" + slug + "\\." + slug + "$");
export const ExtensionIdSchema = z.string().max(100).regex(packageId, "Use publisher.package outside reserved namespaces.");
export const contributionId = z.string().max(64).regex(new RegExp("^" + slug + "$"));

export function label(max: number) {
  return z.string().max(max).regex(/^\S(?:[^\r\n]*\S)?$/, "Use one line without surrounding whitespace.");
}
