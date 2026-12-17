// Turn 295 · an episode open in the Cut. Writes the review page and, unless --preview, places the turn in the
// design master and registers its frames with build-review.
//   node design-system/cut-episodes-295.capture.mjs   (only after a change to the app's screens: the context)
//   node design-system/cut-episodes-295.mjs [--preview]
// Then: node design-system/check-master.mjs --record && node design-system/build-review.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { receipt } from './cut-episodes-295.app.mjs';
import { FRAMES, esc } from './cut-episodes-295.frames.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = name => fs.readFileSync(path.join(here, name), 'utf8');
const write = (name, content) => fs.writeFileSync(path.join(here, name), content);
const tokens = '_ds/specone-design-system-b87656f3-7e74-4657-8cc8-d1409352969e/tokens';
// The app's own rules for the screens the turn stands in, then the turn's additions over them.
const APP = '<link rel="stylesheet" href="cut-episodes-295.app.css">';
const STYLE = '<link rel="stylesheet" href="cut-episodes-295.css">';
// The root carries data-screen-label: build-review and the shooting drivers find a frame by it.
const frames = FRAMES.map(([letter, title, width, height, markup]) => ({ id: '295' + letter, title, width, height, markup: markup.replace(/^<div class="app295/, `<div data-screen-label="295${letter} ${esc(title)}" class="app295`) }));
for (const f of frames) if (!f.markup.startsWith('<div data-screen-label=')) throw new Error(`${f.id}: frame root is not the app's`);
// Every frame sits in one master document, so an id a frame defines must be its own; the captured markup carries none.
for (const f of frames) if (/ id="/.test(f.markup)) throw new Error(`${f.id}: an id in a frame`);
// From turn 139 a frame sets type through the tokens only.
for (const f of frames) { const raw = f.markup.match(/\bfont(?:-size)?\s*:\s*(?:[0-9]{3}\s+)?[0-9]+(?:\.[0-9]+)?px/); if (raw) throw new Error(`${f.id}: a raw font size, ${raw[0]}`); }
// A frame points at nothing the master cannot load: every picture is a file beside it.
for (const f of frames) for (const [, ref] of f.markup.matchAll(/(?:src|poster)="([^"]*)"/g)) if (!ref.startsWith('assets/') || !fs.existsSync(path.join(here, ref))) throw new Error(`${f.id}: ${ref} is not a file in design-system/assets`);
// Balance, so no frame can close a tag of the master's.
for (const f of frames) for (const tag of ['div', 'section', 'span', 'button', 'aside', 'main', 'article', 'header', 'nav', 'dialog', 'label', 'footer']) {
  const open = (f.markup.match(new RegExp(`<${tag}\\b`, 'g')) ?? []).length, close = (f.markup.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
  if (open !== close) throw new Error(`${f.id}: ${open} <${tag}> and ${close} </${tag}>`);
}

write('cut-episodes-295.review.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>An episode in the Cut · Turn 295</title>${['fonts', 'colors', 'typography', 'spacing', 'effects'].map(n => `<link rel="stylesheet" href="${tokens}/${n}.css">`).join('')}${APP}${STYLE}
<style>body{margin:0;background:#EFEEEB;color:#1a1a1a;font-family:var(--font-sans)}html.dark body{background:#131313;color:#ededed}.rv{padding:32px;display:flex;flex-direction:column;gap:40px}.rv h2{font:var(--type-ui);margin:0 0 10px}.rv h2 a{color:inherit}.rv .fr{border-radius:12px;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.1);width:max-content}.rv>header{display:flex;gap:12px;align-items:center;font:var(--type-ui)}.rv>header button{font:var(--type-ui);padding:6px 12px;border-radius:8px;border:1px solid #888;background:none;color:inherit;cursor:pointer}</style></head>
<body><div class="rv"><header><b>Turn 295 · for approval, 17 December 2026 · An episode in the Cut</b><button type="button" onclick="document.documentElement.classList.toggle('dark')">Light / dark</button><a href="Arke%20Studio.dc.html#t295" style="color:inherit">Design master</a></header>
${frames.map(f => `<section id="${f.id}"><h2><a href="#${f.id}">${f.id}</a> ${esc(f.title)}</h2><div class="fr">${f.markup}</div></section>`).join('\n')}</div></body></html>`);

if (process.argv.includes('--preview')) { console.log(`Wrote cut-episodes-295.review.html: ${frames.length} frames.`); process.exit(0); }

const { rules: rulesAt, next } = await import('./cut-episodes-295.rules.mjs');
const rules = rulesAt(receipt.commit);

const body = text => esc(text).replace(/&lt;(\/?)(code|i|b|br)&gt;/g, '<$1$2>').replace(/\[t(\d+)\]/g, '<a class="dv-oid" href="#t$1">$1</a>');
const turn = `<section class="dv-turn" id="t295"><div class="dv-thd"><a class="dv-tid" href="#t295">295</a><span class="dv-tname">An episode in the Cut &#183; a series&#8217; episodes in the Cut&#8217;s picker, each opened as its stretch of the one timeline, as a scene is</span></div><p class="dv-next">17 December 2026 · For the owner’s approval · ${frames.length} frames: the app’s own Cut, taken from the draft that builds it. <a href="cut-episodes-295.review.html">Review page</a></p><div class="dv-opts" style="margin-top:22px">${frames.map(f => `<div class="dv-opt" id="${f.id}"><div class="dv-olabel"><a class="dv-oid" href="#${f.id}">${f.id}</a>${esc(f.title)}</div><div class="dv-card" style="width:${f.width}px;max-width:none">${f.markup}</div></div>`).join('\n')}</div>${rules.map(([title, text], i) => `<p class="dv-rule"><b>${i + 1} · ${esc(title)}.</b> ${body(text)}</p>`).join('\n')}<p class="dv-next">Try next: ${esc(next)}</p></section>\n`;

// The section is balanced before it goes in: walked tag by tag, <div> and <section> come back to zero.
{
  let depth = 0;
  for (const m of turn.matchAll(/<(\/?)(div|section)\b[^>]*>/g)) { depth += m[1] ? -1 : 1; if (depth < 0) throw new Error('t295 closes a tag it did not open'); }
  if (depth !== 0) throw new Error(`t295 leaves ${depth} <div>/<section> open`);
}

let master = read('Arke Studio.dc.html');
const start = master.indexOf('<section class="dv-turn" id="t295">');
if (start >= 0) {
  const after = master.indexOf('<section class="dv-turn"', start + 1);
  if (after < 0) throw new Error('Cannot safely replace final turn');
  master = master.slice(0, start) + turn + master.slice(after);
} else {
  // Newest first: place above the first turn numbered below 295, never above a newer one.
  const below = [...master.matchAll(/<section class="dv-turn" id="t(\d+)"/g)].find(m => Number(m[1]) > 0 && Number(m[1]) < 295);
  if (!below) throw new Error('No turn below 295 to place against');
  master = master.slice(0, below.index) + turn + master.slice(below.index);
}
// The app's rules before the turn's own: the turn's override them at equal weight.
for (const link of [STYLE, APP]) if (!master.includes(link)) master = master.replace('<helmet>', '<helmet>\n' + link);
write('Arke Studio.dc.html', master);

let build = read('build-review.mjs').replace(/\r?\n  \/\/ BEGIN CUT EPISODES 295[\s\S]*?  \/\/ END CUT EPISODES 295(?:\r?\n)*/g, '\n');
const route = { a: 'Production / Cut', b: 'Production / Cut', c: 'Production / Cut' };
const entries = frames.map(f => `  { group: "An episode in the Cut · turn 295", screen: ${JSON.stringify(f.title)}, frame: "${f.id}", route: "${route[f.id.slice(3)]}", status: "drawn", checked: "2026-12-17", controls: [], notes: ["Drawn 17 December 2026 from the draft that builds it. For the owner’s approval."] },`);
build = build.replace('const SCREENS = [', 'const SCREENS = [\n  // BEGIN CUT EPISODES 295\n' + entries.join('\n') + '\n  // END CUT EPISODES 295\n');
const pageEntry = '{ file: "cut-episodes-295.review.html", what: "Turn 295: an episode in the Cut. The Cut’s picker lists each episode above its scenes; an episode opens as its stretch of the one timeline, as a scene does, with its own panel, Watch episode and Export episode; a scene of an episode has its episode as a way back.", state: "for approval, 17 December 2026; drafted, not merged" }';
if (build.includes('file: "cut-episodes-295.review.html"')) build = build.replace(/\{ file: "score-sound-295\.review\.html",[^\n]+?\}/, pageEntry);
else build = build.replace('const PAGES = [', 'const PAGES = [\n  ' + pageEntry + ',');
for (const link of [APP, STYLE]) if (!build.includes(link)) build = build.replace('<link rel="stylesheet" href="${TOKENS}/fonts.css">', link + '\n<link rel="stylesheet" href="${TOKENS}/fonts.css">');
write('build-review.mjs', build);
console.log(`Registered turn 295: ${frames.length} frames, ${rules.length} rules. Run check-master --record and build-review next.`);
