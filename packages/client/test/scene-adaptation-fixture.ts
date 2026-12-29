import { nollywoodTarget, ScreenAdaptationRecordSchema } from "@arke-studio/contracts";

export function showPassage(name: string) {
  return ScreenAdaptationRecordSchema.parse({
    version: 1, source: { productionId: "book", digestHash: "sha256:" + "b".repeat(64) },
    target: nollywoodTarget("single"),
    plan: {
      steps: { target: "accepted", spine: "accepted", verdicts: "accepted", season: "accepted", episodes: "accepted" },
      verdicts: [{ id: "memory", kind: "inner", verdict: "show", name, reason: "The listener knows it.", chapters: ["ebb"] }],
    },
  });
}
