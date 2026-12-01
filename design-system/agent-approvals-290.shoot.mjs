// Shoots turn 290's frames and reports anything that leaves its frame, as 289's shoot does.
//   node design-system/agent-approvals-290.shoot.mjs [output folder]             from the review page, light and dark
//   node design-system/agent-approvals-290.shoot.mjs --master [output folder]    from the design master itself, light
// --master serves this folder on a loopback port of its own, checks that the master it is served
// holds turn 290, waits for the dc runtime to draw it (which needs the network once, for React),
// and writes 290a.png … 290f.png at full size. Nothing but design-system is served.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { FRAMES } from './agent-approvals-290.frames.mjs';

const here = fileURLToPath(new URL('./', import.meta.url));
const fromMaster = process.argv.includes('--master');
const given = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const output = resolve(given ?? join(here, '../.dev/agent-approvals-290/shots'));
await mkdir(output, { recursive: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8' };
const server = createServer(async (request, response) => {
  try {
    const file = resolve(here, decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).slice(1));
    const inside = relative(here, file);
    if (inside.startsWith('..') || isAbsolute(inside)) throw new Error('outside design-system');
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(data);
  } catch { response.writeHead(404).end(); }
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

// What may not happen in a frame. The window: past the screen's edge, over the strip where the
// taskbar is, or not 420 wide. The setup card: under the composer, or a row that wraps. Either:
// anything inside it past its own edge, a label or a press cut short, or the face not the product's.
const faults = selector => `(() => {
  const root = document.querySelector(${JSON.stringify(selector)}); if (!root) return { missing: true };
  const r = root.getBoundingClientRect();
  const win = root.querySelector('.aa290-win'), card = root.querySelector('.fy-actioncard');
  if (!card) return { missing: 'no card' };
  const holder = win ?? card, h = holder.getBoundingClientRect();
  const over = [];
  if (h.left < r.left - 0.5 || h.top < r.top - 0.5 || h.right > r.right + 0.5 || h.bottom > r.bottom + 0.5) over.push('past the frame');
  const bar = root.querySelector('.aa290-desk__bar');
  if (win && (!bar || h.bottom > bar.getBoundingClientRect().top)) over.push('window over the taskbar strip');
  if (win && Math.round(h.width) !== 420) over.push('window is ' + Math.round(h.width) + ' wide');
  const composer = root.querySelector('.fy-chat__composer');
  if (!win && (!composer || h.bottom > composer.getBoundingClientRect().top)) over.push('card under the composer');
  const leaves = [...holder.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (b.right > h.right + 0.5 || b.left < h.left - 0.5 || b.bottom > h.bottom + 0.5 || b.top < h.top - 0.5); }).slice(0, 6).map(el => (String(el.className) || el.tagName.toLowerCase()).split(' ')[0] + ': ' + el.textContent.trim().slice(0, 24));
  const cut = [...root.querySelectorAll('.ui-btn, .ui-badge, h1, h3, .fy-actioncard__status, .fy-actioncard__change > *, .fy-actioncard__line > *, .aa290-win__client, .aa290-win__count, .fy-fact__link')].filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').slice(0, 8).map(el => el.textContent.trim().slice(0, 24));
  const wraps = [...root.querySelectorAll('.aa290-setup .fy-actioncard__change')].filter(el => el.getBoundingClientRect().height > 22).map(el => el.textContent.trim().slice(0, 28));
  const font = getComputedStyle(root.querySelector('h3')).fontFamily.split(',')[0];
  const box = [Math.round(h.left - r.left), Math.round(h.top - r.top), Math.round(h.width), Math.round(h.height)].join(',');
  return { width: Math.round(r.width), height: Math.round(r.height), over, leaves, cut, wraps, font, [win ? 'window' : 'card']: box };
})()`;

const browser = await openChrome({ args: ['--hide-scrollbars'] });
let failed = false;
try {
  const { cdp, evaluate: js } = browser;
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
  // As 285: a frame is pushed onto whole pixels by a margin before it is shot.
  const clipOf = selector => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'start' });
    for (let pass = 0; pass < 3; pass++) { const r = el.getBoundingClientRect(), s = getComputedStyle(el); const fy = Math.ceil(r.y - 0.001) - r.y, fx = Math.ceil(r.x - 0.001) - r.x; if (fy < 0.002 && fx < 0.002) break; el.style.marginTop = (parseFloat(s.marginTop) + fy) + 'px'; el.style.marginLeft = (parseFloat(s.marginLeft) + fx) + 'px'; }
    const r = el.getBoundingClientRect(); return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
  const faces = `Promise.all([400, 500, 600, 700].map(w => document.fonts.load(w + ' 14px "Geist Sans"'))).then(() => document.fonts.ready).then(() => true)`;
  const report = [];
  if (fromMaster) {
    const served = await (await fetch(`${origin}/Arke%20Studio.dc.html`)).text();
    if (!served.includes('<section class="dv-turn" id="t290">')) throw new Error('the master this server holds has no turn 290');
    await cdp('Page.navigate', { url: `${origin}/Arke%20Studio.dc.html` });
    await until(() => js(`(() => { const all = [...document.querySelectorAll('.sc-host [data-screen-label^="290"]')]; return all.length === ${FRAMES.length} && all.every(el => el.getBoundingClientRect().width > 0); })()`), { ms: 120_000, what: 'the master to draw turn 290' });
    await new Promise(r => setTimeout(r, 2500));
    await js(faces);
    await until(() => js(`[...document.querySelectorAll('[data-screen-label^="290"] img')].every(img => img.complete)`), { ms: 30_000, what: 'the pictures' });
    await js(`(() => { const s = document.createElement('style'); s.textContent = '*{animation:none!important;transition:none!important}.dv-theme{display:none!important}'; document.head.append(s); })()`);
    for (const [letter] of FRAMES) {
      const selector = `.sc-host [data-screen-label^="290${letter} "]`;
      const box = await clipOf(selector);
      await new Promise(r => setTimeout(r, 400));
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 }, captureBeyondViewport: true });
      await writeFile(join(output, `290${letter}.png`), Buffer.from(data, 'base64'));
      report.push({ id: '290' + letter, from: 'master', ...(await js(faults(selector))) });
    }
  } else {
    await cdp('Page.navigate', { url: `${origin}/agent-approvals-290.review.html` });
    await until(() => js('document.readyState === "complete" && [...document.images].every(i => i.complete)'));
    await js(faces);
    const ids = await js('[...document.querySelectorAll(".rv > section")].map(s => s.id)');
    for (const dark of [false, true]) {
      await js(`document.documentElement.classList.toggle('dark', ${dark})`);
      for (const id of ids) {
        const box = await clipOf(`[id="${id}"] .fr`);
        await new Promise(r => setTimeout(r, 250));
        const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 }, captureBeyondViewport: true });
        await writeFile(join(output, `${id}-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
        if (!dark) report.push({ id, from: 'review', ...(await js(faults(`[id="${id}"] .fr > div`))) });
      }
    }
  }
  for (const r of report) if (r.missing || r.over?.length || r.leaves?.length || r.cut?.length || r.wraps?.length || !/Geist/.test(r.font ?? '') || r.width !== 1360 || r.height !== 850) failed = true;
  console.log(JSON.stringify(report, null, 1));
  console.log(`${report.length} frames in ${output}${failed ? ' · FAULTS above' : ' · nothing leaves its frame'}`);
} finally { await browser.close(); await new Promise(closed => server.close(closed)); }
if (failed) process.exitCode = 1;
