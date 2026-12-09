// Exercise real Chromium media elements and sample the same pixels in a decoded MP4.
// Run from the checkout root with node --import tsx scripts/smoke-cut-picture-stack.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { buildFfmpegArgs } from "../packages/contracts/src/cut.ts";
import { openChrome, until } from "./lib/chrome.mjs";

const directory = await mkdtemp(join(tmpdir(), "arke-cut-stack-"));
const file = name => join(directory, name);
const ffmpeg = (args, input) => execFileSync(process.env.ARKE_FFMPEG ?? "ffmpeg",
  ["-hide_banner", "-loglevel", "error", "-y", ...args], { input, windowsHide: true });
let browser, server;
try {
  for (const [name, colour, size] of [["base", "blue", "64x36"], ["insert", "yellow", "16x32"]]) {
    ffmpeg(["-f", "lavfi", "-i", `color=c=${colour}:s=${size}:r=24:d=2`, "-c:v", "libx264", file(name + ".mp4")]);
  }
  ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=32x32", "-frames:v", "1", file("plate.png")]);
  // The transparent foreground exposes all three sources under it except at its magenta centre.
  const pixels = Buffer.alloc(64 * 36 * 4);
  for (let y = 0; y < 36; y++) {
    for (let x = 30; x < 34; x++) pixels.set([255, 0, 255, 255], (y * 64 + x) * 4);
  }
  ffmpeg(["-f", "rawvideo", "-pixel_format", "rgba", "-video_size", "64x36", "-i", "pipe:0", "-frames:v", "1", file("title.png")], pixels);
  const plan = { preset: "review-cut", frameRate: 24, totalSec: 2, audio: [],
    items: [{ type: "clip", path: "base.mp4", durationSec: 2, label: "Base" }],
    overlays: [
      { path: "plate.png", startSec: 0, endSec: 2, still: true },
      { path: "insert.mp4", startSec: 0.25, endSec: 1.5, still: false, sourceInSec: 0.25 },
      { path: "title.png", startSec: 0.5, endSec: 1.75, still: true },
    ] };
  ffmpeg(buildFfmpegArgs(plan, directory, file("film.mp4"), "unused"));
  const frame = 18;
  const decoded = ffmpeg(["-i", file("film.mp4"), "-vf", `select=eq(n\\,${frame}),scale=640:360`,
    "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]);
  const script = await build({ stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { CutPreview } from "./packages/client/src/screens/editor-preview.tsx";
    import { planSpans } from "./packages/client/src/lib/plan-playback.ts";
    window.arke = { coordinatorHttpBase: () => location.origin };
    const time = ${frame}/24, plan = ${JSON.stringify(plan)};
    createRoot(document.querySelector("main")).render(<CutPreview slug="fixture" spans={planSpans(plan)}
      restartToken={0} totalSec={2} transport={{ time, playing:false, timeRef:{current:time}, seek(){}, setPlaying(){} }} hidePlay />);
  ` }, bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    loader: { ".woff2": "empty", ".woff": "empty", ".css": "empty", ".ttf": "empty" } });
  const css = await Promise.all(["packages/client/src/theme/tokens/colors.css", "packages/client/src/screens/fidelity.css"].map(path => readFile(path, "utf8")));
  const html = '<!doctype html><style>' + css.join("\n") + 'html,body{margin:0}.fy-cutviewer{width:640px;height:360px;animation:none;border:0}</style><main></main><script src="/fixture.js"></script>';
  const assets = new Map([["/", ["text/html", html]], ["/fixture.js", ["text/javascript", script.outputFiles[0].contents]]]);
  for (const name of ["base.mp4", "plate.png", "insert.mp4", "title.png"]) {
    assets.set("/media/fixture/" + name, [name.endsWith(".png") ? "image/png" : "video/mp4", await readFile(file(name))]);
  }
  server = createServer((req, res) => {
    const asset = assets.get(req.url);
    if (!asset) { res.writeHead(404).end(); return; }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && Buffer.isBuffer(asset[1])) {
      const body = asset[1], first = Number(range[1]), last = range[2] ? Number(range[2]) : body.length - 1;
      res.writeHead(206, { "Content-Type": asset[0], "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${first}-${last}/${body.length}`, "Content-Length": last - first + 1 }).end(body.subarray(first, last + 1));
      return;
    }
    res.writeHead(200, { "Content-Type": asset[0], "Content-Length": Buffer.byteLength(asset[1]) }).end(asset[1]);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  browser = await openChrome();
  await browser.cdp("Page.enable");
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });
  await browser.cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await until(() => browser.evaluate(`(() => {
    const pictures = [...document.querySelectorAll(".fy-cutviewer video, .fy-cutviewer img")];
    return pictures.length === 4 && pictures.every(el => el.tagName === "IMG" ? el.complete && el.naturalWidth > 0 : el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - ${frame}/24) < 0.01);
  })()`), { what: "four decoded, clocked Cut layers" }).catch(async error => {
    console.error(await browser.evaluate("Array.from(document.querySelectorAll('.fy-cutviewer video, .fy-cutviewer img'),el=>[el.tagName,el.currentSrc,el.currentTime,el.readyState,el.seeking,el.naturalWidth])"));
    throw error;
  });
  await browser.screenshot(file("monitor.png"));
  const monitor = ffmpeg(["-i", file("monitor.png"), "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]);
  for (const [label, x, expected] of [
    ["outside all overlays", 100, [0, 0, 255]], ["lower still", 195, [255, 0, 0]],
    ["letterboxed video", 260, [255, 255, 0]], ["foreground", 320, [255, 0, 255]],
  ]) {
    const start = (180 * 640 + x) * 3;
    const native = [...decoded.subarray(start, start + 3)], preview = [...monitor.subarray(start, start + 3)];
    // Chromium capture and YUV/H.264 delivery can use different colour conversions.
    for (const channel of [0, 1, 2]) {
      assert.ok(Math.abs(native[channel] - expected[channel]) <= 12, `${label}: unexpected exported colour ${native}`);
      assert.ok(Math.abs(preview[channel] - native[channel]) <= 40, `${label}: monitor ${preview}, MP4 ${native}`);
    }
    console.log(`${label}: monitor ${preview}, MP4 ${native}`);
  }
} finally {
  await browser?.close();
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(directory, { recursive: true, force: true });
}
