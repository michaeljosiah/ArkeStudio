import { build } from "esbuild";
import { openChrome } from "./lib/chrome.mjs";

// A local edit to the last slate, through the production span builder and committed monitor.
// Count array reads separately so instrumentation does not perturb the browser timings.
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
  import React from "react";
  import { createRoot } from "react-dom/client";
  import { flushSync } from "react-dom";
  import { CutPreview } from "./packages/client/src/screens/editor-preview.tsx";
  import { planSpans } from "./packages/client/src/lib/plan-playback.ts";
  const root = createRoot(document.body.appendChild(document.createElement("main")));
  const afterPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const median = samples => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  window.measure = async count => {
    const items = Array.from({ length: count }, (_, i) => ({ type: "slate", label: "Shot " + i, durationSec: 1 }));
    const plan = { totalSec: count, preset: "review-cut", frameRate: 24, items, overlays: [], audio: [] };
    const time = count - 0.5, transport = { time, timeRef: { current:time }, playing:false, seek(){}, setPlaying(){} };
    const build = [], commit = [], paint = [];
    for (let trial = 0; trial < 13; trial++) {
      await afterPaint();
      const start = performance.now();
      items[count - 1] = { ...items[count - 1], label: "Edited " + trial };
      const spans = planSpans(plan), built = performance.now();
      flushSync(() => root.render(<CutPreview spans={spans} slug="fixture" transport={transport} totalSec={count} restartToken={0} hidePlay/>));
      if (document.querySelector(".fy-cutviewer__empty")?.textContent !== items[count - 1].label) throw new Error("Stale monitor");
      const committed = performance.now();
      await afterPaint();
      if (trial >= 2) { build.push(built-start); commit.push(committed-start); paint.push(performance.now()-start); }
    }
    let visits = 0;
    planSpans({ ...plan, items: new Proxy(items, { get(array, key) { if (typeof key === "string" && String(Number(key)) === key) visits++; return Reflect.get(array, key); } }) });
    return { count, visits, trials: build.length, medianBuildMs: median(build), medianEditToMonitorCommitMs: median(commit), medianEditThroughPaintMs: median(paint) };
  };
` }, bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" }, loader: { ".woff2": "empty", ".woff": "empty", ".css": "empty", ".ttf": "empty" } });
const browser = await openChrome();
try {
  await browser.evaluate(bundle.outputFiles[0].text);
  for (const count of [1000, 4000]) console.log(JSON.stringify(await browser.evaluate("window.measure(" + count + ")")));
} finally { await browser.close(); }
