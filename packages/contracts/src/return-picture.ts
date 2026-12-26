import { z } from "zod";
import type { Take } from "./take.js";

export const RETURN_STRIP_FILE = "return-strip.png";
export const RETURN_STRIP_COLUMNS = 10;

const finding = z.enum(["flash", "flare", "change"]);
export type ReturnPictureFinding = z.infer<typeof finding>;

const exclusions = {
  flash: "Avoid sudden flashes or single bright frames.",
  flare: "Avoid brief patches of glare or lens flare.",
  change: "Keep people and objects continuous. Do not make anyone or anything appear or vanish abruptly.",
};

export function pictureExclusions(samples: readonly { finding: ReturnPictureFinding | undefined }[]) {
  return [...new Set(samples.flatMap(sample => sample.finding ? [exclusions[sample.finding]] : []))];
}

export const ReturnPictureSchema = z.object({
  format: z.literal(1),
  sourceHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  durationSec: z.number().positive().max(60),
  width: z.number().int().positive().max(128),
  height: z.number().int().positive().max(128),
  samples: z.array(z.object({
    at: z.number().finite().nonnegative(), finding: finding.optional(),
  }).strict()).min(2).max(512),
}).strict().refine(({ durationSec, samples }) =>
  samples.length >= 2 && samples[0]!.at <= .05 && durationSec - samples.at(-1)!.at <= .125 &&
  samples.every(({ at }, i) => at < durationSec && (!i ||
    (at > samples[i - 1]!.at && at - samples[i - 1]!.at <= .375))));
export type ReturnPicture = z.infer<typeof ReturnPictureSchema>;

/** SPEC-069 R-68. The strip belongs to the measured source, never a segment
 * or a newer attempt. Keep picture changes separate from person identification. */
export function returnPicture(source: Take, productionId: string, fps: number, durationSec: number) {
  const parsed = ReturnPictureSchema.safeParse(source.params.topviewPicture);
  if (!parsed.success || source.mediaHash !== parsed.data.sourceHash ||
    Math.abs(durationSec - parsed.data.durationSec) > .025) return null;
  const { samples, width, height } = parsed.data;
  return { width, height, path: `productions/${productionId}/takes/${source.id}/${RETURN_STRIP_FILE}`,
    samples: samples.map(({ at, finding }, index) => ({
      at, index, frame: Math.floor(at * fps + 1e-6), finding,
    })) };
}
