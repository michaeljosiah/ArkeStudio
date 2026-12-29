const LOOK_KIND_LABELS: Record<string, string> = {
  costume: "Costume",
  "pose-expression": "Pose / expression",
  "condition-age": "Condition / age",
};

/** Use the director’s words so a shared style prefix cannot hide the difference between looks. */
export function lookTileLabel(prompt: string | undefined, kind: string | undefined): string {
  const text = prompt?.trim();
  if (!text) return LOOK_KIND_LABELS[kind ?? ""] ?? "Exploration";
  return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
}
