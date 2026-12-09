import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { build } from "esbuild";
import { openChrome } from "./lib/chrome.mjs";

const mode = process.argv[2];
if (!["eager", "window"].includes(mode)) throw new Error("Choose eager or window");
const bundle = await build({ entryPoints: ["scripts/fixtures/cut-audio-profile.tsx"], bundle: true, write: false,
  platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  plugins: mode === "eager" ? [{ name: "previous-monitor", setup(plugin) {
    plugin.onLoad({ filter: /[\\/]plan-audio\.ts$/ }, args => ({
      contents: execFileSync("git", ["show", "79216dcc947647058618c66d49bc3027a5a1afd9:packages/client/src/lib/plan-audio.ts"], { encoding: "utf8" }),
      loader: "ts", resolveDir: dirname(args.path) }));
  } }] : [] });
const tones = new Map();
function wave(hz) {
  if (tones.has(hz)) return tones.get(hz);
  const rate = 48000, frames = rate * 4, bytes = Buffer.alloc(44 + frames * 2);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(5000 * Math.sin(2 * Math.PI * hz * i / rate)), 44 + i * 2);
  tones.set(hz, bytes); return bytes;
}
const server = createServer((request, response) => {
  if (request.url === "/") { response.setHeader("Content-Type", "text/html"); response.end('<main></main><script src="/profile.js"></script>'); return; }
  if (request.url === "/profile.js") { response.setHeader("Content-Type", "text/javascript"); response.end(bundle.outputFiles[0].contents); return; }
  const tone = /\/media\/(\d+)-\d+\.wav/.exec(request.url);
  if (!tone) { response.writeHead(404).end(); return; }
  const wav = wave(Number(tone[1])), range = /^bytes=(\d+)-(\d*)/.exec(request.headers.range ?? "");
  const from = range ? Number(range[1]) : 0, to = range?.[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
  response.writeHead(range ? 206 : 200, { "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Content-Length": to - from + 1,
    ...(range ? { "Content-Range": "bytes " + from + "-" + to + "/" + wav.length } : {}) }); response.end(wav.subarray(from, to + 1));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let chrome;
try {
  chrome = await openChrome({ args: ["--autoplay-policy=no-user-gesture-required", "--enable-precise-memory-info"] });
  await chrome.cdp("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + "/" });
  for (let i = 0; i < 200 && !await chrome.evaluate("typeof window.profile === 'function'"); i++) await new Promise(resolve => setTimeout(resolve, 25));
  console.log(JSON.stringify(await chrome.evaluate("window.profile(" + JSON.stringify(mode) + ")")));
} finally { await chrome?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
