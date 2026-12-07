/**
 * A film's scene opens on its Score (design turn 292, issue 3511) unless the person last chose the
 * Storyboard. The suites written for the Storyboard, Flow, the Plan and the Stage reach those views
 * through a scene page, so they open it as a person who works from the Storyboard would: with that
 * choice remembered. The Score has its own suite (scene-score.test.tsx).
 */
export function openScenesOnStoryboard(window: object, seed: Record<string, string> = {}): Map<string, string> {
  const store = new Map<string, string>([["arke.scene.view", "storyboard"], ...Object.entries(seed)]);
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    },
  });
  return store;
}
