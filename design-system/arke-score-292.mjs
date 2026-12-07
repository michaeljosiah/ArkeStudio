// Turn 292 · Arke Score, drawn. Writes the review page and, unless --preview, places the turn in the design
// master and registers its frames with build-review.
//   node design-system/arke-score-292.capture.mjs   (only after a change to the scene page or the bench: the context)
//   node design-system/arke-score-292.mjs [--preview]
// Then: node design-system/check-master.mjs --record && node design-system/build-review.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { receipt } from './arke-score-292.app.mjs';
import { FRAMES, esc } from './arke-score-292.frames.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = name => fs.readFileSync(path.join(here, name), 'utf8');
const write = (name, content) => fs.writeFileSync(path.join(here, name), content);
const tokens = '_ds/specone-design-system-b87656f3-7e74-4657-8cc8-d1409352969e/tokens';
// The app's rules for the scene page and the bench, then the turn's additions over them.
const APP = '<link rel="stylesheet" href="arke-score-292.app.css">';
const STYLE = '<link rel="stylesheet" href="arke-score-292.css">';
// The root carries data-screen-label: build-review and the shooting drivers find a frame by it.
const frames = FRAMES.map(([letter, title, width, height, markup]) => ({ id: '292' + letter, title, width, height, markup: markup.replace(/^<div class="app292/, `<div data-screen-label="292${letter} ${esc(title)}" class="app292`) }));
for (const f of frames) if (!f.markup.startsWith('<div data-screen-label=')) throw new Error(`${f.id}: frame root is not the capture's scope`);
// Every frame sits in one master document, so an id a frame defines must be its own; the captured markup carries none.
for (const f of frames) if (/ id="/.test(f.markup)) throw new Error(`${f.id}: an id in a frame`);
// From turn 139 a frame sets type through the tokens only.
for (const f of frames) { const raw = f.markup.match(/\bfont(?:-size)?\s*:\s*(?:[0-9]{3}\s+)?[0-9]+(?:\.[0-9]+)?px/); if (raw) throw new Error(`${f.id}: a raw font size, ${raw[0]}`); }
// A frame points at nothing the master cannot load: every picture is a file beside it.
for (const f of frames) for (const [, ref] of f.markup.matchAll(/(?:src|poster)="([^"]*)"/g)) if (!ref.startsWith('assets/') || !fs.existsSync(path.join(here, ref))) throw new Error(`${f.id}: ${ref} is not a file in design-system/assets`);
// Balance, so no frame can close a tag of the master's.
for (const f of frames) for (const tag of ['div', 'section', 'span', 'button', 'aside', 'main', 'article', 'header', 'nav', 'dialog', 'label', 'footer', 'details', 'ol', 'ul', 'li', 'p', 'strong', 'dl', 'pre']) {
  const open = (f.markup.match(new RegExp(`<${tag}\\b`, 'g')) ?? []).length, close = (f.markup.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
  if (open !== close) throw new Error(`${f.id}: ${open} <${tag}> and ${close} </${tag}>`);
}

write('arke-score-292.review.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Arke Score, drawn · Turn 292</title>${['fonts', 'colors', 'typography', 'spacing', 'effects'].map(n => `<link rel="stylesheet" href="${tokens}/${n}.css">`).join('')}${APP}${STYLE}
<style>body{margin:0;background:#EFEEEB;color:#1a1a1a;font-family:var(--font-sans)}html.dark body{background:#131313;color:#ededed}.rv{padding:32px;display:flex;flex-direction:column;gap:40px}.rv>section>h2{font:var(--type-ui);margin:0 0 10px}.rv>section>h2 a{color:inherit}.rv .fr{border-radius:12px;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.1);width:max-content}.rv>header{display:flex;gap:12px;align-items:center;font:var(--type-ui)}.rv>header a{color:inherit}</style></head>
<body><div class="rv"><header><b>Turn 292 · approved 7 December 2026 · Arke Score, drawn</b><a href="Arke%20Studio.dc.html#t292">Design master</a><a href="arke-score-291.sample.html">Turn 291’s sample beat</a></header>
${frames.map(f => `<section id="${f.id}"><h2><a href="#${f.id}">${f.id}</a> ${esc(f.title)}</h2><div class="fr">${f.markup}</div></section>`).join('\n')}</div></body></html>`);

if (process.argv.includes('--preview')) { console.log(`Wrote arke-score-292.review.html: ${frames.length} frames.`); process.exit(0); }

const { rules: rulesAt, next } = await import('./arke-score-292.rules.mjs');
const rules = rulesAt(receipt.commit);

const turn = `<section class="dv-turn" id="t292"><div class="dv-thd"><a class="dv-tid" href="#t292">292</a><span class="dv-tname">Arke Score, drawn &#8212; the Score as a scene&#8217;s tab, Read and Direct, a beat&#8217;s intent on Arke&#8217;s card, and the prompt beside a take (draws <a class="dv-oid" href="#t291">291</a>)</span></div><p class="dv-next">7 December 2026 · Approved by the owner · ${frames.length} frames, in the flow&#8217;s order: a new scene (292e), Arke&#8217;s adaptation (292f), the Score in Read (292a) and Direct (292b), a beat&#8217;s intent (292c), a shot&#8217;s Direction (292g), its take back with a retake note (292h), and the bench (292d). <a href="arke-score-292.review.html">Review page</a></p><div class="dv-opts" style="margin-top:22px">${frames.map(f => `<div class="dv-opt" id="${f.id}"><div class="dv-olabel"><a class="dv-oid" href="#${f.id}">${f.id}</a>${esc(f.title)}</div><div class="dv-card" style="width:${f.width}px;max-width:none">${f.markup}</div></div>`).join('\n')}</div>${rules.map(([title, body], i) => `<p class="dv-rule"><b>${i + 1} · ${esc(title)}.</b> ${esc(body)}</p>`).join('\n')}<p class="dv-next">Try next: ${esc(next)}</p></section>\n`;

// The section is balanced before it goes in: walked tag by tag, <div> and <section> come back to zero.
{
  let depth = 0;
  for (const m of turn.matchAll(/<(\/?)(div|section)\b[^>]*>/g)) { depth += m[1] ? -1 : 1; if (depth < 0) throw new Error('t292 closes a tag it did not open'); }
  if (depth !== 0) throw new Error(`t292 leaves ${depth} <div>/<section> open`);
}

let master = read('Arke Studio.dc.html');
const start = master.indexOf('<section class="dv-turn" id="t292">');
if (start >= 0) {
  const after = master.indexOf('<section class="dv-turn"', start + 1);
  if (after < 0) throw new Error('Cannot safely replace final turn');
  master = master.slice(0, start) + turn + master.slice(after);
} else {
  // Newest first: place above the first turn numbered below 292, never above a newer one.
  const below = [...master.matchAll(/<section class="dv-turn" id="t(\d+)"/g)].find(m => Number(m[1]) > 0 && Number(m[1]) < 292);
  if (!below) throw new Error('No turn below 292 to place against');
  master = master.slice(0, below.index) + turn + master.slice(below.index);
}
// The app's rules before the turn's own: the turn's override them at equal weight.
for (const link of [STYLE, APP]) if (!master.includes(link)) master = master.replace('<helmet>', '<helmet>\n' + link);
write('Arke Studio.dc.html', master);

let build = read('build-review.mjs').replace(/\r?\n  \/\/ BEGIN ARKE SCORE 292[\s\S]*?  \/\/ END ARKE SCORE 292(?:\r?\n)*/g, '\n');
const route = { a: 'Production / Scenes / a scene / Score, Read', b: 'Production / Scenes / a scene / Score, Direct', c: 'Production / Scenes / a scene / Score, Direct, with Arke’s card in the dock', d: 'Production / Generate (bench) / a take', e: 'Production / Scenes / a new scene / Score, empty', f: 'Production / Scenes / a scene / Score, Read, with Arke’s adaptation card', g: 'Production / Scenes / a scene / a shot / Direction', h: 'Production / Scenes / a scene / a shot / Direction, a take back' };
const entries = frames.map(f => `  { group: "Arke Score · turn 292", screen: ${JSON.stringify(f.title)}, frame: "${f.id}", route: ${JSON.stringify(route[f.id.slice(3)])}, status: "drawn", checked: "2026-12-07", controls: [], notes: ["Drawn 7 December 2026 from turn 291. Approved by the owner 7 December 2026. Not built."] },`);
build = build.replace('const SCREENS = [', 'const SCREENS = [\n  // BEGIN ARKE SCORE 292\n' + entries.join('\n') + '\n  // END ARKE SCORE 292\n');
const pageEntry = '{ file: "arke-score-292.review.html", what: "Turn 292: Arke Score, drawn. The Score as the first tab of a film\'s scene page, in Read (a screenplay) and Direct (each beat\'s going in, intent, turn, feel, tempo, tell and camera; each line\'s set-ups and its playing, body, listener and timing; set-ups, cut, locks, sound and don\'ts), a beat\'s intent turned into staves on Arke\'s card, and the bench showing the prompt a take was made from.", state: "approved 7 December 2026; not built" }';
if (build.includes('file: "arke-score-292.review.html"')) build = build.replace(/\{ file: "arke-score-292\.review\.html",[^\n]+?\}/, pageEntry);
else build = build.replace('const PAGES = [', 'const PAGES = [\n  ' + pageEntry + ',');
for (const link of [APP, STYLE]) if (!build.includes(link)) build = build.replace('<link rel="stylesheet" href="${TOKENS}/fonts.css">', link + '\n<link rel="stylesheet" href="${TOKENS}/fonts.css">');
write('build-review.mjs', build);
console.log(`Placed t292 (${frames.length} frames, ${rules.length} rules) and registered it with build-review.`);
