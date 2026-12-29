import assert from "node:assert/strict";
import { act } from "react";
import { setTimeout as pause } from "node:timers/promises";

/** Linkedom has no decoder. Check that the media actually came from the
 * verified blob, then deliver the browser's successful load event. */
export async function previewLoaded(root: ParentNode, selector: "img" | "audio" | "video") {
  const locate = () => root.querySelector<HTMLElement>(`[aria-label="Take Score request"] figure ${selector}`);
  for (let i = 0; i < 100 && !locate(); i++) await act(() => pause(10));
  const item = locate();
  assert.ok(item, selector + " preview");
  assert.match(item.getAttribute("src")!, /^blob:/);
  const key = Object.keys(item).find(name => name.startsWith("__reactProps"))!;
  const events = (item as unknown as Record<string, Record<string, () => void>>)[key]!;
  await act(() => events[selector === "img" ? "onLoad" : "onCanPlay"]!());
  return item;
}
